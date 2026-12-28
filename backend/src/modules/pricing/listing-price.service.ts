/**
 * listing-price.service.ts — 💰 v1.113⟨portada⟩ + errata v1.113.1 (API_CONTRACT §DYN.5, ARCHITECTURE §4.DYN (e)): **el precio
 * del día.** Lo exhibido y lo cobrado salen del MISMO dato: la fila `ListingPrice` de cada pieza vendible, que solo se mueve
 * cuando corre un cálculo (§DYN.5.3). Aquí viven:
 *
 *  - el ESCRITOR (`run` / `enqueue`): calcula por el cuerpo único (`SaleDecisionService`, §DYN.5.1) y SOBRESCRIBE la fila
 *    (⛔ sin precio anterior, §DYN.5.5); bitácora en `ListingPriceRun`; lotes de 500 por transacción; single-flight;
 *  - el LECTOR (`salesFor`): fila `priced` ⇒ su `P` tal cual; `pending` ⇒ no se exhibe ni se cobra (`PRICE_PENDING`); sin
 *    fila ⇒ cálculo en vivo por el cuerpo único + `missing_row` encolado (§DYN.5.6/.7). v1.116.5: «fila» = fila VIGENTE
 *    (`currentRowsFor`, la de la llave K actual de la pieza; otra ⇒ sin fila), la misma para el cobro. v1.113.3: el «valor de mercado»
 *    exhibido viaja con `P` (la fila lo congela, §DYN.5.5); solo las piezas SIN fila leen referencias en vivo;
 *  - los disparadores que no tienen un sitio mejor (`onSettingsWritten` ⇒ `dial_change`, `bootstrap` al arrancar);
 *  - `health()` = `dataHealth.listingPrices` (§DYN.5.8).
 *
 * ⛔ Las corridas AUTOMÁTICAS de `price-ingest` no disparan nada aquí (el dueño pidió «una vez al día», §X.1 / DYN-B18).
 */
import { AsyncLocalStorage } from 'async_hooks';
import { createHash } from 'crypto';
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy, Optional } from '@nestjs/common';
import { ListingPrice, ListingPriceRunTrigger, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { manualSaleOf, saleDisplayCentsOf, SEALED_SALE_PRICE_INCLUDE } from '../../common/money';
import type { IvaDials } from '../../common/money';
import { marketBracketOf } from '../../common/pricing-curve';
import { variantKey } from '../../common/variant-key';
import { DEFAULT_VERSION, isDefaultVersion, PieceVersion, versionDtoOf, versionKeyOf } from '../../common/card-version';
import { isSchedulerDisabled } from '../../config/test-env';
import { SettingsService } from '../settings/settings.service';
import { CostFloorMode, PRICE_AFFECTING_SETTING_KEYS, SettingKey, SettingKeyType } from '../settings/settings.constants';
// TL-DYN-3: el «día de portada» vive UNA vez, compartido con Destacadas (`FeaturedService`).
import { portadaEffectiveFrom, portadaServedDay } from '../../common/portada-day';
import { PricingService } from './pricing.service';
import { PriceEvidenceService, frozenKeyOf } from './price-evidence.service';
import type { PriceInfo } from './pricing.service';
import {
  ExhibitedReference,
  isPricePending,
  referenceInfoOf,
  SaleDecision,
  SaleDecisionBatch,
  SaleDecisionService,
  SaleItem,
} from './sale-decision.service';
import { hasFixedSalePrice, isRetiredRow } from './retired-row';
import { applyCostFloor, COST_FLOOR_OFF, CostFloorContext, CostFloorHeldException, isCostFloorHeld, isMarketDecision, isOwnerPriceDecision, skuKeyOfItem } from './cost-floor';
import { errorTag } from './error-tag';
import { applyDecksFloor, DECKS_FLOOR_OFF, DecksFloorContext } from './decks-floor';
import { CostFloorService } from './cost-floor.service';
import { registerStockChangeSink } from './stock-change';

/** Candado consultivo de las escrituras de `ListingPrice` (una transacción de lote a la vez entre instancias). */
export const LISTING_PRICE_LOCK_KEY = 91_130_102;
/** §D9 8.2: candado de una sola instancia para el recálculo por versión de fórmula (censo: `lock-keys.census.spec.ts`). */
export const FORMULA_RECALC_LOCK_KEY = 91_130_190;
/** §D9 8.2: la fila de `ConfigSetting` con la versión de la fórmula con que se escribieron las `ListingPrice` vigentes. */
export const LISTING_PRICE_FORMULA_VERSION_KEY = 'listing_price_formula_version';
/** §D9 8.2 (c): TTL de la bandera en memoria «la versión difiere». */
export const FORMULA_STALE_TTL_MS = 60_000;

/**
 * §BOUNTY-SUGERENCIAS (criterio 8): dentro de `withoutListingPriceEnqueue`, `salesFor` calcula en vivo las piezas sin fila y
 * ⛔ NO encola `missing_row` (una lectura que de paso mira qué cartas tienen pieza a la venta no escribe nada). Vale para esa cadena
 * asíncrona y nada más; fuera de ella, todo sigue igual.
 */
const readOnlySales = new AsyncLocalStorage<true>();
export function withoutListingPriceEnqueue<T>(fn: () => Promise<T>): Promise<T> {
  return readOnlySales.run(true, fn);
}

/** §D9 8.2 (a) — `sha1("d9|"+stripe_fee_pct+"|"+iva_pct)`: cambia al desplegar D9 y con cualquier cambio futuro de los diales. */
export function formulaVersionOf(d: { stripeFeePct: number; ivaRatePct: number }): string {
  return createHash('sha1').update(`d9|${d.stripeFeePct}|${d.ivaRatePct}`).digest('hex');
}

/** §EVIDENCIA-FALLA PE-19: `ListingPriceRun.error` de una corrida con la evidencia ilegible, y cada cuánto la relanzan los tics. */
export const EVIDENCE_UNREADABLE_RUN_ERROR = 'price_evidence_unreadable';
export const EVIDENCE_UNREADABLE_RETRY_MS = 60 * 60_000;

export { isRetiredRow };

/**
 * §EVIDENCIA-L3 R1 — LA función que decide «conservada», para el escritor y el lector: raw sin precio fijo de venta, congelada (evidencia
 * propia congelada o ilegible) y con fila `priced` de su llave vigente (`currentKey`) y no retirada.
 */
export function isConservedRow(
  item: Pick<SaleItem, 'productType'>,
  row: ListingPrice | undefined,
  f: { hasFixed: boolean; frozen: boolean; currentKey: string },
): row is ListingPrice {
  return item.productType === 'raw' && f.frozen && !f.hasFixed && row?.status === 'priced' && isCurrentRow(row, f.currentKey) && !isRetiredRow(item, row, f.hasFixed);
}

/** §EVIDENCIA-L3 R2 — la fila conservada con la fórmula vigente: mismo precio base (o mínimo fijo), nuevo `P`. No lee la referencia. */
export function recalcConservedRow(row: ListingPrice, dials: IvaDials): ListingPrice {
  return {
    ...row,
    unitPriceCents: saleDisplayCentsOf({ listPriceCents: row.listPriceCents!, fixedDisplayCents: row.fixedDisplayCents }, dials),
    ivaRatePct: dials.ivaRatePct,
    ivaTransferPct: dials.ivaTransferPct,
  };
}

/** §DYN.5.3: lotes de 500 piezas por transacción. */
export const LISTING_PRICE_BATCH_SIZE = 500;
/** §DYN.5.10 (v1.114.4): una `ListingPriceRun` sin fila que la cite se poda pasados estos días (constante, no dial). */
export const LISTING_PRICE_RUN_RETENTION_DAYS = 90;
/** §DYN.5.10: la poda borra en lotes de este tamaño. */
export const LISTING_PRICE_RUN_PRUNE_BATCH = 5_000;
/** §DYN.5.3: la corrida diaria del día de portada `D` corre desde `effectiveFrom(D) − 60 min`. */
export const DAILY_RUN_LEAD_MS = 60 * 60_000;
/** Estados en alcance: el `isSellable` del checkout (`ownerType = platform ∧ status ∈ {listed, in_stock}`, §DYN.5.2). */
const SCOPE_STATUSES = ['listed', 'in_stock'] as const;

/**
 * §EVIDENCIA-L3 R11 — las piezas que un cambio de precio reencola (`enqueueVariant` y `enqueueWhere`, todos los modos): las de la tienda, o las apartadas
 * que YA tienen fila (a bóveda ya son `customer` y al soltarse vuelven a venta). Una `customer` no apartada (`in_custody`…) no se encola.
 * ⛔ Una sola constante para los dos recolectores; se une con `AND` al filtro de cada uno.
 */
const REPRICE_SCOPE_WHERE: Prisma.InventoryItemWhereInput = {
  OR: [{ ownerType: 'platform' }, { status: 'reserved', listingPrice: { isNot: null } }],
};

/** R10 — el apartado a bóveda se trata como los demás apartados: el freno mira SU fila como la de una pieza de la tienda (⛔ no entra en mercado ni costo). */
const asStorePiece = (item: SaleItem): SaleItem =>
  item.status === 'reserved' && item.ownerType !== 'platform' ? { ...item, ownerType: 'platform' } : item;

/**
 * Cómo resolvió un lector el precio de una pieza. `reference` = el «valor de mercado» exhibible (§DYN.5.5) de la MISMA foto
 * que `P`: el de la fila si la hay, el del lote en vivo si no. Ya trae el gate del sellado; las proyecciones públicas (sin
 * `source`, el `iff` de D2, §MIV.2) van encima, en el lector.
 */
export type PieceSale = ({ kind: 'priced'; decision: SaleDecision; from: 'row' | 'live' } | { kind: 'pending' } | { kind: 'held' }) & {
  reference: PriceInfo;
};
/** La variante de un disparador `manual_price` (§DYN.5.3): la clave de la referencia o del override que se escribió. */
export interface PriceVariant {
  cardId: string;
  productType: SaleItem['productType'];
  gradeKey: string;
  finish: SaleItem['finish'];
}

export interface ListingPriceRunResult {
  runId: string;
  trigger: ListingPriceRunTrigger;
  status: 'ok' | 'failed';
  scopeItemCount: number;
  pricedCount: number;
  pendingCount: number;
  /** Piezas del alcance que `FOR KEY SHARE SKIP LOCKED` saltó (conservan su fila; las recoge el siguiente cálculo). */
  skippedCount: number;
  /** §PISO-COSTO F1: piezas que el freno dejó `held` en esta corrida (0 con `mode ≠ on`). */
  heldCount?: number;
}

export interface ListingPricesHealth {
  status: 'ok' | 'stale' | 'never';
  lastDailyBusinessDate: string | null;
}

const ymdOf = (d: Date) => d.toISOString().slice(0, 10);
const dbDate = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);


/**
 * `ListingPrice.variantKey` (TL-DYN-2): la llave K de la pieza por el helper ÚNICO `variantKey` (P-30 H2) — la misma con que la
 * leen catálogo y referencias. Graduada sin identidad de slab (sin `gradeKey`) ⇒ `-` en su lugar (la columna no admite null).
 */
export function listingPriceVariantKey(
  item: Pick<SaleItem, 'cardId' | 'productType' | 'finish'>,
  gradeKey: string | null,
  version: PieceVersion = DEFAULT_VERSION,
): string {
  const vk = variantKey({ cardId: item.cardId, productType: item.productType, gradeKey: gradeKey ?? '-', finish: item.finish });
  // 💰 v1.116⟨ids⟩ (§IDS.2): (en, sin liga) ⇒ la de hoy, sin cambio (I-1); otra versión ⇒ `<la de hoy>|v:<versionKey>`.
  const base = isDefaultVersion(version) ? vk : `${vk}|v:${versionKeyOf(version.language, version.stamp?.productId ?? null)}`;
  // §BALL: `|pattern:<code>` SOLO si hay patrón; las llaves existentes quedan idénticas byte a byte (sin backfill).
  return version.stamp?.pattern ? `${base}|pattern:${version.stamp.pattern.code}` : base;
}

/**
 * 💰 v1.116.5⟨ids⟩ (§DYN.5.7 «fila vigente») — ¿la fila es de la llave K ACTUAL de la pieza? `currentKey` =
 * `listingPriceVariantKey(pieza leída, gradeKeyOf, versionOf)`, la misma función que la escribió (`writeRow`). Puro.
 */
export function isCurrentRow(row: Pick<ListingPrice, 'variantKey'>, currentKey: string): boolean {
  return row.variantKey === currentKey;
}

/** El «valor de mercado» que la fila congeló (§DYN.5.5), con la forma de `referenceInfoOf`. */
export function referenceOfRow(row: ListingPrice): PriceInfo {
  return referenceInfoOf({
    referenceMxnCents: row.referenceMxnCents,
    capturedDate: row.referenceCapturedDate ? ymdOf(row.referenceCapturedDate) : null,
  });
}

/** La marca «no se sabe su precio» de una pieza cuya fila no se pudo leer: `held` (los lectores solo miran `status` y la referencia). */
function unknownRow(inventoryItemId: string): ListingPrice {
  return { inventoryItemId, status: 'held', referenceMxnCents: null, referenceCapturedDate: null } as unknown as ListingPrice;
}

/**
 * La instrumentación de la FILA como decisión de venta (lo que el checkout congela en `OrderItem`, §DYN.5.7): `P`, `L`, base,
 * mercado y su tramo DERIVADO (`marketBracketOf`, no se guarda) y el acabado de la pieza.
 */
export function decisionOfRow(row: ListingPrice, item: { finish: SaleItem['finish'] }): SaleDecision {
  if (row.status !== 'priced' || row.unitPriceCents == null || row.listPriceCents == null || row.priceBasis == null) {
    throw new Error(`ListingPrice ${row.inventoryItemId}: fila no priced`);
  }
  return {
    unitPriceCents: row.unitPriceCents,
    listPriceCents: row.listPriceCents,
    fixedDisplayCents: row.fixedDisplayCents,
    priceBasis: row.priceBasis,
    marketMxnCents: row.marketMxnCents,
    marketBracket: marketBracketOf(row.marketMxnCents),
    finish: item.finish,
  };
}

/**
 * El cálculo EN VIVO de piezas sin fila, por el cuerpo único (§DYN.5.6 «sin fila»), con su referencia exhibible leída del
 * MISMO lote (§DYN.5.5). `PRICE_PENDING` ⇒ `pending`; cualquier otro error propaga (COND-1: un guardarraíl que un `catch`
 * ancho pueda saltarse no es un guardarraíl).
 */
export async function liveSalesFor(
  decider: SaleDecisionService,
  items: readonly SaleItem[],
  dials: IvaDials,
  batch?: SaleDecisionBatch,
): Promise<Map<string, PieceSale>> {
  const out = new Map<string, PieceSale>();
  for (const item of items) {
    // Con lote, del lote; sin lote (una pieza suelta), las lecturas sueltas de siempre — la MISMA fuente que su `P`.
    const reference = referenceInfoOf(
      batch ? decider.exhibitedReferenceOf(item, batch) : await decider.exhibitedReferenceSingle(item),
    );
    try {
      out.set(item.id, { kind: 'priced', decision: await decider.decide(item, dials, batch), from: 'live', reference });
    } catch (e) {
      // §PISO-COSTO F1: `held` ≠ `pending` (nunca «precio pendiente»): fuera de oferta, sin motivo.
      if (isCostFloorHeld(e)) {
        out.set(item.id, { kind: 'held', reference });
        continue;
      }
      if (!isPricePending(e)) throw e;
      out.set(item.id, { kind: 'pending', reference });
    }
  }
  return out;
}

/**
 * §PISO-COSTO F1 — el efecto del freno sobre una venta ya decidida (fila o crudo): `held` si el SKU está frenado, `max(P, mínimo)` si está
 * liberado. Con `mode ≠ on` es la identidad. La MISMA `applyCostFloor` que corre `decide`.
 */
export function applyCostFloorToSale(s: PieceSale, item: SaleItem, ctx: CostFloorContext, dials: IvaDials, pmOfOwnerPiece: number | null = null): PieceSale {
  if (s.kind !== 'priced' || ctx.mode !== 'on') return s;
  try {
    return { ...s, decision: applyCostFloor(s.decision, item, ctx, dials, pmOfOwnerPiece) };
  } catch (e) {
    if (isCostFloorHeld(e)) return { kind: 'held', reference: s.reference };
    throw e;
  }
}

/** §PISO-DECKS — el piso de decks sobre una venta ya decidida, SIEMPRE después del freno de costo. */
export function applyDecksFloorToSale(s: PieceSale, item: SaleItem, ctx: DecksFloorContext, dials: IvaDials): PieceSale {
  return s.kind === 'priced' ? { ...s, decision: applyDecksFloor(s.decision, item, ctx, dials) } : s;
}

/** Las piezas con PRECIO DEL DUEÑO (pieza, override, bounty) de un lote ya decidido CRUDO (sin freno): su `Po` y su fuente. Las `reserved` no entran (A5). */
export function ownerEntriesOf(items: readonly SaleItem[], sales: ReadonlyMap<string, PieceSale>): { pieceId: string; skuKey: string; source: 'piece' | 'override' | 'bounty'; po: number }[] {
  const out: { pieceId: string; skuKey: string; source: 'piece' | 'override' | 'bounty'; po: number }[] = [];
  for (const item of items) {
    const skuKey = skuKeyOfItem(item);
    const sale = sales.get(item.id);
    if (skuKey == null || item.status === 'reserved' || sale?.kind !== 'priced' || !isOwnerPriceDecision(sale.decision)) continue;
    const source = item.listPriceCents != null && item.listPriceCents > 0 ? 'piece' : sale.decision.priceBasis === 'bounty' ? 'bounty' : 'override';
    out.push({ pieceId: item.id, skuKey, source, po: sale.decision.unitPriceCents });
  }
  return out;
}

/** El contexto del freno de estas piezas; un decisor sin la capacidad (dobles unitarios) ⇒ apagado. Función suelta: los unitarios prestan los métodos con `.call`. */
async function costFloorCtxOf(decider: SaleDecisionService | undefined, items: readonly SaleItem[]): Promise<CostFloorContext> {
  return decider?.costFloorContextFor ? decider.costFloorContextFor(items) : COST_FLOOR_OFF;
}

/** Como `costFloorCtxOf`, para el piso de decks (dobles sin la capacidad ⇒ apagado). */
async function decksFloorCtxOf(decider: SaleDecisionService | undefined): Promise<DecksFloorContext> {
  return decider?.decksFloorContext ? decider.decksFloorContext() : DECKS_FLOOR_OFF;
}

/** ⭐ M8 (B-1): lo que `prepareCostFloorEval` lee ANTES de abrir la tx de `publish` (mercado por SKU y piezas con precio del dueño). */
export type CostFloorPrepared =
  | { kind: 'off' }
  | { kind: 'ready'; markets: Map<string, number | null>; owners: ReturnType<typeof ownerEntriesOf>; ids: string[]; readAt: Date }
  | { kind: 'failed'; error: Error };

/** SC-2: cada cuánto el worker revisa la tabla de avisos durables (`ListingPriceRun.status = queued`). */
const DRAIN_QUEUED_EVERY_MS = 60_000;
/** SC-2: tope de avisos reclamados por pasada. */
const DRAIN_QUEUED_BATCH = 200;
/**
 * SC-6: un aviso reclamado (`running` con `scopeItemIds`) que lleva más de esto sin cerrar se da por huérfano (el proceso murió entre el reclamo y la
 * actualización final) y la siguiente pasada del worker lo retoma. Margen holgado sobre una corrida normal (segundos); reevaluar es idempotente.
 */
export const DRAIN_RUNNING_STALE_MS = 15 * 60_000;

/** PISO-S1: cuántas veces seguidas se re-encola un SKU diferido por la guarda de frescura (con marca adelantada seguiría difiriendo para siempre). */
const DEFER_MAX_RETRIES = 3;
/** PISO-S1: espera antes del reintento n (n ≥ 2): `n-1` × esto; el primero va sin espera. */
const DEFER_RETRY_DELAY_MS = 500;

/** D9-7: a cuántos `partial` consecutivos de `formulaTick` se alerta. */
const FORMULA_PARTIAL_ALERT_AT = 3;

@Injectable()
export class ListingPriceService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ListingPriceService.name);
  /** Single-flight en proceso: las corridas se encadenan (nunca dos a la vez en esta instancia). */
  private chain: Promise<unknown> = Promise.resolve();
  /** Encolados aún no lanzados, por disparador: `null` = alcance completo; `Set` = esas piezas. */
  private readonly queued = new Map<ListingPriceRunTrigger, Set<string> | null>();
  private flushScheduled = false;
  /** PISO-ANTES-DE-ON (4): ids de piezas con SKU diferido por la guarda de frescura, fundidos en UN paso de la cadena. */
  private readonly pendingSkuItems = new Set<string>();
  private skuFlushScheduled = false;
  /** PISO-S1: reintentos seguidos de re-encolado por SKU diferido (se borra cuando una evaluación del SKU ya no difiere). Tope: `DEFER_MAX_RETRIES`. */
  private readonly deferAttempts = new Map<string, number>();
  private destroyed = false;
  private drainTimer: NodeJS.Timeout | null = null;
  private drainChain: Promise<number> = Promise.resolve(0);

  constructor(
    private readonly prisma: PrismaService,
    private readonly decider: SaleDecisionService,
    private readonly settings: SettingsService,
    // §PISO-COSTO F1: ausente en los dobles unitarios ⇒ sin freno.
    @Optional() private readonly costFloor?: CostFloorService,
    // §PRECIO-EVIDENCIA PE-4/PE-6: la pieza propia de una fila `sin_verificar` (o sin señal creíble) conserva su último precio.
    @Optional() private readonly evidence?: PriceEvidenceService,
  ) {}

  // ───────────────────────────────────────────── disparadores ─────────────────────────────────────────────

  /** `bootstrap` una vez al desplegar M-94 (hasta que haya una corrida `bootstrap` ok). Fuera de la suite automatizada. */
  async onApplicationBootstrap(): Promise<void> {
    // Toda escritura de una clave que mueve el precio dispara `dial_change` (§DYN.5.3/.4), venga por la puerta que venga.
    this.settings.onKeysWritten((keys) => this.onSettingsWritten(keys));
    registerStockChangeSink((ids, durable) => (durable ? this.drainQueued() : this.enqueueSkuOfItems(ids)));
    if (isSchedulerDisabled()) return;
    // SC-2: avisos durables que quedaron en la tabla (reinicio con el aviso en memoria perdido) y tic periódico (red del aviso perdido).
    void this.drainQueued();
    this.drainTimer = setInterval(() => void this.drainQueued(), DRAIN_QUEUED_EVERY_MS);
    this.drainTimer.unref?.();
    try {
      const done = await this.prisma.listingPriceRun.findFirst({ where: { trigger: 'bootstrap', status: 'ok' }, select: { id: true } });
      if (!done) this.enqueue('bootstrap');
      // §D9 8.2 (a): al arrancar, si la versión de la fórmula difiere (despliegue de D9), recálculo completo en segundo plano.
      void this.formulaTick();
    } catch (e) {
      this.logger.error(`listing-price: no se pudo comprobar el bootstrap: ${(e as Error).message}`);
    }
  }

  /** Al cerrar: deja terminar lo que corre (una corrida a medias no deja filas incoherentes, pero sí ruido) y no lanza más. */
  async onModuleDestroy(): Promise<void> {
    registerStockChangeSink(null);
    if (this.drainTimer) clearInterval(this.drainTimer);
    this.queued.clear();
    this.destroyed = true;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([this.idle(), new Promise((r) => (timer = setTimeout(r, 10_000)))]);
    if (timer) clearTimeout(timer);
  }

  /** §DYN.5.3/.4 — un `PUT` que tocó claves: si alguna está en `PRICE_AFFECTING_SETTING_KEYS`, `dial_change` al instante. */
  onSettingsWritten(keys: readonly SettingKeyType[]): void {
    if (keys.some((k) => (PRICE_AFFECTING_SETTING_KEYS as readonly string[]).includes(k))) this.enqueue('dial_change');
  }

  /**
   * Encola un cálculo (fuera de la petición que lo dispara: nunca la hace fallar ni esperar). Los encolados del mismo
   * disparador se FUNDEN en una corrida (alcance completo absorbe a uno parcial). Devuelve la promesa de la corrida que lo
   * atiende (las pruebas la esperan; los llamantes no).
   */
  enqueue(trigger: ListingPriceRunTrigger, ids?: readonly string[]): Promise<unknown> {
    if (ids && ids.length === 0) return this.chain;
    const prev = this.queued.get(trigger);
    if (prev === null || !ids) this.queued.set(trigger, null);
    else this.queued.set(trigger, new Set([...(prev ?? []), ...ids]));
    if (!this.flushScheduled) {
      this.flushScheduled = true;
      this.chain = this.chain.then(() => this.flush());
    }
    return this.chain;
  }

  /**
   * Encola el cálculo de las piezas de `REPRICE_SCOPE_WHERE` (plataforma, o apartadas con fila) que cumplan `where` (precio del
   * producto sellado, cambio de costo: las piezas afectadas, §DYN.5.3 `manual_price`). Nunca lanza: un fallo de la lectura se loguea.
   */
  enqueueWhere(trigger: ListingPriceRunTrigger, where: Prisma.InventoryItemWhereInput): Promise<unknown> {
    // En la cadena (no suelto): `idle()` espera también a esta lectura, y su corrida va detrás de las anteriores.
    this.chain = this.chain
      .then(() => this.prisma.inventoryItem.findMany({ where: { AND: [where, REPRICE_SCOPE_WHERE] }, select: { id: true } }))
      .then((rows) => {
        void this.enqueue(trigger, rows.map((r) => r.id));
      })
      .catch((e: Error) => this.logger.error(`listing-price ${trigger}: no se pudo leer el alcance: ${e.message}`));
    return this.chain;
  }

  /**
   * ⭐ §PISO-COSTO M8 (gate qa 2026-12-02, B-1 / seguridad-lead M8-1) — LA LECTURA PREVIA de la evaluación en línea: modo, diales, lote del cuerpo único
   * (`decider.loadBatch`, SIN `costFloorContextFor`: no hace falta y es otra lectura) y `Pm` por SKU. Es mercado, no estado del SKU: no depende del candado
   * `xact`, así que se lee ANTES de abrir la transacción de `publish` (con `this.prisma`, una conexión que se suelta) y la tx no pide jamás una 2.ª conexión
   * (antes: N publicaciones concurrentes con pool 5 ⇒ cada tx retenía 1 y esperaba otra ⇒ `P2024` ⇒ 500). Nunca lanza: un fallo se devuelve como `failed`
   * y lo decide `evaluateCostFloorFor` según el modo (en `on`, cierra). `null` sin servicio del freno.
   */
  async prepareCostFloorEval(items: readonly SaleItem[]): Promise<CostFloorPrepared | null> {
    if (!this.costFloor) return null;
    try {
      const readAt = await this.costFloor.dbNow(); // M8-3 + PISO-ANTES-DE-ON (2): instante (reloj de la BD) ANTERIOR a leer el mercado (guarda de frescura bajo el candado)
      const cfg = await this.costFloor.config();
      if (cfg.mode === 'off') return { kind: 'off' };
      const dials = await this.settings.getIvaDials();
      const raw = await liveSalesFor(this.decider, items, dials, { ...(await this.decider.loadBatch([...items], { costFloor: COST_FLOOR_OFF })), costFloor: COST_FLOOR_OFF });
      const markets = new Map<string, number | null>();
      for (const item of items) {
        const key = skuKeyOfItem(item);
        if (key == null) continue;
        const sale = raw.get(item.id);
        const pm = sale?.kind === 'priced' && isMarketDecision(sale.decision) ? sale.decision.unitPriceCents : null;
        const prev = markets.get(key);
        markets.set(key, pm == null ? (prev ?? null) : prev == null ? pm : Math.min(prev, pm));
      }
      return { kind: 'ready', markets, owners: ownerEntriesOf(items, raw), ids: items.filter((c) => c.status !== 'reserved').map((c) => c.id), readAt };
    } catch (e) {
      return { kind: 'failed', error: e instanceof Error ? e : new Error(String(e)) };
    }
  }

  /**
   * ⭐ §PISO-COSTO F1 (A1) — evalúa el SKU de estas piezas AHORA, en línea y sin pasar por la cola de corridas (no espera a una `daily` en curso):
   * `Pm` por el cuerpo único SIN freno y la transición de `CostFloorService`. `publish` lo llama ANTES de dejar la pieza `listed`, así nunca hay
   * una ventana a mercado. `off` o sin servicio ⇒ nada.
   *
   * ⭐ M8 + B-1: con `tx` TODAS las lecturas de esta llamada van por esa `tx` (modo, estado y costo del SKU, filas) y lo que es mercado llega ya leído en
   * `prepared` (`prepareCostFloorEval`, antes de abrir la tx). Sin `tx` se prepara aquí. Un SAVEPOINT (abierto ANTES de leer el modo) acota el fallo.
   *
   * ⭐ PC-36 + M-1: FALLA CERRADA — si la evaluación lanza error en `on`, o NO se pudo ni leer el modo (`mode` nulo), esta llamada lanza `503 BUSY_TRY_AGAIN`
   * (reintentable) y quien publica NO deja la pieza `listed` (la evaluación va ANTES de la escritura condicionada: 0 filas a mercado). En `off`/`shadow`
   * el error solo se loguea y se publica (= hoy).
   */
  async evaluateCostFloorFor(items: readonly SaleItem[], tx?: Prisma.TransactionClient, prepared?: CostFloorPrepared | null): Promise<void> {
    if (!this.costFloor) return;
    const prep = prepared ?? (tx ? undefined : await this.prepareCostFloorEval(items));
    let mode: CostFloorMode | null = null;
    // ⭐ M8: con `tx` la evaluación corre en la MISMA transacción que deja la pieza `listed` (candado `xact` del SKU hasta su commit). El SAVEPOINT acota el
    // fallo: en `off`/`shadow` un error SQL no deja abortada la transacción de quien publica; en `on` se relanza ⇒ rollback completo.
    let savepoint = false;
    try {
      if (tx) { await tx.$executeRaw`SAVEPOINT cost_floor_eval`; savepoint = true; }
      const cfg = await this.costFloor.config(tx);
      mode = cfg.mode;
      if (cfg.mode !== 'off') {
        if (!prep || prep.kind === 'off') throw new Error('sin lectura previa de mercado (el modo cambió entre la lectura y la transacción)');
        if (prep.kind === 'failed') throw prep.error;
        const ev = await this.costFloor.evaluateSkus(prep.markets, cfg, new Date(), tx, prep.readAt);
        this.requeueDeferred(items.filter((i) => i.status !== 'reserved'), ev.stale, prep.markets.keys()); // M8-3: lo diferido lo re-evalúa una corrida con Pm fresco (con tope)
        await this.costFloor.evaluatePieces(prep.owners, prep.ids, cfg, new Date(), tx);
      }
      if (savepoint && tx) await tx.$executeRaw`RELEASE SAVEPOINT cost_floor_eval`;
    } catch (e) {
      if (savepoint && tx) await tx.$executeRaw`ROLLBACK TO SAVEPOINT cost_floor_eval`.catch(() => undefined);
      this.logger.error(`cost-floor: evaluación en línea falló (modo ${mode ?? 'desconocido'}): ${(e as Error).message}`);
      if (mode === 'on' || mode === null) throw BusinessException.retriable('BUSY_TRY_AGAIN', 'The cost floor could not be evaluated; try again');
    }
  }

  /** `Pm` de una pieza medido sin su precio del dueño (para el panel); `null` sin mercado. */
  async marketPriceOf(item: SaleItem, dials: IvaDials): Promise<number | null> {
    return this.decider.marketPriceIgnoringOwner(item, dials);
  }

  /**
   * ⭐ Precio del dueño (2026-11-30, §3) — al crear/editar/quitar un precio del dueño (pieza, override, bounty) la pieza se reevalúa EN LÍNEA: se
   * espera aquí la corrida `cost_change` de esas piezas (evalúa `N(Po) < C`, escribe la fila `held`/precio y el caché `CostFloorPiece` bajo el
   * candado del SKU) antes de contestar. Solo con `mode = on`. Nunca lanza; espera como mucho 15 s (una `daily` en curso no cuelga la petición:
   * la corrida sigue en la cadena y `decide` en vivo es la red).
   */
  async costChangeNow(ids: readonly string[]): Promise<void> {
    if (!this.costFloor || ids.length === 0) return;
    try {
      if ((await this.costFloor.mode()) !== 'on') return;
      await Promise.race([this.run('cost_change', ids).catch(() => undefined), new Promise((r) => setTimeout(r, 15_000).unref?.())]);
    } catch (e) {
      this.logger.error(`cost-floor: reevaluación en línea del precio del dueño falló: ${(e as Error).message}`);
    }
  }

  /** Lo mismo para las piezas de una variante (override de venta). */
  async costChangeNowForVariant(v: PriceVariant): Promise<void> {
    if (!this.costFloor) return;
    try {
      if ((await this.costFloor.mode()) !== 'on') return;
      const rows = (await this.prisma.inventoryItem.findMany({
        where: { ownerType: 'platform', cardId: v.cardId, productType: v.productType, status: { in: [...SCOPE_STATUSES] } },
        include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
      })) as SaleItem[];
      const ids = rows.filter((it) => { const k = this.decider.refKeyOf(it); return k != null && k.gradeKey === v.gradeKey && k.finish === v.finish; }).map((it) => it.id);
      await this.costChangeNow(ids);
    } catch (e) {
      this.logger.error(`cost-floor: reevaluación en línea de la variante falló: ${(e as Error).message}`);
    }
  }

  /**
   * ⭐ SC-2 (PC-35) — el WORKER del aviso durable: reclama las filas `queued` de `ListingPriceRun` (`FOR UPDATE SKIP LOCKED` ⇒ dos instancias no toman la
   * misma), las pasa a `running` y reevalúa los SKU de sus piezas (`enqueueSkuOfItems`: solo las existencias restantes de CADA SKU afectado). Cada fila
   * queda `ok` al terminar o `failed` con su error (`daily` es la red). Nunca lanza. Devuelve cuántos avisos atendió.
   */
  drainQueued(now: Date = new Date()): Promise<number> {
    // En proceso las pasadas se encadenan (nunca dos a la vez en esta instancia): la retoma por antigüedad no debe pisar una pasada propia en vuelo.
    const p = this.drainChain.then(() => this.drainQueuedOnce(now));
    this.drainChain = p.catch(() => 0);
    return p;
  }

  private async drainQueuedOnce(now: Date): Promise<number> {
    let total = 0;
    // SC-6: además de las `queued`, retoma las `running` de un aviso (con piezas) cuyo reclamo es más viejo que el umbral: el proceso murió antes de
    // cerrarlas. El reclamo (re)escribe `startedAt = now`, así que ninguna otra instancia las vuelve a tomar mientras ésta trabaja.
    const staleBefore = new Date(now.getTime() - DRAIN_RUNNING_STALE_MS);
    try {
      for (;;) {
        const claimed = await this.prisma.$transaction(async (tx) => {
          const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
            SELECT id, status::text AS status FROM "ListingPriceRun"
             WHERE status = 'queued'
                OR (status = 'running' AND trigger = 'cost_change' AND cardinality("scopeItemIds") > 0 AND "startedAt" < ${staleBefore})
             ORDER BY "startedAt", id LIMIT ${DRAIN_QUEUED_BATCH}::int FOR UPDATE SKIP LOCKED`;
          if (rows.length === 0) return [] as { id: string; scopeItemIds: string[] }[];
          const ids = rows.map((r) => r.id);
          // Retoma: el reclamo viejo se REEMPLAZA (`startedAt = now`) para que otra instancia no la vuelva a tomar mientras ésta trabaja. Va ANTES de
          // pasar las `queued` a `running` (si no, éstas —ya con `startedAt = now`— también cuentan como retomadas).
          const stale = rows.filter((r) => r.status === 'running').map((r) => r.id);
          if (stale.length > 0) {
            await tx.listingPriceRun.updateMany({ where: { id: { in: stale }, status: 'running', startedAt: { lt: staleBefore } }, data: { startedAt: now } });
          }
          // M1 (SC-6): reclamar una `queued` TAMBIÉN sella `startedAt = now`: un aviso encolado hace > umbral no debe verse «viejo» para otra instancia
          // en cuanto pasa a `running` (la retomaría y lo atendería dos veces).
          await tx.listingPriceRun.updateMany({ where: { id: { in: ids }, status: 'queued' }, data: { status: 'running', startedAt: now } });
          return tx.listingPriceRun.findMany({ where: { id: { in: ids }, status: 'running' }, select: { id: true, scopeItemIds: true } });
        });
        if (claimed.length === 0) break;
        const ids = [...new Set(claimed.flatMap((c) => c.scopeItemIds))];
        let error: string | null = null;
        try {
          const pieces = await this.skuPieceIds(ids);
          if (pieces.length > 0) {
            const r = await this.run('cost_change', pieces);
            if (r.status === 'failed') error = 'cost_change run failed';
          }
        } catch (e) {
          error = (e as Error).message.slice(0, 500);
        }
        await this.prisma.listingPriceRun.updateMany({
          where: { id: { in: claimed.map((c) => c.id) } },
          data: error ? { status: 'failed', error, finishedAt: new Date() } : { status: 'ok', finishedAt: new Date() },
        });
        total += claimed.length;
        if (claimed.length < DRAIN_QUEUED_BATCH) break;
      }
    } catch (e) {
      this.logger.error(`listing-price cost_change: no se pudo drenar los avisos durables: ${(e as Error).message}`);
    }
    return total;
  }

  /**
   * §PISO-COSTO F1 (§3, PC-12) — `cost_change` de los SKU de estas piezas (entraron o salieron de las existencias): se reevalúan las piezas
   * restantes de CADA SKU afectado y SOLO esos. Nunca lanza.
   *
   * PISO-ANTES-DE-ON (3): el re-encolado por frescura (`ev.stale`) vive en memoria y se pierde al reiniciar, y ESO ES SEGURO: lo diferido es solo lo que
   * LIBERA o refresca (nunca lo que frena); la fila vigente (blocked/held) sigue mandando, `decide` en vivo es la red del precio, y lo recoge la próxima
   * evaluación del SKU (publicación, cambio de existencias o la corrida `daily`). Perderlo retrasa una recuperación; jamás deja una pieza a mercado.
   */
  enqueueSkuOfItems(itemIds: readonly string[]): Promise<unknown> {
    // PISO-ANTES-DE-ON (4): una ráfaga se FUNDE: los ids se acumulan y UN solo paso de la cadena los resuelve (antes: N lecturas de alcance para N avisos).
    for (const id of itemIds) this.pendingSkuItems.add(id);
    if (!this.skuFlushScheduled) {
      this.skuFlushScheduled = true;
      this.chain = this.chain
        .then(async () => {
          this.skuFlushScheduled = false;
          const ids = [...this.pendingSkuItems];
          this.pendingSkuItems.clear();
          const pieces = await this.skuPieceIds(ids);
          if (pieces.length > 0) void this.enqueue('cost_change', pieces);
        })
        .catch((e: Error) => this.logger.error(`listing-price cost_change: no se pudo leer el alcance: ${e.message}`));
    }
    return this.chain;
  }

  /**
   * PISO-S1 (+ m-2): re-encola SOLO las piezas de los SKU diferidos (`staleKeys`) y con tope: el 1.er reintento va sin espera, el 2.º y el 3.º con espera
   * creciente; después se deja de insistir (la próxima publicación, cambio de existencias o `daily` lo recoge). Los SKU que ya no difieren reinician su cuenta.
   */
  private requeueDeferred(items: readonly SaleItem[], staleKeys: readonly string[], evaluatedKeys: Iterable<string>): void {
    const stale = new Set(staleKeys);
    for (const k of evaluatedKeys) if (!stale.has(k)) this.deferAttempts.delete(k);
    const byAttempt = new Map<number, string[]>();
    const seen = new Set<string>();
    for (const k of stale) {
      const n = (this.deferAttempts.get(k) ?? 0) + 1;
      if (n > DEFER_MAX_RETRIES) {
        this.logger.warn(`cost-floor: SKU ${k} sigue diferido tras ${DEFER_MAX_RETRIES} reintentos; se deja a la próxima evaluación`);
        continue;
      }
      this.deferAttempts.set(k, n);
      seen.add(k);
      byAttempt.set(n, []);
    }
    for (const it of items) {
      const k = skuKeyOfItem(it);
      if (k == null || !seen.has(k)) continue;
      byAttempt.get(this.deferAttempts.get(k)!)!.push(it.id);
    }
    for (const [n, ids] of byAttempt) {
      if (ids.length === 0) continue;
      if (n <= 1) void this.enqueueSkuOfItems(ids);
      else setTimeout(() => { if (!this.destroyed) void this.enqueueSkuOfItems(ids); }, (n - 1) * DEFER_RETRY_DELAY_MS).unref?.();
    }
  }

  /** Las piezas en alcance (existencias de plataforma) de CADA SKU al que pertenecen estas piezas. */
  private async skuPieceIds(itemIds: readonly string[]): Promise<string[]> {
    if (itemIds.length === 0) return [];
    const rows = await this.prisma.inventoryItem.findMany({
      where: { id: { in: [...itemIds] }, productType: 'raw' },
      select: { cardId: true, finish: true, language: true, cardProductId: true },
    });
    const seen = new Set<string>();
    const sku = rows.filter((r) => {
      const k = `${r.cardId}|${r.finish}|${r.language}|${r.cardProductId ?? ''}`;
      return seen.has(k) ? false : (seen.add(k), true);
    });
    if (sku.length === 0) return [];
    const pieces = await this.prisma.inventoryItem.findMany({
      where: {
        ownerType: 'platform',
        productType: 'raw',
        status: { in: [...SCOPE_STATUSES] },
        OR: sku.map((r) => ({ cardId: r.cardId, finish: r.finish, language: r.language, cardProductId: r.cardProductId })),
      },
      select: { id: true },
    });
    return pieces.map((p) => p.id);
  }

  /**
   * 💰 v1.113.3 (§DYN.5.3 `manual_price`) — encola el cálculo SOLO de las piezas que leen esta variante: las de plataforma
   * (o apartadas con fila, `REPRICE_SCOPE_WHERE`) cuya clave de referencia (`SaleDecisionService.refKeyOf`: sellado ⇒ la de mercado `sealed:tcg:<id>` en `normal`; resto ⇒
   * `gradeKey` + acabado) es exactamente la escrita. Precio a mano por variante, override de `POST /admin/pricing/override` y
   * la cola de revisión (`manual`, `accept`). v1.114 (§DYN.5.9): `review_open` con `onlyWithRow` — solo las piezas que YA
   * tienen fila (una sin fila se precia en vivo, ya con la retención). Nunca lanza: un fallo de la lectura se loguea.
   */
  enqueueVariant(trigger: ListingPriceRunTrigger, v: PriceVariant, opts: { onlyWithRow?: boolean } = {}): Promise<unknown> {
    this.chain = this.chain
      .then(() =>
        this.prisma.inventoryItem.findMany({
          where: {
            cardId: v.cardId,
            productType: v.productType,
            ...(opts.onlyWithRow ? { listingPrice: { isNot: null } } : {}),
            AND: [REPRICE_SCOPE_WHERE],
          },
          include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
        }),
      )
      .then((rows) => {
        const ids = (rows as SaleItem[])
          .filter((it) => {
            const k = this.decider.refKeyOf(it);
            return k != null && k.gradeKey === v.gradeKey && k.finish === v.finish;
          })
          .map((it) => it.id);
        void this.enqueue(trigger, ids);
      })
      .catch((e: Error) => this.logger.error(`listing-price ${trigger}: no se pudo leer la variante: ${e.message}`));
    return this.chain;
  }

  /** Espera a que no quede nada encolado ni corriendo (pruebas y cierre). */
  async idle(): Promise<void> {
    let last: Promise<unknown>;
    do {
      last = this.chain;
      await last.catch(() => undefined);
    } while (last !== this.chain);
  }

  private async flush(): Promise<void> {
    this.flushScheduled = false;
    const work = [...this.queued.entries()];
    this.queued.clear();
    for (const [trigger, ids] of work) {
      if (this.destroyed) return;
      let scope = ids ? [...ids] : undefined;
      if (scope && trigger === 'missing_row') {
        scope = await this.withoutBrakedRaw(scope);
        if (scope.length === 0) continue;
      }
      await this.runNow(trigger, scope).catch(() => undefined);
    }
  }

  /** Corre un cálculo AHORA, en la cadena (single-flight), y espera su resultado. */
  run(trigger: ListingPriceRunTrigger, ids?: readonly string[], opts: { businessDate?: string } = {}): Promise<ListingPriceRunResult> {
    const p = this.chain.then(() => this.runNow(trigger, ids ? [...ids] : undefined, opts));
    this.chain = p.catch(() => undefined);
    return p;
  }

  // ───────────────────────────────────────────── escritor ─────────────────────────────────────────────

  /**
   * §PRECIO-EVIDENCIA PE-4/PE-6 + §EVIDENCIA-FALLA PE-19: de estas raw, las CONGELADAS (acabado `sin_verificar` o sin ancla). Ilegible (en el
   * lote, `alreadyUnreadable`, o aquí): TODAS. Cuál de ellas se conserva lo decide `isConservedRow` con su fila.
   */
  private async frozenRawOf(
    raw: readonly SaleItem[],
    consumer: 'venta' | 'reprecio',
    alreadyUnreadable = false,
  ): Promise<{ ids: Set<string>; unreadable: boolean }> {
    let unreadable = alreadyUnreadable;
    if (!this.evidence || raw.length === 0) return { ids: new Set(), unreadable };
    let cand = raw;
    let cause: unknown;
    if (!unreadable) {
      try {
        const frozen = await this.evidence.frozenOwnKeys(raw.map((c) => ({ cardId: c.cardId, finish: c.finish, cardProductId: c.cardProductId })));
        cand = raw.filter((c) => frozen.has(frozenKeyOf(c)));
      } catch (e) {
        unreadable = true;
        cause = e;
      }
    }
    // En el reprecio, `loadBatch` ya dio la señal de `venta`; esta es la suya.
    if (unreadable) await this.evidence.signalUnreadable(consumer, cause ?? new Error('loadBatch'));
    return { ids: new Set(cand.map((c) => c.id)), unreadable };
  }

  /** §EVIDENCIA-FALLA PE-19: ¿la última corrida que falló por evidencia ilegible empezó hace menos de 60 min? (reloj de la BD, el de `startedAt`). */
  private async unreadableRunRecently(): Promise<boolean> {
    const last = await this.prisma.listingPriceRun.findFirst({ where: { error: EVIDENCE_UNREADABLE_RUN_ERROR }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } });
    if (!last) return false;
    const [{ now }] = await this.prisma.$queryRaw<{ now: Date }[]>`SELECT statement_timestamp() AS now`;
    return now.getTime() - last.startedAt.getTime() < EVIDENCE_UNREADABLE_RETRY_MS;
  }

  /**
   * §EVIDENCIA-FALLA PE-19, freno de `missing_row`: con una corrida ilegible reciente, las raw sin precio a mano no se calculan (cada
   * visita crearía otra corrida `failed`). Se consulta aquí, en la cadena: la petición ni espera ni falla. Si consultar falla, pasan todas.
   */
  private async withoutBrakedRaw(ids: string[]): Promise<string[]> {
    try {
      if (!(await this.unreadableRunRecently())) return ids;
      const rows = await this.prisma.inventoryItem.findMany({ where: { id: { in: ids } }, select: { id: true, productType: true, listPriceCents: true } });
      const braked = new Set(rows.filter((r) => r.productType === 'raw' && manualSaleOf({ ...r, sealedProduct: null }) == null).map((r) => r.id));
      return ids.filter((id) => !braked.has(id));
    } catch (e) {
      this.logger.warn(`listing-price missing_row: no se pudo consultar el freno: ${(e as Error).name}`);
      return ids;
    }
  }

  private async runNow(
    trigger: ListingPriceRunTrigger,
    ids: string[] | undefined,
    opts: { businessDate?: string } = {},
  ): Promise<ListingPriceRunResult> {
    // v1.114.4 (§DYN.5.3, DYN-B30): «empezó» = el reloj de la BD, uno para todas las instancias. ⛔ `new Date()` del proceso:
    // entre instancias con relojes desfasados invertiría «la que empezó después» (pisaría o borraría la fila más nueva). Es el
    // `computedAt` de sus filas, el corte del borrado de fuera de alcance y la base de su `businessDate`.
    const [{ now: startedAt }] = await this.prisma.$queryRaw<{ now: Date }[]>`SELECT statement_timestamp() AS now`;
    const hour = await this.settings.getNumber(SettingKey.FEATURED_ROTATION_HOUR);
    const businessDate = opts.businessDate ?? portadaServedDay(startedAt, hour);
    const run = await this.prisma.listingPriceRun.create({
      data: { businessDate: dbDate(businessDate), trigger, status: 'running', scopeItemCount: 0, startedAt },
    });
    let priced = 0;
    let pending = 0;
    let heldN = 0;
    let skipped = 0;
    let scope = 0;
    let evidenceUnreadable = false;
    const deferred: { items: SaleItem[]; stale: string[]; keys: string[] }[] = [];
    try {
      // §PISO-COSTO F1: los diales del freno, UNA lectura por corrida (`off` ⇒ ni se evalúa ni se aplica nada).
      const cfCfg = this.costFloor ? await this.costFloor.config() : null;
      // Los dos diales que derivan `P`, UNA lectura por corrida (⛔ nunca por pieza: dos piezas con posiciones distintas del
      // dial darían precios que no corresponden a ninguna posición).
      const dials = await this.settings.getIvaDials();
      // Alcance: el `isSellable` del checkout (§DYN.5.2) MÁS las piezas apartadas que YA tienen fila: el que las apartó las
      // sigue cotizando y pagando con ella (§4-R.2), y al liberarse vuelven con el precio vigente, no con el de antes.
      const where: Prisma.InventoryItemWhereInput = {
        // §EVIDENCIA-L3 R10: `ownerType` filtra SOLO lo que está a la venta; una apartada con fila entra sea de quien sea (a bóveda ya es `customer`).
        OR: [{ ownerType: 'platform', status: { in: [...SCOPE_STATUSES] } }, { status: 'reserved', listingPrice: { isNot: null } }],
        ...(ids ? { id: { in: ids } } : {}),
      };
      const items = (await this.prisma.inventoryItem.findMany({
        where,
        include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
        orderBy: { id: 'asc' },
      })) as SaleItem[];
      scope = items.length;
      for (let i = 0; i < items.length; i += LISTING_PRICE_BATCH_SIZE) {
        const chunk = items.slice(i, i + LISTING_PRICE_BATCH_SIZE);
        // ⭐ PISO-ANTES-DE-ON (1)+(2): instante (reloj de la BD) ANTERIOR a leer el mercado de este lote: la MISMA guarda de frescura que `publish`.
        const marketReadAt = this.costFloor && cfCfg && cfCfg.mode !== 'off' ? await this.costFloor.dbNow() : undefined;
        const batch = await this.decider.loadBatch(chunk);
        // ⭐ §PISO-COSTO F1: primero el precio CRUDO (sin freno) para medir `Pm`; luego se evalúa el SKU y se aplica el MISMO efecto que `decide`.
        let sales = await liveSalesFor(this.decider, chunk, dials, { ...batch, costFloor: COST_FLOOR_OFF });
        let cfCtx: CostFloorContext = COST_FLOOR_OFF;
        if (this.costFloor && cfCfg && cfCfg.mode !== 'off') {
          const markets = new Map<string, number | null>();
          for (const item of chunk) {
            const key = skuKeyOfItem(item);
            if (key == null) continue;
            const sale = sales.get(item.id);
            const pm = sale?.kind === 'priced' && isMarketDecision(sale.decision) ? sale.decision.unitPriceCents : null;
            const prev = markets.get(key);
            // `Pm` = P normal con mercado; si las piezas del SKU difieren (no debería), el MENOR (lado conservador del freno).
            markets.set(key, pm == null ? (prev ?? null) : prev == null ? pm : Math.min(prev, pm));
          }
          const ev = await this.costFloor.evaluateSkus(markets, cfCfg, new Date(), undefined, marketReadAt);
          // Lo diferido (otra evaluación escribió el SKU DESPUÉS de leer este `Pm`) lo re-evalúa una corrida con `Pm` fresco; mientras, la fila vigente (más segura) manda.
          deferred.push({ items: chunk, stale: ev.stale, keys: [...markets.keys()] });
          // Precio del dueño: `N(Po) < C` ⇒ fila `held` (caché del panel y del candado de la reserva); las demás filas del lote se limpian.
          await this.costFloor.evaluatePieces(ownerEntriesOf(chunk, sales), chunk.filter((c) => c.status !== 'reserved').map((c) => c.id), cfCfg);
          const storeChunk = chunk.map(asStorePiece);
          const reservedKeys = storeChunk.filter((c) => c.status === 'reserved').flatMap((c) => skuKeyOfItem(c) ?? []);
          cfCtx = await this.costFloor.contextFor([...markets.keys(), ...reservedKeys], chunk.map((c) => c.id));
          const byId = new Map(storeChunk.map((c) => [c.id, c]));
          // B-1: una pieza liberada con precio del dueño vende a `max(Pm, mínimo)`: `Pm` se mide aquí igual que en `decide`.
          const next = new Map<string, PieceSale>();
          for (const [id, sv] of sales) {
            const it = byId.get(id)!;
            const pm = sv.kind === 'priced' ? await this.decider.releasedOwnerPm(sv.decision, it, cfCtx, dials, { ...batch, costFloor: COST_FLOOR_OFF }) : null;
            next.set(id, applyDecksFloorToSale(applyCostFloorToSale(sv, it, cfCtx, dials, pm), it, batch.decksFloor ?? DECKS_FLOOR_OFF, dials));
          }
          sales = next;
        }
        // §PRECIO-EVIDENCIA PE-4/PE-6: piezas propias cuyo acabado está `sin_verificar` (o sin señal creíble): CONSERVAN su precio base (ni suben ni
        // bajan); sin fila, se precian como siempre (con el mid, el lado seguro). Solo en modo `on`; con `off` el conjunto es vacío.
        const { ids: frozenIds, unreadable } = await this.frozenRawOf(
          chunk.filter((c) => c.productType === 'raw' && !hasFixedSalePrice(this.decider, c, batch)),
          'reprecio',
          batch.evidenceUnreadable === true,
        );
        evidenceUnreadable ||= unreadable;
        await this.prisma.$transaction(
          async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LISTING_PRICE_LOCK_KEY})`;
            // Las piezas se «agarran» ANTES de escribir, en orden y sin esperar: una pieza que alguien está BORRANDO (o
            // cambiando de llave) en este instante se salta —sin fila, el lector la precia en vivo y encola
            // `missing_row`— en vez de esperar con 500 filas a medio escribir (medido: un `DELETE` de piezas contra el
            // lote ⇒ `40P01 deadlock`). `FOR KEY SHARE` no choca con las reservas ni con los cambios de estado.
            const held = new Set(
              (
                await tx.$queryRaw<{ id: string }[]>`
                  SELECT id FROM "InventoryItem" WHERE id = ANY(${chunk.map((c) => c.id)}::text[])
                  ORDER BY id FOR KEY SHARE SKIP LOCKED`
              ).map((r) => r.id),
            );
            // §EVIDENCIA-L3 R2: la fila de las congeladas se lee AQUÍ, bajo el candado de escritura.
            const prior = await this.rowsFor([...frozenIds], tx);
            for (const item of chunk) {
              if (!held.has(item.id)) {
                skipped += 1; // conserva su fila (exhibido = cobrado sigue cierto); la recoge el siguiente cálculo
                continue;
              }
              const s = sales.get(item.id)!;
              // A5: una pieza APARTADA bajo un SKU frenado/liberado no se reescribe (se paga al precio congelado en su reserva).
              const sk = skuKeyOfItem(asStorePiece(item));
              if (item.status === 'reserved' && cfCtx.mode === 'on' && sk != null && (cfCtx.skus.has(sk) || s.kind === 'held')) continue;
              if (frozenIds.has(item.id)) {
                const row = prior.get(item.id);
                // R2/R3: la conservada se RECALCULA con los diales de la corrida (no es una saltada).
                const currentKey = listingPriceVariantKey(item, this.decider.gradeKeyOf(item), this.decider.versionOf(item, batch));
                if (isConservedRow(item, row, { hasFixed: false, frozen: true, currentKey })) {
                  await this.writeConserved(tx, recalcConservedRow(row, dials), run.id, startedAt);
                  priced += 1;
                  continue;
                }
                if (unreadable) continue; // PE-19 / R5: sin fila `priced` o retirada, ilegible ⇒ no se escribe
              }
              if (s.kind === 'priced') priced += 1;
              else if (s.kind === 'held') heldN += 1;
              else pending += 1;
              const version = this.decider.versionOf(item, batch);
              await this.writeRow(tx, item, s, this.decider.exhibitedReferenceOf(item, batch), dials, run.id, startedAt, version);
            }
          },
          { timeout: 120_000 },
        );
      }
      for (const d of deferred) this.requeueDeferred(d.items, d.stale, d.keys);
      // Precio del dueño: las filas del caché de piezas vendidas/retiradas salen (la liberación no sobrevive a la salida de existencias).
      if (this.costFloor && cfCfg?.mode === 'on') await this.costFloor.purgePieceRows().catch((e: Error) => this.logger.error(`cost-floor: limpieza de piezas falló: ${e.message}`));
      // Fuera de alcance (vendida, apartada, retirada…) ⇒ su fila sale: si vuelve a la venta, el lector la precia en vivo y
      // encola `missing_row` (nunca un precio de antes de irse). Solo filas de corridas que empezaron ANTES que ésta.
      const inScope = new Set(items.map((x) => x.id));
      const candidates = await this.prisma.listingPrice.findMany({
        where: { computedAt: { lt: startedAt }, ...(ids ? { inventoryItemId: { in: ids } } : {}) },
        select: { inventoryItemId: true },
      });
      const stale = candidates.map((c) => c.inventoryItemId).filter((x) => !inScope.has(x));
      if (stale.length > 0) {
        // v1.114.5 (§DYN.1 «Limpieza PDB», G-11): TODA escritura de `ListingPrice` va bajo `LISTING_PRICE_LOCK_KEY`, también este
        // borrado; así la limpieza, que toma la llave con `try`, nunca convive con un cálculo a medias.
        await this.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LISTING_PRICE_LOCK_KEY})`;
          await tx.listingPrice.deleteMany({ where: { inventoryItemId: { in: stale }, computedAt: { lt: startedAt } } });
        });
      }
      // §EVIDENCIA-FALLA PE-19: el resto del lote se procesó, pero la corrida queda `failed` (se reintenta).
      const status = evidenceUnreadable ? ('failed' as const) : ('ok' as const);
      await this.prisma.listingPriceRun.update({
        where: { id: run.id },
        data: { status, scopeItemCount: scope, pricedCount: priced, pendingCount: pending, finishedAt: new Date(), ...(evidenceUnreadable ? { error: EVIDENCE_UNREADABLE_RUN_ERROR } : {}) },
      });
      this.logger.log(
        `listing-price ${trigger}: ${scope} piezas (${priced} priced, ${pending} pending, ${skipped} saltadas por SKIP LOCKED), día ${businessDate}.`,
      );
      return { runId: run.id, trigger, status, scopeItemCount: scope, pricedCount: priced, pendingCount: pending, skippedCount: skipped, heldCount: heldN };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.logger.error(
        `listing-price ${trigger} FALLÓ (las filas de lotes ya escritos quedan; el resto conserva la suya; ${skipped} saltadas por SKIP LOCKED): ${msg}`,
      );
      await this.prisma.listingPriceRun
        .update({
          where: { id: run.id },
          data: { status: 'failed', scopeItemCount: scope, pricedCount: priced, pendingCount: pending, finishedAt: new Date(), error: msg.slice(0, 1000) },
        })
        .catch(() => undefined);
      return { runId: run.id, trigger, status: 'failed', scopeItemCount: scope, pricedCount: priced, pendingCount: pending, skippedCount: skipped };
    }
  }

  /**
   * §EVIDENCIA-L3 R2 — solo `P`, los diales, la corrida y la fecha; misma guarda `computedAt` que `writeRow`. A44: como es una escritura PARCIAL,
   * exige además la base y el mínimo con los que se calculó `P`; si otro escritor los cambió entre leer y escribir, 0 filas (nunca su base con este `P`).
   */
  private async writeConserved(tx: Prisma.TransactionClient, row: ListingPrice, runId: string, computedAt: Date): Promise<void> {
    await tx.listingPrice.updateMany({
      where: { inventoryItemId: row.inventoryItemId, computedAt: { lte: computedAt }, listPriceCents: row.listPriceCents, fixedDisplayCents: row.fixedDisplayCents },
      data: { unitPriceCents: row.unitPriceCents, ivaRatePct: row.ivaRatePct, ivaTransferPct: row.ivaTransferPct, runId, computedAt },
    });
  }

  /**
   * SOBRESCRIBE la fila (§DYN.5.5) — salvo que ya la haya escrito una corrida que empezó DESPUÉS que ésta (dos instancias):
   * gana la más reciente, que leyó diales y mercado más nuevos. v1.113.3: con `P` va el «valor de mercado» exhibible LEÍDO
   * DEL MISMO LOTE (`ref`), para que la comparación «mercado con IVA · nuestro precio» salga de la misma foto.
   */
  private async writeRow(
    tx: Prisma.TransactionClient,
    item: SaleItem,
    s: PieceSale,
    ref: ExhibitedReference,
    dials: IvaDials,
    runId: string,
    computedAt: Date,
    // v1.116⟨ids⟩ (§IDS.2): la versión de la pieza (del lote); por defecto (en, sin liga) ⇒ la clave de hoy.
    version: PieceVersion = DEFAULT_VERSION,
  ): Promise<void> {
    const vk = listingPriceVariantKey(item, this.decider.gradeKeyOf(item), version);
    const d = s.kind === 'priced' ? s.decision : null;
    const rowStatus = s.kind === 'priced' ? 'priced' : s.kind === 'held' ? 'held' : 'pending';
    await tx.$executeRaw`
      INSERT INTO "ListingPrice" ("inventoryItemId", "variantKey", "runId", "status", "unitPriceCents", "listPriceCents",
        "fixedDisplayCents", "priceBasis", "marketMxnCents", "ivaRatePct", "ivaTransferPct", "referenceMxnCents",
        "referenceCapturedDate", "computedAt")
      VALUES (${item.id}, ${vk}, ${runId}, ${rowStatus}::"ListingPriceStatus", ${d?.unitPriceCents ?? null}::int,
        ${d?.listPriceCents ?? null}::int, ${d?.fixedDisplayCents ?? null}::int, ${d?.priceBasis ?? null}::"PriceBasis",
        ${d?.marketMxnCents ?? null}::int, ${dials.ivaRatePct}::int, ${dials.ivaTransferPct}::int, ${ref.referenceMxnCents}::int,
        ${ref.capturedDate}::date, ${computedAt})
      ON CONFLICT ("inventoryItemId") DO UPDATE SET
        "variantKey" = EXCLUDED."variantKey", "runId" = EXCLUDED."runId", "status" = EXCLUDED."status",
        "unitPriceCents" = EXCLUDED."unitPriceCents", "listPriceCents" = EXCLUDED."listPriceCents",
        "fixedDisplayCents" = EXCLUDED."fixedDisplayCents", "priceBasis" = EXCLUDED."priceBasis",
        "marketMxnCents" = EXCLUDED."marketMxnCents", "ivaRatePct" = EXCLUDED."ivaRatePct",
        "ivaTransferPct" = EXCLUDED."ivaTransferPct", "referenceMxnCents" = EXCLUDED."referenceMxnCents",
        "referenceCapturedDate" = EXCLUDED."referenceCapturedDate", "computedAt" = EXCLUDED."computedAt"
      WHERE "ListingPrice"."computedAt" <= EXCLUDED."computedAt"`;
  }

  // ───────────────────────────────────────────── lector ─────────────────────────────────────────────

  /** Las filas de estas piezas (una consulta), SIN mirar si son vigentes: el lector y el cobro usan `currentRowsFor`. */
  async rowsFor(ids: readonly string[], db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<Map<string, ListingPrice>> {
    if (ids.length === 0) return new Map();
    const rows = await db.listingPrice.findMany({ where: { inventoryItemId: { in: [...new Set(ids)] } } });
    return new Map(rows.map((r) => [r.inventoryItemId, r]));
  }

  /**
   * 💰 v1.116.5⟨ids⟩ (API_CONTRACT §DYN.5.7 «fila vigente», BE-IDS-PT-9, ARCHITECTURE §15.1 D-IDS-U) — la ÚNICA definición de
   * «la fila de esta pieza», usada por `salesFor` (tienda) Y `chargeDecisionsFor` (cobro): exhibido = cobrado. Una fila cuenta
   * solo si es VIGENTE (`isCurrentRow`): su `variantKey` es la llave K de la pieza TAL COMO SE LEYÓ en esta petición, calculada
   * por la MISMA función que la escribió (`listingPriceVariantKey` con `gradeKeyOf` y `versionOf`). Si no casa —un `PATCH
   * language`/`gradingCompany`/`gradeValue` cuya corrida no llegó, o una corrida empezada ANTES del `PATCH` que escribió
   * después— la pieza queda «sin fila» (vivo + `missing_row`), ⛔ nunca la fila vieja ni `min`/`max`. ⛔ No se borra la fila en
   * el `PATCH`: no cubre la corrida en vuelo y obliga a cada escritor a acordarse.
   * Lecturas: las filas (1) y, solo si alguna pieza CON fila trae `cardProductId`, los productos de liga (≤ 1, `stampsOf`).
   * §EVIDENCIA-L3 R7: más una de overrides (en lote) solo si alguna raw sin precio a mano tiene fila `override` sin `fixedDisplayCents`.
   */
  async currentRowsFor(items: readonly SaleItem[], ctx?: CostFloorContext, dials?: IvaDials): Promise<Map<string, ListingPrice>> {
    // §D9 8.2 (c): mientras la versión de la fórmula difiera ninguna fila vieja se exhibe ni se cobra: se calcula en vivo, SALVO las
    // conservadas (§EVIDENCIA-L3 R4), que salen de su fila recalculada con los diales de la petición.
    if (await this.isFormulaStale()) return dials ? this.conservedRowsFor(items, dials, ctx) : new Map();
    return this.ownRowsFor(items, ctx);
  }

  /**
   * R4 — solo las conservadas, ya pasadas por R2 (sin escribir). Sin evidencia congelada (`off`/`shadow`) no lee nada más. Si leer sus
   * filas falla: no se sabe cuál es su precio ⇒ no se ofrecen (ni 500 ni un precio exhibido distinto del cobrado).
   */
  private async conservedRowsFor(items: readonly SaleItem[], dials: IvaDials, ctx?: CostFloorContext): Promise<Map<string, ListingPrice>> {
    const { ids } = await this.frozenRawOf(
      items.filter((i) => i.productType === 'raw' && manualSaleOf(i) == null),
      'venta',
    );
    if (ids.size === 0) return new Map();
    const pool = items.filter((i) => ids.has(i.id));
    try {
      return await this.ownRowsFor(pool, ctx, dials);
    } catch (e) {
      this.logger.warn(`listing-price: no se pudieron leer las conservadas: ${errorTag(e)}`);
      return new Map(pool.map((i) => [i.id, unknownRow(i.id)]));
    }
  }

  /** Las filas vigentes de estas piezas. Con `conservedDials` (fórmula vieja) quedan solo las conservadas, recalculadas. */
  private async ownRowsFor(items: readonly SaleItem[], ctx?: CostFloorContext, conservedDials?: IvaDials): Promise<Map<string, ListingPrice>> {
    const rows = await this.rowsFor(items.map((i) => i.id));
    if (rows.size === 0) return rows;
    // §PISO-COSTO F1 (PC-23): con el freno apagado (`off`/`shadow`) una fila `held`, o la de un SKU liberado (puede traer su mínimo), ya no
    // vale: se precia en vivo en la MISMA petición, sin esperar la corrida.
    const cf = ctx ?? (await costFloorCtxOf(this?.decider, items));
    if (cf.mode !== 'on') {
      for (const item of items) {
        const r = rows.get(item.id);
        if (!r) continue;
        const k = skuKeyOfItem(item);
        if (r.status === 'held' || (k != null && cf.skus.get(k)?.status === 'released')) rows.delete(item.id);
      }
      if (rows.size === 0) return rows;
    }
    const withRow = items.filter((i) => rows.has(i.id));
    const stamps = await this.decider.stampsOf(withRow);
    const out = new Map<string, ListingPrice>();
    for (const item of withRow) {
      const r = rows.get(item.id)!;
      if (isCurrentRow(r, listingPriceVariantKey(item, this.decider.gradeKeyOf(item), this.decider.versionOf(item, { stamps })))) {
        out.set(item.id, r);
      }
    }
    // §EVIDENCIA-L3 R7 (retirada) y R4 (conservada): «¿tiene hoy precio fijo?» solo se pregunta donde cambia la respuesta.
    const ask = withRow.filter((item) => {
      const r = out.get(item.id);
      if (!r) return false;
      return conservedDials != null || (item.productType === 'raw' && manualSaleOf(item) == null && isRetiredRow(item, r, false));
    });
    if (ask.length === 0) return out;
    let variantOverrides: SaleDecisionBatch['variantOverrides'];
    try {
      variantOverrides = await this.decider.variantOverridesFor(ask, stamps);
    } catch (e) {
      // Sin saber si el precio se retiró no se exhibe ni se cobra (`held`): ni 500 ni un precio retirado.
      this.logger.warn(`listing-price: no se pudo comprobar el precio fijo de ${ask.length} piezas: ${errorTag(e)}`);
      for (const item of ask) out.set(item.id, { ...out.get(item.id)!, status: 'held' });
      return out;
    }
    for (const item of ask) {
      const r = out.get(item.id)!;
      const hasFixed = hasFixedSalePrice(this.decider, item, { stamps, variantOverrides });
      if (conservedDials) {
        // `r` ya pasó el filtro de llave vigente de arriba.
        if (isConservedRow(item, r, { hasFixed, frozen: true, currentKey: r.variantKey })) out.set(item.id, recalcConservedRow(r, conservedDials));
        else out.delete(item.id);
      } else if (isRetiredRow(item, r, hasFixed)) {
        out.delete(item.id); // como «sin fila»: en vivo + `missing_row`
      }
    }
    return out;
  }

  /**
   * §AUTO-ENLACE fase 4 — precio EN VIVO (sin fila, sin encolar nada, sin escribir) de piezas HIPOTÉTICAS: «cómo quedaría esta pieza con otro acabado».
   * Misma función del cuerpo único que el cálculo en vivo de siempre; `pending` ⇒ no hay precio de mercado de ese acabado.
   */
  async previewLive(items: readonly SaleItem[], dials: IvaDials): Promise<Map<string, PieceSale>> {
    if (items.length === 0) return new Map();
    return liveSalesFor(this.decider, items, dials, await this.decider.loadBatch([...items]));
  }

  /**
   * 💰 §DYN.5.6/.7 — el precio de cada pieza tal como lo exhibe y lo cobra la tienda: fila `priced` ⇒ su `P` tal cual (aunque
   * `PriceReference` o un dial ya se hayan movido); `pending` ⇒ `pending`; sin fila ⇒ cálculo en vivo por el cuerpo único y
   * `missing_row` encolado. v1.113.3: el «valor de mercado» de cada pieza sale de la MISMA fuente que su `P` (la fila, o el
   * lote en vivo de las piezas sin fila); ⛔ con fila no se lee ninguna referencia.
   */
  async salesFor(items: readonly SaleItem[], dials: IvaDials, opts: { readOnly?: boolean } = {}): Promise<Map<string, PieceSale>> {
    // 💰 v1.116.5: solo la fila VIGENTE (una de otra versión o grado = sin fila ⇒ vivo + `missing_row`).
    const cf = await costFloorCtxOf(this?.decider, items);
    const rows = await this.currentRowsFor(items, cf, dials);
    const decks = await decksFloorCtxOf(this?.decider);
    const out = new Map<string, PieceSale>();
    const missing: SaleItem[] = [];
    for (const item of items) {
      const row = rows.get(item.id);
      if (!row) missing.push(item);
      else if (row.status === 'pending') out.set(item.id, { kind: 'pending', reference: referenceOfRow(row) });
      else if (row.status === 'held') out.set(item.id, { kind: 'held', reference: referenceOfRow(row) });
      // La fila también pasa por el freno: una fila vieja (de antes de que el SKU se frenara) JAMÁS se ofrece a mercado (PC-6b).
      // §PISO-DECKS: y por el piso de decks, así subir el dial o entrar a un deck rige al leer, sin esperar la corrida.
      else out.set(item.id, applyDecksFloorToSale(applyCostFloorToSale({ kind: 'priced', decision: decisionOfRow(row, item), from: 'row', reference: referenceOfRow(row) }, item, cf, dials), item, decks, dials));
    }
    if (missing.length > 0) {
      // Las entradas del cuerpo, izadas SOLO para las piezas sin fila (con fila no se lee curva, política ni override).
      const b = await this.decider.loadBatch(missing);
      for (const [id, s] of await liveSalesFor(this.decider, missing, dials, b)) out.set(id, s);
      // `readOnly` (lecturas del panel de costos, MS-7): ni escribe ni encola.
      if (opts.readOnly !== true && !readOnlySales.getStore() && !(await this.isFormulaStale())) void this.enqueue('missing_row', missing.map((m) => m.id));
    }
    return out;
  }

  /**
   * 💰 §DYN.5.7 — lo que se COBRA por pieza (quote y sesión, con cuenta e invitado). TL-DYN-1: la ÚNICA copia de «fila o vivo»
   * del checkout (antes vivía duplicada en `orders.service.ts`):
   *   fila `priced`  ⇒ su `P` y su instrumentación tal cual (aunque `PriceReference` o un dial ya se hayan movido);
   *   fila `pending` ⇒ el mismo `PRICE_PENDING` de siempre (no se exhibe, no se cobra);
   *   sin fila       ⇒ cálculo en vivo por el cuerpo único (= lo que exhibe el lector, §DYN.5.6) + `missing_row` encolado.
   * ⛔ Ni `min`/`max` entre fila y vivo, ni recalcular con fila presente: son las dos mutaciones de DYN-B16. Las filas, en UNA
   * lectura por carrito.
   */
  async chargeDecisionsFor(items: readonly SaleItem[], dials: IvaDials): Promise<SaleDecision[]> {
    // 💰 v1.116.5: la MISMA fila vigente que exhibe `salesFor` (exhibido = cobrado). ⛔ `rowsFor` aquí cobraría la de otra versión.
    const cf = await costFloorCtxOf(this?.decider, items);
    const rows = await this.currentRowsFor(items, cf, dials);
    const decks = await decksFloorCtxOf(this?.decider);
    const out: SaleDecision[] = [];
    const missing: string[] = [];
    // 💰 v1.116⟨ids⟩ (§IDS.5): el `422 PRICE_PENDING` de hoy + `details.items: [{ inventoryItemId, version }]` (aditivo: nombra
    // la versión que no tiene precio). ⛔ Nunca se cobra otra versión.
    const pendingFor = async (item: SaleItem, cause?: BusinessException): Promise<BusinessException> => {
      // Leer la versión NO puede cambiar el veredicto: si falla, el `PRICE_PENDING` sale igual, sin el detalle aditivo.
      const version = await Promise.resolve()
        .then(() => this.decider.versionSingle(item))
        .then(versionDtoOf)
        .catch(() => null);
      return BusinessException.validation('PRICE_PENDING', cause?.message ?? `Item ${item.folio} has no publishable price`, {
        ...((cause?.details as Record<string, unknown> | undefined) ?? {}),
        ...(version ? { items: [{ inventoryItemId: item.id, version }] } : {}),
      });
    };
    for (const item of items) {
      const row = rows.get(item.id);
      if (row?.status === 'pending') throw await pendingFor(item);
      // §PISO-COSTO F1: `held` ⇒ «pieza no disponible» (no `PRICE_PENDING`): la línea no se cobra.
      if (row?.status === 'held') throw new CostFloorHeldException(skuKeyOfItem(item) ?? item.id, item.folio);
      if (row) {
        out.push(applyDecksFloor(applyCostFloor(decisionOfRow(row, item), item, cf, dials), item, decks, dials));
      } else {
        try {
          out.push(await this.decider.decide(item, dials));
        } catch (e) {
          if (isPricePending(e)) throw await pendingFor(item, e);
          throw e;
        }
        missing.push(item.id);
      }
    }
    if (missing.length > 0 && !(await this.isFormulaStale())) void this.enqueue('missing_row', missing);
    return out;
  }

  // ───────────────────────────────────────────── versión de la fórmula (D9 8.2) ─────────────────────────────────────────────

  private formulaStale: { at: number; stale: boolean } | null = null;
  /** D9-7: tics `partial` seguidos (se pone a 0 con cualquier otro resultado); al 3.º seguido ⇒ `logger.error`. */
  private formulaPartialStreak = 0;

  /** Olvida la bandera en memoria (tras escribir la versión, o en pruebas). */
  resetFormulaStaleCache(): void {
    this.formulaStale = null;
  }

  /**
   * §D9 8.2 (c) — ¿la versión de la fórmula guardada difiere de la vigente? Bandera en memoria con TTL 60 s. Sin fila guardada
   * ⇒ difiere (es el despliegue de D9). Si la lectura falla se falla CERRADO: «difiere» (se calcula P en vivo, que es siempre
   * correcto) y se avisa; la bandera no se guarda, así que la siguiente consulta reintenta la lectura.
   */
  async isFormulaStale(now: number = Date.now()): Promise<boolean> {
    if (this.formulaStale && now - this.formulaStale.at < FORMULA_STALE_TTL_MS) return this.formulaStale.stale;
    try {
      const [dials, row] = await Promise.all([
        this.settings.getIvaDials(),
        this.prisma.configSetting.findUnique({ where: { key: LISTING_PRICE_FORMULA_VERSION_KEY } }),
      ]);
      const stored = (row?.valueJson as { v?: string } | null | undefined)?.v;
      this.formulaStale = { at: now, stale: stored !== formulaVersionOf(dials) };
    } catch (e) {
      this.logger.warn(`listing-price: no se pudo comprobar la versión de la fórmula: ${(e as Error).message}`);
      this.formulaStale = null;
      return true;
    }
    return this.formulaStale.stale;
  }

  /**
   * §D9 8.2 (a)(b) — el disparador: al arrancar, cada 10 min (cron `listing-price-formula`) y tras el `daily`: si la versión
   * guardada ≠ la vigente ⇒ recálculo COMPLETO una vez (por lotes, idempotente por clave de `ListingPrice`) bajo
   * `FORMULA_RECALC_LOCK_KEY` (una sola instancia); la versión se escribe SOLO al terminar todo bien. Fallo o caída ⇒ el
   * siguiente tic lo retoma. Nunca lanza.
   */
  async formulaTick(): Promise<{ status: 'current' | 'busy' | 'ran' | 'partial' | 'failed' }> {
    const out = await this.formulaTickOnce();
    if (out.status === 'partial') {
      this.formulaPartialStreak++;
      if (this.formulaPartialStreak === FORMULA_PARTIAL_ALERT_AT) {
        this.logger.error(
          `listing-price: ${this.formulaPartialStreak} recálculos de fórmula seguidos quedaron PARCIALES (piezas saltadas por candado): hay precios con la fórmula vieja y la versión no se escribe`,
        );
      }
    } else if (out.status !== 'busy') {
      this.formulaPartialStreak = 0;
    }
    return out;
  }

  private async formulaTickOnce(): Promise<{ status: 'current' | 'busy' | 'ran' | 'partial' | 'failed' }> {
    try {
      const dials = await this.settings.getIvaDials();
      const version = formulaVersionOf(dials);
      const row = await this.prisma.configSetting.findUnique({ where: { key: LISTING_PRICE_FORMULA_VERSION_KEY } });
      if ((row?.valueJson as { v?: string } | null | undefined)?.v === version) {
        this.resetFormulaStaleCache();
        return { status: 'current' };
      }
      if (await this.unreadableRunRecently()) return { status: 'failed' }; // PE-19: máx. un reintento por hora
      return await this.prisma.$transaction(
        async (tx) => {
          const [{ ok }] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(${FORMULA_RECALC_LOCK_KEY}) AS ok`;
          if (!ok) return { status: 'busy' as const };
          const res = await this.run('dial_change');
          if (res.status !== 'ok') return { status: 'failed' as const };
          // D9-6: piezas saltadas por SKIP LOCKED conservan su fila VIEJA: con la versión escrita se cobrarían con la fórmula
          // anterior. Sin versión nueva, el siguiente tic repite (idempotente) hasta que ninguna se salte.
          if (res.skippedCount > 0) return { status: 'partial' as const };
          // La versión es la de los diales con que SE LEYÓ la corrida: si se movieron en medio, el siguiente tic vuelve a correr.
          await tx.configSetting.upsert({
            where: { key: LISTING_PRICE_FORMULA_VERSION_KEY },
            create: { key: LISTING_PRICE_FORMULA_VERSION_KEY, valueJson: { v: version, doneAt: new Date().toISOString() } },
            update: { valueJson: { v: version, doneAt: new Date().toISOString() } },
          });
          return { status: 'ran' as const };
        },
        { timeout: 30 * 60_000, maxWait: 5_000 },
      ).finally(() => this.resetFormulaStaleCache());
    } catch (e) {
      this.logger.error(`listing-price: recálculo por versión de fórmula falló (se reintenta en el siguiente tic): ${(e as Error).message}`);
      return { status: 'failed' };
    }
  }

  // ───────────────────────────────────────────── diaria y salud ─────────────────────────────────────────────

  /** El día de portada cuya corrida diaria ya toca en `now` (desde `effectiveFrom(D) − 60 min`). */
  static dailyDayAt(now: Date, hour: number): string {
    return portadaServedDay(new Date(now.getTime() + DAILY_RUN_LEAD_MS), hour);
  }

  /** ¿Hay `daily` ok del día de portada `ymd`? */
  async hasDailyOk(ymd: string): Promise<boolean> {
    const r = await this.prisma.listingPriceRun.findFirst({
      where: { trigger: 'daily', businessDate: dbDate(ymd), status: 'ok' },
      select: { id: true },
    });
    return r != null;
  }

  /**
   * §DYN.5.3 `daily` — lo llama el tic de `featured-rotation` cada 15 min: si ya es `effectiveFrom(D) − 60 min` y no hay `daily`
   * ok de `D`, calcula TODO (awaited). Un fallo deja la corrida `failed` y el siguiente tic reintenta.
   */
  async dailyTick(now: Date = new Date()): Promise<{ status: 'ran' | 'exists' | 'waiting' | 'failed'; businessDate: string }> {
    // SC-2: la red del aviso durable: cada tic de 15 min también drena lo que haya quedado `queued`.
    void this.drainQueued();
    const hour = await this.settings.getNumber(SettingKey.FEATURED_ROTATION_HOUR);
    const day = ListingPriceService.dailyDayAt(now, hour);
    if (now.getTime() < portadaEffectiveFrom(day, hour).getTime() - DAILY_RUN_LEAD_MS) return { status: 'waiting', businessDate: day };
    if (await this.hasDailyOk(day)) return { status: 'exists', businessDate: day };
    if (await this.unreadableRunRecently()) return { status: 'failed', businessDate: day }; // PE-19: máx. un reintento por hora
    const res = await this.run('daily', undefined, { businessDate: day });
    // §DYN.5.10 — una vez por día de portada, tras su `daily` ok: la poda de corridas viejas sin fila. Su fallo no tumba el tic.
    if (res.status === 'ok') void this.formulaTick();
    if (res.status === 'ok') await this.pruneRuns().catch((e: Error) => this.logger.error(`listing-price: poda falló: ${e.message}`));
    // §PISO-COSTO F1: purga de mínimos liberados sin existencias hace 90 días (una vez por día de portada; su fallo no tumba el tic).
    if (res.status === 'ok') await this.costFloor?.purgeExpired().catch((e: Error) => this.logger.error(`cost-floor: purga falló: ${e.message}`));
    return { status: res.status === 'ok' ? 'ran' : 'failed', businessDate: day };
  }

  /**
   * §DYN.5.10 (v1.114.4, DYN-B31) — borra, en lotes de ≤ 5 000 y bajo `LISTING_PRICE_LOCK_KEY`, las corridas con
   * `startedAt < ahora(BD) − 90 días` que NINGUNA `ListingPrice` cita (la FK `RESTRICT` se queda: protege la procedencia de la
   * fila vigente; el `NOT EXISTS` hace que nunca salte), sea cual sea su `status`, SALVO las dos que se leen sin límite de
   * fecha: la `bootstrap` `ok` (borrarla repetiría el arranque, `onApplicationBootstrap`) y la `daily` `ok` más reciente (la de
   * `health()`: borrarla pasaría la salud de `stale` a `never`). Devuelve cuántas borró.
   */
  async pruneRuns(): Promise<number> {
    let total = 0;
    for (;;) {
      const n = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LISTING_PRICE_LOCK_KEY})`;
        return tx.$executeRaw`
          DELETE FROM "ListingPriceRun" WHERE id IN (
            SELECT r.id FROM "ListingPriceRun" r
            WHERE r."startedAt" < now() - make_interval(days => ${LISTING_PRICE_RUN_RETENTION_DAYS}::int)
              AND NOT EXISTS (SELECT 1 FROM "ListingPrice" lp WHERE lp."runId" = r.id)
              AND NOT (r.trigger = 'bootstrap' AND r.status = 'ok')
              AND NOT (r.trigger = 'daily' AND r.status = 'ok' AND r."businessDate" = (
                SELECT max(d."businessDate") FROM "ListingPriceRun" d WHERE d.trigger = 'daily' AND d.status = 'ok'))
            LIMIT ${LISTING_PRICE_RUN_PRUNE_BATCH}::int)`;
      });
      total += n;
      if (n < LISTING_PRICE_RUN_PRUNE_BATCH) break;
    }
    this.logger.log(`listing-price: poda de ListingPriceRun (> ${LISTING_PRICE_RUN_RETENTION_DAYS} días, sin fila que las cite): ${total} borradas.`);
    return total;
  }

  /** §DYN.5.8 — `dataHealth.listingPrices`: `stale` ⇔ no hay `daily` ok del día vigente pasada su `effectiveFrom`. */
  async health(now: Date = new Date()): Promise<ListingPricesHealth> {
    const hour = await this.settings.getNumber(SettingKey.FEATURED_ROTATION_HOUR);
    const last = await this.prisma.listingPriceRun.findFirst({
      where: { trigger: 'daily', status: 'ok' },
      orderBy: { businessDate: 'desc' },
      select: { businessDate: true },
    });
    if (!last) return { status: 'never', lastDailyBusinessDate: null };
    const lastYmd = ymdOf(last.businessDate);
    const serving = portadaServedDay(now, hour);
    return { status: lastYmd >= serving ? 'ok' : 'stale', lastDailyBusinessDate: lastYmd };
  }
}

/** Para los que construyen el lector a mano (pruebas unitarias): el cuerpo único sobre un `PricingService`. */
export function saleDecisionOf(pricing: PricingService): SaleDecisionService {
  return new SaleDecisionService(pricing);
}
