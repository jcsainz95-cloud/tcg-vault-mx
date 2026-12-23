/**
 * cost-floor-admin.service.ts — §PISO-COSTO F3 (API_CONTRACT_PISO_COSTO §4): lo que el dueño ve y hace con el freno: lista, simulación,
 * liberar con precio mínimo y revocar. Todo el dinero en centavos enteros y la aritmética es `money.ts` (`netOfSaleCents` & cía.): el panel
 * NO calcula nada (PC-20).
 */
import { createHash } from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { BusinessException } from '../../common/business.exception';
import { breakevenPriceCents, clampCents, IvaDials, marginOfCents, netOfSaleCents, ownPieceDisplayCents, SEALED_SALE_PRICE_INCLUDE, suggestedPriceCents } from '../../common/money';
import type { SaleItem } from './sale-decision.service';
import { MAX_LIST_PRICE_CENTS } from '../inventory/dto/inventory.dto';
import { CostFloorConfig, ownerPieceVerdict, parseSkuKey } from './cost-floor';
import { pieceDisplayIdentityOf } from '../../common/piece-display-identity';
import { costSkuKeyOf } from '../inventory/cost-capture';
import { CostFloorService, lockCostFloorExclusive } from './cost-floor.service';
import { ListingPriceService } from './listing-price.service';
import { PricingService } from './pricing.service';

export const COST_FLOOR_PAGE_SIZE = 50;
export const COST_FLOOR_MIN_RELEASE_CENTS = 2500;
const RELEASED_ACTION = 'cost_floor.released';
const REVOKED_ACTION = 'cost_floor.release_revoked';
const PIECE_RELEASED_ACTION = 'cost_floor.piece_released';
const PIECE_REVOKED_ACTION = 'cost_floor.piece_release_revoked';
const BELOW_COST_LIST_CAP = 200;
const DISCOUNT_WINDOW_DAYS = 30;

interface CostFloorItemBase {
  /** `skuKey` (kind sku) o `pieceId` (kind piece): la acción del panel va por `kind` (`skus/:skuKey/…` o `pieces/:pieceId/…`). */
  id: string;
  skuKey: string;
  card: { id: string; name: string; setName: string | null; imageUrl: string | null };
  finish: string;
  language: string;
  ligaLabel?: string;
  avgCostNetCents: number;
  /** `null` (nunca 0) cuando no hay mercado exhibible: el front pinta «—» y la fila va al final. */
  marketPriceCents: number | null;
  marketNetCents: number | null;
  estLossPerPieceCents: number;
  estLossTotalCents: number;
  /** En pieza, `blocked` = `held`. */
  status: 'blocked' | 'released';
  /** Mínimo VIGENTE (SKU released: el suyo en vivo; pieza: ver `CostFloorPieceDTO`). */
  minPriceCents?: number | null;
  belowCost?: boolean;
}

export interface CostFloorSkuDTO extends CostFloorItemBase {
  kind: 'sku';
  piecesCount: number;
  minCostCents: number;
  maxCostCents: number;
  zeroCostPieces: number;
  breakevenCents: number;
  suggestedPriceCents: number;
  expiresInDays?: number;
  blockedSince: string;
  suspect: boolean;
}

export interface CostFloorPieceDTO extends CostFloorItemBase {
  kind: 'piece';
  source: 'piece' | 'override' | 'bounty';
  ownPriceCents: number;
  netCents: number;
  /** Estado del SKU de la pieza (PC-32): con `released` el modal solo muestra el mínimo y NO pide precio. */
  skuStatus: 'normal' | 'blocked' | 'released';
  /** Mínimo VIGENTE (el del SKU si está `released`; si no el de respaldo de la pieza liberada; si no `null`) y de dónde sale (PC-32). */
  minPriceCents: number | null;
  minSource: 'sku' | 'own' | null;
}

export interface CostFloorListDTO {
  items: (CostFloorSkuDTO | CostFloorPieceDTO)[];
  totals: { blocked: number; released: number; blockedPieces: number; releasedPieces: number; estLossTotalCents: number; discountBelowCostCount?: number };
  mode: 'off' | 'shadow' | 'on';
  page: number;
  pageSize: number;
  total: number;
  /** Solo en `page=1` (informativo, sin acciones). */
  discountBelowCost?: DiscountBelowCostDTO[];
}

/** Un grupo de la agregación de `shadow`: piezas de un SKU con el mismo precio del dueño. */
interface ShadowGroupRow {
  cardId: string;
  finish: string;
  language: string;
  cardProductId: number | null;
  c: number;
  source: 'piece' | 'override';
  price: number;
  ids: string[];
}

/** `GET /admin/cost-floor/count` (PC-37). */
export interface CostFloorCountDTO {
  mode: 'off' | 'shadow' | 'on';
  blocked: number;
  released: number;
  blockedPieces: number;
  releasedPieces: number;
}

/** Mediciones de `Pm` en paralelo dentro de una página (el pool de conexiones es de 5). */
const PM_CONCURRENCY = 4;

/** PC-37: vigencia de lo calculado en `shadow`. */
export const SHADOW_CACHE_TTL_MS = 60_000;

interface PieceContext {
  itemOf: Map<string, SaleItem>;
  skuRows: Map<string, { skuKey: string; status: 'blocked' | 'released'; minPriceCents: number | null; marketPriceCents: number }>;
  /** `Pm` por pieza; `null` = sin mercado exhibible. */
  pm: Map<string, number | null>;
}

interface OwnerPieceEntry {
  pieceId: string;
  skuKey: string;
  source: 'piece' | 'override' | 'bounty';
  ownPriceCents: number;
  avgCostNetCents: number;
  netCents: number;
  lossCents: number;
  status: 'held' | 'released';
  releasedPriceCents: number | null;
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
  marketPriceCents: number | null;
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
  private readonly logger = new Logger(CostFloorAdminService.name);
  /** PC-37: lo calculado en `shadow` por `(modo, hash de diales)`; `shadowInflight` junta las llamadas simultáneas en UN cálculo. */
  private readonly shadowCache = new Map<string, { at: number; value: OwnerPieceEntry[] }>();
  private readonly shadowInflight = new Map<string, Promise<OwnerPieceEntry[]>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly floor: CostFloorService,
    private readonly pricing: PricingService,
    @Optional() private readonly listingPrices?: ListingPriceService,
  ) {}

  async list(status: 'blocked' | 'released' | 'all', page: number, kind: 'sku' | 'piece' | 'all' = 'all'): Promise<CostFloorListDTO> {
    const cfg = await this.floor.config();
    const out = await this.listPage(cfg, status, page, kind);
    if (page === 1) {
      const disc = await this.discountBelowCost(cfg);
      out.discountBelowCost = disc.items;
      out.totals.discountBelowCostCount = disc.count;
    }
    return out;
  }

  /**
   * La lista SIN «descuentos bajo costo» (que trae pedidos y códigos): encabezado y filas. La leen `list()` y la herramienta `alertas`
   * (API_CONTRACT_LECTURA_2E §4: coherencia con la pantalla por construcción). ⛔ Solo lee.
   */
  async listPage(cfg: CostFloorConfig, status: 'blocked' | 'released' | 'all', page: number, kind: 'sku' | 'piece' | 'all'): Promise<CostFloorListDTO> {
    const wantSku = kind !== 'piece';
    const wantPiece = kind !== 'sku';
    const skuWhere: Prisma.CostFloorSkuWhereInput = status === 'all' ? {} : { status };
    // UN solo listado (dueño 2026-11-30): SKU frenados + piezas con precio del dueño. Orden: `estLossTotalCents` desc, `kind` (sku primero), `id` asc.
    // El total de un SKU es `pérdida por pieza × piezas` de la última evaluación; el de una pieza, `C − N(Po)`. Se ordena en memoria y solo la página
    // pedida carga tarjetas y costos en vivo.
    const [skuSort, blocked, released, estLossAll] = await Promise.all([
      wantSku ? this.prisma.costFloorSku.findMany({ where: skuWhere, select: { skuKey: true, estLossPerPieceCents: true, piecesCount: true } }) : Promise.resolve([]),
      this.prisma.costFloorSku.count({ where: { status: 'blocked' } }),
      this.prisma.costFloorSku.count({ where: { status: 'released' } }),
      this.prisma.costFloorSku.findMany({ where: { status: 'blocked' }, select: { estLossPerPieceCents: true, piecesCount: true } }),
    ]);
    const lossOf = (r: { estLossPerPieceCents: number; piecesCount: number }) => Math.max(0, r.estLossPerPieceCents) * r.piecesCount;
    const pieceAll = await this.ownerPieces(cfg);
    const piecesBlocked = pieceAll.filter((x) => x.status === 'held');
    const piecesReleased = pieceAll.filter((x) => x.status === 'released');
    const pieceSort = wantPiece ? pieceAll.filter((x) => status === 'all' || (status === 'blocked' ? x.status === 'held' : x.status === 'released')) : [];
    // `estLoss*` de una pieza es `C − N(Po)`: NO depende del mercado (nunca `null` por falta de mercado) y ordena la fila. Solo la fila `sku` sin mercado
    // lleva `estLoss*` `null` (no existe fila de SKU sin mercado: la transición exige `Pm`). El `Pm` de las piezas se mide solo para la página pedida.
    const sorted: { kind: 'sku' | 'piece'; id: string; loss: number }[] = [
      ...skuSort.map((r) => ({ kind: 'sku' as const, id: r.skuKey, loss: lossOf(r) })),
      ...pieceSort.map((r) => ({ kind: 'piece' as const, id: r.pieceId, loss: Math.max(0, r.lossCents) })),
    ].sort((x, y) => y.loss - x.loss || (x.kind === y.kind ? 0 : x.kind === 'sku' ? -1 : 1) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    const slice = sorted.slice((page - 1) * COST_FLOOR_PAGE_SIZE, page * COST_FLOOR_PAGE_SIZE);
    const skuItems = await this.skuItems(slice.filter((x) => x.kind === 'sku').map((x) => x.id), cfg);
    const pagePieceIds = new Set(slice.filter((x) => x.kind === 'piece').map((x) => x.id));
    const pageEntries = pieceSort.filter((x) => pagePieceIds.has(x.pieceId));
    const pieceItems = await this.pieceItems(pageEntries, cfg, await this.pieceContext(pageEntries));
    const byId = new Map<string, CostFloorSkuDTO | CostFloorPieceDTO>([...skuItems.map((x): [string, CostFloorSkuDTO | CostFloorPieceDTO] => [`sku:${x.id}`, x]), ...pieceItems.map((x): [string, CostFloorSkuDTO | CostFloorPieceDTO] => [`piece:${x.id}`, x])]);
    const items = slice.flatMap((x) => {
      const it = byId.get(`${x.kind}:${x.id}`);
      return it ? [it] : [];
    });
    const out: CostFloorListDTO = {
      items,
      totals: {
        blocked,
        released,
        blockedPieces: piecesBlocked.length,
        releasedPieces: piecesReleased.length,
        estLossTotalCents: estLossAll.reduce((acc, r) => acc + lossOf(r), 0) + piecesBlocked.reduce((acc, r) => acc + Math.max(0, r.lossCents), 0),
      },
      mode: cfg.mode,
      page,
      pageSize: COST_FLOOR_PAGE_SIZE,
      total: sorted.length,
    };
    return out;
  }

  /** Las tarjetas de SKU de la página (costo y existencias en vivo). */
  private async skuItems(pageKeys: string[], cfg: CostFloorConfig): Promise<CostFloorSkuDTO[]> {
    if (pageKeys.length === 0) return [];
    const rows = await this.prisma.costFloorSku.findMany({ where: { skuKey: { in: pageKeys } } });
    const stats = await this.floor.statsFor(pageKeys);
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
      const pieces = live ? st.piecesCount : 0;
      items.push({
        kind: 'sku',
        id: r.skuKey,
        skuKey: r.skuKey,
        card: { id: p.cardId, name: card?.name ?? p.cardId, setName: card?.set?.name ?? null, imageUrl: card?.imageSmallUrl ?? null },
        finish: p.finish,
        language: p.language,
        ...(label ? { ligaLabel: label } : {}),
        piecesCount: pieces,
        avgCostNetCents: c,
        minCostCents: live ? st.minCostCents! : r.minCostCents,
        maxCostCents: live ? st.maxCostCents! : r.maxCostCents,
        zeroCostPieces: st ? st.zeroCostPieces : r.zeroCostPieces,
        marketPriceCents: r.marketPriceCents,
        marketNetCents: r.marketNetCents,
        estLossPerPieceCents: r.estLossPerPieceCents,
        estLossTotalCents: Math.max(0, r.estLossPerPieceCents) * pieces,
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
    return items;
  }

  /**
   * Lo que las piezas con precio del dueño necesitan para ordenarse y pintarse: la pieza, la fila de su SKU y su `Pm` (el de la fila del SKU, o medido
   * sin el precio del dueño; `null` = sin mercado exhibible). Son pocas (solo las frenadas/liberadas): una consulta por lote, `Pm` en vivo solo si el
   * SKU no tiene fila.
   */
  private async pieceContext(entries: OwnerPieceEntry[]): Promise<PieceContext> {
    const out: PieceContext = { itemOf: new Map(), skuRows: new Map(), pm: new Map() };
    if (entries.length === 0) return out;
    const dials = await this.settings.getIvaDials();
    const items = (await this.prisma.inventoryItem.findMany({
      where: { id: { in: entries.map((e) => e.pieceId) } },
      include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
    })) as SaleItem[];
    out.itemOf = new Map(items.map((i) => [i.id, i]));
    out.skuRows = new Map((await this.prisma.costFloorSku.findMany({ where: { skuKey: { in: [...new Set(entries.map((e) => e.skuKey))] } } })).map((r) => [r.skuKey, r]));
    // `Pm` en vivo solo para las piezas cuyo SKU no tiene fila; de 4 en 4 (el pool de conexiones es chico, PC-37). Una medición por SKU (las piezas del
    // mismo SKU comparten variante y, por tanto, `Pm`): N piezas del mismo SKU sin fila ya no hacen N mediciones.
    const live = new Map<string, Promise<number | null>>();
    for (let i = 0; i < entries.length; i += PM_CONCURRENCY) {
      await Promise.all(
        entries.slice(i, i + PM_CONCURRENCY).map(async (e) => {
          const it = out.itemOf.get(e.pieceId);
          const sku = out.skuRows.get(e.skuKey);
          if (sku?.marketPriceCents != null || !it || !this.listingPrices) { out.pm.set(e.pieceId, sku?.marketPriceCents ?? null); return; }
          let p = live.get(e.skuKey);
          if (!p) { p = this.listingPrices.marketPriceOf(it, dials).catch(() => null); live.set(e.skuKey, p); }
          out.pm.set(e.pieceId, await p);
        }),
      );
    }
    return out;
  }

  /** Las tarjetas de pieza (con precio del dueño) de la página. */
  private async pieceItems(entries: OwnerPieceEntry[], cfg: CostFloorConfig, pre: PieceContext): Promise<CostFloorPieceDTO[]> {
    if (entries.length === 0) return [];
    const itemOf = pre.itemOf;
    const stamps = await this.pricing.findStampedProducts([...itemOf.values()].map((i) => i.cardProductId));
    const out: CostFloorPieceDTO[] = [];
    for (const e of entries) {
      const it = itemOf.get(e.pieceId);
      if (!it) continue;
      const sku = pre.skuRows.get(e.skuKey);
      const pm = pre.pm.get(e.pieceId) ?? null;
      // Mínimo VIGENTE (PC-32): el del SKU si está `released` (también para una pieza aún `held`: el modal solo lo muestra); si no, el respaldo de la pieza liberada.
      const skuMin = sku?.status === 'released' && sku.minPriceCents != null ? sku.minPriceCents : null;
      const min = skuMin ?? (e.status === 'released' ? e.releasedPriceCents : null);
      const minSource: 'sku' | 'own' | null = skuMin != null ? 'sku' : min != null ? 'own' : null;
      const label = it.cardProductId != null ? stamps.get(it.cardProductId)?.label : null;
      const ident = pieceDisplayIdentityOf({ productType: it.productType, card: it.card, sealedProductId: it.sealedProductId, sealedProductName: it.sealedProductName, sealedImageUrl: it.sealedImageUrl });
      out.push({
        kind: 'piece',
        id: e.pieceId,
        skuKey: e.skuKey,
        card: { id: it.cardId, name: ident.name || it.cardId, setName: it.card?.set?.name ?? null, imageUrl: ident.imageSmallUrl },
        finish: it.finish,
        language: it.language,
        ...(label ? { ligaLabel: label } : {}),
        avgCostNetCents: e.avgCostNetCents,
        marketPriceCents: pm,
        marketNetCents: pm != null ? netOfSaleCents(pm, cfg) : null,
        estLossPerPieceCents: e.lossCents,
        estLossTotalCents: e.lossCents,
        status: e.status === 'held' ? 'blocked' : 'released',
        skuStatus: sku ? sku.status : 'normal',
        minPriceCents: min,
        minSource,
        ...(min != null ? { belowCost: marginOfCents(min, e.avgCostNetCents, cfg).marginCents < 0 } : {}),
        source: e.source,
        ownPriceCents: e.ownPriceCents,
        netCents: e.netCents,
      });
    }
    return out;
  }

  /**
   * Las piezas con PRECIO DEL DUEÑO (pieza, override, bounty) frenadas o liberadas. `on` ⇒ el caché `CostFloorPiece` (lo escribe la evaluación bajo el
   * candado del SKU); `shadow` ⇒ se miden en vivo y salen como frenadas (se frenarían; el `mode` de la respuesta lo dice, sin filas `held`); `off` ⇒ nada.
   */
  private async ownerPieces(cfg: CostFloorConfig): Promise<OwnerPieceEntry[]> {
    if (cfg.mode === 'off') return [];
    if (cfg.mode === 'on') {
      const rows = await this.prisma.costFloorPiece.findMany();
      return rows.map((r) => ({ pieceId: r.pieceId, skuKey: r.skuKey, source: r.source, ownPriceCents: r.ownPriceCents, avgCostNetCents: r.avgCostNetCents, netCents: r.netCents, lossCents: r.lossCents, status: r.status, releasedPriceCents: r.releasedPriceCents }));
    }
    return this.shadowOwnerPieces(cfg);
  }

  /**
   * `shadow` (PC-37): las piezas con precio del dueño que se frenarían, SIN recorrer piezas en JS ni correr `decide` por pieza. Dos agregaciones SQL por
   * `skuKey` (solo SKU con `C ≥ umbral`; solo piezas con precio del dueño): `C` = `round(Σ neto / n)` sobre costo neto > 0 (la misma `skuCostStats`) y las
   * piezas agrupadas por `(SKU, precio del dueño)`: precio propio de la pieza (`listPriceCents > 0`) o el `sellOverrideCents` de la variante (solo versión
   * por defecto: inglés sin liga; el de la pieza gana). `Po` = `ownPieceDisplayCents` (el mismo `P` que `decide`) se calcula UNA vez por grupo.
   * Caché 60 s por `(modo, hash de diales)`: otro dial ⇒ otra clave (y se purgan las viejas); vencida y con fallo del cálculo ⇒ el último resultado.
   */
  private async shadowOwnerPieces(cfg: CostFloorConfig): Promise<OwnerPieceEntry[]> {
    const dials = await this.settings.getIvaDials();
    const key = `${cfg.mode}|${createHash('sha256').update(JSON.stringify([cfg, dials])).digest('hex')}`;
    const now = Date.now();
    const hit = this.shadowCache.get(key);
    if (hit && now - hit.at < SHADOW_CACHE_TTL_MS) return hit.value;
    const inflight = this.shadowInflight.get(key);
    if (inflight) return inflight;
    const run = this.computeShadowOwnerPieces(cfg, dials)
      .then((value) => {
        for (const k of this.shadowCache.keys()) if (k !== key) this.shadowCache.delete(k); // un dial cambió ⇒ lo calculado con los viejos ya no sirve
        this.shadowCache.set(key, { at: Date.now(), value });
        return value;
      })
      .catch((e: unknown) => {
        if (hit) {
          this.logger.warn(`cost-floor shadow: el cálculo falló (${(e as Error).message}); se devuelve el último resultado (de hace ${Math.round((Date.now() - hit.at) / 1000)} s).`);
          return hit.value;
        }
        throw e;
      })
      .finally(() => this.shadowInflight.delete(key));
    this.shadowInflight.set(key, run);
    return run;
  }

  /** Vacía la caché de `shadow` (PC-37): lo calculado se descarta y el próximo listado/conteo recalcula. Las pruebas la usan tras cambiar piezas o precios. */
  invalidateShadowCache(): void {
    this.shadowCache.clear();
  }

  private async computeShadowOwnerPieces(cfg: CostFloorConfig, dials: IvaDials): Promise<OwnerPieceEntry[]> {
    const rows = await this.prisma.$queryRaw<ShadowGroupRow[]>(Prisma.sql`
      WITH sku AS (
        SELECT "cardId", "finish", "language", "cardProductId",
               SUM("acquisitionCostCents" - "acquisitionCostIvaCents") AS sum_net, COUNT(*) AS n
          FROM "InventoryItem"
         WHERE "ownerType" = 'platform' AND "productType" = 'raw' AND "status" IN ('in_stock', 'listed')
           AND "acquisitionCostCents" IS NOT NULL AND "acquisitionCostCents" - "acquisitionCostIvaCents" > 0
         GROUP BY "cardId", "finish", "language", "cardProductId"
        HAVING ROUND(SUM("acquisitionCostCents" - "acquisitionCostIvaCents")::numeric / COUNT(*)) >= ${cfg.minCostCents}::numeric
      )
      SELECT s."cardId", i."finish"::text AS finish, i."language"::text AS language, s."cardProductId",
             ROUND(s.sum_net::numeric / s.n)::int AS c, 'piece'::text AS source, i."listPriceCents"::int AS price, array_agg(i."id" ORDER BY i."id") AS ids
        FROM sku s
        JOIN "InventoryItem" i ON i."cardId" = s."cardId" AND i."finish" = s."finish" AND i."language" = s."language" AND i."cardProductId" IS NOT DISTINCT FROM s."cardProductId"
       WHERE i."ownerType" = 'platform' AND i."productType" = 'raw' AND i."status" IN ('in_stock', 'listed') AND i."listPriceCents" > 0
       GROUP BY s."cardId", i."finish", i."language", s."cardProductId", s.sum_net, s.n, i."listPriceCents"
      UNION ALL
      SELECT s."cardId", i."finish"::text, i."language"::text, s."cardProductId",
             ROUND(s.sum_net::numeric / s.n)::int, 'override'::text, v."sellOverrideCents"::int, array_agg(i."id" ORDER BY i."id")
        FROM sku s
        JOIN "InventoryItem" i ON i."cardId" = s."cardId" AND i."finish" = s."finish" AND i."language" = s."language" AND i."cardProductId" IS NOT DISTINCT FROM s."cardProductId"
        JOIN "VariantPriceOverride" v ON v."cardId" = i."cardId" AND v."productType" = 'raw' AND v."finish" = i."finish" AND v."gradeKey" = 'raw:' || COALESCE(i."rawCondition"::text, 'NM')
       WHERE i."ownerType" = 'platform' AND i."productType" = 'raw' AND i."status" IN ('in_stock', 'listed')
         AND (i."listPriceCents" IS NULL OR i."listPriceCents" <= 0)
         AND i."language" = 'en' AND i."cardProductId" IS NULL AND v."sellOverrideCents" > 0
       GROUP BY s."cardId", i."finish", i."language", s."cardProductId", s.sum_net, s.n, v."sellOverrideCents"`);
    const out: OwnerPieceEntry[] = [];
    for (const g of rows) {
      const l = g.source === 'override' ? clampCents(g.price) : g.price;
      const po = ownPieceDisplayCents(l, dials);
      const v = ownerPieceVerdict(po, g.c, cfg);
      if (v == null || !v.held) continue;
      const skuKey = costSkuKeyOf({ cardId: g.cardId, finish: g.finish, language: g.language, cardProductId: g.cardProductId });
      for (const id of g.ids) {
        out.push({ pieceId: id, skuKey, source: g.source, ownPriceCents: po, avgCostNetCents: v.costCents, netCents: v.netCents, lossCents: v.lossCents, status: 'held', releasedPriceCents: null });
      }
    }
    return out;
  }

  /**
   * `GET /admin/cost-floor/count` (PC-37): lo que necesita la insignia, SIN `estLoss*` ni tarjetas ni páginas. Los mismos números que `totals` del listado
   * (`on`: conteos de las tablas; `shadow`: el cálculo cacheado; `off`: piezas 0).
   */
  async count(): Promise<CostFloorCountDTO> {
    const cfg = await this.floor.config();
    const [blocked, released] = await Promise.all([this.prisma.costFloorSku.count({ where: { status: 'blocked' } }), this.prisma.costFloorSku.count({ where: { status: 'released' } })]);
    let blockedPieces = 0;
    let releasedPieces = 0;
    if (cfg.mode === 'on') {
      const g = await this.prisma.costFloorPiece.groupBy({ by: ['status'], _count: { _all: true } });
      blockedPieces = g.find((x) => x.status === 'held')?._count._all ?? 0;
      releasedPieces = g.find((x) => x.status === 'released')?._count._all ?? 0;
    } else if (cfg.mode === 'shadow') {
      blockedPieces = (await this.shadowOwnerPieces(cfg)).length;
    }
    return { mode: cfg.mode, blocked, released, blockedPieces, releasedPieces };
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

  async simulate(skuKey: string, priceCents: number, pieceId?: string): Promise<CostFloorSimulateDTO> {
    await this.assertNotShadow();
    this.assertSkuKey(skuKey);
    if (!Number.isInteger(priceCents) || priceCents < 1 || priceCents > MAX_LIST_PRICE_CENTS) {
      throw BusinessException.validation('COST_FLOOR_PRICE_INVALID', 'priceCents out of range', { min: COST_FLOOR_MIN_RELEASE_CENTS, max: MAX_LIST_PRICE_CENTS });
    }
    const cfg = await this.floor.config();
    const row = await this.prisma.costFloorSku.findUnique({ where: { skuKey } });
    // `&pieceId=` de una pieza con fila `held`: usa el `C` de su SKU aunque el SKU no tenga fila.
    const piece = pieceId ? await this.prisma.costFloorPiece.findUnique({ where: { pieceId } }) : null;
    const pieceOk = piece != null && piece.skuKey === skuKey && piece.status === 'held';
    if (!row && !pieceOk) throw BusinessException.conflict('COST_FLOOR_NOT_BLOCKED', 'The SKU is not blocked', { skuKey });
    const st = (await this.floor.statsFor([skuKey])).get(skuKey);
    const c = st?.avgCostNetCents ?? row?.avgCostNetCents ?? piece!.avgCostNetCents;
    let pm = row?.marketPriceCents ?? null;
    if (pm == null && this.listingPrices) {
      const it = (await this.prisma.inventoryItem.findUnique({ where: { id: pieceId! }, include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE } })) as SaleItem | null;
      pm = it ? await this.listingPrices.marketPriceOf(it, await this.settings.getIvaDials()).catch(() => null) : null;
    }
    const m = marginOfCents(priceCents, c, cfg);
    return {
      avgCostNetCents: c,
      piecesCount: st?.piecesCount ?? 0,
      marketPriceCents: pm,
      breakevenCents: breakevenPriceCents(c, cfg),
      suggestedPriceCents: pm != null ? suggestedFor(c, pm, cfg) : suggestedPriceCents(c, cfg.suggestMarginBps, cfg),
      suggestMarginBps: cfg.suggestMarginBps,
      at: { priceCents, netCents: m.netCents, marginCents: m.marginCents, marginBps: m.marginBps, positive: m.marginCents >= 0 },
    };
  }

  /**
   * Liberar UNA pieza con precio del dueño (§4): vende a `max(Pm, mínimo vigente)`, nunca a `Po`. SKU `released` ⇒ usa su mínimo y `priceCents` NO debe
   * venir; si no, `priceCents` es obligatorio (mismas reglas que el SKU) y queda SOLO como respaldo de la pieza (el SKU no cambia ni se libera).
   */
  async releasePiece(
    pieceId: string,
    dto: { priceCents?: number; confirmLoss?: boolean; idempotencyKey: string },
    actor: { id: string; role: Role },
  ): Promise<CostFloorReleaseResultDTO> {
    await this.assertNotShadow();
    const head = await this.prisma.costFloorPiece.findUnique({ where: { pieceId }, select: { skuKey: true } });
    if (!head) {
      // La repetición de una llave ya usada se contesta aunque la fila ya no sea `held` (ahora `released`).
      const prior = await this.priorPieceRelease(pieceId, dto);
      if (prior) return prior;
      throw BusinessException.conflict('COST_FLOOR_NOT_BLOCKED', 'The piece is not held', { pieceId });
    }
    const skuKey = head.skuKey;
    const cfg = await this.floor.config();
    const out = await this.prisma.$transaction(async (tx) => {
      await lockCostFloorExclusive(tx, skuKey);
      const replay = await this.priorPieceRelease(pieceId, dto, tx);
      if (replay) return { replay: true as const, body: replay };
      const row = await tx.costFloorPiece.findUnique({ where: { pieceId } });
      if (!row || row.status !== 'held') throw BusinessException.conflict('COST_FLOOR_NOT_BLOCKED', 'The piece is not held', { pieceId });
      const sku = await tx.costFloorSku.findUnique({ where: { skuKey } });
      let min: number;
      if (sku?.status === 'released' && sku.minPriceCents != null) {
        if (dto.priceCents !== undefined) throw BusinessException.validation('COST_FLOOR_PRICE_INVALID', 'priceCents must not be sent: the SKU already has a minimum', { skuKey });
        min = sku.minPriceCents;
      } else {
        const pc = dto.priceCents;
        if (pc === undefined || !Number.isInteger(pc) || pc % 100 !== 0 || pc < COST_FLOOR_MIN_RELEASE_CENTS || pc > MAX_LIST_PRICE_CENTS) {
          throw BusinessException.validation('COST_FLOOR_PRICE_INVALID', 'priceCents out of range', { min: COST_FLOOR_MIN_RELEASE_CENTS, max: MAX_LIST_PRICE_CENTS });
        }
        min = pc;
      }
      const st = (await this.floor.statsFor([skuKey], tx)).get(skuKey);
      const c = st?.avgCostNetCents ?? row.avgCostNetCents;
      const m = marginOfCents(min, c, cfg);
      const loss = m.marginCents < 0;
      if (loss && dto.confirmLoss !== true) {
        throw BusinessException.validation('COST_FLOOR_LOSS_UNCONFIRMED', 'The minimum sells below cost; confirmLoss is required', { estLossPerPieceCents: c - m.netCents, netCents: m.netCents, avgCostNetCents: c });
      }
      const now = await this.floor.dbNow(tx); // PISO-S1: reloj de la BD (guarda de frescura de mercado), no el del proceso
      await tx.costFloorPiece.update({ where: { pieceId }, data: { status: 'released', releasedPriceCents: min, releasedAt: now, evaluatedAt: now } });
      const body: CostFloorReleaseResultDTO = { status: 'released', minPriceCents: min, belowCost: loss, estLossPerPieceCents: c - m.netCents, marginCents: m.marginCents, marginBps: m.marginBps };
      await this.audit.log(
        {
          actorUserId: actor.id,
          actorRole: actor.role,
          action: PIECE_RELEASED_ACTION,
          entityType: 'CostFloorPiece',
          entityId: pieceId,
          before: { status: row.status, ownPriceCents: row.ownPriceCents },
          after: { idempotencyKey: dto.idempotencyKey, priceCents: dto.priceCents ?? null, confirmLoss: dto.confirmLoss === true, avgCostNetCents: c, ownPriceCents: row.ownPriceCents, minPriceCents: min, result: body },
        },
        tx,
      );
      return { replay: false as const, body };
    });
    if (!out.replay) await this.listingPrices?.run('cost_change', [pieceId]).catch(() => undefined);
    return out.body;
  }

  private async priorPieceRelease(
    pieceId: string,
    dto: { priceCents?: number; confirmLoss?: boolean; idempotencyKey: string },
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<CostFloorReleaseResultDTO | null> {
    const prior = await db.auditLog.findFirst({
      where: { action: PIECE_RELEASED_ACTION, entityType: 'CostFloorPiece', entityId: pieceId, after: { path: ['idempotencyKey'], equals: dto.idempotencyKey } },
      orderBy: { createdAt: 'asc' },
    });
    if (!prior) return null;
    const a = prior.after as unknown as { priceCents: number | null; confirmLoss: boolean; result: CostFloorReleaseResultDTO };
    if ((a.priceCents ?? undefined) !== dto.priceCents || a.confirmLoss !== (dto.confirmLoss === true)) {
      throw BusinessException.conflict('CONFLICT', 'The idempotencyKey was already used with a different body');
    }
    return a.result;
  }

  /** Idempotente: quita la liberación de la pieza y la reevalúa en el acto (`held` si sigue bajo costo, `normal` si no). */
  async revokePiece(pieceId: string, actor: { id: string; role: Role }): Promise<{ status: 'held' | 'normal' }> {
    await this.assertNotShadow();
    const head = await this.prisma.costFloorPiece.findUnique({ where: { pieceId }, select: { skuKey: true } });
    if (!head) return { status: 'normal' };
    const done = await this.prisma.$transaction(async (tx) => {
      await lockCostFloorExclusive(tx, head.skuKey);
      const row = await tx.costFloorPiece.findUnique({ where: { pieceId } });
      if (!row || row.status !== 'released') return false;
      await tx.costFloorPiece.delete({ where: { pieceId } });
      await this.audit.log(
        { actorUserId: actor.id, actorRole: actor.role, action: PIECE_REVOKED_ACTION, entityType: 'CostFloorPiece', entityId: pieceId, before: { ownPriceCents: row.ownPriceCents, releasedPriceCents: row.releasedPriceCents, avgCostNetCents: row.avgCostNetCents }, after: { reason: 'revoked' } },
        tx,
      );
      return true;
    });
    if (done) await this.listingPrices?.run('cost_change', [pieceId]).catch(() => undefined);
    const now = await this.prisma.costFloorPiece.findUnique({ where: { pieceId }, select: { status: true } });
    return { status: now?.status === 'held' ? 'held' : 'normal' };
  }

  async release(
    skuKey: string,
    dto: { priceCents: number; confirmLoss?: boolean; idempotencyKey: string },
    actor: { id: string; role: Role },
  ): Promise<CostFloorReleaseResultDTO> {
    await this.assertNotShadow();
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
      const now = await this.floor.dbNow(tx); // PISO-S1: reloj de la BD (guarda de frescura de mercado), no el del proceso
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
    await this.assertNotShadow();
    this.assertSkuKey(skuKey);
    const done = await this.prisma.$transaction(async (tx) => {
      await lockCostFloorExclusive(tx, skuKey);
      const row = await tx.costFloorSku.findUnique({ where: { skuKey } });
      if (!row || row.status !== 'released') return false;
      await tx.costFloorSku.delete({ where: { skuKey } });
      // «Se trata como las demás» (dueño 2026-11-30): las piezas liberadas del SKU pierden su respaldo y se reevalúan con `decide` (held si N(Po) < C;
      // si no, fila normal a su Po). Una pieza `reserved` queda intacta.
      const rel = await tx.costFloorPiece.findMany({ where: { skuKey, status: 'released' }, select: { pieceId: true, ownPriceCents: true, releasedPriceCents: true, avgCostNetCents: true } });
      const reserved = new Set(
        rel.length === 0 ? [] : (await tx.inventoryItem.findMany({ where: { id: { in: rel.map((r) => r.pieceId) }, status: 'reserved' }, select: { id: true } })).map((r) => r.id),
      );
      for (const r of rel.filter((x) => !reserved.has(x.pieceId))) {
        await tx.costFloorPiece.delete({ where: { pieceId: r.pieceId } });
        await this.audit.log(
          { actorUserId: actor.id, actorRole: actor.role, action: PIECE_REVOKED_ACTION, entityType: 'CostFloorPiece', entityId: r.pieceId, before: { ownPriceCents: r.ownPriceCents, releasedPriceCents: r.releasedPriceCents, avgCostNetCents: r.avgCostNetCents }, after: { reason: 'sku_revoked', skuKey } },
          tx,
        );
      }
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

  /**
   * `shadow` es SOLO INFORMATIVO (§4, PC-33): liberar por adelantado exigiría escribir filas en `shadow` (contra PC-13). `release`/`revoke` (SKU y pieza) y
   * `simulate` ⇒ 409 `COST_FLOOR_NOT_BLOCKED` con `details.reason='shadow'`, sin escribir nada. Se lee ANTES de cualquier otra validación de negocio.
   */
  private async assertNotShadow(): Promise<void> {
    if ((await this.floor.mode()) === 'shadow') throw BusinessException.conflict('COST_FLOOR_NOT_BLOCKED', 'The cost floor is in shadow mode', { reason: 'shadow' });
  }

  private assertSkuKey(skuKey: string): void {
    if (!parseSkuKey(skuKey)) throw BusinessException.validation('VALIDATION_ERROR', 'invalid skuKey', { field: 'skuKey' });
  }
}
