'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { getFinanceDashboard } from '@/lib/api/reports-dashboard';
import { cn } from '@/lib/cn';
import { Banner } from '@/components/ui/Banner';
import { FixedCosts } from '@/app/[locale]/(admin)/admin/m7/FixedCosts';
import { M7View } from '@/app/[locale]/(admin)/admin/m7/M7View';
import { changeFromBps, changeFromDiffBps, moneyFull, moneyShort, pct } from '@/lib/reports/dashboard/format';
import type { DashState as UrlState } from '@/lib/reports/dashboard/state';
import type { PeriodNotice } from '@/lib/reports/period';
import type { FinanceDashboardResponse, FinanceMetric } from '@/types/reports-dashboard';
import { DashFrame, useLineName } from '../Frame';
import { useDash, type Dash } from '../useDash';
import { Card, KpiGrid, Ranking, type RankRow } from '../parts';
import { Matrix } from '../Matrix';
import { BridgeChart, type BridgeStep } from '../BridgeChart';
import { LegacyBlock } from '../legacy/LegacyBlock';
import { DashState, useDashQuery, useMatrixRows, useTitle, useRowTable } from './common';
import { LeadBlock, MainTrend, useFinanceKpis, type FinanceKpiId } from './financeCards';
import { openMonth, useScope } from './Summary';

const KPIS: FinanceKpiId[] = ['netSales', 'grossProfit', 'marginBps', 'result'];
const STATEMENT = ['netSales', 'cogs', 'grossProfit', 'paymentFee', 'shipping', 'fixedCosts', 'result', 'resultBps'] as const;

function Waterfall({ data }: { data: FinanceDashboardResponse }) {
  const t = useTranslations('admin.dash.waterfall');
  const locale = useLocale() as AppLocale;
  const title = useTitle();
  const steps: BridgeStep[] = data.waterfall.map((s) => {
    const total = s.key === 'netSales' || s.key === 'result' || s.key === 'contribution';
    return {
      id: s.key,
      label: t(`step.${s.key}`),
      from: s.startCents,
      to: s.endCents,
      text: `${!total && s.cents > 0 ? '+' : ''}${moneyShort(s.cents, locale, !total)}`,
      kind: total ? 'end' : s.cents >= 0 ? 'up' : 'down',
    };
  });
  return (
    <Card id="waterfall" span={5} title={title(data.titles.waterfall)} sub={data.fixedCosts.applied ? t('sub') : t('subFiltered')} table={{ head: [t('concept'), t('amount')], rows: data.waterfall.map((s) => [t(`step.${s.key}`), moneyFull(s.cents, locale)]) }}>
      {data.titles.waterfall.ruleId === 'waterfall.empty' ? <p className="dash-none">{t('empty')}</p> : <BridgeChart steps={steps} ariaLabel={t('aria')} />}
    </Card>
  );
}

function Statement({ dash, data }: { dash: Dash; data: FinanceDashboardResponse }) {
  const t = useTranslations('admin.dash.statement');
  const rows = useMatrixRows();
  const all = rows.metrics(data.matrix, data.compare.basis);
  const lines = STATEMENT.map((k) => all.find((r) => r.id === k))
    .filter((r): r is NonNullable<typeof r> => !!r && (data.fixedCosts.applied || !['fixedCosts', 'result', 'resultBps'].includes(r.id)))
    .map((r) => ({ ...r, total: r.id === 'netSales' || r.id === 'grossProfit' || r.id === 'result', negate: r.id === 'cogs' || r.id === 'paymentFee' || r.id === 'fixedCosts' }));
  return (
    <Card id="statement" span={12} title={t('title')} sub={!data.fixedCosts.applied ? t('subFiltered') : data.compare.basis === 'none' ? t('subNoBase') : t('sub')}>
      <Matrix months={data.matrix.months} rows={lines} heat="none" selected={[data.period.from.substring(0, 7), data.period.to.substring(0, 7)]} onMonth={(m) => openMonth(dash, m)} caption={t('title')} />
    </Card>
  );
}

function ByLine({ dash, data, field }: { dash: Dash; data: FinanceDashboardResponse; field: 'marginBps' | 'grossProfitCents' }) {
  const t = useTranslations(`admin.dash.byLine.${field === 'marginBps' ? 'margin' : 'profit'}`);
  const tb = useTranslations('admin.dash');
  const locale = useLocale() as AppLocale;
  const line = useLineName();
  const text = (v: number | null) => (v === null ? '—' : field === 'marginBps' ? pct(v, locale) : moneyShort(v, locale));
  const none = data.compare.basis === 'none';
  const table = useRowTable();
  const rows: RankRow[] = [...data.byLine]
    .sort((a, b) => (b[field] ?? 0) - (a[field] ?? 0))
    .map((b) => ({
      id: b.line,
      name: line(b.line),
      value: b[field] ?? 0,
      previous: none ? null : b.previous[field],
      valueText: text(b[field]),
      change: none ? undefined : field === 'marginBps' ? changeFromDiffBps(b.marginDiffBps, locale) : changeFromBps(b.grossProfitChangeBps, locale),
      before: none || b.previous[field] === null ? null : text(b.previous[field]),
    }));
  return (
    <Card id={`byline-${field}`} title={t('title')} sub={t('sub')} table={table(rows.map((r) => ({ name: r.name, value: r.valueText, before: r.before, change: r.change })))}>
      <Ranking rows={rows} selected={dash.state.line} mark={data.compare.mode === 'year' ? tb('chart.yearAgo') : tb('chart.previous')} onPick={(id) => dash.update({ line: dash.state.line === id ? null : (id as typeof dash.state.line) })} />
    </Card>
  );
}

export function FinanceScreen({ initial, notice }: { initial: UrlState; notice: PeriodNotice | null }) {
  const t = useTranslations('admin.dash.finance');
  const tm = useTranslations('admin.modules');
  const dash = useDash(initial, notice);
  const q = useDashQuery(dash, 'finance', getFinanceDashboard, { line: true });
  const data = q.data;
  const kpis = useFinanceKpis();
  const scope = useScope(dash, data?.filters.setName ?? null);
  const title = useTitle(scope);
  const [tab, setTab] = useState<'report' | 'fixed'>('report');
  const picked = KPIS.includes(dash.state.metric as FinanceKpiId) ? (dash.state.metric as FinanceMetric) : 'result';

  return (
    <DashFrame dash={dash} report="finance" title={tm('m7')} filters={['line', 'set']} compare={data?.compare} setName={data?.filters.setName ?? null}>
      <div role="tablist" aria-label={t('tabs')} className="dash-tabs" data-testid="fin-tabs">
        {(['report', 'fixed'] as const).map((id) => (
          <button key={id} type="button" role="tab" id={`fin-tab-${id}`} aria-selected={tab === id} aria-controls={`fin-panel-${id}`} className={cn(tab === id && 'dash-on')} onClick={() => setTab(id)}>
            {t(`tab.${id}`)}
          </button>
        ))}
      </div>
      {tab === 'fixed' ? (
        <div role="tabpanel" id="fin-panel-fixed" aria-labelledby="fin-tab-fixed">
          <FixedCosts />
        </div>
      ) : (
        <div role="tabpanel" id="fin-panel-report" aria-labelledby="fin-tab-report">
          <DashState query={q} hasData={!!data}>
            {data && (
              <>
                <LeadBlock lead={title(data.titles.lead)} sub={title(data.titles.sub)} />
                {data.fixedCosts.missingCount > 0 && <Banner variant="warning" role="status">{t('fixedMissing', { count: data.fixedCosts.missingCount })}</Banner>}
                {data.costMissingCount > 0 && <Banner variant="warning" role="status">{t('costMissing', { count: data.costMissingCount })}</Banner>}
                <KpiGrid items={kpis(data, KPIS)} selected={picked} onPick={(id) => dash.update({ metric: id })} />
                <div className="dash-grid">
                  <MainTrend dash={dash} data={data} metric={picked} />
                  <Waterfall data={data} />
                  <Statement dash={dash} data={data} />
                  <ByLine dash={dash} data={data} field="marginBps" />
                  <ByLine dash={dash} data={data} field="grossProfitCents" />
                </div>
              </>
            )}
          </DashState>
          <LegacyBlock filtered={!!(dash.state.line || dash.state.setId)}>
            <M7View embedded={dash.range} />
          </LegacyBlock>
        </div>
      )}
    </DashFrame>
  );
}
