/**
 * Tipos espejo de docs/API_CONTRACT.md (v1). Fuente de verdad = el contrato.
 * NO editar el contrato desde aquí; si falta un campo, se anota como solicitud
 * al arquitecto en docs/FRONTEND_NOTES.md.
 */

// ---- Enums (contrato §0) ----
export type Role = 'customer' | 'vault_operator' | 'super_admin' | 'supplier';
export type Locale = 'es' | 'en';
export type ProductType = 'graded' | 'sealed' | 'raw';
// v1.1: RawCondition reducido a NM (único valor; se eliminan LP|MP|HP|DMG).
export type RawCondition = 'NM';
// v1.6-finish: acabado/versión de carta (derivado de las llaves de tcgplayer.prices,
// ARCHITECTURE §3.7). graded/sealed = normal. Es la lista blanca de Card.availableFinishes.
export type Finish = 'normal' | 'reverse_holo' | 'holofoil' | 'first_edition_holofoil' | 'first_edition';

// ---- §IDS (v1.116⟨ids⟩ / v1.116.1⟨ids⟩): idioma y versión de liga de la pieza ----
/** §0 (M-95). Idioma de la pieza y del `OrderItem`. Sin `ja` (PROJECT §IDS.6). */
export const CARD_LANGUAGES = ['en', 'es'] as const;
export type CardLanguage = (typeof CARD_LANGUAGES)[number];
/** §0 (M-95). Tipo de versión de liga de un `CardProduct` `stamped`. */
export const STAMP_TYPES = ['prize_pack', 'league', 'championship', 'prerelease', 'staff', 'event_promo'] as const;
export type StampType = (typeof STAMP_TYPES)[number];
/**
 * §IDS.5 — el acabado **como lo nombra el cliente** (clave cerrada, derivada por backend con
 * `finishLabelOf(finish, stampLabel)`). ⛔ El servidor no manda texto: el texto es i18n de frontend
 * (`version.finishLabel.*`), con paridad ES/EN.
 */
export const FINISH_LABELS = ['non_holo', 'holo', 'reverse_holo', 'first_edition_holo', 'first_edition', 'cosmos_holo'] as const;
export type FinishLabel = (typeof FINISH_LABELS)[number];
/** §IDS.5. `label` es el detalle del proveedor («Cosmos Holo», «Left Stamp»): solo admin, preparación y el rótulo D-IDS-6. */
export interface StampDTO {
  type: StampType;
  label: string | null;
  productId: number;
  /** §ALTA-LIGA-2: versión creada a mano desde el alta rápida (`productId < 0`). */
  manual?: boolean;
}
/**
 * §BALL (`API_CONTRACT_BALL.md` §4). Versión con patrón (Poké Ball, Master Ball…). `code` normalizado (`poke_ball`); el texto
 * lo pone el front por `code` (`pattern.label.*`, es/en) y cae a `label` si el código no tiene rótulo. Sin jerga: «versión».
 */
export interface PatternDTO {
  code: string;
  label: string;
}
/** §IDS.5. `key` = `en` | `es` | `en.<productId>` | `es.<productId>` (la compone el SERVIDOR). */
export interface VersionDTO {
  key: string;
  language: CardLanguage;
  stamp: StampDTO | null;
  /** §BALL: patrón de la versión (no llega hasta que backend lo publique ⇒ opcional). `null`/ausente = sin patrón. */
  pattern?: PatternDTO | null;
}
/**
 * §IDS.5 — una entrada de `versions[]` de la ficha: una por (producto de liga × acabado) con existencia y una por
 * versión sin liga. Orden y `optionKey` del servidor; ⛔ el navegador no compone `optionKey`. Agotadas omitidas.
 */
export interface VersionOptionDTO {
  optionKey: string;
  version: VersionDTO;
  finish: Finish | null;
  finishLabel: FinishLabel | null;
  fromPriceCents: number;
  stockCount: number;
  representativeInventoryItemId: string;
}
/** §IDS.4 — motivo de una combinación de captura sin precio. */
export type VersionUnavailableReason = 'no_english_market' | 'no_stamped_market' | 'premium_at_floor' | 'no_market';
/** §IDS.4 — `GET /admin/inventory/cards/:cardId/versions`, una combinación (acabado × idioma × versión). */
export interface VersionComboDTO {
  finish: Finish;
  finishLabel: FinishLabel;
  language: CardLanguage;
  stamp: StampDTO | null;
  /** `null` ⇔ `unavailableReason ≠ null`. BALL-30/CF-10: la CLAVE AUSENTE (operador) = «no se muestra monto», no «sin precio». */
  previewPriceCents?: number | null;
  /**
   * v1.116.2⟨ids⟩ (desglose): la referencia de entrada ANTES de X (`R` en `(en, null)`, `R_en` en `(es, null)`, `R_P` en
   * `(·, P)`), `null` si no hay. ⛔ El navegador no recompone `previewPriceCents` con ella (curva, piso e IVA van después).
   */
  baseReferenceMxnCents?: number | null;
  /** v1.116.2⟨ids⟩: X (`spanishMarketPct`) aplicado en `es`; `null` en `en`. */
  appliedMarketPct: number | null;
  /**
   * IDS-F12 (compra sugerida por versión, backend a1a7a3ec): centavos enteros MXN calculados SOLO en el servidor (curva de
   * compra y, en español, X); `null` ⇒ sin sugerido (campo vacío). ⛔ El navegador no multiplica: solo muestra pesos.
   */
  buySuggestedCents?: number | null;
  /** §CONSOLAS-ANCLA (solo `super_admin`, AUSENTE si no aplica): hoy no hay precio comprobado para esta versión. */
  buyNoVerifiedPrice?: true;
  unavailableReason: VersionUnavailableReason | null;
  /** §ALTA-LIGA-2: `inherited_base` ⇒ precio de la carta normal hasta que llegue el real; `null` sin precio. */
  priceSource?: 'own_market' | 'inherited_base' | null;
  /** §BALL: versión con patrón (`finish:'reverse_holo'`, `priceSource:'own_market'`); `null`/ausente = reverse normal u otra. */
  pattern?: PatternDTO | null;
}
export interface StampedCandidateDTO {
  tcgplayerProductId: number;
  name: string;
  stamp: StampDTO;
  finishes: Finish[];
}
/** §IDS.4 — respuesta de `GET …/versions` y de `POST …/stamped-candidates/:id/attach`. */
export interface CardVersionsResponse {
  combos: VersionComboDTO[];
  candidates: StampedCandidateDTO[];
  /** §ALTA-LIGA-2: staff puede crear una versión de liga a mano; muestra siempre la fila «Versión». */
  canAddManual?: boolean;
  /** §ALTA-LIGA-2: tipos de sello que ofrece el selector (los pone el servidor). */
  stampTypes?: StampType[];
  /** §BALL-ASC: `reverse_holo ∈ availableFinishes`. `false` ⇒ no hay «Reverse normal»; opcional por servidor anterior. */
  reverseNormal?: boolean;
}
/** §IDS.6 — tramo de una línea de Meta deck: partición de `unitInventoryItemIds` por versión, en su orden. */
export interface MetaDeckUnitDTO {
  version: VersionDTO;
  qty: number;
  unitPriceMxnCents: number;
  inventoryItemIds: string[];
  /** §DECKS-NOMBRE.7 (aditivo): carta de la pieza cuando es de otra edición. */
  cardId?: string;
}
/** §DECKS-NOMBRE.7 — un bloque por edición alterna (mismo nombre) usada para completar la línea. */
export interface MetaDeckAlternateDTO {
  cardId: string;
  name: string;
  setCode: string | null;
  number: string | null;
  setName: string;
  qty: number;
  unitPriceMxnCents: number | null;
  inventoryItemIds: string[];
}
// v1.1: subtipo opcional del sellado.
// v1.39 (P-38): +`upc` (Ultra Premium Collection) y +`collection` (colecciones/cajas especiales).
//
// T-1 (techlead): esta LISTA es la fuente única y la UNIÓN se DERIVA de ella — antes eran dos cosas
// distintas y el front acabó con TRES listas de cinco escritas a mano (M2 spreads, catálogo,
// tienda de sellado) que TAPABAN la unión de siete. Consecuencias reales, no hipotéticas: el dueño
// no podía calibrarle spread a `upc`/`collection` (no había fila que editar) y `?sealedSubtype=upc`
// se descartaba EN SILENCIO en los filtros aunque el backend lo acepta (200) y rechaza basura (400).
// Un filtro que ignora sin avisar no falla: MIENTE. Al derivar el tipo del array, agregar un subtipo
// aquí lo propaga solo a todos los consumidores y desincronizarlos deja de ser posible.
//
// ORDEN CANÓNICO = `sortOrder` del contrato §4.34c (`upc=0, etb=1, box=2, bundle=3, tin=4,
// blister=5, collection=6`). Es el mismo orden en el que el backend ordena las presentaciones, así
// que la UI (select de filtro, filas del editor de spreads, alta de M1) lo espeja en vez de inventar
// tres ordenamientos distintos. Las etiquetas legibles viven en i18n (`status.sealedSubtype.*`).
export const SEALED_SUBTYPES = [
  'upc',
  'etb',
  'box',
  'bundle',
  'tin',
  'blister',
  'collection',
] as const;
export type SealedSubtype = (typeof SEALED_SUBTYPES)[number];
// v1.23-sealed-sales: condición SIMPLE del sellado, visible al comprador. Enum de BD
// (InventoryItem.sealedCondition, default mint). No afecta precio (labels legibles vía i18n).
export type SealedCondition = 'mint' | 'minor_box_damage';
// v1.23-sealed-sales: de dónde salió el precio de venta del sellado (derivado server-side por
// computeSealedSalePrice, NO enum de BD). Se muestra a modo informativo en la ficha.
export type SealedSpreadSource = 'override' | 'subtype_spread' | 'global_spread';
// v2.0 (P-48, PROJECT §N.7 LOCKED, contrato §Enums): QUÉ determinó el precio. Lo calcula SIEMPRE el
// backend (SEC-A1); la UI NO lo infiere comparando cifras en pantalla: lo OBEDECE.
//   market   = el mercado produjo el precio (curva). EMPATE (piso == mercado×markup) cuenta como market.
//   floor    = la CONSTANTE INFERIOR de ese eje ganó el `max`: el PISO en venta, el BIN en compra.
//   override = override manual (por pieza o por variante). bounty = bounty VÁLIDO (solo eje compra).
//   pending  = no resoluble ⇒ no se publica ni se cotiza (JAMÁS MX$0 ni precio inventado).
export type PriceBasis = 'market' | 'floor' | 'override' | 'bounty' | 'pending';
// v2.0 (§N.8): bracket de mercado de la instrumentación. ESCALA FIJA e independiente de la curva.
export type MarketBracket = 'lt_3' | 'r3_10' | 'r10_25' | 'r25_80' | 'r80_300' | 'gte_300';
// v2.0: por qué una variante entró a la cola de precio pendiente. no_market = sin referencia de
// mercado; premium_at_floor = guardarraíl (rareza premium que aterrizó en el piso/bin).
export type PendingPriceReason = 'no_market' | 'premium_at_floor';
// v1.1: proveedor de autenticación del User.
export type AuthProvider = 'local' | 'google';
export type GradingCompany = 'PSA' | 'CGC';
export type OwnerType = 'platform' | 'customer';
export type OwnershipStatus = 'pending' | 'settled';
export type InventoryStatus =
  | 'in_stock'
  | 'listed'
  | 'reserved'
  | 'in_custody'
  | 'picking'
  | 'shipped'
  | 'delivered'
  | 'lost'
  | 'damaged'
  | 'withdrawn';
export type VaultZone = 'platform_stock' | 'customer_custody';
/** §PEDIDOS-FALLIDOS (PF-1): `enum OrderFailureReason`. La frase la pone el front (`admin.orderFailure`). */
export const ORDER_FAILURE_REASONS = ['expired', 'bank_declined', 'canceled', 'superseded', 'internal_error', 'other'] as const;
export type OrderFailureReason = (typeof ORDER_FAILURE_REASONS)[number];

/** §PEDIDOS-FALLIDOS (PF-10): `POST /orders/retry/resolve` ⇒ `{ items }`. Sin precios, correo ni `orderId`. */
export interface RetryResolveItemDTO {
  /** `inventoryItemId` si `kind='piece'`; `accessoryId` si `kind='accessory'`. */
  productRef: string;
  kind: 'piece' | 'accessory';
  name: string;
  qty: number;
  available: boolean;
  availableQty: number;
}
export interface RetryResolveResponse {
  items: RetryResolveItemDTO[];
}

export type OrderStatus = 'pending' | 'settled' | 'failed' | 'refunded' | 'chargeback';
export type ShipmentStatus =
  | 'solicitado'
  | 'picking'
  | 'guia'
  | 'enviado'
  | 'entregado'
  | 'cancelado';
/**
 * v1.17-withdrawal-lifecycle: subconjunto "activo" de ShipmentStatus expuesto en
 * HoldingDTO.shipmentState (etapa del envío activo de un item en bóveda). Retiro: las piezas pasan `in_custody → withdrawn` al pasar el envío a `enviado` (§RETIRO-SALIDA), no al entregarse; `entregado` solo mueve las piezas que sigan `in_custody` (B1, retiros viejos). Directo: `enviado` ⇒ `shipped`, `entregado` ⇒ `delivered`. Si el paquete vuelve, las cartas se regresan a mano (no hay botón).
 * `cancelado` libera el item ⇒ shipmentState=null. Ver contrato §3 / Enums.
 */
export type ShipmentActiveStage = 'solicitado' | 'picking' | 'guia' | 'enviado';
/**
 * Estados de la SOLICITUD de venta (contrato §Enums, línea canónica). CLASE E: espeja
 * `schema.prisma`; el orden es el del pipeline feliz.
 *
 * ⚠️ v1.51 (M-46, criterio 113) — CUATRO valores nuevos: `ofertada`, `aceptada`, `en_transito`,
 * `expirada`. Pipeline: `cotizada → ofertada → aceptada → en_transito → recibida → verificacion
 * → aprobada → pagada`.
 *
 * **Los TERMINALES son CUATRO (`pagada | rechazada | abandonada | expirada`) y el frontend NO
 * los codifica.** El servidor manda `isTerminal` derivado server-side en las dos proyecciones
 * (cliente y admin) precisamente para que aquí no exista una quinta copia del set
 * (ARCHITECTURE §4.39c sitio 9). Si necesitas «¿esta solicitud ya cerró?», usa `isTerminal`.
 */
export type SellRequestStatus =
  | 'cotizada'
  | 'ofertada'
  | 'aceptada'
  | 'en_transito'
  | 'recibida'
  | 'verificacion'
  | 'aprobada'
  | 'pagada'
  | 'rechazada'
  | 'abandonada'
  | 'expirada';
/**
 * POR QUÉ expiró una solicitud (contrato §Enums, v1.51.1 · D33). Es un ATRIBUTO del terminal,
 * NO un quinto estado: los terminales siguen siendo cuatro. `null` en toda fila que no esté
 * `expirada`. Viaja en la proyección de CLIENTE y en la de ADMIN.
 *
 * ⚠️ DESIGN_SYSTEM §23.1d: `expirada` es el ÚNICO enum del sistema que se pinta por su MOTIVO
 * y no por su valor — `not_shipped` acusa al vendedor, `no_offer` nos acusa a nosotros.
 */
/**
 * 💰 rev BSD-1 (§BSD.1, `M-72`): + `not_continued` — «decidimos no continuar» (cierre automático a N días naturales sin
 * guía, o «Declinar» en `aceptada`). ⛔ Sin culpa: se pinta NEUTRAL y sin montos (DESIGN_SYSTEM §BSD-UX.4a, BX2).
 */
export type SellRequestExpiryReason = 'no_offer' | 'not_shipped' | 'not_continued';
export type SellItemStatus =
  | 'cotizada'
  | 'precio_pendiente'
  | 'recibida'
  | 'verificacion'
  | 'aprobada'
  | 'ajustada'
  | 'rechazada'
  | 'pagada'
  | 'convertida_inventario';
// DEPRECADO v1.3.1 (y superado otra vez en v2.0 por la CURVA): retención legacy de filas
// históricas. Nada nuevo lo consume.
export type BuylistCategory = 'comun' | 'reverse_holo' | 'ex_plus';
// ⛔ v2.0 (P-48): `BuylistRuleMode` / `SalesRuleMode` RETIRADOS. Desaparece la distinción
// fixed/pct como modos excluyentes: hay UNA CURVA por eje (`PricingCurveDTO`). El `fixed` de venta
// era la causa raíz de P-48 (documentado como PISO, implementado como precio absoluto).
export type DisputeStatus = 'abierta' | 'en_revision' | 'resuelta_recompra' | 'rechazada';
// v1.2: tipo de disputa derivado server-side del productType (no lo envía el cliente).
export type DisputeType = 'condition_raw' | 'condition_sealed';
// v1.19: `tcgcsv` = referencia de mercado del SELLADO (TCGCSV, USD→MXN con FX+colchón).
// M-75 (§PRE.A, línea canónica en §Enums del contrato): `tcgcsv_singles` (ingest masivo de singles),
// `tcgdex` (sub-feed TCGplayer vía TCGdex, familia `tcgplayer`) y `cardmarket` (sub-feed Cardmarket
// vía TCGdex, EUR→MXN, familia `cardmarket`) VOTAN el árbitro de mediana. `pokemontcg_io`/PPT ⛔ no votan.
export type PriceSource =
  | 'pokemontcg_io'
  | 'pokemonpricetracker'
  | 'poketrace'
  | 'manual'
  | 'tcgcsv'
  | 'tcgcsv_singles'
  | 'tcgdex'
  | 'cardmarket';
// v1.19/v1.41: valores del dial `sealedPriceSource` (§M10). NO es enum de BD; seed `off` (fail-closed).
// Gatea `SealedProductDTO.effectiveMarketCents`: con `off` el mercado autoritativo del sellado es null.
export type SealedPriceSource = 'tcgcsv' | 'off';
export type KycStatus = 'none' | 'pending' | 'verified' | 'rejected';
export type AcquisitionType = 'aportacion_en_especie' | 'buylist' | 'compra';
export type CfdiStatus = 'registrado' | 'no_aplica';

// ---- DTOs base (contrato §0) ----
export interface Money {
  amountCents: number;
  currency: 'MXN';
}

export interface PriceInfo {
  status: 'priced' | 'pending';
  referenceMxnCents?: number;
  source?: PriceSource;
  capturedDate?: string;
}

export interface CardDTO {
  id: string;
  externalId: string;
  name: string;
  number: string;
  // v1.22-variantes-orden: claves de ORDEN NATURAL persistidas en BD (M-26). El servidor ya entrega
  // `GET /buylist/cards` ordenado por (numberPrefix, numberSort, number, id); el front NUNCA inventa
  // esta clave (antes se usaba el índice del arreglo) y solo re-ordena localmente tras filtrar con
  // el comparador de `@/lib/cardOrder`. Opcionales en el TIPO (no en la norma): mientras el re-sync
  // de M-26 no haya corrido en TODAS las filas, `@/lib/cardOrder` deriva la clave equivalente en
  // cliente con `deriveNumberParts` para no degradar a orden lexicográfico ("10" antes que "2").
  numberSort?: number;
  numberPrefix?: string;
  rarity: string;
  supertype: string;
  subtypes: string[];
  setId: string;
  setName: string;
  // v1.80 (P-71, ARCHITECTURE §4.57): código corto IMPRESO del set de esta carta («TWM»). Clave SIEMPRE
  // presente; `null` = sin código (normal y permanente) o set no cargado. Tal como lo guardó el sync
  // (sin mayúsculas forzadas). ⛔ Nunca deducido del nombre ni del externalId. Se pinta «TWM 130».
  setPtcgoCode: string | null;
  /** §BOVEDA-DETALLE (aditivo): total impreso del set («025/198»); ausente/null ⇒ solo el número. */
  setPrintedTotal?: number | null;
  imageSmallUrl: string;
  imageLargeUrl: string;
  // v1.6-finish: acabados en que existe la carta (derivados de tcgplayer.prices al importar).
  // Sigue siendo 1 CardDTO por carta; availableFinishes es un array en el MISMO objeto.
  // Filas históricas / sin re-sync → ["normal"]. Lista blanca contra la que el backend valida `finish`.
  availableFinishes: Finish[];
  // v1.22-2-finish-display (N-15): acabados que el FRONT debe PINTAR (⊆ availableFinishes, mismo
  // orden FINISH_ORDER, nunca vacío). Suprime el `normal` ESPURIO de premiums de una sola impresión.
  // NO cambia la validación ni la derivación de monto (siguen sobre availableFinishes). Opcional en
  // el TIPO por resiliencia: si un endpoint aún no lo emite, el front usa `availableFinishes` como
  // fallback (helper `displayFinishesOf` en @/lib/finish). Nunca AÑADE acabados, solo resta.
  displayFinishes?: Finish[];
  // v1.29 (§4.27): productos vendibles SEPARADOS (Deck Exclusives / promo) de esta carta, con su
  // PROPIO precio por acabado. El cotizador (que compone el binder client-side desde
  // `GET /buylist/cards`) los propaga a `MasterSetCardCellDTO.separateProducts`. Ausente/[] = la
  // carta no tiene productos separados (caso común).
  separateProducts?: CardProductDTO[];
}

// ═══════════════════════════════════════════════════════════════════════════════════════════
// §M10-IVA.3 — ⛔⛔ **EL FRONTEND NUNCA MULTIPLICA.**
//
// `displayPriceCents` = `P` = **la cifra que se pinta y la que se suma; YA lleva el IVA dentro**.
// Si en este repositorio aparece un `× 1.16`, un `× (1 + ivaRatePct/100)` o un `/ 1.16` sobre un
// importe de cliente, **eso es el defecto**, no una optimización.
//
// `salePriceCents` ⛔ **NO se reinterpretó: DESAPARECIÓ de la superficie pública.** Dejar el mismo
// nombre cambiando su significado habría sido el defecto de D54 un nivel más abajo, y un front que
// no migrara **habría seguido pintando la mentira sin que nada fallara**. Con el rename, un front
// que no migró **no compila**. *El compilador sostiene la diferencia; el test es la red.*
//
// `ivaIncluded` **no es decorado: gobierna el rótulo**, y por eso viaja por fila y no se deduce de
// un ajuste global. Una orden histórica (`IVA_EXCLUSIVE`) tiene que seguir diciendo «sin IVA»
// **para siempre** (criterio **190**): un pedido ya cobrado ⛔ no se reinterpreta solo.
//
// `ivaRatePct` es **la TASA** (16). ⛔ **No es el dial de traslación** (`ivaTransferPct`), que no
// viaja a ninguna superficie de cliente (criterio **209**).
// ═══════════════════════════════════════════════════════════════════════════════════════════

/**
 * Los tres campos de §M10-IVA.3, juntos porque **juntos se emiten y juntos se leen**: el importe
 * sin su convención es un número sin unidad.
 */
export interface DisplayPriceFields {
  /** `P`. La cifra que se pinta y la que se suma. ⛔ **Ya lleva el IVA dentro.** */
  displayPriceCents: number;
  /** `true` bajo `IVA_INCLUSIVE`. **Gobierna el rótulo**, ⛔ no se supone. */
  ivaIncluded: boolean;
  /** La TASA, para el rótulo «IVA 16 % incluido». ⛔ NO es el dial de traslación. */
  ivaRatePct: number;
}

export interface ListingDTO {
  inventoryItemId: string;
  card: CardDTO;
  /** §IDS.5 (v1.116⟨ids⟩): versión de la pieza/grupo (idioma + liga). Siempre presente. */
  version: VersionDTO;
  /** §IDS.5 (v1.116.1⟨ids⟩): acabado como lo nombra el cliente; texto por i18n. Siempre presente. */
  finishLabel: FinishLabel;
  productType: ProductType;
  rawCondition?: RawCondition;
  sealedSubtype?: SealedSubtype;
  // v1.6-finish: acabado de ESTA copia física. referenceValue/salePriceCents se calculan
  // contra la PriceReference de ESE acabado. graded/sealed → "normal".
  finish: Finish;
  gradingCompany?: GradingCompany;
  gradeValue?: string;
  // v1.2: nº de certificado PSA/CGC (verificable en la graduadora). null para raw/sealed.
  certNumber?: string;
  // v1.23-sealed-sales: condición del sellado (ADITIVO): presente SOLO en productType='sealed'
  // (mint|minor_box_damage); omitido en raw/graded. Para sellado, referenceValue = valor de
  // mercado TCGCSV y salePriceCents = override o mercado×spread (ARCHITECTURE §4.23b).
  sealedCondition?: SealedCondition;
  referenceValue: PriceInfo;
  /**
   * §M10-IVA.3 — **sustituye a `salePriceCents`**, que ya no existe en superficie pública.
   * Opcional con la misma semántica de antes: ausente ⇒ la pieza no tiene precio resoluble
   * (`PRICE_PENDING`). ⛔ Money-safe: **ausente, nunca `0`**.
   */
  displayPriceCents?: number;
  /** §M10-IVA.3. `true` ⇒ el rótulo es «IVA {ivaRatePct} % incluido»; `false` ⇒ «sin IVA». */
  ivaIncluded: boolean;
  /** §M10-IVA.3. La TASA. ⛔ NO es `ivaTransferPct` (criterio **209**). */
  ivaRatePct: number;
  // v2.0 (P-48): QUÉ determinó `displayPriceCents`. En el eje de VENTA solo puede valer
  // market|floor|override|pending ("bounty" vive en el eje de compra). REGLA DE VISIBILIDAD
  // (contrato, no sugerencia): el bloque «Valor de mercado» de la FICHA se muestra si y solo si
  // `priceBasis === 'market'`. `referenceValue` sigue viajando aunque no se muestre (alimenta
  // superficies admin/valuación) — PROHIBIDO inferir la visibilidad comparando cifras.
  priceBasis: PriceBasis;
  sellable: boolean;
}

// v1.1: punto de la serie de tendencia del portafolio (contrato §3, PortfolioPointDTO).
export interface PortfolioPointDTO {
  date: string;
  valueMxnCents: number;
  costBasisMxnCents?: number;
  estimated?: boolean;
}

// v1.1: rango del historial de portafolio (contrato GET /vault/portfolio/history).
export type PortfolioRange = '5d' | '15d' | '1m' | '3m' | '6m' | '1y' | 'ytd' | 'all';

export interface PortfolioHistoryResponse {
  range: PortfolioRange;
  points: PortfolioPointDTO[];
  change: { absMxnCents: number; pct: number | null; direction: 'up' | 'down' | 'flat' };
}

// v1.9-set-chart: gráfica PÚBLICA del valor de mercado agregado de un SET (hero de la home).
// Punto de la serie diaria (misma línea que PortfolioPointDTO). valueMxnCents = SUM de la
// PriceReference (acabado normal/raw) de las cartas PRICEADAS del set ese día; pricedCardCount =
// cuántas cartas entraron al total (las sin precio se excluyen, no se inventan). estimated?
// reservado (la serie no tiene backfill en el MVP).
export interface SetValuePointDTO {
  date: string;
  valueMxnCents: number;
  pricedCardCount: number;
  estimated?: boolean;
}

// v1.9-set-chart: cabecera del set graficado. id = id LOCAL del CardSet (no el externalId).
// Datos de catálogo públicos de pokemontcg.io (en inglés, no se traduce); series/releaseDate opcionales.
export interface SetRefDTO {
  id: string;
  name: string;
  series?: string;
  releaseDate?: string;
}

// v1.9-set-chart: rango de la serie (mismo conjunto que PortfolioRange).
export type SetValueRange = '5d' | '15d' | '1m' | '3m' | '6m' | '1y' | 'ytd' | 'all';

// v1.9-set-chart: respuesta de GET /catalog/featured-set/value-history (y el genérico por-id).
// `set` es null si no hay ningún CardSet para graficar (el hero degrada sin error).
export interface SetValueHistoryResponse {
  set: SetRefDTO | null;
  range: SetValueRange;
  points: SetValuePointDTO[];
  change: { absMxnCents: number; pct: number | null; direction: 'up' | 'down' | 'flat' };
}

/**
 * ⭐ v1.90⟨miv⟩ (`API_CONTRACT §MIV.3`) — un punto de la tendencia del SELLADO: el de `SetValuePointDTO`
 * más el mercado CON IVA. `valueMxnCents` sigue viajando (neto) pero ⛔ la tienda ya no lo pinta.
 */
export interface SealedValuePointDTO extends SetValuePointDTO {
  displayValueMxnCents: number;
}

/**
 * ⭐ v1.90⟨miv⟩ (`API_CONTRACT §MIV.3`) — respuesta de `GET /catalog/sealed/:inventoryItemId/value-history`:
 * «`SetValueHistoryResponse`-con-`product`» más los campos `display*`, REQUERIDOS en esta ruta. `pct` y
 * `direction` NO cambian (se calculan sobre el neto). Las rutas de SET siguen con `SetValueHistoryResponse`.
 *
 * `product`: el contrato no fija su forma interna y la pantalla no lo lee; se tipa abierto a propósito
 * (antes este endpoint se tipaba con `set`, que el servidor nunca emitió aquí).
 */
export interface SealedValueHistoryResponse {
  product: Record<string, unknown>;
  range: SetValueRange;
  points: SealedValuePointDTO[];
  change: {
    absMxnCents: number;
    pct: number | null;
    direction: 'up' | 'down' | 'flat';
    /** display(último) − display(primero); serie vacía ⇒ 0. ⛔ No es `marketDisplayCentsOf(absMxnCents)`. */
    displayAbsMxnCents: number;
  };
}

/**
 * La convención de precio de **este desglose** (§M10-IVA.4). Viaja **por fila**, ⛔ nunca se
 * deduce de un ajuste global: una orden ya cobrada bajo `IVA_EXCLUSIVE` tiene que seguir
 * leyéndose igual para siempre (criterio **190**).
 */
export type PriceConvention = 'IVA_EXCLUSIVE' | 'IVA_INCLUSIVE';

/**
 * D9 (`docs/specs/D9_COMISION.md` §3, API_CONTRACT §3): `FEE_ON_TOP` = pedido anterior al deploy (`total = subtotal + envío +
 * processingFeeCents`); `FEE_INCLUDED` = pedido nuevo (la comisión ya va dentro de cada precio; `processingFeeCents = 0`,
 * `total = subtotal + envío`). El desglose pinta el renglón de comisión SOLO si el servidor manda `processingFeeCents > 0`.
 */
export type FeeConvention = 'FEE_ON_TOP' | 'FEE_INCLUDED';

/**
 * §M10-IVA.4 — ⚠️⚠️ **LA FORMA NO CAMBIA; EL SIGNIFICADO SÍ, Y POR ESO GANA DOS CAMPOS.**
 *
 * **Las tres identidades normativas que el cliente puede comprobar:**
 * ```
 * (a)  Σ items[].unitPriceCents  ==  subtotalCents                              (criterio 194)
 * (b)  totalCents  ==  subtotalCents + shippingFeeCents + processingFeeCents
 * (c)  ivaCents  <  subtotalCents     y  ⛔ jamás 0
 * ```
 *
 * ⚠️⚠️ **(b) SUSTITUYE a la vieja `total = subtotal + iva + fee`.** Bajo `IVA_INCLUSIVE` **el IVA
 * NO es un sumando del total: ya está dentro de `subtotalCents`** ⇒ **la línea de IVA del checkout
 * INFORMA, no suma** (criterio **189**). Un cliente que asierte la fórmula vieja **fallará, y debe
 * fallar**.
 *
 * ⛔ **El front no recalcula ninguna de las tres.** Las comprueba, como mucho; **nunca** las usa
 * para derivar un importe que el servidor ya mandó.
 */
export interface BreakdownDTO {
  /** ⚠️ Bajo `IVA_INCLUSIVE` = `Σ displayPriceCents` ⇒ **YA lleva el IVA dentro**. */
  subtotalCents: number;
  /**
   * Bajo `IVA_INCLUSIVE` es el **RESIDUAL** `G − round(G/(1+r))`, y ⛔ **NUNCA 0** — ni con el
   * dial de traslación en 0 %. Mover el dial reduce **nuestro neto**, jamás el IVA registrado.
   */
  ivaCents: number;
  ivaRatePct: number;
  /** Comisión de plataforma (§29). Solo pedidos `FEE_ON_TOP` (> 0); desde D9 los pedidos nuevos mandan 0 y no hay renglón. */
  processingFeeCents: number;
  totalCents: number;
  currency: 'MXN';
  /**
   * §M10-IVA.4 (ADITIVO, NORMATIVO). La convención de **este** desglose. La emite el servidor por
   * fila; ⛔ el front no la infiere ni la asume.
   */
  priceConvention: PriceConvention;
  /** `=== (priceConvention === 'IVA_INCLUSIVE')`. Es lo que gobierna el rótulo de la línea de IVA. */
  ivaIncluded: boolean;
  /**
   * v1.21-guest-checkout (ADITIVO, opcional): SOLO presente en un pedido
   * `fulfillmentMode='direct_ship'` (hoy = pedido de invitado, contrato §4-G), donde el
   * envío se cobra en el MISMO PaymentIntent que las cartas. Ausente en compras a bóveda
   * y en retiros (ahí el shape NO cambia).
   *
   * ⚠️ **§M10-IVA.4 — bajo `IVA_INCLUSIVE` el envío TAMBIÉN lleva su IVA dentro**, y es
   * *money-neutral*: `round(17500 × 1.16) == 20300`, exactamente lo que hoy aportan
   * `17500 + 2800`. Lo obliga el criterio **189** (*«ningún importe de IVA sumado después del
   * precio exhibido»*).
   *
   * OJO: es una LÍNEA APARTE; NO se resta del subtotal (asimetría deliberada con §5,
   * donde en un retiro `subtotalCents` ES la tarifa de envío).
   */
  shippingFeeCents?: number;
}

// ---- Auth / usuarios (contrato §1) ----
/**
 * v1.67 (Stream A, ARCHITECTURE §4.47.5): de dónde salió `User.name`.
 * - `user`    → tecleado por una persona (registro, alta admin, `PATCH /users/me`).
 * - `google`  → vino en el ID token de Google.
 * - `derived` → **el sistema lo fabricó** con el trozo del correo antes de la arroba
 *               (`auth.service.ts:339`). El front lo sigue mostrando, pero lo marca como
 *               inventado (DESIGN_SYSTEM §33.6a) y NUNCA lo copia a un destinatario de envío.
 */
export type NameSource = 'user' | 'google' | 'derived';

export interface UserDTO {
  id: string;
  /**
   * ⭐ v1.80.9 (§M6-U.2/§M6-U.5): `null` SOLO en cuentas del equipo sin correo (entran con
   * `username`). El CHECK `user_login_identity_xor` garantiza exactamente uno de los dos. ⛔ Nunca
   * se pinta a pelo: la regla es `email ?? username` (DESIGN_SYSTEM §42.5.1).
   */
  email: string | null;
  /** ⭐ v1.80.9: nombre de usuario canónico (minúsculas) del equipo sin correo; `null` en el resto. */
  username?: string | null;
  name: string;
  phone?: string;
  role: Role;
  locale: Locale;
  kycStatus?: KycStatus;
  status?: 'active' | 'blocked';
  // v1.1 (contrato GET /users/me): proveedor de auth, verificación de email y avatar.
  authProvider?: AuthProvider;
  emailVerified?: boolean;
  avatarUrl?: string;
  /**
   * v1.67 (contrato §1 «Contraseña temporal OBLIGATORIA»): `true` tras un reset por admin (M6)
   * o un alta admin sin contraseña. **Bloquea**: todo endpoint autenticado fuera de la allowlist
   * (`change-password`, `logout`, `GET /users/me`) responde `403 PASSWORD_CHANGE_REQUIRED`. El
   * front navega directo a `/account/password` | `/admin/account/password` (§4.47.7).
   * Opcional en el tipo porque una sesión guardada en `localStorage` puede venir de un login
   * anterior a v1.67; `GET /users/me` lo trae SIEMPRE.
   */
  mustChangePassword?: boolean;
  /** §PROV: nombre de la tienda aliada (solo rol `supplier`). */
  supplierName?: string | null;
  /**
   * v1.67: `passwordHash IS NOT NULL`. **Es lo único que decide la sección de contraseña**
   * (⛔ retira la heurística por `authProvider`): `true` ⇒ «Cambiar contraseña»
   * (`POST /auth/change-password`); `false` ⇒ «Crear contraseña» (dispara `forgot-password`
   * con el correo de la sesión; el enlace del correo la fija). Opcional por la misma razón
   * que `mustChangePassword` (sesiones guardadas pre-v1.67); `GET /users/me` lo trae SIEMPRE.
   */
  hasPassword?: boolean;
  /** v1.67: ver `NameSource`. `GET /users/me` y `PATCH /users/me` lo traen SIEMPRE. */
  nameSource?: NameSource;
  /**
   * ⭐ v1.80.9 (§M6-U.5): aviso de candado pendiente en el panel (solo cuentas sin correo; las que
   * tienen correo lo reciben por correo). Solo lo trae `GET /users/me`. Se cierra con
   * `POST /users/me/lock-notice/dismiss` (`204`). Opcional en el tipo porque la sesión guardada y la
   * respuesta del login no lo llevan.
   */
  lockNotice?: { since: string } | null;
  /**
   * 🔒 v1.80.12.10 (§M4-SHIP.19.30.3): `isOwnerAccount` de la fila (la cuenta del dueño, marca `User.isOwner`);
   * `false` para todo cliente. El front lo usa **solo** para mostrar u ocultar (diales del dueño, la fila del
   * dueño en Usuarios); ⛔ nunca autoriza: autoriza el servidor (`403 OWNER_ONLY_SETTING`,
   * `403 OWNER_ACCOUNT_PROTECTED`). Opcional: la sesión guardada y la respuesta del login no lo llevan; ausente
   * ⇒ se trata como `false` (falla cerrado: se deshabilita, el servidor decide).
   */
  isOwner?: boolean;
  /**
   * v1.117 (§CTA.2): cuenta nacida en el carrito con solo el correo, sin contraseña ni Google. `GET /users/me` y
   * `PATCH /users/me` lo traen SIEMPRE; la sesión guardada por el alta no (ausente ⇒ se trata como `false`).
   * Decide «Ponle contraseña a tu cuenta» (`POST /auth/set-password`, sin la actual) y el correo editable.
   */
  accountSetupPending?: boolean;
  /**
   * §CELULAR (`docs/API_CONTRACT_CELULAR.md` §2): `true` si el celular falta o no es válido (derivado en el servidor).
   * Lo traen `/auth/login|google|register*`, `GET` y `PATCH /users/me`. Con `true` el layout pinta `PhoneGateForm`.
   * Ausente en sesiones guardadas antes de §CELULAR ⇒ se relee `GET /users/me` una vez.
   */
  phoneRequired?: boolean;
  /**
   * §NOMBRE-APELLIDO (`docs/API_CONTRACT_NOMBRE_APELLIDO.md` §1/§3): nombre y apellidos por separado (NULL en cuentas
   * viejas). `name` sigue y es SIEMPRE el derivado «nombre apellidos»; el front nunca lo escribe.
   */
  firstName?: string | null;
  lastName?: string | null;
  /**
   * `true` si faltan nombre/apellidos o no pasan la validación (calculado al leer). Lo traen `/auth/login|google|register*`,
   * `GET` y `PATCH /users/me` (este con `false`). Con `true` el layout pinta la puerta «Completa tus datos» y las rutas de
   * dinero responden `422 NAME_REQUIRED`. Ausente en sesiones guardadas antes ⇒ se relee `GET /users/me` una vez.
   */
  nameRequired?: boolean;
  /** Solo si `nameRequired`: propuesta del `name` actual (1.ª palabra ⇒ nombre, resto ⇒ apellidos); `null` ⇒ casillas vacías. */
  nameSuggestion?: { firstName: string; lastName: string } | null;
}

export interface AuthResponse {
  user: UserDTO;
  accessToken: string;
  refreshToken: string;
  /**
   * v1.80 (C7, contrato §1 «Límite de intentos por cuenta»): «dispositivo conocido». `login` y
   * `google` lo traen SIEMPRE; `register` no (por eso es opcional en el tipo compartido). No
   * autentica: solo elige el contador de intentos del siguiente `POST /auth/login`.
   */
  deviceToken?: string;
}

/** POST /auth/login — Req (v1.80: +`deviceToken?`, string ≤ 2048, el último que recibió este navegador). */
export interface LoginRequest {
  email: string;
  password: string;
  deviceToken?: string;
}

/** POST /auth/refresh {refreshToken} → 200 (v1.80: +`deviceToken`, aditivo). */
export interface RefreshResponse {
  accessToken: string;
  refreshToken: string;
  deviceToken: string;
}

/**
 * `details` de `429 TOO_MANY_PASSWORD_ATTEMPTS` (v1.80, C7; `POST /auth/login` por cuenta y
 * `POST /auth/change-password` por usuario). Mismo número que la cabecera `Retry-After`.
 * ⛔ El front no reintenta solo. Copy: `max(1, ceil(retryAfterSeconds / 60))` minutos.
 */
export interface TooManyPasswordAttemptsDetails {
  retryAfterSeconds: number;
}

// ---- Verificación de correo + recuperación self-service (contrato §1, v1.5) ----
// POST /auth/verify-email (v1.117.2, D-CTA-12; contrato §1 «Verificación de correo»): el enlace prueba el buzón y el
// cuerpo prueba o fija la credencial. EXACTAMENTE uno de `password` / `newPassword` (los dos o ninguno ⇒ 400 sin tocar el
// token). ⛔ `{ token }` solo ya no existe (el back nuevo responde 400).
//  - `{ token, password }` ⇒ 200 { verified: true }; 401 INVALID_CREDENTIALS sin consumir el token (cuenta como fallo C7;
//    con el candado C7 puesto, 429 TOO_MANY_PASSWORD_ATTEMPTS como `login`). Sin sesión nueva; `tokenVersion` no cambia.
//  - `{ token, newPassword }` ⇒ 200 { verified: true, deviceToken }, SIN sesión y con `tokenVersion +1` (revoca sesiones).
// Err: 422 EMAIL_VERIFY_TOKEN_INVALID (inválido/caducado/usado/atado a otro correo), 401, 400, 403 USER_BLOCKED,
// 429 RATE_LIMITED (10/min por IP).
export type VerifyEmailRequest =
  | { token: string; password: string; newPassword?: never }
  | { token: string; newPassword: string; password?: never };
export interface VerifyEmailResponse {
  verified: true;
  /** Solo en el modo `newPassword` (quien fijó la contraseña probó el buzón; como `reset-password`). */
  deviceToken?: string;
}
// POST /auth/verify-email/resend (autenticado, {}) → { ok: true } (429 RATE_LIMITED).
export interface ResendVerificationResponse {
  ok: true;
}
// POST /auth/forgot-password {email} → SIEMPRE { ok: true } (anti-enumeración).
export interface ForgotPasswordResponse {
  ok: true;
}
// POST /auth/reset-password {token, password} → { ok: true, deviceToken }
// (422 RESET_TOKEN_INVALID, 400 VALIDATION_ERROR). NO devuelve sesión: el usuario
// re-inicia sesión con la nueva contraseña. v1.80 (C7): +`deviceToken` (quien pulsó el
// enlace probó control del buzón) — con él, su login no queda atrapado por un atacante.
export interface ResetPasswordSelfResponse {
  ok: true;
  deviceToken: string;
}

// ---- Cambiar la propia contraseña, desde dentro (contrato §1, v1.67 · Stream A · P-75) ----
/**
 * POST /auth/change-password — autenticado, cualquier rol; **exento** del 403
 * PASSWORD_CHANGE_REQUIRED (allowlist). `currentPassword` es SIEMPRE obligatoria (no hay «modo
 * crear» para solo-Google: §4.47.3). `newPassword` MinLength 8 — la misma constante que register
 * y reset-password; ⛔ ninguna regla de complejidad que el servidor no exija.
 */
export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}
/**
 * 200: el servidor hizo `tokenVersion +1` y emite un par NUEVO ⇒ las demás sesiones mueren y
 * ÉSTA continúa con estos tokens (el front DEBE reemplazar los dos almacenados). Errores:
 * `422 PASSWORD_NOT_SET` (sin contraseña: solo-Google), `422 CURRENT_PASSWORD_INCORRECT`
 * (`details.field='currentPassword'`; es 422 y NO 401 a propósito — un 401 cerraría la sesión),
 * `422 PASSWORD_SAME_AS_CURRENT` (`details.field='newPassword'`), `400 VALIDATION_ERROR`,
 * `429 RATE_LIMITED` (5/min/IP, paridad con login).
 */
export interface ChangePasswordResponse {
  ok: true;
  accessToken: string;
  refreshToken: string;
}

// ---- §CTA (v1.117): cuenta con solo el correo, «Termina tu cuenta» y contraseña desde la sesión ----
/** POST /auth/register/email-only — `public`. `201` ⇒ `AuthResponse` (sin verificar); `409 EMAIL_TAKEN` sin sesión. */
export interface RegisterEmailOnlyRequest {
  email: string;
  locale?: Locale;
  /** §CELULAR: opcional (el del domicilio del checkout); ausente/inválido ⇒ cuenta con `phoneRequired:true`. */
  phone?: string;
  /** §NOMBRE-APELLIDO (NA-3): obligatorios (el comprador del checkout); inválidos ⇒ no se crea la cuenta, la compra sigue. */
  firstName: string;
  lastName: string;
}
/**
 * §CELULAR-ALTA (`API_CONTRACT_CELULAR.md` §6.2): `POST /auth/google` con correo SIN cuenta ⇒ 200 con esto, sin sesión ni
 * cookie. `signupToken` (JWT de 15 min, un solo propósito) lo canjea `POST /auth/google/complete { signupToken, phone }`.
 * ⛔ El token no va a la URL, a medición ni a logs.
 */
export interface GooglePendingSignup {
  pendingSignup: {
    signupToken: string;
    email: string;
    name: string;
    /** §NOMBRE-APELLIDO NA-8 (ASSUMED, por confirmar con backend): `given_name`/`family_name` de Google si pasan §2. */
    firstName?: string | null;
    lastName?: string | null;
  };
}
export type GoogleAuthResult = AuthResponse | GooglePendingSignup;
/** POST /auth/google/complete — `public`. `401 SIGNUP_EXPIRED` (vencido/inválido), `422 PHONE_INVALID`. */
export interface GoogleCompleteRequest {
  signupToken: string;
  phone: string;
  /** §NOMBRE-APELLIDO NA-8: se mandan SOLO si el cliente cambió lo que dio Google (así se conserva `nameSource=google`); sin ellas el servidor usa el nombre del token. */
  firstName?: string;
  lastName?: string;
}
/** POST /auth/account-setup — `public`. `200` sin sesión; `422 ACCOUNT_SETUP_TOKEN_INVALID` (no distingue el motivo). */
export interface AccountSetupRequest {
  token: string;
  /** §NOMBRE-APELLIDO: el par va junto; `name` suelto ya no existe (`use_first_last`). */
  firstName: string;
  lastName: string;
  password: string;
}
export interface AccountSetupResponse {
  ok: true;
  deviceToken: string;
}
/** POST /auth/set-password — `customer`, solo con `accountSetupPending` (si no, `422 ACCOUNT_SETUP_NOT_PENDING`). */
export interface SetPasswordRequest {
  newPassword: string;
  /** §NOMBRE-APELLIDO: ambos o ninguno (uno solo ⇒ `400 pair_required`). */
  firstName?: string;
  lastName?: string;
}
export interface SetPasswordResponse {
  ok: true;
  accessToken: string;
  refreshToken: string;
}
/** PATCH /users/me/email — `customer`, con `accountSetupPending` y sin verificar. `200` ⇒ la forma de `GET /users/me`. */
export interface UpdateMyEmailRequest {
  email: string;
}

export interface AddressDTO {
  id: string;
  /**
   * v1.67 (`M-52`, Stream A · P-73-B): nombre de quien recibe — **dato de etiqueta**, vive en la
   * dirección (como en `GuestAddressInput`). `null` SOLO en filas anteriores a `M-52`; el
   * servidor responde `422 RECIPIENT_NAME_REQUIRED` en `POST /shipments[/quote]` con una
   * dirección así, y el remedio es `PATCH /users/me/addresses/:id { recipientName }`.
   * ⛔ Nunca se rellena con `User.name` en silencio (puede ser `nameSource='derived'`).
   */
  recipientName: string | null;
  line1: string;
  line2?: string | null;
  /** ⭐ v1.81 (§M4-SHIP.19.5): OBLIGATORIA al crear y de la lista del CP; `null` solo en filas viejas. */
  neighborhood?: string | null;
  /** v1.81: municipio canónico del CP (lo fija el servidor). */
  city: string;
  /** v1.81: estado canónico del CP (lo fija el servidor). */
  state: string;
  postalCode: string;
  country: string;
  phone: string;
  /** ⭐ v1.81: referencias para el repartidor, ≤ 70 (van a la guía como `further_information`). */
  references: string | null;
  isDefault?: boolean;
  /**
   * ⭐ v1.81 — DERIVADO por el servidor: `neighborhood ≠ null ∧ postalCode ~ ^\d{5}$ ∧ phone ~ ^\d{10}$`.
   * `false` ⇒ `POST /shipments` (retiro) con ella responde `422 ADDRESS_INCOMPLETE {addressId, missing}`.
   */
  complete: boolean;
}

/** `422 ADDRESS_INCOMPLETE {addressId, missing}` del retiro (§M4-SHIP.19.5). */
export type AddressIncompleteField = 'neighborhood' | 'postalCode' | 'phone';

/**
 * Códigos que la libreta (`POST/PATCH /users/me/addresses`), el checkout de invitado y el retiro
 * pueden recibir por la dirección (§M4-SHIP.19.5). Declarados aquí para que el candado de
 * `i18n-parity` exija su `error.<CODE>` en los dos catálogos.
 * v1.80.12.5 (§M4-SHIP.19.25.1): `NEIGHBORHOOD_NOT_IN_POSTAL_CODE` RETIRADO (ningún emisor) y
 * `POSTAL_CODE_UNKNOWN` queda solo como `404` del `GET /geo/postal-codes/:cp` (la pantalla lo lee como
 * «escribe a mano», nunca como mensaje).
 */
export type AddressErrorCode = 'ADDRESS_INCOMPLETE';

// ---- Perfil de facturación CFDI (contrato §1 «Perfil de facturación») ----
/**
 * GET /users/me/billing-profile → el RFC viene **enmascarado** (`rfcMasked`, ej. `XAX**********`),
 * nunca en claro por este endpoint. 404 NOT_FOUND cuando el usuario aún no lo ha guardado
 * (se pinta el vacío de §33.6d, no un error).
 */
export interface BillingProfileDTO {
  rfcMasked: string;
  razonSocial: string;
  regimenFiscal: string;
  usoCfdi: string;
  postalCode: string;
  email: string;
}
/** PUT /users/me/billing-profile — el RFC se manda en claro y el backend lo cifra en reposo. */
export interface BillingProfileInput {
  rfc: string;
  razonSocial: string;
  regimenFiscal: string;
  usoCfdi: string;
  postalCode: string;
  email: string;
}

export interface KycInfoDTO {
  kycStatus: KycStatus;
  // Contrato GET /users/me/kyc devuelve la CLABE ENMASCARADA (`clabeMasked` = `****1234`),
  // nunca en claro por este endpoint.
  clabeMasked?: string;
  // v1.15-buylist-batch-clabe: booleano REAL "hay CLABE cifrada en archivo" (`Boolean(clabeEnc)`),
  // simétrico a `ineOnFile`. El front lo usa para ofrecer el atajo "usar mi CLABE ****1234" (=
  // OMITIR `clabe` en POST /buylist/requests, resuelto server-side). Si es false, se pide la CLABE.
  clabeOnFile: boolean;
  // v1.15: hay imagen de INE (frente+reverso) en archivo. El front oculta los uploaders de INE y
  // omite `ineUploadKeys`; el backend trata el INE en archivo como "provisto" para el umbral AML.
  ineOnFile: boolean;
  /**
   * ⭐ v1.80.7 (§M6 `GET /users/me/kyc`, clave SIEMPRE presente; normativo desde v1.80.3, SEC-SHIP-A3,
   * §M4-SHIP.17.3): último cambio (o primer registro) de la CLABE, sellado SOLO por `setClabe`.
   * `null` ⇔ «fecha de cambio desconocida» (CLABE anterior a `M-61`, o sin CLABE). La cuenta pinta
   * «CLABE actualizada el …» (`DESIGN_SYSTEM §37.9d`); con `null` no pinta nada.
   */
  clabeUpdatedAt: string | null;
  /**
   * ⭐ v1.69 (P-78, contrato §M6-K.5 / §1): presente **si y solo si** `kycStatus === 'rejected'`.
   * Es el texto LITERAL que escribió el `super_admin` al rechazar, y es lo que cierra el ciclo:
   * sin él el cliente lee «rechazada» y no sabe qué corregir. ⛔ No se recorta, no se traduce.
   */
  rejectionReason?: string;
  /**
   * ⭐ v1.69 (P-78, contrato §M6-K.5): presente **si y solo si** la petición llevó
   * `?quotedTotalCents=N`. Es **el veredicto, no la cifra**: `true` = con ese total se va a exigir
   * INE. Sustituye a la comparación que hacía el cliente (`capPerRequestCents`, §M5-I.6): el
   * servidor compara y el umbral **no viaja en ninguna forma**.
   */
  ineRequiredForTotal?: boolean;
}
// ⛔⛔ v1.69 (P-78, §M6-K.5) — `capPerRequestCents`, `capPerMonthCents` y `monthUsedCents` SE
// RETIRARON de este DTO por decisión del dueño («los topes dejan de mostrarse al cliente —
// pantalla y mensaje de error»). No se dejan alias ni campos «no expuestos»: el número ni aparece
// ni llega. Lo que llega es `ineRequiredForTotal`, un sí/no.

// ---- Uploads (contrato §8 — SOLO INE de KYC) ----
// v1.2: el único propósito válido es `kyc_ine` (imagen del INE del buylist).
export type UploadPurpose = 'kyc_ine';

// Respuesta de POST /uploads/presign: el cliente hace `method` (PUT) directo al
// object storage privado con `headers`, y luego asocia `uploadKey` a la KYC/solicitud.
export interface UploadPresignResponse {
  uploadKey: string;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresAt: string;
  // Tamaño máximo (bytes) que la firma admite; fuente única de verdad de tamaño en
  // cliente (el backend fija el mismo límite en la firma). Opcional por compat.
  maxBytes?: number;
}

// Referencias de subida del INE (keys de presign) para la solicitud de buylist / KYC.
export interface IneUploadKeys {
  front: string;
  back: string;
}

// ---- Catálogo (contrato §2) ----
export interface Paginated<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface CardSetDTO {
  id: string;
  name: string;
  series?: string;
  releaseDate?: string;
  // v1.1: año derivado de releaseDate (para el filtro "Nombre (2024)").
  year?: number;
  // v1.33-master-set-multipart (P-27, aditivo/opcional): en `GET /catalog/sets` y `GET /buylist/sets`
  // un subset de un master combinado (Classic Collection `cel25c`) se PLIEGA en la fila del principal
  // (Celebrations aparece UNA sola vez) y esa entrada gana `partSetIds` = los set-ids REALES que agrupa
  // (principal + subsets). Presente SOLO en masters combinados; el dropdown filtra por TODAS las partes.
  // Un set normal lo omite (comportamiento previo intacto).
  partSetIds?: string[];
  // ⛔ v1.52 (M-47, ARCHITECTURE §4.41.5) — `CardSetDTO` **NO lleva `logoUrl`**, y la ausencia es
  // NORMATIVA, no un olvido: `GET /catalog/sets` alimenta el dropdown/filtro de TEXTO de Compra,
  // no una retícula de tejas, y §4.41.5 lo lista explícitamente en «NO entra». El endpoint que sí
  // lo emite —`GET /buylist/sets`— tiene su propio tipo, `BuylistSetDTO` (abajo).
  // *(DT-Gd, pagada: antes los dos endpoints compartían este tipo con `logoUrl?: string | null`, y
  // ese `?` desactivaba en el cliente justo el invariante que §4.41.6 existe para garantizar — el
  // cotizador compilaba igual si el campo desaparecía de la respuesta.)*
}

/**
 * `GET /api/v1/buylist/sets` → `data[]` (contrato §GET /buylist/sets, v1.52 · M-47).
 *
 * **Es `CardSetDTO` MÁS el logo, y el logo es REQUERIDO.** Este endpoint es la **fuente
 * client-side de la retícula de tejas del cotizador** (`MasterSetIndex mode="quoter"` no tiene
 * endpoint de índice propio y compone sus `MasterSetSummaryDTO` desde aquí): si el campo no
 * viaja, la teja del cotizador es la **única sin logo** de todo el producto.
 *
 * ⚠️ **`string | null` REQUERIDO, jamás `logoUrl?`** — es §4.41.6 literal, y el tipo es el único
 * sitio donde ese invariante se puede hacer cumplir en el cliente:
 * - la **clave va SIEMPRE presente**; la ausencia de logo se expresa con `null` (el proveedor no
 *   publica logo para ese set, o el set aún no se re-sincronizó — indistinguibles a propósito y
 *   caso **normal y permanente**, no error);
 * - un `?` se lee como «normalmente está», invita a `s.logoUrl!` y **deja compilar** un cliente
 *   que dejó de mapear el campo. Con el campo requerido, quitarlo **rompe el typecheck**, que es
 *   exactamente lo que se quiere: es la grieta de `imageSmallUrl` (§5.2.1) otra vez.
 *
 * ⛔ PROHIBIDO construir la URL por plantilla desde el `id`.
 */
export interface BuylistSetDTO extends CardSetDTO {
  logoUrl: string | null;
  /** v1.80 (P-71): código corto del set; mismas reglas que `CardDTO.setPtcgoCode`. */
  ptcgoCode: string | null;
}

// v1.1: facetas dinámicas de "Compra" (contrato GET /catalog/facets).
export interface FacetSetDTO {
  id: string;
  name: string;
  releaseDate?: string;
  year?: number;
}

export interface CatalogFacetsDTO {
  rarities: string[];
  sets: FacetSetDTO[];
  productTypes: ProductType[];
  sealedSubtypes: SealedSubtype[];
  // v1.6-finish: distinct de InventoryItem.finish sobre el inventario publicado (para el filtro de acabado).
  finishes: Finish[];
  price: { minCents: number; maxCents: number; currency: 'MXN' };
  /**
   * v1.116.2⟨ids⟩ (§IDS.5 «Filtros», IDS-F2): `distinct` de `InventoryItem.language` sobre lo publicado (orden `en`, `es`),
   * sin conteos. Opcional en el tipo: un servidor anterior a §IDS no la trae (⇒ el filtro de idioma no se ofrece).
   */
  languages?: CardLanguage[];
  /** v1.116.2⟨ids⟩: `true` ⇔ hay al menos una pieza publicada con producto `stamped` («Cartas de liga y promos»). */
  stamped?: boolean;
}

export interface CardDetailResponse {
  card: CardDTO;
  listings: ListingDTO[];
}

// ===== v1.38-grouped-listings (P-30): publicación ÚNICA por carta/variante/condición con STOCK =====
// GroupedListingDTO = UNA publicación agrupada de SINGLES (raw/graded) para "Compra". Reemplaza el
// «un ListingDTO por copia física» de GET /catalog/cards*. Análogo de SealedGroupDTO para singles.
//   * Clave de agrupación K = (cardId, productType, gradeKey, finish); gradeKey canónico "raw:NM" |
//     "graded:PSA:10". Todas las piezas del grupo comparten UN salePriceCents y UNA referenceValue.
//   * stockCount = nº de piezas VENDIBLES del grupo (siempre ≥1 en la respuesta; agotado ⇒ el grupo
//     desaparece). El front lo usa para el badge «N disponibles» y para topar el carrito.
//   * representativeInventoryItemId = pieza vendible MÁS BARATA (add-to-cart de 1 y key de la ficha).
//   * salePriceCents = MÍNIMO del grupo (= el del representante). Money-safe: nunca 0 (una pieza sin
//     precio no cuenta ni publica). certNumber es POR SLAB (distinto por pieza) ⇒ NO va aquí: se
//     expone por pieza en `units[]` de la ficha. productType ∈ {raw, graded} — NUNCA sealed (H9).
// ===== v1.50-graded-estimate (PROJECT §O v2.0): «gancho de grading» =====
// El estimado de UN grado hipotético de una carta RAW. `estimate` reusa PriceInfo con tres reglas
// NORMATIVAS del contrato: `status` es SIEMPRE "priced" (un `pending` en un argumento de venta está
// PROHIBIDO); `referenceMxnCents` y `capturedDate` SIEMPRE presentes; `source` se OMITE SIEMPRE (es la
// garantía técnica de que la fase manual y la fase de ingest automático son INDISTINGUIBLES para el
// cliente). `gradeKey` es la clave canónica ("graded:PSA:10" | "graded:PSA:9"): key estable de render.
//
// `gradeValue` es un STRING ABIERTO a propósito, para que añadir/quitar un grado NO sea un cambio de
// contrato ni de cliente. Por eso el front DEBE ITERAR leyendo `gradeValue` y tiene PROHIBIDO asumir
// `[0] === PSA 10` o una longitud fija. Ver `_shared/grading/estimates.ts`.
/**
 * v1.50.2 (INV-D, contrato `POST /admin/pricing/override`) — **la intención declarada** de un
 * override con `productType:"graded"`. NO es un matiz de UI: el estimado «si se gradea» y la
 * referencia de mercado real de un slab PSA publicado son **LA MISMA FILA**
 * (`cardId` + `graded` + `gradeKey` + `finish='normal'`), así que sin declararla, escribir un
 * «estimado» sobre una carta con slab publicado **cambia el precio de venta de esa pieza**.
 *
 *  - `market` — fija el **precio de mercado real** de un slab (dinero). Vía normativa de
 *    M1 › Gradeadas y de la cola de pendientes de M2.
 *  - `graded_estimate` — publica una **cifra ilustrativa** del gancho (§O). El backend responde
 *    `409 GRADED_ESTIMATE_SLAB_PUBLISHED` si esa carta ya tiene un slab publicado de ese grado.
 *
 * El backend la exige (`422 GRADED_INTENT_REQUIRED`) y **no** la defaultea: un default a `market`
 * sería fail-open — quien olvide el campo obtiene en silencio la ruta que mueve dinero.
 */
export type PricingOverrideIntent = 'market' | 'graded_estimate';

/** `details` del `409 GRADED_ESTIMATE_SLAB_PUBLISHED` (contrato §M2). Accionable: dice CUÁNTAS
 *  piezas reales hay detrás de esa fila y cuáles son. */
export interface GradedEstimateSlabPublishedDetails {
  cardId: string;
  gradeKey: string;
  publishedSlabCount: number;
  inventoryItemIds: string[];
}

export interface GradedEstimateDTO {
  gradingCompany: 'PSA';
  /** "10" | "9" hoy; STRING abierto en el tipo (dial del servidor, no del cliente). */
  gradeValue: string;
  gradeKey: string;
  /**
   * §PSA-ACABADO (contrato §4): el estimado es POR ACABADO. Un acabado sin estimado no trae entrada;
   * jamás se muestra la cifra de otro acabado.
   */
  finish: Finish;
  estimate: PriceInfo;
}

export interface GroupedListingDTO {
  representativeInventoryItemId: string;
  card: CardDTO;
  /** §IDS.5 (v1.116⟨ids⟩): versión de la pieza/grupo (idioma + liga). Siempre presente. */
  version: VersionDTO;
  /** §IDS.5 (v1.116.1⟨ids⟩): acabado como lo nombra el cliente; texto por i18n. Siempre presente. */
  finishLabel: FinishLabel;
  productType: 'raw' | 'graded';
  finish: Finish;
  rawCondition?: RawCondition;
  gradeKey: string;
  gradingCompany?: GradingCompany;
  gradeValue?: string;
  stockCount: number;
  /**
   * §M10-IVA.3 — **sustituye a `salePriceCents`**. Semántica «desde» (el del representante = la
   * pieza más barata del grupo), **sin cambio**; lo que cambia es que **ya lleva el IVA dentro**.
   */
  displayPriceCents: number;
  /** §M10-IVA.3. Gobierna el rótulo; ⛔ no se supone. */
  ivaIncluded: boolean;
  /** §M10-IVA.3. La TASA. ⛔ NO es `ivaTransferPct`. */
  ivaRatePct: number;
  // v2.0 (P-48): el basis del REPRESENTANTE (la pieza más barata del grupo). Gobierna la regla de
  // visibilidad del bloque «Valor de mercado» en la ficha (§21.8). El basis EXACTO por pieza vive
  // en `units[]` (ListingDTO.priceBasis).
  priceBasis: PriceBasis;
  referenceValue: PriceInfo;
  /**
   * ⭐ v1.90⟨miv⟩ (ADITIVO, `API_CONTRACT §MIV.2`) — el mercado **CON IVA**, calculado en el servidor
   * (`marketDisplayCentsOf(referenceValue.referenceMxnCents, ivaRatePct)`). Presente ⇔
   * `referenceValue.referenceMxnCents` presente (⇔ `priceBasis === 'market'`). **Es la única cifra de
   * mercado que pinta la ficha.** Ausente ⇒ el bloque NO se pinta: ⛔ nunca se cae al neto
   * (`referenceValue` sigue NETO y ya no se pinta en la tienda). ⛔ No existe en
   * `GroupedListingSummaryDTO` ni en `ListingDTO`.
   */
  referenceDisplayCents?: number;
  currency: 'MXN';
  // v1.50.2: `gradingHighlight` YA NO VIVE AQUÍ — se movió a `GroupedListingSummaryDTO` (rejilla +
  // vitrina). Tras D2 este DTO es el de la FICHA, y la ficha lee `gradedEstimates` de la RAÍZ de
  // `GroupedListingDetailResponse` (más rico: PSA 10 y 9, y SIN gate de ROI). Leer el gancho desde
  // `listings[i]` queda DEROGADO por contrato v1.50.2.
}

// ===== v2.1.9 (D2): el DTO de la REJILLA de singles = `GroupedListingDTO` MENOS las dos señales
// de precio (`priceBasis`, `referenceValue`). TIPO PROPIO, no «los mismos campos opcionales»:
//   * §N.7 es literal — «Valor de mercado» vive SOLO en fichas. La rejilla no lo consume, así que
//     por la convención de DTOs cerrados el backend no lo emite (y la rejilla es la superficie de
//     cosecha masiva: emitir `priceBasis` por fila publicaría el mapa de qué cartas van por override).
//   * Un `priceBasis?` opcional sería reintroducir B-1: `undefined === 'market'` es SIEMPRE false,
//     o sea la regla apagada en verde. Con dos tipos, el compilador sostiene la diferencia.
export interface GroupedListingSummaryDTO {
  representativeInventoryItemId: string;
  card: CardDTO;
  /** §IDS.5 (v1.116⟨ids⟩): versión de la pieza/grupo (idioma + liga). Siempre presente. */
  version: VersionDTO;
  /** §IDS.5 (v1.116.1⟨ids⟩): acabado como lo nombra el cliente; texto por i18n. Siempre presente. */
  finishLabel: FinishLabel;
  /** §IDS.5: el `optionKey` de su entrada en `versions[]` de la ficha; el enlace de la teja lleva `?version=<esto>`. */
  versionOptionKey: string;
  productType: 'raw' | 'graded';
  finish: Finish;
  rawCondition?: RawCondition;
  gradeKey: string;
  gradingCompany?: GradingCompany;
  gradeValue?: string;
  stockCount: number;
  /** §M10-IVA.3 — **sustituye a `salePriceCents`**. Semántica «desde». **Ya lleva el IVA dentro.** */
  displayPriceCents: number;
  /** §M10-IVA.3. Gobierna el rótulo; ⛔ no se supone. */
  ivaIncluded: boolean;
  /** §M10-IVA.3. La TASA. ⛔ NO es `ivaTransferPct`. */
  ivaRatePct: number;
  currency: 'MXN';
  // v1.50.2 (ADITIVO): MARCADOR DE CURADURÍA de la TEJA de Compra y de la VITRINA del home. Vive
  // AQUÍ —y no en `GroupedListingDTO`— porque la unidad de render de las dos superficies de
  // PROMOCIÓN es la teja de la rejilla: un solo componente, cero drift.
  //   * Admisión al Summary pese a D2: D2 protege la ECONOMÍA DE ENUMERAR, y ese argumento decae
  //     cuando existe un enumerador público del propio campo — aquí existe y lo construimos a
  //     propósito (`?gradingHighlight=true&sort=grading_showcase`), así que publicar la cifra por
  //     fila NO crea capacidad nueva. Además `GradedEstimateDTO` no tiene `source` ni `priceBasis`.
  //   * PRESENCIA ⇔ ELEGIBILIDAD: se emite SOLO si el gate de ROI sobre PSA 9 se cumple Y la cifra
  //     pasa el gate de CONFIANZA (frescura + origen + magnitud, v1.50.2), todo server-side.
  //     No existe `eligible: boolean` y NUNCA llega vacío (`[]`); ausente ⇒ el front no pinta NADA
  //     (ni contenedor, ni skeleton, ni «—», ni $0, ni «pendiente»).
  //   * Contenido = los grados que el BADGE pinta (dial `highlightGrades`; hoy ["10"]). Es un arreglo
  //     justamente para que añadir PSA 9 al badge sea editar un dial, sin tocar el cliente.
  //   * Solo en grupos `productType:"raw"`.
  gradingHighlight?: GradedEstimateDTO[];
}

/**
 * v1.113⟨portada⟩ (§DYN.1/§DYN.2.1): tipo de lugar de una destacada. `new_arrival` ⇒ etiqueta «Recién llegada»
 * (posiciones 1-2). Clase E.
 */
export type FeaturedSlotKind = 'new_arrival' | 'pool';

/** §DYN.2.1: el DTO de la rejilla, sin cambios, + `featuredSlot`. */
export type FeaturedListingDTO = GroupedListingSummaryDTO & { featuredSlot: FeaturedSlotKind };

/**
 * `GET /catalog/featured` (§DYN.2.1, público). `businessDate` = día CDMX de la selección servida (`null` ⇔ no hay
 * ninguna); `data` en el orden de la selección, sin huecos, ≤ 20. `data: []` es un estado correcto (I-1: ⛔ nunca se
 * rellena con «las más caras»).
 */
export interface FeaturedResponse {
  businessDate: string | null;
  data: FeaturedListingDTO[];
}

/** v1.113⟨portada⟩ (§DYN.2.5/§DYN.5.8). */
export type DataHealthStatus = 'ok' | 'stale' | 'never';

export interface GroupedListingListResponse {
  data: GroupedListingSummaryDTO[];
  page: number;
  pageSize: number;
  total: number;
}

// Ficha (GET /catalog/cards/:cardId): los grupos vendibles de la carta + `units` = TODAS las piezas
// vendibles por-pieza (ListingDTO, cheapest-first) para resolver el add-to-cart por `inventoryItemId`
// (carrito por-pieza) y exponer el `certNumber` de cada slab en graded. `units` NO es la grilla.
export interface GroupedListingDetailResponse {
  card: CardDTO;
  /** QA-PRM-UX (contrato v1.x P-PROMOS): true ⇔ el producto está en `PRICE_PENDING`; agotada = false y sin stock. El servidor lo calcula. */
  pricePending: boolean;
  listings: GroupedListingDTO[];
  units: ListingDTO[];
  /**
   * §IDS.5 (v1.116.1⟨ids⟩): opciones de versión, en el ORDEN del servidor (fila = producto × acabado, columna = idioma),
   * agotadas omitidas. La preselección D-IDS-4 la aplica el front (`lib/version.ts`). Opcional en el TIPO por resiliencia
   * ante un servidor anterior a §IDS: ausente ⇒ como `[]` (sin selector).
   */
  versions?: VersionOptionDTO[];
  // v1.44 (ADITIVO): estimados por grado de la FICHA, a nivel CARTA (no se cruzan con el acabado).
  //   * NO va gateado por el ROI (decisión del humano): se emite siempre que haya dato fresco. Una
  //     carta puede mostrar sus estimados en la ficha y NO estar destacada en Compra ni en el home —
  //     es el comportamiento buscado (informar ≠ promover), no un bug.
  //   * Los grados son INDEPENDIENTES entre sí: un grado sin dato o rancio no aparece en el arreglo.
  //   * Sin ningún grado ⇒ el campo se OMITE (nunca `[]`).
  //   * v1.50.2: los `listings[i]` YA NO traen `gradingHighlight` (se movió al Summary de la
  //     rejilla). La ficha se sirve SOLO de este campo.
  gradedEstimates?: GradedEstimateDTO[];
  /**
   * ⭐ v1.96⟨mkt-tienda⟩ (ADITIVO, `API_CONTRACT §MKT.A`, RAÍZ de la ficha de carta) — fecha `YYYY-MM-DD`
   * (America/Mexico_City) en la que el servidor resolvió el precio de ESTA respuesta. Misma semántica que
   * `SealedGroupDTO.pricedAsOf`: alimenta «precio al <fecha>» (SSR/ISR) y `priceValidUntil` del JSON-LD. Opcional en
   * el TIPO por resiliencia; el backend actual lo manda SIEMPRE.
   */
  pricedAsOf?: string;
  /**
   * ⭐ v1.96⟨mkt-tienda⟩ (ADITIVO, `API_CONTRACT §MKT.A`, RAÍZ) — URL ABSOLUTA de imagen para `og:image` (objetivo
   * ≥1200×630 NO garantizado). `null` ⇒ el frontend omite `og:image`.
   */
  ogImageUrl?: string | null;
}

/**
 * ⭐ v1.96⟨mkt-tienda⟩ (`API_CONTRACT §MKT.B`) — feed liviano (⛔ no paginado) de todo lo indexable, para que el
 * frontend genere `sitemap.xml`. Una entrada por ficha a la venta (carta publicada + grupo de sellado publicado).
 */
export interface SitemapEntry {
  type: 'card' | 'sealed';
  id: string;
  /** ISO date del `updatedAt` de la pieza (o `max(updatedAt, cambio de precio)` si fuese medible). */
  lastmod: string;
}
export interface SitemapResponse {
  items: SitemapEntry[];
  generatedAt: string;
}

// ---- Bóveda / portafolio (contrato §3) ----
/** ⭐ v1.80.7 (§3): motivo de `withdrawable:false`; `null` ⇔ retirable. */
export type WithdrawableReason =
  | 'pending'
  | 'not_in_custody'
  | 'in_withdrawal'
  | 'origin_refunded'
  | null;

export interface HoldingDTO {
  inventoryItemId: string;
  folio: string;
  card: CardDTO;
  productType: ProductType;
  rawCondition?: RawCondition;
  sealedSubtype?: SealedSubtype;
  // v1.42 (BLOQ-2a): IDENTIDAD del sellado (presentes SOLO en productType='sealed'). El backend YA
  // RESUELVE el display server-side por la cascada §4.34a — el front NO recompone.
  //   sealedProductId    = FK → SealedProduct; `null` para sellado legacy sin ligar.
  //   sealedProductName  = nombre de display RESUELTO (SealedProduct vivo → snapshot → Card.name).
  //                        Nunca null en sellado (la cascada termina en Card.name NOT NULL).
  //   sealedImageUrl     = imagen RESUELTA (SealedProduct.imageUrl → snapshot → Card.imageSmallUrl → null).
  //   sealedCondition    = condición del sellado (mint | minor_box_damage).
  // El front pinta la CAJA sellada, no el single ancla: nombre = sealedProductName ?? card.name,
  // imagen = sealedImageUrl ?? card.imageSmallUrl. raw/graded NO traen estos campos.
  sealedProductId?: string | null;
  sealedProductName?: string;
  sealedImageUrl?: string | null;
  sealedCondition?: SealedCondition;
  // v1.6-finish: acabado del holding; el referenceValue es el de ESE acabado. graded/sealed → "normal".
  finish: Finish;
  gradingCompany?: GradingCompany;
  gradeValue?: string;
  // v1.2: nº de certificado PSA/CGC para gradeadas en bóveda.
  certNumber?: string;
  ownershipStatus: OwnershipStatus;
  status: InventoryStatus;
  referenceValue: PriceInfo;
  // v1.17-withdrawal-lifecycle (contrato §3): etapa del envío ACTIVO del item (derivada del join
  // InventoryItem → ShipmentItem → ShipmentRequest). `null` = sin envío activo. El front pinta el
  // badge "EN RETIRO" cuando `shipmentState !== null`.
  // Retiro: las piezas pasan `in_custody → withdrawn` al pasar el envío a `enviado` (§RETIRO-SALIDA), no al entregarse; `entregado` solo mueve las piezas que sigan `in_custody` (B1, retiros viejos). Directo: `enviado` ⇒ `shipped`, `entregado` ⇒ `delivered`. Si el paquete vuelve, las cartas se regresan a mano (no hay botón).
  shipmentState: ShipmentActiveStage | null;
  // v1.17: id de la ShipmentRequest activa para deep-link al rastreo (GET /shipments/:id); null si no
  // hay envío activo.
  activeShipmentId: string | null;
  // v1.17: flag AUTORITATIVO para habilitar/deshabilitar RETIRAR (fuente única de verdad). `true` solo
  // si `ownershipStatus='settled' && shipmentState=null` (mismo criterio del backend). Evita descubrir
  // el 409/422 al intentar.
  withdrawable: boolean;
  /**
   * ⭐ v1.80.7 (§3, ADITIVO, clave siempre presente): POR QUÉ `withdrawable` es `false`. Invariante del
   * contrato: **`withdrawable === (withdrawableReason === null)`**. Sale del MISMO cuerpo que calcula el
   * flag (`vault.service`), en este orden (la primera condición que falla nombra el motivo):
   *   `pending` ⇔ `ownershipStatus ≠ 'settled'` · (`replacing` retirado del cliente: `_4` §4.1)
   *   `not_in_custody` ⇔ `status ≠ 'in_custody'` · `in_withdrawal` ⇔ `shipmentState ≠ null`
   *   · `origin_refunded` ⇔ la compra de origen se está reembolsando (`ITEM_ORIGIN_REFUNDED`).
   * Es la PROYECCIÓN de los rechazos de `classifyItems` (⛔ no una segunda regla). El front pinta el chip
   * «Compra en reembolso» (§37.10d) SOLO con `origin_refunded`; los otros
   * tres solo apagan RETIRAR con su hint de siempre.
   */
  withdrawableReason: WithdrawableReason;
}

export interface PortfolioSummary {
  totalValueMxnCents: number;
  pendingPriceCount: number;
  currency: 'MXN';
}

export interface HoldingsResponse {
  data: HoldingDTO[];
  portfolio: PortfolioSummary;
}

// ---- Checkout / órdenes (contrato §4) ----

/**
 * v1.51-c (contrato §4, NORMATIVO; ARCHITECTURE §5.2 y §5.2.9) — los HECHOS CONGELADOS
 * (clase F, §5.2.2) de una línea de compra: se persisten en `OrderItem.cardSnapshot` al
 * cobrar y un re-sync de catálogo NO los cambia. NO se re-derivan nunca.
 *
 * Este tipo no se usa suelto: se usa a través de sus dos formas hermanas de abajo. Cuál
 * toca depende de DÓNDE nacen los hechos, y esa es toda la doctrina de §5.2.9:
 *
 *   - nacen en la misma petición (los dos quotes) ⇒ `OrderItemCardDTO`, completos;
 *   - se LEEN del JSON persistido (`GET /orders/:orderId`) ⇒ `HistoricalOrderItemCardDTO`,
 *     donde CUALQUIERA puede faltar, porque `cardSnapshot` es una columna `Json` que
 *     PostgreSQL no valida y el blob de un pedido antiguo lo escribió una versión anterior
 *     de nuestro propio código.
 *
 * NINGUNA de las dos es un `CardDTO` y está PROHIBIDO tiparlas como tal: no traen `id`,
 * `externalId`, `imageLargeUrl`, `rarity`, `supertype`, `subtypes`, `setId`, `numberSort`,
 * `numberPrefix`, `availableFinishes` ni `displayFinishes`. Ese tipo falso —prometer campos
 * que el backend nunca envió en esa posición— es lo que dejó el hueco gris de la miniatura y
 * escondió el sufijo de condición durante un release entero. Quien necesite el `CardDTO`
 * completo lo pide por `GET /catalog/cards/:cardId` — PERO NUNCA para rellenar un hecho
 * congelado que falta (§5.2.9(c)): eso es re-resolver desde el cliente, la misma violación
 * de §5.2.2 por la puerta de atrás.
 */
export interface FrozenCardFacts {
  cardId: string;
  name: string;
  /** AUSENTE (no `null`) si la carta no tenía set al congelar: sale de `card.set?.name`. */
  setName?: string;
  number: string;
  /** OJO: `productType` y `rawCondition` viajan DENTRO de `card`, NO al nivel del ítem. */
  productType: ProductType;
  /**
   * v1.51-c: clave SIEMPRE presente, valor `null` fuera de raw. El checkout los congela tal
   * cual salen de columnas NULLABLES de `InventoryItem`, así que viajan como `null`, NO
   * omitidos. PROHIBIDO usar `'rawCondition' in card` como discriminante de «es sellado»:
   * el discriminante es `productType`. Único valor "NM"; el label legible vive en i18n.
   */
  rawCondition: RawCondition | null;
  /** v1.51-c: clave SIEMPRE presente; `null` fuera de graded. */
  gradingCompany: GradingCompany | null;
  /** v1.51-c: clave SIEMPRE presente; `null` fuera de graded. */
  gradeValue: string | null;
  /** v1.94 (§4), tipado en v1.106: SOLO `productType='sealed'`. Identidad (FK → SealedProduct); `null` = sin ligar. */
  sealedProductId?: string | null;
  /** v1.94 (§4), tipado en v1.106: SOLO `productType='sealed'`. Nombre resuelto (cascada §4.34a). */
  sealedProductName?: string;
}

/**
 * PRESENTACIÓN RESUELTA EN LECTURA (clase P, §5.2.3): NO se persiste, se resuelve por join
 * sobre `cardId`. Clave SIEMPRE presente en las TRES superficies, valor NULLABLE. `null` es
 * legítimo (la fila `Card` puede no existir, su columna ser nula, o el blob histórico no
 * traer `cardId` con el que unir): el front pinta placeholder, no es error, no se reintenta
 * y no bloquea el checkout ni el pedido. PROHIBIDO construir la URL por plantilla (§5.2.5).
 */
export interface ResolvedCardImage {
  imageSmallUrl: string | null;
}

/**
 * Forma COMPLETA (contrato §4). SOLO los dos quotes: `POST /checkout/quote` y
 * `POST /checkout/guest/quote`. Ahí los ocho hechos están garantizados porque nacen en la
 * misma petición desde la pieza viva (columnas `NOT NULL`), no se leen de un blob.
 */
export type OrderItemCardDTO = FrozenCardFacts & ResolvedCardImage;

/**
 * Forma TOLERANTE (contrato §4 «Tolerancia del histórico»; ARCHITECTURE §5.2.9). SOLO
 * `GET /orders/:orderId`, la única superficie que lee del HISTÓRICO.
 *
 * CUALQUIERA de los ocho hechos puede faltar —incluidos `cardId`, `name`, `number` y
 * `productType`—: un blob ausente, no-objeto o vacío rinde `card` con SOLO `imageSmallUrl:
 * null`, y sigue siendo `200`. `imageSmallUrl` no puede faltar: se resuelve en lectura.
 *
 * Deber del cliente, por campo (contrato §4, punto 4) — implementado en
 * `src/lib/historical-card.ts` y ejercido por `OrderDetailView`:
 *   - `name` ausente ⇒ etiqueta neutra de i18n (`orders.item.unknownCard`). NUNCA cadena
 *     vacía, ni `"undefined"`, ni la línea desaparecida: la línea SE PINTA IGUAL, porque
 *     tiene importe (y el importe no vive en el blob: es columna propia de `OrderItem`).
 *   - `number`/`setName` ausentes ⇒ se OMITE ese fragmento (nada de «#» ni «· » huérfanos).
 *   - `productType` ausente ⇒ no se infiere; se omiten los adornos que dependen de él.
 *   - `cardId` ausente ⇒ no hay enlace a la ficha, y la imagen es `null` por construcción.
 *   - `rawCondition`/`gradingCompany`/`gradeValue` ausentes **o `null`** ⇒ se omite el chip.
 *
 * ⛔ PROHIBIDO rellenar un hueco con `GET /catalog/cards/:cardId` (ni con ninguna otra
 * consulta): el catálogo dice cómo se llama esa carta HOY, no qué decía el pedido cuando se
 * pagó. Un hueco honesto es preferible a un dato inventado dentro de un registro probatorio.
 */
export type HistoricalOrderItemCardDTO = Partial<FrozenCardFacts> & ResolvedCardImage;

/**
 * Línea de un QUOTE (contrato §4): `{ inventoryItemId, card: OrderItemCardDTO,
 * unitPriceCents }` — TRES claves, ni una más. El backend lo fija con
 * `expect(preview).not.toHaveProperty('productType')`. Forma COMPLETA: los quotes construyen
 * los hechos en la misma petición.
 */
export interface OrderItemPreview {
  inventoryItemId: string;
  card: OrderItemCardDTO;
  unitPriceCents: number;
  /** §IDS.5 (v1.116⟨ids⟩): versión de la pieza/grupo (idioma + liga). Siempre presente. */
  version: VersionDTO;
  /** §IDS.5 (v1.116.1⟨ids⟩): acabado como lo nombra el cliente; texto por i18n. Siempre presente. */
  finishLabel: FinishLabel;
  /**
   * v1.68.1 (§4-R.5): la pieza está `reserved` por una orden `pending` PROPIA (viva o vencida sin
   * barrer). **Omitido cuando es falso.** ⛔ El front NUNCA la poda: es justo la que `session`
   * reutiliza (`200 reused`) o sustituye (`201`).
   */
  reservedByYou?: true;
  /** 💰 §DSC.6 (v1.110): con un código `applied`, el descuento POR UNIDAD (solo si > 0; `unitPriceCents` ya es el cobrado). */
  unitDiscountCents?: number;
  /** 💰 §DSC.6 (v1.110.3): el precio por unidad ANTES del descuento (= cobrado + rebaja), lo proyecta el servidor; solo con rebaja > 0. ⛔ El front no lo suma (DCO-F6). */
  unitPriceBeforeDiscountCents?: number;
}

/**
 * v1.68.1 (§4-R.5): la reserva propia que pesa sobre el carrito, o `null`. SIEMPRE presente en los
 * dos quotes. Con `coversCart: true` y `expired: false` los precios del quote son los CONGELADOS de
 * esa orden (lo que el PI cobra); con `coversCart: false` o `expired: true`, precios en lectura (la
 * sesión sustituirá y re-preciará). `expired` = `reservedUntil <= now()` y aún no barrida.
 */
export interface OwnReservationDTO {
  orderId: string;
  orderNumber: string | null;
  reservedUntil: string;
  expired: boolean;
  coversCart: boolean;
}

/**
 * Línea de `GET /orders/:orderId` (contrato §4, v1.51-c). MISMAS tres claves que el quote,
 * pero `card` es la forma TOLERANTE: esta superficie LEE del blob persistido y no puede
 * prometer lo que el blob quizá no traiga. `unitPriceCents` NO vive en el blob (columna
 * propia de `OrderItem`), así que un snapshot incompleto no mueve un centavo.
 */
export interface OrderItemDTO {
  inventoryItemId: string;
  card: HistoricalOrderItemCardDTO;
  unitPriceCents: number;
  /** §IDS.5: versión CONGELADA en el `OrderItem` (no de la pieza). Opcional en el tipo: pedido de un servidor anterior ⇒ inglés sin liga. */
  version?: VersionDTO;
  /** §IDS.5: acabado de cliente congelado (`OrderItem.finish` + `stampLabel`). */
  finishLabel?: FinishLabel;
  /** v1.80 (§M4-SHIP.10): «no salió · te devolvimos MX$X». Solo filas `submitted|succeeded`. */
  refund?: CustomerItemRefundInfo | null;
  /**
   * 💰 §DSC.6 «Dónde se ve el pedido» (v1.110, criterio 914): la rebaja POR UNIDAD, solo si > 0 (I-1: sin código, la clave
   * se omite). `unitPriceCents` es lo COBRADO (I-3); el exhibido lo da el servidor en `unitPriceBeforeDiscountCents` (v1.110.3).
   */
  unitDiscountCents?: number;
  /** 💰 §DSC.6 (v1.110.3): el precio por unidad ANTES del descuento (= cobrado + rebaja), lo proyecta el servidor; solo con rebaja > 0. ⛔ El front no lo suma (DCO-F6). */
  unitPriceBeforeDiscountCents?: number;
  /**
   * §BOVEDA-WA-ACC_4 §4.1 (excepción del dueño) / §4.2: estado de la línea sin jerga. El reemplazo y el faltante en curso
   * NO existen para el cliente (⛔ `replacement`, `replacedCard`, valor `replaced`): se ven como `ready`. `refunded` solo con
   * reembolso `succeeded`, con `refundedCents`. Ausente ⇒ servidor anterior.
   */
  lineStatus?: 'ready' | 'preparing' | 'refunded';
  /** §4.1: monto devuelto de la línea (solo con `lineStatus: 'refunded'`); lo manda el servidor. */
  refundedCents?: number;
}

/**
 * v1.21.3-quote-prune — ítem de carrito podado por los DOS endpoints de QUOTE (§4 y
 * §4-G.1). SOLO quote: los endpoints de session NO lo usan (siguen estrictos).
 * `cardName` = nombre de la carta si la pieza aún existe en BD (aunque ya no esté
 * disponible); `null` si el `inventoryItemId` ya no resuelve (pieza borrada). El front
 * lo usa para el aviso «X ya no está disponible y se quitó de tu carrito» y para PODAR
 * el localStorage antes de llamar a session.
 */
export interface UnavailableCartItemDTO {
  inventoryItemId: string;
  cardName: string | null;
}

export interface CheckoutQuoteResponse {
  /** §CREDITO-TIENDA §6: `null`/ausente ⇒ sin saldo (o servidor anterior): no se pinta nada. */
  storeCredit?: StoreCreditQuoteDTO | null;
  items: OrderItemPreview[];
  breakdown: BreakdownDTO;
  /** SIEMPRE presente (v1.21.3); `[]` cuando todo el carrito resuelve. */
  unavailableItems: UnavailableCartItemDTO[];
  /**
   * v1.68.1: SIEMPRE presente en el contrato (`null` sin reserva propia). Opcional en el tipo solo
   * mientras B-1e aterriza: contra un backend anterior no se pinta nada (misma norma que `reused`).
   */
  ownReservation?: OwnReservationDTO | null;
  /** 💰 §DSC.6 (v1.110): presente SOLO si el request trajo `discountCode` (I-1). */
  discount?: DiscountQuoteDTO;
  /** §BOVEDA-WA-ACC 2.1 (aditivas): con cuenta, accesorios y paquetes a bóveda; misma forma que la cotización de invitado. */
  accessoryLines?: QuoteAccessoryLineDTO[];
  energyBundles?: EnergyBundleDTO[];
  unavailableAccessories?: UnavailableAccessoryDTO[];
  unavailableBundles?: UnavailableBundleDTO[];
}

export interface CheckoutSessionResponse {
  /** §CREDITO-TIENDA §6: con `cardCents = 0` NO viaja `stripe` (ya quedó pagado). */
  storeCredit?: StoreCreditSplitDTO | null;
  orderId: string;
  /** v1.68 (§4-R.2): folio legible; ya viajaba en §4-G.2 y ahora también aquí. */
  orderNumber?: string;
  breakdown: BreakdownDTO;
  stripe?: { paymentIntentId: string; clientSecret: string };
  /** §SPEI B.3: con `spei`, las instrucciones de transferencia (sin `clientSecret`). */
  payment?: SpeiPaymentDTO;
  fulfillment?: OrderFulfillment;
  /**
   * v1.68 (§4-R.2) — **`true` SOLO en el `200` de REUSO**: la misma orden y el MISMO PaymentIntent
   * del intento anterior del mismo cliente (no se cobra dos veces; el `breakdown` es el congelado
   * de esa orden). Los tres campos son ADITIVOS (backend B-1b aterriza en paralelo): opcionales en
   * el tipo para que contra un backend anterior la vista NO pinte nada — nunca una reserva o una
   * cuenta atrás inventadas.
   */
  reused?: boolean;
  /** v1.68: hasta cuándo es tuya la reserva (ISO, `now()+ORDER_RESERVATION_TTL_MIN`). */
  reservedUntil?: string;
  /** v1.68: órdenes propias `pending` que este intento SUSTITUYÓ (`[]` si ninguna). */
  supersededOrderIds?: string[];
  /** 💰 §DSC.6 (v1.110): solo con un código aplicado (forma `applied`). */
  discount?: DiscountAppliedDTO;
}

export interface OrderSummaryDTO {
  id: string;
  /** §BOVEDA-WA-ACC_3 §3.2 (BWA-75): Σ `quantity` de las líneas de accesorios (paquete = 1). Ausente o 0 ⇒ no se pinta. */
  accessoryUnits?: number;
  userId?: string;
  /**
   * Folio legible (`TCG-000123`, columna `Order.orderNumber` desde v1.21). **Contrato v1.68
   * (§4-R.5 / §11): `GET /orders` lo emite SIEMPRE como `string | null`** (cierra la petición de
   * FRONTEND_NOTES §68.4-1). `null` = pedido anterior al folio; la columna PEDIDO cae entonces al
   * `id`. Se deja opcional en el tipo solo porque `AdminOrderDTO` hereda de aquí y §11 admin no
   * lo garantiza.
   */
  orderNumber?: string | null;
  status: OrderStatus;
  totalCents: number;
  createdAt: string;
  settledAt?: string;
  /**
   * v1.68 (§4-R.5): presente **SOLO con `status: 'pending'`** — hasta cuándo las piezas del
   * pedido siguen reservadas a su nombre. Con esto `/orders` ofrece «Reanudar pago»: el front
   * vuelve a `/checkout` con los `items[].inventoryItemId` del pedido y `POST /checkout/session`
   * responde `200 reused` (no hay endpoint de «reanudar»: reanudar ES reintentar).
   */
  reservedUntil?: string;
  /** §LAK A.2 / §SPEI B.3 (aditivos): ausentes = `ship` y `card`. */
  fulfillment?: OrderFulfillment;
  paymentMethod?: PaymentMethodKind;
  /** §SPEI B.3: mientras `pending`, mismo bloque de instrucciones (CLABE, monto restante, vencimiento). */
  payment?: SpeiPaymentDTO;
  speiReceivedCents?: number;
  paymentExpiresAt?: string;
  /** §LAK A.2: solo en pedidos pagados y no entregados. */
  pickup?: OrderPickupDTO;
  /**
   * v1.80.2 (§M4-SHIP.16), aditivo: el estado PÚBLICO (mismo cuerpo que el seguimiento del invitado,
   * §4-G.5) y el modo. La lista titula con `publicStatus` cuando viene; ⛔ nunca «Liquidada» al cliente.
   */
  publicStatus?: GuestOrderPublicStatus;
  fulfillmentMode?: FulfillmentMode;
}

export interface OrderDetailDTO {
  /** §CREDITO-TIENDA §6: cómo se pagó (crédito / tarjeta). */
  storeCredit?: StoreCreditSplitDTO | null;
  id: string;
  /** D9: marca de convención de la comisión (ver `FeeConvention`). Opcional en el tipo mientras el servidor la publica. */
  feeConvention?: FeeConvention;
  /** v1.68 (§4-R.5): `string | null`, misma semántica que en `OrderSummaryDTO`. */
  orderNumber?: string | null;
  status: OrderStatus;
  createdAt: string;
  settledAt?: string;
  /** v1.68 (§4-R.5): solo con `status: 'pending'` (ver `OrderSummaryDTO.reservedUntil`). */
  reservedUntil?: string;
  /**
   * v1.80.2 (§M4-SHIP.16) — `CustomerOrderDetailAdditions`, aditivo: la pantalla titula con
   * `publicStatus` (⛔ nunca con `status`: «LIQUIDADA» es un término interno de dinero) y pinta el
   * bloque de envío con `shipment` (`null` ⇔ `vault`, o directo aún sin envío). Opcionales en el
   * tipo: contra un backend anterior se cae al rótulo neutro, nunca a `status`.
   */
  fulfillmentMode?: FulfillmentMode;
  publicStatus?: GuestOrderPublicStatus;
  shipment?: CustomerOrderShipmentDTO | null;
  breakdown: BreakdownDTO;
  /**
   * v1.51-c: NO es la forma del quote. `card` es `HistoricalOrderItemCardDTO` (tolerante):
   * cualquier hecho congelado puede faltar. Tiparlo como `OrderItemPreview` era el mismo
   * defecto del `CardDTO` falso, por el otro lado — un tipo de cliente prometiendo
   * `name: string` cuando el backend puede no enviarlo (la línea salía MUDA: `[""]`).
   */
  items: OrderItemDTO[];
  cfdiStatus: CfdiStatus;
  invoiceRequested: boolean;
  /** 💰 §DSC.6 (914): solo si la orden lleva código (`DiscountRedemption`); sin él, la clave se omite (I-1). */
  discount?: OrderDiscountDTO;
  /** §BOVEDA-WA-ACC_3 §3.2 + _4 §4.3 (BWA-74/80): accesorios y energías del pedido, con faltante y reembolso. `[]` o ausente ⇒ nada. */
  accessoryLines?: CustomerOrderAccessoryLineDTO[];
  /** §BOVEDA-WA-ACC_4 §4.2 (espejo, nuevos): envío cobrado, reembolsos con monto y estado, retiros/envíos y estado de la bóveda. */
  shippingFeeCents?: number;
  refunds?: CustomerOrderRefundDTO[];
  refundedCents?: number;
  shipments?: CustomerOrderShipmentRowDTO[];
  /** §4.2 (BWA-81): `status` crudo (`pending|placed|cancelled`) solo para lógica; el front pinta `label` (ES de cliente), ⛔ nunca el enum. */
  vaultStatus?: { status: string; label: string; cancelReason?: string };
  /** §4.2: piezas del pedido a bóveda con su estado en lenguaje de cliente (⛔ sin folio ni `orderItemId`). */
  vaultPieces?: CustomerOrderVaultPieceDTO[];
  /** §4.2: partes SPEI devueltas a mano (monto y estado; ⛔ sin CLABE, actor ni notas). */
  manualRefunds?: CustomerOrderManualRefundDTO[];
  manualRefundedCents?: number;
}
export interface CustomerOrderVaultPieceDTO {
  inventoryItemId: string;
  cardName: string;
  physical: { state: 'in_drawer' | 'in_withdrawal' | 'withdrawn' | 'returned' | 'preparing' };
  /** §4.2 (BWA-81): retiro de la pieza (en retiro o cancelado). `statusLabel`/`cancelLabel` ya vienen en ES; ⛔ no pintar `status`/`cancelReason`. */
  withdrawal?: { id: string; status: string; statusLabel: string; cancelReason?: string; cancelLabel?: string };
}
export interface CustomerOrderManualRefundDTO {
  amountCents: number;
  /** §CREDITO-TIENDA §6: parte en crédito y parte que se transfiere. */
  creditCents?: number;
  transferCents?: number;
  /** `_4` §4.1: solo se mandan devoluciones ya pagadas (`paid`); pendientes y canceladas no existen para el cliente. */
  state: 'paid';
}

// ---- Retiros / envíos (contrato §5) ----
export interface ShipmentQuoteResponse {
  breakdown: BreakdownDTO;
  eligibleItemIds: string[];
  ineligible: { inventoryItemId: string; reason: string }[];
  /** 💰 §DSC.6/§DSC.8 (v1.110): presente SOLO si el request trajo `discountCode`. */
  discount?: DiscountQuoteDTO;
  /** §BOVEDA-LAK: `pickup_lak` ⇒ recoger en Lak, desglose en ceros (el servidor manda). */
  fulfillment?: 'ship' | 'pickup_lak';
}

/** §BOVEDA-LAK 3.1: dirección de Lak + enlace de WhatsApp (cuenta de trabajo) con el folio; solo mientras está por recoger. */
export interface VaultPickupDTO {
  address: string;
  whatsappUrl: string;
}

export interface ShipmentCreateResponse {
  shipmentId: string;
  status: ShipmentStatus;
  breakdown: BreakdownDTO;
  /**
   * 💰 §DSC.8 (v1.110): `null` con un código de envío gratis (variante (a), total MX$0.00): la solicitud nace en
   * `picking`, sin PaymentIntent y sin pantalla de cobro.
   */
  stripe: { paymentIntentId: string; clientSecret: string } | null;
  /** 💰 §DSC.8: solo con un código aplicado. */
  discount?: DiscountAppliedDTO;
  /** §BOVEDA-LAK: retiro de Lak (nace en `picking`, `stripe:null`, sin cobro). */
  fulfillment?: 'ship' | 'pickup_lak';
  pickup?: VaultPickupDTO;
}

/**
 * Retiro/envío del cliente (contrato §5 · GET /shipments listMine y GET /shipments/:id).
 * v1.17-withdrawal-lifecycle norma y enriquece el shape (== `ClientShipmentDTO` del contrato) para
 * que el cliente rastree qué cartas van en cada retiro y su etapa/guía. Los campos enriquecidos son
 * OPCIONALES para tolerar productores/mocks parciales (p. ej. la respuesta de captura de guía en M4).
 */
export interface ShipmentDTO {
  id: string;
  /** §RETIRO-PAGO §8: convención de IVA de la fila. Opcional: un servidor anterior no la manda. */
  priceConvention?: PriceConvention;
  status: ShipmentStatus;
  trackingNumber?: string;
  carrier?: string;
  createdAt: string;
  // v1.17: dirección MX (snapshot). Forma abierta (line1/city/state/postalCode/…); el front la lee
  // de modo defensivo. Sin PII sensible (es la dirección de envío del propio usuario).
  addressSnapshot?: AddressDTO | Record<string, unknown>;
  // v1.17: total del envío desglosado (tarifa + IVA + fee de procesamiento). No expone `shippingCostCents`
  // (costo interno del carrier).
  shippingFeeCents?: number;
  ivaCents?: number;
  processingFeeCents?: number;
  totalCents?: number;
  // ⭐ §19.12 (aditivo, `ClientShipmentDTO`): liga solo si Skydropx la dio; movimientos sin códigos.
  trackingUrl?: string;
  timeline?: CustomerTimelineEventDTO[];
  /** §BOVEDA-LAK: `pickup_lak` ⇒ sin guía ni cobro de envío; `pickup` solo si aún no se entrega; `pickupDeliveredAt` = comprobante. */
  fulfillment?: 'ship' | 'pickup_lak';
  pickup?: VaultPickupDTO;
  pickupDeliveredAt?: string;
  // v1.17: timestamps por etapa (para la línea de tiempo del rastreo). `requestedAt` == alta del retiro.
  requestedAt?: string;
  pickingAt?: string;
  shippedAt?: string;
  /** §2.6d (BWA-33/34): motivo de un retiro `cancelado` (`emptied_by_refund` = quedó sin unidades por reembolso). */
  cancelReason?: string | null;
  /** §2.6d: accesorios del retiro con su faltante (cliente). */
  vaultAccessoryLines?: ClientShipmentAccessoryLineDTO[];
  /** Σ reembolsado por Stripe sobre el cobro del envío (`refundedCents` del servidor). */
  refundedCents?: number;
  // WS-F F6: fecha de entrega real (backend `toClientShipment.deliveredAt`). Ancla la ventana de
  // 7 días para abrir una disputa de condición. Presente solo cuando el envío llegó a `entregado`.
  deliveredAt?: string;
  // WS-F F6: `productType` por ítem alimenta el UI-gate de disputa (graded NO aplica → 422 NOT_RAW).
  // v1.17: `finish` por ítem (acabado de la copia física). Opcional: el listado crudo puede omitir
  // `productType`/`finish`/`folio`/`card`; cuando falta, el backend es la autoridad.
  // v1.51-b (misma doctrina, otro DTO): `card` de un envío es `ClientShipmentItemDTO.card`
  // del contrato §5 —CINCO campos— y NO un `CardDTO`. Tiparlo como `CardDTO` prometía
  // `imageLargeUrl`/`rarity`/`availableFinishes` que esta ruta nunca envía. Las vistas solo
  // leen `name`/`setName`/`number`/`imageSmallUrl`, así que no había bug visible: se corrige
  // el tipo para que no lo haya mañana.
  items: {
    inventoryItemId: string;
    folio: string;
    card: { id: string; name: string; setName: string; number: string; imageSmallUrl: string };
    productType?: ProductType;
    finish?: Finish;
    // v1.80 (§M4-SHIP.10): la carta que no salió y se reembolsó (solo filas `submitted|succeeded`).
    refund?: CustomerItemRefundInfo | null;
  }[];
}

/**
 * Fila de la COLA ADMIN de envíos (contrato §M4 · GET /admin/shipments — envíos de CLIENTES).
 * El backend devuelve la fila cruda de ShipmentRequest (incluye `requestedAt` en vez de
 * `createdAt` y `userId`); los items del listado NO traen carta/folio (solo ids).
 */
/**
 * Snapshot de dirección congelado en cada envío (contrato §5 v1.67: NUEVE campos, M-52).
 * `recipientName` viene poblado en toda fila nueva; `undefined`/`null` SOLO en retiros anteriores a
 * v1.67 (M4 pinta «Sin destinatario…», nunca `User.name` como sustituto).
 */
export interface AddressSnapshotDTO {
  /** Forma abierta (snapshots anteriores a M-52 traen 8 campos; M4 lee por clave). */
  [key: string]: unknown;
  recipientName?: string | null;
  line1: string;
  line2?: string | null;
  neighborhood?: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  phone: string;
}

/** Tipo de envío en la cola de M4 (contrato §M4 v1.21.2: se deriva de `Order.fulfillmentMode`). */
/** 💰 rev BSD-1 (errata BSD-1.3 punto 2): + `buylist_inbound` — la guía de ENTRADA del buylist (vendedor → tienda). */
export type AdminShipmentKind = 'vault_withdrawal' | 'guest_direct_ship' | 'buylist_inbound';

/**
 * 💰 rev BSD-1 (§BSD.5) — `AdminShipmentDTO.inbound`: solo en la guía de ENTRADA (`null` en salida). `sellerName` es una
 * SUGERENCIA para «Quién envía» (⛔ nunca se escribe sola, BX7); `destination` = la tienda (`skydropx_origin_snapshot`),
 * de SOLO LECTURA (BX4).
 */
export interface InboundShipmentBlockDTO {
  sellRequestId: string;
  sellerName: string;
  offerShippingFeeCents: number;
  offerGrossCents: number;
  destination: { name: string; street1: string; postalCode: string; state: string; city: string; neighborhood: string };
}

export interface AdminShipmentDTO {
  id: string;
  /** `null` en el envío directo de un invitado (contrato §M4 v1.21). */
  userId?: string | null;
  /**
   * v1.21 (aditivo): `vault_withdrawal` (`orderId == null`) | `guest_direct_ship` (resuelto por
   * `Order.fulfillmentMode`). Opcional en el tipo por tolerancia a filas antiguas; el backend lo
   * serializa siempre.
   */
  kind?: AdminShipmentKind;
  /** 💰 rev BSD-1 (§BSD.5): solo `kind='buylist_inbound'`; `null`/ausente en salida (o servidor anterior). */
  inbound?: InboundShipmentBlockDTO | null;
  orderId?: string | null;
  orderNumber?: string;
  guestEmail?: string;
  /**
   * @deprecated Contrato §M4 v1.67.1 (D-CTA-9): la fuente canónica del destinatario es
   * `addressSnapshot.recipientName`; este campo suelto es una proyección legado (v1.21, invitados) con
   * invariante `recipientName === addressSnapshot.recipientName`, y se retirará en una rev futura.
   * Ningún consumidor nuevo lo lee; M4 lo consulta DESPUÉS del snapshot.
   */
  recipientName?: string | null;
  /**
   * v1.67 (D-CTA-6): la pantalla M4 pinta destinatario + dirección desde aquí — canónico (v1.67.1). Misma tolerancia
   * de forma que `ClientShipmentDTO.addressSnapshot` (snapshots anteriores a M-52 traen 8 campos).
   */
  addressSnapshot?: AddressSnapshotDTO | null;
  status: ShipmentStatus;
  carrier?: string | null;
  trackingNumber?: string | null;
  requestedAt?: string;
  createdAt?: string;
  shippingFeeCents?: number;
  /** §PERSONA: envío que cobró el pedido (centavos, del servidor); alimenta la confirmación de «Entregado en persona». */
  shippingFeeChargedCents?: number;
  /** §LAK A.2: `pickup_lak` ⇒ etiqueta «Recoger en persona», sin guía; se cierra con «Entregado en persona». Ausente = `ship`. */
  fulfillment?: OrderFulfillment;
  /** §LAK A.5: a los 30 días sin recoger (`pickup_overdue`): etiqueta visible, no se cancela ni reembolsa solo. */
  pickupOverdue?: boolean;
  /** §SPEI B.3: `spei` + `pending` ⇒ «Esperando transferencia» (derivada; sin estado nuevo). */
  paymentMethod?: PaymentMethodKind;
  totalCents?: number;
  /** Costo real pagado a la paquetería (interno, v1.4-finance). */
  shippingCostCents?: number;
  items?: {
    id?: string;
    inventoryItemId: string;
    folio?: string;
    card?: CardDTO;
    // v1.80 (§M4-SHIP.10): solo en `/:id`.
    prepStatus?: PreparationItemStatus;
    missingReason?: MissingReason | null;
  }[];
  // ---- v1.80 (§M4-SHIP.10), aditivo ----
  /** EL COMPRADOR (§M4-SHIP.3). `null` ⇔ invitado (que ya trae `guestEmail` y `recipientName`). */
  customer?: CustomerRefDTO | null;
  preparedAt?: string | null;
  preparedBy?: { userId: string; name: string | null } | null;
  missingCount?: number;
  /** Solo en `/:id`. */
  refunds?: PaymentRefundDTO[];
  // ---- ⭐ Skydropx (contrato §M4-SHIP.19.7 / .19.19.7 / .19.20), aditivo y OPCIONAL en el tipo ----
  // Opcional porque el backend de la fase D todavía no existe: una fila sin estos campos es una fila
  // de hoy (guía manual, sin integración), y la pantalla la trata así (⛔ nunca inventa el dato).
  /** `null` ⇔ sin guía; `'manual'` ⇔ «Capturar a mano»; `'skydropx'` ⇔ comprada por la ventana. */
  labelSource?: ShipmentLabelSource | null;
  label?: ShipmentLabelDTO | null;
  carrierAlert?: { status: CarrierStatus; detail: string | null; at: string } | null;
  /**
   * §RASTREO-GUIAS-FUERA §7 (`API_CONTRACT_RASTREO_GUIAS_FUERA.md`): seguimiento de una guía de salida hecha fuera
   * del panel. `null` ⇔ no es guía a mano de salida. Opcional SOLO por un servidor anterior. ⛔ Nunca viaja al cliente.
   */
  externalTracking?: ExternalTrackingDTO | null;
  costAdjustments?: ShipmentCostAdjustmentDTO[];
  margin?: { chargedNetCents: number; costNetCents: number; marginCents: number } | null;
  /** §19.20.1: versión del snapshot (CAS de `PUT …/address`) y la ÚLTIMA corrección. */
  address?: ShipmentAddressStateDTO;
  /** §19.19.7: lo que la ventana puede ofrecer AL ACTOR (dial + rol + env). */
  labelOptions?: LabelOptionsDTO;
  /** §19.20.2 */
  labelPending?: LabelPendingDTO | null;
  labelAlert?: LabelAlertDTO | null;
  /**
   * 🔒💰 v1.80.12.8 (§M4-SHIP.19.28.11): nuestro folio del envío (`ENV-000045`), fila y detalle. Es de admin
   * (SK15/SDX-I-6): ⛔ ninguna superficie de cliente lo pinta. Opcional SOLO para un servidor anterior a `M-67`:
   * sin él se pinta lo de hoy (el uuid), ⛔ nunca vacío.
   */
  folio?: string;
  /**
   * 💰 v1.80.12.7 (§M4-SHIP.19.27.9) + v1.80.12.8 (`auto_not_sent`): la última liberación de las últimas 24 h si el
   * envío quedó sin guía y sin reclamo. **Solo en el detalle** y en la respuesta de `label/release`. ⛔ Sin importes.
   */
  lastLabelRelease?: LabelReleaseDTO | null;
}

/** §RASTREO-GUIAS-FUERA §7: estado DERIVADO por el servidor; la pantalla solo lo traduce (textos de §8). */
export type ExternalTrackingState =
  | 'off'
  | 'waiting'
  | 'following'
  | 'unsupported_carrier'
  | 'not_found'
  | 'carrier_unavailable'
  | 'old_events'
  | 'stopped'
  | 'duplicate_number';
export interface ExternalTrackingDTO {
  state: ExternalTrackingState;
  lastStatus: CarrierStatus | null;
  lastStatusAt: string | null;
  checkedAt: string | null;
  /** Folio de otro envío con el mismo número de guía; solo con `duplicate_number`. */
  duplicateFolio: string | null;
}

/** §19.27.9 / §19.28.11 — cómo se soltó el último reclamo de compra. */
export type LabelReleaseVia = 'auto_verified' | 'auto_not_sent' | 'manual' | 'manual_verified';
export interface LabelReleaseDTO {
  at: string;
  via: LabelReleaseVia;
}

// ---- ⭐ Skydropx: la ventana «Capturar guía» (contrato §M4-SHIP.19.19 v1.80.11 + §19.20 v1.80.12) ----

/** §Enums `CarrierStatus` (los 12 valores de la referencia, §19.19.10). */
export type CarrierStatus =
  | 'created'
  | 'picked_up'
  | 'in_transit'
  | 'last_mile'
  | 'delivery_attempt'
  | 'delivered_to_branch'
  | 'delivered'
  | 'exception'
  | 'retained'
  | 'in_return'
  | 'destroyed'
  | 'canceled';
export const CARRIER_STATUSES: readonly CarrierStatus[] = [
  'created',
  'picked_up',
  'in_transit',
  'last_mile',
  'delivery_attempt',
  'delivered_to_branch',
  'delivered',
  'exception',
  'retained',
  'in_return',
  'destroyed',
  'canceled',
];
/** §PERSONA: `in_person` ⇔ entregado en persona (sin guía ni paquetería). */
export type ShipmentLabelSource = 'manual' | 'skydropx' | 'in_person';
export type ShippingIvaSource = 'provider' | 'computed' | 'manual';

/** §19.19.4 (sustituye la forma de §19.6) + `isPromo` de §19.20.4. */
export interface ShipmentRateDTO {
  rateId: string;
  carrierName: string;
  carrierLabel: string;
  serviceName: string;
  /** total (IVA incluido) + seguro. ⛔ La pantalla NO lo recompone del desglose (SK3). */
  priceCents: number;
  breakdown: {
    amountCents: number;
    extraFeesCents: number;
    ivaCents: number;
    serviceFeeCents: number;
    totalCents: number;
    insuranceCents: number;
  };
  ivaSource: 'provider' | 'computed';
  insuranceSource: 'quote' | 'tier_table';
  netCostCents: number;
  marginCents: number;
  days: number | null;
  deliveryKind: 'home' | 'branch' | 'unknown';
  pickup: boolean | null;
  planType: string | null;
  /** §19.20.4: lo decide el servidor (`isPromoPlan`); ⛔ la pantalla no mira `planType` para esto. */
  isPromo: boolean;
  dropoff: { name: string; address: string } | null;
  recommended: boolean;
  /** ⇔ `deliveryKind === 'branch'` */
  hidden: boolean;
}

export interface ShipmentQuoteDTO {
  quoteId: string;
  providerQuotationId: string;
  requestedAt: string;
  expiresAt: string;
  completed: boolean;
  reused: boolean;
  package: { code: string; label: string; lengthCm: number; widthCm: number; heightCm: number; weightKg: number };
  insurance: { insuredValueCents: number; coverageCents: number; costCents: number };
  charged: { grossCents: number; netCents: number };
  recommendedRateId: string | null;
  /**
   * §ENV3.8 (opcional por tolerancia a envíos sin cotización v3).
   * Lo que se le cotizó/cobró al cliente en compra a domicilio; `null`/ausente en envíos sin cotización v3.
   * `preselectedRateId` = la tarifa de este quote que casa con `serviceCode` (o el siguiente de `ship_service_order`
   * con `fallback: true`); la decide el servidor, ⛔ la pantalla no empareja servicios.
   */
  customerQuote?: {
    serviceCode: string;
    serviceName: string;
    /** `shippingFeeCents` cobrado al cliente. */
    chargedCents: number;
    /** `snapshot.costQuotedCents`: costo de la guía cotizado al cliente (sin el margen). */
    costQuotedCents: number;
    preselectedRateId: string | null;
    fallback: boolean;
  } | null;
  /** Ordenadas por `priceCents` asc (orden del servidor). */
  rates: ShipmentRateDTO[];
  excluded: { unavailable: number; noCoverage: number; notApplicable: number; multipackage: number; breakdownMismatch: number };
}

/** `POST …/quote` (§19.19.4): ⛔ sin `declaredValueCents`. */
export interface ShipmentQuoteRequest {
  packageCode?: string;
  force?: boolean;
}

/** `POST …/label` (§19.7): `expected*` = lo que el operador vio. */
export interface ShipmentLabelRequest {
  quoteId: string;
  rateId: string;
  expectedPriceCents: number;
  expectedMarginCents: number;
  confirmNegativeMargin?: boolean;
  confirmBranchDelivery?: boolean;
}

export interface ShipmentLabelDTO {
  source: 'skydropx';
  providerShipmentId: string;
  carrierName: string;
  serviceName: string;
  trackingNumber: string | null;
  /** `null` ⇔ Skydropx no la dio (decisión 4): ⛔ nunca se construye con la guía. */
  trackingUrl: string | null;
  /** ⇔ `labelUrl ≠ null` (la URL cruda nunca viaja). */
  labelAvailable: boolean;
  purchasedAt: string;
  chosenBy: { userId: string; name: string | null };
  chosenAt: string;
  chosen: ShipmentRateDTO;
  recommended: ShipmentRateDTO | null;
  wasRecommended: boolean;
  cost: {
    grossCents: number;
    ivaCents: number;
    ivaSource: ShippingIvaSource;
    insuranceCents: number;
    netCents: number;
    marginCents: number;
  };
  carrierStatus: CarrierStatus | null;
  carrierStatusAt: string | null;
  processing: boolean;
  canceledAt: string | null;
  cancelReason: string | null;
}

/** §M4-SHIP.19.22.4 (v1.80.12.2). Orden `chargedAt` asc; `[]` si no hay. ⛔ Sin `providerChargeId`. */
export type ShipmentCostAdjustmentKind = 'overweight' | 'extended_zone' | 'return' | 'other';
export interface ShipmentCostAdjustmentDTO {
  id: string;
  kind: ShipmentCostAdjustmentKind;
  /** Tal cual de Skydropx (p. ej. `ExtraCharge::Overweight`). */
  providerChargeType: string;
  /** BRUTO, IVA incluido (> 0). */
  amountCents: number;
  ivaCents: number;
  ivaSource: ShippingIvaSource;
  /** `amountCents − ivaCents` (lo calcula el servidor). */
  netCents: number;
  chargedAt: string;
  observedAt: string;
  note: string | null;
}

/** §19.19.7 */
export interface LabelOptionsDTO {
  provider: 'off' | 'skydropx';
  purchase: ShippingLabelPurchase;
  canPurchase: boolean;
  /**
   * 💰 v1.80.12.9 (§M4-SHIP.19.29.4, TG-1/TG-2): tope que ya se sabe sin el precio. `reissue` ⇔ el envío ya gastó su
   * recompra; `daily_spend` ⇔ lo gastado en 24 h ya llegó al tope (el caso que depende del precio solo se sabe al
   * pulsar: `403 LABEL_PURCHASE_LIMIT`). `null` para el dueño. ⛔ Sin cifra (SK11). Opcional: servidor anterior.
   */
  limit?: LabelPurchaseLimit | null;
}
/** §19.29.4 — `403 LABEL_PURCHASE_LIMIT {limit}` y `labelOptions.limit`. */
export type LabelPurchaseLimit = 'daily_spend' | 'reissue';
export interface LabelPurchaseLimitDetails {
  limit: LabelPurchaseLimit;
}
export type ShippingLabelPurchase = 'disabled' | 'super_admin_only' | 'operators';

/** §19.20.1 + §19.22.2 (v1.80.12.2). */
export interface ShipmentAddressStateDTO {
  /** ⇔ `missing.length === 0`. */
  complete: boolean;
  version: number;
  corrected: { at: string; by: { userId: string; name: string | null } } | null;
  /**
   * SIEMPRE presente (`[]` si completa), en orden fijo. Es la MISMA lista del `422 SHIPMENT_ADDRESS_INCOMPLETE
   * {missing}` de `quote`/`label`. La ventana decide con ella el modo del paso 1 (§43.2a).
   */
  missing: ShipmentAddressMissingField[];
  /**
   * v1.80.12.5 (§M4-SHIP.19.25.3): si la colonia del snapshot se comprobó contra el catálogo. Lo CALCULA el
   * servidor al leer (⛔ no se guarda; tras `PUT …/address` o al cargar el catálogo cambia solo). La ventana
   * lo usa para el aviso de revisión del paso 1 (§43.18m.6); ⛔ no bloquea nada. Opcional SOLO para un
   * servidor anterior a v1.80.12.5: sin el dato, cero marcas (UX-ADR-12).
   */
  neighborhoodCheck?: NeighborhoodCheck;
}
/** §M4-SHIP.19.25.1 — el resultado de `resolveAddressGeo` (casos 3 · 4 · 2). */
export type NeighborhoodCheck = 'in_catalog' | 'not_in_postal_code_list' | 'postal_code_not_in_catalog';
export type ShipmentAddressMissingField = 'recipientName' | 'line1' | 'neighborhood' | 'postalCode' | 'phone';

/**
 * §19.20.1 — `PUT /admin/shipments/:id/address`. v1.80.12.5 (§M4-SHIP.19.25.1): `neighborhood` de la lista
 * o escrita (texto 1..120, sin `422`), y gana **`city`/`state`** (obligatorios 1..120): el servidor solo los
 * escribe con el CP fuera del catálogo; con el CP en el catálogo pone los del CP. ⛔ Sin `country` ni `phone`
 * (P-ADR-1).
 */
export interface CorrectShipmentAddressReq {
  expectedAddressVersion: number;
  recipientName: string;
  line1: string;
  line2: string | null;
  postalCode: string;
  neighborhood: string;
  city: string;
  state: string;
  references: string | null;
}
export interface CorrectShipmentAddressRes {
  outcome: 'corrected' | 'unchanged';
  shipment: AdminShipmentDTO;
}

/** §19.20.2 */
export interface LabelPendingDTO {
  since: string;
  state: 'in_flight' | 'processing';
  carrierLabel: string | null;
  serviceName: string | null;
  chosenBy: { userId: string; name: string | null } | null;
  /** 💰 v1.80.12.6 (§19.26.5): el precio de la opción reclamada (lo que se ve en el panel de Skydropx). Opcional: servidor anterior. */
  priceCents?: number | null;
  /**
   * 🔒💰 v1.80.12.8 (§19.28.11): el token del reclamo vigente (`ENV-000045-01`); en pantalla va como
   * «Pedido ENV-000045-01» (el texto exacto de la etiqueta y del panel). `null` ⇔ la compra no llegó a llevar folio.
   */
  providerReference?: string | null;
  /** 💰 v1.80.12.7 (§19.27.9): `in_flight` ⇒ `since + T_UNKNOWN`; `processing` ⇒ `null`. */
  verifyingUntil?: string | null;
}
export type LabelAlertKind =
  | 'label_unknown'
  | 'label_processing_stuck'
  | 'label_cancel_failed'
  | 'label_live_on_cancelled'
  /** 🔒💰 v1.80.12.8 (§19.28.6): una guía pagada de un intento anterior que no es la que usamos. */
  | 'label_orphan';
/** §19.27.4 + v1.80.12.8 (`duplicate`): por qué la verificación automática no pudo decidir. */
export type InFlightUncertainReason =
  | 'conflict'
  | 'charged_not_found'
  | 'ambiguous'
  | 'balance_moved'
  | 'unreadable'
  | 'not_calibrated'
  | 'duplicate';
export const IN_FLIGHT_UNCERTAIN_REASONS: readonly InFlightUncertainReason[] = [
  'conflict',
  'charged_not_found',
  'ambiguous',
  'balance_moved',
  'unreadable',
  'not_calibrated',
  'duplicate',
];
export interface LabelAlertDTO {
  kind: LabelAlertKind;
  since: string;
  /** ⇔ `kind='label_unknown'` ∧ actor súper-admin (lo decide el servidor; ⛔ la pantalla no mira el rol). */
  canRelease: boolean;
  /** 💰 v1.80.12.7 (§19.27.9): solo con `label_unknown`; `null` si el job aún no lo escribió. */
  reason?: InFlightUncertainReason | null;
}
/** §19.20.2: `T_UNKNOWN` / `T_STUCK` — van como `{minutes}` en el copy (§43.8c). */
export const LABEL_T_UNKNOWN_MINUTES = 15;
export const LABEL_T_STUCK_MINUTES = 30;

/** `POST …/label` — §19.7 + §19.20.5. */
export type ShipmentLabelResponse =
  | { outcome: 'labeled'; shipment: AdminShipmentDTO; label: ShipmentLabelDTO }
  | {
      outcome: 'processing' | 'in_progress' | 'in_flight';
      shipment: AdminShipmentDTO;
      /** 💰 v1.80.12.6 (§19.26.1): Skydropx creó el envío Y reportó un error (solo con `processing`, solo en esta respuesta). */
      providerError?: { code: string | null; message: string | null };
    };

/**
 * 💰 `409 CONFLICT` de `POST …/label` por `details.reason` (§19.26.3, §19.27.2/§19.28.8, §19.28.11, §19.29.9).
 * ⛔ La pantalla ramifica por `reason`, nunca por status (UX-SDX-12/29).
 */
export type LabelPurchaseConflictDetails =
  | { reason: 'rate_already_purchased'; otherShipmentId: string }
  | { reason: 'provider_id_taken'; otherShipmentId: string }
  | { reason: 'purchase_in_flight'; otherShipmentId: string | null; otherFolio: string | null; retryAfterSeconds: number }
  | { reason: 'attempts_exhausted' }
  | { reason: 'stale_purchase_response' };

/** `POST …/label/cancel` (§19.8). */
export interface CancelShipmentLabelRes {
  outcome: 'cancelled' | 'already_cancelled';
  shipment: AdminShipmentDTO;
}
/** `POST …/label/release` (§19.18.4, súper-admin). */
export interface ReleaseShipmentLabelReq {
  note: string;
  /** 💰 v1.80.12.6 (§19.26.3 (b)): SOLO si la pantalla pintó la casilla y la persona la marcó; ⛔ si no, la clave no viaja. */
  confirmConflict?: true;
}
/** §19.27.6 + v1.80.12.8 (`not_sent`). */
export type InFlightVerdictOutcome = 'found' | 'not_charged' | 'not_sent' | 'pending' | 'uncertain';
export interface ReleaseShipmentLabelRes {
  outcome: 'adopted' | 'released';
  shipment: AdminShipmentDTO;
  /** 💰 v1.80.12.7 (§19.27.6), aditivo. Opcional: servidor anterior. */
  verdict?: { outcome: InFlightVerdictOutcome; reason: InFlightUncertainReason | null };
}

/** `GET /geo/postal-codes/:cp` (§19.5, público). */
export interface PostalCodeDTO {
  postalCode: string;
  state: string;
  municipality: string;
  neighborhoods: string[];
  source: 'local' | 'skydropx';
}

/** `GET /admin/shipping/packages` (§19.20.3: operador+). */
export interface ShippingPackageDTO {
  code: string;
  label: string;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightKg: number;
  providerPackageType: string | null;
  active: boolean;
  sortOrder: number;
  /**
   * 💰 §AC.7 (aditivo): lo que paga el cliente por esta caja, IVA dentro; 1..10_000_000. `null` ⇒ la caja no
   * cuenta para el cobro. Opcional por tolerancia a un servidor anterior a M-73; el `PUT` siempre lo manda.
   */
  customerFeeCents?: number | null;
}

/** `GET /admin/shipping/catalogs` (§19.19.6, súper-admin). */
export interface ShippingCatalogsDTO {
  packagings: { code: string; name: string }[];
  consignmentNote: { code: string; description: string } | null;
  addressTemplates: { id: string; alias: string; addressType: 'from' | 'to'; isDefault: boolean; postalCode: string }[];
}
/** `GET /admin/shipping/catalogs/consignment-notes` (§19.22.3). */
export interface ConsignmentNotesSearchDTO {
  consignmentNotes: { code: string; description: string }[];
  hasMore: boolean;
}
/** `GET /admin/shipping/balance` (§19.13, súper-admin). */
export interface ShippingBalanceDTO {
  balanceCents: number;
  currency: 'MXN';
  lowBalance: boolean;
  thresholdCents: number;
  fetchedAt: string;
}

/** `GET /admin/shipments/departure` (§19.9). */
export interface DepartureBoardDTO {
  date: string;
  groups: {
    carrierName: string;
    carrierLabel: string;
    dropoff: { name: string; address: string } | null;
    isPreferred: boolean;
    shipments: {
      shipmentId: string;
      orderNumber: string | null;
      kind: AdminShipmentKind;
      recipientName: string;
      city: string;
      trackingNumber: string;
      labelAvailable: boolean;
      labelPurchasedAt: string;
      /** 🔒 v1.80.12.10 (§19.30.8 S-GAS-1): folio del envío. Opcional: servidor anterior. */
      folio?: string;
    }[];
  }[];
  manualPending: number;
}
/** `POST /admin/shipments/departed` (§19.9). */
export interface DepartedResultDTO {
  results: { shipmentId: string; outcome: 'shipped' | 'already_shipped' | 'rejected'; code?: string }[];
}

/** §19.19.5: dial `shipping_insurance_tiers`. */
export interface ShippingInsuranceTier {
  coverageCents: number;
  costCents: number;
  measuredAt: string;
}

/** §SEGURO-DIN §3: `shipping_insurance_mode`. `dynamic` = por valor real; `tiers` = por niveles (comportamiento anterior). */
export type ShippingInsuranceMode = 'dynamic' | 'tiers';
/** §SEGURO-DIN §3: un punto de `shipping_insurance_curve_auto` (misma forma que un escalón; solo lo escribe el job). */
export type ShippingInsuranceCurvePoint = ShippingInsuranceTier;

/** §19.12: la línea de tiempo del CLIENTE (las tres superficies). */
export type CustomerTimelineKind =
  | 'label_created'
  | 'shipped'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivery_attempt'
  | 'at_branch'
  | 'delivered'
  | 'delivered_in_person';
export const CUSTOMER_TIMELINE_KINDS: readonly CustomerTimelineKind[] = [
  'label_created',
  'shipped',
  'in_transit',
  'out_for_delivery',
  'delivery_attempt',
  'at_branch',
  'delivered',
  'delivered_in_person',
];
export interface CustomerTimelineEventDTO {
  kind: CustomerTimelineKind;
  at: string;
  /** Solo en `at_branch` (§19.12: «es el dato que necesita para recoger»). */
  branchName?: string;
}

// ---- «Pedidos a preparar» (contrato §M4-PREP v1.78 · GET /admin/shipments/picking-list) ----
//
// ⚠️ La RUTA sigue diciendo `picking-list` (decisión del arquitecto en §M4-PREP: se conserva la ruta
// y solo cambia el DTO, para no mover guard ni ruteo). El renombrado «picking → Pedidos a preparar»
// es de cara al OPERADOR (copy/etiquetas), no de la ruta interna.
//
// Reemplaza a `PickingListEntryDTO` (lista PLANA de piezas ordenada por ubicación). Un elemento =
// UN pedido/envío a preparar, con sus cartas anidadas.
//
// ⛔ `PreparationDestination` es un TIPO DE DTO, **NO un enum de dominio**: se DERIVA de
// `Order.fulfillmentMode` y sus valores (`ship`/`vault`) NO coinciden con los de `FulfillmentMode`
// (`direct_ship`/`vault`). Por eso NO va al bloque «Enums (fuente de verdad)» ni a ningún control de
// paridad de enums (§M4-PREP, nota explícita).
export type PreparationDestination = 'vault' | 'ship';

// ⭐⭐ §M4-VAULT v1.79 (.3) — `PreparationOrderDTO` pasa a UNIÓN DISCRIMINADA por `destination`.
// La rama 'ship' ES el DTO de v1.78.3 con dos precisiones: `destination` literal y `shipTo`
// OBLIGATORIO. La rama 'vault' nace de `VaultPlacement` (no de `ShipmentRequest`): no tiene
// `shipmentId` ni dirección (CA #21: nunca guía).
export type PreparationOrderDTO = ShipPreparationOrderDTO | VaultPreparationOrderDTO;

export interface ShipPreparationOrderDTO {
  destination: 'ship';
  // --- identidad y traza ---
  shipmentId: string; // SIEMPRE presente — la referencia estable del renglón (ShipmentRequest.id)
  // v1.80 (§M4-SHIP.3): retiro vs directo, la misma derivación de §M4.
  kind: AdminShipmentKind;
  orderId: string | null; // null en un RETIRO DE BÓVEDA (no tiene orden); poblado en envío directo
  orderNumber: string | null; // folio legible "TCG-000123"; null cuando orderId es null (retiro)
  /** §LAK A.2/A.5: `pickup_lak` ⇒ etiqueta «Recoger en persona»; `pickupOverdue` ⇒ «Vencido» (30 días sin recoger). */
  fulfillment?: OrderFulfillment;
  pickupOverdue?: boolean;
  // --- antigüedad (CA #9: atender lo más viejo primero) ---
  requestedAt: string; // ISO; la cola ordena asc por defecto
  // --- cliente: EL COMPRADOR (v1.80, ⛔ no el destinatario, que es shipTo.recipientName) ---
  customer: {
    userId: string | null; // null ⇔ invitado
    email: string | null; // cuenta: User.email · invitado: Order.guestEmail
    lastName: string | null; // apellido DERIVADO del nombre (archivero alfabético). FRÁGIL — §6.A; NO bloquea
    // v1.78.1 — `| null`: la fuente del INVITADO puede faltar (snapshot de 8 campos anterior a v1.67).
    // ⛔ `""` PROHIBIDA como marca de ausencia: un hecho, una grafía (ver la nota de abajo).
    fullName: string | null; // nombre completo: User.name (con userId) | addressSnapshot.recipientName (invitado)
  };
  // v1.80 (§M4-SHIP.3): estado de preparación de la cubeta ENVÍO (sello y conteos del servidor).
  preparation: ShipPreparationStateDTO;
  // --- dirección COMPLETA, CON la calle (CA #6). v1.79: obligatoria en esta rama ---
  shipTo: {
    recipientName: string | null; // ausente en snapshots de 8 campos anteriores a v1.67 ⇒ null
    line1: string; // la CALLE
    line2?: string | null;
    neighborhood?: string | null;
    city: string;
    state: string;
    postalCode: string;
    country: string;
    phone: string;
    /** ⭐ §19.20.1: la dirección del envío se corrigió en «Capturar guía». Opcional hasta la fase C. */
    addressCorrected?: boolean;
  };
  // --- las cartas del pedido (v1.80: con su marca, disponibilidad y lo que se reembolsaría) ---
  items: ShipPreparationItemDTO[];
  /** ⭐ §19.20.2 (opcionales hasta que exista la fase D en el servidor). */
  labelPending?: LabelPendingDTO | null;
  labelAlert?: LabelAlertDTO | null;
  /** 🔒💰 v1.80.12.8 (§19.28.11): folio del envío (`ENV-000045`), de admin. Opcional: servidor anterior a `M-67`. */
  folio?: string;
  /** 💰 §AC.9 (aditivo, solo envío directo): renglones de accesorio y paquetes. */
  accessoryLines?: ShipAccessoryLineDTO[];
  /** §BOVEDA-WA-ACC 2.6 (aditivo): accesorios de un RETIRO de bóveda; ausente o `[]` sin ellos. */
  vaultAccessoryLines?: VaultAccessoryShipLineDTO[];
  /** 💰 §AC.7: la caja congelada en la sesión; `null` ⇔ tarifa de hoy. */
  box?: ShipmentBoxDTO | null;
}

export interface VaultPreparationOrderDTO {
  destination: 'vault';
  placementId: string; // VaultPlacement.id — la referencia estable de la fila (⛔ no hay shipmentId)
  orderId: string; // SIEMPRE: una colocación nace de una orden
  orderNumber: string | null; // mismo tratamiento que en 'ship' (nullIfBlank)
  requestedAt: string; // VaultPlacement.createdAt (= momento de la liquidación)
  // v1.79.2 — TITULAR = fullName ENTERO; email = segunda línea (desempate). `fullName` null ⇔ nombre
  // en blanco O fabricado del correo (nameSource 'derived'). ⛔ `lastName` no se pinta en esta tarjeta.
  customer: { userId: string; email: string; lastName: string | null; fullName: string | null; /** §BOVEDA-WA-ACC 1.3: solo staff; null/ausente ⇒ sin botón de WhatsApp. */ phone?: string | null };
  suggestedLocation: VaultLocationSuggestion; // §M4-VAULT.4 (un cliente = un cajón)
  preparation: VaultPreparationStateDTO; // §M4-VAULT.10
  items: VaultPreparationItemDTO[];
  /** §BOVEDA-WA-ACC 2.4 (aditivo): renglones de accesorio de la colocación; ausente o `[]` sin ellos. */
  accessoryItems?: VaultAccessoryPrepItemDTO[];
  // ⛔ SIN `shipTo`: no hay dirección, no sale por la puerta (CA #21: nunca guía).
}

/** §BOVEDA-WA-ACC 2.4 — una fila de custodia de accesorio (suelto o COMPONENTE de un paquete). Importes del servidor. */
export interface VaultAccessoryPrepItemDTO {
  kind: 'accessory';
  placementItemId: string;
  orderAccessoryLineId: string;
  lineKind: 'accessory' | 'energy_bundle_component';
  accessoryId: string;
  name: string;
  category: string;
  energyType: EnergyType | null;
  photo: AccessoryPhotoDTO | null;
  deckName: string | null;
  quantity: number;
  prepStatus: PreparationItemStatus;
  missingQty: number;
  missingReason: MissingReason | null;
  settledWithoutStock: boolean;
  custodyQty: number;
  /** `amountByQtyCents[k−1]` = reembolso si faltan k (suelto); `null` en componente de paquete. */
  refund: { amountByQtyCents: number[] } | null;
  /** Paquete: todo o nada, UN reembolso por el precio del paquete. */
  bundleRefundCents: number | null;
  refunded: boolean;
}

/** `PATCH /admin/vault-placements/:placementId/prep-items/:accessoryItemId` (§2.4, `kind:'accessory'`). */
export interface SetVaultPrepAccessoryItemRequest {
  status: PreparationItemStatus;
  /** 1..quantity; obligatorios con `missing`. */
  missingQty?: number;
  missingReason?: MissingReason;
}
export interface SetVaultPrepAccessoryItemResponse {
  kind: 'accessory';
  changed: boolean;
  item: VaultAccessoryPrepItemDTO;
  preparation: VaultPreparationStateDTO;
}

/** §2.6 — accesorio de un RETIRO de bóveda en «Pedidos a preparar» (`ShipPreparationOrderDTO.vaultAccessoryLines`). */
export interface VaultAccessoryShipLineDTO {
  id: string;
  accessoryId: string;
  name: string;
  category: string;
  energyType: EnergyType | null;
  photo: AccessoryPhotoDTO | null;
  quantity: number;
  prepStatus: PreparationItemStatus;
  missingQty: number;
  missingReason: MissingReason | null;
  /** §2.6: oferta de reembolso del faltante; el monto lo manda el servidor (⛔ el front no lo calcula). */
  missingRefund?: VaultAccessoryMissingRefundDTO | null;
}

/** §2.6d: estado de la oferta de reembolso de un faltante. `lastAttemptFailed` = Stripe falló y vuelve a ofrecerse. */
export type VaultAccessoryRefundState = 'offered' | 'refunded' | 'closed';
export interface VaultAccessoryMissingRefundDTO {
  refundCents: number;
  state: VaultAccessoryRefundState;
  lastAttemptFailed: boolean;
}

/** `POST /admin/shipments/:id/vault-accessory-lines/:lineId/refund-missing` (§2.6, `@MoneyOut`, solo super_admin). */
export interface RefundMissingVaultAccessoryRequest {
  expectedRefundCents: number;
}
/** §2.6d (BWA-37): `201`, o `200` idéntico al repetir. El monto es el del servidor; `refunds` trae el estado de Stripe por intento. */
export interface RefundMissingVaultAccessoryResponse {
  refunds: PaymentRefundDTO[];
  /** BWA-41 (§2.6e): si Stripe falla, `state:'offered'` + `lastAttemptFailed:true` con el `offerCents` congelado (nunca 0). */
  missingRefund: { refundCents: number; state: 'refunded' | 'offered'; lastAttemptFailed: boolean };
}

/** §2.6d (BWA-36) `GET /admin/vault-accessory-missing?state=&page&pageSize` (staff; el botón, super_admin). */
export interface VaultAccessoryMissingRowDTO {
  shipmentId: string;
  shipmentFolio: string;
  shipmentStatus: ShipmentStatus;
  lineId: string;
  accessoryName: string;
  photo: AccessoryPhotoDTO | null;
  missingQty: number;
  refundCents: number;
  state: VaultAccessoryRefundState;
  lastAttemptFailed: boolean;
  customer: { userId: string; fullName: string | null; email: string };
}
export interface VaultAccessoryMissingListResponse {
  data: VaultAccessoryMissingRowDTO[];
  page: number;
  pageSize: number;
  total: number;
}

/** §2.6d + `_4` §4.3: línea de accesorio de un retiro en `GET /shipments` (cliente). */
export interface ClientShipmentAccessoryLineDTO {
  id: string;
  name: string;
  quantity: number;
  /** §4.1/§4.3: solo reembolso `succeeded` ⇒ «Reembolsada · MX$X»; ⛔ sin `missingQty`/`missingRefund` (retirados de #195). */
  refund?: { state: 'succeeded'; refundCents: number } | null;
}

/** `PATCH /admin/shipments/:id/vault-accessory-lines/:lineId` (§2.6). */
export interface SetShipVaultAccessoryLineRequest {
  /** El servidor acepta `prepStatus` o `status`; el front manda solo `prepStatus` con el vocabulario de las cartas (`picked` = presente). */
  prepStatus: PreparationItemStatus;
  missingQty?: number;
  missingReason?: MissingReason;
}
export interface SetShipVaultAccessoryLineResponse {
  changed: boolean;
  line: VaultAccessoryShipLineDTO;
  preparation: ShipPreparationStateDTO;
}

export interface VaultPreparationItemDTO {
  placementItemId: string; // VaultPlacementItem.id — EL NODO QUE SE PALOMEA
  orderItemId: string; // OrderItem.id (traza a la venta)
  inventoryItemId: string;
  folio: string;
  quantity: number; // SIEMPRE 1
  card: PreparationItemDTO['card']; // el MISMO objeto de §M4-PREP
  currentLocation: LocationView; // dónde está HOY (lo normal: el estante de tienda)
  // La ZONA de donde se saca (las etiquetas se repiten entre zonas). null ⇔ currentLocation 'unassigned'.
  currentZone: VaultZone | null;
  prepStatus: PreparationItemStatus;
  placeability: { kind: 'placeable' } | { kind: 'blocked'; reason: VaultPlacementBlockReason };
}

// Enum de Prisma (clase E) — `PreparationItemStatus` (§M4-VAULT.2, M-59).
export type PreparationItemStatus = 'pending' | 'picked' | 'missing';
// Enums de Prisma (clase E) — `VaultPlacementStatus` / `VaultPlacementCancelReason` (M-59).
export type VaultPlacementStatus = 'pending' | 'placed' | 'cancelled';
// v1.80.4 (§M4-SHIP.18.5): + `full_refund` — la colocación se cancela porque la compra se reembolsó entera.
export type VaultPlacementCancelReason = 'chargeback' | 'nothing_to_place' | 'full_refund';

// Estado de preparación del pedido. Conteos sobre items[] (total = items.length). `blocked` cuenta
// aparte y NO bloquea «preparado». `pending` cuenta SOLO colocables sin marcar.
// ⇒ «se puede dar por preparado» ⇔ status==='in_progress' ∧ pending===0 (la MISMA regla del verbo).
export interface VaultPreparationCounts {
  total: number;
  pending: number;
  picked: number;
  missing: number;
  blocked: number;
}
export type VaultPreparationStateDTO =
  | ({ status: 'in_progress' } & VaultPreparationCounts)
  | ({
      status: 'prepared';
      preparedAt: string;
      preparedBy: { userId: string; name: string | null };
    } & VaultPreparationCounts);

// Tipo de DTO (clase L: se COMPUTA, ⛔ no es enum de Prisma).
export type VaultPlacementBlockReason = 'in_withdrawal' | 'not_in_custody';

// §M4-VAULT.4 — «un cliente = un cajón».
export interface CustomerDrawerRef {
  id: string;
  label: string;
  zone: 'customer_custody'; // SIEMPRE: la pantalla nombra el cajón CON su zona
  customerPieceCount: number; // cuántas piezas de ESTE cliente hay HOY en ese cajón
}
export type VaultLocationSuggestion =
  | { source: 'existing_customer_vault'; location: CustomerDrawerRef } // su cajón: se confirma, ⛔ no se elige
  | { source: 'multiple_drawers'; locations: CustomerDrawerRef[] } // ⚠️ ANOMALÍA: se elige ENTRE éstos
  | { source: 'none' }; // cliente nuevo ⇒ el operador ELIGE (CA #19)

// ---- Verbos de la colocación (§M4-VAULT.5 / .10) · operador+ ----

export interface VaultPlacementDTO {
  id: string;
  orderId: string;
  orderNumber: string | null;
  status: VaultPlacementStatus;
  createdAt: string;
  preparedAt: string | null;
  preparedBy: { userId: string; name: string | null } | null;
  placedAt: string | null;
  placedBy: { userId: string; name: string | null } | null;
  location: { id: string; label: string; zone: 'customer_custody' } | null;
  cancelledAt: string | null;
  cancelReason: VaultPlacementCancelReason | null;
}

/** `PATCH /admin/vault-placements/:placementId/prep-items/:placementItemId` */
export interface SetVaultPrepItemRequest {
  status: PreparationItemStatus;
}
export interface SetVaultPrepItemResponse {
  changed: boolean;
  item: VaultPreparationItemDTO;
  preparation: VaultPreparationStateDTO;
}

/** `POST /admin/vault-placements/:placementId/prepared` */
export interface PrepareVaultPlacementResponse {
  outcome: 'prepared' | 'already_prepared';
  placement: VaultPlacementDTO;
  preparation: VaultPreparationStateDTO;
}

/** `DELETE /admin/vault-placements/:placementId/prepared` (v1.79.2) */
export interface UnprepareVaultPlacementResponse {
  outcome: 'unprepared' | 'not_prepared';
  placement: VaultPlacementDTO; // preparedAt/preparedBy ya en null
  preparation: VaultPreparationStateDTO; // status 'in_progress', conteos con las marcas conservadas
}

/**
 * `POST /admin/vault-placements/:placementId/confirm` — v1.79.3 (H-4): `locationId` OPCIONAL.
 * Se manda ⇔ `items.filter(i => i.prepStatus === 'picked').length > 0` (contado sobre `items[]`).
 */
export interface ConfirmVaultPlacementRequest {
  locationId?: string;
}
export type VaultPlacementSkipReason = VaultPlacementBlockReason | 'not_picked'; // clase L
export type VaultPlacementItemResultDTO =
  | { inventoryItemId: string; folio: string; result: 'moved' | 'already_there' | 'missing' }
  | { inventoryItemId: string; folio: string; result: 'skipped'; reason: VaultPlacementSkipReason };
export type ConfirmVaultPlacementResponse =
  | {
      outcome: 'placed' | 'nothing_to_place';
      placement: VaultPlacementDTO;
      items: VaultPlacementItemResultDTO[];
    }
  | { outcome: 'already_placed'; placement: VaultPlacementDTO };

// `details` de los errores de estos verbos (catálogo §0 + §M4-VAULT.5/.10, v1.79.3).
/** `409 PLACEMENT_NOT_PENDING` — v1.79.3 (H-2): `location` sustituye a `locationId`. */
export type PlacementNotPendingDetails =
  | { status: 'placed'; location: { id: string; label: string; zone: 'customer_custody' } }
  | { status: 'cancelled'; cancelReason: VaultPlacementCancelReason };
/**
 * `422 LOCATION_NOT_AVAILABLE` — v1.79.3: + `location_required`; H-5 `customerDrawers`.
 * v1.79.6: lo emite TAMBIÉN `POST /admin/inventory/items/:id/move` (§M1) con `not_platform_stock`
 * (pieza de plataforma, destino fuera de `platform_stock`; solo `move` lo produce). `location_required`
 * no aplica al `move`.
 */
export type LocationNotAvailableDetails =
  | { reason: 'not_found' | 'inactive' | 'not_customer_custody' | 'not_platform_stock' }
  | { reason: 'not_customer_drawer'; customerDrawers: CustomerDrawerRef[] }
  | { reason: 'location_required'; pickedCount: number };

// ---- §M4-VAULT.11 · GET /admin/vaults/:userId/physical-inventory (operador+) ----
export interface CustomerPhysicalInventoryDTO {
  // name = MISMA regla que customer.fullName de la cola: null si en blanco o nameSource 'derived'.
  owner: { userId: string; name: string | null; email: string; /** §BOVEDA-WA-ACC 1.3: solo staff. */ phone?: string | null };
  drawer:
    | { kind: 'none' }
    | { kind: 'single'; location: CustomerDrawerRef }
    | { kind: 'multiple'; locations: CustomerDrawerRef[] }; // ⚠️ ANOMALÍA nombrada
  counts: {
    total: number;
    inDrawer: number;
    pendingPlacement: number;
    missing: number;
    inWithdrawal: number;
    unlocated: number;
    /** §BOVEDA-WA-ACC_4 BWA-96: solo panel; se OMITE al cliente. */
    toReplace?: number;
    /** §BOVEDA-WA-ACC_3 §3.1 (BWA-70): la parte de accesorios YA incluida en los contadores de arriba (unidades). Ausente ⇒ servidor anterior. */
    accessories?: PhysicalAccessoryCounts;
  };
  items: PhysicalInventoryItemDTO[];
  /** §BOVEDA-WA-ACC_3 §3.1: accesorios y energías (una fila por `accessoryId`; el paquete NO es fila). Ausente ⇒ `[]`. */
  accessoryItems?: PhysicalAccessoryItemDTO[];
  /** §BOVEDA (backend 92fe0cf0): líneas PAGADAS sin asignar de este cliente (aditivo). Se leen por `paidUnassignedLines`. */
  unassignedLines?: { orderItemId: string; orderId: string; orderNumber: string | null; folio: string | null; state: 'needs_attention' | 'unassigned'; fulfillmentFailedReason: string | null; card: Record<string, unknown> | null; finish: string | null; imageUrl: string | null; language?: string | null; remedy?: { outcomePreview: 'assigned' | 'replaced' | 'created'; folio: string | null; suggestedCostCents: number | null; marketCents: number | null } | null }[];
}
/** §BOVEDA-WA-ACC_3 §3.1: `accessories.total` = Σ de sus cuatro estados. */
export interface PhysicalAccessoryCounts {
  total: number;
  inDrawer: number;
  pendingPlacement: number;
  missing: number;
  inWithdrawal: number;
}
/** §BOVEDA-WA-ACC_3 §3.1 (BWA-68/69): un accesorio o energía en «Qué debe haber», en UNIDADES. ⛔ La pantalla no calcula `totalQty`. */
export interface PhysicalAccessoryItemDTO {
  accessoryId: string;
  name: string;
  category: string;
  photo: { url: string; thumbUrl: string } | null;
  custodyQty: number;
  pendingQty: number;
  missingQty: number;
  inWithdrawalQty: number;
  totalQty: number;
  /** Pedidos de origen con unidades vivas; `bundleDeckName` ≠ null ⇒ vienen de un paquete de energías. */
  orderRefs: { orderId: string; orderNumber: string | null; qty: number; bundleDeckName: string | null }[];
}

/**
 * §BOVEDA-WA-ACC_4 §4.4 (BWA-82): `GET /vault/physical-inventory` (cliente). MISMA información que el panel, SIN
 * `inventoryItemId`, folio, ubicación, zona, cajón, `owner`, `markedBy`, `placementId`, `unlocated` ni `unassignedLines`.
 */
export type CustomerPhysicalState = 'in_drawer' | 'pending_placement' | 'in_withdrawal';
export interface CustomerVaultPhysicalItemDTO {
  card: PreparationItemDTO['card'];
  physical: { state: CustomerPhysicalState; shipmentStatus?: 'picking' | 'guia' | 'enviado'; prepared?: boolean };
  origin: { orderId: string; orderNumber: string | null } | null;
}
/** BWA-84: toda clave `missing*` se OMITE del cliente (nunca en 0). */
export type CustomerPhysicalAccessoryItemDTO = Omit<PhysicalAccessoryItemDTO, 'missingQty'>;
export type CustomerPhysicalCountsDTO = Omit<CustomerPhysicalInventoryDTO['counts'], 'missing' | 'accessories' | 'toReplace'> & {
  accessories?: Omit<PhysicalAccessoryCounts, 'missing'>;
};
export interface CustomerVaultPhysicalInventoryDTO {
  /** `unlocated` plegado en `inDrawer`; `counts.unlocated` siempre 0; sin `missing` (BWA-84). */
  counts: CustomerPhysicalCountsDTO;
  items: CustomerVaultPhysicalItemDTO[];
  accessoryItems: CustomerPhysicalAccessoryItemDTO[];
}

/** §BOVEDA-WA-ACC_4 §4.3: línea de accesorio del pedido, vista del cliente (⛔ sin `deliveredRefund`, sin costo). */
export type CustomerOrderAccessoryLineDTO = Omit<OrderAccessoryLineDTO, 'deliveredRefund'> & {
  /** §4.1/§4.3: solo reembolso `succeeded` (monto = el del panel) ⇒ «Reembolsada · MX$X»; cualquier otro estado ⇒ `null`/ausente. ⛔ Sin `missingQty`/`missingRefund`. */
  refund?: { state: 'succeeded'; refundCents: number } | null;
};
/** §BOVEDA-WA-ACC_4 §4.2: reembolso del pedido visto por el cliente (monto y estado; ⛔ nota, actor, ids de Stripe). */
export interface CustomerOrderRefundDTO {
  /** §CREDITO-TIENDA §6: la parte que NO es crédito (tarjeta o transferencia). */
  cardCents?: number;
  /** §CREDITO-TIENDA §6: la parte de `amountCents` que volvió como crédito. */
  creditCents?: number;
  amountCents: number;
  state: 'pending' | 'succeeded' | 'failed';
  kind: string;
  createdAt: string;
}
/** §BOVEDA-WA-ACC_4 §4.2: retiro/envío del pedido (⛔ `preparedAt`). */
export interface CustomerOrderShipmentRowDTO {
  id: string;
  status: ShipmentStatus;
  kind: string;
  requestedAt: string;
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl?: string;
  cancelReason?: string | null;
}

export interface PhysicalInventoryItemDTO {
  inventoryItemId: string;
  folio: string;
  card: PreparationItemDTO['card'];
  currentLocation: LocationView;
  currentZone: VaultZone | null;
  origin: { placementId: string; orderId: string; orderNumber: string | null } | null;
  physical: PhysicalState;
}
export type PhysicalState = // clase L (computado), ⛔ no es enum de Prisma
  | { state: 'in_drawer'; drawer: { id: string; label: string; zone: 'customer_custody' } }
  | { state: 'pending_placement'; placementId: string; prepStatus: PreparationItemStatus; prepared: boolean }
  | { state: 'missing'; placementId: string; markedAt: string; markedBy: { userId: string; name: string | null } }
  | { state: 'in_withdrawal'; shipmentId: string; shipmentStatus: 'picking' | 'guia' | 'enviado' }
  | { state: 'unlocated'; reason: 'no_location' | 'not_in_customer_drawer' }; // ⚠️ ANOMALÍA

export interface PreparationItemDTO {
  shipmentItemId: string; // ShipmentItem.id — el nodo por carta (será lo que se palomee en la rebanada siguiente)
  inventoryItemId: string; // InventoryItem.id
  folio: string; // InventoryItem.folio
  quantity: number; // SIEMPRE 1 bajo el modelo actual (un ShipmentItem = una pieza física; no hay columna cantidad)
  card: {
    name: string; // Card.name (nomenclatura de tienda)
    setName: string | null; // Card.set.name — SET prominente para ENVÍO (mapea a carpeta por set)
    finish: Finish; // InventoryItem.finish
    conditionLabel: string; // COMPUESTA EN EL BACK: graded → "PSA 9" | raw → "NM" | sealed → "Mint"
    imageSmallUrl: string | null; // Card.imageSmallUrl (nullable en catálogo)
    // §BOVEDA-DETALLE (aditivos; servidor anterior ⇒ ausentes ⇒ se leen como null): foto grande, código y total impreso del set.
    imageLargeUrl?: string | null; // Card.imageLargeUrl
    setCode?: string | null; // CardSet.ptcgoCode (publicPtcgoCode)
    setPrintedTotal?: number | null; // CardSet.printedTotal
    /** §BOVEDA-DETALLE (opcional): marca de sellado; si falta se lee `false`. Sellado ⇒ sin Número/Colección. */
    isSealed?: boolean;
    // §ORDEN-SET (opcionales: servidor anterior ⇒ ausentes ⇒ «Sin set»). Solo para agrupar/ordenar.
    setKey?: string | null; // CardSet.externalId
    setReleaseDate?: string | null; // CardSet.releaseDate «YYYY/MM/DD»
    number?: string | null; // Card.number impreso («TG05»)
    numberSort?: number | null;
    numberPrefix?: string | null;
    language?: string | null; // InventoryItem.language
  };
  currentLocation: LocationView; // resuelve "UNASSIGNED" (§6.B) — el código deja de viajar como string
  /** §IDS.5: versión congelada del `OrderItem` (hoja «Pedidos por preparar»). Opcional en el tipo (servidor anterior). */
  version?: VersionDTO;
  finishLabel?: FinishLabel;
  /** §IDS.5: línea interna de backend («ES · LIGA · Prize Pack — sello Play! Pokémon, Cosmos Holo»); `null` en inglés sin liga. */
  versionInternalLine?: string | null;
}

// CA #11: "UNASSIGNED" deja de viajar como código; el back manda estado + (opcional) etiqueta.
//
// ⭐⭐ **v1.78.2 — UNIÓN DISCRIMINADA, y el tipo deja de permitir el estado ilegal.**
// Antes era `{ kind: 'assigned' | 'unassigned'; label?: string }`: el invariante vivía en el
// comentario y `{kind:'assigned'}` **sin etiqueta a la que caminar** era REPRESENTABLE — así que
// cada consumidor lo re-derivaba con **su propio predicado** (el techlead contó CUATRO ramas
// defensivas y una divergencia de orden back↔front sobre `label: ''`). Es la doctrina de v1.78.1
// (`fullName`) aplicada al campo de al lado: **una grafía por hecho**.
//
// ⇒ Con la unión, preguntar `kind === 'assigned'` **basta y es total**: en ese brazo `label` es
// `string` obligatorio, y en el otro **la llave no existe**. ⛔ Prohibido `if (loc.label)`: un
// predicado sobre el campo vuelve a admitir el estado que el tipo acaba de borrar.
// Una `VaultLocation.label` en blanco (⛔ inalcanzable por construcción) se sirve `{kind:'unassigned'}`.
export type LocationView =
  | { kind: 'assigned'; label: string } // "C03-F02-S15" — NO en blanco (§M4-PREP)
  | { kind: 'unassigned' }; // ⛔ sin `label`: la llave no existe en este brazo

// ⭐ §M4-PREP v1.78.1 — LA NOTA DE `customer.fullName`, porque el tipo solo dice la mitad.
// `null` es la ÚNICA marca de «no hay nombre» en este DTO — igual que en `lastName`,
// `shipTo.recipientName`, `orderId` y `orderNumber`. ⛔ `""` está PROHIBIDA (y omitir la llave
// también): una cadena vacía renderiza como un hueco invisible, no se distingue de un nombre vacío
// legítimo y obliga a todo consumidor a escribir `if (!x)` en vez de `x === null`.
//
// ⚠️ **Obligación NORMATIVA del consumidor (nosotros):** con `null` se pinta una **AUSENCIA CON
// NOMBRE** —el patrón que §M4 ya exige para el destinatario («SIN DESTINATARIO (retiro anterior a
// v1.67)»)— y ⛔ **nunca un «—» mudo sin causa**. `DESIGN_SYSTEM §32.4-H4` pide «—» **más la frase
// que diga que no se pudo saber**, y §16.3a advierte que el em dash **ya carga semántica de dinero**
// («precio pendiente») y se lee como cero. **La redacción de esa frase es de ux-ui**, no del
// contrato ni del frontend: ver el `PENDIENTE-UX` de `PreparationQueue.tsx`.
//
// Por qué `| null` aunque backend midiera que hoy el caso es inalcanzable (los snapshots de 8 campos
// son de RETIROS, que tienen `User.name`): el contrato declara la **forma** de la fuente, no su
// suerte. Un campo no-nulo «mientras la coincidencia se sostenga» miente en cuanto se rompa, y no
// avisa — sale un hueco pintado en la pantalla del operador.

// Captura de guía en M4 (contrato §M4 · POST /admin/shipments/:id/tracking).
// shippingCostCents (v1.4-finance): costo real en centavos MXN que la plataforma
// paga a la paquetería por este envío. Opcional, entero ≥ 0. Interno (no se expone
// al cliente); alimenta el P&L de M7. Distinto de shippingFeeCents (ingreso al cliente).
export interface ShipmentTrackingRequest {
  carrier: string;
  trackingNumber: string;
  shippingCostCents?: number;
}

/** §RASTREO-GUIAS-FUERA §7: la respuesta de `POST …/tracking` ya trae `externalTracking` (la usa el aviso al guardar). */
export type ShipmentTrackingResponse = ShipmentDTO & Pick<AdminShipmentDTO, 'externalTracking'>;

// ═══════════════════════════════════════════════════════════════════════════════════════════
// §M4-SHIP v1.80.5 — «Pedidos por preparar», cubeta ENVÍO interactiva, el libro de reembolsos,
// el apartado «Por reponer», la cubeta SPEI y el reembolso total de bóveda. Tipos 1:1 con el
// contrato (docs/API_CONTRACT.md §M4-SHIP.1–.18, §M3, §5, §0). Ningún enum se transcribe con
// valores de más: cada uno es el del schema `M-61`.
// ═══════════════════════════════════════════════════════════════════════════════════════════

// Enums de Prisma (clase E, `M-61`).
/** Por qué una carta de un ENVÍO (o de una colocación) no sale. `damaged` ⇒ la pieza queda `damaged`. */
export type MissingReason = 'not_found' | 'damaged';
/** v1.82 (§PNL.2, M-70): + `item_delivered` = UNA carta de un envío directo YA ENTREGADO, reembolsada con motivo. */
export type PaymentRefundKind = 'item_missing' | 'order_remaining' | 'shipment_fee' | 'order_full' | 'case_refund' | 'item_delivered';
export type PaymentRefundStatus = 'requested' | 'submitted' | 'succeeded' | 'failed';
export type ReplacementCaseSource = 'withdrawal' | 'vault_purchase';
export type ReplacementCaseStatus = 'open' | 'replaced' | 'found' | 'refunded' | 'voided';
/** v1.82 (§PNL.3, M-70): + `withdrawal_delivered` = SPEI de UNA carta de un retiro YA ENTREGADO (sin caso). */
export type ManualRefundSource = 'case_excess' | 'stripe_failed' | 'withdrawal_delivered';
export type ManualRefundStatus = 'pending' | 'paid' | 'cancelled';

/** §M4-SHIP.10 — `{ userId, fullName, email }`; `fullName` null ⇔ `customerDisplayName` derivado. */
export interface CustomerRefDTO {
  userId: string;
  fullName: string | null;
  email: string;
}

/** Una fila del libro de reembolsos (§M4-SHIP.3). ⛔ Sin componentes ni CLABE: es la proyección admin. */
export interface PaymentRefundDTO {
  /** §CREDITO-TIENDA §6: la parte que NO es crédito (tarjeta o transferencia). */
  cardCents?: number;
  /** §CREDITO-TIENDA §4: la parte de `amountCents` que volvió como crédito. */
  creditCents?: number;
  id: string;
  kind: PaymentRefundKind;
  status: PaymentRefundStatus;
  amountCents: number;
  missingReason: MissingReason | null;
  requestedAt: string;
  requestedBy: { userId: string; name: string | null; role: Role };
  submittedAt: string | null;
  succeededAt: string | null;
  failedAt: string | null;
  failureCode: string | null;
  /** v1.82 (§PNL.2, aditivo): el motivo de una fila `item_delivered` (si no, `null`/ausente). */
  deliveredReason?: ShippedRefundReason | null;
}

/**
 * v1.82 (§PNL.2) — `GET /admin/orders/:id` · `items[].deliveredRefund`: si ESTA carta entregada se puede
 * reembolsar sola, con el importe que calcula el servidor (⛔ la pantalla no lo calcula ni lo edita). `null` ⇔
 * la línea ya tiene `refund`.
 */
export type DeliveredRefundDTO =
  | { kind: 'refundable'; amountCents: number }
  | { kind: 'not_refundable'; reason: 'not_direct_ship' | 'order_not_settled' | 'legacy_convention' | 'not_delivered' };

/** v1.82 (§PNL.2) — `POST /admin/orders/:id/items/:orderItemId/refund-delivered`. ⛔ Sin `amountCents`. */
export interface RefundDeliveredItemRequest {
  reason: ShippedRefundReason;
  /** 3–500 tras `trim()`. Queda en bitácora; el cliente no la ve. */
  note: string;
  /** El importe que el súper-admin VIO (`deliveredRefund.amountCents`). */
  expectedRefundCents: number;
}
export interface RefundDeliveredItemResponse {
  refund: PaymentRefundDTO;
}
/** `409 ITEM_REFUND_NOT_AVAILABLE { reason }` (§PNL.2 paso 3 y §PNL.3 paso 3). */
export type ItemRefundNotAvailableReason =
  | 'not_direct_ship'
  | 'order_not_settled'
  | 'legacy_convention'
  | 'already_refunded'
  | 'not_delivered'
  | 'not_withdrawal'
  | 'not_shipped'
  | 'no_reference';

/** §M4-SHIP.3 — referencia corta al caso que abrió una línea de retiro. */
export interface ReplacementCaseRefDTO {
  id: string;
  status: ReplacementCaseStatus;
  missingReason: MissingReason;
  openedAt: string;
  resolvedAt: string | null;
  replacement: { inventoryItemId: string; folio: string } | null;
}

/** Disponibilidad de una carta de envío (un cuerpo para la cola y los tres verbos, §M4-SHIP.3). */
export type ShipItemAvailability =
  | { kind: 'available' }
  | { kind: 'blocked'; reason: 'piece_not_available'; pieceStatus: InventoryStatus };

/** Lo que se reembolsaría si se marca faltante — o lo que ya se reembolsó, o por qué no se puede. */
export type ShipItemRefundInfo =
  | { kind: 'refundable'; amountCents: number }
  | { kind: 'refunded'; refund: PaymentRefundDTO }
  | { kind: 'not_refundable'; reason: 'order_not_settled' | 'legacy_convention' | 'no_origin_order' }
  // v1.80.1 — SOLO líneas de un RETIRO: nunca se reembolsan al preparar.
  | { kind: 'to_replacement' }
  | { kind: 'replacement'; case: ReplacementCaseRefDTO };

export interface ShipPreparationItemDTO extends PreparationItemDTO {
  prepStatus: PreparationItemStatus;
  missingReason: MissingReason | null; // ⇔ prepStatus==='missing'
  prepMarkedBy: { userId: string; name: string | null } | null;
  availability: ShipItemAvailability;
  refund: ShipItemRefundInfo;
}

export interface ShipPreparationCounts {
  total: number;
  pending: number;
  picked: number;
  missing: number;
  blocked: number;
}
/**
 * `refundPreviewCents` = EXACTAMENTE el `expectedRefundCents` que el servidor aceptaría ahora.
 * ⛔ La pantalla no lo suma: lo lee (criterio 220).
 */
export type ShipPreparationStateDTO =
  | ({ status: 'in_progress'; refundPreviewCents: number } & ShipPreparationCounts)
  | ({
      status: 'prepared';
      preparedAt: string;
      preparedBy: { userId: string; name: string | null };
      openReplacements: number; // casos abiertos del retiro (0 en un directo). >0 ⇒ la guía espera
    } & ShipPreparationCounts);

/** `PATCH /admin/shipments/:id/prep-items/:shipmentItemId` (§M4-SHIP.5). */
export interface SetShipPrepItemRequest {
  status: PreparationItemStatus;
  missingReason?: MissingReason; // obligatorio ⇔ status==='missing'
}
export interface SetShipPrepItemResponse {
  changed: boolean;
  item: ShipPreparationItemDTO;
  preparation: ShipPreparationStateDTO;
}

/** `POST /admin/shipments/:id/prepared` (§M4-SHIP.5). `expectedRefundCents` SIEMPRE (0 si no falta nada). */
export interface PrepareShipmentRequest {
  expectedRefundCents: number;
}
export interface PrepareShipmentResponse {
  outcome: 'prepared' | 'closed_nothing_to_ship' | 'already_prepared';
  shipment: AdminShipmentDTO;
  preparation: ShipPreparationStateDTO;
  refunds: PaymentRefundDTO[]; // estado de cada fila TRAS llamar a Stripe
  cases: ReplacementCaseRefDTO[]; // v1.80.1 — vacío en un directo
}

/** `DELETE /admin/shipments/:id/prepared` (§M4-SHIP.5). `reclaimed` solo en retiros y solo si reclamó. */
export interface UnprepareShipmentResponse {
  outcome: 'unprepared' | 'not_prepared';
  shipment: AdminShipmentDTO;
  preparation: ShipPreparationStateDTO;
  reclaimed?: { orderId: string; inventoryItemIds: string[] }[];
}

/** `GET /admin/shipments/picking-list/summary` (§M4-SHIP.11) — el contador DERIVADO que la pantalla sondea. */
export interface PickingListSummaryDTO {
  ship: number;
  vault: number;
  oldestRequestedAt: string | null;
  stuckRefunds: number;
  toReplace: number;
  oldestOpenCaseAt: string | null;
  toReplaceOverdue: number;
  manualRefundsPending: number | null; // null para `vault_operator`
  /**
   * 🔒 v1.80.12.10 (§19.30.8 S-GAS-3): avisos de gasto 🔴 sin ver (sin AG-7/11/12, sin `muted`) — el mismo predicado que
   * `workQueue.spendControl.unseenImmediate`. `null` para `vault_operator`. Opcional: servidor anterior.
   */
  spendAlertsUnseenImmediate?: number | null;
}

// ---- `details` de los errores de la cubeta ENVÍO (§0 v1.80 / v1.80.1 / v1.80.5) ----
export interface RefundPreviewStaleDetails {
  refundCents: number;
}
export interface RefundNotAvailableDetails {
  lines: { shipmentItemId: string; reason: 'order_not_settled' | 'legacy_convention' | 'no_origin_order' | 'exceeds_charge' }[];
}
/**
 * `403 MONEY_OUT_LIMIT_EXCEEDED` (§0 v1.80 · ⭐ v1.80.7): los tres `details` son NORMATIVOS (PS-4/PS-4b los
 * aseveran con igualdad exacta) y los ve el OPERADOR (personal interno: el criterio 201 protege al cliente y
 * no aplica). `usedCents` es la SUMA de filas anteriores del actor en 24 h (`kind ≠ order_full`, `status ≠
 * failed`). Pintar cifras es opcional; el copy lo fija ux-ui (`DESIGN_SYSTEM §37.4`: hoy sin cifra).
 * ⛔ Ningún `customer` recibe este código.
 */
export interface MoneyOutLimitExceededDetails {
  capCents: number;
  usedCents: number;
  requestedCents: number;
}
export interface WithdrawalLineOriginRefundedDetails {
  items: {
    inventoryItemId: string;
    folio?: string;
    shipmentItemId?: string;
    orderId?: string;
    orderNumber?: string | null;
    orderStatus?: OrderStatus;
    pendingFullRefund?: boolean;
  }[];
}

// ---- Apartado «Por reponer» (§M4-SHIP.15) ----
export interface PieceIdentityDTO {
  cardId: string;
  productType: ProductType;
  finish: Finish;
  cardProductId: number | null;
  rawCondition: RawCondition | null;
  gradingCompany: GradingCompany | null;
  gradeValue: string | null;
  sealedProductId: string | null;
  sealedCondition: SealedCondition | null;
}

export type CaseRefundContext =
  | {
      available: true;
      paidReferenceCents: number;
      market: { cents: number; capturedDate: string } | null;
      referenceCents: number;
      confirmAboveCents: number;
      limitCents: number;
      stripeAvailableCents: number;
      closesShipment: boolean;
      customerHasClabe: boolean;
    }
  | { available: false; reason: 'no_origin_order' | 'legacy_convention' | 'origin_not_settled' };

export interface ReplacementCaseDTO {
  id: string;
  source: ReplacementCaseSource;
  status: ReplacementCaseStatus;
  missingReason: MissingReason;
  customer: CustomerRefDTO;
  original: {
    inventoryItemId: string;
    folio: string;
    card: PreparationItemDTO['card'];
    identity: PieceIdentityDTO;
    pieceStatus: InventoryStatus;
    currentLocation: LocationView;
  };
  origin: { orderId: string; orderNumber: string | null; orderStatus: OrderStatus } | null; // null ⇔ no_origin_order
  shipment: { id: string; status: ShipmentStatus; preparedAt: string | null } | null; // solo withdrawal
  placement: { id: string; orderNumber: string | null } | null; // solo vault_purchase
  destination: 'package' | 'drawer'; // dónde iría una reposición AHORA
  customerDrawers: CustomerDrawerRef[];
  candidateCount: number;
  openedAt: string;
  openedBy: { userId: string; name: string | null };
  resolvedAt: string | null;
  resolvedBy: { userId: string; name: string | null } | null;
  replacement: { inventoryItemId: string; folio: string } | null;
  refund: PaymentRefundDTO | null;
  voidNote: string | null;
  // v1.80.2 — PLAZO derivado por el servidor (⛔ la pantalla no calcula vencimientos).
  dueAt: string;
  overdue: boolean;
  // SOLO super_admin (null para el operador, o caso no `open`).
  refundContext: CaseRefundContext | null;
  refundCapture: {
    amountCents: number;
    reason: string;
    paidReferenceCents: number;
    market: { cents: number; capturedDate: string } | null;
    aboveReferenceConfirmed: boolean;
  } | null;
  manualRefunds: ManualRefundDTO[] | null; // null para el operador; [] si no hubo parte SPEI
}

export interface ReplacementCandidateDTO {
  inventoryItemId: string;
  folio: string;
  status: 'in_stock' | 'listed';
  currentLocation: LocationView;
  listPriceCents: number | null;
}

export type ReplacementCaseDetailDTO = ReplacementCaseDTO & { candidates: ReplacementCandidateDTO[] };

export interface ReplacementCasesFilters {
  state?: 'open' | 'closed';
  source?: ReplacementCaseSource;
  q?: string;
  overdue?: boolean;
  page?: number;
}

/** `POST /admin/replacement-cases/:id/replace` (§M4-SHIP.15.4, operador+). */
export interface ReplaceCaseRequest {
  inventoryItemId: string;
  locationId?: string; // solo con destino `drawer`
}
export interface ReplaceCaseResponse {
  outcome: 'replaced' | 'found' | 'already_resolved';
  case: ReplacementCaseDTO;
  preparation?: ShipPreparationStateDTO;
}

/** `POST /admin/replacement-cases/:id/refund` (§M4-SHIP.15.5, SOLO super_admin). */
export interface CaseRefundRequest {
  amountCents: number;
  reason: string;
  expectedStripeCents: number;
  expectedManualCents: number;
  confirmAboveReference?: boolean;
}
export interface CaseRefundResponse {
  outcome: 'refunded' | 'already_resolved';
  case: ReplacementCaseDTO;
  refunds: PaymentRefundDTO[];
  manualRefunds: ManualRefundDTO[];
  shipment?: { status: ShipmentStatus; closed: boolean };
}
export interface CaseRefundPreviewDTO {
  amountCents: number | null;
  paidReferenceCents: number;
  market: { cents: number; capturedDate: string } | null;
  referenceCents: number;
  confirmAboveCents: number;
  limitCents: number;
  confirmation: 'none' | 'reinforced' | 'blocked' | null;
  stripeAvailableCents: number;
  caseStripeCents: number | null;
  shipmentFeeCents: number;
  stripeCents: number | null;
  manualCents: number | null;
  /** §CREDITO-TIENDA §4: lo que vuelve como crédito (`stripeCents`/`manualCents` ya lo excluyen). */
  creditCents?: number | null;
  closesShipment: boolean;
  customerHasClabe: boolean;
}
export interface CaseRefundConfirmationRequiredDetails {
  referenceCents: number;
  confirmAboveCents: number;
  limitCents: number;
}
export interface CaseRefundAboveLimitDetails {
  referenceCents: number;
  limitCents: number;
}
export interface CaseRefundPreviewStaleDetails {
  stripeCents: number;
  manualCents: number;
}
export interface ReplacementNotEligibleDetails {
  reason: 'not_found' | 'not_platform_available' | 'identity_mismatch' | 'same_piece_damaged' | 'same_piece_not_lost';
  mismatch?: string[];
}

/** `POST /admin/replacement-cases/:id/void` (§M4-SHIP.15.10, SOLO super_admin). */
export interface VoidCaseRequest {
  note: string;
}
export interface VoidCaseResponse {
  outcome: 'voided' | 'already_resolved';
  case: ReplacementCaseDTO;
  shipment?: { status: ShipmentStatus; closed: boolean };
}

// ---- Cubeta «Reembolsos manuales (SPEI)» (§M4-SHIP.15.13 + §M4-SHIP.17.3/.8) ----
export interface ManualRefundDTO {
  /** §CREDITO-TIENDA §6: parte en crédito y parte que se transfiere (las dos del servidor). */
  creditCents?: number;
  transferCents?: number;
  id: string;
  source: ManualRefundSource;
  status: ManualRefundStatus;
  amountCents: number;
  components: { merchandiseCents: number; merchandiseIvaCents: number; processingFeeCents: number; compensationCents: number };
  customer: CustomerRefDTO;
  beneficiaryName: string | null; // VIVO: KycProfile.legalName ?? customerDisplayName(User)
  clabeOnFile: boolean; // VIVO
  clabeMasked: string | null; // ⛔ NUNCA la CLABE entera en este DTO
  /** ⚠️ v1.82 (§PNL.3): `null` ⇔ `source = 'withdrawal_delivered'`. ⛔ Leerlo sin guarda tumba la cubeta. */
  case: { id: string; source: ReplacementCaseSource; card: PreparationItemDTO['card']; folio: string; reason: string } | null;
  /** v1.82 (§PNL.3): solo `withdrawal_delivered` (si no, `null`/ausente): de qué retiro entregado y qué carta. */
  withdrawal?: {
    shipmentId: string;
    shipmentItemId: string;
    card: PreparationItemDTO['card'];
    folio: string;
    reason: ShippedRefundReason;
    note: string;
    deliveredAt: string | null;
  } | null;
  origin: { orderId: string; orderNumber: string | null; orderStatus: OrderStatus } | null;
  paymentRefundId: string | null;
  createdAt: string;
  createdBy: { userId: string; name: string | null };
  paidAt: string | null;
  paidBy: { userId: string; name: string | null } | null;
  speiReference: string | null;
  paidNote: string | null;
  paidToCurrentClabe: boolean | null;
  cancelledAt: string | null;
  cancelledBy: { userId: string; name: string | null } | null;
  cancelNote: string | null;
  // v1.80.3 (SEC-SHIP-A3 / M4)
  clabeUpdatedAt: string | null; // null ⇒ «fecha de cambio desconocida» (CLABE anterior a M-61)
  clabeChangedRecently: boolean;
  reissuedFromId: string | null;
  reissuedAsId: string | null;
}
/**
 * v1.82 (§PNL.3) — `GET /admin/manual-refunds/withdrawal-delivered/preview?shipmentItemId=&amountCents=` (súper-admin):
 * el subconjunto de `CaseRefundPreviewDTO` sin las cifras de Stripe. `paidReferenceCents` `null` ⇔ sin compra de origen.
 */
export interface WithdrawalDeliveredPreviewDTO {
  amountCents: number | null;
  paidReferenceCents: number | null;
  market: { cents: number; capturedDate: string } | null;
  referenceCents: number;
  confirmAboveCents: number;
  limitCents: number;
  confirmation: 'none' | 'reinforced' | 'blocked' | null;
  /** §CREDITO-TIENDA §4: de `amountCents`, lo que vuelve como crédito y lo que se transfiere (solo con monto). */
  creditCents?: number;
  transferCents?: number;
}
/** v1.82 (§PNL.3) — `POST /admin/manual-refunds/withdrawal-delivered`. El monto LO CAPTURA el dueño. */
export interface CreateWithdrawalDeliveredRefundRequest {
  shipmentItemId: string;
  reason: ShippedRefundReason;
  /** 3–500 tras `trim()`. */
  note: string;
  amountCents: number;
  /** Obligatorio `true` si `amountCents > 2·R` (el diálogo de re-escribir). */
  confirmAboveReference?: boolean;
}
export interface CreateWithdrawalDeliveredRefundResponse {
  manualRefund: ManualRefundDTO;
}

export interface ManualRefundsFilters {
  status?: ManualRefundStatus;
  q?: string;
  page?: number;
  /** §FICHA-CLIENTE: solo las devoluciones SPEI de ESTE cliente (`customerUserId`). */
  userId?: string;
}
export interface ManualRefundsResponse extends Paginated<ManualRefundDTO> {
  pendingCents: number;
}
/** `GET /admin/manual-refunds/:id/reveal-clabe` (v1.80.3): el token ata la CLABE revelada al `paid`. */
export interface RevealManualRefundClabeResponse {
  clabe: string;
  beneficiaryName: string | null;
  clabeUpdatedAt: string | null;
  clabeChangedRecently: boolean;
  revealToken: string;
  /**
   * v1.84 LIVE-5 (§14.5, aditivo): el cobro de origen según Stripe, preguntado al revelar. `null` sin orden/PI **o**
   * con Stripe caído (y entonces `originChargeUnavailable: true`). ⛔ No bloquea el reveal: es el aviso ANTES de
   * transferir. Opcionales en el tipo solo para tolerar un backend previo a v1.84 (sin aviso).
   */
  originCharge?: ManualRefundOriginCharge | null;
  originChargeUnavailable?: boolean;
}
export interface ManualRefundOriginCharge {
  disputed: boolean;
  otherMode: boolean;
}
/** v1.84 LIVE-5 (§14.5): motivo del cobro cuando la orden sigue `settled` (409 de `to-manual`, 422 de `paid`). */
export type OriginChargeReason = 'charge_disputed' | 'payment_other_mode';
/** `POST /admin/manual-refunds/:id/paid` (v1.80.3 / D-11: `speiReference` y `note` OPCIONALES). */
export interface MarkManualRefundPaidRequest {
  revealToken: string;
  speiReference?: string;
  note?: string;
  confirmRecentClabeChange?: boolean;
  confirmOriginNotSettled?: boolean;
}
export interface ManualRefundConfirmationRequiredDetails {
  required: ('recent_clabe_change' | 'origin_not_settled')[];
  clabeUpdatedAt?: string | null;
  originStatus?: OrderStatus;
  /** v1.84 LIVE-5 (§14.5): presente cuando `origin_not_settled` viene del cobro y no del estado de la orden. */
  reason?: OriginChargeReason;
}
export interface ManualRefundNoteRequest {
  note: string;
}

// ---- Vista del súper-admin sobre los reembolsos (§M4-SHIP.17.5) ----
export type AdminRefundRowDTO = PaymentRefundDTO & {
  order: { id: string; orderNumber: string | null } | null;
  shipmentId: string | null;
  customer: CustomerRefDTO | null;
  item: { folio: string; cardName: string } | null;
};
export interface AdminRefundsFilters {
  requestedByRole?: Role;
  actorUserId?: string;
  /** §FICHA-CLIENTE: reembolsos de ESTE cliente (≠ `actorUserId`, quien los pidió). */
  userId?: string;
  kind?: PaymentRefundKind;
  status?: PaymentRefundStatus;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}
export interface AdminRefundsResponse extends Paginated<AdminRefundRowDTO> {
  sumCents: number;
}
export interface OperatorRefundSummaryDTO {
  /** ⭐ v1.80.9 (§M6-U.8 (b)): `email` anulable + `username`; el front pinta `email ?? username`. */
  user: { userId: string; name: string | null; email: string | null; username?: string | null; active: boolean };
  refunds: {
    last24h: { count: number; cents: number };
    last7d: { count: number; cents: number };
    last30d: { count: number; cents: number };
  };
  capUsedCents: number;
  prepared30d: { shipments: number; lines: number; missingLines: number; missingRatePct: number | null };
  shrinkage30d: { pieces: number; costCents: number; unknownCostPieces: number };
  selfReplaced30d: number;
}
export interface OperatorRefundSummaryResponse {
  generatedAt: string;
  capCents: number;
  operators: OperatorRefundSummaryDTO[];
}

// ---- Reembolso total de una compra a BÓVEDA (§M4-SHIP.18) ----
/** Clase L derivada (⛔ no es enum de schema): la clasificación de cada carta de una compra a bóveda. */
export type VaultPieceState =
  | 'in_custody'
  | 'returned'
  | 'in_packed_withdrawal'
  | 'already_withdrawn'
  | 'open_case'
  | 'not_customer'
  | 'ambiguous'
  | 'other_purchase';
export interface VaultPieceDTO {
  orderItemId: string;
  inventoryItemId: string;
  folio: string;
  cardName: string;
  state: VaultPieceState;
  pendingConfirmation: boolean;
}
/** `POST /admin/orders/:id/refund` (§M3): v1.80.5 gana `confirmPiecesWithCustomer`. */
export interface RefundOrderRequest {
  reason: string;
  confirmPiecesWithCustomer?: boolean;
  /**
   * 💰 v1.80.8.6 (§M4-SHIP.18.12 (4)): motivo del reembolso total de un pedido YA ENVIADO. ⛔ Solo se manda
   * cuando el pedido salió: con el pedido sin salir el servidor responde `409 SHIPPED_REFUND_REASON_NOT_APPLICABLE`.
   */
  shippedReason?: ShippedRefundReason;
}
/**
 * 💰 v1.80.8.6 (§M4-SHIP.18.12, clase R — NO SE DERIVA): «solo sería porque no llegó o estaban en mala condición»
 * (`PROJECT §S.11.4`). Literal cerrado; su lista vive en `SHIPPED_REFUND_REASONS`.
 */
export const SHIPPED_REFUND_REASONS = ['not_arrived', 'arrived_damaged'] as const;
export type ShippedRefundReason = (typeof SHIPPED_REFUND_REASONS)[number];
/** §M4-SHIP.18.12 (7): en `GET /admin/orders/:id`; `null` si el reembolso total no se ha cerrado. */
export interface FullRefundReviewDTO {
  afterShipment: boolean;
  /** = `isRefundReviewPending` del servidor. ⛔ La pantalla no lo recalcula. */
  pending: boolean;
  reason: ShippedRefundReason | null;
  note: string | null;
  recordedAt: string | null;
  recordedBy: { id: string; name: string | null } | null;
}
/** `POST /admin/orders/:id/shipped-refund-reason` (§M4-SHIP.18.12 (6), `@MoneyOut`). */
export interface RecordShippedRefundReasonRequest {
  reason: ShippedRefundReason;
  note?: string;
}
export interface RecordShippedRefundReasonResponse {
  orderId: string;
  outcome: 'recorded' | 'already_recorded';
  fullRefundReview: FullRefundReviewDTO;
}
/**
 * `422 REFUND_CONFIRMATION_REQUIRED`. v1.80.8.6: `required` gana `'shipped_reason'` (con `shipmentStatus`, sin
 * `items`); `'pieces_with_customer'` sigue con `items`. ⛔ La pantalla ramifica por `required`, no por el código.
 */
export interface RefundConfirmationRequiredDetails {
  required: ('pieces_with_customer' | 'shipped_reason')[];
  items?: { inventoryItemId: string; folio: string; state: 'already_withdrawn' }[];
  shipmentStatus?: 'enviado' | 'entregado';
}
export interface VaultPieceInPackedWithdrawalDetails {
  items: { inventoryItemId: string; folio?: string; shipmentId: string; shipmentStatus?: ShipmentStatus }[];
}
/** `POST /admin/orders/:id/reclaim-vault` (§M4-SHIP.18.10, SOLO super_admin; custodia, ⛔ no dinero). */
export interface ReclaimVaultRequest {
  note: string;
  confirmUnpacked?: boolean;
  /** v1.80.6 (SEC-SHIP-B12): 1–50, SOLO con `confirmUnpacked:true`. Ausente ⇒ todas las de la orden. */
  inventoryItemIds?: string[];
}
export interface ReclaimVaultResponse {
  orderId: string;
  reclaimed: string[];
  untouched: { inventoryItemId: string; state: VaultPieceState }[];
  chargebackNeedsManual: boolean;
  vaultPieces: VaultPieceDTO[];
}
/** `POST /admin/orders/:id/chargeback-inventory` (§M3, operador+). */
export interface ChargebackInventoryRequest {
  outcome: 'recuperada' | 'no_recuperada' | 'reexpedir';
  note: string;
}
export interface ChargebackInventoryResponse {
  orderId: string;
  outcome: ChargebackInventoryRequest['outcome'];
  inventoryItemIds: string[];
  shipmentId?: string;
  chargebackNeedsManual: false;
}

/**
 * Detalle M3 (`GET /admin/orders/:id`) — forma declarada en `API_CONTRACT §11 AdminOrderDetailDTO` + aditivos
 * v1.80 / v1.80.2 / v1.80.4 (§M4-SHIP.10, .15.13, .18.6).
 *
 * ⛔ NO extiende `AdminOrderDTO`/`OrderSummaryDTO` (QA s5 IMPORTANTE-1, 2026-10-04): esa herencia le daba un
 * `totalCents` en la RAÍZ que el detalle NO emite — el total vive en `breakdown.totalCents`. Leer la raíz pintaba
 * «MX$NaN» en producción y tsc no lo veía. Declarado a mano para que un lector de `o.totalCents` NO compile.
 */
export interface AdminOrderDetailDTO {
  /** §CREDITO-TIENDA §6: cómo se pagó (crédito / tarjeta). */
  storeCredit?: StoreCreditSplitDTO | null;
  id: string;
  userId: string | null;
  status: OrderStatus;
  /** §LAK A.2 / §SPEI B.3 (aditivos): ausentes = `ship` y `card`. */
  fulfillment?: OrderFulfillment;
  paymentMethod?: PaymentMethodKind;
  payment?: SpeiPaymentDTO;
  speiReceivedCents?: number;
  paymentExpiresAt?: string;
  /** §PEDIDOS-FALLIDOS (PF-5): ver `AdminOrderDTO`. */
  failureReason?: OrderFailureReason | null;
  failureDetail?: string | null;
  failedAt?: string | null;
  recoveryEmailSentAt?: string | null;
  /**
   * Dirección de envío congelada al cobrar (`Order.shippingAddressSnapshot`, viaja en `...cols` de
   * `admin-orders.controller.ts`). Con «Recoger en persona» es `{ pickup: 'lak' }`; ⛔ no se pinta.
   */
  shippingAddressSnapshot?: Partial<Pick<AddressDTO, 'recipientName' | 'line1' | 'line2' | 'neighborhood' | 'city' | 'state' | 'postalCode' | 'country' | 'phone'>> | { pickup?: string; recipientName?: string; phone?: string; address?: Partial<AddressDTO> } | null;
  /** §LAK A.2: dirección de Lak (mismo cuerpo que el cliente; solo en pedidos a recoger no entregados). */
  pickup?: OrderPickupDTO;
  /** El total, el subtotal y el IVA de la orden. ⛔ No hay `totalCents` en la raíz del detalle. */
  breakdown: BreakdownDTO;
  cfdiStatus?: CfdiStatus;
  invoiceRequested?: boolean;
  stripePaymentIntentId?: string | null;
  shippingFeeCents?: number;
  paymentMethodBrand?: string;
  paymentMethodLast4?: string;
  guestEmail?: string | null;
  claimedAt?: string;
  createdAt: string;
  /** 💰 v1.80.8.6 (§M4-SHIP.18.12 (7)): «Reembolso por revisar» (predicado del servidor). */
  refundReviewPending?: boolean;
  /**
   * v1.80.8.7 (A-1): SIEMPRE presente en el detalle admin; `null` ⇔ la orden nunca se liquidó. ⛔ La clave
   * ausente (servidor anterior) NO cuenta como `null`: la pantalla compara con `=== null`.
   */
  settledAt: string | null;
  /** 💰 v1.80.8.6 (§M4-SHIP.18.12 (7)): ∃ envío de la orden `enviado|entregado` (vivo). Solo pide el motivo ANTES; decide la tx1. */
  shipmentShipped?: boolean;
  /** 💰 v1.80.8.6: `null` si el reembolso total no se ha cerrado. */
  fullRefundReview?: FullRefundReviewDTO | null;
  orderNumber?: string | null;
  fulfillmentMode?: FulfillmentMode;
  isGuestOrder?: boolean;
  chargebackNeedsManual?: boolean;
  disputeOutcome?: 'won' | 'lost' | null;
  customer?: CustomerRefDTO | null;
  refundedCents?: number; // Σ Stripe `submitted|succeeded`
  manualRefundedCents?: number; // Σ SPEI `paid` (solo super_admin)
  /** §CREDITO-TIENDA §6: reparto de lo ya devuelto. `null` sin crédito. */
  refundTotals?: { cardCents: number; creditCents: number } | null;
  /** §CREDITO-TIENDA §6: reparto de lo que devolvería «Reembolsar» ahora. Informativo. */
  refundPreview?: { cardCents: number; creditCents: number } | null;
  refunds?: PaymentRefundDTO[];
  manualRefunds?: ManualRefundDTO[]; // solo super_admin
  items?: (Omit<OrderItemDTO, 'refund'> & {
    refund?: PaymentRefundDTO | null;
    /**
     * v1.82.1 (§PNL.10, E-6, ratificado): la llave de `refund-delivered` (`AdminOrderItemDTO.orderItemId: string`).
     * Opcional aquí solo por tolerancia a un backend anterior; sin ella no hay botón.
     */
    orderItemId?: string | null;
    /** v1.82 (§PNL.2): ver `DeliveredRefundDTO`. Ausente ⇒ servidor anterior ⇒ nada que ofrecer. */
    deliveredRefund?: DeliveredRefundDTO | null;
    /** §BOVEDA-COBRADA-SIN-PIEZAS (por confirmar; se leen por `lineFulfillment`). */
    fulfillmentState?: 'assigned' | 'replaced' | 'needs_attention' | 'unassigned' | null;
    fulfillmentFailedAt?: string | null;
    fulfillmentFailedReason?: string | null;
    replacedInventoryItemId?: string | null;
    folio?: string | null;
    replacedFolio?: string | null;
    /** §BOVEDA-REMEDIAR BR-12 (contrato f01175cd): quién remedió la línea. `operatorName` = nombre visible, sin email. */
    remedy?: { outcome: 'assigned' | 'replaced' | 'created'; folio: string; operatorName: string; at: string } | null;
    /** Aditivos de identificación (backend 92fe0cf0). */
    setKey?: string | null;
    imageUrl?: string | null;
    finish?: string | null;
  })[];
  shipments?: {
    id: string;
    status: ShipmentStatus;
    kind: AdminShipmentKind;
    requestedAt: string;
    preparedAt: string | null;
    carrier: string | null;
    trackingNumber: string | null;
  }[];
  vaultPlacement?: { id: string; status: VaultPlacementStatus } | null;
  vaultPieces?: VaultPieceDTO[]; // solo órdenes `vault`
  /** 💰 §AC.12 (aditivo): renglones de accesorio y paquetes. ⛔ Sin costo. */
  accessoryLines?: OrderAccessoryLineDTO[];
  /** 💰 §DSC.6 (914): el código del pedido en Ventas (también para `vault_operator`, lectura). Omitido sin código (I-1). */
  discount?: OrderDiscountDTO;
}

// ---- Cliente (§M4-SHIP.10 / .15.13 / .16) ----
/** `items[].refund` del cliente: solo filas `submitted|succeeded`. */
export interface CustomerItemRefundInfo {
  amountCents: number;
  /**
   * v1.82 (§PNL.2 «Lecturas que cambian»): de dónde salió el reembolso de ESTA carta. Ausente ⇒
   * backend anterior ⇒ se lee como `missing_at_prep`. La línea del cliente se elige por `kind`,
   * ⛔ nunca por el valor de `reason` (DESIGN_SYSTEM §60.2 a). BWA-92: el de preparación (`succeeded`) NO trae `kind` ni `reason`; `item_delivered` conserva ambos.
   */
  kind?: 'missing_at_prep' | 'after_delivery';
  /** `MissingReason` con `missing_at_prep`; `ShippedRefundReason` con `after_delivery`. */
  reason?: MissingReason | ShippedRefundReason;
  refundedAt: string;
}
export interface CustomerOrderShipmentDTO {
  id: string;
  status: ShipmentStatus;
  carrier: string | null;
  trackingNumber: string | null;
  requestedAt: string;
  pickingAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  shipTo: { recipientName: string; city: string; state: string; postalCode: string };
  /** ⭐ §19.12 (aditivo): solo si Skydropx la dio; ausente si no. */
  trackingUrl?: string;
  timeline?: CustomerTimelineEventDTO[];
}

// ---- Buylist (contrato §6) ----
// ⛔ v2.0 (P-48): `BuylistRule` / `BuylistRuleApplied` RETIRADOS del contrato vivo. No hay reglas por
// rareza/tier/acabado ni modos fixed/pct: hay UNA CURVA por eje (`PricingCurveDTO`). Lo que determinó
// el monto viaja ahora en `priceBasis` (§Enums).

// v1.3.1: POST /buylist/quote — expone `rarity` + `priceBasis` en vez de `category`.
// v1.6-finish: la respuesta ecoa el `finish` resuelto (validado ∈ availableFinishes); el acabado ya
// NO selecciona regla — solo elige DE QUÉ VARIANTE se lee el mercado (v2.0, §4.36.10).
// v2.0 (P-48): `rarity` se CONSERVA como dato INFORMATIVO del catálogo — el monto NO depende de ella.
export interface BuylistQuoteResponse {
  /** §CREDITO-TIENDA: oferta en crédito de esta línea (del servidor; `null`/ausente ⇒ sin crédito). */
  creditPriceCents?: number | null;
  rarity: string;
  finish: Finish;
  // v1.30 (§4.29): eco del `productId` (TCGplayer) cuando se cotizó un PRODUCTO SEPARADO
  // (deck_exclusive/promo, `separateProducts`). Ausente ⇒ línea de set_base (comportamiento v1.29).
  productId?: number;
  // v2.0: qué determinó el monto en el eje de COMPRA: bounty | override | market | floor | pending.
  priceBasis: PriceBasis;
  quote: {
    status: 'cotizada' | 'precio_pendiente';
    quotedPriceCents: number | null;
    currency: 'MXN';
  };
  referencePrice: { status: 'priced' | 'pending'; priceMxnCents?: number };
  paymentNotice: 'PAY_AFTER_RECEIPT';
  // §BUYLIST-ES §2 (ADITIVOS; ausentes con el dial apagado): idioma cotizado, oferta de cada idioma (cambiar el
  // segmento NO pide red), si la carta admite español y el desglose del idioma elegido.
  language?: CardLanguage;
  offers?: BuylistLanguageOffersDTO;
  spanishEligible?: boolean;
  breakdown?: BuylistBreakdownDTO | null;
  /** §BUYLIST-ES F4 (§3.4): ligas de la carta (vacío/ausente ⇒ sin segmento «De liga») y todas sus versiones elegibles. */
  stampOptions?: BuylistStampDTO[];
  /** §BALL: versiones con patrón de la carta, cada una con su `productId` (= `cardProductId` del producto) y su oferta en `versions[]`. */
  patternOptions?: BuylistPatternDTO[];
  versions?: BuylistVersionDTO[];
  /** §FOTO-STOCK §7 (FS-18): `true` ⇒ cupo 0, hoy no compramos más de esta carta. Sin existencias ni tope; la oferta no cambia. */
  atCap?: boolean;
}

// ---- Cotización en LOTE (contrato §6 · POST /buylist/quote/batch, v1.15) ----
// READ-ONLY. Cotiza N cartas en 1 request (mata el fan-out FE-12). SIN `qty` — el modelo es
// UNA línea por carta física (ARCHITECTURE §4.16b). Mismos campos que el quote por-carta.
export interface BuylistQuoteItemDTO {
  cardId: string;
  /**
   * ⚠️ v1.53 (MONEY, BREAKING — contrato §6, ARCHITECTURE §4.40): `"raw"` y SOLO `"raw"`.
   * El buylist compra raw NM (`PROJECT.md` §E; §K LOCKED: «el cotizador y el pipeline de buylist
   * siguen siendo solo para raw»; criterio 61). Ningún DTO de buylist tuvo NUNCA dónde capturar
   * QUÉ grado es un slab, así que el backend resolvía la referencia con un default silencioso a
   * `graded:PSA:10` —el grado MÁS CARO— y cotizaba cualquier graduada a ese precio. El tipo
   * literal cierra la puerta en compilación; la guarda que manda es server-side
   * (`422 BUYLIST_RAW_ONLY`, por-ítem en el batch).
   */
  productType: 'raw';
  rawCondition?: RawCondition;
  finish?: Finish;
  // v1.30 (§4.29, ADITIVO): el TCGplayer `productId` (== `CardProduct.tcgplayerProductId`, el MISMO
  // que `CardProductDTO.productId` de `separateProducts`) cuando la línea es un PRODUCTO SEPARADO
  // (deck_exclusive/promo). Presente ⇒ la línea es ESE producto (acabado ∈ `CardProduct.finishes`,
  // referencia por ese `cardProductId`, precio PROPIO). Ausente ⇒ set_base por (cardId, finish).
  productId?: number;
  /** §BUYLIST-ES: idioma declarado de la carta; omitido ⇒ `en` (comportamiento de siempre). */
  language?: CardLanguage;
}

// Payload de éxito por ítem = MISMO shape que la respuesta de POST /buylist/quote por-carta.
// `rarity` puede ser null (p. ej. sellado sin rareza); el resto espeja BuylistQuoteResponse.
export interface BuylistQuotePayload {
  /** §CREDITO-TIENDA (ver `BuylistQuoteResponse.creditPriceCents`). */
  creditPriceCents?: number | null;
  rarity: string | null;
  finish: Finish;
  // v1.30 (§4.29): eco del `productId` cotizado (snapshot). Ausente ⇒ línea de set_base.
  productId?: number;
  // v2.0 (P-48): reemplaza a `appliedRule`. `precio_pendiente` ⇔ priceBasis="pending".
  priceBasis: PriceBasis;
  quote: {
    status: 'cotizada' | 'precio_pendiente';
    quotedPriceCents: number | null;
    currency: 'MXN';
  };
  referencePrice: { status: 'priced' | 'pending'; priceMxnCents?: number };
  paymentNotice: 'PAY_AFTER_RECEIPT';
  // §BUYLIST-ES §2 (ADITIVOS; ausentes con el dial apagado): idioma cotizado, oferta de cada idioma (cambiar el
  // segmento NO pide red), si la carta admite español y el desglose del idioma elegido.
  language?: CardLanguage;
  offers?: BuylistLanguageOffersDTO;
  spanishEligible?: boolean;
  breakdown?: BuylistBreakdownDTO | null;
  /** §BUYLIST-ES F4 (§3.4): ligas de la carta (vacío/ausente ⇒ sin segmento «De liga») y todas sus versiones elegibles. */
  stampOptions?: BuylistStampDTO[];
  /** §BALL: versiones con patrón de la carta, cada una con su `productId` (= `cardProductId` del producto) y su oferta en `versions[]`. */
  patternOptions?: BuylistPatternDTO[];
  versions?: BuylistVersionDTO[];
  /** §FOTO-STOCK §7 (FS-18): `true` ⇒ cupo 0, hoy no compramos más de esta carta. Sin existencias ni tope; la oferta no cambia. */
  atCap?: boolean;
}

// Resultado por ítem: ok:true trae la cotización; ok:false trae el error de ESE ítem (NO tumba el
// lote → HTTP 200). `index` = posición 0-based en el request items[] (llave de correlación robusta
// ante cardId+finish+productId repetidos); `cardId` se ecoa. Errores por-ítem: NOT_FOUND |
// FINISH_NOT_AVAILABLE | PRODUCT_NOT_FOUND (v1.30: productId inexistente) | PRODUCT_CARD_MISMATCH
// (v1.30: productId no cuelga del cardId → rechazo validado, NUNCA fusión silenciosa con el set_base)
// | BUYLIST_RAW_ONLY (v1.53: productType != "raw", ARCHITECTURE §4.40).
//
// ⚠️ v1.53 — `BUYLIST_RAW_ONLY` es un error POR ÍTEM, NO del request. El contrato (§6) lo pone
// aquí a propósito: un lote de 50 con UNA línea no-raw devuelve HTTP 200 con esa línea `ok:false`
// y las otras 49 cotizadas. Pintarlo como fallo global anularía la razón de ese diseño. El front
// ya no puede emitirlo (`BuylistQuoteItemDTO.productType` es `"raw"`), pero un bundle viejo en
// caché o una línea legacy sí puede recibirlo: degrada por-línea como cualquier otro código.
export type BuylistBatchQuoteResultDTO =
  | ({ index: number; cardId: string; ok: true } & BuylistQuotePayload)
  | {
      index: number;
      cardId: string;
      ok: false;
      error: {
        code:
          | 'NOT_FOUND'
          | 'FINISH_NOT_AVAILABLE'
          | 'PRODUCT_NOT_FOUND'
          | 'PRODUCT_CARD_MISMATCH'
          | 'BUYLIST_RAW_ONLY'
          | 'LANGUAGE_NOT_ELIGIBLE'
          | 'LANGUAGE_NOT_AVAILABLE'
          | 'STAMP_NOT_AVAILABLE';
        message: string;
      };
    };

export interface BuylistBatchQuoteResponse {
  results: BuylistBatchQuoteResultDTO[];
}

// ---- Política pública del cotizador (contrato §6/§11 · GET /buylist/quote-policy, v1.51.4/D43) ----
// UN SOLO ENTERO, y el DTO importa tanto por lo que NO lleva como por lo que lleva. Es la ÚNICA
// cifra de dinero que el cotizador público conoce y existe para el criterio 132(a) de PROJECT.md:
// «el botón no procede y la pantalla dice CUÁNTO FALTA, con el número correcto» (el 422 del
// servidor no puede alimentar esa pantalla: si el botón no procede, no se manda nada).
// ⛔ NO lleva `shippingFeeCents` — bajo D43 el cotizador dice el envío EN PALABRAS y ninguna
//    pantalla pública consume la tarifa. La exclusión es del CONTRATO, no de la disciplina del
//    front: un valor que no llega al navegador no se puede pintar por accidente.
// ⛔ NO lleva plazos, topes AML, umbral de INE, `currency`, `shortfallCents` ni ningún derivado
//    del carrito (el carrito es estado del cliente; el faltante AUTORITATIVO lo da el
//    `422 BUYLIST_MINIMUM_NOT_MET` de POST /buylist/requests).
// ✅ Resta AUTORIZADA en cliente: `faltante = minimumRequestCents − totalCarrito`.
// ⛔ Resta PROHIBIDA: `neto ≈ total − tarifa` (además de imposible: la tarifa no viaja).
export interface BuylistQuotePolicyDTO {
  /** §CREDITO-TIENDA: `null`/ausente ⇒ crédito apagado o servidor anterior: no se pinta nada. */
  storeCredit?: { bonusPct: number } | null;
  minimumRequestCents: number;
  /**
   * §BUYLIST-ES (F1/F2, docs/API_CONTRACT_BUYLIST_ES.md §1): ADITIVOS. Ausentes o `false` ⇒ la UI NO pinta nada
   * de idioma (sin regresión). `spanishPenaltyPct` es solo para el texto del segmento; el monto lo manda el servidor.
   */
  spanishEnabled?: boolean;
  leagueEnabled?: boolean;
  spanishPenaltyPct?: number;
}

/**
 * §BUYLIST-ES §3/§3.2 · desglose por línea, en ESTE orden: mercado → castigo de idioma → mercado ajustado → curva →
 * (tope) → oferta. Lo calcula el servidor en centavos enteros; el front NO calcula dinero ni multiplica `ajustado × %`.
 * `languagePenalty:null` ⇒ línea en inglés. `cents` del castigo es NEGATIVO. `curveBp` es INFORMATIVO (puntos base;
 * `curveOfferCents` es la oferta de la curva antes de topes). `cap` ≠ null ⇒ el tope recortó y `finalOfferCents = cap.cents`.
 * `source:'override'` ⇒ precio fijo por carta con castigo de idioma (`curveBp` null, `cap` null; el precio fijo va en `marketMxnCents`).
 * `source:'bounty'` ⇒ línea EN con recompensa (no lleva castigo de idioma; el desglose no se pinta).
 */
export interface BuylistBreakdownDTO {
  marketMxnCents: number | null;
  languagePenalty: { pct: number; cents: number } | null;
  adjustedMarketCents: number;
  curveBp: number | null;
  curveOfferCents?: number | null;
  /**
   * BES-4 (§9.2): en el DTO del CLIENTE `cents` NO viaja (ni `curveOfferCents`); con `reason:'floor'` el servidor manda
   * además `curveBp:null` y la UI pinta «Oferta mínima de la tienda», jamás una cifra de tope. El DTO admin lo conserva.
   */
  cap: { reason: 'en_offer' | 'floor'; cents?: number } | null;
  source?: 'curve' | 'override' | 'bounty' | 'pending' | 'received';
  finalOfferCents: number | null;
  /** §MESA-VERSION regla 5 · solo DTO admin: el monto se tecleó en la mesa (la versión recibida no tenía precio). */
  manual?: true;
}

/** §MESA-VERSION «Señales (a)» · `details` del `422 VERSION_PRICE_UNAVAILABLE`; la marca solo viene si se puede teclear el monto. */
export interface VersionPriceUnavailableDetails {
  reason?: 'no_price' | 'wrong_card';
  itemId?: string;
  receivedKey?: string;
  manualPriceAllowed?: true;
}

/** §MESA-VERSION 8h · `details` del `409 CONFLICT` `ITEM_FINAL`; `itemStatus:'rechazada'` = rechazada por otra causa y lo llegado vale menos. */
export interface ItemFinalDetails {
  reason?: 'ITEM_FINAL';
  itemId?: string;
  itemStatus?: SellItemStatus;
}

/** §BUYLIST-ES F4 (§3.4) · versión de liga de una carta: `{type,label,productId}` (la etiqueta sale de `card-version.ts`). */
/** §BALL: versión con patrón en el cotizador/buylist; `productId` es el `CardProduct` del patrón (viaja como `cardProductId`). */
export interface BuylistPatternDTO extends PatternDTO {
  productId: number;
}

export interface BuylistStampDTO {
  type: string;
  label: string;
  productId: number;
}

/**
 * §BUYLIST-ES F4 (§2, §3.4) · una fila por combinación idioma × (normal | cada liga): lo que ofrecemos por ESA versión. El
 * segmento «Normal | De liga» y el de idioma eligen entre estas cifras SIN otra llamada; ⛔ el front no calcula ninguna.
 * `offerCents:null` ⇒ sin oferta para esa versión (`reason`), nunca se paga la normal en su lugar.
 */
export interface BuylistVersionDTO {
  key: string;
  language: CardLanguage;
  stamp: BuylistStampDTO | null;
  /** §BALL: versión con patrón y su propia oferta (curva sobre SU mercado); el cliente no la calcula. */
  pattern?: BuylistPatternDTO | null;
  offerCents: number | null;
  reason: 'no_reference' | 'language_not_eligible' | 'precio_pendiente' | null;
}

/** §BUYLIST-ES §2 · ofertas por idioma de la versión elegida (centavos | null = sin oferta). */
export interface BuylistLanguageOffersDTO {
  en: number | null;
  es: number | null;
}

// v1.3.1: `category` (BuylistCategory) REEMPLAZADO por `rarity`; v2.0 (P-48) retira `appliedRule`
// y lo sustituye por la instrumentación de la decisión de precio (`priceBasis`/`marketBracket`).
export interface SellItemDTO {
  id: string;
  card: CardDTO;
  productType: ProductType;
  rawCondition?: RawCondition;
  sealedSubtype?: SealedSubtype;
  // v1.6-finish: snapshot del acabado aplicado en la cotización/solicitud. Determina la
  // regla y la referencia usadas; se propaga al InventoryItem al convertir (M5).
  finish: Finish;
  // v1.30 (§4.29): snapshot del TCGplayer `productId` cuando el ítem es un PRODUCTO SEPARADO
  // (deck_exclusive/promo). Se propaga al InventoryItem al convertir (M5, ligado a ESE producto,
  // no al set_base). Ausente/null ⇒ línea de set_base (comportamiento actual, retrocompatible).
  productId?: number;
  // §BUYLIST-ES (ADITIVOS): idioma declarado y desglose congelado; ausentes ⇒ servidor anterior ⇒ inglés, sin chip.
  language?: CardLanguage;
  breakdown?: BuylistBreakdownDTO | null;
  /**
   * §BUYLIST-ES F3/F4 (§2, §4.3; ADITIVOS): versión DECLARADA (`stamp`, liga o `null`) y lo que se RECIBIÓ al verificar.
   * `receivedVersionSet` = la recepción ya fijó la versión; `receivedBreakdown` (`source:'received'`) explica el monto de
   * lo recibido en el mismo orden de §3. Ausentes ⇒ servidor anterior ⇒ no se pinta nada.
   */
  stamp?: BuylistStampDTO | null;
  /** §BALL: versión con patrón declarada (viaja como `productId` de la línea); `null`/ausente = sin patrón. */
  pattern?: BuylistPatternDTO | null;
  receivedLanguage?: CardLanguage | null;
  receivedStamp?: BuylistStampDTO | null;
  /** §PATRON-COMPRA 9d: lo recibido cuando es un patrón (mismas condiciones que `receivedStamp`, que ahí va `null`). */
  receivedPattern?: BuylistPatternDTO | null;
  receivedVersionSet?: boolean;
  receivedBreakdown?: BuylistBreakdownDTO | null;
  // v2.0 (P-48): snapshot INFORMATIVO del catálogo — el monto no depende de la rareza (criterio 84).
  rarity?: string;
  // v2.0 (P-48, §N.8 instrumentación): `appliedRule` SE RETIRA. La línea persiste la decisión de
  // precio: mercado crudo, qué la determinó y el bracket de escala FIJA. Filas históricas los omiten.
  marketMxnCents?: number | null;
  priceBasis?: PriceBasis;
  marketBracket?: MarketBracket | null;
  /**
   * 💰 rev BSD-1 (errata BSD-1.4 punto 8): en la proyección de CLIENTE de un cierre `expirada` + `no_offer`/`not_continued`
   * las cuatro cifras de la línea (`quotedPriceCents`, `approvedPriceCents`, `offeredPriceCents`, `marketMxnCents`) llegan
   * `null` EXPLÍCITO. El tipo lo dice para que ningún consumidor las lea sin guarda.
   */
  quotedPriceCents?: number | null;
  approvedPriceCents?: number | null;
  itemStatus: SellItemStatus;
  inventoryItemId?: string;
  // v1.18-buylist-rejects (contrato §11): poblados SOLO si itemStatus="rechazada"; en
  // cualquier otro status van null/omitidos. Los plazos se DERIVAN server-side de
  // rejectedAt (+7d devolución a costo del usuario / +30d abandono); legacy → null.
  // INVARIANTE: un ítem `rechazada` tiene approvedPriceCents=null (no suma en el total).
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  returnDeadlineAt?: string | null;
  abandonDeadlineAt?: string | null;
  // ---- §BUYLIST-FLUJO F2 (anexo §1) · opcionales: servidor anterior ⇒ ausentes ⇒ la UI no inventa nada ----
  /** Baja de precio de la línea (`null`/ausente si nunca hubo). El vendedor recibe `reasonText`, nunca `reasonCode`. */
  revision?: BuylistRevisionDTO | null;
  rejectionCode?: BuylistRejectionCode | null;
  /** Solo líneas `rechazada` con `rejectionCode ≠ not_received`; `null` si `not_received`. */
  pickup?: BuylistPickupDTO | null;
  // ---- v1.51 (M-46, contrato §11 `SellItemDTO +=`) · LA LÍNEA DE LA OFERTA ----
  // Poblados desde que la oferta se emite. Los TRES que siguen son los ÚNICOS de ese bloque
  // que el contrato deja viajar al CLIENTE; ver la nota de abajo sobre los que faltan.
  /** `buy` = la compramos; `skip` = NO la compramos (se lista igual, criterio 118). */
  offerDecision?: BuyDecision | null;
  /**
   * ⚠️ **El precio OFERTADO, congelado** (D2/D9): no se mueve jamás. `null` en las líneas
   * `skip` — y **jamás `0`**: cero es un precio y en una línea que no compramos no hay precio
   * (§23.4.2, decisión 3). La UI pinta «No entra en esta oferta», nunca `MX$ 0.00`.
   */
  offeredPriceCents?: number | null;
  /** §NETO-VENDEDOR: lo que la línea suma al depósito (`0` = no se paga); solo en el detalle del vendedor. */
  depositCents?: number | null;
  /**
   * La CONDICIÓN NM de esta línea, **ya renderizada por el backend** en el `locale` del dueño
   * y **es el mismo string que usó el correo** (criterio 161(d), §23.5a: pantalla y correo
   * dicen lo mismo palabra por palabra). El front lo pinta VERBATIM y **no tiene copia
   * propia**: dos plantillas distintas rompen la identidad en el primer cambio de copy.
   * Solo existe en la proyección de CLIENTE.
   */
  condition?: string | null;
  // ⚠️ **LO QUE DELIBERADAMENTE NO SE DECLARA AQUÍ.** El contrato §11 lista además
  // `offerDerivedPriceCents`, `offerOverrideReason`, `offerPriceBasis`, `offerMarketMxnCents`
  // y `offerMarketBracket`, y los marca **ADMIN-ONLY** (deliberación interna + cifras de la
  // mesa de decisión). Este mismo `SellItemDTO` es el que consume el PORTAL DEL VENDEDOR, así
  // que declararlos aquí sería dejar a mano —con autocompletado— justo los campos que el
  // contrato prohíbe enseñarle. **Un campo que no está en el tipo no se pinta por accidente.**
  // Cuando la mesa de decisión (M5) los necesite, entran en su DTO admin, que es el sitio donde
  // el compilador puede seguir distinguiendo las dos audiencias.
}

/** Contrato §Enums (v1.51): el cherry-pick AL OFERTAR. */
export type BuyDecision = 'buy' | 'skip';

/**
 * Snapshot de la dirección de ORIGEN congelado al crear la solicitud (contrato §11, v1.51.3 ·
 * D36/D37). Es **el dato del propio vendedor** y lo que vamos a IMPRIMIR en la guía; por eso se
 * le muestra desde el principio (§23.5e). PII: nunca en listados ni en correos.
 */
export interface PickupAddressSnapshotDTO {
  line1: string;
  line2?: string;
  neighborhood?: string;
  city: string;
  state: string;
  postalCode: string;
  country: 'MX';
  /** Teléfono DEL DOMICILIO (va en la etiqueta), no `User.phone`. */
  phone: string;
  capturedAt: string;
}

/**
 * **LA OFERTA COMO LA VE EL VENDEDOR** (contrato §11 `SellOfferPublicDTO`, v1.51/v1.51.1).
 *
 * Presente **solo** cuando la oferta está emitida (`offerState='sent'`); `null` en cualquier
 * otro caso. **NUNCA lleva `offerState`** (una `pending_authorization` le filtraría al vendedor
 * la existencia y el orden de magnitud de nuestro tope interno) ni ninguna cifra de la mesa.
 *
 * **Los TRES montos, sin letras chiquitas** (D16, criterios 133/134): `grossCents` = valor de
 * las cartas; `shippingFeeCents` = el envío que ponemos y descontamos (D31: SIEMPRE la tarifa
 * congelada, ya no existe el caso `0`); `netCents` = **lo que se deposita**, y es **la cifra
 * vinculante**. ⚠️ **La UI no calcula ninguno de los tres, ni la resta** (R4 de §23.0): los
 * pinta como llegan. D31 retiró `shippingPaidByUs` y `depositField` — con una sola banda solo
 * podían valer una cosa, así que **la UI no ramifica**: lo que se deposita es siempre el neto.
 *
 * **Plazos:** ISO datetime **ya resuelto** en días hábiles (`America/Mexico_City`). ⚠️ **El
 * front NO recalcula plazos** (criterio 154): dos implementaciones de «día hábil» hacen que la
 * pantalla y el correo digan fechas distintas.
 */
export interface SellOfferPublicDTO {
  sentAt: string;
  grossCents: number;
  shippingFeeCents: number;
  netCents: number;
  acceptDeadlineAt: string;
  acceptedAt: string | null;
  shipDeadlineAt: string | null;
  sellerShippedDeclaredAt: string | null;
  carrier: string | null;
  trackingNumber: string | null;
  /**
   * El texto legal **renderizado por el backend** (mismas plantillas que el correo).
   * `perLineConditionLabel` es la frase corta que va pegada a cada monto (R2) y `consequence`
   * el bloque de qué pasa con la carta que no llegue NM. **El front no tiene copia propia.**
   */
  terms: { perLineConditionLabel: string; consequence: string };
  lines: SellItemDTO[];
}

export interface SellRequestDTO {
  sellRequestId: string;
  status: SellRequestStatus;
  /**
   * v1.51 (M-46, ARCHITECTURE §4.39c sitio 9) — **DERIVADO SERVER-SIDE** de los CUATRO
   * terminales (`pagada|rechazada|abandonada|expirada`). Viaja en la LISTA y en el DETALLE
   * de la proyección de cliente.
   *
   * ⚠️ **Obligatorio a propósito.** Si fuera opcional, cada consumidor escribiría un
   * `?? <adivinanza local>` y volvería la copia del set que este campo vino a borrar.
   * El frontend NO recodifica el set: pregunta aquí.
   */
  isTerminal: boolean;
  /** v1.51.1 (D33): por qué expiró; `null`/ausente si no está `expirada`. Ver §23.1d. */
  expiredReason?: SellRequestExpiryReason | null;
  /**
   * 💰 rev BSD-1 (errata BSD-1.1 C-1): campo PLANO, en LISTA y DETALLE. `true` ⇔ guía viva de entrada de Skydropx con
   * número ∧ `status='aceptada'`. ⛔ La pantalla no lo deduce de `offer.trackingNumber` (UX-BSD-4). Opcional en el tipo
   * (servidor anterior): ausente se lee como `false`.
   */
  labelPdfAvailable?: boolean;
  /** §BUYLIST-PERSONA: el dueño acordó entrega en persona ⇒ sin guía que imprimir (el vendedor no lo elige). */
  deliveryMode?: BuylistDeliveryMode;
  personaDueAt?: string | null;
  /** §BUYLIST-RASTREO (aditivo; nombres por confirmar): misma línea de paquetería para el vendedor. */
  inboundCarrier?: InboundCarrierDTO | null;
  /** `null` EXPLÍCITO en un cierre `expirada` + `no_offer`/`not_continued` (v1.51.4 §6 + errata BSD-1.4 punto 8). */
  quotedTotalCents: number | null;
  ineRequired: boolean;
  items: SellItemDTO[];
  createdAt?: string;
}

/**
 * **DETALLE** de la proyección de cliente (`GET /buylist/requests/:id`).
 *
 * ⚠️ Es un tipo aparte **por mandato del contrato** (v1.51.8): la lista y el detalle son
 * *shapes distintos* y el contrato lo resuelve **campo por campo**, no en bloque. `offer` es un
 * DTO anidado y pesado (tres montos + desglose línea por línea + guía) y **no viaja en la
 * lista**; `isTerminal` sí viaja en las dos. Separar los tipos hace que ninguna pantalla de
 * listado pueda leer un `offer` que el servidor no manda — y que el compilador lo diga.
 */
export interface SellRequestDetailDTO extends SellRequestDTO {
  /** §CREDITO-TIENDA §6: cómo se le paga. Ausente ⇒ servidor anterior (transferencia). */
  payoutMethod?: SellPayoutMethod;
  /** §CREDITO-TIENDA §6: las cifras en crédito; `null`/ausente ⇒ esta oferta no tiene crédito. */
  storeCredit?: SellStoreCreditDTO | null;
  /**
   * `null` salvo con la oferta EMITIDA. ⚠️ **Opcional a propósito**, aunque el contrato lo
   * declare siempre presente: durante el despliegue incremental del ciclo un backend anterior
   * responde el detalle sin el campo, y el fallo tiene que caer del lado seguro. Ausente se
   * lee **igual que `null`** ⇒ la pantalla muestra el estado PREVIO a la oferta (§23.5d), que
   * no promete dinero, no ofrece guía y no ofrece aceptar. Lo contrario —asumir que hay
   * oferta— sería pintar un contrato vinculante a partir de datos que no llegaron.
   */
  offer?: SellOfferPublicDTO | null;
  /**
   * v1.51.3 (D36/D37): la dirección de ORIGEN congelada. Se le muestra al vendedor **desde el
   * principio** (es SU dato y es lo que vamos a imprimir). `null` en filas legacy.
   * ⚠️ No confundir con NUESTRA dirección, que sigue oculta hasta la aceptación (criterio 114).
   */
  pickupAddress?: PickupAddressSnapshotDTO | null;
  /**
   * v1.51.4 (D42): **cuándo** cancelamos la última oferta que el vendedor SÍ vio; `null` en
   * cualquier otro caso. Viaja **el cuándo y nada más** (ni motivo, ni montos, ni cuántas
   * veces). Existe para que el portal no contradiga al correo 5.
   */
  lastOfferCancelledAt?: string | null;
  /** §NETO-VENDEDOR: lo que se depositará o se depositó. Ausente ⇒ servidor anterior ⇒ la pantalla de siempre. */
  deposit?: SellDepositDTO | null;
}

/** §NETO-VENDEDOR §1 · cifras del depósito, calculadas por el servidor (la pantalla no suma ni resta). */
export interface SellDepositDTO {
  state: 'estimated' | 'current' | 'paid';
  grossCents: number | null;
  shippingFeeCents: number | null;
  netCents: number;
  pendingRevision: boolean;
}

/**
 * Respuesta de `POST /buylist/requests/:id/offer-response` (contrato §6, v1.51).
 * `acceptedAt` solo en la rama `accept`.
 */
export interface SellOfferResponseDTO {
  sellRequestId: string;
  status: 'aceptada' | 'rechazada';
  acceptedAt?: string;
  isTerminal: boolean;
  offer: SellOfferPublicDTO;
}

// ---- Admin (contrato §10-11) ----
/**
 * §M10-IVA.7 — **VENTAS BRUTAS Y NETAS** (D55(b), pregunta **70**).
 *
 * ⛔ **`amountCents` DESAPARECIÓ** (se renombró a `grossAmountCents`). **Rompe al front — y debe
 * romperlo**: la tarjeta pasa de una cifra a dos, y *un «amount» conviviendo con otro «amount»
 * distinto es la ambigüedad que este pase entero existe para matar*.
 *
 * ⭐ **Identidad NORMATIVA y exacta** —lo que hace la diferencia **explicable** en vez de sospechosa:
 * ```
 * grossAmountCents ≡ netAmountCents + netShippingRevenueCents + ivaCents + processingFeeCents
 * ```
 * ⛔ **El neto NO es «bruto − IVA»**: eso dejaría la comisión dentro y no coincidiría con
 * `incomeCents` del P&L ⇒ **tres números**, peor que el problema que se quiso cerrar.
 * `netAmountCents` sale **del mismo helper** que `pnl.incomeCents` ⇒ no pueden divergir
 * (candado `IVA-10(b)` lo asierta como **igualdad entre los dos endpoints**).
 *
 * **Rol: `super_admin`.** `vault_operator` no recibe esta tarjeta (sin cambio).
 */
/** I-4 (§REPORTES-CEO §2): al `vault_operator` el servidor manda `null` en todo `*Cents` (la clave se conserva); el conteo sí. */
export interface DashboardSalesPeriodDTO {
  count: number;
  /** `Σ Order.totalCents` ← **lo que el cliente pagó**, con comisión y envío DENTRO. */
  grossAmountCents: number | null;
  /** `Σ netRevenueCents(o)` ← ⭐ **el MISMO helper que `pnl.incomeCents`**. Mercancía, sin IVA, sin comisión y sin envío. */
  netAmountCents: number | null;
  /** `Σ Order.ivaCents`. */
  ivaCents: number | null;
  /** `Σ netShippingRevenueCents(o)`. */
  netShippingRevenueCents: number | null;
  /** `Σ Order.processingFeeCents`. */
  processingFeeCents: number | null;
}

export interface DashboardDTO {
  profitPeriodCents?: number;
  salesPeriod: DashboardSalesPeriodDTO;
  workQueue: {
    shipments: number;
    buylist: number;
    disputes: number;
    pendingPrices: number;
    /**
     * v1.80 (§M4-SHIP.11): «Pedidos por preparar» INCLUYE bóveda — el mismo cuerpo que el `summary`.
     * ⛔ `shipments` no cambia de cifra (envíos vivos). Opcionales: aditivos.
     */
    toPrepare?: { ship: number; vault: number; toReplace: number; toReplaceOverdue: number };
    stuckRefunds?: number;
    /** v1.80.2: SOLO super_admin (`null` para el operador). */
    manualRefunds?: { pending: number; pendingCents: number; oldestCreatedAt: string | null } | null;
    /** v1.80.3 (SEC-SHIP-M1): SOLO super_admin (`null` para el operador). */
    operatorRefunds?: { last24hCount: number; last24hCents: number; last30dCents: number } | null;
    /** 💰 v1.80.8.6 (§M4-SHIP.18.12 (7)): SOLO super_admin (`null` para el operador ⇒ la tarjeta no existe). */
    refundReviews?: { pending: number; oldestRefundedAt: string | null } | null;
    /**
     * 💰 v1.80.12.9 (§19.29.9, D2f): SOLO super_admin (`null` para el operador ⇒ la tarjeta no existe, GAS-1).
     * `labelSpend24h` = las 24 h MÓVILES de TG-1 (se rotula «últimas 24 h», ⛔ nunca «hoy»); `capCents: null` ⇔ el dueño.
     */
    spendControl?: SpendControlDTO | null;
    /**
     * v1.80.12.16 (§M4-SHIP.19.13 + §19.35.5 fila 1, F-1): «Alertas de envíos», los DOS roles. Opcional: un servidor
     * anterior no la manda ⇒ la tarjeta no existe. `lowBalance: null` ⇔ proveedor `off` o Skydropx sin respuesta.
     * `withLabelAlert` = envíos con `labelAlert ≠ null` (el mismo cuerpo que el DTO); `withCarrierAlert` =
     * `carrierAlertActive`; `labelProcessing` = `labelPending ≠ null`. ⛔ Nunca trae la cifra del saldo (T.11).
     * La tarjeta lee `withLabelAlert` con `Number.isFinite`: un servidor con D2f y sin B-3 no lo manda (§43.22.2 ⇒ «—»).
     */
    shipping?: { lowBalance: boolean | null; withCarrierAlert: number; withLabelAlert: number; labelProcessing: number } | null;
    /** 💰 rev BSD-1 (BSD-1.1 C-3): hermano de `buylist` (que sigue siendo un número). Solicitudes con `guideDueSoon`. */
    buylistGuideDueSoon?: number;
    /** 💰 rev BSD-1 (BSD-1.3 punto 4): solicitudes cuya guía de entrada tiene `labelAlert ≠ null`. */
    buylistInboundLabelAlert?: number;
    /** §BOVEDA-COBRADA-SIN-PIEZAS (forma por confirmar con backend): pedidos pagados con cartas sin asignar. Se lee por `unassignedOrdersCount`. */
    vaultOrdersWithUnassignedItems?: number | null;
  };
  /** §BOVEDA-COBRADA-SIN-PIEZAS: variante en la raíz (por confirmar); mismo lector. */
  vaultOrdersWithUnassignedItems?: number | null;
  inventoryValueCents?: number;
  custodyValueCents?: number;
  buylistPeriod: { count: number; amountCents: number | null };
  dataHealth: {
    pendingPriceCount: number;
    lastPriceSyncAt?: string;
    lastFxAt?: string;
    /**
     * v1.113⟨portada⟩ (§DYN.2.5): salud del cambio diario de Destacadas. Aditivo y sin dinero (lo ve también
     * `vault_operator`). Opcional: un servidor anterior no lo manda ⇒ la fila no existe. `stale` ⇔ el día servido no es
     * el esperado pasada su hora + 15 min, o la lectura falló.
     */
    featuredRotation?: {
      status: DataHealthStatus;
      servingBusinessDate: string | null;
      expectedBusinessDate: string;
    };
    /** 💰 v1.113⟨portada⟩ (§DYN.5.8): salud del cálculo diario del precio del día (`ListingPrice`). */
    listingPrices?: { status: DataHealthStatus; lastDailyBusinessDate: string | null };
  };
  launchProgress: {
    users: number;
    salesSettled: number;
    buylistPaid: number;
    withdrawalsNoDispute: number;
  };
}

export interface InventoryItemDTO {
  id: string;
  folio: string;
  card: CardDTO;
  /** §IDS.4 (v1.116⟨ids⟩): versión de la pieza (idioma + liga). Opcional en el tipo (servidor anterior ⇒ inglés). */
  version?: VersionDTO;
  productType: ProductType;
  rawCondition?: RawCondition;
  sealedSubtype?: SealedSubtype;
  // v1.23-sealed-sales: condición del sellado (mint|minor_box_damage); solo productType='sealed'.
  sealedCondition?: SealedCondition;
  // v1.6-finish: acabado de la copia física (M1). graded/sealed → "normal".
  finish?: Finish;
  /** §BALL-14: versión con patrón de la pieza (`null`/ausente = sin patrón). */
  pattern?: PatternDTO | null;
  gradingCompany?: GradingCompany;
  gradeValue?: string;
  // v1.2: nº de certificado PSA/CGC (requerido para publicar una gradeada).
  certNumber?: string;
  status: InventoryStatus;
  ownerType: OwnerType;
  location?: { id: string; label: string; zone: VaultZone };
  referenceValue?: PriceInfo;
  listPriceCents?: number;
  acquisitionType?: AcquisitionType;
  acquisitionCostCents?: number;
  // v1.23-sealed (contrato §M1, read-only en M1; solo `productType='sealed'`): mapeo curado al producto
  // TCGplayer/TCGCSV (`null`/omitidos si NO mapeado, M-23) y su referencia informativa. ⛔ El mapeo NO se
  // edita por `PATCH /admin/inventory/items/:id` — solo por `PUT /admin/pricing/sealed/items/:itemId/mapping`.
  // §M2-SK: una pieza sellada SIN `tcgplayerProductId` no tiene clave de mercado ⇒ su precio es
  // `listPriceCents` (SK-4) o ligarla a su presentación; nunca un override bajo `'sealed'` (SK-3).
  tcgplayerProductId?: number | null;
  tcgplayerGroupId?: number | null;
  sealedMarketRef?: PriceInfo | null;
  /**
   * v1.80.8.7 (S-2, §M1 «v1.80.8.7» punto 3): SOLO en el LISTADO y SOLO en sellado de plataforma
   * `in_stock | listed` — el precio de venta de hoy, misma derivación que `pending-publish`. En toda otra fila la
   * clave no viaja (⛔ raw/graded: P-PRE-1).
   */
  resolvedSalePriceCents?: number | null;
  priceBasis?: PriceBasis | null;
  /**
   * §M11-SP.12.7 / 13.5 — identidad del producto. Regla: se decide por `productType` PRIMERO. En `sealed` la clave
   * viene siempre (`string` = ligada, `null` = sin producto); en raw/graded el listado no la trae y ⛔ no se lee.
   * (El detalle `GET …/items/:id` la trae en toda fila, raw/graded `null`, §M11-SP.13.6.)
   */
  sealedProductId?: string | null;
  /** §M11-SP.12.7 — solo filas S-2 ligadas: el conteo del PRODUCTO (⛔ no las filas de la página). */
  sealedProductPieces?: SealedProductPiecesDTO;
  /** §M11-SP.1/12.4 — solo filas S-2: de qué peldaño sale el precio. */
  sealedPriceOrigin?: SealedPriceOrigin;
  /** §M11-SP.12.4 — solo filas S-2: `P` del dueño del producto; `null` = no hay. Es el `expected` del editor. */
  sealedProductDisplayPriceCents?: number | null;
  /** §M11-SP.12.4 — solo filas S-2: el `P` de ESTA pieza (con IVA). ⛔ `resolvedSalePriceCents` es `L`. */
  resolvedDisplayPriceCents?: number | null;
  /** §PISO-COSTO §5 — solo `super_admin`: la pieza (o su SKU) frenada/liberada por costo; `null`/ausente = normal. */
  costFloor?: { kind: 'sku' | 'piece'; status: 'blocked' | 'released' } | null;
}

// ⭐ §M2 (v1.23-sealed) · `PUT /admin/pricing/sealed/items/:itemId/mapping` (`super_admin`, auditado):
// asigna, actualiza o quita el mapeo de UN item. `tcgplayerProductId: null` DESMAPEA (limpia también
// `tcgplayerGroupId`); con valor, `tcgplayerGroupId` es OBLIGATORIO (el fetch de precios es por grupo) y
// ambos enteros positivos. `applyToSiblings` (default false) copia el mapeo a los demás items `sealed`
// SIN mapeo con el mismo `(cardId, sealedSubtype)`; nunca pisa mapeos existentes. Err: 404 NOT_FOUND
// (item), 422 VALIDATION_ERROR (no es sealed / groupId ausente con productId / no enteros positivos).
// Es «Ligar a su presentación» de §M2-SK: la cura de raíz del sellado sin mapear.
export interface SealedItemMappingRequest {
  tcgplayerProductId: number | null;
  tcgplayerGroupId?: number;
  applyToSiblings?: boolean;
}

export interface SealedItemMappingResponse {
  inventoryItemId: string;
  tcgplayerProductId: number | null;
  tcgplayerGroupId: number | null;
  siblingsUpdated: number;
}

/**
 * `GET /api/v1/admin/locations` → `200 { data: VaultLocationDTO[] }` (§M4-VAULT.4 v1.79.5, errata de
 * ruta). Orden `label asc` del motor; sin paginar; TODAS las zonas, también las inactivas.
 */
export interface VaultLocationDTO {
  id: string;
  zone: VaultZone;
  box: string;
  row: string;
  slot: string;
  // ⚠️ `${box}-${row}-${slot}`: se REPITE entre zonas (§M4-VAULT.1) ⇒ nunca identifica solo.
  label: string;
  // v1.79.5 (§M4-VAULT.4): declarado. Hoy siempre `true` (no hay escritor de `false`); la lista del
  // cliente nuevo lo filtra igual. La guarda real es el `422 inactive` del `confirm`.
  isActive: boolean;
  createdAt: string;
}

// Motivo del movimiento de bóveda (enum MovementReason del backend; ARCHITECTURE/prisma).
// v1.20: `adjustment` = ajuste por levantamiento físico desde el binder M1 (M-24).
export type MovementReason =
  | 'alta'
  | 'move'
  | 'sale'
  | 'settle'
  | 'chargeback_return'
  | 'withdrawal'
  | 'lost'
  | 'damaged'
  | 'buylist_convert'
  | 'adjustment'
  // v1.80.1 (M-61, §M4-SHIP.15.2): traspaso de una reposición.
  | 'replacement'
  // v1.80.4 (M-61, §M4-SHIP.18.4): la carta vuelve a la plataforma por reembolso total.
  | 'refund_return'
  // 💰 v1.80.8.6 (M-62, §M4-SHIP.18.12 (3)): `reserved → listed` porque la orden NUNCA liquidada se reembolsó.
  | 'refund_release';
/** Lista exacta de `MovementReason` (paridad con `schema.prisma` y §Enums; la usa el candado SR-UI-10). */
export const MOVEMENT_REASONS: readonly MovementReason[] = [
  'alta',
  'move',
  'sale',
  'settle',
  'chargeback_return',
  'withdrawal',
  'lost',
  'damaged',
  'buylist_convert',
  'adjustment',
  'replacement',
  'refund_return',
  'refund_release',
];

// Historial de movimientos de un item (contrato §M1 · GET /admin/inventory/items/:id:
// "detalle + historial de movimientos"). El backend devuelve los InventoryMovement
// ordenados por createdAt desc.
export interface InventoryMovementDTO {
  id: string;
  fromLocationId?: string | null;
  toLocationId?: string | null;
  fromStatus?: InventoryStatus | null;
  toStatus?: InventoryStatus | null;
  reason: MovementReason;
  actorUserId?: string | null;
  note?: string | null;
  createdAt: string;
}

export interface ItemAuditEventDTO {
  id: string;
  action: string;
  createdAt: string;
  before?: { finish?: string } | null;
  after?: { finish?: string; trigger?: string } | null;
}

// Detalle por pieza del back-office (GET /admin/inventory/items/:id): el item + movimientos.
export interface AdminInventoryItemDetailDTO extends InventoryItemDTO {
  movements: InventoryMovementDTO[];
  /**
   * §ACABADO-CORRIGE.6 — eventos de auditoría de la pieza (ADITIVO, OPCIONAL: NO está en `API_CONTRACT.md` aún;
   * el front tolera su ausencia). Hoy solo se pinta `inventory.finish_corrected` (`after.finish`).
   */
  auditEvents?: ItemAuditEventDTO[];
  /**
   * §M11-SP.13.6 (A-5) — en el DETALLE viaja en toda fila (raw/graded `null`). `ItemDetailModal` decide por
   * `productType` primero: sellado + `string` ⇒ ligado («Lo fija el producto»), sellado + `null` ⇒ sin producto.
   * El detalle ⛔ no trae `sealedPriceOrigin` ni `resolvedDisplayPriceCents`.
   */
  sealedProductId: string | null;
}

// ===== v1.16-master-set: Master Set + inventario a escala (§M1) =====
// Índice de sets (GET /admin/inventory/master-sets). Agregación SOLO de inventario de PLATAFORMA.
// `catalogCardCount` = nº de Card del catálogo con ese setId (puede EXCEDER printedTotal por
// secret/hyper rares). `distinctCardsOwned` = cartas DISTINTAS del set con ≥1 pieza on-hand.
// `completionPct` = distinctCardsOwned / catalogCardCount × 100 (null si catalogCardCount=0).
// `totalPieces` = conteo de InventoryItem on-hand del set (on-hand = platform AND status NOT IN
// (withdrawn, shipped, delivered, lost, damaged)).
export interface MasterSetSummaryDTO {
  setId: string;
  name: string;
  series?: string;
  releaseDate?: string;
  year?: number;
  printedTotal?: number;
  catalogCardCount: number;
  distinctCardsOwned: number;
  completionPct: number | null;
  totalPieces: number;
  // ===== v1.20-master-set-everywhere (aditivo): completitud por VARIANTE (carta+acabado) =====
  // catalogVariantCount = Σ |availableFinishes| de las cartas del set (universo de variantes).
  // distinctVariantsOwned = variantes del universo con ≥1 pieza en el scope.
  // variantCompletionPct = distinctVariantsOwned / catalogVariantCount × 100 (null si universo=0).
  // Los contadores de UI «X/Y» usan ESTOS campos (variantes), no los de carta (compat v1.16).
  catalogVariantCount: number;
  distinctVariantsOwned: number;
  variantCompletionPct: number | null;
  // v1.33-master-set-multipart (P-27, §4.31c, aditivo/opcional): en el índice los subset de un grupo
  // se PLIEGAN en la fila del principal (no aparecen como filas propias) y TODOS los agregados
  // (catalogCardCount, catalogVariantCount, distinctCardsOwned, distinctVariantsOwned, totalPieces) se
  // SUMAN sobre las partes; completionPct/variantCompletionPct se recomputan sobre esos totales (→ 50).
  // `partSetIds` = los set-ids REALES plegados (principal + subsets); presente SOLO en masters
  // combinados. Un set normal lo omite. Sirve para que el front marque "combinado" / filtre por partes.
  partSetIds?: string[];
  // ===== v1.52 (M-47, ARCHITECTURE §4.41, aditivo): logo de la expansión =====
  // `string | null` REQUERIDO (no `logoUrl?`): la clave va SIEMPRE presente y la ausencia se
  // expresa con `null` (clase (P) presentación, §5.2.9). `null` es NORMAL y PERMANENTE — hay sets
  // que el proveedor no ilustra (promos, colecciones, sets viejos) y también lo rinde un set aún
  // no re-sincronizado; el contrato NO distingue ambos orígenes y el cliente NO debe intentarlo.
  // No es error: no se reintenta, no se registra incidente. Ser REQUERIDO es deliberado — obliga
  // al compilador a que quien componga este DTO client-side (el modo `quoter`, que lo mapea desde
  // `GET /buylist/sets`) decida el valor en vez de olvidarlo en silencio, que es como la teja del
  // cotizador se quedaría sin logo. Lo pinta `MasterSetIndex` (DESIGN_SYSTEM §24: placa de tinta
  // + monograma cuando es `null`). ⛔ PROHIBIDO construir la URL por plantilla desde el `setId`.
  logoUrl: string | null;
  // v1.80 (P-71): código corto del set para la teja del índice (fila plegada = el del PRINCIPAL).
  // Requerido por la misma razón que `logoUrl`: el modo `quoter` lo compone desde `BuylistSetDTO`.
  ptcgoCode: string | null;
}

// Ordenamiento del índice (contrato §M1). `release_desc` es el default.
export type MasterSetSort = 'release_desc' | 'completion_asc' | 'pieces_desc';

// v1.20: alcance de la vista master set — inventario de PLATAFORMA (M1) vs bóveda de UN usuario.
export type MasterSetScope = 'platform' | 'user_vault';

// v1.20: dueño de la bóveda (solo scope user_vault). `email` SOLO en la vista admin (ii);
// en la vista (iii) del propio cliente se omite.
export interface VaultOwnerRefDTO {
  userId: string;
  // v1.79.3 (H-1): en la vista ADMIN (ii) `null` ⇔ nombre fabricado del correo o en blanco. La vista
  // (iii) del propio cliente sigue emitiendo `User.name`.
  name: string | null;
  email?: string;
  /** §BOVEDA-WA-ACC 1.3: solo en las vistas de staff; ausente/null ⇒ sin botón de WhatsApp. */
  phone?: string | null;
}

// v1.20: variante = (carta, acabado) con finish ∈ Card.availableFinishes (universo esperado).
// `covered` = ≥1 pieza en el scope para ese (cardId, finish). `buyable` SOLO scope cliente (iii)
// y SOLO cuando covered=false: la pieza `listed` de plataforma MÁS BARATA de ese (cardId, finish),
// o null si no hay inventario publicado. En scopes admin el campo se OMITE.
/**
 * §MS (`API_CONTRACT_MOTOR_PRECIO.md`): costo y margen de UN SKU (idioma/liga) de una variante del master set. Solo
 * `platform` + `super_admin`; en cualquier otro caso la clave `costView` NO existe. Dinero en centavos tal cual del
 * servidor (⛔ el front no calcula margen ni neto); `null` ⇒ «—», nunca 0.
 */
export interface SkuCostDTO {
  skuKey: string;
  language?: CardLanguage | null;
  ligaLabel?: string | null;
  piecesCount: number;
  zeroCostPieces: number;
  avgCostNetCents: number | null;
  minCostCents: number | null;
  maxCostCents: number | null;
  /** Precio final de tienda (`salesFor`, IVA incluido); `null` si todas las piezas están frenadas/pendientes. */
  displayPriceCents: number | null;
  saleBasis?: PriceBasis;
  /** Precio con que se calcula el margen: el de venta o, si el SKU está `blocked`, el de mercado. */
  refPriceCents: number | null;
  netSaleCents: number | null;
  marginCents: number | null;
  marginBps: number | null;
  ownPricedPieces: number;
  costFloor: { status: 'blocked' | 'released'; minPriceCents?: number | null; heldPieces: number; mode: 'shadow' | 'on' } | null;
  suspect: boolean;
}

export interface VariantCostViewDTO {
  skus: SkuCostDTO[];
  /** Mínimo de `skus[].marginBps` no nulos; es lo que pinta la celda. */
  worstMarginBps: number | null;
}

export interface MasterSetVariantDTO {
  finish: Finish;
  count: number;
  covered: boolean;
  /** §MS: solo `platform` + `super_admin`. Ausente en cualquier otro scope/rol. */
  costView?: VariantCostViewDTO;
  /**
   * §PISO-COSTO F0 (`API_CONTRACT_MOTOR_PRECIO.md`): `salePriceCents` es el **precio final de tienda** (IVA y comisión
   * incluidos), el mismo de catálogo y carrito (puerta `salesFor`). Sin campo nuevo. `null` (pending / sin mercado) ⇒
   * la pantalla pinta «—», nunca 0. ⛔ El front no suma IVA ni comisión. Candado: `test/frontend-never-multiplies.test.ts`.
   */
  buyable?: { inventoryItemId: string; salePriceCents: number | null } | null;
  // SOLO mode="quoter" (frontend, WS-cotizador): NO viaja del backend en ningún endpoint del
  // contrato — el cotizador compone este campo 100% client-side a partir de POST
  // /buylist/quote/batch (mismo shape que BuylistQuoteResponse) para reusar el binder de
  // Master Set como grid de cotización. `covered` en este modo significa "cotización resuelta"
  // (no "en inventario"); null = la combinación (carta, acabado) no cotizó (NOT_FOUND/
  // FINISH_NOT_AVAILABLE — no debería ocurrir si `finish` viene de availableFinishes).
  quote?: {
    status: 'cotizada' | 'precio_pendiente';
    quotedPriceCents: number | null;
    rarity: string | null;
    priceBasis: PriceBasis;
    referencePrice: { status: 'priced' | 'pending'; priceMxnCents?: number };
    // §BUYLIST-ES (ADITIVOS, solo con el dial encendido): pasan tal cual del batch para que el carrito ofrezca el segmento.
    offers?: BuylistLanguageOffersDTO;
    spanishEligible?: boolean;
    // §BUYLIST-ES-VISIBLE (hallazgo d): ligas y versiones de la carta; pasan tal cual del batch para que el carrito ofrezca «De liga».
    stampOptions?: BuylistStampDTO[];
    /** §BALL: versiones con patrón de la carta, cada una con su `productId` (= `cardProductId` del producto) y su oferta en `versions[]`. */
    patternOptions?: BuylistPatternDTO[];
    versions?: BuylistVersionDTO[];
    /** §CREDITO-TIENDA: pasa tal cual del batch (del idioma cotizado, inglés). */
    creditPriceCents?: number | null;
  } | null;
  // v1.22-2-finish-display (N-16): espejo de conveniencia = (finish ∈ displayFinishes de la celda).
  // Es la variante que el render PLANO pinta (una tarjeta por variante `displayed===true`). Opcional
  // por resiliencia: si el backend aún no lo emite, el front deriva `finish ∈ displayFinishesOf(cell)`
  // (helper `isVariantDisplayed` en @/lib/finish). Las variantes con `displayed===false` NO se pintan
  // pero SÍ cuentan en los contadores de completitud (expected/coveredVariantCount, sobre availableFinishes).
  displayed?: boolean;
  // v1.27 (P-15, ADITIVO): precio de MERCADO PROPIO de la variante — PriceReference vigente de
  // (cardId, 'raw', 'raw:NM', ESTE finish), FX-recomputada a MXN cents server-side. NO es el
  // precio de venta derivado (ese vive en `buyable.salePriceCents`, solo vista (iii) cliente).
  // `null` = referencia pending/ausente (NUNCA un 0 inventado; el front pinta "—").
  // `undefined` = backend rezagado que aún no emite el campo → fallback TEMPORAL al campo de
  // celda deprecado (retrocompatibilidad durante el deploy; se retira con el campo de celda).
  marketReferenceMxnCents?: number | null;
  // v1.27 (P-15): fecha de captura (ISO) de la PriceReference de ESTA variante — decoración de
  // frescura; presente solo cuando marketReferenceMxnCents != null. El front tolera su ausencia.
  capturedDate?: string | null;
  // v1.28 (P-18, ADITIVO): CONSOLA de precios de la variante (compra/venta: sugerido por regla,
  // override vigente, efectivo resuelto + fuente; bounty P-22). Presente SOLO en scope `platform`
  // (M1) — en `user_vault` y «Mi bóveda» se OMITE SIEMPRE (la estrategia de compra/bounty no se
  // filtra al cliente). `null` en cifras = no resoluble (money-safe, nunca 0 inventado).
  pricing?: VariantPricingDTO;
}

// ===== v1.28 Stream B (P-18/P-22): consola de tres precios por (carta, variante) =====
// `suggestedCents` = lo que da la CURVA hoy (v2.0: venta con piso+redondeo, compra con bin);
// `overrideCents` = override manual persistido (VariantPriceOverride, M-30); `effectiveCents` =
// precio RESUELTO con la precedencia normativa (ARCHITECTURE §4.26b/§4.36.6).
// ⚠️ v2.0 (P-48, BREAKING ACOTADO admin-only): `source` pasa de `"rule" | "fallback"` a `PriceBasis`
// (`market | floor` sustituyen a ambos) y cada cara gana `premiumAtFloor`.
export interface VariantPriceFaceDTO {
  suggestedCents: number | null;
  overrideCents: number | null;
  effectiveCents: number | null;
  /** buy ∈ {bounty,override,market,floor,pending} · sell ∈ {override,market,floor,pending}. */
  source: PriceBasis;
  /** Guardarraíl §4.36.5: rareza premium que aterrizó en el piso/bin ⇒ NO se publica / NO se cotiza. */
  premiumAtFloor: boolean;
  /** §CONSOLAS-ANCLA (solo la cara de COMPRA, solo en `on`): sin precio comprobado hoy. */
  noVerifiedPrice?: true;
}

// Estado del bounty (P-22) para la edición en consola. Viene solo si existe fila M-30.
// v2.0 (P-48, §N.6): `effective=false` ⇔ el bounty quedó por debajo (o IGUAL) de la tarifa vigente
// ⇒ NO aplica al cotizar, NO se publica en la vitrina y `buy.source` NO será "bounty".
// `curveQuoteCents` = la tarifa de curva que lo rebasó (null ⇒ la curva no resuelve y el bounty
// explícito SIGUE siendo efectivo: en ese caso NO hay aviso, §21.9c).
export interface VariantBountyDTO {
  enabled: boolean;
  /** Lo CONFIGURADO por el admin. ⚠️ v1.80: lo que se paga es `payoutCents`. */
  priceCents: number | null;
  targetQty: number | null;
  acquiredQty: number;
  completedAt: string | null;
  effective: boolean;
  curveQuoteCents: number | null;
  // ⭐ v1.80 (§M2-B.11, ADITIVOS, INFORMATIVOS — no cambian `state` ni alerta):
  //   `payoutCents` = lo que se paga HOY = bountyPayoutCents(priceCents, mercado) si `effective`;
  //   `null` si no (un bounty no efectivo no paga nada). Se conserva: `buy.source === 'bounty'` ⇒
  //   `payoutCents === buy.effectiveCents`.
  //   `cappedByMarket` = `effective ∧ payoutCents < priceCents`.
  // ⭐⭐ v1.80.2 (§M2-B.11 punto 8): bounty efectivo RETENIDO por el guardarraíl (topado + curva en el
  //   bin + premium) ⇒ `buy.source='pending'`, `buy.effectiveCents=null`, `buy.premiumAtFloor=true`,
  //   `payoutCents=null`, `cappedByMarket=false`; `state` sigue `activa`.
  payoutCents: number | null;
  cappedByMarket: boolean;
  /** §CONSOLAS-ANCLA: encendido y con precio, pero sin precio comprobado ⇒ no paga (`payoutCents: null`). */
  paused?: true;
  /** §CONSOLAS-ANCLA: el pago va topado y el precio comprobado está por debajo del mercado. */
  cappedByAnchor?: true;
}

export interface VariantPricingDTO {
  buy: VariantPriceFaceDTO;
  sell: VariantPriceFaceDTO;
  bounty?: VariantBountyDTO | null;
}

// PUT /admin/pricing/variant-controls/:cardId/:finish (super_admin, auditado). Campos omitidos NO
// se tocan; `null` explícito LIMPIA (quitar un override regresa la cara a su regla; `bounty:null`
// o `enabled:false` apaga el bounty sin borrar el contador). Errores propios: 422
// BOUNTY_PRICE_REQUIRED (enabled sin priceCents>0), 422 BOUNTY_BELOW_RULE (priceCents < sugerido
// de compra cuando este resuelve), 422 FINISH_NOT_AVAILABLE, 422 VALIDATION_ERROR (sealed /
// bounty en graded / centavos <= 0).
export interface VariantControlsRequest {
  productType?: 'raw' | 'graded';
  gradeKey?: string;
  sellOverrideCents?: number | null;
  buyOverrideCents?: number | null;
  bounty?: { enabled: boolean; priceCents?: number; targetQty?: number | null } | null;
}

export interface VariantControlsResponse {
  cardId: string;
  productType: 'raw' | 'graded';
  gradeKey: string;
  finish: Finish;
  // Estado RESUELTO tras el write — mismo DTO que lee el binder.
  pricing: VariantPricingDTO;
}

export interface MasterSetIndexResponse {
  data: MasterSetSummaryDTO[];
  page: number;
  pageSize: number;
  total: number;
  // v1.20 (aditivo): scope de la agregación + dueño (solo user_vault).
  scope: MasterSetScope;
  owner?: VaultOwnerRefDTO;
}

// Celda del binder (GET /admin/inventory/master-sets/:setId). Una por Card del catálogo del set.
// `number` = Card.number crudo (String, p. ej. "4", "SV107", "TG12"). `numberSort` = CLAVE NUMÉRICA
// derivada SERVER-SIDE para el orden natural estable — el front NO re-ordena por número, confía en el
// orden natural del backend (numéricos por valor entero primero; promos/subsets con prefijo alfabético
// al final).
// v1.22-variantes-orden: `numberSort`/`numberPrefix` son COLUMNAS de `Card` (M-26) y el servidor ya
// ordena por ellas. El front las usa SOLO para re-ordenar localmente tras filtrar, con el comparador
// (numberPrefix asc, numberSort asc, number asc) — ver `@/lib/cardOrder`. `numberSort` solo NO basta
// (`TG12` y `GG12` colisionan en el sentinela), por eso la celda gana `numberPrefix`.
// `countsByFinish` = piezas on-hand por acabado (solo acabados con ≥1 pieza); `totalCount` =
// suma. `totalCount=0` = HUECO de inventario. `isSecretRare` = heurística SOLO de display (número
// puramente numérico cuyo entero > printedTotal); los promos/subsets con prefijo NO son secret rare.
export interface MasterSetCellCountDTO {
  finish: Finish;
  count: number;
}

// ===== v1.29 (ARCHITECTURE §4.27) — «1 carta ↔ N productos» =====
// Un CardProductDTO = UN producto TCGplayer (== un productId) bajo esta carta. Los productos de
// set (kind="set_base") ya alimentan `availableFinishes`/`variants` de la celda; los productos
// kind ∈ {deck_exclusive, promo} se exponen APARTE (`separateProducts`) como productos
// vendibles/cotizables PROPIOS con su PROPIO precio por acabado. `marketReferenceMxnCents` = null
// cuando no hay precio en ninguna fuente ("—", NUNCA 0 inventado — money-safe, P-1).
export type CardProductKind = 'set_base' | 'deck_exclusive' | 'promo' | 'other';
export interface CardProductPriceDTO {
  finish: Finish;
  marketReferenceMxnCents: number | null;
  capturedDate?: string | null;
}
export interface CardProductDTO {
  productId: number;
  kind: CardProductKind;
  name: string;
  finishes: Finish[];
  prices: CardProductPriceDTO[];
}

export interface MasterSetCardCellDTO {
  cardId: string;
  number: string;
  // Opcionales en el TIPO por la misma razón que en CardDTO (ver arriba): `@/lib/cardOrder` deriva
  // la clave equivalente en cliente si el backend todavía no las manda.
  numberSort?: number;
  /** v1.22 (aditivo): "" = número puramente numérico; "TG"/"SV"/"GG"… = promo/subset (va al final). */
  numberPrefix?: string;
  name: string;
  rarity?: string;
  imageSmallUrl?: string;
  /** §BOVEDA-DETALLE (aditivo): foto grande de la celda; ausente ⇒ la chica. */
  imageLargeUrl?: string;
  availableFinishes: Finish[];
  /**
   * §BALL-ASC (solo scope `platform`): la carta tiene versiones con patrón y NO tiene reverse normal ⇒ M1 pinta la casilla
   * «Reverse · patrón». No cambia `availableFinishes`, `variants[]` ni el conteo del set.
   */
  patternReverseOnly?: true;
  // v1.22-2-finish-display (N-15/N-16): acabados a PINTAR de esta celda (⊆ availableFinishes, orden
  // FINISH_ORDER, nunca vacío). El render PLANO expande la celda en UNA tarjeta por cada displayFinish
  // (equiv. `variants[].displayed===true`). Opcional por resiliencia: fallback a `availableFinishes`.
  displayFinishes?: Finish[];
  countsByFinish: MasterSetCellCountDTO[];
  /**
   * §BURBUJAS (aditivo, HECHOS:591; docs/API_CONTRACT_BINDER_BURBUJAS.md): por acabado con OTRA versión en
   * mano, total de piezas y desglose (`countsByFinish[f].count` + league + pattern + Σ byLanguage = total).
   * Ausente ⇒ solo hay versión por defecto (inglés sin liga). Nunca trae ceros ni `{}`.
   */
  versionsByFinish?: Partial<
    Record<Finish, { total: number; league: number; pattern: number; byLanguage: Partial<Record<CardLanguage, number>> }>
  >;
  totalCount: number;
  isSecretRare: boolean;
  // ===== v1.20 (aditivo): casillas POR ACABADO =====
  // `variants` trae EXACTAMENTE una entrada por acabado de availableFinishes (orden del enum
  // Finish). NOTA compat: countsByFinish (v1.16) se CONSERVA y puede traer acabados FUERA del
  // universo (drift de catálogo); esas piezas se ven pero NO cuentan en expected/covered.
  expectedVariantCount: number;
  coveredVariantCount: number;
  variants: MasterSetVariantDTO[];
  /**
   * §PROMOS-MASTERSET §4 (ID): SOLO en celdas de SELLO de `collectionPromos`. Identidad de la celda =
   * `cardProductId` (producto con sello), NO `cardId` (es el de la carta lisa y Prerelease/Staff chocan).
   * Ausente en celdas normales y Black Star (identidad `cardId`).
   */
  cardProductId?: number;
  stampType?: StampType;
  stampLabel?: string | null;
  // v1.26 (P-2, §M1): precio de MERCADO de la carta (PriceReference CRUDA del acabado base, ya
  // FX-recomputada a MXN cents server-side). NO es el precio de venta (referencia × markup); es el
  // input de mercado que alimenta las reglas. `null`/ausente = referencia pending o inexistente:
  // el front pinta un affordance "precio pendiente" (un "—" discreto), NUNCA $0 (money-safe, P-1).
  // ⚠️ DEPRECATED v1.27 (P-15): el precio de mercado se movió al nivel VARIANTE
  // (`variants[].marketReferenceMxnCents`). El backend lo conserva UNA versión como espejo de la
  // variante del acabado base (= variants[0].marketReferenceMxnCents) para lectores rezagados;
  // el front NO debe leerlo más salvo como fallback temporal cuando la variante no trae el campo.
  // Se retira en la siguiente rev de contrato.
  marketReferenceMxnCents?: number | null;
  // v1.29 (§4.27): productos vendibles SEPARADOS de esta carta — SOLO los kind ∈
  // {deck_exclusive, promo} (los set_base ya están en `variants`). Ausente/[] cuando la carta no
  // tiene productos separados (el caso común). Cada uno se pinta como SU PROPIO producto con su
  // propio precio por acabado; NO se fusionan en la carta base.
  separateProducts?: CardProductDTO[];
  // ===== v1.33-master-set-multipart (P-27, §4.31, aditivo/opcional) =====
  // A qué parte REAL pertenece esta carta (su `CardSet` local: `cel25` o `cel25c`) y la etiqueta del
  // bloque ("Classic Collection"). Presentes SOLO en un master COMBINADO (cuando el binder trae `parts`);
  // el front agrupa las celdas por `partSetId` y pinta el separador con `partLabel`. En un set normal se
  // OMITEN (la celda es del único set). NO cambian la identidad: `cardId` sigue llaveado a su set real
  // (money-safe). Ver ARCHITECTURE §4.31b.
  partSetId?: string;
  partLabel?: string;
}

// v1.33-master-set-multipart (P-27, §4.31): una PARTE de un master combinado (principal o subset).
// El binder trae una entrada por parte importada, en orden de bloque (principal `isPrimary=true`,
// `order=0`; subsets por su `order`). `label` = etiqueta del separador ("Classic Collection"); en el
// principal `label` = su propio `name`. `catalogCardCount` = nº de Card de ESE set-id (desglose por
// bloque). Presente SOLO en masters combinados (≥2 partes).
export interface SetPartDTO {
  setId: string;
  name: string;
  label?: string;
  isPrimary: boolean;
  order: number;
  catalogCardCount: number;
  /** v1.80 (P-71): el código de ESTA parte, no el del principal. */
  ptcgoCode: string | null;
  /** §BOVEDA-DETALLE (opcional; servidor anterior ⇒ ausente): total impreso de ESTA parte, nunca el sumado del master. */
  printedTotal?: number | null;
}

/**
 * v1.80 (P-71): cabecera del BINDER = `SetRefDTO` + el código corto del set (en un combinado, el del
 * PRINCIPAL). ⛔ `SetRefDTO` no cambia: lo emiten superficies que no pintan cartas con número.
 */
export type MasterSetRefDTO = SetRefDTO & { ptcgoCode: string | null };

export interface MasterSetBinderResponse {
  set: MasterSetRefDTO;
  printedTotal: number | null;
  catalogCardCount: number;
  cells: MasterSetCardCellDTO[];
  // v1.20 (aditivo): scope de la agregación + dueño (solo user_vault).
  scope: MasterSetScope;
  owner?: VaultOwnerRefDTO;
  // ===== v1.33-master-set-multipart (P-27, §4.31, aditivo/opcional) =====
  // `parts` presente SOLO cuando el set es un master COMBINADO (≥2 partes): una entrada por parte,
  // en orden de bloque. `set` = SetRefDTO del PRINCIPAL (nombre del master = "Celebrations"), y
  // `catalogCardCount`/`printedTotal` = Σ de TODAS las partes (Celebrations = 50). Las celdas llegan
  // con `partSetId`/`partLabel` y en orden de bloque (principal primero, luego cada subset; orden
  // natural DENTRO del bloque). `canonicalSetId` presente SOLO cuando el `:setId` pedido era un SUBSET
  // y se normalizó a su principal (el front actualiza la URL/navegación; evita el binder roto de 25).
  // Un set normal omite ambos. Ver ARCHITECTURE §4.31b.
  parts?: SetPartDTO[];
  canonicalSetId?: string;
  /**
   * §AUTO/PROMOS-MASTERSET (contrato §5, aditivo): apartado «Promos de la colección», solo promos de
   * confianza `high`. `owned/total` son su avance PROPIO («x de y»); NUNCA se suman a
   * `completedCount/totalCount/%/valor` del Master Set. Sin sesión (tienda) llega solo `total`.
   * Ausente o vacío ⇒ no hay apartado.
   */
  collectionPromos?: MasterSetCollectionPromosDTO;
}

export interface MasterSetCollectionPromosDTO {
  items: MasterSetCardCellDTO[];
  owned?: number;
  total?: number;
}

// ===== v1.28 Stream B (P-19): POST /admin/inventory/publish-all =====
// Publica TODO lo `in_stock` de plataforma (± setId/productType) con selección server-side (sin
// cap) y pipeline por-pieza IDÉNTICO a bulk-publish (precio server-side SEC-A1, precedencia
// listPrice > sellOverride > regla; sellado por H-1). Una pieza sin precio resoluble ESCALA a la
// cola (context='inventory') y NO se publica; `listed` = no-op idempotente. Tolerante por-ítem.
export interface PublishAllRequest {
  batchKey?: string;
  setId?: string;
  productType?: ProductType;
}

export interface PublishAllFailureDTO {
  inventoryItemId: string;
  folio: string;
  error: { code: string; message: string };
  // Deep-link a la cola M2 cuando la línea escaló a pendiente de precio (opcional).
  pendingPriceEntryId?: string;
}

export interface PublishAllResponse {
  batchKey?: string;
  idempotentReplay: boolean;
  summary: {
    selected: number;
    published: number;
    alreadyListed: number;
    pendingPrice: number;
    failed: number;
  };
  // CAPADO a 200 líneas — el remanente se opera por GET /admin/pricing/pending?context=inventory.
  failures: PublishAllFailureDTO[];
}

// ===== v1.28 Stream B (P-25): pestaña «Sellado» POR SET =====
// GET /admin/inventory/sealed-sets — índice: sets con ≥1 pieza sellada de plataforma.
// `marketValueMxnCents` = Σ sealedMarketRef de piezas mapeadas (null si ninguna valuable — nunca
// 0 inventado); las sin mercado cuentan en `unmappedCount`. `unmappedTotal` = global (badge cola).
export interface SealedSetSummaryDTO {
  set: SetRefDTO;
  pieceCount: number;
  listedCount: number;
  unmappedCount: number;
  marketValueMxnCents: number | null;
}

export interface SealedSetsResponse {
  data: SealedSetSummaryDTO[];
  page: number;
  pageSize: number;
  total: number;
  unmappedTotal: number;
}

// GET /admin/inventory/sealed-sets/:setId — grupos del set (identidad §4.23:
// cardId ancla + sealedSubtype + tcgplayerProductId + sealedCondition).
export interface SealedInventoryGroupDTO {
  cardId: string;
  /** Card.name del ancla (nombre del producto). */
  productName: string;
  sealedSubtype: SealedSubtype | null;
  sealedCondition: SealedCondition;
  tcgplayerProductId: number | null;
  mapped: boolean;
  counts: { inStock: number; listed: number; other: number };
  sealedMarketRef?: PriceInfo;
  /** Costo agregado (solo lo pinta el front para super_admin). */
  totalCostCents: number | null;
}

export interface SealedSetDetailResponse {
  set: SetRefDTO;
  groups: SealedInventoryGroupDTO[];
}

// ===== v1.36 (P-35): alta dedicada de sellado — catálogo de PRODUCTOS sellados de un set =====
// GET /admin/inventory/sealed-catalog?setId=&groupId?=&q= (vault_operator+). Un producto SELLADO del
// catálogo TCGCSV de un set (ETB / booster box / bundle / tin / blister), NO un single. `tcgplayerProductId`
// = clave de emparejamiento TCGplayer (== la que el alta reenvía al batch). `sealedSubtype` = INFERIDO por
// heurística de nombre (null si no se pudo inferir → el operador lo elige en el alta). `imageUrl` = imagen del
// producto DESDE LA API (TCGCSV); null si no trae. `marketRef` = valor de mercado INFORMATIVO; MONEY-SAFE:
// sin precio en la fuente ⇒ marketRef=null (pendiente / «—»), NUNCA 0. NO fija venta ni costo.
export interface SealedCatalogProductDTO {
  tcgplayerProductId: number;
  name: string;
  cleanName?: string;
  sealedSubtype: SealedSubtype | null;
  imageUrl: string | null;
  marketRef: PriceInfo | null;
}

// Respuesta de GET /admin/inventory/sealed-catalog. `set` = el set consultado; `tcgcsvGroupId` = grupo
// resuelto (null si no se pudo); `groupResolved=false` ⇒ data:[] y el front ofrece el camino de respaldo.
// `anchorCardId` = Card REPRESENTATIVA del set que el alta reenvía como `cardId` (el operador NUNCA elige
// un single como ancla del sellado).
export interface SealedCatalogResponse {
  set: SetRefDTO;
  tcgcsvGroupId: number | null;
  groupResolved: boolean;
  anchorCardId: string;
  data: SealedCatalogProductDTO[];
}

// ===== v1.39 (P-38): módulo de PRODUCTO SELLADO robusto — entidad `SealedProduct` persistida =====
// Tipo de grupo TCGCSV asociado a un set: `set_main` (grupo principal — booster box/ETB/bundle/UPC…) |
// `promo_collection` (grupo APARTE de promo/colección — blísters/tins/colecciones promo, incl. Mega
// Evolution). Un set tiene 1 set_main + N promo_collection (§4.34b).
export type SealedGroupKind = 'set_main' | 'promo_collection';

// Presentación sellada REAL de un set, con IDENTIDAD PROPIA (NO anclada a un single). `tcgplayerProductId`
// = clave de identidad (== productId TCGplayer). `subtype` incl. `upc`; `subtypeInferred` = true si se
// infirió por nombre (false si un humano lo curó). `isPrincipal` = presentación «cabecera» (§4.34c).
// `origin` = de qué tipo de grupo provino. `marketRef` = valor de mercado INFORMATIVO (live TCGCSV → caché
// → null); MONEY-SAFE: sin precio ⇒ null (pendiente/«—»), NUNCA 0. `imageUrl` = imagen de la API (null si
// no trae). El alta reenvía `id` como `sealedProductId` (el backend deriva identidad y congela snapshot).
export interface SealedProductDTO {
  id: string;
  setId: string;
  tcgplayerProductId: number;
  tcgplayerGroupId: number;
  name: string;
  cleanName?: string;
  subtype: SealedSubtype;
  subtypeInferred: boolean;
  isPrincipal: boolean;
  origin: SealedGroupKind;
  imageUrl: string | null;
  // v1.41 (IMP-1): `marketRef` = referencia INFORMATIVA (live TCGCSV → caché → null); NO gateada por el
  // dial `sealedPriceSource`. Es solo sugerencia; NUNCA decide la UI del alta ni la valuación.
  marketRef: PriceInfo | null;
  // v1.41 (IMP-1): mercado AUTORITATIVO del sellado YA gateado por `sealedPriceSource` (resolver H-1
  // §4.23), MXN centavos. `null` ⟺ el alta acepta precio manual (dial off/seed o sin mercado); `!= null`
  // ⟺ el alta se registra a valor de mercado ($X). El front keyea la visibilidad del campo manual EN
  // ESTE campo, jamás en `marketRef`/caché. Money-safe: sin precio ⇒ null («pendiente»/«—»), NUNCA 0.
  effectiveMarketCents: number | null;
}

// Enlace set → grupo TCGCSV (1 set → N grupos). `label` = nombre del grupo en TCGCSV (curación/observabilidad).
export interface SealedSetGroupDTO {
  id: string;
  setId: string;
  tcgplayerGroupId: number;
  kind: SealedGroupKind;
  label?: string;
}

// Respuesta de GET /admin/inventory/sealed-products. `data` ordenado (principales primero: isPrincipal
// desc, sortOrder asc, name asc; §4.34c). `groups` = grupos TCGCSV conocidos del set. `needsSync=true` ⇒
// catálogo vacío (el front ofrece «Sincronizar»). Los productos son los PERSISTIDOS (active=true).
export interface SealedProductListResponse {
  set: SetRefDTO;
  needsSync: boolean;
  groups: SealedSetGroupDTO[];
  // v1.41 (IMP-1): estado del dial (§M10) que gatea `effectiveMarketCents` de cada producto. El front
  // lo usa para el copy del alta (con `off` todos los `effectiveMarketCents` son null, fail-closed).
  sealedPriceSource: SealedPriceSource;
  data: SealedProductDTO[];
}

// Grupo TCGCSV candidato por name-match (GET .../sync/candidates). `alreadyLinked` = ya está en
// SealedSetGroup del set. `matchScore` = confianza de la coincidencia nombre+año (0..1, orientativo).
export interface TcgcsvGroupCandidateDTO {
  tcgplayerGroupId: number;
  name: string;
  publishedOn?: string;
  alreadyLinked: boolean;
  matchScore: number;
}

export interface SealedSyncCandidatesResponse {
  set: SetRefDTO;
  candidates: TcgcsvGroupCandidateDTO[];
}

// Req de POST /admin/inventory/sealed-products/sync. Uno de: `setId` (un set) | `all:true` (todos).
// `groupIds?` = grupos extra a enlazar+sincronizar (promo/colección) además de los ya conocidos del set.
export interface SealedSyncRequest {
  setId?: string;
  groupIds?: number[];
  all?: boolean;
}

// Resultado del sync (money-safe: nunca fabrica precio, nunca toca inventario). `pricedCount` = productos
// con precio no-null; `pendingPriceCount` = sin precio en la fuente (null, honesto). `groupsPopulated` =
// groupIds nuevos escritos.
export interface SealedSyncResultDTO {
  setsSynced: number;
  groupsPopulated: number;
  productsUpserted: number;
  productsDeactivated: number;
  pricedCount: number;
  pendingPriceCount: number;
}

// Req de POST /admin/inventory/sealed-sets/:setId/groups — enlaza un grupo extra (promo/colección) al set.
export interface SealedSetGroupLinkRequest {
  tcgplayerGroupId: number;
  kind: SealedGroupKind;
}

// ===== M11 (§diseño §§9-11): traer precios de sellado, estado por set y mapeo manual =====

/**
 * §9 — Respuesta de `POST /admin/jobs/sealed-price-ingest` (`super_admin`, `202`). El job es AWAITED:
 * cuando la promesa resuelve, la corrida ya terminó. La respuesta NO trae conteos (`priced`/
 * `unmatched`); ésos se leen refrescando `GET /admin/inventory/sealed-price-status` (§10).
 *  - `enqueued:true` ⇒ la corrida se ejecutó.
 *  - `enqueued:false, reason:'SEALED_PRICE_SOURCE_OFF'` ⇒ el dial maestro está apagado (fail-closed,
 *    I-2); NO es error, es la puerta money-safe: no se escribió ni una `PriceReference`.
 *  - `enqueued:false` SIN `reason` ⇒ ya hay una ingesta en curso (single-flight).
 */
export interface SealedPriceIngestResponse {
  job: string;
  enqueued: boolean;
  jobId?: string;
  reason?: 'SEALED_PRICE_SOURCE_OFF';
  scope?: string;
  groupId?: number;
}

/** §10 — Estado ROLLUP del precio/mapeo de un set de sellado. */
export type SealedPriceState = 'priced' | 'mapped_unpriced' | 'unmapped';

/**
 * §10 — Por qué un set NO trae precio (para el humano, sin abrir logs):
 *  - `no_group` ⇒ el set no tiene grupo TCGCSV resuelto (arréglalo con el mapeo manual §11).
 *  - `dial_off` ⇒ está mapeado pero el dial maestro `sealed_price_source` está apagado (I-2).
 *  - `no_source_price` ⇒ mapeado y dial `on`, pero la fuente no trajo precio (dispara §9 o revisa).
 */
export type SealedPriceStatusReason = 'no_group' | 'dial_off' | 'no_source_price';

/**
 * §10 — Estado de precio/mapeo del sellado POR SET, desde estado PERSISTIDO (sin TCGCSV, O-17 safe).
 * `priced`/`mappedUnpriced`/`unmapped` son el desglose a nivel de producto sellado del set; `state`
 * es el rollup (el peor no-vacío). Reusa el mismo gate (`gateSealedMarketCents`) que el alta: la
 * vista REFLEJA la verdad del motor, no la inventa (I-2/I-6).
 */
export interface SealedPriceStatusRowDTO {
  set: SetRefDTO;
  setMainGroupId: number | null;
  linkedGroupIds: number[];
  productCount: number;
  priced: number;
  mappedUnpriced: number;
  unmapped: number;
  state: SealedPriceState;
  reason?: SealedPriceStatusReason;
}

export interface SealedPriceStatusResponse {
  /** El dial maestro (para el copy: con `off`, lo mapeado cuenta como `mapped_unpriced` por gate). */
  sealedPriceSource: SealedPriceSource;
  data: SealedPriceStatusRowDTO[];
  page: number;
  pageSize: number;
  total: number;
}

// ===== §M11-SP (v1.83 + v1.83.1 §M11-SP.12 + v1.83.2 §M11-SP.13): el precio del sellado es del PRODUCTO =====
/**
 * De QUÉ peldaño salió el precio de venta de un sellado (§M11-SP.1): `product` = precio del dueño del producto;
 * `piece` = `listPriceCents` por pieza (legado, o el de un sellado SIN producto); `automatic` = mercado × margen;
 * `pending` = sin precio.
 */
export type SealedPriceOrigin = 'product' | 'piece' | 'automatic' | 'pending';

/**
 * Fila de la hoja «Precios del sellado» (`GET /admin/inventory/sealed-price-sheet`, §M11-SP.5 con los campos de
 * precio de §M11-SP.12.4). Vocabulario (`DESIGN_SYSTEM §70.0-bis`): `P` = con IVA (lo que paga el cliente), `N` = sin
 * IVA (`netPriceCents`), `L` = antes de IVA (`automaticListPriceCents`; la hoja NO lo pinta).
 * ⛔ Retirados (no construidos): `ownerPriceCents`, `automaticPriceCents`, `effectivePriceCents`.
 */
export interface SealedPriceSheetRowDTO {
  sealedProductId: string;
  name: string;
  subtype: SealedSubtype;
  imageUrl: string | null;
  active: boolean;
  set: SetRefDTO;
  /** Piezas de plataforma ligadas a ESTE producto. */
  pieces: { inStock: number; listed: number; reserved: number };
  /** Sobre las piezas de `pieces`; `0` es un costo válido. Con `scope=all` y sin piezas: todo `null`, `withoutCost 0`. */
  cost: { avgCents: number | null; minCents: number | null; maxCents: number | null; withoutCost: number };
  /** `P` del dueño (peldaño 1), lo tecleado; `null` = no hay. */
  ownerDisplayPriceCents: number | null;
  /** `L` automático (peldaño 3), siempre calculado. ⛔ La hoja no lo pinta. */
  automaticListPriceCents: number | null;
  /** Su `P`. */
  automaticDisplayPriceCents: number | null;
  /** `null` ⇔ `automaticListPriceCents` null. */
  automaticSource: 'subtype_spread' | 'global_spread' | null;
  /** Puntos de markup sobre el mercado, aplicados a `L` (§M11-SP.12.8). `null` ⇔ `automaticSource` null. */
  appliedSpreadPct: number | null;
  effectiveOrigin: 'product' | 'automatic' | 'pending';
  /** LO QUE PAGA EL CLIENTE por una pieza sin precio propio: owner ?? automaticDisplay. */
  displayPriceCents: number | null;
  /** `N` = sin IVA, por pieza, informativo (calculado por el servidor). */
  netPriceCents: number | null;
  /** Referencia de mercado (MXN, `capturedDate`): `null` o `status: 'priced'`, ⛔ nunca `pending` (§M11-SP.13.7). */
  market: PriceInfo | null;
  /** `P` de las piezas con `listPriceCents > 0` (peldaño 2); `shadowed` ⇔ hay precio del dueño. */
  legacyPiecePrices: { count: number; minDisplayCents: number | null; maxDisplayCents: number | null; shadowed: boolean };
  /** Informativo: `netPriceCents − cost.avgCents`; `bps = round(cents·10000/N)`. */
  margin: { cents: number; bps: number } | null;
}

export type SealedPriceSheetScope = 'on_hand' | 'all';

/** `GET /admin/inventory/sealed-price-sheet` (`vault_operator+`, §M11-SP.5 + 12.4 + 13.7). */
export interface SealedPriceSheetResponse {
  data: SealedPriceSheetRowDTO[];
  page: number;
  pageSize: number;
  total: number;
  /** Piezas selladas de plataforma en existencia SIN `sealedProductId` (cuenta global). */
  unlinkedCount: number;
  /** El servidor dice si quien pide puede fijar precio (§M11-SP.3). */
  canEdit: boolean;
  /** Diales de IVA de la petición: `ratePct` = tasa `r` (margen en vivo), `transferPct` = fracción `t`. */
  iva: { ratePct: number; transferPct: number };
}

/** Cuentas del intento de auto-publicación tras el `PUT` (§M11-SP.12.6). Cuentas a cero ≠ `null` (13.2). */
export interface SealedAutoPublishDTO {
  published: number;
  missingLocation: number;
  notPublished: number;
}

/** Req de `PUT /admin/inventory/sealed-products/:id/sale-price` (§M11-SP.12.4): los DOS campos obligatorios. */
export interface SetSealedSalePriceRequest {
  /** `P`, entero `1…100_000_000`: lo tecleado, exacto. */
  displayPriceCents: number;
  /** El `ownerDisplayPriceCents` que la pantalla mostró; `null` = «no tenía». */
  expectedDisplayPriceCents: number | null;
}

/** Res `200` del `PUT`. `autoPublish: null` ⇔ el intento de publicar lanzó (el precio SÍ se guardó). */
export interface SetSealedSalePriceResponse {
  data: SealedPriceSheetRowDTO;
  autoPublish: SealedAutoPublishDTO | null;
}

/** Conteo del producto en las filas S-2 del listado y en las `sealed` de la cola (§M11-SP.12.7). */
export interface SealedProductPiecesDTO {
  inStock: number;
  listed: number;
  reserved: number;
}

/**
 * §11 — Req de `PUT /admin/inventory/sealed-sets/:setId/set-main-group` (`super_admin`). Fija/
 * REEMPLAZA el grupo `set_main` del set aunque ya haya uno (a diferencia de `linkGroup`, que solo
 * escribe si `CardSet.tcgcsvGroupId` es null). Auditado con `before/after`.
 */
export interface SetMainGroupRequest {
  tcgplayerGroupId: number;
  reason?: string;
}

// ===== v1.28 Stream B (P-20): pestaña «Gradeadas» =====
// GET /admin/inventory/graded — agregado por (cardId, gradingCompany, gradeValue).
// `marketReferenceMxnCents` = PriceReference de (cardId,'graded','graded:<company>:<grade>',
// 'normal'), típicamente MANUAL (override de mercado M2); `null` honesto si no hay.
export interface GradedInventoryGroupDTO {
  cardId: string;
  card: { name: string; number: string; setName: string; imageSmallUrl?: string };
  gradingCompany: GradingCompany;
  gradeValue: string;
  count: number;
  marketReferenceMxnCents: number | null;
  capturedDate?: string | null;
  totalCostCents: number | null;
}

export interface GradedInventoryResponse {
  data: GradedInventoryGroupDTO[];
  page: number;
  pageSize: number;
  total: number;
}

// ===== v1.28 Stream B (P-22): GET /buylist/bounties (público, read-only) =====
// Bounties ACTIVOS orden bountyPriceCents desc, cap 50 (vitrina, sin paginación).
// `remainingQty` = targetQty − acquiredQty (piso 0; null sin objetivo) — dato motivacional, no
// compromiso contractual de compra (el flujo de venta sigue siendo el normal).
export interface PublicBountyDTO {
  /** §CREDITO-TIENDA: el bounty pagado en crédito. */
  creditPriceCents?: number | null;
  cardId: string;
  name: string;
  number: string;
  setName: string;
  /** v1.80 (P-71): código corto del set de la carta; mismas reglas que `CardDTO.setPtcgoCode`. */
  setPtcgoCode: string | null;
  imageSmallUrl?: string;
  rarity?: string;
  finish: Finish;
  bountyPriceCents: number;
  targetQty: number | null;
  remainingQty: number | null;
}

export interface PublicBountiesResponse {
  data: PublicBountyDTO[];
}

// ===== v1.62/v1.62.1 · CONSOLA DE BOUNTIES (GET /admin/pricing/bounties, `super_admin`) =====
// Contrato §M2-B.0/.1 · diseño §28 · alcance PROJECT criterio 184 (D52).
//
// ⛔ `state` LO DERIVA EL SERVIDOR y la UI lo OBEDECE: no se recalcula cruzando
// `enabled`/`effective`/`completedAt` ni comparando importes en pantalla (§M2-B.1, §28.0 regla
// «el estado lo dice el servidor»). Son SEIS valores del enum del contrato —en español, no
// `outbid`/`active`/`off`—; traducirlos a rótulos es trabajo de i18n, jamás un enum paralelo.
//
// ⭐ v2.2 (Q2, §M2-B.0/.9): el sexto, `despublicada`, es el bounty que se ELIMINÓ teniendo historia
// (`DELETE …/bounty` rama B). Se conserva el registro pero sale de la vitrina pública Y del tablero
// admin por defecto (§M2-B.1: `data` lo excluye salvo con `?state=despublicada`; `counts` lo trae
// SIEMPRE como selector). Va AL FINAL del enum, en el mismo orden en que lo escribe el `AdminBountyRowDTO`.
export type BountyState = 'activa' | 'rebasada' | 'invalida' | 'en_pausa' | 'completada' | 'apagada' | 'despublicada';

/** `sort` del endpoint. `attention_first` es el DEFAULT (decisión de producto de §M2-B.1). */
export type AdminBountySort = 'attention_first' | 'price_desc' | 'updated_desc';

/** El cupo del bounty (§M2-B.1). ⚠️ `acquiredQty` NO es la posición de inventario. */
export interface AdminBountyProgressDTO {
  targetQty: number | null;
  acquiredQty: number;
  remainingQty: number | null;
}

/**
 * `AdminBountyCountsDTO` — el conteo por estado SOBRE EL CONJUNTO CLASIFICADO, jamás sobre la
 * página. **Seis claves, las mismas del enum** (⭐ v2.2: `despublicada` entró como sexta): `invalida`
 * tiene la suya y no se funde en `activa`. Ignora el filtro `state` y respeta los de identidad
 * (`setId`, `finish`, `q`).
 *
 * ⚠️ **`counts` reporta SIEMPRE las seis cubetas, `despublicada` incluida** (§M2-B.1): es el
 * **selector** con el que el dueño VE cuántas hay archivadas aunque el tablero por defecto no las
 * liste, y puede pedirlas. Es **`data`** quien excluye `despublicada` por defecto, **no** `counts`.
 */
/** §CONSOLAS-ANCLA: `en_pausa` solo llega si es mayor que 0. */
export type AdminBountyCountsDTO = Record<Exclude<BountyState, 'en_pausa'>, number> & { en_pausa?: number };

export interface AdminBountyRowDTO {
  cardId: string;
  setId: string;
  setName: string;
  name: string;
  number: string;
  imageSmallUrl?: string;
  rarity?: string;
  productType: 'raw';
  gradeKey: 'raw:NM';
  finish: Finish;
  state: BountyState;
  progress: AdminBountyProgressDTO;
  updatedAt: string;
  updatedBy?: string;
  /** El `VariantPricingDTO` COMPLETO y sin recortar: mismo objeto que compone el binder. */
  pricing: VariantPricingDTO;
}

/**
 * `truncated: true` ⇒ el conjunto superó el techo de servidor y **gobierna `data`, `total` y
 * `counts` a la vez**: los conteos son mínimos, no totales, y el frontend **no puede enunciar el
 * cero tranquilizador** sobre ellos (§M2-B.1 regla 4, §28.5). *Un cero de una lista cortada no es
 * un cero.*
 */
export interface AdminBountyListResponse {
  data: AdminBountyRowDTO[];
  page: number;
  pageSize: number;
  total: number;
  counts: AdminBountyCountsDTO;
  truncated: boolean;
}

// ===== v1.20: lista de clientes con bóveda (GET /admin/vaults, `vault_operator+`) =====
// totalValueMxnCents usa la MISMA base de valuación del portafolio (§3): referencia vigente del
// ACABADO de cada pieza; piezas sin precio se EXCLUYEN del total y se cuentan en pendingPriceCount.
export interface AdminVaultSummaryDTO {
  userId: string;
  // §M4-VAULT.3 v1.79.3 (H-1): `null` ⇔ nombre en blanco o fabricado del correo (nameSource
  // 'derived'). ⛔ Nunca se reconstruye desde `email` en el cliente.
  name: string | null;
  email: string;
  pieceCount: number;
  totalValueMxnCents: number;
  pendingPriceCount: number;
  /** §BOVEDA-WA-ACC 1.3 / 2.5: teléfono (solo staff) y unidades de accesorio en custodia (no entran a valor ni a piezas). */
  phone?: string | null;
  accessoryUnits?: number;
  /** §BOVEDA-COBRADA-SIN-PIEZAS (por confirmar): pedidos pagados con piezas sin asignar. Se lee por `vaultMissingPieces`. */
  unassignedPaidOrders?: { orderId: string; orderNumber?: string | null; missingCount: number }[];
}

export type AdminVaultSort = 'value_desc' | 'pieces_desc' | 'name_asc';

export interface AdminVaultListResponse {
  data: AdminVaultSummaryDTO[];
  page: number;
  pageSize: number;
  total: number;
}

// ===== v1.20: ajuste de inventario por levantamiento físico (POST /admin/inventory/adjustments) =====
// Motivo OBLIGATORIO. Modelo POR-PIEZA (sin delta numérico): `encontrada` CREA pieza(s) nuevas
// (reusa BatchInventoryItemInput; acquisitionType default `aportacion_en_especie`; qty default 1,
// graded fuerza 1); los otros tres motivos operan UNA pieza existente y `note` es OBLIGATORIA.
// Estado resultante: encontrada → in_stock · perdida → lost · danada → damaged ·
// error_captura → withdrawn (NUNCA existió físicamente; NO cuenta como pérdida/reposición).
// Solo piezas ownerType=platform con status ∈ {in_stock, listed} son ajustables
// (422 ITEM_NOT_ADJUSTABLE en el resto). NO hay venta directa manual desde el binder.
export type AdjustmentReason = 'encontrada' | 'perdida' | 'danada' | 'error_captura';

// v1.20.1 — `batchKey?` SOLO en la rama `encontrada`: MISMA idempotencia que el alta por lote
// (mismo batchKey → no re-crea piezas ni filas de ajuste; el replay devuelve la respuesta original
// guardada con idempotentReplay:true y 200). El front DEBE enviarlo desde el drawer de ajuste
// (anti doble-submit). Los otros motivos NO lo aceptan (400 VALIDATION_ERROR si viaja): operan una
// pieza existente por id y su replay cae en 422 ITEM_NOT_ADJUSTABLE (idempotencia natural).
export type InventoryAdjustmentRequest =
  | { reason: 'perdida' | 'danada' | 'error_captura'; inventoryItemId: string; note: string }
  | { reason: 'encontrada'; item: BatchInventoryItemInput; note?: string; batchKey?: string };

// v1.20.1 — `adjustmentIds` SUSTITUYE al singular `adjustmentId` (eliminado sin deprecated).
// Con `encontrada` y qty>1 hay N filas InventoryAdjustment (una por pieza): se devuelven TODAS,
// alineadas 1:1 con inventoryItemIds/folios. Con los otros motivos, arrays de longitud 1.
// `idempotentReplay`: true SOLO cuando un batchKey ya procesado repite la respuesta guardada;
// false en todo procesamiento nuevo (y siempre false sin batchKey / en motivos ≠ encontrada).
export interface InventoryAdjustmentResponse {
  adjustmentIds: string[];
  reason: AdjustmentReason;
  inventoryItemIds: string[];
  folios: string[];
  fromStatus: InventoryStatus | null;
  toStatus: InventoryStatus;
  idempotentReplay: boolean;
}

// ===== P-29 «baja rápida» — POST /admin/inventory/items/bulk-remove (backend implementado) =====
// Da de baja N piezas de UNA misma variante (carta + acabado, o carta + sellado) de un golpe, como
// atajo SIMÉTRICO al alta rápida por lote (POST .../items/batch). La operación es ATÓMICA: o baja
// las `quantity` completas o no baja ninguna (422 INSUFFICIENT_STOCK con `{ available, requested }`).
// `reason` es OBLIGATORIO (encontrada NO aplica a una baja). `note` es OBLIGATORIO y no-vacío
// (motivo/nota de texto libre de la baja; sin él ⇒ 400 VALIDATION_ERROR). `batchKey?` (v1.35) da
// idempotencia: mismo batchKey tras un reintento → NO re-baja; el replay devuelve la respuesta
// original guardada con `idempotentReplay:true` (mismo 200). Sin batchKey → idempotentReplay:false.
export type RemoveReason = 'perdida' | 'danada' | 'error_captura';

export interface BulkRemoveInventoryRequest {
  cardId: string;
  finish: Finish;
  quantity: number;
  reason: RemoveReason;
  note: string;
  batchKey?: string;
  productType?: 'raw' | 'sealed';
  rawCondition?: RawCondition;
  sealedCondition?: SealedCondition;
  /** §BALL-ASC: `InventoryItemDTO.version.key` de la versión a bajar (≤ 60). No va con `productType='sealed'`. */
  versionKey?: string;
}

/** §BALL-ASC · 422 `VERSION_CHOICE_REQUIRED` → `details.versions`: varias versiones en existencia y no se mandó `versionKey`. */
export interface VersionChoiceRequiredDetails {
  versions: { version: VersionDTO; available: number }[];
}

export interface BulkRemoveInventoryResponse {
  batchKey?: string;
  idempotentReplay: boolean;
  removed: number;
  requested: number;
  reason: RemoveReason;
  toStatus: InventoryStatus;
  inventoryItemIds: string[];
  folios: string[];
  adjustmentIds: string[];
}

// ----- Alta por LOTE (POST /admin/inventory/items/batch) -----
// Una línea = una intención de alta; `qty` (default 1) es un ATAJO que el backend expande a N
// InventoryItem (N piezas físicas, N folios) para bulk raw/sellado. graded → qty forzado a 1.
// Los demás campos = MISMOS que POST /admin/inventory/items.
export interface BatchInventoryItemInput {
  // v1.39 (P-38): OPCIONAL — requerido para raw/graded y para sealed SIN `sealedProductId`; con
  // `sealedProductId` el backend DERIVA la Card ancla y el cliente puede omitirlo.
  cardId?: string;
  productType: ProductType;
  rawCondition?: RawCondition;
  finish?: Finish;
  sealedSubtype?: SealedSubtype;
  // v1.23-sealed-sales: condición del sellado (default `mint`; solo productType='sealed').
  sealedCondition?: SealedCondition;
  gradingCompany?: GradingCompany;
  gradeValue?: string;
  certNumber?: string;
  // v1.28 (P-19): `locationId` es OPCIONAL en el contrato (una pieza puede nacer sin ubicación).
  locationId?: string;
  acquisitionType: AcquisitionType;
  acquisitionPct?: number;
  // v1.28 (P-19): costo capturado para acquisitionType="compra" — el campo del camino «Comprar»
  // del alta rápida (prellenado con pricing.buy.effectiveCents, editable).
  acquisitionCostCents?: number;
  listPriceCents?: number;
  qty?: number;
  // §IDS.4 (v1.116.3⟨ids⟩, contrato «POST /admin/inventory/items e items/batch += language? y cardProductId?»): solo
  // raw. `language` default `en` (se omite en inglés); `cardProductId` SOLO un `CardProduct` `stamped` de la carta
  // (versión de liga) — otro kind ⇒ 422 VALIDATION_ERROR {field:'cardProductId'}; `finish ∉ CardProduct.finishes` ⇒
  // 422 FINISH_NOT_AVAILABLE; versión no default con `listPriceCents` ⇒ 422 (I-4). Mismos campos que `items` (IDS-F11).
  language?: CardLanguage;
  cardProductId?: number;
  // §BALL-8: `pattern` solo con `finish='reverse_holo'` (si no, 422 PATTERN_FINISH_MISMATCH). Carta con patrones + reverse +
  // campo AUSENTE ⇒ 422 PATTERN_CHOICE_REQUIRED: `null` explícito = «Reverse normal»; un código = ese patrón.
  pattern?: string | null;
  // v1.36 (P-35): 4 campos ADITIVOS solo para productType='sealed' (ignorados en raw/graded).
  // `tcgplayerProductId` + `tcgplayerGroupId` se fijan JUNTOS (uno sin el otro → 422): la pieza
  // NACE MAPEADA (pobla InventoryItem.tcgplayerProductId/GroupId, columnas M-23) ⇒ sealedMarketRef
  // y valuación de aportación resuelven sin curación M2. Vienen del SealedCatalogProductDTO elegido.
  tcgplayerProductId?: number;
  tcgplayerGroupId?: number;
  // Imagen/nombre del producto sellado desde la API TCGCSV. El backend los VALIDA contra el host
  // allowlist antes de persistir (anti stored-XSS); inválidos/omitidos ⇒ null (fallback a la Card
  // ancla). Display-only, money-safe (jamás fijan precio). DEPRECADO si hay `sealedProductId`.
  sealedImageUrl?: string;
  sealedProductName?: string;
  // v1.39 (P-38): IDENTIDAD del sellado (FK → SealedProduct). RECOMENDADO — sustituye a los 4 campos
  // M-37 sueltos (que quedan DEPRECADOS). Presente ⇒ el backend DERIVA cardId ancla + tcgplayerProductId/
  // GroupId + imagen/nombre/subtipo DESDE el SealedProduct y congela el snapshot (la pieza nace «ETB …»,
  // no la Tropius). Inexistente/inactivo → 422 SEALED_PRODUCT_NOT_FOUND.
  sealedProductId?: string;
  // v1.39 (P-38) + v1.39.1: FALLBACK MANUAL money-safe (solo sealed). Mercado en MXN centavos aceptado
  // SOLO cuando el precio en vivo/caché es null; `> 0` (≤0 → 422 VALIDATION_ERROR); AUDITADO. Permiso
  // `vault_operator+`. Con mercado YA resuelto → 422 MANUAL_MARKET_NOT_ALLOWED (el override solo llena el
  // hueco null, JAMÁS pisa un mercado vivo). Sin override y sin mercado ⇒ 422 PRICE_PENDING (nunca 0).
  manualMarketMxnCents?: number;
}

// cap items = 200. También acepta header `Idempotency-Key` (equivalente a `batchKey`).
export interface BatchCreateInventoryRequest {
  batchKey: string;
  items: BatchInventoryItemInput[];
}

// Resultado por línea: ok:true crea qty piezas (devuelve sus folios); ok:false trae el error de ESA
// línea (NO tumba las demás → HTTP 200). `index` = posición 0-based en items[].
export type BatchInventoryLineResult =
  | {
      index: number;
      ok: true;
      folios: string[];
      inventoryItemIds: string[];
      acquisitionCostCents?: number;
      /** §FOTO: la línea quedó publicada (solo si el servidor lo informa) */
      published?: boolean;
    }
  | { index: number; ok: false; error: { code: string; message: string } };

// `idempotentReplay` = true si el batchKey ya se había procesado (se REPITE el resultado guardado).
export interface BatchCreateInventoryResponse {
  batchKey: string;
  idempotentReplay: boolean;
  summary: { requested: number; createdItems: number; failedLines: number };
  results: BatchInventoryLineResult[];
}

// ----- Publicar por LOTE (POST /admin/inventory/items/bulk-publish) -----
// `listPriceCents` omitido → precio DERIVADO server-side de las reglas de venta por rareza+acabado
// (§4.14, SEC-A1); presente → override manual. Status de origen publicable = { in_stock, listed }:
// in_stock → publica; listed → no-op idempotente; cualquier otro → 422 ITEM_NOT_PUBLISHABLE por-línea.
// Una pieza cuyo precio no se resuelve (pct sin market) → PRICE_PENDING por-línea (no se publica).
export interface BulkPublishLineInput {
  inventoryItemId: string;
  listPriceCents?: number;
}

// cap items = 200.
export interface BulkPublishRequest {
  batchKey?: string;
  items: BulkPublishLineInput[];
  // v1.26 (P-7, §M1): si `true`, ANTES de resolver el precio el backend refresca la PriceReference
  // con un fetch on-demand por carta (sobre inventario UNPUBLISHED `in_stock`) y luego publica.
  // Hereda el gate ④: una variante aún sin precio tras el refresh NO se publica — ESCALA a la cola
  // de precios pendientes (línea `ok:false` code=`PRICE_PENDING`, con `pendingPriceEntryId?`).
  // Opcional; omitirlo (o `false`) = publicación normal, sin refresco (compat: no afecta llamadas previas).
  repriceFresh?: boolean;
}

export type BulkPublishLineResult =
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
      // v1.26 (④, §M1): id de la PendingPriceEntry escalada cuando la línea falla `PRICE_PENDING`
      // (variante sin precio resoluble tras el reprice). ADITIVO/opcional — deep-link de UI a M2.
      pendingPriceEntryId?: string;
    };

export interface BulkPublishResponse {
  summary: { requested: number; published: number; failedLines: number };
  results: BulkPublishLineResult[];
}

// v1.18-buylist-rejects (contrato §11): identidad del vendedor en M5. El correo es dato
// de contacto operativo de back-office (roles vault_operator/super_admin) — NO es la
// CLABE: sin enmascarado ni reveal auditado. seller.id === SellRequest.userId (compat).
export interface AdminSellerRef {
  id: string;
  name: string;
  email: string;
  /** BL-15 (D12): contacto de back-office tras el guard de rol; `null` en cuentas de Google/viejas. Nunca público. */
  phone?: string | null;
}

/**
 * **UNA FILA DE LA MESA DE DECISIÓN** (contrato §M5 · `GET /admin/buylist/:id/decision-table`).
 * **ADMIN-ONLY, íntegro** — nada de esto viaja jamás al vendedor.
 *
 * Es la pantalla que pidió el humano: *«el admin no debería decidir una compra sin saber cuánto de
 * eso ya tiene. Ocho copias en la caja y tres más en camino es una razón perfectamente buena para no
 * comprar la novena — y hoy esa información no está en la pantalla donde se decide.»*
 */
export interface BuylistDecisionLineDTO {
  itemId: string;
  /** §BUYLIST-FLUJO F1c: bloque congelado al ofertar; `null` = `skip`/pre-oferta. */
  offered?: {
    priceCents: number;
    derivedAtOfferCents: number | null;
    marketAtOfferCents: number | null;
    overrideReason: string | null;
  } | null;
  card: CardDTO;
  productType: ProductType;
  finish: Finish;
  /** D7: la identidad REAL de la pieza; entra en la llave del conteo. */
  cardProductId: number | null;
  /** (a) lo que se le cotizó al vendedor. */
  quotedPriceCents: number | null;
  /** Lo que produce la CURVA VIGENTE AHORA — **no** se hereda de la cotización. */
  derivedPriceCents: number | null;
  priceBasis: PriceBasis;
  /**
   * ⚠️ **El par `(derivedPriceCents, pendingReason)` tiene TRES combinaciones legales**, y la
   * lectura ingenua «sin precio ⇒ hay motivo» es **falsa**:
   * - `(número, null)` ⇒ precio derivado normalmente.
   * - `(null, no_market | premium_at_floor)` ⇒ **el mercado se consultó** y no dio precio.
   * - `(null, null)` ⇒ **DERIVA DE IDENTIDAD**: el `finish` snapshoteado ya no está en
   *   `availableFinishes`, o el `cardProductId` no resuelve. **El mercado ni se consultó.**
   *
   * El discriminador **es el par**; no hay campo nuevo y no se añade `identity_drift` al enum.
   */
  pendingReason: PendingPriceReason | null;
  /**
   * **LOS CUATRO SUMANDOS.** `position` = *«lo que YA tengo o YA debo, SIN CONTAR esta
   * solicitud»*: los tres de **promesa** (`verifying`/`inTransit`/`committed`) excluyen la
   * solicitud en pantalla; `stock` **no** se excluye —una pieza en bóveda es un **hecho**, no una
   * promesa—. Sin esa exclusión, la mesa de una solicitud ya `ofertada` contaría sus propias
   * líneas y el operador decidiría contra una posición inflada por él mismo.
   *
   * ⚠️ **`null` NO significa cero**: significa que no se pudo contar (ver `positionUnavailable`).
   */
  position: {
    stock: number;
    verifying: number;
    inTransit: number;
    committed: number;
    total: number;
  } | null;
  /**
   * ⚠️ **`true` ⇒ NO se pinta `0`: se pinta «sin conteo».** Un cero que en realidad significa «no
   * pude contar» **se ve confiable** y empuja a comprar de más — y aquí el daño es capital mal
   * puesto. La tira entera desaparece y en su lugar va una frase (§23.7).
   */
  positionUnavailable?: boolean;
  /**
   * ⚠️ **LA SUGERENCIA NUNCA BLOQUEA** (D6): el servidor **no** valida la oferta contra ella, y la
   * UI tampoco. El admin compra una línea con `do_not_buy` y descarta una con `buy`, **sin
   * fricción, sin permiso extra y sin confirmación adicional**. Se escribe para que nadie lo
   * «endurezca» por parecer prudente: endurecerlo **contradice PROJECT.md**.
   *
   * `verdict: "none"` ⇒ **no se infiere veredicto** (pasa, entre otros, con el conteo caído).
   */
  suggestion: {
    verdict: 'buy' | 'do_not_buy' | 'none';
    rule: 'bounty_target' | 'variant_cap' | null;
    thresholdQty: number | null;
    bountyActive: boolean;
    /** §CONSOLAS-ANCLA: el bounty de esta carta está en pausa (sin precio comprobado). */
    bountyPaused?: boolean;
  } | null;
  /**
   * BUYLIST-MESA (docs/API_CONTRACT_BUYLIST_MESA.md) — campos ADITIVOS, todos calculados por el servidor en
   * centavos enteros. `undefined` = servidor anterior al anexo (la UI no pinta chip); `null` = sin dato (nunca 0).
   */
  /** §BUYLIST-ES (ADITIVOS): idioma declarado y desglose (mercado → −idioma → % curva → oferta). Ausente ⇒ sin chip. */
  language?: CardLanguage;
  breakdown?: BuylistBreakdownDTO | null;
  /** §BUYLIST-ES: % de castigo de idioma congelado (chip «−15 % idioma»); `null`/ausente en líneas EN. */
  languagePenaltyPct?: number | null;
  /** Mercado de HOY en MXN centavos. */
  marketMxnCents?: number | null;
  /** Curva pura sobre ese mercado (sin override, tope ni bounty). */
  standardOfferCents?: number | null;
  /** % efectivo en puntos base (`round(standard*10000/market)`). */
  standardPctBp?: number | null;
  /**
   * §BUYLIST-ES §3.3 (ADITIVOS, líneas ES): qué es el monto «Estándar» (`standardPctBp` solo viene con `curve`);
   * «Mercado hoy» vivo SIN castigo y su diferencia contra lo congelado (`null` si 0, override o pendiente).
   */
  standardKind?: 'curve' | 'cap_en_offer' | 'cap_floor' | 'override' | 'pending' | null;
  marketTodayCents?: number | null;
  marketDriftCents?: number | null;
  /** `null` ⇔ oferta == estándar. `deltaCents = derived - standard`. */
  adjustment?: {
    deltaCents: number;
    reasonCode: 'STOCK_CAP' | 'MANUAL_OVERRIDE' | 'BOUNTY' | 'FLOOR' | 'NO_MARKET' | 'MARKET_UP' | 'MARKET_DOWN' | 'CURVE_CHANGED';
    reasonText: string;
  } | null;
  /** Solo si cotizado y derivado existen y difieren. `deltaCents = derived - quoted`. */
  sinceQuote?: {
    quotedCents: number;
    deltaCents: number;
    reasonCode: 'BOUNTY' | 'MANUAL_OVERRIDE' | 'MARKET_UP' | 'MARKET_DOWN' | 'CURVE_CHANGED';
    reasonText: string;
  } | null;
}

/**
 * Totales de la mesa (contrato §M5). ⚠️ **Es una PREVISUALIZACIÓN, no un compromiso**: se calcula
 * con la curva y los diales **de este instante**. Lo vinculante se congela **al emitir**.
 *
 * ⚠️ **El front recalcula la SUMA al desmarcar; el UMBRAL y el VEREDICTO los manda el servidor.**
 * `minimumOfferNetCents` es un dial editable sin redeploy: una constante en el frontend quedaría
 * desincronizada **en silencio** la primera vez que alguien lo mueva — y en una pantalla de dinero
 * eso es un aviso que aparece cuando no toca, o que no aparece cuando sí.
 */
export interface BuylistDecisionTotalsDTO {
  /** Σ de las líneas marcadas `buy` en esta previsualización (= la selección POR DEFECTO). */
  buyableGrossCents: number;
  /** Tarifa VIGENTE (D31: siempre; se congela al EMITIR, no aquí). */
  shippingFeeCents: number;
  netCents: number;
  minimumOfferNetCents: number;
  /** DERIVADO por el servidor = `minimumOfferNetCents + shippingFeeCents`. */
  requiredGrossCents: number;
  /** DERIVADO por el servidor. **Aviso en la mesa**; quien bloquea es `POST …/offer`. */
  netBelowMinimum: boolean;
}

export interface BuylistDecisionTableDTO {
  sellRequestId: string;
  /** §BUYLIST-FLUJO F1c: `readonly` desde `ofertada` (el servidor omite acciones de emisión). Ausente ⇒ `edit`. */
  mode?: 'edit' | 'readonly';
  status: SellRequestStatus;
  seller?: AdminSellerRef;
  quotedTotalCents: number;
  lines: BuylistDecisionLineDTO[];
  totals: BuylistDecisionTotalsDTO;
  /** Tope del operador vigente. El front **no** lo compara: usa `requiresAuthorization`. */
  operatorCapCents: number;
  /**
   * `true` ⇒ la oferta **no saldrá sola**: queda esperando al súper-admin. **Aviso, no bloqueo**
   * (el operador SÍ puede prepararla). Cambia **el verbo del botón**, no su disponibilidad.
   */
  requiresAuthorization: boolean;
  /**
   * v1.51.3 (D36) — derivado server-side. **Aviso, no bloqueo** en la mesa; quien bloquea es
   * `POST …/offer` con `422 PICKUP_ADDRESS_MISSING`. Existe para que el operador lo vea **antes**
   * de armar el cherry-pick entero y llevarse el `422` al final por un motivo que no tiene nada
   * que ver con las líneas. **Es un booleano y no la dirección**: la mesa decide compras, no
   * muestra datos personales.
   */
  pickupAddressMissing: boolean;
}

/** Una línea del body de `POST /admin/buylist/:id/offer`. */
export interface BuylistOfferLineInput {
  itemId: string;
  decision: BuyDecision;
  overridePriceCents?: number;
  overrideReason?: string;
  /** MESA-1: `derivedPriceCents` que la mesa mostró; difiere ⇒ 409 `OFFER_PRICE_CHANGED` sin efectos. */
  expectedDerivedCents?: number;
}

/**
 * Respuesta de `POST /admin/buylist/:id/offer`.
 * ⚠️ **El CÓDIGO lo determina el RESULTADO**: `200` cuando la oferta **salió** y `202` cuando quedó
 * `pending_authorization`. Los dos son éxito con el **mismo shape**; lo que cambia es **si el
 * correo salió**. `offerState` lo dice sin ambigüedad, y es lo que la UI debe leer.
 */
export interface BuylistOfferResultDTO {
  sellRequestId: string;
  status: SellRequestStatus;
  offerState: 'pending_authorization' | 'sent' | 'cancelled' | null;
  offerSentAt: string | null;
  offerGrossCents: number;
  offerShippingFeeCents: number;
  offerNetCents: number;
  offerAcceptDeadlineAt: string | null;
  requiresAuthorization: boolean;
  items: SellItemDTO[];
}

// ---- v1.51 · las CUATRO COLAS del ciclo + la guía (contrato §M5). Todas ADMIN-ONLY ----

/** Respuesta de `POST /admin/buylist/:id/guide`. ⚠️ **NO mueve el estado**: solo congela el plazo. */
export interface BuylistGuideResultDTO {
  sellRequestId: string;
  status: SellRequestStatus;
  shipmentCarrier: string | null;
  shipmentTrackingNumber: string | null;
  guideSentAt: string | null;
  /**
   * ⚠️ **El reloj del vendedor arranca con la ENTREGA DE LA GUÍA, no con la aceptación.** Una guía
   * entregada dos días después de aceptar corre el vencimiento dos días: *sería injusto correrle
   * el reloj mientras espera una etiqueta que depende de NOSOTROS.* Y re-capturar para corregir un
   * typo **no re-congela** una fecha ya comunicada.
   */
  shipDeadlineAt: string | null;
}

/**
 * Respuesta de `POST /admin/buylist/:id/confirm-shipment` — **lo ÚNICO que mueve a `en_transito`**.
 *
 * ⚠️ **`guideActualCostCents` NO ENTRA JAMÁS en lo que se le deposita al vendedor.** Al vendedor se
 * le descuenta **la tarifa congelada que aceptó**, cueste lo que cueste la etiqueta real. Es insumo
 * **de reporte** (M7), no de pago.
 */
export interface BuylistShipmentConfirmResultDTO {
  sellRequestId: string;
  status: 'en_transito';
  shipmentConfirmedAt: string;
  shipmentConfirmedBy: string;
  guideActualCostCents: number | null;
}

/** Fila de «ofertas por autorizar». ⚠️ **Estas filas se mueren solas**: ver `caducityAt`. */
export interface PendingOfferAuthorizationRowDTO {
  sellRequestId: string;
  seller: AdminSellerRef;
  preparedBy: string;
  offerPreparedAt: string;
  offerGrossCents: number;
  operatorCapCents: number;
  excessCents: number;
  lineCount: number;
  buyLineCount: number;
  /**
   * Cuándo **caduca la solicitud** si nadie autoriza. Derivado server-side del ANCLA del ciclo, no
   * de `createdAt`. *Una cola cuyas filas se mueren sin avisar es una cola que se trabaja a ciegas.*
   */
  caducityAt: string;
  /** §BUYLIST-PERSONA (anexo §3: lo manda el servidor en las filas de las colas). */
  deliveryMode?: BuylistDeliveryMode;
}

/** Fila de «por confirmar envío» (el vendedor ya dijo «ya lo mandé»). */
export interface PendingShipmentConfirmationRowDTO {
  sellRequestId: string;
  seller: AdminSellerRef;
  sellerShippedDeclaredAt: string;
  shipDeadlineAt: string | null;
  carrier: string | null;
  trackingNumber: string | null;
  /**
   * ⚠️ **`null` NO es cero: es «no se pudo calcular»** (el cálculo de días hábiles **lanza** fuera
   * de la cobertura del calendario, por doctrina). La fila **se degrada y la cola se pinta** —
   * prohibido que una fila devuelva `500` en un listado.
   */
  businessDaysWaiting: number | null;
  businessDaysUnavailable?: true;
  /**
   * ⚠️ **Falla hacia `true`, y el front NO lo recalcula.** *«Llevo demasiado esperando»* y *«no sé
   * cuánto llevo»* piden **la misma acción humana**, y un `false` sacaría la fila del filtro de
   * alertas — **la más rara sería la más escondida**.
   *
   * ⚠️ **La alerta NO HACE NADA MÁS**: no expira, no cancela, no mueve el estado y no suma a «en
   * camino». *El vendedor ya cumplió; el pendiente es nuestro, así que el remedio es hacerlo
   * visible, no castigarlo.*
   */
  alert: boolean;
}

/**
 * Fila de «guías por cancelar» (D22). ⚠️ **NO desaparece sola**: sale de la cola **únicamente** por
 * `POST …/guide/cancellation-done`. *Una etiqueta comprada y olvidada es dinero tirado que nadie ve.*
 */
export interface PendingGuideCancellationRowDTO {
  sellRequestId: string;
  seller: AdminSellerRef;
  carrier: string;
  trackingNumber: string;
  guideSentAt: string;
  guideCancellationPendingAt: string;
  /** Por qué se abrió la tarea. Puede NO ser terminal: la corrección de dirección la abre en vivo. */
  closedStatus: SellRequestStatus;
  expiredReason: SellRequestExpiryReason | null;
  deliveryMode?: BuylistDeliveryMode;
}

/**
 * Fila de «vendedores con solicitudes vivas» (D12). Es *«la lista de gente a la que le debemos una
 * respuesta»*. ⚠️ **`phone` es dato de contacto operativo de back-office** —sin enmascarar, sin
 * reveal auditado— y **PROHIBIDO en toda superficie pública**. `null` en cuentas de Google/viejas.
 */
export interface LiveSellerRowDTO {
  seller: { id: string; name: string; email: string; phone: string | null };
  liveCount: number;
  oldestCreatedAt: string;
  latestStatus: SellRequestStatus;
}

/**
 * Fila de «listas para publicar» (fase 8, criterio 125). *Comprar bien y dejar la carta en una caja
 * sin precio es comprar mal.*
 *
 * ⚠️ **AUTO-PUBLICACIÓN, SIN BOTÓN:** la pieza **sale sola** de la cola en cuanto `missing` queda
 * vacío. Esta cola es **SOLO VISIBILIDAD**: no captura precios de venta, no los sugiere y no los
 * hereda del costo de compra.
 */
export interface PendingPublishRowDTO {
  inventoryItemId: string;
  folio: string;
  card: CardDTO;
  productType: ProductType;
  finish: Finish;
  cardProductId: number | null;
  // v1.69.1 (P-79c, contrato §M1) — NOMBRE del producto sellado, presente SOLO cuando
  // productType='sealed' (ausente en raw/graded). RESUELTO server-side: SealedProduct.name (vivo, vía
  // sealedProductId) → snapshot InventoryItem.sealedProductName (M-37). ⛔ En ESTA cola el último
  // escalón NO cae a Card.name (el nombre del ancla es justo el defecto reportado): sin nombre
  // resoluble el front pinta «sellado sin identificar», nunca `card.name`. El front pinta la CAJA
  // sellada, no el single ancla. Mismo estilo que HoldingDTO/BatchInventoryItemInput.
  sealedProductName?: string;
  /**
   * v1.xx (M11 · §diseño §2.C) — PRESENTACIÓN del sellado, presente SOLO cuando
   * `productType==='sealed'` (ausente en raw/graded). RESUELTA server-side desde
   * `InventoryItem.sealedSubtype`. Mismo patrón opcional que `sealedProductName`. La cola de M11
   * la pinta (Bundle/Booster Box/…); consumidores viejos la ignoran (aditivo, retrocompatible).
   */
  sealedSubtype?: SealedSubtype;
  locationId: string | null;
  listPriceCents: number | null;
  resolvedSalePriceCents: number | null;
  priceBasis: PriceBasis | null;
  /** Deep-link a la cola de precio pendiente de M2. */
  pendingPriceEntryId: string | null;
  /**
   * v1.80.8.7 (S-1, §M1 «v1.80.8.7» punto 2): POR QUÉ le falta el precio — veredicto de HOY de la derivación.
   * `null ∧ missing ∋ 'price'` ⇔ gradeada sin identidad de slab (regla del contrato). Opcional en el tipo solo
   * para tolerar un servidor anterior (clave ausente ⇒ la UI no inventa motivo).
   */
  pendingReason?: PendingPriceReason | null;
  /** QUÉ LE FALTA. Vacío ⇒ la pieza ya no debería estar aquí. */
  missing: ('location' | 'price')[];
  acquisitionType: AcquisitionType;
  sourceSellRequestItemId: string | null;
  createdAt: string;
  /** §M11-SP.12.7 / 13.5 — filas `sealed`: `string` = ligada, `null` = sin producto. Raw/graded: ausente, ⛔ no se lee. */
  sealedProductId?: string | null;
  /** §M11-SP.12.7 — filas `sealed` ligadas: conteo del producto. */
  sealedProductPieces?: SealedProductPiecesDTO;
  /** §M11-SP.1 — filas `sealed`. */
  sealedPriceOrigin?: SealedPriceOrigin;
  /** §M11-SP.12.4 — filas `sealed`: `P` del dueño del producto (el `expected` del editor). */
  sealedProductDisplayPriceCents?: number | null;
  /** §M11-SP.12.4 — filas `sealed`: el `P` de esta pieza. */
  resolvedDisplayPriceCents?: number | null;
}

/** v1.82 (§PNL.4) — `POST /admin/buylist/:id/reject-items`. `itemIds` 1–200 sin repetidos; `reason` 3–500 tras `trim()`. */
export interface RejectBuylistItemsRequest {
  itemIds: string[];
  /** Obligatorio (anexo §3.2): UNA causa por acto. `other` exige `reason` 3–500; con las demás `reason` es opcional. */
  reasonCode: BuylistRejectReasonCode;
  reason?: string;
}
/**
 * v1.82.1 (§PNL.10.1, E-1) — `200` de `reject-items`: una carta por id, EN SU ORDEN (la proyección de la decisión por
 * carta) y `requestClosed` ⇔ ESTA llamada cerró la solicitud. El total aprobado y el estado de la solicitud no viajan:
 * el front recarga el detalle.
 */
export interface RejectBuylistItemsResponse {
  items: SellItemDTO[];
  requestClosed: boolean;
}

/** §BUYLIST-FLUJO F1 (anexo §1): el neto que se deposita. El front lo MUESTRA y lo reenvía como `expectedNetCents`; nunca lo calcula. */
/** §BUYLIST-PERSONA: cómo llega la mercancía. */
export type BuylistDeliveryMode = 'ship' | 'in_person';
export interface BuylistPayoutDTO {
  grossCents: number;
  shippingFeeCents: number;
  netCents: number;
  /** `false` ⇒ hay líneas sin decidir o con baja pendiente: cifra provisional. */
  isFinal: boolean;
  clabeOnFile: boolean;
}
export interface BuylistOfferNetDTO {
  grossCents: number;
  shippingFeeCents: number;
  netCents: number;
  expiresAt: string | null;
}
export interface BuylistStatusClockDTO {
  since: string;
  waitingDays: number;
  dueAt: string | null;
  overdue: boolean;
}
export interface BuylistTrackingDTO {
  carrier: string | null;
  number: string | null;
  url: string | null;
  daysInTransit: number;
}
export type BuylistRejectionCode =
  | 'version_mismatch'
  | 'not_received'
  | 'condition_mismatch'
  | 'wrong_card'
  | 'other'
  | 'revision_declined'
  | 'revision_expired';
/** Causas que el dueño puede elegir al «No aceptar» / «Bajar precio». */
export type BuylistRejectReasonCode = 'not_received' | 'condition_mismatch' | 'wrong_card' | 'other';
export type BuylistReviseReasonCode = 'condition_mismatch' | 'wrong_card' | 'other';
/** `cancelled` = el dueño aprobó/rechazó la carta con la baja pendiente: la propuesta se RETIRÓ (anexo §3.2). */
export type BuylistRevisionState = 'pending' | 'accepted' | 'declined' | 'expired' | 'cancelled';
export interface BuylistRevisionDTO {
  /** §CREDITO-TIENDA §6: el neto EN CRÉDITO que quedaría si acepta (lo calcula el servidor). */
  creditNetIfAcceptedCents?: number | null;
  state: BuylistRevisionState;
  proposedCents: number | null;
  previousCents: number | null;
  /** Solo admin. */
  reasonCode?: BuylistRejectionCode | null;
  note?: string | null;
  /** Solo cliente: texto ya renderizado por el servidor. */
  reasonText?: string | null;
  proposedAt: string | null;
  /** `proposedAt + 7 d`, derivado por el servidor. */
  expiresAt: string | null;
  respondedAt?: string | null;
  /** Solo admin y solo con `state='pending'`: el neto que quedaría si el vendedor acepta (lo calcula el servidor). */
  netIfAcceptedCents?: number | null;
}
export type BuylistPickupMethod = 'in_person' | 'ship_back';
export interface BuylistPickupDTO {
  method: BuylistPickupMethod | null;
  chosenAt: string | null;
  doneAt: string | null;
  returnDeadlineAt: string | null;
  abandonDeadlineAt: string | null;
}
/** GET /admin/buylist/items/:itemId/revise-price/preview */
export interface BuylistRevisePreviewDTO {
  itemId: string;
  offeredPriceCents: number;
  revisedPriceCents: number;
  payout: { grossCents: number; shippingFeeCents: number; netCents: number; isFinal: boolean };
}
export interface BuylistConvertAllResponse {
  converted: { itemId: string; inventoryItemId: string }[];
  skipped: { itemId: string; code: string }[];
  failed: { itemId: string; code: string }[];
}
/** Línea de ADMIN: `agreedPriceCents` = el precio PACTADO final (baja aceptada o el ofertado). */
export interface AdminSellItemDTO extends SellItemDTO {
  agreedPriceCents?: number | null;
  /** §BUYLIST-ES F4 (§4.1): versiones valoradas al cotizar y opciones del selector «Versión» (el servidor manda ambas); ausente ⇒ solo idioma. */
  versions?: BuylistVersionDTO[];
  versionOptions?: BuylistVersionDTO[];
}

/** §BUYLIST-RASTREO: `status` es el crudo de la paquetería (picked_up, in_transit, delivered, exception…). */
export interface InboundCarrierDTO {
  status: string | null;
  statusAt?: string | null;
  estimatedDeliveryAt?: string | null;
  polledAt?: string | null;
  deliveredAt?: string | null;
  pollError?: boolean;
  /** ≥ 10 días en tránsito sin escaneo nuevo (lo dice el servidor); `null` si no aplica. */
  stalledDays?: number | null;
}

export interface AdminBuylistDTO {
  /** §CREDITO-TIENDA §6: elección del vendedor (el panel la ve, no la cambia). */
  payoutMethod?: SellPayoutMethod;
  storeCredit?: SellStoreCreditDTO | null;
  id: string;
  userId: string;
  // v1.18-buylist-rejects: identidad legible del vendedor (join a User). Opcional por
  // tolerancia a filas sin join; la UI cae a `userId` cuando falta.
  seller?: AdminSellerRef;
  status: SellRequestStatus;
  /**
   * v1.51 (M-46, contrato §M5 · GET /admin/buylist) — **DERIVADO SERVER-SIDE** de los CUATRO
   * terminales. Existe literalmente para BORRAR `REQUEST_TERMINAL` de `M5View.tsx`
   * (ARCHITECTURE §4.39c sitio 9, la quinta de cinco copias y la única fuera del backend).
   * **El frontend no lo sustituye por otra constante propia: el servidor le dice.**
   */
  isTerminal: boolean;
  /**
   * v1.51.8 (§4.39c **sitio 10**) · ⚠️ **v1.61 ([§M5-V](docs/API_CONTRACT.md)) — CINCO TÉRMINOS.**
   * **DERIVADO SERVER-SIDE. DINERO SALIENTE. ADMIN-ONLY.**
   * ```
   * isPayable = status ∈ SELL_REQUEST_PAYABLE_STATES
   *             ∧  receivedAt IS NOT NULL          // ⚠️ v1.57 — «RECIBIMOS»
   *             ∧  verifiedAt IS NOT NULL          //            «y VERIFICAMOS»
   *             ∧  approvedTotalCents IS NOT NULL  // ⚠️ v1.61 V-a — «y APROBAMOS ALGO»
   *             ∧ (offerSentAt IS NULL ∨ ninguna línea `buy` sin veredicto)   // v1.61 V-b
   * ```
   * ⛔ **Las formas de DOS (v1.51.8) y TRES (v1.57) términos están SUPERSEDED.** El tercero cerró
   * `BL-35` eje 2 —`verify` no exige predecesor, así que alcanzarlo desde cualquier estado vivo
   * volvía pagable una solicitud **cuya carta nunca llegó**—; los dos de v1.61 cierran `BL-45`:
   * **V-a** impide *pagar la oferta íntegra por CERO cartas* (⛔ **`IS NOT NULL`, jamás `> 0`: el
   * depósito de cero de D40 se sigue pagando**) y **V-b** impide pagar dejando líneas COMPRADAS
   * sin juzgar — mercancía que después **ninguna ruta de la API puede convertir a inventario**.
   * *Un término implícito no es un término.*
   *
   * Sale del **mismo cuerpo** que el pre-check y la guarda atómica de `pay-spei`: tres lectores,
   * una regla. Existe para borrar la **sexta** copia (`canPay` en `M5View`), que además replicaba
   * **solo el primero de los términos** ⇒ la UI habilitaba el pago donde el servidor responde
   * `422`. *No era una copia que pudiera desincronizarse algún día: ya lo estaba.*
   *
   * ⚠️ **Ni `receivedAt`, ni `verifiedAt`, ni `offerSentAt` viajan en este DTO** (ni en ningún
   * otro): son columnas del backend. El cliente **no recompone la fórmula** — lee este booleano.
   * *La lección de v1.57 fue que la fórmula creció y las copias no; la de v1.61 es que creció otra
   * vez. La única defensa es no tener copia.*
   *
   * ⚠️ **ACTOR-INDEPENDIENTE, y NO es un permiso.** Contesta *«¿esta solicitud está en condición
   * de pagarse?»* (propiedad de **la fila**), no *«¿puedo pagarla yo?»* (propiedad **del actor**).
   * El rol se queda en el cliente —`isSuperAdmin && req.isPayable === true`— y el servidor lo
   * impone igual con `MoneyOutGuard`. Un `isPayable: true` **no autoriza** un pago.
   *
   * ⚠️ **Jamás en el DTO de cliente** (a diferencia de `isTerminal`, que viaja en las dos): al
   * vendedor le anticiparía un depósito que aún puede no ocurrir.
   */
  isPayable: boolean;
  /**
   * v1.82.3 ([§PNL.12](docs/API_CONTRACT.md)) — **DERIVADO SERVER-SIDE, ADMIN-ONLY.** ¿Ofrece M5 «Rechazar solicitud»?
   * ```
   * Línea que CUENTA  :=  offerDecision IS NULL  OR  offerDecision <> 'skip'
   * isRejectable      :=  isTerminal === false  ∧  ∃ ≥1 línea que cuenta  ∧  toda línea que cuenta está `rechazada`
   * ```
   * Existe para borrar `allItemsRejected` de `M5View` — la copia local de la regla **sin el filtro `skip`**, que dejaba
   * atorada en `verificacion` una solicitud con las `buy` rechazadas y una `skip` viva. **El cliente no recompone la
   * regla**: lee `=== true` (campo ausente ⇒ sin botón, fail-closed como `isTerminal === false`).
   * ⛔ Jamás en el DTO del vendedor.
   */
  isRejectable: boolean;
  /**
   * v1.61 (§M5-V.5, `BL-45`) — **ADITIVO, DERIVADO SERVER-SIDE, ADMIN-ONLY.** Cuántas líneas
   * **`offerDecision='buy'`** siguen **sin veredicto** (`itemStatus ∉ {aprobada, rechazada,
   * convertida_inventario}`). ⚠️ **Las `skip` NO cuentan** (§M5-V.0): nunca pueden aprobarse.
   *
   * **Es lo que permite a la UI decir POR QUÉ el botón de pagar está apagado** —y a dónde ir—, en
   * vez de dejar al `super_admin` delante de un control muerto sin explicación.
   *
   * ⛔ **El front NO lo cuenta él mismo** aunque tenga `items[]`: el set de estados «sin veredicto»
   * **es la regla**, y transcribirlo aquí sería la **séptima** copia de un set de estados en un
   * flujo de dinero — justo lo que `isTerminal` e `isPayable` vinieron a borrar. **El servidor
   * manda el número.**
   *
   * ⚠️ **Opcional a propósito, y se consume defensivo (`?? 0`)**: es aditivo y va **backend
   * primero, frontend después**, así que una respuesta de un backend anterior a v1.61 no debe
   * pintar «faltan undefined cartas». *Fallar hacia «no sé por qué» es correcto; inventar un
   * conteo, no.*
   */
  pendingDecisionItemCount?: number;
  /** v1.51.1 (D33): por qué expiró; `null`/ausente si no está `expirada`. Ver §23.1d. */
  expiredReason?: SellRequestExpiryReason | null;
  quotedTotalCents: number;
  // Total recomputado por el backend EXCLUYENDO ítems rechazados (invariante v1.18).
  // SEC-A1: la UI solo lo muestra, nunca lo calcula.
  approvedTotalCents?: number;
  createdAt: string;
  // ---- v1.51 (M-46) · el PIPELINE del ciclo, ADMIN-ONLY ----
  /**
   * ⚠️ **ADMIN-ONLY, jamás en un DTO de cliente**: una oferta `pending_authorization` le filtraría
   * al vendedor la existencia y el orden de magnitud de nuestro tope interno.
   */
  offerState?: 'pending_authorization' | 'sent' | 'cancelled' | null;
  /**
   * La guía capturada. ⚠️ **Que exista NO significa que el paquete viaje**: capturar la guía **no
   * mueve el estado**. Solo `confirm-shipment` mueve a `en_transito`.
   */
  shipmentCarrier?: string | null;
  shipmentTrackingNumber?: string | null;
  /** «Capturar ES entregar» (criterio 123): es el instante en que arranca el reloj del vendedor. */
  guideSentAt?: string | null;
  /** Congelado al capturar la guía. `null` mientras no haya guía ⇒ **la solicitud no expira**. */
  shipDeadlineAt?: string | null;
  /**
   * El «ya lo mandé» del vendedor. ⚠️ **NO mueve el estado y NO suma a «en camino»**: *es una
   * promesa, no un paquete.* Lo único que hace es **detener SU reloj**, porque un plazo del
   * vendedor solo puede vencer por algo que dependa del vendedor.
   */
  sellerShippedDeclaredAt?: string | null;
  /** Costo REAL de la etiqueta. ⚠️ **NO participa en lo que se le deposita al vendedor.** */
  guideActualCostCents?: number | null;
  // ---- 💰 rev BSD-1 (§BSD.5 + BSD-1.1 C-8 + BSD-1.3 punto 4) · la guía de ENTRADA. Todo DERIVADO por el servidor
  // (⛔ la pantalla no calcula ni decide, BX5). Opcionales en el tipo: servidor anterior ⇒ ausentes ⇒ fail-closed.
  inboundShipment?: AdminInboundShipmentDTO | null;
  /** §BUYLIST-RASTREO (aditivo; nombres por confirmar con backend): estado de la paquetería de la guía de entrada. */
  inboundCarrier?: InboundCarrierDTO | null;
  /** §BUYLIST-RASTREO: quién confirmó el envío; `'system:carrier'` = la paquetería, sola. */
  shipmentConfirmedAt?: string | null;
  shipmentConfirmedBy?: string | null;
  /** Solo en el DETALLE (`GET /admin/buylist/:id`): es por actor. `null` si el servidor no pudo calcularlo. */
  inboundLabelOptions?: LabelOptionsDTO | null;
  /** Ancla + close días × 24 h, solo `aceptada` sin guía; si no, `null`. */
  guideDueAt?: string | null;
  /** `now ≥ guideDueAt − warn días`. ⛔ El cliente no lo deriva de `guideDueAt` (BSD-F6). */
  guideDueSoon?: boolean;
  /** Solo con `guideDueSoon`: `ceil((guideDueAt − now)/24 h)`, mínimo 0; si no, `null` (C-8). */
  guideDueInDays?: number | null;
  /** La MISMA regla que la guarda de `decline-accepted` (§BSD.6). ⛔ La pantalla no mira `status` (BSD-F5). */
  declineAcceptedAllowed?: boolean;
  // ---- §BUYLIST-FLUJO F1 (anexo §1) · todos opcionales: servidor anterior ⇒ ausentes ⇒ la UI no inventa nada ----
  payout?: BuylistPayoutDTO | null;
  offerNet?: BuylistOfferNetDTO | null;
  statusClock?: BuylistStatusClockDTO;
  tracking?: BuylistTrackingDTO | null;
  /** Comprobante de pago (solo `pagada`) y de recepción; ya viajan en la base del DTO. */
  speiReference?: string | null;
  paidAt?: string | null;
  receivedAt?: string | null;
  /** §BUYLIST-PERSONA: `in_person` ⇒ sin guía y neto = bruto (lo manda el servidor). Ausente ⇒ `ship`. */
  deliveryMode?: BuylistDeliveryMode;
  personaMarkedAt?: string | null;
  /** Fecha límite para entregar en persona (el servidor cierra sola la solicitud si vence). */
  personaDueAt?: string | null;
  receivedVia?: string | null;
  items: AdminSellItemDTO[];
}

/** 💰 rev BSD-1 (§BSD.5 + BSD-1.1 C-5 + BSD-1.3 punto 4): `AdminBuylistDTO.inboundShipment`. ⛔ `labelUrl` nunca. */
export interface AdminInboundShipmentDTO {
  id: string;
  folio: string;
  status: 'solicitado' | 'guia' | 'cancelado';
  labelSource: ShipmentLabelSource | null;
  labelProcessing: boolean;
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  /** C-5: BRUTO pagado a Skydropx (con IVA y seguro); `costIvaCents`/`insuranceCostCents` son desglose DENTRO (⛔ no se suman). */
  costCents: number;
  costIvaCents: number;
  insuranceCostCents: number;
  providerCanceledAt: string | null;
  cancelConfirmed: boolean;
  /** BSD-1.3 punto 4: el MISMO `labelAlertOf` de M4. */
  labelAlert?: LabelAlertDTO | null;
}

/** 💰 rev BSD-1 (§BSD.4.1): `POST /admin/buylist/:id/inbound-shipment` (idempotente). */
export interface OpenInboundShipmentRes {
  created: boolean;
  shipment: AdminShipmentDTO;
}

// v1.18-buylist-rejects (contrato §M5/§11): fila de GET /admin/buylist/rejected-items
// (pestaña «Piezas rechazadas», transversal a solicitudes). `reason` = rejectionReason. La
// "fase" (devolución / abandono / vencida) la deriva el FRONT de now vs las fechas.
export interface RejectedSellItemDTO {
  id: string;
  sellRequestId: string;
  seller?: AdminSellerRef;
  card: CardDTO;
  productType: ProductType;
  finish: Finish;
  quotedPriceCents?: number;
  reason: string | null;
  rejectedAt: string | null;
  returnDeadlineAt: string | null;
  abandonDeadlineAt: string | null;
  /** §BUYLIST-FLUJO F2: causa y estado de recogida (anexo §5). `not_received` nunca llega a esta cola. */
  rejectionCode?: BuylistRejectionCode | null;
  pickup?: BuylistPickupDTO | null;
}

export interface AdminOrderDTO extends OrderSummaryDTO {
  breakdown?: BreakdownDTO;
  cfdiStatus?: CfdiStatus;
  // v1.21: pedidos de invitado en M3 (aditivo).
  isGuestOrder?: boolean;
  guestEmail?: string | null;
  fulfillmentMode?: FulfillmentMode;
  // v1.80 (§M4-SHIP.10), aditivo: quién es quién y lo devuelto por Stripe.
  customer?: CustomerRefDTO | null;
  refundedCents?: number;
  chargebackNeedsManual?: boolean;
  /** 💰 v1.80.8.6 (§M4-SHIP.18.12 (7)): «Reembolso por revisar» (predicado del servidor). */
  refundReviewPending?: boolean;
  /** §BOVEDA-COBRADA-SIN-PIEZAS (por confirmar): cartas pagadas sin asignar al cliente. Se lee por `orderUnassignedCount`. */
  unassignedItemCount?: number;
  mismatch?: boolean;
  /** §PEDIDOS-FALLIDOS (PF-5): motivo del fallo; presentes en todos los estados (null si no aplica). Opcionales por servidor anterior. */
  failureReason?: OrderFailureReason | null;
  failureDetail?: string | null;
  failedAt?: string | null;
  recoveryEmailSentAt?: string | null;
}

// POST /admin/orders/:id/refund (contrato §M3, super_admin, money-out).
export interface RefundOrderResponse {
  orderId: string;
  status: 'refunded';
  refundId: string;
}

// ---- M5: acciones admin de buylist (contrato §M5) ----
// GET /admin/buylist/:id/reveal-clabe (super_admin, money-out, auditado): ÚNICO punto
// del contrato que devuelve la CLABE en claro. No debe persistirse en estado global.
export interface RevealClabeResponse {
  sellRequestId: string;
  clabe: string;
  /** §BUYLIST-FLUJO F1a: titular (el mismo nombre que valida `CLABE_NOT_OWN_NAME`). Opcional: servidor anterior. */
  holderName?: string;
}

// PATCH /admin/buylist/items/:itemId/decision — cherry-pick por carta.
// v1.18-buylist-rejects: `reason` OBLIGATORIO con reject (3–500 chars; el backend
// responde 400 VALIDATION_ERROR si falta). Para approve/adjust se ignora.
export interface BuylistItemDecisionInput {
  decision: 'approve' | 'adjust' | 'reject';
  approvedPriceCents?: number;
  /** §MESA-ALZA: la cifra que la persona VIO al confirmar el alza. Ausente o distinta ⇒ `409`. */
  expectedApprovedCents?: number;
  /** §MESA-ALZA-TOTAL regla 5: el total que la persona VIO en `overRequestCap` (súper-admin). Ausente o distinto ⇒ `409`. */
  expectedRequestGrossCents?: number;
  /** §MESA-ALZA regla 11: `revision.proposedAt` de la baja viva que la fila mostraba, o `null` si no mostraba ninguna. */
  expectedRevisionProposedAt?: string | null;
  /** §BUYLIST-ES §4.1: idioma/versión que el operador vio (default de la UI = lo declarado). `null` = normal. */
  receivedLanguage?: CardLanguage;
  receivedProductId?: number | null;
  reason?: string;
  /** §BUYLIST-FLUJO F2b: OBLIGATORIO con `reject` (sin él ⇒ 400 `field:'reasonCode'`). */
  reasonCode?: BuylistRejectReasonCode;
}

/** §MESA-ALZA: depósito proyectado si se aprueba el alza (`409 PRICE_INCREASE_NOT_CONFIRMED` · `details.payout`). */
export interface BuylistIncreasePayout {
  grossCents: number;
  shippingFeeCents: number;
  netCents: number;
}

/** §MESA-ALZA-TOTAL: `409 PRICE_INCREASE_NOT_CONFIRMED` · `details.ineMissing` / `details.overRequestCap` (`null` si no aplica). */
export interface BuylistIneMissing {
  grossCents: number;
}
export interface BuylistOverRequestCap {
  grossCents: number;
  capCents: number;
}
/** §MESA-ALZA-TOTAL: `422 INE_REQUIRED` · `details.reason` (alza, oferta y autorización). */
export type BuylistIneReason = 'missing' | 'rejected';

// POST /admin/buylist/items/:itemId/convert-to-inventory. `alreadyConverted` cuando el
// item ya tenía InventoryItem (idempotencia backend); `folio` solo en la conversión nueva.
export interface ConvertToInventoryResponse {
  inventoryItemId?: string;
  folio?: string;
  alreadyConverted?: boolean;
}

// POST /admin/disputes/:id/resolve (contrato §M8). repurchase = super_admin (money-out).
export interface ResolveDisputeInput {
  resolution: 'repurchase' | 'reject';
  note: string;
}

export interface DisputeDTO {
  id: string;
  status: DisputeStatus;
  // v1.2: tipo derivado server-side (condition_raw | condition_sealed); graded no aplica.
  type?: DisputeType;
  description?: string;
  createdAt: string;
  deadlineAt?: string;
  // v1.2: la evidencia se envía por correo a soporte; el correo viene del contrato (no hardcodear).
  evidenceContact?: string;
  item?: {
    inventoryItemId: string;
    folio: string;
    card: CardDTO;
    // Para gradeadas el detalle admin expone empresa + grado + certNumber (base de resolución).
    productType?: ProductType;
    gradingCompany?: GradingCompany;
    gradeValue?: string;
    certNumber?: string;
  };
}

// ---- Soporte «Escríbenos» (contrato v1.82 §PNL.1) ----
/** `GET /support/contact` — público, `Cache-Control: public, max-age=300`. `contact` no vacío. */
export interface SupportContactResponse {
  contact: string;
}
/** `410 DISPUTES_DISCONTINUED` de `POST /disputes` (v1.82 PNL-1): `details.supportContact`. */
export interface DisputesDiscontinuedDetails {
  supportContact: string;
}

// ---- Disputas del CLIENTE (contrato §7 — EN TRANSICIÓN, PNL-1) ----
// `POST /disputes` ya no crea (410); `GET /disputes` sigue para leer las que existan.
// Fila de GET /disputes / GET /disputes/:id (cliente). El listado crudo del backend NO trae
// `evidenceContact` (solo la creación lo devuelve), por eso es opcional aquí.
export interface ClientDisputeDTO {
  id: string;
  inventoryItemId: string;
  type?: DisputeType;
  status: DisputeStatus;
  description?: string;
  deadlineAt?: string;
  evidenceContact?: string;
  resolution?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
}

// ---- M2: Catálogo y precios (contrato §M2) ----
// v1.1: fuente del tipo de cambio, separada de PriceSource.
//
// ⚠️ v1.63 (contrato §M2-F.3): `FxSource` gana un TERCER valor, `fallback`. El espejo de dos
// valores que vivía aquí es la causa directa del bloqueante B-1: el servidor ya emitía
// `"fallback"` (tabla `FxRate` vacía + modo `auto`) y el tipo del cliente afirmaba que eso era
// imposible, así que ninguna rama de UI ni ningún test podían existir para él. Se declara como
// TUPLA (`FX_SOURCES`) y no como unión suelta para que exista un guard en runtime
// (`isKnownFxSource`): el enum viaja por la red y un valor futuro NO puede caer al rótulo de
// otro (DESIGN_SYSTEM §30.5, fallback neutro de §28.3).
export const FX_SOURCES = ['banxico', 'manual', 'fallback'] as const;
export type FxSource = (typeof FX_SOURCES)[number];

/** El MODO resuelto (§M2-F.1). ⚠️ NO se deriva del valor de la tasa manual: viaja resuelto. */
export type FxRateMode = 'auto' | 'manual';

/**
 * De dónde salió el modo (§M2-F.1). `"legacy"` NO es un modo: es la condición inicial de un
 * entorno donde nadie ha tocado el interruptor todavía y el modo se está DEDUCIENDO del valor
 * guardado, como antes. Es la única traza visible de ese riesgo residual (DESIGN_SYSTEM §30.5).
 */
export type FxModeResolvedFrom = 'setting' | 'legacy';

/** Frescura de la tasa de Banxico (§M2-F.3). ⛔ La DERIVA EL SERVIDOR; el cliente la obedece. */
export type FxAutomaticStatus = 'fresh' | 'stale' | 'missing';

/**
 * El número manual GUARDADO, rija o no (§M2-F.3 regla 1).
 *
 * ⭐ **v1.63.3 — `applied` se deriva de `source`, NO del `mode`.** La definición vieja
 * (`applied ⟺ mode === 'manual'`) era equivalente en todo estado alcanzable por la API y dejaba
 * de serlo justo en el estado ILEGAL de la cuarta fila de §M2-F.1 («manual sin número», sólo
 * alcanzable por SQL/migración), donde el DTO llegaba a afirmar *«el número del dueño está
 * aplicado»* **sobre un número que no existe**. Regla mecánica del contrato: **exactamente una de
 * las dos `applied` es `true` ⟺ `source` la nombra; con `source: "fallback"` las DOS son `false`.**
 *
 * ⚠️ **Consecuencia observable, y la única que hay para el cliente:** `mode: "manual"` con
 * `manual.applied: false` **es alcanzable**. ⛔ La pantalla OBEDECE `applied`; no lo deriva.
 */
export interface FxManualBlock {
  /** `null` si nunca se ha guardado ninguna. ⛔ No es «no hay tasa»: es «no hay tasa TUYA». */
  rate: number | null;
  applied: boolean;
}

/** La tasa de Banxico VIGENTE, rija o no (§M2-F.3 regla 1). */
export interface FxAutomaticBlock {
  /** `null` ⟺ `status === 'missing'`: nunca ha llegado nada de Banxico. ⛔ No se inventa. */
  rate: number | null;
  /** La de la fila `FxRate`, NO `today()`. `null` si `rate` es `null`. */
  effectiveDate: string | null;
  /** Lo calcula el servidor. `null` si `rate` es `null`. ⛔ No se resta en el navegador. */
  ageDays: number | null;
  status: FxAutomaticStatus;
  /**
   * ⟺ `source === 'banxico'` (v1.63.3; antes se definía como `mode === 'auto'` ∧
   * `status !== 'missing'` — equivalente salvo en el estado corrupto de §M2-F.1, ver
   * `FxManualBlock`).
   */
  applied: boolean;
}

/**
 * `FxStateDTO` del contrato §M2-F.3 — lo devuelven las CUATRO rutas de FX (`GET /admin/fx`,
 * `PUT /admin/fx`, `PUT /admin/fx/mode`, `POST /admin/fx/refresh`).
 *
 * ⚠️ `manual` y `automatic` son OBLIGATORIOS y viajan SIEMPRE, rija la que rija (§M2-F.3
 * regla 1: «PROHIBIDO devolver sólo la tasa que rige»). Se tipan requeridos a propósito: si
 * fueran opcionales, el espejo volvería a ser más permisivo que el contrato y volveríamos al
 * hueco de B-1.
 */
export interface FxDTO {
  /** La tasa que RIGE ahora mismo. */
  rate: number;
  bufferPct: number;
  source: FxSource;
  effectiveDate: string;
  /**
   * ⭐⭐ **El valor de RESPALDO del servidor** (`FX_FALLBACK_RATE`, hoy `18`) — §M2-F.3 **regla 6**,
   * campo **ADITIVO de v1.63.4**. Es lo que regiría **si ninguna de las dos ramas puede regir**.
   *
   * **Obligatorio, al NIVEL SUPERIOR, en las CUATRO rutas y en TODAS las respuestas, con el mismo
   * valor siempre.** Se tipa **requerido** (no `number | undefined`) a propósito: un espejo más
   * permisivo que el contrato es exactamente el hueco de B-1.
   *
   * ⛔ **NO va dentro de `automatic`**, y la razón es de dinero: desde v1.63.3 `source: "fallback"`
   * es alcanzable **también con `mode: "manual"`** (4.ª fila de §M2-F.1) ⇒ el respaldo es del
   * **estado entero**, no de la rama automática. Anidarlo invitaría al error que la **regla 5**
   * prohíbe: presentar el 18 **como si fuera «la de Banxico»**.
   *
   * **Invariantes verificables (§M2-F.3 regla 6):** (i) `source === 'fallback'` ⟹
   * `rate === fallbackRate`; (ii) `details.fallbackRate` del `422 FX_NO_AUTOMATIC_RATE` es **este
   * mismo número** — ⛔ y el campo **NO sustituye a ese `details`**: ese error es la carrera real y
   * *un error de dinero tiene que poder explicarse solo*.
   *
   * ⛔ **No es un dial** (no aparece en el DTO de §M10) y ⛔ **no se pinta como tasa vigente** salvo
   * con `source === 'fallback'`, ni como tercera columna junto a las dos tasas.
   */
  fallbackRate: number;
  /** RESUELTO por el servidor. La UI lo OBEDECE, no lo infiere del valor. */
  mode: FxRateMode;
  modeResolvedFrom: FxModeResolvedFrom;
  manual: FxManualBlock;
  automatic: FxAutomaticBlock;
}

/** El desenlace REAL del fetch a Banxico (§M2-F.5). Antes: fallo silencioso con `200`. */
export const FX_REFRESH_OUTCOMES = ['updated', 'unchanged', 'failed'] as const;
export type FxRefreshOutcome = (typeof FX_REFRESH_OUTCOMES)[number];

/** Sólo viaja con `outcome: 'failed'` (§M2-F.5). `no_token` es el caso real de producción hoy. */
export const FX_REFRESH_REASONS = ['no_token', 'http_error', 'invalid_payload', 'network_error'] as const;
export type FxRefreshReason = (typeof FX_REFRESH_REASONS)[number];

export interface FxRefreshBlock {
  outcome: FxRefreshOutcome;
  reason: FxRefreshReason | null;
  /** Lo que DEVOLVIÓ Banxico; `null` si falló. */
  fetchedRate: number | null;
  at: string;
}

/**
 * `POST /admin/fx/refresh` → `FxStateDTO` + el bloque `refresh` (§M2-F.5).
 *
 * ⚠️ Sigue siendo `200` aunque el fetch falle —la llamada completó y el estado devuelto es
 * verdadero—, así que **la UI está OBLIGADA a distinguir `failed` visualmente**. El bloque es
 * REQUERIDO en el tipo: sin él no se puede afirmar nada, y afirmar éxito sin leerlo fue
 * exactamente el bloqueante B-2.
 */
export interface FxRefreshDTO extends FxDTO {
  refresh: FxRefreshBlock;
}

/** ¿El `source` que llegó es uno de los TRES del enum? Si no, se pinta NEUTRO, jamás `MANUAL`. */
export function isKnownFxSource(source: string): source is FxSource {
  return (FX_SOURCES as readonly string[]).includes(source);
}

/** ¿El `outcome` que llegó es uno de los TRES? Si no, ⛔ NUNCA se cae al copy de éxito. */
export function isKnownFxRefreshOutcome(outcome: string): outcome is FxRefreshOutcome {
  return (FX_REFRESH_OUTCOMES as readonly string[]).includes(outcome);
}

/** ¿El `reason` que llegó es uno de los CUATRO? Si no, se pinta el motivo neutro (§30.7). */
export function isKnownFxRefreshReason(reason: string): reason is FxRefreshReason {
  return (FX_REFRESH_REASONS as readonly string[]).includes(reason);
}

// v1.14-price-ingest: proveedor de la ingesta MASIVA de precios (dial `price_provider`, §M10).
// Palanca de rollback money-safe que cambia la fuente de precios del ingest SIN redeploy.
// v1.44 (P-47, contrato §M10 / ARCHITECTURE §4.35): se suma `tcgcsv_singles` como provider
// PRIMARIO de singles (reprecia por-acabado desde TCGCSV). Espejo de `PRICE_PROVIDER_VALUES`
// del backend (`['pokemontcg_io','pokemonpricetracker','tcgcsv_singles']`). Rollback = `pokemontcg_io`.
export type PriceProvider = 'pokemontcg_io' | 'pokemonpricetracker' | 'tcgcsv_singles';

// POST /admin/jobs/price-ingest → 202 (contrato §M10-ops, v1.14-price-ingest): dispara la
// ingesta masiva (fan-out BullMQ un job por set). `enqueued=false` si ya había un pase en
// curso (single-flight). `scope`/`setId` solo vienen cuando se ingesta UN set (verificación
// de esquema del proveedor en la 1ª corrida); omitir `setId` ingesta TODO el catálogo.
export interface PriceIngestResponse {
  job: 'price-ingest';
  enqueued: boolean;
  jobId?: string;
  scope?: 'set';
  setId?: string;
}

// GET /admin/pricing/pending: cola de precio pendiente (contrato §11 PendingPriceEntry).
// v1.8-ronda-c (M-19): la cola es POR ACABADO — cada entrada lleva `finish` y el override
// debe enviarlo para resolver SOLO el pendiente de ese acabado.
/**
 * Contexto/origen de un pendiente de precio (contrato §M2, `pending?context=`). v1.26 (P-6):
 * habilita los dos buckets de M2 — `inventory` = VENTA (fijable por override), `buylist` = COMPRA
 * (READ-ONLY). `catalog`/`portfolio` son otros orígenes históricos.
 */
export type PendingPriceContext = 'catalog' | 'portfolio' | 'buylist' | 'inventory';

export interface PendingPriceEntryDTO {
  id: string;
  cardId: string;
  productType: ProductType;
  gradeKey: string;
  /** Acabado del pendiente (modelo M-19). El override debe reenviar este mismo finish. */
  finish: Finish;
  context: PendingPriceContext;
  status: 'open' | 'resolved';
  // v2.0 (P-48): POR QUÉ entró a la cola. Distinguirlos es lo que la hace TRIABLE (§21.7c):
  // `no_market` lo arregla el siguiente barrido solo; `premium_at_floor` REQUIERE mirarla.
  // Ausente/null en filas históricas.
  reason?: PendingPriceReason | null;
  createdAt: string;
  // Conveniencia del front: nombre de carta para render. El backend puede omitirlo.
  cardName?: string;
  /** Proyección de la carta (Tier 0 fix backend: card { id, name, number, setName }). */
  card?: { id: string; name: string; number: string; setName: string };
  // v1.42 (BLOQ-2b): identidad del sellado (presentes SOLO para productType='sealed'). El operador ve
  // «ETB …», no la carta ancla ni el gradeKey legacy 'sealed'. Dos presentaciones distintas del mismo
  // set (ETB vs blíster) son entradas SEPARADAS por `sealedProductId` (resolver una no cierra la otra).
  // Residual money-safe: sellado legacy sin `sealedProductId` cae a la carta ancla.
  sealedProductId?: string | null;
  sealedProductName?: string;
  sealedSubtype?: SealedSubtype | null;
}

// v2.1 (P-48): conteo por MOTIVO de la cola de precio pendiente, en el CUERPO de
// `GET /admin/pricing/pending` (contrato §M2). Alimenta el encabezado `12 SIN MERCADO ·
// 3 PREMIUM EN EL PISO` de DESIGN_SYSTEM §21.7c.
//   * ⚠️ NORMATIVO: los counts **IGNORAN `?reason=` y la paginación, pero RESPETAN `?context=`**.
//     `reason` filtra DENTRO de la cola que se está triando; `context` elige QUÉ cola es (VENTA =
//     inventory vs COMPRA = buylist). Por eso el front los pinta VERBATIM: recalcularlos o
//     filtrarlos en cliente reintroduce el defecto — el número mentiría justo cuando el dueño
//     filtra para triar, que es cuando más lo mira.
//   * Cuentan SOLO `status="open"`: la cola es una bandeja de trabajo.
//   * `unknown` = entradas con `reason=null` (filas anteriores a M-41). NO es adorno: sostiene el
//     invariante `no_market + premium_at_floor + unknown === nº de entradas open de esa cola`. Sin
//     pintarla, una cola con filas históricas no cuadraría con la lista y parecería un bug del backend.
//   * LOS DOS PRIMEROS NÚMEROS JUNTOS SON UN DIAGNÓSTICO (ARCH §4.36.5c), no volumen de trabajo:
//     contra la línea base ≈3/333 — `premium_at_floor` sube con `no_market` PLANO ⇒ hay dato de
//     mercado y está bajo el piso ⇒ PISO MAL CALIBRADO; suben LOS DOS ⇒ FEED DE MERCADO DEGRADADO
//     (ingest/proveedor), y tocar el piso empeoraría las cosas.
export interface PendingPriceCountsDTO {
  no_market: number;
  premium_at_floor: number;
  unknown: number;
}

export interface PendingPriceQueueResponse {
  data: PendingPriceEntryDTO[];
  counts: PendingPriceCountsDTO;
}

// ==== §PRE (M-75, v1.91⟨precios⟩): COLA DE REVISIÓN DEL CANDADO ANTI-INFLADO ====
// El candado de precios (ARCHITECTURE §4.PRE) detiene un salto grande sin consenso y abre un
// `PriceReviewCase`. El DUEÑO (super_admin) lo resuelve con los datos delante (criterio 876/877).
// Canónico en API_CONTRACT §PRE.D/E/F.
//   * `PriceReviewStatus` espeja `enum PriceReviewStatus`; `superseded` lo cierra el barrido solo.
//   * `PriceAxis` dice QUÉ eje disparó el caso (informativo): el caso bloquea AMBOS ejes.
export type PriceReviewStatus = 'open' | 'accepted' | 'kept' | 'manual' | 'superseded';
export type PriceAxis = 'sell' | 'buy';

/** Qué dijo cada fuente que entró a la decisión (criterio 876: el POR QUÉ se detuvo). */
export interface PriceReviewQuoteDTO {
  source: PriceSource;
  /** Familia del árbitro (`tcgplayer` | `cardmarket` | `live`): los votos se cuentan por familia. */
  family: string;
  priceMxnCents: number;
  capturedDate: string;
  /** La cotización es más vieja que `priceArbiterFreshnessDays` ⇒ NO votó. */
  stale: boolean;
}

/** Un caso de la cola de revisión (`GET /admin/pricing/review-queue`, §PRE.D). Todo lectura salvo el resolve. */
export interface PriceReviewCaseDTO {
  id: string;
  /** Para que el dueño reconozca la carta (criterio 876). */
  card: { id: string; name: string; setName: string; number: string };
  finish: Finish;
  productType: ProductType;
  gradeKey: string;
  cardProductId?: string | null;
  sealedProductId?: string | null;
  axis: PriceAxis;
  /** El robusto que el candado detuvo (lo que NO se publicó), en centavos MXN. */
  proposedMxnCents: number;
  /** Último valor sano; `null` si la variante no tenía base. */
  baselineMxnCents: number | null;
  /** Salto ×1000 entero (×55 = 55000); ⛔ sin float. */
  jumpFactorMilli: number;
  sourceCount: number;
  familyCount: number;
  consensus: boolean;
  quotes: PriceReviewQuoteDTO[];
  status: PriceReviewStatus;
  resolvedAction?: 'accept' | 'keep' | 'manual' | 'auto_expire' | null;
  /** userId del resolutor; con nombre para display vía el patrón de M2. */
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
}

export interface PriceReviewQueueResponse {
  data: PriceReviewCaseDTO[];
  total: number;
  /** Conteo de casos ABIERTOS, ignora `?status=`/paginación (criterio 876). */
  counts: { open: number };
}

/**
 * Body de `POST /admin/pricing/review-queue/:id/resolve` (§PRE.F).
 * `manual` EXIGE `manualPriceMxnCents` (entero > 0); `accept`/`keep` NUNCA lo llevan. La unión
 * discriminada obliga al compilador a exigir el precio en `manual`, igual que `PricingOverrideInput`.
 */
export type PriceReviewResolveInput =
  | { action: 'accept' | 'keep' }
  | { action: 'manual'; manualPriceMxnCents: number };

// ==== M2: LA CURVA DE PRECIO POR VALOR DE MERCADO (v2.0, P-48; contrato §M2 + §DTOs) ====
// ⛔ RETIRADOS por la curva: `PriceRuleSet`, `SalesPriceRuleSet`, `BuylistRarit*`, `SalesRarit*`,
// `TierId`/`TieredRuleSet`/`TierMap*` y el 422 `PREMIUM_RARITY_FIXED_TIER`. No hay reglas por
// rareza/tier/acabado ni modos fixed/pct: hay UNA CURVA por eje de dinero (PROJECT §N, ARCH §4.36).
//
// UNIDADES (normativas, todo ENTERO): dinero en CENTAVOS MXN; los dos valores interpolados en
// PUNTOS BASE (bp) del mercado, donde 10000 bp = 1× = 100 % del mercado.
//   venta  = redondeo↑( max( sale.floorCents , mercado × multiplierBp(mercado) / 10000 ) )
//   compra =            max( buy.binCents    , mercado × pctBp(mercado)        / 10000 )  // SIN redondeo
// ⚠️ LA PANTALLA NUNCA MUESTRA ESTAS UNIDADES (DESIGN_SYSTEM §21.1c): en pesos, `×` y `%`.
// `points` es de LONGITUD VARIABLE (agregar/mover/borrar); el PUT reemplaza el objeto COMPLETO.
export interface SaleCurvePointDTO {
  /** Punto de quiebre, en centavos MXN de MERCADO. */
  marketCents: number;
  /** Multiplicador sobre mercado en bp: 1.60× = 16000. Rango [10000, 1000000]. */
  multiplierBp: number;
}
export interface BuyCurvePointDTO {
  marketCents: number;
  /** Fracción del mercado que se paga, en bp: 30 % = 3000. Rango [0, 10000]. */
  pctBp: number;
}
// Escalera de redondeo ↑ — SOLO VENTA. La banda la decide el monto ANTES de redondear y se elige
// UNA SOLA VEZ. `uptoCents: null` = banda abierta (siempre la ÚLTIMA, exactamente una).
export interface RoundingBandDTO {
  uptoCents: number | null;
  stepCents: number;
}
export interface PricingCurveDTO {
  version: 1;
  sale: {
    /** PISO único y GLOBAL (no por acabado, ni rareza, ni tier). */
    floorCents: number;
    points: SaleCurvePointDTO[];
    rounding: RoundingBandDTO[];
  };
  buy: {
    /** BIN («mínimo de compra») único y GLOBAL. */
    binCents: number;
    points: BuyCurvePointDTO[];
  };
}

// ==== DRY-RUN de la curva (v2.1, POST /admin/pricing/curve/preview) ====
// Alimenta el previsualizador OBLIGATORIO del editor (DESIGN_SYSTEM §21.5). Existe para que la
// fórmula de dinero NO se reimplemente en el cliente: si el dueño calibra contra un cálculo que no
// es el que va a cobrar, es el bug de P-48 en espejo (ARCHITECTURE §4.36.8a).
export interface CurvePreviewRequest {
  /** La curva EN EDICIÓN (sin guardar). La columna VIGENTE la calcula el server con SU curva. */
  draft: PricingCurveDTO;
  /** 1..50 sondas, enteros ≥ 0. El server DEDUPLICA y ORDENA ascendente. */
  marketsCents: number[];
}
// Memoria de cálculo de UN eje para UNA sonda (§21.5a la pinta literal).
export interface CurvePreviewLegDTO {
  priceCents: number | null;
  /** En el dry-run solo puede valer market | floor | pending (mercados hipotéticos). */
  basis: PriceBasis;
  /** Valor INTERPOLADO aplicado, en bp (venta: multiplicador; compra: porcentaje). */
  appliedBp: number | null;
  /** Producto ANTES de la constante y ANTES de redondear. */
  rawCents: number | null;
  /** El piso (venta) o el bin (compra). */
  constantCents: number;
  /** La constante ganó el `max` ⇒ basis="floor". */
  constantWon: boolean;
  /** max(constantCents, rawCents): el monto sobre el que se elige la banda y se redondea. */
  baseCents?: number | null;
  /** Paso usado (venta). `null` en compra y con basis="pending". */
  roundingStepCents?: number | null;
  /** Tramo interpolado, o `null` en los tramos PLANOS (antes del primero / después del último). */
  segment: { fromIndex: number; toIndex: number } | null;
}
export interface CurvePreviewRowDTO {
  marketCents: number;
  draft: { sale: CurvePreviewLegDTO; buy: CurvePreviewLegDTO };
  saved: { sale: CurvePreviewLegDTO; buy: CurvePreviewLegDTO };
  /** borrador − vigente (null si algún lado es pending). */
  deltaCents: { sale: number | null; buy: number | null };
}
// `violations` = infracciones del BORRADOR que SÍ dejan calcular, con el MISMO { code, details }
// que emitiría el PUT. Vacío NO es una autorización: el PUT re-valida desde cero (SEC-A1).
export interface CurvePreviewResponse {
  rows: CurvePreviewRowDTO[];
  violations: { code: string; details?: CurveErrorDetails }[];
}

// `details` de los 422 de la curva (contrato §0 «Códigos nuevos de la CURVA»): SIEMPRE dicen QUÉ
// PUNTO lo rompe. Campos opcionales según el código (el front los usa para saltar al punto).
//
// ⚠️ El contrato norma `{ axis, index, marketCents, … }` y deja el SEGUNDO extremo del tramo dentro
// de ese «…», sin nombrarlo. El backend emite `index2` / `marketCentsTo`. Se leen ESOS, y se
// toleran `toIndex` / `toMarketCents` como alias por si el nombre se normaliza al revés: si el
// front leyera solo un nombre y el server mandara el otro, el segundo extremo del tramo **no se
// marcaría** y el dueño buscaría el problema donde no está. (Solicitud al arquitecto: normar el
// nombre — ver `docs/FRONTEND_NOTES.md` §21.)
export interface CurveErrorDetails {
  axis?: 'sale' | 'buy';
  /**
   * v2.1.9: `number | null`, NO `number`. Un `VALIDATION_ERROR` de `floorCents`/`binCents` viaja con
   * `index: null` porque esas dos NO son puntos de la tabla: son constantes globales del eje. El
   * front distingue FILA (`number` ⇒ marca el renglón) de CONSTANTE (`null` ⇒ marca el CAMPO de
   * piso/bin, §21.4a). Asumir que siempre es número deja un `rows[null]` → `undefined` esperando.
   */
  index?: number | null;
  marketCents?: number;
  /** Tramo infractor (V5 venta · V9 compra · V6): el SEGUNDO punto del par. */
  index2?: number;
  marketCentsTo?: number;
  /** Alias tolerados del segundo extremo (el contrato no fija el nombre). */
  toIndex?: number;
  toMarketCents?: number;
  multiplierBp?: number;
  pctBp?: number;
  binCents?: number;
  floorCents?: number;
}

// GET /admin/pricing/rarities — RE-PROPOSITADO (v2.0): deja de ser un editor de precios y pasa a ser
// la SALUD DEL CATÁLOGO DE RAREZAS que respalda el guardarraíl. Se retiran `rule`, `tierId`,
// `source`, `fallbackPct` y el alias `rarity`. Ordenado por cardCount desc.
export interface RarityHealthRowDTO {
  canonical: string;
  raw?: string;
  premium: boolean;
  mapped: boolean;
  cardCount: number;
}
export interface RarityHealthResponse {
  rarities: RarityHealthRowDTO[];
}

// ===== v1.23-sealed-sales: sellado / producto cerrado (contrato §2-S, §3, §M1, §M2) =====

// Tarjeta AGREGADA del grid público de sellado (GET /catalog/sealed): agrupa piezas idénticas
// (mismo producto TCGCSV + misma condición) → "N disponibles". `representativeItemId` = la pieza
// disponible MÁS BARATA (add-to-cart / key de la ficha). `imageUrl` = imagen TCGCSV si mapeado, si
// no la de catálogo de la Card. `fromPriceCents` = mínimo salePriceCents del grupo. `referenceValue`
// = valor de mercado TCGCSV (informativo; puede ser pending si el grupo se vende solo por override).
export interface SealedGroupDTO {
  representativeItemId: string;
  /** v1.106 (§MKT.H.4, aditivo): `InventoryItem.sealedProductId` del representante; `null` = sin ligar. Solo identidad de medición. */
  sealedProductId: string | null;
  card: CardDTO;
  productName: string;
  imageUrl: string | null;
  sealedSubtype: SealedSubtype | null;
  sealedCondition: SealedCondition;
  availableCount: number;
  /**
   * §M10-IVA.3 — ⚠️ **CONSERVA EL NOMBRE Y CAMBIA EL SIGNIFICADO: ahora lleva el IVA dentro.**
   * Es la única fila de la tabla de §M10-IVA.3 donde el arquitecto NO renombró, y se dice por qué
   * para que nadie lo lea como un descuido: `fromPriceCents` **no afirma convención** —dice
   * «desde»—, mientras que `salePriceCents` sí la afirmaba por oposición a «precio con IVA». El
   * riesgo que el rename cerraba en los otros DTOs aquí lo cierra **`ivaIncluded`, que es
   * obligatorio**: no hay forma de pintar esta cifra sin leer su convención al lado.
   *
   * ⭐ v1.115 (§MKT.A.1, ficha AGOTADA): `null` ⇔ `availableCount = 0` (no hay precio que se cobre; ⛔ nunca se pinta
   * `?? 0` ni el de mercado). Solo en la ficha; la rejilla (`SealedGroupSummaryDTO`) sigue con número.
   */
  fromPriceCents: number | null;
  /** §M10-IVA.3. Gobierna el rótulo; ⛔ no se supone. */
  ivaIncluded: boolean;
  /** §M10-IVA.3. La TASA. ⛔ NO es `ivaTransferPct`. */
  ivaRatePct: number;
  /** Detalle propio del sellado: QUÉ spread aplicó. Se CONSERVA en v2.0. v1.115: `null` en la ficha agotada. */
  priceSource: SealedSpreadSource | null;
  // v2.0 (P-48): DERIVADO de `priceSource` por el backend, para que el front tenga UNA sola regla de
  // visibilidad para las dos fichas: override⇒"override" · subtype_spread|global_spread⇒"market" ·
  // sin precio⇒"pending". El SELLADO no cambia de matemática (§K): solo gana este campo.
  priceBasis: PriceBasis;
  referenceValue: PriceInfo;
  /**
   * ⭐ v1.90⟨miv⟩ (ADITIVO, `API_CONTRACT §MIV.2`) — misma regla que `GroupedListingDTO.referenceDisplayCents`:
   * el mercado CON IVA, derivado en el servidor del `referenceValue` YA PROYECTADO. ⛔ No existe en
   * `SealedGroupSummaryDTO`.
   */
  referenceDisplayCents?: number;
  /**
   * ⭐ v1.96⟨mkt-tienda⟩ (ADITIVO, `API_CONTRACT §MKT.A`) — fecha `YYYY-MM-DD` (zona America/Mexico_City) en la que el
   * SERVIDOR resolvió el precio de ESTA respuesta. Bajo SSR/ISR el HTML cacheado la pinta como «precio al <pricedAsOf>»
   * y alimenta `priceValidUntil` del JSON-LD (§A4/§E3). ⛔ NO es `now()` del cliente. Opcional en el TIPO por
   * resiliencia (un servidor anterior no lo emite) aunque el backend actual lo manda SIEMPRE en la ficha; el frontend
   * cae a la fecha de hoy solo como último recurso honesto. ⛔ NO existe en `SealedGroupSummaryDTO` (rejilla).
   */
  pricedAsOf?: string;
  /**
   * ⭐ v1.96⟨mkt-tienda⟩ (ADITIVO, `API_CONTRACT §MKT.A`) — URL ABSOLUTA de la imagen apta para `og:image` (objetivo
   * ≥1200×630, NO garantizado: hoy es la «large» de pokemontcg.io ~734×1024). `null` ⇒ el frontend OMITE `og:image`
   * (⛔ nunca inventa arte). Opcional en el TIPO por resiliencia. ⛔ NO existe en `SealedGroupSummaryDTO`.
   */
  ogImageUrl?: string | null;
  currency: 'MXN';
}
// v2.1.9 (D2): el DTO de la REJILLA de sellado = `SealedGroupDTO` MENOS `priceBasis`,
// `referenceValue` y TAMBIÉN `priceSource` (de donde `priceBasis` se deriva: dejarlo publicaría la
// misma señal por otro nombre). Misma razón y mismas garantías que `GroupedListingSummaryDTO`.
export interface SealedGroupSummaryDTO {
  representativeItemId: string;
  /** v1.106 (§MKT.H.4, aditivo): `InventoryItem.sealedProductId` del representante; `null` = sin ligar. Solo identidad de medición. */
  sealedProductId: string | null;
  card: CardDTO;
  productName: string;
  imageUrl: string | null;
  sealedSubtype: SealedSubtype | null;
  sealedCondition: SealedCondition;
  availableCount: number;
  /** §M10-IVA.3 — mismo nombre, **con el IVA dentro**. Ver `SealedGroupDTO.fromPriceCents`. */
  fromPriceCents: number;
  /** §M10-IVA.3. Gobierna el rótulo; ⛔ no se supone. */
  ivaIncluded: boolean;
  /** §M10-IVA.3. La TASA. ⛔ NO es `ivaTransferPct`. */
  ivaRatePct: number;
  currency: 'MXN';
}
export interface SealedGroupListResponse {
  data: SealedGroupSummaryDTO[];
  page: number;
  pageSize: number;
  total: number;
}
// Ficha del sellado (GET /catalog/sealed/:inventoryItemId): el grupo + TODAS las piezas disponibles
// del mismo grupo (cada una un ListingDTO, más baratas primero) para elegir cantidad (carrito
// por-pieza). trendEnabled/restockEnabled reflejan los feature-flags (§M10).
export interface SealedGroupDetailResponse {
  group: SealedGroupDTO;
  listings: ListingDTO[];
  trendEnabled: boolean;
  restockEnabled: boolean;
}
// Grupo de la pestaña "Sellado" de la bóveda (GET /vault/sealed y admin). `count` = piezas del
// usuario en bóveda de ese grupo; `ownership` = desglose por titularidad. `marketValue` = valor de
// mercado ACTUAL por pieza (sealedMarketRef); `totalMarketValueMxnCents` = count × ref (null si
// pending → se excluye del total y cuenta en pendingPriceCount).
export interface VaultSealedGroupDTO {
  card: CardDTO;
  productName: string;
  imageUrl: string | null;
  sealedSubtype: SealedSubtype | null;
  sealedCondition: SealedCondition;
  count: number;
  ownership: { pending: number; settled: number };
  marketValue: PriceInfo;
  totalMarketValueMxnCents: number | null;
}
export interface VaultSealedResponse {
  data: VaultSealedGroupDTO[];
  totalValueMxnCents: number;
  pendingPriceCount: number;
  currency: 'MXN';
  // Solo en la vista admin (GET /admin/vaults/:userId/sealed); omitido en la del propio cliente.
  owner?: VaultOwnerRefDTO;
}
// Spreads de venta del sellado (GET/PUT /admin/pricing/sealed-spreads). `spreadPctBySubtype` =
// markup % ARRIBA de mercado por presentación; `fallbackPct` = spread global de respaldo. Semántica
// de pct = markup sobre mercado (como ventas §4.14). Rango [0, 1000].
export interface SealedSpreadsDTO {
  spreadPctBySubtype: Partial<Record<SealedSubtype, number>>;
  fallbackPct: number;
}
// v2.1.9 — REQUEST del PUT. Es un tipo DISTINTO del DTO de respuesta, y la diferencia ES el punto:
// los valores admiten `null` como sentinel de RETIRO. Semántica PARCIAL, tres estados por llave:
//
//   llave AUSENTE    ⇒ no se toca
//   llave con NÚMERO ⇒ se fija
//   llave con `null` ⇒ SE RETIRA (esa presentación vuelve al `fallbackPct`; el GET la omite)
//
// ⚠️ `null` ≠ `0`, y confundirlos es un BUG DE DINERO. `0` es un spread LEGÍTIMO (§SUP-8): «vender
// AL mercado, sin markup». `null` es «no tengo regla propia, usa el global». Un campo que el dueño
// VACÍA en la pantalla viaja como `null` —o no viaja, si no quiso tocarlo—; JAMÁS como `0`, que
// pondría esa presentación a precio de mercado sin margen sin que nadie lo pidiera.
//
// `fallbackPct` NO admite `null` (⇒ 422): es el respaldo del que dependen todas las presentaciones
// sin regla; retirarlo las dejaría en PRICE_PENDING, o sea FUERA de la vitrina. Para «sin markup
// global» el valor correcto es `0`, no la ausencia.
export interface SealedSpreadsUpdateRequest {
  spreadPctBySubtype?: Partial<Record<SealedSubtype, number | null>>;
  fallbackPct?: number;
}

// GET /admin/pricing/card/:cardId — historial de precios por fecha/fuente.
// ✅ SUPUESTO CERRADO (contrato v2.1.7): el shape está NORMADO — `{ data: PriceHistoryEntryDTO[] }`
// con los campos de abajo. Antes el contrato solo decía «historial por fecha/fuente» y backend y
// frontend coincidían por acuerdo TÁCITO, que es la misma condición que produjo B-1; el acuerdo ya
// tenía grieta (backend tipaba `source: string`, aquí `PriceSource`) y el contrato resolvió a favor
// del ENUM. `isManualOverride` viaja aquí a propósito: es superficie `super_admin` de auditoría,
// donde la procedencia ES la pregunta (contrasta con `PriceInfo`, de donde se retiró en v2.1.6).
export interface PriceHistoryEntryDTO {
  capturedDate: string;
  source: PriceSource;
  gradeKey: string;
  productType: ProductType;
  priceMxnCents: number;
  isManualOverride: boolean;
}

// POST /admin/catalog/unify-rarities → backfill LOCAL de `Card.rarityCanonical` (§19.5 / BACKEND_NOTES
// §0-ter). Money-safe: NUNCA llama a pokemontcg.io/TCGCSV, no toca precios ni reglas; solo re-normaliza
// la rareza canónica del catálogo para colapsar duplicados/variantes de escritura en el editor de reglas.
// `unmapped` = rarezas crudas sin entrada en el catálogo canónico (el operador ve cuáles añadir).
export interface UnifyRaritiesUnmappedEntry {
  raw: string;
  canonical: string;
  count: number;
}
export interface UnifyRaritiesResponse {
  ok: true;
  cardsProcessed: number;
  cardsUpdated: number;
  distinctCanonical: number;
  unmapped: UnifyRaritiesUnmappedEntry[];
}

// GET /admin/catalog/remote-sets: sets remotos de pokemontcg.io con estado local.
export interface RemoteSetDTO {
  id: string;
  name: string;
  series?: string;
  releaseDate?: string;
  printedTotal?: number;
  imported: boolean;
  cardCount: number;
  /** §AUTO-ENLACE 4b: UUID local del set (null = aún sin importar). Ausente en backends previos. */
  localSetId?: string | null;
  groupUsed?: { groupId: number; name: string | null; via: string } | null;
  reason?: string | null;
  availableAgainAt?: string | null;
  nextAttemptAt?: string | null;
}

// POST /admin/catalog/sync — §M2-CS.0/§M2-CS.1.
// ⚠️ `setsQueued` NO es «cuántos toqué»: el contrato lo conserva por compatibilidad y vale
// exactamente lo mismo que `setsWritten`, que es el ÚNICO nombre canónico de ese hecho. Un
// veredicto se calcula con `setsWritten` (§DESIGN_SYSTEM §32.4), nunca con `setsQueued`.
export interface CatalogSyncResponse {
  jobId: string;
  /** @deprecated eco de `setsWritten`; no abre la frase de un aviso (§32.4 H3). */
  setsQueued: number;
  /** ⭐ sets en los que ESTA corrida escribió algo (≥1 escritura real). «Cuántos toqué». */
  setsWritten: number;
  /** desglose de `setsWritten` — sets que NO tenían cartas y ahora sí. */
  setsImported: number;
  /** desglose de `setsWritten` — sets que YA tenían cartas y se re-escribieron. */
  setsRefreshed: number;
  /** sets intentados, sin error y sin escribir nada (cero MEDIDO). */
  setsNoop: number;
  /** cartas escritas por ESTA corrida (≠ cartas que existen en los sets). */
  cardsUpserted: number;
  mode: 'single' | 'from_date';
  /** ids de sets omitidos por estar ya importados desde TCGCSV (no se pisan). Ausente en backends previos. */
  shadowed?: string[];
  /** §AUTO-ENLACE 4b: UUID local del set tras `sync {setId}`. Ausente en backends previos. */
  localSetId?: string | null;
}

// POST /admin/catalog/backfill — ⛔ **RETIRADO de la UI** (`DESIGN_SYSTEM §32.1`, «backfill
// nunca»). El endpoint sigue vivo en backend, pero **ninguna pantalla lo llama**: era un lote **a
// ciegas** (el dueño no elegía qué entraba ni sabía qué había entrado). Lo reemplaza «Sincronizar
// este set» sobre una fila NO importada: un lote opaco por una elección visible.
// El tipo se conserva como espejo del contrato, sin consumidor en `frontend/src/lib/api.ts`.
export interface CatalogBackfillResponse {
  imported: { id: string; name: string; releaseDate?: string; cardCount: number }[];
  newBoundary: string;
  remaining: number;
}

// POST /admin/catalog/sync-all (v1.3 — puede no existir aún en backend; se usa condicional).
// v1.66/§M2-CS.4: el barrido HONRA el corte de catálogo y hace ECO de la selección que lo rigió
// (`fromReleaseDate` + lo que quedó fuera). ⛔ Ninguna de esas tres es una cifra de escritura y
// ninguna puede abrir la frase de un aviso (§32.4 H3): describen la SELECCIÓN, no el trabajo.
export interface CatalogSyncAllResponse {
  jobId: string;
  /**
   * Sets encolados por ESTA llamada. ⚠️ `0` es AMBIGUO: significa «no había nada que encolar»
   * y también «se rechazó la corrida porque ya había un barrido en curso». Por eso no basta
   * para emitir `SIN CAMBIOS`: se cruza con `remaining` (y si sigue sin poder demostrarse,
   * el veredicto honesto es `NO SE SABE`, §32.4).
   */
  setsQueued: number;
  /** sets remotos aún sin importar que NO se encolaron en esta llamada. */
  remaining: number;
  /**
   * Corte de catálogo VIGENTE que rigió esta corrida (`yyyy/MM/dd`), §M2-CS.4. El contrato lo
   * declara presente en el `202`; la pantalla igual lo trata como pintable-o-«—» (H4), porque un
   * despliegue anterior a v1.66 no lo manda y un `undefined` impreso sería peor que un «—».
   */
  fromReleaseDate: string;
  /** sets remotos descartados por ser anteriores al corte (SELECCIÓN, no escritura). */
  setsSkippedOutOfRange: number;
  /**
   * ⭐ sets remotos **sin `releaseDate`**: no entran en la corrida, **pero se cuentan** (§M2-CS.4).
   * Es la mitad que faltaba de la decisión «nunca excluido en silencio»: sin este campo la pantalla
   * no puede decir que quedaron fuera, y omitir también miente (H4).
   * ⚠ Mismo trato que `fromReleaseDate`: el contrato lo declara presente en el `202`, pero un
   * despliegue anterior a v1.66 no lo manda ⇒ se pinta **«—»** cuando no viaja, ⛔ **jamás `0`**
   * (un cero afirma que se contó y salió cero).
   */
  setsSkippedUnknownDate: number;
}

// POST /admin/catalog/refresh-variants — refresca variantes + precios de UN set existente usando
// SOLO TCGCSV (sin pokemontcg.io). No re-importa cartas: opera sobre las cartas ya en BD. Es
// SÍNCRONO y devuelve un resumen del trabajo (no un job encolado), de modo que una caída de
// pokemontcg.io no bloquee arreglar el "fantasma" (variantes/precios faltantes) de un set importado.
// Errores: SET_NOT_IMPORTED (el set no está en BD) · UPSTREAM_ERROR (502, TCGCSV no disponible).
export interface RefreshVariantsResponse {
  ok: boolean;
  setId: string;
  /**
   * ⭐ D2 — cartas que ESTA corrida TOCÓ (`Card` con `CardProduct` upserteado), tal como las contó
   * el resolver. **`null` = no se pudo saber ⇒ la pantalla pinta «—»** (§32.4 H4), jamás `0` de
   * relleno. ⛔ NO es el total del set: ése viaja aparte en `cardsInSet` y es contexto (H3).
   * *Era el bug: un set de 191 cartas del que no se resolvió nada reportaba «191 cartas
   * procesadas · 0 precios», en verde.*
   */
  cardsProcessed: number | null;
  /** Universo local del set (cuántas cartas HAY). Contexto: nunca abre la frase de un aviso (H3). */
  cardsInSet: number;
  /** productos de carta (variantes/acabados) insertados o actualizados desde TCGCSV. */
  cardProductsUpserted: number;
  /** precios de referencia insertados o actualizados desde TCGCSV. */
  pricesUpserted: number;
  /** productos que quedaron SIN precio (TCGCSV no lo trajo) → siguen en la cola de pendientes. */
  pending: number;
  /** false = TCGCSV no respondió de forma completa durante el refresh (resultado parcial honesto). */
  tcgcsvReachable: boolean;
}

// POST /admin/catalog/refresh-variants-all — BATCH de refresh-variants (SOLO TCGCSV) sobre TODOS los
// sets ya importados. Corre el mismo trabajo que refresh-variants por-set (variantes/acabados +
// precios desde TCGCSV, SIN re-importar cartas y SIN pokemontcg.io) sobre el catálogo completo. Es
// ASÍNCRONO (fire-and-forget): el POST responde 202 y SOLO arranca el barrido. Body { force? }. El
// progreso y el RESUMEN se leen aparte por GET /admin/catalog/refresh-variants-status (poll).
export interface RefreshVariantsAllResponse {
  /** id del job del barrido arrancado. */
  jobId: string;
  /** sets encolados en el barrido (todos los importados). */
  setsQueued: number;
  /** sets que quedan por procesar (típicamente 0 al encolar todo de una). */
  remaining: number;
}

// Un set que falla (p. ej. UPSTREAM_ERROR de TCGCSV) NO tumba a los demás: sale en `failures`.
export interface RefreshVariantsAllFailure {
  /** id del set que falló. */
  setId: string;
  /**
   * Código de la `BusinessException` que lanzó (p. ej. UPSTREAM_ERROR, SET_NOT_IMPORTED), o
   * **`null`** si el fallo no traía ninguno (§M2-CS.0). ⛔ El backend NO inventa un `"UNKNOWN"`
   * de relleno y la pantalla tampoco: sin código se pinta solo el mensaje.
   */
  code: string | null;
  /** mensaje legible del fallo (para pintarlo tal cual). */
  message: string;
}

// Resumen AGREGADO del batch (dentro del status, presente al terminar). Money-safe: `pending` y
// `failures` reflejan honestamente lo que TCGCSV no trajo / los sets que fallaron.
export interface RefreshVariantsSummary {
  /** sets ENCOLADOS en el barrido. Contexto: nunca abre la frase de un aviso (§32.4 H3). */
  setsTotal: number;
  /** ⭐ sets en los que la corrida escribió algo (≥1 escritura real). «Cuántos toqué» (§M2-CS.0). */
  setsWritten: number;
  /** sets intentados, sin error y **sin escribir nada** — el set que no empareja con TCGCSV. */
  setsNoop: number;
  /**
   * ⛔ **DEPRECADO, significado CONGELADO** (§M2-CS.2): `setsOk === setsWritten + setsNoop`, es
   * decir «sets que no lanzaron excepción» — incluye los que corrieron sin escribir ni un precio.
   * Era D2 a escala de barrido. ⛔ **Ningún consumidor puede usarlo para un veredicto**; el
   * veredicto se calcula con `setsWritten`/`setsNoop`/`setsFailed`. Se retira del shape en la rev
   * siguiente, cuando frontend confirme cero consumidores.
   *
   * @deprecated usa `setsWritten` (§M2-CS.2).
   */
  setsOk: number;
  /** sets que fallaron (detalle en `failures`). */
  setsFailed: number;
  /** productos de carta (variantes/acabados) insertados o actualizados desde TCGCSV (agregado). */
  cardProductsUpserted: number;
  /** precios de referencia insertados o actualizados desde TCGCSV (agregado). */
  pricesUpserted: number;
  /** productos que quedaron SIN precio (TCGCSV no lo trajo) → siguen en la cola de pendientes (agregado). */
  pending: number;
  /** sets que fallaron, con su motivo legible (lista honesta; vacía = todos OK). */
  failures: RefreshVariantsAllFailure[];
}

// GET /admin/catalog/refresh-variants-status — progreso + resumen del batch refresh-variants-all en
// curso (o del último). Endpoint STATUS PROPIO del batch (NO el `sync-status` de sync-all). Se POLLEA
// desde M2 hasta `running=false`; al terminar trae el `summary` agregado. `summary` = null mientras no
// haya terminado ningún batch (o corre uno sin resultado aún).
export interface RefreshVariantsStatusResponse {
  running: boolean;
  jobId: string | null;
  /** sets a procesar en el barrido actual/último. */
  total: number;
  /** sets ya procesados (éxito o fallo) → barra de progreso done/total. */
  done: number;
  startedAt: string | null;
  finishedAt: string | null;
  /** resumen agregado del último barrido terminado (null si aún no hay). */
  summary: RefreshVariantsSummary | null;
}

// GET /admin/catalog/sync-status — progreso del barrido `sync-all` en curso (o del último).
// Estado en memoria del proceso (no persistido); para POLLING desde M2 sin llamar a pokemontcg.io.
export interface CatalogSyncStatusResponse {
  running: boolean;
  jobId: string | null;
  /** sets encolados en el barrido actual/último. */
  total: number;
  /** sets ya procesados (éxito o fallo) → barra de progreso done/total. */
  done: number;
  startedAt: string | null;
  finishedAt: string | null;
  /**
   * Resumen del barrido (§M2-CS.1). **`null` = «no lo medí»** (sin barrido aún, o el proceso se
   * reinició y perdió el estado, DEV-1) ⇒ veredicto `NO SE SABE` + «—» (§32.4). ⛔ Nunca un
   * summary en ceros de relleno: un objeto lleno de `0` afirma que se contó.
   */
  summary: CatalogSyncSummary | null;
  /** §AUTO (contrato §6, aditivo): último éxito del catálogo (ISO) o `null` si no hay registro. Ausente en backends previos. */
  lastSuccessAt?: string | null;
  /** §AUTO: quién disparó ese éxito: el job diario o un admin. */
  lastTrigger?: 'job' | 'admin' | null;
  /** §AUTO: intento del job (1..6, backoff exponencial); >1 = reintento. */
  attempt?: number | null;
  /** §MOTOR-CARTAS B11 (aditivo): colecciones que no han entrado. Vacío/ausente = ninguna. */
  expansionsPending?: Array<{
    groupId: number;
    name: string;
    /** `too_few_cards|quarantined|error|cap|no_floor`; un motivo desconocido se pinta genérico. */
    reason: string;
    releasedOn: string;
    days: number;
    alertedAt: string | null;
  }>;
  /** §PRECIO-SIN-ENLACE (aditivo): cartas sin enlace a su producto de precio. Ausente = 0 cartas. */
  unlinkedPrice?: UnlinkedPriceReport;
  /** §ACABADO-CORRIGE.6 (aditivo): último barrido de acabados. Ausente = servidor anterior. */
  finishSweep?: FinishSweepReport | null;
  /** §IMAGENES-REPARA (aditivo): última reparación de imágenes. `null`/ausente = nunca corrió. */
  imageRepair?: ImageRepairStatus | null;
  /** §AUTO-ENLACE §8c: resumen del job diario (idéntico a `link-exceptions.summary`). `summary` es del barrido. */
  autoLink?: Record<string, unknown> | null;
}

/** §PRECIO-SIN-ENLACE: solo sets con `unlinked > 0`, orden desc, máx. 100. `null` = no medido. */
export interface UnlinkedPriceSet {
  setId: string;
  name: string;
  unlinked: number;
  total: number;
  collisions: number | null;
  omittedProducts: number | null;
  conflicts?: number | null;
  /** §AUTO-ENLACE fase 1: grupo de precios usado y motivo (solo lectura; `name` puede ser null). */
  groupUsed?: { groupId: number; name: string | null; via: string } | null;
  reason?: string | null;
}
export interface UnlinkedPriceReport {
  totalCards: number;
  sets: UnlinkedPriceSet[];
  /** Sets que no se pueden ligar (sin grupo de precios o fuente distinta): se muestran aparte, sin botón. */
  notLinkable?: {
    totalCards: number;
    sets: Array<{
      setId: string; name: string; unlinked: number; reason: 'no_group' | 'tcgcsv_source';
      /** Motivo del contrato §2 (`group_none|promo_route|tcgcsv_source`); lectura tolerante. */
      exceptionReason?: string | null;
      groupUsed?: { groupId: number; name: string | null; via: string } | null;
    }>;
  } | null;
}

/**
 * Resumen agregado del barrido `sync-all` (§M2-CS.1). Adopta el REPARTO canónico de §M2-CS.0
 * (`setsTotal`/`setsWritten`/`setsNoop`/`setsFailed`/`failures`), igual que su hermano de
 * variantes, y añade sus cifras de escritura propias: **cartas**.
 *
 * ⭐⭐ **No lleva ninguna cifra de precios, y es deliberado** (§M2-CS.1): desde v1.14 este barrido
 * no escribe ni un precio, así que emitir `pricesWritten: 0` sería un cero cierto y engañoso.
 * ⇒ La acción «Importar sets nuevos» **no puede prometer precios escritos**.
 */
export interface CatalogSyncSummary {
  /** sets ENCOLADOS. Contexto: nunca abre la frase de un aviso (H3). */
  setsTotal: number;
  /** ⭐ sets en los que la corrida escribió algo. «Cuántos toqué». */
  setsWritten: number;
  /** desglose de `setsWritten` — set que NO tenía cartas y ahora sí (`I-CS5`). */
  setsImported: number;
  /** desglose de `setsWritten` — set que YA tenía cartas y se re-escribió (`I-CS5`). */
  setsRefreshed: number;
  /** sets intentados, sin error y sin escribir nada (cero MEDIDO). */
  setsNoop: number;
  /** sets cuyo intento lanzó (detalle en `failures`). */
  setsFailed: number;
  /** cartas escritas por ESTA corrida (≠ cartas que existen en los sets). */
  cardsUpserted: number;
  /**
   * SELECCIÓN — corte VIGENTE que rigió esta corrida (`yyyy/MM/dd`), §M2-CS.4/§M2-CS.1.
   * ⚠ Éste es el registro **canónico** de la selección: el `202` de `sync-all` la hace **eco** al
   * arrancar y este `summary` la guarda al terminar (un solo cálculo, dos momentos).
   * ⛔ No es cifra de escritura: no puede abrir la frase de un aviso (H3).
   */
  fromReleaseDate: string;
  /** SELECCIÓN — remotos descartados por el corte. ⛔ No entra en `setsTotal` (nunca se encolaron). */
  setsSkippedOutOfRange: number;
  /** SELECCIÓN — remotos **sin `releaseDate`**: no entran, pero **se cuentan** (§M2-CS.4). */
  setsSkippedUnknownDate: number;
  /** un renglón por set fallido; `code: null` si el fallo no traía código (§M2-CS.0). */
  failures: RefreshVariantsAllFailure[];
  /** §PROMOS-MASTERSET (contrato §5): promos que el barrido trae siempre. Ausente en backends previos. */
  promos?: CatalogSyncPromos;
}

export type PromoSetStatus = 'created' | 'updated' | 'unchanged' | 'missing_remote' | 'error';
export type PromoTcgcsvStatus =
  | 'imported'
  | 'updated'
  | 'covered'
  | 'busy'
  | 'skipped_needs_super_admin'
  | 'quarantined'
  | 'error';
/** §AUTO_CATALOGO §B: `k` = `high` correctos del backtest (abre con k>=30 en >=2 expansiones y f=0), `f` = falsos `high`, `n` = evaluables (no abre). */
export interface PromoGateDTO {
  open: boolean;
  n: number;
  k: number;
  f: number;
  expansions: number;
}
export interface CatalogSyncPromos {
  sets: { setId: string; status: PromoSetStatus }[];
  tcgcsv: {
    groupId: number | string;
    status: PromoTcgcsvStatus;
    created: number;
    updated: number;
    errorCode?: string;
    /** §AUTO: `seed` = semilla `TCGCSV_IMPORTABLE_GROUPS`; `discovered` = descubierto por evaluación. */
    source?: 'seed' | 'discovered';
  }[];
  /** §AUTO: resumen del descubrimiento de grupos TCGCSV. Ausente en backends previos. */
  discovery?: { scanned: number; eligible: number; quarantined: number; ignored: number };
  /** §AUTO: liga promo→expansión inferida. Ausente en backends previos. */
  links?: { high: number; low: number; none: number; changed: number };
  /** §AUTO: compuerta Black Star automática (backtest ciego). */
  gate?: PromoGateDTO;
}

/** `GET /admin/catalog/remote-sets`: `degraded:true` = pokemontcg.io no respondió ⇒ solo sets locales. */
export interface RemoteSetsResponse {
  data: RemoteSetDTO[];
  degraded?: boolean;
  source?: 'remote' | 'local';
}

// GET /admin/pricing/sync-status — progreso del barrido MASIVO de precios (price-ingest) en curso
// (o del último). Estado en memoria del proceso (no persistido); para POLLING desde M2 sin llamar
// al proveedor. Calca CatalogSyncStatusResponse con campos extra del presupuesto diario del
// proveedor de paga (v1.14-price-ingest / N-11).
export interface PriceSyncStatusResponse {
  running: boolean;
  jobId: string | null;
  /** sets a procesar en el barrido actual/último. */
  total: number;
  /** sets ya intentados (éxito o fallo) → barra de progreso done/total. */
  done: number;
  startedAt: string | null;
  finishedAt: string | null;
  lastError: string | null;
  /** presupuesto diario restante del proveedor de paga (null = sin límite/no aplica). */
  dailyRemaining: number | null;
  /** true = pausado por límite diario del proveedor (429 daily); retoma a las 00:00 UTC. */
  dailyLimited: boolean;
  /** sets pendientes si el barrido se pausó por límite diario. */
  pending: number;
  /** proveedor activo del barrido ('pokemonpricetracker' | 'pokemontcg_io'), o null. */
  provider: string | null;
}

// ---- M6: Usuarios / KYC (contrato §M6) ----
// v1.3.1: `deleted` = cuenta soft-deleted/anonimizada (no puede iniciar sesión).
export type AdminUserStatus = 'active' | 'blocked' | 'deleted';

export interface AdminUserSummaryDTO {
  id: string;
  /** ⭐ v1.80.9 (§M6-U.7): clave SIEMPRE presente; `null` en el equipo sin correo. Se pinta `email ?? username`. */
  email: string | null;
  /** ⭐ v1.80.9: `null` en clientes y en el equipo con correo. */
  username: string | null;
  /**
   * ⭐ v1.80.9 (§M6-U.7): fin del candado por intentos (ISO = ahora + PTTL del almacén); `null` sin
   * candado **o** si el almacén no contestó (entonces el listado trae `lockState:'unavailable'`).
   */
  lockedUntil: string | null;
  name: string;
  role: Role;
  status: AdminUserStatus;
  createdAt: string;
  /**
   * MOCK: pendiente de contrato — **petición A5** (`DESIGN_SYSTEM §34.15`): `kycStatus` en
   * `AdminUserSummaryDTO` y filtro `GET /admin/users?kycStatus=`. Sin esto **nadie se entera de
   * que hay una INE esperando** salvo que abra la ficha por otro motivo (§34.10). Se declara
   * OPCIONAL a propósito: con backend real que aún no lo emita, la columna pinta «—» y el filtro
   * no miente — no se deriva de ningún otro campo.
   */
  kycStatus?: KycStatus;
  /**
   * 🔒 v1.80.12.10 (§19.30.3): la cuenta del dueño. Un no dueño no ve «Restablecer», «Bloquear» ni «Borrar» en su fila;
   * el propio dueño no ve «Bloquear» ni «Borrar» (§19.30.2 (b)). Solo para mostrar; autoriza el servidor
   * (`403 OWNER_ACCOUNT_PROTECTED`). Opcional: servidor anterior.
   */
  isOwner?: boolean;
}

/**
 * ⭐ v1.80.9 (§M6-U.7): `GET /admin/users` gana `lockState` a nivel raíz. `'unavailable'` ⇒ el
 * almacén de candados no contestó: todas las filas traen `lockedUntil: null` y el front NO afirma
 * «sin candado» (aviso discreto, DESIGN_SYSTEM §42.5.4).
 */
export type AdminUsersLockState = 'ok' | 'unavailable';
export interface AdminUsersListResponse extends Paginated<AdminUserSummaryDTO> {
  lockState: AdminUsersLockState;
}

// POST /admin/users/:id/reset-password → contraseña temporal UNA sola vez (v1.3.1).
export interface ResetPasswordResponse {
  userId: string;
  tempPassword: string;
  mustChangePassword: boolean;
}

// DELETE /admin/users/:id → hard (borrado total) | soft (anonimizado, conserva historial).
export interface DeleteUserResponse {
  userId: string;
  mode: 'hard' | 'soft';
}

// KYC en la ficha 360°: CLABE/RFC ENMASCARADOS incluso para super_admin (contrato §M6/§3.4).
export interface AdminKycProfileDTO {
  kycStatus: KycStatus;
  clabeMasked?: string;
  rfcMasked?: string;
  ineOnFile: boolean;
  /** ⭐ v1.69 (§M6-K.4): presente SOLO si `kycStatus === 'rejected'`. El motivo que lee el cliente. */
  rejectionReason?: string;
  /** ⭐ v1.69: sello de la decisión (también del rechazo). */
  reviewedAt?: string;
  /** ⭐ v1.69: id del actor. ⛔ NO SE PINTA (es un id; §34.2 regla 8 · la bitácora contesta «quién»). */
  reviewedBy?: string;
  verifiedAt?: string;
  /** ⛔ id: no se pinta (ídem `reviewedBy`). */
  verifiedBy?: string;
  capPerMonthCents?: number;
}
// ⛔ v1.59 (D47): `capPerRequestCents` se retiró de los DOS DTOs de admin (override inerte).
// ⛔ v1.69 (§M6-K.8): `ineFrontKey`/`ineBackKey` NUNCA salen del servidor — el presigned GET lo
// resuelve `GET /admin/users/:id/kyc/ine-links` desde el `:id`.

/**
 * ⭐ v1.69 (§M6-K.3) — ref de envío para el cotejo identidad ↔ destino. LISTA BLANCA sobre
 * `ShipmentRequest.addressSnapshot`: ⛔ el snapshot entero NO viaja (calle, interior, teléfono y
 * CP no aportan a «¿a nombre de quién salen sus paquetes?»). `recipientName: null` = envío
 * anterior a M-52; ⛔ NO se deriva de `User.name` (sería inventar el dato que el cotejo comprueba).
 */
export interface AdminShipmentRecipientRef {
  shipmentId: string;
  recipientName: string | null;
  city: string;
  state: string;
  createdAt: string;
}

/**
 * ⭐ v1.69 (§M6-K.2) — respuesta de `GET /admin/users/:id/kyc/ine-links` (super_admin).
 * ⛔ NUNCA lleva object keys. Las URLs son **credenciales portadoras** de vida corta (120 s, el
 * servidor clampa a ≤ 300): no se cachean, no se persisten, no se ponen en el `href` de un enlace.
 */
export interface AdminIneLinksDTO {
  userId: string;
  front: { url: string; expiresAt: string };
  back: { url: string; expiresAt: string };
  expiresInSeconds: number;
}

export interface AdminBillingProfileDTO {
  rfcMasked?: string;
  razonSocial?: string;
  regimenFiscal?: string;
  usoCfdi?: string;
  postalCode?: string;
  email?: string;
}

export interface AdminUserSellRequestRef {
  id: string;
  status: SellRequestStatus;
  quotedTotalCents: number;
  createdAt: string;
}

export interface AdminUserDisputeRef {
  id: string;
  status: DisputeStatus;
  type?: DisputeType;
  createdAt: string;
}

// v1.8-ronda-c (BE-10): la proyección de la pestaña "Bóveda" de la ficha 360° se enriquece
// con `productType`, `finish` y `referenceValue` (mismo PriceInfo que HoldingDTO §3, valuación
// por-acabado `getReference`). Proyección — NO migra. Ver API_CONTRACT §M6 nota BE-10 y §11.
export interface AdminUserOwnedItemRef {
  inventoryItemId: string;
  folio: string;
  card: CardDTO;
  productType: ProductType;
  // v1.6-finish: acabado de la copia física; el referenceValue es el de ESE acabado. graded/sealed → "normal".
  finish: Finish;
  ownershipStatus: OwnershipStatus;
  // v1.8-ronda-c: valor de referencia (mercado) del acabado; status="pending" si sin precio del día.
  referenceValue: PriceInfo;
}

// GET /admin/users/:id — ficha 360°. billingProfile = null para vault_operator
// (proyección reducida SEC-A4: sin RFC/INE/billing).
export interface AdminUserDetailDTO extends AdminUserSummaryDTO {
  /**
   * ⭐ v1.80.9.1 A-1 (§M6-U.7): en la RAÍZ de la ficha, en los DOS DTOs (`AdminUserDetailDTO` y
   * `AdminUserDetailOperatorDTO`), con la misma regla que el listado. `'unavailable'` ⇒
   * `lockedUntil: null` y el front pinta el aviso discreto, no «sin candado».
   */
  lockState: AdminUsersLockState;
  locale?: Locale;
  authProvider?: AuthProvider;
  phone?: string;
  /** §CELULAR: `true` si el celular falta o no es válido (derivado en el servidor). */
  phoneRequired?: boolean;
  /** §NOMBRE-APELLIDO (NA-10): en los DOS DTOs; `null` ⇒ la ficha dice «Pendiente: el cliente lo completará al entrar». */
  firstName?: string | null;
  lastName?: string | null;
  nameRequired?: boolean;
  /**
   * ⭐ v1.69 (§M6-K.3): de dónde salió `name`. Va en los DOS DTOs (también el de operador).
   * Con `'derived'` el nombre lo FABRICÓ el sistema con el correo (P-73) y **no sirve para
   * cotejar** contra una INE: la pantalla de revisión lo dice con un aviso duro.
   */
  nameSource?: NameSource;
  /** ⭐ v1.69 (§M6-K.3): últimos 5 destinatarios de sus envíos. SOLO `super_admin`. */
  recentShipmentRecipients?: AdminShipmentRecipientRef[];
  kycProfile?: AdminKycProfileDTO | null;
  billingProfile?: AdminBillingProfileDTO | null;
  addresses?: AddressDTO[];
  orders?: OrderSummaryDTO[];
  sellRequests?: AdminUserSellRequestRef[];
  disputes?: AdminUserDisputeRef[];
  ownedItems?: AdminUserOwnedItemRef[];
}

// POST /admin/users → alta de usuario por rol desde admin (v1.7-admin-users, super_admin).
// `user` = shape público (sin passwordHash). `tempPassword` SOLO si el backend la autogeneró
// (password omitida); `mustChangePassword=true` SOLO cuando fue autogenerada (patrón reset M-15).
export interface AdminCreatedUserDTO {
  user: {
    id: string;
    /** ⭐ v1.80.9 (§M6-U.6): `null` en el alta de equipo. */
    email: string | null;
    /** ⭐ v1.80.9: el usuario canónico guardado (minúsculas) en el alta de equipo; `null` en cliente. */
    username: string | null;
    name: string;
    role: Role;
    locale: Locale;
    status: AdminUserStatus;
    emailVerified: boolean;
    authProvider: AuthProvider;
    createdAt: string;
  };
  tempPassword?: string;
  mustChangePassword: boolean;
}

// GET /admin/users/:id/audit → traza de AuditLog de/sobre el usuario (v1.7-admin-users).
// Superset de AuditLogDTO: `ip?` SOLO se puebla para super_admin (vault_operator lo recibe
// omitido). NUNCA incluye before/after (posible PII/estado sensible; §M6/ARCHITECTURE §3.2).
export interface UserAuditEntryDTO {
  id: string;
  // Eventos del sistema (p. ej. `auth.password_lock` desde el login): los dos son null a la vez
  // (contrato, errata 2026-10-04). El front pinta «—».
  actorUserId: string | null;
  actorRole: Role | null;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  ip?: string;
}

// ---- M10: Config (diales) y bitácora (contrato §M10) ----
export interface SettingsDTO {
  /** §CREDITO-TIENDA §5 (M10): ausentes ⇒ servidor anterior (la sección lo dice). */
  storeCreditEnabled?: OnOff;
  storeCreditBonusPct?: number;
  storeCreditScope?: StoreCreditScope[];
  /** §IDS.7 (v1.116⟨ids⟩): dial `spanish_market_pct` (seed 75, entero [1, 200]). Opcional: servidor anterior a §IDS. */
  spanishMarketPct?: number;
  /** Desde v1.109 gobierna SOLO el retiro desde bóveda (§M10, §4-G.12 punto 3); ⛔ el envío directo no lo lee. */
  shippingFeeCents: number;
  /*
   * 💰 v1.109 (§4-G.12 punto 3): los tres diales del envío directo. Opcionales por tolerancia a un servidor
   * anterior; M10 («Envío a domicilio») no pinta la sección como si existieran.
   *  - LOS TRES CON IVA INCLUIDO: el importe final que ve el cliente (decisión del dueño 2026-10-24, `HECHOS.md`
   *    «envío v2 con IVA incluido»; el texto de v1.109 decía `F` neto en los dos primeros: corrección pedida al
   *    arquitecto). `directShipCardsFeeCents` (default 10000) y `directShipSealedFeeCents` (default 17500): entero
   *    ≥ 0. `directShipFreeFromCents` (default 400000): se compara con el subtotal; 1..MAX_CENTS.
   */
  directShipCardsFeeCents?: number;
  directShipSealedFeeCents?: number;
  directShipFreeFromCents?: number;
  /**
   * §ENV3 (`super_admin`; `PUT /admin/settings`, validación del servidor): `shipV3Enabled` `'on'|'off'` (apagado ⇒ regla fija
   * de arriba); `shipSkydropxMaxPerMin` entero 1..600 (tope global de llamadas vivas a Skydropx); `shipCacheTtlS` entero
   * 60..86400 (vigencia de la caché de cotizaciones). Opcionales por tolerancia a un servidor anterior.
   */
  shipV3Enabled?: 'on' | 'off';
  /** §PEDIDOS-FALLIDOS §6 (PF-14): `order_recovery_email_enabled`; default ON si no hay fila. */
  orderRecoveryEmailEnabled?: boolean;
  shipSkydropxMaxPerMin?: number;
  shipCacheTtlS?: number;
  aportacionPct: number;
  ivaPct: number;
  /*
   * ⭐⭐ **`ivaTransferPct` NO ESTÁ AQUÍ, Y SU AUSENCIA ES NORMATIVA** (contrato v1.75,
   * `N-IVA9-2`, candado `IVA-8(f)`).
   *
   * Hasta v1.74 el contrato decía que el dial entraba en este `GET` como READ-ONLY. **Era falso**:
   * la clave nunca estuvo en `SETTING_DTO_MAP` del backend y un e2e vigente asertaba su ausencia.
   * El arquitecto cedió y **la fila «Lectura» de §M10-IVA.1 se retiró**; este tipo es el reflejo
   * de esa cesión.
   *
   * ⛔ **No se vuelve a declarar «solo lectura».** La llave en el DTO significa que la clave entró
   * en `SETTING_DTO_MAP`, **y ese mapa gobierna también el `PUT`**: verla en el `GET` es la señal
   * temprana de que el `422 VALIDATION_ERROR` de `IVA-8(b)` está a un `if` de caerse.
   *
   * **Su única superficie de lectura es `GET /admin/settings/iva-transfer`** (`IvaTransferStateDTO`)
   * y su única puerta de escritura `PUT /admin/settings/iva-transfer`, con acuse en pesos.
   */
  salesMarkupPct: number;
  stripeFeePct: number;
  stripeFeeFixedCents: number;
  buylistCapPerRequestCents: number;
  buylistCapPerMonthCents: number;
  ineThresholdCents: number;
  repoCapPerCardCents: number;
  /*
   * v1.51 (M-46) · §E2E-ADM.3 (F-9): los DIEZ diales del ciclo de adquisición del buylist (§M10, tabla «DIEZ diales»).
   * Opcionales por tolerancia a un backend anterior; la pantalla (M10 «Ciclo de venta») los pinta si vienen.
   */
  buylistOfferIssueDeadlineBusinessDays?: number;
  buylistOfferAcceptDeadlineBusinessDays?: number;
  buylistShipDeadlineBusinessDays?: number;
  buylistMinimumRequestCents?: number;
  buylistShippingFeeCents?: number;
  buylistMinimumOfferNetCents?: number;
  buylistOperatorOfferCapCents?: number;
  buylistShipmentConfirmAlertBusinessDays?: number;
  buylistOfferReissueAlertCount?: number;
  buylistVariantPositionCap?: number;
  /** 💰 rev BSD-1 (§BSD.9): días NATURALES sin guía hasta el cierre de una `aceptada` (1..60, default 7). Aplica a las en curso. */
  buylistGuideCloseCalendarDays?: number;
  /** 💰 rev BSD-1 (§BSD.9): días naturales antes del cierre para AG-23 y `guideDueSoon` (0..30, default 2; 0 = sin aviso). */
  buylistGuideWarnDaysBeforeClose?: number;
  /** §BUYLIST-PERSONA criterio 12: días naturales para entregar en persona (3..30, default 7). Dial del DUEÑO (403 OWNER_ONLY_SETTING). */
  buylistPersonaDeadlineDays?: number;
  /**
   * 💰 §AC.11 (aditivos): diales `energy_bundle_price_cents` (1..100_000, default 2000) y
   * `accessory_suggestion_count` (0..6, default 3). El nombre camelCase sigue la convención de `SETTING_DTO_MAP`
   * (§AC.11 no lo enumera: solicitud al arquitecto en FRONTEND_NOTES §107). Opcionales: servidor anterior a M-73.
   */
  energyBundlePriceCents?: number;
  accessorySuggestionCount?: number;
  fxBufferPct: number;
  fxManualOverrideRate?: number;
  pricingProviderRaw: string;
  pricingProviderGraded: string;
  pricingProviderSealed: string;
  /**
   * v1.14-price-ingest: proveedor de la ingesta MASIVA de precios (dial `price_provider`,
   * editable sin redeploy). Opcional: el backend lo puede omitir hasta el seed. Ver §M10.
   */
  priceProvider?: PriceProvider;
  /** §PISO-COSTO PC-38: dial `cost_floor_mode` (`off|shadow|on`, def. `shadow`; solo dueño). Opcional: servidor anterior. */
  costFloorMode?: 'off' | 'shadow' | 'on';
  /** §PRECIO-EVIDENCIA PE-15: dial `price_evidence_mode` (`off|shadow|on`; solo dueño). Opcional: servidor anterior. */
  priceEvidenceMode?: 'off' | 'shadow' | 'on';
  /** §PRECIO-EVIDENCIA PE-7/PE-15: dial `thin_market_sell_policy` (`listado|alto`, def. `listado`; solo dueño). */
  thinMarketSellPolicy?: 'listado' | 'alto';
  catalogSyncFromDate: string;
  /**
   * v1.51-one-dial (§M10, M-48 —era `M-46`, v1.54(1)): **EL** —y único— interruptor del «gancho de grading»
   * (`grading_hook_enabled`, enum `on | off`, **seed `off` fail-closed**).
   *
   * **Gobierna las DOS cosas** (ARCHITECTURE §4.38r):
   *  - **Exhibición**: con `off`, `GET /catalog/cards*` no emite `gradingHighlight` ni
   *    `gradedEstimates`, y `?gradingHighlight=true` devuelve `{ data: [], total: 0 }`.
   *  - **Obtención**: con `off`, el ingest de fase 2 **no emite ni una petición** al proveedor de
   *    paga y **no escribe ninguna fila**.
   *
   * Opcional en el tipo porque **ningún entorno tiene todavía la clave** (es nueva y sin migración:
   * ausente ⇒ `SETTING_DEFAULTS` ⇒ `off`) y porque un backend anterior a v1.51 la omite. La UI trata
   * la ausencia como `off` — fail-closed, igual que el seed.
   *
   * ⚠️ **Encenderlo es un ACTO DE DINERO**, no un ajuste de vitrina: publica una afirmación comercial
   * **y** arranca consumo de créditos de un proveedor de paga **y** empieza a escribir precios. La UI
   * de M10 lo advierte antes de guardar, en los dos sentidos (DESIGN_SYSTEM §22.13).
   *
   * ⛔ Sustituye a `gradedEstimatesEnabled` y a `gradedEstimateIngestEnabled`, **retirados en v1.51**:
   * enviarlos en el `PUT` ⇒ `422 VALIDATION_ERROR` (clave desconocida). Es una clave NUEVA a propósito
   * — reusar la vieja habría ensanchado el significado de un valor ya almacenado (`"on"` en
   * producción) y el deploy siguiente habría empezado a gastar solo.
   */
  gradingHookEnabled?: OnOff;
  /**
   * v1.xx (M11 · §diseño §1.iv/§3): interruptor MAESTRO de la fuente automática de mercado del
   * sellado (`sealed_price_source`, enum `tcgcsv | off`, **seed `off` fail-closed**). Ya viaja en
   * `GET /admin/settings` y se acepta en `PUT /admin/settings` (DTO map `settings.constants.ts`),
   * pero hasta M11 **no tenía UI** — su único mando era `curl`/runbook. Encenderlo (`off→tcgcsv`) es
   * un ACTO DE DINERO GLOBAL (§3): autoriza a la ingesta a resolver mercado y hace que el mercado
   * automático cuente como efectivo (gate I-2). ⚠️ NO gatea el override manual (I-7): un precio
   * `source='manual'` sobrevive con el dial `off`. Opcional en el tipo porque un backend anterior a
   * M11 podría omitirlo; la UI trata la ausencia como `off`.
   */
  sealedPriceSource?: SealedPriceSource;
  /**
   * v1.xx (M11 · §diseño §1.iv): tendencia de valor del sellado (`sealed_value_trend`, enum
   * `on | off`, **seed `off` fail-closed**). Ya vive en el `SETTING_DTO_MAP` del backend
   * (`settings.constants.ts`), pero hasta M11 **no tenía UI** — su único mando era `curl`. Opcional
   * en el tipo porque un backend anterior a M11 la omite; la UI trata la ausencia como `off`.
   * Se edita por `PUT /admin/settings` (body parcial), misma validación/auditoría que el resto.
   */
  sealedValueTrend?: OnOff;
  /**
   * v1.xx (M11 · §diseño §1.iv): alertas de reposición de sellado (`sealed_restock_alerts`, enum
   * `on | off`, **seed `off` fail-closed**). Igual que `sealedValueTrend`: en el DTO map del
   * backend desde antes, sin UI hasta M11. Ausente ⇒ `off`. `PUT /admin/settings` parcial.
   */
  sealedRestockAlerts?: OnOff;
  /**
   * 💰 v1.80.8.5 (§M2 `M2-PF`): qué premiums cuyo precio de VENTA cae al piso se publican al piso. Seed
   * `{ mode: 'only', rarities: ['Double Rare', 'Rare Holo EX'] }`. Opcional: un servidor anterior no la trae y la
   * UI de M10 NO asume el seed (`DESIGN_SYSTEM §39.1 (b)`). Se edita SOLO desde su sección propia de M10.
   */
  premiumFloorSalePublish?: PremiumFloorSalePublish;
  // ---- ⭐ Envíos con Skydropx (§M4-SHIP.19.19.12, `SETTING_DTO_MAP` en camelCase). Opcionales: el
  // servidor los trae desde `M-SDX-D`; antes, M10 no pinta la sección como si existieran. ----
  shippingProvider?: 'off' | 'skydropx';
  shippingLabelPurchase?: ShippingLabelPurchase;
  skydropxOriginAddressTemplateId?: string | null;
  /** Dirección de la TIENDA (destino de la guía de entrada de buylist). `null`/ausente = sin capturar. Claves: `ORIGIN_SNAPSHOT_KEYS` del backend. */
  skydropxOriginSnapshot?: StoreAddressSnapshot | null;
  shippingPreferredCarriers?: string[];
  shippingDropoffPoints?: Record<string, { name: string; address: string }>;
  shippingConsignmentNote?: string;
  shippingPackageRuleBoxMinCards?: number;
  skydropxLowBalanceCents?: number;
  shippingTrackingPollMinutes?: number;
  /** §RASTREO-GUIAS-FUERA §6: dar de alta en Skydropx las guías hechas fuera. Nace `false`; solo `super_admin`. */
  shippingExternalTrackingRegister?: boolean;
  shippingInsuranceTiers?: ShippingInsuranceTier[];
  /** §SEGURO-DIN §3 (`API_CONTRACT_SEGURO_DINAMICO.md`): opcionales (servidor anterior). Solo `super_admin` los escribe. */
  shippingInsuranceMode?: ShippingInsuranceMode;
  shippingInsuranceStepCents?: number;
  shippingInsuranceFloorCents?: number;
  shippingInsuranceCapCents?: number;
  /** Solo lectura: la escribe el job (⛔ nunca se manda en el PUT). */
  shippingInsuranceCurveAuto?: ShippingInsuranceCurvePoint[];
  shippingLabelFormat?: 'standard' | 'thermal';
  // ---- 💰 Control del gasto (§M4-SHIP.19.29.8; diales del DUEÑO, §19.30.2 (1)). Opcionales: servidor anterior. ----
  operatorLabelCap24hCents?: number;
  shippingLabelReissueMaxPerShipment?: number;
  spendAlertsDisabled?: SpendAlertCode[];
  spendAlertLabelCapWarnPct?: number;
  spendAlertShipmentCancelCount?: number;
  spendAlertPersonCancelCount24h?: number;
  spendAlertChargeDriftImmediateCents?: number;
  spendAlertExtraChargeImmediateCents?: number;
  spendAlertCancelRefundDays?: number;
  spendAlertLabelNotShippedDays?: number;
  // ---- ⭐ v1.87⟨wishlist⟩ (§WSH.2): seis diales de la lista de deseos (sin interruptor: siempre activa, WSH-ON-F1). Opcionales. ----
  wishlistMaxPerAccount?: number;
  wishlistMaxIvaMode?: WishlistIvaMode;
  wishlistDailyMailCap?: number;
  wishlistMailWindowMin?: number;
  wishlistTargetMarginPct?: number;
  wishlistMarginBasis?: WishlistMarginBasis;
  sealedRestockMaxPendingPerEmail?: number;
  // ---- v1.113⟨portada⟩ (§DYN.3, M-93): los seis diales de Destacadas y del tope PSA (M10, `super_admin`). Opcionales:
  // un servidor anterior no los trae y M10 no pinta la sección como si existieran. Reglas de combinación sobre el valor
  // RESULTANTE ⇒ `422 VALIDATION_ERROR` con `details.rule` ∈ `FeaturedDialRule`. ----
  featuredPoolSize?: number;
  featuredRandomSlots?: number;
  featuredNewArrivalSlots?: number;
  featuredNewArrivalWindowDays?: number;
  featuredRotationHour?: number;
  gradedEstimateDailyCreditCap?: number;
}

/** §PRECIO-EVIDENCIA PE-15: `GET /admin/pricing/evidence/status` (solo dueño). Enteros y fechas ISO; el front no suma. */
export type PriceEvidenceMode = 'off' | 'shadow' | 'on';
export type ThinMarketSellPolicy = 'listado' | 'alto';
export type PriceEvidenceAutoPromotion = 'pending' | 'done' | 'disabled';
export interface PriceEvidenceStatusDTO {
  mode: PriceEvidenceMode;
  sellPolicy: ThinMarketSellPolicy;
  /** Corridas completas que cuentan para la promoción vigente (0..2). */
  shadowRuns: number;
  /** Opcional: servidor anterior no lo manda. */
  autoPromotion?: PriceEvidenceAutoPromotion;
  lastRunAt: string | null;
  counts: { coherente: number; respaldada: number; sinRespaldo: number; sinVerificar: number; mercadoBajo: number };
  /** Precios que cambiarían (observando) o cambiaron (encendida) en la última corrida. */
  wouldChange: number;
  fuseTripped: boolean;
}

/** §EVIDENCIA-L5: `GET /admin/pricing/evidence/health` (solo dueño). `recordedAt` en ISO. */
export interface PriceEvidenceHealthDTO {
  readFailure: null | { now: boolean; recordedAt: string | null };
}

/** §DYN.3: `details.rule` del `422` de combinación de los diales de Destacadas. */
export type FeaturedDialRule = 'featured_slots_total' | 'featured_pool_lt_random';

/**
 * 🔒 v1.80.12.10 (§19.30.2 (1)): las claves (nombres del DTO) que solo el dueño cambia — las 11 de §19.29.8 (incluido
 * `skydropxLowBalanceCents`) + `shippingLabelPurchase`. Espejo de `OWNER_ONLY_SETTING_KEYS` del servidor; la pantalla
 * la usa para DESHABILITAR (⛔ no autoriza: el servidor responde `403 OWNER_ONLY_SETTING {keys}`).
 */
export const OWNER_ONLY_SETTING_DTO_KEYS = [
  'operatorLabelCap24hCents',
  'shippingLabelReissueMaxPerShipment',
  'spendAlertsDisabled',
  'spendAlertLabelCapWarnPct',
  'spendAlertShipmentCancelCount',
  'spendAlertPersonCancelCount24h',
  'spendAlertChargeDriftImmediateCents',
  'spendAlertExtraChargeImmediateCents',
  'skydropxLowBalanceCents',
  'spendAlertCancelRefundDays',
  'spendAlertLabelNotShippedDays',
  'shippingLabelPurchase',
  'costFloorMode',
  'priceEvidenceMode',
  'thinMarketSellPolicy',
  'buylistPersonaDeadlineDays',
] as const satisfies readonly (keyof SettingsDTO)[];
export type OwnerOnlySettingKey = (typeof OWNER_ONLY_SETTING_DTO_KEYS)[number];
/** `403 OWNER_ONLY_SETTING {keys}` (§19.30.2 (1)): nombres del DTO, ordenados. */
export interface OwnerOnlySettingDetails {
  keys: string[];
}

// ---- 💰 Avisos de gasto (§M4-SHIP.19.29.9 + §19.30) ----
export type SpendAlertKind =
  | 'label_after_address_fix'
  | 'label_cap_warning'
  | 'label_cap_blocked'
  | 'label_reissue_loop'
  | 'label_charge_drift'
  | 'carrier_extra_charge'
  | 'provider_balance_low'
  | 'cancel_refund_missing'
  | 'label_charged_unexplained'
  | 'label_not_shipped'
  | 'parcel_returned'
  | 'parcel_problem'
  | 'label_costly_choice'
  | 'operator_refund_cap'
  | 'super_admin_money_out'
  | 'shrinkage'
  | 'chargeback'
  | 'buylist_manual_price'
  | 'psa_credits'
  | 'stuck_refund'
  | 'owner_account_changed'
  | 'staff_control_by_non_owner'
  /** 💰 rev BSD-1 (§BSD.7.2): AG-23 «Solicitud de venta sin guía» — solo al dueño, `facts` sin PII. */
  | 'buylist_guide_due'
  /**
   * v1.113⟨portada⟩ (§DYN.4.5): AG-24 «con el tope de créditos PSA la vuelta tarda más de 7 días». Solo panel (sin
   * correo, `mailStatus not_applicable`, fuera del resumen); una sola fila abierta que se actualiza en sitio.
   * `facts` (lista blanca): `{ reason, publishedCards, cycleDays, dailyCreditCap, capToCoverWeek, setsOverCap }`.
   */
  | 'psa_cycle_short'
  /** §PERSONA (AG-25): personal que no es el dueño entrega en persona con flete cobrado. Correo inmediato; ⛔ no se apaga. `facts`: `{ shippingFeeChargedCents, folio, actorUserId, deliveredAt, fulfillment: 'direct_ship'|'vault_withdrawal' }`. */
  | 'in_person_with_fee'
  /**
   * §ENV3.8 (AG-26): la guía comprada costó más que lo cotizado al cliente (`costoReal > costQuotedCents + ship_cost_over_quote_cents`).
   * Inmediato, informativo (nada se bloquea), ⛔ no se apaga (DECISIONES no lo declara silenciable). dedupKey `ag26:<shipmentId>`.
   * `facts` sin PII:
   * `{ costQuotedCents, costRealCents, differenceCents, quotedService, boughtService }`; el folio viaja en `shipment`.
   */
  | 'label_over_customer_quote'
  /**
   * §RETIRO-SALIDA (AG-27): retiro en `guia` con guía manual capturada hace > 24 h y sin marcar `enviado` (barrido diario).
   * Severidad `digest`, solo panel, ⛔ sin interruptor. dedupKey `ag27:<shipmentId>`. `facts` sin PII: `{ folio, capturedAt, hoursSinceCapture }`.
   */
  | 'manual_label_unshipped'
  /**
   * §RETIRO-SALIDA (AG-28): el transportista reporta `in_return` sobre un retiro `enviado`. `immediate`, correo al dueño, ⛔ sin interruptor.
   * dedupKey `ag28:<shipmentId>`. `facts` sin PII: `{ folio, carrierStatus, observedAt, pieceCount }`.
   */
  | 'retiro_parcel_returned';
/** Mapa fijo kind ⇔ code (§19.29.2 + §19.30.1 (6) / §19.30.2 (3)). */
export const SPEND_ALERT_CODE_BY_KIND: Record<SpendAlertKind, SpendAlertCode> = {
  label_after_address_fix: 'AG-1',
  label_cap_warning: 'AG-2',
  label_cap_blocked: 'AG-3',
  label_reissue_loop: 'AG-4',
  label_charge_drift: 'AG-5',
  carrier_extra_charge: 'AG-6',
  provider_balance_low: 'AG-7',
  cancel_refund_missing: 'AG-8',
  label_charged_unexplained: 'AG-9',
  label_not_shipped: 'AG-10',
  parcel_returned: 'AG-11',
  parcel_problem: 'AG-12',
  label_costly_choice: 'AG-13',
  operator_refund_cap: 'AG-14',
  super_admin_money_out: 'AG-15',
  shrinkage: 'AG-16',
  chargeback: 'AG-17',
  buylist_manual_price: 'AG-18',
  psa_credits: 'AG-19',
  stuck_refund: 'AG-20',
  owner_account_changed: 'AG-21',
  staff_control_by_non_owner: 'AG-22',
  buylist_guide_due: 'AG-23',
  psa_cycle_short: 'AG-24',
  in_person_with_fee: 'AG-25',
  label_over_customer_quote: 'AG-26',
  manual_label_unshipped: 'AG-27',
  retiro_parcel_returned: 'AG-28',
};
export type SpendAlertCode =
  | 'AG-1' | 'AG-2' | 'AG-3' | 'AG-4' | 'AG-5' | 'AG-6' | 'AG-7' | 'AG-8' | 'AG-9' | 'AG-10' | 'AG-11'
  | 'AG-12' | 'AG-13' | 'AG-14' | 'AG-15' | 'AG-16' | 'AG-17' | 'AG-18' | 'AG-19' | 'AG-20' | 'AG-21' | 'AG-22'
  | 'AG-23' | 'AG-24' | 'AG-25' | 'AG-26' | 'AG-27' | 'AG-28';
/** Los trece con disparador en D2 (§19.29.8 validador de `spend_alerts_disabled`): los únicos que se apagan. */
export const SPEND_ALERT_SWITCHABLE_CODES: readonly SpendAlertCode[] = [
  'AG-1', 'AG-2', 'AG-3', 'AG-4', 'AG-5', 'AG-6', 'AG-7', 'AG-8', 'AG-9', 'AG-10', 'AG-11', 'AG-12', 'AG-13',
  // 💰 rev BSD-1 (BSD-1.1 C-7): AG-23 se apaga como los demás (backend `SPEND_ALERT_CODES`); la marca de M5 y el contador
  // del tablero NO se apagan con él (son derivados).
  'AG-23',
];
export type SpendAlertSeverity = 'immediate' | 'digest';
export type SpendAlertMailStatus =
  | 'not_applicable'
  | 'pending'
  | 'sending'
  | 'sent'
  | 'batched'
  | 'batch_sent'
  | 'failed'
  | 'failed_unknown'
  | 'no_recipient';
/** §19.29.9 + §19.30.1 (6)/§19.30.2 (3) (AG-21 `previousOwner`/`currentOwner`, AG-22 `target`: personas del personal). */
export type SpendAlertFactValue = string | number | boolean | string[] | null | { userId: string; name: string | null; role?: Role };
export interface SpendAlertDTO {
  id: string;
  code: SpendAlertCode;
  kind: SpendAlertKind;
  severity: SpendAlertSeverity;
  /** Miembro del personal; ⛔ nunca un cliente. */
  subject: { userId: string; name: string | null } | null;
  /** 🔒 v1.80.12.15 (G5): `kind` obligatorio, `null` ⇒ sin orden ⇒ envíos por folio; con `order` ⇒ pedido. */
  shipment: { id: string; folio: string; kind: AdminShipmentKind | null } | null;
  order: { id: string; orderNumber: string | null } | null;
  amountCents: number | null;
  /** Lista blanca por kind (§19.29.6); la pantalla aplica OTRA lista blanca al pintar (UX-GAS-6). */
  facts: Record<string, SpendAlertFactValue | undefined>;
  occurrenceCount: number;
  firstOccurredAt: string;
  lastOccurredAt: string;
  resolvedAt: string | null;
  seen: { at: string; by: { userId: string; name: string | null } } | null;
  mail: { status: SpendAlertMailStatus; at: string | null };
  /** 🔒 v1.80.12.10 (§19.30.2 (5)): el tipo estaba apagado al crearse (sin correo, fuera de `unseen*`). */
  muted?: boolean;
}
export interface SpendAlertListFilters {
  kind?: SpendAlertKind;
  severity?: SpendAlertSeverity;
  subjectUserId?: string;
  unseen?: boolean;
  muted?: boolean;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}
export interface SpendAlertListRes {
  data: SpendAlertDTO[];
  page: number;
  pageSize: number;
  total: number;
}
export interface SpendAlertSummaryDTO {
  from: string;
  to: string;
  byKind: { code: SpendAlertCode; immediate: number; digest: number; amountCents: number }[];
  labelSpendByPerson: { userId: string; name: string | null; cents: number; labels: number }[];
  costlyChoices: { count: number; overRecommendedCents: number; byPerson: { userId: string; name: string | null; count: number }[] };
}
/** `POST /admin/spend-alerts/seen` — `skipped` desde v1.80.12.10 (§19.30.2 (4)). */
export interface MarkSpendAlertsSeenRes {
  updated: number;
  skipped?: number;
}
/** `workQueue.spendControl` (§19.29.9). */
export interface SpendControlDTO {
  unseenImmediate: number;
  unseenDigest: number;
  labelSpend24h: { userId: string; name: string | null; cents: number; capCents: number | null }[];
}

/** §M2 `M2-PF` — el dial `premiumFloorSalePublish`. `rarities` vacío ⇔ `mode !== 'only'` (validador del servidor). */
export const PREMIUM_FLOOR_MODES = ['only', 'all', 'none'] as const;
export type PremiumFloorSalePublishMode = (typeof PREMIUM_FLOOR_MODES)[number];
export interface PremiumFloorSalePublish {
  mode: PremiumFloorSalePublishMode;
  rarities: string[];
}

/**
 * ⭐ Lo que `PUT /admin/settings` SÍ acepta.
 *
 * **v1.75 — el `Omit<…, 'ivaTransferPct'>` SE RETIRA, y no por relajar la regla sino porque ya no
 * hay nada que omitir**: la clave dejó de existir en `SettingsDTO` (`N-IVA9-2`). Omitir un campo
 * inexistente es `Omit` sobre un nombre muerto, y ese nombre muerto **sobreviviría a un rename**
 * sin que nada avisara. La prohibición sigue sostenida por el compilador, un escalón antes: el
 * dial **no está en el tipo del que este patch se deriva**, así que no se puede ni teclear.
 *
 * Su puerta propia, con acuse en pesos, es `PUT /admin/settings/iva-transfer`
 * (§M10-IVA.2, criterios **213** y **188**), y el servidor es la red: `IVA-8(b)`.
 */
export type StoreAddressKey = 'name' | 'company' | 'street1' | 'postalCode' | 'areaLevel1' | 'areaLevel2' | 'areaLevel3' | 'phone' | 'email' | 'reference';
export type StoreAddressSnapshot = Partial<Record<StoreAddressKey, string | null>>;

export type EditableSettingsPatch = Partial<SettingsDTO>;

/** Diales de tipo interruptor del contrato (`on | off`). */
export type OnOff = 'on' | 'off';

// ---- M2: config del «gancho de grading» (contrato §M2 `GET/PUT /admin/pricing/graded-estimates`) ----
/**
 * Un escalón de `gradingCostTiers`: rango **[min, max)** de VALOR DECLARADO de la carta (centavos
 * MXN) → **costo de gradeo** puerta a puerta (cuota PSA + envío internacional + retorno asegurado +
 * manejo), NO la cuota pelona (criterio 110(d)).
 *
 * `maxValueMxnCents: null` = **escalón final abierto** («de X en adelante»). El contrato exige
 * `costMxnCents ≥ 1`: **jamás 0** — un costo subestimado es exactamente lo que promocionaría una
 * carta en la que el comprador pierde dinero (§O.4).
 */
export interface GradingCostTierDTO {
  minValueMxnCents: number;
  maxValueMxnCents: number | null;
  costMxnCents: number;
}

/**
 * Config completa del gancho. **Nada de esto viaja al cliente**: gobierna qué grados se muestran,
 * cuándo un dato deja de ser fresco y qué cartas se promocionan (gate de ROI sobre PSA 9).
 *
 * `enabled` es **espejo READ-ONLY** del **dial único** M10 `gradingHookEnabled` (se edita en
 * `PUT /admin/settings`, no aquí; el `PUT` de este recurso lo IGNORA si viene). **v1.51: gobierna
 * exhibición Y obtención** — con `enabled:false` no se publica nada **y** el ingest no pide ni
 * escribe nada.
 *
 * ⛔ **v1.51: `ingestEnabled` queda RETIRADO** del DTO (el backend ya no lo emite). El `PUT` de este
 * recurso lo sigue tolerando **en silencio** si un cliente a medio desplegar lo manda: se ignora, no
 * es `422`.
 */
export interface GradedEstimateConfigDTO {
  enabled: boolean;
  grades: string[];
  highlightGrades: string[];
  freshnessDays: number;
  minUpsidePct: number;
  gradingCostTiers: GradingCostTierDTO[];
  /**
   * v1.50.2 — `null` = **el override manual NO decae**. La ventana de frescura protege contra un
   * *feed* rancio, no contra una decisión del dueño: sin esta regla un manual viejo ganaba la
   * resolución y luego la frescura lo descartaba, dejando la carta sin estimado pese a haber dato.
   */
  manualFreshnessDays: number | null;
  /** v1.50.2 — cota SUPERIOR de magnitud: `psa10 ≤ salePriceCents × maxRawMultiple` (caza el cero de más). */
  maxRawMultiple: number;
  /** v1.50.2 — muestra mínima del proveedor; se aplica en el INGEST (la captura manual no la usa). */
  minSampleCount: number;
  /** v1.50.2 — qué número del proveedor ES el precio. */
  sourceStat: 'median' | 'average' | 'smart';
  /*
   * ⛔ v1.113⟨portada⟩ (§DYN.3, I-5): `ingestMaxCardsPerRun` SE RETIRÓ de toda salida (el proyector del backend lo
   * quita) y enviarlo en el `PUT` ⇒ `422 VALIDATION_ERROR` `details.field`. Lo sustituye el dial de M10
   * `gradedEstimateDailyCreditCap` (tope de créditos PSA por día CDMX) y el presupuesto de
   * `GET /admin/pricing/graded-estimates/budget` (`GradedEstimateBudgetDTO`).
   */
}

/** v1.113⟨portada⟩ (§DYN.4.6) — `GET /admin/pricing/graded-estimates/budget` (`super_admin`, criterio 301). */
export interface GradedEstimateBudgetDTO {
  hookEnabled: boolean;
  dailyCreditCap: number;
  creditsToday: number;
  creditsLast7Days: number;
  /** `false` ⇔ alguna fila de hoy cargó la ESTIMACIÓN (el proveedor no reportó lo gastado). */
  creditsTodayAllMeasured: boolean;
  /** env `POKEMONPRICETRACKER_DAILY_QUOTA`; `null` = sin fijar. */
  providerDailyQuota: number | null;
  /** Última lectura del proveedor; `null` = no la expuso. */
  providerDailyRemaining: number | null;
  publishedCards: number;
  cardsScannedLast7Days: number;
  cardsUnmapped: number;
  weeklyCreditsNeeded: number;
  /** Días que tarda la vuelta con el tope vigente; `null` ⇔ tope 0. */
  cycleDays: number | null;
  capToCoverWeek: number;
}

/** Body del `PUT`: parcial por campo; `gradingCostTiers` se REEMPLAZA COMPLETO cuando viene. */
export interface GradedEstimateConfigInput {
  grades?: string[];
  highlightGrades?: string[];
  freshnessDays?: number;
  minUpsidePct?: number;
  gradingCostTiers?: GradingCostTierDTO[];
  manualFreshnessDays?: number | null;
  maxRawMultiple?: number;
  minSampleCount?: number;
  sourceStat?: 'median' | 'average' | 'smart';
  // ⛔ §DYN.3: sin `ingestMaxCardsPerRun` (enviarlo ⇒ 422). El tipo no lo admite para que ningún `PUT` lo mande.
}

// ---- M2: diagnóstico de CURADURÍA del gancho (GET /admin/pricing/graded-estimates/preview) ----
/**
 * Por qué un grupo NO es elegible para la rejilla/vitrina. **`eligible=false` NO es un error**: es el
 * estado normal de casi todo el catálogo. Los cuatro últimos son del gate de CONFIANZA (v1.50.2) y
 * **no son redundantes entre sí** — cada uno caza un error distinto (contrato §M2):
 * `NOT_ABOVE_RAW` caza el **error de unidades USD/MXN** (un PSA 10 de USD 60 guardado como MX$60
 * queda ~19× BAJO, así que el múltiplo máximo no lo ve), `ABOVE_MAX_MULTIPLE` el **cero de más**,
 * `GRADE_ORDER_INVERTED` las **dos filas cruzadas** y `SLAB_PUBLISHED` la colisión INV-D (§O.8).
 */
export type GradedEstimatePreviewReason =
  | 'FEATURE_OFF'
  | 'NOT_RAW'
  | 'NOT_PUBLISHED'
  | 'NO_PSA10'
  | 'NO_PSA9'
  | 'STALE'
  | 'NO_COST_TIER'
  | 'BELOW_MIN_UPSIDE'
  | 'SLAB_PUBLISHED'
  | 'NOT_ABOVE_RAW'
  | 'ABOVE_MAX_MULTIPLE'
  | 'GRADE_ORDER_INVERTED'
  // §PSA-ACABADO: sin raw vigente de ESE acabado (no hay contra qué validar el tope) y cifra manual
  // heredada de la clave vieja por carta (vale solo para el acabado principal hasta recapturarla).
  | 'NO_RAW'
  | 'LEGACY_MANUAL';

/**
 * Un grupo raw publicado de la carta, con **los insumos del gate**. Es el ÚNICO sitio donde esos
 * insumos se exponen — al **admin**, jamás al cliente (SEC-A1). Money-safe: todo monto no resoluble
 * es `null`, **nunca 0**.
 */
export interface GradedEstimatePreviewDTO {
  representativeInventoryItemId: string;
  finish: Finish;
  salePriceCents: number;
  psa10MxnCents: number | null;
  psa9MxnCents: number | null;
  capturedDate: string | null;
  stale: boolean;
  gradingCostTier: GradingCostTierDTO | null;
  gradingCostMxnCents: number | null;
  thresholdMxnCents: number | null;
  netUpsidePsa9MxnCents: number | null;
  /** Cota superior efectiva = `salePriceCents × maxRawMultiple` (contra qué se comparó el PSA 10). */
  maxAllowedPsa10MxnCents: number | null;
  /** Grados de esta carta con slab **PUBLICADO** (INV-D): capturar un ESTIMADO de uno de ellos da 409. */
  publishedSlabGrades: string[];
  /**
   * v1.50.3-c — ¿la cifra la puso **una persona** (override manual) o el **ingest**? Describe la
   * MISMA fila que `capturedDate`. Existe porque los dos remedios de una cifra **caducada** son
   * OPUESTOS: una manual rancia es la afirmación del dueño que expiró ⇒ **recapturar o retirar**;
   * una automática rancia es el feed que dejó de cubrir esa carta ⇒ **mirar el ingest, no la
   * carta**. Se emite el booleano y **no** `source`: contesta «¿esto lo puse yo?» sin publicar la
   * identidad del proveedor. Admin-only; ningún DTO público cambia (§4.38g intacta).
   */
  isManual: boolean;
  eligible: boolean;
  reason?: GradedEstimatePreviewReason;
}

/** `groups: []` = la carta no tiene ningún grupo raw publicado. **No es un error.** */
export interface GradedEstimatePreviewResponse {
  cardId: string;
  enabled: boolean;
  config: GradedEstimateConfigDTO;
  groups: GradedEstimatePreviewDTO[];
}

// ---- M2: LISTA DE REVISIÓN del gancho (GET /admin/pricing/graded-estimates/review, v1.50.3) ----
/**
 * Los ÚNICOS `reason` enumerables por esta lista (contrato §M2; cualquier otro ⇒ `400`).
 *
 * **Default = los tres de coherencia de magnitud** (criterio 111 b/c/d). `SLAB_PUBLISHED` y
 * `STALE` son **opt-in**: son accionables, pero **no son datos erróneos** y en el default ahogarían
 * la señal de coherencia. El resto (`NO_PSA10`, `NO_PSA9`, `BELOW_MIN_UPSIDE`…) ⇒ `400`: no son
 * incoherencias, sino **ausencia** de dato o el gate comercial funcionando, y una lista que los
 * incluyera tendría miles de filas normales y cero valor operativo.
 *
 * **`STALE` (v1.50.3-c) no es «ausencia de dato»: es un dato que EXISTIÓ y expiró.** Sin él, una
 * cifra caducada desaparece de las tres superficies en silencio, sigue en la BD y **nadie puede
 * encontrarla** para refrescarla o retirarla. Es el caso que mejor encaja en el propósito de la
 * lista, y el que da sentido al `DELETE` de §M2 v1.50.3-d.
 */
export type GradedEstimateReviewReason =
  | 'NOT_ABOVE_RAW'
  | 'ABOVE_MAX_MULTIPLE'
  | 'GRADE_ORDER_INVERTED'
  | 'SLAB_PUBLISHED'
  | 'STALE';

/** Los tres motivos de COHERENCIA (default del endpoint). `SLAB_PUBLISHED` queda fuera a propósito. */
export const GRADED_REVIEW_DEFAULT_REASONS: GradedEstimateReviewReason[] = [
  'NOT_ABOVE_RAW',
  'ABOVE_MAX_MULTIPLE',
  'GRADE_ORDER_INVERTED',
];

/** Mismo contenido que el preview + identidad de la carta, para leer la lista sin un fetch por fila. */
export interface GradedEstimateReviewItemDTO extends GradedEstimatePreviewDTO {
  /** §AUTO: `true` ⇒ en cuarentena (cota dura rota): la cifra NO se muestra al cliente; solo se informa al operador. */
  quarantined?: boolean;
  cardId: string;
  cardName: string;
  setName: string;
  number: string;
}

/**
 * `enabled:false` **NO vacía la lista**, a propósito: el dial arranca en `off` precisamente para
 * poder limpiar los datos ANTES de encender la afirmación comercial. El campo viaja para que el
 * front pueda avisar «hay cifras marcadas, pero ahora mismo no se publica nada».
 *
 * `truncated:true` **DEBE pintarse**: una lista de revisión incompleta presentada como completa es
 * peor que no tenerla — produce la falsa confianza de «no hay nada que revisar».
 */
export interface GradedEstimateReviewResponse {
  data: GradedEstimateReviewItemDTO[];
  page: number;
  pageSize: number;
  total: number;
  enabled: boolean;
  scannedCards: number;
  truncated: boolean;
  /** §PSA-ACABADO: cartas de 2+ acabados sin estimado porque el proveedor no separa por acabado. */
  noFinishSplit?: number;
  /** §AUTO regla D (contrato §6): estimados fuera de cota dura retenidos (no se publican; se re-chequean solos). */
  quarantinedCount?: number;
}

/**
 * Respuesta de `DELETE /admin/pricing/graded-estimates/:cardId/:gradeValue` (§M2 v1.50.3-d).
 *
 * **`deletedCount` NO es decorativo:** el endpoint borra **todas** las filas de la clave canónica
 * —cualquiera que sea su `capturedDate`— en una transacción, porque la unique incluye la fecha y
 * quitar solo la vigente **haría aflorar una más vieja**: la cifra reaparecería sola en la ficha.
 * El número dice cuántas se llevó por delante, para que el operador no descubra después que había
 * historial. **`404` cuando no había nada** (nunca un `200` silencioso) y **`409
 * GRADED_ESTIMATE_SLAB_PUBLISHED`** cuando hay un slab publicado de ese grado: ahí la fila ya no es
 * un estimado, es la referencia de mercado de una pieza física.
 */
export interface GradedEstimateDeleteResponse {
  cardId: string;
  gradeValue: string;
  finish?: Finish;
  deletedCount: number;
}

export interface AuditLogDTO {
  id: string;
  // Eventos del sistema (p. ej. `auth.password_lock` desde el login): los dos son null a la vez
  // (contrato, errata 2026-10-04). El front pinta «—».
  actorUserId: string | null;
  actorRole: Role | null;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  /** §BOVEDA-COBRADA-SIN-PIEZAS (por confirmar): lo que el backend exponga; solo súper-admin. Ausente ⇒ «Sin detalle». */
  before?: unknown;
  after?: unknown;
}

/**
 * §CARDSHOW-BOLETOS E4 §1 — las 15 cifras del Card Show, centavos MXN, calculadas en el servidor. Las restas viajan
 * positivas; `grossCents`, `ivaCents`, `incomeCents` y `resultCents` pueden ser negativos. ⛔ La pantalla no suma ni resta.
 */
export interface PnlCardShowDTO {
  passCents: number;
  ticketsCardCents: number;
  ticketsCashCents: number;
  tablesCents: number;
  sponsorshipsCents: number;
  refundsCents: number;
  shortfallCents: number;
  grossCents: number;
  ivaCents: number;
  incomeCents: number;
  expensesCents: number;
  cardFeeCents: number;
  cardFeeEstimatedOrders: number;
  cardFeeEstimatedCents: number;
  resultCents: number;
}

// ---- M7: Finanzas (contrato §M7) ----
// GET /admin/finance/pnl?from=&to= (contrato §M7, v1.4-finance; forma completa §M10-IVA.8 / §M4-SHIP.19.36.1):
// profitCents = incomeCents + shippingRevenueCents − cogsCents − stripeFeesCents − shippingCostCents
//             − refundsCents − refundedFeesCents − compensationsCents.
// ⛔ `shippingAdjustmentsCents` y `shippingInsuranceCents` YA están dentro de `shippingCostCents`: no se suman a nada.
export interface PnlDTO {
  /** §CREDITO-TIENDA §8: aditivos; ausentes ⇒ servidor anterior. */
  storeCreditOutstandingCents?: number;
  storeCreditRedeemedCents?: number;
  inventoryPurchasesCreditCents?: number;
  storeCreditBonusCents?: number;
  incomeCents: number;
  shippingRevenueCents: number;
  cogsCents: number;
  stripeFeesCents: number;
  /** D9 §8.1 — pedidos/retiros del periodo cuya comisión Stripe es ESTIMADA (0 ⇒ sin marca). Opcional: servidores viejos no lo mandan. */
  stripeFeeEstimatedOrders?: number;
  /** D9 §8.1 — parte de `stripeFeesCents` que es estimada. */
  stripeFeeEstimatedCents?: number;
  /** D9 §5 — ISO del primer pedido FEE_INCLUDED de toda la historia (solo-JSON); null/ausente ⇒ sin nota. */
  feeIncludedSince?: string | null;
  /**
   * §M10-IVA.8 — ⚠️ **NETO**: `Σ (shippingCostCents − shippingCostIvaCents)`. La columna se captura
   * **BRUTA** (el importe TOTAL de la factura de la paquetería, IVA incluido) y se netea **al
   * leer**, por **RESTA** — ⛔ nunca por división entre `(1+r)` ni leyendo el dial vivo, que haría
   * que un P&L histórico cambiara al mover `ivaPct` (incumpliría `IVA-5`).
   *
   * ⛔ **`profitCents` NO cambia de fórmula**; lo que cambia es que sus dos términos de envío están
   * ahora en la **misma base**. *Antes uno era neto y el otro bruto: eso restaba una pérdida que no
   * existía.*
   */
  shippingCostCents: number;
  /**
   * §M10-IVA.8 (⭐ NUEVO) — nº de envíos **LIQUIDADOS** del periodo con costo en `0`.
   *
   * ⭐ **Hace VISIBLE una ambigüedad que no se puede resolver**: `shippingCostCents` es
   * `@default(0)`, así que en las filas existentes **«costó cero» y «no se capturó» son
   * indistinguibles**. ⛔ **No es una afirmación fiscal**: es una señal para un humano —*«estos N
   * envíos no tienen costo: revísalos»*—. La pantalla lo rotula así y ⛔ **no lo suma a nada**.
   */
  shippingCostMissingCount: number;
  /**
   * §M4-SHIP.19.36.1 / §19.11 — «ajustes de paquetería»: cargos extra de la paquetería (netos de IVA) contados en el mes
   * de su cargo. ⛔ **Ya están DENTRO de `shippingCostCents`**: la pantalla los muestra como «Incluye…», sin signo.
   */
  shippingAdjustmentsCents: number;
  /** §M4-SHIP.19.36.1 / §19.11 — seguro del envío del periodo. ⛔ Ya está DENTRO de `shippingCostCents` (informativo). */
  shippingInsuranceCents: number;
  /** §M10-IVA.8 (v1.80.7) — reembolsos del periodo, mercancía + envío NETOS de IVA. Resta en `profitCents`. */
  refundsCents: number;
  /** §M10-IVA.8 (v1.80.7) — comisión de plataforma (`processingFee`) devuelta en el periodo. Resta en `profitCents`. */
  refundedFeesCents: number;
  /** §M10-IVA.8 (v1.80.7) — compensaciones por carta perdida pagadas en el periodo. Resta en `profitCents`. */
  compensationsCents: number;
  /** Ganancia del periodo calculada por el SERVIDOR. ⛔ El cliente nunca la recalcula (GAS-4). */
  profitCents: number;
  // ---- 💰 rev BSD-1 (errata BSD-1.2, §BSD.16.2; BSD-1.4 punto 12) · la guía y la tarifa del buylist ----
  /** SUMA a `profitCents`: lo retenido de verdad a los vendedores en las solicitudes `pagada` del periodo (`paidAt`). */
  buylistShippingFeeRetainedCents: number;
  /** RESTA: guías de entrada de Skydropx (netas de IVA) + guías manuales con costo capturado. */
  buylistGuideCostCents: number;
  /** Informativo (ya está dentro de los dos de arriba): Σ (retenido − costo de SU guía) de las pagadas. Puede ser < 0. */
  buylistGuideMarginCents: number;
  /** Informativo: pagadas en el periodo con guía manual y sin costo capturado. */
  buylistGuideCostMissingCount: number;
  /**
   * §M10-IVA.8-bis (C) — estado de resultados con SUBTOTALES, **ADITIVO**. Lo construye el servidor por
   * construcción de los campos planos de arriba (⛔ ninguna cifra de otra fuente). **Opcional en el tipo**:
   * un servidor que aún no lo manda (backend sin fusionar) deja la pantalla degradar al P&L plano.
   * ⛔ El cliente NO re-suma: pinta los subtotales tal cual (`netResultCents ≡ profitCents`).
   */
  statement?: PnlStatementDTO;
  /**
   * §CARDSHOW-BOLETOS E4 (`API_CONTRACT_CARDSHOW_E4_FINANZAS.md` §1) — el Card Show como línea aparte. El servidor las
   * manda siempre; son opcionales en el tipo porque la tienda y el servidor no se publican a la vez.
   * ⛔ No están dentro de `profitCents`. El periodo anterior no las trae.
   */
  cardShow?: PnlCardShowDTO;
  withCardShow?: { contributionCents: number };
  /**
   * §REPORTES-CEO F2a — solo con `from`/`to` `YYYY-MM-DD`; sin ellos («Todo») o con servidor anterior: `null`/ausente.
   * ⛔ El cliente no calcula el periodo anterior ni las variaciones: pinta `comparison.figures` tal cual.
   */
  /** `toDate` (§2 m-7): el servidor dice si es «a la fecha»; ausente (servidor viejo) ⇒ sin prefijo. */
  period?: { from: string; to: string; kind: PeriodKind; days: number; timezone: 'America/Mexico_City'; toDate?: boolean } | null;
  previousPeriod?: { from: string; to: string; clamped: boolean } | null;
  comparison?: PnlComparisonDTO | null;
}

/**
 * §M10-IVA.8-bis (C), v1.95.2 — CONTRA-INGRESO: devoluciones y reembolsos que bajan de VENTAS a VENTAS NETAS.
 * ⛔ Son dinero devuelto al cliente (reducen la venta), NO costos. La pantalla los pinta como RESTA.
 */
export interface PnlStatementReturnsDTO {
  /** Mercancía + envío devueltos al cliente, NETOS de IVA. */
  refundsCents: number;
  /** Comisión de plataforma (`processingFee`) devuelta al cliente. */
  refundedFeesCents: number;
  /** Compensaciones por carta perdida (`case_refund`), sin IVA. */
  compensationsCents: number;
  /** = refundsCents + refundedFeesCents + compensationsCents. */
  totalCents: number;
}

/**
 * §M10-IVA.8-bis (C), v1.95.2 — COSTO DE VENTA: el costo de producir y cumplir las ventas completadas.
 * `totalCents` lo da el servidor. La tarifa retenida es un CRÉDITO (RESTA del grupo).
 */
export interface PnlStatementCostOfSalesDTO {
  /** Costo de lo vendido (mercancía), NETO de IVA tras (A). */
  cogsCents: number;
  /** Comisiones Stripe (venta + envío). */
  stripeFeesCents: number;
  /** Costo de envío NETO (incluye ajustes y seguro, §M10-IVA.8). */
  shippingCostCents: number;
  /** Costo de guías de entrada de vendedores (buylist). */
  buylistGuideCostCents: number;
  /** CRÉDITO: tarifa de envío retenida a vendedores — RESTA del total del grupo (ya dentro de `totalCents`). */
  buylistShippingFeeRetainedCents: number;
  /** = cogs + stripe + envío + guías − tarifa retenida. */
  totalCents: number;
}

/**
 * §M10-IVA.8-bis (C) — bloque IVA del estado de resultados. ⭐ **MEMO fiscal**: lo que se entera al SAT.
 * ⛔ NO se resta del resultado (el P&L ya entra NETO de IVA; restarlo lo contaría dos veces).
 */
export interface PnlStatementIvaMemoDTO {
  ivaCollectedCents: number;
  ivaRefundedCents: number;
  ivaNetCents: number;
}

/**
 * §M10-IVA.8-bis (C), v1.95.2 — estado de resultados estándar e-commerce (waterfall):
 * VENTAS → (− Devoluciones y reembolsos) → VENTAS NETAS → (− Costo de venta) → MARGEN BRUTO (contribución) →
 * EBITDA (= margen bruto: no hay opex fija modelada) → IVA (memo) → RESULTADO NETO.
 * ⛔ El cliente NO re-suma: pinta cada subtotal tal cual (`netResultCents ≡ profitCents`).
 */
export interface PnlStatementDTO {
  /** = incomeCents + shippingRevenueCents (mercancía neta + envío cobrado neto, ANTES de devoluciones). */
  salesCents: number;
  /** Contra-ingreso: devoluciones y reembolsos (RESTA de VENTAS). */
  returnsAndRefunds: PnlStatementReturnsDTO;
  /** = salesCents − returnsAndRefunds.totalCents. */
  netRevenueCents: number;
  /** Costo de venta (RESTA de VENTAS NETAS). */
  costOfSales: PnlStatementCostOfSalesDTO;
  /** = netRevenueCents − costOfSales.totalCents (margen de contribución). */
  grossMarginCents: number;
  /** = grossMarginCents EXACTO (⛔ nómina/renta/marketing NO se modelan). */
  ebitdaCents: number;
  iva: PnlStatementIvaMemoDTO;
  /** = ebitdaCents ≡ profitCents (el IVA NO es gasto: el P&L ya es neto de IVA). */
  netResultCents: number;
}

// GET /admin/finance/inventory-value → valor de inventario (a referencia y a costo) + pendientes.
// v1.28 (P-24, ADITIVO): `breakdown { raw, sealed, graded }` con la MISMA base de valuación por
// pieza; piezas sin precio se EXCLUYEN de atReferenceCents y cuentan en pendingPriceCount (nunca
// 0 inventado). Los campos top-level NO cambian (= Σ del breakdown). Opcional en el TIPO por
// resiliencia mientras el backend aterriza la extensión (las tarjetas por tipo se omiten sin él).
export interface InventoryValueBucketDTO {
  atReferenceCents: number;
  atCostCents: number;
  pieceCount: number;
  pendingPriceCount: number;
}

export interface InventoryValueDTO {
  atReferenceCents: number;
  atCostCents: number;
  pendingPriceCount: number;
  /** §REPORTES-A (aditivo, del servidor): referencia − costo. Ausente ⇒ servidor anterior (no se pinta). */
  potentialCents?: number;
  breakdown?: {
    raw: InventoryValueBucketDTO;
    sealed: InventoryValueBucketDTO;
    graded: InventoryValueBucketDTO;
  };
}

// GET /admin/finance/custody-value → valor en custodia de clientes.
export interface CustodyValueDTO {
  totalCustodyValueCents: number;
}

// GET /admin/finance/iva?from=&to= → IVA cobrado (para conciliación/CFDI).
// SUPUESTO de shape: el contrato define `byOrder: [...]` sin fijar los campos; se asume
// esta forma mínima para render (ver FRONTEND_NOTES / solicitud al arquitecto).
export interface IvaByOrderEntryDTO {
  orderId: string;
  ivaCents: number;
  settledAt?: string;
}
export interface IvaReportDTO {
  ivaCollectedCents: number;
  /** Solo pedidos de la tienda: con Card Show, su Σ no llega a `ivaCollectedCents`. */
  byOrder: IvaByOrderEntryDTO[];
  /**
   * §CARDSHOW-BOLETOS E4 §3 — la parte del Card Show YA incluida en los totales del negocio. El bloque «IVA cobrado»
   * pinta `ivaCollectedCents` en una nota si no es 0 (`admin.m7.iva.cardShowNote`); la nota de IVA del estado de
   * resultados lee `pnl.cardShow.ivaCents`. Opcional: servidores sin E4 no la mandan.
   */
  cardShow?: { ivaCollectedCents: number; ivaRefundedCents: number; ivaNetCents: number };
}

// ---- M9: Reportes (contrato §M9) ----
// GET /admin/reports/launch-metrics?from=&to= → métricas vs metas N/X/Y/Z.
// `goals` es null hasta que el humano fije las metas (contrato §M9).
export interface LaunchGoalsDTO {
  N: number | null;
  X: number | null;
  Y: number | null;
  Z: number | null;
}
export interface LaunchMetricsDTO {
  users: number;
  salesSettled: number;
  buylistPaid: number;
  withdrawalsNoDispute: number;
  goals: LaunchGoalsDTO | null;
}

// ---- §AN · Analítica de ventas del dueño (contrato §15, rev v1.85⟨ventas⟩) ----
// GET /admin/reports/sales (+ /export.csv, + /today) — solo super_admin (operador ⇒ 403).
// ⚠️ Los campos de P2 (fase B/C, §15.8) son OPCIONALES en el tipo del front a propósito
// (DESIGN_SYSTEM §AN-UX.16 FS-AN-4): un servidor en fase A no los manda y la pantalla tiene que
// poder pintar la AUSENCIA como ausencia (bloque que no existe), nunca como `0`. ⛔ AN-1: el front
// no deriva ninguna cifra de otras; todo número sale tal cual de aquí.

/** `'YYYY-MM-DD'`, día civil de México (`America/Mexico_City`). */
export type SalesYmd = string;
export type SalesPreset = 'today' | 'yesterday' | 'last7' | 'last30' | 'this_month' | 'last_month' | 'custom';
export type SalesGroupBy = 'day' | 'week' | 'month';
export type SalesTopSort = 'net' | 'pieces';

export interface SalesRefundsDTO {
  count: number;
  amountCents: number;
  netCents: number;
  byChannel: { card: { count: number; amountCents: number }; spei: { count: number; amountCents: number }; credit?: { count: number; amountCents: number } };
}

/** §15.4 · P2 `shipping` — `buylistRevenueCents`/`buylistCostCents` SOLO con #78 en production (ausentes, no `0`). */
export interface SalesShippingDTO {
  chargedNetCents: number;
  costNetCents: number;
  costMissingCount: number;
  adjustmentsCents: number;
  /** ⭐ AN-1.1 (N-AN-3, §15.11.3, fase B): `chargedNetCents − costNetCents` del MISMO cubo, lo da el SERVIDOR. ⛔ El front no resta. */
  resultNetCents?: number;
  buylistRevenueCents?: number;
  buylistCostCents?: number;
}

export interface SalesBuylistDTO {
  paidCount: number;
  paidNetCents: number;
  paidWithoutPayoutCount: number;
}

export interface SalesFiguresDTO {
  orders: number;
  chargedCents: number;
  netSalesCents: number;
  refunds: SalesRefundsDTO;
  netSalesAfterRefundsCents: number;
  pieces: number;
  /** `null` si `orders = 0` (criterio 604) ⇒ «—». */
  avgTicketCents: number | null;
  /** un decimal; `null` si `orders = 0`. */
  piecesPerOrder: number | null;
  // ---- P2 (fase B) — opcionales en el front ----
  shipping?: SalesShippingDTO;
  buylist?: SalesBuylistDTO;
  /** 612, regla de Finanzas (§15.8, hereda D-AN-1). */
  profitCents?: number;
  /** ⭐ AN-1.1 (N-AN-1, §15.11.1, fase C): abiertos en el cubo; desenlace de HOY. Ausente hasta M-AN-1. */
  chargebacks?: SalesChargebacksDTO;
}

export interface SalesMoneyCellDTO {
  count: number;
  amountCents: number;
}
export interface SalesChargebacksDTO {
  count: number;
  amountCents: number;
  byOutcome: { open: SalesMoneyCellDTO; won: SalesMoneyCellDTO; lost: SalesMoneyCellDTO };
}
export interface SalesPieceCellDTO {
  pieces: number;
  netCents: number;
}

/** `pct` entero; `null` si el anterior es 0 o alguno es `null`. */
export interface SalesDeltaDTO {
  diff: number | null;
  pct: number | null;
}

export interface SalesTopCardDTO {
  cardId: string;
  name: string;
  number: string;
  setName: string;
  finish: Finish;
  productType: ProductType;
  pieces: number;
  netCents: number;
}
export interface SalesTopSetDTO {
  setId: string;
  setName: string;
  pieces: number;
  netCents: number;
}
export interface SalesTopSealedDTO {
  sealedProductId: string | null;
  name: string;
  /** AN-1.2 (§15.12.4): un sellado sin producto puede no tener set ⇒ `null` ⇒ «—». */
  setName: string | null;
  pieces: number;
  netCents: number;
}

export interface SalesMixCellDTO {
  orders: number;
  chargedCents: number;
}

export interface SalesBestDaysDTO {
  /** 1 = lunes; siempre 7. */
  byWeekday: Array<{ weekday: 1 | 2 | 3 | 4 | 5 | 6 | 7; orders: number; chargedCents: number }>;
  /** 0–23, hora de México; siempre 24. */
  byHour: Array<{ hour: number; orders: number; chargedCents: number }>;
}

export interface SalesMixDTO {
  byDestination: { vault: SalesMixCellDTO; direct_ship: SalesMixCellDTO };
  /** guest ⇔ `guestEmail != null`. */
  byBuyer: { account: SalesMixCellDTO; guest: SalesMixCellDTO };
  /** fase C (M-AN-1); `method: null` = «sin dato». Cadena ABIERTA (no enum). Opcional en el front: fase B no la trae. */
  byPaymentMethod?: Array<{ method: string | null; orders: number; chargedCents: number }>;
  /** ⭐ AN-1.1 (N-AN-2, §15.11.2, fase B): incluye los `refunded`; Σ = `totals.pieces` / `totals.netSalesCents`. */
  byProductType?: {
    raw: SalesPieceCellDTO;
    graded: SalesPieceCellDTO;
    sealed: SalesPieceCellDTO;
    /** §AC.12 (aditivo): unidades de renglones `accessory` + 1 por paquete. Ausente ⇒ servidor anterior. */
    accessory?: SalesPieceCellDTO;
  };
}

export type SalesRowDTO = { from: SalesYmd; to: SalesYmd } & SalesFiguresDTO;

export interface SalesReportDTO {
  /** F2a (m-3): `kind` EFECTIVO (cae a `span` si el pedido no cuadra con la unidad); léelo de aquí, no lo dedulzcas por fechas. Opcional: servidor anterior. */
  period: { preset: SalesPreset; from: SalesYmd; to: SalesYmd; days: number; timezone: 'America/Mexico_City'; kind?: PeriodKind; toDate?: boolean };
  /** F2a: `clamped` ⇒ el tramo anterior es más corto que lo transcurrido y se usó COMPLETO (31-mar vs febrero). Opcional: servidor anterior. */
  previousPeriod: { from: SalesYmd; to: SalesYmd; clamped?: boolean };
  /** F2a: día MX del primer pedido liquidado (`null` sin pedidos). Opcional: servidor anterior. */
  firstDataDay?: SalesYmd | null;
  groupBy: SalesGroupBy;
  totals: SalesFiguresDTO;
  previousTotals: SalesFiguresDTO;
  comparison: {
    /** F2a: contra qué se compara; ausente ⇒ servidor anterior (se trata como `complete`). */
    basis?: ComparisonBasis;
    dataSince?: SalesYmd | null;
    orders: SalesDeltaDTO;
    chargedCents: SalesDeltaDTO;
    netSalesCents: SalesDeltaDTO;
    refundsAmountCents: SalesDeltaDTO;
    netSalesAfterRefundsCents: SalesDeltaDTO;
    avgTicketCents: SalesDeltaDTO;
    piecesPerOrder: SalesDeltaDTO;
  };
  /** TODOS los cubos del periodo, en orden, también los de cero. */
  rows: SalesRowDTO[];
  top: { sort: SalesTopSort; cards: SalesTopCardDTO[]; sets: SalesTopSetDTO[]; sealed: SalesTopSealedDTO[] };
  customers: { new: number; returning: number; distinct: number };
  // ---- P2 (fase B / C) — opcionales en el front ----
  bestDays?: SalesBestDaysDTO;
  mix?: SalesMixDTO;
  /** ⭐ AN-1.1 (fase C): contracargos de TODO el histórico sin `chargebackOpenedAt` (anteriores a M-AN-1). */
  chargebacksUndatedCount?: number;
}

/** §REPORTES-CEO §2 (F2a) — forma del periodo; la elige el atajo del selector. */
export type PeriodKind = 'day' | 'rolling' | 'month' | 'quarter' | 'semester' | 'year' | 'span';
/** §2 (F2a) — `complete` ⇒ periodo anterior con datos enteros; `partial` ⇒ «contra lo que hay»; `none` ⇒ sin con qué comparar. */
export type ComparisonBasis = 'complete' | 'partial' | 'none';

/** §2 (F2a) — una cifra de dinero contra el periodo anterior; TODO lo calcula el servidor. `deltaBps` `null` ⇒ «—». */
export interface MoneyDeltaDTO {
  cents: number;
  previousCents: number;
  deltaCents: number;
  deltaBps: number | null;
}

/** `GET /admin/finance/pnl` (F2a): las ocho cifras del estado de resultados contra el MISMO tramo anterior. */
export interface PnlComparisonDTO {
  basis: ComparisonBasis;
  dataSince: string | null;
  figures: {
    salesCents: MoneyDeltaDTO;
    returnsAndRefundsCents: MoneyDeltaDTO;
    netRevenueCents: MoneyDeltaDTO;
    cogsCents: MoneyDeltaDTO;
    stripeFeesCents: MoneyDeltaDTO;
    shippingCostCents: MoneyDeltaDTO;
    grossMarginCents: MoneyDeltaDTO;
    netResultCents: MoneyDeltaDTO;
  };
}

/** §15.5 — tarjeta «Ventas de hoy» (criterio 611). */
export interface SalesTodayDTO {
  today: { day: SalesYmd; orders: number; chargedCents: number };
  /** ese día COMPLETO (P-AN-2, default). */
  sameWeekdayLastWeek: { day: SalesYmd; orders: number; chargedCents: number };
  comparison: { orders: SalesDeltaDTO; chargedCents: SalesDeltaDTO };
}

/** Parámetros de `GET /admin/reports/sales` y `/export.csv` (§15.2). */
export interface SalesReportParams {
  /** F2a: forma del periodo para elegir el MISMO tramo anterior (`PERIOD_KIND_VALUES`). Vacío ⇒ `span` (como hoy). */
  kind?: PeriodKind;
  preset?: SalesPreset;
  from?: SalesYmd;
  to?: SalesYmd;
  groupBy?: SalesGroupBy;
  topSort?: SalesTopSort;
}

// ---- Errores (contrato §0) ----
export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

// ============================================================================
// Guest checkout — comprar sin cuenta (contrato §4-G, v1.21-guest-checkout)
// ----------------------------------------------------------------------------
// Superficie ADITIVA: ningún tipo anterior cambia de forma. Los cinco invariantes
// de §4-G.0 que atan a este front:
//   1. El invitado NO tiene bóveda (fulfillmentMode siempre 'direct_ship').
//   3. Un invitado nunca toca un endpoint `customer` (y al revés: con sesión, los
//      endpoints /checkout/guest/* responden 409 ALREADY_AUTHENTICATED).
//   5. El ÚNICO token en claro que devuelve la API es el `checkoutToken` de
//      POST /checkout/guest/session (a quien acaba de crear el pedido). No se
//      persiste en localStorage ni se loguea (§4-G.2). v1.21.1: es un token de
//      VIDA CORTA (120 min); el enlace de seguimiento de 90 días llega SOLO por
//      correo y nunca por una respuesta de API (§4-G.7a).
// ============================================================================

export type FulfillmentMode = 'vault' | 'direct_ship';

/** Dirección capturada en línea por el invitado (no hay `Address` sin cuenta). §4-G.1 */
export interface GuestAddressInput {
  line1: string;
  line2?: string;
  /**
   * v1.80.12.5 (§M4-SHIP.19.25.1) — OBLIGATORIA como texto 1..120: de la lista de
   * `GET /geo/postal-codes/:cp` o escrita a mano. ⛔ Sin `422` geográficos: el servidor nunca rechaza por
   * el catálogo (con el CP en el catálogo guarda la grafía canónica si casa).
   */
  neighborhood: string;
  /** v1.80.12.5: obligatorio 1..120. Con el CP en el catálogo el servidor pone el municipio del CP. */
  city: string;
  /** v1.80.12.5: obligatorio 1..120. Con el CP en el catálogo el servidor pone el estado del CP. */
  state: string;
  /** ^\d{5}$ */
  postalCode: string;
  /** literal "MX"; cualquier otro valor → 422 ADDRESS_NOT_MX */
  country: 'MX';
  /** 10 dígitos MX (contacto de paquetería) */
  phone: string;
  /**
   * §NOMBRE-APELLIDO §6 (NA-9): quien recibe, en casillas separadas (el invitado no tiene User.name); validan §2 reglas 1–4.
   * El servidor guarda `recipientName = first + ' ' + last` en el snapshot. (Reemplaza al `recipientName` suelto.)
   */
  recipientFirstName: string;
  recipientLastName: string;
  /** ⭐ v1.81 — opcional, ≤ 70, para el repartidor; se imprime en la guía. */
  references?: string;
}

/** POST /checkout/guest/quote — read-only, no reserva inventario. §4-G.1 */
export interface GuestCheckoutQuoteRequest {
  inventoryItemIds: string[];
  shippingAddress?: GuestAddressInput;
}

/** Banderas de aviso; el TEXTO lo pone el front desde i18n (§0 / §4-G.1). */
export interface GuestCheckoutNotices {
  finalSale: boolean;
  invoiceByEmail: boolean;
  termsRequired: boolean;
}

export interface GuestCheckoutQuoteResponse {
  /** v1.51-b: MISMA forma que §4; `card` es `OrderItemCardDTO` (no un `CardDTO`). */
  items: OrderItemPreview[];
  fulfillmentMode: FulfillmentMode;
  breakdown: BreakdownDTO;
  /** v1.68.1 (§4-R.5): ver `CheckoutQuoteResponse.ownReservation`. Solo se puebla con token + correo válidos. */
  ownReservation?: OwnReservationDTO | null;
  /**
   * v1.21.4-dual-breakdown (contrato §4-G.1, N-12): SEGUNDO desglose, SIEMPRE presente en
   * el `200` (incl. carrito 100 % podado, en ceros). Es el resumen del destino BÓVEDA:
   * la bóveda NO se envía ⇒ SIN `shippingFeeCents`, IVA solo sobre el subtotal de cartas y
   * total = gross-up recalculado sobre la base menor. Mismo `subtotalCents` que `breakdown`.
   * Permite al front conmutar el resumen «recibir ⇄ bóveda» al instante SIN refetch. El
   * `breakdown` (direct_ship, con `shippingFeeCents`) NO cambia y es lo que se COBRA.
   */
  vaultBreakdown: BreakdownDTO;
  notices: GuestCheckoutNotices;
  /**
   * SIEMPRE presente (v1.21.3-quote-prune, misma norma que §4). Carrito 100 % no
   * disponible ⇒ `items: []` + breakdown en CEROS (incl. `shippingFeeCents: 0`),
   * nunca error.
   */
  unavailableItems: UnavailableCartItemDTO[];
  /** 💰 §AC.4 (aditivas). Opcionales solo por tolerancia a un servidor anterior a M-73. */
  accessoryLines?: QuoteAccessoryLineDTO[];
  energyBundles?: EnergyBundleDTO[];
  energyBundleOffers?: EnergyBundleDTO[];
  unavailableAccessories?: UnavailableAccessoryDTO[];
  unavailableBundles?: UnavailableBundleDTO[];
  shippingBox?: QuoteShippingBoxDTO | null;
  vaultExcludesAccessories?: boolean;
  /**
   * 💰 v1.109 (§4-G.12 punto 4): la regla de envío que produjo `breakdown.shippingFeeCents`. El contrato la
   * declara SIEMPRE presente; opcional aquí solo por tolerancia a un servidor anterior a v1.109 (mismo
   * precedente que `accessoryLines`). ⛔ El front no recalcula nada con ella: pinta el número del servidor.
   */
  shippingRule?: GuestShippingRuleDTO;
  /** 💰 §DSC.6 (v1.110): presente SOLO si el request trajo `discountCode` (I-1). Con `applied`, `breakdown` ya es el descontado. */
  discount?: DiscountQuoteDTO;
}

/**
 * 💰 v1.109 (§4-G.12): clase del pedido para el envío directo. Literal de DTO, no columna (no entra en §0 Enums).
 * `null` en `GuestShippingRuleDTO.kind` = tras la poda no quedó nada (envío 0).
 */
export type ShippingRuleKind = 'cards_only' | 'sealed';

/** 💰 v1.109 (§4-G.12 punto 4) — `shippingRule` del `POST /checkout/guest/quote`. */
export interface GuestShippingRuleDTO {
  kind: ShippingRuleKind | null;
  /** `T` (exhibido, IVA dentro) si `kind = 'sealed'`; si no, `null`. */
  freeFromCents: number | null;
  /** `kind = 'sealed'` ⇒ `max(0, T − breakdown.subtotalCents)` («te faltan MX$N»); si no, `null`. */
  freeShippingRemainingCents: number | null;
  /** `kind = 'sealed'` ∧ `S ≥ T`. */
  freeShippingApplied: boolean;
  /** La tarifa salió de una caja grande (§4-G.12 paso 3). */
  boxFeeApplies: boolean;
}

/**
 * 💰 v1.109 (§4-G.12 punto 5) — `GET /api/v1/checkout/shipping-rule`, `public`, `Cache-Control: public, max-age=300`.
 * Las `E` ya derivadas con los diales vivos (IVA dentro). Informativo: lo cobrado lo decide `session`.
 */
export interface PublicShippingRuleDTO {
  cardsOnlyFeeCents: number;
  sealedFeeCents: number;
  freeFromCents: number;
  currency: 'MXN';
  ivaIncluded: true;
  /**
   * §ENV3.17: dial `ship_v3_enabled`. `false` ⇒ regla fija (`cardsOnlyFeeCents`/`sealedFeeCents`) en ficha, «Nosotros», JSON-LD y
   * checkout; sin cotización por CP. Ausente (servidor anterior) = encendido.
   */
  v3Enabled?: boolean;
  /** §LAK A.2: «Recoger en persona (con cita)». Ausente o `enabled=false` ⇒ la opción no se pinta. Dirección: una sola fuente (el servidor). */
  pickupLak?: LakPickupDTO;
  /** §SPEI B.3: `true` solo si `spei_mode=auto` y Stripe lo tiene activo. Ausente/`false` ⇒ el front NO pinta SPEI. */
  speiAvailable?: boolean;
  /** §SPEI B.3: horas de reserva del pedido SPEI (default 72). Solo se muestra; el plazo real es `expiresAt`. */
  speiTtlHours?: number;
}

/** §LAK A.2 — lugar de entrega en persona (constante `LAK_PICKUP` del backend). */
export interface LakPickupDTO {
  enabled: boolean;
  name: string;
  address: string;
}

/** §LAK A.2 — forma de entrega del pedido. Default `ship`. */
export type OrderFulfillment = 'ship' | 'pickup_lak';
/** §SPEI B.3 — método de pago del pedido. Default `card`. */
export type PaymentMethodKind = 'card' | 'spei';

/** §SPEI B.3 — instrucciones de transferencia (bloque `payment` con `kind:'spei'`). Montos en centavos; los manda el servidor. */
export interface SpeiPaymentDTO {
  kind: 'spei';
  clabe: string;
  bankName: string;
  reference: string;
  amountCents: number;
  amountRemainingCents: number;
  expiresAt: string;
  hostedInstructionsUrl?: string;
}

/** §LAK A.2 — bloque de recogida del pedido pagado y no entregado. */
export interface OrderPickupDTO {
  address: string;
  whatsappUrl: string;
}

/** POST /checkout/guest/session. §4-G.2 */
export interface GuestCheckoutSessionRequest {
  inventoryItemIds: string[];
  /** OBLIGATORIO. El backend lo normaliza (trim + lowercase). */
  email: string;
  /** §CONTACTO §3.1: obligatoria SIEMPRE (también con `pickup_lak`, donde no se envía nada ni se cotiza). */
  shippingAddress: GuestAddressInput;
  locale?: Locale;
  /** aceptación explícita de ventas finales + aviso de privacidad */
  acceptedTerms: true;
  /** si se envía DEBE ser "direct_ship"; "vault" → 422 VAULT_REQUIRES_ACCOUNT (upsell) */
  fulfillmentMode?: FulfillmentMode;
  /** §ENV3: `quoteId` de `POST /checkout/shipping-quote`. Caducado o carrito/CP distinto ⇒ `409 SHIPPING_QUOTE_STALE`. */
  shippingQuoteId?: string;
  /**
   * v1.68 (§4-R.3): el `checkoutToken` que §4-G.2 devolvió en un intento anterior. Es la ÚNICA
   * llave con la que el invitado recupera su propia reserva (`200 reused` / `201` con
   * `supersededOrderIds`); el correo solo no es identidad. Token inválido/caducado o correo
   * distinto ⇒ `409 ITEM_UNAVAILABLE` (indistinguible de «pieza vendida», a propósito). Se guarda
   * en **`sessionStorage`** (ámbito pestaña; ⛔ nunca `localStorage`) y viaja SOLO en el body.
   */
  retryOfCheckoutToken?: string;
  /** 💰 §AC.4 (aditivas). ⛔ Sin importes: precio, envío y paquete los pone el servidor (I-AC-3). */
  accessoryLines?: AccessoryLineInput[];
  deckPulls?: DeckPullInput[];
  /** 💰 §DSC.6 (v1.110): opcional, ≤ 40; vacío ⇒ como ausente. */
  discountCode?: string;
  /** §LAK A.2: `'pickup_lak'` ⇒ envío 0 y sin cotización (la dirección sí viaja, §CONTACTO). Ausente = `ship`. */
  fulfillment?: OrderFulfillment;
  /** §SPEI B.3: `'spei'` solo si la sesión pública dijo `speiAvailable`. Ausente = `card`. */
  paymentMethod?: PaymentMethodKind;
}

export interface GuestCheckoutSessionResponse {
  orderId: string;
  orderNumber: string;
  breakdown: BreakdownDTO;
  /**
   * v1.21.1 (§4-G.2/§4-G.7a) — antes `trackingToken`. Token de **VIDA CORTA**
   * (`GUEST_CHECKOUT_TOKEN_TTL_MIN` = **120 minutos**), 43 chars base64url, cuyo único
   * propósito es sobrevivir al redirect 3DS y pintar la confirmación + el seguimiento
   * inmediato. **NUNCA se envía por correo**: el enlace duradero (90 días) lo emite el
   * webhook del settle y viaja SOLO por correo. Secreto de URL: no se persiste en
   * `localStorage` ni se loguea.
   */
  checkoutToken: string;
  /** ISO — cuándo se apaga el `checkoutToken` (≈ ahora + 120 min). */
  checkoutTokenExpiresAt: string;
  /** Tarjeta: siempre; con `paymentMethod:'spei'` NO viene (§SPEI B.3: sin `clientSecret`). */
  stripe?: { paymentIntentId: string; clientSecret: string };
  /** §SPEI B.3: con `spei`, las instrucciones de transferencia. */
  payment?: SpeiPaymentDTO;
  /** §LAK A.2: eco de la forma de entrega. */
  fulfillment?: OrderFulfillment;
  /**
   * v1.68 (§4-R.3), ADITIVOS y con el mismo significado que en `CheckoutSessionResponse`: `reused`
   * es `true` solo en el `200` de reuso (mismo pedido, mismo PI, `checkoutToken` recién emitido);
   * `reservedUntil` es el vencimiento de la reserva; `supersededOrderIds` las órdenes propias que
   * este intento canceló. Opcionales por la misma razón: sin ellos no se pinta nada.
   */
  reused?: boolean;
  reservedUntil?: string;
  supersededOrderIds?: string[];
  /** 💰 §AC.4 (aditiva): lo creado en la sesión. */
  accessoryLines?: QuoteAccessoryLineDTO[];
  energyBundles?: EnergyBundleDTO[];
  shippingBox?: QuoteShippingBoxDTO | null;
  /** 💰 §DSC.6 (v1.110): solo con un código aplicado (forma `applied`). */
  discount?: DiscountAppliedDTO;
}

/** Estado público derivado (§4-G.5). El texto legible vive en i18n del front. */
export type GuestOrderPublicStatus =
  | 'pendiente_pago'
  | 'pagado'
  | 'preparando'
  | 'guia'
  | 'enviado'
  | 'entregado'
  | 'cancelado'
  | 'reembolsado'
  | 'en_revision';

export interface GuestTrackingItemDTO {
  name: string;
  setName: string;
  number: string;
  finish: Finish;
  /** §IDS.5: versión y acabado de cliente CONGELADOS del `OrderItem`. Opcionales en el tipo (servidor anterior ⇒ inglés). */
  version?: VersionDTO;
  finishLabel?: FinishLabel;
  productType: ProductType;
  rawCondition?: RawCondition;
  sealedSubtype?: SealedSubtype;
  gradingCompany?: GradingCompany;
  gradeValue?: string;
  imageSmallUrl?: string;
  unitPriceCents: number;
  /** 💰 §DSC.6 (914): rebaja por unidad, solo si > 0; `unitPriceCents` es lo COBRADO (I-3). */
  unitDiscountCents?: number;
  /** 💰 §DSC.6 (v1.110.3): el precio por unidad ANTES del descuento (= cobrado + rebaja), lo proyecta el servidor; solo con rebaja > 0. ⛔ El front no lo suma (DCO-F6). */
  unitPriceBeforeDiscountCents?: number;
}

export interface GuestTrackingShippingDTO {
  city: string;
  state: string;
  /** "***45" — SOLO los 2 últimos dígitos del CP (el front ni siquiera lo pinta, §15.6) */
  postalCodeMasked: string;
  /** "Juan P." — nombre + inicial (prohibido pintarlo en la vista pública, §15.6) */
  recipientNameMasked: string;
  carrier?: string;
  trackingNumber?: string;
  shippedAt?: string;
  deliveredAt?: string;
  /** ⭐ §19.12 (aditivo): solo si Skydropx la dio; ausente si no. */
  trackingUrl?: string;
  timeline?: CustomerTimelineEventDTO[];
}

/** Marca + últimos 4. NADA más (criterio 51). */
export interface GuestTrackingPaymentDTO {
  brand?: string;
  last4?: string;
  /** §SPEI B.3: con `kind:'spei'` y el pedido `pending`, las instrucciones (mismo bloque del checkout). */
  kind?: 'spei';
  clabe?: string;
  bankName?: string;
  reference?: string;
  amountCents?: number;
  amountRemainingCents?: number;
  expiresAt?: string;
  hostedInstructionsUrl?: string;
}

/**
 * POST /orders/guest/track (§4-G.3) — el token viaja en el BODY, nunca en la ruta.
 * Lista CERRADA de campos: cualquier cosa fuera de este shape está prohibida por
 * contrato (el payload es público; ocultarlo en el front no bastaría).
 */
export interface GuestOrderTrackingDTO {
  orderNumber: string;
  status: GuestOrderPublicStatus;
  placedAt: string;
  paidAt?: string;
  /** "j***@***.com" — el diseño §15.6 NO lo pinta (dato de contacto). */
  emailMasked: string;
  items: GuestTrackingItemDTO[];
  breakdown: BreakdownDTO;
  shipping: GuestTrackingShippingDTO;
  payment?: GuestTrackingPaymentDTO;
  /** §SPEI B.3 / §LAK A.2 (aditivos): ausentes = tarjeta y envío. */
  paymentMethod?: PaymentMethodKind;
  speiReceivedCents?: number;
  paymentExpiresAt?: string;
  fulfillment?: OrderFulfillment;
  pickup?: OrderPickupDTO;
  claim: { available: boolean };
  support: { evidenceContact: string; disputeWindowDays: number; disputeDeadlineAt?: string };
  tokenExpiresAt: string;
  /**
   * 💰 §AC.12 (aditivo): renglones de accesorio. ⛔ Sin costo. v1.86.3 (§AC.19.6): con `id` (uuid opaco, llave de
   * lista) y `kind`; ⛔ `deliveredRefund` solo en M3.
   */
  accessoryLines?: Omit<OrderAccessoryLineDTO, 'deliveredRefund'>[];
  /** 💰 §DSC.6 (914): solo si la orden lleva código; sin él, la clave se omite (I-1). */
  discount?: OrderDiscountDTO;
}

/** POST /orders/guest/resend-link — unión discriminada; `email` SOLO nunca se acepta (§4-G.4). */
export type GuestResendLinkRequest =
  | { token: string }
  | { email: string; orderNumber: string };

/** SIEMPRE el mismo cuerpo (202), exista o no el pedido/correo/token. */
export interface GuestResendLinkResponse {
  status: 'ACCEPTED';
}

/** GET /orders/claimable — `customer` + emailVerified (§4-G.9). */
export interface ClaimableOrderDTO {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  totalCents: number;
  itemCount: number;
  createdAt: string;
  settledAt?: string;
}

/** POST /orders/claim — parcial-tolerante: HTTP 200 con fallos por pedido. */
export interface ClaimOrdersResponse {
  /** §CELULAR-ALTA §6.5 (aditivo): la cuenta ya tiene celular válido tras el reclamo. */
  phoneRequired?: false;
  claimed: string[];
  failed: {
    orderId: string;
    code: 'ORDER_ALREADY_CLAIMED' | 'CLAIM_EMAIL_MISMATCH' | 'NOT_FOUND';
  }[];
  /**
   * v1.116 (§4-G.9c, aditivo): direcciones creadas en la libreta por los pedidos que el reclamo GANÓ. Si > 0 el front
   * invalida `GET /users/me/addresses`. Un servidor anterior a v1.116 no lo manda: se lee como 0.
   */
  addressesSaved: number;
}

// ═══════════════════════════════════════════════════════════════════════════════════════════
// §R.2 — LA CAMPANA: `GET /api/v1/me/pendings`. SE **DERIVA**, ⛔ NO SE PERSISTE.
// ═══════════════════════════════════════════════════════════════════════════════════════════

/**
 * ⭐⭐ **LISTA BLANCA CERRADA** (contrato §R.2.3). Hoy tiene **UN** valor, y añadir otro es
 * **cambio de contrato** que escribe el arquitecto (regla 9), ⛔ no una deducción del front.
 *
 * El código nombra **la obligación del cliente**, no nuestro estado interno
 * (`identity_action_required`, ⛔ no `kyc_rejected`): sobrevive a que mañana el predicado tenga
 * otro origen, y no obliga a traducir vocabulario de back-office a superficie de cliente.
 *
 * ⛔⛔ **`SellOfferState` no toca este dominio en ninguna dirección** (§R.2.3 prohibición 2,
 * criterio **204**): `pending_authorization` es admin-only y el cliente **no debe enterarse de que
 * existe**. Por eso el tipo es una unión cerrada y no un `string`: un código que el arquitecto no
 * escribió **no compila**.
 */
export type PendingCode = 'identity_action_required';

/**
 * ⛔ **Dos campos, y ninguno es un número de negocio** (§R.2.3 prohibición 4): un pendiente **no es
 * un resumen**. Nada de dinero, cifras, topes ni umbrales.
 */
export interface PendingDTO {
  code: PendingCode;
  /** ISO-8601. Desde cuándo es verdad el pendiente. */
  since: string;
}

/**
 * ⭐ `{ "pendings": [] }` es la respuesta **correcta y frecuente** — ⛔ no un `204` ni un `404`.
 * Con la lista vacía el front **no pinta campana** (criterio **202(c)**: *falla si queda un
 * indicador vacío*).
 *
 * ⛔ Sin paginación y sin `total`: un listado que no puede crecer sin que el arquitecto escriba una
 * fila **no se pagina** (§R.2.1).
 */
export interface MePendingsResponse {
  pendings: PendingDTO[];
}

// ═══════════════════════════════════════════════════════════════════════════════════════════
// §M10-IVA.2 — EL DIAL DE TRASLACIÓN DEL IVA. `super_admin`, DINERO.
// ⛔ **Nada de esto viaja a superficie de cliente** (criterio **209**): `ivaTransferPct` vive
// **solo** en `/admin/*`. Que el cliente pueda leer qué fracción absorbemos es fuga comercial.
// ═══════════════════════════════════════════════════════════════════════════════════════════

/** Una posición del dial, **calculada por el servidor**. ⛔ El frontend no multiplica nada. */
export interface IvaTransferPositionDTO {
  /** Entero `[0, 100]`. **FRACCIÓN DE TRASLACIÓN**, ⛔ no puntos de IVA. */
  ivaTransferPct: number;
  /** `P` = el precio EXHIBIDO. */
  displayPriceCents: number;
  /** `round(P / (1 + r))`. */
  taxBaseCents: number;
  /** `P − taxBaseCents` (RESIDUAL). ⛔ Nunca 0, ni con el dial en 0 %. */
  ivaCents: number;
  /** = `taxBaseCents`. Lo que nos queda. */
  netRevenueCents: number;
  /** Gross-up con los diales de Stripe vigentes: lo que el cliente pagaría. */
  totalChargedCents: number;
}

/**
 * `GET /admin/settings/iva-transfer/preview` (§M10-IVA.2). **READ-ONLY, sin efectos.**
 *
 * ⭐ **La cifra la calcula EL SERVIDOR.** Si el front computara el delta, el acuse probaría que el
 * front sabe multiplicar, **no que el dueño vio el costo real** (`ARCHITECTURE §4.44.i`).
 */
export interface IvaTransferPreviewDTO {
  /** La TASA vigente (dial `ivaPct`). ⛔ NO es el dial de traslación. */
  ivaRatePct: number;
  /** El `L` de ejemplo (default 10000 = MX$100.00). */
  samplePriceCents: number;
  /** Con el dial **VIGENTE**. ⭐ Es también la fuente del valor actual del dial. */
  current: IvaTransferPositionDTO;
  /** Con el `ivaTransferPct` de la query. */
  proposed: IvaTransferPositionDTO;
  /** `proposed.netRevenueCents − current.netRevenueCents`. **Negativo = margen cedido.** */
  netDeltaPerUnitCents: number;
}

/**
 * `GET /admin/settings/iva-transfer` (§M10-IVA.2 punto 1, v1.75). `super_admin`, **READ-ONLY, sin
 * efectos y ⛔ SIN parámetros de query**.
 *
 * ⭐ **Es la ÚNICA superficie de lectura del dial** desde que `N-IVA9-2` lo sacó de
 * `GET /admin/settings`.
 *
 * **La redundancia aparente (`ivaTransferPct` arriba y dentro de `current`) está ACEPTADA por el
 * contrato, con su razón:** las dos copias las produce **la misma expresión, en la misma respuesta,
 * en el mismo proceso** ⇒ no pueden divergir. ⛔ No es «dos fuentes para un hecho», que es sobre
 * datos **persistidos** en dos sitios. A cambio, el front tiene **un solo modelo de lectura** para
 * esta ruta y para el `preview`.
 */
export interface IvaTransferStateDTO {
  /** El dial VIGENTE. */
  ivaTransferPct: number;
  /** La TASA vigente (dial `ivaPct`). ⛔ NO es el dial de traslación. */
  ivaRatePct: number;
  /** El `L` de ejemplo con el que se calculó `current` (= 10000). */
  samplePriceCents: number;
  /** La posición de HOY, con ese `L`. */
  current: IvaTransferPositionDTO;
}

/**
 * ⭐ **El ACUSE del criterio 213/188.** ⛔ No es un dato: es la prueba de que el costo en pesos se
 * mostró **antes** de guardar. Se manda **tal cual lo devolvió el `preview`**; si no cuadra con lo
 * que el servidor recalcula ⇒ `409 IVA_TRANSFER_ACK_STALE` y **no escribe**.
 */
export interface IvaTransferAcknowledgementDTO {
  samplePriceCents: number;
  previewedNetDeltaCents: number;
}

/**
 * `PUT /admin/settings/iva-transfer` (§M10-IVA.2). `super_admin`, auditado, transaccional.
 *
 * El acuse **solo se exige cuando el valor CAMBIA**: un `PUT` con el valor vigente es idempotente
 * y no pide acuse (no hay margen que ceder).
 *
 * ⛔ **Es la ÚNICA puerta del dial.** `PUT /admin/settings { ivaTransferPct }` responde
 * `422 VALIDATION_ERROR` (clave desconocida) y **no mueve la fila** — candado `IVA-8(b)`.
 */
export interface IvaTransferUpdateRequest {
  ivaTransferPct: number;
  acknowledgement?: IvaTransferAcknowledgementDTO;
}

export interface IvaTransferUpdateResponse {
  ivaTransferPct: number;
  preview: IvaTransferPreviewDTO;
}

// ═══════════════════════════════════════════════════════════════════════════════════════════
// §13 — DECKS META (2026-09-18, arquitecto). Espejo de docs/API_CONTRACT.md §13. El carrito sigue
// siendo de cliente (array de inventoryItemId, §4-G): estos DTOs devuelven los `inventoryItemId`
// a agregar; NO hay carrito servidor nuevo. Precio y piezas se REUSAN de §2 (no se reinventan).
//
// DISPONIBILIDAD (§13 «Convenciones», trust-source SUP-LEG): la fuente (Limitless) ya sólo publica
// decks legales, así que NO re-filtramos por legalidad. Una línea es OFRECIBLE si casó
// (`matchStatus === 'matched'`) y tiene stock; `matchStatus ≠ 'matched'` ⇒ no identificada, sin
// `card`/precio (nunca se inventa carta ni precio).
// ═══════════════════════════════════════════════════════════════════════════════════════════

/** §13 — el grupo de la sección de deck (Pokémon / Entrenador / Energía). */
export type MetaCardGroup = 'pokemon' | 'trainer' | 'energy';

/**
 * §13 — resultado del emparejado set+número ↔ nuestra `Card`. Solo `matched` trae `card` y precio;
 * el resto se muestra «no identificada» sin inventar nada (regla dura del dueño).
 */
export type MetaMatchStatus =
  | 'matched'
  | 'ambiguous'
  | 'unmatched_set'
  | 'unmatched_number'
  | 'unmatched_basic_energy';

/** §13 — la `Card` casada de una línea (solo cuando `matchStatus === 'matched'`). */
export interface MetaDeckCardRefDTO {
  cardId: string;
  name: string;
  imageUrl: string;
}

/**
 * §13 (Fase 3, opcional) — otra impresión de la misma carta en stock, sugerida cuando la línea
 * original está agotada. Ausente en Fase 1.
 */
export interface MetaDeckLineSubstituteDTO {
  cardId: string;
  name: string;
  setCode: string;
  number: string;
  availableQty: number;
  unitPriceMxnCents: number | null;
  unitInventoryItemIds: string[];
}

/**
 * §13 `MetaDeckLineDTO` — una línea del deck con su disponibilidad.
 *
 * `unitInventoryItemIds`: hasta `availableQty`, cheapest-first — es el add-to-cart «de jalón».
 * Una línea NO identificada (`matchStatus≠matched`) o sin stock NO aporta `unitInventoryItemIds`
 * propios; puede traer `substitute` (Fase 3).
 */
export interface MetaDeckLineDTO {
  rawName: string;
  setCode: string;
  number: string;
  quantity: number;
  group: MetaCardGroup;
  matchStatus: MetaMatchStatus;
  /** `null` si la línea no casó a una `Card` (nunca se inventa). */
  card: MetaDeckCardRefDTO | null;
  /** `min(quantity, stockNM)`; 0 si falta. */
  availableQty: number;
  /** «desde» de la carta (salePriceCents); `null` si pending/faltante. */
  unitPriceMxnCents: number | null;
  /** Hasta `availableQty`, cheapest-first — las piezas del «de jalón». */
  unitInventoryItemIds: string[];
  /**
   * §IDS.6 (v1.116⟨ids⟩): partición de `unitInventoryItemIds` en su orden, un tramo por versión (sin liga primero).
   * Opcional en el TIPO (servidor anterior ⇒ un solo tramo inglés implícito).
   */
  units?: MetaDeckUnitDTO[];
  /** §DECKS-NOMBRE.7: ediciones alternas usadas (orden de oferta). Ausente si no se usó ninguna. */
  alternates?: MetaDeckAlternateDTO[];
  substitute?: MetaDeckLineSubstituteDTO;
  /**
   * 💰 §AC.8 (aditivo): presente y no nulo ⇔ energía básica reconocida con producto ACTIVO de su tipo.
   * `null`/ausente ⇒ la línea se pinta como hoy (criterio 734).
   */
  basicEnergy?: MetaDeckBasicEnergyDTO | null;
}

/** §13 — las líneas del deck agrupadas por sección. Misma forma en el detalle y en `paste`. */
export interface MetaDeckGroupsDTO {
  pokemon: MetaDeckLineDTO[];
  trainer: MetaDeckLineDTO[];
  energy: MetaDeckLineDTO[];
}

/** §13 `GET /decks-meta` — teja del top-20 del meta. */
export interface MetaDeckSummaryDTO {
  slug: string;
  name: string;
  /** `null` (deck sin rank en la fuente) ⇒ va al final y no pinta «#». */
  rank: number | null;
  /** % del meta, si la fuente lo da. */
  sharePct?: number;
  /** share_actual − anterior (▲=+, ▼=−, 0). */
  trend?: number;
  /** «desde»: suma de disponibles con precio; opcional. */
  fromPriceMxnCents?: number;
  /** Σ availableQty de líneas casadas con stock. */
  availableCount: number;
  totalCount: number;
  /** arte de una Card representativa (nunca arte externo). */
  imageUrl?: string;
}

/** §13 `GET /decks-meta` — top-20 publicado, ordenado por `rank` asc, con cita de fuente. */
export interface DecksMetaListResponse {
  data: MetaDeckSummaryDTO[];
  /** fetchedAt de la lista más reciente aplicada. */
  updatedAt: string;
  source: string;
}

/** §13 `GET /decks-meta/:slug` — deck + disponibilidad por línea. */
export interface DeckMetaDetailResponse {
  slug: string;
  name: string;
  rank: number | null;
  sharePct?: number;
  trend?: number;
  source: string;
  sourceUrl?: string;
  sourceTournament?: string;
  groups: MetaDeckGroupsDTO;
  /** 💰 §AC.8 (aditivo, en la raíz). ⛔ `POST /decks-meta/paste` no lo emite (P-EN-7). */
  energyBundle?: DeckEnergyBundleDTO;
}

/**
 * §13 `POST /decks-meta/paste` — misma forma que `groups` del detalle (parsea+empareja+valora en
 * memoria, no persiste). Texto vacío / sin líneas válidas ⇒ `422 DECK_LIST_UNPARSEABLE`.
 */
export interface DeckMetaPasteResponse {
  groups: MetaDeckGroupsDTO;
  /**
   * §PEGAR-LISTA 4.3: líneas que no produjeron carta ni energía (las primeras 50; `text` ≤ 120) y su
   * total real. El back las manda siempre; opcionales porque el front puede publicarse antes (4.4).
   */
  skippedLines?: { line: number; text: string }[];
  skippedCount?: number;
}

/* ──────────────────────────────────────────────────────────────────────────────────────────
 * §13 Fase 2 (auto-fetch) — ADMIN dry-run. `GET /admin/decks-meta/preview` (rol `vault_operator+`)
 * corre el pipeline REAL (home → listas → parse → match → canary) en dry-run y
 * devuelve el reporte INLINE **sin escribir NADA**. Es la vía de verificación en prod: superficie
 * de OPERADOR, no de cliente, por eso vive aquí y no en la superficie pública §13.
 *
 * Los tipos ESPEJAN `RefreshReport`/`RefreshRunResult` del backend
 * (`backend/src/modules/decks-meta/decks-meta-refresh.service.ts` + `canary.ts`). No se inventan
 * campos: si el backend cambia el shape, se actualiza aquí a mano (no hay generación de tipos).
 * ────────────────────────────────────────────────────────────────────────────────────────── */

export interface DecksMetaCanaryCheck {
  id: 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6';
  ok: boolean;
  measured: number;
  threshold: number;
  /** Etiqueta de procedencia del backend (NO es i18n de UI: la pantalla la rotula por `id`). */
  label?: string;
}

export interface DecksMetaCanaryResult {
  verdict: 'PUBLISH' | 'NO_PUBLISH';
  checks: DecksMetaCanaryCheck[];
  reason: string | null;
  inBandDeckCount: number;
}

export interface DecksMetaDeckReport {
  archetypeId: string;
  name: string | null;
  rank: number | null;
  sharePct: number | null;
  listId: string;
  /** Nº de líneas parseadas de la lista. */
  cardsParsed: number;
  /** Σ de cantidades (un deck estándar = 60). */
  sumQuantity: number;
  matched: number;
  total: number;
  matchStatusBreakdown: Record<string, number>;
  /** `sumQuantity` dentro de la banda de «las 60» (lo calcula el backend con sus umbrales). */
  inBand: boolean;
  error?: string;
  /**
   * rev `decks-portada` (§13 «Portada del deck», ARCHITECTURE §12.4) — la portada que Limitless da
   * para el arquetipo y si casó contra NUESTRO catálogo. Solo lectura/procedencia: no altera
   * `verdict`/`checks`/`inBand`. `null` ⇔ la home no trajo portada válida o la lista falló.
   * Opcional (`?`) para tolerar un backend anterior a la rev, que no manda el campo.
   */
  cover?: DecksMetaDeckCover | null;
}

/** Portada del deck en el ensayo (`GET /admin/decks-meta/preview` › `decks[].cover`). */
export interface DecksMetaDeckCover {
  /** Crudo del `alt` de Limitless («TWM-130» ⇒ `TWM`), ya validado por el backend. */
  setCode: string;
  /** Crudo, SIN normalizar («25»; el casado normaliza 25 ↔ 025). */
  number: string;
  matchStatus: 'matched' | 'ambiguous' | 'unmatched_set' | 'unmatched_number';
  /** `null` si no casó. */
  cardId: string | null;
  /** Imagen de NUESTRO catálogo de esa carta; `null` si no casó o no tiene imagen. Nunca arte de Limitless. */
  imageUrl: string | null;
}

export interface DecksMetaRefreshReport {
  mode: 'live' | 'dryrun';
  formatCode: string | null;
  formatLabel: string;
  autopublish: boolean;
  startedAt: string;
  finishedAt: string;
  urlsFetched: string[];
  decks: DecksMetaDeckReport[];
  canary: DecksMetaCanaryResult;
  verdict: 'PUBLISH' | 'NO_PUBLISH';
  wouldPublish: boolean;
  applied: boolean;
  persistedCount: number;
  publishedSlugs: string[];
  supersededListIds: string[];
  /** Slugs despublicados en esta corrida por `missedRuns` ≥ 3. Opcional: backend anterior no lo manda. */
  delistedSlugs?: string[];
  manualConflicts: string[];
  pausedSkipped: string[];
  errors: string[];
}

/**
 * La respuesta del endpoint es el `RefreshRunResult`: o bien corrió (`skipped:false` + `report`),
 * o bien se saltó por single-flight (`ALREADY_RUNNING`). En dry-run el dial `off` NO aplica (el
 * dry-run se fuerza), así que en la práctica sólo llega `ALREADY_RUNNING`, pero se tipa completo.
 */
/** `POST /admin/jobs/decks-meta-refresh` → 202 (API_CONTRACT_DECKS_META §1). */
export interface DecksMetaJobEnqueued {
  jobId: string;
  status: 'queued' | 'running';
  deduped: boolean;
}

/** `GET /admin/jobs/decks-meta-refresh/:jobId` (API_CONTRACT_DECKS_META §2). `result` solo con `done`; `error` solo con `failed`. */
export interface DecksMetaJobStatus {
  jobId: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  dryRun: boolean;
  enqueuedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  result: DecksMetaPreviewResponse | null;
  error: string | null;
}

export type DecksMetaPreviewResponse =
  | { skipped: true; reason: 'ALREADY_RUNNING' | 'DIAL_OFF'; mode: 'skipped' | 'off' }
  | { skipped: false; report: DecksMetaRefreshReport; mode: 'live' | 'dryrun' };

// ── §13 Fase 2 · DIAL del jalado automático (operación admin) ────────────────────────────────────
// Espeja el endpoint ya construido en `admin-decks-meta.controller.ts`. No cambia el contrato:
// mirror de shapes existentes.

/** El interruptor de 3 estados del auto-fetch. `on` dispara egress real + publicación (super_admin). */
export type DecksMetaAutofetch = 'off' | 'dryrun' | 'on';

/**
 * Estado del dial (`GET /admin/decks-meta/dial`, vault_operator+; `PUT` super_admin). Fail-closed:
 * ausente ⇒ `{ autofetch:'off', autopublish:false }`.
 */
export interface DecksMetaDialDTO {
  autofetch: DecksMetaAutofetch;
  autopublish: boolean;
}

/** Patch parcial del dial (`PUT /admin/decks-meta/dial`). Sólo las llaves que el dueño tocó. */
export interface DecksMetaDialUpdateRequest {
  autofetch?: DecksMetaAutofetch;
  autopublish?: boolean;
}

/* ──────────────────────────────────────────────────────────────────────────────────────────
 * 💰 §AC — ACCESORIOS, ENERGÍAS Y PAQUETE DE ENERGÍAS DEL DECK (rev v1.86⟨accesorios⟩ + errata v1.86.1).
 * Espejo de `API_CONTRACT §AC.1–§AC.13`. ⛔ Ningún DTO público lleva costo, existencias, `suggested` ni
 * medidas (I-AC-3, criterio 730). Lo que el contrato declara aditivo en DTOs existentes va como opcional
 * (`?`) para tolerar un servidor anterior a M-73; la pantalla lee `?? []` / `?? null` (FRONTEND_NOTES §107).
 * ────────────────────────────────────────────────────────────────────────────────────────── */

/** Enum de Prisma (clase E). Orden = orden de la tienda (§AC.1). */
export const ACCESSORY_CATEGORIES = ['sleeves', 'toploaders', 'binders', 'deck_boxes', 'playmats', 'energy', 'other'] as const;
export type AccessoryCategory = (typeof ACCESSORY_CATEGORIES)[number];
/** Enum de Prisma (clase E), P-EN-1. Orden = el de los desgloses «Fuego ×8 · Agua ×4». */
export const ENERGY_TYPES = ['grass', 'fire', 'water', 'lightning', 'psychic', 'fighting', 'darkness', 'metal'] as const;
export type EnergyType = (typeof ENERGY_TYPES)[number];
export type AccessoryLineKind = 'accessory' | 'energy_bundle';
export type AccessoryLineStatus = 'reserved' | 'released' | 'sold' | 'restocked';
export type AccessoryStockMovementKind = 'initial' | 'receive' | 'adjust' | 'sale' | 'restock' | 'settle_recovery';

/** §AC.3 — rutas absolutas de la API, con versión (`/accessories/:id/photo/:version/:variant`). */
export interface AccessoryPhotoDTO {
  url: string;
  thumbUrl: string;
}

/** §AC.3 — teja pública. `priceCents` con IVA dentro (precio exhibido). */
export interface AccessoryCardDTO {
  id: string;
  name: string;
  category: AccessoryCategory;
  energyType: EnergyType | null;
  priceCents: number;
  /** `stockQty − reservedQty = 0`. */
  soldOut: boolean;
  photo: AccessoryPhotoDTO;
}

/** §AC.3 — ficha pública. `maxQty = min(disponible, 99)`; 0 ⇔ soldOut. Único rastro del disponible. */
export interface AccessoryDetailDTO extends AccessoryCardDTO {
  description: string | null;
  maxQty: number;
}

/** `GET /accessories?category=&q=&page=&pageSize=` (§AC.3). */
export interface AccessoryListResponse {
  items: AccessoryCardDTO[];
  page: number;
  pageSize: number;
  total: number;
}

/** `GET /accessories/suggestions?exclude=&seed=` (§SURTIDO). `[]` ⇔ dial en 0 o sin candidatos. */
export interface AccessorySuggestionsResponse {
  items: AccessoryCardDTO[];
}

/** §AC.4 — cuerpo aditivo de `quote`/`session`. ⛔ Sin precio: el servidor ignora llaves extra (I-AC-3). */
export interface AccessoryLineInput {
  accessoryId: string;
  /** Entero 1..99. */
  quantity: number;
}
/** §AC.4/§AC.8 — el `pullToken` viaja SOLO en el cuerpo (⛔ nunca en URL). */
export interface DeckPullInput {
  pullToken: string;
  withEnergyBundle: boolean;
}

/** §AC.4 — renglón de accesorio cotizado. `lineTotalCents` lo calcula el servidor. */
export interface QuoteAccessoryLineDTO {
  accessoryId: string;
  name: string;
  category: AccessoryCategory;
  energyType: EnergyType | null;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
  photo: AccessoryPhotoDTO;
  /** 💰 §DSC.6 (v1.110): descuento por unidad con un código `applied` (solo si > 0); `unitPriceCents` es el cobrado. */
  unitDiscountCents?: number;
  /** 💰 §DSC.6 (v1.110.3): el precio por unidad ANTES del descuento (= cobrado + rebaja), lo proyecta el servidor; solo con rebaja > 0. ⛔ El front no lo suma (DCO-F6). */
  unitPriceBeforeDiscountCents?: number;
  /** 💰 §DSC.6 (v1.110.3): `quantity ×` el precio antes del descuento, lo proyecta el servidor; solo con rebaja > 0 (DCO-F6). */
  lineTotalBeforeDiscountCents?: number;
}

/** §AC.4 (+ v1.86.1: `photo` por energía, nunca null). */
export interface EnergyBundleDTO {
  deckSlug: string;
  deckName: string;
  /** El dial `energy_bundle_price_cents`. */
  priceCents: number;
  /** Referencia: Σ need × precio de cada energía (F2 regla 2). ⛔ Sin tachar. */
  looseTotalCents: number;
  energies: { energyType: EnergyType; quantity: number; accessoryId: string; photo: AccessoryPhotoDTO }[];
}

export type BundleReason =
  | 'invalid_token'
  | 'expired'
  | 'deck_incomplete'
  | 'deck_unpublished'
  | 'not_offered'
  | 'insufficient_stock'
  | 'duplicate';

/** §AC.4 (+ v1.86.1: `name`, `null` ⇔ not_found). */
export interface UnavailableAccessoryDTO {
  accessoryId: string;
  name: string | null;
  reason: 'not_found' | 'inactive' | 'sold_out' | 'insufficient';
  availableQty?: number;
}
export interface UnavailableBundleDTO {
  /** v1.86.3 (§AC.19.4): posición en `deckPulls` de la petición (0-based). Con `invalid_token` es la única llave. */
  index: number;
  /** v1.86.3 (§AC.19.4): lo que pedía ese `deckPull`. Decide si el aviso de paquete aparece. */
  withEnergyBundle: boolean;
  deckSlug: string | null;
  reason: BundleReason;
}
/** §AC.4/§AC.7 — `null` ⇔ tarifa de hoy. ⛔ `label`/`code`/`review` no se pintan al cliente (§AC-UX.7). */
export interface QuoteShippingBoxDTO {
  code: string;
  label: string;
  review: boolean;
}

/** §AC.8 — energía básica ligada a su producto activo (aditivo en `MetaDeckLineDTO`). */
export interface MetaDeckBasicEnergyDTO {
  energyType: EnergyType;
  accessoryId: string;
  /** §MKT.H — nombre del catálogo, sin traducir (`item_name` de la medición; no se pinta). */
  name: string;
  unitPriceCents: number;
  soldOut: boolean;
  photo: AccessoryPhotoDTO;
}

/** §AC.8 — raíz de `GET /decks-meta/:slug`. `pullToken` SIEMPRE presente. ⛔ `paste` no lo emite. */
export interface DeckEnergyBundleDTO {
  offered: boolean;
  reason: 'no_basic_energy' | 'not_offered' | 'insufficient_stock' | null;
  priceCents: number;
  looseTotalCents: number;
  energies: { energyType: EnergyType; quantity: number; accessoryId: string | null }[];
  pullToken: string;
}

/** §AC.7 — la caja congelada que ve quien prepara (detalle del envío y hoja). */
export interface ShipmentBoxDTO {
  code: string;
  label: string;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  review: boolean;
  contentWeightG: number;
}

/** §AC.9 (+ v1.86.1) — lo que se reembolsaría por el renglón, calculado por el servidor. */
export type ShipAccessoryRefundInfo =
  | {
      kind: 'refundable';
      /** largo = quantity; `[k−1]` = importe de «faltan k». Paquete: un solo elemento. */
      amountByQtyCents: number[];
      /** = amountByQtyCents[(missing ? missingQty : quantity) − 1]. */
      amountCents: number;
    }
  | { kind: 'refunded'; refund: PaymentRefundDTO }
  | { kind: 'not_refundable'; reason: 'order_not_settled' };

/** §AC.9 — renglón de accesorio en «Pedidos por preparar» (`ShipmentAccessoryLine`). */
export interface ShipAccessoryLineDTO {
  /** `ShipmentAccessoryLine.id` — el nodo que se palomea. */
  id: string;
  kind: AccessoryLineKind;
  name: string;
  photo: AccessoryPhotoDTO | null;
  quantity: number;
  deckName: string | null;
  /** `[]` en `accessory` (criterio 743). */
  components: { energyType: EnergyType; quantity: number }[];
  prepStatus: PreparationItemStatus;
  missingQty: number;
  missingReason: MissingReason | null;
  settledWithoutStock: boolean;
  refunded: boolean;
  refund: ShipAccessoryRefundInfo;
  /** v1.86.1 — solo energy_bundle: los `ShipmentItem` de este envío que son el deck. */
  deckShipmentItemIds: string[];
  /** v1.86.1 — sugerencia de la pantalla; ⛔ el servidor no actúa con él. */
  deckAllMissing: boolean;
}

/** `PATCH /admin/shipments/:id/prep-accessory-lines/:lineId` (§AC.9; respuesta v1.86.3, §AC.19.5). */
export interface SetShipPrepAccessoryLineRequest {
  status: PreparationItemStatus;
  /** 1..quantity; en energy_bundle solo 1. Obligatorio con `missing`. */
  missingQty?: number;
  missingReason?: MissingReason;
}

/**
 * v1.86.3 (§AC.19.5) — `200` del `PATCH …/prep-accessory-lines/:lineId`. `preparation.refundPreviewCents` ya incluye
 * el cambio; `changed:false` ⇔ el cuerpo era igual a lo vigente (sin escritura). Los conteos son SOLO cartas.
 */
export interface SetShipPrepAccessoryLineResponse {
  changed: boolean;
  line: ShipAccessoryLineDTO;
  preparation: ShipPreparationStateDTO;
}

/**
 * v1.86.3 (§AC.19.5) — `details` de `409 PREPARATION_INCOMPLETE`: `pendingCount` son cartas (como hoy);
 * `pendingAccessoryCount` es aditivo (renglones de accesorio `pending`). Opcional por tolerancia a un servidor anterior.
 */
export interface PreparationIncompleteDetails {
  pendingCount: number;
  pendingAccessoryCount?: number;
}

/** §AC.12 (+ v1.86.3, §AC.19.6) — renglón de accesorio en M3 / seguimiento. Lista blanca, ⛔ sin costo. */
export interface OrderAccessoryLineDTO {
  /** v1.86.3 (§AC.19.6): `OrderAccessoryLine.id`, obligatorio. La llave de `…/accessory-lines/:lineId/refund-delivered`. */
  id: string;
  /** v1.86.3 (§AC.19.6): obligatorio. El paquete se reconoce por `kind` (⛔ no por `deckName !== null`). */
  kind: AccessoryLineKind;
  /** `snapshot.name`; en paquete = `deckName` (el título «Paquete de energías» lo pone la pantalla por `kind`). */
  name: string;
  photo: AccessoryPhotoDTO | null;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  refundedQty: number;
  deckName: string | null;
  components: { energyType: EnergyType; quantity: number }[];
  /**
   * 💰 v1.86.2 (§AC.12) — SOLO M3: lo que el súper-admin confirma, calculado por el servidor (⛔ la pantalla no
   * lo calcula). Opcional por tolerancia a un servidor anterior: ausente ⇒ sin botón.
   */
  deliveredRefund?: AccessoryDeliveredRefundDTO;
  /** 💰 §DSC.6 (914): rebaja por unidad, solo si > 0; `unitPriceCents` y `lineTotalCents` son lo COBRADO (I-3). */
  unitDiscountCents?: number;
  /** 💰 §DSC.6 (v1.110.3): el precio por unidad ANTES del descuento (= cobrado + rebaja), lo proyecta el servidor; solo con rebaja > 0. ⛔ El front no lo suma (DCO-F6). */
  unitPriceBeforeDiscountCents?: number;
  /** 💰 §DSC.6 (v1.110.3): `quantity ×` el precio antes del descuento, lo proyecta el servidor; solo con rebaja > 0 (DCO-F6). */
  lineTotalBeforeDiscountCents?: number;
}

/** v1.86.2 (§AC.12): `amountByQtyCents[k−1]` = importe de reembolsar k unidades; largo = `refundableQty`. */
export type AccessoryDeliveredRefundDTO =
  | { kind: 'refundable'; refundableQty: number; amountByQtyCents: number[] }
  | { kind: 'not_refundable'; reason: 'order_not_settled' | 'not_delivered' | 'fully_refunded' | 'bundle_requires_deck' };

/**
 * `POST /admin/orders/:id/accessory-lines/:lineId/refund-delivered` (§AC.10 (2) + v1.86.2, `@MoneyOut`).
 * `expectedRefundCents` = el importe que el súper-admin VIO (`amountByQtyCents[quantity − 1]`); si no cuadra ⇒
 * `409 REFUND_PREVIEW_STALE { refundCents }`, cero escrituras.
 */
export interface RefundAccessoryLineDeliveredRequest {
  quantity: number;
  reason: ShippedRefundReason;
  /** OBLIGATORIA, 3–500 tras `trim()` (v1.86.2). */
  note: string;
  expectedRefundCents: number;
}
export interface RefundAccessoryLineDeliveredResponse {
  refund: PaymentRefundDTO;
}

/** §AC.11 — DTO del panel. `unitCostCents` AUSENTE (no null) para el operador. */
export interface AdminAccessoryDTO {
  id: string;
  name: string;
  description: string | null;
  category: AccessoryCategory;
  energyType: EnergyType | null;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
  weightG: number | null;
  priceCents: number | null;
  unitCostCents?: number | null;
  stockQty: number;
  reservedQty: number;
  availableQty: number;
  active: boolean;
  suggested: boolean;
  photo: AccessoryPhotoDTO | null;
  hasSales: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface AdminAccessoryListResponse {
  items: AdminAccessoryDTO[];
  page: number;
  pageSize: number;
  total: number;
}
export interface AdminAccessoryListParams {
  category?: AccessoryCategory;
  q?: string;
  active?: boolean;
  soldOut?: boolean;
  page?: number;
}
/** Campos de alta/edición. ★ = solo súper-admin (`priceCents`, `unitCostCents`, `suggested`). */
export interface AdminAccessoryWriteFields {
  name?: string;
  description?: string | null;
  category?: AccessoryCategory;
  energyType?: EnergyType | null;
  lengthMm?: number | null;
  widthMm?: number | null;
  heightMm?: number | null;
  weightG?: number | null;
  priceCents?: number | null;
  unitCostCents?: number | null;
  suggested?: boolean;
}
export type AdminAccessoryCreateRequest = AdminAccessoryWriteFields & { name: string; category: AccessoryCategory };
/** `ACCESSORY_NOT_ACTIVATABLE.details.missing` (§AC.11). */
export type AccessoryActivationMissing = 'price' | 'photo' | 'dimensions' | 'weight' | 'energy_type';
/** `POST /admin/accessories/:id/stock` (§AC.11). Respuesta: NO especificada (se re-lee la ficha). */
export type AccessoryStockRequest =
  | { kind: 'receive'; quantity: number; note?: string }
  | { kind: 'adjust'; newStockQty: number; expectedStockQty: number; reason: string };
export interface AccessoryStockMovementDTO {
  kind: AccessoryStockMovementKind;
  delta: number;
  stockBefore: number;
  stockAfter: number;
  reason: string | null;
  actor: { userId: string; name: string | null } | null;
  orderNumber: string | null;
  createdAt: string;
}
export interface AccessoryStockMovementsResponse {
  items: AccessoryStockMovementDTO[];
  page: number;
  pageSize: number;
  total: number;
}
/** `PHOTO_INVALID.details.reason` (§AC.11). */
export type AccessoryPhotoInvalidReason = 'too_large' | 'unsupported_type' | 'too_many_pixels' | 'not_image';

// ============================================================================
// ⭐ v1.87⟨wishlist⟩ + errata v1.87.1 — §WSH Lista de deseos por cuenta, «lista de compra casi segura»
// (API_CONTRACT §WSH.2, §WSH.4, §WSH.6, §WSH.8). Espejo literal del contrato.
// ⛔ Toda cifra en pesos sale del servidor: el front no multiplica, no divide, no compara (WSH-2).
// ============================================================================

/** Cómo se lee el máximo del cliente (dial `wishlist_max_iva_mode`). */
export type WishlistIvaMode = 'with_iva' | 'without_iva';
/** Sobre qué se mide el margen de la lista de compra (dial `wishlist_margin_basis`). */
export type WishlistMarginBasis = 'cost' | 'sale';
/** Los tres niveles admitidos (HECHOS 2026-10-06, punto 3). */
export type WishlistMaxPct = 5 | 10 | 16;
export const WISHLIST_MAX_PCTS: readonly WishlistMaxPct[] = [5, 10, 16];

export interface WishlistItemDTO {
  id: string;
  card: { id: string; name: string; setName: string; number: string; imageSmallUrl: string | null };
  finish: Finish;
  maxPct: WishlistMaxPct;
  /** «se recalcula el día que la consigamos»; `no_market` ⇒ sin cifra, ni 0 (criterio 807). */
  maxToday: { status: 'priced'; maxDisplayCents: number; approximate: true } | { status: 'no_market' };
  /** Piezas vendibles hoy. `fits` lo calcula el SERVIDOR (v1.87.1); `null` ⇔ sin mercado. */
  availableNow: { count: number; fromDisplayCents: number; fits: boolean | null } | null;
  lastNotifiedAt: string | null;
  createdAt: string;
}

export interface WishlistResponse {
  items: WishlistItemDTO[];
  count: number;
  limit: number;
  alertsPaused: boolean;
  emailVerified: boolean;
  ivaMode: WishlistIvaMode;
  /** ⭐ v1.87.1: dial `iva_pct` vigente (entero, p. ej. 16). */
  ivaRatePct: number;
}

/** ⭐ v1.87.1 (Q-WSH-UX-1): `GET /wishlist/preview?cardId=` — pesos de cada % ANTES de guardar. */
export interface WishlistPreviewResponse {
  cardId: string;
  ivaMode: WishlistIvaMode;
  ivaRatePct: number;
  finishes: {
    finish: Finish;
    maxToday:
      | { status: 'priced'; approximate: true; tiers: { maxPct: WishlistMaxPct; maxDisplayCents: number }[] }
      | { status: 'no_market' };
  }[];
}

export interface WishlistCreateRequest {
  cardId: string;
  finish: Finish;
  maxPct: WishlistMaxPct;
}

export type WishlistMailAction = 'remove' | 'pause';
export interface WishlistMailActionRequest {
  action: WishlistMailAction;
  id: string;
  token: string;
}
export interface WishlistMailActionResponse {
  result: 'removed' | 'paused' | 'already_done';
}

export type WishlistDemandSort = 'wanted' | 'ceiling' | 'margin' | 'market' | 'normal' | 'buyers' | 'buylist';
export const WISHLIST_DEMAND_SORTS: readonly WishlistDemandSort[] = [
  'wanted',
  'ceiling',
  'margin',
  'market',
  'normal',
  'buyers',
  'buylist',
];
export interface WishlistDemandParams {
  sort?: WishlistDemandSort;
  dir?: 'asc' | 'desc';
}

export interface WishlistDemandTierDTO {
  maxPct: WishlistMaxPct;
  accounts: number;
  /** máximo del cliente, CON IVA (como lo ve él) */
  maxDisplayCents: number | null;
  /** «puedes pagar hasta», SIN IVA */
  ceilingCents: number | null;
}

export interface WishlistDemandRowDTO {
  cardId: string;
  cardName: string;
  setName: string;
  number: string;
  finish: Finish;
  imageSmallUrl: string | null;
  wantedCount: number;
  /** solo niveles con ≥ 1 cuenta, orden 16 → 10 → 5 */
  tiers: WishlistDemandTierDTO[];
  mainCeilingCents: number | null;
  marketCents: number | null;
  normalPrice: { listCents: number; displayCents: number } | null;
  buyersAtNormalPrice: number | null;
  /** `pct` en PUNTOS porcentuales con un decimal (v1.87.1): `-9.5` = −9.5 %. */
  marginAtMarket: { cents: number; pct: number } | null;
  buylistTodayCents: number | null;
}

export interface WishlistDemandResponse {
  generatedAt: string;
  dials: {
    ivaMode: WishlistIvaMode;
    ivaRatePct: number;
    ivaTransferPct: number;
    targetMarginPct: number;
    marginBasis: WishlistMarginBasis;
  };
  rows: WishlistDemandRowDTO[];
  sealed: {
    productName: string;
    sealedSubtype: SealedSubtype | null;
    sealedCondition: SealedCondition;
    waitingCount: number;
  }[];
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────
// §MKT.D/§MKT.E/§MKT.G (v1.101⟨mkt-panel⟩) — Panel de Marketing del admin (`/admin/marketing`).
// Forma tomada SOLO de `API_CONTRACT §MKT.G.3/.5/.6` y `§MKT.E` (anotaciones). Aditivo.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Lista blanca de pantallas (§MKT.E `pantalla`; §MKT-V2: `r` = Resumen). */
export type MarketingScreen = 'r' | 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h';
export type MarketingAnnotationKind = 'promocion' | 'despliegue' | 'evento';
export type MarketingTableSource = 'BD' | 'GA4' | 'SC' | 'Srv' | 'mixed';
export type MarketingColumnKind = 'text' | 'count' | 'money' | 'pct' | 'number';
/**
 * §MKT.G.5 (v1.103): `'< 5'` = conteo con N<5; `'oculta'` = N≥5 ocultado por supresión coherente mes↔semanas (§MKT.G.10);
 * `null` = MX$ oculto o dato ausente. En `privacy: 'exact'` no aparecen ni `'< 5'` ni `'oculta'`.
 */
export type MarketingCell = number | '< 5' | 'oculta' | string | null;

export interface MarketingColumn {
  key: string;
  labelEs: string;
  tech?: string;
  kind: MarketingColumnKind;
}

export interface MarketingAggTable {
  id: string;
  title: string;
  source: MarketingTableSource;
  columns: MarketingColumn[];
  rows: Record<string, MarketingCell>[];
  notes?: string[];
  measured: boolean;
  notMeasuredReason?: string;
}

export interface MarketingEmbeddedAnnotation {
  date: string;
  kind: MarketingAnnotationKind;
  label: string;
  destino?: string;
}

/**
 * Régimen de celdas APLICADO por el servidor (§MKT.G.2/.G.5, v1.103; dueño «si cifras exactas», HECHOS 2026-10-18):
 * sesión `super_admin` ⇒ `exact`; otra con `marketing:read` ⇒ `small_cells`. El front, si faltara, asume `small_cells`.
 */
export type MarketingPrivacy = 'exact' | 'small_cells';

/** `ScreenPayload` de `GET /admin/marketing/panel` (= `aggregates`), §MKT.G.5. */
export interface MarketingScreenPayload {
  screen: MarketingScreen;
  period: { kind: 'week' | 'month'; from: string; to: string; label: string; timezone: 'America/Mexico_City' };
  previousPeriod?: { from: string; to: string };
  sourceLegend: Partial<Record<'BD' | 'GA4' | 'SC' | 'Srv', string>>;
  tables: MarketingAggTable[];
  annotations: MarketingEmbeddedAnnotation[];
  notes?: string[];
  /** v1.103. Obligatorio en el contrato; el front trata su ausencia como `small_cells` (lo seguro). */
  privacy: MarketingPrivacy;
}

/** §MKT.G.3 */
export interface MarketingWeekOption {
  weekStart: string;
  from: string;
  to: string;
}
export interface MarketingMonthOption {
  month: string;
  from: string;
  to: string;
}
export interface MarketingPeriodsResponse {
  timezone: 'America/Mexico_City';
  lastClosedWeek: MarketingWeekOption;
  closedWeeks: MarketingWeekOption[];
  closedMonths: MarketingMonthOption[];
}

/** §MKT.E (h1) — fila de `GET/POST/PATCH …/annotations`. */
export interface MarketingAnnotationDTO {
  id: string;
  date: string;
  kind: MarketingAnnotationKind;
  label: string;
  destino?: string | null;
  createdAt: string;
}
export interface MarketingAnnotationInput {
  date: string;
  kind: MarketingAnnotationKind;
  label: string;
  destino?: string;
}

/** §MKT.G.6 */
export interface MarketingApiTokenView {
  id: string;
  label: string;
  status: 'active' | 'revoked' | 'expired';
  createdAt: string;
  createdByUserId: string | null;
  expiresAt: string;
  revokedAt: string | null;
  revokedByUserId: string | null;
  lastUsedAt: string | null;
}
/** §MKT.G.6 — el claro `token` viaja UNA vez, en la respuesta del `POST`. */
export interface MarketingApiTokenIssued {
  id: string;
  label: string;
  token: string;
  createdAt: string;
  expiresAt: string;
}

/**
 * §MKT.H.12 (v1.112) — `POST /admin/measurement/meta-test-event`, solo `super_admin`. 200 `no-store` también si Meta
 * rechaza: el diagnóstico es la respuesta. `accepted` ⇔ 2xx y `eventsReceived === 1`; `unreachable` = red/timeout.
 */
export type MetaTestEventStatus = 'accepted' | 'rejected' | 'unreachable';
export interface MetaTestEventResult {
  status: MetaTestEventStatus;
  httpStatus: number | null;
  metaVersion: string;
  /** Público (no es secreto). */
  pixelId: string;
  testEventCode: string;
  eventName: 'PageView';
  eventId: string;
  /** ISO. */
  sentAt: string;
  eventsReceived: number | null;
  fbtraceId: string | null;
  metaMessages: string[];
  metaError: { code: number | null; subcode: number | null; type: string | null; message: string | null } | null;
}

// ---------------------------------------------------------------------------------------------------------------
// 💰 §DSC (v1.110) — CÓDIGOS DE DESCUENTO. Norma: API_CONTRACT §DSC.1 (enums), §DSC.6 (cliente), §DSC.7 (dueño).
// Las cuatro líneas de enums son las canónicas de §0 «Enums». ⛔ El front no calcula dinero con nada de esto:
// pinta lo que devuelve el servidor (DCO-F2).
// ---------------------------------------------------------------------------------------------------------------

/** §0 Enums / §DSC.1 — tipo del código [D1]. */
export type DiscountKind = 'percent' | 'fixed_amount' | 'free_shipping';
/** §0 Enums / §DSC.1 — lo que el dueño fija; vigencia y agotado se DERIVAN (`DiscountCodeState`). */
export type DiscountCodeStatus = 'active' | 'paused';
/** §0 Enums / §DSC.1 — filtro por tipo; `accessory` incluye energías sueltas; el paquete de energías nunca es elegible [D9]. */
export type DiscountProductScope = 'raw' | 'graded' | 'sealed' | 'accessory';
/** §0 Enums / §DSC.5 — ciclo del uso. */
export type DiscountRedemptionStatus = 'reserved' | 'consumed' | 'released';
/**
 * §DSC.6 — literal de DTO. `NOT_COMBINABLE` no se emite hoy. Precedencia (§DSC.4, v1.110.3; gana el primero): `NO_SHIPPING` →
 * `DESTINATION` → `NO_ELIGIBLE_ITEMS` → `LARGE_BOX` → `ALREADY_FREE_SHIPPING` → `MIN_SUBTOTAL` → `TOTAL_BELOW_MINIMUM` →
 * `ZERO_DISCOUNT` (v1.112.1, §DSC.3/I-7: `%`/monto cuyo reparto da `D = 0` ⇒ no aplica, sin uso apartado).
 */
export type DiscountNotApplicableReason =
  | 'MIN_SUBTOTAL'
  | 'NO_ELIGIBLE_ITEMS'
  | 'DESTINATION'
  | 'NO_SHIPPING'
  | 'ALREADY_FREE_SHIPPING'
  | 'LARGE_BOX'
  | 'TOTAL_BELOW_MINIMUM'
  | 'ZERO_DISCOUNT'
  | 'WITHDRAWAL_ONLY_FREE_SHIPPING'
  | 'WITHDRAWAL_FILTERED'
  | 'NOT_COMBINABLE';

/** §DSC.6 — forma `applied` (también la que añaden las sesiones y `POST /shipments` al `201`). */
export interface DiscountAppliedDTO {
  outcome: 'applied';
  code: string;
  kind: DiscountKind;
  /** `S` = B + no elegibles: la mercancía ANTES del descuento (fila «Subtotal» del desglose). */
  merchandiseBeforeDiscountCents: number;
  /** `D` — lo que ve el cliente en «Descuento (CÓDIGO)». Nunca `D0`. */
  discountCents: number;
  /** Tipo c: la `E` que no se cobra; si no, 0. */
  shippingWaivedCents: number;
}

/**
 * §DSC.6 «Dónde se ve el pedido» (914) — el código de una orden YA hecha, en `GET /orders/:id`, `POST /orders/guest/track`
 * y `GET /admin/orders/:id`. Solo si la orden tiene `DiscountRedemption`; sin él, la clave se OMITE (I-1). Sale de
 * `Order.discountCents`/`shippingWaivedCents`: ⛔ no trae `outcome`. v1.110.3: trae `merchandiseBeforeDiscountCents`
 * (= `Order.subtotalCents + discountCents`, lo proyecta el servidor); el front pinta `discount?.merchandiseBeforeDiscountCents ??
 * breakdown.subtotalCents`, ⛔ sin sumar (DCO-F6).
 */
export interface OrderDiscountDTO {
  code: string;
  kind: DiscountKind;
  /** v1.110.3: la mercancía ANTES del descuento (fila «Subtotal» del desglose). */
  merchandiseBeforeDiscountCents: number;
  /** `D` de mercancía (= Σ unidades × `unitDiscountCents`); 0 en un código de envío gratis. */
  discountCents: number;
  /** Tipo envío gratis: la `E` que no se cobró; si no, 0. */
  shippingWaivedCents: number;
}

/**
 * §DSC.6 — resultado del código en los QUOTES (siempre `200`). Presente SOLO si el request trajo código (I-1:
 * sin código el campo se OMITE). Con cualquier `outcome` distinto de `applied`, `breakdown` es el de hoy sin código.
 */
export type DiscountQuoteDTO =
  | DiscountAppliedDTO
  /** GENÉRICO: mismos bytes en los seis casos (§0, criterio 907). */
  | { outcome: 'invalid' }
  | {
      outcome: 'not_applicable';
      code: string;
      reason: DiscountNotApplicableReason;
      details: Record<string, number | string[]>;
    }
  | { outcome: 'rate_limited'; retryAfterSeconds: number };

/** §DSC.7 — estado derivado (⛔ sin columna): paused > expired > scheduled > exhausted > live. */
export type DiscountCodeState = 'scheduled' | 'live' | 'paused' | 'expired' | 'exhausted';
/** §0-Q clase L del `?state=` de `GET /admin/discount-codes` (sin `paused`: eso es `?status=`). */
export type DiscountCodeStateFilter = 'scheduled' | 'live' | 'expired' | 'exhausted';

/** §DSC.7 — `DiscountCodeDTO`. */
export interface DiscountCodeDTO {
  id: string;
  code: string;
  batchId: string | null;
  kind: DiscountKind;
  percentPct: number | null;
  amountCents: number | null;
  maxDiscountCents: number | null;
  minSubtotalCents: number | null;
  productScopes: DiscountProductScope[];
  destinations: FulfillmentMode[];
  startsAt: string;
  endsAt: string | null;
  maxTotalUses: number | null;
  maxUsesPerCustomer: number | null;
  status: DiscountCodeStatus;
  state: DiscountCodeState;
  locked: boolean;
  /** v1.110.1: `discountGivenCents` = `DiscountReportDTO.discountGivenCents` sin `from`/`to` (columna «Descuento dado»). */
  usage: { consumed: number; reservedNow: number; limit: number | null; discountGivenCents: number };
  createdAt: string;
  createdBy: { id: string; name: string };
}

/** §DSC.7 — `GET /admin/discount-codes`. */
export interface DiscountCodeListResponse {
  data: DiscountCodeDTO[];
  page: number;
  pageSize: number;
  total: number;
}

/** §DSC.7 — cuerpo de `POST /admin/discount-codes` (los opcionales ausentes = sin límite / todos). */
export interface DiscountCodeCreateRequest {
  code: string;
  kind: DiscountKind;
  percentPct?: number;
  amountCents?: number;
  maxDiscountCents?: number;
  minSubtotalCents?: number;
  productScopes?: DiscountProductScope[];
  destinations?: FulfillmentMode[];
  startsAt?: string;
  endsAt?: string;
  maxTotalUses?: number;
  maxUsesPerCustomer?: number;
}

/**
 * §DSC.7 (v1.112.1) — `PATCH /admin/discount-codes/:id`: cualquier campo salvo `code` (tras el primer uso, solo
 * status/endsAt/maxTotalUses). Ausente ⇒ no se toca; `null` LIMPIA `percentPct`, `amountCents`, `maxDiscountCents`,
 * `minSubtotalCents`, `endsAt` (hasta pausar), `maxTotalUses` y `maxUsesPerCustomer` (sin límite); `productScopes` /
 * `destinations` en `null` ≡ `[]`; `startsAt` NO admite `null` (⇒ `422`), por eso aquí es solo `string`. El panel en edición
 * manda `null` explícito al vaciar un campo opcional (techlead R3 sobre `c421de13`): omitirlo conservaría el valor viejo.
 */
export type DiscountCodePatchRequest = Partial<
  Omit<
    DiscountCodeCreateRequest,
    'code' | 'endsAt' | 'maxTotalUses' | 'percentPct' | 'amountCents' | 'maxDiscountCents' | 'minSubtotalCents' | 'maxUsesPerCustomer' | 'productScopes' | 'destinations'
  >
> & {
  productScopes?: DiscountProductScope[] | null;
  destinations?: FulfillmentMode[] | null;
  status?: DiscountCodeStatus;
  endsAt?: string | null;
  maxTotalUses?: number | null;
  percentPct?: number | null;
  amountCents?: number | null;
  maxDiscountCents?: number | null;
  minSubtotalCents?: number | null;
  maxUsesPerCustomer?: number | null;
};

/** §DSC.7 — `POST /admin/discount-code-batches`: config sin `code`/`maxTotalUses`/`maxUsesPerCustomer`. */
export type DiscountCodeBatchCreateRequest = Omit<DiscountCodeCreateRequest, 'code' | 'maxTotalUses' | 'maxUsesPerCustomer'> & {
  prefix: string;
  quantity: number;
};

/** §DSC.7 — un lote (`DiscountCodeBatchDTO`, ratificado en v1.110.1 con `createdBy`). */
export interface DiscountCodeBatchDTO {
  id: string;
  prefix: string;
  quantity: number;
  createdAt: string;
  createdBy: { id: string; name: string };
  kind: DiscountKind;
  percentPct: number | null;
  amountCents: number | null;
  maxDiscountCents: number | null;
  minSubtotalCents: number | null;
  productScopes: DiscountProductScope[];
  destinations: FulfillmentMode[];
  startsAt: string;
  endsAt: string | null;
  /** `paused` ⇔ ningún código sin usar está `active`. */
  status: DiscountCodeStatus;
  /** Reglas de `DiscountCodeDTO.state`; `exhausted` ⇔ todos sus códigos `consumed`. */
  state: DiscountCodeState;
  /** Códigos con uso `consumed` y usos apartados ahora. */
  usedCodes: number;
  reservedNow: number;
  /** Algún código del lote con `firstReservedAt`. */
  locked: boolean;
}

/** §DSC.7 — `GET /admin/discount-code-batches`. */
export interface DiscountCodeBatchListResponse {
  data: DiscountCodeBatchDTO[];
  page: number;
  pageSize: number;
  total: number;
}

/** §DSC.7 — `201` de `POST /admin/discount-code-batches`. */
export interface DiscountCodeBatchCreateResponse {
  batch: DiscountCodeBatchDTO;
  codesCsvPath: string;
}

/** §DSC.7 (v1.110.1) — `POST /admin/discount-codes/preview`: config del `POST` sin `code` + carrito de ejemplo (1..5 líneas). */
export type DiscountPreviewRequest = Omit<DiscountCodeCreateRequest, 'code'> & {
  sampleLines: Array<{ scope: DiscountProductScope; priceCents: number; quantity: number }>;
};

/** §DSC.7 (v1.110.1) — `200` de la vista previa: lo calcula `discountOf`/`allocateDiscount`; ⛔ ningún cálculo en el front. */
export interface DiscountPreviewResponse {
  discountCents: number;
  nominalCents: number;
  capped: boolean;
}

/**
 * §DSC.7 (v1.110.2) — `action` de la bitácora: lista CERRADA de solo lectura (fuera de `enum-values.ts`). El tipo de
 * `DiscountAuditEntry.action` sigue siendo `string`: un valor que no esté aquí se pinta con el texto genérico.
 */
export const DISCOUNT_AUDIT_ACTIONS = [
  'discount.code.created',
  'discount.code.updated',
  'discount.code.paused',
  'discount.code.resumed',
  'discount.code.archived',
  'discount.code.report_exported',
  'discount.batch.created',
  'discount.batch.updated',
  'discount.batch.paused',
  'discount.batch.resumed',
  'discount.batch.codes_exported',
  'discount.batch.report_exported',
] as const;
export type DiscountAuditAction = (typeof DISCOUNT_AUDIT_ACTIONS)[number];

/** §DSC.7 (v1.110.1; `actor` nullable y `action` enumerada en v1.110.2) — una fila de `GET …/:id/audit`. */
export interface DiscountAuditEntry {
  at: string;
  /** `null` cuando la fila no tiene usuario (v1.110.2). */
  actor: { id: string; name: string } | null;
  action: string;
  changes: Array<{ field: string; before: unknown; after: unknown }>;
}

export interface DiscountAuditResponse {
  data: DiscountAuditEntry[];
  page: number;
  pageSize: number;
  total: number;
}

/** §DSC.7 — `DiscountReportDTO` (código o lote). */
export interface DiscountReportDTO {
  consumed: number;
  reservedNow: number;
  limit: number | null;
  paidOrders: number;
  discountGivenCents: number;
  shippingWaivedOrdersCents: number;
  shippingWaivedWithdrawalsCents: number;
  withdrawals: number;
  salesCollectedCents: number;
  refundedOrders: number;
  refundedCents: number;
  lateConsumed: number;
  rows: Array<{
    at: string;
    kind: 'order' | 'withdrawal';
    folio: string;
    customerEmail: string | null;
    code: string;
    discountCents: number;
    shippingWaivedCents: number;
    totalCents: number;
    refundedCents: number;
    status: DiscountRedemptionStatus;
  }>;
  /** Solo en el reporte de un lote. */
  usedCodes?: Array<{ code: string; at: string }>;
}

/** §ACABADO-CORRIGE.6 — resumen del barrido diario de acabados (`sync-status.finishSweep`). */
export interface FinishSweepReport {
  lastRunAt: string | null;
  evaluated: number;
  corrected: number;
  excluded: { reason: string; count: number }[];
  examples?: { itemId: string; folio?: string | null; cardName: string; from: string; to: string; outcome: string }[];
}

/** §IMAGENES-REPARA — `sync-status.imageRepair`. */
export interface ImageRepairStatus {
  lastRunAt: string;
  imagesMissing: number;
  imagesRepaired: number;
  unresolved: number;
  rejected: number;
  capped: boolean;
  sets: { setId: string; name: string; missing: number }[];
}

// ===== §BALL · lista de revisión manual (solo super_admin; `API_CONTRACT_BALL.md` §5) =====
export interface PatternReviewOptionDTO {
  pattern: PatternDTO;
  cardProductId: number;
  /** I2 (BALL-28): PRECIO DE VENTA que tendrá la pieza (idioma y diales), lo calcula el servidor; no es el mercado. */
  salePriceCents: number | null;
}
export interface PatternReviewItemDTO {
  itemId: string;
  folio: string;
  cardId: string;
  name: string;
  setCode: string;
  number: string;
  language: CardLanguage;
  finish: Finish;
  status: string;
  unitPriceCents: number | null;
  reason: 'reverse_in_pattern_set' | 'disguised_holofoil';
  /** `reverse_holo ∈ availableFinishes` de la carta; `false` (ASC) ⇒ no se ofrece «Es normal». */
  reverseNormal: boolean;
  options: PatternReviewOptionDTO[];
}
export interface PatternReviewResponse {
  items: PatternReviewItemDTO[];
  nextCursor: string | null;
  totals: { total: number; bySet: Record<string, number> };
  customerOwnedExcluded: number;
}
export type SetItemPatternRequest =
  | { pattern: string | null; expectedCardProductId: number | null; confirmNormal?: true }
  /** I1 (BALL-27): deshace el último evento de la pieza; el acabado original lo lee el servidor de la auditoría. */
  | { revert: true; expectedCardProductId: number | null };
export interface SetItemPatternResponse {
  itemId: string;
  folio: string;
  from: { cardProductId: number | null; finish: Finish };
  to: { cardProductId: number | null; finish: Finish };
  unitPriceCents: number | null;
  priceRefreshQueued: boolean;
}

// ===== §BOVEDA-WA-ACC 2.5/2.6: accesorios en custodia y retiro =====
export interface VaultAccessoryDTO {
  accessoryId: string;
  name: string;
  category: string;
  /** §2.5: la arma el servidor (`photoDTO`); ⛔ el front no arma URLs desde `photoVersion`. */
  photo: AccessoryPhotoDTO | null;
  units: number;
  lines: { orderId: string; orderNumber: string | null; units: number }[];
}
export interface VaultAccessoriesResponse {
  data: VaultAccessoryDTO[];
}
export interface VaultWithdrawalAccessoryInput {
  accessoryId: string;
  quantity: number;
}

// ============================================================================
// §BOUNTY-SUGERENCIAS (`docs/API_CONTRACT_BOUNTY_SUGERENCIAS.md` §3) — `GET /admin/pricing/bounty-suggestions`.
// ============================================================================
export interface BountySuggestionRowDTO {
  cardId: string;
  finish: Finish;
  name: string;
  number: string;
  setName: string;
  imageSmallUrl?: string | null;
  soldPieces: number;
  onHandQty: number;
  wishlistCustomers: number;
  searchPeople: number;
  marketCents: number;
  marketCapturedDate: string | null;
  curveQuoteCents: number;
  suggestedPriceCents: number;
  wantedQty: number;
  priorAcquiredQty: number;
}

export interface BountySuggestionsResponse {
  generatedAt: string;
  salesWindowDays: number;
  searchWindowDays: number | null;
  sources: { sales: 'ok' | 'error'; wishlist: 'ok' | 'error'; search: 'ok' | 'off' | 'error' };
  skipped: { noMarket: number; ruleAboveMarket: number; manualBuyPrice: number };
  rows: BountySuggestionRowDTO[];
}

// ---- §CREDITO-TIENDA (docs/API_CONTRACT_CREDITO_TIENDA.md §6) ----
export type SellPayoutMethod = 'spei' | 'store_credit';
export type StoreCreditScope = 'raw' | 'graded' | 'sealed' | 'accessory';
export interface SellStoreCreditDTO {
  bonusPct: number;
  grossCents: number;
  shippingFeeCents: number;
  netCents: number;
  canChoose: boolean;
  /** §CREDITO-TIENDA §6: `null` ⇔ `canChoose`. */
  cannotChooseReason?: 'locked' | 'settled' | null;
  lines: { itemId: string; creditCents: number }[];
  /** Neto equivalente en efectivo (lo que se transferiría hoy), también con elección `store_credit`. */
  cashNetCents: number;
}
export interface StoreCreditQuoteDTO {
  balanceCents: number;
  eligibleCents: number;
  appliedCents: number;
  cardCents: number;
  unavailableReason: 'nothing_eligible' | 'below_card_minimum' | 'frozen' | null;
  /** El dial `store_credit_scope`: en qué se puede gastar (texto `checkout.scope`). */
  scope: StoreCreditScope[];
}
export interface StoreCreditSplitDTO {
  appliedCents: number;
  cardCents: number;
}
export type StoreCreditEntryKind = 'abono' | 'apartado' | 'consumo' | 'liberacion' | 'devolucion' | 'ajuste';
export interface StoreCreditEntryDTO {
  id: string;
  kind: StoreCreditEntryKind;
  amountCents: number;
  createdAt: string;
  orderNumber?: string | null;
  sellRequestId?: string | null;
  /** Solo en la vista del panel (§6 «con motivo y actor»). */
  reason?: string | null;
  actor?: { userId: string; name: string | null } | null;
}
export interface StoreCreditPageDTO {
  balanceCents: number;
  reservedCents: number;
  frozen: boolean;
  data: StoreCreditEntryDTO[];
  page: number;
  pageSize: number;
  total: number;
}
export interface StoreCreditSummaryDTO {
  outstandingCents: number;
  availableCents: number;
  reservedCents: number;
  accounts: number;
  frozenAccounts: number;
}
