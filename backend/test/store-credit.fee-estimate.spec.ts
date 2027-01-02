/** §CREDITO-TIENDA §8 — el estimado de comisión de Stripe solo existe sobre lo cobrado a la tarjeta (`total − crédito`). */
import { makeStripeCostOf } from '../src/modules/admin/pnl-core';
import { estimateStripeFeeCents } from '../src/common/money';

const cfg = { stripePct: 0.036, stripeFixedCents: 300, stripeFeeIvaPct: 0.16 };
const db = { configSetting: { findMany: jest.fn(async () => []) } } as never;
const row = { feeConvention: 'FEE_INCLUDED', stripeFeeCents: null, processingFeeCents: 0, totalCents: 100_000, stripePaymentIntentId: 'pi_1' };

describe('estimado de comisión con crédito en tienda', () => {
  it('usa total − creditAppliedCents; todo en crédito ⇒ 0 (ni estimado); sin crédito, igual que siempre', async () => {
    const marca = { orders: 0, cents: 0 };
    const cost = makeStripeCostOf(db, marca);
    expect(await cost({ ...row, creditAppliedCents: 40_000 })).toBe(estimateStripeFeeCents(60_000, cfg));
    expect(await cost({ ...row, creditAppliedCents: 100_000, stripePaymentIntentId: 'pi_viejo' })).toBe(0);
    expect(await cost(row)).toBe(estimateStripeFeeCents(100_000, cfg));
    expect(marca.orders).toBe(2);
  });
});
