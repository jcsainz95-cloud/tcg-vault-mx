/**
 * card-show-door.util.ts — §CARDSHOW-PUERTA §3: las reglas de la venta en la puerta que comparten el alta, el cobro y el
 * resumen. No la afectan «Venta en línea», `salesOpenAt` ni `salesCloseAt`.
 */
import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BusinessException } from '../../../common/business.exception';
import { dayToIso, zonedInstant } from './event-time.util';

/** §11.4: personas apartadas sin pagar que admite el mostrador (un solo enlace vigente a la vez). */
export const DOOR_MAX_HELD_PEOPLE = 60;

/** Abierta: `opensAt ≤ ahora ≤ closesAt` del propio día. */
export function isDoorOpen(day: { date: Date; opensAt: string; closesAt: string }, timezone: string, nowMs: number): boolean {
  const at = (hhmm: string): number => zonedInstant(dayToIso(day.date), hhmm, timezone);
  return at(day.opensAt) <= nowMs && nowMs <= at(day.closesAt);
}

export const doorClosed = (method: 'card' | 'cash' | null): BusinessException => BusinessException.conflict('CS_DOOR_CLOSED', 'CS_DOOR_CLOSED', { method });
export const orderClosed = (): BusinessException => BusinessException.conflict('CS_ORDER_CLOSED', 'CS_ORDER_CLOSED');
export const paymentInProgress = (): BusinessException => BusinessException.conflict('CS_PAYMENT_IN_PROGRESS', 'CS_PAYMENT_IN_PROGRESS');

/** Compras de puerta vivas (sin vencer). */
export const doorPendingWhere = (nowMs: number): Prisma.CardShowTicketOrderWhereInput => ({ channel: 'door', status: 'pending', reservedUntil: { gt: new Date(nowMs) } });

/** `429` si con estas `adding` personas se pasa del tope. Dentro de la transacción del alta (bajo el candado). */
export async function assertPendingRoom(tx: Prisma.TransactionClient, adding: number, nowMs: number): Promise<void> {
  const live = await tx.cardShowTicketOrder.findMany({
    where: doorPendingWhere(nowMs),
    select: { reservedUntil: true, _count: { select: { tickets: true } } },
    orderBy: { reservedUntil: 'asc' },
  });
  if (live.reduce((sum, o) => sum + o._count.tickets, 0) + adding <= DOOR_MAX_HELD_PEOPLE) return;
  const retryAfterSeconds = Math.max(1, Math.ceil(((live[0].reservedUntil as Date).getTime() - nowMs) / 1000));
  throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'too many people held at the door', { retryAfterSeconds });
}

/** Al pagarse en la puerta, cada boleto queda con su llegada de hoy (una por boleto y día). Dentro de la transacción del cobro. */
export async function arriveDoorTickets(tx: Prisma.TransactionClient, orderId: string, nowMs: number): Promise<void> {
  const tickets = await tx.cardShowTicket.findMany({ where: { orderId, status: 'valid', dayId: { not: null } }, select: { id: true, dayId: true } });
  await tx.cardShowArrival.createMany({ data: tickets.map((t) => ({ ticketId: t.id, dayId: t.dayId as string, arrivedAt: new Date(nowMs) })), skipDuplicates: true });
}
