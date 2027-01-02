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
