/** dashboard-common.ts — §REPORTES-TABLERO: filtros (`line`, `setId`) y piezas de respuesta comunes a los tableros. */
import { parseEnumFilter } from '../../../common/enum-filter';
import { BusinessException } from '../../../common/business.exception';
import type { PrismaService } from '../../../prisma/prisma.service';
import { comparisonBasis, type Ymd } from '../../sales-analytics/sales-period';
import { badRequest, isBlank } from '../reports-a/period';
import { PNL_LINES } from '../pnl-allocation';
import { toMexicoCityDateKey } from '../../../common/business-days';
import { changeOf, Frame, Range } from './dashboard-period';
import type { Selection } from './dashboard-scan';
import { chartTitle } from './dashboard-titles';
import type { ChangeValue, ChartTitle, DashBucket, DashCompareInfo, DashGroupBy, DashLineFilter, DashPeriod, Unit } from './dashboard.types';

export const DASH_LINE_VALUES: readonly DashLineFilter[] = [...PNL_LINES, 'all'];

/** `line`/`setId`; `setId` inexistente ⇒ 404. */
export async function readFilters(db: Pick<PrismaService, 'cardSet'>, q: { line?: unknown; setId?: unknown }): Promise<Selection & { setName: string | null }> {
  const line = parseEnumFilter('line', q.line, DASH_LINE_VALUES) ?? 'all';
  if (isBlank(q.setId)) return { line, setId: null, setName: null };
  // Un carácter de control (p. ej. el byte nulo) llegaría a Postgres y daría 500 (RT-S3).
  if (typeof q.setId !== 'string' || q.setId.length > 100 || /[\u0000-\u001f]/.test(q.setId)) badRequest('setId', 'invalid setId');
  const set = await db.cardSet.findUnique({ where: { id: q.setId }, select: { id: true, name: true } });
  if (!set) throw BusinessException.notFound('NOT_FOUND', 'set not found');
  return { line, setId: set.id, setName: set.name };
}

export const periodOf = (f: Frame): DashPeriod => ({ from: f.from, to: f.to, days: f.days, toDate: f.toDate, groupBy: f.groupBy });

export function compareInfo(f: Frame, dataStart: Ymd | null): DashCompareInfo {
  const b = comparisonBasis(dataStart, f.cmp);
  return { mode: f.mode, from: f.cmp.from, to: f.cmp.to, clamped: f.cmp.clamped, basis: b.basis, dataSince: b.dataSince };
}

export async function setNames(db: Pick<PrismaService, 'cardSet'>, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db.cardSet.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}

const DAY_FMT_KEY = (d: Date | null | undefined): Ymd | null => (d ? toMexicoCityDateKey(d) : null);

/** El primer día con datos entre varias fuentes (`null` = ninguna tiene nada). */
export function earliestDay(...days: (Ymd | Date | null | undefined)[]): Ymd | null {
  let min: Ymd | null = null;
  for (const d of days) {
    const day = d instanceof Date ? DAY_FMT_KEY(d) : (d ?? null);
    if (day && (min === null || day < min)) min = day;
  }
  return min;
}

/**
 * §1: los cubos con `values`, `change` y `basis`. `valuesOf(tramo, extremo)` da las métricas de un tramo; `beforeData` deja todo en
 * `null` (nunca ceros antes del primer dato).
 */
export function buildBuckets<M extends string>(
  f: Frame,
  dataStart: Ymd | null,
  metrics: Record<M, Unit>,
  valuesOf: (r: Range) => Record<M, number | null>,
  beforeDataOf: (r: Range) => boolean = (r) => dataStart === null || r.to < dataStart,
): DashBucket<M>[] {
  const keys = Object.keys(metrics) as M[];
  const empty = () => Object.fromEntries(keys.map((k) => [k, null])) as Record<M, number | null>;
  return f.buckets.map((b) => {
    const basis = comparisonBasis(dataStart, b.prev).basis;
    const beforeData = beforeDataOf(b);
    const values = beforeData ? empty() : valuesOf(b);
    const previous = basis === 'none' || beforeData ? empty() : valuesOf(b.prev);
    const change = Object.fromEntries(keys.map((k) => [k, changeOf(values[k], previous[k], metrics[k] === 'bps')])) as Record<M, ChangeValue>;
    return { from: b.from, to: b.to, inProgress: b.inProgress, beforeData, values, change, basis };
  });
}

export function chartOf<M extends string>(
  buckets: readonly DashBucket<M>[],
  metric: M,
  grain: DashGroupBy,
  unit: Unit,
  opts: { neutral?: boolean; lowerIsBetter?: boolean } = {},
): ChartTitle {
  return chartTitle(
    buckets.map((b) => ({ from: b.from, to: b.to, inProgress: b.inProgress, value: b.values[metric] })),
    { metric, grain, unit, ...opts },
  );
}
