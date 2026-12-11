import type { PeriodKind } from '@/types/contract';
import type { PnlColumnDTO } from '@/types/reports-pnl';
import type {
  AgingBucket,
  BuylistProfitDTO,
  BuylistSeriesDTO,
  FigureLabelKey,
  HeadlineDTO,
  HeadlineRuleDTO,
  InventoryAgingDTO,
  OperationsFlowDTO,
  PnlCumulativeSeriesDTO,
  ReportArea,
  ReportSettingsDTO,
  ReportSettingsPatch,
  ReportSettingsValues,
  ValueKind,
} from '@/types/reports-a';
import { JUNTA_SECTION_IDS } from '@/types/reports-a';
import { mockDelta, mockBasis, mockFirstDataDay, mockPreviousRange } from './period-compare';
import { mockPnlReport } from './pnl-lines';

/**
 * SERVIDOR FALSO de §REPORTES-A (`docs/API_CONTRACT_REPORTES_A.md`): mismas formas, reglas y validaciones del contrato, solo en
 * modo demo/pruebas. `buildHeadline` y las etiquetas viven AQUÍ (en el servidor real, en el backend): el navegador no las calcula.
 */
type Range = { from?: string; to?: string; kind?: PeriodKind };

export const MOCK_SETTINGS_DEFAULTS: ReportSettingsValues = {
  attentionBps: 500,
  marginDropBps: 100,
  minMarginBps: null,
  monthlyGoalCents: null,
  idleDays: 90,
  juntaSections: [...JUNTA_SECTION_IDS],
  rankingSize: 5,
};
let settings: ReportSettingsValues = { ...MOCK_SETTINGS_DEFAULTS };
let updatedAt: ReportSettingsDTO['updatedAt'] = {};
export function mockSettingsReset(): void {
  settings = { ...MOCK_SETTINGS_DEFAULTS, juntaSections: [...JUNTA_SECTION_IDS] };
  updatedAt = {};
}
export const mockReportSettings = (): ReportSettingsDTO => ({ settings: { ...settings }, defaults: { ...MOCK_SETTINGS_DEFAULTS }, updatedAt: { ...updatedAt } });

const int = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const RULES: Record<keyof ReportSettingsValues, (v: unknown) => boolean> = {
  attentionBps: (v) => int(v, 1, 5000),
  marginDropBps: (v) => int(v, 1, 2000),
  minMarginBps: (v) => v === null || int(v, 0, 10_000),
  monthlyGoalCents: (v) => v === null || int(v, 1, 10_000_000_000),
  idleDays: (v) => int(v, 7, 730),
  juntaSections: (v) => Array.isArray(v) && new Set(v).size === v.length && v.every((x) => (JUNTA_SECTION_IDS as readonly string[]).includes(x)),
  rankingSize: (v) => int(v, 3, 20),
};
/** `PUT`: parcial; ausente = no cambia; `null` = defecto. Valor inválido ⇒ 422 con `details.field`. */
export function mockPutReportSettings(patch: ReportSettingsPatch): ReportSettingsDTO {
  const next = { ...settings } as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    const rule = RULES[k as keyof ReportSettingsValues];
    if (!rule) throw Object.assign(new Error('BAD_REQUEST'), { status: 400 });
    const def = (MOCK_SETTINGS_DEFAULTS as unknown as Record<string, unknown>)[k];
    if (v === null) next[k] = def;
    else if (!rule(v)) throw Object.assign(new Error('VALIDATION_ERROR'), { status: 422, details: { field: k } });
    else next[k] = v;
  }
  for (const k of Object.keys(patch)) if (JSON.stringify(next[k]) !== JSON.stringify((settings as unknown as Record<string, unknown>)[k])) updatedAt[k as keyof ReportSettingsValues] = new Date().toISOString();
  settings = next as unknown as ReportSettingsValues;
  return mockReportSettings();
}

const span = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;
const addDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const todayYmd = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
const dflt = (r: Range): Required<Pick<Range, 'from' | 'to'>> => (r.from && r.to ? { from: r.from, to: r.to } : { from: addDay(todayYmd(), -29), to: todayYmd() });
/** Deriva un factor determinista (0.85–1.05) del día de inicio: el tramo anterior no es idéntico al actual. */
const wob = (from: string) => 0.85 + ((Number(from.slice(5, 7)) * 31 + Number(from.slice(8, 10))) % 21) / 100;

// ---- Titular y etiquetas (§2) ---------------------------------------------------------------------------------------------
function label(deltaBps: number | null, basis: string, goodUp: boolean, U: number): FigureLabelKey {
  if (basis === 'none' || deltaBps == null) return 'noCompare';
  const ef = goodUp ? deltaBps : -deltaBps;
  return ef >= 0 ? 'good' : ef > -U ? 'flat' : 'attention';
}

/** Semana centinela del mock: marketing sin medición (GA4 apagado) ⇒ `notMeasured`, cifras `null`, sin embudo (contrato §2.1 «Rol»). */
export const MOCK_UNMEASURED_WEEK = '2000-01-03';

export function mockHeadline(area: ReportArea, r: Range = {}, operator = false): HeadlineDTO {
  if (operator && area === 'inventario') {
    return { period: null, previousPeriod: null, basis: 'none', dataSince: null, area, headline: { ruleId: 'restock', vars: { toRestockCount: 14 } }, supporting: [], figures: { toRestockCount: { valueKind: 'count', label: 'snapshot' } }, goal: null };
  }
  if (area === 'marketing' && (r as { weekStart?: string }).weekStart === MOCK_UNMEASURED_WEEK) {
    return { period: null, previousPeriod: null, basis: 'none', dataSince: null, area, headline: { ruleId: 'notMeasured', vars: {} }, supporting: [], figures: { visitors: null, igSessions: null, carts: null, orders: null }, goal: null };
  }
  const pnl = mockPnlReport(r);
  const U = settings.attentionBps;
  const M = settings.marginDropBps;
  const basis = pnl.comparison?.basis ?? 'none';
  const cmp = pnl.comparison?.total;
  const net = cmp?.netSalesCents.deltaBps ?? null;
  const dm = pnl.previous && pnl.total.marginBps != null && pnl.previous.total.marginBps != null ? pnl.total.marginBps - pnl.previous.total.marginBps : null;
  const supporting: HeadlineRuleDTO[] = [];
  let headline: HeadlineRuleDTO | null;
  const figures: HeadlineDTO['figures'] = {};
  const fig = (k: string, valueKind: ValueKind, l: FigureLabelKey) => (figures[k] = { valueKind, label: l });
  const pl = area === 'junta' || area === 'finanzas' || area === 'ventas';
  const valueCents = pnl.total.netSalesCents;
  const gm = pnl.memo.buylist.retainedFeeCents - pnl.memo.buylist.guideCostCents;
  const pk = pnl.period?.kind ?? 'span';
  const toDate = pnl.period?.toDate === true;
  const clamped = pnl.previousPeriod?.clamped === true;
  const value = area === 'compras' ? pnl.memo.inventoryPurchasesCents : valueCents;
  const cmpVars = (d: number) => ({ value, valueKind: 'cents', deltaBps: d, previousKind: pk, clamped, toDate });
  if (pl || area === 'compras') {
    if (basis === 'none' || net == null) headline = { ruleId: 'noBase', vars: { value, valueKind: 'cents', periodKind: pk } };
    else if (net >= 0 && pl && dm != null && dm <= -M) headline = { ruleId: 'moreButLessMargin', vars: cmpVars(net) };
    else if (net >= U) headline = { ruleId: 'up', vars: cmpVars(net) };
    else if (net <= -U) headline = { ruleId: 'down', vars: cmpVars(net) };
    else headline = { ruleId: 'flat', vars: cmpVars(net) };
  } else if (area === 'inventario') headline = { ruleId: 'stock', vars: { atReferenceCents: 128_640_000, atCostCents: 91_230_000, pendingPriceCount: 12 } };
  else if (area === 'operacion') headline = { ruleId: 'opsOverdue', vars: { n: 3, days: 6 } };
  else headline = { ruleId: 'funnelDrop', vars: { fromStep: 'add_to_cart', toStep: 'orders', lostBps: 8500 } };
  if (area === 'compras') supporting.push({ ruleId: gm >= 0 ? 'guidesPay' : 'guidesCost', vars: { guideMarginCents: gm } });
  if (area === 'inventario') supporting.push({ ruleId: 'idle', vars: { idleDays: settings.idleDays, pieces: 68, costCents: 31_000_000, shareBps: 2400 } });
  if (pl) {
    if (area === 'finanzas' && pnl.total.netSalesCents > 0) supporting.push({ ruleId: 'perHundred', vars: { x: Math.round((pnl.total.contributionCents * 100) / pnl.total.netSalesCents), afterFixed: false } });
    const lines = Object.entries(pnl.own).filter(([k, c]) => k !== 'total' && c.netSalesCents > 0);
    const top = [...lines].sort((a, b) => b[1].contributionCents - a[1].contributionCents)[0];
    if (top && supporting.length < 2) supporting.push({ ruleId: 'topLine', vars: { line: top[0], shareBps: top[1].netSalesShareBps ?? 0, marginBps: top[1].marginBps ?? 0, lowLine: null, lowMarginBps: null } });
    if (basis === 'partial') supporting.push({ ruleId: 'partialNote', vars: { since: pnl.comparison?.dataSince ?? '' } });
    const eff = (d: number | null | undefined, up: boolean) => label(d ?? null, basis, up, U);
    fig('netSalesCents', 'cents', eff(net, true));
    if (area !== 'ventas') {
      fig('grossProfitCents', 'cents', eff(cmp?.grossProfitCents.deltaBps, true));
      const mLabel: FigureLabelKey = settings.minMarginBps != null && pnl.total.marginBps != null && pnl.total.marginBps < settings.minMarginBps ? 'belowMinMargin' : basis === 'none' || dm == null ? 'noCompare' : dm <= -M ? 'attention' : dm < 0 ? 'flat' : 'good';
      fig('marginBps', 'bps', mLabel);
      fig('resultCents', 'cents', eff(cmp?.contributionCents.deltaBps, true));
    } else {
      fig('orders', 'count', eff(net, true));
      fig('avgTicketCents', 'cents', eff(net, true));
      fig('refundsCents', 'cents', eff(cmp?.refundsCents.deltaBps, false));
    }
  }
  if (area === 'compras') {
    fig('paidCents', 'cents', 'info');
    fig('retainedFeeCents', 'cents', 'info');
    fig('profitCents', 'cents', 'info');
    fig('recoveredBps', 'bps', 'info');
  }
  if (area === 'inventario') (['atReferenceCents', 'atCostCents', 'pendingPriceCount', 'potentialCents', 'custodyCents', 'idleCostCents'] as const).forEach((k) => fig(k, k === 'pendingPriceCount' ? 'count' : 'cents', 'snapshot'));
  if (area === 'operacion') {
    fig('toReplaceOverdue', 'count', 'attention');
    fig('ship', 'count', 'snapshot');
    fig('vault', 'count', 'snapshot');
    fig('stuckRefunds', 'count', 'snapshot');
    fig('oldestOverdueDays', 'days', 'snapshot');
  }
  if (area === 'marketing') (['visitors', 'igSessions', 'carts', 'orders'] as const).forEach((k) => fig(k, 'count', 'info'));
  let goal: HeadlineDTO['goal'] = null;
  if (settings.monthlyGoalCents != null && (area === 'junta' || area === 'ventas')) {
    const days = pnl.period?.days ?? 30;
    const targetCents = Math.round((settings.monthlyGoalCents * days) / 30);
    goal = { monthlyCents: settings.monthlyGoalCents, targetCents, progressCents: valueCents, progressBps: targetCents > 0 ? Math.round((valueCents * 10_000) / targetCents) : null };
    figures.netSalesCents = { valueKind: 'cents', label: valueCents >= targetCents ? 'aboveGoal' : 'belowGoal' };
  }
  return { period: pnl.period, previousPeriod: pnl.previousPeriod, basis, dataSince: basis === 'partial' ? (pnl.comparison?.dataSince ?? null) : null, area, headline, supporting, figures, goal };
}

// ---- Series, ganancia de compras, antigüedad, flujo ------------------------------------------------------------------------
const col = (net: number): PnlColumnDTO => ({
  grossSalesCents: net, discountsCents: 0, refundsCents: 0, netSalesCents: net, cogsCents: 0, grossProfitCents: Math.round(net * 0.27), marginBps: 2700,
  sellingCosts: { paymentFeeCents: 0, shippingResultCents: 0 }, contributionCents: Math.round(net * 0.22),
});

export function mockPnlCumulative(r: Range & { groupBy: 'day' | 'week' }): PnlCumulativeSeriesDTO {
  const { from, to } = dflt(r);
  const days = span(from, to);
  const total = mockPnlReport({ from, to, kind: r.kind }).total;
  const f = wob(from);
  const w = Array.from({ length: days }, (_, i) => 4 + ((i * 7919 + Number(from.slice(8, 10))) % 9));
  const W = w.reduce((a, b) => a + b, 0);
  let acc = 0;
  let prevCum = 0;
  const buckets = w.map((wi, i) => {
    acc += wi;
    const cum = Math.floor((total.netSalesCents * f * acc) / W);
    const day = addDay(from, i);
    const b = { from: day, to: day, column: col(cum - prevCum), cumulative: { netSalesCents: cum, grossProfitCents: Math.round(cum * 0.27), contributionCents: Math.round(cum * 0.22) } };
    prevCum = cum;
    return b;
  });
  return { period: { from, to, kind: r.kind, days, groupBy: r.groupBy }, buckets, total: col(prevCum) };
}

export function mockBuylistProfit(r: Range = {}): BuylistProfitDTO {
  const { from, to } = dflt(r);
  const days = span(from, to);
  const k = days / 30;
  const pr = mockPreviousRange(r.kind, from, to);
  const b = mockBasis(mockFirstDataDay(), pr);
  const paid = Math.round(8_650_000 * k);
  const sold = Math.round(paid * 0.78);
  const cost = Math.round(sold * 0.72);
  const fee = Math.round(1_800_000 * k * 0.1);
  const guide = Math.round(2_155_200 * k * 0.1);
  const profit = sold - cost - guide + fee;
  const dl = (c: number, f: number) => mockDelta(c, Math.round(c * f));
  return {
    period: { from, to, kind: pr.kind, days },
    previousPeriod: { from: pr.from, to: pr.to, clamped: pr.clamped },
    comparison: { basis: b.basis, dataSince: b.dataSince, paidCents: dl(paid, 0.8), profitCents: dl(profit, 0.7), soldRevenueNetCents: dl(sold, 0.85) },
    totals: {
      requestsPaid: Math.max(1, Math.round(21 * k)), paidCents: paid, piecesBought: Math.round(310 * k), piecesSold: Math.round(242 * k), piecesUnsold: Math.round(68 * k),
      soldRevenueNetCents: sold, soldCostCents: cost, retainedFeeCents: fee, guideCostCents: guide, profitCents: profit,
      marginBps: sold > 0 ? Math.round((profit * 10_000) / sold) : null, recoveredBps: paid > 0 ? Math.round((sold * 10_000) / paid) : null,
    },
    potential: { pieces: Math.round(68 * k), costCents: paid - cost, listCents: Math.round((paid - cost) * 1.45), potentialCents: Math.round((paid - cost) * 0.45) },
    requests: [3, 2, 1].map((n) => ({ requestId: `r-${n}`, folio: `SR-10${n}`, paidAt: `${from}T15:00:00Z`, paidCents: 120_000 * n, piecesBought: 6 * n, piecesSold: 3 * n, profitCents: -4_000 + 9_000 * n })),
    costMissingCount: 0,
  };
}

function buckets(total: number, scale: number): AgingBucket[] {
  const shares = [0.34, 0.22, 0.16, 0.18, 0.1];
  const keys = ['0-30', '31-60', '61-90', '91-180', '181+'] as const;
  let left = total;
  return keys.map((key, i) => {
    const pieces = i === keys.length - 1 ? left : Math.round(total * shares[i]);
    left -= pieces;
    return { key, pieces, costCents: pieces * scale, listCents: Math.round(pieces * scale * 1.4) };
  });
}
export function mockInventoryAging(): InventoryAgingDTO {
  const bs = buckets(1_420, 64_200);
  const idleDays = settings.idleDays;
  const idleKeys = idleDays >= 180 ? ['181+'] : idleDays >= 90 ? ['91-180', '181+'] : idleDays >= 60 ? ['61-90', '91-180', '181+'] : ['31-60', '61-90', '91-180', '181+'];
  const idle = bs.filter((b) => idleKeys.includes(b.key));
  const sum = (f: (b: AgingBucket) => number | null) => idle.reduce((s, b) => s + (f(b) ?? 0), 0);
  const pieces = bs.reduce((s, b) => s + b.pieces, 0);
  const costCents = bs.reduce((s, b) => s + (b.costCents ?? 0), 0);
  return {
    asOf: todayYmd(), idleDays, buckets: bs,
    byLine: { sealed: buckets(520, 99_000), raw: buckets(700, 31_000), graded: buckets(200, 120_000) },
    total: { pieces, costCents, listCents: Math.round(costCents * 1.4) },
    idle: { days: idleDays, pieces: sum((b) => b.pieces), costCents: sum((b) => b.costCents), listCents: sum((b) => b.listCents), shareBps: Math.round((sum((b) => b.pieces) * 10_000) / pieces) },
    cogs90Cents: 61_000_000, daysOfInventory: 134.6, shrinkage90d: { pieces: 4, costCents: 186_000 }, costMissingCount: 0, priceMissingCount: 12,
  };
}

export function mockBuylistSeries(r: Range & { groupBy: 'day' | 'week' }): BuylistSeriesDTO {
  const { from, to } = dflt(r);
  const days = span(from, to);
  const bs = Array.from({ length: days }, (_, i) => {
    const d = addDay(from, i);
    const n = (i * 7 + Number(from.slice(8, 10))) % 4;
    return { from: d, to: d, requestsPaid: n, paidCents: n * 41_000, retainedFeeCents: n * 3_900, guideCostCents: n * 4_700 };
  });
  const t = bs.reduce((a, b) => ({ requestsPaid: a.requestsPaid + b.requestsPaid, paidCents: a.paidCents + b.paidCents, retainedFeeCents: a.retainedFeeCents + b.retainedFeeCents, guideCostCents: a.guideCostCents + b.guideCostCents }), { requestsPaid: 0, paidCents: 0, retainedFeeCents: 0, guideCostCents: 0 });
  return { period: { from, to, groupBy: r.groupBy }, buckets: bs, total: t };
}

export function mockOperationsFlow(r: Range = {}): OperationsFlowDTO {
  const { from, to } = dflt(r);
  const days = Array.from({ length: span(from, to) }, (_, i) => ({ day: addDay(from, i), ordersIn: 8 + ((i * 5) % 7), shipmentsIn: 6 + ((i * 3) % 6), shipmentsOut: 5 + ((i * 7) % 6) }));
  const total = days.reduce((a, d) => ({ ordersIn: a.ordersIn + d.ordersIn, shipmentsIn: a.shipmentsIn + d.shipmentsIn, shipmentsOut: a.shipmentsOut + d.shipmentsOut }), { ordersIn: 0, shipmentsIn: 0, shipmentsOut: 0 });
  return { period: { from, to }, days, total };
}

// TL-DYN3R-2 · centinela PROPIO de este módulo: un literal, no un import. Ver sentinel.ts.
(globalThis as { __thMockBundle?: string }).__thMockBundle = 'th-mock-bundle-sentinel-5c1e';
