/**
 * Simulación de `GET /admin/pricing/bounty-suggestions` (§BOUNTY-SUGERENCIAS §3). Datos inventados.
 * Comparte el almacén de controles con el `PUT` y la lista simulados: una variante con bounty encendido
 * deja de sugerirse, y el historial de compras sale del mismo almacén.
 *
 * Interruptor para recorridos, solo en la compilación de mocks: `localStorage['tcg.mock.bountySuggestions']`
 * = JSON `{ scenario?: 'error' | 'empty' | 'warnings', patch?: { "cardId|finish": campos }, gone?: ["cardId|finish"] }`.
 */
import { ApiClientError } from '@/lib/api-client';
import type { BountySuggestionRowDTO, BountySuggestionsResponse, Finish } from '@/types/contract';
import {
  mockCards,
  mockMarketReferenceForVariant,
  mockSuggestedBuyCents,
  mockVariantControlsStore,
  variantControlsKey,
} from './fixtures';

interface Switches {
  scenario?: 'error' | 'empty' | 'warnings';
  patch?: Record<string, Partial<BountySuggestionRowDTO>>;
  gone?: string[];
}

function switches(): Switches {
  if (typeof window === 'undefined') return {};
  return JSON.parse(window.localStorage.getItem('tcg.mock.bountySuggestions') ?? '{}') as Switches;
}

/** [cardId, finish, vendidas, en inventario, lista de deseos, búsquedas] */
type Seed = [string, Finish, number, number, number, number];

const SEEDS: Seed[] = [
  ['c-eevee', 'normal', 6, 0, 3, 4],
  ['c-blastoise', 'holofoil', 4, 1, 1, 0],
  ['c-machamp', 'normal', 3, 0, 0, 2],
  ['c-eevee', 'reverse_holo', 2, 1, 0, 0],
  ['c-machamp', 'reverse_holo', 1, 1, 0, 0],
  ['c-blastoise', 'normal', 0, 0, 2, 1],
  // Relleno hasta 25 sugeribles (criterio 13: 5 a la vista y «Ver más (20)»).
  ...Array.from({ length: 19 }, (_, i): Seed => [`c-cel25-${i + 1}`, 'holofoil', 1, 1, 0, 0]),
];

function toRow([cardId, finish, soldPieces, onHandQty, wishlistCustomers, searchPeople]: Seed, i: number) {
  const card = mockCards.find((c) => c.id === cardId);
  const control = mockVariantControlsStore.get(variantControlsKey(cardId, 'raw', 'raw:NM', finish));
  if (!card || control?.bountyEnabled) return null;
  // Las cartas de relleno no tienen referencia en los fixtures: cifras inventadas.
  const marketCents = mockMarketReferenceForVariant(cardId, finish) ?? 20_000 - i * 100;
  const curveQuoteCents = mockSuggestedBuyCents(cardId, finish) ?? 12_000 - i * 100;
  if (curveQuoteCents >= marketCents) return null;
  const half = Math.ceil((curveQuoteCents + marketCents) / 2);
  const row: BountySuggestionRowDTO = {
    cardId,
    finish,
    name: card.name,
    number: card.number,
    setName: card.setName,
    imageSmallUrl: card.imageSmallUrl,
    soldPieces,
    onHandQty,
    wishlistCustomers,
    searchPeople,
    marketCents,
    marketCapturedDate: '2026-12-26',
    curveQuoteCents,
    suggestedPriceCents: Math.min(marketCents, Math.ceil(half / 100) * 100),
    wantedQty: 2,
    priorAcquiredQty: control?.bountyAcquiredQty ?? 0,
  };
  return row;
}

/** `cardId` y `finish` filtran por separado; vacío es como ausente (§3). */
export function mockBountySuggestions(one?: { cardId?: string; finish?: Finish }): BountySuggestionsResponse {
  const { scenario, patch = {}, gone = [] } = switches();
  if (scenario === 'error') throw new ApiClientError(500, { code: 'INTERNAL', message: 'mock' });
  const rows = (scenario === 'empty' ? [] : SEEDS)
    .map(toRow)
    .filter((r): r is BountySuggestionRowDTO => r !== null)
    .filter((r) => !gone.includes(`${r.cardId}|${r.finish}`))
    .map((r) => ({ ...r, ...patch[`${r.cardId}|${r.finish}`] }))
    .filter((r) => !one?.cardId || r.cardId === one.cardId)
    .filter((r) => !one?.finish || r.finish === one.finish);
  const warn = scenario === 'warnings';
  return {
    generatedAt: new Date().toISOString(),
    salesWindowDays: 90,
    searchWindowDays: 30,
    sources: { sales: warn ? 'error' : 'ok', wishlist: warn ? 'error' : 'ok', search: warn ? 'off' : 'ok' },
    skipped: { noMarket: 3, ruleAboveMarket: 2, manualBuyPrice: 1 },
    rows,
  };
}

// Centinela PROPIO de este módulo (un literal, no un import): si llegara a un build sin mocks, lo caza `postbuild`. Ver sentinel.ts.
(globalThis as { __thMockBundle?: string }).__thMockBundle = 'th-mock-bundle-sentinel-5c1e';
