/**
 * §MOTOR-CARTAS lote 1 · B11 — colecciones que deberían haber entrado y no han entrado. Estado persistido en
 * `ConfigSetting` (`catalog.auto.expansionsPending`): una entrada sale cuando el grupo entra,
 * queda cubierto o deja de calificar (B11 «Quién»); nunca por una lectura caída o vacía de la fuente.
 */
import { CatalogAutoStateService, CATALOG_AUTO_KEYS } from './catalog-auto-state.service';
import { todayMx } from './tcgcsv-expansion';

export type PendingReason = 'quarantined' | 'no_floor' | 'cap' | 'error' | 'too_few_cards' | 'no_importable_cards';
/** «Más de 3 días» desde la salida sin entrar: el aviso sale el día 4. */
export const PENDING_ALERT_AFTER_DAYS = 3;

export interface PendingEntry {
  name: string;
  reason: PendingReason;
  detail: string[];
  /** `YYYY-MM-DD`: `publishedOn`, o la primera vez que vimos el grupo si la fuente lo re-fechó. */
  releasedOn: string;
  /** Por motivo: a quién se le mandó, quién tiene un envío en curso y cuándo quedó mandado a todos. */
  sent: Partial<Record<PendingReason, PendingMark>>;
}
export interface PendingMark {
  to: string[];
  at?: string;
  /** Marca tomada y sin confirmar: correo del dueño → cuándo se tomó. Vence sola a la hora. */
  claims?: Record<string, string>;
}
export type PendingMap = Record<string, PendingEntry>;

/** Lo que una corrida del paso de expansiones sabe de un grupo: `entry: null` ⇒ entró, quedó cubierto o dejó de calificar. */
export interface PendingUpdate {
  groupId: number;
  entry: Pick<PendingEntry, 'name' | 'reason' | 'detail' | 'releasedOn'> | null;
}

export async function readPending(state: CatalogAutoStateService): Promise<PendingMap> {
  return (await state.get<PendingMap>(CATALOG_AUTO_KEYS.expansionsPending)) ?? {};
}

const mutatePending = <R>(state: CatalogAutoStateService, change: (map: PendingMap) => { dirty: boolean; result: R }): Promise<R> =>
  state.mutate<PendingMap, R>(CATALOG_AUTO_KEYS.expansionsPending, {}, change);

export async function applyPending(state: CatalogAutoStateService, updates: PendingUpdate[]): Promise<void> {
  if (updates.length === 0) return;
  await mutatePending(state, (cur) => {
    let dirty = false;
    for (const u of updates) {
      const key = String(u.groupId);
      if (u.entry) {
        const next = { ...u.entry, sent: cur[key]?.sent ?? {} };
        if (JSON.stringify(cur[key]) !== JSON.stringify(next)) {
          cur[key] = next;
          dirty = true;
        }
      } else if (cur[key]) {
        delete cur[key];
        dirty = true;
      }
    }
    return { dirty, result: undefined };
  });
}

/** Una marca tomada y no confirmada en este tiempo (proceso caído) se puede volver a tomar. */
export const PENDING_CLAIM_TTL_MS = 60 * 60 * 1000;

export interface PendingClaim {
  groupId: string;
  reason: PendingReason;
  name: string;
  detail: string[];
  releasedOn: string;
}

const isDue = (e: PendingEntry, now: Date): boolean => daysSince(e.releasedOn, now) > PENDING_ALERT_AFTER_DAYS && !e.sent[e.reason]?.at;

/** TOMA, de forma atómica, lo que a este destinatario le falta avisar. Solo quien la tomó envía. */
export async function claimPending(state: CatalogAutoStateService, email: string, owners: string[], now: Date): Promise<PendingClaim[]> {
  return mutatePending(state, (map) => {
    const claimed: PendingClaim[] = [];
    let dirty = false;
    for (const [groupId, e] of Object.entries(map)) {
      if (!isDue(e, now)) continue;
      const mark: PendingMark = (e.sent[e.reason] ??= { to: [] });
      if (mark.to.includes(email)) {
        if (owners.every((o) => mark.to.includes(o))) {
          mark.at = now.toISOString();
          dirty = true;
        }
        continue;
      }
      const taken = mark.claims?.[email];
      if (taken && now.getTime() - Date.parse(taken) <= PENDING_CLAIM_TTL_MS) continue;
      (mark.claims ??= {})[email] = now.toISOString();
      dirty = true;
      claimed.push({ groupId, reason: e.reason, name: e.name, detail: e.detail, releasedOn: e.releasedOn });
    }
    return { dirty, result: claimed };
  });
}

/** Cierra la toma: `sent` ⇒ queda avisado (y `at` cuando ya son todos); si el correo falló, se libera. Devuelve lo que quedó completo. */
export async function settlePending(
  state: CatalogAutoStateService,
  email: string,
  claimed: PendingClaim[],
  opts: { sent: boolean; owners: string[]; now: Date },
): Promise<string[]> {
  return mutatePending(state, (map) => {
    const done: string[] = [];
    for (const c of claimed) {
      const mark = map[c.groupId]?.sent[c.reason];
      if (!mark) continue; // salió de la lista mientras se enviaba
      delete mark.claims?.[email];
      if (!opts.sent) continue;
      if (!mark.to.includes(email)) mark.to.push(email);
      if (!mark.at && opts.owners.every((o) => mark.to.includes(o))) {
        mark.at = opts.now.toISOString();
        done.push(c.name);
      }
    }
    return { dirty: true, result: done };
  });
}

export const isAnyPendingDue = (map: PendingMap, now: Date): boolean => Object.values(map).some((e) => isDue(e, now));

export const daysSince = (releasedOn: string, now: Date): number =>
  Math.round((Date.parse(todayMx(now).replace(/\//g, '-')) - Date.parse(releasedOn)) / 86_400_000);

/** Forma de `GET /admin/catalog/sync-status` → `expansionsPending[]`. */
export function pendingView(map: PendingMap, now: Date) {
  return Object.entries(map)
    .map(([groupId, e]) => ({
      groupId: Number(groupId),
      name: e.name,
      reason: e.reason,
      releasedOn: e.releasedOn,
      days: daysSince(e.releasedOn, now),
      alertedAt: e.sent[e.reason]?.at ?? null,
    }))
    .sort((a, b) => a.groupId - b.groupId);
}
