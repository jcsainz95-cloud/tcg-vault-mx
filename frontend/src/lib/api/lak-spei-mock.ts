/**
 * MOCK §SPEI — los pedidos por transferencia creados en el servidor falso, para que sobrevivan a una recarga:
 * `getOrders`/`getOrder` los devuelven `pending` con su bloque `payment`, como `GET /orders/:id` (§SPEI B.3).
 * ⛔ Solo se usa en las ramas mock de `lib/api.ts`.
 */
import type { CheckoutSessionResponse, OrderDetailDTO, OwnReservationDTO } from '@/types/contract';

const KEY = 'tcg.mock.spei-orders';

type MockSpeiOrder = OrderDetailDTO & { mockUserId: string; mockItemIds: string[] };

function read(): MockSpeiOrder[] {
  try {
    return JSON.parse(window.localStorage.getItem(KEY) ?? '[]') as MockSpeiOrder[];
  } catch {
    return [];
  }
}

export function rememberMockSpeiOrder(userId: string, s: CheckoutSessionResponse, inventoryItemIds: string[]): void {
  if (!s.payment) return;
  const order: MockSpeiOrder = {
    mockUserId: userId,
    mockItemIds: inventoryItemIds,
    id: s.orderId,
    orderNumber: s.orderNumber,
    status: 'pending',
    publicStatus: 'pendiente_pago',
    fulfillmentMode: 'vault',
    totalCents: s.breakdown.totalCents,
    createdAt: new Date().toISOString(),
    paymentMethod: 'spei',
    payment: s.payment,
    paymentExpiresAt: s.payment.expiresAt,
    breakdown: s.breakdown,
    cfdiStatus: 'none',
    items: [],
  } as unknown as MockSpeiOrder;
  try {
    window.localStorage.setItem(KEY, JSON.stringify([order, ...read().filter((o) => o.id !== order.id)]));
  } catch {
    /* sin almacenamiento: el mock no recuerda */
  }
}

export function mockSpeiOrders(userId: string | null): OrderDetailDTO[] {
  return read().filter((o) => o.mockUserId === userId);
}

/**
 * §SPEI-PANTALLA §2: un SPEI vigente no se sustituye. Devuelve los `details` del `409` si el carrito comparte piezas
 * con uno propio y no es la misma petición (mismas piezas con `spei`, que el servidor reusa).
 */
export function mockSpeiConflict(userId: string, inventoryItemIds: string[], spei: boolean): Record<string, unknown> | null {
  for (const o of read()) {
    if (o.mockUserId !== userId || !(Date.parse(o.paymentExpiresAt ?? '') > Date.now())) continue;
    if (!inventoryItemIds.some((id) => o.mockItemIds.includes(id))) continue;
    const same = inventoryItemIds.length === o.mockItemIds.length && inventoryItemIds.every((id) => o.mockItemIds.includes(id));
    if (same && spei) continue;
    return { orderId: o.id, orderNumber: o.orderNumber, paymentMethod: 'spei', paymentExpiresAt: o.paymentExpiresAt };
  }
  return null;
}

/** SP-13: `ownReservation` suma `paymentMethod` (y el plazo del SPEI) si el pedido reservado es una transferencia. */
export function mockSpeiOwn(own: OwnReservationDTO | null): OwnReservationDTO | null {
  const spei = own ? read().find((o) => o.id === own.orderId) : undefined;
  if (!own || !spei) return own;
  return { ...own, paymentMethod: 'spei', reservedUntil: spei.paymentExpiresAt ?? own.reservedUntil };
}
