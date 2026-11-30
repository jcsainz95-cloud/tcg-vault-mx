/**
 * §PISO-COSTO F0b — captura de costo (`docs/API_CONTRACT_MOTOR_PRECIO.md` §F0b).
 *
 *  - `GET  /admin/inventory/missing-cost?page` (super_admin) → piezas de la tienda con costo desconocido.
 *  - `PATCH /admin/inventory/:itemId/cost` `{costCents, ivaCents?, explicitZero?, idempotencyKey}`.
 *
 * ⛔ El front no calcula dinero: el neto (`netCostCents`) lo devuelve el servidor. Aquí solo se convierte lo que el
 * operador teclea (pesos) a centavos enteros y se arma el costo del alta (con «regalo» = 0 explícito).
 * Mocks: sin backend la lista vuelve vacía y la captura falla con aviso (como `suppliers.ts`).
 */
import { apiRequest } from '../api-client';
import { config } from '../config';
import type { CardLanguage, Finish } from '@/types/contract';

export interface MissingCostItemDTO {
  itemId: string;
  card: { id: string; name: string; setName: string | null; imageUrl: string | null };
  finish: Finish;
  language?: CardLanguage | null;
  condition: string | null;
  acquiredAt: string;
  source: string | null;
  currentCostCents: number | null;
}

export interface MissingCostPageDTO {
  items: MissingCostItemDTO[];
  total: number;
}

export interface SetItemCostBody {
  costCents: number;
  ivaCents?: number;
  explicitZero?: boolean;
  idempotencyKey: string;
}

export interface SetItemCostResponse {
  itemId: string;
  costCents: number;
  netCostCents: number;
  previous: { costCents: number | null; ivaCents: number; costExplicit: boolean };
}

export const MISSING_COST_KEY = ['admin-missing-cost'] as const;

export function getMissingCost(page = 1): Promise<MissingCostPageDTO> {
  if (config.useMocks) return Promise.resolve({ items: [], total: 0 });
  return apiRequest<MissingCostPageDTO>(`/admin/inventory/missing-cost?page=${page}`);
}

export function setItemCost(itemId: string, body: SetItemCostBody): Promise<SetItemCostResponse> {
  if (config.useMocks) return Promise.reject(new Error('Mock: la captura de costo necesita backend.'));
  return apiRequest<SetItemCostResponse>(`/admin/inventory/${encodeURIComponent(itemId)}/cost`, {
    method: 'PATCH',
    body,
  });
}

/** Pesos tecleados → centavos enteros. Vacío o no numérico o negativo ⇒ `null`. Admite «$» y comas de millar. */
export function parseCostPesos(raw: string): number | null {
  const clean = raw.replace(/[\s,$]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [int, dec = ''] = clean.split('.');
  return Number(int) * 100 + Number(dec.padEnd(2, '0'));
}

/**
 * Costo del alta «compra»: `{ cents }` o `null` si falta. «Regalo» ⇒ 0 explícito (el ÚNICO camino a 0); sin regalo,
 * el campo vacío o «0» NO es un costo (se pide el importe o marcar «regalo»).
 */
export function acquisitionCostFor(priceInput: string, gift: boolean): { cents: number } | null {
  if (gift) return { cents: 0 };
  const cents = parseCostPesos(priceInput);
  return cents == null || cents <= 0 ? null : { cents };
}
