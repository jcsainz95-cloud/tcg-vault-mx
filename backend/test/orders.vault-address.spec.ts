/**
 * §BOVEDA-DIRECCION (API_CONTRACT_BOVEDA_DIRECCION.md §2): qué dirección cuenta y a cuál describe el `422`; y que la regla va
 * ANTES de cualquier efecto de `createSession`.
 */
import { assertVaultPurchaseAddress } from '../src/modules/orders/vault-address';
import { OrdersService } from '../src/modules/orders/orders.service';
import { USABLE_ADDRESS_FIELDS } from './helpers/usable-address';

const row = (id: string, over: Record<string, unknown> = {}) => ({ id, isDefault: false, ...USABLE_ADDRESS_FIELDS, ...over });
const db = (rows: unknown[]) => ({ address: { findMany: jest.fn(async () => rows) } }) as never;

describe('assertVaultPurchaseAddress', () => {
  it('pide SOLO filas propias y MX, la predeterminada primero y después la más reciente', async () => {
    const fake = { address: { findMany: jest.fn(async () => [row('a')]) } };
    await assertVaultPurchaseAddress(fake as never, 'u1');
    expect(fake.address.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1', country: 'MX' },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    });
  });

  it('sin ninguna ⇒ ADDRESS_REQUIRED {field:"address"}', async () => {
    await expect(assertVaultPurchaseAddress(db([]), 'u1')).rejects.toMatchObject({ code: 'ADDRESS_REQUIRED', details: { field: 'address' } });
  });

  it.each([null, '', '   '])('destinatario %j ⇒ RECIPIENT_NAME_REQUIRED con el id de la candidata', async (recipientName) => {
    await expect(assertVaultPurchaseAddress(db([row('a', { recipientName, neighborhood: null })]), 'u1')).rejects.toMatchObject({
      code: 'RECIPIENT_NAME_REQUIRED',
      details: { field: 'recipientName', addressId: 'a' },
    });
  });

  it('incompleta ⇒ ADDRESS_INCOMPLETE con `missing` de la candidata (la primera), no de otra', async () => {
    const rows = [row('cand', { neighborhood: '  ', postalCode: '123' }), row('otra', { phone: '1' })];
    await expect(assertVaultPurchaseAddress(db(rows), 'u1')).rejects.toMatchObject({
      code: 'ADDRESS_INCOMPLETE',
      details: { addressId: 'cand', missing: ['neighborhood', 'postalCode'] },
    });
  });

  it('basta UNA utilizable, aunque la candidata esté incompleta', async () => {
    await expect(assertVaultPurchaseAddress(db([row('cand', { recipientName: null }), row('otra')]), 'u1')).resolves.toBeUndefined();
  });
});

describe('createSession — la regla va antes de cualquier efecto (§2)', () => {
  function build() {
    const prisma = {
      address: { findMany: jest.fn(async () => []) },
      billingProfile: { findUnique: jest.fn(), findFirst: jest.fn() },
      user: { findUnique: jest.fn() },
      $transaction: jest.fn(),
      $queryRaw: jest.fn(),
    };
    const stripe = { createPaymentIntent: jest.fn(), speiCapability: jest.fn() };
    const discounts = { openAttempt: jest.fn() };
    const svc = new OrdersService(prisma as never, {} as never, {} as never, stripe as never, {} as never, undefined, discounts as never);
    return { svc, prisma, stripe, discounts };
  }

  it.each([
    ['tarjeta', {}],
    ['con código', { discountCode: 'PROMO10', ip: '203.0.113.7' }],
    ['SPEI', { paymentMethod: 'spei' as const }],
  ])('%s: sin dirección ⇒ 422 y ni intento de código, ni tx, ni nextval, ni PaymentIntent', async (_n, opts) => {
    const { svc, prisma, stripe, discounts } = build();
    await expect(svc.createSession('u1', ['i1'], undefined, {}, opts)).rejects.toMatchObject({ code: 'ADDRESS_REQUIRED' });
    expect(discounts.openAttempt).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(stripe.createPaymentIntent).not.toHaveBeenCalled();
    expect(stripe.speiCapability).not.toHaveBeenCalled();
  });

  it('el rechazo de `pickup_lak` va ANTES de la regla (no se lee la libreta)', async () => {
    const { svc, prisma } = build();
    await expect(svc.createSession('u1', ['i1'], undefined, {}, { fulfillment: 'pickup_lak' })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(prisma.address.findMany).not.toHaveBeenCalled();
  });
});
