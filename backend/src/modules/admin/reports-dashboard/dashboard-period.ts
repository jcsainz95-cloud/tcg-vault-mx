/**
 * dashboard-period.ts — §REPORTES-TABLERO §1: periodo, detalle (`groupBy`), comparación (`prev|year`), cubos y meses de matriz.
 * Puro (sin base ni reloj propio). Días civiles de México (`Ymd`).
 */
import { BusinessException } from '../../../common/business.exception';
import { parseEnumFilter } from '../../../common/enum-filter';
import { deltaOf } from '../pnl-core';
import { addDays, bucketsOf, daysBetween, shiftBackMonths, todayMx, type Ymd } from '../../sales-analytics/sales-period';
import { badRequest, DATA_FLOOR, readRequiredPeriod } from '../reports-a/period';
import { daysInMonth, monthsOfRange } from '../reports-a/proration';
import type { BpsDelta, ChangeValue, CountDelta, DashCompare, DashGroupBy, MoneyDelta } from './dashboard.types';

export const DASH_GROUP_BY_VALUES = ['day', 'week', 'month'] as const;
export const DASH_COMPARE_VALUES = ['prev', 'year'] as const;

export interface DashLimits {
  /** Días máximos con detalle diario / semanal; cubos máximos mensuales. */
  day: number;
  week: number;
  month: number;
}
export const SCREEN_LIMITS: DashLimits = { day: 62, week: 248, month: 120 };
export const EXPORT_LIMITS: DashLimits = { day: 366, week: 742, month: 120 };

export interface Range {
  from: Ymd;
  to: Ymd;
}
export interface FrameBucket extends Range {
  inProgress: boolean;
  prev: Range;
}
export interface Frame extends Range {
  today: Ymd;
  days: number;
  toDate: boolean;
  groupBy: DashGroupBy;
  mode: DashCompare;
  cmp: Range & { clamped: boolean };
  buckets: FrameBucket[];
}

export interface FrameQuery {
  from?: unknown;
  to?: unknown;
  groupBy?: unknown;
  compare?: unknown;
}

const shiftRange = (r: Range, months: number): Range & { clamped: boolean } => {
  const f = shiftBackMonths(r.from, months);
  const t = shiftBackMonths(r.to, months);
  return { from: f.ymd, to: t.ymd, clamped: f.clamped || t.clamped };
};

/** §1 «Comparar»: el tramo anterior del periodo completo. */
export function compareRange(mode: DashCompare, per: Range): Range & { clamped: boolean } {
  if (mode === 'year') return shiftRange(per, 12);
  if (per.from.slice(8) === '01') return shiftRange(per, monthsOfRange(per.from, per.to).length);
  const days = daysBetween(per.from, per.to) + 1;
  return { from: addDays(per.from, -days), to: addDays(per.from, -1), clamped: false };
}

/** §1 «Comparar»: el tramo anterior de UN cubo. */
export function bucketPrevious(mode: DashCompare, groupBy: DashGroupBy, b: Range): Range {
  const r = mode === 'year' ? shiftRange(b, 12) : groupBy === 'month' ? shiftRange(b, 1) : { from: addDays(b.from, -7), to: addDays(b.to, -7) };
  return { from: r.from, to: r.to };
}

export function readFrame(q: FrameQuery, now: Date, limits: DashLimits = SCREEN_LIMITS): Frame {
  const { from, to } = readRequiredPeriod(q.from, q.to);
  const today = todayMx(now);
  if (to > today) badRequest('to', 'to must not be after today (America/Mexico_City)');
  const days = daysBetween(from, to) + 1;
  const months = monthsOfRange(from, to).length;
  const allowed: DashGroupBy[] = [];
  if (days <= limits.day) allowed.push('day');
  if (days <= limits.week) allowed.push('week');
  if (months <= limits.month) allowed.push('month');
  const asked = parseEnumFilter('groupBy', q.groupBy, DASH_GROUP_BY_VALUES);
  const groupBy: DashGroupBy = asked ?? (months === 1 ? 'day' : 'month');
  if (!allowed.includes(groupBy)) {
    throw BusinessException.badRequest('VALIDATION_ERROR', 'groupBy not available for this period', { field: 'groupBy', allowed });
  }
  const mode: DashCompare = parseEnumFilter('compare', q.compare, DASH_COMPARE_VALUES) ?? 'prev';
  const buckets = bucketsOf(from, to, groupBy).map((b) => ({ ...b, inProgress: b.to === today, prev: bucketPrevious(mode, groupBy, b) }));
  return { from, to, today, days, toDate: to === today, groupBy, mode, cmp: compareRange(mode, { from, to }), buckets };
}

/** Rango de un mes de la matriz/tira, recortado a hoy. */
export function monthRange(ym: string, today: Ymd): Range {
  const end = `${ym}-${String(daysInMonth(ym)).padStart(2, '0')}`;
  return { from: `${ym}-01`, to: end > today ? today : end };
}

/** `ym` − `n` meses. */
export function shiftYm(ym: string, n: number): string {
  const t = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 - n;
  return `${String(Math.floor(t / 12)).padStart(4, '0')}-${String((t % 12) + 1).padStart(2, '0')}`;
}

/** Los meses de la matriz: 12 que terminan en el mes de `to`, solo desde el primer mes con datos. */
export function matrixMonths(to: Ymd, dataStart: Ymd | null): string[] {
  if (dataStart === null) return [];
  const last = to.slice(0, 7);
  const first = dataStart.slice(0, 7);
  return Array.from({ length: 12 }, (_, i) => shiftYm(last, 11 - i)).filter((m) => m >= first);
}

/** El tramo que se barre UNA vez: comparaciones, cubos, periodo y matriz. */
export function scanRange(f: Frame, months: readonly string[]): Range {
  let from = f.from < f.cmp.from ? f.from : f.cmp.from;
  for (const b of f.buckets) if (b.prev.from < from) from = b.prev.from;
  let to = f.to;
  if (months.length) {
    const m0 = `${months[0]}-01`;
    if (m0 < from) from = m0;
    const end = monthRange(months[months.length - 1], f.today).to;
    if (end > to) to = end;
  }
  return { from: from < DATA_FLOOR ? DATA_FLOOR : from, to };
}

// ── variaciones (el navegador no las calcula) ──

export function moneyDelta(cur: number | null, prev: number | null): MoneyDelta {
  if (cur === null || prev === null) return { cents: cur, previousCents: prev, deltaCents: null, deltaBps: null };
  return deltaOf(cur, prev);
}
export function countDelta(cur: number | null, prev: number | null): CountDelta {
  if (cur === null || prev === null) return { value: cur, previousValue: prev, deltaValue: null, deltaBps: null };
  const d = deltaOf(cur, prev);
  return { value: cur, previousValue: prev, deltaValue: d.deltaCents, deltaBps: d.deltaBps };
}
export function bpsDelta(cur: number | null, prev: number | null): BpsDelta {
  return { value: cur, previous: prev, diffBps: cur === null || prev === null ? null : cur - prev };
}
export function changeOf(cur: number | null, prev: number | null, isBps: boolean): ChangeValue {
  if (isBps) return { previous: prev, diffBps: cur === null || prev === null ? null : cur - prev };
  return { previous: prev, deltaBps: cur === null || prev === null ? null : deltaOf(cur, prev).deltaBps };
}
/** Variación de una fila (`…_TABLERO` §2): la fórmula de `deltaBps`; `null` si falta alguno o el anterior es 0. */
export const changeBpsOf = (cur: number | null, prev: number | null): number | null => (cur === null || prev === null ? null : deltaOf(cur, prev).deltaBps);
/** Redondeo a 1 decimal. */
export const round1 = (x: number) => Math.round(x * 10) / 10;
