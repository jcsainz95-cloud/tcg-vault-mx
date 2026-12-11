/**
 * Cliente REAL de §REPORTES-A (`docs/API_CONTRACT_REPORTES_A.md`). ⛔ Sin mocks aquí (R1): los decide `lib/api.ts`.
 * Nada se calcula en el navegador; el servidor decide qué ve cada rol (403 o `null`).
 */
import { apiRequest } from '../api-client';
import type { PeriodKind } from '@/types/contract';
import type {
  BuylistProfitDTO,
  BuylistSeriesDTO,
  FixedCostsDTO,
  HeadlineDTO,
  InventoryAgingDTO,
  OperationsFlowDTO,
  PnlCumulativeSeriesDTO,
  ReportArea,
  ReportSettingsDTO,
  ReportSettingsPatch,
} from '@/types/reports-a';

export interface ReportRange {
  from?: string;
  to?: string;
  kind?: PeriodKind;
  /** Solo `marketing` (§2.1): lunes `YYYY-MM-DD` o mes `YYYY-MM`; el servidor responde 400 si llegan `from/to/kind`. */
  weekStart?: string;
  month?: string;
}
const both = (r: ReportRange) => !!(r.from && r.to);
const rq = (r: ReportRange) => ({ from: both(r) ? r.from : undefined, to: both(r) ? r.to : undefined, kind: both(r) ? r.kind : undefined });

export const fetchHeadline = (area: ReportArea, r: ReportRange = {}) =>
  apiRequest<HeadlineDTO>('/admin/reports/headline', { query: area === 'marketing' ? { area, weekStart: r.weekStart, month: r.weekStart ? undefined : r.month } : { area, ...rq(r) } });
export const fetchReportSettings = () => apiRequest<ReportSettingsDTO>('/admin/reports/settings');
export const putReportSettings = (patch: ReportSettingsPatch) => apiRequest<ReportSettingsDTO>('/admin/reports/settings', { method: 'PUT', body: patch });
export const fetchBuylistProfit = (r: ReportRange = {}) => apiRequest<BuylistProfitDTO>('/admin/reports/buylist/profit', { query: rq(r) });
export const fetchInventoryAging = () => apiRequest<InventoryAgingDTO>('/admin/reports/inventory/aging');
export const fetchBuylistSeries = (r: ReportRange & { groupBy: 'day' | 'week' }) =>
  apiRequest<BuylistSeriesDTO>('/admin/reports/buylist/series', { query: { from: r.from, to: r.to, groupBy: r.groupBy } });
export const fetchOperationsFlow = (r: ReportRange = {}) => apiRequest<OperationsFlowDTO>('/admin/reports/operations/flow', { query: { from: r.from, to: r.to } });
export const fetchPnlCumulative = (r: ReportRange & { groupBy: 'day' | 'week' }) =>
  apiRequest<PnlCumulativeSeriesDTO>('/admin/reports/finance/pnl/series', { query: { from: r.from, to: r.to, groupBy: r.groupBy, cumulative: '1', line: 'all' } });

export const fetchFixedCosts = () => apiRequest<FixedCostsDTO>('/admin/fixed-costs');
export const createFixedCost = (b: { name: string; monthlyCents: number; effectiveMonth?: string }) => apiRequest<unknown>('/admin/fixed-costs', { method: 'POST', body: b });
export const setFixedCostAmount = (id: string, b: { monthlyCents: number; effectiveMonth: string }) =>
  apiRequest<unknown>(`/admin/fixed-costs/${id}/amounts`, { method: 'POST', body: b });
export const archiveFixedCost = (id: string) => apiRequest<unknown>(`/admin/fixed-costs/${id}`, { method: 'DELETE' });
