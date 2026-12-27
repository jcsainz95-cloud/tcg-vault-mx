/**
 * §BOUNTY-SUGERENCIAS (API_CONTRACT_BOUNTY_SUGERENCIAS §1-§5) — qué bounties conviene crear. 💰 DINERO, ⛔ SOLO LECTURA: ni una
 * escritura ni un trabajo encolado. Lecturas en lote: el número de consultas propias no crece con el de filas.
 *
 * Sugerencia = variante suelta sin gradear en inglés sin sello, con SEÑAL (vendida en 90 días o pedida) y HUECO (< 2 piezas
 * propias a la venta). Fallas: si cae ventas o demanda se muestra la otra y se avisa; si caen ambas, o inventario, precios,
 * evidencia (en `on`), revisión de precios o bounties, la petición falla (⛔ nunca se sugiere sin saber precio y existencia).
 */
import { Injectable, Logger } from '@nestjs/common';
import { Finish, Prisma, VariantPriceOverride } from '@prisma/client';
import { isDefaultVersion, pieceVersionOf } from '../../common/card-version';
import { BUY_PREMIUM_FLOOR_POLICY } from '../../common/pricing-curve';
import { variantKey } from '../../common/variant-key';
import { PrismaService } from '../../prisma/prisma.service';
import { DemandCardSignal, DemandCardSignalsService } from '../demand/demand-card-signals.service';
import { suggestedBountyPriceCents } from './bounty-suggested-price';
import { withoutListingPriceEnqueue } from './listing-price.service';
import { PriceEvidenceService } from './price-evidence.service';
import { PriceReviewService } from './price-review.service';
import { PricingService } from './pricing.service';
import { composeVariantPricing } from './variant-pricing';

/** §1: ventana de ventas. */
export const SUGGESTION_SALES_WINDOW_DAYS = 90;
/** §1: hueco = menos de estas piezas propias a la venta. */
export const SUGGESTION_STOCK_TARGET = 2;
/** §2: «cuántas quieres conseguir». */
export const SUGGESTION_WANTED_QTY = 2;
/** §5: candidatas por fuente. */
export const SUGGESTION_CANDIDATES_PER_SOURCE = 200;

const DAY_MS = 86_400_000;
/**
 * `composeVariantPricing` pide la política del eje de VENTA y aquí solo se leen `market`, `buy` y `bounty`: se le pasa una
 * constante y ⛔ no se lee el dial de venta desde un camino de COMPRA (candado PF-11).
 */
const UNUSED_SALE_POLICY = BUY_PREMIUM_FLOOR_POLICY;
/** §1: acabado de una carta pedida sin ventas ni deseo: normal, holofoil, reverse holo y el resto. `Record` ⇒ un acabado nuevo no compila sin su lugar. */
const FINISH_RANK: Readonly<Record<Finish, number>> = { normal: 0, holofoil: 1, reverse_holo: 2, first_edition_holofoil: 3, first_edition: 4 };
const finishRank = (f: Finish) => FINISH_RANK[f];

export interface BountySuggestionRow {
  cardId: string;
  finish: Finish;
  name: string;
  number: string;
  setName: string;
  imageSmallUrl?: string;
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
  rows: BountySuggestionRow[];
}

interface Variant {
  cardId: string;
  finish: Finish;
}
/** §3: filtros opcionales e independientes. */
export interface BountySuggestionsFilter {
  cardId?: string;
  finish?: Finish;
}
interface Candidate extends Variant {
  soldPieces: number;
  wishlistCustomers: number;
  searchPeople: number;
}

const keyOf = (v: Variant) => `${v.cardId}|${v.finish}`;
const errorName = (e: unknown) => (e instanceof Error ? e.constructor.name : 'error');

@Injectable()
export class BountySuggestionsService {
  private readonly logger = new Logger(BountySuggestionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly demand: DemandCardSignalsService,
    private readonly evidence: PriceEvidenceService,
    private readonly review: PriceReviewService,
  ) {}

  /** §3: con `cardId`, ventas y demanda se leen SOLO de esa carta y sin topes; `finish` recorta las candidatas antes de preciar. */
  async list(now: Date, only: BountySuggestionsFilter = {}): Promise<BountySuggestionsResponse> {
    const sources: BountySuggestionsResponse['sources'] = { sales: 'ok', wishlist: 'ok', search: 'ok' };
    let sold = new Map<string, Variant & { pieces: number }>();
    try {
      sold = await this.readSales(now, only.cardId);
    } catch (e) {
      sources.sales = 'error';
      this.logger.warn(`bounty-suggestions: ventas ilegibles (${errorName(e)})`);
    }

    let demand = new Map<string, DemandCardSignal>();
    let searchWindowDays: number | null = null;
    try {
      // Lector LIGERO (sin reportes ni cotizaciones), y sin encolar precios del día al mirar la existencia (criterio 8).
      const limit = only.cardId === undefined ? SUGGESTION_CANDIDATES_PER_SOURCE : undefined;
      const signals = await withoutListingPriceEnqueue(() => this.demand.read(now, { cardId: only.cardId, limit }));
      sources.wishlist = signals.sources.wishlist;
      sources.search = signals.sources.search;
      searchWindowDays = signals.sources.search === 'ok' ? signals.searchWindowDays : null;
      demand = new Map(signals.cards.map((c) => [c.cardId, c]));
    } catch (e) {
      sources.wishlist = 'error';
      sources.search = 'error';
      this.logger.warn(`bounty-suggestions: demanda ilegible (${errorName(e)})`);
    }
    // Fallan ambas (ventas, y la demanda no trajo ninguna fuente legible) ⇒ error: una lista vacía mentiría.
    if (sources.sales === 'error' && sources.wishlist === 'error' && sources.search !== 'ok') {
      throw new Error('bounty-suggestions: ventas y demanda ilegibles');
    }

    const candidates = await this.candidatesOf(sold, demand);
    const { rows, skipped } = await this.price(only.finish === undefined ? candidates : candidates.filter((c) => c.finish === only.finish));
    return {
      generatedAt: now.toISOString(),
      salesWindowDays: SUGGESTION_SALES_WINDOW_DAYS,
      searchWindowDays,
      sources,
      skipped,
      rows,
    };
  }

  /**
   * §1 «Vendida»: renglones de pedidos liquidados en la ventana, `settled` o `chargeback` (`refunded` fuera). Idioma, sello y
   * patrón salen de lo CONGELADO en el renglón; acabado `OrderItem.finish ?? inventoryItem.finish`. Consulta propia.
   */
  private async readSales(now: Date, cardId?: string): Promise<Map<string, Variant & { pieces: number }>> {
    const since = new Date(now.getTime() - SUGGESTION_SALES_WINDOW_DAYS * DAY_MS);
    const lines = await this.prisma.orderItem.findMany({
      where: {
        order: { settledAt: { gte: since }, status: { in: ['settled', 'chargeback'] } },
        inventoryItem: { productType: 'raw', cardId },
        language: 'en',
        stampType: null,
        patternCode: null,
      },
      select: { finish: true, inventoryItem: { select: { cardId: true, finish: true, cardProductId: true } } },
    });
    const separate = await this.pricing.findSeparateProductIds(lines.map((l) => l.inventoryItem.cardProductId));
    const out = new Map<string, Variant & { pieces: number }>();
    for (const l of lines) {
      // Un producto aparte (promo, exclusivo de mazo) no es la variante de la carta: tiene su propio precio.
      if (l.inventoryItem.cardProductId != null && separate.has(l.inventoryItem.cardProductId)) continue;
      const v = { cardId: l.inventoryItem.cardId, finish: l.finish ?? l.inventoryItem.finish };
      const k = keyOf(v);
      const acc = out.get(k) ?? { ...v, pieces: 0 };
      acc.pieces += 1;
      out.set(k, acc);
    }
    return out;
  }

  /** §5: hasta 200 variantes más vendidas + las cartas pedidas, cada una colgada de UN acabado (§1). */
  private async candidatesOf(sold: Map<string, Variant & { pieces: number }>, demand: Map<string, DemandCardSignal>): Promise<Candidate[]> {
    const byPieces = (a: Variant & { pieces: number }, b: Variant & { pieces: number }) =>
      b.pieces - a.pieces || a.cardId.localeCompare(b.cardId) || finishRank(a.finish) - finishRank(b.finish);
    const ranked = [...sold.values()].sort(byPieces);
    const out = new Map<string, Candidate>();
    const put = (v: Variant): Candidate => {
      const k = keyOf(v);
      let c = out.get(k);
      if (!c) {
        c = { cardId: v.cardId, finish: v.finish, soldPieces: sold.get(k)?.pieces ?? 0, wishlistCustomers: 0, searchPeople: 0 };
        out.set(k, c);
      }
      return c;
    };
    // Con `cardId` las ventas son solo las de esa carta: el tope no llega a recortar nada.
    for (const v of ranked.slice(0, SUGGESTION_CANDIDATES_PER_SOURCE)) put(v);

    const mostSold = new Map<string, Finish>();
    for (const v of ranked) if (!mostSold.has(v.cardId)) mostSold.set(v.cardId, v.finish);
    const needFinish = [...demand].filter(([cardId, d]) => !mostSold.has(cardId) && d.wishlistFinish === null).map(([cardId]) => cardId);
    const cards = needFinish.length
      ? await this.prisma.card.findMany({ where: { id: { in: needFinish } }, select: { id: true, availableFinishes: true } })
      : [];
    const firstFinish = new Map(cards.map((c) => [c.id, [...c.availableFinishes].sort((a, b) => finishRank(a) - finishRank(b))[0]]));
    for (const [cardId, d] of demand) {
      const finish = mostSold.get(cardId) ?? d.wishlistFinish ?? firstFinish.get(cardId);
      if (!finish) continue;
      const c = put({ cardId, finish });
      c.wishlistCustomers = d.wishlist;
      c.searchPeople = d.searchPeople;
    }
    return [...out.values()];
  }

  /**
   * §1 «Hueco»: piezas propias `in_stock`/`listed` de la MISMA variante, idioma y versión. Lo apartado, vendido o de un cliente
   * no cuenta.
   */
  private async readOnHand(cardIds: string[]): Promise<Map<string, number>> {
    const groups = await this.prisma.inventoryItem.groupBy({
      by: ['cardId', 'finish', 'language', 'cardProductId'],
      where: { cardId: { in: cardIds }, productType: 'raw', ownerType: 'platform', status: { in: ['in_stock', 'listed'] } },
      _count: { _all: true },
    });
    const productIds = groups.map((g) => g.cardProductId);
    const stamps = await this.pricing.findStampedProducts(productIds);
    const separate = await this.pricing.findSeparateProductIds(productIds);
    const out = new Map<string, number>();
    for (const g of groups) {
      if (!isDefaultVersion(pieceVersionOf(g, stamps))) continue;
      if (g.cardProductId != null && separate.has(g.cardProductId)) continue;
      const k = keyOf(g);
      out.set(k, (out.get(k) ?? 0) + g._count._all);
    }
    return out;
  }

  private async price(candidates: Candidate[]): Promise<Pick<BountySuggestionsResponse, 'rows' | 'skipped'>> {
    const skipped = { noMarket: 0, ruleAboveMarket: 0, manualBuyPrice: 0 };
    const rows: BountySuggestionRow[] = [];
    if (candidates.length === 0) return { rows, skipped };

    const cardIds = [...new Set(candidates.map((c) => c.cardId))];
    const cards = new Map(
      (
        await this.prisma.card.findMany({
          where: { id: { in: cardIds } },
          select: { id: true, name: true, number: true, rarity: true, rarityCanonical: true, availableFinishes: true, imageSmallUrl: true, set: { select: { name: true } } },
        })
      ).map((c) => [c.id, c]),
    );
    const onHand = await this.readOnHand(cardIds);
    const keys = candidates.map((c) => ({ cardId: c.cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: c.finish }));
    const overrides = await this.pricing.getVariantOverridesBatch(keys);

    // Señal ya la traen; aquí el hueco, el acabado real y «ya es bounty» (sin contar: no son sugeribles).
    const open = candidates.filter((c) => {
      const card = cards.get(c.cardId);
      if (!card || !card.availableFinishes.includes(c.finish)) return false;
      if ((onHand.get(keyOf(c)) ?? 0) >= SUGGESTION_STOCK_TARGET) return false;
      const o = overrides.get(variantKey({ cardId: c.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: c.finish }));
      return !o?.bountyEnabled;
    });
    if (open.length === 0) return { rows, skipped };

    const openKeys = open.map((c) => ({ cardId: c.cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: c.finish }));
    const curve = await this.pricing.loadPricingCurve();
    const refs = await this.pricing.getReferencesBatch(openKeys);
    // Con un caso de revisión vigente el cotizador no paga nada («precio pendiente»): no se sugiere.
    const underReview = await this.review.vigenteCaseVariantKeySet(openKeys);
    // §2 «Precios con evidencia»: `null` fuera de `on`. ⛔ Sin `catch`: ilegible ⇒ falla la petición.
    const evidence = await this.evidence.readerForCards(open.map((c) => c.cardId));

    for (const c of open) {
      const card = cards.get(c.cardId)!;
      const key = variantKey({ cardId: c.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: c.finish });
      const existing = overrides.get(key) ?? null;
      if (existing?.buyOverrideCents != null) {
        skipped.manualBuyPrice += 1;
        continue;
      }
      const ref = refs.get(key) ?? null;
      const rarity = card.rarityCanonical ?? card.rarity;
      // T y M por el cuerpo de la consola (mismo mercado y misma curva que valida el alta, `variant-controls.service.ts`).
      const { market, buy } = composeVariantPricing(ref, curve, null, rarity, UNUSED_SALE_POLICY);
      const curveQuoteCents = buy.suggestedCents;
      const marketMxnCents = market.referenceMxnCents;
      if (marketMxnCents == null || curveQuoteCents == null || underReview.has(key) || evidence?.variant(c.cardId, c.finish)) {
        skipped.noMarket += 1;
        continue;
      }
      const price = suggestedBountyPriceCents(curveQuoteCents, marketMxnCents);
      if (price == null) {
        skipped.ruleAboveMarket += 1;
        continue;
      }
      const prior = existing?.bountyAcquiredQty ?? 0;
      // §2: la fila se compone con el bounty hipotético y solo sale si quedaría PAGANDO (candado de carta rara incluido).
      const bounty = composeVariantPricing(ref, curve, hypotheticalBounty(c, existing, price, prior), rarity, UNUSED_SALE_POLICY).bounty;
      if (!bounty?.effective || bounty.payoutCents == null) {
        skipped.noMarket += 1;
        continue;
      }
      rows.push({
        cardId: c.cardId,
        finish: c.finish,
        name: card.name,
        number: card.number,
        setName: card.set.name,
        ...(card.imageSmallUrl ? { imageSmallUrl: card.imageSmallUrl } : {}),
        soldPieces: c.soldPieces,
        onHandQty: onHand.get(keyOf(c)) ?? 0,
        wishlistCustomers: c.wishlistCustomers,
        searchPeople: c.searchPeople,
        marketCents: marketMxnCents,
        marketCapturedDate: market.capturedDate ?? null,
        curveQuoteCents,
        suggestedPriceCents: price,
        wantedQty: SUGGESTION_WANTED_QTY,
        priorAcquiredQty: prior,
      });
    }
    // §1 «Orden»: TODAS las sugeribles (la pantalla pinta de 20 en 20).
    rows.sort(
      (a, b) =>
        b.soldPieces - a.soldPieces ||
        b.wishlistCustomers + b.searchPeople - (a.wishlistCustomers + a.searchPeople) ||
        a.onHandQty - b.onHandQty ||
        b.marketCents - a.marketCents ||
        (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0),
    );
    return { rows, skipped };
  }
}

/** La fila `VariantPriceOverride` que dejaría el alta: la de hoy (o una vacía) con el bounty encendido. No se guarda. */
function hypotheticalBounty(v: Variant, existing: VariantPriceOverride | null, priceCents: number, priorAcquiredQty: number): VariantPriceOverride {
  const empty: Prisma.VariantPriceOverrideUncheckedCreateInput = { cardId: v.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: v.finish };
  return {
    ...(empty as VariantPriceOverride),
    sellOverrideCents: null,
    buyOverrideCents: null,
    ...existing,
    bountyEnabled: true,
    bountyPriceCents: priceCents,
    bountyTargetQty: priorAcquiredQty + SUGGESTION_WANTED_QTY,
    bountyAcquiredQty: priorAcquiredQty,
    bountyCompletedAt: null,
    bountyUnpublishedAt: null,
  };
}
