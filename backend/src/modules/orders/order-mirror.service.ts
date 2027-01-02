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
import { accessoryMissingOf } from './order-customer-mirror';
import { OrderRefundService } from './order-refund.service';
import { customerShipmentStatusOf, orderRemainingPendingOf } from './order-public-status';
import { cancelInfoOf, PLACEMENT_CANCEL_REASONS, vaultStatusLabelOf, withdrawalStatusLabelOf } from './order-mirror-labels';

/**
 * `ready` · `preparing` · `refunded` (solo reembolso `succeeded`). ⛔ EXCEPCIÓN `_4` §4.1 (dueño 2026-12-15): el cliente NO ve `replaced` ni estado
 * de faltante; una línea reemplazada o con faltante en curso es `ready`.
 */
export type CustomerLineStatus = 'ready' | 'preparing' | 'refunded';

const LINE_STATUS: Record<ReturnType<typeof lineFulfillmentState>, CustomerLineStatus> = {
  assigned: 'ready',
  replaced: 'ready', // EXCEPCIÓN `_4` §4.1: el reemplazo es invisible
  needs_attention: 'preparing',
  unassigned: 'preparing',
};

/** Reembolsos que nacen de un faltante de preparación/retiro: la palabra no llega al cliente. */
const MISSING_KINDS = new Set<string>(['item_missing', 'case_refund', 'order_remaining', 'shipment_fee']);

const PIECE_PHYSICAL: Record<string, 'in_drawer' | 'in_withdrawal' | 'withdrawn' | 'returned' | 'preparing'> = {
  in_custody: 'in_drawer',
  in_packed_withdrawal: 'in_withdrawal',
  already_withdrawn: 'withdrawn',
  open_case: 'in_drawer', // EXCEPCIÓN `_4` §4.1: «por reponer» (faltante en curso) se pliega a «en tu cajón»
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
  /** Solo líneas con reembolso `succeeded` (monto + fecha; ⛔ sin razón ni `kind`). */
  lineRefund: Map<string, { amountCents: number; refundedAt: string | null }>;
  /** `accessoryLine.id → centavos` SOLO con el faltante reembolsado y el dinero MOVIDO (`succeeded`). */
  accessoryRefund: Map<string, number>;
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
  refunds: { amountCents: number; creditCents: number; cardCents: number; state: 'pending' | 'succeeded' | 'failed'; kind: string; createdAt: string }[];
  manualRefunds: { amountCents: number; creditCents: number; transferCents: number; state: 'pending' | 'paid' | 'cancelled' }[];
  manualRefundedCents: number;
  /** Solo reembolsos `succeeded` (dinero movido); `submitted` revelaría un faltante en curso. */
  refundedCents: number;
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
  async shipmentsOf(orderId: string, clientView = false): Promise<CustomerOrderMirror['shipments']> {
    // `_4` §4.5a: el CLIENTE no ve «cancelado» mientras el `order_remaining` no sea `succeeded`; el panel (`clientView=false`) sí.
    const hideCancel = clientView && orderRemainingPendingOf(await this.prisma.paymentRefund.findMany({ where: { orderId, kind: { in: ['order_remaining', 'item_missing'] } }, select: { kind: true, status: true } }));
    const rows = await this.prisma.shipmentRequest.findMany({
      where: { orderId },
      orderBy: { requestedAt: 'asc' },
      select: { id: true, status: true, requestedAt: true, carrier: true, trackingNumber: true, labelSource: true, trackingUrl: true, cancelReason: true, items: { select: { prepStatus: true } } },
    });
    return rows.map((s) => {
      const url = providerTrackingUrlOf(s);
      const status = customerShipmentStatusOf(s.status, hideCancel, s.cancelReason);
      return {
        id: s.id,
        status,
        kind: 'ship',
        requestedAt: s.requestedAt.toISOString(),
        carrier: s.carrier,
        trackingNumber: s.trackingNumber,
        ...(url ? { trackingUrl: url } : {}),
        missingCount: s.items.filter((i) => i.prepStatus === 'missing').length,
        ...(status === 'cancelado' ? cancelInfoOf(s.cancelReason) : {}),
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
        items: { select: { inventoryItemId: true, replacedInventoryItemId: true, fulfillmentFailedAt: true, refund: { select: { status: true, amountCents: true, submittedAt: true, succeededAt: true } } } },
        refunds: { orderBy: { createdAt: 'asc' }, select: { amountCents: true, creditCents: true, status: true, kind: true, createdAt: true } },
      },
    });
    if (!order) throw new Error(`order ${orderId} not found`);
    const unassigned = new Set((await findUnassignedLines(this.prisma, { orderIds: [orderId] })).map((l) => l.inventoryItemId));
    const lineStatus = new Map<string, CustomerLineStatus>();
    const lineRefund: CustomerOrderMirror['lineRefund'] = new Map();
    for (const it of order.items) {
      if (it.refund?.status === 'succeeded') {
        lineStatus.set(it.inventoryItemId, 'refunded');
        lineRefund.set(it.inventoryItemId, { amountCents: it.refund.amountCents, refundedAt: (it.refund.succeededAt ?? it.refund.submittedAt)?.toISOString() ?? null });
        continue;
      }
      lineStatus.set(it.inventoryItemId, LINE_STATUS[lineFulfillmentState({ fulfillmentFailedAt: it.fulfillmentFailedAt, replacedInventoryItemId: it.replacedInventoryItemId, unassigned: unassigned.has(it.inventoryItemId) })]);
    }
    const accLines = await this.prisma.orderAccessoryLine.findMany({ where: { orderId }, select: { id: true } });
    const accessoryRefund = new Map<string, number>();
    for (const [id, v] of await accessoryMissingOf(this.prisma, accLines.map((l) => l.id), true)) {
      if (v.missingRefund?.state === 'refunded' && (v.missingRefund.refundCents ?? 0) > 0) accessoryRefund.set(id, v.missingRefund.refundCents as number);
    }
    const manual = await this.prisma.manualRefund.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' }, select: { amountCents: true, creditCents: true, status: true } });
    const pieces = order.fulfillmentMode === 'vault' ? await this.refunds.vaultPieces(orderId) : undefined;
    const withdrawals = pieces ? await this.withdrawalsOfPieces(pieces, order.userId) : new Map<string, PieceWithdrawal>();
    return {
      lineStatus,
      lineRefund,
      accessoryRefund,
      shipments: await this.shipmentsOf(orderId, true),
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
      // EXCEPCIÓN `_4` §4.1: un reembolso de FALTANTE aún sin dinero movido (`requested|submitted|failed`) no se ve; ya `succeeded`, sin su `kind` crudo.
      refunds: order.refunds
        .filter((r) => !MISSING_KINDS.has(r.kind) || r.status === 'succeeded')
        .map((r) => ({
          amountCents: r.amountCents,
          creditCents: r.creditCents ?? 0,
          cardCents: r.amountCents - (r.creditCents ?? 0),
          state: r.status === 'succeeded' ? 'succeeded' : r.status === 'failed' ? 'failed' : 'pending',
          kind: MISSING_KINDS.has(r.kind) ? 'refund' : r.kind,
          createdAt: r.createdAt.toISOString(),
        })),
      // EXCEPCIÓN `_4` §4.1: solo las transferencias `paid`; `pending|cancelled` delatarían un faltante en curso.
      manualRefunds: manual.filter((m) => m.status === 'paid').map((m) => ({ amountCents: m.amountCents, creditCents: m.creditCents ?? 0, transferCents: m.amountCents - (m.creditCents ?? 0), state: m.status })),
      refundedCents: order.refunds.filter((r) => r.status === 'succeeded').reduce((t, r) => t + r.amountCents, 0),
      manualRefundedCents: manual.filter((m) => m.status === 'paid').reduce((a, m) => a + m.amountCents, 0),
    };
  }
}

/** Mezcla el espejo en el detalle del cliente (los `items` por `inventoryItemId`); la lista blanca decide después qué sale. */
export function withMirror<T extends { items: { inventoryItemId: string }[]; accessoryLines?: { id: string }[] }>(
  detail: T,
  m: CustomerOrderMirror,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    ...detail,
    // EXCEPCIÓN `_4` §4.1: sin `replacement`/`replacedCard`; `refund` solo con dinero movido y sin razón; `refundedCents` = lo mismo.
    items: detail.items.map((i) => {
      const { replacement: _r, ...rest } = i as Record<string, unknown>;
      void _r;
      const rf = m.lineRefund.get(i.inventoryItemId);
      return { ...rest, lineStatus: m.lineStatus.get(i.inventoryItemId), // `i.refund` ya es `clientRefundOf` (solo `succeeded`; `kind`/`reason` SOLO de un reembolso posterior a la entrega, que no es faltante)
        refund: rf ? ((i as { refund?: unknown }).refund ?? rf) : null, ...(rf ? { refundedCents: rf.amountCents } : {}) };
    }),
    // ⛔ `missingCount` del panel no viaja: el faltante en curso es invisible.
    shipments: m.shipments.map(({ missingCount: _c, ...s }) => {
      void _c;
      return s;
    }),
    ...(m.vaultStatus ? { vaultStatus: m.vaultStatus } : {}),
    ...(m.vaultPieces ? { vaultPieces: m.vaultPieces } : {}),
    refunds: m.refunds,
    manualRefunds: m.manualRefunds,
    manualRefundedCents: m.manualRefundedCents,
    refundedCents: m.refundedCents,
  };
  if (detail.accessoryLines) {
    // Solo un faltante REEMBOLSADO se ve, como `refund {succeeded, monto}`; ⛔ `missingQty`/`missingRefund` (los quita la lista blanca).
    out.accessoryLines = detail.accessoryLines.map((l) => ({
      ...l,
      refund: m.accessoryRefund.has(l.id) ? { state: 'succeeded', refundCents: m.accessoryRefund.get(l.id) as number } : null,
    }));
  }
  return out;
}
