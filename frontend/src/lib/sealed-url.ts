/**
 * §SSR-SELLADO · fuente ÚNICA de los filtros de `/sellado` en la URL (servidor y cliente comparten parser y clave, así
 * que la clave de React Query del primer render del cliente es idéntica a la que leyó el servidor).
 *
 * Valor inválido o fuera de enum ⇒ se ignora (sin 400, sin filtro fantasma, sin eco en el HTML). `q` no se lee (no hay
 * caja de búsqueda, D-EQ-3). `from=compra` no es filtro: se conserva aparte.
 */
import { SEALED_SUBTYPES, type SealedCondition, type SealedSubtype } from '@/types/contract';
import type { SealedFilters, SealedSort } from '@/lib/api';

export const SEALED_SORTS: readonly SealedSort[] = ['newest', 'price_asc', 'price_desc'];
export const SEALED_CONDITIONS: readonly SealedCondition[] = ['mint', 'minor_box_damage'];

type Raw = string | string[] | undefined | null;
type RawParams = Record<string, Raw> | { get(name: string): string | null };

function pick(sp: RawParams, key: string): string | undefined {
  const v: Raw = typeof (sp as { get?: unknown }).get === 'function' ? (sp as { get(n: string): string | null }).get(key) : (sp as Record<string, Raw>)[key];
  const first = Array.isArray(v) ? v[0] : v;
  return first == null ? undefined : first;
}

/** `setId`: el id de set (local, de pokemontcg o `tcgcsv:<n>`, §MOTOR-CARTAS). Cualquier otra cosa se ignora. */
const SET_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,39}$/;

export function parseSealedSearchParams(sp: RawParams): SealedFilters {
  const out: SealedFilters = {};
  const sub = pick(sp, 'sealedSubtype');
  if (sub && (SEALED_SUBTYPES as readonly string[]).includes(sub)) out.sealedSubtype = sub as SealedSubtype;
  const setId = pick(sp, 'setId');
  if (setId && SET_ID_RE.test(setId)) out.setId = setId;
  const cond = pick(sp, 'condition');
  if (cond && (SEALED_CONDITIONS as readonly string[]).includes(cond)) out.condition = cond as SealedCondition;
  const sort = pick(sp, 'sort');
  if (sort && (SEALED_SORTS as readonly string[]).includes(sort)) out.sort = sort as SealedSort;
  const pageRaw = pick(sp, 'page');
  if (pageRaw && /^\d{1,6}$/.test(pageRaw)) {
    const n = Number(pageRaw);
    if (n >= 2) out.page = n;
  }
  return out;
}

/** Clave estable (orden fijo, sin `undefined`) de los filtros: la de React Query y la de comparación. */
export function sealedFiltersKey(f: SealedFilters): Record<string, string | number> {
  const k: Record<string, string | number> = {};
  if (f.setId) k.setId = f.setId;
  if (f.sealedSubtype) k.sealedSubtype = f.sealedSubtype;
  if (f.condition) k.condition = f.condition;
  if (f.sort) k.sort = f.sort;
  if (f.page && f.page >= 2) k.page = f.page;
  return k;
}

/** Query string (sin `?`) de los filtros, orden fijo; `base` aporta los parámetros ajenos (`from=compra`). */
export function serializeSealedFilters(f: SealedFilters, base?: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams(base ? base.toString() : '');
  for (const k of ['setId', 'sealedSubtype', 'condition', 'sort', 'page']) out.delete(k);
  for (const [k, v] of Object.entries(sealedFiltersKey(f))) out.set(k, String(v));
  return out;
}

/** Ruta (sin locale) de `/sellado` con esos filtros; `page` ≤ 1 ⇒ sin parámetro. */
export function sealedHref(f: SealedFilters, base?: URLSearchParams): string {
  const s = serializeSealedFilters(f, base).toString();
  return s ? `/sellado?${s}` : '/sellado';
}
