/**
 * card-show-gate.service.ts — §CARDSHOW-PUERTA §2 (E6): la puerta. Escanear, marcar llegada, buscar y resumen del día.
 *
 * El resultado sigue el orden de §2.2 (el primero que aplica) y **solo `ok` escribe**: una llegada del boleto o una entrada
 * del pase, con la fila del boleto o pase bloqueada (`FOR UPDATE`) y todo releído dentro. ⛔ Nunca correo, celular ni
 * montos en las respuestas; el código y la búsqueda no se escriben en ningún log.
 */
import { Injectable, Logger } from '@nestjs/common';
import { CardShowOrderChannel, CardShowPriceTier, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { BusinessException } from '../../../common/business.exception';
import { CardShowTokensService } from '../card-show-tokens.service';
import { CardShowMailService } from '../card-show-mail.service';
import { normText } from './contact.util';
import { isDoorOpen } from './card-show-door.util';
import { isCurrentEvent, eventWindow } from './event-stage.util';
import { dayToIso, todayInTz, zonedInstant } from './event-time.util';

export type GateResult =
  | 'unknown'
  | 'not_paid'
  | 'void'
  | 'other_event'
  | 'wrong_day'
  | 'already'
  | 'used_up'
  | 'too_early'
  | 'ok';
export type GateKind = 'day' | 'pass';

export interface GateAnswer {
  result: GateResult;
  kind: GateKind | null;
  id: string | null;
  attendee: string | null;
  isMinor: boolean | null;
  number: string | null;
  tier: CardShowPriceTier | null;
  date: string | null;
  arrivedAt: string | null;
  opensFor: string | null;
  used: number | null;
  entries: number | null;
}

export interface GateItem {
  kind: GateKind;
  id: string;
  attendee: string;
  isMinor: boolean;
  number: string;
  origin: CardShowOrderChannel;
  date: string | null;
  arrivedAt: string | null;
  used: number | null;
  entries: number | null;
}

export interface GateSummary {
  event: { name: string } | null;
  day: { date: string; opensAt: string; closesAt: string } | null;
  sold: number;
  arrived: number;
  toArrive: number;
  passArrived: number;
  door: { card: number; cash: number };
  cashCents: number;
  pendingCount: number;
  sells: { card: boolean; cash: boolean };
}

export const GATE_SEARCH_MAX = 20;
export const GATE_SEARCH_MIN_Q = 2;
export const GATE_SEARCH_MAX_Q = 100;

/** §11.2: hasta cuándo «Reintentar» recibe el mismo `ok` que se perdió. */
export const GATE_RETRY_MS = 5 * 60_000;

/** La misma lectura o toque que dejó esa fila, repetida a tiempo. Sin `attemptId` nunca lo es. */
const isRetry = (row: { attemptId: string | null; arrivedAt: Date }, attemptId: string | undefined, nowMs: number): boolean =>
  !!attemptId && row.attemptId === attemptId && nowMs - row.arrivedAt.getTime() <= GATE_RETRY_MS;

const CODE_RE = /^[A-Za-z0-9_-]{22}$/;
const ID_RE = /^[A-Za-z0-9-]{1,64}$/;
const NUMBER_RE = /^(?:cs-)?(\d{1,12})$/i;

/** Prisma no escapa los comodines de `LIKE`: `%` y `_` de quien busca son texto. */
const literal = (s: string): string => s.replace(/[\\%_]/g, '\\$&');

const DAY_INCLUDE = { event: true } satisfies Prisma.CardShowEventDayInclude;
type DayRow = Prisma.CardShowEventDayGetPayload<{ include: typeof DAY_INCLUDE }>;

const TICKET_INCLUDE = {
  order: { select: { status: true, number: true } },
  event: true,
  day: true,
  arrivals: true,
} satisfies Prisma.CardShowTicketInclude;

const PASS_INCLUDE = {
  order: { select: { status: true, number: true } },
  season: true,
  entries: true,
  refunds: { select: { source: true, reversedAt: true } },
} satisfies Prisma.CardShowPassInclude;

const empty = (result: GateResult): GateAnswer => ({
  result,
  kind: null,
  id: null,
  attendee: null,
  isMinor: null,
  number: null,
  tier: null,
  date: null,
  arrivedAt: null,
  opensFor: null,
  used: null,
  entries: null,
});

/** Entradas que el pase todavía puede tener: las de la temporada menos las devueltas. */
const passEntriesAllowed = (p: { season: { entries: number }; refunds: { source: string; reversedAt: Date | null }[] }): number =>
  Math.max(0, p.season.entries - p.refunds.filter((r) => !r.reversedAt && (r.source === 'cancel' || r.source === 'yearend')).length);

@Injectable()
export class CardShowGateService {
  private readonly logger = new Logger(CardShowGateService.name);
  /** Boletos sin día ya avisados por este proceso (además, el correo lleva llave de idempotencia). */
  private readonly alerted = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: CardShowMailService,
  ) {}

  // ───────────────────────────── evento y día del mostrador (§2) ─────────────────────────────

  /**
   * Días de eventos no legados ni cancelados cuya fecha local es HOY. Primero los anunciados y, entre ellos, el que abre
   * antes. Sin solape de eventos vigentes son 0 o 1.
   */
  async todayDays(nowMs: number, db: Prisma.TransactionClient = this.prisma): Promise<DayRow[]> {
    const around = 2 * 86_400_000;
    const rows = await db.cardShowEventDay.findMany({
      where: { date: { gte: new Date(nowMs - around), lte: new Date(nowMs + around) }, event: { isLegacy: false, cancelledAt: null } },
      include: DAY_INCLUDE,
    });
    const rank = (d: DayRow): number => (d.event.announceAt && d.event.announceAt.getTime() <= nowMs ? 0 : 1);
    const opens = (d: DayRow): number => zonedInstant(dayToIso(d.date), d.opensAt, d.event.timezone);
    return rows
      .filter((d) => dayToIso(d.date) === todayInTz(nowMs, d.event.timezone))
      .sort((a, b) => rank(a) - rank(b) || opens(a) - opens(b) || a.id.localeCompare(b.id));
  }

  /** El evento vigente (§CARDSHOW-EVENTOS §2.1); si hay varios, el que empieza antes. */
  async currentEvent(nowMs: number) {
    const events = await this.prisma.cardShowEvent.findMany({
      where: { isLegacy: false, cancelledAt: null, announceAt: { not: null, lte: new Date(nowMs) } },
      include: { days: true },
    });
    return (
      events
        .filter((e) => isCurrentEvent(e, e.days, nowMs))
        .sort((a, b) => (eventWindow(a, a.days).start ?? Infinity) - (eventWindow(b, b.days).start ?? Infinity))[0] ?? null
    );
  }

  // ───────────────────────────── escanear y marcar llegada (§2.1, §2.2) ─────────────────────────────

  async scan(code: string, nowMs: number = Date.now(), attemptId?: string): Promise<GateAnswer> {
    if (!CODE_RE.test(code)) return empty('unknown');
    const codeHash = CardShowTokensService.hash(code);
    const t = await this.prisma.cardShowTicket.findUnique({ where: { codeHash }, select: { id: true } });
    if (t) return this.admit('day', t.id, nowMs, attemptId);
    const p = await this.prisma.cardShowPass.findUnique({ where: { codeHash }, select: { id: true } });
    return p ? this.admit('pass', p.id, nowMs, attemptId) : empty('unknown');
  }

  /** La ÚNICA función que decide y registra una llegada (la usan `scan` y `checkin`). */
  async admit(kind: GateKind, id: string, nowMs: number = Date.now(), attemptId?: string): Promise<GateAnswer> {
    if (!ID_RE.test(id)) return empty('unknown');
    try {
      return kind === 'day' ? await this.admitTicket(id, nowMs, attemptId) : await this.admitPass(id, nowMs, attemptId);
    } catch (e) {
      // El único (boleto, día) o (pase, evento) chocó con otra lectura que ganó: esta es `already`.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        return kind === 'day' ? this.admitTicket(id, nowMs, attemptId) : this.admitPass(id, nowMs, attemptId);
      }
      throw e;
    }
  }

  private async admitTicket(id: string, nowMs: number, attemptId?: string): Promise<GateAnswer> {
    const answer = await this.prisma.$transaction(async (tx): Promise<GateAnswer | { noDay: string; number: string }> => {
      // Quien espera este candado lee después lo que el anterior confirmó (READ COMMITTED).
      await tx.$queryRaw`SELECT "id" FROM "CardShowTicket" WHERE "id" = ${id} FOR UPDATE`;
      const t = await tx.cardShowTicket.findUnique({ where: { id }, include: TICKET_INCLUDE });
      if (!t) return empty('unknown');
      if (!t.day) return { noDay: t.id, number: t.order.number };

      const date = dayToIso(t.day.date);
      const base: GateAnswer = {
        ...empty('ok'),
        kind: 'day',
        id: t.id,
        attendee: `${t.firstName} ${t.lastName}`,
        isMinor: t.isMinor,
        number: t.order.number,
        tier: t.priceTier,
        date,
      };
      const to = (result: GateResult, extra: Partial<GateAnswer> = {}): GateAnswer => ({ ...base, ...extra, result });

      if (t.status === 'reserved' && t.order.status === 'pending') return to('not_paid');
      const year = (iso: string): number => Number(iso.slice(0, 4));
      const lastYear = year(date) < year(todayInTz(nowMs, t.event.timezone));
      if (t.status !== 'valid' || t.order.status !== 'paid' || t.event.cancelledAt || lastYear) return to('void');

      const today = (await this.todayDays(nowMs, tx)).filter((d) => d.eventId === t.eventId);
      if (today.length === 0) return to('other_event');
      const day = today.find((d) => d.id === t.dayId);
      if (!day) return to('wrong_day');

      const arrival = t.arrivals.find((a) => a.dayId === day.id);
      if (arrival) return to(isRetry(arrival, attemptId, nowMs) ? 'ok' : 'already', { arrivedAt: arrival.arrivedAt.toISOString() });

      const opensAt = zonedInstant(date, day.opensAt, day.event.timezone);
      if (nowMs < opensAt) return to('too_early', { opensFor: new Date(opensAt).toISOString() });

      const row = await tx.cardShowArrival.create({ data: { ticketId: t.id, dayId: day.id, arrivedAt: new Date(nowMs), attemptId } });
      return to('ok', { arrivedAt: row.arrivedAt.toISOString() });
    });
    if ('noDay' in answer) {
      this.alertNoDay(answer.noDay, answer.number);
      return empty('unknown');
    }
    return answer;
  }

  private async admitPass(id: string, nowMs: number, attemptId?: string): Promise<GateAnswer> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "CardShowPass" WHERE "id" = ${id} FOR UPDATE`;
      const p = await tx.cardShowPass.findUnique({ where: { id }, include: PASS_INCLUDE });
      if (!p) return empty('unknown');

      const allowed = passEntriesAllowed(p);
      const base: GateAnswer = {
        ...empty('ok'),
        kind: 'pass',
        id: p.id,
        attendee: `${p.firstName} ${p.lastName}`,
        isMinor: p.isMinor,
        number: p.order.number,
        used: p.entries.length,
        entries: allowed,
      };
      const to = (result: GateResult, extra: Partial<GateAnswer> = {}): GateAnswer => ({ ...base, ...extra, result });

      if (p.status === 'reserved' && p.order.status === 'pending') return to('not_paid');
      const lastYear = p.season.year < Number(todayInTz(nowMs, p.season.timezone).slice(0, 4));
      // Un pase no es de la edición de la que cuelga su compra: cancelar esa edición no lo anula (§CARDSHOW-BOLETOS §3).
      if (p.status !== 'valid' || p.order.status !== 'paid' || lastYear) return to('void');

      const day = (await this.todayDays(nowMs, tx)).find((d) => d.event.passEligible && d.date.getUTCFullYear() === p.season.year);
      if (!day) return to('other_event');

      const entry = p.entries.find((e) => e.eventId === day.eventId);
      if (entry) return to(isRetry(entry, attemptId, nowMs) ? 'ok' : 'already', { arrivedAt: entry.arrivedAt.toISOString() });
      if (p.entries.length >= allowed) return to('used_up');

      const opensFor = zonedInstant(dayToIso(day.date), day.opensAt, day.event.timezone) - p.season.earlyMinutes * 60_000;
      if (nowMs < opensFor) return to('too_early', { opensFor: new Date(opensFor).toISOString() });

      const row = await tx.cardShowPassEntry.create({ data: { passId: p.id, eventId: day.eventId, dayId: day.id, arrivedAt: new Date(nowMs), attemptId } });
      return to('ok', { arrivedAt: row.arrivedAt.toISOString(), used: p.entries.length + 1 });
    });
  }

  /** §CARDSHOW-BOLETOS §7: un boleto sin día no debería existir. Alerta interna, sin datos personales; no escribe filas. */
  private alertNoDay(ticketId: string, orderNumber: string): void {
    if (this.alerted.has(ticketId)) return;
    this.alerted.add(ticketId);
    this.logger.warn(`Card Show: boleto ${ticketId} sin día leído en la puerta.`);
    void this.mail.sendTicketWithoutDayAlert(ticketId, orderNumber).then((sent) => {
      if (!sent) this.alerted.delete(ticketId);
    });
  }

  // ───────────────────────────── búsqueda (§2.1) ─────────────────────────────

  /** Solo `valid` de compra `paid`: boletos del evento del mostrador (todos sus días) y pases de su año si cuenta para el pase. */
  async search(qRaw: unknown, nowMs: number = Date.now()): Promise<{ items: GateItem[] }> {
    if (qRaw !== undefined && typeof qRaw !== 'string') throw this.badQ();
    const q = (qRaw ?? '').trim();
    if (q.length > GATE_SEARCH_MAX_Q || q.includes('\u0000')) throw this.badQ();
    if (q.length < GATE_SEARCH_MIN_Q) return { items: [] };

    const [today] = await this.todayDays(nowMs);
    const event = today?.event ?? (await this.currentEvent(nowMs));
    if (!event) return { items: [] };

    // Un número de compra se busca exacto; lo demás, por nombre; un código pegado, por su huella.
    const or: Array<{ nameNorm?: { contains: string }; order?: { number: string }; codeHash?: string }> = [];
    const num = NUMBER_RE.exec(q);
    if (num) or.push({ order: { number: `CS-${num[1].padStart(6, '0')}` } });
    else {
      const name = normText(q);
      if (name.length >= GATE_SEARCH_MIN_Q) or.push({ nameNorm: { contains: literal(name) } });
    }
    if (CODE_RE.test(q)) or.push({ codeHash: CardShowTokensService.hash(q) });
    if (or.length === 0) return { items: [] };

    const firstDay = await this.prisma.cardShowEventDay.findFirst({ where: { eventId: event.id }, orderBy: { date: 'asc' } });
    const passYear = event.passEligible && firstDay ? firstDay.date.getUTCFullYear() : null;

    const ticketWhere: Prisma.CardShowTicketWhereInput = { eventId: event.id, status: 'valid', order: { status: 'paid' }, dayId: { not: null }, OR: or };
    const passWhere: Prisma.CardShowPassWhereInput | null =
      passYear === null ? null : { status: 'valid', order: { status: 'paid' }, season: { year: passYear }, OR: or };

    // Primero quien no ha llegado; dentro de cada grupo, por nombre.
    const group = async (arrived: boolean): Promise<GateItem[]> => {
      const [tickets, passes] = await Promise.all([
        this.prisma.cardShowTicket.findMany({
          where: { ...ticketWhere, arrivals: arrived ? { some: {} } : { none: {} } },
          include: { order: { select: { number: true, channel: true } }, day: true, arrivals: true },
          orderBy: [{ nameNorm: 'asc' }, { id: 'asc' }],
          take: GATE_SEARCH_MAX,
        }),
        passWhere
          ? this.prisma.cardShowPass.findMany({
              where: { ...passWhere, entries: arrived ? { some: { eventId: event.id } } : { none: { eventId: event.id } } },
              include: { order: { select: { number: true, channel: true } }, season: true, entries: true, refunds: { select: { source: true, reversedAt: true } } },
              orderBy: [{ nameNorm: 'asc' }, { id: 'asc' }],
              take: GATE_SEARCH_MAX,
            })
          : Promise.resolve([]),
      ]);
      const rows: Array<{ norm: string; item: GateItem }> = [
        ...tickets.map((t) => ({
          norm: t.nameNorm,
          item: {
            kind: 'day' as const,
            id: t.id,
            attendee: `${t.firstName} ${t.lastName}`,
            isMinor: t.isMinor,
            number: t.order.number,
            origin: t.order.channel,
            date: t.day ? dayToIso(t.day.date) : null,
            arrivedAt: t.arrivals.find((a) => a.dayId === t.dayId)?.arrivedAt.toISOString() ?? null,
            used: null,
            entries: null,
          },
        })),
        ...passes.map((p) => ({
          norm: p.nameNorm,
          item: {
            kind: 'pass' as const,
            id: p.id,
            attendee: `${p.firstName} ${p.lastName}`,
            isMinor: p.isMinor,
            number: p.order.number,
            origin: p.order.channel,
            date: null,
            arrivedAt: p.entries.find((e) => e.eventId === event.id)?.arrivedAt.toISOString() ?? null,
            used: p.entries.length,
            entries: passEntriesAllowed(p),
          },
        })),
      ];
      return rows.sort((a, b) => a.norm.localeCompare(b.norm) || a.item.id.localeCompare(b.item.id)).map((r) => r.item);
    };

    const items = await group(false);
    if (items.length < GATE_SEARCH_MAX) items.push(...(await group(true)));
    return { items: items.slice(0, GATE_SEARCH_MAX) };
  }

  private badQ(): BusinessException {
    return BusinessException.badRequest('VALIDATION_ERROR', 'invalid q', { field: 'q' });
  }

  // ───────────────────────────── resumen del día (§2.1) ─────────────────────────────

  /** §2.1 + E7: `door` = boletos `valid` de hoy vendidos en la puerta; `sells` = qué se puede cobrar AHORA. */
  async summary(nowMs: number = Date.now()): Promise<GateSummary> {
    const [day] = await this.todayDays(nowMs);
    let sold = 0;
    let arrived = 0;
    let passArrived = 0;
    const atDoor = { card: 0, cash: 0 };
    let cashCents = 0;
    let pendingCount = 0;
    if (day) {
      const sameDay: Prisma.CardShowTicketOrderWhereInput = { channel: 'door', tickets: { some: { dayId: day.id } } };
      const where: Prisma.CardShowTicketWhereInput = { dayId: day.id, status: 'valid', order: { status: 'paid' } };
      const byMethod = (paymentMethod: 'card' | 'cash') =>
        this.prisma.cardShowTicket.count({ where: { ...where, order: { status: 'paid', channel: 'door', paymentMethod } } });
      const cash = await this.prisma.cardShowTicketOrder.aggregate({ where: { ...sameDay, paymentMethod: 'cash', paidAt: { not: null } }, _sum: { totalCents: true } });
      cashCents = cash._sum.totalCents ?? 0;
      pendingCount = await this.prisma.cardShowTicketOrder.count({ where: { ...sameDay, status: 'pending', reservedUntil: { gt: new Date(nowMs) } } });
      [sold, arrived, passArrived, atDoor.card, atDoor.cash] = await Promise.all([
        this.prisma.cardShowTicket.count({ where }),
        this.prisma.cardShowTicket.count({ where: { ...where, arrivals: { some: { dayId: day.id } } } }),
        this.prisma.cardShowPassEntry.count({ where: { dayId: day.id } }),
        byMethod('card'),
        byMethod('cash'),
      ]);
    }
    const open = day ? isDoorOpen(day, day.event.timezone, nowMs) : false;
    return {
      event: day ? { name: day.event.name } : null,
      day: day ? { date: dayToIso(day.date), opensAt: day.opensAt, closesAt: day.closesAt } : null,
      sold,
      arrived,
      toArrive: sold - arrived,
      passArrived,
      door: atDoor,
      cashCents,
      pendingCount,
      sells: { card: open && day!.event.doorCardEnabled, cash: open && day!.event.cashEnabled },
    };
  }
}
