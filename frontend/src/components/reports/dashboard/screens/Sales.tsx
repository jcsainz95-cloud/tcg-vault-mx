'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { getFinanceDashboard } from '@/lib/api/reports-dashboard';
import { formatCount } from '@/lib/format';
import { SalesTab } from '@/app/[locale]/(admin)/admin/m9/SalesTab';
import { SalesTodayCard } from '@/app/[locale]/(admin)/admin/SalesTodayCard';
import { SALES_DEFAULTS } from '@/app/[locale]/(admin)/admin/m9/salesParams';
import { spanDays, SALES_MAX_DAYS, addDays, type PeriodNotice } from '@/lib/reports/period';
import { changeFromBps, moneyFull, moneyShort, pct, weekdayShort } from '@/lib/reports/dashboard/format';
import type { DashState as UrlState } from '@/lib/reports/dashboard/state';
import type { FinanceDashboardResponse, FinanceMetric } from '@/types/reports-dashboard';
import { DashFrame, useLineName } from '../Frame';
import { useDash, type Dash } from '../useDash';
import { Card, HourGrid, KpiGrid, Ranking } from '../parts';
import { Matrix } from '../Matrix';
import { Quadrant } from '../Quadrant';
import { BridgeChart, chainSteps, type BridgeStep } from '../BridgeChart';
import { LegacyBlock } from '../legacy/LegacyBlock';
import { DashState, changeOf, useDashQuery, useTitle, useRowTable } from './common';
import { LeadBlock, MainTrend, useFinanceKpis, type FinanceKpiId } from './financeCards';
import { openMonth, useScope } from './Summary';

const KPIS: FinanceKpiId[] = ['netSales', 'orders', 'avgTicket', 'pieces', 'marginBps'];

function OrdersBridge({ data }: { data: FinanceDashboardResponse }) {
  const t = useTranslations('admin.dash.ordersBridge');
  const tb = useTranslations('admin.dash.bridge');
  const locale = useLocale() as AppLocale;
  const title = useTitle();
  const m = data.figures.netSalesCents;
  const parts = data.ordersBridge;
  const none = !parts || m.previousCents === null || m.cents === null;
  let steps: BridgeStep[] = [];
  const label = (key: 'orders' | 'ticket', cents: number) => t(key === 'orders' ? (cents >= 0 ? 'moreOrders' : 'fewerOrders') : cents >= 0 ? 'moreTicket' : 'fewerTicket');
  if (!none) {
    const pos = chainSteps(m.previousCents!, parts!);
    steps = [
      { id: 'before', label: data.compare.mode === 'year' ? tb('yearAgo') : tb('before'), from: 0, to: m.previousCents!, text: moneyShort(m.previousCents!, locale), kind: 'base' },
      ...parts!.map((p, i): BridgeStep => ({ id: p.key, label: label(p.key, p.cents), ...pos[i], text: `${p.cents > 0 ? '+' : ''}${moneyShort(p.cents, locale, true)}`, kind: p.cents >= 0 ? 'up' : 'down' })),
      { id: 'now', label: tb('now'), from: 0, to: m.cents!, text: moneyShort(m.cents!, locale), kind: 'end' },
    ];
  }
  return (
    <Card id="orders-bridge" span={5} title={title(data.titles.ordersBridge)} sub={t('sub')} table={none ? undefined : { head: [tb('concept'), tb('amount')], rows: steps.map((s) => [s.label, s.id === 'before' ? moneyFull(m.previousCents!, locale) : s.id === 'now' ? moneyFull(m.cents!, locale) : moneyFull(parts!.find((p) => p.key === s.id)!.cents, locale)]) }}>
      {none ? data.titles.ordersBridge.ruleId !== 'ordersBridge.noBase' && <p className="dash-none">{tb('noBase')}</p> : <BridgeChart steps={steps} ariaLabel={t('aria')} />}
    </Card>
  );
}

function Collections({ dash, data }: { dash: Dash; data: FinanceDashboardResponse }) {
  const t = useTranslations('admin.dash.collections');
  const locale = useLocale() as AppLocale;
  const { points, avgNetSalesCents, avgMarginBps } = data.collections;
  const shown = points.filter((p) => p.marginBps !== null);
  const pick = (id: string) => dash.update({ setId: dash.state.setId === id ? null : id });
  return (
    <Card id="quadrant" title={t('title')} sub={t('sub')} table={{ head: [t('set'), t('sales'), t('margin'), t('pieces')], rows: points.map((p) => [p.name, moneyShort(p.netSalesCents, locale), p.marginBps === null ? '—' : pct(p.marginBps, locale), formatCount(p.pieces, locale)]) }}>
      {shown.length < 2 ? (
        <p className="dash-none">{t('few')}</p>
      ) : (
        <Quadrant
          selected={dash.state.setId}
          onPick={pick}
          avgX={avgNetSalesCents}
          avgY={avgMarginBps}
          points={shown.map((p) => ({ id: p.setId, name: p.name, x: p.netSalesCents, y: p.marginBps!, size: p.pieces, detail: t('point', { name: p.name, sales: moneyFull(p.netSalesCents, locale), margin: pct(p.marginBps!, locale), count: p.pieces, countText: formatCount(p.pieces, locale) }) }))}
        />
      )}
    </Card>
  );
}

function Products({ data }: { data: FinanceDashboardResponse }) {
  const t = useTranslations('admin.dash.products');
  const tb = useTranslations('admin.dash');
  const locale = useLocale() as AppLocale;
  const line = useLineName();
  const title = useTitle();
  const table = useRowTable();
  const none = data.compare.basis === 'none';
  const rows = data.products.map((p) => ({
    id: p.key,
    name: p.name,
    sub: [p.setName ?? line(p.line), t('pieces', { count: p.pieces, countText: formatCount(p.pieces, locale) })].join(' · '),
    value: p.netSalesCents,
    previous: none ? null : p.previousNetSalesCents,
    valueText: moneyShort(p.netSalesCents, locale),
    change: none ? undefined : changeFromBps(p.changeBps, locale),
  }));
  return (
    <Card id="products" title={title(data.titles.products)} sub={t('sub')} table={table(rows.map((r) => ({ name: `${r.name} (${r.sub})`, value: r.valueText, before: r.previous === null ? null : moneyShort(r.previous, locale), change: r.change })))}>
      <Ranking testid="products" stacked mark={data.compare.mode === 'year' ? tb('chart.yearAgo') : tb('chart.previous')} rows={rows} />
    </Card>
  );
}

function SetMatrix({ dash, data }: { dash: Dash; data: FinanceDashboardResponse }) {
  const t = useTranslations('admin.dash.collections');
  const tl = useTranslations('admin.dash.line');
  const locale = useLocale() as AppLocale;
  const rows = data.matrix.setRows.map((r) => ({
    id: r.setId ?? 'others',
    label: r.name ?? tl('others'),
    values: r.values,
    unit: 'cents' as const,
    change: changeOf(r.change, 'netSales', locale, data.compare.basis),
    selected: !!r.setId && dash.state.setId === r.setId,
    onPick: r.setId ? () => dash.update({ setId: dash.state.setId === r.setId ? null : r.setId }) : undefined,
  }));
  return (
    <Card id="set-matrix" span={12} title={t('monthly')} sub={t('monthlySub')}>
      <Matrix months={data.matrix.months} rows={rows} heat="all" selected={[data.period.from.substring(0, 7), data.period.to.substring(0, 7)]} onMonth={(m) => openMonth(dash, m)} caption={t('monthly')} />
    </Card>
  );
}

function When({ data }: { data: FinanceDashboardResponse }) {
  const t = useTranslations('admin.dash.hours');
  const locale = useLocale() as AppLocale;
  return (
    <Card id="hours" title={t('title')} sub={t('sub')}>
      <HourGrid hours={data.hours} weekdays={[1, 2, 3, 4, 5, 6, 7].map((d) => weekdayShort(d, locale))} caption={t('title')} />
    </Card>
  );
}

function Customers({ data }: { data: FinanceDashboardResponse }) {
  const t = useTranslations('admin.dash.customers');
  const tb = useTranslations('admin.dash');
  const locale = useLocale() as AppLocale;
  const title = useTitle();
  const c = data.customers;
  const none = data.compare.basis === 'none';
  const table = useRowTable();
  const row = (id: 'returning' | 'fresh', value: number, previous: number | null, bps: number | null) => ({
    id,
    name: t(id),
    value,
    previous: none ? null : previous,
    valueText: formatCount(value, locale),
    change: none ? undefined : changeFromBps(bps, locale),
  });
  const rows = [row('returning', c.returningOrders, c.previousReturningOrders, c.returningChangeBps), row('fresh', c.newOrders, c.previousNewOrders, c.newChangeBps)];
  return (
    <Card id="customers" title={title(data.titles.customers)} sub={t('sub')} table={table(rows.map((r) => ({ name: r.name, value: r.valueText, before: r.previous === null ? null : formatCount(r.previous, locale), change: r.change })))}>
      <Ranking mark={data.compare.mode === 'year' ? tb('chart.yearAgo') : tb('chart.previous')} rows={rows} />
    </Card>
  );
}

export function SalesScreen({ initial, notice }: { initial: UrlState; notice: PeriodNotice | null }) {
  const t = useTranslations('admin.dash');
  const tm = useTranslations('admin.modules');
  const dash = useDash(initial, notice);
  const q = useDashQuery(dash, 'finance', getFinanceDashboard, { line: true });
  const data = q.data;
  const kpis = useFinanceKpis();
  const scope = useScope(dash, data?.filters.setName ?? null);
  const title = useTitle(scope);
  const metric = (KPIS.includes(dash.state.metric as FinanceKpiId) ? dash.state.metric : 'netSales') as FinanceMetric;
  // El detalle de siempre (`reports/sales`) topa en 366 días: con más, se muestran los últimos 366 y se dice.
  const { range } = dash;
  const capped = spanDays(range.from, range.to) > SALES_MAX_DAYS;
  const legacy = capped ? { from: addDays(range.to, 1 - SALES_MAX_DAYS), to: range.to } : range;

  return (
    <DashFrame dash={dash} report="sales" title={tm('m9')} filters={['line', 'set']} compare={data?.compare} setName={data?.filters.setName ?? null}>
      <DashState query={q} hasData={!!data}>
        {data && (
          <>
            <LeadBlock lead={title(data.titles.lead)} sub={title(data.titles.sub)} />
            <KpiGrid items={kpis(data, KPIS)} selected={metric} onPick={(id) => dash.update({ metric: id })} />
            <div className="dash-grid">
              <MainTrend dash={dash} data={data} metric={metric} />
              <OrdersBridge data={data} />
              <Collections dash={dash} data={data} />
              <Products data={data} />
              <SetMatrix dash={dash} data={data} />
              <When data={data} />
              <Customers data={data} />
            </div>
          </>
        )}
      </DashState>
      <LegacyBlock filtered={!!(dash.state.line || dash.state.setId)}>
        <div className="border-y border-border">
          <SalesTodayCard />
        </div>
        {capped && <p className="text-sm text-muted">{t('salesCapped', { days: SALES_MAX_DAYS })}</p>}
        {dash.ready && data && <SalesTab key={`${legacy.from}|${legacy.to}|${data.period.groupBy}`} embedded initial={{ ...SALES_DEFAULTS, preset: 'custom', groupBy: data.period.groupBy, ...legacy }} />}
      </LegacyBlock>
    </DashFrame>
  );
}
