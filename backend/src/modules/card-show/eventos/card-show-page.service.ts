import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { BusinessException } from '../../../common/business.exception';
import { assertEnumFilter } from '../../../common/enum-filter';
import { AuditService } from '../../audit/audit.service';
import { CONTACT_SETTINGS_KEY, WHATSAPP_RE } from './card-show-events.constants';
import { eventWindow } from './event-stage.util';
import { dayToIso } from './event-time.util';
import {
  computePageStage,
  formatLeft,
  PAGE_STAGES,
  PageDoc,
  PageEventLite,
  PageStage,
  readPage,
  RecapDoc,
  validatePage,
  validateRecap,
} from './event-page.util';
import { processCardShowImage } from './card-show-image.util';
import { CardShowPageCache } from './card-show-page.cache';
import { CardShowBoletosService, PublicPass, Occupancy, isPending, occupancyByDay, publicLeft } from './card-show-boletos.service';
import { dayIsOpen, dayPrice, eventSaleState } from './event-sales.util';

const IMAGE_PATH = '/api/v1/card-show/images';
const CACHE_MS = 60_000;
export const PUBLIC_CONTACT_EMAIL = 'contacto@tcghunt.mx';
/** CSR-15: dial `card_show_jakomi_collab` (= `SettingKey.CARD_SHOW_JAKOMI_COLLAB`); sin fila o valor no booleano ⇒ `true` (fail-open). */
const JAKOMI_COLLAB_KEY = 'card_show_jakomi_collab';

const bad = (field: string, message = 'invalid value'): BusinessException => BusinessException.badRequest('VALIDATION_ERROR', message, { field });
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const pageEventInclude = { days: { orderBy: { date: 'asc' } } } satisfies Prisma.CardShowEventInclude;
type EventWithDays = Prisma.CardShowEventGetPayload<{ include: typeof pageEventInclude }>;

export type PublicPage = {
  stage: PageStage;
  headerTab: boolean;
  brand: { jakomi: boolean };
  contact: { whatsapp: string | null; email: string };
  event: Record<string, unknown> | null;
  sections: { id: string; visible: true; texts: Record<string, unknown> }[];
  notifyOpen: boolean;
  recap: Record<string, unknown> | null;
  /** §CARDSHOW-BOLETOS §5: el mismo Pase anual que `offer` (también en `before`/`after`). */
  pass: PublicPass | null;
};

/**
 * card-show-page.service.ts — §CARDSHOW-EVENTOS entrega 2 (docs/API_CONTRACT_CARDSHOW_EVENTOS.md §2.1, §3.3, §3.4).
 *  - Panel: constructor de la página (borrador con guardado automático, publicar, vista previa «ver como»), portada y logos.
 *  - Público: `GET /card-show/page` (caché 60 s) y las imágenes. La etapa SE CALCULA al leer con el reloj inyectable.
 * Reglas que hace cumplir: un evento sin anunciar, cancelado o legado NUNCA viaja a un lector sin sesión; jamás montos de mesas,
 * patrocinios ni gastos, ni datos de contactos (solo marca/etiqueta de quien tiene mesa pagada o `showOnPage`); el interruptor
 * «Venta en línea» del evento apagado ⇒ `onSale=false` siempre (§CARDSHOW-BOLETOS §1). Dinero en centavos enteros.
 */
@Injectable()
export class CardShowPageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly boletos: CardShowBoletosService,
    private readonly cache: CardShowPageCache,
  ) {}

  clearCache(): void {
    this.cache.clear();
  }

  /** «Evento vigente» (§2.1): lo usan los formularios viejos para cerrarse (`403 REGISTRO_CERRADO`). */
  async hasCurrentEvent(now: number = Date.now()): Promise<boolean> {
    const evs = await this.prisma.cardShowEvent.findMany({ where: { isLegacy: false, cancelledAt: null, announceAt: { not: null, lte: new Date(now) } }, include: pageEventInclude });
    return computePageStage(evs as PageEventLite[], now).current !== null;
  }

  // ───────────────────────────── panel: constructor ─────────────────────────────

  async getDraft(eventId: string) {
    const ev = await this.load(eventId);
    return this.draftView(ev);
  }

  /** Guardado automático: reemplaza el borrador. Cuerpo `{sections, recap?}` (`recap` ausente = sin cambio; `null` = quitar). */
  async putDraft(eventId: string, body: unknown) {
    const ev = await this.load(eventId);
    this.assertWritable(ev);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('body', 'object expected');
    const b = body as Record<string, unknown>;
    for (const k of Object.keys(b)) if (k !== 'sections' && k !== 'recap') throw bad(k, 'unknown property');
    const doc = validatePage({ sections: b.sections }, bad);
    const prev = (ev.pageDraftJson ?? {}) as { recap?: RecapDoc | null };
    let recap: RecapDoc | null = prev.recap ?? null;
    if (b.recap !== undefined) {
      if (b.recap === null) recap = null;
      else {
        const ids = new Set((await this.prisma.cardShowTournament.findMany({ where: { eventId }, select: { id: true } })).map((t) => t.id));
        recap = validateRecap(b.recap, ids, bad);
      }
    }
    const row = await this.prisma.cardShowEvent.update({ where: { id: eventId }, data: { pageDraftJson: { sections: doc.sections, recap } as unknown as Prisma.InputJsonValue }, include: pageEventInclude });
    this.clearCache();
    return this.draftView(row);
  }

  async publish(eventId: string, actorUserId: string, now: number = Date.now()) {
    const ev = await this.load(eventId);
    this.assertWritable(ev);
    const draft = this.draftOf(ev);
    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.cardShowEvent.update({
        where: { id: eventId },
        data: {
          pageJson: { sections: draft.doc.sections } as unknown as Prisma.InputJsonValue,
          recapJson: draft.recap ? (draft.recap as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
          pagePublishedAt: new Date(now),
        },
        include: pageEventInclude,
      });
      await this.audit.log({ actorUserId, action: 'card_show.page_published', entityType: 'CardShowEvent', entityId: eventId, after: { sections: draft.doc.sections.length, visible: draft.doc.sections.filter((s) => s.visible).length } }, tx);
      return r;
    });
    this.clearCache();
    return this.draftView(row);
  }

  /** Vista previa «ver como» desde el BORRADOR, con la misma forma que la pública. Solo con sesión (el controlador es `super_admin`). */
  async preview(eventId: string, as: string | undefined, now: number = Date.now()): Promise<PublicPage> {
    // `as` es un SELECTOR obligatorio (§0-Q): ausente, vacío o fuera de dominio ⇒ 400 {field, allowed}.
    const stage = assertEnumFilter('as', as === undefined || as.trim() === '' ? '' : as, PAGE_STAGES);
    const ev = await this.load(eventId);
    const draft = this.draftOf(ev);
    return this.assemble(stage, stage === 'on_sale' || stage === 'live' ? ev : null, stage === 'after' ? ev : null, draft.doc, draft.recap, now);
  }

  // ───────────────────────────── panel: imágenes ─────────────────────────────

  async uploadHero(eventId: string, file: Buffer, actorUserId: string) {
    const ev = await this.load(eventId);
    this.assertWritable(ev);
    const img = await processCardShowImage(file, 'hero');
    await this.prisma.$transaction(async (tx) => {
      await tx.cardShowImage.create({ data: { key: img.key, kind: 'hero', eventId, webp: img.webp, bytes: img.webp.length, width: img.width, height: img.height } });
      await tx.cardShowEvent.update({ where: { id: eventId }, data: { heroImageKey: img.key } });
      if (ev.heroImageKey) await tx.cardShowImage.deleteMany({ where: { key: ev.heroImageKey } });
      await this.audit.log({ actorUserId, action: 'card_show.hero_image_set', entityType: 'CardShowEvent', entityId: eventId, after: { bytes: img.webp.length } }, tx);
    });
    this.clearCache();
    return { heroImageKey: img.key, url: `${IMAGE_PATH}/${img.key}` };
  }

  async uploadLogo(eventId: string, sponsorshipId: string, file: Buffer, actorUserId: string) {
    const ev = await this.load(eventId);
    this.assertWritable(ev);
    const sp = await this.prisma.cardShowSponsorship.findFirst({ where: { id: sponsorshipId, eventId }, select: { id: true, logoKey: true } });
    if (!sp) throw BusinessException.notFound();
    const img = await processCardShowImage(file, 'logo');
    await this.prisma.$transaction(async (tx) => {
      await tx.cardShowImage.create({ data: { key: img.key, kind: 'logo', eventId, webp: img.webp, bytes: img.webp.length, width: img.width, height: img.height } });
      await tx.cardShowSponsorship.update({ where: { id: sp.id }, data: { logoKey: img.key } });
      if (sp.logoKey) await tx.cardShowImage.deleteMany({ where: { key: sp.logoKey } });
      await this.audit.log({ actorUserId, action: 'card_show.sponsorship_logo_set', entityType: 'CardShowSponsorship', entityId: sp.id, after: { eventId, bytes: img.webp.length } }, tx);
    });
    this.clearCache();
    return { logoKey: img.key, url: `${IMAGE_PATH}/${img.key}` };
  }

  /**
   * Bytes WebP de una imagen. Público (`adminView=false`): solo si su evento está ANUNCIADO (`announceAt ≤ ahora`), no cancelado y no
   * legado; cualquier otro caso ⇒ `404` (misma respuesta que una clave inexistente). `adminView` (ruta `super_admin`) salta esa regla.
   */
  async image(key: string, now: number = Date.now(), adminView = false): Promise<Buffer> {
    if (!/^[0-9a-f]{32}$/.test(key)) throw BusinessException.notFound();
    const img = await this.prisma.cardShowImage.findUnique({ where: { key }, select: { webp: true, eventId: true } });
    if (!img) throw BusinessException.notFound();
    if (!adminView) {
      const ev = await this.prisma.cardShowEvent.findUnique({ where: { id: img.eventId }, select: { announceAt: true, cancelledAt: true, isLegacy: true } });
      if (!ev || ev.isLegacy || ev.cancelledAt || !ev.announceAt || ev.announceAt.getTime() > now) throw BusinessException.notFound();
    }
    return Buffer.from(img.webp);
  }

  // ───────────────────────────── público ─────────────────────────────

  /** `GET /card-show/page`. Sin `now` explícito se sirve de una caché de 60 s, que se limpia al guardar evento, días o temporada (§5). */
  async publicPage(nowArg?: number): Promise<PublicPage> {
    const useCache = nowArg === undefined;
    const now = nowArg ?? Date.now();
    const cached = useCache ? this.cache.get(now, CACHE_MS) : null;
    if (cached) return cached;
    const generation = this.cache.begin();
    const evs = await this.prisma.cardShowEvent.findMany({ where: { isLegacy: false, cancelledAt: null, announceAt: { not: null, lte: new Date(now) } }, include: pageEventInclude });
    const { stage, current, last } = computePageStage(evs as PageEventLite[], now);
    const byId = new Map(evs.map((e) => [e.id, e]));
    const cur = current ? (byId.get(current.id) as EventWithDays) : null;
    const lst = last ? (byId.get(last.id) as EventWithDays) : null;
    const published: PageDoc = cur ? readPage(cur.pageJson, cur.name) : { sections: [] };
    const recap = lst?.recapJson ? (lst.recapJson as unknown as RecapDoc) : { winners: [] };
    const value = await this.assemble(stage, cur, lst, published, recap, now);
    if (useCache) this.cache.set(generation, now, value);
    return value;
  }

  /** `GET /card-show/header`: la misma etapa (y la misma caché de 60 s) que `page`; nada más. */
  async headerTab(): Promise<boolean> {
    return (await this.publicPage()).headerTab;
  }

  /** `GET /card-show/header` (CSR-15/19): la pestaña y la marca, de la misma caché. */
  async header(): Promise<{ headerTab: boolean; brand: { jakomi: boolean } }> {
    const p = await this.publicPage();
    return { headerTab: p.headerTab, brand: p.brand };
  }

  // ───────────────────────────── armado ─────────────────────────────

  private async assemble(stage: PageStage, cur: EventWithDays | null, last: EventWithDays | null, doc: PageDoc, recapDoc: RecapDoc | null, now: number): Promise<PublicPage> {
    const settings = await this.contactSettings();
    const base: PublicPage = {
      stage,
      headerTab: stage === 'on_sale' || stage === 'live',
      brand: { jakomi: await this.jakomiCollab() },
      contact: { whatsapp: settings.whatsapp, email: PUBLIC_CONTACT_EMAIL },
      event: null,
      sections: [],
      notifyOpen: stage === 'before' || stage === 'after',
      recap: null,
      pass: await this.boletos.publicPass(now),
    };
    if (cur) {
      base.event = await this.eventView(cur, now);
      base.sections = doc.sections.filter((s) => s.visible).map((s) => ({ id: s.id, visible: true as const, texts: s.texts as Record<string, unknown> }));
    }
    if (stage === 'after' && last) base.recap = await this.recapView(last, recapDoc ?? { winners: [] });
    return base;
  }

  /** CSR-15: ¿se muestra «TCG HUNT × Jakomi»? Cambia desde el panel sin despliegue (la caché pública de 60 s lo recoge). */
  private async jakomiCollab(): Promise<boolean> {
    const row = await this.prisma.configSetting.findUnique({ where: { key: JAKOMI_COLLAB_KEY } });
    return row?.valueJson !== false;
  }

  private async contactSettings(): Promise<{ whatsapp: string | null }> {
    const row = await this.prisma.configSetting.findUnique({ where: { key: CONTACT_SETTINGS_KEY } });
    const v = (row?.valueJson ?? null) as { whatsapp?: unknown } | null;
    return { whatsapp: typeof v?.whatsapp === 'string' && WHATSAPP_RE.test(v.whatsapp) ? v.whatsapp : null };
  }

  private async eventView(ev: EventWithDays, now: number): Promise<Record<string, unknown>> {
    const nowDate = new Date(now);
    const live = { OR: [{ status: 'valid' as const }, { status: 'reserved' as const, order: { reservedUntil: { gt: nowDate } } }] };
    const openDays = ev.days.filter((d) => dayIsOpen(ev, d, now));
    const refDays = openDays.length ? openDays : ev.days;
    const [tournaments, tables, sponsorships, takenDays, entriesByTournament] = await Promise.all([
      this.prisma.cardShowTournament.findMany({ where: { eventId: ev.id, active: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], include: { day: true } }),
      this.prisma.cardShowTable.findMany({ where: { eventId: ev.id }, select: { contactId: true, paidAt: true, contact: { select: { brand: true } } } }),
      this.prisma.cardShowSponsorship.findMany({ where: { eventId: ev.id, showOnPage: true }, orderBy: { id: 'asc' }, select: { label: true, logoKey: true, contact: { select: { brand: true } } } }),
      ev.entryCapacity === null ? Promise.resolve(new Map<string, Occupancy>()) : occupancyByDay(this.prisma, ev.id, refDays.map((d) => d.id), now),
      this.prisma.cardShowTournamentEntry.groupBy({ by: ['tournamentId'], where: { tournament: { eventId: ev.id }, ...live }, _count: { _all: true } }),
    ]);
    const taken = new Map(entriesByTournament.map((r) => [r.tournamentId, r._count._all]));
    const { start, end } = eventWindow(ev, ev.days);
    const sale = eventSaleState(ev, ev.days, now);
    const salesOn = sale.selling;
    // Precio vigente del primer día que aún se puede comprar; el cupo (por día) enseña el día con más lugares.
    const price = refDays.length ? dayPrice(ev, ev.days, refDays[0], now) : null;
    const entryTaken = [...takenDays.values()].sort((a, b) => a.sold + a.held - (b.sold + b.held))[0] ?? { sold: 0, held: 0 };
    const entryLeft = publicLeft(ev.entryCapacity, entryTaken);
    // §12.1 b): con `entry.left` 0, basta que un día abierto tenga lugares apartados sin pagar.
    const entryPending = entryLeft === 0 && openDays.some((d) => isPending(ev.entryCapacity, takenDays.get(d.id) ?? { sold: 0, held: 0 }));
    const vendors = [
      ...new Set(
        tables
          .filter((t) => t.paidAt && t.contact)
          // CSE2-S4: solo el NOMBRE COMERCIAL (marca). Sin marca no se lista: nombre y apellido son dato personal sin consentimiento de publicación.
          .map((t) => (t.contact?.brand ?? '').trim())
          .filter((n) => n !== ''),
      ),
    ].sort((a, b) => a.localeCompare(b, 'es'));
    const rules = Array.isArray(ev.rulesJson) ? (ev.rulesJson as { q?: unknown; a?: unknown; visible?: unknown }[]) : [];
    return {
      slug: ev.slug,
      name: ev.name,
      shortName: ev.shortName,
      timezone: ev.timezone,
      venue: { name: ev.venueName, area: ev.venueArea, address: ev.venueAddress },
      days: ev.days.map((d) => ({ date: dayToIso(d.date), opensAt: d.opensAt, closesAt: d.closesAt })),
      startsAt: start === null ? null : new Date(start).toISOString(),
      endsAt: end === null ? null : new Date(end).toISOString(),
      heroImageUrl: ev.heroImageKey ? `${IMAGE_PATH}/${ev.heroImageKey}` : null,
      entry: {
        name: ev.entryName,
        note: ev.entryNote,
        priceCents: price ? price.unitCents : ev.entryPriceCents,
        tier: price?.tier ?? 'day',
        dayPriceCents: refDays[0]?.entryPriceCents ?? ev.entryPriceCents,
        earlyLastDay: ev.earlyLastDay ? dayToIso(ev.earlyLastDay) : null,
        left: entryLeft,
        pending: entryPending,
        ...(sale.selling ? {} : { reason: sale.reason }),
      },
      tournaments: tournaments.map((t) => ({
        id: t.id,
        date: t.day ? dayToIso(t.day.date) : null,
        game: t.game,
        name: t.name,
        format: t.format,
        startsAt: t.startsAt,
        priceCents: t.priceCents,
        left: formatLeft(t.capacity, taken.get(t.id) ?? 0),
        minorsPolicy: t.minorsPolicy,
        requiresPlayerId: t.requiresPlayerId,
        prizesText: t.prizesText,
      })),
      onSale: salesOn,
      salesOpenAt: iso(ev.salesOpenAt),
      tablesPaid: tables.filter((t) => t.paidAt).length,
      tablesLeft: tables.filter((t) => t.contactId === null).length,
      partners: sponsorships
        .map((s) => ({ name: (s.label?.trim() || s.contact.brand?.trim() || '').trim(), logoUrl: s.logoKey ? `${IMAGE_PATH}/${s.logoKey}` : null }))
        .filter((p) => p.name !== ''),
      vendors,
      faq: rules.filter((r) => r.visible !== false && typeof r.q === 'string' && typeof r.a === 'string').map((r) => ({ q: r.q as string, a: r.a as string })),
    };
  }

  private async recapView(ev: EventWithDays, recap: RecapDoc): Promise<Record<string, unknown>> {
    const [attendees, tournaments, tables] = await Promise.all([
      this.prisma.cardShowTicket.count({ where: { eventId: ev.id, status: 'valid' } }),
      this.prisma.cardShowTournament.findMany({ where: { eventId: ev.id, active: true }, select: { id: true, name: true } }),
      this.prisma.cardShowTable.count({ where: { eventId: ev.id, paidAt: { not: null } } }),
    ]);
    const names = new Map(tournaments.map((t) => [t.id, t.name]));
    return {
      name: ev.name,
      dates: ev.days.map((d) => dayToIso(d.date)),
      attendees,
      tournaments: tournaments.length,
      tables,
      winners: recap.winners.filter((w) => names.has(w.tournamentId)).map((w) => ({ tournamentId: w.tournamentId, tournamentName: names.get(w.tournamentId) as string, place: w.place, name: w.name })),
    };
  }

  // ───────────────────────────── helpers ─────────────────────────────

  private async load(id: string): Promise<EventWithDays> {
    const ev = await this.prisma.cardShowEvent.findUnique({ where: { id }, include: pageEventInclude });
    if (!ev) throw BusinessException.notFound();
    return ev;
  }

  private assertWritable(ev: { isLegacy: boolean }): void {
    if (ev.isLegacy) throw BusinessException.conflict('CS_EVENT_LEGACY', 'CS_EVENT_LEGACY', {});
  }

  private draftOf(ev: EventWithDays): { doc: PageDoc; recap: RecapDoc | null } {
    const raw = (ev.pageDraftJson ?? {}) as { recap?: RecapDoc | null };
    const hasDraft = !!raw && Array.isArray((raw as { sections?: unknown }).sections) && (raw as { sections: unknown[] }).sections.length > 0;
    // Sin borrador todavía: se parte de lo publicado (o de los valores por omisión), así «Publicar» nunca deja la página vacía.
    const doc = hasDraft ? readPage(raw, ev.name) : readPage(ev.pageJson, ev.name);
    const recap = hasDraft ? (raw.recap ?? null) : ((ev.recapJson as unknown as RecapDoc | null) ?? null);
    return { doc, recap };
  }

  private draftView(ev: EventWithDays) {
    const d = this.draftOf(ev);
    const published = readPage(ev.pageJson, ev.name);
    const publishedRecap = (ev.recapJson as unknown as RecapDoc | null) ?? null;
    const dirty = !ev.pagePublishedAt || JSON.stringify(d.doc) !== JSON.stringify(published) || JSON.stringify(d.recap) !== JSON.stringify(publishedRecap);
    return {
      sections: d.doc.sections,
      recap: d.recap,
      publishedAt: iso(ev.pagePublishedAt),
      hasUnpublishedChanges: dirty,
      heroImageUrl: ev.heroImageKey ? `${IMAGE_PATH}/${ev.heroImageKey}` : null,
    };
  }
}

