import { Prisma, PrismaClient } from '@prisma/client';
import { PHOTO_STOCK_LOCK_NAMESPACE, countStockGroups, readPhotoCap, totalOf } from '../inventory/photo-stock';

/**
 * §FOTO-STOCK §7 — tope por carta en la compra pública. Es un CONTEO (no dinero) que solo puede impedir enviar una solicitud.
 * Cuenta por `cardId` (todas sus versiones): existencias de la tienda (misma constante y consulta que el alta/cotizador)
 * + copias comprometidas en solicitudes del cliente aún vivas (una `SellRequestItem` = una copia).
 */
type Db = PrismaClient | Prisma.TransactionClient;

/** Solicitudes que ya no ocupan cupo (§7.1). */
export const CAP_FREE_REQUEST_STATUSES = ['rechazada', 'abandonada', 'expirada'] as const;
/** Líneas que ya no ocupan cupo: rechazada, o ya en inventario (pasa a las existencias, sin contarse dos veces). */
export const CAP_FREE_ITEM_STATUSES = ['rechazada', 'convertida_inventario'] as const;

/** Copias comprometidas por carta (§7.1 b). `offerDecision` null cuenta; `skip` no. */
export async function countCommittedByCard(db: Db, cardIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (cardIds.length === 0) return out;
  const rows = await db.sellRequestItem.groupBy({
    by: ['cardId'],
    where: {
      cardId: { in: cardIds },
      sellRequest: { status: { notIn: [...CAP_FREE_REQUEST_STATUSES] } },
      itemStatus: { notIn: [...CAP_FREE_ITEM_STATUSES] },
      OR: [{ offerDecision: null }, { offerDecision: { not: 'skip' } }],
    },
    _count: { _all: true },
  });
  for (const r of rows) out.set(r.cardId, r._count._all);
  return out;
}

/** Cupo restante por carta: `max(0, cap − existencias − comprometidas)`. Lanza si el conteo falla (el llamador decide). */
export async function cardCapRoom(db: Db, cardIds: string[]): Promise<Map<string, number>> {
  const ids = [...new Set(cardIds)];
  const cap = await readPhotoCap(db);
  const groups = await countStockGroups(db, ids);
  const committed = await countCommittedByCard(db, ids);
  const room = new Map<string, number>();
  for (const id of ids) room.set(id, Math.max(0, cap - totalOf(groups, id) - (committed.get(id) ?? 0)));
  return room;
}

/** `pg_advisory_xact_lock` por carta en orden ascendente (sin interbloqueo entre solicitudes cruzadas). */
export async function lockCards(tx: Prisma.TransactionClient, cardIds: string[]): Promise<void> {
  for (const id of [...new Set(cardIds)].sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PHOTO_STOCK_LOCK_NAMESPACE}::int, hashtext(${id}))`;
  }
}
