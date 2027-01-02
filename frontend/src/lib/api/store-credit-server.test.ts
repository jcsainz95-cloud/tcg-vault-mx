import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/config', () => ({ config: { useMocks: false, apiBaseUrl: 'http://api.test/api/v1' } }));

import { fetchStoreCreditOnForServer, fetchStoreCreditPctForContent } from './store-credit-server';

const reply = (body: unknown, status = 200) => vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('lectura de crédito en tienda para las FAQ', () => {
  it.each([10, 25])('encendido: devuelve %i y no usa la caché de datos', async (pct) => {
    const f = reply({ storeCredit: { bonusPct: pct } });
    vi.stubGlobal('fetch', f);
    await expect(fetchStoreCreditPctForContent()).resolves.toBe(pct);
    expect(f.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
  });

  it.each([
    ['apagado', reply({ storeCredit: null })],
    ['sin dato', reply({})],
    ['HTTP 500', reply({ storeCredit: { bonusPct: 10 } }, 500)],
    ['red caída', vi.fn(async () => Promise.reject(new Error('caída')))],
  ])('%s ⇒ null', async (_name, f) => {
    vi.stubGlobal('fetch', f);
    await expect(fetchStoreCreditPctForContent()).resolves.toBeNull();
  });

  it('API que no responde ⇒ null al vencer el tope', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(() => new Promise<never>(() => {})));
    const p = fetchStoreCreditPctForContent();
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(p).resolves.toBeNull();
  });

  it('portada y /buylist siguen igual: booleano, caché de 300 s', async () => {
    const f = reply({ storeCredit: { bonusPct: 10 } });
    vi.stubGlobal('fetch', f);
    await expect(fetchStoreCreditOnForServer()).resolves.toBe(true);
    expect(f.mock.calls[0][1]).toEqual({ next: { revalidate: 300 } });
  });
});
