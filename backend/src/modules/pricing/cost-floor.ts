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
}

/** Contexto vacío y apagado: restaura el comportamiento de antes del freno (y es el «crudo» con el que se mide `Pm`). */
export const COST_FLOOR_OFF: CostFloorContext = { mode: 'off', skus: new Map() };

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

/**
 * El efecto del freno sobre la decisión de venta de UNA pieza. `mode ≠ on` ⇒ la misma decisión. `blocked` ⇒ lanza `held` (salvo precios
 * del DUEÑO: pieza/override/bounty, exentos). `released` ⇒ `P = max(P, mínimo)`: si domina el mínimo, base `override` con ese `P` fijo.
 * Idempotente: aplicarla dos veces da lo mismo (una fila ya ajustada vuelve igual).
 */
export function applyCostFloor(
  d: SaleDecision,
  item: Parameters<typeof skuKeyOfItem>[0],
  ctx: CostFloorContext,
  dials: IvaDials,
): SaleDecision {
  if (ctx.mode !== 'on') return d;
  const key = skuKeyOfItem(item);
  const st = key == null ? undefined : ctx.skus.get(key);
  if (key == null || !st) return d;
  // Una decisión con `override` + `fixedDisplayCents` en una pieza raw la dejó un mínimo liberado (el precio de la pieza del dueño es `L`).
  const fromMin = d.priceBasis === 'override' && d.fixedDisplayCents != null;
  const marketDriven = d.priceBasis === 'market' || d.priceBasis === 'floor' || fromMin;
  if (!marketDriven) return d; // precio del dueño (pieza/override/bounty): no se evalúa, no se frena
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
  contextFor(skuKeys: readonly string[]): Promise<CostFloorContext>;
}
