/**
 * cost-floor.ts — §PISO-COSTO F1 (API_CONTRACT_PISO_COSTO §1-§2): las funciones PURAS del freno de venta bajo costo.
 *
 *  - `evaluateCostFloor`: la transición de estado de UN SKU (normal → blocked → normal/released), idempotente. UN cuerpo.
 *  - `applyCostFloor`: el efecto sobre la decisión de venta de una pieza (blocked ⇒ `held`; released ⇒ `max(P, mínimo)`), el mismo
 *    que corre `SaleDecisionService.decide` y los lectores de fila. Solo con `mode = on`; con `off`/`shadow` NO cambia nada.
 *
 * Dinero: centavos enteros; el neto y los márgenes salen de `money.ts` (una sola función para freno, panel y reporte).
 */
import { HttpStatus } from '@nestjs/common';
import { BusinessException } from '../../common/business.exception';
import { IvaDials, listEquivalentCentsOf, marginOfCents, netOfSaleCents, NetOfSaleConfig } from '../../common/money';
import { CostFloorMode } from '../settings/settings.constants';
import { costSkuKeyOf, SkuCostStats } from '../inventory/cost-capture';
import type { SaleDecision } from './sale-decision.service';

export type CostFloorStatusT = 'blocked' | 'released';

export interface CostFloorSkuState {
  status: CostFloorStatusT;
  /** Solo `released`: P final con IVA. */
  minPriceCents: number | null;
}

/** El contexto que `decide` y los lectores consultan: el modo y el estado de los SKU (sin fila = normal). */
export interface CostFloorContext {
  mode: CostFloorMode;
  skus: ReadonlyMap<string, CostFloorSkuState>;
  /** Precio del dueño (2026-11-30): `C` (costo promedio neto) de cada SKU del lote CON existencias con costo, y los diales de `N(P)`. Solo con `mode = on`. */
  costs?: ReadonlyMap<string, number>;
  cfg?: CostFloorConfig | null;
  /** Piezas con precio del dueño LIBERADAS (fila `CostFloorPiece.released`): `pieceId → mínimo de la pieza y `Po` al liberar`. Cambia `Po` ⇒ la liberación caduca. */
  pieces?: ReadonlyMap<string, { releasedPriceCents: number | null; ownPriceCents: number }>;
}

/** Contexto vacío y apagado: restaura el comportamiento de antes del freno (y es el «crudo» con el que se mide `Pm`). */
export const COST_FLOOR_OFF: CostFloorContext = { mode: 'off', skus: new Map(), costs: new Map(), cfg: null, pieces: new Map() };

export interface CostFloorConfig extends NetOfSaleConfig {
  mode: CostFloorMode;
  minCostCents: number;
  marginBps: number;
  suggestMarginBps: number;
}

/** `skuKey` de una pieza, o `null` si el freno no la gobierna (solo raw de plataforma; graded y sellado quedan fuera de v1). */
export function skuKeyOfItem(i: { ownerType: string; productType: string; cardId: string; finish: string; language: string; cardProductId: number | null }): string | null {
  return i.ownerType === 'platform' && i.productType === 'raw' ? costSkuKeyOf(i) : null;
}

/** Parte la `skuKey` en las columnas de la pieza (`cardId|raw|finish|language|cardProductId`). */
export function parseSkuKey(skuKey: string): { cardId: string; finish: string; language: string; cardProductId: number | null } | null {
  const p = skuKey.split('|');
  if (p.length !== 5 || p[1] !== 'raw') return null;
  const cardProductId = p[4] === '' ? null : Number(p[4]);
  if (cardProductId !== null && !Number.isInteger(cardProductId)) return null;
  return { cardId: p[0], finish: p[2], language: p[3], cardProductId };
}

/**
 * La pieza que se ofrece está retenida por el freno: NO es `pending` (nunca «precio pendiente»), es «no ofrecida». PC-27: la respuesta pública
 * es la de una pieza no disponible (`409 ITEM_UNAVAILABLE`, `Item <folio> unavailable`, `details` vacío): el motivo y el SKU viajan en campos
 * NO serializados (`reason`, `skuKey`) y solo salen a log.
 */
export class CostFloorHeldException extends BusinessException {
  readonly reason = 'cost_floor_held' as const;
  constructor(
    readonly skuKey: string,
    folio?: string,
  ) {
    super('ITEM_UNAVAILABLE', HttpStatus.CONFLICT, folio ? `Item ${folio} unavailable` : 'Item unavailable', {});
  }
}

export function isCostFloorHeld(e: unknown): e is CostFloorHeldException {
  return e instanceof CostFloorHeldException;
}

/** ¿La decisión es un precio DEL DUEÑO (pieza, override, bounty)? `override` + `fixedDisplayCents` en una pieza raw es un mínimo liberado, no del dueño. */
export function isOwnerPriceDecision(d: Pick<SaleDecision, 'priceBasis' | 'fixedDisplayCents'>): boolean {
  return d.priceBasis === 'bounty' || (d.priceBasis === 'override' && d.fixedDisplayCents == null);
}

/** Resultado de evaluar una pieza con precio del dueño contra el costo de su SKU: `C` y `N(Po)`; `held` ⇔ `C ≥ umbral` y `N(Po) < C`. */
export function ownerPieceVerdict(po: number, c: number | null | undefined, cfg: CostFloorConfig): { held: boolean; netCents: number; lossCents: number; costCents: number } | null {
  if (c == null || c < cfg.minCostCents) return null;
  const net = netOfSaleCents(po, cfg);
  return { held: net < c, netCents: net, lossCents: c - net, costCents: c };
}

/**
 * Mínimo VIGENTE de una pieza liberada (HECHOS 2026-11-30, opción B «unificamos precio»): el `minPriceCents` del SKU si está `released` (la pieza lo
 * SIGUE en vivo: editarlo cambia el de la pieza); si no, su respaldo `releasedPriceCents`. El SKU sin mínimo NO adopta el de la pieza.
 */
export function pieceMinOf(sku: CostFloorSkuState | undefined, backupCents: number | null): number | null {
  return sku?.status === 'released' && sku.minPriceCents != null ? sku.minPriceCents : backupCents;
}

/** El precio `max(Pm, mínimo)` de una pieza liberada, SIEMPRE con base `override` y `P` fijo (así una fila ya ajustada vuelve igual y el SKU no la frena). `pm = null` ⇒ el mínimo. */
function atLeastMin(d: SaleDecision, min: number, pm: number | null, dials: IvaDials): SaleDecision {
  const p = Math.max(pm ?? 0, min);
  return { ...d, unitPriceCents: p, listPriceCents: listEquivalentCentsOf(p, dials), fixedDisplayCents: p, priceBasis: 'override' };
}

/**
 * El efecto del freno sobre la decisión de venta de UNA pieza. `mode ≠ on` ⇒ la misma decisión.
 *  - PRECIO DEL DUEÑO (pieza/override/bounty; HECHOS 2026-11-30): se evalúa con SU `Po` contra `C` de su SKU, sin importar el estado del SKU:
 *    `N(Po) < C` ⇒ `held`; `N(Po) ≥ C` ⇒ la misma decisión (empate vende). Ni `Pm` ni el mínimo del SKU aplican.
 *    Liberada (HECHOS «al mínimo el chiste es proteger margen»): mientras `Po` no cambie vende a `max(Pm, mínimo de la pieza)`, nunca a `Po`
 *    (`pmOfOwnerPiece` = `Pm` que mide `decide`; sin él, en filas, el mínimo).
 *  - Precio de mercado: `blocked` ⇒ lanza `held`; `released` ⇒ `P = max(P, mínimo)`: si domina el mínimo, base `override` con ese `P` fijo.
 * Idempotente: aplicarla dos veces da lo mismo (una fila ya ajustada vuelve igual).
 */
export function applyCostFloor(
  d: SaleDecision,
  item: Parameters<typeof skuKeyOfItem>[0] & { id?: string },
  ctx: CostFloorContext,
  dials: IvaDials,
  pmOfOwnerPiece: number | null = null,
): SaleDecision {
  if (ctx.mode !== 'on') return d;
  const key = skuKeyOfItem(item);
  if (key == null) return d;
  const rel = item.id != null ? ctx.pieces?.get(item.id) : undefined;
  const relMin = rel != null ? pieceMinOf(ctx.skus.get(key), rel.releasedPriceCents) : null;
  const fromMin = d.priceBasis === 'override' && d.fixedDisplayCents != null;
  if (rel != null && relMin != null) {
    // Fila de una pieza liberada (ya al mínimo): sube al mínimo de la pieza si hiciera falta; jamás `held` ni `blocked` del SKU.
    if (fromMin) return d.unitPriceCents >= relMin ? d : atLeastMin(d, relMin, null, dials);
    if (isOwnerPriceDecision(d) && d.unitPriceCents === rel.ownPriceCents) return atLeastMin(d, relMin, pmOfOwnerPiece, dials);
  }
  if (isOwnerPriceDecision(d)) {
    if (!ctx.cfg) return d;
    const v = ownerPieceVerdict(d.unitPriceCents, ctx.costs?.get(key), ctx.cfg);
    if (v == null || !v.held) return d;
    throw new CostFloorHeldException(key, (item as { folio?: string }).folio);
  }
  const st = ctx.skus.get(key);
  if (!st) return d;
  if (d.priceBasis !== 'market' && d.priceBasis !== 'floor' && !fromMin) return d;
  if (st.status === 'blocked') throw new CostFloorHeldException(key, (item as { folio?: string }).folio);
  const min = st.minPriceCents;
  if (min == null || d.unitPriceCents >= min) return d;
  return {
    ...d,
    unitPriceCents: min,
    listPriceCents: listEquivalentCentsOf(min, dials),
    fixedDisplayCents: min,
    priceBasis: 'override',
  };
}

/** ¿La decisión viene del mercado (no de un precio del dueño ni de un mínimo)? Es la base de `Pm`. */
export function isMarketDecision(d: Pick<SaleDecision, 'priceBasis'>): boolean {
  return d.priceBasis === 'market' || d.priceBasis === 'floor';
}

// ───────────────────────────────────── evaluación de UN SKU ─────────────────────────────────────

export interface ExistingCostFloorRow {
  status: CostFloorStatusT;
  minPriceCents: number | null;
  blockedSince: Date;
  releasedBy: string | null;
  releasedAt: Date | null;
  lastStockAt: Date;
  marketPriceCents: number;
  marketNetCents: number;
  estLossPerPieceCents: number;
  avgCostNetCents: number;
  minCostCents: number;
  maxCostCents: number;
  piecesCount: number;
  zeroCostPieces: number;
  belowCost: boolean;
}

export interface CostFloorRowData {
  status: CostFloorStatusT;
  avgCostNetCents: number;
  minCostCents: number;
  maxCostCents: number;
  zeroCostPieces: number;
  marketPriceCents: number;
  marketNetCents: number;
  estLossPerPieceCents: number;
  piecesCount: number;
  minPriceCents: number | null;
  belowCost: boolean;
  blockedSince: Date;
  releasedBy: string | null;
  releasedAt: Date | null;
  evaluatedAt: Date;
  lastStockAt: Date;
}

export type CostFloorEvalResult =
  | { action: 'none' }
  | { action: 'upsert'; row: CostFloorRowData; event: 'blocked' | null }
  | { action: 'delete'; event: 'recovered' };

/**
 * ⭐ La transición de UN SKU (§2), pura e idempotente. `marketPriceCents` = `Pm` (P normal con mercado) o `null` si no hay (datos dudosos o
 * proveedor caído: no se frena ni se libera; se CONSERVA el estado). Un `released` jamás vuelve a normal aquí (solo `revoke` o la purga).
 */
export function evaluateCostFloor(input: {
  stats: SkuCostStats;
  marketPriceCents: number | null;
  cfg: CostFloorConfig;
  existing: ExistingCostFloorRow | null;
  now: Date;
}): CostFloorEvalResult {
  const { stats, marketPriceCents: pm, cfg, existing, now } = input;
  const c = stats.avgCostNetCents;
  const hasStock = c != null;
  const base = (): Pick<CostFloorRowData, 'avgCostNetCents' | 'minCostCents' | 'maxCostCents' | 'zeroCostPieces' | 'piecesCount' | 'evaluatedAt'> => ({
    avgCostNetCents: c!,
    minCostCents: stats.minCostCents!,
    maxCostCents: stats.maxCostCents!,
    zeroCostPieces: stats.zeroCostPieces,
    piecesCount: stats.piecesCount,
    evaluatedAt: now,
  });
  const market = (): Pick<CostFloorRowData, 'marketPriceCents' | 'marketNetCents' | 'estLossPerPieceCents'> | null =>
    pm == null || c == null
      ? null
      : { marketPriceCents: pm, marketNetCents: netOfSaleCents(pm, cfg), estLossPerPieceCents: c - netOfSaleCents(pm, cfg) };

  if (!existing) {
    if (!hasStock || c < cfg.minCostCents || pm == null) return { action: 'none' };
    const m = market()!;
    if (m.marketNetCents >= c) return { action: 'none' };
    return {
      action: 'upsert',
      event: 'blocked',
      row: { ...base(), ...m, status: 'blocked', minPriceCents: null, belowCost: false, blockedSince: now, releasedBy: null, releasedAt: null, lastStockAt: now },
    };
  }

  if (existing.status === 'blocked') {
    if (!hasStock || c < cfg.minCostCents) return { action: 'delete', event: 'recovered' };
    if (pm == null) return { action: 'none' }; // sin mercado exhibible: se conserva
    const m = market()!;
    // Recuperación: N(Pm) ≥ C·(1 + margen) (enteros: sin flotantes sobre dinero).
    if (m.marketNetCents * 10_000 >= c * (10_000 + cfg.marginBps)) return { action: 'delete', event: 'recovered' };
    return {
      action: 'upsert',
      event: null,
      row: { ...base(), ...m, status: 'blocked', minPriceCents: null, belowCost: false, blockedSince: existing.blockedSince, releasedBy: null, releasedAt: null, lastStockAt: now },
    };
  }

  // released: pegajoso. Cambia C ⇒ `minPriceCents` NO se toca; solo `belowCost`.
  if (!hasStock) return { action: 'none' };
  const m = market();
  const belowCost = existing.minPriceCents != null && marginOfCents(existing.minPriceCents, c, cfg).marginCents < 0;
  return {
    action: 'upsert',
    event: null,
    row: {
      ...base(),
      ...(m ?? { marketPriceCents: existing.marketPriceCents, marketNetCents: existing.marketNetCents, estLossPerPieceCents: existing.estLossPerPieceCents }),
      status: 'released',
      minPriceCents: existing.minPriceCents,
      belowCost,
      blockedSince: existing.blockedSince,
      releasedBy: existing.releasedBy,
      releasedAt: existing.releasedAt,
      lastStockAt: now,
    },
  };
}

/** La fuente del contexto que `SaleDecisionService` consulta (la registra `CostFloorService`; sin fuente = freno inexistente). */
export interface CostFloorSource {
  contextFor(skuKeys: readonly string[], pieceIds?: readonly string[]): Promise<CostFloorContext>;
}
