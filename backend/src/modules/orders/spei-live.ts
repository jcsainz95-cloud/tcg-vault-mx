/**
 * spei-live.ts — §SPEI-PANTALLA §2 (docs/API_CONTRACT_SPEI_PANTALLA.md): un pedido SPEI **vigente** NO se sustituye.
 * Sustituirlo cancela el cobro de una CLABE que el cliente ya tiene en la mano; si ya transfirió, pagaría dos veces.
 *  - mismo checkout (carrito, método, entrega y código) ⇒ reuso, como siempre;
 *  - carrito que comparte alguna pieza, o mismo carrito de accesorios si el pedido no tiene piezas ⇒ `409 PAYMENT_IN_PROGRESS`,
 *    decidido ANTES del bucle de sustitución (cero escrituras y cero cancelaciones, tampoco de otros pedidos propios);
 *  - cualquier otro carrito ⇒ pedido nuevo; el SPEI queda fuera de la sustitución y sus accesorios apartados no cuentan como
 *    disponibles.
 */
import { BusinessException } from '../../common/business.exception';
import type { OwnReservation } from './orders.service';

/**
 * Una orden `pending` sin PaymentIntent más joven que esto es la de una petición que AÚN está hablando con Stripe (su CLABE puede
 * estar por entregarse). Pasado el plazo, nunca hubo CLABE (§2.5): se sustituye como siempre.
 */
export const PI_ATTACH_WINDOW_MS = 2 * 60 * 1000;

export interface SpeiLiveOrder {
  id: string;
  orderNumber: string | null;
  status: string;
  paymentMethod: string;
  paymentExpiresAt: Date | null;
  stripePaymentIntentId: string | null;
  createdAt: Date;
}

/** §SPEI-ANTES: el plazo de la transferencia está cumplido (`paymentExpiresAt ≤ ahora`), lo haya barrido alguien o no. */
export function speiDeadlinePassed(order: { paymentExpiresAt?: Date | null }, now = Date.now()): boolean {
  return !!order.paymentExpiresAt && order.paymentExpiresAt.getTime() <= now;
}

/** «Vigente» = `pending` + `spei` + `paymentExpiresAt > ahora`, salvo la excepción de §2.5 (sin PI y creada hace ≥ 2 min). */
export function isProtectedSpei(order: SpeiLiveOrder, now: number): boolean {
  if (order.status !== 'pending' || order.paymentMethod !== 'spei') return false;
  if (!order.paymentExpiresAt || order.paymentExpiresAt.getTime() <= now) return false;
  return !!order.stripePaymentIntentId || now - order.createdAt.getTime() < PI_ATTACH_WINDOW_MS;
}

/** El `409` de §2.2: solo datos del pedido PROPIO. */
export function speiInProgress(order: SpeiLiveOrder): BusinessException {
  return BusinessException.conflict('PAYMENT_IN_PROGRESS', `Order ${order.orderNumber ?? order.id} is waiting for its bank transfer; nothing was changed.`, {
    orderId: order.id,
    orderNumber: order.orderNumber,
    paymentMethod: 'spei',
    paymentExpiresAt: order.paymentExpiresAt?.toISOString() ?? null,
  });
}

/**
 * Separa las reservas propias antes de reusar o sustituir. `reuse` ⇒ el pedido SPEI vigente es ESTE mismo checkout. Si no,
 * `replaceable` son las que siguen la conducta de siempre (sin ningún SPEI vigente). Lanza el `409` si el carrito choca con uno.
 */
export async function splitLiveSpei(
  own: OwnReservation[],
  q: {
    cartIds: readonly string[];
    now: Date;
    isSameCheckout: (o: OwnReservation) => Promise<boolean>;
    /** ¿El carrito pedido lleva el MISMO conjunto de accesorios y paquetes que esta orden? */
    hasSameAccessories: (o: OwnReservation) => Promise<boolean>;
  },
): Promise<{ reuse: OwnReservation | null; replaceable: OwnReservation[] }> {
  const live = own
    .filter((o) => isProtectedSpei(o.order, q.now.getTime()))
    // Con varios, el `details` del 409 nombra siempre el mismo (el más antiguo).
    .sort((a, b) => a.order.createdAt.getTime() - b.order.createdAt.getTime() || (a.order.id < b.order.id ? -1 : 1));
  for (const o of live) if (await q.isSameCheckout(o)) return { reuse: o, replaceable: [] };
  const cart = new Set(q.cartIds);
  for (const o of live) {
    const conflicts = o.order.items.length > 0 ? o.order.items.some((i) => cart.has(i.inventoryItemId)) : await q.hasSameAccessories(o);
    if (conflicts) throw speiInProgress(o.order);
  }
  return { reuse: null, replaceable: own.filter((o) => !live.includes(o)) };
}
