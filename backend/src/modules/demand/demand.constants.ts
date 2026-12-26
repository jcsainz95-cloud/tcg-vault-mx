/**
 * demand.constants.ts — §DEMANDA (API_CONTRACT_DEMANDA §1-§2, §5). Constantes y lectura de los tres diales.
 */
import { SettingsService } from '../settings/settings.service';
import { SETTING_DEFAULTS, SETTING_VALIDATORS, SettingKey, SettingKeyType } from '../settings/settings.constants';

export const DEMAND_SORTS = ['score', 'wishlist', 'search', 'market'] as const;
export type DemandSort = (typeof DEMAND_SORTS)[number];
export const DEMAND_DIRS = ['asc', 'desc'] as const;
export const DEMAND_LIMIT_DEFAULT = 100;
export const DEMAND_LIMIT_MAX = 200;
/** Dominio declarado de `limit` (clase ORDEN con cota numérica, C-EQ-1): los enteros 1..200 como tokens; es lo que va en `details.allowed` del 400. */
export const DEMAND_LIMIT_VALUES: readonly string[] = Array.from({ length: DEMAND_LIMIT_MAX }, (_, i) => String(i + 1));
export const DEMAND_CSV_MAX_ROWS = 1000;
/** Clave de `ConfigSetting` con la última corrida BUENA de `demand-match` (ISO). No es un dial: no pasa por `SettingKey`. */
export const DEMAND_MATCH_LAST_OK_KEY = 'demand_match_last_ok';
/** Un término ya `matched` se re-evalúa pasados estos días. */
export const DEMAND_MATCH_REEVAL_DAYS = 30;
export const DEMAND_MATCH_MAX_RESULTS = 5;

export interface DemandDials {
  wWishlist: number;
  wSearch: number;
  searchWindowDays: number;
}

export const DEMAND_DIAL_KEYS = [SettingKey.DEMAND_W_WISHLIST, SettingKey.DEMAND_W_SEARCH, SettingKey.DEMAND_SEARCH_WINDOW_DAYS] as const;

/** Una consulta; un valor fuera de dominio escrito a mano cae al seed (el validador de `PUT /admin/settings` ya lo impide por la API). */
export async function readDemandDials(settings: SettingsService): Promise<DemandDials> {
  const rows = await settings.getRawMany(DEMAND_DIAL_KEYS);
  const get = (k: SettingKeyType): number => {
    const v = rows.has(k) ? rows.get(k) : SETTING_DEFAULTS[k];
    return (SETTING_VALIDATORS[k](v) === null ? v : SETTING_DEFAULTS[k]) as number;
  };
  return {
    wWishlist: get(SettingKey.DEMAND_W_WISHLIST),
    wSearch: get(SettingKey.DEMAND_W_SEARCH),
    searchWindowDays: get(SettingKey.DEMAND_SEARCH_WINDOW_DAYS),
  };
}

/**
 * §DEMANDA-UMBRAL: umbral PROPIO del panel (literales, NO importados de marketing, que conserva el suyo para sus informes).
 * Una fila de búsqueda alcanza señal si suma >= 5 personas Y >= 2 días con >= 2 personas; si no, `lowSignal`.
 */
export const DEMAND_SIGNAL_MIN_PEOPLE = 5;
export const DEMAND_SIGNAL_MIN_DAYS = 2;
export const DEMAND_SIGNAL_MIN_PEOPLE_PER_DAY = 2;

/** PURO. Agrega (clave, día, personas) y devuelve TODAS las claves con personas>=1 (sin umbral) con `{people, days}` (días con >= 2 personas). */
export function demandCounts(rows: { key: string; day?: string; people: number }[]): { key: string; people: number; days: number }[] {
  const perDay = new Map<string, Map<string, number>>();
  let anon = 0;
  for (const r of rows) {
    const m = perDay.get(r.key) ?? new Map<string, number>();
    const d = r.day ?? `#${anon++}`;
    m.set(d, (m.get(d) ?? 0) + r.people);
    perDay.set(r.key, m);
  }
  const out: { key: string; people: number; days: number }[] = [];
  for (const [key, days] of perDay) {
    let people = 0;
    let n = 0;
    for (const p of days.values()) {
      people += p;
      if (p >= DEMAND_SIGNAL_MIN_PEOPLE_PER_DAY) n += 1;
    }
    if (people >= 1) out.push({ key, people, days: n });
  }
  return out;
}

/** §LECTURA-2 lote C §5: nombres de Pokémon por llamada a `cardsByNames` (≤ 100, para quedar lejos de los 500 ms del matcher). */
export const DEMAND_MATCH_NAMES_BATCH = 100;

/** PURO. `true` si la búsqueda NO alcanza el umbral de señal del panel. */
export function isLowSearchSignal(people: number, days: number): boolean {
  return !(people >= DEMAND_SIGNAL_MIN_PEOPLE && days >= DEMAND_SIGNAL_MIN_DAYS);
}
