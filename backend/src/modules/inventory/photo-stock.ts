import { Prisma, PrismaClient } from '@prisma/client';

/**
 * photo-stock.ts — §FOTO-STOCK (docs/API_CONTRACT_FOTO_STOCK.md): existencias de la tienda por carta y versión, y el tope por carta.
 * Es un CONTEO, no dinero. La lista de estados vive aquí, en UNA constante.
 */
export const STOCK_COUNT_STATUSES = ['in_stock', 'listed', 'reserved', 'picking', 'in_custody'] as const;

/** Ajuste `photo_max_copies_per_card` (ConfigSetting): entero 1..1000, default 10. */
export const PHOTO_MAX_COPIES_KEY = 'photo_max_copies_per_card';
export const PHOTO_MAX_COPIES_DEFAULT = 10;
export const PHOTO_MAX_COPIES_MIN = 1;
export const PHOTO_MAX_COPIES_MAX = 1000;

/** Namespace del candado consultivo por carta (altas por foto de la misma carta se serializan). */
export const PHOTO_STOCK_LOCK_NAMESPACE = 0x57535450; // 'WSTP'

type Db = PrismaClient | Prisma.TransactionClient;

export interface StockGroup {
  cardId: string;
  cardProductId: number | null;
  language: 'en' | 'es';
  finish: string;
  count: number;
}

/** Un valor corrupto o fuera de rango en BD no se usa: vale el default. */
export function sanitizeCap(v: unknown): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= PHOTO_MAX_COPIES_MIN && v <= PHOTO_MAX_COPIES_MAX ? v : PHOTO_MAX_COPIES_DEFAULT;
}

export async function readPhotoCap(db: Db): Promise<number> {
  const row = await db.configSetting.findUnique({ where: { key: PHOTO_MAX_COPIES_KEY } });
  return sanitizeCap(row?.valueJson);
}

/** UNA consulta agrupada para todas las cartas pedidas (sin N+1). Solo `ownerType=platform` y `STOCK_COUNT_STATUSES`. */
export async function countStockGroups(db: Db, cardIds: string[]): Promise<StockGroup[]> {
  if (cardIds.length === 0) return [];
  const rows = await db.inventoryItem.groupBy({
    by: ['cardId', 'cardProductId', 'language', 'finish'],
    where: { ownerType: 'platform', status: { in: [...STOCK_COUNT_STATUSES] }, cardId: { in: cardIds } },
    _count: { _all: true },
  });
  return rows.map((r) => ({ cardId: r.cardId, cardProductId: r.cardProductId ?? null, language: r.language as 'en' | 'es', finish: r.finish as string, count: r._count._all }));
}

export function totalOf(groups: StockGroup[], cardId: string): number {
  return groups.filter((g) => g.cardId === cardId).reduce((a, g) => a + g.count, 0);
}
