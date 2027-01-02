import { deliveredToSellerCents, retainedShippingFeeCents } from '../src/modules/admin/pnl-buylist';
import { BuylistService } from '../src/modules/buylist/buylist.service';
/** §CREDITO-TIENDA B1 — lo puro del lado de la compra: tope de mercado por versión y cifras en crédito de una solicitud. */
import { creditCapOfDecision, creditNetIfAccepted, sellStoreCreditOf } from '../src/modules/buylist/buylist-store-credit';

const line = (over: Record<string, unknown> = {}) => ({
  id: 'a',
  offerDecision: 'buy',
  itemStatus: 'cotizada',
  productType: 'raw',
  creditCapMarketCents: null as number | null,
  offeredPriceCents: 700,
  approvedPriceCents: null,
  ...over,
});
const row = (over: Record<string, unknown> = {}) => ({
  status: 'ofertada',
  offerState: 'sent',
  storeCreditBonusPct: 10,
  payoutMethod: 'spei' as const,
  offerShippingFeeCents: 180,
  ...over,
});

describe('creditCapOfDecision', () => {
  it('inglés: el mercado de la versión; español: ya castigado; sin referencia: sin tope', () => {
    expect(creditCapOfDecision({ referenceMxnCents: 1000, language: 'en' })).toBe(1000);
    expect(creditCapOfDecision({ referenceMxnCents: 1000, language: 'es', breakdown: { languagePenalty: { pct: 15 } } })).toBe(850);
    expect(creditCapOfDecision({ referenceMxnCents: null })).toBeNull();
    expect(creditCapOfDecision({ referenceMxnCents: 0 })).toBeNull();
    expect(creditCapOfDecision(null)).toBeNull();
  });
});

describe('sellStoreCreditOf', () => {
  it('700 y 10 % con guía 180 ⇒ 520 efectivo, 590 crédito; en persona ⇒ 700 / 770', () => {
    expect(sellStoreCreditOf(row(), [line()], true)).toMatchObject({ grossCents: 770, netCents: 590, cashNetCents: 520 });
    expect(sellStoreCreditOf(row({ offerShippingFeeCents: 0 }), [line()], true)).toMatchObject({ netCents: 770, cashNetCents: 700 });
  });

  it('el mercado topa el extra y el sellado no lo recibe', () => {
    expect(sellStoreCreditOf(row(), [line({ creditCapMarketCents: 730 })], true)!.grossCents).toBe(730);
    expect(sellStoreCreditOf(row(), [line({ creditCapMarketCents: 600 })], true)!.grossCents).toBe(700);
    expect(sellStoreCreditOf(row(), [line({ productType: 'sealed' })], true)!.grossCents).toBe(700);
  });

  it('rechazada fuera de las dos cifras; sin porcentaje, cerrada o apagado sin elegir ⇒ null', () => {
    const lines = [line(), line({ id: 'b', itemStatus: 'rechazada' })];
    expect(sellStoreCreditOf(row(), lines, true)).toMatchObject({ grossCents: 770, lines: [{ itemId: 'a', creditCents: 770 }, { itemId: 'b', creditCents: 0 }] });
    expect(sellStoreCreditOf(row({ storeCreditBonusPct: null }), lines, true)).toBeNull();
    expect(sellStoreCreditOf(row({ status: 'rechazada' }), lines, true)).toBeNull();
    expect(sellStoreCreditOf(row(), lines, false)).toBeNull();
    expect(sellStoreCreditOf(row({ payoutMethod: 'store_credit' }), lines, false)).not.toBeNull();
    expect(sellStoreCreditOf(row({ status: 'pagada' }), lines, true)).toBeNull();
  });

  it('creditNetIfAccepted aplica el mismo tope a la baja propuesta', () => {
    const l = line({ creditCapMarketCents: 640, revisedPriceCents: 600 });
    expect(creditNetIfAccepted({ items: [l], offerShippingFeeCents: 180 }, 10, l)).toBe(640 - 180);
  });
});

describe('tope de la versión RECIBIDA (`receivedCreditCap`)', () => {
  const cap = (plan: Record<string, unknown>, replacing = false) => (BuylistService as any).receivedCreditCap(plan, replacing);
  const item = { versionMarkets: { en: 1000 }, spanishPenaltyPctAtQuote: 15 };

  it('sigue al mercado de lo recibido; la misma versión no se toca salvo que reemplace a otra', () => {
    expect(cap({ kind: 'lower', breakdown: { adjustedMarketCents: 850 }, item })).toEqual({ creditCapMarketCents: 850 });
    expect(cap({ kind: 'lower', breakdown: { adjustedMarketCents: null }, item })).toEqual({ creditCapMarketCents: null });
    expect(cap({ kind: 'nochange', breakdown: null, item })).toEqual({});
    expect(cap({ kind: 'same', breakdown: null, item, declaredKey: 'en', receivedLanguage: 'en' })).toEqual({});
    expect(cap({ kind: 'same', breakdown: null, item, declaredKey: 'en', receivedLanguage: 'en' }, true)).toEqual({ creditCapMarketCents: 1000 });
  });
});

describe('lectores de `payoutNetCents` con una pagada en crédito', () => {
  const credit = {
    approvedTotalCents: 700,
    offerGrossCents: 700,
    quotedTotalCents: 700,
    payoutNetCents: 0,
    payoutCreditGrossCents: 770,
    payoutCreditNetCents: 590,
  };
  it('envío retenido = bruto − neto en crédito; entregado = crédito', () => {
    expect(retainedShippingFeeCents(credit)).toBe(180);
    expect(deliveredToSellerCents(credit)).toBe(590);
    expect(retainedShippingFeeCents({ ...credit, payoutNetCents: 520, payoutCreditGrossCents: null, payoutCreditNetCents: null })).toBe(180);
  });
});
