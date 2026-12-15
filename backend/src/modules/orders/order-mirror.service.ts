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
import { cancelInfoOf, PLACEMENT_CANCEL_REASONS, vaultStatusLabelOf, withdrawalStatusLabelOf } from './order-mirror-labels';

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

/** `vaultPieces[].withdrawal` (BWA-81): el retiro de bóveda de UNA pieza, con textos de cliente. Panel y cliente reciben el mismo objeto. */
/** `physical.state` de una pieza del pedido: con un retiro vivo (`withdrawal` no cancelado) manda «en retiro»; si no, la traducción de su clase interna. */
export function physicalStateOf(state: string, withdrawal: { status: string } | undefined): string {
  return withdrawal && withdrawal.status !== 'cancelado' ? 'in_withdrawal' : (PIECE_PHYSICAL[state] ?? 'preparing');
}

export interface PieceWithdrawal {
  id: string;
  status: string;
  statusLabel: string;
  cancelReason?: string;
  cancelLabel?: string;
}

/** Retiros que ya sacaron la pieza del cajón a la espera de salir (`liveWithdrawalsOf`): la pieza se ve «en retiro». */
const LIVE_WITHDRAWAL = new Set(['solicitado', 'picking', 'guia']);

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
    cancelReason?: string;
    cancelLabel?: string;
  }[];
  vaultStatus?: { status: string; label: string; cancelReason?: string };
  vaultPieces?: { inventoryItemId: string; cardName: string; physical: { state: string }; withdrawal?: PieceWithdrawal }[];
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

  /**
   * Filas de ENVÍO DIRECTO del pedido en vocabulario de cliente (el panel las usa también para sumar `missingCount`, `trackingUrl`, `cancelReason`).
   * ⛔ BWA-81: un retiro de bóveda no tiene `orderId` (puede mezclar piezas de varios pedidos) ⇒ no está aquí; va por pieza en `withdrawalsOfPieces`.
   */
  async shipmentsOf(orderId: string): Promise<CustomerOrderMirror['shipments']> {
    const rows = await this.prisma.shipmentRequest.findMany({
      where: { orderId },
      orderBy: { requestedAt: 'asc' },
      select: { id: true, status: true, requestedAt: true, carrier: true, trackingNumber: true, labelSource: true, trackingUrl: true, cancelReason: true, items: { select: { prepStatus: true } } },
    });
    return rows.map((s) => {
      const url = providerTrackingUrlOf(s);
      return {
        id: s.id,
        status: s.status,
        kind: 'ship',
        requestedAt: s.requestedAt.toISOString(),
        carrier: s.carrier,
        trackingNumber: s.trackingNumber,
        ...(url ? { trackingUrl: url } : {}),
        missingCount: s.items.filter((i) => i.prepStatus === 'missing').length,
        ...(s.status === 'cancelado' ? cancelInfoOf(s.cancelReason) : {}),
      };
    });
  }

  /**
   * `inventoryItemId → withdrawal` (BWA-81): el retiro de cada pieza que está en retiro (`in_packed_withdrawal`) —el vivo más reciente— o cuyo
   * retiro MÁS RECIENTE se canceló (con su `cancelLabel`). Una consulta para N piezas. ⛔ Sin `userId`, `preparedAt`, `labelSource` ni operador.
   * `ownerUserId` = dueño del pedido (ESP-S3). `pieces[].state` es la clase interna de `OrderRefundService.vaultPieces`; el panel y el cliente llaman a ESTA misma función.
   */
  async withdrawalsOfPieces(pieces: readonly { inventoryItemId: string; state: string }[], ownerUserId: string | null): Promise<Map<string, PieceWithdrawal>> {
    const out = new Map<string, PieceWithdrawal>();
    // ⛔ ESP-S3: solo retiros DEL DUEÑO DEL PEDIDO (una pieza revendida no hereda el retiro —ni su id ni su `cancelLabel`— de otra persona).
    if (pieces.length === 0 || !ownerUserId) return out;
    const rows = await this.prisma.shipmentItem.findMany({
      where: { inventoryItemId: { in: pieces.map((p) => p.inventoryItemId) }, shipmentRequest: { orderId: null, userId: ownerUserId } },
      select: { inventoryItemId: true, shipmentRequest: { select: { id: true, status: true, cancelReason: true, requestedAt: true } } },
    });
    const byPiece = new Map<string, typeof rows>();
    for (const r of rows) byPiece.set(r.inventoryItemId, [...(byPiece.get(r.inventoryItemId) ?? []), r]);
    for (const p of pieces) {
      const mine = (byPiece.get(p.inventoryItemId) ?? []).map((r) => r.shipmentRequest).sort((a, b) => b.requestedAt.getTime() - a.requestedAt.getTime() || (a.id < b.id ? 1 : -1));
      // Pieza en el cajón (o ya empacada) con un retiro VIVO ⇒ «en retiro»; si no, solo el retiro más reciente cuando se canceló.
      const live = mine.find((s) => LIVE_WITHDRAWAL.has(s.status));
      const chosen = live && (p.state === 'in_custody' || p.state === 'in_packed_withdrawal') ? live : mine[0]?.status === 'cancelado' ? mine[0] : undefined;
      if (!chosen) continue;
      out.set(p.inventoryItemId, {
        id: chosen.id,
        status: chosen.status,
        statusLabel: withdrawalStatusLabelOf(chosen.status),
        ...(chosen.status === 'cancelado' ? cancelInfoOf(chosen.cancelReason) : {}),
      });
    }
    return out;
  }

  async forOrder(orderId: string): Promise<CustomerOrderMirror> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        fulfillmentMode: true,
        userId: true,
        vaultPlacement: { select: { status: true, cancelReason: true } },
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
    const withdrawals = pieces ? await this.withdrawalsOfPieces(pieces, order.userId) : new Map<string, PieceWithdrawal>();
    return {
      lineStatus,
      replacedCard,
      shipments: await this.shipmentsOf(orderId),
      ...(order.vaultPlacement ? { vaultStatus: { status: order.vaultPlacement.status, label: vaultStatusLabelOf(order.vaultPlacement.status, order.vaultPlacement.cancelReason), ...(order.vaultPlacement.status === 'cancelled' && order.vaultPlacement.cancelReason && PLACEMENT_CANCEL_REASONS.has(order.vaultPlacement.cancelReason) ? { cancelReason: order.vaultPlacement.cancelReason } : {}) } } : {}),
      ...(pieces
        ? {
            vaultPieces: pieces.map((p) => ({
              inventoryItemId: p.inventoryItemId,
              cardName: p.cardName,
              physical: { state: physicalStateOf(p.state, withdrawals.get(p.inventoryItemId)) },
              ...(withdrawals.has(p.inventoryItemId) ? { withdrawal: withdrawals.get(p.inventoryItemId) } : {}),
            })),
          }
        : {}),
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
