/**
 * §CREDITO-TIENDA — dinero PURO (`common/store-credit.ts`) y los tres diales (§5). Sin infra.
 */
import {
  creditLineCents,
  creditNetCents,
  parseStoreCreditConfig,
  planStoreCreditSpend,
  splitRefundCents,
  STORE_CREDIT_CARD_MIN_CENTS,
  toCreditProjectionLines,
} from '../src/common/store-credit';
import { MAX_CENTS } from '../src/common/money';
import { StripeService } from '../src/modules/payments/stripe.service';
import { projectPayoutNetCents } from '../src/modules/buylist/buylist-payout';
import { SETTING_DEFAULTS, SETTING_DTO_MAP, SETTING_VALIDATORS, SettingKey } from '../src/modules/settings/settings.constants';

const line = (cashCents: number, over: Partial<Parameters<typeof creditLineCents>[0]> = {}) =>
  creditLineCents({ cashCents, bonusPct: 10, capMarketCents: null, productType: 'raw', ...over });

describe('§1.2 la línea en crédito', () => {
  it('700 → 770 (raw y graded)', () => {
    expect(line(700)).toBe(770);
    expect(line(700, { productType: 'graded' })).toBe(770);
  });
  it('el mercado es el tope; mercado menor que el efectivo ⇒ efectivo; sin mercado ⇒ sin tope', () => {
    expect(line(700, { capMarketCents: 730 })).toBe(730);
    expect(line(700, { capMarketCents: 500 })).toBe(700);
    expect(line(700, { capMarketCents: null })).toBe(770);
    expect(line(700, { capMarketCents: undefined })).toBe(770);
    expect(line(700, { capMarketCents: 0 })).toBe(770);
    expect(line(700, { capMarketCents: -1 })).toBe(770);
  });
  it('un solo redondeo, hacia abajo', () => {
    expect(line(999)).toBe(1098); // 1098.9
    expect(line(1)).toBe(1);
  });
  it('el sellado no lleva extra; efectivo ≤ 0 se queda igual; pct 0 o null ⇒ efectivo', () => {
    expect(line(700, { productType: 'sealed' })).toBe(700);
    expect(line(700, { productType: 'accessory' })).toBe(700);
    expect(line(0)).toBe(0);
    expect(line(-5)).toBe(-5);
    expect(line(700, { bonusPct: 0 })).toBe(700);
    expect(line(700, { bonusPct: null })).toBe(700);
  });
  it('no desborda Int32 y rechaza entradas que no son centavos o un pct fuera de rango', () => {
    expect(line(MAX_CENTS, { bonusPct: 50 })).toBe(MAX_CENTS);
    expect(() => line(7.5)).toThrow();
    expect(() => line(700, { bonusPct: 51 })).toThrow();
    expect(() => line(700, { bonusPct: 1.5 })).toThrow();
  });
});

describe('§1.4 el neto', () => {
  it('700−180 = 520 efectivo; 770−180 = 590 crédito; nunca negativo', () => {
    expect(creditNetCents(770, 180)).toBe(590);
    expect(creditNetCents(770, null)).toBe(770);
    expect(creditNetCents(100, 180)).toBe(0);
  });
  it('las líneas convertidas se suman con projectPayoutNetCents, sin mutar las de efectivo', () => {
    const lines = [
      { id: 'a', offerDecision: 'buy' as const, itemStatus: 'cotizada' as const, productType: 'raw', creditCapMarketCents: null, offeredPriceCents: 700, revisedPriceCents: null, approvedPriceCents: null, revisionState: null },
      { id: 'b', offerDecision: 'buy' as const, itemStatus: 'aprobada' as const, productType: 'raw', creditCapMarketCents: 320, offeredPriceCents: 400, revisedPriceCents: null, approvedPriceCents: 300, revisionState: null },
    ];
    const credit = toCreditProjectionLines(lines, 10);
    expect(credit[1]).toMatchObject({ offeredPriceCents: 400, approvedPriceCents: 320, revisedPriceCents: null });
    expect(projectPayoutNetCents({ lines: credit, offerShippingFeeCents: 180 })).toMatchObject({ grossCents: 1090, netCents: 910 });
    expect(lines[0].offeredPriceCents).toBe(700);
  });
});

describe('§2 el gasto en el checkout', () => {
  const plan = (balanceCents: number, eligibleCents: number, totalCents: number, frozen = false) =>
    planStoreCreditSpend({ balanceCents, eligibleCents, totalCents, frozen });

  it('el mínimo de tarjeta es el de Stripe', () => expect(STORE_CREDIT_CARD_MIN_CENTS).toBe(StripeService.MIN_CHARGE_CENTS));
  it('min(saldo, elegible)', () => {
    expect(plan(3000, 10000, 12000)).toEqual({ appliedCents: 3000, cardCents: 9000, unavailableReason: null });
    expect(plan(30000, 10000, 12000)).toEqual({ appliedCents: 10000, cardCents: 2000, unavailableReason: null });
  });
  it('resto 500 ⇒ se aplica menos y la tarjeta paga 1000; resto 1000 exacto se queda', () => {
    expect(plan(4500, 4500, 5000)).toEqual({ appliedCents: 4000, cardCents: 1000, unavailableReason: null });
    expect(plan(4000, 4000, 5000)).toEqual({ appliedCents: 4000, cardCents: 1000, unavailableReason: null });
  });
  it('resto 0 ⇒ todo con crédito', () => expect(plan(9000, 5000, 5000)).toEqual({ appliedCents: 5000, cardCents: 0, unavailableReason: null }));
  it('si dejar MX$10 no deja nada que aplicar ⇒ no se usa', () => {
    expect(plan(900, 900, 1000)).toEqual({ appliedCents: 0, cardCents: 1000, unavailableReason: 'below_card_minimum' });
  });
  it('nada elegible, congelada y saldo 0', () => {
    expect(plan(900, 0, 1000).unavailableReason).toBe('nothing_eligible');
    expect(plan(900, 900, 5000, true)).toEqual({ appliedCents: 0, cardCents: 5000, unavailableReason: 'frozen' });
    expect(plan(0, 900, 5000)).toEqual({ appliedCents: 0, cardCents: 5000, unavailableReason: null });
  });
});

describe('§4 el reparto de un reembolso', () => {
  const split = (T: number, K: number, R: number, C: number, A: number) =>
    splitRefundCents({ totalCents: T, creditConsumedCents: K, priorCents: R, priorCreditCents: C, amountCents: A });

  it('total ⇒ cada vía recupera lo que puso', () => expect(split(5000, 3000, 0, 0, 5000)).toEqual({ creditCents: 3000, cardCents: 2000 }));
  it('sin crédito consumido ⇒ todo a tarjeta, también la compensación', () => expect(split(5000, 0, 0, 0, 7000)).toEqual({ creditCents: 0, cardCents: 7000 }));
  it('100 % crédito ⇒ todo a crédito', () => expect(split(5000, 5000, 1000, 1000, 4000)).toEqual({ creditCents: 4000, cardCents: 0 }));
  it('lo que excede T − R va entero en crédito si hubo crédito', () => {
    expect(split(5000, 1000, 0, 0, 6000)).toEqual({ creditCents: 2000, cardCents: 4000 });
    expect(split(5000, 1000, 5000, 1000, 800)).toEqual({ creditCents: 800, cardCents: 0 });
  });
  it('con la tarjeta ya agotada (parcial del panel de Stripe) el resto cae en crédito, sin pasar de K', () => {
    // Stripe devolvió 2000 (todo lo de tarjeta) sin tocar crédito.
    expect(split(5000, 3000, 2000, 0, 3000)).toEqual({ creditCents: 3000, cardCents: 0 });
    // Devolvió MÁS tarjeta de la que cabe: nunca más crédito que el consumido.
    expect(split(5000, 3000, 4000, 0, 1000)).toEqual({ creditCents: 1000, cardCents: 0 });
  });
  it('importes grandes sin perder centavos (BigInt)', () => {
    expect(split(2_000_000_001, 1_999_999_999, 0, 0, 2_000_000_001)).toEqual({ creditCents: 1_999_999_999, cardCents: 2 });
  });
  it('rechaza datos incoherentes', () => {
    expect(() => split(5000, 6000, 0, 0, 1)).toThrow();
    expect(() => split(5000, 0, 100, 200, 1)).toThrow();
  });

  it('N parciales en cualquier orden nunca superan ninguna vía y suman exacto (incluida una fila fallida)', () => {
    let seed = 20261231;
    const rnd = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    for (let i = 0; i < 3000; i++) {
      const T = 1 + rnd(i % 2 ? 40 : 100_000);
      const K = rnd(T + 1);
      let R = 0;
      let C = 0;
      let card = 0;
      let failed = false;
      while (R < T) {
        const A = 1 + rnd(T - R);
        const s = split(T, K, R, C, A);
        expect(s.creditCents + s.cardCents).toBe(A);
        expect(Math.min(s.creditCents, s.cardCents)).toBeGreaterThanOrEqual(0);
        C += s.creditCents;
        if (!failed && rnd(4) === 0) {
          // Fila fallida: la tarjeta no salió; el crédito abonado sí queda comprometido.
          failed = true;
          R += s.creditCents;
        } else {
          card += s.cardCents;
          R += A;
        }
        expect(C).toBeLessThanOrEqual(K);
        expect(card).toBeLessThanOrEqual(T - K);
      }
      expect({ C, card }).toEqual({ C: K, card: T - K });
    }
  });
});

describe('§5 los tres diales', () => {
  it('nacen: apagado, 10 %, solo cartas sueltas; expuestos en M10', () => {
    expect(SETTING_DEFAULTS[SettingKey.STORE_CREDIT_ENABLED]).toBe('off');
    expect(SETTING_DEFAULTS[SettingKey.STORE_CREDIT_BONUS_PCT]).toBe(10);
    expect(SETTING_DEFAULTS[SettingKey.STORE_CREDIT_SCOPE]).toEqual(['raw']);
    expect(SETTING_DTO_MAP.storeCreditEnabled).toBe('store_credit_enabled');
    expect(SETTING_DTO_MAP.storeCreditBonusPct).toBe('store_credit_bonus_pct');
    expect(SETTING_DTO_MAP.storeCreditScope).toBe('store_credit_scope');
  });
  it('validadores', () => {
    const ok = (k: typeof SettingKey[keyof typeof SettingKey], v: unknown) => SETTING_VALIDATORS[k](v) === null;
    expect([ok('store_credit_enabled', 'on'), ok('store_credit_enabled', 'off'), ok('store_credit_enabled', true)]).toEqual([true, true, false]);
    expect([0, 10, 50, -1, 51, 10.5, '10'].map((v) => ok('store_credit_bonus_pct', v))).toEqual([true, true, true, false, false, false, false]);
    expect(
      [['raw'], [], ['raw', 'graded', 'sealed', 'accessory'], ['raw', 'raw'], ['otro'], 'raw'].map((v) => ok('store_credit_scope', v)),
    ).toEqual([true, true, true, false, false, false]);
  });
  it('la lectura cierra en falso', () => {
    expect(parseStoreCreditConfig({ enabled: true, bonusPct: 99, scope: 'raw' })).toEqual({ enabled: false, bonusPct: 0, scope: [] });
    expect(parseStoreCreditConfig({ enabled: 'on', bonusPct: 10, scope: ['raw', 'x'] })).toEqual({ enabled: true, bonusPct: 10, scope: ['raw'] });
  });
});
