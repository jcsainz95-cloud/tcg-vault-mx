/**
 * marketing-token.service.ts — 🔒 principal de servicio `marketing-reader` (Brief 2 §7.2, PM-M1/PV-B3;
 * ARCHITECTURE §13.4.2; API_CONTRACT §MKT.D/E). LEE/valida tokens; NO mueve dinero.
 *
 * - Emitir / listar / revocar: `marketing-token-admin.service.ts` (§MKT.G.6). Este servicio es SOLO la puerta.
 * - `verify(bearer, ip, now)` valida: 401 si falta/ inválido/ revocado/ caducado; 429 si la IP está
 *   bloqueada (10 fallos/10min) o el token pasó 60/h. Comparación en tiempo constante. Actualiza
 *   `lastUsedAt` best-effort. ⛔ El bearer NUNCA se escribe en logs (el servicio no loguea el valor).
 */
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { constantTimeHexEqual, hashToken } from './token-crypto';
import { SlidingWindowCounter } from './rate-limiter';

/** Token validado que el guard adjunta a la petición. ⛔ NUNCA incluye el claro ni el hash. */
export interface VerifiedMarketingToken {
  id: string;
  label: string;
}

/**
 * §LECTURA (LEC-4/LEC-17): alcance del token. `verify` filtra por alcance; un token del otro alcance ⇒ 401 y cuenta como
 * fallo de IP. Límite por token/hora por alcance (marketing 60, lectura 120, §3 de API_CONTRACT_LECTURA).
 */
export type TokenScope = 'marketing-reader' | 'finance-reader';
export const MARKETING_SCOPE = 'marketing-reader' as const;
export const FINANCE_SCOPE = 'finance-reader' as const;
const HOURLY_LIMIT: Record<TokenScope, number> = { 'marketing-reader': 60, 'finance-reader': 120 };
const HOUR_MS = 60 * 60 * 1000;
const IP_FAIL_WINDOW_MS = 10 * 60 * 1000;
const IP_FAIL_LIMIT = 10;


@Injectable()
export class MarketingTokenService {
  // Por alcance: límite por TOKEN/hora y 10 FALLOS de token por IP en 10 min ⇒ bloqueo mientras dure la ventana.
  private readonly perToken: Record<TokenScope, SlidingWindowCounter> = {
    'marketing-reader': new SlidingWindowCounter(HOUR_MS, HOURLY_LIMIT['marketing-reader']),
    'finance-reader': new SlidingWindowCounter(HOUR_MS, HOURLY_LIMIT['finance-reader']),
  };
  private readonly perIpFails: Record<TokenScope, SlidingWindowCounter> = {
    'marketing-reader': new SlidingWindowCounter(IP_FAIL_WINDOW_MS, IP_FAIL_LIMIT),
    'finance-reader': new SlidingWindowCounter(IP_FAIL_WINDOW_MS, IP_FAIL_LIMIT),
  };

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Fallo de token. Si la IP ya está bloqueada ⇒ 429 (sin registrar otro fallo: no se alarga el bloqueo); si no ⇒ lo cuenta y 401.
   * LEC-S2: el bloqueo por IP SOLO frena a quien presenta token inválido o ausente; un token VÁLIDO nunca se bloquea por la IP
   * (varios clientes tras la misma IP del borde no pueden dejar ciego al dueño).
   */
  private fail(scope: TokenScope, ip: string, nowMs: number, message: string): never {
    if (this.perIpFails[scope].atLimit(ip, nowMs)) {
      throw new BusinessException('RATE_LIMITED', 429, 'Too many failed attempts from this IP; try later', {
        retryAfterSeconds: this.perIpFails[scope].retryAfterSeconds(ip, nowMs),
      });
    }
    this.perIpFails[scope].record(ip, nowMs);
    // §LECTURA: en el alcance de lectura el mensaje es genérico e idéntico (no distingue falta/inválido/revocado/caducado/otro alcance).
    throw new BusinessException('UNAUTHENTICATED', 401, scope === FINANCE_SCOPE ? 'Invalid or missing token' : message);
  }

  /**
   * Valida el bearer. Lanza 401 (falta/ inválido/ revocado/ caducado/ de otro alcance) o 429 (IP bloqueada y token no válido / límite/h).
   * ⚠️ Orden: el hash se busca siempre; el bloqueo de IP (≥10 fallos en 10 min) solo se aplica a quien NO presenta un token válido.
   * Los 429 llevan `details.retryAfterSeconds`.
   */
  async verify(bearer: string | undefined, ip: string, now = new Date(), scope: TokenScope = MARKETING_SCOPE): Promise<VerifiedMarketingToken> {
    const nowMs = now.getTime();

    if (!bearer || bearer.trim() === '') this.fail(scope, ip, nowMs, 'Missing bearer token');

    const presentedHash = hashToken(bearer!);
    const row = await this.prisma.marketingApiToken.findUnique({
      where: { tokenHash: presentedHash },
      select: { id: true, label: true, tokenHash: true, expiresAt: true, revokedAt: true, scope: true },
    });
    // Comparación en tiempo constante aunque el findUnique ya acote (defensa en profundidad).
    if (!row || !constantTimeHexEqual(presentedHash, row.tokenHash)) this.fail(scope, ip, nowMs, 'Invalid token');
    if (row!.scope !== scope) this.fail(scope, ip, nowMs, 'Invalid token');
    if (row!.revokedAt !== null) this.fail(scope, ip, nowMs, 'Token revoked');
    if (row!.expiresAt.getTime() <= nowMs) this.fail(scope, ip, nowMs, 'Token expired');

    // Token válido: límite por hora y por token (NO cuenta como fallo de IP).
    const limit = HOURLY_LIMIT[scope];
    if (this.perToken[scope].recordAndExceeded(row!.id, nowMs)) {
      throw new BusinessException('RATE_LIMITED', 429, `Rate limit exceeded (${limit}/hour) for this token`, {
        retryAfterSeconds: this.perToken[scope].retryAfterSeconds(row!.id, nowMs),
      });
    }

    // best-effort: marcar último uso (no bloquea la respuesta si falla).
    this.prisma.marketingApiToken
      .update({ where: { id: row!.id }, data: { lastUsedAt: now } })
      .catch(() => undefined);

    return { id: row!.id, label: row!.label };
  }
}
