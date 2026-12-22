/**
 * §FOLIO-FICHA (API_CONTRACT_FOLIO_FICHA §1) — bloques `origin` e `history` de «Buscar por folio». SOLO lectura, sin estado.
 * ⛔ Lista blanca campo por campo: nunca ids, datos de clientes o vendedores, notas, precios, costos ni `AuditLog`.
 * Las consultas son un número FIJO: no dependen de cuántos movimientos tenga la pieza.
 */
import { Role } from '@prisma/client';
import type { PrismaService } from '../../../prisma/prisma.service';
import { actorOf, byOrder, byShipment, originKind, purchaseIndex, purchaseOf, readPieceRecords } from './inventory-log.facts';
import type { LogMovement, LogOrderLine } from './inventory-log.types';

export const PIECE_HISTORY_MAX_MOVEMENTS = 50;
/** Topes de la RESPUESTA (los totales se cuentan antes del corte); el CSV sigue completo. */
export const PIECE_HISTORY_MAX_ORDERS = 50;
export const PIECE_HISTORY_MAX_SHIPMENTS = 50;

/** `date` del pedido: la de PAGO; sin pago, la de creación. */
const orderDate = (l: LogOrderLine) => l.order.settledAt ?? l.order.createdAt;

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
  const purchase = purchaseOf(item, purchaseIndex(records));
  const orders = [...records.orderLines].sort((a, b) => orderDate(b).getTime() - orderDate(a).getTime() || byOrder(b, a));
  // Un envío sale una vez aunque cite la pieza en varias líneas; recientes primero.
  const shipments = [...new Map([...records.shipmentLines].sort((a, b) => byShipment(b, a)).map((l) => [l.shipmentRequest.folio, l.shipmentRequest.status]))];

  return {
    origin: {
      how: originKind(item, first?.reason),
      createdAt: item.createdAt,
      ...(seesActors && first ? { createdBy: actorOf(first.actorUserId, users) } : {}),
      purchase: purchase && { type: purchase.type, ref: purchase.ref, status: purchase.status },
    },
    history: {
      total,
      ordersTotal: orders.length,
      shipmentsTotal: shipments.length,
      movements: recent.map((m) => ({
        at: m.createdAt,
        reason: m.reason,
        fromStatus: m.fromStatus,
        toStatus: m.toStatus,
        fromLocation: labelOf(m.fromLocationId),
        toLocation: labelOf(m.toLocationId),
        ...(seesActors ? { by: actorOf(m.actorUserId, users) } : {}),
      })),
      orders: orders.slice(0, PIECE_HISTORY_MAX_ORDERS).map((l) => ({
        orderNumber: l.order.orderNumber,
        status: l.order.status,
        // ⛔ Nunca `failureDetail`; el motivo, solo de un pedido no pagado.
        failureReason: l.order.status === 'failed' ? (l.order.failureReason ?? null) : null,
        date: orderDate(l),
        paid: l.order.settledAt !== null,
        replaced: l.replacedInventoryItemId === item.id,
      })),
      shipments: shipments.slice(0, PIECE_HISTORY_MAX_SHIPMENTS).map(([folio, status]) => ({ folio, status })),
    },
  };
}
