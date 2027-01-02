/**
 * inventory-history.ts — §REPORTES-TABLERO-2 §2: reconstrucción de la existencia con autocomprobación, sin schema. Pura.
 * En existencia al cierre del día D = creada ≤ D y estado a D ∈ `in_stock|listed|reserved`; estado a D = `toStatus` del último
 * movimiento ≤ D (si no hay, `fromStatus` del primero posterior; sin movimientos, el actual). Una pieza cuyo recorrido no
 * termina en su condición actual (o que salta de condición entre dos movimientos) queda fuera de TODA la historia.
 */
import type { InventoryStatus } from '@prisma/client';

export const STOCK_STATUSES: readonly InventoryStatus[] = ['in_stock', 'listed', 'reserved'];
export const isStock = (s: InventoryStatus) => STOCK_STATUSES.includes(s);

export interface MovementFact {
  day: string;
  fromStatus: InventoryStatus | null;
  toStatus: InventoryStatus | null;
}

export interface PieceHistory {
  createdDay: string;
  explained: boolean;
  /** En existencia antes del primer movimiento. */
  initial: boolean;
  /** En orden cronológico: desde `day`, la condición `stock`. */
  changes: { day: string; stock: boolean }[];
}

/** `movements` en orden cronológico. `currentStock` = de la plataforma Y en un estado de existencia, hoy. */
export function pieceHistory(createdDay: string, currentStock: boolean, movements: readonly MovementFact[]): PieceHistory {
  const changes: { day: string; stock: boolean }[] = [];
  let initial: boolean | null = null;
  let running: boolean | null = null;
  let explained = true;
  for (const m of movements) {
    const from = m.fromStatus === null ? null : isStock(m.fromStatus);
    const to = m.toStatus === null ? null : isStock(m.toStatus);
    if (from === null && to === null) continue;
    if (initial === null) initial = from ?? to;
    if (from !== null && running !== null && from !== running) explained = false;
    if (to !== null) {
      running = to;
      changes.push({ day: m.day, stock: to });
    } else {
      running = from;
    }
  }
  // Sin movimientos que digan nada: solo se explica lo que sigue en existencia.
  if (running === null ? !currentStock : running !== currentStock) explained = false;
  return { createdDay, explained, initial: initial ?? currentStock, changes };
}

/** Un movimiento tal como está en la base (en orden cronológico). */
export interface MovementRow {
  createdAt: Date;
  fromStatus: InventoryStatus | null;
  toStatus: InventoryStatus | null;
  reason: string;
}

/**
 * §REPORTES-TABLERO-2 §2: la bóveda reembolsada `recuperada` no escribe movimiento (§M4-SHIP.18.5). La entrada se infiere de
 * la bitácora (`recoveredAt` = fechas de los registros que nombran la pieza, ascendentes): hecho `picking→listed` con la fecha
 * del PRIMER registro posterior a su `refund_return`, si desde entonces no hay un movimiento propio que la metiera.
 * ⛔ Nunca la fecha del reembolso.
 */
export function withRecoveries(movements: readonly MovementRow[], recoveredAt: readonly Date[]): MovementRow[] {
  const out = [...movements];
  for (const returned of movements.filter((m) => m.reason === 'refund_return')) {
    const at = recoveredAt.find((d) => d >= returned.createdAt);
    if (!at) continue;
    const since = out.slice(out.indexOf(returned) + 1).filter((m) => m.createdAt <= at);
    if (since.some((m) => m.toStatus !== null && isStock(m.toStatus) && m.fromStatus !== m.toStatus)) continue;
    const fact: MovementRow = { createdAt: at, fromStatus: 'picking', toStatus: 'listed', reason: 'inferred_recovery' };
    const next = out.findIndex((m) => m.createdAt > at);
    out.splice(next < 0 ? out.length : next, 0, fact);
  }
  return out;
}

export function inStockAt(h: PieceHistory, day: string): boolean {
  if (day < h.createdDay) return false;
  let state = h.initial;
  for (const c of h.changes) {
    if (c.day > day) break;
    state = c.stock;
  }
  return state;
}

/** §2 «1 %»: ¿las piezas sin explicación pesan más de 1 % de las de entonces? */
export const unavailableAt = (explainedInStock: number, unexplained: number) => unexplained * 100 > explainedInStock + unexplained;
