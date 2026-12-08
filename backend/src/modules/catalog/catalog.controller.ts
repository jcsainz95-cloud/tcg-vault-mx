import { Body, Controller, Get, Header, HttpCode, HttpStatus, Optional, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { OptionalSessionGuard } from './optional-session.guard';
import { Throttle } from '@nestjs/throttler';
import { IsString, IsUUID } from 'class-validator';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { BusinessException } from '../../common/business.exception';
import { CatalogService } from './catalog.service';
import { SetValueService } from './set-value.service';
import { SealedCatalogService } from './sealed-catalog.service';
import { StrictBodyPipe } from '../wishlist/dto/wishlist.dto';
import { FeaturedService } from './featured.service';
import { MerchantFeedService } from './merchant-feed.service';
import { PublicSnapshotService } from './public-snapshot.service';
import { CatalogSearchAssistService } from './catalog-search-assist.service';
import { MERCHANT_FEED_CACHE_CONTROL, PUBLIC_SNAPSHOT_THROTTLE_PER_MIN } from './merchant-feed';

/**
 * v1.23-sealed-sales (§2-S): «avísame cuando vuelva». ⭐ v1.87.3⟨wishlist⟩ (B-1 de QA, API_CONTRACT §WSH.7 (f)): el cliente
 * manda SOLO `{ email, inventoryItemId }` (la pieza que mira, `group.representativeItemId`) y el servidor DERIVA la identidad
 * del producto de esa pieza — una sola regla de clave (`sealedIdentityKey`). Cuerpo ESTRICTO (`StrictBodyPipe` en el
 * parámetro, igual que WSH.4): `tcgplayerProductId`/`cardId`/`sealedSubtype`/`sealedCondition` ⇒ `400 {field}`. Paridad con
 * `RestockSubscriptionInput` del frontend: candado WSH-T42 (b) en `test/wishlist.source-locks.spec.ts`.
 */
export class RestockSubscriptionDto {
  @IsString() email!: string;
  @IsUUID() inventoryItemId!: string;
}

/** §DYN.6.1 — cabecera de las cuatro lecturas públicas de la portada/rejilla (`featured`, `cards`, `facets`, `sealed`). */
export const CATALOG_LIST_CACHE_CONTROL = 'public, max-age=30, stale-while-revalidate=30';

@Controller('catalog')
export class CatalogController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly setValue: SetValueService,
    private readonly sealed: SealedCatalogService,
    // v1.113⟨portada⟩ (§DYN.2): `@Optional` solo por los dobles posicionales; en la app siempre se inyecta.
    @Optional() private readonly featuredSvc?: FeaturedService,
    // §GSHOP.B: feed de Merchant (`@Optional` solo por los dobles posicionales; en la app siempre se inyecta).
    @Optional() private readonly merchantFeed?: MerchantFeedService,
    // Paridad feed = sitemap: la foto compartida (`@Optional` solo por los dobles posicionales).
    @Optional() private readonly snapshot?: PublicSnapshotService,
    // §BUSCADOR: `search-assist` (`@Optional` solo por los dobles posicionales).
    @Optional() private readonly searchAssist?: CatalogSearchAssistService,
  ) {}

  /**
   * v1.113⟨portada⟩ (API_CONTRACT §DYN.2.1–2.2) — Destacadas del día: la selección vigente (mayor `effectiveFrom ≤ ahora`),
   * filtrada por disponibilidad en vivo. ⛔ SIN parámetros (I-2: ni sesión, ni idioma, ni query la cambian; cualquier query
   * se ignora) y sin respaldo «las más caras» (I-1). Pública y cacheable 30 s (§DYN.6.1).
   */
  @Public()
  @Header('Cache-Control', CATALOG_LIST_CACHE_CONTROL)
  @Get('featured')
  featured() {
    if (!this.featuredSvc) return { businessDate: null, data: [] };
    return this.featuredSvc.read();
  }

  @Public()
  // v1.113⟨portada⟩ (API_CONTRACT §DYN.6.1): pública e idéntica para todo visitante (`@Public`, sin guardia ni lectura de sesión)
  // ⇒ cacheable 30 s + 30 s de `stale-while-revalidate`. La disponibilidad exacta se comprueba al pagar (`409`).
  @Header('Cache-Control', CATALOG_LIST_CACHE_CONTROL)
  @Get('cards')
  listCards(
    @Query('q') q?: string,
    @Query('setId') setId?: string,
    @Query('rarity') rarity?: string,
    @Query('productType') productType?: string,
    @Query('condition') condition?: string,
    @Query('finish') finish?: string,
    @Query('sealedSubtype') sealedSubtype?: string,
    @Query('minPriceCents') minPriceCents?: string,
    @Query('maxPriceCents') maxPriceCents?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('sort') sort?: string,
    // v1.44-graded-estimate (§2 / §4.35f): vitrina «Joyas para gradear» = ESTE endpoint filtrado
    // (`?gradingHighlight=true&sort=grading_showcase`), no un endpoint nuevo — misma teja, misma cifra,
    // cero drift con Compra. Se pasa CRUDO: el saneo (solo se acepta `"true"`) lo hace el servicio.
    @Query('gradingHighlight') gradingHighlight?: string,
    // v1.116⟨ids⟩ (§IDS.5): idioma de la pieza y «Cartas de liga y promos» (`stamped=true`). Saneo en el servicio.
    @Query('language') language?: string,
    @Query('stamped') stamped?: string,
  ) {
    return this.catalog.listCards({
      language,
      stamped,
      q,
      setId,
      rarity,
      productType,
      condition,
      finish,
      sealedSubtype,
      gradingHighlight,
      minPriceCents: minPriceCents ? parseInt(minPriceCents, 10) : undefined,
      maxPriceCents: maxPriceCents ? parseInt(maxPriceCents, 10) : undefined,
      page: Math.max(1, parseInt(page, 10) || 1),
      pageSize: Math.min(100, Math.max(1, parseInt(pageSize, 10) || 20)),
      sort,
    });
  }

  // v1.1 — facetas dinámicas de "Compra" (rarezas/sets/tipos/subtipos/rango de precio).
  @Public()
  // v1.113⟨portada⟩ (API_CONTRACT §DYN.6.1): pública e idéntica para todo visitante (`@Public`, sin guardia ni lectura de sesión)
  // ⇒ cacheable 30 s + 30 s de `stale-while-revalidate`. La disponibilidad exacta se comprueba al pagar (`409`).
  @Header('Cache-Control', CATALOG_LIST_CACHE_CONTROL)
  @Get('facets')
  facets() {
    return this.catalog.facets();
  }

  // ⭐ v1.96⟨mkt-tienda⟩ (§MKT.B / §13.3, E/SEO) — feed PÚBLICO y LIVIANO para que el frontend arme
  // `sitemap.xml`: una entrada por ficha a la venta (cartas + sellado), ⛔ no paginado. `Cache-Control` corto
  // (1 h): no es dato personal. ⛔ Ruta ESTÁTICA (`sitemap`), no colisiona con `cards/:cardId` ni
  // `sealed/:inventoryItemId` (prefijos distintos). Las rutas estáticas del sitio las añade el frontend.
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: PUBLIC_SNAPSHOT_THROTTLE_PER_MIN } })
  @Header('Cache-Control', MERCHANT_FEED_CACHE_CONTROL)
  @Get('sitemap')
  async sitemap() {
    // Paridad con el feed de Merchant: UNA foto de «a la venta» (`PublicSnapshotService`, TTL 60 s) para las dos superficies.
    if (this.snapshot) {
      const snap = await this.snapshot.get();
      return { items: snap.sitemap, generatedAt: snap.generatedAt };
    }
    const [cards, sealed] = await Promise.all([this.catalog.sitemapCardEntries(), this.sealed.sitemapSealedEntries()]);
    return { items: [...cards, ...sealed], generatedAt: new Date().toISOString() };
  }

  // §GSHOP.B (docs/specs/GOOGLE_SHOPPING_E_INDEXACION.md) — feed para Google Merchant Center: público, SOLO LECTURA, una fila por
  // ficha a la venta (misma regla de «vendible» que `sitemap`), precio = `Offer.price` de la ficha (`displayPriceCents`).
  // Cabeceras `X-Feed-Items`/`X-Feed-Skipped`. Sin ítems ⇒ `503` (nunca un 200 vacío: Merchant conservaría lo anterior), sin
  // caché. Ruta estática, no colisiona con `cards/:cardId`. 20/min por IP (Merchant lo baja 1 vez al día).
  @Public()
  // I-11: el backend ve UNA sola IP (el servidor de Next que arma el XML) ⇒ un tope por IP bajo lo tumba cualquiera. La respuesta sale de
  // la foto en memoria de 60 s (`PublicSnapshotService`: sin consulta por petición), así que 300/min por IP (5/s) es holgado para el
  // propio Next/Merchant y sigue acotando un abuso directo. Mismo tope en `sitemap`.
  @Throttle({ default: { ttl: 60_000, limit: PUBLIC_SNAPSHOT_THROTTLE_PER_MIN } })
  @Get('merchant-feed')
  async merchantFeedGet(@Res({ passthrough: true }) res: Response) {
    const feed = await this.merchantFeed!.build();
    if (feed.items.length === 0) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Feed-Items', '0');
      res.setHeader('X-Feed-Skipped', String(feed.skipped));
      return { ok: false };
    }
    res.setHeader('Cache-Control', MERCHANT_FEED_CACHE_CONTROL);
    res.setHeader('X-Feed-Items', String(feed.items.length));
    res.setHeader('X-Feed-Skipped', String(feed.skipped));
    return { items: feed.items, generatedAt: feed.generatedAt };
  }

  // ===== v1.23-sealed-sales (§2-S) — ventana de tienda del PRODUCTO CERRADO =====
  // NOTA de orden de rutas: `catalog/sealed` va ANTES de `catalog/cards/:cardId` no aplica (prefijos
  // distintos), pero SÍ importa que `sealed/:inventoryItemId` no colisione con subrutas estáticas.

  // Grid agregado por producto+condición («N disponibles»). Filtros: set, subtipo, condición, q.
  @Public()
  // v1.113⟨portada⟩ (API_CONTRACT §DYN.6.1): pública e idéntica para todo visitante (`@Public`, sin guardia ni lectura de sesión)
  // ⇒ cacheable 30 s + 30 s de `stale-while-revalidate`. La disponibilidad exacta se comprueba al pagar (`409`).
  @Header('Cache-Control', CATALOG_LIST_CACHE_CONTROL)
  @Get('sealed')
  listSealed(
    @Query('setId') setId?: string,
    @Query('sealedSubtype') sealedSubtype?: string,
    @Query('condition') condition?: string,
    @Query('q') q?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('sort') sort?: string,
  ) {
    return this.sealed.listSealed({
      setId,
      sealedSubtype,
      condition,
      q,
      page: Math.max(1, parseInt(page, 10) || 1),
      pageSize: Math.min(100, Math.max(1, parseInt(pageSize, 10) || 20)),
      sort,
    });
  }

  // Ficha del sellado (grupo + todas las piezas del grupo, más baratas primero) + estado de flags.
  @Public()
  @Get('sealed/:inventoryItemId')
  sealedDetail(@Param('inventoryItemId') id: string) {
    return this.sealed.sealedDetail(id);
  }

  // Tendencia de valor del sellado (FEATURE-FLAGGED sealed_value_trend → 404 FEATURE_DISABLED si off).
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('sealed/:inventoryItemId/value-history')
  sealedValueHistory(@Param('inventoryItemId') id: string, @Query('range') range = '1m') {
    return this.sealed.sealedValueHistory(id, range);
  }

  // «Avísame cuando vuelva» (FEATURE-FLAGGED sealed_restock_alerts). Respuesta NEUTRA 202 + rate-limit.
  @Public()
  @HttpCode(202)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('sealed/restock-subscriptions')
  // rev v1.87⟨wishlist⟩ (§WSH.7 (b)): con sesión el servidor usa el correo de la CUENTA (el `@Public` global no lee el token).
  @UseGuards(OptionalSessionGuard)
  subscribeRestock(@Body(new StrictBodyPipe(RestockSubscriptionDto)) dto: Record<string, unknown>, @CurrentUser('id') userId?: string) {
    return this.sealed.subscribeRestock(dto as unknown as RestockSubscriptionDto, userId);
  }

  @Public()
  @Get('cards/:cardId')
  async getCard(@Param('cardId') cardId: string) {
    // §WSH «Siempre activa»: la ficha ya no lleva `wishlistEnabled`.
    return this.catalog.getCard(cardId);
  }

  @Public()
  @Get('listings/:inventoryItemId')
  getListing(@Param('inventoryItemId') id: string) {
    return this.catalog.getListing(id);
  }

  /**
   * §BUSCADOR (API_CONTRACT_BUSCADOR §2) — «¿Quisiste decir?» / cartas del Pokémon sin stock. Público, 60/min/IP. `q` texto libre (≤ 200;
   * `400 VALIDATION_ERROR` si falta/vacía/larga). Sin eco de `q`. Cualquier fallo interno ⇒ `200 {state:'none'}`.
   */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('search-assist')
  async searchAssistGet(@Query('q') q?: string, @Res({ passthrough: true }) res?: { setHeader(k: string, v: string): unknown }) {
    try {
      return await this.searchAssist!.assist(q);
    } catch (e) {
      // BUS-S2: 503 BUSY_TRY_AGAIN ⇒ `Retry-After` normativo en segundos.
      if (e instanceof BusinessException && e.getStatus() === 503) res?.setHeader('Retry-After', '1');
      throw e;
    }
  }

  @Public()
  @Get('sets')
  listSets() {
    return this.catalog.listSets();
  }

  // v1.9-set-chart — gráfica PÚBLICA del valor del SET DESTACADO (hero de la home). El set se
  // resuelve server-side (env HOME_FEATURED_SET_ID + fallback, ARCHITECTURE §4.12b); el front NO
  // hardcodea id. Sin PII: solo valor agregado de mercado. Query ?range= (default 1m).
  // SEC-F1: rate-limit propio (60/min por IP) anti-scraping, en PARIDAD con los otros públicos
  // (BuylistCatalogController). El endpoint es público (sin sesión) pero acotado por IP.
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('featured-set/value-history')
  featuredSetValueHistory(@Query('range') range = '1m') {
    return this.setValue.featuredSetHistory(range);
  }

  // v1.9-set-chart — misma serie para un set específico por su id LOCAL (CardSet.id). 404 si no existe.
  // SEC-F1: mismo rate-limit propio (60/min por IP) que el endpoint del set destacado.
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get('sets/:id/value-history')
  setValueHistory(@Param('id') id: string, @Query('range') range = '1m') {
    return this.setValue.setHistoryById(id, range);
  }
}
