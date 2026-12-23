'use client';

import { useEffect } from 'react';
import type { CartDeckPull, CartV3 } from '@/lib/cart';
import type { UnavailableBundleDTO } from '@/types/contract';
import { pushAccessoryNotices, type AccessoryNotice } from './accessory-notice';

/**
 * La ÚNICA función que decide que un paquete de energías sale del carrito, y lo avisa. `bad` son los
 * `unavailableBundles` del servidor o, si no puede ni cotizar, los de `orphanBundlesOf`.
 *
 * v1.86.3 (§AC.19.4, AC-F21): `index` es la posición en los `deckPulls` que se mandaron, y esos salen de
 * `cart.deckPulls` en el mismo orden. ⛔ Sin emparejar por `deckSlug` (un `invalid_token` no lo trae) ni por «el que
 * la respuesta no nombra». El aviso lo decide `withEnergyBundle`: un `deckPull` sin paquete sale en silencio.
 */
export function dropBundles(
  bad: UnavailableBundleDTO[],
  pulls: CartDeckPull[],
  removeDeckPull: (slug: string) => void,
  keep: (slug: string) => boolean = () => false,
): void {
  const targets = new Map<string, { pull: CartDeckPull; bad: UnavailableBundleDTO }>();
  for (const b of bad) {
    if (b.reason === 'duplicate') continue; // el carrito ya es único por deck; quitar por slug borraría el bueno
    const pull = pulls[b.index];
    if (!pull || targets.has(pull.slug) || keep(pull.slug)) continue;
    targets.set(pull.slug, { pull, bad: b });
  }
  const out: AccessoryNotice[] = [];
  for (const { pull, bad: b } of targets.values()) {
    removeDeckPull(pull.slug);
    if (b.withEnergyBundle && b.reason !== 'duplicate') {
      out.push({ kind: 'bundle', reason: b.reason, slug: pull.slug, deckName: pull.deckName ?? null });
    }
  }
  pushAccessoryNotices(out);
}

/**
 * Sin piezas NI accesorios el servidor no cotiza (`400 the cart is empty`), así que nunca llega a decir
 * `deck_incomplete` de los paquetes que queden: sin ninguna carta de su deck, lo están (P-EN-4).
 */
function orphanBundlesOf(cart: CartV3): UnavailableBundleDTO[] {
  if (cart.ids.length > 0 || cart.accessories.length > 0) return [];
  return cart.deckPulls.flatMap((p, index): UnavailableBundleDTO[] =>
    p.withEnergyBundle ? [{ index, withEnergyBundle: true, deckSlug: p.slug, reason: 'deck_incomplete' }] : [],
  );
}

/** Saca los paquetes huérfanos (GEM-Q5). Devuelve `true` mientras queden: ese carrito se pinta vacío y no se cotiza. */
export function useOrphanBundles(cart: CartV3 & { removeDeckPull: (slug: string) => void }): boolean {
  const { ids, accessories, deckPulls, removeDeckPull } = cart;
  useEffect(() => {
    dropBundles(orphanBundlesOf({ ids, accessories, deckPulls }), deckPulls, removeDeckPull);
  }, [ids, accessories, deckPulls, removeDeckPull]);
  return orphanBundlesOf(cart).length > 0;
}
