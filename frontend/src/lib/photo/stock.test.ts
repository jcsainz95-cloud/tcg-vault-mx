import { describe, expect, it } from 'vitest';
import { overCapOf, requestedForCard, stockTone, versionStock, withCount, wouldExceed } from './stock';

const stock = (total: number, cap = 10) => ({ total, cap, byVersion: [] });
const single = (over: object = {}) => ({ rank: 1, kind: 'single', cardId: 'c1', name: 'X', setName: 'S', setCode: 'S', number: '1', language: 'en', finish: 'holofoil', stampType: null, imageUrl: null, confidence: 9, ...over }) as never;

describe('§FOTO-STOCK · reglas de pantalla', () => {
  it('el límite exacto no es pasarse; uno más sí (FS-7)', () => {
    expect(wouldExceed(stock(7), 3)).toBe(false);
    expect(wouldExceed(stock(8), 3)).toBe(true);
  });
  it('color: verde < 80 %, ámbar 80-100 %, rojo si pasaría', () => {
    expect(stockTone(stock(7), 1)).toBe('ok');
    expect(stockTone(stock(8), 1)).toBe('warn');
    expect(stockTone(stock(10), 0)).toBe('warn');
    expect(stockTone(stock(8), 3)).toBe('over');
  });
  it('la cantidad de la tanda suma las tarjetas de la misma carta', () => {
    const rows = [{ chosen: single(), qty: 2 }, { chosen: single(), qty: 3 }, { chosen: single({ cardId: 'c2' }), qty: 9 }, { chosen: null, qty: 4 }];
    expect(requestedForCard(rows, 'c1')).toBe(5);
    expect(requestedForCard(rows, undefined)).toBe(0);
  });
  it('overCapOf: pasa ⇒ cifras; conteo caído (null) ⇒ unknown; sin stock (undefined) ⇒ no aplica; slab ⇒ no aplica', () => {
    expect(overCapOf(single({ stock: stock(8) }), 3)).toEqual({ total: 8, requested: 3, cap: 10 });
    expect(overCapOf(single({ stock: stock(7) }), 3)).toBeNull();
    expect(overCapOf(single({ stock: null }), 1)).toEqual({ unknown: true, requested: 1 });
    expect(overCapOf(single(), 1)).toBeNull();
    expect(overCapOf(single({ kind: 'slab', stock: stock(99) }), 1)).toBeNull();
  });
  it('versionStock suma por filtro y withCount no inventa conteos', () => {
    const c = { versions: [{ language: 'en', finish: 'holofoil', stampType: null, stockCount: 3 }, { language: 'es', finish: 'holofoil', stampType: null, stockCount: 5 }] } as never;
    expect(versionStock(c, (v) => v.language === 'es')).toBe(5);
    expect(versionStock({ versions: [{ language: 'en', finish: 'normal', stampType: null }] } as never, () => true)).toBeUndefined();
    expect(withCount('ES', 5)).toBe('ES (5)');
    expect(withCount('ES', undefined)).toBe('ES');
  });
});
