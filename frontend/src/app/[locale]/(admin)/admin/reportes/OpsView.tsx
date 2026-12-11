'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { getOperationsFlow, getSalesReport } from '@/lib/api';
import { usePickingSummary } from '@/hooks/usePickingSummary';
import { useRole } from '@/lib/role';
import { Link } from '@/i18n/navigation';
import type { AppLocale } from '@/i18n/routing';
import { formatAge, formatCount } from '@/lib/format';
import { SALES_MAX_DAYS, financeRange, periodSearch, type PeriodNotice, type ReportPeriod } from '@/lib/reports/period';
import { salesParamsFor } from '@/lib/reports/sales-params';
import { PeriodNoticeBanner, PeriodSelector, useInvalidPeriodFallback, useReportPeriod } from '@/components/domain/PeriodSelector';
import { QueryState } from '@/components/ui/QueryState';
import { FigureGrid, KeyFigure } from '@/components/reports/KeyFigure';
import { QuestionSection, TableFold } from '@/components/reports/QuestionSection';
import { QueueBars } from '@/components/reports/QueueBars';
import { ReportHeadline } from '@/components/reports/ReportHeadline';
import { SeriesTable } from '@/components/reports/SeriesTable';
import { useReportHeadline } from '@/components/reports/hooks';
import { HBars } from '@/components/reports/charts/Bars';
import { Columns } from '@/components/reports/charts/Columns';
import { fmtDay, money } from '../m9/salesFormat';
import { SalesP2Totals } from '../m9/SalesP2';

/**
 * Reportes › Operación en «Informe de una página» (§REPORTES-A §4). Para todo el personal: titular (`ops*`), colas con su
 * antigüedad y «entran vs salen» por día, SIN importes. Solo súper-admin: envío cobrado vs costo «¿se paga solo?» y, plegadas,
 * las tablas de siempre (guías y contracargos). El operador no pide `reports/sales` (⛔ ni máscara: la consulta no existe para él).
 */
export function OpsView({ initialPeriod, initialNotice = null }: { initialPeriod: ReportPeriod; initialNotice?: PeriodNotice | null }) {
  const t = useTranslations('admin.reports.ops');
  const tk = useTranslations('admin.reports.kit');
  const to = useTranslations('admin.reports.kit.ops');
  const tm = useTranslations('admin.modules');
  const locale = useLocale() as AppLocale;
  const { isSuperAdmin } = useRole();
  const [period, setPeriod] = useReportPeriod(initialPeriod);
  const { from, to: toDay } = period;
  const range = financeRange(period);
  const picking = usePickingSummary();
  const headline = useReportHeadline('operacion', period);
  const flow = useQuery({ queryKey: ['operations-flow', range], queryFn: () => getOperationsFlow(range) });
  const sales = useQuery({ queryKey: ['board-sales', period.preset, from, toDay], queryFn: () => getSalesReport(salesParamsFor(period)), enabled: isSuperAdmin });
  const fallback = useInvalidPeriodFallback([sales.error, flow.error], period, setPeriod, initialNotice);
  const link = 'text-accent underline-offset-2 hover:underline focus-visible:shadow-focus focus-visible:outline-none';
  const f = headline.data?.figures ?? {};
  const d = picking.data;
  const ship = sales.data?.totals.shipping;
  const fl = flow.data;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-serif text-[34px] leading-tight">{tm('reportsOps')}</h1>
        <p className="max-w-2xl text-sm text-muted">{t('intro')}</p>
      </div>
      <PeriodSelector value={period} onChange={fallback.onChange} maxDays={SALES_MAX_DAYS} />
      <PeriodNoticeBanner notice={fallback.notice} maxDays={SALES_MAX_DAYS} />
      <ReportHeadline data={headline.data} />

      <QueryState isLoading={picking.isLoading} isError={picking.isError} error={picking.error} onRetry={() => picking.refetch()}>
        {d && (
          <FigureGrid cols={isSuperAdmin && ship?.resultNetCents !== undefined ? 5 : 4}>
            <KeyFigure id="toReplaceOverdue" label={t('toReplace')} value={formatCount(d.toReplace, locale)} tag={f.toReplaceOverdue?.label} note={d.toReplaceOverdue > 0 ? t('overdue', { count: d.toReplaceOverdue }) : undefined} />
            <KeyFigure id="ship" label={t('ship')} value={formatCount(d.ship, locale)} tag={f.ship?.label ?? 'snapshot'} note={d.oldestRequestedAt ? to('oldest', { age: formatAge(d.oldestRequestedAt, locale) }) : undefined} />
            <KeyFigure id="vault" label={t('vault')} value={formatCount(d.vault, locale)} tag={f.vault?.label ?? 'snapshot'} />
            <KeyFigure id="stuckRefunds" label={t('stuckRefunds')} value={formatCount(d.stuckRefunds, locale)} tag={f.stuckRefunds?.label ?? 'snapshot'} />
            {isSuperAdmin && ship?.resultNetCents !== undefined && <KeyFigure id="shippingResult" label={t('shipping')} value={money(ship.resultNetCents, locale)} tag={f.shippingResult?.label} />}
          </FigureGrid>
        )}
      </QueryState>

      <div className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-2">
        <QueueBars id="urgent" picking={picking} href="/admin/m4" />
        <QuestionSection
          id="flow"
          kicker={to('flow.kicker')}
          question={to('flow.q')}
          answer={fl ? (fl.total.shipmentsOut >= fl.total.shipmentsIn ? to('flow.keeping', { inn: formatCount(fl.total.shipmentsIn, locale), out: formatCount(fl.total.shipmentsOut, locale) }) : to('flow.piling', { inn: formatCount(fl.total.shipmentsIn, locale), out: formatCount(fl.total.shipmentsOut, locale) })) : undefined}
          queries={[flow]}
          table={fl && <SeriesTable caption={to('flow.q')} head={[tk('day'), to('flow.orders'), to('flow.in'), to('flow.out')]} rows={fl.days.map((x) => [fmtDay(x.day, locale), formatCount(x.ordersIn, locale), formatCount(x.shipmentsIn, locale), formatCount(x.shipmentsOut, locale)])} />}
        >
          {fl && (
            <Columns
              ariaLabel={to('flow.aria', { inn: formatCount(fl.total.shipmentsIn, locale), out: formatCount(fl.total.shipmentsOut, locale) })}
              seriesNames={[to('flow.in'), to('flow.out')]}
              groups={fl.days.map((x) => ({ id: x.day, label: fmtDay(x.day, locale).split(' ').slice(-2).join(' '), values: [x.shipmentsIn, x.shipmentsOut], texts: [formatCount(x.shipmentsIn, locale), formatCount(x.shipmentsOut, locale)] }))}
            />
          )}
        </QuestionSection>
        {isSuperAdmin && (
          <QuestionSection
            id="shipping"
            kicker={to('shipping.kicker')}
            question={to('shipping.q')}
            answer={ship?.resultNetCents !== undefined ? (ship.resultNetCents >= 0 ? to('shipping.pays') : to('shipping.costs', { amount: money(-ship.resultNetCents, locale) })) : undefined}
            queries={[sales]}
            table={ship && <SeriesTable caption={to('shipping.q')} head={[tk('concept'), tk('amount')]} rows={[[to('shipping.charged'), money(ship.chargedNetCents, locale)], [to('shipping.cost'), money(ship.costNetCents, locale)]]} />}
          >
            {ship && <HBars ariaLabel={to('shipping.aria', { charged: money(ship.chargedNetCents, locale), cost: money(ship.costNetCents, locale) })} rows={[{ id: 'charged', label: to('shipping.charged'), value: ship.chargedNetCents, text: money(ship.chargedNetCents, locale) }, { id: 'cost', label: to('shipping.cost'), value: ship.costNetCents, text: money(ship.costNetCents, locale), tone: 'muted' }]} />}
          </QuestionSection>
        )}
      </div>

      <p className="text-sm text-muted">{t.rich('queueLink', { link: (c) => <Link href="/admin/m4" className={link}>{c}</Link> })}</p>
      {isSuperAdmin && (
        <>
          <TableFold id="ops-money" label={tk('foldShipping')}>
            <QueryState isLoading={sales.isLoading} isError={sales.isError} error={sales.error} onRetry={() => sales.refetch()}>
              {sales.data && (
                <div className="[&>section]:mx-0 [&>section]:border">
                  <SalesP2Totals data={sales.data} only={['shipping', 'chargebacks']} />
                </div>
              )}
            </QueryState>
          </TableFold>
          <p className="text-sm text-muted" data-testid="pnl-detail-link">
            {t.rich('pnlDetail', { link: (c) => <Link href={`/admin/m7${periodSearch(period)}`} className={link}>{c}</Link> })}
          </p>
        </>
      )}
    </div>
  );
}
