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
  /** Por motivo: a quién se le mandó y cuándo quedó mandado a todos. */
  sent: Partial<Record<PendingReason, { to: string[]; at?: string }>>;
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

export async function applyPending(state: CatalogAutoStateService, updates: PendingUpdate[]): Promise<void> {
  if (updates.length === 0) return;
  const cur = await readPending(state);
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
  if (dirty) await state.set(CATALOG_AUTO_KEYS.expansionsPending, cur);
}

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
