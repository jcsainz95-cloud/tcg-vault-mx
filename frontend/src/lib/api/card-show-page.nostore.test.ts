// @vitest-environment node
/**
 * §CARDSHOW-BOLETOS E2a (CSB-30): el servidor de Next pide `/card-show/page` sin caché.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCardShowPage } from './card-show-page';

afterEach(() => vi.unstubAllGlobals());

describe('fetchCardShowPage desde el servidor', () => {
  it('pide con no-store y sin revalidate', async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ stage: 'before' }) });
    vi.stubGlobal('fetch', f);
    expect(typeof window).toBe('undefined');
    await fetchCardShowPage();
    const init = f.mock.calls[0]?.[1] as RequestInit & { next?: unknown };
    expect(init.cache).toBe('no-store');
    expect(init.next).toBeUndefined();
  });
});
