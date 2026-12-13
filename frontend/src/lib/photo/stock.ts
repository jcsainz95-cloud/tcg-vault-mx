/**
 * §FOTO-STOCK (`docs/API_CONTRACT_FOTO_STOCK.md`): reglas de pantalla sobre `Candidate.stock`. Solo CONTEOS, nunca dinero.
 * El servidor es quien manda (revalida y da 409 `PHOTO_OVER_CAP`); aquí solo se avisa.
 */
import type { PhotoCandidate, PhotoStock } from '@/lib/api/photo';

export type StockTone = 'ok' | 'warn' | 'over';

/** FS-2 regla: `total + cantidad > cap` ⇒ aviso (el límite exacto no es pasarse). */
export function wouldExceed(stock: PhotoStock, requested: number): boolean {
  return stock.total + requested > stock.cap;
}

/** Verde < 80 % del tope, ámbar 80-100 %, rojo si pasaría (contrato §3). */
export function stockTone(stock: PhotoStock, requested: number): StockTone {
  if (wouldExceed(stock, requested)) return 'over';
  return stock.total * 5 >= stock.cap * 4 ? 'warn' : 'ok';
}

/** Cantidad de la tanda de una carta: suma de las tarjetas con esa `cardId` (el servidor la revalida al confirmar). */
export function requestedForCard(shots: Array<{ chosen: PhotoCandidate | null; qty: number }>, cardId: string | undefined): number {
  if (!cardId) return 0;
  return shots.reduce((n, s) => (s.chosen?.kind === 'single' && s.chosen.cardId === cardId ? n + s.qty : n), 0);
}

/** Suma de `stockCount` de las versiones que cumplen el filtro; `undefined` si el candidato no trae conteos por versión. */
export function versionStock(c: Pick<PhotoCandidate, 'versions'>, pred: (v: NonNullable<PhotoCandidate['versions']>[number]) => boolean): number | undefined {
  const rows = c.versions?.filter((v) => v.stockCount !== undefined);
  if (!rows || rows.length === 0) return undefined;
  return rows.filter(pred).reduce((n, v) => n + (v.stockCount ?? 0), 0);
}

/** «Etiqueta (N)» cuando hay conteo; sin conteo, la etiqueta sola. */
export function withCount(label: string, n: number | undefined): string {
  return n === undefined ? label : `${label} (${n})`;
}

/** Datos del aviso/diálogo de tope: `unknown` = el conteo falló (`stock:null`), no se asume cero. */
export type OverCapInfo = { unknown: true; requested: number; cap?: undefined; total?: undefined } | { unknown?: false; total: number; requested: number; cap: number };

export function overCapOf(c: PhotoCandidate | null, requested: number): OverCapInfo | null {
  if (!c || c.kind !== 'single' || c.stock === undefined) return null;
  if (c.stock === null) return { unknown: true, requested };
  return wouldExceed(c.stock, requested) ? { total: c.stock.total, requested, cap: c.stock.cap } : null;
}
