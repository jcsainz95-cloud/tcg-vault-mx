/**
 * §PISO-COSTO F3 — freno por costo (`docs/API_CONTRACT_PISO_COSTO.md` §4, todos `super_admin`).
 *
 *  - `GET  /admin/cost-floor/skus?status&page` → lista de SKU frenados/liberados + totales + `mode`.
 *  - `GET  /admin/cost-floor/skus/:skuKey/simulate?priceCents=` → margen del precio tecleado.
 *  - `POST /admin/cost-floor/skus/:skuKey/release` `{priceCents, confirmLoss?, idempotencyKey}`.
 *  - `POST /admin/cost-floor/skus/:skuKey/revoke` `{}`.
 *  - `POST /admin/cost-floor/pieces/:pieceId/revoke` `{}` (PC-26). y `.../release` `{priceCents?, confirmLoss?, idempotencyKey}`; `simulate?pieceId=`.
 *
 * ⛔ El front NO calcula dinero (PC-20): costo, equilibrio, sugerido, neto y margen vienen del servidor; aquí solo se
 * convierte lo tecleado (pesos) a centavos enteros. Mocks: sin backend la lista vuelve vacía en modo prueba.
 */
import { apiRequest } from '../api-client';
import { config } from '../config';
import type { CardLanguage, Finish } from '@/types/contract';

export type CostFloorMode = 'off' | 'shadow' | 'on';
export type CostFloorStatus = 'blocked' | 'released';

export type CostFloorKind = 'sku' | 'piece';
export type CostFloorKindFilter = CostFloorKind | 'all';

interface CostFloorItemBase {
  /** `skuKey` o `pieceId` según `kind`. */
  id: string;
  skuKey: string;
  card: { id: string; name: string; setName: string | null; imageUrl: string | null };
  finish: Finish;
  language?: CardLanguage | null;
  ligaLabel?: string | null;
  avgCostNetCents: number;
  /** Sin mercado: `null` (el panel pinta «—», nunca 0). */
  marketPriceCents: number | null;
  marketNetCents: number | null;
  estLossPerPieceCents: number | null;
  estLossTotalCents: number | null;
  /** En pieza, `blocked` = frenada. En modo prueba lo dice `mode`. */
  status: CostFloorStatus;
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
  expiresInDays?: number | null;
  blockedSince: string | null;
  suspect: boolean;
}

/** Pieza con precio puesto a mano por el dueño (chip «Precio tuyo»). Se libera al MÍNIMO, nunca a `ownPriceCents`. */
export interface CostFloorPieceDTO extends CostFloorItemBase {
  kind: 'piece';
  source: 'piece' | 'override' | 'bounty';
  ownPriceCents: number;
  netCents: number;
  /** Estado de su SKU (PC-32). */
  skuStatus?: 'normal' | 'blocked' | 'released';
  /** `sku` = sigue el mínimo vigente de su SKU (el modal solo lo muestra); `own` = mínimo propio de la pieza. */
  minSource?: 'sku' | 'own' | null;
}

export type CostFloorItemDTO = CostFloorSkuDTO | CostFloorPieceDTO;

/** §4 informativo: venta con código de descuento que quedó bajo costo (últimos 30 días, ≤ 200). */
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

export const COST_FLOOR_PAGE_SIZE = 50;

export interface CostFloorListDTO {
  items: CostFloorItemDTO[];
  totals: {
    blocked: number;
    released: number;
    blockedPieces?: number;
    releasedPieces?: number;
    estLossTotalCents: number;
    /** Solo en `page=1`. */
    discountBelowCostCount?: number;
  };
  mode: CostFloorMode;
  page: number;
  pageSize: number;
  /** Total del filtro (no de la página). */
  total: number;
  /** Solo en `page=1`. */
  discountBelowCost?: DiscountBelowCostDTO[];
}

export interface CostFloorSimulationDTO {
  avgCostNetCents: number;
  piecesCount: number;
  marketPriceCents: number | null;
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

export function getCostFloorSkus(
  status: CostFloorStatus | 'all' = 'all',
  page = 1,
  kind: CostFloorKindFilter = 'all',
): Promise<CostFloorListDTO> {
  if (config.useMocks) {
    return Promise.resolve({
      items: [],
      totals: { blocked: 0, released: 0, blockedPieces: 0, releasedPieces: 0, estLossTotalCents: 0, discountBelowCostCount: 0 },
      mode: 'shadow',
      page,
      pageSize: COST_FLOOR_PAGE_SIZE,
      total: 0,
      discountBelowCost: [],
    });
  }
  return apiRequest<CostFloorListDTO>(`/admin/cost-floor/skus?status=${status}&kind=${kind}&page=${page}`);
}

export interface CostFloorCountDTO {
  mode: 'off' | 'shadow' | 'on';
  blocked: number;
  released: number;
  blockedPieces: number;
  releasedPieces: number;
}

/** PC-37: conteo barato (super_admin) para insignias; la insignia SOLO llama aquí, nunca al listado. */
export function getCostFloorCount(): Promise<CostFloorCountDTO> {
  if (config.useMocks) return Promise.resolve({ mode: 'shadow', blocked: 0, released: 0, blockedPieces: 0, releasedPieces: 0 });
  return apiRequest<CostFloorCountDTO>('/admin/cost-floor/count');
}

/** `pieceId`: simula para una pieza con precio del dueño frenada (usa el costo de su SKU aunque no tenga fila). */
export function simulateCostFloor(skuKey: string, priceCents: number, pieceId?: string): Promise<CostFloorSimulationDTO> {
  if (config.useMocks) return Promise.reject(new Error('Mock: la simulación necesita backend.'));
  return apiRequest<CostFloorSimulationDTO>(`/admin/cost-floor/skus/${sku(skuKey)}/simulate?priceCents=${priceCents}${pieceId ? `&pieceId=${encodeURIComponent(pieceId)}` : ''}`);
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

const piece = (pieceId: string) => encodeURIComponent(pieceId);

/** Libera UNA pieza al MÍNIMO (nunca a su precio a mano). `priceCents` solo si su SKU no está liberado (si no, 422 `COST_FLOOR_PRICE_INVALID`). */
export function releaseCostFloorPiece(
  pieceId: string,
  body: { priceCents?: number; confirmLoss?: boolean; idempotencyKey: string },
): Promise<CostFloorReleaseResponse> {
  if (config.useMocks) return Promise.reject(new Error('Mock: liberar necesita backend.'));
  return apiRequest<CostFloorReleaseResponse>(`/admin/cost-floor/pieces/${piece(pieceId)}/release`, { method: 'POST', body });
}

/** 200 `{status:'held'|'normal'}`; reevalúa en el acto; idempotente. */
export function revokeCostFloorPiece(pieceId: string): Promise<unknown> {
  if (config.useMocks) return Promise.reject(new Error('Mock: quitar la liberación necesita backend.'));
  return apiRequest<unknown>(`/admin/cost-floor/pieces/${piece(pieceId)}/revoke`, { method: 'POST', body: {} });
}
