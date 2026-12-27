import { Injectable } from '@nestjs/common';
import { CardShowOrderPayMethod, CardShowRefundSource, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { BusinessException } from '../../../common/business.exception';
import { liveAt, takenByDay } from './card-show-boletos.service';
import { ORDER_NO_CAPACITY_MS } from './card-show-order-lock.util';
import { dayToIso } from './event-time.util';

/**
 * card-show-sales.service.ts — §CARDSHOW-BOLETOS §11 (E3): «Ventas» de un evento. SOLO lectura, `super_admin`. Las cifras
 * salen de lo guardado (no de Stripe en vivo), en centavos enteros. Salvo `reserved|pending`, todo sale de compras con
 * `paidAt`: la compra nunca honrada (`auto`) y sus filas no entran en nada.
 */

export interface Qty {
  qty: number;
  cents: number;
}

export interface Money {
  grossCents: number;
  cardCents: number;
  cashCents: number;
  refundedCents: number;
  disputedCents: number;
  netCents: number;
  feeCents: number;
  /** Compras de tarjeta cobradas cuya comisión todavía no llega. */
  feeMissing: number;
  pendingCents: number;
}

const paidSelect = {
  totalCents: true,
  paymentMethod: true,
  stripeFeeCents: true,
  refunds: { where: { reversedAt: null }, select: { source: true, amountCents: true } },
} satisfies Prisma.CardShowTicketOrderSelect;

type PaidOrder = {
  totalCents: number;
  paymentMethod: CardShowOrderPayMethod | null;
  stripeFeeCents: number | null;
  refunds: { source: CardShowRefundSource; amountCents: number }[];
};

const sum = <T>(rows: readonly T[], of: (row: T) => number): number => rows.reduce((total, row) => total + of(row), 0);

/** La aritmética de §11, una sola vez para el boleto del día y para el Pase anual. `orders`: SOLO cobradas. */
export function moneyOf(orders: readonly PaidOrder[], pendingCents: number): Money {
  const grossCents = sum(orders, (o) => o.totalCents);
  const by = (m: CardShowOrderPayMethod) => sum(orders.filter((o) => o.paymentMethod === m), (o) => o.totalCents);
  const refunds = orders.flatMap((o) => o.refunds);
  const refundedCents = sum(refunds.filter((r) => r.source !== 'dispute'), (r) => r.amountCents);
  const disputedCents = sum(refunds.filter((r) => r.source === 'dispute'), (r) => r.amountCents);
  return {
    grossCents,
    cardCents: by('card'),
    cashCents: by('cash'),
    refundedCents,
    disputedCents,
    netCents: grossCents - refundedCents - disputedCents,
    feeCents: sum(orders, (o) => o.stripeFeeCents ?? 0),
    feeMissing: orders.filter((o) => o.paymentMethod === 'card' && o.stripeFeeCents === null).length,
    pendingCents,
  };
}

const qtyOf = (cents: readonly number[]): Qty => ({ qty: cents.length, cents: sum(cents, (c) => c) });

/** Compra sin cobrar cuyo apartado sigue vivo (misma regla que `liveAt`). */
const livePending = (now: number): Prisma.CardShowTicketOrderWhereInput => ({
  status: 'pending',
  OR: [{ reservedUntil: { gt: new Date(now) } }, { reservedUntil: null, createdAt: { gt: new Date(now - ORDER_NO_CAPACITY_MS) } }],
});

@Injectable()
export class CardShowSalesService {
  constructor(private readonly prisma: PrismaService) {}

  async sales(eventId: string, now: number = Date.now()) {
    // Una sola foto de la base: un cobro que entra a media lectura no descuadra los renglones con el total.
    return this.prisma.$transaction(
      async (tx) => {
        const ev = await tx.cardShowEvent.findUnique({ where: { id: eventId }, include: { days: { orderBy: { date: 'asc' } } } });
        if (!ev) throw BusinessException.notFound();
        const paid = await tx.cardShowTicketOrder.findMany({
          where: { eventId, kind: 'day', paidAt: { not: null } },
          select: { ...paidSelect, tickets: { select: { dayId: true, priceTier: true, entryPriceCents: true } } },
        });
        const pending = await tx.cardShowTicketOrder.aggregate({ where: { eventId, kind: 'day', ...livePending(now) }, _sum: { totalCents: true } });
        const tickets = paid.flatMap((o) => o.tickets);
        // Sin escalón guardado (filas anteriores al Early Bird) = precio del día.
        const tiers = (rows: typeof tickets) => ({
          early: qtyOf(rows.filter((t) => t.priceTier === 'early').map((t) => t.entryPriceCents)),
          day: qtyOf(rows.filter((t) => t.priceTier !== 'early').map((t) => t.entryPriceCents)),
        });

        const dayIds = ev.days.map((d) => d.id);
        const taken = await takenByDay(tx, eventId, dayIds, now);
        const live = await tx.cardShowTicket.groupBy({ by: ['dayId', 'status'], where: { eventId, order: { kind: 'day' }, ...liveAt(now) }, _count: { _all: true } });
        const count = (dayId: string, status: 'valid' | 'reserved') => live.find((r) => r.dayId === dayId && r.status === status)?._count._all ?? 0;

        return {
          days: ev.days.map((d) => ({
            dayId: d.id,
            date: dayToIso(d.date),
            capacity: ev.entryCapacity,
            left: ev.entryCapacity === null ? null : Math.max(0, ev.entryCapacity - (taken.get(d.id) ?? 0)),
            valid: count(d.id, 'valid'),
            reserved: count(d.id, 'reserved'),
            ...tiers(tickets.filter((t) => t.dayId === d.id)),
          })),
          totals: { ...tiers(tickets), ...moneyOf(paid, pending._sum.totalCents ?? 0) },
          pass: ev.days.length ? await this.passSales(tx, Number(dayToIso(ev.days[0].date).slice(0, 4)), now) : null,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  /** El Pase anual del año del evento: bloque propio, no suma en el evento. */
  private async passSales(tx: Prisma.TransactionClient, year: number, now: number) {
    const season = await tx.cardShowPassSeason.findUnique({ where: { year } });
    if (!season) return null;
    const ofSeason = { kind: 'pass' as const, passes: { some: { seasonId: season.id } } };
    const paid = await tx.cardShowTicketOrder.findMany({
      where: { ...ofSeason, paidAt: { not: null } },
      select: { ...paidSelect, _count: { select: { passes: true } } },
    });
    const pending = await tx.cardShowTicketOrder.aggregate({ where: { ...ofSeason, ...livePending(now) }, _sum: { totalCents: true } });
    const live = await tx.cardShowPass.groupBy({ by: ['status'], where: { seasonId: season.id, ...liveAt(now) }, _count: { _all: true } });
    const count = (status: 'valid' | 'reserved') => live.find((r) => r.status === status)?._count._all ?? 0;
    return {
      year,
      capacity: season.capacity,
      left: Math.max(0, season.capacity - count('valid') - count('reserved')),
      valid: count('valid'),
      reserved: count('reserved'),
      qty: sum(paid, (o) => o._count.passes),
      ...moneyOf(paid, pending._sum.totalCents ?? 0),
    };
  }
}
