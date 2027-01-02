/**
 * headline.ts — 💰 §REPORTES-A (API_CONTRACT_REPORTES_A §2): `buildHeadline(area, inputs, settings)`, FUNCIÓN PURA.
 * Sin reloj, azar, red ni IA: mismo input ⇒ mismo resultado. Las reglas son fijas (la primera que se cumpla); los umbrales
 * (`attentionBps` U, `marginDropBps` M, `minMarginBps`, `idleDays`) llegan en `settings` y NUNCA se escriben aquí.
 * Los `inputs` son las MISMAS lecturas de la pantalla ya normalizadas por `headline.service.ts` (un `Delta` = valor, anterior y
 * `deltaBps` ya redondeado). El servidor decide qué ve cada rol: este módulo no sabe de roles (el servicio no le pasa dinero al operador).
 */
import { bpsOf } from '../pnl-allocation';

export const HEADLINE_AREAS = ['junta', 'finanzas', 'ventas', 'compras', 'inventario', 'operacion', 'marketing'] as const;
export type HeadlineArea = (typeof HEADLINE_AREAS)[number];
export type FigureLabel = 'good' | 'flat' | 'attention' | 'noCompare' | 'snapshot' | 'info' | 'aboveGoal' | 'belowGoal' | 'belowMinMargin';
export type ValueKind = 'cents' | 'count' | 'bps' | 'days';

export interface HeadlineSettings {
  attentionBps: number;
  marginDropBps: number;
  minMarginBps: number | null;
  idleDays: number;
}

/** Una cifra con su comparación ya calculada por el servidor (`deltaBps` redondeado, `null` = «—»). */
export interface DeltaIn {
  value: number;
  previous: number | null;
  deltaBps: number | null;
}
export interface PeriodIn {
  basis: 'complete' | 'partial' | 'none';
  dataSince: string | null;
  /** `kind` EFECTIVO del periodo (`month|quarter|…|span|week`): el front elige el rótulo `compare.*`. */
  kind: string;
  clamped: boolean;
  toDate: boolean;
}
export interface LineIn {
  line: string;
  netSalesCents: number;
  contributionCents: number;
  /** Margen bruto de la línea (`null` si no vendió). */
  marginBps: number | null;
  /** Δ de la contribución contra el tramo anterior (centavos) o `null` sin base. */
  contributionDeltaCents: number | null;
}
export interface OpsIn {
  toReplaceOverdue: number;
  stuckRefunds: number;
  /** Días de la solicitud vencida más vieja, o `null`. */
  oldestOverdueDays: number | null;
}
export interface GoalIn {
  monthlyCents: number;
  targetCents: number;
}

export interface PnlHeadlineIn {
  period: PeriodIn | null;
  netSales: DeltaIn;
  grossProfit: DeltaIn;
  result: DeltaIn;
  /** `true` si `result` ya descuenta gastos fijos (`fixedCosts.configured > 0`). */
  resultAfterFixed: boolean;
  marginBps: number | null;
  previousMarginBps: number | null;
  lines: LineIn[];
  ops: OpsIn | null;
  goal: GoalIn | null;
}
export interface VentasHeadlineIn extends PnlHeadlineIn {
  orders: DeltaIn;
  avgTicket: DeltaIn;
  refunds: DeltaIn;
}
export interface ComprasHeadlineIn {
  period: PeriodIn | null;
  paid: DeltaIn;
  profit: DeltaIn;
  recoveredBps: DeltaIn;
  retainedFee: DeltaIn;
  /** `retainedFeeCents − guideCostCents` del periodo (el signo decide `guidesPay`/`guidesCost`). */
  guideMarginCents: number;
}
export interface InventarioHeadlineIn {
  atReferenceCents: number;
  atCostCents: number;
  pendingPriceCount: number;
  /** `null` = ninguna pieza tiene precio. */
  potentialCents: number | null;
  custodyCents: number;
  idle: { days: number; pieces: number; costCents: number; shareBps: number | null };
}
export interface OperacionHeadlineIn {
  toReplaceOverdue: number;
  ship: number;
  vault: number;
  stuckRefunds: number;
  oldestOverdueDays: number | null;
}
export interface MarketingHeadlineIn {
  period: PeriodIn | null;
  /** `false` ⇒ el panel no midió (GA4 sin encender): el titular no lleva cifra (`noData`). */
  measured?: boolean;
  visitors: DeltaIn;
  igSessions: DeltaIn;
  carts: DeltaIn;
  orders: DeltaIn;
  /** Pasos del embudo en orden (`null` = no medido). */
  funnel: { step: string; value: number | null }[];
}

export type HeadlineInputs = {
  junta: PnlHeadlineIn;
  finanzas: PnlHeadlineIn;
  ventas: VentasHeadlineIn;
  compras: ComprasHeadlineIn;
  inventario: InventarioHeadlineIn;
  operacion: OperacionHeadlineIn;
  marketing: MarketingHeadlineIn;
};

export interface HeadlineItem {
  ruleId: string;
  vars: Record<string, number | string | boolean | null>;
}
export interface HeadlineOut {
  headline: HeadlineItem | null;
  supporting: HeadlineItem[];
  figures: Record<string, { valueKind: ValueKind; label: FigureLabel }>;
  goal: { monthlyCents: number; targetCents: number; progressCents: number; progressBps: number | null } | null;
}

// ─────────────────────────────── etiquetas ───────────────────────────────

type Direction = 'upGood' | 'upBad' | 'snapshot' | 'info';

/** Etiqueta de una cifra (§2 «Etiquetas»). `ef = −Δ` si subir es malo; si no `ef = Δ`. */
export function labelOf(dir: Direction, deltaBps: number | null, basis: PeriodIn['basis'] | null, s: Pick<HeadlineSettings, 'attentionBps'>): FigureLabel {
  if (dir === 'snapshot') return 'snapshot';
  if (dir === 'info') return 'info';
  if (basis === null || basis === 'none' || deltaBps === null) return 'noCompare';
  const ef = dir === 'upBad' ? -deltaBps : deltaBps;
  if (ef >= 0) return 'good';
  if (ef <= -s.attentionBps) return 'attention';
  return 'flat';
}

/** Etiqueta del margen: caída ≥ M `attention`, menor `flat`, ≥ 0 `good`; `marginBps < minMarginBps` gana (`belowMinMargin`). */
export function marginLabel(marginBps: number | null, previousMarginBps: number | null, basis: PeriodIn['basis'] | null, s: Pick<HeadlineSettings, 'marginDropBps' | 'minMarginBps'>): FigureLabel {
  if (marginBps !== null && s.minMarginBps !== null && marginBps < s.minMarginBps) return 'belowMinMargin';
  if (basis === null || basis === 'none' || marginBps === null || previousMarginBps === null) return 'noCompare';
  const diff = marginBps - previousMarginBps;
  if (diff <= -s.marginDropBps) return 'attention';
  return diff < 0 ? 'flat' : 'good';
}

// ─────────────────────────────── titular ───────────────────────────────

/** Redondeo «alejándose del cero» (−2.5 ⇒ −3). */
export const roundHalfAway = (x: number): number => (x < 0 ? -Math.round(-x) : Math.round(x));

const noBaseItem = (value: number, valueKind: ValueKind, period: PeriodIn | null): HeadlineItem => ({
  ruleId: 'noBase',
  vars: { value, valueKind, periodKind: period?.kind ?? null },
});

/** Reglas 1, 3, 4, 5 (y la 2 si `pnl`) sobre la cifra principal. */
function mainRule(
  primary: DeltaIn,
  valueKind: ValueKind,
  period: PeriodIn | null,
  s: HeadlineSettings,
  pnl: { marginBps: number | null; previousMarginBps: number | null } | null,
): HeadlineItem {
  const d = primary.deltaBps;
  if (period === null || period.basis === 'none' || d === null) return noBaseItem(primary.value, valueKind, period);
  const vars = { value: primary.value, valueKind, deltaBps: d, previousKind: period.kind, clamped: period.clamped, toDate: period.toDate };
  if (pnl && d >= 0 && pnl.marginBps !== null && pnl.previousMarginBps !== null && pnl.marginBps - pnl.previousMarginBps <= -s.marginDropBps) {
    return { ruleId: 'moreButLessMargin', vars };
  }
  if (d >= s.attentionBps) return { ruleId: 'up', vars };
  if (d <= -s.attentionBps) return { ruleId: 'down', vars };
  return { ruleId: 'flat', vars };
}

function partialNote(period: PeriodIn | null): HeadlineItem[] {
  return period && period.basis === 'partial' ? [{ ruleId: 'partialNote', vars: { since: period.dataSince } }] : [];
}

function opsSupport(ops: OpsIn | null): HeadlineItem[] {
  if (!ops || (ops.toReplaceOverdue <= 0 && ops.stuckRefunds <= 0)) return [];
  return [{ ruleId: 'ops', vars: { toReplaceOverdue: ops.toReplaceOverdue, stuckRefunds: ops.stuckRefunds } }];
}

/** `topLine` (mayor contribución + menor margen) y `lineDown` (la línea cuyo resultado más baja). */
function lineSupport(lines: LineIn[], netSalesTotal: number): HeadlineItem[] {
  const sold = lines.filter((l) => l.netSalesCents > 0);
  const out: HeadlineItem[] = [];
  if (sold.length > 0) {
    // Desempate determinista: por contribución desc, luego nombre de línea asc.
    const top = [...sold].sort((a, b) => b.contributionCents - a.contributionCents || a.line.localeCompare(b.line))[0];
    const low = [...sold].filter((l) => l.marginBps !== null).sort((a, b) => (a.marginBps as number) - (b.marginBps as number) || a.line.localeCompare(b.line))[0] ?? null;
    out.push({
      ruleId: 'topLine',
      vars: {
        line: top.line,
        shareBps: netSalesTotal > 0 ? bpsOf(top.netSalesCents, netSalesTotal) : null,
        marginBps: top.marginBps,
        lowLine: low && low.line !== top.line ? low.line : null,
        lowMarginBps: low && low.line !== top.line ? low.marginBps : null,
      },
    });
  }
  const down = lines
    .filter((l) => l.contributionDeltaCents !== null && l.contributionDeltaCents < 0)
    .sort((a, b) => (a.contributionDeltaCents as number) - (b.contributionDeltaCents as number) || a.line.localeCompare(b.line))[0];
  if (down) out.push({ ruleId: 'lineDown', vars: { line: down.line, deltaCents: down.contributionDeltaCents } });
  return out;
}

export function buildHeadline<A extends HeadlineArea>(area: A, inputs: HeadlineInputs[A], settings: HeadlineSettings): HeadlineOut {
  switch (area) {
    case 'junta':
    case 'finanzas':
    case 'ventas':
      return pnlHeadline(area, inputs as VentasHeadlineIn, settings);
    case 'compras':
      return comprasHeadline(inputs as ComprasHeadlineIn, settings);
    case 'inventario':
      return inventarioHeadline(inputs as InventarioHeadlineIn);
    case 'operacion':
      return operacionHeadline(inputs as OperacionHeadlineIn);
    case 'marketing':
      return marketingHeadline(inputs as MarketingHeadlineIn, settings);
    default:
      throw new Error(`unknown area: ${String(area)}`);
  }
}

function pnlHeadline(area: 'junta' | 'finanzas' | 'ventas', inp: PnlHeadlineIn | VentasHeadlineIn, s: HeadlineSettings): HeadlineOut {
  const basis = inp.period?.basis ?? null;
  const headline = mainRule(inp.netSales, 'cents', inp.period, s, { marginBps: inp.marginBps, previousMarginBps: inp.previousMarginBps });
  const first: HeadlineItem[] = [];
  if (area === 'finanzas' && inp.netSales.value > 0) {
    first.push({ ruleId: 'perHundred', vars: { x: roundHalfAway(bpsOf(inp.result.value, inp.netSales.value) / 100), afterFixed: inp.resultAfterFixed } });
  }
  if (area === 'ventas') {
    const v = inp as VentasHeadlineIn;
    if (v.orders.deltaBps !== null && basis !== 'none' && v.orders.deltaBps >= s.attentionBps) first.push({ ruleId: 'moreOrders', vars: { deltaBps: v.orders.deltaBps } });
    if (v.avgTicket.deltaBps !== null && basis !== 'none' && v.avgTicket.deltaBps >= s.attentionBps) first.push({ ruleId: 'higherTicket', vars: { deltaBps: v.avgTicket.deltaBps } });
  }
  const supporting = [...first, ...lineSupport(inp.lines, inp.netSales.value), ...opsSupport(inp.ops)].slice(0, 2).concat(partialNote(inp.period));
  const figures: HeadlineOut['figures'] = {};
  const lab = (dir: Direction, d: DeltaIn) => labelOf(dir, d.deltaBps, basis, s);
  let netLabel: FigureLabel = lab('upGood', inp.netSales);
  const goal = inp.goal ? { monthlyCents: inp.goal.monthlyCents, targetCents: inp.goal.targetCents, progressCents: inp.netSales.value, progressBps: inp.goal.targetCents > 0 ? bpsOf(inp.netSales.value, inp.goal.targetCents) : null } : null;
  if (goal) netLabel = goal.progressCents >= goal.targetCents ? 'aboveGoal' : 'belowGoal';
  figures.netSalesCents = { valueKind: 'cents', label: netLabel };
  if (area === 'ventas') {
    const v = inp as VentasHeadlineIn;
    figures.orders = { valueKind: 'count', label: lab('upGood', v.orders) };
    figures.avgTicketCents = { valueKind: 'cents', label: lab('upGood', v.avgTicket) };
    figures.refundsCents = { valueKind: 'cents', label: lab('upBad', v.refunds) };
  } else {
    figures.grossProfitCents = { valueKind: 'cents', label: lab('upGood', inp.grossProfit) };
    figures.marginBps = { valueKind: 'bps', label: marginLabel(inp.marginBps, inp.previousMarginBps, basis, s) };
    figures.resultCents = { valueKind: 'cents', label: lab('upGood', inp.result) };
  }
  return { headline, supporting, figures, goal };
}

function comprasHeadline(inp: ComprasHeadlineIn, s: HeadlineSettings): HeadlineOut {
  const basis = inp.period?.basis ?? null;
  const headline = mainRule(inp.paid, 'cents', inp.period, s, null);
  // «Las guías se pagan solas» solo con compras en el periodo (sin ellas no hay nada que pagar: no se dice «$0.00 de sobra»).
  const guideItem: HeadlineItem[] = inp.paid.value > 0 || inp.guideMarginCents < 0 ? [{ ruleId: inp.guideMarginCents >= 0 ? 'guidesPay' : 'guidesCost', vars: { guideMarginCents: inp.guideMarginCents } }] : [];
  const supporting = guideItem.concat(partialNote(inp.period));
  return {
    headline,
    supporting,
    figures: {
      paidCents: { valueKind: 'cents', label: 'info' },
      retainedFeeCents: { valueKind: 'cents', label: labelOf('upGood', inp.retainedFee.deltaBps, basis, s) },
      profitCents: { valueKind: 'cents', label: labelOf('upGood', inp.profit.deltaBps, basis, s) },
      recoveredBps: { valueKind: 'bps', label: labelOf('upGood', inp.recoveredBps.deltaBps, basis, s) },
    },
    goal: null,
  };
}

function inventarioHeadline(inp: InventarioHeadlineIn): HeadlineOut {
  const supporting: HeadlineItem[] = inp.idle.pieces > 0 ? [{ ruleId: 'idle', vars: { idleDays: inp.idle.days, pieces: inp.idle.pieces, costCents: inp.idle.costCents, shareBps: inp.idle.shareBps } }] : [];
  const snap = (valueKind: ValueKind) => ({ valueKind, label: 'snapshot' as const });
  return {
    headline: { ruleId: 'stock', vars: { atReferenceCents: inp.atReferenceCents, atCostCents: inp.atCostCents, pendingPriceCount: inp.pendingPriceCount } },
    supporting,
    figures: {
      atReferenceCents: snap('cents'),
      atCostCents: snap('cents'),
      pendingPriceCount: snap('count'),
      potentialCents: snap('cents'),
      custodyCents: snap('cents'),
      idleCostCents: snap('cents'),
    },
    goal: null,
  };
}

function operacionHeadline(inp: OperacionHeadlineIn): HeadlineOut {
  const overdue = inp.toReplaceOverdue > 0;
  const snap = (valueKind: ValueKind) => ({ valueKind, label: 'snapshot' as const });
  return {
    headline: overdue ? { ruleId: 'opsOverdue', vars: { n: inp.toReplaceOverdue, days: inp.oldestOverdueDays } } : { ruleId: 'opsClear', vars: {} },
    supporting: inp.stuckRefunds > 0 ? [{ ruleId: 'ops', vars: { toReplaceOverdue: inp.toReplaceOverdue, stuckRefunds: inp.stuckRefunds } }] : [],
    figures: { toReplaceOverdue: snap('count'), ship: snap('count'), vault: snap('count'), stuckRefunds: snap('count'), oldestOverdueDays: snap('days') },
    goal: null,
  };
}

function marketingHeadline(inp: MarketingHeadlineIn, s: HeadlineSettings): HeadlineOut {
  const basis = inp.period?.basis ?? null;
  if (inp.measured === false) return { headline: { ruleId: 'notMeasured', vars: {} }, supporting: [], figures: {}, goal: null };
  const headline = mainRule(inp.visitors, 'count', inp.period, s, null);
  // Paso con mayor caída del embudo (pasos consecutivos medidos con anterior > 0); empate ⇒ el primero.
  let worst: { fromStep: string; toStep: string; lostBps: number } | null = null;
  for (let i = 1; i < inp.funnel.length; i++) {
    const a = inp.funnel[i - 1];
    const b = inp.funnel[i];
    if (a.value === null || b.value === null || a.value <= 0) continue;
    const lost = bpsOf(Math.max(a.value - b.value, 0), a.value);
    if (worst === null || lost > worst.lostBps) worst = { fromStep: a.step, toStep: b.step, lostBps: lost };
  }
  const supporting = (worst ? [{ ruleId: 'funnelDrop', vars: { ...worst } } as HeadlineItem] : []).concat(partialNote(inp.period));
  const lab = (d: DeltaIn) => labelOf('upGood', d.deltaBps, basis, s);
  return {
    headline,
    supporting,
    figures: { visitors: { valueKind: 'count', label: lab(inp.visitors) }, igSessions: { valueKind: 'count', label: lab(inp.igSessions) }, carts: { valueKind: 'count', label: lab(inp.carts) }, orders: { valueKind: 'count', label: lab(inp.orders) } },
    goal: null,
  };
}

/** Meta prorrateada del periodo: Σ por mes civil MX de `goal × días del periodo en el mes / días del mes` (prorrateo exacto por día). */
export { prorateRange as goalTargetCents } from './proration';
