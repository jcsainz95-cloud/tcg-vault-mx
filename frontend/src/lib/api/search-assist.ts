/**
 * §BUSCADOR (docs/API_CONTRACT_BUSCADOR.md §2) — `GET /catalog/search-assist?q=` (público, throttle 30/min/IP).
 * Se llama UNA vez por término (≥3 letras, solo `q`); `in_stock` = hay resultados y `notForSale` trae las que no. ⛔ Lista blanca: `notForSale` no trae precio, disponibilidad ni
 * `inventoryItemId`; el front no los inventa. Sin eco de `q` en la respuesta.
 * Mocks (`config.useMocks`): `none`, salvo los términos de demostración `gengarr` / `bulbasaur`.
 */
import { apiRequest } from '../api-client';
import { config } from '../config';
import type { Finish } from '@/types/contract';

export type SearchAssistState = 'none' | 'did_you_mean' | 'out_of_stock' | 'in_stock';

export interface NotForSaleCardDTO {
  cardId: string;
  name: string;
  setName: string;
  number: string;
  imageSmallUrl: string | null;
  finishes: Finish[];
}

export interface SearchAssistResponse {
  state: SearchAssistState;
  suggestion: { name: string; inStockCount: number; catalogCount: number } | null;
  alternatives: string[];
  notForSale: NotForSaleCardDTO[];
}

function mockResponse(q: string): SearchAssistResponse {
  const k = q.trim().toLowerCase();
  if (k === 'gengarr') {
    return { state: 'did_you_mean', suggestion: { name: 'Gengar', inStockCount: 3, catalogCount: 3 }, alternatives: [], notForSale: [] };
  }
  if (k === 'bulbasaur') {
    return {
      state: 'out_of_stock',
      suggestion: { name: 'Bulbasaur', inStockCount: 0, catalogCount: 1 },
      alternatives: [],
      notForSale: [
        { cardId: 'mock-bulbasaur-1', name: 'Bulbasaur', setName: 'Scarlet & Violet 151', number: '001', imageSmallUrl: null, finishes: ['normal', 'reverse_holo'] },
      ],
    };
  }
  return { state: 'none', suggestion: null, alternatives: [], notForSale: [] };
}

export async function getSearchAssist(q: string): Promise<SearchAssistResponse> {
  if (config.useMocks) return Promise.resolve(mockResponse(q));
  return apiRequest<SearchAssistResponse>('/catalog/search-assist', { query: { q } });
}
