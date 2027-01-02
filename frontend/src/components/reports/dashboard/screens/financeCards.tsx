'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { changeFromBps, moneyFull, moneyShort } from '@/lib/reports/dashboard/format';
import type { FinanceDashboardResponse, FinanceMetric } from '@/types/reports-dashboard';
import { BridgeChart, chainSteps, type BridgeStep } from '../BridgeChart';
import { TrendChart } from '../TrendChart';
import { Card, type Kpi } from '../parts';
import { useLineName } from '../Frame';
import type { Dash } from '../useDash';
import { GroupSelector, TrendKey, changeOf, valueText, useTitle, useTrendBars, useTrendSub, useTrendTable } from './common';
import { monthsTouched } from '@/lib/reports/dashboard/state';

export type FinanceKpiId = 'netSales' | 'grossProfit' | 'marginBps' | 'result' | 'orders' | 'avgTicket' | 'pieces';

/** Las cifras de arriba de Resumen, Finanzas y Ventas: MISMAS cifras en las tres (TB-13). */
export function useFinanceKpis() {
  const t = useTranslations('admin.dash');
  const tm = useTranslations('admin.dash.metric');
  const locale = useLocale() as AppLocale;
  return (d: FinanceDashboardResponse, ids: FinanceKpiId[]): Kpi[] => {
    const f = d.figures;
    const none = d.compare.basis === 'none';
    const partial = d.compare.basis === 'partial' ? t('partialNote') : undefined;
    return ids.map((id) => {
      // Con filtro no hay resultado: se muestra la contribución, rotulada «antes de gastos fijos».
      if (id === 'result' || id === 'netSales' || id === 'grossProfit' || id === 'avgTicket') {
        const filtered = id === 'result' && !f.resultCents;
        const m = id === 'netSales' ? f.netSalesCents : id === 'grossProfit' ? f.grossProfitCents : id === 'avgTicket' ? f.avgTicketCents : (f.resultCents ?? f.contributionCents);
        return {
          id,
          label: filtered ? tm('contribution') : id === 'avgTicket' && d.ticketBasis === 'selection' ? t('ticketSelection') : tm(id),
          value: valueText(m.cents, id, locale),
          change: none ? null : changeFromBps(m.deltaBps, locale),
          before: none || m.previousCents === null ? null : valueText(m.previousCents, id, locale),
          note: partial,
        };
      }
      if (id === 'marginBps') {
        const m = f.marginBps;
        return { id, label: tm(id), value: valueText(m.value, id, locale), change: changeOf({ previous: m.previous, diffBps: m.diffBps }, id, locale, d.compare.basis), before: none || m.previous === null ? null : valueText(m.previous, id, locale), note: partial };
      }
      const m = id === 'orders' ? f.orders : f.pieces;
      return { id, label: tm(id), value: valueText(m.value, id, locale), change: none ? null : changeFromBps(m.deltaBps, locale), before: none || m.previousValue === null ? null : valueText(m.previousValue, id, locale), note: partial };
    });
  };
}

export function LeadBlock({ lead, sub }: { lead: string | null; sub?: string | null }) {
  return (
    <div className="dash-lead" data-testid="lead">
      <p className="dash-lead-main">{lead}</p>
      {sub && <p className="dash-lead-sub">{sub}</p>}
    </div>
  );
}

/** La gráfica principal: valor por cubo y, abajo, cuánto cambió cada uno. */
export function MainTrend({ dash, data, metric, span = 7 }: { dash: Dash; data: FinanceDashboardResponse; metric: FinanceMetric; span?: 7 | 12 }) {
  const title = useTitle();
  const bars = useTrendBars();
  const table = useTrendTable();
  const sub = useTrendSub();
  const tm = useTranslations('admin.dash.metric');
  const groupBy = data.period.groupBy;
  const year = data.compare.mode === 'year';
  // Con filtro no hay «resultado»: se dibuja la serie «antes de gastos fijos» que manda el servidor.
  const shown: FinanceMetric = metric === 'result' && !data.figures.resultCents ? 'contribution' : metric;
  const rows = bars(data.buckets, shown, groupBy, year, monthsTouched(data.period.from, data.period.to) > 1);
  return (
    <Card id="trend" span={span} title={title(data.titles.chart[shown])} sub={sub(shown, groupBy, year)} actions={<GroupSelector dash={dash} current={groupBy} />} table={table(rows, shown)}>
      <TrendChart bars={rows} ariaLabel={tm(shown)} onPickMonth={(m) => dash.update({ mode: 'range', from: `${m}-01`, to: monthLast(m, dash.today), groupBy: null })} />
      <TrendKey groupBy={groupBy} year={year} inProgress={data.buckets.some((b) => b.inProgress)} />
    </Card>
  );
}

const monthLast = (m: string, today: string) => {
  const [y, mo] = m.split('-').map(Number);
  const end = new Date(Date.UTC(y, mo, 0)).toISOString().substring(0, 10);
  return end > today ? today : end;
};

/** Puente de ventas: de dónde viene el cambio (por línea o, con línea elegida, por colección). */
export function SalesBridge({ data }: { data: FinanceDashboardResponse }) {
  const t = useTranslations('admin.dash.bridge');
  const locale = useLocale() as AppLocale;
  const title = useTitle();
  const line = useLineName();
  const m = data.figures.netSalesCents;
  const none = data.compare.basis === 'none' || m.previousCents === null || m.cents === null;
  const name = (s: { key: string; label: string | null }) => s.label ?? line(s.key);
  let steps: BridgeStep[] = [];
  if (!none) {
    const pos = chainSteps(m.previousCents!, data.salesBridge);
    steps = [
      { id: 'before', label: data.compare.mode === 'year' ? t('yearAgo') : t('before'), from: 0, to: m.previousCents!, text: moneyShort(m.previousCents!, locale), kind: 'base' },
      ...data.salesBridge.map((s, i): BridgeStep => ({ id: s.key, label: name(s), ...pos[i], text: `${s.cents > 0 ? '+' : ''}${moneyShort(s.cents, locale, true)}`, kind: s.cents >= 0 ? 'up' : 'down' })),
      { id: 'now', label: t('now'), from: 0, to: m.cents!, text: moneyShort(m.cents!, locale), kind: 'end' },
    ];
  }
  return (
    <Card
      id="bridge"
      span={5}
      title={title(data.titles.bridge)}
      sub={data.filters.line === 'all' ? t('subLine') : t('subSet')}
      table={none ? undefined : { head: [t('concept'), t('amount')], rows: [[steps[0].label, moneyFull(m.previousCents!, locale)], ...data.salesBridge.map((s) => [name(s), moneyFull(s.cents, locale)]), [t('now'), moneyFull(m.cents!, locale)]] }}
    >
      {none ? data.titles.bridge.ruleId !== 'bridge.noBase' && <p className="dash-none">{t('noBase')}</p> : <BridgeChart steps={steps} ariaLabel={t('aria')} />}
    </Card>
  );
}
