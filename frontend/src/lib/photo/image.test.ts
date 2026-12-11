import { describe, expect, it } from 'vitest';
import { fitWithin } from './image';
import { normalizeBarcode } from './barcode';

describe('§FOTO FT-26 · reducción', () => {
  it('lado largo ≤ 1280 conservando proporción', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1280, height: 960 });
    expect(fitWithin(3000, 4000)).toEqual({ width: 960, height: 1280 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe('§FOTO FT-19 · código de barras', () => {
  it('acepta 8-14 dígitos y descarta lo demás', () => {
    expect(normalizeBarcode('0 820650 85330 9')).toBe('0820650853309');
    expect(normalizeBarcode('1234567')).toBeNull();
    expect(normalizeBarcode('123456789012345')).toBeNull();
    expect(normalizeBarcode(null)).toBeNull();
  });
});
