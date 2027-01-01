import { beforeEach, describe, expect, it } from 'vitest';
import {
  mockAdminActivate,
  mockAdminCreate,
  mockAdminPatch,
  mockAdminPhoto,
  mockAdminStock,
  mockSuggestions,
  resetMockAccessories,
} from './accessories';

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

  it('dentro de una categoría, la pieza también rota con la seed (los no sugeridos)', () => {
    const { id } = mockAdminCreate({ name: 'Sleeves mate', category: 'sleeves', priceCents: 9900, lengthMm: 95, widthMm: 70, heightMm: 15, weightG: 60 }, true);
    mockAdminPhoto(id, new File(['x'], 'a.png', { type: 'image/png' }));
    mockAdminStock(id, { kind: 'receive', quantity: 5 }, null);
    mockAdminActivate(id, true);
    // Sin sugeridos en la categoría, quién sale lo decide solo la seed.
    mockAdminPatch('acc-sleeves', { suggested: false }, true);
    const picked = new Set(SEEDS.map((s) => mockSuggestions([], 3, s).find((i) => i.category === 'sleeves')?.id));
    expect(picked.size).toBeGreaterThan(1);
  });

  it('respeta exclude y el dial en 0', () => {
    expect(mockSuggestions(['acc-sleeves'], 3, 1).map((i) => i.id)).not.toContain('acc-sleeves');
    expect(mockSuggestions([], 0, 1)).toEqual([]);
  });
});
