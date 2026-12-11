'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { getBuylistProfit, getBuylistSeries, getPnlReport, getSalesReport } from '@/lib/api';
import { SALES_MAX_DAYS, financeRange, periodSearch, spanDays, type PeriodNotice, type ReportPeriod } from '@/lib/reports/period';
import { salesParamsFor } from '@/lib/reports/sales-params';
import { PeriodNoticeBanner, PeriodSelector, useInvalidPeriodFallback, useReportPeriod } from '@/components/domain/PeriodSelector';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';
import { QueryState } from '@/components/ui/QueryState';
import { Link } from '@/i18n/navigation';
import { money } from '../m9/salesFormat';
import { SalesP2Totals } from '../m9/SalesP2';
import { FigureGrid, KeyFigure } from '@/components/reports/KeyFigure';
import { QuestionSection, TableFold } from '@/components/reports/QuestionSection';
import { ReportHeadline } from '@/components/reports/ReportHeadline';
import { SeriesTable } from '@/components/reports/SeriesTable';
import { useReportHeadline } from '@/components/reports/hooks';
import { HBars } from '@/components/reports/charts/Bars';
import { Columns } from '@/components/reports/charts/Columns';
import { pctText } from '@/lib/reports/format';
import { formatCount } from '@/lib/format';
import { fmtDay, shortMoney } from '../m9/salesFormat';

/**
 * Reportes › Compras a vendedores en «Informe de una página» (§REPORTES-A §4): titular del servidor, 5 cifras con su «antes» y
 * preguntas con gráfica: ¿repones al ritmo que vendes?, ¿se pagan solas las guías?, ¿cuánto deja lo que compramos? y ¿cuándo compras?
 * Las tablas de siempre (`reports/sales` › buylist, tarifa y guías) quedan plegadas. ⛔ Nada se calcula aquí; «lo no vendido» va APARTE.
 */
export function PurchasesView({ initialPeriod, initialNotice = null }: { initialPeriod: ReportPeriod; initialNotice?: PeriodNotice | null }) {
  const t = useTranslations('admin.reports.purchases');
  const tk = useTranslations('admin.reports.kit');
  const tp = useTranslations('admin.reports.kit.purchases');
  const tm = useTranslations('admin.modules');
  const locale = useLocale() as AppLocale;
  const [period, setPeriod] = useReportPeriod(initialPeriod);
  const { from, to } = period;
  const range = financeRange(period);
  const pnl = useQuery({ queryKey: ['finance-pnl-lines', range], queryFn: () => getPnlReport(range) });
  const sales = useQuery({ queryKey: ['board-sales', period.preset, from, to], queryFn: () => getSalesReport(salesParamsFor(period)) });
  const profit = useQuery({ queryKey: ['buylist-profit', range], queryFn: () => getBuylistProfit(range) });
  const groupBy = spanDays(from, to) > SALES_MAX_DAYS ? 'week' : 'day';
  const series = useQuery({ queryKey: ['buylist-series', range, groupBy], queryFn: () => getBuylistSeries({ ...range, groupBy }) });
  const headline = useReportHeadline('compras', period);
  const fallback = useInvalidPeriodFallback([sales.error, pnl.error], period, setPeriod, initialNotice);
  const f = headline.data?.figures ?? {};
  const p = profit.data;
  const memo = pnl.data?.memo;
  const cogs = pnl.data?.total.cogsCents;
  const paid = memo?.inventoryPurchasesCents;
  const fee = memo?.buylist.retainedFeeCents ?? 0;
  const guide = memo?.buylist.guideCostCents ?? 0;
  const link = 'text-accent underline-offset-2 hover:underline focus-visible:shadow-focus focus-visible:outline-none';
  const cmp = p?.comparison;
  const basis = cmp?.basis;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-serif text-[34px] leading-tight">{tm('reportsPurchases')}</h1>
        <p className="max-w-2xl text-sm text-muted">{t('intro')}</p>
      </div>
      <PeriodSelector value={period} onChange={fallback.onChange} maxDays={SALES_MAX_DAYS} />
      <PeriodNoticeBanner notice={fallback.notice} maxDays={SALES_MAX_DAYS} />
      <ReportHeadline data={headline.data} />

      <QueryState isLoading={pnl.isLoading || profit.isLoading} isError={pnl.isError || profit.isError} error={pnl.error ?? profit.error} onRetry={() => { void pnl.refetch(); void profit.refetch(); }}>
        {pnl.data && p && (
          <FigureGrid cols={5}>
            <KeyFigure id="paid" label={tk('purchases.paid')} value={money(p.totals.paidCents, locale)} deltaBps={cmp?.paidCents.deltaBps ?? null} basis={basis} before={cmp ? money(cmp.paidCents.previousCents, locale) : undefined} tag={f.paid?.label} />
            <KeyFigure id="requestsPaid" label={tk('purchases.requestsPaid')} value={formatCount(p.totals.requestsPaid, locale)} tag={f.requestsPaid?.label} />
            <KeyFigure id="fee" label={tk('purchases.fee')} value={money(fee, locale)} tag={f.fee?.label} />
            <KeyFigure id="guideMargin" label={tk('purchases.guideMargin')} value={money(pnl.data.memo.buylist.retainedFeeCents - pnl.data.memo.buylist.guideCostCents, locale)} tag={f.guideMargin?.label} />
            <KeyFigure id="profit" label={tk('purchases.profitFigure')} value={money(p.totals.profitCents, locale)} deltaBps={cmp?.profitCents.deltaBps ?? null} basis={basis} before={cmp ? money(cmp.profitCents.previousCents, locale) : undefined} tag={f.profit?.label} />
          </FigureGrid>
        )}
      </QueryState>

      <div className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-2">
        <QuestionSection
          id="pace"
          kicker={tp('pace.kicker')}
          question={tp('pace.q')}
          answer={cogs != null && paid != null ? (paid >= cogs ? tp('pace.more', { paid: money(paid, locale), cogs: money(cogs, locale) }) : tp('pace.less', { paid: money(paid, locale), cogs: money(cogs, locale) })) : undefined}
          queries={[pnl]}
          table={<SeriesTable caption={tp('pace.q')} head={[tk('concept'), tk('amount')]} rows={cogs != null && paid != null ? [[tp('pace.cogs'), money(cogs, locale)], [tp('pace.paid'), money(paid, locale)]] : []} />}
        >
          <HBars ariaLabel={tp('pace.aria', { cogs: money(cogs ?? 0, locale), paid: money(paid ?? 0, locale) })} rows={[{ id: 'cogs', label: tp('pace.cogs'), value: cogs ?? 0, text: money(cogs ?? 0, locale) }, { id: 'paid', label: tp('pace.paid'), value: paid ?? 0, text: money(paid ?? 0, locale), tone: 'muted' }]} />
        </QuestionSection>

        <QuestionSection
          id="guides"
          kicker={tp('guides.kicker')}
          question={tp('guides.q')}
          answer={memo ? (fee >= guide ? tp('guides.pay') : tp('guides.cost', { amount: money(guide - fee, locale) })) : undefined}
          queries={[pnl]}
          table={<SeriesTable caption={tp('guides.q')} head={[tk('concept'), tk('amount')]} rows={[[t('fee'), money(fee, locale)], [t('guides'), money(guide, locale)], [t('margin'), money(fee - guide, locale)]]} />}
        >
          <HBars ariaLabel={tp('guides.aria', { fee: money(fee, locale), guide: money(guide, locale) })} rows={[{ id: 'fee', label: t('fee'), value: fee, text: money(fee, locale) }, { id: 'guide', label: t('guides'), value: guide, text: money(guide, locale), tone: guide > fee ? 'attention' : 'muted' }]} />
        </QuestionSection>

        <QuestionSection
          id="profit"
          kicker={tp('profit.kicker')}
          question={tp('profit.q')}
          answer={p ? tp('profit.answer', { profit: money(p.totals.profitCents, locale), recovered: pctText(p.totals.recoveredBps, locale) }) : undefined}
          queries={[profit]}
          caption={p ? tp('profit.potential', { pieces: formatCount(p.potential.pieces, locale), cost: money(p.potential.costCents, locale), list: money(p.potential.listCents, locale) }) : undefined}
          table={
            p && (
              <div className="flex flex-col gap-4">
                <SeriesTable caption={tp('profit.q')} head={[tp('profit.folio'), tp('profit.paidCol'), tp('profit.sold'), tp('profit.profitCol')]} rows={p.requests.map((r) => [r.folio, money(r.paidCents, locale), `${r.piecesSold}/${r.piecesBought}`, money(r.profitCents, locale)])} />
                {p.costMissingCount > 0 && <p className="text-xs text-muted">{tp('profit.costMissing', { n: p.costMissingCount })}</p>}
              </div>
            )
          }
          tableLabel={tp('profit.seeRequests')}
        >
          {p && (
            <div className="flex flex-col gap-3">
              <p className="text-xs text-muted">{tp('profit.scope')}</p>
              <HBars
                ariaLabel={tp('profit.aria', { paid: money(p.totals.paidCents, locale), sold: money(p.totals.soldRevenueNetCents, locale) })}
                rows={[
                  { id: 'paid', label: tp('profit.paid'), value: p.totals.paidCents, text: money(p.totals.paidCents, locale), tone: 'muted' },
                  { id: 'sold', label: tp('profit.soldRevenue'), value: p.totals.soldRevenueNetCents, text: money(p.totals.soldRevenueNetCents, locale) },
                ]}
                max={Math.max(p.totals.paidCents, p.totals.soldRevenueNetCents, 1)}
              />
            </div>
          )}
        </QuestionSection>

        <QuestionSection
          id="when"
          kicker={tp('when.kicker')}
          question={tp('when.q')}
          answer={series.data ? tp('when.answer', { count: formatCount(series.data.total.requestsPaid, locale), amount: money(series.data.total.paidCents, locale) }) : undefined}
          queries={[series]}
          table={series.data && <SeriesTable caption={tp('when.q')} head={[tk('day'), tp('when.requests'), tk('amount')]} rows={series.data.buckets.map((b) => [fmtDay(b.from, locale), formatCount(b.requestsPaid, locale), money(b.paidCents, locale)])} />}
        >
          {series.data && (
            <Columns ariaLabel={tp('when.aria', { amount: money(series.data.total.paidCents, locale) })} groups={series.data.buckets.map((b) => ({ id: b.from, label: fmtDay(b.from, locale).split(' ').slice(-2).join(' '), values: [b.paidCents], texts: [b.paidCents > 0 ? shortMoney(b.paidCents, locale) : ''] }))} />
          )}
        </QuestionSection>
      </div>

      <TableFold id="purchases-sales" label={tk('foldBuylist')}>
        <QueryState isLoading={sales.isLoading} isError={sales.isError} error={sales.error} onRetry={() => sales.refetch()}>
          {sales.data && (
            <div className="[&>section]:mx-0 [&>section]:border">
              <SalesP2Totals data={sales.data} only={['buylist']} />
            </div>
          )}
        </QueryState>
      </TableFold>

      <p className="text-sm text-muted" data-testid="pnl-detail-link">
        {t.rich('pnlDetail', { link: (chunks) => <Link href={`/admin/m7${periodSearch(period)}`} className={link}>{chunks}</Link> })}
      </p>
      <p className="text-sm text-muted">{t.rich('queue', { link: (chunks) => <Link href="/admin/m5" className={link}>{chunks}</Link> })}</p>
    </div>
  );
}
