'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { getPnlCumulative } from '@/lib/api';
import type { AppLocale } from '@/i18n/routing';
import { formatCount } from '@/lib/format';
import { pctText } from '@/lib/reports/format';
import { FigureGrid, KeyFigure } from '@/components/reports/KeyFigure';
import { QuestionSection } from '@/components/reports/QuestionSection';
import { ReportHeadline } from '@/components/reports/ReportHeadline';
import { SeriesTable } from '@/components/reports/SeriesTable';
import { useReportHeadlineRange, useReportSettings } from '@/components/reports/hooks';
import { GoalBar, HBars } from '@/components/reports/charts/Bars';
import { Columns } from '@/components/reports/charts/Columns';
import { LineCompare } from '@/components/reports/charts/LineCompare';
import type { SalesDeltaDTO, SalesReportDTO } from '@/types/contract';
import { fmtDay, fmtIsoWeekday, money, shortMoney } from './salesFormat';

const bps = (d: SalesDeltaDTO | undefined) => (d?.pct == null ? null : d.pct * 100);

/**
 * Ventas › cabecera de «Informe de una página» (§REPORTES-A §4): titular del servidor, 4 cifras (ventas netas, pedidos, ticket,
 * reembolsos), acumulado vs periodo anterior, «¿qué días se vende?», top de sets (a `rankingSize`) y avance de la meta.
 * Todo número es del `SalesReportDTO`, de `pnl/series` o de `headline`; ⛔ aquí no se calcula nada.
 */
export function SalesReportHead({ data }: { data: SalesReportDTO }) {
  const t = useTranslations('admin.reports.kit');
  const ts = useTranslations('admin.reports.kit.sales');
  const locale = useLocale() as AppLocale;
  const range = { from: data.period.from, to: data.period.to, kind: data.period.kind };
  const headline = useReportHeadlineRange('ventas', range);
  const settings = useReportSettings();
  const cur = useQuery({ queryKey: ['pnl-cumulative', range], queryFn: () => getPnlCumulative({ ...range, groupBy: 'day' }) });
  const before = useQuery({ queryKey: ['pnl-cumulative', 'prev', data.previousPeriod.from, data.previousPeriod.to], queryFn: () => getPnlCumulative({ from: data.previousPeriod.from, to: data.previousPeriod.to, groupBy: 'day' }) });
  const f = headline.data?.figures ?? {};
  const c = data.comparison;
  const basis = c.basis;
  const tot = data.totals;
  const prev = data.previousTotals;
  const cb = cur.data?.buckets ?? [];
  const bb = before.data?.buckets ?? [];
  const spark = data.rows.map((r) => r.netSalesCents);
  const delta = c.netSalesCents.diff;
  const ticks = cb.length ? [cb[0], cb[Math.floor((cb.length - 1) / 2)], cb[cb.length - 1]].map((x) => fmtDay(x.from, locale)) : [];
  const n = settings.data?.settings.rankingSize;
  const sets = data.top.sets;
  const shownSets = n ? sets.slice(0, n) : sets;
  const wd = data.bestDays?.byWeekday ?? [];
  const bestWd = [...wd].sort((a, b) => b.orders - a.orders)[0];
  const g = headline.data?.goal;

  return (
    <div className="flex flex-col gap-8" data-testid="sales-report-head">
      <ReportHeadline data={headline.data} />
      <FigureGrid>
        <KeyFigure id="netSales" label={t('netSales')} value={money(tot.netSalesCents, locale)} deltaBps={bps(c.netSalesCents)} basis={basis} before={money(prev.netSalesCents, locale)} tag={f.netSalesCents?.label} spark={spark} />
        <KeyFigure id="orders" label={t('orders')} value={formatCount(tot.orders, locale)} deltaBps={bps(c.orders)} basis={basis} before={formatCount(prev.orders, locale)} tag={f.orders?.label} />
        <KeyFigure id="ticket" label={t('ticket')} value={tot.avgTicketCents != null ? money(tot.avgTicketCents, locale) : '—'} deltaBps={bps(c.avgTicketCents)} basis={basis} before={prev.avgTicketCents != null ? money(prev.avgTicketCents, locale) : undefined} tag={f.avgTicketCents?.label} />
        <KeyFigure id="refunds" label={t('refunds')} value={money(tot.refunds.amountCents, locale)} deltaBps={bps(c.refundsAmountCents)} basis={basis} before={money(prev.refunds.amountCents, locale)} tag={f.refundsCents?.label} invertGood />
      </FigureGrid>
      <div className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-2">
        <QuestionSection
          id="sales-trend"
          kicker={t('trend.kicker')}
          question={t('trend.q')}
          answer={basis === 'none' || delta == null ? t('trend.none') : delta >= 0 ? t('trend.ahead', { amount: money(delta, locale) }) : t('trend.behind', { amount: money(-delta, locale) })}
          queries={[cur, before]}
          table={<SeriesTable caption={t('trend.q')} head={[t('day'), t('trend.now'), t('trend.before')]} rows={cb.map((x, i) => [fmtDay(x.from, locale), money(x.cumulative.netSalesCents, locale), bb[i] ? money(bb[i].cumulative.netSalesCents, locale) : '—'])} />}
          tableLabel={t('seeDayTable')}
        >
          <LineCompare
            series={[
              { id: 'now', label: t('trend.now'), values: cb.map((x) => x.cumulative.netSalesCents) },
              { id: 'before', label: t('trend.before'), values: bb.map((x) => x.cumulative.netSalesCents), dashed: true },
            ]}
            xTicks={ticks}
            yText={(v) => shortMoney(v, locale)}
            ariaLabel={t('trend.aria', { now: money(cb.at(-1)?.cumulative.netSalesCents ?? 0, locale), before: money(bb.at(-1)?.cumulative.netSalesCents ?? 0, locale) })}
          />
        </QuestionSection>
        <QuestionSection
          id="sales-weekday"
          kicker={ts('weekday.kicker')}
          question={ts('weekday.q')}
          answer={bestWd ? ts('weekday.answer', { day: fmtIsoWeekday(bestWd.weekday, locale, 'long'), orders: formatCount(bestWd.orders, locale) }) : undefined}
          table={<SeriesTable caption={ts('weekday.q')} head={[ts('weekday.day'), t('orders'), t('amount')]} rows={wd.map((w) => [fmtIsoWeekday(w.weekday, locale, 'long'), formatCount(w.orders, locale), money(w.chargedCents, locale)])} />}
        >
          <Columns ariaLabel={ts('weekday.aria')} groups={wd.map((w) => ({ id: String(w.weekday), label: fmtIsoWeekday(w.weekday, locale), values: [w.orders], texts: [formatCount(w.orders, locale)] }))} />
        </QuestionSection>
        <QuestionSection
          id="sales-sets"
          kicker={ts('sets.kicker')}
          question={ts('sets.q')}
          answer={shownSets[0] ? ts('sets.answer', { set: shownSets[0].setName, amount: money(shownSets[0].netCents, locale) }) : ts('sets.none')}
          caption={ts('sets.customers', { total: formatCount(data.customers.distinct, locale), returning: formatCount(data.customers.returning, locale), fresh: formatCount(data.customers.new, locale) })}
          table={<SeriesTable caption={ts('sets.q')} head={[t('set'), t('pieces'), t('amount')]} rows={sets.map((s) => [s.setName, formatCount(s.pieces, locale), money(s.netCents, locale)])} />}
          tableLabel={ts('sets.seeAll')}
        >
          <HBars ariaLabel={ts('sets.aria')} rows={shownSets.map((s) => ({ id: s.setId, label: s.setName, value: s.netCents, text: money(s.netCents, locale) }))} />
        </QuestionSection>
        {g && (
          <QuestionSection id="sales-goal" kicker={ts('goal.kicker')} question={ts('goal.q')} answer={g.progressBps != null ? ts('goal.answer', { pct: pctText(g.progressBps, locale), target: money(g.targetCents, locale) }) : undefined} caption={ts('goal.legend')}>
            <div role="group" aria-label={ts('goal.q')}><GoalBar label={ts('goal.label')} current={g.progressCents} target={g.targetCents} text={`${money(g.progressCents, locale)} / ${money(g.targetCents, locale)}`} pctText={pctText(g.progressBps, locale)} /></div>
          </QuestionSection>
        )}
      </div>
    </div>
  );
}
