import { describe, it, expect } from 'vitest';
import { mockBountySuggestions } from './bounty-suggestions';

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
