/**
 * §CREDITO-TIENDA, gate: CT-1 (el correo de oferta con crédito no afirma un depósito) y la reversa de SC-4 en M7.
 */
import { sellOfferTemplate } from '../src/modules/buylist/buylist-mail.templates';
import { partOfRefund } from '../src/modules/admin/pnl-credit-refunds';

const params = (creditNetCents: number | null) => ({
  folio: 'sr-1',
  lines: [{ cardName: 'Charizard', setName: 'Base', cardNumber: '4', finish: 'holofoil' as const, offeredPriceCents: 50_000 }],
  grossCents: 50_000,
  shippingFeeCents: 18_000,
  netCents: 32_000,
  creditNetCents,
  acceptDeadlineAt: new Date('2027-01-05T18:00:00Z'),
  portalUrl: 'https://example.test/sell/sr-1',
});
const DEPOSIT = /se te deposit|deposited to you|we deposit/i;

describe('CT-1 — correo de oferta', () => {
  it.each([
    ['es', /Eliges al aceptar/, /Lo eliges al aceptar/],
    ['en', /You choose when you accept/, /You choose when you accept/],
  ])('%s con crédito: las dos cantidades y que elige al aceptar; ningún «se te deposita»', (locale, preheader, body) => {
    const m = sellOfferTemplate(params(37_000), 'Ash', locale);
    for (const part of [m.html!, m.text]) {
      expect(part).not.toMatch(DEPOSIT);
      expect(part).toContain('$320.00');
      expect(part).toContain('$370.00');
    }
    expect(m.html).toMatch(preheader);
    expect(m.text).toMatch(body);
  });

  it.each(['es', 'en'])('%s sin crédito: como hoy', (locale) => {
    const m = sellOfferTemplate(params(null), 'Ash', locale);
    expect(m.text).toMatch(locale === 'es' ? /SE TE DEPOSITAN: / : /DEPOSITED TO YOU: /);
    expect(m.text).toMatch(locale === 'es' ? /La cifra que se te deposita es/ : /The amount deposited to you is/);
    expect(m.text).not.toMatch(/crédito en tienda|store credit/i);
  });
});

describe('SC-4 — la reversa resta en M7 exactamente lo que el abono sumó', () => {
  it('cada componente de +x y −x se anula', () => {
    const row = { amountCents: 30_000, merchandiseCents: 30_000, merchandiseIvaCents: 4_137, shippingCents: 0, shippingIvaCents: 0, processingFeeCents: 0, compensationCents: 0 };
    const a = partOfRefund(row, 11_111);
    const b = partOfRefund(row, -11_111);
    for (const k of Object.keys(a) as (keyof typeof a)[]) expect(a[k] + b[k]).toBe(0);
  });
});
