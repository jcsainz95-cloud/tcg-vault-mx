/**
 * §RETIRO-PAGO (`docs/API_CONTRACT_RETIRO_PAGO.md` §1) — reanudar el cobro de un retiro pendiente.
 * `POST /shipments/:id/payment` (sin body): mismo PaymentIntent, monto congelado; ⛔ no recotiza.
 * ⛔ El `clientSecret` vive solo en memoria mientras la ventana de pago está abierta: nunca a storage, logs ni analítica.
 */
import { apiRequest } from '../api-client';
import { config } from '../config';
import { mockResumeShipmentPayment } from '../api';

const MOCKS_BUILD = process.env.NEXT_PUBLIC_USE_MOCKS === 'true';

export interface ShipmentPaymentResult {
  shipmentId: string;
  totalCents: number;
  state: 'payable' | 'processing' | 'awaiting_voucher';
  /** Solo con `payable`. */
  stripe: { paymentIntentId: string; clientSecret: string } | null;
  /** Solo con `awaiting_voucher`. */
  voucherExpiresAt?: string;
}

export function resumeShipmentPayment(id: string): Promise<ShipmentPaymentResult> {
  if (MOCKS_BUILD && config.useMocks) return mockResumeShipmentPayment(id);
  return apiRequest<ShipmentPaymentResult>(`/shipments/${encodeURIComponent(id)}/payment`, { method: 'POST' });
}
