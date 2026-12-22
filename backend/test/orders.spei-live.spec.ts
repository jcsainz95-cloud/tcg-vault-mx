/**
 * §SPEI-PANTALLA §2 (docs/API_CONTRACT_SPEI_PANTALLA.md) — un SPEI vigente NO se sustituye. Unitarias de `orders/spei-live.ts` y de
 * la guarda dentro de `supersedeOwnOrder`. El camino por HTTP (SP-6…10 y ataques) está en `integration/spei-pantalla.e2e-spec.ts`.
 */
import { PI_ATTACH_WINDOW_MS, SpeiLiveOrder, isProtectedSpei, splitLiveSpei } from '../src/modules/orders/spei-live';
import { OrdersService, OwnReservation } from '../src/modules/orders/orders.service';
import { GuestCheckoutService, sameShipTarget } from '../src/modules/orders/guest-checkout.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import { StripeService } from '../src/modules/payments/stripe.service';

const NOW = new Date('2026-12-22T12:00:00.000Z');
const later = new Date(NOW.getTime() + 3_600_000);
const order = (over: Partial<SpeiLiveOrder> = {}): SpeiLiveOrder => ({
  id: 'o1',
  orderNumber: 'TCG-000001',
  status: 'pending',
  paymentMethod: 'spei',
  paymentExpiresAt: later,
  stripePaymentIntentId: 'pi_1',
  createdAt: new Date(NOW.getTime() - 10 * 60_000),
  ...over,
});
const own = (over: Partial<SpeiLiveOrder> = {}, items: string[] = ['a']): OwnReservation =>
  ({ order: { ...order(over), items: items.map((inventoryItemId) => ({ inventoryItemId })) }, heldItemIds: items, heldAlive: true }) as never;

describe('isProtectedSpei — vigente = pending + spei + paymentExpiresAt > ahora, con la excepción de §2.5', () => {
  it.each([
    ['vigente con PI', {}, true],
    ['tarjeta', { paymentMethod: 'card' }, false],
    ['ya no pending', { status: 'failed' }, false],
    ['vencido (= ahora)', { paymentExpiresAt: NOW }, false],
    ['sin plazo', { paymentExpiresAt: null }, false],
    ['sin PI y recién creado (su petición aún habla con Stripe)', { stripePaymentIntentId: null, createdAt: new Date(NOW.getTime() - PI_ATTACH_WINDOW_MS + 1) }, true],
    ['sin PI y creado hace ≥ 2 min (nunca hubo CLABE)', { stripePaymentIntentId: null, createdAt: new Date(NOW.getTime() - PI_ATTACH_WINDOW_MS) }, false],
  ] as [string, Partial<SpeiLiveOrder>, boolean][])('%s ⇒ %s', (_n, over, expected) => {
    expect(isProtectedSpei(order(over), NOW.getTime())).toBe(expected);
  });
});

describe('splitLiveSpei — reuso, 409 o intacto', () => {
  const run = (list: OwnReservation[], cartIds: string[], o: { same?: string; accessories?: string } = {}) =>
    splitLiveSpei(list, {
      cartIds,
      now: NOW,
      isSameCheckout: async (x) => x.order.id === o.same,
      hasSameAccessories: async (x) => x.order.id === o.accessories,
    });

  it('mismo checkout ⇒ reuso de ese pedido y nada que sustituir (aunque haya otra reserva propia)', async () => {
    const r = await run([own({ id: 'c', paymentMethod: 'card' }, []), own()], ['a'], { same: 'o1' });
    expect(r.reuse?.order.id).toBe('o1');
    expect(r.replaceable).toEqual([]);
  });

  it('comparte una pieza ⇒ 409 con details del pedido propio', async () => {
    await expect(run([own({}, ['a', 'b'])], ['b', 'z'])).rejects.toMatchObject({
      code: 'PAYMENT_IN_PROGRESS',
      details: { orderId: 'o1', orderNumber: 'TCG-000001', paymentMethod: 'spei', paymentExpiresAt: later.toISOString() },
    });
  });

  it('pedido sin piezas con el mismo carrito de accesorios ⇒ 409', async () => {
    await expect(run([own({}, [])], [], { accessories: 'o1' })).rejects.toMatchObject({ code: 'PAYMENT_IN_PROGRESS' });
  });

  it('sin nada en común ⇒ el SPEI queda fuera de la sustitución; las demás siguen', async () => {
    const card = own({ id: 'c', paymentMethod: 'card' }, ['z']);
    const r = await run([own(), own({ id: 'acc' }, []), card], ['z']);
    expect(r.reuse).toBeNull();
    expect(r.replaceable).toEqual([card]);
  });

  it('vencido ⇒ sustituible como hoy, aunque comparta piezas', async () => {
    const dead = own({ paymentExpiresAt: new Date(NOW.getTime() - 1) });
    const r = await run([dead], ['a']);
    expect(r.replaceable).toEqual([dead]);
  });

  it('con dos que chocan, el 409 nombra el más antiguo', async () => {
    const older = own({ id: 'old', createdAt: new Date(NOW.getTime() - 3_600_000) }, ['b']);
    await expect(run([own(), older], ['a', 'b'])).rejects.toMatchObject({ details: { orderId: 'old' } });
  });
});

describe('supersedeOwnOrder — guarda §2.4: un SPEI vigente no se cancela venga de donde venga la llamada', () => {
  const build = (fresh: SpeiLiveOrder) => {
    const prisma = {
      order: { findUnique: jest.fn(async () => fresh), updateMany: jest.fn(async () => ({ count: 1 })) },
      inventoryItem: { updateMany: jest.fn(async () => ({ count: 1 })), findMany: jest.fn(async () => []) },
      orderAccessoryLine: { findMany: jest.fn(async () => []), updateMany: jest.fn(async () => ({ count: 0 })) },
    };
    const stripe = { getPendingVoucherExpiry: jest.fn(async () => null), cancelPaymentIntent: jest.fn(async () => ({ status: 'canceled' })) };
    const svc = new OrdersService(prisma as unknown as PrismaService, {} as never, {} as unknown as SettingsService, stripe as unknown as StripeService, {} as never);
    return { svc, prisma, stripe };
  };
  const live = () => order({ paymentExpiresAt: new Date(Date.now() + 3_600_000), createdAt: new Date(Date.now() - 600_000) });

  it('vigente ⇒ 409, 0 cancelaciones y 0 escrituras', async () => {
    const o = live();
    const { svc, prisma, stripe } = build(o);
    await expect(svc.supersedeOwnOrder(prisma as never, { order: { ...o, items: [] } as never, heldItemIds: [], heldAlive: true })).rejects.toMatchObject({ code: 'PAYMENT_IN_PROGRESS' });
    expect(stripe.cancelPaymentIntent).not.toHaveBeenCalled();
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
    expect(prisma.inventoryItem.updateMany).not.toHaveBeenCalled();
  });

  it('el PI apareció después de la lectura de `own` (≥ 2 min) ⇒ decide con lo releído: 409', async () => {
    const o = live();
    const { svc, prisma, stripe } = build(o);
    await expect(svc.supersedeOwnOrder(prisma as never, { order: { ...o, stripePaymentIntentId: null, items: [] } as never, heldItemIds: [], heldAlive: true })).rejects.toMatchObject({ code: 'PAYMENT_IN_PROGRESS' });
    expect(stripe.cancelPaymentIntent).not.toHaveBeenCalled();
  });

  it('vencido ⇒ se sustituye como hoy', async () => {
    const o = order({ paymentExpiresAt: new Date(Date.now() - 1000) });
    const { svc, prisma, stripe } = build(o);
    await svc.supersedeOwnOrder(prisma as never, { order: { ...o, items: [] } as never, heldItemIds: [], heldAlive: false });
    expect(stripe.cancelPaymentIntent).toHaveBeenCalledWith('pi_1');
    expect(prisma.order.updateMany).toHaveBeenCalled();
  });
});

describe('§2.2 — corregir datos a domicilio exige mismo CP y mismo costo de envío', () => {
  const at = (postalCode: string) => ({ recipientName: 'N', phone: '5500000000', line1: 'x', postalCode });
  const frozen = (over: Record<string, unknown> = {}) => ({ shippingAddressSnapshot: at('06600'), shippingQuoteSnapshot: null, shippingFeeCents: 17_500, ...over }) as never;
  it.each([
    ['mismo CP, sin cotización por CP', {}, '06600', null, true],
    ['otro CP', {}, '64000', null, false],
    ['mismo CP, misma tarifa', {}, '06600', { feeCents: 17_500 }, true],
    ['mismo CP, otra tarifa', {}, '06600', { feeCents: 19_900 }, false],
    ['envío gratis congelado: sigue en 0', { shippingFeeCents: 0, shippingQuoteSnapshot: { free: 'threshold' } }, '06600', { feeCents: 0 }, true],
    ['envío gratis por código, la tarifa de referencia no se cobra', { shippingFeeCents: 0, shippingQuoteSnapshot: { free: 'code' } }, '06600', { feeCents: 19_900 }, true],
  ] as [string, Record<string, unknown>, string, { feeCents: number } | null, boolean][])('%s ⇒ %s', (_n, over, cp, quote, expected) => {
    expect(sameShipTarget(frozen(over), at(cp), quote)).toBe(expected);
  });
});

describe('§2.2 — la escritura de los datos corregidos', () => {
  const block = { kind: 'spei' };
  const run = (count: number, readable = true) => {
    const tx = { order: { updateMany: jest.fn(async () => ({ count })) }, auditLog: { create: jest.fn(async () => ({})) } };
    const svc = Object.create(GuestCheckoutService.prototype) as { orders: unknown; updateLiveContact: (t: unknown, o: unknown, a: object) => Promise<unknown> };
    svc.orders = { speiPaymentOf: jest.fn(async () => (readable ? block : null)) };
    return { tx, result: svc.updateLiveContact(tx, order(), { phone: '5587654321' }) };
  };
  it('condicionada a `pending`, solo los datos, auditoría sin valores, y devuelve las instrucciones ya leídas', async () => {
    const { tx, result } = run(1);
    await expect(result).resolves.toBe(block);
    expect(tx.order.updateMany).toHaveBeenCalledWith({ where: { id: 'o1', status: 'pending' }, data: { shippingAddressSnapshot: { phone: '5587654321' } } });
    expect(tx.auditLog.create).toHaveBeenCalledWith({ data: { actorUserId: null, actorRole: null, action: 'order.contact_updated', entityType: 'Order', entityId: 'o1' } });
  });
  it('el pedido dejó de estar `pending` (pago en paralelo) ⇒ 409 y sin auditoría', async () => {
    const { tx, result } = run(0);
    await expect(result).rejects.toMatchObject({ code: 'PAYMENT_IN_PROGRESS' });
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
  it('SP-14: las instrucciones ya no se leen (el dinero llegó a Stripe) ⇒ 409 ANTES de escribir: nunca escribir y luego fallar', async () => {
    const { tx, result } = run(1, false);
    await expect(result).rejects.toMatchObject({ code: 'PAYMENT_IN_PROGRESS' });
    expect(tx.order.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});
