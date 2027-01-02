'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { getBuylistProfit, getPnlReport, getSalesReport } from '@/lib/api';
import { SALES_MAX_DAYS, addDays, financeRange, periodSearch, spanDays, type ReportPeriod } from '@/lib/reports/period';
import { salesParamsFor } from '@/lib/reports/sales-params';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';
import { QueryState } from '@/components/ui/QueryState';
import { Link } from '@/i18n/navigation';
import { money } from '../m9/salesFormat';
import { SalesP2Totals } from '../m9/SalesP2';
import { QuestionSection, TableFold } from '@/components/reports/QuestionSection';
import { SeriesTable } from '@/components/reports/SeriesTable';
import { HBars } from '@/components/reports/charts/Bars';
import { pctText } from '@/lib/reports/format';
import { formatCount } from '@/lib/format';

/**
 * «Se conserva debajo» del tablero de Compras (§REPORTES-TABLERO_2 §1): guías (tarifa retenida vs. costo), ganancia de lo
 * comprado y las tablas de siempre, con las rutas de hoy y el periodo del tablero. ⛔ Nada se calcula aquí.
 */
export function PurchasesView({ range: dashRange }: { range: { from: string; to: string } }) {
  const t = useTranslations('admin.reports.purchases');
  const tk = useTranslations('admin.reports.kit');
  const tp = useTranslations('admin.reports.kit.purchases');
  const locale = useLocale() as AppLocale;
  const period: ReportPeriod = { preset: 'custom', ...dashRange };
  const range = financeRange(period);
  const pnl = useQuery({ queryKey: ['finance-pnl-lines', range], queryFn: () => getPnlReport(range) });
  // `reports/sales` topa en 366 días.
  const salesRange: ReportPeriod = spanDays(period.from, period.to) > SALES_MAX_DAYS ? { ...period, from: addDays(period.to, 1 - SALES_MAX_DAYS) } : period;
  const sales = useQuery({ queryKey: ['board-sales', 'custom', salesRange.from, salesRange.to], queryFn: () => getSalesReport(salesParamsFor(salesRange)) });
  const profit = useQuery({ queryKey: ['buylist-profit', range], queryFn: () => getBuylistProfit(range) });
  const p = profit.data;
  const memo = pnl.data?.memo;
  const fee = memo?.buylist.retainedFeeCents ?? 0;
  const guide = memo?.buylist.guideCostCents ?? 0;
  const link = 'text-accent underline-offset-2 hover:underline focus-visible:shadow-focus focus-visible:outline-none';

  return (
    <div className="flex flex-col gap-8">
      <div className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-2">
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
