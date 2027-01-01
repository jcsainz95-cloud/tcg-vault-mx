'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { ApiClientError } from '@/lib/api-client';
import type { useCart, CartDeckPull } from '@/lib/cart';
import type { QuoteAccessoryLineDTO, EnergyBundleDTO, UnavailableAccessoryDTO, UnavailableBundleDTO } from '@/types/contract';
import { pushAccessoryNotices, type AccessoryNotice } from './accessory-notice';

/** Lo que las correcciones leen de una cotización (la de invitado y la de cuenta lo traen igual). */
interface AccessoryQuote {
  accessoryLines?: QuoteAccessoryLineDTO[];
  energyBundles?: EnergyBundleDTO[];
  unavailableAccessories?: UnavailableAccessoryDTO[];
  unavailableBundles?: UnavailableBundleDTO[];
}

/** 409/422 de la sesión por accesorios o paquete: sin cobro, se corrige el carrito. */
export function isAccessoryPayError(e: unknown): e is ApiClientError {
  return (
    e instanceof ApiClientError &&
    (e.code === 'ACCESSORY_UNAVAILABLE' || e.code === 'ACCESSORY_INSUFFICIENT_STOCK' || e.code === 'ENERGY_BUNDLE_INVALID')
  );
}

/**
 * Accesorios y paquetes que el servidor no puede vender: UNA sola implementación para el checkout de invitado y el de
 * cuenta (SUR-QA-3). Devuelve el traductor del error al pagar, que además corrige el carrito.
 */
export function useAccessoryCorrections(cart: ReturnType<typeof useCart>, quoteData: AccessoryQuote | undefined, quoteIsPlaceholder: boolean) {
  /**
   * §AC-UX.5 / AC-F18 — el carrito SE CORRIGE SOLO con lo que dice el servidor, y el aviso lo cuenta. Efecto
   * idempotente (como la poda de piezas): tras corregir, la clave cambia, se re-cotiza y la respuesta nueva ya no
   * trae nada que corregir. Un `deckPull` sin paquete que se invalida se quita en silencio (no se perdió nada).
   */
  const tp = useTranslations('checkout.accessoryPayError');
  const { removeAccessory, setAccessoryQty, removeDeckPull, deckPulls: localPulls } = cart;
  useEffect(() => {
    // Una respuesta de una clave anterior (`keepPreviousData`) no describe el carrito de ahora: sus `index` no casan.
    if (!quoteData || quoteIsPlaceholder) return;
    const out: AccessoryNotice[] = [];
    for (const u of quoteData.unavailableAccessories ?? []) {
      if (u.reason === 'insufficient' && (u.availableQty ?? 0) > 0) {
        setAccessoryQty(u.accessoryId, u.availableQty!);
        out.push({ kind: 'insufficient', accessoryId: u.accessoryId, name: u.name, availableQty: u.availableQty! });
      } else {
        removeAccessory(u.accessoryId);
        out.push({ kind: 'removed', reason: u.reason === 'insufficient' ? 'sold_out' : u.reason, accessoryId: u.accessoryId, name: u.name });
      }
    }
    // v1.86.3 (§AC.19.4, AC-F21): cada `unavailableBundles[i].index` es la posición en los `deckPulls` que se
    // mandaron, y esos salen de `cart.deckPulls` en el mismo orden (`quotePulls`). ⛔ Sin emparejar por `deckSlug`
    // (un `invalid_token` no lo trae) ni por «el que la respuesta no nombra». El aviso lo decide el
    // `withEnergyBundle` de la respuesta: un `deckPull` sin paquete sale en silencio (no se perdió nada).
    const targets = new Map<string, { pull: (typeof localPulls)[number]; bad: UnavailableBundleDTO }>();
    for (const b of quoteData.unavailableBundles ?? []) {
      if (b.reason === 'duplicate') continue; // el carrito ya es único por deck; quitar por slug borraría el bueno
      const local = localPulls[b.index];
      if (!local || targets.has(local.slug)) continue;
      targets.set(local.slug, { pull: local, bad: b });
    }
    for (const { pull, bad: b } of targets.values()) {
      removeDeckPull(pull.slug);
      if (b.withEnergyBundle && b.reason !== 'duplicate') {
        out.push({ kind: 'bundle', reason: b.reason, slug: pull.slug, deckName: pull.deckName ?? null });
      }
    }
    pushAccessoryNotices(out);
    // `localPulls` se lee al llegar la respuesta; no debe re-disparar la corrección por sí solo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteData, quoteIsPlaceholder, removeAccessory, setAccessoryQty, removeDeckPull]);

  /** §AC-UX.5 «Errores al pagar»: corrige el carrito y devuelve el texto (⛔ sin cifras propias). */
  return function accessoryPayErrorOf(e: ApiClientError, sentBundlePulls: CartDeckPull[]): string {
    const d = e.details ?? {};
    const accessoryId = typeof d.accessoryId === 'string' ? d.accessoryId : null;
    // v1.86.3 (§AC.19.4): `index` manda (con `invalid_token` el `deckSlug` es null); `deckSlug` es el respaldo de un
    // servidor anterior sin `index`.
    const byIndex = typeof d.index === 'number' ? sentBundlePulls[d.index] : undefined;
    const deckSlug = byIndex?.slug ?? (typeof d.deckSlug === 'string' ? d.deckSlug : null);
    const lines = quoteData?.accessoryLines ?? [];
    const bundles = quoteData?.energyBundles ?? [];
    const bundleError = (slug: string | null) => {
      const pull = slug ? cart.deckPulls.find((p) => p.slug === slug) : undefined;
      const deck = pull?.deckName ?? bundles.find((b) => b.deckSlug === slug)?.deckName ?? null;
      if (slug) cart.removeDeckPull(slug);
      return deck ? tp('bundle', { deck }) : tp('bundleNoName');
    };
    if (e.code === 'ENERGY_BUNDLE_INVALID') return bundleError(deckSlug);
    if (e.code === 'ACCESSORY_UNAVAILABLE') {
      if (accessoryId) cart.removeAccessory(accessoryId);
      return tp('unavailable');
    }
    // ACCESSORY_INSUFFICIENT_STOCK: ¿renglón suelto o componente de un paquete?
    const line = accessoryId ? lines.find((l) => l.accessoryId === accessoryId) : undefined;
    if (!line && accessoryId) {
      const owner = bundles.find((b) => b.energies.some((x) => x.accessoryId === accessoryId));
      if (owner) return bundleError(owner.deckSlug);
    }
    const n = typeof d.availableQty === 'number' ? d.availableQty : 0;
    const name = line?.name ?? null;
    if (n > 0) {
      if (accessoryId) cart.setAccessoryQty(accessoryId, n);
      return name ? tp('insufficient', { name, n }) : tp('insufficientNoName', { n });
    }
    if (accessoryId) cart.removeAccessory(accessoryId);
    return name ? tp('soldOut', { name }) : tp('soldOutNoName');
  }
}
