'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { getPurchasesDashboard } from '@/lib/api/reports-dashboard';
import { Banner } from '@/components/ui/Banner';
import { PurchasesView } from '@/app/[locale]/(admin)/admin/reportes/PurchasesView';
import { changeFromBps, moneyShort, monthLong } from '@/lib/reports/dashboard/format';
import { monthsTouched, type DashState as UrlState } from '@/lib/reports/dashboard/state';
import type { PeriodNotice } from '@/lib/reports/period';
import type { PurchasesDashboardResponse, PurchasesMetric } from '@/types/reports-dashboard';
import { DashFrame, useLineName } from '../Frame';
import { useDash, type Dash } from '../useDash';
import { Card, KpiGrid, type Kpi } from '../parts';
import { TrendChart } from '../TrendChart';
import { SmallMultiples } from '../SmallMultiples';
import { Matrix } from '../Matrix';
import { LegacyBlock } from '../legacy/LegacyBlock';
import { DashState, GroupSelector, TrendKey, useDashQuery, useMatrixRows, useTitle, useTrendBars, useTrendSub, useTrendTable, valueText, useRowTable } from './common';
import { LeadBlock } from './financeCards';
import { openMonth } from './Summary';

const KPIS = ['paid', 'pieces', 'replenishPer100', 'paidCredit'] as const;

function kpisOf(d: PurchasesDashboardResponse, tm: (k: string) => string, l: AppLocale): Kpi[] {
  const none = d.compare.basis === 'none';
  const f = d.figures;
  const source = { paid: f.paidCents, pieces: f.pieces, replenishPer100: f.replenishPer100Cents, paidCredit: f.paidCreditCents };
  return KPIS.map((id) => {
    const m = source[id];
    const value = 'cents' in m ? m.cents : m.value;
    const previous = 'cents' in m ? m.previousCents : m.previousValue;
    return { id, label: tm(id), value: valueText(value, id, l), change: none ? null : changeFromBps(m.deltaBps, l, 'neutral'), before: none || previous === null ? null : valueText(previous, id, l) };
  });
}

function Trend({ dash, data, metric, id, span = 12, selector }: { dash: Dash; data: PurchasesDashboardResponse; metric: PurchasesMetric; id: string; span?: 12; selector?: boolean }) {
  const title = useTitle();
  const bars = useTrendBars();
  const table = useTrendTable();
  const sub = useTrendSub();
  const tm = useTranslations('admin.dash.metric');
  const t = useTranslations('admin.dash.purchases');
  const groupBy = data.period.groupBy;
  const year = data.compare.mode === 'year';
  const rows = bars(data.buckets, metric, groupBy, year, monthsTouched(data.period.from, data.period.to) > 1);
  return (
    <Card id={id} span={span} title={title(data.titles.chart[metric])} sub={metric === 'replenishPer100' ? t('replenishSub') : sub(metric, groupBy, year)} actions={selector ? <GroupSelector dash={dash} current={groupBy} /> : undefined} table={table(rows, metric)}>
      <TrendChart bars={rows} ariaLabel={tm(metric)} height={selector ? 190 : 150} onPickMonth={(m) => openMonth(dash, m)} />
      <TrendKey groupBy={groupBy} year={year} inProgress={data.buckets.some((b) => b.inProgress)} />
    </Card>
  );
}

export function PurchasesScreen({ initial, notice }: { initial: UrlState; notice: PeriodNotice | null }) {
  const t = useTranslations('admin.dash.purchases');
  const tb = useTranslations('admin.dash');
  const tm = useTranslations('admin.dash.metric');
  const tmod = useTranslations('admin.modules');
  const locale = useLocale() as AppLocale;
  const dash = useDash(initial, notice);
  const q = useDashQuery(dash, 'purchases', getPurchasesDashboard, { line: true });
  const data = q.data;
  const line = useLineName();
  const title = useTitle();
  const rows = useMatrixRows();
  const picked = (dash.state.metric && (KPIS as readonly string[]).includes(dash.state.metric) ? dash.state.metric : 'paid') as PurchasesMetric;
  const pick = (id: string) => dash.update({ line: dash.state.line === id ? null : (id as typeof dash.state.line) });

  const table = useRowTable();
  const lineRows = (d: PurchasesDashboardResponse) => {
    const none = d.compare.basis === 'none';
    return d.byLine.map((b) => ({ id: b.line, name: line(b.line), value: moneyShort(b.paidCents, locale), before: none || b.previousPaidCents === null ? null : moneyShort(b.previousPaidCents, locale), change: none ? undefined : changeFromBps(b.changeBps, locale, 'neutral'), series: b.series }));
  };
  return (
    <DashFrame dash={dash} report="purchases" title={tmod('reportsPurchases')} filters={['line', 'set']} compare={data?.compare} setName={data?.filters.setName ?? null}>
      <DashState query={q} hasData={!!data}>
        {data && (
          <>
            <LeadBlock lead={title(data.titles.lead)} sub={t('creditNote')} />
            {data.costMissingCount > 0 && <Banner variant="warning" role="status">{t('costMissing', { count: data.costMissingCount })}</Banner>}
            <KpiGrid items={kpisOf(data, (k) => tm(k), locale)} selected={picked} onPick={(id) => dash.update({ metric: id })} />
            <div className="dash-grid">
              <Trend dash={dash} data={data} metric={picked} id="trend" selector />
              {picked !== 'replenishPer100' && <Trend dash={dash} data={data} metric="replenishPer100" id="replenish" />}
              <Card id="lines" span={12} title={t('linesTitle')} sub={t('linesSub')} table={table(lineRows(data))}>
                <SmallMultiples
                  inProgress={data.buckets.map((b) => b.inProgress)}
                  selected={dash.state.line}
                  onPick={pick}
                  items={lineRows(data).map((r) => ({ id: r.id, name: r.name, valueText: r.value, change: r.change, series: r.series }))}
                />
              </Card>
              <Card id="matrix" span={12} title={t('matrixTitle')} sub={t('matrixSub')}>
                <Matrix months={data.matrix.months} rows={rows.lines(data.matrix, data.compare.basis, 'cents', 'paid', dash.state.line, pick)} heat="all" selected={[data.period.from.substring(0, 7), data.period.to.substring(0, 7)]} onMonth={(m) => openMonth(dash, m)} caption={`${t('matrixTitle')}, ${monthLong(data.period.to.substring(0, 7), locale)}`} />
              </Card>
            </div>
          </>
        )}
      </DashState>
      <LegacyBlock filtered={!!(dash.state.line || dash.state.setId)}>{dash.ready && <PurchasesView range={dash.range} />}</LegacyBlock>
    </DashFrame>
  );
}
