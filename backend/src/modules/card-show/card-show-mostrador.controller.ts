import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { StrictBodyPipe } from '../wishlist/dto/wishlist.dto';
import { CardShowBodySizeGuard } from './body-size.guard';
import { CardShowMostradorGuard } from './card-show-mostrador.guard';
import { CheckinDto, ScanDto } from './eventos/card-show-gate.dto';
import { CardShowGateService } from './eventos/card-show-gate.service';

/**
 * card-show-mostrador.controller.ts — §CARDSHOW-PUERTA §2.1: las rutas del personal en la puerta.
 * `@Public()` (sin JWT) + `CardShowMostradorGuard` (token del enlace por cabecera, 600/min por hash). `@SkipThrottle()` saca estas
 * rutas del `AppThrottlerGuard` global (por IP): el Wi-Fi compartido del evento no debe dar 429. ⛔ Nada de correo, celular ni
 * montos en las respuestas. El cuerpo se tipa `Record` a propósito: con la clase, el pipe global recortaría lo sobrante antes
 * de que `StrictBodyPipe` pudiera rechazarlo.
 */
@Public()
@SkipThrottle()
@UseGuards(CardShowBodySizeGuard, CardShowMostradorGuard)
@Controller('card-show/mostrador')
export class CardShowMostradorController {
  constructor(private readonly gate: CardShowGateService) {}

  @HttpCode(HttpStatus.OK)
  @Post('scan')
  scan(@Body(new StrictBodyPipe(ScanDto)) dto: Record<string, unknown>) {
    return this.gate.scan((dto as unknown as ScanDto).code);
  }

  @HttpCode(HttpStatus.OK)
  @Post('checkin')
  checkin(@Body(new StrictBodyPipe(CheckinDto)) dto: Record<string, unknown>) {
    const { kind, id } = dto as unknown as CheckinDto;
    return this.gate.admit(kind, id);
  }

  @Get('tickets')
  tickets(@Query('q') q?: unknown) {
    return this.gate.search(q);
  }

  @Get('summary')
  summary() {
    return this.gate.summary();
  }
}
