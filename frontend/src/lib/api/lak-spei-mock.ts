/**
 * MOCK §SPEI — los pedidos por transferencia creados en el servidor falso, para que sobrevivan a una recarga:
 * `getOrders`/`getOrder` los devuelven `pending` con su bloque `payment`, como `GET /orders/:id` (§SPEI B.3).
 * ⛔ Solo se usa en las ramas mock de `lib/api.ts`.
 */
import type { CheckoutSessionResponse, OrderDetailDTO } from '@/types/contract';

const KEY = 'tcg.mock.spei-orders';

function read(): OrderDetailDTO[] {
  try {
    return JSON.parse(window.localStorage.getItem(KEY) ?? '[]') as OrderDetailDTO[];
  } catch {
    return [];
  }
}

export function rememberMockSpeiOrder(userId: string, s: CheckoutSessionResponse): void {
  if (!s.payment) return;
  const order: OrderDetailDTO & { mockUserId: string } = {
    mockUserId: userId,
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
  } as unknown as OrderDetailDTO & { mockUserId: string };
  try {
    window.localStorage.setItem(KEY, JSON.stringify([order, ...read().filter((o) => o.id !== order.id)]));
  } catch {
    /* sin almacenamiento: el mock no recuerda */
  }
}

export function mockSpeiOrders(userId: string | null): OrderDetailDTO[] {
  return (read() as (OrderDetailDTO & { mockUserId?: string })[]).filter((o) => o.mockUserId === userId);
}
