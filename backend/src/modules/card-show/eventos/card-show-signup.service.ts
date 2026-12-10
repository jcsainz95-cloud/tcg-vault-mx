import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CardShowContactKind, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { BusinessException } from '../../../common/business.exception';
import { ENV } from '../card-show.constants';
import { CardShowMailService } from '../card-show-mail.service';
import { normalizeMxPhone } from '../phone.util';
import { CardShowNoticeTokenService } from './card-show-notice-token.service';
import { ConsentOrigin, mergeOrigins } from './card-show-contacts-sync.service';
import { nameNormOf } from './contact.util';

/** Orden del tipo: SOLO sube (CSR-6). `null` (sin tipo) es el más bajo. */
export const KIND_RANK: Record<CardShowContactKind, number> = { attendee: 1, vendor: 2, sponsor: 3 };
export const rankOf = (k: CardShowContactKind | null | undefined): number => (k ? KIND_RANK[k] : 0);
export const VENDOR_GAMES = ['pokemon', 'riftbound', 'lorcana', 'shardbugs', 'magic', 'other'] as const;

export const SIGNUP_MAX_ATTEMPTS = 8;
export const SIGNUP_LEASE_MS = 10 * 60_000;
export const SIGNUP_BACKOFF_BASE_MS = 5 * 60_000;
export const SIGNUP_BACKOFF_MAX_MS = 6 * 3_600_000;
const BATCH = 50;
const PLACEHOLDER_FIRST_NAME = 'Visitante';
const DEFAULT_API_PUBLIC_URL = 'https://tcg-vault-mx-production.up.railway.app';

export interface TypedNotify {
  kind: CardShowContactKind;
  firstName?: string;
  lastName?: string;
  phone?: string; // ya normalizado (10 dígitos)
  brand?: string;
  vendorGame?: string;
}

const bad = (field: string): BusinessException => BusinessException.badRequest('VALIDATION_ERROR', 'invalid request body', { field });
const FIELDS_BY_KIND: Record<CardShowContactKind, readonly string[]> = {
  attendee: [],
  vendor: ['firstName', 'lastName', 'phone', 'brand', 'vendorGame'],
  sponsor: ['firstName', 'lastName', 'phone', 'brand'],
};
const ALL_TYPED = ['firstName', 'lastName', 'phone', 'brand', 'vendorGame'] as const;

/**
 * Validación ESTRICTA por tipo (CSR-4): falta un campo de su tipo ⇒ `400 {field}`; llega uno de otro tipo ⇒ `400 {field}`.
 * `kind` ausente ⇒ `attendee` (el front viejo o en caché sigue valiendo). Función pura.
 */
export function parseTypedNotify(dto: Record<string, unknown>): TypedNotify {
  const kind = (dto.kind === undefined ? 'attendee' : dto.kind) as CardShowContactKind;
  if (!(kind in KIND_RANK)) throw bad('kind');
  const allowed = FIELDS_BY_KIND[kind];
  for (const f of ALL_TYPED) if (dto[f] !== undefined && !allowed.includes(f)) throw bad(f);
  if (kind === 'attendee') return { kind }; // `adult` se acepta y se ignora (CSR-22)
  if (dto.adult !== true) throw bad('adult'); // CSR-22: falta o false ⇒ 400; el valor nunca se guarda
  const str = (f: string): string => {
    const v = dto[f];
    if (typeof v !== 'string' || v.trim() === '') throw bad(f);
    return v.trim().replace(/\s+/g, ' ');
  };
  const firstName = str('firstName');
  const lastName = str('lastName');
  const brand = str('brand');
  const phone = normalizeMxPhone(str('phone'));
  if (!phone) throw bad('phone');
  let vendorGame: string | undefined;
  if (kind === 'vendor' && dto.vendorGame !== undefined) {
    if (typeof dto.vendorGame !== 'string' || !(VENDOR_GAMES as readonly string[]).includes(dto.vendorGame)) throw bad('vendorGame');
    vendorGame = dto.vendorGame;
  }
  return { kind, firstName, lastName, phone, brand, ...(vendorGame ? { vendorGame } : {}) };
}

/**
 * card-show-signup.service.ts — §CS-RECUPERA CSR-5/6/9. «Avísame del próximo» con tipo:
 *  - alta o ascenso del `CardShowContact` (el tipo solo sube; completa vacíos, nunca pisa lo lleno ni lo borrado en el panel);
 *  - cola con reintento (`CardShowSignupMail`, única por contacto+tipo+correo): aviso INTERNO al dueño y CONFIRMACIÓN al solicitante
 *    (esta última nunca a un contacto con baja). El trabajo `card-show-announce-notice` (cada 5 min) la drena con espera exponencial.
 * Logs y auditoría sin correo, celular ni nombre (solo ids y conteos).
 */
@Injectable()
export class CardShowSignupService {
  private readonly logger = new Logger(CardShowSignupService.name);
  /** Tras encolar, intenta el envío en segundo plano (sin esperar: la respuesta del formulario no depende del correo). Las pruebas lo apagan. */
  kickInline = true;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly noticeTokens: CardShowNoticeTokenService,
    private readonly mail: CardShowMailService,
  ) {}

  private publicBase(): string {
    const raw = (this.config.get<string>(ENV.PUBLIC_BASE_URL) ?? this.config.get<string>('APP_BASE_URL') ?? 'https://tcghunt.mx').trim();
    return raw.split(',')[0].replace(/\/+$/, '');
  }

  private apiBase(): string {
    const raw = (this.config.get<string>('API_PUBLIC_URL') ?? DEFAULT_API_PUBLIC_URL).trim() || DEFAULT_API_PUBLIC_URL;
    return raw.split(',')[0].trim().replace(/\/+$/, '').replace(/\/api\/v1$/, '');
  }

  /**
   * Sube el tipo del contacto existente (o lo crea). Devuelve `{contactId, created, raised}`; `raised` ⇔ el tipo efectivo subió (o se creó).
   * Para `attendee` con contacto inexistente se crea el contacto de «Visitante» (así el panel lo ve con tipo y no «Sin tipo»).
   */
  async upsertContact(args: { email: string; mailboxHmac: string; typed: TypedNotify; origin: ConsentOrigin; existing: { id: string } | null }): Promise<{ contactId: string; raised: boolean; kind: CardShowContactKind }> {
    const { email, mailboxHmac, typed, origin } = args;
    const t = typed;
    const flags = { isMerchant: t.kind === 'vendor', isSponsor: t.kind === 'sponsor' };
    const create = async (): Promise<{ contactId: string; raised: boolean; kind: CardShowContactKind } | null> => {
      const firstName = t.firstName ?? PLACEHOLDER_FIRST_NAME;
      try {
        const c = await this.prisma.cardShowContact.create({
          data: {
            mailboxHmac,
            email,
            firstName,
            lastName: t.lastName ?? null,
            nameNorm: nameNormOf(firstName, t.lastName ?? null),
            phone: t.phone ?? null,
            brand: t.brand ?? null,
            vendorGame: t.vendorGame ?? null,
            kind: t.kind,
            ...flags,
            consentOrigins: mergeOrigins([], [origin]) as unknown as Prisma.InputJsonValue,
          },
          select: { id: true },
        });
        return { contactId: c.id, raised: true, kind: t.kind };
      } catch (e) {
        if ((e as { code?: string }).code !== 'P2002') throw e;
        return null; // carrera: otro envío lo creó primero ⇒ se completa como existente
      }
    };
    if (!args.existing) {
      const r = await create();
      if (r) return r;
    }
    const cur = await this.prisma.cardShowContact.findFirst({ where: { OR: [{ mailboxHmac }, { mailboxAliases: { has: mailboxHmac } }] } });
    if (!cur) return (await create()) ?? { contactId: '', raised: false, kind: t.kind };
    const cleared = new Set(cur.panelClearedFields);
    const data: Prisma.CardShowContactUpdateInput = {};
    let newFlag = false;
    if (t.kind !== 'attendee') {
      if (cur.firstName === PLACEHOLDER_FIRST_NAME && t.firstName) {
        data.firstName = t.firstName;
        data.nameNorm = nameNormOf(t.firstName, cur.lastName ?? t.lastName ?? null);
      }
      if (!cur.lastName && t.lastName && !cleared.has('lastName')) {
        data.lastName = t.lastName;
        data.nameNorm = nameNormOf((data.firstName as string | undefined) ?? cur.firstName, t.lastName);
      }
      if (!cur.phone && t.phone && !cleared.has('phone')) data.phone = t.phone;
      if (!cur.brand && t.brand && !cleared.has('brand')) data.brand = t.brand;
      if (!cur.vendorGame && t.vendorGame) data.vendorGame = t.vendorGame;
      if (flags.isMerchant && !cur.isMerchant && !cleared.has('isMerchant')) { data.isMerchant = true; newFlag = true; }
      if (flags.isSponsor && !cur.isSponsor && !cleared.has('isSponsor')) { data.isSponsor = true; newFlag = true; }
    }
    // B-6: misma versión y tipo ya grabados ⇒ no se regraba (sin duplicar origen en cada reenvío).
    const have = Array.isArray(cur.consentOrigins) ? (cur.consentOrigins as unknown as ConsentOrigin[]) : [];
    if (!have.some((o) => o && o.source === 'notify_next' && o.privacyVersion === origin.privacyVersion && (o.kind ?? 'attendee') === origin.kind)) {
      data.consentOrigins = mergeOrigins(cur.consentOrigins, [origin]) as unknown as Prisma.InputJsonValue;
    }
    if (!cur.email) data.email = email;
    if (Object.keys(data).length) await this.prisma.cardShowContact.update({ where: { id: cur.id }, data });
    // El tipo SOLO sube: la escritura es condicional (dos envíos a la vez nunca lo bajan).
    const lower = (Object.keys(KIND_RANK) as CardShowContactKind[]).filter((k) => KIND_RANK[k] < KIND_RANK[t.kind]);
    const r = await this.prisma.cardShowContact.updateMany({ where: { id: cur.id, OR: [{ kind: null }, { kind: { in: lower } }] }, data: { kind: t.kind } });
    // M-6: un flag de interés nuevo (p. ej. patrocinador que pide mesa) cuenta como cambio aunque el tipo no suba.
    return { contactId: cur.id, raised: r.count > 0 || newFlag, kind: t.kind };
  }

  /** Encola los correos de un alta/ascenso vendor|sponsor. Idempotente por (contacto, tipo, correo). */
  async enqueueMails(contactId: string, kind: 'vendor' | 'sponsor', now: number, opts: { confirm?: boolean } = {}): Promise<number> {
    const types = opts.confirm === false ? (['internal'] as const) : (['internal', 'confirm'] as const); // I-2: con baja no se encola confirmación
    const r = await this.prisma.cardShowSignupMail.createMany({
      data: types.map((mailType) => ({ contactId, kind, mailType, createdAt: new Date(now) })),
      skipDuplicates: true,
    });
    if (r.count > 0 && this.kickInline) void this.processQueue(now).catch((e) => this.logger.error(`Card Show: cola de «Avísame» falló (${e instanceof Error ? e.message : String(e)}).`));
    return r.count;
  }

  /** Drena la cola: reserva con arrendamiento (nunca dos envíos a la vez), envía y reintenta con espera exponencial. */
  async processQueue(now: number = Date.now()): Promise<{ sent: number; skipped: number; retried: number }> {
    const out = { sent: 0, skipped: 0, retried: 0 };
    const rows = await this.prisma.cardShowSignupMail.findMany({
      where: { status: 'queued', OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: new Date(now) } }] },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
      include: { contact: true },
    });
    for (const row of rows) {
      const claim = await this.prisma.cardShowSignupMail.updateMany({
        where: { id: row.id, status: 'queued', OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: new Date(now) } }] },
        data: { nextAttemptAt: new Date(now + SIGNUP_LEASE_MS) },
      });
      if (claim.count !== 1) continue;
      const c = row.contact;
      const kind = row.kind as 'vendor' | 'sponsor';
      if (kind !== 'vendor' && kind !== 'sponsor') {
        await this.prisma.cardShowSignupMail.updateMany({ where: { id: row.id, status: 'queued' }, data: { status: 'skipped' } });
        out.skipped++;
        continue;
      }
      // La confirmación nunca va a un contacto con baja ni sin correo; el aviso interno sí (es para el dueño).
      if (row.mailType === 'confirm' && (c.noticesUnsubscribedAt || !c.email)) {
        await this.prisma.cardShowSignupMail.updateMany({ where: { id: row.id, status: 'queued' }, data: { status: 'skipped' } });
        out.skipped++;
        continue;
      }
      const tok = this.noticeTokens.issue(c.id);
      const ok =
        row.mailType === 'internal'
          ? await this.mail.sendSignupInternal({
              kind,
              firstName: c.firstName,
              lastName: c.lastName,
              phone: c.phone,
              email: c.email ?? '—',
              brand: c.brand,
              vendorGame: c.vendorGame,
              alsoSponsor: kind === 'vendor' && c.kind === 'sponsor',
              upgraded: !(kind === 'vendor' && c.kind === 'sponsor') && row.createdAt.getTime() - c.createdAt.getTime() > 1000,
              adminLink: `${this.publicBase()}/es/admin/card-show?tab=contacts`,
            })
          : await this.mail.sendSignupConfirm({
              to: c.email as string,
              unsubscribeUrl: `${this.publicBase()}/card-show/avisos/baja?t=${encodeURIComponent(tok)}`,
              listUnsubscribeUrl: `${this.apiBase()}/api/v1/card-show/notices/unsubscribe?t=${encodeURIComponent(tok)}`,
              idempotencyKey: `card-show-signup:${row.id}`,
            });
      if (ok) {
        await this.prisma.cardShowSignupMail.updateMany({ where: { id: row.id, status: 'queued' }, data: { status: 'sent', sentAt: new Date(now), nextAttemptAt: null } });
        out.sent++;
      } else {
        const attempts = row.attempts + 1;
        const wait = Math.min(SIGNUP_BACKOFF_BASE_MS * 2 ** (attempts - 1), SIGNUP_BACKOFF_MAX_MS);
        await this.prisma.cardShowSignupMail.updateMany({
          where: { id: row.id, status: 'queued' },
          data: attempts >= SIGNUP_MAX_ATTEMPTS ? { status: 'skipped', attempts, nextAttemptAt: null } : { attempts, nextAttemptAt: new Date(now + wait) },
        });
        out.retried++;
      }
    }
    return out;
  }
}
