import { HttpStatus, Injectable } from '@nestjs/common';
import { CardShowOrderChannel, CardShowOrderKind, CardShowOrderPayMethod, CardShowPriceTier, CardShowRefundSource, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { BusinessException } from '../../../common/business.exception';
import { assertEnumFilter, parseEnumFilter } from '../../../common/enum-filter';
import { AuditService } from '../../audit/audit.service';
import { CardShowThrottleService } from '../card-show-throttle.service';
import { csvDocument } from '../csv.util';
import { holdingNow, liveAt, takenByDay } from './card-show-boletos.service';
import { EXPORT_PURPOSES, ExportPurpose } from './card-show-events.constants';
import { ORDER_NO_CAPACITY_MS } from './card-show-order-lock.util';
import { normText } from './contact.util';
import { dayToIso } from './event-time.util';
import { cappedReturns, ReturnRow } from './refund-cap.util';

/**
 * card-show-sales.service.ts — §CARDSHOW-BOLETOS §11 (E3): «Ventas» y «Asistentes» de un evento. SOLO lectura,
 * `super_admin`. ⛔ De asistentes: nunca correo, celular, id de compra, token ni código. Las cifras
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

export const paidSelect = {
  totalCents: true,
  paymentMethod: true,
  stripeFeeCents: true,
  // Todas las filas de la compra: el tope es por acumulado (`cappedReturns` descarta las revertidas).
  refunds: { select: { id: true, source: true, amountCents: true, refundedAt: true, reversedAt: true } },
} satisfies Prisma.CardShowTicketOrderSelect;

type PaidOrder = {
  totalCents: number;
  paymentMethod: CardShowOrderPayMethod | null;
  stripeFeeCents: number | null;
  refunds: (ReturnRow & { source: CardShowRefundSource })[];
};

const sum = <T>(rows: readonly T[], of: (row: T) => number): number => rows.reduce((total, row) => total + of(row), 0);

/** La aritmética de §11, una sola vez para el boleto del día y para el Pase anual. `orders`: SOLO cobradas. */
export function moneyOf(orders: readonly PaidOrder[], pendingCents: number): Money {
  const grossCents = sum(orders, (o) => o.totalCents);
  const by = (m: CardShowOrderPayMethod) => sum(orders.filter((o) => o.paymentMethod === m), (o) => o.totalCents);
  // CSB-67: topado por compra, igual que Finanzas.
  const refunds = orders.flatMap((o) => cappedReturns(o.totalCents, o.refunds));
  const refundedCents = sum(refunds.filter((r) => r.row.source !== 'dispute'), (r) => r.cents);
  const disputedCents = sum(refunds.filter((r) => r.row.source === 'dispute'), (r) => r.cents);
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
const livePending = (now: number, db: Prisma.TransactionClient): Prisma.CardShowTicketOrderWhereInput => ({
  status: 'pending',
  OR: [holdingNow(now, db), { reservedUntil: null, createdAt: { gt: new Date(now - ORDER_NO_CAPACITY_MS) } }],
});

// ───────────────────────────── asistentes ─────────────────────────────

export const ATTENDEES_PAGE_SIZE = 50;
// Clase E de §0-Q: el dominio es el enum de Prisma, sin transcribirlo.
export const ATTENDEE_KINDS = Object.values(CardShowOrderKind);
export const ATTENDEE_TIERS = Object.values(CardShowPriceTier);
export const ATTENDEE_ORIGINS = Object.values(CardShowOrderChannel);
export const ATTENDEE_ARRIVED = ['yes', 'no'] as const;

/** Parámetros crudos de la consulta. */
export interface AttendeeQuery {
  kind?: unknown;
  dayId?: unknown;
  tier?: unknown;
  origin?: unknown;
  arrived?: unknown;
  q?: unknown;
  page?: unknown;
}

interface AttendeeFilters {
  kind: (typeof ATTENDEE_KINDS)[number];
  dayId?: string;
  tier?: (typeof ATTENDEE_TIERS)[number];
  origin?: (typeof ATTENDEE_ORIGINS)[number];
  arrived?: (typeof ATTENDEE_ARRIVED)[number];
  q?: string;
}

export interface Attendee {
  kind: 'day' | 'pass';
  id: string;
  attendee: string;
  isMinor: boolean;
  date: string | null;
  tier: 'early' | 'day' | null;
  priceCents: number;
  origin: 'online' | 'door';
  paymentMethod: CardShowOrderPayMethod | null;
  arrivals: string[];
  used: number | null;
  entries: number | null;
  order: { number: string; buyerName: string };
}

const bad = (field: string): BusinessException => BusinessException.badRequest('VALIDATION_ERROR', `invalid ${field}`, { field });

const orderSelect = { number: true, buyerFirstName: true, buyerLastName: true, channel: true, paymentMethod: true } satisfies Prisma.CardShowTicketOrderSelect;
type AttendeeOrder = Prisma.CardShowTicketOrderGetPayload<{ select: typeof orderSelect }>;

const person = (row: { id: string; firstName: string; lastName: string; isMinor: boolean }, order: AttendeeOrder) => ({
  id: row.id,
  attendee: `${row.firstName} ${row.lastName}`,
  isMinor: row.isMinor,
  origin: order.channel,
  paymentMethod: order.paymentMethod,
  order: { number: order.number, buyerName: `${order.buyerFirstName} ${order.buyerLastName}` },
});

/** Prisma no escapa los comodines de `LIKE`: `%` y `_` de quien busca son texto. */
const literal = (s: string): string => s.replace(/[\\%_]/g, '\\$&');
/** `q`: nombre (sin acentos ni mayúsculas) o número de compra. */
const matching = (q: string) => [{ nameNorm: { contains: literal(normText(q)) } }, { order: { number: { contains: literal(q), mode: 'insensitive' as const } } }];

const paidOrder = (f: AttendeeFilters) => ({ status: 'paid' as const, ...(f.origin ? { channel: f.origin } : {}) });

// ── CSV (13 columnas, ninguna más) ──
const CSV_HEADER = ['tipo', 'asistente', 'es_menor', 'fecha', 'tarifa', 'precio_mxn', 'origen', 'pago', 'llegadas', 'entradas_usadas', 'entradas', 'numero_compra', 'comprador'];
const pesos = (cents: number): string => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
/** Hora local del evento: `YYYY-MM-DD HH:mm`. */
const localStamp = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

@Injectable()
export class CardShowSalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly throttle: CardShowThrottleService,
  ) {}

  /** `GET …/events/:id/attendees`: solo `valid` de compra `paid`, en páginas de 50. */
  async attendees(eventId: string, raw: AttendeeQuery) {
    const ev = await this.eventOf(eventId);
    const f = this.parseFilters(raw, ev);
    const page = this.parsePage(raw.page);
    const { total, items } = await this.find(ev, f, { skip: (page - 1) * ATTENDEES_PAGE_SIZE, take: ATTENDEES_PAGE_SIZE });
    return { total, page, pageSize: ATTENDEES_PAGE_SIZE, items };
  }

  /** La descarga: los mismos filtros, sin página. `purpose` obligatorio, 10 por hora y bitácora sin nombres ni `q`. */
  async exportAttendees(eventId: string, raw: AttendeeQuery & { purpose?: unknown; purposeNote?: unknown }, actorUserId: string): Promise<string> {
    // `purpose` es un SELECTOR: ausente, vacío o en blanco ⇒ 400 {field, allowed}. No filtra (igual que en contactos).
    const blank = raw.purpose === undefined || (typeof raw.purpose === 'string' && raw.purpose.trim() === '');
    const purpose = assertEnumFilter('purpose', (blank ? '' : raw.purpose) as string, EXPORT_PURPOSES as readonly ExportPurpose[]);
    if (raw.purposeNote !== undefined && typeof raw.purposeNote !== 'string') throw bad('purposeNote');
    const note = (raw.purposeNote as string | undefined)?.trim() ?? '';
    if (purpose === 'other' && note === '') throw bad('purposeNote');
    if (note.length > 300 || note.includes('\u0000')) throw bad('purposeNote');
    const ev = await this.eventOf(eventId);
    const f = this.parseFilters(raw, ev);
    const d = await this.throttle.hitAttendeesExport(actorUserId);
    if (!d.allowed) throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'rate limited', { retryAfterSeconds: d.retryAfterSeconds });
    const { items } = await this.find(ev, f, {});
    const csv = csvDocument(
      CSV_HEADER,
      items.map((a) => [
        a.kind === 'day' ? 'boleto' : 'pase',
        a.attendee,
        a.isMinor ? 'sí' : 'no',
        a.date ?? '',
        a.tier === null ? '' : a.tier === 'early' ? 'anticipada' : 'del día',
        pesos(a.priceCents),
        a.origin === 'door' ? 'puerta' : 'en línea',
        a.paymentMethod === null ? '' : a.paymentMethod === 'cash' ? 'efectivo' : 'tarjeta',
        a.arrivals.map((at) => localStamp(at, ev.timezone)).join(' | '),
        a.used ?? '',
        a.entries ?? '',
        a.order.number,
        a.order.buyerName,
      ]),
    );
    await this.audit.log({ actorUserId, action: 'card_show.attendees_export', entityType: 'CardShowEvent', entityId: ev.id, after: { purpose, kind: f.kind, filas: items.length } });
    return csv;
  }

  private async eventOf(eventId: string) {
    const ev = await this.prisma.cardShowEvent.findUnique({ where: { id: eventId }, include: { days: true } });
    if (!ev) throw BusinessException.notFound();
    return ev;
  }

  private parseFilters(raw: AttendeeQuery, ev: { days: { id: string }[] }): AttendeeFilters {
    const kind = parseEnumFilter('kind', raw.kind, ATTENDEE_KINDS) ?? 'day';
    const tier = parseEnumFilter('tier', raw.tier, ATTENDEE_TIERS);
    const origin = parseEnumFilter('origin', raw.origin, ATTENDEE_ORIGINS);
    const arrived = parseEnumFilter('arrived', raw.arrived, ATTENDEE_ARRIVED);
    let dayId: string | undefined;
    if (raw.dayId !== undefined && raw.dayId !== '') {
      if (typeof raw.dayId !== 'string' || !ev.days.some((d) => d.id === raw.dayId)) throw bad('dayId');
      dayId = raw.dayId;
    }
    if (raw.q !== undefined && (typeof raw.q !== 'string' || raw.q.includes('\u0000'))) throw bad('q');
    const q = (raw.q as string | undefined)?.trim().slice(0, 120) || undefined;
    return { kind, dayId, tier, origin, arrived, q };
  }

  private parsePage(raw: unknown): number {
    if (raw === undefined || raw === '') return 1;
    if (typeof raw !== 'string' || !/^\d{1,6}$/.test(raw) || Number(raw) < 1) throw bad('page');
    return Number(raw);
  }

  private find(ev: Prisma.CardShowEventGetPayload<{ include: { days: true } }>, f: AttendeeFilters, slice: { skip?: number; take?: number }): Promise<{ total: number; items: Attendee[] }> {
    return f.kind === 'day' ? this.ticketHolders(ev.id, f, slice) : this.passHolders(ev, f, slice);
  }

  private async ticketHolders(eventId: string, f: AttendeeFilters, slice: { skip?: number; take?: number }) {
    const where: Prisma.CardShowTicketWhereInput = {
      eventId,
      status: 'valid',
      order: paidOrder(f),
      ...(f.dayId ? { dayId: f.dayId } : {}),
      ...(f.tier ? { priceTier: f.tier } : {}),
      ...(f.arrived ? { arrivals: f.arrived === 'yes' ? { some: {} } : { none: {} } } : {}),
      ...(f.q ? { OR: matching(f.q) } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.cardShowTicket.count({ where }),
      this.prisma.cardShowTicket.findMany({
        where,
        orderBy: [{ nameNorm: 'asc' }, { day: { date: 'asc' } }, { id: 'asc' }],
        include: { day: { select: { date: true } }, arrivals: { orderBy: { arrivedAt: 'asc' } }, order: { select: orderSelect } },
        ...slice,
      }),
    ]);
    const items: Attendee[] = rows.map((t) => ({
      kind: 'day',
      ...person(t, t.order),
      date: t.day ? dayToIso(t.day.date) : null,
      tier: t.priceTier,
      priceCents: t.entryPriceCents,
      arrivals: t.arrivals.map((a) => a.arrivedAt.toISOString()),
      used: null,
      entries: null,
    }));
    return { total, items };
  }

  /** Los pases del año del evento, si cuenta para el Pase; llegadas, las de esta edición. Sin día ni tarifa. */
  private async passHolders(ev: Prisma.CardShowEventGetPayload<{ include: { days: true } }>, f: AttendeeFilters, slice: { skip?: number; take?: number }) {
    if (!ev.passEligible || ev.days.length === 0) return { total: 0, items: [] as Attendee[] };
    const year = Number(ev.days.map((d) => dayToIso(d.date)).sort()[0].slice(0, 4));
    const here = { eventId: ev.id };
    const where: Prisma.CardShowPassWhereInput = {
      season: { year },
      status: 'valid',
      order: paidOrder(f),
      ...(f.arrived ? { entries: f.arrived === 'yes' ? { some: here } : { none: here } } : {}),
      ...(f.q ? { OR: matching(f.q) } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.cardShowPass.count({ where }),
      this.prisma.cardShowPass.findMany({
        where,
        orderBy: [{ nameNorm: 'asc' }, { id: 'asc' }],
        include: { season: { select: { entries: true } }, entries: { orderBy: { arrivedAt: 'asc' } }, order: { select: orderSelect } },
        ...slice,
      }),
    ]);
    const items: Attendee[] = rows.map((p) => ({
      kind: 'pass',
      ...person(p, p.order),
      date: null,
      tier: null,
      priceCents: p.priceCents,
      arrivals: p.entries.filter((e) => e.eventId === ev.id).map((e) => e.arrivedAt.toISOString()),
      used: p.entries.length,
      entries: p.season.entries,
    }));
    return { total, items };
  }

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
        const pending = await tx.cardShowTicketOrder.aggregate({ where: { eventId, kind: 'day', ...livePending(now, tx) }, _sum: { totalCents: true } });
        const tickets = paid.flatMap((o) => o.tickets);
        // Sin escalón guardado (filas anteriores al Early Bird) = precio del día.
        const tiers = (rows: typeof tickets) => ({
          early: qtyOf(rows.filter((t) => t.priceTier === 'early').map((t) => t.entryPriceCents)),
          day: qtyOf(rows.filter((t) => t.priceTier !== 'early').map((t) => t.entryPriceCents)),
        });

        const dayIds = ev.days.map((d) => d.id);
        const taken = await takenByDay(tx, eventId, dayIds, now);
        const live = await tx.cardShowTicket.groupBy({ by: ['dayId', 'status'], where: { eventId, order: { kind: 'day' }, ...liveAt(now, tx) }, _count: { _all: true } });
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
    const pending = await tx.cardShowTicketOrder.aggregate({ where: { ...ofSeason, ...livePending(now, tx) }, _sum: { totalCents: true } });
    const live = await tx.cardShowPass.groupBy({ by: ['status'], where: { seasonId: season.id, ...liveAt(now, tx) }, _count: { _all: true } });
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
