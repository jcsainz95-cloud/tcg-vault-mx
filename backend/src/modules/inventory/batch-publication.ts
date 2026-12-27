/**
 * batch-publication.ts — §ALTA-LOTE (docs/API_CONTRACT_ALTA_LOTE.md, AL-22/AL-23): lo que el alta por lote dice de la publicación
 * de cada línea y lo que guarda en `InventoryBatch.resultJson`. Sin Prisma ni decisión de precio: solo formas y reglas puras.
 */
import { createHash } from 'crypto';
import { PublishReevaluationOutcome } from './inventory-publish.port';

/** `removed` (AL-32): ya no está a la venta porque se retiró o se dio de baja; nada automático la repone. */
export type UnpublishedReason = 'price_pending' | 'cost_floor' | 'removed' | 'not_publishable' | 'busy_retry' | 'pending';

/** Resultado de publicación POR PIEZA, tal como se persiste (`resultJson.publication`). */
export type StoredPublication = Record<string, PublishReevaluationOutcome>;

/** Estado de UNA pieza HOY: `reason:null` ⇒ está (o ya estuvo) a la venta. */
export interface PiecePublicationState {
  reason: UnpublishedReason | null;
  /** Para AL-16: a quien no es `super_admin` no se le devuelve el costo de una aportación. */
  contribution: boolean;
}

/** Job `batch-publish-retry`: de 2 min (la petición ya terminó) a 24 h (después queda en «Listas para publicar»). */
export const BATCH_RETRY_MIN_AGE_MS = 2 * 60_000;
export const BATCH_RETRY_MAX_AGE_MS = 24 * 3600_000;

/** Orden en que se elige EL motivo de una línea cuando sus piezas difieren. */
const REASON_ORDER: readonly UnpublishedReason[] = ['price_pending', 'cost_floor', 'removed', 'not_publishable', 'busy_retry', 'pending'];

export function linePublication(ids: readonly string[], states: ReadonlyMap<string, PiecePublicationState>) {
  const reasons = ids.map((id) => states.get(id)?.reason).map((r) => (r === undefined ? 'pending' : r));
  const publishedCount = reasons.filter((r) => r === null).length;
  return {
    published: ids.length > 0 && publishedCount === ids.length,
    publishedCount,
    unpublishedReason: REASON_ORDER.find((r) => reasons.includes(r)) ?? null,
  };
}

/** Anota los resultados de una corrida. `published` es final y no se pisa (dos corridas sobre la misma pieza: gana la que publicó). */
export function mergePublication(stored: StoredPublication, run: readonly { inventoryItemId: string; outcome: PublishReevaluationOutcome }[]): StoredPublication {
  const out = { ...stored };
  for (const r of run) if (out[r.inventoryItemId] !== 'published') out[r.inventoryItemId] = r.outcome;
  return out;
}

/** ¿Falta resultado final en alguna pieza? (ninguno o `busy_retry`). */
export function unfinishedPieces(ids: readonly string[], publication: StoredPublication): string[] {
  return ids.filter((id) => publication[id] === undefined || publication[id] === 'busy_retry');
}

/** AL-21: huella estable del cuerpo (claves ordenadas, sin `undefined`; el orden de las líneas SÍ cuenta). */
export function bodyHashOf(items: readonly object[]): string {
  const norm = items.map((i) => Object.fromEntries(Object.entries(i).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))));
  return createHash('sha256').update(JSON.stringify(norm)).digest('hex');
}
