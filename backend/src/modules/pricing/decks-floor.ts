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
/** Candado consultivo de la pertenencia: un solo escritor a la vez (el sync, y el `PUT` del dial cuando acepta). */
export const DECKS_FLOOR_SYNC_LOCK_KEY = 91_190_303;
const DAY_MS = 24 * 3_600_000;
/** §4 (c): cuánto rige la última pertenencia buena cuando el cálculo falla (⛔ nunca vacía una pertenencia retenida). */
export const DECKS_FLOOR_FUSE_MS = 28 * DAY_MS;
/** §4 «Desplome»: el ancla solo se mueve con esta edad (y ≥ 80 % de ella en el cálculo). */
export const DECKS_FLOOR_ANCHOR_MIN_AGE_MS = 28 * DAY_MS;
/** §4 «Desplome»: días seguidos retenido, con el tamaño conservado, tras los que el cambio entra solo. */
export const DECKS_FLOOR_HOLD_APPLY_MS = 14 * DAY_MS;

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
  /** Ancla del desplome. Ausente ⇒ es `cardIds` (la guardada). `null` ⇒ el dueño aceptó: el siguiente cálculo entra tal cual. */
  ref?: { cardIds: string[]; at: string } | null;
  /** Retención abierta: nada sale de `cardIds`. `readySince` = desde cuándo el cálculo conserva el tamaño (`null` = encogido). */
  hold?: { since: string; readySince: string | null; mailedAt: string | null };
  /** Aviso de «ya se aplicó» pendiente de salir (se borra al enviarse). Dos sin salir se suman. */
  notice?: { at: string; removedIds: string[]; byOwner: boolean };
  /** Último correo de retención o recordatorio enviado (tope de uno cada 24 h). Sobrevive al cierre de la retención. */
  lastHeldMailAt?: string;
}

/** La fuente que `SaleDecisionService` consulta (la registra `DecksFloorService`; sin fuente = piso inexistente). */
export interface DecksFloorSource {
  context(): Promise<DecksFloorContext>;
}

/** §5: válido `0` o múltiplo de 100 entre 100 y 20000. */
export function isValidDecksFloorCents(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && (v === 0 || (v >= DECKS_FLOOR_MIN_CENTS && v <= DECKS_FLOOR_MAX_CENTS && v % 100 === 0));
}

const isIdList = (v: unknown): v is string[] => Array.isArray(v) && v.every((c) => typeof c === 'string');
const isStamp = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isStampOrNull = (v: unknown): v is string | null => v === null || isStamp(v);

/** La fila guardada de la pertenencia, o `null` si no tiene la forma esperada. Un `ref`/`hold`/`notice`/`lastHeldMailAt` deforme se ignora. */
export function parseDecksFloorMembership(v: unknown): DecksFloorMembership | null {
  if (v == null || typeof v !== 'object') return null;
  const m = v as Partial<DecksFloorMembership>;
  if (!isIdList(m.cardIds) || !Number.isInteger(m.deckCount) || !isStamp(m.lastGoodAt)) return null;
  const out: DecksFloorMembership = { cardIds: m.cardIds, deckCount: m.deckCount as number, lastGoodAt: m.lastGoodAt };
  const { ref, hold, notice } = m;
  if (ref === null) out.ref = null;
  else if (ref && isIdList(ref.cardIds) && isStamp(ref.at)) out.ref = { cardIds: ref.cardIds, at: ref.at };
  if (hold && isStamp(hold.since) && isStampOrNull(hold.readySince) && isStampOrNull(hold.mailedAt)) {
    out.hold = { since: hold.since, readySince: hold.readySince, mailedAt: hold.mailedAt };
  }
  if (notice && isStamp(notice.at) && isIdList(notice.removedIds) && typeof notice.byOwner === 'boolean') {
    out.notice = { at: notice.at, removedIds: notice.removedIds, byOwner: notice.byOwner };
  }
  if (isStamp(m.lastHeldMailAt)) out.lastHeldMailAt = m.lastHeldMailAt;
  return out;
}

/**
 * §4 «Desplome» (PD-S1): qué se guarda tras un cálculo BUENO. `C` = cálculo, `R` = ancla. Si `|C∩R| < 70 % de |R|` (con `C` vacío
 * incluido) se retiene: `guardada ∪ C`. `C` entra solo tras 14 días seguidos retenido con `|C| ≥ 70 % de |R|`. El dueño lo acepta al
 * instante con el piso en `0` (`floorOff`) o cambiando el dial de nombre (`ref: null`). `null` = no hay nada que guardar.
 */
export function decideDecksFloorMembership(
  stored: DecksFloorMembership | null,
  computed: { cardIds: string[]; deckCount: number },
  now: Date,
  floorOff: boolean,
): DecksFloorMembership | null {
  const C = computed.cardIds;
  const nowIso = now.toISOString();
  const guarded = stored?.cardIds ?? [];
  const anchor = stored?.ref?.cardIds.length ? stored.ref : guarded.length ? { cardIds: guarded, at: nowIso } : null;
  if (!anchor && C.length === 0 && !stored?.hold) return null;

  const accepted = floorOff || stored?.ref === null;
  const inC = new Set(C);
  const R = anchor?.cardIds.length ?? 0;
  const common = anchor ? anchor.cardIds.filter((c) => inC.has(c)).length : 0;
  const collapsed = !accepted && common * 10 < R * 7;
  // La marca del tope y el aviso pendiente pasan a lo que se guarde, haya retención o no.
  const base = {
    deckCount: computed.deckCount,
    lastGoodAt: nowIso,
    ...(stored?.lastHeldMailAt ? { lastHeldMailAt: stored.lastHeldMailAt } : {}),
  };
  const pending = stored?.notice;
  const own = C.length > 0 ? { cardIds: C, at: nowIso } : undefined;
  const applied = (ref: { cardIds: string[]; at: string } | undefined, notice?: DecksFloorMembership['notice']): DecksFloorMembership => ({
    cardIds: C,
    ...base,
    ...(ref ? { ref } : {}),
    ...(notice ? { notice } : {}),
  });
  const noticeFor = (from: string[], byOwner: boolean): DecksFloorMembership['notice'] => {
    const removedIds = from.filter((c) => !inC.has(c));
    if (!removedIds.length) return pending;
    return { at: nowIso, removedIds: pending ? [...new Set([...pending.removedIds, ...removedIds])].sort() : removedIds, byOwner };
  };

  if (!collapsed) {
    const move = accepted || !anchor || (now.getTime() - Date.parse(anchor.at) >= DECKS_FLOOR_ANCHOR_MIN_AGE_MS && common * 10 >= R * 8);
    // Solo se avisa «ya se aplicó» si había una retención y la cerró el dueño (volver sola a ≥ 70 % no aplica ningún desplome).
    const notice = stored?.hold && accepted ? noticeFor(guarded, true) : pending;
    return applied(move ? own : (anchor ?? undefined), notice);
  }

  const union = [...new Set([...guarded, ...C])].sort();
  const sameSize = C.length * 10 >= R * 7;
  const readySince = sameSize ? (stored?.hold?.readySince ?? nowIso) : null;
  if (readySince && now.getTime() - Date.parse(readySince) >= DECKS_FLOOR_HOLD_APPLY_MS) return applied(own, noticeFor(union, false));
  return {
    cardIds: union,
    ...base,
    ref: anchor!,
    hold: { since: stored?.hold?.since ?? nowIso, readySince, mailedAt: stored?.hold?.mailedAt ?? null },
    ...(pending ? { notice: pending } : {}),
  };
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
