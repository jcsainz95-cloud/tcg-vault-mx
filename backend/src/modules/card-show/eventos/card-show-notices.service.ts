import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../prisma/prisma.service';
import { PiiCryptoService } from '../../../common/crypto/pii-crypto.service';
import { BusinessException } from '../../../common/business.exception';
import { AuditService } from '../../audit/audit.service';
import { CardShowTokensService } from '../card-show-tokens.service';
import { CardShowMailService } from '../card-show-mail.service';
import { ENV, MOSTRADOR_VISITOR_UTM } from '../card-show.constants';
import { currentPrivacyVersion } from '../privacy-version';
import { canonicalizeMailbox, normalizeEmail } from '../mailbox.util';
import { isCurrentEvent } from './event-stage.util';
import { dayToIso } from './event-time.util';
import { CardShowNoticeTokenService } from './card-show-notice-token.service';
import { CardShowSignupService, parseTypedNotify } from './card-show-signup.service';
import { hasNoticeConsent, noticeBaseWhere, noticePrivacyVersions } from './notice-consent.util';

/** Candado de aviso (advisory) para reservar un lote: dos instancias no toman las mismas filas. */
const NOTICE_LOCK_KEY = 748_201_338;
export const NOTICE_BATCH = 100; // correos por corrida (cada 5 min)
export const NOTICE_LEASE_MS = 10 * 60_000; // una fila reservada no se reintenta hasta que venza el arrendamiento
export const NOTICE_MAX_ATTEMPTS = 8; // tras 8 fallos del transporte ⇒ `skipped`
export const NOTICE_BACKOFF_BASE_MS = 5 * 60_000; // 5 min, 10, 20… tope 6 h
export const NOTICE_BACKOFF_MAX_MS = 6 * 3_600_000;
const CHUNK = 1000;
const DEFAULT_API_PUBLIC_URL = 'https://tcg-vault-mx-production.up.railway.app';

export interface NoticeRunStats {
  skipped?: 'no_versions' | 'no_events';
  events: number;
  enqueued: number;
  sent: number;
  dropped: number;
  retried: number;
}

/**
 * card-show-notices.service.ts — §CARDSHOW-EVENTOS entrega 2 (§2.4, §3.4, CRITERIOS §H). Tres cosas:
 *  1. «Avísame del próximo» (`notify`): captura SIN enviar ningún correo (no sirve para bombardear buzones ajenos).
 *  2. Baja de un clic con token firmado (HKDF, etiqueta propia): alterado ⇒ sin efecto; la sincronía nunca la deshace.
 *  3. Trabajo `card-show-announce-notice` (cada 5 min): UN correo por contacto de la base y evento vigente (`CardShowNoticeSend` único ⇒
 *     nunca dos), en lotes, con reintento exponencial. CSE-S1: la base filtra por `consentOrigins[].privacyVersion` ∈ `CS_NOTICE_PRIVACY_VERSIONS`
 *     (default vacío ⇒ 0 correos). El evento LEGADO queda fuera en código Y por el trigger de BD `CS_EVENT_LEGACY`.
 * Logs y auditoría sin correo, celular ni nombre (solo ids y conteos).
 */
@Injectable()
export class CardShowNoticesService {
  private readonly logger = new Logger(CardShowNoticesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly pii: PiiCryptoService,
    private readonly tokens: CardShowTokensService,
    private readonly noticeTokens: CardShowNoticeTokenService,
    private readonly mail: CardShowMailService,
    private readonly audit: AuditService,
    private readonly signup: CardShowSignupService,
  ) {}

  versions(): string[] {
    return noticePrivacyVersions(this.config as { get(key: string): string | undefined });
  }

  private publicBase(): string {
    const raw = (this.config.get<string>(ENV.PUBLIC_BASE_URL) ?? this.config.get<string>('APP_BASE_URL') ?? 'https://tcghunt.mx').trim();
    return raw.split(',')[0].replace(/\/+$/, '');
  }

  /**
   * B-5: origen PÚBLICO de la API (el del enlace `List-Unsubscribe` de los correos), sin `/api/v1`. Variable `API_PUBLIC_URL`
   * (p. ej. `https://tcg-vault-mx-production.up.railway.app`); si trae `/api/v1` al final se recorta. ⛔ No es el origen del front.
   */
  private apiBase(): string {
    const raw = (this.config.get<string>('API_PUBLIC_URL') ?? DEFAULT_API_PUBLIC_URL).trim() || DEFAULT_API_PUBLIC_URL;
    return raw.split(',')[0].trim().replace(/\/+$/, '').replace(/\/api\/v1$/, '');
  }

  private mailboxHmac(email: string): string {
    return this.pii.blindIndex(`card-show-mbox:v1:${canonicalizeMailbox(email)}`);
  }

  // ───────────────────────────── 1. «Avísame del próximo» ─────────────────────────────

  /**
   * Siempre resuelve (el controlador responde `202`): no revela si el correo ya existía. NO envía correo. Crea un `CardShowLead`
   * `visitor` con `source=notify_next`, ya `confirmedAt` (no hay doble opt-in, §0; la baja va en cada correo).
   */
  async notify(dto: { email: string; formToken: string; website?: string; kind?: string; firstName?: string; lastName?: string; phone?: string; brand?: string; vendorGame?: string }, now: number = Date.now()): Promise<void> {
    if (dto.website && dto.website.trim() !== '') return; // honeypot ⇒ silencioso
    const typed = parseTypedNotify(dto as Record<string, unknown>); // CSR-4: 400 {field} si falta/sobra un campo de su tipo
    const ft = this.tokens.verifyFormToken(dto.formToken, 'leads', now);
    if (ft.status === 'invalid') throw BusinessException.badRequest('VALIDATION_ERROR', 'invalid form token', { field: 'formToken' });
    if (ft.status === 'expired') throw BusinessException.badRequest('FORM_EXPIRED', 'form token expired');
    if (ft.status === 'too_fast') return;
    const email = normalizeEmail(dto.email);
    if (email.includes('\u0000')) throw BusinessException.badRequest('VALIDATION_ERROR', 'invalid email', { field: 'email' });
    const mailboxHmac = this.mailboxHmac(email);
    // Quien ya se dio de baja (contacto o lead del mismo buzón) o fue suprimido: 0 filas nuevas, respuesta idéntica; la baja NUNCA se reactiva.
    const [unsubContact, blockedLead, existing, contact] = await Promise.all([
      this.prisma.cardShowContact.findFirst({ where: { noticesUnsubscribedAt: { not: null }, OR: [{ mailboxHmac }, { mailboxAliases: { has: mailboxHmac } }] }, select: { id: true } }),
      this.prisma.cardShowLead.findFirst({ where: { mailboxHmac, OR: [{ unsubscribedAt: { not: null } }, { suppressedUntil: { gt: new Date(now) } }] }, select: { id: true } }),
      this.prisma.cardShowLead.findUnique({ where: { email_type: { email, type: 'visitor' } }, select: { id: true, privacyVersion: true, source: true, utmSource: true, unsubscribedAt: true } }),
      this.prisma.cardShowContact.findFirst({ where: { OR: [{ mailboxHmac }, { mailboxAliases: { has: mailboxHmac } }] }, select: { id: true, consentOrigins: true } }),
    ]);
    const blocked = !!(unsubContact || blockedLead || existing?.unsubscribedAt);
    // I-2: la baja solo corta al `attendee`; vendor/sponsor se guarda y avisa al dueño (sin confirmación ni avisos; la baja se conserva).
    if (blocked && (dto.kind === undefined || dto.kind === 'attendee')) return;
    const version = currentPrivacyVersion(this.config as { get(key: string): string | undefined });
    const consentAt = new Date(now);
    // CSR-5/6: contacto con tipo (alta o ascenso; el tipo solo sube). Graba el origen `notify_next` con su `kind` (B-6: sin duplicar
    // fila ni origen si ya existe con la misma versión y tipo). Un attendee conserva además el lead `visitor` de siempre.
    const origin = { source: 'notify_next' as const, kind: typed.kind, consentAt: consentAt.toISOString(), privacyVersion: version };
    const up = await this.signup.upsertContact({ email, mailboxHmac, typed, origin, existing: contact ? { id: contact.id } : null });
    if (typed.kind !== 'attendee' && up.raised && up.contactId) await this.signup.enqueueMails(up.contactId, typed.kind, now, { confirm: !blocked });
    if (typed.kind !== 'attendee') return; // vendor/sponsor no generan lead visitante
    if (existing) {
      // Un lead de otra versión (o capturado por el personal) pasa a ser consentimiento propio con el aviso vigente; la sincronía lo respeta.
      const staff = existing.utmSource === MOSTRADOR_VISITOR_UTM.source && existing.source !== 'notify_next';
      if (existing.privacyVersion !== version || staff) {
        await this.prisma.cardShowLead.update({ where: { id: existing.id }, data: { consentAt, privacyVersion: version, ...(staff ? { source: 'notify_next' as const } : {}) } });
      }
      return;
    }
    try {
      await this.prisma.cardShowLead.create({
        data: {
          type: 'visitor',
          name: 'Visitante',
          email,
          mailboxHmac,
          raffleOptIn: false,
          consentAt,
          privacyVersion: version,
          confirmedAt: new Date(now),
          source: 'notify_next',
          status: 'new',
        },
      });
    } catch (e) {
      if ((e as { code?: string }).code !== 'P2002') throw e; // carrera con la misma captura: ya existe
    }
  }

  // ───────────────────────────── 2. baja de un clic ─────────────────────────────

  /** Siempre resuelve (el controlador responde `200`): token alterado o desconocido ⇒ sin efecto. Idempotente; nunca se revierte. */
  /** `GET` de baja: valida el token y NO escribe (un escáner de enlaces nunca da de baja). */
  validateUnsubscribeToken(token: unknown): boolean {
    return !!this.noticeTokens.verify(token);
  }

  async unsubscribe(token: unknown, now: number = Date.now()): Promise<void> {
    const contactId = this.noticeTokens.verify(token);
    if (!contactId) return;
    const r = await this.prisma.cardShowContact.updateMany({ where: { id: contactId, noticesUnsubscribedAt: null }, data: { noticesUnsubscribedAt: new Date(now), noticesUnsubscribedBy: 'self' } });
    if (r.count > 0) await this.audit.log({ action: 'card_show.contact_unsubscribed', entityType: 'CardShowContact', entityId: contactId, after: { by: 'self' } }).catch(() => undefined);
  }

  /** Rebote duro de Resend ⇒ el buzón queda con baja (se trata como supresión). Sin correo en logs ni auditoría. */
  async suppressBouncedMailbox(email: string, now: number = Date.now()): Promise<number> {
    const normalized = normalizeEmail(email);
    if (!normalized.includes('@')) return 0;
    const mailboxHmac = this.mailboxHmac(normalized);
    const r = await this.prisma.cardShowContact.updateMany({
      where: { noticesUnsubscribedAt: null, OR: [{ mailboxHmac }, { mailboxAliases: { has: mailboxHmac } }] },
      data: { noticesUnsubscribedAt: new Date(now), noticesUnsubscribedBy: 'self' },
    });
    if (r.count > 0) await this.audit.log({ action: 'card_show.contact_suppressed_bounce', entityType: 'CardShowContact', entityId: 'bounce', after: { contacts: r.count } }).catch(() => undefined);
    return r.count;
  }

  /** Enlace visible del cuerpo del correo: página del front con botón «Darme de baja» (que hace el POST). */
  unsubscribeUrl(contactId: string): string {
    return `${this.publicBase()}/card-show/avisos/baja?t=${encodeURIComponent(this.noticeTokens.issue(contactId))}`;
  }

  /** URL de `List-Unsubscribe` (RFC 8058): el POST de la API da la baja; el GET no escribe. */
  listUnsubscribeUrl(contactId: string): string {
    return `${this.apiBase()}/api/v1/card-show/notices/unsubscribe?t=${encodeURIComponent(this.noticeTokens.issue(contactId))}`;
  }

  // ───────────────────────────── 3. trabajo `card-show-announce-notice` ─────────────────────────────

  async run(now: number = Date.now()): Promise<NoticeRunStats> {
    const stats: NoticeRunStats = { events: 0, enqueued: 0, sent: 0, dropped: 0, retried: 0 };
    // CSR-9: los correos de vendedor/patrocinador (aviso interno + confirmación) se reintentan aquí, aunque no haya evento vigente.
    await this.signup.processQueue(now).catch((e) => this.logger.error(`card-show-signup-mail: ${e instanceof Error ? e.message : String(e)}`));
    const versions = this.versions();
    if (versions.length === 0) return { ...stats, skipped: 'no_versions' }; // default vacío ⇒ 0 correos (CSE-S1)
    const candidates = await this.prisma.cardShowEvent.findMany({ where: { isLegacy: false, cancelledAt: null, announceAt: { not: null, lte: new Date(now) } }, include: { days: { orderBy: { date: 'asc' } } } });
    const events = candidates.filter((e) => isCurrentEvent(e, e.days, now));
    stats.events = events.length;
    if (events.length === 0) return { ...stats, skipped: 'no_events' };
    for (const ev of events) stats.enqueued += await this.enqueue(ev.id, versions);
    const byId = new Map(events.map((e) => [e.id, e]));

    // Reserva del lote (arrendamiento): dos instancias o un reinicio a media cola nunca toman la misma fila dos veces a la vez.
    const due = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${NOTICE_LOCK_KEY})`;
        const rows = await tx.cardShowNoticeSend.findMany({
          where: { kind: 'announce', status: 'queued', eventId: { in: events.map((e) => e.id) }, OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: new Date(now) } }] },
          orderBy: { id: 'asc' },
          take: NOTICE_BATCH,
          include: { contact: true },
        });
        if (rows.length) await tx.cardShowNoticeSend.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { nextAttemptAt: new Date(now + NOTICE_LEASE_MS) } });
        return rows;
      },
      { timeout: 30_000, maxWait: 10_000 },
    );

    // CSE2-S2: una baja o supresión del LEAD del mismo buzón (contacto o alias) llega al contacto solo con la sincronía horaria: se revisa aquí.
    const boxes = [...new Set(due.flatMap((r) => [r.contact.mailboxHmac, ...r.contact.mailboxAliases]).filter((k): k is string => !!k))];
    const blockedBoxes = new Set<string>();
    for (let i = 0; i < boxes.length; i += CHUNK) {
      const blocked = await this.prisma.cardShowLead.findMany({
        where: { mailboxHmac: { in: boxes.slice(i, i + CHUNK) }, OR: [{ unsubscribedAt: { not: null } }, { suppressedUntil: { gt: new Date(now) } }] },
        select: { mailboxHmac: true },
      });
      for (const l of blocked) blockedBoxes.add(l.mailboxHmac);
    }

    for (const row of due) {
      const ev = byId.get(row.eventId);
      const c = row.contact;
      const leadBlocked = [c.mailboxHmac, ...c.mailboxAliases].some((k) => !!k && blockedBoxes.has(k));
      const eligible = !!ev && !!c.email && !c.noticesUnsubscribedAt && !leadBlocked && hasNoticeConsent(c.consentOrigins, versions);
      if (!eligible || !ev || !c.email) {
        // Baja, supresión, sin correo o versión de privacidad fuera de la lista ⇒ fuera solos (sin lista de pendientes).
        await this.prisma.cardShowNoticeSend.updateMany({ where: { id: row.id, status: 'queued' }, data: { status: 'skipped' } });
        stats.dropped++;
        continue;
      }
      const salesOpen =
        (this.config.get<string>('CS_SALES_ENABLED') ?? '').trim().toLowerCase() === 'true' && !!ev.salesOpenAt && !!ev.salesCloseAt && ev.salesOpenAt.getTime() <= now && now < ev.salesCloseAt.getTime();
      const fmt = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
      const ok = await this.mail.sendAnnounceNotice({
        to: c.email,
        eventName: ev.name,
        dates: ev.days.map((d) => fmt.format(new Date(`${dayToIso(d.date)}T00:00:00Z`))),
        venue: [ev.venueName, ev.venueArea].filter(Boolean).join(', '),
        salesOpen,
        eventUrl: `${this.publicBase()}/card-show`,
        unsubscribeUrl: this.unsubscribeUrl(c.id),
        listUnsubscribeUrl: this.listUnsubscribeUrl(c.id),
        idempotencyKey: `card-show-announce:${ev.id}:${c.id}`,
      });
      if (ok) {
        await this.prisma.cardShowNoticeSend.updateMany({ where: { id: row.id, status: 'queued' }, data: { status: 'sent', sentAt: new Date(now), nextAttemptAt: null } });
        stats.sent++;
      } else {
        const attempts = row.attempts + 1;
        const wait = Math.min(NOTICE_BACKOFF_BASE_MS * 2 ** (attempts - 1), NOTICE_BACKOFF_MAX_MS);
        await this.prisma.cardShowNoticeSend.updateMany({
          where: { id: row.id, status: 'queued' },
          data: attempts >= NOTICE_MAX_ATTEMPTS ? { status: 'skipped', attempts } : { attempts, nextAttemptAt: new Date(now + wait) },
        });
        stats.retried++;
      }
    }
    this.logger.log(`card-show-announce-notice: eventos=${stats.events} encolados=${stats.enqueued} enviados=${stats.sent} fuera=${stats.dropped} reintento=${stats.retried}`);
    return stats;
  }

  /** Encola UN envío por contacto elegible que aún no tenga fila de este evento (único ⇒ nunca dos). El trigger de BD rechaza el legado. */
  private async enqueue(eventId: string, versions: readonly string[]): Promise<number> {
    let total = 0;
    for (;;) {
      const contacts = await this.prisma.cardShowContact.findMany({
        where: { AND: [noticeBaseWhere(versions), { noticeSends: { none: { eventId, kind: 'announce' } } }] },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: CHUNK,
      });
      if (contacts.length === 0) return total;
      const r = await this.prisma.cardShowNoticeSend.createMany({ data: contacts.map((c) => ({ eventId, contactId: c.id, kind: 'announce' as const })), skipDuplicates: true });
      total += r.count;
      if (r.count === 0) return total; // nada nuevo (carrera con otra instancia): no se cicla
    }
  }
}
