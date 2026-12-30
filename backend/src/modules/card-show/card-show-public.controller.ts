import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { BusinessException } from '../../common/business.exception';
import { StrictBodyPipe } from '../wishlist/dto/wishlist.dto';
import { CardShowBodySizeGuard } from './body-size.guard';
import { CardShowThrottleService, ThrottleDecision } from './card-show-throttle.service';
import { ipThrottleKey } from './card-show-ip.util';
import { NEUTRAL_BODY, NEUTRAL_STATUS } from './card-show.constants';
import { NotifyDto } from './dto/card-show.dto';
import { CardShowPageService } from './eventos/card-show-page.service';
import { CardShowBoletosService } from './eventos/card-show-boletos.service';
import { CardShowNoticesService } from './eventos/card-show-notices.service';
import { ORDER_GATE } from './eventos/card-show-order-gate';
import { CardShowDoorService } from './eventos/card-show-door.service';
import { CardShowOrdersService } from './eventos/card-show-orders.service';
import { CreateCardShowOrderDto } from './eventos/card-show-orders.dto';
import { CardShowTicketsService } from './eventos/card-show-tickets.service';
import { CheckTicketDto, ResendTicketsDto } from './eventos/card-show-tickets.dto';

/**
 * card-show-public.controller.ts — §CARDSHOW-EVENTOS entrega 2 (docs/API_CONTRACT_CARDSHOW_EVENTOS.md §3.4). Rutas PÚBLICAS nuevas:
 * la página (caché 60 s), «Avísame del próximo», la baja de un clic y las imágenes del evento. Nada entrega un evento sin anunciar.
 */
@Public()
@Controller('card-show')
export class CardShowPublicController {
  constructor(
    private readonly page: CardShowPageService,
    private readonly boletos: CardShowBoletosService,
    private readonly notices: CardShowNoticesService,
    private readonly throttle: CardShowThrottleService,
    private readonly orders: CardShowOrdersService,
    private readonly door: CardShowDoorService,
    private readonly tickets: CardShowTicketsService,
  ) {}

  /** §CARDSHOW-BOLETOS §5: lo que ve cualquiera que abra un QR. Solo lee; el código viaja en el cuerpo. 60/min por IP. */
  @UseGuards(CardShowBodySizeGuard)
  @HttpCode(HttpStatus.OK)
  @Post('tickets/check')
  async checkTicket(@Body(new StrictBodyPipe(CheckTicketDto)) dto: Record<string, unknown>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    this.limit(await this.throttle.hitTicketCheck(ipThrottleKey(req.ip)), res);
    return this.tickets.check((dto as unknown as CheckTicketDto).code);
  }

  /**
   * §CARDSHOW-BOLETOS §5: SIEMPRE `202`, exista o no el correo y también pasado el tope del buzón. Responde antes de buscar
   * compras. El único `429` es el de IP (100/h).
   */
  @UseGuards(CardShowBodySizeGuard)
  @HttpCode(NEUTRAL_STATUS)
  @Post('tickets/resend')
  async resendTickets(@Body(new StrictBodyPipe(ResendTicketsDto)) dto: Record<string, unknown>, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<typeof NEUTRAL_BODY> {
    res.setHeader('Cache-Control', 'no-store');
    this.limit(await this.throttle.hitTicketResend(ipThrottleKey(req.ip)), res);
    const { email, formToken } = dto as unknown as ResendTicketsDto;
    const mailbox = await this.tickets.acceptResend(email, formToken);
    if (mailbox) this.tickets.resendLater(mailbox);
    return NEUTRAL_BODY;
  }

  private limit(d: ThrottleDecision, res: Response): void {
    if (d.allowed) return;
    res.setHeader('Retry-After', String(Math.max(1, d.retryAfterSeconds)));
    throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'rate limited', { retryAfterSeconds: d.retryAfterSeconds });
  }

  /** §CARDSHOW-BOLETOS §5: `201` compra nueva; `200` la misma (mismo `clientKey` y cuerpo). 300/10 min por IP; `503 CS_BUSY` (§12.4). */
  @Post('orders')
  async createOrder(
    @Body(new StrictBodyPipe(CreateCardShowOrderDto)) dto: Record<string, unknown>,
    @Headers('x-cs-preview') previewToken: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    const d = await this.throttle.hitOrder(ipThrottleKey(req.ip));
    if (!d.allowed) {
      res.setHeader('Retry-After', String(Math.max(1, d.retryAfterSeconds)));
      throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'rate limited', { retryAfterSeconds: d.retryAfterSeconds });
    }
    const { created, order } = await this.orders.create(dto as unknown as CreateCardShowOrderDto, Date.now(), previewToken).catch((e: unknown) => {
      if (e instanceof BusinessException && e.code === 'CS_BUSY') res.setHeader('Retry-After', String(ORDER_GATE.retryAfterSeconds));
      throw e;
    });
    res.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return order;
  }

  /** La compra de quien la hizo: el token viaja en `X-CS-Order-Token` (nunca en la URL). */
  @Get('orders/:id')
  async getOrder(@Param('id') id: string, @Headers('x-cs-order-token') token: string | undefined, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return this.orders.view(id, token);
  }

  /** §CARDSHOW-PUERTA §3: el cliente paga en SU celular la compra que se capturó en la puerta. 600/10 min por IP. */
  @Post('orders/:id/pay')
  @HttpCode(HttpStatus.OK)
  async payOrder(@Param('id') id: string, @Headers('x-cs-order-token') token: string | undefined, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    this.limit(await this.throttle.hitDoorPay(ipThrottleKey(req.ip)), res);
    return this.door.pay(id, token);
  }

  @Get('page')
  async getPage(@Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=60');
    return this.page.publicPage();
  }

  /** §CARDSHOW-BOLETOS §5: precio y cupo al instante. Sin caché. */
  @Get('offer')
  async getOffer(@Headers('x-cs-preview') previewToken: string | undefined, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return this.boletos.offer(Date.now(), previewToken);
  }

  /** Siempre `202` `{ok:true}`: no revela si el correo ya existía y no manda ningún correo. 6.ª en 1 h por IP ⇒ `429`. */
  @UseGuards(CardShowBodySizeGuard)
  @HttpCode(NEUTRAL_STATUS)
  @Post('notify')
  async notify(@Body(new StrictBodyPipe(NotifyDto)) dto: Record<string, unknown>, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<typeof NEUTRAL_BODY> {
    const d = await this.throttle.hitNotify(ipThrottleKey(req.ip));
    if (!d.allowed) {
      res.setHeader('Retry-After', String(Math.max(1, d.retryAfterSeconds)));
      throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'rate limited', { retryAfterSeconds: d.retryAfterSeconds });
    }
    await this.notices.notify(dto as unknown as NotifyDto);
    return NEUTRAL_BODY;
  }

  /** Solo la pestaña de la cabecera (E2 §2): misma etapa que `page`, 120/min/IP. */
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Get('header')
  async getHeader(@Res({ passthrough: true }) res: Response): Promise<{ headerTab: boolean; brand: { jakomi: boolean } }> {
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=60');
    return this.page.header();
  }

  /** `GET` sin efecto (E2 §4): valida el token y responde `200 {ok:true}`; solo el POST da de baja. */
  @Get('notices/unsubscribe')
  @HttpCode(HttpStatus.OK)
  unsubscribeGet(@Query('t') t: unknown, @Res({ passthrough: true }) res: Response): { ok: true } {
    res.setHeader('Cache-Control', 'no-store');
    this.notices.validateUnsubscribeToken(t);
    return { ok: true };
  }

  /** RFC 8058 (`List-Unsubscribe-Post`): el cuerpo fijo se ignora; el token viaja en el query. */
  @Post('notices/unsubscribe')
  @HttpCode(HttpStatus.OK)
  async unsubscribePost(@Query('t') t: unknown, @Res({ passthrough: true }) res: Response): Promise<{ ok: true }> {
    res.setHeader('Cache-Control', 'no-store');
    await this.notices.unsubscribe(t);
    return { ok: true };
  }

  @Get('images/:key')
  async image(@Param('key') key: string, @Res() res: Response): Promise<void> {
    const bytes = await this.page.image(key);
    // B-4: `helmet()` pone `same-origin`; el front (otro origen) incrusta estas imágenes ⇒ solo esta ruta pública lo relaja.
    res.set({ 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'cross-origin' });
    res.end(bytes);
  }
}
