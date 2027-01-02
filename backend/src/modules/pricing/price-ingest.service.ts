import { isTcgcsvOrigin } from '../catalog/tcgcsv-card-name';
import { promoGroupFor } from '../catalog/promo-set-groups';
import { isDefaultVersion, pieceVersionOf } from '../../common/card-version';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CardSet, Finish, Prisma, ProductType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { SettingKey } from '../settings/settings.constants';
import { PptSyncStateService } from './ppt-sync-state.service';
import { EvidenceInfo, PriceEvidenceService } from './price-evidence.service';
import { isPptLinkAnchor, MONEY_REF_WHERE, NORMAL_CARD_REF_WHERE, PPT_MAX_TCG_ID, PricingService } from './pricing.service';
import { withPriceWriteShared } from './price-write-lock';

/** Filas de mercado por transacción de la ingesta de un set (candado compartido de precios, §PRICE-PATTERN 6.6). */
const PRICE_WRITE_CHUNK = 100;
import { resolveEstimateFinish } from './graded-finish-scope';
import { BulkFetchInput, BulkPriceProvider, BulkPriceRow, cardNumberVariants } from './pricing.types';
import {
  GradedFormat,
  PokemonPriceTrackerBulkProvider,
  pptSameQuote,
} from './providers/pokemonpricetracker-bulk.provider';
import { PokemonTcgIoBulkProvider } from './providers/pokemontcg-io-bulk.provider';
import { TcgcsvSinglesBulkPriceProvider } from './providers/tcgcsv-singles-bulk.provider';
import { isPokemonTcgRetired } from '../catalog/catalog-source';
import { isRetainedRow, tcgcsvPersistInput } from './providers/tcgcsv-group-match';
import { StampedIngestService } from './stamped-ingest.service';
// v1.91⟨precios⟩ (M-75, §PRE.A/6): TCGdex (tcgdex+cardmarket) + cola de revisión del candado.
import { TcgdexBulkProvider } from './providers/tcgdex-bulk.provider';
import { EvidenceBrakeOpts, PriceReviewService } from './price-review.service';
import { decideLock, DEFAULT_PRICE_JUMP_FACTOR, jumpFactorMilli, validatePriceJumpFactor } from '../../common/robust-market';
import { EVIDENCE_JUMP_FACTOR, brakeDecision } from './price-evidence';
import { variantKey } from '../../common/variant-key';
import { orderFinishes } from '../../common/card-order';
// v1.51.19 (BL-25, §4.39m.8): disparador (c). El puerto es @Global; NO se importa `InventoryModule`.
import {
  INVENTORY_PUBLISH_PORT,
  InventoryPublishPort,
  VariantPublishRef,
} from '../inventory/inventory-publish.port';
// H-1 (§4.36.6): «presente ⇔ > 0» en UN solo predicado compartido.
import { manualSaleOf, SEALED_SALE_PRICE_INCLUDE, usdToMxnCents } from '../../common/money';
import { saleQueueKeyOf } from './sale-queue-key';
// v1.50.3 (§4.38m.2): la fecha de negocio del gate de EVIDENCIA — la MISMA que usa la lectura.
import { businessDateCdmx } from '../../common/graded-estimate';
import {
  GRADED_TURN_CYCLE_DAYS,
  cycleProjection,
  daysBetweenYmd,
  estimateSetCredits,
  orderDueSets,
  psaCycleShortReason,
  ymdOfDbDate,
  overdueRefYmd,
} from './graded-turns';
import { SpendAlertsService } from '../spend-alerts/spend-alerts.service';
import { GradedSetScanOutcome } from '@prisma/client';

/** v1.113⟨portada⟩ (§DYN.4.5) — la ÚNICA fila abierta de AG-24 (mismo mecanismo de apertura/cierre que AG-7). */
export const PSA_CYCLE_SHORT_DEDUP_KEY = 'ag24:open';
import { FinishReconciler } from '../catalog/finish-reconciler.service';
import { PptSetMapper, PptSetMapping } from './ppt-set-mapper.service';
import { SetScope, classifySet, isModernSet, isPremiumRarity } from './ppt-sync-scope';
import { AuditService } from '../audit/audit.service';
import {
  GradedPhase2Verdict,
  GradedRequestTally,
  GradedRunOutcome,
  GradedStopReason,
  gradedPhase2Verdict,
  shapeCountIsInduced,
} from './graded-phase2-verdict';

/** InventoryStatus que NO cuentan como "activo" para el scope parcial (regla del PO: no withdrawn/lost). */
const INACTIVE_INVENTORY_STATUSES: ReadonlyArray<'withdrawn' | 'lost'> = ['withdrawn', 'lost'];

/**
 * v1.50.3-c (techlead + arquitecto, §4.38h.1-ter / GU-A25) — **TECHO del suelo de muestra** de la
 * escalada por shape. El suelo EFECTIVO de cada corrida es `min(este número, cartas en alcance)`.
 *
 * ### Por qué hay suelo
 * Sin él, `1 > 0` satisface la mayoría estricta y **una sola carta** escalaría a una decisión de
 * arquitectura y presupuesto. Con el alcance acotado por diseño (curaduría manual en fase 1 y
 * `graded_estimate_ingest_max_cards_per_run` por corrida), los denominadores diminutos son normales.
 *
 * ### Por qué es RELATIVO y no absoluto (la corrección del arquitecto)
 * Mi propuesta era un suelo absoluto de 5, y **tenía el mismo defecto que el `STALE` inalcanzable que
 * este mismo pase acababa de arreglar**: el alcance del ingest es «solo cartas con inventario
 * publicado» (§4.38h.3), así que **una tienda con 3 cartas publicadas nunca llegaría a 5** — si las 3
 * devolvieran S2, la fase 2 quedaría muerta **en silencio** y el detector diseñado para avisarlo estaría
 * apagado por construcción. Con `min(5, …)`, el 5 sigue gobernando la operación normal (catálogo real)
 * pero **pierde la capacidad de bloquear el aviso** justo donde más desapercibido pasaría.
 *
 * ### Lo que este número NO es
 * No busca significancia estadística —este job no muestrea, barre lo que hay—; solo descarta el ruido de
 * una o dos observaciones. Y **no gobierna la vía (A)** (`s1 == 0 && s2 >= 1`), que escala **sin suelo**
 * porque «nunca hemos visto un S1» es cualitativamente distinto de «vemos una mezcla».
 *
 * **Constante de código, NO dial** (§4.38h.1-ter): se calibra una vez, con datos reales, y no merece una
 * clave de `ConfigSetting` — mismo criterio que (k.1). La escalada es **señal, no fallo**: no aborta la
 * corrida ni apaga el ingest, así que un falso positivo cuesta una conversación.
 */
const GRADED_SHAPE_ESCALATION_MIN_CARDS = 5;

/**
 * v1.50.3-g (§4.38h.1-quater) — **tope de sets que la SONDA barre en una corrida.**
 *
 * La sonda contesta una pregunta de esquema («¿qué shape sirve PPT?»), no ingesta: la primera respuesta
 * con bloque PSA ya la contesta. El tope solo gobierna el caso en que NINGÚN set trae bloque, donde sí
 * conviene insistir un poco (un set sin ventas PSA es un estado normal) pero no barrer el catálogo
 * publicado entero a 2 créditos por carta. Constante de código y no dial: es un límite de GASTO de un
 * modo de diagnóstico, se calibra con la primera corrida real y su valor no cambia ninguna decisión de
 * dinero. Cuando aplica, se LOGUEA (un límite silencioso vuelve inexplicable un resultado parcial).
 */
const GRADED_PROBE_MAX_SETS = 3;

/**
 * v1.114.4 (API_CONTRACT §DYN.4.3, I-4) — candado consultivo del TURNO PSA: una sola corrida viva entre procesos e instancias.
 * Clave propia (censo `test/lock-keys.census.spec.ts`).
 */
export const GRADED_TURNS_LOCK_KEY = 91_130_103;
/**
 * Vida máxima de la transacción que sostiene el candado (`lockTx`). Medición y razonamiento en `docs/BACKEND_NOTES.md`
 * (§DYN v1.114.4): por encima de la corrida más larga medida; si una corrida fuese más larga, para con `lock_deadline` y lo
 * que quede lo pide la siguiente.
 */
export const GRADED_TURNS_LOCK_TIMEOUT_MS = 60 * 60_000;
/** Plazo del proveedor para UN set entero (páginas y reintentos de `Retry-After` incluidos): finito por construcción. */
export const GRADED_SET_PROVIDER_TIMEOUT_MS = 120_000;
/** §DYN.4.3 (2): no se empieza un set si al candado le queda menos que el plazo del proveedor + 60 s. */
export const GRADED_TURNS_DEADLINE_MARGIN_MS = GRADED_SET_PROVIDER_TIMEOUT_MS + 60_000;

/** Los plazos del turno PSA de una corrida (las pruebas los acortan en la instancia). */
export interface GradedTurnTiming {
  lockTimeoutMs: number;
  providerTimeoutMs: number;
  deadlineMarginMs: number;
}

/** Scope resuelto de un set para la ingesta de PPT (+ cartas permitidas en el caso parcial). */
interface SetScopeInfo {
  scope: SetScope;
  /** cardIds permitidos en el caso `partial` (inventario activo ∪ rares). `null` en full/skip. */
  allowedCardIds: Set<string> | null;
}

/** Snapshot de FX cargado UNA vez por corrida (§4.15f), pasado a cada set. */
export type FxSnapshot = { rate: number; bufferPct: number };

/** v1.50.2 (§4.38h) — resultado de UNA corrida del ingest de estimados PSA. Todo es observabilidad. */
/**
 * BE-GE3 (v1.50.2) — índice EN MEMORIA de las cartas EN ALCANCE de un set, por los dos identificadores
 * que trae el proveedor. Reemplaza las 1-3 queries POR FILA que `resolveCardId` hacía dentro del bucle.
 */
interface GradedCardIndex {
  /** §PPT-23: `tcgPlayerId` → `cardId` (UNA carta). La ÚNICA clave de casado; sin fallback por número/externalId. */
  byTcgPlayerId: Map<number, string>;
}

/**
 * Resuelve la fila del proveedor contra el índice del set. **Función pura.** §PPT-23: casa SOLO por
 * `tcgPlayerId` exacto (PPT-1). Sin enlace ⇒ `null` (la fila no escribe). Dos entradas de PPT con el mismo
 * (set, número) ya no pueden pisarse la carta: cada una toma solo la suya o ninguna.
 */
function resolveGradedCardId(index: GradedCardIndex, tcgPlayerId: number | null | undefined): string | null {
  return tcgPlayerId != null ? (index.byTcgPlayerId.get(tcgPlayerId) ?? null) : null;
}

export interface GradedIngestResult {
  /** ¿El dial `grading_hook_enabled` estaba `on` **y** la config del ingest era válida? (v1.51, M-46) */
  enabled: boolean;
  sets: number;
  cardsInScope: number;
  written: number;
  /** Filas NO escritas porque había override MANUAL del día (§O.6: el manual gana). */
  skippedManual: number;
  /** Saltadas por INV-D (§4.38l): hay slab PUBLICADO de ese grado ⇒ esa fila es dinero real. */
  skippedSlabPublished: number;
  /** Descartadas por `count < minSampleCount` **o** `count` DESCONOCIDO (fail-closed, §4.38k.1). */
  skippedSample: number;
  /** Entradas cuya forma el parser NO identificó positivamente ⇒ **no se escribió nada** de ellas. */
  unrecognized: number;
  /**
   * Sets que devolvieron entradas pero NINGUNA con bloque PSA (v1.50.2, techlead). Con al menos un set
   * del run que SÍ lo vio, esto es un estado de datos NORMAL —sets sin ventas PSA— y se cuenta aquí en
   * vez de parar la corrida. Solo si el run entero queda a 0 sets con bloque, se escala.
   */
  skippedNoGradedBlock: number;
  /**
   * v1.50.3 (§4.38m.2) — filas NO escritas por el **gate de evidencia**: la última venta observada es
   * más vieja que `freshnessDays`, o el proveedor no dijo cuándo fue. Se cuenta APARTE de
   * `skippedSample` a propósito: «no hay ventas recientes de esta carta» y «la muestra es corta» son
   * diagnósticos distintos y llevan a acciones distintas.
   */
  skippedEvidence: number;
  /**
   * v1.50.3-a (§4.38h.1-bis) — **cartas cuyo bloque PSA venía en el shape S2** (`gradedPrices.psaN`,
   * escalar), declarado **NO PERSISTIBLE**. Se cuenta APARTE de `skippedSample` y de `skippedEvidence`
   * **a propósito**: «el proveedor cambió de shape» y «esta carta tiene pocas ventas» exigen
   * **reacciones opuestas** —escalar vs. no hacer nada— y un contador único los vuelve indistinguibles
   * justo cuando hay que decidir. No es un descarte de rutina: es la **señal de escalada**.
   */
  skippedShapeS2: number;
  /** PSA-ACABADO: cartas de 2+ acabados cuya cifra del proveedor es de carta (sin separar) ⇒ sin estimado (`no_finish_split`). */
  noFinishSplit: number;
  /** PSA-ACABADO: filas por acabado NO escritas por no haber raw VIGENTE de ese acabado (motivo `NO_RAW`). */
  skippedNoRaw: number;
  dailyLimited: boolean;
  /**
   * v1.50.3-g (§4.38h.1-quater) — la corrida fue **SONDA de solo lectura** (sin formato de moneda, o
   * con `POKEMONPRICETRACKER_GRADED_PROBE`): se preguntó al proveedor y se logueó la muestra cruda,
   * pero `written` es 0 **por construcción**. Sin este campo, «0 escritas» sería ambiguo entre «no
   * había nada que escribir» y «esta corrida no podía escribir», que es justo lo que hay que distinguir.
   */
  probe: boolean;
  /** v1.50.3-g — el veredicto de la fase 2 que se imprimió (`VIABLE` | `NO_VIABLE` | `INDETERMINADO`). */
  verdict: GradedPhase2Verdict;
  /** ⛔ Presente ⇒ el job PARÓ y hay que volver al ARQUITECTO (regla 9). */
  escalation: { reason: string; detail: string } | null;
  /**
   * v1.113⟨portada⟩ (§DYN.4) — el turno por set de ESTA corrida. `null` ⇒ la corrida paró antes de mirar el alcance
   * (dial `off`, config inválida, sin alcance).
   */
  turns: GradedTurnsRunSummary | null;
  /**
   * El motivo de la parada ANTES de preguntar nada (`kind: 'stopped'` del veredicto), o `null` si la corrida observó.
   * v1.114.4: `already_running` = otra corrida tiene el turno PSA (§DYN.4.3).
   */
  stopped: GradedStopReason | null;
}

/** El resultado vacío de una corrida del gancho graded (antes de mirar nada). */
function newGradedIngestResult(): GradedIngestResult {
  return {
    enabled: false,
    sets: 0,
    cardsInScope: 0,
    written: 0,
    skippedManual: 0,
    skippedSlabPublished: 0,
    skippedSample: 0,
    unrecognized: 0,
    skippedNoGradedBlock: 0,
    skippedEvidence: 0,
    skippedShapeS2: 0,
    noFinishSplit: 0,
    skippedNoRaw: 0,
    dailyLimited: false,
    probe: false,
    verdict: 'INDETERMINADO',
    escalation: null,
    turns: null,
    stopped: null,
  };
}

/** v1.113⟨portada⟩ (§DYN.4) — resumen del turno PSA de una corrida. */
export interface GradedTurnsRunSummary {
  dailyCreditCap: number;
  /** Σ creditsCharged del día CDMX ANTES de esta corrida. */
  creditsSpentBefore: number;
  /** Σ creditsCharged que ESTA corrida cargó al tope. */
  creditsChargedThisRun: number;
  setsInScope: number;
  setsDue: number;
  setsRequested: number;
  setsOverCap: number;
  /** La corrida paró porque el siguiente set no cabía en lo que quedaba del tope del día (§DYN.4.3). */
  stoppedByBudget: boolean;
  /**
   * v1.114.4 (§DYN.4.3) — la corrida paró por su candado: `lock_lost` (la relectura por `lockTx` falló: la transacción caducó)
   * o `lock_deadline` (no le alcanzaba el tiempo para un set entero). `null` ⇒ no paró por el candado.
   */
  lockStop: 'lock_lost' | 'lock_deadline' | null;
}

/** Resumen de la ingesta de un set (observabilidad; NO expuesto por contrato). */
export interface IngestSetResult {
  setId: string;
  setExternalId: string | null;
  provider: string;
  /** Cartas locales tocadas (con ≥1 fila válida resuelta). */
  cardCount: number;
  /** Filas `PriceReference` upserteadas (por carta+acabado). */
  priced: number;
  /** Filas devueltas por el adapter que NO resolvieron a una carta local. */
  unresolved: number;
  /** Entradas omitidas por el adapter (mal formadas) + no resueltas. */
  skipped: number;
  /**
   * WS-A fix-ppt — el proveedor de paga agotó la cuota DIARIA en este set (429 daily). El orquestador
   * debe DETENER el barrido de los sets restantes (no resetea hasta 00:00 UTC). `undefined`/`false`
   * = la cuota no se agotó.
   */
  dailyLimited?: boolean;
  /** Scope aplicado a este set (`full`/`partial`/`skip`) — observabilidad del reporte. */
  scope?: SetScope;
  /** N-11 — presupuesto diario vivo tras este set (para la barra de progreso). */
  dailyRemaining?: number | null;
  /** §PPT-4 — entradas de PPT sin enlace en este set (solo proveedor PPT). */
  unlinked?: number;
  /** §PPT-3 — filas de PPT no-Near-Mint en este set (solo proveedor PPT; no se persisten). */
  nonNm?: number;
}

/**
 * N-11 (barra de progreso del sync de precios) — estado OBSERVABLE del barrido en curso (o del
 * último), en memoria del proceso. Calca `catalog-sync.getSyncStatus`. `GET /admin/pricing/sync-status`
 * lo expone; el front lo pollea. NO persistido (se pierde al reiniciar, como el de catálogo).
 */
export interface PriceSyncStatus {
  running: boolean;
  jobId: string | null;
  /** Sets a procesar en la corrida. */
  total: number;
  /** Sets ya intentados (éxito o fallo) — barra honesta done/total. */
  done: number;
  startedAt: string | null;
  finishedAt: string | null;
  /** Último error del barrido (mensaje), o null. */
  lastError: string | null;
  /** Presupuesto diario vivo restante del proveedor de paga, o null. */
  dailyRemaining: number | null;
  /** true si el barrido se DETUVO por límite diario (429 daily) → aviso "pausado hasta 00:00 UTC". */
  dailyLimited: boolean;
  /** Sets que quedaron pendientes si se detuvo por límite diario. */
  pending: number;
  /** Proveedor de la corrida (un valor del enum de `API_CONTRACT §M10-PP`), o null. */
  provider: string | null;
  /** §PPT-4 — entradas de PPT SIN enlace (`tcgPlayerId` sin producto/carta local) en la corrida: no tomaron dato. */
  unlinked: number;
  /** §PPT-3 — filas de PPT cuya condición usada ≠ Near Mint en la corrida: contadas y NO persistidas. */
  nonNm: number;
}

/**
 * ⚠️⚠️ **v2.2 · CS-D8 — el dial `price_provider` no empareja con ningún proveedor ⇒ el barrido NO
 * corre** (`API_CONTRACT §M10-PP`, **`I-PP4`**: *«no hay caída automática a otro proveedor: fallar es
 * fail-closed; aplanar es una pérdida irrecuperable»*).
 *
 * Es un `Error` **pelado a propósito**, no una `BusinessException`:
 * - **No inventa superficie de contrato.** Los códigos de error los fija `API_CONTRACT §0` y ninguno
 *   nombra este caso; elegir uno prestado (`GRADED_CONFIG_INVALID` está a un palmo, y es de OTRA
 *   clave) sería ampliar por mi cuenta el alcance de un código del contrato. Si el arquitecto decide
 *   que este fallo merece `code` propio, se añade **allí primero** (regla 9).
 * - **El sitio natural de este fallo es un JOB, no un request.** En los tres disparos del barrido lo
 *   que importa es que el job muera y se vea (`logger.error` + `syncStatus.lastError`). El único
 *   camino HTTP que lo puede alcanzar es `POST /admin/jobs/price-ingest { setId }`, y ahí el filtro
 *   global lo sirve como `500 INTERNAL` — que es la verdad: **es un defecto del servidor**, la fila
 *   de config está corrupta y el operador no puede corregirlo desde ese request.
 */
export class UnknownPriceProviderError extends Error {
  constructor(readonly dial: string) {
    super(
      `PRICE_PROVIDER="${dial}" no está en el enum de API_CONTRACT §M10-PP: el barrido de precios NO ` +
        'corre. I-PP4 es fail-closed — ⛔ no hay caída automática a otro proveedor, porque el legacy ' +
        'APLANA (un market por carta) y repreciar reverse/holo al precio del normal es una pérdida ' +
        'irrecuperable. Corrige ConfigSetting.price_provider con PUT /api/v1/admin/settings ' +
        '{ priceProvider } (I-PP3, super_admin) y vuelve a disparar el barrido.',
    );
    this.name = 'UnknownPriceProviderError';
  }
}

/**
 * PriceIngestService — corazón de WS-A (ARCHITECTURE §4.15c). Ingesta MASIVA de precios por SET
 * vía un `BulkPriceProvider` pluggable, con **upsert idempotente** de `PriceReference` por
 * `(cardId, 'raw', 'raw:NM', finish, hoy)`.
 *
 * ⛔ **v1.22-variantes-orden (§4.22a): NUNCA escribe `Card.availableFinishes`.** El refresco directo
 * de la lista blanca desde el proveedor (§4.15e) quedó DEROGADO — era la causa raíz del bug de tres
 * rondas del PO (VAR-1, §9): derivar las VARIANTES de la existencia de un PRECIO borraba el reverse
 * holo de toda carta sin precio de reverse holo.
 *
 * ✅ **v1.22-1 (§4.22g): Señal C money-safe.** Lo que este servicio SÍ hace ahora es escribir su
 * PROPIA columna de entrada `Card.pricedFinishesSnapshot` = los acabados que PPT reportó con
 * `market>0` y **alias VERIFICADO** (candado 2), por REEMPLAZO por carta en una corrida EXITOSA, y
 * luego LLAMAR a `FinishReconciler.reconcile(cardIds)` (§4.22g candado 4). El ÚNICO escritor de
 * `availableFinishes` sigue siendo el reconciliador del módulo `catalog`; aquí seguimos haciendo
 * CERO escrituras sobre `availableFinishes`. Ante fallo de PPT / 0 filas NO se toca ningún snapshot
 * (stale money-safe, como hoy no se borran precios). El drift se LOGUEA (`finishNotInCatalog`).
 *
 * ✅ **v1.27 (P-13, §4.25a): el snapshot ya NO compone `availableFinishes`** (el precio CONFIRMA,
 * nunca AÑADE; la lista blanca sale SOLO de `structuralFinishes`). El snapshot se conserva como
 * observabilidad/confirmación, y las filas del modo FORZADO (`fetchPrintings`, finish por etiqueta
 * de request) quedan EXCLUIDAS de él (§4.25a-2): sirven para precios, jamás como evidencia.
 *
 * - **Provider por dial:** `providerFor()` lee `PRICE_PROVIDER` y elige la implementación.
 * - **Resolución carta↔BD (§4.15d):** externalId (primario) → `(set, number)` (fallback) SOLO para
 *   pokemontcg_io; las filas de PPT casan por `tcgPlayerId` EXACTO (§PPT-1, sin fallback); sin
 *   resolución → se OMITE (no crea `PriceReference` huérfana). Vive AQUÍ (no en el adapter) porque
 *   necesita la BD y el `BulkPriceRow` trae los identificadores (no un cardId ya resuelto).
 * - **FX una vez por corrida (§4.15f):** el `fx` lo carga el JOB y se pasa a cada `ingestSet`.
 * - **Money-safe:** respeta overrides manuales (vía `PricingService.persistMarketReference`), no
 *   toca `availableFinishes` en ningún caso (§4.22a), MXN sin conversión.
 */
/** §MOTOR-CARTAS B3: sets cuyo precio solo puede salir de `tcgcsv_singles`. */
const isSinglesOnlySet = (set: { externalId: string | null }): boolean => isTcgcsvOrigin(set.externalId) || promoGroupFor(set.externalId) != null;

@Injectable()
export class PriceIngestService {
  private readonly logger = new Logger(PriceIngestService.name);

  /**
   * N-11 — estado en memoria del barrido de precios (barra de progreso). Calca el patrón de
   * `catalog-sync`. Se inicializa "vacío/terminado"; lo maneja `ingestAll` (barrido completo).
   */
  private syncStatus: PriceSyncStatus = {
    running: false,
    jobId: null,
    total: 0,
    done: 0,
    startedAt: null,
    finishedAt: null,
    lastError: null,
    dailyRemaining: null,
    dailyLimited: false,
    pending: 0,
    provider: null,
    unlinked: 0,
    nonNm: 0,
  };

  /**
   * v1.114.4 (§DYN.4.3) — los plazos del turno PSA (candado, proveedor, margen). Constantes de código; las pruebas de
   * `lock_lost`/`lock_deadline` los acortan en su instancia para no esperar una hora.
   */
  gradedTurnTiming: GradedTurnTiming = {
    lockTimeoutMs: GRADED_TURNS_LOCK_TIMEOUT_MS,
    providerTimeoutMs: GRADED_SET_PROVIDER_TIMEOUT_MS,
    deadlineMarginMs: GRADED_TURNS_DEADLINE_MARGIN_MS,
  };

  /** GET /admin/pricing/sync-status — progreso del barrido de precios en curso (o del último). */
  getSyncStatus(): PriceSyncStatus {
    return { ...this.syncStatus };
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly pricing: PricingService,
    private readonly pptBulk: PokemonPriceTrackerBulkProvider,
    private readonly tcgIoBulk: PokemonTcgIoBulkProvider,
    // v1.22-1 (§4.22g): tras escribir `pricedFinishesSnapshot` (Señal C), este servicio LLAMA al
    // ÚNICO escritor de `availableFinishes`. NUNCA escribe `availableFinishes` directamente.
    private readonly finishReconciler: FinishReconciler,
    // WS-A fix-ppt: resuelve `CardSet.pptSetId` (causa raíz #1) y lee los diales de scope/throttle.
    private readonly pptSetMapper: PptSetMapper,
    private readonly config: ConfigService,
    // v1.44 (P-47, §4.35): PRIMARIO del barrido de singles por-acabado desde TCGCSV `tcgcsv_singles`.
    // Opcional en el constructor para no forzar la actualización de los mocks de tests que no lo usan
    // (dial != 'tcgcsv_singles' nunca lo dereferencia); en DI real SIEMPRE se inyecta.
    private readonly tcgcsvSinglesBulk?: TcgcsvSinglesBulkPriceProvider,
    // v1.50.2 (§4.38h.4): la TRAZA por carta saltada es OBLIGATORIA, no opcional — sin ella el descarte
    // por `count` bajo sería INVISIBLE (el `preview` lo vería como `NO_PSA10`, porque la fila no
    // existe). Va al final y opcional por la MISMA razón que `tcgcsvSinglesBulk`: no romper los mocks
    // posicionales de los tests que no tocan este camino. `AuditModule` es @Global ⇒ en DI real
    // SIEMPRE se inyecta.
    private readonly audit?: AuditService,
    // ⚠️ v1.51.19 (BL-25 · §4.39m.8) — **DISPARADOR (c), productor «barrido»**: cuando la ingesta
    // escribe la referencia de mercado de una variante, una pieza `in_stock` que no se podía publicar
    // por falta de precio puede haberse vuelto publicable.
    //
    // ⚠️⚠️ **Se inyecta AQUÍ y NO en `PricingService`**, y no es estilo: `InventoryService` ya depende
    // de `PricingService`, así que el puerto allí cerraría `Pricing → PORT → Inventory → Pricing`.
    // ⛔ **`forwardRef` PROHIBIDO** (§4.39m.8) — *un ciclo que se «arregla» así sigue siendo un ciclo*,
    // y uniría **los dos módulos de dinero** por la frontera que el puerto existe para mantener
    // abierta. Este servicio es **hoja**: nada de lo que `inventory` depende depende de él.
    //
    // `@Optional` por el motivo de siempre en este constructor (mocks posicionales) **y** porque el
    // disparo es best-effort: la ingesta **no puede fallar** porque no podamos publicar.
    @Optional()
    @Inject(INVENTORY_PUBLISH_PORT)
    private readonly inventoryPublish?: InventoryPublishPort,
    // v1.91⟨precios⟩ (M-75, §PRE.A/6): provider REAL de TCGdex (fuentes nuevas `tcgdex`+`cardmarket` que
    // VOTAN el árbitro) y la cola de revisión del candado. @Optional por el motivo de siempre (mocks
    // posicionales) y porque el barrido NO puede fallar porque TCGdex no responda. En DI real se inyectan.
    @Optional() private readonly tcgdexBulk?: TcgdexBulkProvider,
    @Optional() private readonly priceReview?: PriceReviewService,
    // v1.113⟨portada⟩ (§DYN.4.5): AG-24 `psa_cycle_short`. `@Optional` por los mocks posicionales; en DI real siempre se
    // inyecta (`PricingModule` importa `SpendAlertsModule`). Sin él la corrida NO falla: solo no abre el aviso, y lo loguea.
    @Optional() private readonly spendAlerts?: SpendAlertsService,
    // v1.116⟨ids⟩ (§IDS.3): el paso de productos de liga. `@Optional` por los mocks posicionales; en DI real siempre está.
    @Optional() private readonly stampedIngest?: StampedIngestService,
    // §PPT-25: estado persistido + alarma de la fuente PPT. `@Optional` por los mocks posicionales; nunca tumba el barrido.
    @Optional() private readonly pptState?: PptSyncStateService,
    // §PRECIO-EVIDENCIA: la regla de evidencia entre el proveedor TCGCSV y la escritura de `PriceReference`. `@Optional` por los mocks
    // posicionales; con `price_evidence_mode=off` es un no-op (ni una lectura de la BD).
    @Optional() private readonly evidence?: PriceEvidenceService,
  ) {}

  /**
   * 💰 v1.116⟨ids⟩ (API_CONTRACT §IDS.3) — el paso de productos de LIGA del barrido diario (después de los sets). Automático y
   * sin cola: cuelga, deja candidatas o nada; escribe su precio; y pide reevaluar la publicación de las piezas de esos
   * productos (las que estaban sin precio se publican solas, I-3). ⛔ Nunca tumba el barrido.
   */
  async ingestStamped(fx: FxSnapshot): Promise<void> {
    if (!this.stampedIngest) return;
    try {
      const { written } = await this.stampedIngest.ingestAll(fx);
      const variants = new Map<string, VariantPublishRef>();
      for (const w of written) {
        variants.set(`${w.cardId}|${w.tcgplayerProductId}|${w.finish}`, {
          cardId: w.cardId,
          productType: 'raw',
          gradeKey: 'raw:NM',
          finish: w.finish,
          cardProductId: w.tcgplayerProductId,
        });
      }
      await this.triggerPublishForVariants(variants);
    } catch (e) {
      this.logger.error(`stamped-ingest falló (no afecta al barrido de sets): ${(e as Error).message}`);
    }
  }

  /**
   * Elige el `BulkPriceProvider` según el dial `PRICE_PROVIDER`. El enum, la semántica de cada valor y
   * el SEED los fija `API_CONTRACT §M10-PP` (se citan, no se transcriben: §0-B.3 regla 8).
   *
   * ⚠️⚠️ **v2.2 · CS-D8 — FAIL-CLOSED: un dial fuera del enum LANZA. ⛔ No cae a otro proveedor.**
   * Esto **era** `logger.warn(...) + return this.tcgIoBulk`, es decir **caída automática al LEGACY**,
   * que es exactamente lo que `I-PP4` (§M10-PP) prohíbe con nombre y apellido: *«no hay caída
   * automática a otro proveedor: fallar es fail-closed; aplanar es una pérdida irrecuperable»*. Y el
   * proveedor al que caía es **el que APLANA** (un `market` por carta ⇒ `reverse_holo`/`holofoil` al
   * precio del `normal`), así que la conducta que el `warn` defendía era **repreciar el catálogo
   * entero a la baja, en silencio, con un `200`**.
   *
   * **Alcanzabilidad, medida (CS-D8, `docs/TECH_DEBT.md`):** hoy **ningún** camino de código de este
   * repo puede dejar un valor fuera del enum en `ConfigSetting.price_provider` — la puerta de
   * ESCRITURA la guarda `SETTING_VALIDATORS`. Pero **la LECTURA no valida nada**
   * (`SettingsService.get()` devuelve `row.valueJson` tal cual), así que cualquier escritura **fuera
   * de banda** (SQL directo, restauración de respaldo, migración de datos) aterriza aquí. ⇒ El cambio
   * **no altera ninguna conducta observable hoy**, y convierte el día que deje de serlo en un fallo
   * ruidoso en vez de un repricing silencioso. *(Un `warn` sobre dinero es una decisión tomada por
   * nadie.)*
   *
   * ⚠️ **Y por eso el `throw` NO viaja solo** — ver `markProviderFailure` justo debajo. Medido: en la
   * rama con Redis el `throw` sale por `listSetIdsForIngest()` **antes de encolar un solo child**, y
   * en `runBackground()` (el botón «sincronizar ahora» de N-11) el barrido es *fire-and-forget* con
   * `.catch(logger.error)` ⇒ **el operador recibiría un `200` y una barra que no se mueve, sin nada
   * en la UI**. Fail-closed sin señal es otro modo de fallo, no uno mejor: la señal es el estampado
   * en `syncStatus.lastError`, que es lo que `GET /admin/pricing/sync-status` ya expone.
   *
   * @throws {UnknownPriceProviderError} si el dial no empareja con ningún `BulkPriceProvider` vivo.
   */
  async providerFor(): Promise<BulkPriceProvider> {
    let wanted = await this.settings.getString(SettingKey.PRICE_PROVIDER);
    // §MOTOR-CARTAS B3: desde el apagón el dial `pokemontcg_io` se trata como `tcgcsv_singles` (y se registra).
    if (wanted === 'pokemontcg_io' && isPokemonTcgRetired()) {
      this.logger.warn('price-ingest: dial price_provider="pokemontcg_io" pero pokemontcg.io está retirado; se usa tcgcsv_singles.');
      wanted = 'tcgcsv_singles';
    }
    // v1.44 (§4.35): `tcgcsv_singles` entra como opción PRIMARIA del barrido. Se filtra `undefined`
    // (mocks de tests que no inyectan el provider) para no reventar el `.find`.
    const candidates: Array<BulkPriceProvider | undefined> = [
      this.pptBulk,
      this.tcgIoBulk,
      this.tcgcsvSinglesBulk,
    ];
    const providers = candidates.filter((p): p is BulkPriceProvider => p != null);
    const chosen = providers.find((p) => p.source === wanted);
    if (!chosen) {
      const err = new UnknownPriceProviderError(String(wanted));
      // `error`, no `warn`: el barrido de precios NO corre y nadie va a repreciar hoy.
      this.logger.error(err.message);
      this.markProviderFailure(err.message);
      throw err;
    }
    return chosen;
  }

  /**
   * §MOTOR-CARTAS B3/B9 — los sets `tcgcsv:` y las 6 promos viejas van SIEMPRE por `tcgcsv_singles`, diga lo que diga el dial: ya ningún
   * camino de catálogo los precia. El resto sigue al dial.
   */
  private async providerForSet(set: { externalId: string | null }): Promise<BulkPriceProvider> {
    if (this.tcgcsvSinglesBulk && isSinglesOnlySet(set)) return this.tcgcsvSinglesBulk;
    return this.providerFor();
  }

  /**
   * ⚠️ **La SEÑAL del fail-closed de `providerFor()` (CS-D8), y no es opcional.**
   *
   * Estampa el fallo en el estado observable del barrido para que `GET /admin/pricing/sync-status`
   * —la superficie que el admin de verdad pollea (N-11)— **diga que no se repreció y por qué**. Sin
   * esto, los tres disparos del barrido fallan de formas distintas y **dos de ellas son mudas**:
   *
   * | Disparo | Sin este estampado | Con él |
   * |---|---|---|
   * | cron con Redis (`enqueueAllSets` → `listSetIdsForIngest`) | parent `failed`; `attempts` por defecto **1** ⇒ **sin reintento** hasta el siguiente cron (12 h). Solo una línea `error` del listener `failed` del worker; `sync-status` sigue mostrando la corrida buena anterior (`lastError: null`) | `sync-status` muestra el fallo |
   * | `run()` sin Redis (`ingestAll`) | el `throw` ocurre **antes** de reinicializar `syncStatus` ⇒ el `catch` que puebla `lastError` **nunca se alcanza** | idem |
   * | `runBackground()` (botón «sincronizar ahora») | *fire-and-forget*: `200 { background: true }` al operador y `.catch(logger.error)`; **cero señal en la UI** | idem |
   *
   * `running: false` es honesto: si esto se estampa, no hay barrido en curso — murió antes de
   * empezar. `provider: null` porque **no se eligió ninguno** (⛔ nunca el legacy «por si acaso»).
   */
  private markProviderFailure(message: string): void {
    this.syncStatus = {
      ...this.syncStatus,
      running: false,
      finishedAt: new Date().toISOString(),
      lastError: message,
      provider: null,
    };
  }

  /** IDs internos de TODOS los `CardSet` locales (parent fan-out + fallback secuencial). */
  async listLocalSetIds(): Promise<string[]> {
    const sets = await this.prisma.cardSet.findMany({ select: { id: true } });
    return sets.map((s) => s.id);
  }

  /**
   * ¿Hubo ingesta de MERCADO reciente? (catch-up al boot, auditoría 2026-08-17).
   * "Reciente" = el barrido de mercado CONFIRMÓ ≥1 fila (no-manual) hoy o ayer (UTC).
   * Los overrides manuales del admin NO cuentan: un admin poniendo un precio a mano no
   * significa que el ingest masivo haya corrido.
   *
   * ⚠️ **P-53 §4.3 (arreglo de ALTO-2): se mide contra la EVIDENCIA (`evidenceDate ?? capturedDate`).**
   * Con el escritor DIARIO write-on-change (§2), un barrido que CONFIRMA precios SIN cambios NO escribe
   * ninguna fila con `capturedDate` de hoy — solo avanza `evidenceDate` de la fila vigente. Si esta
   * pregunta siguiera mirando SOLO `capturedDate`, un día sin cambios devolvería `false` y el catch-up
   * del boot **re-dispararía el barrido creyendo que nunca corrió** (trabajo inútil que puede quemar la
   * cuota del proveedor de PAGA). La pregunta correcta es «¿el barrido CONFIRMÓ algo?», que es
   * `evidenceDate`. Ahora el escritor diario SÍ puebla `evidenceDate` (§2), así que el barrido normal la
   * contesta `true`.
   *
   * **Fallback a `capturedDate` mientras `evidenceDate` sea `null`** (primer boot tras deploy con filas
   * LEGADAS): las filas pre-P-53 tienen `evidenceDate = null` pero su `capturedDate` es reciente (el
   * barrido viejo reescribía a diario). Sin el fallback, el primer boot vería todo `evidenceDate = null`
   * ⇒ `false` ⇒ re-dispararía el barrido una vez de más. Con el `OR` de abajo, una fila legada con
   * `capturedDate >= ayer` cuenta como reciente ⇒ NO se re-dispara. (Las filas manuales se excluyen por
   * `isManualOverride:false`; una legada de `capturedDate` viejo no cuenta, que es lo correcto.)
   */
  async hasRecentIngest(): Promise<boolean> {
    const since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    since.setUTCDate(since.getUTCDate() - 1);
    // PPT-22-EXEMPT: pregunta si corrió el barrido (existencia de un ingest reciente), no devuelve un precio.
    const row = await this.prisma.priceReference.findFirst({
      // v1.50.3-f (M-43, §4.38l.4.4A): la pregunta es «¿corrió el barrido de MERCADO?», así que una
      // fila de ESTIMADO no la contesta. Sin el predicado, una corrida del ingest de fase 2 (que
      // escribe `graded_estimate` sobre cartas raw publicadas) haría creer al catch-up del boot que el
      // mercado ya se ingirió y **saltaría el barrido** — un fail-open operativo por la puerta de atrás.
      where: {
        isManualOverride: false,
        ...MONEY_REF_WHERE,
        // EVIDENCIA reciente (escritor P-53) O, para filas legadas sin evidencia, captura reciente.
        OR: [
          { evidenceDate: { gte: since } },
          { evidenceDate: null, capturedDate: { gte: since } },
        ],
      },
      select: { id: true },
    });
    return row !== null;
  }

  /**
   * Ingesta de UN set por su id interno (child job `price-ingest-set`). Idempotente.
   * `fx` = snapshot cargado una vez por corrida.
   */
  async ingestSet(setId: string, fx: FxSnapshot): Promise<IngestSetResult> {
    const set = await this.prisma.cardSet.findUnique({ where: { id: setId } });
    if (!set) {
      this.logger.warn(`price-ingest-set: set ${setId} no existe localmente; se omite.`);
      return this.emptyResult(setId, null, 'none');
    }
    return this.ingestForSet(set, fx);
  }

  /**
   * WS-A fix-ppt — SETS a ingerir en la corrida completa, aplicando el SCOPE del PO cuando el
   * proveedor es el de PAGA (PokemonPriceTracker): sets modernos (año ≥ umbral) + sets viejos con
   * cartas en scope (inventario activo ∪ rares). Con el proveedor legacy (pokemontcg_io) NO hay
   * scope (se devuelven TODOS los sets, como siempre). El orden pone los modernos primero (mayor
   * valor de mercado) para que, si la cuota diaria se agota a media corrida, lo pendiente sea lo
   * menos crítico (sets viejos).
   */
  async listSetIdsForIngest(): Promise<string[]> {
    const provider = await this.providerFor();
    const sets = await this.prisma.cardSet.findMany();
    if (provider.source !== 'pokemonpricetracker') return sets.map((s) => s.id);

    const modern: string[] = [];
    const partial: string[] = [];
    let skipped = 0;
    for (const set of sets) {
      // §MOTOR-CARTAS B9: sus cartas no gastan cuota del proveedor de pago y solo aquí reciben precio ⇒ el scope no las recorta.
      if (isSinglesOnlySet(set) || isModernSet(set)) {
        modern.push(set.id);
        continue;
      }
      const { scope } = await this.computeScope(set);
      if (scope === 'partial') partial.push(set.id);
      else skipped += 1;
    }
    this.logger.log(
      `price-ingest scope (pokemonpricetracker): ${modern.length} sets modernos (≥2020, full) + ` +
        `${partial.length} viejos con inventario/rares (partial), ${skipped} viejos omitidos (bulk).`,
    );
    return [...modern, ...partial];
  }

  /**
   * Ingesta de UN set por su externalId (`sv8`) o su id interno — para el disparo manual
   * `POST /admin/jobs/price-ingest { setId }` (verificación de esquema en la 1ª corrida, §4.15h).
   */
  async ingestSetByExternalId(setIdOrExternal: string, fx: FxSnapshot): Promise<IngestSetResult> {
    const set = await this.prisma.cardSet.findFirst({
      where: { OR: [{ externalId: setIdOrExternal }, { id: setIdOrExternal }] },
    });
    if (!set) {
      this.logger.warn(`price-ingest: set "${setIdOrExternal}" no encontrado (externalId/id); se omite.`);
      return this.emptyResult(setIdOrExternal, null, 'none');
    }
    // Disparo MANUAL de un set concreto (verificación de esquema, §4.15h): se fuerza el barrido
    // COMPLETO aunque el scope lo clasificaría como `skip` (el operador lo pidió explícitamente).
    return this.ingestForSet(set, fx, { manual: true });
  }

  /**
   * Ingesta secuencial y AWAITED del catálogo EN SCOPE (fallback sin Redis, §4.15c). Se DETIENE si el
   * proveedor de paga agota la cuota DIARIA (429 daily) y reporta cuántos sets quedaron pendientes
   * (money-safe: no se reintenta hasta 00:00 UTC).
   */
  async ingestAll(fx: FxSnapshot): Promise<{ sets: number; priced: number; pending: number; dailyLimited: boolean }> {
    const provider = await this.providerFor();
    const ids = await this.listSetIdsForIngest();
    // N-11: publica el estado observable ANTES de arrancar (barra honesta done/total).
    const jobId = `price-ingest-${new Date().toISOString().slice(0, 10)}`;
    this.syncStatus = {
      running: true,
      jobId,
      total: ids.length,
      done: 0,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      lastError: null,
      dailyRemaining: null,
      dailyLimited: false,
      pending: ids.length,
      provider: provider.source,
      unlinked: 0,
      nonNm: 0,
    };

    let priced = 0;
    let dailyLimited = false;
    let processed = 0;
    // §PPT-25: al arrancar el barrido, ¿PPT lleva > 2 días UTC sin capturar? (medido por la propia fuente).
    if (provider.source === 'pokemonpricetracker') await this.pptState?.evaluateAlarms();
    try {
      for (const id of ids) {
        let res: Awaited<ReturnType<PriceIngestService['ingestSet']>>;
        try {
          res = await this.ingestSet(id, fx);
        } catch (e) {
          // §PPT-26: un set fallido NO corta los siguientes (solo PPT; el legacy conserva su semántica: el job muere y se ve).
          if (provider.source !== 'pokemonpricetracker') throw e;
          this.logger.error(`price-ingest (PPT): set ${id} falló (${(e as Error).message}); se sigue con los demás.`);
          this.syncStatus.lastError = (e as Error).message;
          await this.pptState?.record({ setsFallidos: 1 });
          processed += 1;
          this.syncStatus.done = processed;
          this.syncStatus.pending = ids.length - processed;
          continue;
        }
        priced += res.priced;
        processed += 1;
        // Progreso honesto: done por set intentado; dailyRemaining vivo si el proveedor lo reporta.
        this.syncStatus.done = processed;
        this.syncStatus.pending = ids.length - processed;
        if (res.dailyRemaining != null) this.syncStatus.dailyRemaining = res.dailyRemaining;
        if (res.dailyLimited) {
          dailyLimited = true;
          this.syncStatus.dailyLimited = true;
          break;
        }
      }
    } catch (e) {
      this.syncStatus.lastError = (e as Error).message;
      throw e;
    } finally {
      this.syncStatus.running = false;
      this.syncStatus.finishedAt = new Date().toISOString();
      this.syncStatus.pending = ids.length - processed;
    }

    // v1.116⟨ids⟩ (§IDS.3): productos de liga, después de los sets (no consume la cuota del proveedor de pago).
    await this.ingestStamped(fx);
    // §PRECIO-EVIDENCIA PE-9: el correo de limpieza del día sale al terminar la corrida secuencial (en fan-out lo emite la primera llamada del día siguiente).
    await this.evidence?.finishRun().catch(() => undefined);
    const pending = ids.length - processed;
    if (dailyLimited) {
      this.logger.warn(
        `price-ingest (secuencial): PARADA por cuota DIARIA agotada tras ${processed}/${ids.length} sets ` +
          `(${pending} pendientes; reintenta tras 00:00 UTC). ${priced} referencias escritas.`,
      );
    } else {
      this.logger.log(`price-ingest (secuencial): ${processed} sets, ${priced} referencias.`);
    }
    return { sets: ids.length, priced, pending, dailyLimited };
  }

  // ----------------------------------------------------------------------------

  private async ingestForSet(
    set: CardSet,
    fx: FxSnapshot,
    opts: { manual?: boolean } = {},
  ): Promise<IngestSetResult> {
    const provider = await this.providerForSet(set);
    // v1.44 (P-47, §4.35): el PRIMARIO de singles reprecia SOLO por-acabado (marketPrice de TCGCSV por
    // CardProduct+finish) y NO re-resuelve estructura. Va por un camino DEDICADO, keyed por
    // `cardProductId`, que NO comparte el colapso `(cardId, finish)` ni el bloque snapshot/reconcile
    // del flujo PPT/pokemontcg.io (ese bloque tocaría estructura; §4.35 lo prohíbe a diario).
    if (provider.source === 'tcgcsv_singles') {
      return this.ingestSinglesForSet(set, provider, fx, opts);
    }
    const input = await this.buildFetchInput(provider, set, opts.manual === true);
    if (input === 'skip') {
      // Set viejo sin inventario activo ni rares (scope PO): no se pide nada (ahorra créditos).
      this.logger.log(`price-ingest-set(${set.externalId}, ${provider.source}): scope=skip (viejo sin inventario/rares).`);
      const empty = this.emptyResult(set.id, set.externalId, provider.source);
      return { ...empty, scope: 'skip' };
    }
    const { fetchInput, scope, allowedCardIds } = input;
    const result = await provider.fetchPricesForSet(fetchInput);

    // Agrupa las filas VÁLIDAS por cardId RESUELTO (§4.15c/§4.15d). En scope `partial`, SOLO se
    // conservan las cartas permitidas (inventario activo ∪ rares) — así, aunque el barrido traiga
    // el set entero, NO se persiste el bulk de comunes de un set viejo (regla del PO).
    const byCard = new Map<string, Map<Finish, BulkPriceRow>>();
    let unresolved = 0;
    let outOfScope = 0;
    // §PPT-1: una fila de PPT toma carta SOLO por `tcgPlayerId` exacto (índice del set, 1-2 consultas).
    // Cualquier otro proveedor (pokemontcg_io) conserva su casado por `externalId` propio.
    const isPpt = provider.source === 'pokemonpricetracker';
    const exactIds = isPpt ? await this.resolveExactTcgplayerIds(result.rows, set) : null;
    const unlinkedKeys = new Set<string>();
    const ambiguousKeys = new Set<string>();
    let nonNm = 0;
    for (const row of result.rows) {
      if (isPpt && row.nonNm === true) {
        // §PPT-3: no-NM contada y fuera de PriceReference (no sirve de precio de respaldo).
        nonNm += 1;
        continue;
      }
      // §PPT-24: «Unlimited Holofoil» solo con producto casado que declara `holofoil`; si no, sin fila.
      if (
        isPpt &&
        row.requiresProductFinish != null &&
        !(row.tcgPlayerId != null && exactIds!.holofoilProducts?.has(row.tcgPlayerId))
      ) {
        continue;
      }
      const cardId = isPpt
        ? row.tcgPlayerId != null
          ? (exactIds!.get(row.tcgPlayerId) ?? null)
          : null
        : await this.resolveCardId(row, set);
      if (!cardId) {
        unresolved += 1;
        if (isPpt) unlinkedKeys.add(String(row.tcgPlayerId ?? row.externalId ?? `${row.number}:${row.finish}`));
        continue;
      }
      if (allowedCardIds && !allowedCardIds.has(cardId)) {
        outOfScope += 1;
        continue;
      }
      const finishes = byCard.get(cardId) ?? new Map<Finish, BulkPriceRow>();
      const prev = finishes.get(row.finish);
      if (isPpt && prev != null) {
        // §PPT-27b: dos entradas en la MISMA (carta, acabado). Idéntica (mismo id y mismo precio) = una. Distinta
        // («Holofoil» 700 vs «Unlimited Holofoil» 9000) ⇒ NINGUNA gana: se omite la casilla y se cuenta.
        if (pptSameQuote(prev, row)) continue;
        ambiguousKeys.add(`${cardId}|${row.finish}`);
        continue;
      }
      // Proveedor legacy: si repite un acabado para la misma carta, gana la ÚLTIMA (idempotente igual).
      finishes.set(row.finish, row);
      byCard.set(cardId, finishes);
    }
    for (const k of ambiguousKeys) {
      const [cid, fin] = k.split('|');
      const fm = byCard.get(cid);
      fm?.delete(fin as Finish);
      if (fm && fm.size === 0) byCard.delete(cid);
    }

    // v1.22 (§4.22a): CATÁLOGO de acabados de las cartas tocadas — se lee SOLO para detectar drift
    // y LOGUEARLO (`finishNotInCatalog`). NUNCA para escribir `availableFinishes` desde aquí.
    const catalogFinishes = new Map<string, Finish[]>();
    if (byCard.size > 0) {
      const rows = await this.prisma.card.findMany({
        where: { id: { in: [...byCard.keys()] } },
        select: { id: true, externalId: true, availableFinishes: true },
      });
      for (const r of rows) catalogFinishes.set(r.id, (r.availableFinishes ?? ['normal']) as Finish[]);
    }

    let priced = 0;
    let persistFailed = 0;
    const driftPairs: string[] = [];
    // v1.51.19 (§4.39m.8): mismo disparo que en el camino PRIMARIO. Si viviera solo allí, el barrido
    // legacy repreciaría sin publicar nada — *dos caminos de ingesta y una sola mitad de la regla*.
    const writtenVariants = new Map<string, VariantPublishRef>();
    for (const [cardId, finishes] of byCard) {
      const known = catalogFinishes.get(cardId) ?? ['normal'];
      for (const [finish, row] of finishes) {
        // El adapter ya garantizó market > 0; doble-guard money-safe.
        if (row.marketCents <= 0) continue;
        try {
          await this.pricing.persistMarketReference(
            cardId,
            finish,
            { marketCents: row.marketCents, currency: row.currency, source: provider.source },
            fx,
          );
        } catch (e) {
          // §PPT-26: una fila que no se pudo escribir NO tumba el set (las demás sí se escriben). Solo PPT: el legacy conserva su semántica.
          if (!isPpt) throw e;
          persistFailed += 1;
          this.logger.warn(`price-ingest-set(${set.externalId}, pokemonpricetracker): fila ${cardId}:${finish} no escrita (${(e as Error).message}).`);
          continue;
        }
        // §4.22a — DRIFT observable: el proveedor reporta un acabado que el CATÁLOGO no declara.
        // `PriceReference` se persiste igual (dato inocuo: el quote valida el finish contra
        // `Card.availableFinishes` ANTES de leer precio, SEC-A1), pero queda evidencia para el
        // dueño. El remedio es un `sync-all {force:true}` o el override manual — jamás escribir
        // la lista blanca desde un feed de precios.
        if (!known.includes(finish)) driftPairs.push(`${cardId}:${finish}`);
        PriceIngestService.rawVariantWritten(writtenVariants, cardId, finish);
        priced += 1;
      }
      // ⛔ v1.22-variantes-orden (§4.22a-1/2): NUNCA se escribe `card.update({ availableFinishes })`
      // aquí (VAR-1, §9). La lista blanca la recompone SOLO el reconciliador (abajo), a partir de
      // las columnas de entrada. Este bucle solo persiste PRECIOS (tolerante con alias SUPUESTO).
    }

    // v1.22-1 (§4.22g) — Señal C: REEMPLAZO money-safe de `pricedFinishesSnapshot` + reconcile.
    // Solo en una corrida EXITOSA con filas (`requestOk && rows>0`): ante fallo total / 0 filas /
    // modo sample-only NO se toca ningún snapshot (stale conservador). Por cada carta VISTA con ≥1
    // fila válida, el snapshot se reemplaza por sus acabados con `market>0 && finishAliasVerified`
    // (vacío si ninguno es verificado ⇒ se limpia lo stale, reparabilidad §4.22g). Luego se llama
    // al ÚNICO escritor de `availableFinishes`. `price-ingest` JAMÁS escribe `availableFinishes`.
    //
    // v1.27 (P-13.2, §4.25a-2): las filas del modo FORZADO (`forcedPrinting`, finish por etiqueta
    // de request) NO son evidencia — se EXCLUYEN del snapshot. Si TODAS las filas de una carta son
    // forzadas (corrida `fetchPrintings`), su snapshot se CONSERVA tal cual (ni se escribe ni se
    // limpia: una corrida por-impresión no aporta ni retira evidencia del modo lista). El reconcile
    // SÍ corre igual: es idempotente y repara availableFinishes stale con la fórmula §4.25a.
    if (result.requestOk && result.rows.length > 0 && byCard.size > 0) {
      const reconcileIds: string[] = [];
      for (const [cardId, finishes] of byCard) {
        const evidence = [...finishes.values()].filter((row) => row.forcedPrinting !== true);
        if (evidence.length > 0) {
          const verified = orderFinishes(
            evidence
              .filter((row) => row.finishAliasVerified && row.marketCents > 0)
              .map((row) => row.finish),
          );
          await this.prisma.card.update({
            where: { id: cardId },
            data: { pricedFinishesSnapshot: verified },
          });
        }
        reconcileIds.push(cardId);
      }
      await this.finishReconciler.reconcile(reconcileIds);
    }

    // v2.1.1 (P-48, §4.36.5b-ter) — CONTINUIDAD DEL GUARDARRAÍL: el pase posterior al barrido ABRE
    // entradas, no solo las cierra. Hasta aquí la SALIDA de la cola cabalgaba sobre el barrido (una
    // `PriceReference` nueva la cierra en la siguiente resolución) pero la ENTRADA estaba atada solo a
    // eventos de publicación: el guardarraíl se cerraba solo y NO se abría solo, así que cada
    // degradación futura del feed dependía de que alguien pulsara «publicar». Solo tras una corrida
    // EXITOSA con filas (mismo criterio conservador que el snapshot de acabados: ante fallo total o 0
    // filas no se concluye nada).
    if (result.requestOk && result.rows.length > 0) {
      await this.reconcilePublishedPrices(set, { rounds: opts.manual !== true });
      // ⚠️ v1.51.19 (BL-25 · §4.39m.8) — **DISPARADOR (c): el OTRO sentido, y los alcances difieren.**
      //
      // `reconcilePublishedPrices` mira lo **`listed` que pudo DEGRADARSE**, y por eso barre **el SET
      // COMPLETO**: ahí *la ausencia es la señal* (el acabado que el proveedor dejó de reportar).
      // Esto mira lo **`in_stock` que pudo volverse PUBLICABLE**, y por eso pasa **solo las variantes
      // que este barrido ESCRIBIÓ**: *repreciar algo que no se movió no vuelve publicable a nadie*, y
      // el candidato tiene que quedar acotado por la entrada, **no por el catálogo**.
      // **Dos sentidos, dos alcances, y la diferencia queda escrita para que nadie los iguale.**
      await this.triggerPublishForVariants(writtenVariants);
    }

    if (driftPairs.length > 0) {
      this.logger.warn(
        `price-ingest-set(${set.externalId}, ${provider.source}): finishNotInCatalog — ` +
          `${driftPairs.length} referencia(s) de acabados FUERA de Card.availableFinishes ` +
          `[${driftPairs.slice(0, 20).join(', ')}${driftPairs.length > 20 ? ', …' : ''}]. ` +
          `El precio SÍ se persiste; el catálogo NO se modifica (§4.22a).`,
      );
    }

    this.logger.log(
      `price-ingest-set(${set.externalId}, ${provider.source}, scope=${scope}): ${byCard.size} cartas, ` +
        `${priced} refs, ${unresolved} sin resolver, ${outOfScope} fuera de scope, ` +
        `${result.skipped} omitidas por el adapter, ${driftPairs.length} finishNotInCatalog` +
        `${result.dailyLimited ? ', 429 DAILY (parada)' : ''}.`,
    );
    if (isPpt && this.pptState) {
      const c = result.counters;
      await this.pptState.record(
        {
          entries: result.rows.length + (c?.badId ?? 0) + (c?.badPrice ?? 0) + (c?.condMissing ?? 0) + (c?.noFinish ?? 0) + (c?.noMarket ?? 0),
          unlinked: unlinkedKeys.size,
          nonNm,
          badId: c?.badId,
          badPrice: c?.badPrice,
          condMissing: c?.condMissing,
          noFinish: c?.noFinish,
          noMarket: c?.noMarket,
          ambiguousFinish: ambiguousKeys.size,
          persistFailed,
          captured: priced,
        },
        { captured: priced > 0 },
      );
      await this.pptState.evaluateAlarms();
    }
    if (isPpt) {
      this.syncStatus.unlinked += unlinkedKeys.size;
      this.syncStatus.nonNm += nonNm;
      if (unlinkedKeys.size > 0 || nonNm > 0) {
        this.logger.log(
          `price-ingest-set(${set.externalId}, pokemonpricetracker): ${unlinkedKeys.size} entradas SIN enlace ` +
            `(PPT-4, sin dato) y ${nonNm} filas no-Near-Mint (PPT-3, no se persisten).`,
        );
      }
    }
    return {
      setId: set.id,
      setExternalId: set.externalId,
      provider: provider.source,
      cardCount: byCard.size,
      priced,
      unresolved,
      skipped: result.skipped + unresolved + outOfScope,
      dailyLimited: result.dailyLimited,
      scope,
      dailyRemaining: result.dailyRemaining ?? null,
      ...(isPpt ? { unlinked: unlinkedKeys.size, nonNm } : {}),
    };
  }

  /**
   * §PPT-1 (PPT-MEMORIA-TECHO) — índice `tcgPlayerId` → `Card.id` del set, EXACTO y sin respaldo:
   *  1. `CardProduct.tcgplayerProductId` (> 0; los negativos son manuales ⇒ sin enlace) de un producto
   *     `set_base` de una carta de ESTE set (un stamped/variant NO es el precio de la carta base);
   *  2. si no, `Card.tcgplayerId` del set (el ancla del set_base) — solo si identifica UNA carta.
   * Lo que no resuelve queda fuera del mapa ⇒ la fila no toma carta (PPT-4). JAMÁS (set, número)/nombre.
   */
  private async resolveExactTcgplayerIds(
    rows: BulkPriceRow[],
    set: CardSet,
  ): Promise<Map<number, string> & { holofoilProducts?: Set<number> }> {
    const out: Map<number, string> & { holofoilProducts?: Set<number> } = new Map<number, string>();
    // §PPT-24: ids de producto set_base cuyo `CardProduct.finishes` incluye `holofoil` (confirma «Unlimited Holofoil»).
    out.holofoilProducts = new Set<number>();
    const ids = [...new Set(rows.map((r) => r.tcgPlayerId).filter((n): n is number => typeof n === 'number' && n > 0 && n <= PPT_MAX_TCG_ID))];
    if (ids.length === 0) return out;
    const products = await this.prisma.cardProduct.findMany({
      where: { tcgplayerProductId: { in: ids }, kind: 'set_base', card: { setId: set.id } },
      select: { tcgplayerProductId: true, cardId: true, finishes: true },
    });
    for (const p of products) {
      out.set(p.tcgplayerProductId, p.cardId);
      if ((p.finishes ?? []).includes('holofoil')) out.holofoilProducts.add(p.tcgplayerProductId);
    }
    const rest = ids.filter((n) => !out.has(n));
    if (rest.length === 0) return out;
    const cards = await this.prisma.card.findMany({
      where: { setId: set.id, tcgplayerId: { in: rest.map(String) } },
      select: { id: true, tcgplayerId: true },
    });
    const byAnchor = new Map<number, Set<string>>();
    for (const c of cards) {
      // §PPT-22: definición ÚNICA de enlace (`isPptLinkAnchor`: entero 1..2^31-1), la misma del SQL.
      if (!isPptLinkAnchor(c.tcgplayerId)) continue;
      const n = Number(c.tcgplayerId);
      const set1 = byAnchor.get(n) ?? new Set<string>();
      set1.add(c.id);
      byAnchor.set(n, set1);
    }
    for (const [n, cardIds] of byAnchor) if (cardIds.size === 1) out.set(n, [...cardIds][0]);
    return out;
  }

  /**
   * v1.44 (P-47, §4.35) — barrido DIARIO de PRECIO por-acabado de singles desde TCGCSV
   * `tcgcsv_singles`. El provider ya hizo el join EXACTO por `CardProduct.tcgplayerProductId` y
   * devuelve una fila por `(cardProductId, finish, marketCents>0)`; aquí SOLO se upsertea la
   * `PriceReference` keyed por `cardProductId` (source `tcgcsv_singles`, FX del snapshot), respetando
   * `isManualOverride` (lo garantiza `persistMarketReference`).
   *
   * SEPARACIÓN ESTRUCTURA ↔ PRECIO (§4.35a): NO escribe `CardProduct.finishes` ni
   * `Card.availableFinishes`, NO toca `pricedFinishesSnapshot`, NO llama al `FinishReconciler`. La
   * composición sigue GATEADA a import/`--force` (§4.27d). Money-safe: un acabado sin `marketPrice`
   * fresco en TCGCSV NO produce fila (el provider ya lo omitió) ⇒ queda «—»/PRICE_PENDING, jamás el
   * precio de otro acabado ni un 0. La precedencia §4.27f (`sourceRank`/`isBetterRef`) hace que la
   * fila `tcgcsv_singles` (con `cardProductId`) gane sobre cualquier residuo de PPT (`cardProductId=null`).
   */
  private async ingestSinglesForSet(
    set: CardSet,
    provider: BulkPriceProvider,
    fx: FxSnapshot,
    opts: { manual?: boolean } = {},
  ): Promise<IngestSetResult> {
    const result = await provider.fetchPricesForSet({ set });
    // §PRECIO-EVIDENCIA PE-2…9: clase local, consulta dirigida a PPT, veredicto y (en `on`) el mid donde el market no tiene respaldo.
    // `off` ⇒ las mismas filas; `shadow` ⇒ las mismas filas (solo se registra); un fallo de la regla NO tumba el set (se escribe como hoy).
    const applied = this.evidence ? await this.evidence.applyToRows(set, result.rows) : { rows: result.rows, repriceVariants: [] };
    const rowsToWrite = applied.rows;
    const touchedCards = new Set<string>();
    // v1.51.19 (§4.39m.8): SOLO las variantes que este barrido ESCRIBIÓ (ver `rawVariantWritten`).
    const writtenVariants = new Map<string, VariantPublishRef>();
    let priced = 0;
    let skipped = result.skipped;
    // §PRICE-PATTERN 6.6 (IMP-B): tandas de 100 filas por transacción corta con el candado COMPARTIDO de precios (la prueba del job lo toma EXCLUSIVO por
    // lote): el barrido diario no paga una transacción por fila y nunca escribe a mitad de un lote de la prueba.
    for (let i = 0; i < rowsToWrite.length; i += PRICE_WRITE_CHUNK) {
      await withPriceWriteShared(this.prisma, async (tx) => {
        for (const row of rowsToWrite.slice(i, i + PRICE_WRITE_CHUNK)) {
          // Defensa en profundidad: el provider de singles SIEMPRE puebla ambos; sin ellos no se escribe
          // (nunca una `PriceReference` huérfana ni una variante sin su `cardProductId` money-safe).
          if (!row.cardId || !row.cardProductId) {
            skipped += 1;
            continue;
          }
          if (!(row.marketCents > 0)) {
            skipped += 1;
            continue;
          }
          // §13.4(b): solo se persiste una fila que el provider liberó por `shouldRetainTcgcsvPrice` (sin marca ⇒ no se escribe).
          if (!isRetainedRow(row)) {
            skipped += 1;
            continue;
          }
          await this.pricing.persistMarketReference(
            row.cardId,
            row.finish,
            tcgcsvPersistInput(row),
            fx,
            row.cardProductId,
            tx,
          );
          touchedCards.add(row.cardId);
          PriceIngestService.rawVariantWritten(writtenVariants, row.cardId, row.finish);
          priced += 1;
        }
      });
    }
    this.logger.log(
      `price-ingest-set(${set.externalId}, tcgcsv_singles): ${touchedCards.size} cartas, ${priced} ` +
        `refs por-acabado (keyed por cardProduct), ${skipped} omitidas` +
        `${result.requestOk ? '' : ' [fetch FALLÓ → 0 filas, precios previos STALE]'}. ` +
        `Estructura NO re-resuelta (§4.35).`,
    );

    // v1.91⟨precios⟩ (M-75, §PRE.A/6, criterio 888) — FUENTES DE ÁRBITRO (tcgdex USD + cardmarket EUR):
    // llena el HUECO por variante (fin del aplanado) y da el 2º voto independiente al candado. Best-effort:
    // TCGdex caído NO tumba el barrido (los precios tcgcsv YA se persistieron). Corre ANTES del reconcile,
    // que re-lee la referencia (ahora ROBUSTA) y abre/cierra casos del candado.
    await this.ingestArbiterSourcesForSet(set, fx);

    // ⚠️⚠️ v1.65 (QA IMPORTANTE-3) — **LA SEÑAL VISIBLE de «este set no se repreció».**
    //
    // El provider no pudo mapear el set a su grupo remoto ⇒ **NINGUNA** de sus cartas se ha
    // repreciado, y seguirá así **en cada corrida** hasta que alguien lo arregle. Es money-safe (no
    // se inventa ni se borra un precio: se CONGELAN los previos) pero **silencioso**, que para el
    // dueño es peor: un set entero puede quedarse meses con precios de otro mercado sin que nada lo
    // grite. Hasta ahora el único rastro era un `warn` en los logs del servidor.
    //
    // Se deja en `AuditLog` porque es la **única superficie ya existente** donde un humano lo ve sin
    // abrir logs (`GET /api/v1/admin/audit-log?action=pricing.set_unresolved`, §M10) y **no requiere
    // tocar el contrato**: `AuditLogDTO` no cambia de shape y `action` es texto libre.
    // ⚠️ Deliberadamente **una fila por set y por corrida**, no una sola agregada: así el filtro por
    // `entityId` responde *«¿desde cuándo lleva este set sin repreciarse?»*, que es la pregunta real.
    // Si el volumen molestara, la respuesta es arreglar los sets, no callar la señal.
    // ⛔ Best-effort: un fallo de bitácora **no** puede tumbar el barrido (mismo criterio que §4.38h.4).
    if (result.setUnresolved && this.audit) {
      try {
        await this.audit.log({
          action: 'pricing.set_unresolved',
          entityType: 'CardSet',
          entityId: set.id,
          after: {
            provider: provider.source,
            setExternalId: set.externalId,
            ...result.setUnresolved,
          },
        });
      } catch (e) {
        this.logger.warn(
          `price-ingest-set(${set.externalId}): no se pudo dejar la señal "pricing.set_unresolved" ` +
            `en la bitácora: ${(e as Error).message}. El set SIGUE sin repreciarse.`,
        );
      }
    }
    // §4.36(c) — COEXISTENCIA de las DOS CAPAS ortogonales (ESCRIBIR-luego-LEER): la capa REFERENCIA
    // (P-47, `tcgcsv_singles`) acaba de upsertear las `PriceReference` per-acabado del set; ahora la
    // capa REGLA (curva v2) LEE esas mismas filas para re-resolver el precio de venta de las piezas
    // PUBLICADAS y abrir/cerrar su entrada en la cola. Sin esto, el barrido PRIMARIO (tcgcsv_singles)
    // repreciaría la referencia pero NUNCA re-resolvería la curva de lo ya `listed` (regresión del
    // guardarraíl continuo, §4.36.5b-ter). Mismo criterio conservador que el flujo PPT/pokemontcg.io:
    // solo tras una corrida EXITOSA con filas. Falla-seguro (los precios YA se persistieron).
    if (result.requestOk && result.rows.length > 0) {
      await this.reconcilePublishedPrices(set, { rounds: opts.manual !== true });
      // §PRECIO-EVIDENCIA PE-9: las piezas PROPIAS de lo que se cortó hoy se reprecian tras la corrida que corta (encolado de variantes; no esperan al `daily`).
      if (applied.repriceVariants.length > 0) await this.priceReview?.repriceVariants(applied.repriceVariants).catch(() => undefined);
      // ⚠️ v1.51.19 (BL-25 · §4.39m.8) — **DISPARADOR (c): el OTRO sentido, y los alcances difieren.**
      //
      // `reconcilePublishedPrices` mira lo **`listed` que pudo DEGRADARSE**, y por eso barre **el SET
      // COMPLETO**: ahí *la ausencia es la señal* (el acabado que el proveedor dejó de reportar).
      // Esto mira lo **`in_stock` que pudo volverse PUBLICABLE**, y por eso pasa **solo las variantes
      // que este barrido ESCRIBIÓ**: *repreciar algo que no se movió no vuelve publicable a nadie*, y
      // el candidato tiene que quedar acotado por la entrada, **no por el catálogo**.
      // **Dos sentidos, dos alcances, y la diferencia queda escrita para que nadie los iguale.**
      await this.triggerPublishForVariants(writtenVariants);
    }
    return {
      setId: set.id,
      setExternalId: set.externalId,
      provider: provider.source,
      cardCount: touchedCards.size,
      priced,
      unresolved: 0,
      skipped,
      dailyLimited: false,
      scope: 'full',
      dailyRemaining: null,
    };
  }

  /**
   * v1.91⟨precios⟩ (M-75, §PRE.A/6) — escribe las filas de las FUENTES DE ÁRBITRO (`tcgdex` USD +
   * `cardmarket` EUR) del set, vía `persistArbiterReference` (serie POR fuente ⇒ coexisten con
   * tcgcsv_singles y con el residuo). Best-effort: cualquier fallo se loguea y NO tumba el barrido.
   *
   * - Resuelve `tcgdexSetId` por nombre+cardCount (criterio 885, sin puente frágil). Sin match ⇒ no-op.
   * - `fxEur`: tasa EUR→MXN de Banxico. Sin serie EUR todavía (devops la cablea en `fx-refresh`) ⇒
   *   `null` ⇒ cardmarket NO vota este barrido (el provider ya lo respeta; degradación money-safe).
   */
  private async ingestArbiterSourcesForSet(set: CardSet, fxUsd: FxSnapshot): Promise<void> {
    if (!this.tcgdexBulk) return; // no inyectado (mocks) ⇒ no-op.
    try {
      const tcgdexSetId = await this.tcgdexBulk.resolveTcgdexSetId({ name: set.name, printedTotal: set.printedTotal });
      if (!tcgdexSetId) return; // TCGdex no cubre el set ⇒ sus cartas caen a lo que haya (no heredan).
      const cards = await this.prisma.card.findMany({ where: { setId: set.id }, select: { id: true, number: true } });
      if (cards.length === 0) return;
      const fxEur = await this.fxEurSnapshot();
      const rows = await this.tcgdexBulk.fetchSetPrices({
        tcgdexSetId,
        cards: cards.map((c) => ({ cardId: c.id, number: c.number })),
        fxUsd,
        fxEur,
      });
      let written = 0;
      for (const row of rows) {
        await this.pricing.persistArbiterReference({
          source: row.source,
          cardId: row.cardId,
          finish: row.finish,
          productType: row.productType,
          gradeKey: row.gradeKey,
          marketCents: row.marketCents,
          currency: row.currency,
          priceMxnCents: row.priceMxnCents,
          capturedDate: row.capturedDate,
          cardProductId: row.cardProductId ?? null,
          fxRate: row.currency === 'USD' ? fxUsd.rate : fxEur?.rate ?? null,
          fxBufferPct: row.currency === 'USD' ? fxUsd.bufferPct : fxEur?.bufferPct ?? null,
        });
        written++;
      }
      this.logger.log(
        `price-ingest-set(${set.externalId}, tcgdex/${tcgdexSetId}): ${written} fila(s) de árbitro ` +
          `(tcgdex USD + cardmarket EUR${fxEur ? '' : ' [sin serie EUR ⇒ cardmarket no vota]'}).`,
      );
    } catch (e) {
      this.logger.warn(
        `price-ingest-set(${set.externalId}): las fuentes de árbitro TCGdex fallaron ` +
          `(${(e as Error).message}); los precios tcgcsv YA se persistieron. Sin voto nuevo este barrido.`,
      );
    }
  }

  /**
   * v1.91⟨precios⟩ (M-75, §PRE (e)) — tasa EUR→MXN de Banxico para hornear cardmarket. Lee la fila
   * `FxRate` más reciente con `base='EUR'`, `source='banxico'`. `null` si aún no existe (devops añade la
   * serie EUR en `fx-refresh`) ⇒ cardmarket no vota. El colchón es el de la propia fila (si no, 0).
   */
  private async fxEurSnapshot(): Promise<FxSnapshot | null> {
    try {
      const row = await this.prisma.fxRate.findFirst({
        where: { base: 'EUR', quote: 'MXN', source: 'banxico' },
        orderBy: { effectiveDate: 'desc' },
        select: { rate: true, bufferPct: true },
      });
      if (!row) return null;
      const rate = Number(row.rate);
      const bufferPct = Number(row.bufferPct);
      if (!Number.isFinite(rate) || rate <= 0) return null;
      return { rate, bufferPct: Number.isFinite(bufferPct) ? bufferPct : 0 };
    } catch {
      return null;
    }
  }

  /**
   * v1.91⟨precios⟩ (M-75, §PRE.C/6) — corre el CANDADO sobre un conjunto de variantes RAW publicadas:
   * árbitro + `decideLock` + abre/cierra `PriceReviewCase` (eje `sell`). Best-effort (no tumba el
   * barrido). El aislamiento, los reintentos y el aviso de lo que no entra viven en `PriceReviewService.judgeVariants`. El `jumpFactor` es el dial `price_jump_factor` (seed ×5), con fallback seguro al seed.
   */
  private async runPriceCandado(
    keys: { cardId: string; productType: ProductType; gradeKey: string; finish: Finish }[],
    /** §FRENO-RETENCION R3: solo las corridas sin nadie esperando piden rondas. */
    opts: { rounds?: boolean } = {},
  ): Promise<void> {
    if (!this.priceReview || keys.length === 0) return;
    try {
      let jump = DEFAULT_PRICE_JUMP_FACTOR;
      try {
        const raw = await this.settings.getRaw(SettingKey.PRICE_JUMP_FACTOR);
        if (validatePriceJumpFactor(raw) === null) jump = raw as number;
      } catch {
        /* seed */
      }
      await this.priceReview.judgeVariants(
        'price-ingest',
        keys,
        async () => {
          const detail = await this.pricing.arbiterDetailForKeys(keys);
          // §PRECIO-EVIDENCIA PE-8: las filas que hoy llevan el mid (`sin_respaldo`/`sin_verificar`, solo en `on`) usan el freno de la evidencia.
          // §EVIDENCIA-FALLA PE-20: con la evidencia ilegible el candado NO se salta: usa `price_jump_factor` y solo RETIENE.
          let evInfo = new Map<string, EvidenceInfo>();
          let unreadable = false;
          if (this.evidence) {
            try {
              evInfo = await this.evidence.infoFor(keys.filter((k) => k.productType === 'raw').map((k) => ({ cardId: k.cardId, finish: k.finish })), { sale: true });
            } catch (e) {
              unreadable = true;
              await this.evidence.signalUnreadable('candado', e);
            }
          }
          const evFx = evInfo.size > 0 ? await this.pricing.fxSnapshotSafe() : null;
          return (key) => {
            const d = detail.get(variantKey(key));
            if (!d) return null; // sin fuente admitida ⇒ nada que arbitrar (lectura legada rige).
            const info = evInfo.get(`${key.cardId}|${key.finish}`);
            let decision = decideLock(d.result, d.baselineMxnCents, info ? EVIDENCE_JUMP_FACTOR : jump);
            let brake: EvidenceBrakeOpts | undefined;
            const cand = d.result.robustMarketMxnCents;
            if (unreadable && key.productType === 'raw') {
              if (!decision.openCase) return null; // ni cierra ni libera casos
              brake = { noExpire: true };
            } else if (info?.frozen) {
              // C1 (PE-14): fila congelada (sospechosa sin veredicto vigente): hoy no se publicó nada suyo; el freno no libera ningún candidato retenido.
              brake = { noExpire: true };
            } else if (info && info.midUsdCents != null && evFx) {
              // ¿el candidato de hoy ES la referencia que la regla emite (el mid, ±10 %)? Si no, es un número descartado: no se publica por bajada ni caduca.
              const emit = usdToMxnCents(info.midUsdCents, evFx.rate, evFx.bufferPct);
              const isToday = cand != null && Math.abs(cand - emit) * 100 <= 10 * emit;
              const verdict = cand != null && isToday ? brakeDecision(cand, d.baselineMxnCents, d.result.consensus) : 'normal';
              if (verdict === 'publish_cut' && cand != null) {
                decision = { outcome: 'publish', publishMxnCents: cand, conservedMxnCents: null, jumpFactorMilli: jumpFactorMilli(cand, d.baselineMxnCents), openCase: false };
                brake = { closeAction: 'evidence_cut', resolveStale: true };
              } else {
                brake = { resolveStale: true, noExpire: !isToday };
              }
            }
            return { result: d.result, decision, evidence: brake };
          };
        },
        opts,
      );
    } catch (e) {
      this.logger.warn(`price-ingest: el candado de precios falló (${(e as Error).message}); los precios YA se persistieron.`);
    }
  }

  /**
   * v1.51.19 (BL-25 · §4.39m.8) — **el disparo del barrido, en UNA llamada y best-effort.**
   *
   * **No ordena publicar: pide reevaluar.** Las guardas y la decisión viven dentro de `inventory`;
   * aquí no se puede expresar ni un estado ni un precio. Un fallo **no tumba la ingesta** (los precios
   * ya están persistidos) y **no deja nada invisible**: lo que no se publique **sigue en
   * `GET /admin/inventory/pending-publish`**, que es la red de este puerto.
   *
   * ⚠️ **UNA llamada con el conjunto entero.** El puerto nació en lote, así que el fan-out de N
   * llamadas **no es una opción del diseño** (§4.16b). El troceado, si un día hace falta, es del JOB.
   */
  private async triggerPublishForVariants(variants: Map<string, VariantPublishRef>): Promise<void> {
    const list = [...variants.values()];
    if (!this.inventoryPublish || list.length === 0) return;
    try {
      const res = await this.inventoryPublish.reevaluateVariantsForPublication(list);
      const published = res.filter((r) => r.outcome === 'published').length;
      if (published > 0) {
        this.logger.log(
          `price-ingest → auto-publicadas ${published} pieza(s) tras repreciar ${list.length} variante(s)`,
        );
      }
    } catch (e) {
      this.logger.warn(
        `price-ingest: disparo de publicación falló (${list.length} variantes): ` +
          `${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  /**
   * v1.51.19 (§4.39m.8) — la variante `raw` que ACABA de escribirse. Dedupe por carta+acabado: dos
   * filas de la misma carta y acabado (dos productos TCGplayer) son **una** variante para este
   * disparo.
   *
   * ⚠️ `cardProductId` se OMITE a propósito. `BulkPriceRow.cardProductId` es el **uuid de
   * `CardProduct`**, mientras que `InventoryItem.cardProductId` es el **`tcgplayerProductId` (Int)**:
   * son **dos identificadores distintos del mismo eje** (ver `VariantPublishRef`). Pasar el uuid **no
   * casaría con nada** y el disparo sería un **no-op silencioso que parece funcionar**. Omitirlo =
   * *sin restricción*, la dirección segura: un disparo de más es un no-op —cada pieza se juzga por su
   * propio precio—, uno de menos es **una carta que se queda en la caja**.
   */
  private static rawVariantWritten(
    into: Map<string, VariantPublishRef>,
    cardId: string,
    finish: Finish,
  ): void {
    into.set(`${cardId}|${finish}`, {
      cardId,
      productType: 'raw',
      gradeKey: 'raw:NM',
      finish,
    });
  }

  /**
   * v2.1.1 (P-48, §4.36.5b-ter) — RE-RESUELVE el precio de venta de las piezas PUBLICADAS del set que
   * el barrido acaba de repreciar y **abre o cierra** su entrada en la cola según el veredicto. Es lo
   * que hace CONTINUO al guardarraíl: sin esto, una pieza ya `listed` cuyo mercado se degrada deja de
   * venderse en silencio hasta que alguien pulse «publicar» (§N.5 pide lo contrario).
   *
   * - **No es un job nuevo ni una fan-out nueva:** es el lote que el barrido YA tiene en la mano.
   * - **Alcance = el SET completo, no solo las variantes con fila nueva.** A propósito: el caso feo es
   *   justamente el acabado/carta que el proveedor DEJÓ de reportar; si solo mirásemos lo que vino en
   *   la respuesta, ese caso —el que más se parece a una degradación real— nunca se detectaría.
   * - **Solo `raw`:** es lo que este barrido reprecia (`productType='raw'`, `gradeKey='raw:NM'`). El
   *   sellado y las gradeadas tienen su propio ingest y su propia clave de cola.
   * - **Las piezas con override manual POR PIEZA se saltan**, igual que en `resolvePublishSalePrice`:
   *   su precio no depende del mercado, así que ni escalan ni cierran nada.
   * - **NO cambia el `status`** (§4.36.5b-bis decisión 3): la pieza sigue `listed`. No hay exposición
   *   que cerrar (la resolución en lectura ya la sacó de Compra y de `stockCount`) y un flip
   *   `listed → in_stock` competiría con un checkout en vuelo. La señal es la entrada en la cola.
   *
   * Falla-seguro: un error aquí NO tumba la ingesta (los precios ya se persistieron); se loguea.
   */
  private async reconcilePublishedPrices(set: CardSet, opts: { rounds?: boolean } = {}): Promise<void> {
    try {
      const allItems = await this.prisma.inventoryItem.findMany({
        where: {
          ownerType: 'platform',
          status: 'listed',
          productType: 'raw',
          card: { setId: set.id },
        },
        // 💰 v1.83 (§M11-SP.1, SP-3): el predicado único exige el precio del producto en el tipo.
        include: { card: true, ...SEALED_SALE_PRICE_INCLUDE },
      });
      // 💰 v1.116⟨ids⟩ (§IDS.0 I-3): una versión (español o de liga) ⛔ nunca abre ni cierra la cola de la inglesa: su precio
      // lo decide el cuerpo único con su referencia y, sin ella, vuelve sola. Fuera del barrido de la cola.
      const stampsOfSet = allItems.some((i) => i.cardProductId != null)
        ? await this.pricing.findStampedProducts(allItems.map((i) => i.cardProductId))
        : new Map();
      // v1.116.2⟨ids⟩ (D-IDS-1): ni las piezas de producto separado (su precio no sale de la base).
      const separateOfSet = allItems.some((i) => i.cardProductId != null)
        ? await this.pricing.findSeparateProductIds(allItems.map((i) => i.cardProductId))
        : new Set<number>();
      const items = allItems.filter(
        (i) => isDefaultVersion(pieceVersionOf(i, stampsOfSet)) && !(i.cardProductId != null && separateOfSet.has(i.cardProductId)),
      );
      if (items.length === 0) return;
      // Pago mínimo BE-25: curva izada UNA vez; referencias y overrides EN LOTE (sin N+1 por pieza).
      const curve = await this.pricing.loadPricingCurve();
      // v1.80.8.5 (`M2-PF`): la política de VENTA, izada una vez como la curva.
      const premiumFloorPolicy = await this.pricing.loadSalePremiumFloorPolicy();
      // v1.53 (§4.40.4b, MONEY) — `price-ingest` es camino de LECTURA/valuación ⇒ clave TOLERANTE.
      // Hoy el `where` de arriba ya acota a `productType:'raw'` (nunca hay `null`), pero se pide con
      // la tolerante a propósito: si mañana el barrido se ensancha a graduadas, una pieza sin
      // identidad de slab se OMITE en vez de barrerse contra `graded:PSA:10`.
      const keys = items.flatMap((it) => {
        const gk = this.pricing.tryGradeKeyFor(it);
        return gk ? [{ cardId: it.cardId, productType: it.productType, gradeKey: gk, finish: it.finish }] : [];
      });
      const refs = await this.pricing.getReferencesBatch(keys);
      const overrides = await this.pricing.getVariantOverridesBatch(keys);
      let opened = 0;
      let closed = 0;
      const pendingCardIds = new Set<string>(); // §PPT-25: cartas publicadas que quedaron sin precio en este pase
      for (const item of items) {
        // Override manual POR PIEZA: el precio no sale del mercado ⇒ el barrido no opina sobre su cola.
        // H-1 (E5-bis): `<= 0` es AUSENTE, así que esa pieza SÍ deriva de la curva y SÍ tiene que
        // entrar al barrido. Con el `!= null` de antes se saltaba y NUNCA se reconciliaba — el mismo
        // hueco de D5, recién abierto por este bucle.
        // v1.83 (§M11-SP.1): «tiene precio a mano» ⇔ `manualSaleOf(item) != null`.
        if (manualSaleOf(item) != null) continue;
        // v1.53 (§4.40.4b): sin clave no hay variante que reconciliar — se omite (no se abre ni se
        // cierra cola con una clave inventada).
        const gradeKey = this.pricing.tryGradeKeyFor(item);
        if (gradeKey == null) continue;
        const key = variantKey({ cardId: item.cardId, productType: item.productType, gradeKey, finish: item.finish });
        const ref = refs.get(key);
        const refCents = ref && ref.status === 'priced' ? (ref.referenceMxnCents ?? null) : null;
        // SEAM ÚNICO del eje de venta (§4.36.5b): mismo cuerpo, mismo veredicto que publicación y
        // checkout — el barrido no puede llegar a una conclusión distinta de la del storefront.
        const decision = this.pricing.decideSalePrice({
          referenceMxnCents: refCents,
          rarityCanonical: item.card.rarityCanonical ?? item.card.rarity,
          controls: overrides.get(key) ?? null,
          curve,
          premiumFloorPolicy,
        });
        // §4.36.5c: el MISMO seam abre y cierra. `reason != null` ⇒ entra a la cola; `null` ⇒ se cierra
        // la entrada abierta de esa clave si el mercado volvió a resolver.
        // 💰 v1.80.8.9 (`M2-VQ9` punto 2): la fila que se abre/cierra lleva la clave de cola ENTERA
        // (`saleQueueKeyOf`, con `cardProductId`), la misma que la publicación y el barrido. Con la de cuatro
        // componentes una promo cerraba/abría la fila del set base (fantasma) y nunca la suya (VQ-12). ⛔ La lectura
        // de referencia (`refs` por `key`, arriba) no cambia: mismo precio; cambia QUÉ fila.
        const queueKey = saleQueueKeyOf(item, this.pricing);
        if (queueKey == null) continue;
        await this.pricing.settlePendingForVariant(decision.pendingReason, queueKey, 'inventory');
        if (refCents == null) pendingCardIds.add(item.cardId);
        if (decision.pendingReason != null) opened++;
        else closed++;
      }

      // v1.91⟨precios⟩ (M-75, §PRE.C/6 / ARCHITECTURE §4.PRE (c)) — EL CANDADO ANTI-INFLADO en el barrido:
      // corre el árbitro + el árbol de decisión sobre cada variante publicada y ABRE/CIERRA el
      // `PriceReviewCase` (eje `sell`). 💰 money-safe: un salto grande sin consenso NO publica — abre caso
      // y conserva el último sano (la mediana robusta ya dejó fuera el residuo aplanado). Best-effort:
      // un fallo del candado NO tumba el barrido (los precios YA se persistieron, la cola VQ ya se
      // reconcilió). Automático (HECHOS «regla general»): el mercado asentado cierra el caso `superseded`.
      await this.runPriceCandado(keys, opts);

      // §PPT-25(b/c.iii): piezas publicadas que quedaron SIN precio y cuya carta tiene filas de PPT (excluidas por PPT-22
      // sin enlace o vencidas) ⇒ cuenta para la alarma del día. La entrada de la cola ya la abrió `settlePendingForVariant`.
      if (this.pptState) {
        let byPpt = 0;
        if (pendingCardIds.size > 0) {
          // MONEY-REF-EXEMPT: solo CUENTA cartas con filas PPT para la alarma PPT-25; no produce ningun monto cobrado, ofrecido ni valuado.
          const hit = await this.prisma.priceReference.findMany({
            where: { cardId: { in: [...pendingCardIds] }, source: 'pokemonpricetracker', productType: 'raw' },
            select: { cardId: true },
            distinct: ['cardId'],
          });
          const hitIds = new Set(hit.map((h) => h.cardId));
          byPpt = items.filter((i) => pendingCardIds.has(i.cardId) && hitIds.has(i.cardId)).length;
        }
        await this.pptState.record({ pendingByPpt22: byPpt, publishedSeen: items.length });
      }

      if (opened > 0) {
        this.logger.warn(
          `price-ingest-set(${set.externalId}): ${opened} pieza(s) PUBLICADA(s) dejaron de resolver precio ` +
            `tras el barrido y entraron a la cola (siguen \`listed\`); ${closed} re-verificada(s) sana(s).`,
        );
      }
    } catch (e) {
      this.logger.warn(
        `price-ingest-set(${set.externalId}): la reconciliación de piezas publicadas falló ` +
          `(los precios YA se persistieron): ${(e as Error).message}`,
      );
    }
  }

  /**
   * WS-A fix-ppt — arma la entrada de `fetchPricesForSet`. Para el proveedor legacy (pokemontcg_io)
   * es `{ set }` sin scope. Para el de PAGA (PokemonPriceTracker):
   *  - Resuelve `pptSetId` (causa raíz #1) vía `PptSetMapper` (una carga de `/api/v2/sets` cacheada).
   *  - Aplica el SCOPE del PO: modernos → full; viejos → partial (con `allowedCardIds` = inventario ∪
   *    rares) o skip. `manual` fuerza full (disparo explícito del operador).
   *  - Pasa `minPrice` (dial) en partial para no traer bulk desde el origen, y `fetchPrintings` (dial).
   * Devuelve `'skip'` si el set queda fuera de scope.
   */
  private async buildFetchInput(
    provider: BulkPriceProvider,
    set: CardSet,
    manual: boolean,
  ): Promise<'skip' | { fetchInput: BulkFetchInput; scope: SetScope; allowedCardIds: Set<string> | null }> {
    if (provider.source !== 'pokemonpricetracker') {
      return { fetchInput: { set }, scope: 'full', allowedCardIds: null };
    }

    const scopeInfo = manual
      ? ({ scope: 'full', allowedCardIds: null } as SetScopeInfo)
      : await this.computeScope(set);
    if (scopeInfo.scope === 'skip') return 'skip';

    // v1.51-d (R1-quater): el mapeo viaja con su MOTIVO. El barrido RAW solo necesita el id (sin él
    // no pide nada, igual que antes); el que sí distingue los dos motivos es el camino graded, porque
    // es el que PUBLICA una causa y una acción.
    const map = await this.pptSetMapper.resolveForSets([set]);
    const providerSetId = map.get(set.id)?.pptSetId ?? null;

    const fetchInput: BulkFetchInput = {
      set,
      providerSetId,
      // En partial: `minPrice` (unidad del proveedor) para excluir bulk en el origen. Dial opcional;
      // sin él, el filtro de allowedCardIds igual evita persistir bulk (a costa de más créditos).
      minPrice: scopeInfo.scope === 'partial' ? this.partialMinPrice() : null,
      fetchPrintings: this.fetchPrintingsEnabled(),
    };
    return { fetchInput, scope: scopeInfo.scope, allowedCardIds: scopeInfo.allowedCardIds };
  }

  /**
   * WS-A fix-ppt — SCOPE de un set (regla del PO). Moderno (año ≥ umbral) → full. Viejo → partial si
   * tiene ≥1 carta con inventario ACTIVO (no withdrawn/lost) ∪ carta RARA; si no, skip. Devuelve los
   * `cardIds` permitidos para el filtro de persistencia del caso partial.
   */
  private async computeScope(set: CardSet): Promise<SetScopeInfo> {
    if (isModernSet(set)) return { scope: 'full', allowedCardIds: null };

    // Cartas del set con inventario ACTIVO.
    const invItems = await this.prisma.inventoryItem.findMany({
      where: { card: { setId: set.id }, status: { notIn: [...INACTIVE_INVENTORY_STATUSES] } },
      select: { cardId: true },
      distinct: ['cardId'],
    });
    // Cartas PREMIUM/CHASE del set (refinamiento PO: Illustration Rare para arriba + ex/GX/V…;
    // NO bulk, NO rare normal, NO reverse holo como tier). Ver `isPremiumRarity`.
    const cards = await this.prisma.card.findMany({
      where: { setId: set.id },
      select: { id: true, rarity: true },
    });
    const allowed = new Set<string>();
    for (const it of invItems) allowed.add(it.cardId);
    for (const c of cards) if (isPremiumRarity(c.rarity)) allowed.add(c.id);

    const scope = classifySet(set, allowed.size);
    return { scope, allowedCardIds: scope === 'partial' ? allowed : null };
  }

  /** Dial `POKEMONPRICETRACKER_PARTIAL_MIN_PRICE` (unidad del proveedor); vacío → sin filtro. */
  private partialMinPrice(): string | null {
    const raw = this.config.get<string>('POKEMONPRICETRACKER_PARTIAL_MIN_PRICE');
    return raw && String(raw).trim() !== '' ? String(raw).trim() : null;
  }

  /** Dial `POKEMONPRICETRACKER_FETCH_PRINTINGS=true` → barrido por impresión (reverse holo). */
  private fetchPrintingsEnabled(): boolean {
    return String(this.config.get<string>('POKEMONPRICETRACKER_FETCH_PRINTINGS') ?? '').toLowerCase() === 'true';
  }

  /**
   * Resuelve la carta local (§4.15d) del proveedor LEGACY pokemontcg_io (⛔ NO de PPT: §PPT-1, ver
   * `resolveExactTcgplayerIds`): externalId (PRIMARIO) → `(set, number)` (FALLBACK).
   * Sin resolución → null (la fila se OMITE en el llamador, no se crea referencia huérfana).
   *
   * P-6 (2026-08-18): el fallback tolera las VARIANTES de formato del número del proveedor de
   * paga (`"104/159"` o `"004"` contra nuestro `"104"`, ver `cardNumberVariants`). El número
   * EXACTO manda; solo si no casa se prueban las variantes, y únicamente se acepta si casan con
   * UNA sola carta del set (money-safe: ante ambigüedad se omite en vez de adivinar la carta).
   */
  private async resolveCardId(row: BulkPriceRow, set: CardSet): Promise<string | null> {
    if (row.externalId) {
      const byExt = await this.prisma.card.findUnique({
        where: { externalId: row.externalId },
        select: { id: true },
      });
      if (byExt) return byExt.id;
    }
    if (row.number) {
      // El ingest está acotado a ESTE set → el fallback busca por (set.id, number).
      const byNumber = await this.prisma.card.findFirst({
        where: { setId: set.id, number: row.number },
        select: { id: true },
      });
      if (byNumber) return byNumber.id;

      const variants = cardNumberVariants(row.number);
      if (variants.length > 0) {
        const matches = await this.prisma.card.findMany({
          where: { setId: set.id, number: { in: variants } },
          select: { id: true },
          take: 2,
        });
        if (matches.length === 1) return matches[0].id;
        if (matches.length > 1) {
          this.logger.warn(
            `price-ingest: el número "${row.number}" del proveedor casa con ${matches.length} cartas ` +
              `del set ${set.externalId} → se OMITE (no se adivina la carta).`,
          );
        }
      }
    }
    return null;
  }

  /**
   * v1.50.2 (§4.38h) — **INGEST AUTOMÁTICO DE ESTIMADOS PSA (fase 2).** Deja de ser manual.
   *
   * ### Alcance: SOLO cartas con INVENTARIO PUBLICADO (y por qué eso resuelve la cuota)
   * `includeEbay=true` cuesta **2 créditos por carta**. Barrer el catálogo entero sería insostenible;
   * pedir precio de gradeo **solo de lo que efectivamente estamos vendiendo** hace el coste
   * proporcional al inventario real, que es el único conjunto donde el estimado tiene superficie donde
   * mostrarse (una carta sin publicar no tiene teja ni ficha). Encima va el tope DURO
   * `graded_estimate_ingest_max_cards_per_run` (seed 250, máximo **1 000** desde v1.51-a): acota las
   * cartas **EN ALCANCE**, así que un error de alcance no puede autorizar de golpe la cuota del día.
   *
   * ⛔ **Lo que ese tope NO acota (§4.38r.3.1, ratificado en r.3.4):** las cartas que el proveedor
   * DEVUELVE. La petición pide el **SET entero** (`fetchAllInSet=true`), así que si PPT cobra por carta
   * devuelta el coste es `cartasEnAlcance × A`, con `A` = devueltas / en-alcance gobernada por **cuántos
   * SETS** toca el alcance — y eso **no lo configura ninguna clave**. Bajar el máximo a 1 000 redujo el
   * peor caso **nominal**; **no** cierra la amplificación ni convierte este dial en un presupuesto. El
   * gasto real solo queda acotado cuando se MIDE (`[VEREDICTO-PSA] COSTE MEDIDO:`, más abajo), que es
   * precondición del primer `off → on`.
   *
   * ### Fail-closed en tres puntos, todos deliberados
   *  1. **`grading_hook_enabled` (seed `off`) — EL dial, v1.51 (M-46, §4.38r).** Ya no hay dial propio
   *     del ingest: el mismo interruptor gobierna exhibición y obtención, así que `off` significa
   *     literalmente **ni una petición al proveedor y ni una fila escrita**. ~~Se puede rodar el ingest
   *     en observación con la vitrina apagada~~ ⛔ eso dejó de ser expresable (§4.38r.6.4); quien
   *     quiera observar sin escribir usa la **sonda** (`POKEMONPRICETRACKER_GRADED_PROBE`), que es
   *     solo-lectura por construcción.
   *  2. `ingestConfigInvalid` — con `minSampleCount`/`sourceStat` corruptos NO sabemos *cuánta* muestra
   *     exigimos ni *qué número* es el precio. Adivinar eso es escribir dinero a ciegas.
   *  3. El parser solo escribe lo que identifica POSITIVAMENTE como monto (§4.38h.1).
   *
   * ### v1.51-b (R1) — cada salida DECLARA su causa (`stopReason`)
   * Los tres puntos de arriba, más el alcance vacío, comparten síntoma —cero filas escritas— y **no**
   * comparten remedio. Antes los distinguía un solo booleano (`enabled`) que además se asignaba
   * DESPUÉS de dos de las salidas, así que el veredicto acusaba al dial en casos donde el dial estaba
   * encendido, y mandaba a leer líneas de log inexistentes cuando no había habido ninguna petición.
   * Hoy cada `return` pasa su `stopReason` (`dial_off` / `ingest_config_invalid` / `no_scope` / `null`)
   * y el parámetro es OBLIGATORIO: una salida nueva que no declare su causa no compila.
   *
   * ### INV-D (§4.38l): la MISMA guarda que el override manual
   * Si la carta tiene un **slab publicado** de ese grado, esa fila **es el precio real** de esa pieza:
   * el job **la salta** y deja `AuditLog`. Es la misma regla que hace que
   * `POST /admin/pricing/override` con `intent:"graded_estimate"` devuelva `409`.
   *
   * ### ⛔ Escalada (regla 9)
   * Si el proveedor revela que `includeEbay=true` **no** combina con `fetchAllInSet=true`, el job
   * **PARA** y lo reporta: NO se degrada a «una petición por carta». Eso multiplicaría el coste por el
   * nº de cartas e invalidaría el modelo de barrido por set — rediseño de arquitectura y de costo, no
   * decisión de implementación.
   */
  async ingestGradedEstimates(fx: FxSnapshot): Promise<GradedIngestResult> {
    // ── v1.114.4 (§DYN.4.3, I-4) — UN SOLO TURNO VIVO ─────────────────────────────────────────────────────────────────────
    // El tope es del DÍA, no de la corrida: dos corridas solapadas (cron y «sincronizar ahora», o dos instancias) que leyeran
    // cada una «lo gastado» al empezar gastarían hasta 2× el tope. La corrida entra por una transacción que sostiene
    // `pg_try_advisory_xact_lock` TODA la corrida (de transacción y no de sesión: el pool reparte conexiones); la que no lo
    // obtiene sale SIN pedir nada, sin escribir filas y sin evaluar AG-24. Vale para todo disparador (cron, `runBackground`,
    // `run()` con y sin cola, la sonda), porque todos llegan aquí.
    const timing: GradedTurnTiming = { ...this.gradedTurnTiming };
    const lockOpenedAt = Date.now();
    let acquired = false;
    let outcome = null as GradedIngestResult | null;
    try {
      await this.prisma.$transaction(
        async (lockTx) => {
          const [{ locked }] = await lockTx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${GRADED_TURNS_LOCK_KEY}) AS locked`;
          if (!locked) return;
          acquired = true;
          outcome = await this.ingestGradedEstimatesLocked(fx, { lockTx, expiresAt: lockOpenedAt + timing.lockTimeoutMs, timing });
        },
        { timeout: timing.lockTimeoutMs, maxWait: 10_000 },
      );
    } catch (e) {
      // La corrida terminó y lo que falla es CERRAR la transacción del candado (caducó a mitad: `lock_lost`/`lock_deadline`
      // ya lo registraron). El resultado es el de la corrida; el candado se soltó al caducar.
      if (!outcome) throw e;
      this.logger.warn(
        `graded-estimate-ingest: TURNO PSA — la transacción del candado no cerró limpia (${(e as Error).message}); ` +
          'el resultado de la corrida se conserva.',
      );
    }
    if (outcome) return outcome;
    if (acquired) throw new Error('graded-estimate-ingest: la corrida con el turno no devolvió resultado');
    this.logger.warn(
      'graded-estimate-ingest: otra corrida tiene el turno PSA (candado consultivo) ⇒ esta sale SIN pedir nada, sin escribir ' +
        'filas y sin evaluar AG-24 (`already_running`).',
    );
    return this.emitGradedVerdict(newGradedIngestResult(), { probe: false, cardsReturned: 0, creditsSpent: 0 }, {
      kind: 'stopped',
      reason: 'already_running',
    });
  }

  /** §DYN.4.3 — lo cargado al tope HOY (día CDMX), leído por la transacción del candado (si caducó, lanza). */
  private async spentTodayVia(lockTx: Prisma.TransactionClient, todayCdmx: string): Promise<number> {
    const spent = await lockTx.gradedEstimateSetScan.aggregate({
      where: { businessDate: new Date(`${todayCdmx}T00:00:00.000Z`) },
      _sum: { creditsCharged: true },
    });
    return spent._sum.creditsCharged ?? 0;
  }

  /** La corrida con el turno PSA en la mano (ver `ingestGradedEstimates`). */
  private async ingestGradedEstimatesLocked(
    fx: FxSnapshot,
    turn: { lockTx: Prisma.TransactionClient; expiresAt: number; timing: GradedTurnTiming },
  ): Promise<GradedIngestResult> {
    const result: GradedIngestResult = newGradedIngestResult();
    // v1.50.3-g (§4.38h.1-quater) — TODO lo que el veredicto de la fase 2 necesita, acumulado a escala
    // de CORRIDA. Se declara aquí arriba, junto al resultado, porque el veredicto se emite en TODAS las
    // salidas —incluidas las tempranas—: «el dial estaba en off» es una respuesta perfectamente válida
    // a «¿por qué no pasó nada?», y era una de las que hoy había que deducir leyendo el log entero.
    const ev = {
      probe: false,
      requestOk: false,
      cardsReturned: 0,
      /**
       * v1.51-b (TL-GE1) — créditos ATRIBUIBLES a las llamadas graded de esta corrida
       * (`metadata.apiCallsConsumed`), o `null` en cuanto UN set no pueda aislarlos. Arranca en 0
       * porque «no se pidió nada» es un coste conocido y exacto, no un desconocido.
       */
      creditsSpent: 0 as number | null,
      /**
       * v1.51-c (R1-ter) — cuántas peticiones se EMITIERON y por qué las demás no. Sin esto,
       * `requestOk:false` mezclaba «se pidió y falló» con «no se pidió», y el veredicto mandaba a leer
       * la línea «EL REQUEST FALLÓ» en las dos causas donde esa línea NO existe (sin llave / set sin
       * `pptSetId`) — el defecto (b) de R1, en las dos sospechas más probables del cero de producción.
       *
       * v1.51-d (R1-quater): «sin `pptSetId`» eran a su vez DOS causas —el catálogo se consultó y no
       * empató, vs. el catálogo NO se pudo consultar— y se publicaban como una sola. Se separan aquí,
       * en el acumulador, para que el veredicto no tenga que adivinar cuál fue.
       */
      requests: {
        attempted: 0,
        missingApiKey: false,
        /** Sets comprobados contra el catálogo de PPT que NO empataron ⇒ hay que mapearlos. */
        setsUnmatched: [] as string[],
        /** Sets cuyo mapeo NI SE INTENTÓ porque `/api/v2/sets` no respondió (con su causa). */
        mapperUnavailable: [] as { setExternalId: string; cause: 'daily_limit' | 'request_failed' }[],
      },
    };
    // Config COMPLETA (no la del storefront). v1.51 (M-46, §4.38r.7): el gate lee **`cfg.enabled` — el
    // DIAL CRUDO—, NUNCA `estimatesEnabled`/`highlightEnabled`**. Esos dos doblan la validez de claves
    // de CURADURÍA (`minUpsidePct`, `highlightGrades`, `maxRawMultiple`), y colgar de ellos la
    // obtención significaría que **un dedazo en un umbral de vitrina congela la llegada de datos**
    // (§4.38h.3). La variante `ForAdmin` es justo la que no apaga `enabled` por clave corrupta.
    const cfg = await this.pricing.loadGradedEstimateConfigForAdmin();
    if (!cfg.enabled) {
      this.logger.log(
        'graded-estimate-ingest: dial `grading_hook_enabled` = off → no se pide NADA al proveedor ' +
          '(cero créditos) y no se escribe NINGUNA fila. Es el dial ÚNICO del gancho (v1.51, §4.38r): ' +
          'se enciende con PUT /admin/settings { "gradingHookEnabled": "on" }, y encenderlo también ' +
          'PUBLICA las cifras.',
      );
      return this.emitGradedVerdict(result, ev, { kind: 'stopped', reason: 'dial_off' });
    }
    if (cfg.ingestConfigInvalid) {
      // R1: el dial está ENCENDIDO. El veredicto tiene que decir eso y NOMBRAR la clave: mandar a
      // «encender el dial» aquí es enviar al operador a arreglar lo único que ya estaba bien.
      // TL-GE6: el veredicto exige una lista NO VACÍA por tipo, y por eso la lista se desarma aquí. El
      // `if` sigue colgando de `cfg.ingestConfigInvalid` (fail-closed: si el cargador dice «inválida»,
      // NO se pide nada, pase lo que pase con la lista). El caso «inválida sin clave» es INALCANZABLE
      // —`ingestConfigInvalid` se DERIVA de `ingestInvalidKeys.length > 0` (`pricing.service.ts`)—, así
      // que si alguna vez se alcanza lo que hay es una divergencia del cargador: se NOMBRA en vez de
      // degradar a «no identificada(s)», que es la cadena no accionable que R1 vino a matar.
      const [primeraClaveInvalida, ...demasClavesInvalidas] = cfg.ingestInvalidKeys;
      const clavesInvalidas: readonly [string, ...string[]] =
        primeraClaveInvalida === undefined
          ? [
              'NINGUNA (BUG del cargador: marcó la config del ingest como INVÁLIDA sin nombrar ninguna ' +
                'clave — ingestConfigInvalid y ingestInvalidKeys divergieron; revisa ' +
                'loadGradedEstimateConfigForAdmin)',
            ]
          : [primeraClaveInvalida, ...demasClavesInvalidas];
      const keys = clavesInvalidas.join(', ');
      this.logger.warn(
        `graded-estimate-ingest: el dial \`grading_hook_enabled\` está en \`on\`, pero la config del ` +
          `INGEST tiene clave(s) PRESENTE(S)-e-INVÁLIDA(S): ${keys} → NO se pide nada (cero créditos) ` +
          'y NO se escribe ninguna fila. Corrige esa(s) clave(s) con PUT /admin/pricing/graded-estimates.',
      );
      return this.emitGradedVerdict(result, ev, {
        kind: 'stopped',
        reason: 'ingest_config_invalid',
        invalidConfigKeys: clavesInvalidas,
      });
    }
    // ⚠️ R1 — `result.enabled` describe EL DIAL, y por eso se pone aquí arriba y NO tres líneas más
    // abajo: mientras vivía después de las salidas tempranas, el veredicto recibía `enabled: false`
    // con el dial en `on` y publicaba «el dial está en off · enciende el dial». El operador lo veía
    // encendido y el único artefacto de diagnóstico que tiene le mentía sobre la causa. Hoy el «por
    // qué no pasó nada» viaja por `stopReason`, que es un dato aparte y explícito.
    result.enabled = true;

    // ALCANCE (v1.113⟨portada⟩, §DYN.4.1): TODAS las cartas con inventario RAW publicado de plataforma — ⛔ sin corte por
    // número de cartas (el dial `graded_estimate_ingest_max_cards_per_run` se retiró; lo que acota el gasto es el tope de
    // créditos por día CDMX, abajo). Sellado y gradeadas nunca (931). Se trae `firstListedAt` por pieza para el orden del
    // turno (§DYN.4.2: los sets nunca consultados, de la publicada hace más tiempo a la más nueva).
    const publishedRows = await this.prisma.inventoryItem.findMany({
      where: { ownerType: 'platform', status: 'listed', productType: 'raw' },
      select: { cardId: true, firstListedAt: true },
    });
    const firstListedByCard = new Map<string, Date | null>();
    for (const r of publishedRows as { cardId: string; firstListedAt?: Date | null }[]) {
      const prev = firstListedByCard.get(r.cardId);
      const at = r.firstListedAt ?? null;
      if (!firstListedByCard.has(r.cardId)) firstListedByCard.set(r.cardId, at);
      else if (at && (!prev || at < prev)) firstListedByCard.set(r.cardId, at);
    }
    const cardIds = [...firstListedByCard.keys()].sort();
    if (cardIds.length === 0) {
      this.logger.log(
        'graded-estimate-ingest: NINGUNA carta con inventario RAW publicado → no se pide nada (cero créditos).',
      );
      // R1: `no_scope`, NO «el request falló». Con `requestOk:false` el veredicto mandaba a buscar
      // líneas «PPT graded: EL REQUEST FALLÓ» que no existen — no hubo petición que pudiera fallar.
      return this.emitGradedVerdict(result, ev, { kind: 'stopped', reason: 'no_scope' });
    }
    result.cardsInScope = cardIds.length;

    const cards = await this.prisma.card.findMany({
      where: { id: { in: cardIds } },
      // `externalId`/`number` se traen AQUÍ para poder resolver carta↔fila del proveedor EN MEMORIA
      // (BE-GE3): son los dos identificadores que usa `resolveCardId`, y el conjunto ya está acotado.
      select: { id: true, setId: true, set: true, externalId: true, number: true, tcgplayerId: true, availableFinishes: true },
    });
    // §PPT-23: ids TCGplayer de los `set_base` en alcance (junto al ancla `Card.tcgplayerId`) — UNA consulta.
    const baseProducts = await this.prisma.cardProduct.findMany({
      where: { cardId: { in: cardIds }, kind: 'set_base', tcgplayerProductId: { gt: 0 } },
      select: { cardId: true, tcgplayerProductId: true },
    });
    const productIdsByCard = new Map<string, number[]>();
    for (const bp of baseProducts) {
      const arr = productIdsByCard.get(bp.cardId) ?? [];
      arr.push(bp.tcgplayerProductId);
      productIdsByCard.set(bp.cardId, arr);
    }
    // PSA-ACABADO: acabados reales de cada carta (los `set_base` vendibles = `availableFinishes`).
    const finishesByCard = new Map<string, Finish[]>();
    const bySet = new Map<string, { set: CardSet; allowed: Set<string> }>();
    const cardsById = new Map<string, { id: string; tcgplayerIds: number[] }>();
    for (const c of cards) {
      const ids = [...(productIdsByCard.get(c.id) ?? [])];
      if (isPptLinkAnchor(c.tcgplayerId)) ids.push(Number(c.tcgplayerId));
      cardsById.set(c.id, { id: c.id, tcgplayerIds: ids });
      finishesByCard.set(c.id, orderFinishes(c.availableFinishes?.length ? c.availableFinishes : ['normal']));
      if (!c.set) continue;
      const entry = bySet.get(c.setId) ?? { set: c.set, allowed: new Set<string>() };
      entry.allowed.add(c.id);
      bySet.set(c.setId, entry);
    }
    // INV-D — una sola query batcheada para TODO el alcance (jamás una por carta).
    const slabsByCard = await this.pricing.getPublishedSlabGradesBatch(cardIds);

    // Fecha de negocio de la corrida: UNA sola para todo el run. El gate de EVIDENCIA (§4.38m.2) mide
    // contra ella, y una corrida larga que cruzara la medianoche no puede cambiar de criterio a medias.
    const today = businessDateCdmx();

    // ⛔ ESCALADA silenciosa, evaluada A ESCALA DE CORRIDA (v1.50.2, techlead). Ver el bloque tras el
    // bucle: un set sin bloque PSA es un estado de datos NORMAL; la hipótesis «el proveedor ignoró
    // includeEbay» solo es indistinguible si NINGÚN set del run vio el bloque.
    let anySetSawGradedBlock = false;
    const setsWithoutGradedBlock: { setExternalId: string; detail: string }[] = [];
    /** Sets ya barridos EN MODO SONDA (los que costaron créditos sin poder escribir). */
    let probedSets = 0;
    // ⛔ (§4.38h.1-bis) — insumo de la ESCALADA POR SHAPE, también a escala de CORRIDA. Se cuentan las
    // CARTAS por shape servido, no las filas escritas: la pregunta es «¿qué está sirviendo PPT?», y esa
    // pregunta es independiente de los gates de dinero (una carta S1 descartada por muestra corta NO es
    // evidencia de que el proveedor haya cambiado de shape).
    const shapeCounts = { s1: 0, s2: 0 };
    // ⛔ (§4.38h.1-bis, v1.50.3-c) — ¿el conteo de shapes es una OBSERVACIÓN o un ECO de lo que pedimos?
    // `POKEMONPRICETRACKER_GRADED_FORMAT` viaja en el resultado de cada set; basta con que UNA llamada
    // de la corrida haya ido forzada para que el conteo global deje de ser evidencia sobre el proveedor.
    let forcedFormatSeen: GradedFormat = 'auto';
    // ⚠️ QA (v1.51-d) — **¿el recorrido cubrió TODO el alcance?** El bucle de abajo se puede cortar
    // antes de mirar todos los sets: tope de sonda, `break` por cuota diaria, `return` de escalada, presupuesto del día o
    // candado del turno (§DYN.4.3). Sin esta cuenta, la línea
    // «SETS NO PEDIDOS: N» —que el dueño lee como el total de sets sin mapear— es en realidad una
    // COTA INFERIOR presentada como total: una corrida SONDA podía imprimir «1 set(s)» habiendo 20 sin
    // mapear, sin ninguna marca de parcialidad. Se cuenta lo VISITADO y se compara con el alcance.
    let setsVisitados = 0;
    /**
     * v1.51-d — el RECUENTO DE PETICIONES tal y como lo lee el veredicto, calculado en el momento de
     * emitir (hay dos salidas `observed`: la de la escalada, dentro del bucle, y la del cierre).
     *
     * Aquí se desarma `mapperUnavailable` para que el tipo del veredicto pueda exigir una lista NO
     * VACÍA con su causa (misma técnica que `invalidConfigKeys`, TL-GE6): «el catálogo no respondió»
     * sin decir para qué sets, o sin decir por qué, es otra vez una cadena no accionable.
     */
    const recuentoDePeticiones = (): GradedRequestTally => {
      const [primeroSinComprobar, ...demasSinComprobar] = ev.requests.mapperUnavailable;
      return {
        attempted: ev.requests.attempted,
        missingApiKey: ev.requests.missingApiKey,
        setsUnmatched: ev.requests.setsUnmatched,
        mapper:
          primeroSinComprobar === undefined
            ? { available: true }
            : {
                available: false,
                cause: primeroSinComprobar.cause,
                sets: [
                  primeroSinComprobar.setExternalId,
                  ...demasSinComprobar.map((x) => x.setExternalId),
                ],
              },
        // El recorrido solo es COMPLETO si se miraron todos los sets VENCIDOS de la corrida y no se paró por presupuesto ni
        // por el candado (§DYN.4.3). Cualquier otra cosa convierte las listas de sets en una cota inferior, y el veredicto
        // tiene que decirlo.
        sweepComplete: setsVisitados === setsEnAlcance && !result.turns?.stoppedByBudget && !result.turns?.lockStop,
      };
    };

    // ── v1.113⟨portada⟩ (§DYN.4.2–4.3) — EL TURNO POR SET Y EL PRESUPUESTO DEL DÍA ──────────────────────────────────
    // La unidad es el SET (la petición pide el set entero). Solo se piden los VENCIDOS, en el orden del turno, y cada uno
    // solo si su estimado cabe en lo que queda del tope del día CDMX. Lo cargado al tope se escribe en la bitácora
    // `GradedEstimateSetScan` (append-only), que es la única fuente de «cuánto se gastó hoy».
    const dailyCreditCap = await this.settings.getNumber(SettingKey.GRADED_ESTIMATE_DAILY_CREDIT_CAP);
    const turnState = await this.loadGradedTurnState([...bySet.keys()], today);
    // AUTO-C (d): PENDIENTES = cartas con estimado automatico PREVIO a PSA-ACABADO (`estimateFinishScoped=false`, hoy no se lee) y
    // sin fila por acabado, cuyo ultimo escaneo no cerro la pregunta (`no_data`/`no_finish_split`). El escaner las prioriza
    // para que la cobertura se complete sola, sin que nadie pulse nada. Los sets nunca consultados ya salen primero por si mismos.
    const legacyOnly = new Set(
      (
        // MONEY-REF-EXEMPT: solo PRIORIZA el orden del escaner PSA (que set se consulta antes); no produce ningun monto cobrado, ofrecido ni valuado.
        await this.prisma.priceReference.findMany({
          where: {
            cardId: { in: cardIds },
            productType: 'graded',
            refKind: 'graded_estimate',
            estimateFinishScoped: false,
            isManualOverride: false,
          },
          select: { cardId: true },
          distinct: ['cardId'],
        })
      ).map((r) => r.cardId),
    );
    const closedScan = new Set(
      (
        await this.prisma.gradedEstimateCardScan.findMany({
          where: { cardId: { in: cardIds }, lastOutcome: { in: ['no_data', 'no_finish_split'] } },
          select: { cardId: true },
        })
      ).map((r) => r.cardId),
    );
    const setStates = [...bySet.entries()].map(([setId, e]) => {
      let minFirstListedAt: Date | null = null;
      for (const cid of e.allowed) {
        const at = firstListedByCard.get(cid) ?? null;
        if (at && (!minFirstListedAt || at < minFirstListedAt)) minFirstListedAt = at;
      }
      let pendingScoped = 0;
      for (const cid of e.allowed) if (legacyOnly.has(cid) && !closedScan.has(cid)) pendingScoped += 1;
      return { setId, lastOkDate: turnState.lastOk.get(setId)?.date ?? null, minFirstListedAt, pendingScoped, entry: e };
    });
    const dueOrder = orderDueSets(setStates, today);
    const turns: GradedTurnsRunSummary = {
      dailyCreditCap,
      creditsSpentBefore: turnState.spentToday,
      creditsChargedThisRun: 0,
      setsInScope: bySet.size,
      setsDue: dueOrder.length,
      setsRequested: 0,
      setsOverCap: 0,
      stoppedByBudget: false,
      lockStop: null,
    };
    result.turns = turns;
    const setsEnAlcance = dueOrder.length;
    if (dailyCreditCap <= 0 || dueOrder.length === 0) {
      // Nada que pedir: o el tope del día es 0 (§DYN.3: «0 = no se pide nada»), o todos los sets en alcance se consultaron
      // hace < 7 días (930: «una vez por semana, no más»). El aviso AG-24 se evalúa igual.
      this.logger.log(
        dailyCreditCap <= 0
          ? 'graded-estimate-ingest: TURNO PSA — `graded_estimate_daily_credit_cap` = 0 ⇒ no se pide nada (cero créditos).'
          : `graded-estimate-ingest: TURNO PSA — ningún set vencido (${bySet.size} en alcance, todos consultados hace < ` +
              `${GRADED_TURN_CYCLE_DAYS} días) ⇒ no se pide nada.`,
      );
      await this.evaluatePsaCycleAlert(setStates, turnState, dailyCreditCap, today);
      return this.emitGradedVerdict(result, ev, {
        kind: 'stopped',
        reason: dailyCreditCap <= 0 ? 'daily_credit_cap_zero' : 'nothing_due',
      });
    }

    for (const { setId: turnSetId, entry } of dueOrder) {
      const { set, allowed } = entry;
      // ── ACOTA EL GASTO DE LA SONDA (§4.38h.5) ────────────────────────────────────────────────────
      // Se evalúa ANTES de pedir el siguiente set —o sea antes de gastar— y no después. La sonda no
      // ingesta: solo contesta «¿qué shape sirve PPT?». En cuanto UN set trae bloque PSA, la pregunta
      // está contestada y seguir barriendo sets solo compra la misma respuesta con el crédito del dueño.
      // Si ningún set lo trae, sí conviene insistir un poco (un set sin ventas PSA es normal), pero con
      // tope: `GRADED_PROBE_MAX_SETS`. El tope se LOGUEA al aplicarse — un límite silencioso sería el
      // mismo error que el aviso inalcanzable de §4.38h.1-ter.
      if (ev.probe && (anySetSawGradedBlock || probedSets >= GRADED_PROBE_MAX_SETS)) {
        this.logger.warn(
          `graded-estimate-ingest: SONDA — se para tras ${probedSets} set(s) ` +
            (anySetSawGradedBlock
              ? 'porque uno ya trajo bloque PSA: la pregunta está contestada y cada set extra cuesta créditos.'
              : `por el tope de sonda (${GRADED_PROBE_MAX_SETS}): ninguno trajo bloque PSA y no se sigue ` +
                'quemando cuota. Vuelve a correr con otro inventario publicado si quieres más evidencia.'),
        );
        break;
      }
      // A partir de aquí ESTE set se mira (se pida o no se pida): cuenta como recorrido. El `break` de
      // arriba va ANTES a propósito — un set que la sonda ya no llegó a mirar es justo lo que hace que
      // las listas de sets del veredicto sean una cota inferior.
      setsVisitados += 1;
      // BE-GE3 (techlead) — índice EN MEMORIA de las cartas de ESTE set que están en alcance. El
      // resolver por fila hacía 1-3 queries DENTRO del bucle del ingest (externalId → (set,number) →
      // variantes de número) sobre un conjunto que ya teníamos materializado: con 250 cartas por
      // corrida eso son hasta 750 round-trips para responder algo que es un `Map.get`. Se resuelve
      // contra las cartas EN ALCANCE a propósito: la línea de abajo ya descarta todo lo que no esté
      // en `allowed`, así que acotar el índice no cambia ni una decisión.
      const index = this.buildGradedCardIndex(cardsById, allowed);
      const map = await this.pptSetMapper.resolveForSets([set]);
      // v1.51-d (R1-quater): el mapper dice SI hay `pptSetId` y, si no, POR QUÉ. `resolveForSets`
      // siempre puebla la entrada del set que se le pasa; si alguna vez no lo hiciera, se trata como
      // «no comprobado» —nunca como «comprobado y sin mapeo»—: inventar la causa cara es justo lo que
      // este arreglo elimina.
      const mapping: PptSetMapping = map.get(set.id) ?? {
        pptSetId: null,
        reason: 'mapper_unavailable',
        cause: 'request_failed',
      };
      const providerSetId = mapping.pptSetId;
      // v1.113 (§DYN.4.3) — PRESUPUESTO, antes de gastar. Un set sin `pptSetId` no cuesta (no hay petición).
      const lastOk = turnState.lastOk.get(turnSetId);
      const est =
        providerSetId == null ? 0 : estimateSetCredits(lastOk?.measured ?? null, turnState.catalogCards.get(turnSetId) ?? 0);
      // v1.114.4 (§DYN.4.3, I-4) — ANTES de escribir o pedir nada de este set, con el turno en la mano:
      // (1) lo gastado hoy se RELEE por `lockTx` (no el acumulado en memoria: una corrida que perdió el candado pudo cargar
      //     su último set); si la transacción caducó, la lectura lanza ⇒ `lock_lost`;
      // (2) si al candado no le alcanza para un set entero (plazo del proveedor + 60 s) ⇒ `lock_deadline`.
      // Así ningún set queda en vuelo sin candado.
      let spentNow: number;
      try {
        spentNow = await this.spentTodayVia(turn.lockTx, today);
      } catch (e) {
        turns.lockStop = 'lock_lost';
        this.logger.warn(
          `graded-estimate-ingest: TURNO PSA — se perdió el candado (${(e as Error).message}) ⇒ la corrida PARA sin pedir ` +
            `el set ${set.externalId} (lock_lost).`,
        );
        break;
      }
      if (turn.expiresAt - Date.now() < turn.timing.deadlineMarginMs) {
        turns.lockStop = 'lock_deadline';
        this.logger.warn(
          `graded-estimate-ingest: TURNO PSA — al candado le quedan ${Math.max(0, turn.expiresAt - Date.now())} ms (< ` +
            `${turn.timing.deadlineMarginMs} ms para un set entero) ⇒ la corrida PARA antes del set ${set.externalId} ` +
            '(lock_deadline); lo que queda lo pide la siguiente.',
        );
        break;
      }
      const remaining = dailyCreditCap - spentNow;
      if (providerSetId != null && est > dailyCreditCap) {
        turns.setsOverCap += 1;
        this.logger.warn(
          `graded-estimate-ingest: TURNO PSA — set ${set.externalId} cuesta ~${est} créditos > tope del día ` +
            `(${dailyCreditCap}) ⇒ se SALTA (over_daily_cap); lo cuenta el aviso AG-24.`,
        );
        await this.recordGradedSetScan(turnSetId, today, 'over_daily_cap', est, null, 0, allowed.size, 0);
        continue;
      }
      if (providerSetId != null && est > remaining) {
        turns.stoppedByBudget = true;
        this.logger.log(
          `graded-estimate-ingest: TURNO PSA — el set ${set.externalId} (~${est} créditos) no cabe en lo que queda del ` +
            `tope del día (${remaining} de ${dailyCreditCap}) ⇒ la corrida PARA (no se salta: un set grande no muere de hambre).`,
        );
        break;
      }
      const res = await this.pptBulk.fetchGradedEstimatesForSet({
        set,
        providerSetId,
        grades: cfg.grades,
        minSampleCount: cfg.minSampleCount,
        sourceStat: cfg.sourceStat,
        // v1.50.3 (§4.38m.2) — GATE DE EVIDENCIA: el MISMO `freshnessDays` que aplica la lectura, pero
        // aplicado en la ESCRITURA contra la fecha de la ÚLTIMA VENTA del proveedor. Sin él, cada
        // corrida reescribía `capturedDate = hoy` sobre una mediana congelada y la cifra parecía fresca
        // PARA SIEMPRE: el feed rancio disfrazado de fresco por nuestro propio job.
        freshnessDays: cfg.freshnessDays,
        today,
        // v1.114.4 (§DYN.4.3): plazo FINITO del set entero; vencido ⇒ petición fallida (`failed`, cargando `est`).
        timeoutMs: turn.timing.providerTimeoutMs,
      });
      result.sets += 1;
      // Insumos del VEREDICTO (§4.38h.1-quater). `cardsReturned` es el denominador del coste medido:
      // lo que el proveedor DEVOLVIÓ, que con `fetchAllInSet=true` puede ser el set entero y no nuestro
      // inventario — la premisa que hay que verificar con crédito real, no discutir.
      if (res.probe) {
        ev.probe = true;
        result.probe = true;
        probedSets += 1;
      }
      if (res.requestOk) ev.requestOk = true;
      // R1-ter: el provider dice si NO llegó a pedir y por qué. `null` ⇒ sí hubo petición (el caso
      // normal, y también el del rechazo de parámetro, que responde con un 4xx real).
      //
      // ⛑️ R-3 (v1.51-e) — **EL `else` QUE AFIRMABA «HUBO PETICIÓN» NO TENÍA CANDADO.** Esto era una
      // cadena `if/else if/else`: un CUARTO motivo de «no se pidió» (circuit-breaker, skip por scope,
      // rate-limit local…) caía en el `else`, incrementaba `attempted` y el veredicto mandaba al
      // operador a «EL REQUEST FALLÓ» **por una petición que nunca se emitió**. Es el defecto (b) de R1
      // palabra por palabra, en el dato que gobierna la CITA. Con el `switch` + `never`, un motivo nuevo
      // **no compila** hasta que alguien decida qué significa. Conducta HOY: idéntica.
      switch (res.noRequestReason) {
        case 'missing_api_key':
          ev.requests.missingApiKey = true;
          break;
        case 'set_without_ppt_set_id':
          // ⚠️ R1-quater — «no tiene pptSetId» NO es una causa: son DOS, con acciones opuestas. Si el
          // catálogo de PPT ni se pudo consultar (cuota agotada por el barrido RAW de esta misma
          // corrida, o red), mandar a «mapear estos sets» es la acción equivocada sobre una causa falsa.
          //
          // ⛑️ R-3 — mismo candado ocho líneas abajo: un TERCER `reason` en `PptSetMapping` (p. ej.
          // `'ambiguous'`) heredaba en silencio el titular «no está mapeado» por caer en el `else`.
          if (mapping.pptSetId === null) {
            switch (mapping.reason) {
              case 'mapper_unavailable':
                ev.requests.mapperUnavailable.push({ setExternalId: set.externalId, cause: mapping.cause });
                break;
              case 'unmatched':
                ev.requests.setsUnmatched.push(set.externalId);
                break;
              default: {
                const motivoSinRama: never = mapping;
                this.logger.warn(
                  `graded-estimate-ingest: el mapper devolvió un motivo SIN RAMA para ${set.externalId} ` +
                    `(${JSON.stringify(motivoSinRama)}). NO se clasifica como «sin mapeo» ni como «sin ` +
                    'comprobar»: heredar un titular ajeno es justo el defecto que R1 vino a cerrar.',
                );
                break;
              }
            }
          } else {
            // Contradicción (hoy inalcanzable): el provider dijo «sin pptSetId» y el mapper SÍ dio uno.
            // Se conserva la clasificación histórica para no cambiar conducta.
            ev.requests.setsUnmatched.push(set.externalId);
          }
          break;
        case null:
          // El ÚNICO caso en el que se puede afirmar «se emitió una petición». Antes era el `else`.
          ev.requests.attempted += 1;
          break;
        default: {
          const motivoSinRama: never = res.noRequestReason;
          // Fail-closed: un motivo desconocido NO cuenta como petición emitida. Si contara, el veredicto
          // citaría «EL REQUEST FALLÓ» sobre una petición que quizá nunca salió. Sin rama, la corrida
          // cae en el titular honesto («ninguna causa conocida ⇒ repórtalo»), que es el correcto.
          this.logger.warn(
            `graded-estimate-ingest: el provider devolvió un \`noRequestReason\` SIN RAMA ` +
              `(${JSON.stringify(motivoSinRama)}) para ${set.externalId}. NO se cuenta como petición ` +
              'emitida: afirmar que hubo petición es lo que manda al operador al log equivocado.',
          );
          break;
        }
      }
      ev.cardsReturned += res.fetchedRaw;
      // TL-GE1: se SUMA lo atribuible; un solo set que no pueda aislarlo deja la corrida entera sin
      // cifra. No se completa con el contador diario del cliente: es el dato contaminado que se retiró.
      if (res.gradedApiCallsConsumed == null) ev.creditsSpent = null;
      else if (ev.creditsSpent != null) ev.creditsSpent += res.gradedApiCallsConsumed;
      result.unrecognized += res.drops.filter((d) => d.reason === 'unrecognized_shape').length;
      result.skippedSample += res.drops.filter((d) => d.reason === 'sample_too_small').length;
      result.skippedEvidence += res.drops.filter(
        (d) => d.reason === 'evidence_too_old' || d.reason === 'evidence_unknown',
      ).length;
      // Contador PROPIO (§4.38h.1-bis): NO se suma a `skippedSample` ni a `skippedEvidence`. Fundirlos
      // haría invisible la única señal que dice «este proveedor no sirve para la fase 2».
      result.skippedShapeS2 += res.drops.filter((d) => d.reason === 'shape_not_persistible_s2').length;
      shapeCounts.s1 += res.shapeCounts.s1;
      shapeCounts.s2 += res.shapeCounts.s2;
      if (res.forcedFormat !== 'auto') forcedFormatSeen = res.forcedFormat;

      if (res.sawGradedBlock) anySetSawGradedBlock = true;

      // v1.113 (§DYN.4.3–4.4) — BITÁCORA DEL TURNO para este set. `ok` ⇔ el proveedor RESPONDIÓ (con o sin dato) y no fue
      // sonda; solo `ok` mueve relojes. Lo cargado al tope = lo medido o, si el proveedor no lo dijo, el estimado.
      const turnOutcome = this.gradedSetOutcome(res, providerSetId);
      const measured = res.gradedApiCallsConsumed ?? null;
      const charged = turnOutcome === 'unmapped' || res.noRequestReason != null ? 0 : (measured ?? est);
      if (res.noRequestReason == null) turns.setsRequested += 1;
      turns.creditsChargedThisRun += charged;
      const setScanId =
        res.noRequestReason === 'missing_api_key'
          ? null // sin llave no hubo petición ni gasto: no se escribe fila (no es un estado del set)
          : await this.recordGradedSetScan(turnSetId, today, turnOutcome, est, measured, charged, allowed.size, res.fetchedRaw);
      if (turnOutcome === 'ok') turnState.lastOk.set(turnSetId, { date: today, measured });
      const writtenCards = new Set<string>();
      const noSplitCards = new Set<string>();
      // PSA-ACABADO: raw VIGENTE por (carta, acabado) del set, UNA query; sin ella el estimado de ese acabado no se escribe.
      let rawFinishKeys: Set<string> | null = null;
      const rawVigente = async (): Promise<Set<string>> => {
        if (rawFinishKeys) return rawFinishKeys;
        const since = new Date(`${today}T00:00:00.000Z`);
        since.setUTCDate(since.getUTCDate() - cfg.freshnessDays);
        rawFinishKeys = await this.rawFinishKeysFor([...allowed], since);
        return rawFinishKeys;
      };

      // ⚠️ AMBIGÜEDAD SILENCIOSA — se evalúa a escala de CORRIDA, no de set (v1.50.2, techlead).
      //
      // Antes, el primer set que devolvía entradas sin bloque PSA PARABA la corrida entera. La condición
      // es ambigua por naturaleza («no hay ventas PSA de este set» vs «el proveedor ignoró includeEbay»)
      // —eso no cambió—, pero la CONSECUENCIA estaba mal calibrada: **un set sin ventas PSA es un estado
      // de datos normal**, así que un set inocente abortaba el run habiendo gastado ya sus créditos, y
      // encima le entregaba al arquitecto un veredicto que la evidencia no sostenía.
      //
      // La ambigüedad es real solo si NINGÚN set del run vio el bloque. En cuanto uno lo ve, el shape
      // queda CONFIRMADO y los demás son un `skip` con traza. Por eso aquí solo se acumula.
      if (res.escalate?.reason === 'no_graded_block_in_response') {
        result.skippedNoGradedBlock += 1;
        if (turnOutcome === 'ok' && setScanId) await this.markGradedCardsScanned(allowed, writtenCards, setScanId);
        setsWithoutGradedBlock.push({ setExternalId: set.externalId, detail: res.escalate.detail });
        this.logger.warn(
          `graded-estimate-ingest: set ${set.externalId} devolvió entradas SIN bloque PSA → se SALTA ` +
            '(un set sin ventas PSA es normal). Si NINGÚN set del run lo trae, se escala al cierre.',
        );
        await this.auditGradedSkip('graded_estimate.ingest.skipped', null, {
          setExternalId: set.externalId,
          reason: 'no_graded_block_in_response',
          detail: res.escalate.detail,
        });
        continue;
      }

      // ⛔ ESCALADA DURA — se PARA y se devuelve; no se intenta ninguna vía alternativa. Aquí el
      // proveedor RECHAZÓ el parámetro (no es ambiguo: lo dijo con un 4xx), así que seguir barriendo
      // solo quemaría créditos para obtener el mismo rechazo set tras set.
      if (res.escalate) {
        result.escalation = res.escalate;
        this.logger.error(
          `⛔ graded-estimate-ingest ESCALADA AL ARQUITECTO (regla 9, §4.38h.4): ${res.escalate.reason}. ` +
            `${res.escalate.detail} — el job PARA. NO se implementa el modo «una petición por carta»: ` +
            'cambia el modelo de coste (2 créditos × carta) y obliga a un ingest CURADO POR LISTA, que ' +
            'es decisión de arquitectura y de presupuesto.',
        );
        await this.auditGradedSkip('graded_estimate.ingest.escalated', null, {
          setExternalId: set.externalId,
          ...res.escalate,
        });
        // El veredicto se emite TAMBIÉN aquí: ésta es la salida en la que el dueño más necesita leer,
        // sin bucear, qué pasó y que la decisión es del arquitecto. Va como `observed` — aquí SÍ se
        // preguntó (el proveedor contestó rechazando), así que la conclusión es sobre el proveedor.
        return this.emitGradedVerdict(result, ev, {
          kind: 'observed',
          requestOk: ev.requestOk,
          requests: recuentoDePeticiones(),
          shapeCounts,
          forcedFormat: forcedFormatSeen,
        });
      }

      // La traza de los DESCARTES del parser es obligatoria: sin ella, el descarte por muestra baja es
      // invisible para el operador (la fila sencillamente no existe y el preview dice `NO_PSA10`).
      for (const d of res.drops) {
        this.logger.warn(
          d.reason === 'shape_not_persistible_s2'
            ? // (§4.38h.1-bis) — este motivo NO es «una carta menos»: es la señal de que el proveedor
              // no está dando lo que la fase 2 necesita. Se nombra distinto en el log para que no se
              // lea como un descarte de rutina cuando alguien greppee la corrida.
              `graded-estimate-ingest: SHAPE NO PERSISTIBLE (S2, gradedPrices escalar) set=` +
                `${set.externalId} card=${d.externalId ?? 'n/d'} — el escalar no trae count ni fecha ` +
                'de última venta, así que NO puede pasar el gate de confianza por construcción. ' +
                `NO se escribe. muestra=${d.sample}`
            : `graded-estimate-ingest: DESCARTADA entrada (${d.reason}) set=${set.externalId} ` +
                `card=${d.externalId ?? 'n/d'} count=${d.count ?? 'DESCONOCIDO'} muestra=${d.sample}`,
        );
        await this.auditGradedSkip('graded_estimate.ingest.skipped', null, {
          setExternalId: set.externalId,
          providerCardId: d.externalId,
          reason: d.reason,
          count: d.count,
          sample: d.sample,
        });
      }

      for (const row of res.rows) {
        // BE-GE3: resolución EN MEMORIA — cero queries dentro del bucle (antes: 1-3 por fila).
        // §PPT-23: casado EXACTO por `tcgPlayerId`; sin enlace (o sin id) ⇒ la fila no escribe.
        const cardId = resolveGradedCardId(index, row.tcgPlayerId);
        if (!cardId || !allowed.has(cardId)) continue; // fuera del alcance publicado ⇒ no se escribe.
        // INV-D: con slab publicado de ese grado, esa fila es DINERO de una pieza real.
        if ((slabsByCard.get(cardId) ?? []).includes(row.gradeValue)) {
          result.skippedSlabPublished += 1;
          this.logger.warn(
            `graded-estimate-ingest: SALTADA card=${cardId} PSA ${row.gradeValue} — hay slab PUBLICADO ` +
              'de ese grado (INV-D, §4.38l): esa fila es su precio de mercado REAL, no un estimado.',
          );
          await this.auditGradedSkip('graded_estimate.ingest.skipped', cardId, {
            reason: 'slab_published',
            gradeValue: row.gradeValue,
          });
          continue;
        }
        // PSA-ACABADO (spec §2): a QUE acabado pertenece la cifra. Nunca se reparte una cifra de carta entre acabados.
        const decision = resolveEstimateFinish(row, finishesByCard.get(cardId) ?? ['normal']);
        if (decision.kind === 'no_split') {
          if (!noSplitCards.has(cardId)) {
            noSplitCards.add(cardId);
            result.noFinishSplit += 1;
          }
          continue;
        }
        if (decision.kind === 'skip') continue;
        // Solo `per_finish`: el raw del MISMO acabado es contra lo que se valida su cifra (en `card_level` la valida el gate de lectura).
        if (row.finishScope === 'per_finish' && !(await rawVigente()).has(`${cardId}|${decision.finish}`)) {
          result.skippedNoRaw += 1;
          continue;
        }
        // INV-FX: `currency` viaja tal cual del proveedor; el escritor decide dónde cae el numeral.
        const wrote = await this.pricing.persistGradedEstimateReference(
          cardId,
          row.gradeValue,
          decision.finish,
          { amountCents: row.amountCents, currency: row.currency, source: 'pokemonpricetracker' },
          fx,
        );
        if (wrote) {
          result.written += 1;
          writtenCards.add(cardId);
        }
        // El escritor NO pisó la fila del día. Dos motivos posibles, ambos «hay algo mejor ahí y no se
        // toca»: (a) override MANUAL (§O.6) — el caso normal —, y desde v1.50.3-f (M-43, §4.38l.4.3
        // regla 2) (b) la fila ya es `refKind='market'`, o sea DINERO de una pieza real, que el ingest
        // jamás degrada a estimado. El contador se comparte a propósito: es «saltadas por respetar lo
        // que ya había», y el motivo exacto queda en la traza del escritor (warn con card/grado). (b)
        // es hoy inalcanzable —no existe escritor automático de mercado `graded` (§4.38l.4.6, candado
        // 4) y toda captura humana con `intent:"market"` deja `isManualOverride=true`, que cae en (a).
        else result.skippedManual += 1;
      }

      // v1.113 (§DYN.4.4): cada carta del set EN ALCANCE queda consultada (`written` si se escribió ≥ 1 grado, `no_data` si no).
      if (turnOutcome === 'ok' && setScanId) await this.markGradedCardsScanned(allowed, writtenCards, setScanId, noSplitCards);

      if (res.dailyLimited) {
        result.dailyLimited = true;
        this.logger.warn('graded-estimate-ingest: 429 DAILY → PARADA (lo ya escrito se conserva).');
        break;
      }
    }

    // v1.113 (§DYN.4.5) — AG-24 al final de cada corrida con el dial encendido. v1.114.4: la evalúa quien tiene el turno; con
    // el candado perdido, ya no es esta corrida.
    if (turns.lockStop !== 'lock_lost') await this.evaluatePsaCycleAlert(setStates, turnState, dailyCreditCap, today);

    // ⛔ ESCALADA SILENCIOSA — el veredicto se emite AQUÍ, con la corrida entera delante.
    //
    // La regla: se escala **solo si NINGÚN set del run vio bloque PSA**. Ése es el único estado en que
    // «el proveedor ignoró includeEbay» y «ninguno de estos sets tiene ventas PSA» son de verdad
    // indistinguibles, y por tanto el único en que la decisión le toca a un humano. Si al menos un set
    // lo vio, el shape está CONFIRMADO por observación y los sets sin bloque quedan como `skip` con
    // traza (ya auditados arriba, uno por uno). Es la diferencia entre un veredicto que la evidencia
    // sostiene y uno que dispara un rediseño de arquitectura y presupuesto sin motivo.
    if (!anySetSawGradedBlock && setsWithoutGradedBlock.length > 0) {
      result.escalation = {
        reason: 'no_graded_block_in_response',
        detail:
          `NINGUNO de los ${setsWithoutGradedBlock.length} set(s) barridos con includeEbay=true trajo un ` +
          'bloque PSA reconocible en toda la corrida. Con cero observaciones positivas no se puede ' +
          'distinguir «estos sets no tienen ventas PSA» de «el proveedor IGNORÓ el parámetro». Sets: ' +
          `${setsWithoutGradedBlock.map((x) => x.setExternalId).join(', ')}. Muestra del primero: ` +
          `${setsWithoutGradedBlock[0].detail}`,
      };
      this.logger.error(
        `⛔ graded-estimate-ingest ESCALADA AL ARQUITECTO (regla 9, §4.38h.4): ${result.escalation.reason}. ` +
          `${result.escalation.detail}`,
      );
      await this.auditGradedSkip('graded_estimate.ingest.escalated', null, {
        ...result.escalation,
        setsWithoutGradedBlock: setsWithoutGradedBlock.map((x) => x.setExternalId),
      });
    }

    // ⛔ ESCALADA POR SHAPE (v1.50.3-a, §4.38h.1-bis) — «PPT sirve mayoritariamente S2».
    //
    // Qué significa y por qué NO se parchea aquí: `gradedPrices.psaN` es un ESCALAR y por construcción
    // no trae ni `count` ni fecha de última venta, o sea **ninguna** de las dos piezas de evidencia con
    // las que se calculan las pruebas 1 y 2 del gate de confianza (§O.7). No es un S1 degradado que se
    // arregle con un dial: **no hay nada que configurar**. Si es lo que el proveedor sirve de forma
    // dominante, lo que el hallazgo dice no es «hay un bug» sino **«la fase 2 no es viable con este
    // proveedor»**, y elegir entre degradar a manual de forma permanente, buscar un segundo proveedor o
    // pagar el plan que exponga `salesByGrade` es decisión de **producto y de costo** ⇒ vuelve al
    // ARQUITECTO (regla 9). Diseñar el parche antes de tener la evidencia sería reincidir en P-6.
    //
    // **No hay acantilado detrás**: la degradación a manual ya está diseñada, aceptada y funcionando
    // (es el estado de v1.50). No se pierde la feature, se pierde su AUTOMATIZACIÓN — por eso el job no
    // aborta ni destruye nada: deja el veredicto, con la cuenta que lo sostiene, y sigue.
    //
    // El umbral de la vía (B) es **mayoría estricta** (`s2 > s1`) y no «≥ 1 carta con S2», por la misma
    // lección que dejó el 401/403 tratado como «no admite el parámetro»: una escalada dispara una
    // decisión de arquitectura y de presupuesto, así que **tiene que poder sostener su veredicto**. Una
    // carta suelta en S2 conviviendo con S1 mayoritario no es un cambio de shape del proveedor; queda
    // contada en `skippedShapeS2` y auditada carta por carta, que es donde se ve.
    //
    // ── v1.50.3-c (techlead) — DOS FORMAS DE AUTOINDUCIR EL VEREDICTO, ambas cerradas ──────────────
    // Mismo criterio declarado («una escalada tiene que poder sostener su veredicto»), aplicado a la
    // corrida entera y no solo al umbral:
    //
    //  (a) **Formato FORZADO por el operador.** Con `POKEMONPRICETRACKER_GRADED_FORMAT=graded_prices`,
    //      `parseGradedEntry` fija `useS1 = false` y TODA carta con bloque `gradedPrices` se cuenta
    //      como S2 — aunque la misma entrada traiga `ebay.salesByGrade` perfectamente persistible. El
    //      conteo resultante no habla del proveedor: habla de **lo que nosotros le pedimos mirar**, y
    //      §4.38h.1-bis declara ese forzado explícitamente LEGAL (es la vía para inspeccionar un shape).
    //      Escalar ahí es el mismo falso positivo que el `jsonb` reordenado del inventario: gritar por
    //      algo que hicimos nosotros. ⇒ con `forcedFormat !== 'auto'` **no se escala**; se deja `warn`
    //      con el conteo, para que el operador vea que su override es lo que está tapando la señal.
    //  (b) **Sin SUELO DE MUESTRA, `1 > 0` satisface la mayoría estricta.** Una corrida con UNA sola
    //      carta con bloque PSA bastaba para disparar una decisión de arquitectura y presupuesto. Con
    //      el alcance acotado por diseño (curaduría manual en fase 1, y desde v1.113 el turno por set con tope de
    //      créditos) los denominadores diminutos son **normales**, no excepcionales. El suelo no
    //      pretende dar significancia estadística —para eso haría falta un muestreo que este job no
    //      hace—, solo evitar que el ruido de una o dos observaciones se presente como el shape
    //      dominante del proveedor. Por debajo del suelo **se informa y no se escala**: la evidencia no
    //      se pierde, se acumula en el log y en `skippedShapeS2`, y la siguiente corrida con más cartas
    //      la sostendrá o la desmentirá.
    //
    // En los dos casos el job hace exactamente lo mismo que antes con las cartas (S2 sigue siendo NO
    // PERSISTIBLE y se sigue saltando carta por carta): lo único que cambia es que **no se emite un
    // veredicto que la evidencia no sostiene**.
    //
    // ── v1.50.3-c (ARQUITECTO, §4.38h.1-ter / GU-A25) — el suelo de (b) se AJUSTA, y hay una vía (A) ──
    // El arquitecto ratificó la exigencia de muestra mínima y **corrigió su forma**: un suelo ABSOLUTO
    // de 5 era él mismo un aviso inalcanzable (ver el bloque de `shapeFloor`, abajo). Queda:
    //   (A) `s1 == 0 && s2 >= 1`  ⇒ escala SIEMPRE, sin suelo.
    //   (B) `s2 > s1`             ⇒ escala con suelo `min(5, cartas en alcance de la corrida)`.
    // La guarda del formato forzado (a) **se mantiene y aplica a las dos vías**: un conteo inducido por
    // nuestro propio override no es evidencia sobre el proveedor, venga por (A) o por (B) — con
    // `GRADED_FORMAT=graded_prices` el «cero S1» es literalmente lo que ordenamos que pasara.
    const shapeObservations = shapeCounts.s1 + shapeCounts.s2;
    // ⚠️ v1.51-b (TL-GE2/R2) — **UNA sola definición de «conteo inducido», la del veredicto.**
    // Aquí había una copia divergente (`forcedFormatSeen !== 'auto'`) que NO eximía a la sonda,
    // mientras `gradedPhase2Verdict` sí la exime. Con `probe=true` y `GRADED_FORMAT` fijado, la MISMA
    // corrida emitía «no se escala» (veredicto) y «NO_VIABLE, ESCALA AL ARQUITECTO» (esta rama) a la
    // vez: dos conclusiones opuestas sobre la misma evidencia, una de ellas capaz de disparar una
    // decisión de arquitectura y presupuesto. La sonda clasifica por observación pura, así que su
    // conteo NO es inducido — y ahora las dos superficies lo dicen igual porque leen la misma función.
    const shapeVerdictInduced = shapeCountIsInduced({ probe: ev.probe, forcedFormat: forcedFormatSeen });
    // ⚠️ SUELO **RELATIVO** (§4.38h.1-ter, GU-A25). El suelo absoluto de 5 que propuse tenía **el mismo
    // bug que acabábamos de arreglar con `STALE`**: un aviso INALCANZABLE. El alcance del ingest es
    // «solo cartas con inventario publicado» (§4.38h.3), así que una tienda con **3 cartas** en las que
    // las 3 devuelvan S2 nunca llegaría a 5 ⇒ la fase 2 quedaría muerta **en silencio**, con su propio
    // detector apagado. `min(5, cartasDeLaCorrida)` deja al 5 gobernando la operación normal (catálogo
    // real) y le quita la capacidad de **bloquear el aviso** justo donde más desapercibido pasaría.
    //
    // El denominador del suelo es `cardsInScope` —las cartas que la corrida MIRÓ— y no `shapeObservations`
    // (las que trajeron bloque PSA): con `min(5, observadas)` la condición sería `observadas >= observadas`,
    // o sea siempre verdadera, y el suelo no existiría. El suelo tiene que hablar del TAMAÑO DE LA CORRIDA.
    const shapeFloor = Math.min(GRADED_SHAPE_ESCALATION_MIN_CARDS, result.cardsInScope);
    // (A) NUNCA hemos visto un S1 ⇒ escala **sin suelo**. «Cero S1» es cualitativamente distinto de «una
    //     mezcla en la que S2 gana»: sugiere que el campo que necesitamos **no existe en este plan o en
    //     esta cuenta**, y ahí una sola observación ya es informativa. El coste de escalar de más es una
    //     conversación; el de no escalar es una feature muerta sin que nadie se entere.
    const neverSawS1 = shapeCounts.s1 === 0 && shapeCounts.s2 >= 1;
    // (B) MAYORÍA ESTRICTA con suelo relativo. Sin porcentajes mágicos: el criterio es «S2 gana».
    const s2DominantWithFloor = shapeCounts.s2 > shapeCounts.s1 && shapeObservations >= shapeFloor;
    const shapeTriggered = neverSawS1 || s2DominantWithFloor;
    if (!result.escalation && shapeCounts.s2 > shapeCounts.s1 && (shapeVerdictInduced || !shapeTriggered)) {
      this.logger.warn(
        `graded-estimate-ingest: S2 mayoritario (${shapeCounts.s2} S2 / ${shapeCounts.s1} S1 sobre ` +
          `${shapeObservations} carta(s) con bloque PSA, ${result.cardsInScope} en alcance) pero NO se ` +
          'escala — ' +
          (shapeVerdictInduced
            ? `la corrida fue con POKEMONPRICETRACKER_GRADED_FORMAT="${forcedFormatSeen}" (formato ` +
              'FORZADO, §4.38h.1-bis): el conteo refleja lo que le pedimos mirar al proveedor, no lo ' +
              'que sirve, así que no puede sostener «la fase 2 no es viable». Vuelve a correr con ' +
              'GRADED_FORMAT=auto para obtener un veredicto sobre el PROVEEDOR.'
            : `la corrida vio ${shapeObservations} carta(s) con bloque PSA y el suelo de esta corrida ` +
              `es ${shapeFloor} (= min(${GRADED_SHAPE_ESCALATION_MIN_CARDS}, ${result.cardsInScope} en ` +
              'alcance)): una mayoría sobre un denominador diminuto no sostiene una decisión de ' +
              'arquitectura y presupuesto. Amplía el alcance (más inventario publicado / ' +
              'graded_estimate_ingest_max_cards_per_run) y vuelve a correr.') +
          ' Las cartas S2 se siguieron saltando como NO PERSISTIBLES (skippedShapeS2), nada se escribió.',
      );
    }
    if (!result.escalation && shapeTriggered && !shapeVerdictInduced) {
      result.escalation = {
        reason: 'shape_not_persistible_s2_dominant',
        detail:
          `De las ${shapeObservations} carta(s) con bloque PSA en esta corrida, ` +
          `${shapeCounts.s2} vinieron en el shape S2 (gradedPrices.psaN, ESCALAR) y solo ` +
          `${shapeCounts.s1} en S1 (ebay.salesByGrade.psaN). S2 está declarado NO PERSISTIBLE ` +
          '(§4.38h.1-bis): el escalar no trae `count` ni fecha de última venta, así que es ' +
          'ESTRUCTURALMENTE incapaz de pasar las pruebas 1 y 2 del gate de confianza y ninguna ' +
          'configuración lo arregla. Si esto se sostiene, la fase 2 NO es viable con este proveedor. ' +
          // La procedencia del veredicto viaja CON el veredicto: quien lo reciba tiene que poder ver,
          // sin abrir el log, POR QUÉ vía se disparó y que el conteo es una observación (formato
          // `auto`), no un eco de un override nuestro. Las dos vías piden lecturas distintas: (A) dice
          // «el campo puede que no exista en este plan»; (B) dice «lo hay, pero domina el malo».
          // ⚠️ v1.51-c (TL-GE2-bis) — esta frase decía literalmente «GRADED_FORMAT=auto (autodetección,
          // sin override)». Era FALSA justo en la rama que TL-GE2 acababa de abrir: con `probe=true` y
          // el formato FORZADO, la sonda sí escala (su conteo no está inducido) y `forcedFormatSeen`
          // vale `graded_prices`. O sea, el texto que se le manda al arquitecto para decidir
          // PRESUPUESTO afirmaba un hecho falso sobre la corrida que lo produjo, mientras el AuditLog
          // de tres líneas abajo llevaba el valor verdadero. Lo que la frase quiere decir es «el conteo
          // NO está inducido», así que se DERIVA de eso y no de un literal.
          `Evidencia: el conteo NO está inducido por un override nuestro (` +
          (forcedFormatSeen === 'auto'
            ? 'GRADED_FORMAT=auto, autodetección pura'
            : `GRADED_FORMAT="${forcedFormatSeen}", pero la corrida fue SONDA y la sonda clasifica con ` +
              'detectGradedShape, que IGNORA el override ⇒ su conteo sigue siendo observación del ' +
              'proveedor') +
          ') y ' +
          (neverSawS1
            ? `CERO observaciones S1 en toda la corrida (regla A, §4.38h.1-ter): no se escala por ` +
              'mayoría sino porque **nunca hemos visto el shape bueno**, lo que sugiere que ' +
              '`ebay.salesByGrade` no existe en este plan/cuenta. Una sola observación basta aquí.'
            : `${shapeObservations} observación(es) ≥ el suelo de ${shapeFloor} (regla B, ` +
              `§4.38h.1-ter = min(${GRADED_SHAPE_ESCALATION_MIN_CARDS}, ${result.cardsInScope} ` +
              'carta(s) en alcance)).'),
      };
      this.logger.error(
        `⛔ graded-estimate-ingest ESCALADA AL ARQUITECTO (regla 9, §4.38h.1-bis): ` +
          `${result.escalation.detail} — NO se improvisa (ni escotilla, ni dial nuevo, ni «escribimos ` +
          'con count inventado»): la decisión (degradar a manual de forma permanente, buscar otro ' +
          'proveedor o pagar el plan que exponga salesByGrade) es de PRODUCTO y de COSTO. Mientras ' +
          'tanto la feature sigue viva por la vía MANUAL, que es el estado de v1.50 y funciona.',
      );
      await this.auditGradedSkip('graded_estimate.ingest.escalated', null, {
        ...result.escalation,
        shapeCounts,
        shapeObservations,
        forcedFormat: forcedFormatSeen,
        // El SUELO EFECTIVO de esta corrida (no la constante), la vía que disparó y el alcance: es lo
        // que hace auditable el veredicto meses después, cuando `cardsInScope` ya sea otro.
        shapeFloor,
        cardsInScope: result.cardsInScope,
        rule: neverSawS1 ? 'A_no_s1_observed' : 'B_s2_majority',
      });
    }

    this.logger.log(
      `graded-estimate-ingest: ${result.sets} set(s), ${result.cardsInScope} carta(s) en alcance, ` +
        `${result.written} referencia(s) escritas, ${result.skippedManual} respetando override manual, ` +
        `${result.skippedSlabPublished} con slab publicado, ${result.skippedSample} por muestra ` +
        `insuficiente, ${result.skippedEvidence} por evidencia vieja/desconocida, ` +
        // Los tres motivos van SEPARADOS en la misma línea a propósito (§4.38h.4): cada uno pide una
        // reacción distinta, y un total de «saltadas» los volvería indistinguibles.
        `${result.skippedShapeS2} en shape S2 NO PERSISTIBLE (shapes vistos: ${shapeCounts.s1} S1 / ` +
        `${shapeCounts.s2} S2), ${result.unrecognized} con forma no reconocida, ` +
        `${result.skippedNoGradedBlock} set(s) sin bloque PSA.`,
    );
    return this.emitGradedVerdict(result, ev, {
      kind: 'observed',
      requestOk: ev.requestOk,
      requests: recuentoDePeticiones(),
      shapeCounts,
      forcedFormat: forcedFormatSeen,
    });
  }

  /**
   * v1.50.3-g (§4.38h.1-quater) — **imprime EL VEREDICTO de la fase 2 y lo devuelve en el resultado.**
   *
   * Por qué existe como paso propio y se llama en TODAS las salidas (incluidas las tempranas): la línea
   * de resumen ya existía (`shapes vistos: N S1 / M S2`), pero para saber si eso significa «la fase 2
   * funciona» había que conocer §4.38h.1-bis de memoria y encontrar la línea entre ~2 000 del barrido de
   * precios. Un dato que hay que interpretar con el diseño delante no es un veredicto. Aquí se emite la
   * CONCLUSIÓN —qué shape llegó, cuántas cartas, qué significa en una frase y qué hacer— bajo una marca
   * fija: `grep "VEREDICTO-PSA"` (ver `GRADED_VERDICT_TAG`).
   *
   * El NIVEL de log es parte del mensaje: `error` cuando la fase 2 no es viable (hay una decisión humana
   * pendiente), `warn` cuando no se pudo concluir, `log` cuando funciona. Así el veredicto también se ve
   * en un dashboard que solo muestre errores.
   */
  // ───────────────────────── v1.113⟨portada⟩ (§DYN.4) — persistencia del turno PSA por set ─────────────────────────

  /**
   * PSA-ACABADO: las llaves `cardId|finish` con raw VIGENTE (capturado desde `since`, > 0, de mercado).
   * §REFERENCIA-HERMANA L6: solo la NORMAL cuenta; una versión hermana (sello, promo, deck, patrón) no sostiene el estimado de la carta.
   */
  private async rawFinishKeysFor(cardIds: string[], since: Date): Promise<Set<string>> {
    // PPT-22-EXEMPT: gate de estimados PSA (raw vigente por acabado): ventana capturedDate>=since ya acota la frescura y PPT-1 dejó de escribir filas sin enlace; no cotiza dinero.
    const raws = await this.prisma.priceReference.findMany({
      where: {
        cardId: { in: cardIds },
        productType: 'raw',
        gradeKey: 'raw:NM',
        capturedDate: { gte: since },
        priceMxnCents: { gt: 0 },
        AND: [MONEY_REF_WHERE, NORMAL_CARD_REF_WHERE],
      },
      select: { cardId: true, finish: true },
    });
    return new Set(raws.map((r) => `${r.cardId}|${r.finish}`));
  }

  /**
   * §DYN.4.2–4.3 — el estado del turno de los sets en alcance: última consulta `ok` por set (fecha CDMX + coste medido),
   * cartas del set en catálogo (para el estimado de un set nunca medido) y lo ya cargado al tope HOY (día CDMX).
   * Tres lecturas, constantes respecto del nº de sets.
   */
  private async loadGradedTurnState(
    setIds: string[],
    todayCdmx: string,
  ): Promise<{
    lastOk: Map<string, { date: string; measured: number | null }>;
    catalogCards: Map<string, number>;
    spentToday: number;
  }> {
    const [okRows, counts, spent] = await Promise.all([
      this.prisma.gradedEstimateSetScan.findMany({
        where: { setId: { in: setIds }, outcome: 'ok' },
        orderBy: [{ setId: 'asc' }, { startedAt: 'desc' }],
        distinct: ['setId'],
        select: { setId: true, businessDate: true, creditsMeasured: true },
      }),
      this.prisma.card.groupBy({ by: ['setId'], where: { setId: { in: setIds } }, _count: { _all: true } }),
      this.prisma.gradedEstimateSetScan.aggregate({
        where: { businessDate: new Date(`${todayCdmx}T00:00:00.000Z`) },
        _sum: { creditsCharged: true },
      }),
    ]);
    return {
      lastOk: new Map(okRows.map((r) => [r.setId, { date: ymdOfDbDate(r.businessDate), measured: r.creditsMeasured }])),
      catalogCards: new Map(counts.map((c) => [c.setId, c._count._all])),
      spentToday: spent._sum.creditsCharged ?? 0,
    };
  }

  /** §DYN.4 — clasifica la respuesta del proveedor para un set. Solo `ok` mueve relojes. */
  private gradedSetOutcome(
    res: { requestOk: boolean; dailyLimited: boolean; probe: boolean; noRequestReason: string | null; escalate: { reason: string } | null },
    providerSetId: string | null,
  ): GradedSetScanOutcome {
    if (providerSetId == null || res.noRequestReason === 'set_without_ppt_set_id') return 'unmapped';
    if (res.dailyLimited) return 'daily_limited';
    // Sonda (diagnóstico de shape): pregunta pero NO escribe ⇒ las cartas no quedan consultadas; cuenta como intento fallido.
    if (res.probe) return 'failed';
    // El proveedor RECHAZÓ el parámetro (escalada dura): no hubo dato que leer.
    if (res.escalate && res.escalate.reason !== 'no_graded_block_in_response') return 'failed';
    return res.requestOk ? 'ok' : 'failed';
  }

  /** §DYN.4.3 — una fila de la bitácora del turno (append-only). Devuelve su `id`. */
  private async recordGradedSetScan(
    setId: string,
    todayCdmx: string,
    outcome: GradedSetScanOutcome,
    creditsEstimated: number,
    creditsMeasured: number | null,
    creditsCharged: number,
    cardsInScope: number,
    cardsReturned: number,
  ): Promise<string> {
    const row = await this.prisma.gradedEstimateSetScan.create({
      data: {
        setId,
        businessDate: new Date(`${todayCdmx}T00:00:00.000Z`),
        outcome,
        creditsEstimated: Math.max(0, creditsEstimated),
        creditsMeasured: creditsMeasured == null ? null : Math.max(0, creditsMeasured),
        creditsCharged: Math.max(0, creditsCharged),
        cardsInScope,
        cardsReturned,
      },
      select: { id: true },
    });
    return row.id;
  }

  /** §DYN.4.4 — al responder `ok`, cada carta del set EN ALCANCE queda consultada: `written` si se escribió ≥ 1 grado. */
  private async markGradedCardsScanned(
    allowed: Set<string>,
    written: Set<string>,
    setScanId: string,
    noSplit: Set<string> = new Set(),
  ): Promise<void> {
    const now = new Date();
    for (const cardId of allowed) {
      const lastOutcome = written.has(cardId) ? 'written' : noSplit.has(cardId) ? 'no_finish_split' : 'no_data';
      await this.prisma.gradedEstimateCardScan.upsert({
        where: { cardId },
        create: { cardId, lastScannedAt: now, lastOutcome, lastSetScanId: setScanId },
        update: { lastScannedAt: now, lastOutcome, lastSetScanId: setScanId },
      });
    }
  }

  /**
   * §DYN.4.5 — AG-24 `psa_cycle_short`, al final de cada corrida con el dial encendido. `W = Σ est(s)` sobre los sets en
   * alcance MAPEADOS; abre (o actualiza EN SITIO) una sola fila `ag24:open` si el ciclo pasa de 7 días o algún set lleva > 8
   * días sin consulta `ok` (los nunca consultados cuentan desde `max(firstListedAt más antigua, inicio de los turnos)`,
   * errata v1.113.2 — `overdueRefYmd`); si no, la cierra sola.
   * ⛔ Nunca tumba la corrida: un fallo aquí se loguea.
   */
  private async evaluatePsaCycleAlert(
    setStates: { setId: string; lastOkDate: string | null; minFirstListedAt: Date | null; entry: { set: CardSet; allowed: Set<string> } }[],
    turnState: { lastOk: Map<string, { date: string; measured: number | null }>; catalogCards: Map<string, number> },
    dailyCreditCap: number,
    todayCdmx: string,
  ): Promise<void> {
    let weeklyCreditsNeeded = 0;
    let setsOverCap = 0;
    let maxOverdueDays = 0;
    let publishedCards = 0;
    // errata v1.113.2: `inicio` = el primer día CDMX con turnos (cualquier fila de la bitácora); sin filas ⇒ sin `overdue`.
    const first = await this.prisma.gradedEstimateSetScan
      .findFirst({ orderBy: { businessDate: 'asc' }, select: { businessDate: true } })
      .catch(() => null);
    const turnsStartYmd = first ? ymdOfDbDate(first.businessDate) : null;
    for (const s of setStates) {
      publishedCards += s.entry.allowed.size;
      if (s.entry.set.pptSetId == null) continue;
      const last = turnState.lastOk.get(s.setId);
      const est = estimateSetCredits(last?.measured ?? null, turnState.catalogCards.get(s.setId) ?? 0);
      weeklyCreditsNeeded += est;
      if (est > dailyCreditCap) setsOverCap += 1;
      const since = overdueRefYmd(last?.date ?? null, s.minFirstListedAt ? businessDateCdmx(s.minFirstListedAt) : null, turnsStartYmd);
      if (since) maxOverdueDays = Math.max(maxOverdueDays, daysBetweenYmd(since, todayCdmx));
    }
    const { cycleDays, capToCoverWeek } = cycleProjection(weeklyCreditsNeeded, dailyCreditCap);
    const reason = psaCycleShortReason({ cycleDays, weeklyCreditsNeeded, maxOverdueDays });
    if (!this.spendAlerts) {
      this.logger.warn(`graded-estimate-ingest: AG-24 sin SpendAlertsService inyectado (reason=${reason ?? 'none'}).`);
      return;
    }
    const now = new Date();
    try {
      if (reason) {
        await this.spendAlerts.raise(
          this.prisma,
          {
            kind: 'psa_cycle_short',
            severity: 'digest',
            dedupKey: PSA_CYCLE_SHORT_DEDUP_KEY,
            facts: { reason, publishedCards, cycleDays, dailyCreditCap, capToCoverWeek, setsOverCap },
          },
          now,
        );
        this.logger.warn(
          `graded-estimate-ingest: AG-24 (${reason}) — ${publishedCards} carta(s), ciclo ${cycleDays ?? '∞'} día(s) con ` +
            `tope ${dailyCreditCap}; tope que alcanza ${capToCoverWeek}; sets sobre el tope: ${setsOverCap}.`,
        );
      } else {
        await this.spendAlerts.resolve(this.prisma, PSA_CYCLE_SHORT_DEDUP_KEY, now);
      }
    } catch (e) {
      this.logger.error(`graded-estimate-ingest: AG-24 no se pudo evaluar: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private emitGradedVerdict(
    result: GradedIngestResult,
    ev: { probe: boolean; cardsReturned: number; creditsSpent: number | null },
    /**
     * v1.51-c (TL-GE6) — **cómo terminó la corrida**, como unión discriminada: `stopped` (con su
     * motivo, y con la clave nombrada si es config inválida) u `observed` (con conteos, formato y el
     * recuento de peticiones).
     *
     * ### Por qué cambió respecto a R1 (y qué garantía da AHORA)
     * R1 dejó `stopReason: GradedStopReason | null` como parámetro obligatorio y lo documentó como «el
     * candado que impide la reincidencia». El techlead verificó que ese candado era de **ARIDAD**:
     * obligaba a pasar *un* argumento, no *el correcto*. Un `…, null)` en una salida temprana futura
     * compilaba y reproducía R1 palabra por palabra, y `invalidConfigKeys` tenía default `[]`, así que
     * una salida que olvidara las claves degradaba en silencio a «no identificada(s)».
     *
     * Con la unión, los dos estados dejan de ser expresables: una parada **no tiene** conteos que
     * fingir, una observación **no puede** omitir su causa de parada (no paró), y
     * `ingest_config_invalid` **exige** al menos una clave (`[string, ...string[]]`). Lo que el tipo
     * sigue SIN garantizar —y por eso se dice aquí en vez de prometer de más— es que el motivo elegido
     * sea el verdadero: eso lo cubren los tests de `graded-estimate.probe.spec.ts`.
     */
    outcome: GradedRunOutcome,
  ): GradedIngestResult {
    const report = gradedPhase2Verdict({
      probe: ev.probe,
      outcome,
      sets: result.sets,
      cardsInScope: result.cardsInScope,
      cardsReturned: ev.cardsReturned,
      written: result.written,
      dailyLimited: result.dailyLimited,
      escalationReason: result.escalation?.reason ?? null,
      creditsSpent: ev.creditsSpent,
    });
    result.verdict = report.verdict;
    result.stopped = outcome.kind === 'stopped' ? outcome.reason : null;
    for (const line of report.lines) {
      if (report.verdict === 'NO_VIABLE') this.logger.error(line);
      else if (report.verdict === 'INDETERMINADO') this.logger.warn(line);
      else this.logger.log(line);
    }
    return result;
  }

  /**
   * BE-GE3 (v1.50.2, techlead) — índice EN MEMORIA para resolver carta↔fila del proveedor **sin tocar
   * la BD dentro del bucle del ingest**.
   *
   * §PPT-23: UNA sola clave, el `tcgPlayerId` exacto (ancla `Card.tcgplayerId` o `CardProduct` set_base de las
   * cartas en alcance). Un id que identifica ≥ 2 cartas es AMBIGUO ⇒ no entra al índice (no se adivina la carta);
   * un id ausente jamás resuelve. Ya no hay `externalId`/número ni variantes de número.
   */
  private buildGradedCardIndex(
    cardsById: Map<string, { id: string; tcgplayerIds: number[] }>,
    allowed: Set<string>,
  ): GradedCardIndex {
    // Un id TCGplayer que identifica ≥ 2 cartas es ambiguo ⇒ no entra (no se adivina la carta).
    const owners = new Map<number, Set<string>>();
    for (const id of allowed) {
      for (const n of cardsById.get(id)?.tcgplayerIds ?? []) {
        const set1 = owners.get(n) ?? new Set<string>();
        set1.add(id);
        owners.set(n, set1);
      }
    }
    const byTcgPlayerId = new Map<number, string>();
    for (const [n, cards] of owners) if (cards.size === 1) byTcgPlayerId.set(n, [...cards][0]);
    return { byTcgPlayerId };
  }

  /** Traza obligatoria en `AuditLog` (§4.38h.4). Nunca revienta el job por un fallo de bitácora. */
  private async auditGradedSkip(
    action: string,
    cardId: string | null,
    payload: Record<string, unknown>,
  ): Promise<void> {
    if (!this.audit) return;
    try {
      await this.audit.log({
        action,
        entityType: 'PriceReference',
        ...(cardId ? { entityId: cardId } : {}),
        after: payload,
      });
    } catch (e) {
      this.logger.warn(`graded-estimate-ingest: no se pudo escribir la bitácora: ${(e as Error).message}`);
    }
  }

  private emptyResult(setId: string, externalId: string | null, provider: string): IngestSetResult {
    return { setId, setExternalId: externalId, provider, cardCount: 0, priced: 0, unresolved: 0, skipped: 0 };
  }
}
