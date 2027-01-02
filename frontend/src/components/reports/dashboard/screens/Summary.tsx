'use client';

import { Fragment } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { getFinanceDashboard } from '@/lib/api/reports-dashboard';
import { useRole } from '@/lib/role';
import { usePickingSummary } from '@/hooks/usePickingSummary';
import { useReportSettings } from '@/components/reports/hooks';
import { formatAge, formatCount } from '@/lib/format';
import { Link } from '@/i18n/navigation';
import type { JuntaSectionId } from '@/types/reports-a';
import type { FinanceDashboardResponse, FinanceMetric } from '@/types/reports-dashboard';
import type { DashState as UrlState } from '@/lib/reports/dashboard/state';
import type { PeriodNotice } from '@/lib/reports/period';
import { SummaryExtras } from '../legacy/SummaryExtras';
import { DashFrame, useLineName } from '../Frame';
import { useDash, type Dash } from '../useDash';
import { Card, KpiGrid, Ranking } from '../parts';
import { SmallMultiples } from '../SmallMultiples';
import { Matrix } from '../Matrix';
import { DashState, useDashQuery, useMatrixRows, useTitle } from './common';
import { changeFromBps, moneyShort } from '@/lib/reports/dashboard/format';
import { LeadBlock, MainTrend, SalesBridge, useFinanceKpis, type FinanceKpiId } from './financeCards';

const KPIS: FinanceKpiId[] = ['netSales', 'grossProfit', 'marginBps', 'result', 'orders', 'avgTicket'];
/** Filas de la matriz del Resumen (§2); las demás son del estado de resultados. */
const SUMMARY_ROWS = ['netSales', 'grossProfit', 'marginBps', 'result', 'orders', 'avgTicket', 'purchasesPaid'];
const DEFAULT_ORDER: JuntaSectionId[] = ['trend', 'byLine', 'topSets', 'goals', 'toDate', 'queues'];

export function useScope(dash: Dash, setName: string | null) {
  const line = useLineName();
  return [dash.state.line && line(dash.state.line), dash.state.setId && setName].filter(Boolean).join(', ');
}

/** Qué necesita atención hoy: colas en unidades (foto de hoy, no cambia con el periodo). */
export function TodayCard() {
  const t = useTranslations('admin.dash.today');
  const locale = useLocale() as AppLocale;
  const picking = usePickingSummary();
  const d = picking.data;
  const age = (iso: string | null | undefined) => (iso ? t('oldest', { age: formatAge(iso, locale) }) : undefined);
  const rows = d
    ? [
        { id: 'ship', name: t('ship'), value: d.ship, sub: age(d.oldestRequestedAt), attention: false },
        { id: 'vault', name: t('vault'), value: d.vault, sub: undefined, attention: false },
        { id: 'toReplace', name: t('toReplace'), value: d.toReplace, sub: d.toReplaceOverdue > 0 ? t('overdue', { count: d.toReplaceOverdue }) : age(d.oldestOpenCaseAt), attention: d.toReplaceOverdue > 0 },
        { id: 'stuck', name: t('stuck'), value: d.stuckRefunds, sub: undefined, attention: d.stuckRefunds > 0 },
      ]
    : [];
  return (
    <Card id="today" span={12} title={t('title')} sub={t('sub')} actions={<Link href="/admin/m4" className="dash-link">{t('open')}</Link>}>
      {picking.isError ? <p className="dash-none">{t('error')}</p> : <Ranking testid="today-queues" rows={rows.map((r) => ({ ...r, valueText: formatCount(r.value, locale) }))} />}
    </Card>
  );
}

function Lines({ dash, data }: { dash: Dash; data: FinanceDashboardResponse }) {
  const t = useTranslations('admin.dash.lines');
  const tb = useTranslations('admin.dash');
  const locale = useLocale() as AppLocale;
  const line = useLineName();
  const selected = dash.state.line;
  return (
    <Card id="lines" span={12} title={selected ? t('only', { line: line(selected) }) : t('title')} sub={t('sub')} table={{ head: [t('line'), t('sales'), t('before')], rows: data.byLine.map((b) => [line(b.line), moneyShort(b.netSalesCents, locale), b.previous.netSalesCents === null ? '—' : moneyShort(b.previous.netSalesCents, locale)]) }}>
      <SmallMultiples
        inProgress={data.buckets.map((b) => b.inProgress)}
        selected={selected}
        onPick={(id) => dash.update({ line: selected === id ? null : (id as typeof selected) })}
        items={data.byLine.map((b) => ({
          id: b.line,
          name: line(b.line),
          valueText: moneyShort(b.netSalesCents, locale),
          // `byLine` no trae la variación: ⛔ no se calcula aquí. La línea filtrada ES la cifra de arriba y usa la suya.
          change: data.filters.line === b.line && data.compare.basis !== 'none' ? changeFromBps(data.figures.netSalesCents.deltaBps, locale) : undefined,
          note: data.compare.basis !== 'none' && b.previous.netSalesCents !== null ? tb('was', { value: moneyShort(b.previous.netSalesCents, locale) }) : undefined,
          series: b.series,
        }))}
      />
    </Card>
  );
}

function SummaryMatrix({ dash, data }: { dash: Dash; data: FinanceDashboardResponse }) {
  const t = useTranslations('admin.dash.matrix');
  const rows = useMatrixRows();
  return (
    <Card id="matrix" span={12} title={t('summaryTitle')} sub={t('summarySub')}>
      <Matrix months={data.matrix.months} rows={rows.metrics(data.matrix, data.compare.basis).filter((r) => SUMMARY_ROWS.includes(r.id))} selected={[data.period.from.substring(0, 7), data.period.to.substring(0, 7)]} onMonth={(m) => openMonth(dash, m)} caption={t('summaryTitle')} />
    </Card>
  );
}

export function openMonth(dash: Dash, m: string) {
  const [y, mo] = m.split('-').map(Number);
  const end = new Date(Date.UTC(y, mo, 0)).toISOString().substring(0, 10);
  dash.setRange({ from: `${m}-01`, to: end > dash.today ? dash.today : end });
  dash.update({ groupBy: null });
}

export function SummaryScreen({ initial, notice }: { initial: UrlState; notice: PeriodNotice | null }) {
  const t = useTranslations('admin.dash');
  const tm = useTranslations('admin.modules');
  const { isSuperAdmin } = useRole();
  const dash = useDash(initial, notice);
  const q = useDashQuery(dash, 'finance', getFinanceDashboard, { line: true }, isSuperAdmin);
  const data = isSuperAdmin ? q.data : undefined;
  const settings = useReportSettings();
  const order = settings.data?.settings.juntaSections ?? DEFAULT_ORDER;
  const kpis = useFinanceKpis();
  const scope = useScope(dash, data?.filters.setName ?? null);
  const title = useTitle(scope);
  const metric = (KPIS.includes(dash.state.metric as FinanceKpiId) ? dash.state.metric : 'netSales') as FinanceMetric;
  const extras = order.filter((id): id is 'topSets' | 'goals' | 'toDate' => id === 'topSets' || id === 'goals' || id === 'toDate');
  const filtered = !!(dash.state.line || dash.state.setId);

  const block = (id: JuntaSectionId) => {
    if (id === 'queues') return <TodayCard />;
    if (!data) return null;
    if (id === 'trend')
      return (
        <>
          <MainTrend dash={dash} data={data} metric={metric} />
          <SalesBridge data={data} />
        </>
      );
    if (id === 'byLine') return <Lines dash={dash} data={data} />;
    return null;
  };
  const graphs = order.filter((id) => id === 'trend' || id === 'byLine' || id === 'queues');
  const matrixAfter = [...graphs].reverse().find((id) => id !== 'queues');

  return (
    <DashFrame dash={dash} report="summary" title={tm('reportsBoard')} filters={isSuperAdmin ? ['line', 'set'] : []} compare={data?.compare} setName={data?.filters.setName ?? null}>
      {isSuperAdmin ? (
        <DashState query={q} hasData={!!data}>
          {data && (
            <>
              <LeadBlock lead={title(data.titles.lead)} sub={title(data.titles.sub)} />
              <KpiGrid items={kpis(data, KPIS)} selected={metric} onPick={(id) => dash.update({ metric: id })} />
              <p className="dash-footnote">
                <Link href="/admin/reportes/ajustes" className="dash-link" data-testid="settings-link">
                  {t('settingsLink')}
                </Link>
              </p>
            </>
          )}
        </DashState>
      ) : (
        <p className="dash-lead-sub">{t('operatorSummary')}</p>
      )}
      <div className="dash-grid" data-testid="junta-sections">
        {graphs.map((id) => (
          <Fragment key={id}>
            {block(id)}
            {id === matrixAfter && data && <SummaryMatrix dash={dash} data={data} />}
          </Fragment>
        ))}
      </div>
      <SummaryExtras sections={extras} range={dash.range} ready={dash.ready} filtered={filtered} />
    </DashFrame>
  );
}
