import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, CardShowPassSeason } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { CardShowTokensService, PREVIEW_TTL_MS } from '../card-show-tokens.service';
import { ENV } from '../card-show.constants';
import { BusinessException } from '../../../common/business.exception';
import { runSerializable } from '../../../common/serializable-retry';
import { AuditService } from '../../audit/audit.service';
import { PutPassSeasonDto } from './card-show-boletos.dto';
import { CardShowPageCache } from './card-show-page.cache';
import { dayIsOpen, dayPrice, Edition, editionsOfYear, eventSaleState, ignoringSwitchAndOpening, lastSaleDay, passSaleState, PriceTier, SaleReason } from './event-sales.util';
import { computePageStage, formatLeft, PageEventLite } from './event-page.util';
import { dayToIso, isRealIsoDay, todayInTz } from './event-time.util';

/** Zona de «hoy» para elegir qué temporada enseñar al público (la misma por defecto de las temporadas). */
const DEFAULT_TZ = 'America/Mexico_City';

export type PublicPass = {
  year: number;
  selling: boolean;
  reason?: SaleReason;
  unitCents: number;
  /** ⌊precio / entradas⌋: lo que se devuelve por entrada (§3). La pantalla no lo calcula. */
  shareCents: number;
  left: number | 'available' | null;
  entries: number;
  earlyMinutes: number;
  lastSaleDay: string | null;
  onCancel: string;
  /** «N ediciones más» (§3): `entries` menos las ediciones del año ya anunciadas o canceladas, nunca bajo cero. */
  moreEditions: number;
  /** La primera edición del año (de ella cuelga la compra de pases); `null` si no está anunciada. */
  eventId: string | null;
  editions: { dates: string[]; venueName: string; cancelled: boolean }[];
};

export type PublicOffer = {
  /** El evento vigente (el que pide `POST /card-show/orders`); sin evento vigente no viaja. */
  eventId?: string;
  selling: boolean;
  reason?: SaleReason;
  tier: PriceTier | null;
  earlyLastDay: string | null;
  maxPerOrder: number;
  days: { dayId: string; date: string; unitCents: number | null; buyable: boolean; left: number | 'available' | null }[];
  pass: PublicPass | null;
  /** Solo si llegó `X-CS-Preview` (§11). */
  preview?: boolean;
};

const bad = (field: string, message = 'invalid value'): BusinessException => BusinessException.badRequest('VALIDATION_ERROR', message, { field });

/** Parte del pase por entrada: la misma función para el público, el panel y (E5) el reembolso. */
export const passShareCents = (priceCents: number, entries: number): number => Math.floor(priceCents / entries);

/**
 * Lugar ocupado: vendido (`valid`) o apartado vigente. Una compra sin reloj (`reservedUntil` nulo, se creó sin cupo) vive 60 min:
 * si el dueño pone cupo mientras tanto, también cuenta.
 */
export const liveAt = (now: number) => ({
  OR: [
    { status: 'valid' as const },
    { status: 'reserved' as const, order: { reservedUntil: { gt: new Date(now) } } },
    { status: 'reserved' as const, order: { reservedUntil: null, createdAt: { gt: new Date(now - 60 * 60_000) } } },
  ],
});

/**
 * Boletos ocupados por día. Un boleto sin `dayId` (fila anterior a la migración) ocupa lugar en TODOS los días (§7).
 */
export async function takenByDay(prisma: Prisma.TransactionClient | PrismaService, eventId: string, dayIds: readonly string[], now: number): Promise<Map<string, number>> {
  const rows = await prisma.cardShowTicket.groupBy({ by: ['dayId'], where: { eventId, ...liveAt(now) }, _count: { _all: true } });
  const noDay = rows.find((r) => r.dayId === null)?._count._all ?? 0;
  return new Map(dayIds.map((id) => [id, noDay + (rows.find((r) => r.dayId === id)?._count._all ?? 0)]));
}

/**
 * card-show-boletos.service.ts — §CARDSHOW-BOLETOS etapa E1: oferta pública y temporada del Pase anual. ⛔ NO compra,
 * no cobra y no escribe compras, boletos ni pases (eso es `card-show-orders.service.ts`).
 */
@Injectable()
export class CardShowBoletosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pageCache: CardShowPageCache,
    private readonly tokens: CardShowTokensService,
    private readonly config: ConfigService,
  ) {}

  // ───────────────────────────── público ─────────────────────────────

  /**
   * `GET /card-show/offer`: sin caché, precio y cupo al instante del servidor. `previewToken`: la cabecera `X-CS-Preview`,
   * si llegó; entonces la respuesta dice `preview`.
   */
  async offer(now: number = Date.now(), previewToken?: string): Promise<PublicOffer> {
    if (previewToken === undefined) return this.offerAt(now, false);
    const preview = this.tokens.previewIsValid(previewToken, now);
    return { ...(await this.offerAt(now, preview)), preview };
  }

  /** §11: la liga de «Comprar antes de abrir». El token va en el fragmento y no se guarda en ningún lado. */
  async previewLink(actorUserId: string, now: number = Date.now()): Promise<{ url: string; expiresAt: string }> {
    const raw = (this.config.get<string>(ENV.PUBLIC_BASE_URL) ?? this.config.get<string>('APP_BASE_URL') ?? 'https://tcghunt.mx').trim();
    const site = raw.split(',')[0].replace(/\/+$/, '');
    const expiresAt = new Date(now + PREVIEW_TTL_MS).toISOString();
    const url = `${site}/card-show/comprar#preview=${this.tokens.previewToken(now)}`;
    // La liga permite cobrar con la venta apagada: queda quién la pidió y hasta cuándo vale. ⛔ Sin liga ni token.
    await this.audit.log({ actorUserId, action: 'card_show.preview_link_create', entityType: 'CardShow', after: { expiresAt } });
    return { url, expiresAt };
  }

  private async offerAt(now: number, preview: boolean): Promise<PublicOffer> {
    const pass = await this.publicPass(now, preview);
    const evs = await this.prisma.cardShowEvent.findMany({
      where: { isLegacy: false, cancelledAt: null, announceAt: { not: null, lte: new Date(now) } },
      include: { days: { orderBy: { date: 'asc' } } },
    });
    const { current } = computePageStage(evs as PageEventLite[], now);
    const ev = current ? evs.find((e) => e.id === current.id) : undefined;
    if (!ev) return { selling: false, reason: 'noEvent', tier: null, earlyLastDay: null, maxPerOrder: 0, days: [], pass };

    const state = eventSaleState(preview ? ignoringSwitchAndOpening(ev) : ev, ev.days, now);
    const taken = ev.entryCapacity === null ? new Map<string, number>() : await takenByDay(this.prisma, ev.id, ev.days.map((d) => d.id), now);
    const days = ev.days.map((d) => {
      const { unitCents } = dayPrice(ev, ev.days, d, now);
      const left = formatLeft(ev.entryCapacity, taken.get(d.id) ?? 0);
      return { dayId: d.id, date: dayToIso(d.date), unitCents, left, buyable: state.selling && dayIsOpen(ev, d, now) && unitCents !== null && left !== 0 };
    });
    const ref = ev.days.find((d) => dayIsOpen(ev, d, now)) ?? ev.days[0];
    return {
      eventId: ev.id,
      selling: state.selling,
      ...(state.selling ? {} : { reason: state.reason }),
      tier: ref ? dayPrice(ev, ev.days, ref, now).tier : null,
      earlyLastDay: ev.earlyLastDay ? dayToIso(ev.earlyLastDay) : null,
      maxPerOrder: ev.maxPerOrder,
      days,
      pass,
    };
  }

  /**
   * El Pase anual que se enseña (`offer` y `page`): la primera temporada, desde el año en curso y CON alguna edición de su
   * año anunciada (§3, CSB-28), cuyo último día no ha pasado; sin ninguna, `null`. Fecha y sede SOLO de ediciones
   * anunciadas (la cancelada se rotula).
   */
  async publicPass(now: number = Date.now(), preview = false): Promise<PublicPass | null> {
    const today = todayInTz(now, DEFAULT_TZ);
    const seasons = await this.prisma.cardShowPassSeason.findMany({ where: { year: { gte: Number(today.slice(0, 4)) } }, orderBy: { year: 'asc' } });
    if (!seasons.length) return null;
    const events = await this.loadEditionEvents();
    const views = seasons.map((s) => ({ s, editions: editionsOfYear(events, s.year, now) })).filter(({ editions }) => editions.some((e) => e.announced));
    if (!views.length) return null;
    const chosen = views.find(({ s, editions }) => {
      const last = lastSaleDay(s, editions);
      return last === null || last >= today;
    }) ?? views[0];
    const { s, editions } = chosen;
    const taken = await this.prisma.cardShowPass.count({ where: { seasonId: s.id, ...liveAt(now) } });
    const state = passSaleState(preview ? ignoringSwitchAndOpening(s) : s, editions, taken, now);
    return {
      year: s.year,
      selling: state.selling,
      ...(state.selling ? {} : { reason: state.reason }),
      unitCents: s.priceCents,
      shareCents: passShareCents(s.priceCents, s.entries),
      left: formatLeft(s.capacity, taken),
      entries: s.entries,
      earlyMinutes: s.earlyMinutes,
      // Derivado de la primera edición: solo si está anunciada (§3: «fecha y sede, solo de ediciones anunciadas»). La fecha fija es dato de la temporada.
      lastSaleDay: s.salesLastDay || editions[0]?.announced ? lastSaleDay(s, editions) : null,
      onCancel: s.onCancel,
      moreEditions: Math.max(0, s.entries - editions.filter((e) => e.announced || e.cancelled).length),
      eventId: editions[0]?.announced ? editions[0].id : null,
      editions: editions.filter((e) => e.announced).map((e) => ({ dates: e.dates, venueName: e.venueName, cancelled: e.cancelled })),
    };
  }

  // ───────────────────────────── panel ─────────────────────────────

  async getSeason(rawYear: string, now: number = Date.now()) {
    const year = this.parseYear(rawYear);
    const season = await this.prisma.cardShowPassSeason.findUnique({ where: { year } });
    return this.seasonView(year, season, now);
  }

  async putSeason(rawYear: string, dto: PutPassSeasonDto, actorUserId: string, now: number = Date.now()) {
    const year = this.parseYear(rawYear);
    const salesOpenAt = dto.salesOpenAt ? new Date(dto.salesOpenAt) : null;
    if (salesOpenAt && Number.isNaN(salesOpenAt.getTime())) throw bad('salesOpenAt');
    if (dto.salesLastDay && !isRealIsoDay(dto.salesLastDay)) throw bad('salesLastDay');
    const data = {
      priceCents: dto.priceCents,
      capacity: dto.capacity,
      salesOpenAt,
      salesLastDay: dto.salesLastDay ? new Date(`${dto.salesLastDay}T00:00:00Z`) : null,
      onCancel: dto.onCancel,
      ...(dto.onlineSalesEnabled === undefined ? {} : { onlineSalesEnabled: dto.onlineSalesEnabled }),
    } satisfies Prisma.CardShowPassSeasonUpdateInput;
    const season = await runSerializable(
      this.prisma,
      async (tx) => {
        const cur = await tx.cardShowPassSeason.findUnique({ where: { year } });
        if (cur) {
          const sold = await tx.cardShowPass.count({ where: { seasonId: cur.id, status: { in: ['reserved', 'valid'] } } });
          if (dto.capacity < sold) throw BusinessException.conflict('CS_CAPACITY_BELOW_SOLD', 'CS_CAPACITY_BELOW_SOLD', { sold });
        }
        const row = await tx.cardShowPassSeason.upsert({ where: { year }, create: { year, ...data }, update: data });
        await this.audit.log(
          {
            actorUserId,
            action: 'card_show.pass_season_set',
            entityType: 'CardShowPassSeason',
            entityId: row.id,
            before: { onlineSalesEnabled: cur?.onlineSalesEnabled ?? false },
            after: { year, priceCents: row.priceCents, capacity: row.capacity, onCancel: row.onCancel, onlineSalesEnabled: row.onlineSalesEnabled },
          },
          tx,
        );
        return row;
      },
      { label: 'card-show.pass-season.put' },
    );
    this.pageCache.clear();
    return this.seasonView(year, season, now);
  }

  // ───────────────────────────── helpers ─────────────────────────────

  private parseYear(raw: string): number {
    if (!/^20\d\d$/.test(raw)) throw BusinessException.notFound();
    return Number(raw);
  }

  private loadEditionEvents() {
    return this.prisma.cardShowEvent.findMany({
      where: { isLegacy: false, passEligible: true },
      select: { id: true, isLegacy: true, passEligible: true, announceAt: true, cancelledAt: true, timezone: true, venueName: true, days: { select: { date: true, closesAt: true } } },
    });
  }

  /** Vista del panel. Sin temporada guardada: nulos (el panel propone; nada se guarda solo). */
  private async seasonView(year: number, season: CardShowPassSeason | null, now: number) {
    const editions: Edition[] = editionsOfYear(await this.loadEditionEvents(), year, now);
    const [sold, reserved] = season
      ? await Promise.all([
          this.prisma.cardShowPass.count({ where: { seasonId: season.id, status: 'valid' } }),
          this.prisma.cardShowPass.count({ where: { seasonId: season.id, status: 'reserved', order: { reservedUntil: { gt: new Date(now) } } } }),
        ])
      : [0, 0];
    const entries = season?.entries ?? 3;
    return {
      year,
      saved: season !== null,
      /** ¿Se ve en la página? Temporada guardada con alguna edición de su año anunciada (misma regla que `publicPass`). */
      public: season !== null && editions.some((e) => e.announced),
      priceCents: season?.priceCents ?? null,
      capacity: season?.capacity ?? null,
      salesOpenAt: season?.salesOpenAt?.toISOString() ?? null,
      salesLastDay: season?.salesLastDay ? dayToIso(season.salesLastDay) : null,
      onlineSalesEnabled: season?.onlineSalesEnabled ?? false,
      onCancel: season?.onCancel ?? 'share',
      entries,
      sold,
      reserved,
      lastSaleDay: lastSaleDay({ salesLastDay: season?.salesLastDay ?? null }, editions),
      editions: editions.map((e) => ({ dates: e.dates, venueName: e.venueName, cancelled: e.cancelled, announced: e.announced })),
      shareCents: season ? passShareCents(season.priceCents, entries) : null,
      ...(season ? { sale: passSaleState(season, editions, sold + reserved, now) } : {}),
    };
  }
}
