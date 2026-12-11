import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const recognize = vi.fn();
const confirmItem = vi.fn();

vi.mock('@/lib/api/photo', async (orig) => {
  const actual = await orig<typeof import('@/lib/api/photo')>();
  return { ...actual, recognizePhoto: (...a: unknown[]) => recognize(...a), confirmPhotoItem: (...a: unknown[]) => confirmItem(...a) };
});

import { usePhotoShots } from './use-photo-shots';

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
});
