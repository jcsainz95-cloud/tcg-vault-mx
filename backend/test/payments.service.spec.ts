import { Prisma } from '@prisma/client';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { withM61Defaults } from './helpers/m61-mock-defaults';
import { PrismaService } from '../src/prisma/prisma.service';
import { StripeService } from '../src/modules/payments/stripe.service';
import { GuestOrderMailService } from '../src/modules/orders/guest-order-mail.service';
import { AuditService } from '../src/modules/audit/audit.service';

/**
 * H1: `onPaymentSucceeded` recibe el PaymentIntent completo. Helper para construir uno que CUADRE
 * (monto/moneda) con la orden que se va a liquidar; la aserción de defensa en profundidad exige
 * `pi.amount === order.totalCents` y `pi.currency === 'mxn'`.
 */
const piOf = (id: string, amount = 0) => ({ id, amount, currency: 'mxn' } as any);

/** Error P2002 (unique violation) tal como lo lanza Prisma. */
function uniqueViolation(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });
}

/**
 * Verifica el ciclo de titularidad pending→settled y la reversión por contracargo
 * (ARCHITECTURE §3.3), incluida la idempotencia ATÓMICA por event.id (fix QA #1 y #2).
 */
describe('PaymentsService — titularidad pending→settled y contracargo', () => {
  let prisma: any;
  let payments: PaymentsService;
  let processedIds: Set<string>;

  const makeTx = () => ({
    // v1.79.4 (§M4-VAULT.2-bis.1): el settle escribe la orden con `updateMany` (CAS); el resto de
    // los flujos (fallo, contracargo…) siguen con `update`.
    order: { update: jest.fn().mockResolvedValue({}), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    inventoryItem: {
      findUnique: jest.fn().mockResolvedValue({ id: 'item1', status: 'in_custody', ownerType: 'customer' }),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    inventoryMovement: { create: jest.fn().mockResolvedValue({}) },
    // v1.79 (M-59, §M4-VAULT.2-bis/.6): la liquidación `vault` crea su colocación y el contracargo
    // `vault` la cancela, en la MISMA tx. Dobles inertes: su forma la fija payments.vault-placement-birth.spec.ts.
    vaultPlacement: {
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'vp1' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    vaultPlacementItem: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    // §BOVEDA-WA-ACC (2.6): el envío `solicitado` que se cancela lo hace en una tx (devuelve los accesorios del retiro a custodia).
    shipmentRequest: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    // Fix 4: por defecto la carta NO tiene envío enviado/entregado (sigue en bóveda).
    shipmentItem: { findFirst: jest.fn().mockResolvedValue(null) },
  });

  beforeEach(() => {
    const tx = withM61Defaults(makeTx());
    processedIds = new Set<string>();
    prisma = {
      _tx: tx,
      processedStripeEvent: {
        // Guardia atómica: create inserta; si el id ya existe, lanza P2002.
        create: jest.fn(async ({ data }: any) => {
          if (processedIds.has(data.id)) throw uniqueViolation();
          processedIds.add(data.id);
          return data;
        }),
        delete: jest.fn(async ({ where }: any) => {
          processedIds.delete(where.id);
          return {};
        }),
      },
      order: {
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
        // ⭐ v1.80: `charge.refunded` escribe `refunded` con el estado en el `WHERE`.
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      // `REL-B`/`REL-C`: las dos escrituras de envío del webhook llevan ahora su precondición de
      // estado en el `WHERE` (`updateMany` + `count`), no en el `if` sobre la lectura previa.
      shipmentRequest: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };
    // v1.21-guest-checkout: 3ª dependencia (correo del invitado). Este bloque solo cubre la ruta
    // de BÓVEDA, que nunca la usa; se pasa un stub inerte.
    payments = new PaymentsService(
      prisma as unknown as PrismaService,
      {} as StripeService,
      { sendConfirmation: jest.fn() } as unknown as GuestOrderMailService,
      { log: jest.fn() } as unknown as AuditService,
    );
  });

  it('payment_intent.succeeded → Order settled + items ownershipStatus settled', async () => {
    prisma.order.findUnique.mockResolvedValue({
      id: 'o1',
      // v1.21.2 (D4): el reverso del contracargo ramifica por `fulfillmentMode`; en BD la
      // columna es NOT NULL con default `vault`, así que el fixture lo hace explícito.
      fulfillmentMode: 'vault',
      status: 'pending',
      totalCents: 100000,
      items: [{ inventoryItemId: 'item1' }],
    });
    await payments.onPaymentSucceeded(piOf('pi_1', 100000));
    const tx = prisma._tx;
    // v1.79.4: el CAS del settle — estado en el WHERE.
    expect(tx.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'o1', status: { in: ['pending', 'failed'] } }, // v1.80 §M4-VAULT.2-bis.2
        data: expect.objectContaining({ status: 'settled' }),
      }),
    );
    // v1.68 (§4-R.2 regla 2): la liquidación SOLO mueve la pieza reservada por ESTA orden (o legada)
    // y limpia dueño/vencimiento.
    expect(tx.inventoryItem.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'item1',
          status: 'reserved',
          OR: [{ reservedByOrderId: 'o1' }, { reservedByOrderId: null }],
        },
        data: { status: 'in_custody', ownershipStatus: 'settled', reservedByOrderId: null, reservedUntil: null },
      }),
    );
    expect(tx.inventoryMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ reason: 'settle', toStatus: 'in_custody' }) }),
    );
  });

  it('is idempotent: an already-processed event is skipped (no re-processing)', async () => {
    processedIds.add('evt_1'); // ya procesado previamente
    const spy = jest.spyOn(payments, 'onPaymentSucceeded');
    await payments.handleEvent({
      id: 'evt_1',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_1' } },
    } as any);
    expect(spy).not.toHaveBeenCalled();
  });

  it('fix QA #2: double concurrent delivery of the same event → a single settled', async () => {
    prisma.order.findUnique.mockResolvedValue({
      id: 'o1',
      // v1.21.2 (D4): el reverso del contracargo ramifica por `fulfillmentMode`; en BD la
      // columna es NOT NULL con default `vault`, así que el fixture lo hace explícito.
      fulfillmentMode: 'vault',
      status: 'pending',
      totalCents: 100000,
      items: [{ inventoryItemId: 'item1' }],
    });
    const evt = {
      id: 'evt_dup',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_1', amount: 100000, currency: 'mxn' } },
    } as any;
    const spy = jest.spyOn(payments, 'onPaymentSucceeded');

    // Dos entregas del MISMO event.id: la 2ª ve P2002 en el create y hace no-op.
    await Promise.all([payments.handleEvent(evt), payments.handleEvent(evt)]);

    expect(spy).toHaveBeenCalledTimes(1);
    // El transaccional de settled corre una sola vez.
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma._tx.order.updateMany).toHaveBeenCalledTimes(1);
  });

  it('fix QA #1: handler failure deletes idempotency mark and rethrows (Stripe retries)', async () => {
    // Primer intento: onPaymentSucceeded falla (p. ej. DB transitoria).
    prisma.order.findUnique.mockRejectedValueOnce(new Error('DB down'));
    const evt = {
      id: 'evt_fail',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_1', amount: 100000, currency: 'mxn' } },
    } as any;

    await expect(payments.handleEvent(evt)).rejects.toThrow('DB down');
    // La marca de idempotencia se revirtió → el evento NO quedó como procesado.
    expect(processedIds.has('evt_fail')).toBe(false);
    expect(prisma.processedStripeEvent.delete).toHaveBeenCalledWith({ where: { id: 'evt_fail' } });

    // Reintento de Stripe: ahora sí procesa y liquida.
    prisma.order.findUnique.mockResolvedValue({
      id: 'o1',
      // v1.21.2 (D4): el reverso del contracargo ramifica por `fulfillmentMode`; en BD la
      // columna es NOT NULL con default `vault`, así que el fixture lo hace explícito.
      fulfillmentMode: 'vault',
      status: 'pending',
      totalCents: 100000,
      items: [{ inventoryItemId: 'item1' }],
    });
    await payments.handleEvent(evt);
    expect(processedIds.has('evt_fail')).toBe(true);
    expect(prisma._tx.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'settled' }) }),
    );
  });

  it('SEC-VLT-DL: si revertir la marca TAMBIÉN falla, se registra un error (antes: silencio) y se propaga el error ORIGINAL', async () => {
    prisma.order.findUnique.mockRejectedValueOnce(new Error('DB down'));
    prisma.processedStripeEvent.delete.mockRejectedValueOnce(new Error('delete failed'));
    const logError = jest.spyOn((payments as any).logger, 'error').mockImplementation(() => undefined);
    const evt = {
      id: 'evt_lost',
      type: 'charge.dispute.created',
      data: { object: { object: 'dispute', payment_intent: 'pi_1' } },
    } as any;

    // Semántica sin cambio: el error que sube es el del HANDLER, no el del borrado.
    await expect(payments.handleEvent(evt)).rejects.toThrow('DB down');
    // La marca se quedó (el borrado falló) ⇒ el reintento se ignorará: eso es lo que ya no es silencioso.
    expect(processedIds.has('evt_lost')).toBe(true);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError.mock.calls[0][0]).toEqual(expect.stringContaining('evt_lost'));
    expect(logError.mock.calls[0][0]).toEqual(expect.stringContaining('charge.dispute.created'));
    expect(logError.mock.calls[0][0]).toEqual(expect.stringContaining('delete failed'));
  });

  it('already-settled order is not re-processed', async () => {
    prisma.order.findUnique.mockResolvedValue({ id: 'o1', fulfillmentMode: 'vault', status: 'settled', items: [] });
    await payments.onPaymentSucceeded(piOf('pi_1'));
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('Fix 4: contracargo con carta EN BÓVEDA → chargeback + revierte a plataforma (no manual)', async () => {
    prisma.order.findUnique.mockResolvedValue({
      id: 'o1',
      // v1.21.2 (D4): el reverso del contracargo ramifica por `fulfillmentMode`; en BD la
      // columna es NOT NULL con default `vault`, así que el fixture lo hace explícito.
      fulfillmentMode: 'vault',
      status: 'settled',
      items: [{ inventoryItemId: 'item1' }],
    });
    // No hay envío enviado/entregado → sigue en bóveda (shipmentItem.findFirst = null por defecto).
    await payments.onChargeDispute({ payment_intent: 'pi_1' } as any);
    const tx = prisma._tx;
    expect(tx.order.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'chargeback', chargebackNeedsManual: false } }),
    );
    // v1.68: `updateMany` guardado (no toca una pieza `reserved` por OTRA orden) + limpia dueño.
    expect(tx.inventoryItem.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          ownerType: 'platform',
          ownerUserId: null,
          ownershipStatus: null,
          status: 'listed',
          reservedByOrderId: null,
          reservedUntil: null,
        }),
      }),
    );
    expect(tx.inventoryMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ reason: 'chargeback_return' }) }),
    );
  });

  it('Fix 4: contracargo con carta ENVIADA/ENTREGADA → NO re-agrega + flag manual', async () => {
    prisma.order.findUnique.mockResolvedValue({
      id: 'o1',
      // v1.21.2 (D4): el reverso del contracargo ramifica por `fulfillmentMode`; en BD la
      // columna es NOT NULL con default `vault`, así que el fixture lo hace explícito.
      fulfillmentMode: 'vault',
      status: 'settled',
      items: [{ inventoryItemId: 'item1' }],
    });
    // La carta ya salió: existe un ShipmentItem con envío entregado.
    prisma._tx.shipmentItem.findFirst.mockResolvedValue({ id: 'si1' });
    await payments.onChargeDispute({ payment_intent: 'pi_1' } as any);
    const tx = prisma._tx;
    // NO se re-agrega al inventario (no la tenemos).
    expect(tx.inventoryItem.update).not.toHaveBeenCalled();
    expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
    // Orden en chargeback + marcada para gestión manual.
    expect(tx.order.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'chargeback', chargebackNeedsManual: true } }),
    );
  });

  it('Fix 5: charge.dispute.closed won → Order settled (item se queda en inventario)', async () => {
    prisma.order.findUnique.mockResolvedValue({ id: 'o1', fulfillmentMode: 'vault', status: 'chargeback', settledAt: new Date() });
    await payments.onChargeDisputeClosed({ payment_intent: 'pi_1', status: 'won' } as any);
    expect(prisma.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'o1' },
        data: expect.objectContaining({ status: 'settled', disputeOutcome: 'won', chargebackNeedsManual: false }),
      }),
    );
  });

  it('Fix 5: charge.dispute.funds_reinstated → tratado como won (settled)', async () => {
    prisma.order.findUnique.mockResolvedValue({ id: 'o1', fulfillmentMode: 'vault', status: 'chargeback', settledAt: null });
    // funds_reinstated fuerza 'won' aunque el status del objeto no sea 'won'.
    await payments.onChargeDisputeClosed({ payment_intent: 'pi_1', status: 'under_review' } as any, 'won');
    expect(prisma.order.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'settled', disputeOutcome: 'won' }) }),
    );
  });

  it('Fix 5: charge.dispute.closed lost → Order chargeback terminal', async () => {
    prisma.order.findUnique.mockResolvedValue({ id: 'o1', fulfillmentMode: 'vault', status: 'chargeback' });
    await payments.onChargeDisputeClosed({ payment_intent: 'pi_1', status: 'lost' } as any);
    expect(prisma.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'chargeback', disputeOutcome: 'lost' }),
      }),
    );
  });

  it('M2: reembolso PARCIAL no cambia el estado de la orden', async () => {
    prisma.order.findUnique.mockResolvedValue({ id: 'o1', fulfillmentMode: 'vault', status: 'settled' });
    await payments.onChargeRefunded({ payment_intent: 'pi_1', amount: 100000, amount_refunded: 40000 } as any);
    expect(prisma.order.update).not.toHaveBeenCalled();
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  it('M2/A1: reembolso TOTAL → refunded, SIN re-agregar item al inventario', async () => {
    prisma.order.findUnique.mockResolvedValue({ id: 'o1', fulfillmentMode: 'vault', status: 'settled' });
    await payments.onChargeRefunded({ payment_intent: 'pi_1', amount: 100000, amount_refunded: 100000 } as any);
    // ⭐ v1.80 (REL-B, SEC-SHIP-M5): la transición lleva el estado en el `WHERE` (`updateMany`), ⛔ no `update` plano.
    // 🔒💰 v1.80.8.3: el `WHERE` es `CHARGE_REFUNDED_SOURCE_STATUSES` (`pending`, `failed`, `settled`), ⛔ ya no solo `settled`.
    expect(prisma.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'o1', status: { in: ['pending', 'failed', 'settled'] } },
        data: expect.objectContaining({ status: 'refunded' }),
      }),
    );
    // A1: VENTAS FINALES → el item NO se revierte al inventario en el refund.
    expect(prisma._tx.inventoryItem.update).not.toHaveBeenCalled();
    expect(prisma._tx.inventoryMovement.create).not.toHaveBeenCalled();
  });

  it('B5: payment_intent.canceled → libera la reserva (reserved→listed) + Order failed', async () => {
    prisma.order.findUnique.mockResolvedValue({
      id: 'o1',
      // v1.21.2 (D4): el reverso del contracargo ramifica por `fulfillmentMode`; en BD la
      // columna es NOT NULL con default `vault`, así que el fixture lo hace explícito.
      fulfillmentMode: 'vault',
      status: 'pending',
      items: [{ inventoryItemId: 'item1' }],
    });
    await payments.onPaymentCanceled('pi_1');
    const tx = prisma._tx;
    // 🔒💰 v1.80.8.3: CAS con el estado en el `WHERE` (⛔ nunca `update` por `id`: pisaría un `refunded` confirmado).
    expect(tx.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'o1', status: 'pending' }, data: expect.objectContaining({ status: 'failed', failureReason: expect.any(String), failedAt: expect.any(Date) }) }),
    );
    expect(tx.order.update).not.toHaveBeenCalled();
    expect(tx.inventoryItem.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        // v1.68 (candado R-2): solo libera lo PROPIO (o legado).
        where: {
          id: 'item1',
          status: 'reserved',
          OR: [{ reservedByOrderId: 'o1' }, { reservedByOrderId: null }],
        },
        data: expect.objectContaining({ status: 'listed', ownershipStatus: null, reservedByOrderId: null }),
      }),
    );
  });

  it('B5 (v1.80.8.3): el CAS a `failed` cuenta 0 (otro escritor ganó: `refunded`/`settled`) ⇒ ⛔ no libera ninguna pieza', async () => {
    prisma.order.findUnique.mockResolvedValue({
      id: 'o1',
      fulfillmentMode: 'vault',
      status: 'pending',
      items: [{ inventoryItemId: 'item1' }],
    });
    const tx = prisma._tx;
    tx.order.updateMany.mockResolvedValueOnce({ count: 0 });
    await payments.onPaymentCanceled('pi_1');
    expect(tx.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'o1', status: 'pending' }, data: expect.objectContaining({ status: 'failed', failureReason: expect.any(String), failedAt: expect.any(Date) }) }),
    );
    expect(tx.inventoryItem.updateMany).toHaveBeenCalledTimes(0);
    expect(tx.order.update).not.toHaveBeenCalled();
  });

  it('B5: payment_intent.canceled de un envío solicitado → lo cancela (libera items)', async () => {
    prisma.order.findUnique.mockResolvedValue(null);
    prisma.shipmentRequest.findUnique.mockResolvedValue({ id: 's1', status: 'solicitado' });
    await payments.onPaymentCanceled('pi_ship');
    // ⭐ `REL-C`: `where` lleva el estado esperado. ⛔ Rojo si vuelve a ser `{ id }` a secas: un
    // webhook rezagado cancelaría un envío que otro acababa de mover a `picking`.
    expect(prisma._tx.shipmentRequest.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 's1', status: 'solicitado' },
        data: { status: 'cancelado' },
      }),
    );
    expect(prisma.shipmentRequest.update).not.toHaveBeenCalled();
    // §BOVEDA-WA-ACC (BWA-11): en la MISMA tx se consultan las líneas de accesorio del retiro para devolverlas a custodia.
    expect(prisma._tx.shipmentVaultAccessoryLine.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { shipmentRequestId: 's1', returnedAt: null } }));
  });

  it('payment for a shipment advances solicitado → picking', async () => {
    prisma.order.findUnique.mockResolvedValue(null);
    prisma.shipmentRequest.findUnique.mockResolvedValue({ id: 's1', status: 'solicitado' });
    prisma.shipmentRequest.updateMany.mockResolvedValue({ count: 1 });
    await payments.onPaymentSucceeded(piOf('pi_ship'));
    // ⭐⭐ `REL-C`: **ÉSTE era el único escritor del sistema capaz de RETROCEDER un estado.** Sin el
    // `status` en el `WHERE`, un webhook que viajó mientras el operador avanzaba
    // `solicitado → picking → guia → enviado` devolvía la fila a `picking` — y con ella el camino a
    // `enviado` otra vez, o sea **un segundo `AV-5`**. La monotonía del grafo es la premisa de que
    // `AV-5`/`AV-6` no necesiten columna de sello (§R.4.c cláusula 3), así que este `WHERE` es parte
    // de ese candado. ⛔ Rojo si vuelve a ser `{ id }` a secas.
    expect(prisma.shipmentRequest.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 's1', status: 'solicitado' },
        data: expect.objectContaining({ status: 'picking' }),
      }),
    );
    expect(prisma.shipmentRequest.update).not.toHaveBeenCalled();
  });
});
