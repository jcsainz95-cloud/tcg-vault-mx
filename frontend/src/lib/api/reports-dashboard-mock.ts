/**
 * SERVIDOR FALSO de §REPORTES-TABLERO (cifras de EJEMPLO, deterministas). Solo lo llama `reports-dashboard.ts` bajo
 * `MOCKS_BUILD && config.useMocks`. Imita formas y reglas del contrato lo justo para navegar, no es la fuente de nada.
 * Escenarios (`localStorage['tcg.mock.dashboard']`): por omisión 24 meses · `young` (primera venta 2026-10-10) · `empty`
 * · `noga4`. El rol sale del interruptor «Ver como» (`tcg.role`).
 */
import { ApiClientError } from '@/lib/api-client';
import type { BlobResponse } from '../api-client';
import { addDays, spanDays, todayMx } from '../reports/period';
import { addMonths, monthEnd, monthOf, monthsTouched } from '../reports/dashboard/state';
import type {
  ChartTitle,
  ChangeValue,
  CountDelta,
  DashBasis,
  DashBucket,
  DashCompare,
  DashCompareInfo,
  DashGroupBy,
  DashLine,
  DashMatrix,
  DashOrigin,
  DashPeriod,
  ExportQuery,
  FinanceDashboardResponse,
  FinanceMatrixKey,
  FinanceMetric,
  InventoryDashboardResponse,
  MarketingDashboardResponse,
  MoneyDelta,
  MonthsResponse,
  OperationsDashboardResponse,
  PurchasesDashboardResponse,
  Unit,
} from '@/types/reports-dashboard';
import type { DashQuery } from './reports-dashboard';

const store = (k: string) => (typeof window === 'undefined' ? null : window.localStorage.getItem(k));
const scenario = () => store('tcg.mock.dashboard') ?? 'full';
const operator = () => store('tcg.role') === 'vault_operator';
const FULL_START = '2025-01-01';
const firstDay = (): string | null => (scenario() === 'empty' ? null : scenario() === 'young' ? '2026-10-10' : FULL_START);

const LINES: DashLine[] = ['raw', 'sealed', 'graded', 'accessory'];
const SETS = ['Ascended Heroes', '30th Celebration', 'Prismatic Evolutions', 'Pitch Black', 'Evolving Skies', 'Perfect Order'].map((name, i) => ({ id: `mock-set-${i + 1}`, name }));
const ORIGINS: DashOrigin[] = ['instagram_organic', 'instagram_paid', 'google', 'ai', 'direct_other'];

/** Ruido determinista en [0, 1). */
function noise(...parts: number[]): number {
  let h = 2166136261;
  for (const p of parts) h = Math.imul(h ^ (p + 0x9e3779b9), 16777619);
  return ((h >>> 0) % 100000) / 100000;
}
const dayIndex = (d: string) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${FULL_START}T00:00:00Z`)) / 86_400_000);
const SEASON = [72, 80, 86, 92, 95, 84, 97, 102, 93, 112, 136, 150];

interface Row {
  net: number;
  cogs: number;
  fee: number;
  ship: number;
  orders: number;
  pieces: number;
  paid: number;
  bought: number;
}
const zero = (): Row => ({ net: 0, cogs: 0, fee: 0, ship: 0, orders: 0, pieces: 0, paid: 0, bought: 0 });
const add = (a: Row, b: Row) => {
  for (const k of Object.keys(a) as (keyof Row)[]) a[k] += b[k];
  return a;
};

const LINE_BASE: Record<string, { net: number; cost: number }> = { raw: { net: 98000, cost: 52 }, sealed: { net: 92000, cost: 74 }, graded: { net: 61000, cost: 62 }, accessory: { net: 7000, cost: 48 } };

function cell(d: string, line: DashLine, set: number): Row {
  const first = firstDay();
  if (!first || d < first || d > todayMx()) return zero();
  const i = dayIndex(d);
  const b = LINE_BASE[line];
  if (!b) return zero();
  const growth = 60 + Math.max(0, i) / 7;
  const level = (SEASON[Number(d.slice(5, 7)) - 1] * growth) / 10_000;
  const r = noise(i, line.length, line.charCodeAt(0), set);
  const net = Math.round((b.net * level * (30 + r * 140) * (set === 2 ? 120 : 100 - set * 9)) / 2_400_000) * 100;
  const cost = b.cost + Math.round(noise(i, set, 7) * 8) - [0, -7, 5, -2, 12, 3][set % 6];
  const paid = noise(i, set, line.length, 11) < 0.06 ? Math.round((b.net * level * (2 + noise(i, set, 13) * 6)) / 6_000) * 100 : 0;
  return {
    net,
    cogs: Math.round((net * cost) / 100),
    fee: Math.round((net * 42) / 1000),
    ship: Math.round((noise(i, set, 3) - 0.42) * 900),
    orders: noise(i, set, line.length, 5) < level / 2.4 ? 1 : 0,
    pieces: Math.max(net > 0 ? 1 : 0, Math.round(net / 16_000)),
    paid,
    bought: paid ? Math.max(1, Math.round(paid / 5_500)) : 0,
  };
}

const memo = new Map<string, Row>();
interface Sel {
  line?: DashLine | null;
  setId?: string | null;
}
function day(d: string, sel: Sel): Row {
  const key = `${scenario()}|${d}|${sel.line ?? ''}|${sel.setId ?? ''}`;
  const hit = memo.get(key);
  if (hit) return hit;
  const si = sel.setId ? SETS.findIndex((s) => s.id === sel.setId) : -1;
  const sets = !sel.setId ? [0, 1, 2, 3, 4, 5] : [si >= 0 ? si : sel.setId.length % 6];
  const out = zero();
  for (const l of sel.line ? [sel.line] : LINES) for (const s of sets) add(out, cell(d, l, s));
  memo.set(key, out);
  return out;
}
function sum(from: string, to: string, sel: Sel = {}): Row {
  const out = zero();
  for (let d = from; d <= to; d = addDays(d, 1)) add(out, day(d, sel));
  return out;
}

const bps = (cur: number, prev: number) => (prev === 0 ? null : Math.round(((cur - prev) * 10_000) / Math.abs(prev)));
const ratioBps = (n: number, d: number) => (d === 0 ? null : Math.round((n * 10_000) / d));
const money = (cur: number | null, prev: number | null): MoneyDelta => ({ cents: cur, previousCents: prev, deltaCents: cur === null || prev === null ? null : cur - prev, deltaBps: cur === null || prev === null ? null : bps(cur, prev) });
const count = (cur: number | null, prev: number | null): CountDelta => ({ value: cur, previousValue: prev, deltaValue: cur === null || prev === null ? null : cur - prev, deltaBps: cur === null || prev === null ? null : bps(cur, prev) });
/** Variación por fila, como la manda el servidor: `null` sin anterior o con anterior 0. */
const chg = (cur: number | null, prev: number | null) => (cur === null || !prev ? null : bps(cur, prev));
const hide = <T>(v: T) => (operator() ? null : v);

// ── Periodo, comparación y cubos ──
const shiftMonths = (d: string, n: number) => {
  const m = addMonths(monthOf(d), n);
  if (d === monthEnd(monthOf(d))) return monthEnd(m);
  const out = `${m}${d.slice(7)}`;
  return out > monthEnd(m) ? monthEnd(m) : out;
};
function compareRange(from: string, to: string, mode: DashCompare, grain?: DashGroupBy) {
  if (mode === 'year') return { from: shiftMonths(from, -12), to: shiftMonths(to, -12) };
  if (grain && grain !== 'month') return { from: addDays(from, -7), to: addDays(to, -7) };
  if (from.endsWith('-01')) {
    const n = grain ? 1 : monthsTouched(from, to);
    return { from: shiftMonths(from, -n), to: shiftMonths(to, -n) };
  }
  const len = spanDays(from, to);
  return { from: addDays(from, -len), to: addDays(to, -len) };
}
function basisOf(r: { from: string; to: string }): DashBasis {
  const first = firstDay();
  if (!first || r.to < first) return 'none';
  return r.from < first ? 'partial' : 'complete';
}

function frame(q: DashQuery) {
  const today = todayMx();
  const groupBy = q.groupBy ?? (monthsTouched(q.from, q.to) === 1 ? 'day' : 'month');
  const mode = q.compare ?? 'prev';
  const prev = compareRange(q.from, q.to, mode);
  const period: DashPeriod = { from: q.from, to: q.to, days: spanDays(q.from, q.to), toDate: q.to === today, groupBy };
  const basis = basisOf(prev);
  const compare: DashCompareInfo = { mode, ...prev, clamped: false, basis, dataSince: basis === 'partial' ? firstDay() : null };
  const first = firstDay();
  const buckets: { from: string; to: string; inProgress: boolean; beforeData: boolean; prev: { from: string; to: string }; basis: DashBasis }[] = [];
  let d = q.from;
  while (d <= q.to) {
    const end = groupBy === 'month' ? monthEnd(monthOf(d)) : groupBy === 'week' ? addDays(d, 6) : d;
    const to = end > q.to ? q.to : end;
    const p = compareRange(d, to, mode, groupBy);
    buckets.push({ from: d, to, inProgress: groupBy !== 'day' && end > today, beforeData: !first || to < first, prev: p, basis: basisOf(p) });
    d = addDays(end, 1);
  }
  const months: string[] = [];
  if (first) {
    let m = addMonths(monthOf(q.to), -11);
    if (m < monthOf(first)) m = monthOf(first);
    for (; m <= monthOf(q.to); m = addMonths(m, 1)) months.push(m);
  }
  const monthRange = (m: string) => ({ from: `${m}-01`, to: monthEnd(m) > today ? today : monthEnd(m) });
  return { today, groupBy, mode, prev, period, compare, buckets, months, monthRange, first };
}
type Frame = ReturnType<typeof frame>;

function bucketsOf<M extends string>(f: Frame, metrics: M[], read: (from: string, to: string) => Record<M, number | null>, points: M[] = []): DashBucket<M>[] {
  return f.buckets.map((b) => {
    const empty = Object.fromEntries(metrics.map((m) => [m, null])) as Record<M, number | null>;
    const values = b.beforeData ? empty : read(b.from, b.to);
    const before = b.basis === 'none' ? empty : read(b.prev.from, b.prev.to);
    const change = Object.fromEntries(
      metrics.map((m) => {
        const cur = values[m];
        const p = before[m];
        const c: ChangeValue = points.includes(m) ? { previous: p, diffBps: cur === null || p === null ? null : cur - p } : { previous: p, deltaBps: cur === null || p === null ? null : bps(cur, p) };
        return [m, c];
      }),
    ) as Record<M, ChangeValue>;
    return { from: b.from, to: b.to, inProgress: b.inProgress, beforeData: b.beforeData, values, change, basis: b.basis };
  });
}

function matrixOf<K extends string>(f: Frame, keys: K[], read: (from: string, to: string) => Record<K, number | null>, points: K[] = []): DashMatrix<K> {
  const cols = f.months.map((m) => read(f.monthRange(m).from, f.monthRange(m).to));
  const cur = read(f.period.from, f.period.to);
  const prev = f.compare.basis === 'none' ? null : read(f.prev.from, f.prev.to);
  return {
    months: f.months,
    rows: keys.map((key) => {
      const a = cur[key];
      const p = prev?.[key] ?? null;
      const change: ChangeValue = points.includes(key) ? { previous: p, diffBps: a === null || p === null ? null : a - p } : { previous: p, deltaBps: a === null || p === null ? null : bps(a, p) };
      return { key, values: cols.map((c) => c[key]), change };
    }),
  };
}

function chartTitle(f: Frame, metric: string, unit: Unit, values: (number | null)[], lowerIsBetter = false, neutral = false): ChartTitle {
  const grain = f.groupBy;
  const known = values.map((v, i) => ({ v, b: f.buckets[i] })).filter((x): x is { v: number; b: Frame['buckets'][number] } => x.v !== null);
  if (!known.length || known.every((x) => x.v === 0)) return { ruleId: 'chart.empty', vars: { metric, grain } };
  if (known.length === 1) return { ruleId: 'chart.single', vars: { metric, grain, unit, from: known[0].b.from, to: known[0].b.to, value: known[0].v } };
  const closed = known.filter((x) => !x.b.inProgress);
  if (closed.length === 1) return { ruleId: 'chart.onlyClosed', vars: { metric, grain, unit, from: closed[0].b.from, to: closed[0].b.to, value: closed[0].v } };
  const list = closed.length ? closed : known;
  if (list.every((x) => x.v === list[0].v)) return { ruleId: 'chart.flat', vars: { metric, grain, unit, value: list[0].v } };
  const best = list.reduce((a, x) => ((lowerIsBetter ? x.v < a.v : x.v > a.v) ? x : a));
  const worst = list.reduce((a, x) => ((lowerIsBetter ? x.v > a.v : x.v < a.v) ? x : a));
  const vars = { metric, grain, unit, bestFrom: best.b.from, bestTo: best.b.to, bestValue: best.v };
  if (neutral) return { ruleId: 'chart.peak', vars };
  if (best.v < 0) return { ruleId: 'chart.leastBad', vars };
  return { ruleId: 'chart.bestWorst', vars: { ...vars, lowerIsBetter: lowerIsBetter ? 'yes' : 'no', worstFrom: worst.b.from, worstTo: worst.b.to, worstValue: worst.v } };
}

export function mockMonths(): MonthsResponse {
  const first = firstDay();
  const today = todayMx();
  if (!first) return { firstDataDay: null, months: [] };
  const months: MonthsResponse['months'] = [];
  for (let m = monthOf(first); m <= monthOf(today); m = addMonths(m, 1)) {
    const r = sum(`${m}-01`, monthEnd(m) > today ? today : monthEnd(m));
    months.push({ month: m, netSalesCents: hide(r.net), orders: r.orders });
  }
  return { firstDataDay: first, months };
}

const FIXED_PER_DAY = 17100;

export function mockFinance(q: DashQuery): FinanceDashboardResponse {
  const f = frame(q);
  const sel: Sel = { line: q.line, setId: q.setId };
  const filtered = !!(q.line || q.setId);
  const has = f.compare.basis !== 'none';
  const figures = (from: string, to: string) => {
    const r = sum(from, to, sel);
    const gross = r.net - r.cogs;
    const contribution = gross - r.fee + r.ship;
    const fixed = f.first && to >= f.first ? spanDays(from < f.first ? f.first : from, to) * FIXED_PER_DAY : 0;
    return {
      ...r,
      netSales: r.net,
      grossProfit: gross,
      marginBps: ratioBps(gross, r.net),
      contribution,
      fixed,
      result: filtered ? null : contribution - fixed,
      avgTicket: r.orders ? Math.round((r.net + Math.round(r.ship / 2)) / r.orders) : null,
      paymentFee: r.fee,
      shipping: r.ship,
      fixedCosts: filtered ? null : fixed,
      resultBps: filtered ? null : ratioBps(contribution - fixed, r.net),
      purchasesPaid: r.paid,
    };
  };
  const cur = figures(q.from, q.to);
  const prev = figures(f.prev.from, f.prev.to);
  const p = <T>(v: T) => (has ? v : null);
  const metrics: FinanceMetric[] = ['netSales', 'grossProfit', 'marginBps', 'result', 'contribution', 'orders', 'avgTicket', 'pieces'];
  const buckets = bucketsOf<FinanceMetric>(f, metrics, (a, b) => figures(a, b), ['marginBps']);
  const chart = Object.fromEntries(metrics.map((m) => [m, chartTitle(f, m, m === 'marginBps' ? 'bps' : m === 'orders' || m === 'pieces' ? 'count' : 'cents', buckets.map((b) => b.values[m]))])) as Record<FinanceMetric, ChartTitle>;

  const keys = q.line ? SETS.map((s) => ({ key: s.id, label: s.name, sel: { line: q.line, setId: s.id } as Sel })) : LINES.map((l) => ({ key: l as string, label: null as string | null, sel: { line: l, setId: q.setId } as Sel }));
  let steps = keys.map((k) => ({ key: k.key, label: k.label, cents: sum(q.from, q.to, k.sel).net - sum(f.prev.from, f.prev.to, k.sel).net }));
  steps = steps.filter((s) => s.cents !== 0).sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents));
  if (q.line && steps.length > 3) {
    const rest = steps.slice(3).reduce((a, s) => a + s.cents, 0);
    steps = [...steps.slice(0, 3), { key: 'others', label: null, cents: rest }];
  }
  const total = cur.net - prev.net;
  const top = steps.find((s) => s.cents * total > 0);
  const mode = f.mode;
  const partial = f.compare.basis === 'partial' ? ('yes' as const) : ('no' as const);
  const delta = bps(cur.net, prev.net);
  const marginDiff = cur.marginBps !== null && prev.marginBps !== null ? cur.marginBps - prev.marginBps : null;
  const gross = cur.grossProfit - prev.grossProfit;
  const ordersEffect = has && prev.orders && cur.orders ? Math.round(((cur.orders - prev.orders) * prev.net) / prev.orders) : null;
  const ticketEffect = ordersEffect === null ? 0 : total - ordersEffect;
  const result = filtered ? cur.contribution : (cur.result ?? 0);

  const setNet = (id: string, a: string, b: string) => sum(a, b, { line: q.line, setId: id });
  const points = SETS.map((s) => {
    const r = setNet(s.id, q.from, q.to);
    return { setId: s.id, name: s.name, netSalesCents: r.net, marginBps: ratioBps(r.net - r.cogs, r.net), pieces: r.pieces };
  }).filter((x) => x.netSalesCents > 0);
  const products = [
    ['Caja de sobres', 'sealed', 14], ['PSA 10 Pikachu ex', 'graded', 12], ['Elite Trainer Box', 'sealed', 11], ['Pikachu ex', 'raw', 9], ['PSA 9 Umbreon VMAX', 'graded', 8], ['Mew ex', 'raw', 7], ['Paquete de sobres', 'sealed', 6],
  ]
    .filter(([, l]) => !q.line || l === q.line)
    .map(([name, line, share], i) => ({ key: `p${i}`, name: name as string, setName: SETS[i % 6].name, line: line as DashLine, pieces: Math.round((cur.pieces * (share as number)) / 400), netSalesCents: Math.round((cur.net * (share as number)) / 100), previousNetSalesCents: has ? Math.round((prev.net * ((share as number) - 2 + (i % 3))) / 100) : null }))
    .filter((x) => x.netSalesCents > 0);
  const returningBps = cur.orders ? 6800 : null;
  const newOrders = Math.round((cur.orders * 32) / 100);
  const prevNew = has ? Math.round((prev.orders * 38) / 100) : null;

  const matrix = matrixOf<FinanceMatrixKey>(f, ['netSales', 'grossProfit', 'marginBps', 'result', 'orders', 'avgTicket', 'purchasesPaid', 'cogs', 'paymentFee', 'shipping', 'fixedCosts', 'resultBps'], (a, b) => figures(a, b), ['marginBps', 'resultBps']);
  const setRows = SETS.map((s) => ({
    setId: s.id as string | null,
    name: s.name as string | null,
    values: f.months.map((m) => setNet(s.id, f.monthRange(m).from, f.monthRange(m).to).net),
    change: { previous: has ? setNet(s.id, f.prev.from, f.prev.to).net : null, deltaBps: has ? bps(setNet(s.id, q.from, q.to).net, setNet(s.id, f.prev.from, f.prev.to).net) : null },
  }));

  const waterfall: FinanceDashboardResponse['waterfall'] = [{ key: 'netSales', cents: cur.net, startCents: 0, endCents: cur.net }];
  let x = cur.net;
  for (const [key, cents] of [['cogs', -cur.cogs], ['paymentFee', -cur.fee], ['shipping', cur.ship], ...(filtered ? [] : [['fixedCosts', -cur.fixed]])] as ['cogs' | 'paymentFee' | 'shipping' | 'fixedCosts', number][]) {
    waterfall.push({ key, cents, startCents: x, endCents: x + cents });
    x += cents;
  }
  waterfall.push({ key: filtered ? 'contribution' : 'result', cents: x, startCents: 0, endCents: x });

  const lead: FinanceDashboardResponse['titles']['lead'] = !cur.net
    ? { ruleId: 'lead.empty', vars: {} }
    : !has || delta === null
      ? { ruleId: 'lead.noBase', vars: { cents: cur.net, orders: cur.orders } }
      : Math.abs(delta) < 100
        ? { ruleId: 'lead.same', vars: { cents: cur.net, orders: cur.orders, compare: mode, partial } }
        : { ruleId: delta > 0 ? 'lead.more' : 'lead.less', vars: { cents: cur.net, orders: cur.orders, deltaCents: Math.abs(total), deltaBps: Math.abs(delta), compare: mode, partial, ...(delta >= 90_000 ? { ratio: Math.round(delta / 1000) / 10 + 1 } : {}) } };
  const subVars = { grossProfitCents: cur.grossProfit, marginBps: cur.marginBps, belowMin: 'no' as const, minMarginBps: 0 };
  const sub: FinanceDashboardResponse['titles']['sub'] = !cur.net
    ? { ruleId: 'sub.empty', vars: {} }
    : !has
      ? { ruleId: 'sub.noBase', vars: subVars }
      : {
          ruleId: Math.abs(bps(cur.grossProfit, prev.grossProfit) ?? 0) < 100 ? 'sub.flat' : gross > 0 ? 'sub.up' : 'sub.down',
          vars: { ...subVars, deltaCents: Math.abs(gross), deltaBps: bps(cur.grossProfit, prev.grossProfit), margin: marginDiff === null ? 'none' : Math.abs(marginDiff) < 30 ? 'held' : marginDiff > 0 ? 'up' : 'down', marginDiffBps: marginDiff === null ? null : Math.abs(marginDiff) },
        };

  const hours = [];
  for (let weekday = 1; weekday <= 7; weekday++) for (let block = 0; block < 8; block++) hours.push({ weekday, block, orders: Math.round((cur.orders * [1, 0, 1, 3, 4, 5, 7, 6][block] * (weekday > 5 ? 130 : 100) * (60 + noise(weekday, block) * 80)) / 2_200_000) });

  return {
    period: f.period,
    compare: f.compare,
    filters: { line: q.line ?? 'all', setId: q.setId ?? null, setName: SETS.find((s) => s.id === q.setId)?.name ?? (q.setId ? 'Colección elegida' : null) },
    firstDataDay: f.first,
    figures: {
      netSalesCents: money(cur.net, p(prev.net)),
      grossProfitCents: money(cur.grossProfit, p(prev.grossProfit)),
      resultCents: filtered ? null : money(cur.result, p(prev.result)),
      contributionCents: money(cur.contribution, p(prev.contribution)),
      orders: count(cur.orders, p(prev.orders)),
      avgTicketCents: money(cur.avgTicket, p(prev.avgTicket)),
      pieces: count(cur.pieces, p(prev.pieces)),
      marginBps: { value: cur.marginBps, previous: p(prev.marginBps), diffBps: p(marginDiff) },
    },
    ticketBasis: filtered ? 'selection' : 'order',
    fixedCosts: { configured: 4, missingCount: 0, concepts: 4, labelKey: 'complete', label: 'complete', applied: !filtered },
    total: { grossSalesCents: cur.net, discountsCents: 0, refundsCents: 0, netSalesCents: cur.net, cogsCents: cur.cogs, grossProfitCents: cur.grossProfit, marginBps: cur.marginBps, sellingCosts: { paymentFeeCents: cur.fee, shippingResultCents: cur.ship }, contributionCents: cur.contribution, fixedCostsCents: filtered ? null : cur.fixed, resultCents: cur.result },
    buckets,
    salesBridge: has ? steps : [],
    ordersBridge: ordersEffect === null ? null : [{ key: 'orders', cents: ordersEffect }, { key: 'ticket', cents: ticketEffect }],
    waterfall,
    byLine: LINES.map((line) => {
      const a = sum(q.from, q.to, { line, setId: q.setId });
      const b = sum(f.prev.from, f.prev.to, { line, setId: q.setId });
      return { line, changeBps: chg(a.net, p(b.net)), grossProfitChangeBps: chg(a.net - a.cogs, p(b.net - b.cogs)), marginDiffBps: !b.net || !a.net || p(1) === null ? null : ratioBps(a.net - a.cogs, a.net)! - ratioBps(b.net - b.cogs, b.net)!, netSalesCents: a.net, grossProfitCents: a.net - a.cogs, marginBps: ratioBps(a.net - a.cogs, a.net), previous: { netSalesCents: p(b.net), grossProfitCents: p(b.net - b.cogs), marginBps: p(ratioBps(b.net - b.cogs, b.net)) }, series: f.buckets.map((k) => (k.beforeData ? null : sum(k.from, k.to, { line, setId: q.setId }).net)) };
    }),
    collections: { points, avgNetSalesCents: points.length ? Math.round(points.reduce((a, x2) => a + x2.netSalesCents, 0) / points.length) : null, avgMarginBps: ratioBps(cur.grossProfit, cur.net) },
    products: products.map((x) => ({ ...x, changeBps: chg(x.netSalesCents, x.previousNetSalesCents) })),
    hours,
    customers: { returningOrders: cur.orders - newOrders, newOrders, previousReturningOrders: prevNew === null ? null : prev.orders - prevNew, previousNewOrders: prevNew, returningBps, returningChangeBps: chg(cur.orders - newOrders, prevNew === null ? null : prev.orders - prevNew), newChangeBps: chg(newOrders, prevNew) },
    purchasesPaidCents: money(cur.paid, p(prev.paid)),
    matrix: { ...matrix, setRows },
    titles: {
      lead,
      sub,
      chart,
      bridge: !has ? { ruleId: 'bridge.noBase', vars: {} } : !top || Math.abs(delta ?? 0) < 100 ? { ruleId: 'bridge.flat', vars: { totalCents: Math.abs(total) } } : { ruleId: Math.abs(top.cents) <= Math.abs(total) ? 'bridge.partOf' : 'bridge.drives', vars: { direction: total >= 0 ? 'up' : 'down', key: top.key, label: top.label, stepCents: Math.abs(top.cents), totalCents: Math.abs(total), shareBps: Math.abs(top.cents) <= Math.abs(total) ? ratioBps(Math.abs(top.cents), Math.abs(total)) : null } },
      ordersBridge: ordersEffect === null ? { ruleId: 'ordersBridge.noBase', vars: {} } : Math.abs(delta ?? 0) < 100 ? { ruleId: 'ordersBridge.flat', vars: {} } : Math.abs(ordersEffect) >= Math.abs(ticketEffect) ? { ruleId: 'ordersBridge.byOrders', vars: { direction: ordersEffect >= 0 ? 'up' : 'down', ordersCents: ordersEffect, ticketCents: ticketEffect } } : { ruleId: 'ordersBridge.byTicket', vars: { direction: ticketEffect >= 0 ? 'up' : 'down', ordersCents: ordersEffect, ticketCents: ticketEffect } },
      waterfall: !cur.net ? { ruleId: 'waterfall.empty', vars: {} } : { ruleId: result >= 0 ? 'waterfall.keeps' : 'waterfall.loses', vars: { perHundredCents: Math.round((result * 10_000) / cur.net), resultCents: result, beforeFixed: filtered ? 'yes' : 'no' } },
      products: products.length ? { ruleId: 'products.top', vars: { name: products[0].name, line: products[0].line, pieces: products[0].pieces, netSalesCents: products[0].netSalesCents } } : { ruleId: 'products.empty', vars: {} },
      customers: cur.orders ? { ruleId: 'customers.returning', vars: { returningBps: returningBps!, returningOrders: cur.orders - newOrders, orders: cur.orders } } : { ruleId: 'customers.empty', vars: {} },
    },
    costMissingCount: 0,
    stripeFeeEstimatedOrders: 0,
    allocationMismatchOrders: 0,
  };
}

export function mockPurchases(q: DashQuery): PurchasesDashboardResponse {
  const f = frame(q);
  const sel: Sel = { line: q.line, setId: q.setId };
  const has = f.compare.basis !== 'none';
  const read = (a: string, b: string) => {
    const r = sum(a, b, sel);
    return { paid: r.paid, paidCredit: Math.round(r.paid / 8), pieces: r.bought, replenishPer100: r.cogs ? Math.round((r.paid * 10_000 * 55) / (r.cogs * 10)) : null };
  };
  const cur = read(q.from, q.to);
  const prev = read(f.prev.from, f.prev.to);
  const p = <T>(v: T) => (has ? v : null);
  const metrics = ['paid', 'paidCredit', 'pieces', 'replenishPer100'] as const;
  const buckets = bucketsOf<(typeof metrics)[number]>(f, [...metrics], read);
  const per = cur.replenishPer100;
  return {
    period: f.period,
    compare: f.compare,
    filters: { line: q.line ?? 'all', setId: q.setId ?? null, setName: SETS.find((s) => s.id === q.setId)?.name ?? null },
    firstDataDay: f.first,
    figures: { paidCents: money(cur.paid, p(prev.paid)), paidCreditCents: money(cur.paidCredit, p(prev.paidCredit)), pieces: count(cur.pieces, p(prev.pieces)), replenishPer100Cents: money(per, p(prev.replenishPer100)) },
    buckets,
    byLine: LINES.map((line) => ({ line, changeBps: chg(sum(q.from, q.to, { line, setId: q.setId }).paid, p(sum(f.prev.from, f.prev.to, { line, setId: q.setId }).paid)), paidCents: sum(q.from, q.to, { line, setId: q.setId }).paid, previousPaidCents: p(sum(f.prev.from, f.prev.to, { line, setId: q.setId }).paid), series: f.buckets.map((k) => (k.beforeData ? null : sum(k.from, k.to, { line, setId: q.setId }).paid)) })).filter((b) => b.paidCents || b.previousPaidCents),
    matrix: matrixOf<DashLine | 'total'>(f, [...LINES, 'total'], (a, b) => Object.fromEntries([...LINES.map((l) => [l, sum(a, b, { line: l, setId: q.setId }).paid]), ['total', sum(a, b, sel).paid]]) as Record<DashLine | 'total', number>),
    titles: {
      lead: per === null ? { ruleId: 'buy.empty', vars: {} } : { ruleId: per > 10_000 ? 'buy.over' : per < 10_000 ? 'buy.under' : 'buy.equal', vars: { perHundredCents: per } },
      chart: Object.fromEntries(metrics.map((m) => [m, chartTitle(f, m, m === 'pieces' ? 'count' : 'cents', buckets.map((b) => b.values[m]), false, true)])) as PurchasesDashboardResponse['titles']['chart'],
    },
    costMissingCount: 0,
  };
}

export function mockInventory(q: DashQuery): InventoryDashboardResponse {
  const f = frame(q);
  const op = operator();
  const has = f.compare.basis !== 'none';
  const BASE: Record<string, number> = { raw: 8_200_000, sealed: 9_600_000, graded: 6_100_000 };
  const value = (line: DashLine, at: string) => {
    if (!f.first || at < f.first || !BASE[line]) return 0;
    const m = dayIndex(at);
    const set = q.setId ? 18 : 100;
    return Math.round((BASE[line] * set * (70 + Math.max(0, m) / 14 + noise(Math.floor(m / 30), line.length) * 18)) / 10_000) * 1;
  };
  const lines: DashLine[] = q.line ? [q.line] : ['raw', 'sealed', 'graded'];
  const read = (_a: string, b: string) => {
    const cost = lines.reduce((s, l) => s + value(l, b), 0);
    const burn = sum(addDays(b, -89), b, { line: q.line, setId: q.setId }).cogs / 3;
    const pieces = Math.round(cost / 21_000);
    return { cost: op ? null : cost, pieces, stalePieces: Math.round((pieces * 25) / 100), monthsOfInventory: op || !burn ? null : Math.round((cost / burn) * 10) / 10 };
  };
  const cur = read(q.from, q.to);
  const prev = read(f.prev.from, f.prev.to);
  const p = <T>(v: T) => (has ? v : null);
  const metrics = ['cost', 'pieces', 'stalePieces', 'monthsOfInventory'] as const;
  const buckets = bucketsOf<(typeof metrics)[number]>(f, [...metrics], read);
  const staleCost = (v: number | null) => (v === null ? null : Math.round((v * 25) / 100));
  const ages: ['0-30' | '31-60' | '61-90' | '91-180' | '181+', number][] = [['0-30', 34], ['31-60', 24], ['61-90', 17], ['91-180', 16], ['181+', 9]];
  const delta = cur.cost !== null && prev.cost !== null ? bps(cur.cost, prev.cost) : bps(cur.pieces, prev.pieces);
  const unit = op ? 'count' : 'cents';
  const v = op ? cur.pieces : cur.cost!;
  const pv = op ? prev.pieces : prev.cost!;
  return {
    period: f.period,
    compare: f.compare,
    filters: { line: q.line ?? 'all', setId: q.setId ?? null, setName: SETS.find((s) => s.id === q.setId)?.name ?? null },
    firstDataDay: f.first,
    idleDays: 90,
    figures: {
      costCents: op ? null : money(cur.cost, p(prev.cost)),
      pieces: count(cur.pieces, p(prev.pieces)),
      stalePieces: count(cur.stalePieces, p(prev.stalePieces)),
      staleCostCents: op ? null : money(staleCost(cur.cost), p(staleCost(prev.cost))),
      staleBps: { value: ratioBps(cur.stalePieces, cur.pieces), previous: p(ratioBps(prev.stalePieces, prev.pieces)), diffBps: p(0) },
      monthsOfInventory: op ? null : { value: cur.monthsOfInventory, previous: p(prev.monthsOfInventory), diff: has && cur.monthsOfInventory !== null && prev.monthsOfInventory !== null ? Math.round((cur.monthsOfInventory - prev.monthsOfInventory) * 10) / 10 : null },
      saleValueCents: hide(Math.round(((cur.cost ?? 0) * 19) / 10)),
      potentialProfitCents: hide(Math.round(((cur.cost ?? 0) * 9) / 10)),
      pendingPriceCount: scenario() === 'empty' ? 0 : 37,
    },
    fewData: !!f.first && spanDays(f.first, q.to) < 90,
    buckets,
    byLine: lines.map((line) => ({
      line,
      costChangeBps: op ? null : chg(value(line, q.to), p(value(line, f.prev.to))),
      piecesChangeBps: chg(Math.round(value(line, q.to) / 21_000), p(Math.round(value(line, f.prev.to) / 21_000))),
      costCents: hide(value(line, q.to)),
      previousCostCents: hide(p(value(line, f.prev.to))),
      pieces: Math.round(value(line, q.to) / 21_000),
      previousPieces: p(Math.round(value(line, f.prev.to) / 21_000)),
      stalePieces: Math.round(value(line, q.to) / 84_000),
      monthsOfInventory: op ? null : Math.round((30 + noise(line.length) * 40)) / 10,
      costSeries: f.buckets.map((b) => (op || b.beforeData ? null : value(line, b.to))),
      pieceSeries: f.buckets.map((b) => (b.beforeData ? null : Math.round(value(line, b.to) / 21_000))),
    })),
    aging: { buckets: ages.map(([key, share]) => ({ key, pieces: Math.round((cur.pieces * share) / 100), costCents: hide(Math.round(((cur.cost ?? 0) * share) / 100)), valueCents: hide(Math.round(((cur.cost ?? 0) * share) / 55)) })) },
    accessoryUnits: f.first ? 214 : 0,
    excluded: ['accessory'],
    demand: op
      ? null
      : [['Umbreon VMAX', 14, 22], ['Mew ex 151', 11, 9], ['Charizard ex', 9, 31], ['Gengar VMAX', 6, 4], ['Rayquaza V', 5, 7]].map(([name, w, s], i) => ({ key: `d${i}`, kind: 'card' as const, cardId: `c${i}`, cardName: String(name), setName: SETS[i].name, finish: null, imageSmallUrl: null, signals: [{ kind: 'wishlist' as const, count: Number(w), unit: 'clientes' as const, windowDays: null }, { kind: 'search' as const, count: Number(s), unit: 'personas' as const, windowDays: 30 }], score: Number(w) * 2 + Number(s), lowSignal: false })),
    matrix: matrixOf<DashLine | 'total'>(f, [...lines, 'total'], (_a, b) => Object.fromEntries([...lines.map((l) => [l, op ? Math.round(value(l, b) / 21_000) : value(l, b)]), ['total', op ? read(_a, b).pieces : lines.reduce((s, l) => s + value(l, b), 0)]]) as Record<DashLine | 'total', number>),
    matrixUnit: unit,
    titles: {
      lead: !v ? { ruleId: 'inv.empty', vars: {} } : !has || delta === null ? { ruleId: 'inv.noBase', vars: { unit, value: v } } : { ruleId: Math.abs(delta) < 100 ? 'inv.same' : delta > 0 ? 'inv.more' : 'inv.less', vars: { unit, value: v, delta: Math.abs(v - pv), deltaBps: Math.abs(delta), compare: f.mode, partial: f.compare.basis === 'partial' ? 'yes' : 'no' } },
      chart: Object.fromEntries(metrics.map((m) => [m, op && (m === 'cost' || m === 'monthsOfInventory') ? null : chartTitle(f, m, m === 'cost' ? 'cents' : m === 'monthsOfInventory' ? 'months' : 'count', buckets.map((b) => b.values[m]), m === 'stalePieces' || m === 'monthsOfInventory', m === 'cost' || m === 'pieces')])) as InventoryDashboardResponse['titles']['chart'],
    },
    unexplainedPieces: 0,
    unavailableMonths: [],
    costMissingCount: 0,
  };
}

export function mockOperations(q: DashQuery): OperationsDashboardResponse {
  const f = frame(q);
  const op = operator();
  const has = f.compare.basis !== 'none';
  const read = (a: string, b: string) => {
    const r = sum(a, b);
    let hours = 0;
    let n = 0;
    for (let d = a; d <= b; d = addDays(d, 1)) {
      const o = day(d, {}).orders;
      if (!o) continue;
      hours += o * (26 + noise(dayIndex(d), 17) * 20 - Math.max(0, dayIndex(d)) / 90);
      n += o;
    }
    const out = r.orders ? r.orders - (noise(dayIndex(b), 19) < 0.5 ? Math.min(r.orders, Math.ceil(r.orders / 40)) : 0) : 0;
    return { shipmentsIn: r.orders, shipmentsOut: out, hoursToShip: n ? Math.round((hours / n) * 10) / 10 : null, shippingResult: op ? null : r.ship };
  };
  const cur = read(q.from, q.to);
  const prev = read(f.prev.from, f.prev.to);
  const p = <T>(v: T) => (has ? v : null);
  const metrics = ['shipmentsIn', 'shipmentsOut', 'hoursToShip', 'shippingResult'] as const;
  const buckets = bucketsOf<(typeof metrics)[number]>(f, [...metrics], read);
  const diff = cur.shipmentsIn - cur.shipmentsOut;
  const hoursDiff = cur.hoursToShip !== null && prev.hoursToShip !== null ? Math.round((cur.hoursToShip - prev.hoursToShip) * 10) / 10 : null;
  return {
    period: f.period,
    compare: f.compare,
    firstDataDay: f.first,
    figures: {
      shipmentsIn: count(cur.shipmentsIn, p(prev.shipmentsIn)),
      shipmentsOut: count(cur.shipmentsOut, p(prev.shipmentsOut)),
      hoursToShip: { value: cur.hoursToShip, previous: p(prev.hoursToShip), diff: p(hoursDiff), deltaBps: has && cur.hoursToShip !== null && prev.hoursToShip ? bps(cur.hoursToShip * 10, prev.hoursToShip * 10) : null },
      shippingResultCents: op ? null : money(cur.shippingResult, p(prev.shippingResult)),
    },
    buckets,
    matrix: matrixOf<(typeof metrics)[number]>(f, [...metrics], read),
    titles: {
      lead: !cur.shipmentsIn && !cur.shipmentsOut ? { ruleId: 'ops.empty', vars: {} } : { ruleId: diff > 0 ? 'ops.backlog' : 'ops.allOut', vars: { shipmentsIn: cur.shipmentsIn, shipmentsOut: cur.shipmentsOut, diff } },
      sub: op ? null : { ruleId: (cur.shippingResult ?? 0) >= 0 ? 'ship.pays' : 'ship.costs', vars: { cents: Math.abs(cur.shippingResult ?? 0) } },
      chart: Object.fromEntries(metrics.map((m) => [m, op && m === 'shippingResult' ? null : chartTitle(f, m, m === 'hoursToShip' ? 'hours' : m === 'shippingResult' ? 'cents' : 'count', buckets.map((b) => b.values[m]), m === 'hoursToShip')])) as OperationsDashboardResponse['titles']['chart'],
    },
  };
}

export function mockMarketing(q: DashQuery): MarketingDashboardResponse {
  const f = frame(q);
  const measured = scenario() !== 'noga4';
  const has = f.compare.basis !== 'none';
  const SHARE: Record<DashOrigin, number> = { instagram_organic: 31, instagram_paid: 22, google: 18, ai: 6, direct_other: 23 };
  const origin = q.origin ?? null;
  const read = (a: string, b: string, o: DashOrigin | null = origin) => {
    const orders = sum(a, b).orders;
    const visits = Math.round(orders * (22 + noise(dayIndex(b), 23) * 6));
    const share = o ? SHARE[o] : 100;
    return { visits: measured ? Math.round((visits * share) / 100) : null, conversion: measured && visits && !o ? ratioBps(Math.round((orders * 90) / 100), visits) : null, paidOrders: o ? Math.round((orders * share) / 100) : orders };
  };
  const cur = read(q.from, q.to);
  const prev = read(f.prev.from, f.prev.to);
  const total = read(q.from, q.to, null);
  const totalPrev = read(f.prev.from, f.prev.to, null);
  const p = <T>(v: T) => (has ? v : null);
  const metrics = ['visits', 'conversion', 'paidOrders'] as const;
  const buckets = bucketsOf<(typeof metrics)[number]>(f, [...metrics], (a, b) => read(a, b), ['conversion']);
  const delta = cur.visits !== null && prev.visits !== null ? bps(cur.visits, prev.visits) : null;
  const STEPS = [['sessions', 100], ['view_item', 58], ['add_to_cart', 17], ['begin_checkout', 8], ['purchase', 4]] as const;
  return {
    period: f.period,
    compare: f.compare,
    filters: { origin: origin ?? 'all' },
    firstDataDay: f.first,
    measured,
    measuredSince: measured ? f.first : null,
    processingFrom: addDays(f.today, -2),
    figures: { visits: count(cur.visits, p(prev.visits)), conversionBps: { value: cur.conversion, previous: p(prev.conversion), diffBps: has && cur.conversion !== null && prev.conversion !== null ? cur.conversion - prev.conversion : null }, paidOrders: count(cur.paidOrders, p(prev.paidOrders)) },
    buckets,
    funnel: STEPS.map(([step, share], i) => {
      const at = (v: number | null, sh: number) => (v === null ? null : Math.round((v * sh) / 100));
      const count = at(total.visits, share);
      const previous = p(at(totalPrev.visits, share));
      const before = i ? at(total.visits, STEPS[i - 1][1]) : null;
      return { step, count, previous, changeBps: chg(count, previous), passBps: count === null || !before ? null : ratioBps(count, before) };
    }),
    byOrigin: ORIGINS.map((o) => ({ origin: o, changeBps: chg(read(q.from, q.to, o).visits, p(read(f.prev.from, f.prev.to, o).visits)), paidOrdersChangeBps: chg(read(q.from, q.to, o).paidOrders, p(read(f.prev.from, f.prev.to, o).paidOrders)), visits: read(q.from, q.to, o).visits, previousVisits: p(read(f.prev.from, f.prev.to, o).visits), paidOrders: read(q.from, q.to, o).paidOrders, previousPaidOrders: p(read(f.prev.from, f.prev.to, o).paidOrders), series: f.buckets.map((b) => read(b.from, b.to, o).visits) })),
    matrix: matrixOf<(typeof metrics)[number]>(f, [...metrics], (a, b) => read(a, b), ['conversion']),
    titles: {
      lead: !measured ? { ruleId: 'mkt.unmeasured', vars: {} } : !cur.visits ? { ruleId: 'mkt.empty', vars: {} } : delta === null ? { ruleId: 'mkt.noBase', vars: { visits: cur.visits } } : { ruleId: Math.abs(delta) < 100 ? 'mkt.same' : delta > 0 ? 'mkt.more' : 'mkt.less', vars: { visits: cur.visits, delta: Math.abs(cur.visits - (prev.visits ?? 0)), deltaBps: Math.abs(delta), compare: f.mode, partial: f.compare.basis === 'partial' ? 'yes' : 'no' } },
      chart: Object.fromEntries(metrics.map((m) => [m, chartTitle(f, m, m === 'conversion' ? 'bps' : 'count', buckets.map((b) => b.values[m]))])) as MarketingDashboardResponse['titles']['chart'],
    },
  };
}

/** Archivo de ejemplo: solo dice qué se pidió (el libro real lo arma el servidor). */
export function mockExport(q: ExportQuery): BlobResponse {
  if (scenario() === 'exportfail') throw new Error('mock');
  if (scenario() === 'exportbusy') throw new ApiClientError(429, { code: 'EXPORT_IN_PROGRESS', message: 'mock', details: { retryAfterSeconds: 3 } });
  return { blob: new Blob([JSON.stringify(q)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename: `tcghunt-${q.report === 'all' ? 'todos' : q.report}-${q.from}_${q.to}.xlsx` };
}
