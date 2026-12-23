/**
 * decks-floor.ts — §PISO-DECKS (API_CONTRACT_PISO_DECKS §1, §4, §5): piso de venta de las cartas de los decks publicados. Funciones PURAS.
 *
 * El dial es `P` (precio visible, con IVA y comisión, centavos enteros). Es un paso POSTERIOR a curva, escalera y comisión: no toca la
 * curva, la compra ni `L → P`. Se aplica SOLO en: el final de `SaleDecisionService.decideBody` y después de cada `applyCostFloor`
 * (`decide`, la corrida de `ListingPrice`, `salesFor` filas y `chargeDecisionsFor` filas).
 */
import { IvaDials, listEquivalentCentsOf } from '../../common/money';
import { isOwnerPriceDecision } from './cost-floor';
import type { SaleDecision } from './sale-decision.service';

export const DECKS_FLOOR_DEFAULT_CENTS = 2300;
export const DECKS_FLOOR_MIN_CENTS = 100;
export const DECKS_FLOOR_MAX_CENTS = 20_000;

/** Clave INTERNA de `ConfigSetting` (⛔ fuera de `SettingKey`: ninguna puerta humana la escribe). */
export const DECKS_FLOOR_MEMBERSHIP_KEY = 'decks_floor_membership';
/** §4 (c): cuánto rige la última pertenencia buena cuando el cálculo falla o sale vacío. */
export const DECKS_FLOOR_FUSE_MS = 28 * 24 * 3_600_000;

/** Lo que consultan el cuerpo de venta y los lectores de fila: el dial y las cartas en decks. */
export interface DecksFloorContext {
  floorCents: number;
  cardIds: ReadonlySet<string>;
}

export const DECKS_FLOOR_OFF: DecksFloorContext = { floorCents: 0, cardIds: new Set<string>() };

export interface DecksFloorMembership {
  /** Ordenados. */
  cardIds: string[];
  deckCount: number;
  lastGoodAt: string;
}

/** La fuente que `SaleDecisionService` consulta (la registra `DecksFloorService`; sin fuente = piso inexistente). */
export interface DecksFloorSource {
  context(): Promise<DecksFloorContext>;
}

/** §5: válido `0` o múltiplo de 100 entre 100 y 20000. */
export function isValidDecksFloorCents(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && (v === 0 || (v >= DECKS_FLOOR_MIN_CENTS && v <= DECKS_FLOOR_MAX_CENTS && v % 100 === 0));
}

/** La fila guardada de la pertenencia, o `null` si no tiene la forma esperada. */
export function parseDecksFloorMembership(v: unknown): DecksFloorMembership | null {
  if (v == null || typeof v !== 'object') return null;
  const m = v as Partial<DecksFloorMembership>;
  if (!Array.isArray(m.cardIds) || !m.cardIds.every((c) => typeof c === 'string')) return null;
  if (!Number.isInteger(m.deckCount) || typeof m.lastGoodAt !== 'string' || Number.isNaN(Date.parse(m.lastGoodAt))) return null;
  return { cardIds: m.cardIds, deckCount: m.deckCount as number, lastGoodAt: m.lastGoodAt };
}

/**
 * §1: `raw`, carta en decks y decisión que NO es precio a mano ⇒ `P = max(P, F)`. Idempotente. Cuando sube: `L` equivalente, `P` fijo y
 * base `floor`; el mínimo del freno de costo (`override` con `P` fijo) CONSERVA `override` (así su fila se sigue reconociendo como mínimo
 * liberado y el SKU frenado no la retiene).
 */
export function applyDecksFloor(
  d: SaleDecision,
  item: { productType: string; cardId: string },
  ctx: DecksFloorContext,
  dials: IvaDials,
): SaleDecision {
  const floor = ctx.floorCents;
  if (floor <= 0 || item.productType !== 'raw' || !ctx.cardIds.has(item.cardId)) return d;
  if (isOwnerPriceDecision(d) || d.unitPriceCents >= floor) return d;
  return {
    ...d,
    unitPriceCents: floor,
    listPriceCents: listEquivalentCentsOf(floor, dials),
    fixedDisplayCents: floor,
    priceBasis: d.priceBasis === 'override' ? 'override' : 'floor',
  };
}
