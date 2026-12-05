import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { SkipThrottle } from '@nestjs/throttler';
import { CardShowDay } from '@prisma/client';
import { Public } from '../../common/decorators/public.decorator';
import { BusinessException } from '../../common/business.exception';
import { parseEnumFilter } from '../../common/enum-filter';
import { StrictBodyPipe } from '../wishlist/dto/wishlist.dto';
import { CardShowBodySizeGuard } from './body-size.guard';
import { CardShowMostradorGuard } from './card-show-mostrador.guard';
import { CardShowMostradorService } from './card-show-mostrador.service';
import { MostradorPlayerDto, MostradorVisitorDto } from './dto/card-show.dto';

const MOSTRADOR_DAYS = ['sat', 'sun'] as const;
const MAX_Q_LEN = 100;

/**
 * card-show-mostrador.controller.ts — §CARDSHOW-MOSTRADOR (docs/DECISIONES.md). Rutas del mostrador de check-in del Card Show.
 * `@Public()` (sin JWT) + `CardShowMostradorGuard` (token por cabecera, 60/min por hash). `@SkipThrottle()` saca estas rutas del
 * `AppThrottlerGuard` global (300/min por IP): el Wi-Fi compartido del evento no debe dar 429; el hash del token es el único límite.
 * ⛔ Nada de correo, `mailboxHmac`, `playerId` completo ni utm en las respuestas.
 */
@Public()
@SkipThrottle()
@UseGuards(CardShowBodySizeGuard, CardShowMostradorGuard)
@Controller('card-show/mostrador')
export class CardShowMostradorController {
  constructor(private readonly service: CardShowMostradorService) {}

  @Get('search')
  search(@Query('day') dayRaw: unknown, @Query('q') qRaw?: unknown) {
    const day = parseEnumFilter('day', dayRaw, MOSTRADOR_DAYS);
    if (day === undefined) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'day is required', { field: 'day', allowed: [...MOSTRADOR_DAYS] });
    }
    if (qRaw !== undefined && typeof qRaw !== 'string') {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'invalid q', { field: 'q' });
    }
    const q = qRaw ?? '';
    if (q.length > MAX_Q_LEN) throw BusinessException.badRequest('VALIDATION_ERROR', 'q too long', { field: 'q' });
    return this.service.search(day as CardShowDay, q);
  }

  @HttpCode(HttpStatus.OK)
  @Post('arrive/:id')
  arrive(@Param('id') id: string) {
    return this.service.arrive(id);
  }

  @Post('signups')
  signups(@Body(new StrictBodyPipe(MostradorPlayerDto)) dto: Record<string, unknown>) {
    return this.service.createSignup(dto as unknown as MostradorPlayerDto);
  }

  /** Alta de visitante (lead `visitor`) sin correo. 201 `registered` / 200 `already_registered`. */
  @Post('visitors')
  async visitors(@Body(new StrictBodyPipe(MostradorVisitorDto)) dto: Record<string, unknown>, @Res({ passthrough: true }) res: Response) {
    const r = await this.service.registerVisitor(dto as unknown as MostradorVisitorDto, 'checkin');
    if (r.status === 'already_registered') res.status(HttpStatus.OK);
    return r;
  }
}
