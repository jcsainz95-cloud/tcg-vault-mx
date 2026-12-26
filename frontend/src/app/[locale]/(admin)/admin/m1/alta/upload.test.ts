/**
 * §ALTA-LOTE · el motor de subida (DINERO): llaves, tandas, reintentos y recarga. El servidor falso cuenta PIEZAS
 * CREADAS: cualquier camino que las duplique (llave nueva de más) se ve aquí.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { ApiClientError } from '@/lib/api-client';
import type { AltaBatchResponse } from '@/lib/api/inventory-alta';
import type { BatchCreateInventoryRequest } from '@/types/contract';
import { isBusy, lotCardOf, newLine, type LotLine, type UploadJob } from './lot';
import { LOT_KEY_PREFIX, lotStore, resetLotStoresForTests, type LotStore } from './lot-store';
import { browserLock, classify, NEW_KEY_WAIT_MS, runUpload, type UploadDeps } from './upload';
import { card } from './testkit';

function server() {
  const batches = new Map<string, AltaBatchResponse>();
  const sent: BatchCreateInventoryRequest[] = [];
  let seq = 0;
  const api = {
    batches,
    sent,
    pieces: () => seq,
    commit(body: BatchCreateInventoryRequest, bad: (cardId: string) => boolean = () => false): AltaBatchResponse {
      const prior = batches.get(body.batchKey);
      if (prior) return prior;
      const res: AltaBatchResponse = {
        batchKey: body.batchKey,
        results: body.items.map((item, index) => {
          if (bad(item.cardId!)) return { index, ok: false as const, error: { code: 'CARD_NOT_FOUND', message: 'nope' } };
          const folios = Array.from({ length: item.qty! }, () => `INV-${String(++seq).padStart(6, '0')}`);
          return { index, ok: true as const, folios, inventoryItemIds: folios, published: true, publishedCount: folios.length, unpublishedReason: null };
        }),
      };
      batches.set(body.batchKey, res);
      return res;
    },
    lookup(key: string): AltaBatchResponse {
      const r = batches.get(key);
      if (!r) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'nf' });
      return r;
    },
  };
  return api;
}

let tabs = 0;
let clock = 0;
let sleeps: number[] = [];

function deps(srv: ReturnType<typeof server>, patch: Partial<UploadDeps> = {}): UploadDeps {
  return {
    send: async (body) => {
      srv.sent.push(structuredClone(body));
      return srv.commit(body);
    },
    lookup: async (key) => srv.lookup(key),
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    now: () => clock,
    lock: browserLock,
    ...patch,
  };
}

const http = (status: number, code = 'INTERNAL', enveloped = true, details?: Record<string, unknown>) => {
  const e = new ApiClientError(status, { code, message: code, details });
  e.enveloped = enveloped;
  return e;
};

function setup(qtys: number[]): { store: LotStore; job: UploadJob; lines: LotLine[] } {
  const store = lotStore(`t${++tabs}`);
  const lines = qtys.map((qty, i) => ({ ...newLine(lotCardOf(card(`k${i}`, `Carta ${i}`))), qty, versionState: 'set' as const, version: { finish: 'holofoil' as const } }));
  store.update((s) => ({ ...s, lines }));
  const job: UploadJob = {
    lineIds: lines.map((l) => l.id),
    templates: Object.fromEntries(lines.map((l) => [l.id, { cardId: l.card.id, productType: 'raw', finish: 'holofoil', acquisitionType: 'compra', acquisitionCostCents: 500 }])),
    labels: {},
    total: 0,
    done: 0,
    isolate: [],
    touchedAt: 0,
  };
  return { store, job, lines };
}

const created = (store: LotStore) => store.get().done.reduce((n, d) => n + d.folios.length, 0);

beforeEach(() => {
  window.localStorage.clear();
  resetLotStoresForTests();
  clock = 1_000_000;
  sleeps = [];
});

describe('criterio 14 · tandas', () => {
  it('200 líneas suben en ≥ 4 peticiones, ninguna con más de 50 líneas o 100 piezas; una fallida queda y las demás no se reenvían', async () => {
    const srv = server();
    const { store, job, lines } = setup(Array.from({ length: 200 }, (_, i) => (i % 40 === 0 ? 3 : 1)));
    await runUpload(store, deps(srv, { send: async (b) => (srv.sent.push(b), srv.commit(b, (id) => id === 'k7')) }), job);
    expect(srv.sent.length).toBeGreaterThanOrEqual(4);
    for (const b of srv.sent) {
      expect(b.items.length).toBeLessThanOrEqual(50);
      expect(b.items.reduce((n, i) => n + i.qty!, 0)).toBeLessThanOrEqual(100);
    }
    expect(new Set(srv.sent.map((b) => b.batchKey)).size).toBe(srv.sent.length);
    expect(srv.sent.flatMap((b) => b.items).filter((i) => i.cardId === 'k7')).toHaveLength(1);
    expect(store.get().lines.map((l) => l.id)).toEqual([lines[7].id]);
    expect(store.get().lines[0].failure?.code).toBe('CARD_NOT_FOUND');
    expect(store.get().step).toBe('listo');
    expect(created(store)).toBe(srv.pieces());
    expect(srv.pieces()).toBe(200 + 5 * 2 - 1);
  });
});

describe('criterio 17 · línea repartida', () => {
  it('250 copias con una tanda fallida: quedan las que faltan y el total creado al final es 250', async () => {
    const srv = server();
    const { store, job } = setup([250]);
    let call = 0;
    await runUpload(
      store,
      deps(srv, {
        send: async (b) => {
          srv.sent.push(b);
          return srv.commit(b, () => ++call === 2);
        },
      }),
      job,
    );
    expect(srv.sent.map((b) => b.items[0].qty)).toEqual([100, 100]);
    expect(store.get().lines[0].qty).toBe(150);
    expect(srv.pieces()).toBe(100);
    await runUpload(store, deps(srv), job);
    expect(srv.sent.slice(2).map((b) => b.items[0].qty)).toEqual([100, 50]);
    expect(srv.pieces()).toBe(250);
    expect(created(store)).toBe(250);
    expect(store.get().done).toHaveLength(1);
    expect(store.get().lines).toHaveLength(0);
  });
});

describe('criterio 18 y AL-26 · sin respuesta = MISMA llave y mismo cuerpo', () => {
  it('502 sin sobre mientras el servidor confirma (AL-24 aún 404) ⇒ N piezas, no 2N', async () => {
    const srv = server();
    const { store, job } = setup([3, 2]);
    let pending: BatchCreateInventoryRequest | null = null;
    await runUpload(
      store,
      deps(srv, {
        send: async (b) => {
          srv.sent.push(structuredClone(b));
          if (!pending) {
            pending = b;
            throw http(502, 'INTERNAL', false);
          }
          srv.commit(pending); // la primera petición confirma tarde
          return srv.commit(b);
        },
      }),
      job,
    );
    expect(srv.sent).toHaveLength(2);
    expect(srv.sent[1]).toEqual(srv.sent[0]);
    // Criterio 20 (AL-30): cada tanda, también el reenvío, pide el rechazo si el cuerpo no coincide.
    expect(srv.sent.map((b) => (b as { onBodyMismatch?: string }).onBodyMismatch)).toEqual(['reject', 'reject']);
    expect(srv.pieces()).toBe(5);
    expect(sleeps).toEqual([2000]);
  });

  it('red, 429, 503, 504, 500 sin sobre y 409 «en proceso»: 2, 5, 15 y luego cada 60 s, sin llave nueva', async () => {
    const srv = server();
    const { store, job } = setup([1]);
    const errors = [new TypeError('net'), http(429), http(503), http(504), http(500, 'INTERNAL', false), http(409, 'CONFLICT')];
    await runUpload(
      store,
      deps(srv, {
        send: async (b) => {
          srv.sent.push(b);
          const e = errors.shift();
          if (e) throw e;
          return srv.commit(b);
        },
      }),
      job,
    );
    expect(sleeps).toEqual([2000, 5000, 15000, 60000, 60000, 60000]);
    expect(new Set(srv.sent.map((b) => b.batchKey)).size).toBe(1);
    expect(srv.pieces()).toBe(1);
  });

  it('tras un envío sin respuesta, un 4xx con AL-24 = 404 no libera la llave antes de 15 min', async () => {
    const srv = server();
    const { store, job } = setup([1, 1]);
    let n = 0;
    const times: { key: string; at: number }[] = [];
    await runUpload(
      store,
      deps(srv, {
        send: async (b) => {
          times.push({ key: b.batchKey, at: clock });
          n += 1;
          if (n === 1) throw new TypeError('net');
          throw http(422, 'VALIDATION_ERROR', true, { index: 0 });
        },
      }),
      job,
    );
    const firstKey = times[0].key;
    const changed = times.find((t) => t.key !== firstKey)!;
    expect(changed.at - times[0].at).toBeGreaterThanOrEqual(NEW_KEY_WAIT_MS);
  });
});

describe('AL-26 (ii) y (iii) · la aplicación contestó', () => {
  it('4xx con índice: se marca esa línea y el resto va en tanda nueva', async () => {
    const srv = server();
    const { store, job, lines } = setup([1, 1, 1]);
    let first = true;
    await runUpload(
      store,
      deps(srv, {
        send: async (b) => {
          srv.sent.push(b);
          if (first) {
            first = false;
            throw http(400, 'VALIDATION_ERROR', true, { errors: ['items.1.qty must not be greater than 500'] });
          }
          return srv.commit(b);
        },
      }),
      job,
    );
    expect(srv.sent[1].batchKey).not.toBe(srv.sent[0].batchKey);
    expect(srv.sent[1].items.map((i) => i.cardId)).toEqual(['k0', 'k2']);
    expect(store.get().lines.map((l) => [l.id, l.failure?.code])).toEqual([[lines[1].id, 'VALIDATION_ERROR']]);
    expect(srv.pieces()).toBe(2);
  });

  it('500 con sobre y AL-24 = 404: se repite línea por línea y aísla la mala', async () => {
    const srv = server();
    const { store, job, lines } = setup([1, 1, 1]);
    await runUpload(
      store,
      deps(srv, {
        send: async (b) => {
          srv.sent.push(b);
          if (b.items.some((i) => i.cardId === 'k1')) throw http(500);
          return srv.commit(b);
        },
      }),
      job,
    );
    expect(srv.sent.map((b) => b.items.length)).toEqual([3, 1, 1, 1]);
    expect(store.get().lines.map((l) => l.id)).toEqual([lines[1].id]);
    expect(srv.pieces()).toBe(2);
  });

  it('500 con sobre pero AL-24 SÍ la encuentra: se toma, sin reenviar', async () => {
    const srv = server();
    const { store, job } = setup([2, 2]);
    await runUpload(
      store,
      deps(srv, {
        send: async (b) => {
          srv.sent.push(b);
          srv.commit(b);
          throw http(500);
        },
      }),
      job,
    );
    expect(srv.sent).toHaveLength(1);
    expect(srv.pieces()).toBe(4);
    expect(created(store)).toBe(4);
  });

  it('409 IDEMPOTENCY_CONFLICT: se detiene, consulta y aparta esas líneas con sus folios; no se reenvían', async () => {
    const srv = server();
    const { store, job } = setup([2, ...Array(60).fill(1)]);
    await runUpload(
      store,
      deps(srv, {
        send: async (b) => {
          srv.sent.push(b);
          srv.commit(b);
          throw http(409, 'IDEMPOTENCY_CONFLICT');
        },
      }),
      job,
    );
    expect(srv.sent).toHaveLength(1);
    const s = store.get();
    expect(s.notice).toBe('conflict');
    expect(s.lines[0].apart?.folios).toEqual(['INV-000001', 'INV-000002']);
    expect(isBusy(s)).toBe(false);
    const before = srv.sent.length;
    await runUpload(store, deps(srv), { ...job, lineIds: [job.lineIds[0]] });
    expect(srv.sent).toHaveLength(before);
  });

  it('401/403: se detiene y el lote queda', async () => {
    const srv = server();
    const { store, job } = setup([1]);
    await runUpload(store, deps(srv, { send: async () => Promise.reject(http(403, 'FORBIDDEN')) }), job);
    expect(store.get().notice).toBe('auth');
    expect(store.get().lines).toHaveLength(1);
    expect(isBusy(store.get())).toBe(false);
  });

  it('AL-25 · ubicación inexistente: queda «Sin ubicación», se detiene y el lote queda', async () => {
    const srv = server();
    const { store, job } = setup([1]);
    store.update((s) => ({ ...s, locationId: 'gone' }));
    await runUpload(store, deps(srv, { send: async () => Promise.reject(http(422, 'LOCATION_NOT_FOUND', true, { index: 0 })) }), job);
    expect(store.get()).toMatchObject({ notice: 'location', locationId: '', job: null, inflight: null });
    expect(store.get().lines).toHaveLength(1);
  });
});

describe('criterio 13 · recarga a media subida', () => {
  /** La pestaña «muere» con la petición en vuelo: lo guardado es lo único que queda. */
  async function dieMidSend(srv: ReturnType<typeof server>, commit: boolean) {
    const { store, job } = setup([3, 2]);
    void runUpload(
      store,
      deps(srv, {
        send: (b) => {
          srv.sent.push(structuredClone(b));
          if (commit) srv.commit(b);
          return new Promise<never>(() => {});
        },
        lock: (_n, fn) => fn(),
      }),
      job,
    );
    await Promise.resolve();
    const key = store.key.slice(LOT_KEY_PREFIX.length);
    resetLotStoresForTests();
    return lotStore(key);
  }

  it('llave y cuerpo se guardan ANTES de enviar; con la respuesta perdida tras el commit: N piezas, no 2N', async () => {
    const srv = server();
    const store = await dieMidSend(srv, true);
    expect(store.get().inflight?.body).toEqual(srv.sent[0]);
    await runUpload(store, deps(srv));
    expect(srv.sent).toHaveLength(1);
    expect(srv.pieces()).toBe(5);
    expect(created(store)).toBe(5);
    expect(store.get().lines).toHaveLength(0);
  });

  it('AL-24 = 404 y el envío tiene < 15 min: se reenvía LO MISMO con la misma llave', async () => {
    const srv = server();
    const store = await dieMidSend(srv, false);
    clock += 60_000;
    await runUpload(store, deps(srv));
    expect(srv.sent).toHaveLength(2);
    expect(srv.sent[1]).toEqual(srv.sent[0]);
    expect(srv.pieces()).toBe(5);
  });

  it('AL-24 = 404 y es más viejo: vuelve al lote como «No se subió», sin reenviar', async () => {
    const srv = server();
    const store = await dieMidSend(srv, false);
    clock += NEW_KEY_WAIT_MS + 1;
    await runUpload(store, deps(srv));
    expect(srv.sent).toHaveLength(1);
    expect(store.get().lines.map((l) => l.failure?.code)).toEqual(['NOT_SENT', 'NOT_SENT']);
    expect(isBusy(store.get())).toBe(false);
  });
});

describe('AL-28 · dos pestañas', () => {
  it('dos «Subir» a la vez no duplican: la segunda espera el candado y relee', async () => {
    const srv = server();
    const { store, job } = setup(Array(120).fill(1));
    await Promise.all([runUpload(store, deps(srv), job), runUpload(store, deps(srv), job)]);
    expect(srv.pieces()).toBe(120);
  });
});

describe('clasificación (AL-26)', () => {
  it('solo un 500 CON sobre es una respuesta de la aplicación', () => {
    expect(classify(http(500, 'INTERNAL', true))).toBe('answered');
    expect(classify(http(500, 'INTERNAL', false))).toBe('noResponse');
    expect(classify(http(502, 'INTERNAL', true))).toBe('noResponse');
    expect(classify(http(409, 'CONFLICT'))).toBe('noResponse');
    expect(classify(http(409, 'IDEMPOTENCY_CONFLICT'))).toBe('keyConflict');
    expect(classify(http(401, 'UNAUTHENTICATED'))).toBe('auth');
  });
});
