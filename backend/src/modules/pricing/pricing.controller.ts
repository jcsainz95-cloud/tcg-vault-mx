import { ListingPriceService } from './listing-price.service';
import { Body, Controller, Delete, Get, HttpCode, Inject, Logger, Optional, Param, Post, Put, Query } from '@nestjs/common';
import { Finish, PendingPriceContext, Prisma, PriceAxis, PriceRefKind, PriceReviewStatus, ProductType, Role } from '@prisma/client';
import {
  FINISH_VALUES,
  PENDING_PRICE_CONTEXT_VALUES,
  PENDING_PRICE_REASON_VALUES,
  PRODUCT_TYPE_VALUES,
} from '../../common/enum-values';
import { Allow, IsArray, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Min } from 'class-validator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { BusinessException } from '../../common/business.exception';
import { ErrorCode } from '../../common/error-codes';
// `H3-d`: §0-Q (ausente/vacío/token/inválido) en UN solo sitio. No se re-teclea aquí.
import { parseEnumFilter } from '../../common/enum-filter';
import { ManualOverrideResult, PricingService, toPriceHistoryEntry } from './pricing.service';
import { isCanonicalGradeKey } from './pricing.types';
// v1.91⟨precios⟩ (M-75, §PRE.E/F): la cola de revisión del candado anti-inflado.
import { PriceReviewService, ReviewAction } from './price-review.service';
// v1.51.19 (BL-25, §4.39m.8): disparador (c) — el override puede volver resoluble el precio de una
// variante. El puerto es @Global; NO se importa `InventoryModule` (§4.39f).
import {
  INVENTORY_PUBLISH_PORT,
  InventoryPublishPort,
} from '../inventory/inventory-publish.port';
import { FxAuditHook, FxService } from './fx.service';
import { FxRateMode } from '../../common/fx-mode';
import { SettingsService } from '../settings/settings.service';
import {
  SettingKey,
  validateSealedSpreads,
  validateSealedSpreadFallback,
  validateFxManualOverrideRate,
} from '../settings/settings.constants';
// v2.0/v2.1 (P-48, §4.36.8/§4.36.8a): la CURVA — editor de M2 y su dry-run.
import {
  CurveErrorCode,
  PendingReason,
  PricingCurve,
  collectCurveViolations,
  normalizePricingCurve,
} from '../../common/pricing-curve';
// v2.0 (§4.36.4): SOBREVIVE el catálogo canónico de rarezas, pero FUERA del pricing — aquí solo
// alimenta la vista de SALUD que respalda el guardarraíl (`GET /admin/pricing/rarities`).
import { rarityInfo } from '../../common/rarity-catalog';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PriceSyncJobService } from '../../jobs/price-sync.service';
// N-11: estado en memoria del barrido masivo de precios (barra de progreso del sync).
import { PriceIngestService } from './price-ingest.service';
// v1.28 (P-18/P-22): consola de precios por variante (M-30) — validación/upsert/auditoría.
import { VariantControlsService } from './variant-controls.service';

/**
 * Dominios de los dos filtros de enum de `GET /admin/pricing/pending` (§M2) — **los dos clase E**,
 * derivados en `common/enum-values.ts` (§0-Q punto 3 · §4.37). ⛔ Aquí no se re-listan: re-listar un
 * enum en N sitios son N copias que pueden desfasarse.
 *
 * ⭐ `D-EQ-2` — `?reason=` estaba **transcrito a mano** aquí (`['no_market','premium_at_floor']`), y
 * el arquitecto ratificó que eso ya era incumplimiento: detrás hay `enum PendingPriceReason` sobre la
 * **columna persistida e indexada** `PendingPriceEntry.reason`. *En una cola de DINERO, una lista
 * escrita a mano deja de aceptar la tercera razón el día que el schema la gane — y ese día habrá
 * filas en ella que el dueño no podrá ver.*
 */
const VALID_PENDING_CONTEXTS: readonly PendingPriceContext[] = PENDING_PRICE_CONTEXT_VALUES;
const VALID_PENDING_REASONS: readonly PendingReason[] = PENDING_PRICE_REASON_VALUES;

// v1.91⟨precios⟩ (M-75, §PRE.E): dominios de los filtros de `GET /admin/pricing/review-queue` — clase E,
// DERIVADOS de la enum de Prisma (§0-Q punto 3), nunca transcritos. `?status=` vacío ⇒ solo `open`.
const VALID_REVIEW_STATUSES: readonly PriceReviewStatus[] = Object.values(PriceReviewStatus);
const VALID_REVIEW_AXES: readonly PriceAxis[] = Object.values(PriceAxis);

/** Cuerpo de `POST /admin/pricing/review-queue/:id/resolve` (§PRE.F). */
class ResolveReviewDto {
  // El dominio exacto lo valida el servicio (422 `PRICE_REVIEW_INVALID_ACTION`); aquí solo se acota a string.
  @IsString() action!: ReviewAction;
  // `manual` lo exige entero > 0 (422 `VALIDATION_ERROR` en el servicio).
  @IsOptional() @IsInt() @Min(1) manualPriceMxnCents?: number;
}

/**
 * v2.1 (§4.36.8a): cap de sondas del dry-run. La tabla de referencia del editor necesita los 10
 * mercados de la prueba de mesa ∪ los puntos del borrador de un tiro; 50 deja holgura sin abrir un
 * vector de coste (el endpoint es puro CPU sobre aritmética entera).
 */
const CURVE_PREVIEW_MAX_PROBES = 50;

/**
 * v2.0 (§4.36.8) — body del `PUT /admin/pricing/curve`. La validación REAL es V1–V8
 * (`collectCurveViolations`), que es la MISMA que usa el dry-run: aquí solo se declara la forma
 * mínima para que `class-validator` no rechace el objeto antes de llegar al validador de dinero.
 */
class CurvePutDto {
  @IsInt() version!: number;
  @IsObject() sale!: Record<string, unknown>;
  @IsObject() buy!: Record<string, unknown>;
}

/** v2.1 (§4.36.8a) — body del dry-run. `draft` = la curva EN EDICIÓN (sin guardar). */
class CurvePreviewDto {
  @IsObject() draft!: Record<string, unknown>;
  // El rango/cap/enteros se validan en el handler para poder devolver `field` y un mensaje accionable.
  @Allow() marketsCents!: number[];
}

/**
 * v1.50.2 (§M2 / ARCHITECTURE §4.38l.1) — discriminante OBLIGATORIO cuando `productType:'graded'`.
 *
 *  - `market`          → precio de mercado REAL de un slab publicado (comportamiento vigente, §M1 v1.28).
 *  - `graded_estimate` → «valor estimado si se gradea» del gancho (§4.38): informativo, NO es dinero…
 *    **salvo que exista un slab publicado de ese grado**, y por eso ese caso se BLOQUEA con 409.
 */
const GRADED_INTENT_VALUES = ['market', 'graded_estimate'] as const;
type GradedIntent = (typeof GRADED_INTENT_VALUES)[number];

class OverrideDto {
  @IsString() cardId!: string;
  @IsString() productType!: ProductType;
  @IsString() gradeKey!: string;
  // SEGURIDAD L1 (dinero): rechaza 0 centavos. Un $0 de override/referencia de mercado NO debe ser
  // fijable — P-6 enruta al operador a override-and-publish, de modo que un 0 nunca es un precio legítimo.
  @IsInt() @Min(1) priceMxnCents!: number;
  // v1.6-finish: override por acabado (default normal). Cada acabado tiene su PriceReference.
  @IsOptional() @IsIn(FINISH_VALUES)
  finish?: Finish;
  /**
   * v1.50.2 — **OBLIGATORIO con `productType:'graded'`** (la exigencia se aplica en el handler, que es
   * quien conoce el `productType`; aquí solo se acota el DOMINIO). Con otro `productType` se IGNORA.
   *
   * ⚠️ **Deliberadamente SIN default.** Un `intent` que cayera a `'market'` por omisión es FAIL-OPEN:
   * el operador que olvida el campo obtendría, en silencio, la ruta que MUEVE DINERO (la fila que fija
   * el precio de venta de un slab publicado). Cuando la intención se perdió, no se adivina.
   */
  @IsOptional() @IsIn(GRADED_INTENT_VALUES)
  intent?: GradedIntent;
}

/**
 * v1.14-price-ingest (#13): `rate?` opcional. Si se omite, se actualiza SOLO el colchón
 * (`bufferPct`) sin pinnear el override manual de tasa (Banxico auto sigue activo). Ambos son
 * opcionales pero el controller exige al menos uno (422 si el body no trae ninguno).
 */
class FxDto {
  // FX-B2: fraccional permitido (FxRate es Decimal(12,6)); la BANDA `[1, 1000]` la aplica el
  // validador compartido `validateFxManualOverrideRate` en setManual(), MISMA regla que
  // PUT /admin/settings. Aquí solo se exige que sea número finito (rechaza strings/NaN).
  // ⚠️ v1.63.4 (`FX-24`): estas dos líneas decían «el rango `[min, MAX]`» nombrando un `min` que **no
  // existía en el código** — la banda era `(0, MAX]`, sin piso. Ya no es una promesa: el piso es `1`
  // y lo aplica `isFxRateInBand` (§M2-F.8), el mismo predicado que la puerta de Banxico.
  @IsOptional() @IsNumber() rate?: number;
  @IsOptional() @IsInt() @Min(0) bufferPct?: number;
}

/**
 * v1.63 (§M2-F.2) — body de `PUT /admin/fx/mode`. ⛔ **No lleva `rate`.**
 *
 * ⚠️ Los dos campos van con `@Allow()` y se validan **en el handler**: el `ValidationPipe` global
 * corre con `whitelist: true` (sin `@Allow()` las claves se BORRARÍAN antes de llegar) y devuelve
 * **400**, mientras que el contrato exige **422 VALIDATION_ERROR** para un `mode` ausente o fuera
 * del enum. Mismo patrón que el `rate` de `FxDto`.
 *
 * `acknowledgeNoAutomaticRate` **NO es una tasa: es un ACUSE** (§M2-F.3 regla 5), así que I-FX3
 * sigue intacto — este endpoint sigue sin poder escribir un número.
 */
class FxModeDto {
  @Allow() mode?: unknown;
  @Allow() acknowledgeNoAutomaticRate?: unknown;
}

/**
 * v1.23-sealed-sales (§M2): spreads de venta del SELLADO por presentación (+ fallback global).
 * PARCIAL: solo las claves a cambiar. `pct` = markup ARRIBA de mercado, número en [0,1000].
 */
/**
 * `SealedSpreadsUpdateRequest` del contrato (§DTOs) — **el REQUEST, distinto del DTO de respuesta, y
 * la diferencia es el punto**: los valores admiten `null` como sentinel de RETIRO (v2.1.9, D3-b).
 *
 * `fallbackPct` NO lo admite: se declara `@Allow()` en vez de `@IsNumber()` para que un `null`
 * **llegue al validador manual** y reciba el 422 con el motivo («el global es el respaldo del que
 * dependen las presentaciones sin regla; usa 0 para “sin markup global”») en vez del mensaje genérico
 * del pipe, que no diría qué hacer en su lugar.
 */
class SealedSpreadsDto {
  @IsOptional() @IsObject() spreadPctBySubtype?: Record<string, number | null>;
  @IsOptional() @Allow() fallbackPct?: number | null;
}

/**
 * Dominio de `scope` en `POST /admin/pricing/sync` (§M2: `scope?: "all_vault" | "cardIds"`).
 * QA (gate sobre `8a10153e`): solo `@IsString` aceptaba `{"scope":"bogus"}` con 201 y corría la
 * corrida COMPLETA (con barrido VQ). Fuera del dominio ⇒ `400 VALIDATION_ERROR` del pipe.
 */
export const PRICE_SYNC_SCOPES = ['all_vault', 'cardIds'] as const;

export class SyncDto {
  @IsOptional() @IsIn(PRICE_SYNC_SCOPES) scope?: (typeof PRICE_SYNC_SCOPES)[number];
  // Lista de `cardId` (string). Con `scope="cardIds"` vacía u omitida ⇒ no-op (`queued: 0`), ⛔ nunca
  // «todas» ni barrido (§M2 v1.80.8.4: «con `scope="cardIds"` no barre»). Ver `PriceSyncJobService.enqueue`.
  @IsOptional() @IsArray() @IsString({ each: true }) cardIds?: string[];
}

/**
 * v1.28 (P-18/P-22, §M2) — body de PUT /admin/pricing/variant-controls/:cardId/:finish.
 * `@Allow()` (whitelist sin validar aquí): la validación es MANUAL en `VariantControlsService`
 * porque el contrato distingue OMITIDO (no tocar) de `null` (limpiar) — semántica que los
 * decoradores de class-validator no expresan — y los errores deben salir 422 con códigos propios
 * (VALIDATION_ERROR / FINISH_NOT_AVAILABLE / BOUNTY_PRICE_REQUIRED / BOUNTY_BELOW_RULE).
 */
class VariantControlsDto {
  @Allow() productType?: unknown;
  @Allow() gradeKey?: unknown;
  @Allow() sellOverrideCents?: unknown;
  @Allow() buyOverrideCents?: unknown;
  @Allow() bounty?: unknown;
}

/**
 * M2 — Catálogo y precios (super_admin). API_CONTRACT §M2.
 */
@Controller('admin/pricing')
@Roles(Role.super_admin)
export class PricingController {
  private readonly logger = new Logger(PricingController.name);

  constructor(
    private readonly pricing: PricingService,
    private readonly fx: FxService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
    private readonly priceSync: PriceSyncJobService,
    private readonly priceIngest: PriceIngestService,
    private readonly variantControls: VariantControlsService,
    // v1.91⟨precios⟩ (M-75, §PRE.E/F): la cola de revisión del candado anti-inflado. `@Optional()` por el
    // MISMO motivo que `inventoryPublish` abajo: las pruebas unitarias construyen este controller de forma
    // POSICIONAL; la DI real SIEMPRE lo inyecta (está en `PricingModule`). Los dos endpoints lo asumen presente.
    // Token EXPLÍCITO: con el tipo unión (`| undefined`, que exige el parámetro obligatorio de abajo) TypeScript emite `Object`
    // en `design:paramtypes` y Nest inyectaría `undefined` en silencio (medido: la cola de revisión daba 500).
    @Optional()
    @Inject(PriceReviewService)
    private readonly priceReview: PriceReviewService | undefined,
    // ⚠️ v1.51.19 (BL-25 · §4.39m.8) — **DISPARADOR (c), productor «acto puntual»**: al fijar un
    // override, el precio de esa variante puede haberse vuelto resoluble.
    //
    // ⚠️⚠️ **El consumidor es ESTE CONTROLLER, no `PricingService`, y no es una preferencia de
    // estilo:** `InventoryService` ya depende de `PricingService`, así que inyectar el puerto allí
    // cerraría `Pricing → PORT → Inventory → Pricing`. ⛔ **`forwardRef` está PROHIBIDO para esto**
    // (§4.39m.8): *un ciclo que se «arregla» así sigue siendo un ciclo*, y aquí uniría **los dos
    // módulos de dinero** justo por la frontera que el puerto existe para mantener abierta. Un
    // controller es una **hoja**: nadie lo inyecta.
    //
    // `@Optional` porque el disparo es **best-effort** —el override YA está escrito y auditado; que
    // no podamos publicar no puede tumbarlo— y porque la red existe: lo que no se publique **queda en
    // `pending-publish`**.
    @Optional()
    @Inject(INVENTORY_PUBLISH_PORT)
    private readonly inventoryPublish: InventoryPublishPort | undefined,
    // 💰 v1.113⟨portada⟩ (M-94, §DYN.5.3 `manual_price`): fijar a mano el precio de mercado de una variante (override o
    // decisión manual de la cola de revisión) recalcula el precio del día de sus piezas. OBLIGATORIO (TL-DYN-4, misma clase
    // que TL-DSC-5): sin él, el precio a mano no llegaría a lo exhibido hasta el siguiente `daily`, en silencio.
    private readonly listingPrices: ListingPriceService,
  ) {}

  /**
   * @deprecated (v1.30) — «sync de precios (bóveda)» del UI M2. El front lo retira. NO se borra
   * todavía porque `PriceSyncJobService.run()` sigue siendo el ejecutable del job PROGRAMADO
   * `price-sync` (BullMQ, cron `15 6 * * *`, ver `scheduler.service.ts`), que SÍ depende del servicio.
   * Solo el DISPARO MANUAL por este endpoint (`.enqueue`) queda deprecado; retirarlo definitivamente es
   * follow-up del arquitecto una vez confirmado que ningún cliente lo llama. Ver docs/BACKEND_NOTES.md.
   */
  @Post('sync')
  async sync(@Body() dto: SyncDto, @CurrentUser('id') userId: string) {
    const result = await this.priceSync.enqueue(dto.scope ?? 'all_vault', dto.cardIds);
    await this.audit.log({ actorUserId: userId, action: 'pricing.sync', entityType: 'PriceReference' });
    return result;
  }

  /**
   * N-11 — GET /admin/pricing/sync-status: progreso del barrido MASIVO de precios (`price-ingest`)
   * en curso o del último. Calca `GET /admin/catalog/sync-status`. En memoria del proceso, NO llama
   * al proveedor en cada poll. El front lo pollea ~3s mientras `running` y pinta la barra done/total;
   * `dailyLimited` señala "pausado por límite del día (retoma 00:00 UTC), N pendientes".
   */
  @Get('sync-status')
  async getSyncStatus() {
    // §PPT-25: bloque `ppt` PERSISTIDO (sobrevive al reinicio; no lo tapa el `hasRecentIngest` global). `null` si PPT nunca corrió.
    const row = await this.prisma.configSetting.findUnique({ where: { key: 'ppt_sync_state' } }).catch(() => null);
    return { ...this.priceIngest.getSyncStatus(), ppt: row?.valueJson ?? null };
  }

  /**
   * P-6 (§M2): dos buckets. Query param opcional `?context=` — **VENTA** = `context=inventory`;
   * **COMPRA** = vista READ-ONLY sobre `context=buylist`. Sin `context` → todos (back-compat).
   * Producir el precio de COMPRA es WRITE del stream buylist (`itemDecision`) — FUERA DE ALCANCE
   * aquí; este endpoint es solo lectura.
   *
   * ### ⚠️ `H3-d` (2026-09-13) — `?context=` es un filtro de enum en query: **[§0-Q]** lo norma
   * Este eje **nunca estuvo en el censo de §0-Q punto 4**, así que `P-84` y `P-89` pasaron por al
   * lado. Medido por HTTP con token `super_admin` sobre `3c1bd1e`, incumplía **dos** puntos:
   *
   * | Entrada | Antes | §0-Q |
   * |---|---|---|
   * | `?context=` (vacía) | `422` | **`200`**, no filtra (punto 1 fila 1) |
   * | `?context=%20` (un espacio) | `422` | **`200`**, no filtra — `' '` es **truthy** en JS |
   * | `?context=bogus` | `422` | **`400`** (punto 2: *«`400` y no `422`, ratificado: es query»*) |
   *
   * ⚠️ **Y ésta es la cola de precios PENDIENTES: pantalla de dinero.** Un `Select` en «Todas» manda
   * cadena vacía (§M6-L.3); con el `422`, la pantalla se rompía **por su estado por defecto**.
   *
   * **El `422` no era conducta publicada, se comprobó antes de retirarlo:** `rg 'PendingPriceContext'
   * docs/API_CONTRACT.md` ⇒ **0 resultados**, y la única línea que describe este parámetro
   * (`API_CONTRACT.md:10610`) declara el dominio y el «omitido = todos» **sin código de error**. El
   * `422` vivía solo en este comentario, como *«mismo estilo que el resto del controller»* — una
   * costumbre de módulo, no una norma. *(Si el contrato lo hubiera declarado, esto era del arquitecto
   * por la regla 9 y no se tocaba.)*
   *
   * ⭐ **v1.73 (`D-EQ-2`): `?reason=` se migra AQUÍ, y con ello los dos ejes de este endpoint quedan
   * en el helper único.** El arquitecto cerró la pregunta que `H3-d` dejó abierta y ratificó el dato
   * que la decidía: **un enum de Prisma transcrito a mano ya era incumplimiento**, sin pregunta que
   * esperar. `?reason=` traía los mismos tres defectos que `?context=` (`422` donde toca `400`, y el
   * vacío/espacio tratados como error) sobre **la misma pantalla de dinero**.
   */
  @Get('pending')
  pending(@Query('context') context?: string, @Query('reason') reason?: string) {
    // §0-Q completo (ausente/vacío/token/inválido) en el helper ÚNICO: `common/enum-filter.ts`.
    // `VALID_PENDING_CONTEXTS` es `Object.values(PendingPriceContext)` ⇒ **clase E derivada**, no
    // transcrita: si el schema gana un contexto, el operador puede filtrarlo el mismo día.
    const parsedContext = parseEnumFilter('context', context, VALID_PENDING_CONTEXTS);
    // v2.0 (P-48, §M2): filtro `?reason=`. Distinguir las dos razones es lo que hace TRIABLE la cola:
    // `no_market` la cura sola el siguiente barrido; `premium_at_floor` (el guardarraíl) necesita que
    // el dueño mire — es la señal inequívoca de que el dato de mercado de esa chase está mal.
    //
    // ⭐ `D-EQ-2` (v1.73) — AQUÍ vivía un enum de Prisma TRANSCRITO A MANO, con su propio `throw`.
    // Se encargó como «unión de literales»; medido el 2026-09-13, no lo era, y ese dato es el que
    // decidió la clase:
    //   · `PendingReason` es un alias TS (`common/pricing-curve.ts`), pero detrás hay un enum de
    //     PRISMA — `enum PendingPriceReason`, COLUMNA PERSISTIDA `PendingPriceEntry.reason`, con su
    //     `@@index([reason])`. Existe la columna ⇒ existe la clase E ⇒ se DERIVA (§0-Q punto 3).
    //   · Su `throw` propio traía `422` (es query ⇒ `400`) y no descartaba el vacío ni el espacio,
    //     así que un `Select` en «Todas» rompía la cola de dinero **por su estado por defecto**.
    // Las cuatro conductas quedan en el helper único, que además acota el eco del valor (§0-Q
    // punto 2) — la cota que este `throw` no tenía y por la que 5 KB de query volvían íntegros.
    const parsedReason = parseEnumFilter('reason', reason, VALID_PENDING_REASONS);
    return this.pricing.pendingQueue(parsedContext, parsedReason);
  }

  /**
   * v1.91⟨precios⟩ (M-75, §PRE.E) — `GET /admin/pricing/review-queue` (super_admin, read-only, paginado).
   * `?status=` (vacío ⇒ solo `open`, CLASE E; token inválido ⇒ `400` con `details.field`+`.allowed`),
   * `?axis=`. Respuesta `{ data, total, counts: { open } }`. ⛔ El precio lo decide el dueño (super_admin).
   */
  @Get('review-queue')
  async reviewQueue(
    @Query('status') status?: string,
    @Query('axis') axis?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    // §0-Q en el helper único. `status` vacío/omitido ⇒ default `open` (§PRE.E); inválido ⇒ 400.
    const parsedStatus = parseEnumFilter('status', status, VALID_REVIEW_STATUSES) ?? PriceReviewStatus.open;
    const parsedAxis = parseEnumFilter('axis', axis, VALID_REVIEW_AXES);
    return this.priceReview!.getQueue({
      status: parsedStatus,
      axis: parsedAxis,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  /**
   * v1.91⟨precios⟩ (M-75, §PRE.F) — `POST /admin/pricing/review-queue/:id/resolve`. Body
   * `{ action: accept|keep|manual, manualPriceMxnCents? }`. Guarda de estado (409 si ya no `open`),
   * `manual` exige precio (422), delega en el override tier 0. Audita actor+fecha (criterio 877).
   */
  @Post('review-queue/:id/resolve')
  @HttpCode(200)
  async resolveReview(
    @Param('id') id: string,
    @Body() dto: ResolveReviewDto,
    @CurrentUser('id') userId: string,
  ) {
    const res = await this.priceReview!.resolve(id, dto.action, dto.manualPriceMxnCents, userId);
    // 💰 v1.113.3 (§DYN.5.3 `manual_price`): `manual` Y `accept` escriben `PriceReference` por decisión del dueño ⇒ precio del
    // día de las piezas de ESA variante (solo las que leen esa referencia). `keep` no mueve nada ⇒ no dispara.
    if (dto.action === 'manual' || dto.action === 'accept') {
      const c = await this.prisma.priceReviewCase.findUnique({
        where: { id },
        select: { cardId: true, productType: true, gradeKey: true, finish: true },
      });
      if (c) void this.listingPrices.enqueueVariant('manual_price', c);
    }
    return res;
  }

  /**
   * v2.1.7 (§M2) — Res `{ data: PriceHistoryEntryDTO }`: la referencia recién escrita **PROYECTADA**,
   * no la entidad.
   *
   * **Éste era el caso testigo de la regla.** Devolvía la fila Prisma `PriceReference` COMPLETA
   * (`id`, `priceUsdCents`, `fxRate`, `fxBufferPct`, `cardProductId`, `createdAt`…) con el contrato
   * sin decir nada. No era fuga pública —es `super_admin`— pero sí la **causa raíz** de esta familia:
   * cuando la respuesta ES la entidad, la forma de la API la define el **schema**, y **cada migración
   * pasa a ser un cambio de contrato silencioso**.
   *
   * El SERVICIO sigue devolviendo la entidad a propósito: sus otros llamadores la componen dentro de
   * una transacción (el alta de sellado con precio manual) y necesitan la fila. La proyección vive
   * **en el borde HTTP**, que es donde se decide la forma de la API.
   */
  @Post('override')
  // v1.50.3-c (QA MENOR-1): el contrato NORMA `200` («Res `200` NORMADA en v2.1.7») y `@Post` de Nest
  // responde `201` por default, así que el código venía incumpliendo su propia especificación. Manda el
  // contrato sobre el código (regla de conflicto), y `200` es además lo correcto en semántica: este
  // endpoint no crea un recurso direccionable —el `id` de la `PriceReference` va a la BITÁCORA, no a la
  // respuesta— y no hay `Location` que devolver.
  @HttpCode(200)
  async override(@Body() dto: OverrideDto, @CurrentUser('id') userId: string) {
    // ===== v1.50.3-g (SEC-M43-4) — VALIDACIÓN DEL BORDE, antes de cualquier otra cosa ==============
    //
    // Los tres casos que el blue team midió en vivo: `productType:"banana"` ⇒ **500**, `cardId`
    // inexistente ⇒ **500** (violación de FK en el `create`), `gradeKey:"graded:PSA:11"` ⇒ **200** con
    // una fila de dinero para un grado que no existe. No es laguna del contrato —ya normaba entrada
    // inválida—: es el CÓDIGO apartándose de él. Un `500` en un endpoint de dinero es indistinguible de
    // una caída real y contamina cualquier alerta que se monte sobre `/admin/*`.
    //
    // ⚠️ **Por qué a mano y no con `@IsIn` en el DTO**: el `ValidationPipe` global responde **400** y el
    // contrato norma **422** para estos tres casos (`API_CONTRACT` §M2, rev v1.50.3-g). Manda el
    // contrato. `finish` e `intent` sí quedan en el DTO porque su fallo no está normado aquí.
    if (!(PRODUCT_TYPE_VALUES as readonly string[]).includes(dto.productType)) {
      throw BusinessException.validation(
        'VALIDATION_ERROR',
        `productType "${dto.productType}" no existe. Valores soportados: ${PRODUCT_TYPE_VALUES.join(', ')}.`,
        { field: 'productType', allowed: [...PRODUCT_TYPE_VALUES] },
      );
    }
    if (!isCanonicalGradeKey(dto.productType, dto.gradeKey)) {
      throw BusinessException.validation(
        'VALIDATION_ERROR',
        `gradeKey "${dto.gradeKey}" no es una clave que este sistema pueda generar para ` +
          `productType:"${dto.productType}". Una fila de precio con una clave imposible es dinero que ` +
          'ninguna pieza puede leer.',
        { field: 'gradeKey' },
      );
    }
    // ===== v1.70 (P-83, API_CONTRACT §M2-SK norma SK-3) — `'sealed'` es clave de COLA, no de PRECIO ==
    //
    // `isCanonicalGradeKey` admite `'sealed'` porque sigue siendo una clave legítima… de la COLA de
    // pendientes (deduplica «esta clase de pieza espera precio»). Como clave de DINERO no sirve dos
    // veces: la publicación solo lee `sealed:tcg:<productId>` (nadie lee esta fila) y no identifica al
    // producto (un ETB y un blíster anclados a la misma `Card` compartirían la fila). Escribir dinero
    // en una llave que no identifica al producto es peor que no escribirlo ⇒ se rechaza diciendo qué
    // hacer, y ANTES de cualquier lectura o escritura (se decide solo con el body).
    // ⛔ Sin fallback: no se «traduce» a otra llave ni se escribe en la pieza desde aquí.
    if (dto.productType === 'sealed' && dto.gradeKey === 'sealed') {
      throw BusinessException.validation(
        ErrorCode.SEALED_MARKET_KEY_REQUIRED,
        'Este sellado no tiene clave de mercado (gradeKey "sealed" = pieza sin mapeo): un precio de ' +
          'mercado aquí no identifica al producto y ninguna pieza lo leería. Dos salidas: mapea la ' +
          'pieza a su presentación (M2) y fija el precio bajo "sealed:tcg:<productId>", o fija el ' +
          'precio de ESA pieza (InventoryItem.listPriceCents).',
        { gradeKey: 'sealed', remedy: 'map_or_price_the_piece' },
      );
    }
    const card = await this.prisma.card.findUnique({
      where: { id: dto.cardId },
      select: { id: true, availableFinishes: true },
    });
    if (!card) {
      throw BusinessException.notFound('NOT_FOUND', `La carta ${dto.cardId} no existe.`);
    }
    // PSA-ACABADO: el `finish` de un estimado debe ser un acabado REAL de la carta (sin datos de acabados ⇒ solo `normal`).
    // Una fila para un acabado que la carta no tiene seria dinero que ninguna lectura vera.
    if (dto.productType === 'graded' && dto.intent === 'graded_estimate' && dto.finish !== undefined) {
      const real = card.availableFinishes?.length ? card.availableFinishes : (['normal'] as Finish[]);
      if (!real.includes(dto.finish)) {
        throw BusinessException.badRequest(
          'VALIDATION_ERROR',
          `La carta no tiene el acabado "${dto.finish}". Acabados reales: ${real.join(', ')}.`,
          { field: 'finish', allowed: [...real] },
        );
      }
    }
    // ===== v1.50.2 (INV-D, §4.38l.1) — guarda de ESCRITURA, ANTES de tocar la tabla de dinero =====
    //
    // El problema, en una frase: la fila del ESTIMADO y la referencia de mercado real de una pieza PSA N
    // PUBLICADA son **la misma fila** (`cardId` + `graded` + `gradeKey` + `finish='normal'`). Fijar un
    // «estimado» sobre una carta que además tiene un slab publicado de ese grado **cambia el precio de
    // venta real de esa pieza**. Es preexistente; el gancho lo AMPLIFICA porque vuelve esa captura una
    // tarea rutinaria de curaduría. La solución NO es duplicar la verdad con una clave paralela (el
    // admin tendría que capturar dos veces y las dos filas divergirían): es **exigir que se declare la
    // intención** y bloquear la combinación imposible.
    if (dto.productType === 'graded') {
      if (dto.intent === undefined) {
        // §O.8 / criterio 112(b): el intento bloqueado se AUDITA antes de rechazarlo. Sin esta línea la
        // guarda es muda por la vía manual (el ingest ya audita en `price-ingest.service`) y nadie puede
        // ver si el operador está chocando contra ella a diario ni por qué.
        await this.auditGradedBlock(userId, dto, 'GRADED_INTENT_REQUIRED', {
          reason: 'intent_missing',
        });
        throw BusinessException.validation(
          'GRADED_INTENT_REQUIRED',
          'Para productType:"graded" debes declarar intent: "market" (precio de mercado real de un ' +
            'slab publicado) o "graded_estimate" (valor estimado si se gradea).',
          { field: 'intent', allowed: [...GRADED_INTENT_VALUES] },
        );
      }
      if (dto.intent === 'graded_estimate') {
        // PSA-ACABADO (contrato §4, rompiente): el estimado se captura POR ACABADO ⇒ `finish` obligatorio.
        if (dto.finish === undefined) {
          throw BusinessException.badRequest(
            'VALIDATION_ERROR',
            'Para intent:"graded_estimate" debes indicar `finish`: el estimado PSA es por acabado.',
            { field: 'finish' },
          );
        }
        const slabs = await this.pricing.publishedSlabsForGradeKey(dto.cardId, dto.gradeKey);
        if (slabs.length > 0) {
          const grade = dto.gradeKey.split(':')[2] ?? '';
          await this.auditGradedBlock(userId, dto, 'GRADED_ESTIMATE_SLAB_PUBLISHED', {
            reason: 'slab_published',
            publishedSlabCount: slabs.length,
            inventoryItemIds: slabs.map((i) => i.id),
          });
          throw BusinessException.conflict(
            'GRADED_ESTIMATE_SLAB_PUBLISHED',
            `No se puede fijar un valor ESTIMADO de PSA ${grade} para esta carta: hay ${slabs.length} ` +
              `slab(s) PSA ${grade} publicado(s). Esa fila es el precio de mercado real de esas piezas ` +
              'y cambiaría su precio de venta. Usa intent:"market" si lo que quieres es fijar el precio ' +
              'de mercado del slab.',
            {
              cardId: dto.cardId,
              gradeKey: dto.gradeKey,
              publishedSlabCount: slabs.length,
              inventoryItemIds: slabs.map((i) => i.id),
            },
          );
        }
      }
    }
    // ===== v1.50.3-f (M-43, §4.38l.4.3) — el `intent` deja de vivir SOLO en la bitácora =====
    //
    // Hasta aquí el `intent` era una etiqueta de auditoría: las dos intenciones escribían una fila
    // IDÉNTICA, y quién decidía si esa fila era dinero era el LECTOR, por inferencia sobre el estado
    // del mundo (¿hay un slab publicado?). Por eso el mismo dato significaba dos cosas distintas en
    // dos instantes distintos **sin que nada cambiara en la fila** — y por eso capturar el estimado
    // ANTES y publicar el slab DESPUÉS priciaba el slab con el estimado (GE-1: MX$9,200 → MX$460).
    // Ahora la decisión la toma el ESCRITOR, que es el único que conoce la intención, y queda
    // CONGELADA en el dato.
    //
    // `productType` ≠ `graded` ⇒ `market` (el `intent` se ignora aunque venga, contrato §M2).
    const refKind: PriceRefKind =
      dto.productType === 'graded' && dto.intent === 'graded_estimate'
        ? PriceRefKind.graded_estimate
        : PriceRefKind.market;
    // ===== v1.50.3-g (M-44, §4.38l.4.10) — la decisión de NATURALEZA viaja DENTRO de la escritura ====
    //
    // La guarda que impide DEGRADAR una fila `market` **no está aquí**: está en `applyManualOverride`,
    // en la misma sentencia que escribe (punto 4 del dictamen). Repetirla como pre-vuelo en el
    // controlador sería exactamente el TOCTOU que el dictamen prohíbe: dos peticiones concurrentes
    // —una `intent:"market"`, otra `intent:"graded_estimate"`— pueden dejar la degradación consumada si
    // el pre-vuelo del estimado leyó antes de que la otra confirmara. Lo que SÍ pasa aquí es la
    // BITÁCORA del bloqueo, porque el `userId` solo lo conoce el borde.
    //
    // **Precedencia (l.4.10 punto 2):** el `409 GRADED_ESTIMATE_SLAB_PUBLISHED` de arriba corre ANTES y
    // por eso gana cuando las dos condiciones se cumplen. Es la preexistente, su mensaje es más útil al
    // operador y su `details` enumera los `inventoryItemIds`. M-44 cubre **el complemento**.
    let result: ManualOverrideResult;
    try {
      result = await this.pricing.applyManualOverride({
        cardId: dto.cardId,
        productType: dto.productType,
        gradeKey: dto.gradeKey,
        priceMxnCents: dto.priceMxnCents,
        finish: dto.finish ?? 'normal',
        refKind,
      });
    } catch (e) {
      if (
        e instanceof BusinessException &&
        e.code === 'GRADED_ESTIMATE_WOULD_DEGRADE_MARKET_REF'
      ) {
        await this.auditGradedBlock(userId, dto, e.code, {
          reason: 'would_degrade_market_ref',
          ...e.details,
        });
      }
      throw e;
    }
    const ref = result.ref;
    await this.audit.log({
      actorUserId: userId,
      action: 'pricing.override',
      entityType: 'PriceReference',
      // El `id` sigue yendo a la BITÁCORA (donde se necesita para trazar), no a la respuesta.
      entityId: ref.id,
      // ⚠️ v1.50.3-g (**M-44b**, §4.38l.4.10 punto 5) — **el monto pisado tiene que ser recuperable.**
      // Hasta v1.50.3-f esta bitácora registraba solo el `after`, así que el valor anterior **no se
      // podía reconstruir desde el audit trail**: quedaba la afirmación nueva y ningún rastro de la que
      // sustituyó. `null` ⇔ no había fila del día (la escritura creó, no pisó) — y esa distinción
      // también es información: dice si el operador estrenó la clave o corrigió algo.
      //
      // Cubre además el residual que M-43 NO cierra ((l.4.9) punto 1): el `intent:"market"` mal
      // tecleado sigue moviendo el precio de un slab, y su remedio es exactamente éste — auditoría con
      // la que se pueda deshacer. Precedente: el `before` del `DELETE` del gancho (§4.38q).
      before: result.before,
      // v1.50.2: el `intent` va a la BITÁCORA. Es la única señal que distingue «fijé el mercado de un
      // slab» de «capturé un estimado del gancho» sobre una fila idéntica; sin él, la auditoría no
      // puede reconstruir qué quiso hacer el operador.
      after: {
        priceMxnCents: dto.priceMxnCents,
        finish: dto.finish ?? 'normal',
        ...(dto.productType === 'graded' ? { intent: dto.intent } : {}),
      },
    });
    // ⚠️ v1.51.19 (BL-25 · §4.39m.8) — **DISPARADOR (c).** POST-escritura y POST-bitácora: el
    // override es el hecho, publicar es la consecuencia. Una sola variante, una sola llamada.
    // **No se ordena publicar**: se pide reevaluar, y las guardas viven dentro de `inventory`.
    await this.triggerPublishForVariant({
      cardId: dto.cardId,
      productType: dto.productType,
      gradeKey: dto.gradeKey,
      finish: dto.finish ?? 'normal',
    });
    // 💰 v1.113⟨portada⟩ (§DYN.5.3 `manual_price`): «poner un precio a mano» ⇒ el precio del día de las piezas de ESA
    // variante (v1.113.3: solo las que leen la referencia escrita — carta, tipo, grado y acabado). Fuera de la petición.
    void this.listingPrices.enqueueVariant('manual_price', {
      cardId: dto.cardId,
      productType: dto.productType,
      gradeKey: dto.gradeKey,
      finish: dto.finish ?? 'normal',
    });
    return { data: toPriceHistoryEntry(ref) };
  }

  /**
   * v1.51.19 (BL-25 · §4.39m.8) — el disparo del override, **best-effort y sin excepciones hacia
   * fuera**. Un fallo aquí **no revierte el override** (ya está escrito y auditado) y **no deja nada
   * invisible**: la pieza que no se publique **sigue en `GET /admin/inventory/pending-publish`**, que
   * es la red de este puerto. *Se degrada el intento, nunca el hecho.*
   */
  private async triggerPublishForVariant(v: {
    cardId: string;
    productType: ProductType;
    gradeKey: string;
    finish: Finish;
  }): Promise<void> {
    if (!this.inventoryPublish) return;
    try {
      const res = await this.inventoryPublish.reevaluateVariantsForPublication([v]);
      const published = res.filter((r) => r.outcome === 'published').length;
      if (published > 0) {
        this.logger.log(
          `pricing.override → auto-publicadas ${published} pieza(s) de ${v.cardId}/${v.gradeKey}/${v.finish}`,
        );
      }
    } catch (e) {
      this.logger.warn(
        `pricing.override: disparo de publicación falló para ${v.cardId}/${v.gradeKey}: ` +
          `${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  /**
   * §O.8 / criterio 112(b) — **traza obligatoria del intento BLOQUEADO por la vía manual.**
   *
   * La guarda INV-D corta ANTES de escribir, así que sin esta bitácora un rechazo no deja ningún
   * rastro: el `422`/`409` lo ve solo quien hizo la petición y se pierde al cerrar la pestaña. §O.8
   * pide justo lo contrario —«que se vea si la guarda está saltando seguido y por qué»—, y la vía del
   * ingest ya lo cumple (`PriceIngestService.auditGradedSkip`). Esto la iguala.
   *
   * Se registra el intento COMPLETO (qué carta, qué grado, qué monto se quiso escribir y con qué
   * intención) porque el valor del registro está en poder reconstruir el intento, no en saber que hubo
   * uno. `action` distinta de `pricing.override` a propósito: un intento BLOQUEADO no es un override.
   *
   * **Nunca convierte un rechazo en un 500:** si la bitácora falla, se loguea y el `422`/`409` sigue
   * su curso. Perder la traza es malo; dejar pasar el intento por perderla sería peor.
   */
  private async auditGradedBlock(
    userId: string,
    dto: OverrideDto,
    code: 'GRADED_INTENT_REQUIRED' | 'GRADED_ESTIMATE_SLAB_PUBLISHED' | 'GRADED_ESTIMATE_WOULD_DEGRADE_MARKET_REF',
    extra: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.audit.log({
        actorUserId: userId,
        action: 'pricing.override.blocked',
        entityType: 'PriceReference',
        entityId: dto.cardId,
        after: {
          code,
          cardId: dto.cardId,
          productType: dto.productType,
          gradeKey: dto.gradeKey,
          finish: dto.finish ?? 'normal',
          // El monto que NO se escribió: es lo que permite ver si el operador insiste con la misma cifra.
          attemptedPriceMxnCents: dto.priceMxnCents,
          intent: dto.intent ?? null,
          ...extra,
        },
      });
    } catch (e) {
      this.logger.warn(
        `pricing.override BLOQUEADO (${code}) card=${dto.cardId} gradeKey=${dto.gradeKey}: no se pudo ` +
          `escribir la bitácora (${(e as Error).message}). El rechazo se mantiene.`,
      );
    }
  }

  /**
   * v1.28 (P-18/P-22, §M2 / ARCHITECTURE §4.26a-b) — upsert de los CONTROLES de precio por
   * (carta, variante[, grado]): override de VENTA (pisa el storefront), override de COMPRA (pisa el
   * cotizador público) y bounty (P-22). `super_admin` (hereda el @Roles del controller: precios =
   * M2, §7) y AUDITADO (before/after) dentro del servicio. Campo omitido no se toca; `null` limpia.
   * NO toca PriceReference ni resuelve PendingPriceEntry (el mercado es otra perilla).
   */
  @Put('variant-controls/:cardId/:finish')
  putVariantControls(
    @Param('cardId') cardId: string,
    @Param('finish') finish: string,
    @Body() dto: VariantControlsDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.variantControls.update(cardId, finish, dto, userId);
  }

  /**
   * v2.2 (Q2, §M2-B.9 / ARCHITECTURE §4.36.6b) — **ELIMINAR el bounty** de una variante. `super_admin`
   * (hereda el `@Roles` del controller) y AUDITADO dentro del servicio. Verbo DEDICADO —⛔ NO un
   * `bounty:{remove:true}` en el `PUT` (mutación B-20)— y acotado al sub-recurso `bounty`: no toca
   * `sellOverrideCents`/`buyOverrideCents`. El servidor **ramifica por historia**: sin compra ⇒
   * borra; con compra ⇒ despublica (estado `despublicada`). Responde el `VariantPricingDTO` resultante.
   */
  @Delete('variant-controls/:cardId/:finish/bounty')
  deleteBounty(
    @Param('cardId') cardId: string,
    @Param('finish') finish: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.variantControls.deleteBounty(cardId, finish, userId);
  }

  /**
   * v2.1.7 (§M2) — Res `{ data: PriceHistoryEntryDTO[] }`, `capturedDate` desc.
   *
   * Forma NORMADA tras B-1: el contrato decía «historial de precios por fecha/fuente» **sin fijar
   * campos**, así que backend y frontend coincidían por **acuerdo tácito** —cada uno marcándolo como
   * SUPUESTO en su propio código— y el acuerdo ya tenía **grieta** (`source: string` aquí,
   * `PriceSource` allá). Es la misma condición que produjo B-1.
   */
  @Get('card/:cardId')
  async history(@Param('cardId') cardId: string) {
    return { data: await this.pricing.priceHistory(cardId) };
  }

  // ==========================================================================
  // v2.0/v2.1 (P-48) — LA CURVA: editor de M2 (§4.36.8) + dry-run (§4.36.8a)
  // ==========================================================================

  /**
   * §4.36.8 — lee la curva COMPLETA. Read-only. Es la fuente del editor de la tabla de puntos.
   */
  @Get('curve')
  async getCurve(): Promise<PricingCurve> {
    return this.pricing.loadPricingCurve();
  }

  /**
   * §4.36.8 — **REEMPLAZA el objeto completo** (semántica de reemplazo, no de patch por índice: mover
   * o borrar un renglón por índice es frágil y no auditable; el `AuditLog` guarda `before`/`after` del
   * objeto entero). Los puntos pueden venir DESORDENADOS: el server ordena por `marketCents`.
   *
   * Valida V1–V8 **al GUARDAR** (no solo en runtime) sobre el objeto completo, con el código y el
   * `details` que señalan QUÉ PUNTO lo rompe (criterio 87). **Autoridad única del dinero (SEC-A1):**
   * re-valida desde cero — un `preview` previo NO autoriza nada.
   *
   * Sin redeploy: mover un punto **repricia en el siguiente cálculo**, porque el precio de venta se
   * resuelve EN LECTURA y no está persistido (§4.36.9c) — por eso no hay que re-publicar nada.
   */
  @Put('curve')
  async putCurve(@Body() dto: CurvePutDto, @CurrentUser('id') userId: string): Promise<PricingCurve> {
    const problem = collectCurveViolations(dto)[0];
    if (problem) {
      throw BusinessException.validation(problem.code as CurveErrorCode, problem.message, problem.details);
    }
    const before = await this.pricing.loadPricingCurve();
    const curve = normalizePricingCurve(dto as unknown as PricingCurve);
    const valueJson = curve as unknown as Prisma.InputJsonValue;
    await this.prisma.configSetting.upsert({
      where: { key: SettingKey.PRICING_CURVE },
      create: { key: SettingKey.PRICING_CURVE, valueJson, updatedBy: userId },
      update: { valueJson, updatedBy: userId },
    });
    // 💰 v1.113⟨portada⟩ (§DYN.5.3): la curva mueve `P` ⇒ `dial_change` (precio del día).
    this.settings.notifyKeysWritten([SettingKey.PRICING_CURVE]);
    const after = await this.pricing.loadPricingCurve();
    await this.audit.log({
      actorUserId: userId,
      action: 'pricing.curve.update',
      entityType: 'ConfigSetting',
      before,
      after,
    });
    return after;
  }

  /**
   * v2.1 (§4.36.8a) — **DRY-RUN**: evalúa una curva BORRADOR contra N mercados de sonda y devuelve
   * precio + `priceBasis` + **memoria de cálculo**, junto al mismo cálculo con la curva **VIGENTE**
   * (que resuelve el servidor con SU almacén — el request NO la trae, a propósito).
   *
   * **No persiste, no audita, NO AUTORIZA:** un `200` con `violations: []` NO significa que el `PUT`
   * vaya a pasar; el `PUT` re-valida desde cero y es la única autoridad del dinero (SEC-A1).
   *
   * **El borrador inválido se parte por COMPUTABILIDAD, no por severidad** (§4.36.8a(c)): las
   * infracciones que impiden calcular (V1/V2/V3 y la escalera estructural) salen como `422` con el
   * mismo código y `details` que el `PUT` — un `200` ahí sería inventar un precio. Las que SÍ dejan
   * calcular (V4/V5/V6/V7 y la condición fina de V8) salen en `200` dentro de `violations[]`, para
   * que el previsualizador enseñe el problema EN PESOS mientras el dueño corrige.
   */
  @Post('curve/preview')
  async previewCurve(@Body() dto: CurvePreviewDto) {
    const draft = dto?.draft as unknown;
    const markets = dto?.marketsCents;
    // v2.1.2 (M1) — **400, no 422**: la FORMA de la petición (array no vacío, ≤ cap, enteros ≥ 0) es
    // un contrato de request, no una regla de negocio; el precedente local es unánime para la misma
    // forma (`/buylist/quote/batch`, `bulk-publish`, `bulk-remove` responden todos 400). Los 422 de
    // este endpoint quedan SOLO para las infracciones de la curva que impiden calcular (abajo).
    if (!Array.isArray(markets) || markets.length === 0 || markets.length > CURVE_PREVIEW_MAX_PROBES) {
      throw BusinessException.badRequest(
        'VALIDATION_ERROR',
        `marketsCents must be a non-empty array of at most ${CURVE_PREVIEW_MAX_PROBES} integers`,
        { field: 'marketsCents' },
      );
    }
    for (const m of markets) {
      if (typeof m !== 'number' || !Number.isInteger(m) || m < 0) {
        throw BusinessException.badRequest(
          'VALIDATION_ERROR',
          'each marketCents must be an integer >= 0 (cents). `0` IS a legitimate probe: it shows that without market data the price is PENDING (the floor does NOT win)',
          { field: 'marketsCents', value: m },
        );
      }
    }
    // Solo las BLOQUEANTES cortan: sin ellas no hay número que devolver.
    const blocking = collectCurveViolations(draft).find((e) => e.blocking);
    if (blocking) {
      throw BusinessException.validation(blocking.code as CurveErrorCode, blocking.message, blocking.details);
    }
    const { rows, violations } = await this.pricing.previewCurve(draft as PricingCurve, markets);
    // El contrato expone `{ code, details }` — `blocking` es detalle interno del validador.
    return { rows, violations: violations.map((v) => ({ code: v.code, details: v.details })) };
  }

  /**
   * §4.36.8 — `GET /admin/pricing/rarities` **SOBREVIVE, RE-PROPOSITADO**: es lo único que queda del
   * editor viejo. Deja de ser un editor de precios (la rareza SALIÓ del pricing, criterio 84) y pasa a
   * ser la **SALUD DEL CATÁLOGO DE RAREZAS QUE RESPALDA EL GUARDARRAÍL** (§4.36.5): qué rarezas
   * existen, cuáles son `premium` y cuántas cartas hay de cada una.
   *
   * Se RETIRAN `rule`, `tierId`, `source`, `fallbackPct` y el alias deprecado `rarity`: ya no hay
   * reglas que mostrar. Ordenado por `cardCount` desc.
   */
  @Get('rarities')
  async rarities() {
    // Agrupa por la CANÓNICA (§4.28c: empate 1:1 con el catálogo) + una forma cruda representativa
    // por canónica (diagnóstico del ingest).
    const grouped = await this.prisma.card.groupBy({
      by: ['rarityCanonical', 'rarity'],
      _count: { _all: true },
    });
    const byCanonical = new Map<string, { canonical: string; raw: string | null; cardCount: number }>();
    for (const g of grouped) {
      const canonical = g.rarityCanonical;
      if (canonical == null) continue;
      const acc = byCanonical.get(canonical) ?? { canonical, raw: g.rarity ?? null, cardCount: 0 };
      acc.cardCount += g._count._all;
      if (acc.raw == null && g.rarity != null) acc.raw = g.rarity;
      byCanonical.set(canonical, acc);
    }
    const rarities = [...byCanonical.values()]
      .map((r) => {
        const info = rarityInfo(r.canonical);
        return {
          canonical: r.canonical,
          raw: r.raw,
          // `premium` es lo ÚNICO de esta respuesta que toca dinero — y lo hace BLOQUEANDO
          // (guardarraíl §4.36.5), nunca fijando un monto.
          premium: info.premium,
          mapped: info.mapped,
          cardCount: r.cardCount,
        };
      })
      .sort((a, b) => b.cardCount - a.cardCount);
    return { rarities };
  }

  // v2.0 (P-48, §4.36.8 / API_CONTRACT §M2) — **RETIRADOS por la curva**, sin sustituto:
  //   GET/PUT /admin/pricing/tiers        · GET/PUT /admin/pricing/tier-map
  //   GET     /admin/pricing/buylist-rules · GET     /admin/pricing/sales-rules
  //   GET     /admin/pricing/sales-rarities
  // El eje RAREZA ya no se edita porque SALIÓ del pricing: no hay tabla por rareza, ni mapa
  // rareza→tier, ni reglas por acabado. El editor de precios es ahora la TABLA DE PUNTOS
  // (`GET/PUT /admin/pricing/curve`, arriba). Las filas `ConfigSetting` de los cinco settings
  // retirados quedan huérfanas e inertes a propósito (§4.36.9b): borrar config en el mismo paso que
  // cambia la matemática elimina la vía de diagnóstico y el rollback barato.


  // ---------------- Spreads de venta del SELLADO (v1.23-sealed-sales, §4.23c) ----------------
  // Espejo de sales-rules pero keyeado por SealedSubtype. `pct` = markup ARRIBA de mercado.
  // Auditados (super_admin). Surten efecto sin redeploy. API_CONTRACT §M2 (sealed-spreads).

  /** Lee los spreads crudos por presentación + el fallback global. */
  private async readSealedSpreads(): Promise<{
    spreadPctBySubtype: Record<string, number>;
    fallbackPct: number;
  }> {
    const spreadPctBySubtype =
      ((await this.settings.getRaw(SettingKey.SEALED_SPREAD_PCT_BY_SUBTYPE)) as Record<
        string,
        number
      > | null) ?? {};
    const fallbackPct = await this.settings.getNumber(SettingKey.SEALED_SPREAD_FALLBACK_PCT);
    return { spreadPctBySubtype, fallbackPct };
  }

  @Get('sealed-spreads')
  async getSealedSpreads() {
    return this.readSealedSpreads();
  }

  /**
   * Actualiza los spreads y/o el fallback. **PARCIAL por llave** (v2.1.9, D3-b): llave ausente = no se
   * toca; número = se fija; **`null` = se RETIRA** (esa presentación vuelve al `fallbackPct`, y el
   * `GET` deja de emitir la llave). Idempotente: retirar una llave que no estaba devuelve `200`.
   * `fallbackPct: null` ⇒ `422` (el global no se retira: dejaría en `PRICE_PENDING`, o sea fuera de la
   * vitrina, a toda presentación sin regla). Validación estricta
   * (`subtype ∈ SEALED_SUBTYPE_KEYS`, value/fallback en `[0, SEALED_SPREAD_PCT_MAX]`) →
   * `422 VALIDATION_ERROR`. Auditado (before/after). Surte efecto sin redeploy.
   *
   * ⚠️ v2.1.9 (D4) — este docstring decía `subtype ∈ {box,etb,bundle,tin,blister}`: **CINCO** de los
   * SIETE del enum. Era el residuo textual del mismo bug que v2.1.8 arregló en el código (`upc` y
   * `collection` faltaban en ocho listas, y el dueño no podía calibrar el spread de un UPC — caía
   * siempre al fallback del 25 %). El código ya derivaba del schema; la documentación no, y un
   * comentario desfasado sobre un dominio de llaves es exactamente lo que hace que alguien
   * «corrija» el código para que coincida. Se cita la CONSTANTE, no sus valores: un dominio de
   * llaves no se enumera a mano en prosa.
   */
  @Put('sealed-spreads')
  async putSealedSpreads(@Body() dto: SealedSpreadsDto, @CurrentUser('id') userId: string) {
    if (dto.spreadPctBySubtype === undefined && dto.fallbackPct === undefined) {
      throw BusinessException.validation(
        'VALIDATION_ERROR',
        'Provide spreadPctBySubtype and/or fallbackPct',
      );
    }
    if (dto.spreadPctBySubtype !== undefined) {
      const err = validateSealedSpreads(dto.spreadPctBySubtype);
      if (err) throw BusinessException.validation('VALIDATION_ERROR', err, { field: 'spreadPctBySubtype' });
    }
    if (dto.fallbackPct !== undefined) {
      const err = validateSealedSpreadFallback(dto.fallbackPct);
      if (err) throw BusinessException.validation('VALIDATION_ERROR', err, { field: 'fallbackPct' });
    }

    const before = await this.readSealedSpreads();
    if (dto.spreadPctBySubtype !== undefined) {
      // v2.1.9 (D3-b) — MERGE PARCIAL, no reemplazo. Tres estados por llave, y los tres importan:
      //   ausente        ⇒ NO SE TOCA        (la semántica «parcial» que el contrato ya declaraba)
      //   número         ⇒ se fija
      //   null           ⇒ SE RETIRA         (esa presentación vuelve al `fallbackPct`; el GET la omite)
      //
      // ⚠️ Antes esto REEMPLAZABA el mapa entero (`valueJson: dto.spreadPctBySubtype`), que es
      // literalmente la alternativa que el arquitecto DESCARTÓ: un cliente rancio que mandara las
      // CINCO llaves de siempre borraría `upc` y `collection` **en silencio** — el bug de D3 reabierto
      // desde el otro lado, y ahora con consecuencia real porque las dos ya tienen semilla (v2.1.9).
      // El reemplazo total es correcto en el `PUT` de la CURVA, donde el objeto ES la unidad de
      // validación cruzada; aquí las llaves son INDEPENDIENTES, así que la unidad de edición es la llave.
      const merged: Record<string, number> = { ...before.spreadPctBySubtype };
      for (const [subtype, value] of Object.entries(dto.spreadPctBySubtype)) {
        if (value === null) delete merged[subtype]; // retiro (idempotente: borrar lo ausente es no-op)
        else merged[subtype] = value;
      }
      const spreadsJson = merged as unknown as Prisma.InputJsonValue;
      await this.prisma.configSetting.upsert({
        where: { key: SettingKey.SEALED_SPREAD_PCT_BY_SUBTYPE },
        create: { key: SettingKey.SEALED_SPREAD_PCT_BY_SUBTYPE, valueJson: spreadsJson, updatedBy: userId },
        update: { valueJson: spreadsJson, updatedBy: userId },
      });
    }
    // `null` ya fue rechazado arriba con su motivo (el global no se retira), así que aquí solo puede
    // ser número. Se estrecha con un `const` en vez de un cast: si mañana alguien relajara el
    // validador, esto deja de compilar en lugar de escribir un `null` en el dial de respaldo.
    const nextFallbackPct: number | undefined = dto.fallbackPct ?? undefined;
    if (nextFallbackPct !== undefined) {
      await this.prisma.configSetting.upsert({
        where: { key: SettingKey.SEALED_SPREAD_FALLBACK_PCT },
        create: { key: SettingKey.SEALED_SPREAD_FALLBACK_PCT, valueJson: nextFallbackPct, updatedBy: userId },
        update: { valueJson: nextFallbackPct, updatedBy: userId },
      });
    }
    // 💰 v1.113⟨portada⟩ (§DYN.5.3): los spreads mueven el `P` del sellado ⇒ `dial_change` (precio del día).
    this.settings.notifyKeysWritten([
      ...(dto.spreadPctBySubtype !== undefined ? [SettingKey.SEALED_SPREAD_PCT_BY_SUBTYPE] : []),
      ...(nextFallbackPct !== undefined ? [SettingKey.SEALED_SPREAD_FALLBACK_PCT] : []),
    ]);
    const after = await this.readSealedSpreads();
    await this.audit.log({
      actorUserId: userId,
      action: 'pricing.sealed_spreads.update',
      entityType: 'ConfigSetting',
      before,
      after,
    });
    return after;
  }
}

/**
 * M2 — FX (super_admin). Separado por prefijo de ruta.
 *
 * ### v1.63 (§M2-F) — las CUATRO rutas devuelven el MISMO `FxStateDTO`
 * `GET /admin/fx`, `PUT /admin/fx`, `PUT /admin/fx/mode` y `POST /admin/fx/refresh` (ésta con el
 * bloque `refresh` encima). **Un solo DTO para las cuatro**, por el mismo motivo que
 * `VariantPricingDTO` es uno solo: que ninguna superficie pueda discrepar sobre el mismo dinero.
 */
@Controller('admin/fx')
@Roles(Role.super_admin)
export class FxController {
  constructor(
    private readonly fx: FxService,
    private readonly audit: AuditService,
  ) {}

  /** Callback de bitácora TRANSACCIONAL que el servicio invoca dentro de su `$transaction`. */
  private auditWithin(): FxAuditHook {
    return async (tx, entries) => {
      for (const entry of entries) await this.audit.log(entry, tx);
    };
  }

  @Get()
  current() {
    return this.fx.getCurrent();
  }

  @Put()
  async setManual(
    @Body() dto: FxDto,
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role?: Role,
  ) {
    // #13: al menos uno de rate/bufferPct. Omitir `rate` guarda SOLO el colchón (no pinnea tasa).
    if (dto.rate == null && dto.bufferPct == null) {
      throw BusinessException.validation('VALIDATION_ERROR', 'Provide rate and/or bufferPct');
    }
    // FX-B1/FX-B2: mismo validador compartido que PUT /admin/settings → banda `[1, 1000]` IDÉNTICA
    // en ambas puertas (esta NO queda más permisiva). Rechaza por arriba overrides absurdos que
    // desbordarían `Int priceMxnCents` en price-ingest, y desde v1.63.4 (`FX-24`) también **por
    // abajo**: `0.05` es la INVERSA del par, no el par. `null`/omitido = no pinnea (solo colchón).
    if (dto.rate != null) {
      const err = validateFxManualOverrideRate(dto.rate);
      if (err) throw BusinessException.validation('VALIDATION_ERROR', err, { field: 'rate' });
    }
    // ⚠️ v1.63.1 (§M2-F.4): la bitácora de `fx.override` pasa a ir DENTRO de la transacción que
    // escribe el ajuste — en modo `manual`, escribir el valor mueve el catálogo exactamente igual
    // que el interruptor. Y la entrada la construye el servicio, que es quien conoce los DOS
    // números y si el valor guardado RIGE (`applied`).
    return this.fx.setManual(dto.rate, dto.bufferPct, {
      actorUserId: userId,
      actorRole: role,
      audit: this.auditWithin(),
    });
  }

  /**
   * ⭐⭐ `PUT /admin/fx/mode` — **el interruptor** (§M2-F.2). Req `{ mode, acknowledgeNoAutomaticRate? }`.
   *
   * ⛔ **No acepta `rate`, y es deliberado:** el punto de todo el pase es que el modo y el valor sean
   * dos cosas; un endpoint que acepte los dos sería la quinta forma de volver a atarlos. Para poner
   * una tasa **y** activarla son dos llamadas: `PUT /admin/fx { rate }` → `PUT /admin/fx/mode`.
   *
   * `mode` se valida **aquí y a mano** (no por `class-validator`) porque el contrato exige
   * **422 VALIDATION_ERROR**, y el `ValidationPipe` global responde 400.
   */
  @Put('mode')
  async setMode(
    @Body() dto: FxModeDto,
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role?: Role,
  ) {
    const mode = dto.mode as FxRateMode;
    if (mode !== 'auto' && mode !== 'manual') {
      throw BusinessException.validation('VALIDATION_ERROR', 'mode must be one of auto|manual', {
        field: 'mode',
      });
    }
    if (
      dto.acknowledgeNoAutomaticRate !== undefined &&
      typeof dto.acknowledgeNoAutomaticRate !== 'boolean'
    ) {
      throw BusinessException.validation(
        'VALIDATION_ERROR',
        'acknowledgeNoAutomaticRate must be a boolean',
        { field: 'acknowledgeNoAutomaticRate' },
      );
    }
    return this.fx.setMode(mode, {
      acknowledgeNoAutomaticRate: dto.acknowledgeNoAutomaticRate === true,
      actorUserId: userId,
      actorRole: role,
      audit: this.auditWithin(),
    });
  }

  @Post('refresh')
  // ⚠️ **v1.63.4 — divergencia MEDIDA al cablear `FX-25(a)` por HTTP, y era vieja.** El contrato
  // NORMA `200` (§M2-F.5: *«Res `200`: `FxStateDTO` + un bloque `refresh`»*) y `@Post` de Nest
  // responde **`201`** por defecto ⇒ esta ruta llevaba devolviendo `201` desde siempre. Lo delator es
  // que el comentario de abajo YA decía *«`200` también con `failed`»*: **el código no cumplía lo que
  // su propio comentario afirmaba**, y nadie lo vio porque ningún test miraba el status de esta ruta
  // —los tres candados del refresco (`FX-8`, `FX-9`, `FX-10`) miran el bloque `refresh`—.
  // Manda el contrato sobre el código (regla de conflicto), y `200` es además lo correcto en
  // semántica: **no se crea ningún recurso direccionable** (con `failed` no se escribe ni fila) y no
  // hay `Location` que devolver. Mismo arreglo y mismo motivo que `POST /admin/pricing/override`.
  @HttpCode(200)
  async refresh(@CurrentUser('id') userId: string, @CurrentUser('role') role?: Role) {
    const refresh = await this.fx.refreshFromBanxico();
    // §M2-F.5: la bitácora registra el RESULTADO REAL, no el valor de vuelta. Antes, sin token, se
    // auditaba el override como si Banxico lo hubiera traído.
    await this.audit.log({
      actorUserId: userId,
      actorRole: role,
      action: 'fx.refresh',
      entityType: 'FxRate',
      after: { outcome: refresh.outcome, reason: refresh.reason, fetchedRate: refresh.fetchedRate },
    });
    // `200` también con `failed`: la llamada completó y el estado devuelto es verdadero; lo que
    // falló es la fuente externa. La UI está OBLIGADA a distinguirlo visualmente.
    return { ...(await this.fx.getCurrent()), refresh };
  }
}
