import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { BusinessException } from '../../common/business.exception';
import { Public } from '../../common/decorators/public.decorator';
import { StrictBodyPipe } from '../wishlist/dto/wishlist.dto';
import { CardShowBodySizeGuard } from './body-size.guard';
import { CardShowMostradorGuard, MostradorRequest } from './card-show-mostrador.guard';
import { CardShowThrottleService } from './card-show-throttle.service';
import { CreateCardShowDoorOrderDto, DoorCashDto, DoorCutDto } from './eventos/card-show-door.dto';
import { CardShowDoorService } from './eventos/card-show-door.service';
import { ORDER_GATE } from './eventos/card-show-order-gate';
import { CardShowOrdersService } from './eventos/card-show-orders.service';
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
  constructor(
    private readonly gate: CardShowGateService,
    private readonly orders: CardShowOrdersService,
    private readonly door: CardShowDoorService,
    private readonly throttle: CardShowThrottleService,
  ) {}

  @HttpCode(HttpStatus.OK)
  @Post('scan')
  scan(@Body(new StrictBodyPipe(ScanDto)) dto: Record<string, unknown>) {
    const { code, attemptId } = dto as unknown as ScanDto;
    return this.gate.scan(code, undefined, attemptId);
  }

  @HttpCode(HttpStatus.OK)
  @Post('checkin')
  checkin(@Body(new StrictBodyPipe(CheckinDto)) dto: Record<string, unknown>) {
    const { kind, id, attemptId } = dto as unknown as CheckinDto;
    return this.gate.admit(kind, id, undefined, attemptId);
  }

  @Get('tickets')
  tickets(@Query('q') q?: unknown) {
    return this.gate.search(q);
  }

  @Get('summary')
  summary() {
    return this.gate.summary();
  }

  // ───────────────────────────── E7: vender en la puerta (§3) ─────────────────────────────

  /** `201` compra nueva; `200` la misma (mismo `clientKey` y cuerpo). */
  @Post('orders')
  async createOrder(
    @Body(new StrictBodyPipe(CreateCardShowDoorOrderDto)) dto: Record<string, unknown>,
    @Req() req: MostradorRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const d = await this.throttle.hitDoorOrder(req.mostradorHash as string);
    if (!d.allowed) {
      res.setHeader('Retry-After', String(Math.max(1, d.retryAfterSeconds)));
      throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'rate limited', { retryAfterSeconds: d.retryAfterSeconds });
    }
    const { created, order } = await this.orders.createDoor(dto as unknown as CreateCardShowDoorOrderDto).catch((e: unknown) => {
      if (e instanceof BusinessException) {
        const retry = e.details.retryAfterSeconds as number | undefined;
        if (e.code === 'CS_BUSY') res.setHeader('Retry-After', String(ORDER_GATE.retryAfterSeconds));
        else if (retry) res.setHeader('Retry-After', String(retry));
      }
      throw e;
    });
    res.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return order;
  }

  @Get('orders/pending')
  pending() {
    return this.door.pending();
  }

  @Get('orders/:id')
  order(@Param('id') id: string) {
    return this.door.get(id);
  }

  @HttpCode(HttpStatus.OK)
  @Post('orders/:id/cancel')
  cancel(@Param('id') id: string) {
    return this.door.cancel(id);
  }

  /** ⛔ El cuerpo no acepta monto. Repetido ⇒ `200`. */
  @HttpCode(HttpStatus.OK)
  @Post('orders/:id/cash')
  cash(@Param('id') id: string, @Body(new StrictBodyPipe(DoorCashDto)) dto: Record<string, unknown>) {
    return this.door.cash(id, (dto as unknown as DoorCashDto).deviceLabel);
  }

  @Get('cut')
  cut() {
    return this.door.cut();
  }

  /** `201` corte nuevo; `200` el mismo (mismo `clientKey`). */
  @Post('cut')
  async closeCut(@Body(new StrictBodyPipe(DoorCutDto)) dto: Record<string, unknown>, @Res({ passthrough: true }) res: Response) {
    const { created, cut } = await this.door.closeCut(dto as unknown as DoorCutDto);
    res.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return cut;
  }
}
