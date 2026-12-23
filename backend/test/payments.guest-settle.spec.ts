import { PaymentsService } from '../src/modules/payments/payments.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { StripeService } from '../src/modules/payments/stripe.service';
import { GuestOrderMailService } from '../src/modules/orders/guest-order-mail.service';
import { AuditService } from '../src/modules/audit/audit.service';

const GUEST_ORDER = {
  id: 'order-guest-1',
  orderNumber: 'TCG-000123',
  userId: null,
  guestEmail: 'juan@example.com',
  locale: 'es',
  fulfillmentMode: 'direct_ship',
  status: 'pending',
  totalCents: 51812,
  stripePaymentIntentId: 'pi_guest_1',
  shippingAddressSnapshot: { city: 'CDMX', recipientName: 'Juan Pérez' },
  items: [
    { inventoryItemId: 'item-1', cardSnapshot: { name: 'Charizard', setName: 'Base', number: '4' } },
  ],
};

// H1: `onPaymentSucceeded` recibe el PaymentIntent completo (monto/moneda para la aserción de
// defensa en profundidad). Estos casos usan un PI que CUADRA con `GUEST_ORDER.totalCents` (mxn).
const PI = { id: 'pi_guest_1', amount: 51812, currency: 'mxn' } as any;

function build(opts: { order?: any; itemStatus?: string; existingShipment?: any; card?: any } = {}) {
  const itemState = { status: opts.itemStatus ?? 'reserved', ownerType: 'platform', ownerUserId: null };
  const created: any = { shipments: [], movements: [], orderUpdates: [] };
  const tx: any = {
    order: {
      update: jest.fn(async ({ data }: any) => {
        created.orderUpdates.push(data);
        return {};
      }),
      // v1.79.4 (§M4-VAULT.2-bis.1): el settle escribe la orden con un CAS (`updateMany`, estado en
      // el WHERE). Se registra en la MISMA lista: las aserciones sobre el `data` no cambian.
      updateMany: jest.fn(async ({ where, data }: any) => {
        created.orderWhere = where;
        created.orderUpdates.push(data);
        return { count: 1 };
      }),
    },
    inventoryItem: {
      findUnique: jest.fn(async () => ({ id: 'item-1', ...itemState })),
      updateMany: jest.fn(async ({ where, data }: any) => {
        // Soporta la guardia escalar (`status: 'reserved'`) y la de recuperación B3
        // (`status: { in: ['listed','in_stock'] }`), como hace Prisma contra la fila real.
        const expected = where.status;
        if (expected != null) {
          const matches =
            typeof expected === 'string'
              ? itemState.status === expected
              : Array.isArray(expected.in) && expected.in.includes(itemState.status);
          if (!matches) return { count: 0 };
        }
        itemState.status = data.status;
        return { count: 1 };
      }),
      update: jest.fn(async () => ({})),
      // §BOVEDA-COBRADA-SIN-PIEZAS (d): sin copia equivalente en estos casos ⇒ «requiere atención».
      findFirst: jest.fn(async () => null),
    },
    auditLog: { create: jest.fn(async () => ({})) },
    orderItem: { findFirst: jest.fn(async () => null), updateMany: jest.fn(async () => ({ count: 1 })), update: jest.fn(async () => ({})) },
    inventoryMovement: {
      create: jest.fn(async ({ data }: any) => {
        created.movements.push(data);
        return data;
      }),
    },
    shipmentRequest: {
      findFirst: jest.fn(async () => opts.existingShipment ?? null),
      create: jest.fn(async ({ data }: any) => {
        created.shipments.push(data);
        return data;
      }),
    },
    // (b) `picking` solo es «ya entregada» si el envío de ESTA orden la lleva (un reintento del webhook).
    shipmentItem: { findFirst: jest.fn(async () => null), count: jest.fn(async () => (opts.itemStatus === 'picking' ? 1 : 0)), updateMany: jest.fn(async () => ({ count: 0 })) },
    // v1.79 (M-59, §M4-VAULT.2-bis/.6): la liquidación `vault` crea su colocación y el contracargo
    // `vault` la cancela, en la MISMA tx. Dobles inertes: su forma la fija payments.vault-placement-birth.spec.ts.
    vaultPlacement: {
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'vp1' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    vaultPlacementItem: { createMany: jest.fn().mockResolvedValue({ count: 1 }), updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
  };
  const prisma: any = {
    order: { findUnique: jest.fn(async () => opts.order ?? GUEST_ORDER), update: jest.fn() },
    shipmentRequest: { findUnique: jest.fn(async () => null), update: jest.fn() },
    processedStripeEvent: { create: jest.fn(), delete: jest.fn() },
    $transaction: jest.fn(async (cb: any) => cb(tx)),
  };
  const stripe: any = {
    getCardDetails: jest.fn(async () => ('card' in opts ? opts.card : { brand: 'visa', last4: '4242' })),
  };
  const mail: any = { sendConfirmation: jest.fn(async () => undefined) };
  // B3: la anomalía de inventario al liquidar se AUDITA además de loguearse.
  const audit: any = { log: jest.fn(async () => undefined) };
  const svc = new PaymentsService(
    prisma as PrismaService,
    stripe as StripeService,
    mail as GuestOrderMailService,
    audit as AuditService,
  );
  return { svc, prisma, tx, stripe, mail, audit, created, itemState };
}

/**
 * Liquidación de un pedido de INVITADO (§4-G.6, ARCHITECTURE §4.21c). La ruta de bóveda no cambia
 * (la cubre payments.service.spec.ts); aquí se blinda la SEGUNDA ruta de fulfillment.
 */
describe('PaymentsService — settle de un pedido direct_ship', () => {
  it('los items pasan reserved → picking y NUNCA entran a bóveda (invariante §4-G.0-1)', async () => {
    const { svc, tx, itemState } = build();
    await svc.onPaymentSucceeded(PI);
    expect(itemState.status).toBe('picking');
    const data = tx.inventoryItem.updateMany.mock.calls[0][0].data;
    // v1.68 (§4-R.2 regla 2): la salida de `reserved` limpia dueño y vencimiento.
    expect(data).toEqual({ status: 'picking', reservedByOrderId: null, reservedUntil: null });
    // Jamás in_custody / ownerType=customer / ownershipStatus=settled.
    expect(JSON.stringify(data)).not.toContain('in_custody');
    expect(data).not.toHaveProperty('ownerType');
    expect(data).not.toHaveProperty('ownerUserId');
    expect(data).not.toHaveProperty('ownershipStatus');
  });

  it('registra el movimiento de inventario reserved → picking', async () => {
    const { svc, created } = build();
    await svc.onPaymentSucceeded(PI);
    expect(created.movements[0]).toMatchObject({
      itemId: 'item-1',
      fromStatus: 'reserved',
      toStatus: 'picking',
      reason: 'settle',
    });
  });

  it('marca la orden settled y captura SOLO marca + últimos 4 de la tarjeta', async () => {
    const { svc, created } = build();
    await svc.onPaymentSucceeded(PI);
    expect(created.orderUpdates[0]).toMatchObject({
      status: 'settled',
      paymentMethodBrand: 'visa',
      paymentMethodLast4: '4242',
    });
    // Nunca se persiste nada más de la tarjeta.
    expect(Object.keys(created.orderUpdates[0])).toEqual([
      'status',
      'settledAt',
      'paymentMethodBrand',
      'paymentMethodLast4',
    ]);
  });

  it('si Stripe no devuelve datos de tarjeta, liquida igual (best-effort)', async () => {
    const { svc, created } = build({ card: null });
    await svc.onPaymentSucceeded(PI);
    expect(created.orderUpdates[0]).toMatchObject({ status: 'settled' });
    expect(created.orderUpdates[0]).not.toHaveProperty('paymentMethodBrand');
  });

  it('CREA el ShipmentRequest de fulfillment: userId=null, orderId, nace en `picking`', async () => {
    const { svc, created } = build();
    await svc.onPaymentSucceeded(PI);
    expect(created.shipments).toHaveLength(1);
    expect(created.shipments[0]).toMatchObject({
      userId: null,
      orderId: 'order-guest-1',
      status: 'picking',
      addressSnapshot: { city: 'CDMX', recipientName: 'Juan Pérez' },
    });
    expect(created.shipments[0].items.create).toEqual([{ inventoryItemId: 'item-1' }]);
  });

  it('§SPEI-PANTALLA §2.2: pedido SPEI ⇒ la guía usa los datos RELEÍDOS en la tx (el invitado pudo corregirlos tras la lectura)', async () => {
    const { svc, tx, created } = build({ order: { ...GUEST_ORDER, paymentMethod: 'spei' } });
    tx.order.findUnique = jest.fn(async () => ({ shippingAddressSnapshot: { city: 'CDMX', recipientName: 'Nombre Corregido' } }));
    await svc.onPaymentSucceeded(PI);
    expect(created.shipments[0].addressSnapshot).toEqual({ city: 'CDMX', recipientName: 'Nombre Corregido' });
  });

  it('el envío de fulfillment lleva montos en CERO (el ingreso ya está en Order.shippingFeeCents)', async () => {
    const { svc, created } = build();
    await svc.onPaymentSucceeded(PI);
    // ARCHITECTURE §4.21b: si repitiera la tarifa, el P&L de M7 la contaría dos veces.
    expect(created.shipments[0]).toMatchObject({
      shippingFeeCents: 0,
      ivaCents: 0,
      processingFeeCents: 0,
      totalCents: 0,
    });
    expect(created.shipments[0].stripePaymentIntentId).toBeUndefined();
  });

  it('es IDEMPOTENTE: una orden ya `settled` no vuelve a tocar nada', async () => {
    const { svc, prisma, created } = build({ order: { ...GUEST_ORDER, status: 'settled' } });
    await svc.onPaymentSucceeded(PI);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(created.shipments).toHaveLength(0);
  });

  it('no duplica el envío si ya existe uno activo para la orden', async () => {
    const { svc, created } = build({ existingShipment: { id: 'shp-1' } });
    await svc.onPaymentSucceeded(PI);
    expect(created.shipments).toHaveLength(0);
  });

  it('no re-avanza una pieza que ya está en `picking` (reintento del webhook): no es anomalía', async () => {
    const { svc, created, audit } = build({ itemStatus: 'picking' });
    await svc.onPaymentSucceeded(PI);
    expect(created.movements).toHaveLength(0);
    expect(audit.log).not.toHaveBeenCalled();
  });

  /**
   * B3 — la rama silenciosa del settle. Si al liquidar la pieza NO está `reserved`, eso es una
   * ANOMALÍA (así sobrevivió el bug del barrido: un `continue` mudo en el camino del dinero).
   */
  it('B3: pieza liberada por el barrido y aún libre ⇒ se RE-CONGELA en `picking` y se audita', async () => {
    const { svc, created, audit, itemState, tx } = build({ itemStatus: 'listed' });
    await svc.onPaymentSucceeded(PI);
    // El pago confirmado manda sobre una reserva liberada: la pieza vuelve a estar fuera de venta.
    expect(itemState.status).toBe('picking');
    expect(['listed', 'in_stock']).not.toContain(itemState.status);
    expect(created.movements[0]).toMatchObject({ toStatus: 'picking', reason: 'settle' });
    expect(created.movements[0].note).toMatch(/ANOMAL/i);
    // §BOVEDA-COBRADA-SIN-PIEZAS: UNA sola fila de anomalía, escrita en la tx (ya no `order.settle_inventory_anomaly`).
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'order.settle_item_not_reserved', after: expect.objectContaining({ needsHumanReview: false }) }),
    });
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('B3: pieza ya comprometida con otro flujo ⇒ NO se le quita a nadie, pero se escala a humano', async () => {
    const { svc, created, audit, itemState, tx } = build({ itemStatus: 'shipped' });
    await svc.onPaymentSucceeded(PI);
    expect(itemState.status).toBe('shipped'); // intacta
    expect(created.movements).toHaveLength(0);
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'order.settle_item_not_reserved', after: expect.objectContaining({ needsHumanReview: true }) }),
    });
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('B3: la anomalía NO impide liquidar el pedido (el invitado pagó) ni crear su envío', async () => {
    const { svc, created } = build({ itemStatus: 'listed' });
    await svc.onPaymentSucceeded(PI);
    expect(created.orderUpdates[0]).toMatchObject({ status: 'settled' });
    expect(created.shipments).toHaveLength(1);
  });

  it('envía el correo de confirmación con el enlace tokenizado (post-commit)', async () => {
    const { svc, mail } = build();
    await svc.onPaymentSucceeded(PI);
    expect(mail.sendConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'order-guest-1',
        orderNumber: 'TCG-000123',
        guestEmail: 'juan@example.com',
        locale: 'es',
        totalCents: 51812,
        // v1.116⟨ids⟩ (§IDS.5): la línea lleva además su versión congelada (la plantilla la traduce).
        items: [expect.objectContaining({ name: 'Charizard', setName: 'Base', number: '4', productType: 'raw' })],
      }),
    );
  });

  it('un fallo del correo NO revierte el pago ni hace fallar el webhook (best-effort)', async () => {
    const { svc, mail, created } = build();
    mail.sendConfirmation.mockRejectedValue(new Error('resend caído'));
    await expect(svc.onPaymentSucceeded(PI)).resolves.toBeUndefined();
    expect(created.orderUpdates[0]).toMatchObject({ status: 'settled' });
  });

  it('un pedido de BÓVEDA sigue por la ruta de siempre (no crea envío ni toca `picking`)', async () => {
    const vaultOrder = {
      ...GUEST_ORDER,
      fulfillmentMode: 'vault',
      guestEmail: null,
      userId: 'user-1',
    };
    const { svc, created, tx } = build({ order: vaultOrder });
    await svc.onPaymentSucceeded(PI);
    expect(created.shipments).toHaveLength(0);
    expect(tx.inventoryItem.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: 'in_custody', ownershipStatus: 'settled', reservedByOrderId: null, reservedUntil: null },
      }),
    );
  });
});
