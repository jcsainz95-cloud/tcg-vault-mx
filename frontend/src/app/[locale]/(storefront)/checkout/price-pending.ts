import { ApiClientError } from '@/lib/api-client';

/**
 * PPT-28 (Lote 1c): `422 PRICE_PENDING` trae `details.items[].inventoryItemId` (el servidor NO cotiza parcial). Devuelve
 * los ids de ESE detalle que siguen en el carrito local; vacío ⇒ no hay pieza que ofrecer quitar (texto genérico de
 * siempre). Nunca inventa ids: solo lo que manda el servidor ∩ lo que hay en el carrito.
 */
export function pricePendingIds(error: unknown, cartIds: readonly string[]): string[] {
  if (!(error instanceof ApiClientError) || error.status !== 422 || error.code !== 'PRICE_PENDING') return [];
  const items = (error.details as { items?: unknown } | undefined)?.items;
  if (!Array.isArray(items)) return [];
  const inCart = new Set(cartIds);
  const out: string[] = [];
  for (const it of items) {
    const id = (it as { inventoryItemId?: unknown } | null)?.inventoryItemId;
    if (typeof id === 'string' && inCart.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

export { quotedNameOf, rememberQuotedNames } from '@/lib/cart-names';
