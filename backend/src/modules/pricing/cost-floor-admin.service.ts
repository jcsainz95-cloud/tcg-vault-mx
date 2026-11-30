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
import { CostFloorConfig, parseSkuKey } from './cost-floor';
import { CostFloorService, lockCostFloorExclusive } from './cost-floor.service';
import { ListingPriceService } from './listing-price.service';
import { PricingService } from './pricing.service';

export const COST_FLOOR_PAGE_SIZE = 50;
export const COST_FLOOR_MIN_RELEASE_CENTS = 2500;
const RELEASED_ACTION = 'cost_floor.released';
const REVOKED_ACTION = 'cost_floor.release_revoked';
const BELOW_COST_LIST_CAP = 200;
const DISCOUNT_WINDOW_DAYS = 90;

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
  totals: { blocked: number; released: number; estLossTotalCents: number };
  mode: 'off' | 'shadow' | 'on';
  ownerBelowCost: { itemId: string; folio: string; priceCents: number; netCents: number; costNetCents: number }[];
  discountBelowCost: { orderItemId: string; orderId: string; paidCents: number; netCents: number; costNetCents: number }[];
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
    const [rows, blocked, released, lossRows] = await Promise.all([
      this.prisma.costFloorSku.findMany({ where, orderBy: [{ estLossPerPieceCents: 'desc' }, { skuKey: 'asc' }], skip: (page - 1) * COST_FLOOR_PAGE_SIZE, take: COST_FLOOR_PAGE_SIZE }),
      this.prisma.costFloorSku.count({ where: { status: 'blocked' } }),
      this.prisma.costFloorSku.count({ where: { status: 'released' } }),
      this.prisma.costFloorSku.findMany({ where: { status: 'blocked' }, select: { estLossPerPieceCents: true, piecesCount: true } }),
    ]);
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
    return {
      items,
      totals: {
        blocked,
        released,
        estLossTotalCents: lossRows.reduce((s, r) => s + Math.max(0, r.estLossPerPieceCents) * r.piecesCount, 0),
      },
      mode: cfg.mode,
      ownerBelowCost: await this.ownerBelowCost(cfg),
      discountBelowCost: await this.discountBelowCost(cfg),
    };
  }

  /** Piezas de plataforma con PRECIO DEL DUEÑO cuyo neto queda bajo su costo (informativo: el freno no las evalúa, §1). `P` por el cuerpo único. */
  private async ownerBelowCost(cfg: CostFloorConfig): Promise<CostFloorListDTO['ownerBelowCost']> {
    if (!this.listingPrices) return [];
    const dials = await this.settings.getIvaDials();
    const pieces = (await this.prisma.inventoryItem.findMany({
      where: { ownerType: 'platform', productType: 'raw', status: { in: ['in_stock', 'listed'] }, listPriceCents: { gt: 0 }, acquisitionCostCents: { gt: 0 } },
      include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
      orderBy: { id: 'asc' },
      take: 2000,
    })) as SaleItem[];
    const sales = await this.listingPrices.salesFor(pieces, dials);
    const out: CostFloorListDTO['ownerBelowCost'] = [];
    for (const p of pieces) {
      const costNet = p.acquisitionCostCents! - p.acquisitionCostIvaCents;
      const sale = sales.get(p.id);
      if (costNet <= 0 || !sale || sale.kind !== 'priced') continue;
      const price = sale.decision.unitPriceCents;
      const net = netOfSaleCents(price, cfg);
      if (net < costNet) out.push({ itemId: p.id, folio: p.folio, priceCents: price, netCents: net, costNetCents: costNet });
      if (out.length >= BELOW_COST_LIST_CAP) break;
    }
    return out;
  }

  /** Ventas pagadas con código de descuento (últimos 90 días) cuyo neto, con el descuento, quedó bajo el costo (P3: solo se reporta). */
  private async discountBelowCost(cfg: CostFloorConfig): Promise<CostFloorListDTO['discountBelowCost']> {
    const since = new Date(Date.now() - DISCOUNT_WINDOW_DAYS * DAY_MS);
    const lines = await this.prisma.orderItem.findMany({
      where: { unitDiscountCents: { gt: 0 }, order: { status: 'settled', createdAt: { gte: since } }, inventoryItem: { acquisitionCostCents: { gt: 0 } } },
      select: { id: true, orderId: true, unitPriceCents: true, unitDiscountCents: true, inventoryItem: { select: { acquisitionCostCents: true, acquisitionCostIvaCents: true } } },
      take: 2000,
      orderBy: { id: 'asc' },
    });
    const out: CostFloorListDTO['discountBelowCost'] = [];
    for (const l of lines) {
      const costNet = l.inventoryItem.acquisitionCostCents! - l.inventoryItem.acquisitionCostIvaCents;
      if (costNet <= 0) continue;
      const paid = l.unitPriceCents - l.unitDiscountCents;
      const net = netOfSaleCents(paid, cfg);
      if (net < costNet) out.push({ orderItemId: l.id, orderId: l.orderId, paidCents: paid, netCents: net, costNetCents: costNet });
      if (out.length >= BELOW_COST_LIST_CAP) break;
    }
    return out;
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
    if (!Number.isInteger(dto.priceCents) || dto.priceCents < COST_FLOOR_MIN_RELEASE_CENTS || dto.priceCents > MAX_LIST_PRICE_CENTS) {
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

  async revoke(skuKey: string, actor: { id: string; role: Role }): Promise<{ status: 'revoked' | 'not_released' }> {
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
    return { status: done ? 'revoked' : 'not_released' };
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
