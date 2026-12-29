import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../../prisma/prisma.service';
import { BusinessException } from '../../../common/business.exception';
import { runSerializable } from '../../../common/serializable-retry';
import { liveAt, occupyingCapacity } from './card-show-boletos.service';
import { CardShowPageCache } from './card-show-page.cache';
import { AuditService } from '../../audit/audit.service';
import { CardShowMostradorService } from '../card-show-mostrador.service';
import { CONTACT_SETTINGS_KEY, LEGACY_EVENT_SLUG, WHATSAPP_RE } from './card-show-events.constants';
import { ACCOUNT_LIMIT } from './card-show-order-lock.util';
import {
  CreateEventDto,
  CreateExpenseDto,
  CreateSponsorshipDto,
  CreateTournamentDto,
  DuplicateEventDto,
  PatchEventDto,
  PatchExpenseDto,
  PatchSponsorshipDto,
  PatchTableDto,
  PatchTournamentDto,
  PutDaysDto,
  PutTablesDto,
} from './card-show-events.dto';
import { computeStage, eventWindow, EventStage } from './event-stage.util';
import { moneyOf, paidSelect } from './card-show-sales.service';
import { eventSaleState } from './event-sales.util';
import { buildResult, CardShowResult, ResultInputs, ZERO_INPUTS } from './event-result.util';
import { dayToIso, isRealIsoDay, isValidTimezone, todayInTz, zonedInstant } from './event-time.util';
import { computeFollowUp, contactLabel } from './contact.util';

type Tx = Prisma.TransactionClient;
const eventInclude = { days: { orderBy: { date: 'asc' } } } satisfies Prisma.CardShowEventInclude;
type EventWithDays = Prisma.CardShowEventGetPayload<{ include: typeof eventInclude }>;

const bad = (field: string, message = 'invalid value'): BusinessException => BusinessException.badRequest('VALIDATION_ERROR', message, { field });
const conflict = (code: Parameters<typeof BusinessException.conflict>[0], details: Record<string, unknown> = {}): BusinessException =>
  BusinessException.conflict(code, code, details);
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/**
 * card-show-events.service.ts — §CARDSHOW-EVENTOS entrega 1 (docs/API_CONTRACT_CARDSHOW_EVENTOS.md §2.1, §3.1, §7).
 * Panel `super_admin`: eventos, días, entrada única, torneos con premios, mesas 1..N, patrocinios, gastos, reglas,
 * resumen con resultado y pendientes, y el ajuste de WhatsApp. SIN rutas públicas y SIN flujos de dinero (solo se
 * REGISTRA lo que el dueño capturó: mesas, patrocinios y gastos no pasan por la tienda).
 *
 * Reglas que este fichero hace cumplir: el evento LEGADO (dic-2026) es de solo lectura (`CS_EVENT_LEGACY`); la etapa se
 * calcula al leer con el reloj inyectable (`now`); `announceAt` exige evento completo y sin cruce con otro vigente;
 * dinero en centavos enteros 0..100_000_000; cada cambio de dinero deja auditoría SIN datos personales (solo ids y montos).
 */
@Injectable()
export class CardShowEventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly mostrador: CardShowMostradorService,
    private readonly pageCache: CardShowPageCache,
  ) {}

  // ───────────────────────────── lectura ─────────────────────────────

  async list(now: number = Date.now()) {
    const events = await this.prisma.cardShowEvent.findMany({ include: eventInclude, orderBy: [{ createdAt: 'desc' }] });
    const ids = events.map((e) => e.id);
    const [tables, sponsorships, tournaments, tickets] = await Promise.all([
      this.prisma.cardShowTable.groupBy({ by: ['eventId'], where: { eventId: { in: ids } }, _count: { _all: true } }),
      this.prisma.cardShowSponsorship.groupBy({ by: ['eventId'], where: { eventId: { in: ids } }, _count: { _all: true } }),
      this.prisma.cardShowTournament.groupBy({ by: ['eventId'], where: { eventId: { in: ids }, active: true }, _count: { _all: true } }),
      this.prisma.cardShowTicket.groupBy({ by: ['eventId'], where: { eventId: { in: ids }, status: 'valid' }, _count: { _all: true } }),
    ]);
    const c = (rows: { eventId: string; _count: { _all: number } }[], id: string): number => rows.find((r) => r.eventId === id)?._count._all ?? 0;
    const items = events
      .map((e) => ({
        id: e.id,
        slug: e.slug,
        name: e.name,
        shortName: e.shortName,
        isLegacy: e.isLegacy,
        stage: computeStage(e, e.days, now, e.onlineSalesEnabled),
        announceAt: iso(e.announceAt),
        firstDate: e.days.length ? dayToIso(e.days[0].date) : null,
        lastDate: e.days.length ? dayToIso(e.days[e.days.length - 1].date) : null,
        version: e.version,
        kpis: { tables: c(tables, e.id), sponsorships: c(sponsorships, e.id), tournaments: c(tournaments, e.id), ticketsSold: c(tickets, e.id) },
      }))
      // Más reciente arriba: por fecha del primer día (los borradores sin fecha, al principio).
      .sort((a, b) => (b.firstDate ?? '9999').localeCompare(a.firstDate ?? '9999'));
    return { total: items.length, items };
  }

  async get(id: string, now: number = Date.now()) {
    const ev = await this.loadEvent(this.prisma, id);
    const [tournaments, tables, sponsorships, expenses] = await Promise.all([
      this.prisma.cardShowTournament.findMany({ where: { eventId: id }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
      this.prisma.cardShowTable.findMany({ where: { eventId: id }, orderBy: { number: 'asc' }, include: { contact: true } }),
      this.prisma.cardShowSponsorship.findMany({ where: { eventId: id }, orderBy: { id: 'asc' }, include: { contact: true } }),
      this.prisma.cardShowExpense.findMany({ where: { eventId: id }, orderBy: { id: 'asc' } }),
    ]);
    const sold = await this.soldByTournament(this.prisma, tournaments.map((t) => t.id));
    return {
      ...this.eventView(ev, now),
      tournaments: tournaments.map((t) => this.tournamentView(t, sold.get(t.id) ?? 0)),
      tables: tables.map((t) => this.tableView(t)),
      sponsorships: sponsorships.map((s) => this.sponsorshipView(s)),
      expenses: expenses.map((x) => this.expenseView(x)),
    };
  }

  // ───────────────────────────── eventos ─────────────────────────────

  async create(dto: CreateEventDto, actorUserId: string, now: number = Date.now()) {
    this.rejectNulls(dto as unknown as Record<string, unknown>, ['name', 'shortName', 'venueName', 'timezone', 'entryName', 'maxPerOrder', 'doorCardEnabled', 'cashEnabled', 'rules']);
    for (const f of ['name', 'shortName'] as const) if (!dto[f]) throw bad(f, 'required'); // la sede puede llegar después: vacía cuenta como faltante al anunciar
    if (dto.timezone !== undefined && !isValidTimezone(dto.timezone)) throw bad('timezone');
    const salesOpenAt = this.parseDate('salesOpenAt', dto.salesOpenAt);
    const salesCloseAt = this.parseDate('salesCloseAt', dto.salesCloseAt);
    this.assertSalesPair(salesOpenAt ?? null, salesCloseAt ?? null);
    const earlyLastDay = this.parseDay('earlyLastDay', dto.earlyLastDay);
    this.assertEarlyBelowDay(dto.earlyPriceCents ?? null, dto.entryPriceCents ?? null);
    const base = dto.slug ?? this.slugify(dto.shortName as string);
    for (let attempt = 0; attempt < 6; attempt++) {
      const slug = attempt === 0 ? base : `${base}-${randomBytes(2).toString('hex')}`;
      if (slug === LEGACY_EVENT_SLUG) continue;
      try {
        const ev = await this.prisma.cardShowEvent.create({
          data: {
            slug,
            name: dto.name as string,
            shortName: dto.shortName as string,
            venueName: dto.venueName ?? '',
            venueArea: dto.venueArea ?? null,
            venueAddress: dto.venueAddress ?? null,
            ...(dto.timezone ? { timezone: dto.timezone } : {}),
            salesOpenAt: salesOpenAt ?? null,
            salesCloseAt: salesCloseAt ?? null,
            ...(dto.entryName ? { entryName: dto.entryName } : {}),
            entryNote: dto.entryNote ?? null,
            entryPriceCents: dto.entryPriceCents ?? null,
            earlyPriceCents: dto.earlyPriceCents ?? null,
            earlyLastDay: earlyLastDay ?? null,
            entryCapacity: dto.entryCapacity ?? null,
            // §CARDSHOW-BOLETOS §12.1 a): sin mandarlo nace en 5 (el defecto de la base, 10, no se migra).
            maxPerOrder: dto.maxPerOrder ?? ACCOUNT_LIMIT,
            ...(dto.doorCardEnabled !== undefined ? { doorCardEnabled: dto.doorCardEnabled } : {}),
            ...(dto.cashEnabled !== undefined ? { cashEnabled: dto.cashEnabled } : {}),
            tablePriceCents: dto.tablePriceCents ?? null,
            ...(dto.rules ? { rulesJson: dto.rules as unknown as Prisma.InputJsonValue } : {}),
          },
          include: eventInclude,
        });
        await this.audit.log({ actorUserId, action: 'card_show.event_created', entityType: 'CardShowEvent', entityId: ev.id });
        this.pageCache.clear();
        return this.eventView(ev, now);
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue;
        throw e;
      }
    }
    throw conflict('CONFLICT');
  }

  async patch(id: string, dto: PatchEventDto, actorUserId: string, now: number = Date.now()) {
    this.rejectNulls(dto as unknown as Record<string, unknown>, ['name', 'shortName', 'venueName', 'timezone', 'entryName', 'maxPerOrder', 'doorCardEnabled', 'cashEnabled', 'rules', 'onlineSalesEnabled']);
    const announceAt = this.parseDate('announceAt', dto.announceAt);
    const salesOpenAt = this.parseDate('salesOpenAt', dto.salesOpenAt);
    const salesCloseAt = this.parseDate('salesCloseAt', dto.salesCloseAt);
    if (dto.timezone !== undefined && !isValidTimezone(dto.timezone)) throw bad('timezone');
    const earlyLastDay = this.parseDay('earlyLastDay', dto.earlyLastDay);
    const out = await runSerializable(
      this.prisma,
      async (tx) => {
        const ev = await this.loadEvent(tx, id);
        this.assertWritable(ev);
        if (ev.version !== dto.version) throw conflict('CONFLICT', { currentVersion: ev.version });
        const post = {
          announceAt: announceAt === undefined ? ev.announceAt : announceAt,
          salesOpenAt: salesOpenAt === undefined ? ev.salesOpenAt : salesOpenAt,
          salesCloseAt: salesCloseAt === undefined ? ev.salesCloseAt : salesCloseAt,
          timezone: dto.timezone ?? ev.timezone,
          venueName: dto.venueName ?? ev.venueName,
          entryPriceCents: dto.entryPriceCents === undefined ? ev.entryPriceCents : dto.entryPriceCents,
        };
        this.assertSalesPair(post.salesOpenAt, post.salesCloseAt);
        this.assertEarlyBelowDay(dto.earlyPriceCents === undefined ? ev.earlyPriceCents : dto.earlyPriceCents, post.entryPriceCents);
        // §CARDSHOW-BOLETOS §3: la casilla del Pase anual solo cambia antes de anunciar.
        if (dto.passEligible !== undefined && dto.passEligible !== ev.passEligible && ev.announceAt && ev.announceAt.getTime() <= now) throw conflict('CS_EVENT_HAS_PASSES');
        // §7: con boletos vivos la zona no cambia (movería la hora de cada día vendido).
        if (dto.timezone !== undefined && dto.timezone !== ev.timezone) {
          const inUse = await this.daysWithLiveTickets(tx, id, ev.days);
          if (inUse.length) throw conflict('CS_DAY_IN_USE', { dates: inUse });
        }
        const ann = post.announceAt;
        // §CARDSHOW-BOLETOS §3: con ventas vivas no se retira el anuncio.
        if (!ann || ann.getTime() > now) await this.assertNoLiveSales(tx, ev, now);
        if (ann) {
          await this.assertAnnounceable(tx, ev, { ...post, announceAt: ann, days: ev.days }, now);
        }
        // §CARDSHOW-BOLETOS §11: PRENDER (apagado ⇒ prendido) exige el evento completo como para anunciarlo; apagar, nada.
        const flipped = dto.onlineSalesEnabled !== undefined && dto.onlineSalesEnabled !== ev.onlineSalesEnabled;
        if (flipped && dto.onlineSalesEnabled) {
          const tournaments = await tx.cardShowTournament.findMany({ where: { eventId: id }, select: { active: true, dayId: true } });
          const missing = this.missingForAnnounce(post, ev.days, tournaments);
          if (missing.length) throw conflict('CS_EVENT_INCOMPLETE', { missing });
        }
        const data: Prisma.CardShowEventUpdateManyMutationInput = { version: { increment: 1 } };
        const copy = ['name', 'shortName', 'venueName', 'venueArea', 'venueAddress', 'timezone', 'entryName', 'entryNote', 'entryPriceCents', 'earlyPriceCents', 'passEligible', 'onlineSalesEnabled', 'entryCapacity', 'maxPerOrder', 'doorCardEnabled', 'cashEnabled', 'tablePriceCents'] as const;
        for (const k of copy) if ((dto as unknown as Record<string, unknown>)[k] !== undefined) (data as Record<string, unknown>)[k] = (dto as unknown as Record<string, unknown>)[k];
        if (announceAt !== undefined) data.announceAt = announceAt;
        if (salesOpenAt !== undefined) data.salesOpenAt = salesOpenAt;
        if (salesCloseAt !== undefined) data.salesCloseAt = salesCloseAt;
        if (earlyLastDay !== undefined) data.earlyLastDay = earlyLastDay;
        if (dto.rules !== undefined) data.rulesJson = dto.rules as unknown as Prisma.InputJsonValue;
        if (dto.entryCapacity !== undefined && dto.entryCapacity !== null) {
          // §CARDSHOW-BOLETOS §2: el cupo es POR DÍA; un boleto sin día ocupa lugar en todos.
          const rows = await tx.cardShowTicket.groupBy({ by: ['dayId'], where: { eventId: id, ...occupyingCapacity(tx) }, _count: { _all: true } });
          const noDay = rows.find((r) => r.dayId === null)?._count._all ?? 0;
          const sold = noDay + Math.max(0, ...rows.filter((r) => r.dayId !== null).map((r) => r._count._all));
          if (dto.entryCapacity < sold) throw conflict('CS_CAPACITY_BELOW_SOLD', { sold });
        }
        const r = await tx.cardShowEvent.updateMany({ where: { id, version: dto.version }, data });
        if (r.count !== 1) throw conflict('CONFLICT');
        await this.audit.log(
          {
            actorUserId,
            action: 'card_show.event_updated',
            entityType: 'CardShowEvent',
            entityId: id,
            // Solo claves tocadas y montos de la entrada; ⛔ sin textos libres ni datos personales.
            // Prender o apagar la venta es decisión de dinero: además, antes y después.
            ...(flipped ? { before: { onlineSalesEnabled: ev.onlineSalesEnabled } } : {}),
            after: { keys: Object.keys(dto).filter((k) => k !== 'version'), entryPriceCents: post.entryPriceCents, announceAt: iso(post.announceAt), ...(flipped ? { onlineSalesEnabled: dto.onlineSalesEnabled } : {}) },
          },
          tx,
        );
        return this.loadEvent(tx, id);
      },
      { label: 'card-show.event.patch' },
    );
    this.pageCache.clear();
    return this.eventView(out, now);
  }

  async duplicate(id: string, dto: DuplicateEventDto, actorUserId: string, now: number = Date.now()) {
    const copyId = await runSerializable(
      this.prisma,
      async (tx) => {
        const src = await this.loadEvent(tx, id);
        if (src.isLegacy) throw conflict('CS_EVENT_LEGACY'); // el dic-2026 no es plantilla (sin datos reales de entrada ni torneos)
        const name = (dto.name ?? `${src.name} (copia)`).slice(0, 120);
        const shortName = (dto.shortName ?? `${src.shortName} (copia)`).slice(0, 40);
        const slug = `${this.slugify(shortName)}-${randomBytes(3).toString('hex')}`;
        const page = src.pageJson && Object.keys(src.pageJson as object).length > 0 ? src.pageJson : src.pageDraftJson;
        // Copia datos, entrada, torneos, premios, reglas, página y número/precio de mesas. ⛔ SIN fechas, `announceAt`,
        // ventas, contactos, pagos ni gastos: nace en Borrador y la página copiada queda como borrador SIN publicar.
        const ev = await tx.cardShowEvent.create({
          data: {
            slug,
            name,
            shortName,
            venueName: src.venueName,
            venueArea: src.venueArea,
            venueAddress: src.venueAddress,
            timezone: src.timezone,
            entryName: src.entryName,
            entryNote: src.entryNote,
            entryPriceCents: src.entryPriceCents,
            earlyPriceCents: src.earlyPriceCents,
            entryCapacity: src.entryCapacity,
            maxPerOrder: src.maxPerOrder,
            doorCardEnabled: src.doorCardEnabled,
            cashEnabled: src.cashEnabled,
            tablePriceCents: src.tablePriceCents,
            rulesJson: src.rulesJson as Prisma.InputJsonValue,
            pageDraftJson: page as Prisma.InputJsonValue,
            privacyVersion: src.privacyVersion,
          },
        });
        const tournaments = await tx.cardShowTournament.findMany({ where: { eventId: id }, orderBy: { sortOrder: 'asc' } });
        if (tournaments.length) {
          await tx.cardShowTournament.createMany({
            data: tournaments.map((t) => ({
              eventId: ev.id,
              dayId: null,
              game: t.game,
              name: t.name,
              format: t.format,
              startsAt: t.startsAt,
              priceCents: t.priceCents,
              capacity: t.capacity,
              requiresPlayerId: t.requiresPlayerId,
              minorsPolicy: t.minorsPolicy,
              prizesText: t.prizesText,
              prizePlannedCostCents: t.prizePlannedCostCents,
              active: t.active,
              sortOrder: t.sortOrder,
            })),
          });
        }
        const tableRows = await tx.cardShowTable.findMany({ where: { eventId: id }, orderBy: { number: 'asc' }, select: { number: true, priceCents: true } });
        if (tableRows.length) {
          await tx.cardShowTable.createMany({ data: tableRows.map((t) => ({ eventId: ev.id, number: t.number, priceCents: t.priceCents })) });
        }
        await this.audit.log({ actorUserId, action: 'card_show.event_duplicated', entityType: 'CardShowEvent', entityId: ev.id, after: { sourceEventId: id } }, tx);
        return ev.id;
      },
      { label: 'card-show.event.duplicate' },
    );
    this.pageCache.clear();
    return this.get(copyId, now);
  }

  // ───────────────────────────── días ─────────────────────────────

  async putDays(id: string, dto: PutDaysDto, actorUserId: string, now: number = Date.now()) {
    const seen = new Set<string>();
    for (const d of dto.days) {
      if (!isRealIsoDay(d.date)) throw bad('days');
      if (seen.has(d.date)) throw bad('days', 'duplicate date');
      seen.add(d.date);
      if (d.opensAt >= d.closesAt) throw bad('days', 'closesAt must be after opensAt');
    }
    const out = await runSerializable(
      this.prisma,
      async (tx) => {
        const ev = await this.loadEvent(tx, id);
        this.assertWritable(ev);
        const incoming = new Map(dto.days.map((d) => [d.date, d]));
        const existing = new Map(ev.days.map((d) => [dayToIso(d.date), d]));
        const removed = [...existing.entries()].filter(([date]) => !incoming.has(date));
        // §CARDSHOW-BOLETOS §3: con ventas vivas la edición anunciada no cambia de año.
        const yearOf = (dates: Iterable<string>) => [...dates].sort()[0]?.slice(0, 4);
        if (yearOf(existing.keys()) !== yearOf(incoming.keys())) await this.assertNoLiveSales(tx, ev, now);
        const inUse: string[] = [];
        for (const [date, day] of removed) {
          const [tn, arr, tk, pe] = await Promise.all([
            tx.cardShowTournament.count({ where: { dayId: day.id } }),
            tx.cardShowArrival.count({ where: { dayId: day.id } }),
            tx.cardShowTicket.count({ where: { dayId: day.id, status: { in: ['reserved', 'valid'] } } }),
            tx.cardShowPassEntry.count({ where: { dayId: day.id } }),
          ]);
          if (tn + arr + tk + pe > 0) inUse.push(date);
        }
        if (inUse.length) throw conflict('CS_DAY_IN_USE', { dates: inUse });
        if (ev.announceAt) {
          // Un evento ya anunciado no puede quedar sin días ni cruzarse con otro vigente.
          await this.assertAnnounceable(tx, ev, { announceAt: ev.announceAt, salesOpenAt: ev.salesOpenAt, salesCloseAt: ev.salesCloseAt, timezone: ev.timezone, venueName: ev.venueName, entryPriceCents: ev.entryPriceCents, days: dto.days.map((d) => ({ date: new Date(`${d.date}T00:00:00Z`), opensAt: d.opensAt, closesAt: d.closesAt })) }, now);
        }
        for (const [, day] of removed) await tx.cardShowEventDay.delete({ where: { id: day.id } });
        for (const d of dto.days) {
          const cur = existing.get(d.date);
          if (cur) {
            if (cur.opensAt !== d.opensAt || cur.closesAt !== d.closesAt) await tx.cardShowEventDay.update({ where: { id: cur.id }, data: { opensAt: d.opensAt, closesAt: d.closesAt } });
          } else {
            await tx.cardShowEventDay.create({ data: { eventId: id, date: new Date(`${d.date}T00:00:00Z`), opensAt: d.opensAt, closesAt: d.closesAt } });
          }
        }
        await this.audit.log({ actorUserId, action: 'card_show.days_updated', entityType: 'CardShowEvent', entityId: id, after: { days: dto.days.length } }, tx);
        const rows = await tx.cardShowEventDay.findMany({ where: { eventId: id }, orderBy: { date: 'asc' }, select: { id: true, date: true, opensAt: true, closesAt: true } });
        return rows;
      },
      { label: 'card-show.event.days' },
    );
    this.pageCache.clear();
    return { days: out.map((d) => this.dayView(d)) };
  }

  // ───────────────────────────── torneos ─────────────────────────────

  async createTournament(eventId: string, dto: CreateTournamentDto, actorUserId: string) {
    this.rejectNulls(dto as unknown as Record<string, unknown>, ['dayId', 'game', 'name', 'startsAt', 'priceCents', 'requiresPlayerId', 'minorsPolicy', 'active', 'sortOrder']);
    for (const f of ['game', 'name', 'startsAt', 'priceCents'] as const) if (dto[f] === undefined) throw bad(f, 'required');
    const row = await runSerializable(
      this.prisma,
      async (tx) => {
        const ev = await this.loadEvent(tx, eventId);
        this.assertWritable(ev);
        if (dto.dayId !== undefined) await this.assertDayOfEvent(tx, eventId, dto.dayId);
        const t = await tx.cardShowTournament.create({
          data: {
            eventId,
            dayId: dto.dayId ?? null,
            game: dto.game as string,
            name: dto.name as string,
            format: dto.format ?? null,
            startsAt: dto.startsAt as string,
            priceCents: dto.priceCents as number,
            capacity: dto.capacity ?? null,
            requiresPlayerId: dto.requiresPlayerId ?? false,
            minorsPolicy: (dto.minorsPolicy as 'with_guardian' | 'adults_only' | undefined) ?? 'with_guardian',
            prizesText: dto.prizesText ?? null,
            prizePlannedCostCents: dto.prizePlannedCostCents ?? null,
            active: dto.active ?? true,
            sortOrder: dto.sortOrder ?? 0,
          },
        });
        await this.audit.log({ actorUserId, action: 'card_show.tournament_created', entityType: 'CardShowTournament', entityId: t.id, after: { eventId, priceCents: t.priceCents, capacity: t.capacity } }, tx);
        return t;
      },
      { label: 'card-show.tournament.create' },
    );
    return this.tournamentView(row, 0);
  }

  async patchTournament(eventId: string, tid: string, dto: PatchTournamentDto, actorUserId: string) {
    this.rejectNulls(dto as unknown as Record<string, unknown>, ['dayId', 'game', 'name', 'startsAt', 'priceCents', 'requiresPlayerId', 'minorsPolicy', 'active', 'sortOrder']);
    const { row, sold } = await runSerializable(
      this.prisma,
      async (tx) => {
        const ev = await this.loadEvent(tx, eventId);
        this.assertWritable(ev);
        const cur = await tx.cardShowTournament.findFirst({ where: { id: tid, eventId } });
        if (!cur) throw BusinessException.notFound();
        if (dto.dayId !== undefined) await this.assertDayOfEvent(tx, eventId, dto.dayId);
        const sold = (await this.soldByTournament(tx, [tid])).get(tid) ?? 0;
        if (dto.capacity !== undefined && dto.capacity !== null && dto.capacity < sold) throw conflict('CS_CAPACITY_BELOW_SOLD', { sold });
        const data: Prisma.CardShowTournamentUncheckedUpdateInput = {};
        for (const k of ['dayId', 'game', 'name', 'format', 'startsAt', 'priceCents', 'capacity', 'requiresPlayerId', 'minorsPolicy', 'prizesText', 'prizePlannedCostCents', 'active', 'sortOrder'] as const) {
          if ((dto as unknown as Record<string, unknown>)[k] !== undefined) (data as Record<string, unknown>)[k] = (dto as unknown as Record<string, unknown>)[k];
        }
        // Un precio nuevo solo afecta compras nuevas: las inscripciones congelan `unitPriceCents`.
        const row = await tx.cardShowTournament.update({ where: { id: tid }, data });
        await this.audit.log({ actorUserId, action: 'card_show.tournament_updated', entityType: 'CardShowTournament', entityId: tid, after: { eventId, keys: Object.keys(dto), priceCents: row.priceCents, capacity: row.capacity } }, tx);
        return { row, sold };
      },
      { label: 'card-show.tournament.patch' },
    );
    return this.tournamentView(row, sold);
  }

  async deleteTournament(eventId: string, tid: string, actorUserId: string): Promise<void> {
    await runSerializable(
      this.prisma,
      async (tx) => {
        const ev = await this.loadEvent(tx, eventId);
        this.assertWritable(ev);
        const cur = await tx.cardShowTournament.findFirst({ where: { id: tid, eventId } });
        if (!cur) throw BusinessException.notFound();
        const entries = await tx.cardShowTournamentEntry.count({ where: { tournamentId: tid } });
        if (entries > 0) throw conflict('CS_ITEM_HAS_TICKETS', { entries });
        await tx.cardShowTournament.delete({ where: { id: tid } });
        await this.audit.log({ actorUserId, action: 'card_show.tournament_deleted', entityType: 'CardShowTournament', entityId: tid, after: { eventId } }, tx);
      },
      { label: 'card-show.tournament.delete' },
    );
  }

  // ───────────────────────────── mesas ─────────────────────────────

  async putTables(eventId: string, dto: PutTablesDto, actorUserId: string) {
    const rows = await runSerializable(
      this.prisma,
      async (tx) => {
        const ev = await this.loadEvent(tx, eventId);
        this.assertWritable(ev);
        const existing = await tx.cardShowTable.findMany({ where: { eventId }, orderBy: { number: 'asc' } });
        const above = existing.filter((t) => t.number > dto.count);
        const inUse = above.filter((t) => t.contactId !== null || t.paidAt !== null).map((t) => t.number);
        if (inUse.length) throw conflict('CS_TABLE_IN_USE', { numbers: inUse });
        if (above.length) await tx.cardShowTable.deleteMany({ where: { eventId, number: { gt: dto.count }, contactId: null, paidAt: null } });
        const have = new Set(existing.map((t) => t.number));
        const toCreate: { eventId: string; number: number; priceCents: number }[] = [];
        for (let n = 1; n <= dto.count; n++) if (!have.has(n)) toCreate.push({ eventId, number: n, priceCents: dto.priceCents });
        if (toCreate.length) await tx.cardShowTable.createMany({ data: toCreate, skipDuplicates: true });
        // El precio de lista aplica a las mesas LIBRES; una mesa ya apartada o pagada conserva el suyo.
        await tx.cardShowTable.updateMany({ where: { eventId, contactId: null, paidAt: null }, data: { priceCents: dto.priceCents } });
        await tx.cardShowEvent.update({ where: { id: eventId }, data: { tablePriceCents: dto.priceCents } });
        await this.audit.log({ actorUserId, action: 'card_show.tables_set', entityType: 'CardShowEvent', entityId: eventId, after: { count: dto.count, priceCents: dto.priceCents } }, tx);
        const list = await tx.cardShowTable.findMany({ where: { eventId }, orderBy: { number: 'asc' }, include: { contact: true } });
        return list;
      },
      { label: 'card-show.tables.put' },
    );
    return { count: rows.length, priceCents: dto.priceCents, tables: rows.map((t) => this.tableView(t)) };
  }

  async patchTable(eventId: string, number: number, dto: PatchTableDto, actorUserId: string, now: number = Date.now()) {
    if (!Number.isInteger(number) || number < 1) throw BusinessException.notFound();
    const row = await runSerializable(
      this.prisma,
      async (tx) => {
        const ev = await this.loadEvent(tx, eventId);
        this.assertWritable(ev);
        const cur = await tx.cardShowTable.findUnique({ where: { eventId_number: { eventId, number } } });
        if (!cur) throw BusinessException.notFound();
        const pay = this.resolvePayment(dto.paid, dto.paidOn, ev.timezone, now);
        let contactId = cur.contactId;
        if (dto.contactId !== undefined) {
          if (dto.contactId === null) {
            if (cur.paidAt !== null && dto.paid !== false) throw conflict('CS_TABLE_IN_USE', { numbers: [number] });
            contactId = null;
          } else {
            const c = await tx.cardShowContact.findUnique({ where: { id: dto.contactId }, select: { id: true } });
            if (!c) throw bad('contactId', 'unknown contact');
            contactId = dto.contactId;
          }
        }
        const data: Prisma.CardShowTableUncheckedUpdateInput = { contactId };
        if (dto.priceCents !== undefined) data.priceCents = dto.priceCents;
        if (pay.kind === 'paid') {
          if (!contactId) throw bad('contactId', 'a paid table needs a contact');
          data.paidAt = pay.paidAt;
          if (dto.paymentMethod !== undefined) data.paymentMethod = dto.paymentMethod as never;
        } else if (pay.kind === 'unpaid') {
          data.paidAt = null;
          data.paymentMethod = null;
        } else if (dto.paymentMethod !== undefined) {
          if (cur.paidAt === null) throw bad('paymentMethod', 'only for a paid table');
          data.paymentMethod = dto.paymentMethod as never;
        }
        if (contactId === null && pay.kind !== 'paid') {
          data.paidAt = null;
          data.paymentMethod = null;
        }
        if (dto.paymentMethod === null) data.paymentMethod = null;
        const row = await tx.cardShowTable.update({ where: { id: cur.id }, data, include: { contact: true } });
        if (contactId && contactId !== cur.contactId) await tx.cardShowContact.update({ where: { id: contactId }, data: { isMerchant: true } });
        await this.auditMoney(tx, actorUserId, 'table', { eventId, number, contactId, amountCents: row.priceCents, wasPaid: cur.paidAt !== null, isPaid: row.paidAt !== null, priceChanged: dto.priceCents !== undefined, assigned: dto.contactId !== undefined });
        return row;
      },
      { label: 'card-show.table.patch' },
    );
    return this.tableView(row);
  }

  // ───────────────────────────── patrocinios ─────────────────────────────

  async createSponsorship(eventId: string, dto: CreateSponsorshipDto, actorUserId: string, now: number = Date.now()) {
    const row = await runSerializable(
      this.prisma,
      async (tx) => {
        const ev = await this.loadEvent(tx, eventId);
        this.assertWritable(ev);
        const c = await tx.cardShowContact.findUnique({ where: { id: dto.contactId }, select: { id: true } });
        if (!c) throw bad('contactId', 'unknown contact');
        const pay = this.resolvePayment(dto.paid, dto.paidOn, ev.timezone, now);
        const row = await tx.cardShowSponsorship.create({
          data: {
            eventId,
            contactId: dto.contactId,
            label: dto.label ?? null,
            amountCents: dto.amountCents,
            paidAt: pay.kind === 'paid' ? pay.paidAt : null,
            paymentMethod: pay.kind === 'paid' ? ((dto.paymentMethod as never) ?? null) : null,
            showOnPage: dto.showOnPage ?? true,
          },
          include: { contact: true },
        });
        await tx.cardShowContact.update({ where: { id: dto.contactId }, data: { isSponsor: true } });
        await this.auditMoney(tx, actorUserId, 'sponsorship', { eventId, sponsorshipId: row.id, contactId: row.contactId, amountCents: row.amountCents, wasPaid: false, isPaid: row.paidAt !== null, created: true });
        return row;
      },
      { label: 'card-show.sponsorship.create' },
    );
    return this.sponsorshipView(row);
  }

  async patchSponsorship(eventId: string, sid: string, dto: PatchSponsorshipDto, actorUserId: string, now: number = Date.now()) {
    this.rejectNulls(dto as unknown as Record<string, unknown>, ['contactId', 'amountCents', 'showOnPage']);
    const row = await runSerializable(
      this.prisma,
      async (tx) => {
        const ev = await this.loadEvent(tx, eventId);
        this.assertWritable(ev);
        const cur = await tx.cardShowSponsorship.findFirst({ where: { id: sid, eventId } });
        if (!cur) throw BusinessException.notFound();
        if (dto.contactId !== undefined) {
          const c = await tx.cardShowContact.findUnique({ where: { id: dto.contactId }, select: { id: true } });
          if (!c) throw bad('contactId', 'unknown contact');
        }
        const pay = this.resolvePayment(dto.paid, dto.paidOn, ev.timezone, now);
        const data: Prisma.CardShowSponsorshipUncheckedUpdateInput = {};
        if (dto.contactId !== undefined) data.contactId = dto.contactId;
        if (dto.label !== undefined) data.label = dto.label;
        if (dto.amountCents !== undefined) data.amountCents = dto.amountCents;
        if (dto.showOnPage !== undefined) data.showOnPage = dto.showOnPage;
        if (pay.kind === 'paid') {
          data.paidAt = pay.paidAt;
          if (dto.paymentMethod !== undefined) data.paymentMethod = dto.paymentMethod as never;
        } else if (pay.kind === 'unpaid') {
          data.paidAt = null;
          data.paymentMethod = null;
        } else if (dto.paymentMethod !== undefined) {
          if (cur.paidAt === null && dto.paymentMethod !== null) throw bad('paymentMethod', 'only for a paid sponsorship');
          data.paymentMethod = dto.paymentMethod as never;
        }
        const row = await tx.cardShowSponsorship.update({ where: { id: sid }, data, include: { contact: true } });
        if (dto.contactId !== undefined) await tx.cardShowContact.update({ where: { id: dto.contactId }, data: { isSponsor: true } });
        await this.auditMoney(tx, actorUserId, 'sponsorship', { eventId, sponsorshipId: sid, contactId: row.contactId, amountCents: row.amountCents, wasPaid: cur.paidAt !== null, isPaid: row.paidAt !== null, amountChanged: dto.amountCents !== undefined });
        return row;
      },
      { label: 'card-show.sponsorship.patch' },
    );
    return this.sponsorshipView(row);
  }

  async deleteSponsorship(eventId: string, sid: string, actorUserId: string): Promise<void> {
    await runSerializable(
      this.prisma,
      async (tx) => {
        const ev = await this.loadEvent(tx, eventId);
        this.assertWritable(ev);
        const cur = await tx.cardShowSponsorship.findFirst({ where: { id: sid, eventId } });
        if (!cur) throw BusinessException.notFound();
        await tx.cardShowSponsorship.delete({ where: { id: sid } });
        await this.audit.log({ actorUserId, action: 'card_show.sponsorship_deleted', entityType: 'CardShowSponsorship', entityId: sid, after: { eventId, amountCents: cur.amountCents, wasPaid: cur.paidAt !== null } }, tx);
      },
      { label: 'card-show.sponsorship.delete' },
    );
  }

  // ───────────────────────────── gastos ─────────────────────────────

  async createExpense(eventId: string, dto: CreateExpenseDto, actorUserId: string, now: number = Date.now()) {
    const row = await runSerializable(
      this.prisma,
      async (tx) => {
        const ev = await this.loadEvent(tx, eventId);
        this.assertWritable(ev);
        const paid = this.resolveExpensePaid(dto.paidCents, dto.paidOn, ev.timezone, now, null);
        const row = await tx.cardShowExpense.create({
          data: { eventId, category: dto.category as never, detail: dto.detail, plannedCents: dto.plannedCents, paidCents: paid.paidCents, paidAt: paid.paidAt },
        });
        await this.auditMoney(tx, actorUserId, 'expense', { eventId, expenseId: row.id, category: row.category, plannedCents: row.plannedCents, paidCents: row.paidCents, created: true });
        return row;
      },
      { label: 'card-show.expense.create' },
    );
    return this.expenseView(row);
  }

  async patchExpense(eventId: string, xid: string, dto: PatchExpenseDto, actorUserId: string, now: number = Date.now()) {
    this.rejectNulls(dto as unknown as Record<string, unknown>, ['category', 'detail', 'plannedCents']);
    const row = await runSerializable(
      this.prisma,
      async (tx) => {
        const ev = await this.loadEvent(tx, eventId);
        this.assertWritable(ev);
        const cur = await tx.cardShowExpense.findFirst({ where: { id: xid, eventId } });
        if (!cur) throw BusinessException.notFound();
        const data: Prisma.CardShowExpenseUncheckedUpdateInput = {};
        if (dto.category !== undefined) data.category = dto.category as never;
        if (dto.detail !== undefined) data.detail = dto.detail;
        if (dto.plannedCents !== undefined) data.plannedCents = dto.plannedCents;
        if (dto.paidCents !== undefined || dto.paidOn !== undefined) {
          const paid = this.resolveExpensePaid(dto.paidCents, dto.paidOn, ev.timezone, now, cur);
          data.paidCents = paid.paidCents;
          data.paidAt = paid.paidAt;
        }
        const row = await tx.cardShowExpense.update({ where: { id: xid }, data });
        await this.auditMoney(tx, actorUserId, 'expense', { eventId, expenseId: xid, category: row.category, plannedCents: row.plannedCents, paidCents: row.paidCents, wasPaidCents: cur.paidCents });
        return row;
      },
      { label: 'card-show.expense.patch' },
    );
    return this.expenseView(row);
  }

  async deleteExpense(eventId: string, xid: string, actorUserId: string): Promise<void> {
    await runSerializable(
      this.prisma,
      async (tx) => {
        const ev = await this.loadEvent(tx, eventId);
        this.assertWritable(ev);
        const cur = await tx.cardShowExpense.findFirst({ where: { id: xid, eventId } });
        if (!cur) throw BusinessException.notFound();
        await tx.cardShowExpense.delete({ where: { id: xid } });
        await this.audit.log({ actorUserId, action: 'card_show.expense_deleted', entityType: 'CardShowExpense', entityId: xid, after: { eventId, plannedCents: cur.plannedCents, paidCents: cur.paidCents } }, tx);
      },
      { label: 'card-show.expense.delete' },
    );
  }

  // ───────────────────────────── resumen ─────────────────────────────

  async summary(id: string, now: number = Date.now()) {
    const ev = await this.loadEvent(this.prisma, id);
    const stage = computeStage(ev, ev.days, now, ev.onlineSalesEnabled);
    const [tournaments, tables, sponsorships, expenses, orders, cuts, tickets] = await Promise.all([
      this.prisma.cardShowTournament.findMany({ where: { eventId: id } }),
      this.prisma.cardShowTable.findMany({ where: { eventId: id }, select: { contactId: true, paidAt: true } }),
      this.prisma.cardShowSponsorship.findMany({ where: { eventId: id }, select: { amountCents: true, paidAt: true, showOnPage: true, logoKey: true } }),
      this.prisma.cardShowExpense.findMany({ where: { eventId: id } }),
      // §12.2: toda compra COBRADA, de cualquier estado; lo devuelto y disputado se resta como en «Ventas».
      this.prisma.cardShowTicketOrder.findMany({ where: { eventId: id, kind: 'day', paidAt: { not: null } }, select: { ...paidSelect, status: true } }),
      this.prisma.cardShowCashCut.findMany({ where: { eventId: id }, select: { expectedCents: true, countedCents: true } }),
      this.prisma.cardShowTicket.count({ where: { eventId: id, status: 'valid' } }),
    ]);
    const tablesPaid = tables.filter((t) => t.paidAt);
    const tablePrices = await this.prisma.cardShowTable.findMany({ where: { eventId: id, paidAt: { not: null } }, select: { priceCents: true } });
    const activeTournaments = tournaments.filter((t) => t.active);

    const kpis = {
      days: ev.days.length,
      tournaments: activeTournaments.length,
      tablesTotal: tables.length,
      tablesFree: tables.filter((t) => !t.contactId).length,
      tablesReserved: tables.filter((t) => t.contactId && !t.paidAt).length,
      tablesPaid: tablesPaid.length,
      sponsorships: sponsorships.length,
      sponsorshipsPaid: sponsorships.filter((s) => s.paidAt).length,
      ticketsSold: tickets,
      ordersPaid: orders.filter((o) => o.status === 'paid').length,
      entriesSold: tickets, // nombres que lee el panel
      tournamentEntries: await this.prisma.cardShowTournamentEntry.count({ where: { status: 'valid', tournament: { eventId: id } } }),
    };

    let result: CardShowResult;
    if (ev.isLegacy) {
      result = buildResult(ZERO_INPUTS); // el legado nunca suma (§7, CSE-1.7)
    } else {
      const card = orders.filter((o) => o.paymentMethod === 'card');
      const cash = orders.filter((o) => o.paymentMethod === 'cash');
      // Una sola aritmética con «Ventas» (§11): el Resumen ES su neto y su comisión.
      const money = moneyOf(orders, 0);
      const prizesPlanned = activeTournaments.reduce((a, t) => a + (t.prizePlannedCostCents ?? 0), 0);
      const prizeExpensesPlanned = expenses.filter((x) => x.category === 'prizes').reduce((a, x) => a + x.plannedCents, 0);
      const inputs: ResultInputs = {
        ticketsCardCents: moneyOf(card, 0).netCents,
        ticketsCashCents: moneyOf(cash, 0).netCents,
        tablesCents: tablePrices.reduce((a, t) => a + t.priceCents, 0),
        sponsorshipsCents: sponsorships.filter((s) => s.paidAt).reduce((a, s) => a + s.amountCents, 0),
        shortfallCents: cuts.reduce((a, c) => a + Math.max(0, c.expectedCents - c.countedCents), 0),
        expensesCents: expenses.reduce((a, x) => a + (x.paidCents ?? 0), 0),
        cardFeeCents: money.feeCents,
        cardFeeEstimated: card.some((o) => o.stripeFeeCents === null && o.totalCents > 0),
        // Informativo, NO resta: gastos planeados sin pagar + premios planeados sin gasto de premios que los cubra.
        plannedUnpaidCents:
          expenses.filter((x) => x.paidCents === null).reduce((a, x) => a + x.plannedCents, 0) + Math.max(0, prizesPlanned - prizeExpensesPlanned),
      };
      result = buildResult(inputs);
    }

    const link = await this.mostrador.linkStatus(now).catch(() => ({ active: false }));
    const missing = this.missingForAnnounce(ev, ev.days, tournaments);
    const checklist = [
      { key: 'venue_days', done: ev.days.length >= 1 && ev.venueName.trim() !== '', blocking: true },
      { key: 'announce_sales', done: !!ev.announceAt && !missing.includes('salesWindow'), blocking: true },
      { key: 'entry', done: ev.entryPriceCents !== null, blocking: true },
      { key: 'tournaments_prizes', done: activeTournaments.length > 0 && activeTournaments.every((t) => t.priceCents >= 1000 && !!t.prizesText), blocking: false },
      { key: 'cover', done: !!ev.heroImageKey, blocking: false },
      { key: 'sponsor_logos', done: sponsorships.filter((s) => s.showOnPage).every((s) => !!s.logoKey), blocking: false },
      { key: 'mostrador_link', done: link.active, blocking: false },
      { key: 'cuts_unclosed', done: true, blocking: false }, // sin efectivo en la entrega 1; lo llena la entrega 5
    ];
    const followUpsDue = await this.countFollowUpsDue(id, ev.timezone, now);
    return { stage, kpis, result, checklist, followUpsDue };
  }

  /** Contactos con seguimiento vencido en ESTE evento (§2.2): la última nota trae `followUpOn ≤ hoy` y no están `closed`. */
  private async countFollowUpsDue(eventId: string, tz: string, now: number): Promise<number> {
    const [notes, tables, sponsorships] = await Promise.all([
      this.prisma.cardShowContactNote.findMany({ where: { eventId }, orderBy: { createdAt: 'asc' }, select: { contactId: true, followUpOn: true, createdAt: true } }),
      this.prisma.cardShowTable.findMany({ where: { eventId, paidAt: { not: null }, contactId: { not: null } }, select: { contactId: true } }),
      this.prisma.cardShowSponsorship.findMany({ where: { eventId, paidAt: { not: null } }, select: { contactId: true } }),
    ]);
    const closed = new Set<string>([...tables.map((t) => t.contactId as string), ...sponsorships.map((s) => s.contactId)]);
    const byContact = new Map<string, typeof notes>();
    for (const n of notes) byContact.set(n.contactId, [...(byContact.get(n.contactId) ?? []), n]);
    const today = todayInTz(now, tz);
    let due = 0;
    for (const [contactId, list] of byContact) {
      const f = computeFollowUp(list, closed.has(contactId), today);
      if (f.due) due++;
    }
    return due;
  }

  // ───────────────────────────── ajuste de WhatsApp ─────────────────────────────

  async getSettings(): Promise<{ whatsapp: string | null }> {
    const row = await this.prisma.configSetting.findUnique({ where: { key: CONTACT_SETTINGS_KEY } });
    const v = (row?.valueJson ?? null) as { whatsapp?: unknown } | null;
    return { whatsapp: typeof v?.whatsapp === 'string' && WHATSAPP_RE.test(v.whatsapp) ? v.whatsapp : null };
  }

  async putSettings(whatsapp: unknown, actorUserId: string): Promise<{ whatsapp: string | null }> {
    if (whatsapp === undefined) throw bad('whatsapp', 'required (string or null)');
    if (whatsapp !== null && (typeof whatsapp !== 'string' || !WHATSAPP_RE.test(whatsapp))) throw bad('whatsapp');
    await this.prisma.$transaction(async (tx) => {
      await tx.configSetting.upsert({
        where: { key: CONTACT_SETTINGS_KEY },
        create: { key: CONTACT_SETTINGS_KEY, valueJson: { whatsapp }, updatedBy: actorUserId },
        update: { valueJson: { whatsapp }, updatedBy: actorUserId },
      });
      await this.audit.log({ actorUserId, action: 'card_show.settings_updated', entityType: 'ConfigSetting', entityId: CONTACT_SETTINGS_KEY, after: { whatsappSet: whatsapp !== null } }, tx);
    });
    return { whatsapp };
  }

  // ───────────────────────────── helpers ─────────────────────────────

  private async loadEvent(client: Tx | PrismaService, id: string): Promise<EventWithDays> {
    const ev = await client.cardShowEvent.findUnique({ where: { id }, include: eventInclude });
    if (!ev) throw BusinessException.notFound();
    return ev;
  }

  private assertWritable(ev: { isLegacy: boolean }): void {
    if (ev.isLegacy) throw conflict('CS_EVENT_LEGACY');
  }

  private rejectNulls(dto: Record<string, unknown>, keys: string[]): void {
    for (const k of keys) if (dto[k] === null) throw bad(k, 'cannot be null');
  }

  private parseDate(field: string, v: string | null | undefined): Date | null | undefined {
    if (v === undefined) return undefined;
    if (v === null) return null;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) throw bad(field);
    return d;
  }

  /** `YYYY-MM-DD` real → `Date` de columna `@db.Date`; `null` borra; `undefined` no toca. */
  private parseDay(field: string, v: string | null | undefined): Date | null | undefined {
    if (v === undefined) return undefined;
    if (v === null) return null;
    if (!isRealIsoDay(v)) throw bad(field);
    return new Date(`${v}T00:00:00Z`);
  }

  private assertEarlyBelowDay(early: number | null, day: number | null): void {
    if (early !== null && day !== null && early > day) throw BusinessException.badRequest('CS_EARLY_ABOVE_DAY', 'CS_EARLY_ABOVE_DAY', { field: 'earlyPriceCents' });
  }

  /**
   * §CARDSHOW-BOLETOS §3 (CSB-27): un evento ANUNCIADO con boletos vivos, o edición de un año con pases vivos (`valid`, o
   * `reserved` vigente), no puede retirar su anuncio ni cambiar de año. Solo dentro de `runSerializable`: la compra también
   * es serializable y relee el anuncio, así que una compra y un retiro a la vez no pasan los dos.
   */
  private async assertNoLiveSales(tx: Tx, ev: EventWithDays, now: number): Promise<void> {
    if (!ev.announceAt || ev.announceAt.getTime() > now) return;
    const first = ev.days.map((d) => dayToIso(d.date)).sort()[0];
    const [tickets, passes] = await Promise.all([
      tx.cardShowTicket.count({ where: { eventId: ev.id, ...liveAt(now, tx) } }),
      first && ev.passEligible && !ev.isLegacy ? tx.cardShowPass.count({ where: { season: { year: Number(first.slice(0, 4)) }, ...liveAt(now, tx) } }) : Promise.resolve(0),
    ]);
    if (tickets + passes > 0) throw conflict('CS_EVENT_HAS_SALES');
  }

  /** Fechas (ISO) con boletos `reserved|valid`; un boleto sin día cuenta para todos los días del evento. */
  private async daysWithLiveTickets(tx: Tx, eventId: string, days: EventWithDays['days']): Promise<string[]> {
    const rows = await tx.cardShowTicket.groupBy({ by: ['dayId'], where: { eventId, status: { in: ['reserved', 'valid'] } }, _count: { _all: true } });
    const all = rows.some((r) => r.dayId === null);
    return days.filter((d) => all || rows.some((r) => r.dayId === d.id)).map((d) => dayToIso(d.date));
  }

  private assertSalesPair(open: Date | null, close: Date | null): void {
    if (open && close && open.getTime() >= close.getTime()) throw bad('salesCloseAt', 'salesCloseAt must be after salesOpenAt');
  }

  private slugify(s: string): string {
    const base = s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    return base || `evento-${randomBytes(2).toString('hex')}`;
  }

  private async assertDayOfEvent(tx: Tx, eventId: string, dayId: string): Promise<void> {
    const d = await tx.cardShowEventDay.findFirst({ where: { id: dayId, eventId }, select: { id: true } });
    if (!d) throw bad('dayId', 'unknown day for this event');
  }

  /** Inscripciones vivas por torneo (`reserved` + `valid`): lo vendido + apartado (§3.1 `CS_CAPACITY_BELOW_SOLD`). */
  private async soldByTournament(client: Tx | PrismaService, ids: string[]): Promise<Map<string, number>> {
    if (!ids.length) return new Map();
    const rows = await client.cardShowTournamentEntry.groupBy({ by: ['tournamentId'], where: { tournamentId: { in: ids }, status: { in: ['reserved', 'valid'] } }, _count: { _all: true } });
    return new Map(rows.map((r) => [r.tournamentId, r._count._all]));
  }

  /** `paid:true` ⇒ `paidAt` (`paidOn`, default hoy; nunca futuro); `paid:false` ⇒ lo borra; ausente ⇒ no toca. */
  private resolvePayment(paid: boolean | undefined, paidOn: string | undefined, tz: string, now: number): { kind: 'paid'; paidAt: Date } | { kind: 'unpaid' } | { kind: 'keep' } {
    if (paidOn !== undefined && paid !== true) throw bad('paidOn', 'paidOn only with paid:true');
    if (paid === true) return { kind: 'paid', paidAt: this.paidAtFrom(paidOn, tz, now) };
    if (paid === false) return { kind: 'unpaid' };
    return { kind: 'keep' };
  }

  private paidAtFrom(paidOn: string | undefined, tz: string, now: number): Date {
    if (paidOn === undefined) return new Date(now);
    if (!isRealIsoDay(paidOn)) throw bad('paidOn');
    if (paidOn > todayInTz(now, tz)) throw bad('paidOn', 'paidOn cannot be in the future');
    return new Date(zonedInstant(paidOn, '12:00', tz));
  }

  private resolveExpensePaid(
    paidCents: number | null | undefined,
    paidOn: string | undefined,
    tz: string,
    now: number,
    cur: { paidCents: number | null; paidAt: Date | null } | null,
  ): { paidCents: number | null; paidAt: Date | null } {
    if (paidCents === null) {
      if (paidOn !== undefined) throw bad('paidOn', 'paidOn needs paidCents');
      return { paidCents: null, paidAt: null };
    }
    if (paidCents === undefined) {
      // Solo `paidOn`: corrige la fecha de un gasto ya pagado.
      if (paidOn === undefined) return { paidCents: cur?.paidCents ?? null, paidAt: cur?.paidAt ?? null };
      if (!cur || cur.paidCents === null) throw bad('paidOn', 'paidOn needs paidCents');
      return { paidCents: cur.paidCents, paidAt: this.paidAtFrom(paidOn, tz, now) };
    }
    return { paidCents, paidAt: this.paidAtFrom(paidOn, tz, now) };
  }

  /** Auditoría de dinero: `card_show.{table|sponsorship|expense}_*` con ids y montos; ⛔ sin datos personales. */
  private async auditMoney(tx: Tx, actorUserId: string, kind: 'table' | 'sponsorship' | 'expense', after: Record<string, unknown>): Promise<void> {
    const wasPaid = after.wasPaid as boolean | undefined;
    const isPaid = after.isPaid as boolean | undefined;
    let action = `card_show.${kind}_updated`;
    if (after.created) action = `card_show.${kind}_created`;
    else if (wasPaid === false && isPaid === true) action = `card_show.${kind}_marked_paid`;
    else if (wasPaid === true && isPaid === false) action = `card_show.${kind}_unmarked_paid`;
    await this.audit.log({ actorUserId, action, entityType: `CardShow${kind[0].toUpperCase()}${kind.slice(1)}`, entityId: String(after.sponsorshipId ?? after.expenseId ?? `${after.eventId}#${after.number}`), after }, tx);
  }

  // ── announceAt: evento completo y sin cruce (§2.1) ──
  private missingForAnnounce(
    ev: { venueName: string; entryPriceCents: number | null; salesOpenAt: Date | null; salesCloseAt: Date | null; timezone: string },
    days: readonly { date: Date; opensAt: string; closesAt: string }[],
    tournaments: readonly { active: boolean; dayId: string | null }[],
  ): string[] {
    const missing: string[] = [];
    if (days.length < 1) missing.push('days');
    if (!ev.venueName || !ev.venueName.trim()) missing.push('venue');
    if (ev.entryPriceCents === null || ev.entryPriceCents < 1000) missing.push('entryPrice');
    const { end } = eventWindow(ev, days);
    const coherent = !!ev.salesOpenAt && !!ev.salesCloseAt && ev.salesOpenAt.getTime() < ev.salesCloseAt.getTime() && (end === null || ev.salesCloseAt.getTime() <= end); // §CARDSHOW-BOLETOS §1: la venta sigue durante el evento
    if (!coherent) missing.push('salesWindow');
    if (tournaments.some((t) => t.active && t.dayId === null)) missing.push('tournamentDay');
    return missing;
  }

  private async assertAnnounceable(
    tx: Tx,
    ev: EventWithDays,
    post: { announceAt: Date; salesOpenAt: Date | null; salesCloseAt: Date | null; timezone: string; venueName: string; entryPriceCents: number | null; days: readonly { date: Date; opensAt: string; closesAt: string }[] },
    _now: number,
  ): Promise<void> {
    const tournaments = await tx.cardShowTournament.findMany({ where: { eventId: ev.id }, select: { active: true, dayId: true } });
    const missing = this.missingForAnnounce(post, post.days, tournaments);
    if (missing.length) throw conflict('CS_EVENT_INCOMPLETE', { missing });
    const { start, end } = eventWindow(post, post.days);
    if (start !== null && post.announceAt.getTime() > start) throw bad('announceAt', 'announceAt must be before the first day opens');
    const mine = { from: post.announceAt.getTime(), to: end as number };
    const others = await tx.cardShowEvent.findMany({ where: { id: { not: ev.id }, isLegacy: false, cancelledAt: null, announceAt: { not: null } }, include: eventInclude });
    for (const o of others) {
      const w = eventWindow(o, o.days);
      if (w.end === null || !o.announceAt) continue;
      if (mine.from <= w.end && o.announceAt.getTime() <= mine.to) throw conflict('CS_EVENT_OVERLAP', { eventId: o.id });
    }
  }

  // ── vistas ──
  private dayView(d: { id: string; date: Date; opensAt: string; closesAt: string }) {
    return { id: d.id, date: dayToIso(d.date), opensAt: d.opensAt, closesAt: d.closesAt };
  }

  private eventView(ev: EventWithDays, now: number) {
    const stage: EventStage = computeStage(ev, ev.days, now, ev.onlineSalesEnabled);
    return {
      id: ev.id,
      slug: ev.slug,
      name: ev.name,
      shortName: ev.shortName,
      venueName: ev.venueName,
      venueArea: ev.venueArea,
      venueAddress: ev.venueAddress,
      timezone: ev.timezone,
      announceAt: iso(ev.announceAt),
      salesOpenAt: iso(ev.salesOpenAt),
      salesCloseAt: iso(ev.salesCloseAt),
      cancelledAt: iso(ev.cancelledAt),
      entryName: ev.entryName,
      entryNote: ev.entryNote,
      entryPriceCents: ev.entryPriceCents,
      earlyPriceCents: ev.earlyPriceCents,
      earlyLastDay: ev.earlyLastDay ? dayToIso(ev.earlyLastDay) : null,
      passEligible: ev.passEligible,
      onlineSalesEnabled: ev.onlineSalesEnabled,
      sale: eventSaleState(ev, ev.days, now),
      entryCapacity: ev.entryCapacity,
      maxPerOrder: Math.min(ev.maxPerOrder, ACCOUNT_LIMIT), // §12.1 a): un evento guardado con 10 se ve como 5
      doorCardEnabled: ev.doorCardEnabled,
      cashEnabled: ev.cashEnabled,
      tablePriceCents: ev.tablePriceCents,
      rules: ev.rulesJson,
      isLegacy: ev.isLegacy,
      version: ev.version,
      stage,
      days: ev.days.map((d) => this.dayView(d)),
      createdAt: ev.createdAt.toISOString(),
      updatedAt: ev.updatedAt.toISOString(),
    };
  }

  private tournamentView(t: Prisma.CardShowTournamentGetPayload<object>, sold: number) {
    return {
      id: t.id,
      dayId: t.dayId,
      game: t.game,
      name: t.name,
      format: t.format,
      startsAt: t.startsAt,
      priceCents: t.priceCents,
      capacity: t.capacity,
      requiresPlayerId: t.requiresPlayerId,
      minorsPolicy: t.minorsPolicy,
      prizesText: t.prizesText,
      prizePlannedCostCents: t.prizePlannedCostCents,
      active: t.active,
      sortOrder: t.sortOrder,
      sold,
    };
  }

  private tableView(t: Prisma.CardShowTableGetPayload<{ include: { contact: true } }> | (Prisma.CardShowTableGetPayload<object> & { contact?: null })) {
    const contact = (t as { contact?: Prisma.CardShowContactGetPayload<object> | null }).contact ?? null;
    return {
      number: t.number,
      priceCents: t.priceCents,
      contactId: t.contactId,
      contactName: contact ? contactLabel(contact) : null,
      paid: t.paidAt !== null,
      paidAt: iso(t.paidAt),
      paymentMethod: t.paymentMethod,
      state: t.paidAt ? 'paid' : t.contactId ? 'reserved' : 'free',
    };
  }

  private sponsorshipView(s: Prisma.CardShowSponsorshipGetPayload<{ include: { contact: true } }>) {
    return {
      id: s.id,
      contactId: s.contactId,
      contactName: contactLabel(s.contact),
      label: s.label,
      amountCents: s.amountCents,
      paid: s.paidAt !== null,
      paidAt: iso(s.paidAt),
      paymentMethod: s.paymentMethod,
      showOnPage: s.showOnPage,
      hasLogo: !!s.logoKey,
      logoUrl: s.logoKey ? `/api/v1/card-show/images/${s.logoKey}` : null,
    };
  }

  private expenseView(x: Prisma.CardShowExpenseGetPayload<object>) {
    return { id: x.id, category: x.category, detail: x.detail, plannedCents: x.plannedCents, paidCents: x.paidCents, paidAt: iso(x.paidAt) };
  }
}
