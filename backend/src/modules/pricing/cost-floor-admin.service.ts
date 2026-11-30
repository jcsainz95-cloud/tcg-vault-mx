/**
 * cost-floor-admin.service.ts — §PISO-COSTO F3 (API_CONTRACT_PISO_COSTO §4): lo que el dueño ve y hace con el freno: lista, simulación,
 * liberar con precio mínimo y revocar. Todo el dinero en centavos enteros y la aritmética es `money.ts` (`netOfSaleCents` & cía.): el panel
 * NO calcula nada (PC-20).
 */
import { Injectable, Optional } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { BusinessException } from '../../common/business.exception';
import { breakevenPriceCents, marginOfCents, netOfSaleCents, SEALED_SALE_PRICE_INCLUDE, suggestedPriceCents } from '../../common/money';
import type { SaleItem } from './sale-decision.service';
import { MAX_LIST_PRICE_CENTS } from '../inventory/dto/inventory.dto';
import { CostFloorConfig, parseSkuKey, skuKeyOfItem } from './cost-floor';
import { pieceDisplayIdentityOf } from '../../common/piece-display-identity';
import { costSkuKeyOf, skuCostStats } from '../inventory/cost-capture';
import { CostFloorService, lockCostFloorExclusive } from './cost-floor.service';
import { ListingPriceService } from './listing-price.service';
import { PricingService } from './pricing.service';

export const COST_FLOOR_PAGE_SIZE = 50;
export const COST_FLOOR_MIN_RELEASE_CENTS = 2500;
const RELEASED_ACTION = 'cost_floor.released';
const REVOKED_ACTION = 'cost_floor.release_revoked';
const BELOW_COST_LIST_CAP = 200;
const DISCOUNT_WINDOW_DAYS = 30;
const OWNER_SCAN_CHUNK = 500;

export interface CostFloorSkuDTO {
  skuKey: string;
  card: { id: string; name: string; setName: string | null; imageUrl: string | null };
  finish: string;
  language: string;
  ligaLabel?: string;
  piecesCount: number;
  avgCostNetCents: number;
  minCostCents: number;
  maxCostCents: number;
  zeroCostPieces: number;
  marketPriceCents: number;
  marketNetCents: number;
  estLossPerPieceCents: number;
  estLossTotalCents: number;
  breakevenCents: number;
  suggestedPriceCents: number;
  status: 'blocked' | 'released';
  minPriceCents?: number;
  belowCost?: boolean;
  expiresInDays?: number;
  blockedSince: string;
  suspect: boolean;
}

export interface CostFloorListDTO {
  items: CostFloorSkuDTO[];
  /** `ownerBelowCostCount`/`discountBelowCostCount` solo en `page=1` (PC-30). */
  totals: { blocked: number; released: number; estLossTotalCents: number; ownerBelowCostCount?: number; discountBelowCostCount?: number };
  mode: 'off' | 'shadow' | 'on';
  page: number;
  pageSize: number;
  total: number;
  /** Solo en `page=1` (informativo, sin acciones). */
  ownerBelowCost?: OwnerBelowCostDTO[];
  discountBelowCost?: DiscountBelowCostDTO[];
}

export interface OwnerBelowCostDTO {
  pieceId: string;
  skuKey: string;
  cardName: string;
  priceCents: number;
  source: 'piece' | 'override' | 'bounty';
  avgCostNetCents: number;
  netCents: number;
  lossCents: number;
}

export interface DiscountBelowCostDTO {
  orderId: string;
  code: string | null;
  skuKey: string;
  cardName: string;
  paidCents: number;
  netCents: number;
  costCents: number;
  lossCents: number;
  at: string;
}

export interface CostFloorReleaseResultDTO {
  status: 'released';
  minPriceCents: number;
  belowCost: boolean;
  estLossPerPieceCents: number;
  marginCents: number;
  marginBps: number;
}

export interface CostFloorSimulateDTO {
  avgCostNetCents: number;
  piecesCount: number;
  marketPriceCents: number;
  breakevenCents: number;
  suggestedPriceCents: number;
  suggestMarginBps: number;
  at: { priceCents: number; netCents: number; marginCents: number; marginBps: number; positive: boolean };
}

const DAY_MS = 86_400_000;

/** `Ps` (§1): el menor peso con margen ≥ `suggest`; si el mercado `Pm` YA da ese margen, `max(Ps, Pm)` (nunca se sugiere bajar de lo que ya se vende). */
export function suggestedFor(costCents: number, pmCents: number, cfg: CostFloorConfig): number {
  const ps = suggestedPriceCents(costCents, cfg.suggestMarginBps, cfg);
  return marginOfCents(pmCents, costCents, cfg).marginBps >= cfg.suggestMarginBps ? Math.max(ps, pmCents) : ps;
}

@Injectable()
export class CostFloorAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly floor: CostFloorService,
    private readonly pricing: PricingService,
    @Optional() private readonly listingPrices?: ListingPriceService,
  ) {}

  async list(status: 'blocked' | 'released' | 'all', page: number): Promise<CostFloorListDTO> {
    const cfg = await this.floor.config();
    const where: Prisma.CostFloorSkuWhereInput = status === 'all' ? {} : { status };
    // Orden §4: `estLossTotalCents` desc, `skuKey` asc. El total es `pérdida por pieza × piezas` de la última evaluación (columnas propias): se ordena en memoria
    // (miles de SKU como mucho, 3 columnas) y solo la página pedida carga tarjetas y costos en vivo.
    const [sortRows, blocked, released] = await Promise.all([
      this.prisma.costFloorSku.findMany({ where, select: { skuKey: true, estLossPerPieceCents: true, piecesCount: true } }),
      this.prisma.costFloorSku.count({ where: { status: 'blocked' } }),
      this.prisma.costFloorSku.count({ where: { status: 'released' } }),
    ]);
    const lossOf = (r: { estLossPerPieceCents: number; piecesCount: number }) => Math.max(0, r.estLossPerPieceCents) * r.piecesCount;
    sortRows.sort((x, y) => lossOf(y) - lossOf(x) || (x.skuKey < y.skuKey ? -1 : x.skuKey > y.skuKey ? 1 : 0));
    const pageKeys = sortRows.slice((page - 1) * COST_FLOOR_PAGE_SIZE, page * COST_FLOOR_PAGE_SIZE).map((r) => r.skuKey);
    const byKey = new Map((await this.prisma.costFloorSku.findMany({ where: { skuKey: { in: pageKeys } } })).map((r) => [r.skuKey, r]));
    const rows = pageKeys.flatMap((k) => (byKey.has(k) ? [byKey.get(k)!] : []));
    const estLossAll = await this.prisma.costFloorSku.findMany({ where: { status: 'blocked' }, select: { estLossPerPieceCents: true, piecesCount: true } });
    const keys = rows.map((r) => r.skuKey);
    const stats = await this.floor.statsFor(keys);
    const parsed = rows.map((r) => ({ r, p: parseSkuKey(r.skuKey) }));
    const cardIds = [...new Set(parsed.flatMap((x) => (x.p ? [x.p.cardId] : [])))];
    const cards = cardIds.length ? await this.prisma.card.findMany({ where: { id: { in: cardIds } }, include: { set: true } }) : [];
    const cardOf = new Map(cards.map((c) => [c.id, c]));
    const stamps = await this.pricing.findStampedProducts(parsed.map((x) => x.p?.cardProductId));
    const now = Date.now();
    const items: CostFloorSkuDTO[] = [];
    for (const { r, p } of parsed) {
      if (!p) continue;
      const card = cardOf.get(p.cardId);
      const st = stats.get(r.skuKey);
      const live = st != null && st.avgCostNetCents != null;
      const c = live ? st.avgCostNetCents! : r.avgCostNetCents;
      const label = p.cardProductId != null ? stamps.get(p.cardProductId)?.label : null;
      items.push({
        skuKey: r.skuKey,
        card: { id: p.cardId, name: card?.name ?? p.cardId, setName: card?.set?.name ?? null, imageUrl: card?.imageSmallUrl ?? null },
        finish: p.finish,
        language: p.language,
        ...(label ? { ligaLabel: label } : {}),
        piecesCount: live ? st.piecesCount : 0,
        avgCostNetCents: c,
        minCostCents: live ? st.minCostCents! : r.minCostCents,
        maxCostCents: live ? st.maxCostCents! : r.maxCostCents,
        zeroCostPieces: st ? st.zeroCostPieces : r.zeroCostPieces,
        marketPriceCents: r.marketPriceCents,
        marketNetCents: r.marketNetCents,
        estLossPerPieceCents: r.estLossPerPieceCents,
        estLossTotalCents: Math.max(0, r.estLossPerPieceCents) * (live ? st.piecesCount : 0),
        breakevenCents: breakevenPriceCents(c, cfg),
        suggestedPriceCents: suggestedFor(c, r.marketPriceCents, cfg),
        status: r.status,
        ...(r.status === 'released' && r.minPriceCents != null ? { minPriceCents: r.minPriceCents, belowCost: r.belowCost } : {}),
        ...(!live ? { expiresInDays: Math.max(0, Math.ceil((r.lastStockAt.getTime() + 90 * DAY_MS - now) / DAY_MS)) } : {}),
        blockedSince: r.blockedSince.toISOString(),
        // Dato dudoso: un costo promedio de más de 3 veces el precio de mercado casi siempre es un costo mal capturado.
        suspect: c > 3 * r.marketPriceCents || (st ? st.zeroCostPieces > 0 : false),
      });
    }
    const out: CostFloorListDTO = {
      items,
      totals: { blocked, released, estLossTotalCents: estLossAll.reduce((acc, r) => acc + lossOf(r), 0) },
      mode: cfg.mode,
      page,
      pageSize: COST_FLOOR_PAGE_SIZE,
      total: sortRows.length,
    };
    if (page === 1) {
      const owner = await this.ownerBelowCost(cfg);
      const disc = await this.discountBelowCost(cfg);
      out.ownerBelowCost = owner.items;
      out.discountBelowCost = disc.items;
      out.totals.ownerBelowCostCount = owner.count;
      out.totals.discountBelowCostCount = disc.count;
    }
    return out;
  }

  /**
   * Piezas de plataforma con PRECIO DEL DUEÑO (pieza, override, bounty) cuyo neto queda bajo el costo promedio de su SKU (informativo: el freno no las
   * evalúa, §1/PC-26). `P` por el cuerpo único (`salesFor`). `count` es el conteo real; `items` los 200 de mayor pérdida.
   */
  private async ownerBelowCost(cfg: CostFloorConfig): Promise<{ items: OwnerBelowCostDTO[]; count: number }> {
    if (!this.listingPrices) return { items: [], count: 0 };
    const dials = await this.settings.getIvaDials();
    const all: OwnerBelowCostDTO[] = [];
    const statsBySku = new Map<string, ReturnType<typeof skuCostStats>>();
    let cursor: string | undefined;
    for (;;) {
      const pieces = (await this.prisma.inventoryItem.findMany({
        where: { ownerType: 'platform', productType: 'raw', status: { in: ['in_stock', 'listed'] } },
        include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
        orderBy: { id: 'asc' },
        take: OWNER_SCAN_CHUNK,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      })) as SaleItem[];
      if (pieces.length === 0) break;
      cursor = pieces[pieces.length - 1].id;
      // Promedio del SKU con TODAS sus piezas: se necesitan todas las del SKU, no solo las de este lote.
      const keys = [...new Set(pieces.flatMap((p) => { const k = skuKeyOfItem(p); return k && !statsBySku.has(k) ? [k] : []; }))];
      for (const [k, v] of await this.floor.statsFor(keys)) statsBySku.set(k, v);
      const sales = await this.listingPrices.salesFor(pieces, dials);
      for (const p of pieces) {
        const key = skuKeyOfItem(p);
        const c = key ? statsBySku.get(key)?.avgCostNetCents : null;
        const sale = sales.get(p.id);
        if (!key || c == null || !sale || sale.kind !== 'priced') continue;
        const d = sale.decision;
        const source: OwnerBelowCostDTO['source'] | null =
          p.listPriceCents != null && p.listPriceCents > 0 ? 'piece'
          : d.priceBasis === 'bounty' ? 'bounty'
          : d.priceBasis === 'override' && d.fixedDisplayCents == null ? 'override' // `override` + `fixedDisplay` en raw es un mínimo liberado, no del dueño
          : null;
        if (!source) continue;
        const net = netOfSaleCents(d.unitPriceCents, cfg);
        if (net >= c) continue;
        all.push({ pieceId: p.id, skuKey: key, cardName: pieceDisplayIdentityOf({ productType: p.productType, card: p.card, sealedProductId: p.sealedProductId, sealedProductName: p.sealedProductName, sealedImageUrl: p.sealedImageUrl }).name || p.cardId, priceCents: d.unitPriceCents, source, avgCostNetCents: c, netCents: net, lossCents: c - net });
      }
      if (pieces.length < OWNER_SCAN_CHUNK) break;
    }
    all.sort((x, y) => y.lossCents - x.lossCents || (x.pieceId < y.pieceId ? -1 : 1));
    return { items: all.slice(0, BELOW_COST_LIST_CAP), count: all.length };
  }

  /** Ventas pagadas con código de descuento (últimos 30 días) cuyo neto, con el descuento, quedó bajo el costo de la pieza (P3: solo se reporta). `unitPriceCents` YA es lo cobrado. */
  private async discountBelowCost(cfg: CostFloorConfig): Promise<{ items: DiscountBelowCostDTO[]; count: number }> {
    const since = new Date(Date.now() - DISCOUNT_WINDOW_DAYS * DAY_MS);
    const lines = await this.prisma.orderItem.findMany({
      where: { unitDiscountCents: { gt: 0 }, order: { status: 'settled', createdAt: { gte: since } }, inventoryItem: { acquisitionCostCents: { gt: 0 } } },
      select: {
        id: true,
        orderId: true,
        unitPriceCents: true,
        cardSnapshot: true,
        order: { select: { createdAt: true, settledAt: true, discountRedemption: { select: { code: { select: { code: true } } } } } },
        inventoryItem: { select: { cardId: true, finish: true, language: true, cardProductId: true, acquisitionCostCents: true, acquisitionCostIvaCents: true } },
      },
      orderBy: { id: 'asc' },
    });
    const all: DiscountBelowCostDTO[] = [];
    for (const l of lines) {
      const costNet = l.inventoryItem.acquisitionCostCents! - l.inventoryItem.acquisitionCostIvaCents;
      if (costNet <= 0) continue;
      const paid = l.unitPriceCents;
      const net = netOfSaleCents(paid, cfg);
      if (net >= costNet) continue;
      const snap = l.cardSnapshot as { name?: unknown } | null;
      all.push({
        orderId: l.orderId,
        code: l.order.discountRedemption?.code.code ?? null,
        skuKey: costSkuKeyOf(l.inventoryItem),
        cardName: typeof snap?.name === 'string' ? snap.name : l.inventoryItem.cardId,
        paidCents: paid,
        netCents: net,
        costCents: costNet,
        lossCents: costNet - net,
        at: (l.order.settledAt ?? l.order.createdAt).toISOString(),
      });
    }
    all.sort((x, y) => y.lossCents - x.lossCents || (x.orderId < y.orderId ? -1 : 1));
    return { items: all.slice(0, BELOW_COST_LIST_CAP), count: all.length };
  }

  async simulate(skuKey: string, priceCents: number): Promise<CostFloorSimulateDTO> {
    this.assertSkuKey(skuKey);
    if (!Number.isInteger(priceCents) || priceCents < 1 || priceCents > MAX_LIST_PRICE_CENTS) {
      throw BusinessException.validation('COST_FLOOR_PRICE_INVALID', 'priceCents out of range', { min: COST_FLOOR_MIN_RELEASE_CENTS, max: MAX_LIST_PRICE_CENTS });
    }
    const cfg = await this.floor.config();
    const row = await this.prisma.costFloorSku.findUnique({ where: { skuKey } });
    if (!row) throw BusinessException.conflict('COST_FLOOR_NOT_BLOCKED', 'The SKU is not blocked', { skuKey });
    const st = (await this.floor.statsFor([skuKey])).get(skuKey);
    const c = st?.avgCostNetCents ?? row.avgCostNetCents;
    const m = marginOfCents(priceCents, c, cfg);
    return {
      avgCostNetCents: c,
      piecesCount: st?.piecesCount ?? 0,
      marketPriceCents: row.marketPriceCents,
      breakevenCents: breakevenPriceCents(c, cfg),
      suggestedPriceCents: suggestedFor(c, row.marketPriceCents, cfg),
      suggestMarginBps: cfg.suggestMarginBps,
      at: { priceCents, netCents: m.netCents, marginCents: m.marginCents, marginBps: m.marginBps, positive: m.marginCents >= 0 },
    };
  }

  async release(
    skuKey: string,
    dto: { priceCents: number; confirmLoss?: boolean; idempotencyKey: string },
    actor: { id: string; role: Role },
  ): Promise<CostFloorReleaseResultDTO> {
    this.assertSkuKey(skuKey);
    // PC-28: pesos enteros (múltiplo de 100), como el sugerido y todo precio de lista.
    if (!Number.isInteger(dto.priceCents) || dto.priceCents % 100 !== 0 || dto.priceCents < COST_FLOOR_MIN_RELEASE_CENTS || dto.priceCents > MAX_LIST_PRICE_CENTS) {
      throw BusinessException.validation('COST_FLOOR_PRICE_INVALID', 'priceCents out of range', { min: COST_FLOOR_MIN_RELEASE_CENTS, max: MAX_LIST_PRICE_CENTS });
    }
    const cfg = await this.floor.config();
    const out = await this.prisma.$transaction(async (tx) => {
      await lockCostFloorExclusive(tx, skuKey);
      const prior = await tx.auditLog.findFirst({
        where: { action: RELEASED_ACTION, entityType: 'CostFloorSku', entityId: skuKey, after: { path: ['idempotencyKey'], equals: dto.idempotencyKey } },
        orderBy: { createdAt: 'asc' },
      });
      if (prior) {
        const a = prior.after as unknown as { priceCents: number; confirmLoss: boolean; result: CostFloorReleaseResultDTO };
        if (a.priceCents !== dto.priceCents || a.confirmLoss !== (dto.confirmLoss === true)) {
          throw BusinessException.conflict('CONFLICT', 'The idempotencyKey was already used with a different body');
        }
        const r = a.result;
        return { replay: true as const, body: { status: 'released' as const, minPriceCents: r.minPriceCents, belowCost: r.belowCost, estLossPerPieceCents: r.estLossPerPieceCents, marginCents: r.marginCents, marginBps: r.marginBps } };
      }
      const row = await tx.costFloorSku.findUnique({ where: { skuKey } });
      if (!row) throw BusinessException.conflict('COST_FLOOR_NOT_BLOCKED', 'The SKU is not blocked', { skuKey });
      const st = (await this.floor.statsFor([skuKey], tx)).get(skuKey);
      const c = st?.avgCostNetCents ?? row.avgCostNetCents;
      const m = marginOfCents(dto.priceCents, c, cfg);
      const loss = m.marginCents < 0;
      if (loss && dto.confirmLoss !== true) {
        throw BusinessException.validation('COST_FLOOR_LOSS_UNCONFIRMED', 'The price sells below cost; confirmLoss is required', {
          estLossPerPieceCents: c - m.netCents,
          netCents: m.netCents,
          avgCostNetCents: c,
        });
      }
      const now = new Date();
      await tx.costFloorSku.update({
        where: { skuKey },
        data: { status: 'released', minPriceCents: dto.priceCents, belowCost: loss, releasedBy: actor.id, releasedAt: now, evaluatedAt: now },
      });
      const body: CostFloorReleaseResultDTO = {
        status: 'released',
        minPriceCents: dto.priceCents,
        belowCost: loss,
        estLossPerPieceCents: c - m.netCents,
        marginCents: m.marginCents,
        marginBps: m.marginBps,
      };
      await this.audit.log(
        {
          actorUserId: actor.id,
          actorRole: actor.role,
          action: RELEASED_ACTION,
          entityType: 'CostFloorSku',
          entityId: skuKey,
          before: { status: row.status, minPriceCents: row.minPriceCents },
          after: { idempotencyKey: dto.idempotencyKey, priceCents: dto.priceCents, confirmLoss: dto.confirmLoss === true, avgCostNetCents: c, marketPriceCents: row.marketPriceCents, minPriceCents: dto.priceCents, result: body },
        },
        tx,
      );
      return { replay: false as const, body };
    });
    if (!out.replay) await this.reprice(skuKey);
    return out.body;
  }

  /** Idempotente (PC-28): sobre un SKU no `released` es 200 con su estado actual y sin cambio. */
  async revoke(skuKey: string, actor: { id: string; role: Role }): Promise<{ status: 'blocked' | 'normal' }> {
    this.assertSkuKey(skuKey);
    const done = await this.prisma.$transaction(async (tx) => {
      await lockCostFloorExclusive(tx, skuKey);
      const row = await tx.costFloorSku.findUnique({ where: { skuKey } });
      if (!row || row.status !== 'released') return false;
      await tx.costFloorSku.delete({ where: { skuKey } });
      await this.audit.log(
        { actorUserId: actor.id, actorRole: actor.role, action: REVOKED_ACTION, entityType: 'CostFloorSku', entityId: skuKey, before: { status: row.status, minPriceCents: row.minPriceCents, avgCostNetCents: row.avgCostNetCents, marketPriceCents: row.marketPriceCents } },
        tx,
      );
      return true;
    });
    // Reevalúa en el acto: la fila ya no existe ⇒ el SKU vuelve a normal o a `blocked` según costo y mercado.
    if (done) await this.reprice(skuKey);
    const now = await this.prisma.costFloorSku.findUnique({ where: { skuKey }, select: { status: true } });
    return { status: now?.status === 'blocked' ? 'blocked' : 'normal' };
  }

  /** Reprecia las piezas del SKU YA (misma corrida `cost_change` del job de precios): el cambio se ve sin esperar. */
  private async reprice(skuKey: string): Promise<void> {
    const p = parseSkuKey(skuKey);
    if (!p || !this.listingPrices) return;
    const pieces = await this.prisma.inventoryItem.findMany({
      where: { ownerType: 'platform', productType: 'raw', status: { in: ['in_stock', 'listed'] }, cardId: p.cardId, finish: p.finish as never, language: p.language as never, cardProductId: p.cardProductId },
      select: { id: true },
    });
    if (pieces.length > 0) await this.listingPrices.run('cost_change', pieces.map((x) => x.id)).catch(() => undefined);
  }

  private assertSkuKey(skuKey: string): void {
    if (!parseSkuKey(skuKey)) throw BusinessException.validation('VALIDATION_ERROR', 'invalid skuKey', { field: 'skuKey' });
  }
}
