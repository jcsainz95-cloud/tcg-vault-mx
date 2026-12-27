/**
 * Temporada del Pase anual, panel (super_admin) — API_CONTRACT_CARDSHOW_BOLETOS.md §3 y §5:
 * `GET|PUT /admin/card-show/pass-seasons/:year`. Dinero en centavos enteros. El `PUT` lleva el interruptor de venta (§11).
 *
 * ⚠️ FORMAS ASUMIDAS (por reconciliar con el servidor): temporada sin guardar ⇒ `404` o `priceCents` ausente; `entries`
 * ausente ⇒ 3 (§3); `editions[]` con la forma pública `{dates, venueName, cancelled}`; `sale` y `shareCents` opcionales.
 */
import { apiRequest, asApiError } from '../api-client';
import { config } from '../config';
import type { CsSaleState } from './card-show-events';

export type CsPassCancelRule = 'share' | 'all' | 'none';
export interface CsPassEdition { dates: string[]; venueName: string | null; cancelled: boolean; announced?: boolean }
export interface CsPassSeason {
  year: number;
  /** `false` = todavía no existe: la pantalla propone valores y no guarda nada sola. */
  saved: boolean;
  priceCents: number | null;
  capacity: number | null;
  salesOpenAt: string | null;
  salesLastDay: string | null;
  onlineSalesEnabled: boolean;
  onCancel: CsPassCancelRule;
  entries: number;
  sold: number;
  reserved: number;
  lastSaleDay: string | null;
  editions: CsPassEdition[];
  shareCents: number | null;
  sale?: CsSaleState;
  /** `false` = la página pública todavía no enseña el pase (§3). Ausente = el servidor no lo dice. */
  public?: boolean;
}
export interface CsPassSeasonInput {
  priceCents: number;
  capacity: number;
  salesOpenAt: string;
  salesLastDay: string | null;
  onCancel: CsPassCancelRule;
  onlineSalesEnabled: boolean;
}

type Raw = Partial<CsPassSeason> & { editions?: unknown };
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function parseEditions(raw: unknown): CsPassEdition[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((e: Partial<CsPassEdition>) => ({
    dates: Array.isArray(e.dates) ? e.dates.filter((x): x is string => typeof x === 'string') : [],
    venueName: e.venueName || null,
    cancelled: e.cancelled === true,
    ...(e.announced === false ? { announced: false } : {}),
  }));
}

export function parseCsPassSeason(year: number, raw: Raw | null): CsPassSeason {
  const r = raw ?? {};
  return {
    year,
    saved: num(r.priceCents) !== null,
    priceCents: num(r.priceCents),
    capacity: num(r.capacity),
    salesOpenAt: r.salesOpenAt || null,
    salesLastDay: r.salesLastDay || null,
    onlineSalesEnabled: r.onlineSalesEnabled === true,
    onCancel: r.onCancel === 'all' || r.onCancel === 'none' ? r.onCancel : 'share',
    entries: num(r.entries) || 3,
    sold: num(r.sold) ?? 0,
    reserved: num(r.reserved) ?? 0,
    lastSaleDay: r.lastSaleDay || null,
    editions: parseEditions(r.editions),
    shareCents: num(r.shareCents),
    ...(r.sale ? { sale: r.sale } : {}),
    ...(typeof r.public === 'boolean' ? { public: r.public } : {}),
  };
}

const path = (year: number) => `/admin/card-show/pass-seasons/${year}`;
/** Modo MOCKS (Playwright/dev): la temporada vive en memoria. Datos inventados. */
const mockSeasons = new Map<number, Raw>();
const MOCK_EDITIONS: CsPassEdition[] = [{ dates: ['2027-04-17', '2027-04-18'], venueName: 'Sede de prueba', cancelled: false }];
const mockExtras = (year: number) => ({ sold: 0, reserved: 0, lastSaleDay: year === 2027 ? '2027-04-18' : null, editions: year === 2027 ? MOCK_EDITIONS : [] });

export async function getCsPassSeason(year: number): Promise<CsPassSeason> {
  if (config.useMocks) return parseCsPassSeason(year, { ...mockExtras(year), ...mockSeasons.get(year) });
  try {
    return parseCsPassSeason(year, await apiRequest<Raw>(path(year)));
  } catch (e) {
    if (asApiError(e)?.status === 404) return parseCsPassSeason(year, null);
    throw e;
  }
}

export async function putCsPassSeason(year: number, body: CsPassSeasonInput): Promise<CsPassSeason> {
  if (config.useMocks) {
    mockSeasons.set(year, body);
    return parseCsPassSeason(year, { ...mockExtras(year), ...body });
  }
  return parseCsPassSeason(year, await apiRequest<Raw>(path(year), { method: 'PUT', body }));
}
