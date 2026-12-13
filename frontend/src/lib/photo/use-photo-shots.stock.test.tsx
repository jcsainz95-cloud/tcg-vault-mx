import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const recognize = vi.fn();
const confirmItem = vi.fn();
vi.mock('@/lib/api/photo', async (orig) => {
  const actual = await orig<typeof import('@/lib/api/photo')>();
  return { ...actual, recognizePhoto: (...a: unknown[]) => recognize(...a), confirmPhotoItem: (...a: unknown[]) => confirmItem(...a) };
});

import { ApiClientError } from '@/lib/api-client';
import { usePhotoShots } from './use-photo-shots';

const cand = { rank: 1, kind: 'single', cardId: 'c1', name: 'Umbreon', setName: 'PRE', setCode: 'PRE', number: '1', language: 'en', finish: 'holofoil', stampType: null, imageUrl: '/x.png', confidence: 93, stock: { total: 8, cap: 10, byVersion: [] } };
const ok = { batchKey: 'k', idempotentReplay: false, summary: {}, results: [{ index: 0, ok: true, folios: ['INV-1'], inventoryItemIds: ['a'] }] };

beforeEach(() => {
  recognize.mockReset();
  confirmItem.mockReset();
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});

async function ready() {
  recognize.mockResolvedValue({ shotId: 's', status: 'matched', kind: 'single', source: 'ai', read: null, candidates: [cand] });
  const h = renderHook(() => usePhotoShots('alta', { isSuperAdmin: false }));
  let id = '';
  act(() => {
    id = h.result.current.addShot({ blob: new Blob(['j'], { type: 'image/jpeg' }) });
  });
  await waitFor(() => expect(h.result.current.shots[0].status).toBe('ready'));
  return { h, id };
}

describe('§FOTO-STOCK · alta con tope (FS-7)', () => {
  it('409 PHOTO_OVER_CAP no es error: la tarjeta sigue lista y devuelve las cifras del servidor', async () => {
    const { h, id } = await ready();
    confirmItem.mockRejectedValue(new ApiClientError(409, { code: 'PHOTO_OVER_CAP', message: 'x', details: { cardId: 'c1', stockTotal: 8, requested: 3, cap: 10, cards: [{ cardId: 'c1', stockTotal: 8, requested: 3, cap: 10 }, { cardId: 'c2', stockTotal: 10, requested: 1, cap: 10 }] } }));
    let r: unknown;
    await act(async () => {
      r = await h.result.current.confirm(id);
    });
    expect(r).toMatchObject({ overCap: { total: 8, requested: 3, cap: 10 } });
    expect((r as { cards: unknown[] }).cards).toHaveLength(2); // el 409 trae todas las cartas que pasan el tope
    expect(h.result.current.shots[0].confirm).toEqual({ state: 'idle' });
    expect(h.result.current.shots[0].status).toBe('ready');
    expect(confirmItem.mock.calls[0][0].confirmOverCap).toBeUndefined();
  });

  it('con overCapOk manda confirmOverCap:true y confirma', async () => {
    const { h, id } = await ready();
    confirmItem.mockResolvedValue(ok);
    await act(async () => {
      await h.result.current.confirm(id, { overCapOk: true });
    });
    expect(confirmItem.mock.calls[0][0].confirmOverCap).toBe(true);
    expect(h.result.current.shots[0].status).toBe('confirmed');
  });
});
