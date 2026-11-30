/**
 * stock-change.ts — §PISO-COSTO F1 (§3 «cada vez que una pieza sale o regresa del conjunto de existencias»): el aviso `cost_change` del SKU.
 *
 * Venta, retiro, cancelación, reembolso, expiración de reserva y liberación viven en ≥ 10 sitios (dentro de transacciones distintas). En vez de
 * pasar un `ListingPriceService` por cada uno, llaman `notifyStockChange(ids, tx)`.
 *
 * ⭐ SC-2 (PC-35): el aviso es DURABLE. Con `tx`, escribe una fila `queued` de `ListingPriceRun` EN LA MISMA transacción del cambio de existencias
 * o de costo (si la transacción se deshace, el aviso también; si confirma, el aviso ya está). Esa fila es la fuente: el worker
 * (`ListingPriceService.drainQueued`) la reclama y reevalúa los SKU afectados. La parte en memoria SOLO agrupa (junta unos segundos para que la
 * transacción de quien avisa YA haya confirmado y despierta al worker): si se pierde, el worker la encuentra en la tabla (tic periódico, `daily`, arranque).
 * Sin `tx` (compatibilidad) solo existe la parte en memoria, como antes: la decisión en vivo y `daily` son su red.
 */
import type { Prisma } from '@prisma/client';

/** `durable = true` ⇒ despierta al worker de la tabla; `false` ⇒ reevalúa estos ids (aviso sin transacción). */
export type StockChangeSink = (itemIds: string[], durable: boolean) => Promise<unknown>;

const DEBOUNCE_MS = 2_000;
let sink: StockChangeSink | null = null;
const pending = new Set<string>();
let durablePending = false;
let timer: NodeJS.Timeout | null = null;

/** La registra `ListingPriceService.onApplicationBootstrap`. */
export function registerStockChangeSink(s: StockChangeSink | null): void {
  sink = s;
}

/**
 * Avisa que estas piezas entraron/salieron de las existencias (cualquier estado: el SKU se lee de la pieza). Con `tx`: ESCRIBE la fila durable en esa
 * transacción (su fallo hace fallar la transacción: un cambio de existencias sin aviso durable no confirma) y además despierta al worker tras unos segundos.
 */
export async function notifyStockChange(itemIds: Iterable<string>, tx?: Pick<Prisma.TransactionClient, 'listingPriceRun'>): Promise<void> {
  const ids = [...new Set(itemIds)];
  if (ids.length === 0) return;
  if (tx) {
    const now = new Date();
    // `?.`: solo los dobles de prueba unitarios traen una `tx` sin el modelo; un cliente Prisma real siempre lo tiene (lo mide PC-35 por integración).
    await tx.listingPriceRun?.create({
      data: {
        businessDate: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())),
        trigger: 'cost_change',
        status: 'queued',
        scopeItemCount: ids.length,
        scopeItemIds: ids,
      },
    });
    durablePending = true;
  } else {
    for (const id of ids) pending.add(id);
  }
  if (timer || !sink) return;
  timer = setTimeout(() => void flushStockChanges(), DEBOUNCE_MS);
  timer.unref?.();
}

/** Lanza lo juntado ahora (pruebas y cierre). */
export async function flushStockChanges(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  const ids = [...pending];
  const durable = durablePending;
  pending.clear();
  durablePending = false;
  if (!sink || (ids.length === 0 && !durable)) return;
  try {
    if (durable) await sink([], true);
    if (ids.length > 0) await sink(ids, false);
  } catch {
    /* el aviso nunca hace fallar a quien lo manda */
  }
}

/** Descarta lo que está en memoria SIN lanzarlo (simula el aviso en memoria perdido: reinicio, caída del proceso). Solo pruebas. */
export function discardInMemoryStockChanges(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  pending.clear();
  durablePending = false;
}
