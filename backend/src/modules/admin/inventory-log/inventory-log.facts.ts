/**
 * Hechos de una pieza, COMPARTIDOS por el CSV (§BITACORA) y la ficha de «Buscar por folio» (§FOLIO-FICHA §2). Sin estado:
 * el origen (`originKind`), la compra, el actor, el orden y la lectura EN BLOQUE por ids de pieza. Cada salida traduce aparte.
 */
import type { MovementReason, Role } from '@prisma/client';
import type { PrismaService } from '../../../prisma/prisma.service';
import { ROLE_LABEL } from './inventory-log.labels';
import type { InventoryLogData, LogItem, LogMovement, LogOrderLine } from './inventory-log.types';

export type OriginKind = 'buylist' | 'supplier' | 'found' | 'paid_order_no_piece' | 'photo' | 'manual' | 'unknown';
type OriginItem = Pick<LogItem, 'sourceSellRequestItemId' | 'supplyPurchaseId' | 'source'>;

/** «Cómo se dio de alta» (API_CONTRACT_BITACORA §3): la primera regla que aplique. */
export function originKind(item: OriginItem, firstReason: MovementReason | undefined): OriginKind {
  if (item.sourceSellRequestItemId) return 'buylist';
  if (item.supplyPurchaseId) return 'supplier';
  if (firstReason === 'adjustment') return 'found';
  if (firstReason === 'settle') return 'paid_order_no_piece';
  if (item.source === 'photo') return 'photo';
  if (firstReason === 'alta') return 'manual';
  return 'unknown';
}

export type PieceRecords = Pick<InventoryLogData, 'locations' | 'sellLines' | 'purchases' | 'orderLines' | 'shipmentLines' | 'users'>;

export type PurchaseRef =
  | { type: 'buylist'; ref: string; status: PieceRecords['sellLines'][number]['sellRequest']['status'] }
  | { type: 'supplier'; ref: string; status: PieceRecords['purchases'][number]['status'] }
  | { type: 'buylist' | 'supplier'; ref: null; status: null };

/** Los registros de compra por id: se arma UNA vez para muchas piezas (buscar en la lista por cada una es cuadrático). */
export function purchaseIndex({ sellLines, purchases }: Pick<PieceRecords, 'sellLines' | 'purchases'>) {
  return { sellLines: new Map(sellLines.map((l) => [l.id, l])), purchases: new Map(purchases.map((p) => [p.id, p])) };
}

/** La compra de la que viene la pieza; `ref: null` si su registro no consta; `null` si no viene de una compra. */
export function purchaseOf(
  item: Pick<LogItem, 'sourceSellRequestItemId' | 'supplyPurchaseId'>,
  index: ReturnType<typeof purchaseIndex>,
): PurchaseRef | null {
  if (item.sourceSellRequestItemId) {
    const line = index.sellLines.get(item.sourceSellRequestItemId);
    return line ? { type: 'buylist', ref: line.sellRequestId, status: line.sellRequest.status } : { type: 'buylist', ref: null, status: null };
  }
  if (item.supplyPurchaseId) {
    const p = index.purchases.get(item.supplyPurchaseId);
    return p ? { type: 'supplier', ref: p.id, status: p.status } : { type: 'supplier', ref: null, status: null };
  }
  return null;
}

export interface Actor {
  role: Role | 'system' | 'unknown';
  /** SOLO del personal (`ROLE_LABEL.showName`): de clientes y vendedores, nunca. */
  name: string | null;
}

export function actorOf(id: string | null, users: Map<string, PieceRecords['users'][number]>): Actor {
  if (id === null) return { role: 'system', name: null };
  const u = users.get(id);
  if (!u) return { role: 'unknown', name: null };
  return { role: u.role, name: ROLE_LABEL[u.role].showName ? u.name : null };
}

export const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export const byOrder = (a: LogOrderLine, b: LogOrderLine) =>
  a.order.createdAt.getTime() - b.order.createdAt.getTime() || compareText(a.order.orderNumber ?? '', b.order.orderNumber ?? '');
export const byShipment = (a: PieceRecords['shipmentLines'][number], b: PieceRecords['shipmentLines'][number]) =>
  a.shipmentRequest.requestedAt.getTime() - b.shipmentRequest.requestedAt.getTime() || compareText(a.shipmentRequest.folio, b.shipmentRequest.folio);

const present = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))];

/** Lo que cuelga de las piezas `ids`, en un número FIJO de consultas; cajones y actores, los que citan `movements`. */
export async function readPieceRecords(
  prisma: PrismaService,
  { ids, items, movements }: { ids: string[]; items: OriginItem[]; movements: LogMovement[] },
): Promise<PieceRecords> {
  const sellLineIds = present(items.map((i) => i.sourceSellRequestItemId));
  const purchaseIds = present(items.map((i) => i.supplyPurchaseId));
  const actorIds = present(movements.map((m) => m.actorUserId));
  const locationIds = present(movements.flatMap((m) => [m.fromLocationId, m.toLocationId]));
  const lineSelect = {
    inventoryItemId: true,
    replacedInventoryItemId: true,
    unitPriceCents: true,
    order: { select: { orderNumber: true, status: true, failureReason: true, createdAt: true, settledAt: true, priceConvention: true } },
  } as const;

  const [locations, sellLines, purchases, ownLines, replacedLines, shipmentLines, users] = await Promise.all([
    prisma.vaultLocation.findMany({ where: { id: { in: locationIds } }, select: { id: true, label: true } }),
    prisma.sellRequestItem.findMany({ where: { id: { in: sellLineIds } }, select: { id: true, sellRequestId: true, sellRequest: { select: { status: true } } } }),
    prisma.supplyPurchase.findMany({ where: { id: { in: purchaseIds } }, select: { id: true, status: true } }),
    prisma.orderItem.findMany({ where: { inventoryItemId: { in: ids } }, select: lineSelect }),
    prisma.orderItem.findMany({ where: { replacedInventoryItemId: { in: ids } }, select: lineSelect }),
    prisma.shipmentItem.findMany({
      where: { inventoryItemId: { in: ids } },
      select: { inventoryItemId: true, shipmentRequest: { select: { folio: true, status: true, requestedAt: true } } },
    }),
    prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, role: true } }),
  ]);

  // Una línea cuya copia y cuya pieza original están las dos en `ids` viene en las DOS consultas: entra una sola vez.
  const asked = new Set(ids);
  const orderLines = [...ownLines, ...replacedLines.filter((r) => !asked.has(r.inventoryItemId))];
  return { locations, sellLines, purchases, orderLines, shipmentLines, users };
}
