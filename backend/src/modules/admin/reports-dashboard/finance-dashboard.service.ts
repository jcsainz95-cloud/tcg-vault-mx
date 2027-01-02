/**
 * finance-dashboard.service.ts — 💰 §REPORTES-TABLERO §2/§3: `GET /admin/reports/months` y `.../finance/dashboard` (sirve
 * Resumen, Finanzas y Ventas). Solo lectura. ⛔ Ninguna fórmula nueva de dinero: ver `dashboard-scan.ts`.
 */
import { Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import { toMexicoCityDateKey } from '../../../common/business-days';
import { PrismaService } from '../../../prisma/prisma.service';
import { firstDataDay } from '../../sales-analytics/first-data-day';
import { roundHalfUp } from '../../sales-analytics/sales-figures';
import { comparisonBasis, mxRange, todayMx, type Ymd } from '../../sales-analytics/sales-period';
import { customerKeyOf } from '../../sales-analytics/sales-analytics.service';
import { bpsOf, LineKey, PNL_LINES } from '../pnl-allocation';
import { columnOf, LineCounters, PnlColumn } from '../pnl-lines';
import { FixedCostsService } from '../reports-a/fixed-costs.service';
import { ReportSettingsService } from '../reports-a/report-settings.service';
import { ReportsFinanceService } from '../reports-finance.service';
import { compareInfo, periodOf, readFilters, setNames } from './dashboard-common';
import {
  changeBpsOf,
  changeOf,
  countDelta,
  bpsDelta,
  DashLimits,
  FrameQuery,
  matrixMonths,
  moneyDelta,
  monthRange,
  Range,
  readFrame,
  SCREEN_LIMITS,
  scanRange,
  shiftYm,
} from './dashboard-period';
import {
  ALL,
  PnlCell,
  readOrders,
  readPnlCells,
  readPurchases,
  Selection,
  selectOrders,
  sumCells,
  sumPurchases,
  within,
} from './dashboard-scan';
import {
  bridgeTitle,
  chartTitle,
  customersTitle,
  leadTitle,
  ordersBridgeOf,
  ordersBridgeTitle,
  productsTitle,
  subTitle,
  waterfallTitle,
} from './dashboard-titles';
import type {
  ChangeValue,
  DashBucket,
  DashLine,
  DashPnlColumn,
  FinanceDashboardResponse,
  FinanceMatrixKey,
  FinanceMetric,
  MonthsResponse,
  Unit,
} from './dashboard.types';

const METRICS: Record<FinanceMetric, Unit> = {
  netSales: 'cents',
  grossProfit: 'cents',
  marginBps: 'bps',
  result: 'cents',
  contribution: 'cents',
  orders: 'count',
  avgTicket: 'cents',
  pieces: 'count',
};
const MATRIX_KEYS: FinanceMatrixKey[] = [
  'netSales', 'grossProfit', 'marginBps', 'result', 'contribution', 'orders', 'avgTicket', 'purchasesPaid',
  'cogs', 'paymentFee', 'shipping', 'fixedCosts', 'resultBps',
];
const MATRIX_BPS: FinanceMatrixKey[] = ['marginBps', 'resultBps'];
const TOP_SETS = 10;
const MONTHS_MAX = 60;

/** Todo lo que se sabe de un tramo, con los filtros puestos. */
interface Stats {
  col: PnlColumn;
  fixed: number | null;
  result: number | null;
  orders: number;
  charged: number;
  pieces: number;
  avgTicket: number | null;
  purchasesPaid: number;
}

export interface DashboardQuery extends FrameQuery {
  line?: unknown;
  setId?: unknown;
}

@Injectable()
export class FinanceDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly finance: ReportsFinanceService,
    private readonly fixedCosts: FixedCostsService,
    private readonly settings: ReportSettingsService,
  ) {}

  /** La tira de meses: del primer mes con datos al actual (máx. 60). Operador: sin importes. */
  async months(role: Role, now: Date = new Date()): Promise<MonthsResponse> {
    const first = await firstDataDay(this.prisma);
    if (first === null) return { firstDataDay: null, months: [] };
    const today = todayMx(now);
    const cur = today.slice(0, 7);
    const floor = shiftYm(cur, MONTHS_MAX - 1);
    const start = first.slice(0, 7) > floor ? first.slice(0, 7) : floor;
    const yms: string[] = [];
    for (let m = start; m <= cur; m = shiftYm(m, -1)) yms.push(m);
    const range = { from: `${start}-01`, to: today };
    const [cells, orders] = await Promise.all([
      role === Role.super_admin ? readPnlCells(this.prisma, range) : Promise.resolve(null),
      this.prisma.order.findMany({
        where: { status: { in: ['settled', 'refunded', 'chargeback'] }, settledAt: { gte: mxRange(`${start}-01`, today).gte } },
        select: { settledAt: true },
      }),
    ]);
    const count = new Map<string, number>();
    for (const o of orders) {
      const ym = toMexicoCityDateKey(o.settledAt as Date).slice(0, 7);
      count.set(ym, (count.get(ym) ?? 0) + 1);
    }
    return {
      firstDataDay: first,
      months: yms.map((month) => ({
        month,
        netSalesCents: cells ? columnOf(sumCells(cells, monthRange(month, today), ALL)).netSalesCents : null,
        orders: count.get(month) ?? 0,
      })),
    };
  }

  async dashboard(q: DashboardQuery, now: Date = new Date(), limits: DashLimits = SCREEN_LIMITS): Promise<FinanceDashboardResponse> {
    const f = readFrame(q, now, limits);
    const filters = await readFilters(this.prisma, q);
    const sel: Selection = { line: filters.line, setId: filters.setId };
    const filtered = sel.line !== 'all' || sel.setId !== null;
    const firstDay = await firstDataDay(this.prisma);
    const months = matrixMonths(f.to, firstDay);
    const scan = scanRange(f, months);
    const inPeriod = (d: Date | null) => {
      if (!d) return false;
      const day = toMexicoCityDateKey(d);
      return day >= f.from && day <= f.to;
    };
    const estimate = { orders: 0, cents: 0 };
    const counters: LineCounters = { costMissingCount: 0, allocationMismatchOrders: 0 };
    const [cells, orders, purchases, fixedModel, { settings }, history] = await Promise.all([
      readPnlCells(this.prisma, scan, { estimate, counters, estimateIn: inPeriod }),
      readOrders(this.prisma, scan),
      readPurchases(this.prisma, scan),
      this.fixedCosts.loadModel(),
      this.settings.effective(),
      this.prisma.order.findMany({
        where: { status: { in: ['settled', 'refunded', 'chargeback'] }, settledAt: { not: null } },
        select: { settledAt: true, userId: true, guestEmail: true, user: { select: { email: true } } },
        orderBy: { settledAt: 'asc' },
      }),
    ]);

    const statsOf = (r: Range, s: Selection = sel): Stats => {
      const col = columnOf(sumCells(cells, r, s));
      const unfiltered = s.line === 'all' && s.setId === null;
      const fixed = unfiltered ? fixedModel.centsFor(r.from, r.to) : null;
      const chosen = selectOrders(orders, r, s);
      const charged = chosen.reduce((t, o) => t + o.chargedCents, 0);
      return {
        col,
        fixed,
        result: fixed === null ? null : col.contributionCents - fixed,
        orders: chosen.length,
        charged,
        pieces: chosen.reduce((t, o) => t + o.pieces, 0),
        avgTicket: chosen.length ? roundHalfUp(charged, chosen.length) : null,
        purchasesPaid: sumPurchases(purchases, r, s).paidCents,
      };
    };

    const cur = statsOf(f);
    const prev = statsOf(f.cmp);
    const compare = compareInfo(f, firstDay);
    const none = compare.basis === 'none';
    const p = <T,>(v: T): T | null => (none ? null : v);

    const totalCol: DashPnlColumn = { ...cur.col, fixedCostsCents: cur.fixed, resultCents: cur.result };
    const figures: FinanceDashboardResponse['figures'] = {
      netSalesCents: moneyDelta(cur.col.netSalesCents, p(prev.col.netSalesCents)),
      grossProfitCents: moneyDelta(cur.col.grossProfitCents, p(prev.col.grossProfitCents)),
      resultCents: cur.result === null ? null : moneyDelta(cur.result, p(prev.result)),
      contributionCents: moneyDelta(cur.col.contributionCents, p(prev.col.contributionCents)),
      orders: countDelta(cur.orders, p(prev.orders)),
      avgTicketCents: moneyDelta(cur.avgTicket, p(prev.avgTicket)),
      pieces: countDelta(cur.pieces, p(prev.pieces)),
      marginBps: bpsDelta(cur.col.marginBps, p(prev.col.marginBps)),
    };

    // ── cubos ──
    const valuesOf = (s: Stats): Record<FinanceMetric, number | null> => ({
      netSales: s.col.netSalesCents,
      grossProfit: s.col.grossProfitCents,
      marginBps: s.col.marginBps,
      result: s.result,
      contribution: s.col.contributionCents,
      orders: s.orders,
      avgTicket: s.avgTicket,
      pieces: s.pieces,
    });
    const metricKeys = Object.keys(METRICS) as FinanceMetric[];
    const empty = () => Object.fromEntries(metricKeys.map((k) => [k, null])) as Record<FinanceMetric, number | null>;
    const beforeDataOf = (r: Range, s: Stats) =>
      (firstDay === null || r.to < firstDay) && !s.fixed && !s.purchasesPaid && s.col.netSalesCents === 0 && s.col.contributionCents === 0;
    const buckets: DashBucket<FinanceMetric>[] = f.buckets.map((b) => {
      const s = statsOf(b);
      const ps = statsOf(b.prev);
      const basis = comparisonBasis(firstDay, b.prev).basis;
      const beforeData = beforeDataOf(b, s);
      const values = beforeData ? empty() : valuesOf(s);
      const previous = basis === 'none' || beforeData ? empty() : valuesOf(ps);
      return {
        from: b.from,
        to: b.to,
        inProgress: b.inProgress,
        beforeData,
        values,
        change: Object.fromEntries(metricKeys.map((k) => [k, changeOf(values[k], previous[k], METRICS[k] === 'bps')])) as Record<FinanceMetric, ChangeValue>,
        basis,
      };
    });

    // ── líneas (ignora `line`) y colecciones (ignora `setId`) ──
    const byLine = PNL_LINES.map((line: LineKey) => {
      const s: Selection = { line, setId: sel.setId };
      const a = columnOf(sumCells(cells, f, s));
      const b = columnOf(sumCells(cells, f.cmp, s));
      return {
        line: line as DashLine,
        netSalesCents: a.netSalesCents,
        grossProfitCents: a.grossProfitCents,
        marginBps: a.marginBps,
        previous: { netSalesCents: p(b.netSalesCents), grossProfitCents: p(b.grossProfitCents), marginBps: p(b.marginBps) },
        series: f.buckets.map((bk, i) => (buckets[i].beforeData ? null : columnOf(sumCells(cells, bk, s)).netSalesCents)),
        changeBps: changeBpsOf(a.netSalesCents, p(b.netSalesCents)),
        grossProfitChangeBps: changeBpsOf(a.grossProfitCents, p(b.grossProfitCents)),
        marginDiffBps: bpsDelta(a.marginBps, p(b.marginBps)).diffBps,
      };
    }).filter((l) => l.line !== 'unassigned' || l.netSalesCents !== 0 || l.grossProfitCents !== 0 || !!l.previous.netSalesCents || l.series.some((x) => !!x));

    const names = await setNames(this.prisma, cells.map((c) => c.setId).filter((x): x is string => x !== null));
    const lineOnly: Selection = { line: sel.line, setId: null };
    const periodSets = new Map<string, number>();
    for (const s of selectOrders(orders, f, lineOnly)) for (const part of s.parts) if (part.setId) periodSets.set(part.setId, (periodSets.get(part.setId) ?? 0) + part.pieces);
    for (const c of cells) if (c.setId && within(c.day, f) && (sel.line === 'all' || c.line === sel.line) && !periodSets.has(c.setId)) periodSets.set(c.setId, 0);
    const points = [...periodSets]
      .map(([setId, pieces]) => {
        const col = columnOf(sumCells(cells, f, { line: sel.line, setId }));
        return { setId, name: names.get(setId) ?? setId, netSalesCents: col.netSalesCents, marginBps: col.marginBps, pieces, gross: col.grossProfitCents };
      })
      .sort((a, b) => b.netSalesCents - a.netSalesCents || (a.setId < b.setId ? -1 : 1));
    const netSum = points.reduce((s, x) => s + x.netSalesCents, 0);
    const collections = {
      points: points.map(({ gross: _g, ...x }) => x),
      avgNetSalesCents: points.length ? Math.round(netSum / points.length) : null,
      avgMarginBps: netSum > 0 ? bpsOf(points.reduce((s, x) => s + x.gross, 0), netSum) : null,
    };

    // ── productos, horas, clientes ──
    const chosen = selectOrders(orders, f, sel);
    const chosenPrev = selectOrders(orders, f.cmp, sel);
    const products = productsOf(chosen, chosenPrev, none).slice(0, settings.rankingSize);
    const hours = Array.from({ length: 56 }, (_, i) => ({ weekday: Math.floor(i / 8) + 1, block: i % 8, orders: 0 }));
    for (const s of chosen) hours[(s.order.weekday - 1) * 8 + s.order.block].orders += 1;
    const firstOrderAt = new Map<string, number>();
    for (const o of history) {
      const key = keyOfHistory(o);
      if (!firstOrderAt.has(key)) firstOrderAt.set(key, (o.settledAt as Date).getTime());
    }
    const returningOf = (list: ReturnType<typeof selectOrders>) =>
      list.filter((s) => (firstOrderAt.get(s.order.customer) ?? Infinity) < s.order.settledAt.getTime()).length;
    const returningOrders = returningOf(chosen);
    const prevReturning = returningOf(chosenPrev);
    const customers = {
      returningOrders,
      newOrders: chosen.length - returningOrders,
      previousReturningOrders: p(prevReturning),
      previousNewOrders: p(chosenPrev.length - prevReturning),
      returningBps: chosen.length ? bpsOf(returningOrders, chosen.length) : null,
      returningChangeBps: changeBpsOf(returningOrders, p(prevReturning)),
      newChangeBps: changeBpsOf(chosen.length - returningOrders, p(chosenPrev.length - prevReturning)),
    };

    // ── puentes y cascada ──
    const salesBridge = none ? [] : bridgeSteps(cells, f, f.cmp, sel, names);
    const ordersBridge = none ? null : ordersBridgeOf(prev.col.netSalesCents, prev.orders, cur.col.netSalesCents, cur.orders);
    const waterfall = waterfallOf(cur.col, cur.fixed);

    // ── matriz ──
    const monthStats = months.map((m) => statsOf(monthRange(m, f.today)));
    const matrixValue = (key: FinanceMatrixKey, s: Stats): number | null => {
      switch (key) {
        case 'netSales': return s.col.netSalesCents;
        case 'grossProfit': return s.col.grossProfitCents;
        case 'marginBps': return s.col.marginBps;
        case 'result': return s.result;
        case 'contribution': return s.col.contributionCents;
        case 'orders': return s.orders;
        case 'avgTicket': return s.avgTicket;
        case 'purchasesPaid': return s.purchasesPaid;
        case 'cogs': return s.col.cogsCents;
        case 'paymentFee': return s.col.sellingCosts.paymentFeeCents;
        case 'shipping': return s.col.sellingCosts.shippingResultCents;
        case 'fixedCosts': return s.fixed;
        case 'resultBps': return s.result !== null && s.col.netSalesCents > 0 ? bpsOf(s.result, s.col.netSalesCents) : null;
      }
    };
    const matrixRows = MATRIX_KEYS.map((key) => ({
      key,
      values: monthStats.map((s) => matrixValue(key, s)),
      change: changeOf(matrixValue(key, cur), p(matrixValue(key, prev)), MATRIX_BPS.includes(key)),
    }));
    const setRows = setRowsOf(cells, months, f, sel.line, names, none);

    // ── títulos ──
    const chart = Object.fromEntries(
      metricKeys.map((m) => [
        m,
        chartTitle(
          buckets.map((b) => ({ from: b.from, to: b.to, inProgress: b.inProgress, value: b.values[m] })),
          { metric: m, grain: f.groupBy, unit: METRICS[m] },
        ),
      ]),
    ) as FinanceDashboardResponse['titles']['chart'];
    const emptyPeriod = cur.orders === 0 && cur.col.netSalesCents === 0;
    const titles: FinanceDashboardResponse['titles'] = {
      lead: leadTitle({ cents: cur.col.netSalesCents, previousCents: p(prev.col.netSalesCents), orders: cur.orders, previousOrders: p(prev.orders), compare: f.mode, basis: compare.basis }),
      sub: subTitle({
        empty: emptyPeriod,
        grossProfitCents: cur.col.grossProfitCents,
        previousGrossProfitCents: p(prev.col.grossProfitCents),
        marginBps: cur.col.marginBps,
        previousMarginBps: p(prev.col.marginBps),
        minMarginBps: settings.minMarginBps,
        basis: compare.basis,
      }),
      chart,
      bridge: bridgeTitle({ basis: compare.basis, previousCents: p(prev.col.netSalesCents), cents: cur.col.netSalesCents, steps: salesBridge }),
      ordersBridge: ordersBridgeTitle(ordersBridge, p(prev.col.netSalesCents), cur.col.netSalesCents),
      waterfall: waterfallTitle({ netSalesCents: cur.col.netSalesCents, resultCents: cur.result ?? cur.col.contributionCents, filtered }),
      products: productsTitle(products),
      customers: customersTitle(customers.returningOrders, customers.newOrders),
    };

    const periodOrders = orders.filter((o) => within(o.day, f) && o.settledOrRefunded);
    return {
      period: periodOf(f),
      compare,
      filters,
      firstDataDay: firstDay,
      figures,
      ticketBasis: filtered ? 'selection' : 'order',
      fixedCosts: { ...this.finance.fixedBlock(fixedModel, f.to), applied: !filtered },
      total: totalCol,
      buckets,
      salesBridge,
      ordersBridge,
      waterfall,
      byLine,
      collections,
      products,
      hours,
      customers,
      purchasesPaidCents: moneyDelta(cur.purchasesPaid, p(prev.purchasesPaid)),
      matrix: { months, rows: matrixRows, setRows },
      titles,
      // Contadores del periodo, con la regla de `finance/pnl` (pedidos `settled|refunded`).
      costMissingCount: periodOrders.reduce((s, o) => s + o.costMissing, 0),
      stripeFeeEstimatedOrders: estimate.orders,
      allocationMismatchOrders: periodOrders.filter((o) => o.mismatch).length,
    };
  }
}

const keyOfHistory = (o: { userId: string | null; guestEmail: string | null; user: { email: string | null } | null }) =>
  customerKeyOf({ userId: o.userId, userEmail: o.user?.email ?? null, guestEmail: o.guestEmail });

type Selected = ReturnType<typeof selectOrders>;

/** Productos por venta neta (sin pedidos `refunded`, como `reports/sales.top`). */
function productsOf(cur: Selected, prev: Selected, noBase: boolean): FinanceDashboardResponse['products'] {
  const acc = (list: Selected) => {
    const m = new Map<string, { key: string; name: string; setName: string | null; line: DashLine; pieces: number; netSalesCents: number }>();
    for (const s of list) {
      if (s.order.refunded) continue;
      for (const part of s.parts) {
        const e = m.get(part.productKey) ?? { key: part.productKey, name: part.name, setName: part.setName, line: part.line, pieces: 0, netSalesCents: 0 };
        e.pieces += part.pieces;
        e.netSalesCents += part.netCents;
        m.set(part.productKey, e);
      }
    }
    return m;
  };
  const before = acc(prev);
  return [...acc(cur).values()]
    .sort((a, b) => b.netSalesCents - a.netSalesCents || b.pieces - a.pieces || (a.key < b.key ? -1 : 1))
    .map((x) => {
      const previousNetSalesCents = noBase ? null : (before.get(x.key)?.netSalesCents ?? 0);
      return { ...x, previousNetSalesCents, changeBps: changeBpsOf(x.netSalesCents, previousNetSalesCents) };
    });
}

/** §2 «Puente de ventas»: sin `line`, un paso por línea; con `line`, por colección (3 mayores + «Otras» + «Sin colección»). */
export function bridgeSteps(
  cells: readonly PnlCell[],
  cur: Range,
  prev: Range,
  sel: Selection,
  names: Map<string, string>,
): FinanceDashboardResponse['salesBridge'] {
  const net = (r: Range, s: Selection) => columnOf(sumCells(cells, r, s)).netSalesCents;
  const byAbs = (a: { key: string; cents: number }, b: { key: string; cents: number }) => Math.abs(b.cents) - Math.abs(a.cents) || (a.key < b.key ? -1 : 1);
  if (sel.line === 'all') {
    return PNL_LINES.map((line) => ({ key: line as string, label: null, cents: net(cur, { line, setId: sel.setId }) - net(prev, { line, setId: sel.setId }) }))
      .filter((s) => s.cents !== 0)
      .sort(byAbs);
  }
  const delta = new Map<string, number>();
  for (const c of cells) {
    if (c.line !== sel.line || (sel.setId !== null && c.setId !== sel.setId)) continue;
    const sign = (within(c.day, cur) ? 1 : 0) - (within(c.day, prev) ? 1 : 0);
    if (sign === 0) continue;
    const key = c.setId ?? '';
    delta.set(key, (delta.get(key) ?? 0) + sign * columnOf(c.acc).netSalesCents);
  }
  const withSet = [...delta]
    .filter(([k, v]) => k !== '' && v !== 0)
    .map(([k, v]) => ({ key: k, label: names.get(k) ?? null, cents: v }))
    .sort(byAbs);
  const out: FinanceDashboardResponse['salesBridge'] = withSet.slice(0, 3);
  const others = withSet.slice(3).reduce((s, x) => s + x.cents, 0);
  if (others !== 0) out.push({ key: 'others', label: null, cents: others });
  const noSet = delta.get('') ?? 0;
  if (noSet !== 0) out.push({ key: 'none', label: null, cents: noSet });
  return out;
}

export function waterfallOf(col: PnlColumn, fixed: number | null): FinanceDashboardResponse['waterfall'] {
  type Step = FinanceDashboardResponse['waterfall'][number];
  const out: Step[] = [{ key: 'netSales', cents: col.netSalesCents, startCents: 0, endCents: col.netSalesCents }];
  let at = col.netSalesCents;
  const step = (key: Step['key'], cents: number) => {
    out.push({ key, cents, startCents: at, endCents: at + cents });
    at += cents;
  };
  const neg = (x: number) => (x === 0 ? 0 : -x);
  step('cogs', neg(col.cogsCents));
  step('paymentFee', neg(col.sellingCosts.paymentFeeCents));
  step('shipping', col.sellingCosts.shippingResultCents);
  if (fixed !== null) step('fixedCosts', neg(fixed));
  out.push({ key: fixed === null ? 'contribution' : 'result', cents: at, startCents: 0, endCents: at });
  return out;
}

/** 10 colecciones con más venta neta en los meses de la matriz + «Otras» (incluye lo sin colección). */
function setRowsOf(
  cells: readonly PnlCell[],
  months: string[],
  f: Range & { cmp: Range; today: Ymd },
  line: Selection['line'],
  names: Map<string, string>,
  noBase: boolean,
): FinanceDashboardResponse['matrix']['setRows'] {
  const index = new Map(months.map((m, i) => [m, i]));
  const rows = new Map<string, { values: number[]; cur: number; prev: number }>();
  for (const c of cells) {
    if (line !== 'all' && c.line !== line) continue;
    const net = columnOf(c.acc).netSalesCents;
    const i = index.get(c.day.slice(0, 7));
    const inCur = within(c.day, f);
    const inPrev = within(c.day, f.cmp);
    if (i === undefined && !inCur && !inPrev) continue;
    const key = c.setId ?? '';
    const row = rows.get(key) ?? { values: months.map(() => 0), cur: 0, prev: 0 };
    if (i !== undefined) row.values[i] += net;
    if (inCur) row.cur += net;
    if (inPrev) row.prev += net;
    rows.set(key, row);
  }
  const total = (v: number[]) => v.reduce((a, b) => a + b, 0);
  const ranked = [...rows]
    .filter(([k, r]) => k !== '' && (total(r.values) !== 0 || r.cur !== 0))
    .sort((a, b) => total(b[1].values) - total(a[1].values) || (a[0] < b[0] ? -1 : 1));
  const top = ranked.slice(0, TOP_SETS);
  const chosen = new Set(top.map(([k]) => k));
  const other = { values: months.map(() => 0), cur: 0, prev: 0 };
  for (const [k, r] of rows) {
    if (chosen.has(k)) continue;
    r.values.forEach((v, i) => (other.values[i] += v));
    other.cur += r.cur;
    other.prev += r.prev;
  }
  const out = top.map(([k, r]) => ({ setId: k as string | null, name: (names.get(k) ?? k) as string | null, values: r.values as (number | null)[], change: changeOf(r.cur, noBase ? null : r.prev, false) }));
  if (other.values.some((v) => v !== 0) || other.cur !== 0 || other.prev !== 0) {
    out.push({ setId: null, name: null, values: other.values, change: changeOf(other.cur, noBase ? null : other.prev, false) });
  }
  return out;
}
