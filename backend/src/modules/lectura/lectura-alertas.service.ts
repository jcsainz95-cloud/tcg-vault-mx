/**
 * lectura-alertas.service.ts — 🔒💰 §LECTURA-2 lote E (API_CONTRACT_LECTURA_2E §2-§7): las LECTURAS de `alertas`. ⛔ Cero
 * escrituras y ⛔ ningún precio encolado. Consultas propias con lista blanca de columnas, por lotes; las ventas son las de
 * `ventas_detalle` y el freno el de la pantalla (`listPage`; no llama a `list()` ni a `getQueue()`). Comparte el turno de
 * `inventario` (§6). Lo puro vive en `lectura-alertas.ts`.
 */
import { HttpStatus, Injectable } from '@nestjs/common';
import type { PendingPriceReason } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { toMexicoCityDateKey } from '../../common/business-days';
import { CostFloorAdminService, type CostFloorListDTO } from '../pricing/cost-floor-admin.service';
import { CostFloorService } from '../pricing/cost-floor.service';
import { parseSkuKey } from '../pricing/cost-floor';
import { vigenteStatusWhere } from '../pricing/review-vigente';
import { UNKNOWN_COST_WHERE } from '../inventory/cost-capture';
import { SettingsService } from '../settings/settings.service';
import { PRICE_EVIDENCE_MODE_VALUES, SettingKey, type PriceEvidenceMode } from '../settings/settings.constants';
import { mxRange, resolvePeriod, type Ymd } from '../sales-analytics/sales-period';
import { FirstPageTurn } from './first-page-turn';
import { articleIdentityOf, INVENTARIO_BATCH, LIGHT_SELECT } from './lectura-inventario';
import { INVENTARIO_RETRY_AFTER_SECONDS, INVENTARIO_TURN_WAIT_MS } from './lectura-inventario.service';
import { LecturaVentasDetalleService } from './lectura-ventas-detalle.service';
import {
  ageDays,
  ALERTAS_LIMIT,
  ALERTAS_VENTAS_PRESET,
  brakeRowOf,
  cartaOf,
  EVIDENCIA_MODOS,
  FRENO_MODOS,
  Identity,
  salesBelowCost,
  VariantCatalog,
  variantIdentityOf,
  VariantRef,
} from './lectura-alertas';

const CASE_SELECT = {
  id: true,
  cardId: true,
  productType: true,
  gradeKey: true,
  finish: true,
  cardProductId: true,
  sealedProductId: true,
  status: true,
  baselineMxnCents: true,
  proposedMxnCents: true,
  createdAt: true,
  chainStartedAt: true,
} as const;

const unique = <T>(ids: readonly (T | null | undefined)[]): T[] => [...new Set(ids.filter((x): x is T => x != null))];

@Injectable()
export class LecturaAlertasService {
  /** Solo las pruebas lo cambian. */
  turnWaitMs = INVENTARIO_TURN_WAIT_MS;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly floor: CostFloorService,
    private readonly floorAdmin: CostFloorAdminService,
    private readonly sales: LecturaVentasDetalleService,
    private readonly turn: FirstPageTurn,
  ) {}

  async build(now: Date) {
    if (!(await this.turn.acquire(this.turnWaitMs))) {
      throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'reports are busy; retry shortly', { retryAfterSeconds: INVENTARIO_RETRY_AFTER_SECONDS });
    }
    try {
      return await this.compute(now);
    } finally {
      this.turn.release();
    }
  }

  private async compute(now: Date) {
    const dia = toMexicoCityDateKey(now);
    const preciosDetenidos = {
      porRevisar: await this.reviewCases(dia),
      sinPrecio: { venta: await this.pendingForSale(dia), compra: await this.pendingCounts('buylist') },
      porEvidencia: await this.byEvidence(),
    };
    return {
      calculadoEn: now.toISOString(),
      dia,
      preciosDetenidos,
      ventasBajoCosto: await this.belowCost(now),
      frenoCosto: await this.brake(),
    };
  }

  // ── §2 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

  private async reviewCases(today: Ymd) {
    const read = (after: string | null) =>
      this.prisma.priceReviewCase.findMany({
        where: { status: vigenteStatusWhere(), ...(after ? { id: { gt: after } } : {}) },
        select: CASE_SELECT,
        orderBy: { id: 'asc' },
        take: INVENTARIO_BATCH,
      });
    const all: Awaited<ReturnType<typeof read>> = [];
    for (let batch = await read(null); batch.length > 0; batch = batch.length < INVENTARIO_BATCH ? [] : await read(batch[batch.length - 1].id)) all.push(...batch);
    const since = (c: (typeof all)[number]) => (c.chainStartedAt ?? c.createdAt).getTime();
    const page = [...all].sort((a, b) => since(a) - since(b) || (a.id < b.id ? -1 : 1)).slice(0, ALERTAS_LIMIT);
    const refs = page.map((c): VariantRef => ({ ...c, language: null }));
    const cat = await this.catalogOf(refs);
    return {
      casos: all.filter((c) => c.status === 'open').length,
      conservados: all.filter((c) => c.status === 'kept').length,
      totalFilas: all.length,
      filas: page.map((c, i) => ({
        ...cartaOf(variantIdentityOf(refs[i], cat)),
        estado: c.status as 'open' | 'kept',
        ultimoSanoCents: c.baselineMxnCents,
        propuestoCents: c.proposedMxnCents,
        dias: ageDays(c.chainStartedAt ?? c.createdAt, today),
      })),
    };
  }

  private async pendingCounts(context: 'inventory' | 'buylist') {
    const grouped = await this.prisma.pendingPriceEntry.groupBy({ by: ['reason'], where: { status: 'open', context }, _count: { _all: true } });
    const count = (r: PendingPriceReason | null) => grouped.find((g) => g.reason === r)?._count._all ?? 0;
    const porMotivo = { no_market: count('no_market'), premium_at_floor: count('premium_at_floor'), desconocido: count(null) };
    return { entradas: porMotivo.no_market + porMotivo.premium_at_floor + porMotivo.desconocido, porMotivo };
  }

  private async pendingForSale(today: Ymd) {
    const counts = await this.pendingCounts('inventory');
    const rows = await this.prisma.pendingPriceEntry.findMany({
      where: { status: 'open', context: 'inventory' },
      select: { cardId: true, productType: true, gradeKey: true, finish: true, cardProductId: true, sealedProductId: true, language: true, reason: true, createdAt: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: ALERTAS_LIMIT,
    });
    const cat = await this.catalogOf(rows);
    return {
      entradas: counts.entradas,
      porMotivo: counts.porMotivo,
      totalFilas: counts.entradas,
      filas: rows.map((r) => ({ ...cartaOf(variantIdentityOf(r, cat)), motivo: r.reason ?? ('desconocido' as const), dias: ageDays(r.createdAt, today) })),
    };
  }

  /** Nombres de la página (≤ 50 filas): tres consultas, sin N+1. */
  private async catalogOf(refs: readonly Pick<VariantRef, 'cardId' | 'cardProductId' | 'sealedProductId'>[]): Promise<VariantCatalog> {
    const cardIds = unique(refs.map((r) => r.cardId));
    const numbers = unique(refs.map((r) => (typeof r.cardProductId === 'number' ? r.cardProductId : null)));
    const ids = unique(refs.map((r) => (typeof r.cardProductId === 'string' ? r.cardProductId : null)));
    const sealedIds = unique(refs.map((r) => r.sealedProductId));
    const cards = cardIds.length
      ? await this.prisma.card.findMany({ where: { id: { in: cardIds } }, select: { id: true, name: true, number: true, set: { select: { name: true } } } })
      : [];
    const products = numbers.length || ids.length
      ? await this.prisma.cardProduct.findMany({
          where: { OR: [{ tcgplayerProductId: { in: numbers } }, { id: { in: ids } }] },
          select: { id: true, tcgplayerProductId: true, kind: true, name: true, stampType: true, stampLabel: true, pattern: true, patternLabel: true },
        })
      : [];
    const sealed = sealedIds.length
      ? await this.prisma.sealedProduct.findMany({ where: { id: { in: sealedIds } }, select: { id: true, name: true, set: { select: { name: true } } } })
      : [];
    return {
      cards: new Map(cards.map((c) => [c.id, c])),
      products: new Map(products.flatMap((p) => [[p.id, p], [p.tcgplayerProductId, p]] as [string | number, typeof p][])),
      sealed: new Map(sealed.map((s) => [s.id, s])),
    };
  }

  private async byEvidence() {
    const raw = await this.settings.getRaw(SettingKey.PRICE_EVIDENCE_MODE);
    const modo: PriceEvidenceMode = (PRICE_EVIDENCE_MODE_VALUES as readonly unknown[]).includes(raw) ? (raw as PriceEvidenceMode) : 'shadow';
    return { modo: EVIDENCIA_MODOS[modo], detenidos: modo === 'on' ? await this.prisma.priceEvidence.count({ where: { verdict: 'sospechosa' } }) : null };
  }

  // ── §3 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

  private async belowCost(now: Date) {
    const { from, to } = resolvePeriod({ preset: ALERTAS_VENTAS_PRESET }, now);
    return { desde: from, hasta: to, ...salesBelowCost(await this.sales.ordersIn(mxRange(from, to))) };
  }

  // ── §4 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

  private async brake() {
    const cfg = await this.floor.config();
    const on = cfg.mode !== 'off';
    const list = on ? await this.floorAdmin.listPage(cfg, 'all', 1, 'all') : null;
    return {
      modo: FRENO_MODOS[cfg.mode],
      parametros: {
        costoMinimoCents: cfg.minCostCents,
        margenRecuperacionBps: cfg.marginBps,
        margenSugeridoBps: cfg.suggestMarginBps,
        incluyeCargoFijo: cfg.includeFixed,
      },
      frenadosProductos: list?.totals.blocked ?? null,
      liberadosProductos: list?.totals.released ?? null,
      piezasPropiasFrenadas: list?.totals.blockedPieces ?? null,
      piezasPropiasLiberadas: list?.totals.releasedPieces ?? null,
      perdidaEstimadaCents: list?.totals.estLossTotalCents ?? null,
      liberadosBajoCosto: on ? await this.prisma.costFloorSku.count({ where: { status: 'released', belowCost: true } }) : null,
      piezasSinCosto: await this.prisma.inventoryItem.count({ where: UNKNOWN_COST_WHERE }),
      totalFilas: list?.total ?? null,
      filas: list ? await this.brakeRows(list.items) : [],
    };
  }

  /** La identidad de cada tarjeta: la de su pieza, o la del SKU (sin condición). */
  private async brakeRows(items: CostFloorListDTO['items']) {
    const pieceIds = items.filter((i) => i.kind === 'piece').map((i) => i.id);
    const pieces = pieceIds.length ? await this.prisma.inventoryItem.findMany({ where: { id: { in: pieceIds } }, select: LIGHT_SELECT }) : [];
    const pieceOf = new Map(pieces.map((p) => [p.id, p]));
    const skuRef = (skuKey: string): VariantRef => {
      const p = parseSkuKey(skuKey)!;
      return {
        cardId: p.cardId,
        productType: 'raw',
        gradeKey: 'raw',
        finish: p.finish as VariantRef['finish'],
        cardProductId: p.cardProductId,
        sealedProductId: null,
        language: p.language as VariantRef['language'],
      };
    };
    const cat = await this.catalogOf(items.filter((i) => i.kind === 'sku').map((i) => skuRef(i.skuKey)));
    return items.flatMap((i) => {
      let identity: Identity;
      if (i.kind === 'sku') identity = variantIdentityOf(skuRef(i.skuKey), cat);
      else {
        const piece = pieceOf.get(i.id);
        if (!piece) return [];
        identity = articleIdentityOf(piece);
      }
      return [brakeRowOf(i, identity)];
    });
  }
}
