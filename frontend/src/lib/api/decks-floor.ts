/**
 * §PISO-DECKS — piso de venta para las cartas de los decks publicados (`docs/API_CONTRACT_PISO_DECKS.md` §5,
 * ambos `super_admin`):
 *
 *  - `GET /admin/pricing/decks-floor` → {@link DecksFloorDTO}.
 *  - `PUT /admin/pricing/decks-floor` `{floorCents}` → misma forma. `422 VALIDATION_ERROR`
 *    (`details.field:'floorCents'`) si no es `0` ni un múltiplo de 100 entre 100 y 20000.
 *
 * ⛔ El front no calcula precios: `generalFloorShownCents` llega ya calculado; aquí solo se valida lo tecleado.
 */
import { ApiClientError, apiRequest } from '../api-client';
import { config } from '../config';

export interface DecksFloorDTO {
  /** Precio visible en la tienda, centavos enteros. `0` = apagado. */
  floorCents: number;
  /** El «Piso de venta» guardado, tal como se ve en la tienda (con IVA y comisión). */
  generalFloorShownCents: number;
  cardCount: number;
  deckCount: number;
  /** `null` = la pertenencia nunca se ha calculado. */
  lastGoodAt: string | null;
}

export const DECKS_FLOOR_KEY = ['admin', 'decks-floor'] as const;
export const DECKS_FLOOR_MIN_CENTS = 100;
export const DECKS_FLOOR_MAX_CENTS = 20_000;

/** La misma regla del servidor (§5). */
export function isValidDecksFloorCents(cents: number): boolean {
  if (cents === 0) return true;
  return (
    Number.isInteger(cents) &&
    cents % 100 === 0 &&
    cents >= DECKS_FLOOR_MIN_CENTS &&
    cents <= DECKS_FLOOR_MAX_CENTS
  );
}

/** Mock sin backend: cifras fijas (⛔ no se derivan de nada; el monto mostrado solo lo sabe el servidor). */
const mockState: DecksFloorDTO = {
  floorCents: 2300,
  generalFloorShownCents: 700,
  cardCount: 240,
  deckCount: 12,
  lastGoodAt: '2026-12-22T12:00:00.000Z',
};

export function getDecksFloor(): Promise<DecksFloorDTO> {
  if (config.useMocks) return Promise.resolve({ ...mockState });
  return apiRequest<DecksFloorDTO>('/admin/pricing/decks-floor');
}

export function updateDecksFloor(floorCents: number): Promise<DecksFloorDTO> {
  if (config.useMocks) {
    if (!isValidDecksFloorCents(floorCents)) {
      return Promise.reject(
        new ApiClientError(422, {
          code: 'VALIDATION_ERROR',
          message: 'invalid floorCents',
          details: { field: 'floorCents' },
        }),
      );
    }
    mockState.floorCents = floorCents;
    return Promise.resolve({ ...mockState });
  }
  return apiRequest<DecksFloorDTO>('/admin/pricing/decks-floor', { method: 'PUT', body: { floorCents } });
}
