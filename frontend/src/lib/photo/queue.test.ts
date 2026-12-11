import { describe, expect, it } from 'vitest';
import { QUEUE_MAX_ATTEMPTS, QUEUE_MAX_BYTES, QUEUE_MAX_PHOTOS, canEnqueue, createMemoryStore, dueShots, retryDelayMs, type QueuedShot } from './queue';

const shot = (id: string, over: Partial<QueuedShot> = {}): QueuedShot => ({
  clientShotId: id, mode: 'alta', blob: new Blob(['x']), createdAt: 1, attempts: 0, nextAt: 0, ...over,
});

describe('§FOTO FT-33 · cola sin señal', () => {
  it('espera exponencial 2-60 s', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 10].map(retryDelayMs)).toEqual([2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
  });

  it('cabe hasta 100 fotos / 80 MB', () => {
    const many = Array.from({ length: QUEUE_MAX_PHOTOS }, (_, i) => shot(String(i)));
    expect(canEnqueue(many.slice(0, 99), 10)).toBe(true);
    expect(canEnqueue(many, 10)).toBe(false);
    const big = { blob: { size: QUEUE_MAX_BYTES - 5 } as Blob };
    expect(canEnqueue([big], 5)).toBe(true);
    expect(canEnqueue([big], 6)).toBe(false);
  });

  it('solo reintenta lo vencido, con menos de 10 intentos, en orden de captura', () => {
    const list = [
      shot('c', { createdAt: 3 }),
      shot('a', { createdAt: 1 }),
      shot('later', { createdAt: 2, nextAt: 9_999 }),
      shot('stuck', { createdAt: 0, attempts: QUEUE_MAX_ATTEMPTS }),
    ];
    expect(dueShots(list, 1_000).map((s) => s.clientShotId)).toEqual(['a', 'c']);
  });

  it('el almacén en memoria guarda, lista y borra', async () => {
    const st = createMemoryStore();
    await st.put(shot('a'));
    await st.put(shot('b'));
    expect((await st.all()).length).toBe(2);
    await st.remove('a');
    expect((await st.all()).map((s) => s.clientShotId)).toEqual(['b']);
  });
});
