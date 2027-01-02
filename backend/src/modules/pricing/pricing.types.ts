import { Card, CardSet, Finish, GradingCompany, PriceSource, ProductType, RawCondition } from '@prisma/client';
import { orderFinishes } from '../../common/card-order';
import { ACCEPTED_RAW_CONDITIONS } from '../../common/business-rules';
import { GRADING_COMPANY_VALUES } from '../../common/enum-values';

// v1.19-sealed-tcgcsv: += 'tcgcsv' (referencia de mercado del SELLADO, M-23).
// v1.29 (M-31): += 'tcgcsv_singles' (PRIMARIO de precio de singles por variante, §4.27f).
// v1.91⟨precios⟩ (M-75): += 'tcgdex' | 'cardmarket' (las dos que VOTAN el árbitro de mediana, §PRE.A).
export type PriceSourceStr =
  | 'pokemontcg_io'
  | 'pokemonpricetracker'
  | 'poketrace'
  | 'manual'
  | 'tcgcsv'
  | 'tcgcsv_singles'
  | 'tcgdex'
  | 'cardmarket';

/**
 * v1.6-finish — mapeo Finish → llave de `tcgplayer.prices` (inverso de ARCHITECTURE §3.7).
 * El provider lee `prices[llave].market` de ESE acabado (deja de tomar el primero disponible).
 */
export const FINISH_TO_TCG_KEY: Record<Finish, string> = {
  normal: 'normal',
  reverse_holo: 'reverseHolofoil',
  holofoil: 'holofoil',
  first_edition_holofoil: '1stEditionHolofoil',
  first_edition: '1stEditionNormal',
};

/**
 * v1.6-finish — mapeo llave de `tcgplayer.prices` → Finish (ARCHITECTURE §3.7). Las llaves
 * no listadas (`1stEditionNormal`, `unlimitedHolofoil`, …) se ignoran al derivar availableFinishes.
 */
export const TCG_KEY_TO_FINISH: Record<string, Finish> = {
  normal: 'normal',
  reverseHolofoil: 'reverse_holo',
  holofoil: 'holofoil',
  '1stEditionHolofoil': 'first_edition_holofoil',
};

/**
 * Llaves de `cardmarket.prices` que denotan la existencia de una impresión REVERSE HOLO.
 * ⚠️ ASIMETRÍA DELIBERADA con `tcgplayer.prices` (ARCHITECTURE §4.22a-3): Cardmarket emite estas
 * llaves SIEMPRE (con `0`/`null` cuando la impresión no existe) ⇒ aquí la llave NO es señal, **el
 * valor sí**. Tratarlas como las de TCGplayer inventaría un reverse holo en TODAS las cartas —
 * justo la «casilla de relleno» que el PO prohíbe.
 */
export const CARDMARKET_REVERSE_HOLO_KEYS = [
  'reverseHoloSell',
  'reverseHoloLow',
  'reverseHoloTrend',
  'reverseHoloAvg1',
  'reverseHoloAvg7',
  'reverseHoloAvg30',
] as const;

/** Payload remoto mínimo del que se derivan las variantes (subconjunto de `RemoteCard`). */
export interface FinishSignalSource {
  tcgplayer?: { prices?: Record<string, unknown> | null } | null;
  cardmarket?: { prices?: Record<string, unknown> | null } | null;
}

/**
 * v1.22-variantes-orden (ARCHITECTURE §3.7 / §4.22a-3) — deriva los acabados en que EXISTE la
 * carta a partir de DOS señales del MISMO payload que el sync ya descarga (cero requests extra):
 *
 *  - **Señal A — `tcgplayer.prices`:** cada LLAVE PRESENTE mapeable (§3.7) añade su `Finish`.
 *    **La presencia de la llave ES la señal**: `market` puede ser `null`/`0` y la variante SIGUE
 *    contando. Este es el cambio que arregla «tiene reverse holo pero no tiene precio de reverse
 *    holo». Llaves no mapeadas (`1stEditionNormal`, `unlimitedHolofoil`) se ignoran.
 *  - **Señal B — `cardmarket.prices.reverseHolo*`:** añade `reverse_holo` si ALGUNA de esas llaves
 *    trae un número FINITO > 0 (ver `CARDMARKET_REVERSE_HOLO_KEYS`).
 *
 * @returns `union(A, B)` en orden canónico `FINISH_ORDER`, o **`null`** si NINGUNA de las dos
 * señales existe. `null` ≠ `['normal']`: significa «el payload no dice nada de acabados» y el
 * llamador debe CONSERVAR lo que ya sabía (§4.22a-4), nunca clobbear a `['normal']`.
 *
 * ❌ PROHIBIDO derivar acabados de la existencia de un PRECIO (`PriceReference`, `market > 0`,
 * respuesta del proveedor de paga): precio ausente ≠ variante inexistente. Ese fue el bug de tres
 * rondas (VAR-1, §9). ❌ Prohibida cualquier heurística por rareza.
 */
export function deriveAvailableFinishes(remote: FinishSignalSource | null | undefined): Finish[] | null {
  const found = new Set<Finish>();

  // Señal A — la LLAVE presente de tcgplayer.prices es la señal (con o sin `market`).
  const tcgPrices = remote?.tcgplayer?.prices;
  if (tcgPrices && typeof tcgPrices === 'object') {
    for (const key of Object.keys(tcgPrices)) {
      const finish = TCG_KEY_TO_FINISH[key];
      if (finish) found.add(finish);
    }
  }

  // Señal B — en cardmarket la señal es el VALOR (> 0), no la llave (asimetría deliberada).
  const cmPrices = remote?.cardmarket?.prices;
  if (cmPrices && typeof cmPrices === 'object') {
    for (const key of CARDMARKET_REVERSE_HOLO_KEYS) {
      const raw = (cmPrices as Record<string, unknown>)[key];
      if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
        found.add('reverse_holo');
        break;
      }
    }
  }

  if (found.size === 0) return null;
  return orderFinishes(found);
}

export interface PriceQuote {
  /** Precio en USD centavos (si la fuente da USD) o null. */
  priceUsdCents?: number | null;
  /** Precio en MXN centavos (si la fuente ya da MXN). */
  priceMxnCents?: number | null;
  source: PriceSourceStr;
}

export interface PricingProviderInput {
  card: Card;
  productType: ProductType;
  gradeKey: string;
  /** v1.6-finish: acabado pedido; el provider lee el market de ESE acabado. */
  finish: Finish;
}

// ============================================================================
// v1.26 (P-7 ⑤, ARCHITECTURE §4.24e) — fetch FRESCO puntual por carta (on-demand).
// Los `BulkPriceProvider` de arriba solo hacen barrido POR SET; P-7 necesita traer
// el precio FRESCO de un puñado de cartas específicas (publicar + repreciar desde
// el Master Set), acotado por la CUOTA DIARIA del proveedor de paga (nunca un barrido).
// ============================================================================

/**
 * Carta a repreciar FRESCA. `tcgplayerId` (poblado en ①, `Card.tcgplayerId`) es el ancla del lookup
 * puntual del proveedor de paga (PPT). `externalId` (pokemontcg.io) es el ancla del FALLBACK. Las
 * `finishes` son los acabados a refrescar (universo de la carta o el subconjunto que pide el llamador).
 */
export interface FreshCardRef {
  /** `Card.id` LOCAL — clave para el upsert de `PriceReference` (persistMarketReference). */
  cardId: string;
  /** `Card.tcgplayerId` (①) — ancla del lookup puntual PPT; `null` ⇒ el primario no puede pedirla. */
  tcgplayerId: string | null;
  /** `Card.externalId` (pokemontcg.io) — ancla del fetch de FALLBACK. */
  externalId: string;
  /** Acabados a refrescar (>=1). Cada uno produce a lo sumo una fila `market>0`. */
  finishes: Finish[];
}

/**
 * Fila FRESCA por (carta, acabado). El adapter YA validó money-safe: `marketCents` entero > 0 y
 * `finish` mapeado a nuestro enum. El llamador la persiste con `persistMarketReference`.
 */
export interface FreshCardPriceRow {
  cardId: string;
  finish: Finish;
  /** entero de centavos, > 0 (validado por el adapter). */
  marketCents: number;
  /** moneda de ORIGEN (USD → FX+colchón; MXN → sin conversión). */
  currency: 'USD' | 'MXN';
  source: PriceSourceStr;
}

export interface FreshCardPriceResult {
  /** Filas VÁLIDAS por (carta, acabado). Vacío ⇒ nada fresco (el llamador cae a la ref almacenada). */
  rows: FreshCardPriceRow[];
  /** ¿Al menos una petición respondió OK? `false` ante fallo total (money-safe: no borrar precios). */
  requestOk: boolean;
  /** El proveedor de PAGA agotó su CUOTA DIARIA (429 daily) → PARADA; el resto se queda pending. */
  dailyLimited: boolean;
}

/**
 * FreshCardPriceProvider — fetch FRESCO puntual por carta (P-7 ⑤). SEPARADO del `BulkPriceProvider`
 * (barrido por set) y del `PricingProvider` per-carta (bóveda). Implementado por el proveedor de PAGA
 * (PPT, PRIMARIO, keyeado por `tcgplayerId`, respeta la cuota diaria) y por pokemontcg.io (FALLBACK,
 * keyeado por `externalId`). Money-safe: NUNCA inventa un precio; una carta sin market válido NO
 * produce fila (se queda pending). El upsert de `PriceReference` lo hace `PricingService.refreshCardPrices`.
 */
export interface FreshCardPriceProvider {
  readonly source: PriceSourceStr;
  fetchFreshForCards(cards: FreshCardRef[]): Promise<FreshCardPriceResult>;
}

/**
 * PricingProvider — Interfaz intercambiable. ARCHITECTURE §4.1.
 * fetchPrice devuelve el precio (USD o MXN) o null si la fuente no lo tiene.
 */
export interface PricingProvider {
  readonly source: PriceSourceStr;
  supports(productType: ProductType): boolean;
  fetchPrice(input: PricingProviderInput): Promise<PriceQuote | null>;
}

// ============================================================================
// WS-A (v1.14-price-ingest, ARCHITECTURE §4.15b) — Interfaz de INGESTA MASIVA.
// Distinta del `PricingProvider` per-carta de arriba (que se conserva para el
// refresco per-carta de bóveda y los stubs graded/sealed). NO colisiona con él.
// ============================================================================

/**
 * Fila NORMALIZADA por carta+acabado que devuelve un `BulkPriceProvider` (ARCHITECTURE §4.15b).
 * El adapter YA validó/omitió las entradas mal formadas (money-safe) antes de devolverla:
 * `marketCents` es un entero de centavos > 0 y `finish` YA está mapeado a nuestro enum canónico.
 * La resolución carta↔BD (externalId primario, (set,number) fallback) la hace el
 * `PriceIngestService` con estos campos identificadores (ARCHITECTURE §4.15c/§4.15d).
 */
export interface BulkPriceRow {
  /** id pokemontcg.io de la carta (mapeo PRIMARIO → `Card.externalId`, @unique). */
  externalId?: string | null;
  /** mapeo FALLBACK: `(setExternalId, number)` → `Card`. */
  setExternalId?: string | null;
  number?: string | null;
  /**
   * v1.44 (P-47, §4.35) — `Card.id` LOCAL YA RESUELTO por el PROVIDER. Solo lo pobla el
   * `TcgcsvSinglesBulkPriceProvider`, que hace el join EXACTO por `CardProduct.tcgplayerProductId`
   * en la propia lectura (a diferencia de PPT/pokemontcg.io, cuya resolución carta↔BD la hace el
   * `PriceIngestService` por `externalId`/`(set,number)`). Ausente en los demás providers.
   */
  cardId?: string | null;
  /**
   * v1.44 (P-47, §4.35 / M-31, §4.27b) — `CardProduct.id` de la VARIANTE (== un `productId`
   * TCGplayer). Solo lo pobla el `TcgcsvSinglesBulkPriceProvider`; entra en la clave del upsert de
   * `PriceReference` (`source='tcgcsv_singles'`) para que dos productos de la MISMA carta con el
   * MISMO `Finish` (p. ej. set_base holofoil y una promo holofoil) NO colisionen. Ausente/`null`
   * en el fallback PPT/pokemontcg.io (esas filas escriben `cardProductId=null`).
   */
  cardProductId?: string | null;
  /** YA mapeado a nuestro enum (normal|reverse_holo|holofoil|first_edition_holofoil). */
  finish: Finish;
  /** entero de centavos, > 0 (validado por el adapter). */
  marketCents: number;
  /** moneda de ORIGEN del market (defensivo; se verifica en la 1ª corrida, §4.15h). */
  currency: 'USD' | 'MXN';
  /**
   * v1.22-1 (§4.22g candado 2) — ¿el acabado se mapeó vía un ALIAS VERIFICADO
   * (`VERIFIED_FINISH_ALIASES`, espejo estricto de `TCG_KEY_TO_FINISH`) y NO uno SUPUESTO?
   * SOLO las filas con `finishAliasVerified === true` pueden alimentar `pricedFinishesSnapshot`
   * (Señal C) y por ende la lista blanca SEC-A1. El PRECIO se persiste igual con alias SUPUESTO
   * (dato inocuo); el flag distingue lo apto para la lista blanca de lo tolerado solo para el precio.
   *
   * v1.27 (P-13.2, §4.25a-2): las filas del modo `fetchPrintings` FORZADO llevan SIEMPRE `false`
   * (el finish viene de la ETIQUETA del request, no de dato de la carta ⇒ no puede auto-verificarse).
   */
  finishAliasVerified: boolean;
  /**
   * v1.27 (P-13.2, §4.25a-2) — `true` si el `finish` fue atribuido por la ETIQUETA del request del
   * modo por-impresión (`fetchPrintings`/`printing=…`), NO por dato de la carta. Estas filas SIRVEN
   * para PRECIOS (es exactamente lo que produce la `PriceReference` propia de la reverse, P-15) pero
   * **jamás son evidencia estructural**: el ingest NO las escribe en `pricedFinishesSnapshot`
   * (defensa en profundidad: aunque el snapshot ya no compone, no debe quedar envenenado).
   * Ausente/`false` = fila del modo lista (primaryPrinting/llave por-acabado del dato de la carta).
   */
  forcedPrinting?: boolean;
  /**
   * §PPT-1 (PPT-MEMORIA-TECHO) — `tcgPlayerId` EXACTO de la entrada de PPT (entero > 0). ÚNICA llave con
   * la que el ingest de PPT liga una fila a una carta (= `CardProduct.tcgplayerProductId` set_base o
   * `Card.tcgplayerId`). `externalId`/`number` quedan solo como observabilidad: JAMÁS casan carta.
   */
  tcgPlayerId?: number | null;
  /**
   * §PPT-3 — `variants[impresión].conditionUsed` ≠ Near Mint ⇒ `true`. La fila se cuenta (`nonNm`) y NO
   * se persiste como precio. Ausente/`false` = Near Mint (o el proveedor no declara condición).
   */
  nonNm?: boolean;
  /**
   * §PPT-24 — la fila viene de un alias que solo vale si el PRODUCTO casado (PPT-1) tiene este acabado en
   * `CardProduct.finishes` («Unlimited Holofoil» ⇒ `holofoil`). El ingest la descarta si no se confirma.
   */
  requiresProductFinish?: Finish;
  /**
   * §PRECIO-EVIDENCIA PE-1 — low/mid/high/market del feed en centavos USD, SOLO del proveedor `tcgcsv_singles`. La regla de evidencia
   * (`PriceEvidenceService`) los lee ANTES de persistir y decide qué número emite (`marketCents` = market, o el mid en `sin_respaldo`/`sin_verificar`).
   */
  evidence?: RowEvidence;
}

/** §PRECIO-EVIDENCIA PE-1: lo que el feed trajo de ESTA fila (centavos USD; `null` = ausente o inválido). */
export interface RowEvidence {
  tcgplayerProductId: number;
  marketCents: number;
  lowCents: number | null;
  midCents: number | null;
  highCents: number | null;
}

/**
 * ⚠️ **v1.65 (QA IMPORTANTE-3) — «este set NO se repreció, y hay que MIRARLO».**
 *
 * Un `BulkPriceResult` vacío es ambiguo: puede ser *«el proveedor no tiene precios nuevos»* (normal,
 * aburrido) o *«no supe ni a qué grupo remoto corresponde este set»* (un set entero **congelado**
 * indefinidamente). Los dos casos son money-safe —no se inventa ni se borra ningún precio— pero el
 * segundo **necesita a un humano** y hasta ahora sólo dejaba un `warn` en logs, que nadie lee.
 *
 * Esta señal viaja en el resultado para que `PriceIngestService` la convierta en una fila de
 * `AuditLog` (`pricing.set_unresolved`), visible en `GET /api/v1/admin/audit-log?action=…` **sin
 * abrir los logs del servidor**. ⛔ NO cambia ninguna decisión de dinero: es puramente observabilidad.
 */
export interface SetUnresolvedSignal {
  /** En qué paso se perdió el set. Hoy sólo hay uno; nombrarlo evita que el siguiente lo reutilice mal. */
  stage: 'group_id';
  /**
   * `ambiguous`     — hubo varios grupos candidatos y NO se adivina (money-safe).
   * `no_match`      — ningún grupo remoto empató con el nombre del set.
   * `lookup_failed` — el upstream falló al listar grupos (TRANSITORIO: se reintenta solo).
   */
  reason: 'ambiguous' | 'no_match' | 'lookup_failed';
  /** Nombre LOCAL del set (lo que el operador ve en el catálogo). */
  setName: string;
  /** Nº de candidatos del peldaño que quedó ambiguo (ausente si no aplica). */
  candidates?: number;
  /** Hasta 5 nombres de los grupos candidatos: es lo que permite arreglarlo sin depurar. */
  candidateNames?: string[];
  /** Mensaje del fallo cuando `reason='lookup_failed'`. */
  detail?: string;
}

export interface BulkPriceResult {
  /** Filas VÁLIDAS por (carta, acabado). */
  rows: BulkPriceRow[];
  /** Entradas crudas recibidas del proveedor (observabilidad). */
  fetchedRaw: number;
  /** Entradas OMITIDAS por el mapeo defensivo del adapter (money-safe). */
  skipped: number;
  /** §12: variantes no emitidas por una regla (hoy solo `b3_unverified`: grupo B3 sin confirmar y 0 referencias TCGCSV previas). Ya contadas en `skipped`. */
  omitted?: { reason: 'b3_unverified'; count: number }[];
  /**
   * v1.22-1 (§4.22g) — ¿la CORRIDA fue EXITOSA (al menos una página del proveedor respondió OK)?
   * Gobierna el REEMPLAZO money-safe de `pricedFinishesSnapshot`: solo se tocan snapshots si
   * `requestOk && rows.length > 0`. Ante fallo total (ninguna página OK), 0 filas o modo
   * sample-only, NO se toca ningún snapshot (mismo criterio con que hoy no se borran precios ante
   * un fallo transitorio). Opcional por compat con stubs previos: `undefined` se trata como fallo.
   */
  requestOk?: boolean;
  /**
   * WS-A fix-ppt (2026-08-19) — el proveedor de PAGA agotó su cuota DIARIA (429 `limitType:daily`).
   * Es la señal de PARADA: el orquestador debe DETENER el barrido (no reintentar hasta 00:00 UTC) y
   * reportar los sets pendientes. Independiente de `requestOk` (puede haber traído filas de páginas
   * previas antes de toparse con el límite). `undefined`/`false` = la cuota diaria no se agotó.
   */
  dailyLimited?: boolean;
  /**
   * WS-A fix-ppt (N-11) — presupuesto diario vivo restante (`X-RateLimit-Daily-Remaining` de la
   * última respuesta), para la barra de progreso del sync. `null`/`undefined` = el proveedor no lo
   * reportó o no aplica (proveedor legacy).
   */
  dailyRemaining?: number | null;
  /**
   * v1.65 (QA IMPORTANTE-3) — el set **no se pudo mapear** a su fuente remota ⇒ no se repreciará
   * hasta que alguien lo arregle. Ausente = el set sí se mapeó (aunque haya devuelto 0 filas).
   * El llamador la convierte en señal VISIBLE (AuditLog); ver `SetUnresolvedSignal`.
   */
  setUnresolved?: SetUnresolvedSignal;
  /**
   * §PPT-25/26/27 — contadores de descarte del mapeo (PPT): `badId`, `badPrice`, `condMissing`, `noFinish`,
   * `noMarket`, `foreignSet`, `notObject`. Solo el proveedor PPT los puebla.
   */
  counters?: { notObject: number; foreignSet: number; noFinish: number; noMarket: number; badId: number; badPrice: number; condMissing: number };
}

/**
 * BulkPriceProvider — proveedor de descarga MASIVA de precios por SET (ARCHITECTURE §4.15b).
 * El adapter mapea el payload crudo → `BulkPriceRow[]` DEFENSIVAMENTE (valida y OMITE entradas
 * mal formadas ANTES de devolver: nunca NaN/negativo/cero/acabado desconocido).
 */
export interface BulkPriceProvider {
  readonly source: PriceSource;
  fetchPricesForSet(input: BulkFetchInput): Promise<BulkPriceResult>;
}

/**
 * Entrada de `fetchPricesForSet`. `set` es lo único obligatorio (compat con el legacy). Los demás
 * campos los rellena el `PriceIngestService` SOLO para el proveedor de paga (PokemonPriceTracker);
 * el proveedor legacy (pokemontcg_io) los IGNORA.
 */
export interface BulkFetchInput {
  set: CardSet;
  /**
   * WS-A fix-ppt — `setId` REAL de PokemonPriceTracker (GroupId/slug), resuelto por `PptSetMapper` y
   * cacheado en `CardSet.pptSetId`. PPT lo usa como `setId`; JAMÁS el `externalId` de pokemontcg.io
   * (esa era la causa raíz del "0 entradas"). `null`/ausente en un set SIN mapeo → PPT no pide nada.
   */
  providerSetId?: string | null;
  /**
   * WS-A fix-ppt — scope PARCIAL (set < 2020): filtro `minPrice` de la API (en la unidad del
   * proveedor) para NO traer el bulk de comunes a nivel de origen. Ausente = sin filtro de precio.
   */
  minPrice?: string | null;
  /**
   * WS-A fix-ppt — traer las VARIANTES por impresión (Normal / Reverse Holofoil / Holofoil) con un
   * request por impresión (`printing=…`), para poblar reverse holo. Cuesta ≈2-3× por set → solo se
   * activa por dial. Ausente/false = un solo barrido usando `prices.primaryPrinting`.
   */
  fetchPrintings?: boolean;
}

/**
 * WS-A (§4.15d) — Normaliza una variante/acabado CRUDO del proveedor de paga a nuestro enum
 * `Finish`, o `null` si es DESCONOCIDA (money-safe: NUNCA se atribuye un precio holo a `normal`;
 * variante desconocida → se OMITE la fila). La normalización quita mayúsculas y todo lo no
 * alfanumérico, para tolerar `"Reverse Holo"`, `"reverse_holo"`, `"reverseHolofoil"`, etc.
 *
 * SUPUESTO (a verificar en la 1ª corrida en Railway, §4.15h): estas son las llaves reales de
 * `tcgplayer.prices` (mirror de TCG_KEY_TO_FINISH) MÁS alias probables del proveedor de paga. El
 * `1st Edition` NORMAL (sin holo) NO tiene enum propio y se OMITE (conservador). Si la 1ª corrida
 * revela otros nombres de variante, se AMPLÍA este mapa (no se relaja a "desconocido → normal").
 */
const BULK_VARIANT_TO_FINISH: Record<string, Finish> = {
  // Llaves reales de tcgplayer.prices (mirror de TCG_KEY_TO_FINISH):
  normal: 'normal',
  holofoil: 'holofoil',
  reverseholofoil: 'reverse_holo',
  '1steditionholofoil': 'first_edition_holofoil',
  // Alias legibles / probables del proveedor de paga (SUPUESTO — verificar 1ª corrida):
  holo: 'holofoil',
  foil: 'holofoil',
  reverse: 'reverse_holo',
  reverseholo: 'reverse_holo',
  firsteditionholofoil: 'first_edition_holofoil',
  '1steditionholo': 'first_edition_holofoil',
  firsteditionholo: 'first_edition_holofoil',
  // §PPT-24: «Unlimited Holofoil» (Base/WotC) = holofoil. SOLO aquí (no en VERIFIED_FINISH_ALIASES: no alimenta
  // `availableFinishes`) y SOLO si el producto casado tiene `holofoil` en `CardProduct.finishes` (lo exige el
  // ingest vía `BulkPriceRow.requiresProductFinish`); sobre un producto 1st Edition ⇒ sin fila.
  unlimitedholofoil: 'holofoil',
};

/** §PPT-24: llave normalizada de la impresión que exige confirmar el acabado en el producto casado. */
export const PRODUCT_CONFIRMED_ALIASES: Readonly<Record<string, Finish>> = { unlimitedholofoil: 'holofoil' };
export function productConfirmedFinish(raw: unknown): Finish | null {
  if (typeof raw !== 'string') return null;
  return PRODUCT_CONFIRMED_ALIASES[raw.toLowerCase().replace(/[^a-z0-9]/g, '')] ?? null;
}

/** Normaliza el nombre de variante crudo (quita mayúsculas y no-alfanuméricos). */
export function normalizeFinishAlias(raw: unknown): Finish | null {
  if (typeof raw !== 'string') return null;
  const key = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
  return BULK_VARIANT_TO_FINISH[key] ?? null;
}

/**
 * v1.22-1 (ARCHITECTURE §4.22g, candado 2) — ESPEJO ESTRICTO de `TCG_KEY_TO_FINISH` (las llaves
 * REALES de `tcgplayer.prices`), SIN los alias marcados SUPUESTO de `BULK_VARIANT_TO_FINISH`
 * (`foil`, `holo`, `reverse`, `reverseholo`, `firsteditionholo…`). Las llaves están normalizadas
 * igual que `normalizeFinishAlias` (minúsculas, sin no-alfanuméricos) para tolerar
 * `"Reverse Holo"`, `"reverseHolofoil"`, `"reverse_holofoil"`, etc.
 *
 * SOLO estos alias VERIFICADOS pueden alimentar `pricedFinishesSnapshot` (Señal C) y por tanto la
 * lista blanca SEC-A1 `Card.availableFinishes`. Un `foil` SUPUESTO mal mapeado NO grabará un
 * `holofoil` inexistente permanente en la lista blanca (candado anti-invención). Cuando la 1ª
 * corrida CONFIRME un alias SUPUESTO (S-C2), se PROMUEVE aquí; hasta entonces solo alimenta el
 * precio (`PriceReference`), nunca la lista blanca.
 */
export const VERIFIED_FINISH_ALIASES: Record<string, Finish> = {
  normal: 'normal',
  holofoil: 'holofoil',
  reverseholofoil: 'reverse_holo',
  '1steditionholofoil': 'first_edition_holofoil',
};

/**
 * v1.22-1 (§4.22g candado 2/3) — Normaliza un `printing`/variante CRUDO del proveedor SOLO si es un
 * ALIAS VERIFICADO; devuelve `null` para cualquier alias SUPUESTO o desconocido (anti-invención:
 * NUNCA se atribuye a `normal`, jamás pinta una casilla de relleno). Es MÁS estricto que
 * `normalizeFinishAlias` (que sigue tolerante para el PRECIO). El llamador fija
 * `finishAliasVerified = normalizeVerifiedFinishAlias(raw) !== null`.
 */
export function normalizeVerifiedFinishAlias(raw: unknown): Finish | null {
  if (typeof raw !== 'string') return null;
  const key = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
  return VERIFIED_FINISH_ALIASES[key] ?? null;
}

/**
 * v1.26 (ARCHITECTURE §4.24a, paso 4) — mapeo ESTRICTO del `subTypeName` de TCGCSV → `Finish`, la
 * fuente ESTRUCTURAL autoritativa (espejo de TCGplayer). Llaves normalizadas (minúsculas, sin
 * no-alfanuméricos) para tolerar `"Reverse Holofoil"`/`"reverse holofoil"`. Es la ÚNICA vía por la
 * que un `subTypeName` alimenta `Card.structuralFinishes`; un valor DESCONOCIDO/no mapeable devuelve
 * `null` ⇒ se OMITE (candado anti-invención §4.24a: JAMÁS se atribuye a `normal`, nunca una casilla
 * de relleno). NO depende de `marketPrice`: la ESTRUCTURA es la presencia de la fila, no su precio.
 */
export const TCGCSV_SUBTYPE_TO_FINISH: Record<string, Finish> = {
  normal: 'normal',
  holofoil: 'holofoil',
  reverseholofoil: 'reverse_holo',
  '1steditionholofoil': 'first_edition_holofoil',
  // §AUTO-ENLACE fase 4 (Q1 = A, dueño 2026-11-27): las dos ediciones de WotC, cada una con SU precio. «Unlimited» es la edición normal.
  '1stedition': 'first_edition',
  unlimited: 'normal',
  unlimitedholofoil: 'holofoil',
};

/** Subtipos que son ALIAS de otro acabado (`Unlimited*`): ante un producto con el nombre canónico Y el alias del mismo acabado manda el canónico. */
export const TCGCSV_ALIAS_SUBTYPES: ReadonlySet<string> = new Set(['unlimited', 'unlimitedholofoil']);

/**
 * v1.26 (§4.24a, paso 4) — Normaliza UN `subTypeName` crudo de TCGCSV a su `Finish`, o `null` si es
 * desconocido/no mapeable (se OMITE; nunca se inventa). Estructura ≠ precio: NO mira `marketPrice`.
 */
export function tcgcsvSubTypeToFinish(subTypeName: unknown): Finish | null {
  if (typeof subTypeName !== 'string') return null;
  const key = subTypeName.toLowerCase().replace(/[^a-z0-9]/g, '');
  return TCGCSV_SUBTYPE_TO_FINISH[key] ?? null;
}

/**
 * v1.26 (§4.24a, paso 4) — deriva `structuralFinishes` de UNA carta a partir de los `subTypeName`
 * que TCGCSV reportó para ella (unidos por número de carta, ver resolver). Mapea cada uno con
 * `tcgcsvSubTypeToFinish` (OMITE los desconocidos), deduplica y devuelve en orden canónico
 * `FINISH_ORDER`. NUNCA inventa un acabado ni añade `normal` de relleno; un `subTypeName` con
 * `marketPrice: null` SIGUE contando (estructura ≠ precio). Puede devolver `[]` (todos desconocidos)
 * ⇒ el llamador NO escribe (conserva el valor previo; money-safe).
 */
export function deriveStructuralFinishes(subTypeNames: Iterable<unknown>): Finish[] {
  const found = new Set<Finish>();
  for (const raw of subTypeNames) {
    const finish = tcgcsvSubTypeToFinish(raw);
    if (finish) found.add(finish);
  }
  return orderFinishes(found);
}

/**
 * P-6 (2026-08-18) — VARIANTES de formato del número de carta, para el fallback `(set, number)`
 * de `PriceIngestService.resolveCardId`. `Card.number` viene de pokemontcg.io (`"104"`, `"TG01"`,
 * `"SV107"`), pero el proveedor de paga publica `cardNumber` y puede darlo con el total del set
 * (`"104/159"`) o con ceros a la izquierda (`"004"`). Se devuelven las formas EQUIVALENTES del
 * mismo número, SIN el valor exacto (que el llamador ya probó) y sin inventar cartas nuevas:
 *
 *   "104/159" → ["104"]      (se corta el total del set)
 *   "004"     → ["4", "04"]  (nuestro catálogo pudo guardarlo sin relleno)
 *   "4"       → ["04", "004"] (o con relleno)
 *
 * Money-safe: es solo un conjunto de CANDIDATOS; el llamador exige coincidencia ÚNICA dentro del
 * set antes de atribuir un precio (si dos cartas casan, se omite en vez de adivinar).
 */
export function cardNumberVariants(raw: string): string[] {
  const exact = raw.trim();
  if (exact === '') return [];
  const out = new Set<string>();
  const seeds = new Set<string>([exact]);

  // `"104/159"` → `"104"` (el proveedor anexa el total del set).
  const slash = exact.indexOf('/');
  if (slash > 0) seeds.add(exact.slice(0, slash).trim());

  for (const seed of seeds) {
    out.add(seed);
    // Solo se juega con el relleno de ceros en números PUROS (`"004"`), nunca en `"TG01"`/`"SV107"`.
    if (!/^\d+$/.test(seed)) continue;
    const bare = String(Number(seed));
    out.add(bare);
    if (bare.length <= 2) out.add(bare.padStart(2, '0'));
    if (bare.length <= 3) out.add(bare.padStart(3, '0'));
  }

  out.delete(exact);
  return [...out];
}

// ============================================================================
// v1.19-sealed-tcgcsv (ARCHITECTURE §4.19b) — Interfaz de INGESTA del SELLADO.
// SEPARADA del `BulkPriceProvider` de cartas: el sellado se keyea por
// `tcgplayerProductId` (M-23) y no tiene Card remota que resolver (forzar la
// interfaz de cartas obligaría a campos sin sentido: finish, externalId).
// ============================================================================

/** Grupo TCGCSV (≈ set/expansión) para el explorador de curación M2. */
export interface TcgcsvGroupRef {
  groupId: number;
  name: string;
  abbreviation?: string;
  publishedOn?: string;
  /** §MOTOR-CARTAS B6: el nombre crudo excede su tope ⇒ no se crea ningún set de este grupo. */
  nameTooLong?: true;
  /** §MOTOR-CARTAS B6: nombre crudo fuera de tope o con caracteres de control ⇒ nunca pisa un nombre existente. */
  nameInvalid?: true;
}

/** Producto SELLADO de un grupo TCGCSV para el explorador de curación M2. */
export interface TcgcsvProductRef {
  productId: number;
  name: string;
  cleanName?: string;
  imageUrl?: string;
  /** §FOTO FT-20: UPC del producto si TCGCSV lo trae en `extendedData` (NO MEDIDO contra TCGCSV real). */
  upc?: string;
}

/**
 * v1.26 (§4.24a) — Producto de CARTA (single) de un grupo TCGCSV para el resolver estructural.
 * `number` = `extendedData.Number` (p. ej. `"057/191"`) o `null` si el producto no lo trae (sellado
 * u otro). El resolver une `subTypeName` por ESTE número de carta, robusto a que una carta se
 * represente como varias filas bajo un `productId` O como `productId`s separados por impresión.
 */
export interface TcgcsvSingleProductRef {
  productId: number;
  name: string;
  number: string | null;
}

/**
 * P-PROMOS (ARCHITECTURE §5.12) — producto de un grupo TCGCSV con lo necesario para CREAR la carta (nombre crudo,
 * `Number`, `Rarity`, `imageUrl`). `number`/`rarity`/`imageUrl` son `null` cuando la fuente no los trae.
 */
export interface TcgcsvCardProductRef {
  productId: number;
  name: string;
  number: string | null;
  rarity: string | null;
  imageUrl: string | null;
  /** §MOTOR-CARTAS B6 — `extendedData` de carta (`HP`, `Card Type`, `Stage`, `CardText`, `Attack 1..4`). Ausente ⇒ no viaja. */
  hp?: string | null;
  cardType?: string | null;
  stage?: string | null;
  cardText?: string | null;
  attacks?: string[];
  /** §MOTOR-CARTAS B6: producto descartado por dato hostil o no representable; viaja SIN nombre ni número (inerte) para poder reportarlo. */
  reject?: TcgcsvRejectReason;
  /** §MOTOR-CARTAS B6: algún texto largo excede su tope y se ignoró ⇒ `contentKey` nulo. */
  textTooLong?: true;
}

export type TcgcsvRejectReason = 'field_too_long' | 'invalid_text' | 'number_out_of_range';

/**
 * v1.26 (§4.24a) — Fila de PRECIO cruda de TCGCSV que aporta ESTRUCTURA vía su `subTypeName`. El
 * `marketPrice` puede ser `null` (estructura ≠ precio); el resolver NO lo usa para decidir estructura.
 */
export interface TcgcsvPriceRow {
  productId: number;
  subTypeName: string | null;
  marketPrice: number | null;
  /** §PRECIO-EVIDENCIA PE-1: low/mid/high del feed (USD, tal cual); ausentes/no numéricos ⇒ `null`. Solo los lee la regla de evidencia. */
  lowPrice?: number | null;
  midPrice?: number | null;
  highPrice?: number | null;
}

/**
 * Fila NORMALIZADA por producto sellado que devuelve el `SealedBulkPriceProvider`.
 * El adapter YA validó/omitió (money-safe): `subTypeName !== 'Normal'` u market
 * inválido (ausente/NaN/<=0, incluso tras el fallback mid) → la fila NO existe.
 */
export interface SealedPriceRow {
  /** productId de TCGplayer/TCGCSV (clave del mapeo M-23). */
  tcgplayerProductId: number;
  /** entero de centavos USD, > 0 (validado por el adapter). */
  marketCents: number;
  /** Observabilidad: true si el precio salió de midPrice (fallback marketPrice→midPrice, §4.19d). */
  usedFallbackMid: boolean;
  /** TCGCSV publica SIEMPRE USD (precios TCGplayer) → el ingest aplica FX+colchón. */
  currency: 'USD';
}

export interface SealedBulkPriceResult {
  /** Filas VÁLIDAS por producto (sub-tipo base 'Normal'). */
  rows: SealedPriceRow[];
  /** Entradas crudas recibidas del remoto (observabilidad). */
  fetchedRaw: number;
  /** Entradas OMITIDAS por el mapeo defensivo del adapter (money-safe). */
  skipped: number;
}

/**
 * SealedBulkPriceProvider — proveedor de la referencia de mercado del SELLADO
 * (ARCHITECTURE §4.19b). `listGroups`/`listSealedProducts` sirven al explorador
 * de curación M2 (proxy read-only); `fetchSealedPricesForGroup` al ingest.
 */
export interface SealedBulkPriceProvider {
  readonly source: PriceSource; // 'tcgcsv' (M-23)
  listGroups(): Promise<TcgcsvGroupRef[]>;
  listSealedProducts(groupId: number): Promise<TcgcsvProductRef[]>;
  fetchSealedPricesForGroup(groupId: number): Promise<SealedBulkPriceResult>;
}

/**
 * v1.19-sealed-tcgcsv (§4.19d) — gradeKey del sellado de MERCADO: `sealed:tcg:<productId>`.
 * Motivo: el legacy `buildGradeKey → 'sealed'` colisionaría en el unique de PriceReference
 * cuando DOS productos sellados distintos (ETB y booster box del mismo set) están anclados a
 * la MISMA Card. `buildGradeKey` NO cambia: `'sealed'` sigue siendo el gradeKey del override
 * MANUAL del admin. (v1.28 §4.26g: el costo de APORTACIÓN de sellado dejó de valuar por el
 * legacy 'sealed' — ahora rutea por esta clave de mercado vía el resolver H-1.)
 */
export function sealedMarketGradeKey(tcgplayerProductId: number): string {
  return `sealed:tcg:${tcgplayerProductId}`;
}

/**
 * v1.53 (§4.40.4, **MONEY**) — **input ESTRICTO de `buildGradeKey`: unión discriminada.**
 *
 * El compilador es la primera de las dos guardas: con esta forma **no se puede expresar** una
 * graduada sin empresa y sin grado. La rama `graded` exige los DOS campos (no opcionales, no
 * nullable) y la rama `sealed` **no admite** campos de grado.
 *
 * ⚠️ `rawCondition` sí sigue siendo opcional y su `?? 'NM'` se conserva: **no es identidad
 * inventada**, es el único valor que el negocio acepta (`ACCEPTED_RAW_CONDITIONS`, `PROJECT.md` §E
 * «la condición es fija en Near Mint (NM), único grado que compramos»). Lo que se retira es el
 * `?? 'PSA'` / `?? '10'`, que elegía **el grado más caro** por una carta cuyo grado nunca se preguntó.
 */
export type GradeKeyInput =
  | { productType: 'raw'; rawCondition?: RawCondition | string | null }
  | { productType: 'graded'; gradingCompany: GradingCompany | string; gradeValue: string }
  | { productType: 'sealed' };

/**
 * v1.53 (§4.40.4) — forma **CRUDA** tal y como sale de la BD: en `InventoryItem` las columnas de
 * graduación son `GradingCompany | null` / `String | null`, así que una fila **puede** no tener
 * identidad de slab (las creó `convertToInventory`, §9 D-BG-3). Es el input de `tryBuildGradeKey`:
 * el único sitio donde esa incompletitud es representable, y siempre con salida `null`.
 */
export type LooseGradeKeyInput = {
  productType: ProductType;
  rawCondition?: string | null;
  gradingCompany?: string | null;
  gradeValue?: string | null;
};

/**
 * v1.53 (§4.40.4, **MONEY**) — se intentó construir la clave de precio de una carta **graduada**
 * cuya identidad de slab (empresa + grado) no está capturada.
 *
 * **Por qué es un `throw` y no un default.** Hasta v1.52 esta función rellenaba el hueco con
 * `` `graded:${gradingCompany ?? 'PSA'}:${gradeValue ?? '10'}` ``, o sea que **toda** graduada sin
 * identidad se valuaba contra `graded:PSA:10` — **el grado más caro que existe**. Un default aquí no
 * es neutro: es fail-open, y elige el máximo. Misma doctrina que `GRADED_INTENT_REQUIRED`
 * (`common/error-codes.ts`): *un default sería FAIL-OPEN… se acepta un breaking chico a cambio de
 * que la ambigüedad sea imposible de expresar.*
 *
 * No es una `BusinessException`: `pricing.types.ts` es un módulo puro (sin Nest). Si esto escapa por
 * HTTP es un **500 honesto** — señal de que un camino de dinero recibió una identidad incompleta que
 * su propia validación debió rechazar antes. Los caminos de LECTURA no deben verla nunca: usan
 * `tryBuildGradeKey` y degradan a `precio_pendiente`.
 */
export class IncompleteGradeIdentityError extends Error {
  constructor(readonly gradingCompany?: string | null, readonly gradeValue?: string | null) {
    super(
      'Cannot build a grade key for a graded item without grading company and grade value ' +
        '(ARCHITECTURE §4.40.4): a default would price it as PSA 10, the most expensive grade.',
    );
    this.name = 'IncompleteGradeIdentityError';
  }
}

/** `''` / `'   '` / `null` / `undefined` son todos AUSENCIA de identidad (D-BG-4: la columna es texto libre). */
function presentIdentity(v?: string | null): v is string {
  return typeof v === 'string' && v.trim() !== '';
}

/**
 * Normaliza el gradeKey usado en PriceReference (ARCHITECTURE §3.2).
 *
 * v1.53 (§4.40.4, **MONEY**) — **la variante que LANZA. Es la del camino del dinero**: cotización de
 * buylist, creación de solicitud, alta/edición de inventario y override de precio. Antes rellenaba
 * empresa y grado con `PSA`/`10` cuando no venían; ese default se retiró (ver
 * `IncompleteGradeIdentityError`).
 *
 * Para leer/pintar (bóveda, catálogo, agregados de admin, `price-sync`, `price-ingest`, export) la
 * función es **`tryBuildGradeKey`**, que devuelve `null` ⇒ **sin referencia ⇒ `precio_pendiente`**.
 * Jamás un default, jamás MX$0, jamás un precio inventado (`PROJECT.md` §E.1, §4.36).
 */
export function buildGradeKey(input: GradeKeyInput): string {
  switch (input.productType) {
    case 'raw':
      // `?? 'NM'`: único valor aceptado por el negocio, no identidad inventada (ver `GradeKeyInput`).
      return `raw:${input.rawCondition ?? 'NM'}`;
    case 'graded':
      // Segunda guarda, en RUNTIME: el tipo ya lo impide, pero una fila de BD casteada o un caller
      // en JS sí pueden traer `null`. Se cae con nombre y apellido en vez de firmar un PSA 10.
      if (!presentIdentity(input.gradingCompany) || !presentIdentity(input.gradeValue)) {
        throw new IncompleteGradeIdentityError(input.gradingCompany, input.gradeValue);
      }
      return `graded:${input.gradingCompany}:${input.gradeValue}`;
    case 'sealed':
      // §4.40.4(d): `'sealed'` sigue siendo, por diseño, la clave del override MANUAL del admin
      // (§4.19d). La clave de MERCADO por producto es `sealedMarketGradeKey()`.
      return 'sealed';
    default:
      return 'unknown';
  }
}

/**
 * v1.53 (§4.40.4, **MONEY**) — **la variante TOLERANTE. Es la del camino de LECTURA**, y su `null`
 * tiene un significado normativo único: **NO HAY REFERENCIA ⇒ `precio_pendiente` / «—»**.
 *
 * **Por qué existe** (y por qué no basta con `buildGradeKey`): un `throw` desde un constructor de
 * claves puro, llamado en bucles de listado (catálogo, bóveda, dashboards de admin, `price-sync`),
 * convertiría un dato incompleto en un **500 en una página que hoy renderiza** — cambiaría un error
 * de dinero por una caída de servicio. §4.40.4(b).
 *
 * **Lo que un caller NO puede hacer con el `null`**: rellenarlo. Ni con `?? 'PSA'`, ni con
 * `?? 'graded:PSA:10'`, ni con MX$0. `null` ⇒ la pieza no tiene precio derivable y se dice.
 *
 * **Efecto deliberado** (§4.40.4c): las piezas graduadas nacidas sin identidad de slab
 * (`convertToInventory`, §9 D-BG-3) dejan de valuarse como PSA 10 y pasan a `pending`. No es una
 * regresión: es que **por primera vez dicen la verdad**, y un `pending` visible entra a la cola del
 * dueño mientras un PSA 10 silencioso no se descubre nunca.
 */
export function tryBuildGradeKey(input: LooseGradeKeyInput): string | null {
  switch (input.productType) {
    case 'raw':
      return `raw:${input.rawCondition ?? 'NM'}`;
    case 'graded':
      if (!presentIdentity(input.gradingCompany) || !presentIdentity(input.gradeValue)) return null;
      return `graded:${input.gradingCompany}:${input.gradeValue}`;
    case 'sealed':
      return 'sealed';
    default:
      return null;
  }
}

/**
 * v1.50.3-g (**SEC-M43-4**, §4.38l.4.13 · `API_CONTRACT` §M2) — **¿es `gradeKey` una clave que este
 * sistema puede GENERAR?**
 *
 * Es la inversa de `buildGradeKey` + `sealedMarketGradeKey`, y vive pegada a ellas a propósito: si
 * alguien cambia la forma de una clave, las dos mitades están a la vista en el mismo archivo. El blue
 * team midió que `POST /admin/pricing/override` con `gradeKey:"graded:PSA:11"` respondía **`200`** y
 * **creaba una fila de precio para un grado que no existe** — dinero con una clave que ninguna pieza
 * puede llevar, invisible para toda lectura y para el operador.
 *
 * ⚠️ **El rango de grados es una regla de NEGOCIO, no un espejo del schema** (`InventoryItem.gradeValue`
 * es `String` libre): las escalas de PSA y CGC llegan **hasta 10**, con medios grados en CGC/BGS. Por eso
 * se declara aquí, literal, en vez de derivarse de nada. Ensancharla es una decisión, no un `Object.values`.
 */
const CANONICAL_GRADE_VALUE = /^(?:10|[1-9](?:\.5)?)$/;

/** `sealed:tcg:<productId>` — el productId de TCGplayer es un entero positivo. */
const CANONICAL_SEALED_MARKET_KEY = /^sealed:tcg:[1-9]\d*$/;

export function isCanonicalGradeKey(productType: ProductType, gradeKey: string): boolean {
  switch (productType) {
    case 'raw':
      // `buildGradeKey` produce `raw:<RawCondition>`, y el marketplace solo opera NM (`PROJECT.md` §H).
      return (ACCEPTED_RAW_CONDITIONS as readonly string[]).some((c) => gradeKey === `raw:${c}`);
    case 'graded': {
      const parts = gradeKey.split(':');
      return (
        parts.length === 3 &&
        parts[0] === 'graded' &&
        (GRADING_COMPANY_VALUES as readonly string[]).includes(parts[1]) &&
        CANONICAL_GRADE_VALUE.test(parts[2])
      );
    }
    case 'sealed':
      // Las DOS claves legítimas: la legacy del override manual (`'sealed'`, §4.19d) y la de mercado
      // por producto TCGplayer.
      return gradeKey === 'sealed' || CANONICAL_SEALED_MARKET_KEY.test(gradeKey);
    default:
      return false;
  }
}
