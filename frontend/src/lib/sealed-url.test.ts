import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as api from '@/lib/api';
import { loadSealedPageForSSR } from '@/lib/catalog-ssr';
import { parseSealedSearchParams, sealedFiltersKey, sealedHref } from '@/lib/sealed-url';

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  cache: <F,>(fn: F) => fn,
}));
beforeEach(() => vi.restoreAllMocks());

describe('§SSR-SELLADO F1 · parser de la URL', () => {
  it('lee los cinco parámetros válidos; page 1 = sin parámetro', () => {
    expect(parseSealedSearchParams({ sealedSubtype: 'box', setId: 'sv08', condition: 'mint', sort: 'price_asc', page: '3' })).toEqual({
      sealedSubtype: 'box', setId: 'sv08', condition: 'mint', sort: 'price_asc', page: 3,
    });
    expect(parseSealedSearchParams({ page: '1' })).toEqual({});
  });
  it('valor inválido o fuera de enum se ignora (sin filtro fantasma)', () => {
    expect(
      parseSealedSearchParams({ sealedSubtype: 'x', setId: '<script>', condition: 'broken', sort: 'rand', page: '-2' }),
    ).toEqual({});
    expect(parseSealedSearchParams({ page: 'abc' })).toEqual({});
    expect(parseSealedSearchParams({ page: '2.5' })).toEqual({});
    expect(parseSealedSearchParams({ q: 'pikachu', from: 'compra' })).toEqual({});
  });
  it('acepta URLSearchParams y toma el primer valor de un arreglo', () => {
    expect(parseSealedSearchParams(new URLSearchParams('sealedSubtype=etb'))).toEqual({ sealedSubtype: 'etb' });
    expect(parseSealedSearchParams({ sort: ['price_desc', 'newest'] })).toEqual({ sort: 'price_desc' });
  });
  it('la clave es estable e ignora undefined; los enlaces conservan from=compra y quitan page al cambiar', () => {
    expect(JSON.stringify(sealedFiltersKey({ page: 2, sealedSubtype: 'box', setId: undefined }))).toBe(
      JSON.stringify(sealedFiltersKey({ sealedSubtype: 'box', page: 2 })),
    );
    expect(sealedHref({})).toBe('/sellado');
    expect(sealedHref({ sealedSubtype: 'box', page: 2 })).toBe('/sellado?sealedSubtype=box&page=2');
    expect(sealedHref({ sealedSubtype: 'etb' }, new URLSearchParams('from=compra&page=3'))).toBe('/sellado?from=compra&sealedSubtype=etb');
  });
});

describe('§SSR-SELLADO F1 · loadSealedPageForSSR', () => {
  const page = { data: [], page: 1, pageSize: 20, total: 0 };
  it('pide con revalidate 30 s y etiqueta `catalog` y devuelve la edad real', async () => {
    const readAt = new Date(Date.now() - 20_000).toUTCString();
    const spy = vi.spyOn(api, 'getSealedGroups').mockImplementation((async (_f: unknown, s?: api.ServerReadOptions) => {
      s?.onHeaders?.(new Headers({ date: readAt }));
      return page;
    }) as never);
    const got = await loadSealedPageForSSR({ sealedSubtype: 'box' });
    expect(spy).toHaveBeenCalledWith({ sealedSubtype: 'box' }, expect.objectContaining({ next: { revalidate: 30, tags: ['catalog'] } }));
    expect(got?.ageMs).toBeGreaterThanOrEqual(19_000);
  });
  it('SSR-7 · backend 5xx ⇒ null (nunca lanza)', async () => {
    vi.spyOn(api, 'getSealedGroups').mockRejectedValue(new Error('500'));
    await expect(loadSealedPageForSSR({})).resolves.toBeNull();
  });
  it('SSR-7 · backend lento ⇒ null al vencer el tope y la señal queda abortada', async () => {
    vi.useFakeTimers();
    try {
      let signal: AbortSignal | undefined;
      vi.spyOn(api, 'getSealedGroups').mockImplementation(((_f: unknown, s?: api.ServerReadOptions) => {
        signal = s?.signal;
        return new Promise(() => {});
      }) as never);
      const p = loadSealedPageForSSR({}, 50);
      await vi.advanceTimersByTimeAsync(60);
      await expect(p).resolves.toBeNull();
      expect(signal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
