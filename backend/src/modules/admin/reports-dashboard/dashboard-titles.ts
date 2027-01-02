/**
 * dashboard-titles.ts — §REPORTES-TABLERO §4: las conclusiones las decide el servidor (`ruleId` + `vars`). Funciones PURAS;
 * «la primera regla que aplica». Empates: gana el más antiguo. El cubo en curso no compite por mejor/peor.
 */
import { bpsOf } from '../pnl-allocation';
import { round1 } from './dashboard-period';
import type {
  BridgeTitle,
  BuyTitle,
  ChartTitle,
  CustomersTitle,
  DashBasis,
  DashCompare,
  DashLine,
  Flag,
  Grain,
  InventoryLeadTitle,
  LeadTitle,
  MarketingLeadTitle,
  OpsTitle,
  OrdersBridgeTitle,
  ProductsTitle,
  ShipTitle,
  SubTitle,
  Unit,
  WaterfallTitle,
} from './dashboard.types';

const flag = (b: boolean): Flag => (b ? 'yes' : 'no');
/** |Δ| < 1 % del anterior. */
const isSame = (cur: number, prev: number) => cur === prev || (prev !== 0 && Math.abs(cur - prev) * 100 < Math.abs(prev));
/** Variación en bps (valor absoluto) o `null` si el anterior es 0. */
const absBps = (cur: number, prev: number): number | null => (prev === 0 ? null : bpsOf(Math.abs(cur - prev), Math.abs(prev)));

export function leadTitle(a: { cents: number; previousCents: number | null; orders: number; previousOrders: number | null; compare: DashCompare; basis: DashBasis }): LeadTitle {
  if (a.orders === 0 && a.cents === 0 && !a.previousCents) return { ruleId: 'lead.empty', vars: {} };
  const prev = a.previousCents;
  if (a.basis === 'none' || prev === null || (prev === 0 && a.cents === 0)) return { ruleId: 'lead.noBase', vars: { cents: a.cents, orders: a.orders } };
  const partial = flag(a.basis === 'partial');
  if (isSame(a.cents, prev)) return { ruleId: 'lead.same', vars: { cents: a.cents, orders: a.orders, compare: a.compare, partial } };
  const deltaBps = absBps(a.cents, prev);
  const ratio = deltaBps !== null && deltaBps >= 90000 && prev > 0 && a.cents > prev ? { ratio: round1(a.cents / prev) } : {};
  return {
    ruleId: a.cents > prev ? 'lead.more' : 'lead.less',
    vars: { cents: a.cents, orders: a.orders, deltaCents: Math.abs(a.cents - prev), deltaBps, compare: a.compare, partial, ...ratio },
  };
}

export function subTitle(a: {
  empty: boolean;
  grossProfitCents: number;
  previousGrossProfitCents: number | null;
  marginBps: number | null;
  previousMarginBps: number | null;
  minMarginBps: number | null;
  basis: DashBasis;
}): SubTitle {
  if (a.empty) return { ruleId: 'sub.empty', vars: {} };
  const minMarginBps = a.minMarginBps ?? 0;
  const belowMin = flag(a.minMarginBps !== null && a.marginBps !== null && a.marginBps < a.minMarginBps);
  const prev = a.previousGrossProfitCents;
  if (a.basis === 'none' || prev === null) return { ruleId: 'sub.noBase', vars: { grossProfitCents: a.grossProfitCents, marginBps: a.marginBps, belowMin, minMarginBps } };
  const cur = a.grossProfitCents;
  const diff = a.marginBps !== null && a.previousMarginBps !== null ? a.marginBps - a.previousMarginBps : null;
  const margin = diff === null ? 'none' : Math.abs(diff) < 30 ? 'held' : diff > 0 ? 'up' : 'down';
  return {
    ruleId: isSame(cur, prev) ? 'sub.flat' : cur > prev ? 'sub.up' : 'sub.down',
    vars: {
      grossProfitCents: cur,
      deltaCents: Math.abs(cur - prev),
      deltaBps: absBps(cur, prev),
      marginBps: a.marginBps,
      margin,
      marginDiffBps: diff === null ? null : Math.abs(diff),
      belowMin,
      minMarginBps,
    },
  };
}

export interface ChartPoint {
  from: string;
  to: string;
  inProgress: boolean;
  /** `null` = antes del primer dato / no disponible. */
  value: number | null;
}
export interface ChartOpts {
  metric: string;
  grain: Grain;
  unit: Unit;
  lowerIsBetter?: boolean;
  /** Métrica sin «mejor/peor» (compras, inventario a costo, envíos). */
  neutral?: boolean;
}

export function chartTitle(points: readonly ChartPoint[], o: ChartOpts): ChartTitle {
  const { metric, grain, unit } = o;
  const all = points.filter((p): p is ChartPoint & { value: number } => p.value !== null);
  if (all.length === 0 || all.every((p) => p.value === 0)) return { ruleId: 'chart.empty', vars: { metric, grain } };
  const one = (p: ChartPoint & { value: number }) => ({ metric, grain, unit, from: p.from, to: p.to, value: p.value });
  if (all.length === 1) return { ruleId: 'chart.single', vars: one(all[0]) };
  const closed = all.filter((p) => !p.inProgress);
  if (closed.length >= 2 && closed.every((p) => p.value === closed[0].value)) return { ruleId: 'chart.flat', vars: { metric, grain, unit, value: closed[0].value } };
  if (closed.length === 1) return { ruleId: 'chart.onlyClosed', vars: one(closed[0]) };
  const pool = closed.length ? closed : all;
  const lower = o.lowerIsBetter === true;
  // Comparación estricta recorriendo en orden ⇒ en empate gana el más antiguo.
  const pick = (better: (a: number, b: number) => boolean) => pool.reduce((best, p) => (better(p.value, best.value) ? p : best));
  const best = pick(lower ? (a, b) => a < b : (a, b) => a > b);
  const bestVars = { metric, grain, unit, bestFrom: best.from, bestTo: best.to, bestValue: best.value };
  if (!lower && best.value < 0) return { ruleId: 'chart.leastBad', vars: bestVars };
  if (o.neutral) return { ruleId: 'chart.peak', vars: bestVars };
  const worst = pick(lower ? (a, b) => a > b : (a, b) => a < b);
  return { ruleId: 'chart.bestWorst', vars: { ...bestVars, lowerIsBetter: flag(lower), worstFrom: worst.from, worstTo: worst.to, worstValue: worst.value } };
}

/** `steps` = los pasos del puente (Σ = Δ). */
export function bridgeTitle(a: { basis: DashBasis; previousCents: number | null; cents: number; steps: readonly { key: string; label: string | null; cents: number }[] }): BridgeTitle {
  if (a.basis === 'none' || a.previousCents === null) return { ruleId: 'bridge.noBase', vars: {} };
  const delta = a.cents - a.previousCents;
  if (isSame(a.cents, a.previousCents)) return { ruleId: 'bridge.flat', vars: { totalCents: Math.abs(delta) } };
  let top: { key: string; label: string | null; cents: number } | null = null;
  for (const s of a.steps) if (Math.sign(s.cents) === Math.sign(delta) && (!top || Math.abs(s.cents) > Math.abs(top.cents))) top = s;
  if (!top) return { ruleId: 'bridge.flat', vars: { totalCents: Math.abs(delta) } };
  const part = Math.abs(top.cents) <= Math.abs(delta);
  return {
    ruleId: part ? 'bridge.partOf' : 'bridge.drives',
    vars: {
      direction: delta > 0 ? 'up' : 'down',
      key: top.key,
      label: top.label,
      stepCents: Math.abs(top.cents),
      totalCents: Math.abs(delta),
      shareBps: part ? bpsOf(Math.abs(top.cents), Math.abs(delta)) : null,
    },
  };
}

/** `round_half_away((N1−N0)·S0/N0)` en BigInt; `ticket` = el resto ⇒ el puente cierra siempre. `null` con N0 = 0 o N1 = 0. */
export function ordersBridgeOf(s0: number, n0: number, s1: number, n1: number): { key: 'orders' | 'ticket'; cents: number }[] | null {
  if (n0 === 0 || n1 === 0) return null;
  const num = BigInt(n1 - n0) * BigInt(s0);
  const den = BigInt(n0);
  const abs = num < 0n ? -num : num;
  const q = (2n * abs + den) / (2n * den);
  const orders = Number(num < 0n ? -q : q);
  return [
    { key: 'orders', cents: orders },
    { key: 'ticket', cents: s1 - s0 - orders },
  ];
}

export function ordersBridgeTitle(bridge: { key: string; cents: number }[] | null, previousCents: number | null, cents: number): OrdersBridgeTitle {
  if (bridge === null || previousCents === null) return { ruleId: 'ordersBridge.noBase', vars: {} };
  if (isSame(cents, previousCents)) return { ruleId: 'ordersBridge.flat', vars: {} };
  const [o, t] = bridge;
  const byOrders = Math.abs(o.cents) >= Math.abs(t.cents);
  return {
    ruleId: byOrders ? 'ordersBridge.byOrders' : 'ordersBridge.byTicket',
    vars: { direction: (byOrders ? o : t).cents >= 0 ? 'up' : 'down', ordersCents: o.cents, ticketCents: t.cents },
  };
}

export function waterfallTitle(a: { netSalesCents: number; resultCents: number; filtered: boolean }): WaterfallTitle {
  if (a.netSalesCents <= 0) return { ruleId: 'waterfall.empty', vars: {} };
  // De cada $100 (10 000 centavos): centavos = puntos base.
  const vars = { perHundredCents: bpsOf(Math.abs(a.resultCents), a.netSalesCents), resultCents: a.resultCents, beforeFixed: flag(a.filtered) };
  return { ruleId: a.resultCents >= 0 ? 'waterfall.keeps' : 'waterfall.loses', vars };
}

export function productsTitle(products: readonly { name: string; line: DashLine; pieces: number; netSalesCents: number }[]): ProductsTitle {
  const p = products[0];
  if (!p) return { ruleId: 'products.empty', vars: {} };
  return { ruleId: 'products.top', vars: { name: p.name, line: p.line, pieces: p.pieces, netSalesCents: p.netSalesCents } };
}

export function customersTitle(returningOrders: number, newOrders: number): CustomersTitle {
  const orders = returningOrders + newOrders;
  if (orders === 0) return { ruleId: 'customers.empty', vars: {} };
  return { ruleId: 'customers.returning', vars: { returningBps: bpsOf(returningOrders, orders), returningOrders, orders } };
}

export function buyTitle(perHundredCents: number | null): BuyTitle {
  if (perHundredCents === null) return { ruleId: 'buy.empty', vars: {} };
  const ruleId = perHundredCents > 10000 ? 'buy.over' : perHundredCents < 10000 ? 'buy.under' : 'buy.equal';
  return { ruleId, vars: { perHundredCents } };
}

export function opsTitle(shipmentsIn: number, shipmentsOut: number): OpsTitle {
  if (shipmentsIn === 0 && shipmentsOut === 0) return { ruleId: 'ops.empty', vars: {} };
  return { ruleId: shipmentsIn > shipmentsOut ? 'ops.backlog' : 'ops.allOut', vars: { shipmentsIn, shipmentsOut, diff: shipmentsIn - shipmentsOut } };
}

export function shipTitle(cents: number | null): ShipTitle | null {
  if (cents === null || cents === 0) return null;
  return { ruleId: cents > 0 ? 'ship.pays' : 'ship.costs', vars: { cents: Math.abs(cents) } };
}

export function inventoryLead(a: { unit: 'cents' | 'count'; value: number | null; previous: number | null; compare: DashCompare; basis: DashBasis }): InventoryLeadTitle {
  if (a.value === null || (a.value === 0 && !a.previous)) return { ruleId: 'inv.empty', vars: {} };
  if (a.basis === 'none' || a.previous === null) return { ruleId: 'inv.noBase', vars: { unit: a.unit, value: a.value } };
  const ruleId = isSame(a.value, a.previous) ? 'inv.same' : a.value > a.previous ? 'inv.more' : 'inv.less';
  return {
    ruleId,
    vars: { unit: a.unit, value: a.value, delta: Math.abs(a.value - a.previous), deltaBps: absBps(a.value, a.previous), compare: a.compare, partial: flag(a.basis === 'partial') },
  };
}

export function marketingLead(a: { measured: boolean; visits: number | null; previous: number | null; compare: DashCompare; basis: DashBasis }): MarketingLeadTitle {
  if (!a.measured || a.visits === null) return { ruleId: 'mkt.unmeasured', vars: {} };
  if (a.visits === 0 && !a.previous) return { ruleId: 'mkt.empty', vars: {} };
  if (a.basis === 'none' || a.previous === null) return { ruleId: 'mkt.noBase', vars: { visits: a.visits } };
  const ruleId = isSame(a.visits, a.previous) ? 'mkt.same' : a.visits > a.previous ? 'mkt.more' : 'mkt.less';
  return {
    ruleId,
    vars: { visits: a.visits, delta: Math.abs(a.visits - a.previous), deltaBps: absBps(a.visits, a.previous), compare: a.compare, partial: flag(a.basis === 'partial') },
  };
}
