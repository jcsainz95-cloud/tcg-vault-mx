'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { getOperationsDashboard } from '@/lib/api/reports-dashboard';
import { changeFromBps, changeFromDiff, fmtValue, moneyShort } from '@/lib/reports/dashboard/format';
import { monthsTouched, type DashState as UrlState } from '@/lib/reports/dashboard/state';
import type { PeriodNotice } from '@/lib/reports/period';
import type { OperationsDashboardResponse, OperationsMetric } from '@/types/reports-dashboard';
import { DashFrame } from '../Frame';
import { useDash, type Dash } from '../useDash';
import { Card, KpiGrid, type Kpi } from '../parts';
import { TrendChart } from '../TrendChart';
import { Matrix } from '../Matrix';
import { DashState, GroupSelector, TrendKey, useDashQuery, useMatrixRows, useTitle, useTrendBars, useTrendSub, useTrendTable } from './common';
import { LeadBlock } from './financeCards';
import { openMonth, TodayCard } from './Summary';

const METRIC_IDS: OperationsMetric[] = ['shipmentsIn', 'shipmentsOut', 'hoursToShip', 'shippingResult'];

function kpisOf(d: OperationsDashboardResponse, tm: (k: string) => string, l: AppLocale): Kpi[] {
  const none = d.compare.basis === 'none';
  const f = d.figures;
  const count = (id: 'shipmentsIn' | 'shipmentsOut'): Kpi => {
    const m = f[id];
    return { id, label: tm(id), value: fmtValue(m.value, 'count', l), change: none ? null : changeFromBps(m.deltaBps, l), before: none || m.previousValue === null ? null : fmtValue(m.previousValue, 'count', l) };
  };
  const h = f.hoursToShip;
  const out: Kpi[] = [
    count('shipmentsIn'),
    count('shipmentsOut'),
    { id: 'hoursToShip', label: tm('hoursToShip'), value: fmtValue(h.value, 'hours', l), change: none ? null : h.deltaBps !== null ? changeFromBps(h.deltaBps, l, 'less') : changeFromDiff(h.diff, 'hours', l), before: none || h.previous === null ? null : fmtValue(h.previous, 'hours', l) },
  ];
  const s = f.shippingResultCents;
  if (s) out.push({ id: 'shippingResult', label: tm('shippingResult'), value: fmtValue(s.cents, 'cents', l), change: none ? null : changeFromBps(s.deltaBps, l), before: none || s.previousCents === null ? null : moneyShort(s.previousCents, l) });
  return out;
}

function Trend({ dash, data, metric, id, span, title, selector }: { dash: Dash; data: OperationsDashboardResponse; metric: OperationsMetric; id: string; span: 5 | 6 | 7; title?: string | null; selector?: boolean }) {
  const titleOf = useTitle();
  const bars = useTrendBars();
  const table = useTrendTable();
  const sub = useTrendSub();
  const tm = useTranslations('admin.dash.metric');
  const groupBy = data.period.groupBy;
  const year = data.compare.mode === 'year';
  const rows = bars(data.buckets, metric, groupBy, year, monthsTouched(data.period.from, data.period.to) > 1);
  return (
    <Card id={id} span={span} title={title ?? titleOf(data.titles.chart[metric]) ?? tm(metric)} sub={sub(metric, groupBy, year)} actions={selector ? <GroupSelector dash={dash} current={groupBy} /> : undefined} table={table(rows, metric)}>
      <TrendChart bars={rows} ariaLabel={tm(metric)} height={span === 6 ? 150 : 190} onPickMonth={(m) => openMonth(dash, m)} />
      <TrendKey groupBy={groupBy} year={year} inProgress={data.buckets.some((b) => b.inProgress)} />
    </Card>
  );
}

export function OperationsScreen({ initial, notice }: { initial: UrlState; notice: PeriodNotice | null }) {
  const tm = useTranslations('admin.dash.metric');
  const tmod = useTranslations('admin.modules');
  const locale = useLocale() as AppLocale;
  const dash = useDash(initial, notice);
  const q = useDashQuery(dash, 'operations', getOperationsDashboard);
  const data = q.data;
  const title = useTitle();
  const rows = useMatrixRows();
  const money = !!data?.figures.shippingResultCents;
  const chosen = dash.state.metric && (METRIC_IDS as string[]).includes(dash.state.metric) ? (dash.state.metric as OperationsMetric) : 'shipmentsIn';
  const picked: OperationsMetric = !money && chosen === 'shippingResult' ? 'shipmentsIn' : chosen;
  const second: OperationsMetric = picked === 'shipmentsOut' ? 'shipmentsIn' : 'shipmentsOut';

  return (
    <DashFrame dash={dash} report="operations" title={tmod('reportsOps')} compare={data?.compare}>
      <DashState query={q} hasData={!!data}>
        {data && (
          <>
            <LeadBlock lead={title(data.titles.lead)} sub={money ? title(data.titles.sub) : null} />
            <KpiGrid items={kpisOf(data, (k) => tm(k), locale)} selected={picked} onPick={(id) => dash.update({ metric: id })} />
            <div className="dash-grid">
              <Trend dash={dash} data={data} metric={picked} id="trend" span={7} selector />
              <Trend dash={dash} data={data} metric={second} id="trend-second" span={5} />
              {picked !== 'hoursToShip' && <Trend dash={dash} data={data} metric="hoursToShip" id="hours" span={6} />}
              {money && picked !== 'shippingResult' && <Trend dash={dash} data={data} metric="shippingResult" id="shipping" span={6} />}
              <Card id="matrix" span={12} title={tm('matrixOps')} sub={tm('matrixOpsSub')}>
                <Matrix months={data.matrix.months} rows={rows.metrics(money ? data.matrix : { ...data.matrix, rows: data.matrix.rows.filter((r) => r.key !== 'shippingResult') }, data.compare.basis)} selected={[data.period.from.substring(0, 7), data.period.to.substring(0, 7)]} onMonth={(m) => openMonth(dash, m)} caption={tm('matrixOps')} />
              </Card>
            </div>
          </>
        )}
      </DashState>
      <div className="dash-grid">
        <TodayCard />
      </div>
    </DashFrame>
  );
}
