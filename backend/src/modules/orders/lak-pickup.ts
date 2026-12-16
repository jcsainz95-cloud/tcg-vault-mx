/**
 * §LAK (API_CONTRACT_LAK_SPEI §A.1.5/§A.1.6) — «Recoger en persona (con cita)». UNA constante: lugar y texto de la cita. Cambiar la dirección = un solo sitio
 * (la sesión de checkout, la ficha, Nosotros y los correos la leen de aquí).
 *
 * Lak Rincón Deli es un café abierto al público: NO es tienda TCG HUNT con horario; se entrega solo con cita.
 * El número de WhatsApp es el público de trabajo (HECHOS 2026-11-01). Su ÚNICA fuente es `CONTACT_PHONE` del frontend (`frontend/src/lib/about.ts`);
 * el servidor lo necesita para armar el enlace con el folio y `test/lak-spei.units.spec.ts` («el número del servidor es el MISMO de `CONTACT_PHONE`») vigila que sean el mismo número.
 */
export const LAK_PICKUP = {
  name: 'Lak Rincón Deli',
  address: 'Lak Rincón Deli, Pico de Verapaz 435, local 1, Jardines en la Montaña, Tlalpan, CDMX',
  whatsappIntl: '+52 55 6489 3921',
} as const;

/** Escalones del recordatorio de recogida (días tras el pago) y la etiqueta de «sin recoger». */
export const PICKUP_REMINDER_DAYS = [7, 14] as const;
export const PICKUP_OVERDUE_DAYS = 30;

/** Texto prellenado de la cita (es / en), con el folio. */
export function pickupWhatsappText(folio: string, locale?: string | null): string {
  return locale === 'en'
    ? `Hi, I'd like to schedule a pickup appointment for order ${folio} at Lak Rincón Deli.`
    : `Hola, quiero agendar mi cita para recoger mi pedido ${folio} en Lak Rincón Deli.`;
}

/** `https://wa.me/<dígitos>?text=<texto codificado>` — el único enlace de cita. */
export function pickupWhatsappUrl(folio: string, locale?: string | null): string {
  const digits = LAK_PICKUP.whatsappIntl.replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(pickupWhatsappText(folio, locale))}`;
}

/** `pickup: { address, whatsappUrl }` del DTO de lectura; solo para pedidos `pickup_lak` pagados y aún no entregados. */
export function pickupDtoOf(order: { fulfillment: string; status: string; orderNumber: string | null; locale?: string | null }, delivered: boolean): { address: string; whatsappUrl: string } | undefined {
  if (order.fulfillment !== 'pickup_lak' || delivered) return undefined;
  if (order.status !== 'settled') return undefined;
  return { address: LAK_PICKUP.address, whatsappUrl: pickupWhatsappUrl(order.orderNumber ?? '', order.locale) };
}

/**
 * §BOVEDA-LAK (3.1): `pickup: { address, whatsappUrl }` del RETIRO de bóveda que se recoge. Solo mientras está por recoger (`picking`):
 * entregado o cancelado ⇒ `undefined`. El folio del enlace es el `ENV-…` del retiro (la cita se agenda por WhatsApp con la cuenta de trabajo).
 */
export function vaultPickupDtoOf(s: { fulfillment: string; status: string; folio: string | null }, locale?: string | null): { address: string; whatsappUrl: string } | undefined {
  if (s.fulfillment !== 'pickup_lak' || s.status !== 'picking') return undefined;
  return { address: LAK_PICKUP.address, whatsappUrl: pickupWhatsappUrl(s.folio ?? '', locale) };
}
