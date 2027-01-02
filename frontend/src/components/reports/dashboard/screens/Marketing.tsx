'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { getMarketingDashboard } from '@/lib/api/reports-dashboard';
import { Banner } from '@/components/ui/Banner';
import { formatCount } from '@/lib/format';
import { pct, changeFromBps, changeFromDiffBps, dayLong, per100FromBps } from '@/lib/reports/dashboard/format';
import { monthsTouched, type DashState as UrlState } from '@/lib/reports/dashboard/state';
import type { MarketingDashboardResponse, MarketingMetric } from '@/types/reports-dashboard';
import { DashFrame } from '../Frame';
import { useDash, type Dash } from '../useDash';
import { Card, KpiGrid, Ranking, type Kpi } from '../parts';
import { TrendChart } from '../TrendChart';
import { SmallMultiples } from '../SmallMultiples';
import { Matrix } from '../Matrix';
import { DashState, GroupSelector, TrendKey, useDashQuery, useMatrixRows, useTitle, useTrendBars, useTrendSub, useTrendTable, useRowTable } from './common';
import { LeadBlock } from './financeCards';
import { openMonth } from './Summary';

const METRIC_IDS: MarketingMetric[] = ['visits', 'conversion', 'paidOrders'];

function kpisOf(d: MarketingDashboardResponse, tm: (k: string) => string, l: AppLocale): Kpi[] {
  const none = d.compare.basis === 'none';
  const { visits, conversionBps, paidOrders } = d.figures;
  const count = (id: string, m: typeof visits): Kpi => ({ id, label: tm(id), value: m.value === null ? '—' : formatCount(m.value, l), change: none ? null : changeFromBps(m.deltaBps, l), before: none || m.previousValue === null ? null : formatCount(m.previousValue, l) });
  return [
    count('visits', visits),
    count('paidOrders', paidOrders),
    { id: 'conversion', label: tm('conversion'), value: per100FromBps(conversionBps.value, l), change: none ? null : changeFromDiffBps(conversionBps.diffBps, l), before: none || conversionBps.previous === null ? null : per100FromBps(conversionBps.previous, l) },
  ];
}

function Trend({ dash, data, metric }: { dash: Dash; data: MarketingDashboardResponse; metric: MarketingMetric }) {
  const title = useTitle();
  const bars = useTrendBars();
  const table = useTrendTable();
  const sub = useTrendSub();
  const tm = useTranslations('admin.dash.metric');
  const groupBy = data.period.groupBy;
  const year = data.compare.mode === 'year';
  const rows = bars(data.buckets, metric, groupBy, year, monthsTouched(data.period.from, data.period.to) > 1);
  return (
    <Card id="trend" span={7} title={title(data.titles.chart[metric])} sub={sub(metric, groupBy, year)} actions={<GroupSelector dash={dash} current={groupBy} />} table={table(rows, metric)}>
      <TrendChart bars={rows} ariaLabel={tm(metric)} onPickMonth={(m) => openMonth(dash, m)} />
      <TrendKey groupBy={groupBy} year={year} inProgress={data.buckets.some((b) => b.inProgress)} />
    </Card>
  );
}

/** Marketing › Resumen del súper-admin (parte 2 §4). Visitas y embudo: solo quien aceptó cookies. */
export function MarketingScreen({ initial, title: heading, tabs }: { initial: UrlState; title?: string; tabs?: React.ReactNode }) {
  const t = useTranslations('admin.dash.marketing');
  const tb = useTranslations('admin.dash');
  const tm = useTranslations('admin.dash.metric');
  const to = useTranslations('admin.dash.origin');
  const locale = useLocale() as AppLocale;
  const dash = useDash(initial);
  const q = useDashQuery(dash, 'marketing', getMarketingDashboard, { origin: true });
  const data = q.data;
  const title = useTitle();
  const rows = useMatrixRows();
  const picked = dash.state.metric && (METRIC_IDS as string[]).includes(dash.state.metric) ? (dash.state.metric as MarketingMetric) : 'visits';
  const pick = (id: string) => dash.update({ origin: dash.state.origin === id ? null : (id as typeof dash.state.origin) });
  const none = data?.compare.basis === 'none';
  const mark = data?.compare.mode === 'year' ? tb('chart.yearAgo') : tb('chart.previous');

  const table = useRowTable();
  const funnel = (data?.funnel ?? []).map((f) => ({
    id: f.step,
    name: t(`step.${f.step}`),
    sub: f.passBps === null ? undefined : t('pass', { pct: pct(f.passBps, locale) }),
    value: f.count ?? 0,
    previous: none ? null : f.previous,
    valueText: f.count === null ? '—' : formatCount(f.count, locale),
    change: none ? undefined : changeFromBps(f.changeBps, locale),
  }));
  const origins = (data?.byOrigin ?? []).map((o) => ({
    id: o.origin,
    name: to(o.origin),
    value: o.visits === null ? '—' : formatCount(o.visits, locale),
    before: none || o.previousVisits === null ? null : formatCount(o.previousVisits, locale),
    change: none ? undefined : changeFromBps(o.changeBps, locale),
    series: o.series,
  }));
  const orders = (data?.byOrigin ?? []).map((o) => ({
    id: o.origin,
    name: to(o.origin),
    value: o.paidOrders,
    previous: none ? null : o.previousPaidOrders,
    valueText: formatCount(o.paidOrders, locale),
    change: none ? undefined : changeFromBps(o.paidOrdersChangeBps, locale),
  }));
  return (
    <DashFrame dash={dash} report="marketing" title={heading} tabs={tabs} filters={['origin']} compare={data?.compare}>
      <DashState query={q} hasData={!!data}>
        {data && (
          <>
            <LeadBlock lead={title(data.titles.lead)} sub={t('consent')} />
            {!data.measured && <Banner variant="warning" role="status">{t('unmeasured')}</Banner>}
            {data.measured && data.period.to >= data.processingFrom && <p className="dash-footnote" data-testid="processing">{t('processing', { day: dayLong(data.processingFrom, locale) })}</p>}
            <KpiGrid items={kpisOf(data, (k) => tm(k), locale)} selected={picked} onPick={(id) => dash.update({ metric: id })} />
            <div className="dash-grid">
              <Trend dash={dash} data={data} metric={picked} />
              <Card id="funnel" span={5} title={t('funnelTitle')} sub={data.filters.origin === 'all' ? t('funnelSub') : t('funnelSubTotal')} table={data.measured ? table(funnel.map((r) => ({ name: r.name, value: r.valueText, before: r.previous === null ? null : formatCount(r.previous, locale), change: r.change }))) : undefined}>
                {data.measured ? (
                  <Ranking
                    stacked
                    mark={mark}
                    rows={funnel}
                  />
                ) : (
                  <p className="dash-none">{t('noVisits')}</p>
                )}
              </Card>
              <Card id="origins" span={12} title={t('originsTitle')} sub={t('originsSub')} table={data.measured ? table(origins) : undefined}>
                {data.measured ? (
                  <SmallMultiples
                    inProgress={data.buckets.map((b) => b.inProgress)}
                    selected={dash.state.origin}
                    onPick={pick}
                    items={origins.map((r) => ({ id: r.id, name: r.name, valueText: r.value, change: r.change, series: r.series }))}
                  />
                ) : (
                  <p className="dash-none">{t('noVisits')}</p>
                )}
              </Card>
              <Card id="origin-orders" span={12} title={t('ordersTitle')} sub={t('ordersSub')} table={table(orders.map((r) => ({ name: r.name, value: r.valueText, before: r.previous === null ? null : formatCount(r.previous, locale), change: r.change })))}>
                <Ranking
                  testid="origin-orders"
                  selected={dash.state.origin}
                  onPick={pick}
                  mark={mark}
                  rows={orders}
                />
              </Card>
              <Card id="matrix" span={12} title={t('matrixTitle')} sub={t('matrixSub')}>
                <Matrix months={data.matrix.months} rows={rows.metrics(data.matrix, data.compare.basis)} selected={[data.period.from.substring(0, 7), data.period.to.substring(0, 7)]} onMonth={(m) => openMonth(dash, m)} caption={t('matrixTitle')} />
              </Card>
            </div>
          </>
        )}
      </DashState>
    </DashFrame>
  );
}
