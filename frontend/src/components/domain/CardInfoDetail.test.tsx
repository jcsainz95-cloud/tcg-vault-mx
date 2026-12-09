import { describe, expect, it } from 'vitest';
import { cardPhotoSrc, formatCardNumber, formatCollection } from './CardInfoDetail';

describe('§BOVEDA-DETALLE · helpers', () => {
  it('BD-2: número compuesto, sin total y casos raros', () => {
    expect(formatCardNumber('025', 198)).toBe('025/198');
    expect(formatCardNumber('25', null)).toBe('25');
    expect(formatCardNumber('25', undefined)).toBe('25');
    expect(formatCardNumber('25', 0)).toBe('25');
    expect(formatCardNumber('025/198', 198)).toBe('025/198');
    // I-1: con prefijo o letras el número va tal cual (lo impreso), sin total.
    for (const n of ['TG05', 'GG12', 'SWSH001', 'SVP 045', 'H12']) expect(formatCardNumber(n, 30)).toBe(n);
    expect(formatCardNumber(null, 198)).toBeNull();
    expect(formatCardNumber('  ', 198)).toBeNull();
  });
  it('BD-3: colección con código solo si existe', () => {
    expect(formatCollection('30th Celebration', 'CEL')).toBe('30th Celebration (CEL)');
    expect(formatCollection('Base Set', null)).toBe('Base Set');
    expect(formatCollection('Base Set', '')).toBe('Base Set');
    expect(formatCollection(null, 'CEL')).toBeNull();
  });
  it('BD-4: foto grande ?? chica ?? null', () => {
    expect(cardPhotoSrc('L', 'S')).toBe('L');
    expect(cardPhotoSrc(null, 'S')).toBe('S');
    expect(cardPhotoSrc('', null)).toBeNull();
    expect(cardPhotoSrc(undefined, undefined)).toBeNull();
  });
});
