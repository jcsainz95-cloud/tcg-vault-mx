import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { BusinessException } from '../../common/business.exception';
import { parseEnumFilter } from '../../common/enum-filter';
import { StrictBodyPipe } from '../wishlist/dto/wishlist.dto';
import { CardShowService, ConfirmResult } from './card-show.service';
import { CardShowThrottleService } from './card-show-throttle.service';
import { CardShowWebhookService } from './card-show-webhook.service';
import { CardShowTokensService } from './card-show-tokens.service';
import { CardShowTournamentCountService, TournamentCount } from './card-show-tournament-count.service';
import { CardShowBodySizeGuard } from './body-size.guard';
import { ClickDto, CreateLeadDto, CreatePlayerDto, LinkActionDto } from './dto/card-show.dto';
import { ipThrottleKey } from './card-show-ip.util';
import { CardShowPageService } from './eventos/card-show-page.service';
import { CardShowNoticesService } from './eventos/card-show-notices.service';
import { FORM_PURPOSES, FormPurpose, NEUTRAL_BODY, NEUTRAL_STATUS } from './card-show.constants';

/**
 * card-show.controller.ts — v1.93⟨cardshow⟩ (API_CONTRACT §CARDSHOW.2). Endpoints PÚBLICOS de la landing.
 *
 * El throttle por IP (C7) vive aquí porque necesita `req.ip` (clave del cubo, ⛔ no una cabecera) y la
 * cabecera `Retry-After`. La respuesta NEUTRA (202 `{ok:true}`) es idéntica para todo caso silencioso;
 * solo la validación de forma devuelve 400/413, el token caducado 400 FORM_EXPIRED y el throttle 429.
 * C4 (Diseño A): la página con botón de confirm/cancel/unsubscribe la sirve el FRONTEND; el backend solo
 * conserva los POST (JSON). El one-click de `List-Unsubscribe-Post` lee el token del QUERY (RFC 8058).
 */
@Controller('card-show')
export class CardShowController {
  constructor(
    private readonly service: CardShowService,
    private readonly throttle: CardShowThrottleService,
    private readonly webhook: CardShowWebhookService,
    private readonly tokens: CardShowTokensService,
    private readonly tournamentCount: CardShowTournamentCountService,
    private readonly page: CardShowPageService,
    private readonly notices: CardShowNoticesService,
  ) {}

  // ── GET /form-token ─────────────────────────────────────────────────────────────────────────
  @Public()
  @Get('form-token')
  async formToken(
    @Query('purpose') purposeRaw: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ formToken: string } | undefined> {
    // §0-Q (C-EQ-1): ausente/vacío ⇒ default `leads`; un valor NO vacío fuera de `FORM_PURPOSES` ⇒
    // `400 {field, allowed}` (⛔ ya NO se clampa en silencio a `leads`). Clase R (dominio cerrado).
    const purpose: FormPurpose = parseEnumFilter('purpose', purposeRaw, FORM_PURPOSES) ?? 'leads';
    const ipKey = ipThrottleKey(req.ip);
    const d = await this.throttle.hitFormToken(ipKey);
    if (!d.allowed) return this.deny(res, d.retryAfterSeconds);
    // ⛔ sin Set-Cookie, no-store, ⛔ no reflejar Origin ajeno (el CORS global ya no refleja comodín).
    res.setHeader('Cache-Control', 'no-store');
    return { formToken: this.tokens.issueFormToken(purpose) };
  }

  // ── GET /tournament/count (⭐M-90, §CARDSHOW.12-bis) ──────────────────────────────────────────
  // Agregado por día del torneo Pokémon; 0 PII, ⛔ sin Set-Cookie. 60/min por IP (cubo propio).
  // BD caída sin valor en caché ⇒ 503 `{ok:false}` (⛔ nunca un número inventado).
  @Public()
  @Get('tournament/count')
  async tournamentCountGet(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TournamentCount | { ok: false } | undefined> {
    const d = await this.throttle.hitTournamentCount(ipThrottleKey(req.ip));
    if (!d.allowed) return this.deny(res, d.retryAfterSeconds);
    const result = await this.tournamentCount.get();
    if (!result) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
      res.setHeader('Cache-Control', 'no-store');
      return { ok: false };
    }
    res.setHeader('Cache-Control', 'public, max-age=30');
    return result;
  }

  // ── POST /leads ─────────────────────────────────────────────────────────────────────────────
  @Public()
  @UseGuards(CardShowBodySizeGuard)
  @HttpCode(NEUTRAL_STATUS)
  @Post('leads')
  async createLead(
    @Body(new StrictBodyPipe(CreateLeadDto)) dto: Record<string, unknown>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<typeof NEUTRAL_BODY | undefined> {
    const ipKey = ipThrottleKey(req.ip);
    const d = await this.throttle.hitPost('leads', ipKey);
    if (!d.allowed) return this.deny(res, d.retryAfterSeconds);
    // §CARDSHOW-EVENTOS E2 (CSE-2.7): con evento vigente no legado, el formulario viejo de VISITANTE se cierra (se compra boleto);
    // `merchant|sponsor` siguen igual y alimentan Contactos.
    if (dto.type === 'visitor' && (await this.page.hasCurrentEvent())) throw BusinessException.forbidden('REGISTRO_CERRADO', 'registro cerrado');
    await this.service.createLead(dto as unknown as CreateLeadDto);
    return NEUTRAL_BODY;
  }

  // ── POST /players ───────────────────────────────────────────────────────────────────────────
  @Public()
  @UseGuards(CardShowBodySizeGuard)
  @HttpCode(NEUTRAL_STATUS)
  @Post('players')
  async createPlayer(
    @Body(new StrictBodyPipe(CreatePlayerDto)) dto: Record<string, unknown>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<typeof NEUTRAL_BODY | undefined> {
    const ipKey = ipThrottleKey(req.ip);
    const d = await this.throttle.hitPost('players', ipKey);
    if (!d.allowed) return this.deny(res, d.retryAfterSeconds);
    // §CARDSHOW-EVENTOS E2 (CSE-2.7): con evento vigente no legado, la preinscripción vieja se cierra (los torneos se compran).
    if (await this.page.hasCurrentEvent()) throw BusinessException.forbidden('REGISTRO_CERRADO', 'registro cerrado');
    await this.service.createPlayer(dto as unknown as CreatePlayerDto);
    return NEUTRAL_BODY;
  }

  // ── GET confirm/cancel/unsubscribe: RETIRADOS (Diseño A). La página con botón (C4) la sirve el
  //    FRONTEND en `https://tcghunt.mx/card-show/{confirm|cancel|unsubscribe}?token=…`; el backend solo
  //    conserva los POST en JSON (§CARDSHOW.2/.6, DESV-CS-2). Un GET a esas rutas ⇒ 404 (ruta inexistente).

  // ── POST confirm/cancel/unsubscribe: ejecuta el cambio (un solo uso) ──────────────────────────
  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('confirm')
  async confirm(
    @Body(new StrictBodyPipe(LinkActionDto)) dto: Record<string, unknown>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<unknown> {
    const d = await this.throttle.hitConfirm(ipThrottleKey(req.ip));
    if (!d.allowed) return this.deny(res, d.retryAfterSeconds);
    const result: ConfirmResult = await this.service.confirm((dto as unknown as LinkActionDto).token);
    if (result.outcome === 'occupied') {
      return { ok: false, message: 'Este Player ID ya está preinscrito ese día' };
    }
    // ⭐M-88 (§CARDSHOW.12): `days` es ADITIVO (torneo «los dos días»); solo viaja si el servicio lo pobló.
    // El frontend lo usa para nombrar sábado Y domingo; el shape existente (`{ ok, state }`) no cambia.
    return result.days ? { ok: true, state: result.state, days: result.days } : { ok: true, state: result.state };
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('cancel')
  async cancel(
    @Body(new StrictBodyPipe(LinkActionDto)) dto: Record<string, unknown>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ ok: true } | undefined> {
    const d = await this.throttle.hitConfirm(ipThrottleKey(req.ip));
    if (!d.allowed) return this.deny(res, d.retryAfterSeconds);
    await this.service.cancel((dto as unknown as LinkActionDto).token);
    return { ok: true };
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('unsubscribe')
  async unsubscribe(
    @Body(new StrictBodyPipe(LinkActionDto)) dto: Record<string, unknown>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ ok: true } | undefined> {
    const d = await this.throttle.hitConfirm(ipThrottleKey(req.ip));
    if (!d.allowed) return this.deny(res, d.retryAfterSeconds);
    await this.service.unsubscribe((dto as unknown as LinkActionDto).token);
    return { ok: true };
  }

  // RFC 8058: el destino de `List-Unsubscribe-Post` recibe un cuerpo FIJO `List-Unsubscribe=One-Click`
  // (`x-www-form-urlencoded`) SIN token ⇒ el token de un solo uso viaja en el QUERY (§CARDSHOW.2/.6,
  // DESV-CS-1). ⛔ No se parsea el cuerpo con `LinkActionDto` ni se exige JSON. Silencioso/idempotente.
  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('unsubscribe-oneclick')
  async unsubscribeOneClick(@Query('token') token: string | undefined): Promise<{ ok: true }> {
    await this.service.unsubscribeOneClick(token ?? '');
    return { ok: true };
  }

  // ── Webhook de Resend (C6) ────────────────────────────────────────────────────────────────────
  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('webhooks/resend')
  async resendWebhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('svix-id') svixId: string,
    @Headers('svix-timestamp') svixTs: string,
    @Headers('svix-signature') svixSig: string,
  ): Promise<{ ok: true }> {
    const raw = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body ?? {});
    const ok = this.webhook.verifySignature(raw, { id: svixId, timestamp: svixTs, signature: svixSig });
    if (!ok) throw BusinessException.badRequest('VALIDATION_ERROR', 'invalid webhook signature');
    const type = typeof (req.body as { type?: unknown })?.type === 'string' ? (req.body as { type: string }).type : '';
    // CS-RT-1: el mismo `svix-id` ya verificado se usa para deduplicar el conteo (idempotencia).
    await this.service.handleWebhook(type, svixId);
    // §CARDSHOW-EVENTOS E2: rebote DURO ⇒ el buzón queda fuera de los avisos (supresión). Blando/transitorio ⇒ nada.
    if (type === 'email.bounced') {
      const data = (req.body as { data?: { to?: unknown; bounce?: { type?: unknown } } })?.data;
      const permanent = typeof data?.bounce?.type === 'string' && data.bounce.type.toLowerCase() === 'permanent';
      if (permanent && Array.isArray(data?.to)) {
        for (const to of data.to.slice(0, 20)) if (typeof to === 'string') await this.notices.suppressBouncedMailbox(to).catch(() => undefined);
      }
    }
    return { ok: true };
  }

  // ── Contador de clics (§CARDSHOW.13) ──────────────────────────────────────────────────────────
  @Public()
  @Get('ir/:destino')
  async redirect(@Param('destino') destino: string, @Query('mesa') mesa: string | undefined, @Res() res: Response): Promise<void> {
    const mesaN = mesa ? parseInt(mesa, 10) : undefined;
    await this.service.recordClick(destino, Number.isFinite(mesaN) ? mesaN : undefined);
    // ⛔ sin cookie. Redirección a un ancla de la propia landing (⛔ no open-redirect a un destino arbitrario).
    res.status(HttpStatus.FOUND).redirect(`/card-show#${encodeURIComponent(destino)}`);
  }

  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('click')
  async click(@Body(new StrictBodyPipe(ClickDto)) dto: Record<string, unknown>): Promise<void> {
    const c = dto as unknown as ClickDto;
    await this.service.recordClick(c.destino, c.mesa, c.utmSource, c.utmContent);
  }

  // ── helpers ───────────────────────────────────────────────────────────────────────────────────

  /** 429 con `Retry-After` entero ≥ 1 (la petición rechazada ⛔ no crea fila ni manda correo). */
  private deny(res: Response, retryAfterSeconds: number): undefined {
    res.setHeader('Retry-After', String(Math.max(1, retryAfterSeconds)));
    throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'rate limited', { retryAfterSeconds });
  }
}
