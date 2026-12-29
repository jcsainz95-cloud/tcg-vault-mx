import { isRetainedRow, type RetainedPriceRow } from './providers/tcgcsv-group-match';
import { evidenceEmittedUsd } from './price-evidence-writer';
import { orderFinishes, primaryFinishOf } from '../../common/card-order';
import { FINISH_VALUES } from '../../common/enum-values';
import { runSerializable } from '../../common/serializable-retry';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { Card, CardLanguage, CardProduct, CardProductKind, Finish, GradingCompany, PriceReference, PriceRefKind, PriceSource, Prisma, ProductType, VariantPriceOverride } from '@prisma/client';
// v1.50.2 (§4.38l): la lista blanca de graduadoras — la guarda INV-D no puede consultar por un valor
// que el enum de Prisma no admite (sería un 500 en una ruta de dinero).
import { GRADING_COMPANY_VALUES } from '../../common/enum-values';
import { BusinessException } from '../../common/business.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import {
  SettingKey,
  SettingKeyType,
  SETTING_DEFAULTS,
  // v1.44-graded-estimate (§4.38d): los MISMOS validadores que aplica el PUT de M2, reusados en la
  // lectura fail-closed de la config (un valor fuera de rango cae a su seed, nunca rompe el request).
  validateGradeList,
  validateGradedEstimateFreshnessDays,
  validateGradingMinUpsidePct,
} from '../settings/settings.constants';
import { FxService } from './fx.service';
import { vigenteStatusWhere } from './review-vigente';
import { PokemonTcgIoProvider } from './providers/pokemontcg-io.provider';
import {
  PokeTraceProvider,
  PokemonPriceTrackerProvider,
} from './providers/graded-sealed.providers';
import { PokemonPriceTrackerBulkProvider } from './providers/pokemonpricetracker-bulk.provider';
import {
  FreshCardPriceProvider,
  FreshCardRef,
  PricingProvider,
  PriceSourceStr,
  buildGradeKey,
  tryBuildGradeKey,
  GradeKeyInput,
  LooseGradeKeyInput,
  sealedMarketGradeKey,
} from './pricing.types';
import {
  usdToMxnCents,
  computeSalePriceFromCurve,
  computeSealedSaleOf,
  manualSaleOf,
  CurvePriceResult,
  IvaDials,
  ManualSaleInput,
  PriceBasis,
  SealedSpreadResult,
  VariantPriceControls,
} from '../../common/money';
// MERGE v1.50.2: se BORRA `import { TierId } from '../../common/pricing-tiers'` — P-48 (§4.36) eliminó
// `common/pricing-tiers.ts` junto con `loadSalesRules`/`loadTierMap`. No quedaba ningún uso de `TierId`
// en este archivo; conservar el import «por si acaso» simplemente no compila.
// v1.50-graded-estimate (§4.38): config + claves canónicas del «gancho de grading». La lógica del gate
// vive en la pura `common/graded-estimate.ts`; aquí solo se IZA la config y se LEE el dato.
import {
  DISABLED_GRADED_ESTIMATE_CONFIG,
  GRADED_ESTIMATE_COMPANY,
  GRADED_ESTIMATE_GRADE_KEYS,
  GRADED_ESTIMATE_GRADE_VALUES,
  GradedEstimateConfig,
  GradedEstimateInput,
  gradedEstimateGradeKey,
  isStaleByOrigin,
  GradedEstimateSourceStat,
  sanitizeGradingCostTiers,
  DEFAULT_GRADED_ESTIMATE_INGEST_MAX_CARDS_PER_RUN,
  validateGradedEstimateManualFreshnessDays,
  validateGradedEstimateMaxRawMultiple,
  validateGradedEstimateMinSampleCount,
  validateGradedEstimateSourceStat,
  validateGradingCostTiers,
} from '../../common/graded-estimate';
// v2.0 (P-48, §4.36.2): LA CURVA. Un solo lector en todo el backend (`loadPricingCurve`), para que no
// vuelva a haber dos rutas de dinero leyendo configuraciones potencialmente distintas.
import {
  CurveLegTrace,
  CurveValidationError,
  PendingReason,
  PricingCurve,
  collectCurveViolations,
  explainBuyFromCurve,
  explainSaleFromCurve,
  normalizePricingCurve,
  resolvePendingReason,
  sanitizePricingCurve,
  PremiumFloorPolicy,
  sanitizePremiumFloorSalePublish,
} from '../../common/pricing-curve';
// P-30 H2 (TECH_DEBT): helper ÚNICO de la clave de variante K=(cardId,productType,gradeKey,finish).
// Estos son los PRODUCTORES de los mismos mapas que catalog.service consume; deben llavear con la
// MISMA fuente que el consumidor (mismo `variantKey`), no con una interpolación hand-rolled paralela.
import { variantKey } from '../../common/variant-key';
import { lockPriceWriteShared, PRICE_WRITE_INGEST_TX_TIMEOUT_MS, withPriceWriteShared } from './price-write-lock';
import { restrictEffectiveToLivePieces } from './effective-variant';
import { PATTERN_FINISH, ProductPreference, productPreferenceOf, effectiveVariantKey, effectiveVariantKeys } from '../../common/variant-product';
import { StampRef, validateSpanishMarketPct } from '../../common/card-version';
import { pieceDisplayIdentityOf } from '../../common/piece-display-identity';
// v1.91⟨precios⟩ (M-75, §PRE.B / ARCHITECTURE §4.PRE (a)(b)): árbitro de mediana que ENVUELVE la lectura.
import {
  resolveRobustMarket,
  // v1.114.3 (§DYN.5.9): el filtro ÚNICO de cotizaciones que votan (lo usa también `resolveRobustMarket`).
  admittedFreshQuotes as admittedFreshQuotesOf,
  QuoteSnapshot,
  ArbiterCandidate,
  ArbiterDials,
  DEFAULT_PRICE_ARBITER_FRESHNESS_DAYS,
  DEFAULT_PRICE_ARBITER_SOURCES,
  DEFAULT_PRICE_CONSENSUS_TOLERANCE_PCT,
  validatePriceArbiterFreshnessDays,
  validatePriceConsensusTolerancePct,
  validatePriceArbiterSources,
} from '../../common/robust-market';

function today(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/**
 * v1.44-graded-estimate (§4.38d), **v1.51 (M-46, §4.38r)** — las **11** claves del gancho: el **dial
 * único** M10 (`grading_hook_enabled`, exhibición **Y** obtención) + las 10 de M2. Se leen TODAS en una
 * sola query (`SettingsService.getRawMany`) para que la config del gancho cueste **+1 query constante**
 * por request en vez de 11 lecturas sueltas (`SettingsService` no cachea).
 *
 * ⚠️ El número está escrito porque su VALOR es la garantía: añadir un dial y leerlo aparte devuelve el
 * coste a +N, que es exactamente la regresión que QA midió (+7). Si esta lista crece, crece AQUÍ.
 * *(v1.51 la hizo DECRECER: 12 → 11, al fundir los dos diales M10 en uno. La garantía no cambia de
 * naturaleza —una query— pero el número sí, y un número que miente es peor que no tenerlo.)*
 */
const GRADED_ESTIMATE_SETTING_KEYS = [
  SettingKey.GRADING_HOOK_ENABLED,
  SettingKey.GRADED_ESTIMATE_GRADES,
  SettingKey.GRADED_ESTIMATE_HIGHLIGHT_GRADES,
  SettingKey.GRADED_ESTIMATE_FRESHNESS_DAYS,
  SettingKey.GRADING_MIN_UPSIDE_PCT,
  SettingKey.GRADING_COST_TIERS,
  // v1.50.2 — las 5 de M2 del gate de confianza y del ingest. Siguen yendo en la MISMA query: el coste
  // de la config es +1 constante por request, y añadir diales no puede volver a convertirlo en +N (la
  // regresión que QA midió como +7 fue exactamente eso: una lectura por clave).
  SettingKey.GRADED_ESTIMATE_MANUAL_FRESHNESS_DAYS,
  SettingKey.GRADED_ESTIMATE_MAX_RAW_MULTIPLE,
  SettingKey.GRADED_ESTIMATE_MIN_SAMPLE_COUNT,
  SettingKey.GRADED_ESTIMATE_SOURCE_STAT,
  // ⛔ v1.113⟨portada⟩ (M-93, §DYN.3): `graded_estimate_ingest_max_cards_per_run` RETIRADA — ya no se lee (fila inerte).
] as const satisfies readonly SettingKeyType[];

/**
 * v1.51 (M-46, §4.38r) — **EL resolver del dial del gancho. Uno solo, y lo consumen los dos lados**:
 * el storefront (vía `loadGradedEstimateConfig`) y el **gate del ingest** (vía
 * `loadGradedEstimateConfigForAdmin` → `cfg.enabled`).
 *
 * Dial M10 `grading_hook_enabled` (seed `off`): SOLO el string `'on'` enciende. Clave ausente, `null`,
 * `true`, `'ON'` o basura ⇒ APAGADO (fail-closed por construcción).
 *
 * ⚠️ Lo que este resolver **no** hace, y es la mitad de su valor: **no mira ninguna clave de
 * curaduría**. `estimatesEnabled`/`highlightEnabled` sí (doblan la validez de `minUpsidePct`,
 * `highlightGrades`, `maxRawMultiple`), y por eso el ingest **no puede** colgarse de ellos: un dedazo
 * en un umbral de vitrina congelaría la obtención de datos (§4.38h.3).
 */
function gradingHookEnabledFrom(raw: Map<SettingKeyType, unknown>): boolean {
  return featureDialOn(raw, SettingKey.GRADING_HOOK_ENABLED);
}

/** SOLO el string `'on'` enciende. Ausente, `null`, `true`, `'ON'` o basura ⇒ APAGADO. */
function featureDialOn(raw: Map<SettingKeyType, unknown>, key: SettingKeyType): boolean {
  const v = raw.has(key) ? raw.get(key) : SETTING_DEFAULTS[key];
  return v === 'on';
}

/**
 * v1.29 (M-31, §4.27f) — filtro de `PriceReference` para la referencia de la CARTA DE SET: incluye las
 * filas legacy/fallback (`cardProductId=null`: PPT, pokemontcg.io, manual, sellado) y las del producto
 * `set_base`/`other`; EXCLUYE las de `deck_exclusive`/`promo` (su precio vive en su producto separado).
 */
export const BASE_CARD_REF_WHERE: Prisma.PriceReferenceWhereInput = {
  OR: [
    { cardProductId: null },
    { cardProduct: { kind: { in: [CardProductKind.set_base, CardProductKind.other] } } },
  ],
};

/** Los productos que SON la carta normal; una «hermana» (`stamped`/`promo`/`deck_exclusive`/`variant`) es cualquier otro. */
export const NORMAL_PRODUCT_KINDS: CardProductKind[] = [CardProductKind.set_base, CardProductKind.other];

/**
 * 💰 §REFERENCIA-HERMANA §1 (API_CONTRACT_REFERENCIA_HERMANA) — **las filas que pueden cotizar, frenar o abrir caso a la carta NORMAL**:
 * `BASE_CARD_REF_WHERE` (sin producto o de producto `set_base`/`other`), más la excepción: en una carta SIN ningún producto
 * `set_base`/`other`, sus `stamped`/`promo`/`deck_exclusive` cuentan como siempre (quitarle el precio no corrige mezcla alguna).
 * `variant` no cuenta nunca. ÚNICA definición para el árbitro/candado, el abasto y el estimado PSA. Se compone con `AND` (lleva `OR`).
 */
export const NORMAL_CARD_REF_WHERE: Prisma.PriceReferenceWhereInput = {
  OR: [
    { cardProductId: null },
    { cardProduct: { kind: { in: NORMAL_PRODUCT_KINDS } } },
    {
      cardProduct: { kind: { in: [CardProductKind.stamped, CardProductKind.promo, CardProductKind.deck_exclusive] } },
      card: { cardProducts: { none: { kind: { in: NORMAL_PRODUCT_KINDS } } } },
    },
  ],
};

/**
 * v1.50.3-f (M-43, ARCHITECTURE §4.38l.4.4A, NORMATIVO, DINERO) — **PREDICADO DE LA RUTA DE DINERO.**
 *
 * Se aplica —vía `AND`, para no colisionar con el `OR` de `BASE_CARD_REF_WHERE`— a **TODA** lectura de
 * `PriceReference` cuyo resultado pueda terminar en un monto que alguien cobre, ofrezca o valúe.
 *
 * ### Por qué EXCLUIR y no ordenar (⛔ derogación explícita, §4.38l.4.1)
 * La recomendación previa era meter `graded_estimate` en `PriceSource` con `sourceRank` por debajo de
 * toda fuente real. **Es falsa, y el PoC de GE-1 lo probó:** `sourceRank` vive dentro de `isBetterRef`,
 * que es un **desempate entre candidatas**, y la clave del estimado tiene —casi siempre— **UNA sola
 * fila** (no existe ningún escritor automático de referencia de mercado `graded`, §4.38l.4.6 candado 4):
 *
 * ```
 * pickBestRef([estimado]) -> estimado     // única candidata: gana con CUALQUIER rango
 * ```
 *
 * **Ordenar no es excluir.** Un control que solo actúa en el desempate no protege el caso de candidata
 * única, que es justamente el caso degradado. Por eso el estimado **no pierde la precedencia: no es
 * candidata**, y `isBetterRef` / `sourceRank` / §4.27f-2 **no se tocan** (misma técnica que §4.38m:
 * filtrar ANTES de comparar, nunca dentro del comparador ni dentro de la matemática de la curva).
 *
 * ### La regla que gobierna las rutas FUTURAS (es lo que de verdad cierra la causa)
 * *El default de toda lectura de `PriceReference` es **excluir** las filas que no son `market`;
 * incluirlas es **opt-in explícito** y solo lo hacen las superficies del gancho* (`getGradedEstimatesBatch`,
 * el conjunto motor de `/review` y el `DELETE` de estimados) **más el historial de auditoría**
 * (`priceHistory`, que es donde `refKind` EXPLICA por qué una fila con número no está priciando nada).
 * Un lector nuevo que se olvide del predicado **hereda el comportamiento seguro** — exactamente lo
 * contrario de lo que pasaba antes de M-43.
 *
 * ### Consecuencia declarada (deliberada, fail-closed)
 * Un slab publicado cuya ÚNICA fila de la clave sea un estimado se queda **sin candidata** ⇒
 * `getReference` devuelve `pending` ⇒ `decideSalePrice` da `pendingReason='no_market'` /
 * `basis='pending'` ⇒ **deja de ser vendible en la siguiente lectura**, sin barrido ni migración de
 * datos. Es la dirección correcta del fallo: *una pieza sin precio no le cuesta dinero a nadie; una
 * pieza al 5% de su valor sí* (GE-1: MX$9,200 → MX$460). No es gratis, y por eso el cut-over de
 * §4.38(l.4.7) exige **re-afirmar cada slab con `intent:"market"` ANTES** de migrar.
 */
export const MONEY_REF_WHERE: Prisma.PriceReferenceWhereInput = { refKind: 'market' };

/**
 * PSA-ACABADO (docs/specs/PSA_ACABADO.md §1) — predicado UNICO de LECTURA del estimado «si se gradea» por acabado.
 * Una fila `graded` es legible si: (a) es de MERCADO (`refKind='market'`, comportamiento de siempre), o (b) se escribio
 * por acabado (`estimateFinishScoped=true`), o (c) es una afirmacion MANUAL previa (heredada) Y su acabado es el acabado
 * PRINCIPAL de la carta. Las automaticas previas (`scoped=false`, no manuales) NUNCA se leen: sin cifra antes que cifra
 * copiada entre acabados. `GRADED_ESTIMATE_READ_WHERE` es el filtro grueso de BD; `isGradedEstimateReadable` el fino.
 */
export const GRADED_ESTIMATE_READ_WHERE: Prisma.PriceReferenceWhereInput = {
  OR: [{ refKind: 'market' }, { estimateFinishScoped: true }, { isManualOverride: true }],
};

/** Acabado principal de la carta (`normal › holofoil › first_edition_holofoil › reverse_holo`): helper compartido. */
export { primaryFinishOf };

/**
 * Predicado fino de lectura. La manual HEREDADA (`finish='normal'` es relleno de la migracion, no un acabado real) se lee
 * en el acabado PRINCIPAL de su carta SIN comparar `row.finish`: con `requestedFinish` dado, solo si coincide con el
 * principal; sin el (lectura por lote), siempre legible y el llamador la reasigna al principal.
 */
export function isGradedEstimateReadable(
  row: { refKind: PriceRefKind | string; estimateFinishScoped: boolean; isManualOverride: boolean; source?: string },
  primaryFinish: Finish,
  requestedFinish?: Finish,
): boolean {
  if (row.refKind === 'market') return true;
  if (row.estimateFinishScoped === true) return true;
  const manual = row.isManualOverride === true || row.source === 'manual';
  return manual && (requestedFinish === undefined || requestedFinish === primaryFinish);
}

/** Entrada de `applyManualOverride` (objeto, no 8 posicionales: el 9.º parámetro ya no cabía). */
export interface ManualOverrideInput {
  cardId: string;
  productType: ProductType;
  gradeKey: string;
  priceMxnCents: number;
  finish?: Finish;
  /** H-1 (SEC): cliente transaccional del caller, cuando el override es parte de una tx mayor. */
  tx?: Prisma.TransactionClient;
  /** SEC N-3: claves LÓGICAS de dedupe del pendiente que se resuelve. */
  pending?: { sealedProductId?: string | null; cardProductId?: number | null };
  /** M-43 (§4.38l.4.3): NATURALEZA de la fila. Default `market` (ver el porqué en `manualOverride`). */
  refKind?: PriceRefKind;
}

/**
 * M-44b (§4.38l.4.10 punto 5) — lo que había en la fila del día ANTES de pisarla. Son exactamente los
 * tres campos que el dictamen enumera: el monto destruido, su naturaleza y su procedencia.
 */
export interface ManualOverrideBefore {
  priceMxnCents: number;
  refKind: PriceRefKind;
  source: PriceSource;
}

export interface ManualOverrideResult {
  ref: PriceReference;
  /** `null` ⇔ no había fila del día (la escritura CREÓ, no pisó). */
  before: ManualOverrideBefore | null;
}

/** `1234` ⇒ `MX$12.34`. Solo para el mensaje del `409` de M-44 (el operador lee pesos, no centavos). */
function mxn(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const pesos = String(Math.trunc(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}MX$${pesos}.${String(abs % 100).padStart(2, '0')}`;
}

/**
 * **M-44 (§4.38l.4.10 · API_CONTRACT v1.50.3-g)** — el `409` que impide que un verbo INFORMATIVO
 * destruya un dato de DINERO.
 *
 * El `message` sí nombra el monto vigente (es lo que le dice al operador que está a punto de pisar algo
 * afirmado como precio); el `details` **NO lo lleva**: no aporta a la decisión, es dato comercial y el
 * operador lo tiene en `priceHistory`. Contrato, literal.
 */
function degradeMarketRefConflict(
  cardId: string,
  gradeKey: string,
  row: { refKind: PriceRefKind; priceMxnCents: number },
  capturedDate: Date,
): BusinessException {
  const grade = gradeKey.split(':')[2] ?? '';
  return BusinessException.conflict(
    'GRADED_ESTIMATE_WOULD_DEGRADE_MARKET_REF',
    `No se puede convertir en ESTIMADO la referencia de MERCADO de PSA ${grade} de esta carta: la fila ` +
      `de hoy vale ${mxn(row.priceMxnCents)} y fue afirmada como precio de mercado. Si quieres cambiar ` +
      'ese precio, usa intent:"market"; si quieres retirar el dato, hazlo con el borrado del gancho.',
    {
      cardId,
      gradeKey,
      currentRefKind: row.refKind,
      capturedDate: capturedDate.toISOString().slice(0, 10),
    },
  );
}

/**
 * Columnas mínimas que necesita la valuación (incl. `source` para la precedencia §4.27f y
 * `cardProductId` para el desempate DETERMINISTA money-safe de M-31, ver `isBetterRef`).
 *
 * v1.50.3-f (M-43): incluye `refKind` porque el batch del GANCHO —única lectura INCLUSIVA de las dos
 * naturalezas— lo proyecta al diagnóstico de admin (`GradedEstimatePreviewDTO.refKind`). En la ruta de
 * dinero es redundante por construcción (`MONEY_REF_WHERE` ya la filtró), y esa redundancia es barata.
 */
const PRICE_REF_SELECT = {
  cardId: true,
  productType: true,
  gradeKey: true,
  finish: true,
  priceMxnCents: true,
  priceUsdCents: true,
  isManualOverride: true,
  source: true,
  capturedDate: true,
  cardProductId: true,
  refKind: true,
  estimateFinishScoped: true,
  // P-53 §3: fecha de última confirmación del barrido. Se lee para medir la frescura contra
  // `evidenceDate ?? capturedDate`; `null` (filas graded/legadas) cae a `capturedDate` ⇒ sin cambio.
  evidenceDate: true,
} as const;

/**
 * P-53 ALTO-4 (§3/§5) — RETIRADO: `SAME_DAY_REF_CANDIDATES` (cota `take:32`) y `MANUAL_REF_PREDICATE`.
 *
 * Ambos servían al patrón «bloque reciente CAPADO por `capturedDate` ⊕ lectura dirigida de manuales»
 * que vivía en `getReference` (F4) y `getReferenceByCardProduct` (F5). Ese patrón tenía dos defectos
 * que el diseño P-53 cerró de raíz al DELEGAR esos dos métodos a los de LOTE:
 *
 *  1. La cota `take: SAME_DAY_REF_CANDIDATES(=32)` cortaba la ventana de candidatas del TIER AUTOMÁTICO
 *     por `capturedDate` **CRUDO**. Su viejo docblock afirmaba que eso era «money-safe para automáticas
 *     — solo las recientes pueden ganar entre sí». **Esa afirmación era FALSA bajo write-on-change
 *     (P-53):** el escritor diario CONGELA el `capturedDate` de la fila primaria buena (solo avanza su
 *     `evidenceDate`), así que una primaria con `capturedDate` viejo + `evidenceDate=hoy` caía FUERA del
 *     top-32 y una automática PEOR con `capturedDate` reciente la vencía — inversión de la precedencia
 *     §4.27f. La frescura del tier automático se mide por FRESCURA EFECTIVA `COALESCE(evidenceDate,
 *     capturedDate)`, nunca por `capturedDate` crudo con `take`.
 *  2. La candidata PERENNE manual ya la garantizan los métodos de lote SIN necesidad de un predicado
 *     aparte: `getReferencesBatch` la conserva en su ventana `$queryRaw` (`is_manual OR
 *     COALESCE(evidenceDate,capturedDate)=max_auto_date`) y `getReferencesByCardProductBatch` lee SIN
 *     cota alguna. `isBetterRef` la iza como tier absoluto durable cross-day.
 *
 * `getReference` ⇒ delega en `getReferencesBatch`; `getReferenceByCardProduct` ⇒ delega en
 * `getReferencesByCardProductBatch`. Una sola fuente de verdad para la selección de mercado ⇒ single-item
 * y lote NO pueden volver a divergir. No queda ningún lector de dinero que cape por `capturedDate` crudo.
 */

export type RefRow = {
  priceMxnCents: number;
  priceUsdCents: number | null;
  isManualOverride: boolean;
  source: string;
  capturedDate: Date;
  cardProductId: string | null;
  // P-53 ALTO-3 (§3): la frescura de la SELECCIÓN de mercado se mide con `evidenceDate ?? capturedDate`
  // — EL MISMO predicado que ya usan el escritor diario (`persistMarketReference`) y el camino graded
  // (`getGradedEstimatesBatch`). OPCIONAL a propósito: una fila sin este campo o con `null` (filas
  // legadas y graded de HOY) cae a `capturedDate` ⇒ selección IDÉNTICA a producción hoy (CA-10). Sin
  // esto, `isBetterRef` congelaba la frescura en `capturedDate` mientras el escritor solo avanza
  // `evidenceDate`, y un fallback de menor precedencia con `capturedDate=hoy` DESCARTABA a la primaria
  // buena con `capturedDate` viejo pero evidencia fresca (inversión de la precedencia §4.27f).
  evidenceDate?: Date | null;
  /**
   * §PRICE-PATTERN (punto 3): preferencia del PRODUCTO del que sale esta fila (0 = es el ancla de la carta, 1 = nombre exacto, 2 = el resto;
   * `productPreferenceOf`) y su id EXTERNO (`CardProduct.tcgplayerProductId`, estable). OPCIONALES: sin ellos (filas sin producto o llamadores
   * que no los traen) el comportamiento es el de antes, salvo que el último desempate ya no es el uuid cuando sí traen `productExtId`.
   */
  productPref?: ProductPreference | null;
  productExtId?: number | null;
  /**
   * §PRICE-PATTERN (gates qa B1 / seguridad PP-1): `true` ⇔ este combo carta×acabado tiene ≥ 1 producto `variant`. SOLO entonces rigen la
   * preferencia de producto, el desempate por id externo y la ambigüedad; en cualquier otro combo la lectura es la de SIEMPRE, byte a byte.
   */
  variantCombo?: boolean;
};

/**
 * §4.27f — rango de precedencia de FUENTE (menor gana): override manual > tcgcsv_singles > tcgcsv
 * (sellado) > PPT/PokeTrace > pokemontcg.io. Empata con «TCGCSV primario, PPT fallback» de singles.
 */
function sourceRank(source: string, isManualOverride: boolean): number {
  if (isManualOverride || source === 'manual') return 0;
  switch (source) {
    case 'tcgcsv_singles':
    case 'tcgcsv':
      return 1;
    case 'pokemonpricetracker':
    case 'poketrace':
      return 2;
    case 'pokemontcg_io':
      return 3;
    default:
      return 4;
  }
}

/**
 * §PRECIOS-RETENCION (RET-Q1) — desempate final entre filas que la precedencia de arriba deja iguales (menor índice gana; fuentes
 * fuera de la lista, después y por nombre). Constante de código a propósito: ⛔ no lee `price_arbiter_sources`, `isBetterRef` es pura.
 */
export const SOURCE_TIE_ORDER: readonly string[] = ['manual', 'tcgcsv_singles', 'tcgcsv', 'tcgdex', 'cardmarket', 'pokemonpricetracker', 'poketrace'];
function sourceTieRank(source: string): number {
  const i = SOURCE_TIE_ORDER.indexOf(source);
  return i < 0 ? SOURCE_TIE_ORDER.length : i;
}

/**
 * ¿`a` es MEJOR referencia que `b`? Precedencia TOTALMENTE DETERMINISTA (money-safe, M-31 MAYOR-3):
 *   1. §4.27f-2 (P47-2): el override MANUAL es TIER SUPERIOR ABSOLUTO y DURABLE cross-day. Una fila
 *      manual gana SIEMPRE sobre una automática, sin mirar `capturedDate` — no solo el mismo día. Es
 *      una decisión humana explícita que persiste hasta que el admin la cambie; nunca la supersede una
 *      referencia automática por ser «más fresca».
 *   2. DENTRO del mismo tier (ambas manuales o ambas automáticas): la de FRESCURA EFECTIVA más
 *      reciente gana, medida como `evidenceDate ?? capturedDate` (P-53 ALTO-3 §3). Con
 *      `evidenceDate = null` (filas legadas/graded) es `capturedDate` a secas ⇒ IDÉNTICO a hoy (CA-10).
 *   3. A igual tier y día, mejor precedencia de FUENTE (`sourceRank`): entre manuales rank 0; entre
 *      automáticas tcgcsv_singles > tcgcsv > PPT/PokeTrace > pokemontcg.io. NO se iza `sourceRank`
 *      por encima de `capturedDate` dentro del tier: una `tcgcsv_singles` STALE no debe ganarle a un
 *      residuo fresco (sería money-losing).
 *   4. A igual tier, día y fuente, la fila de la VARIANTE RESUELTA (`cardProductId` no nulo, escrita
 *      por el resolver de singles) gana sobre la genérica `cardProductId=null` del ingest (NULLS LAST).
 *   5. Último criterio: `tcgplayerProductId` ascendente (id EXTERNO estable; §PRICE-PATTERN), con el `cardProductId` (cuid) solo de respaldo
 *      si la fila no lo trae, para que la elección sea ESTABLE y REPRODUCIBLE ante un import forzado (`sync {force:true}`).
 *   6. §PRECIOS-RETENCION (RET-Q1): si aún empatan, orden fijo de fuente (`SOURCE_TIE_ORDER`, resto por nombre) y, en la misma fuente,
 *      el `capturedDate` más nuevo. Nunca decide el orden físico de la base ni el importe.
 *   0 (§PRICE-PATTERN). Entre productos distintos manda la PREFERENCIA de producto (ancla ⇒ nombre exacto ⇒ resto) justo después del tier manual.
 */
export function isBetterRef(a: RefRow, b: RefRow): boolean {
  // §4.27f-2 (P47-2): tier manual ABSOLUTO y durable cross-day. Se compara ANTES que `capturedDate`
  // para que un override manual gane aunque su fila sea de días atrás frente a una automática de hoy.
  const am = a.isManualOverride || a.source === 'manual';
  const bm = b.isManualOverride || b.source === 'manual';
  if (am !== bm) return am;
  // §PRICE-PATTERN (punto 3, DEFENSA EN PROFUNDIDAD): entre filas de productos DISTINTOS de la misma carta y acabado manda la PREFERENCIA de
  // producto ANTES que la frescura: el ancla de la carta (0) y el nombre exacto (1) vencen a cualquier producto con otro nombre (2), por muy
  // fresco o caro que sea. Solo compara filas con `cardProductId` distinto y no nulo.
  if (a.cardProductId != null && b.cardProductId != null && a.cardProductId !== b.cardProductId) {
    const ap = a.productPref ?? 2;
    const bp = b.productPref ?? 2;
    if (ap !== bp) return ap < bp;
  }
  // P-53 ALTO-3 (§3): la frescura EFECTIVA es `evidenceDate ?? capturedDate` — el MISMO predicado del
  // escritor diario y del camino graded. Con `evidenceDate = null|undefined` (filas legadas/graded)
  // cae a `capturedDate` ⇒ orden IDÉNTICO a hoy (CA-10). El único cambio de conducta: una fila con
  // evidencia fresca pero `capturedDate` viejo ahora cuenta como fresca (que es justo el arreglo).
  const at = (a.evidenceDate ?? a.capturedDate).getTime();
  const bt = (b.evidenceDate ?? b.capturedDate).getTime();
  if (at !== bt) return at > bt; // dentro del mismo tier: gana la más fresca (frescura efectiva).
  const ar = sourceRank(a.source, a.isManualOverride);
  const br = sourceRank(b.source, b.isManualOverride);
  if (ar !== br) return ar < br; // mismo día: precedencia de fuente (determinismo).
  const acp = a.cardProductId;
  const bcp = b.cardProductId;
  if ((acp == null) !== (bcp == null)) return acp != null; // NULLS LAST: la variante resuelta gana.
  if (acp != null && bcp != null && acp !== bcp) {
    // §PRICE-PATTERN: el último criterio es el id EXTERNO ascendente (estable entre bases), NUNCA el uuid (aleatorio por base). El uuid solo
    // queda de respaldo para filas que no traen `productExtId` (llamadores viejos).
    if (a.productExtId != null && b.productExtId != null && a.productExtId !== b.productExtId) return a.productExtId < b.productExtId;
    return acp < bcp;
  }
  // RET-Q1: empate total hasta aquí. Sin esto ganaba la primera fila que devolviera la base.
  if (a.source !== b.source) {
    const ao = sourceTieRank(a.source);
    const bo = sourceTieRank(b.source);
    return ao !== bo ? ao < bo : a.source < b.source;
  }
  return a.capturedDate.getTime() > b.capturedDate.getTime();
}

/**
 * §PRICE-PATTERN (punto 3) — AMBIGÜEDAD REAL de producto: la fila ganadora de una variante NO es el ancla ni lleva el nombre de la carta
 * (preferencia 2) y hay OTRO producto distinto, también de preferencia 2, con precio que difiere más de 25 %. No hay forma honesta de
 * elegir ⇒ sin precio automático (`PRICE_PENDING`) y el job deja `pricing.product_ambiguous`. Un tier MANUAL nunca es ambiguo.
 * `liveMxnOf` da el MXN vigente de una fila (FX viva si aplica). Pura.
 */
export const PRODUCT_AMBIGUITY_TOLERANCE = 0.25;
export function isProductAmbiguous(winner: RefRow, rows: readonly RefRow[], liveMxnOf: (r: RefRow) => number): boolean {
  if (winner.variantCombo !== true) return false; // fuera del alcance del cambio: la lectura de siempre
  if (winner.isManualOverride || winner.source === 'manual' || winner.cardProductId == null) return false;
  if ((winner.productPref ?? 2) !== 2) return false;
  const w = liveMxnOf(winner);
  for (const r of rows) {
    if (r === winner || r.isManualOverride || r.source === 'manual') continue;
    if (r.cardProductId == null || r.cardProductId === winner.cardProductId || (r.productPref ?? 2) !== 2) continue;
    const o = liveMxnOf(r);
    const lo = Math.min(w, o);
    if (lo > 0 && Math.abs(w - o) / lo > PRODUCT_AMBIGUITY_TOLERANCE) return true;
  }
  return false;
}

/** Reduce un conjunto de candidatas a la MEJOR según `isBetterRef` (desempate determinista). */
/** §FRENO-RETENCION §2: tanda de `marketMovesSince` y cuántos días antes del fallo se busca el mercado anterior. */
const MARKET_MOVES_BATCH = 500;
const PREVIOUS_MARKET_DAYS = 14;

/** §BUYLIST-ES §4.5: espacio de llaves del candado por variante lógica de la cola de precio pendiente (`pg_advisory_xact_lock(int, int)`). */
export const PENDING_QUEUE_GATE_NAMESPACE = 118_125_030;
function pendingQueueLockKey(k: { cardId: string; productType: string; gradeKey: string; finish: string; cardProductId: number | null; sealedProductId: string | null }): string {
  return JSON.stringify([k.cardId, k.productType, k.gradeKey, k.finish, k.cardProductId ?? 0, k.sealedProductId ?? '']);
}

/**
 * v1.51 (M-46, §4.39e) — clave del `Map` de `getReferencesByCardProductBatch`. El eje aquí es el
 * **UUID interno de `CardProduct`** (no el `cardId`), así que NO es `variantKey()` y no debe
 * disfrazarse de ella: son dos espacios de claves distintos y confundirlos sería fusionar el precio
 * de una promo con el de la carta de set. Vive PEGADA a su productor (misma doctrina que
 * `variantKey`): productor y consumidor comparten UNA fuente, así que el `.get()` no puede fallar
 * por un cambio de orden o de separador.
 */
/** §BALL: orden de preferencia del acabado de la fila de mercado de un producto de patrón. */
const PATTERN_REF_FINISH_ORDER: readonly Finish[] = ['holofoil', ...orderFinishes(FINISH_VALUES).filter((f) => f !== 'holofoil')]; // el rótulo de TCGCSV de un producto de patrón primero

/** §BALL: el acabado de la fila de mercado de cada producto de patrón (por `CardProduct.id`). Sin fila, no hay entrada: quien llama usa `holofoil`. */
export async function patternRefFinishes(db: Prisma.TransactionClient | PrismaService, patternIds: string[]): Promise<Map<string, Finish>> {
  const refFinish = new Map<string, Finish>();
  if (patternIds.length === 0) return refFinish;
  // PPT-22-EXEMPT: lee por cardProductId de patrones (variant); PPT escribe con cardProductId nulo, no devuelve filas PPT.
  const refs = await db.priceReference.findMany({
    where: { cardProductId: { in: patternIds }, productType: 'raw', gradeKey: 'raw:NM', ...MONEY_REF_WHERE },
    select: { cardProductId: true, finish: true },
  });
  for (const f of PATTERN_REF_FINISH_ORDER) for (const r of refs) if (r.finish === f && !refFinish.has(r.cardProductId!)) refFinish.set(r.cardProductId!, f);
  return refFinish;
}

export function cardProductRefKey(p: {
  cardProductId: string;
  productType: ProductType;
  gradeKey: string;
  finish: Finish;
}): string {
  return `${p.cardProductId}|${p.productType}|${p.gradeKey}|${p.finish}`;
}

export function pickBestRef<T extends RefRow>(rows: T[]): T | null {
  let best: T | null = null;
  for (const r of rows) if (best == null || isBetterRef(r, best)) best = r;
  return best;
}

/**
 * v1.91⟨precios⟩ errata E-CI (§PRE.B) — candidatas del árbitro: **UNA cotización por FUENTE**, no por
 * fila. 💰 DINERO. Reduce las filas (ya admitidas/frescas por el llamador) a la MEJOR por `source`
 * (`isBetterRef`: desempata manual-tier/frescura/sourceRank/NULLS-LAST), y de cada fuente emite UNA
 * `ArbiterCandidate` con su MXN vivo.
 *
 * ⚠️ **Por qué por FUENTE y no por fila (bug medido por CI, `references-batch-history-prune` card-3):**
 * una carta con DOS filas de la MISMA fuente (`tcgcsv_singles`) — la genérica `cardProductId=null` y la
 * del `set_base` — son la MISMA cotización, no dos. Promediarlas (lo que hacía el map por-fila) daba un
 * número que NO es ninguna de las dos (`round((103199+444444)/2)=273822`) y ROMPÍA la invariante de poda
 * (la mediana contaba filas que la poda del histórico elimina). Por fuente, `isBetterRef` elige la del
 * `set_base` (NULLS LAST) = la que elegía el ranking legado, así la poda no cambia la salida y la mediana
 * sigue combinando sólo cotizaciones INDEPENDIENTES (una por fuente: tcgcsv/tcgdex/cardmarket). ⛔ Las
 * de fuente que NO vota (`manual`) se excluyen aquí (el manual es tier 0, lo decide el llamador).
 */
export function arbiterCandidatesBySource(rows: RefRow[], liveMxnOf: (r: RefRow) => number): ArbiterCandidate[] {
  const bySource = new Map<string, RefRow>();
  for (const r of rows) {
    if (r.isManualOverride || r.source === 'manual') continue; // tier 0, no vota el árbitro
    const cur = bySource.get(r.source);
    if (cur == null || isBetterRef(r, cur)) bySource.set(r.source, r);
  }
  return [...bySource.values()].map((r) => ({
    source: r.source,
    priceMxnCents: liveMxnOf(r),
    capturedDate: effectiveRefDate(r).toISOString().slice(0, 10),
  }));
}

/**
 * §FRESCURA-ARBITRO — fecha EFECTIVA de una cotización para medir su frescura: la más reciente entre la captura y la última
 * confirmación (`evidenceDate`). El escritor diario es write-on-change: en un día sin cambio solo avanza `evidenceDate`. Se toma el
 * máximo (no `??`) para que una `evidenceDate` anterior a la captura no envejezca la fila. ⛔ La base «antes de hoy» del candado NO
 * usa esto: pregunta cuándo nació el valor (`capturedDate`).
 */
function effectiveRefDate(r: RefRow): Date {
  return r.evidenceDate != null && r.evidenceDate > r.capturedDate ? r.evidenceDate : r.capturedDate;
}

/**
 * `PriceInfo` describe el VALOR DE REFERENCIA (valor de mercado), no el precio de venta.
 *
 * ### v2.1.6 (S48-M2, fase de seguridad) — DTO CERRADO
 * `isManualOverride` **SE RETIRA**. Nunca estuvo declarado en el contrato y el backend lo emitía
 * igual **a endpoints anónimos**: un mapa **scrapeable** de qué cartas llevan precio fijado a mano —
 * o sea dónde falló el feed automático y dónde es más probable que el precio esté desalineado. No se
 * reubica en una superficie admin porque es **REDUNDANTE**: `source === 'manual'` carga exactamente
 * el mismo bit, y mantener dos nombres para un mismo hecho es cómo se diverge.
 *
 * ⚠️ **Quitarlo no basta:** `PriceSource` incluye el valor `manual`, así que **`source` filtra la
 * MISMA señal**. Norma: `source` se **OMITE en toda superficie pública/anónima** (`/catalog/*`,
 * `/buylist/*`) vía `toPublicPriceInfo` y solo viaja en `vault_operator+`. El campo YA era opcional,
 * así que omitirlo no cambia el tipo ni hace que `PriceInfo` signifique cosas distintas según la ruta
 * (eso sí está prohibido para `referenceMxnCents`, que es la CARGA; `source` es **procedencia**).
 * `capturedDate` sí puede viajar en público: la frescura del dato es información legítima de compra.
 */
/**
 * §PRICE-PATTERN 6.6 — opciones de la lectura en vivo para la PRUEBA del job: `client` = la transacción del lote (la lectura ve el flip que aún
 * no está publicado) y `fx` = el snapshot de FX FIJO de la corrida (antes y después miden con el mismo; `null` ⇒ lectura legada). Sin opciones, igual que siempre.
 */

/**
 * §PPT-22 (Lote 1b) — FILTRO DE LECTURA (no borra nada): una `PriceReference` de fuente PPT, raw y de
 * mercado, NO cotiza si (a) su carta no tiene enlace (PPT-4: ni `Card.tcgplayerId` ni un `CardProduct`
 * `set_base` con id > 0) o (b) con enlace es más vieja que la frescura vigente (`priceArbiterFreshnessDays`).
 * Sin otra fuente la variante queda «pendiente» (estado seguro). Fragmento SQL para `pr` (PriceReference) y `c` (Card).
 */
/** §PPT-22: ventana propia de PPT con enlace (días). PPT es respaldo eco de TCGplayer; su cadencia real es M8 (no medida). */
export const PPT_LINKED_FRESHNESS_DAYS = 30;
/** §PPT-22: «enlace» = `Card.tcgplayerId` entero 1..2147483647 (`"0"`/`""`/texto NO cuentan) o `CardProduct` set_base > 0. UNA definición. */
export const PPT_MAX_TCG_ID = 2_147_483_647;
export function isPptLinkAnchor(v: unknown): boolean {
  if (typeof v !== 'string' || !/^[0-9]{1,10}$/.test(v)) return false;
  const n = Number(v);
  return n >= 1 && n <= PPT_MAX_TCG_ID;
}
/** SQL de «la carta tiene enlace» (alias `c` = Card): LA definición única, compartida por filtro SQL y por `pptUnlinkedCardIds`. */
export function pptCardLinkedSql(): Prisma.Sql {
  return Prisma.sql`(CASE WHEN c."tcgplayerId" ~ '^[0-9]{1,10}$'
                          THEN c."tcgplayerId"::bigint BETWEEN 1 AND 2147483647 ELSE false END
                     OR EXISTS (SELECT 1 FROM "CardProduct" lk
                                 WHERE lk."cardId" = c."id" AND lk."kind" = 'set_base'::"CardProductKind"
                                   AND lk."tcgplayerProductId" > 0))`;
}
export function pptStaleOrUnlinkedExclusion(cutoffDay: string): Prisma.Sql {
  return Prisma.sql`
          AND NOT (pr."source" = 'pokemonpricetracker'::"PriceSource"
                   AND pr."productType" = 'raw'::"ProductType"
                   AND NOT pr."isManualOverride"
                   AND (NOT ${pptCardLinkedSql()}
                        OR COALESCE(pr."evidenceDate", pr."capturedDate") < ${cutoffDay}::date))`;
}
/**
 * §PPT-22 — la MISMA exclusión como `where` de Prisma para los lectores `findMany` (valor del set, cuarentena
 * de supply). La definición de enlace NO se reexpresa: `unlinkedCardIds` sale de `pptUnlinkedCardIds` (el MISMO
 * SQL `pptCardLinkedSql`). Úsese como elemento de un `AND: [...]`. `cutoffDay` = `pptFreshnessCutoffDay`.
 */
export function pptStaleOrUnlinkedWhere(cutoffDay: string, unlinkedCardIds: readonly string[]): Prisma.PriceReferenceWhereInput {
  const cutoff = new Date(`${cutoffDay}T00:00:00.000Z`);
  return {
    NOT: {
      source: 'pokemonpricetracker',
      productType: 'raw',
      isManualOverride: false,
      OR: [
        ...(unlinkedCardIds.length > 0 ? [{ cardId: { in: [...unlinkedCardIds] } }] : []),
        { evidenceDate: null, capturedDate: { lt: cutoff } },
        // `not: null` explícito: `NULL < x` es NULL en SQL y dentro de NOT excluiría la fila fresca (lógica trivaluada).
        { AND: [{ evidenceDate: { not: null } }, { evidenceDate: { lt: cutoff } }] },
      ],
    },
  };
}
/** Cartas (de `cardIds`) SIN enlace según `pptCardLinkedSql` — ids de carta, para `pptStaleOrUnlinkedWhere`. */
export async function pptUnlinkedCardIds(
  db: Pick<PrismaService, '$queryRaw'>,
  cardIds: readonly string[],
): Promise<string[]> {
  const ids = [...new Set(cardIds)];
  if (ids.length === 0) return [];
  const rows = await db.$queryRaw<{ id: string }[]>(
    Prisma.sql`SELECT c."id" FROM "Card" c WHERE c."id" IN (${Prisma.join(ids)}) AND NOT ${pptCardLinkedSql()}`,
  );
  return rows.map((r) => r.id);
}
/** Día UTC `YYYY-MM-DD` de `hoy − días` (frontera inclusiva: una fila de exactamente ese día aún cotiza). */
export function pptFreshnessCutoffDay(freshnessDays: number = PPT_LINKED_FRESHNESS_DAYS, now: Date = new Date()): string {
  return new Date(now.getTime() - freshnessDays * 86_400_000).toISOString().slice(0, 10);
}

export interface ReadOpts {
  client?: Prisma.TransactionClient;
  fx?: { rate: number; bufferPct: number } | null;
}

export interface PriceInfo {
  status: 'priced' | 'pending';
  referenceMxnCents?: number;
  /** PROCEDENCIA — `vault_operator+` únicamente. En público se OMITE (`toPublicPriceInfo`). */
  source?: PriceSourceStr;
  capturedDate?: string;
}

/**
 * v1.50-graded-estimate (§4.38a/g) — UN estimado por grado tal como sale del batch. **EXTIENDE**
 * `GradedEstimateInput` (lo que consumen las puras) y le añade UNA cosa: el `gradeKey` canónico, que la
 * composición necesita para el render y las puras no.
 *
 * ⚠️ **`extends`, no una copia.** Hasta v1.50.2 este tipo REDECLARABA a mano los cuatro campos de
 * `GradedEstimateInput`, contra la promesa de §4.38c de que hay **UNA sola definición** de la forma que
 * consumen las puras. Dos listas de campos que deben coincidir y que nadie obliga a coincidir divergen:
 * añadir un campo al input (como pasó con `isManual`) y olvidarlo aquí compila, y el batch empieza a
 * producir filas que las puras leen como `undefined`. Con `extends`, el compilador lo sostiene.
 *
 * **NO lleva `source` ni `isManualOverride`, y eso es el contrato, no un olvido:** es la garantía
 * ESTRUCTURAL de que ninguna rama de composición pueda decidir nada por el ORIGEN CRUDO del número. Es
 * lo que hace INDISTINGUIBLES la fase 1 (valor fijado a mano por el admin) y la fase 2 (ingest
 * automático) para el cliente. La precedencia `override manual > ingest` ya la resolvió `isBetterRef`
 * DENTRO de la tabla; `isManual` (heredado) solo decide SI la fila se emite, jamás QUÉ (§4.38m).
 */
export interface GradedEstimateRef extends GradedEstimateInput {
  /** Clave canónica `graded:PSA:<grado>` — lo ÚNICO que este tipo añade sobre `GradedEstimateInput`. */
  gradeKey: string;
  /** PSA-ACABADO: el acabado al que pertenece la cifra. Un acabado nunca lee la de otro. */
  finish: Finish;
  /** PSA-ACABADO: manual HEREDADA (escrita antes de PSA-ACABADO, `scoped=false`) que solo vale para el acabado principal. */
  legacyManual: boolean;
}

/**
 * v2.1.6 (S48-M2) — proyección PÚBLICA de un `PriceInfo`: **quita la procedencia**. Es el único
 * cuerpo que decide qué sale a superficie anónima; los seams públicos (`catalog`, `buylist`) lo
 * aplican al construir su DTO.
 *
 * Un DTO es **CERRADO**: emitir un campo no declarado es violación de contrato, no una adición
 * inocua. «Aditivo es seguro» vale para el **consumidor**, no para el **emisor** — publicar de más no
 * rompe a nadie, **filtra**.
 *
 * ### v2.1.9 (D2) — la regla de visibilidad de §N.7 se impone en el EMISOR, no en el navegador
 * `priceBasis` parametriza el recorte. En superficie **pública**:
 *
 * ```
 * referenceValue.referenceMxnCents PRESENTE  ⇔  priceBasis === 'market'
 * ```
 *
 * Con `floor`/`override`/`pending` el `PriceInfo` público sale como `{ status }` a secas —
 * `capturedDate` acompaña al número (sin número, la frescura no informa) y `status` viaja SIEMPRE
 * (es la carga estructural, no procedencia).
 *
 * **Por qué aquí y no repartido por seams:** el argumento viejo («el mismo DTO alimenta admin y
 * valuación, así que stripearlo por endpoint haría que `PriceInfo` significara cosas distintas según
 * la ruta») quedó **derogado por escrito**: este proyector YA recorta por superficie (quita `source`),
 * así que la premisa era falsa. El PoC del pentester era literal — `GET /catalog/listings/<id>` **sin
 * token** devolvía `priceBasis:"override"` **+ el número de mercado**, o sea justo el bloque que la UI
 * tiene PROHIBIDO pintar. Una regla que solo vive en el navegador no es una regla: es una sugerencia.
 *
 * ⚠️ Esto **NO releva al front** de obedecer `priceBasis`: es defensa en profundidad, no permiso para
 * inferir comparando cifras.
 *
 * ⚠️ **Omitir `priceBasis` es deliberado en bóveda/portafolio y admin** (`/vault/*`, `/admin/*`):
 * §N.7 las excluye explícitamente — ahí el cliente ve el mercado de lo que **ya posee** y el
 * back-office necesita la procedencia. No "unifiques" pasando el basis también ahí.
 *
 * @param priceBasis Presente ⇒ superficie sujeta a §N.7 (Compra/ficha). Ausente ⇒ sin recorte por basis.
 */
export function toPublicPriceInfo(info: PriceInfo, priceBasis?: PriceBasis): PriceInfo {
  // Se construye por LISTA BLANCA (no `delete`): si mañana `PriceInfo` gana un campo interno, este
  // proyector NO lo deja salir por omisión. Es la diferencia entre cerrar una fuga y cerrar la clase.
  const out: PriceInfo = { status: info.status };
  // v2.1.9 (D2): el NÚMERO de mercado viaja si y solo si el mercado produjo el precio. Omitir el
  // `priceBasis` = superficie NO sujeta a §N.7 (bóveda/portafolio/admin) ⇒ comportamiento de siempre.
  if (priceBasis !== undefined && priceBasis !== 'market') return out;
  if (info.referenceMxnCents !== undefined) out.referenceMxnCents = info.referenceMxnCents;
  if (info.capturedDate !== undefined) out.capturedDate = info.capturedDate;
  return out;
}

/**
 * `GET /admin/pricing/card/:cardId` — historial por fecha/fuente (v2.1.7).
 *
 * Devolvía **filas Prisma crudas** (`id`, `cardProductId`, `fxRate`, `fxBufferPct`, `createdAt`) y la
 * fecha en ISO completo. Es `super_admin`, así que no había fuga pública — pero es la misma doctrina
 * de S48-M2: **un DTO es CERRADO**, y publicar internos de fila invita a que alguien dependa de ellos.
 *
 * La forma es la que el frontend ya declaró como **SUPUESTO** en `contract.ts` (el contrato dice
 * «historial por fecha/fuente» sin fijar campos): alinearse con ella es lo correcto — inventar otra
 * habría roto su pantalla sin ganar nada.
 *
 * `isManualOverride` **sí** viaja aquí, y no contradice S48-M2: allá se retiró de `PriceInfo` por ser
 * REDUNDANTE con `source` en superficie **anónima**; ésta es `super_admin`, donde la procedencia es
 * justamente el dato que se está consultando.
 *
 * ⚠️ Para el arquitecto: esta forma sigue **sin estar declarada** en el contrato. Backend y frontend
 * coinciden hoy por acuerdo tácito, que es exactamente la condición que produjo B-1.
 */
export interface PriceHistoryEntryDTO {
  /** `YYYY-MM-DD` — día de captura, NO instante (igual que `PriceInfo.capturedDate`). */
  capturedDate: string;
  /**
   * ⚠️ El **ENUM**, no `string` (v2.1.7). El acuerdo tácito ya tenía una GRIETA: backend tipaba
   * `string` y frontend `PriceSource`. Con `string`, un valor fuera del enum **compila** de este lado
   * y **rompe el render** del otro sin que nada avise — justo en el campo del que trata la ruta.
   */
  source: PriceSource;
  gradeKey: string;
  productType: ProductType;
  priceMxnCents: number;
  /**
   * Viaja aquí y NO contradice su retiro de `PriceInfo` (v2.1.6): allá era superficie **anónima** y
   * `source === 'manual'` la determinaba por completo; aquí es `super_admin` de **auditoría**, la
   * procedencia **es** la pregunta que el endpoint contesta, y **no es redundante per-fila** —
   * `sourceRank` trata las dos señales como SEPARADAS (`isManualOverride || source === 'manual'`),
   * así que una fila puede venir marcada manual con un `source` distinto de `manual`.
   *
   * La regla que generaliza: la pregunta correcta nunca es «¿este campo es sensible?» sino
   * **«¿es sensible PARA QUIEN LEE ESTA RUTA?»**.
   */
  isManualOverride: boolean;
  /**
   * v1.50.3-f (M-43, contrato §DTOs) — **NATURALEZA** de la fila, ORTOGONAL a `source` (procedencia) y
   * a `isManualOverride`. `"market"` = puede resolver dinero; `"graded_estimate"` = **jamás** lo
   * resuelve (§4.38l.4).
   *
   * En una superficie de AUDITORÍA es el dato que explica **por qué una fila con número no está
   * priciando nada** — sin él, el historial muestra una cifra viva junto a una pieza sin precio y no
   * hay forma de reconciliar las dos observaciones. Por eso `priceHistory` es una de las lecturas que
   * **no** aplica `MONEY_REF_WHERE`: aquí las dos naturalezas se ven, y este campo las distingue.
   *
   * **Aditivo**: las filas anteriores a M-43 son `"market"` por el default de la columna.
   */
  refKind: PriceRefKind;
}

/**
 * v2.1.7 — **LA proyección** de una `PriceReference` a su forma declarada. Un solo cuerpo para el
 * historial y para la respuesta del override manual.
 *
 * ### La norma que la obliga (§M2, y es la causa raíz de esta familia de bugs)
 * **Ningún endpoint devuelve una entidad Prisma directamente; siempre una proyección declarada.**
 * Cuando la respuesta **ES** la entidad, la forma de la API la define el **schema**, no el contrato —
 * y entonces **cada migración es un cambio de contrato silencioso**. M-41 añadió columnas a tres
 * modelos; con el patrón anterior, cualquier columna futura se **auto-publicaba** sin que nadie lo
 * decidiera. Es la misma máquina que produjo el hueco de `details`, el de `PriceInfo` y B-1.
 *
 * Se construye por **lista blanca** (no `delete`, no spread de la fila): una columna nueva NO sale por
 * omisión, que es exactamente la propiedad que se busca.
 */
export function toPriceHistoryEntry(row: {
  capturedDate: Date;
  source: PriceSource;
  gradeKey: string;
  productType: ProductType;
  priceMxnCents: number;
  isManualOverride: boolean;
  refKind: PriceRefKind;
}): PriceHistoryEntryDTO {
  return {
    capturedDate: row.capturedDate.toISOString().slice(0, 10),
    source: row.source,
    gradeKey: row.gradeKey,
    productType: row.productType,
    priceMxnCents: row.priceMxnCents,
    isManualOverride: row.isManualOverride,
    // M-43: la lista blanca se AMPLÍA explícitamente (una columna nueva no sale por omisión; ésa es la
    // propiedad que la proyección existe para tener). Contrato v1.50.3-f, `PriceHistoryEntryDTO`.
    refKind: row.refKind,
  };
}

/** v1.29 (§4.27i) — precio por variante de un producto separado (CardProductDTO.prices). */
export interface CardProductPriceRow {
  finish: Finish;
  marketReferenceMxnCents: number | null;
  capturedDate: string | null;
}

/** v1.29 (§4.27i) — CardProductDTO server-side (deck_exclusive/promo) para `separateProducts`. */
export interface CardProductInfo {
  productId: number;
  kind: CardProductKind;
  name: string;
  finishes: Finish[];
  prices: CardProductPriceRow[];
}

/**
 * v1.26 (P-7 ⑤, §4.24e) — resultado de `refreshCardPrices`: qué cartas obtuvieron una referencia
 * FRESCA (`refreshed`) vs cuáles se quedaron sin precio nuevo (`pending`, caen a la ref almacenada).
 * `dailyLimited` = el proveedor de PAGA agotó su cuota diaria (parada; el resto queda pending).
 */
export interface RefreshCardPricesResult {
  refreshed: string[];
  pending: string[];
  dailyLimited: boolean;
}

/** v1.26 (P-7 ⑤) — cota DURA de cartas por llamada de reprecio fresco (nunca un barrido). */
export const MAX_FRESH_REPRICE_CARDS = 50;

/**
 * v2.0 (P-48, §4.36.5b) — LA DECISIÓN DE VENTA de una variante: monto **y** veredicto, juntos e
 * inseparables. Es lo que devuelve el seam único del eje de venta (`decideSalePrice` /
 * `computeSalePriceForItem`).
 *
 * INVARIANTE que sostiene todo lo demás: `pendingReason != null` ⇒ `priceCents === null` y
 * `basis === 'pending'`. Un caller no puede leer un precio publicable de una variante bloqueada
 * porque **no existe tal precio en el objeto** — el guardarraíl deja de depender de que cada
 * consumidor se acuerde de consultarlo.
 */
export interface SalePriceDecision extends CurvePriceResult {
  /**
   * `null` = se puede publicar/cobrar/ofrecer. No-null = BLOQUEADA, con el motivo que hace TRIABLE la
   * cola: `no_market` (lo cura solo el barrido) vs `premium_at_floor` (necesita que el dueño mire).
   */
  pendingReason: PendingReason | null;
}

/**
 * PricingService — Orquesta el pricing (ARCHITECTURE §4.1):
 * 1. Elige provider por productType (dial M10).
 * 2. Cache diario: revisa PriceReference del día antes de llamar la API.
 * 3. Aplica FX + colchón para priceMxnCents.
 * 4. Si null y sin override → PendingPriceEntry (precio pendiente, escala al dueño).
 * Solo se pricea la bóveda (el llamador pasa cartas en bóveda).
 */
/** §13.4(b) — entrada de `persistMarketReference`: TCGCSV solo como fila ya retenida/liberada. */
export type PersistMarketInput =
  | { marketCents: number; currency: 'USD' | 'MXN'; source: Exclude<PriceSourceStr, 'tcgcsv_singles'> }
  | RetainedPriceRow<{ marketCents: number; currency: 'USD' | 'MXN'; source: 'tcgcsv_singles' }>;

@Injectable()
export class PricingService {
  private readonly logger = new Logger(PricingService.name);
  private readonly providers: PricingProvider[];

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly fx: FxService,
    tcgIo: PokemonTcgIoProvider,
    ppt: PokemonPriceTrackerProvider,
    poketrace: PokeTraceProvider,
    // v1.26 (P-7 ⑤): proveedores del fetch FRESCO puntual. PPT PRIMARIO (cuota diaria, por
    // `tcgplayerId`), pokemontcg.io FALLBACK (por `externalId`, reusa el `tcgIo` ya inyectado).
    // `@Optional()` para no romper los call-sites que construyen el servicio con los 6 args previos.
    @Optional() pptBulk?: PokemonPriceTrackerBulkProvider,
  ) {
    this.providers = [tcgIo, ppt, poketrace];
    // Orden de fetch fresco: PRIMARIO (PPT) → FALLBACK (pokemontcg.io). Se filtran los ausentes.
    this.freshProviders = ([pptBulk, tcgIo] as (FreshCardPriceProvider | undefined)[]).filter(
      (p): p is FreshCardPriceProvider => p != null,
    );
  }

  /** v1.26 (P-7 ⑤) — cadena de fetch fresco (PPT primario → pokemontcg.io fallback). */
  private readonly freshProviders: FreshCardPriceProvider[];

  private async providerFor(productType: ProductType): Promise<PricingProvider | undefined> {
    const key =
      productType === 'raw'
        ? SettingKey.PRICING_PROVIDER_RAW
        : productType === 'graded'
          ? SettingKey.PRICING_PROVIDER_GRADED
          : SettingKey.PRICING_PROVIDER_SEALED;
    const wanted = await this.settings.getString(key);
    return this.providers.find((p) => p.source === wanted && p.supports(productType));
  }

  /**
   * v1.x-fx-live (FX AL VUELO, money-safe) — Snapshot de FX vigente para recalcular referencias de
   * MERCADO en USD al momento de VALUAR (no al sincronizar). Devuelve `null` si `FxService` falla o
   * no da una tasa válida (> 0); en ese caso la valuación cae al `priceMxnCents` almacenado (último
   * válido) — NUNCA se rompe la valuación ni se anula una referencia por un fallo de FX.
   */
  async fxSnapshotSafe(): Promise<{ rate: number; bufferPct: number } | null> {
    try {
      const fx = await this.fx.getCurrent();
      if (fx && Number.isFinite(fx.rate) && fx.rate > 0) {
        return { rate: fx.rate, bufferPct: fx.bufferPct };
      }
    } catch (e) {
      this.logger.warn(
        `FX getCurrent falló al valuar; se usa priceMxnCents congelado (último válido): ${(e as Error).message}`,
      );
    }
    return null;
  }

  /**
   * v1.91⟨precios⟩ (M-75, §PRE.B/G) — DIALES del árbitro de mediana, leídos de `ConfigSetting`, con
   * fallback SEGURO al seed (mismo patrón money-safe que `fxSnapshotSafe`: una lectura de dial que falla
   * o trae basura NO rompe la valuación; cae al seed, que ES el valor canónico del contrato). El
   * resultado gobierna QUÉ fuentes votan la mediana, la ventana de frescura y la tolerancia de consenso.
   */
  /** §PPT-22: día de corte de frescura para los lectores `findMany` (`asOf` = día de la lectura histórica). */
  pptCutoffDay(asOf: Date = new Date()): string {
    return pptFreshnessCutoffDay(PPT_LINKED_FRESHNESS_DAYS, asOf);
  }

  async loadArbiterDialsSafe(): Promise<ArbiterDials> {
    const read = async <T>(key: SettingKeyType, validate: (v: unknown) => string | null, seed: T): Promise<T> => {
      try {
        const raw = await this.settings.getRaw(key);
        return validate(raw) === null ? (raw as T) : seed;
      } catch {
        return seed;
      }
    };
    const freshnessDays = await read<number>(
      SettingKey.PRICE_ARBITER_FRESHNESS_DAYS,
      validatePriceArbiterFreshnessDays,
      DEFAULT_PRICE_ARBITER_FRESHNESS_DAYS,
    );
    const consensusTolerancePct = await read<number>(
      SettingKey.PRICE_CONSENSUS_TOLERANCE_PCT,
      validatePriceConsensusTolerancePct,
      DEFAULT_PRICE_CONSENSUS_TOLERANCE_PCT,
    );
    const admittedSources = await read<readonly string[]>(
      SettingKey.PRICE_ARBITER_SOURCES,
      validatePriceArbiterSources,
      DEFAULT_PRICE_ARBITER_SOURCES,
    );
    return { freshnessDays, consensusTolerancePct, admittedSources };
  }

  /**
   * v1.91⟨precios⟩ (M-75, §PRE.B / ARCHITECTURE §4.PRE (a)) — EL ÁRBITRO DE MEDIANA que ENVUELVE la
   * lectura, para UN conjunto de filas candidatas de UNA clave de variante. 💰 DINERO.
   *
   * Reglas (money-safe, invariante de compatibilidad legada):
   *  - **Override manual (tier 0) INTACTO:** el llamador decide esto ANTES (si la mejor fila es manual,
   *    NO llama aquí). El árbitro solo arbitra el tier automático.
   *  - Vota cada fila de una fuente ADMITIDA (dial), con su `priceMxnCents` ya en MXN VIVO (`liveMxnCents`).
   *    ⛔ `pokemontcg_io`/`pokemonpricetracker`/`manual` NUNCA votan (criterio 883; defensa en profundidad
   *    dentro de `resolveRobustMarket`).
   *  - Si hay ≥1 fresca admitida ⇒ devuelve la MEDIANA (centavos). Si NO hay ninguna ⇒ `null` ⇒ el
   *    llamador CONSERVA la lectura legada (`isBetterRef`), que es el último recurso (§PRE (f)).
   *
   * Invariante legada: HOY, por variante, la ÚNICA fuente admitida con fila suele ser `tcgcsv_singles`
   * (una fila) ⇒ mediana de una = esa fila = IDÉNTICO a `isBetterRef`. El número solo CAMBIA cuando
   * entra una 2ª fuente admitida (tcgdex/cardmarket), que es la capacidad nueva — y ahí excluye el
   * residuo aplanado que causaba el bug (§PRE.0).
   */
  robustMarketForRows(
    rows: RefRow[],
    dials: ArbiterDials,
    fx: { rate: number; bufferPct: number } | null,
    nowIso: string,
  ): { referenceMxnCents: number; source: string; capturedDate: string } | null {
    const candidates: ArbiterCandidate[] = arbiterCandidatesBySource(rows, (r) => this.liveMxnCents(r, fx));
    const robust = resolveRobustMarket(candidates, dials, nowIso);
    if (robust.robustMarketMxnCents == null || robust.medianSource == null || robust.freshestCapturedDate == null) {
      return null;
    }
    return {
      referenceMxnCents: robust.robustMarketMxnCents,
      source: robust.medianSource,
      capturedDate: robust.freshestCapturedDate,
    };
  }

  /**
   * 💰 v1.114⟨portada⟩ (§DYN.5.9) — el caso de revisión VIGENTE (`open`/`kept`, `review-vigente.ts`) de cada variante, por
   * `variantKey`: `cardProductId` y `sealedProductId` nulos (los que abre el candado del barrido), cualquier `axis`; si hubiera
   * dos, el de `createdAt` mayor. Lectura directa (sin ciclo con `PriceReviewService`). Lo leen la base congelada del barrido
   * (`arbiterDetailForKeys`) y la retención del cuerpo de venta (`SaleDecisionService.loadReferences`).
   */
  async vigenteReviewCases(
    keys: readonly { cardId: string; productType: ProductType; gradeKey: string; finish: Finish }[],
  ): Promise<Map<string, { baselineMxnCents: number | null; createdAt: Date }>> {
    const out = new Map<string, { baselineMxnCents: number | null; createdAt: Date }>();
    if (keys.length === 0) return out;
    const rows = await this.prisma.priceReviewCase.findMany({
      where: {
        status: vigenteStatusWhere(),
        cardProductId: null,
        sealedProductId: null,
        OR: keys.map((key) => ({ cardId: key.cardId, productType: key.productType, gradeKey: key.gradeKey, finish: key.finish })),
      },
      // Ascendente: el último que se escribe en el mapa es el de `createdAt` mayor.
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { cardId: true, productType: true, gradeKey: true, finish: true, baselineMxnCents: true, createdAt: true },
    });
    for (const c of rows) out.set(variantKey(c), { baselineMxnCents: c.baselineMxnCents, createdAt: c.createdAt });
    return out;
  }

  /**
   * 💰 v1.114⟨portada⟩ (API_CONTRACT §DYN.5.9, ARCHITECTURE §4.DYN (e)) — **LA RETENCIÓN DEL CANDADO EN LA VENTA.** Para cada
   * variante raw/graded con caso VIGENTE (`open`/`kept`) cuya referencia NO es el override tier 0, la referencia que entra al
   * cuerpo de venta (y que la fila exhibe, §DYN.5.5): `baselineMxnCents ≠ null ⇒ { priced, baselineMxnCents, capturedDate = día
   * de createdAt del caso }`; `null ⇒` el **mínimo fresco** (v1.114.3): la cotización de `priceMxnCents` menor de
   * `admittedFreshQuotes` (las que votarían en el árbitro), con su `capturedDate`; ninguna ⇒ `{ pending }` (⇒ `PRICE_PENDING`).
   * `kept` igual que `open`. ⛔ La compra NO pasa por aquí (su gate es `PriceReviewService.vigenteCaseVariantKeySet`). Las variantes
   * que no están en el mapa leen su referencia de siempre. ⛔ El sellado no tiene candado (fuera). ⛔ El override tier 0 sigue
   * ganando (fuera); el precio por pieza y M-30 ganan aguas abajo, en el cuerpo.
   *
   * El cuerpo lee el RESULTADO del candado (el caso), no `decideLock`: meter el árbol aquí exigiría la base de ayer y la
   * tolerancia en cada cálculo, y duplicaría el árbol (ARCHITECTURE §4.DYN (e)). Coste normal: UNA consulta (casos); la de
   * tier solo corre para las variantes con caso, y es la MISMA lectura de `getReferencesBatch` (un tier 0 gana ⇔ hay fila
   * manual en el conjunto filtrado, `isBetterRef`), así que «tier 0» significa aquí exactamente lo que significa al leer.
   */
  async saleRetentionFor(
    keys: readonly { cardId: string; productType: ProductType; gradeKey: string; finish: Finish }[],
  ): Promise<Map<string, PriceInfo>> {
    const out = new Map<string, PriceInfo>();
    const auto = keys.filter((k) => k.productType !== 'sealed');
    if (auto.length === 0) return out;
    const cases = await this.vigenteReviewCases(auto);
    if (cases.size === 0) return out;
    const held = auto.filter((k) => cases.has(variantKey(k)));
    const { manualKeys } = await this.getReferencesBatchWithTier(held);
    const retained = held.filter((k) => !manualKeys.has(variantKey(k)));
    const hasBase = (vk: string): boolean => {
      const b = cases.get(vk)!.baselineMxnCents;
      return b != null && b > 0;
    };
    // v1.114.3: las cotizaciones frescas admitidas solo se leen para las variantes SIN base (coste: cero sin ellas).
    const noBase = retained.filter((k) => !hasBase(variantKey(k)));
    const freshByKey = noBase.length > 0 ? await this.admittedFreshQuotes(noBase) : new Map<string, QuoteSnapshot[]>();
    for (const k of retained) {
      const vk = variantKey(k);
      const c = cases.get(vk)!;
      if (hasBase(vk)) {
        out.set(vk, { status: 'priced', referenceMxnCents: c.baselineMxnCents!, capturedDate: c.createdAt.toISOString().slice(0, 10) });
        continue;
      }
      // 💰 Sin base (v1.114.3, dueño HECHOS 2026-10-30 «…SIN base: opción A…»): el MÍNIMO fresco admitido, por cotización (no la
      // mediana ni la familia), con SU fecha; ninguno ⇒ `pending`. `open` y `kept` igual: el estado del caso no entra aquí.
      const min = freshByKey.get(vk)?.[0];
      out.set(vk, min ? { status: 'priced', referenceMxnCents: min.priceMxnCents, capturedDate: min.capturedDate } : { status: 'pending' });
    }
    return out;
  }

  /**
   * 💰 v1.91⟨precios⟩ / v1.114.3 — las filas `PriceReference` que el ÁRBITRO considera para cada variante (paso 1 de
   * `ARCHITECTURE §4.PRE (b)`): no manuales, de una fuente de `priceArbiterSources`, de mercado (`MONEY_REF_WHERE`), de
   * cualquier fecha (la frescura la decide `admittedFreshQuotes`). Una sola lectura para el barrido (`arbiterDetailForKeys`) y
   * para el mínimo fresco de la venta sin base (`admittedFreshQuotes` de abajo): ⛔ dos lecturas distintas serían dos filtros.
   */
  private async admittedQuoteRowsByKey(
    keys: readonly { cardId: string; productType: ProductType; gradeKey: string; finish: Finish }[],
    dials: ArbiterDials,
    /** Solo filas capturadas o confirmadas (`evidenceDate`) desde ese día; sin él, todo el histórico. */
    since?: Date,
  ): Promise<Map<string, RefRow[]>> {
    const byKey = new Map<string, RefRow[]>();
    if (keys.length === 0) return byKey;
    const wanted = new Set(keys.map((k) => variantKey(k)));
    // PPT-22-EXEMPT: filtra `source in admittedSources` del árbitro: PPT nunca vota (NON_VOTING_SOURCES), por construcción no devuelve filas PPT.
    const rows = await this.prisma.priceReference.findMany({
      where: {
        cardId: { in: [...new Set(keys.map((k) => k.cardId))] },
        productType: { in: [...new Set(keys.map((k) => k.productType))] },
        gradeKey: { in: [...new Set(keys.map((k) => k.gradeKey))] },
        finish: { in: [...new Set(keys.map((k) => k.finish))] },
        isManualOverride: false,
        source: { in: dials.admittedSources as PriceSource[] },
        // §REFERENCIA-HERMANA L1 (y con él L2/L3): solo la NORMAL vota su precio; ninguna versión hermana es evidencia de ella.
        AND: [MONEY_REF_WHERE, NORMAL_CARD_REF_WHERE, ...(since ? [{ OR: [{ capturedDate: { gte: since } }, { evidenceDate: { gte: since } }] }] : [])],
      },
      orderBy: { capturedDate: 'desc' },
      select: PRICE_REF_SELECT,
    });
    for (const r of rows) {
      const k = variantKey(r);
      if (!wanted.has(k)) continue;
      const arr = byKey.get(k);
      if (arr) arr.push(r);
      else byKey.set(k, [r]);
    }
    return byKey;
  }

  /**
   * §FRENO-RETENCION §2, renglones `run` del resumen de las 08:00 — por variante, el mercado VIGENTE (la mejor fila admitida,
   * `isBetterRef`) y el ANTERIOR de su MISMA serie (fuente y producto): la última capturada antes del día (UTC) del fallo. Solo
   * informa; no decide dinero. ⛔ No recorre el histórico: solo filas capturadas o confirmadas desde `PREVIOUS_MARKET_DAYS` antes
   * del fallo (un precio que no cambia sigue confirmándose en `evidenceDate`). Una lectura de `PriceReference` por cada 500 claves.
   */
  async marketMovesSince(
    items: readonly { key: { cardId: string; productType: ProductType; gradeKey: string; finish: Finish }; failedAt: Date }[],
  ): Promise<Map<string, { fromMxnCents: number | null; toMxnCents: number | null }>> {
    const out = new Map<string, { fromMxnCents: number | null; toMxnCents: number | null }>();
    if (items.length === 0) return out;
    const dials = await this.loadArbiterDialsSafe();
    const fx = await this.fxSnapshotSafe();
    const day = (d: Date): string => d.toISOString().slice(0, 10);
    for (let i = 0; i < items.length; i += MARKET_MOVES_BATCH) {
      const batch = items.slice(i, i + MARKET_MOVES_BATCH);
      const oldest = Math.min(...batch.map((x) => x.failedAt.getTime()));
      const since = new Date(`${day(new Date(oldest - PREVIOUS_MARKET_DAYS * 86_400_000))}T00:00:00.000Z`);
      const byKey = await this.admittedQuoteRowsByKey(batch.map((x) => x.key), dials, since);
      for (const { key, failedAt } of batch) {
        const vk = variantKey(key);
        const rows = byKey.get(vk) ?? [];
        const current = pickBestRef(rows);
        const failedDay = day(failedAt);
        let previous: RefRow | null = null;
        for (const r of rows) {
          if (!current || r.source !== current.source || r.cardProductId !== current.cardProductId || day(r.capturedDate) >= failedDay) continue;
          if (!previous || r.capturedDate > previous.capturedDate) previous = r;
        }
        out.set(vk, {
          fromMxnCents: previous ? this.liveMxnCents(previous, fx) : null,
          toMxnCents: current ? this.liveMxnCents(current, fx) : null,
        });
      }
    }
    return out;
  }

  /**
   * 💰 v1.114.3⟨portada⟩ (API_CONTRACT §DYN.5.9 «Sin base»; pseudofirma `admittedFreshQuotes(variantKey, now): Quote[]`, aquí en
   * lote) — por `variantKey`, las cotizaciones que VOTARÍAN en el árbitro en `now`: la lectura del barrido
   * (`admittedQuoteRowsByKey`), una por fuente (`arbiterCandidatesBySource`, MXN vivo) y el filtro único `admittedFreshQuotes`
   * de `common/robust-market.ts` (fuentes del dial, sin `pokemontcg_io`/PPT/manual, frescas). Ordenadas: el mínimo es `[0]`.
   * Variante sin ninguna ⇒ ausente del mapa.
   */
  async admittedFreshQuotes(
    keys: readonly { cardId: string; productType: ProductType; gradeKey: string; finish: Finish }[],
    now: Date = new Date(),
  ): Promise<Map<string, QuoteSnapshot[]>> {
    const out = new Map<string, QuoteSnapshot[]>();
    if (keys.length === 0) return out;
    const dials = await this.loadArbiterDialsSafe();
    const fx = await this.fxSnapshotSafe();
    const nowIso = now.toISOString().slice(0, 10);
    for (const [k, rows] of await this.admittedQuoteRowsByKey(keys, dials)) {
      const quotes = admittedFreshQuotesOf(
        arbiterCandidatesBySource(rows, (r) => this.liveMxnCents(r, fx)),
        dials,
        nowIso,
      );
      if (quotes.length > 0) out.set(k, quotes);
    }
    return out;
  }

  /**
   * v1.91⟨precios⟩ (M-75, §PRE.C / ARCHITECTURE §4.PRE (c)) — DETALLE del árbitro por variante para el
   * CANDADO del barrido/reconcile: devuelve por clave el `RobustResult` de HOY y la `baseline` (último
   * valor SANO de mercado ANTES de hoy). 💰 DINERO. El candado (`decideLock`) decide publicar-auto vs
   * abrir caso con estos dos números.
   *
   * **baseline** = la mediana robusta de las cotizaciones admitidas con `capturedDate < hoy` (el valor
   * que la tienda servía ANTES del barrido de hoy). `null` ⇒ la variante nunca tuvo valor sano (set
   * nuevo) ⇒ sin base contra qué medir el salto (§4.PRE (c)).
   */
  async arbiterDetailForKeys(
    keys: { cardId: string; productType: ProductType; gradeKey: string; finish: Finish }[],
  ): Promise<Map<string, { result: ReturnType<typeof resolveRobustMarket>; baselineMxnCents: number | null }>> {
    const out = new Map<string, { result: ReturnType<typeof resolveRobustMarket>; baselineMxnCents: number | null }>();
    if (keys.length === 0) return out;
    const dials = await this.loadArbiterDialsSafe();
    const fx = await this.fxSnapshotSafe();
    const nowIso = new Date().toISOString().slice(0, 10);
    const byKey = await this.admittedQuoteRowsByKey(keys, dials);
    // ⭐ v1.91⟨precios⟩ errata (cuestión D, §4.PRE (c)) + v1.114 (§DYN.5.9) — BASE CONGELADA mientras hay caso VIGENTE
    // (`open` o `kept`). La base NO es la robusta de ayer recomputada: es el ÚLTIMO VALOR SANO que la tienda PUBLICÓ, el
    // `baselineMxnCents` que el caso guardó al abrirse. Sin esto, un pico de UNA fuente que persiste DOS barridos haría que el
    // día 2 las quotes de ayer YA incluyeran el pico ⇒ base≈pico ⇒ jumpFactor≈1 ⇒ publica y auto-supersede el caso que el día 1
    // retuvo. `kept` cuenta igual (v1.114): «conservar» sigue reteniendo hasta que el mercado se asiente.
    const frozenBaseByKey = new Map<string, number | null>();
    for (const [k, c] of await this.vigenteReviewCases(keys)) frozenBaseByKey.set(k, c.baselineMxnCents);

    for (const [k, krows] of byKey) {
      // errata E-CI (§PRE.B): UNA cotización por FUENTE (no por fila), vía `isBetterRef`.
      const toCand = (rs: RefRow[]): ArbiterCandidate[] => arbiterCandidatesBySource(rs, (r) => this.liveMxnCents(r, fx));
      const result = resolveRobustMarket(toCand(krows), dials, nowIso);
      // Si hay caso vigente ⇒ base CONGELADA (`caso.baselineMxnCents`). Si NO ⇒ la robusta de ayer (que,
      // sin caso vigente, SÍ fue la publicada y sana).
      let baseline: number | null;
      if (frozenBaseByKey.has(k)) {
        baseline = frozenBaseByKey.get(k) ?? null;
      } else {
        const prior = krows.filter((r) => r.capturedDate.toISOString().slice(0, 10) < nowIso);
        baseline = prior.length > 0 ? resolveRobustMarket(toCand(prior), dials, nowIso).robustMarketMxnCents : null;
      }
      out.set(k, { result, baselineMxnCents: baseline });
    }
    return out;
  }

  /**
   * §AUTO-ENLACE §9.6 — el MISMO árbitro y la MISMA base que `arbiterDetailForKeys`, pero con una cotización CANDIDATA aún NO escrita
   * (la de `tcgcsv_singles` que el job/`link-repair`/confirmación quiere publicar). Sirve para decidir el candado ANTES de tocar
   * `PriceReference` (una variante retenida no debe ser legible por la lectura legada). Sin escribir nada. `baselineMxnCents` = base
   * congelada del caso vigente, o la robusta de las cotizaciones de días anteriores; `null` ⇒ la variante nunca tuvo valor sano.
   */
  async arbiterPreviewWithCandidates(
    items: { key: { cardId: string; productType: ProductType; gradeKey: string; finish: Finish }; candidate: ArbiterCandidate }[],
  ): Promise<Map<string, { result: ReturnType<typeof resolveRobustMarket>; baselineMxnCents: number | null }>> {
    const out = new Map<string, { result: ReturnType<typeof resolveRobustMarket>; baselineMxnCents: number | null }>();
    if (items.length === 0) return out;
    const keys = items.map((i) => i.key);
    const dials = await this.loadArbiterDialsSafe();
    const fx = await this.fxSnapshotSafe();
    const nowIso = new Date().toISOString().slice(0, 10);
    const byKey = await this.admittedQuoteRowsByKey(keys, dials);
    const frozen = new Map<string, number | null>();
    for (const [k, c] of await this.vigenteReviewCases(keys)) frozen.set(k, c.baselineMxnCents);
    for (const it of items) {
      const k = variantKey(it.key);
      const rows = byKey.get(k) ?? [];
      const toCand = (rs: RefRow[]): ArbiterCandidate[] => arbiterCandidatesBySource(rs, (r) => this.liveMxnCents(r, fx));
      const others = toCand(rows).filter((c) => c.source !== it.candidate.source);
      const result = resolveRobustMarket([...others, it.candidate], dials, nowIso);
      let baseline: number | null;
      if (frozen.has(k)) baseline = frozen.get(k) ?? null;
      else {
        const prior = rows.filter((r) => r.capturedDate.toISOString().slice(0, 10) < nowIso);
        baseline = prior.length > 0 ? resolveRobustMarket(toCand(prior), dials, nowIso).robustMarketMxnCents : null;
      }
      out.set(k, { result, baselineMxnCents: baseline });
    }
    return out;
  }

  /**
   * v1.x-fx-live — Convierte UNA fila `PriceReference` al MXN VIGENTE.
   *
   * Regla de distinción "referencia de mercado viva" vs "precio histórico/aceptado":
   *  - `priceUsdCents != null` y NO es override manual → REFERENCIA DE MERCADO en USD: se recalcula
   *    con la FX vigente (`fx`) → cambiar `fx_manual_override_rate`/Banxico mueve el precio AL
   *    INSTANTE, sin re-sync. El `priceMxnCents` almacenado queda solo como fallback money-safe.
   *  - `isManualOverride=true` (override del admin en MXN, `priceUsdCents=null`) → CONGELADO (el admin
   *    fijó pesos a mano; no se toca).
   *  - `priceUsdCents=null` sin override (proveedor nativo en MXN) → CONGELADO (no hay FX que aplicar).
   *
   * Money-safe: si `fx` es `null` (fallo de FX) o el recomputo no resulta finito y > 0, cae al
   * `priceMxnCents` almacenado (invariante `market > 0`; nunca se anula la referencia).
   */
  liveMxnCents(
    ref: { priceMxnCents: number; priceUsdCents: number | null; isManualOverride: boolean },
    fx: { rate: number; bufferPct: number } | null,
  ): number {
    if (fx == null || ref.priceUsdCents == null || ref.isManualOverride) return ref.priceMxnCents;
    const live = usdToMxnCents(ref.priceUsdCents, fx.rate, fx.bufferPct);
    return Number.isFinite(live) && live > 0 ? live : ref.priceMxnCents;
  }

  /**
   * Lee la referencia vigente más reciente (sin filtro de fecha, `capturedDate desc`) para una
   * carta/tipo/grado/ACABADO, en paridad con la valuación del cliente (HoldingDTO).
   * v1.6-finish: `finish` es una columna ortogonal a `gradeKey` (default `normal` para
   * graded/sealed y compatibilidad). Cada acabado tiene su propia PriceReference.
   *
   * v1.x-fx-live: si la referencia es de MERCADO en USD, `referenceMxnCents` se RECALCULA con la FX
   * vigente (`liveMxnCents`), no con el `priceMxnCents` congelado en la ingesta.
   */
  async getReference(
    cardId: string,
    productType: ProductType,
    gradeKey: string,
    finish: Finish = 'normal',
  ): Promise<PriceInfo> {
    // P-53 ALTO-4 (§3) — DELEGA en `getReferencesBatch`. Antes hacía DOS `findMany` (bloque reciente
    // CAPADO por `capturedDate` crudo con `take: SAME_DAY_REF_CANDIDATES` ⊕ lectura dirigida de
    // manuales). Ese `take:32` por `capturedDate` CRUDO era el vector del bug: bajo write-on-change el
    // escritor CONGELA el `capturedDate` de la primaria buena (solo avanza `evidenceDate`), así que una
    // primaria con `capturedDate` viejo + `evidenceDate=hoy` caía FUERA del top-32 y una automática PEOR
    // con `capturedDate` reciente la vencía (inversión §4.27f). `getReferencesBatch` mide la ventana por
    // FRESCURA EFECTIVA `COALESCE(evidenceDate,capturedDate)` (F1, ya en gates), conserva la candidata
    // PERENNE manual (`is_manual OR …`) y cierra con el MISMO `isBetterRef`/`liveMxnCents`/FX viva.
    // Delegar (no replicar) hace que single-item (checkout, buylist) y lote NO puedan volver a divergir.
    const item = { cardId, productType, gradeKey, finish };
    const batch = await this.getReferencesBatch([item]);
    return batch.get(variantKey(item)) ?? { status: 'pending' };
  }

  /**
   * §PRICE-PATTERN — las cartas (de `cardIds`) que tienen ≥ 1 producto `variant` en ese ACABADO: el ÚNICO alcance del cambio de lectura
   * (preferencia de producto, desempate por id externo, ambigüedad). Lo usan la lectura del valor de set y el job.
   */
  async cardIdsWithVariant(cardIds: readonly string[], finish: Finish): Promise<Set<string>> {
    if (cardIds.length === 0) return new Set();
    const rows = await this.prisma.$queryRaw<{ cardId: string }[]>(Prisma.sql`
      SELECT DISTINCT "cardId" FROM "CardProduct"
      WHERE "cardId" IN (${Prisma.join([...cardIds])}) AND "kind" = 'variant'::"CardProductKind" AND ${finish}::"Finish" = ANY ("finishes")`);
    return new Set(rows.map((r) => r.cardId));
  }

  /**
   * v1.30 (M-32, §4.29) — Resuelve un `CardProduct` por su `tcgplayerProductId` (== el productId que
   * el front recibió en `CardProductDTO.productId`/`separateProducts`, NO el UUID interno). Lectura pura:
   * devuelve la fila o `null` (el caller decide el error PRODUCT_NOT_FOUND / valida que cuelgue del
   * cardId → PRODUCT_CARD_MISMATCH). Reusa el `@unique tcgplayerProductId` de M-31 (§4.27b).
   */
  async findCardProductByTcgId(tcgplayerProductId: number): Promise<CardProduct | null> {
    // PROJECTION-EXEMPT: lectura interna de resolución (`findCardProductByTcgId`); el caller decide
    // PRODUCT_NOT_FOUND / PRODUCT_CARD_MISMATCH y proyecta lo que expone (`CardProductDTO`).
    return this.prisma.cardProduct.findUnique({ where: { tcgplayerProductId } });
  }

  /**
   * v1.51 (M-46, §4.39e/f) — hermana EN LOTE de `findCardProductByTcgId`: **UNA** query para N
   * productos. Existe porque la mesa de decisión y la emisión de la oferta resuelven las N líneas de
   * una solicitud de golpe; con la versión single serían N `findUnique` en una pantalla que se abre
   * por cada solicitud. Misma lectura pura: devuelve lo que hay, y el caller decide
   * `PRODUCT_NOT_FOUND` / `PRODUCT_CARD_MISMATCH`.
   */
  async findCardProductsByTcgIds(tcgplayerProductIds: number[]): Promise<Map<number, CardProduct>> {
    const ids = [...new Set(tcgplayerProductIds)];
    if (ids.length === 0) return new Map();
    // PROJECTION-EXEMPT: misma lectura interna de resolución que `findCardProductByTcgId`.
    const rows = await this.prisma.cardProduct.findMany({ where: { tcgplayerProductId: { in: ids } } });
    return new Map(rows.map((r) => [r.tcgplayerProductId, r]));
  }

  /**
   * v1.116⟨ids⟩ (§IDS.2, D-IDS-C) — los productos de LIGA (`kind = stamped`) entre estos `tcgplayerProductId`, en UNA query.
   * Un id que no está en el mapa no es versión de liga (set_base, promo, deck_exclusive o inexistente).
   */
  async stampedProductIds(): Promise<number[]> {
    // PROJECTION-EXEMPT: solo ids (filtros internos «sin liga» de binder y listados admin).
    const rows = await this.prisma.cardProduct.findMany({ where: { kind: 'stamped' }, select: { tcgplayerProductId: true } });
    return rows.map((r) => r.tcgplayerProductId);
  }

  /** §BURBUJAS — ids de producto de liga (`stamped`) y de patrón, resueltos UNA vez (los reutiliza `defaultVersionWhere`). */
  async versionProductIds(): Promise<{ stamped: number[]; pattern: number[] }> {
    // §BALL (CB-22, BALL-33): una pieza con producto de PATRÓN tampoco es «inglés sin liga».
    const patternRows = await this.prisma.cardProduct.findMany({ where: { kind: 'variant', pattern: { not: null } }, select: { tcgplayerProductId: true } });
    return { stamped: await this.stampedProductIds(), pattern: patternRows.map((r) => r.tcgplayerProductId) };
  }

  /** v1.116⟨ids⟩ (§IDS.0 I-6) — `where` de «inglés sin liga» (binder/master set, buylist): idioma `en` y producto que no es de liga ni de patrón. `resolved` evita repetir las consultas de ids. */
  async defaultVersionWhere(resolved?: { stamped: number[]; pattern: number[] }): Promise<Prisma.InventoryItemWhereInput> {
    const v = resolved ?? (await this.versionProductIds());
    const ids = [...v.stamped, ...v.pattern];
    return ids.length === 0
      ? { language: 'en' }
      : { language: 'en', OR: [{ cardProductId: null }, { cardProductId: { notIn: ids } }] };
  }

  /**
   * 💰 v1.116.2⟨ids⟩ (API_CONTRACT §IDS.2 «Producto separado», D-IDS-1, IDS-B17): los `tcgplayerProductId` entre estos que son
   * `promo`/`deck_exclusive`. Una pieza de esos productos ⛔ nunca toma la referencia de la base: queda `pending` (falla cerrada).
   */
  async findSeparateProductIds(tcgplayerProductIds: readonly (number | null | undefined)[]): Promise<Set<number>> {
    const ids = [...new Set(tcgplayerProductIds.filter((n): n is number => n != null))];
    if (ids.length === 0) return new Set();
    // PROJECTION-EXEMPT: solo ids, para el cuerpo de venta.
    const rows = await this.prisma.cardProduct.findMany({
      where: { tcgplayerProductId: { in: ids }, kind: { in: ['promo', 'deck_exclusive'] } },
      select: { tcgplayerProductId: true },
    });
    return new Set(rows.map((r) => r.tcgplayerProductId));
  }

  async findStampedProducts(
    tcgplayerProductIds: readonly (number | null | undefined)[],
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<Map<number, StampRef>> {
    const ids = [...new Set(tcgplayerProductIds.filter((n): n is number => n != null))];
    if (ids.length === 0) return new Map();
    // PROJECTION-EXEMPT: lectura interna de resolución de versión; se proyecta a `StampRef`.
    const rows = await db.cardProduct.findMany({
      where: { tcgplayerProductId: { in: ids }, OR: [{ kind: 'stamped' }, { kind: 'variant', pattern: { not: null } }] },
      select: { id: true, tcgplayerProductId: true, kind: true, stampType: true, stampLabel: true, finishes: true, inheritsBase: true, pattern: true, patternLabel: true },
    });
    const refFinish = await patternRefFinishes(db, rows.filter((r) => r.kind === 'variant').map((r) => r.id));
    const out = new Map<number, StampRef>();
    for (const r of rows) {
      if (r.kind === 'variant') {
        out.set(r.tcgplayerProductId, {
          productId: r.tcgplayerProductId,
          internalId: r.id,
          type: 'event_promo', // marcador (ver `StampRef.pattern`)
          label: r.patternLabel,
          finishes: [PATTERN_FINISH],
          inheritsBase: false,
          pattern: { code: r.pattern!, label: r.patternLabel ?? r.pattern!, refFinish: refFinish.get(r.id) ?? 'holofoil' },
        });
        continue;
      }
      if (r.stampType == null) continue; // el CHECK de M-95b lo impide; defensivo
      out.set(r.tcgplayerProductId, {
        productId: r.tcgplayerProductId,
        internalId: r.id,
        type: r.stampType,
        label: r.stampLabel,
        finishes: r.finishes,
        inheritsBase: r.inheritsBase,
      });
    }
    return out;
  }

  /**
   * §BALL (API_CONTRACT_BALL §3.1) — los productos de PATRÓN de cada carta, UNO por (carta, código): con varios, gana el de MENOR precio de mercado
   * (raw NM, cualquier acabado; los sin precio al final) y desempata `tcgplayerProductId` asc. Misma forma que `findStampedProducts` (StampRef con `pattern`).
   * Es la ÚNICA lista de «versiones de patrón» de una carta: alta, cotizador, buylist y catálogo la leen de aquí.
   */
  async findPatternStampRefs(cardIds: readonly string[]): Promise<Map<string, StampRef[]>> {
    const out = new Map<string, StampRef[]>();
    const ids = [...new Set(cardIds)];
    if (ids.length === 0) return out;
    const prods = await this.prisma.cardProduct.findMany({
      where: { cardId: { in: ids }, kind: 'variant', pattern: { not: null } },
      select: { tcgplayerProductId: true, id: true, cardId: true, pattern: true },
    });
    if (prods.length === 0) return out;
    const prices = await this.prisma.priceReference.groupBy({
      by: ['cardProductId'],
      where: { cardProductId: { in: prods.map((p) => p.id) }, productType: 'raw', gradeKey: 'raw:NM', priceMxnCents: { gt: 0 }, ...MONEY_REF_WHERE },
      _min: { priceMxnCents: true },
    });
    const min = new Map(prices.map((p) => [p.cardProductId, p._min.priceMxnCents]));
    const winner = new Map<string, (typeof prods)[number]>();
    for (const p of prods) {
      const k = `${p.cardId}|${p.pattern}`;
      const cur = winner.get(k);
      const a = min.get(p.id) ?? Number.POSITIVE_INFINITY;
      const b = cur ? (min.get(cur.id) ?? Number.POSITIVE_INFINITY) : 0;
      if (!cur || a < b || (a === b && p.tcgplayerProductId < cur.tcgplayerProductId)) winner.set(k, p);
    }
    const refs = await this.findStampedProducts([...winner.values()].map((w) => w.tcgplayerProductId));
    for (const w of [...winner.values()].sort((x, y) => x.tcgplayerProductId - y.tcgplayerProductId)) {
      const r = refs.get(w.tcgplayerProductId);
      if (r) out.set(w.cardId, [...(out.get(w.cardId) ?? []), r]);
    }
    return out;
  }

  /**
   * §BALL BALL-S2 (CB-17): el `tcgplayerProductId` CANÓNICO de un producto de patrón. Con dos productos del mismo (carta, código) gana el de MENOR precio
   * (`findPatternStampRefs`, la única regla); un id perdedor se SUSTITUYE por el ganador (el más caro nunca se usa). Cualquier otro id vuelve igual.
   */
  async canonicalProductId(tcgplayerProductId: number): Promise<number> {
    const cp = await this.prisma.cardProduct.findUnique({ where: { tcgplayerProductId }, select: { cardId: true, kind: true, pattern: true } });
    if (!cp || cp.kind !== 'variant' || cp.pattern == null) return tcgplayerProductId;
    const win = ((await this.findPatternStampRefs([cp.cardId])).get(cp.cardId) ?? []).find((r) => r.pattern!.code === cp.pattern);
    return win ? win.productId : tcgplayerProductId;
  }

  /**
   * v1.30 (M-32, §4.29b) — Referencia de mercado de un producto SEPARADO: `PriceReference` filtrada por
   * ESE `cardProductId` (UUID interno de M-31), no por (cardId, finish) del set_base. Su precio propio
   * (source `tcgcsv_singles` primario, override/PPT si aplica). Sin fila ⇒ `pending` («—», nunca 0,
   * misma invariante H1/H2/H3). FX recalculada al vuelo como en `getReference`.
   */
  async getReferenceByCardProduct(
    cardProductInternalId: string,
    productType: ProductType,
    gradeKey: string,
    finish: Finish = 'normal',
  ): Promise<PriceInfo> {
    // P-53 ALTO-4 (§3) — DELEGA en `getReferencesByCardProductBatch` (F6). Antes hacía DOS `findMany`
    // (bloque reciente CAPADO por `capturedDate` crudo con `take: SAME_DAY_REF_CANDIDATES` ⊕ manuales
    // dirigidas). El `take:32` por `capturedDate` CRUDO era el mismo vector que en `getReference`: bajo
    // write-on-change la primaria buena con `capturedDate` congelado + `evidenceDate=hoy` podía caer
    // fuera del top-32 y perder contra un fallback peor con `capturedDate` reciente. La hermana de lote
    // LEE SIN COTA (todas las filas de la clave, incluidas las manuales perennes) y reduce con el mismo
    // `isBetterRef` (que mide frescura por `evidenceDate ?? capturedDate`): sin `take`, sin corte por
    // `capturedDate` crudo, misma FX viva y mismo `PriceInfo`. Camino de buylist de producto separado.
    const item = { cardProductId: cardProductInternalId, productType, gradeKey, finish };
    const batch = await this.getReferencesByCardProductBatch([item]);
    return batch.get(cardProductRefKey(item)) ?? { status: 'pending' };
  }

  /**
   * v1.16-master-set (§4.17c) — cierra **RB-8/BE-4/D3**. Resuelve la "referencia vigente = MÁS
   * RECIENTE por acabado" para N ítems en **1** query (en vez de N `getReference`). Devuelve un
   * `Map` clave `cardId|productType|gradeKey|finish` → PriceInfo (missing = pending).
   *
   * Misma regla de valuación que `getReference` (sin filtro de fecha, `capturedDate desc`, primera
   * fila por clave). La usan `bulk-publish` y `fetchSellable` (pago mínimo de BE-25); disponible para
   * `holdings`/`ownedItemRefs`/`inventoryValue` (deuda diferida, misma dirección).
   */
  async getReferencesBatch(
    items: { cardId: string; productType: ProductType; gradeKey: string; finish: Finish }[],
    opts: ReadOpts = {},
  ): Promise<Map<string, PriceInfo>> {
    return (await this.getReferencesBatchWithTier(items, opts)).refs;
  }

  /**
   * 💰 v1.114⟨portada⟩ (§DYN.5.9) — `getReferencesBatch` MÁS el conjunto de claves cuya referencia es el override manual
   * (tier 0, `isManualOverride ∨ source='manual'`). Misma consulta y mismo resultado (`refs` ES lo que devuelve
   * `getReferencesBatch`); lo único nuevo es decir QUÉ tier ganó, que `PriceInfo` no lleva. Lo usa el cuerpo de venta para
   * aplicar la retención del candado solo al mercado AUTOMÁTICO: el override tier 0 sigue ganando con caso vigente.
   */
  async getReferencesBatchWithTier(
    items: { cardId: string; productType: ProductType; gradeKey: string; finish: Finish }[],
    opts: ReadOpts = {},
  ): Promise<{ refs: Map<string, PriceInfo>; manualKeys: Set<string> }> {
    const map = new Map<string, PriceInfo>();
    const manualKeys = new Set<string>();
    if (items.length === 0) return { refs: map, manualKeys };
    // P-30 H2: MISMA fuente de clave que el consumidor (`variantKey`). Producir e indexar el Map con el
    // helper compartido garantiza que el `.get()` del consumidor caiga en la misma entrada (round-trip).
    const keyOf = (i: { cardId: string; productType: ProductType; gradeKey: string; finish: Finish }) =>
      variantKey(i);
    const wanted = new Set(items.map(keyOf));
    // ⭐⭐ H-PERF-1 (perf-catalog-2, MONEY-SAFE) — **PODA DEL HISTÓRICO EN LA BD, NO EN NODE.**
    //
    // El `findMany` anterior traía `orderBy capturedDate desc` **SIN cota de fecha**: para cada carta
    // del catálogo materializaba TODA su historia de precios (una fila por día por acabado) y luego
    // `isBetterRef` elegía la vigente en memoria. Medido a escala local (3.000 publicadas × 60 días =
    // 180.000 filas de `PriceReference`): `getReferencesBatch` tardaba **~2.300 ms** (BD ~590 ms de
    // Seq Scan + external-merge Sort a disco, y ~1.700 ms de Node iterando 180.000 objetos) para
    // devolver **3.000** entradas — un sobre-lectura de **60×** (= nº de días de historia).
    //
    // ⛔ Money-safe por CONSTRUCCIÓN, no por confianza. La decisión sigue siendo `isBetterRef` INTACTA:
    // esta query NO elige la vigente, solo **descarta filas que NO PUEDEN ganar** y deja que el mismo
    // reduce de siempre desempate el resto. Prueba de que el resultado no cambia: toda fila excluida
    // está DOMINADA por una incluida bajo `isBetterRef`, así que el máximo no se mueve —
    //   · TIER MANUAL (`isManualOverride ∨ source='manual'`): se incluyen TODAS (candidata perenne
    //     cross-day de §4.27f-2; el reduce elige la más reciente entre ellas).
    //   · TIER AUTOMÁTICO: solo las del `capturedDate` MÁXIMO por clave. Una automática de un día
    //     anterior SIEMPRE pierde contra la del día máximo de su clave (mismo tier ⇒ gana la más
    //     fresca, isBetterRef paso 2), y esa fila máxima SÍ está incluida ⇒ descartarla no cambia nada.
    //   Los empates del mismo día (que por el `@@unique(…,capturedDate,cardProductId)` solo difieren en
    //   `cardProductId`) llegan TODOS al reduce, que aplica sourceRank/NULLS-LAST como hasta hoy.
    // El WHERE es idéntico al anterior (MONEY_REF_WHERE + BASE_CARD_REF_WHERE, aquí en SQL con el mismo
    // LEFT JOIN a CardProduct que expresa el `OR cardProductId IS NULL`). Verificado byte-a-byte contra
    // el algoritmo previo sobre datos adversarios (manual cross-day, multi-fuente y multi-cardProduct el
    // mismo día, `graded_estimate` excluido): `test/pricing.references-batch-history-prune.*`.
    const cardIds = [...new Set(items.map((i) => i.cardId))];
    const productTypes = [...new Set(items.map((i) => i.productType as string))];
    const gradeKeys = [...new Set(items.map((i) => i.gradeKey))];
    const finishes = [...new Set(items.map((i) => i.finish as string))];
    const arbiterDials = await this.loadArbiterDialsSafe();
    const pptCutoffDay = pptFreshnessCutoffDay();
    const rows = await (opts.client ?? this.prisma).$queryRaw<
      {
        cardId: string;
        productType: ProductType;
        gradeKey: string;
        finish: Finish;
        priceMxnCents: number;
        priceUsdCents: number | null;
        isManualOverride: boolean;
        source: string;
        capturedDate: Date;
        cardProductId: string | null;
        evidenceDate: Date | null;
        productExtId: number | null;
        productName: string | null;
        cardName: string;
        cardTcgplayerId: string | null;
        variantCombo: boolean;
        productKind: string | null;
      }[]
    >(Prisma.sql`
      WITH filtered AS (
        SELECT pr."cardId", pr."productType", pr."gradeKey", pr."finish",
               pr."priceMxnCents", pr."priceUsdCents", pr."isManualOverride",
               pr."source", pr."capturedDate", pr."cardProductId", pr."evidenceDate",
               (pr."isManualOverride" OR pr."source" = 'manual') AS is_manual,
               cp."tcgplayerProductId" AS "productExtId", cp."name" AS "productName", cp."kind"::text AS "productKind",
               COALESCE(cp."kind" = 'variant'::"CardProductKind", false) AS is_variant_row,
               c."name" AS "cardName", c."tcgplayerId" AS "cardTcgplayerId",
               EXISTS (SELECT 1 FROM "CardProduct" v
                        WHERE v."cardId" = pr."cardId" AND v."kind" = 'variant'::"CardProductKind" AND pr."finish" = ANY (v."finishes")) AS "variantCombo"
        FROM "PriceReference" pr
        LEFT JOIN "CardProduct" cp ON cp."id" = pr."cardProductId"
        JOIN "Card" c ON c."id" = pr."cardId"
        WHERE pr."cardId" IN (${Prisma.join(cardIds)})
          AND pr."productType"::text IN (${Prisma.join(productTypes)})
          AND pr."gradeKey" IN (${Prisma.join(gradeKeys)})
          AND pr."finish"::text IN (${Prisma.join(finishes)})
          AND pr."refKind" = 'market'::"PriceRefKind"
          ${pptStaleOrUnlinkedExclusion(pptCutoffDay)}
          AND (pr."cardProductId" IS NULL
               OR cp."kind" IN ('set_base'::"CardProductKind", 'other'::"CardProductKind")
               -- §PRICE-PATTERN v2 (6.1): las filas de productos variant se TRAEN (la más vigente por producto y clave) y la función única
               -- effectiveVariantKeys decide abajo, en Node, cuáles valen (el patrón único de su acabado). El resto se descarta.
               OR cp."kind" = 'variant'::"CardProductKind")
      ),
      ranked AS (
        -- P-53 ALTO-3 (§3): la ventana de frescura del TIER AUTOMATICO se mide por FRESCURA EFECTIVA
        -- COALESCE(evidenceDate, capturedDate) -- el MISMO predicado del escritor diario. Sin esto, un
        -- fallback de menor precedencia con capturedDate=HOY fijaba max_auto_date=HOY y EXCLUIA la
        -- primaria buena (capturedDate viejo + evidenceDate=HOY, que el escritor congela), invirtiendo
        -- la precedencia 4.27f. Con evidenceDate=null (filas legadas) COALESCE = capturedDate => ventana
        -- IDENTICA a hoy (CA-10).
        SELECT filtered.*,
               MAX(CASE WHEN NOT is_manual AND NOT is_variant_row THEN COALESCE("evidenceDate", "capturedDate") END)
                 OVER (PARTITION BY "cardId", "productType", "gradeKey", "finish") AS max_auto_date,
               ROW_NUMBER() OVER (PARTITION BY "cardProductId", "productType", "gradeKey", "finish"
                                  ORDER BY COALESCE("evidenceDate", "capturedDate") DESC, "capturedDate" DESC) AS variant_rn
        FROM filtered
      )
      SELECT "cardId", "productType", "gradeKey", "finish",
             "priceMxnCents", "priceUsdCents", "isManualOverride",
             "source", "capturedDate", "cardProductId", "evidenceDate",
             "productExtId", "productName", "cardName", "cardTcgplayerId", "variantCombo", "productKind"
      FROM ranked
      WHERE is_manual
         OR (NOT is_variant_row AND COALESCE("evidenceDate", "capturedDate") = max_auto_date)
         OR (is_variant_row AND variant_rn = 1)
    `);
    // §PRICE-PATTERN v2 (6.1): ÚNICA función de «variante efectiva» (la misma del reconciliador y del job). Un `variant` no manual que no valga se descarta.
    const effVariantAll = effectiveVariantKeys(
      rows.map((r) => ({ cardId: r.cardId, productType: r.productType, gradeKey: r.gradeKey, finish: r.finish, cardProductId: r.cardProductId, kind: r.productKind, tcgplayerProductId: r.productExtId, cents: Number(r.priceMxnCents) })),
    );
    // §BALL (3.3): el «Holofoil disfrazado» solo vale para combos con piezas vivas sin versión (red de lectura); el resto no inventa precio.
    const effVariant = await restrictEffectiveToLivePieces(opts.client ?? this.prisma, rows, effVariantAll);
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = rows[i];
      if (r.productKind !== 'variant' || r.isManualOverride || r.source === 'manual') continue;
      if (!effVariant.has(effectiveVariantKey({ cardProductId: r.cardProductId!, productType: r.productType, gradeKey: r.gradeKey, finish: r.finish }))) rows.splice(i, 1);
    }
    // §PRICE-PATTERN: la preferencia de producto sale de los datos del JOIN (ancla de la carta ⇒ nombre exacto ⇒ resto).
    for (const r of rows as (typeof rows[number] & RefRow)[]) {
      // Fuera de un combo con `variant` NO se pone ni preferencia ni id externo ⇒ `isBetterRef` decide como siempre (incluido el uuid).
      if (!r.variantCombo) {
        r.productExtId = null;
        r.productPref = undefined;
        continue;
      }
      if (r.cardProductId != null && r.productExtId != null && r.productName != null) {
        r.productPref = productPreferenceOf({ tcgplayerProductId: r.productExtId, name: r.productName }, { tcgplayerId: r.cardTcgplayerId, name: r.cardName });
      }
    }
    // v1.x-fx-live: FX izada UNA vez por request (no por ítem) para el recomputo al vuelo.
    const fx = opts.fx !== undefined ? opts.fx : await this.fxSnapshotSafe();
    // v1.29: agrupa por clave y elige la MEJOR fila por precedencia (override > tcgcsv_singles > PPT),
    // no simplemente «la primera del orden desc» (que podía mezclar fuentes del mismo día).
    const bestByKey = new Map<string, (typeof rows)[number]>();
    // v1.91⟨precios⟩ (M-75, §PRE.B): TODAS las filas por clave para el ÁRBITRO DE MEDIANA.
    const rowsByKey = new Map<string, (typeof rows)[number][]>();
    for (const r of rows) {
      const k = keyOf(r);
      if (!wanted.has(k)) continue;
      const cur = bestByKey.get(k);
      if (cur == null || isBetterRef(r, cur)) bestByKey.set(k, r);
      const arr = rowsByKey.get(k);
      if (arr) arr.push(r);
      else rowsByKey.set(k, [r]);
    }
    // v1.91⟨precios⟩ (M-75, §PRE.B / ARCHITECTURE §4.PRE (a)): la mediana ENVUELVE al ranking. Override
    // manual (tier 0) gana ABSOLUTO (no se arbitra). Si no, el valor pasa a ser la MEDIANA de las fuentes
    // admitidas frescas por familia — que EXCLUYE el residuo aplanado (pokemontcg_io/PPT) que coronaba
    // cuando la primaria tenía hueco (§PRE.0). Sin fuente admitida fresca ⇒ se conserva la lectura legada.
    const nowIso = new Date().toISOString().slice(0, 10);
    for (const [k, r] of bestByKey) {
      const isManual = r.isManualOverride || r.source === 'manual';
      if (isManual) manualKeys.add(k);
      // §PRICE-PATTERN: dos productos «del montón» con precios muy distintos ⇒ sin precio automático (la clave queda ausente ⇒ `pending`).
      if (!isManual && isProductAmbiguous(r, rowsByKey.get(k) ?? [r], (x) => this.liveMxnCents(x, fx))) continue;
      const robust = isManual ? null : this.robustMarketForRows(rowsByKey.get(k) ?? [r], arbiterDials, fx, nowIso);
      map.set(
        k,
        robust != null
          ? { status: 'priced', referenceMxnCents: robust.referenceMxnCents, source: robust.source as PriceSourceStr, capturedDate: robust.capturedDate }
          : {
              status: 'priced',
              referenceMxnCents: this.liveMxnCents(r, fx),
              source: r.source as PriceSourceStr,
              capturedDate: r.capturedDate.toISOString().slice(0, 10),
            },
      );
    }
    return { refs: map, manualKeys };
  }

  /**
   * v1.51 (M-46, §4.39e) — hermana EN LOTE de `getReferenceByCardProduct`: la referencia de los N
   * **productos SEPARADOS** (deck_exclusive/promo) de una solicitud en **UNA** query.
   *
   * Es el eje que `getReferencesBatch` **no** cubre y no puede cubrir: aquél aplica
   * `BASE_CARD_REF_WHERE`, que EXCLUYE justamente estas filas (§4.27f — el precio de un producto
   * separado no es el de la carta de set). Sin esta hermana, una solicitud de promos volvería a hacer
   * un `getReferenceByCardProduct` por línea.
   *
   * Misma regla de valuación y mismo desempate determinista que el resto del eje
   * (`isBetterRef` + `liveMxnCents` con la FX izada UNA vez). Clave del `Map`:
   * `cardProductRefKey` — producida e indexada aquí, y consumida con la MISMA función.
   */
  async getReferencesByCardProductBatch(
    items: { cardProductId: string; productType: ProductType; gradeKey: string; finish: Finish }[],
  ): Promise<Map<string, PriceInfo>> {
    const map = new Map<string, PriceInfo>();
    if (items.length === 0) return map;
    const wanted = new Set(items.map(cardProductRefKey));
    // PPT-22-EXEMPT: lee por cardProductId (productos separados); PPT escribe con cardProductId nulo, no devuelve filas PPT.
    const rows = await this.prisma.priceReference.findMany({
      where: {
        cardProductId: { in: [...new Set(items.map((i) => i.cardProductId))] },
        productType: { in: [...new Set(items.map((i) => i.productType))] },
        gradeKey: { in: [...new Set(items.map((i) => i.gradeKey))] },
        finish: { in: [...new Set(items.map((i) => i.finish))] },
        // M-43 (§4.38l.4.4A): ruta de dinero ⇒ SOLO filas de mercado. Un estimado que se colara aquí
        // pondría precio a la oferta de una promo.
        ...MONEY_REF_WHERE,
      },
      orderBy: { capturedDate: 'desc' },
      select: PRICE_REF_SELECT,
    });
    const fx = await this.fxSnapshotSafe();
    const bestByKey = new Map<string, (typeof rows)[number]>();
    // v1.91⟨precios⟩ (M-75, §PRE.B): TODAS las filas por clave para el árbitro (productos SEPARADOS).
    const rowsByKey = new Map<string, (typeof rows)[number][]>();
    for (const r of rows) {
      if (r.cardProductId == null) continue; // defensivo: el `where` ya lo impide.
      const k = cardProductRefKey({
        cardProductId: r.cardProductId,
        productType: r.productType,
        gradeKey: r.gradeKey,
        finish: r.finish,
      });
      if (!wanted.has(k)) continue;
      const cur = bestByKey.get(k);
      if (cur == null || isBetterRef(r, cur)) bestByKey.set(k, r);
      const arr = rowsByKey.get(k);
      if (arr) arr.push(r);
      else rowsByKey.set(k, [r]);
    }
    const arbiterDials = await this.loadArbiterDialsSafe();
    const nowIso = new Date().toISOString().slice(0, 10);
    for (const [k, r] of bestByKey) {
      const isManual = r.isManualOverride || r.source === 'manual';
      const robust = isManual ? null : this.robustMarketForRows(rowsByKey.get(k) ?? [r], arbiterDials, fx, nowIso);
      map.set(
        k,
        robust != null
          ? { status: 'priced', referenceMxnCents: robust.referenceMxnCents, source: robust.source as PriceSourceStr, capturedDate: robust.capturedDate }
          : {
              status: 'priced',
              referenceMxnCents: this.liveMxnCents(r, fx),
              source: r.source as PriceSourceStr,
              capturedDate: r.capturedDate.toISOString().slice(0, 10),
            },
      );
    }
    return map;
  }

  /**
   * v1.22-2 / N-15 (ARCHITECTURE §4.22a-6) — `hasPricedRef` EN LOTE (sin N+1). Para un conjunto de
   * cartas, devuelve `Map<cardId, Set<Finish>>` con los acabados que TIENEN una `PriceReference`
   * vigente RAW `raw:NM` con `priceMxnCents > 0` — el MISMO por-acabado que alimenta
   * `referenceValue`/quote. Es la entrada `pricedFinishes` de `computeDisplayFinishes`.
   *
   * UNA sola query (`WHERE cardId IN (...)` + `productType='raw'` + `gradeKey='raw:NM'` +
   * `priceMxnCents > 0`, `distinct [cardId, finish]`), en vez de un `getReference` por (carta,acabado).
   * No aplica FX: solo interesa la EXISTENCIA de precio > 0 (display), no el monto valuado; la
   * invariante de ingesta es `market > 0`, así que el `priceMxnCents` persistido ya lo refleja.
   */
  async getPricedRawFinishesBatch(cardIds: string[]): Promise<Map<string, Set<Finish>>> {
    const map = new Map<string, Set<Finish>>();
    const ids = [...new Set(cardIds)];
    if (ids.length === 0) return map;
    // ⭐ H-PERF-1 (perf-catalog-2, MONEY-SAFE) — `DISTINCT` en la BD, no en Node. El `findMany({distinct})`
    // de Prisma (sin `orderBy`) DEDUPLICA EN MEMORIA: transfiere TODAS las filas `raw:NM` (todo el
    // histórico por día) al engine para devolver ~un par (cardId,finish) por carta. Medido a escala
    // (180.000 filas): ~316 ms. Aquí es una pregunta de EXISTENCIA (`priceMxnCents > 0`), no de valuación
    // ni de orden, así que un `SELECT DISTINCT` que resuelve la BD devuelve el MISMO CONJUNTO de pares
    // sin materializar el histórico. WHERE idéntico (MONEY_REF_WHERE + BASE_CARD_REF_WHERE, con el mismo
    // LEFT JOIN que expresa `cardProductId IS NULL OR kind IN (set_base,other)`). El `Map<cardId,Set>`
    // resultante es idéntico byte-a-byte (mismo conjunto) — verificado con el snapshot de `displayFinishes`.
    // §PPT-22: misma exclusión de lectura que `getReferencesBatch` (no «mostrar» un acabado sin precio cotizable).
    const pptCutoffDay = pptFreshnessCutoffDay();
    const rows = await this.prisma.$queryRaw<{ cardId: string; finish: Finish }[]>(Prisma.sql`
      SELECT DISTINCT pr."cardId", pr."finish"
      FROM "PriceReference" pr
      LEFT JOIN "CardProduct" cp ON cp."id" = pr."cardProductId"
      JOIN "Card" c ON c."id" = pr."cardId"
      WHERE pr."cardId" IN (${Prisma.join(ids)})
        AND pr."productType" = 'raw'::"ProductType"
        AND pr."gradeKey" = 'raw:NM'
        AND pr."priceMxnCents" > 0
        AND pr."refKind" = 'market'::"PriceRefKind"
        ${pptStaleOrUnlinkedExclusion(pptCutoffDay)}
        AND (pr."cardProductId" IS NULL
             OR cp."kind" IN ('set_base'::"CardProductKind", 'other'::"CardProductKind"))
    `);
    for (const r of rows) {
      let s = map.get(r.cardId);
      if (!s) {
        s = new Set<Finish>();
        map.set(r.cardId, s);
      }
      s.add(r.finish);
    }
    return map;
  }

  /**
   * v1.29 (M-31, §4.27i) — Productos SEPARADOS (`deck_exclusive`/`promo`) por carta EN LOTE (sin N+1),
   * con su precio POR VARIANTE resuelto (source tcgcsv_singles primero, USD→MXN vigente). Alimenta
   * `MasterSetCardCellDTO.separateProducts` (CardProductDTO). Un acabado sin precio ⇒
   * `marketReferenceMxnCents: null` («—», nunca 0). Cartas sin productos separados NO aparecen en el Map.
   */
  async getSeparateProductsByCard(
    cardIds: string[],
    kinds: readonly CardProductKind[] = ['deck_exclusive', 'promo'],
  ): Promise<Map<string, CardProductInfo[]>> {
    const out = new Map<string, CardProductInfo[]>();
    const ids = [...new Set(cardIds)];
    if (ids.length === 0) return out;

    const products = await this.prisma.cardProduct.findMany({
      where: { cardId: { in: ids }, kind: { in: [...kinds] } },
      select: { id: true, cardId: true, tcgplayerProductId: true, kind: true, name: true, finishes: true },
      orderBy: { tcgplayerProductId: 'asc' },
    });
    if (products.length === 0) return out;

    const productIds = products.map((p) => p.id);
    // PPT-22-EXEMPT: lee por cardProductId (productos separados); PPT escribe con cardProductId nulo, no devuelve filas PPT.
    const refs = await this.prisma.priceReference.findMany({
      // M-43 (§4.38l.4.4A): `marketReferenceMxnCents` es dinero que ve el operador ⇒ solo `market`.
      where: { cardProductId: { in: productIds }, productType: 'raw', gradeKey: 'raw:NM', ...MONEY_REF_WHERE },
      orderBy: { capturedDate: 'desc' },
      select: PRICE_REF_SELECT, // incluye `cardProductId` (M-31 MAYOR-3).
    });
    // Mejor fila por (cardProductId, finish) según precedencia §4.27f.
    const bestByPf = new Map<string, RefRow>();
    // v1.91⟨precios⟩ (M-75, §PRE.B): TODAS las filas por clave para el árbitro de mediana.
    const rowsByPf = new Map<string, RefRow[]>();
    for (const r of refs) {
      const k = `${r.cardProductId}|${r.finish}`;
      const cur = bestByPf.get(k);
      if (cur == null || isBetterRef(r, cur)) bestByPf.set(k, r);
      const arr = rowsByPf.get(k);
      if (arr) arr.push(r);
      else rowsByPf.set(k, [r]);
    }
    const fx = await this.fxSnapshotSafe();
    const arbiterDials = await this.loadArbiterDialsSafe();
    const nowIso = new Date().toISOString().slice(0, 10);

    for (const p of products) {
      const prices = (p.finishes as Finish[]).map((finish) => {
        const k = `${p.id}|${finish}`;
        const r = bestByPf.get(k);
        const priced = r != null && r.priceMxnCents > 0;
        if (!priced) return { finish, marketReferenceMxnCents: null, capturedDate: null };
        // §PRE.B: override manual (tier 0) intacto; si no, la MEDIANA robusta (excluye residuo aplanado).
        const isManual = r!.isManualOverride || r!.source === 'manual';
        const robust = isManual ? null : this.robustMarketForRows(rowsByPf.get(k) ?? [r as RefRow], arbiterDials, fx, nowIso);
        return robust != null
          ? { finish, marketReferenceMxnCents: robust.referenceMxnCents, capturedDate: robust.capturedDate }
          : {
              finish,
              marketReferenceMxnCents: this.liveMxnCents(r as RefRow, fx),
              capturedDate: (r as RefRow).capturedDate.toISOString().slice(0, 10),
            };
      });
      const info: CardProductInfo = {
        productId: p.tcgplayerProductId,
        kind: p.kind,
        name: p.name,
        finishes: p.finishes as Finish[],
        prices,
      };
      const list = out.get(p.cardId);
      if (list) list.push(info);
      else out.set(p.cardId, [info]);
    }
    return out;
  }

  /**
   * v1.28 (P-18/M-30, ARCHITECTURE §4.26b) — controles por variante (`VariantPriceOverride`) EN
   * LOTE: UNA query por request (patrón `getReferencesBatch`, sin N+1). Devuelve
   * `Map<'cardId|productType|gradeKey|finish', VariantPriceOverride>`; clave ausente = SIN fila =
   * comportamiento actual (cadena de reglas). La clave espeja la única de la tabla (M-30).
   * Consumidores: buylist (quote/batch/createRequest), catálogo `fetchSellable`, bulk-publish,
   * binder (`pricing?`/buyable) y la propia consola `variant-controls`.
   */
  async getVariantOverridesBatch(
    items: { cardId: string; productType: ProductType; gradeKey: string; finish: Finish }[],
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<Map<string, VariantPriceOverride>> {
    const map = new Map<string, VariantPriceOverride>();
    if (items.length === 0) return map;
    // P-30 H2: misma fuente de clave que el consumidor (`variantKey`), ver `getReferencesBatch`.
    const keyOf = (i: { cardId: string; productType: ProductType; gradeKey: string; finish: Finish }) =>
      variantKey(i);
    const wanted = new Set(items.map(keyOf));
    const rows = await db.variantPriceOverride.findMany({
      where: {
        cardId: { in: [...new Set(items.map((i) => i.cardId))] },
        productType: { in: [...new Set(items.map((i) => i.productType))] },
        gradeKey: { in: [...new Set(items.map((i) => i.gradeKey))] },
        finish: { in: [...new Set(items.map((i) => i.finish))] },
      },
    });
    for (const r of rows) {
      const k = keyOf(r);
      if (wanted.has(k)) map.set(k, r); // fila única por clave (unique M-30): sin dedupe adicional
    }
    return map;
  }

  /**
   * v1.28 (P-18) — control por variante de UN item (uso single; los flujos de lote usan
   * `getVariantOverridesBatch`). `null` = sin fila (cadena de reglas de siempre).
   */
  async getVariantOverride(
    cardId: string,
    productType: ProductType,
    gradeKey: string,
    finish: Finish,
  ): Promise<VariantPriceOverride | null> {
    const map = await this.getVariantOverridesBatch([{ cardId, productType, gradeKey, finish }]);
    // P-30 H2: el lookup single usa el MISMO `variantKey` con que `getVariantOverridesBatch` indexó.
    return map.get(variantKey({ cardId, productType, gradeKey, finish })) ?? null;
  }

  /**
   * v2.0 (P-48, §4.36.2) — EL ÚNICO LECTOR DE LA CURVA en todo el backend. Funde
   * `loadBuylistRules()` + `loadSalesRules()` (y el `BuylistService.buylistRules()` que no delegaba en
   * este servicio) en un solo loader: la curva vive en UNA clave, así que dos loaders solo abrirían la
   * puerta a leerla dos veces y ver dos versiones. Se iza UNA VEZ por request (patrón BE-25) y se
   * comparte entre los dos ejes.
   *
   * Money-safe: un valor persistido inválido (edición manual en BD) NO apaga la publicación y la
   * cotización de todo el catálogo — cae al seed de §N.2 y lo GRITA en el log. «Siempre hay curva» es
   * invariante de diseño (§4.36.2: ya no existe el caso «sin regla»).
   */
  async loadPricingCurve(): Promise<PricingCurve> {
    const raw = await this.settings.getRaw(SettingKey.PRICING_CURVE);
    const { curve, fellBack } = sanitizePricingCurve(raw);
    if (fellBack) {
      this.logger.error(
        `[MONEY] El setting ${SettingKey.PRICING_CURVE} es INVÁLIDO en BD: se está usando el seed de PROJECT §N.2. ` +
          'Revísalo en M2 (PUT /admin/pricing/curve) — el precio publicado y el cotizado NO son los configurados.',
      );
    }
    return curve;
  }

  /**
   * ⭐ v1.80.8.5 (API_CONTRACT §M2 `M2-PF`, ARCHITECTURE §4.36.5 c-ter, **MONEY**) — **EL ÚNICO LECTOR
   * del dial de VENTA `premium_floor_sale_publish`.** Se iza UNA vez por request/lote, igual que la
   * curva (BE-25). ⛔ Ningún llamador de VENTA construye una política literal (candado PF-11) y ⛔
   * ningún llamador de COMPRA llama aquí (usa `BUY_PREMIUM_FLOOR_POLICY`).
   *
   * - fila AUSENTE ⇒ el seed `{ mode:'only', rarities:['Double Rare','Rare Holo EX'] }` (decisión del
   *   dueño, HECHOS 2026-10-04);
   * - valor almacenado que NO pasa el validador de la puerta ⇒ `{ mode:'none', rarities:[] }` (retener
   *   todo: la dirección conservadora) + `logger.error`. La puerta `PUT /admin/settings` ya impide
   *   llegar ahí; esto cubre una edición directa a la BD.
   *
   * Lectura sin caché: `SettingsService.get` hace un `findUnique` por llamada (medido, BACKEND_NOTES),
   * así que un cambio del dial rige desde la siguiente petición.
   */
  async loadSalePremiumFloorPolicy(): Promise<PremiumFloorPolicy> {
    // `getRaw` ya cae a `SETTING_DEFAULTS` (= el seed) cuando la fila no existe; `undefined` no es un
    // valor JSON almacenable, así que `sanitize…` también lo lee como «sin fila» ⇒ seed.
    const raw = await this.settings.getRaw(SettingKey.PREMIUM_FLOOR_SALE_PUBLISH);
    const { policy, problem } = sanitizePremiumFloorSalePublish(raw);
    if (problem != null) {
      this.logger.error(
        `[MONEY] El setting ${SettingKey.PREMIUM_FLOOR_SALE_PUBLISH} es INVÁLIDO en BD (${problem}): se ` +
          'RETIENE toda premium en el piso de VENTA (`mode:none`). Corrígelo en M10 (PUT /admin/settings).',
      );
    }
    return policy;
  }

  /**
   * 💰 v1.116⟨ids⟩ (API_CONTRACT §IDS.2/.7) — X del español (`spanish_market_pct`), leído UNA vez por lote (`loadBatch`). Sin fila
   * ⇒ el seed 75 (`getRaw` cae a `SETTING_DEFAULTS`). Fila corrupta (no entero en [1, 200]) ⇒ `null` ⇒ toda pieza `es` queda
   * `PRICE_PENDING` (falla cerrado: un X inventado cobraría mal).
   */
  async loadSpanishMarketPct(): Promise<number | null> {
    const raw = await this.settings.getRaw(SettingKey.SPANISH_MARKET_PCT);
    if (validateSpanishMarketPct(raw) != null) {
      this.logger.error(
        `[MONEY] El setting ${SettingKey.SPANISH_MARKET_PCT} es INVÁLIDO en BD (${JSON.stringify(raw)}): ninguna pieza en ` +
          'español se precia hasta corregirlo en M10 (PUT /admin/settings).',
      );
      return null;
    }
    return raw as number;
  }

  /**
   * v2.1 (P-48, §4.36.8a) — **DRY-RUN de la curva**. Evalúa una curva BORRADOR contra N mercados de
   * sonda y devuelve, por sonda, el resultado con el borrador Y con la curva **VIGENTE** (que se lee
   * de ESTE almacén, jamás del cliente: si el cliente pudiera echarla de vuelta, un cliente rancio
   * pintaría una columna «VIGENTE» que no es la vigente — y ésa es contra la que el dueño mide su
   * cambio).
   *
   * **No persiste, no audita, no autoriza.** No evalúa el guardarraíl ni consulta rareza, overrides,
   * bounties ni inventario: opera sobre mercados HIPOTÉTICOS, así que `basis` solo puede valer
   * `market | floor | pending`.
   *
   * Usa las MISMAS puras que el precio real (`explainSaleFromCurve`/`explainBuyFromCurve` son el
   * cuerpo de `resolveSale/BuyFromCurve`) y el MISMO validador que el `PUT` — que es todo el punto:
   * sin este endpoint el editor reimplementaría la aritmética Y los invariantes en el cliente, y el
   * dueño calibraría contra un número que el backend no produce (el bug de P-48 en espejo).
   */
  async previewCurve(
    draft: PricingCurve,
    marketsCents: number[],
  ): Promise<{
    rows: {
      marketCents: number;
      draft: { sale: CurveLegTrace; buy: CurveLegTrace };
      saved: { sale: CurveLegTrace; buy: CurveLegTrace };
      deltaCents: { sale: number | null; buy: number | null };
    }[];
    violations: CurveValidationError[];
  }> {
    // La VIGENTE la resuelve el servidor con SU almacén, al atender la petición.
    const saved = await this.loadPricingCurve();
    const normalizedDraft = normalizePricingCurve(draft);
    // El server DEDUPLICA y ORDENA ascendente (la tabla de referencia del editor los quiere así, y
    // dejarlo aquí evita otra reimplementación en el cliente, por pequeña que sea).
    const probes = Array.from(new Set(marketsCents)).sort((a, b) => a - b);
    const rows = probes.map((marketCents) => {
      const d = { sale: explainSaleFromCurve(marketCents, normalizedDraft), buy: explainBuyFromCurve(marketCents, normalizedDraft) };
      const v = { sale: explainSaleFromCurve(marketCents, saved), buy: explainBuyFromCurve(marketCents, saved) };
      const delta = (a: number | null, b: number | null) => (a == null || b == null ? null : a - b);
      return {
        marketCents,
        draft: d,
        saved: v,
        deltaCents: { sale: delta(d.sale.priceCents, v.sale.priceCents), buy: delta(d.buy.priceCents, v.buy.priceCents) },
      };
    });
    // Solo las NO bloqueantes: las bloqueantes ya cortaron con 422 en el controller.
    return { rows, violations: collectCurveViolations(draft).filter((e) => !e.blocking) };
  }

  // v2.0 (P-48, §4.36.2/§4.36.4) — `loadBuylistRules()`, `loadSalesRules()` y `loadTierMap()`
  // RETIRADOS: las cinco claves que leían (`buylist_price_rules`, `buylist_price_fallback_pct`,
  // `sales_price_rules`, `sales_price_fallback_pct`, `pricing_tier_map`) ya no se leen, escriben ni
  // siembran. Las sustituye `loadPricingCurve()` (arriba), ÚNICO lector de configuración de dinero.
  // Sus filas quedan huérfanas e inertes en `ConfigSetting` a propósito (§4.36.9b): borrar config en
  // el mismo paso que cambia la matemática elimina la vía de diagnóstico y el rollback barato.

  /**
   * v1.23-sealed-sales (§4.23b/§4.23c/§4.23d) — CONTEXTO de precio del SELLADO izado en UNA lectura
   * por request (mecanismo INDEPENDIENTE de la curva de precios, pago mínimo de BE-25): spreads por
   * presentación + fallback + estado del dial `sealedPriceSource`. `sourceOn=false` (dial off) ⇒ el
   * sellado solo se vende con override manual (el `sealedMarketRef` queda inerte, ARCHITECTURE §4.23a).
   */
  async loadSealedSpreads(): Promise<{
    spreadPctBySubtype: Record<string, number>;
    fallbackPct: number;
    sourceOn: boolean;
  }> {
    const spreadPctBySubtype =
      ((await this.settings.getRaw(SettingKey.SEALED_SPREAD_PCT_BY_SUBTYPE)) as Record<
        string,
        number
      > | null) ?? {};
    const fallbackPct = await this.settings.getNumber(SettingKey.SEALED_SPREAD_FALLBACK_PCT);
    const sourceOn = (await this.settings.getString(SettingKey.SEALED_PRICE_SOURCE)) === 'tcgcsv';
    return { spreadPctBySubtype, fallbackPct, sourceOn };
  }

  /**
   * ⭐ v1.80.2.2 (D-4 del techlead, 2026-09-29) — **el dial del sellado para un LOTE de lectores de
   * patrimonio, UNA lectura por petición y solo si hay sellado que gatear.** Es el `sourceOn` que
   * consume `valuationCentsOf` (SK-5) en los ocho lectores (holdings, holdingDetail, `/vault/sealed`,
   * custodyValue, `/admin/vaults`, ownedItemRefs, inventoryValue y el export `.xlsx`).
   *
   * Antes este cuerpo (`items.some(sealed) ? (await loadSealedSpreads()).sourceOn : false`) estaba
   * copiado seis veces; un lector nuevo lo copiaría por séptima vez o, peor, leería el dial de otra
   * forma. Sin sellado en el lote ⇒ `false` sin tocar `ConfigSetting` (el valor no se usa: la rama raw/
   * graduada de `valuationCentsOf` ignora `sourceOn`). El candado de forma vive en VK-6.
   */
  async sealedSourceOnFor(items: readonly { productType: ProductType }[]): Promise<boolean> {
    return items.some((i) => i.productType === 'sealed') ? (await this.loadSealedSpreads()).sourceOn : false;
  }

  /**
   * v1.44-graded-estimate (§4.38c/d) — CONFIG del «gancho de grading» izada UNA vez por request
   * (espejo de `loadSealedSpreads`, pago mínimo de BE-25). Lectura FAIL-CLOSED en dos niveles:
   *
   * 1. **Dial primero:** con `grading_hook_enabled != 'on'` (v1.51, dial ÚNICO) se devuelve la config
   *    APAGADA (y el caller NO lee precios: con el dial `off` el backend «ni siquiera evalúa nada»,
   *    §M10).
   * 2. **`AUSENTE ≠ INVÁLIDA` (GU-A8, v1.44.1).** Tres estados por clave, no dos:
   *
   *    | Estado | `grading_cost_tiers` | `minUpsidePct` / `freshnessDays` / `grades` / `highlightGrades` |
   *    |---|---|---|
   *    | Válida | se usa | se usa |
   *    | **AUSENTE** | tabla VACÍA ⇒ nada se destaca | **seed** (es el estado del primer deploy antes de M-41) |
   *    | **PRESENTE pero INVÁLIDA** | tabla VACÍA ⇒ nada se destaca | **nada se destaca** (NO cae al seed) |
   *
   *    Un valor **corrupto** es evidencia de que la intención del admin **se perdió**, así que no se
   *    adivina. Caer al seed sería *más permisivo que su intención, en silencio*: con la tabla válida y
   *    `grading_min_upside_pct` corrupto, un 200 configurado se volvía el seed 30. Nunca hay default de
   *    código para el COSTO, en ningún estado.
   *
   *
   * **v1.44 R1 — por qué `getRawMany` y no `getRaw`:** `SettingsService.get()/getRaw()` hacen fallback a
   * `SETTING_DEFAULTS`, así que **no distinguen clave AUSENTE de clave presente con el valor del seed**.
   * Con `getRaw` la doctrina (2) era falsa para el caso «ausente»: el resolver veía la tabla completa de
   * 6 escalones y el gate corría normal. `getRawMany` devuelve **solo las filas existentes**, que es la
   * distinción que §4.38d exige. (En una BD sembrada — `prisma/seed.ts` escribe una fila por cada
   * `SETTING_DEFAULTS` — el comportamiento observable no cambia; lo que cambia es el caso degradado.)
   *
   * **v1.44 IMPORTANTE-2 — coste real:** las **11** claves (v1.51: eran 12) se leen en **UNA** query (antes: 1
   * `findUnique` del dial + N `getRaw()` sin caché). El coste del gancho por request queda en **+1
   * query con el dial `off`** y **+3 con `on`** (esta + el batch de estimados de §4.38c + el batch de
   * slabs publicados de INV-D §4.38l). Sigue siendo O(1) respecto del tamaño de la página.
   */
  async loadGradedEstimateConfig(): Promise<GradedEstimateConfig> {
    const raw = await this.settings.getRawMany(GRADED_ESTIMATE_SETTING_KEYS);
    // Config apagada INERTE — con `grades`/`gradingCostTiers` vacíos, las puras devuelven `[]` y
    // `FEATURE_OFF` aunque alguien las llamara por error.
    if (!gradingHookEnabledFrom(raw)) {
      // La constante compartida `DISABLED_GRADED_ESTIMATE_CONFIG` (common/) — una sola definición del
      // estado apagado, para que añadir un dial no deje tres copias divergentes.
      // v1.51 (M-46): se devuelve TAL CUAL. Antes había que reinyectar `ingestEnabled` porque el ingest
      // tenía dial propio; con un solo dial, apagado es apagado en las dos superficies.
      return DISABLED_GRADED_ESTIMATE_CONFIG;
    }
    return this.buildGradedEstimateConfig(raw, true);
  }

  /**
   * v1.44 — variante para las superficies de ADMIN (`GET/PUT /admin/pricing/graded-estimates` y su
   * `/preview`): lee la config COMPLETA **aunque el interruptor maestro esté apagado**, porque el editor
   * de M2 tiene que poder ver y editar los escalones antes de encender la feature, y el diagnóstico
   * tiene que poder explicar `FEATURE_OFF` mostrando la tabla vigente. `enabled` es el ESPEJO
   * READ-ONLY del dial M10 (se edita en `PUT /admin/settings`, no aquí).
   *
   * **v1.51 (M-46, §4.38r.7): es también la vía del GATE DEL INGEST**, que lee `cfg.enabled` — el dial
   * crudo — precisamente porque esta variante NO apaga por claves de curaduría corruptas.
   *
   * Devuelve la config **EFECTIVA** (la misma que ve el resolver): si la fila de `grading_cost_tiers`
   * NO existe, el editor ve `[]` — que es exactamente lo que el gate aplicaría — y no una tabla
   * fantasma que nadie escribió nunca.
   */
  async loadGradedEstimateConfigForAdmin(): Promise<GradedEstimateConfig> {
    const raw = await this.settings.getRawMany(GRADED_ESTIMATE_SETTING_KEYS);
    return this.buildGradedEstimateConfig(raw, gradingHookEnabledFrom(raw));
  }

  /**
   * SANEA las 5 claves de config del gancho ya leídas, aplicando la regla `AUSENTE ≠ INVÁLIDA`
   * (GU-A8, §4.38d). Ver la tabla de tres estados en el docstring de `loadGradedEstimateConfig`.
   *
   * `enabled` es el ESPEJO del dial M10 y **no** lo apaga una clave corrupta (el contrato lo define
   * así); lo que se apaga son `estimatesEnabled` / `highlightEnabled`, y el admin se entera por el
   * `warn` y por el `reason: FEATURE_OFF` del preview.
   */
  private buildGradedEstimateConfig(
    raw: Map<SettingKeyType, unknown>,
    enabled: boolean,
  ): GradedEstimateConfig {
    /**
     * Resuelve UNA clave a sus tres estados. `invalid: true` significa **presente pero inválida**:
     * el valor devuelto es el seed (para que el DTO de admin siga siendo mostrable y tipado), pero el
     * caller **apaga la superficie** en vez de usarlo — que es justo lo contrario de caer al seed.
     */
    const resolve = <T>(
      key: SettingKeyType,
      validate: (v: unknown) => string | null,
    ): { value: T; invalid: boolean } => {
      const seed = SETTING_DEFAULTS[key] as T;
      if (!raw.has(key)) return { value: seed, invalid: false }; // AUSENTE ⇒ seed (deliberado).
      const stored = raw.get(key);
      const err = validate(stored);
      if (err == null) return { value: stored as T, invalid: false }; // VÁLIDA.
      this.warnInvalidGradedEstimateKey(key, err); // PRESENTE pero INVÁLIDA ⇒ apagar, no adivinar.
      return { value: seed, invalid: true };
    };

    const gradesRes = resolve<string[]>(SettingKey.GRADED_ESTIMATE_GRADES, validateGradeList);
    const highlightRes = resolve<string[]>(
      SettingKey.GRADED_ESTIMATE_HIGHLIGHT_GRADES,
      validateGradeList,
    );
    const freshRes = resolve<number>(
      SettingKey.GRADED_ESTIMATE_FRESHNESS_DAYS,
      validateGradedEstimateFreshnessDays,
    );
    const minUpsideRes = resolve<number>(
      SettingKey.GRADING_MIN_UPSIDE_PCT,
      validateGradingMinUpsidePct,
    );
    // v1.50.2 — las 5 claves nuevas, con la MISMA regla de tres estados (AUSENTE ≠ INVÁLIDA).
    const manualFreshRes = resolve<number | null>(
      SettingKey.GRADED_ESTIMATE_MANUAL_FRESHNESS_DAYS,
      validateGradedEstimateManualFreshnessDays,
    );
    const maxMultipleRes = resolve<number>(
      SettingKey.GRADED_ESTIMATE_MAX_RAW_MULTIPLE,
      validateGradedEstimateMaxRawMultiple,
    );
    const minSampleRes = resolve<number>(
      SettingKey.GRADED_ESTIMATE_MIN_SAMPLE_COUNT,
      validateGradedEstimateMinSampleCount,
    );
    const sourceStatRes = resolve<GradedEstimateSourceStat>(
      SettingKey.GRADED_ESTIMATE_SOURCE_STAT,
      validateGradedEstimateSourceStat,
    );

    // COSTO: se lee del Map SIN consultar `SETTING_DEFAULTS` en NINGÚN estado. Ausente ⇒ `undefined`,
    // corrupta ⇒ el valor tal cual; el saneador devuelve `[]` en ambos casos (money-safe, §4.38d).
    // Su corrupción NO necesita apagar nada: la tabla vacía ya produce `NO_COST_TIER`, que es un
    // diagnóstico MÁS preciso que `FEATURE_OFF` y con el mismo efecto (nada se destaca).
    const tiersRaw = raw.get(SettingKey.GRADING_COST_TIERS);
    if (tiersRaw !== undefined) {
      const tiersErr = validateGradingCostTiers(tiersRaw);
      if (tiersErr) this.warnInvalidGradedEstimateKey(SettingKey.GRADING_COST_TIERS, tiersErr.message);
    }

    const grades = gradesRes.value;
    // `highlightGrades ⊆ grades` (I7) también EN LECTURA: si una edición fuera de banda dejó un grado
    // huérfano, el badge no puede pintar un grado que la ficha no expone.
    const highlightGrades = highlightRes.value.filter((g) => grades.includes(g));

    // Alcance del apagado (§4.38d): `grades`/`freshnessDays` gobiernan TAMBIÉN la ficha — sin umbral de
    // frescura confiable no se puede afirmar que una cifra esté vigente. `minUpsidePct`/`highlightGrades`
    // solo gobiernan la promoción, así que la ficha sobrevive a su corrupción.
    //
    // v1.50.2 — dónde cae cada clave NUEVA (§4.38d › «Alcance del apagado», y el contrato lo repite):
    //  · `manualFreshnessDays` gobierna la FICHA además de la rejilla (es frescura) ⇒ apaga las dos.
    //  · `maxRawMultiple` NO participa en la ficha (§4.38k.3) ⇒ apaga solo la promoción.
    //  · `minSampleCount`/`sourceStat` son del INGEST (v1.113: `ingestMaxCardsPerRun` retirada, §DYN.3): NO apagan ninguna
    //    superficie de LECTURA (corromperlos no puede vaciar una vitrina cuyo dato ya está escrito).
    //    Lo que hacen es que el INGEST se niegue a escribir — fail-closed en su propia ruta.
    // ⚠️ v1.50.3 (I8-bis, §4.38m) — `manualFreshnessDays == null` significa «el override manual NO
    // decae», y eso **desactiva el criterio 109 para la vía manual**: un número que un humano tecleó una
    // vez puede quedarse en portada para siempre, que es exactamente lo que §O.4 promete que no pasa.
    //
    // Sigue siendo EXPRESABLE (es una decisión legítima del dueño) pero **no puede tomarse en silencio**:
    // misma doctrina que «la vitrina no puede vaciarse en silencio» (§4.38d › Observabilidad). Nótese
    // que NO apaga nada — no es una clave corrupta, es una decisión válida; solo se hace audible.
    if (manualFreshRes.value === null && !manualFreshRes.invalid) {
      this.logger.warn(
        `graded-estimate config: '${SettingKey.GRADED_ESTIMATE_MANUAL_FRESHNESS_DAYS}' = null ⇒ el ` +
          'override MANUAL nunca caduca. Esto DESACTIVA el criterio 109 para la vía manual: un estimado ' +
          'capturado a mano puede seguir exhibiéndose indefinidamente. Es una decisión válida, pero ' +
          'deliberada — el seed es 30 días. Ajústalo con PUT /admin/pricing/graded-estimates.',
      );
    }

    // v1.51-b (R1) — las claves del INGEST que están PRESENTES-e-INVÁLIDAS, por NOMBRE y en orden fijo.
    // Desde v1.113 son DOS (`minSampleCount`, `sourceStat`; el corte por corrida se retiró, §DYN.3); lo único
    // nuevo es que el fail-closed deja de ser anónimo: el veredicto del ingest las imprime para que el
    // operador sepa qué corregir en vez de mirar el dial —que está bien— y creer que ése es el problema.
    const ingestInvalidKeys: string[] = [];
    if (minSampleRes.invalid) ingestInvalidKeys.push(SettingKey.GRADED_ESTIMATE_MIN_SAMPLE_COUNT);
    if (sourceStatRes.invalid) ingestInvalidKeys.push(SettingKey.GRADED_ESTIMATE_SOURCE_STAT);

    const estimatesEnabled =
      enabled && !gradesRes.invalid && !freshRes.invalid && !manualFreshRes.invalid;
    const highlightEnabled =
      estimatesEnabled && !minUpsideRes.invalid && !highlightRes.invalid && !maxMultipleRes.invalid;

    return {
      enabled,
      estimatesEnabled,
      highlightEnabled,
      grades,
      highlightGrades,
      freshnessDays: freshRes.value,
      minUpsidePct: minUpsideRes.value,
      gradingCostTiers: sanitizeGradingCostTiers(tiersRaw),
      manualFreshnessDays: manualFreshRes.value,
      maxRawMultiple: maxMultipleRes.value,
      minSampleCount: minSampleRes.value,
      sourceStat: sourceStatRes.value,
      // ⛔ v1.113⟨portada⟩ (§DYN.3): dial RETIRADO. El campo sigue en el TIPO porque `common/graded-estimate.ts` no se
      // edita (I-5 / DYN-B15); su valor es la constante de código, NADIE lo lee, y el `GET` de M2 lo quita del DTO.
      ingestMaxCardsPerRun: DEFAULT_GRADED_ESTIMATE_INGEST_MAX_CARDS_PER_RUN,
      // v1.51-b (R1): la MISMA composición de siempre —las 3 claves del ingest— pero conservando CUÁL
      // falló. `ingestConfigInvalid` se deriva de la lista para que no puedan divergir: si mañana
      // alguien recompone una y olvida la otra, la derivación lo impide por construcción.
      ingestConfigInvalid: ingestInvalidKeys.length > 0,
      ingestInvalidKeys,
      // v1.50.3 (§4.38n.3): se expone POR SEPARADO de `highlightEnabled` —que ya está apagado por tres
      // claves distintas— porque la LISTA DE REVISIÓN necesita poder NOMBRAR la clave corrupta en su
      // `409`. Un «algo está mal» no sirve en la superficie que existe para que el operador confíe.
      maxRawMultipleInvalid: maxMultipleRes.invalid,
    };
  }

  /**
   * GU-A8 › Observabilidad (OBLIGATORIA): una clave presente-e-inválida se loguea con `warn`
   * identificando **la clave y el invariante violado**. Un apagado silencioso sería tan malo como el
   * default silencioso que esta regla evita: el dueño debe poder enterarse de por qué se le vació la
   * vitrina. Solo se dispara por edición **fuera de banda** (SQL directo, restore parcial, migración a
   * medias) — el `PUT` de M2 rechaza lo inválido con `422`.
   */
  private warnInvalidGradedEstimateKey(key: SettingKeyType, invariant: string): void {
    this.logger.warn(
      `graded-estimate config: la clave '${key}' está PRESENTE pero es INVÁLIDA (${invariant}). ` +
        'GU-A8 (§4.38d): NO se cae al seed — se apaga la superficie que gobierna. ' +
        'Corrige el valor con PUT /admin/pricing/graded-estimates (o revisa la edición fuera de banda).',
    );
  }

  /**
   * v1.44-graded-estimate (§4.38c) — BATCH DEDICADO de los estimados PSA por carta. **UNA** query,
   * `+1 constante` por request (catálogo, vitrina y ficha); `0` en el resto del sistema.
   *
   * Clave canónica (§4.38a): `(cardId, productType='graded', gradeKey ∈ {graded:PSA:10, graded:PSA:9},
   * finish='normal', cardProductId=null)`. `finish='normal'` SIEMPRE — el grado NO se cruza con el
   * acabado (doctrina ya vigente para `graded`), así que el estimado es **por CARTA**, no por variante.
   *
   * **Por qué un método DEDICADO y NO `getReferencesBatch`:** ese método arma el `WHERE` como PRODUCTO
   * CARTESIANO de los conjuntos distintos (`cardId × productType × gradeKey × finish`) y filtra después
   * en memoria contra `wanted`.
   *
   * *(MERGE v1.50.2 — RANGO CORREGIDO: `getReferencesBatch` está hoy en **`:688-730`** de este archivo
   * — en `main`, antes de la fusión, estaba en `:588-631`; el `:365-408` que citaba esta nota quedó
   * obsoleto hace dos refactors. **La justificación se re-verificó contra el cuerpo actual y sigue
   * siendo literalmente cierta**: el `where` sigue armándose como producto cartesiano de conjuntos y
   * el filtrado exacto sigue haciéndose en memoria contra `wanted`. Se corrige el número, no el
   * argumento.)* Mezclar los ítems raw del listado con los graded del gancho en
   * UNA llamada haría que el SQL trajera `productType in ('raw','graded') × gradeKey in ('raw:NM',
   * 'graded:PSA:10','graded:PSA:9') × finish in (todos)`: un **over-fetch combinatorio** sobre la tabla
   * más caliente del sistema. Un método aparte cuesta +1 query constante y NO toca la ruta de dinero del
   * raw (riesgo de regresión cero).
   *
   * Mismo desempate determinista (`pickBestRef`/`isBetterRef`, que resuelve la precedencia
   * `override manual > ingest` DENTRO de la tabla) y mismo recomputo FX (`liveMxnCents`) que
   * `getReference`. **El valor devuelto NO transporta `source` ni `isManualOverride`**: es la garantía
   * ESTRUCTURAL de que ninguna rama de composición pueda bifurcar por origen del número, y por tanto de
   * que la fase 1 (manual) y la fase 2 (ingest) sean indistinguibles para el cliente (§4.38g).
   *
   * ---
   * ## ⚠️ v1.50.3 (GU-A16, §4.38m) — **PRIMERO se descarta lo rancio, DESPUÉS gana el mejor**
   *
   * ```
   * frescas := candidatas.filter(c => !stale(c, cfg, today))   // 1) el filtro va ANTES
   * si frescas está vacío -> ese grado NO se emite             //    (callar > presumir, §O.4)
   * return pickBestRef(frescas)                                // 2) el manual sigue ganando ENTRE las frescas
   * ```
   *
   * **El fallo que cierra.** Antes se resolvía primero y se filtraba después, así que un override manual
   * de 200 días **ganaba** por tier absoluto (§4.27f-2, correcto) y **luego** la ventana de frescura lo
   * tiraba: la carta acababa **sin estimado pese a haber dato automático fresco disponible**. Fallo
   * silencioso — el dato existía, lo teníamos, y la vitrina se vaciaba sin que nadie se enterara.
   *
   * v1.50.2 lo curó **eximiendo al manual del decaimiento** (`manualFreshnessDays` seed `null`). El
   * diagnóstico era bueno; el remedio, no: derogaba el **criterio 109** en silencio y dejaba un manual de
   * dos años en portada, que es exactamente lo que §O.4 promete que no pasa. **La clase de fallo no venía
   * del decaimiento, venía de filtrar DESPUÉS de resolver.** Invertir el orden la elimina sin eximir a
   * nadie:
   *
   * | Caso | Antes (v1.50.2) | Ahora (v1.50.3) |
   * |---|---|---|
   * | manual 200 d + automática fresca | **nada** (fallo silencioso) | **la automática fresca** |
   * | manual 200 d, sin automática | el manual de 200 d *(⛔ criterio 109)* | **nada** *(✅ criterio 109)* |
   * | manual 5 d + automática 1 d | gana el manual | gana el manual *(sin cambio)* |
   *
   * **`isBetterRef` NO se toca, y eso es el punto.** §4.27f-2 es una garantía **money-safe** sobre
   * ESCRITURAS y sobre el COMPARADOR; el filtro de frescura es un **predicado de exhibición** que vive
   * **fuera** del comparador y **solo** en esta ruta de lectura del gancho (aditiva: `getReference` /
   * `getReferencesBatch` no cambian). El override manual no se borra, no se degrada y no pierde su rango
   * — solo deja de **exhibirse** cuando envejece. Se refresca **recapturándolo**, que convierte «el dueño
   * puso un número una vez» en «el dueño **sostiene** ese número».
   *
   * ---
   * ## ⚠️ v1.50.3-c (QA) — el diagnóstico de admin VE lo que se descartó por rancio
   *
   * **La contrapartida no declarada del arreglo de arriba.** Al mover el filtro DENTRO de este batch, las
   * filas rancias dejaron de existir para todo el que lo consume — incluidos `preview` y `review`, que lo
   * consumen **a propósito** para no diagnosticar sobre una verdad distinta a la del storefront. Efecto
   * medido por QA con una fila manual de 40 días: el diagnóstico respondía
   * `reason: NO_PSA10, stale: false, psa10MxnCents: null, capturedDate: null` cuando la verdad era **«tu
   * cifra expiró»**. `STALE` y `stale:true` quedaron INALCANZABLES en las dos superficies de admin, pese
   * a estar normados en API_CONTRACT §M2.
   *
   * **Importa porque los dos remedios son distintos:** «captura una cifra» (no hay nada) vs. «refresca la
   * que tienes» (hay una, caducada). Un diagnóstico que los confunde manda al operador a capturar de cero
   * un número que ya está en la tabla.
   *
   * **Cómo se recupera SIN deshacer el arreglo.** El orden no se toca y la ruta pública no cambia ni un
   * byte: lo rancio se sigue descartando **antes** de `pickBestRef`. Lo único que se añade es que las
   * descartadas se guardan aparte y, **solo con `includeStaleForDiagnostics`**, se re-inyecta la mejor
   * rancia **de las claves que no tienen NINGUNA fila fresca**. Consecuencias, todas queridas:
   *
   * - *«manual 200 d + automática fresca»* ⇒ el diagnóstico sigue viendo **la automática fresca**, igual
   *   que el storefront. La rancia NO se re-inyecta (esa clave tiene fresca) ⇒ **cero divergencia** en el
   *   caso que motivó el arreglo, que es justo donde una divergencia sería intolerable.
   * - *«manual 40 d, sin automática»* ⇒ el storefront no emite nada (criterio 109) y el diagnóstico
   *   responde `STALE` con su `capturedDate` y su monto: la única divergencia posible viene **etiquetada
   *   con la razón que la explica**.
   * - **No puede volver elegible a nadie:** las filas re-inyectadas son rancias por construcción, y
   *   `evaluateGradingHighlight` corta en `STALE` antes de resolver escalón, umbral o cotas. Y si alguien
   *   pasa este mapa a `selectGradedEstimates`, `usable()` vuelve a filtrar por frescura — la ficha no se
   *   puede envenenar desde aquí ni por accidente.
   *
   * @param cfg config del gancho ya izada por el caller (una sola lectura por request) — se exige
   *   EXPLÍCITAMENTE, sin default, para que ninguna superficie pueda leer estimados **sin** el filtro de
   *   frescura por olvidar un parámetro opcional. Un default aquí sería fail-open sobre el criterio 109.
   * @param today fecha de negocio (`YYYY-MM-DD`, CDMX) — la misma que consumen las puras.
   * @param opts.includeStaleForDiagnostics **SOLO superficies de ADMIN** (`preview`, `review`). Es
   *   opt-in y no tiene default a propósito: la ruta pública no puede activarlo por omisión.
   */
  async getGradedEstimatesBatch(
    cardIds: string[],
    cfg: Pick<GradedEstimateConfig, 'freshnessDays' | 'manualFreshnessDays'>,
    today: string,
    opts?: { includeStaleForDiagnostics?: boolean },
  ): Promise<Map<string, GradedEstimateRef[]>> {
    const map = new Map<string, GradedEstimateRef[]>();
    const ids = [...new Set(cardIds)];
    if (ids.length === 0) return map;
    // MONEY-REF-EXEMPT: ruta del GANCHO, no del dinero (§4.38l.4.4B). Es INCLUSIVA a propósito: las
    // filas `market` de cartas SIN slab son la mejor estimación disponible y son las que hacen que la
    // vitrina tenga algo que mostrar; excluirlas la vaciaría en silencio. La seguridad de esta ruta la
    // dan la omisión por slab publicado (l.2) y el gate de confianza.
    // PPT-22-EXEMPT: productType graded (estimados PSA): PPT-23 los casa por tcgPlayerId exacto; no es el mercado raw que PPT-22 filtra.
    const rows = await this.prisma.priceReference.findMany({
      where: {
        cardId: { in: ids },
        productType: 'graded',
        gradeKey: { in: [...GRADED_ESTIMATE_GRADE_KEYS] },
        // §4.38a: el estimado es de la CARTA, no de un CardProduct (§4.27) — se filtra explícitamente.
        // PSA-ACABADO: ya NO se fija `finish:'normal'`; cada acabado lee SOLO su fila (ver `isGradedEstimateReadable`).
        ...GRADED_ESTIMATE_READ_WHERE,
        cardProductId: null,
        // ⚠️ v1.50.3-f (M-43, §4.38l.4.4B) — **AQUÍ NO VA `MONEY_REF_WHERE`, Y ES DELIBERADO.** Ésta es
        // la ruta del GANCHO (ficha, rejilla, vitrina, `preview`, `review`), no la del dinero: lee las
        // DOS naturalezas. Las filas `market` capturadas por la pestaña «Gradeadas» de M1 sobre cartas
        // SIN slab son la mejor estimación disponible de lo que valdría esa carta gradeada, y son las
        // que hacen que la vitrina tenga algo que mostrar el día 1; filtrarlas la **vaciaría en
        // silencio** — el modo de fallo que §4.38 persigue en todas partes. La seguridad de esta ruta
        // la dan la omisión por slab publicado ((l.2), intacta) y el gate de confianza, no la
        // naturaleza. Un lector nuevo que copie esta query DEBE copiar también este comentario o
        // añadir el predicado: la excepción es de estas tres superficies, no del método.
      },
      orderBy: { capturedDate: 'desc' },
      select: PRICE_REF_SELECT,
    });
    if (rows.length === 0) return map;
    // PSA-ACABADO: acabado principal + acabados reales por carta SOLO si hay manuales heredadas que decidir (cero queries si no).
    const isLegacy = (r: (typeof rows)[number]) => r.refKind !== 'market' && !r.estimateFinishScoped;
    const primaryByCard = new Map<string, Finish>();
    const multiFinishCards = new Set<string>();
    if (rows.some(isLegacy)) {
      const cards = await this.prisma.card.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.cardId))] } },
        select: { id: true, availableFinishes: true },
      });
      for (const c of cards) {
        primaryByCard.set(c.id, primaryFinishOf(c.availableFinishes));
        if (new Set(c.availableFinishes ?? []).size >= 2) multiFinishCards.add(c.id);
      }
    }
    // Manual heredada legible: se REASIGNA al acabado principal de SU carta (no se compara `row.finish`, que es relleno).
    const effFinish = (r: (typeof rows)[number]): Finish =>
      isLegacy(r) ? (primaryByCard.get(r.cardId) ?? 'normal') : r.finish;
    const readableAll = rows.filter((r) => isGradedEstimateReadable(r, primaryByCard.get(r.cardId) ?? 'normal'));
    // La precedencia scoped > heredada se decide DESPUES de mirar frescura (abajo): una scoped RANCIA no debe tapar a una heredada
    // FRESCA del mismo (carta, grado, acabado). Aqui solo se toman las legibles.
    const readable = readableAll;
    if (readable.length === 0) return map;
    // FX izada UNA vez por request (no por fila), igual que en `getReferencesBatch`.
    const fx = await this.fxSnapshotSafe();
    const bestFreshByKey = new Map<string, (typeof rows)[number]>();
    const legacyFreshByKey = new Map<string, (typeof rows)[number]>();
    const legacyStaleByKey = new Map<string, (typeof rows)[number]>();
    // v1.50.3-c: la MEJOR de las DESCARTADAS por frescura, por clave. Solo la consumen `preview` y
    // `review` (`includeStaleForDiagnostics`); en la ruta pública se calcula y se tira.
    const bestStaleByKey = new Map<string, (typeof rows)[number]>();
    for (const r of readable) {
      // `isManual` se deriva UNA vez por fila y se reusa (antes se calculaba dos veces en este mismo
      // método): las dos señales son SEPARADAS —una fila puede venir marcada manual con un `source`
      // distinto de `manual`—, así que la regla vive en un solo sitio.
      const isManual = r.isManualOverride === true || r.source === 'manual';
      const k = `${r.cardId}|${r.gradeKey}|${effFinish(r)}`;
      // ⚠️ v1.50.3 (§4.38m) — PASO 1: se descarta lo RANCIO **antes** de comparar. `isStaleByOrigin` es
      // el MISMO predicado que aplican las puras (`usable()`/`isStaleRef`), así que no hay dos verdades
      // sobre qué es fresco; lo único que cambia es CUÁNDO se aplica.
      // P-53 §3: la frescura mide contra `evidenceDate ?? capturedDate`. Hoy las filas graded tienen
      // `evidenceDate = null` ⇒ cae a `capturedDate` ⇒ IDÉNTICO al comportamiento previo (CA-10). El
      // comportamiento nuevo solo emerge si en el futuro se cablea la evidencia del parser graded.
      const evidenceDate = r.evidenceDate ? r.evidenceDate.toISOString().slice(0, 10) : null;
      const target = isStaleByOrigin(
        r.capturedDate.toISOString().slice(0, 10),
        isManual,
        today,
        cfg,
        evidenceDate,
      )
        ? isLegacy(r)
          ? legacyStaleByKey
          : bestStaleByKey
        : isLegacy(r)
          ? legacyFreshByKey
          : bestFreshByKey;
      // PASO 2: dentro de CADA cubeta gana el mejor con el comparador de siempre (§4.27f-2 intacto).
      const cur = target.get(k);
      if (cur == null || isBetterRef(r, cur)) target.set(k, r);
    }
    // Precedencia POR ACABADO tras la frescura: la scoped FRESCA gana a la heredada; la heredada solo entra donde la scoped no tiene
    // fila fresca (una scoped rancia no la tapa). Lo mismo, aparte, para el fallback rancio del diagnostico.
    for (const [k, r] of legacyFreshByKey) if (!bestFreshByKey.has(k)) bestFreshByKey.set(k, r);
    for (const [k, r] of legacyStaleByKey) if (!bestStaleByKey.has(k)) bestStaleByKey.set(k, r);
    // ⚠️ FALLBACK DE DIAGNÓSTICO (v1.50.3-c) — **solo** si el caller lo pide, y **solo** para las claves
    // que NO tienen ninguna fila fresca. Ver el bloque «El diagnóstico ve...» del docblock.
    if (opts?.includeStaleForDiagnostics === true) {
      for (const [k, r] of bestStaleByKey) if (!bestFreshByKey.has(k)) bestFreshByKey.set(k, r);
    }
    for (const r of bestFreshByKey.values()) {
      const mxnCents = this.liveMxnCents(r, fx);
      // Money-safe: un `<= 0` NO es un estimado (no se emite ni se usa para resolver escalón).
      if (!Number.isInteger(mxnCents) || mxnCents <= 0) continue;
      const gradeValue = r.gradeKey.split(':')[2] ?? '';
      const list = map.get(r.cardId);
      const ref: GradedEstimateRef = {
        gradeValue,
        gradeKey: r.gradeKey,
        mxnCents,
        capturedDate: r.capturedDate.toISOString().slice(0, 10),
        // v1.50.2 (§4.38m): el ORIGEN de la fila que GANÓ la resolución. Solo decide SI el elemento se
        // emite (y con qué ventana de frescura se mide); nunca QUÉ se emite.
        isManual: r.isManualOverride === true || r.source === 'manual',
        // v1.50.3-f (M-43, §4.38l.4.4B): la NATURALEZA de esa misma fila. Viaja **solo** al diagnóstico
        // de admin; ninguna rama de composición del storefront la lee (la indistinguibilidad de fases
        // de (g) sigue intacta) y ninguna decisión de esta ruta depende de ella.
        refKind: r.refKind,
        finish: effFinish(r),
        // Manual heredada en una carta de 2+ acabados: aun no confirmada por acabado (1 solo acabado real ⇒ sin etiqueta).
        legacyManual: isLegacy(r) && multiFinishCards.has(r.cardId),
      };
      if (list) list.push(ref);
      else map.set(r.cardId, [ref]);
    }
    return map;
  }

  /**
   * v1.50.2 (§4.38l, INV-D) — GRADOS CON SLAB PUBLICADO por carta. **UNA** query batcheada, nunca una
   * por grupo: es la 3ª (y última) del gancho, la que lleva el coste a **+3 con el dial `on`**.
   *
   * ### Por qué existe (y por qué es dinero, no cosmética)
   * La fila del **estimado** y la **referencia de mercado real de una pieza PSA N publicada** son **LA
   * MISMA FILA** (`cardId` + `productType='graded'` + `gradeKey` + `finish='normal'`). Cuando la carta
   * tiene un slab publicado de ese grado, ese número **alimenta el precio de venta real de esa pieza**.
   * Un «estimado» tecleado ahí **mueve dinero**. La guarda de ESCRITURA (`422`/`409` en el override)
   * impide capturas nuevas; ésta, la de LECTURA, **neutraliza además las filas escritas ANTES de la
   * regla**, que la guarda de escritura por sí sola no puede alcanzar.
   *
   * Devuelve los `gradeValue` (`"10"`, `"9"`), no las claves: es lo que consumen las puras de §4.38c.
   * Solo cuenta inventario **vendible de plataforma** (`ownerType='platform'`, `status='listed'`) — un
   * slab en bóveda de un cliente, o retirado, no es una publicación cuyo precio podamos mover.
   */
  async getPublishedSlabGradesBatch(cardIds: string[]): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    const ids = [...new Set(cardIds)];
    if (ids.length === 0) return map;
    const rows = await this.prisma.inventoryItem.findMany({
      where: {
        cardId: { in: ids },
        productType: 'graded',
        ownerType: 'platform',
        status: 'listed',
        gradingCompany: GRADED_ESTIMATE_COMPANY,
        gradeValue: { in: [...GRADED_ESTIMATE_GRADE_VALUES] },
      },
      select: { cardId: true, gradeValue: true },
      distinct: ['cardId', 'gradeValue'],
    });
    for (const r of rows) {
      if (r.gradeValue == null) continue;
      const list = map.get(r.cardId);
      if (list) {
        if (!list.includes(r.gradeValue)) list.push(r.gradeValue);
      } else {
        map.set(r.cardId, [r.gradeValue]);
      }
    }
    return map;
  }

  /**
   * v1.50.2 (§4.38l.1, INV-D) — GUARDA DE ESCRITURA del override manual con `productType:'graded'`.
   *
   * Devuelve las piezas **publicadas** (plataforma, `listed`) de ese `(cardId, gradingCompany,
   * gradeValue)`. Si hay al menos una, la fila `(cardId,'graded',gradeKey,'normal')` **no es un
   * estimado**: es la referencia de mercado REAL de esas piezas, y escribir un «estimado» ahí les
   * cambiaría el precio de venta. El caller responde `409 GRADED_ESTIMATE_SLAB_PUBLISHED`.
   *
   * El `gradeKey` es la fuente de verdad de la identidad de grado (`graded:<company>:<grade>`), la
   * MISMA que produce `buildGradeKey`: así la guarda no puede desalinearse de la clave que se escribe.
   * Un `gradeKey` con otra forma ⇒ `[]` (no bloquea): la validación de forma es de la ruta, no de esta
   * guarda, y bloquear por no-parsear convertiría un error de forma en un `409` engañoso.
   */
  async publishedSlabsForGradeKey(
    cardId: string,
    gradeKey: string,
    // MEN-C (QA): cliente OPCIONAL para poder correr la guarda DENTRO de una transacción del caller
    // (el `DELETE` de §4.38q la repite ahí para cerrar la ventana TOCTOU entre el pre-vuelo y el
    // borrado). Omitido ⇒ el cliente de siempre: ningún call-site existente cambia.
    client: Pick<Prisma.TransactionClient, 'inventoryItem'> = this.prisma,
  ): Promise<{ id: string }[]> {
    const parts = gradeKey.split(':');
    if (parts.length !== 3 || parts[0] !== 'graded') return [];
    const [, company, gradeValue] = parts;
    if (!company || !gradeValue) return [];
    if (!(GRADING_COMPANY_VALUES as readonly string[]).includes(company)) return [];
    return client.inventoryItem.findMany({
      where: {
        cardId,
        productType: 'graded',
        ownerType: 'platform',
        status: 'listed',
        gradingCompany: company as GradingCompany,
        gradeValue,
      },
      select: { id: true },
    });
  }

  /**
   * gradeKey de la referencia de MERCADO del sellado de UN item (`sealed:tcg:<productId>`), o `null`
   * si el item no está mapeado (sin productId → sin mercado). Lo usan los call-sites que batchean
   * referencias de sellado (grid, bulk-publish, bóveda sellada) para no reinventar la clave.
   */
  sealedMarketGradeKeyForItem(item: { tcgplayerProductId: number | null }): string | null {
    return item.tcgplayerProductId != null ? sealedMarketGradeKey(item.tcgplayerProductId) : null;
  }

  /**
   * v1.23-sealed-sales (§4.23d) — resuelve el `sealedMarketRef` (referencia de mercado TCGCSV) de un
   * item sellado: `PriceReference(cardId, 'sealed', 'sealed:tcg:<productId>', 'normal')`. `null` si no
   * mapeado. Uso SINGLE (los batch usan `getReferencesBatch` con `sealedMarketGradeKeyForItem`).
   */
  async getSealedMarketRef(item: {
    cardId: string;
    tcgplayerProductId: number | null;
  }): Promise<PriceInfo> {
    const gradeKey = this.sealedMarketGradeKeyForItem(item);
    if (gradeKey == null) return { status: 'pending' };
    return this.getReference(item.cardId, 'sealed', gradeKey, 'normal');
  }

  /**
   * v1.24-sealed-dedup (H-1) — GATE money-safe del MERCADO del sellado: UNA sola fuente de verdad
   * para «¿cuánto mercado cuenta?». El `sealedMarketRef` solo cuenta con una fila `priced`
   * (`referenceMxnCents` no-null). Antes este predicado estaba copiado en catálogo, Compra, grid,
   * bulk-publish y valuación (H-1: 4-5 copias divergentes).
   *
   * v1.43 (IMP-C, §4.23a — pseudocódigo normativo) — el dial `sealedPriceSource` gobierna **solo la
   * FUENTE AUTOMÁTICA de mercado** (`source='tcgcsv'`). Un **override manual de mercado**
   * (`isManualOverride=true` / `source='manual'`, «FIJAR PRECIO») es una decisión humana explícita y
   * **NO lo gatea el dial**: devuelve su `referenceMxnCents` con `sourceOn` sea `true` o `false`. La
   * fuente automática sigue gateada: con el dial `off` queda INERTE (`null`, fail-closed). Antes del
   * fix el gate anulaba TODO mercado con `sourceOn=false` (incluido el override manual) ⇒ un sellado
   * con «FIJAR PRECIO» y dial `off` re-caía en `PRICE_PENDING` y re-creaba el pendiente en cada
   * re-publicación (bucle IMP-C cola↔publicar). Money-safe intacto: sin override manual y sin mercado
   * de fuente aplicable ⇒ `null` ⇒ (sin `listPriceCents`) `PRICE_PENDING`, nunca 0.
   */
  gateSealedMarketCents(ref: PriceInfo | undefined | null, sourceOn: boolean): number | null {
    // SEC N-1 (money-safe): `<= 0` se trata como «sin mercado», IGUAL que `null`. Aunque una fila
    // `isManualOverride` no debería nacer con `referenceMxnCents<=0` (los guards del alta/override lo
    // rechazan), un dato legacy/migración/ruta futura con 0 NO debe colarse como mercado válido: el gate
    // devuelve `null` (⇒ PRICE_PENDING) y `computeSealedSalePrice` jamás produce un $0 publicado.
    if (ref?.status !== 'priced' || ref.referenceMxnCents == null || ref.referenceMxnCents <= 0)
      return null;
    // Override manual de mercado: sobrevive al dial (decisión humana explícita, máxima precedencia §K).
    // v2.1.6: el discriminante es `source === 'manual'` — `manualOverride()` SIEMPRE lo escribe así, y
    // el flag paralelo `isManualOverride` se retiró del DTO por redundante (dos nombres para el mismo
    // hecho es cómo se diverge). El flag sigue existiendo en la FILA de BD, que es donde importa.
    if (ref.source === 'manual') return ref.referenceMxnCents;
    // Mercado de fuente automática (tcgcsv): gateado por el dial.
    return sourceOn ? ref.referenceMxnCents : null;
  }

  /**
   * v1.24-sealed-dedup (H-1) — RESOLVER ÚNICO del precio de VENTA del sellado. Encapsula el gate del
   * mercado (`gateSealedMarketCents`) + la pura `computeSealedSalePrice` (precedencia override>0 >
   * mercado×spread(subtype) > mercado×spread(global) > PRICE_PENDING). Devuelve el `SealedSpreadResult`
   * completo (`{ salePriceCents, source, status, appliedSpreadPct }`).
   *
   * Consumidores: catálogo (`toListingDTO`), Compra (`orders.salePriceOf`), grid (`loadPricedSealed`) y
   * bulk-publish (`inventory`). Un solo cuerpo ⇒ los cuatro coinciden SIEMPRE (incluida la regla de
   * override=0). SEC-A1: `listPriceCents`/`sealedSubtype`/`ref` salen de BD, los spreads de
   * ConfigSetting (vía `ctx`, izado una vez por request con `loadSealedSpreads`); nada del DTO del cliente.
   */
  resolveSealedSalePrice(
    // 💰 v1.83.1 (§M11-SP.1/SP.12.3): `sealedProduct` OBLIGATORIA en el tipo (SP-3) — el precio del dueño por
    // producto es el peldaño 1. `productType` viaja para que `manualSaleOf` no lea el producto en raw/graded.
    item: ManualSaleInput & { sealedSubtype: string | null },
    ref: PriceInfo | undefined | null,
    ctx: { spreadPctBySubtype: Record<string, number>; fallbackPct: number; sourceOn: boolean },
    // 💰 v1.83.1: los diales que la petición YA izó (⛔ leerlos aquí dentro): con ellos se saca el `L` equivalente
    // del `P` del dueño. Obligatorios: dos piezas del mismo lote no pueden derivarse con diales distintos.
    dials: IvaDials,
  ): SealedSpreadResult {
    const marketCents = this.gateSealedMarketCents(ref, ctx.sourceOn);
    return computeSealedSaleOf(
      manualSaleOf(item),
      item.sealedSubtype,
      marketCents,
      ctx.spreadPctBySubtype,
      ctx.fallbackPct,
      dials,
    );
  }

  // 💰 v1.83 (§M11-SP, SP-19 / techlead «ninguna segunda fórmula»): aquí vivía `computeSealedSalePriceForItem`, un
  // segundo camino al precio del sellado SIN el peldaño del producto. No tenía llamadores (medido: `rg
  // computeSealedSalePriceForItem backend/` ⇒ solo su definición) y se retira: el único camino es
  // `resolveSealedSalePrice`.

  /**
   * Sincroniza el precio de una carta (cache diario) desde el proveedor POR CARTA. Devuelve el
   * PriceInfo: `priced` con la referencia del día, o `pending` si el proveedor no cotizó.
   *
   * ⛔ v1.80.8.4 (API_CONTRACT §M2 `M2-VQ`, ARCHITECTURE §4.36.5 c-bis) — **NO escribe la cola de
   * precio pendiente, nunca.** Hasta v1.80.8.3 escalaba a `PendingPriceEntry` (con `reason=null`,
   * `context='inventory'`) cada pieza cuyo proveedor no contestara: los de graded/sellado son stubs que
   * devuelven siempre `null`, el sellado escalaba con la clave `'sealed'` que nada cierra, y el job
   * `price-sync` barre piezas de clientes y vendidas. Eso era el «SIN MOTIVO» de la cola de VENTA.
   * «El proveedor no contestó hoy» es telemetría del job (log), no trabajo del dueño. La cola de VENTA
   * la escriben solo quienes deciden un precio de venta de plataforma, siempre con motivo. Por eso se
   * fueron también `context`/`refId`/`escalate`: solo existían para la escalada.
   */
  async syncCardPrice(
    card: Card,
    productType: ProductType,
    gradeKey: string,
    finish: Finish = 'normal',
  ): Promise<PriceInfo> {
    // Cache diario: ¿ya hay fila de hoy para ESTE acabado?
    // v1.29 (M-31): esta ruta (graded/sealed/market genérico) escribe con `cardProductId=null`. Como
    // Prisma no tipa `null` en la clave compuesta, la lectura del día usa `findFirst` con el filtro.
    //
    // ⚠️ v1.50.3-f (M-43) — la fila se lee SIN filtrar por naturaleza **a propósito**, y luego se
    // ramifica. Filtrar aquí por `refKind:'market'` habría sido lo natural y habría estado MAL: la
    // `@@unique` NO incluye `refKind`, así que una fila de estimado del mismo día es INVISIBLE para el
    // filtro pero **sigue ocupando la clave**, y el `create` de abajo reventaría con P2002. Se lee la
    // fila real y se decide con ella delante.
    // MONEY-REF-EXEMPT: declarado y razonado en el comentario de arriba — la fila del día se lee SIN
    // filtrar y se RAMIFICA por `refKind`, porque filtrarla la volvería invisible para el `create` y
    // éste reventaría con P2002 (la `@@unique` no incluye `refKind`).
    const existing = await this.prisma.priceReference.findFirst({
      where: {
        cardId: card.id,
        productType,
        gradeKey,
        finish,
        capturedDate: today(),
        cardProductId: null,
      },
    });
    // M-43 (§4.38l.4.4A): el cache de dinero solo lo sirve una fila de MERCADO. Un estimado del día
    // NO es un precio cacheado — devolverlo aquí sería GE-1 por otra puerta (`price-sync` corre sobre
    // el inventario en bóveda, y para un slab `gradeKeyFor` produce EXACTAMENTE `graded:PSA:<n>`, la
    // clave del estimado).
    if (existing && existing.refKind === 'market') {
      return {
        status: 'priced',
        referenceMxnCents: existing.priceMxnCents,
        source: existing.source as PriceSourceStr,
        capturedDate: existing.capturedDate.toISOString().slice(0, 10),
      };
    }

    const provider = await this.providerFor(productType);
    const quote = provider ? await provider.fetchPrice({ card, productType, gradeKey, finish }) : null;

    if (!quote || (quote.priceUsdCents == null && quote.priceMxnCents == null) || quote.source === 'tcgcsv_singles') {
      // §13: una cotización TCGCSV no pasó por la retención B3 ⇒ no se escribe aquí (falla cerrada; el escritor de TCGCSV es el provider/resolver).
      // v1.80.8.4 (§M2 `M2-VQ`): sin cotización ⇒ `pending`, y NADA en la cola (ver docblock).
      return { status: 'pending' };
    }

    const writeSource: Exclude<PriceSourceStr, 'tcgcsv_singles'> = quote.source; // ya descartada TCGCSV arriba (§13)
    let priceMxnCents: number;
    let priceUsdCents: number | null = null;
    let fxRate: number | null = null;
    let fxBufferPct: number | null = null;
    if (quote.priceMxnCents != null) {
      priceMxnCents = quote.priceMxnCents;
    } else {
      const fx = await this.fx.getCurrent();
      priceUsdCents = quote.priceUsdCents!;
      fxRate = fx.rate;
      fxBufferPct = fx.bufferPct;
      priceMxnCents = usdToMxnCents(priceUsdCents, fx.rate, fx.bufferPct);
    }

    // M-43 (§4.38l.4.3 regla 2) — **la naturaleza solo la SUBE un humano con `intent:"market"`; ningún
    // escritor automático la mueve.** Si la fila del día es un estimado, este barrido NO la pisa (ni la
    // promueve ni la degrada): hace skip + traza y devuelve `pending`, exactamente igual que ya hacía
    // ante un `isManualOverride`. v1.80.8.4: ya no escala a la cola (la escalada salió de esta función
    // entera); devolver `pending` es la señal honesta, no un precio heredado.
    // Hoy es un camino inalcanzable —no existe ningún proveedor de mercado `graded` (§4.38l.4.6,
    // candado 4: son *stubs* que devuelven `null`)—; se escribe porque el día que exista, el fallo
    // silencioso sería un P2002 en un job y un precio que nadie explica.
    if (existing) {
      this.logger.warn(
        `price-sync: fila de hoy de ${card.id}/${gradeKey}/${finish} es refKind='${existing.refKind}' ` +
          '(no `market`): NO se escribe la referencia de mercado (M-43, §4.38l.4.3). Retira el estimado ' +
          'o fija el precio con POST /admin/pricing/override e intent:"market".',
      );
      return { status: 'pending' };
    }
    // §PRICE-PATTERN 6.6 (qa MENOR-4): candado de precios COMPARTIDO (como la ingesta) — un lote de la prueba de `pattern-reclassify` no mide con este `create` a medias.
    const ref = await withPriceWriteShared(this.prisma, (db) =>
      db.priceReference.create({
        data: {
          cardId: card.id,
          productType,
          gradeKey,
          finish,
          source: writeSource,
          priceUsdCents,
          fxRate,
          fxBufferPct,
          priceMxnCents,
          capturedDate: today(),
          isManualOverride: false,
          // M-43 (§4.38l.4.3): escritor de MERCADO ⇒ `market` EXPLÍCITO. Coincide con el default de la
          // columna, y se escribe igual: la tabla de escritores de (l.4.3) no admite «lo pone el default».
          refKind: 'market',
        },
      }),
    );
    return {
      status: 'priced',
      referenceMxnCents: ref.priceMxnCents,
      source: ref.source as PriceSourceStr,
      capturedDate: ref.capturedDate.toISOString().slice(0, 10),
    };
  }

  /**
   * Cola de precio pendiente (transversal: nunca se descarta la carta).
   * v1.8-ronda-c (M-19): la cola es POR ACABADO. `finish` entra a la clave de dedupe y a la fila
   * creada, para que `normal` y `holofoil` de la misma carta sean entradas SEPARADAS.
   */
  async escalatePending(
    cardId: string,
    productType: ProductType,
    gradeKey: string,
    context: 'catalog' | 'portfolio' | 'buylist' | 'inventory',
    refId?: string,
    finish: Finish = 'normal',
    // v1.30 (M-32, §4.29d): productId TCGplayer cuando la línea es un producto SEPARADO. Entra a la
    // clave LÓGICA de dedupe — una entrada de deck_exclusive/promo NO se resuelve al fijar el precio del
    // set_base (money-safe). `null` (default) = base; deja intactos todos los llamadores previos.
    cardProductId: number | null = null,
    // v1.42 (M-40, §4.34a / BLOQ-2b): identidad del SELLADO. Entra a la clave LÓGICA de dedupe (misma
    // mecánica que `finish`/`cardProductId`): dos pendientes de sellado con distinto sealedProductId (ETB
    // vs blíster) son SEPARADAS — resolver el override de uno NO cierra el otro (money-safe). `null`
    // (default) = raw/graded o sellado legacy sin ligar (residual: colapsa bajo 'sealed' hasta curarse).
    sealedProductId: string | null = null,
    // v2.0 (M-41.6, §4.36.5c): POR QUÉ entra a la cola. `no_market` = sin referencia; `premium_at_floor`
    // = guardarraíl. NO entra a la clave de dedupe: si la entrada ya existe con otra razón, se ACTUALIZA
    // (la cola debe reflejar el problema VIGENTE para ser triable, no el de la primera vez).
    reason: PendingReason | null = null,
    // §BUYLIST-ES F3 (§4.5, M8/BES-5): idioma de la versión. Entra a la clave LÓGICA de dedupe (octavo componente): una línea ES abre SU entrada
    // y la inglesa de la misma variante la suya; cerrar una no cierra la otra. Default `en` ⇒ todos los llamadores previos intactos.
    language: CardLanguage = 'en',
  ): Promise<string> {
    // v1.26 (④): devuelve el id de la entrada open (creada o preexistente) para que el llamador
    // (bulkPublish) pueble `pendingPriceEntryId` en la línea PRICE_PENDING (deep-link de UI a M2).
    // Sigue siendo idempotente: dedupe por `(cardId, productType, gradeKey, finish, cardProductId,
    // sealedProductId, status='open')` — v1.30 añade `cardProductId`; v1.42 (M-40) añade `sealedProductId`.
    // 💰 v1.80.8.9 (`M2-VQ9` punto 3): `context` entra a la clave — SIETE componentes. Cada eje tiene SU fila: uno ya
    // no reutiliza ni reescribe el `reason` de la del otro, y el aviso de VENTA no vive en una fila de COMPRA que
    // `?context=inventory` no muestra (VQ-13). El CIERRE no cambia (`closePendingForVariant`).
    // §BUYLIST-ES §4.5 — SIN índice único en la tabla, el dedupe es un `findFirst` + `create`: dos escaladas simultáneas de la misma llave creaban dos filas.
    // Se serializa POR LLAVE (la variante lógica completa, sin `context`/`language`, que son filtros de la lectura) con `pg_advisory_xact_lock`.
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PENDING_QUEUE_GATE_NAMESPACE}::int, hashtext(${pendingQueueLockKey({ cardId, productType, gradeKey, finish, cardProductId, sealedProductId })}))`;
      const open = await tx.pendingPriceEntry.findFirst({
        where: { cardId, productType, gradeKey, finish, cardProductId, sealedProductId, context, language, status: 'open' },
      });
      if (open) {
        if (reason != null && open.reason !== reason) {
          await tx.pendingPriceEntry.update({ where: { id: open.id }, data: { reason } });
        }
        return open.id;
      }
      const created = await tx.pendingPriceEntry.create({
        data: { cardId, productType, gradeKey, finish, cardProductId, sealedProductId, context, language, refId, status: 'open', reason },
      });
      return created.id;
    });
  }

  /**
   * v2.0 (§4.36.5c) — **SALIDA de la cola, simétrica a la entrada**. Cierra las entradas `open` de esa
   * clave cuando el precio VUELVE a resolver (`basis ∈ {market, override, bounty}`). Es COMPORTAMIENTO
   * NUEVO: hasta v1.44 el ingest no cerraba nada y la cola solo se vaciaba con el override manual.
   *
   * Efecto: cuando el siguiente barrido (`price-ingest`) escribe una `PriceReference` real, la entrada
   * se cierra SOLA en la siguiente resolución (publicación, re-publicación o `publish-all`), sin
   * intervención manual. La vía manual (`POST /admin/pricing/override`) NO cambia.
   *
   * ### v2.1.6 (S48-M1) — se cierra por (VARIANTE, EJE, RAZÓN), no por variante
   *
   * Hasta aquí esto era **context-agnóstico a propósito**, con este argumento (v1.26): «la
   * `PriceReference` es COMPARTIDA por clave, así que si el mercado resolvió, resolvió para las dos
   * caras; cerrar solo la del propio contexto dejaría la otra abierta para siempre».
   *
   * **Ese argumento era válido cuando había UNA sola razón** (`no_market`), que efectivamente depende
   * de un dato compartido. **`premium_at_floor` (v2.0) NO lo es:** depende de constantes **distintas
   * por eje** (`sale.floorCents` vs `buy.binCents`, con V7 garantizando `bin < floor`), así que las
   * dos caras **ya no resuelven juntas**. Con el seed y mercado de MX$10:
   *
   * ```
   * VENTA  → 2500c, basis 'floor',  reason 'premium_at_floor'   (bloqueada)
   * COMPRA →  300c, basis 'market', reason  null                (resuelve)
   * ```
   *
   * …así que un cliente autenticado que mandara esa variante en `POST /buylist/requests` **cerraba la
   * entrada que el eje de VENTA había abierto**. No perdía el bloqueo —el seam re-bloquea y re-escala
   * en el siguiente `publish-all`— pero **perdía el AVISO**, que es justo la entrada que §4.36.5c
   * describe como «la que necesita que el dueño mire». Y el peor momento para que la cola se vacíe
   * sola es el **cut-over**, que es cuando más entradas hay.
   *
   * **Regla nueva, por razón:**
   *  - `no_market` ⇒ se cierra **desde cualquier eje** (el argumento v1.26 sigue intacto: el dato que
   *    faltaba es la `PriceReference`, y es compartida).
   *  - `premium_at_floor` ⇒ se cierra **solo desde el eje que la abrió** (`context`). Que mi eje haya
   *    salido del piso no dice NADA sobre el otro.
   *  - `reason = null` (filas históricas anteriores a M-41) ⇒ como `no_market`: son de cuando esa era
   *    la única razón posible. Preserva el comportamiento v1.26 para lo ya escrito.
   */
  async closePendingForVariant(
    cardId: string,
    productType: ProductType,
    gradeKey: string,
    finish: Finish = 'normal',
    cardProductId: number | null = null,
    sealedProductId: string | null = null,
    // v2.1.6 (S48-M1): eje que CIERRA. Omitirlo conserva el cierre total (vía manual del admin, que
    // arregla el dato de mercado compartido — raíz de las DOS razones).
    context?: 'catalog' | 'portfolio' | 'buylist' | 'inventory',
    // §BUYLIST-ES F3 (§4.5): con idioma, cierra SOLO la entrada de esa versión (la línea ES cierra la ES, la EN la EN). Omitido = cierre de todos los
    // idiomas (el dato de mercado compartido resolvió: vía manual del admin y barrido de venta).
    language?: CardLanguage,
  ): Promise<number> {
    // §4.5: mismo candado por llave que `escalatePending` (cerrar y abrir de la misma variante no se pisan).
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PENDING_QUEUE_GATE_NAMESPACE}::int, hashtext(${pendingQueueLockKey({ cardId, productType, gradeKey, finish, cardProductId, sealedProductId })}))`;
      const res = await tx.pendingPriceEntry.updateMany({
      where: {
        cardId,
        productType,
        gradeKey,
        finish,
        cardProductId,
        sealedProductId,
        ...(language ? { language } : {}),
        status: 'open',
        ...(context
          ? {
              OR: [
                // Dato COMPARTIDO ⇒ resolvió para las dos caras (invariante v1.26, intacto).
                { reason: 'no_market' as const },
                { reason: null },
                // Constante POR EJE ⇒ solo puede cerrarla quien la abrió.
                { reason: 'premium_at_floor' as const, context },
              ],
            }
          : {}),
      },
      data: { status: 'resolved', resolvedAt: new Date() },
      });
      return res.count;
    });
  }

  /**
   * §ALTA-LIGA-2 — la OCTAVA escritura de la cola: al FUSIONAR una versión de liga manual con el producto real, las entradas abiertas
   * del id manual (que deja de existir) se cierran dentro de la `tx` de la fusión; si el real aún no tiene precio, el siguiente
   * barrido las reabre con la clave del real. Solo cierra `open`; devuelve cuántas.
   */
  async closePendingOfProduct(tx: Prisma.TransactionClient, tcgplayerProductId: number): Promise<number> {
    const res = await tx.pendingPriceEntry.updateMany({
      where: { cardProductId: tcgplayerProductId, status: 'open' },
      data: { status: 'resolved', resolvedAt: new Date() },
    });
    return res.count;
  }

  /**
   * v1.80.8.4 — **la ESCRITURA del barrido VQ** (API_CONTRACT §M2 `M2-VQ`, ARCHITECTURE §4.36.5 c-bis
   * punto 5). Techlead D-2 (sobre `8a10153e`): vivía en `PriceSyncJobService`, fuera del dueño de la
   * cola; ahora toda escritura de `pendingPriceEntry` está en este servicio (VQ-5 lo vigila).
   *
   * Cierra (`resolved`, `resolvedPriceRefId=null`) las filas `ids` que **sigan** `open`,
   * `context='inventory'`, `reason IS NULL`: el `where` repite el predicado del barrido, así que una
   * fila a la que un escritor le puso motivo (o cerró) entre la lectura y aquí NO se toca. ⛔ No decide
   * QUÉ filas cerrar —eso es del barrido, que casa claves con `saleQueueKeyOf`—. Devuelve cuántas cerró.
   */
  async closeUnreasonedSaleQueueRows(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const res = await this.prisma.pendingPriceEntry.updateMany({
      where: { id: { in: ids }, status: 'open', context: 'inventory', reason: null },
      data: { status: 'resolved', resolvedAt: new Date(), resolvedPriceRefId: null },
    });
    return res.count;
  }

  /**
   * 💰 v1.83 (`API_CONTRACT §M11-SP.2` paso 5) — **el precio del dueño de un producto sellado cierra SU cola de VENTA.**
   *
   * Cierra (`resolved`, `resolvedAt=now`, `resolvedPriceRefId=null`) las `PendingPriceEntry` `open` con
   * `sealedProductId = :id` y `context = 'inventory'`, **con el handle `tx` del `PUT`** (se confirma junto con el precio
   * y su bitácora, o no se confirma). ⛔ No toca las de OTRO producto del mismo set (la clave lleva `sealedProductId`), ni
   * las de COMPRA. Vive aquí porque toda escritura de la cola es de `PricingService` (VQ-5). Devuelve cuántas cerró.
   */
  async closeSealedProductSaleQueue(tx: Prisma.TransactionClient, sealedProductId: string): Promise<number> {
    const res = await tx.pendingPriceEntry.updateMany({
      where: { sealedProductId, context: 'inventory', status: 'open' },
      data: { status: 'resolved', resolvedAt: new Date(), resolvedPriceRefId: null },
    });
    return res.count;
  }

  /**
   * v1.80.8.5 — **la ESCRITURA de la rama nueva del barrido VQ** (API_CONTRACT §M2 `M2-PF`, ARCHITECTURE
   * §4.36.5 c-ter). Cierra (`resolved`, `resolvedAt=now`, `resolvedPriceRefId=null`) las filas `ids`
   * que **sigan** `open`, `context='inventory'`, `reason='premium_at_floor'`: el `where` repite el
   * predicado, así que ⛔ nunca toca COMPRA (`buylist`), ni `no_market`, ni `null`. ⛔ No decide QUÉ
   * filas cerrar —eso es del barrido, que mira la rareza con `premiumFloorPublishes`—. Devuelve cuántas.
   */
  async closeStalePremiumFloorSaleRows(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const res = await this.prisma.pendingPriceEntry.updateMany({
      where: { id: { in: ids }, status: 'open', context: 'inventory', reason: 'premium_at_floor' },
      data: { status: 'resolved', resolvedAt: new Date(), resolvedPriceRefId: null },
    });
    return res.count;
  }

  /**
   * v2.0 (§4.36.5c) — **EL MISMO SEAM que escala CIERRA**. Un solo cuerpo para las dos direcciones:
   *  - `reason != null` ⇒ escala (o actualiza la razón de la entrada abierta) y devuelve su id;
   *  - `reason == null` ⇒ cierra las entradas `open` de esa clave y devuelve `undefined`.
   *
   * Tenerlo en UNA función es lo que impide que la salida se olvide en un call-site (que es
   * exactamente lo que pasó hasta ahora: había entrada y no había salida).
   */
  async settlePendingForVariant(
    reason: PendingReason | null,
    key: {
      cardId: string;
      productType: ProductType;
      gradeKey: string;
      finish?: Finish;
      cardProductId?: number | null;
      sealedProductId?: string | null;
      /** §BUYLIST-ES F3 (§4.5): idioma de la versión; ausente = `en` al escalar y todos los idiomas al cerrar. */
      language?: CardLanguage;
    },
    context: 'catalog' | 'portfolio' | 'buylist' | 'inventory',
    refId?: string,
  ): Promise<string | undefined> {
    const finish = key.finish ?? 'normal';
    const cardProductId = key.cardProductId ?? null;
    const sealedProductId = key.sealedProductId ?? null;
    if (reason != null) {
      return this.escalatePending(
        key.cardId,
        key.productType,
        key.gradeKey,
        context,
        refId,
        finish,
        cardProductId,
        sealedProductId,
        reason,
        key.language ?? 'en',
      );
    }
    // v2.1.6 (S48-M1): el EJE viaja al cierre. Sin él, el eje de compra podía apagar el aviso que
    // había abierto el de venta (razones con constantes distintas por eje).
    await this.closePendingForVariant(
      key.cardId,
      key.productType,
      key.gradeKey,
      finish,
      cardProductId,
      sealedProductId,
      context,
      key.language,
    );
    return undefined;
  }

  /**
   * v1.12-catalog-pricing (§4.13a) → GENERALIZADO por WS-A (v1.14-price-ingest, §4.15c/§4.15g).
   * Pobla `PriceReference` de MERCADO de una carta/acabado. Upsert idempotente por día sobre la
   * clave `(cardId, 'raw', 'raw:NM', finish, capturedDate=hoy)`.
   *
   * WS-A: antes hardcodeaba `source='pokemontcg_io'` y asumía USD. Ahora acepta `source`
   * (`PriceSource`) y `currency` para servir también al ingest del proveedor de PAGA:
   *  - `currency==='USD'` → convierte con `usdToMxnCents(market, fx.rate, fx.bufferPct)` (colchón #13),
   *    guarda `priceUsdCents` + `fxRate`/`fxBufferPct` (trazabilidad de la conversión).
   *  - `currency==='MXN'` → SIN conversión ni colchón (el colchón es un cushion del riesgo FX
   *    USD→MXN; si el proveedor ya da MXN no hay FX que amortiguar). `priceUsdCents`/`fx*` = null.
   *
   * - **NO pisa overrides manuales:** si la fila de hoy existe con `isManualOverride=true`, hace
   *   **skip** (el override del admin manda, §4.1).
   * - **NO escala pendientes:** este flujo (catálogo completo) nunca encola `PendingPriceEntry`.
   *   El llamador solo invoca este método cuando hay `market > 0` (validado por el adapter).
   * - **FX pre-cargado:** recibe el snapshot `{ rate, bufferPct }` cargado una sola vez por corrida
   *   (no llama `FxService` por carta) — FX una vez por corrida (§4.15f).
   */
  async persistMarketReference(
    cardId: string,
    finish: Finish,
    // §13.4(b): una fila de fuente `tcgcsv_singles` SOLO entra como `RetainedPriceRow` (ya pasó por `shouldRetainTcgcsvPrice`); las demás fuentes, como siempre.
    market: PersistMarketInput,
    fx: { rate: number; bufferPct: number },
    // v1.29 (M-31, §4.27f): el fallback PPT de singles y las gradeadas escriben con `cardProductId=null`
    // (el PRIMARIO tcgcsv_singles por producto lo escribe el CardProductResolver con su cardProductId).
    cardProductId: string | null = null,
    // P-PROMOS (§5.12): el import de cartas escribe el precio DENTRO de su transacción (todo-o-nada).
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<void> {
    // §PRICE-PATTERN 6.6 (IMP-B): toda escritura de mercado toma el candado COMPARTIDO con la prueba del job (`price-write-lock.ts`). Cliente raíz ⇒
    // transacción corta; ya dentro de una (import, bucle por tandas) ⇒ solo toma el candado y sigue.
    if ('$transaction' in db) return withPriceWriteShared(db, (tx) => this.persistMarketReference(cardId, finish, market, fx, cardProductId, tx));
    // Defensa en ejecución de §13.4(b): una fila TCGCSV sin marca de retención NO se escribe (el tipo ya lo impide al compilar).
    if (market.source === 'tcgcsv_singles' && !isRetainedRow(market)) return;
    await lockPriceWriteShared(db);
    const productType: ProductType = 'raw';
    const gradeKey = 'raw:NM';
    const capturedDate = today();
    const isUsd = market.currency === 'USD';
    // §PRECIO-EVIDENCIA PE-8 (invariante de TODO escritor): una fila con veredicto vigente `sin_respaldo`/`sin_verificar` (modo `on`) NO se reescribe
    // con el market descartado, venga de donde venga (barrido, refresco puntual, auto-link, importación): lo que se escribe es lo que la regla emite (el mid).
    let marketCents = market.marketCents;
    if (isUsd && market.source === 'tcgcsv_singles' && cardProductId != null) {
      const emitted = await evidenceEmittedUsd({ prisma: db, settings: this.settings, warn: (m) => this.logger.warn(m) }, cardProductId, finish, marketCents);
      if (emitted === 0) return; // veredicto de corte sin mid: no hay referencia que emitir; se conserva la anterior
      marketCents = emitted ?? marketCents;
    }
    const priceMxnCents = isUsd
      ? usdToMxnCents(marketCents, fx.rate, fx.bufferPct)
      : market.marketCents;
    const priceUsdCents = isUsd ? marketCents : null;
    const fxRate = isUsd ? fx.rate : null;
    const fxBufferPct = isUsd ? fx.bufferPct : null;

    // ⚠️ P-53 §2 — **ESTE es el ESCRITOR DIARIO (`ingestSinglesForSet` → cron `price-ingest-1/2`), y su
    // ritmo de escritura cambió: WRITE-ON-CHANGE.** Hasta P-53 la CLAVE de lectura incluía
    // `capturedDate = today()`, así que cada barrido materializaba UNA fila POR (carta, producto,
    // acabado) POR DÍA aunque el precio no se moviera (~28,559 filas/día que el disco no sostiene). Ahora
    // se escribe **solo cuando el VALOR cambia**:
    //  - **El VALOR es `priceUsdCents` (+ `fxBufferPct`), NO `priceMxnCents`.** El MXN se deriva de
    //    `priceUsdCents × FX del día` y la FX Banxico se mueve a diario aunque el USD no ⇒ medir el
    //    cambio sobre el MXN casi no colapsaría nada. La deriva de FX es una conversión derivada, no un
    //    cambio de precio; se recompone en cada lectura viva (`liveMxnCents`). `fxBufferPct` SÍ entra al
    //    predicado (dial de negocio). Con currency MXN (el proveedor ya da MXN, sin FX que amortiguar) el
    //    valor ES `priceMxnCents`.
    //  - **Día sin cambio:** 0 filas nuevas; se avanza `evidenceDate` de la vigente (nunca retrocede) ⇒
    //    money-safe (la valuación viva recompone el MISMO MXN) y `hasRecentIngest` (§4.3) ve la
    //    confirmación (cierra ALTO-2: la evidencia AHORA sí se escribe).
    //  - **Día de cambio (USD/colchón distinto, sin fila, o la vigente es un estimado):** fila NUEVA del
    //    día con `capturedDate = evidenceDate = today`. Cada punto de cambio sobrevive ⇒ la serie de
    //    valor por fecha (`computeSetValue` forward-fill) es idéntica.
    //  - **Override manual vigente (§4.1/§4.27f):** el escritor de mercado NO lo pisa ni le bump-ea
    //    `evidenceDate`.
    //
    // Clave de la SERIE (SIN `capturedDate`): la fila VIGENTE es la más reciente. `cardProductId` puede
    // ser `null` (fallback PPT/graded) o un id (primario `tcgcsv_singles`) ⇒ findFirst (Prisma no tipa
    // `null` en la @@unique compuesta; invariante de un renglón/día por app).
    // ⭐ v1.91⟨precios⟩ errata (M-76, §4.PRE (i)) — DOS lecturas, por una razón medida: (1) el override
    // manual SUPRIME al escritor de mercado (§4.1/§4.27f) sin importar la fuente, así que la comprobación
    // del manual es source-AGNÓSTICA; (2) la serie write-on-change es POR FUENTE, para no TOMAR ni PISAR
    // una fila de árbitro de otra fuente (`tcgdex`/`cardmarket`, misma cubeta `cardProductId=null`) ni
    // chocar P2002. Sin (2), al añadir `source` a la `@@unique`, el `findFirst`+update cruzaría fuentes.
    // MONEY-REF-EXEMPT: comprobación de override manual del ESCRITOR (suprime escritura), no candidata.
    const manualPresent = await db.priceReference.findFirst({
      where: { cardId, productType, gradeKey, finish, cardProductId, isManualOverride: true },
      select: { id: true },
    });
    // No pisa el override manual del admin (§4.1/§4.27f) — ni escribe su propia fila mientras exista.
    if (manualPresent) return;
    // MONEY-REF-EXEMPT: lectura de la CLAVE DE LA SERIE POR FUENTE de un ESCRITOR (mercado raw), no de
    // candidatas de precio. `source` en el `where` ⇒ cada fuente su serie (igual que `persistArbiterReference`).
    const current = await db.priceReference.findFirst({
      where: { cardId, productType, gradeKey, finish, cardProductId, source: market.source as PriceSource },
      orderBy: { capturedDate: 'desc' },
      select: {
        id: true,
        capturedDate: true,
        evidenceDate: true,
        isManualOverride: true,
        refKind: true,
        priceUsdCents: true,
        priceMxnCents: true,
        fxBufferPct: true,
      },
    });

    // ¿El VALOR es el MISMO que la fila vigente de MERCADO? → confirmar (avanzar evidencia), NO insertar.
    const sameValue =
      current != null &&
      current.refKind === PriceRefKind.market &&
      (isUsd
        ? current.priceUsdCents === priceUsdCents &&
          current.fxBufferPct != null &&
          Number(current.fxBufferPct) === fxBufferPct
        : current.priceUsdCents === null && current.priceMxnCents === priceMxnCents);

    if (sameValue) {
      // Día sin cambio: 0 filas nuevas. Solo avanza `evidenceDate` (invariante: nunca retrocede).
      // `capturedDate`/`priceMxnCents`/`fxRate` de la vigente NO se tocan (congelarlos es inocuo: toda
      // lectura viva recompone MXN desde el USD vigente; el único lector del MXN congelado —la rama
      // `asOf` de `computeSetValue`— se corrige en el job del snapshot, §4.1).
      if (current!.evidenceDate == null || current!.evidenceDate < capturedDate) {
        await db.priceReference.update({
          where: { id: current!.id },
          data: { evidenceDate: capturedDate },
        });
      }
      return;
    }

    // Cambió el valor (o no había fila, o la vigente es un estimado): fila del día (write-on-change).
    const data = {
      source: market.source,
      priceUsdCents,
      fxRate,
      fxBufferPct,
      priceMxnCents,
      isManualOverride: false,
      // M-43 (§4.38l.4.3) — escritor de MERCADO ⇒ `market`, en el `create` **Y** en el `update`. Aquí
      // `productType`/`gradeKey` están HARDCODEADOS a `raw`/`raw:NM` (§4.38l.4.6, candado 2), así que
      // esta fila nunca puede ser la del estimado; se fija igual porque la regla de (l.4.3) es del
      // ESCRITOR y no admite excepciones «porque en este call-site no puede pasar».
      refKind: PriceRefKind.market,
      // P-53 §1: el día del cambio la evidencia coincide con la captura.
      evidenceDate: capturedDate,
    };
    // Idempotencia intra-día: si la vigente ES la fila de HOY (re-run del mismo día con valor nuevo), se
    // corrige en su sitio (sin colisión con la @@unique de 6 campos). Si no, fila NUEVA del día.
    if (current != null && current.capturedDate.getTime() === capturedDate.getTime()) {
      await db.priceReference.update({ where: { id: current.id }, data });
    } else {
      await db.priceReference.create({
        data: {
          cardId,
          productType,
          gradeKey,
          finish,
          capturedDate,
          ...(cardProductId != null ? { cardProductId } : {}),
          ...data,
        },
      });
    }
  }

  /**
   * v1.91⟨precios⟩ (M-75, §PRE.A / ARCHITECTURE §4.PRE (e)) — ESCRITOR DE UNA FUENTE DE ÁRBITRO
   * (`tcgdex`/`cardmarket`). 💰 DINERO: estas filas VOTAN la mediana.
   *
   * ⚠️ **Por qué NO reusa `persistMarketReference`.** Aquél mantiene UNA serie por
   * `(cardId,productType,gradeKey,finish,cardProductId)` SIN mirar `source` (write-on-change con
   * último-escritor-gana): escribir `tcgdex` y `cardmarket` por ahí haría que el segundo PISARA al
   * primero y el árbitro vería UNA sola familia. Aquí la serie se lleva **por FUENTE** (el `findFirst`
   * filtra `source`), así que ambas fuentes COEXISTEN en `cardProductId=null` — Postgres trata los NULL
   * como DISTINTOS en la `@@unique`, así que no colisionan (criterio medido 2026-10-11). ⛔ NO cambia la
   * FORMA de `PriceReference` (§PRE.H): solo añade filas con los dos valores nuevos de `source`.
   *
   * - `tcgdex` (USD): persiste `priceUsdCents` + `fxRate`/`fxBufferPct` ⇒ la lectura recomputa FX VIVA
   *   (`liveMxnCents`), igual que `tcgcsv_singles`.
   * - `cardmarket` (EUR): persiste `priceMxnCents` horneado y `priceUsdCents=null` ⇒ CONGELADO (no hay
   *   serie EUR viva; el provider ya convirtió con la tasa EUR del día).
   *
   * NO toca el override manual de la variante (vive como fila `source='manual'`, otra serie) ni le
   * avanza evidencia. Write-on-change intra-día por valor (evita filas basura diarias).
   */
  async persistArbiterReference(row: {
    source: 'tcgdex' | 'cardmarket';
    cardId: string;
    finish: Finish;
    productType: ProductType;
    gradeKey: string;
    marketCents: number;
    currency: 'USD' | 'EUR';
    priceMxnCents: number;
    capturedDate: string; // 'YYYY-MM-DD'
    cardProductId?: string | null;
    fxRate?: number | null;
    fxBufferPct?: number | null;
  }): Promise<void> {
    // §PRICE-PATTERN 6.6 (IMP-B): candado compartido con la prueba del job (ver `price-write-lock.ts`).
    return withPriceWriteShared(this.prisma, (tx) => this.persistArbiterReferenceIn(row, tx));
  }

  private async persistArbiterReferenceIn(
    row: Parameters<PricingService['persistArbiterReference']>[0],
    db: Prisma.TransactionClient,
  ): Promise<void> {
    const cardProductId = row.cardProductId ?? null;
    if (!(row.priceMxnCents > 0)) return; // money-safe: nunca una fila de mercado en 0/negativo.
    const capturedDate = new Date(`${row.capturedDate}T00:00:00.000Z`);
    if (!Number.isFinite(capturedDate.getTime())) return;
    const isUsd = row.currency === 'USD';
    const priceUsdCents = isUsd ? row.marketCents : null;
    const fxRate = isUsd ? (row.fxRate ?? null) : null;
    const fxBufferPct = isUsd ? (row.fxBufferPct ?? null) : null;

    // Serie POR FUENTE (incluye `source` en el where — la diferencia con persistMarketReference).
    // MONEY-REF-EXEMPT: lectura de la CLAVE DE LA SERIE de un ESCRITOR (árbitro), no de candidatas.
    const current = await db.priceReference.findFirst({
      where: { cardId: row.cardId, productType: row.productType, gradeKey: row.gradeKey, finish: row.finish, cardProductId, source: row.source },
      orderBy: { capturedDate: 'desc' },
      select: { id: true, capturedDate: true, priceUsdCents: true, priceMxnCents: true, fxBufferPct: true, refKind: true },
    });

    const data = {
      source: row.source,
      priceUsdCents,
      fxRate,
      fxBufferPct,
      priceMxnCents: row.priceMxnCents,
      isManualOverride: false,
      refKind: PriceRefKind.market,
      evidenceDate: capturedDate,
    };

    // Mismo valor y misma fila de HOY ⇒ nada que hacer (idempotente intra-día). Mismo valor fila vieja
    // ⇒ se escribe la del día (write-on-change avanza la serie). Valor nuevo ⇒ update si es de hoy, si no create.
    if (current != null && current.capturedDate.getTime() === capturedDate.getTime()) {
      await db.priceReference.update({ where: { id: current.id }, data });
      return;
    }
    await db.priceReference.create({
      data: {
        cardId: row.cardId,
        productType: row.productType,
        gradeKey: row.gradeKey,
        finish: row.finish,
        capturedDate,
        ...(cardProductId != null ? { cardProductId } : {}),
        ...data,
      },
    });
  }

  /**
   * v1.91⟨precios⟩ errata (cuestión B, §PRE.F / ARCHITECTURE §4.PRE (d)) — `accept` de la cola de
   * revisión: promueve una `PriceReference` ROBUSTA **NO-manual** (`isManualOverride=false`,
   * `refKind='market'`, ⛔ **nunca** `source='manual'`) como nueva base SANA. 💰 DINERO.
   *
   * ⚠️ **No es `applyManualOverride`:** aquél fija tier-0 (`source='manual'`, `isManualOverride=true`) y
   * CONGELA la variante (el árbitro filtra `isManualOverride=false` y no la vuelve a tocar). `accept` NO
   * congela: escribe una fila de mercado de una fuente ADMITIDA (la representativa de la mediana), de
   * modo que el barrido SIGUE arbitrando la variante y un salto FUTURO vuelve a disparar el candado
   * (§4.PRE (d)). El valor es el `proposedMxnCents` en MXN congelado (`priceUsdCents=null`): es el número
   * que el dueño aceptó, no se re-deriva por FX.
   */
  async promoteRobustReference(input: {
    cardId: string;
    productType: ProductType;
    gradeKey: string;
    finish: Finish;
    priceMxnCents: number;
    source: string;
    tx?: Prisma.TransactionClient;
  }): Promise<{ ref: PriceReference }> {
    const db = input.tx ?? this.prisma;
    if (input.source === 'manual') {
      // Defensa en profundidad (§PRE.F): `accept` JAMÁS escribe tier-0. Eso es exclusivo de `manual`.
      throw new Error('promoteRobustReference: source no puede ser manual (accept no congela)');
    }
    // ⭐ v1.91⟨precios⟩ errata E (techlead, money-safe) — DEFENSA EN PROFUNDIDAD: NUNCA una fila de
    // mercado en $0. Es el único escritor de dinero que carecía de esta guarda (`applyManualOverride`
    // exige `>0`, `persistGradedEstimateReference` descarta `<=0`): un `proposedMxnCents=0` (variante
    // sin quotes frescas pero con base, `robust-market.ts` cand==null) aceptado escribiría precio-basura
    // deflacionario que el storefront leería como $0, no como «pendiente». La puerta de `accept`
    // (`price-review.resolve`) ya lo rechaza con 422; esto es el candado del escritor.
    if (!(input.priceMxnCents > 0)) {
      throw new Error(`promoteRobustReference: priceMxnCents debe ser > 0 (recibido ${input.priceMxnCents})`);
    }
    const capturedDate = today();
    const cardProductId = null;
    // §PRICE-PATTERN 6.6 (qa MENOR-4): candado de precios COMPARTIDO (con `input.tx` solo lo toma; sin ella abre una transacción corta). Solo toma ESTE candado: no hay inversión de orden con el job.
    return withPriceWriteShared(db, async (wdb) => {
    // MONEY-REF-EXEMPT: lectura de la CLAVE DE LA SERIE de un ESCRITOR (accept promueve la robusta), no
    // de candidatas de precio. Serie POR FUENTE (incluye `source`, como `persistArbiterReference`): no
    // pisa otras fuentes.
    const existing = await wdb.priceReference.findFirst({
      where: { cardId: input.cardId, productType: input.productType, gradeKey: input.gradeKey, finish: input.finish, capturedDate, cardProductId, source: input.source as PriceSource },
      select: { id: true },
    });
    const data = {
      source: input.source as PriceSource,
      priceUsdCents: null,
      fxRate: null,
      fxBufferPct: null,
      priceMxnCents: input.priceMxnCents,
      isManualOverride: false,
      refKind: PriceRefKind.market,
      evidenceDate: capturedDate,
    };
    const ref = existing
      ? await wdb.priceReference.update({ where: { id: existing.id }, data })
      : await wdb.priceReference.create({
          data: { cardId: input.cardId, productType: input.productType, gradeKey: input.gradeKey, finish: input.finish, capturedDate, ...data },
        });
    return { ref };
    });
  }

  /**
   * v1.50.2 (§4.38a INV-FX / §4.38h.4) — ESCRITOR del estimado PSA de la **fase 2** (ingest automático).
   *
   * Escribe la clave canónica del gancho: `(cardId, 'graded', 'graded:PSA:<grade>', finish='normal',
   * cardProductId=null)` — la MISMA fila que lee el storefront y que escribe el override manual.
   *
   * ### INV-FX (NORMATIVO, de dinero) — por qué esto NO es `persistMarketReference` con otro gradeKey
   * Las dos vías de escritura de esta misma fila usan **unidades distintas**:
   *  - **fase 1 (manual)** → `POST /admin/pricing/override` recibe **MXN directo**, sin FX;
   *  - **fase 2 (este método)** → **PPT entrega USD**, así que se persiste `priceUsdCents` + `fxRate`
   *    (+ `fxBufferPct`), exactamente como ya hace `sealed-price-ingest`, y `liveMxnCents` recompone.
   *
   * **Está PROHIBIDO escribir el numeral USD en `priceMxnCents`.** No es pedantería: un PSA 10 de
   * USD 60 guardado como MX$60 queda ~**19× BAJO** —no alto—, así que ninguna cota superior lo ve, y el
   * gate de magnitud tendría que cazarlo aguas abajo por la cota INFERIOR (§4.38k.2). Es más barato
   * prevenirlo en origen. Por eso el `currency` es un parámetro OBLIGATORIO y no un default.
   *
   * Respeta el override MANUAL (§O.6: `override manual > ingest automático`): si la fila del día ya
   * está marcada manual, **no se toca** — misma guarda que `persistMarketReference`.
   *
   * @returns `true` si escribió, `false` si respetó un override manual (para la traza del job).
   */
  async persistGradedEstimateReference(
    cardId: string,
    gradeValue: string,
    finish: Finish,
    market: { amountCents: number; currency: 'USD' | 'MXN'; source: Exclude<PriceSourceStr, 'tcgcsv_singles'> },
    fx: { rate: number; bufferPct: number },
  ): Promise<boolean> {
    // Money-safe redundante (el parser ya lo garantiza): un <= 0 NO es un estimado.
    if (!Number.isInteger(market.amountCents) || market.amountCents <= 0) return false;
    const productType: ProductType = 'graded';
    const gradeKey = gradedEstimateGradeKey(gradeValue);
    // PSA-ACABADO (docs/specs/PSA_ACABADO.md §1): el estimado es POR ACABADO; `finish` lo decide el ingest.
    const capturedDate = today();
    const isUsd = market.currency === 'USD';
    // Barrido + escritura en la MISMA transaccion Serializable con reintento (spec §7): las filas automaticas previas a
    // PSA-ACABADO (`estimateFinishScoped=false`, no manuales, `graded_estimate`) de esta carta+grado se borran al escribir
    // la nueva. Los manuales y las filas `market` (dinero) NO se tocan.
    return runSerializable(
      this.prisma,
      async (db) => {
        await lockPriceWriteShared(db); // §PRICE-PATTERN 6.6 (qa MENOR-4): candado de precios COMPARTIDO, primera sentencia de la transacción (reentrante en el reintento)
        // MONEY-REF-EXEMPT: lectura de la CLAVE DEL DÍA del ESCRITOR del ingest de estimados — y es la
        // que sostiene la regla 2 de (l.4.3): necesita VER la fila `market` para hacer skip en vez de
        // degradarla. Con el predicado puesto no la vería y la pisaría, que es el fallo exacto.
        const existing = await db.priceReference.findFirst({
          where: { cardId, productType, gradeKey, finish, capturedDate, cardProductId: null },
        });
        if (existing?.isManualOverride) return false; // el override manual gana (§O.6).
        // ⚠️ v1.50.3-f (M-43, §4.38l.4.3 regla 2) — **EL INGEST NUNCA DEGRADA UNA FILA `market`.**
        // Skip + traza, igual que ante `isManualOverride` (misma doctrina (h.4)). Regla general: *la naturaleza
        // solo la SUBE un humano con `intent:"market"`; la automática nunca la baja.*
        if (existing != null && existing.refKind === PriceRefKind.market) {
          this.logger.warn(
            `graded-estimate-ingest: SALTADA card=${cardId} PSA ${gradeValue} finish=${finish} — la fila de hoy es ` +
              "refKind='market' (referencia de MERCADO de una pieza real): el ingest NO la degrada a " +
              'estimado (M-43, §4.38l.4.3 regla 2).',
          );
          return false;
        }
        const data = {
          source: market.source,
          // INV-FX: el numeral USD va a `priceUsdCents`, JAMÁS a `priceMxnCents`.
          priceUsdCents: isUsd ? market.amountCents : null,
          fxRate: isUsd ? fx.rate : null,
          fxBufferPct: isUsd ? fx.bufferPct : null,
          priceMxnCents: isUsd ? usdToMxnCents(market.amountCents, fx.rate, fx.bufferPct) : market.amountCents,
          isManualOverride: false,
          // M-43 (§4.38l.4.3): el ingest de fase 2 escribe SIEMPRE `graded_estimate`, en el `create` **Y** en el `update`.
          refKind: PriceRefKind.graded_estimate,
          // PSA-ACABADO: idem — `create` Y `update` (regla de `refKind`).
          estimateFinishScoped: true,
        };
        if (existing) {
          await db.priceReference.update({ where: { id: existing.id }, data });
        } else {
          await db.priceReference.create({
            data: { cardId, productType, gradeKey, finish, capturedDate, ...data },
          });
        }
        await db.priceReference.deleteMany({
          where: {
            cardId,
            productType,
            gradeKey,
            cardProductId: null,
            refKind: PriceRefKind.graded_estimate,
            estimateFinishScoped: false,
            isManualOverride: false,
          },
        });
        return true;
      },
      { label: 'persistGradedEstimateReference', logger: this.logger, timeout: PRICE_WRITE_INGEST_TX_TIMEOUT_MS, maxWait: 10_000 }, // IMP-1 (qa): espera al lote exclusivo del job (≤ 60 s), no los 5 s por defecto
    );
  }

  /**
   * v1.26 (P-7 ⑤, ARCHITECTURE §4.24e) — REPRECIO FRESCO on-demand de un puñado de cartas. Orquesta
   * el fetch FRESCO puntual (proveedor PRIMARIO PPT por `tcgplayerId` → FALLBACK pokemontcg.io por
   * `externalId`) + el upsert de `PriceReference` (vía `persistMarketReference`, FX del día). Lo usa
   * `bulkPublish({repriceFresh})` ANTES de resolver el precio, para publicar con una referencia
   * RECIÉN traída (no la almacenada stale).
   *
   * CUOTA (money-safe): CAPA a `MAX_FRESH_REPRICE_CARDS` (nunca barre) y respeta el `dailyLimited`
   * del proveedor de PAGA (para de pedirle; el fallback igual intenta). FALLA-SEGURO: un error de
   * proveedor/FX NUNCA propaga ni inventa un precio — la carta se queda `pending` y el llamador cae a
   * la referencia ALMACENADA (o escala). Solo se persiste una fila con `market > 0`.
   *
   * @param cardIds cartas a repreciar (se deduplican y capan).
   * @param finishes acabados a refrescar; si se omite, se usan los `availableFinishes` de cada carta.
   * @returns `{ refreshed, pending, dailyLimited }` — refreshed = cartas con ≥1 referencia nueva.
   */
  async refreshCardPrices(cardIds: string[], finishes?: Finish[]): Promise<RefreshCardPricesResult> {
    const uniqueIds = [...new Set(cardIds)];
    const capped = uniqueIds.slice(0, MAX_FRESH_REPRICE_CARDS);
    if (capped.length === 0) return { refreshed: [], pending: [], dailyLimited: false };

    const cards = await this.prisma.card.findMany({
      where: { id: { in: capped } },
      select: { id: true, externalId: true, tcgplayerId: true, availableFinishes: true },
    });

    const wantForCard = (avail: Finish[] | null | undefined): Finish[] => {
      if (finishes && finishes.length > 0) return [...new Set(finishes)];
      const a = (avail ?? []) as Finish[];
      return a.length > 0 ? a : ['normal'];
    };
    const refs: FreshCardRef[] = cards.map((c) => ({
      cardId: c.id,
      tcgplayerId: c.tcgplayerId,
      externalId: c.externalId,
      finishes: wantForCard(c.availableFinishes as Finish[]),
    }));

    // FX del día izado UNA vez (money-safe: si falla, solo se persisten filas MXN; las USD se omiten).
    let fx: { rate: number; bufferPct: number } | null = null;
    try {
      const cur = await this.fx.getCurrent();
      if (Number.isFinite(cur.rate) && cur.rate > 0) fx = { rate: cur.rate, bufferPct: cur.bufferPct };
    } catch (e) {
      this.logger.warn(`refreshCardPrices: FX getCurrent falló → solo se persisten filas MXN. ${(e as Error).message}`);
    }

    const refreshed = new Set<string>();
    let dailyLimited = false;
    // Cartas aún sin referencia fresca (para intentarlas con el siguiente proveedor de la cadena).
    let pendingRefs = refs;

    for (const provider of this.freshProviders) {
      if (pendingRefs.length === 0) break;
      let result;
      try {
        result = await provider.fetchFreshForCards(pendingRefs);
      } catch (e) {
        // Un proveedor que revienta NO tumba el reprecio (money-safe): se intenta el siguiente.
        this.logger.warn(`refreshCardPrices: proveedor ${provider.source} falló: ${(e as Error).message}`);
        continue;
      }
      if (result.dailyLimited) dailyLimited = true;
      for (const row of result.rows) {
        if (!(row.marketCents > 0)) continue; // money-safe: nunca 0/negativo.
        if (row.currency === 'USD' && fx == null) continue; // sin FX no se inventa el MXN.
        if (row.source === 'tcgcsv_singles') continue; // §13: este fallback no consulta TCGCSV; una fila TCGCSV sin pasar por la retención B3 no se escribe (falla cerrada).
        try {
          await this.persistMarketReference(
            row.cardId,
            row.finish,
            { marketCents: row.marketCents, currency: row.currency, source: row.source },
            fx ?? { rate: 0, bufferPct: 0 }, // fx NO se usa para currency MXN.
          );
          refreshed.add(row.cardId);
        } catch (e) {
          this.logger.warn(`refreshCardPrices: upsert falló para ${row.cardId}/${row.finish}: ${(e as Error).message}`);
        }
      }
      // Solo se reintentan en el fallback las cartas que NO obtuvieron ninguna referencia fresca.
      pendingRefs = pendingRefs.filter((r) => !refreshed.has(r.cardId));
    }

    return {
      refreshed: [...refreshed],
      pending: capped.filter((id) => !refreshed.has(id)),
      dailyLimited,
    };
  }

  /**
   * v1.19-sealed-tcgcsv (§4.19d) — HERMANO de `persistMarketReference` para la referencia de
   * mercado del SELLADO. MISMA doctrina money-safe (upsert idempotente por día, NO clobbea el
   * override manual, NO escala pendientes), con la clave del sellado de mercado:
   * `(cardId=anchorCardId, productType='sealed', gradeKey=sealed:tcg:<productId>, finish='normal',
   * capturedDate=hoy)`, `source='tcgcsv'`.
   *
   * - TCGCSV publica SIEMPRE USD → conversión `usdToMxnCents(market, fx.rate, fx.bufferPct)`
   *   (colchón #13 aplica en cada corrida); se guarda la trazabilidad (`priceUsdCents`, `fxRate`,
   *   `fxBufferPct`).
   * - El gradeKey legacy `'sealed'` (override manual / costo de aportación) NO se toca: dos
   *   productos sellados distintos anclados a la misma Card conviven vía `sealed:tcg:<productId>`.
   * - Esta referencia es INFORMATIVA: no fija `listPriceCents`, no publica, no encola
   *   `PendingPriceEntry` (doctrina §4.19a).
   */
  async persistSealedMarketReference(
    anchorCardId: string,
    tcgplayerProductId: number,
    market: { marketCents: number },
    fx: { rate: number; bufferPct: number },
  ): Promise<void> {
    const productType: ProductType = 'sealed';
    const gradeKey = sealedMarketGradeKey(tcgplayerProductId);
    const finish: Finish = 'normal';
    const capturedDate = today();
    // v1.29 (M-31): sellado no usa CardProduct ⇒ `cardProductId=null` (findFirst + update/create).
    // §PRICE-PATTERN 6.6 (qa MENOR-4): candado de precios COMPARTIDO (transacción corta).
    // MONEY-REF-EXEMPT: lectura de la CLAVE DEL DÍA de un ESCRITOR (sellado). No es candidata de
    // precio; filtrar por naturaleza aquí crearía una segunda fila para la misma clave+día.
    await withPriceWriteShared(this.prisma, async (db) => {
    const existing = await db.priceReference.findFirst({
      where: { cardId: anchorCardId, productType, gradeKey, finish, capturedDate, cardProductId: null },
    });
    // No clobbea el override manual del admin (paridad con persistMarketReference, §4.1).
    if (existing?.isManualOverride) return;
    const priceMxnCents = usdToMxnCents(market.marketCents, fx.rate, fx.bufferPct);
    const data = {
      source: 'tcgcsv' as const, // sealed (fuente `tcgcsv`, no `tcgcsv_singles`)
      priceUsdCents: market.marketCents,
      fxRate: fx.rate,
      fxBufferPct: fx.bufferPct,
      priceMxnCents,
      isManualOverride: false,
      // M-43 (§4.38l.4.3): escritor de MERCADO (sellado) ⇒ `market` en `create` y en `update`.
      refKind: PriceRefKind.market,
    };
    if (existing) {
      await db.priceReference.update({ where: { id: existing.id }, data });
    } else {
      await db.priceReference.create({
        data: { cardId: anchorCardId, productType, gradeKey, finish, capturedDate, ...data },
      });
    }
    });
  }

  /**
   * Override manual del admin (respaldo siempre disponible). Resuelve pendientes.
   *
   * Envoltorio de compatibilidad de `applyManualOverride`: devuelve **solo** la fila escrita, que es lo
   * único que necesitan los call-sites que no auditan (el alta de sellado, §4.19). Quien necesite el
   * `before` para la bitácora (M-44b) usa `applyManualOverride`.
   */
  async manualOverride(
    cardId: string,
    productType: ProductType,
    gradeKey: string,
    priceMxnCents: number,
    finish: Finish = 'normal',
    // H-1 (SEC): cliente transaccional OPCIONAL. Cuando el override se persiste como parte de una
    // transacción mayor (p. ej. el alta de sellado con precio manual), el caller pasa el `tx` para que
    // la escritura del `PriceReference isManualOverride` (y la resolución de pendientes) participe del
    // MISMO commit/rollback que la creación de la pieza — sin este `tx` el override auto-commiteaba y
    // sobrevivía a un rollback (precio de dinero pinneado huérfano). Ausente ⇒ comportamiento previo.
    tx?: Prisma.TransactionClient,
    // SEC N-3 (money-safe): claves LÓGICAS de dedupe del pendiente (paridad con `escalatePending`). Para
    // sellado LEGACY (gradeKey='sealed' COMPARTIDO por varias identidades) el `updateMany` sin este filtro
    // cerraría TODAS las entradas que comparten (cardId,'sealed',finish) — resolviendo pendientes ajenos.
    // Cuando el caller conoce la identidad, restringe la resolución a la entrada correspondiente. El caso
    // MAPEADO ya segrega por gradeKey='sealed:tcg:<id>', así que no lo necesita. `undefined` (default) o
    // clave ausente ⇒ NO se restringe: retrocompat total del override standalone y de raw/graded.
    pending?: { sealedProductId?: string | null; cardProductId?: number | null },
    // ⚠️ v1.50.3-f (M-43, §4.38l.4.3) — **NATURALEZA de la fila que se escribe.** La fija el `intent`
    // del `POST /admin/pricing/override` (`"market"` ⇒ `market`; `"graded_estimate"` ⇒
    // `graded_estimate`), y con `productType` ≠ `graded` es SIEMPRE `market`.
    //
    // **Por qué el default es `market` aquí y por qué eso NO es fail-open** (la pregunta obvia, dado
    // que §4.38l.1 prohíbe expresamente un `intent` opcional-con-default): el fail-open que aquella
    // regla evita es el del **borde HTTP**, donde un operador puede omitir el campo — y ahí el `intent`
    // sigue siendo OBLIGATORIO (`422 GRADED_INTENT_REQUIRED`, sin default, sin cambios). Este parámetro
    // no es la intención del operador: es la naturaleza YA DECIDIDA por el llamador. Los otros
    // call-sites del servicio (alta de sellado con precio manual, §4.19) escriben `sealed`, que es
    // mercado por definición y no tiene intención que declarar. Un parámetro obligatorio aquí les
    // exigiría afirmar algo que su `productType` ya determina.
    refKind: PriceRefKind = PriceRefKind.market,
  ): Promise<PriceReference> {
    const res = await this.applyManualOverride({
      cardId,
      productType,
      gradeKey,
      priceMxnCents,
      finish,
      tx,
      pending,
      refKind,
    });
    return res.ref;
  }

  /**
   * v1.50.3-g (**M-44** + **M-44b**, §4.38l.4.10) — el override manual, con el `before` que la bitácora
   * necesita y con la guarda de NO-DEGRADACIÓN dentro de la escritura.
   *
   * Devuelve la fila escrita **y** el estado de la fila del día ANTES de escribirla (`null` si no
   * existía). El `before` es requisito de diseño de (l.4.10) punto 5: hasta v1.50.3-f la bitácora de
   * `pricing.override` registraba solo el `after`, así que **el monto pisado no era reconstruible desde
   * el audit trail** — ni el que destruye M-44 (ya imposible) ni el del residual (l.4.9) punto 1, el
   * `intent:"market"` mal tecleado, que sigue siendo un riesgo inherente de cualquier override.
   */
  async applyManualOverride(input: ManualOverrideInput): Promise<ManualOverrideResult> {
    const { cardId, productType, gradeKey, priceMxnCents } = input;
    const finish: Finish = input.finish ?? 'normal';
    const refKind: PriceRefKind = input.refKind ?? PriceRefKind.market;
    const pending = input.pending;
    const db = input.tx ?? this.prisma;
    // v1.29 (M-31): el override manual de MERCADO se guarda con `cardProductId=null` (el precio
    // por-producto es del TCGCSV de singles; el override del admin es genérico por carta). findFirst +
    // update-by-id/create (Prisma no tipa `null` en la clave compuesta).
    const cap = today();
    // MONEY-REF-EXEMPT: es la lectura de la CLAVE DEL DÍA de un ESCRITOR (upsert), no una lectura de
    // candidatas. Filtrar por naturaleza aquí rompería el invariante «una fila por clave+día» (`refKind`
    // NO está en la `@@unique`): dejaría de ver la fila que existe y crearía una segunda.
    // v1.91⟨precios⟩ errata (M-76, §4.PRE (i)): el override manual REUSA su propia serie manual O la
    // fila-estimado del día (cut-over M-43 regla 1), pero ⛔ NUNCA una fila de MERCADO automática de
    // OTRA fuente (`tcgdex`/`cardmarket`): con `source` en la `@@unique`, pisar una fila de árbitro la
    // destruiría y podría chocar P2002. El `OR` deja fuera esas filas (market no-manual de fuente ≠
    // manual): una sola fila de árbitro ⇒ `prior=null` ⇒ se CREA la manual aparte, el árbitro intacto.
    // MONEY-REF-EXEMPT: lectura de la CLAVE DEL DÍA del ESCRITOR (override), no de candidatas de precio.
    const prior = await db.priceReference.findFirst({
      where: {
        cardId,
        productType,
        gradeKey,
        finish,
        capturedDate: cap,
        cardProductId: null,
        OR: [{ source: 'manual' }, { refKind: PriceRefKind.graded_estimate }],
      },
    });
    // M-44b: la foto de lo que había, tomada dentro del mismo gesto que lo pisa.
    const before: ManualOverrideBefore | null = prior
      ? { priceMxnCents: prior.priceMxnCents, refKind: prior.refKind, source: prior.source }
      : null;
    // ⚠️ M-43 (§4.38l.4.3 regla 1) — `refKind` va en el `update` **igual que en el `create`**, y ésta es
    // LA línea que el dictamen marca como el trampolín de la migración. La `@@unique` NO incluye
    // `refKind`, así que un `intent:"market"` que caiga sobre la fila-estimado del MISMO día reusa esa
    // fila; omitir aquí la naturaleza la dejaría clasificada como estimado y el slab se quedaría **sin
    // precio** — fallo silencioso, en dirección segura, pero fallo. Es además el gesto exacto que exige
    // el paso 3 del cut-over («re-afirmar cada slab con `intent:"market"` ANTES de migrar»), así que sin
    // esta línea el cut-over no funciona.
    // PSA-ACABADO: un estimado manual SIEMPRE se captura por acabado ⇒ `estimateFinishScoped=true` (create Y update).
    const scoped = refKind === PriceRefKind.graded_estimate ? { estimateFinishScoped: true } : {};
    const data = { source: 'manual' as const, priceMxnCents, isManualOverride: true, refKind, ...scoped };
    const createData = {
      cardId,
      productType,
      gradeKey,
      finish,
      source: 'manual' as const,
      priceMxnCents,
      capturedDate: cap,
      isManualOverride: true,
      refKind,
      ...scoped,
    };
    let ref: PriceReference;
    if (!prior) {
      // Sin fila del día no hay nada que degradar: se crea. La carrera contra un `intent:"market"`
      // concurrente NO puede consumar la degradación por este camino — a lo sumo deja las dos filas, y
      // la de MERCADO sigue siendo candidata de dinero (`MONEY_REF_WHERE`), que es el invariante.
      ref = await db.priceReference.create({ data: createData });
    } else if (refKind !== PriceRefKind.graded_estimate) {
      ref = await db.priceReference.update({ where: { id: prior.id }, data });
    } else {
      // ===== M-44 (§4.38l.4.10, NORMATIVO, DINERO) — BAJAR la naturaleza NO es una operación =====
      //
      // La comprobación es **parte de la escritura, no de su antesala** (punto 4 del dictamen): el
      // `updateMany` lleva la naturaleza en su propio `where`, así que entre decidir y confirmar **no
      // hay ventana**. Postgres re-evalúa el predicado sobre la versión ya confirmada de la fila, de
      // modo que un `intent:"market"` concurrente que gane la carrera deja este `updateMany` en
      // `count = 0` en vez de pisarlo. El `if` de abajo es el **pre-vuelo**, y existe solo para dar el
      // mensaje con el monto vigente; quien manda es el `rowcount`.
      if (prior.refKind === PriceRefKind.market) {
        throw degradeMarketRefConflict(cardId, gradeKey, prior, cap);
      }
      const claimed = await db.priceReference.updateMany({
        where: { id: prior.id, refKind: { not: PriceRefKind.market } },
        data,
      });
      // MONEY-REF-EXEMPT: re-lectura POR ID de la fila que este mismo escritor acaba de reclamar; no
      // es una candidata de precio, es el resultado de la escritura.
      const actual = await db.priceReference.findUnique({ where: { id: prior.id } });
      if (claimed.count === 0) {
        // Se perdió la carrera. Si la fila sigue ahí, ahora es de MERCADO: es exactamente la
        // degradación que M-44 prohíbe, y se rechaza igual que en el pre-vuelo.
        if (actual) throw degradeMarketRefConflict(cardId, gradeKey, actual, cap);
        // Si desapareció (el `DELETE` del gancho borra filas `graded_estimate`, §4.38q) no hay dato de
        // dinero que proteger: se crea de nuevo. Un 409 aquí sería mentira.
      }
      ref = actual ?? (await db.priceReference.create({ data: createData }));
    }
    // v1.8-ronda-c FIX: resuelve SOLO el pendiente de ESTE acabado. Antes el where omitía
    // `finish`, así que un override de `normal` cerraba también el pendiente de `holofoil`.
    // SEC N-3: si el caller aporta la identidad (`sealedProductId`/`cardProductId`), se añade al where
    // para cerrar SOLO la entrada correspondiente (clave de dedupe de `escalatePending`).
    await db.pendingPriceEntry.updateMany({
      where: {
        cardId,
        productType,
        gradeKey,
        finish,
        status: 'open',
        ...(pending?.sealedProductId !== undefined
          ? { sealedProductId: pending.sealedProductId }
          : {}),
        ...(pending?.cardProductId !== undefined ? { cardProductId: pending.cardProductId } : {}),
      },
      data: { status: 'resolved', resolvedPriceRefId: ref.id, resolvedAt: new Date() },
    });
    return { ref, before };
  }

  /**
   * Cola de pendientes para M2 (`GET /admin/pricing/pending`).
   * Tier 0 FIX: incluye la carta (con set) — antes el findMany no hacía `include` y el DTO
   * llegaba sin `cardName`, así que el frontend pintaba el UUID. Shape por entrada: todos los
   * campos del modelo `PendingPriceEntry` (incluido `finish`, M-19) + `cardName` (conveniencia
   * plana que consume el front) + `card { id, name, number, setName }`.
   */
  async pendingQueue(context?: 'catalog' | 'portfolio' | 'buylist' | 'inventory', reason?: PendingReason) {
    // P-6 (§M2): filtro opcional por `context` para los dos buckets de M2 (VENTA=`inventory`,
    // COMPRA=`buylist` read-only). Sin arg → todos los pendientes (back-compat). Shape sin cambios.
    // v1.42 (BLOQ-2b): `sealedProduct` para resolver la identidad de display de la cola (cascada §4.34a:
    // SealedProduct vivo → snapshot ausente aquí → Card.name). Presente solo cuando la entrada trae FK.
    const rows = await this.prisma.pendingPriceEntry.findMany({
      // v2.0 (§M2): filtro `?reason=` — `no_market` la cura sola el barrido; `premium_at_floor` necesita
      // que el dueño mire. Omitido = todas (retro-compatible; `null` en filas históricas).
      where: { status: 'open', ...(context ? { context } : {}), ...(reason ? { reason } : {}) },
      orderBy: { createdAt: 'asc' },
      include: { card: { include: { set: true } }, sealedProduct: true },
    });
    // v2.1 (§4.36.5c / API_CONTRACT §M2) — CONTEO POR MOTIVO sobre la cola COMPLETA, en el MISMO
    // snapshot que la lista (encabezado y filas se pintan del mismo `load` ⇒ no pueden contradecirse).
    //
    // ⚠️ NORMATIVO: los counts IGNORAN `?reason=` pero RESPETAN `?context=`. Es la distinción que hace
    // que el número no mienta: `reason` filtra DENTRO de la cola que el dueño está triando, mientras
    // que `context` elige QUÉ COLA ES (VENTA=`inventory` vs COMPRA=`buylist`, §4.24c). Si respetaran
    // `reason`, al filtrar «premium en el piso» el encabezado diría `0 SIN MERCADO` — mentiría justo
    // cuando más se mira. Si ignoraran `context`, el bucket de VENTA sumaría pendientes de COMPRA.
    //
    // Solo `status='open'`: la cola es una BANDEJA DE TRABAJO; una entrada resuelta no es trabajo.
    //
    // Los DOS números juntos son un DIAGNÓSTICO, no dos cifras (§4.36.9c-3): contra la línea base
    // ≈3/333, `premium_at_floor` subiendo con `no_market` PLANO ⇒ PISO MAL CALIBRADO (hay dato y está
    // por debajo del piso); AMBOS subiendo ⇒ FEED DE MERCADO DEGRADADO — y ahí tocar el piso sería
    // tratar el síntoma y empeorar el precio cuando el feed se recupere.
    const grouped = await this.prisma.pendingPriceEntry.groupBy({
      by: ['reason'],
      where: { status: 'open', ...(context ? { context } : {}) },
      _count: { _all: true },
    });
    // `unknown` = filas con `reason=null` (anteriores a M-41). Existe para que valga el invariante
    // `no_market + premium_at_floor + unknown === nº de entradas open de esa cola`: sin ella, una cola
    // con filas históricas no cuadraría con la lista y parecería un bug del backend.
    const counts = { no_market: 0, premium_at_floor: 0, unknown: 0 };
    for (const g of grouped) {
      const key = g.reason ?? 'unknown';
      counts[key as keyof typeof counts] += g._count._all;
    }

    const data = rows.map(({ card, sealedProduct, ...entry }) => ({
      ...entry,
      cardName: card.name,
      card: {
        id: card.id,
        name: card.name,
        number: card.number,
        setName: card.set.name,
      },
      // v1.42 (BLOQ-2b, §4.34a): identidad de sellado presente SOLO para productType='sealed' (ausente en
      // raw/graded). `cardName`/`card` (arriba) son la identidad de la CARTA ancla (el set al que pertenece);
      // el NOMBRE del producto sellado sale del resolutor único (§4.34a.2(C)): `SealedProduct` vivo → snapshot
      // (ausente aquí) → «Sellado sin identificar». ⛔ v1.94.2: JAMÁS cae al `card.name` del ancla (era el bug
      // del sellado-display). `sealedProductId`/`sealedSubtype` de la FK viva.
      ...(entry.productType === 'sealed'
        ? {
            sealedProductId: entry.sealedProductId ?? null,
            sealedProductName: pieceDisplayIdentityOf({
              productType: 'sealed',
              card,
              sealedProduct,
            }).name,
            sealedSubtype: sealedProduct?.subtype ?? null,
          }
        : {}),
    }));
    return { data, counts };
  }

  async priceHistory(cardId: string): Promise<PriceHistoryEntryDTO[]> {
    // MONEY-REF-EXEMPT: superficie de AUDITORÍA (`priceHistory`, admin-only). `refKind` es aquí
    // justamente el dato que EXPLICA por qué una fila con número no está priciando nada; filtrarla
    // dejaría el historial mudo sobre el caso que más se consulta. §4.38(l.4.4)B.
    // PPT-22-EXEMPT: auditoría admin del historial (`priceHistory`): debe mostrar TODAS las filas, incluidas las que PPT-22 ignora para cotizar.
    const rows = await this.prisma.priceReference.findMany({
      where: { cardId },
      orderBy: { capturedDate: 'desc' },
      // Lista blanca: se selecciona lo que el DTO expone, no la fila entera.
      select: {
        capturedDate: true,
        source: true,
        gradeKey: true,
        productType: true,
        priceMxnCents: true,
        isManualOverride: true,
        // M-43 (§4.38l.4): el historial es la superficie de AUDITORÍA y lee **las dos** naturalezas —
        // NO lleva `MONEY_REF_WHERE`. Ocultar aquí las filas de estimado dejaría al auditor sin poder
        // explicar por qué un slab no tiene precio teniendo una cifra en su clave.
        refKind: true,
      },
    });
    return rows.map(toPriceHistoryEntry);
  }

  // v2.0 (P-48) — `computeSalePrice(ref)` (markup GLOBAL único `SALES_MARKUP_PCT`) RETIRADO: era la
  // palanca de rollback del pricing anterior a v1.13, y con la curva no hay a qué volver. El precio de
  // venta lo resuelve `computeSalePriceForItem` (seam único, §4.36.5b).

  /**
   * v2.0 (P-48, §4.36.5b) — **SEAM ÚNICO DEL EJE DE VENTA**, versión SÍNCRONA (curva ya izada por el
   * caller, patrón BE-25). Devuelve una **DECISIÓN**, no un monto: el precio y el veredicto de
   * publicación salen JUNTOS de la misma llamada.
   *
   * **Por qué la decisión y no el monto (techlead, gate v2.0).** Mientras el seam solo cargaba config y
   * delegaba en la función pura, el guardarraíl vivía FUERA y cada consumidor tenía que acordarse de
   * llamarlo: uno de cinco (`master-set.resolveBuyables`) no se acordó, y el binder ofrecía como
   * `buyable` una premium que el storefront ya ocultaba y el checkout ya rechazaba. La regla «un solo
   * cuerpo» no se sostiene con disciplina; se sostiene con tipos. Aquí es IMPOSIBLE obtener el precio
   * sin recibir el veredicto, y cuando el veredicto bloquea el monto viene en `null`:
   * `pendingReason != null` ⇒ `priceCents === null` y `basis === 'pending'`, sin excepción.
   *
   * **La rareza NO entra al monto (criterio 84).** Entra a `resolvePendingReason`, que devuelve un
   * veredicto —jamás una cantidad— y solo puede SUPRIMIR el precio, nunca fijarlo. La matemática pura
   * de `common/` sigue sin `rarity` ni `finish` en su firma, que es donde §4.36.4 lo exige «hecho tipo».
   *
   * `marketMxnCents` y `curveQuoteCents` se devuelven SIEMPRE (aunque el veredicto bloquee): son la
   * instrumentación honesta del insumo (§4.36.7c) y el diagnóstico del piso mal calibrado que la consola
   * del binder necesita para explicar POR QUÉ se bloqueó.
   */
  decideSalePrice(input: {
    /** Valor de MERCADO de la variante, ya resuelto por el caller (SEC-A1: de BD, jamás del DTO). */
    referenceMxnCents: number | null;
    /**
     * Rareza CANÓNICA — SOLO para el veredicto del guardarraíl (§4.36.5). No entra al monto.
     * Obligatoria (no opcional) A PROPÓSITO: un caller no puede «olvidarla» sin que el compilador lo
     * pare, que es justo la falla que este seam cierra.
     */
    rarityCanonical: string | null;
    /** Fila M-30 de la variante (sellOverrideCents). El `listPriceCents` POR PIEZA lo aplica el caller ANTES. */
    controls?: VariantPriceControls | null;
    /** Curva izada UNA vez por request (BE-25). */
    curve: PricingCurve;
    /**
     * v1.80.8.5 (`M2-PF`, MONEY) — la política del guardarraíl de VENTA, de `loadSalePremiumFloorPolicy()`
     * (izada una vez por request, como la curva). OBLIGATORIA como `rarityCanonical`: no se puede «olvidar».
     */
    premiumFloorPolicy: PremiumFloorPolicy;
  }): SalePriceDecision {
    // 1. EL MONTO — solo del valor de mercado (§4.36.1): `redondeo↑(max(piso, mercado × markup(mercado)))`,
    //    precedencia `sellOverrideCents > curva > pendiente`. Sin rareza, sin acabado.
    const price = computeSalePriceFromCurve(input.referenceMxnCents, input.curve, input.controls);
    // 2. EL VEREDICTO — `no_market` (sin dato el PISO no gana, decisión LOCKED §4.36.0) o el guardarraíl
    //    `premium_at_floor` (una chase en el piso solo puede significar dato de mercado malo). NO dispara
    //    con `override` ni `bounty`: son decisiones deliberadas del admin y no se corrigen (§4.36.6).
    //    v1.80.8.5 (`M2-PF`): el guardarraíl de VENTA consulta el dial — una premium cuya rareza el dial
    //    publica, en el piso, sale con `priceCents = piso` y `pendingReason = null` (como una Common).
    const pendingReason = resolvePendingReason(price.basis, input.rarityCanonical, input.premiumFloorPolicy);
    if (pendingReason != null) {
      // El monto se SUPRIME aquí, en el seam, y no en cada caller: así ninguna superficie puede
      // publicar/cobrar/ofrecer un precio que otra superficie ya considera no publicable.
      return { ...price, priceCents: null, basis: 'pending', pendingReason };
    }
    return { ...price, pendingReason: null };
  }

  /**
   * v2.0 (P-48, §4.36.5b) — el MISMO seam para uso SINGLE: iza la curva por sí mismo cuando el caller
   * no la trae (una sola lectura, `loadPricingCurve`). Delegación pura a `decideSalePrice`: un solo
   * cuerpo, cero matemática propia.
   *
   * Consumidores que DEBEN pasar por aquí o por `decideSalePrice` (§4.36.5b):
   * `catalog.fetchSellable`/`toListingDTO`, `orders.salePriceOf` (checkout auth Y guest),
   * `inventory.bulkPublish`, `publish-all` y el binder de master-set (`resolveBuyables`).
   */
  async computeSalePriceForItem(input: {
    referenceMxnCents: number | null;
    rarityCanonical: string | null;
    controls?: VariantPriceControls | null;
    curve?: PricingCurve;
    /** v1.80.8.5 (`M2-PF`): si el llamador no la trae, se lee con `loadSalePremiumFloorPolicy()`. */
    premiumFloorPolicy?: PremiumFloorPolicy;
  }): Promise<SalePriceDecision> {
    const curve = input.curve ?? (await this.loadPricingCurve());
    const premiumFloorPolicy = input.premiumFloorPolicy ?? (await this.loadSalePremiumFloorPolicy());
    return this.decideSalePrice({ ...input, curve, premiumFloorPolicy });
  }

  /**
   * v1.53 (§4.40.4, **MONEY**) — **la que LANZA.** Delegación pura a `buildGradeKey`: input estricto
   * (unión discriminada) ⇒ una graduada sin empresa+grado **no compila**, y si aun así llega en
   * runtime (fila casteada) revienta con `IncompleteGradeIdentityError` en vez de firmar un PSA 10.
   *
   * **Úsala SOLO en caminos que ESCRIBEN o DECIDEN dinero**: cotización de buylist, creación de
   * solicitud, alta/edición de inventario, override de precio. Para leer/pintar, `tryGradeKeyFor`.
   */
  gradeKeyFor(item: GradeKeyInput): string {
    return buildGradeKey(item);
  }

  /**
   * v1.53 (§4.40.4, **MONEY**) — **la TOLERANTE.** Devuelve `null` cuando la fila es `graded` sin
   * identidad de slab (`gradingCompany`/`gradeValue` nulos — las que creó `convertToInventory`,
   * §9 D-BG-3).
   *
   * **Contrato del `null`, no negociable: NO HAY REFERENCIA ⇒ `precio_pendiente` / «—».** Jamás un
   * default, jamás MX$0, jamás un precio inventado (`PROJECT.md` §E.1). Rellenar este `null` con
   * cualquier `??` reintroduce el defecto con otra sintaxis.
   *
   * La usan las rutas de **lectura/valuación que deben pintar**: bóveda, catálogo, agregados de
   * admin, `price-sync`, `price-ingest` y el export. Ahí un `throw` sería un 500 en una página que
   * hoy renderiza — cambiar un error de dinero por una caída de servicio (§4.40.4b).
   */
  tryGradeKeyFor(item: LooseGradeKeyInput): string | null {
    return tryBuildGradeKey(item);
  }

  /**
   * v1.80.1 (API_CONTRACT §M2-SK **SK-5**, ARCHITECTURE §4.50.1-bis, **MONEY**) — **QUÉ fila de precio
   * valúa esta pieza.** Es la ÚNICA puerta de los seis lectores de patrimonio (holdings, holdingDetail,
   * custodyValue, `/admin/vaults`, `ownedItemRefs`, `inventoryValue`); el censo VK-6
   * (`test/pricing.valuation-callers-census.spec.ts`) impide esquivarla.
   *
   * - sellado **mapeado** ⇒ `sealed:tcg:<id>` con acabado **`normal`** (la fila de mercado del producto se
   *   escribe siempre en `normal`, sea cual sea el `finish` de la pieza);
   * - sellado **sin mapeo** ⇒ `null`. ⛔ **Jamás `'sealed'`**: esa es la llave de COLA (SK-2) y no
   *   identifica al producto — un ETB y un blíster anclados a la misma `Card` comparten fila, así que
   *   valuar con ella es valuar una caja con el precio de otra;
   * - raw / graduada ⇒ exactamente `tryBuildGradeKey` (esta rev no cambia su llave).
   *
   * `null` ⇒ **no hay referencia** ⇒ la pieza no suma y cuenta como pendiente. Ningún `??` lo rellena.
   */
  valuationKeyFor(
    item: LooseGradeKeyInput & { cardId: string; finish: Finish; tcgplayerProductId: number | null },
  ): { cardId: string; productType: ProductType; gradeKey: string; finish: Finish } | null {
    if (item.productType === 'sealed') {
      return item.tcgplayerProductId != null
        ? {
            cardId: item.cardId,
            productType: 'sealed',
            gradeKey: sealedMarketGradeKey(item.tcgplayerProductId),
            finish: 'normal',
          }
        : null;
    }
    // Por el envoltorio (no `tryBuildGradeKey` directo): es la MISMA función, y así un doble de pruebas
    // que fije `tryGradeKeyFor` sigue gobernando la clave raw/graduada de esta puerta.
    const gradeKey = this.tryGradeKeyFor(item);
    return gradeKey == null
      ? null
      : { cardId: item.cardId, productType: item.productType, gradeKey, finish: item.finish };
  }

  /**
   * v1.80.1 (SK-5, **MONEY**) — **CUÁNTO cuenta** la fila que eligió `valuationKeyFor`.
   *
   * - sellado ⇒ `gateSealedMarketCents(ref, sourceOn)`: el MISMO gate que `/vault/sealed` (H-1). El
   *   override manual sobrevive al dial; la fuente `tcgcsv` solo con el dial encendido; `<= 0` ⇒ `null`.
   *   Va aquí dentro para que «Mis piezas» y «Sellado» no digan dos cosas de la misma caja.
   * - raw / graduada ⇒ la condición de siempre (`priced ∧ != null`). ⛔ No se unifica con el gate del
   *   sellado: eso sería otro cambio de dinero (§4.50.1-bis punto 3).
   *
   * `sourceOn` sale de `loadSealedSpreads()` UNA vez por petición (el llamador lo iza).
   */
  valuationCentsOf(
    item: { productType: ProductType },
    ref: PriceInfo | undefined,
    sourceOn: boolean,
  ): number | null {
    if (item.productType === 'sealed') return this.gateSealedMarketCents(ref, sourceOn);
    return ref?.status === 'priced' && ref.referenceMxnCents != null ? ref.referenceMxnCents : null;
  }
}
