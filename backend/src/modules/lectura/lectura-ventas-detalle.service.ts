/**
 * lectura-ventas-detalle.service.ts — 🔒💰 §LECTURA-2 lote B: las LECTURAS de `ventas_detalle`. ⛔ Cero escrituras. Mismo
 * conjunto de pedidos que `ventas` (R-2 por `settledAt`), mismas filas de reembolso que `ventas` y `finanzas`
 * (`refundRowsInPeriod`) y el mismo universo de «quedan» que `inventario`. Consultas por LOTE, nunca por renglón. ⛔ No llama a
 * `inventario` (comparten turno: se bloquearía). Lo puro vive en `lectura-ventas-detalle.ts`.
 */
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hkdfSync, randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { refundRowsInPeriod, type RefundRow } from '../admin/pnl-core';
import { partidasOf } from '../admin/pnl-lines';
import { SOLD_STATUSES } from '../sales-analytics/sales-analytics.service';
import { mxRange } from '../sales-analytics/sales-period';
import { FirstPageTurn } from './first-page-turn';
import { bucketOf, groupKeyOf, INVENTARIO_BATCH, INVENTARIO_WHERE, LIGHT_SELECT, sha } from './lectura-inventario';
import { INVENTARIO_RETRY_AFTER_SECONDS, INVENTARIO_TURN_WAIT_MS } from './lectura-inventario.service';
import {
  ArticleDay,
  AttributedRefund,
  buildVentasDetalle,
  compareDetailPos,
  decodeDetailCursor,
  detailPosOf,
  DetailPos,
  detailRowOf,
  encodeDetailCursor,
  filterRows,
  SoldOrder,
  Stock,
  totalsOfRows,
  VentasDetalleQuery,
} from './lectura-ventas-detalle';

const chunks = <T>(items: readonly T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += INVENTARIO_BATCH) out.push(items.slice(i, i + INVENTARIO_BATCH));
  return out;
};

const unique = (ids: readonly (string | null | undefined)[]): string[] => [...new Set(ids.filter((x): x is string => !!x))];

@Injectable()
export class LecturaVentasDetalleService {
  private readonly cursorKey: Buffer;
  /** Solo las pruebas lo cambian. */
  turnWaitMs = INVENTARIO_TURN_WAIT_MS;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
    private readonly turn: FirstPageTurn,
  ) {
    // Clave DERIVADA y PROPIA (un cursor de `inventario` no verifica aquí); sin secreto configurado, una por proceso.
    const secret = (config.get<string>('JWT_ACCESS_SECRET') ?? '').trim() || randomBytes(32).toString('hex');
    this.cursorKey = Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), 'tcg-hunt/lectura-ventas-detalle-cursor/v1', 32));
  }

  async build(q: VentasDetalleQuery, now: Date) {
    // El cursor se verifica ANTES de leer nada y sin esperar turno (inválido ⇒ 400).
    const after = q.cursor == null ? null : decodeDetailCursor(this.cursorKey, q, q.cursor);
    if (!(await this.turn.acquire(this.turnWaitMs))) {
      throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'reports are busy; retry shortly', { retryAfterSeconds: INVENTARIO_RETRY_AFTER_SECONDS });
    }
    try {
      return await this.compute(q, after, now);
    } finally {
      this.turn.release();
    }
  }

  private async compute(q: VentasDetalleQuery, after: DetailPos | null, now: Date) {
    const range = mxRange(q.from, q.to);
    const orders = await this.ordersIn(range);
    const { rows, periodo } = buildVentasDetalle(orders, await this.refundsIn(range));
    const filtered = filterRows(rows, q)
      .map((r) => ({ r, pos: detailPosOf(r, q.orden) }))
      .sort((a, b) => compareDetailPos(a.pos, b.pos, q.orden));
    const rest = after == null ? filtered : filtered.filter((x) => compareDetailPos(x.pos, after, q.orden) > 0);
    const page = rest.slice(0, q.limit);
    const siguienteCursor = rest.length > page.length ? encodeDetailCursor(this.cursorKey, q, page[page.length - 1].pos) : null;
    const stock = await this.stockOf(page.map((x) => x.r));
    const first = after == null;
    return {
      calculadoEn: now.toISOString(),
      desde: q.from,
      hasta: q.to,
      orden: q.orden,
      totalFilas: filtered.length,
      siguienteCursor,
      filas: page.map(({ r }) => detailRowOf(r, stock.get(r.keyHash) ?? { quedan: 0, apartadas: 0 })),
      totales: first ? totalsOfRows(filtered.map((x) => x.r)) : null,
      periodo: first ? periodo : null,
    };
  }

  /** Los pedidos cobrados del periodo con sus renglones (los mismos que suma `ventas`, también reembolsados y contracargos). Lo lee también `alertas`. */
  async ordersIn(range: { gte: Date; lt: Date }): Promise<SoldOrder[]> {
    const orders = await this.prisma.order.findMany({
      where: { settledAt: range, status: { in: SOLD_STATUSES } },
      select: {
        id: true,
        settledAt: true,
        status: true,
        subtotalCents: true,
        ivaRatePct: true,
        priceConvention: true,
        accessoryLines: {
          select: {
            id: true,
            kind: true,
            status: true,
            quantity: true,
            unitPriceCents: true,
            unitCostCents: true,
            shipmentLine: { select: { missingQty: true } },
            components: { select: { quantity: true, unitCostCents: true } },
          },
        },
      },
    });
    const byId = new Map<string, SoldOrder>(orders.map((o) => [o.id, { ...o, settledAt: o.settledAt as Date, items: [] }]));
    for (const ids of chunks([...byId.keys()])) {
      const items = await this.prisma.orderItem.findMany({
        where: { orderId: { in: ids } },
        select: { id: true, orderId: true, unitPriceCents: true, inventoryItem: { select: LIGHT_SELECT } },
      });
      for (const it of items) byId.get(it.orderId)!.items.push({ id: it.id, unitPriceCents: it.unitPriceCents, piece: it.inventoryItem });
    }
    return [...byId.values()];
  }

  /** Los reembolsos del periodo y a qué se le atribuye cada uno (la regla de `pnl-lines.ts`). */
  private async refundsIn(range: { gte: Date; lt: Date }): Promise<AttributedRefund[]> {
    const rows = await refundRowsInPeriod(this.prisma, range);
    const pieces = new Map<string, SoldOrder['items'][number]['piece']>();
    for (const ids of chunks(unique(rows.map((r) => r.orderItemId)))) {
      for (const it of await this.prisma.orderItem.findMany({ where: { id: { in: ids } }, select: { id: true, inventoryItem: { select: LIGHT_SELECT } } })) {
        pieces.set(it.id, it.inventoryItem);
      }
    }
    // Lo que no es de una pieza ni de un renglón de accesorio va al pedido entero (el del envío, si el reembolso no lo nombra).
    const whole = rows.filter((r) => r.merchNetCents !== 0 && !(r.orderItemId && pieces.has(r.orderItemId)) && !r.orderAccessoryLineId);
    const shipOrder = new Map<string, string | null>();
    for (const ids of chunks(unique(whole.map((r) => (r.orderId ? null : r.shipmentRequestId))))) {
      for (const s of await this.prisma.shipmentRequest.findMany({ where: { id: { in: ids } }, select: { id: true, orderId: true } })) shipOrder.set(s.id, s.orderId);
    }
    const orderOf = (r: RefundRow) => r.orderId ?? (r.shipmentRequestId ? shipOrder.get(r.shipmentRequestId) : null) ?? null;
    const parts = new Map<string, Extract<AttributedRefund['target'], { parts: unknown }>['parts']>();
    for (const ids of chunks(unique(whole.map(orderOf)))) {
      const orders = await this.prisma.order.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          items: { select: { id: true, unitPriceCents: true, unitDiscountCents: true, inventoryItem: { select: LIGHT_SELECT } } },
          accessoryLines: { select: { id: true, quantity: true, unitPriceCents: true, unitDiscountCents: true } },
        },
      });
      for (const o of orders) {
        const pieceOf = new Map(o.items.map((it) => [it.id, it.inventoryItem]));
        parts.set(o.id, partidasOf(o).map((p) => ({ ...p, piece: pieceOf.get(p.id) ?? null })));
      }
    }
    return rows.map((row) => {
      const piece = row.orderItemId ? pieces.get(row.orderItemId) : undefined;
      if (piece) return { row, target: { piece } };
      if (row.orderAccessoryLineId) return { row, target: null };
      const orderId = orderOf(row);
      return { row, target: orderId ? { parts: parts.get(orderId) ?? [] } : null };
    });
  }

  /** «Quedan» y «apartadas» HOY de los artículos de la página: el universo de `inventario` (`bucketOf`); agotado no aparece. */
  private async stockOf(rows: readonly ArticleDay[]): Promise<Map<string, Stock>> {
    const out = new Map<string, Stock>();
    if (rows.length === 0) return out;
    const cardIds = unique(rows.map((r) => r.cardId));
    const sealed = rows.some((r) => r.tipo === 'sealed');
    const pieces = await this.prisma.inventoryItem.findMany({
      where: { AND: [INVENTARIO_WHERE, { OR: [{ cardId: { in: cardIds } }, ...(sealed ? [{ productType: 'sealed' as const }] : [])] }] },
      select: LIGHT_SELECT,
    });
    for (const p of pieces) {
      const bucket = bucketOf(p);
      if (bucket == null) continue;
      const k = sha(groupKeyOf(p));
      const s = out.get(k) ?? { quedan: 0, apartadas: 0 };
      if (bucket === 'disponible') s.quedan += 1;
      else s.apartadas += 1;
      out.set(k, s);
    }
    return out;
  }
}
