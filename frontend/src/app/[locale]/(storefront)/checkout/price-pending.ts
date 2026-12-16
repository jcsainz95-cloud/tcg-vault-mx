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

/**
 * El carrito local solo guarda ids; el nombre sale de la última cotización buena (id → nombre, en localStorage, tope
 * 200). Sin nombre conocido ⇒ el aviso usa «Una pieza de tu carrito» (la acción «Quitar» sigue funcionando).
 */
const NAMES_KEY = 'tcg.cartNames';
const NAMES_MAX = 200;

function readNames(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(NAMES_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function rememberQuotedNames(items: ReadonlyArray<{ inventoryItemId: string; card?: { name?: string | null } | null }>): void {
  if (typeof window === 'undefined') return;
  const add = items.filter((i) => typeof i.card?.name === 'string' && i.card.name.trim() !== '');
  if (add.length === 0) return;
  try {
    const next = readNames();
    for (const i of add) {
      delete next[i.inventoryItemId];
      next[i.inventoryItemId] = (i.card!.name as string).trim();
    }
    const keys = Object.keys(next);
    for (const k of keys.slice(0, Math.max(0, keys.length - NAMES_MAX))) delete next[k];
    window.localStorage.setItem(NAMES_KEY, JSON.stringify(next));
  } catch {
    /* sin almacenamiento: el aviso queda genérico */
  }
}

export function quotedNameOf(id: string): string | null {
  if (typeof window === 'undefined') return null;
  const n = readNames()[id];
  return typeof n === 'string' && n !== '' ? n : null;
}
