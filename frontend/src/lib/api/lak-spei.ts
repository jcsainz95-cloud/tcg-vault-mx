/**
 * §LAK / §SPEI (docs/API_CONTRACT_LAK_SPEI.md) — helpers de cliente.
 * ⛔ El número de WhatsApp NO se escribe aquí: sale de `CONTACT_PHONE` vía `whatsappHref()` (LAK A.1.5, única fuente).
 * ⛔ Sin aritmética de dinero: monto exacto, faltante y recibido los manda el servidor.
 */
import { whatsappHref } from '@/lib/about';
import type { OrderFulfillment, PaymentMethodKind } from '@/types/contract';

/** Enlace de cita: `https://wa.me/<número>?text=<texto codificado con el folio>`. Vacío si no hay número. */
export function lakAppointmentUrl(text: string): string {
  const base = whatsappHref();
  return base ? `${base}?text=${encodeURIComponent(text)}` : '';
}

export type SpeiUiStatus = 'waiting' | 'partial' | 'paid';

/** Estado visible de un pedido SPEI: lo recibido y el estado del pedido los manda el servidor; aquí solo se elige la etiqueta. */
export function speiUiStatus(paid: boolean, receivedCents: number | undefined): SpeiUiStatus {
  if (paid) return 'paid';
  return (receivedCents ?? 0) > 0 ? 'partial' : 'waiting';
}

export function isPickupLak(f: OrderFulfillment | undefined): boolean {
  return f === 'pickup_lak';
}
export function isSpei(m: PaymentMethodKind | undefined): boolean {
  return m === 'spei';
}
