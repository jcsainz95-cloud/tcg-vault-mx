/**
 * 💰 §RETIRO-PAGO §7 (docs/API_CONTRACT_RETIRO_PAGO.md) — ¿las cartas de un retiro sin pagar siguen siendo retirables? «Retirable» =
 * la regla del alta (`classifyItems`: del cliente, liquidada, en custodia, origen sin reembolsar), sobre la pieza VIGENTE de cada línea
 * (cadena de reposiciones). Solo lecturas; lo usan `POST …/payment`, el barrido y la red del `succeeded`.
 */
import { Prisma } from '@prisma/client';
import { REPLACEMENT_CHAIN_MAX_DEPTH, originsBeingRefunded } from '../payments/refunds/origin';

export interface WithdrawalCardsVerdict {
  /** Alguna carta no pasaría hoy el alta de un retiro. */
  blocked: boolean;
  /** Alguna ya NO es del cliente o su compra de origen se deshizo (⛔ una perdida/dañada que sigue siendo suya no cuenta). */
  purchaseUndone: boolean;
}

type Db = Pick<Prisma.TransactionClient, 'shipmentItem' | 'inventoryItem' | 'replacementCase' | 'orderItem' | 'paymentRefund'>;

export async function withdrawalCardsVerdict(db: Db, shipmentId: string, userId: string): Promise<WithdrawalCardsVerdict> {
  const lines = await db.shipmentItem.findMany({ where: { shipmentRequestId: shipmentId }, select: { inventoryItemId: true } });
  if (lines.length === 0) return { blocked: false, purchaseUndone: false };
  let ids = lines.map((l) => l.inventoryItemId);
  for (let depth = 0; depth < REPLACEMENT_CHAIN_MAX_DEPTH; depth++) {
    const cases = await db.replacementCase.findMany({
      where: { status: 'replaced', customerUserId: userId, originalInventoryItemId: { in: ids } },
      select: { originalInventoryItemId: true, replacementInventoryItemId: true },
    });
    if (cases.length === 0) break;
    const next = new Map(cases.map((c) => [c.originalInventoryItemId, c.replacementInventoryItemId as string]));
    ids = ids.map((id) => next.get(id) ?? id);
  }
  const [items, refunding] = await Promise.all([
    db.inventoryItem.findMany({ where: { id: { in: ids } }, select: { id: true, ownerUserId: true, ownershipStatus: true, status: true } }),
    originsBeingRefunded(db, userId, ids),
  ]);
  const byId = new Map(items.map((i) => [i.id, i]));
  let blocked = false;
  let purchaseUndone = false;
  for (const id of ids) {
    const item = byId.get(id);
    const undone = !item || item.ownerUserId !== userId || refunding.has(id);
    purchaseUndone ||= undone;
    blocked ||= undone || item?.ownershipStatus !== 'settled' || item.status !== 'in_custody';
  }
  return { blocked, purchaseUndone };
}
