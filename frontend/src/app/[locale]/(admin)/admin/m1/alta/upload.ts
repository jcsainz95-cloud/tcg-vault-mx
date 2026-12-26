/**
 * §ALTA-LOTE — motor de la subida (AL-20, AL-20b, AL-21, AL-26). REGLA DE DINERO: repetir un envío con otra llave
 * duplica piezas y costo. Por eso:
 *
 *  - llave y cuerpo exactos se GUARDAN antes de enviar, y la tanda cerrada se escribe de una sola vez;
 *  - sin respuesta de la aplicación ⇒ siempre la MISMA llave y el MISMO cuerpo (2, 5, 15 y luego cada 60 s);
 *  - llave nueva solo si la aplicación contestó, y nunca antes de 15 min de un envío que se quedó sin respuesta
 *    (salvo que `GET …/batch/:batchKey` diga qué pasó);
 *  - crear y enviar tandas va con candado entre pestañas y relee antes.
 */
import { ApiClientError } from '@/lib/api-client';
import type { AltaBatchResponse } from '@/lib/api/inventory-alta';
import type { BatchCreateInventoryRequest } from '@/types/contract';
import { applyResponse, nextChunk, uid, type Inflight, type LotState, type UploadJob } from './lot';
import type { LotStore } from './lot-store';

export const RETRY_DELAYS_MS = [2000, 5000, 15000];
export const RETRY_STEADY_MS = 60_000;
export const NEW_KEY_WAIT_MS = 15 * 60_000;

export interface UploadDeps {
  send: (body: BatchCreateInventoryRequest) => Promise<AltaBatchResponse>;
  lookup: (batchKey: string) => Promise<AltaBatchResponse>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  lock: <T>(name: string, fn: () => Promise<T>) => Promise<T>;
}

const chains = new Map<string, Promise<unknown>>();

/** `navigator.locks` (entre pestañas); sin él, una cola en la propia pestaña. */
export function browserLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) return navigator.locks.request(name, fn) as Promise<T>;
  const next = (chains.get(name) ?? Promise.resolve()).then(fn, fn);
  chains.set(
    name,
    next.catch(() => undefined),
  );
  return next;
}

export type Failure = 'noResponse' | 'keyConflict' | 'auth' | 'answered';

/** AL-26: ¿contestó la aplicación? */
export function classify(e: unknown): Failure {
  if (!(e instanceof ApiClientError)) return 'noResponse';
  const { status, code } = e;
  if (status === 409 && code === 'IDEMPOTENCY_CONFLICT') return 'keyConflict';
  // El `409 CONFLICT` «en proceso»: la primera petición sigue viva.
  if (status === 409 && code === 'CONFLICT') return 'noResponse';
  if (status === 429 || status === 502 || status === 503 || status === 504) return 'noResponse';
  if (status >= 500 && !e.enveloped) return 'noResponse';
  if (status === 401 || status === 403) return 'auth';
  if (status < 400) return 'noResponse';
  return 'answered';
}

/** `details.index`, o `items.N` / `items[N]` en el mensaje o los detalles. */
export function failedIndex(e: ApiClientError): number | null {
  const direct = e.details?.index;
  if (typeof direct === 'number') return direct;
  const m = /items[.[](\d+)/.exec(`${e.message} ${JSON.stringify(e.details ?? {})}`);
  return m ? Number(m[1]) : null;
}

/** La lectura de AL-24: la respuesta, `null` si no existe (404) o `'blocked'` si no se puede saber todavía. */
async function lookup(deps: UploadDeps, key: string): Promise<AltaBatchResponse | null | 'auth' | 'unknown'> {
  try {
    const res = await deps.lookup(key);
    return Array.isArray(res?.results) ? res : 'unknown';
  } catch (e) {
    if (e instanceof ApiClientError && e.status === 404 && e.code === 'NOT_FOUND') return null;
    return classify(e) === 'auth' ? 'auth' : 'unknown';
  }
}

const delayFor = (n: number) => RETRY_DELAYS_MS[n] ?? RETRY_STEADY_MS;

function failLines(s: LotState, ids: string[], error: { code: string; message: string }): LotState {
  return { ...s, inflight: null, lines: s.lines.map((l) => (ids.includes(l.id) ? { ...l, failure: error } : l)) };
}

/** La tanda no llegó y ya pasó el plazo: sus líneas vuelven al lote como «No se subió». */
function returnToLot(s: LotState, inflight: Inflight): LotState {
  return { ...failLines(s, inflight.lineIds, { code: 'NOT_SENT', message: '' }), job: null, step: 'revisar' };
}

/**
 * Lleva UNA tanda en vuelo hasta un desenlace. `continue` = sigue la subida; `stop` = se detiene.
 * `resumed`: la tanda venía guardada (recarga, otra pestaña) ⇒ primero se pregunta qué pasó con su llave.
 */
async function settle(store: LotStore, deps: UploadDeps, resumed: boolean): Promise<'continue' | 'stop'> {
  let failures = 0;
  let consult = resumed;
  for (;;) {
    const state = store.reload();
    const inflight = state.inflight;
    if (!inflight) return 'continue';

    if (consult) {
      const found = await lookup(deps, inflight.batchKey);
      if (found === 'auth') {
        store.update((s) => ({ ...s, notice: 'auth' }));
        return 'stop';
      }
      if (found === 'unknown') {
        await deps.sleep(delayFor(failures++));
        continue;
      }
      consult = false;
      // Se envió y esta pestaña nunca supo la respuesta: cuenta como envío SIN respuesta (AL-26 i).
      store.update((s) => (s.inflight ? { ...s, inflight: { ...s.inflight, unansweredAt: s.inflight.unansweredAt ?? s.inflight.lastSentAt } } : s));
      if (found) {
        store.update((s) => applyResponse(s, inflight, found));
        return 'continue';
      }
      if (deps.now() - inflight.lastSentAt >= NEW_KEY_WAIT_MS) {
        store.update((s) => returnToLot(s, inflight));
        return 'stop';
      }
    }

    // ANTES de enviar queda guardado que se envió (y cuándo).
    const sentAt = deps.now();
    store.update((s) => (s.inflight ? { ...s, inflight: { ...s.inflight, attempts: s.inflight.attempts + 1, lastSentAt: sentAt }, job: s.job && { ...s.job, touchedAt: sentAt } } : s));
    try {
      const res = await deps.send(inflight.body);
      if (!Array.isArray(res?.results)) throw new TypeError('empty response');
      store.update((s) => (s.inflight?.batchKey === inflight.batchKey ? applyResponse(s, s.inflight, res) : s));
      return 'continue';
    } catch (e) {
      const kind = classify(e);
      const unansweredAt = store.reload().inflight?.unansweredAt ?? null;

      if (kind === 'keyConflict') {
        // (iii) NO es «0 piezas»: se detiene, se consulta y esas líneas quedan apartadas.
        let found = await lookup(deps, inflight.batchKey);
        while (found === 'unknown') {
          await deps.sleep(delayFor(failures++));
          found = await lookup(deps, inflight.batchKey);
        }
        const results = found && found !== 'auth' ? found.results : [];
        store.update((s) => ({
          ...s,
          inflight: null,
          job: null,
          notice: 'conflict',
          step: 'revisar',
          lines: s.lines.map((l) => {
            const index = inflight.lineIds.indexOf(l.id);
            if (index < 0) return l;
            const r = results.find((x) => x.index === index);
            return { ...l, apart: { folios: r?.ok ? r.folios : [] } };
          }),
        }));
        return 'stop';
      }

      if (kind === 'auth') {
        store.update((s) =>
          // Con un envío previo sin respuesta, la tanda se conserva (misma llave) hasta saber qué pasó.
          unansweredAt == null ? { ...s, inflight: null, job: null, notice: 'auth', step: 'revisar' } : { ...s, notice: 'auth' },
        );
        return 'stop';
      }

      if (kind === 'answered') {
        const err = e as ApiClientError;
        if (unansweredAt != null || err.status >= 500) {
          const found = await lookup(deps, inflight.batchKey);
          if (found === 'auth') {
            store.update((s) => ({ ...s, notice: 'auth' }));
            return 'stop';
          }
          if (found && typeof found === 'object') {
            store.update((s) => (s.inflight ? applyResponse(s, s.inflight, found) : s));
            return 'continue';
          }
          // Sin saber, o dentro del plazo de un envío sin respuesta: lo mismo con la misma llave.
          if (found !== null || (unansweredAt != null && deps.now() - unansweredAt < NEW_KEY_WAIT_MS)) {
            await deps.sleep(delayFor(failures++));
            continue;
          }
        }
        if (err.code === 'LOCATION_NOT_FOUND') {
          store.update((s) => ({ ...s, inflight: null, job: null, locationId: '', notice: 'location', step: 'revisar' }));
          return 'stop';
        }
        const failure = { code: err.code, message: err.message };
        store.update((s) => {
          const bad = err.status < 500 ? failedIndex(err) : null;
          if (bad != null && inflight.lineIds[bad]) return failLines(s, [inflight.lineIds[bad]], failure);
          if (inflight.lineIds.length === 1) return failLines(s, inflight.lineIds, failure);
          // Sin saber cuál es: una por una, para aislar la mala.
          return { ...s, inflight: null, job: s.job && { ...s.job, isolate: [...s.job.isolate, ...inflight.lineIds] } };
        });
        return 'continue';
      }

      // Sin respuesta.
      store.update((s) => (s.inflight ? { ...s, inflight: { ...s.inflight, unansweredAt: sentAt } } : s));
      await deps.sleep(delayFor(failures++));
    }
  }
}

/**
 * Corre (o reanuda) la subida. Con `job`, la empieza; si ya hay una en marcha, solo la sigue. Devuelve cuando no queda
 * nada que hacer en esta pestaña.
 */
export function runUpload(store: LotStore, deps: UploadDeps, job?: UploadJob): Promise<void> {
  return deps.lock(store.key, async () => {
    let state = store.reload();
    if (job && !state.job && !state.inflight) {
      const present = job.lineIds.filter((id) => state.lines.some((l) => l.id === id && !l.apart));
      if (present.length === 0) return;
      const total = state.lines.filter((l) => present.includes(l.id)).reduce((n, l) => n + l.qty, 0);
      state = store.update((s) => ({
        ...s,
        notice: null,
        // Una subida nueva sin fallas pendientes empieza un «Listo» nuevo; si las hay, lo ya subido se junta.
        done: s.carry ? s.done : [],
        carry: true,
        lines: s.lines.map((l) => (present.includes(l.id) ? { ...l, failure: undefined } : l)),
        job: { ...job, lineIds: present, total, done: 0, touchedAt: deps.now() },
      }));
    }
    for (;;) {
      state = store.reload();
      if (state.inflight) {
        if ((await settle(store, deps, state.inflight.attempts > 0)) === 'stop') return;
        continue;
      }
      if (!state.job) return;
      // Recarga o pestaña abandonada entre tandas: pasado el plazo no se sigue sola; el lote queda como está.
      if (deps.now() - state.job.touchedAt >= NEW_KEY_WAIT_MS) {
        store.update((s) => ({ ...s, job: null, step: 'revisar' }));
        return;
      }
      const chunk = nextChunk(state);
      if (chunk.items.length === 0) {
        store.update((s) => ({ ...s, job: null, step: 'listo', carry: s.lines.some((l) => l.failure || l.apart) }));
        return;
      }
      const batchKey = uid();
      store.update((s) => ({
        ...s,
        inflight: { batchKey, body: { batchKey, items: chunk.items }, lineIds: chunk.lineIds, attempts: 0, lastSentAt: deps.now(), unansweredAt: null },
      }));
      if ((await settle(store, deps, false)) === 'stop') return;
    }
  });
}
