/**
 * §FOLIO-FICHA (API_CONTRACT_FOLIO_FICHA §1) — bloques `origin` e `history` de «Buscar por folio». SOLO lectura, sin estado.
 * ⛔ Lista blanca campo por campo: nunca ids, datos de clientes o vendedores, notas, precios, costos ni `AuditLog`.
 * Las consultas son un número FIJO: no dependen de cuántos movimientos tenga la pieza.
 */
import { Role } from '@prisma/client';
import type { PrismaService } from '../../../prisma/prisma.service';
import { actorOf, byOrder, byShipment, originKind, purchaseOf, readPieceRecords } from './inventory-log.facts';
import type { LogMovement } from './inventory-log.types';

export const PIECE_HISTORY_MAX_MOVEMENTS = 50;

const SELECT = { itemId: true, createdAt: true, reason: true, fromStatus: true, toStatus: true, fromLocationId: true, toLocationId: true, actorUserId: true } as const;

export interface PieceHistoryItem {
  id: string;
  createdAt: Date;
  source: string | null;
  sourceSellRequestItemId: string | null;
  supplyPurchaseId: string | null;
}

export async function readPieceHistory(prisma: PrismaService, item: PieceHistoryItem, role: Role) {
  const where = { itemId: item.id };
  const [total, recent, first] = await Promise.all([
    prisma.inventoryMovement.count({ where }),
    prisma.inventoryMovement.findMany({ where, select: SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: PIECE_HISTORY_MAX_MOVEMENTS }),
    // El alta y su autor salen del PRIMER movimiento, aunque quede fuera de los recientes.
    prisma.inventoryMovement.findFirst({ where, select: SELECT, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
  ]);
  const cited: LogMovement[] = first ? [first, ...recent] : recent;
  const records = await readPieceRecords(prisma, { ids: [item.id], items: [item], movements: cited });

  const users = new Map(records.users.map((u) => [u.id, u]));
  const locations = new Map(records.locations.map((l) => [l.id, l.label]));
  /** Etiqueta del cajón o `null`; ⛔ nunca el id. */
  const labelOf = (id: string | null) => (id === null ? null : (locations.get(id) ?? null));
  const seesActors = role === Role.super_admin;
  const purchase = purchaseOf(item, records);

  return {
    origin: {
      how: originKind(item, first?.reason),
      createdAt: item.createdAt,
      ...(seesActors && first ? { createdBy: actorOf(first.actorUserId, users) } : {}),
      purchase: purchase && { type: purchase.type, ref: purchase.ref, status: purchase.status },
    },
    history: {
      total,
      movements: recent.map((m) => ({
        at: m.createdAt,
        reason: m.reason,
        fromStatus: m.fromStatus,
        toStatus: m.toStatus,
        fromLocation: labelOf(m.fromLocationId),
        toLocation: labelOf(m.toLocationId),
        ...(seesActors ? { by: actorOf(m.actorUserId, users) } : {}),
      })),
      orders: [...records.orderLines].sort(byOrder).map((l) => ({
        orderNumber: l.order.orderNumber,
        status: l.order.status,
        date: l.order.settledAt ?? l.order.createdAt,
        paid: l.order.settledAt !== null,
        replaced: l.replacedInventoryItemId === item.id,
      })),
      // Un envío sale una vez aunque cite la pieza en varias líneas.
      shipments: [...new Map([...records.shipmentLines].sort(byShipment).map((l) => [l.shipmentRequest.folio, l.shipmentRequest.status]))].map(
        ([folio, status]) => ({ folio, status }),
      ),
    },
  };
}
