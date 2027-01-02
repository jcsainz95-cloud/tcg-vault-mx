/**
 * 💰 §RETIRO-PAGO (docs/API_CONTRACT_RETIRO_PAGO.md) — sin infra: lo que la integración no puede provocar (Stripe caído) y §3.
 */
import { ShipmentsService } from '../src/modules/shipments/shipments.service';
import { StripeService } from '../src/modules/payments/stripe.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { withdrawalCardsVerdict } from '../src/modules/shipments/withdrawal-cards';

const ROW = { id: 's1', userId: 'u1', kind: 'outbound', orderId: null, fulfillment: 'ship', status: 'solicitado', totalCents: 17400, stripePaymentIntentId: 'pi_1' as string | null };

function build(row: Partial<typeof ROW>, stripe: Record<string, unknown>) {
  const prisma = {
    shipmentRequest: { findUnique: jest.fn(async () => ({ ...ROW, ...row })), updateMany: jest.fn() },
    shipmentItem: { findMany: jest.fn(async () => []) },
    $transaction: jest.fn(),
  };
  const svc = new ShipmentsService(prisma as never, {} as never, stripe as never);
  return { prisma, svc };
}
const codeOf = async (p: Promise<unknown>) => p.then(() => 'ok', (e) => `${e.getStatus?.()}:${e.code ?? e.getResponse?.()?.error?.code}`);
const down = jest.fn(async () => {
  throw new Error('stripe down');
});

describe('💰 §RETIRO-PAGO — reanudar con Stripe caído no escribe nada', () => {
  it.each([
    ['crear el PI', { stripePaymentIntentId: null }, { createPaymentIntent: down }],
    ['leer el PI', {}, { retrievePaymentIntent: down }],
    ['leer la ficha de pago', {}, { retrievePaymentIntent: jest.fn(async () => ({ id: 'pi_1', status: 'requires_action', clientSecret: 'sec' })), getPendingVoucherExpiry: down }],
  ])('%s ⇒ 503 PAYMENT_PROVIDER_UNAVAILABLE', async (_n, row, stripe) => {
    const { prisma, svc } = build(row, stripe);
    expect(await codeOf(svc.resumePayment('u1', 's1'))).toBe('503:PAYMENT_PROVIDER_UNAVAILABLE');
    expect(prisma.shipmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('`getPendingVoucherExpiry({throwOnError})` propaga el fallo de lectura; sin la opción devuelve null', async () => {
    const svc = new StripeService({ get: () => undefined } as never);
    Object.defineProperty(svc, 'stripe', { value: { paymentIntents: { retrieve: down } } });
    await expect(svc.getPendingVoucherExpiry('pi_1', { throwOnError: true })).rejects.toThrow('stripe down');
    await expect(svc.getPendingVoucherExpiry('pi_1')).resolves.toBeNull();
  });
});

describe('💰 §RETIRO-PAGO §3 — un pago rechazado no cancela el retiro', () => {
  function payments() {
    const prisma = {
      order: { findUnique: jest.fn(async () => null) },
      shipmentRequest: { findUnique: jest.fn(async () => ({ id: 's1', status: 'solicitado' })) },
      $transaction: jest.fn(),
    };
    const svc = Object.assign(Object.create(PaymentsService.prototype), { prisma, logger: { debug: jest.fn() } }) as PaymentsService;
    return { prisma, svc };
  }

  it('`payment_failed` no abre ninguna escritura', async () => {
    const { prisma, svc } = payments();
    await svc.onPaymentFailed('pi_1', { type: 'card_error', code: 'card_declined' });
    await svc.onPaymentFailed('pi_1');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('`canceled` sigue cancelando', async () => {
    const { prisma, svc } = payments();
    await svc.onPaymentCanceled('pi_1');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});

describe('💰 §RETIRO-PAGO §7 — «Reposiciones: cuenta la pieza vigente de la cadena»', () => {
  const db = (current: { ownerUserId: string; status: string }) => ({
    shipmentItem: { findMany: jest.fn(async () => [{ inventoryItemId: 'vieja' }]) },
    replacementCase: {
      findMany: jest.fn(async (a: { where: { originalInventoryItemId?: { in: string[] } } }) =>
        a.where.originalInventoryItemId?.in.includes('vieja') ? [{ originalInventoryItemId: 'vieja', replacementInventoryItemId: 'nueva' }] : [],
      ),
    },
    inventoryItem: { findMany: jest.fn(async () => [{ id: 'nueva', ownershipStatus: 'settled', ...current }]) },
    orderItem: { findMany: jest.fn(async () => []) },
    paymentRefund: { findMany: jest.fn(async () => []) },
  });

  it('repuesta en custodia del cliente ⇒ sana; si la vigente ya no es suya ⇒ compra deshecha', async () => {
    expect(await withdrawalCardsVerdict(db({ ownerUserId: 'u1', status: 'in_custody' }) as never, 's1', 'u1')).toEqual({ blocked: false, purchaseUndone: false });
    expect(await withdrawalCardsVerdict(db({ ownerUserId: 'otro', status: 'listed' }) as never, 's1', 'u1')).toEqual({ blocked: true, purchaseUndone: true });
  });
});
