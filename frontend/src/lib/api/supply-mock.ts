/**
 * Simulado de «Proveedores» con «Precios con evidencia» (§PROVEEDORES-ANCLA). SOLO modo demo (`config.useMocks`).
 *
 * Se enciende con `localStorage['tcg.mock.supply']` = `market` | `checked` | `unchecked`; sin esa clave todo devuelve
 * `null` y el cliente se comporta como antes (listas vacías, mutaciones sin backend).
 * Formas y códigos: los de `backend/src/modules/supply/supply-views.ts` y `supply-pricing.service.ts` (`assertWithinCap`).
 * Las cifras son las del contrato §5 (mercado 74160, comprobado 14832, 70 %) y van ESCRITAS: el front no calcula precios.
 */
import { ApiClientError } from '../api-client';
import type { Finish } from '@/types/contract';
import type {
  CreateSupplyRequestBody,
  MarketCheck,
  OfferStatus,
  PriceBasis,
  PurchaseStatus,
  RequestStatus,
  SupplyCard,
  SupplyCardHit,
  SupplyOfferAdmin,
  SupplyPurchase,
  SupplyRequestAdmin,
} from './suppliers';
import type { SuggestionStatus, SupplySuggestion } from './supply-suggestions';

export const SUPPLY_MOCK_KEY = 'tcg.mock.supply';
/** Aparte del escenario: añade una oferta sobre una solicitud ya cubierta (§8, criterio 19). */
export const SUPPLY_MOCK_COVERED_KEY = 'tcg.mock.supply.covered';

function scenario(): PriceBasis | null {
  if (typeof window === 'undefined') return null;
  const v = window.localStorage.getItem(SUPPLY_MOCK_KEY);
  return v === 'market' || v === 'checked' || v === 'unchecked' ? v : null;
}

/** `ref` (base del %), `cap` (tope) y lo que sale de ellos, por caso de la tabla §1 del contrato. */
const PRICE = {
  market: { ref: 74160, cap: 74160, suggested: 51900, pctOfFixed: 6998, pctOfSuggested: 1389 },
  checked: { ref: 14832, cap: 14832, suggested: 10300, pctOfFixed: 34992, pctOfSuggested: 6944 },
  unchecked: { ref: null, cap: 74160, suggested: null, pctOfFixed: null, pctOfSuggested: null },
} as const;

const card = (cardId: string, name: string, number: string): SupplyCard => ({
  cardId, name, nameEs: null, number, setId: 'mock-set', setName: 'Set de muestra', imageUrl: null, rarity: null, finish: 'holofoil',
});
const CARD_A = card('mock-card', 'Carta de muestra A', '1');
const CARD_B = card('mock-card-b', 'Carta de muestra B', '2');
const STORE = { id: 'mock-store', businessName: 'Tienda de muestra' };
const FUTURE = '2099-01-01T00:00:00Z';
const CREATED = '2026-12-01T00:00:00Z';

const fail = (status: number, code: string, details?: Record<string, unknown>) =>
  Promise.reject(new ApiClientError(status, { code, message: code, details }));

const capError = (s: PriceBasis) => (s === 'checked' ? 'ABOVE_CHECKED_CAP' : 'ABOVE_MARKET_CAP');

function request(s: PriceBasis, id: string, c: SupplyCard, over: { fixed: number | null }): SupplyRequestAdmin {
  const p = PRICE[s];
  const unitCents = over.fixed ?? p.suggested;
  return {
    id, card: c, minCondition: 'NM', qtyWanted: 2, qtyReserved: 0, qtyReceived: 0, qtyOpen: 2,
    pctBps: over.fixed == null ? 7000 : null,
    unitCents,
    fixedPrice: over.fixed != null,
    marketCents: p.ref,
    capCents: p.cap,
    priceBasis: s,
    aboveCap: unitCents != null && unitCents > p.cap,
    status: 'open', source: 'manual', expiresAt: FUTURE, createdAt: CREATED, offersCount: 1, bestOfferUnitCents: unitCents,
  };
}

/** A: por porcentaje. B: precio fijo de 51900 (arriba del comprobado, dentro del mercado). En `unchecked`, C: fijo arriba del mercado. */
function requests(s: PriceBasis): SupplyRequestAdmin[] {
  const rows = [request(s, 'mock-req-a', CARD_A, { fixed: null }), request(s, 'mock-req-b', CARD_B, { fixed: 51900 })];
  if (s === 'unchecked') rows.push(request(s, 'mock-req-c', card('mock-card-c', 'Carta de muestra C', '3'), { fixed: 80000 }));
  return rows;
}

export function mockRequests(status?: RequestStatus): SupplyRequestAdmin[] | null {
  const s = scenario();
  return s ? requests(s).filter((r) => !status || r.status === status) : null;
}

export function mockCardSearch(): SupplyCardHit[] | null {
  if (!scenario()) return null;
  return [{ cardId: CARD_A.cardId, name: CARD_A.name, number: CARD_A.number, setName: CARD_A.setName, imageUrl: null, finishes: ['holofoil'] }];
}

export function mockMarketCheck(cardId: string, finish: Finish): Promise<MarketCheck> | null {
  const s = scenario();
  if (!s) return null;
  const p = PRICE[s];
  return Promise.resolve({
    cardId, finish, marketCents: p.ref, hasMarket: p.ref != null, capCents: p.cap, priceBasis: s, defaultPctBps: 7000, suggestedUnitCents: p.suggested,
  });
}

export function mockCreateRequest(body: CreateSupplyRequestBody): Promise<SupplyRequestAdmin> | null {
  const s = scenario();
  if (!s) return null;
  const fixed = body.fixedUnitCents ?? null;
  if (PRICE[s].ref == null && fixed == null) return fail(422, 'NO_CHECKED_PRICE');
  if (fixed != null && fixed > PRICE[s].cap) return fail(422, capError(s));
  return Promise.resolve(request(s, 'mock-req-new', CARD_A, { fixed }));
}

export function mockPatchRequest(id: string, body: { pctBps?: number; fixedUnitCents?: number }): Promise<SupplyRequestAdmin> | null {
  const s = scenario();
  if (!s) return null;
  const row = requests(s).find((r) => r.id === id);
  if (!row) return fail(404, 'NOT_FOUND');
  if (body.pctBps !== undefined && PRICE[s].ref == null) return fail(422, 'NO_CHECKED_PRICE');
  if (body.fixedUnitCents !== undefined && body.fixedUnitCents > PRICE[s].cap) return fail(422, capError(s));
  return Promise.resolve(row);
}

function offer(s: PriceBasis, id: string, requestId: string, c: SupplyCard, unitCents: number, pct: number | null): SupplyOfferAdmin {
  // Como en `requests()`: A va por porcentaje y B con precio fijo.
  const requestFixedPrice = requestId === 'mock-req-b';
  const p = PRICE[s];
  // §8, como `acceptTerms` del servidor: manda el precio vigente de la solicitud, no el ofertado. Piezas: 1.
  const pay = requestFixedPrice ? 51900 : p.suggested;
  const overCap = pay != null && (pay > p.cap || (s !== 'market' && unitCents > p.cap));
  const acceptBlock = pay == null ? 'NO_CHECKED_PRICE' : overCap ? capError(s) : null;
  return {
    id, requestId, supplier: STORE, card: c, qty: 1, condition: 'NM', unitCents, totalCents: unitCents,
    pctOfMarketBps: pct, marketCents: p.ref, capCents: p.cap, priceBasis: s, aboveCap: unitCents > p.cap, requestFixedPrice,
    payUnitCents: pay, payTotalCents: pay, acceptBlock,
    status: 'open', expiresAt: FUTURE, createdAt: CREATED, isBest: id === 'mock-offer-low',
  };
}

/** `high`: 51900 ofertados antes del cambio. `low`: 10300, pero su solicitud (A en `unchecked`, B en el resto) ya no lo admite. */
function offers(s: PriceBasis): SupplyOfferAdmin[] {
  const rows = [
    offer(s, 'mock-offer-high', 'mock-req-a', CARD_A, 51900, PRICE[s].pctOfFixed),
    offer(s, 'mock-offer-low', s === 'unchecked' ? 'mock-req-a' : 'mock-req-b', CARD_B, 10300, PRICE[s].pctOfSuggested),
  ];
  if (typeof window !== 'undefined' && window.localStorage.getItem(SUPPLY_MOCK_COVERED_KEY) === '1') {
    const c = card('mock-card-c', 'Carta de muestra C', '3');
    rows.push({ ...offer(s, 'mock-offer-covered', 'mock-req-b', c, 10300, PRICE[s].pctOfSuggested), acceptBlock: 'COVERED' });
  }
  return rows;
}

export function mockOffers(status?: OfferStatus): SupplyOfferAdmin[] | null {
  const s = scenario();
  return s ? offers(s).filter((o) => !status || o.status === status) : null;
}

export function mockRespondOffer(
  id: string, action: 'accept' | 'reject', expectedUnitCents?: number,
): Promise<{ offer: SupplyOfferAdmin }> | null {
  const s = scenario();
  if (!s) return null;
  const o = offers(s).find((x) => x.id === id);
  if (!o) return fail(404, 'NOT_FOUND');
  const closed = { payUnitCents: null, payTotalCents: null, acceptBlock: null };
  if (action === 'reject') return Promise.resolve({ offer: { ...o, ...closed, status: 'rejected' } });
  // Como el servidor: primero el motivo de bloqueo, después el precio confirmado.
  if (o.acceptBlock) return fail(o.acceptBlock === 'COVERED' ? 409 : 422, o.acceptBlock);
  if (expectedUnitCents === undefined) return fail(400, 'VALIDATION_ERROR');
  if (expectedUnitCents !== o.payUnitCents) return fail(409, 'SUPPLY_PRICE_CHANGED');
  return Promise.resolve({
    offer: { ...o, ...closed, unitCents: expectedUnitCents, totalCents: o.payTotalCents ?? o.totalCents, status: 'accepted' },
  });
}

export function mockPurchases(status?: PurchaseStatus): SupplyPurchase[] | null {
  const s = scenario();
  if (!s) return null;
  const row: SupplyPurchase = {
    id: 'mock-purchase', offerId: 'mock-offer-old', supplier: STORE, card: CARD_A, qty: 1, agreedUnitCents: 51900,
    capNowCents: s === 'checked' ? 14832 : null, totalCents: 51900, status: 'agreed', pickupDueAt: FUTURE,
    units: [], payableCents: null, method: null, reference: null, paidAt: null, createdAt: CREATED,
  };
  return !status || status === row.status ? [row] : [];
}

function suggestions(s: PriceBasis): SupplySuggestion[] {
  const p = PRICE[s];
  const base = { finish: 'holofoil' as const, suggestedQty: 1, pctBps: 7000, reasons: [], requestId: null, createdAt: CREATED };
  return [
    { ...base, id: 'mock-sug-draft', card: CARD_A, unitCents: p.suggested, marketCents: p.ref, priceBasis: s, status: 'draft', skipReason: null },
    { ...base, id: 'mock-sug-unverified', card: CARD_B, unitCents: null, marketCents: null, priceBasis: s === 'market' ? 'market' : 'unchecked', status: 'skipped', skipReason: 'unverified' },
    { ...base, id: 'mock-sug-published', card: card('mock-card-c', 'Carta de muestra C', '3'), unitCents: 51900, marketCents: 74160, priceBasis: null, status: 'published', skipReason: null, requestId: 'mock-req-published' },
  ];
}

export function mockSupplySuggestions(status?: SuggestionStatus): SupplySuggestion[] | null {
  const s = scenario();
  return s ? suggestions(s).filter((r) => !status || r.status === status) : null;
}

export function mockPublishSuggestion(id: string): Promise<SupplyRequestAdmin> | null {
  const s = scenario();
  if (!s) return null;
  if (PRICE[s].ref == null || id === 'mock-sug-unverified') return fail(409, 'QUARANTINED', { skipReason: 'unverified' });
  return Promise.resolve(request(s, 'mock-req-published', CARD_A, { fixed: null }));
}
