import { Body, Controller, Delete, Get, Header, HttpCode, Logger, Param, Patch, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ShipmentsService } from './shipments.service';
import { AuditService } from '../audit/audit.service';
import { TrackingDto, UpdateStatusDto } from './dto/shipments.dto';
import { ShipmentPrepService } from './shipment-prep.service';
import { ShipmentAddressService } from './shipment-address.service';
import { ShipmentQuoteService } from './label-quote.service';
import { ShipmentLabelService } from './label-purchase.service';
import { ShipmentLabelCancelService } from './label-cancel.service';
import { ShipmentLabelRecoveryService } from './label-recovery.service';
import { ShipmentLabelPdfService } from './label-pdf.service';
import { MoneyOut } from '../../common/decorators/money-out.decorator';
import { ShipmentDepartureService } from './departure.service';
import { ShipmentTrackingPollJob } from './tracking-poll.job';
import { PrismaService } from '../../prisma/prisma.service';
import { SpendAlertsService } from '../spend-alerts/spend-alerts.service';
import { SpendMailService } from '../spend-alerts/spend-mail.service';
import { ShipmentThrottlerGuard } from './shipment-throttler.guard';

/**
 * M4 — Retiros / envíos (vault_operator+). API_CONTRACT §M4.
 */
@Controller('admin/shipments')
@Roles(Role.vault_operator, Role.super_admin)
export class AdminShipmentsController {
  constructor(
    private readonly shipments: ShipmentsService,
    private readonly audit: AuditService,
    private readonly prep: ShipmentPrepService,
    private readonly address: ShipmentAddressService,
    private readonly quotes: ShipmentQuoteService,
    private readonly labels: ShipmentLabelService,
    private readonly labelCancel: ShipmentLabelCancelService,
    private readonly labelRecovery: ShipmentLabelRecoveryService,
    private readonly labelPdfs: ShipmentLabelPdfService,
    private readonly departure: ShipmentDepartureService,
    private readonly trackingPoll: ShipmentTrackingPollJob,
    private readonly spendAlerts: SpendAlertsService,
    private readonly spendMail: SpendMailService,
    private readonly prisma: PrismaService,
  ) {}

  private readonly logger = new Logger(AdminShipmentsController.name);

  @Get()
  list(
    @Query('status') status?: string,
    @Query('userId') userId?: string,
    // v1.21-guest-checkout (§M4): `vault_withdrawal` | `guest_direct_ship`.
    @Query('kind') kind?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    // ⭐ v1.80 (§M4-SHIP.10): búsqueda `q` (gramática de §M3).
    @Query('q') q?: string,
    // ⭐ v1.80.12.12 (§19.31.10 pieza 1): `?labelSource=` (E), `?alert=` (L, `true`), `?folio=` (S-GAS-2, `^ENV-\d{6,}$`).
    @Query('labelSource') labelSource?: string,
    @Query('alert') alert?: string,
    @Query('folio') folio?: string,
    // §ENVIOS-ARCHIVO: `active` (default) | `archived` | `all`.
    @Query('view') view?: string,
    @CurrentUser() user?: { id: string; role: Role },
  ) {
    return this.shipments.adminList(
      status,
      Math.max(1, parseInt(page, 10) || 1),
      Math.min(100, Math.max(1, parseInt(pageSize, 10) || 20)),
      userId,
      kind,
      q,
      user?.role,
      { labelSource, alert, folio, view },
    );
  }

  /**
   * ⭐ v1.80 (§M4-SHIP.11) — el contador DERIVADO de «Pedidos por preparar» (sondeo de 60 s de la pantalla).
   * `manualRefundsPending` solo para `super_admin` (`null` al operador).
   */
  @Header('Cache-Control', 'no-store')
  @Get('picking-list/summary')
  summary(@CurrentUser() user: { id: string; role: Role }) {
    return this.prep.summary(user.role);
  }

  /**
   * «Pedidos a preparar» (API_CONTRACT §M4-PREP, v1.78). **Misma ruta, mismo guard**: lo único que
   * cambió es el DTO proyectado (lista plana de piezas → hoja de trabajo agrupada por pedido).
   *
   * `?date=` se conserva tal cual. `?destination=vault|ship` es nuevo y OPCIONAL: ausente ⇒ ambas
   * cubetas; fuera de dominio ⇒ `400` (§0-Q, lo impone `parseEnumFilter` en el servicio).
   */
  /**
   * ⭐ **`S-M4P-B` (seguridad, BAJA) — `Cache-Control: no-store`.**
   *
   * Esta respuesta transporta, por cada pedido en preparación, el **nombre del cliente y su
   * domicilio COMPLETO** (`shipTo`, 9 campos con la calle). El precedente lo fijó el propio rol
   * seguridad para respuestas **menos** densas que ésta —`admin.controller.ts`, textual: *«ni en el
   * disco del navegador»*— y el contrato ya lo exige para `orders/guest/track`.
   *
   * **Por qué BAJA y no más:** el `Authorization: Bearer` excluye a las cachés **compartidas** (una
   * respuesta con `Authorization` no es cacheable por un intermediario sin `public`), así que el
   * residual es el **disco del navegador del operador** — una terminal de tienda, a menudo
   * compartida por turno. ⛔ No es motivo para omitirlo: *el coste es una cabecera y el beneficio es
   * que la PII de los clientes no sobreviva al turno en un disco que nadie audita.*
   */
  @Header('Cache-Control', 'no-store')
  @Get('picking-list')
  pickingList(@Query('date') date?: string, @Query('destination') destination?: string, @Query('fulfillment') fulfillment?: string) {
    return this.shipments.pickingList(date, destination, fulfillment);
  }

  /**
   * ⭐ D2d (§M4-SHIP.19.9, S-GAS-1) — «Salida de hoy»: lo que está por salir con guía de Skydropx, agrupado por paquetería.
   * `?date=YYYY-MM-DD` (default: hoy MX). ⛔ Sin precios, sin teléfonos, sin dirección completa. Declarada ANTES de `:id`.
   */
  @Header('Cache-Control', 'no-store')
  @Get('departure')
  departureBoard(@Query('date') date?: string) {
    return this.departure.board(date);
  }

  /** ⭐ D2d (§M4-SHIP.19.9) — «salieron»: el lote marca `enviado` (el mismo cuerpo que el sondeo; AV-5 al ganador). */
  @Post('departed')
  @HttpCode(200)
  departed(@Body() body: unknown, @CurrentUser() user: { id: string; role: Role }) {
    return this.departure.departed(body, user);
  }

  /**
   * ⭐ D2d (§M4-SHIP.19.10) — «Actualizar rastreo» (operador+): el MISMO cuerpo que `shipment-tracking-poll {shipmentId}`;
   * `6/min` POR ENVÍO; responde el `AdminShipmentDTO`. Con `shipping_provider='off'` ⇒ `404 FEATURE_DISABLED`.
   */
  @Post(':id/refresh-tracking')
  @HttpCode(200)
  @UseGuards(ShipmentThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  async refreshTracking(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    await this.shipments.assertOutboundRoute(id);
    await this.trackingPoll.refreshOne(id);
    return this.shipments.adminGet(id, user, (actor, shipmentId) => this.labels.labelOptionsFor(actor, shipmentId));
  }

  /**
   * 🔒 ⭐ v1.80.12.12 (§M4-SHIP.19.8 + §19.18.5 + §19.31.5 (3)) — la etiqueta POR PROXY (operador+, `@Roles` de la clase).
   * ⛔ Nunca redirige a `labelUrl`. `inline`, `private, no-store`; bitácora `shipment.label_printed` solo si se sirvió.
   */
  @Get(':id/label.pdf')
  async labelPdf(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }, @Res() res: Response) {
    const pdf = await this.labelPdfs.labelPdf(id, user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${pdf.filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Length', String(pdf.body.length));
    res.send(pdf.body);
  }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    // ⭐💰 v1.81 D2c: el detalle gana `labelOptions` calculado PARA el actor (§19.19.7) y las alertas de guía (§19.20.2).
    return this.shipments.adminGet(id, user, (actor, shipmentId) => this.labels.labelOptionsFor(actor, shipmentId));
  }

  /** ⭐ v1.80 (§M4-SHIP.5) — palomear / marcar faltante (con motivo) / deshacer UNA carta de un envío. */
  @Patch(':id/prep-items/:shipmentItemId')
  async markItem(
    @Param('id') id: string,
    @Param('shipmentItemId') shipmentItemId: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    await this.shipments.assertOutboundRoute(id);
    return this.prep.markItem(id, shipmentItemId, body, user);
  }

  /**
   * 💰 v1.86⟨accesorios⟩ (§AC.9, §AC.19.5) — palomear / marcar faltante (cantidad y motivo) / deshacer UN renglón de
   * accesorio de un envío directo. Res `200 {changed, line, preparation}`. ⛔ Cero dinero y cero existencias.
   */
  @Patch(':id/prep-accessory-lines/:lineId')
  async markAccessoryLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    await this.shipments.assertOutboundRoute(id);
    return this.prep.markAccessoryLine(id, lineId, body, user);
  }

  /** 💰 §BOVEDA-WA-ACC (2.6, BWA-23/25) — palomear / deshacer UN accesorio de un RETIRO de bóveda. `missing` ⇒ la línea queda `offered` y el retiro sigue. */
  @Patch(':id/vault-accessory-lines/:lineId')
  async markVaultAccessoryLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    await this.shipments.assertOutboundRoute(id);
    return this.prep.markVaultAccessoryLine(id, lineId, body, user);
  }

  /**
   * 💰 §BOVEDA-WA-ACC (2.6, BWA-26/27) — reembolsar el faltante ofrecido de una línea de retiro. `@MoneyOut()` + `super_admin` (el operador
   * recibe `403 MONEY_OUT_FORBIDDEN` auditado). `201` la primera vez, `200` el reintento o el segundo clic (mismo reembolso, cero filas nuevas).
   */
  @Post(':id/vault-accessory-lines/:lineId/refund-missing')
  @MoneyOut()
  async refundVaultAccessoryMissing(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string; role: Role },
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.shipments.assertOutboundRoute(id);
    const r = await this.prep.refundVaultAccessoryMissing(id, lineId, body, user);
    res.status(r.created ? 201 : 200);
    return { refunds: r.refunds, missingRefund: r.missingRefund };
  }

  /** 💰 ⭐ v1.80 (§M4-SHIP.5) — dar por preparado (y reembolsar lo que falta / abrir casos en un retiro). */
  @Post(':id/prepared')
  @HttpCode(200)
  async prepare(@Param('id') id: string, @Body() body: unknown, @CurrentUser() user: { id: string; role: Role }) {
    await this.shipments.assertOutboundRoute(id);
    return this.prep.prepare(id, body, user);
  }

  /** ⭐ v1.80 (§M4-SHIP.5) — deshacer «preparado» (🔒 v1.80.5: en un retiro reclama lo que un reembolso total cerró). */
  @Delete(':id/prepared')
  @HttpCode(200)
  async unprepare(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    await this.shipments.assertOutboundRoute(id);
    return this.prep.unprepare(id, user);
  }

  /**
   * 💰 ⭐ v1.80.12 (§M4-SHIP.19.20.1) — corregir TODA la dirección del envío (operador+, con Skydropx encendido o
   * apagado). Solo el snapshot del envío; CAS sobre `addressVersion`; bitácora `shipment.address_corrected`.
   */
  @Put(':id/address')
  @HttpCode(200)
  correctAddress(@Param('id') id: string, @Body() body: unknown, @CurrentUser() user: { id: string; role: Role }) {
    return this.address.correct(id, body, user);
  }

  /**
   * 💰 ⭐ v1.81 D2b (§M4-SHIP.19.6 + §19.19.4/.5) — cotizar desde la ventana «Capturar guía» (operador+). Solo inserta la
   * cotización; ⛔ no escribe el envío; ⛔ no pasa por la puerta de compra (solo exige `shipping_provider='skydropx'`).
   */
  @Post(':id/quote')
  @HttpCode(200)
  quote(@Param('id') id: string, @Body() body: unknown, @CurrentUser() user: { id: string; role: Role }) {
    return this.quotes.quote(id, body, user);
  }

  /** ⭐ v1.81 D2b — la cotización vigente (en plazo y de la dirección vigente, §19.20.1) o `404`. */
  @Header('Cache-Control', 'no-store')
  @Get(':id/quote')
  currentQuote(@Param('id') id: string) {
    return this.quotes.current(id);
  }

  /**
   * 💰🔒 ⭐ v1.81 D2c (§M4-SHIP.19.7 con §19.18.3, §19.19.7/.8, §19.20, §19.26–§19.30) — comprar la guía con la tarifa
   * elegida. Operador+ por la ruta; la PUERTA (dial `shipping_label_purchase` + rol con conjunto explícito + env) va en el
   * servicio, antes del reclamo.
   */
  @Post(':id/label')
  @HttpCode(200)
  label(@Param('id') id: string, @Body() body: unknown, @CurrentUser() user: { id: string; role: Role }) {
    return this.labels.purchase(id, body, user);
  }

  /**
   * 💰 ⭐ v1.81 D2c (§M4-SHIP.19.8) — cancelar la guía para re-emitirla (operador+, antes de que la recojan). ⛔ No mira el
   * dial de compra ni `shipping_provider` (es de seguridad sobre una guía ya comprada, SEC-SDX-12). ⛔ Sin `AV-6`.
   */
  @Post(':id/label/cancel')
  @HttpCode(200)
  cancelLabel(@Param('id') id: string, @Body() body: unknown, @CurrentUser() user: { id: string; role: Role }) {
    return this.labelCancel.cancel(id, body, user);
  }

  /**
   * 💰🔒 ⭐ v1.81 D2c (§M4-SHIP.19.18.4 con §19.26.3 y §19.27.6) — liberar un reclamo sin id: SOLO `super_admin`
   * (`@MoneyOut()`: el operador recibe `403 MONEY_OUT_FORBIDDEN` auditado; P-SDX-REL sigue en (a)). Busca antes de liberar.
   */
  @Post(':id/label/release')
  @HttpCode(200)
  @MoneyOut()
  @Roles(Role.super_admin)
  releaseLabel(@Param('id') id: string, @Body() body: unknown, @CurrentUser() user: { id: string; role: Role }) {
    return this.labelRecovery.release(id, body, user);
  }

  /** ⭐💰 §PERSONA — «Entregado en persona» (staff): `picking` preparado y sin guía ⇒ `entregado`/`in_person`. Idempotente. */
  @Post(':id/delivered-in-person')
  @HttpCode(200)
  async deliveredInPerson(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    await this.shipments.assertOutboundRoute(id);
    const { row, won, feeChargedCents, orderId, folio, deliveredAt, isDirectShip } = await this.shipments.deliverInPerson(id, user);
    if (won) {
      // AG-25 (DECISIONES §PERSONA punto 7): POST-COMMIT, solo el ganador, con flete cobrado > 0; `raise` es no-op si quien marca
      // es el dueño (PERSON_ALERT_KINDS). Best-effort: un fallo se registra y ⛔ no revierte la entrega. ⛔ Sin datos del cliente.
      if (feeChargedCents > 0) {
        try {
          const res = await this.spendAlerts.raise(
            this.prisma,
            { kind: 'in_person_with_fee', severity: 'immediate', dedupKey: `ag25:${id}`, subjectUserId: user.id, shipmentRequestId: id, orderId, amountCents: feeChargedCents, facts: { shippingFeeChargedCents: feeChargedCents, folio, actorUserId: user.id, deliveredAt: deliveredAt ? deliveredAt.toISOString() : null, fulfillment: isDirectShip ? 'direct_ship' : 'vault_withdrawal' } },
            new Date(),
          );
          if (res?.created) await this.spendMail.dispatchImmediate(res.id);
        } catch (e) {
          this.logger.error(`AG-25 (${id}) no se pudo registrar: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    return row;
  }

  @Patch(':id/status')
  async status(
    @Param('id') id: string,
    @Body() dto: UpdateStatusDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    await this.shipments.assertOutboundRoute(id);
    const res = await this.shipments.updateStatus(id, dto.to);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'shipment.status',
      entityType: 'ShipmentRequest',
      entityId: id,
      after: { to: dto.to },
    });
    return res;
  }

  /** §BOVEDA-LAK 4.5 (BLK-13..16) — «Cancelar retiro» (operador+): un `pickup_lak` en `solicitado|picking` (BLK-13b). Sin dinero; idempotente (la auditoría se escribe solo al ganar). */
  @Post(':id/cancel-pickup')
  @HttpCode(200)
  async cancelPickup(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    const { won, ...res } = await this.shipments.cancelPickup(id, { staff: true });
    if (won) await this.audit.log({ actorUserId: user.id, actorRole: user.role, action: 'shipment.cancel_pickup', entityType: 'ShipmentRequest', entityId: id, after: { to: 'cancelado' } });
    return res;
  }

  @Post(':id/tracking')
  async tracking(
    @Param('id') id: string,
    @Body() dto: TrackingDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    await this.shipments.assertOutboundRoute(id);
    const res = await this.shipments.setTracking(
      id,
      dto.carrier,
      dto.trackingNumber,
      dto.shippingCostCents,
      // ⭐ §M10-IVA.8: el IVA acreditable de la factura del carrier, CONGELADO al capturar.
      dto.shippingCostIvaCents,
    );
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'shipment.tracking',
      entityType: 'ShipmentRequest',
      entityId: id,
      after: {
        carrier: dto.carrier,
        trackingNumber: dto.trackingNumber,
        shippingCostCents: res.shippingCostCents,
        // La bitácora registra el crédito capturado junto al bruto: son el mismo hecho y la resta
        // del P&L no se puede auditar viendo solo uno de los dos.
        shippingCostIvaCents: res.shippingCostIvaCents,
      },
    });
    // §RASTREO-GUIAS-FUERA §7: el aviso al guardar (p. ej. paquetería no reconocida) ya viaja en esta respuesta.
    return { ...res, externalTracking: await this.shipments.externalTrackingFor(id) };
  }
}
