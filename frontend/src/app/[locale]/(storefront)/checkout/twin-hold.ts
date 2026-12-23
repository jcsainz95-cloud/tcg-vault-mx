import type { GuestCheckoutQuoteResponse } from '@/types/contract';
import type { GuestAttempt } from './guest-attempts';
import { pruneCandidates } from './unavailable-notice';

/**
 * `API_CONTRACT_GEMELAS.md` §2 — RETENIDO = el servidor lo da por no disponible (sin `reservedByYou`)
 * **y** está en el registro de intentos de este navegador. Lo retenido ni se poda ni se corrige;
 * todo lo demás, como siempre. En accesorios y paquetes solo cuenta la falta de existencias (en un paquete, también la
 * de las cartas de su deck que el propio intento apartó).
 */
export type TwinHoldKey = `piece:${string}` | `accessory:${string}` | `bundle:${string}`;

export interface TwinHold {
  keys: Set<TwinHoldKey>;
  /** La entrada que más tarda en caducar entre las que retienen algo; `null` si nada está retenido. */
  latest: GuestAttempt | null;
}

export interface HeldItem {
  key: TwinHoldKey;
  kind: 'piece' | 'accessory' | 'bundle';
  /** Id de pieza o accesorio; `slug` del deck en un paquete. */
  id: string;
  name: string | null;
}

/** Lo retenido que SIGUE en el carrito, con el nombre que se conozca: cada uno lleva su «Quitar» (§2, salida siempre). */
export function heldItemsOf(
  quote: GuestCheckoutQuoteResponse | undefined,
  keys: Set<TwinHoldKey>,
  cart: { ids: string[]; accessories: { id: string }[]; deckPulls: { slug: string; deckName?: string }[] },
  quotedName: (id: string) => string | null | undefined,
): HeldItem[] {
  return [...keys].flatMap((key): HeldItem[] => {
    const at = key.indexOf(':');
    const kind = key.slice(0, at) as HeldItem['kind'];
    const id = key.slice(at + 1);
    if (kind === 'piece') {
      if (!cart.ids.includes(id)) return [];
      return [{ key, kind, id, name: quote?.unavailableItems?.find((u) => u.inventoryItemId === id)?.cardName ?? quotedName(id) ?? null }];
    }
    if (kind === 'accessory') {
      if (!cart.accessories.some((a) => a.id === id)) return [];
      return [{ key, kind, id, name: quote?.unavailableAccessories?.find((u) => u.accessoryId === id)?.name ?? null }];
    }
    const pull = cart.deckPulls.find((p) => p.slug === id);
    return pull ? [{ key, kind, id, name: pull.deckName ?? null }] : [];
  });
}

export function twinHoldOf(
  quote: GuestCheckoutQuoteResponse | undefined,
  pulls: { slug: string }[],
  attempts: GuestAttempt[],
): TwinHold {
  const keys = new Set<TwinHoldKey>();
  let latest: GuestAttempt | null = null;
  const hold = (key: TwinHoldKey, has: (a: GuestAttempt) => boolean) => {
    for (const a of attempts) {
      if (!has(a)) continue;
      keys.add(key);
      if (!latest || Date.parse(a.expiresAt) > Date.parse(latest.expiresAt)) latest = a;
    }
  };
  if (quote && attempts.length > 0) {
    for (const u of pruneCandidates(quote.unavailableItems ?? [], quote.items)) {
      hold(`piece:${u.inventoryItemId}`, (a) => a.inventoryItemIds.includes(u.inventoryItemId));
    }
    for (const u of quote.unavailableAccessories ?? []) {
      if (u.reason !== 'sold_out' && u.reason !== 'insufficient') continue;
      hold(`accessory:${u.accessoryId}`, (a) => a.accessoryIds.includes(u.accessoryId));
    }
    for (const b of quote.unavailableBundles ?? []) {
      const slug = pulls[b.index]?.slug;
      if (!slug) continue;
      // Sin existencias de energías, o sin las piezas del deck porque ESE MISMO intento las tiene apartadas: el
      // servidor lo llama `deck_incomplete` (medido: es lo que responde cuando el paquete viaja con sus cartas).
      if (b.reason === 'insufficient_stock') hold(`bundle:${slug}`, (a) => a.deckSlugs.includes(slug));
      else if (b.reason === 'deck_incomplete') {
        hold(`bundle:${slug}`, (a) => a.deckSlugs.includes(slug) && a.inventoryItemIds.some((id) => keys.has(`piece:${id}`)));
      }
    }
  }
  return { keys, latest };
}
