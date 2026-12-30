/**
 * card-show-cash.util.ts — §CARDSHOW-PUERTA §3.1: qué es «efectivo sin cortar». El día de una compra de puerta es el de sus
 * boletos (una compra de puerta es de un solo día). Lo cobrado en efectivo no se deshace: cuenta por `paidAt`, no por estado.
 */
import { Prisma } from '@prisma/client';

export const cashPaidWhere: Prisma.CardShowTicketOrderWhereInput = { channel: 'door', paymentMethod: 'cash', paidAt: { not: null } };
export const uncutCashWhere: Prisma.CardShowTicketOrderWhereInput = { ...cashPaidWhere, cashCutId: null };

export const uncutCashOfDay = (dayId: string): Prisma.CardShowTicketOrderWhereInput => ({ ...uncutCashWhere, tickets: { some: { dayId } } });
