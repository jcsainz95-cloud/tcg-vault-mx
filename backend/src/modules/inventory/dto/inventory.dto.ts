import {
  Allow,
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  NotEquals,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

/** Recorta espacios ANTES de validar, para que la cota de longitud se aplique TRAS trim. */
const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
import {
  AcquisitionType,
  CardLanguage,
  Finish,
  GradingCompany,
  ProductType,
  RawCondition,
  SealedCondition,
  SealedGroupKind,
  SealedSubtype,
  StampType,
} from '@prisma/client';
// v2.1.8: las listas de valores se DERIVAN del schema (una sola declaración, `common/enum-values.ts`).
import {
  ACQUISITION_TYPE_VALUES,
  CARD_LANGUAGE_VALUES,
  FINISH_VALUES,
  GRADING_COMPANY_VALUES,
  PRODUCT_TYPE_VALUES,
  SEALED_CONDITION_VALUES,
  SEALED_GROUP_KIND_VALUES,
  SEALED_SUBTYPE_VALUES,
} from '../../../common/enum-values';
// v2.1.9 (D4, §4.37): `RawCondition` es CLASE R — NO se deriva del schema. «Raw = solo NM» es
// decisión de PROJECT §H (LOCKED), no un reflejo de la BD; derivarla BORRA la regla el día que el
// enum crezca. Ver `common/business-rules.ts` para el porqué completo.
import { ACCEPTED_RAW_CONDITIONS } from '../../../common/business-rules';

/**
 * SEC-N3 (BE-34/WS-E) — tope de `qty` del alta por lote. `nextFolios` expande a
 * `generate_series(1, qty)`; sin tope, un `vault_operator` podría mandar un `qty` gigante y
 * hacer DoS de BD. 500 piezas por línea es holgado para bulk raw/sellado real.
 */
export const MAX_BATCH_QTY = 500;

/**
 * SEC-N3 (B-3/WS-E) — tope sano de dinero manual (`listPriceCents`) en centavos MXN. El dinero
 * vive en Int 32-bit (< 2^31 = 2_147_483_647); 100_000_000¢ = MX$1,000,000 por pieza deja mucho
 * margen para el slab más caro y evita overflow/valores absurdos manipulados desde el DTO.
 */
export const MAX_LIST_PRICE_CENTS = 100_000_000;

/**
 * H-1 en la ESCRITURA (v2.1.4, §4.36.6 / E5-bis) — «cinturón y tirantes».
 *
 * Todo `listPriceCents` aceptado por un write es **entero `> 0`** (`@Min(1)`): así el estado
 * prohibido **no se puede crear**. `null`/ausente sigue siendo válido y significa «sin override».
 *
 * La lectura NO se relaja por eso: los seis seams tratan `<= 0` como AUSENTE de todos modos
 * (`hasManualPrice`), porque las filas que preceden a esta validación ya están en la base. Una sola
 * de las dos puntas no basta — el hueco D5 nació precisamente de confiar en la otra.
 */

/**
 * M-2 (SEC) — tope de política del % de aportación en especie. Sin `@Max`, un `vault_operator`
 * podía inflar arbitrariamente el costo de aportación (costo = referencia × pct/100) desde el DTO.
 * 100% (costo = referencia del día) es el techo de negocio para la aportación del dueño.
 */
export const MAX_APORTACION_PCT = 100;

export class CreateItemDto {
  // v1.39 (P-38): OPCIONAL — REQUERIDO para raw/graded y sealed SIN sealedProductId; con
  // sealedProductId el backend lo DERIVA (ancla del set). Ausente donde se requiere → 422 en el servicio.
  @IsOptional() @IsString() cardId?: string;
  @IsIn(PRODUCT_TYPE_VALUES) productType!: ProductType;
  // PROJECT §H (LOCKED): el raw se opera ÚNICAMENTE en NM — se ELIMINAN LP/MP/HP/DMG. Lista de
  // CLASE R (§4.37): literal a propósito. NO la derives de `RawCondition`: hoy daría lo mismo, pero el
  // día que el schema gane `LP` se publicarían cartas no-NM sin que nadie lo decidiera.
  @IsOptional() @IsIn(ACCEPTED_RAW_CONDITIONS) rawCondition?: RawCondition;
  // v1.6-finish: acabado de la copia física (default normal). Validado contra
  // card.availableFinishes (SEC-A1); graded/sealed se fuerzan a normal en el servicio.
  @IsOptional() @IsIn(FINISH_VALUES)
  finish?: Finish;
  // v1.1: subtipo del sellado (solo productType=sealed).
  @IsOptional() @IsIn(SEALED_SUBTYPE_VALUES) sealedSubtype?: SealedSubtype;
  // v1.23-sealed-sales: condición del sellado (solo productType=sealed; default mint en el servicio).
  @IsOptional() @IsIn(SEALED_CONDITION_VALUES) sealedCondition?: SealedCondition;
  @IsOptional() @IsIn(GRADING_COMPANY_VALUES) gradingCompany?: GradingCompany;
  @IsOptional() @IsString() gradeValue?: string;
  // v1.2 (M-12): nº de certificado PSA/CGC. Requerido para publicar una gradeada.
  @IsOptional() @IsString() certNumber?: string;
  @IsOptional() @IsString() locationId?: string;
  // v1.2 (M-13): sin fotos de producto (frontPhotoKey/backPhotoKey/extraPhotoKeys eliminados).
  @IsIn(ACQUISITION_TYPE_VALUES) acquisitionType!: AcquisitionType;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_APORTACION_PCT) acquisitionPct?: number;
  // SEC N-2 (money-safe): `@Max` = MISMA cota que el dinero manual (`MAX_LIST_PRICE_CENTS`,
  // MX$1,000,000/pieza). Sin ella un `vault_operator` podía inyectar un costo cercano a Int32 y
  // desbordar los agregados de P&L (costo × qty). `@Min(0)` se mantiene: un costo 0 es legítimo
  // (promo/regalo), a diferencia de un precio de venta.
  // ⭐ §PISO-COSTO F0b: con `acquisitionType='compra'` el costo es OBLIGATORIO (entero ≥ 0; `0` explícito = regalo/promo). La regla
  // vive en el servicio (`resolveCreation`) para responder `422 ACQUISITION_COST_REQUIRED` y no un 400 genérico del pipe.
  @IsOptional() @IsInt() @Min(0) @Max(MAX_LIST_PRICE_CENTS) acquisitionCostCents?: number;
  // v1.1: precio manual MXN. Obligatorio para PUBLICAR el sellado (sin él no aparece en Compra).
  @IsOptional() @IsInt() @Min(1) @Max(MAX_LIST_PRICE_CENTS) listPriceCents?: number;
  @IsOptional() @IsString() sourceSellRequestItemId?: string;
  // v1.36-sealed-alta (M-37, P-35): 4 campos ADITIVOS SOLO para productType='sealed' (ignorados en
  // raw/graded). `tcgplayerProductId`+`tcgplayerGroupId` = mapeo TCGCSV; se fijan JUNTOS (uno sin el
  // otro → 422 VALIDATION_ERROR en el servicio); presentes ⇒ la pieza NACE MAPEADA (valúa la
  // aportación de inmediato por `sealed:tcg:<productId>`). `sealedImageUrl`/`sealedProductName` =
  // imagen/nombre de la API; el servicio VALIDA la imagen contra el host allowlist antes de persistir.
  @IsOptional() @IsInt() @Min(1) tcgplayerProductId?: number;
  @IsOptional() @IsInt() @Min(1) tcgplayerGroupId?: number;
  @IsOptional() @IsString() sealedImageUrl?: string;
  @IsOptional() @IsString() sealedProductName?: string;
  // v1.39-sealed-product-module (M-39, P-38): IDENTIDAD del sellado (FK → SealedProduct). RECOMENDADO;
  // sustituye a los 4 campos M-37 sueltos (DEPRECADOS si viene sealedProductId). El backend DERIVA
  // cardId ancla + mapeo + imagen/nombre/subtipo desde el SealedProduct (el cliente NO manda identidad).
  @IsOptional() @IsString() sealedProductId?: string;
  // v1.39 (P-38) + v1.39.1: fallback MANUAL money-safe del mercado (MXN centavos). Solo sellado; SOLO
  // cuando el mercado resuelto es null; `>0` (≤0 → 422 VALIDATION_ERROR en el servicio); AUDITADO. No
  // @Min aquí a propósito: ≤0 debe llegar al servicio para el 422 de negocio (no un 400 del pipe).
  @IsOptional() @IsInt() @Max(MAX_LIST_PRICE_CENTS) manualMarketMxnCents?: number;
  // v1.116⟨ids⟩ (API_CONTRACT §IDS.4): idioma de la pieza (default `en`) y versión de liga por su producto (`tcgplayerProductId`
  // de un `CardProduct` `stamped` de la carta). Versión no default: solo raw y sin `listPriceCents` (422).
  @IsOptional() @IsIn(CARD_LANGUAGE_VALUES) language?: CardLanguage;
  // §ALTA-LIGA-2: negativo ⇒ versión de liga MANUAL (secuencia `manual_product_id_seq`); 0 nunca existe. El servicio valida que sea de ESTA carta.
  @IsOptional() @IsInt() @Min(-2_147_483_648) @Max(2_147_483_647) @NotEquals(0) cardProductId?: number;
  // §BALL (API_CONTRACT_BALL §4): patrón de reverse (`poke_ball`…). AUSENTE ⇒ el servidor exige elegir si la carta tiene patrones y el acabado es reverse
  // (422 PATTERN_CHOICE_REQUIRED); `null` explícito = «Reverse normal». Pieza con patrón ⇒ `finish='reverse_holo'`.
  @IsOptional() @IsString() @Matches(/^[a-z][a-z0-9_]{0,39}$/) pattern?: string | null;
}

export class UpdateItemDto {
  // v1.2 (M-13): sin fotos de producto. v1.2 (M-12): certNumber editable.
  @IsOptional() @IsString() certNumber?: string;
  @IsOptional() @IsIn(SEALED_SUBTYPE_VALUES) sealedSubtype?: SealedSubtype;
  @IsOptional() @IsString() gradeValue?: string;
  /**
   * v1.53 (ADITIVO, §4.40.5b · API_CONTRACT §M1 · §9 **D-BG-4**) — **la empresa graduadora, que
   * faltaba.** Hasta v1.52 el `PATCH` aceptaba `gradeValue` y `certNumber` pero **no** la empresa, de
   * modo que una pieza `productType='graded'` con `gradingCompany` nula era **incorregible por la vía
   * normal**. Y esas piezas existen: las crea la conversión de buylist (`convertToInventory`), que no
   * tiene de dónde sacar la identidad del slab (§9 D-BG-3).
   *
   * Con la retirada del default `graded:PSA:10` (§4.40.4) esas piezas pasan a valuarse **`pending`**
   * —que es la verdad— y este campo es lo que permite repararlas con el slab físico en la mano.
   * **No cambia ningún precio por sí mismo**: al completar la identidad, la pieza pasa a resolver la
   * referencia del grado **que realmente es**.
   *
   * Sólo aplica a `productType='graded'`; el servicio lo IGNORA en `raw`/`sealed`.
   */
  @IsOptional() @IsIn(GRADING_COMPANY_VALUES) gradingCompany?: GradingCompany;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_LIST_PRICE_CENTS) listPriceCents?: number;
  @IsOptional() @IsIn(['in_stock', 'listed']) status?: 'in_stock' | 'listed';
  // v1.116⟨ids⟩ (API_CONTRACT §IDS.4): corrección del idioma de la pieza (solo `in_stock | listed`) ⇒ `manual_price`.
  @IsOptional() @IsIn(CARD_LANGUAGE_VALUES) language?: CardLanguage;
  /**
   * ⛔ PT-IDS-8 (pentester, pase `db202174`) — NO es campo del `PATCH` (I-7: `cardProductId` no se reescribe tras el alta,
   * D-IDS-8). Se declara SOLO para poder RECHAZARLO: sin `@Allow` el pipe global (`whitelist` sin `forbidNonWhitelisted`)
   * lo borraba en silencio y el operador recibía `200` creyendo que había corregido la liga. Con valor (número, `null` o
   * lo que sea) ⇒ `422 VALIDATION_ERROR {field:'cardProductId'}` en `updateItem`, antes de escribir nada (mismo patrón que
   * `ingestMaxCardsPerRun` en `graded-estimates.controller.ts`).
   */
  @Allow() cardProductId?: unknown;
}

export class MoveItemDto {
  @IsString() toLocationId!: string;
  @IsOptional() @IsString() note?: string;
}

export class MarkItemDto {
  @IsIn(['lost', 'damaged']) mark!: 'lost' | 'damaged';
  @IsString() note!: string;
}

export class CreateLocationDto {
  @IsIn(['platform_stock', 'customer_custody']) zone!: 'platform_stock' | 'customer_custody';
  @IsString() box!: string;
  @IsString() row!: string;
  @IsString() slot!: string;
}

// ===== v1.16-master-set (§4.17b) — alta por LOTE =====

/**
 * Una línea del alta por lote. MISMOS campos que POST /admin/inventory/items + `qty` (default 1),
 * atajo que expande a N InventoryItem (N folios) para bulk raw/sellado; graded → qty forzado a 1
 * (cada slab es único por certNumber). API_CONTRACT §DTOs (BatchInventoryItemInput).
 */
export class BatchInventoryItemInput {
  // v1.39 (P-38): OPCIONAL — el backend deriva la ancla del set cuando viene `sealedProductId`.
  @IsOptional() @IsString() cardId?: string;
  @IsIn(PRODUCT_TYPE_VALUES) productType!: ProductType;
  @IsOptional() @IsIn(ACCEPTED_RAW_CONDITIONS) rawCondition?: RawCondition;
  @IsOptional() @IsIn(FINISH_VALUES)
  finish?: Finish;
  @IsOptional() @IsIn(SEALED_SUBTYPE_VALUES) sealedSubtype?: SealedSubtype;
  // v1.23-sealed-sales: condición del sellado (default mint en el servicio); solo productType=sealed.
  @IsOptional() @IsIn(SEALED_CONDITION_VALUES) sealedCondition?: SealedCondition;
  @IsOptional() @IsIn(GRADING_COMPANY_VALUES) gradingCompany?: GradingCompany;
  @IsOptional() @IsString() gradeValue?: string;
  @IsOptional() @IsString() certNumber?: string;
  @IsOptional() @IsString() locationId?: string;
  // §FOTO: en una línea `source:'photo'` el tipo de adquisición lo fija el servidor (`compra`); el cliente no lo manda.
  @ValidateIf((o: BatchInventoryItemInput) => o.source !== 'photo') @IsIn(ACQUISITION_TYPE_VALUES) acquisitionType!: AcquisitionType;
  /** §FOTO FT-8/FT-23: `'photo'` = alta por foto (costo = 70 % del mercado calculado en el servidor; `acquisitionCostCents` solo lo respeta el súper-admin). */
  @IsOptional() @IsIn(['photo']) source?: 'photo';
  /** §FOTO FT-23: el súper-admin acepta un costo por encima del mercado (si no, 400 `COST_ABOVE_MARKET`). */
  @IsOptional() @IsBoolean() confirmAboveMarket?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_APORTACION_PCT) acquisitionPct?: number;
  // BLOQ-1 (fix regresión E2E DINERO): MISMAS reglas que CreateItemDto.acquisitionCostCents
  // (opcional, entero, @Min(0)). Un COSTO 0 es legítimo (promo/regalo), a diferencia de un precio
  // de venta; por eso @Min(0) y no @Min(1). Faltaba aquí → con ValidationPipe({whitelist:true}) el
  // acquisitionCostCents del cliente se borraba en silencio y toda pieza de lote nacía con costo NULL.
  // SEC N-2 (money-safe): `@Max` = MAX_LIST_PRICE_CENTS (paridad con CreateItemDto) — evita el overflow
  // de P&L (costo × qty) por un costo cercano a Int32 inyectado desde el DTO. `@Min(0)` intacto.
  // ⭐ §PISO-COSTO F0b: con `acquisitionType='compra'` el costo es OBLIGATORIO (entero ≥ 0; `0` explícito = regalo/promo). La regla
  // vive en el servicio (`resolveCreation`) para responder `422 ACQUISITION_COST_REQUIRED` y no un 400 genérico del pipe.
  @IsOptional() @IsInt() @Min(0) @Max(MAX_LIST_PRICE_CENTS) acquisitionCostCents?: number;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_LIST_PRICE_CENTS) listPriceCents?: number;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_BATCH_QTY) qty?: number;
  // v1.36-sealed-alta (M-37, P-35): 4 campos ADITIVOS SOLO para productType='sealed' (ignorados en
  // raw/graded). Ver notas en CreateItemDto. Vienen del SealedCatalogProductDTO que el operador eligió.
  @IsOptional() @IsInt() @Min(1) tcgplayerProductId?: number;
  @IsOptional() @IsInt() @Min(1) tcgplayerGroupId?: number;
  @IsOptional() @IsString() sealedImageUrl?: string;
  @IsOptional() @IsString() sealedProductName?: string;
  // v1.39-sealed-product-module (M-39, P-38): IDENTIDAD (recomendado) + fallback manual money-safe.
  @IsOptional() @IsString() sealedProductId?: string;
  @IsOptional() @IsInt() @Max(MAX_LIST_PRICE_CENTS) manualMarketMxnCents?: number;
  // v1.116⟨ids⟩ (API_CONTRACT §IDS.4): idioma de la pieza (default `en`) y versión de liga por su producto (`tcgplayerProductId`
  // de un `CardProduct` `stamped` de la carta). Versión no default: solo raw y sin `listPriceCents` (422).
  @IsOptional() @IsIn(CARD_LANGUAGE_VALUES) language?: CardLanguage;
  // §ALTA-LIGA-2: negativo ⇒ versión de liga MANUAL (secuencia `manual_product_id_seq`); 0 nunca existe. El servicio valida que sea de ESTA carta.
  @IsOptional() @IsInt() @Min(-2_147_483_648) @Max(2_147_483_647) @NotEquals(0) cardProductId?: number;
  // §BALL: ver `CreateItemDto.pattern`.
  @IsOptional() @IsString() @Matches(/^[a-z][a-z0-9_]{0,39}$/) pattern?: string | null;
}

export class BatchCreateInventoryRequest {
  @IsString() batchKey!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => BatchInventoryItemInput)
  items!: BatchInventoryItemInput[];
  // §ALTA-LOTE AL-30: la página nueva PIDE el 409 cuando la llave llega con otro cuerpo (sin foto). `null` u otro valor ⇒ 400.
  @ValidateIf((_o, v) => v !== undefined) @IsIn(['reject']) onBodyMismatch?: 'reject';
}

/** §ALTA-LOTE (AL-17): la consulta para revisar el lote. Solo lectura. */
export class BatchPreviewRequest {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  cardIds!: string[];
  @IsIn(['full', 'stock']) detail!: 'full' | 'stock';
}

// ===== v1.16-master-set (§4.17b) — publicar por LOTE =====

export class BulkPublishLineInput {
  @IsString() inventoryItemId!: string;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_LIST_PRICE_CENTS) listPriceCents?: number;
}

export class BulkPublishRequest {
  @IsOptional() @IsString() batchKey?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => BulkPublishLineInput)
  items!: BulkPublishLineInput[];
  // v1.26 (P-7 ⑤, §M1 / §4.24e): refresca la `PriceReference` con un fetch FRESCO on-demand por carta
  // ANTES de resolver el precio (sobre inventario UNPUBLISHED `in_stock`), para publicar con la
  // referencia recién traída y NO la almacenada stale. Hereda el gate ④: sin precio tras el refresh →
  // escala pendiente, NO publica. Money-touching (gate de seguridad posterior); respeta la cuota diaria.
  @IsOptional() @IsBoolean() repriceFresh?: boolean;
}

// ===== v1.28 (P-19, §4.26c) — publicar TODO (POST /admin/inventory/publish-all) =====

/**
 * PublishAllRequest (API_CONTRACT §M1 v1.28). Selección SERVER-SIDE (piezas `ownerType=platform` +
 * `status=in_stock` ± filtros) — a diferencia de `bulk-publish` NO recibe lista de ids ni capa la
 * selección (procesa por chunks). `productType` se valida contra el enum (400 VALIDATION_ERROR);
 * `setId` = id LOCAL del CardSet (inexistente → 400, filtro inválido). `batchKey` = idempotencia
 * vía `InventoryBatch` (`kind='publish_all'`; replay ⇒ resultado guardado + `idempotentReplay`).
 */
export class PublishAllRequestDto {
  @IsOptional() @IsString() batchKey?: string;
  @IsOptional() @IsString() setId?: string;
  @IsOptional() @IsIn(PRODUCT_TYPE_VALUES) productType?: ProductType;
}

// ===== v1.20-master-set-everywhere (§4.20e) — ajuste por levantamiento físico =====

/**
 * Pieza "encontrada" del ajuste: MISMOS campos que `BatchInventoryItemInput` con UNA excepción
 * documentada (API_CONTRACT §DTOs): `acquisitionType` es OPCIONAL con default
 * `aportacion_en_especie` (lo aplica el servicio). `qty` default 1; graded fuerza 1.
 */
export class AdjustmentFoundItemInput {
  @IsString() cardId!: string;
  @IsIn(PRODUCT_TYPE_VALUES) productType!: ProductType;
  @IsOptional() @IsIn(ACCEPTED_RAW_CONDITIONS) rawCondition?: RawCondition;
  @IsOptional() @IsIn(FINISH_VALUES)
  finish?: Finish;
  @IsOptional() @IsIn(SEALED_SUBTYPE_VALUES) sealedSubtype?: SealedSubtype;
  // v1.23-sealed-sales: condición del sellado (default mint en el servicio); solo productType=sealed.
  @IsOptional() @IsIn(SEALED_CONDITION_VALUES) sealedCondition?: SealedCondition;
  @IsOptional() @IsIn(GRADING_COMPANY_VALUES) gradingCompany?: GradingCompany;
  @IsOptional() @IsString() gradeValue?: string;
  @IsOptional() @IsString() certNumber?: string;
  @IsOptional() @IsString() locationId?: string;
  @IsOptional() @IsIn(ACQUISITION_TYPE_VALUES)
  acquisitionType?: AcquisitionType;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_APORTACION_PCT) acquisitionPct?: number;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_LIST_PRICE_CENTS) listPriceCents?: number;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_BATCH_QTY) qty?: number;
}

// ===== P-29 — Baja rápida por CANTIDAD (POST /admin/inventory/items/bulk-remove) =====

/**
 * P-29 (baja rápida): da de baja las `quantity` piezas MÁS APROPIADAS de un (cardId, finish
 * [, condición]) de un golpe — el equivalente a «Alta rápida» para RESTAR. Reusa la semántica de
 * baja por-pieza de `POST /admin/inventory/adjustments` (motivos `perdida|danada|error_captura`)
 * pero seleccionando N piezas server-side en vez de operar un `inventoryItemId` concreto.
 *
 * Money-safe: NO inventa ni recalcula precios; solo transiciona el `status` de la pieza (baja de
 * stock por merma/venta manual/corrección) y deja el historial de dinero intacto. La selección solo
 * toca piezas `ownerType=platform` en `{in_stock, listed}` (mismo guardarraíl que el ajuste). Si hay
 * menos piezas que las pedidas → 422 INSUFFICIENT_STOCK y NO se baja ninguna (atómico).
 *
 * v1.35 — `batchKey?` opcional: MISMA idempotencia que `adjustFound` (`InventoryAdjustmentRequest.
 * encontrada`, v1.20.1/BE-47) y `publish-all` (`InventoryBatch` M-21, `kind='bulk_remove'`). Un
 * reintento con la misma key devuelve la respuesta original guardada (`idempotentReplay: true`) SIN
 * re-bajar N piezas — cierra el «encogimiento fantasma» del inventario. Formalizado en API_CONTRACT
 * §M1 (v1.34/v1.35).
 */
export class BulkRemoveRequestDto {
  @IsString() cardId!: string;
  @IsIn(FINISH_VALUES) finish!: Finish;
  @IsInt() @Min(1) @Max(MAX_BATCH_QTY) quantity!: number;
  @IsIn(['perdida', 'danada', 'error_captura']) reason!: 'perdida' | 'danada' | 'error_captura';
  // Obligatoria (paridad con la baja por-pieza `adjustExisting`); `@IsNotEmpty` rechaza el string
  // vacío en el ValidationPipe y el servicio además rechaza blancos (whitespace) → 400. NO es opcional.
  @IsString() @IsNotEmpty() note!: string;
  // v1.35 — idempotency key generado por el cliente (anti doble-submit / anti reintento-fantasma tras
  // timeout ambiguo). Persistido en InventoryBatch (kind='bulk_remove'); replay → respuesta original.
  @IsOptional() @IsString() batchKey?: string;
  // §BALL-ASC C: la versión a dar de baja = `InventoryItemDTO.version.key` (`en`, `es`, `en.<productId>`, `en.<code>`).
  @IsOptional() @IsString() @MaxLength(60) versionKey?: string;
  // Filtros OPCIONALES para desambiguar la casilla (cardId, finish, condición) del drawer M1.
  @IsOptional() @IsIn(PRODUCT_TYPE_VALUES) productType?: ProductType;
  @IsOptional() @IsIn(ACCEPTED_RAW_CONDITIONS) rawCondition?: RawCondition;
  @IsOptional() @IsIn(SEALED_CONDITION_VALUES) sealedCondition?: SealedCondition;
}

/**
 * POST /admin/inventory/adjustments (API_CONTRACT §M1 v1.20/v1.20.1). Unión discriminada por `reason`:
 *  - `encontrada` → requiere `item` (crea pieza(s)); `note` opcional; `batchKey?` opcional
 *    (v1.20.1: idempotencia con la MISMA semántica que el alta por lote — replay devuelve la
 *    respuesta original con `idempotentReplay: true`; cierra BE-47).
 *  - `perdida | danada | error_captura` → requieren `inventoryItemId` + `note` (obligatoria);
 *    NO aceptan `batchKey` (su replay cae en 422 ITEM_NOT_ADJUSTABLE — idempotencia natural).
 * La coherencia cruzada (campo requerido/prohibido según reason) la valida el servicio → 400.
 */
export class InventoryAdjustmentRequestDto {
  @IsIn(['encontrada', 'perdida', 'danada', 'error_captura'])
  reason!: 'encontrada' | 'perdida' | 'danada' | 'error_captura';
  @IsOptional() @IsString() inventoryItemId?: string;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsString() batchKey?: string;
  @IsOptional()
  @ValidateNested()
  @Type(() => AdjustmentFoundItemInput)
  item?: AdjustmentFoundItemInput;
}

// ===== v1.39-sealed-product-module (M-39, P-38, §4.34d) — sync + enlace de grupos =====

/**
 * POST /admin/inventory/sealed-products/sync (SealedSyncRequest). Uno de: `setId` (un set) o
 * `all:true` (todos). `groupIds?` = grupos EXTRA (promo/colección) a enlazar+sincronizar. La coherencia
 * cruzada (exactamente uno de setId/all) la valida el servicio → 400. `super_admin`.
 */
export class SealedSyncRequestDto {
  @IsOptional() @IsString() setId?: string;
  @IsOptional() @IsArray() @IsInt({ each: true }) @Min(1, { each: true }) groupIds?: number[];
  @IsOptional() @IsBoolean() all?: boolean;
}

/**
 * POST /admin/inventory/sealed-sets/:setId/groups (SealedSetGroupLinkRequest). Enlaza un grupo TCGCSV
 * EXTRA (promo/colección) al set (1 set → N grupos, §4.34b). `super_admin`.
 */
export class SealedSetGroupLinkRequestDto {
  @IsInt() @Min(1) tcgplayerGroupId!: number;
  /**
   * ⭐ `D-EQ-2` (v1.73) — **la CUARTA copia a mano de `SealedGroupKind`, y la encontró el detector de
   * residuo al derivar las otras tres.** Aquí decía `@IsIn(['set_main','promo_collection'])`.
   *
   * No era un incumplimiento de §0-Q (§0-Q punto 7: los enums del **CUERPO** los gobierna el DTO),
   * pero sí de §4.37: *el enum se enumera en su LÍNEA CANÓNICA y en ningún otro sitio*. Y la
   * pregunta que decide la clase se contesta igual que en el `?origin=` de al lado: si el schema
   * gana un tercer tipo de grupo, **este endpoint debe poder enlazarlo el mismo día** ⇒ clase **E**,
   * se deriva. *(Hoy no ensancha nada — el enum tiene exactamente estos dos valores.)*
   */
  @IsIn(SEALED_GROUP_KIND_VALUES) kind!: SealedGroupKind;
}

/**
 * M11 (§11.1) — `PUT /admin/inventory/sealed-sets/:setId/set-main-group`. Fija/REEMPLAZA el grupo
 * `set_main` del set aunque ya exista (a diferencia de `linkGroup`). `super_admin`, AUDITADO. `reason?`
 * = nota libre del super-admin que viaja al `AuditLog.after` (por qué se mueve de dónde sale el precio).
 *
 * SEC-M11-4 (BAJA/INFO): `reason` viaja al `AuditLog.after` (JSON) y no tenía cota. Es una nota «por qué»
 * del operador ⇒ se acota con el precedente canónico del proyecto para ese tipo de motivo: `@Length(3, 500)`
 * TRAS `trim` (buylist `overrideReason`, `ItemDecisionDto.reason`). Fuera de rango ⇒ 400 vía el
 * `ValidationPipe` global. Sigue OPCIONAL (ausente pasa); NO PII (motivo interno, nunca se expone en UI).
 */
export class SetMainGroupRequestDto {
  @IsInt() @Min(1) tcgplayerGroupId!: number;
  @IsOptional() @trim() @IsString() @Length(3, 500) reason?: string;
}

/**
 * 💰 v1.83.1 (`API_CONTRACT §M11-SP.12.4`, sustituye el cuerpo de §M11-SP.2) — `PUT
 * /admin/inventory/sealed-products/:sealedProductId/sale-price`.
 *
 * - `displayPriceCents` = **`P`**: lo que paga el cliente por pieza, IVA dentro, el entero que tecleó el dueño
 *   (`1…100_000_000`, la misma cota que `MAX_LIST_PRICE_CENTS` y que el CHECK de `M-71`). ⛔ `null` no existe (volver
 *   al automático está fuera de alcance, §M11-SP.2 «Fuera»).
 * - `expectedDisplayPriceCents` = el precio del dueño que la pantalla mostró (`null` = «no tenía»). **Obligatorio**
 *   (`undefined` ⇒ `400`): es el CAS — *nadie cambia un precio que no vio*.
 * Forma inválida ⇒ `400 VALIDATION_ERROR` por el `ValidationPipe` global (el mismo de los DTO de M1).
 */
export class SetSealedSalePriceDto {
  @IsInt() @Min(1) @Max(MAX_LIST_PRICE_CENTS) displayPriceCents!: number;
  @ValidateIf((o: { expectedDisplayPriceCents?: unknown }) => o.expectedDisplayPriceCents !== null)
  @IsInt()
  @Min(1)
  @Max(MAX_LIST_PRICE_CENTS)
  expectedDisplayPriceCents!: number | null;
}

/** v1.116⟨ids⟩ (API_CONTRACT §IDS.4): `POST /admin/inventory/stamped-candidates/:tcgplayerProductId/attach`. */
export class AttachStampedCandidateDto {
  @IsString() @IsNotEmpty() @MaxLength(64) cardId!: string;
}

/** §ALTA-LIGA-2 (API_CONTRACT_ALTA_LIGA §2): `POST /admin/inventory/cards/:cardId/versions`. La etiqueta se valida en el servicio (`details.field`). */
export class CreateManualVersionDto {
  @IsIn(Object.values(StampType)) stampType!: StampType;
  @IsOptional() @IsString() @MaxLength(200) stampLabel?: string | null;
  @IsIn(FINISH_VALUES) finish!: Finish;
}
