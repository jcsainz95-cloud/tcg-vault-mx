/**
 * reports-a.service.ts — 💰 §REPORTES-A (API_CONTRACT_REPORTES_A §6): los cuatro datos nuevos. Solo lectura, todo se calcula al abrir.
 *  (a) `buylist/profit` — ganancia de las compras a vendedores (cohorte por fecha de pago; lo vendido a la fecha de consulta);
 *  (b) `inventory/aging` — antigüedad del inventario (mismo predicado y misma función que `inventory-value`);
 *  (c) `buylist/series` y `operations/flow` — series diarias de compras y de pedidos/envíos.
 * Dinero en centavos enteros; días y huso de México; el operador (staff) solo recibe conteos (el servidor decide, no el front).
 */
import { Injectable } from '@nestjs/common';
import { OrderFulfillment, Role } from '@prisma/client';
import { parseEnumFilter } from '../../../common/enum-filter';
import { toMexicoCityDateKey } from '../../../common/business-days';
import { netRevenueCents } from '../../../common/money';
import { PrismaService } from '../../../prisma/prisma.service';
import { RefundReportsService } from '../../payments/refunds/refund-reports.service';
import { firstDataDay } from '../../sales-analytics/first-data-day';
import { addDays, bucketKeyOf, bucketsOf, daysBetween, mxRange, todayMx, type PeriodKind } from '../../sales-analytics/sales-period';
import { mxDayStart } from '../../spend-alerts/mx-day';
import { OUTBOUND_ONLY } from '../../shipments/label-subject';
import { AdminService } from '../admin.service';
import { buylistRowsInPeriod, deltaOf, type CentsDelta } from '../pnl-core';
import { allocateLargestRemainder, bpsOf } from '../pnl-allocation';
import { guideCostOfRequest, isSkydropxInbound, deliveredToSellerCents, retainedShippingFeeCents, skydropxInboundGuideCostCents } from '../pnl-buylist';
import { partidasOf, pnlLinesBuckets, totalOf, zeroLineSet } from '../pnl-lines';
import { badRequest, periodBundle, readRequiredPeriod, REPORT_MAX_DAYS } from './period';
import { ReportSettingsService } from './report-settings.service';

const chunk = <T,>(xs: T[], n = 5000): T[][] => {
  const o: T[][] = [];
  for (let i = 0; i < xs.length; i += n) o.push(xs.slice(i, i + n));
  return o;
};

export interface ProfitTotals {
  requestsPaid: number;
  paidCents: number;
  piecesBought: number;
  piecesSold: number;
  piecesUnsold: number;
  soldRevenueNetCents: number;
  soldCostCents: number;
  retainedFeeCents: number;
  guideCostCents: number;
  profitCents: number;
  marginBps: number | null;
  recoveredBps: number | null;
}
interface ProfitCohort {
  totals: ProfitTotals;
  potential: { pieces: number; costCents: number; listCents: number; potentialCents: number };
  requests: { requestId: string; folio: string; paidAt: Date | null; paidCents: number; piecesBought: number; piecesSold: number; profitCents: number }[];
  costMissingCount: number;
}

const ORDER_PARTS = {
  id: true,
  subtotalCents: true,
  ivaRatePct: true,
  priceConvention: true,
  items: { select: { id: true, unitPriceCents: true, unitDiscountCents: true, inventoryItem: { select: { productType: true } } } },
  accessoryLines: { select: { id: true, quantity: true, unitPriceCents: true, unitDiscountCents: true } },
} as const;

/** Enmascara a un operador: todo `*Cents` va `null` (la clave se conserva; forma estable) y `daysOfInventory` también. */
export function maskCents<T>(v: T): T {
  if (Array.isArray(v)) return v.map((x) => maskCents(x)) as unknown as T;
  if (v !== null && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      out[k] = k.endsWith('Cents') || k === 'daysOfInventory' ? null : maskCents(x);
    }
    return out as T;
  }
  return v;
}

@Injectable()
export class ReportsAService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly admin: AdminService,
    private readonly settings: ReportSettingsService,
  ) {}

  // ─────────────────────────────── (a) buylist/profit ───────────────────────────────

  /** Cohorte = solicitudes `pagada` con `paidAt` en el rango; «vendida» = en un `OrderItem` de pedido liquidado A LA FECHA DE CONSULTA. */
  private async cohort(range: { gte: Date; lt: Date }, withPotential: boolean): Promise<ProfitCohort> {
    const reqs = await this.prisma.sellRequest.findMany({
      where: { status: 'pagada', paidAt: range },
      select: {
        id: true,
        paidAt: true,
        payoutNetCents: true,
        payoutCreditGrossCents: true,
        payoutCreditNetCents: true,
        approvedTotalCents: true,
        offerGrossCents: true,
        quotedTotalCents: true,
        guideSentAt: true,
        guideActualCostCents: true,
        inboundShipment: { select: { labelSource: true, providerCancelConfirmedAt: true, shippingCostCents: true, shippingCostIvaCents: true } },
        items: { select: { id: true } },
      },
    });
    const itemToReq = new Map<string, string>();
    for (const r of reqs) for (const it of r.items) itemToReq.set(it.id, r.id);
    const pieces: {
      id: string;
      status: string;
      ownerType: string;
      acquisitionCostCents: number | null;
      acquisitionCostIvaCents: number;
      sourceSellRequestItemId: string | null;
    }[] = [];
    for (const ids of chunk([...itemToReq.keys()])) {
      pieces.push(
        ...(await this.prisma.inventoryItem.findMany({
          where: { sourceSellRequestItemId: { in: ids } },
          select: { id: true, status: true, ownerType: true, acquisitionCostCents: true, acquisitionCostIvaCents: true, sourceSellRequestItemId: true },
        })),
      );
    }
    // Vendida: pieza en un renglón de un pedido liquidado (`settled`) hoy. Si hubiera más de uno, el último liquidado.
    const sold = new Map<string, { orderItemId: string; orderId: string }>();
    for (const ids of chunk(pieces.map((p) => p.id))) {
      const ois = await this.prisma.orderItem.findMany({
        where: { inventoryItemId: { in: ids }, order: { status: 'settled', settledAt: { not: null } } },
        select: { id: true, inventoryItemId: true, orderId: true, order: { select: { settledAt: true } } },
        orderBy: { order: { settledAt: 'asc' } },
      });
      for (const oi of ois) sold.set(oi.inventoryItemId, { orderItemId: oi.id, orderId: oi.orderId });
    }
    // Ingreso neto por pieza: el reparto por mayor residuo del `netRevenueCents` del pedido entre sus partidas (`cobrado`, `_R` §3).
    const revenueOfItem = new Map<string, number>();
    const orderIds = [...new Set([...sold.values()].map((s) => s.orderId))];
    for (const ids of chunk(orderIds)) {
      for (const o of await this.prisma.order.findMany({ where: { id: { in: ids } }, select: ORDER_PARTS })) {
        const parts = partidasOf(o);
        const alloc = allocateLargestRemainder(netRevenueCents(o), parts);
        parts.forEach((p, i) => revenueOfItem.set(p.id, alloc[i]));
      }
    }

    const byReq = new Map<string, { bought: number; sold: number; revenue: number; cost: number }>();
    for (const r of reqs) byReq.set(r.id, { bought: 0, sold: 0, revenue: 0, cost: 0 });
    let costMissingCount = 0;
    const unsold: typeof pieces = [];
    for (const p of pieces) {
      const reqId = itemToReq.get(p.sourceSellRequestItemId as string)!;
      const acc = byReq.get(reqId)!;
      acc.bought += 1;
      const s = sold.get(p.id);
      if (s) {
        if (p.acquisitionCostCents == null) costMissingCount += 1;
        acc.sold += 1;
        acc.revenue += revenueOfItem.get(s.orderItemId) ?? 0;
        acc.cost += (p.acquisitionCostCents ?? 0) - p.acquisitionCostIvaCents;
      } else if (p.ownerType === 'platform' && ['in_stock', 'listed', 'reserved'].includes(p.status)) {
        unsold.push(p);
      }
    }

    let paidCents = 0;
    let retained = 0;
    let guide = 0;
    let bought = 0;
    let soldN = 0;
    let revenue = 0;
    let cost = 0;
    const requests: ProfitCohort['requests'] = reqs.map((r) => {
      const a = byReq.get(r.id)!;
      const fee = retainedShippingFeeCents(r);
      const g = guideCostOfRequest(r).costCents;
      paidCents += deliveredToSellerCents(r);
      retained += fee;
      guide += g;
      bought += a.bought;
      soldN += a.sold;
      revenue += a.revenue;
      cost += a.cost;
      return { requestId: r.id, folio: r.id, paidAt: r.paidAt, paidCents: deliveredToSellerCents(r), piecesBought: a.bought, piecesSold: a.sold, profitCents: a.revenue - a.cost - g + fee };
    });
    const profitCents = revenue - cost - guide + retained;

    // Potencial (rotulado, FUERA de la suma): lo no vendido que sigue en venta, a costo y a referencia (la misma valuación de `inventory-value`).
    const valued = withPotential && unsold.length > 0 ? await this.admin.valuedInventoryItems() : [];
    const refById = new Map(valued.map((v) => [v.id, v.referenceCents]));
    const potential = { pieces: unsold.length, costCents: 0, listCents: 0, potentialCents: 0 };
    for (const p of unsold) {
      potential.costCents += p.acquisitionCostCents ?? 0;
      potential.listCents += refById.get(p.id) ?? 0;
    }
    potential.potentialCents = potential.listCents - potential.costCents;

    return {
      totals: {
        requestsPaid: reqs.length,
        paidCents,
        piecesBought: bought,
        piecesSold: soldN,
        piecesUnsold: bought - soldN,
        soldRevenueNetCents: revenue,
        soldCostCents: cost,
        retainedFeeCents: retained,
        guideCostCents: guide,
        profitCents,
        marginBps: revenue > 0 ? bpsOf(profitCents, revenue) : null,
        recoveredBps: paidCents > 0 ? bpsOf(revenue, paidCents) : null,
      },
      potential,
      requests,
      costMissingCount,
    };
  }

  /** `GET /admin/reports/buylist/profit` (`super_admin`). */
  async profit(q: { from?: unknown; to?: unknown; kind?: PeriodKind }) {
    const per = readRequiredPeriod(q.from, q.to);
    const firstDay = await firstDataDay(this.prisma);
    const b = periodBundle(per, q.kind, firstDay);
    const [cur, prev] = await Promise.all([
      this.cohort(mxRange(per.from, per.to), true),
      b.previousRead ? this.cohort(mxRange(b.previousRead.from, b.previousRead.to), false) : Promise.resolve(null),
    ]);
    const pt = prev?.totals;
    const d = (a: number, p: number | undefined): CentsDelta => deltaOf(a, p ?? 0);
    return {
      period: b.period,
      previousPeriod: b.previousPeriod,
      comparison: {
        basis: b.basis,
        dataSince: b.dataSince,
        paidCents: d(cur.totals.paidCents, pt?.paidCents),
        profitCents: d(cur.totals.profitCents, pt?.profitCents),
        soldRevenueNetCents: d(cur.totals.soldRevenueNetCents, pt?.soldRevenueNetCents),
      },
      totals: cur.totals,
      previousTotals: pt ?? null,
      potential: cur.potential,
      requests: [...cur.requests]
        .sort((a, c) => a.profitCents - c.profitCents || (a.requestId < c.requestId ? -1 : 1))
        .slice(0, 50)
        .map((r) => ({ ...r, paidAt: r.paidAt ? r.paidAt.toISOString() : null })),
      costMissingCount: cur.costMissingCount,
    };
  }

  // ─────────────────────────────── (b) inventory/aging ───────────────────────────────

  static readonly AGING_KEYS = ['0-30', '31-60', '61-90', '91-180', '181+'] as const;
  static bucketKeyOfAge(days: number): (typeof ReportsAService.AGING_KEYS)[number] {
    if (days <= 30) return '0-30';
    if (days <= 60) return '31-60';
    if (days <= 90) return '61-90';
    if (days <= 180) return '91-180';
    return '181+';
  }

  /** `GET /admin/reports/inventory/aging` (`staff`; el operador solo recibe conteos). */
  async aging(role: Role, now: Date = new Date()) {
    const asOf = todayMx(now);
    const { settings } = await this.settings.effective();
    const idleDays = settings.idleDays;
    const items = await this.admin.valuedInventoryItems();
    const zero = () => ({ pieces: 0, costCents: 0, listCents: 0 });
    const mk = () => ReportsAService.AGING_KEYS.map((key) => ({ key, ...zero() }));
    const buckets = mk();
    const byLine = { sealed: mk(), raw: mk(), graded: mk() };
    const total = zero();
    const idle = { days: idleDays, ...zero(), shareBps: null as number | null };
    let costMissingCount = 0;
    let priceMissingCount = 0;
    for (const it of items) {
      const age = Math.max(0, daysBetween(toMexicoCityDateKey(it.createdAt), asOf));
      const k = ReportsAService.bucketKeyOfAge(age);
      const idx = ReportsAService.AGING_KEYS.indexOf(k);
      const cost = it.acquisitionCostCents ?? 0;
      const list = it.referenceCents ?? 0;
      if (it.acquisitionCostCents == null) costMissingCount += 1;
      if (it.referenceCents == null) priceMissingCount += 1;
      for (const t of [buckets[idx], byLine[it.productType][idx], total] as { pieces: number; costCents: number; listCents: number }[]) {
        t.pieces += 1;
        t.costCents += cost;
        t.listCents += list;
      }
      if (age > idleDays) {
        idle.pieces += 1;
        idle.costCents += cost;
        idle.listCents += list;
      }
    }
    idle.shareBps = total.costCents > 0 ? bpsOf(idle.costCents, total.costCents) : null;

    // Costo de lo vendido de los 90 días MX hasta AYER (misma función del P&L) y merma de la misma ventana (fuente de `finance/shrinkage`).
    const from90 = addDays(asOf, -90);
    const to90 = addDays(asOf, -1);
    const [cogsMap, shrink] = await Promise.all([
      pnlLinesBuckets(this.prisma, mxRange(from90, to90), () => 'all'),
      this.prisma.inventoryMovement.findMany({
        where: RefundReportsService.shrinkageWhere({ createdAt: { gte: mxDayStart(from90), lt: mxDayStart(asOf) } }),
        select: { item: { select: { acquisitionCostCents: true } } },
      }),
    ]);
    const cogs90Cents = totalOf(cogsMap.get('all') ?? zeroLineSet()).cogsCents;
    const daysOfInventory = cogs90Cents > 0 ? Math.round((total.costCents * 900) / cogs90Cents) / 10 : null;
    const out = {
      asOf,
      idleDays,
      buckets,
      byLine,
      total,
      idle,
      cogs90Cents,
      daysOfInventory,
      shrinkage90d: { pieces: shrink.length, costCents: shrink.reduce((s, m) => s + (m.item.acquisitionCostCents ?? 0), 0) },
      costMissingCount,
      priceMissingCount,
      excluded: ['accessory'] as string[],
    };
    return role === Role.super_admin ? out : maskCents(out);
  }

  // ─────────────────────────────── (c) series ───────────────────────────────

  /** `GET /admin/reports/buylist/series?from&to&groupBy=day|week` (`super_admin`). */
  async buylistSeries(q: { from?: unknown; to?: unknown; groupBy?: 'day' | 'week' }) {
    const per = readRequiredPeriod(q.from, q.to);
    const groupBy = q.groupBy ?? 'day';
    const days = daysBetween(per.from, per.to) + 1;
    if (groupBy === 'day' && days > REPORT_MAX_DAYS) badRequest('groupBy', `groupBy=day over ${REPORT_MAX_DAYS} days: use week`);
    const rows = await buylistRowsInPeriod(this.prisma, mxRange(per.from, per.to));
    const buckets = bucketsOf(per.from, per.to, groupBy).map((b) => ({ from: b.from, to: b.to, requestsPaid: 0, paidCents: 0, retainedFeeCents: 0, guideCostCents: 0 }));
    const at = new Map(buckets.map((b) => [b.from, b]));
    const keyOf = (d: Date) => bucketKeyOf(d, groupBy, per.from);
    for (const sr of rows.paid) {
      const b = at.get(keyOf(sr.paidAt as Date));
      if (!b) continue;
      b.requestsPaid += 1;
      b.paidCents += deliveredToSellerCents(sr);
      b.retainedFeeCents += retainedShippingFeeCents(sr);
    }
    for (const g of rows.skydropxGuides) {
      const b = at.get(keyOf(g.labelPurchasedAt as Date));
      if (b) b.guideCostCents += skydropxInboundGuideCostCents(g);
    }
    for (const sr of rows.manualGuides) {
      if (isSkydropxInbound(sr.inboundShipment)) continue;
      const at0 = sr.guideSentAt ?? sr.shipmentConfirmedAt;
      const b = at0 ? at.get(keyOf(at0)) : undefined;
      if (b) b.guideCostCents += sr.guideActualCostCents ?? 0;
    }
    const total = buckets.reduce(
      (t, b) => ({ requestsPaid: t.requestsPaid + b.requestsPaid, paidCents: t.paidCents + b.paidCents, retainedFeeCents: t.retainedFeeCents + b.retainedFeeCents, guideCostCents: t.guideCostCents + b.guideCostCents }),
      { requestsPaid: 0, paidCents: 0, retainedFeeCents: 0, guideCostCents: 0 },
    );
    return { period: { from: per.from, to: per.to, kind: 'span' as PeriodKind, days, timezone: 'America/Mexico_City' as const, toDate: false, groupBy }, buckets, total };
  }

  /** `GET /admin/reports/operations/flow?from&to` (`staff`, conteos): entran vs salen por día MX. */
  async operationsFlow(q: { from?: unknown; to?: unknown; fulfillment?: unknown }) {
    const per = readRequiredPeriod(q.from, q.to);
    // §LAK A.4: dimensión `fulfillment` (clase E: derivada del enum de Prisma). Sin filtro ⇒ todo, como hoy.
    const fulfillment = parseEnumFilter('fulfillment', q.fulfillment as string | undefined, Object.values(OrderFulfillment) as readonly OrderFulfillment[]);
    const ofOrder = fulfillment ? { fulfillment } : {};
    const days = daysBetween(per.from, per.to) + 1;
    if (days > REPORT_MAX_DAYS) badRequest('to', `range over ${REPORT_MAX_DAYS} days`);
    const range = mxRange(per.from, per.to);
    const ofShipment = fulfillment ? { order: { fulfillment } } : {};
    const [orders, requested, shipped, picking, delivered] = await Promise.all([
      this.prisma.order.findMany({ where: { settledAt: range, ...ofOrder }, select: { settledAt: true } }),
      this.prisma.shipmentRequest.findMany({ where: { ...OUTBOUND_ONLY, requestedAt: range, ...ofShipment }, select: { requestedAt: true } }),
      this.prisma.shipmentRequest.findMany({ where: { ...OUTBOUND_ONLY, shippedAt: range, ...ofShipment }, select: { shippedAt: true } }),
      // «Por enviar» y «Por recoger» (`picking` + `pickup_lak`) se cuentan APARTE (no hay estado nuevo de envío).
      this.prisma.shipmentRequest.findMany({ where: { ...OUTBOUND_ONLY, status: 'picking', orderId: { not: null }, ...ofShipment }, select: { order: { select: { fulfillment: true } } } }),
      // Tiempo pagado → entregado, por forma de entrega (se mide igual).
      this.prisma.shipmentRequest.findMany({ where: { ...OUTBOUND_ONLY, deliveredAt: range, orderId: { not: null }, ...ofShipment }, select: { deliveredAt: true, order: { select: { settledAt: true, fulfillment: true } } } }),
    ]);
    const list = bucketsOf(per.from, per.to, 'day').map((b) => ({ day: b.from, ordersIn: 0, shipmentsIn: 0, shipmentsOut: 0 }));
    const at = new Map(list.map((d) => [d.day, d]));
    for (const o of orders) {
      const d = at.get(toMexicoCityDateKey(o.settledAt as Date));
      if (d) d.ordersIn += 1;
    }
    for (const s of requested) {
      const d = at.get(toMexicoCityDateKey(s.requestedAt));
      if (d) d.shipmentsIn += 1;
    }
    for (const s of shipped) {
      const d = at.get(toMexicoCityDateKey(s.shippedAt as Date));
      if (d) d.shipmentsOut += 1;
    }
    const total = list.reduce((t, d) => ({ ordersIn: t.ordersIn + d.ordersIn, shipmentsIn: t.shipmentsIn + d.shipmentsIn, shipmentsOut: t.shipmentsOut + d.shipmentsOut }), { ordersIn: 0, shipmentsIn: 0, shipmentsOut: 0 });
    const toShip = picking.filter((p) => p.order?.fulfillment === 'ship').length;
    const toPickUp = picking.filter((p) => p.order?.fulfillment === 'pickup_lak').length;
    const hoursBy = (f: OrderFulfillment) => {
      const xs = delivered.filter((d) => d.order?.fulfillment === f && d.order.settledAt && d.deliveredAt).map((d) => ((d.deliveredAt as Date).getTime() - (d.order?.settledAt as Date).getTime()) / 3_600_000);
      return { delivered: xs.length, avgPaidToDeliveredHours: xs.length === 0 ? null : Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 };
    };
    return {
      period: { from: per.from, to: per.to, days, timezone: 'America/Mexico_City' as const },
      days: list,
      total,
      // §LAK A.4 (aditivo): «Por enviar» y «Por recoger» aparte, y el tiempo pagado→entregado por forma de entrega.
      byFulfillment: { toShip, toPickUp, ship: hoursBy('ship'), pickup_lak: hoursBy('pickup_lak') },
    };
  }
}

