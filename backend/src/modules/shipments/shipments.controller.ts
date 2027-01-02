import { Body, Controller, Get, Headers, HttpCode, Ip, Param, Post, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { retryAfterOf } from '../discounts/discounts.service';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequirePhone } from '../../common/decorators/require-phone.decorator';
import { RequireName } from '../../common/decorators/require-name.decorator';
import { RequireEmailVerified } from '../../common/decorators/require-email-verified.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ShipmentsService } from './shipments.service';
import { CreateShipmentDto, ShipmentQuoteDto } from './dto/shipments.dto';

@Controller('shipments')
@Roles(Role.customer, Role.vault_operator, Role.super_admin)
export class ShipmentsController {
  constructor(private readonly shipments: ShipmentsService) {}

  @Post('quote')
  @HttpCode(200)
  quote(@CurrentUser('id') userId: string, @Body() dto: ShipmentQuoteDto, @Ip() ip?: string) {
    // 💰 v1.110 (§DSC.8): sin `discountCode`, la llamada de hoy (I-1).
    const accessories = dto.accessories ?? [];
    // §BOVEDA-LAK (2.1): `fulfillment` solo viaja si llegó; sin él, la llamada de hoy.
    const fulfillment = dto.fulfillment !== undefined ? { fulfillment: dto.fulfillment } : {};
    if (dto.discountCode === undefined && accessories.length === 0 && dto.fulfillment === undefined) return this.shipments.quote(userId, dto.inventoryItemIds, dto.addressId);
    return this.shipments.quote(userId, dto.inventoryItemIds, dto.addressId, { ...(dto.discountCode !== undefined ? { discountCode: dto.discountCode, ip } : {}), accessories, ...fulfillment });
  }

  // v1.5: retirar/enviar es acción sensible → requiere emailVerified (el `quote` no se bloquea).
  @RequireEmailVerified()
  @RequirePhone()
  @RequireName()
  @Post()
  @HttpCode(201)
  create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateShipmentDto,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Res({ passthrough: true }) res?: Response,
    @Ip() ip?: string,
  ) {
    // 💰 v1.110 (§DSC.8): sin `discountCode`, la llamada de hoy (I-1); `429` ⇒ cabecera `Retry-After`.
    const accessories = dto.accessories ?? [];
    const fulfillment = dto.fulfillment !== undefined ? { fulfillment: dto.fulfillment } : {};
    if (dto.discountCode === undefined && accessories.length === 0 && dto.fulfillment === undefined) return this.shipments.create(userId, dto.inventoryItemIds, dto.addressId, idempotencyKey);
    return this.shipments
      .create(userId, dto.inventoryItemIds, dto.addressId, idempotencyKey, { ...(dto.discountCode !== undefined ? { discountCode: dto.discountCode, ip } : {}), accessories, ...fulfillment })
      .catch((e: unknown) => {
        const retryAfter = retryAfterOf(e);
        if (retryAfter !== null) res?.setHeader('Retry-After', String(retryAfter));
        throw e;
      });
  }

  /** §RETIRO-PAGO §1 — reanudar el cobro de un retiro sin pagar (mismo PaymentIntent, monto congelado; sin body). */
  @Post(':id/payment')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  payment(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.shipments.resumePayment(userId, id);
  }

  /**
   * El DUEÑO cancela su retiro: `pickup_lak` en `solicitado|picking` (§BOVEDA-LAK 4.5) o envío sin pagar (§RETIRO-PAGO §2).
   * Idempotente; ajeno ⇒ 404 SHIPMENT_NOT_FOUND.
   */
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.shipments.cancelMine(userId, id);
  }

  @Get()
  list(@CurrentUser('id') userId: string) {
    return this.shipments.listMine(userId);
  }

  @Get(':id')
  get(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.shipments.getMine(userId, id);
  }
}
