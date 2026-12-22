/**
 * §CONTACTO §3.3 — ¿este envío se RECOGE en persona? Predicado ÚNICO: mira el envío (retiro de bóveda) Y su pedido (invitado
 * que recoge: su `ShipmentRequest` conserva `fulfillment='ship'`). Quien recoge nunca se vuelve enviable.
 */
import { Prisma } from '@prisma/client';

export async function isPickupShipment(
  db: Pick<Prisma.TransactionClient, 'order'>,
  s: { fulfillment?: string | null; orderId?: string | null },
): Promise<boolean> {
  if (s.fulfillment === 'pickup_lak') return true;
  if (!s.orderId) return false;
  const order = await db.order.findUnique({ where: { id: s.orderId }, select: { fulfillment: true } });
  return order?.fulfillment === 'pickup_lak';
}

/** `409 CONFLICT` de cotizar, comprar o capturar guía y de corregir la dirección de algo que se recoge. */
export const PICKUP_HAS_NO_LABEL = 'A pickup shipment has no label';
