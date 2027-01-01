import { customerOrderOf } from './order-customer-mirror';
import { OrderMirrorService, withMirror } from './order-mirror.service';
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
import { MeasurementService } from '../measurement/measurement.service';
import { mergeOriginColumns } from '../../common/visit-origin';
import { retryAfterOf } from '../discounts/discounts.service';

/**
 * 💰 §BOVEDA-WA-ACC (2.1, BWA-5) — la compra CON CUENTA (siempre a bóveda) acepta `accessoryLines` y `deckPulls`
 * (antes `422 ACCESSORIES_REQUIRE_DIRECT_SHIP`, §AC.5). Invitado: sigue sin bóveda (`422 VAULT_REQUIRES_ACCOUNT`).
 * «Recoger en persona» (`fulfillment:'pickup_lak'`) sigue siendo solo de compra a domicilio.
 */
const accessoriesOf = (dto: { accessoryLines?: QuoteDto['accessoryLines']; deckPulls?: QuoteDto['deckPulls'] }) => ({
  ...((dto.accessoryLines?.length ?? 0) > 0 ? { accessoryLines: dto.accessoryLines } : {}),
  ...((dto.deckPulls?.length ?? 0) > 0 ? { deckPulls: dto.deckPulls } : {}),
});

@Controller()
@Roles(Role.customer, Role.vault_operator, Role.super_admin)
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly claims: OrderClaimService,
    // v1.102⟨mkt-fase2⟩ (§MKT.H.2): `@Optional()` por las pruebas que construyen el controller a mano.
    @Optional() private readonly measurement?: MeasurementService,
    // §BOVEDA-WA-ACC_4: el espejo del pedido. ⛔ SIN `@Optional()` (ESP-R3-2): si la inyección falla, la app no arranca;
    // el `?` es solo de TIPO para las pruebas que construyen el controller a mano, y `get` FALLA CERRADO sin él.
    private readonly mirror?: OrderMirrorService,
  ) {}

  @RequirePhone()
  @RequireName()
  @Post('checkout/quote')
  @HttpCode(200)
  async quote(@CurrentUser('id') userId: string, @Body() dto: QuoteDto, @Ip() ip?: string) {
    const res = await this.quoteCart(userId, dto, ip);
    // 💰 §CREDITO-TIENDA §6: `storeCredit` sobre la cotización ya armada (⛔ no cambia ningún importe suyo).
    // (La guarda es por los dobles de las pruebas que construyen el controller con un servicio a medias.)
    if (!this.orders.withStoreCredit) return res;
    return this.orders.withStoreCredit(res, userId, { useStoreCredit: dto.useStoreCredit === true, withCode: !!dto.discountCode?.trim() });
  }

  private quoteCart(userId: string, dto: QuoteDto, ip?: string) {
    // v1.68.1 (§4-R.5): el quote conoce la reserva PROPIA del cliente (por `userId`).
    // 💰 v1.110 (§DSC.6): `discountCode` opcional; sin él (y sin accesorios), la llamada de hoy (I-1).
    const acc = accessoriesOf(dto);
    if (dto.discountCode === undefined && Object.keys(acc).length === 0) return this.orders.quote(dto.inventoryItemIds, userId);
    return this.orders.quote(dto.inventoryItemIds, userId, { ...(dto.discountCode !== undefined ? { discountCode: dto.discountCode, ip } : {}), ...acc });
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
    // H2 (money-safety): en rutas de dinero el header `Idempotency-Key` del cliente se IGNORA;
    // la clave se deriva SIEMPRE en el servidor (`pi-order-<id>`, en `attachPaymentIntent`).
    // v1.102⟨mkt-fase2⟩ (§MKT.H.2): `prepare` es puro y nunca lanza; con el modo apagado devuelve «nada».
    const m = this.measurement?.prepare(dto.measurement);
    // §ORIGEN-VISITA: independiente de `measurement`; saneador puro, nunca lanza.
    const cols = mergeOriginColumns(m?.columns, dto.visitOrigin);
    // 💰 v1.110 (§DSC.6): `discountCode` opcional; sin él, la llamada de hoy (I-1). `429` ⇒ cabecera `Retry-After`.
    const acc = accessoriesOf(dto);
    const credit = dto.useStoreCredit ? { useStoreCredit: true, expectedCreditCents: dto.expectedCreditCents } : {};
    const result = await (dto.discountCode === undefined && dto.paymentMethod === undefined && dto.fulfillment === undefined && Object.keys(acc).length === 0 && !dto.useStoreCredit
      ? this.orders.createSession(userId, dto.inventoryItemIds, dto.billingProfileId, cols)
      : this.orders.createSession(userId, dto.inventoryItemIds, dto.billingProfileId, cols, { discountCode: dto.discountCode, ip, paymentMethod: dto.paymentMethod, fulfillment: dto.fulfillment, ...acc, ...credit })
    ).catch((e: unknown) => {
      const retryAfter = retryAfterOf(e);
      if (retryAfter !== null) res.setHeader('Retry-After', String(retryAfter));
      throw e;
    });
    // Post-commit; `afterCreate` nunca lanza. En el REUSO se conserva lo que la orden ya tenía.
    if (!result.reused) await this.measurement?.afterCreate({ orderId: result.orderId }, m);
    // 💰 §CREDITO-TIENDA §2.1: 100 % crédito ⇒ se liquida tras el commit (y DESPUÉS del contexto de medición). Si falla, lo
    // liquida el barrido `store-credit-sweep`.
    if (result.storeCredit?.cardCents === 0) await this.orders.settleStoreCreditOrder(result.orderId);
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
  async get(@CurrentUser('id') userId: string, @Param('orderId') orderId: string) {
    // §BOVEDA-WA-ACC_4 (ESPEJO): lista blanca campo por campo; lo no clasificado como `client` no sale (default = excluido).
    const detail = await this.orders.getOrder(userId, orderId); // 404 si es ajeno (BWA-76)
    // Falla cerrado: sin espejo no hay cuerpo (ni el detalle crudo con `submitted`).
    if (!this.mirror) throw new Error('OrderMirrorService no inyectado: GET /orders/:id falla cerrado');
    return customerOrderOf(withMirror(detail, await this.mirror.forOrder(orderId)));
  }

  @Post('orders/:orderId/request-invoice')
  @HttpCode(200)
  requestInvoice(@CurrentUser('id') userId: string, @Param('orderId') orderId: string) {
    return this.orders.requestInvoice(userId, orderId);
  }
}
