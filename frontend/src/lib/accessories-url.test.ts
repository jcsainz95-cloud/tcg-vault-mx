import { describe, it, expect } from 'vitest';
import {
  accessoriesFiltersKey,
  accessoriesHref,
  parseAccessoriesSearchParams,
  ACCESSORY_Q_MAX,
} from './accessories-url';

/** §SSR-CATALOGO B2.3 — un parser y una clave para servidor y cliente; valor inválido se ignora, sin eco. */
describe('parseAccessoriesSearchParams', () => {
  it('lee category, q y page ≥ 2 (1 = sin parámetro)', () => {
    expect(parseAccessoriesSearchParams(new URLSearchParams('category=playmats&q=dragapult&page=3'))).toEqual({
      category: 'playmats',
      q: 'dragapult',
      page: 3,
    });
    expect(parseAccessoriesSearchParams({ page: '1' })).toEqual({});
  });
  it('valores basura se ignoran (sin filtro fantasma): category fuera de enum, page no entera o < 1', () => {
    expect(parseAccessoriesSearchParams({ category: 'zzz', page: 'abc' })).toEqual({});
    expect(parseAccessoriesSearchParams({ category: '"><script>', page: '-4' })).toEqual({});
    expect(parseAccessoriesSearchParams({ page: '2.5' })).toEqual({});
    expect(parseAccessoriesSearchParams({ page: '0' })).toEqual({});
  });
  it('q: recorta a 60, quita controles y espacios; vacío ⇒ sin q; array ⇒ primer valor', () => {
    expect(parseAccessoriesSearchParams({ q: 'x'.repeat(200) }).q).toHaveLength(ACCESSORY_Q_MAX);
    expect(parseAccessoriesSearchParams({ q: '  hola\n' }).q).toBe('hola');
    expect(parseAccessoriesSearchParams({ q: '   ' })).toEqual({});
    expect(parseAccessoriesSearchParams({ category: ['binders', 'playmats'] }).category).toBe('binders');
  });
});

describe('accessoriesFiltersKey / accessoriesHref', () => {
  it('la clave tiene orden fijo y nunca lleva undefined ni page 1', () => {
    expect(JSON.stringify(accessoriesFiltersKey({ page: 2, q: 'a', category: 'binders' }))).toBe('{"category":"binders","q":"a","page":2}');
    expect(accessoriesFiltersKey({ category: undefined, q: undefined, page: 1 })).toEqual({});
  });
  it('el href conserva parámetros ajenos, cambia filtro sin arrastrar page y la 1 no lleva parámetro', () => {
    expect(accessoriesHref({})).toBe('/accesorios');
    expect(accessoriesHref({ category: 'binders', page: 2 })).toBe('/accesorios?category=binders&page=2');
    expect(accessoriesHref({ category: 'binders' }, new URLSearchParams('page=4&utm_source=ig'))).toBe('/accesorios?utm_source=ig&category=binders');
    expect(accessoriesHref({ page: 1 })).toBe('/accesorios');
  });
  it('round-trip: parse(href(f)) == f', () => {
    const f = { category: 'toploaders' as const, q: 'ultra pro', page: 5 };
    expect(parseAccessoriesSearchParams(new URLSearchParams(accessoriesHref(f).split('?')[1]))).toEqual(f);
  });
});
