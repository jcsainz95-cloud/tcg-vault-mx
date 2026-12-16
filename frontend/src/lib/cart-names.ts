/**
 * PPT-28: el carrito local solo guarda ids; el nombre de cada pieza (id → nombre, `localStorage['tcg.cartNames']`, tope
 * 200) se escribe AL AÑADIRLA (`useCart().add(id, name)`) y se refresca con cada cotización buena. Lo usa el aviso de
 * «precio pendiente» para nombrar la pieza. Se borra la entrada al quitar la pieza o vaciar el carrito.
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

function writeNames(next: Record<string, string>): void {
  try {
    const keys = Object.keys(next);
    for (const k of keys.slice(0, Math.max(0, keys.length - NAMES_MAX))) delete next[k];
    if (Object.keys(next).length === 0) window.localStorage.removeItem(NAMES_KEY);
    else window.localStorage.setItem(NAMES_KEY, JSON.stringify(next));
  } catch {
    /* sin almacenamiento: el aviso queda genérico */
  }
}

export function rememberCartName(id: string, name: string | null | undefined): void {
  if (typeof window === 'undefined' || typeof name !== 'string' || name.trim() === '') return;
  const next = readNames();
  delete next[id];
  next[id] = name.trim();
  writeNames(next);
}

export function rememberQuotedNames(items: ReadonlyArray<{ inventoryItemId: string; card?: { name?: string | null } | null }>): void {
  if (typeof window === 'undefined') return;
  const add = items.filter((i) => typeof i.card?.name === 'string' && i.card.name.trim() !== '');
  if (add.length === 0) return;
  const next = readNames();
  for (const i of add) {
    delete next[i.inventoryItemId];
    next[i.inventoryItemId] = (i.card!.name as string).trim();
  }
  writeNames(next);
}

export function forgetCartNames(ids: readonly string[] | 'all'): void {
  if (typeof window === 'undefined') return;
  if (ids === 'all') return writeNames({});
  const next = readNames();
  let changed = false;
  for (const id of ids) if (id in next) { delete next[id]; changed = true; }
  if (changed) writeNames(next);
}

export function quotedNameOf(id: string): string | null {
  if (typeof window === 'undefined') return null;
  const n = readNames()[id];
  return typeof n === 'string' && n !== '' ? n : null;
}
