'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { QueryState } from '@/components/ui/QueryState';
import { Skeleton } from '@/components/ui/Skeleton';
import type { DashQuery } from '@/lib/api/reports-dashboard';
import {
  changeFromBps,
  changeFromDiffBps,
  dayLong,
  dayMonth,
  fmtValue,
  monthLong,
  monthShort,
  per100FromBps,
  type Change,
  type Polarity,
  type Unit,
} from '@/lib/reports/dashboard/format';
import { titleArgs, type AnyTitle } from '@/lib/reports/dashboard/titles';
import { groupAllowed, monthOf, monthsTouched } from '@/lib/reports/dashboard/state';
import type { ChangeValue, DashBasis, DashBucket, DashGroupBy, DashMatrix } from '@/types/reports-dashboard';
import type { TrendBar } from '../TrendChart';
import type { MatrixLine } from '../Matrix';
import type { Dash } from '../useDash';
import { useLineName } from '../Frame';

export interface MetricSpec {
  unit: Unit;
  polarity: Polarity;
  /** La variación viene en puntos (`diffBps`), no en porcentaje. */
  points?: boolean;
  /** «Compran de cada 100»: puntos base escritos como número. */
  per100?: boolean;
}

export const METRICS: Record<string, MetricSpec> = {
  netSales: { unit: 'cents', polarity: 'more' },
  grossProfit: { unit: 'cents', polarity: 'more' },
  marginBps: { unit: 'bps', polarity: 'more', points: true },
  result: { unit: 'cents', polarity: 'more' },
  contribution: { unit: 'cents', polarity: 'more' },
  orders: { unit: 'count', polarity: 'more' },
  avgTicket: { unit: 'cents', polarity: 'more' },
  pieces: { unit: 'count', polarity: 'more' },
  purchasesPaid: { unit: 'cents', polarity: 'neutral' },
  cogs: { unit: 'cents', polarity: 'neutral' },
  paymentFee: { unit: 'cents', polarity: 'less' },
  shipping: { unit: 'cents', polarity: 'more' },
  fixedCosts: { unit: 'cents', polarity: 'less' },
  resultBps: { unit: 'bps', polarity: 'more', points: true },
  paid: { unit: 'cents', polarity: 'neutral' },
  paidCredit: { unit: 'cents', polarity: 'neutral' },
  replenishPer100: { unit: 'per100', polarity: 'neutral' },
  cost: { unit: 'cents', polarity: 'neutral' },
  stalePieces: { unit: 'count', polarity: 'less' },
  monthsOfInventory: { unit: 'months', polarity: 'less' },
  shipmentsIn: { unit: 'count', polarity: 'more' },
  shipmentsOut: { unit: 'count', polarity: 'more' },
  hoursToShip: { unit: 'hours', polarity: 'less' },
  shippingResult: { unit: 'cents', polarity: 'more' },
  visits: { unit: 'count', polarity: 'more' },
  conversion: { unit: 'bps', polarity: 'more', points: true, per100: true },
  paidOrders: { unit: 'count', polarity: 'more' },
};

export function changeOf(c: ChangeValue | undefined, metric: string, l: AppLocale, basis?: DashBasis): Change | null {
  if (!c || basis === 'none') return null;
  const spec = METRICS[metric];
  return spec.points ? changeFromDiffBps(c.diffBps, l, spec.polarity) : changeFromBps(c.deltaBps, l, spec.polarity);
}

export function valueText(v: number | null | undefined, metric: string, l: AppLocale, style: 'short' | 'tight' | 'full' = 'short'): string {
  const spec = METRICS[metric];
  if (spec.per100) return per100FromBps(v ?? null, l);
  return fmtValue(v, spec.unit, l, style);
}

/** Lectura única de la pantalla; conserva lo anterior mientras llega lo nuevo (sin parpadeo). */
export function useDashQuery<T>(dash: Dash, key: string, fetcher: (q: DashQuery) => Promise<T>, extra: { line?: boolean; origin?: boolean } = {}, enabled = true) {
  const { state, range } = dash;
  const q: DashQuery = {
    from: range.from,
    to: range.to,
    groupBy: state.groupBy && groupAllowed(state.groupBy, range) ? state.groupBy : null,
    compare: state.compare,
    ...(extra.line ? { line: state.line, setId: state.setId } : {}),
    ...(extra.origin ? { origin: state.origin } : {}),
  };
  return useQuery({ queryKey: ['dash', key, q], queryFn: () => fetcher(q), enabled: enabled && dash.ready, placeholderData: keepPreviousData, retry: false });
}

type Q = { isLoading: boolean; isPending?: boolean; isError: boolean; error?: unknown; refetch: () => unknown };

export function DashState({ query, hasData, children }: { query: Q; hasData: boolean; children: React.ReactNode }) {
  return (
    <QueryState isLoading={!hasData && !query.isError} isError={query.isError} error={query.error} onRetry={() => void query.refetch()} loading={<Skeleton className="h-96" />}>
      {children}
    </QueryState>
  );
}

export function useTitle(scope = '') {
  const t = useTranslations('admin.dash.title');
  const tm = useTranslations('admin.dash.metric');
  const line = useLineName();
  const locale = useLocale() as AppLocale;
  return (title: AnyTitle | null | undefined): string | null => {
    if (!title) return null;
    return t(title.ruleId, titleArgs(title, { locale, metric: (id) => tm(id), line, scope }));
  };
}

/** Barras de la gráfica principal a partir de los cubos del servidor. */
export interface RowChange {
  name: string;
  value: string;
  before?: string | null;
  change?: Change | null;
}

/** Tabla de una tarjeta por filas: aquí queda el «antes»; en pantalla va la variación del servidor. */
export function useRowTable() {
  const t = useTranslations('admin.dash.cols');
  return (rows: RowChange[]) => ({ head: [t('item'), t('value'), t('before'), t('change')], rows: rows.map((r) => [r.name, r.value, r.before ?? '—', r.change?.text ?? '—']) });
}

export function useTrendBars() {
  const t = useTranslations('admin.dash');
  const locale = useLocale() as AppLocale;
  return function bars<M extends string>(buckets: DashBucket<M>[], metric: M, groupBy: DashGroupBy, year: boolean, multiMonth: boolean): TrendBar[] {
    return buckets.map((b, i) => {
      const value = b.values[metric];
      const c = changeOf(b.change[metric], metric, locale, b.basis);
      const month = groupBy === 'month' ? monthOf(b.from) : undefined;
      const axis = month
        ? `${monthShort(month, locale)}${month.endsWith('-01') ? ` ${month.slice(2, 4)}` : ''}`
        : i === 0 || b.from.endsWith('-01') || groupBy === 'week'
          ? dayMonth(b.from, locale)
          : String(Number(b.from.slice(8)));
      const name = month ? monthLong(month, locale) : groupBy === 'week' ? t('chart.weekOf', { day: dayLong(b.from, locale) }) : dayLong(b.from, locale);
      const previous = b.change[metric]?.previous;
      const text = b.beforeData ? t('chart.noData') : valueText(value, metric, locale, 'full');
      const detail = [
        `${name}${b.inProgress ? `, ${t('chart.inProgress')}` : ''}: ${text}`,
        previous != null && b.basis !== 'none' ? t('chart.was', { value: valueText(previous, metric, locale, 'full'), change: c?.text ?? '—' }) : null,
        month && multiMonth ? t('chart.tapDays') : null,
      ]
        .filter(Boolean)
        .join('. ');
      return {
        id: b.from,
        axis,
        name,
        value,
        ghost: year && b.basis !== 'none' ? (previous ?? null) : null,
        valueText: value === null ? '' : valueText(value, metric, locale, 'tight').replace(/^(\$?)/, '$1'),
        change: c,
        inProgress: b.inProgress,
        month: multiMonth ? month : undefined,
        detail,
      };
    });
  };
}

/** Tabla equivalente de la gráfica principal. */
export function useTrendTable() {
  const t = useTranslations('admin.dash');
  const tm = useTranslations('admin.dash.metric');
  const locale = useLocale() as AppLocale;
  return (bars: TrendBar[], metric: string) => ({
    head: [t('chart.period'), tm(metric), t('matrix.change')],
    rows: bars.map((b) => [b.name, valueText(b.value, metric, locale, 'full'), b.change?.text ?? '—']),
  });
}

export function GroupSelector({ dash, current }: { dash: Dash; current: DashGroupBy }) {
  const t = useTranslations('admin.dash.group');
  const single = monthsTouched(dash.range.from, dash.range.to) < 2;
  return (
    <div className="dash-group" role="group" aria-label={t('label')}>
      {(['month', 'week', 'day'] as const).map((g) => (
        <button key={g} type="button" data-testid={`group-${g}`} aria-pressed={current === g} disabled={!groupAllowed(g, dash.range) || (g === 'month' && single)} onClick={() => dash.update({ groupBy: g })}>
          {t(g)}
        </button>
      ))}
    </div>
  );
}

/** Pie de la gráfica: qué se compara y qué significan el rayado y el gris. */
export function TrendKey({ groupBy, year, inProgress }: { groupBy: DashGroupBy; year: boolean; inProgress: boolean }) {
  const t = useTranslations('admin.dash.chart');
  return (
    <p className="dash-key">
      {year && (
        <>
          <i className="dash-swatch-ghost" aria-hidden="true" />
          <span>{t('yearAgo')}</span>
        </>
      )}
      {inProgress && (
        <>
          <i className="dash-swatch-hatch" aria-hidden="true" />
          <span>{groupBy === 'month' ? t('partialMonth') : t('partialPeriod')}</span>
        </>
      )}
    </p>
  );
}

export function useTrendSub() {
  const t = useTranslations('admin.dash.chart');
  const tm = useTranslations('admin.dash.metric');
  return (metric: string, groupBy: DashGroupBy, year: boolean) => t('sub', { metric: tm(metric), against: year ? 'year' : groupBy });
}

export function useMatrixRows() {
  const tm = useTranslations('admin.dash.metric');
  const line = useLineName();
  const locale = useLocale() as AppLocale;
  const t = useTranslations('admin.dash');
  return {
    metrics<K extends string>(m: DashMatrix<K>, basis: DashBasis, extra: Partial<Record<K, Partial<MatrixLine>>> = {}): MatrixLine[] {
      return m.rows.map((r) => ({
        id: r.key,
        label: tm(r.key as string),
        values: r.values,
        unit: METRICS[r.key].unit,
        per100: METRICS[r.key].per100,
        change: changeOf(r.change, r.key, locale, basis),
        ...extra[r.key],
      }));
    },
    lines(m: DashMatrix<string>, basis: DashBasis, unit: Unit, metric: string, selected: string | null, onPick: (id: string) => void): MatrixLine[] {
      return m.rows.map((r) => ({
        id: r.key,
        label: r.key === 'total' ? t('total') : line(r.key),
        values: r.values,
        unit,
        change: changeOf(r.change, metric, locale, basis),
        total: r.key === 'total',
        selected: selected === r.key,
        onPick: r.key === 'total' ? undefined : () => onPick(r.key),
      }));
    },
  };
}
