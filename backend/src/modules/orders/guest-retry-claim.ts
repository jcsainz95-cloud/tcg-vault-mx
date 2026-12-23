/**
 * §SPEI-ANTES V-7 (SA-Q1, docs/API_CONTRACT_SPEI_ANTES.md §1): un mismo token de invitado no produce dos pedidos a la vez en un
 * carrito SIN piezas (con piezas ya lo impide la reserva de la pieza única: `409 ITEM_UNAVAILABLE`). La `tx` que crea el pedido
 * anota sobre el pedido del token (`T`, en cualquier estado) cuál es el nuevo; la siguiente petición con ese token, ya bajo la
 * puerta del correo, lee la anotación. Sin PaymentIntent de por medio: vale igual en tarjeta y en transferencia.
 */
import { Prisma } from '@prisma/client';
import { BusinessException } from '../../common/business.exception';
import { PI_ATTACH_WINDOW_MS } from './spei-live';

export const GUEST_RETRY_CLAIMED = 'order.guest_retry_claimed';

/** ⛔ Solo dentro de la `tx` que ya tomó `lockReservationGate`: hay otro pedido `pending` de este token, de menos de 2 min ⇒ 409. */
export async function assertGuestRetryNotClaimed(tx: Prisma.TransactionClient, tokenOrderId: string, now: Date): Promise<void> {
  const rows = await tx.auditLog.findMany({
    where: { action: GUEST_RETRY_CLAIMED, entityId: tokenOrderId, createdAt: { gt: new Date(now.getTime() - PI_ATTACH_WINDOW_MS) } },
    select: { after: true },
  });
  if (rows.length === 0) return;
  const ids = rows.map((r) => (r.after as { orderId: string }).orderId);
  if ((await tx.order.count({ where: { id: { in: ids }, status: 'pending' } })) === 0) return;
  throw BusinessException.conflict('ORDER_SUPERSEDED', 'This checkout attempt is no longer current (another request already created its order); nothing was changed. Reload your cart.');
}

/** En la MISMA `tx` que crea `newOrderId`. `createdAt` es de la app: la ventana se compara contra el mismo reloj. */
export async function recordGuestRetryClaim(tx: Prisma.TransactionClient, tokenOrderId: string, newOrderId: string, now: Date): Promise<void> {
  await tx.auditLog.create({
    data: { action: GUEST_RETRY_CLAIMED, entityType: 'Order', entityId: tokenOrderId, after: { orderId: newOrderId }, createdAt: now },
  });
}
