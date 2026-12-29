import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { BusinessException } from '../../../common/business.exception';
import { AuditService } from '../../audit/audit.service';
import { CardShowService } from '../card-show.service';
import { CardShowThrottleService } from '../card-show-throttle.service';
import { normalizeEmail } from '../mailbox.util';
import { normalizeMxPhone } from '../phone.util';
import { csvDocument } from '../csv.util';
import { CONTACTS_PAGE_SIZE_DEFAULT, CONTACTS_PAGE_SIZE_MAX, CONTACT_TYPES, ContactType, EXPORT_PURPOSES, ExportPurpose, FOLLOW_UP_FILTER_VALUES, KIND_FILTER_VALUES, KIND_LABEL_ES, NOTE_MAX, NOTICES_FILTER_VALUES } from './card-show-events.constants';
import { CONTACT_SORT_VALUES, ContactSort, CreateContactDto, CreateNoteDto, PatchContactDto } from './card-show-contacts.dto';
import { hasNoticeConsent, noticePrivacyVersions } from './notice-consent.util';
import { computeFollowUp, FollowUp, maskEmail, nameNormOf, normText } from './contact.util';
import { dayToIso, isRealIsoDay, todayInTz } from './event-time.util';
import { eventWindow } from './event-stage.util';
import { assertEnumFilter, parseEnumFilter } from '../../../common/enum-filter';

const bad = (field: string, message = 'invalid value'): BusinessException => BusinessException.badRequest('VALIDATION_ERROR', message, { field });
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** Qué campos pidió cada fuente de origen (para «no se pidió», §2.3). Solo `lastName` y `phone` varían. */
const ASKED = {
  visitor: { lastName: false, phone: false },
  merchant: { lastName: false, phone: true },
  sponsor: { lastName: false, phone: true },
  signup: { lastName: false, phone: false },
  order: { lastName: true, phone: true },
} as const;
type SourceKind = keyof typeof ASKED;

/** Orden único de contactos (lista y CSV). `recent`: `firstRegisteredAt` desc; `name`: `nameNorm` asc; en ambos, `id` asc como desempate estable. */
export function contactComparator(sort: ContactSort): (a: { idx: { c: ContactRow; firstAt: Date | null } }, b: { idx: { c: ContactRow; firstAt: Date | null } }) => number {
  const when = (x: { idx: { c: ContactRow; firstAt: Date | null } }): number => (x.idx.firstAt ?? x.idx.c.createdAt).getTime();
  return (a, b) => (sort === 'name' ? a.idx.c.nameNorm.localeCompare(b.idx.c.nameNorm) : when(b) - when(a)) || a.idx.c.id.localeCompare(b.idx.c.id);
}

export interface ContactFilters {
  type?: string;
  eventId?: string;
  inAll?: string;
  notices?: string;
  kind?: string;
  followUp?: string;
  sort?: string;
  q?: string;
  page?: string;
  pageSize?: string;
}
interface ParsedFilters {
  type?: ContactType;
  eventId?: string;
  inAll: boolean;
  notices?: 'yes' | 'no';
  kind?: (typeof KIND_FILTER_VALUES)[number];
  followUp?: (typeof FOLLOW_UP_FILTER_VALUES)[number];
  sort: ContactSort;
  q?: string;
  page: number;
  pageSize: number;
}
interface EventLite {
  id: string;
  shortName: string;
  name: string;
  timezone: string;
  announceAt: Date | null;
  cancelledAt: Date | null;
  start: number | null;
  end: number | null;
}
const CSV_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' });
type ContactRow = Prisma.CardShowContactGetPayload<object>;
interface Idx {
  c: ContactRow;
  sources: Set<SourceKind>;
  attendee: boolean;
  eventIds: Set<string>;
  notes: Map<string, { followUpOn: Date | null; createdAt: Date }[]>;
  closed: Set<string>;
  /** La fecha más antigua entre sus registros confirmados (leads, preinscripciones) y compras; `null` ⇒ alta manual (cae a `c.createdAt`). */
  firstAt: Date | null;
}

/**
 * card-show-contacts.service.ts — §CARDSHOW-EVENTOS §2.3, §3.2. Directorio de contactos (la persona, una sola vez) para todos
 * los eventos, incluido dic-2026. Solo `super_admin`. El seguimiento («Sin nota» / «Contactado» / «Cerrado») NO se guarda:
 * se deriva de notas, mesas y patrocinios (§2.2). `mailboxHmac` NUNCA sale en una respuesta.
 *
 * El índice se arma en memoria con consultas acotadas (una por fuente): el directorio es de miles de filas, no de millones,
 * y así los filtros de tipo, evento, «en todos», avisos y seguimiento se combinan sin SQL a medida.
 */
@Injectable()
export class CardShowContactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cardShow: CardShowService,
    private readonly throttle: CardShowThrottleService,
  ) {}

  // ───────────────────────────── filtros ─────────────────────────────

  parseFilters(raw: ContactFilters): ParsedFilters {
    const type = parseEnumFilter('type', raw.type, CONTACT_TYPES as readonly ContactType[]);
    const notices = parseEnumFilter('notices', raw.notices, NOTICES_FILTER_VALUES);
    const kind = parseEnumFilter('kind', raw.kind, KIND_FILTER_VALUES);
    const followUp = parseEnumFilter('followUp', raw.followUp, FOLLOW_UP_FILTER_VALUES);
    const sort: ContactSort = parseEnumFilter('sort', raw.sort, CONTACT_SORT_VALUES) ?? 'recent';
    let eventId: string | undefined;
    if (raw.eventId !== undefined && raw.eventId !== '') {
      if (!ID_RE.test(raw.eventId)) throw bad('eventId');
      eventId = raw.eventId;
    }
    let inAll = false;
    if (raw.inAll !== undefined && raw.inAll !== '') {
      if (raw.inAll !== 'true' && raw.inAll !== 'false') throw bad('inAll');
      inAll = raw.inAll === 'true';
    }
    if (followUp && !eventId) throw bad('eventId', 'followUp needs eventId');
    const page = this.intParam('page', raw.page, 1, 1, 1_000_000);
    const pageSize = this.intParam('pageSize', raw.pageSize, CONTACTS_PAGE_SIZE_DEFAULT, 1, CONTACTS_PAGE_SIZE_MAX);
    const q = raw.q !== undefined && raw.q.trim() !== '' ? raw.q.trim().slice(0, 120) : undefined;
    return { type, eventId, inAll, notices, kind, followUp, sort, q, page, pageSize };
  }

  private intParam(field: string, v: string | undefined, dflt: number, min: number, max: number): number {
    if (v === undefined || v === '') return dflt;
    if (!/^\d{1,7}$/.test(v)) throw bad(field);
    const n = Number(v);
    if (n < min || n > max) throw bad(field);
    return n;
  }

  // ───────────────────────────── lista ─────────────────────────────

  async list(raw: ContactFilters, now: number = Date.now()) {
    const f = this.parseFilters(raw);
    const all = await this.filtered(f, now);
    const start = (f.page - 1) * f.pageSize;
    return { total: all.length, page: f.page, pageSize: f.pageSize, items: all.slice(start, start + f.pageSize).map((x) => x.item) };
  }

  private async filtered(f: ParsedFilters, now: number) {
    const { index, events } = await this.loadIndex();
    if (f.eventId && !events.some((e) => e.id === f.eventId)) throw bad('eventId', 'unknown event');
    const today = (tz: string): string => todayInTz(now, tz);
    const counted = events.filter((e) => e.announceAt && !e.cancelledAt);
    const q = f.q ? normText(f.q) : null;
    const evById = new Map(events.map((e) => [e.id, e]));
    const out: { idx: Idx; item: ReturnType<CardShowContactsService['toItem']> }[] = [];
    for (const idx of index) {
      const types = this.typesOf(idx);
      if (f.type && !types.includes(f.type)) continue;
      if (f.eventId && !idx.eventIds.has(f.eventId)) continue;
      if (f.inAll && !(counted.length > 0 && counted.every((e) => idx.eventIds.has(e.id)))) continue;
      const notices = this.noticesOf(idx.c);
      if (f.notices === 'yes' && notices !== 'yes') continue;
      if (f.notices === 'no' && notices === 'yes') continue;
      if (f.kind && (idx.c.kind ?? 'none') !== f.kind) continue; // CSR-8: se combina con «Interesado en el próximo» y el resto
      let fu: (FollowUp & { eventId: string }) | undefined;
      const fuEvent = f.eventId ?? this.latestVendorEvent(idx, events);
      if (fuEvent && (idx.c.isMerchant || idx.c.isSponsor)) {
        const tz = evById.get(fuEvent)?.timezone ?? 'America/Mexico_City';
        fu = { ...computeFollowUp(idx.notes.get(fuEvent) ?? [], idx.closed.has(fuEvent), today(tz)), eventId: fuEvent };
      }
      if (f.followUp) {
        // Se mide para el evento pedido (`parseFilters` exige `eventId` con `followUp`); sin nota ni pago ⇒ `none`.
        const evId = f.eventId as string;
        const mine = computeFollowUp(idx.notes.get(evId) ?? [], idx.closed.has(evId), today(evById.get(evId)?.timezone ?? 'America/Mexico_City'));
        if (f.followUp === 'due' ? !mine.due : mine.state !== f.followUp) continue;
      }
      if (q) {
        const hay = [idx.c.nameNorm, idx.c.brand ? normText(idx.c.brand) : '', idx.c.email ? normText(idx.c.email) : ''];
        if (!hay.some((h) => h.includes(q))) continue;
      }
      out.push({ idx, item: this.toItem(idx, types, events, fu) });
    }
    out.sort(contactComparator(f.sort)); // un único comparador para la lista y el CSV, ANTES de paginar
    return out;
  }

  private latestVendorEvent(idx: Idx, events: EventLite[]): string | undefined {
    const withData = events.filter((e) => idx.notes.has(e.id) || idx.closed.has(e.id) || idx.eventIds.has(e.id));
    return withData.length ? withData[0].id : undefined; // `events` ya viene del más reciente al más antiguo
  }

  private typesOf(idx: Idx): ContactType[] {
    const t: ContactType[] = [];
    if (idx.attendee) t.push('attendee');
    if (idx.c.isMerchant) t.push('merchant');
    if (idx.c.isSponsor) t.push('sponsor');
    return t.length ? t : ['attendee'];
  }

  private noticesOf(c: ContactRow): 'yes' | 'unsubscribed' | 'no_email' {
    if (c.noticesUnsubscribedAt) return 'unsubscribed';
    if (!c.email) return 'no_email';
    return 'yes';
  }

  private notAskedOf(idx: Idx): string[] {
    if (idx.sources.size === 0) return []; // alta manual: el panel pudo capturarlo, no hay nada que «no se pidió»
    const out: string[] = [];
    for (const field of ['lastName', 'phone'] as const) {
      if (idx.c[field] === null && [...idx.sources].every((s) => !ASKED[s][field])) out.push(field);
    }
    return out;
  }

  private toItem(idx: Idx, types: ContactType[], events: EventLite[], followUp?: FollowUp & { eventId: string }) {
    const c = idx.c;
    const notices = this.noticesOf(c);
    return {
      id: c.id,
      name: [c.firstName, c.lastName].filter(Boolean).join(' '),
      brand: c.brand,
      types,
      email: c.email && notices === 'unsubscribed' ? maskEmail(c.email) : c.email,
      phone: c.phone,
      notAsked: this.notAskedOf(idx),
      events: events.filter((e) => idx.eventIds.has(e.id)).map((e) => ({ id: e.id, shortName: e.shortName })),
      notices,
      kind: c.kind ?? null, // CSR-8: `null` ⇒ «Sin tipo»
      firstRegisteredAt: (idx.firstAt ?? c.createdAt).toISOString(),
      ...(followUp ? { followUp } : {}),
    };
  }

  // ───────────────────────────── índice ─────────────────────────────

  private async loadEvents(): Promise<EventLite[]> {
    const evs = await this.prisma.cardShowEvent.findMany({ include: { days: true } });
    return evs
      .map((e) => {
        const w = eventWindow(e, e.days);
        return { id: e.id, shortName: e.shortName, name: e.name, timezone: e.timezone, announceAt: e.announceAt, cancelledAt: e.cancelledAt, start: w.start, end: w.end };
      })
      .sort((a, b) => (b.start ?? Number.MAX_SAFE_INTEGER) - (a.start ?? Number.MAX_SAFE_INTEGER));
  }

  /** §2.3: el evento con `announceAt ≤ createdAt ≤ fin` (el más reciente si hubiera dos); fuera de toda ventana ⇒ `null`. */
  static eventFor(createdAt: Date, events: readonly EventLite[]): string | null {
    const t = createdAt.getTime();
    const hits = events.filter((e) => e.announceAt && e.end !== null && e.announceAt.getTime() <= t && t <= e.end);
    if (!hits.length) return null;
    hits.sort((a, b) => (b.announceAt as Date).getTime() - (a.announceAt as Date).getTime());
    return hits[0].id;
  }

  private static earliest(idx: Idx, d: Date): void {
    if (!idx.firstAt || d.getTime() < idx.firstAt.getTime()) idx.firstAt = d;
  }

  private async loadIndex(): Promise<{ index: Idx[]; events: EventLite[] }> {
    const [events, contacts, leads, signups, orders, tables, sponsorships, notes] = await Promise.all([
      this.loadEvents(),
      this.prisma.cardShowContact.findMany(),
      this.prisma.cardShowLead.findMany({ where: { confirmedAt: { not: null } }, select: { mailboxHmac: true, type: true, createdAt: true, utmContent: true } }),
      this.prisma.cardShowPlayerSignup.findMany({ where: { confirmedAt: { not: null } }, select: { mailboxHmac: true, createdAt: true, isMinor: true } }),
      this.prisma.cardShowTicketOrder.findMany({ where: { status: 'paid', contactId: { not: null } }, select: { contactId: true, eventId: true, createdAt: true, kind: true } }),
      this.prisma.cardShowTable.findMany({ where: { contactId: { not: null } }, select: { contactId: true, eventId: true, paidAt: true } }),
      this.prisma.cardShowSponsorship.findMany({ select: { contactId: true, eventId: true, paidAt: true } }),
      this.prisma.cardShowContactNote.findMany({ orderBy: { createdAt: 'asc' }, select: { contactId: true, eventId: true, followUpOn: true, createdAt: true } }),
    ]);
    const byId = new Map<string, Idx>();
    const byMbox = new Map<string, Idx>();
    for (const c of contacts) {
      const idx: Idx = { c, sources: new Set(), attendee: false, eventIds: new Set(), notes: new Map(), closed: new Set(), firstAt: null };
      byId.set(c.id, idx);
      for (const k of c.mailboxAliases) if (!byMbox.has(k)) byMbox.set(k, idx);
      if (c.mailboxHmac) byMbox.set(c.mailboxHmac, idx);
    }
    for (const l of leads) {
      const idx = byMbox.get(l.mailboxHmac);
      if (!idx) continue;
      const kind: SourceKind = l.type;
      idx.sources.add(kind);
      CardShowContactsService.earliest(idx, l.createdAt);
      if (l.type === 'visitor' && l.utmContent !== 'menor_con_tutor') idx.attendee = true;
      const ev = CardShowContactsService.eventFor(l.createdAt, events);
      if (ev) idx.eventIds.add(ev);
    }
    for (const s of signups) {
      const idx = byMbox.get(s.mailboxHmac);
      if (!idx) continue;
      idx.sources.add('signup');
      CardShowContactsService.earliest(idx, s.createdAt);
      if (!s.isMinor) idx.attendee = true;
      const ev = CardShowContactsService.eventFor(s.createdAt, events);
      if (ev) idx.eventIds.add(ev);
    }
    for (const o of orders) {
      const idx = byId.get(o.contactId as string);
      if (!idx) continue;
      idx.sources.add('order');
      CardShowContactsService.earliest(idx, o.createdAt);
      idx.attendee = true;
      // §CARDSHOW-BOLETOS §11: la compra de pases cuelga de una edición solo por técnica; por evento cuentan solo los boletos.
      if (o.kind === 'day') idx.eventIds.add(o.eventId);
    }
    for (const t of tables) {
      const idx = byId.get(t.contactId as string);
      if (!idx) continue;
      idx.eventIds.add(t.eventId);
      if (t.paidAt) idx.closed.add(t.eventId);
    }
    for (const s of sponsorships) {
      const idx = byId.get(s.contactId);
      if (!idx) continue;
      idx.eventIds.add(s.eventId);
      if (s.paidAt) idx.closed.add(s.eventId);
    }
    for (const n of notes) {
      const idx = byId.get(n.contactId);
      if (!idx) continue;
      idx.eventIds.add(n.eventId);
      idx.notes.set(n.eventId, [...(idx.notes.get(n.eventId) ?? []), n]);
    }
    return { index: [...byId.values()], events };
  }

  // ───────────────────────────── ficha ─────────────────────────────

  async detail(id: string, now: number = Date.now()) {
    const c = await this.prisma.cardShowContact.findUnique({ where: { id } });
    if (!c) throw BusinessException.notFound();
    const mboxes = [c.mailboxHmac, ...c.mailboxAliases].filter((k): k is string => !!k);
    const [events, leads, signups, orders, tables, sponsorships, notes] = await Promise.all([
      this.loadEvents(),
      mboxes.length ? this.prisma.cardShowLead.findMany({ where: { mailboxHmac: { in: mboxes }, confirmedAt: { not: null } }, orderBy: { createdAt: 'asc' } }) : Promise.resolve([] as Prisma.CardShowLeadGetPayload<object>[]),
      mboxes.length ? this.prisma.cardShowPlayerSignup.findMany({ where: { mailboxHmac: { in: mboxes }, confirmedAt: { not: null } }, orderBy: { createdAt: 'asc' } }) : Promise.resolve([] as Prisma.CardShowPlayerSignupGetPayload<object>[]),
      this.prisma.cardShowTicketOrder.findMany({
        where: { contactId: id },
        orderBy: { createdAt: 'asc' },
        include: {
          tickets: { include: { entries: { include: { tournament: true } }, arrivals: { include: { day: true } } } },
          passes: { include: { season: true, entries: true }, orderBy: [{ nameNorm: 'asc' }, { id: 'asc' }] },
        },
      }),
      this.prisma.cardShowTable.findMany({ where: { contactId: id }, orderBy: { number: 'asc' } }),
      this.prisma.cardShowSponsorship.findMany({ where: { contactId: id } }),
      this.prisma.cardShowContactNote.findMany({ where: { contactId: id }, orderBy: { createdAt: 'asc' } }),
    ]);
    const authors = new Map(
      (await this.prisma.user.findMany({ where: { id: { in: [...new Set(notes.map((n) => n.authorUserId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]),
    );
    const sources = new Set<SourceKind>();
    leads.forEach((l) => sources.add(l.type));
    if (signups.length) sources.add('signup');
    if (orders.length) sources.add('order');
    const attendee = leads.some((l) => l.type === 'visitor' && l.utmContent !== 'menor_con_tutor') || signups.some((s) => !s.isMinor) || orders.length > 0;
    const idx: Idx = { c, sources, attendee, eventIds: new Set(), notes: new Map(), closed: new Set(), firstAt: null };

    type Block = {
      event: { id: string; shortName: string; name: string };
      purchases: unknown[];
      legacy: unknown[];
      tables: unknown[];
      sponsorships: unknown[];
      followUp: FollowUp;
      notes: unknown[];
    };
    const blocks = new Map<string, Block>();
    const block = (eventId: string): Block => {
      let b = blocks.get(eventId);
      if (!b) {
        const e = events.find((x) => x.id === eventId) as EventLite;
        b = { event: { id: e.id, shortName: e.shortName, name: e.name }, purchases: [], legacy: [], tables: [], sponsorships: [], followUp: { state: 'none', status: 'none', closedBy: null, due: false, lastNoteAt: null, followUpOn: null }, notes: [] };
        blocks.set(eventId, b);
      }
      return b;
    };
    const interestedInNext: unknown[] = [];
    for (const l of leads) {
      const rec = { kind: 'lead', type: l.type, interest: l.gameInterest, raffle: l.raffleOptIn, isMinor: l.utmContent === 'menor_con_tutor', createdAt: l.createdAt.toISOString(), arrival: 'sin dato' };
      const ev = CardShowContactsService.eventFor(l.createdAt, events);
      (ev ? block(ev).legacy : interestedInNext).push(rec);
    }
    for (const s of signups) {
      const rec = s.isMinor
        ? { kind: 'signup', name: '(menor)', isMinor: true, createdAt: s.createdAt.toISOString(), arrival: 'sin dato' }
        : { kind: 'signup', isMinor: false, preRegistration: { game: s.game, day: s.day }, createdAt: s.createdAt.toISOString(), arrival: 'sin dato' };
      const ev = CardShowContactsService.eventFor(s.createdAt, events);
      (ev ? block(ev).legacy : interestedInNext).push(rec);
    }
    // Sin `paidAt` nunca fue una compra (apartado, vencido o pago no honrado): no se lista en ninguna de las dos listas.
    const bought = orders.filter((o) => o.paidAt !== null);
    for (const o of bought.filter((x) => x.kind === 'day')) {
      idx.eventIds.add(o.eventId);
      block(o.eventId).purchases.push({
        number: o.number,
        date: (o.paidAt ?? o.createdAt).toISOString(),
        channel: o.channel,
        paymentMethod: o.paymentMethod,
        status: o.status,
        totalCents: o.totalCents,
        attendees: o.tickets.map((t) => ({
          name: t.isMinor ? '(menor)' : `${t.firstName} ${t.lastName}`,
          isMinor: t.isMinor,
          tournaments: t.entries.map((e) => e.tournament.name),
          arrivals: t.arrivals.map((a) => ({ date: dayToIso(a.day.date), arrivedAt: a.arrivedAt.toISOString() })),
        })),
      });
    }
    for (const t of tables) {
      idx.eventIds.add(t.eventId);
      block(t.eventId).tables.push({ number: t.number, priceCents: t.priceCents, paid: t.paidAt !== null, paidAt: t.paidAt?.toISOString() ?? null, paymentMethod: t.paymentMethod });
      if (t.paidAt) idx.closed.add(t.eventId);
    }
    for (const s of sponsorships) {
      idx.eventIds.add(s.eventId);
      block(s.eventId).sponsorships.push({ id: s.id, label: s.label, amountCents: s.amountCents, paid: s.paidAt !== null, paidAt: s.paidAt?.toISOString() ?? null, paymentMethod: s.paymentMethod });
      if (s.paidAt) idx.closed.add(s.eventId);
    }
    for (const n of notes) {
      idx.notes.set(n.eventId, [...(idx.notes.get(n.eventId) ?? []), n]);
      block(n.eventId).notes.push({ id: n.id, text: n.text, followUpOn: n.followUpOn ? dayToIso(n.followUpOn) : null, author: authors.get(n.authorUserId) ?? 'Equipo', createdAt: n.createdAt.toISOString() });
    }
    for (const [eventId, b] of blocks) {
      const tz = events.find((e) => e.id === eventId)?.timezone ?? 'America/Mexico_City';
      b.followUp = computeFollowUp(idx.notes.get(eventId) ?? [], idx.closed.has(eventId), todayInTz(now, tz));
    }
    const ordered = events.filter((e) => blocks.has(e.id)).map((e) => blocks.get(e.id) as Block);
    const notices = this.noticesOf(c);
    return {
      id: c.id,
      firstName: c.firstName,
      lastName: c.lastName,
      brand: c.brand,
      email: c.email,
      phone: c.phone,
      isMerchant: c.isMerchant,
      isSponsor: c.isSponsor,
      kind: c.kind ?? null,
      vendorGame: c.vendorGame ?? null,
      types: this.typesOf(idx),
      notices,
      noticesUnsubscribedAt: c.noticesUnsubscribedAt?.toISOString() ?? null,
      noticesUnsubscribedBy: c.noticesUnsubscribedBy,
      notAsked: this.notAskedOf(idx),
      createdAt: c.createdAt.toISOString(),
      events: ordered,
      passes: bought
        .filter((o) => o.kind === 'pass')
        .map((o) => ({
          number: o.number,
          status: o.status,
          date: (o.paidAt ?? o.createdAt).toISOString(),
          totalCents: o.totalCents,
          paymentMethod: o.paymentMethod,
          holders: o.passes.map((x) => ({ name: x.isMinor ? '(menor)' : `${x.firstName} ${x.lastName}`, used: x.entries.length, entries: x.season.entries })),
        })),
      interestedInNext,
    };
  }

  // ───────────────────────────── alta / edición ─────────────────────────────

  async create(dto: CreateContactDto, actorUserId: string, now: number = Date.now()): Promise<{ created: boolean; contact: Awaited<ReturnType<CardShowContactsService['detail']>> }> {
    const data = this.cleanFields(dto, true);
    const existing = data.mailboxHmac ? await this.prisma.cardShowContact.findFirst({ where: { OR: [{ mailboxHmac: data.mailboxHmac as string }, { mailboxAliases: { has: data.mailboxHmac as string } }] } }) : null;
    if (existing) {
      const upd: Prisma.CardShowContactUpdateInput = {};
      for (const k of ['firstName', 'lastName', 'brand', 'phone'] as const) if (data[k] !== undefined && data[k] !== null) upd[k] = data[k] as string;
      if (data.isMerchant) upd.isMerchant = true;
      if (data.isSponsor) upd.isSponsor = true;
      if (data.firstName || data.lastName !== undefined) upd.nameNorm = nameNormOf((data.firstName as string | undefined) ?? existing.firstName, (data.lastName as string | null | undefined) ?? existing.lastName);
      await this.prisma.cardShowContact.update({ where: { id: existing.id }, data: upd });
      await this.audit.log({ actorUserId, action: 'card_show.contact_updated', entityType: 'CardShowContact', entityId: existing.id, after: { via: 'create_existing' } });
      return { created: false, contact: await this.detail(existing.id, now) };
    }
    if (!data.isMerchant && !data.isSponsor) throw bad('isMerchant', 'a manual contact is a merchant or a sponsor');
    try {
      const c = await this.prisma.cardShowContact.create({
        data: {
          firstName: data.firstName as string,
          lastName: (data.lastName as string | null | undefined) ?? null,
          nameNorm: nameNormOf(data.firstName as string, (data.lastName as string | null | undefined) ?? null),
          brand: (data.brand as string | null | undefined) ?? null,
          email: (data.email as string | undefined) ?? null,
          mailboxHmac: (data.mailboxHmac as string | undefined) ?? null,
          phone: (data.phone as string | null | undefined) ?? null,
          isMerchant: !!data.isMerchant,
          isSponsor: !!data.isSponsor,
        },
      });
      await this.audit.log({ actorUserId, action: 'card_show.contact_created', entityType: 'CardShowContact', entityId: c.id });
      return { created: true, contact: await this.detail(c.id, now) };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw BusinessException.conflict('CONFLICT', 'contact already exists');
      throw e;
    }
  }

  async patch(id: string, dto: PatchContactDto, actorUserId: string, now: number = Date.now()) {
    const cur = await this.prisma.cardShowContact.findUnique({ where: { id } });
    if (!cur) throw BusinessException.notFound();
    if (Object.keys(dto).length === 0) throw bad('body', 'empty patch');
    if (dto.firstName === null) throw bad('firstName');
    if (dto.email === null) throw bad('email', 'email cannot be removed');
    const data = this.cleanFields(dto, false);
    const upd: Prisma.CardShowContactUpdateInput = {};
    for (const k of ['firstName', 'lastName', 'brand', 'phone', 'email', 'mailboxHmac', 'isMerchant', 'isSponsor'] as const) if (data[k] !== undefined) (upd as Record<string, unknown>)[k] = data[k];
    // El panel gana sobre la sincronía (CSE-S3): lo que se borra aquí queda marcado y la fuente no lo repone; si se vuelve a llenar, se desmarca.
    const cleared = new Set(cur.panelClearedFields);
    for (const k of ['lastName', 'brand', 'phone'] as const) if (data[k] !== undefined) (data[k] === null ? cleared.add(k) : cleared.delete(k));
    for (const k of ['isMerchant', 'isSponsor'] as const) if (data[k] !== undefined) (data[k] === false ? cleared.add(k) : cleared.delete(k));
    if ([...cleared].sort().join() !== [...cur.panelClearedFields].sort().join()) upd.panelClearedFields = [...cleared].sort();
    // Identidad estable (QA gate E1): al cambiar el correo, el buzón anterior queda como alias del contacto; la sincronía lo sigue
    // reconociendo y no recrea un duplicado (ni deshace una baja).
    if (data.mailboxHmac && cur.mailboxHmac && data.mailboxHmac !== cur.mailboxHmac) {
      const taken = await this.prisma.cardShowContact.findFirst({ where: { id: { not: id }, mailboxAliases: { has: data.mailboxHmac as string } }, select: { id: true } });
      if (taken) throw BusinessException.conflict('CONFLICT', 'email already belongs to another contact');
      upd.mailboxAliases = [...new Set([...cur.mailboxAliases.filter((k) => k !== data.mailboxHmac), cur.mailboxHmac])];
    } else if (data.mailboxHmac && cur.mailboxHmac === null) {
      const taken = await this.prisma.cardShowContact.findFirst({ where: { id: { not: id }, mailboxAliases: { has: data.mailboxHmac as string } }, select: { id: true } });
      if (taken) throw BusinessException.conflict('CONFLICT', 'email already belongs to another contact');
    }
    if (data.firstName !== undefined || data.lastName !== undefined) {
      upd.nameNorm = nameNormOf((data.firstName as string | undefined) ?? cur.firstName, data.lastName !== undefined ? (data.lastName as string | null) : cur.lastName);
    }
    try {
      await this.prisma.cardShowContact.update({ where: { id }, data: upd });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw BusinessException.conflict('CONFLICT', 'email already belongs to another contact');
      throw e;
    }
    await this.audit.log({ actorUserId, action: 'card_show.contact_updated', entityType: 'CardShowContact', entityId: id, after: { keys: Object.keys(dto) } });
    return this.detail(id, now);
  }

  /** Valida y normaliza; `null` en lastName/brand/phone los borra. En la alta (`creating`) `firstName` es obligatorio. */
  private cleanFields(dto: CreateContactDto | PatchContactDto, creating: boolean): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    const first = dto.firstName;
    if (creating && (first === undefined || first === null || String(first).trim() === '')) throw bad('firstName', 'required');
    if (first !== undefined && first !== null) {
      if (String(first).trim() === '') throw bad('firstName');
      out.firstName = String(first).trim();
    }
    for (const k of ['lastName', 'brand'] as const) {
      const v = dto[k];
      if (v === undefined) continue;
      out[k] = v === null || v.trim() === '' ? null : v.trim();
    }
    if (dto.phone !== undefined) {
      if (dto.phone === null || dto.phone.trim() === '') out.phone = null;
      else {
        const p = normalizeMxPhone(dto.phone);
        if (!p) throw bad('phone');
        out.phone = p;
      }
    }
    if (dto.email !== undefined && dto.email !== null) {
      const email = normalizeEmail(dto.email);
      out.email = email;
      out.mailboxHmac = this.cardShow.mailboxHmac(email);
    }
    if (dto.isMerchant !== undefined) out.isMerchant = dto.isMerchant;
    if (dto.isSponsor !== undefined) out.isSponsor = dto.isSponsor;
    return out;
  }

  // ───────────────────────────── notas y baja ─────────────────────────────

  async addNote(contactId: string, dto: CreateNoteDto, actorUserId: string) {
    const text = (dto.text ?? '').trim();
    if (text.length < 1 || text.length > NOTE_MAX) throw bad('text', `text must be 1..${NOTE_MAX} characters`);
    if (dto.followUpOn !== undefined && dto.followUpOn !== null && !isRealIsoDay(dto.followUpOn)) throw bad('followUpOn');
    const [contact, event] = await Promise.all([
      this.prisma.cardShowContact.findUnique({ where: { id: contactId }, select: { id: true } }),
      ID_RE.test(dto.eventId) ? this.prisma.cardShowEvent.findUnique({ where: { id: dto.eventId }, select: { id: true } }) : Promise.resolve(null),
    ]);
    if (!contact) throw BusinessException.notFound();
    if (!event) throw bad('eventId', 'unknown event');
    // Solo se agregan: no hay edición ni borrado. `author` = la sesión (nunca del cuerpo).
    const n = await this.prisma.cardShowContactNote.create({
      data: { contactId, eventId: dto.eventId, text, followUpOn: dto.followUpOn ? new Date(`${dto.followUpOn}T00:00:00Z`) : null, authorUserId: actorUserId },
    });
    await this.audit.log({ actorUserId, action: 'card_show.contact_note_added', entityType: 'CardShowContact', entityId: contactId, after: { noteId: n.id, eventId: dto.eventId, hasFollowUp: !!dto.followUpOn } });
    const author = await this.prisma.user.findUnique({ where: { id: actorUserId }, select: { name: true } });
    return { id: n.id, eventId: n.eventId, text: n.text, followUpOn: n.followUpOn ? dayToIso(n.followUpOn) : null, author: author?.name ?? 'Equipo', createdAt: n.createdAt.toISOString() };
  }

  /** Baja de avisos desde el panel: idempotente y SIN vuelta atrás desde el panel. */
  async unsubscribe(contactId: string, actorUserId: string, now: number = Date.now()) {
    const r = await this.prisma.cardShowContact.updateMany({ where: { id: contactId, noticesUnsubscribedAt: null }, data: { noticesUnsubscribedAt: new Date(now), noticesUnsubscribedBy: 'panel' } });
    if (r.count === 0) {
      const exists = await this.prisma.cardShowContact.findUnique({ where: { id: contactId }, select: { id: true } });
      if (!exists) throw BusinessException.notFound();
    } else {
      await this.audit.log({ actorUserId, action: 'card_show.contact_unsubscribed', entityType: 'CardShowContact', entityId: contactId, after: { by: 'panel' } });
    }
    const c = await this.prisma.cardShowContact.findUnique({ where: { id: contactId }, select: { noticesUnsubscribedAt: true, noticesUnsubscribedBy: true } });
    return { unsubscribed: true, noticesUnsubscribedAt: c?.noticesUnsubscribedAt?.toISOString() ?? null, by: c?.noticesUnsubscribedBy ?? null };
  }

  // ───────────────────────────── exportación ─────────────────────────────

  /** CSV con finalidad: `purpose` obligatorio (`other` exige nota), 10 descargas/h por usuario, 1 auditoría sin datos personales. */
  async exportCsv(raw: ContactFilters & { purpose?: string; purposeNote?: string }, actorUserId: string, now: number = Date.now()): Promise<string> {
    // `purpose` es un SELECTOR (§0-Q punto 6-bis): ausente, vacío o en blanco ⇒ 400 {field, allowed}; no hay «sin finalidad».
    const purpose = assertEnumFilter('purpose', raw.purpose === undefined || raw.purpose.trim() === '' ? '' : raw.purpose, EXPORT_PURPOSES as readonly ExportPurpose[]);
    const note = raw.purposeNote?.trim() ?? '';
    if (purpose === 'other' && note === '') throw bad('purposeNote', 'purposeNote is required when purpose=other');
    if (note.length > 300 || note.includes('\u0000')) throw bad('purposeNote');
    const f = this.parseFilters(raw);
    const d = await this.throttle.hitContactsExport(actorUserId);
    if (!d.allowed) throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'rate limited', { retryAfterSeconds: d.retryAfterSeconds });
    let rows = await this.filtered(f, now);
    // `notices` excluye SOLO bajas, supresiones y sin correo (los menores no son contactos).
    // CSE-S1: además, solo quien tiene un origen de consentimiento con `privacyVersion` ∈ `CS_NOTICE_PRIVACY_VERSIONS` (vacía ⇒ 0 filas).
    if (purpose === 'notices') {
      const versions = noticePrivacyVersions({ get: (k) => process.env[k] });
      rows = rows.filter((r) => r.item.notices === 'yes' && hasNoticeConsent(r.idx.c.consentOrigins, versions));
    }
    const columns: Record<ExportPurpose, string[]> = {
      notices: ['firstName', 'email'],
      vendor_followup: ['firstName', 'lastName', 'brand', 'email', 'phone', 'types', 'kind', 'followUp', 'fecha_registro'],
      event_logistics: ['firstName', 'lastName', 'brand', 'phone', 'email', 'types', 'kind', 'events', 'fecha_registro'],
      other: ['firstName', 'lastName', 'brand', 'email', 'phone', 'types', 'kind', 'events', 'notices', 'followUp', 'fecha_registro'],
    };
    const cols = columns[purpose];
    const cell = (r: (typeof rows)[number], k: string): unknown => {
      const c = r.idx.c;
      switch (k) {
        case 'firstName': return c.firstName;
        case 'lastName': return c.lastName ?? '';
        case 'brand': return c.brand ?? '';
        case 'email': return c.email && r.item.notices === 'unsubscribed' ? maskEmail(c.email) : (c.email ?? '');
        case 'phone': return c.phone ?? '';
        case 'types': return r.item.types.join(' | ');
        case 'events': return r.item.events.map((e) => e.shortName).join(' | ');
        case 'notices': return r.item.notices;
        case 'kind': return KIND_LABEL_ES[c.kind ?? 'none'];
        case 'followUp': return (r.item as { followUp?: FollowUp }).followUp?.state ?? '';
        case 'fecha_registro': return CSV_DAY.format(new Date(r.item.firstRegisteredAt));
        default: return '';
      }
    };
    const csv = csvDocument(cols, rows.map((r) => cols.map((k) => cell(r, k))));
    await this.audit.log({
      actorUserId,
      action: 'card_show.contacts_export',
      entityType: 'CardShowContact',
      // Sin datos personales: solo la finalidad, los filtros (dominios cerrados e ids; ⛔ ni `q` ni nombres) y el número de filas.
      after: {
        purpose,
        // Texto libre ⛔ al audit: solo su longitud (la nota puede traer datos personales).
        ...(purpose === 'other' ? { purposeNoteLength: note.length } : {}),
        filters: { type: f.type ?? null, eventId: f.eventId ?? null, inAll: f.inAll, notices: f.notices ?? null, kind: f.kind ?? null, followUp: f.followUp ?? null, sort: f.sort, hasQuery: !!f.q },
        rows: rows.length,
      },
    });
    return csv;
  }
}
