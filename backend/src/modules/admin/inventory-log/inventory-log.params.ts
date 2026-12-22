/**
 * §BITACORA lote 1 (API_CONTRACT_BITACORA §2) — parámetros de la descarga. PURO. Todo lo inválido es `400 VALIDATION_ERROR {field}`.
 */
import { BusinessException } from '../../../common/business.exception';
import { daysBetween } from '../../sales-analytics/sales-period';
import { isYmd } from '../../spend-alerts/mx-day';

export const INVENTORY_LOG_MAX_DAYS = 92;
export const CARD_MIN = 2;
export const CARD_MAX = 80;
export const FOLIO_MAX = 64;
export const YEAR_MIN = '2000';
export const YEAR_MAX = '2099';
/** `%00` y demás caracteres de control: Postgres los rechaza (500) y en un nombre no existen. */
const CONTROL_CHARS = /\p{Cc}/u;

export interface InventoryLogFilters {
  from?: string;
  to?: string;
  card?: string;
  folio?: string;
}

function bad(field: string, message: string): never {
  throw BusinessException.badRequest('VALIDATION_ERROR', message, { field });
}

function readText(raw: unknown, field: string): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string') bad(field, `${field} must be a single value`);
  const v = (raw as string).trim();
  if (CONTROL_CHARS.test(v)) bad(field, `${field} must not contain control characters`);
  return v === '' ? undefined : v;
}

function readDay(raw: unknown, field: 'from' | 'to'): string | undefined {
  const v = readText(raw, field);
  if (v !== undefined && !isYmd(v)) bad(field, `${field} must be YYYY-MM-DD`);
  if (v !== undefined && (v.slice(0, 4) < YEAR_MIN || v.slice(0, 4) > YEAR_MAX)) bad(field, `${field} year must be ${YEAR_MIN}-${YEAR_MAX}`);
  return v;
}

export function parseInventoryLogQuery(raw: Record<string, unknown>): InventoryLogFilters {
  const from = readDay(raw.from, 'from');
  const to = readDay(raw.to, 'to');
  const card = readText(raw.card, 'card');
  const folio = readText(raw.folio, 'folio');
  if (card !== undefined && (card.length < CARD_MIN || card.length > CARD_MAX)) bad('card', `card must have ${CARD_MIN}-${CARD_MAX} characters`);
  if (folio !== undefined && folio.length > FOLIO_MAX) bad('folio', `folio must have at most ${FOLIO_MAX} characters`);
  if (from !== undefined && to === undefined) bad('to', 'from and to go together');
  if (to !== undefined && from === undefined) bad('from', 'from and to go together');
  if (from !== undefined && to !== undefined && from > to) bad('from', 'from must be <= to');
  if (card === undefined && folio === undefined) {
    if (from === undefined) bad('from', 'card, folio or a date range is required');
    if (daysBetween(from as string, to as string) + 1 > INVENTORY_LOG_MAX_DAYS) bad('to', `the range must be at most ${INVENTORY_LOG_MAX_DAYS} days`);
  }
  return { ...(from ? { from, to } : {}), ...(card ? { card } : {}), ...(folio ? { folio } : {}) };
}
