import { costIvaCentsOf } from './cost-capture';
import { notifyStockChange } from '../pricing/stock-change';
import { CardLanguage, StampType } from '@prisma/client';
import { pieceDisplayIdentityOf } from '../../common/piece-display-identity';
import { hypotheticalRawSaleItem, isPricePending, SaleDecisionService, SaleItem } from '../pricing/sale-decision.service';
import { PatrimonyValuationService } from '../pricing/patrimony-valuation.service';
import { PATTERN_FINISH } from '../../common/variant-product';
import { isDefaultVersion, LANGUAGE_ORDER, PieceVersion, pieceVersionOf, refFinishOf, scaleByPct, StampRef, VersionDTO, versionDtoOf } from '../../common/card-version';
import { CostFloorPrepared, ListingPriceService } from '../pricing/listing-price.service';
import { COST_FLOOR_OFF, isCostFloorHeld, skuKeyOfItem } from '../pricing/cost-floor';
import {
  BATCH_RETRY_MAX_AGE_MS,
  BATCH_RETRY_MIN_AGE_MS,
  bodyHashOf,
  linePublication,
  mergePublication,
  PiecePublicationState,
  StoredPublication,
  UnpublishedReason,
  unfinishedPieces,
} from './batch-publication';
import { Injectable, Logger, Optional } from '@nestjs/common';
import {
  AcquisitionType,
  AdjustmentReason,
  Card,
  Finish,
  GradingCompany,
  InventoryStatus,
  MovementReason,
  OwnerType,
  OwnershipStatus,
  Prisma,
  ProductType,
  RawCondition,
  Role,
  SealedCondition,
  SealedSubtype,
  VariantPriceOverride,
  VaultZone,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { parseEnumFilter } from '../../common/enum-filter';
import { createHash } from 'crypto';
import { ConsoleBuyRefOf, loadConsoleBuyRefs } from '../pricing/buy-reference';
import { PriceEvidenceService } from '../pricing/price-evidence.service';
import { photoCostFromMarket } from '../photo/photo.types';
import { recordSealedBarcode } from '../photo/sealed-barcode';
import { BusinessException } from '../../common/business.exception';
import { busyIfTimeout } from '../../common/pool-timeout';
import { variantKey } from '../../common/variant-key';
import { PriceInfo, PricingService } from '../pricing/pricing.service';
import { tryBuildGradeKey, GradeKeyInput, sealedMarketGradeKey } from '../pricing/pricing.types';
import {
  saleQueueKeyOf,
  sealedSaleQueueKeyOf,
  serializeSaleQueueKey,
} from '../pricing/sale-queue-key';
import * as ExcelJS from 'exceljs';
import { SettingsService } from '../settings/settings.service';
import { SETTING_DEFAULTS, SettingKey } from '../settings/settings.constants';
// H-1 (§4.36.6): «presente ⇔ > 0» en UN solo predicado compartido — prohibido repetirlo a mano.
import {
  computeAportacionCostCents,
  FeeFormulaError,
  firstPresentAmount,
  hasManualPrice,
  IvaDials,
  manualSaleOf,
  PriceBasis,
  saleDisplayCentsOf,
  SEALED_SALE_PRICE_INCLUDE,
  SealedPriceOrigin,
  sealedPriceBasisOf,
} from '../../common/money';
// v2.0 (P-48, §4.36): la CURVA sustituye a las reglas de venta por rareza/acabado en la publicación.
import { PendingReason, PremiumFloorPolicy, PricingCurve } from '../../common/pricing-curve';
import {
  BatchCreateInventoryRequest,
  BatchInventoryItemInput,
  BulkPublishRequest,
  BulkRemoveRequestDto,
  CreateItemDto,
  CreateLocationDto,
  InventoryAdjustmentRequestDto,
  MarkItemDto,
  MoveItemDto,
  PublishAllRequestDto,
  UpdateItemDto,
} from './dto/inventory.dto';
import { toCardDTO } from '../catalog/catalog.service';
// v1.51.18 (BL-25, §4.39m.5): `inventory` DECLARA y PROVEE el puerto de disparo de publicación.
import { PublishReevaluationResult, VariantPublishRef } from './inventory-publish.port';
import { sanitizeSealedImageUrl, upgradeSealedImageUrl } from './sealed-image-host';
import { sealedProductPiecesOf } from './sealed-product-pieces';
import { assertSealedPriceWriters, SealedPriceWriteLine } from './sealed-price.policy';

/** 💰 v1.83 (§M11-SP.4): la línea de un alta (single / lote / «encontrada») tal como la ve la regla. */
function sealedPriceLineOf(l: {
  productType: string;
  listPriceCents?: number | null;
  sealedProductId?: string | null;
  manualMarketMxnCents?: number | null;
}): SealedPriceWriteLine {
  return {
    productType: l.productType,
    listPriceCents: l.listPriceCents,
    sealedProductId: l.sealedProductId,
    manualMarketMxnCents: l.manualMarketMxnCents,
  };
}

/**
 * 💰 v1.83 / v1.83.1 (§M11-SP.1, §M11-SP.12.4) — el precio de venta de una fila S-2 del listado (sellado de plataforma
 * `in_stock | listed`): `L` y `P` de la MISMA derivación que la cola, el peldaño y el `P` del dueño del producto.
 */
interface SealedRowSalePrice {
  resolvedSalePriceCents: number | null;
  resolvedDisplayPriceCents: number | null;
  priceBasis: PriceBasis;
  sealedPriceOrigin: SealedPriceOrigin;
  sealedProductDisplayPriceCents: number | null;
}

/** `P` del dueño del producto de una pieza (`null` = no hay o no está ligada). Proyección admin, ⛔ no decide nada. */
function sealedProductDisplayPriceOf(item: { sealedProduct: { ownerDisplayPriceCents: number | null } | null }): number | null {
  return item.sealedProduct?.ownerDisplayPriceCents ?? null;
}
import { AuditService } from '../audit/audit.service';
import { PriceSyncJobService } from '../../jobs/price-sync.service';
import {
  activeWithdrawalsOf,
  customerDrawersOf,
  lockCustomerVaultGate,
  VAULT_VERB_TX_OPTIONS,
} from '../vault/vault-placement.rules';
import {
  assertMoveDestination,
  assertOperable,
  GuardedItem,
  inActiveWithdrawalError,
} from './item-location.rules';

/** `P-84` · clase **E** (§4.37): los tres ejes de enum de `GET /admin/inventory/items`, DERIVADOS
 * del schema — ni una lista escrita a mano. */
const INVENTORY_STATUS_FILTER_VALUES: readonly InventoryStatus[] = Object.values(InventoryStatus);
const OWNER_TYPE_FILTER_VALUES: readonly OwnerType[] = Object.values(OwnerType);
const VAULT_ZONE_FILTER_VALUES: readonly VaultZone[] = Object.values(VaultZone);

/**
 * v1.36-sealed-alta (M-37, P-35) — proyección de los 4 campos aditivos del alta de SELLADO, ya
 * RESUELTOS y VALIDADOS server-side (mapeo TCGCSV «se fijan juntos» + imagen validada por host).
 * Todo `null` para raw/graded (los campos se ignoran) y para sellado sin mapeo / URL inválida.
 */
interface SealedItemMapping {
  tcgplayerProductId: number | null;
  tcgplayerGroupId: number | null;
  sealedImageUrl: string | null;
  sealedProductName: string | null;
}

/**
 * H-1 (SEC) — descriptor DIFERIDO del override manual de mercado del SELLADO. `resolveCreation`
 * SOLO lo VALIDA y lo devuelve; la escritura (`PriceReference isManualOverride=true` + `AuditLog`)
 * se aplica en el caller DENTRO de la misma transacción del alta y SOLO tras crear la pieza, de modo
 * que un rollback (o una línea fallida antes de crear el item) NUNCA deje un override huérfano.
 */
interface SealedManualOverride {
  cardId: string;
  gradeKey: string;
  priceMxnCents: number;
  tcgplayerProductId: number;
}

/** Resultado por línea del alta por lote (API_CONTRACT §DTOs — BatchInventoryLineResult). */
type BatchLineResult =
  | {
      index: number;
      ok: true;
      folios: string[];
      inventoryItemIds: string[];
      acquisitionCostCents?: number;
      // §ALTA-LOTE AL-22: estado de publicación de la línea (se calcula al responder; `resultJson` no lo guarda).
      published?: boolean;
      publishedCount?: number;
      unpublishedReason?: UnpublishedReason | null;
    }
  | { index: number; ok: false; error: { code: string; message: string } };

/** §ALTA-LOTE: lo que un lote `create` guarda en `InventoryBatch.resultJson`. */
interface StoredBatchResult {
  summary: { requested: number; createdItems: number; failedLines: number };
  results: BatchLineResult[];
  photoBodyHash?: string;
  bodyHash?: string;
  /** AL-23: presente mientras alguna pieza no tenga resultado final de publicación. */
  publishPending?: boolean;
  publication?: StoredPublication;
}

export interface BatchCreateInventoryResponse {
  batchKey: string;
  idempotentReplay: boolean;
  /** §FOTO FT-37: presente (`true`) solo cuando una confirmación `source:'photo'` repite un `batchKey` ya aplicado. */
  alreadyApplied?: true;
  summary: { requested: number; createdItems: number; failedLines: number };
  results: BatchLineResult[];
}

/** Resultado por línea de la publicación por lote (API_CONTRACT §DTOs — BulkPublishLineResult). */
type BulkPublishLineResult =
  | {
      index: number;
      inventoryItemId: string;
      ok: true;
      status: 'listed';
      salePriceCents: number;
      priceSource: 'manual' | 'derived';
    }
  | {
      index: number;
      inventoryItemId: string;
      ok: false;
      error: { code: string; message: string };
      // v1.26 (④, §M1): aditivo/opcional. Presente SOLO en la línea que escaló a la cola de
      // pendientes (PRICE_PENDING); es el id de la `PendingPriceEntry` open para deep-link de UI a M2.
      pendingPriceEntryId?: string;
    };

export interface BulkPublishResponse {
  summary: { requested: number; published: number; failedLines: number };
  results: BulkPublishLineResult[];
}

// ===== v1.28 (P-19, §4.26c) — publicar TODO =====

/** Detalle de un fallo de `publish-all` (API_CONTRACT §M1 — capado a 200 líneas). */
export interface PublishAllFailure {
  inventoryItemId: string;
  folio: string;
  error: { code: string; message: string };
  /** Presente SOLO cuando la línea escaló por priceless (④): deep-link a la cola M2. */
  pendingPriceEntryId?: string;
}

export interface PublishAllResponse {
  batchKey?: string;
  idempotentReplay: boolean;
  summary: {
    selected: number;
    published: number;
    /**
     * v2.1.1 (§4.36.5b-bis): CAMBIA DE SIGNIFICADO — de «no la toqué» a «la RE-VERIFIQUÉ y sigue
     * sana». Una pieza `listed` que vuelve a resolver precio cuenta aquí (no-op observable: no se
     * re-cobra y no cambia el precio, que no está persistido).
     */
    alreadyListed: number;
    pendingPrice: number;
    failed: number;
    /**
     * v2.1.1 (§4.36.5b-bis) — SUBCONJUNTO de `pendingPrice`, FUERA de la partición: piezas que
     * estaban `listed` y ya NO resuelven precio (escalaron a la cola y SIGUEN `listed`). Contesta la
     * pregunta del dueño: «de lo que ya estaba a la venta, ¿cuánto quedó roto?». No se puede deducir
     * de `pendingPrice` (mezcla lo que nunca estuvo publicado) ni de `alreadyListed`. El invariante
     * `selected = published + alreadyListed + pendingPrice + failed` NO cambia.
     */
    listedNowPending: number;
  };
  failures: PublishAllFailure[];
}

/** Tamaño del chunk server-side de `publish-all` (§4.26c: sin cap de SELECCIÓN, proceso acotado). */
export const PUBLISH_ALL_CHUNK_SIZE = 100;
/** Cap del DETALLE de fallos en la respuesta (el remanente se opera por la cola M2 `?context=inventory`). */
export const PUBLISH_ALL_FAILURES_CAP = 200;

// ===== v1.51 (fase 8, D10, criterio 125) — la cola «listas para publicar» =====

/**
 * Chunk del barrido de la cola de pendientes de publicación. **Mismo tamaño y misma razón que el de
 * `publish-all`**: memoria acotada y referencias/overrides en lote por chunk, sin N+1 por pieza.
 */
export const PENDING_PUBLISH_CHUNK_SIZE = PUBLISH_ALL_CHUNK_SIZE;

/**
 * Qué le falta a una pieza para estar a la venta (§11 `PendingPublishRowDTO.missing`).
 * ⭐ Errata SU-1 (§M1-SU, SU.2): `'location'` se CONSERVA en el tipo, dormido — el servidor no lo emite mientras
 * rija la fila de HECHOS «La ubicación (cajón) NO es requisito para publicar, por ahora».
 */
export type PendingPublishMissing = 'location' | 'price';

/** ⭐ M-2: reintentos inmediatos del disparador automático ante `503 BUSY_TRY_AGAIN` (además de la red `pending-publish`). */
const PUBLISH_TRIGGER_BUSY_RETRIES = 2;

/** ⭐ SU-1 (SU.3): el pronóstico de `previewPublication` — lo que `reevaluateForPublication` haría, sin escribir. */
export type PublishPreviewOutcome =
  | 'would_publish'
  | 'already_listed'
  | 'price_pending'
  | 'not_publishable'
  | 'not_found';

export interface PublishPreviewResult {
  inventoryItemId: string;
  outcome: PublishPreviewOutcome;
}

/**
 * v1.51.19 (§4.39m.8) — llave de emparejamiento **variante ↔ pieza** para el disparador (c). Incluye
 * `cardProductId` y `sealedProductId` porque **una promo y la versión del set base son variantes
 * distintas** (D7 / §4.39d) y **un ETB y un blíster también** (BLOQ-2b): resolver el precio de una
 * **no** vuelve publicable a la otra. *Una llave que las colapsara publicaría la carta equivocada.*
 */
function variantPublishMatches(
  ref: VariantPublishRef,
  piece: {
    cardId: string;
    productType: ProductType;
    gradeKey: string;
    finish: Finish;
    cardProductId: number | null;
    sealedProductId: string | null;
  },
): boolean {
  if (
    ref.cardId !== piece.cardId ||
    ref.productType !== piece.productType ||
    ref.finish !== piece.finish ||
    ref.gradeKey !== piece.gradeKey
  ) {
    return false;
  }
  // ⚠️ TRES estados, no dos, y colapsarlos sería un bug SILENCIOSO:
  //   `undefined` (clave ausente) = **sin restricción**  ·  `null` = **solo la del set base**
  //   número/uuid = **solo ese producto**
  // Un `?? null` aquí convertiría «no restrinjas» en «solo la base» y el disparo **dejaría fuera**
  // justo las promos — un fallo que se ve como un no-op y que nadie encontraría.
  if (ref.cardProductId !== undefined && ref.cardProductId !== piece.cardProductId) return false;
  if (ref.sealedProductId !== undefined && ref.sealedProductId !== piece.sealedProductId) {
    return false;
  }
  return true;
}

/**
 * Llave LÓGICA de dedupe de la cola de precio pendiente — **la misma que usa `escalatePending`**.
 * Se escribe aquí una vez para que el emparejamiento «pieza ↔ entrada abierta» no se haga con una
 * llave inventada en el sitio: *dos llaves distintas para la misma cola producen deep-links que
 * apuntan a la entrada equivocada*.
 *
 * ### ⚠️⚠️ v1.51.20 · **R3** — DOS DEFECTOS, Y LOS DOS ESTABAN EN ESTE DOCBLOCK
 * 1. **El comentario estaba pegado a la función equivocada.** Vivía sobre `variantPublishMatches`
 *    —que ya tiene el suyo— así que describía una función y documentaba otra. *Un docblock que
 *    describe a su vecino es peor que ninguno: el siguiente lector cree haber leído el contrato.*
 * 2. **Su afirmación de paridad era FALSA, y en un camino de dinero.** Decía «la misma que usa
 *    `escalatePending`» y enumeraba **CINCO** componentes; `escalatePending` dedupe por **SEIS**
 *    —incluye **`cardProductId`** (`pricing.service.ts`, dedupe por
 *    `(cardId, productType, gradeKey, finish, cardProductId, sealedProductId, status='open')`)—
 *    y `openPendingEntriesFor` **ni siquiera lo seleccionaba**.
 *
 * **Qué rompía, concretamente:** `buylist` **sí** abre entradas con `cardProductId` **no nulo** (una
 * promo, un deck exclusive). Con cinco componentes, **una promo y su versión del set base
 * colapsaban en la misma llave** ⇒ el deep-link de `pending-publish` podía llevar al operador **a la
 * entrada de OTRO producto**, y el cierre simétrico de la cola podía apagar el aviso equivocado.
 * *Es exactamente la fusión money-unsafe que D7/§4.29d prohíbe, por la puerta de una llave con un
 * componente de menos.*
 *
 * ⚠️ **`cardProductId` aquí es el `Int` de TCGplayer** (el de `InventoryItem`/`PendingPriceEntry`),
 * **no** el uuid `String` de `PriceReference.cardProductId`. Son dos identificadores distintos con el
 * mismo nombre en este repo (ver `VariantPublishRef`).
 *
 * ⭐ Techlead D-1 (sobre `8a10153e`): la SERIALIZACIÓN es la única del repo para esta clave
 * (`serializeSaleQueueKey`, `modules/pricing/sale-queue-key.ts`) — la misma con la que el barrido VQ de
 * `price-sync` casa filas. Antes aquí era un `|`.join con `''` y allí un `JSON.stringify`: dos formas
 * de escribir la misma clave. Se enumeran los seis componentes a la vista (R3 lo vigila).
 */
function pendingQueueKey(k: {
  cardId: string;
  productType: ProductType;
  gradeKey: string;
  finish: Finish;
  cardProductId?: number | null;
  sealedProductId?: string | null;
}): string {
  return serializeSaleQueueKey({
    cardId: k.cardId,
    productType: k.productType,
    gradeKey: k.gradeKey,
    finish: k.finish,
    cardProductId: k.cardProductId,
    sealedProductId: k.sealedProductId,
  });
}

/**
 * v1.51 (fase 8) — el estado de publicación de UNA pieza, ya calculado.
 *
 * `missing: []` ⇒ **no le falta nada**: no entra a la cola porque la auto-publicación ya la sacó (o
 * la sacará en el siguiente intento). `pendingPriceEntryId` solo tiene sentido con `'price'`.
 */
export interface PendingPublishState {
  missing: PendingPublishMissing[];
  /** Llave de la cola de M2 con la que se busca la entrada `open`. Solo con `'price'`. */
  pendingQueueKey?: string;
  resolvedSalePriceCents: number | null;
  /**
   * 💰 v1.83.1 (`API_CONTRACT §M11-SP.12.4`) — `P` de la pieza: `saleDisplayCentsOf` sobre la MISMA derivación que
   * `resolvedSalePriceCents` (con precio del dueño, SU `P` tal cual). `null` ⇔ `resolvedSalePriceCents` `null`.
   */
  resolvedDisplayPriceCents: number | null;
  /** 💰 v1.83 (§M11-SP.1): de qué peldaño salió el precio — SOLO sellado (`undefined` en raw/graded). */
  sealedPriceOrigin?: SealedPriceOrigin;
  priceBasis: PriceBasis | null;
  /**
   * ⭐ v1.80.8.7 (S-1, API_CONTRACT §M1 `M1-SFP` punto 2) — **por qué HOY no se publica por precio**: el
   * veredicto de la MISMA derivación pura que decide `missing` (⛔ no la fila `PendingPriceEntry` abierta, que
   * puede no existir o traer el motivo con que nació). `null` sin `'price'` en `missing`, y `null` con
   * `'price'` ⇔ gradeada sin identidad de slab (sin variante no hay motivo de mercado — regla del contrato).
   */
  pendingReason: PendingReason | null;
}

/**
 * Contexto de precio de publicación izado UNA VEZ por request/chunk (pago mínimo BE-25):
 * reglas de venta + spreads de sellado + referencias y overrides M-30 EN LOTE. Lo comparten
 * `bulkPublish` y `publishAll` — el pipeline por-pieza es IDÉNTICO por contrato (§4.26c).
 */
interface PublishPricingCtx {
  /** v2.0 (P-48, §4.36.2): la CURVA izada UNA vez por request/corrida (BE-25). */
  curve: PricingCurve;
  /** v1.80.8.5 (`M2-PF`, MONEY): la política del guardarraíl de VENTA, izada junto a la curva. */
  premiumFloorPolicy: PremiumFloorPolicy;
  sealed: { spreadPctBySubtype: Record<string, number>; fallbackPct: number; sourceOn: boolean };
  /**
   * 💰 v1.83.1 (§M11-SP.12.3): los diales de IVA, izados UNA vez con el resto del contexto: el `L` equivalente del
   * precio del dueño y el `P` de las proyecciones admin salen de ellos (⛔ jamás leídos por pieza).
   */
  ivaDials: IvaDials;
  refs: Map<string, PriceInfo>;
  variantOverrides: Map<string, VariantPriceOverride>;
  /**
   * 💰 v1.116⟨ids⟩ (API_CONTRACT §IDS.2/.4, I-3) — la decisión del CUERPO ÚNICO (`SaleDecisionService`) para las piezas cuya
   * versión NO es (inglés, sin liga), por id. `ok:false` ⇒ no se publica y ⛔ NO se escala (sin `PendingPriceEntry`): vuelve
   * sola cuando el mercado llega. Una pieza de versión ausente del mapa no se publica (falla cerrado).
   */
  versions?: Map<string, { ok: true; listCents: number; basis: PriceBasis } | { ok: false; reason: string }>;
  /**
   * ⭐ §PISO-COSTO F0 (MP-2/MP-3) — la decisión del CUERPO ÚNICO (`SaleDecisionService.decide`) para las piezas raw/graded de
   * versión (en, sin liga) SIN precio a mano, por id: la MISMA decisión que catálogo y carrito (misma referencia con la retención del
   * candado, misma curva y mismo guardarraíl). Antes la cola calculaba con `decideSalePrice` + `getReferencesBatch` por su cuenta.
   * `reason` = `premium_at_floor` | `no_market`. Ausente del mapa ⇒ no se publica (falla cerrado).
   */
  live?: Map<string, { ok: true; listCents: number; basis: PriceBasis } | { ok: false; reason: string }>;
}

/**
 * Pieza publicable (fila InventoryItem + su carta + 💰 v1.83 el precio del dueño de su producto), como la consumen
 * los pipelines de publish. `sealedProduct` en el `include` es OBLIGATORIO (SP-3): una lectura que lo olvide no
 * produce un `PublishableItem` y no compila al llegar a la derivación.
 */
const PUBLISHABLE_INCLUDE = { card: true, ...SEALED_SALE_PRICE_INCLUDE } as const;
type PublishableItem = Prisma.InventoryItemGetPayload<{ include: typeof PUBLISHABLE_INCLUDE }>;

/**
 * Resultado de la resolución de precio de publicación de UNA pieza:
 *  - `ok:true` → precio resuelto (manual por pieza o derivado con la precedencia v1.28).
 *  - `ok:false` → PRICE_PENDING: la variante NO tiene precio resoluble; YA se escaló a la cola
 *    (④, idempotente) y la pieza NO debe publicarse (money-safe: jamás se lista sin precio).
 */
type PublishPriceResolution =
  | { ok: true; salePriceCents: number; priceSource: 'manual' | 'derived' }
  | { ok: false; message: string; pendingPriceEntryId?: string };

/**
 * v1.51 (fase 8, §4.39m.1) — **LA MISMA DECISIÓN DE PRECIO, SIN ESCRIBIR NADA.**
 *
 * `derivePublishSalePrice` responde *«¿tiene esta pieza un precio de venta resoluble, y cuál?»*.
 * `resolvePublishSalePrice` es **esto MISMO más el efecto**: escalar a la cola de precio pendiente
 * cuando no resuelve, y cerrarla cuando sí (salida simétrica §4.36.5c).
 *
 * ### Por qué hacía falta partirlo, y por qué NO es una segunda copia de la precedencia
 * La cola `GET /admin/inventory/pending-publish` necesita **exactamente esta pregunta** por fila. Si
 * llamara a `resolvePublishSalePrice`, **un GET escribiría**: abriría y cerraría `PendingPriceEntry`
 * por el mero hecho de que alguien mire la pantalla — una lectura con efectos, y encima sobre la cola
 * de otro módulo. Y reimplementar la precedencia en la cola daría **dos verdades sobre el mismo
 * dinero**: la cola diría «le falta precio» y el publish diría que no, o al revés.
 * **Un cuerpo, dos lectores:** aquí vive la precedencia; el efecto vive **una capa más arriba**.
 */
interface PendingVariantKey {
  cardId: string;
  productType: ProductType;
  gradeKey: string;
  finish: Finish;
  /**
   * ⚠️ v1.51.20 · **R3** — **EL SEXTO COMPONENTE, Y ES MONEY-SAFE.** `escalatePending` dedupe **con**
   * `cardProductId` desde v1.30 (§4.29d) y `buylist` **sí** abre entradas con él poblado; el eje de
   * inventario escalaba y cerraba **sin él**, o sea **bajo la llave del set base**. Efecto: resolver
   * el precio de la versión base podía **cerrar el aviso de la promo** (y al revés), que es
   * exactamente la fusión que D7 prohíbe. `null`/ausente = línea de set base (conducta previa).
   * Es el **`Int` de TCGplayer** (`InventoryItem.cardProductId`), no el uuid de `PriceReference`.
   */
  cardProductId?: number | null;
  sealedProductId?: string | null;
}
type PublishPriceDerivation =
  | {
      ok: true;
      salePriceCents: number;
      priceSource: 'manual' | 'derived';
      /**
       * 💰 v1.83.1 (§M11-SP.12.3): `P` fijo del dueño (sellado con precio de producto) o `null`; `salePriceCents` es
       * entonces su `L` equivalente. Las proyecciones de `P` lo pasan a `saleDisplayCentsOf`.
       */
      fixedDisplayCents: number | null;
      /** 💰 v1.83 (§M11-SP.1): solo sellado — de qué peldaño salió. */
      sealedOrigin?: SealedPriceOrigin;
      /**
       * §11 `PendingPublishRowDTO.priceBasis` — **QUÉ determinó el monto**, con el MISMO enum que
       * usan ficha, catálogo y compra. La cola lo enseña para que el operador vea de dónde salió el
       * precio de una pieza que solo espera ubicación, sin abrir otra pantalla.
       */
      priceBasis: PriceBasis;
      /**
       * ⚠️ Viaja **también en el éxito**, y a propósito: el cierre simétrico de la cola (§4.36.5c)
       * tiene que usar **la MISMA clave** que habría usado la escalada. Recalcularla en el
       * llamador sería reabrir la puerta a que entrada y salida no coincidan — que es exactamente
       * el defecto que `settlePendingForVariant` vino a cerrar. `null` en la rama de precio
       * MANUAL, donde no hay variante que consultar.
       */
      pendingKey: PendingVariantKey | null;
    }
  | {
      ok: false;
      message: string;
      /**
       * Clave de la variante con la que se escala/consulta la cola de precio pendiente.
       *
       * ⚠️ v1.53 (§4.40.4c) — **`null` ⇒ NO se encola, y no es lo mismo que «no hay precio».** La
       * cola de M2 es POR VARIANTE (`cardId|productType|gradeKey|finish`); una `graded` sin
       * identidad de slab **no tiene variante**, así que no hay entrada que abrir ni que cerrar.
       * Lo que le falta no es un precio: es saber **QUÉ SLAB ES**. Encolarla bajo una clave
       * inventada metería en la cola del dueño un aviso de mercado sobre una pieza cuyo mercado
       * nadie puede consultar. Se repara capturando empresa+grado (§4.40.5b) y entra al censo
       * §4.40.8.
       */
      pendingKey: PendingVariantKey | null;
      /** `null` para sellado (su escalada no lleva razón de curva). */
      pendingReason: PendingReason | null;
    };

/**
 * [MONEY · WS-E] Allowlist de status de ORIGEN seguros para publicar a `listed`.
 *
 * SOLO se puede forzar `status → 'listed'` una pieza que HOY esté en un status seguro. El checkout
 * reserva por `status IN ('listed','in_stock')` (orders.service.ts) → si dejáramos re-publicar una
 * pieza `reserved` (orden con PaymentIntent vivo), `in_custody`/`picking`/`shipped`/`delivered` (ya
 * de un cliente), `lost`/`damaged` (sin existencia física real) o `withdrawn`, un segundo checkout la
 * reservaría para OTRO comprador → **double-sell / inventario fantasma** (dos clientes por una pieza).
 *
 * `in_stock` → se publica. `listed` → **no-op idempotente** (ya publicada). Cualquier otro status →
 * `ITEM_NOT_PUBLISHABLE` por-línea (no tumba el resto del lote). El status es del `InventoryItem` en
 * BD (server-side), nunca del DTO del cliente.
 *
 * NOTA (arquitecto): el contrato §M1 (WS-E, bulk-publish) debería especificar EXPLÍCITAMENTE el
 * conjunto de status de origen permitido; hoy solo describe el error `PRICE_PENDING` por-línea.
 */
const PUBLISHABLE_ORIGIN_STATUSES: ReadonlyArray<InventoryStatus> = ['in_stock', 'listed'];
/** Estados a los que solo se llega desde la venta: una pieza publicada que hoy está aquí SÍ salió a la venta. */
const SOLD_ON_STATUSES: ReadonlyArray<InventoryStatus> = ['reserved', 'picking', 'in_custody', 'shipped', 'delivered'];
/** §ALTA-LOTE AL-32: bajas; el alta por lote las dice `removed`. */
const REMOVED_STATUSES: ReadonlyArray<InventoryStatus> = ['lost', 'damaged', 'withdrawn'];

/**
 * ⭐ v1.80.8.7 (API_CONTRACT §M1 `M1-SFP` punto 1, ARCHITECTURE §4.36.5 (c-quater), criterio 255; cierra
 * `D-SFP-1`) — lo que la bitácora del `PATCH /admin/inventory/items/:id` registra de una pieza: las DOS
 * claves siempre, aunque solo cambie una (quien lea la fila no reconstruye la otra).
 */
export interface ItemAuditState {
  status: InventoryStatus;
  listPriceCents: number | null;
  /**
   * 💰 PT-IDS-2 (pentester, pase `db202174`) — la VERSIÓN de la pieza (§IDS: el idioma mueve ±25 % de precio y de
   * patrimonio). Quien la pasa en `read` y en `written` hace que un cambio de `language` deje fila y que la fila lleve
   * `language` + `cardProductId` en `before`/`after`. Sin cambio de versión, la fila es la de siempre (sin estas claves).
   */
  version?: { language: CardLanguage; cardProductId: number | null };
}

/** Quién hizo el `PATCH` (el `actor` que `updateItem` recibe del controlador). */
type ItemAuditActor = { id: string; role: Role } | undefined;

/**
 * ⭐ v1.80.8.7 — **EL ÚNICO cuerpo del `before/after` de `inventory.item_updated`** (SFP-6: un segundo literal
 * de la acción en `inventory/` es rojo). Devuelve `null` si ni `status` ni `listPriceCents` ni la versión cambian (valor
 * escrito = valor leído): un `PATCH` solo de identidad, o con el mismo precio, no deja fila (SFP-4). PT-IDS-2: cambiar el
 * idioma SÍ deja fila, con `language`/`cardProductId` en los dos lados.
 * `fields` = claves del cuerpo saneado, en orden alfabético.
 */
export function itemUpdatedAudit(
  read: ItemAuditState,
  written: ItemAuditState,
  fields: string[],
): { action: string; before: ItemAuditRow; after: ItemAuditRow & { fields: string[] } } | null {
  const versionChanged =
    read.version != null &&
    written.version != null &&
    (read.version.language !== written.version.language || read.version.cardProductId !== written.version.cardProductId);
  if (read.status === written.status && read.listPriceCents === written.listPriceCents && !versionChanged) return null;
  // PT-IDS-2: con cambio de versión, las DOS claves de la versión van en los dos lados (como `status`/`listPriceCents`).
  const v = (s: ItemAuditState) => (versionChanged && s.version ? { language: s.version.language, cardProductId: s.version.cardProductId } : {});
  return {
    action: 'inventory.item_updated',
    before: { status: read.status, listPriceCents: read.listPriceCents, ...v(read) },
    after: { status: written.status, listPriceCents: written.listPriceCents, ...v(written), fields: [...fields].sort() },
  };
}

/** La fila de `inventory.item_updated` tal como se escribe: `{status, listPriceCents}` y, si cambió la versión, ésta. */
type ItemAuditRow = { status: InventoryStatus; listPriceCents: number | null; language?: CardLanguage; cardProductId?: number | null };

/**
 * ⭐ v1.80.8.7 — escribe la fila de `itemUpdatedAudit` **con el handle `tx` de la escritura** que audita: si el
 * `INSERT` falla, la `$transaction` se revierte y el cambio NO se confirma (SFP-3). La llaman los dos caminos
 * de `updateItem` (no publicante, tras `guardedItemUpdate`; publicante, dentro de `claimListed`). ⛔ Ni en el
 * controlador ni después del `commit`: un precio sin su bitácora es lo que el criterio 255 prohíbe.
 */
async function writeItemUpdatedAudit(
  tx: Prisma.TransactionClient,
  actor: ItemAuditActor,
  id: string,
  read: ItemAuditState,
  written: ItemAuditState,
  fields: string[],
): Promise<void> {
  const diff = itemUpdatedAudit(read, written, fields);
  if (diff == null) return;
  await tx.auditLog.create({
    data: {
      actorUserId: actor?.id ?? null,
      actorRole: actor?.role ?? null,
      action: diff.action,
      entityType: 'InventoryItem',
      entityId: id,
      before: diff.before as unknown as Prisma.InputJsonValue,
      after: diff.after as unknown as Prisma.InputJsonValue,
    },
  });
}

/** Claves del cuerpo saneado del `PATCH` que viajan (las `undefined` no son parte del cuerpo). */
function patchKeys(patch: object): string[] {
  return Object.entries(patch)
    .filter(([, v]) => v !== undefined)
    .map(([k]) => k);
}

/**
 * [v1.20 §4.20e] Allowlist de status AJUSTABLES por levantamiento físico. Solo una pieza de
 * PLATAFORMA que hoy esté `in_stock`/`listed` admite `perdida | danada | error_captura`; una
 * `reserved` (orden con PaymentIntent vivo), `in_custody`/`picking`/`shipped`/`delivered`
 * (bóveda/envío de cliente) o ya terminal (`lost|damaged|withdrawn`) se resuelve por su flujo
 * dueño (M3/M4/`mark` + reposición) — NUNCA por ajuste → 422 ITEM_NOT_ADJUSTABLE.
 */
const ADJUSTABLE_ORIGIN_STATUSES: ReadonlyArray<InventoryStatus> = ['in_stock', 'listed'];

/**
 * Respuesta del ajuste (API_CONTRACT §DTOs — InventoryAdjustmentResponse, v1.20.1):
 *  - `adjustmentIds` (plural) SUSTITUYE al singular `adjustmentId`: con `encontrada` y qty>1 hay
 *    UNA fila InventoryAdjustment por pieza (M-24) y se devuelven TODAS, alineadas 1:1 con
 *    `inventoryItemIds`/`folios` (longitud 1 en los otros motivos).
 *  - `idempotentReplay`: true SOLO cuando un `batchKey` ya procesado repite la respuesta guardada;
 *    false en todo procesamiento nuevo (y siempre false sin batchKey / motivos ≠ encontrada).
 */
export interface InventoryAdjustmentResponse {
  adjustmentIds: string[];
  reason: AdjustmentReason;
  inventoryItemIds: string[];
  folios: string[];
  fromStatus: InventoryStatus | null;
  toStatus: InventoryStatus;
  idempotentReplay: boolean;
}

/**
 * P-29 — respuesta de la baja rápida por cantidad (POST /admin/inventory/items/bulk-remove).
 * `removed === requested` SIEMPRE en el camino feliz (la operación es atómica: o baja las N o
 * lanza 422 INSUFFICIENT_STOCK sin bajar ninguna). Los arrays van alineados 1:1 (una fila
 * InventoryAdjustment + un InventoryMovement por pieza dada de baja).
 *
 * v1.35 — `batchKey?` (presente SOLO si vino en el request) + `idempotentReplay`: `true` SOLO cuando
 * un `batchKey` ya procesado repite la respuesta guardada (mismo `200`, sin re-bajar); `false` en todo
 * procesamiento nuevo (y siempre `false` sin `batchKey`). Paridad total con `InventoryAdjustmentResponse`.
 */
export interface BulkRemoveResponse {
  batchKey?: string;
  idempotentReplay: boolean;
  removed: number;
  requested: number;
  reason: AdjustmentReason;
  toStatus: InventoryStatus;
  inventoryItemIds: string[];
  folios: string[];
  adjustmentIds: string[];
}

/** §BALL-ASC C — condición del CAS de la baja rápida: cada id con el `language`/`cardProductId` que se LEYÓ. */
function groupByStoredVersion(
  pieces: readonly { id: string; language: CardLanguage; cardProductId: number | null }[],
): Prisma.InventoryItemWhereInput[] {
  const groups = new Map<string, { ids: string[]; language: CardLanguage; cardProductId: number | null }>();
  for (const p of pieces) {
    const key = `${p.language}|${p.cardProductId}`;
    const g = groups.get(key) ?? { ids: [], language: p.language, cardProductId: p.cardProductId };
    g.ids.push(p.id);
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({ id: { in: g.ids }, language: g.language, cardProductId: g.cardProductId }));
}

/**
 * P-31 — columnas del export de inventario a .xlsx (una fila por PIEZA/folio). El orden fija el
 * layout de la hoja. `key` mapea a la fila que arma `buildExportRows`.
 */
export const INVENTORY_EXPORT_COLUMNS: ReadonlyArray<{ header: string; key: string; width: number }> = [
  { header: 'Folio', key: 'folio', width: 14 },
  { header: 'Carta', key: 'card', width: 28 },
  { header: 'Set', key: 'set', width: 26 },
  { header: 'Número', key: 'number', width: 10 },
  { header: 'Rareza', key: 'rarity', width: 18 },
  { header: 'Tipo', key: 'productType', width: 10 },
  { header: 'Acabado', key: 'finish', width: 20 },
  { header: 'Condición', key: 'condition', width: 20 },
  { header: 'Certificado', key: 'certNumber', width: 16 },
  { header: 'Cantidad', key: 'quantity', width: 10 },
  { header: 'Estado', key: 'status', width: 12 },
  { header: 'Ubicación', key: 'location', width: 18 },
  { header: 'Origen', key: 'origin', width: 20 },
  { header: 'Costo MXN', key: 'costMxn', width: 12 },
  { header: 'Precio mercado MXN', key: 'marketMxn', width: 18 },
  { header: 'Precio compra MXN', key: 'buyMxn', width: 18 },
  // 💰 v1.83.2 (API_CONTRACT §M11-SP.13.4, Q-4): la 17 se rotula por su ESCALA (`L`, antes de IVA) y la 18 lleva lo
  // que TECLEÓ el dueño para el producto (`P`, con IVA), exacto. Las dos salen de `manualSaleOf` (un solo camino);
  // ⛔ el export no lee diales ni deriva una escala desde la otra (§M1: STORED, sin derivar).
  { header: 'Precio venta antes de IVA MXN', key: 'sellMxn', width: 18 },
  { header: 'Precio del producto con IVA MXN', key: 'productDisplayMxn', width: 22 },
  // v1.116⟨ids⟩ (API_CONTRACT §IDS.4): al FINAL, sin mover las 18 de hoy. Cabecera 20 «Liga» desde v1.116.6 (HECHOS 2026-11-04).
  { header: 'Idioma', key: 'language', width: 10 },
  { header: 'Liga', key: 'stamp', width: 14 },
];

/** v1.116⟨ids⟩ (§IDS.4): textos admin de las columnas 19/20 del export. */
const EXPORT_LANGUAGE_TEXT: Record<CardLanguage, string> = { en: 'Inglés', es: 'Español' };
const EXPORT_STAMP_TEXT: Record<StampType, string> = {
  prize_pack: 'Prize Pack',
  league: 'Liga',
  championship: 'Campeonato',
  prerelease: 'Prerelease',
  staff: 'Staff',
  event_promo: 'Promo de evento',
};

/**
 * v2.1.9 (S49-R4) — **lista blanca de `InventoryItem` para las respuestas de BACK-OFFICE (M1).**
 *
 * `updateItem`, `moveItem`, `markItem` y `createLocation` devolvían la entidad Prisma cruda. Hoy
 * `InventoryItem` no guarda ni PII ni secretos, así que esta lista **no cambia nada visible**: fija
 * la forma ACTUAL para que la próxima columna del schema no se auto-publique. Es la misma doctrina
 * que `toAdminSellRequestDTO` (buylist) y `toAdminShipmentRow` (envíos).
 *
 * Es explícitamente una lista de columnas de **back-office**: costo (`acquisitionCostCents`),
 * procedencia (`acquisitionType`, `sourceSellRequestItemId`) y ubicación (`locationId`) NO viajan a
 * superficies de cliente — para eso están `HoldingDTO` (§3) y `ListingDTO` (§DTOs), que se
 * construyen aparte y NO deben "unificarse" con esta.
 */
function toAdminInventoryItemRow(i: {
  id: string;
  folio: string;
  cardId: string;
  productType: ProductType;
  rawCondition: RawCondition | null;
  sealedSubtype: SealedSubtype | null;
  sealedCondition: SealedCondition | null;
  gradingCompany: GradingCompany | null;
  gradeValue: string | null;
  certNumber: string | null;
  locationId: string | null;
  ownerType: OwnerType;
  ownerUserId: string | null;
  ownershipStatus: OwnershipStatus | null;
  status: InventoryStatus;
  finish: Finish;
  listPriceCents: number | null;
  acquisitionType: AcquisitionType;
  acquisitionCostCents: number | null;
  acquisitionPct: number | null;
  sourceSellRequestItemId: string | null;
  tcgplayerProductId: number | null;
  tcgplayerGroupId: number | null;
  sealedImageUrl: string | null;
  sealedProductName: string | null;
  sealedProductId: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: i.id,
    folio: i.folio,
    cardId: i.cardId,
    productType: i.productType,
    rawCondition: i.rawCondition,
    sealedSubtype: i.sealedSubtype,
    sealedCondition: i.sealedCondition,
    gradingCompany: i.gradingCompany,
    gradeValue: i.gradeValue,
    certNumber: i.certNumber,
    locationId: i.locationId,
    ownerType: i.ownerType,
    ownerUserId: i.ownerUserId,
    ownershipStatus: i.ownershipStatus,
    status: i.status,
    finish: i.finish,
    listPriceCents: i.listPriceCents,
    acquisitionType: i.acquisitionType,
    acquisitionCostCents: i.acquisitionCostCents,
    acquisitionPct: i.acquisitionPct,
    sourceSellRequestItemId: i.sourceSellRequestItemId,
    tcgplayerProductId: i.tcgplayerProductId,
    tcgplayerGroupId: i.tcgplayerGroupId,
    sealedImageUrl: i.sealedImageUrl,
    sealedProductName: i.sealedProductName,
    sealedProductId: i.sealedProductId,
    createdAt: i.createdAt,
    updatedAt: i.updatedAt,
  };
}

/** v2.1.9 (S49-R4) — lista blanca de `VaultLocation` (M1 · ubicaciones CAJA/FILA/SLOT). */
function toVaultLocationDTO(l: {
  id: string;
  zone: VaultZone;
  box: string;
  row: string;
  slot: string;
  label: string;
  isActive: boolean;
  createdAt: Date;
}) {
  return {
    id: l.id,
    zone: l.zone,
    box: l.box,
    row: l.row,
    slot: l.slot,
    label: l.label,
    isActive: l.isActive,
    createdAt: l.createdAt,
  };
}

@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly settings: SettingsService,
    // v1.39 (P-38, §4.34d): auditoría del precio manual del sellado (`inventory.sealed_manual_market`).
    // @Optional() — el módulo lo provee (AuditModule es @Global); los tests unitarios que construyen
    // el servicio con 3 args lo dejan `undefined` (el precio manual se ejercita sin auditor en unit).
    @Optional() private readonly audit?: AuditService,
    // 💰 v1.80.8.9 (`M2-VQ9` punto 1): el barrido VQ al final de `publishAll` — el MISMO cuerpo que el final del
    // `price-sync` completo (`PricingModule` lo exporta; este módulo ya lo importa). @Optional() por los tests
    // unitarios que construyen el servicio con 3 args: sin él, `publishAll` registra `logger.error` (falla-seguro)
    // en vez de saltarse el barrido en silencio — y VQ-10 (integración, DI real) mide que en la app SÍ barre.
    @Optional() private readonly priceSync?: PriceSyncJobService,
    // 💰 v1.113⟨portada⟩ (M-94, API_CONTRACT §DYN.5.3): publicar una pieza, «Publicar todo» y el precio a mano recalculan el
    // precio del día. ⛔ Sin `@Optional()` (en la app es obligatorio, `PricingModule` lo exporta); el `?` es solo por los
    // unitarios que construyen el servicio a mano.
    private readonly listingPrices?: ListingPriceService,
    // 💰 v1.116⟨ids⟩ (§IDS.2): el cuerpo único para las versiones (español / liga). ⛔ Sin `@Optional()` (v1.116.5, nota de QA):
    // en la app es obligatorio (`PricingModule` lo exporta; si falta, Nest no arranca). El `?` es solo por posición y por los
    // unitarios que construyen a mano; sin él las versiones fallan cerradas (`no_decider` / sin referencia).
    private readonly decider?: SaleDecisionService,
    // 💰 v1.116.4⟨ids⟩ (API_CONTRACT §IDS.2 «Valor de patrimonio» `IDS-PAT`, D-IDS-R): la puerta del valor del export
    // («Precio mercado MXN»). ⛔ Sin `@Optional()`: en DI es obligatoria; el `?` es solo por posición y por los unitarios que
    // construyen a mano, y sin ella el export revienta (no hay «camino de siempre»).
    private readonly patrimony?: PatrimonyValuationService,
    // §CONSOLAS-ANCLA regla 1. @Optional solo por los unitarios que construyen a mano; en la app siempre se inyecta.
    @Optional() private readonly evidence?: PriceEvidenceService,
  ) {}

  /**
   * Alta de item (M1). Folio legible INV-000123 (secuencia). Para aportación en
   * especie: costo = referencia del día × pct (default 70). Si no hay referencia
   * → 422 PRICE_PENDING + cola de precio pendiente (nunca se descarta).
   */
  async createItem(dto: CreateItemDto, actorUserId: string, actorRole?: Role) {
    // 💰 v1.83 (§M11-SP.4): validación del DTO → ESTA regla → guardas de hoy. Antes de leer o escribir nada.
    assertSealedPriceWriters([sealedPriceLineOf(dto)], { role: actorRole });
    const r = await this.resolveCreation(dto, actorUserId);

    // v1.1: sellado = precio SIEMPRE manual (MXN). Obligatorio para PUBLICAR: sin
    // listPriceCents el sellado queda "precio pendiente" (no aparece en Compra). Se escala
    // a la cola de precio pendiente para que el dueño lo fije (regla transversal).
    // FIX (fix/variant-composition-regression): la escalación del ALTA debe usar la MISMA clave de
    // MERCADO que el PUBLISH (`sealed:tcg:<productId>` + `sealedProductId`), NO el legacy `'sealed'`.
    // Antes el alta escalaba con `r.gradeKey='sealed'` y sin `sealedProductId`, mientras el publish
    // escala con `sealed:tcg:<productId>` + `sealedProductId` → DOS `PendingPriceEntry` open para la
    // MISMA pieza (dos filas «FIJAR PRECIO» en M2). El resolver del sellado consume `sealed:tcg:<id>`
    // (no el legacy), así que fijar precio sobre la fila legacy escribía una `PriceReference` que el
    // resolver IGNORA → la pieza seguía impublicable. Unificando la clave, alta y publish DEDUPEAN en
    // UNA sola entrada por `(item / sealedProductId / clave de mercado)`. Sellado legacy sin mapping
    // (sin `tcgplayerProductId`) mantiene el comportamiento seguro: cae a `'sealed'`, sin duplicar.
    if (r.sealedNeedsEscalate) {
      // P-79(d) + motivo: clave y razón las decide `escalateSealedAltaIfPriceless` (UNA para los tres
      // caminos de alta); solo escala si el precio no resuelve, y con `reason='no_market'`.
      await this.escalateSealedAltaIfPriceless(r, dto.productType);
    }

    const folio = await this.prisma.nextFolio();
    // H-1 (SEC): alta + override manual en UNA transacción. El override del sellado (si aplica) se
    // persiste AQUÍ, tras crear la pieza y dentro de la misma tx → sin override sin pieza, ni pieza
    // sin su override; un fallo revierte AMBOS (no queda `PriceReference isManualOverride` huérfano).
    const item = await this.prisma.$transaction(async (tx) => {
      const created = await this.createItemRow(tx, this.buildItemData(dto, r, folio));
      await tx.inventoryMovement.create({
        data: {
          itemId: created.id,
          toLocationId: dto.locationId,
          toStatus: 'in_stock',
          reason: MovementReason.alta,
          actorUserId,
          note: dto.acquisitionType,
        },
      });
      if (r.sealedManualOverride) {
        await this.applySealedManualOverride(r.sealedManualOverride, actorUserId, tx);
      }
      return created;
    });
    // ⭐ SU.8 (API_CONTRACT §M1-SU, ARCHITECTURE §4.65 (h)) — el alta es el disparador que antes era el `move`.
    // Después del commit, best-effort (`publishCreated`). El `status` del `201` es el RESULTANTE: `listed` solo si el
    // cuerpo publicó; en cualquier otro caso (sin precio, guarda, fallo capturado) el de la fila creada (`in_stock`).
    const pub = await this.publishCreated([item.id], 'alta', [item.folio]);
    const published = pub.some((p) => p.inventoryItemId === item.id && p.outcome === 'published');
    return {
      id: item.id,
      folio: item.folio,
      status: published ? InventoryStatus.listed : item.status,
      acquisitionCostCents: r.acquisitionCostCents,
    };
  }

  /**
   * ⭐ SU.8 (API_CONTRACT §M1-SU, SU.8.2) — **el alta dispara la publicación**, con el MISMO cuerpo
   * (`reevaluateForPublication`): ids y nada más, ⛔ sin copia del pipeline ni precio/`status` del llamador.
   *
   * Lo llaman `createItem`, `batchCreate` y `adjustFound` **después del commit** y **solo en el procesamiento
   * fresco** (nunca en el replay idempotente ni en la rama P2002: re-publicaría lo que el operador retiró entre la
   * primera petición y el replay).
   *
   * **Best-effort, y más estricto que el `move`** (`tryAutoPublish` no captura): el alta suelta no tiene clave de
   * idempotencia, así que un `500` después del commit invitaría a reintentar ⇒ pieza duplicada. Un fallo aquí se
   * registra (con los folios) y devuelve `[]`: la pieza queda `in_stock`, visible en `pending-publish` o en M1.
   */
  private async publishCreated(
    ids: string[],
    trigger: 'alta' | 'alta_lote' | 'encontrada',
    folios: readonly string[] = [],
  ): Promise<PublishReevaluationResult[]> {
    if (ids.length === 0) return [];
    try {
      // §ALTA-LOTE AL-23: el lote y su reintento solo publican lo que NUNCA se publicó (candado atómico en `claimListed`), así que
      // dos corridas sobre la misma pieza no la publican dos veces y lo retirado a mano sigue retirado.
      return trigger === 'alta_lote' ? await this.reevaluateForPublication(ids, { neverListedOnly: true }) : await this.reevaluateForPublication(ids);
    } catch (e) {
      this.logger.warn(
        `publish trigger (${trigger}): no se pudo reevaluar ${ids.length} pieza(s) recién creada(s) ` +
          `[${folios.join(', ')}]; quedan in_stock (${e instanceof Error ? e.message : String(e)})`,
      );
      return [];
    }
  }

  /**
   * v1.16-master-set — resuelve/valida el alta de UNA línea (carta, shape por tipo, acabado, costo de
   * aportación) SIN escribir el item. Extraído de `createItem` para que el ALTA POR LOTE reuse
   * EXACTAMENTE la misma lógica (SEC-A1: costo de aportación derivado server-side). Lanza
   * BusinessException (NOT_FOUND / VALIDATION_ERROR / FINISH_NOT_AVAILABLE / PRICE_PENDING) sin crear
   * nada; para aportación sin referencia escala el pendiente (igual que antes) y lanza PRICE_PENDING.
   */
  private async resolveCreation(
    dtoIn: CreateItemDto | BatchInventoryItemInput,
    _actorUserId?: string,
    // §PISO-COSTO F0b: `false` SOLO para el ajuste «encontrada» (`AdjustmentFoundItemInput` no declara `acquisitionCostCents`: una pieza
    // hallada no tiene factura de compra). Esa pieza nace «costo desconocido» y aparece en «Piezas sin costo» (atajo opcional).
    opts: { requireCostOnPurchase?: boolean } = {},
  ): Promise<{
    card: Card;
    finish: Finish;
    gradeKey: string;
    acquisitionCostCents: number | null;
    // v1.95⟨pnl-finanzas⟩ (§4.44.f-quater, IVA-15): el IVA acreditable del costo, CONGELADO al capturar.
    acquisitionCostIvaCents: number;
    acquisitionPct: number | null;
    sealedNeedsEscalate: boolean;
    sealedMapping: SealedItemMapping;
    sealedProductId: string | null;
    // 💰 v1.83 (§M11-SP.4): `P` del dueño del producto al alta (`null` = no hay). Con él el sellado NO escala.
    sealedProductOwnerDisplayPriceCents: number | null;
    // v1.39: subtipo RESUELTO (derivado del SealedProduct cuando se usa sealedProductId; si no, el del
    // DTO). buildItemData recibe la línea ORIGINAL, así que la identidad derivada viaja por aquí.
    sealedSubtype: SealedSubtype | null;
    // H-1 (SEC): override manual de mercado VALIDADO pero NO escrito (se difiere al caller, dentro de
    // la tx del alta, tras crear la pieza). null cuando no aplica override.
    sealedManualOverride: SealedManualOverride | null;
    // v1.116⟨ids⟩ (§IDS.4): la VERSIÓN de la pieza (idioma + producto de liga validado).
    language: CardLanguage;
    stampedProductId: number | null;
  }> {
    // v1.39-sealed-product-module (M-39, P-38, §4.34d): si la línea trae `sealedProductId` (solo sealed),
    // el backend DERIVA server-side la identidad (cardId ancla del set + mapeo + imagen/nombre/subtipo)
    // DESDE el `SealedProduct` persistido — el cliente NO manda identidad ni montos. La pieza nace con
    // identidad CORRECTA («ETB …», no la Tropius). Inexistente/inactivo → 422 SEALED_PRODUCT_NOT_FOUND.
    const { dto, sealedProductId, sealedProductOwnerDisplayPriceCents } = await this.deriveFromSealedProduct(dtoIn);

    // v1.39: `cardId` es OPCIONAL en el DTO (se deriva con `sealedProductId`). Requerido para
    // raw/graded y sealed sin `sealedProductId`; ausente donde se requiere → 422 VALIDATION_ERROR.
    if (!dto.cardId) {
      throw BusinessException.validation('VALIDATION_ERROR', 'cardId is required');
    }
    const card = await this.prisma.card.findUnique({ where: { id: dto.cardId } });
    if (!card) throw BusinessException.notFound('NOT_FOUND', 'Card not found');

    // v1.1: validación por tipo de producto (excluye sellado de la lógica NM/rareza/grade).
    this.validateProductShape(dto);

    // v1.36-sealed-alta (M-37, P-35): los 4 campos aditivos (mapeo TCGCSV + imagen/nombre de API) se
    // resuelven aquí (validación «se fijan juntos» + sanitización de la URL contra el host allowlist).
    // Se IGNORAN en raw/graded. Con mapeo presente (o derivado del SealedProduct), la pieza NACE MAPEADA.
    const sealedMapping = this.resolveSealedMapping(dto);

    // 💰 v1.116⟨ids⟩ (API_CONTRACT §IDS.4): la VERSIÓN. La liga viaja en `cardProductId` y solo vale un producto `stamped`
    // de ESTA carta; versión no default solo en raw (`version_raw_only`, D-IDS-K) y sin precio tecleado (I-4).
    const version = await this.resolveVersionForAlta(dto, card.id);
    // v1.6-finish: el acabado aplica a raw/singles; graded/sealed = normal siempre (ARCHITECTURE §3.7).
    // Para raw se valida contra card.availableFinishes (SEC-A1); fuera de la lista → 422. v1.116⟨ids⟩: con liga, contra los
    // acabados del PRODUCTO de liga (`FINISH_NOT_AVAILABLE`).
    const finish = this.resolveFinish(dto, (version.stamp?.finishes ?? card.availableFinishes) as Finish[]);

    // v1.53 (§4.40.4, MONEY) — camino que ESCRIBE dinero: la clave se pide con la variante que LANZA.
    // `validateProductShape` (arriba) ya rechazó con 422 una graduada sin `gradingCompany`/`gradeValue`;
    // `gradeKeyInputOfDto` sólo se lo dice al compilador y vuelve a comprobarlo por si algún día
    // aparece un alta que no valide. Aquí NO puede haber default: un `?? 'PSA'` / `?? '10'` valuaría
    // el alta contra el grado más caro.
    const gradeKey = this.pricing.gradeKeyFor(this.gradeKeyInputOfDto(dto));
    let acquisitionCostCents =
      ('acquisitionCostCents' in dto ? dto.acquisitionCostCents : undefined) ?? null;
    // ⭐ §PISO-COSTO F0b (CB-1): una COMPRA nace con su costo. Sin él la pieza quedaría «costo desconocido» (fuera del promedio del piso
    // de costo) desde el primer día. `0` explícito SÍ vale (regalo/promo, queda marcado `costExplicit`). Aportación y buylist calculan su
    // costo por su camino; este candado es solo de `compra`. Se rechaza ANTES de cualquier escritura o escalada de la cola de precios.
    if (opts.requireCostOnPurchase !== false && dto.acquisitionType === 'compra' && acquisitionCostCents == null) {
      throw BusinessException.validation(
        'ACQUISITION_COST_REQUIRED',
        'acquisitionCostCents is required for a purchase (use 0 explicitly for a gift/promo)',
        { field: 'acquisitionCostCents' },
      );
    }
    let acquisitionPct = dto.acquisitionPct ?? null;

    // v1.39 (§4.34d): mercado del SELLADO al alta (money-safe) — resuelto SIEMPRE para sellado (no solo
    // en aportación) para aplicar las salidas honestas del fallback manual: resuelto → override manual
    // PROHIBIDO (422 MANUAL_MARKET_NOT_ALLOWED); null + `manualMarketMxnCents>0` → override AUDITADO;
    // null sin override → mercado null (la aportación caerá a PRICE_PENDING, jamás 0).
    // Solo se resuelve cuando hace falta: aportación (valúa el costo) o `manualMarketMxnCents` presente
    // (valida/persiste el override). Un sellado no-aportación sin override no toca el mercado al alta
    // (preserva el comportamiento previo: sin query extra).
    // H-2 (SEC): el override manual de mercado (`manualMarketMxnCents`) SOLO se acepta cuando la
    // identidad viene de un `sealedProductId` VALIDADO (SealedProduct activo, resuelto arriba por
    // `deriveFromSealedProduct`). Sin `sealedProductId` —incluido el path legacy con el
    // `tcgplayerProductId`+`tcgplayerGroupId` que envía el cliente— se rechaza: jamás se ancla un
    // override de dinero a un productId ARBITRARIO del cliente saltándose SEALED_PRODUCT_NOT_FOUND/SEC-A1.
    if (dto.manualMarketMxnCents != null && sealedProductId == null) {
      throw BusinessException.validation(
        'MANUAL_MARKET_NOT_ALLOWED',
        'manualMarketMxnCents requires a validated sealedProductId',
      );
    }

    let sealedMarketCents: number | null = null;
    let sealedPendingGradeKey = gradeKey;
    // H-1 (SEC): el override manual NO se persiste aquí. `resolveSealedMarketForAlta` VALIDA y devuelve
    // un descriptor; la escritura se DIFIERE al caller, dentro de la misma tx del alta y tras crear la pieza.
    let sealedManualOverride: SealedManualOverride | null = null;
    if (
      dto.productType === 'sealed' &&
      (dto.acquisitionType === 'aportacion_en_especie' || dto.manualMarketMxnCents != null)
    ) {
      const m = await this.resolveSealedMarketForAlta(
        dto,
        sealedMapping.tcgplayerProductId,
        dto.manualMarketMxnCents,
      );
      sealedMarketCents = m.marketCents;
      sealedPendingGradeKey = m.pendingGradeKey;
      sealedManualOverride = m.manualOverride;
    }

    if (dto.acquisitionType === 'aportacion_en_especie') {
      const pct = dto.acquisitionPct ?? (await this.settings.getNumber(SettingKey.APORTACION_PCT));
      let referenceCents: number | null;
      let pendingGradeKey = gradeKey;
      if (!isDefaultVersion(version)) {
        // 💰 v1.116⟨ids⟩ (§IDS.4): costo = referencia de la VERSIÓN × pct (español: R_en ×X; liga: la de su producto). Sin
        // referencia ⇒ PRICE_PENDING SIN escalar (I-3: nada de la versión espera al dueño).
        referenceCents = await this.versionReferenceForAlta(card, dto.productType, finish, version);
        if (referenceCents == null) {
          throw BusinessException.validation('PRICE_PENDING', 'No reference price for this version yet');
        }
      } else if (dto.productType === 'sealed') {
        // v1.39 (§4.34d): valúa por el mercado resuelto arriba (live-cache H-1 o el override manual
        // money-safe recién persistido). Sin mercado ni override ⇒ null ⇒ PRICE_PENDING (nunca 0).
        referenceCents = sealedMarketCents;
        pendingGradeKey = sealedPendingGradeKey;
      } else {
        // v1.6-finish: costo contra la referencia del ACABADO alta.
        const ref = await this.pricing.getReference(dto.cardId, dto.productType, gradeKey, finish);
        referenceCents =
          ref.status === 'priced' && ref.referenceMxnCents != null ? ref.referenceMxnCents : null;
      }
      if (referenceCents == null) {
        // Tier 0 FIX: propaga el `finish` resuelto a la cola. Antes se omitía y el pendiente
        // quedaba en `normal` aunque el alta fuera holofoil (M-19: la cola es POR acabado).
        // v1.42 (BLOQ-2b): propaga `sealedProductId` para que ETB y blíster no colapsen en la cola.
        await this.pricing.escalatePending(
          dto.cardId,
          dto.productType,
          pendingGradeKey,
          'inventory',
          undefined,
          finish,
          null,
          sealedProductId,
          // Motivo: aquí NO hay referencia de mercado (raw/graded: `getReference` pending; sellado: ni
          // mercado ni override manual). Sin él la fila nacía `reason=null` («sin motivo» en M2).
          'no_market',
        );
        throw BusinessException.validation(
          'PRICE_PENDING',
          'No reference price yet; escalated to pending queue',
        );
      }
      acquisitionPct = pct;
      acquisitionCostCents = computeAportacionCostCents(referenceCents, pct);
    }

    // ⭐💰 v1.95⟨pnl-finanzas⟩ (§4.44.f-quater, candado IVA-15): el IVA ACREDITABLE del costo, CONGELADO
    // al capturar, para que el COGS del P&L se netee por RESTA (`pnl-core.ts:244`), igual que el envío.
    //  - COMPRA FIRME (`acquisitionType != aportacion_en_especie`): el operador teclea el BRUTO (IVA
    //    incluido) ⇒ derivamos `bruto − round(bruto/(1+r))` con `r = iva_pct` VIGENTE al capturar (el
    //    mismo dial que el envío: `settings.getIvaDials().ivaRatePct`) y lo CONGELAMOS en la columna.
    //  - APORTACIÓN: `acquisitionCostCents` ya es NETO (`computeAportacionCostCents`) ⇒ 0 (sin IVA que restar).
    //  - `acquisitionCostCents` null (sin costo) ⇒ 0.
    // ⛔ Nunca se re-deriva al leer (rompería IVA-5: `InventoryItem` no tiene `ivaRatePct`).
    let acquisitionCostIvaCents = 0;
    if (dto.acquisitionType !== 'aportacion_en_especie' && acquisitionCostCents != null) {
      const { ivaRatePct } = await this.settings.getIvaDials();
      // CB-1b: el MISMO cálculo que `PATCH …/cost` (`costIvaCentsOf`); el alta no teclea crédito, así que `COST_NET_ZERO` no se alcanza aquí.
      acquisitionCostIvaCents = costIvaCentsOf({ costCents: acquisitionCostCents, acquisitionType: dto.acquisitionType, ivaRatePct, explicitZero: true });
    }

    const sealedNeedsEscalate = dto.productType === 'sealed' && dto.listPriceCents == null;
    return {
      card,
      finish,
      gradeKey,
      acquisitionCostCents,
      acquisitionCostIvaCents,
      acquisitionPct,
      sealedNeedsEscalate,
      sealedMapping,
      sealedProductId,
      sealedProductOwnerDisplayPriceCents,
      sealedSubtype: dto.productType === 'sealed' ? (dto.sealedSubtype ?? null) : null,
      sealedManualOverride,
      language: version.language,
      stampedProductId: version.stamp?.productId ?? null,
    };
  }

  /**
   * ⚠️ P-79(d) · **MONEY** — **la clave con la que el ALTA escala el pendiente de precio del sellado.**
   *
   * ### El defecto que cierra (lo sufría el dueño en la app publicada)
   * Las dos claves del sellado existen **a propósito** y NO se unifican (§4.40.4d):
   *  - `'sealed'` (la constante que devuelve `buildGradeKey` para sellado) = clave del **override
   *    MANUAL** del admin (§4.19d);
   *  - `sealedMarketGradeKey(productId)` ⇒ `sealed:tcg:<id>` = clave del **MERCADO por producto**.
   *
   * La **publicación** lee la referencia del sellado por la de MERCADO
   * (`derivePublishSalePrice` → `sealedMarketGradeKeyForItem(item)`). El alta **SINGLE** ya escalaba
   * con esa misma clave; el alta **POR LOTE** —que es la que dispara el flujo real de la app— y el
   * alta por **AJUSTE «encontrada»** pasaban `r.gradeKey`, o sea el literal `'sealed'`. Consecuencia
   * medida: el operador fijaba el precio en M2 sobre la fila `'sealed'`, la publicación buscaba
   * `sealed:tcg:<id>`, no encontraba nada, y **la pieza volvía a la cola en bucle** — poner precio no
   * servía de nada.
   *
   * Lo que se arregla es el **CAMINO**, no las claves: los tres caminos de alta piden la clave AQUÍ,
   * así que ya no pueden derivar uno del otro. Sellado **legacy sin mapeo** (sin `tcgplayerProductId`)
   * conserva el fallback seguro documentado: cae a `r.gradeKey` (`'sealed'`), porque sin `productId`
   * no hay clave de mercado que construir y **no se inventa** un `sealed:tcg:null`. Ese caso queda
   * SEÑALADO en `docs/BACKEND_NOTES.md` (la publicación tampoco lee esa clave — es un hueco distinto,
   * de alcance cruzado catálogo/bóveda/admin, y va al arquitecto).
   */
  private sealedPendingGradeKeyOf(r: {
    gradeKey: string;
    sealedMapping: SealedItemMapping;
  }): string {
    return r.sealedMapping.tcgplayerProductId != null
      ? sealedMarketGradeKey(r.sealedMapping.tcgplayerProductId)
      : r.gradeKey;
  }

  /**
   * ⚠️ MONEY (cola de precio pendiente, VENTA) — **la escalada del ALTA de un sellado sin
   * `listPriceCents`, con su MOTIVO.** Los tres caminos de alta (single, lote y ajuste «encontrada»)
   * pasan por aquí; ninguno escribe la cola por su cuenta.
   *
   * ### El defecto que cierra (lo veía el dueño: «SIN MOTIVO» en la cola de Venta)
   * Los tres caminos escalaban con `reason = null` —el default de `escalatePending`—, que la pantalla y
   * los `counts` leen como «fila anterior a M-41» (`unknown`). Y escalaban **siempre** que faltara
   * `listPriceCents`, aunque el sellado tuviera mercado: herencia de la regla v1.1 («sellado = precio
   * SIEMPRE manual») que v1.23 retiró. El contrato del alta (§M1 `POST /admin/inventory/items`) dice
   * hoy: «si se omite, el sellado se auto-precia por mercado TCGCSV × spread cuando está mapeado […];
   * **sin mercado ni override queda PRICE_PENDING**». Una entrada abierta para un sellado que SÍ
   * resuelve no tiene motivo verdadero que ponerle (`PendingPriceReason = no_market | premium_at_floor`,
   * y el guardarraíl es solo de raw/graded). (Hasta v1.80.8.3 además nadie la cerraba; desde VQ-6 la
   * publicación del sellado derivado sí cierra su fila.)
   *
   * ### La regla
   * Se escala **solo** si el precio del sellado NO resuelve, y entonces el motivo es `no_market`:
   *  - el alta trae un override manual de mercado validado (`sealedManualOverride`) ⇒ resuelve ⇒ no escala;
   *  - sin mapeo (`tcgplayerProductId == null`) ⇒ la publicación no tiene clave de mercado que leer
   *    (`sealedMarketGradeKeyForItem` ⇒ `null`) ⇒ escala `no_market`;
   *  - mapeado ⇒ la MISMA puerta que la publicación (`gateSealedMarketCents` sobre la referencia de
   *    `sealed:tcg:<id>`, con el dial `sealedPriceSource`): `null` ⇒ escala `no_market`; si no, no escala.
   * Escalar es solo un AVISO: no mueve ningún precio (el precio se resuelve en lectura). Si el mercado
   * desaparece después, la publicación vuelve a escalar con su propio motivo.
   */
  private async escalateSealedAltaIfPriceless(
    r: {
      card: { id: string };
      gradeKey: string;
      sealedMapping: SealedItemMapping;
      sealedProductId: string | null;
      sealedManualOverride: SealedManualOverride | null;
      sealedProductOwnerDisplayPriceCents?: number | null;
    },
    productType: ProductType,
  ): Promise<void> {
    if (r.sealedManualOverride != null) return;
    // 💰 v1.83 (§M11-SP.4): «sin precio, el sellado entra con el precio del producto si existe» — el peldaño 1
    // (`manualSaleOf`, H-1: `> 0`) resuelve ⇒ no hay aviso que abrir.
    if (manualSaleOf({ productType, listPriceCents: null, sealedProduct: { ownerDisplayPriceCents: r.sealedProductOwnerDisplayPriceCents ?? null } }) != null) {
      return;
    }
    const productId = r.sealedMapping.tcgplayerProductId;
    if (productId != null) {
      const { sourceOn } = await this.pricing.loadSealedSpreads();
      const ref = await this.pricing.getReference(
        r.card.id,
        'sealed',
        sealedMarketGradeKey(productId),
        'normal',
      );
      if (this.pricing.gateSealedMarketCents(ref, sourceOn) != null) return;
    }
    // P-79(d): la clave la da `sealedPendingGradeKeyOf` — UNA sola para los tres caminos de alta, la
    // misma que lee la publicación. Acabado `normal`: el sellado no tiene acabado (paridad publish).
    await this.pricing.escalatePending(
      r.card.id,
      productType,
      this.sealedPendingGradeKeyOf(r),
      'inventory',
      undefined,
      'normal',
      null,
      r.sealedProductId,
      'no_market',
    );
  }

  /**
   * v1.39-sealed-product-module (M-39, P-38, §4.34d) — DERIVA la identidad del sellado desde el
   * `SealedProduct` persistido cuando la línea trae `sealedProductId` (solo `productType='sealed'`).
   * Devuelve una línea NORMALIZADA (cardId ancla del set + mapeo + imagen/nombre/subtipo del producto)
   * y el `sealedProductId` a congelar en la pieza (FK). Sin `sealedProductId` (o no sellado) devuelve la
   * línea tal cual (transición P-35). `SealedProduct` inexistente/inactivo → 422 SEALED_PRODUCT_NOT_FOUND.
   * El cliente NO manda identidad ni montos: todo se deriva server-side (SEC-A1).
   */
  private async deriveFromSealedProduct(
    dto: CreateItemDto | BatchInventoryItemInput,
  ): Promise<{
    dto: CreateItemDto | BatchInventoryItemInput;
    sealedProductId: string | null;
    /** 💰 v1.83: el `P` del dueño del producto (`null` = no hay) — la pieza nace con ese precio, sin escalar. */
    sealedProductOwnerDisplayPriceCents: number | null;
  }> {
    if (dto.productType !== 'sealed' || !dto.sealedProductId) {
      return { dto, sealedProductId: null, sealedProductOwnerDisplayPriceCents: null };
    }
    const sp = await this.prisma.sealedProduct.findUnique({ where: { id: dto.sealedProductId } });
    if (!sp || !sp.active) {
      throw BusinessException.validation(
        'SEALED_PRODUCT_NOT_FOUND',
        'sealedProductId does not exist or is inactive',
      );
    }
    const anchorCardId = await this.resolveAnchorCardId(sp.setId);
    if (!anchorCardId) {
      throw BusinessException.validation('VALIDATION_ERROR', 'set has no anchor card for sealed product');
    }
    // Los 4 campos M-37 sueltos se IGNORAN (mandan los derivados): se sobreescriben desde el SealedProduct.
    const normalized = {
      ...dto,
      cardId: anchorCardId,
      sealedSubtype: sp.subtype,
      tcgplayerProductId: sp.tcgplayerProductId,
      tcgplayerGroupId: sp.tcgplayerGroupId,
      sealedImageUrl: sp.imageUrl ?? undefined,
      sealedProductName: sp.name,
    } as CreateItemDto | BatchInventoryItemInput;
    return { dto: normalized, sealedProductId: sp.id, sealedProductOwnerDisplayPriceCents: sp.ownerDisplayPriceCents };
  }

  /** Ancla representativa del set = menor (numberPrefix, numberSort). El sellado se ancla a ella SOLO
   * para satisfacer InventoryItem.cardId (NOT NULL); deja de ser identidad (§4.34a). */
  private async resolveAnchorCardId(setId: string): Promise<string | null> {
    const anchor = await this.prisma.card.findFirst({
      where: { setId },
      orderBy: [{ numberPrefix: 'asc' }, { numberSort: 'asc' }],
      select: { id: true },
    });
    return anchor?.id ?? null;
  }

  /**
   * v1.39 (§4.34d) — mercado del SELLADO al alta + fallback MANUAL money-safe. Devuelve el mercado
   * resuelto (o el override manual recién persistido) y la clave de pendiente. Precedencia money-safe:
   *  1. Mercado resuelto (H-1: `sealed:tcg:<productId>` gateado por el dial `sealedPriceSource`).
   *  2. Con `manualMarketMxnCents`: SOLO si el mercado resuelto es null → override AUDITADO (`>0`;
   *     persistido como `PriceReference isManualOverride=true`). Mercado YA resuelto → 422
   *     MANUAL_MARKET_NOT_ALLOWED (jamás pisa un mercado vivo). `≤0` → 422 VALIDATION_ERROR.
   *  3. Sin override y sin mercado → null (el caller escala PRICE_PENDING; JAMÁS 0).
   * Nota money-safe: el mercado autoritativo es la caché H-1 `PriceReference` (poblada por sync +
   * `sealed-price-ingest`); NO se hace fetch HTTP dentro de la transacción de alta (anti pool-starvation).
   */
  private async resolveSealedMarketForAlta(
    dto: { cardId?: string; sealedSubtype?: string | null },
    productId: number | null,
    manualMarketMxnCents: number | undefined,
  ): Promise<{
    marketCents: number | null;
    pendingGradeKey: string;
    // H-1 (SEC): descriptor del override VALIDADO pero NO escrito (lo persiste el caller en la tx del alta).
    manualOverride: SealedManualOverride | null;
  }> {
    // Sin mapeo (sellado legacy sin productId): no hay clave de mercado. El override manual no aplica
    // (no hay a qué anclarlo). Se conserva la inferencia por hermanos ya mapeados (comportamiento P-35).
    // Nota H-2: con `sealedProductId` requerido para el override (gate en `resolveCreation`), este
    // camino solo recibe `manualMarketMxnCents` si un SealedProduct activo NO tiene `tcgplayerProductId`.
    if (productId == null) {
      if (manualMarketMxnCents != null) {
        throw BusinessException.validation(
          'MANUAL_MARKET_NOT_ALLOWED',
          'manualMarketMxnCents requires a mapped sealed product (use sealedProductId)',
        );
      }
      const legacy = await this.resolveSealedAportacionMarket(
        { cardId: dto.cardId!, sealedSubtype: dto.sealedSubtype },
        null,
      );
      return {
        marketCents: legacy.marketCents,
        pendingGradeKey: legacy.pendingGradeKey,
        manualOverride: null,
      };
    }

    const marketGradeKey = sealedMarketGradeKey(productId);
    const { sourceOn } = await this.pricing.loadSealedSpreads();
    const ref = await this.pricing.getReference(dto.cardId!, 'sealed', marketGradeKey, 'normal');
    const resolved = this.pricing.gateSealedMarketCents(ref, sourceOn);

    if (manualMarketMxnCents != null) {
      // 422 MANUAL_MARKET_NOT_ALLOWED SOLO por «mercado ya resuelto» (NO por rol — vault_operator+ v1.39.1).
      if (resolved != null) {
        throw BusinessException.validation(
          'MANUAL_MARKET_NOT_ALLOWED',
          'market already resolved; manual override only fills a price gap',
        );
      }
      if (!(manualMarketMxnCents > 0)) {
        throw BusinessException.validation(
          'VALIDATION_ERROR',
          'manualMarketMxnCents must be > 0',
        );
      }
      // H-1 (SEC): override money-safe VALIDADO. NO se escribe aquí — se devuelve el descriptor para que
      // el caller lo persista (PriceReference isManualOverride=true + AuditLog) DENTRO de la tx del alta,
      // tras crear la pieza. El valor se usa de inmediato para valuar la aportación (no requiere el write).
      return {
        marketCents: manualMarketMxnCents,
        pendingGradeKey: marketGradeKey,
        manualOverride: {
          cardId: dto.cardId!,
          gradeKey: marketGradeKey,
          priceMxnCents: manualMarketMxnCents,
          tcgplayerProductId: productId,
        },
      };
    }

    return { marketCents: resolved, pendingGradeKey: marketGradeKey, manualOverride: null };
  }

  /**
   * H-1 (SEC) — persiste el override manual de mercado del SELLADO DENTRO de la tx del alta, tras
   * confirmar que la pieza se creó. Atomicidad total: un rollback de la tx revierte también el
   * override, y una línea que falla antes de este punto nunca lo escribe → jamás queda un
   * `PriceReference isManualOverride` huérfano sin pieza. Money-safe: el descriptor ya se validó
   * (mercado null, `>0`) en `resolveSealedMarketForAlta`; aquí solo se escribe + audita, en la tx.
   */
  private async applySealedManualOverride(
    ov: SealedManualOverride,
    actorUserId: string | undefined,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.pricing.manualOverride(ov.cardId, 'sealed', ov.gradeKey, ov.priceMxnCents, 'normal', tx);
    if (this.audit) {
      await this.audit.log(
        {
          actorUserId,
          action: 'inventory.sealed_manual_market',
          entityType: 'SealedProduct',
          entityId: String(ov.tcgplayerProductId),
          after: {
            cardId: ov.cardId,
            tcgplayerProductId: ov.tcgplayerProductId,
            manualMarketMxnCents: ov.priceMxnCents,
            isManualOverride: true,
          },
        },
        tx,
      );
    }
  }

  /**
   * v1.36-sealed-alta (M-37, P-35, §4.32c) — resuelve los 4 campos aditivos del alta de SELLADO.
   * Se IGNORAN por completo en raw/graded (devuelve todo `null`). Reglas normativas:
   *  - `tcgplayerProductId`+`tcgplayerGroupId` se fijan JUNTOS: uno sin el otro → 422 VALIDATION_ERROR
   *    (por-línea en el lote). Ambos presentes ⇒ la pieza NACE MAPEADA (pobla las columnas M-23).
   *  - `sealedImageUrl` se VALIDA server-side contra el host allowlist de imágenes TCGplayer/TCGCSV
   *    (anti stored-XSS / URL arbitraria); inválido/omitido ⇒ `null` (el display cae a la `Card` ancla).
   *  - `sealedProductName` se persiste tal cual (texto); vacío/omitido ⇒ `null`.
   * Money-safe: estos campos son display/identidad; jamás fijan precio.
   */
  private resolveSealedMapping(dto: CreateItemDto | BatchInventoryItemInput): SealedItemMapping {
    if (dto.productType !== 'sealed') {
      return {
        tcgplayerProductId: null,
        tcgplayerGroupId: null,
        sealedImageUrl: null,
        sealedProductName: null,
      };
    }
    const productId = dto.tcgplayerProductId ?? null;
    const groupId = dto.tcgplayerGroupId ?? null;
    // Se fijan JUNTOS (la pieza «nace mapeada» solo con AMBOS): XOR ⇒ 422 VALIDATION_ERROR.
    if ((productId == null) !== (groupId == null)) {
      throw BusinessException.validation(
        'VALIDATION_ERROR',
        'tcgplayerProductId and tcgplayerGroupId must be provided together for sealed items',
      );
    }
    const name = dto.sealedProductName?.trim();
    return {
      tcgplayerProductId: productId,
      tcgplayerGroupId: groupId,
      sealedImageUrl: upgradeSealedImageUrl(sanitizeSealedImageUrl(dto.sealedImageUrl)),
      sealedProductName: name != null && name !== '' ? name : null,
    };
  }

  /**
   * v1.28 (P-19/P-25, fix normativo §4.26g) — mercado del SELLADO para valuar una APORTACIÓN.
   * El item que nace aún NO tiene mapeo M-23 (la curación es posterior, por el endpoint M2), así
   * que el `tcgplayerProductId` del GRUPO se infiere de sus HERMANOS: piezas selladas ya mapeadas
   * con el MISMO `(cardId, sealedSubtype)` — la MISMA identidad que usa `applyToSiblings` del
   * mapeo (sealed-mapping.service). Money-safe:
   *  - exactamente UN productId mapeado en el grupo → se valúa con SU `sealedMarketRef`, gateado
   *    por el dial `sealedPriceSource` (H-1 §4.23: dial off ⇒ mercado INERTE ⇒ sin valuación);
   *  - CERO hermanos mapeados o ≥2 productIds distintos (ambigüedad: no se adivina con dinero) →
   *    sin mercado ⇒ el caller escala PRICE_PENDING con el gradeKey estructural legacy `'sealed'`.
   * NO escribe el mapeo en la pieza nueva (la curación sigue siendo exclusiva del endpoint M2).
   */
  private async resolveSealedAportacionMarket(
    dto: {
      cardId: string;
      sealedSubtype?: string | null;
    },
    // v1.36 (P-35, §4.32c): productId con el que la pieza NACE MAPEADA (del listado que sirvió el
    // server). Presente ⇒ se valúa por ESE productId DIRECTO (sin inferir de hermanos). Ausente ⇒
    // se conserva la inferencia por hermanos ya mapeados (comportamiento previo, v1.28 §4.26g).
    bornMappedProductId?: number | null,
  ): Promise<{ marketCents: number | null; pendingGradeKey: string }> {
    const structuralGradeKey = 'sealed';
    let productId: number;
    if (bornMappedProductId != null) {
      productId = bornMappedProductId;
    } else {
      const mappedSiblings = await this.prisma.inventoryItem.findMany({
        where: {
          productType: 'sealed',
          cardId: dto.cardId,
          sealedSubtype: (dto.sealedSubtype ?? null) as never,
          tcgplayerProductId: { not: null },
        },
        select: { tcgplayerProductId: true },
        distinct: ['tcgplayerProductId'],
      });
      const productIds = [...new Set(mappedSiblings.map((s) => s.tcgplayerProductId as number))];
      if (productIds.length !== 1) {
        return { marketCents: null, pendingGradeKey: structuralGradeKey };
      }
      productId = productIds[0];
    }
    const marketGradeKey = sealedMarketGradeKey(productId);
    const { sourceOn } = await this.pricing.loadSealedSpreads();
    const ref = await this.pricing.getReference(dto.cardId, 'sealed', marketGradeKey, 'normal');
    // Gate H-1 único (dial + fila priced). Mapeado pero sin mercado/dial off ⇒ el pendiente se
    // escala con la clave de MERCADO (paridad con bulk-publish ④).
    return {
      marketCents: this.pricing.gateSealedMarketCents(ref, sourceOn),
      pendingGradeKey: marketGradeKey,
    };
  }

  /** Data de creación de un InventoryItem (compartida por alta single/lote). */
  private buildItemData(
    dto: CreateItemDto | BatchInventoryItemInput,
    r: {
      // v1.39: `card` = ancla RESUELTA (derivada del SealedProduct cuando se usó sealedProductId). El
      // `dto` de aquí es la línea ORIGINAL (su cardId puede venir vacío), así que la identidad del
      // sellado sale de `r`, no del DTO del cliente (SEC-A1).
      card: Card;
      finish: Finish;
      acquisitionCostCents: number | null;
      // v1.95⟨pnl-finanzas⟩ (§4.44.f-quater): IVA acreditable del costo, congelado al capturar.
      acquisitionCostIvaCents: number;
      acquisitionPct: number | null;
      // v1.36 (P-35): mapeo TCGCSV + imagen/nombre de API ya resueltos/validados (null en raw/graded).
      sealedMapping: SealedItemMapping;
      // v1.39: subtipo resuelto + FK de identidad al SealedProduct (null en raw/graded / sellado legacy).
      sealedSubtype: SealedSubtype | null;
      sealedProductId: string | null;
      // v1.116⟨ids⟩ (§IDS.4): la versión resuelta por `resolveVersionForAlta`.
      language: CardLanguage;
      stampedProductId: number | null;
    },
    folio: string,
  ): Prisma.InventoryItemUncheckedCreateInput {
    return {
      folio,
      cardId: r.card.id,
      // §FOTO FT-8: `'photo'` solo desde el alta por foto; NULL en todo lo demás.
      source: 'source' in dto && dto.source === 'photo' ? 'photo' : null,
      productType: dto.productType,
      // raw solo NM (default NM); sellado/graded no llevan rawCondition.
      rawCondition: dto.productType === 'raw' ? (dto.rawCondition ?? 'NM') : null,
      finish: r.finish,
      sealedSubtype: dto.productType === 'sealed' ? r.sealedSubtype : null,
      // v1.23-sealed-sales (M-28): condición del sellado (default mint); null en raw/graded.
      sealedCondition: dto.productType === 'sealed' ? (dto.sealedCondition ?? 'mint') : null,
      gradingCompany: dto.productType === 'graded' ? dto.gradingCompany : null,
      gradeValue: dto.productType === 'graded' ? dto.gradeValue : null,
      // v1.2 (M-12): certNumber solo para graded; null en raw/sealed.
      certNumber: dto.productType === 'graded' ? dto.certNumber : null,
      listPriceCents: dto.listPriceCents ?? null,
      locationId: dto.locationId,
      ownerType: 'platform',
      status: 'in_stock',
      acquisitionType: dto.acquisitionType,
      acquisitionPct: r.acquisitionPct,
      acquisitionCostCents: r.acquisitionCostCents,
      // v1.95⟨pnl-finanzas⟩ (§4.44.f-quater, IVA-15): el crédito de IVA congelado al capturar (COMPRA
      // FIRME = `bruto − bruto/(1+r)`; APORTACIÓN/sin costo = 0). El P&L lo RESTA al leer (`pnl-core.ts:244`).
      acquisitionCostIvaCents: r.acquisitionCostIvaCents,
      // §PISO-COSTO F0b: el alta con costo (tecleado, o calculado de la aportación) lo deja CONFIRMADO; un `0` aquí es regalo/promo.
      // Sin costo (`null`: buylist/legado sin precio) queda `false` ⇒ «costo desconocido».
      costExplicit: r.acquisitionCostCents != null,
      sourceSellRequestItemId:
        'sourceSellRequestItemId' in dto ? dto.sourceSellRequestItemId : undefined,
      // v1.36-sealed-alta (M-37, P-35): la pieza NACE MAPEADA (columnas M-23 ya existentes) + imagen/
      // nombre de API (deltas M-37). `resolveSealedMapping` ya devolvió null para raw/graded (se
      // ignoran) y para sellado sin mapeo/URL inválida. Display-only, money-safe.
      tcgplayerProductId: r.sealedMapping.tcgplayerProductId,
      tcgplayerGroupId: r.sealedMapping.tcgplayerGroupId,
      sealedImageUrl: r.sealedMapping.sealedImageUrl,
      sealedProductName: r.sealedMapping.sealedProductName,
      // v1.39-sealed-product-module (M-39, P-38): FK de IDENTIDAD al SealedProduct (null si no se usó
      // sealedProductId). Las columnas M-23/M-37 de arriba quedan como SNAPSHOT congelado al alta.
      sealedProductId: r.sealedProductId,
      // v1.116⟨ids⟩ (§IDS.4): la versión — idioma y, si es de liga, su producto (M-46).
      language: r.language,
      cardProductId: r.stampedProductId,
    };
  }

  /**
   * 💰 v1.116⟨ids⟩ (API_CONTRACT §IDS.4) — valida y resuelve la versión de una línea de alta:
   *  - `cardProductId` ⇒ `CardProduct` `stamped` de ESTA carta (inexistente ⇒ `PRODUCT_NOT_FOUND`; de otra carta ⇒
   *    `PRODUCT_CARD_MISMATCH`; de otro kind ⇒ `VALIDATION_ERROR` `field=cardProductId`: el alta manual solo cuelga ligas);
   *  - versión no default con `productType ≠ raw` ⇒ `VALIDATION_ERROR` `rule=version_raw_only` (D-IDS-K);
   *  - versión no default con `listPriceCents` ⇒ `VALIDATION_ERROR` `field=listPriceCents` (I-4).
   */
  /**
   * §ALTA-LIGA-2 (AL2-3): el alta de una pieza con `cardProductId` NEGATIVO puede chocar con la FUSIÓN de esa versión manual (la fusión borra
   * el manual y reapunta las piezas ya confirmadas). Si el producto desapareció entre la validación y el INSERT, la FK da `P2003`: se responde
   * lo mismo que si la validación hubiera corrido un instante después (`PRODUCT_NOT_FOUND`, 422), nunca un 500. La pieza no se crea.
   */
  private async createItemRow(tx: Prisma.TransactionClient, data: Prisma.InventoryItemUncheckedCreateInput) {
    try {
      const created = await tx.inventoryItem.create({ data });
      await notifyStockChange([created.id], tx); // §PISO-COSTO F1 (§3, SC-2): una pieza nueva entra a las existencias de su SKU
      return created;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2003' && data.cardProductId != null && String(e.meta?.field_name ?? e.meta?.constraint ?? '').includes('cardProductId')) {
        throw BusinessException.validation('PRODUCT_NOT_FOUND', 'Product not found (it may have just been merged with its official product)', { productId: data.cardProductId });
      }
      throw e;
    }
  }

  /** §BALL: los patrones de reverse de una carta como versiones (código, rótulo, `cardProductId` de TCGplayer y acabado), uno por código. */
  async patternVersionsOf(cardId: string): Promise<{ code: string; label: string; productId: number; finish: Finish }[]> {
    const refs = (await this.pricing.findPatternStampRefs([cardId])).get(cardId) ?? [];
    return refs.map((r) => ({ code: r.pattern!.code, label: r.pattern!.label, productId: r.productId, finish: PATTERN_FINISH }));
  }

  private async resolveVersionForAlta(dto: CreateItemDto | BatchInventoryItemInput, cardId: string): Promise<PieceVersion> {
    const language: CardLanguage = dto.language ?? 'en';
    let stamp: StampRef | null = null;
    if (dto.cardProductId != null) {
      const cp = await this.pricing.findCardProductByTcgId(dto.cardProductId);
      if (!cp) throw BusinessException.validation('PRODUCT_NOT_FOUND', 'Product not found', { productId: dto.cardProductId });
      if (cp.cardId !== cardId) {
        throw BusinessException.validation('PRODUCT_CARD_MISMATCH', 'Product does not belong to the given card', { productId: dto.cardProductId, cardId });
      }
      if (cp.kind === 'variant' && cp.pattern != null) {
        // §BALL: el producto de un patrón (por id) equivale a pedir su código.
        if (dto.pattern != null && dto.pattern !== cp.pattern) {
          throw BusinessException.validation('PATTERN_NOT_FOUND', 'cardProductId and pattern do not match', { pattern: dto.pattern });
        }
        dto = { ...dto, pattern: cp.pattern };
      } else if (cp.kind !== 'stamped' || cp.stampType == null) {
        throw BusinessException.validation('VALIDATION_ERROR', 'cardProductId must be a league (stamped) or pattern product of this card', {
          field: 'cardProductId',
        });
      } else {
        stamp = { productId: cp.tcgplayerProductId, internalId: cp.id, type: cp.stampType, label: cp.stampLabel, finishes: cp.finishes, inheritsBase: cp.inheritsBase };
      }
    }
    // CB-21 (BALL-8/33): una pieza graduada o sellada NO tiene patrón: se rechaza, no se ignora (así la lista de revisión no crece).
    if (dto.productType !== 'raw' && dto.pattern != null) {
      throw BusinessException.validation('PATTERN_FINISH_MISMATCH', 'Only raw pieces have a pattern', { pattern: dto.pattern, productType: dto.productType });
    }
    // §BALL (API_CONTRACT_BALL §4): patrón de reverse como versión propia. Solo raw; con patrón ⇒ `reverse_holo`; sin elegir en una carta con patrones ⇒ elegir.
    if (dto.productType === 'raw' && (dto.pattern != null || dto.finish === PATTERN_FINISH)) {
      const cardPatterns = (await this.pricing.findPatternStampRefs([cardId])).get(cardId) ?? [];
      if (dto.pattern != null) {
        const ref = cardPatterns.find((p) => p.pattern!.code === dto.pattern);
        if (!ref || stamp != null) throw BusinessException.validation('PATTERN_NOT_FOUND', 'That pattern does not exist for this card', { pattern: dto.pattern });
        if ((dto.finish ?? 'normal') !== PATTERN_FINISH) {
          throw BusinessException.validation('PATTERN_FINISH_MISMATCH', 'A pattern piece is always reverse_holo', { pattern: dto.pattern, finish: dto.finish ?? 'normal' });
        }
        stamp = ref;
      } else if (dto.pattern === undefined && stamp == null && dto.finish === PATTERN_FINISH && cardPatterns.length > 0) {
        throw BusinessException.validation('PATTERN_CHOICE_REQUIRED', 'Choose the reverse version: normal (pattern null) or one of the card patterns', {
          patterns: cardPatterns.map((p) => ({ code: p.pattern!.code, label: p.pattern!.label })),
        });
      }
    }
    const version: PieceVersion = { language, stamp };
    if (!isDefaultVersion(version)) {
      if (dto.productType !== 'raw') {
        throw BusinessException.validation('VALIDATION_ERROR', 'Spanish and league versions are raw-only', { rule: 'version_raw_only' });
      }
      if (dto.listPriceCents != null) {
        throw BusinessException.validation('VALIDATION_ERROR', 'A version other than (English, no league) is priced automatically', {
          field: 'listPriceCents',
        });
      }
    }
    return version;
  }

  /**
   * §BOVEDA-REMEDIAR BR-5 — precio de MERCADO vigente (MXN centavos enteros) de una identidad concreta de pieza, con la MISMA
   * fuente que el alta (`getReference` por acabado; versión español/liga por `versionReferenceForAlta`; sellado por el mercado
   * de su producto con el dial `sealedPriceSource`). `null` ⇒ sin mercado (jamás 0 ni inventado). Solo lectura.
   */
  async marketCentsOfIdentity(p: {
    cardId: string;
    productType: ProductType;
    finish: Finish;
    language: CardLanguage;
    cardProductId: number | null;
    rawCondition: RawCondition | null;
    gradingCompany: GradingCompany | null;
    gradeValue: string | null;
    sealedTcgplayerProductId: number | null;
  }): Promise<number | null> {
    const positive = (n: number | null | undefined) => (n != null && n > 0 ? n : null);
    if (p.productType === 'sealed') {
      if (p.sealedTcgplayerProductId == null) return null;
      const { sourceOn } = await this.pricing.loadSealedSpreads();
      const ref = await this.pricing.getReference(p.cardId, 'sealed', sealedMarketGradeKey(p.sealedTcgplayerProductId), 'normal');
      return this.pricing.gateSealedMarketCents(ref, sourceOn);
    }
    const card = await this.prisma.card.findUnique({ where: { id: p.cardId } });
    if (!card) return null;
    let stamp: StampRef | null = null;
    if (p.cardProductId != null) {
      const cp = await this.pricing.findCardProductByTcgId(p.cardProductId);
      if (!cp || cp.cardId !== p.cardId) return null;
      if (cp.kind === 'variant' && cp.pattern != null) stamp = (await this.pricing.findStampedProducts([cp.tcgplayerProductId])).get(cp.tcgplayerProductId) ?? null; // §BALL
      else if (cp.kind !== 'stamped' || cp.stampType == null) return null;
      else stamp = { productId: cp.tcgplayerProductId, internalId: cp.id, type: cp.stampType, label: cp.stampLabel, finishes: cp.finishes, inheritsBase: cp.inheritsBase };
      if (stamp == null) return null;
    }
    const version: PieceVersion = { language: p.language, stamp };
    if (!isDefaultVersion(version)) return positive(await this.versionReferenceForAlta(card, p.productType, p.finish, version));
    if (p.productType === 'graded' && (!p.gradingCompany || !p.gradeValue)) return null;
    const gradeKey = this.pricing.gradeKeyFor(
      p.productType === 'graded'
        ? { productType: 'graded', gradingCompany: p.gradingCompany as GradingCompany, gradeValue: p.gradeValue as string }
        : { productType: 'raw', rawCondition: p.rawCondition },
    );
    const ref = await this.pricing.getReference(p.cardId, p.productType, gradeKey, p.productType === 'graded' ? 'normal' : p.finish);
    return ref.status === 'priced' ? positive(ref.referenceMxnCents) : null;
  }

  /** v1.116⟨ids⟩ — la referencia de entrada de una versión para el costo de aportación (`null` ⇒ sin referencia). */
  private async versionReferenceForAlta(card: Card, productType: ProductType, finish: Finish, version: PieceVersion): Promise<number | null> {
    if (!this.decider) return null;
    // Solo raw llega aquí con versión no default (`resolveVersionForAlta` rechaza el resto: `version_raw_only`).
    if (productType !== 'raw') return null;
    const hypo = hypotheticalRawSaleItem({ id: 'alta-version', folio: 'ALTA', card, finish, language: version.language, cardProductId: version.stamp?.productId ?? null });
    const batch = await this.decider.loadBatch([hypo]);
    return this.decider.versionReferences(hypo, version, batch).price;
  }

  /**
   * v1.16-master-set (§4.17b) — ALTA POR LOTE (carrito de captura). N líneas en 1 request con:
   *  - **errores por-línea** (una línea inválida NO tumba las demás; commit parcial → HTTP 200);
   *  - **`qty`** (default 1) atajo que expande a N InventoryItem (N folios) para bulk raw/sellado;
   *    `graded` fuerza 1 (cada slab es único por certNumber; qty>1 → VALIDATION_ERROR);
   *  - folios **consecutivos** por línea vía `PrismaService.nextFolios(qty)` (1 reserva de secuencia);
   *  - **idempotencia + auditoría** por `batchKey` en `InventoryBatch`: un replay devuelve el resultado
   *    guardado (`idempotentReplay:true`) SIN re-crear.
   */
  async batchCreate(
    req: BatchCreateInventoryRequest,
    actorUserId: string,
    actorRole?: Role,
  ): Promise<BatchCreateInventoryResponse> {
    // §FOTO FT-37: las confirmaciones de foto con el MISMO `batchKey` se serializan en el proceso ANTES de pedir transacción: el doble toque
    // espera en memoria (no sostiene una conexión del pool esperando el claim) y al entrar ya ve el lote ⇒ replay `alreadyApplied`.
    // La guardia entre procesos sigue siendo el claim único del `InventoryBatch`.
    if (!req.items.some((i) => i.source === 'photo')) return this.batchCreateCore(req, actorUserId, actorRole);
    const prev = this.batchKeyChain.get(req.batchKey) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(() => this.batchCreateCore(req, actorUserId, actorRole));
    const tail = run.catch(() => undefined);
    this.batchKeyChain.set(req.batchKey, tail);
    try {
      return await run;
    } finally {
      if (this.batchKeyChain.get(req.batchKey) === tail) this.batchKeyChain.delete(req.batchKey);
    }
  }

  private readonly batchKeyChain = new Map<string, Promise<unknown>>();

  private async batchCreateCore(
    req: BatchCreateInventoryRequest,
    actorUserId: string,
    actorRole?: Role,
  ): Promise<BatchCreateInventoryResponse> {
    // Fast-path replay: si el batchKey YA está persistido (committed) con su resultado, repetirlo
    // sin re-crear. Las filas no committeadas de una corrida concurrente en vuelo NO son visibles
    // aquí (READ COMMITTED), así que este check nunca ve un claim a medias.
    // §FOTO FT-37: una confirmación `source:'photo'` lleva la huella de su cuerpo; mismo `batchKey` con cuerpo distinto ⇒ 409 IDEMPOTENCY_CONFLICT.
    // §ALTA-LOTE AL-30: sin foto ese 409 solo sale si el cuerpo lo pide (`onBodyMismatch:'reject'`).
    const rejectMismatch = req.onBodyMismatch === 'reject';
    const photoBody = req.items.some((i) => i.source === 'photo');
    const photoHash = photoBody ? this.photoBodyHash(req.items, actorRole) : null;
    // §ALTA-LOTE AL-21: todo lote guarda la huella de su cuerpo (la de foto conserva la suya, que ignora lo que el operador no decide).
    const bodyHash = photoBody ? null : bodyHashOf(req.items);
    const existing = await this.prisma.inventoryBatch.findUnique({ where: { id: req.batchKey } });
    if (!existing && photoBody) {
      // §FOTO FT-22b: certificado de una línea de foto graded = `^\d{6,12}$` o vacío (⇒ sin publicar). Inválido ⇒ 400 y NADA creado del lote.
      const bad = req.items.find((i) => i.source === 'photo' && i.productType === 'graded' && typeof i.certNumber === 'string' && i.certNumber.trim() !== '' && !/^\d{6,12}$/.test(i.certNumber));
      if (bad) {
        const message = 'certNumber must be 6 to 12 digits';
        throw BusinessException.badRequest('VALIDATION_ERROR', message, { fields: [{ field: 'certNumber', message }] });
      }
    }
    if (existing) {
      this.assertReplayMatches(existing.resultJson, photoHash, bodyHash, rejectMismatch);
      return this.replayBatch(req.batchKey, existing, photoBody, actorRole);
    }
    // 💰 §FOTO FT-7/FT-22/FT-23: el costo de una línea de foto lo pone EL SERVIDOR (70 % del mercado de ESA identidad); el operador nunca decide dinero.
    // Se resuelve ANTES del claim: una línea sin mercado o con costo > mercado rechaza el lote entero sin crear ni reclamar nada.
    const planned = photoBody ? await this.planPhotoLines(req.items, actorRole) : null;
    const items: BatchInventoryItemInput[] = planned?.lines ?? req.items;
    // 💰 v1.83 (§M11-SP.4): el LOTE ENTERO se rechaza (nada creado, ni el claim del batchKey) si una sola línea
    // trae precio de sellado ligado, o precio/mercado a mano de sellado sin ser el dueño. ⛔ No es un error por línea.
    assertSealedPriceWriters(items.map(sealedPriceLineOf), { role: actorRole });
    // §ALTA-LOTE AL-25: ubicación inexistente ⇒ 422 con la línea, ANTES de la transacción: 0 piezas y la llave libre.
    await this.assertLocationsExist(items);

    // [SEC-N2 / BE-34] Atomicidad + idempotencia. TODO el lote (claim del InventoryBatch + N
    // InventoryItem + movimientos + resultado) corre en UNA transacción:
    //  (a) CONCURRENCIA: el claim `inventoryBatch.create({ id: batchKey })` va PRIMERO dentro de la
    //      tx; su unique constraint (id = batchKey) es la guardia. Dos requests con el mismo batchKey
    //      → uno commitea, el otro choca con P2002 → se trata como replay (NO duplica inventario).
    //  (b) CRASH-SAFETY: un crash a mitad hace rollback del claim Y de los items → sin huérfanos; el
    //      replay re-hace el lote limpio (antes: items creados sin batch → replay los duplicaba).
    try {
      const { summary, results } = await this.prisma.$transaction(async (tx) => {
        // Claim atómico primero (guardia de concurrencia). resultJson placeholder; se finaliza abajo.
        await tx.inventoryBatch.create({
          data: {
            id: req.batchKey,
            actorUserId,
            kind: 'create',
            requested: items.length,
            createdItems: 0,
            failedLines: 0,
            resultJson: {} as unknown as Prisma.InputJsonValue,
          },
        });


        const results: BatchLineResult[] = [];
        let createdItems = 0;
        for (let index = 0; index < items.length; index++) {
          const line = items[index];
          try {
            // graded → cada slab es único (certNumber); qty>1 no tiene sentido → VALIDATION_ERROR.
            const qty = line.qty ?? 1;
            if (line.productType === 'graded' && qty > 1) {
              throw BusinessException.validation(
                'VALIDATION_ERROR',
                'graded items cannot have qty > 1',
              );
            }
            const r = await this.resolveCreation(line, actorUserId);
            if (r.sealedNeedsEscalate) {
              // v1.42 (BLOQ-2b): `sealedProductId` a la clave de la cola (ETB y blíster no colapsan).
              // ⚠️ P-79(d) · MONEY: la clave es la de MERCADO (`sealed:tcg:<id>`), la MISMA que lee la
              // publicación. Aquí iba `r.gradeKey` —el literal `'sealed'`, que es la clave del override
              // MANUAL— así que el precio que el operador fijaba en M2 quedaba ilegible para el publish
              // y la pieza volvía a la cola en bucle. Ver `sealedPendingGradeKeyOf`.
              await this.escalateSealedAltaIfPriceless(r, line.productType);
            }
            const folios = await this.prisma.nextFolios(qty);
            const inventoryItemIds: string[] = [];
            for (const folio of folios) {
              const item = await this.createItemRow(tx, this.buildItemData(line, r, folio));
              await tx.inventoryMovement.create({
                data: {
                  itemId: item.id,
                  toLocationId: line.locationId,
                  toStatus: 'in_stock',
                  reason: MovementReason.alta,
                  actorUserId,
                  note: line.acquisitionType,
                },
              });
              inventoryItemIds.push(item.id);
              createdItems++;
            }
            // H-1 (SEC): el override manual del sellado se persiste AQUÍ, DENTRO de la tx del lote y
            // SOLO tras crear la(s) pieza(s) de la línea. Si la línea falla antes (p. ej. la creación
            // del item lanza), este punto no se alcanza y el override nunca se escribe; si el
            // `$transaction` completo hace rollback, el override se revierte con todo el lote. Atómico:
            // jamás queda un `PriceReference isManualOverride` huérfano de una línea `ok:false`.
            if (r.sealedManualOverride) {
              await this.applySealedManualOverride(r.sealedManualOverride, actorUserId, tx);
            }
            results.push({
              index,
              ok: true,
              folios,
              inventoryItemIds,
              acquisitionCostCents: r.acquisitionCostCents ?? undefined,
            });
          } catch (e) {
            const err = e as BusinessException;
            results.push({
              index,
              ok: false,
              error: { code: err.code ?? 'VALIDATION_ERROR', message: err.message ?? 'error' },
            });
          }
        }

        const summary = {
          requested: items.length,
          createdItems,
          failedLines: results.filter((r) => !r.ok).length,
        };
        // Finaliza el claim con el resultado real (idempotencia + auditoría del lote).
        await tx.inventoryBatch.update({
          where: { id: req.batchKey },
          data: {
            createdItems: summary.createdItems,
            failedLines: summary.failedLines,
            resultJson: {
              summary,
              results,
              ...(photoHash ? { photoBodyHash: photoHash } : { bodyHash }),
              // AL-23: la marca nace CON las piezas; si el proceso muere tras el commit, el job sabe que faltó publicar.
              ...(createdItems > 0 ? { publishPending: true } : {}),
            } as unknown as Prisma.InputJsonValue,
          },
        });
        return { summary, results };
      });
      // ⭐ SU.8 — tras el commit, UNA llamada con todos los ids de las líneas `ok:true` (el cuerpo trocea y carga los
      // diales una vez). Solo aquí, en el procesamiento fresco: el fast-path de replay y la rama P2002 no publican.
      // `publishCreated` no lanza, así que nunca cae en el `catch` de abajo.
      const createdIds: string[] = [];
      const createdFolios: string[] = [];
      for (const line of results) {
        if (line.ok) {
          createdIds.push(...line.inventoryItemIds);
          createdFolios.push(...line.folios);
        }
      }
      const pubRes = await this.publishCreated(createdIds, 'alta_lote', createdFolios);
      await this.recordBatchPublication(req.batchKey, pubRes);
      const publication = mergePublication({}, pubRes);
      const outResults = await this.presentBatchResults(results, publication, actorRole, photoBody, items);
      if (photoBody) await this.learnBarcodes(actorUserId, req.batchKey, items, results);
      return { batchKey: req.batchKey, idempotentReplay: false, summary, results: outResults };
    } catch (e) {
      // P2002 en el claim = otra corrida ganó la carrera por este batchKey → replay (no duplica).
      if ((e as { code?: string })?.code === 'P2002') {
        const claimed = await this.prisma.inventoryBatch.findUnique({
          where: { id: req.batchKey },
        });
        if (claimed) {
          this.assertReplayMatches(claimed.resultJson, photoHash, bodyHash, rejectMismatch);
          return this.replayBatch(req.batchKey, claimed, photoBody, actorRole);
        }
        // Carrera extrema (la ganadora aún no commitea su claim visible): pide reintento.
        throw BusinessException.conflict('CONFLICT', 'batch is being processed; retry');
      }
      throw e;
    }
  }

  /**
   * Reconstruye la respuesta idempotente desde el InventoryBatch persistido. AL-22: el estado de publicación se LEE hoy; ⛔ no publica.
   * 💰 AL-30: ⛔ sin las líneas del cuerpo recibido (puede ser OTRO): a quién se le omite el costo lo dicen las piezas guardadas.
   */
  private async replayBatch(
    batchKey: string,
    existing: { resultJson: unknown },
    photo: boolean,
    actorRole?: Role,
  ): Promise<BatchCreateInventoryResponse> {
    const stored = existing.resultJson as StoredBatchResult;
    return {
      batchKey,
      idempotentReplay: true,
      ...(photo ? { alreadyApplied: true as const } : {}),
      summary: stored.summary,
      // §FOTO FT-23: la repetición de un alta por foto NO trae `published` (su pantalla no la afirma); no cambia con §ALTA-LOTE.
      results: await this.presentBatchResults(stored.results, stored.publication ?? {}, actorRole, photo, undefined, !photo),
    };
  }

  /** §ALTA-LOTE AL-24: el cuerpo de la repetición de un lote `create`. Solo su autor o `super_admin`; cualquier otro ⇒ 404. */
  async batchResult(batchKey: string, actorUserId: string, actorRole?: Role): Promise<BatchCreateInventoryResponse> {
    const row = await this.prisma.inventoryBatch.findUnique({ where: { id: batchKey } });
    if (!row || row.kind !== 'create' || (actorRole !== Role.super_admin && row.actorUserId !== actorUserId)) {
      throw BusinessException.notFound('NOT_FOUND', 'Batch not found');
    }
    return this.replayBatch(batchKey, row, (row.resultJson as unknown as StoredBatchResult).photoBodyHash != null, actorRole);
  }

  /**
   * §ALTA-LOTE: cada línea `ok` con `published`/`publishedCount`/`unpublishedReason` (AL-22) y sin el costo que el rol no puede ver
   * (AL-16: aportación; §FOTO FT-A1: alta por foto). Solo LECTURAS; se llama después del commit, así que no puede fallar la respuesta.
   */
  private async presentBatchResults(
    results: BatchLineResult[],
    publication: StoredPublication,
    actorRole: Role | undefined,
    photo: boolean,
    /** Las líneas que SE CREARON (solo el envío fresco); en la repetición y el GET manda lo que dicen las piezas. */
    lines?: BatchInventoryItemInput[],
    withPublication = true,
  ): Promise<BatchLineResult[]> {
    const ids = results.flatMap((r) => (r.ok ? r.inventoryItemIds : []));
    let states = new Map<string, PiecePublicationState>();
    try {
      states = await this.pieceStates(ids, publication);
    } catch (e) {
      this.logger.warn(`alta por lote: no se pudo leer el estado de publicación de ${ids.length} pieza(s) (${e instanceof Error ? e.message : String(e)})`);
    }
    return results.map((r) => {
      if (!r.ok) return r;
      const line = { ...r, ...(withPublication ? linePublication(r.inventoryItemIds, states) : {}) };
      // Aportación lo dicen la línea pedida y las piezas guardadas; sin ninguna de las dos, se oculta.
      const asked = lines?.[r.index]?.acquisitionType;
      const contribution =
        asked === 'aportacion_en_especie' || r.inventoryItemIds.some((id) => states.get(id)?.contribution ?? asked === undefined);
      if (actorRole !== Role.super_admin && (photo || contribution)) delete line.acquisitionCostCents;
      return line;
    });
  }

  /**
   * El estado HOY de cada pieza. `listed` NO basta para decir «a la venta»: el freno por costo (§PISO-COSTO) deja la pieza `listed` y la
   * tienda la oculta; la respuesta la da el MISMO decisor de venta que lee la tienda.
   */
  private async pieceStates(ids: string[], publication: StoredPublication): Promise<Map<string, PiecePublicationState>> {
    const out = new Map<string, PiecePublicationState>();
    if (ids.length === 0) return out;
    const items = await this.prisma.inventoryItem.findMany({ where: { id: { in: ids } }, include: PUBLISHABLE_INCLUDE });
    const dials = await this.loadPublishRunDials();
    const listed = items.filter((i) => i.status === 'listed');
    const batch = this.decider && listed.length > 0 ? await this.decider.loadBatch(listed) : null;
    const idle = items.filter((i) => i.status === 'in_stock');
    const ctx = idle.length > 0 ? await this.loadPublishPricingCtx(idle, dials) : null;
    for (const item of items) {
      let reason: UnpublishedReason | null = 'not_publishable';
      if (item.status === 'listed') {
        reason = null;
        if (batch) {
          try {
            await this.decider!.decide(item, dials.ivaDials, batch);
          } catch (e) {
            if (isCostFloorHeld(e)) reason = 'cost_floor';
            else if (isPricePending(e)) reason = 'price_pending';
            else throw e;
          }
        }
      } else if (REMOVED_STATUSES.includes(item.status) || (item.status === 'in_stock' && item.firstListedAt != null)) {
        // AL-32: retirada o dada de baja. Se decide ANTES que el resultado guardado y que el precio (el job anota `not_publishable`).
        reason = 'removed';
      } else if (item.status === 'in_stock') {
        const last = publication[item.id];
        if (last === 'not_publishable') reason = 'not_publishable';
        else if (this.pendingPublishStateOf(item, ctx!).missing.includes('price')) reason = 'price_pending';
        else if (last === 'busy_retry') reason = 'busy_retry';
        else reason = 'pending';
      } else if (item.firstListedAt != null && SOLD_ON_STATUSES.includes(item.status)) {
        reason = null;
      }
      out.set(item.id, { reason, contribution: item.acquisitionType === 'aportacion_en_especie' });
    }
    return out;
  }

  /**
   * AL-23: anota el resultado POR PIEZA y quita `publishPending` cuando ninguna queda sin resultado final. La petición y el job
   * escriben el mismo JSON: se escribe SOLO si sigue siendo el que se leyó (si no, se relee). Best-effort: si falla, la marca queda
   * y el job lo rehace.
   */
  private async recordBatchPublication(batchKey: string, run: PublishReevaluationResult[]): Promise<void> {
    if (run.length === 0) return;
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const row = await this.prisma.inventoryBatch.findUnique({ where: { id: batchKey }, select: { resultJson: true } });
        if (!row) return;
        const { publishPending: _pending, ...stored } = row.resultJson as unknown as StoredBatchResult;
        const publication = mergePublication(stored.publication ?? {}, run);
        const ids = stored.results.flatMap((r) => (r.ok ? r.inventoryItemIds : []));
        const next = { ...stored, publication, ...(unfinishedPieces(ids, publication).length > 0 ? { publishPending: true } : {}) };
        const written = await this.prisma.inventoryBatch.updateMany({
          where: { id: batchKey, resultJson: { equals: row.resultJson as Prisma.InputJsonValue } },
          data: { resultJson: next as unknown as Prisma.InputJsonValue },
        });
        if (written.count === 1) return;
      }
      this.logger.warn(`alta por lote ${batchKey}: la publicación no se pudo anotar (escrituras concurrentes); la rehace el job`);
    } catch (e) {
      this.logger.warn(`alta por lote ${batchKey}: no se pudo anotar la publicación (${e instanceof Error ? e.message : String(e)})`);
    }
  }

  /**
   * §ALTA-LOTE AL-23 — job `batch-publish-retry`. Lotes `create` con la marca, de 2 min a 24 h. A publicar van SOLO las piezas sin
   * resultado final que sigan `in_stock` y nunca publicadas; ⛔ nunca el lote entero. Un lote que falla no detiene a los demás.
   */
  async retryBatchPublications(now = new Date()): Promise<{ lots: number; pieces: number; published: number }> {
    const rows = await this.prisma.inventoryBatch.findMany({
      where: {
        kind: 'create',
        createdAt: { gte: new Date(now.getTime() - BATCH_RETRY_MAX_AGE_MS), lte: new Date(now.getTime() - BATCH_RETRY_MIN_AGE_MS) },
        resultJson: { path: ['publishPending'], equals: true },
      },
      orderBy: { createdAt: 'asc' },
    });
    let pieces = 0;
    let published = 0;
    for (const row of rows) {
      try {
        const stored = row.resultJson as unknown as StoredBatchResult;
        const ids = stored.results.flatMap((r) => (r.ok ? r.inventoryItemIds : []));
        const open = unfinishedPieces(ids, stored.publication ?? {});
        const items = await this.prisma.inventoryItem.findMany({
          where: { id: { in: open } },
          select: { id: true, folio: true, status: true, ownerType: true, firstListedAt: true },
        });
        const due = items.filter((i) => i.ownerType === 'platform' && i.status === 'in_stock' && i.firstListedAt == null);
        const dueIds = new Set(due.map((i) => i.id));
        const res = await this.publishCreated([...dueIds], 'alta_lote', due.map((i) => i.folio));
        // Lo que ya no se puede tocar (vendido, retirado, borrado) queda con resultado final para que la marca no sea eterna.
        const closed = open
          .filter((id) => !dueIds.has(id))
          .map((id) => ({ inventoryItemId: id, outcome: items.find((i) => i.id === id)?.status === 'listed' ? ('already_listed' as const) : ('not_publishable' as const), missing: [] }));
        await this.recordBatchPublication(row.id, [...res, ...closed]);
        pieces += dueIds.size;
        published += res.filter((r) => r.outcome === 'published').length;
      } catch (e) {
        this.logger.warn(`batch-publish-retry: lote ${row.id} falló (${e instanceof Error ? e.message : String(e)})`);
      }
    }
    if (rows.length > 0) this.logger.log(`batch-publish-retry: ${rows.length} lote(s), ${pieces} pieza(s) reintentadas, ${published} publicadas`);
    return { lots: rows.length, pieces, published };
  }

  /** §ALTA-LOTE AL-25. */
  private async assertLocationsExist(items: BatchInventoryItemInput[]): Promise<void> {
    const wanted = [...new Set(items.flatMap((i) => (i.locationId != null ? [i.locationId] : [])))];
    if (wanted.length === 0) return;
    const found = new Set((await this.prisma.vaultLocation.findMany({ where: { id: { in: wanted } }, select: { id: true } })).map((l) => l.id));
    const index = items.findIndex((i) => i.locationId != null && !found.has(i.locationId));
    if (index >= 0) throw BusinessException.validation('LOCATION_NOT_FOUND', 'Location not found', { index });
  }

  // ===================================================================================================
  // §FOTO (API_CONTRACT_FOTO FT-7/22/23/37) — alta por foto sobre el MISMO `batchCreate`.
  // ===================================================================================================

  /** Huella estable del cuerpo de una confirmación de foto. Lo que el rol no puede decidir (costo del operador) no cuenta. */
  private photoBodyHash(items: BatchInventoryItemInput[], role?: Role): string {
    const norm = items.map((i) => {
      const o: Record<string, unknown> = { ...i };
      if (role !== 'super_admin') {
        delete o.acquisitionCostCents;
        delete o.confirmAboveMarket;
      }
      return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));
    });
    return createHash('sha256').update(JSON.stringify(norm)).digest('hex');
  }

  /**
   * Misma llave con otro cuerpo ⇒ 409: con foto siempre (§FOTO FT-37); sin foto solo si lo pide el cuerpo (AL-30), si no ⇒ repetición.
   * Un lote viejo sin huella se repite como siempre.
   */
  private assertReplayMatches(stored: unknown, photoHash: string | null, bodyHash: string | null, rejectMismatch: boolean): void {
    const s = stored as Pick<StoredBatchResult, 'photoBodyHash' | 'bodyHash'> | null;
    const conflict =
      photoHash != null || s?.photoBodyHash != null ? photoHash !== (s?.photoBodyHash ?? null) : rejectMismatch && s?.bodyHash != null && s.bodyHash !== bodyHash;
    if (conflict) throw BusinessException.conflict('IDEMPOTENCY_CONFLICT', 'batchKey already used with a different body');
  }

  /**
   * Mercado vigente (MXN centavos) de la identidad de una línea de alta (misma función y fuente que §BOVEDA-REMEDIAR). `null` ⇒ sin mercado
   * o identidad no resoluble (jamás 0). Solo lectura. Lo usan el costo del alta por foto y el `prefill` del reconocimiento.
   */
  async photoMarketCentsOfLine(line: BatchInventoryItemInput): Promise<number | null> {
    try {
      const { dto } = await this.deriveFromSealedProduct(line);
      const d = dto as BatchInventoryItemInput;
      if (!d.cardId) return null;
      // §CONSOLAS-ANCLA criterio 20: la pantalla manda el patrón solo por su código; el mercado es el de SU producto (el mismo que su ancla),
      // jamás el de la reverse normal. Un código o acabado inválido no se sustituye: la línea falla después con su propio código.
      let cardProductId = d.cardProductId ?? null;
      if (cardProductId == null && d.productType === 'raw' && d.pattern != null && d.finish === PATTERN_FINISH) {
        cardProductId = (await this.patternVersionsOf(d.cardId)).find((p) => p.code === d.pattern)?.productId ?? null;
      }
      return await this.marketCentsOfIdentity({
        cardId: d.cardId,
        productType: d.productType,
        finish: d.productType === 'raw' ? (d.finish ?? 'normal') : 'normal',
        language: d.language ?? 'en',
        cardProductId,
        rawCondition: d.productType === 'raw' ? (d.rawCondition ?? 'NM') : null,
        gradingCompany: d.gradingCompany ?? null,
        gradeValue: d.gradeValue ?? null,
        sealedTcgplayerProductId: d.productType === 'sealed' ? (d.tcgplayerProductId ?? null) : null,
      });
    } catch (e) {
      if (e instanceof BusinessException) return null;
      throw e;
    }
  }

  /** §CONSOLAS-ANCLA regla 4: UNA lectura de evidencia por petición (confirmar o reconocer). `undefined` fuera de `on`. */
  async photoBuyRefs(cardIds: readonly string[]): Promise<ConsoleBuyRefOf | undefined> {
    if (!this.evidence || cardIds.length === 0) return undefined;
    const refOf = await loadConsoleBuyRefs({ evidence: this.evidence, pricing: this.pricing }, cardIds);
    return refOf.active ? refOf : undefined;
  }

  /**
   * §CONSOLAS-ANCLA regla 5 — la base del 70 % del alta por foto: el MENOR entre el mercado de la línea y el ancla de compra de su llave. El
   * mercado en español ya viene con el % aplicado ⇒ el tope es ancla × %. Sin precio comprobado ⇒ `noVerified` (sin base). Sin mercado, como hoy.
   */
  async photoBuyBasisOfLine(
    line: BatchInventoryItemInput,
    buyRefOf: ConsoleBuyRefOf | undefined,
  ): Promise<{ marketCents: number | null; basisCents: number | null; noVerified: boolean }> {
    const marketCents = await this.photoMarketCentsOfLine(line);
    const asIs = { marketCents, basisCents: marketCents, noVerified: false };
    if (marketCents == null || !buyRefOf) return asIs;
    const d = (await this.deriveFromSealedProduct(line)).dto as BatchInventoryItemInput;
    if (d.productType !== 'raw' || !d.cardId) return asIs;
    const finish: Finish = d.finish ?? 'normal';
    let version: PieceVersion = { language: d.language ?? 'en', stamp: null };
    try {
      version = await this.resolveVersionForAlta(d, d.cardId);
    } catch (e) {
      if (!(e instanceof BusinessException)) throw e; // identidad inválida: la línea falla después con su propio código
    }
    const stamp = version.stamp && !(await this.inheritsNormalPrice(d.cardId, finish, version)) ? version.stamp : null;
    const ref = await buyRefOf(
      stamp
        ? { cardId: d.cardId, productType: 'raw', finish: refFinishOf(stamp, finish), cardProductId: stamp.internalId }
        : { cardId: d.cardId, productType: 'raw', finish },
      null, // solo el ancla: el menor se toma aquí, después del % de español
    );
    if (!ref) return asIs;
    const unverified = { marketCents, basisCents: null, noVerified: true };
    if (ref.paused) return unverified;
    if (ref.referenceMxnCents == null) return asIs;
    let cap = ref.referenceMxnCents;
    if (version.language === 'es') {
      const pct = await this.pricing.loadSpanishMarketPct();
      if (pct == null) return unverified;
      cap = scaleByPct(cap, pct);
    }
    return { marketCents, basisCents: Math.min(marketCents, cap), noVerified: false };
  }

  /** §CONSOLAS-ANCLA regla 5: la liga que hereda (`inheritsBase` sin mercado propio) usa la llave de la normal. */
  private async inheritsNormalPrice(cardId: string, finish: Finish, version: PieceVersion): Promise<boolean> {
    if (version.stamp?.inheritsBase !== true || !this.decider) return false;
    const card = await this.prisma.card.findUnique({ where: { id: cardId } });
    if (!card) return false;
    const hypo = hypotheticalRawSaleItem({ id: 'foto-version', folio: 'FOTO', card, finish, language: version.language, cardProductId: version.stamp.productId });
    return this.decider.versionReferences(hypo, version, await this.decider.loadBatch([hypo])).inherited;
  }

  private async planPhotoLines(items: BatchInventoryItemInput[], role?: Role): Promise<{ lines: BatchInventoryItemInput[] }> {
    const lines: BatchInventoryItemInput[] = [];
    // §CONSOLAS-ANCLA: una lectura de evidencia para todas las líneas de foto.
    const buyRefOf = await this.photoBuyRefs([...new Set(items.filter((l) => l.source === 'photo' && l.cardId).map((l) => l.cardId as string))]);
    for (let index = 0; index < items.length; index++) {
      const line = items[index];
      if (line.source !== 'photo') {
        lines.push(line);
        continue;
      }
      const out: BatchInventoryItemInput = { ...line, acquisitionType: 'compra', listPriceCents: undefined, acquisitionPct: undefined };
      const { marketCents: market, basisCents, noVerified } = await this.photoBuyBasisOfLine(out, buyRefOf);
      if (role === 'super_admin' && line.acquisitionCostCents != null) {
        // §CONSOLAS-ANCLA: confirmación (no bloqueo) contra el menor; sin precio comprobado, contra el mercado como hoy.
        const top = basisCents ?? market;
        if (top != null && line.acquisitionCostCents > top && line.confirmAboveMarket !== true) {
          throw BusinessException.badRequest('COST_ABOVE_MARKET', 'cost is above the market price', {
            index,
            marketCents: top,
            ...(market != null && top < market ? { reason: 'above_verified_price' } : {}),
          });
        }
        out.acquisitionCostCents = line.acquisitionCostCents;
      } else {
        // Operador (o súper-admin sin costo): 70 % automático; un costo mandado por el operador se IGNORA (el controlador lo audita).
        if (basisCents == null) {
          throw BusinessException.validation('PHOTO_MARKET_UNAVAILABLE', 'no market price for this identity: the cost cannot be pre-filled', {
            index,
            ...(noVerified ? { reason: 'no_verified_price' } : {}),
          });
        }
        out.acquisitionCostCents = photoCostFromMarket(basisCents);
      }
      delete out.confirmAboveMarket;
      lines.push(out);
    }
    return { lines };
  }

  /** FT-20 (2): foto con `barcode` resuelta por IA + pieza confirmada ⇒ se aprende `upc → producto`. Best-effort: jamás tumba el alta. */
  private async learnBarcodes(userId: string, shotId: string, items: BatchInventoryItemInput[], results: BatchLineResult[]): Promise<void> {
    try {
      const row = await this.prisma.photoRecognition.findUnique({ where: { userId_clientShotId: { userId, clientShotId: shotId } } });
      const stored = row?.resultJson as { barcode?: string; source?: string; candidates?: Array<{ sealedProductId?: string }> } | null | undefined;
      if (!stored?.barcode || stored.source !== 'ai') return;
      // FO-S1: solo se asocia el UPC con el producto que el SERVIDOR identificó (candidato guardado), no con lo que mande la línea.
      const recognized = new Set((stored.candidates ?? []).map((c) => c.sealedProductId).filter((x): x is string => !!x));
      for (let i = 0; i < items.length; i++) {
        const line = items[i];
        if (line.source === 'photo' && line.productType === 'sealed' && line.sealedProductId && recognized.has(line.sealedProductId) && results[i]?.ok) {
          await recordSealedBarcode(this.prisma, { upc: stored.barcode, sealedProductId: line.sealedProductId, source: 'learned' });
        }
      }
    } catch (e) {
      this.logger.warn(`photo: autoaprendizaje de UPC falló (${(e as Error).message})`);
    }
  }

  /**
   * v1.16-master-set (§4.17b) — PUBLICAR POR LOTE (varias piezas → `listed`). Por línea:
   *  - `listPriceCents` presente → override manual; ausente → precio de venta **derivado** server-side
   *    de la curva de precios (v2.0, §4.36.1, SEC-A1) vía el SEAM ÚNICO `pricing.decideSalePrice` —
   *    sin rareza ni acabado como parámetro de monto (criterio 84); la rareza solo alimenta el
   *    veredicto del guardarraíl, que el propio seam devuelve junto al precio.
   *  - Una pieza cuyo precio NO se resuelve (sin `PriceReference`) o cuyo guardarraíl premium-en-el-
   *    piso dispara → `PRICE_PENDING`, NO se publica (regla "solo se lista lo que tiene precio",
   *    §4.9). Sellado sin override → `PRICE_PENDING`.
   *  - **Errores por-línea** (no encontrada, no `platform`, graded sin certNumber, precio pendiente)
   *    no tumban las demás → HTTP 200. Re-publicar una `listed` = no-op idempotente (`ok:true`).
   *  - Pago mínimo de BE-25: iza la curva (`PricingService.loadPricingCurve()`) UNA vez y usa
   *    `getReferencesBatch` (1 lote de referencias) — sin N+1 de settings ni de referencias.
   */
  async bulkPublish(
    req: BulkPublishRequest,
    actorUserId: string,
    actorRole?: Role,
  ): Promise<BulkPublishResponse> {
    // Idempotencia opcional del lote (si trae batchKey) — replay devuelve lo guardado.
    if (req.batchKey) {
      const existing = await this.prisma.inventoryBatch.findUnique({ where: { id: req.batchKey } });
      if (existing) {
        const stored = existing.resultJson as unknown as BulkPublishResponse;
        return stored;
      }
    }

    const ids = req.items.map((i) => i.inventoryItemId);
    const items = await this.prisma.inventoryItem.findMany({
      where: { id: { in: ids } },
      include: PUBLISHABLE_INCLUDE,
    });
    const byId = new Map(items.map((i) => [i.id, i]));
    // 💰 v1.83 (§M11-SP.4): una línea con precio sobre sellado LIGADO ⇒ `422` del LOTE ENTERO; sobre sellado sin
    // producto, solo el dueño. Antes del reprecio, de la publicación y del registro del lote: nada escrito.
    assertSealedPriceWriters(
      req.items.flatMap((line) => {
        const it = byId.get(line.inventoryItemId);
        return it
          ? [{ productType: it.productType, listPriceCents: line.listPriceCents, sealedProductId: it.sealedProductId, itemId: it.id }]
          : [];
      }),
      { role: actorRole },
    );

    // v1.26 (P-7 ⑤, §4.24e): REPRECIO FRESCO on-demand ANTES de resolver el precio. Solo para las
    // líneas RAW cuyo precio se DERIVARÍA (sin override de línea ni de item) — así el fetch fresco no
    // gasta cuota en piezas con precio manual. Funciona sobre inventario UNPUBLISHED (`in_stock`): el
    // status de origen no cambia aquí; solo se refresca la `PriceReference` que leerá `getReferencesBatch`.
    // MONEY-SAFE: un fallo/agotamiento de cuota del reprecio NO tumba la publicación — se cae a la
    // referencia ALMACENADA (o, si sigue sin precio, al gate ④ que ESCALA a pendiente y NO publica).
    if (req.repriceFresh) {
      const freshPairs = req.items
        .map((line) => ({ line, item: byId.get(line.inventoryItemId) }))
        .filter(
          // H-1 (E5-bis): `<= 0` es AUSENTE en los dos niveles (línea y pieza), así que esa pieza SÍ
          // va a derivar precio y por tanto SÍ necesita el reprecio fresco.
          ({ line, item }) =>
            item != null &&
            item.productType === 'raw' &&
            !hasManualPrice(line) &&
            // v1.83 (§M11-SP.1): de la PIEZA, el predicado único (raw ⇒ solo `listPriceCents`).
            manualSaleOf(item!) == null,
        )
        .map(({ item }) => item!);
      const freshCardIds = [...new Set(freshPairs.map((i) => i.cardId))];
      const freshFinishes = [...new Set(freshPairs.map((i) => i.finish))];
      if (freshCardIds.length > 0) {
        try {
          await this.pricing.refreshCardPrices(freshCardIds, freshFinishes);
        } catch (e) {
          // Nunca inventa ni pone 0: el fallo degrada a la ref almacenada/pending (gate ④).
          this.logger.warn(`repriceFresh falló (se usa ref almacenada): ${(e as Error).message}`);
        }
      }
    }

    // Pago mínimo BE-25: reglas de venta + spreads izados UNA vez; referencias y overrides M-30 en
    // lote (sin N+1). El pipeline por-pieza vive en los helpers compartidos con `publishAll`
    // (§4.26c: pipeline IDÉNTICO — un solo cuerpo, prohibido duplicarlo).
    const ctx = await this.loadPublishPricingCtx(items);

    const results: BulkPublishLineResult[] = [];
    let published = 0;
    for (let index = 0; index < req.items.length; index++) {
      const line = req.items[index];
      const item = byId.get(line.inventoryItemId);
      // v1.26 (④): id de la entrada pendiente si esta línea escala por priceless (deep-link a M2).
      let pendingPriceEntryId: string | undefined;
      try {
        if (!item) throw BusinessException.notFound('NOT_FOUND', 'Inventory item not found');
        this.assertPublishableGuards(item);

        const resolved = await this.resolvePublishSalePrice(item, line.listPriceCents ?? null, ctx);
        if (!resolved.ok) {
          pendingPriceEntryId = resolved.pendingPriceEntryId;
          throw BusinessException.validation('PRICE_PENDING', resolved.message);
        }

        await this.claimListed(item, line.listPriceCents);
        published++;
        results.push({
          index,
          inventoryItemId: line.inventoryItemId,
          ok: true,
          status: 'listed',
          salePriceCents: resolved.salePriceCents,
          priceSource: resolved.priceSource,
        });
      } catch (e) {
        const err = busyIfTimeout(e) as BusinessException;
        results.push({
          index,
          inventoryItemId: line.inventoryItemId,
          ok: false,
          error: { code: err.code ?? 'VALIDATION_ERROR', message: err.message ?? 'error' },
          // v1.26 (④): solo presente cuando la línea escaló por priceless (PRICE_PENDING).
          ...(pendingPriceEntryId ? { pendingPriceEntryId } : {}),
        });
      }
    }

    const summary = {
      requested: req.items.length,
      published,
      failedLines: results.filter((r) => !r.ok).length,
    };
    const response: BulkPublishResponse = { summary, results };
    if (req.batchKey) {
      await this.prisma.inventoryBatch.create({
        data: {
          id: req.batchKey,
          actorUserId,
          kind: 'publish',
          requested: summary.requested,
          createdItems: summary.published,
          failedLines: summary.failedLines,
          resultJson: response as unknown as Prisma.InputJsonValue,
        },
      });
    }
    return response;
  }

  // ============ v1.28 (P-19, §4.26c) — pipeline de publicación COMPARTIDO + publish-all ============

  /**
   * Iza el contexto de precio de publicación (pago mínimo BE-25): reglas de venta + spreads del
   * sellado + referencias y overrides M-30 EN LOTE para las piezas que DERIVAN precio. Para el
   * SELLADO derivable la clave del lote es la de MERCADO (`sealed:tcg:<productId>`, finish normal);
   * un sellado no mapeado no aporta clave (sin market → solo override). Los overrides M-30 solo
   * aplican a raw/graded (el sellado conserva su cadena H-1, §4.26b).
   */
  private async loadPublishPricingCtx(
    items: PublishableItem[],
    base?: Pick<PublishPricingCtx, 'curve' | 'sealed' | 'premiumFloorPolicy' | 'ivaDials'>,
  ): Promise<PublishPricingCtx> {
    const curve = base?.curve ?? (await this.pricing.loadPricingCurve());
    const premiumFloorPolicy = base?.premiumFloorPolicy ?? (await this.pricing.loadSalePremiumFloorPolicy());
    const sealed = base?.sealed ?? (await this.pricing.loadSealedSpreads());
    // 💰 v1.83.1: los diales, una lectura por contexto (o los del llamador).
    const ivaDials = base?.ivaDials ?? (await this.settings.getIvaDials());
    // ⭐ §PISO-COSTO F0: las referencias del SELLADO derivable (sin retención: «el sellado no tiene candado») salen de la entrada
    // del cuerpo único; raw/graded ya NO se leen aquí — las decide `SaleDecisionService` (abajo, `live`).
    const decider = this.decider ?? new SaleDecisionService(this.pricing);
    const sealedDerivable = items.filter((i) => i.productType === 'sealed' && manualSaleOf(i) == null);
    const refs = sealedDerivable.length > 0 ? await decider.loadReferences(sealedDerivable) : new Map<string, PriceInfo>();
    const variantOverrides = new Map<string, VariantPriceOverride>();
    const versions = await this.versionSalesOf(items, ivaDials);
    const live = await this.liveSalesOf(items, versions, ivaDials, decider, { curve, premiumFloorPolicy });
    return { curve, premiumFloorPolicy, sealed, ivaDials, refs, variantOverrides, versions, live };
  }

  /**
   * ⭐ §PISO-COSTO F0 (MP-2/MP-3) — raw/graded de versión (en, sin liga) sin precio a mano: las decide el CUERPO ÚNICO
   * (`SaleDecisionService.decide`), el mismo que catálogo y carrito, en vez de la derivación propia de la cola. Un lote por contexto.
   */
  private async liveSalesOf(
    items: PublishableItem[],
    versions: NonNullable<PublishPricingCtx['versions']>,
    ivaDials: IvaDials,
    decider: SaleDecisionService,
    hoisted: { curve: PricingCurve; premiumFloorPolicy: PremiumFloorPolicy },
  ): Promise<NonNullable<PublishPricingCtx['live']>> {
    const out: NonNullable<PublishPricingCtx['live']> = new Map();
    const candidates: SaleItem[] = items.filter(
      (i) =>
        i.productType !== 'sealed' &&
        i.language !== 'es' &&
        !versions.has(i.id) &&
        manualSaleOf(i) == null &&
        this.pricing.tryGradeKeyFor(i) != null,
    );
    if (candidates.length === 0) return out;
    const batch = await decider.loadBatch(candidates, hoisted);
    for (const i of candidates) {
      try {
        // §PISO-COSTO F1: la cola de publicación muestra el precio CRUDO de mercado (el freno actúa al dejar la pieza `listed`, en línea).
        const d = await decider.decide(i, ivaDials, { ...batch, costFloor: COST_FLOOR_OFF });
        out.set(i.id, { ok: true, listCents: d.listPriceCents, basis: d.priceBasis });
      } catch (e) {
        // Un error de FÓRMULA (diales inválidos) deja esa pieza sin precio en la cola; ⛔ no tumba la lista entera.
        if (e instanceof FeeFormulaError) {
          out.set(i.id, { ok: false, reason: 'fee_formula' });
          continue;
        }
        if (!isPricePending(e)) throw e;
        out.set(i.id, { ok: false, reason: String((e.details as { reason?: string } | undefined)?.reason ?? 'no_market') });
      }
    }
    return out;
  }

  /**
   * 💰 v1.116⟨ids⟩ (§IDS.2) — las piezas de versión distinta de (en, sin liga) se preciAN por el cuerpo único (su referencia
   * de entrada, X, curva, piso), no por la derivación de publicación (que lee la referencia de la carta base). Una lectura de
   * productos de liga por contexto; el lote del cuerpo, solo si hay alguna.
   */
  private async versionSalesOf(items: PublishableItem[], ivaDials: IvaDials): Promise<NonNullable<PublishPricingCtx['versions']>> {
    const out: NonNullable<PublishPricingCtx['versions']> = new Map();
    const candidates = items.filter((i) => i.language === 'es' || i.cardProductId != null);
    if (candidates.length === 0) return out;
    const stamps = await this.pricing.findStampedProducts(candidates.map((i) => i.cardProductId));
    // v1.116.2⟨ids⟩ (D-IDS-1): las piezas de producto separado (`promo`/`deck_exclusive`) también las decide el cuerpo (⇒ pending).
    const separate = await this.pricing.findSeparateProductIds(candidates.map((i) => i.cardProductId));
    // `PublishableItem` (carta + precio del producto) ya ES un `SaleItem`: sin cast.
    const versioned: SaleItem[] = candidates.filter(
      (i) => !isDefaultVersion(pieceVersionOf(i, stamps)) || (i.cardProductId != null && separate.has(i.cardProductId)),
    );
    if (versioned.length === 0) return out;
    if (!this.decider) {
      for (const i of versioned) out.set(i.id, { ok: false, reason: 'no_decider' });
      return out;
    }
    const batch = await this.decider.loadBatch(versioned);
    for (const i of versioned) {
      try {
        // §PISO-COSTO F1: la cola de publicación muestra el precio CRUDO de mercado (el freno actúa al dejar la pieza `listed`, en línea).
        const d = await this.decider.decide(i, ivaDials, { ...batch, costFloor: COST_FLOOR_OFF });
        out.set(i.id, { ok: true, listCents: d.listPriceCents, basis: d.priceBasis });
      } catch (e) {
        // Un error de FÓRMULA (diales inválidos) deja esa pieza sin precio en la cola; ⛔ no tumba la lista entera.
        if (e instanceof FeeFormulaError) {
          out.set(i.id, { ok: false, reason: 'fee_formula' });
          continue;
        }
        if (!isPricePending(e)) throw e;
        out.set(i.id, { ok: false, reason: String((e.details as { reason?: string } | undefined)?.reason ?? 'no_market') });
      }
    }
    return out;
  }

  /**
   * Guards por-pieza compartidos por `bulkPublish` y `publishAll` (pipeline IDÉNTICO §4.26c):
   *  - solo inventario de PLATAFORMA;
   *  - [MONEY · WS-E] status de ORIGEN ∈ {in_stock, listed} (anti-double-sell: publicar una
   *    reserved/in_custody/lost/... la re-abriría a un segundo checkout);
   *  - gradeada exige `certNumber` para publicarse (v1.2/M-12);
   *  - gradeada exige **IDENTIDAD DE SLAB** (`gradingCompany` + `gradeValue`) para publicarse
   *    (v1.53-b, M-1 — ver abajo).
   */
  private assertPublishableGuards(item: PublishableItem): void {
    if (item.ownerType !== 'platform') {
      throw BusinessException.validation('VALIDATION_ERROR', 'item is not platform inventory');
    }
    if (!PUBLISHABLE_ORIGIN_STATUSES.includes(item.status)) {
      throw BusinessException.validation(
        'ITEM_NOT_PUBLISHABLE',
        `item status '${item.status}' cannot be published`,
        { status: item.status },
      );
    }
    if (item.productType === 'graded' && (!item.certNumber || item.certNumber.trim() === '')) {
      throw BusinessException.validation(
        'VALIDATION_ERROR',
        'graded items require certNumber to be published',
      );
    }
    // v1.53-b (M-1, **MONEY**) — **publicar un slab exige saber QUÉ GRADO ES.**
    //
    // Hasta aquí el único requisito de graduación para publicar era `certNumber`, y eso dejaba un
    // hueco REAL, no teórico: `resolvePublishSalePrice` corta con `if (manual != null) return` en su
    // PRIMERA línea, **antes** de su propia comprobación de identidad de slab. Así que una graduada
    // con `listPriceCents` manual nunca llegaba a esa comprobación y se publicaba con
    // `gradingCompany`/`gradeValue` nulos — quedaba `listed` + `sellable`, comprable por
    // `inventoryItemId`, y sin `gradeKey` que emitir (la raíz de I-2 en `catalog.buildGroups`).
    //
    // El monto NO estaba inventado (es el override explícito del admin), así que esto no era una
    // fuga de dinero; lo que se publicaba era una pieza **cuya identidad el sistema no conoce**, en
    // un marketplace donde el grado ES el producto. `createItem` ya exige los tres campos para
    // `graded` (`validateProductShape`, API_CONTRACT §M1 alta); esto cierra la misma invariante en
    // la otra puerta, y su forma es la del cert: mismo código, mismo `422`, misma degradación
    // por-línea en `bulkPublish`/`publishAll` (una línea inválida no tumba las demás).
    //
    // Efecto práctico: las piezas que nacen sin identidad (`convertToInventory`, §9 D-BG-3) dejan de
    // poder llegar a `listed` por precio manual. La reparación es capturar empresa+grado por
    // `PATCH /admin/inventory/items/:id` (§4.40.5b) y volver a publicar.
    if (
      item.productType === 'graded' &&
      (!item.gradingCompany || !item.gradeValue || item.gradeValue.trim() === '')
    ) {
      throw BusinessException.validation(
        'VALIDATION_ERROR',
        'graded items require gradingCompany and gradeValue to be published',
      );
    }
  }

  /**
   * Precio de publicación de UNA pieza — precedencia NORMATIVA v1.28 (§4.26b/§4.26c):
   * `listPriceCents (línea o pieza) > [sealed: H-1 override/mercado×spread | raw/graded:
   * sellOverride M-30 > regla por rareza+acabado] > PRICE_PENDING`.
   * Priceless ⇒ ESCALA a la cola (④ v1.26, `context='inventory'`, dedupe idempotente) y devuelve
   * `ok:false` (la pieza NO se publica; money-safe, jamás se lista sin precio). SEC-A1: todo sale
   * de BD/settings, nada del DTO del cliente (el `lineListPrice` es el override manual del admin).
   */
  private async resolvePublishSalePrice(
    item: PublishableItem,
    lineListPriceCents: number | null,
    ctx: PublishPricingCtx,
  ): Promise<PublishPriceResolution> {
    // v1.51 (fase 8) — LA DECISIÓN sale del cuerpo compartido; aquí solo vive **el efecto**.
    const derived = this.derivePublishSalePrice(item, lineListPriceCents, ctx);
    if (derived.ok) {
      // §4.36.5c — SALIDA SIMÉTRICA: el MISMO seam que escala CIERRA. Si el barrido ya escribió una
      // `PriceReference` real y el precio volvió a resolver, la entrada `open` de esta clave se
      // cierra SOLA aquí, sin intervención manual.
      // Solo con precio DERIVADO: un precio manual no dice nada sobre el mercado de la variante
      // (cerrar por él apagaría un aviso que sigue siendo cierto). v1.80.8.4 (VQ-6): el sellado
      // derivado TAMBIÉN cierra aquí (antes nunca cerraba).
      if (derived.pendingKey != null && derived.priceSource === 'derived') {
        await this.pricing.settlePendingForVariant(null, derived.pendingKey, 'inventory');
      }
      return { ok: true, salePriceCents: derived.salePriceCents, priceSource: derived.priceSource };
    }
    const k = derived.pendingKey;
    // v1.53 (§4.40.4c): sin variante NO se toca la cola. La pieza no se publica igual (`ok:false`),
    // pero el aviso que se abriría sería sobre un mercado que nadie puede consultar.
    const pendingPriceEntryId =
      k == null
        ? undefined
        : k.productType === 'sealed'
          ? // v1.42 (BLOQ-2b): `sealedProductId` de la pieza a la clave de la cola (ETB y blíster no colapsan).
            await this.pricing.escalatePending(
              k.cardId,
              'sealed',
              k.gradeKey,
              'inventory',
              undefined,
              'normal',
              null,
              k.sealedProductId ?? null,
              // Motivo: el sellado solo cae aquí sin override y sin mercado (`computeSealedSalePrice`
              // ⇒ pending). Sin él la fila nacía `reason=null` («sin motivo» en M2).
              derived.pendingReason ?? 'no_market',
            )
          : // ④ + §4.36.5c: escala con el gradeKey server-side + acabado del item (la cola es POR
            // acabado, M-19) y con la RAZÓN, que es lo que hace triable la cola en M2.
            await this.pricing.settlePendingForVariant(
              derived.pendingReason ?? 'no_market',
              {
                cardId: k.cardId,
                productType: k.productType,
                gradeKey: k.gradeKey,
                finish: k.finish,
                // R3: money-safe — una promo y su set base son entradas SEPARADAS de la cola.
                cardProductId: k.cardProductId ?? null,
              },
              'inventory',
            );
    return { ok: false, message: derived.message, pendingPriceEntryId };
  }

  /**
   * v1.51 (fase 8, §4.39m.1) — **la precedencia de precio de publicación, SIN efectos.** Ver el
   * docblock de `PublishPriceDerivation`: esto lo leen la cola `pending-publish` (que **no puede
   * escribir**) y `resolvePublishSalePrice` (que **añade** la escalada/cierre de la cola de M2).
   *
   * Precedencia NORMATIVA v1.28 (§4.26b/§4.26c): `listPriceCents (línea o pieza) > [sealed: H-1
   * override/mercado×spread | raw/graded: sellOverride M-30 > curva] > PRICE_PENDING`.
   * SEC-A1: todo sale de BD/settings, nada del DTO del cliente (el `lineListPrice` es el override
   * manual del admin). **Sin dato de mercado el PISO NO GANA** (decisión LOCKED §4.36.0).
   */
  private derivePublishSalePrice(
    item: PublishableItem,
    lineListPriceCents: number | null,
    ctx: PublishPricingCtx,
  ): PublishPriceDerivation {
    // H-1 (E5-bis): precedencia línea → pieza con «presente ⇔ > 0». Con `??` un `0` en la LÍNEA
    // cortocircuitaba y enmascaraba el override de la pieza; con `firstPresentAmount` cae al
    // siguiente peldaño, que es lo que dice §4.36.6.
    // 💰 v1.83 (§M11-SP.4): una línea con precio sobre sellado LIGADO ya no llega aquí (`422
    // SEALED_PRICE_IS_PER_PRODUCT` antes de todo); la de sellado sin producto solo la manda el dueño.
    const line = firstPresentAmount(lineListPriceCents);
    if (line != null) {
      // Un `listPriceCents` por línea es el override manual de M1 (§4.36.6).
      return {
        ok: true,
        salePriceCents: line,
        priceSource: 'manual',
        priceBasis: 'override',
        fixedDisplayCents: null,
        ...(item.productType === 'sealed' ? { sealedOrigin: 'piece' as const } : {}),
        pendingKey: null,
      };
    }
    // 💰 v1.83 (§M11-SP.1): EL predicado único de «precio a mano» (sellado: producto > pieza; raw/graded: pieza).
    // Sellado: producto > pieza (si hay precio del producto, `manualSaleOf` NO devuelve la pieza).
    const manual = manualSaleOf(item);
    if (manual?.origin === 'piece') {
      // Un `listPriceCents` por pieza es el override manual de M1 (§4.36.6); en sellado, el peldaño 2 (legado).
      return {
        ok: true,
        salePriceCents: manual.listCents,
        priceSource: 'manual',
        priceBasis: 'override',
        fixedDisplayCents: null,
        ...(item.productType === 'sealed' ? { sealedOrigin: 'piece' as const } : {}),
        pendingKey: null,
      };
    }
    // 💰 v1.116⟨ids⟩ (§IDS.2, I-3): una versión (español o de liga) la decidió el cuerpo único en el contexto. Sin precio ⇒ no
    // se publica y ⛔ sin clave de cola (no escala ni cierra entradas de la inglesa).
    if (item.language === 'es' || ctx.versions?.has(item.id)) {
      const v = ctx.versions?.get(item.id);
      if (v?.ok) {
        return { ok: true, salePriceCents: v.listCents, priceSource: 'derived', priceBasis: v.basis, fixedDisplayCents: null, pendingKey: null };
      }
      return {
        ok: false,
        message: `No resolvable sale price for this version (${v && !v.ok ? v.reason : 'unresolved'}); not published, not escalated`,
        pendingKey: null,
        pendingReason: null,
      };
    }
    if (item.productType === 'sealed') {
      // v1.23-sealed-sales (§4.23d) + 💰 v1.83: el sellado decide TODO en el resolvedor ÚNICO (precio del
      // producto > pieza > mercado×spread > PRICE_PENDING), mismo cuerpo que catálogo/Compra/grid.
      const gk = this.pricing.sealedMarketGradeKeyForItem(item);
      const ref = gk ? ctx.refs.get(`${item.cardId}|sealed|${gk}|normal`) : undefined;
      const sale = this.pricing.resolveSealedSalePrice(item, ref, ctx.sealed, ctx.ivaDials);
      if (sale.origin === 'product' || sale.origin === 'piece') {
        // Precio a mano del dueño por producto (la pieza ya retornó arriba): manual, `override`, sin clave de cola
        // (un precio manual no dice nada del mercado; la cola del producto la cierra el `PUT` del dueño).
        return {
          ok: true,
          salePriceCents: sale.salePriceCents as number,
          priceSource: 'manual',
          priceBasis: 'override',
          fixedDisplayCents: sale.fixedDisplayCents,
          sealedOrigin: sale.origin,
          pendingKey: null,
        };
      }
      // v1.80.8.4 (VQ-6): UNA sola clave para escalar y para cerrar — la salida simétrica del sellado
      // tiene que casar exactamente con la entrada que abrió esta misma derivación. Techlead D-1: la
      // clave sale de la derivación COMPARTIDA con el barrido VQ (`sale-queue-key.ts`), no se arma aquí.
      // (Sellado no mapeado ⇒ gradeKey estructural `'sealed'`, §4.40.4d / §4.19d.)
      const sealedKey: PendingVariantKey = sealedSaleQueueKeyOf(item, this.pricing);
      if (sale.salePriceCents == null) {
        // ④: escala con el gradeKey de MERCADO; sellado no mapeado cae al gradeKey estructural.
        // v1.51 (fase 8, §4.39m.1): este cuerpo YA NO escala — es puro y devuelve la `pendingKey`;
        // quien escribe en la cola es `resolvePublishSalePrice` (el `escalatePending` con el
        // `sealedProductId` de la pieza, v1.42/BLOQ-2b, vive allí).
        return {
          ok: false,
          message: 'No resolvable sale price for sealed (no override and no market); not published',
          pendingKey: sealedKey,
          pendingReason: null,
        };
      }
      // ⭐ v1.80.8.4 (VQ-6, ARCHITECTURE §4.36.5 c-bis punto 4): el sellado que RESUELVE con precio
      // derivado (override de variante o mercado×spread) devuelve su clave para que
      // `resolvePublishSalePrice` CIERRE su fila. Antes era `pendingKey: null` y la fila `no_market` del
      // sellado solo la cerraba el override manual. El precio manual por pieza retorna arriba con
      // `pendingKey: null` ⇒ no cierra (igual que raw/graded).
      return {
        ok: true,
        salePriceCents: sale.salePriceCents,
        priceSource: 'derived',
        priceBasis: sealedPriceBasisOf(sale),
        fixedDisplayCents: null,
        sealedOrigin: sale.origin,
        pendingKey: sealedKey,
      };
    }
    // raw/graded — v2.0 (P-48, §4.36.1): derivado server-side (SEC-A1) por la CURVA sobre el VALOR DE
    // MERCADO del acabado de ESTA pieza. Ya no depende de la rareza ni del acabado (criterio 84); el
    // sellOverride de la variante (M-30) pisa la curva (misma precedencia que storefront/checkout).
    // SIN dato de mercado ⇒ PRICE_PENDING y escala a la cola: el PISO NO gana (decisión LOCKED).
    // v1.53 (§4.40.4, MONEY) — PUBLICACIÓN: sin identidad de slab NO hay clave de precio, así que la
    // pieza **no se publica**. Y NO se escala a la cola de precios: la cola es por VARIANTE
    // (`cardId|productType|gradeKey|finish`) y aquí no hay variante que encolar — lo que falta no es
    // un precio, es saber QUÉ SLAB ES. La reparación es capturar empresa+grado por
    // `PATCH /admin/inventory/items/:id` (§4.40.5b); entra al censo §4.40.8.
    // Antes esta pieza se publicaba al precio de un `graded:PSA:10`, el grado más caro.
    // Techlead D-1: la clave de COLA de la pieza sale de la derivación compartida con el barrido VQ
    // (`saleQueueKeyOf`); su `gradeKey` es el `tryGradeKeyFor` de siempre. `null` ⇔ graded sin slab.
    const queueKey = saleQueueKeyOf(item, this.pricing);
    if (queueKey == null) {
      return {
        ok: false,
        message:
          'Graded item has no slab identity (grading company / grade value); not published — capture it first (PATCH /admin/inventory/items/:id)',
        // v1.51 (fase 8, §4.39m.1) + v1.53 (§4.40.4c): este cuerpo es PURO, así que «no se escala»
        // se dice con la clave en `null` en vez de con un `return` que se salta el efecto.
        pendingKey: null,
        pendingReason: null,
      };
    }
    // ⭐ §PISO-COSTO F0 (MP-2/MP-3): el monto y el veredicto salen del CUERPO ÚNICO (`ctx.live`, `SaleDecisionService.decide`): la
    // misma decisión que catálogo y carrito — `no_market` (sin dato ⇒ el piso NO gana) o `premium_at_floor` (guardarraíl). Ya no
    // hay aquí `decideSalePrice`/`getReferencesBatch` propios. Ausente del mapa ⇒ no se publica (falla cerrado), sin escalar a ciegas.
    const live = ctx.live?.get(item.id);
    if (live == null || !live.ok) {
      const pendingReason: PendingReason | null =
        live != null && !live.ok && live.reason === 'premium_at_floor' ? 'premium_at_floor' : 'no_market';
      return {
        ok: false,
        message:
          pendingReason === 'premium_at_floor'
            ? 'Premium rarity resolved to the floor (bad market data); not published — escalated to the pending queue'
            : 'No resolvable sale price (no market reference); not published',
        // R3: la identidad REAL de la pieza (`cardProductId`) entra a la llave de la cola.
        pendingKey: queueKey,
        pendingReason,
      };
    }
    return {
      ok: true,
      salePriceCents: live.listCents,
      priceSource: 'derived',
      priceBasis: live.basis,
      fixedDisplayCents: null,
      // R3: el CIERRE simétrico usa la MISMA llave que la escalada — con los seis componentes, o
      // resolver una variante apagaría el aviso de otra.
      pendingKey: queueKey,
    };
  }

  /**
   * ⚠️ v1.51 (fase 8, D10, criterio 125 · ARCHITECTURE §4.39m.1/m.2) — **QUÉ LE FALTA A ESTA PIEZA
   * PARA ESTAR A LA VENTA.** Cuerpo ÚNICO de la pregunta, leído por la cola
   * (`GET /admin/inventory/pending-publish`) y por los disparadores de auto-publicación.
   *
   * > *«Comprar bien y dejar la carta en una caja sin precio es comprar mal.»*
   *
   * **NO ESCRIBE NADA** (usa `derivePublishSalePrice`, no `resolvePublishSalePrice`): la cola es un
   * `GET` y un `GET` que abre y cierra entradas de la cola de precio pendiente **por el hecho de que
   * alguien mire la pantalla** sería un efecto invisible sobre dinero.
   *
   * El `pendingPriceEntryId` sale de la cola de M2 **si ya existe** una entrada `open` para esa
   * variante — se pasa ya resuelto (`openPendingByKey`), en lote, porque una consulta por fila sería
   * N+1 sobre una cola que puede tener cientos.
   */
  private pendingPublishStateOf(item: PublishableItem, ctx: PublishPricingCtx): PendingPublishState {
    const missing: PendingPublishMissing[] = [];
    // ⭐⭐ Errata SU-1 (API_CONTRACT §M1-SU, SU.1/SU.2; ARCHITECTURE §4.65; HECHOS «La ubicación (cajón) NO es
    // requisito para publicar, por ahora», 2026-10-07): `locationId` NO entra en la decisión ⇒ el servidor no emite
    // `'location'` (`missing ⊆ ['price']`). Revertir = devolver aquí
    // `if (item.locationId == null) missing.push('location');` (primero) y el corte de `reevaluateOne`.
    const derived = this.derivePublishSalePrice(item, null, ctx);
    // Un error de FÓRMULA (diales inválidos) en UNA pieza la deja «sin precio»; ⛔ no tumba toda la cola (menor del gate F0/F0b).
    let displayCents: number | null = null;
    if (derived.ok) {
      try {
        displayCents = saleDisplayCentsOf({ listPriceCents: derived.salePriceCents, fixedDisplayCents: derived.fixedDisplayCents }, ctx.ivaDials);
      } catch (e) {
        if (!(e instanceof FeeFormulaError)) throw e;
      }
    }
    if (derived.ok && displayCents != null) {
      return {
        missing,
        resolvedSalePriceCents: derived.salePriceCents,
        // 💰 v1.83.1 (§M11-SP.12.4): `P` por EL camino único (con precio del dueño, el suyo tal cual).
        resolvedDisplayPriceCents: displayCents,
        ...(derived.sealedOrigin ? { sealedPriceOrigin: derived.sealedOrigin } : {}),
        priceBasis: derived.priceBasis,
        pendingReason: null,
      };
    }
    missing.push('price');
    return {
      resolvedDisplayPriceCents: null,
      ...(item.productType === 'sealed' ? { sealedPriceOrigin: 'pending' as const } : {}),
      missing,
      // La llave viaja para que el deep-link se empareje con la entrada REAL de la cola de M2, sin
      // recalcular la derivación ni inventar una llave en el sitio.
      // v1.53 (§4.40.4c): sin variante no hay entrada en la cola a la que enlazar ⇒ la clave se OMITE
      // (`?? null` abajo, §11) en vez de fabricarse. La fila sigue saliendo en `pending-publish` con
      // `missing: ['price']`: la pieza se ve, lo que no se inventa es el deep-link.
      pendingQueueKey:
        derived.pendingKey == null ? undefined : pendingQueueKey(derived.pendingKey),
      resolvedSalePriceCents: null,
      // `pending` NO es «no sé»: es el veredicto explícito de que la variante no tiene precio
      // publicable. El storefront ya lo trata así (§N.5) y la cola dice lo mismo, no otra cosa.
      priceBasis: 'pending',
      // ⭐ v1.80.8.7 (S-1): el MISMO motivo con que `resolvePublishSalePrice` escalaría esta pieza
      // (`derived.pendingReason ?? 'no_market'`, también para el sellado) — una sola respuesta para la cola y
      // para M2. Sin variante (gradeada sin slab, `pendingKey == null`) no se escala ⇒ `null`.
      pendingReason: derived.pendingKey == null ? null : ((derived.ok ? undefined : derived.pendingReason) ?? 'no_market'),
    };
  }

  /**
   * ⚠️ v1.51 (fase 8, D10, criterio 125) — **`GET /admin/inventory/pending-publish`: LA COLA DE
   * «LISTAS PARA PUBLICAR».**
   *
   * El defecto que cierra, y es el que preguntó el humano (*«cómo la subimos a inventario, porque ahí
   * ya tenemos para publicar»*): una pieza recién convertida nace `in_stock` **sin ubicación y sin
   * precio**, y hasta ahora **nada la empujaba a la venta ni la señalaba**. Peor: **sin dato de
   * mercado quedaba invisible por partida doble** —ni a la venta, ni en la cola de precio pendiente,
   * porque esa escalada solo ocurría **cuando alguien intentaba publicarla**—. *Una carta comprada y
   * pagada podía quedarse quieta para siempre sin que nada lo señalara.*
   *
   * Predicado (§4.39m.1): `ownerType='platform' ∧ status='in_stock' ∧ (locationId IS NULL ∨ precio NO
   * resoluble)`. ⭐ **Errata SU-1 (§M1-SU):** desde 2026-10-07 es `platform ∧ in_stock ∧ precio NO resoluble` —
   * la ubicación no entra (ver `pendingPublishStateOf`).
   *
   * ### ⚠️ Por qué esto barre y no pagina en SQL, dicho sin adornos
   * *«Precio no resoluble»* **no es expresable en SQL**: depende de la curva vigente, de las
   * referencias de mercado y de los overrides de variante. Las opciones eran barrer o **reimplementar
   * la precedencia de precios en una consulta** — que es la copia que este proyecto lleva quince
   * revisiones borrando, y encima sobre dinero. Se barre el superconjunto **que SÍ es SQL**
   * (`platform ∧ in_stock`, el mismo que ya barre `publish-all`) **por chunks**, con referencias y
   * overrides en lote por chunk, y se filtra en memoria. **Solo se retienen las filas pendientes**,
   * que en un sistema sano son pocas: lo que crece es el escaneo, no la memoria.
   * ⚠️ **Y `total` es el conteo REAL de la cola, no el del superconjunto**: una cola que dijera «200»
   * cuando hay 900 sería peor que no tener cola. Señalado al arquitecto como punto de escala.
   *
   * `missing` dice **QUÉ le falta**; con `'price'` viaja el `pendingPriceEntryId` para el deep-link a
   * la cola de M2. La conversión no exige ubicación a propósito (m.3) — *bloquearla atoraría el pago al
   * vendedor*; y desde SU-1 (§M1-SU) **tampoco la exige publicar**: una pieza sin cajón con precio se publica.
   */
  async pendingPublish(q: {
    missing?: PendingPublishMissing;
    acquisitionType?: AcquisitionType;
    productType?: ProductType;
    setId?: string;
    page: number;
    pageSize: number;
  }) {
    const where: Prisma.InventoryItemWhereInput = {
      ownerType: 'platform',
      status: 'in_stock',
      ...(q.acquisitionType ? { acquisitionType: q.acquisitionType } : {}),
      // M11 (§M1) — eje ADITIVO `productType`: empuja el filtro a la BD (predicado SQL sobre la
      // columna, como `acquisitionType`). Ausente ⇒ cola entera; `sealed` ⇒ solo sellado. Sin esto
      // la cola de M11 (que pide `productType=sealed`) devolvía TODO y una carta suelta se colaba.
      ...(q.productType ? { productType: q.productType } : {}),
      ...(q.setId ? { card: { setId: q.setId } } : {}),
    };
    // ⭐ Errata SU-1 (§M1-SU, SU.2): `?missing=location` sigue siendo VÁLIDO (clase L, sin `400`) pero el servidor ya
    // no emite ese valor ⇒ ninguna fila puede casar: `200 { data: [], total: 0 }` sin barrer el inventario.
    // `missing=price` no puede empujarse a SQL — ver el bloque de arriba.
    if (q.missing === 'location') return { data: [], page: q.page, pageSize: q.pageSize, total: 0 };
    const selectedIds = (
      await this.prisma.inventoryItem.findMany({
        where,
        select: { id: true },
        // Orden ESTABLE y determinista: la paginación de una cola que se trabaja no puede reordenar
        // filas entre página y página. `createdAt` primero (lo más viejo pesa más) y `id` desempata.
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
    ).map((r) => r.id);

    const curve = await this.pricing.loadPricingCurve();
    // v1.80.8.5 (`M2-PF`): la política de VENTA, izada UNA vez por corrida junto a la curva.
    const premiumFloorPolicy = await this.pricing.loadSalePremiumFloorPolicy();
    const sealed = await this.pricing.loadSealedSpreads();
    const ivaDials = await this.settings.getIvaDials(); // 💰 v1.83.1: una lectura por corrida
    // Del barrido solo sobreviven **id + estado**: es lo que mantiene la memoria acotada aunque el
    // superconjunto sea grande. Las filas completas se leen después, y SOLO las de la página.
    const pending: { id: string; state: PendingPublishState }[] = [];
    for (let i = 0; i < selectedIds.length; i += PENDING_PUBLISH_CHUNK_SIZE) {
      const chunkIds = selectedIds.slice(i, i + PENDING_PUBLISH_CHUNK_SIZE);
      const items = await this.prisma.inventoryItem.findMany({
        where: { id: { in: chunkIds } },
        include: PUBLISHABLE_INCLUDE,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      const ctx = await this.loadPublishPricingCtx(items, { curve, premiumFloorPolicy, sealed, ivaDials });
      for (const item of items) {
        const state = this.pendingPublishStateOf(item, ctx);
        // `missing: []` ⇒ NO entra: no le falta nada, así que la auto-publicación la sacará (o ya la
        // sacó). Una cola que listara piezas sin pendiente enseñaría a ignorarla.
        if (state.missing.length === 0) continue;
        if (q.missing && !state.missing.includes(q.missing)) continue;
        pending.push({ id: item.id, state });
      }
    }

    const total = pending.length;
    const slice = pending.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
    const byId = new Map(slice.map((r) => [r.id, r.state]));
    const rows = await this.prisma.inventoryItem.findMany({
      where: { id: { in: slice.map((r) => r.id) } },
      // `set` SOLO aquí: `toCardDTO` lo necesita y el barrido no. Traerlo en el barrido sería pagar
      // el join por todo el inventario para pintar una página.
      include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    // El `pendingPriceEntryId` se resuelve SOLO para la página devuelta: es un deep-link de UI, y
    // consultarlo para toda la cola sería trabajo que nadie va a mirar.
    const openPendingByKey = await this.openPendingEntriesFor(rows);
    const pricedByCard = await this.pricing.getPricedRawFinishesBatch(rows.map((r) => r.cardId));
    // 💰 v1.83.1 (A-1): la MISMA agregación que la hoja, una consulta por página.
    const piecesByProduct = await sealedProductPiecesOf(
      this.prisma,
      rows.filter((r) => r.productType === 'sealed' && r.sealedProductId != null).map((r) => r.sealedProductId as string),
    );
    const data = rows.map((item) => {
      const state = byId.get(item.id) as PendingPublishState;
      const entryId = state.pendingQueueKey
        ? (openPendingByKey.get(state.pendingQueueKey) ?? null)
        : null;
      return {
        inventoryItemId: item.id,
        folio: item.folio,
        card: toCardDTO(item.card, pricedByCard.get(item.cardId)),
        productType: item.productType,
        finish: item.finish,
        cardProductId: item.cardProductId,
        // v1.69.1 (P-79c, §M1) — NOMBRE del sellado (snapshot por-pieza M-37, columna
        // `InventoryItem.sealedProductName`; ya viene en `rows`, sin join nuevo). Passthrough directo
        // como en `toHoldingDTO` (:529): `null` en raw/graded y en sellado legado sin nombre. El front
        // discrimina por `productType` y, sin nombre resoluble, pinta «sellado sin identificar» — ⛔
        // NUNCA `card.name` (el ancla es el defecto reportado). Display-only, money-safe.
        sealedProductName: item.sealedProductName,
        // M11 (§2.C, hallazgo C) — subtipo del sellado (Bundle/Box/ETB…) para la cola de M11. ADITIVO,
        // display-only (alcance D10 «solo visibilidad», no toca dinero). Passthrough directo de
        // `InventoryItem.sealedSubtype`, presente SOLO para `productType='sealed'` (ausente en raw/graded:
        // una carta suelta no tiene subtipo de sellado) — mismo patrón condicional que el resto del DTO.
        ...(item.productType === 'sealed' && item.sealedSubtype
          ? { sealedSubtype: item.sealedSubtype }
          : {}),
        // 💰 v1.83.1 (§M11-SP.12.7, A-1): identidad del producto (toda fila sellada) y su conteo (si está ligada).
        ...(item.productType === 'sealed'
          ? {
              sealedProductId: item.sealedProductId,
              ...(item.sealedProductId != null
                ? { sealedProductPieces: piecesByProduct.get(item.sealedProductId) }
                : {}),
              // 💰 v1.83 (§M11-SP.1/12.4): de qué peldaño sale el precio y el `P` del dueño del producto (`null` = no hay).
              sealedPriceOrigin: state.sealedPriceOrigin ?? 'pending',
              sealedProductDisplayPriceCents: sealedProductDisplayPriceOf(item),
            }
          : {}),
        locationId: item.locationId,
        listPriceCents: item.listPriceCents,
        resolvedSalePriceCents: state.resolvedSalePriceCents,
        // 💰 v1.83.1 (§M11-SP.12.4): `P` de la pieza, mismas condiciones de presencia que `resolvedSalePriceCents`.
        resolvedDisplayPriceCents: state.resolvedDisplayPriceCents,
        priceBasis: state.priceBasis,
        // ⭐ v1.80.8.7 (S-1): siempre presente (`null` incluido).
        pendingReason: state.pendingReason,
        pendingPriceEntryId: entryId,
        missing: state.missing,
        acquisitionType: item.acquisitionType,
        sourceSellRequestItemId: item.sourceSellRequestItemId,
        createdAt: item.createdAt,
      };
    });
    return { data, page: q.page, pageSize: q.pageSize, total };
  }

  /**
   * 💰 v1.80.8.9 (`M2-VQ9` punto 1) — el barrido VQ al final de `publish-all`. ⛔ No copia el cuerpo: llama a
   * `PriceSyncJobService.sweepUnreasonedSaleQueue('publish-all')`, el mismo que corre al final de un `price-sync`
   * completo. Falla-seguro: un error ⇒ `logger.error` y la respuesta del lote no cambia.
   */
  private async sweepSaleQueueAfterPublishAll(): Promise<void> {
    try {
      if (!this.priceSync) throw new Error('PriceSyncJobService no inyectado');
      await this.priceSync.sweepUnreasonedSaleQueue('publish-all');
    } catch (e) {
      this.logger.error(
        `publish-all · barrido VQ falló (las piezas YA se publicaron; la cola queda como estaba): ${(e as Error).message}`,
      );
    }
  }

  /**
   * Entradas `open` de la cola de precio pendiente para las variantes de estas piezas, EN LOTE
   * (`Map<pendingQueueKey, entryId>`). Es una LECTURA: no escala nada — quien escala es el intento
   * de publicación, y ésa es justamente la diferencia que la fase 8 vino a marcar.
   */
  private async openPendingEntriesFor(items: PublishableItem[]): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    if (items.length === 0) return map;
    const rows = await this.prisma.pendingPriceEntry.findMany({
      // 💰 v1.80.8.9 (`M2-VQ9` punto 3): el deep-link de M1 es de VENTA ⇒ solo `context='inventory'`. Sin esto, con
      // una fila de COMPRA y una de VENTA en la misma clave ganaba la más antigua aunque fuera la de COMPRA (VQ-14).
      where: {
        status: 'open',
        context: 'inventory',
        cardId: { in: [...new Set(items.map((i) => i.cardId))] },
      },
      select: {
        id: true,
        cardId: true,
        productType: true,
        gradeKey: true,
        finish: true,
        // ⚠️ v1.51.20 · R3 — SIN esta columna la llave de la cola tenía CINCO componentes y la de
        // `escalatePending` SEIS: una promo y su set base colapsaban, y el deep-link podía apuntar a
        // la entrada del otro producto.
        cardProductId: true,
        sealedProductId: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    for (const r of rows) {
      const k = pendingQueueKey({
        cardId: r.cardId,
        productType: r.productType,
        gradeKey: r.gradeKey,
        finish: r.finish,
        cardProductId: r.cardProductId,
        sealedProductId: r.sealedProductId,
      });
      // La MÁS ANTIGUA gana (orden asc): el deep-link lleva a la entrada que lleva más esperando.
      if (!map.has(k)) map.set(k, r.id);
    }
    return map;
  }

  /**
   * Transición ATÓMICA a `listed` ([BE-45], compartida): el paso es CONDICIONAL al allowlist en el
   * MISMO UPDATE (updateMany + count). Cierra el TOCTOU: si entre lectura y escritura la pieza salió
   * de {in_stock, listed} (p. ej. un checkout la reservó), count=0 → ITEM_NOT_PUBLISHABLE y NO se
   * re-abre a un segundo comprador (anti double-sell). Persiste el override manual POR LÍNEA si vino.
   *
   * `fields` (solo el `PATCH` publicante): los demás campos del body viajan en ESTE MISMO `UPDATE`
   * condicionado — todo o nada (INV-SP-8, `#M1-patch-price-guard`). Si el CAS pierde, no se escribe
   * ninguno (M-1 del gate de QA sobre `b8a3e4ce`: antes iban en un `update` por `id` previo y el
   * precio quedaba escrito sobre la pieza que un checkout acababa de reservar).
   */
  private async claimListed(
    item: PublishableItem,
    lineListPriceCents?: number,
    fields: Prisma.InventoryItemUpdateManyMutationInput = {},
    audited?: {
      /** La `$transaction` del `PATCH`: el CAS y su bitácora se confirman juntos o no se confirman. */
      tx: Prisma.TransactionClient;
      actor: ItemAuditActor;
      /** Lo LEÍDO por el `PATCH` (el «antes» exacto: su precio entra al CAS). */
      read: ItemAuditState;
      /** El precio que este `UPDATE` deja escrito. */
      writtenListPriceCents: number | null;
      /** PT-IDS-2: el idioma que este `UPDATE` deja escrito (la versión de `read` + este idioma = el «después»). */
      writtenLanguage: CardLanguage;
      /** Claves del cuerpo saneado. */
      fields: string[];
    },
    /** ⭐ M8 (B-1): la lectura previa del freno (`prepareCostFloorEval`) que el llamador hizo ANTES de abrir la tx de `audited`. */
    preparedCostFloor?: CostFloorPrepared | null,
    /** §ALTA-LOTE AL-23: el alta por lote y su reintento solo publican una pieza `in_stock` que NUNCA estuvo a la venta. */
    neverListedOnly = false,
  ): Promise<void> {
    // ⭐ v1.80.8.7 (`M1-SFP` punto 1) — SOLO el `PATCH` publicante pasa `audited`: el CAS va dentro de su tx y
    // condiciona ADEMÁS al `listPriceCents` leído (dos re-precios simultáneos ⇒ uno pierde con `409`, en vez
    // de dos filas con el mismo «antes»). Los caminos de lote (`bulk-publish`, `publish-all`, reevaluación)
    // no cambian: ni tx propia, ni precio en el CAS, ni esta bitácora (no son la captura del criterio 255).
    // ⭐ §PISO-COSTO M8 (A1, contrato §2): el SKU se evalúa EN LÍNEA dentro de la MISMA transacción que deja la pieza `listed`, bajo el candado
    // `xact` del SKU (se suelta al commit). `on` falla cerrado (error ⇒ rollback, 503 reintentable, la pieza NO queda `listed`); `off`/`shadow` solo loguean.
    const casUpdate = async (db: Prisma.TransactionClient | PrismaService) => {
      return db.inventoryItem.updateMany({
        where: {
          id: item.id,
          ownerType: 'platform',
          // 💰 v1.80.8.8 (`M1-SFP` punto 1, SFP-10): el `PATCH` auditado condiciona el `status` LEÍDO exacto, no el
          // conjunto. Con el conjunto, un lote que publica `in_stock → listed` sin tocar el precio entre la lectura y
          // este CAS dejaba una fila `before.status:'in_stock'` falsa (lo sustituido era `listed`) ⇒ ahora `count 0` y
          // la relectura de abajo da `409 CONFLICT`. Los lotes (sin `audited`) siguen con el conjunto.
          ...(audited
            ? { status: audited.read.status, listPriceCents: audited.read.listPriceCents }
            : neverListedOnly
              ? { status: 'in_stock' as const, firstListedAt: null }
              : { status: { in: [...PUBLISHABLE_ORIGIN_STATUSES] } }),
        },
        data: {
          ...fields,
          status: 'listed',
          ...(lineListPriceCents != null ? { listPriceCents: lineListPriceCents } : {}),
          // v1.113⟨portada⟩ (M-93, API_CONTRACT §DYN.1, criterio 923): «publicada por primera vez». `claimListed` es su ÚNICO
          // escritor y SOLO la fija si la pieza LEÍDA no la tenía: volver a publicar una retirada NO la mueve (no vuelve a ser
          // «recién llegada»). Va en ESTE MISMO `UPDATE` condicionado (una sola escritura, todo o nada con el CAS).
          ...(item.firstListedAt === null ? { firstListedAt: new Date() } : {}),
        },
      });
    };
    // ⭐ B-1 / M8-1: dentro de la tx NO se lee nada por `this.prisma` (una 2.ª conexión con la 1.ª retenida agota el pool): el mercado se lee ANTES
    // (`prepareCostFloorEval`) y la evaluación usa solo la `tx`. Un timeout de pool/tx (`P2024`/`P2028`) no escribió nada ⇒ `503 BUSY_TRY_AGAIN`.
    const claimed = audited
      ? await (async () => {
          await this.listingPrices?.evaluateCostFloorFor([item], audited.tx, preparedCostFloor ?? null);
          return casUpdate(audited.tx);
        })()
      : await (async () => {
          const prepared = (await this.listingPrices?.prepareCostFloorEval([item])) ?? null;
          try {
            return await this.prisma.$transaction(async (tx) => {
              await this.listingPrices?.evaluateCostFloorFor([item], tx, prepared);
              return casUpdate(tx);
            }, VAULT_VERB_TX_OPTIONS);
          } catch (e) {
            throw busyIfTimeout(e);
          }
        })();
    // 💰 §DYN.5.3 `publish`: tras el commit de la publicación. Sin `audited` el `UPDATE` ya se confirmó (no hay tx abierta);
    // con `audited` lo encola su llamante (`updateItem`) DESPUÉS de su transacción.
    if (claimed.count === 1 && !audited) void this.listingPrices?.enqueue('publish', [item.id]);
    if (claimed.count !== 1) {
      if (audited) {
        // Relee en la MISMA tx: si sigue siendo de plataforma y publicable, lo que cambió es el precio o el
        // `status` dentro del conjunto (un lote la publicó, v1.80.8.8) ⇒ `409 CONFLICT` («la pieza cambió
        // mientras la editabas»). Si no, manda el status RELEÍDO (el
        // verdadero), no el leído antes del CAS.
        const now = await audited.tx.inventoryItem.findUnique({
          where: { id: item.id },
          select: { status: true, ownerType: true },
        });
        if (now && now.ownerType === 'platform' && PUBLISHABLE_ORIGIN_STATUSES.includes(now.status)) {
          throw BusinessException.conflict('CONFLICT', 'Item changed while operating on it; reload and retry');
        }
        throw BusinessException.validation(
          'ITEM_NOT_PUBLISHABLE',
          'item can no longer be published (concurrent status transition)',
          { status: now?.status ?? item.status },
        );
      }
      throw BusinessException.validation(
        'ITEM_NOT_PUBLISHABLE',
        'item can no longer be published (concurrent status transition)',
        { status: item.status },
      );
    }
    if (audited) {
      await writeItemUpdatedAudit(
        audited.tx,
        audited.actor,
        item.id,
        audited.read,
        {
          status: 'listed',
          listPriceCents: audited.writtenListPriceCents,
          ...(audited.read.version
            ? { version: { language: audited.writtenLanguage, cardProductId: audited.read.version.cardProductId } }
            : {}),
        },
        audited.fields,
      );
    }
  }

  /**
   * v1.28 (P-19, §4.26c) — POST /admin/inventory/publish-all: publicar TODO el inventario (o un
   * filtro) de golpe. Selección SERVER-SIDE (`ownerType=platform` + `status ∈ {in_stock, listed}` ±
   * `setId`/`productType`), SIN cap de selección (proceso por chunks); pipeline por-pieza IDÉNTICO a
   * `bulk-publish` (helpers compartidos): precio server-side SEC-A1 con la precedencia v1.28,
   * PRICE_PENDING escala (④) y NO publica. **Tolerante por-ítem: el lote JAMÁS revienta completo.**
   * Idempotencia por `batchKey` (`InventoryBatch kind='publish_all'`; replay ⇒ resultado guardado +
   * `idempotentReplay:true`). La auditoría (`inventory.publish_all`) la escribe el controller.
   *
   * v2.1.1 (§4.36.5b-bis) — este endpoint ES el paso 2 del CUT-OVER de la curva (§4.36.9c): como el
   * precio de venta se resuelve EN LECTURA y no está persistido, «repriciar el catálogo» = RE-RESOLVER,
   * y esto es lo que lo hace. Por eso la selección incluye lo ya `listed` y su rama RE-RESUELVE:
   * - vuelve a resolver ⇒ sigue `listed`, cuenta en `alreadyListed` (que ahora significa
   *   «re-verificada y sana», no «no la toqué»);
   * - no resuelve ⇒ escala a la cola con su `reason`, cuenta en `pendingPrice` Y en el subcontador
   *   `listedNowPending`, y **NO cambia de status**.
   */
  async publishAll(req: PublishAllRequestDto, actorUserId: string): Promise<PublishAllResponse> {
    const res = await this.publishAllInner(req, actorUserId);
    // 💰 §DYN.5.3 `publish_all`: al TERMINAR «Publicar todo», el precio del día de TODO (fuera de la petición).
    if (!res.idempotentReplay) void this.listingPrices?.enqueue('publish_all');
    return res;
  }

  private async publishAllInner(req: PublishAllRequestDto, actorUserId: string): Promise<PublishAllResponse> {
    // Replay idempotente por batchKey. Un batchKey ya usado por OTRO tipo de lote no se "replay-ea"
    // con un shape ajeno: 409 (la key identifica UN lote concreto).
    if (req.batchKey) {
      const existing = await this.prisma.inventoryBatch.findUnique({ where: { id: req.batchKey } });
      if (existing) {
        if (existing.kind !== 'publish_all') {
          throw BusinessException.conflict(
            'CONFLICT',
            'batchKey already used by a different batch kind',
            { kind: existing.kind },
          );
        }
        const stored = existing.resultJson as unknown as PublishAllResponse;
        return { ...stored, idempotentReplay: true };
      }
    }
    // Filtros inválidos → 400 VALIDATION_ERROR (contrato §M1). `productType` ya lo valida el DTO.
    if (req.setId) {
      const set = await this.prisma.cardSet.findUnique({
        where: { id: req.setId },
        select: { id: true },
      });
      if (!set) {
        throw BusinessException.badRequest('VALIDATION_ERROR', 'setId does not match any CardSet', {
          setId: req.setId,
        });
      }
    }

    // Selección server-side: SNAPSHOT de ids (solo ids — sin cap).
    //
    // ⚠️ NO SUSTITUIR POR UN RE-QUERY DEL PREDICADO (§4.36.5b-bis, nota de implementación). Iterar
    // por snapshot es lo que GARANTIZA TERMINACIÓN, y con `listed` dentro de la allowlist pasa de
    // conveniente a IMPRESCINDIBLE: una pieza que escala SIGUE `listed` (decisión 3: escalar no le
    // cambia el status), así que seguiría casando el predicado y un re-query en bucle no terminaría
    // nunca. Lo mismo valía antes para la `in_stock` que queda PRICE_PENDING.
    //
    // v2.1.1 (§4.36.5b-bis): la selección se ensancha a `{in_stock, listed}` — la MISMA allowlist
    // `PUBLISHABLE_ORIGIN_STATUSES` que `bulkPublish` usa desde v1.16.1. No ensucia la semántica del
    // endpoint, la CORRIGE: el contrato ya declaraba su pipeline «IDÉNTICO a bulk-publish» y no lo
    // era. Sin esto, una pieza publicada cuyo mercado se degrada después dejaba de venderse en
    // SILENCIO y no entraba a la cola — lo contrario de §N.5 — y el paso 2 del cut-over (§4.36.9c)
    // daba un falso negativo justo sobre las piezas del reporte del dueño, que están `listed`.
    const selectedIds = (
      await this.prisma.inventoryItem.findMany({
        where: {
          ownerType: 'platform',
          status: { in: [...PUBLISHABLE_ORIGIN_STATUSES] },
          ...(req.productType ? { productType: req.productType } : {}),
          ...(req.setId ? { card: { setId: req.setId } } : {}),
        },
        select: { id: true },
        orderBy: { id: 'asc' },
      })
    ).map((r) => r.id);

    // Curva/spreads izados UNA vez por corrida; referencias/overrides en lote POR CHUNK
    // (memoria acotada; sigue sin N+1 por pieza).
    const curve = await this.pricing.loadPricingCurve();
    // v1.80.8.5 (`M2-PF`): la política de VENTA, izada UNA vez por corrida junto a la curva.
    const premiumFloorPolicy = await this.pricing.loadSalePremiumFloorPolicy();
    const sealed = await this.pricing.loadSealedSpreads();
    const ivaDials = await this.settings.getIvaDials(); // 💰 v1.83.1: una lectura por corrida

    const summary = {
      selected: selectedIds.length,
      published: 0,
      alreadyListed: 0,
      pendingPrice: 0,
      failed: 0,
      listedNowPending: 0,
    };
    const failures: PublishAllFailure[] = [];
    const pushFailure = (f: PublishAllFailure) => {
      // Detalle CAPADO a 200 (contrato §M1): el remanente se opera por la cola M2 `?context=inventory`.
      if (failures.length < PUBLISH_ALL_FAILURES_CAP) failures.push(f);
    };

    for (let i = 0; i < selectedIds.length; i += PUBLISH_ALL_CHUNK_SIZE) {
      const chunkIds = selectedIds.slice(i, i + PUBLISH_ALL_CHUNK_SIZE);
      const items = await this.prisma.inventoryItem.findMany({
        where: { id: { in: chunkIds } },
        include: PUBLISHABLE_INCLUDE,
      });
      const ctx = await this.loadPublishPricingCtx(items, { curve, premiumFloorPolicy, sealed, ivaDials });
      for (const item of items) {
        try {
          // v2.1.1 (§4.36.5b-bis) — la rama `listed` YA NO ES CORTO-CIRCUITO: se RE-RESUELVE.
          // Corto-circuitarla dejaba el punto ciego intacto y encima lo DISFRAZABA — cada pieza
          // degradada se contaba como `alreadyListed`, que se lee como «ésta ya estaba bien».
          // Seleccionar `listed` sin esto sería peor que no seleccionarla.
          const wasListed = item.status === 'listed';
          this.assertPublishableGuards(item);
          const resolved = await this.resolvePublishSalePrice(item, null, ctx);
          if (!resolved.ok) {
            // Ya escaló a la cola con su `reason` dentro de `resolvePublishSalePrice`. Si estaba
            // publicada, NO se le cambia el status: sigue `listed` (§4.36.5b-bis decisión 3). No hay
            // exposición que cerrar —la resolución EN LECTURA ya la sacó de Compra y de `stockCount`
            // (§4.9a)— y un flip `listed → in_stock` competiría con un checkout en vuelo que la
            // tenga reservada. La SEÑAL es la entrada en la cola, no el status.
            summary.pendingPrice++;
            if (wasListed) summary.listedNowPending++;
            pushFailure({
              inventoryItemId: item.id,
              folio: item.folio,
              error: { code: 'PRICE_PENDING', message: resolved.message },
              ...(resolved.pendingPriceEntryId
                ? { pendingPriceEntryId: resolved.pendingPriceEntryId }
                : {}),
            });
            continue;
          }
          if (wasListed) {
            // Re-verificada y SANA: no-op observable. No se re-cobra y no cambia el precio (que no
            // está persistido, §4.26b), así que ni siquiera se toca la fila.
            summary.alreadyListed++;
            continue;
          }
          await this.claimListed(item);
          summary.published++;
        } catch (e) {
          // Tolerante por-ítem: NINGÚN fallo individual tumba el lote.
          const err = busyIfTimeout(e) as BusinessException;
          summary.failed++;
          pushFailure({
            inventoryItemId: item.id,
            folio: item.folio,
            error: { code: err.code ?? 'VALIDATION_ERROR', message: err.message ?? 'error' },
          });
        }
      }
    }

    // 💰 v1.80.8.9 (`M2-VQ9` punto 1): barrido VQ entero (rama `null` + rama `premium_at_floor`) DESPUÉS del bucle
    // —las filas que el bucle reclasificó ya llevan motivo y el barrido no las ve— y ANTES de armar la respuesta.
    // En toda ejecución real, con o sin filtro (el predicado del barrido es global). ⛔ El replay por `batchKey`
    // devolvió arriba lo guardado y no llega aquí. Falla-seguro: las piezas ya se publicaron; la cola es higiene.
    await this.sweepSaleQueueAfterPublishAll();

    const response: PublishAllResponse = {
      ...(req.batchKey ? { batchKey: req.batchKey } : {}),
      idempotentReplay: false,
      summary,
      failures,
    };
    if (req.batchKey) {
      try {
        await this.prisma.inventoryBatch.create({
          data: {
            id: req.batchKey,
            actorUserId,
            kind: 'publish_all',
            requested: summary.selected,
            createdItems: summary.published,
            failedLines: summary.pendingPrice + summary.failed,
            resultJson: response as unknown as Prisma.InputJsonValue,
          },
        });
      } catch (e) {
        // P2002 = otra corrida ganó la carrera por este batchKey → devuelve SU resultado (replay).
        // Piece-safe aunque ambas corrieran: la guardia atómica de `claimListed` impide doble publish.
        if ((e as { code?: string })?.code === 'P2002') {
          const claimed = await this.prisma.inventoryBatch.findUnique({
            where: { id: req.batchKey },
          });
          if (claimed && claimed.kind === 'publish_all') {
            const stored = claimed.resultJson as unknown as PublishAllResponse;
            return { ...stored, idempotentReplay: true };
          }
        }
        throw e;
      }
    }
    return response;
  }

  /**
   * v1.6-finish — resuelve/valida el acabado del alta (ARCHITECTURE §3.7):
   *  - graded/sealed → `normal` siempre (el acabado solo aplica a raw/singles).
   *  - raw → el finish del DTO (default normal), validado contra card.availableFinishes (SEC-A1);
   *    fuera de la lista → 422 FINISH_NOT_AVAILABLE.
   */
  private resolveFinish(
    dto: CreateItemDto | BatchInventoryItemInput,
    availableFinishes: Finish[],
  ): Finish {
    if (dto.productType !== 'raw') return 'normal';
    const f = dto.finish ?? 'normal';
    const available = availableFinishes ?? ['normal'];
    if (!available.includes(f)) {
      throw BusinessException.validation(
        'FINISH_NOT_AVAILABLE',
        `Finish '${f}' is not available for this card`,
        { finish: f, availableFinishes: available },
      );
    }
    return f;
  }

  /**
   * v1.1 — coherencia por tipo de producto. El sellado NO lleva condición/grade/rareza;
   * el raw solo NM; el graded exige compañía+grado. Rechaza combinaciones inválidas con
   * 422 VALIDATION_ERROR (API_CONTRACT §M1).
   */
  /**
   * v1.53 (§4.40.4, **MONEY**) — el DTO del alta, ya pasado por `validateProductShape`, estrechado al
   * input ESTRICTO de `buildGradeKey` (unión discriminada). Es el puente explícito entre «forma
   * validada» y «el compilador lo sabe»: no hay `as`, no hay `??` que rellene identidad de grado.
   *
   * El `throw` de la rama `graded` es, por la vía normal, inalcanzable (`validateProductShape` ya
   * exige empresa+grado) y es DELIBERADO: si mañana aparece un camino de alta que no valide, revienta
   * aquí —con 422 y mensaje— antes de escribir un precio contra `graded:PSA:10`.
   */
  private gradeKeyInputOfDto(dto: CreateItemDto | BatchInventoryItemInput): GradeKeyInput {
    if (dto.productType === 'sealed') return { productType: 'sealed' };
    if (dto.productType === 'graded') {
      if (!dto.gradingCompany || !dto.gradeValue) {
        throw BusinessException.validation(
          'VALIDATION_ERROR',
          'graded items require gradingCompany and gradeValue',
        );
      }
      return { productType: 'graded', gradingCompany: dto.gradingCompany, gradeValue: dto.gradeValue };
    }
    return { productType: 'raw', rawCondition: dto.rawCondition ?? null };
  }

  private validateProductShape(dto: CreateItemDto | BatchInventoryItemInput) {
    if (dto.productType === 'sealed') {
      if (dto.rawCondition || dto.gradingCompany || dto.gradeValue) {
        throw BusinessException.validation(
          'VALIDATION_ERROR',
          'sealed items carry no rawCondition/grade',
        );
      }
    } else if (dto.productType === 'raw') {
      if (dto.rawCondition && dto.rawCondition !== 'NM') {
        throw BusinessException.validation('VALIDATION_ERROR', 'raw condition must be NM');
      }
      if (dto.sealedSubtype || dto.sealedCondition || dto.gradingCompany || dto.gradeValue) {
        throw BusinessException.validation(
          'VALIDATION_ERROR',
          'raw items carry no sealedSubtype/sealedCondition/grade',
        );
      }
    } else {
      // graded
      if (!dto.gradingCompany || !dto.gradeValue) {
        throw BusinessException.validation(
          'VALIDATION_ERROR',
          'graded items require gradingCompany and gradeValue',
        );
      }
      // v1.2 (M-12): certNumber (nº de certificado PSA/CGC) requerido para publicar una gradeada.
      // §FOTO FT-22b: SOLO una línea `source:'photo'` puede crearse sin certificado (queda sin publicar: `published:false`).
      const fromPhoto = 'source' in dto && dto.source === 'photo';
      if (!fromPhoto && (!dto.certNumber || dto.certNumber.trim() === '')) {
        throw BusinessException.validation(
          'VALIDATION_ERROR',
          'graded items require certNumber to be published',
        );
      }
      if (dto.rawCondition || dto.sealedSubtype || dto.sealedCondition) {
        throw BusinessException.validation(
          'VALIDATION_ERROR',
          'graded items carry no rawCondition/sealedSubtype/sealedCondition',
        );
      }
    }
  }

  async listItems(q: {
    status?: string;
    cardId?: string;
    ownerType?: string;
    locationId?: string;
    zone?: string;
    q?: string;
    // v1.28 (P-17, §4.26d): filtros ADITIVOS del drill-down por casilla (validados contra sus
    // enums por el controller → 400 VALIDATION_ERROR; omitidos = comportamiento actual). Con
    // `cardId+finish` sirven las copias físicas de una variante del Master Set; con
    // `cardId+productType=sealed|graded`, los drill-downs de las pestañas Sellado (P-25) y
    // Gradeadas (P-20). Solo REDUCEN el conjunto ya autorizado por rol.
    finish?: Finish;
    productType?: ProductType;
    // v1.116⟨ids⟩ (§IDS.4): versión — idioma (clase E) y «de liga» (`true`/`false`).
    language?: CardLanguage;
    stamped?: boolean;
    /** §BALL: `none` = sin patrón; un código = solo las piezas de ese patrón. */
    pattern?: string;
    /** §PISO-COSTO: solo `super_admin` ve `costFloor` en la fila (nunca en lo público). */
    isOwner?: boolean;
    page: number;
    pageSize: number;
  }) {
    const where: Prisma.InventoryItemWhereInput = {};
    if (q.language) where.language = q.language;
    if (q.stamped !== undefined) {
      const ids = await this.pricing.stampedProductIds();
      where.AND = [q.stamped ? { cardProductId: { in: ids } } : { OR: [{ cardProductId: null }, { cardProductId: { notIn: ids } }] }];
    }
    if (q.pattern !== undefined) {
      const pids = (await this.prisma.cardProduct.findMany({ where: { kind: 'variant', pattern: q.pattern === 'none' ? { not: null } : q.pattern }, select: { tcgplayerProductId: true } })).map((p) => p.tcgplayerProductId);
      const cond: Prisma.InventoryItemWhereInput = q.pattern === 'none' ? { OR: [{ cardProductId: null }, { cardProductId: { notIn: pids } }] } : { cardProductId: { in: pids } };
      where.AND = [...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []), cond];
    }
    // `P-84` — TRES ejes de enum vivían aquí como `as never`: el valor crudo entraba al `where`,
    // Prisma reventaba y el filtro global lo convertía en **`500 INTERNAL`**. Medido por HTTP antes
    // del arreglo: `?status=banana`, `?ownerType=banana` y `?zone=banana` ⇒ `500` los tres.
    //
    // Que sean TRES en la MISMA petición es justo por lo que `details.field` es obligatorio: un `400`
    // que no diga cuál rechazó deja al operador adivinando entre `status`, `ownerType` y `zone`.
    //
    // Clase **E** los tres (derivados de `InventoryStatus`/`OwnerType`/`VaultZone`): un filtro del
    // back-office existe para rebanar la tabla entera, así que un valor nuevo del schema debe ser
    // filtrable el mismo día. Con lista a mano, el estado nuevo quedaría invisible en la consola.
    const statusFilter = parseEnumFilter('status', q.status, INVENTORY_STATUS_FILTER_VALUES);
    if (statusFilter) where.status = statusFilter;
    if (q.cardId) where.cardId = q.cardId;
    const ownerTypeFilter = parseEnumFilter('ownerType', q.ownerType, OWNER_TYPE_FILTER_VALUES);
    if (ownerTypeFilter) where.ownerType = ownerTypeFilter;
    if (q.locationId) where.locationId = q.locationId;
    const zoneFilter = parseEnumFilter('zone', q.zone, VAULT_ZONE_FILTER_VALUES);
    if (zoneFilter) where.location = { zone: zoneFilter };
    if (q.finish) where.finish = q.finish;
    if (q.productType) where.productType = q.productType;
    if (q.q) where.OR = [{ folio: { contains: q.q, mode: 'insensitive' } }];
    const [rows, total] = await Promise.all([
      this.prisma.inventoryItem.findMany({
        where,
        include: { ...PUBLISHABLE_INCLUDE, location: true },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.inventoryItem.count({ where }),
    ]);
    const salePrices = await this.sealedSalePricesOf(rows);
    // 💰 v1.83.1 (§M11-SP.12.7, A-1): conteo del producto con la MISMA agregación que la hoja — un `groupBy` por
    // página sobre los ids distintos de las filas S-2 ligadas (las que llevan `sealedProductPieces`).
    const pieces = await sealedProductPiecesOf(
      this.prisma,
      rows.filter((r) => salePrices.has(r.id) && r.sealedProductId != null).map((r) => r.sealedProductId as string),
    );
    const stamps = rows.some((r) => r.cardProductId != null)
      ? await this.pricing.findStampedProducts(rows.map((r) => r.cardProductId))
      : new Map<number, StampRef>();
    const data = (await this.attachSealedMarketRefs(rows)).map((r0) => {
      // v1.116⟨ids⟩ (§IDS.4): `version` por pieza (idioma + liga con su `label`, admin).
      const version = versionDtoOf(pieceVersionOf(r0, stamps));
      const r = { ...r0, version, pattern: version.pattern }; // §BALL: `pattern` por pieza (`null` salvo patrón)
      // ⛔ La relación `sealedProduct` (el precio del dueño, para la derivación) NO viaja como objeto: se proyecta
      // en `sealedProductDisplayPriceCents` solo en las filas S-2. Y `sealedProductId` es identidad del SELLADO:
      // presente en toda fila sellada, ausente en raw/graded (§M11-SP.12.7).
      const { sealedProduct: _sp, sealedProductId, ...row } = r;
      const base = r.productType === 'sealed' ? { ...row, sealedProductId } : row;
      const price = salePrices.get(r.id);
      if (!price) return base;
      const piecesOf = sealedProductId != null ? pieces.get(sealedProductId) : undefined;
      return { ...base, ...price, ...(piecesOf ? { sealedProductPieces: piecesOf } : {}) };
    });
    if (q.isOwner) {
      const chips = await this.costFloorChipsOf(rows);
      return { data: data.map((d) => ({ ...d, costFloor: chips.get(d.id) ?? null })), page: q.page, pageSize: q.pageSize, total };
    }
    return { data, page: q.page, pageSize: q.pageSize, total };
  }

  /**
   * §PISO-COSTO (PC-36): `costFloor: {kind, status}` por pieza del listado admin (solo `super_admin`) y SOLO con `mode = on` (`off`/`shadow` ⇒ ningún chip: 0 filas
   * ocultas, nada que explicar). Su fila de pieza con precio del dueño, o el estado de su SKU; una pieza con precio del dueño que GANA (`N(Po) ≥ C`, sin fila de
   * pieza) NO lleva chip aunque su SKU esté frenado: se vende a su precio.
   */
  private async costFloorChipsOf(
    rows: readonly { id: string; ownerType: string; productType: string; cardId: string; finish: string; language: string; cardProductId: number | null; listPriceCents?: number | null }[],
  ): Promise<Map<string, { kind: 'sku' | 'piece'; status: 'blocked' | 'released' }>> {
    const out = new Map<string, { kind: 'sku' | 'piece'; status: 'blocked' | 'released' }>();
    const modeRaw = await this.settings.getRawMany([SettingKey.COST_FLOOR_MODE]);
    if ((modeRaw.has(SettingKey.COST_FLOOR_MODE) ? modeRaw.get(SettingKey.COST_FLOOR_MODE) : SETTING_DEFAULTS[SettingKey.COST_FLOOR_MODE]) !== 'on') return out;
    const keyOf = new Map<string, string>();
    for (const r of rows) {
      const k = skuKeyOfItem(r);
      if (k != null) keyOf.set(r.id, k);
    }
    if (keyOf.size === 0) return out;
    const [pieces, skus, prices] = await Promise.all([
      this.prisma.costFloorPiece.findMany({ where: { pieceId: { in: [...keyOf.keys()] } }, select: { pieceId: true, status: true } }),
      this.prisma.costFloorSku.findMany({ where: { skuKey: { in: [...new Set(keyOf.values())] } }, select: { skuKey: true, status: true } }),
      this.prisma.listingPrice.findMany({ where: { inventoryItemId: { in: [...keyOf.keys()] } }, select: { inventoryItemId: true, priceBasis: true, fixedDisplayCents: true } }),
    ]);
    const basisOf = new Map(prices.map((x) => [x.inventoryItemId, x]));
    const ownerPriced = new Set(
      rows
        .filter((r) => {
          const b = basisOf.get(r.id);
          return (r.listPriceCents != null && r.listPriceCents > 0) || (b != null && (b.priceBasis === 'bounty' || (b.priceBasis === 'override' && b.fixedDisplayCents == null)));
        })
        .map((r) => r.id),
    );
    const skuStatus = new Map(skus.map((x) => [x.skuKey, x.status]));
    const pieceStatus = new Map(pieces.map((x) => [x.pieceId, x.status]));
    for (const [id, k] of keyOf) {
      const ps = pieceStatus.get(id);
      if (ps) out.set(id, { kind: 'piece', status: ps === 'held' ? 'blocked' : 'released' });
      else if (skuStatus.has(k) && !ownerPriced.has(id)) out.set(id, { kind: 'sku', status: skuStatus.get(k)! });
    }
    return out;
  }

  /**
   * ⭐ v1.80.8.7 (S-2, API_CONTRACT §M1 `M1-SFP` punto 3) — **el precio de venta que el sellado de plataforma
   * tiene HOY**, para el listado de M1 (el editor de `DESIGN_SYSTEM §39.2 (a)`).
   *
   * - Solo `productType='sealed' ∧ ownerType='platform' ∧ status ∈ {in_stock, listed}`; en toda otra fila las
   *   claves **no viajan** (⛔ raw/graded: P-PRE-1 «sin hacerlo más visible»; ⛔ `reserved`/vendida: su precio es
   *   el de la línea del pedido).
   * - Cálculo: `derivePublishSalePrice(item, null, ctx)` — el cuerpo de la cola `pending-publish`, ⛔ ninguna
   *   otra fórmula — con `loadPublishPricingCtx` **una vez por página** (ninguna consulta si no hay elegibles).
   *   `ok:true` ⇒ `{ salePriceCents, priceBasis }` (con `listPriceCents` presente: ese monto y `'override'`);
   *   `ok:false` ⇒ `{ null, 'pending' }`.
   * - ⛔ No escribe: la derivación es pura (sin escalada ni cierre de la cola de M2).
   */
  private async sealedSalePricesOf(rows: PublishableItem[]): Promise<Map<string, SealedRowSalePrice>> {
    const out = new Map<string, SealedRowSalePrice>();
    const eligible = rows.filter(
      (r) =>
        r.productType === 'sealed' &&
        r.ownerType === 'platform' &&
        (r.status === 'in_stock' || r.status === 'listed'),
    );
    if (eligible.length === 0) return out;
    const ctx = await this.loadPublishPricingCtx(eligible);
    for (const item of eligible) {
      // 💰 v1.83.1: el MISMO cuerpo que la cola (`pendingPublishStateOf` ⇒ `derivePublishSalePrice`): `L`, `P`, origen.
      const st = this.pendingPublishStateOf(item, ctx);
      out.set(item.id, {
        resolvedSalePriceCents: st.resolvedSalePriceCents,
        resolvedDisplayPriceCents: st.resolvedDisplayPriceCents,
        priceBasis: st.priceBasis ?? 'pending',
        sealedPriceOrigin: st.sealedPriceOrigin ?? 'pending',
        sealedProductDisplayPriceCents: sealedProductDisplayPriceOf(item),
      });
    }
    return out;
  }

  /**
   * v1.19-sealed-tcgcsv (API_CONTRACT §M1, READ-ONLY) — adjunta `sealedMarketRef: PriceInfo`
   * a los items SELLADOS del listado: la referencia de mercado TCGCSV del producto mapeado
   * (`getReference(cardId, 'sealed', sealed:tcg:<productId>, 'normal')`, la más reciente).
   * `null` si el item no está mapeado o aún no hay ingest. Resuelta POR LOTE vía
   * `getReferencesBatch` (BE-25) — sin N+1. Es INFORMATIVA (sugerencia junto a
   * `listPriceCents`); no cambia publicación, valuación ni venta (§4.19a).
   */
  private async attachSealedMarketRefs<
    T extends { id: string; cardId: string; productType: string; tcgplayerProductId: number | null },
  >(rows: T[]): Promise<(T & { sealedMarketRef?: PriceInfo | null })[]> {
    const mapped = rows.filter(
      (r) => r.productType === 'sealed' && r.tcgplayerProductId != null,
    );
    const refs = await this.pricing.getReferencesBatch(
      mapped.map((r) => ({
        cardId: r.cardId,
        productType: 'sealed' as const,
        gradeKey: sealedMarketGradeKey(r.tcgplayerProductId as number),
        finish: 'normal' as const,
      })),
    );
    return rows.map((r) => {
      if (r.productType !== 'sealed') return r;
      const ref =
        r.tcgplayerProductId != null
          ? refs.get(
              `${r.cardId}|sealed|${sealedMarketGradeKey(r.tcgplayerProductId)}|normal`,
            )
          : undefined;
      // Contrato §M1: null si no mapeado o sin ingest (pending NO se expone como PriceInfo).
      return { ...r, sealedMarketRef: ref && ref.status === 'priced' ? ref : null };
    });
  }

  /**
   * §BUSCADOR-CARTAS (folio): `GET /admin/inventory/by-folio/:folio` — pieza por FOLIO exacto (`INV-000123`, sin distinguir
   * mayúsculas). Lectura, sin precios. Dueño = `ownerType` (+ `ownerUserId` solo súper-admin: es id, no dato personal); la
   * ubicación y la carta (con set y clave) viajan para identificarla. 400 si no tiene forma de folio; 404 si no existe.
   */
  async getItemByFolio(raw: string, role: Role) {
    const m = /^inv-(\d{1,12})$/i.exec((raw ?? '').trim());
    if (!m) throw BusinessException.badRequest('VALIDATION_ERROR', 'folio must look like INV-000123', { field: 'folio' });
    const item = await this.prisma.inventoryItem.findFirst({
      where: { folio: { equals: `INV-${m[1]}`, mode: 'insensitive' } },
      include: { card: { include: { set: true } }, location: true, sealedProduct: true },
    });
    if (!item) throw BusinessException.notFound();
    const display = pieceDisplayIdentityOf(item); // sellado ⇒ su nombre/imagen reales, nunca el del ancla (§4.34a.2)
    const stamps = item.cardProductId != null ? await this.pricing.findStampedProducts([item.cardProductId]) : new Map<number, StampRef>();
    return {
      id: item.id,
      folio: item.folio,
      status: item.status,
      productType: item.productType,
      finish: item.finish,
      language: item.language,
      rawCondition: item.rawCondition,
      gradingCompany: item.gradingCompany,
      gradeValue: item.gradeValue,
      owner: { type: item.ownerType, ...(role === Role.super_admin ? { userId: item.ownerUserId } : {}) },
      location: item.location ? { id: item.location.id, label: item.location.label, zone: item.location.zone } : null,
      version: versionDtoOf(pieceVersionOf(item, stamps)),
      card: {
        id: item.card.id,
        name: display.name,
        number: display.isSealed ? null : item.card.number,
        setName: item.card.set.name,
        setKey: item.card.set.ptcgoCode ?? null,
        imageSmallUrl: display.imageSmallUrl ?? null,
        imageUrl: display.isSealed ? (display.imageSmallUrl ?? null) : (item.card.imageLargeUrl ?? display.imageSmallUrl ?? null),
      },
    };
  }

  async getItem(id: string) {
    const item = await this.prisma.inventoryItem.findUnique({
      where: { id },
      include: {
        card: { include: { set: true } },
        location: true,
        movements: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!item) throw BusinessException.notFound();
    // v1.116⟨ids⟩ (§IDS.4): la versión de la pieza también en el detalle.
    const stampsOfItem = item.cardProductId != null ? await this.pricing.findStampedProducts([item.cardProductId]) : new Map<number, StampRef>();
    const relations = { card: item.card, location: item.location, movements: item.movements, version: versionDtoOf(pieceVersionOf(item, stampsOfItem)) };
    // v1.19-sealed-tcgcsv (§M1): el detalle de un sellado expone la referencia TCGCSV
    // (read-only). Misma regla que el listado: null sin mapeo o sin ingest.
    if (item.productType === 'sealed') {
      let ref: PriceInfo | null = null;
      if (item.tcgplayerProductId != null) {
        const found = await this.pricing.getReference(
          item.cardId,
          'sealed',
          sealedMarketGradeKey(item.tcgplayerProductId),
          'normal',
        );
        ref = found.status === 'priced' ? found : null;
      }
      return { ...toAdminInventoryItemRow(item), ...relations, sealedMarketRef: ref };
    }
    // S49-R4: la cabecera pasa por la lista blanca; las relaciones del `include` se adjuntan aparte
    // (`card`, `location`, `movements` son la vista de detalle de M1, no columnas de la fila).
    return { ...toAdminInventoryItemRow(item), ...relations };
  }

  async updateItem(id: string, dto: UpdateItemDto, actor?: { id: string; role: Role }) {
    // ⭐ B-1 (M8): publicar bajo carga con el pool agotado (`P2024`/`P2028`) ⇒ `503 BUSY_TRY_AGAIN`, nunca 500 (nada se escribió). Solo el PATCH publicante.
    const res = await this.updateItemInner(id, dto, actor).catch((e: unknown) => {
      throw dto.status === 'listed' ? busyIfTimeout(e) : e;
    });
    // 💰 §DYN.5.3 — ya confirmado: precio por pieza ⇒ `manual_price`; publicar o editar los datos de una pieza (acabado,
    // grado…, que entran al precio) ⇒ `publish`. La corrida filtra el alcance (solo plataforma vendible).
    // v1.116⟨ids⟩ (§IDS.4): cambiar el idioma de la pieza ⇒ `manual_price` de esa pieza.
    void this.listingPrices?.enqueue(dto.listPriceCents !== undefined || dto.language !== undefined ? 'manual_price' : 'publish', [id]);
    // ⭐ Precio del dueño (§PISO-COSTO): crear/editar/quitar `listPriceCents` reevalúa la pieza EN LÍNEA (antes de contestar).
    if (dto.listPriceCents !== undefined) await this.listingPrices?.costChangeNow([id]);
    return res;
  }

  private async updateItemInner(id: string, dto: UpdateItemDto, actor?: { id: string; role: Role }) {
    // ⛔ PT-IDS-8 / I-7: la liga de una pieza no se cambia por `PATCH` (D-IDS-8). Antes de leer ni escribir nada.
    if (dto.cardProductId !== undefined) {
      throw BusinessException.validation('VALIDATION_ERROR', 'cardProductId cannot be changed after capture (I-7)', {
        field: 'cardProductId',
      });
    }
    const current = await this.getItem(id);
    // 💰 v1.116⟨ids⟩ (API_CONTRACT §IDS.4): `language` solo sobre `in_stock | listed` (si no, `409 ITEM_NOT_ADJUSTABLE`) y el
    // español solo en raw (`version_raw_only`). La escritura va por el camino GUARDADO (CAS), como el precio.
    if (dto.language !== undefined) {
      if (current.status !== 'in_stock' && current.status !== 'listed') {
        throw BusinessException.conflict('ITEM_NOT_ADJUSTABLE', `language can only change on in_stock or listed items (status '${current.status}')`);
      }
      if (dto.language !== 'en' && current.productType !== 'raw') {
        throw BusinessException.validation('VALIDATION_ERROR', 'Spanish and league versions are raw-only', { rule: 'version_raw_only' });
      }
    }
    // 💰 v1.83 (§M11-SP.4): `listPriceCents` sobre sellado LIGADO ⇒ `422` (también el dueño: su precio es del
    // producto); sobre sellado sin producto, solo el dueño (`403`). Raw/graded sin cambio (P-PRE-1). Antes de
    // toda guarda y escritura del `PATCH`: ningún campo se escribe.
    assertSealedPriceWriters(
      [{ productType: current.productType, listPriceCents: dto.listPriceCents, sealedProductId: current.sealedProductId, itemId: id }],
      actor,
    );
    // v1.2 (M-12): la invariante "gradeada publicada exige certNumber" también rige en el
    // UPDATE, no solo en el alta. `createItem` valida vía validateProductShape; aquí revalidamos
    // el estado RESULTANTE del PATCH: si la carta resultante es graded y queda `listed`, el
    // certNumber resultante (nuevo si viene en el dto, si no el ya persistido) debe ser no vacío.
    // Sin esto un PATCH podría publicar/mantener publicada una gradeada sin cert → aparecería en
    // Compra sin nº de certificado verificable (API_CONTRACT §M1).
    const resultingStatus = dto.status ?? current.status;
    const resultingCertNumber =
      dto.certNumber !== undefined ? dto.certNumber : current.certNumber;
    if (
      current.productType === 'graded' &&
      resultingStatus === 'listed' &&
      (!resultingCertNumber || resultingCertNumber.trim() === '')
    ) {
      throw BusinessException.validation(
        'VALIDATION_ERROR',
        'graded items require certNumber to be published',
      );
    }
    // v1.53 (§4.40.5b · API_CONTRACT §M1) — `gradingCompany` es la reparación de la IDENTIDAD DEL
    // SLAB y sólo tiene sentido en `productType='graded'`: en `raw`/`sealed` se IGNORA (el contrato lo
    // declara así de forma explícita para el campo nuevo). Se descarta aquí, no en el DTO, porque el
    // tipo de la pieza vive en BD y no en el body — SEC-A1.
    //
    // ⚠️ **Se sanea UNA vez y ARRIBA, antes de bifurcar.** Este PATCH tiene ahora DOS caminos de
    // escritura (el plano y el de publicación, v1.51 fase 8) y además alimenta el `resulting` sobre el
    // que corren las guardas: con un solo punto de saneo, ninguno de los tres puede quedarse con el
    // campo colado. Todo lo que sigue lee `patch`, nunca `dto`.
    // `cardProductId` ya se rechazó arriba (PT-IDS-8); se separa para que el tipo de `patch` no lo lleve a ninguna escritura.
    const { gradingCompany, cardProductId: _cardProductId, ...rest } = dto;
    const patch: Omit<UpdateItemDto, 'cardProductId'> =
      current.productType === 'graded' && gradingCompany !== undefined
        ? { ...rest, gradingCompany }
        : rest;
    // ⚠️ v1.51 (fase 8, ARCHITECTURE §4.39m.4 · desviación INV-P1) — **SE CIERRA EL BYPASS DE
    // PUBLICACIÓN.** Hasta aquí este `PATCH` era un `update` plano: validaba el `certNumber` de una
    // gradeada **y nada más**. **No** corría `assertPublishableGuards`, **no** resolvía precio y
    // **no** hacía el `claimListed` atómico. Consecuencia exacta: aceptaba marcar `listed` una pieza
    // **sin precio resoluble** ⇒ el storefront **la descartaba en silencio** y **no entraba a ninguna
    // cola** — invisible para el comprador y para el operador **a la vez**. La contradicción exacta
    // de la fase 8 (*«ninguna pieza adquirida se queda invisible»*), y además un camino que se
    // saltaba la guarda **anti-double-sell** que los dos caminos de lote sí corren.
    //
    // **Norma:** cuando el PATCH **RESULTA** en `listed` y el estado previo **no** era `listed`, corre
    // el **pipeline completo**, con los MISMOS códigos que el lote (`422 ITEM_NOT_PUBLISHABLE`,
    // `422 PRICE_PENDING` con su `pendingPriceEntryId`).
    //
    // ⚠️ **`listPriceCents` NO se toca**: es el override manual por pieza de M1 y **precede a este
    // ciclo**. D10 prohíbe capturar precio de venta *dentro del ciclo de buylist* (por eso
    // `convert-to-inventory` no lo acepta); no retira una perilla de M1 que ya existía. Aquí ALIMENTA
    // la resolución, como el override por línea del `bulk-publish`.
    const publishing = resultingStatus === 'listed' && current.status !== 'listed';
    if (!publishing) {
      // 🔒 v1.80.7.2 — REGLA DE FUSIÓN SEC-SHIP-A1 (API_CONTRACT §M1 `#M1-merge-rule`), camino NO publicante:
      // la estructura de `envio-preparar` (una transacción, bitácora `inventory.item_updated` con `before/after`
      // cuando cambia `status`) re-cableada al cuerpo único de guardas del hotfix (`item-location.rules.ts`):
      // `readGuardedItem` → UNA llamada `assertOperable(item, 'status' | 'price')` (mismo allowlist de plataforma
      // `in_stock | listed`: un `422 ITEM_NOT_ADJUSTABLE`, `details` únicos) → `guardedItemUpdate`
      // (CAS sobre `{id, status, ownerType, ownerUserId}` leídos; `P2025` ⇒ `409 CONFLICT`) con TODO el `PATCH`.
      //  - `status` (v1.80.3 §M4-SHIP.17.1 (2), D-SHIP-6, INV-SP-7): `lost|damaged|picking|in_custody → in_stock`
      //    ya no existe; `in_stock → in_stock` NO escribe `status` (PS-42b: un `status` igual al leído reescrito
      //    sin guarda devolvía a `in_stock` una pieza que un checkout acababa de reservar).
      //  - `listPriceCents` (v1.80.2.3 `#M1-patch-price-guard`, INV-SP-8): el precio de venta SOLO se escribe
      //    sobre plataforma `in_stock | listed`; cliente en cualquier estado, `reserved`, vendida o terminal ⇒
      //    `422`, y NINGÚN campo del mismo `PATCH` se escribe (todo o nada).
      //  - Cuerpo SOLO de identidad (`certNumber`, `gradeValue`, `gradingCompany`, `sealedSubtype`) ⇒ como hoy,
      //    sin guarda (v1.80.2.3 p.2: es la vía de reparación de identidad, también sobre piezas de cliente).
      // ⛔ Sin `InventoryMovement`: `listed ↔ in_stock` y re-preciar son visibilidad/valor, no un hecho físico
      // (ARCHITECTURE §4.57 (o)).
      // ⭐ v1.80.8.7 (`M1-SFP` punto 1, criterio 255; tacha «el precio solo no gana bitácora» de v1.80.2.3 p.4):
      // todo cambio de `status` O de `listPriceCents` deja UNA fila `inventory.item_updated` con
      // `before/after {status, listPriceCents}` y el actor, en ESTA tx (`writeItemUpdatedAudit`), y el precio
      // leído entra al CAS (`guardedItemUpdate(..., { listPriceCents })`): el «antes» es exacto o `409`.
      // La fila `inventory.update` del controlador se queda (rastro de «se llamó al verbo», sin diff).
      const guardedVerb: 'status' | 'price' | null =
        patch.status !== undefined ? 'status' : patch.listPriceCents !== undefined || patch.language !== undefined ? 'price' : null;
      if (guardedVerb === null) {
        // S49-R4: proyectado (antes devolvía la entidad `InventoryItem` cruda).
        return toAdminInventoryItemRow(
          await this.prisma.inventoryItem.update({ where: { id }, data: patch }),
        );
      }
      const updated = await this.prisma.$transaction(async (tx) => {
        const item = await this.readGuardedItem(tx, id);
        assertOperable(item, guardedVerb);
        const { status: nextStatus, ...fields } = patch;
        const statusChanges = nextStatus !== undefined && nextStatus !== item.status;
        // Lo LEÍDO se fija ANTES de escribir (es el «antes» de la bitácora y la condición del CAS).
        const read: ItemAuditState = {
          status: item.status,
          listPriceCents: item.listPriceCents,
          version: { language: item.language, cardProductId: item.cardProductId },
        };
        const written: ItemAuditState = {
          status: statusChanges ? nextStatus : read.status,
          listPriceCents: patch.listPriceCents !== undefined ? patch.listPriceCents : read.listPriceCents,
          // PT-IDS-2: `cardProductId` no se escribe por PATCH (I-7, PT-IDS-8); viaja para que la fila diga QUÉ versión.
          version: { language: patch.language ?? item.language, cardProductId: item.cardProductId },
        };
        const row = await this.guardedItemUpdate(tx, item, statusChanges ? patch : fields, {
          listPriceCents: read.listPriceCents,
        });
        await writeItemUpdatedAudit(tx, actor, id, read, written, patchKeys(patch));
        return row;
      }, VAULT_VERB_TX_OPTIONS);
      return toAdminInventoryItemRow(updated);
    }
    // ⚠️ Las guardas corren sobre el estado **RESULTANTE**, en memoria y ANTES de escribir nada: una
    // gradeada que gana su `certNumber` en ESTE mismo PATCH debe poder publicarse, y una que falle
    // **no debe dejar a medias** el resto de los campos.
    const { status: _status, ...fields } = patch;
    // ⚠️ La fila CRUDA (con su `card`), no la proyección de `getItem`: el pipeline de publicación
    // trabaja sobre columnas del modelo, y la proyección de M1 es una lista blanca de presentación.
    const raw = await this.prisma.inventoryItem.findUnique({
      where: { id },
      include: PUBLISHABLE_INCLUDE,
    });
    if (!raw) throw BusinessException.notFound();
    const resulting: PublishableItem = { ...raw, ...fields };
    this.assertPublishableGuards(resulting);
    const ctx = await this.loadPublishPricingCtx([resulting]);
    const resolved = await this.resolvePublishSalePrice(resulting, patch.listPriceCents ?? null, ctx);
    if (!resolved.ok) {
      // El `PRICE_PENDING` **no es un rechazo seco**: `resolvePublishSalePrice` YA escaló a la cola
      // de M2, así que la pieza **queda visible** donde se trabaja. *Es un pendiente visible, no una
      // carta perdida.*
      throw BusinessException.validation('PRICE_PENDING', resolved.message, {
        ...(resolved.pendingPriceEntryId ? { pendingPriceEntryId: resolved.pendingPriceEntryId } : {}),
      });
    }
    // 🔒 Campos y `listed` en UNA sola escritura condicionada (`claimListed`): si un checkout reservó la
    // pieza entre la lectura de arriba y aquí, el CAS no casa ⇒ `422 ITEM_NOT_PUBLISHABLE` y NADA
    // escrito (INV-SP-8, todo o nada). ⛔ No volver a un `update` por `id` previo: ese orden escribía el
    // precio y LUEGO perdía el CAS (M-1 de QA; candado `inventory-patch-publish-race.e2e-spec.ts`).
    // ⭐ v1.80.8.7 (`M1-SFP` punto 1): el CAS y su bitácora `inventory.item_updated` van en UNA `$transaction`
    // (si la fila de bitácora falla, no se publica); el precio leído entra al CAS (cambió ⇒ `409 CONFLICT`).
    // `resolvePublishSalePrice` sigue ANTES y fuera de ella, sin cambio.
    // ⭐ B-1 / M8-1: el mercado del freno se lee ANTES de abrir la tx (no depende del candado del SKU): dentro solo hay lecturas por `tx`.
    const preparedCostFloor = (await this.listingPrices?.prepareCostFloorEval([resulting])) ?? null;
    await this.prisma.$transaction(
      (tx) =>
        this.claimListed(resulting, patch.listPriceCents, fields, {
          tx,
          actor,
          read: {
            status: raw.status,
            listPriceCents: raw.listPriceCents,
            version: { language: raw.language, cardProductId: raw.cardProductId },
          },
          writtenListPriceCents: patch.listPriceCents !== undefined ? patch.listPriceCents : raw.listPriceCents,
          writtenLanguage: patch.language ?? raw.language,
          fields: patchKeys(patch),
        }, preparedCostFloor),
      VAULT_VERB_TX_OPTIONS,
    );
    return toAdminInventoryItemRow({ ...resulting, status: 'listed' });
  }

  /**
   * ⚠️ v1.51 (fase 8, §4.39m.2, criterio 125) — **AUTO-PUBLICACIÓN: «ubicación + precio ⇒ publicada»,
   * SIN BOTÓN.** *La pieza sale sola de la cola en cuanto no le falta nada — sin depender de que
   * alguien se acuerde de apretar un botón.*
   *
   * Corre el **pipeline COMPLETO** (`assertPublishableGuards` + `resolvePublishSalePrice` +
   * `claimListed`), el mismo de los caminos de lote: **no hay una segunda forma de publicar**.
   *
   * ### ⚠️ Best-effort, y aquí sí es lo correcto — la distinción importa
   * *«Las escrituras no degradan»* (v1.51.14) gobierna **lo que se compromete**. Aquí el hecho que se
   * compromete —mover la pieza a su caja— **ya está escrito**; esto es un intento **oportunista**
   * encima, y su fallo más común (**no hay precio de mercado**) es **el caso normal**, no una avería:
   * es exactamente lo que la Regla de Compra ordena (§A). Si tumbara el `move`, el operador **no
   * podría ni guardar la ubicación** de una carta sin precio.
   * ⚠️ **Y el fallo NO es silencioso**, que es lo que lo hace aceptable: `resolvePublishSalePrice`
   * **escala a la cola de precio pendiente** y la pieza **sigue en `pending-publish`**. *Se degrada
   * el intento, nunca la visibilidad.*
   */
  private async tryAutoPublish(itemId: string, trigger: string): Promise<void> {
    // ⚠️ v1.51.18 — **UN SOLO CUERPO DE PUBLICACIÓN.** Antes esto tenía su propia copia del
    // pipeline; al nacer el puerto (BL-25) habría quedado la MISMA regla escrita dos veces, y la
    // segunda copia se habría desviado en el primer cambio. `reevaluateOne` es la única.
    // El disparador (b) **NO pasa por el puerto** —sería `inventory` dándole la vuelta al módulo
    // para llamar a su propia puerta (§4.39m.5)—: llama al cuerpo directamente.
    const item = await this.prisma.inventoryItem.findUnique({
      where: { id: itemId },
      include: PUBLISHABLE_INCLUDE,
    });
    if (!item) return;
    const ctx = await this.loadPublishPricingCtx([item]);
    const res = await this.reevaluateOne(item, ctx);
    if (res.outcome !== 'published') {
      this.logger.debug(`auto-publish (${trigger}): ${item.folio} → ${res.outcome}`);
    }
  }

  /**
   * ⚠️⚠️ v1.51.18 · **BL-25** (§4.39m.5) — **`INVENTORY_PUBLISH_PORT`: «REEVALÚA ESTAS PIEZAS».**
   *
   * Implementación del **puerto de DISPARO**. Lo que entra son **ids y nada más**: no hay estado
   * destino, ni precio, ni `status` que un llamador pueda pasar. **La decisión y la escritura viven
   * aquí**, tras el pipeline de siempre — así lo que cruzó la frontera fue una **notificación**, no
   * una **autoridad**, y un llamador con un bug **no puede publicar una pieza impublicable**.
   *
   * **En lote, idempotente y no-op sobre lo impublicable**: llamarlo de más no hace nada. **No lanza
   * por una pieza**: devuelve qué pasó con cada una, para que el llamador registre **sin re-derivar**
   * la regla — si tuviera que re-derivarla, tendríamos la regla en dos sitios otra vez.
   *
   * ⚠️ **La cola `pending-publish` es la RED de este disparo** (ver el docblock del puerto): por eso
   * el fallo puede ser silencioso *para el llamador* sin ser silencioso *para la operación*.
   */
  async reevaluateForPublication(
    inventoryItemIds: string[],
    opts: { neverListedOnly?: boolean } = {},
  ): Promise<PublishReevaluationResult[]> {
    const ids = [...new Set(inventoryItemIds)].filter((x) => typeof x === 'string' && x.length > 0);
    if (ids.length === 0) return [];
    const out: PublishReevaluationResult[] = [];
    const { curve, premiumFloorPolicy, sealed, ivaDials } = await this.loadPublishRunDials();
    for (let i = 0; i < ids.length; i += PENDING_PUBLISH_CHUNK_SIZE) {
      const chunkIds = ids.slice(i, i + PENDING_PUBLISH_CHUNK_SIZE);
      const items = await this.prisma.inventoryItem.findMany({
        where: { id: { in: chunkIds } },
        include: PUBLISHABLE_INCLUDE,
      });
      const found = new Set(items.map((it) => it.id));
      for (const missingId of chunkIds.filter((x) => !found.has(x))) {
        out.push({ inventoryItemId: missingId, outcome: 'not_found', missing: [] });
      }
      const ctx = await this.loadPublishPricingCtx(items, { curve, premiumFloorPolicy, sealed, ivaDials });
      for (const item of items) {
        out.push(await this.reevaluateOne(item, ctx, opts.neverListedOnly === true));
      }
    }
    return out;
  }

  /**
   * Los diales de UNA corrida de publicación por id, leídos una vez: curva, política de VENTA (v1.80.8.5 `M2-PF`),
   * spreads del sellado y diales de IVA (💰 v1.83.1). Compartido por `reevaluateForPublication` y su pronóstico
   * `previewPublication` (SU-1) para que los dos lean exactamente lo mismo.
   */
  private async loadPublishRunDials() {
    const curve = await this.pricing.loadPricingCurve();
    const premiumFloorPolicy = await this.pricing.loadSalePremiumFloorPolicy();
    const sealed = await this.pricing.loadSealedSpreads();
    const ivaDials = await this.settings.getIvaDials();
    return { curve, premiumFloorPolicy, sealed, ivaDials };
  }

  /**
   * ⭐ Errata SU-1 (API_CONTRACT §M1-SU, SU.3) — **el PRONÓSTICO de `reevaluateForPublication`, sin escribir.**
   *
   * Lo usa el modo por defecto (sin `--apply`) de `scripts/reevaluate-unlocated.ts`: contar qué haría el barrido
   * del rezago antes de que alguien lo corra contra producción. ⛔ **No escribe NADA**: ni `claimListed`, ni
   * escalada/cierre de la cola de M2 (usa `pendingPublishStateOf` ⇒ `derivePublishSalePrice`, el mismo cuerpo
   * de LECTURA que la cola `pending-publish`). Mismo orden de decisión que `reevaluateOne` (listed → guardas →
   * precio), así que el pronóstico y el `--apply` solo difieren si el mundo cambia entre las dos corridas (un
   * checkout que reserva, un precio que se mueve) — y por eso el `--apply` cuenta por su propio `outcome`.
   */
  async previewPublication(inventoryItemIds: string[]): Promise<PublishPreviewResult[]> {
    const ids = [...new Set(inventoryItemIds)].filter((x) => typeof x === 'string' && x.length > 0);
    if (ids.length === 0) return [];
    const out: PublishPreviewResult[] = [];
    // Los MISMOS diales que el `--apply` (`reevaluateForPublication`): el pronóstico no puede leer otra política.
    const { curve, premiumFloorPolicy, sealed, ivaDials } = await this.loadPublishRunDials();
    for (let i = 0; i < ids.length; i += PENDING_PUBLISH_CHUNK_SIZE) {
      const chunkIds = ids.slice(i, i + PENDING_PUBLISH_CHUNK_SIZE);
      const items = await this.prisma.inventoryItem.findMany({
        where: { id: { in: chunkIds } },
        include: PUBLISHABLE_INCLUDE,
      });
      const found = new Set(items.map((it) => it.id));
      for (const missingId of chunkIds.filter((x) => !found.has(x))) {
        out.push({ inventoryItemId: missingId, outcome: 'not_found' });
      }
      const ctx = await this.loadPublishPricingCtx(items, { curve, premiumFloorPolicy, sealed, ivaDials });
      for (const item of items) {
        if (item.status === 'listed') {
          out.push({ inventoryItemId: item.id, outcome: 'already_listed' });
          continue;
        }
        try {
          this.assertPublishableGuards(item);
        } catch {
          out.push({ inventoryItemId: item.id, outcome: 'not_publishable' });
          continue;
        }
        const state = this.pendingPublishStateOf(item, ctx);
        out.push({
          inventoryItemId: item.id,
          outcome: state.missing.includes('price') ? 'price_pending' : 'would_publish',
        });
      }
    }
    return out;
  }

  /**
   * ⚠️⚠️ v1.51.19 · **BL-25 / §4.39m.8** — **SEGUNDA ENTRADA al MISMO cuerpo: por VARIANTE.**
   *
   * El disparador (c) —*«el precio de esta variante ya resuelve»*— **no puede nombrar piezas**: quien
   * lo sabe es `pricing`, y `pricing` conoce **una clave de variante**, no ids de inventario. Esta
   * entrada traduce; **no reimplementa nada**: resuelve a ids y llama a `reevaluateForPublication`.
   * *Es un adaptador delante del cuerpo único, no una copia.*
   *
   * ### ⚠️ Por qué la traducción vive AQUÍ y no en el llamador — ni SQL, ni DDL
   * **`gradeKey` NO es columna de `InventoryItem`**: es columna de los modelos de PRECIO
   * (`VariantPriceOverride`, `PriceReference`, `PendingPriceEntry`) y en inventario **se DERIVA** de
   * `productType`/`rawCondition`/`gradingCompany`/`gradeValue` (`buildGradeKey`). Un `where` que la
   * reconstruyera sería **una segunda definición de la clave de variante dentro de una consulta**, y
   * sobre el mismo dinero: en los términos de §4.39m.6, ***una copia de la regla, no la salida de la
   * regla***.
   *
   * **Los tres pasos, y el orden importa:**
   * 1. **SELECT por las partes COLUMNARES** — `cardId ∈ (…) ∧ productType ∧ finish ∧
   *    status='in_stock' ∧ ownerType='platform'`. Lo sirve el índice `[cardId, finish, status]` que
   *    **ya existe** (M-21).
   * 2. **FILTRAR en memoria** `gradeKeyFor(pieza) === gradeKey`, **con la función de su dueño**.
   * 3. Los ids entran al **MISMO cuerpo**.
   *
   * **Ninguna regla entra al SQL ni cruza la frontera:** la derivación la aplica quien la posee, y el
   * llamador sigue sin poder expresar nada más que *«reevalúa»*.
   *
   * ### ⚠️ Y por qué NO se materializa (la distinción de §4.39m.6, refinada en m.8)
   * Se materializa **solo cuando el camino en memoria exigiría cargar un conjunto NO ACOTADO** — que
   * es el caso de `pending-publish`, cuyo candidato es *todo el inventario*. **Aquí el conjunto está
   * ACOTADO POR LA ENTRADA**: las piezas `in_stock` de unas cartas y acabados concretos. *Materializar
   * aquí sería añadir estado derivado —y por tanto capaz de desincronizarse— para resolver un problema
   * que no existe*, y acabaríamos con una columna `gradeKey` en `InventoryItem` **que puede mentir**.
   *
   * ⚠️ **Solo `status='in_stock'`**: una pieza ya `listed` no necesita este disparo (y re-resolver lo
   * publicado es trabajo de `publish-all`, que existe para eso y es explícito).
   */
  async reevaluateVariantsForPublication(
    variants: VariantPublishRef[],
  ): Promise<PublishReevaluationResult[]> {
    if (variants.length === 0) return [];
    // Agrupa por las partes columnares para hacer UNA consulta por (productType, finish) en vez de
    // una por variante: el fan-out que el lote existe para evitar también aplica aquí adentro.
    const byShape = new Map<string, { productType: ProductType; finish: Finish; cardIds: Set<string> }>();
    for (const v of variants) {
      const k = `${v.productType}|${v.finish}`;
      const g = byShape.get(k) ?? { productType: v.productType, finish: v.finish, cardIds: new Set<string>() };
      g.cardIds.add(v.cardId);
      byShape.set(k, g);
    }
    const ids: string[] = [];
    for (const g of byShape.values()) {
      // PASO 1 — solo columnas. `cardProductId` TAMBIÉN es columna (M-46) y entra en el paso 2 junto
      // al `gradeKey`, porque una promo y la del set base **son variantes distintas** (D7).
      const candidates = await this.prisma.inventoryItem.findMany({
        where: {
          ownerType: 'platform',
          status: 'in_stock',
          productType: g.productType,
          finish: g.finish,
          cardId: { in: [...g.cardIds] },
        },
        select: {
          id: true,
          cardId: true,
          productType: true,
          rawCondition: true,
          gradingCompany: true,
          gradeValue: true,
          finish: true,
          cardProductId: true,
          sealedProductId: true,
        },
      });
      // PASO 2 — el `gradeKey` se DERIVA aquí, en memoria, con `tryBuildGradeKey`: la misma función
      // que usa el resto de las LECTURAS. Si un día cambia, cambia en un sitio.
      // ⚠️ v1.53 (§4.40.4b) — **la TOLERANTE, y esto es un disparador, no un pago.** Una pieza
      // `graded` sin identidad de slab (`convertToInventory`, §9 D-BG-3) no tiene clave ⇒ **no casa
      // con ninguna variante** y no entra al lote. Es lo correcto por partida doble: no puede casar
      // (no hay clave que comparar) y **tampoco podría publicarse** — `derivePublishSalePrice` la
      // rechaza igual. Con la variante que LANZA, un solo slab incompleto en la BD tumbaría el
      // barrido entero y con él la publicación de todas las demás piezas del disparo.
      for (const c of candidates) {
        const gradeKey = tryBuildGradeKey(c);
        if (gradeKey == null) continue;
        if (variants.some((v) => variantPublishMatches(v, { ...c, gradeKey }))) ids.push(c.id);
      }
    }
    // PASO 3 — el MISMO cuerpo. Nada de lo de arriba decide si se publica: solo QUÉ se mira.
    return this.reevaluateForPublication(ids);
  }

  /**
   * Una pieza del disparo. **Comparte el pipeline con todo lo demás** (`assertPublishableGuards` +
   * `resolvePublishSalePrice` + `claimListed`): *no hay una segunda forma de publicar*.
   */
  private async reevaluateOne(
    item: PublishableItem,
    ctx: PublishPricingCtx,
    neverListedOnly = false,
  ): Promise<PublishReevaluationResult> {
    const id = item.id;
    // Idempotencia observable: una pieza ya a la venta no se vuelve a publicar ni se re-resuelve.
    // (Re-resolver lo `listed` es trabajo de `publish-all`, que existe para eso y es explícito.)
    if (item.status === 'listed') {
      return { inventoryItemId: id, outcome: 'already_listed', missing: [] };
    }
    const state = this.pendingPublishStateOf(item, ctx);
    // ⭐⭐ Errata SU-1 (§M1-SU, SU.1): aquí había un corte «sin ubicación ⇒ `missing_location`, no se publica ni se
    // escala». Ya no: una pieza sin cajón cuyo precio resuelve se publica; sin precio escala a M2 como cualquiera.
    // El resultado `missing_location` queda en el tipo, dormido (SU.2).
    try {
      this.assertPublishableGuards(item);
    } catch (e) {
      // Status de origen no publicable o inventario que no es de plataforma. **Correcto y esperado**:
      // el puerto NUNCA fuerza. Se registra porque un disparo sobre algo ajeno es señal de un bug
      // del llamador, y un no-op mudo lo escondería.
      this.logger.warn(
        `publish trigger: ${item.folio} no publicable (${e instanceof Error ? e.message : String(e)})`,
      );
      return { inventoryItemId: id, outcome: 'not_publishable', missing: state.missing };
    }
    const resolved = await this.resolvePublishSalePrice(item, null, ctx);
    if (!resolved.ok) {
      // Ya escaló a la cola de M2: *un pendiente visible, no una carta perdida.*
      return {
        inventoryItemId: id,
        outcome: 'price_pending',
        missing: state.missing.includes('price') ? state.missing : [...state.missing, 'price'],
        ...(resolved.pendingPriceEntryId
          ? { pendingPriceEntryId: resolved.pendingPriceEntryId }
          : {}),
      };
    }
    // ⭐ M-2 (qa 2026-12-02): un `503 BUSY_TRY_AGAIN` (freno que no pudo evaluarse, pool/tx agotados) NO es «perdió la carrera»: la pieza sigue en
    // `in_stock` con precio resoluble y se REINTENTA (2 reintentos con espera breve); si sigue ocupado ⇒ `busy_retry` (la cola `pending-publish` es la red).
    for (let attempt = 0; ; attempt++) {
      try {
        await this.claimListed(item, undefined, {}, undefined, undefined, neverListedOnly);
        break;
      } catch (e) {
        const err = busyIfTimeout(e);
        if (err instanceof BusinessException && err.code === 'BUSY_TRY_AGAIN') {
          if (attempt < PUBLISH_TRIGGER_BUSY_RETRIES) {
            await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
            continue;
          }
          this.logger.warn(`publish trigger: ${item.folio} ocupada (BUSY_TRY_AGAIN) tras ${attempt + 1} intentos; queda en la cola pending-publish para reintentar`);
          return { inventoryItemId: id, outcome: 'busy_retry', missing: state.missing };
        }
        // La guarda atómica perdió la carrera (un checkout la reservó entre medias). Es la conducta
        // CORRECTA (anti-double-sell) y no se convierte en error del llamador.
        this.logger.warn(
          `publish trigger: ${item.folio} perdió la carrera al publicar (${e instanceof Error ? e.message : String(e)})`,
        );
        return { inventoryItemId: id, outcome: 'not_publishable', missing: state.missing };
      }
    }
    this.logger.log(`publish trigger: ${item.folio} publicada`);
    return { inventoryItemId: id, outcome: 'published', missing: [] };
  }

  /**
   * `POST /admin/inventory/items/:id/move` — con GUARDAS de estado y de zona (`item-location.rules.ts`).
   *
   * Una sola transacción: lectura, guardas, `update` condicionado al estado LEÍDO y `InventoryMovement`
   * (antes eran dos sentencias sueltas: un fallo entre ambas dejaba un movimiento sin mudanza). La
   * pieza de cliente toma la **puerta del cliente** (`lockCustomerVaultGate`, la misma del `confirm`)
   * antes de calcular sus cajones: así el `move` y una colocación del mismo cliente no deciden sobre
   * una lectura que el otro está cambiando.
   *
   * Devuelve la fila de back-office **más** `location: { id, label, zone }` (aditivo) para que la UI
   * pinte la ubicación nueva sin otra consulta.
   */
  async moveItem(id: string, dto: MoveItemDto, actorUserId: string) {
    await this.prisma.$transaction(async (tx) => {
      const item = await this.readGuardedItem(tx, id);
      const kind = assertOperable(item, 'move');
      if (kind === 'customer') {
        await lockCustomerVaultGate(tx, item.ownerUserId!);
        await this.assertNotInActiveWithdrawal(tx, id);
      }
      const loc = await tx.vaultLocation.findUnique({ where: { id: dto.toLocationId } });
      const drawers =
        kind === 'customer'
          ? ((await customerDrawersOf(tx, [item.ownerUserId!])).get(item.ownerUserId!) ?? [])
          : [];
      assertMoveDestination(kind, loc, drawers);
      await this.guardedItemUpdate(tx, item, { locationId: dto.toLocationId });
      await tx.inventoryMovement.create({
        data: {
          itemId: id,
          fromLocationId: item.locationId,
          toLocationId: dto.toLocationId,
          fromStatus: item.status,
          toStatus: item.status,
          reason: MovementReason.move,
          actorUserId,
          note: dto.note,
        },
      });
    }, VAULT_VERB_TX_OPTIONS);
    // ⚠️ v1.51 (fase 8, §4.39m.2) — **DISPARADOR (b): al fijar/mover ubicación.** Éste es el momento
    // en que a una pieza convertida deja de faltarle lo único que le faltaba. Va DESPUÉS del commit
    // (la ubicación es el hecho; publicar es la consecuencia) y es best-effort — ver `tryAutoPublish`.
    await this.tryAutoPublish(id, 'move');
    // S49-R4: proyectado. Se relee para que el `status` refleje una publicación que acaba de ocurrir.
    const after = await this.prisma.inventoryItem.findUnique({
      where: { id },
      include: { location: true },
    });
    if (!after) throw BusinessException.notFound();
    return {
      ...toAdminInventoryItemRow(after),
      location: after.location
        ? { id: after.location.id, label: after.location.label, zone: after.location.zone }
        : null,
    };
  }

  /**
   * `POST /admin/inventory/items/:id/mark` — perdida/dañada, con la guarda de estado de
   * `item-location.rules.ts` (⛔ nunca `reserved`/`picking`: pedido vivo o cobrado). Misma
   * transacción y misma escritura condicionada que `moveItem`.
   * 🔒 v1.80.3 §M4-SHIP.17.1 (1) (D-SHIP-5): **solo plataforma `in_stock | listed`**. La rama de
   * cliente (custodia liquidada fuera de retiro, y su consulta de retiro activo) se retiró: marcar
   * `lost` la carta de un cliente fuera de un caso la sacaba de «Por reponer» sin abrir deuda. La
   * incidencia de custodia se registra en el palomeo del retiro/colocación, que abre su caso.
   */
  async markItem(id: string, dto: MarkItemDto, actorUserId: string) {
    const status: InventoryStatus = dto.mark === 'lost' ? 'lost' : 'damaged';
    const updated = await this.prisma.$transaction(async (tx) => {
      const item = await this.readGuardedItem(tx, id);
      assertOperable(item, 'mark');
      const row = await this.guardedItemUpdate(tx, item, { status });
      await tx.inventoryMovement.create({
        data: {
          itemId: id,
          fromStatus: item.status,
          toStatus: status,
          reason: dto.mark === 'lost' ? MovementReason.lost : MovementReason.damaged,
          actorUserId,
          note: dto.note,
        },
      });
      return row;
    });
    // S49-R4: proyectado.
    return toAdminInventoryItemRow(updated);
  }

  /**
   * Lee lo que las guardas de `move`/`mark` y del `PATCH` no publicante (`status`/`price`, regla de fusión
   * `#M1-merge-rule`) necesitan (404 si no existe).
   */
  private async readGuardedItem(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<GuardedItem & { id: string; locationId: string | null; listPriceCents: number | null; language: CardLanguage; cardProductId: number | null }> {
    const item = await tx.inventoryItem.findUnique({ where: { id } });
    if (!item) throw BusinessException.notFound();
    return item;
  }

  /** Una pieza de cliente en un retiro ya cobrado se opera desde el envío, no desde M1. */
  private async assertNotInActiveWithdrawal(tx: Prisma.TransactionClient, id: string): Promise<void> {
    if ((await activeWithdrawalsOf(tx, [id])).has(id)) throw inActiveWithdrawalError();
  }

  /**
   * Escritura CONDICIONADA al estado y dueño LEÍDOS (TOCTOU): si un checkout, un settle o un
   * contracargo cambió la pieza entre la lectura y aquí, el `update` no encuentra la fila (`P2025`)
   * y se responde `409 CONFLICT` — la transacción se revierte entera, sin movimiento ni campo escrito.
   * Lo usan `move`, `mark` y el `PATCH` no publicante (`#M1-merge-rule`); el publicante usa `claimListed`.
   */
  private async guardedItemUpdate(
    tx: Prisma.TransactionClient,
    item: GuardedItem & { id: string },
    data: Prisma.InventoryItemUncheckedUpdateInput,
    /**
     * ⭐ v1.80.8.7 (`M1-SFP` punto 1) — SOLO el `PATCH`: condiciona además al `listPriceCents` LEÍDO (`null`
     * incluido), para que el «antes» de su bitácora sea exacto. ⛔ `move`/`mark` no lo pasan (sin cambio).
     */
    expected?: { listPriceCents: number | null },
  ) {
    try {
      // PROJECTION-EXEMPT: helper privado dentro de la `$transaction`; `moveItem`/`markItem`/`updateItem`
      // proyectan con `toAdminInventoryItemRow` antes de responder.
      return await tx.inventoryItem.update({
        where: {
          id: item.id,
          status: item.status,
          ownerType: item.ownerType,
          ownerUserId: item.ownerUserId,
          ...(expected ? { listPriceCents: expected.listPriceCents } : {}),
        },
        data,
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') {
        throw BusinessException.conflict('CONFLICT', 'Item changed while operating on it; reload and retry');
      }
      throw e;
    }
  }

  // ---------------- v1.20 §4.20e — Ajuste por levantamiento físico ----------------

  /**
   * POST /admin/inventory/adjustments — ajuste de inventario por LEVANTAMIENTO FÍSICO desde la
   * celda del binder M1 (scope plataforma). Motivo OBLIGATORIO (`AdjustmentReason`):
   *  - `encontrada` → CREA pieza(s) reusando la lógica de alta (`resolveCreation`/`buildItemData`;
   *    `acquisitionType` default `aportacion_en_especie`, con su `PRICE_PENDING` normal; `qty`
   *    default 1, graded fuerza 1). Nacen `in_stock`, ownerType=platform.
   *  - `perdida | danada` → `status → lost | damaged` (habilita reposición/merma M7/tope M10).
   *  - `error_captura` → `status → withdrawn` (la pieza NUNCA existió físicamente; NO cuenta como
   *    pérdida/reposición — el motivo real queda tipado en `InventoryAdjustment.reason`).
   * Registro TRIPLE por pieza: fila `InventoryAdjustment` (M-24) + `InventoryMovement` con
   * `reason=adjustment` (en la MISMA transacción); el `AuditLog action=inventory.adjustment` lo
   * escribe el controller (patrón del resto de M1). NO existe venta directa desde el binder: el
   * ajuste jamás pone `reserved`/crea órdenes; toda salida de venta pasa por checkout/M3.
   */
  async adjust(
    dto: InventoryAdjustmentRequestDto,
    actorUserId: string,
    actorRole?: Role,
  ): Promise<InventoryAdjustmentResponse> {
    // v1.20.1 — `batchKey` SOLO es válido con `encontrada` (contrato §M1): los otros motivos
    // operan un id concreto y su replay cae en 422 ITEM_NOT_ADJUSTABLE (idempotencia natural).
    if (dto.batchKey != null && dto.reason !== 'encontrada') {
      throw BusinessException.badRequest(
        'VALIDATION_ERROR',
        "`batchKey` is only valid with reason 'encontrada'",
      );
    }
    if (dto.reason === 'encontrada') return this.adjustFound(dto, actorUserId, actorRole);
    return this.adjustExisting(dto, actorUserId);
  }

  /**
   * `encontrada`: alta de pieza(s) nueva(s) con la MISMA resolución del alta normal/lote.
   *
   * v1.20.1 — idempotencia opcional por `batchKey` con el MISMO mecanismo `InventoryBatch` (M-21)
   * que `batchCreate` (sin migración nueva; cierra BE-47, el doble submit del drawer ya no duplica):
   *  - fast-path: batchKey ya persistido → respuesta ORIGINAL guardada + `idempotentReplay: true`
   *    (el controller responde 200 en el replay aunque la primera vez fuera 201).
   *  - claim `inventoryBatch.create({ id: batchKey })` PRIMERO dentro de la $transaction: la unique
   *    constraint es la guardia de concurrencia (P2002 → replay del ganador, no duplica piezas) y
   *    un crash a mitad hace rollback de claim + piezas (sin huérfanos).
   */
  private async adjustFound(
    dto: InventoryAdjustmentRequestDto,
    actorUserId: string,
    actorRole?: Role,
  ): Promise<InventoryAdjustmentResponse> {
    if (!dto.item) {
      throw BusinessException.badRequest(
        'VALIDATION_ERROR',
        "reason 'encontrada' requires `item`",
      );
    }
    // 💰 v1.83 (§M11-SP.4): la línea «encontrada» es un escritor de `listPriceCents` más. (Su DTO no declara
    // `sealedProductId` ni `manualMarketMxnCents`, así que hoy solo puede darse «sellado sin producto»; la regla
    // es la misma función que en el alta para que el día que los declare no haga falta acordarse.)
    // v1.83.2 (§M11-SP.13.8, Q-6): NORMADO — «encontrada» no liga a producto (ligar es del alta); la fila «ligado ⇒
    // 422» es n/a y esta llamada SE QUEDA (canario en SP-9 de la integración).
    assertSealedPriceWriters([sealedPriceLineOf(dto.item)], { role: actorRole });
    if (dto.batchKey) {
      const existing = await this.prisma.inventoryBatch.findUnique({
        where: { id: dto.batchKey },
      });
      if (existing) return this.replayAdjustment(existing);
    }
    // Excepción documentada (API_CONTRACT §DTOs): acquisitionType default aportacion_en_especie.
    const line: BatchInventoryItemInput = {
      ...dto.item,
      acquisitionType: dto.item.acquisitionType ?? 'aportacion_en_especie',
    };
    const qty = line.qty ?? 1;
    if (line.productType === 'graded' && qty > 1) {
      throw BusinessException.validation('VALIDATION_ERROR', 'graded items cannot have qty > 1');
    }
    // Misma validación del alta (NOT_FOUND / VALIDATION_ERROR / FINISH_NOT_AVAILABLE /
    // PRICE_PENDING con escalado del pendiente — paridad con el alta normal). Si falla, NO se
    // claimea el batchKey → un reintento con la misma key vuelve a intentar limpio.
    const r = await this.resolveCreation(line, undefined, { requireCostOnPurchase: false });
    if (r.sealedNeedsEscalate) {
      // v1.42 (BLOQ-2b): `sealedProductId` a la clave de la cola (ETB y blíster no colapsan).
      // ⚠️ P-79(d) · MONEY: misma corrección que el alta por lote — la clave es la de MERCADO, no el
      // literal `'sealed'` del override manual. Ver `sealedPendingGradeKeyOf`.
      await this.escalateSealedAltaIfPriceless(r, line.productType);
    }
    const folios = await this.prisma.nextFolios(qty);
    try {
      const response = await this.prisma.$transaction(async (tx) => {
        // v1.20.1 — claim atómico del batchKey PRIMERO (guardia de concurrencia, patrón batchCreate).
        if (dto.batchKey) {
          await tx.inventoryBatch.create({
            data: {
              id: dto.batchKey,
              actorUserId,
              kind: 'adjust',
              requested: qty,
              createdItems: 0,
              failedLines: 0,
              resultJson: {} as unknown as Prisma.InputJsonValue,
            },
          });
        }
        const inventoryItemIds: string[] = [];
        const adjustmentIds: string[] = [];
        for (const folio of folios) {
          const item = await this.createItemRow(tx, this.buildItemData(line, r, folio));
          await tx.inventoryMovement.create({
            data: {
              itemId: item.id,
              toLocationId: line.locationId,
              toStatus: 'in_stock',
              reason: MovementReason.adjustment,
              actorUserId,
              note: dto.note ?? 'encontrada',
            },
          });
          // M-24: UNA fila InventoryAdjustment POR PIEZA creada (qty>1 → una por pieza).
          const adj = await tx.inventoryAdjustment.create({
            data: {
              inventoryItemId: item.id,
              reason: 'encontrada',
              fromStatus: null,
              toStatus: 'in_stock',
              actorUserId,
              note: dto.note ?? null,
            },
          });
          adjustmentIds.push(adj.id);
          inventoryItemIds.push(item.id);
        }
        const out: InventoryAdjustmentResponse = {
          adjustmentIds,
          reason: 'encontrada',
          inventoryItemIds,
          folios,
          fromStatus: null,
          toStatus: 'in_stock',
          idempotentReplay: false,
        };
        // Finaliza el claim con la respuesta ORIGINAL (fuente del replay idempotente).
        if (dto.batchKey) {
          await tx.inventoryBatch.update({
            where: { id: dto.batchKey },
            data: {
              createdItems: inventoryItemIds.length,
              resultJson: out as unknown as Prisma.InputJsonValue,
            },
          });
        }
        return out;
      });
      // ⭐ SU.8 — tras el commit, los ids de ESTA respuesta (fresca: el replay y la rama P2002 no llegan aquí).
      // `toStatus: 'in_stock'` se queda: describe la fila `InventoryAdjustment`, no el estado vivo (SU.8.3).
      await this.publishCreated(response.inventoryItemIds, 'encontrada', response.folios);
      return response;
    } catch (e) {
      // P2002 en el claim = otra corrida ganó la carrera por este batchKey → replay (no duplica).
      if (dto.batchKey && (e as { code?: string })?.code === 'P2002') {
        const claimed = await this.prisma.inventoryBatch.findUnique({
          where: { id: dto.batchKey },
        });
        if (claimed) return this.replayAdjustment(claimed);
        // Carrera extrema (la ganadora aún no commitea su claim visible): pide reintento.
        throw BusinessException.conflict('CONFLICT', 'adjustment is being processed; retry');
      }
      throw e;
    }
  }

  /** Reconstruye la respuesta idempotente del ajuste desde el InventoryBatch persistido. */
  private replayAdjustment(existing: { resultJson: unknown }): InventoryAdjustmentResponse {
    const stored = existing.resultJson as InventoryAdjustmentResponse;
    return { ...stored, idempotentReplay: true };
  }

  /** `perdida | danada | error_captura`: transición de UNA pieza existente; `note` OBLIGATORIA. */
  private async adjustExisting(
    dto: InventoryAdjustmentRequestDto,
    actorUserId: string,
  ): Promise<InventoryAdjustmentResponse> {
    if (!dto.inventoryItemId) {
      throw BusinessException.badRequest(
        'VALIDATION_ERROR',
        `reason '${dto.reason}' requires inventoryItemId`,
      );
    }
    if (!dto.note || dto.note.trim() === '') {
      throw BusinessException.badRequest(
        'VALIDATION_ERROR',
        `reason '${dto.reason}' requires a note`,
      );
    }
    const item = await this.prisma.inventoryItem.findUnique({
      where: { id: dto.inventoryItemId },
    });
    if (!item) throw BusinessException.notFound('NOT_FOUND', 'Inventory item not found');
    // Guardarraíl §4.20e: SOLO piezas de plataforma en {in_stock, listed} son ajustables.
    if (item.ownerType !== 'platform' || !ADJUSTABLE_ORIGIN_STATUSES.includes(item.status)) {
      throw BusinessException.validation(
        'ITEM_NOT_ADJUSTABLE',
        `item (ownerType '${item.ownerType}', status '${item.status}') cannot be adjusted`,
        { ownerType: item.ownerType, status: item.status },
      );
    }
    // perdida → lost · danada → damaged · error_captura → withdrawn (sin semántica de pérdida;
    // se reusa `withdrawn` — la distinción vive en InventoryAdjustment.reason, §4.20e).
    const toStatus: InventoryStatus =
      dto.reason === 'perdida' ? 'lost' : dto.reason === 'danada' ? 'damaged' : 'withdrawn';
    const adjustmentId = await this.prisma.$transaction(async (tx) => {
      // [BE-45] Guardia ATÓMICA de status: la transición es CONDICIONAL al allowlist en el MISMO
      // UPDATE (updateMany + count), no un update incondicional tras el check en memoria de arriba
      // (que queda como pre-validación de mensajes amables). Cierra la ventana TOCTOU: si entre la
      // lectura y esta escritura la pieza salió de {in_stock, listed} (p. ej. un checkout la puso
      // `reserved`), count=0 → 422 y rollback (no se pisa la reserva con lost/damaged/withdrawn).
      const claimed = await tx.inventoryItem.updateMany({
        where: {
          id: item.id,
          ownerType: 'platform',
          status: { in: [...ADJUSTABLE_ORIGIN_STATUSES] },
        },
        data: { status: toStatus },
      });
      if (claimed.count !== 1) {
        throw BusinessException.validation(
          'ITEM_NOT_ADJUSTABLE',
          'item is no longer adjustable (concurrent status transition)',
          { status: item.status },
        );
      }
      await tx.inventoryMovement.create({
        data: {
          itemId: item.id,
          fromStatus: item.status,
          toStatus,
          reason: MovementReason.adjustment,
          actorUserId,
          note: dto.note,
        },
      });
      const adj = await tx.inventoryAdjustment.create({
        data: {
          inventoryItemId: item.id,
          reason: dto.reason as AdjustmentReason,
          fromStatus: item.status,
          toStatus,
          actorUserId,
          note: dto.note,
        },
      });
      return adj.id;
    });
    return {
      adjustmentIds: [adjustmentId],
      reason: dto.reason as AdjustmentReason,
      inventoryItemIds: [item.id],
      folios: [item.folio],
      fromStatus: item.status,
      toStatus,
      idempotentReplay: false,
    };
  }

  // ---------------- P-29 §baja rápida — baja por CANTIDAD ----------------

  /**
   * P-29 — baja rápida de `quantity` piezas de un (cardId, finish[, condición]) de un golpe.
   *
   * Selección server-side de las piezas MÁS APROPIADAS: solo `ownerType=platform` en
   * `{in_stock, listed}` (mismo guardarraíl que el ajuste por-pieza `adjustExisting`), priorizando
   * `in_stock` antes que `listed` (baja primero lo NO publicado → menos disrupción del storefront) y,
   * dentro de cada status, la MÁS ANTIGUA (FIFO por `createdAt`). Reusa el mapeo de motivos del
   * ajuste (`perdida→lost | danada→damaged | error_captura→withdrawn`).
   *
   * Money-safe: NO toca precios (ni `listPriceCents` ni referencias) ni crea/reversa órdenes; solo
   * transiciona el `status` y registra el rastro TRIPLE por pieza (InventoryMovement reason=adjustment
   * + InventoryAdjustment M-24; el AuditLog lo escribe el controller). Nunca escribe `reserved`/`listed`
   * → no vende ni publica.
   *
   * Atómico: si hay MENOS piezas ajustables que `quantity` → 422 INSUFFICIENT_STOCK y NO se baja
   * ninguna («no bajar más de las que hay»). La guardia atómica de status (updateMany condicionado +
   * count, patrón BE-45) cierra la ventana TOCTOU: una carrera que saque una pieza del allowlist entre
   * la lectura y la escritura da 422 y rollback (no se pisa una reserva de checkout con lost/damaged).
   *
   * §BALL-ASC C — la casilla puede tener VARIAS versiones (idioma, liga, patrón): se clasifican todas las ajustables con
   * `pieceVersionOf`+`versionDtoOf` (la misma clave que `InventoryItemDTO.version.key`). Con `versionKey` se toman solo de esa
   * versión; sin él y con ≥ 2 versiones en existencia → 422 VERSION_CHOICE_REQUIRED (nunca adivina).
   *
   * v1.35 — idempotencia opcional por `batchKey` (H1), MISMO mecanismo `InventoryBatch` (M-21) que
   * `adjustFound`/`publish-all`, con `kind='bulk_remove'`:
   *  - fast-path: `batchKey` ya persistido → respuesta ORIGINAL guardada + `idempotentReplay: true`
   *    (mismo `200`), SIN transicionar status ni escribir un segundo lote de ajustes/movimientos.
   *  - claim `inventoryBatch.create({ id: batchKey })` PRIMERO dentro de la `$transaction`: la unique
   *    constraint es la guardia de concurrencia (P2002 → replay del ganador, no re-baja) y un fallo
   *    posterior (INSUFFICIENT_STOCK / TOCTOU) hace rollback del claim → un reintento limpio vuelve a
   *    intentar (no se «quema» el batchKey por un fallo transitorio).
   *
   * IMPORTANTE (corrección del comentario previo, H1): la ATOMICIDAD por sí sola NO cubre el doble
   * submit ni el reintento tras un timeout ambiguo — solo garantiza la consistencia DENTRO de una
   * ejecución (o baja las N o ninguna). Lo que evita el «encogimiento fantasma» de un reintento (bajar
   * OTRAS N piezas) es la idempotencia por `batchKey`; el estado de carga del front es best-effort y no
   * es una garantía del backend. Sin `batchKey` cada llamada es un procesamiento nuevo.
   */
  async bulkRemove(dto: BulkRemoveRequestDto, actorUserId: string): Promise<BulkRemoveResponse> {
    if (!dto.note || dto.note.trim() === '') {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'bulk-remove requires a note');
    }
    // §BALL-ASC C: el sellado no tiene versiones.
    const versionKey = dto.versionKey ?? null;
    if (versionKey != null && dto.productType === 'sealed') {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'versionKey does not apply to sealed products', { field: 'versionKey' });
    }
    const quantity = dto.quantity;
    const reason = dto.reason as AdjustmentReason;
    const toStatus: InventoryStatus =
      dto.reason === 'perdida' ? 'lost' : dto.reason === 'danada' ? 'damaged' : 'withdrawn';

    // Fast-path replay: si el batchKey YA está persistido (committed) con su resultado, se repite la
    // respuesta original SIN re-bajar (mismo criterio que adjustFound; cierra el «encogimiento fantasma»).
    if (dto.batchKey) {
      const existing = await this.prisma.inventoryBatch.findUnique({
        where: { id: dto.batchKey },
      });
      if (existing) return this.replayBulkRemove(existing);
    }

    const where: Prisma.InventoryItemWhereInput = {
      cardId: dto.cardId,
      finish: dto.finish,
      ownerType: 'platform',
      status: { in: [...ADJUSTABLE_ORIGIN_STATUSES] },
    };
    if (dto.productType) where.productType = dto.productType;
    if (dto.rawCondition) where.rawCondition = dto.rawCondition;
    if (dto.sealedCondition) where.sealedCondition = dto.sealedCondition;

    try {
      return await this.prisma.$transaction(async (tx) => {
        // v1.35 — claim atómico del batchKey PRIMERO (guardia de concurrencia, patrón adjustFound). Un
        // fallo posterior (INSUFFICIENT_STOCK / TOCTOU) hace rollback de este claim junto con todo lo
        // demás → un reintento con la misma key vuelve a intentar limpio.
        if (dto.batchKey) {
          await tx.inventoryBatch.create({
            data: {
              id: dto.batchKey,
              actorUserId,
              kind: 'bulk_remove',
              requested: quantity,
              createdItems: 0,
              failedLines: 0,
              resultJson: {} as unknown as Prisma.InputJsonValue,
            },
          });
        }
        // Se leen TODAS las ajustables de la casilla (orden in_stock→listed / FIFO): la versión se decide en memoria y
        // recién después se toman `quantity`.
        const adjustable = await tx.inventoryItem.findMany({
          where,
          orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
          select: { id: true, folio: true, status: true, language: true, cardProductId: true },
        });
        const pool = await this.pickRemovalVersion(tx, adjustable, versionKey);
        if (pool.length < quantity) {
          throw BusinessException.validation(
            'INSUFFICIENT_STOCK',
            `only ${pool.length} adjustable piece(s) available for (card ${dto.cardId}, finish ${dto.finish}); requested ${quantity}`,
            { available: pool.length, requested: quantity },
          );
        }
        const candidates = pool.slice(0, quantity);
        const ids = candidates.map((c) => c.id);
        // Guardia ATÓMICA (BE-45): transiciona SOLO las piezas que siguen siendo ajustables Y conservan la versión leída
        // (§BALL-ASC: una reclasificación concurrente de idioma/producto no se baja). Un count menor → 422 + rollback.
        const claimed = await tx.inventoryItem.updateMany({
          where: {
            id: { in: ids },
            ownerType: 'platform',
            status: { in: [...ADJUSTABLE_ORIGIN_STATUSES] },
            OR: groupByStoredVersion(candidates),
          },
          data: { status: toStatus },
        });
        if (claimed.count !== ids.length) {
          throw BusinessException.validation(
            'ITEM_NOT_ADJUSTABLE',
            'some pieces are no longer adjustable (concurrent status transition); retry',
            { claimed: claimed.count, requested: quantity },
          );
        }
        const inventoryItemIds: string[] = [];
        const folios: string[] = [];
        const adjustmentIds: string[] = [];
        for (const c of candidates) {
          await tx.inventoryMovement.create({
            data: {
              itemId: c.id,
              fromStatus: c.status,
              toStatus,
              reason: MovementReason.adjustment,
              actorUserId,
              note: dto.note,
            },
          });
          const adj = await tx.inventoryAdjustment.create({
            data: {
              inventoryItemId: c.id,
              reason,
              fromStatus: c.status,
              toStatus,
              actorUserId,
              note: dto.note,
            },
          });
          inventoryItemIds.push(c.id);
          folios.push(c.folio);
          adjustmentIds.push(adj.id);
        }
        const out: BulkRemoveResponse = {
          ...(dto.batchKey ? { batchKey: dto.batchKey } : {}),
          idempotentReplay: false,
          removed: ids.length,
          requested: quantity,
          reason,
          toStatus,
          inventoryItemIds,
          folios,
          adjustmentIds,
        };
        // Finaliza el claim con la respuesta ORIGINAL (fuente del replay idempotente).
        if (dto.batchKey) {
          await tx.inventoryBatch.update({
            where: { id: dto.batchKey },
            data: {
              createdItems: inventoryItemIds.length,
              resultJson: out as unknown as Prisma.InputJsonValue,
            },
          });
        }
        return out;
      });
    } catch (e) {
      // P2002 en el claim = otra corrida ganó la carrera por este batchKey → replay (no re-baja).
      if (dto.batchKey && (e as { code?: string })?.code === 'P2002') {
        const winner = await this.prisma.inventoryBatch.findUnique({
          where: { id: dto.batchKey },
        });
        if (winner) return this.replayBulkRemove(winner);
        // Carrera extrema (la ganadora aún no commitea su claim visible): pide reintento.
        throw BusinessException.conflict('CONFLICT', 'bulk-remove is being processed; retry');
      }
      throw e;
    }
  }

  /**
   * §BALL-ASC C — de las piezas ajustables de la casilla, las de LA versión pedida. Sin `versionKey`: todas si hay una sola
   * clave; con varias → 422 VERSION_CHOICE_REQUIRED (se lanza dentro de la transacción: nada se escribe).
   */
  private async pickRemovalVersion<T extends { language: CardLanguage; cardProductId: number | null }>(
    tx: Prisma.TransactionClient,
    pieces: readonly T[],
    versionKey: string | null,
  ): Promise<T[]> {
    const stamps = await this.pricing.findStampedProducts(pieces.map((p) => p.cardProductId), tx);
    const byKey = new Map<string, { version: VersionDTO; pieces: T[] }>();
    for (const piece of pieces) {
      const version = versionDtoOf(pieceVersionOf(piece, stamps));
      const group = byKey.get(version.key) ?? { version, pieces: [] };
      group.pieces.push(piece);
      byKey.set(version.key, group);
    }
    if (versionKey != null) return byKey.get(versionKey)?.pieces ?? [];
    if (byKey.size > 1) {
      const versions = [...byKey.values()]
        .sort((a, b) => LANGUAGE_ORDER[a.version.language] - LANGUAGE_ORDER[b.version.language] || a.version.key.localeCompare(b.version.key))
        .map((g) => ({ version: g.version, available: g.pieces.length }));
      throw BusinessException.validation('VERSION_CHOICE_REQUIRED', 'Several versions in stock: choose one (versionKey)', { versions });
    }
    return [...pieces];
  }

  /** Reconstruye la respuesta idempotente de la baja rápida desde el InventoryBatch persistido. */
  private replayBulkRemove(existing: { resultJson: unknown }): BulkRemoveResponse {
    const stored = existing.resultJson as BulkRemoveResponse;
    return { ...stored, idempotentReplay: true };
  }

  // ---------------- P-31 §export — inventario a .xlsx ----------------

  /**
   * P-31 — genera un .xlsx del inventario de PLATAFORMA (una fila por PIEZA/folio; el modelo es
   * folio-por-pieza, así el operador ve cada copia con su ubicación/costo/cert). Filtros OPCIONALES:
   * `setId` (id LOCAL del CardSet) y `productType`. Devuelve un Buffer que el controller manda con
   * cabeceras de descarga.
   *
   * Money-safe: exporta el DATO TAL CUAL, sin inventar ni recalcular. Sin precio → celda VACÍA (nunca
   * 0). Definición de las columnas de dinero (todo STORED, sin derivar):
   *  - «Precio mercado» = `PriceReference` de la variante del item (mercado del día, MXN al FX vivo).
   *  - «Precio compra»  = override de COMPRA manual (`VariantPriceOverride.buyOverrideCents`, M-30);
   *     NO recomputa la regla del cotizador por rareza (eso sería inventar). Vacío si no hay override.
   *  - «Precio venta antes de IVA» (col 17, escala `L`) = precio manual POR PIEZA (`listPriceCents`) ó, en su
   *     defecto, el override de VENTA de la variante (`sellOverrideCents`, también escala `L`: el checkout lo
   *     trata como `listPriceCents` y deriva `P` de él). NO deriva mercado×markup. Vacío si ninguno, y VACÍO
   *     cuando manda el precio del producto (v1.83.2, §M11-SP.13.4), aunque la pieza tenga legado sombreado.
   *  - «Precio del producto con IVA» (col 18, escala `P`) = `SealedProduct.ownerDisplayPriceCents` tal cual lo
   *     tecleó el dueño, solo cuando `manualSaleOf(...).origin = 'product'`. Vacío en otro caso.
   * ⛔ Cero lecturas de diales: ninguna columna se deriva.
   */
  /**
   * La llave del override M-30 (compra/venta) de una pieza del export: su `variantKey` raw/graduada (la llave de COLA, que para
   * raw/graduada ES la de variante; `variantKey`, P-30 H2). Sellado ⇒ `null`: no existe fila M-30 de sellado
   * (`variant-controls.service.ts` acota el write a raw/graded). Graduada sin slab ⇒ `null`. ⛔ No valúa: el valor es de la puerta.
   */
  private exportOverrideKeyOf(it: { cardId: string; productType: ProductType; finish: Finish; rawCondition: string | null; gradingCompany: string | null; gradeValue: string | null }): string | null {
    if (it.productType === 'sealed') return null;
    const gradeKey = this.pricing.tryGradeKeyFor(it);
    return gradeKey == null ? null : variantKey({ cardId: it.cardId, productType: it.productType, gradeKey, finish: it.finish });
  }

  async exportInventoryXlsx(filters: {
    setId?: string;
    productType?: ProductType;
  }): Promise<Buffer> {
    const where: Prisma.InventoryItemWhereInput = { ownerType: 'platform' };
    if (filters.productType) where.productType = filters.productType;
    if (filters.setId) {
      // H7 (deuda saldada, v1.36): validar el filtro `setId` — un id inexistente devolvía un export
      // VACÍO en silencio (UX inconsistente con publishAll/bulk-ops, que responden 400). Ahora un
      // `setId` desconocido → 400 VALIDATION_ERROR (paridad de validación de filtros).
      const set = await this.prisma.cardSet.findUnique({
        where: { id: filters.setId },
        select: { id: true },
      });
      if (!set) {
        throw BusinessException.badRequest('VALIDATION_ERROR', `unknown setId '${filters.setId}'`, {
          setId: filters.setId,
        });
      }
      where.card = { setId: filters.setId };
    }

    const items = await this.prisma.inventoryItem.findMany({
      where,
      include: { card: { include: { set: true } }, location: true, ...SEALED_SALE_PRICE_INCLUDE },
      orderBy: [{ card: { setId: 'asc' } }, { folio: 'asc' }],
    });

    // ⭐ v1.80.2.2 (API_CONTRACT §M2-SK SK-5, errata «séptimo lector», ancla `M2-SK-5-7`) / 💰 v1.116.4⟨ids⟩ (`IDS-PAT`,
    // D-IDS-R; MONEY) — el export es un LECTOR DE PATRIMONIO: «Precio mercado MXN» sale de la puerta única, UNA llamada, la misma
    // que la bóveda y `inventory-value` (SK-5 para (inglés, sin liga) con el gate del dial del sellado; la versión; promo/Deck
    // Exclusive ⇒ vacía, D-IDS-S). `pending` ⇒ la columna sale VACÍA, que es la verdad (⛔ jamás la fila de COLA `'sealed'`).
    if (!this.patrimony) throw new Error('InventoryService: PatrimonyValuationService no inyectada (IDS-PAT): el export no valúa por otro camino.');
    const values = await this.patrimony.valuePieces(items);

    // Overrides M-30 (compra/venta) EN LOTE por la MISMA llave de variante que las referencias
    // (`variantKey`, P-30 H2: prohibida la interpolación a mano). Por lectura no existe fila M-30 con
    // `productType:'sealed'` (`variant-controls.service.ts:123` acota el write a raw/graded).
    const cardIds = [...new Set(items.map((it) => it.cardId))];
    const overrides = cardIds.length
      ? await this.prisma.variantPriceOverride.findMany({ where: { cardId: { in: cardIds } } })
      : [];
    const ovByKey = new Map<string, VariantPriceOverride>();
    for (const o of overrides) {
      ovByKey.set(variantKey(o), o);
    }

    // 💰 v1.116⟨ids⟩ (§IDS.4): la versión de cada pieza (columnas 19 «Idioma» y 20 «Liga»).
    const exportStamps = items.some((i) => i.cardProductId != null)
      ? await this.pricing.findStampedProducts(items.map((i) => i.cardProductId))
      : new Map<number, StampRef>();
    const workbook = new ExcelJS.Workbook();
    // Marca visible = 'TCG HUNT' (DESIGN_SYSTEM §17.4: mayúsculas, con espacio; dominio tcghunt.mx).
    // Esto SALE del sistema: es el autor que ve cualquiera en las propiedades del .xlsx, así que va
    // la marca comercial, no el nombre interno. 'tcg-vault-mx' / 'TCG Vault MX' es el nombre del
    // repo/proyecto y §17.4 es explícito en que el nombre interno NO cambia con el rebrand.
    // Por qué estuvo al revés: H8 (v1.36) invirtió esta línea a 'TCG Vault MX' citando PROJECT.md,
    // que tenía mal la marca; el humano lo confirmó («somos TCGHUNT.mx») y PROJECT.md se corrigió.
    // La fuente de verdad de la marca es DESIGN_SYSTEM §17.4, no el nombre del repo. No invertir.
    workbook.creator = 'TCG HUNT';
    workbook.created = new Date();
    const sheet = workbook.addWorksheet('Inventario');
    sheet.columns = INVENTORY_EXPORT_COLUMNS.map((c) => ({
      header: c.header,
      key: c.key,
      width: c.width,
    }));
    sheet.getRow(1).font = { bold: true };

    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx];
      // v1.53 (§4.40.4b): sin clave no hay override que casar (graduada sin slab ⇒ columnas vacías, no un PSA 10). La COLUMNA
      // `finish` de abajo sigue siendo la de la pieza.
      const ovKey = this.exportOverrideKeyOf(it);
      const ov = ovKey == null ? undefined : ovByKey.get(ovKey);
      const version = pieceVersionOf(it, exportStamps);
      const value = values.get(it.id);
      const marketCents = value?.status === 'priced' ? (value.referenceMxnCents ?? null) : null;
      const buyCents = ov?.buyOverrideCents ?? null;
      // H-1 (E5-bis): con `??`, un `listPriceCents = 0` ENMASCARABA el `sellOverrideCents` de la
      // variante y el reporte enseñaba $0 donde el sistema cobra el override. Misma precedencia, con
      // «presente ⇔ > 0».
      // 💰 v1.83.2 (§M11-SP.13.4): el predicado único decide la COLUMNA, no una conversión. Producto ⇒ su `P`
      // en la 18 y la 17 vacía (el legado sombreado no se cobra, no se exporta); si no ⇒ pieza > override de
      // variante en la 17 (escala `L`) y la 18 vacía.
      const manual = manualSaleOf(it);
      const sellCents =
        manual?.origin === 'product'
          ? null
          : firstPresentAmount(manual?.origin === 'piece' ? manual.listCents : null, ov?.sellOverrideCents);
      const productDisplayCents = manual?.origin === 'product' ? manual.displayCents : null;
      sheet.addRow({
        folio: it.folio,
        card: it.card?.name ?? '',
        set: it.card?.set?.name ?? '',
        number: it.card?.number ?? '',
        rarity: it.card?.rarity ?? '',
        productType: it.productType,
        finish: it.finish,
        condition: this.exportCondition(it),
        certNumber: it.certNumber ?? '',
        quantity: 1,
        status: it.status,
        location: it.location?.label ?? '',
        origin: it.acquisitionType,
        costMxn: this.centsToMxn(it.acquisitionCostCents),
        marketMxn: this.centsToMxn(marketCents),
        buyMxn: this.centsToMxn(buyCents),
        sellMxn: this.centsToMxn(sellCents),
        productDisplayMxn: this.centsToMxn(productDisplayCents),
        language: EXPORT_LANGUAGE_TEXT[version.language],
        stamp: version.stamp ? (version.stamp.pattern ? version.stamp.pattern.label : EXPORT_STAMP_TEXT[version.stamp.type]) : '',
      });
    }

    // exceljs devuelve un ArrayBuffer-like; normalizamos a Buffer para res.send.
    const out = await workbook.xlsx.writeBuffer();
    return Buffer.from(out as ArrayBuffer);
  }

  /** Condición legible por tipo: raw→rawCondition, sealed→sealedCondition, graded→empresa+grado. */
  private exportCondition(it: {
    productType: ProductType;
    rawCondition: string | null;
    sealedCondition: string | null;
    gradingCompany: string | null;
    gradeValue: string | null;
  }): string {
    if (it.productType === 'raw') return it.rawCondition ?? '';
    if (it.productType === 'sealed') return it.sealedCondition ?? '';
    if (it.productType === 'graded') {
      return [it.gradingCompany, it.gradeValue].filter(Boolean).join(' ');
    }
    return '';
  }

  /** Cents → número MXN (2 decimales) o `null` para celda VACÍA (money-safe: sin precio ≠ 0). */
  private centsToMxn(cents: number | null | undefined): number | null {
    if (cents == null) return null;
    return Math.round(cents) / 100;
  }

  // ---------------- Locations ----------------

  async listLocations() {
    const rows = await this.prisma.vaultLocation.findMany({ orderBy: { label: 'asc' } });
    return { data: rows.map(toVaultLocationDTO) }; // S49-R4
  }

  async createLocation(dto: CreateLocationDto) {
    const label = `${dto.box}-${dto.row}-${dto.slot}`;
    // S49-R4: proyectado.
    return toVaultLocationDTO(await this.prisma.vaultLocation.create({ data: { ...dto, label } }));
  }
}
