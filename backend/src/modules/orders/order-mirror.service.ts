/**
 * order-mirror.service.ts — §BOVEDA-WA-ACC_4 §4.2 (ESPEJO): lo que el panel muestra de un pedido y el cliente también ve, con
 * vocabulario de cliente: `lineStatus`, `replacedCard`, `shipments[]`, `vaultStatus`, `vaultPieces[]`, `refunds[]`/`manualRefunds`.
 * Lectura pura, de las MISMAS tablas y funciones que `GET /admin/orders/:id` (`lineFulfillmentState`, `findUnassignedLines`,
 * `OrderRefundService.vaultPieces`, `PaymentRefund`, `ManualRefund`); el servicio solo cambia la proyección. ⛔ Sin actor, notas,
 * ids de Stripe, llaves de idempotencia, CLABE, folio, ubicación ni costos: cada fila sale campo por campo.
 *
 * Decisión (anotada en docs/STATUS.md): las clases internas de `vaultPieces` (`VaultPieceState`) se traducen a `physical.state`:
 * in_custody→in_drawer · in_packed_withdrawal→in_withdrawal · already_withdrawn→withdrawn · open_case→to_replace ·
 * returned|not_customer→returned · ambiguous|other_purchase→preparing (anomalía interna: el cliente la ve «en preparación»).
 */
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { findUnassignedLines, lineFulfillmentState } from '../payments/vault-orphans';
import { providerTrackingUrlOf } from '../shipments/customer-timeline';
import { preparationCardOf } from '../shipments/preparation-view';
import { finishLabelOf } from '../../common/card-version';
import { OrderRefundService } from './order-refund.service';

export type CustomerLineStatus = 'ready' | 'replaced' | 'preparing';

const LINE_STATUS: Record<ReturnType<typeof lineFulfillmentState>, CustomerLineStatus> = {
  assigned: 'ready',
  replaced: 'replaced',
  needs_attention: 'preparing',
  unassigned: 'preparing',
};

const PIECE_PHYSICAL: Record<string, 'in_drawer' | 'in_withdrawal' | 'withdrawn' | 'to_replace' | 'returned' | 'preparing'> = {
  in_custody: 'in_drawer',
  in_packed_withdrawal: 'in_withdrawal',
  already_withdrawn: 'withdrawn',
  open_case: 'to_replace',
  returned: 'returned',
  not_customer: 'returned',
  ambiguous: 'preparing',
  other_purchase: 'preparing',
};

export interface CustomerOrderMirror {
  lineStatus: Map<string, CustomerLineStatus>;
  replacedCard: Map<string, { card: ReturnType<typeof preparationCardOf>; finishLabel: ReturnType<typeof finishLabelOf> }>;
  shipments: {
    id: string;
    status: string;
    kind: string;
    requestedAt: string;
    carrier: string | null;
    trackingNumber: string | null;
    trackingUrl?: string;
    missingCount: number;
    cancelReason?: string | null;
  }[];
  vaultStatus?: { status: string };
  vaultPieces?: { inventoryItemId: string; cardName: string; physical: { state: string } }[];
  refunds: { amountCents: number; state: 'pending' | 'succeeded' | 'failed'; kind: string; createdAt: string }[];
  manualRefunds: { amountCents: number; state: 'pending' | 'paid' | 'cancelled' }[];
  manualRefundedCents: number;
}

@Injectable()
export class OrderMirrorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly refunds: OrderRefundService,
  ) {}

  /** Filas de envío/retiro del pedido en vocabulario de cliente (el panel las usa también para sumar `missingCount`, `trackingUrl`, `cancelReason`). */
  async shipmentsOf(orderId: string): Promise<CustomerOrderMirror['shipments']> {
    const rows = await this.prisma.shipmentRequest.findMany({
      where: { orderId },
      orderBy: { requestedAt: 'asc' },
      select: { id: true, status: true, userId: true, requestedAt: true, carrier: true, trackingNumber: true, labelSource: true, trackingUrl: true, cancelReason: true, items: { select: { prepStatus: true } } },
    });
    return rows.map((s) => {
      const url = providerTrackingUrlOf(s);
      return {
        id: s.id,
        status: s.status,
        kind: s.userId ? 'vault_withdrawal' : 'guest_direct_ship',
        requestedAt: s.requestedAt.toISOString(),
        carrier: s.carrier,
        trackingNumber: s.trackingNumber,
        ...(url ? { trackingUrl: url } : {}),
        missingCount: s.items.filter((i) => i.prepStatus === 'missing').length,
        ...(s.cancelReason ? { cancelReason: s.cancelReason } : {}),
      };
    });
  }

  async forOrder(orderId: string): Promise<CustomerOrderMirror> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        fulfillmentMode: true,
        vaultPlacement: { select: { status: true } },
        items: { select: { inventoryItemId: true, replacedInventoryItemId: true, fulfillmentFailedAt: true } },
        refunds: { orderBy: { createdAt: 'asc' }, select: { amountCents: true, status: true, kind: true, createdAt: true } },
      },
    });
    if (!order) throw new Error(`order ${orderId} not found`);
    const unassigned = new Set((await findUnassignedLines(this.prisma, { orderIds: [orderId] })).map((l) => l.inventoryItemId));
    const lineStatus = new Map<string, CustomerLineStatus>();
    for (const it of order.items) {
      lineStatus.set(it.inventoryItemId, LINE_STATUS[lineFulfillmentState({ fulfillmentFailedAt: it.fulfillmentFailedAt, replacedInventoryItemId: it.replacedInventoryItemId, unassigned: unassigned.has(it.inventoryItemId) })]);
    }
    // `replacedInventoryItemId` es la pieza ORIGINAL; la carta NUEVA es la actual de la línea (`inventoryItemId`), la que el cliente recibe.
    const replacedLines = order.items.filter((i) => i.replacedInventoryItemId);
    const newRows = replacedLines.length
      ? await this.prisma.inventoryItem.findMany({ where: { id: { in: replacedLines.map((i) => i.inventoryItemId) } }, include: { card: { include: { set: true } }, location: true, sealedProduct: true } })
      : [];
    const byId = new Map(newRows.map((r) => [r.id, r]));
    const replacedCard: CustomerOrderMirror['replacedCard'] = new Map();
    for (const it of replacedLines) {
      const n = byId.get(it.inventoryItemId);
      // ⛔ `preparationCardOf` no lleva folio ni ubicación (solo identidad visible de la carta).
      if (n) replacedCard.set(it.inventoryItemId, { card: preparationCardOf(n as never), finishLabel: finishLabelOf(n.finish, null) });
    }
    const manual = await this.prisma.manualRefund.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' }, select: { amountCents: true, status: true } });
    const pieces = order.fulfillmentMode === 'vault' ? await this.refunds.vaultPieces(orderId) : undefined;
    return {
      lineStatus,
      replacedCard,
      shipments: await this.shipmentsOf(orderId),
      ...(order.vaultPlacement ? { vaultStatus: { status: order.vaultPlacement.status } } : {}),
      ...(pieces ? { vaultPieces: pieces.map((p) => ({ inventoryItemId: p.inventoryItemId, cardName: p.cardName, physical: { state: PIECE_PHYSICAL[p.state] ?? 'preparing' } })) } : {}),
      refunds: order.refunds.map((r) => ({
        amountCents: r.amountCents,
        state: r.status === 'succeeded' ? 'succeeded' : r.status === 'failed' ? 'failed' : 'pending',
        kind: r.kind,
        createdAt: r.createdAt.toISOString(),
      })),
      manualRefunds: manual.map((m) => ({ amountCents: m.amountCents, state: m.status })),
      manualRefundedCents: manual.filter((m) => m.status === 'paid').reduce((a, m) => a + m.amountCents, 0),
    };
  }
}

/** Mezcla el espejo en el detalle del cliente (los `items` por `inventoryItemId`); la lista blanca decide después qué sale. */
export function withMirror<T extends { items: { inventoryItemId: string }[] }>(detail: T, m: CustomerOrderMirror): Record<string, unknown> {
  return {
    ...detail,
    items: detail.items.map((i) => ({ ...i, lineStatus: m.lineStatus.get(i.inventoryItemId), ...(m.replacedCard.has(i.inventoryItemId) ? { replacedCard: m.replacedCard.get(i.inventoryItemId) } : {}) })),
    shipments: m.shipments,
    ...(m.vaultStatus ? { vaultStatus: m.vaultStatus } : {}),
    ...(m.vaultPieces ? { vaultPieces: m.vaultPieces } : {}),
    refunds: m.refunds,
    manualRefunds: m.manualRefunds,
    manualRefundedCents: m.manualRefundedCents,
  };
}
