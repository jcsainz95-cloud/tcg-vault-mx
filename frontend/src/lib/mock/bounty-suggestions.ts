/**
 * Simulación de `GET /admin/pricing/bounty-suggestions` (§BOUNTY-SUGERENCIAS §3). Datos inventados.
 * Comparte el almacén de controles con el `PUT` y la lista simulados: una variante con bounty encendido
 * deja de sugerirse, y el historial de compras sale del mismo almacén.
 *
 * Interruptor para recorridos, solo en la compilación de mocks: `localStorage['tcg.mock.bountySuggestions']`
 * = JSON `{ scenario?: 'error' | 'empty' | 'warnings', patch?: { "cardId|finish": campos }, gone?: ["cardId|finish"],
 *          put?: 'lost' | 'http500' }` (`put`: el guardado se APLICA y la respuesta no llega o es un `500`).
 */
import { ApiClientError } from '@/lib/api-client';
import type { BountySuggestionRowDTO, BountySuggestionsResponse, Finish, VariantControlsRequest } from '@/types/contract';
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
  put?: 'lost' | 'http500';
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

/** Lo que la simulación no sugiere, por motivo: pasa los mismos filtros que las filas (§3). */
const SKIPPED: [string, Finish, keyof BountySuggestionsResponse['skipped']][] = [
  ['c-pikachu', 'normal', 'noMarket'],
  ['c-pikachu', 'reverse_holo', 'noMarket'],
  ['c-charizard', 'holofoil', 'noMarket'],
  ['c-charizard', 'normal', 'ruleAboveMarket'],
  ['c-mewtwo', 'holofoil', 'ruleAboveMarket'],
  ['c-gyarados', 'holofoil', 'manualBuyPrice'],
];

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const FINISHES: readonly Finish[] = ['normal', 'reverse_holo', 'holofoil', 'first_edition_holofoil', 'first_edition'];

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

/** `cardId` y `finish` filtran por separado; vacío o solo espacios es como ausente (§3). */
export function mockBountySuggestions(one?: { cardId?: string; finish?: Finish }): BountySuggestionsResponse {
  const { scenario, patch = {}, gone = [] } = switches();
  // Mismo orden que el servidor: primero la forma de los filtros (los de control, antes de recortar).
  if (one?.cardId !== undefined && (one.cardId.length > 200 || CONTROL_CHARS.test(one.cardId))) {
    throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'invalid cardId', details: { field: 'cardId' } });
  }
  if (one?.finish?.trim() && !FINISHES.includes(one.finish)) {
    throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'invalid finish', details: { field: 'finish' } });
  }
  const cardId = one?.cardId?.trim() ? one.cardId : undefined;
  const finish = one?.finish?.trim() ? one.finish : undefined;
  const passes = (v: { cardId: string; finish: Finish }) =>
    (!cardId || v.cardId === cardId) && (!finish || v.finish === finish);
  if (scenario === 'error') throw new ApiClientError(500, { code: 'INTERNAL', message: 'mock' });
  const skipped = { noMarket: 0, ruleAboveMarket: 0, manualBuyPrice: 0 };
  for (const [id, f, reason] of SKIPPED) if (passes({ cardId: id, finish: f })) skipped[reason] += 1;
  const rows = (scenario === 'empty' ? [] : SEEDS)
    .map(toRow)
    .filter((r): r is BountySuggestionRowDTO => r !== null)
    .filter((r) => !gone.includes(`${r.cardId}|${r.finish}`))
    .map((r) => ({ ...r, ...patch[`${r.cardId}|${r.finish}`] }))
    .filter(passes);
  const warn = scenario === 'warnings';
  return {
    generatedAt: new Date().toISOString(),
    salesWindowDays: 90,
    searchWindowDays: 30,
    sources: { sales: warn ? 'error' : 'ok', wishlist: warn ? 'error' : 'ok', search: warn ? 'off' : 'ok' },
    skipped,
    rows,
  };
}

const MAX_CENTS = 2_147_483_647;
const isCents = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= MAX_CENTS;
const invalid = (message: string, details?: Record<string, unknown>) =>
  new ApiClientError(422, { code: 'VALIDATION_ERROR', message, details });

/**
 * El bloque `bounty` del `PUT` simulado, con los rechazos de `variant-controls.service.ts` (`mergeBounty`).
 * `null` = se acepta. La regla de la tarifa es la de `isBountyEffective`: superar la tarifa, o igualar el
 * mercado cuando la tarifa ya lo alcanza; sin tarifa resuelta se acepta.
 */
export function mockBountyRejection(cardId: string, finish: Finish, req: VariantControlsRequest): ApiClientError | null {
  const bounty: unknown = req.bounty;
  if (bounty === undefined || bounty === null) return null;
  if (typeof bounty !== 'object' || Array.isArray(bounty)) return invalid('bounty must be an object or null');
  if ((req.productType ?? 'raw') !== 'raw') return invalid('bounty is only supported for productType=raw');
  const b = bounty as { enabled?: unknown; priceCents?: unknown; targetQty?: unknown };
  if (typeof b.enabled !== 'boolean') return invalid('bounty.enabled must be a boolean');
  if (b.priceCents !== undefined && !isCents(b.priceCents)) return invalid('bounty.priceCents must be positive cents');
  const current = mockVariantControlsStore.get(variantControlsKey(cardId, 'raw', 'raw:NM', finish));
  const badTarget =
    b.targetQty !== undefined && b.targetQty !== null && !(Number.isInteger(b.targetQty) && (b.targetQty as number) >= 1);
  if (!b.enabled) return badTarget ? invalid('bounty.targetQty must be an integer >= 1 or null') : null;
  const price = (b.priceCents as number | undefined) ?? current?.bountyPriceCents ?? null;
  if (price == null || price <= 0) {
    return new ApiClientError(422, { code: 'BOUNTY_PRICE_REQUIRED', message: 'bounty requires explicit price' });
  }
  if (badTarget || b.targetQty === null) {
    return new ApiClientError(422, { code: 'BOUNTY_TARGET_REQUIRED', message: 'bounty.targetQty (integer >= 1) is required' });
  }
  const rate = mockSuggestedBuyCents(cardId, finish);
  const market = mockMarketReferenceForVariant(cardId, finish);
  if (rate != null && !(price > rate || (market != null && price >= market))) {
    return new ApiClientError(422, {
      code: 'BOUNTY_BELOW_RULE',
      message: 'bounty price must beat the effective floor min(curve, market)',
      // Las mismas claves que manda el servidor: la pantalla pinta esa tarifa.
      details: { curveQuoteCents: rate, marketMxnCents: market, priceCents: price },
    });
  }
  return null;
}

/** Fallo simulado DESPUÉS de aplicar el guardado (criterio 19). */
export function mockBountyPutFault(): Error | null {
  const { put } = switches();
  if (put === 'lost') return new TypeError('Failed to fetch');
  if (put === 'http500') return new ApiClientError(500, { code: 'INTERNAL', message: 'mock' });
  return null;
}

// Centinela PROPIO de este módulo (un literal, no un import): si llegara a un build sin mocks, lo caza `postbuild`. Ver sentinel.ts.
(globalThis as { __thMockBundle?: string }).__thMockBundle = 'th-mock-bundle-sentinel-5c1e';
