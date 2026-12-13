'use client';

/**
 * §FOTO — estado de la tira de fotos (FT-2) + cola sin señal (FT-33) + confirmación idempotente (FT-37).
 * Una foto = una tarjeta con su `clientShotId`. Al disparar, la tarjeta nace «leyendo» y la cámara queda libre.
 * Si no hay señal (o el servidor está caído / tope diario), la foto se guarda en IndexedDB y se reintenta sola.
 * El cliente nunca calcula dinero: el 70 % y la oferta los fija el servidor (FT-25/FT-34).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  confirmPhotoItem,
  isRetryableShotError,
  recognizePhoto,
  type PhotoCandidate,
  type PhotoKind,
  type PhotoMode,
  type PhotoRecognizeResponse,
} from '@/lib/api/photo';
import { asApiError } from '@/lib/api-client';
import type { Finish } from '@/types/contract';
import { pesosToCents } from '@/lib/money-input';
import { patternChoiceRequired } from './versions';
import {
  QUEUE_MAX_ATTEMPTS,
  canEnqueue,
  createIdbStore,
  dueShots,
  retryDelayMs,
  type QueuedShot,
  type ShotStore,
} from './queue';

export type ShotStatus = 'reading' | 'queued' | 'ready' | 'choose' | 'retake' | 'not_found' | 'stuck' | 'confirmed';

export interface ShotEdits {
  quantity: number;
  language: string;
  finish: Finish;
  cardProductId?: number;
  /** §BALL: `undefined` = sin elegir; `null` = «Reverse normal»; código = versión con patrón. */
  pattern?: string | null;
  gradeValue?: string;
  gradingCompany?: string;
  /** slab: certificado leído o tecleado (FT-22b) */
  certNumber?: string;
  /** texto del costo si el súper-admin lo tocó; `null` = no tocado ⇒ el servidor aplica el 70 % */
  costInput: string | null;
}

export type ConfirmState =
  | { state: 'idle' }
  | { state: 'saving' }
  | { state: 'error'; reason: 'offline' | 'noMarket' | 'aboveMarket' | 'cert' | 'patternRequired' | 'patternNotFound' | 'patternMismatch' | 'generic' }
  | { state: 'done'; folios: string[]; published: boolean | null; alreadyApplied: boolean };

export interface Shot {
  id: string;
  mode: PhotoMode;
  createdAt: number;
  thumb: string;
  status: ShotStatus;
  response: PhotoRecognizeResponse | null;
  chosen: PhotoCandidate | null;
  edits: ShotEdits | null;
  /** retomas seguidas sobre esta tarjeta (FT-17: a la segunda se ofrece el buscador manual) */
  retakeStreak: number;
  showManual: boolean;
  confirm: ConfirmState;
  /** FT-28/§13: tope diario alcanzado (la foto espera en cola hasta `resetAt`, no pasa a «Repetir») */
  dailyCap?: 'user' | 'global' | null;
  /** por qué espera en cola con señal: tope/ritmo (429) o reintento corto (409); sin valor = sin señal/servidor caído */
  queuedWhy?: 'cap' | 'rate' | 'conflict' | null;
}

const CONFLICT_RETRY_MS = 1_500;

function isConflict(e: unknown): boolean {
  const err = asApiError(e);
  return !!err && (err.status === 409 || err.code === 'CONFLICT');
}

/** §13: `PHOTO_RATE` / `PHOTO_DAILY_CAP` no cuentan intento; devuelve cuánto esperar (ms) o `null` si no aplica. */
export function throttleInfo(e: unknown, now: number = Date.now()): { waitMs: number; dailyCap: 'user' | 'global' | null } | null {
  const err = asApiError(e);
  if (!err) return null;
  if (err.code === 'PHOTO_RATE') {
    const d = Number((err.details as { retryAfterSeconds?: unknown } | undefined)?.retryAfterSeconds);
    const h = Number(err.retryAfter);
    const secs = Number.isFinite(d) && d > 0 ? d : Number.isFinite(h) && h > 0 ? h : 5;
    return { waitMs: Math.min(secs, 3600) * 1000, dailyCap: null };
  }
  if (err.code === 'PHOTO_DAILY_CAP') {
    const det = err.details as { scope?: unknown; resetAt?: unknown } | undefined;
    const reset = typeof det?.resetAt === 'string' ? Date.parse(det.resetAt) : NaN;
    const waitMs = Number.isFinite(reset) ? Math.max(1000, reset - now) : 15 * 60_000;
    return { waitMs, dailyCap: det?.scope === 'global' ? 'global' : 'user' };
  }
  return null;
}

export interface NewShot {
  blob: Blob;
  kindHint?: PhotoKind;
  barcode?: string;
  certNumber?: string;
  /** tarjeta a repetir (conserva la racha de «repite») */
  replaceId?: string;
}

/** §FOTO-STOCK (FS-7): el servidor rechazó por pasar el tope por carta (409 `PHOTO_OVER_CAP`); `total` = `null` si no pudo contar. */
export interface OverCapResult {
  overCap: { total: number | null; requested: number; cap: number };
  /** El 409 trae `cards[]` (una tanda puede pasarse en varias cartas): todas se muestran en el diálogo. */
  cards: Array<{ cardId: string | null; total: number | null; requested: number; cap: number }>;
}

function overCapFrom(details: unknown, requested: number): OverCapResult {
  const row = (x: unknown) => {
    const d = (x ?? {}) as { cardId?: unknown; stockTotal?: unknown; requested?: unknown; cap?: unknown };
    return {
      cardId: typeof d.cardId === 'string' ? d.cardId : null,
      total: typeof d.stockTotal === 'number' ? d.stockTotal : null,
      requested: typeof d.requested === 'number' ? d.requested : requested,
      cap: typeof d.cap === 'number' ? d.cap : 0,
    };
  };
  const list = (details as { cards?: unknown } | undefined)?.cards;
  const cards = Array.isArray(list) && list.length > 0 ? list.map(row) : [row(details)];
  const { cardId: _c, ...first } = cards[0];
  return { overCap: first, cards };
}

/** Motivo del fallo al confirmar, por `code`/campo (nunca el `message` del servidor, que viene en inglés). */
export function shotErrorReason(code: string, details?: unknown): 'aboveMarket' | 'noMarket' | 'cert' | 'patternRequired' | 'patternNotFound' | 'patternMismatch' | 'generic' {
  if (code === 'COST_ABOVE_MARKET') return 'aboveMarket';
  if (code === 'PATTERN_CHOICE_REQUIRED') return 'patternRequired';
  if (code === 'PATTERN_NOT_FOUND') return 'patternNotFound';
  if (code === 'PATTERN_FINISH_MISMATCH') return 'patternMismatch';
  if (/PRICE|MARKET/.test(code)) return 'noMarket';
  const fields = (details as { fields?: Array<{ field?: unknown }> } | undefined)?.fields;
  if (Array.isArray(fields) && fields.some((f) => f?.field === 'certNumber')) return 'cert';
  return 'generic';
}

/** FT-22b: certificado de la foto = 6-12 dígitos o vacío (= sin certificado). */
export function certInvalid(v: string | undefined): boolean {
  const t = (v ?? '').trim();
  return t !== '' && !/^\d{6,12}$/.test(t);
}

export function editsFor(c: PhotoCandidate): ShotEdits {
  return {
    quantity: 1,
    language: c.language === 'es' ? 'es' : 'en',
    finish: c.finish,
    cardProductId: c.cardProductId,
    gradeValue: c.gradeValue ?? undefined,
    gradingCompany: c.gradingCompany ?? undefined,
    certNumber: c.cert ?? undefined,
    costInput: null,
  };
}

function uuid(): string {
  return globalThis.crypto.randomUUID();
}

export function usePhotoShots(mode: PhotoMode, deps: { isSuperAdmin: boolean }) {
  const [shots, setShots] = useState<Shot[]>([]);
  const shotsRef = useRef<Shot[]>([]);
  shotsRef.current = shots;
  const [online, setOnline] = useState(true);
  /** FT-33: el almacenamiento del dispositivo falló al guardar una foto sin señal (no se traga en silencio) */
  const [storageError, setStorageError] = useState(false);
  const scheduled = useRef(new Set<string>());
  const store = useRef<ShotStore | null>(null);
  const blobs = useRef(new Map<string, QueuedShot>());
  const inFlight = useRef(new Set<string>());
  const confirming = useRef(new Set<string>());
  const modeRef = useRef(mode);
  const chain = useRef<Promise<void>>(Promise.resolve());

  const patch = useCallback((id: string, p: Partial<Shot> | ((s: Shot) => Partial<Shot>)) => {
    setShots((all) => all.map((s) => (s.id === id ? { ...s, ...(typeof p === 'function' ? p(s) : p) } : s)));
  }, []);

  const getStore = useCallback((): ShotStore => (store.current ??= createIdbStore()), []);

  /** Aplica la respuesta del servidor a la tarjeta. */
  const applyResponse = useCallback(
    (id: string, r: PhotoRecognizeResponse) => {
      patch(id, (s) => {
        const first = r.candidates[0] ?? null;
        if (r.status === 'matched' && first) return { status: 'ready', response: r, chosen: first, edits: editsFor(first), retakeStreak: 0 };
        if (r.status === 'choose' && r.candidates.length > 0) return { status: 'choose', response: r, chosen: null, edits: null, retakeStreak: 0 };
        if (r.status === 'retake') {
          const streak = s.retakeStreak + 1;
          return { status: 'retake', response: r, retakeStreak: streak, showManual: streak >= 2 };
        }
        return { status: 'not_found', response: r, showManual: true };
      });
    },
    [patch],
  );

  const send = useCallback(
    async (q: QueuedShot) => {
      if (inFlight.current.has(q.clientShotId)) return;
      inFlight.current.add(q.clientShotId);
      try {
        const r = await recognizePhoto({
          image: q.blob, clientShotId: q.clientShotId, mode: q.mode, kindHint: q.kindHint, barcode: q.barcode, certNumber: q.certNumber,
        });
        // FT-27: la foto se borra de la cola del dispositivo al resolverse.
        blobs.current.delete(q.clientShotId);
        await getStore().remove(q.clientShotId).catch(() => undefined);
        applyResponse(q.clientShotId, r);
      } catch (e) {
        const thr = throttleInfo(e);
        if (thr) {
          // No cuenta intento ni pasa a «stuck»: espera `Retry-After` / `resetAt`.
          const next: QueuedShot = { ...q, nextAt: Date.now() + thr.waitMs };
          blobs.current.set(q.clientShotId, next);
          await getStore().put(next).catch(() => setStorageError(true));
          patch(q.clientShotId, { status: 'queued', dailyCap: thr.dailyCap, queuedWhy: thr.dailyCap ? 'cap' : 'rate' });
        } else if (isRetryableShotError(e) || isConflict(e)) {
          const attempts = q.attempts + 1;
          // 409 CONFLICT (misma foto aún procesándose): reintento corto, no «Repetir».
          const next: QueuedShot = { ...q, attempts, nextAt: Date.now() + (isConflict(e) ? CONFLICT_RETRY_MS : retryDelayMs(attempts)) };
          blobs.current.set(q.clientShotId, next);
          await getStore().put(next).catch(() => setStorageError(true));
          // Pasados los intentos: «Repetir» (la foto NO se descarta sin avisar).
          patch(q.clientShotId, { status: attempts >= QUEUE_MAX_ATTEMPTS ? 'stuck' : 'queued', dailyCap: null, queuedWhy: isConflict(e) ? 'conflict' : null });
        } else {
          patch(q.clientShotId, { status: 'retake', response: null });
        }
      } finally {
        inFlight.current.delete(q.clientShotId);
      }
    },
    [applyResponse, getStore, patch],
  );

  /** Las fotos se leen una tras otra, en orden (FT-33), sin bloquear la cámara. */
  const enqueueSend = useCallback(
    (q: QueuedShot) => {
      // Una sola vez por foto en la cadena; al tocarle el turno se relee la versión vigente (respeta el backoff).
      if (scheduled.current.has(q.clientShotId)) return;
      scheduled.current.add(q.clientShotId);
      chain.current = chain.current.then(async () => {
        scheduled.current.delete(q.clientShotId);
        const cur = blobs.current.get(q.clientShotId);
        if (cur && cur.nextAt <= Date.now()) await send(cur);
      });
    },
    [send],
  );

  const addShot = useCallback(
    (n: NewShot): string => {
      const id = uuid();
      const streak = n.replaceId ? (shotsRef.current.find((s) => s.id === n.replaceId)?.retakeStreak ?? 0) : 0;
      if (n.replaceId) {
        const old = shotsRef.current.find((s) => s.id === n.replaceId);
        if (old) URL.revokeObjectURL(old.thumb);
        blobs.current.delete(n.replaceId);
        void getStore().remove(n.replaceId).catch(() => undefined);
      }
      const shot: Shot = {
        id, mode: modeRef.current, createdAt: Date.now(), thumb: URL.createObjectURL(n.blob), status: 'reading', response: null,
        chosen: null, edits: null, retakeStreak: streak, showManual: false, confirm: { state: 'idle' },
      };
      setShots((all) => [...all.filter((s) => s.id !== n.replaceId), shot]);
      const q: QueuedShot = {
        clientShotId: id, mode: modeRef.current, kindHint: n.kindHint, barcode: n.barcode, certNumber: n.certNumber,
        blob: n.blob, createdAt: shot.createdAt, attempts: 0, nextAt: 0,
      };
      blobs.current.set(id, q);
      enqueueSend(q);
      return id;
    },
    [enqueueSend, getStore],
  );

  /** «Guardar sin señal» solo si cabe en el dispositivo (100 fotos / 80 MB). */
  const queueHasRoom = useCallback((bytes: number) => canEnqueue([...blobs.current.values()], bytes), []);

  // Cambio de modo: lo que estaba «leyendo» se descarta (FT-1); la cola guardada y las tarjetas resueltas se conservan.
  useEffect(() => {
    modeRef.current = mode;
    setShots((all) =>
      all.filter((s) => {
        if (s.mode !== mode && s.status === 'reading') {
          blobs.current.delete(s.id);
          URL.revokeObjectURL(s.thumb);
          return false;
        }
        return true;
      }),
    );
  }, [mode]);

  // Hidratar la cola guardada (otra sesión sin señal).
  useEffect(() => {
    let cancelled = false;
    getStore()
      .all()
      .then((saved) => {
        if (cancelled || saved.length === 0) return;
        setShots((all) => {
          const have = new Set(all.map((s) => s.id));
          const add: Shot[] = saved
            .filter((q) => !have.has(q.clientShotId))
            .map((q) => {
              blobs.current.set(q.clientShotId, q);
              return {
                id: q.clientShotId, mode: q.mode, createdAt: q.createdAt, thumb: URL.createObjectURL(q.blob),
                status: q.attempts >= QUEUE_MAX_ATTEMPTS ? 'stuck' : 'queued', response: null, chosen: null, edits: null,
                retakeStreak: 0, showManual: false, confirm: { state: 'idle' },
              } as Shot;
            });
          return [...all, ...add].sort((a, b) => a.createdAt - b.createdAt);
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [getStore]);

  // Reintento automático: evento `online`, y un barrido corto mientras haya fotos guardadas.
  const sweep = useCallback(() => {
    for (const q of dueShots([...blobs.current.values()].filter((b) => !inFlight.current.has(b.clientShotId) && shotsRef.current.some((s) => s.id === b.clientShotId && s.status === 'queued')), Date.now())) {
      enqueueSend(q);
    }
  }, [enqueueSend]);

  useEffect(() => {
    setOnline(navigator.onLine !== false);
    const on = () => {
      setOnline(true);
      sweep();
    };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    const t = window.setInterval(sweep, 2_000);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      window.clearInterval(t);
    };
  }, [sweep]);

  const choose = useCallback(
    (id: string, c: PhotoCandidate) => patch(id, { status: 'ready', chosen: c, edits: editsFor(c), showManual: false }),
    [patch],
  );
  const setEdits = useCallback((id: string, e: Partial<ShotEdits>) => patch(id, (s) => (s.edits ? { edits: { ...s.edits, ...e }, ...(e.certNumber !== undefined && s.confirm.state === 'error' && s.confirm.reason === 'cert' ? { confirm: { state: 'idle' as const } } : {}) } : {})), [patch]);
  const toggleManual = useCallback((id: string, on: boolean) => patch(id, { showManual: on }), [patch]);

  const remove = useCallback(
    (id: string) => {
      const s = shotsRef.current.find((x) => x.id === id);
      if (s) URL.revokeObjectURL(s.thumb);
      blobs.current.delete(id);
      void getStore().remove(id).catch(() => undefined);
      setShots((all) => all.filter((x) => x.id !== id));
    },
    [getStore],
  );

  /** Confirmar = `items/batch` con `batchKey = clientShotId` (FT-23/FT-37): doble toque ⇒ una pieza. */
  const confirm = useCallback(
    async (id: string, opts: { aboveMarketOk?: boolean; overCapOk?: boolean } = {}): Promise<OverCapResult | undefined> => {
      const s = shotsRef.current.find((x) => x.id === id);
      if (!s || !s.chosen || !s.edits || confirming.current.has(id) || s.confirm.state === 'done') return undefined;
      // §BALL-9: carta con versiones de patrón + reverse sin elegir ⇒ no se envía (nunca se carga un Ball sola).
      if (patternChoiceRequired(s.chosen, s.edits.finish) && s.edits.pattern === undefined) {
        patch(id, { confirm: { state: 'error', reason: 'patternRequired' } });
        return undefined;
      }
      confirming.current.add(id);
      patch(id, { confirm: { state: 'saving' } });
      let costCents: number | undefined;
      if (deps.isSuperAdmin && s.edits.costInput !== null) {
        const c = pesosToCents(s.edits.costInput);
        if (c === null) {
          confirming.current.delete(id);
          patch(id, { confirm: { state: 'error', reason: 'generic' } });
          return undefined;
        }
        costCents = c;
      }
      try {
        const res = await confirmPhotoItem({
          clientShotId: id, candidate: s.chosen, quantity: s.edits.quantity, language: s.edits.language, finish: s.edits.finish,
          cardProductId: s.edits.cardProductId, pattern: s.edits.pattern, gradingCompany: s.edits.gradingCompany, gradeValue: s.edits.gradeValue, certNumber: s.edits.certNumber?.trim() || undefined,
          costCents, confirmAboveMarket: opts.aboveMarketOk, confirmOverCap: opts.overCapOk,
        });
        const line = res.results[0];
        if (line && !line.ok) {
          const code = line.error.code;
          if (code === 'PHOTO_OVER_CAP') {
            patch(id, { confirm: { state: 'idle' } });
            return overCapFrom((line.error as { details?: unknown }).details, s.edits.quantity);
          }
          const reason = shotErrorReason(code, (line.error as { details?: unknown }).details);
          patch(id, { confirm: { state: 'error', reason } });
          return undefined;
        }
        // §13: «publicada» solo si la línea lo afirma; en replay (`alreadyApplied`) sin dato no se afirma nada.
        const published: boolean | null = line && line.ok && typeof line.published === 'boolean' ? line.published : null;
        patch(id, {
          status: 'confirmed',
          confirm: { state: 'done', folios: line && line.ok ? line.folios : [], published, alreadyApplied: !!(res.alreadyApplied || res.idempotentReplay) },
        });
        return undefined;
      } catch (e) {
        const err = asApiError(e);
        const code = err?.code ?? '';
        // FS-7: 409 PHOTO_OVER_CAP no es un error: vuelve la tarjeta a «lista» y la pantalla pide confirmación con las cifras del servidor.
        if (code === 'PHOTO_OVER_CAP') {
          patch(id, { confirm: { state: 'idle' } });
          return overCapFrom(err?.details, s.edits.quantity);
        }
        const reason = isRetryableShotError(e) && !err ? 'offline' : shotErrorReason(code, err?.details);
        patch(id, { confirm: { state: 'error', reason } });
        return undefined;
      } finally {
        confirming.current.delete(id);
      }
    },
    [deps.isSuperAdmin, patch],
  );

  // Al salir de la pantalla se sueltan las miniaturas.
  useEffect(
    () => () => {
      for (const s of shotsRef.current) URL.revokeObjectURL(s.thumb);
    },
    [],
  );

  return { shots, online, storageError, addShot, choose, setEdits, toggleManual, remove, confirm, queueHasRoom };
}
