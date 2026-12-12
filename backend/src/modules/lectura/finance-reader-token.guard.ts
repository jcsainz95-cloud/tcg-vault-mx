import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { BusinessException } from '../../common/business.exception';
import { FINANCE_SCOPE, MarketingTokenService, type VerifiedMarketingToken } from '../marketing/marketing-token.service';

/** La petición tal como la deja este guard: `lecturaToken` presente tras autenticar (sin el claro ni el hash). */
export type LecturaTokenRequest = Request & { lecturaToken?: VerifiedMarketingToken };

/**
 * FinanceReaderTokenGuard — 🔒 autentica el principal de servicio `finance-reader` (API_CONTRACT_LECTURA §3, LEC-1..5).
 * Se monta SOLO en `LecturaController` (`@Public()` para saltar `JwtAuthGuard`; este guard reautentica por token).
 *
 * - Lee `Authorization: Bearer <token>` (⛔ nunca de la URL; ⛔ nunca lo escribe en logs).
 * - Delega en la MISMA puerta que marketing (`MarketingTokenService.verify`) con el alcance `finance-reader`: un token de
 *   `marketing-reader`, una sesión JWT o basura ⇒ `401` idéntico; y cuenta como fallo de IP (10/10 min ⇒ 429).
 * - `429` lleva `Retry-After` (s). La IP es `req.ip` (con `trust proxy` = 1 es la que añade el borde, no la del cliente:
 *   ⛔ no se lee el primer salto de `X-Forwarded-For`, que escribe el atacante).
 */
@Injectable()
export class FinanceReaderTokenGuard implements CanActivate {
  constructor(private readonly tokens: MarketingTokenService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<LecturaTokenRequest>();
    const res = http.getResponse<Response>();
    const auth: string | undefined = req.headers['authorization'];
    const bearer = auth && auth.startsWith('Bearer ') ? auth.slice('Bearer '.length) : undefined;
    const ip: string = req.ip || req.socket?.remoteAddress || 'unknown';
    // `no-store` y `noindex` TAMBIÉN en los 401/429 (LEC-16: el rewrite de Vercel nunca debe cachear un rechazo): los `@Header` de
    // método no se aplican cuando el guard lanza, así que se ponen aquí, antes de decidir.
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    try {
      req.lecturaToken = await this.tokens.verify(bearer, ip, new Date(), FINANCE_SCOPE);
    } catch (e) {
      if (e instanceof BusinessException && e.code === 'RATE_LIMITED') {
        const secs = Number(e.details?.retryAfterSeconds);
        res.setHeader('Retry-After', String(Number.isFinite(secs) && secs >= 1 ? Math.ceil(secs) : 1));
      }
      // §LECTURA-MCP (LMCP-4): un 401 lleva el desafío `Bearer` (RFC 6750) para que el conector sepa que la llave va en esa cabecera.
      if (e instanceof BusinessException && e.code === 'UNAUTHENTICATED') res.setHeader('WWW-Authenticate', 'Bearer');
      throw e;
    }
    return true;
  }
}
