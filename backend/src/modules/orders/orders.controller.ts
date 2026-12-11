import { Body, Controller, Get, HttpCode, Ip, Optional, Param, Post, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequirePhone } from '../../common/decorators/require-phone.decorator';
import { RequireName } from '../../common/decorators/require-name.decorator';
import { RequireEmailVerified } from '../../common/decorators/require-email-verified.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { OrdersService } from './orders.service';
import { OrderClaimService } from './order-claim.service';
import { QuoteDto, SessionDto } from './dto/orders.dto';
import { ClaimOrdersDto } from './dto/guest-checkout.dto';
import { BusinessException } from '../../common/business.exception';
import { MeasurementService } from '../measurement/measurement.service';
import { mergeOriginColumns } from '../../common/visit-origin';
import { retryAfterOf } from '../discounts/discounts.service';

/**
 * 💰 v1.86⟨accesorios⟩ (§AC.5, criterio 749, `D-AC-1`): con sesión NO se compran accesorios, energías ni paquete (F3:
 * solo invitado con envío a domicilio). `accessoryLines` o `deckPulls` no vacíos ⇒ `422 ACCESSORIES_REQUIRE_DIRECT_SHIP`
 * ANTES de tocar el servicio: ⛔ ni pedido, ni apartado, ni PaymentIntent. ⛔ Se rechazan, no se ignoran.
 */
function rejectAccessoriesWithAccount(dto: { accessoryLines?: unknown[]; deckPulls?: unknown[] }): void {
  if ((dto.accessoryLines?.length ?? 0) > 0 || (dto.deckPulls?.length ?? 0) > 0) {
    throw BusinessException.validation(
      'ACCESSORIES_REQUIRE_DIRECT_SHIP',
      'Accessories and energy bundles are sold to guests with direct shipping only.',
    );
  }
}

@Controller()
@Roles(Role.customer, Role.vault_operator, Role.super_admin)
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly claims: OrderClaimService,
    // v1.102⟨mkt-fase2⟩ (§MKT.H.2): `@Optional()` por las pruebas que construyen el controller a mano.
    @Optional() private readonly measurement?: MeasurementService,
  ) {}

  @RequirePhone()
  @RequireName()
  @Post('checkout/quote')
  @HttpCode(200)
  quote(@CurrentUser('id') userId: string, @Body() dto: QuoteDto, @Ip() ip?: string) {
    rejectAccessoriesWithAccount(dto);
    // v1.68.1 (§4-R.5): el quote conoce la reserva PROPIA del cliente (por `userId`).
    // 💰 v1.110 (§DSC.6): `discountCode` opcional; sin él, la llamada de hoy (I-1).
    if (dto.discountCode === undefined) return this.orders.quote(dto.inventoryItemIds, userId);
    return this.orders.quote(dto.inventoryItemIds, userId, { discountCode: dto.discountCode, ip });
  }

  // v1.117 (§CTA.5, D-CTA-2): comprar YA NO exige correo verificado (la cuenta nacida con solo el correo paga en la misma
  // sesión, criterios 969/976); sigue exigiendo que la cuenta TENGA correo (`403 ACCOUNT_WITHOUT_EMAIL`, STF-28).
  // v1.68 (§4-R.2): el código DEPENDE del resultado — `201` (orden nueva, con o sin sustitución) o
  // `200` (REUSO de la orden y el PaymentIntent propios). Se fija con `@Res({ passthrough: true })`.
  @RequireEmailVerified('present')
  @RequirePhone()
  @RequireName()
  @Post('checkout/session')
  async session(
    @CurrentUser('id') userId: string,
    @Body() dto: SessionDto,
    @Res({ passthrough: true }) res: Response,
    @Ip() ip?: string,
  ) {
    rejectAccessoriesWithAccount(dto);
    // H2 (money-safety): en rutas de dinero el header `Idempotency-Key` del cliente se IGNORA;
    // la clave se deriva SIEMPRE en el servidor (`pi-order-<id>`, en `attachPaymentIntent`).
    // v1.102⟨mkt-fase2⟩ (§MKT.H.2): `prepare` es puro y nunca lanza; con el modo apagado devuelve «nada».
    const m = this.measurement?.prepare(dto.measurement);
    // §ORIGEN-VISITA: independiente de `measurement`; saneador puro, nunca lanza.
    const cols = mergeOriginColumns(m?.columns, dto.visitOrigin);
    // 💰 v1.110 (§DSC.6): `discountCode` opcional; sin él, la llamada de hoy (I-1). `429` ⇒ cabecera `Retry-After`.
    const result = await (dto.discountCode === undefined && dto.paymentMethod === undefined && dto.fulfillment === undefined
      ? this.orders.createSession(userId, dto.inventoryItemIds, dto.billingProfileId, cols)
      : this.orders.createSession(userId, dto.inventoryItemIds, dto.billingProfileId, cols, { discountCode: dto.discountCode, ip, paymentMethod: dto.paymentMethod, fulfillment: dto.fulfillment })
    ).catch((e: unknown) => {
      const retryAfter = retryAfterOf(e);
      if (retryAfter !== null) res.setHeader('Retry-After', String(retryAfter));
      throw e;
    });
    // Post-commit; `afterCreate` nunca lanza. En el REUSO se conserva lo que la orden ya tenía.
    if (!result.reused) await this.measurement?.afterCreate({ orderId: result.orderId }, m);
    res.status(result.reused ? 200 : 201);
    return result;
  }

  @Get('orders')
  list(
    @CurrentUser('id') userId: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
  ) {
    return this.orders.listOrders(
      userId,
      Math.max(1, parseInt(page, 10) || 1),
      Math.min(100, Math.max(1, parseInt(pageSize, 10) || 20)),
    );
  }

  /**
   * v1.21-guest-checkout §4-G.9 — pedidos de invitado SIN reclamar con el correo VERIFICADO de la
   * sesión. OJO (nota de implementación de Nest): esta ruta DEBE declararse ANTES de
   * `@Get('orders/:orderId')`, o `claimable` se resolvería como un `orderId`.
   * No es un oráculo: solo habla del correo de quien pregunta; nunca acepta un correo como input.
   */
  @RequireEmailVerified()
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Get('orders/claimable')
  claimable(@CurrentUser('id') userId: string) {
    return this.claims.listClaimable(userId);
  }

  /**
   * §4-G.9 — reclamo EXPLÍCITO (nunca silencioso) y de una sola vez. Prueba de titularidad =
   * correo VERIFICADO (`@RequireEmailVerified` ⇒ 403 EMAIL_NOT_VERIFIED). Parcial-tolerante: un
   * pedido fallido no tumba los demás (HTTP 200 con `claimed` + `failed`). Auditado.
   */
  @RequireEmailVerified()
  @Throttle({ default: { ttl: 3_600_000, limit: 10 } })
  @Post('orders/claim')
  @HttpCode(200)
  claim(@CurrentUser() user: { id: string; role: Role }, @Body() dto: ClaimOrdersDto) {
    return this.claims.claim(user, dto.orderIds, new Date(), dto.phone);
  }

  @Get('orders/:orderId')
  get(@CurrentUser('id') userId: string, @Param('orderId') orderId: string) {
    return this.orders.getOrder(userId, orderId);
  }

  @Post('orders/:orderId/request-invoice')
  @HttpCode(200)
  requestInvoice(@CurrentUser('id') userId: string, @Param('orderId') orderId: string) {
    return this.orders.requestInvoice(userId, orderId);
  }
}
