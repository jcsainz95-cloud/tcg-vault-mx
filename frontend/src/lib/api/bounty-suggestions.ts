/**
 * §BOUNTY-SUGERENCIAS — `docs/API_CONTRACT_BOUNTY_SUGERENCIAS.md` §3 (solo `super_admin`, solo lectura).
 * Con `one` devuelve 0 o 1 fila (así se re-lee ESA fila al abrir y al confirmar).
 * ⛔ El front no calcula el precio sugerido ni ninguna cifra de dinero: todo viene del servidor.
 */
import { apiRequest } from '../api-client';
import type { BountySuggestionsResponse, Finish } from '@/types/contract';

export interface BountySuggestionKey {
  cardId: string;
  finish: Finish;
}

/** Lo cablea `lib/api.ts` (el único que importa `lib/mock`); `null` = ir al servidor. */
type BountySuggestionsMock = (one?: BountySuggestionKey) => Promise<BountySuggestionsResponse> | null;
let mockImpl: BountySuggestionsMock | null = null;
export function registerBountySuggestionsMock(impl: BountySuggestionsMock): void {
  mockImpl = impl;
}

export function getBountySuggestions(one?: BountySuggestionKey): Promise<BountySuggestionsResponse> {
  const mocked = mockImpl?.(one);
  if (mocked) return mocked;
  return apiRequest<BountySuggestionsResponse>('/admin/pricing/bounty-suggestions', {
    query: one ? { cardId: one.cardId, finish: one.finish } : undefined,
  });
}
