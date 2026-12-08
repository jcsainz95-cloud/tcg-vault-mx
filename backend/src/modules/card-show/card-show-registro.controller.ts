import { Body, Controller, Get, HttpStatus, Post, Req, Res, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { BusinessException } from '../../common/business.exception';
import { StrictBodyPipe } from '../wishlist/dto/wishlist.dto';
import { CardShowBodySizeGuard } from './body-size.guard';
import { CardShowMostradorService } from './card-show-mostrador.service';
import { CardShowThrottleService } from './card-show-throttle.service';
import { ipThrottleKey } from './card-show-ip.util';
import { CardShowPageService } from './eventos/card-show-page.service';
import { MostradorVisitorDto, PublicVisitorDto } from './dto/card-show.dto';

/**
 * card-show-registro.controller.ts — autorregistro de asistentes por QR. Público (sin token), SOLO con el «Modo Card Show»
 * encendido (mismo ConfigSetting del mostrador; si no ⇒ 403 REGISTRO_CERRADO). Throttle propio por IP pensado para el Wi-Fi
 * compartido del evento (30/min, 300/h, 600/min global); `@SkipThrottle()` saca solo estas 2 rutas del global. Sin búsqueda ni «Llegó».
 */
@Public()
@SkipThrottle()
@Controller('card-show/registro')
export class CardShowRegistroController {
  constructor(
    private readonly service: CardShowMostradorService,
    private readonly throttle: CardShowThrottleService,
    private readonly page: CardShowPageService,
  ) {}

  @Get('estado')
  async estado(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<{ open: boolean }> {
    res.setHeader('Cache-Control', 'no-store');
    await this.gate(req, res, false);
    // §CARDSHOW-EVENTOS E2: con evento vigente no legado el autorregistro viejo queda cerrado.
    return { open: (await this.service.isOpen()) && !(await this.page.hasCurrentEvent()) };
  }

  @UseGuards(CardShowBodySizeGuard)
  @Post()
  async registrar(
    @Body(new StrictBodyPipe(PublicVisitorDto)) dto: Record<string, unknown>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    await this.gate(req, res, true);
    const body = dto as unknown as PublicVisitorDto;
    if (body.website && body.website.trim() !== '') {
      // honeypot ⇒ respuesta fingida, 0 filas
      return { status: 'registered', lead: { name: body.name, email: body.email, gameInterest: body.gameInterest ?? null, isMinor: body.isMinor } };
    }
    const { website: _w, ...clean } = body;
    const r = await this.service.registerVisitor(clean as MostradorVisitorDto, 'autoregistro');
    // Anti-enumeración: nuevo o duplicado, MISMA respuesta 201 armada solo con lo enviado.
    return { status: 'registered' as const, lead: r.lead };
  }

  private async gate(req: Request, res: Response, mustBeOpen: boolean): Promise<void> {
    const d = await this.throttle.hitRegistro(ipThrottleKey(req.ip));
    if (!d.allowed) {
      res.setHeader('Retry-After', String(d.retryAfterSeconds));
      throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'rate limited', { retryAfterSeconds: d.retryAfterSeconds });
    }
    if (mustBeOpen && (!(await this.service.isOpen()) || (await this.page.hasCurrentEvent()))) {
      throw BusinessException.forbidden('REGISTRO_CERRADO', 'registro cerrado');
    }
  }
}
