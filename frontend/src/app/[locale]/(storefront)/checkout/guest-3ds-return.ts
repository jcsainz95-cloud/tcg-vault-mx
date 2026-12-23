import { dropGuestAttemptsFor, readGuestAttempts } from './guest-attempts';
import { clearGuestRetryToken } from './guest-retry-token';

/**
 * `API_CONTRACT_GEMELAS.md` §2 — vuelta de 3DS del invitado. Con redirección, el pago se confirma fuera del checkout y
 * nadie vacía el carrito: al volver al seguimiento se quitan las piezas de la entrada cuyo `paymentIntentId` es el de la
 * URL. Un `payment_intent` que no está anotado no cambia nada (una URL forjada no conoce el de otra persona).
 * ⛔ El `payment_intent_client_secret` ni se lee.
 */
export function consumeGuest3dsReturn(
  params: URLSearchParams,
  cart: { prune: (ids: string[]) => void; removeAccessory: (id: string) => void; removeDeckPull: (slug: string) => void },
): void {
  const status = params.get('redirect_status');
  const pi = params.get('payment_intent');
  if (!pi || (status !== 'succeeded' && status !== 'processing')) return;
  const paid = readGuestAttempts().filter((a) => a.paymentIntentId === pi);
  if (paid.length === 0) return;
  const items = {
    inventoryItemIds: paid.flatMap((a) => a.inventoryItemIds),
    accessoryIds: paid.flatMap((a) => a.accessoryIds),
    deckSlugs: paid.flatMap((a) => a.deckSlugs),
  };
  // Paquetes ANTES que piezas: otra pestaña en el checkout no debe ver un paquete sin su deck y avisar de que salió.
  items.deckSlugs.forEach(cart.removeDeckPull);
  cart.prune(items.inventoryItemIds);
  items.accessoryIds.forEach(cart.removeAccessory);
  dropGuestAttemptsFor(items); // después del carrito: otra pestaña no debe leer «se quitaron»
  clearGuestRetryToken();
}
