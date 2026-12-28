import { describe, it, expect } from 'vitest';
import { mockBountyRejection, mockBountySuggestions } from './bounty-suggestions';
import { mockMarketReferenceForVariant, mockSuggestedBuyCents } from './fixtures';

/** §BOUNTY-SUGERENCIAS §3 · criterio 17 (la simulación contesta como el servidor). Datos de la semilla. */
describe('simulación: `cardId` y `finish` son filtros opcionales e independientes', () => {
  const all = mockBountySuggestions().rows;
  const keys = (rows: typeof all) => rows.map((r) => `${r.cardId}|${r.finish}`);

  it('solo `cardId`: todas las variantes de esa carta', () => {
    const expected = all.filter((r) => r.cardId === 'c-eevee');
    expect(expected.length).toBeGreaterThan(1);
    expect(keys(mockBountySuggestions({ cardId: 'c-eevee' }).rows)).toEqual(keys(expected));
  });

  it('solo `finish`: todas las cartas con ese acabado', () => {
    const expected = all.filter((r) => r.finish === 'holofoil');
    expect(expected.length).toBeGreaterThan(1);
    expect(keys(mockBountySuggestions({ finish: 'holofoil' }).rows)).toEqual(keys(expected));
  });

  it('los dos: una fila; vacío es como ausente', () => {
    expect(keys(mockBountySuggestions({ cardId: 'c-eevee', finish: 'normal' }).rows)).toEqual(['c-eevee|normal']);
    expect(mockBountySuggestions({ cardId: '' }).rows).toHaveLength(all.length);
  });
});

describe('simulación: `skipped` sigue los filtros y `cardId` se valida como el servidor (§3)', () => {
  const total = (s: { noMarket: number; ruleAboveMarket: number; manualBuyPrice: number }) =>
    s.noMarket + s.ruleAboveMarket + s.manualBuyPrice;

  it('sin filtros cuenta todo; con filtro, solo lo que pasa', () => {
    expect(mockBountySuggestions().skipped).toEqual({ noMarket: 3, ruleAboveMarket: 2, manualBuyPrice: 1 });
    expect(mockBountySuggestions({ cardId: 'c-pikachu' }).skipped).toEqual({ noMarket: 2, ruleAboveMarket: 0, manualBuyPrice: 0 });
    expect(total(mockBountySuggestions({ finish: 'holofoil' }).skipped)).toBe(3);
    expect(total(mockBountySuggestions({ cardId: 'c-eevee', finish: 'normal' }).skipped)).toBe(0);
  });

  it('carácter de control o más de 200 ⇒ `400`; uno que no existe ⇒ vacío; solo espacios ≡ ausente', () => {
    for (const cardId of ['\u0000', 'a\u0001', '\u007f', ' \t ', 'x'.repeat(201)]) {
      expect(() => mockBountySuggestions({ cardId }), JSON.stringify(cardId)).toThrowError(
        expect.objectContaining({ status: 400, code: 'VALIDATION_ERROR' }),
      );
    }
    expect(mockBountySuggestions({ cardId: 'x' }).rows).toEqual([]);
    expect(mockBountySuggestions({ cardId: '   ' }).rows).toHaveLength(mockBountySuggestions().rows.length);
  });
});

describe('simulación: el `PUT` rechaza lo que el servidor rechaza', () => {
  const card = 'c-eevee';
  const rate = mockSuggestedBuyCents(card, 'normal')!;
  const code = (bounty: unknown) => mockBountyRejection(card, 'normal', { bounty } as never)?.code ?? null;

  it('empatar la tarifa (bajo el mercado) es `BOUNTY_BELOW_RULE` con las cifras del servidor; un centavo más pasa', () => {
    expect(rate).toBeLessThan(mockMarketReferenceForVariant(card, 'normal')!);
    const error = mockBountyRejection(card, 'normal', { bounty: { enabled: true, priceCents: rate, targetQty: 2 } });
    expect(error?.code).toBe('BOUNTY_BELOW_RULE');
    expect(error?.details).toEqual({
      curveQuoteCents: rate,
      marketMxnCents: mockMarketReferenceForVariant(card, 'normal'),
      priceCents: rate,
    });
    expect(code({ enabled: true, priceCents: rate + 1, targetQty: 2 })).toBeNull();
  });

  it.each([
    [{ enabled: true, priceCents: 12.5, targetQty: 2 }, 'VALIDATION_ERROR'],
    [{ enabled: true, priceCents: 0, targetQty: 2 }, 'VALIDATION_ERROR'],
    [{ enabled: true, priceCents: 2_147_483_648, targetQty: 2 }, 'VALIDATION_ERROR'],
    [{ enabled: 'si', priceCents: 99_999 }, 'VALIDATION_ERROR'],
    [{ enabled: true }, 'BOUNTY_PRICE_REQUIRED'],
    [{ enabled: true, priceCents: 99_999, targetQty: 0 }, 'BOUNTY_TARGET_REQUIRED'],
    [{ enabled: true, priceCents: 99_999, targetQty: 1.5 }, 'BOUNTY_TARGET_REQUIRED'],
    [{ enabled: true, priceCents: 99_999, targetQty: null }, 'BOUNTY_TARGET_REQUIRED'],
    [{ enabled: false, targetQty: 0 }, 'VALIDATION_ERROR'],
  ])('%j ⇒ %s', (bounty, expected) => {
    expect(code(bounty)).toBe(expected);
  });
});
