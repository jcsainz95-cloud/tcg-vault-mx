/**
 * §REPORTES-TABLERO — cliente de los tableros, la tira de meses y la exportación a Excel
 * (`docs/API_CONTRACT_REPORTES_TABLERO{,_2}.md`). ⛔ Aquí no se calcula nada: el servidor manda cifras y `ruleId+vars`.
 */
import { apiRequest, requestBlob, type BlobResponse } from '../api-client';
import { config } from '../config';
import * as mock from './reports-dashboard-mock';
import type {
  DashCompare,
  DashGroupBy,
  DashLine,
  DashOrigin,
  ExportQuery,
  ExportReport,
  FinanceDashboardResponse,
  InventoryDashboardResponse,
  MarketingDashboardResponse,
  MonthsResponse,
  OperationsDashboardResponse,
  PurchasesDashboardResponse,
} from '@/types/reports-dashboard';

const MOCKS_BUILD = process.env.NEXT_PUBLIC_USE_MOCKS === 'true';

export type ExportKey = ExportReport;

export interface DashQuery {
  from: string;
  to: string;
  groupBy?: DashGroupBy | null;
  compare?: DashCompare;
  line?: DashLine | null;
  setId?: string | null;
  origin?: DashOrigin | null;
}

/** Solo viaja lo que la pantalla tiene puesto; cada ruta recibe únicamente sus filtros. */
function query(q: DashQuery, filters: ('line' | 'setId' | 'origin')[]) {
  return {
    from: q.from,
    to: q.to,
    groupBy: q.groupBy ?? undefined,
    compare: q.compare ?? 'prev',
    line: filters.includes('line') ? (q.line ?? undefined) : undefined,
    setId: filters.includes('setId') ? (q.setId ?? undefined) : undefined,
    origin: filters.includes('origin') ? (q.origin ?? undefined) : undefined,
  };
}

async function mocked<T>(fn: () => T): Promise<T> {
  await new Promise((r) => setTimeout(r, 60));
  return fn();
}

export function getDashboardMonths(): Promise<MonthsResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<MonthsResponse>('/admin/reports/months');
  return mocked(() => mock.mockMonths());
}
export function getFinanceDashboard(q: DashQuery): Promise<FinanceDashboardResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<FinanceDashboardResponse>('/admin/reports/finance/dashboard', { query: query(q, ['line', 'setId']) });
  return mocked(() => mock.mockFinance(q));
}
export function getPurchasesDashboard(q: DashQuery): Promise<PurchasesDashboardResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<PurchasesDashboardResponse>('/admin/reports/purchases/dashboard', { query: query(q, ['line', 'setId']) });
  return mocked(() => mock.mockPurchases(q));
}
export function getInventoryDashboard(q: DashQuery): Promise<InventoryDashboardResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<InventoryDashboardResponse>('/admin/reports/inventory/dashboard', { query: query(q, ['line', 'setId']) });
  return mocked(() => mock.mockInventory(q));
}
export function getOperationsDashboard(q: DashQuery): Promise<OperationsDashboardResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<OperationsDashboardResponse>('/admin/reports/operations/dashboard', { query: query(q, []) });
  return mocked(() => mock.mockOperations(q));
}
export function getMarketingDashboard(q: DashQuery): Promise<MarketingDashboardResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<MarketingDashboardResponse>('/admin/reports/marketing/dashboard', { query: query(q, ['origin']) });
  return mocked(() => mock.mockMarketing(q));
}

export function exportDashboardXlsx(q: ExportQuery): Promise<BlobResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return requestBlob('/admin/reports/export.xlsx', { query: { ...q } });
  return mocked(() => mock.mockExport(q));
}
