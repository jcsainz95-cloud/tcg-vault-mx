/** dashboard-common.ts — §REPORTES-TABLERO: filtros (`line`, `setId`) y piezas de respuesta comunes a los tableros. */
import { parseEnumFilter } from '../../../common/enum-filter';
import { BusinessException } from '../../../common/business.exception';
import type { PrismaService } from '../../../prisma/prisma.service';
import { comparisonBasis, type Ymd } from '../../sales-analytics/sales-period';
import { badRequest, isBlank } from '../reports-a/period';
import { PNL_LINES } from '../pnl-allocation';
import type { Frame } from './dashboard-period';
import type { Selection } from './dashboard-scan';
import type { DashCompareInfo, DashLineFilter, DashPeriod } from './dashboard.types';

export const DASH_LINE_VALUES: readonly DashLineFilter[] = [...PNL_LINES, 'all'];

/** `line`/`setId`; `setId` inexistente ⇒ 404. */
export async function readFilters(db: Pick<PrismaService, 'cardSet'>, q: { line?: unknown; setId?: unknown }): Promise<Selection & { setName: string | null }> {
  const line = parseEnumFilter('line', q.line, DASH_LINE_VALUES) ?? 'all';
  if (isBlank(q.setId)) return { line, setId: null, setName: null };
  if (typeof q.setId !== 'string' || q.setId.length > 100) badRequest('setId', 'invalid setId');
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
