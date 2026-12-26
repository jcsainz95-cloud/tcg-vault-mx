import { Injectable, Optional, Logger } from '@nestjs/common';
import { Card, CardSet, Finish, GradingCompany, InventoryItem, Prisma, ProductType, RawCondition, SealedCondition, SealedSubtype, VariantPriceOverride } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
// MERGE v1.50.2: `GradedEstimateRef` (gancho de grading) entra JUNTO a lo de main. Lo que se BORRA es
// `computeSalePriceForRarity`/`SalesRule`/`PriceRuleSet` y `common/pricing-tiers`: P-48 (§4.36) los
// eliminó al sustituir las reglas por rareza/acabado por la CURVA. Conservarlos «por si acaso» no
// compilaba: ya no existen.
import {
  PricingService,
  PriceInfo,
  GradedEstimateRef,
  toPublicPriceInfo,
} from '../pricing/pricing.service';
// ⭐ D56 (§4.44.b): los DOS diales que derivan `P`. `SettingsModule` es `@Global`.
import { SettingsService } from '../settings/settings.service';
import { hypotheticalRawSaleItem, SaleDecisionService } from '../pricing/sale-decision.service';
import { liveSalesFor, ListingPriceService, PieceSale } from '../pricing/listing-price.service';
import { errorTag } from '../pricing/error-tag';
// v2.0 (P-48, §4.36): la CURVA sustituye a las reglas por rareza/acabado. `sealedPriceBasisOf` deriva
// el `priceBasis` del SELLADO (cuya matemática NO cambia) para que el front tenga UNA sola regla de
// visibilidad del «Valor de mercado» en las dos fichas.
import {
  PRICE_CONVENTION_OF_NEW_ROWS,
  PriceBasis,
  SEALED_SALE_PRICE_INCLUDE,
  ivaIsIncluded,
  marketDisplayCentsOf,
} from '../../common/money';
import type { IvaDials, SealedProductSaleRef } from '../../common/money';
import { BusinessException } from '../../common/business.exception';
import { buildCardSearchWhere, searchCardsPage } from '../../common/card-search';
import { CARD_ORDER_BY_GLOBAL, CARD_ORDER_BY_IN_SET, computeDisplayFinishes, FINISH_ORDER, orderFinishes } from '../../common/card-order';
import {
  DEFAULT_VERSION,
  FinishLabel,
  finishLabelOf,
  isDefaultVersion,
  optionKeyOf,
  PieceVersion,
  pieceVersionOf,
  VersionDTO,
  versionDtoOf,
  versionKeyOf,
  LANGUAGE_ORDER,
} from '../../common/card-version';
// P-30 H2 (TECH_DEBT): helper ÚNICO de la clave de variante K=(cardId,productType,gradeKey,finish),
// antes interpolada a mano en 3 sitios de este archivo (riesgo de drift silencioso). Mismo string.
import { variantKey } from '../../common/variant-key';
// v2.1.9 (D4): lista de CLASE R — «raw = solo NM» (PROJECT §H). Ver `common/business-rules.ts`.
import { ACCEPTED_RAW_CONDITIONS } from '../../common/business-rules';
// P-89 (deuda H3): el validador de filtro de enum vive UNA vez en `common/`. Antes había aquí una
// copia privada (`validateEnum`) y otra VERBATIM en `sealed-catalog.service.ts`.
import { parseEnumFilter } from '../../common/enum-filter';
import { CARD_LANGUAGE_VALUES, FINISH_VALUES, PRODUCT_TYPE_VALUES, SEALED_SUBTYPE_VALUES } from '../../common/enum-values';
// v1.96⟨mkt-tienda⟩ (§MKT.A / §13.2.3): `pricedAsOf` (fecha CDMX honesta bajo ISR) y `ogImageUrl` (absoluta).
import { toMexicoCityDateKey } from '../../common/business-days';
import { absoluteOgImageUrl } from '../../common/og-image';
import type { MerchantFeedRaw } from './merchant-feed';
// v1.33 (P-27, §4.31d): master set combinado en el STOREFRONT. `GET /catalog/sets`+`/facets` PLIEGAN
// el subset en su principal; `GET /catalog/cards?setId=<principal>` EXPANDE a las partes. SOLO
// presentación/lectura (money-safe): el mapa nunca publica cartas sin precio ni re-llavea nada.
import { MASTER_SET_GROUPS, partExternalIds } from '../../config/master-set-groups';
// v1.50.3: la lista de revisión nombra la clave corrupta en su `409` (§4.38n.3).
import { SettingKey } from '../settings/settings.constants';
// v1.50-graded-estimate (§4.38): «gancho de grading». La DECISIÓN (qué se emite y qué se destaca) vive
// en las PURAS de `common/graded-estimate.ts`; aquí solo se compone el DTO. Partición §4.38-0:
// `gradedEstimates` (ficha, SIN gate) ≠ `gradingHighlight` (teja/vitrina, CON gate de curaduría).
import {
  businessDateCdmx,
  evaluateGradingHighlight,
  GRADED_ESTIMATE_COMPANY,
  GRADED_ESTIMATE_GRADE_KEYS,
  GradedEstimateConfig,
  GradingCostTier,
  GradingHighlightResult,
  HighlightReason,
  selectGradedEstimates,
  quarantinedGrades,
} from '../../common/graded-estimate';

// Dominios aceptados por los filtros de enum del endpoint PÚBLICO (§0-Q punto 3).
//
// P-89: eran `Set<string>`. El tipo importa y no es cosmético: `Set<string>` obligaba a `as never`
// en los cuatro call-sites —«cállate, compilador»—, que es la instrucción que dejó vivir meses los
// seis `500` de `P-84`. Declarados como `readonly <EnumDePrisma>[]`, el genérico `T` de
// `parseEnumFilter` resuelve al enum y el `where` de Prisma vuelve a estar tipado.
//
// CLASE E (§0-Q punto 3 / ARCHITECTURE §4.37) — se DERIVAN del schema vía `common/enum-values.ts`:
// si mañana el schema gana un valor, el filtro público debe aceptarlo solo (habrá filas en él).
// v1.113⟨portada⟩ (§DYN.2–§DYN.3): proyector M2 sin el dial retirado y llaves de Destacadas.
import { toAdminGradedEstimateConfigDTO } from './graded-estimate-config-dto';
import { FeaturedCandidate, FeaturedKey, featuredKeyOf } from './featured-selection';
const PRODUCT_TYPES: readonly ProductType[] = PRODUCT_TYPE_VALUES;
const SEALED_SUBTYPES: readonly SealedSubtype[] = SEALED_SUBTYPE_VALUES;
const FINISHES: readonly Finish[] = FINISH_VALUES;
// CLASE R, con cláusula citable (§0-Q punto 3: sin cláusula NO hay clase R) — v2.1.9 (D4, §4.37):
// el filtro público de condición NO es un espejo del schema. PROJECT §H: «el filtro de condición
// para raw refleja únicamente NM». Derivarlo de `RawCondition` haría que un valor nuevo del enum se
// volviera filtrable en Compra el mismo día, sin decisión de nadie.
// ⚠️ Medido 2026-09-13 (P-89): HOY el schema tiene UN solo valor, así que esta lista y el dominio
// del enum **coinciden**. Es exactamente la trampa que `common/enum-values.ts` documenta: coinciden
// **por accidente, no por construcción**. ⛔ No se deriva del enum — el día que el schema gane un
// valor, la coincidencia es lo que se rompe, y derivarla lo publicaría sin que nadie lo decidiera.
// (El candado que lo vigila es `test/enum-values-parity.spec.ts`, y vigila el TEXTO del fichero.)
const RAW_CONDITIONS: readonly RawCondition[] = ACCEPTED_RAW_CONDITIONS;

/**
 * `EQ-D1` — dominio del ORDEN de `GET /catalog/cards` (§0-Q punto 6, clase **L**: no hay enum de
 * orden en `schema.prisma`; el dominio lo declara la línea del endpoint del contrato, §2).
 * Antes: un `?sort=` fuera de dominio caía al `else` y devolvía `newest` **sin decirlo** (clamp
 * silencioso, prohibido por §0-Q punto 6). Ahora ⇒ `400` con `field`+`allowed`. `grading_showcase`
 * es un token del dominio, con su requisito propio (`gradingHighlight=true`) que `validateGradingQuery`
 * sigue exigiendo por separado (`400 GRADING_SORT_REQUIRES_FILTER`).
 */
export const CATALOG_CARDS_SORT_VALUES = ['newest', 'price_asc', 'price_desc', 'grading_showcase'] as const;
export type CatalogCardsSort = (typeof CATALOG_CARDS_SORT_VALUES)[number];
const CATALOG_CARDS_SORT_DEFAULT: CatalogCardsSort = 'newest';

/**
 * `CardDTO` del contrato (§DTOs), **declarado como INTERFAZ que espeja el CONTRATO** (v2.1.9, T-2).
 *
 * ### Por qué no `ReturnType<typeof toCardDTO>`
 * Ése era el tipo que usaban `GroupedListingDTO.card` y `SealedGroupDTO.card`: **el tipo espejaba la
 * IMPLEMENTACIÓN, no el contrato**. Si el builder perdiera `displayFinishes`, el tipo lo seguiría sin
 * chistar y ningún test lo vería (las aserciones de forma solo cubrían el primer nivel). Es B-1 un
 * nivel más abajo: un campo requerido que desaparece y el compilador «tiene razón».
 *
 * Con la interfaz declarada, quitar un campo del builder **no compila** — que es el candado más
 * barato que existe para un contrato.
 */
export interface CardDTO {
  id: string;
  externalId: string;
  name: string;
  number: string;
  /** v1.22 (M-26, §4.22b): claves persistidas del ORDEN NATURAL. */
  numberSort: number | null;
  numberPrefix: string | null;
  rarity: string | null;
  supertype: string | null;
  subtypes: string[];
  setId: string;
  setName: string | null;
  /**
   * v1.80 (P-71, ARCHITECTURE §4.57) — código corto IMPRESO del set de esta carta («TWM»), de
   * `CardSet.ptcgoCode` normalizado por `publicPtcgoCode`. Clave SIEMPRE presente; `null` = sin código
   * (normal y permanente) o set no cargado por el emisor (misma relación que `setName`).
   */
  setPtcgoCode: string | null;
  /** §BOVEDA-DETALLE (aditivo): `CardSet.printedTotal` (total impreso del set; null si vacío o set no cargado). */
  setPrintedTotal?: number | null;
  imageSmallUrl: string | null;
  imageLargeUrl: string | null;
  availableFinishes: Finish[];
  /** v1.22-2 / N-15: subconjunto DISPLAY-only (⊆ availableFinishes, nunca vacío). */
  displayFinishes: Finish[];
}

/**
 * §LECTURA-2 lote C — `readOnly`: el precio de las piezas sin fila se calcula en vivo y ⛔ no se encola (`salesFor`). Opcional y
 * apagado por omisión: la tienda y el panel siguen encolando `missing_row`.
 */
export interface SellableReadOpts {
  readOnly?: boolean;
}

/**
 * ⭐ **Una pieza vendible: su DTO público (`P`) + su `L`.**
 *
 * `L` viaja **en el sobre y no en el DTO** (`ARCHITECTURE §4.44.i`: el cliente recibe la cifra ya
 * hecha, nunca los ingredientes). Lo consumen el gate de curaduría de graduadas y el orden del
 * representante, que razonan en **escala de mercado** (sin IVA).
 */
interface SellableRow {
  item: ItemWithCard;
  dto: ListingDTO;
  /** `L` — precio de LISTA, sin IVA. `fetchSellable` solo emite filas con `L != null`. */
  listPriceCents: number;
  /** v1.116⟨ids⟩ (§IDS.5): la versión de la pieza (idioma + producto de liga). */
  version: PieceVersion;
}

/**
 * 💰 v1.113⟨portada⟩ (§DYN.5.6) — lo que `toListingRow` necesita para PROYECTAR una pieza: su precio YA resuelto (fila del día o
 * cuerpo único en vivo), su referencia de mercado informativa y los diales de la petición (solo el rótulo de la tasa).
 */
export interface ListingCtx {
  /**
   * El precio de la pieza Y su «valor de mercado» exhibible, de la MISMA foto (v1.113.3, §DYN.5.5): la fila del día o, sin
   * fila, el lote en vivo. `sale.reference` ya trae el gate del sellado (fuente y dial, §4.23a).
   */
  sale: PieceSale;
  // v1.22-2 / N-15 (§4.22a-6): acabados priceados de ESTA carta (del lote) para displayFinishes.
  pricedFinishes?: Iterable<Finish>;
  /** ⭐ Los diales de la petición, izados UNA vez (⛔ jamás por pieza). */
  ivaDials: IvaDials;
  /** v1.116⟨ids⟩ (§IDS.5): la versión de la pieza; ausente ⇒ (inglés, sin liga) (el sellado siempre lo es). */
  version?: PieceVersion;
}

/**
 * `ListingDTO` del contrato (§DTOs), **declarado** (v2.1.9, T-2). El retorno de `toListingDTO` era
 * **inferido**: la misma clase que B-1 cerró en `GroupedListingDTO` seguía abierta en el DTO
 * por-pieza, que es el que alimenta `units[]`, `GET /catalog/listings/:id` y la ficha de sellado.
 */
/**
 * DECKS-META §3.4 (Fase 1) — proyección NEUTRA de una pieza vendible para `decks-meta`: sólo la
 * identidad de la pieza y su precio exhibido (`P`, con IVA) bajo un nombre neutral. ⛔ NO lleva el
 * token `displayPriceCents`, así la derivación de `P` no se extiende fuera de este módulo (el censo
 * `iva-derivacion-cableada` sigue acotado a `catalog.service.ts`). `priceMxnCents` puede ser `null`
 * (pieza sin precio resoluble no llega aquí, pero el tipo es honesto).
 */
export interface DeckMetaUnitDTO {
  inventoryItemId: string;
  priceMxnCents: number | null;
  /** v1.116⟨ids⟩ (§IDS.6): la versión de la unidad (el surtido va sin liga primero). Ausente ⇒ (inglés, sin liga). */
  version?: VersionDTO;
  /** v1.116⟨ids⟩: desempate del surtido (`folio`, §IDS.6). */
  folio?: string;
}

export interface ListingDTO {
  inventoryItemId: string;
  card: CardDTO;
  productType: ProductType;
  rawCondition?: RawCondition;
  sealedSubtype?: SealedSubtype;
  /** v1.23-sealed-sales: condición del sellado; `undefined` en raw/graded. */
  sealedCondition?: SealedCondition;
  finish: Finish;
  gradingCompany?: GradingCompany;
  gradeValue?: string;
  certNumber?: string;
  referenceValue: PriceInfo;
  /**
   * ⭐⭐ **`P` — EL PRECIO EXHIBIDO, CON EL IVA DENTRO** (`API_CONTRACT §M10-IVA.3`, `ARCHITECTURE
   * §4.44.i`). **La cifra que se pinta y la que se suma.**
   *
   * ⛔ **SUSTITUYE a `salePriceCents`; no lo acompaña.** Dejar el mismo nombre cambiando su
   * significado es **el defecto de D54 un nivel más abajo**: un front que no migrara **seguiría
   * pintando la mentira sin que nada fallara**. Con el rename, un front que no migró **no compila**.
   * *El compilador sostiene la diferencia; el test es la red.*
   *
   * ⛔ **El frontend NUNCA multiplica**: recibe el número ya hecho, jamás los ingredientes.
   */
  displayPriceCents?: number;
  /** `true` bajo `IVA_INCLUSIVE`. La señal que gobierna el rótulo, ⛔ no una inferencia del front. */
  ivaIncluded: boolean;
  /** La **TASA**, para el rótulo «IVA 16 % incluido». ⛔ **NO es el dial de traslación** (crit. 209). */
  ivaRatePct: number;
  /** v2.0 (P-48, §N.7): QUÉ determinó el precio. REQUERIDO — su ausencia es lo que invirtió B-1. */
  priceBasis: PriceBasis;
  sellable: boolean;
  /** v1.116⟨ids⟩ (§IDS.5): la versión de la pieza y su acabado como lo nombra el cliente (clave; texto por i18n). */
  version: VersionDTO;
  finishLabel: FinishLabel;
}

/**
 * v1.80 (P-71, ARCHITECTURE §4.57.3) — la ÚNICA normalización del código corto del set para EXHIBIRLO.
 * La usan TODOS los emisores de v1.80 (`CardDTO.setPtcgoCode`, `MasterSetRefDTO`, `SetPartDTO`,
 * `MasterSetSummaryDTO`, `BuylistSetDTO`, `PublicBountyDTO`).
 *
 *  - `trim()`; vacío o solo espacios ⇒ `null` (nunca `""`).
 *  - ⛔ NO pasa a mayúsculas: sale tal como lo guardó el sync (un valor raro se ve, no se esconde).
 *  - ⛔ NO deduce nada del nombre ni del `externalId` (`sv6` no es un código impreso): sin dato ⇒ `null`.
 *  - ⛔ NO es la clave de emparejado de decks-meta (`deck-matcher.service.ts`, `trim().toUpperCase()`):
 *    aquélla COMPARA, ésta EXHIBE. Dos funciones, dos propósitos.
 *
 * Vive en `catalog/` junto a `toCardDTO` (⛔ no en `common/`: no se abre zona compartida).
 */
export function publicPtcgoCode(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * @param pricedFinishes v1.22-2 / N-15 (§4.22a-6): acabados de ESTA carta con `hasPricedRef`
 *   (PriceReference raw `raw:NM`, `priceMxnCents > 0`), de `PricingService.getPricedRawFinishesBatch`.
 *   El llamador lo pasa para computar `displayFinishes` (supresión del acabado ESPURIO en premium de
 *   una sola impresión). Omitido/`undefined` ⇒ conjunto vacío ⇒ SIN supresión money-safe:
 *   `displayFinishes = availableFinishes` (una premium sin priced cae a la salvaguarda; una no-premium
 *   nunca se suprime). Los call-sites de catalog/quoter/master-set/vault SIEMPRE lo pasan (batch, sin N+1).
 */
export function toCardDTO(
  card: Card & { set?: CardSet | null },
  pricedFinishes?: Iterable<Finish>,
): CardDTO {
  // v1.6-finish: acabados en que existe la carta (lista blanca de validación). [normal] por default.
  const availableFinishes = (card.availableFinishes ?? ['normal']) as Finish[];
  return {
    id: card.id,
    externalId: card.externalId,
    name: card.name,
    number: card.number,
    // v1.22 (M-26, §4.22b): claves persistidas del ORDEN NATURAL. El front las usa SOLO para
    // re-ordenar localmente tras filtrar, con (numberPrefix asc, numberSort asc, number asc) —
    // que reproduce EXACTAMENTE el orden del servidor. Nunca con el índice del arreglo.
    numberSort: card.numberSort,
    numberPrefix: card.numberPrefix,
    rarity: card.rarity,
    supertype: card.supertype,
    subtypes: (card.subtypes as string[] | null) ?? [],
    setId: card.setId,
    setName: card.set?.name ?? null,
    // v1.80 (P-71): misma relación que `setName` ⇒ si el emisor no cargó el set, ambos `null`.
    setPtcgoCode: publicPtcgoCode(card.set?.ptcgoCode),
    setPrintedTotal: typeof card.set?.printedTotal === 'number' && card.set.printedTotal > 0 ? card.set.printedTotal : null,
    imageSmallUrl: card.imageSmallUrl,
    imageLargeUrl: card.imageLargeUrl,
    availableFinishes,
    // v1.22-2 / N-15 (§4.22a-6): subconjunto DISPLAY-only (⊆ availableFinishes, orden FINISH_ORDER,
    // nunca vacío). SOLO gobierna el render; la whitelist SEC-A1 sigue siendo availableFinishes.
    displayFinishes: computeDisplayFinishes(card.rarity, availableFinishes, pricedFinishes ?? []),
  };
}

/**
 * v1.44-graded-estimate (§DTOs base / §4.38e) — `GradedEstimateDTO` público. Tres reglas NORMATIVAS que
 * este constructor hace CIERTAS POR CONSTRUCCIÓN (no por convención):
 *  - `estimate.status` es SIEMPRE `"priced"` — un `pending` en un argumento de venta está PROHIBIDO
 *    (§N.4). Si no hay dato, el elemento NO se emite (el caller filtra antes de llegar aquí).
 *  - `referenceMxnCents` y `capturedDate` SIEMPRE presentes.
 *  - **`source` se OMITE SIEMPRE** (y `isManualOverride` jamás viaja): es el ÚNICO campo que delataría
 *    si el número lo tecleó el admin (fase 1) o lo trajo el ingest (fase 2). El objeto se construye con
 *    exactamente tres campos, así que no hay forma de que se cuele. Ver §4.38g.
 *
 * Nada del cálculo viaja: ni multiplicador, ni ganancia, ni costo de gradeo, ni umbral (SEC-A1
 * reforzado — el cliente no puede reconstruir el gate porque los números no salen del servidor).
 */
export interface GradedEstimateDTO {
  gradingCompany: typeof GRADED_ESTIMATE_COMPANY;
  gradeValue: string;
  gradeKey: string;
  /** PSA-ACABADO: el acabado de la cifra. Un acabado sin estimado no trae entrada (nunca la de otro acabado). */
  finish: Finish;
  /** `PriceInfo` con `status` SIEMPRE `"priced"`, `referenceMxnCents`/`capturedDate` siempre, y `source` NUNCA. */
  estimate: { status: 'priced'; referenceMxnCents: number; capturedDate: string };
}

/**
 * Cota ×raw del estimado gradeado (PSA_ACABADO): el raw NM, INGLES, del MISMO acabado, sin sello ni liga. UN solo helper para la
 * ficha y la lista de revision: nunca el grupo mas barato si es espanol, de liga, de otro estado o de otro acabado. Varios grupos
 * candidatos => el mas barato (la ficha ordena cheapest-first y toma el primero). Sin ese grupo => `listPriceCents: null`.
 */
export function rawNmDefaultGroupFor<G extends { listPriceCents: number; dto: { productType: string; finish: Finish; rawCondition?: string | null; version: Parameters<typeof isDefaultVersion>[0] } }>(
  groups: readonly G[],
  finish: Finish,
): { listPriceCents: number | null } {
  let best: G | null = null;
  for (const g of groups) {
    if (g.dto.productType !== 'raw' || g.dto.finish !== finish || g.dto.rawCondition !== 'NM' || !isDefaultVersion(g.dto.version)) continue;
    if (best == null || g.listPriceCents < best.listPriceCents) best = g;
  }
  return best ?? { listPriceCents: null };
}

function toGradedEstimateDTO(e: GradedEstimateRef): GradedEstimateDTO {
  return {
    gradingCompany: GRADED_ESTIMATE_COMPANY,
    gradeValue: e.gradeValue,
    gradeKey: e.gradeKey,
    finish: e.finish,
    estimate: {
      status: 'priced' as const,
      referenceMxnCents: e.mxnCents,
      capturedDate: e.capturedDate,
    },
  };
}

/**
 * v1.44 — contexto del gancho izado UNA vez por request (§4.38c): config + los estimados de las cartas
 * del conjunto ya materializado (+1 query constante) + la fecha de negocio. `null` ⇒ el dial está
 * apagado o no hay carta raw que evaluar ⇒ **no se emite ninguno de los dos campos y no se hace ninguna
 * query extra**.
 */
interface GradingContext {
  cfg: GradedEstimateConfig;
  byCard: Map<string, GradedEstimateRef[]>;
  /**
   * v1.50.2 (§4.38l, INV-D) — grados con SLAB PUBLICADO por carta. Se iza en el MISMO punto que los
   * estimados (una query batcheada, nunca por grupo) porque las dos superficies lo necesitan: sin él,
   * un «estimado» sobre una carta con slab publicado se mostraría como estimado cuando en realidad es
   * el precio de mercado REAL de esa pieza.
   */
  slabsByCard: Map<string, string[]>;
  today: string;
}

/** Deriva el año del set desde `releaseDate` (`yyyy/MM/dd` de pokemontcg.io). v1.1. */
export function yearFromReleaseDate(releaseDate?: string | null): number | null {
  if (!releaseDate) return null;
  const m = /^(\d{4})/.exec(releaseDate);
  return m ? parseInt(m[1], 10) : null;
}

// 💰 v1.83 (§M11-SP.1, SP-3): con el precio del dueño del producto (`SEALED_SALE_PRICE_INCLUDE`) — obligatorio.
type ItemWithCard = InventoryItem & {
  card: Card & { set?: CardSet | null };
  sealedProduct: SealedProductSaleRef | null;
};

/**
 * `GroupedListingDTO` del contrato (§DTOs), **declarado como tipo a propósito** (v2.1.7).
 *
 * ### Por qué existe este tipo
 * El DTO se construía como un objeto literal SIN tipo, así que **omitir un campo requerido no era un
 * error de compilación**. Se emitió sin `priceBasis` durante todo P-48 y ninguna de las tres capas de
 * verificación lo vio: los fixtures del front lo **horneaban**, el test de forma miraba el
 * `ListingDTO` (por-pieza) y no el de GRUPO, y ningún test `@real` abría una ficha.
 *
 * El daño fue invertir la regla de visibilidad de §N.7: el front decide con
 * `priceBasis === 'market'`, y con `undefined` esa comparación es **siempre falsa** ⇒ «Valor de
 * mercado» no se mostraba NUNCA, ni cuando el mercado sí había fijado el precio. Declarar el tipo
 * convierte esa clase entera de fallo en un error de `tsc`.
 */
/**
 * v2.1.9 (D2, contrato §DTOs `GroupedListingSummaryDTO`) — **el DTO de la REJILLA de singles:
 * `GroupedListingDTO` MENOS las dos señales de precio.**
 *
 * ### Por qué la rejilla no recibe `priceBasis` ni `referenceValue`
 * §N.7 dice literal «SOLO fichas»: tejas y listados no muestran valor de mercado hoy y no van a
 * mostrarlo, así que en esta superficie **nadie consume** ninguno de los dos. Y por la convención de
 * DTOs cerrados —«lo que no debe salir, PROHIBIDO»: publicar de más no rompe a nadie, **filtra**— un
 * campo no consumido aquí no se emite.
 *
 * Lo que cierra: la rejilla es la superficie de **cosecha masiva** (N filas por request, paginada).
 * Emitir `priceBasis` ahí publica un **mapa completo** de qué cartas llevan override manual — o sea
 * dónde falló el feed y dónde el precio puede estar desalineado. Es exactamente la clase que v2.1.6
 * cerró retirando `isManualOverride`/`source`. En la FICHA `priceBasis` sí es público, y a propósito
 * (la UI lo OBEDECE, decisión LOCKED de §N.7): lo que cambia entre las dos superficies no es el
 * secreto, es la **economía** de enumerarlo.
 *
 * ### Por qué TIPO PROPIO y no `priceBasis?`
 * Un campo opcional cuya ausencia apaga una regla es **literalmente B-1**: `undefined === 'market'`
 * es false SIEMPRE, así que «Valor de mercado» no se mostraba NUNCA. Con dos tipos, omitirlo en la
 * ficha **no compila** y emitirlo en la rejilla tampoco. El compilador sostiene la diferencia; el
 * test es la red.
 */
export interface GroupedListingSummaryDTO {
  representativeInventoryItemId: string;
  card: CardDTO;
  productType: 'raw' | 'graded';
  finish: Finish;
  rawCondition?: RawCondition;
  gradeKey: string;
  gradingCompany?: GradingCompany;
  gradeValue?: string;
  stockCount: number;
  /** `P` del representante (la pieza vendible más barata) — **semántica «desde»**, con IVA dentro. */
  displayPriceCents: number;
  /** `true` bajo `IVA_INCLUSIVE` (§M10-IVA.3). */
  ivaIncluded: boolean;
  /** La **TASA** (§M10-IVA.3). ⛔ **NO es el dial.** */
  ivaRatePct: number;
  currency: 'MXN';
  /**
   * v1.50.2 (contrato §DTOs base, ARCHITECTURE §4.38e) — **MOVIDO desde `GroupedListingDTO`**.
   *
   * ### Por qué vive aquí y no en la ficha
   * Tras D2, `GroupedListingDTO` es el DTO de la FICHA y `GroupedListingSummaryDTO` el de la REJILLA.
   * El destacado es **superficie de PROMOCIÓN** (rejilla de Compra + vitrina del home), que es
   * exactamente esta. La ficha ya expone `gradedEstimates` en su raíz — más rico (PSA 10 **y** 9) y
   * sin gatear —, así que un segundo campo gateado allá duplicaba superficie sin añadir información.
   *
   * ### Por qué añadirlo a la lista blanca de D2 NO reabre lo que D2 cerró
   * D2 excluye `priceBasis`/`referenceValue` porque publican **señal operativa** (el mapa de qué cartas
   * van por override). `GradedEstimateDTO` **no puede** expresar esa señal: no tiene `priceBasis`, ni
   * `source`, ni `isManualOverride` — están ausentes **por tipo**, no por olvido de serializar. Y el
   * argumento de «economía de enumeración» no aplica: para este campo **existe un enumerador público
   * deliberado** (`?gradingHighlight=true&sort=grading_showcase`), así que publicarlo por fila no crea
   * ninguna capacidad nueva. La regla generalizada de admisión está en §4.38(e); `priceBasis` sigue
   * fuera porque falla dos de sus tres condiciones.
   *
   * **PRESENCIA ⇔ ELEGIBILIDAD.** No existe `eligible:false` ni `[]`: ausente ⇒ la teja se ve
   * exactamente como hoy (criterio 100).
   */
  gradingHighlight?: GradedEstimateDTO[];
  /** v1.116⟨ids⟩ (§IDS.5): una teja por versión y acabado. */
  version: VersionDTO;
  finishLabel: FinishLabel;
  /** v1.116⟨ids⟩: el `optionKey` de su entrada en la ficha (el enlace lleva `?version=<versionOptionKey>`). */
  versionOptionKey: string;
}

export interface GroupedListingDTO {
  representativeInventoryItemId: string;
  card: CardDTO;
  productType: 'raw' | 'graded';
  finish: Finish;
  rawCondition?: RawCondition;
  gradeKey: string;
  gradingCompany?: GradingCompany;
  gradeValue?: string;
  stockCount: number;
  /** `P` del representante (la pieza vendible más barata) — **semántica «desde»**, con IVA dentro. */
  displayPriceCents: number;
  /** `true` bajo `IVA_INCLUSIVE` (§M10-IVA.3). */
  ivaIncluded: boolean;
  /** La **TASA** (§M10-IVA.3). ⛔ **NO es el dial.** */
  ivaRatePct: number;
  /**
   * v2.0 (P-48) — el basis del REPRESENTANTE (la pieza más barata). Las piezas de un grupo comparten
   * clave K ⇒ comparten curva y override de variante ⇒ comparten basis, SALVO que alguna traiga
   * `listPriceCents` manual: ahí el representante es esa y el basis del grupo es `override`. El basis
   * EXACTO por pieza vive en `units[]` (`ListingDTO.priceBasis`).
   */
  priceBasis: PriceBasis;
  referenceValue: PriceInfo;
  /**
   * v1.90⟨miv⟩ (§MIV.2, ADITIVO) — el MERCADO **con IVA** (`marketDisplayCentsOf(referenceValue.referenceMxnCents,
   * ivaRatePct)`), lo único que la ficha pinta como «Valor de mercado · incluye IVA». Presente ⇔
   * `referenceValue.referenceMxnCents` presente (⇔ `priceBasis === 'market'`, el `iff` de D2): se deriva del valor
   * YA proyectado. ⛔ No entra en `GroupedListingSummaryDTO` (rejilla) ni en `ListingDTO`.
   */
  referenceDisplayCents?: number;
  currency: 'MXN';
  /** v1.116⟨ids⟩ (§IDS.5). */
  version: VersionDTO;
  finishLabel: FinishLabel;
}

/** v1.116⟨ids⟩ (API_CONTRACT §IDS.5, D-IDS-O) — una burbuja de la ficha: (producto de liga × acabado) o versión sin liga. */
export interface VersionOptionDTO {
  optionKey: string;
  version: VersionDTO;
  finish: Finish | null;
  finishLabel: FinishLabel | null;
  fromPriceCents: number;
  stockCount: number;
  representativeInventoryItemId: string;
}

/**
 * `GroupedListingDetailResponse` del contrato (§2 `GET /catalog/cards/:cardId`) — **el SOBRE de la
 * ficha, DECLARADO** (v1.50.2, techlead).
 *
 * ### Por qué el sobre necesita tipo y no basta con que lo tengan sus piezas
 * `getCard` devolvía un **literal sin anotar**, así que el tipo de la respuesta salía de lo que la
 * expresión resultara ser. Eso deja abierta exactamente la clase de regresión que `main` ya pagó cara
 * en B-1: cambiar `.map((g) => g.dto)` por `.map((g) => g.summary)` —dos propiedades del MISMO objeto,
 * un carácter de diferencia— **compilaba** y la ficha empezaba a servir el DTO de la REJILLA, que por
 * D2 no lleva `priceBasis` ni `referenceValue`. Es decir: reintroducir la inversión de §N.7 en el 100%
 * de las fichas sin un solo error de compilación. Con el sobre anotado, ese cambio **no compila**.
 *
 * `gradedEstimates` es OPCIONAL porque se OMITE cuando no hay ningún grado que exponer: jamás viaja
 * `[]` (un arreglo vacío es un contenedor renderizable, y su presencia filtraría la decisión del gate).
 */
export interface GroupedListingDetailResponse {
  card: CardDTO;
  /** Publicaciones AGRUPADAS de la FICHA ⇒ `GroupedListingDTO`, **nunca** `GroupedListingSummaryDTO`. */
  listings: GroupedListingDTO[];
  /** Piezas por-pieza (add-to-cart por `inventoryItemId`, `certNumber` de cada slab). */
  units: ListingDTO[];
  /** v1.116⟨ids⟩ (§IDS.5): las versiones con existencia, en el orden de la cuadrícula (agotadas omitidas). */
  versions: VersionOptionDTO[];
  gradedEstimates?: GradedEstimateDTO[];
  /**
   * ⭐ v1.96⟨mkt-tienda⟩ (§MKT.A / §13.2.3, A3/A4) — fecha `YYYY-MM-DD` (zona `America/Mexico_City`) en que
   * el SERVIDOR resolvió el precio de ESTA respuesta. Bajo SSR/ISR el HTML cacheado muestra «precio al
   * <pricedAsOf>» honesto. ⛔ NO es `now()` del cliente. Money-safe: informativo, no entra en ninguna cuenta.
   */
  pricedAsOf: string;
  /**
   * ⭐ v1.96⟨mkt-tienda⟩ (§MKT.A / §13.2.3) — URL **ABSOLUTA** de la imagen apta para `og:image` (prefiere la
   * grande sobre la pequeña). `null` ⇒ el frontend OMITE `og:image` (⛔ nunca inventa arte). ⚠️ NO se garantiza
   * el tamaño ≥1200×630 (backend no descarga la imagen; ver `docs/BACKEND_NOTES.md` Q1).
   */
  ogImageUrl: string | null;
  /**
   * QA-PRM-UX: `true` ⇔ la carta tiene piezas publicadas y NINGUNA es vendible porque su decisión de venta es
   * `pending` (`PRICE_PENDING`, la de sale-decision/`salesFor`). `false` en cualquier otro caso; «agotada» =
   * `pricePending:false` sin stock. Informativo: no entra en ninguna cuenta.
   */
  pricePending: boolean;
}

/**
 * ⭐ v1.96⟨mkt-tienda⟩ (§MKT.B / §13.3) — `SitemapResponse`: feed PÚBLICO y LIVIANO (⛔ no paginado) con todo
 * lo indexable, para que el frontend genere `sitemap.xml`. Una entrada por FICHA a la venta: carta publicada
 * (`type:'card'`, `id`=cardId) y grupo de sellado publicado (`type:'sealed'`, `id`=representativeItemId). Las
 * rutas ESTÁTICAS (home, guías, etc.) las añade el frontend; aquí solo las dinámicas.
 */
export interface SitemapItem {
  type: 'card' | 'sealed';
  id: string;
  /** ISO. `updatedAt` de la pieza/grupo (el mejor `lastmod` disponible; ver `sitemapCardEntries`). */
  lastmod: string;
}
export interface SitemapResponse {
  items: SitemapItem[];
  generatedAt: string;
}

/**
 * v1.50.3 (§4.38n / API_CONTRACT §M2) — `GradedEstimateReviewItemDTO`: **el DTO del `preview` por grupo
 * + la identidad de la carta**, para que la lista se lea sin un `fetch` por fila.
 *
 * No es un DTO paralelo: son exactamente los mismos campos de diagnóstico que ya emite el `preview`
 * (`psa10MxnCents`, `psa9MxnCents`, `capturedDate`, `maxAllowedPsa10MxnCents`, `publishedSlabGrades`,
 * `reason`), producidos por **la misma función pura**. Un segundo evaluador de «qué es incoherente»
 * sería una segunda verdad, que es la clase de duplicación que §4.38 rechaza en todas partes.
 */
export interface GradedEstimateReviewItemDTO {
  cardId: string;
  cardName: string;
  setName: string;
  number: string;
  representativeInventoryItemId: string;
  finish: Finish;
  salePriceCents: number;
  psa10MxnCents: number | null;
  psa9MxnCents: number | null;
  capturedDate: string | null;
  stale: boolean;
  /**
   * v1.50.3-c (§4.38n.2-bis) — origen de la fila que reporta `capturedDate`. Distingue los DOS sabores
   * de `STALE`, que exigen remedios OPUESTOS: **manual** rancia ⇒ recapturar o borrar; **automática**
   * rancia ⇒ mirar el ingest, no la carta. **Admin-only** (§4.38g es sobre lo público).
   */
  isManual: boolean;
  /**
   * v1.50.3-f (M-43, §4.38l.4.4B / (l.4.5), contrato v1.50.3-f) — **NATURALEZA** de esa misma fila,
   * ORTOGONAL a `isManual` (procedencia). `"graded_estimate"` ⇒ es una cifra del gancho: se puede
   * recapturar o **borrar**. `"market"` ⇒ es **DINERO** (la referencia de mercado de M1 «Gradeadas»):
   * el gancho la MUESTRA cuando la carta no tiene slab de ese grado, pero **no se toca desde aquí** —
   * el `DELETE` del gancho no la borra. **Admin-only** (§4.38g es una garantía sobre lo PÚBLICO).
   */
  refKind: 'market' | 'graded_estimate';
  gradingCostTier: GradingCostTier | null;
  gradingCostMxnCents: number | null;
  thresholdMxnCents: number | null;
  netUpsidePsa9MxnCents: number | null;
  maxAllowedPsa10MxnCents: number | null;
  publishedSlabGrades: string[];
  eligible: boolean;
  /** PRIMER bloqueante de la promoción (`reasons[0]`). Sin cambio de semántica en v1.50.3-e. */
  reason?: HighlightReason;
  /**
   * v1.50.3-e (§4.38n.2-ter, API_CONTRACT §M2) — **todas** las condiciones detectadas, en orden
   * canónico. Es lo que el filtro de esta lista evalúa (una fila entra si `reasons ∩ pedidos ≠ ∅`),
   * y por eso la carta de **un solo grado** con el error de unidades ya es enumerable: `reason` sigue
   * siendo `NO_PSA9` —sin PSA 9 no se promociona, y así seguirá— pero `reasons` incluye
   * `NOT_ABOVE_RAW`, que es lo que el operador puede ver y corregir.
   */
  reasons: HighlightReason[];
  /** AUTO-D: estimado AUTOMATICO fuera de cota dura (no se muestra al publico); informativo. */
  quarantined: boolean;
}

/**
 * `reason` ENUMERABLES por `GET /admin/pricing/graded-estimates/review` (§4.38n.2).
 *
 * **Default = los TRES de coherencia de magnitud**, que son los que el criterio 111(e) nombra —111(b),
 * (c) y (d)—: cada uno es una cifra que **se sigue mostrando en la ficha** (§4.38k.3) y que por tanto
 * alguien tiene que revisar. Ésa es la contrapartida entera de no ocultarla.
 */
export const GRADED_REVIEW_DEFAULT_REASONS: readonly HighlightReason[] = [
  'NOT_ABOVE_RAW',
  'ABOVE_MAX_MULTIPLE',
  'GRADE_ORDER_INVERTED',
];

/**
 * Los DOS **opt-in explícitos, fuera del default** (§4.38n.2 / n.2-bis). Los dos son **accionables**
 * para el operador pero **no son datos erróneos**, así que meterlos en el default **ahogaría la señal
 * de coherencia** justo en la lista que existe para que esa señal se vea.
 *
 * - **`SLAB_PUBLISHED`** (INV-D): la guarda funcionando, no un dato malo. Hasta v1.50.3-e era además
 *   *«el conjunto expuesto al riesgo de §4.38(l.3)»* (INV-D inverso). **Desde M-43 ya no lo es:** un
 *   estimado no puede pricear un slab, así que este filtro deja de ser una lista de piezas en riesgo y
 *   pasa a ser lo que su nombre dice — cartas donde estimado y pieza real COEXISTEN. Sigue siendo el
 *   opt-in del **paso 2 del cut-over** (§4.38l.4.7): las que hay que re-afirmar con `intent:"market"`
 *   ANTES de migrar, para que ninguna se apague en silencio.
 * - **`STALE`** (v1.50.3-c, GU-A24 / PI-D6): la cifra **existe y CADUCÓ**. El arquitecto lo tenía
 *   agrupado con la «ausencia de dato» (`NO_PSA10` y compañía) y **no pertenece ahí**: aquéllos
 *   significan *nunca hubo dato* —el estado NORMAL de miles de cartas—; éste significa **hubo un dato,
 *   alguien lo puso o lo ingestó, y expiró**. Sin este valor, una cifra caducada **desaparece de las
 *   tres superficies en silencio, sigue en la BD y el dueño no tiene forma de encontrarla** para
 *   refrescarla o retirarla: el fallo silencioso que §4.38 persigue en todas partes. Y la categoría la
 *   creó esta misma revisión al sembrar `manualFreshnessDays = 30` (antes, un manual no caducaba nunca
 *   ⇒ el conjunto era vacío).
 */
export const GRADED_REVIEW_ALLOWED_REASONS: readonly HighlightReason[] = [
  ...GRADED_REVIEW_DEFAULT_REASONS,
  'SLAB_PUBLISHED',
  'STALE',
  // PSA-ACABADO: opt-in. `LEGACY_MANUAL` = manual heredada por recapturar por acabado; `NO_RAW` = sin raw vigente del acabado.
  'LEGACY_MANUAL',
  'NO_RAW',
];

/**
 * Cota DURA del conjunto motor (§4.38n.1). El endpoint evalúa en memoria y pagina después —paginar
 * antes de filtrar produciría páginas vacías intercaladas y un `total` que no significa nada—, así que
 * necesita un tope. **Prohibido truncar en silencio:** si se excede, la respuesta lo dice con
 * `truncated: true` y el `scannedCards` real. Una lista de revisión incompleta presentada como completa
 * es peor que no tenerla: produce la falsa confianza de «no hay nada que revisar».
 */
export const GRADED_REVIEW_MAX_SCAN = 5_000;

/** Paginación del contrato (§M2): default 25, máximo 100. */
export const REVIEW_PAGE_SIZE_DEFAULT = 25;
export const REVIEW_PAGE_SIZE_MAX = 100;

export interface GradedEstimateReviewResponse {
  /** PSA-ACABADO: cartas sin estimado porque el proveedor no separa por acabado y la carta tiene 2+ acabados. */
  noFinishSplit: number;
  /** AUTO-D: grupos evaluados con al menos una cifra automatica en cuarentena. */
  quarantinedCount: number;
  data: GradedEstimateReviewItemDTO[];
  page: number;
  pageSize: number;
  total: number;
  /** Estado del dial M10 — la lista evalúa igual con `off`; el front avisa «no se está publicando». */
  enabled: boolean;
  scannedCards: number;
  truncated: boolean;
}

@Injectable()
export class CatalogService {
  private readonly logger = new Logger(CatalogService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    /**
     * ⭐⭐ **Los DOS diales que derivan `P`** (`ARCHITECTURE §4.44.b`, `API_CONTRACT §M10-IVA.3`).
     * `SettingsModule` es `@Global`, así que en la aplicación **siempre** se inyecta.
     *
     * ⚠️ **`@Optional()` es por los tests unitarios que construyen el servicio a mano**, y viene con
     * su consecuencia dicha: sin él **y** sin `ctx.ivaDials`, `toListingRow` **LANZA**. ⛔ No hay
     * valor por defecto, y eso es la decisión: un `?? { ivaTransferPct: 100 }` de cortesía serviría
     * el precio de la posición equivocada del dial **sin que nada fallara** — la misma clase de
     * defecto que el `default` que lanza en `ivaIsIncluded`. *Un dial de dinero que se puede
     * «suponer» no es un dial.*
     */
    @Optional() private readonly settings?: SettingsService,
    // 💰 v1.113⟨portada⟩ (API_CONTRACT §DYN.5.6): el precio del día. ⛔ Sin `@Optional()`: en la app es OBLIGATORIO
    // (`PricingModule` lo exporta). El `?` de TS es solo para los unitarios que construyen el servicio a mano: sin él,
    // todo se precia en vivo por el cuerpo único (§DYN.5.1).
    private readonly listingPrices?: ListingPriceService,
  ) {
    this.decider = new SaleDecisionService(this.pricing);
  }

  /** 💰 §DYN.5.1 — el cuerpo único del precio de venta (piezas sin fila) y las referencias de mercado del lote. */
  private readonly decider: SaleDecisionService;

  /**
   * Resuelve los dos diales: del contexto del lote (BE-25) o, en uso single, de `SettingsService`.
   * ⛔ **Sin ninguno de los dos, LANZA.** Ver la nota del constructor.
   */
  private async ivaDialsOf(ctx?: ListingCtx): Promise<IvaDials> {
    if (ctx?.ivaDials) return ctx.ivaDials;
    if (!this.settings) {
      throw new Error(
        'CatalogService: no IVA dials — pass `ctx.ivaDials` or inject SettingsService. ' +
          'A display price derived from an assumed dial would be silently wrong ' +
          '(ARCHITECTURE §4.44.b, API_CONTRACT §M10-IVA.3).',
      );
    }
    return this.settings.getIvaDials();
  }

  /**
   * v1.1 — "Compra" = inventario PUBLICADO con precio de venta RESOLVIBLE (ARCHITECTURE §4.9):
   * `status=listed`, plataforma. El comprador NUNCA ve "precio pendiente".
   *
   * v1.13-sales-pricing (§4.14d): el gate coarse en DB YA NO puede filtrar por existencia de precio.
   * Con la curva de precios (v2.0, §4.36.1), el PISO da un precio a una carta bulk incluso SIN
   * `PriceReference` de mercado (antes se excluía), volviéndola candidata a sellable — la
   * resolubilidad depende de la curva y del guardarraíl premium-en-el-piso, que la DB no evalúa. Por
   * eso el gate coarse se reduce a `platform + listed`; el precio EXACTO y la comprabilidad
   * (`sellable`) se confirman al construir el ListingDTO (`fetchSellable` descarta los no resolubles:
   * sin mercado y sin piso aplicable → `pending` → no vendible; guardarraíl premium-en-el-piso →
   * `pending` también).
   */
  private publishedWhere(extra: Prisma.InventoryItemWhereInput = {}): Prisma.InventoryItemWhereInput {
    return {
      ownerType: 'platform',
      status: 'listed',
      ...extra,
    };
  }

  /**
   * H9 / SB-D5 — WHERE de la vista pública de SINGLES: publicado (`publishedWhere`) + guardarraíl
   * INTERINO que EXCLUYE el sellado. P-35 ancla TODO el sellado de un set a la carta single de menor
   * `(numberPrefix, numberSort)`; sin este filtro la ficha/listado de ese single mezcla cajas selladas
   * entre sus "ejemplares" (y como el front toma `listings[0]` por `createdAt desc` como primary, una caja
   * recién dada de alta puede renderizar la ficha del single como si fuera sellado). Solo raw/graded
   * cuentan como ejemplares de un single; el sellado tiene su propio catálogo público
   * (`GET /catalog/sealed`, SealedCatalogService).
   *
   * Se añade como cláusula `AND` aparte para NO pisar un filtro `productType` explícito ya presente en el
   * where (que sigue exacto). Money-safe: solo ACOTA la lectura (no toca precios ni valuación; sin precio
   * sigue → pendiente/`—`, nunca 0). Cura de raíz (entidad `SealedProduct` propia) diferida en SB-D5 —
   * ver `docs/TECH_DEBT.md` (H9). La ubicación FINAL del filtro la decide el arquitecto: el contrato aún
   * expone sellado en `GET /catalog/facets` y en el filtro `?productType=sealed` de `GET /catalog/cards`.
   */
  private singlesPublishedWhere(extra: Prisma.InventoryItemWhereInput = {}): Prisma.InventoryItemWhereInput {
    const where = this.publishedWhere(extra);
    const guard: Prisma.InventoryItemWhereInput = { productType: { not: 'sealed' } };
    const prev = where.AND;
    where.AND = Array.isArray(prev) ? [...prev, guard] : prev ? [prev, guard] : [guard];
    return where;
  }

  /**
   * rev v1.87⟨wishlist⟩ (API_CONTRACT §WSH.1 «A la venta») — **¿cuáles de estas piezas están a la venta AHORA y a qué `P`?**
   * El MISMO cuerpo que el catálogo (`fetchSellable` → `toListingRow`: `listed` de plataforma ∧ `sellable` ∧ `L` resuelto):
   * el módulo `wishlist` no recalcula precios. `displayPriceCents` es el `ListingDTO.displayPriceCents` público (P, con IVA)
   * (API_CONTRACT §WSH.1 y §WSH.11 (2): `{ inventoryItemId, displayPriceCents }`, alineado en v1.87.2).
   */
  async sellableByIds(ids: string[], opts: SellableReadOpts = {}): Promise<{ inventoryItemId: string; displayPriceCents: number }[]> {
    if (ids.length === 0) return [];
    const rows = await this.fetchSellable(this.publishedWhere({ id: { in: [...new Set(ids)] } }), undefined, opts);
    return rows
      .filter((r) => r.dto.displayPriceCents != null)
      .map((r) => ({ inventoryItemId: r.item.id, displayPriceCents: r.dto.displayPriceCents as number }));
  }

  /**
   * §DEMANDA (API_CONTRACT_DEMANDA §3 y §1) — ¿cuáles de estas cartas tienen HOY ≥ 1 pieza vendible? El MISMO predicado que
   * `GET /catalog/cards` (`singlesPublishedWhere` ∧ `fetchSellable`: publicada y con precio resoluble). ⛔ Solo lectura.
   */
  async cardIdsWithSellable(cardIds: string[], opts: SellableReadOpts = {}): Promise<Set<string>> {
    if (cardIds.length === 0) return new Set();
    const rows = await this.fetchSellable(this.singlesPublishedWhere({ cardId: { in: [...new Set(cardIds)] } }), undefined, opts);
    return new Set(rows.map((r) => r.item.cardId));
  }

  /**
   * Trae items publicados que efectivamente son comprables (precio resoluble).
   *
   * 💰 v1.113⟨portada⟩ (API_CONTRACT §DYN.5.6) — **el precio es el DEL DÍA** (`ListingPrice`): fila `priced` ⇒ su `P` tal cual;
   * `pending` ⇒ no se exhibe; sin fila ⇒ cálculo en vivo por el cuerpo único (§DYN.5.1) + `missing_row` encolado. Con fila
   * ya NO se iza curva, política, override NI referencias (solo las piezas sin fila los leen). v1.113.3 (§DYN.5.5): el «Valor
   * de mercado» (`referenceValue`, con su `capturedDate`) también es el de la fila — la comparación «mercado con IVA ·
   * nuestro precio» sale de la misma foto. Las formas de respuesta no cambian.
   */
  private async fetchSellable(where: Prisma.InventoryItemWhereInput, pending?: { count: number }, opts: SellableReadOpts = {}): Promise<SellableRow[]> {
    const items = await this.prisma.inventoryItem.findMany({
      where,
      include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
      orderBy: { createdAt: 'desc' },
    });
    if (items.length === 0) return [];

    // v1.22-2 / N-15 (§4.22a-6): acabados priceados por carta EN LOTE (sin N+1) para displayFinishes.
    const pricedByCard = await this.pricing.getPricedRawFinishesBatch(items.map((i) => i.cardId));
    // ⭐ BE-25 + §4.44.b: los dos diales, **una lectura por petición** (solo el cálculo en vivo y el rótulo de la tasa).
    const ivaDials = await this.ivaDialsOf();
    const sales = this.listingPrices
      ? await this.listingPrices.salesFor(items, ivaDials, opts)
      : await liveSalesFor(this.decider, items, ivaDials, await this.decider.loadBatch(items));
    // v1.116⟨ids⟩ (§IDS.5): la versión de cada pieza (una lectura de productos de liga, solo si alguna trae `cardProductId`).
    const stamps = await this.decider.stampsOf(items);
    const out: SellableRow[] = [];
    for (const item of items) {
      const version = pieceVersionOf(item, stamps);
      const sale = sales.get(item.id) ?? { kind: 'pending' as const, reference: { status: 'pending' as const } };
      // QA-PRM-UX: cuenta las piezas en PRICE_PENDING (misma decisión de venta) para `pricePending` de la ficha.
      if (pending && sale.kind === 'pending') pending.count += 1;
      const { dto, listPriceCents } = this.toListingRow(item, {
        sale,
        pricedFinishes: pricedByCard.get(item.cardId),
        ivaDials,
        version,
      });
      // ⚠️ El filtro mira **`L`** (`listPriceCents`), no `P`: la regla de publicación es de MARGEN.
      if (dto.sellable && listPriceCents != null) out.push({ item, dto, listPriceCents, version });
    }
    return out;
  }


  /**
   * v1.53 (§4.40.4b, MONEY) — **las DOS claves de LECTURA de una pieza, o `null`.** `null` cuando la
   * pieza es `graded` sin identidad de slab (`gradingCompany`/`gradeValue` nulos, §9 D-BG-3): sin
   * clave no hay referencia ni override ⇒ la pieza cae a `pending` y NO se publica. Es lo correcto:
   * antes esa misma pieza se resolvía contra `graded:PSA:10`, el grado más caro.
   *
   * v1.53-b (I-2): devuelve **también el `gradeKey`**, no sólo la clave de variante que lo contiene.
   * `buildGroups` necesita el `gradeKey` para el DTO del grupo y antes lo **recalculaba** con un `!`
   * («ya lo filtró el bucle de arriba»). Devolver los dos juntos convierte esa afirmación en un
   * hecho del flujo de datos: si esta función devolvió algo, `gradeKey` es un `string`, y el
   * compilador lo sabe sin que nadie tenga que creerse un comentario.
   */
  private lookupKeysOf(item: ItemWithCard): { gradeKey: string; variantKey: string } | null {
    const gradeKey = this.pricing.tryGradeKeyFor(item);
    return gradeKey == null
      ? null
      : {
          gradeKey,
          variantKey: variantKey({
            cardId: item.cardId,
            productType: item.productType,
            gradeKey,
            finish: item.finish,
          }),
        };
  }

  /** Clave de variante sola (referencias/overrides del lote); `null` sin identidad de slab. */
  private lookupKeyOf(item: ItemWithCard): string | null {
    return this.lookupKeysOf(item)?.variantKey ?? null;
  }

  /** Override M-30 de la pieza dentro del lote; `null` sin clave (§4.40.4b). */
  private variantOverrideOf(
    overrides: Map<string, VariantPriceOverride>,
    item: ItemWithCard,
  ): VariantPriceOverride | null {
    const key = this.lookupKeyOf(item);
    return (key ? overrides.get(key) : undefined) ?? null;
  }

  /** Referencia del lote para un item (mercado sellado vs. gradeKey+acabado del resto). */
  private refFromBatch(refs: Map<string, PriceInfo>, item: ItemWithCard): PriceInfo | undefined {
    if (item.productType === 'sealed') {
      const gk = this.pricing.sealedMarketGradeKeyForItem(item);
      // P-30 H2: mismo `variantKey` con que `getReferencesBatch` indexó el eje sellado (ver :148, que
      // pasa {productType:'sealed', gradeKey:gk, finish:'normal'}); sin string hand-rolled paralelo.
      return gk
        ? refs.get(variantKey({ cardId: item.cardId, productType: 'sealed', gradeKey: gk, finish: 'normal' }))
        : undefined;
    }
    const key = this.lookupKeyOf(item);
    return key ? refs.get(key) : undefined;
  }

  /**
   * 💰 v1.113⟨portada⟩ (§DYN.5.6) — el `ListingDTO` de una pieza cuyo precio YA se resolvió (fila del día o cálculo en vivo).
   * Lo usa la ficha de sellado para sus `listings` (las mismas piezas que su grupo, con el mismo precio).
   */
  listingDTOOf(item: ItemWithCard, ctx: ListingCtx): ListingDTO {
    return this.toListingRow(item, ctx).dto;
  }

  /**
   * El `ListingDTO` de UNA pieza (uso single): su precio del día y su «valor de mercado» de la MISMA foto (la fila; sin fila,
   * el cuerpo único y la referencia en vivo, v1.113.3). v2.1.9 (T-2): retorno DECLARADO.
   */
  async toListingDTO(item: ItemWithCard): Promise<ListingDTO> {
    const ivaDials = await this.ivaDialsOf();
    const sales = this.listingPrices
      ? await this.listingPrices.salesFor([item], ivaDials)
      : await liveSalesFor(this.decider, [item], ivaDials);
    return this.toListingRow(item, {
      sale: sales.get(item.id) ?? { kind: 'pending', reference: { status: 'pending' } },
      ivaDials,
      version: pieceVersionOf(item, await this.decider.stampsOf([item])),
    }).dto;
  }

  /**
   * ⭐⭐ **El DTO público MÁS el `L` del que salió su `P`.**
   *
   * **Por qué dos cifras y no una.** `ListingDTO` publica **`P`** (con IVA dentro) porque es lo que el cliente ve y suma. Pero
   * hay consumidores INTERNOS que razonan sobre el **precio de lista**: el gate de curaduría de graduadas y el orden del
   * representante del grupo. Darles `P` haría que el gancho comparara un precio **con impuesto dentro** contra una referencia
   * **sin él**. ⛔ **`L` NO se publica** (no está en `ListingDTO`): vive en el sobre, no en el DTO.
   *
   * 💰 v1.113⟨portada⟩ (§DYN.5.6): ⛔ **aquí ya no se calcula ni se deriva ningún precio.** `P`, `L` y la base llegan resueltos
   * (`ctx.sale`: la fila del día o el cuerpo único en vivo). Este método solo PROYECTA.
   */
  private toListingRow(item: ItemWithCard, ctx: ListingCtx): { dto: ListingDTO; listPriceCents?: number } {
    const sale = ctx.sale.kind === 'priced' ? ctx.sale.decision : null;
    // v2.0 (P-48, §4.36.7a): QUÉ determinó el precio. Server-side SIEMPRE (SEC-A1); la UI OBEDECE este dato para la regla de
    // visibilidad del «Valor de mercado» — jamás lo infiere comparando cifras.
    const priceBasis: PriceBasis = sale?.priceBasis ?? 'pending';
    // El «Valor de mercado» informativo, de la MISMA foto que `P` (v1.113.3, §DYN.5.5): la fila o, sin fila, el lote en vivo,
    // con el gate del sellado ya aplicado (§4.23a) y `pending` sin referencia (v1.53: jamás el grado más caro).
    const referenceValue: PriceInfo = ctx.sale.reference;
    const listPriceCents = sale?.listPriceCents;
    // v1.1: comprable solo si está PUBLICADO (listed) y con precio de venta fijado (>0). La regla se evalúa sobre **`L`**
    // (margen), no sobre `P`.
    const sellable = listPriceCents != null && listPriceCents > 0 && item.status === 'listed';
    // ⭐ `P` tal como lo resolvió el precio del día (o el cuerpo único en vivo): el MISMO entero que cobra el checkout (I-3).
    const displayPriceCents = sale?.unitPriceCents;

    const dto: ListingDTO = {
      inventoryItemId: item.id,
      card: toCardDTO(item.card, ctx.pricedFinishes),
      productType: item.productType,
      rawCondition: item.rawCondition ?? undefined,
      sealedSubtype: item.sealedSubtype ?? undefined,
      // v1.23-sealed-sales: condición del sellado (mint|minor_box_damage); undefined en raw/graded.
      sealedCondition: item.sealedCondition ?? undefined,
      // v1.6-finish: acabado de esta copia (graded/sealed → normal). ListingDTO.finish.
      finish: item.finish,
      gradingCompany: item.gradingCompany ?? undefined,
      gradeValue: item.gradeValue ?? undefined,
      // v1.2 (M-12): nº de certificado PSA/CGC (verificable en la graduadora); null en raw/sealed.
      certNumber: item.certNumber ?? undefined,
      // v2.1.6 (S48-M2): superficie ANÓNIMA ⇒ sin `source`. v2.1.9 (D2): el número de mercado viaja **si y solo si
      // `priceBasis === 'market'`** (§N.7, también en `GET /catalog/listings/:id`).
      referenceValue: toPublicPriceInfo(referenceValue, priceBasis),
      // ⭐ `P`, no `L`. ⛔ `salePriceCents` **desapareció** de la superficie pública (§M10-IVA.3).
      displayPriceCents,
      ivaIncluded: ivaIsIncluded(PRICE_CONVENTION_OF_NEW_ROWS),
      // La **TASA**, para el rótulo. ⛔ `ivaTransferPct` NO viaja aquí (criterio **209**).
      ivaRatePct: ctx.ivaDials.ivaRatePct,
      // v2.0 (P-48, §4.36.7a/b): la señal NORMATIVA de la regla de visibilidad.
      priceBasis,
      sellable,
      // v1.116⟨ids⟩ (§IDS.5): versión y acabado como lo nombra el cliente (Cosmos Holo por el `stampLabel`).
      version: versionDtoOf(ctx.version ?? DEFAULT_VERSION),
      finishLabel: finishLabelOf(item.finish, ctx.version?.stamp?.label ?? null),
    };
    return { dto, listPriceCents };
  }

  /**
   * v1.33 (P-27, §4.31d) — expande el filtro `setId` de Compra cuando el id es el PRINCIPAL de un
   * master combinado: devuelve `{ in: partSetIds }` (set-ids locales reales de las partes importadas,
   * ≥2) para listar el inventario de todas las partes. Para un set normal, un subset, o un principal
   * con <2 partes importadas → devuelve el `setId` tal cual (comportamiento v1.20). Money-safe: solo
   * amplía el WHERE de lectura; cada `ListingDTO` sigue llaveado a su `Card`/set real.
   */
  private async expandSetIdFilter(setId: string): Promise<string | { in: string[] }> {
    if (MASTER_SET_GROUPS.length === 0) return setId;
    const set = await this.prisma.cardSet.findUnique({
      where: { id: setId },
      select: { externalId: true },
    });
    if (!set) return setId; // id desconocido → sin cambio (mismo resultado que hoy).
    const partExt = partExternalIds(set.externalId); // [] si no es principal de ningún grupo
    if (partExt.length < 2) return setId; // set normal / subset / principal sin subsets → sin expandir.
    const parts = await this.prisma.cardSet.findMany({
      where: { externalId: { in: partExt } },
      select: { id: true },
    });
    const ids = parts.map((p) => p.id);
    return ids.length >= 2 ? { in: ids } : setId; // requiere ≥2 partes importadas para combinar.
  }

  /**
   * v1.33 (P-27, §4.31d) — PLIEGA los subset de cada master combinado en su principal para el dropdown
   * de Compra (`/catalog/sets` y `/catalog/facets`): el principal aparece UNA vez y gana `partSetIds?`
   * (los set-ids reales agrupados) para que el filtro cubra todas las partes. Si el principal no está
   * entre los sets publicados pero sí importado, se trae para nombrar la entrada combinada. CA-71: si
   * el principal no existe importado, el subset NO se pliega (queda como su propio set). Money-safe:
   * solo re-agrupa metadatos de presentación; jamás publica cartas sin precio ni re-llavea nada.
   */
  private async foldStorefrontSets(
    entries: {
      id: string;
      externalId: string;
      name: string;
      series: string | null;
      releaseDate: string | null;
      year: number | null;
      partSetIds?: string[];
    }[],
  ): Promise<typeof entries> {
    if (MASTER_SET_GROUPS.length === 0) return entries;
    const byExternal = new Map(entries.map((e) => [e.externalId, e]));
    const active = MASTER_SET_GROUPS.map((g) => ({
      g,
      subsetsPresent: g.subsets.filter((s) => byExternal.has(s.externalId)),
    })).filter((x) => x.subsetsPresent.length > 0);
    if (active.length === 0) return entries;

    // Principales necesarios que NO están entre los sets publicados (hay que traerlos para el nombre).
    const missingPrimaryExt = [
      ...new Set(active.map((x) => x.g.primary).filter((ext) => !byExternal.has(ext))),
    ];
    const fetchedPrimaries = missingPrimaryExt.length
      ? await this.prisma.cardSet.findMany({
          where: { externalId: { in: missingPrimaryExt } },
          select: { id: true, externalId: true, name: true, series: true, releaseDate: true },
        })
      : [];
    const primaryByExt = new Map(fetchedPrimaries.map((s) => [s.externalId, s]));

    const removed = new Set<string>();
    const added: typeof entries = [];
    for (const { g, subsetsPresent } of active) {
      let primaryEntry = byExternal.get(g.primary);
      if (!primaryEntry) {
        const fetched = primaryByExt.get(g.primary);
        if (!fetched) continue; // CA-71: principal no importado → no se pliega.
        primaryEntry = {
          id: fetched.id,
          externalId: fetched.externalId,
          name: fetched.name,
          series: fetched.series ?? null,
          releaseDate: fetched.releaseDate ?? null,
          year: yearFromReleaseDate(fetched.releaseDate),
        };
        byExternal.set(g.primary, primaryEntry);
        added.push(primaryEntry);
      }
      const subsetIds = subsetsPresent.map((s) => byExternal.get(s.externalId)!.id);
      primaryEntry.partSetIds = [primaryEntry.id, ...subsetIds];
      for (const s of subsetsPresent) removed.add(byExternal.get(s.externalId)!.id);
    }
    return [...entries, ...added].filter((e) => !removed.has(e.id));
  }

  /**
   * v1.38-grouped-listings (P-30, ARCHITECTURE §4.9a) — AGRUPA en LECTURA las piezas vendibles
   * (raw/graded) en publicaciones ÚNICAS por `K = (cardId, productType, gradeKey, finish)`
   * (`gradeKey = gradeKeyFor(item)`, canónico: `raw:NM` | `graded:PSA:10` | …). Reduce en memoria sobre
   * el set `sellable` que `fetchSellable` YA cargó (mismo coste que el listado por-pieza; sin query ni
   * columna nueva). Por construcción todas las piezas de una `K` comparten `salePriceCents` y
   * `referenceValue` (misma regla/override de variante + misma `PriceReference`).
   *
   * Money-safe: `fetchSellable` ya descartó las piezas sin precio resoluble (`dto.sellable ∧
   * salePriceCents != null`), así que TODO grupo devuelto tiene `stockCount = members.length ≥ 1` (VIVO)
   * y `salePriceCents = mínimo del grupo` = el del representante (pieza vendible más barata). Un grupo
   * AGOTADO (stockCount 0) no existe en `rows` ⇒ no se emite (desaparece de Compra). El `certNumber` es
   * POR SLAB ⇒ NO va a nivel de grupo (se expone por pieza en `units[]` de la ficha).
   */
  private buildGroups(
    rows: SellableRow[],
    // v1.44-graded-estimate (§4.38e): contexto del gancho. Ausente/`null` ⇒ ningún grupo trae
    // `gradingHighlight` (dial off, o superficie que no lo compone) — el DTO sale EXACTAMENTE como hoy.
    grading?: GradingContext | null,
  ) {
    const groups = new Map<string, { gradeKey: string; groupKey: string; members: typeof rows }>();
    for (const r of rows) {
      // v1.53 (§4.40.4b, MONEY) — la clave de AGRUPACIÓN **es** la clave de PRECIO (§P-30). Una pieza
      // `graded` sin identidad de slab no tiene clave, así que **no forma publicación agrupada**: no
      // se le puede poner un `gradeKey` en el DTO sin inventarle un grado, y eso es exactamente el
      // defecto que este pase retira.
      //
      // ⚠️ v1.53-b (I-2) — **este filtro SÍ recibe piezas: no es decorativo.** La versión anterior de
      // este comentario decía «en la práctica no llega ninguna, porque publicar una graduada exige
      // `certNumber`», y eso engañó a un revisor. El cert nunca fue suficiente: `fetchSellable` filtra
      // por `dto.sellable && salePriceCents != null` y **no mira el `gradeKey`**, así que una graduada
      // con cert, precio MANUAL y `listed` llega hasta aquí con identidad nula. Medido ejecutando la
      // cadena, no razonando sobre ella: `catalog.group-identity-gap.spec.ts`.
      //
      // Desde v1.53-b la RAÍZ está cerrada aguas arriba —`assertPublishableGuards` exige ya
      // empresa+grado, no sólo cert (M-1)—, así que por la puerta de publicación no entran nuevas.
      // Este `continue` se queda para las filas **legacy** anteriores a esa guarda, que es lo que un
      // storefront de LECTURA debe hacer con ellas: no publicarlas y no inventarles un grado.
      //
      // Y por eso el DTO de abajo no necesita ningún `!`: el `gradeKey` que emite es **este mismo**,
      // transportado, no recalculado. Esas piezas quedan en el censo §4.40.8 para reparar o retirar.
      const keys = this.lookupKeysOf(r.item);
      if (keys == null) continue;
      // 💰 v1.116⟨ids⟩ (§IDS.5): K += (language, stampedProductId). (en, sin liga) ⇒ la llave de hoy, sin cambio.
      const k = isDefaultVersion(r.version)
        ? keys.variantKey
        : `${keys.variantKey}|v:${versionKeyOf(r.version.language, r.version.stamp?.productId ?? null)}`;
      const g = groups.get(k);
      if (g) g.members.push(r);
      else groups.set(k, { gradeKey: keys.gradeKey, groupKey: k, members: [r] });
    }
    return [...groups.values()].map(({ gradeKey, groupKey, members }) => {
      // Representante = pieza vendible MÁS BARATA. ⚠️ Se ordena por **`L`** y no por `P`: `P` es
      // monótono en `L`, pero dos `L` distintos pueden dar el MISMO `P` al redondear ⇒ ordenar por
      // `P` podría elegir otro representante que el de antes del corte. Ordenar por `L` deja la
      // elección **bit a bit la de siempre**.
      const cheapest = [...members].sort((a, b) => a.listPriceCents - b.listPriceCents)[0];
      const item = cheapest.item;
      /** `L` del representante — escala de MERCADO (sin IVA). Alimenta gates y diagnóstico admin. */
      const listPriceCents = cheapest.listPriceCents;
      /** `P` del representante — la cifra que se pinta. `fetchSellable` garantiza que no es `null`. */
      const displayPriceCents = cheapest.dto.displayPriceCents!;

      // v1.50-graded-estimate (§4.38c/e) — GATE DE CURADURÍA, a nivel de GRUPO: compara contra
      // `salePriceCents`, que ES del grupo. Una carta con `normal` y `reverse_holo` publicados tiene UN
      // solo par de estimados (son de la CARTA) pero DOS precios raw ⇒ puede quedar destacada en un
      // acabado y no en el otro. Es deliberado y money-safe.
      // v1.116⟨ids⟩ (§IDS.5, 959): una versión (español o de liga) nunca lleva `gradingHighlight`.
      const version = cheapest.version;
      const highlightResult = grading && isDefaultVersion(version)
        ? evaluateGradingHighlight<GradedEstimateRef>({
            productType: item.productType,
            // ⚠️⚠️ **`L`, ⛔ NUNCA `P`.** El gate compara contra estimados de MERCADO (PSA 10/9),
            // que son cifras **sin IVA**. Meterle el precio con impuesto dentro movería el umbral
            // `salePrice × maxRawMultiple` un `t·r` hacia arriba **sin que nadie decida moverlo**.
            rawSalePriceCents: listPriceCents,
            // PSA-ACABADO: solo el estimado del MISMO acabado de la pieza; jamas el de otro.
            estimates: (grading.byCard.get(item.cardId) ?? []).filter((e) => e.finish === item.finish),
            // v1.50.2 (§4.38l, INV-D): si la carta tiene un SLAB PUBLICADO de ese grado, esa fila no es
            // un estimado — es el precio de mercado REAL de la pieza. La guarda de LECTURA la omite.
            publishedSlabGrades: grading.slabsByCard.get(item.cardId) ?? [],
            today: grading.today,
            cfg: grading.cfg,
          })
        : null;
      // PRESENCIA ⇔ ELEGIBILIDAD: sin gate cumplido el campo NO EXISTE. Jamás `eligible:false`, jamás
      // `[]` (un arreglo vacío es un contenedor renderizable y filtraría la decisión del gate).
      const gradingHighlight =
        highlightResult?.eligible && highlightResult.highlight.length > 0
          ? highlightResult.highlight.map(toGradedEstimateDTO)
          : null;

      // v1.90⟨miv⟩: el número de mercado TAL COMO SALE al cliente (ya pasado por `toPublicPriceInfo`).
      const projectedMarketCents = cheapest.dto.referenceValue.referenceMxnCents;
      // ANOTADO con el tipo del contrato: omitir un campo requerido ya no compila (v2.1.7).
      const dto: GroupedListingDTO = {
        representativeInventoryItemId: item.id,
        card: cheapest.dto.card,
        productType: item.productType as 'raw' | 'graded',
        finish: item.finish,
        // rawCondition SOLO en raw; gradingCompany/gradeValue SOLO en graded (identidad de GRADO del grupo).
        rawCondition: item.rawCondition ?? undefined,
        // v1.53-b (I-2): es la clave del GRUPO, transportada desde el `Map` de arriba — la misma con
        // la que se agrupó, no una recalculada. Antes esto era `tryGradeKeyFor(item)!`, y el `!` sólo
        // se sostenía por un `continue` a 45 líneas de distancia acoplado por `tryGradeKeyFor`: un
        // invariante NO LOCAL que el lector tenía que creerse. Ahora el tipo lo garantiza solo.
        gradeKey,
        gradingCompany: item.gradingCompany ?? undefined,
        gradeValue: item.gradeValue ?? undefined,
        stockCount: members.length,
        displayPriceCents,
        ivaIncluded: ivaIsIncluded(PRICE_CONVENTION_OF_NEW_ROWS),
        ivaRatePct: cheapest.dto.ivaRatePct,
        // v2.0 (P-48, contrato §DTOs `GroupedListingDTO`) — REQUERIDO, y se omitía.
        //
        // Es el basis del REPRESENTANTE (la pieza más barata). Todas las piezas de un grupo comparten
        // clave K ⇒ comparten curva y override de variante ⇒ comparten basis, SALVO que alguna traiga
        // `listPriceCents` manual: en ese caso el representante es esa y el basis del grupo es
        // `override`. El basis EXACTO por pieza vive en `units[]` (`ListingDTO.priceBasis`).
        //
        // ⚠️ Omitirlo INVERTÍA la regla de visibilidad de §N.7. El front hace
        // `primary?.priceBasis === 'market'` para decidir si pinta «Valor de mercado»; con
        // `undefined` la comparación es SIEMPRE falsa, así que el bloque no se mostraba NUNCA —ni
        // siquiera cuando el mercado sí fijó el precio— en el 100% de las fichas de single. El dato
        // estaba a mano en `cheapest.dto` (la línea de abajo ya lo usaba para `referenceValue`).
        priceBasis: cheapest.dto.priceBasis,
        // Ya viene proyectado por `toListingDTO` (mismo K ⇒ misma PriceReference), informativo.
        referenceValue: cheapest.dto.referenceValue,
        // v1.90⟨miv⟩ (§MIV.2): el mercado CON IVA, derivado del `referenceValue` YA PROYECTADO de arriba — hereda el
        // `iff` de D2: con override (o sin mercado) no hay número ⇒ la clave NO existe (ni `null`, ni `0`). La tasa
        // es `ivaRatePct` del DTO, o sea la MISMA lectura de diales de esta petición (criterio 862: cambiar
        // `iva_pct` mueve la cifra sin volver a publicar). ⛔ Nunca `ivaTransferPct` (P-MIV-5, la firma lo impide).
        ...(projectedMarketCents !== undefined && Number.isInteger(projectedMarketCents) && projectedMarketCents >= 0
          ? { referenceDisplayCents: marketDisplayCentsOf(projectedMarketCents, cheapest.dto.ivaRatePct) }
          : {}),
        currency: 'MXN' as const,
        version: cheapest.dto.version,
        finishLabel: cheapest.dto.finishLabel,
        // ⚠️ MERGE v1.50.2 — `gradingHighlight` NO va aquí. Tras D2, `GroupedListingDTO` es el DTO de la
        // FICHA, y la ficha expone `gradedEstimates` en su raíz (más rico: PSA 10 y 9, y sin gatear).
        // El destacado vive en `GroupedListingSummaryDTO` (la REJILLA), abajo. Contrato §DTOs base
        // (v1.50.2) y ARCHITECTURE §4.38(0)/(e): la partición informar≠promover la sostiene el
        // COMPILADOR (dos tipos), no la disciplina.
      };
      // v2.1.9 (D2): la REJILLA recibe el mismo grupo MENOS `priceBasis` y `referenceValue`. Se
      // construye por lista blanca desde el mismo objeto (una sola fuente de agrupación), y el tipo
      // propio hace que emitir cualquiera de los dos aquí NO COMPILE.
      //
      // ⚠️ La lista blanca es también la razón por la que `gradingHighlight` tuvo que MOVERSE
      // explícitamente: un campo que no se copia aquí desaparece EN SILENCIO (compila, la teja queda
      // vacía). Dictamen del arquitecto en §4.38(e) — entra a la rejilla, y con gate de confianza (k).
      const summary: GroupedListingSummaryDTO = {
        representativeInventoryItemId: dto.representativeInventoryItemId,
        card: dto.card,
        productType: dto.productType,
        finish: dto.finish,
        rawCondition: dto.rawCondition,
        gradeKey: dto.gradeKey,
        gradingCompany: dto.gradingCompany,
        gradeValue: dto.gradeValue,
        stockCount: dto.stockCount,
        displayPriceCents: dto.displayPriceCents,
        ivaIncluded: dto.ivaIncluded,
        ivaRatePct: dto.ivaRatePct,
        currency: dto.currency,
        // v1.50.2 (ADITIVO): presente ⇔ el gate de ROI **y** el de confianza (§4.38k) se cumplen.
        // Omitido en cualquier otro caso (incluido el dial `off`) ⇒ la teja se ve EXACTAMENTE como hoy
        // (criterio 100). Jamás `[]`, jamás `eligible:false`.
        ...(gradingHighlight ? { gradingHighlight } : {}),
        version: dto.version,
        finishLabel: dto.finishLabel,
        versionOptionKey: optionKeyOf(dto.version.key, dto.version.stamp != null, dto.finish),
      };
      return {
        dto,
        summary,
        version,
        /** La llave K con que se AGRUPÓ (TL-DYN-2): la usan Destacadas sin volver a derivarla del DTO. */
        variantKey: groupKey,
        /** `P` — el que se filtra y se ordena de cara al cliente (es lo que ve). */
        displayPriceCents,
        /** `L` — el que consumen los gates y el diagnóstico de admin (escala de mercado). */
        listPriceCents,
        // 'newest' del grupo = la pieza más nueva (createdAt desc) — contrato §2 GET /catalog/cards.
        newestAt: Math.max(...members.map((m) => m.item.createdAt.getTime())),
        // Claves de ORDEN de la vitrina (`sort=grading_showcase`) y del diagnóstico de admin. NINGUNA
        // viaja al cliente (SEC-A1, §4.38e): el servidor las usa solo para decidir presencia y orden.
        highlightResult,
      };
    });
  }

  /**
   * v1.44-graded-estimate (§4.38c) — iza el contexto del gancho para un conjunto YA materializado de
   * piezas vendibles.
   *
   * **Coste REAL, medido (IMPORTANTE-2):** **+1 query con el dial `off`** (la lectura de config: las
   * **12** claves del gancho van en UN `findMany`, ver `PricingService.loadGradedEstimateConfig`) y
   * **+3 con el dial `on`** (esa + el batch de estimados + el batch de slabs publicados de INV-D, los
   * dos sobre los `cardId` DISTINTOS de las filas **raw**). Nunca una query por grupo ni por carta: es
   * O(1) respecto del tamaño de la página.
   *
   * ⚠️ Los números de arriba son la MEDICIÓN, no una aspiración: v1.50.2 añadió 6 diales y el batch de
   * INV-D, así que «6 claves / +2» quedó obsoleto. Si vuelve a cambiar, se actualiza aquí — un coste
   * documentado que no corresponde con el real es peor que no documentarlo (§4.38c › «Nota de método»).
   *
   * Devuelve `null` —y NO hace la query de precios— cuando:
   *  - el dial maestro está `off` (§M10: con `off` el backend «ni siquiera evalúa nada»), o
   *  - no hay ninguna pieza **raw** vendible en el conjunto (el gancho no aplica a graded ni a sealed,
   *    criterio 105).
   */
  private async loadGradingContext(
    rows: { item: ItemWithCard }[],
  ): Promise<GradingContext | null> {
    const cfg = await this.pricing.loadGradedEstimateConfig();
    if (!cfg.enabled) return null;
    const cardIds = [
      ...new Set(rows.filter((r) => r.item.productType === 'raw').map((r) => r.item.cardId)),
    ];
    if (cardIds.length === 0) return null;
    // Las DOS lecturas van sobre el MISMO conjunto de `cardId` distintos y fuera de todo bucle: el
    // coste del gancho es +3 con el dial `on` y +1 con `off`, CONSTANTE respecto del nº de grupos, de
    // cartas de la página y de acabados. Si una medición futura escala con `pageSize`, hay un N+1 nuevo
    // y es un bloqueante (§4.38c › «Nota de método»).
    // v1.50.3 (§4.38m): `cfg` + `today` van al batch porque el filtro de FRESCURA se aplica AHÍ,
    // **antes** de `pickBestRef` — así un manual rancio deja pasar a la automática fresca en vez de
    // ganar y caerse después. Es el mismo `today` que consumen las puras: una sola fecha por request.
    const today = businessDateCdmx();
    const [byCard, slabsByCard] = await Promise.all([
      this.pricing.getGradedEstimatesBatch(cardIds, cfg, today),
      this.pricing.getPublishedSlabGradesBatch(cardIds),
    ]);
    return { cfg, byCard, slabsByCard, today };
  }

  /**
   * v1.44-graded-estimate (§4.38f / API_CONTRACT §2) — valida los DOS query params nuevos de la vitrina
   * ANTES de tocar la base (fail-closed, y el error no depende de si la feature está encendida):
   *  - `gradingHighlight` **solo acepta `"true"`**: un `false` «filtrando lo no destacado» sería una
   *    superficie comercial invertida que nadie pidió ⇒ `400 VALIDATION_ERROR`.
   *  - `sort=grading_showcase` **exige** el filtro ⇒ si no, `400 GRADING_SORT_REQUIRES_FILTER`: sin él,
   *    los grupos NO destacados irían a la cola del listado con clave de orden indefinida y la vitrina
   *    podría pintarlos al paginar.
   */
  private validateGradingQuery(q: { gradingHighlight?: string; sort?: string }): boolean {
    const onlyHighlighted = q.gradingHighlight !== undefined;
    if (onlyHighlighted && q.gradingHighlight !== 'true') {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'gradingHighlight only accepts "true"', {
        field: 'gradingHighlight',
        value: q.gradingHighlight,
        allowed: ['true'],
      });
    }
    if (q.sort === 'grading_showcase' && !onlyHighlighted) {
      throw BusinessException.badRequest(
        'GRADING_SORT_REQUIRES_FILTER',
        'sort=grading_showcase requires gradingHighlight=true',
        { field: 'sort' },
      );
    }
    return onlyHighlighted;
  }

  async listCards(q: {
    q?: string;
    setId?: string;
    rarity?: string;
    productType?: string;
    condition?: string;
    finish?: string;
    sealedSubtype?: string;
    minPriceCents?: number;
    maxPriceCents?: number;
    page: number;
    pageSize: number;
    sort?: string;
    /** v1.44 (§4.38f): vitrina «Joyas para gradear». Solo se acepta `"true"`. */
    gradingHighlight?: string;
    /** v1.116⟨ids⟩ (§IDS.5): idioma (§0-Q, `CardLanguage`) y «Cartas de liga y promos» (solo `"true"`). */
    language?: string;
    stamped?: string;
  }) {
    // v1.44: se valida ANTES de la query (un sort inválido no debe costar una lectura).
    const onlyHighlighted = this.validateGradingQuery(q);
    // `EQ-D1` (§0-Q punto 6): el ORDEN se valida contra su dominio declarado. Vacío/ausente ⇒ el
    // default `newest`; token fuera de dominio ⇒ `400` (antes clampaba a `newest` en silencio).
    // `grading_showcase` es del dominio; su requisito de filtro ya lo cribó `validateGradingQuery`.
    const sort = parseEnumFilter('sort', q.sort, CATALOG_CARDS_SORT_VALUES) ?? CATALOG_CARDS_SORT_DEFAULT;
    // Endpoint PÚBLICO: los filtros enum se validan contra la taxonomía real ANTES de
    // llegar a Prisma. Un valor inválido (p. ej. ?condition=LP, ?productType=foo) hoy
    // rompía con PrismaClientValidationError (500); ahora responde 400 VALIDATION_ERROR.
    //
    // P-89 — `if (q.X)` era el borde que fallaba §0-Q punto 1 fila 1: en JS **`' '` es truthy**, así
    // que un espacio entraba a validar y salía `400` donde la norma manda `200` sin filtrar (medido
    // por HTTP en los CUATRO ejes: `test/integration/catalog-enum-filters-empty.e2e-spec.ts`).
    // `parseEnumFilter` decide `ausente | vacío | token | basura` en un solo sitio. `echoValue`
    // conserva `details.value`, que este endpoint público ya publicaba.
    const extra: Prisma.InventoryItemWhereInput = {};
    const productType = parseEnumFilter('productType', q.productType, PRODUCT_TYPES, { echoValue: true });
    if (productType) extra.productType = productType;
    const condition = parseEnumFilter('condition', q.condition, RAW_CONDITIONS, { echoValue: true });
    if (condition) extra.rawCondition = condition;
    // v1.6-finish: filtro por acabado sobre InventoryItem.finish. Valor inválido → 400.
    const finish = parseEnumFilter('finish', q.finish, FINISHES, { echoValue: true });
    if (finish) extra.finish = finish;
    const sealedSubtype = parseEnumFilter('sealedSubtype', q.sealedSubtype, SEALED_SUBTYPES, { echoValue: true });
    if (sealedSubtype) extra.sealedSubtype = sealedSubtype;
    // v1.116⟨ids⟩ (§IDS.5): `language` y `stamped` (sin filtro, todo; 521).
    const language = parseEnumFilter('language', q.language, CARD_LANGUAGE_VALUES);
    if (language) extra.language = language;
    const stamped = parseEnumFilter('stamped', q.stamped, STAMPED_TRUE);
    if (stamped) extra.cardProductId = { in: await this.pricing.stampedProductIds() };
    const cardWhere: Prisma.CardWhereInput = {};
    // v1.33 (P-27, §4.31d): si `setId` es el PRINCIPAL de un master combinado, EXPANDE a
    // `setId IN partSetIds` (incluye el inventario publicado de todas las partes: cel25 + cel25c).
    // Aditivo: para un set normal el filtro es idéntico a hoy. La Regla de Compra se respeta —
    // `fetchSellable` sigue listando SOLO lo `sellable` (agrupar no publica cartas sin precio).
    if (q.setId) cardWhere.setId = await this.expandSetIdFilter(q.setId);
    if (q.rarity) cardWhere.rarity = q.rarity;
    if (q.q) {
      // §BUSCADOR-CARTAS: una sola función de búsqueda (nombre, número, clave de set).
      const qWhere = await buildCardSearchWhere(this.prisma, q.q, { legacy: 'name' });
      if (qWhere) cardWhere.AND = [qWhere];
    }
    if (Object.keys(cardWhere).length) extra.card = cardWhere;

    // H9 / SB-D5: la vista de SINGLES excluye el sellado (guardarraíl interino) — ver singlesPublishedWhere.
    const rows = await this.fetchSellable(this.singlesPublishedWhere(extra));

    // v1.44-graded-estimate (§4.38c): +1 query constante (0 si el dial está off o no hay raw).
    const grading = await this.loadGradingContext(rows);

    // v1.38-grouped-listings (P-30, §4.9a): AGRUPA en lectura por K=(cardId,productType,gradeKey,finish).
    // `total` = nº de GRUPOS (publicaciones únicas), no de piezas. Todo grupo emitido tiene stockCount≥1.
    let groups = this.buildGroups(rows, grading);

    // v1.44 (§4.38f) — VITRINA: subconjunto ordenado de Compra, no un endpoint aparte (mismo
    // `GroupedListingSummaryDTO` que la rejilla —tras D2 ése ES el DTO de la rejilla, no
    // `GroupedListingDTO`, que quedó para la ficha— ⇒ misma teja, misma cifra, cero drift). Con el dial
    // `off` ningún grupo trae `gradingHighlight` ⇒ `{ data: [], total: 0 }`, la señal de «no renderizar»
    // (criterio 101). No es un error: es la feature apagada.
    if (onlyHighlighted) groups = groups.filter((g) => g.summary.gradingHighlight != null);

    // Rango de precio sobre el precio EXHIBIDO del GRUPO (contrato §2): el mínimo del grupo (= el del
    // representante). En el caso normal todas las piezas comparten precio, así que equivale a filtrar por
    // pieza; ante un listPriceCents manual divergente, el grupo se conserva/descarta por su precio único.
    //
    // ⭐ **Desde D56 el filtro se evalúa sobre `P`, no sobre `L`, y es deliberado**: es el precio que
    // el comprador **ve y teclea** en el control de rango. Filtrar por `L` haría que una carta
    // exhibida en MX$116 desapareciera de «hasta MX$120», que es la clase de incoherencia que el
    // criterio 189 existe para cerrar. Enrutado al arquitecto en `docs/BACKEND_NOTES.md` (el
    // contrato no lo enuncia); el **orden** no cambia porque `P` es monótono en `L`.
    if (q.minPriceCents != null) groups = groups.filter((g) => g.displayPriceCents >= q.minPriceCents!);
    if (q.maxPriceCents != null) groups = groups.filter((g) => g.displayPriceCents <= q.maxPriceCents!);

    if (sort === 'price_asc') groups.sort((a, b) => a.listPriceCents - b.listPriceCents);
    else if (sort === 'price_desc') groups.sort((a, b) => b.listPriceCents - a.listPriceCents);
    else if (sort === 'grading_showcase') {
      // v1.44 (§4.38f) — nombre deliberadamente NEUTRO: no nombra el criterio, así que ajustar la
      // política comercial es un cambio server-side con CERO impacto en contrato y cliente. Criterio
      // vigente: mayor GANANCIA NETA SOBRE PSA 9 (el escenario realista, no el optimista), con desempate
      // DETERMINISTA para que la paginación no baile: neta desc → PSA 10 desc → representante asc.
      // Ninguna de esas claves viaja al cliente.
      groups.sort((a, b) => {
        const an = a.highlightResult?.netUpsidePsa9MxnCents ?? 0;
        const bn = b.highlightResult?.netUpsidePsa9MxnCents ?? 0;
        if (an !== bn) return bn - an;
        const a10 = a.highlightResult?.psa10MxnCents ?? 0;
        const b10 = b.highlightResult?.psa10MxnCents ?? 0;
        if (a10 !== b10) return b10 - a10;
        return a.dto.representativeInventoryItemId.localeCompare(b.dto.representativeInventoryItemId);
      });
    } else groups.sort((a, b) => b.newestAt - a.newestAt); // 'newest' (default): pieza más nueva del grupo.

    const total = groups.length;
    const start = (q.page - 1) * q.pageSize;
    // v2.1.9 (D2): la REJILLA emite `GroupedListingSummaryDTO` — sin `priceBasis` ni `referenceValue`.
    const data = groups.slice(start, start + q.pageSize).map((g) => g.summary);
    return { data, page: q.page, pageSize: q.pageSize, total };
  }

  /**
   * v1.113⟨portada⟩ (API_CONTRACT §DYN.2.3) — los CANDIDATOS de Destacadas: grupos vendibles de la rejilla (K, §4.9a) de
   * piezas `raw|graded` de plataforma con precio (⛔ sin sellado: lo quita `singlesPublishedWhere`; los accesorios no son
   * `InventoryItem`), con su `P` del
   * día (antes de M-94, el `P` vivo: el mismo cuerpo que la rejilla) y `firstListedAt` del grupo = MIN de sus piezas VIVAS
   * (ARCHITECTURE §4.DYN (c): un grupo con una pieza vieja no «llega»; una pieza sin fecha cuenta como vieja).
   */
  async featuredCandidates(): Promise<FeaturedCandidate[]> {
    // v1.116⟨ids⟩: Destacadas sigue llaveada por K de hoy (`featuredKeyOf`) ⇒ solo (inglés, sin liga).
    const rows = (await this.fetchSellable(this.singlesPublishedWhere())).filter((r) => isDefaultVersion(r.version));
    const firstByKey = new Map<string, Date | null>();
    for (const r of rows) {
      const k = this.lookupKeysOf(r.item);
      if (!k) continue;
      const at = r.item.firstListedAt ?? null;
      if (!firstByKey.has(k.variantKey)) firstByKey.set(k.variantKey, at);
      else {
        const prev = firstByKey.get(k.variantKey) ?? null;
        firstByKey.set(k.variantKey, prev == null || at == null ? null : at < prev ? at : prev);
      }
    }
    return this.buildGroups(rows, null).map((g) => {
      const key = {
        cardId: g.dto.card.id,
        productType: g.dto.productType as ProductType,
        gradeKey: g.dto.gradeKey,
        finish: g.dto.finish,
      };
      // TL-DYN-2: la MISMA llave con que se agrupó (`g.variantKey`), no una re-derivada del DTO.
      return { ...key, priceCents: g.displayPriceCents, firstListedAt: firstByKey.get(g.variantKey) ?? null };
    });
  }

  /**
   * v1.113⟨portada⟩ (§DYN.2.2) — el render de las llaves de una selección: `fetchSellable` ACOTADO a sus `cardId` + contexto
   * del gancho + `buildGroups` (el mismo `GroupedListingSummaryDTO` de la rejilla: burbuja y nota al pie iguales, 928).
   * Coste constante respecto del inventario. Devuelve SOLO los grupos vivos, por `featuredKeyOf`.
   */
  async featuredGroups(keys: readonly FeaturedKey[]): Promise<Map<string, GroupedListingSummaryDTO>> {
    const out = new Map<string, GroupedListingSummaryDTO>();
    const cardIds = [...new Set(keys.map((k) => k.cardId))];
    if (cardIds.length === 0) return out;
    const wanted = new Set(keys.map(featuredKeyOf));
    const rows = (await this.fetchSellable(this.singlesPublishedWhere({ cardId: { in: cardIds } }))).filter((r) => isDefaultVersion(r.version));
    const grading = await this.loadGradingContext(rows);
    for (const g of this.buildGroups(rows, grading)) {
      // TL-DYN-2: la llave con que se agrupó; `featuredKeyOf` es el mismo `variantKey`, así que casa con la selección guardada.
      if (wanted.has(g.variantKey)) out.set(g.variantKey, g.summary);
    }
    return out;
  }

  /**
   * v1.1 — Facetas dinámicas de "Compra" calculadas SOBRE el inventario publicado y
   * comprable (no el catálogo completo). API_CONTRACT §catalog/facets.
   */
  async facets() {
    const rows = await this.fetchSellable(this.publishedWhere());

    const rarities = [...new Set(rows.map((r) => r.item.card.rarity).filter((x): x is string => Boolean(x)))];
    const productTypes = [...new Set(rows.map((r) => r.item.productType))];
    // v1.6-finish: distinct de InventoryItem.finish sobre el inventario publicado (filtro de acabado).
    const finishes = [...new Set(rows.map((r) => r.item.finish))];
    const sealedSubtypes = [
      ...new Set(rows.map((r) => r.item.sealedSubtype).filter((x): x is NonNullable<typeof x> => Boolean(x))),
    ];

    const setMap = new Map<
      string,
      { id: string; externalId: string; name: string; series: string | null; releaseDate: string | null; year: number | null }
    >();
    for (const { item } of rows) {
      const s = item.card.set;
      if (s && !setMap.has(s.id)) {
        setMap.set(s.id, {
          id: s.id,
          externalId: s.externalId,
          name: s.name,
          series: s.series ?? null,
          releaseDate: s.releaseDate ?? null,
          year: yearFromReleaseDate(s.releaseDate),
        });
      }
    }
    // v1.33 (P-27, §4.31d): pliega el subset en su principal (Celebrations una vez) + `partSetIds?`.
    const folded = await this.foldStorefrontSets([...setMap.values()]);
    const sets = folded
      .map((s) => ({
        id: s.id,
        name: s.name,
        releaseDate: s.releaseDate,
        year: s.year,
        ...(s.partSetIds ? { partSetIds: s.partSetIds } : {}),
      }))
      .sort((a, b) => (b.year ?? 0) - (a.year ?? 0));

    // ⭐ La faceta de precio es lo que el comprador ve en el control de rango ⇒ **`P`**, coherente
    // con el filtro `minPriceCents`/`maxPriceCents` de arriba.
    const prices = rows.map((r) => r.dto.displayPriceCents ?? 0);
    // v1.116.2⟨ids⟩ (§IDS.5, IDS-B21): `languages` = idiomas presentes en lo vendible (orden `en`, `es`); `stamped` = hay alguna
    // pieza de liga a la venta. Sin conteos.
    const present = new Set(rows.map((r) => r.version.language));
    const languages = CARD_LANGUAGE_VALUES.filter((l) => present.has(l));
    const stampedFacet = rows.some((r) => r.version.stamp != null);
    return {
      languages,
      stamped: stampedFacet,
      rarities,
      sets,
      productTypes,
      sealedSubtypes,
      finishes,
      price: {
        minCents: prices.length ? Math.min(...prices) : 0,
        maxCents: prices.length ? Math.max(...prices) : 0,
        currency: 'MXN' as const,
      },
    };
  }

  /**
   * QA-PRM-PEND — ¿la versión BASE (inglés, sin sello, raw NM) de la carta está en `PRICE_PENDING` en TODOS sus acabados?
   * Pieza HIPOTÉTICA (no se persiste) por la misma decisión de venta que `salesFor`: con o sin stock, publicada o no.
   * Un acabado con precio ⇒ la carta se puede vender ⇒ `false` (agotada). Solo un booleano: ningún precio ni costo sale.
   */
  private async baseVersionPending(card: Card & { set?: CardSet | null }): Promise<boolean> {
    const finishes = card.availableFinishes?.length ? card.availableFinishes : (['normal'] as Finish[]);
    const hypos = finishes.map((finish) =>
      hypotheticalRawSaleItem({ id: `pending-probe:${finish}`, folio: 'PROBE', card, finish, language: 'en', cardProductId: null }),
    );
    try {
      const dials = await this.ivaDialsOf();
      const batch = await this.decider.loadBatch(hypos);
      const sales = await liveSalesFor(this.decider, hypos, dials, batch);
      return hypos.every((h) => sales.get(h.id)?.kind === 'pending');
    } catch (e) {
      // §EVIDENCIA-L3 R8 (A45): si no se puede calcular, `false`; la ficha responde `200` sin ofrecer nada, nunca `500`.
      this.logger.warn(`catalog: no se pudo calcular pricePending de la carta ${card.id}: ${errorTag(e)}`);
      return false;
    }
  }

  async getCard(cardId: string): Promise<GroupedListingDetailResponse> {
    const card = await this.prisma.card.findUnique({
      where: { id: cardId },
      include: { set: true },
    });
    if (!card) throw BusinessException.notFound();
    // H9 / SB-D5: la ficha del single excluye el sellado (P-35 lo ancla a esta carta) — guardarraíl interino.
    const pending = { count: 0 };
    const rows = await this.fetchSellable(this.singlesPublishedWhere({ cardId }), pending);
    // v1.22-2 / N-15 (§4.22a-6): displayFinishes de la ficha usa los acabados priceados de la carta.
    const pricedByCard = await this.pricing.getPricedRawFinishesBatch([cardId]);
    // v1.44-graded-estimate (§4.38c): +1 query constante (batch de UN cardId; 0 si el dial está off).
    const grading = await this.loadGradingContext(rows);
    // v1.38-grouped-listings (P-30, §4.9a): `listings` = publicaciones AGRUPADAS (una por
    // (productType,gradeKey,finish) con stockCount≥1), cheapest-first — es la grilla de la ficha.
    const built = this.buildGroups(rows, grading)
      // Orden por `L` (ver `buildGroups`): mismo resultado que por `P` y sin depender del redondeo.
      .sort((a, b) => a.listPriceCents - b.listPriceCents);
    const listings = built.map((g) => g.dto);
    // v1.116⟨ids⟩ (§IDS.5, D-IDS-O): las burbujas de la ficha, del servidor (orden, claves y agotadas omitidas).
    const versions = versionOptionsOf(built.filter((g) => g.dto.productType === 'raw'));
    // `units` = TODAS las piezas vendibles POR-PIEZA (cheapest-first) para el add-to-cart por
    // inventoryItemId (el carrito sigue por-pieza, §4-G) y para exponer el certNumber de cada slab.
    const units = [...rows]
      .sort((a, b) => a.listPriceCents - b.listPriceCents)
      .map((r) => r.dto);

    // v1.44-graded-estimate (§4.38-0/e, API_CONTRACT §2) — FICHA: `gradedEstimates` a nivel de CARTA y
    // **SIN gatear** (informar ≠ promover). Se emite siempre que haya dato FRESCO, aunque el gate de
    // curaduría NO se cumpla y la carta no salga destacada en Compra ni en el home: eso es exactamente
    // lo buscado, no una inconsistencia. Los grados son INDEPENDIENTES (PSA 10 sin PSA 9 ⇒ un elemento).
    // NUNCA aparece sin grupos RAW publicados (una gradeada o un sellado jamás lo traen, criterio 105).
    // v1.44 R2: la ausencia de grupos raw publicados se resuelve con una GUARDA EXPLÍCITA, no pasando
    // un `productType` falso a la pura. Inyectar `'graded'` como centinela funcionaba (el criterio 105
    // hace que la pura devuelva `[]`), pero MENTÍA en un parámetro de dominio: una carta sin grupos raw
    // publicados no es «graded», y en una función cuyo criterio es «graded y sealed NUNCA» ese atajo es
    // justo el que el siguiente lector «arregla» y rompe.
    const hasPublishedRawGroup = listings.some((l) => l.productType === 'raw');
    // PSA-ACABADO: se selecciona POR ACABADO (cada acabado lee solo su cifra) y cada entrada lleva su `finish`.
    const cardEstimates = grading?.byCard.get(cardId) ?? [];
    const gradedEstimates =
      grading && hasPublishedRawGroup
        ? orderFinishes(cardEstimates.map((e) => e.finish)).flatMap((fin) =>
            selectGradedEstimates<GradedEstimateRef>({
              productType: 'raw',
              // AUTO-D: las AUTOMATICAS fuera de cota dura (contra el raw de ESTE acabado) quedan en cuarentena.
              estimates: (() => {
                const ofFinish = cardEstimates.filter((e) => e.finish === fin);
                // Cota contra el raw NM, INGLES, del MISMO acabado, sin sello ni liga (PSA_ACABADO): nunca el grupo mas barato si es
                // espanol, de liga o de otro acabado. Sin ese grupo ⇒ sin raw ⇒ no se evalua la cota ×raw.
                const rawG = rawNmDefaultGroupFor(built, fin);
                const q = quarantinedGrades({
                  estimates: ofFinish,
                  rawSalePriceCents: rawG.listPriceCents,
                  maxRawMultiple: grading.cfg.maxRawMultiple,
                  maxRawMultipleInvalid: grading.cfg.maxRawMultipleInvalid,
                });
                return ofFinish.filter((e) => !q.has(e.gradeValue));
              })(),
              // v1.50.2 (INV-D): un grado con slab PUBLICADO se OMITE también en la ficha — ahí esa fila
              // no es un estimado, es el precio real de una pieza que ya se lista con su propio precio.
              // (Es lo ÚNICO que la ficha suprime; la coherencia de MAGNITUD sí la informa, §4.38k.3.)
              publishedSlabGrades: grading.slabsByCard.get(cardId) ?? [],
              today: grading.today,
              cfg: grading.cfg,
            }).map(toGradedEstimateDTO),
          )
        : [];

    return {
      card: toCardDTO(card, pricedByCard.get(cardId)),
      listings,
      units,
      versions,
      // ⭐ v1.96⟨mkt-tienda⟩ (§MKT.A): la fecha en que ESTE render resolvió el precio (CDMX) y la imagen
      // absoluta para og. La grande (`imageLargeUrl`) antes que la pequeña; `null` ⇒ front omite og:image.
      pricedAsOf: toMexicoCityDateKey(new Date()),
      ogImageUrl: absoluteOgImageUrl(card.imageLargeUrl, card.imageSmallUrl),
      pricePending: rows.length === 0 && (pending.count > 0 || (await this.baseVersionPending(card))),
      // Sin ningún grado que exponer ⇒ el campo se OMITE (nunca `[]`): el front no pinta NADA — ni
      // contenedor, ni skeleton, ni «—», ni $0, ni «pendiente» (criterio 102).
      ...(gradedEstimates.length > 0 ? { gradedEstimates } : {}),
    };
  }

  /**
   * ⭐ v1.96⟨mkt-tienda⟩ (§MKT.B / §13.3, E/SEO) — entradas de SINGLES para el sitemap: **una por CARTA a la
   * venta** (⛔ no por pieza). Reusa `fetchSellable(singlesPublishedWhere)` — la MISMA definición de «a la venta»
   * que la ficha y Compra (publicado de plataforma ∧ vendible ∧ precio resuelto): el sitemap jamás lista algo
   * que la tienda no vende. El `id` es el `cardId` (la ruta pública `/es/catalog/<cardId>`).
   *
   * `lastmod` = `max(updatedAt)` de las piezas vendibles de esa carta. ⚠️ MEDIDO: no existe un timestamp
   * por-ítem del «último cambio de PRECIO» (el precio se deriva de la curva/diales GLOBALES, sin sello por
   * pieza); `updatedAt` del `InventoryItem` (bump en cualquier cambio de la fila) es el mejor disponible y
   * honesto — ⛔ no se inventa un lastmod. Declarado en BACKEND_NOTES.
   */
  async sitemapCardEntries(): Promise<SitemapItem[]> {
    return this.sitemapFromRows(await this.fetchSellable(this.singlesPublishedWhere({})));
  }

  private sitemapFromRows(rows: SellableRow[]): SitemapItem[] {
    const lastmodByCard = new Map<string, number>();
    for (const r of rows) {
      const ts = r.item.updatedAt.getTime();
      const prev = lastmodByCard.get(r.item.cardId);
      if (prev == null || ts > prev) lastmodByCard.set(r.item.cardId, ts);
    }
    return [...lastmodByCard.entries()].map(([id, ts]) => ({
      type: 'card' as const,
      id,
      lastmod: new Date(ts).toISOString(),
    }));
  }

  /**
   * §GSHOP.B / paridad feed = sitemap = vendible: UNA lectura de «a la venta» (`fetchSellable`) de la que salen, juntos, las
   * entradas del sitemap y las filas del feed de Merchant de SINGLES (misma foto, mismo instante, mismo precio).
   */
  async publicCardSnapshot(): Promise<{ sitemap: SitemapItem[]; feedRows: MerchantFeedRaw[] }> {
    const rows = await this.fetchSellable(this.singlesPublishedWhere({}));
    return { sitemap: this.sitemapFromRows(rows), feedRows: this.feedRowsFromRows(rows) };
  }

  /**
   * §GSHOP.B — insumos del feed de Google Merchant Center para SINGLES: **una fila por CARTA a la venta**, con la MISMA
   * consulta y regla de «vendible» que el sitemap (`fetchSellable(singlesPublishedWhere)`). Precio = el de la oferta
   * destacada de la ficha (`cheapestListing`: la publicación agrupada más barata ⇒ `displayPriceCents` del `ListingDTO`,
   * el que ve el cliente, con comisión; ⛔ no se deriva nada aquí). Una pieza `graded` sin identidad de slab no forma
   * publicación en la ficha (`buildGroups`/`lookupKeysOf`) ⇒ tampoco entra al feed. Solo display: nada de `L`, folios,
   * dueños ni inventario de clientes sale de aquí.
   */
  async merchantFeedCardRows(): Promise<MerchantFeedRaw[]> {
    return this.feedRowsFromRows(await this.fetchSellable(this.singlesPublishedWhere({})));
  }

  private feedRowsFromRows(rows: SellableRow[]): MerchantFeedRaw[] {
    const best = new Map<string, SellableRow>();
    for (const r of rows) {
      if (this.lookupKeysOf(r.item) == null) continue;
      if (r.dto.displayPriceCents == null) continue;
      const prev = best.get(r.item.cardId);
      if (!prev || r.dto.displayPriceCents < (prev.dto.displayPriceCents as number)) best.set(r.item.cardId, r);
    }
    return [...best.entries()].map(([cardId, r]) => {
      // `CardDTO` (la proyección pública de la ficha, `toCardDTO`): es una CARTA single (`singlesPublishedWhere` excluye el sellado).
      const dto = toCardDTO(r.item.card);
      const setName = dto.setName ?? '';
      return {
        kind: 'card' as const,
        refId: cardId,
        title: [dto.name, dto.number, setName, 'Carta Pokémon'].filter((x) => x).join(' · '),
        description:
          `Carta Pokémon TCG ${dto.name}${setName ? ` de ${setName}` : ''}, número ${dto.number}` +
          `${dto.rarity ? `, rareza ${dto.rarity}` : ''}. Venta en TCG HUNT con envío a todo México.`,
        imageUrl: absoluteOgImageUrl(dto.imageLargeUrl, dto.imageSmallUrl),
        priceCents: r.dto.displayPriceCents ?? null,
      };
    });
  }

  /**
   * §DECKS-NOMBRE.11 — LECTURA de cartas por nombre literal (`Card.name IN (...)`), UNA consulta para todos los decks.
   * Solo catálogo: no toca inventario ni precio. La igualdad por nombre normalizado y las guardas las decide `decks-meta`
   * (función pura) sobre estas filas.
   */
  async findCardsByNames(names: string[]) {
    const uniq = [...new Set(names)].filter((n) => !!n);
    if (uniq.length === 0) return [];
    return this.prisma.card.findMany({
      where: { name: { in: uniq }, supertype: { in: ['Trainer', 'Energy'] } },
      select: {
        id: true,
        name: true,
        number: true,
        supertype: true,
        subtypes: true,
        set: { select: { ptcgoCode: true, name: true } },
      },
    });
  }

  /**
   * DECKS-META §3.4 (Fase 1) — **piezas RAW NM vendibles por carta, EN LOTE, cheapest-first.**
   *
   * REUSA `fetchSellable` (mismo `where` de publicación, mismo precio con IVA `P`, misma resolución
   * de comprabilidad) — NO reinventa ni el precio ni la disponibilidad (regla dura del dueño / §3.4).
   * Es el eje que consume `decks-meta` para armar la disponibilidad por línea (`availableQty`,
   * `unitPriceMxnCents`, `unitInventoryItemIds`) SIN abrir la ficha carta por carta (sin N+1).
   *
   * ⛔ **Devuelve una PROYECCIÓN NEUTRA `DeckMetaUnitDTO { inventoryItemId, priceMxnCents }`, no el
   * `ListingDTO`.** Así el token `displayPriceCents` (la derivación de `P`) NO sale de este módulo:
   * `decks-meta` CONSUME el precio ya hecho bajo un nombre neutral y jamás lo deriva — el censo
   * money-safe `iva-derivacion-cableada` (§M10-IVA.9.f) sigue acotado a este fichero.
   *
   * Sólo **raw NM**: una carta de deck jugable es una pieza suelta Near Mint (M8 / `PROJECT.md §H`);
   * las graduadas y el sellado NO son «un ejemplar jugable». Ordenado por `L` ascendente (cheapest-
   * first, mismo orden que `units[]` de la ficha); una carta sin stock no aparece en el `Map`.
   */
  async getSellableRawUnitsByCardIds(cardIds: string[]): Promise<Map<string, DeckMetaUnitDTO[]>> {
    const out = new Map<string, DeckMetaUnitDTO[]>();
    const ids = [...new Set(cardIds)].filter((id): id is string => !!id);
    if (ids.length === 0) return out;
    const rows = await this.fetchSellable(this.singlesPublishedWhere({ cardId: { in: ids } }));
    // raw NM únicamente (la condición de compra/venta es siempre NM, ACCEPTED_RAW_CONDITIONS).
    // Orden por `L` (cheapest-first, igual que `units[]`): `SellableRow` ya trae `listPriceCents`.
    const rawNm = rows
      .filter(
        (r) =>
          r.item.productType === 'raw' &&
          r.item.rawCondition != null &&
          RAW_CONDITIONS.includes(r.item.rawCondition),
      )
      // 💰 v1.116⟨ids⟩ (API_CONTRACT §IDS.6, D-IDS-I): SURTIDO — primero sin liga (inglés o español) por precio ascendente
      // (empate: `en` antes que `es`, luego `folio`); después las de liga, mismo orden. Una de liga solo entra si no alcanzan
      // las sin liga (el que corta es `decks-meta`, tomando las primeras `availableQty`).
      .sort(deckAssortmentOrder);
    for (const r of rawNm) {
      const arr = out.get(r.item.cardId) ?? [];
      // `priceMxnCents` = `P` (con IVA), la MISMA cifra que la ficha exhibe. Se copia bajo nombre
      // neutral; la derivación vive sólo en `toListingRow` (arriba), no aquí ni en `decks-meta`.
      arr.push({ inventoryItemId: r.dto.inventoryItemId, priceMxnCents: r.dto.displayPriceCents ?? null, version: r.dto.version, folio: r.item.folio });
      out.set(r.item.cardId, arr);
    }
    return out;
  }

  /**
   * v1.44-graded-estimate (§4.38d, API_CONTRACT §M2) — DIAGNÓSTICO DE CURADURÍA
   * (`GET /admin/pricing/graded-estimates/preview?cardId=`, `super_admin`, read-only): responde
   * «¿por qué esta carta no está destacada?». Es el ÚNICO lugar donde los insumos del gate se exponen —
   * al ADMIN, jamás al cliente — y su existencia es lo que permite que el DTO público sea tan chico.
   *
   * Una entrada **por grupo raw publicado** (la misma `K` de `GroupedListingDTO`). `groups: []` = la
   * carta no tiene ningún grupo raw publicado (NO es un error). Money-safe: todo monto no resoluble es
   * `null`, **nunca `0`**. No escribe nada y no toca dinero.
   *
   * A diferencia del storefront, el batch se lee **aunque el dial esté `off`** (si no, el diagnóstico
   * sería inútil justo en el estado por defecto): el gate devuelve `FEATURE_OFF` y todos los montos que
   * dependen del escalón quedan en `null`.
   */
  async gradedEstimatePreview(cardId: string) {
    const card = await this.prisma.card.findUnique({ where: { id: cardId }, select: { id: true } });
    if (!card) throw BusinessException.notFound();
    // Config COMPLETA (no la abreviada del storefront): el editor de M2 necesita ver los escalones y
    // los umbrales aunque el interruptor maestro esté apagado.
    const cfg = await this.pricing.loadGradedEstimateConfigForAdmin();
    const rows = await this.fetchSellable(this.singlesPublishedWhere({ cardId }));
    const previewToday = businessDateCdmx();
    const [estimatesByCard, slabsByCard] = await Promise.all([
      // v1.50.3 (§4.38m) + v1.50.3-c (QA): el diagnóstico resuelve con la MISMA regla que el storefront
      // —lo rancio se descarta ANTES de `pickBestRef`, así que donde hay dato fresco el operador ve
      // exactamente lo que ve la ficha—, y ADEMÁS ve las filas que ese descarte se llevó, pero **solo
      // donde no quedó ninguna fresca**. Sin esto, «tu cifra de 40 días expiró» se reportaba como
      // `NO_PSA10` + `capturedDate: null`, o sea «nunca la capturaste»: dos problemas con remedios
      // OPUESTOS (refrescar vs. capturar) fundidos en un mismo veredicto, y `STALE` —normado en §M2—
      // convertido en código muerto. La divergencia con la ficha viene siempre etiquetada `STALE`.
      this.pricing.getGradedEstimatesBatch([cardId], cfg, previewToday, {
        includeStaleForDiagnostics: true,
      }),
      this.pricing.getPublishedSlabGradesBatch([cardId]),
    ]);
    const estimates = estimatesByCard.get(cardId) ?? [];
    // v1.50.2 (INV-D): viaja al DTO del preview para que el operador vea POR QUÉ un grado desapareció
    // sin tener que leer la BD — la fila existe, pero es dinero de un slab, no un estimado.
    const publishedSlabGrades = slabsByCard.get(cardId) ?? [];
    const today = previewToday;
    const groups = this.buildGroups(rows)
      .filter((g) => g.dto.productType === 'raw')
      .sort((a, b) => a.listPriceCents - b.listPriceCents)
      .map((g) => {
        const r: GradingHighlightResult<GradedEstimateRef> = evaluateGradingHighlight<GradedEstimateRef>({
          productType: 'raw',
          // ⚠️ `L`, ⛔ no `P`: el gate compara contra estimados de MERCADO (sin IVA). Ver `buildGroups`.
          rawSalePriceCents: g.listPriceCents,
          // PSA-ACABADO: estimado y raw del MISMO acabado.
          estimates: estimates.filter((e) => e.finish === g.dto.finish),
          publishedSlabGrades,
          today,
          cfg,
        });
        return {
          representativeInventoryItemId: g.dto.representativeInventoryItemId,
          finish: g.dto.finish,
          // ⭐ Superficie **ADMIN**: aquí `salePriceCents` **sigue siendo `L`** y ⛔ no se renombra.
          // `PROJECT §Q.5`: *«el admin NO se convierte en superficie solo-con-IVA»* — es donde se
          // toma la decisión de margen, y el margen es `L`.
          salePriceCents: g.listPriceCents,
          psa10MxnCents: r.psa10MxnCents,
          psa9MxnCents: r.psa9MxnCents,
          capturedDate: r.capturedDate,
          stale: r.stale,
          // v1.50.3-c (§4.38n.2-bis): el ORIGEN de esa misma fila. Sin él, `STALE` no dice si el
          // remedio es «recapturar» (manual) o «mirar el ingest» (automática).
          isManual: r.isManual,
          // v1.50.3-f (M-43, §4.38l.4.4B): la NATURALEZA de esa MISMA fila. Distingue «esta cifra es un
          // estimado que puedo recapturar o borrar» de «esta cifra es DINERO de una pieza real, no la
          // toques»: el gancho MUESTRA las filas `market` de cartas sin slab de ese grado, pero el
          // `DELETE` del gancho no se las lleva (§4.38l.4.5). Sin este campo, el diagnóstico invita a
          // borrar filas de mercado.
          refKind: r.refKind,
          gradingCostTier: r.gradingCostTier,
          gradingCostMxnCents: r.gradingCostMxnCents,
          thresholdMxnCents: r.thresholdMxnCents,
          netUpsidePsa9MxnCents: r.netUpsidePsa9MxnCents,
          // v1.50.2 — los dos campos nuevos del contrato: la cota SUPERIOR efectiva contra la que se
          // comparó (`salePriceCents × maxRawMultiple`) y los grados con slab publicado (INV-D). Sin
          // ellos, `ABOVE_MAX_MULTIPLE` y `SLAB_PUBLISHED` serían veredictos sin evidencia.
          maxAllowedPsa10MxnCents: r.maxAllowedPsa10MxnCents,
          publishedSlabGrades,
          eligible: r.eligible,
          ...(r.reason ? { reason: r.reason } : {}),
          // v1.50.3-e (§4.38n.2-ter): TODAS las condiciones detectadas, no solo la primera. `reason`
          // sigue siendo el primer bloqueante —la pregunta «¿por qué no se promociona?»—; `reasons`
          // contesta «¿qué le pasa a esta carta?», que es la que el operador trae y que un ESCALAR no
          // puede responder: una carta puede fallar varias condiciones a la vez.
          reasons: r.reasons,
        };
      });
    // `config` = la config EFECTIVA (la misma que usa el resolver, ya saneada fail-closed): si el admin
    // ve `gradingCostTiers: []` aquí, eso ES la explicación de por qué nada se destaca. Se PROYECTA al
    // DTO del contrato: los flags internos de GU-A8 no viajan (cuando apagan algo, el admin lo ve en el
    // `reason: FEATURE_OFF` de cada grupo y en el `warn` del servidor, §4.38d › Observabilidad).
    return {
      cardId,
      enabled: cfg.enabled,
      config: toAdminGradedEstimateConfigDTO(cfg),
      groups,
    };
  }

  /**
   * v1.50.3 (§4.38n, API_CONTRACT §M2) — **LISTA DE REVISIÓN** del back-office
   * (`GET /admin/pricing/graded-estimates/review`, `super_admin`, read-only, paginada).
   *
   * ## Por qué existe (es el criterio 111(e), y era una deuda)
   * §4.38(k.3) decidió **no ocultar** en la ficha la cifra que falla la coherencia de magnitud, y esa
   * decisión se justificó **precisamente** por esta contrapartida: *«si decidimos seguir mostrándola,
   * alguien tiene que enterarse»* (§O.7, con esas palabras). Sin lista, (k.3) dejaba de ser
   * «visible-y-corregible» y pasaba a ser «visible-y-nadie-la-corrige» — que es **peor que ocultarla**:
   * publicamos el número malo **y** perdemos la señal. Las dos mitades se sostienen juntas.
   *
   * `preview` responde «¿por qué **esta** carta no está destacada?» y exige `cardId`: solo contesta si
   * **ya sospechabas**. Esto responde **«¿de qué cartas debo sospechar?»**, que es la pregunta que nadie
   * podía hacer. **Mismo cálculo, misma pura, mismos `reason`** — lo que cambia es la dirección.
   *
   * ## Las cuatro decisiones no obvias
   *
   * 1. **Conjunto motor = las cartas que TIENEN fila de estimado**, no el catálogo. Es pequeño y
   *    acotado por diseño (fase 1: curación a mano; fase 2: `ingestMaxCardsPerRun` por corrida). **Sin
   *    ese recorte esto sería un barrido de catálogo y no debería existir.**
   * 2. **Coste CONSTANTE en queries** (1 config + 1 `distinct cardId` + 1 batch de estimados + 1 lote
   *    de piezas publicadas + 1 batch de slabs): jamás una query por carta ni por grupo, misma regla
   *    que §4.38(c).
   * 3. **Funciona con la feature APAGADA**, y `FEATURE_OFF` **nunca se emite**. El dial arranca en `off`
   *    para poder **limpiar antes** de encender la afirmación comercial; una lista que solo funcionara
   *    encendida obligaría a **publicar las cifras malas para poder descubrirlas** — el orden exacto al
   *    revés. Por eso se evalúa con una config forzada a `highlightEnabled` (ver abajo).
   * 4. **«Apagada» ≠ «corrupta».** El dial `off` es una decisión y se tolera; una clave **presente pero
   *    inválida** es intención perdida ⇒ **`409 GRADED_CONFIG_INVALID`** nombrando la clave, en vez de
   *    evaluar contra un umbral basura. Una lista calculada con un umbral corrupto marcaría (o dejaría
   *    de marcar) cartas por una razón que no es la que el operador cree, justo en la superficie que
   *    existe para que el operador **confíe** en lo que ve.
   *
   * **No escribe nada, no corrige, no descarta y no silencia.** «Marcar como revisada» exigiría estado
   * persistido ⇒ DDL ⇒ **fuera de alcance de v1.50.3** (§4.38n.4), declarado para que no se cuele.
   */
  async gradedEstimateReview(params: {
    reasons?: HighlightReason[];
    page: number;
    pageSize: number;
  }): Promise<GradedEstimateReviewResponse> {
    const cfg = await this.pricing.loadGradedEstimateConfigForAdmin();

    // (4) `AUSENTE ≠ INVÁLIDA`. Solo interesa la corrupción de las claves de las que depende LA
    // COHERENCIA. Las cotas inferior y de orden de grados no dependen de ninguna clave (son invariantes
    // de producto), pero NO se sirve un resultado parcial haciéndolo pasar por completo — mismo motivo
    // que `truncated`.
    if (cfg.maxRawMultipleInvalid) {
      throw BusinessException.conflict(
        'GRADED_CONFIG_INVALID',
        'La lista de revisión no puede calcularse: `graded_estimate_max_raw_multiple` está PRESENTE ' +
          'pero es INVÁLIDA, y la cota superior de coherencia depende de ella. Evaluar con un umbral ' +
          'basura marcaría (o dejaría de marcar) cartas por una razón que no es la que crees. ' +
          'Corrígela con PUT /admin/pricing/graded-estimates.',
        { key: SettingKey.GRADED_ESTIMATE_MAX_RAW_MULTIPLE },
      );
    }

    const reasons = params.reasons ?? [...GRADED_REVIEW_DEFAULT_REASONS];

    // (1) CONJUNTO MOTOR: `distinct cardId` de las filas de estimado. `take` = la cota + 1, para poder
    // DISTINGUIR «justo en el límite» de «se pasó» sin una segunda query de conteo.
    // MONEY-REF-EXEMPT: conjunto motor de `/review` (diagnóstico admin-only, §4.38l.4.4B). Tiene que
    // poder listar la COEXISTENCIA de las dos naturalezas: el `refKind` por fila es justamente lo que
    // impide que el operador borre una cifra que es el precio de una pieza física viva.
    const withEstimates = await this.prisma.priceReference.findMany({
      where: {
        productType: 'graded',
        gradeKey: { in: [...GRADED_ESTIMATE_GRADE_KEYS] },
        // PSA-ACABADO: cualquier acabado (el estimado es por acabado).
        cardProductId: null,
      },
      select: { cardId: true },
      distinct: ['cardId'],
      orderBy: { cardId: 'asc' },
      take: GRADED_REVIEW_MAX_SCAN + 1,
    });
    const truncated = withEstimates.length > GRADED_REVIEW_MAX_SCAN;
    const cardIds = withEstimates.slice(0, GRADED_REVIEW_MAX_SCAN).map((r) => r.cardId);
    // PSA-ACABADO: resumen — cartas cuyo ultimo escaneo termino `no_finish_split` (sin estimado por falta de separacion).
    const noFinishSplit = await this.prisma.gradedEstimateCardScan.count({ where: { lastOutcome: 'no_finish_split' } });
    const empty: GradedEstimateReviewResponse = {
      noFinishSplit,
      quarantinedCount: 0,
      data: [],
      page: params.page,
      pageSize: params.pageSize,
      total: 0,
      enabled: cfg.enabled,
      scannedCards: cardIds.length,
      truncated,
    };
    if (cardIds.length === 0) return empty;

    // (2) COSTE CONSTANTE: el lote de piezas publicadas de ESAS cartas + los dos batches, todos fuera
    // de cualquier bucle. `fetchSellable` resuelve el precio de venta con la curva vigente, que es
    // contra lo que se comparan las cotas — leerlo de otro sitio sería una segunda verdad del precio.
    const today = businessDateCdmx();
    const rows = await this.fetchSellable(this.singlesPublishedWhere({ cardId: { in: cardIds } }));
    const [estimatesByCard, slabsByCard] = await Promise.all([
      // v1.50.3-c: misma resolución que el `preview` — se ven también las filas que el filtro de
      // frescura descartó, para que la lista pueda decir «esta cifra CADUCÓ» en vez de «no hay cifra».
      // **Es lo que hace posible `?reason=STALE`** (§4.38n.2-bis, GU-A24): sin esta re-inyección, una
      // carta cuya única fila caducó resolvía a `NO_PSA10` —«nunca la capturaste»— y quedaba fuera de
      // toda consulta posible, desaparecida de las tres superficies y aun así presente en la BD.
      this.pricing.getGradedEstimatesBatch(cardIds, cfg, today, { includeStaleForDiagnostics: true }),
      this.pricing.getPublishedSlabGradesBatch(cardIds),
    ]);

    // (3) La feature puede estar `off`: se evalúa con los interruptores de GU-A8 FORZADOS a `true`, que
    // es lo único que se fuerza. Todo lo demás —umbrales, escalones, grados— sale de la config REAL, así
    // que el veredicto es el mismo que el storefront daría con el dial encendido. `FEATURE_OFF` deja de
    // ser alcanzable por construcción, que es justo lo que §4.38n.3 pide.
    const evalCfg: GradedEstimateConfig = { ...cfg, estimatesEnabled: true, highlightEnabled: true };

    // v1.50.3-e (§4.38n.2-ter): cada fila viaja con su **`reason` PRIMARIO MATCHEADO** —el primero de
    // `reasons` que está en el conjunto PEDIDO—, que es la clave de orden del contrato §M2. NO es
    // `reasons[0]` a secas: ése puede ser un motivo que el operador **no** pidió (la carta de un solo
    // grado entra por `NOT_ABOVE_RAW` y su `reasons[0]` es `NO_PSA9`), y ordenar por él mezclaría la
    // lista por un criterio invisible desde la respuesta. El DTO sigue emitiendo `reason` = el primer
    // bloqueante, tal como lo declara el contrato.
    const matched: { key: string; item: GradedEstimateReviewItemDTO }[] = [];
    let quarantinedCount = 0;
    const builtGroups = this.buildGroups(rows);
    const groupsByCard = new Map<string, typeof builtGroups>();
    for (const bg of builtGroups) groupsByCard.set(bg.dto.card.id, [...(groupsByCard.get(bg.dto.card.id) ?? []), bg]);
    const countedQuarantine = new Set<string>();
    for (const g of builtGroups) {
      if (g.dto.productType !== 'raw') continue;
      const card = g.dto.card;
      // PSA-ACABADO: estimado y raw del MISMO acabado del grupo (el tope ×raw usa el raw de ese acabado).
      const estimates = (estimatesByCard.get(card.id) ?? []).filter((e) => e.finish === g.dto.finish);
      const publishedSlabGrades = slabsByCard.get(card.id) ?? [];
      const r = evaluateGradingHighlight<GradedEstimateRef>({
        productType: 'raw',
        // ⚠️ `L`, ⛔ no `P` (ver `buildGroups`).
        rawSalePriceCents: g.listPriceCents,
        estimates,
        publishedSlabGrades,
        today,
        cfg: evalCfg,
      });
      // ⚠️ EL FILTRO SE EVALÚA SOBRE `reasons`, NO SOBRE `reason` (§4.38n.2-ter, contrato §M2). Con
      // `reason` a secas la red de coherencia **no se ponía con un solo grado**: raw $460 + PSA 10 $230
      // sin PSA 9 cortaba en `NO_PSA9` y `NOT_ABOVE_RAW` nunca se comprobaba ⇒ `total: 0`. Y es el peor
      // sitio donde podía faltar: el error USD-como-MXN es más probable en la PRIMERA captura (un solo
      // grado), y como sin PSA 9 la carta nunca se promociona, la cifra errónea **no llega a la rejilla
      // pero SÍ se muestra en la ficha** (§4.38k.3) ⇒ visible al comprador, inencontrable para el
      // operador. Justo «publicamos la cifra mala y nadie se entera», que es el fallo que esta lista
      // existe para impedir.
      // PSA-ACABADO: `LEGACY_MANUAL` = manual heredada (valida solo para el acabado principal); es informativa y NO
      // altera `eligible` ni `reason` (la promocion no cambia). Se anexa al final de `reasons`.
      const allReasons: HighlightReason[] = estimates.some((e) => e.legacyManual)
        ? [...r.reasons, 'LEGACY_MANUAL']
        : r.reasons;
      // AUTO-D: cuarentena = informativa en la lista (`quarantined`); la cuenta es sobre TODOS los grupos evaluados.
      // MISMA cota que la ficha: raw NM ingles del mismo acabado, sin sello ni liga (no el precio de ESTE grupo).
      const rawG = rawNmDefaultGroupFor(groupsByCard.get(card.id) ?? [], g.dto.finish);
      const quarantined =
        quarantinedGrades({
          estimates,
          rawSalePriceCents: rawG.listPriceCents,
          maxRawMultiple: cfg.maxRawMultiple,
          maxRawMultipleInvalid: cfg.maxRawMultipleInvalid,
        }).size > 0;
      // La ficha oculta por (carta, acabado) una sola vez: la cuenta tambien (no una por grupo LP/es/liga).
      const qKey = `${card.id}|${g.dto.finish}`;
      if (quarantined && !countedQuarantine.has(qKey)) {
        countedQuarantine.add(qKey);
        quarantinedCount += 1;
      }
      const primary = allReasons.find((x) => reasons.includes(x));
      if (primary == null) continue;
      const item: GradedEstimateReviewItemDTO = {
        cardId: card.id,
        cardName: card.name,
        setName: card.setName ?? '',
        number: card.number,
        representativeInventoryItemId: g.dto.representativeInventoryItemId,
        finish: g.dto.finish,
        // ⭐ Superficie ADMIN: `L`, sin IVA (`PROJECT §Q.5`).
        salePriceCents: g.listPriceCents,
        psa10MxnCents: r.psa10MxnCents,
        psa9MxnCents: r.psa9MxnCents,
        capturedDate: r.capturedDate,
        stale: r.stale,
        isManual: r.isManual,
        // M-43 (§4.38l.4.4B): mismo campo que el `preview`, misma fila. En la LISTA importa aún más:
        // es el verbo destructivo el que se ofrece por fila.
        refKind: r.refKind,
        gradingCostTier: r.gradingCostTier,
        gradingCostMxnCents: r.gradingCostMxnCents,
        thresholdMxnCents: r.thresholdMxnCents,
        netUpsidePsa9MxnCents: r.netUpsidePsa9MxnCents,
        maxAllowedPsa10MxnCents: r.maxAllowedPsa10MxnCents,
        publishedSlabGrades,
        eligible: r.eligible,
        reason: r.reason,
        reasons: allReasons,
        quarantined,
      };
      matched.push({ key: primary, item });
    }

    // ORDEN DETERMINISTA (§M2): **`reason` PRIMARIO MATCHEADO** asc → **`capturedDate` asc (`null` al
    // final)** → `cardId` asc
    // → representante asc. Sin él la paginación baila entre requests y el operador ve la misma carta
    // dos veces (o ninguna).
    //
    // v1.50.3-c intercala `capturedDate`: con `?reason=STALE` **lo más vencido va primero**, que es el
    // orden en que el dueño quiere atacarlo (la cifra de hace 200 días miente más que la de hace 31).
    // `null` al final y no al principio: una fila sin fecha no es «la más vieja», es una fila de la que
    // no sabemos nada — encabezar la lista con ella empujaría lo accionable fuera de la primera página.
    // El orden sigue siendo TOTAL y estable: los dos últimos criterios son únicos por construcción.
    const byCapturedDate = (a: string | null, b: string | null): number => {
      if (a === b) return 0;
      if (a == null) return 1; // `null` al final
      if (b == null) return -1;
      return a < b ? -1 : 1; // `YYYY-MM-DD` ordena lexicográficamente = cronológicamente
    };
    // v1.50.3-e: el primario es el `reason` MATCHEADO (`key`), no `reasons[0]`. Ver el comentario del
    // filtro: `reasons[0]` puede ser un motivo que el operador no pidió.
    matched.sort(
      (a, b) =>
        a.key.localeCompare(b.key) ||
        byCapturedDate(a.item.capturedDate, b.item.capturedDate) ||
        a.item.cardId.localeCompare(b.item.cardId) ||
        a.item.representativeInventoryItemId.localeCompare(b.item.representativeInventoryItemId),
    );
    const start = (params.page - 1) * params.pageSize;
    return {
      ...empty,
      data: matched.slice(start, start + params.pageSize).map((m) => m.item),
      total: matched.length,
      quarantinedCount,
    };
  }

  async getListing(inventoryItemId: string) {
    // v1.1: un item no publicado / sin precio resoluble NO es visible en Compra → 404.
    const rows = await this.fetchSellable(this.publishedWhere({ id: inventoryItemId }));
    if (rows.length === 0) throw BusinessException.notFound();
    return rows[0].dto;
  }

  /**
   * v1.3 — Búsqueda pública sobre TODA la tabla `Card` para el picker del cotizador
   * (API_CONTRACT §6 `GET /buylist/cards`). A diferencia de `listCards` ("Compra"), NO
   * filtra por inventario ni por precio: **cualquier** carta importada es cotizable, aunque
   * NO la tengamos en bóveda. Se reutiliza `CardDTO` (sin `sellable`/`salePriceCents`).
   */
  async searchAllCards(params: {
    setId?: string;
    q?: string;
    rarity?: string;
    page: number;
    pageSize: number;
  }) {
    const baseWhere: Prisma.CardWhereInput = {};
    if (params.setId) baseWhere.setId = params.setId;
    if (params.rarity) baseWhere.rarity = params.rarity;
    // §BUSCADOR-CARTAS (`common/card-search.ts`): palabras en cualquier orden, clave de set + número, código impreso.
    // ORDEN NORMATIVO v1.22 (API_CONTRACT §6 / ARCHITECTURE §4.22b) EN LA BASE DE DATOS, antes de paginar
    // (ordenar tras skip/take reordenaría la PÁGINA). Con `setId` (binder) orden natural puro; sin él, nombre
    // primero y, con q, coincidencia de identidad (clave+número) antes.
    const { rows, total } = await searchCardsPage(this.prisma, {
      q: params.q,
      baseWhere,
      hasSetId: !!params.setId,
      orderBy: params.setId ? CARD_ORDER_BY_IN_SET : CARD_ORDER_BY_GLOBAL,
      page: params.page,
      pageSize: params.pageSize,
      include: { set: true },
    });
    // v1.22-2 / N-15 (§4.22a-6): picker del cotizador — acabados priceados EN LOTE (sin N+1) para
    // displayFinishes; el front pinta una tarjeta por acabado de displayFinishes (oculta el espurio).
    const pricedByCard = await this.pricing.getPricedRawFinishesBatch(rows.map((c) => c.id));
    return {
      data: rows.map((c) => toCardDTO(c, pricedByCard.get(c.id))),
      page: params.page,
      pageSize: params.pageSize,
      total,
    };
  }

  /**
   * v1.3 — Sets que tienen cartas importadas (API_CONTRACT §6 `GET /buylist/sets`), para
   * poblar el dropdown del cotizador. A diferencia de `listSets` (solo sets con inventario
   * publicado), aquí aparecen TODOS los sets del catálogo con al menos una carta. `year`
   * derivado de `releaseDate`.
   *
   * Orden (fix del dropdown «Filtrar por set»): `releaseDate` COMPLETA descendente (no solo
   * el año — dos sets del mismo año quedan por fecha exacta), desempate por `name` asc, y
   * los sets SIN `releaseDate` al final (también por nombre), en vez de mezclados como si
   * fueran los más antiguos.
   *
   * v1.52-set-logos (M-47, §4.39.5) — emite `logoUrl`. NO es decorativo aquí ni opcional de
   * implementar: este endpoint es la FUENTE CLIENT-SIDE de la retícula de tejas del COTIZADOR (el modo
   * `quoter` de `MasterSetIndex` no tiene endpoint de índice propio y compone sus `MasterSetSummaryDTO`
   * a partir de esta respuesta). Sin este campo, la teja del cotizador sería la ÚNICA sin logo de todo
   * el producto. Clave SIEMPRE presente, `null` = sin logo publicado o set aún no re-sincronizado
   * (indistinguibles a propósito, §4.39.6). `symbolUrl` NO se expone.
   */
  async listSetsWithImportedCards() {
    const sets = await this.prisma.cardSet.findMany({
      where: { cards: { some: {} } },
      // v1.80 (P-71): `ptcgoCode` de la MISMA fila (cero queries nuevas).
      select: { id: true, name: true, series: true, releaseDate: true, logoUrl: true, ptcgoCode: true },
    });
    // `releaseDate` viene de pokemontcg.io como `yyyy/MM/dd`, por lo que la comparación
    // lexicográfica de strings equivale a la cronológica con la fecha completa.
    const byName = (a: { name: string }, b: { name: string }) =>
      a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true });
    const data = sets
      .map((s) => ({
        id: s.id,
        name: s.name,
        series: s.series ?? null,
        releaseDate: s.releaseDate ?? null,
        year: yearFromReleaseDate(s.releaseDate),
        // v1.52 (M-47, §4.39.6): clave SIEMPRE presente; ausencia = `null` explícito, nunca omitida.
        logoUrl: s.logoUrl ?? null,
        // v1.80 (P-71, §4.57): fuente del índice Y de la cabecera del COTIZADOR (modo `quoter`). Clave
        // SIEMPRE presente; una sola normalización (`publicPtcgoCode`). ⛔ `GET /catalog/sets` NO lo trae.
        ptcgoCode: publicPtcgoCode(s.ptcgoCode),
      }))
      .sort((a, b) => {
        if (a.releaseDate && b.releaseDate) {
          if (a.releaseDate !== b.releaseDate) return a.releaseDate < b.releaseDate ? 1 : -1;
          return byName(a, b);
        }
        if (a.releaseDate) return -1; // b sin fecha → al final
        if (b.releaseDate) return 1; // a sin fecha → al final
        return byName(a, b);
      });
    return { data };
  }

  /** Sets con inventario publicado y comprable, con `year` derivado, ordenados por año desc. v1.1. */
  async listSets() {
    const rows = await this.fetchSellable(this.publishedWhere());
    const setMap = new Map<
      string,
      { id: string; externalId: string; name: string; series: string | null; releaseDate: string | null; year: number | null }
    >();
    for (const { item } of rows) {
      const s = item.card.set;
      if (s && !setMap.has(s.id)) {
        setMap.set(s.id, {
          id: s.id,
          externalId: s.externalId,
          name: s.name,
          series: s.series ?? null,
          releaseDate: s.releaseDate ?? null,
          year: yearFromReleaseDate(s.releaseDate),
        });
      }
    }
    // v1.33 (P-27, §4.31d): pliega el subset en su principal (Celebrations una vez) + `partSetIds?`.
    const folded = await this.foldStorefrontSets([...setMap.values()]);
    const data = folded
      .map((s) => ({
        id: s.id,
        name: s.name,
        series: s.series,
        releaseDate: s.releaseDate,
        year: s.year,
        ...(s.partSetIds ? { partSetIds: s.partSetIds } : {}),
      }))
      .sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
    return { data };
  }
}

/** v1.116⟨ids⟩ (§IDS.5): el único valor del filtro `stamped` («Cartas de liga y promos»). */
const STAMPED_TRUE = ['true'] as const;

/**
 * 💰 v1.116⟨ids⟩ (API_CONTRACT §IDS.6) — el orden de SURTIDO de un Meta deck: sin liga antes que de liga; dentro, `P`
 * ascendente (por `L`, que es monótono en `P`), luego `en` antes que `es`, luego `folio`.
 */
export function deckAssortmentOrder(
  a: { listPriceCents: number; version: PieceVersion; item: { folio: string } },
  b: { listPriceCents: number; version: PieceVersion; item: { folio: string } },
): number {
  const sa = a.version.stamp ? 1 : 0;
  const sb = b.version.stamp ? 1 : 0;
  if (sa !== sb) return sa - sb;
  if (a.listPriceCents !== b.listPriceCents) return a.listPriceCents - b.listPriceCents;
  const ld = LANGUAGE_ORDER[a.version.language] - LANGUAGE_ORDER[b.version.language];
  if (ld !== 0) return ld;
  return a.item.folio.localeCompare(b.item.folio);
}

/**
 * 💰 v1.116⟨ids⟩ (API_CONTRACT §IDS.5, D-IDS-O) — `versions[]` de la ficha a partir de los grupos raw vendibles (ya sin
 * agotadas: `stockCount ≥ 1` por construcción). Una entrada por versión sin liga (`en`, `es`; su acabado se elige en
 * «Ejemplares disponibles»: `finish` solo si todos sus grupos comparten uno) y una por (producto de liga × acabado). Orden:
 * `en`, `es`; luego las filas de liga por el menor `fromPriceCents` de la fila (empate: `productId`, luego `FINISH_ORDER`);
 * dentro de la fila, `en` antes que `es`.
 */
export function versionOptionsOf(
  groups: { dto: { finish: Finish; displayPriceCents: number; stockCount: number; representativeInventoryItemId: string; version: VersionDTO }; listPriceCents: number }[],
): VersionOptionDTO[] {
  const out: VersionOptionDTO[] = [];
  for (const lang of ['en', 'es'] as const) {
    // §BALL B2 (CB-12, BALL-25): la Ball NO se mezcla con la base: tiene su propia opción (abajo), con su stock y su precio.
    const gs = groups.filter((g) => g.dto.version.stamp == null && g.dto.version.pattern == null && g.dto.version.language === lang);
    if (gs.length === 0) continue;
    const cheapest = [...gs].sort((a, b) => a.listPriceCents - b.listPriceCents)[0];
    const finishes = new Set(gs.map((g) => g.dto.finish));
    const finish = finishes.size === 1 ? gs[0].dto.finish : null;
    out.push({
      optionKey: optionKeyOf(gs[0].dto.version.key, false, gs[0].dto.finish),
      version: gs[0].dto.version,
      finish,
      finishLabel: finish ? finishLabelOf(finish, null) : null,
      fromPriceCents: Math.min(...gs.map((g) => g.dto.displayPriceCents)),
      stockCount: gs.reduce((n, g) => n + g.dto.stockCount, 0),
      representativeInventoryItemId: cheapest.dto.representativeInventoryItemId,
    });
  }
  // §BALL B2: UNA opción por (idioma × patrón); el stock NO se suma entre patrones ni con la base. Un código repetido (mismo `optionKey`) se junta.
  const patterns = new Map<string, VersionOptionDTO>();
  for (const g of groups) {
    const pat = g.dto.version.pattern;
    if (!pat || g.dto.version.stamp != null) continue;
    const optionKey = optionKeyOf(g.dto.version.key, false, g.dto.finish);
    const cur = patterns.get(optionKey);
    if (!cur) {
      patterns.set(optionKey, {
        optionKey,
        version: g.dto.version,
        finish: g.dto.finish,
        finishLabel: finishLabelOf(g.dto.finish, null),
        fromPriceCents: g.dto.displayPriceCents,
        stockCount: g.dto.stockCount,
        representativeInventoryItemId: g.dto.representativeInventoryItemId,
      });
      continue;
    }
    cur.stockCount += g.dto.stockCount;
    if (g.dto.displayPriceCents < cur.fromPriceCents) {
      cur.fromPriceCents = g.dto.displayPriceCents;
      cur.representativeInventoryItemId = g.dto.representativeInventoryItemId;
    }
  }
  out.push(
    ...[...patterns.values()].sort(
      (a, b) =>
        LANGUAGE_ORDER[a.version.language] - LANGUAGE_ORDER[b.version.language] ||
        (a.version.pattern!.code < b.version.pattern!.code ? -1 : a.version.pattern!.code > b.version.pattern!.code ? 1 : 0),
    ),
  );
  const rows = new Map<string, { productId: number; finish: Finish; entries: VersionOptionDTO[] }>();
  for (const g of groups) {
    const st = g.dto.version.stamp;
    if (!st) continue;
    const rowKey = `${st.productId}|${g.dto.finish}`;
    const row = rows.get(rowKey) ?? { productId: st.productId, finish: g.dto.finish, entries: [] };
    row.entries.push({
      optionKey: optionKeyOf(g.dto.version.key, true, g.dto.finish),
      version: g.dto.version,
      finish: g.dto.finish,
      finishLabel: finishLabelOf(g.dto.finish, st.label),
      fromPriceCents: g.dto.displayPriceCents,
      stockCount: g.dto.stockCount,
      representativeInventoryItemId: g.dto.representativeInventoryItemId,
    });
    rows.set(rowKey, row);
  }
  const fo = (f: Finish) => FINISH_ORDER.indexOf(f);
  const ordered = [...rows.values()].sort((a, b) => {
    const ma = Math.min(...a.entries.map((e) => e.fromPriceCents));
    const mb = Math.min(...b.entries.map((e) => e.fromPriceCents));
    if (ma !== mb) return ma - mb;
    if (a.productId !== b.productId) return a.productId - b.productId;
    return fo(a.finish) - fo(b.finish);
  });
  for (const r of ordered) {
    r.entries.sort((x, y) => LANGUAGE_ORDER[x.version.language] - LANGUAGE_ORDER[y.version.language]);
    out.push(...r.entries);
  }
  return out;
}
