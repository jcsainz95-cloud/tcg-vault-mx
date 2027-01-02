import { Body, Controller, Get, Header, HttpCode, Optional, Param, Patch, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequirePhone } from '../../common/decorators/require-phone.decorator';
import { RequireName } from '../../common/decorators/require-name.decorator';
import { RequireEmailVerified } from '../../common/decorators/require-email-verified.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { BuylistService } from './buylist.service';
import { AuditService } from '../audit/audit.service';
// v1.96⟨mkt-tienda⟩ (§MKT.D d4): conteo anónimo (día × cardId) del cotizador. ⛔ NO toca la cotización.
import { MarketingQuoteCounterService } from '../marketing/marketing-quote-counter.service';
// v1.102⟨mkt-fase2⟩ (§MKT.H.2/.6): consentimiento en la solicitud y `generate_lead` SOLO de servidor, post-commit.
import { MeasurementService } from '../measurement/measurement.service';
import { mergeOriginColumns } from '../../common/visit-origin';
import {
  BatchQuoteDto,
  CreateRequestDto,
  OfferResponseDto,
  PayoutMethodDto,
  PickupAddressDto,
  PickupChoiceDto,
  PublicQuoteDto,
  RespondDto,
  RevisionResponseDto,
} from './dto/buylist.dto';

@Controller('buylist')
export class BuylistController {
  constructor(
    private readonly buylist: BuylistService,
    // v1.51.3 (D36/D37): `PATCH …/pickup-address` se AUDITA (`buylist.pickup_address.update`), y la
    // bitácora la escribe el controller — misma disciplina que la ruta hermana de admin.
    private readonly audit: AuditService,
    // v1.96⟨mkt-tienda⟩ (§MKT.D d4): conteo anónimo del cotizador. Best-effort, fuera del dinero.
    private readonly quoteCounter: MarketingQuoteCounterService,
    // v1.102⟨mkt-fase2⟩: `@Optional()` por las pruebas que construyen el controller a mano.
    @Optional() private readonly measurement?: MeasurementService,
  ) {}


  // Rate-limit dedicado (60/min por IP) alineado con los controllers públicos hermanos
  // (`buylist-catalog.controller.ts`). El cotizador por-carta es anónimo (@Public) y READ-ONLY;
  // se acota para no depender solo del throttler global (300/min) — B-C1 (seguridad).
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Post('quote')
  @HttpCode(200)
  async quote(@Body() dto: PublicQuoteDto) {
    // 💰 La cotización es la MISMA de siempre (lógica de dinero intacta).
    const payload = await this.buylist.publicQuote(
      dto.cardId,
      dto.productType,
      dto.rawCondition,
      dto.finish,
      dto.productId,
      dto.language,
    );
    // d4 (§MKT.D): tras calcular, suma 1 al contador anónimo (día × cardId). SIN usuario, SIN IP.
    // Best-effort: `increment` nunca lanza ⇒ un fallo del contador no afecta a la cotización.
    await this.quoteCounter.increment(dto.cardId);
    // §FOTO-STOCK §7 (FS-18): solo `atCap` (sin existencias ni tope); la oferta no cambia.
    const atCap = (await this.buylist.atCapByCard([dto.cardId])).get(dto.cardId) ?? false;
    return { ...payload, atCap };
  }

  // v1.15 (§4.16b): batch quote — cotiza N cartas en 1 request (mata el fan-out FE-12). Público y
  // READ-ONLY como el quote por-carta (anónimo, no se bloquea por emailVerified). Errores por-ítem:
  // HTTP global 200; el cap 50 / vacío lo impone el DTO (400 VALIDATION_ERROR).
  // Rate-limit por IP de 30/min (§BUYLIST-429; antes 12): cada request amplifica hasta 50× el trabajo, así que el
  // techo es 30 × 50 = 1 500 ítems/min (2,5× el de B-C1, que eran 600). B-C1 (amplificación DoS anónima) sigue
  // cerrado por el tope de 50 ítems/lote (`BUYLIST_QUOTE_BATCH_MAX`, >50 ⇒ 400) y por este límite por IP.
  // Un set de ~380 ítems son ~8 lotes: a 12/min dos sets seguidos daban 429 en la pantalla pública de venta.
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Post('quote/batch')
  @HttpCode(200)
  async quoteBatch(@Body() dto: BatchQuoteDto) {
    const res = await this.buylist.batchQuote(dto.items);
    const caps = await this.buylist.atCapByCard(res.results.filter((r) => r.ok).map((r) => r.cardId));
    return { ...res, results: res.results.map((r) => (r.ok ? { ...r, atCap: caps.get(r.cardId) ?? false } : r)) };
  }

  // v1.28 (P-22, §6): vitrina pública «Top Bounties» — bounties ACTIVOS, orden precio desc, cap
  // 50, sin query params. READ-ONLY estricto (doctrina v1.12 de anónimos: no persiste, no escala
  // pendientes, no mueve dinero). Mismo rate-limit dedicado que el quote por-carta (60/min).
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('bounties')
  bounties() {
    return this.buylist.publicBounties();
  }

  /**
   * v1.51.4 (D43, §6 / ARCHITECTURE §4.39r) — **la política pública del cotizador: UN entero.**
   *
   * `public`, **READ-ONLY estricto** (misma doctrina que `/quote` y `/bounties`: no persiste, no
   * escala pendientes, no mueve dinero), sin query params y sin body. **Mismo throttle público**
   * (60/min por IP) que los otros dos anónimos de este controller.
   *
   * **`Cache-Control: public, max-age=300` es OBLIGATORIO por contrato**, no una optimización: el
   * mínimo **gatea un botón**, así que cuando el humano mueve el dial el storefront debe reflejarlo
   * *en lo que dura un café*. No es `no-store` porque es **un entero sin PII, idéntico para todos y
   * pedido en cada visita** — cacheable también en CDN, **sin `Vary` por sesión** y **sin variante
   * autenticada**. La rancidez está aceptada a ojos abiertos en las dos direcciones y **ninguna es
   * money-unsafe**: si el mínimo SUBE, el vendedor manda y recibe el `422` con el número correcto
   * (un viaje de más, con mensaje accionable); si BAJA, el botón queda apagado hasta 5 min a alguien
   * que ya califica (solo retrasa). **En ningún caso se crea una solicitud incorrecta**: la puerta
   * revalida siempre (criterio 132(b)).
   *
   * ⚠️ **Es un `GET` PROPIO y no un campo dentro de un `POST`, y las tres alternativas se
   * rechazaron por escrito (§4.39r.3):** en `POST /buylist/quote` el mismo número se repetiría **N
   * veces por render de la rejilla** y **un `POST` no se cachea**; en `quote/batch` sería peor —ese
   * endpoint cotiza **la rejilla que se está mirando, NO el carrito**, así que un total calculado
   * ahí sería *«una cifra de dinero correcta que describe otra cosa: la peor clase de bug, porque
   * cuadra»*—; y `GET /buylist/bounties` es una **vitrina** que puede quedar **vacía**, y la copia de
   * dinero del cotizador no puede depender de que haya bounties.
   *
   * ⚠️ **El nombre importa: JAMÁS `GET /config`.** `quote-policy` nombra **la categoría** (*las
   * reglas que gobiernan la cotización pública*), no su contenido. *Un cajón llamado «config
   * pública» invita a echarle la siguiente bandera, y así es como el umbral de INE acaba publicado
   * «porque ya había un endpoint».* El guardarraíl real es la **lista cerrada** de exclusiones del
   * servicio.
   */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('quote-policy')
  @Header('Cache-Control', 'public, max-age=300')
  quotePolicy() {
    return this.buylist.quotePolicy();
  }

  // v1.5: vender (crear SellRequest) es acción sensible → requiere emailVerified. El cotizador
  // público `POST /buylist/quote` (arriba) queda abierto (es anónimo, no se bloquea).
  @Roles(Role.customer, Role.vault_operator, Role.super_admin)
  @RequireEmailVerified()
  @RequirePhone()
  @RequireName()
  @Post('requests')
  @HttpCode(201)
  async create(@CurrentUser('id') userId: string, @Body() dto: CreateRequestDto) {
    // v1.102⟨mkt-fase2⟩ (§MKT.H.2): `prepare` es puro y nunca lanza; con el modo apagado devuelve «nada».
    const m = this.measurement?.prepare(dto.measurement);
    // §ORIGEN-VISITA: independiente de `measurement`; saneador puro, nunca lanza.
    const cols = mergeOriginColumns(m?.columns, dto.visitOrigin);
    // ⚠️ v1.51.3 (D36/D37) — `addressId` viaja al servicio. Sin esta línea el campo se recibe y se
    // tira: era el defecto BL-1 (toda solicitud nacía sin snapshot de origen y, por tanto,
    // inofertable). El `422 PICKUP_ADDRESS_REQUIRED` lo emite el servicio, no el pipe.
    const created = await this.buylist.createRequest(userId, dto.items, dto.clabe, dto.ineUploadKeys, dto.addressId, cols);
    // v1.102⟨mkt-fase2⟩ (§MKT.H.6): post-commit; `afterCreate` nunca lanza (⛔ un fallo no cambia la respuesta).
    await this.measurement?.afterCreate({ sellRequestId: created.sellRequestId }, m, { lead: true });
    return created;
  }

  @Roles(Role.customer, Role.vault_operator, Role.super_admin)
  @Get('requests')
  list(@CurrentUser('id') userId: string) {
    return this.buylist.listMine(userId);
  }

  @Roles(Role.customer, Role.vault_operator, Role.super_admin)
  @Get('requests/:id')
  get(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.buylist.getMine(userId, id);
  }

  /**
   * v1.51.3 (§6, D36/D37 · ARCHITECTURE §4.39q.4) — **corregir la dirección de ORIGEN.**
   *
   * Re-congela el snapshot **mientras no haya papel impreso**. Existe porque entre capturar la
   * dirección (al crear) y comprar la etiqueta (al aceptar) pasan **hasta 9 días hábiles** —7 del
   * plazo de emisión + 2 del de aceptación— y en ese tramo el vendedor **se muda** o **descubre el
   * typo**. Sin esta ruta el único remedio sería dejar morir la solicitud y volver a cotizar (nueve
   * días hábiles tirados por una letra) o, peor, **imprimir la etiqueta mal y perder las cartas**.
   *
   * Es además **la puerta de rescate de las filas LEGACY** (`cotizada` anteriores a M-46, snapshot
   * `null`): sin ella una legacy **no se podría ofertar nunca** (`422 PICKUP_ADDRESS_MISSING`).
   *
   * ⚠️ **La línea es `guideSentAt`, NO `status`** (§M5-ciclo: «capturar es entregar»). Después del
   * papel **no hay self-service**: el remedio tiene endpoint, pero es de ADMIN
   * (`PATCH /admin/buylist/:id/pickup-address`) — *no existe editar una dirección impresa; existe
   * tirar la etiqueta y comprar otra*, y eso debe tener **nombre, fecha y bitácora**.
   *
   * ⚠️ **AUDITADO SIN PII:** en `before`/`after` van **solo los `addressId`**. La bitácora contesta
   * *«cambió, y a cuál»*, **no** *«dónde vive»*.
   */
  @Roles(Role.customer, Role.vault_operator, Role.super_admin)
  @Patch('requests/:id/pickup-address')
  @HttpCode(200)
  async pickupAddress(
    @CurrentUser() user: { id: string; role: Role },
    @Param('id') id: string,
    @Body() dto: PickupAddressDto,
  ) {
    const { auditAddressIds, ...res } = await this.buylist.updatePickupAddress(
      user.id,
      id,
      dto.addressId,
    );
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.pickup_address.update',
      entityType: 'SellRequest',
      entityId: id,
      // ⚠️ SOLO los ids. Un domicilio en la bitácora es PII que nadie va a purgar.
      before: { addressId: auditAddressIds.before },
      after: { addressId: auditAddressIds.after },
    });
    return res;
  }

  @Roles(Role.customer, Role.vault_operator, Role.super_admin)
  @Post('requests/:id/respond')
  @HttpCode(200)
  respond(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: RespondDto,
  ) {
    return this.buylist.respond(userId, id, dto.decision);
  }

  /**
   * v1.51 (§6, D1/D2/D3, criterios 118/119/120/121/146/161) — **la respuesta a la OFERTA.**
   *
   * ⚠️ **`accept` sobre `ofertada` ⇒ `aceptada`, NUNCA `aprobada`.** Si saltara a `aprobada`, la
   * solicitud caería en la cola de «listas para pagar SPEI» **sin envío, sin recepción y sin
   * verificación** — pagaríamos por cartas que nunca recibimos.
   *
   * **EXIGE SESIÓN DEL DUEÑO** (criterio 146): el correo **lleva** a esta pantalla, pero la respuesta
   * **no se ejecuta desde un enlace anónimo** — **no existe enlace tokenizado de aceptación**.
   * **SEC-A1 (criterio 120):** ningún monto viaja en el body; la defensa es **la forma del DTO**.
   */
  @Roles(Role.customer, Role.vault_operator, Role.super_admin)
  @Post('requests/:id/offer-response')
  @HttpCode(200)
  offerResponse(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: OfferResponseDto,
  ) {
    return this.buylist.offerResponse(userId, id, dto.decision, dto.payoutMethod ?? 'spei');
  }

  /** §CREDITO-TIENDA §6 — el vendedor cambia cómo se le paga (oferta aceptada, sin pagar). Devuelve el detalle. */
  @Roles(Role.customer, Role.vault_operator, Role.super_admin)
  @Post('requests/:id/payout-method')
  @HttpCode(200)
  async payoutMethod(@CurrentUser() user: { id: string; role: Role }, @Param('id') id: string, @Body() dto: PayoutMethodDto) {
    const res = await this.buylist.setPayoutMethod(user.id, id, dto.payoutMethod);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'buylist.payout_method',
      entityType: 'SellRequest',
      entityId: id,
      after: { payoutMethod: dto.payoutMethod },
    });
    return res;
  }

  /**
   * §BUYLIST-FLUJO F2c (anexo §3) — el vendedor acepta o rechaza la BAJA de precio de UNA carta. Exige su sesion (la respuesta no
   * se ejecuta desde un enlace anonimo). ⛔ Ningun monto en el body: lo que se acepta es lo que el servidor propuso.
   */
  @Roles(Role.customer, Role.vault_operator, Role.super_admin)
  @Post('requests/:id/items/:itemId/revision-response')
  @HttpCode(200)
  async revisionResponse(
    @CurrentUser() user: { id: string; role: Role },
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: RevisionResponseDto,
  ) {
    const res = await this.buylist.respondRevision(user.id, id, itemId, dto.decision, dto.expectedRevisedPriceCents);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: `buylist.item.revision_${dto.decision}`,
      entityType: 'SellRequestItem',
      entityId: itemId,
      after: { sellRequestId: id, decision: dto.decision, ...(dto.decision === 'accept' ? { expectedRevisedPriceCents: dto.expectedRevisedPriceCents } : {}) },
    });
    return res;
  }

  /** §BUYLIST-FLUJO F2c (anexo §5) — el vendedor elige como recoger una carta no aceptada (en persona o envio a su cargo). */
  @Roles(Role.customer, Role.vault_operator, Role.super_admin)
  @Post('requests/:id/items/:itemId/pickup')
  @HttpCode(200)
  pickup(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: PickupChoiceDto,
  ) {
    return this.buylist.chooseItemPickup(userId, id, itemId, dto.method);
  }

  /**
   * v1.51 (§P.13, criterios 138/156) — **el «ya lo mandé».** Body vacío.
   *
   * ⚠️ **DETIENE el reloj del vendedor y NO mueve nada más.** La solicitud **sigue `aceptada`** y
   * **no suma a «en camino»**: es **su palabra, todavía sin confirmar**. Lo único que mueve a
   * `en_transito` es la confirmación del operador (D20).
   *
   * Existe porque *un plazo del vendedor solo puede vencer por algo que dependa del vendedor*: sin
   * esto, quien deposita el día 3 pierde la venta si nosotros confirmamos el día 4.
   *
   * **Idempotente** (`200` con el timestamp ya sellado, sin re-fijarlo): a diferencia de `respond`,
   * aquí el `200` idempotente **sí** es correcto — no mueve dinero y el hecho que declara es puntual.
   */
  @Roles(Role.customer, Role.vault_operator, Role.super_admin)
  @Post('requests/:id/declare-shipped')
  @HttpCode(200)
  declareShipped(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.buylist.declareShipped(userId, id);
  }
}
