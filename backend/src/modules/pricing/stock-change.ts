/**
 * stock-change.ts — §PISO-COSTO F1 (§3 «cada vez que una pieza sale o regresa del conjunto de existencias»): el aviso `cost_change` del SKU.
 *
 * Venta, retiro, cancelación, reembolso, expiración de reserva y liberación viven en ≥ 10 sitios (dentro de transacciones distintas). En vez de
 * pasar un `ListingPriceService` por cada uno, llaman `notifyStockChange(ids)`: junta los ids unos segundos (para que la transacción de quien
 * avisa YA haya confirmado) y encola UN `cost_change` por SKU. Nunca lanza ni espera: si el aviso se pierde, el cálculo `daily` y la decisión
 * en vivo (`applyCostFloor`) siguen siendo la red de seguridad.
 */
export type StockChangeSink = (itemIds: string[]) => Promise<unknown>;

const DEBOUNCE_MS = 2_000;
let sink: StockChangeSink | null = null;
const pending = new Set<string>();
let timer: NodeJS.Timeout | null = null;

/** La registra `ListingPriceService.onApplicationBootstrap`. */
export function registerStockChangeSink(s: StockChangeSink | null): void {
  sink = s;
}

/** Avisa que estas piezas entraron/salieron de las existencias (cualquier estado: el SKU se lee de la pieza). */
export function notifyStockChange(itemIds: Iterable<string>): void {
  for (const id of itemIds) pending.add(id);
  if (pending.size === 0 || timer || !sink) return;
  timer = setTimeout(() => void flushStockChanges(), DEBOUNCE_MS);
  timer.unref?.();
}

/** Lanza lo juntado ahora (pruebas y cierre). */
export async function flushStockChanges(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  const ids = [...pending];
  pending.clear();
  if (ids.length === 0 || !sink) return;
  try {
    await sink(ids);
  } catch {
    /* el aviso nunca hace fallar a quien lo manda */
  }
}
