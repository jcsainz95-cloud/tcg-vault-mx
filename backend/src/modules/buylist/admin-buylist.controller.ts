import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { MoneyOut } from '../../common/decorators/money-out.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { parseAdminListFilters } from '../../common/admin-list-filters';
import { BuylistService, parseDeclineAcceptedBody, DecisionContext } from './buylist.service';
import { AuditService } from '../audit/audit.service';
import { BusinessException } from '../../common/business.exception';
import { isUUID } from 'class-validator';
import {
  AdminPickupAddressDto,
  ConfirmShipmentDto,
  ConvertAllDto,
  ReviseItemPriceDto,
  ConvertToInventoryDto,
  DeclineDto,
  GuideCancellationDoneDto,
  GuideDto,
  ItemDecisionDto,
  ReceiveRequestDto,
  OfferCancelDto,
  OfferDto,
  PaySpeiDto,
  PayCreditDto,
  RejectedItemsQueryDto,
  RejectRequestDto,
} from './dto/buylist.dto';

/**
 * M5 — Buylist admin. vault_operator hasta verificación; super_admin pago SPEI.
 * API_CONTRACT §M5.
 */
@Controller('admin/buylist')
@Roles(Role.vault_operator, Role.super_admin)
export class AdminBuylistController {
  constructor(
    private readonly buylist: BuylistService,
    private readonly audit: AuditService,
  ) {}

  /**
   * v1.25-buylist-orders-pagination (§M5): paginación server-side + filtros para la pestaña
   * «Cerradas». Params NUEVOS (`q`, `from`, `to`, `minCents`, `maxCents`) TODOS opcionales; omitirlos
   * = comportamiento de HOY. `status` pasa a aceptar CSV (`pagada,rechazada,abandonada`). Validación
   * (paginación/fecha/monto/`q`) → 400 VALIDATION_ERROR vía `parseAdminListFilters`; token de `status`
   * inválido → 400 en el servicio (`details.invalidStatus`). `pageSize` default 20 (máx 100).
   */
  @Get()
  list(
    @Query('status') status?: string,
    @Query('userId') userId?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('q') q?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('minCents') minCents?: string,
    @Query('maxCents') maxCents?: string,
    // v1.51.8 · **BL-18** (§M5, D12/criterio 129) — `live?` estaba **declarado en el contrato y
    // ausente del código**. Es la contraparte server-side de `isTerminal`: mientras faltaba, la
    // pestaña «Cerradas» tenía que mandar un CSV **enumerando los cuatro terminales**.
    @Query('live') live?: string,
    // v1.51.1 · D31 — `awaitingGuide`: la vista del pendiente NUESTRO (una `aceptada` sin guía no
    // corre reloj y no expira nunca, así que sin esta vista se queda quieta para siempre).
    @Query('awaitingGuide') awaitingGuide?: string,
    // ⚠️ v1.51.20 · **I1** (§M5, v1.51.9) — `offerReissueAlert` era el TERCER parámetro
    // declarado-y-ausente: se aceptaba y **devolvía el superconjunto**, que es peor que ignorarlo
    // con un error — la cola parecía filtrada y no lo estaba. Sin él, la alerta anti-bucle obliga a
    // paginar la cola entera para encontrar las tres filas que importan (lección de **P-5**).
    @Query('offerReissueAlert') offerReissueAlert?: string,
    // 💰 rev BSD-1.3 punto 4 — las guías de ENTRADA atascadas (clase L, se intersecta; solo `true` filtra).
    @Query('inboundLabelAlert') inboundLabelAlert?: string,
  ) {
    const f = parseAdminListFilters({ page, pageSize, q, from, to, minCents, maxCents });
    return this.buylist.adminList(status, f.page, f.pageSize, userId, {
      q: f.q,
      dateRange: f.dateRange,
      centsRange: f.centsRange,
      // Solo los DOS valores explícitos filtran; cualquier otra cosa (incluido omitirlo) deja el
      // listado EXACTAMENTE como estaba. Mismo criterio y mismo precedente que `guest`/`needsManual`
      // en `GET /admin/orders`: un query param mal escrito **no puede** convertir una cola de
      // trabajo en un 400 — el modo seguro de un filtro ausente es «no filtrar», no «fallar».
      live: live === 'true' ? true : live === 'false' ? false : undefined,
      // Mismo parsing tri-estado ratificado (v1.51.9 D) que `live`, `guest` y `needsManual`.
      awaitingGuide:
        awaitingGuide === 'true' ? true : awaitingGuide === 'false' ? false : undefined,
      // Mismo parsing tri-estado. El contrato solo declara `=true`; `=false` llega al servicio y
      // éste lo trata como «sin filtro», igual que `awaitingGuide`.
      offerReissueAlert:
        offerReissueAlert === 'true' ? true : offerReissueAlert === 'false' ? false : undefined,
      inboundLabelAlert:
        inboundLabelAlert === 'true' ? true : inboundLabelAlert === 'false' ? false : undefined,
    });
  }

  /**
   * v1.18-buylist-rejects (§M5): pestaña «Rechazadas» — listado paginado TRANSVERSAL de ítems
   * `itemStatus='rechazada'` con seller, carta, motivo y plazos derivados; orden `rejectedAt` desc.
   * Mismo guard de roles que el resto de M5 (vault_operator/super_admin, heredado de la clase).
   * DECLARADO ANTES de `@Get(':id')` para que la ruta literal no la capture el parámetro.
   * Paginación inválida → 400 VALIDATION_ERROR (DTO).
   */
  @Get('rejected-items')
  rejectedItems(@Query() query: RejectedItemsQueryDto) {
    return this.buylist.adminRejectedItems(query.page ?? 1, query.pageSize ?? 20, query.userId);
  }

  // ======================= v1.51 · LAS CUATRO COLAS DEL CICLO (§M5) =======================
  // ⚠️⚠️ **TODAS LAS RUTAS LITERALES VAN AQUÍ, ANTES DE `@Get(':id')`, Y ESO NO ES ESTILO.**
  // Nest resuelve **por orden de declaración**: `@Get(':id')` casa con CUALQUIER segmento único, así
  // que una literal de un solo segmento declarada después **es inalcanzable** — el handler de detalle
  // se la come y responde `404 NOT_FOUND` (la solicitud `live-sellers` no existe).
  //
  // **BL-28 (v1.51.20) — esto pasó de verdad y estuvo vivo:** `live-sellers` y
  // `pending-shipment-confirmation` estaban **después** de `@Get(':id')` y devolvían **404** en
  // producción, tumbando los criterios 129/130 y 156 con el frontend ya llamándolas. Las de **dos**
  // segmentos (`offers/…`, `guides/…`) se salvaban por accidente de forma, no por diseño. Peor: dos
  // comentarios **afirmaban** que la declaración iba antes de `@Get(':id')`, y era **falso** — *un
  // comentario que promete una propiedad que el código no tiene es peor que no tener comentario,
  // porque el siguiente lector deja de comprobarla.*
  //
  // ⇒ **Las cuatro se agrupan aquí, juntas, encima del detalle.** Si añades otra cola: **va en este
  // bloque**, no debajo.
  /**
   * v1.51 (D24, criterios 143/147) — **cola de ofertas por autorizar** (`super_admin` la trabaja; la
   * lectura la comparte el back-office).
   *
   * ⚠️ **Estas filas se mueren solas:** la `cotizada` que sostiene la oferta caduca a los 7 días
   * hábiles y el barrido **anula la oferta**, así que autorizar después devuelve `409`. Por eso
   * `caducityAt` viaja en la fila.
   */
  @Get('offers/pending-authorization')
  pendingOfferAuthorization(@Query('page') page = '1', @Query('pageSize') pageSize = '20') {
    const f = parseAdminListFilters({ page, pageSize });
    return this.buylist.adminPendingOfferAuthorization(f.page, f.pageSize);
  }

  /**
   * v1.51 (D12, criterios 129/130) — **«la lista de gente a la que le debemos una respuesta»**:
   * vendedores con solicitudes **vivas**, cuántas, la más antigua y su **teléfono**, para poder
   * llamar sin abrir la ficha. «Viva» = todo lo que **NO** es terminal, **por exclusión**.
   * ⚠️ El teléfono es back-office por rol y **prohibido en toda superficie pública**.
   */
  @Get('live-sellers')
  liveSellers(@Query('page') page = '1', @Query('pageSize') pageSize = '20') {
    const f = parseAdminListFilters({ page, pageSize });
    return this.buylist.adminLiveSellers(f.page, f.pageSize);
  }

  /**
   * v1.51 (criterio 156) — cola **«por confirmar envío»**: el vendedor ya cumplió y el pendiente es
   * NUESTRO. `alert` es derivado; **no expira, no cancela, no mueve nada.**
   *
   * ⚠️ v1.51.20 · **BL-28** — este docblock estaba **suelto**, pegado varias rutas más arriba, y
   * afirmaba *«Ruta literal declarada ANTES de `@Get(':id')`»* cuando la ruta estaba **60 líneas
   * DESPUÉS**: la afirmación era falsa y el endpoint devolvía **404** (lo capturaba `:id`). Ahora el
   * comentario está donde dice estar, y el bloque entero está donde el comentario promete.
   */
  @Get('pending-shipment-confirmation')
  pendingShipmentConfirmation(
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('onlyAlerts') onlyAlerts?: string,
  ) {
    const f = parseAdminListFilters({ page, pageSize });
    // Tri-estado ratificado (v1.51.9 D): solo `'true'`/`'false'` filtran; cualquier otra cosa no
    // filtra y NO falla — un query param mal escrito no puede convertir una cola de trabajo en 400.
    return this.buylist.adminPendingShipmentConfirmation(
      f.page,
      f.pageSize,
      onlyAlerts === 'true' ? true : undefined,
    );
  }

  /**
   * v1.51 (D22, criterio 139) — cola **«cancelar guía no usada»**. *Una etiqueta comprada y olvidada
   * es dinero tirado que nadie ve.* **NO desaparece sola:** sale únicamente por
   * `POST :id/guide/cancellation-done`.
   */
  @Get('guides/pending-cancellation')
  pendingGuideCancellation(@Query('page') page = '1', @Query('pageSize') pageSize = '20') {
    const f = parseAdminListFilters({ page, pageSize });
    return this.buylist.adminPendingGuideCancellation(f.page, f.pageSize);
  }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() user?: { id: string; role: Role }) {
    // 💰 rev BSD-1: el actor solo decide `inboundShipment.labelAlert.canRelease` (súper-admin).
    return this.buylist.adminGet(id, user);
  }

  /**
   * v1.51 (M-46, D6 · API_CONTRACT §M5 · criterios 115/116/117/144/153) — **la MESA DE DECISIÓN**.
   * Por línea: qué pidió vender, cuánto se cotizó, el precio derivado por la **curva vigente**, la
   * **posición con sus cuatro sumandos** y una **sugerencia que NUNCA bloquea** y que dice qué regla
   * disparó. Roles heredados de la clase (`vault_operator`/`super_admin`) ⇒ `403` fuera de ellos.
   *
   * **`requiresAuthorization` depende del ACTOR** (D24: el tope es del operador, no de la solicitud),
   * por eso el usuario baja al servicio.
   *
   * ⚠️ **NO se audita** (ARCHITECTURE §4.39, tabla de auditoría): *«la mesa decide qué comprar, no
   * cómo nos hemos portado»*. Es una LECTURA; lo que se audita es la **emisión** de la oferta. Sin
   * `@MoneyOut`: no sale dinero, se previsualiza.
   */
  @Get(':id/decision-table')
  decisionTable(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    return this.buylist.adminDecisionTable(id, user);
  }

  /**
   * Reveal on-demand de la CLABE COMPLETA (18 dígitos) para copiarla a la banca al hacer
   * el SPEI. SOLO `super_admin` (@MoneyOut) y AUDITADO en AuditLog (quién/cuándo/qué
   * solicitud). Es el ÚNICO endpoint que devuelve la CLABE en claro; el resto enmascara.
   * Solicitud de contrato al arquitecto (ver docs/BACKEND_NOTES.md).
   */
  @Get(':id/reveal-clabe')
  @Roles(Role.super_admin)
  @MoneyOut()
  async revealClabe(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    const res = await this.buylist.revealClabe(id);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.reveal_clabe',
      entityType: 'SellRequest',
      entityId: id,
    });
    return res;
  }

  /**
   * v1.51 (D1/D2/D13/D24/D26, criterios 143/147/148) — **EMITIR (o PREPARAR) la oferta.**
   *
   * ⚠️ **DOS CÓDIGOS DE ÉXITO DISTINTOS, y la diferencia es la que importa:** dentro del tope del
   * operador ⇒ **`200`** y **sale el correo**; por encima ⇒ **`202`**, `offerState =
   * pending_authorization`, **el correo NO se manda** y la solicitud **sigue `cotizada`**. *Una
   * oferta que espera autorización no existe para el vendedor.* El `202` **es un estado real, no un
   * error**: el operador puede prepararla; lo que no puede es que salga sola.
   *
   * El código se fija con `@Res({ passthrough: true })` porque **depende del resultado**, no de la
   * ruta: `@HttpCode` es estático y aquí mentiría en la mitad de los casos.
   *
   * **NO lleva `@MoneyOut`**: no sale dinero: se COMPROMETE. El SPEI sigue siendo del súper-admin.
   * Auditado `buylist.offer.send` (o `buylist.offer.prepare` cuando queda esperando), más un
   * `buylist.offer.override` **por línea** con quién / derivado / fijado a mano / por qué.
   */
  @Post(':id/offer')
  async offer(
    @Param('id') id: string,
    @Body() dto: OfferDto,
    @CurrentUser() user: { id: string; role: Role },
    @Res({ passthrough: true }) res: Response,
  ) {
    const { response, audit } = await this.buylist.adminOffer(id, user, dto.lines);
    res.status(audit.requiresAuthorization ? HttpStatus.ACCEPTED : HttpStatus.OK);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      // El nombre distingue los dos desenlaces: «se preparó» no es «se envió», y la bitácora tiene
      // que poder contestar cuál fue sin releer montos.
      action: audit.requiresAuthorization ? 'buylist.offer.prepare' : 'buylist.offer.send',
      entityType: 'SellRequest',
      entityId: id,
      after: {
        grossCents: audit.grossCents,
        shippingFeeCents: audit.shippingFeeCents,
        netCents: audit.netCents,
        // El dial vigente AL EMITIR: la pregunta «¿por qué se permitió esta oferta?» es de
        // auditoría, no de cálculo — por eso el piso NO lleva columna congelada.
        minimumOfferNetCents: audit.minimumOfferNetCents,
        operatorCapCents: audit.operatorCapCents,
        requiresAuthorization: audit.requiresAuthorization,
        buyLineCount: audit.buyLineCount,
        skipLineCount: audit.skipLineCount,
      },
    });
    // Un asiento POR LÍNEA con override (§4.39h): sin él, un número puesto a mano sería una cifra
    // huérfana y el criterio 148 no sería verificable.
    for (const o of audit.overrides) {
      await this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'buylist.offer.override',
        entityType: 'SellRequestItem',
        entityId: o.itemId,
        after: {
          derivedPriceCents: o.derivedPriceCents,
          offeredPriceCents: o.offeredPriceCents,
          reason: o.reason,
        },
      });
    }
    return response;
  }

  /**
   * v1.51 (D24, criterios 143/147) — **`super_admin`**: autoriza **LO GUARDADO** y **manda el
   * correo**. No acepta líneas ni montos: aceptar cambios aquí convertiría la autorización en una
   * segunda edición y el «quién preparó / quién autorizó» dejaría de significar nada.
   * La bitácora registra los dos **por separado** (criterio 147).
   */
  @Post(':id/offer/authorize')
  @HttpCode(HttpStatus.OK) // v1.57 · §M5-C (BL-37): opera sobre una solicitud EXISTENTE ⇒ 200, no 201.
  @Roles(Role.super_admin)
  async offerAuthorize(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    const { response } = await this.buylist.adminOfferAuthorize(id, user);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.offer.authorize',
      entityType: 'SellRequest',
      entityId: id,
      after: {
        offerGrossCents: response.offerGrossCents,
        offerNetCents: response.offerNetCents,
        offerAcceptDeadlineAt: response.offerAcceptDeadlineAt,
      },
    });
    return response;
  }

  /**
   * v1.51 (criterio 145, D38) — **la ÚNICA vía para corregir una oferta equivocada.** No existe
   * «corregir un número» sobre una oferta que el vendedor ya tiene en su bandeja: se **cancela y se
   * emite otra**.
   *
   * La oferta anterior **sobrevive íntegra en la bitácora** (`before` completo) — que es lo que
   * `PROJECT.md` exige y lo que hace revisable la corrección.
   */
  @Post(':id/offer/cancel')
  @HttpCode(HttpStatus.OK) // v1.57 · §M5-C (BL-37): opera sobre una solicitud EXISTENTE ⇒ 200, no 201.
  async offerCancel(
    @Param('id') id: string,
    @Body() dto: OfferCancelDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    const { response, audit } = await this.buylist.adminOfferCancel(id, user, dto.reason);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.offer.cancel',
      entityType: 'SellRequest',
      entityId: id,
      before: audit.before,
      // `wasSent` es el discriminador de los TRES efectos de D38 (reloj, conteo y correo 5): queda
      // en la bitácora para que se pueda auditar cuál de las dos ramas corrió.
      after: { wasSent: audit.wasSent, reason: audit.reason },
    });
    return response;
  }

  /**
   * v1.51 (D19/D21/D22, criterios 122/123/137) — **capturar la guía.** Congela el plazo de envío la
   * PRIMERA vez; una re-captura corrige el número **sin mover la fecha ya comunicada** (criterio
   * 157). Auditado `buylist.tracking.capture`.
   */
  @Post(':id/guide')
  @HttpCode(HttpStatus.OK) // v1.57 · §M5-C (BL-37): opera sobre una solicitud EXISTENTE ⇒ 200, no 201.
  async guide(
    @Param('id') id: string,
    @Body() dto: GuideDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    const res = await this.buylist.adminGuide(id, dto.carrier, dto.trackingNumber);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.tracking.capture',
      entityType: 'SellRequest',
      entityId: id,
      after: {
        carrier: res.shipmentCarrier,
        trackingNumber: res.shipmentTrackingNumber,
        shipDeadlineAt: res.shipDeadlineAt,
      },
    });
    return res;
  }

  /**
   * v1.51 (D20, criterios 114/122/138) — **LO ÚNICO que mueve a `en_transito`.**
   *
   * Ni la compra de la guía ni el «ya lo mandé» del vendedor mueven este estado por sí solos: el
   * primero es papel y el segundo es **su palabra, todavía sin confirmar**.
   * `guideMissing` va a la bitácora **sin bloquear**: si el paquete llegó sin guía capturada, negar
   * la confirmación no devuelve el paquete — pero el caso queda contado (fail-visible).
   */
  @Post(':id/confirm-shipment')
  @HttpCode(HttpStatus.OK) // v1.57 · §M5-C (BL-37): opera sobre una solicitud EXISTENTE ⇒ 200, no 201.
  async confirmShipment(
    @Param('id') id: string,
    @Body() dto: ConfirmShipmentDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    const { response, audit } = await this.buylist.adminConfirmShipment(
      id,
      user,
      dto.guideActualCostCents,
    );
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.shipment.confirm',
      entityType: 'SellRequest',
      entityId: id,
      after: {
        guideMissing: audit.guideMissing,
        guideActualCostCents: audit.guideActualCostCents ?? null,
      },
    });
    return response;
  }

  /**
   * v1.51.1 (D22) — cierra la tarea y **captura el costo REAL de la etiqueta que murió sin usarse**.
   * Es el único momento en que se conoce: `0` si la paquetería la reembolsó, el importe si no.
   * ⚠️ **No toca `payoutNetCents`**: es reporte, no pago.
   */
  @Post(':id/guide/cancellation-done')
  @HttpCode(HttpStatus.OK) // v1.57 · §M5-C (BL-37): opera sobre una solicitud EXISTENTE ⇒ 200, no 201.
  async guideCancellationDone(
    @Param('id') id: string,
    @Body() dto: GuideCancellationDoneDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    const res = await this.buylist.adminGuideCancellationDone(id, user, dto.guideActualCostCents);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.guide.cancellation_done',
      entityType: 'SellRequest',
      entityId: id,
      after: { note: dto.note, guideActualCostCents: dto.guideActualCostCents ?? null },
    });
    return res;
  }

  /**
   * v1.51.3 (D39) — **«declinar ahora»**: cierra hoy una solicitud que no vamos a ofertar, en vez de
   * dejar al vendedor esperando siete días a que un cron diga lo que el operador ya sabe.
   *
   * **Mismo desenlace que la regla 7 del barrido** (`expirada`/`no_offer`, **mismo correo 4**); la
   * única diferencia es `declinedBy`. **No es dinero saliente ⇒ sin `@MoneyOut`.**
   * ⚠️ El `reason` es **INTERNO**: va a la bitácora y **jamás** al correo — el 4 tiene prohibido
   * explicar por qué no ofertamos.
   */
  /**
   * v1.51.4 (**BL-13**, §4.39t) — **corregir la dirección de origen DESPUÉS de la guía.**
   *
   * Existe porque el remedio que quedaba **acusaba al vendedor**: sin esta ruta, un typo NUESTRO en
   * la etiqueta solo se «arreglaba» dejando vencer el plazo de envío, y eso le manda el correo de
   * *«aceptaste y el paquete no salió»*.
   *
   * **No es dinero saliente ⇒ sin `@MoneyOut`.** ⚠️ **Auditado SIN PII**: en `before`/`after` van
   * **solo los `addressId`**, nunca el domicilio — misma norma que la ruta de cliente.
   */
  @Patch(':id/pickup-address')
  async pickupAddress(
    @Param('id') id: string,
    @Body() dto: AdminPickupAddressDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    // ⭐ BSD-1.4 punto 10: el actor sale de `@CurrentUser`, ⛔ nunca del cuerpo (SEC-A1: el DTO solo admite `addressId`).
    const { auditAddressIds, ...res } = await this.buylist.adminUpdatePickupAddress(id, dto.addressId, user.id);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.pickup_address.admin_update',
      entityType: 'SellRequest',
      entityId: id,
      // ⚠️ SOLO los ids. Un domicilio en la bitácora es PII que nadie va a purgar.
      before: { addressId: auditAddressIds.before },
      after: { addressId: auditAddressIds.after, guideReissued: res.guideCancellationPendingAt != null },
    });
    return res;
  }

  @Post(':id/decline')
  @HttpCode(HttpStatus.OK) // v1.57 · §M5-C (BL-37): opera sobre una solicitud EXISTENTE ⇒ 200, no 201.
  async decline(
    @Param('id') id: string,
    @Body() dto: DeclineDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    const res = await this.buylist.adminDecline(id, user);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.request.decline',
      entityType: 'SellRequest',
      entityId: id,
      after: { reason: dto.reason },
    });
    return res;
  }

  /**
   * 💰 rev BSD-1 · **«Declinar» en «Aceptada»** (API_CONTRACT §BSD.6). `vault_operator`/`super_admin`; ⛔ no `@MoneyOut` (no
   * saca dinero: a lo sumo devuelve saldo de Skydropx al cancelar la guía). `{ reason }` OBLIGATORIO, 3–500 tras `trim`
   * (`400 VALIDATION_ERROR {field:'reason'}`), INTERNO: va a la bitácora y ⛔ nunca al correo ni a un DTO de cliente.
   * Se audita DESPUÉS del éxito (un `409` no deja bitácora de un cierre que no ocurrió).
   */
  @Post(':id/decline-accepted')
  @HttpCode(HttpStatus.OK)
  async declineAccepted(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    const { reason } = parseDeclineAcceptedBody(body);
    const res = await this.buylist.adminDeclineAccepted(id, user);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.request.decline_accepted',
      entityType: 'SellRequest',
      entityId: id,
      after: { reason, expiredReason: 'not_continued' },
    });
    return res;
  }

  /**
   * §BUYLIST-PERSONA — marcar / quitar «entrega en persona» (solo el panel; el vendedor no tiene endpoint). `super_admin` siempre;
   * `vault_operator` solo con bruto ≤ su tope de ofertas (`403 OVER_OPERATOR_CAP`). La bitácora (`buylist.persona.mark|unmark`) la escribe
   * el servicio DENTRO de la transacción del cambio (una fila por cambio real; repetir ⇒ 200 sin fila).
   */
  @Put(':id/in-person')
  @HttpCode(HttpStatus.OK)
  async markInPerson(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    return this.buylist.adminMarkInPerson(id, user);
  }

  @Delete(':id/in-person')
  @HttpCode(HttpStatus.OK)
  async unmarkInPerson(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    return this.buylist.adminUnmarkInPerson(id, user);
  }

  /**
   * ⚠️ v1.56 (§M5 `receive`/`verify`, punto 4) — **`200`, NO el `201` del default de `POST` de Nest.**
   *
   * El contrato **nunca declaró `201`** para estos dos: era el default del decorador. Ningún verbo de
   * transición hermano lo usa (`confirm-shipment`, `declare-shipped`, `offer-response`, `reject`:
   * todos `200`), y sobre todo **la repetición idempotente no puede ser honestamente un `201`** — no
   * crea nada, devuelve un hecho ya registrado.
   *
   * Aquí `@HttpCode` **sí** es correcto (a diferencia de `POST :id/offer`, que fija el código por
   * `@Res` porque **depende del resultado**): estos dos responden `200` en **los dos** caminos de
   * éxito —transición e idempotente—, así que el código es propiedad de la RUTA, no del resultado.
   * El `409` de la guarda de §M5-T lo emite la excepción, que gana sobre `@HttpCode`.
   *
   * ⚠️ **La bitácora se escribe SOLO si el servicio no lanzó.** Sobre una fila terminal/cerrada el
   * `409` sale de `receive()`/`verify()` **antes** de este `audit.log`, así que un intento rechazado
   * **no deja un `buylist.receive` en la bitácora afirmando una recepción que no ocurrió**. *La
   * bitácora del ciclo registra hechos, no intentos* — el registro de intentos bloqueados es de
   * `MoneyOutGuard`, y ése es otro control con otro propósito.
   */
  @Post(':id/receive')
  @HttpCode(HttpStatus.OK)
  async receive(@Param('id') id: string, @Body() dto: ReceiveRequestDto, @CurrentUser() user: { id: string; role: Role }) {
    // §BUYLIST-ES F3 §4.1: `items[]` OPCIONAL con lo recibido por línea; sin él, la recepción de siempre.
    const res = await this.buylist.receive(id, dto?.items, { actorId: user.id, actorRole: user.role, receivedVia: dto?.receivedVia, idChecked: dto?.idChecked });
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.receive',
      entityType: 'SellRequest',
      entityId: id,
    });
    return res;
  }

  /** v1.56 (§M5 punto 4): `200` por el mismo motivo que `receive`. Ver el bloque de arriba. */
  @Post(':id/verify')
  @HttpCode(HttpStatus.OK)
  async verify(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    const res = await this.buylist.verify(id);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.verify',
      entityType: 'SellRequest',
      entityId: id,
    });
    return res;
  }

  /**
   * v1.24-buylist-request-reject (§M5, §4.18g): botón «Rechazar solicitud» — cierre EXPLÍCITO de una
   * solicitud a terminal `rechazada`+`closedAt`. Roles heredados de la clase (vault_operator/
   * super_admin); NO es dinero saliente → SIN @MoneyOut. Auditado `action: 'buylist.reject'` (el
   * `reason?` interno, NO PII, va en `after`). Ruta literal `:id/reject` (POST) sin colisión con las
   * demás. Cierra SÓLO si todos los ítems ya están `rechazada`; si no → 422; terminal distinto → 409.
   * Idempotente: ya `rechazada` → 200 sin re-auditar como cambio (`transitioned=false`).
   */
  @Post(':id/reject')
  @HttpCode(HttpStatus.OK) // v1.57 · §M5-C (BL-37): opera sobre una solicitud EXISTENTE ⇒ 200, no 201.
  async reject(
    @Param('id') id: string,
    @Body() dto: RejectRequestDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    // `dto.reason` es SOLO material de auditoría (abajo): el servicio no lo persiste ni lo usa.
    const { request, transitioned } = await this.buylist.rejectRequest(id);
    // Idempotencia: no se re-audita como cambio si la solicitud ya estaba `rechazada`.
    if (transitioned) {
      await this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'buylist.reject',
        entityType: 'SellRequest',
        entityId: id,
        // Motivo interno del cierre a nivel solicitud (NO PII); ausente si no se envió.
        after: { reason: dto.reason },
      });
    }
    return request;
  }

  /**
   * v1.82 · **PNL-4** — `POST /admin/buylist/:id/reject-items` (`API_CONTRACT §PNL.4`): varias cartas de una
   * solicitud en `verificacion`, un motivo, **todo o nada**, **un** correo; si quedan todas rechazadas la
   * solicitud se cierra sola. Roles de la clase (operador+), ⛔ sin `@MoneyOut` (no es dinero saliente).
   * Cuerpo CRUDO: el servicio lo valida entero para dar `400 {field, rule}` (`parseRejectItemsBody`).
   * La bitácora `buylist.items_rejected` se escribe SOLO si el servicio no lanzó (registra hechos).
   */
  @Post(':id/reject-items')
  @HttpCode(HttpStatus.OK)
  async rejectItems(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    const { items, requestClosed, itemIds, reason, reasonCode } = await this.buylist.rejectItems(id, body);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.items_rejected',
      entityType: 'SellRequest',
      entityId: id,
      after: { itemIds, reason, reasonCode, requestClosed },
    });
    return { items, requestClosed };
  }

  @Patch('items/:itemId/decision')
  async decision(
    @Param('itemId') itemId: string,
    @Body() dto: ItemDecisionDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    // v1.18-buylist-rejects: `reason` obligatorio con reject (DTO valida 3–500 → 400); para
    // approve/adjust se ignora (no se persiste ni se audita).
    // §BUYLIST-FLUJO F2b: `reject` exige causa estructurada; sin ella ⇒ 400 VALIDATION_ERROR `details.field='reasonCode'`.
    if (dto.decision === 'reject' && !dto.reasonCode) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'reasonCode is required for decision "reject"', {
        field: 'reasonCode',
      });
    }
    const ctx: DecisionContext = { actor: user, expectedApprovedCents: dto.expectedApprovedCents, expectedRequestGrossCents: dto.expectedRequestGrossCents, expectedRevisionProposedAt: dto.expectedRevisionProposedAt };
    const res = await this.buylist.itemDecision(
      itemId,
      dto.decision,
      dto.approvedPriceCents,
      dto.reason,
      dto.decision === 'reject' ? dto.reasonCode : undefined,
      dto.decision === 'reject' ? undefined : { receivedLanguage: dto.receivedLanguage, receivedProductId: dto.receivedProductId },
      ctx,
    );
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: `buylist.item.${dto.decision}`,
      entityType: 'SellRequestItem',
      entityId: itemId,
      // El motivo del rechazo va al AuditLog en `after` (§M5); no contiene PII (texto del operador).
      after:
        dto.decision === 'reject'
          ? { reason: dto.reason, reasonCode: dto.reasonCode }
          : // §MESA-ALZA: las claves las pone el servidor con lo GUARDADO.
            { ...ctx.after },
    });
    return res;
  }

  /** §BUYLIST-FLUJO F2c: vista previa del neto de una baja (solo lectura: sin escritura, auditoria ni correo). */
  @Get('items/:itemId/revise-price/preview')
  previewRevise(@Param('itemId') itemId: string, @Query('revisedPriceCents') raw?: string) {
    // Formato estricto (anexo §3): solo digitos decimales, 1–9. `1e3`/`1.5`/`+5`/`-5`/` 5`/`0x10` ⇒ 400 con `details.field`.
    if (typeof raw !== 'string' || !/^\d{1,9}$/.test(raw)) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'revisedPriceCents must be 1–9 decimal digits', { field: 'revisedPriceCents' });
    }
    return this.buylist.previewRevisedPayout(itemId, Number(raw));
  }

  /** §BUYLIST-FLUJO F2c: propone bajar el precio de una linea (con el «si» del vendedor); correo C3. */
  @Post('items/:itemId/revise-price')
  @HttpCode(HttpStatus.OK)
  async revisePrice(
    @Param('itemId') itemId: string,
    @Body() dto: ReviseItemPriceDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    const ctx: { after?: { revisedPriceCents: number | null; reasonCode: string | null } } = {};
    const res = await this.buylist.reviseItemPrice(itemId, dto, user, ctx);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.item.revise_price',
      entityType: 'SellRequestItem',
      entityId: itemId,
      after: {
        // §MESA-ALZA regla 12: lo que quedó en la línea (p. ej. `version_mismatch` en la salida a mano), no lo enviado.
        ...ctx.after,
        // §MESA-VERSION regla 5: la bitácora suma lo recibido que se envió.
        ...(dto.receivedLanguage !== undefined ? { receivedLanguage: dto.receivedLanguage } : {}),
        ...(dto.receivedProductId !== undefined ? { receivedProductId: dto.receivedProductId } : {}),
      },
    });
    return res;
  }

  /** §BUYLIST-FLUJO F2c: atajo opcional «Entregada» de una carta no aceptada (el sistema no depende de el). */
  @Post('items/:itemId/pickup-done')
  @HttpCode(HttpStatus.OK)
  async pickupDone(@Param('itemId') itemId: string, @CurrentUser() user: { id: string; role: Role }) {
    const res = await this.buylist.markPickupDone(itemId, user.id);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.item.pickup_done',
      entityType: 'SellRequestItem',
      entityId: itemId,
      after: { pickupDoneAt: res.pickup?.doneAt ?? null },
    });
    return res;
  }

  @Post('items/:itemId/convert-to-inventory')
  @HttpCode(HttpStatus.OK) // v1.57 · §M5-C (BL-37): opera sobre una solicitud EXISTENTE ⇒ 200, no 201.
  async convert(
    @Param('itemId') itemId: string,
    // v1.51.18 (fase 8, §4.39m.3): `locationId` OPCIONAL — se ofrece, no se exige. Body vacío `{}`
    // sigue siendo válido, así que el llamador de hoy no se rompe.
    @Body() dto: ConvertToInventoryDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    const res = await this.buylist.convertToInventory(itemId, user.id, dto?.locationId);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.convert_to_inventory',
      entityType: 'SellRequestItem',
      entityId: itemId,
      after: res,
    });
    return res;
  }

  /** §BUYLIST-FLUJO F2a: alta de todas las lineas aprobadas, con ubicacion opcional; exito parcial por linea. */
  @Post(':id/convert-all')
  @HttpCode(HttpStatus.OK)
  async convertAll(
    @Param('id') id: string,
    @Body() dto: ConvertAllDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    // `locationId` que no sea uuid ⇒ 400 sin efectos (uuid inexistente sigue siendo 422 por linea/globales como hoy).
    if (dto?.locationId != null && !isUUID(dto.locationId)) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'locationId must be a uuid', { field: 'locationId' });
    }
    const res = await this.buylist.convertAll(id, user.id, dto?.locationId);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.convert_all',
      entityType: 'SellRequest',
      entityId: id,
      after: {
        locationId: dto?.locationId ?? null,
        converted: res.converted.length,
        skipped: res.skipped.length,
        failed: res.failed.length,
      },
    });
    return res;
  }

  @Post(':id/pay-spei')
  @HttpCode(HttpStatus.OK) // v1.57 · §M5-C (BL-37): opera sobre una solicitud EXISTENTE ⇒ 200, no 201.
  @MoneyOut()
  async paySpei(
    @Param('id') id: string,
    @Body() dto: PaySpeiDto,
    @CurrentUser() user: { id: string; role: Role },
    @Headers('idempotency-key') _idempotencyKey?: string,
  ) {
    const res = await this.buylist.paySpei(id, dto.speiReference, user.id, dto.expectedNetCents);
    // ⚠️ v1.57 · **SEC-B1** (`docs/SECURITY_NOTES.md` §6) — **SE AUDITA LA REFERENCIA EFECTIVA, NO LA
    // INTENTADA.** Medido por seguridad: un segundo `pay-spei` sobre una fila ya `pagada` sale por el
    // corto-circuito idempotente **sin asentar nada**, y esto emitía igual un `sellrequest.pay_spei`
    // con la ref del body (`SPEI-BLUE-VERIFY-999`) mientras en BD seguía la primera
    // (`SPEI-DOUBLESPEND-777`). *Cero impacto de dinero, pero la bitácora afirmaba una liquidación que
    // nunca ocurrió* — y una bitácora de dinero que registra referencias fantasma es exactamente la
    // que no sirve el día que hay que reconstruir qué se pagó.
    //
    // **La forma: se dice la verdad completa, no se calla el intento.** Sale la ref que quedó en la
    // fila y, cuando difiere de la del body, se marca `applied: false` con la intentada al lado — el
    // intento sí ocurrió y borrarlo sería el error simétrico. Contraste con `receive`/`verify`, que
    // auditan **después** de pasar su guarda (el `409` lanza antes del `audit.log`): aquí no se puede
    // hacer lo mismo porque la salida idempotente es un `200` legítimo, no un rechazo.
    const applied = res.speiReference === dto.speiReference;
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'sellrequest.pay_spei',
      entityType: 'SellRequest',
      entityId: id,
      after: {
        speiReference: res.speiReference,
        ...(applied ? {} : { applied: false, attemptedSpeiReference: dto.speiReference }),
      },
    });
    return res;
  }

  /** §CREDITO-TIENDA §6 — **super_admin** (dinero): abona el crédito de quien eligió `store_credit`. */
  @Post(':id/pay-credit')
  @HttpCode(HttpStatus.OK)
  @MoneyOut()
  async payCredit(@Param('id') id: string, @Body() dto: PayCreditDto, @CurrentUser() user: { id: string; role: Role }) {
    const { dto: res, applied } = await this.buylist.payCredit(id, user.id, dto.expectedNetCents);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'sellrequest.pay_credit',
      entityType: 'SellRequest',
      entityId: id,
      // Un replay no abonó nada: la bitácora lo dice.
      after: { creditCents: res.payout?.netCents ?? null, ...(applied ? {} : { applied: false }) },
    });
    return res;
  }
}
