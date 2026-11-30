/**
 * §PISO-COSTO F3 — freno por costo (`docs/API_CONTRACT_PISO_COSTO.md` §4, todos `super_admin`).
 *
 *  - `GET  /admin/cost-floor/skus?status&page` → lista de SKU frenados/liberados + totales + `mode`.
 *  - `GET  /admin/cost-floor/skus/:skuKey/simulate?priceCents=` → margen del precio tecleado.
 *  - `POST /admin/cost-floor/skus/:skuKey/release` `{priceCents, confirmLoss?, idempotencyKey}`.
 *  - `POST /admin/cost-floor/skus/:skuKey/revoke` `{}`.
 *
 * ⛔ El front NO calcula dinero (PC-20): costo, equilibrio, sugerido, neto y margen vienen del servidor; aquí solo se
 * convierte lo tecleado (pesos) a centavos enteros. Mocks: sin backend la lista vuelve vacía en modo prueba.
 */
import { apiRequest } from '../api-client';
import { config } from '../config';
import type { CardLanguage, Finish } from '@/types/contract';

export type CostFloorMode = 'off' | 'shadow' | 'on';
export type CostFloorStatus = 'blocked' | 'released';

export interface CostFloorSkuDTO {
  skuKey: string;
  card: { id: string; name: string; setName: string | null; imageUrl: string | null };
  finish: Finish;
  language?: CardLanguage | null;
  ligaLabel?: string | null;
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
  status: CostFloorStatus;
  minPriceCents?: number | null;
  belowCost?: boolean;
  expiresInDays?: number | null;
  blockedSince: string | null;
  suspect: boolean;
}

/** §4 informativo: precio puesto a mano por el dueño que queda bajo costo (solo `page=1`, ≤ 200). */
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

/** §4 informativo: venta con código de descuento que quedó bajo costo (últimos 30 días, ≤ 200). */
export interface DiscountBelowCostDTO {
  orderId: string;
  code: string;
  skuKey: string;
  cardName: string;
  paidCents: number;
  netCents: number;
  costCents: number;
  lossCents: number;
  at: string;
}

export const COST_FLOOR_PAGE_SIZE = 50;

export interface CostFloorListDTO {
  items: CostFloorSkuDTO[];
  totals: {
    blocked: number;
    released: number;
    estLossTotalCents: number;
    /** Solo vienen en `page=1`. */
    ownerBelowCostCount?: number;
    discountBelowCostCount?: number;
  };
  mode: CostFloorMode;
  page: number;
  pageSize: number;
  /** Total del filtro (no de la página). */
  total: number;
  /** Solo en `page=1`. */
  ownerBelowCost?: OwnerBelowCostDTO[];
  discountBelowCost?: DiscountBelowCostDTO[];
}

export interface CostFloorSimulationDTO {
  avgCostNetCents: number;
  piecesCount: number;
  marketPriceCents: number;
  breakevenCents: number;
  suggestedPriceCents: number;
  suggestMarginBps: number;
  at: { priceCents: number; netCents: number; marginCents: number; marginBps: number; positive: boolean };
}

export interface CostFloorReleaseBody {
  /** Centavos, SIEMPRE múltiplo de 100 (pesos enteros ×100; si no, 422 `COST_FLOOR_PRICE_INVALID`). */
  priceCents: number;
  confirmLoss?: boolean;
  idempotencyKey: string;
}

export interface CostFloorReleaseResponse {
  status: 'released';
  minPriceCents: number;
  belowCost: boolean;
  estLossPerPieceCents: number;
  marginCents: number;
  marginBps: number;
}

export const COST_FLOOR_KEY = ['admin-cost-floor'] as const;

const sku = (skuKey: string) => encodeURIComponent(skuKey);

export function getCostFloorSkus(status: CostFloorStatus | 'all' = 'all', page = 1): Promise<CostFloorListDTO> {
  if (config.useMocks) {
    return Promise.resolve({
      items: [],
      totals: { blocked: 0, released: 0, estLossTotalCents: 0, ownerBelowCostCount: 0, discountBelowCostCount: 0 },
      mode: 'shadow',
      page,
      pageSize: COST_FLOOR_PAGE_SIZE,
      total: 0,
      ownerBelowCost: [],
      discountBelowCost: [],
    });
  }
  return apiRequest<CostFloorListDTO>(`/admin/cost-floor/skus?status=${status}&page=${page}`);
}

export function simulateCostFloor(skuKey: string, priceCents: number): Promise<CostFloorSimulationDTO> {
  if (config.useMocks) return Promise.reject(new Error('Mock: la simulación necesita backend.'));
  return apiRequest<CostFloorSimulationDTO>(`/admin/cost-floor/skus/${sku(skuKey)}/simulate?priceCents=${priceCents}`);
}

export function releaseCostFloorSku(skuKey: string, body: CostFloorReleaseBody): Promise<CostFloorReleaseResponse> {
  if (config.useMocks) return Promise.reject(new Error('Mock: liberar necesita backend.'));
  return apiRequest<CostFloorReleaseResponse>(`/admin/cost-floor/skus/${sku(skuKey)}/release`, { method: 'POST', body });
}

/** 200 con `{status:'blocked'|'normal'}`; idempotente (sobre un SKU no liberado devuelve su estado actual). */
export function revokeCostFloorSku(skuKey: string): Promise<unknown> {
  if (config.useMocks) return Promise.reject(new Error('Mock: quitar el mínimo necesita backend.'));
  return apiRequest<unknown>(`/admin/cost-floor/skus/${sku(skuKey)}/revoke`, { method: 'POST', body: {} });
}
