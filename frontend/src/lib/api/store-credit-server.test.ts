import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/config', () => ({ config: { useMocks: false, apiBaseUrl: 'http://api.test/api/v1' } }));

import {
  fetchStoreCreditOnForServer,
  fetchStoreCreditPctForContent,
  resetStoreCreditMemoForTests,
} from './store-credit-server';

const reply = (body: unknown, status = 200) => vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));

afterEach(() => {
  resetStoreCreditMemoForTests();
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

const on = (bonusPct: unknown) => new Response(JSON.stringify({ storeCredit: { bonusPct } }));
const off = () => new Response(JSON.stringify({ storeCredit: null }));

describe('memo de 60 s de las FAQ (CRP-1)', () => {
  it.each([
    ['con porcentaje', () => on(10), 10],
    ['apagado', off, null],
  ])('%s: muchas visitas en la ventana ⇒ 1 lectura; vencida, otra', async (_name, res, expected) => {
    vi.useFakeTimers();
    const f = vi.fn(async () => res());
    vi.stubGlobal('fetch', f);
    for (let i = 0; i < 100; i++) await expect(fetchStoreCreditPctForContent()).resolves.toBe(expected);
    await vi.advanceTimersByTimeAsync(59_999);
    await expect(fetchStoreCreditPctForContent()).resolves.toBe(expected);
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(fetchStoreCreditPctForContent()).resolves.toBe(expected);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['HTTP 429', async () => new Response('{}', { status: 429 })],
    ['sin dato', async () => new Response('{}')],
    ['fuera de rango', async () => on(900)],
    ['red caída', async () => Promise.reject(new Error('caída'))],
  ])('%s no se guarda: la siguiente visita vuelve a leer', async (_name, fail) => {
    const f = vi.fn(fail).mockImplementationOnce(fail);
    vi.stubGlobal('fetch', f);
    await expect(fetchStoreCreditPctForContent()).resolves.toBeNull();
    f.mockImplementationOnce(async () => on(10));
    await expect(fetchStoreCreditPctForContent()).resolves.toBe(10);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('vencido y con fallo ⇒ null, nunca el dato viejo', async () => {
    vi.useFakeTimers();
    const f = vi.fn(async () => on(10));
    vi.stubGlobal('fetch', f);
    await expect(fetchStoreCreditPctForContent()).resolves.toBe(10);
    f.mockImplementation(async () => new Response('{}', { status: 500 }));
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(fetchStoreCreditPctForContent()).resolves.toBeNull();
  });

  it('visitas simultáneas comparten la lectura; rendirse no la cancela', async () => {
    vi.useFakeTimers();
    let answer!: (r: Response) => void;
    const f = vi.fn((_url: string, _init?: RequestInit) => new Promise<Response>((r) => (answer = r)));
    vi.stubGlobal('fetch', f);
    const early = [fetchStoreCreditPctForContent(), fetchStoreCreditPctForContent()];
    await vi.advanceTimersByTimeAsync(400);
    await expect(Promise.all(early)).resolves.toEqual([null, null]);
    expect(f.mock.calls[0][1]?.signal?.aborted).toBe(false);
    const late = fetchStoreCreditPctForContent();
    answer(on(15));
    await expect(late).resolves.toBe(15);
    await expect(fetchStoreCreditPctForContent()).resolves.toBe(15);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('la lectura colgada se aborta a los 3 s y la siguiente visita lee de nuevo', async () => {
    vi.useFakeTimers();
    const f = vi.fn((_url: string, _init?: RequestInit) => new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', f);
    const first = fetchStoreCreditPctForContent();
    await vi.advanceTimersByTimeAsync(2_999);
    await expect(first).resolves.toBeNull();
    expect(f.mock.calls[0][1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.mock.calls[0][1]?.signal?.aborted).toBe(true);
    f.mockImplementationOnce(async () => on(10));
    await expect(fetchStoreCreditPctForContent()).resolves.toBe(10);
    expect(f).toHaveBeenCalledTimes(2);
  });
});

describe('solo entero de 0 a 50 (CRP-2)', () => {
  it.each([0, 50])('%s se acepta', async (pct) => {
    vi.stubGlobal('fetch', vi.fn(async () => on(pct)));
    await expect(fetchStoreCreditPctForContent()).resolves.toBe(pct);
  });

  it.each([-1, 51, 900, 10.5, Infinity, NaN, '10'])('%s ⇒ null, y la portada lo cuenta sin crédito', async (pct) => {
    // `json()` a mano: `JSON.stringify` convertiría Infinity y NaN en `null`.
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ storeCredit: { bonusPct: pct } }) })));
    await expect(fetchStoreCreditPctForContent()).resolves.toBeNull();
    await expect(fetchStoreCreditOnForServer()).resolves.toBe(false);
  });
});
