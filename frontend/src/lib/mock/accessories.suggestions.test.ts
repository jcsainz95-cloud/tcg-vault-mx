import { beforeEach, describe, expect, it } from 'vitest';
import { mockSuggestions, resetMockAccessories } from './accessories';

/** §SURTIDO — el simulador imita la regla: uno por categoría antes de repetir y rota con `seed`. */
beforeEach(resetMockAccessories);

const SEEDS = Array.from({ length: 30 }, (_, i) => i);

describe('mockSuggestions', () => {
  it('uno por categoría, sin energías ni agotados', () => {
    for (const seed of SEEDS) {
      const items = mockSuggestions([], 3, seed);
      expect(new Set(items.map((i) => i.category)).size).toBe(items.length);
      expect(items.every((i) => i.category !== 'energy' && !i.soldOut)).toBe(true);
    }
  });

  it('misma seed ⇒ misma lista; entre seeds cambia el orden', () => {
    expect(mockSuggestions([], 3, 7)).toEqual(mockSuggestions([], 3, 7));
    expect(new Set(SEEDS.map((s) => mockSuggestions([], 3, s).map((i) => i.id).join())).size).toBeGreaterThan(1);
  });

  it('respeta exclude y el dial en 0', () => {
    expect(mockSuggestions(['acc-sleeves'], 3, 1).map((i) => i.id)).not.toContain('acc-sleeves');
    expect(mockSuggestions([], 0, 1)).toEqual([]);
  });
});
