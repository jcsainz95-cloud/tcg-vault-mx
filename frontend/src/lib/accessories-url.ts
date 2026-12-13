/**
 * §SSR-CATALOGO (B2.3) · fuente ÚNICA de los filtros de `/accesorios` en la URL: servidor y cliente comparten parser y
 * clave, así que la clave de React Query del primer render del cliente es idéntica a la que leyó el servidor.
 *
 * `?category=` (enum `ACCESSORY_CATEGORIES`), `?q=` (texto, ≤ 60) y `?page=` (entero ≥ 2; 1 = sin parámetro). Valor
 * inválido o fuera de enum ⇒ se ignora (sin 400, sin filtro fantasma, sin eco en el HTML).
 */
import { ACCESSORY_CATEGORIES, type AccessoryCategory } from '@/types/contract';

/** pageSize del listado (§AC-UX.2). */
export const ACCESSORIES_PAGE_SIZE = 24;
export const ACCESSORY_Q_MAX = 60;

export interface AccessoryFilters {
  category?: AccessoryCategory;
  q?: string;
  page?: number;
}

type Raw = string | string[] | undefined | null;
type RawParams = Record<string, Raw> | { get(name: string): string | null };

function pick(sp: RawParams, key: string): string | undefined {
  const v: Raw = typeof (sp as { get?: unknown }).get === 'function' ? (sp as { get(n: string): string | null }).get(key) : (sp as Record<string, Raw>)[key];
  const first = Array.isArray(v) ? v[0] : v;
  return first == null ? undefined : first;
}

export function parseAccessoriesSearchParams(sp: RawParams): AccessoryFilters {
  const out: AccessoryFilters = {};
  const cat = pick(sp, 'category');
  if (cat && (ACCESSORY_CATEGORIES as readonly string[]).includes(cat)) out.category = cat as AccessoryCategory;
  // eslint-disable-next-line no-control-regex
  const q = (pick(sp, 'q') ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, ACCESSORY_Q_MAX).trim();
  if (q) out.q = q;
  const pageRaw = pick(sp, 'page');
  if (pageRaw && /^\d{1,6}$/.test(pageRaw)) {
    const n = Number(pageRaw);
    if (n >= 2) out.page = n;
  }
  return out;
}

/** Clave estable (orden fijo `category, q, page`, sin `undefined`): la de React Query y la de comparación. */
export function accessoriesFiltersKey(f: AccessoryFilters): Record<string, string | number> {
  const k: Record<string, string | number> = {};
  if (f.category) k.category = f.category;
  if (f.q) k.q = f.q;
  if (f.page && f.page >= 2) k.page = f.page;
  return k;
}

/** Query string (sin `?`) de los filtros, orden fijo; `base` aporta parámetros ajenos (`utm_*`). */
export function serializeAccessoriesFilters(f: AccessoryFilters, base?: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams(base ? base.toString() : '');
  for (const k of ['category', 'q', 'page']) out.delete(k);
  for (const [k, v] of Object.entries(accessoriesFiltersKey(f))) out.set(k, String(v));
  return out;
}

/** Ruta (sin locale) de `/accesorios` con esos filtros; `page` ≤ 1 ⇒ sin parámetro. */
export function accessoriesHref(f: AccessoryFilters, base?: URLSearchParams): string {
  const s = serializeAccessoriesFilters(f, base).toString();
  return s ? `/accesorios?${s}` : '/accesorios';
}
