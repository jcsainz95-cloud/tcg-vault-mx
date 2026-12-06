import { OrderFailureReason } from '@prisma/client';

/**
 * §PEDIDOS-FALLIDOS (docs/API_CONTRACT_PEDIDOS_FALLIDOS.md §1-§2) — tipos y saneo del motivo del fallo de un pedido.
 * Solo funciones PURAS: la ÚNICA escritura de `failureReason|failureDetail|failedAt` es `failPendingOrder` (reservation.ts).
 */
export interface FailureInfo {
  reason: OrderFailureReason;
  /** Código de Stripe en minúsculas; pasa por {@link sanitizeFailureDetail} antes de tocar la BD. */
  detail?: string | null;
}

/** Lo ÚNICO que se conserva de `PaymentIntent.last_payment_error` (el resto —`message`, `payment_method`, `charge`…— se descarta). */
export interface PaymentErrorLite {
  type?: string | null;
  code?: string | null;
  decline_code?: string | null;
}

const DETAIL_RE = /^[a-z0-9_]{1,40}$/;

/** PF-4: solo un código `^[a-z0-9_]{1,40}$`; cualquier otra cosa ⇒ `null` (⛔ nunca se trunca ni se «limpia»: se descarta). */
export function sanitizeFailureDetail(raw: unknown): string | null {
  return typeof raw === 'string' && DETAIL_RE.test(raw) ? raw : null;
}

/**
 * Del `last_payment_error` crudo de Stripe saca SOLO `{type, code, decline_code}` como cadenas (PF-4): un `message`, un PAN
 * o cualquier campo extra JAMÁS sale de aquí. El motivo es `bank_declined` si `type='card_error'`; si no, `other`.
 */
export function failureFromPaymentError(err: unknown): FailureInfo {
  const e = (err && typeof err === 'object' ? err : {}) as Record<string, unknown>;
  const isCard = e.type === 'card_error';
  // `decline_code` primero, si no `code`; el que no cumple el patrón no cae al otro (se descarta entero).
  const detail = sanitizeFailureDetail(typeof e.decline_code === 'string' && e.decline_code !== '' ? e.decline_code : e.code);
  return { reason: isCard ? 'bank_declined' : 'other', detail };
}
