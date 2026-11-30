/**
 * master-set-cost-view.ts — §COSTO-EN-MASTERSET (API_CONTRACT_MOTOR_PRECIO §MS): `costView` por variante del master set del panel.
 *
 * SOLO lectura y SOLO para `super_admin` en scope `platform` (el llamador decide; aquí no hay rol). Nada de fórmulas propias:
 *  - precio de venta = `ListingPriceService.salesFor` (la puerta única; la misma de catálogo y carrito),
 *  - costo = `skuCostStats` (§1 de PISO_COSTO: PC-3/PC-4/PC-4b), el mismo que usan el freno y la lista de frenadas,
 *  - neto y margen = `netOfSaleCents` / `marginOfCents` (`money.ts`), la MISMA función que `simulate` y el M7.
 * Sin N+1: una lectura de existencias, una de `salesFor` (lote), una de `CostFloorSku`, una de `CostFloorPiece` y una de ligas por petición.
 */
import { PriceBasis } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { marginOfCents, netOfSaleCents, SEALED_SALE_PRICE_INCLUDE } from '../../common/money';
import { ListingPriceService } from '../pricing/listing-price.service';
import { PricingService } from '../pricing/pricing.service';
import { CostFloorService } from '../pricing/cost-floor.service';
import { isOwnerPriceDecision, parseSkuKey, skuKeyOfItem } from '../pricing/cost-floor';
import type { SaleItem } from '../pricing/sale-decision.service';
import { skuCostStats } from './cost-capture';

export interface SkuCostDTO {
  skuKey: string;
  language?: string;
  ligaLabel?: string;
  piecesCount: number;
  zeroCostPieces: number;
  avgCostNetCents: number | null;
  minCostCents: number | null;
  maxCostCents: number | null;
  displayPriceCents: number | null;
  saleBasis: PriceBasis;
  refPriceCents: number | null;
  netSaleCents: number | null;
  marginCents: number | null;
  marginBps: number | null;
  ownPricedPieces: number;
  costFloor: { status: 'blocked' | 'released'; minPriceCents?: number; heldPieces: number; mode: 'shadow' | 'on' } | null;
  suspect: boolean;
}

export interface VariantCostViewDTO {
  skus: SkuCostDTO[];
  worstMarginBps: number | null;
}

export interface CostViewDeps {
  prisma: PrismaService;
  pricing: PricingService;
  listingPrices: ListingPriceService;
  settings: SettingsService;
  costFloor: CostFloorService;
}

/** `costView` de cada variante `(cardId, finish)`; clave `cardId|finish`. Una variante sin existencias raw de plataforma ⇒ `skus: []`. */
export async function buildCostViews(deps: CostViewDeps, variants: readonly { cardId: string; finish: string }[]): Promise<Map<string, VariantCostViewDTO>> {
  const out = new Map<string, VariantCostViewDTO>();
  for (const v of variants) out.set(`${v.cardId}|${v.finish}`, { skus: [], worstMarginBps: null });
  const cardIds = [...new Set(variants.map((v) => v.cardId))];
  if (cardIds.length === 0) return out;

  const stock = (await deps.prisma.inventoryItem.findMany({
    where: { ownerType: 'platform', productType: 'raw', status: { in: ['in_stock', 'listed'] }, cardId: { in: cardIds } },
    include: { card: true, ...SEALED_SALE_PRICE_INCLUDE },
  })) as SaleItem[];
  const bySku = new Map<string, SaleItem[]>();
  for (const it of stock) {
    const k = skuKeyOfItem(it);
    if (k == null) continue;
    const arr = bySku.get(k);
    if (arr) arr.push(it);
    else bySku.set(k, [it]);
  }
  if (bySku.size === 0) return out;
  const keys = [...bySku.keys()];
  const listed = stock.filter((i) => i.status === 'listed');
  const [cfg, dials, skuRows, pieceRows] = await Promise.all([
    deps.costFloor.config(),
    deps.settings.getIvaDials(),
    deps.prisma.costFloorSku.findMany({ where: { skuKey: { in: keys } }, select: { skuKey: true, status: true, minPriceCents: true, marketPriceCents: true } }),
    deps.prisma.costFloorPiece.findMany({ where: { skuKey: { in: keys } }, select: { pieceId: true, skuKey: true } }),
  ]);
  const sales = listed.length > 0 ? await deps.listingPrices.salesFor(listed, dials, { readOnly: true }) : new Map();
  const stamps = await deps.pricing.findStampedProducts(keys.map((k) => parseSkuKey(k)?.cardProductId));
  const rowOf = new Map(skuRows.map((r) => [r.skuKey, r]));
  const rowPieces = new Map<string, Set<string>>();
  for (const r of pieceRows) rowPieces.set(r.skuKey, (rowPieces.get(r.skuKey) ?? new Set()).add(r.pieceId));

  for (const key of keys.sort()) {
    const p = parseSkuKey(key);
    if (!p) continue;
    const items = bySku.get(key)!;
    const stats = skuCostStats(items);
    const c = stats.avgCostNetCents;
    let salePrice: number | null = null;
    let basis: PriceBasis = 'pending';
    let held = 0;
    const own = new Set<string>(rowPieces.get(key) ?? []);
    for (const it of items) {
      const s = sales.get(it.id);
      if (!s) continue;
      if (s.kind === 'held') held += 1;
      if (s.kind !== 'priced') continue;
      if (isOwnerPriceDecision(s.decision)) {
        own.add(it.id);
        continue;
      }
      if (salePrice == null || s.decision.unitPriceCents < salePrice) {
        salePrice = s.decision.unitPriceCents;
        basis = s.decision.priceBasis;
      }
    }
    const row = rowOf.get(key);
    // SKU frenado (`blocked`): no hay precio de venta; el margen se calcula a precio de mercado para ver cuánto perdería.
    const ref = salePrice ?? (row?.status === 'blocked' ? row.marketPriceCents : null);
    const net = ref != null ? netOfSaleCents(ref, cfg) : null;
    const m = ref != null && c != null ? marginOfCents(ref, c, cfg) : null;
    const pm = row?.marketPriceCents ?? salePrice;
    const label = p.cardProductId != null ? stamps.get(p.cardProductId)?.label : null;
    const dto: SkuCostDTO = {
      skuKey: key,
      language: p.language,
      ...(label ? { ligaLabel: label } : {}),
      piecesCount: stats.piecesCount,
      zeroCostPieces: stats.zeroCostPieces,
      avgCostNetCents: c,
      minCostCents: stats.minCostCents,
      maxCostCents: stats.maxCostCents,
      displayPriceCents: salePrice,
      saleBasis: basis,
      refPriceCents: ref,
      netSaleCents: net,
      marginCents: m ? m.marginCents : null,
      marginBps: m ? m.marginBps : null,
      ownPricedPieces: own.size,
      costFloor:
        row && cfg.mode !== 'off'
          ? { status: row.status, ...(row.status === 'released' && row.minPriceCents != null ? { minPriceCents: row.minPriceCents } : {}), heldPieces: held, mode: cfg.mode }
          : null,
      suspect: stats.zeroCostPieces > 0 || (c != null && pm != null && c > 3 * pm),
    };
    const view = out.get(`${p.cardId}|${p.finish}`);
    if (!view) continue;
    view.skus.push(dto);
    if (dto.marginBps != null) view.worstMarginBps = view.worstMarginBps == null ? dto.marginBps : Math.min(view.worstMarginBps, dto.marginBps);
  }
  return out;
}
