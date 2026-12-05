import { HttpStatus, Injectable } from '@nestjs/common';
import { CardShowDay, CardShowGame, CardShowLeadSource, CardShowLeadStatus, CardShowLeadType, CardShowSignupStatus, Prisma } from '@prisma/client';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { runSerializable } from '../../common/serializable-retry';
import { AuditService } from '../audit/audit.service';
import { CardShowService } from './card-show.service';
import { MostradorPlayerDto, MostradorVisitorDto } from './dto/card-show.dto';
import { normalizeEmail } from './mailbox.util';
import { playerIdLast4, TOURNAMENT_OCCUPIED_STATUSES } from './tournament.util';
import {
  MOSTRADOR_CONFIG_KEY,
  MOSTRADOR_DEFAULT_EXPIRES_AT,
  MOSTRADOR_MAX_TTL_MS,
  MOSTRADOR_SEARCH_MAX,
  MOSTRADOR_SEARCH_MIN_Q,
  MOSTRADOR_UTM,
  MOSTRADOR_VISITOR_UTM,
  DAY_MS,
} from './card-show.constants';

/**
 * card-show-mostrador.service.ts — §CARDSHOW-MOSTRADOR (docs/DECISIONES.md). Mostrador de check-in del Card Show:
 * enlace secreto del dueño (solo `sha256(token)` en `ConfigSetting`), búsqueda mínima, «Llegó» y alta sin correo.
 * Sin migración. ⛔ Nunca devuelve correo, `mailboxHmac`, `playerId` completo ni utm; ⛔ nunca manda correo ni toca
 * los topes de buzón/IP; ⛔ ni el token ni su hash van a logs ni a `AuditLog`.
 */
export interface MostradorLinkRecord {
  hash: string;
  expiresAt: string;
  createdAt: string;
}

export interface MostradorItem {
  id: string;
  playerName: string;
  game: CardShowGame;
  day: CardShowDay;
  status: CardShowSignupStatus;
  playerIdLast4: string | null;
  isMinor: boolean;
}

const LIVE_STATUSES: CardShowSignupStatus[] = [
  CardShowSignupStatus.pending,
  CardShowSignupStatus.confirmed,
  CardShowSignupStatus.waitlist,
  CardShowSignupStatus.checked_in,
];

export const sha256Hex = (token: string): string => createHash('sha256').update(token, 'utf8').digest('hex');

/** «Juan Pérez» ⇒ «J. P.» (menores: la lista no expone el nombre completo). */
export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .map((w) => `${Array.from(w)[0].toLocaleUpperCase('es-MX')}.`)
    .join(' ');
}

function invalid(): BusinessException {
  return new BusinessException('MOSTRADOR_LINK_INVALID', HttpStatus.UNAUTHORIZED, 'invalid mostrador link');
}

@Injectable()
export class CardShowMostradorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cardShow: CardShowService,
  ) {}

  // ───────────────────────────── enlace (panel del dueño) ─────────────────────────────

  /** Genera el enlace nuevo (invalida el anterior). El token en claro se devuelve UNA vez y no se guarda. */
  async createLink(userId: string, body: unknown, now: number = Date.now()): Promise<{ token: string; expiresAt: string }> {
    const expiresAt = this.resolveExpiry(body, now);
    const token = randomBytes(32).toString('base64url'); // 256 bits
    const record: MostradorLinkRecord = {
      hash: sha256Hex(token),
      expiresAt: expiresAt.toISOString(),
      createdAt: new Date(now).toISOString(),
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.configSetting.upsert({
        where: { key: MOSTRADOR_CONFIG_KEY },
        create: { key: MOSTRADOR_CONFIG_KEY, valueJson: record as unknown as Prisma.InputJsonValue, updatedBy: userId },
        update: { valueJson: record as unknown as Prisma.InputJsonValue, updatedBy: userId },
      });
      // ⛔ sin token ni hash en la auditoría.
      await this.audit.log(
        { actorUserId: userId, action: 'card_show.mostrador_link_create', entityType: 'CardShow', after: { expiresAt: record.expiresAt } },
        tx,
      );
    });
    return { token, expiresAt: record.expiresAt };
  }

  /** Revoca (borra la clave). Idempotente: sin enlace ⇒ no hace nada ni audita. */
  async revokeLink(userId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.configSetting.deleteMany({ where: { key: MOSTRADOR_CONFIG_KEY } });
      if (count > 0) {
        await this.audit.log({ actorUserId: userId, action: 'card_show.mostrador_link_revoke', entityType: 'CardShow' }, tx);
      }
    });
  }

  /** Estado para el interruptor del panel. ⛔ Nunca el token ni el hash. */
  async linkStatus(now: number = Date.now()): Promise<{ active: boolean; expiresAt: string | null; createdAt: string | null }> {
    const rec = await this.readLink();
    if (!rec) return { active: false, expiresAt: null, createdAt: null };
    return { active: now <= Date.parse(rec.expiresAt), expiresAt: rec.expiresAt, createdAt: rec.createdAt };
  }

  private resolveExpiry(body: unknown, now: number): Date {
    let raw: unknown;
    if (body !== undefined && body !== null) {
      if (typeof body !== 'object' || Array.isArray(body)) throw this.badExpiry();
      const keys = Object.keys(body as object);
      if (keys.some((k) => k !== 'expiresAt')) throw this.badExpiry();
      raw = (body as { expiresAt?: unknown }).expiresAt;
    }
    if (raw === undefined || raw === null) {
      const def = Date.parse(MOSTRADOR_DEFAULT_EXPIRES_AT);
      // Pasado el evento, el default fijo ya no sirve: 24 h desde ahora (nunca un enlace que nace vencido).
      return new Date(def > now && def - now <= MOSTRADOR_MAX_TTL_MS ? def : now + DAY_MS);
    }
    if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(raw)) throw this.badExpiry();
    const t = Date.parse(raw);
    if (!Number.isFinite(t) || t <= now || t - now > MOSTRADOR_MAX_TTL_MS) throw this.badExpiry();
    return new Date(t);
  }

  private badExpiry(): BusinessException {
    return BusinessException.badRequest('VALIDATION_ERROR', 'expiresAt must be a future ISO date within 7 days', { field: 'expiresAt' });
  }

  private async readLink(): Promise<MostradorLinkRecord | null> {
    const row = await this.prisma.configSetting.findUnique({ where: { key: MOSTRADOR_CONFIG_KEY } });
    const v = row?.valueJson as Partial<MostradorLinkRecord> | null | undefined;
    if (!v || typeof v.hash !== 'string' || typeof v.expiresAt !== 'string' || typeof v.createdAt !== 'string') return null;
    return { hash: v.hash, expiresAt: v.expiresAt, createdAt: v.createdAt };
  }

  // ───────────────────────────── verificación del token (guard) ─────────────────────────────

  /**
   * Valida el token de la cabecera. Devuelve `sha256(token)` (clave del throttle) o lanza `401 MOSTRADOR_LINK_INVALID`
   * (mismo cuerpo para ausente / incorrecto / vencido / revocado). Comparación en tiempo constante.
   */
  async verifyToken(token: unknown, now: number = Date.now()): Promise<string> {
    if (typeof token !== 'string' || token.length < 16 || token.length > 128) throw invalid();
    const rec = await this.readLink();
    if (!rec) throw invalid();
    const given = Buffer.from(sha256Hex(token), 'hex');
    const stored = Buffer.from(rec.hash, 'hex');
    if (stored.length !== given.length || !timingSafeEqual(given, stored)) throw invalid();
    if (now > Date.parse(rec.expiresAt)) throw invalid();
    return rec.hash;
  }

  // ───────────────────────────── búsqueda ─────────────────────────────

  async search(day: CardShowDay, qRaw: string): Promise<{ items: MostradorItem[] }> {
    const q = qRaw.trim();
    if (q.length < MOSTRADOR_SEARCH_MIN_Q) return { items: [] };
    const base: Prisma.CardShowPlayerSignupWhereInput = { day, status: { in: LIVE_STATUSES } };
    let where: Prisma.CardShowPlayerSignupWhereInput;
    if (/^\d+$/.test(q)) where = { ...base, game: CardShowGame.pokemon, playerId: q }; // Player ID exacto
    else if (q.includes('@')) where = { ...base, email: normalizeEmail(q) }; // correo: igualdad exacta
    else where = { ...base, playerName: { contains: q.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } }; // M-1: escapa % _ \\ (búsqueda literal)
    const rows = await this.prisma.cardShowPlayerSignup.findMany({
      where,
      orderBy: [{ playerName: 'asc' }, { createdAt: 'asc' }],
      take: MOSTRADOR_SEARCH_MAX,
    });
    return { items: rows.map((r) => this.toItem(r)) };
  }

  private toItem(r: {
    id: string;
    playerName: string;
    game: CardShowGame;
    day: CardShowDay;
    status: CardShowSignupStatus;
    playerId: string | null;
    isMinor: boolean;
  }): MostradorItem {
    return {
      id: r.id,
      playerName: r.isMinor ? initialsOf(r.playerName) : r.playerName,
      game: r.game,
      day: r.day,
      status: r.status,
      playerIdLast4: !r.isMinor && r.playerId ? playerIdLast4(r.playerId) : null,
      isMinor: r.isMinor,
    };
  }

  // ───────────────────────────── «Llegó» ─────────────────────────────

  async arrive(id: string, now: number = Date.now()): Promise<{ id: string; status: 'checked_in' }> {
    const cap = this.cardShow.tournamentCap();
    try {
      await runSerializable(
        this.prisma,
        async (tx) => {
          const row = await tx.cardShowPlayerSignup.findUnique({ where: { id } });
          if (!row) throw BusinessException.notFound('NOT_FOUND', 'signup not found');
          if (row.status === CardShowSignupStatus.checked_in) return; // idempotente: 1 cambio, 1 auditoría
          if (row.status === CardShowSignupStatus.cancelled) {
            throw new BusinessException('SIGNUP_CANCELLED', HttpStatus.CONFLICT, 'signup cancelled');
          }
          if (
            row.game === CardShowGame.pokemon &&
            (row.status === CardShowSignupStatus.pending || row.status === CardShowSignupStatus.waitlist)
          ) {
            await this.assertCupo(tx, row.day, cap);
          }
          const upd = await tx.cardShowPlayerSignup.updateMany({
            where: { id, status: row.status }, // escritura condicionada al estado leído
            data: { status: CardShowSignupStatus.checked_in, confirmedAt: row.confirmedAt ?? new Date(now) },
          });
          if (upd.count === 0) throw new Prisma.PrismaClientKnownRequestError('stale', { code: 'P2034', clientVersion: 'mostrador' });
          await this.audit.log(
            { actorUserId: null, action: 'card_show.mostrador_arrive', entityType: 'CardShowPlayerSignup', entityId: id, after: { signupId: id } },
            tx,
          );
        },
        { label: 'card-show.mostrador-arrive' },
      );
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        // Índice parcial (playerId, día): otra fila viva del mismo Player ID ya ocupa ese día.
        const row = await this.prisma.cardShowPlayerSignup.findUnique({ where: { id } });
        const existing = row?.playerId
          ? await this.prisma.cardShowPlayerSignup.findFirst({
              where: { game: CardShowGame.pokemon, playerId: row.playerId, day: row.day, id: { not: id }, status: { in: LIVE_STATUSES } },
            })
          : null;
        throw this.duplicate(existing);
      }
      throw e;
    }
    return { id, status: 'checked_in' };
  }

  // ───────────────────────────── alta en el mostrador ─────────────────────────────

  async createSignup(dto: MostradorPlayerDto, now: number = Date.now()): Promise<{ id: string; status: 'checked_in' }> {
    // Mismas validaciones de forma que la preinscripción pública (⛔ no se duplica la regla).
    this.cardShow.validatePlayerFields(dto);
    if (dto.isMinor && dto.guardianConsent !== true) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'guardian consent required for a minor', { field: 'guardianConsent' });
    }
    const game = dto.game as CardShowGame;
    const day = dto.day as CardShowDay;
    const email = normalizeEmail(dto.email);
    const mailboxHmac = this.cardShow.mailboxHmac(email);
    const cap = this.cardShow.tournamentCap();
    const isPokemon = game === CardShowGame.pokemon;

    try {
      return await runSerializable(
        this.prisma,
        async (tx) => {
          const dup = await tx.cardShowPlayerSignup.findFirst({
            where: isPokemon
              ? { game, playerId: dto.playerId, day, status: { in: LIVE_STATUSES } }
              : { game, email, day, playerName: { equals: dto.playerName, mode: 'insensitive' }, status: { in: LIVE_STATUSES } },
          });
          if (dup) throw this.duplicate(dup);
          if (isPokemon) await this.assertCupo(tx, day, cap);

          const created = await tx.cardShowPlayerSignup.create({
            data: {
              game,
              day,
              playerName: dto.playerName,
              playerId: isPokemon ? dto.playerId : null,
              email,
              mailboxHmac,
              isMinor: dto.isMinor,
              guardianConsentAt: dto.isMinor ? new Date(now) : null,
              consentAt: new Date(now),
              confirmedAt: new Date(now),
              privacyVersion: this.cardShow.privacyVersion(),
              status: CardShowSignupStatus.checked_in,
              utmSource: MOSTRADOR_UTM.source,
              utmMedium: MOSTRADOR_UTM.medium,
            },
          });
          // ⛔ sin nombre ni correo en la auditoría.
          await this.audit.log(
            {
              actorUserId: null,
              action: 'card_show.mostrador_signup',
              entityType: 'CardShowPlayerSignup',
              entityId: created.id,
              after: { signupId: created.id, game, day, isMinor: dto.isMinor },
            },
            tx,
          );
          return { id: created.id, status: 'checked_in' as const };
        },
        { label: 'card-show.mostrador-signup' },
      );
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && isPokemon) {
        const existing = await this.prisma.cardShowPlayerSignup.findFirst({
          where: { game, playerId: dto.playerId, day, status: { in: LIVE_STATUSES } },
        });
        throw this.duplicate(existing);
      }
      throw e;
    }
  }

  // ───────────────────────────── alta de VISITANTE (mostrador y autorregistro QR) ─────────────────────────────

  /** «Modo Card Show» encendido y no vencido (mismo ConfigSetting del enlace del mostrador). */
  async isOpen(now: number = Date.now()): Promise<boolean> {
    return (await this.linkStatus(now)).active;
  }

  /**
   * Alta de un lead `visitor` sin correo ni doble opt-in (`confirmedAt=now`, `raffleOptIn=false`). Sin migración: el modelo no
   * tiene campos de menor/tutor, así que la marca va en `utmContent='menor_con_tutor'` y en la auditoría (sin PII).
   * Duplicado `(email,visitor)` ⇒ `already_registered` SIN pisar nada (ni `gameInterest`).
   */
  async registerVisitor(dto: MostradorVisitorDto, origin: 'checkin' | 'autoregistro', now: number = Date.now()) {
    if (dto.isMinor && dto.guardianConsent !== true) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'guardian consent required for a minor', { field: 'guardianConsent' });
    }
    const email = normalizeEmail(dto.email);
    const gameInterest = (dto.gameInterest as CardShowGame | undefined) ?? null;
    const existing = await this.prisma.cardShowLead.findUnique({ where: { email_type: { email, type: CardShowLeadType.visitor } } });
    if (existing) return this.already(existing);
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const row = await tx.cardShowLead.create({
          data: {
            type: CardShowLeadType.visitor,
            name: dto.name,
            email,
            mailboxHmac: this.cardShow.mailboxHmac(email),
            gameInterest,
            raffleOptIn: false,
            consentAt: new Date(now),
            privacyVersion: this.cardShow.privacyVersion(),
            confirmedAt: new Date(now),
            source: CardShowLeadSource.header,
            status: CardShowLeadStatus.new,
            utmSource: MOSTRADOR_VISITOR_UTM.source,
            utmMedium: origin === 'checkin' ? MOSTRADOR_VISITOR_UTM.mediumCheckin : MOSTRADOR_VISITOR_UTM.mediumSelf,
            utmContent: dto.isMinor ? MOSTRADOR_VISITOR_UTM.contentMinor : null,
          },
        });
        // ⛔ sin nombre ni correo en la auditoría.
        await this.audit.log(
          {
            actorUserId: null,
            action: 'card_show.mostrador_visitor',
            entityType: 'CardShowLead',
            entityId: row.id,
            after: { leadId: row.id, gameInterest, isMinor: dto.isMinor, guardianConsent: dto.isMinor ? true : null, origin },
          },
          tx,
        );
        return row;
      });
      return { status: 'registered' as const, lead: { name: created.name, email: created.email, gameInterest: created.gameInterest, isMinor: dto.isMinor } };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const again = await this.prisma.cardShowLead.findUnique({ where: { email_type: { email, type: CardShowLeadType.visitor } } });
        if (again) return this.already(again);
      }
      throw e;
    }
  }

  private already(l: { name: string; email: string; gameInterest: CardShowGame | null }) {
    return { status: 'already_registered' as const, lead: { name: l.name, email: l.email, gameInterest: l.gameInterest } };
  }

  // ───────────────────────────── helpers ─────────────────────────────

  /** Cupo compartido con el público: mismos `TOURNAMENT_OCCUPIED_STATUSES` y `tournamentCap()`. Solo dentro de `runSerializable`. */
  private async assertCupo(tx: Prisma.TransactionClient, day: CardShowDay, cap: number | null): Promise<void> {
    if (cap === null) return;
    const occupied = await tx.cardShowPlayerSignup.count({
      where: { game: CardShowGame.pokemon, day, status: { in: [...TOURNAMENT_OCCUPIED_STATUSES] } },
    });
    if (occupied >= cap) throw new BusinessException('CUPO_LLENO', HttpStatus.CONFLICT, 'tournament full');
  }

  private duplicate(existing: Parameters<CardShowMostradorService['toItem']>[0] | null): BusinessException {
    return new BusinessException('DUPLICATE', HttpStatus.CONFLICT, 'signup already exists', {
      existing: existing ? this.toItem(existing) : null,
    });
  }
}
