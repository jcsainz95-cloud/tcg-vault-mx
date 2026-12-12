/**
 * lectura-token-admin.service.ts — 🔒 §LECTURA (API_CONTRACT_LECTURA §3): emitir, listar y revocar el token `finance-reader`, y
 * listar accesos. Reutiliza `MarketingApiToken` con `scope='finance-reader'`; la puerta que lo valida es `MarketingTokenService.verify`
 * (sin caché ⇒ revocar surte efecto en la SIGUIENTE petición). El CLARO sale SOLO en la respuesta del POST; ⛔ ni BD, ni log, ni AuditLog.
 * Emitir/revocar escriben `AuditLog` (`lectura.token_created|revoked`) en la MISMA transacción que el cambio.
 */
import { Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BusinessException } from '../../common/business.exception';
import { runSerializable } from '../../common/serializable-retry';
import { hashToken } from '../marketing/token-crypto';
import { parseTokenLabel } from '../marketing/marketing-token-label';
import { MARKETING_TOKEN_TTL_MS } from '../marketing/marketing-token-admin.service';
import { FINANCE_SCOPE } from '../marketing/marketing-token.service';
import { generateLecturaToken } from './lectura-token-crypto';
import { truncateIp } from './lectura-projection';

/** Máximo de tokens ACTIVOS `finance-reader` (el 4.º ⇒ 409). */
export const LECTURA_MAX_ACTIVE_TOKENS = 3;
/** Caducidad = creación + 12 meses (mismo plazo que marketing, PV-B3). */
export const LECTURA_TOKEN_TTL_MS = MARKETING_TOKEN_TTL_MS;

export type LecturaTokenStatus = 'active' | 'revoked' | 'expired';
export interface LecturaTokenView {
  id: string;
  label: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  status: LecturaTokenStatus;
}
export interface LecturaTokenIssued {
  id: string;
  label: string;
  scope: 'finance-reader';
  expiresAt: string;
  token: string;
}
export interface LecturaAccessView {
  tokenId: string | null;
  label: string | null;
  route: string | null;
  period: string | null;
  ip: string | null;
  createdAt: string;
}
interface Actor {
  id: string;
  role?: Role;
}

/** Enumera columnas ⇒ `tokenHash` no puede colarse por un `select` implícito. */
const VIEW_SELECT = { id: true, label: true, createdAt: true, expiresAt: true, revokedAt: true, lastUsedAt: true } as const;
type ViewRow = { id: string; label: string; createdAt: Date; expiresAt: Date; revokedAt: Date | null; lastUsedAt: Date | null };
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

export function toLecturaView(r: ViewRow, now: Date): LecturaTokenView {
  const status: LecturaTokenStatus = r.revokedAt ? 'revoked' : r.expiresAt.getTime() <= now.getTime() ? 'expired' : 'active';
  return { id: r.id, label: r.label, createdAt: r.createdAt.toISOString(), expiresAt: r.expiresAt.toISOString(), revokedAt: iso(r.revokedAt), lastUsedAt: iso(r.lastUsedAt), status };
}

@Injectable()
export class LecturaTokenAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(now = new Date()): Promise<LecturaTokenView[]> {
    const rows = await this.prisma.marketingApiToken.findMany({ where: { scope: FINANCE_SCOPE }, orderBy: { createdAt: 'desc' }, select: VIEW_SELECT });
    return rows.map((r) => toLecturaView(r, now));
  }

  /** 422 si `label` no pasa; 409 `CONFLICT` si ya hay 3 activos. Cuenta y crea en UNA transacción Serializable. */
  async issue(rawLabel: unknown, actor: Actor, ip: string | undefined, now = new Date()): Promise<LecturaTokenIssued> {
    const label = parseTokenLabel(rawLabel);
    const token = generateLecturaToken();
    const expiresAt = new Date(now.getTime() + LECTURA_TOKEN_TTL_MS);
    const row = await runSerializable(
      this.prisma,
      async (tx) => {
        const active = await tx.marketingApiToken.count({ where: { scope: FINANCE_SCOPE, revokedAt: null, expiresAt: { gt: now } } });
        if (active >= LECTURA_MAX_ACTIVE_TOKENS) {
          throw BusinessException.conflict('CONFLICT', `At most ${LECTURA_MAX_ACTIVE_TOKENS} active read tokens; revoke one first`, { max: LECTURA_MAX_ACTIVE_TOKENS });
        }
        const created = await tx.marketingApiToken.create({
          data: { label, tokenHash: hashToken(token), scope: FINANCE_SCOPE, createdByUserId: actor.id, createdAt: now, expiresAt },
          select: { id: true, label: true, expiresAt: true },
        });
        await this.audit.log(
          { actorUserId: actor.id, actorRole: actor.role ?? null, action: 'lectura.token_created', entityType: 'MarketingApiToken', entityId: created.id, after: { label: created.label, scope: FINANCE_SCOPE, expiresAt: created.expiresAt.toISOString() }, ip },
          tx,
        );
        return created;
      },
      { label: 'lectura.token.issue' },
    );
    return { id: row.id, label: row.label, scope: FINANCE_SCOPE, expiresAt: row.expiresAt.toISOString(), token };
  }

  /** Revoca al momento. Idempotente (un solo `lectura.token_revoked`). 404 si no existe (o es de otro alcance). */
  async revoke(id: string, actor: Actor, ip: string | undefined, now = new Date()): Promise<LecturaTokenView> {
    const row = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.marketingApiToken.updateMany({ where: { id, scope: FINANCE_SCOPE, revokedAt: null }, data: { revokedAt: now, revokedByUserId: actor.id } });
      const current = await tx.marketingApiToken.findFirst({ where: { id, scope: FINANCE_SCOPE }, select: VIEW_SELECT });
      if (!current) throw BusinessException.notFound('NOT_FOUND', 'Token not found');
      if (changed.count === 1) {
        await this.audit.log(
          { actorUserId: actor.id, actorRole: actor.role ?? null, action: 'lectura.token_revoked', entityType: 'MarketingApiToken', entityId: id, after: { revokedAt: iso(current.revokedAt) }, ip },
          tx,
        );
      }
      return current;
    });
    return toLecturaView(row, now);
  }

  /** Últimos accesos (`lectura.read`), del más nuevo al más viejo. IP truncada; ⛔ sin claro ni hash. */
  async accesses(limit: number): Promise<LecturaAccessView[]> {
    const rows = await this.prisma.auditLog.findMany({ where: { action: 'lectura.read' }, orderBy: { createdAt: 'desc' }, take: limit, select: { entityId: true, after: true, ip: true, createdAt: true } });
    const ids = [...new Set(rows.map((r) => r.entityId).filter((x): x is string => !!x))];
    const labels = new Map((await this.prisma.marketingApiToken.findMany({ where: { id: { in: ids } }, select: { id: true, label: true } })).map((t) => [t.id, t.label]));
    return rows.map((r) => {
      const after = (r.after ?? {}) as { route?: string; period?: string };
      return { tokenId: r.entityId, label: r.entityId ? (labels.get(r.entityId) ?? null) : null, route: after.route ?? null, period: after.period ?? null, ip: truncateIp(r.ip), createdAt: r.createdAt.toISOString() };
    });
  }
}
