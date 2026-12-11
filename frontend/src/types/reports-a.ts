import type { ComparisonBasis, PeriodKind } from '@/types/contract';
import type { PnlColumnDTO } from '@/types/reports-pnl';

/**
 * §REPORTES-A (`docs/API_CONTRACT_REPORTES_A.md`, RA-1..13) — formas EXACTAS de los endpoints del anexo.
 * Centavos enteros; el navegador no calcula dinero ni umbrales: pinta lo que manda el servidor.
 */
export const REPORT_AREAS = ['junta', 'finanzas', 'ventas', 'compras', 'inventario', 'operacion', 'marketing'] as const;
export type ReportArea = (typeof REPORT_AREAS)[number];

export type FigureLabelKey = 'good' | 'flat' | 'attention' | 'noCompare' | 'snapshot' | 'info' | 'aboveGoal' | 'belowGoal' | 'belowMinMargin';
export type ValueKind = 'cents' | 'count' | 'bps' | 'days';

/** Frase del titular: `ruleId` + `vars`. Las `vars` numéricas llevan sufijo de unidad (`valueCents`, `deltaBps`, `n`…): ver `lib/reports/headline.ts`. */
export interface HeadlineRuleDTO {
  ruleId: string;
  vars: Record<string, string | number | boolean | null>;
}

export interface HeadlineDTO {
  period: { from: string; to: string; kind?: PeriodKind | null; toDate?: boolean } | null;
  previousPeriod: { from: string; to: string; clamped?: boolean } | null;
  basis: ComparisonBasis;
  /** Con `basis:'partial'`: desde cuándo hay datos. */
  dataSince?: string | null;
  area: ReportArea;
  headline: HeadlineRuleDTO | null;
  supporting: HeadlineRuleDTO[];
  /** `null` (marketing sin medición, `notMeasured`) ⇒ la cifra se pinta «—», nunca 0. */
  figures: Record<string, { valueKind: ValueKind; label: FigureLabelKey } | null>;
  goal: { monthlyCents: number; targetCents: number; progressCents: number; progressBps: number | null } | null;
}

export const JUNTA_SECTION_IDS = ['trend', 'byLine', 'topSets', 'goals', 'toDate', 'queues'] as const;
export type JuntaSectionId = (typeof JUNTA_SECTION_IDS)[number];

export interface ReportSettingsValues {
  attentionBps: number;
  marginDropBps: number;
  minMarginBps: number | null;
  monthlyGoalCents: number | null;
  idleDays: number;
  juntaSections: JuntaSectionId[];
  rankingSize: number;
}
export type ReportSettingsPatch = { [K in keyof ReportSettingsValues]?: ReportSettingsValues[K] | null };
/** El operador recibe solo `juntaSections` y `rankingSize`. */
export interface ReportSettingsDTO {
  settings: Partial<ReportSettingsValues>;
  defaults: Partial<ReportSettingsValues>;
  updatedAt: Partial<Record<keyof ReportSettingsValues, string | null>>;
}

export interface Deltaish {
  cents: number;
  previousCents: number;
  deltaCents: number;
  deltaBps: number | null;
}

export interface BuylistProfitDTO {
  period: { from: string; to: string; kind: PeriodKind; days: number } | null;
  previousPeriod: { from: string; to: string; clamped: boolean } | null;
  comparison: { basis: ComparisonBasis; dataSince: string | null; paidCents: Deltaish; profitCents: Deltaish; soldRevenueNetCents: Deltaish } | null;
  totals: {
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
  };
  potential: { pieces: number; costCents: number; listCents: number; potentialCents: number };
  requests: { requestId: string; folio: string; paidAt: string; paidCents: number; piecesBought: number; piecesSold: number; profitCents: number }[];
  costMissingCount: number;
}

export type AgingBucketKey = '0-30' | '31-60' | '61-90' | '91-180' | '181+';
export interface AgingBucket {
  key: AgingBucketKey;
  pieces: number;
  /** operador: `null` */
  costCents: number | null;
  listCents: number | null;
}
export interface InventoryAgingDTO {
  asOf: string;
  idleDays: number;
  buckets: AgingBucket[];
  byLine: Record<string, AgingBucket[]>;
  total: { pieces: number; costCents: number | null; listCents: number | null };
  idle: { days: number; pieces: number; costCents: number | null; listCents: number | null; shareBps: number | null };
  cogs90Cents: number | null;
  daysOfInventory: number | null;
  shrinkage90d: { pieces: number; costCents: number | null };
  costMissingCount: number;
  priceMissingCount: number;
}

export interface BuylistSeriesDTO {
  period: { from: string; to: string; groupBy: 'day' | 'week' };
  buckets: { from: string; to: string; requestsPaid: number; paidCents: number; retainedFeeCents: number; guideCostCents: number }[];
  total: { requestsPaid: number; paidCents: number; retainedFeeCents: number; guideCostCents: number };
}

export interface OperationsFlowDTO {
  period: { from: string; to: string };
  days: { day: string; ordersIn: number; shipmentsIn: number; shipmentsOut: number }[];
  total: { ordersIn: number; shipmentsIn: number; shipmentsOut: number };
}

/** `pnl/series?groupBy=day|week&cumulative=1` (§4 Aditivos): cada cubo suma `cumulative`. */
export interface PnlCumulativeSeriesDTO {
  period: { from: string; to: string; kind?: PeriodKind; days: number; groupBy: 'day' | 'week'; toDate?: boolean };
  buckets: { from: string; to: string; column: PnlColumnDTO; cumulative: { netSalesCents: number; grossProfitCents: number; contributionCents: number } }[];
  total: PnlColumnDTO;
}

/** `GET /admin/fixed-costs` (`API_CONTRACT_REPORTES` §4) con `missingCount` y `archived`. */
export interface FixedCostConceptDTO {
  id: string;
  name: string;
  currentMonthlyCents: number | null;
  archived?: boolean;
  history: { effectiveMonth: string; monthlyCents: number; createdAt: string; createdById: string | null }[];
}
export interface FixedCostsDTO {
  data: FixedCostConceptDTO[];
  monthTotalCents: number;
  missingCount: number;
}
