import { COST_FLOOR_OFF } from '../pricing/cost-floor';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { Card, CardLanguage, CardProduct, CardSet, Finish, Prisma, ProductType, Role, StampType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { orderFinishes } from '../../common/card-order';
import { FinishLabel, finishLabelOf, PatternDTO, patternDtoOf, refFinishOf, scaleByPct, StampDTO, stampDtoOf, StampRef } from '../../common/card-version';
import { variantKey } from '../../common/variant-key';
import { PATTERN_FINISH } from '../../common/variant-product';
import { AuditService } from '../audit/audit.service';
import { FxService } from '../pricing/fx.service';
import { PricingService } from '../pricing/pricing.service';
import { hypotheticalRawSaleItem, isPricePending, referenceInfoOf, SaleDecisionBatch, SaleDecisionService, SaleItem } from '../pricing/sale-decision.service';
import { composeVariantPricing } from '../pricing/variant-pricing';
import { ConsoleBuyRef, ConsoleBuyRefOf, loadConsoleBuyRefs } from '../pricing/buy-reference';
import { PriceEvidenceService } from '../pricing/price-evidence.service';
import { StampedIngestService } from '../pricing/stamped-ingest.service';
import { SettingsService } from '../settings/settings.service';
import { SettingKey } from '../settings/settings.constants';
import { IvaDials } from '../../common/money';
import { countStockGroups, STOCK_COUNT_STATUSES } from './photo-stock';
import { PRODUCT_TYPE_VALUES } from '../../common/enum-values';
import { ManualVersionMergeService } from '../pricing/manual-version-merge.service';
import { ALTA_LIGA_NAMESPACE, cleanStampLabel, manualQuotaLockKey, manualVersionLockKey, normalizeStampLabel } from '../../common/stamp-label';
import { ErrorCode } from '../../common/error-codes';

/** `VersionComboDTO` (API_CONTRACT §IDS.4). */
export interface VersionComboDTO {
  finish: Finish;
  finishLabel: FinishLabel;
  language: CardLanguage;
  stamp: StampDTO | null;
  /** §BALL: patrón de reverse (Poké Ball, Master Ball…) de la versión; `null` en toda otra combinación. Con patrón: `finish:'reverse_holo'`, `stamp:null`. */
  pattern: PatternDTO | null;
  /** BALL-S1 (CB-18): los tres montos (`previewPriceCents`, `baseReferenceMxnCents`, `buySuggestedCents`) viajan SOLO a `super_admin`; a otro rol la CLAVE no existe. */
  previewPriceCents?: number | null;
  unavailableReason: 'no_english_market' | 'no_stamped_market' | 'premium_at_floor' | 'no_market' | null;
  /**
   * v1.116.2⟨ids⟩ (§IDS.4, IDS-B20): la referencia de mercado SIN X sobre la que se derivó la combinación (`(·, null)` ⇒ la del
   * inglés de ese acabado; `(·, P)` ⇒ la de P); `null` sin mercado. Es el «Base: MX$…» del desglose de la captura.
   */
  baseReferenceMxnCents?: number | null;
  /** v1.116.2⟨ids⟩: X aplicado (`es` ⇒ el dial vigente; `en` ⇒ `null`). */
  appliedMarketPct: number | null;
  /**
   * v1.116.5⟨ids⟩ (§2 «Compra sugerida por versión», IDS-B33…B37): compra sugerida en centavos enteros. `B(R)` = la curva de compra
   * (`composeVariantPricing().buy.effectiveCents`, la del binder) sobre la referencia `R` de la versión; (en, sin liga) ⇒ `B(R_en)`
   * CON override/bounty de la carta (como el binder); el resto, curva PURA (`scaleByPct(B(R), X)` en español). `null` sin referencia,
   * sin compra, X inválido, o graduada/sellado fuera de (en, sin liga).
   */
  buySuggestedCents?: number | null;
  /** §CONSOLAS-ANCLA regla 3 (aditivo, AUSENTE si no aplica; solo en `on` y solo `super_admin`): la combinación hoy no tiene precio comprobado. */
  buyNoVerifiedPrice?: true;
  /**
   * §ALTA-LIGA-2 (API_CONTRACT_ALTA_LIGA §3): de dónde sale el precio de la combinación. `own_market` ⇒ su propia referencia (o la
   * de la normal cuando la combinación ES la normal); `inherited_base` ⇒ versión de liga MANUAL sin mercado propio, con el precio de
   * la normal del mismo idioma y acabado; `null` ⇒ sin precio.
   */
  priceSource: 'own_market' | 'inherited_base' | null;
}

/** §ALTA-LOTE AL-29: «posible repetida» = comprada a un cliente en los últimos 14 días. */
export const RECENT_PURCHASE_DAYS = 14;
/** §ALTA-LOTE AL-18: «en tienda» no cuenta el sellado anclado a la carta. */
const BATCH_STOCK_PRODUCT_TYPES: readonly ProductType[] = PRODUCT_TYPE_VALUES.filter((t) => t !== 'sealed');

type HypoCard = Card & { set: CardSet };
type Hypo = { item: SaleItem; finish: Finish; language: CardLanguage; stamp: StampRef | null };

/** §ALTA-LOTE AL-17: una versión de la consulta por lote. Los dos montos existen SOLO para `super_admin`. */
export type BatchPreviewVersion = Omit<CardVersionsResponse['combos'][number], 'baseReferenceMxnCents' | 'appliedMarketPct'> & { recentPurchaseDaysAgo: number | null };
export interface BatchPreviewResponse {
  aportacionPctDefault: number;
  cards: { cardId: string; inStore: number; versions?: BatchPreviewVersion[] }[];
  notFound: string[];
}

/** El sello de una combinación, con la marca de versión manual (productId < 0). */
export type VersionStampDTO = StampDTO & { manual: boolean };

export interface CardVersionsResponse {
  combos: (Omit<VersionComboDTO, 'stamp'> & { stamp: VersionStampDTO | null })[];
  candidates: { tcgplayerProductId: number; name: string; stamp: StampDTO; finishes: Finish[] }[];
  /** §ALTA-LIGA-2: el botón «+ Versión de liga» sale siempre (todo `Card` es carta suelta). */
  canAddManual: boolean;
  /** §ALTA-LIGA-2: los tipos de sello para poblar el selector. */
  stampTypes: StampType[];
  /** §BALL-ASC: `reverse_holo ∈ Card.availableFinishes` (la carta tiene reverse normal). */
  reverseNormal: boolean;
}

export interface CreateManualVersionInput {
  stampType: StampType;
  stampLabel?: string | null;
  finish: Finish;
}
export interface CreateManualVersionResult {
  created: boolean;
  finishAdded: boolean;
  stamp: VersionStampDTO & { productId: number };
  finishes: Finish[];
  combos: CardVersionsResponse['combos'];
}

/** Candado consultivo del alta manual y de la fusión: el namespace vive en `common/stamp-label.ts` (censo `test/lock-keys.census.spec.ts`). */
export { ALTA_LIGA_NAMESPACE };

/** `lock_timeout` de Postgres (SQLSTATE 55P03), tal como lo envuelve Prisma en una consulta cruda. */
export function isLockTimeout(e: unknown): boolean {
  const m = e instanceof Error ? e.message : '';
  return /55P03|lock timeout|canceling statement due to lock timeout/i.test(m) || (e as { meta?: { code?: string } } | undefined)?.meta?.code === '55P03';
}
/** Tope de altas manuales por usuario y hora (API_CONTRACT_ALTA_LIGA §2.5). */
export const MANUAL_VERSION_HOURLY_CAP = 20;
export const MANUAL_VERSION_AUDIT_ACTIONS = ['inventory.manual_version_created', 'inventory.manual_version_finish_added'] as const;

const LANGUAGES: CardLanguage[] = ['en', 'es'];
type Reason = NonNullable<VersionComboDTO['unavailableReason']>;
/** Los motivos de `unavailableReason` (§IDS.4), como tabla tipada: un motivo nuevo del cuerpo sin fila aquí no compila. */
const KNOWN_REASON: Record<Reason, true> = { no_english_market: true, no_stamped_market: true, premium_at_floor: true, no_market: true };

/**
 * InventoryVersionsService — v1.116⟨ids⟩ (API_CONTRACT §IDS.4, M1 `vault_operator+`): la captura por versión.
 *  - `GET /admin/inventory/cards/:cardId/versions`: cada combinación (acabado × idioma, y cada producto de liga colgado × sus
 *    acabados × idioma), solo raw NM, con el `P` del CUERPO ÚNICO sobre la pieza hipotética y los diales vigentes
 *    (`previewPriceCents`), o el motivo por el que no hay (`unavailableReason`); más las candidatas de empate ambiguo.
 *  - `POST /admin/inventory/stamped-candidates/:tcgplayerProductId/attach`: elección de IDENTIDAD (nunca de precio).
 */
@Injectable()
export class InventoryVersionsService {
  private readonly logger = new Logger(InventoryVersionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly decider: SaleDecisionService,
    private readonly settings: SettingsService,
    private readonly stampedIngest: StampedIngestService,
    private readonly fx: FxService,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly manualMerge?: ManualVersionMergeService,
    @Optional() private readonly pricing?: PricingService,
    // §CONSOLAS-ANCLA regla 1. @Optional solo por los unitarios que construyen a mano; en la app siempre se inyecta.
    @Optional() private readonly evidence?: PriceEvidenceService,
  ) {}

  /** §CONSOLAS-ANCLA regla 4: UNA lectura de evidencia por petición. Solo `super_admin` (a nadie más viaja un sugerido ni la marca). */
  private async buyRefsFor(cardIds: readonly string[], role?: Role): Promise<ConsoleBuyRefOf | undefined> {
    if (role !== Role.super_admin || !this.evidence || !this.pricing || cardIds.length === 0) return undefined;
    return loadConsoleBuyRefs({ evidence: this.evidence, pricing: this.pricing }, cardIds);
  }

  async versionsFor(cardId: string, role?: Role): Promise<CardVersionsResponse> {
    const card = await this.prisma.card.findUnique({ where: { id: cardId }, include: { set: true } });
    if (!card) throw BusinessException.notFound('NOT_FOUND', 'Card not found');
    const products = await this.prisma.cardProduct.findMany({
      where: { cardId, kind: 'stamped' },
      orderBy: { tcgplayerProductId: 'asc' },
    });
    const hypos = this.hyposOf(card, products, (await this.pricing?.findPatternStampRefs([cardId]))?.get(cardId) ?? []);
    const dials = await this.settings.getIvaDials();
    const batch = hypos.length > 0 ? await this.decider.loadBatch(hypos.map((h) => h.item)) : null;
    const combos: CardVersionsResponse['combos'] = [];
    const buyRefOf = await this.buyRefsFor([cardId], role);
    for (const h of hypos) combos.push(await this.comboOf(h, card, dials, batch!, role, buyRefOf));
    const cands = await this.prisma.stampedProductCandidate.findMany({ where: { cardId }, orderBy: { tcgplayerProductId: 'asc' } });
    return {
      combos,
      candidates: cands.map((c) => ({
        tcgplayerProductId: c.tcgplayerProductId,
        name: c.name,
        stamp: { type: c.stampType, label: c.stampLabel, productId: c.tcgplayerProductId },
        finishes: c.finishes,
      })),
      canAddManual: true,
      stampTypes: Object.values(StampType),
      reverseNormal: card.availableFinishes.includes('reverse_holo'),
    };
  }

  /** Las piezas HIPOTÉTICAS (no se persisten) de una carta: raw NM, plataforma, sin precio a mano; en el ORDEN de la respuesta. */
  private hyposOf(card: HypoCard, products: readonly CardProduct[], patterns: readonly StampRef[]): Hypo[] {
    const stamps: StampRef[] = products
      .filter((p) => p.stampType != null)
      .map((p) => ({ productId: p.tcgplayerProductId, internalId: p.id, type: p.stampType!, label: p.stampLabel, finishes: p.finishes, inheritsBase: p.inheritsBase }));
    const hypos: Hypo[] = [];
    const mk = (finish: Finish, language: CardLanguage, stamp: StampRef | null): Hypo => ({
      finish,
      language,
      stamp,
      item: hypotheticalRawSaleItem({ id: `preview:${card.id}:${language}:${stamp?.productId ?? 'base'}:${finish}`, folio: 'PREVIEW', card, finish, language, cardProductId: stamp?.productId ?? null }),
    });
    for (const f of orderFinishes(card.availableFinishes)) for (const l of LANGUAGES) hypos.push(mk(f, l, null));
    for (const s of stamps) for (const f of orderFinishes(s.finishes)) for (const l of LANGUAGES) hypos.push(mk(f, l, s));
    // §BALL: cada patrón de la carta es una versión propia (acabado `reverse_holo`), con SU mercado.
    for (const s of patterns) for (const l of LANGUAGES) hypos.push(mk(PATTERN_FINISH, l, s));
    return hypos;
  }

  /** UNA combinación ya cargada en `batch`: el ÚNICO decisor de `GET …/versions` y de la consulta por lote (§ALTA-LOTE AL-17). */
  private async comboOf(h: Hypo, card: HypoCard, dials: IvaDials, batch: SaleDecisionBatch, role?: Role, buyRefOf?: ConsoleBuyRefOf): Promise<CardVersionsResponse['combos'][number]> {
    // IDS-B20: el desglose sale del MISMO lote que el precio (la referencia de entrada sin X y el X aplicado).
    const v = { language: h.language, stamp: h.stamp };
    const baseRef = h.stamp == null && h.language === 'en' ? this.decider.referenceIn(batch.refs, h.item) : undefined;
    const baseReferenceMxnCents =
      h.stamp == null && h.language === 'en'
        ? baseRef?.status === 'priced'
          ? (baseRef.referenceMxnCents ?? null)
          : null
        : this.decider.versionReferences(h.item, v, batch).guard;
    const appliedMarketPct = h.language === 'es' ? batch.spanishPct : null;
    // §ALTA-LIGA-2: ¿esta combinación hereda el precio de la normal? (el MISMO cálculo del decisor: `versionReferences`)
    const inherited = h.stamp?.inheritsBase === true && this.decider.versionReferences(h.item, v, batch).inherited;
    // La COMPRA sugerida heredada es la de la combinación NORMAL del mismo idioma y acabado (por confirmar por el dueño).
    const buyVersion = inherited ? { language: h.language, stamp: null } : v;
    const buyBaseRef = inherited ? (h.language === 'en' ? this.decider.referenceIn(batch.refs, h.item) : undefined) : baseRef;
    // §CONSOLAS-ANCLA regla 5: llave = la de la fila de mercado (carta, acabado) o (producto, `refFinishOf`); la liga que hereda, la de la normal.
    const buyRef = buyRefOf
      ? await buyRefOf(
          buyVersion.stamp
            ? { cardId: card.id, productType: h.item.productType, finish: refFinishOf(buyVersion.stamp, h.finish), cardProductId: buyVersion.stamp.internalId }
            : { cardId: card.id, productType: h.item.productType, finish: h.finish },
          { status: 'priced', referenceMxnCents: this.buyMarketOf(h.item, buyVersion, batch, buyBaseRef) },
        )
      : undefined;
    const buySuggestedCents = this.buySuggestedFor(h.item, buyVersion, card, batch, buyBaseRef, buyRef);
    let previewPriceCents: number | null = null;
    let unavailableReason: Reason | null = null;
    try {
      previewPriceCents = (await this.decider.decide(h.item, dials, { ...batch, costFloor: COST_FLOOR_OFF })).unitPriceCents;
    } catch (e) {
      if (!isPricePending(e)) throw e;
      const r = (e.details as { reason?: string } | undefined)?.reason;
      unavailableReason = r != null && Object.prototype.hasOwnProperty.call(KNOWN_REASON, r) ? (r as Reason) : 'no_market';
    }
    // BALL-S1 (CB-18): sin dinero para quien no es `super_admin` (claves AUSENTES, no `null`); `priceSource`/`unavailableReason` no son monto.
    const money =
      role === Role.super_admin
        ? { previewPriceCents, baseReferenceMxnCents, buySuggestedCents, ...(buyRef?.paused ? { buyNoVerifiedPrice: true as const } : {}) }
        : {};
    return {
      finish: h.finish,
      finishLabel: finishLabelOf(h.finish, h.stamp?.label ?? null),
      language: h.language,
      stamp: h.stamp && !h.stamp.pattern ? { ...stampDtoOf(h.stamp), manual: h.stamp.productId < 0 } : null,
      pattern: patternDtoOf(h.stamp),
      ...money,
      unavailableReason,
      appliedMarketPct,
      priceSource: previewPriceCents == null ? null : inherited ? 'inherited_base' : 'own_market',
    };
  }

  /**
   * §ALTA-LOTE (AL-17/18/19/29) — la consulta para REVISAR el lote: las combinaciones de `versionsFor` para N cartas con UNA carga
   * en lote, las existencias de la tienda (`countStockGroups`, solo raw y gradeadas) y la compra reciente a cliente por versión.
   * ⛔ Solo lectura: no escribe ni encola. Las consultas no crecen con el número de cartas.
   */
  async previewMany(cardIds: readonly string[], detail: 'full' | 'stock', role?: Role): Promise<BatchPreviewResponse> {
    const found = await this.prisma.card.findMany({ where: { id: { in: [...cardIds] } }, include: { set: true } });
    const byId = new Map(found.map((c) => [c.id, c]));
    const ids = cardIds.filter((id) => byId.has(id));
    const notFound = cardIds.filter((id) => !byId.has(id));
    const aportacionPctDefault = await this.settings.getNumber(SettingKey.APORTACION_PCT);
    const stock = await countStockGroups(this.prisma, ids, BATCH_STOCK_PRODUCT_TYPES);
    const inStore = new Map<string, number>();
    for (const g of stock) inStore.set(g.cardId, (inStore.get(g.cardId) ?? 0) + g.count);
    if (detail === 'stock') return { aportacionPctDefault, cards: ids.map((cardId) => ({ cardId, inStore: inStore.get(cardId) ?? 0 })), notFound };

    const products = ids.length > 0 ? await this.prisma.cardProduct.findMany({ where: { cardId: { in: ids }, kind: 'stamped' }, orderBy: { tcgplayerProductId: 'asc' } }) : [];
    const patterns = ids.length > 0 ? await this.pricing?.findPatternStampRefs(ids) : undefined;
    const hyposByCard = new Map(ids.map((id) => [id, this.hyposOf(byId.get(id)!, products.filter((p) => p.cardId === id), patterns?.get(id) ?? [])]));
    const all = [...hyposByCard.values()].flat();
    const dials = await this.settings.getIvaDials();
    const batch = all.length > 0 ? await this.decider.loadBatch(all.map((h) => h.item), { costFloor: COST_FLOOR_OFF }) : null;

    // AL-29: UNA consulta agrupada. La versión de una pieza = la de `hypos`: un producto que no es liga ni patrón de la carta es «sin versión».
    const now = Date.now();
    const recent = ids.length === 0 ? [] : await this.prisma.inventoryItem.groupBy({
      by: ['cardId', 'cardProductId', 'language', 'finish'],
      where: {
        ownerType: 'platform',
        status: { in: [...STOCK_COUNT_STATUSES] },
        createdAt: { gte: new Date(now - RECENT_PURCHASE_DAYS * 86_400_000) },
        acquisitionType: 'buylist',
        productType: { in: [...BATCH_STOCK_PRODUCT_TYPES] },
        cardId: { in: ids },
      },
      _max: { createdAt: true },
    });
    const lastBuy = new Map<string, number>();
    for (const r of recent) {
      const own = hyposByCard.get(r.cardId)!.some((h) => h.stamp != null && h.stamp.productId === r.cardProductId);
      const key = `${r.cardId}|${own ? r.cardProductId : 'base'}|${r.language}|${r.finish}`;
      lastBuy.set(key, Math.max(lastBuy.get(key) ?? 0, r._max.createdAt!.getTime()));
    }

    const buyRefOf = await this.buyRefsFor(ids, role);
    const cards: BatchPreviewResponse['cards'] = [];
    for (const cardId of ids) {
      const versions: BatchPreviewVersion[] = [];
      for (const h of hyposByCard.get(cardId)!) {
        const { baseReferenceMxnCents: _ref, appliedMarketPct: _pct, ...combo } = await this.comboOf(h, byId.get(cardId)!, dials, batch!, role, buyRefOf);
        const at = lastBuy.get(`${cardId}|${h.stamp?.productId ?? 'base'}|${h.language}|${h.finish}`);
        versions.push({ ...combo, recentPurchaseDaysAgo: at == null ? null : Math.max(0, Math.floor((now - at) / 86_400_000)) });
      }
      cards.push({ cardId, inStore: inStore.get(cardId) ?? 0, versions });
    }
    return { aportacionPctDefault, cards, notFound };
  }

  /** La referencia de mercado SIN X que entra a la compra: (en, sin liga) ⇒ la normal; el resto ⇒ la de `versionReferences`. */
  private buyMarketOf(
    item: SaleItem,
    v: { language: CardLanguage; stamp: StampRef | null },
    b: SaleDecisionBatch,
    baseRef: ReturnType<SaleDecisionService['referenceIn']>,
  ): number | null {
    if (v.stamp == null && v.language === 'en') return baseRef?.status === 'priced' ? (baseRef.referenceMxnCents ?? null) : null;
    return this.decider.versionReferences(item, v, b).guard;
  }

  /**
   * `buySuggestedCents` de una combinación (ver `VersionComboDTO`). La curva y el guardarraíl de COMPRA salen de
   * `composeVariantPricing` (único cuerpo del binder); aquí solo se elige la referencia `R` (la de `versionReferences`) y se
   * aplica `scaleByPct` DESPUÉS de la curva en español. Override/bounty: solo (en, sin liga) (`variantOverrides` solo trae ésa).
   * §CONSOLAS-ANCLA: en `on` (`buyRef`) la `R` de compra es la comprobada (primero el ancla, después el % de español) y el precio
   * a mano no se pierde sin mercado (regla 6).
   */
  private buySuggestedFor(
    item: SaleItem,
    v: { language: CardLanguage; stamp: StampRef | null },
    card: { rarityCanonical: string | null; rarity: string | null; id: string },
    b: SaleDecisionBatch,
    baseRef: ReturnType<SaleDecisionService['referenceIn']>,
    buyRef?: ConsoleBuyRef,
  ): number | null {
    if (item.productType !== 'raw' || !b.curve || !b.premiumFloorPolicy) return null;
    const base = v.stamp == null && v.language === 'en';
    const market = this.buyMarketOf(item, v, b, baseRef);
    const R = buyRef ? buyRef.referenceMxnCents : market;
    const k = this.decider.refKeyOf(item);
    const override = base && k ? (b.variantOverrides.get(variantKey(k)) ?? null) : null;
    // Regla 6: sin referencia solo se sigue si hay precio a mano que ofrecer: en pausa, o sin mercado y sin bounty que le gane.
    if (R == null && !(buyRef && override?.buyOverrideCents != null && (buyRef.paused || !override.bountyEnabled))) return null;
    const curveBuy = composeVariantPricing(
      base ? baseRef : referenceInfoOf({ referenceMxnCents: market, capturedDate: null }),
      b.curve,
      override,
      card.rarityCanonical ?? card.rarity,
      b.premiumFloorPolicy,
      buyRef,
    ).buy.effectiveCents;
    if (curveBuy == null) return null;
    if (v.language !== 'es') return curveBuy;
    return b.spanishPct == null ? null : scaleByPct(curveBuy, b.spanishPct);
  }

  /**
   * ⭐ §ALTA-LIGA-2 (API_CONTRACT_ALTA_LIGA §2) — `POST /admin/inventory/cards/:cardId/versions`: crea (o reutiliza) una versión de
   * liga MANUAL de la carta: `CardProduct stamped` con `tcgplayerProductId` NEGATIVO de `manual_product_id_seq`. Idempotente por
   * `(cardId, stampType, etiqueta normalizada)` bajo advisory lock + índice único parcial (m104): doble clic o dos operadores ⇒ UN
   * producto; el acabado nuevo se AÑADE. Guardia: si la carta ya tiene candidata o producto REAL del mismo `stampType` ⇒ 409
   * `USE_EXISTING` (se ata con el `attach` de siempre). Tope 20 altas/usuario/hora (cuenta su propia auditoría). ⛔ No escribe
   * ningún precio: la herencia vive en `SaleDecisionService.versionReferences`.
   */
  async createManual(cardId: string, input: CreateManualVersionInput, actor: { id: string; role: Role }): Promise<{ status: 200 | 201; body: CreateManualVersionResult }> {
    const card = await this.prisma.card.findUnique({ where: { id: cardId }, include: { set: true } });
    if (!card) throw BusinessException.notFound('CARD_NOT_FOUND', 'Card not found');
    const label = cleanStampLabel(input.stampLabel);
    if (!label.ok) throw BusinessException.badRequest('VALIDATION_ERROR', 'stampLabel must be 1..40 characters without control characters or HTML', { field: 'stampLabel' });
    if (!(card.availableFinishes as Finish[]).includes(input.finish)) {
      throw BusinessException.validation('FINISH_NOT_AVAILABLE', 'Finish not available for this card', { finish: input.finish, available: card.availableFinishes });
    }
    const norm = normalizeStampLabel(label.label);
    const out = await this.withKeyLock(cardId, input.stampType, async (tx) => {
      // AL2-1: el cupo del actor se cuenta y se escribe bajo SU candado (todas las altas de un usuario se serializan): 30 altas
      // paralelas ⇒ exactamente 20 pasan. Orden de candados SIEMPRE llave → actor (nunca al revés): sin interbloqueo.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ALTA_LIGA_NAMESPACE}::int, hashtext(${manualQuotaLockKey(actor.id)}))`;
      const existing = await tx.cardProduct.findFirst({
        where: { cardId, kind: 'stamped', stampType: input.stampType, tcgplayerProductId: { lt: 0 }, stampLabelNorm: norm },
      });
      if (existing) {
        if (existing.finishes.includes(input.finish)) return { created: false, finishAdded: false, product: existing };
        await this.assertManualQuota(tx, actor.id);
        const finishes = orderFinishes([...existing.finishes, input.finish]);
        const product = await tx.cardProduct.update({ where: { id: existing.id }, data: { finishes } });
        await this.audit?.log(
          { actorUserId: actor.id, actorRole: actor.role, action: 'inventory.manual_version_finish_added', entityType: 'CardProduct', entityId: product.id,
            after: { actorId: actor.id, cardId, productId: product.tcgplayerProductId, stampType: input.stampType, label: product.stampLabel, finish: input.finish } },
          tx,
        );
        return { created: false, finishAdded: true, product };
      }
      // Guardia contra duplicar lo REAL: producto real o candidata del mismo tipo de sello ⇒ el camino es `attach`. Las dos listas SIEMPRE presentes.
      const [reals, cands] = await Promise.all([
        tx.cardProduct.findMany({ where: { cardId, kind: 'stamped', stampType: input.stampType, tcgplayerProductId: { gt: 0 } }, select: { tcgplayerProductId: true, name: true, stampLabel: true } }),
        tx.stampedProductCandidate.findMany({ where: { cardId, stampType: input.stampType }, select: { tcgplayerProductId: true, name: true, stampLabel: true } }),
      ]);
      if (reals.length > 0 || cands.length > 0) {
        throw BusinessException.conflict(ErrorCode.USE_EXISTING, 'This card already has a league product of that type; use it', {
          stamps: reals.map((r) => ({ productId: r.tcgplayerProductId, name: r.name, label: r.stampLabel })),
          candidates: cands.map((c) => ({ tcgplayerProductId: c.tcgplayerProductId, name: c.name, label: c.stampLabel })),
        });
      }
      await this.assertManualQuota(tx, actor.id);
      const seq = await tx.$queryRaw<{ id: number }[]>`SELECT nextval('manual_product_id_seq')::int AS id`;
      const productId = seq[0].id;
      const name = `${card.name} (${input.stampType}${label.label ? ` ${label.label}` : ''})`;
      const product = await tx.cardProduct.create({
        data: { cardId, tcgplayerProductId: productId, kind: 'stamped', name, finishes: [input.finish], stampType: input.stampType, stampLabel: label.label, stampLabelNorm: norm, sourceGroupId: null, inheritsBase: true },
      });
      await this.audit?.log(
        { actorUserId: actor.id, actorRole: actor.role, action: 'inventory.manual_version_created', entityType: 'CardProduct', entityId: product.id,
          after: { actorId: actor.id, cardId, productId, stampType: input.stampType, label: label.label, finish: input.finish } },
        tx,
      );
      return { created: true, finishAdded: false, product };
    });
    const versions = await this.versionsFor(cardId, actor.role);
    const productId = out.product.tcgplayerProductId;
    return {
      status: out.created ? 201 : 200,
      body: {
        created: out.created,
        finishAdded: out.finishAdded,
        stamp: { type: out.product.stampType!, label: out.product.stampLabel, productId, manual: true },
        finishes: orderFinishes(out.product.finishes),
        combos: versions.combos.filter((c) => c.stamp?.productId === productId),
      },
    };
  }

  /**
   * §ALTA-LIGA-2 (API_CONTRACT_ALTA_LIGA §2.5) — el alta y la FUSIÓN comparten el candado por `(cardId, stampType)`. El alta lo espera hasta
   * 3 s (`lock_timeout`) y reintenta UNA vez con otra transacción; si aun así no lo obtiene ⇒ 409 `VERSION_BUSY` (reintentable). Tras una
   * fusión, el reintento ya ve el producto real ⇒ 409 `USE_EXISTING`. Nunca 500.
   */
  private async withKeyLock<T>(cardId: string, stampType: StampType, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    const key = manualVersionLockKey(cardId, stampType);
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('lock_timeout', '3000ms', true)`;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ALTA_LIGA_NAMESPACE}::int, hashtext(${key}))`;
          await tx.$executeRaw`SELECT set_config('lock_timeout', '0', true)`;
          return fn(tx);
        });
      } catch (e) {
        if (!isLockTimeout(e)) throw e;
        if (attempt >= 2) throw BusinessException.conflict(ErrorCode.VERSION_BUSY, 'Another operation is updating this league version; retry in a moment', { retryAfterSeconds: 2 });
      }
    }
  }

  /** 20 altas manuales por usuario por hora (429 `RATE_LIMITED`): cuenta SU auditoría, así que un reintento sin escritura no gasta cupo. */
  private async assertManualQuota(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    const since = new Date(Date.now() - 3600_000);
    const n = await tx.auditLog.count({ where: { actorUserId: userId, action: { in: [...MANUAL_VERSION_AUDIT_ACTIONS] }, createdAt: { gte: since } } });
    if (n >= MANUAL_VERSION_HOURLY_CAP) {
      throw new BusinessException('RATE_LIMITED', 429, 'Too many manual league versions in the last hour', { limit: MANUAL_VERSION_HOURLY_CAP });
    }
  }

  /**
   * `attach` (§IDS.4): sin la fila `(tcgplayerProductId, cardId)` ⇒ 404; ya colgado ⇒ 409 `STAMPED_PRODUCT_TAKEN`. En UNA
   * transacción crea el `CardProduct stamped` y borra las candidatas de ese producto (con la bitácora); después, best-effort,
   * baja el precio de su grupo. Responde el `GET …/versions` de la carta.
   */
  async attach(tcgplayerProductId: number, cardId: string, actor: { id: string; role: Role }): Promise<CardVersionsResponse> {
    const created = await this.prisma.$transaction(async (tx) => {
      // Serializa dos `attach` del mismo producto (el `@unique` igual lo impediría; así el perdedor ve 409, no 500).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${IDS_ATTACH_NAMESPACE}::int, ${tcgplayerProductId}::int)`;
      const taken = await tx.cardProduct.findUnique({ where: { tcgplayerProductId }, select: { id: true } });
      if (taken) throw BusinessException.conflict('STAMPED_PRODUCT_TAKEN', 'This league product is already attached to a card');
      const cand = await tx.stampedProductCandidate.findUnique({ where: { tcgplayerProductId_cardId: { tcgplayerProductId, cardId } } });
      if (!cand) throw BusinessException.notFound('NOT_FOUND', 'No candidate for this product and card');
      const cp = await tx.cardProduct.create({
        data: {
          cardId,
          tcgplayerProductId,
          kind: 'stamped',
          name: cand.name,
          finishes: cand.finishes,
          stampType: cand.stampType,
          stampLabel: cand.stampLabel,
          sourceGroupId: cand.groupId,
        },
      });
      await tx.stampedProductCandidate.deleteMany({ where: { tcgplayerProductId } });
      await this.audit?.log(
        {
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'inventory.stamped_attach',
          entityType: 'CardProduct',
          entityId: cp.id,
          after: { tcgplayerProductId, cardId, stampType: cand.stampType, stampLabel: cand.stampLabel, groupId: cand.groupId },
        },
        tx,
      );
      return cp;
    });
    try {
      const fx = await this.fx.getCurrent();
      await this.stampedIngest.refreshProductPrice(created.sourceGroupId!, tcgplayerProductId, cardId, created.id, { rate: fx.rate, bufferPct: fx.bufferPct });
    } catch (e) {
      this.logger.warn(`attach ${tcgplayerProductId}: precio no bajado ahora (lo trae el siguiente barrido): ${e instanceof Error ? e.message : String(e)}`);
    }
    // §ALTA-LIGA-2: un producto real nuevo en esta carta puede fusionar su versión manual (best-effort, idempotente).
    await this.manualMerge?.mergeForCardSafe(cardId);
    return this.versionsFor(cardId, actor.role);
  }
}

/** Candado consultivo del `attach` (clave propia; censo `test/lock-keys.census.spec.ts`). */
export const IDS_ATTACH_NAMESPACE = 116_000_116;
