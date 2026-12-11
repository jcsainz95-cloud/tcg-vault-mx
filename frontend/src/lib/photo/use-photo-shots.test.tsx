import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const recognize = vi.fn();
const confirmItem = vi.fn();

vi.mock('@/lib/api/photo', async (orig) => {
  const actual = await orig<typeof import('@/lib/api/photo')>();
  return { ...actual, recognizePhoto: (...a: unknown[]) => recognize(...a), confirmPhotoItem: (...a: unknown[]) => confirmItem(...a) };
});

import { ApiClientError } from '@/lib/api-client';
import { throttleInfo, usePhotoShots } from './use-photo-shots';

const cand = {
  rank: 1, kind: 'single', cardId: 'c1', name: 'Umbreon ex', setName: 'PRE', setCode: 'PRE', number: '161', language: 'en', finish: 'holofoil',
  stampType: null, imageUrl: '/x.png', confidence: 93, prefill: { marketCents: 100000, buySuggestedCents: 70000 },
};
const matched = { shotId: 's', status: 'matched', kind: 'single', source: 'ai', read: null, candidates: [cand] };

function setOnline(v: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => v });
}

beforeEach(() => {
  recognize.mockReset();
  confirmItem.mockReset();
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
  setOnline(true);
});
afterEach(() => setOnline(true));

const blob = () => new Blob(['jpeg'], { type: 'image/jpeg' });

describe('§FOTO · tira de fotos', () => {
  it('lee, queda lista y NO manda costo si el súper-admin no lo tocó (el 70 % es del servidor)', async () => {
    recognize.mockResolvedValue(matched);
    confirmItem.mockResolvedValue({ batchKey: 'k', idempotentReplay: false, summary: {}, results: [{ index: 0, ok: true, folios: ['INV-1'], inventoryItemIds: ['a'] }] });
    const { result } = renderHook(() => usePhotoShots('alta', { isSuperAdmin: true }));
    let id = '';
    act(() => {
      id = result.current.addShot({ blob: blob() });
    });
    await waitFor(() => expect(result.current.shots[0].status).toBe('ready'));
    expect(recognize).toHaveBeenCalledWith(expect.objectContaining({ clientShotId: id, mode: 'alta' }));
    expect(result.current.shots[0].edits).toMatchObject({ quantity: 1, language: 'en', costInput: null });
    await act(async () => {
      await Promise.all([result.current.confirm(id), result.current.confirm(id)]); // doble toque
    });
    expect(confirmItem).toHaveBeenCalledTimes(1);
    expect(confirmItem.mock.calls[0][0]).toMatchObject({ clientShotId: id, quantity: 1, costCents: undefined });
    expect(result.current.shots[0].status).toBe('confirmed');
  });

  it('sin señal la foto queda guardada «esperando señal», sin nombre ni precio, y al volver la red se envía sola', async () => {
    setOnline(false);
    recognize.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { result } = renderHook(() => usePhotoShots('alta', { isSuperAdmin: false }));
    act(() => {
      result.current.addShot({ blob: blob() });
    });
    await waitFor(() => expect(result.current.shots[0].status).toBe('queued'));
    expect(result.current.shots[0].chosen).toBeNull();
    expect(result.current.online).toBe(false);

    recognize.mockResolvedValue(matched);
    setOnline(true);
    // el reintento espera 2 s de espera exponencial: el barrido (cada 2 s) y el evento `online` la recogen
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => expect(result.current.shots[0].status).toBe('ready'), { timeout: 6000 });
  }, 10_000);

  it('dos «repite» seguidos sobre la misma tarjeta ofrecen el buscador manual', async () => {
    recognize.mockResolvedValue({ shotId: 's', status: 'retake', kind: 'single', source: 'ai', read: null, candidates: [], retakeReason: 'blur' });
    const { result } = renderHook(() => usePhotoShots('alta', { isSuperAdmin: false }));
    act(() => {
      result.current.addShot({ blob: blob() });
    });
    await waitFor(() => expect(result.current.shots[0].status).toBe('retake'));
    expect(result.current.shots[0].showManual).toBe(false);
    const first = result.current.shots[0].id;
    act(() => {
      result.current.addShot({ blob: blob(), replaceId: first });
    });
    await waitFor(() => expect(result.current.shots[0].retakeStreak).toBe(2));
    expect(result.current.shots).toHaveLength(1);
    expect(result.current.shots[0].showManual).toBe(true);
  });

  it('cambiar de modo descarta lo que estaba leyendo', async () => {
    recognize.mockImplementation(() => new Promise(() => undefined));
    const { result, rerender } = renderHook(({ m }) => usePhotoShots(m, { isSuperAdmin: true }), { initialProps: { m: 'alta' as 'alta' | 'quote' } });
    act(() => {
      result.current.addShot({ blob: blob() });
    });
    expect(result.current.shots).toHaveLength(1);
    rerender({ m: 'quote' });
    await waitFor(() => expect(result.current.shots).toHaveLength(0));
  });

  it('§13 PHOTO_RATE y PHOTO_DAILY_CAP: no cuentan intento ni pasan a «stuck»; el tope diario avisa', async () => {
    const rate = new ApiClientError(429, { code: 'PHOTO_RATE', message: 'x', details: { retryAfterSeconds: 7 } });
    expect(throttleInfo(rate)?.waitMs).toBe(7000);
    const reset = new Date(Date.now() + 3_600_000).toISOString();
    const cap = new ApiClientError(429, { code: 'PHOTO_DAILY_CAP', message: 'x', details: { scope: 'global', resetAt: reset } });
    const t = throttleInfo(cap)!;
    expect(t.dailyCap).toBe('global');
    expect(t.waitMs).toBeGreaterThan(3_000_000);
    expect(throttleInfo(new ApiClientError(503, { code: 'RECOGNIZER_UNAVAILABLE', message: 'x' }))).toBeNull();

    recognize.mockRejectedValue(cap);
    const { result } = renderHook(() => usePhotoShots('alta', { isSuperAdmin: false }));
    act(() => {
      result.current.addShot({ blob: blob() });
    });
    await waitFor(() => expect(result.current.shots[0].dailyCap).toBe('global'));
    expect(result.current.shots[0].status).toBe('queued');
  });

  it('§13 «publicada» solo si la línea trae published===true; replay sin dato no afirma nada', async () => {
    recognize.mockResolvedValue(matched);
    const run = async (line: Record<string, unknown>, replay: boolean) => {
      confirmItem.mockResolvedValue({ batchKey: 'k', idempotentReplay: replay, alreadyApplied: replay, summary: {}, results: [{ index: 0, ok: true, folios: ['INV-1'], inventoryItemIds: ['a'], ...line }] });
      const { result } = renderHook(() => usePhotoShots('alta', { isSuperAdmin: false }));
      let id = '';
      act(() => {
        id = result.current.addShot({ blob: blob() });
      });
      await waitFor(() => expect(result.current.shots[0].status).toBe('ready'));
      await act(async () => {
        await result.current.confirm(id);
      });
      return result.current.shots[0].confirm;
    };
    expect(await run({ published: true }, false)).toMatchObject({ state: 'done', published: true });
    expect(await run({ published: false }, false)).toMatchObject({ published: false });
    expect(await run({}, true)).toMatchObject({ published: null, alreadyApplied: true });
  });

  it('409 CONFLICT: reintento corto en cola, no «Repetir»', async () => {
    recognize.mockRejectedValue(new ApiClientError(409, { code: 'CONFLICT', message: 'x' }));
    const { result } = renderHook(() => usePhotoShots('alta', { isSuperAdmin: false }));
    act(() => {
      result.current.addShot({ blob: blob() });
    });
    await waitFor(() => expect(result.current.shots[0].status).toBe('queued'));
    expect(recognize).toHaveBeenCalledTimes(1);
  });

  it('FT-33: con 100 fotos en la cola ya no cabe otra', () => {
    recognize.mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => usePhotoShots('alta', { isSuperAdmin: false }));
    expect(result.current.queueHasRoom(10)).toBe(true);
    act(() => {
      for (let i = 0; i < 100; i += 1) result.current.addShot({ blob: blob() });
    });
    expect(result.current.queueHasRoom(10)).toBe(false);
  });
});
