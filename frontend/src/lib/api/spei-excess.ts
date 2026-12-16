/**
 * docs/API_CONTRACT_SPEI_EXCEDENTE.md §3/§3b (SPEI-31..34) — «Saldos a favor SPEI» (solo `super_admin`).
 * Nada sale solo: «Devolver» (`POST /admin/spei-excesses/:id/return`) la pulsa una persona.
 * Errores: 409 `SPEI_EXCESS_CLOSED` | `SPEI_EXCESS_NOT_RETURNABLE`; 503 `PAYMENT_PROVIDER_UNAVAILABLE` | `BUSY_TRY_AGAIN`.
 * ⛔ Sin aritmética de dinero: montos y antigüedad (`ageDays`) los manda el servidor.
 */
import { apiRequest } from '../api-client';
import { config } from '../config';

export type SpeiExcessReason = 'excess' | 'partial_expired' | 'late' | 'orphan';
export type SpeiExcessStatus = 'open' | 'resolved' | 'returned' | 'transferred';
export type SpeiExcessStatusFilter = SpeiExcessStatus | 'all';

export interface SpeiExcessRow {
  id: string;
  orderId: string | null;
  orderRef: string | null;
  stripeCustomerId: string;
  customer: { name: string; email: string } | null;
  reason: SpeiExcessReason;
  amountCents: number;
  status: SpeiExcessStatus;
  detectedAt: string;
  ageDays: number;
  returnFailed: boolean;
}

export interface SpeiExcessList {
  items: SpeiExcessRow[];
  page: number;
  pageSize: number;
  total: number;
  open: { count: number; cents: number };
}

export interface SpeiExcessFilters {
  status?: SpeiExcessStatusFilter;
  reason?: SpeiExcessReason | '';
  page?: number;
  pageSize?: number;
}

export interface SpeiExcessReturnResult {
  id: string;
  returnId: string;
  /** `quarantine` ⇒ la devolución quedó en revisión (no «enviada»). */
  status: string;
  amountCents: number;
}

/** Aviso de antigüedad: Stripe podría pasar el saldo a la cuenta del negocio a los ~75-90 días (NO VERIFICADO, §3b). */
export const SPEI_EXCESS_WARN_DAYS = 60;
export const isSpeiExcessOld = (r: Pick<SpeiExcessRow, 'ageDays' | 'status'>): boolean =>
  r.status === 'open' && r.ageDays > SPEI_EXCESS_WARN_DAYS;

const MOCK_ROWS: SpeiExcessRow[] = [
  { id: 'sx-1', orderId: 'o-1', orderRef: 'TH-1001', stripeCustomerId: 'cus_1', customer: { name: 'Misty Waterflower', email: 'misty@example.com' }, reason: 'excess', amountCents: 15000, status: 'open', detectedAt: '2026-12-10T10:00:00Z', ageDays: 5, returnFailed: false },
  { id: 'sx-2', orderId: 'o-2', orderRef: 'TH-1002', stripeCustomerId: 'cus_2', customer: { name: 'Ash Ketchum', email: 'ash@example.com' }, reason: 'partial_expired', amountCents: 50000, status: 'open', detectedAt: '2026-09-20T10:00:00Z', ageDays: 86, returnFailed: false },
  { id: 'sx-3', orderId: 'o-3', orderRef: 'TH-1003', stripeCustomerId: 'cus_3', customer: { name: 'Brock', email: 'brock@example.com' }, reason: 'late', amountCents: 20000, status: 'open', detectedAt: '2026-12-01T10:00:00Z', ageDays: 14, returnFailed: true },
  { id: 'sx-4', orderId: null, orderRef: null, stripeCustomerId: 'cus_4', customer: null, reason: 'orphan', amountCents: 9900, status: 'open', detectedAt: '2026-12-12T10:00:00Z', ageDays: 3, returnFailed: false },
];
let mockState: SpeiExcessRow[] = MOCK_ROWS.map((r) => ({ ...r }));
export function resetMockSpeiExcess(): void {
  mockState = MOCK_ROWS.map((r) => ({ ...r }));
}

export function listSpeiExcesses(f: SpeiExcessFilters = {}): Promise<SpeiExcessList> {
  const status = f.status ?? 'open';
  if (config.useMocks) {
    const items = mockState.filter((r) => (status === 'all' || r.status === status) && (!f.reason || r.reason === f.reason));
    const open = mockState.filter((r) => r.status === 'open');
    return Promise.resolve({ items, page: 1, pageSize: f.pageSize ?? 25, total: items.length, open: { count: open.length, cents: open.reduce((a, r) => a + r.amountCents, 0) } });
  }
  const qs = new URLSearchParams({ status });
  if (f.reason) qs.set('reason', f.reason);
  if (f.page) qs.set('page', String(f.page));
  if (f.pageSize) qs.set('pageSize', String(f.pageSize));
  return apiRequest<SpeiExcessList>(`/admin/spei-excesses?${qs.toString()}`);
}

export function returnSpeiExcess(id: string): Promise<SpeiExcessReturnResult> {
  if (config.useMocks) {
    const row = mockState.find((r) => r.id === id);
    if (row && row.id !== 'sx-3') row.status = 'returned';
    return Promise.resolve({ id, returnId: `ret-${id}`, status: row?.id === 'sx-3' ? 'quarantine' : 'returned', amountCents: row?.amountCents ?? 0 });
  }
  return apiRequest<SpeiExcessReturnResult>(`/admin/spei-excesses/${encodeURIComponent(id)}/return`, { method: 'POST', body: {} });
}

export interface SpeiExcessResolveResult {
  id: string;
  status: 'resolved';
  balanceCentsAtResolve: number;
}

/** `POST /admin/spei-excesses/:id/resolve` `{note}` (3-500): devuelto por fuera; no toca Stripe. 409 `SPEI_EXCESS_CLOSED`, 503. */
export function resolveSpeiExcess(id: string, note: string): Promise<SpeiExcessResolveResult> {
  if (config.useMocks) {
    const row = mockState.find((r) => r.id === id);
    if (row) row.status = 'resolved';
    return Promise.resolve({ id, status: 'resolved', balanceCentsAtResolve: row?.amountCents ?? 0 });
  }
  return apiRequest<SpeiExcessResolveResult>(`/admin/spei-excesses/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: { note } });
}
