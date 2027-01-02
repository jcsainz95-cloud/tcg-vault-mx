/**
 * §REPORTES-TABLERO §1 — el periodo y los filtros viven en la URL (`preset,from,to,groupBy,compare,line,setId,metric,origin`).
 * Aquí SOLO se mueven fechas civiles (días y meses); ⛔ ninguna cifra.
 */
import { addDays, isRealYmd, parsePeriodNotice, spanDays, todayMx, type PeriodNotice } from '@/lib/reports/period';
import type { DashCompare, DashGroupBy, DashLine, DashOrigin } from '@/types/reports-dashboard';

export const DASH_LINES: DashLine[] = ['sealed', 'raw', 'graded', 'accessory', 'unassigned'];
export const DASH_ORIGINS: DashOrigin[] = ['instagram_organic', 'instagram_paid', 'google', 'ai', 'direct_other'];
const GROUPS: DashGroupBy[] = ['day', 'week', 'month'];

export interface DashState {
  /** `default` = sin periodo en la URL (últimos 6 meses, o los que haya); `all` = desde el primer mes con datos. */
  mode: 'default' | 'all' | 'range';
  from: string | null;
  to: string | null;
  groupBy: DashGroupBy | null;
  compare: DashCompare;
  line: DashLine | null;
  setId: string | null;
  metric: string | null;
  origin: DashOrigin | null;
}

export const DEFAULT_STATE: DashState = { mode: 'default', from: null, to: null, groupBy: null, compare: 'prev', line: null, setId: null, metric: null, origin: null };

type Raw = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

/** Enlaces nuevos (`custom`, `all`) y los 9 `preset=` de hoy (con sus avisos de `parsePeriod`). */
export function parseDashState(sp: Raw, today: string = todayMx()): { state: DashState; notice: PeriodNotice | null } {
  const preset = one(sp.preset);
  const groupBy = one(sp.groupBy) as DashGroupBy | undefined;
  const compare = one(sp.compare);
  const line = one(sp.line) as DashLine | undefined;
  const origin = one(sp.origin) as DashOrigin | undefined;
  const state: DashState = {
    ...DEFAULT_STATE,
    groupBy: groupBy && GROUPS.includes(groupBy) ? groupBy : null,
    compare: compare === 'year' || (!compare && preset === 'year') ? 'year' : 'prev',
    line: line && DASH_LINES.includes(line) ? line : null,
    setId: one(sp.setId) ?? null,
    metric: one(sp.metric) ?? null,
    origin: origin && DASH_ORIGINS.includes(origin) ? origin : null,
  };
  const from = one(sp.from);
  const to = one(sp.to);
  if (preset === 'all') return { state: { ...state, mode: 'all' }, notice: null };
  if (!preset && !from && !to) return { state, notice: null };
  const p = parsePeriodNotice(sp, today);
  // El aviso dice qué se muestra («Este mes»): la pantalla enseña justo ese periodo, no el de fábrica.
  if (p.notice) return { state: { ...state, mode: 'range', from: p.period.from, to: p.period.to }, notice: p.notice };
  return { state: { ...state, mode: 'range', from: p.period.from, to: p.period.to }, notice: null };
}

/** §6: «Año pasado» solo existe si el mismo periodo de un año antes ya tiene datos. */
export function yearReady(r: Range, firstMonth: string | null): boolean {
  return addMonths(monthOf(r.to), -12) >= (firstMonth ?? monthOf(r.to));
}

export function dashSearch(s: DashState): string {
  const q = new URLSearchParams();
  if (s.mode === 'all') q.set('preset', 'all');
  if (s.mode === 'range' && s.from && s.to) {
    q.set('preset', 'custom');
    q.set('from', s.from);
    q.set('to', s.to);
  }
  if (s.groupBy) q.set('groupBy', s.groupBy);
  if (s.compare === 'year') q.set('compare', 'year');
  if (s.line) q.set('line', s.line);
  if (s.setId) q.set('setId', s.setId);
  if (s.metric) q.set('metric', s.metric);
  if (s.origin) q.set('origin', s.origin);
  const str = q.toString();
  return str ? `?${str}` : '';
}

const OWN_KEYS = ['preset', 'from', 'to', 'groupBy', 'compare', 'line', 'setId', 'metric', 'origin'];

/** La URL nueva: las claves del tablero se sustituyen; las de otros (p. ej. `pantalla` de Marketing) se conservan. */
export function mergeSearch(current: string, dash: string): string {
  const q = new URLSearchParams(current);
  for (const k of OWN_KEYS) q.delete(k);
  new URLSearchParams(dash).forEach((v, k) => q.set(k, v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const monthOf = (ymd: string) => ymd.slice(0, 7);
export function addMonths(ym: string, n: number): string {
  const t = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
export const monthStart = (ym: string) => `${ym}-01`;
export const monthEnd = (ym: string) => addDays(monthStart(addMonths(ym, 1)), -1);
export const monthDiff = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
export const monthsTouched = (from: string, to: string) => monthDiff(monthOf(from), monthOf(to)) + 1;

export interface Range {
  from: string;
  to: string;
}

/** Meses `m0..m1` como periodo, recortado a hoy. */
export function monthsRange(m0: string, m1: string, today: string): Range {
  const [a, b] = m0 <= m1 ? [m0, m1] : [m1, m0];
  const end = monthEnd(b);
  return { from: monthStart(a), to: end > today ? today : end };
}

/** El periodo efectivo. `firstMonth` = primer mes con datos (`/admin/reports/months`), o `null` sin datos. */
export function resolveRange(s: DashState, firstMonth: string | null, today: string): Range {
  if (s.mode === 'range' && s.from && s.to) return { from: s.from, to: s.to };
  const cur = monthOf(today);
  const first = firstMonth ?? cur;
  if (s.mode === 'all') return monthsRange(first, cur, today);
  const six = addMonths(cur, -5);
  return monthsRange(six > first ? six : first, cur, today);
}

/** Flechas: desplazan el periodo su propio largo, sin salirse de `[primer mes, hoy]`. */
export function shiftRange(r: Range, dir: -1 | 1, firstMonth: string, today: string): Range {
  const cur = monthOf(today);
  const aligned = r.from.endsWith('-01') && (r.to === today || r.to === monthEnd(monthOf(r.to)));
  if (!aligned) {
    const len = spanDays(r.from, r.to);
    let from = addDays(r.from, dir * len);
    let to = addDays(r.to, dir * len);
    if (to > today) {
      to = today;
      from = addDays(today, 1 - len);
    }
    return { from, to };
  }
  const n = monthsTouched(r.from, r.to);
  let m0 = addMonths(monthOf(r.from), dir * n);
  if (m0 < firstMonth) m0 = firstMonth;
  let m1 = addMonths(m0, n - 1);
  if (m1 > cur) {
    m1 = cur;
    m0 = addMonths(cur, 1 - n);
    if (m0 < firstMonth) m0 = firstMonth;
  }
  return monthsRange(m0, m1, today);
}

/** Botones 1/3/6/12: terminan en el mes del periodo vigente; toman lo que haya. */
export function lastMonths(n: number, r: Range, firstMonth: string, today: string): Range {
  const end = monthOf(r.to);
  let m0 = addMonths(end, 1 - n);
  let m1 = end;
  if (m0 < firstMonth) {
    m0 = firstMonth;
    m1 = addMonths(m0, n - 1);
    if (m1 > monthOf(today)) m1 = monthOf(today);
  }
  return monthsRange(m0, m1, today);
}

/** §1 «Detalle»: qué agrupaciones acepta el servidor para este periodo. */
export function groupAllowed(g: DashGroupBy, r: Range): boolean {
  const days = spanDays(r.from, r.to);
  if (g === 'day') return days <= 62;
  if (g === 'week') return days <= 248;
  return monthsTouched(r.from, r.to) <= 120;
}
