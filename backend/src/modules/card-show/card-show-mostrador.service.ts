import { HttpStatus, Injectable } from '@nestjs/common';
import { CardShowGame, CardShowLeadSource, CardShowLeadStatus, CardShowLeadType, Prisma } from '@prisma/client';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { AuditService } from '../audit/audit.service';
import { CardShowService } from './card-show.service';
import { MostradorVisitorDto } from './dto/card-show.dto';
import { normalizeEmail } from './mailbox.util';
import { eventWindow, isCurrentEvent } from './eventos/event-stage.util';
import {
  MOSTRADOR_CONFIG_KEY,
  MOSTRADOR_MAX_TTL_MS,
  MOSTRADOR_VISITOR_UTM,
  DAY_MS,
} from './card-show.constants';

/**
 * card-show-mostrador.service.ts — §CARDSHOW-MOSTRADOR (docs/DECISIONES.md) + §CARDSHOW-PUERTA §2: el enlace secreto del
 * personal (solo `sha256(token)` en `ConfigSetting`) y el alta de visitante del autorregistro. La puerta (escanear, buscar,
 * resumen) vive en `eventos/card-show-gate.service.ts`. ⛔ Ni el token ni su hash van a logs ni a `AuditLog`.
 */
export interface MostradorLinkRecord {
  hash: string;
  expiresAt: string;
  createdAt: string;
}

export const sha256Hex = (token: string): string => createHash('sha256').update(token, 'utf8').digest('hex');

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
    const expiresAt = this.resolveExpiry(body, now, await this.defaultExpiry(now));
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

  /** 24 h después del cierre del último día del evento vigente; sin evento vigente (o sin días), 24 h desde ahora. */
  private async defaultExpiry(now: number): Promise<number> {
    const events = await this.prisma.cardShowEvent.findMany({
      where: { isLegacy: false, cancelledAt: null, announceAt: { not: null, lte: new Date(now) } },
      include: { days: true },
    });
    const current = events
      .filter((ev) => isCurrentEvent(ev, ev.days, now))
      .sort((a, b) => (eventWindow(a, a.days).start ?? Infinity) - (eventWindow(b, b.days).start ?? Infinity))[0];
    const end = current ? eventWindow(current, current.days).end : null;
    return end === null ? now + DAY_MS : end + DAY_MS;
  }

  private resolveExpiry(body: unknown, now: number, fallback: number): Date {
    let raw: unknown;
    if (body !== undefined && body !== null) {
      if (typeof body !== 'object' || Array.isArray(body)) throw this.badExpiry();
      const keys = Object.keys(body as object);
      if (keys.some((k) => k !== 'expiresAt')) throw this.badExpiry();
      raw = (body as { expiresAt?: unknown }).expiresAt;
    }
    if (raw === undefined || raw === null) return new Date(fallback);
    if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(raw)) throw this.badExpiry();
    const t = Date.parse(raw);
    if (!Number.isFinite(t) || t <= now || t > Math.max(fallback, now + MOSTRADOR_MAX_TTL_MS)) throw this.badExpiry();
    return new Date(t);
  }

  private badExpiry(): BusinessException {
    return BusinessException.badRequest('VALIDATION_ERROR', 'expiresAt must be a future ISO date within 7 days (or up to 24 h after the event closes)', { field: 'expiresAt' });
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

  // ───────────────────────────── alta de VISITANTE (mostrador y autorregistro QR) ─────────────────────────────

  /** «Modo Card Show» encendido y no vencido (mismo ConfigSetting del enlace del mostrador). */
  async isOpen(now: number = Date.now()): Promise<boolean> {
    return (await this.linkStatus(now)).active;
  }

  /**
   * Alta por autorregistro de un lead `visitor` sin correo ni doble opt-in (`confirmedAt=now`, `raffleOptIn=false`). Sin migración: el modelo no
   * tiene campos de menor/tutor, así que la marca va en `utmContent='menor_con_tutor'` y en la auditoría (sin PII).
   * Duplicado `(email,visitor)` ⇒ `already_registered` SIN pisar nada (ni `gameInterest`).
   */
  async registerVisitor(dto: MostradorVisitorDto, now: number = Date.now()) {
    if (dto.isMinor && dto.guardianConsent !== true) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'guardian consent required for a minor', { field: 'guardianConsent' });
    }
    const email = normalizeEmail(dto.email);
    const gameInterest = (dto.gameInterest as CardShowGame | undefined) ?? null;
    const existing = await this.prisma.cardShowLead.findUnique({ where: { email_type: { email, type: CardShowLeadType.visitor } } });
    const echo = { name: dto.name, email: dto.email, gameInterest, isMinor: dto.isMinor };
    if (existing) return { status: 'already_registered' as const, lead: echo };
    try {
      await this.prisma.$transaction(async (tx) => {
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
            utmMedium: MOSTRADOR_VISITOR_UTM.medium,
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
            after: { leadId: row.id, gameInterest, isMinor: dto.isMinor, guardianConsent: dto.isMinor ? true : null, origin: 'autoregistro' },
          },
          tx,
        );
        return row;
      });
      return { status: 'registered' as const, lead: echo };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const again = await this.prisma.cardShowLead.findUnique({ where: { email_type: { email, type: CardShowLeadType.visitor } } });
        if (again) return { status: 'already_registered' as const, lead: echo };
      }
      throw e;
    }
  }
}
