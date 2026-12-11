'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { getLaunchMetrics, getPnlCumulative, getPnlReport, getSalesReport } from '@/lib/api';
import { usePickingSummary } from '@/hooks/usePickingSummary';
import type { AppLocale } from '@/i18n/routing';
import { formatCount } from '@/lib/format';
import { bpsOf } from '@/lib/reports/comparison';
import { pctText } from '@/lib/reports/format';
import { SALES_MAX_DAYS, financeRange, periodSearch, type PeriodNotice, type ReportPeriod } from '@/lib/reports/period';
import { salesParamsFor } from '@/lib/reports/sales-params';
import { PeriodNoticeBanner, PeriodSelector, useInvalidPeriodFallback, useReportPeriod } from '@/components/domain/PeriodSelector';
import { ComparisonNote } from '@/components/domain/ComparisonNote';
import { QueryState } from '@/components/ui/QueryState';
import { useRole } from '@/lib/role';
import { Link } from '@/i18n/navigation';
import { QuestionSection } from '@/components/reports/QuestionSection';
import { ReportHeadline } from '@/components/reports/ReportHeadline';
import { PnlFigures } from '@/components/reports/PnlFigures';
import { useReportHeadline, useReportSettings } from '@/components/reports/hooks';
import { LineCompare } from '@/components/reports/charts/LineCompare';
import { GoalBar, HBars, PairedBars } from '@/components/reports/charts/Bars';
import { QueueBars } from '@/components/reports/QueueBars';
import { SeriesTable } from '@/components/reports/SeriesTable';
import { fmtDay, money, shortMoney } from '../m9/salesFormat';
import type { JuntaSectionId } from '@/types/reports-a';
import { ToDateStrip } from './ToDateStrip';

type LaunchMetric = 'users' | 'salesSettled' | 'buylistPaid' | 'withdrawalsNoDispute';
type GoalKey = 'N' | 'X' | 'Y' | 'Z';
const LAUNCH: { metric: LaunchMetric; goal: GoalKey }[] = [
  { metric: 'users', goal: 'N' },
  { metric: 'salesSettled', goal: 'X' },
  { metric: 'buylistPaid', goal: 'Y' },
  { metric: 'withdrawalsNoDispute', goal: 'Z' },
];

/**
 * Reportes › Junta de dirección en formato «Informe de una página» (§REPORTES-A): titular del servidor, 4 cifras con flecha y
 * «antes», y las secciones-pregunta en el orden que fija el súper-admin (`settings.juntaSections`). ⛔ El navegador no calcula
 * dinero, umbrales ni variaciones. Operador: sin titular ni dinero; solo colas y metas en conteos (el servidor lo decide).
 */
export function BoardView({ initialPeriod, initialNotice = null }: { initialPeriod: ReportPeriod; initialNotice?: PeriodNotice | null }) {
  const t = useTranslations('admin.reports.board');
  const tk = useTranslations('admin.reports.kit');
  const tm = useTranslations('admin.modules');
  const tl = useTranslations('admin.reports.headline.lines');
  const locale = useLocale() as AppLocale;
  const { isSuperAdmin } = useRole();
  const [period, setPeriod] = useReportPeriod(initialPeriod);
  const { from, to } = period;
  const range = financeRange(period);

  const settings = useReportSettings();
  const headline = useReportHeadline('junta', period, isSuperAdmin);
  const pnl = useQuery({ queryKey: ['finance-pnl-lines', range], queryFn: () => getPnlReport(range), enabled: isSuperAdmin });
  const sales = useQuery({ queryKey: ['board-sales', period.preset, from, to], queryFn: () => getSalesReport(salesParamsFor(period)), enabled: isSuperAdmin });
  const prev = headline.data?.previousPeriod ?? pnl.data?.previousPeriod ?? null;
  const cur = useQuery({ queryKey: ['pnl-cumulative', range], queryFn: () => getPnlCumulative({ ...range, groupBy: 'day' }), enabled: isSuperAdmin && !!range.from });
  const before = useQuery({
    queryKey: ['pnl-cumulative', 'prev', prev?.from, prev?.to],
    queryFn: () => getPnlCumulative({ from: prev!.from, to: prev!.to, groupBy: 'day' }),
    enabled: isSuperAdmin && !!prev,
  });
  const launch = useQuery({ queryKey: ['launch-metrics', range], queryFn: () => getLaunchMetrics({ from: range.from, to: range.to }) });
  const picking = usePickingSummary();
  const fallback = useInvalidPeriodFallback([sales.error, pnl.error], period, setPeriod, initialNotice);
  const search = periodSearch(period);
  const S = settings.data?.settings;
  const line = (k: string) => (tl.has(k) ? tl(k) : k);

  function sectionBody(id: JuntaSectionId) {
    switch (id) {
      case 'trend': {
        if (!isSuperAdmin) return null;
        const c = cur.data?.buckets ?? [];
        const b = before.data?.buckets ?? [];
        const d = pnl.data?.comparison;
        const delta = d?.total.netSalesCents;
        const answer = !d || d.basis === 'none' || !delta ? tk('trend.none') : delta.deltaCents >= 0 ? tk('trend.ahead', { amount: money(delta.deltaCents, locale) }) : tk('trend.behind', { amount: money(-delta.deltaCents, locale) });
        const ticks = c.length ? [c[0], c[Math.floor((c.length - 1) / 2)], c[c.length - 1]].map((x) => fmtDay(x.from, locale)) : [];
        const lastNow = c.at(-1)?.cumulative.netSalesCents ?? 0;
        const lastPrev = b.at(-1)?.cumulative.netSalesCents ?? 0;
        return (
          <QuestionSection
            key={id}
            id="trend"
            kicker={tk('trend.kicker')}
            question={tk('trend.q')}
            answer={answer}
            href={`/admin/m9${search}`}
            hrefLabel={tk('seeSales')}
            queries={[cur, before]}
            caption={st(sales.data?.totals) ? tk('trend.caption', st(sales.data?.totals)!) : undefined}
            table={<SeriesTable caption={tk('trend.q')} head={[tk('day'), tk('trend.now'), tk('trend.before')]} rows={c.map((x, i) => [fmtDay(x.from, locale), money(x.cumulative.netSalesCents, locale), b[i] ? money(b[i].cumulative.netSalesCents, locale) : '—'])} />}
            tableLabel={tk('seeDayTable')}
          >
            <LineCompare
              series={[
                { id: 'now', label: tk('trend.now'), values: c.map((x) => x.cumulative.netSalesCents) },
                { id: 'before', label: tk('trend.before'), values: b.map((x) => x.cumulative.netSalesCents), dashed: true },
              ]}
              xTicks={ticks}
              yText={(n) => shortMoney(n, locale)}
              ariaLabel={tk('trend.aria', { now: money(lastNow, locale), before: money(lastPrev, locale) })}
            />
          </QuestionSection>
        );
      }
      case 'byLine': {
        if (!isSuperAdmin) return null;
        const own = pnl.data?.own;
        const rows = own
          ? Object.entries(own)
              .filter(([k, c]) => k !== 'total' && c.netSalesShareBps != null)
              .sort((a, b) => (b[1].contributionShareBps ?? 0) - (a[1].contributionShareBps ?? 0))
          : [];
        const top = rows[0];
        const answer = top ? tk('byLine.answer', { line: line(top[0]), sale: pctText(top[1].netSalesShareBps, locale), result: pctText(top[1].contributionShareBps, locale) }) : tk('byLine.none');
        return (
          <QuestionSection
            key={id}
            id="byLine"
            kicker={tk('byLine.kicker')}
            question={tk('byLine.q')}
            answer={answer}
            href="/admin/m7"
            hrefLabel={tk('seeFinance')}
            queries={[pnl]}
            caption={tk('byLine.legend')}
            table={<SeriesTable caption={tk('byLine.q')} head={[tk('line'), tk('byLine.sale'), tk('byLine.result'), tk('margin'), tk('byLine.contribution')]} rows={rows.map(([k, c]) => [line(k), pctText(c.netSalesShareBps, locale), pctText(c.contributionShareBps, locale), c.marginBps != null ? pctText(c.marginBps, locale) : '—', money(c.contributionCents, locale)])} />}
            tableLabel={tk('seeLineTable')}
          >
            <PairedBars
              ariaLabel={tk('byLine.aria')}
              rows={rows.map(([k, c]) => ({
                id: k,
                label: line(k),
                sub: c.marginBps != null ? tk('byLine.marginOf', { pct: pctText(c.marginBps, locale) }) : undefined,
                a: c.netSalesShareBps ?? 0,
                aText: tk('byLine.ofSale', { pct: pctText(c.netSalesShareBps, locale) }),
                b: c.contributionShareBps ?? 0,
                bText: tk('byLine.ofResult', { pct: pctText(c.contributionShareBps, locale) }),
                total: money(c.contributionCents, locale),
              }))}
            />
          </QuestionSection>
        );
      }
      case 'topSets': {
        if (!isSuperAdmin) return null;
        const sets = sales.data?.top.sets ?? [];
        const n = S?.rankingSize;
        const shown = n ? sets.slice(0, n) : sets;
        const c = sales.data?.customers;
        return (
          <QuestionSection
            key={id}
            id="topSets"
            kicker={tk('topSets.kicker')}
            question={tk('topSets.q')}
            answer={shown[0] ? tk('topSets.answer', { set: shown[0].setName, amount: money(shown[0].netCents, locale) }) : tk('topSets.none')}
            href={`/admin/m9${search}`}
            hrefLabel={tk('seeSales')}
            queries={[sales]}
            caption={c ? tk('topSets.customers', { total: formatCount(c.distinct, locale), returning: formatCount(c.returning, locale), fresh: formatCount(c.new, locale) }) : undefined}
            table={<SeriesTable caption={tk('topSets.q')} head={[tk('set'), tk('pieces'), tk('amount')]} rows={sets.map((s) => [s.setName, formatCount(s.pieces, locale), money(s.netCents, locale)])} />}
            tableLabel={tk('seeAllSets')}
          >
            <HBars ariaLabel={tk('topSets.aria')} rows={shown.map((s) => ({ id: s.setId, label: s.setName, value: s.netCents, text: money(s.netCents, locale) }))} />
          </QuestionSection>
        );
      }
      case 'goals': {
        const l = launch.data;
        const g = headline.data?.goal;
        return (
          <QuestionSection
            key={id}
            id="metas"
            kicker={tk('goals.kicker')}
            question={tk('goals.q')}
            answer={g?.progressBps != null ? tk('goals.monthly', { pct: pctText(g.progressBps, locale), target: money(g.targetCents, locale) }) : l?.goals ? tk('goals.launch') : tk('goals.unset')}
            href="/admin"
            hrefLabel={tk('seeHome')}
            queries={[launch]}
            caption={tk('goals.legend')}
          >
            <div className="flex flex-col gap-3" data-testid="franja-metas" id="metas-bars" role="group" aria-label={tk('goals.q')}>
              {g && isSuperAdmin && <GoalBar label={tk('goals.monthlyLabel')} current={g.progressCents} target={g.targetCents} text={`${money(g.progressCents, locale)} / ${money(g.targetCents, locale)}`} pctText={g.progressBps != null ? pctText(g.progressBps, locale) : '—'} />}
              {l &&
                LAUNCH.map(({ metric, goal }) => {
                  const target = l.goals?.[goal];
                  return target == null ? (
                    <p key={metric} className="text-sm">{t(`launch.${metric}`)}: <span className="font-mono">{formatCount(l[metric], locale)}</span> <span className="text-xs text-muted">{t('launch.goalPending')}</span></p>
                  ) : (
                    <GoalBar key={metric} label={t(`launch.${metric}`)} current={l[metric]} target={target} text={`${formatCount(l[metric], locale)} / ${formatCount(target, locale)}`} pctText={pctText(bpsOf(l[metric], target), locale)} />
                  );
                })}
            </div>
          </QuestionSection>
        );
      }
      case 'toDate':
        return isSuperAdmin ? <ToDateStrip key={id} href="/admin/m7" seeFull={tk('seeConsolidated')} /> : null;
      case 'queues':
        return <QueueBars key={id} id="queues" picking={picking} />;
      default:
        return null;
    }
  }
  function st(totals: { orders: number; avgTicketCents: number | null } | undefined) {
    const c = sales.data?.comparison;
    if (!totals || !c || totals.avgTicketCents == null) return null;
    return { orders: formatCount(totals.orders, locale), prevOrders: formatCount(sales.data!.previousTotals.orders, locale), ticket: money(totals.avgTicketCents, locale), prevTicket: sales.data!.previousTotals.avgTicketCents != null ? money(sales.data!.previousTotals.avgTicketCents, locale) : '—' };
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <nav aria-label="breadcrumb" className="text-xs text-muted">
          <span>{t('breadcrumb')}</span>
        </nav>
        <h1 className="font-serif text-[34px] leading-tight">{tm('reportsBoard')}</h1>
        <p className="max-w-2xl text-sm text-muted">{t('intro')}</p>
        {isSuperAdmin && (
          <p className="text-sm">
            <Link href="/admin/reportes/ajustes" className="text-text underline underline-offset-2 hover:text-accent focus-visible:shadow-focus focus-visible:outline-none" data-testid="settings-link">{tk('settingsLink')}</Link>
          </p>
        )}
      </div>

      {isSuperAdmin && <PeriodSelector value={period} onChange={fallback.onChange} maxDays={SALES_MAX_DAYS} />}
      {isSuperAdmin && <PeriodNoticeBanner notice={fallback.notice} maxDays={SALES_MAX_DAYS} />}
      {isSuperAdmin && pnl.data?.period && <ComparisonNote period={pnl.data.period} previous={pnl.data.previousPeriod} comparison={pnl.data.comparison} testId="board-period" />}

      {isSuperAdmin && (
        <>
          <ReportHeadline data={headline.data} />
          <QueryState isLoading={pnl.isLoading} isError={pnl.isError} error={pnl.error} onRetry={() => pnl.refetch()}>
            {pnl.data && <PnlFigures pnl={pnl.data} headline={headline.data} series={cur.data} />}
          </QueryState>
        </>
      )}

      <QueryState isLoading={settings.isLoading} isError={settings.isError} error={settings.error} onRetry={() => settings.refetch()}>
        <div className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-2" data-testid="junta-sections">
          {(S?.juntaSections ?? []).map((id) => sectionBody(id))}
        </div>
      </QueryState>
    </div>
  );
}
