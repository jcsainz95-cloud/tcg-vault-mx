/**
 * card-show-e3-seed.ts — siembra de compras, boletos y pases de las suites de §CARDSHOW-BOLETOS E3 («ver ventas»). Escribe
 * directo en la base con las filas tal como las dejan E2a/E2b. Datos inventados.
 */
import { randomBytes } from 'crypto';
import { E2EHarness } from './e2e-app';
import { nameNormOf } from '../../../src/modules/card-show/eventos/contact.util';

export interface TicketSpec {
  dayId: string | null;
  cents?: number;
  tier?: 'early' | 'day' | null;
  status?: 'reserved' | 'valid' | 'expired' | 'cancelled' | 'refunded';
  first?: string;
  last?: string;
  minor?: boolean;
  /** Llegadas (instantes ISO) en su día. */
  arrivals?: string[];
}
export interface PassSpec {
  seasonId: string;
  cents?: number;
  status?: 'reserved' | 'valid' | 'expired' | 'cancelled' | 'refunded';
  first?: string;
  last?: string;
  minor?: boolean;
  entries?: { eventId: string; dayId: string; arrivedAt: string }[];
}
export type RefundSpec = { cents: number; source: 'cancel' | 'yearend' | 'manual' | 'dispute' | 'auto'; reversed?: boolean };

export function cardShowSeed(h: E2EHarness, run: string) {
  const eventIds: string[] = [];
  const years: number[] = [];
  let seq = 0;

  const event = async (over: Record<string, unknown> = {}, dates: string[] = ['2027-04-17', '2027-04-18']) => {
    const ev = await h.prisma.cardShowEvent.create({
      data: {
        slug: `${run}-${++seq}`,
        name: `Evento ${run}`,
        shortName: 'CSB',
        venueName: 'Sede de prueba',
        entryPriceCents: 10000,
        announceAt: new Date('2027-01-01T00:00:00Z'),
        salesOpenAt: new Date('2027-01-15T00:00:00Z'),
        salesCloseAt: new Date(`${dates[dates.length - 1]}T23:00:00Z`),
        ...over,
        days: { create: dates.map((d) => ({ date: new Date(`${d}T00:00:00Z`), opensAt: '10:00', closesAt: '20:00' })) },
      },
      include: { days: { orderBy: { date: 'asc' } } },
    });
    eventIds.push(ev.id);
    return ev;
  };

  const season = async (year: number, over: Record<string, unknown> = {}) => {
    years.push(year);
    return h.prisma.cardShowPassSeason.create({ data: { year, priceCents: 15000, capacity: 200, ...over } });
  };

  /** Una compra. Sin `over`: en línea, con tarjeta, cobrada y con su comisión. */
  const order = async (eventId: string, o: { tickets?: TicketSpec[]; passes?: PassSpec[]; refunds?: RefundSpec[]; over?: Record<string, unknown> }) => {
    const n = ++seq;
    const tickets = o.tickets ?? [];
    const passes = o.passes ?? [];
    const total = tickets.reduce((s, t) => s + (t.cents ?? 10000), 0) + passes.reduce((s, p) => s + (p.cents ?? 15000), 0);
    const row = await h.prisma.cardShowTicketOrder.create({
      data: {
        number: `CS-${run}-${String(n).padStart(4, '0')}`,
        eventId,
        kind: passes.length ? 'pass' : 'day',
        buyerFirstName: 'Quien',
        buyerLastName: `Paga ${n}`,
        buyerPhone: '5500000000',
        buyerEmail: `${run}-${n}@csb.local`,
        mailboxHmac: `${run}-mb-${n}`,
        totalCents: total,
        status: 'paid',
        paymentMethod: 'card',
        paidAt: new Date('2027-02-01T12:00:00Z'),
        stripeFeeCents: 500,
        consentAt: new Date('2027-02-01T12:00:00Z'),
        privacyVersion: 'x',
        clientKey: `${run}-k-${n}`,
        accessTokenHash: `${run}-t-${n}`,
        ...(o.over ?? {}),
      },
    });
    for (const [i, t] of tickets.entries()) {
      const first = t.first ?? 'Ana';
      const last = t.last ?? 'Prueba';
      await h.prisma.cardShowTicket.create({
        data: {
          orderId: row.id,
          eventId,
          dayId: t.dayId,
          priceTier: t.tier === undefined ? 'day' : t.tier,
          entryPriceCents: t.cents ?? 10000,
          status: t.status ?? 'valid',
          firstName: first,
          lastName: last,
          nameNorm: nameNormOf(first, last),
          isMinor: t.minor ?? false,
          guardianConsentAt: t.minor ? new Date('2027-02-01T12:00:00Z') : null,
          codeHash: `${run}-c-${n}-${i}-${randomBytes(4).toString('hex')}`,
          arrivals: { create: (t.arrivals ?? []).map((at) => ({ dayId: t.dayId as string, arrivedAt: new Date(at) })) },
        },
      });
    }
    for (const [i, p] of passes.entries()) {
      const first = p.first ?? 'Ana';
      const last = p.last ?? 'Prueba';
      await h.prisma.cardShowPass.create({
        data: {
          orderId: row.id,
          seasonId: p.seasonId,
          priceCents: p.cents ?? 15000,
          onCancel: 'share',
          status: p.status ?? 'valid',
          firstName: first,
          lastName: last,
          nameNorm: nameNormOf(first, last),
          isMinor: p.minor ?? false,
          guardianConsentAt: p.minor ? new Date('2027-02-01T12:00:00Z') : null,
          codeHash: `${run}-p-${n}-${i}-${randomBytes(4).toString('hex')}`,
          entries: { create: (p.entries ?? []).map((e) => ({ eventId: e.eventId, dayId: e.dayId, arrivedAt: new Date(e.arrivedAt) })) },
        },
      });
    }
    for (const [i, r] of (o.refunds ?? []).entries()) {
      await h.prisma.cardShowRefund.create({
        data: { orderId: row.id, amountCents: r.cents, source: r.source, stripeRefundId: `${run}-r-${n}-${i}`, refundedAt: new Date('2027-02-02T12:00:00Z'), reversedAt: r.reversed ? new Date('2027-02-03T12:00:00Z') : null },
      });
    }
    return row;
  };

  const wipe = async () => {
    const p = h.prisma;
    const where = { order: { eventId: { in: eventIds } } };
    await p.cardShowRefund.deleteMany({ where });
    await p.cardShowPass.deleteMany({ where });
    await p.cardShowTicket.deleteMany({ where });
    await p.cardShowTicketOrder.deleteMany({ where: { eventId: { in: eventIds } } });
    await p.cardShowPassSeason.deleteMany({ where: { year: { in: years } } });
    await p.cardShowContact.deleteMany({ where: { email: { startsWith: run } } });
    await p.cardShowEvent.deleteMany({ where: { id: { in: eventIds } } });
    eventIds.length = 0;
    years.length = 0;
  };

  return { event, season, order, wipe };
}
