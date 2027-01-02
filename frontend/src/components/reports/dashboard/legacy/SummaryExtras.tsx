'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { getLaunchMetrics, getSalesReport } from '@/lib/api';
import type { AppLocale } from '@/i18n/routing';
import { formatCount } from '@/lib/format';
import { bpsOf } from '@/lib/reports/comparison';
import { pctText } from '@/lib/reports/format';
import { SALES_MAX_DAYS, addDays, periodSearch, spanDays, type ReportPeriod } from '@/lib/reports/period';
import { salesParamsFor } from '@/lib/reports/sales-params';
import { useRole } from '@/lib/role';
import { QuestionSection } from '@/components/reports/QuestionSection';
import { useReportHeadline, useReportSettings } from '@/components/reports/hooks';
import { GoalBar, HBars } from '@/components/reports/charts/Bars';
import { SeriesTable } from '@/components/reports/SeriesTable';
import { money } from '@/app/[locale]/(admin)/admin/m9/salesFormat';
import { ToDateStrip } from '@/app/[locale]/(admin)/admin/reportes/ToDateStrip';
import { LegacyBlock } from './LegacyBlock';

type LaunchMetric = 'users' | 'salesSettled' | 'buylistPaid' | 'withdrawalsNoDispute';
type GoalKey = 'N' | 'X' | 'Y' | 'Z';
const LAUNCH: { metric: LaunchMetric; goal: GoalKey }[] = [
  { metric: 'users', goal: 'N' },
  { metric: 'salesSettled', goal: 'X' },
  { metric: 'buylistPaid', goal: 'Y' },
  { metric: 'withdrawalsNoDispute', goal: 'Z' },
];
type Extra = 'topSets' | 'goals' | 'toDate';

function Sections({ sections, range }: { sections: Extra[]; range: { from: string; to: string } }) {
  const t = useTranslations('admin.reports.board');
  const tk = useTranslations('admin.reports.kit');
  const locale = useLocale() as AppLocale;
  const { isSuperAdmin } = useRole();
  const period: ReportPeriod = { preset: 'custom', ...range };
  const salesPeriod: ReportPeriod = spanDays(range.from, range.to) > SALES_MAX_DAYS ? { ...period, from: addDays(range.to, 1 - SALES_MAX_DAYS) } : period;
  const settings = useReportSettings();
  const headline = useReportHeadline('junta', period, isSuperAdmin);
  const sales = useQuery({ queryKey: ['board-sales', 'custom', salesPeriod.from, salesPeriod.to], queryFn: () => getSalesReport(salesParamsFor(salesPeriod)), enabled: isSuperAdmin });
  const launch = useQuery({ queryKey: ['launch-metrics', range], queryFn: () => getLaunchMetrics({ from: range.from, to: range.to }) });
  const search = periodSearch(period);
  const n = settings.data?.settings.rankingSize;

  const section = (id: Extra) => {
    if (id === 'topSets') {
      if (!isSuperAdmin) return null;
      const sets = sales.data?.top.sets ?? [];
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
    if (id === 'goals') {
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
                  <p key={metric} className="text-sm">
                    {t(`launch.${metric}`)}: <span className="font-mono">{formatCount(l[metric], locale)}</span> <span className="text-xs text-muted">{t('launch.goalPending')}</span>
                  </p>
                ) : (
                  <GoalBar key={metric} label={t(`launch.${metric}`)} current={l[metric]} target={target} text={`${formatCount(l[metric], locale)} / ${formatCount(target, locale)}`} pctText={pctText(bpsOf(l[metric], target), locale)} />
                );
              })}
          </div>
        </QuestionSection>
      );
    }
    return isSuperAdmin ? <ToDateStrip key={id} href="/admin/m7" seeFull={tk('seeConsolidated')} /> : null;
  };
  return <div className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-2">{sections.map(section)}</div>;
}

/** Colecciones, metas y franja «a la fecha»: se conservan debajo, en el orden (y con el ocultado) de `juntaSections`. */
export function SummaryExtras({ sections, range, ready, filtered }: { sections: Extra[]; range: { from: string; to: string }; ready: boolean; filtered: boolean }) {
  const t = useTranslations('admin.dash');
  if (!sections.length) return null;
  return (
    <LegacyBlock filtered={filtered} anchors={['metas']} label={t('legacySummary')}>
      {ready && <Sections sections={sections} range={range} />}
    </LegacyBlock>
  );
}
