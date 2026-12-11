/**
 * period.ts — §REPORTES-A (API_CONTRACT_REPORTES_A §5): lectura del periodo de las rutas nuevas y su tramo anterior (`_R` §2).
 * `from`/`to` `YYYY-MM-DD` en día civil de México, ambos obligatorios (forma inválida ⇒ 400; fecha inexistente, año fuera de
 * 2020..2100 o `from > to` ⇒ 422, siempre con `details.field`). Misma regla que `reports-finance.service.ts`.
 */
import { BusinessException } from '../../../common/business.exception';
import { isYmd } from '../../spend-alerts/mx-day';
import {
  comparisonBasis,
  daysBetween,
  isToDate,
  previousRange,
  type ComparisonBasis,
  type PeriodKind,
  type Ymd,
} from '../../sales-analytics/sales-period';

export const REPORT_TZ = 'America/Mexico_City' as const;
export const REPORT_MAX_DAYS = 366;
/** `range()` no acepta años < 2020: lo anterior se lee desde esta fecha. */
export const DATA_FLOOR: Ymd = '2020-01-01';

export function badRequest(field: string, message: string): never {
  throw BusinessException.badRequest('VALIDATION_ERROR', message, { field });
}

export function readYmd(raw: unknown, field: string): Ymd {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) badRequest(field, `${field} must be YYYY-MM-DD`);
  const year = Number(raw.slice(0, 4));
  if (!isYmd(raw) || year < 2020 || year > 2100) throw BusinessException.validation('VALIDATION_ERROR', `invalid ${field} date`, { field });
  return raw;
}

export const isBlank = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/** `from` y `to` obligatorios. */
export function readRequiredPeriod(from: unknown, to: unknown): { from: Ymd; to: Ymd } {
  if (isBlank(from)) badRequest('from', 'from and to are required');
  if (isBlank(to)) badRequest('to', 'from and to are required');
  const f = readYmd(from, 'from');
  const t = readYmd(to, 'to');
  if (f > t) throw BusinessException.validation('VALIDATION_ERROR', 'from must be earlier than or equal to to', { field: 'from' });
  return { from: f, to: t };
}

export interface PeriodBundle {
  period: { from: Ymd; to: Ymd; kind: PeriodKind; days: number; timezone: typeof REPORT_TZ; toDate: boolean };
  previousPeriod: { from: Ymd; to: Ymd; clamped: boolean };
  basis: ComparisonBasis;
  dataSince: Ymd | null;
  /** Tramo anterior recortado a 2020-01-01 para LEER, o `null` si cae entero antes (P&L vacío). */
  previousRead: { from: Ymd; to: Ymd } | null;
}

export function periodBundle(per: { from: Ymd; to: Ymd }, kind: PeriodKind | undefined, firstDay: Ymd | null): PeriodBundle {
  const pr = previousRange(kind, per.from, per.to);
  const b = comparisonBasis(firstDay, pr);
  return {
    period: { from: per.from, to: per.to, kind: pr.kind, days: daysBetween(per.from, per.to) + 1, timezone: REPORT_TZ, toDate: isToDate(pr.kind, per.from, per.to) },
    previousPeriod: { from: pr.from, to: pr.to, clamped: pr.clamped },
    basis: b.basis,
    dataSince: b.dataSince,
    previousRead: pr.to < DATA_FLOOR ? null : { from: pr.from < DATA_FLOOR ? DATA_FLOOR : pr.from, to: pr.to },
  };
}
