/**
 * §PRECIOS-RETENCION (RET-Q1, `docs/DECISIONES.md`) — desempate total de `isBetterRef`. Pura: aquí se prueba en los DOS sentidos, que es lo
 * que las lecturas con `ORDER BY capturedDate` no pueden probar para la regla de «misma fuente, captura más nueva».
 */
import { isBetterRef, RefRow, SOURCE_TIE_ORDER } from '../src/modules/pricing/pricing.service';

const d = (day: number) => new Date(Date.UTC(2026, 11, day));
const row = (source: string, over: Partial<RefRow> = {}): RefRow => ({
  priceMxnCents: 100, priceUsdCents: null, isManualOverride: false, source, capturedDate: d(1), evidenceDate: d(10), cardProductId: null, ...over,
});
const wins = (a: RefRow, b: RefRow) => [isBetterRef(a, b), isBetterRef(b, a)];

describe('§PRECIOS-RETENCION RET-Q1 — desempate total', () => {
  it('el orden es el de la norma', () => {
    expect(SOURCE_TIE_ORDER).toEqual(['manual', 'tcgcsv_singles', 'tcgcsv', 'tcgdex', 'cardmarket', 'pokemonpricetracker', 'poketrace']);
  });

  it.each([
    ['tcgdex', 'cardmarket'],
    ['tcgcsv_singles', 'tcgcsv'],
    ['pokemonpricetracker', 'poketrace'],
  ])('%s gana a %s aunque el otro sea más caro y de captura más nueva', (a, b) => {
    expect(wins(row(a, { priceMxnCents: 1 }), row(b, { priceMxnCents: 999, capturedDate: d(9) }))).toEqual([true, false]);
  });

  it('fuentes fuera de la lista: después de las listadas de su rango y entre sí por nombre', () => {
    expect(wins(row('cardmarket'), row('aaa_nueva'))).toEqual([true, false]);
    expect(wins(row('aaa_nueva'), row('zzz_nueva'))).toEqual([true, false]);
  });

  it('misma fuente ⇒ la `capturedDate` más nueva', () => {
    expect(wins(row('tcgdex', { capturedDate: d(5) }), row('tcgdex', { capturedDate: d(4) }))).toEqual([true, false]);
  });

  it('no cambia la precedencia anterior: la frescura efectiva decide antes que el orden de fuente', () => {
    expect(wins(row('cardmarket', { evidenceDate: d(11) }), row('tcgdex'))).toEqual([true, false]);
  });

  it('es total y coherente sobre todas las parejas de filas distintas en fuente o captura', () => {
    const rows = [...SOURCE_TIE_ORDER.filter((s) => s !== 'manual'), 'pokemontcg_io', 'otra'].flatMap((s) => [row(s), row(s, { capturedDate: d(2) })]);
    for (const a of rows)
      for (const b of rows) if (a !== b) expect([a.source, b.source, isBetterRef(a, b) !== isBetterRef(b, a)]).toEqual([a.source, b.source, true]);
  });
});
