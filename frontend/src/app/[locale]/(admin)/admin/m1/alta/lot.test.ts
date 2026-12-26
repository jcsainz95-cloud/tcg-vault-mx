import { describe, expect, it } from 'vitest';
import { costCents, folioRange, lotCardOf, MAX_LINES, newLine, parsePct, tapCard, type LotLine } from './lot';
import { CARD_A, card } from './testkit';

const line = (patch: Partial<LotLine> = {}): LotLine => ({ ...newLine(lotCardOf(CARD_A)), ...patch });

describe('§ALTA-LOTE modelo', () => {
  it('criterio 15 · cero, vacío o «1.2.3» sin regalo = falta; el único cero es el regalo', () => {
    for (const bad of ['', '0', '0.00', '1.2.3', 'abc', '-4', '1.234', '2000000']) {
      expect(costCents(line({ cost: bad, costTouched: true }), 500)).toBeNull();
    }
    expect(costCents(line({ cost: '12.50', costTouched: true }), null)).toBe(1250);
    expect(costCents(line({ gift: true }), null)).toBe(0);
    // Sin teclear, vale el sugerido; sin sugerido (operador), falta.
    expect(costCents(line(), 11111)).toBe(11111);
    expect(costCents(line(), null)).toBeNull();
  });

  it('tope de 200 líneas: una carta nueva no agrega; una presente sí suma', () => {
    const lines = Array.from({ length: MAX_LINES }, (_, i) => newLine(lotCardOf(card(`k${i}`, `K${i}`))));
    const extra = tapCard(lines, lotCardOf(CARD_A));
    expect(extra.full).toBe(true);
    expect(extra.lines).toHaveLength(MAX_LINES);
    expect(tapCard(lines, lines[0].card).lines[0].qty).toBe(2);
  });

  it('% de aportación entero 0..100', () => {
    expect(parsePct('70')).toBe(70);
    expect(parsePct('101')).toBeNull();
    expect(parsePct('')).toBeNull();
    expect(parsePct('7.5')).toBeNull();
  });

  it('rango de folios solo si son consecutivos', () => {
    expect(folioRange(['INV-000101', 'INV-000102', 'INV-000103'])).toEqual({ from: 'INV-000101', to: 'INV-000103' });
    expect(folioRange(['INV-000101', 'INV-000103'])).toBeNull();
    expect(folioRange(['INV-000101'])).toBeNull();
  });
});
