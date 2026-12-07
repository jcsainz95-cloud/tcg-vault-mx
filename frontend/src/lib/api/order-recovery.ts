/**
 * §PEDIDOS-FALLIDOS — frases del motivo (PF-12) y reintento público (PF-10).
 * Contrato: `docs/API_CONTRACT_PEDIDOS_FALLIDOS.md` §3 y §5. La frase la pone el FRONT (`admin.orderFailure`).
 */
import { ApiClientError, apiRequest } from '../api-client';
import { config } from '../config';
import type { OrderFailureReason, RetryResolveResponse } from '@/types/contract';

/** `failureDetail` (código de Stripe) → clave de frase. Cualquier otro código ⇒ `null` (frase genérica). */
const DETAIL_KEY: Record<string, string> = {
  insufficient_funds: 'insufficient_funds',
  card_declined: 'card_declined',
  generic_decline: 'card_declined',
  do_not_honor: 'card_declined',
  expired_card: 'expired_card',
  incorrect_cvc: 'bad_card_data',
  incorrect_number: 'bad_card_data',
  invalid_cvc: 'bad_card_data',
  authentication_required: 'three_ds',
  payment_intent_authentication_failure: 'three_ds',
  authentication_not_handled: 'three_ds',
  processing_error: 'processing_error',
};
/** Códigos de fraude/robo: NO se revela el motivo (solo «El banco rechazó el pago»), ni como código técnico. */
const MASKED = new Set(['lost_card', 'stolen_card', 'fraudulent', 'pickup_card']);

export interface FailureReasonView {
  /** Clave bajo `admin.orderFailure.reason.*` (o `none`). */
  reasonKey: OrderFailureReason | 'none';
  /** Clave bajo `admin.orderFailure.detail.*`; `null` ⇒ sin matiz (genérica o enmascarada). */
  detailKey: string | null;
  /** Código técnico secundario para el detalle; `null` si está enmascarado, vacío o no aplica. */
  technicalCode: string | null;
}

export function failureReasonView(
  reason: OrderFailureReason | null | undefined,
  detail: string | null | undefined,
): FailureReasonView {
  if (!reason) return { reasonKey: 'none', detailKey: null, technicalCode: null };
  if (reason !== 'bank_declined') return { reasonKey: reason, detailKey: null, technicalCode: null };
  const d = typeof detail === 'string' ? detail.toLowerCase() : '';
  if (!d || MASKED.has(d)) return { reasonKey: reason, detailKey: null, technicalCode: null };
  return { reasonKey: reason, detailKey: DETAIL_KEY[d] ?? null, technicalCode: /^[a-z0-9_]{1,40}$/.test(d) ? d : null };
}

/** `POST /orders/retry/resolve` (público). Token inválido/vencido ⇒ `404` genérico (ApiClientError). */
export async function resolveRetryToken(token: string): Promise<RetryResolveResponse> {
  if (process.env.NEXT_PUBLIC_USE_MOCKS === 'true' && config.useMocks) return mockResolve(token);
  return apiRequest<RetryResolveResponse>('/orders/retry/resolve', { method: 'POST', body: { token } });
}

async function mockResolve(token: string): Promise<RetryResolveResponse> {
  if (token === 'mock-ok') {
    return { items: [{ productRef: 'mock-card-1', kind: 'piece', name: 'Charizard ex', qty: 1, available: true, availableQty: 1 }] };
  }
  throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Not found' });
}
