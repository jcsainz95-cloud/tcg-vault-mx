/**
 * §CREDITO-TIENDA (docs/API_CONTRACT_CREDITO_TIENDA.md §6) · cliente de los endpoints nuevos. El front no calcula
 * ningún monto: pinta lo que llega. El servidor falso de `lib/mock/store-credit` se registra desde `lib/api.ts`
 * (la única puerta a `lib/mock`); sin registro, todo va al backend.
 */
import { apiRequest } from '../api-client';
import type {
  AdminBuylistDTO,
  SellPayoutMethod,
  SellRequestDetailDTO,
  StoreCreditPageDTO,
  StoreCreditSummaryDTO,
} from '@/types/contract';

export interface StoreCreditMock {
  mine(page: number, pageSize: number): Promise<StoreCreditPageDTO>;
  user(userId: string): Promise<StoreCreditPageDTO>;
  adjust(userId: string, body: AdjustStoreCreditBody): Promise<StoreCreditPageDTO>;
  summary(): Promise<StoreCreditSummaryDTO>;
  setPayoutMethod(id: string, method: SellPayoutMethod): Promise<SellRequestDetailDTO>;
  payCredit(id: string, expectedNetCents: number): Promise<AdminBuylistDTO>;
}

let mockImpl: (() => StoreCreditMock | null) | null = null;
export function registerStoreCreditMock(impl: () => StoreCreditMock | null): void {
  mockImpl = impl;
}

export function getMyStoreCredit(page = 1, pageSize = 10): Promise<StoreCreditPageDTO> {
  const mock = mockImpl?.();
  if (mock) return mock.mine(page, pageSize);
  return apiRequest<StoreCreditPageDTO>('/users/me/store-credit', { query: { page, pageSize } });
}

export function setSellPayoutMethod(id: string, payoutMethod: SellPayoutMethod): Promise<SellRequestDetailDTO> {
  const mock = mockImpl?.();
  if (mock) return mock.setPayoutMethod(id, payoutMethod);
  return apiRequest<SellRequestDetailDTO>(`/buylist/requests/${encodeURIComponent(id)}/payout-method`, {
    method: 'POST',
    body: { payoutMethod },
  });
}

export function getUserStoreCredit(userId: string, page = 1): Promise<StoreCreditPageDTO> {
  const mock = mockImpl?.();
  if (mock) return mock.user(userId);
  return apiRequest<StoreCreditPageDTO>(`/admin/users/${encodeURIComponent(userId)}/store-credit`, { query: { page } });
}

export interface AdjustStoreCreditBody {
  amountCents: number;
  reason: string;
  /** uuid por intento de ajuste: repetirlo no duplica el movimiento. */
  clientRequestId: string;
}

export function adjustStoreCredit(userId: string, body: AdjustStoreCreditBody): Promise<unknown> {
  const mock = mockImpl?.();
  if (mock) return mock.adjust(userId, body);
  return apiRequest<unknown>(`/admin/users/${encodeURIComponent(userId)}/store-credit/adjust`, { method: 'POST', body });
}

export function getStoreCreditSummary(): Promise<StoreCreditSummaryDTO> {
  const mock = mockImpl?.();
  if (mock) return mock.summary();
  return apiRequest<StoreCreditSummaryDTO>('/admin/store-credit/summary');
}

export function payCreditSellRequest(id: string, expectedNetCents: number): Promise<AdminBuylistDTO> {
  const mock = mockImpl?.();
  if (mock) return mock.payCredit(id, expectedNetCents);
  return apiRequest<AdminBuylistDTO>(`/admin/buylist/${encodeURIComponent(id)}/pay-credit`, {
    method: 'POST',
    body: { expectedNetCents },
    headers: { 'Idempotency-Key': `pay-credit-${id}` },
  });
}
