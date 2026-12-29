import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { BusinessException } from '../../common/business.exception';
import { CardShowMostradorService } from './card-show-mostrador.service';
import { CardShowThrottleService } from './card-show-throttle.service';
import { MOSTRADOR_HEADER } from './card-show.constants';

/**
 * card-show-mostrador.guard.ts — §CARDSHOW-MOSTRADOR. El token vive SOLO en la cabecera `X-Mostrador-Token` (⛔ query/body).
 * Ausente / incorrecto / vencido / revocado ⇒ `401 MOSTRADOR_LINK_INVALID` (mismo cuerpo). Con token válido gasta el cubo
 * `600/min por sha256(token)` (el 601.º ⇒ 429 + Retry-After). ⛔ Sin límite por IP del Card Show: el Wi-Fi del evento es compartido.
 */
export type MostradorRequest = Request & { mostradorHash?: string };

@Injectable()
export class CardShowMostradorGuard implements CanActivate {
  constructor(
    private readonly service: CardShowMostradorService,
    private readonly throttle: CardShowThrottleService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    res.setHeader('Cache-Control', 'no-store'); // también en el `401` y el `429`
    const hash = await this.service.verifyToken(req.headers[MOSTRADOR_HEADER]);
    const d = await this.throttle.hitMostrador(hash);
    if (!d.allowed) {
      const retryAfterSeconds = Math.max(1, d.retryAfterSeconds);
      res.setHeader('Retry-After', String(retryAfterSeconds));
      throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'rate limited', { retryAfterSeconds });
    }
    (req as MostradorRequest).mostradorHash = hash; // los límites propios de una ruta van por enlace
    return true;
  }
}
