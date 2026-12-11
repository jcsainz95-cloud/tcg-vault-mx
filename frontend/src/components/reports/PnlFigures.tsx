'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { fmtPct } from '@/lib/reports/comparison';
import { money } from '@/app/[locale]/(admin)/admin/m9/salesFormat';
import type { HeadlineDTO, PnlCumulativeSeriesDTO } from '@/types/reports-a';
import type { PnlReportDTO } from '@/types/reports-pnl';
import { FigureGrid, KeyFigure } from './KeyFigure';

/**
 * Las 4 cifras de Junta y Finanzas (§4): ventas netas, ganancia bruta, margen y resultado. Todo del `pnl` del servidor; la etiqueta
 * («Va bien/Atención…») de `headline.figures`. «Resultado» cambia de nombre sola según `fixedCosts` (§6.4): sin captura, «antes de
 * gastos fijos» (= `contributionCents`); con faltantes, «parcial».
 */
export function PnlFigures({ pnl, headline, series }: { pnl: PnlReportDTO; headline?: HeadlineDTO; series?: PnlCumulativeSeriesDTO }) {
  const t = useTranslations('admin.reports.kit');
  const locale = useLocale() as AppLocale;
  const cmp = pnl.comparison;
  const basis = cmp?.basis;
  const fx = pnl.fixedCosts;
  const hasResult = pnl.total.resultCents != null;
  const resultLabel = !hasResult || !fx || fx.configured === 0 ? t('result.before') : fx.missingCount > 0 ? t('result.partial', { n: fx.missingCount }) : t('result.full');
  const resultNow = hasResult ? (pnl.total.resultCents as number) : pnl.total.contributionCents;
  const resultDelta = hasResult && cmp?.total.resultCents ? cmp.total.resultCents : cmp?.total.contributionCents;
  const per = (f: (b: PnlCumulativeSeriesDTO['buckets'][number]) => number) => series?.buckets.map(f);
  const prevMargin = pnl.previous?.total.marginBps;
  const marginPts = pnl.total.marginBps != null && prevMargin != null ? pnl.total.marginBps - prevMargin : null;
  const f = headline?.figures ?? {};
  return (
    <FigureGrid>
      <KeyFigure id="netSales" label={t('netSales')} value={money(pnl.total.netSalesCents, locale)} deltaBps={cmp?.total.netSalesCents.deltaBps ?? null} basis={basis} before={cmp ? money(cmp.total.netSalesCents.previousCents, locale) : undefined} tag={f.netSalesCents?.label} spark={per((b) => b.column.netSalesCents)} />
      <KeyFigure id="grossProfit" label={t('grossProfit')} value={money(pnl.total.grossProfitCents, locale)} deltaBps={cmp?.total.grossProfitCents.deltaBps ?? null} basis={basis} before={cmp ? money(cmp.total.grossProfitCents.previousCents, locale) : undefined} tag={f.grossProfitCents?.label} spark={per((b) => b.column.grossProfitCents)} />
      <KeyFigure
        id="margin"
        label={t('margin')}
        value={pnl.total.marginBps != null ? (fmtPct(pnl.total.marginBps, locale, false) as string) : '—'}
        deltaBps={cmp ? marginPts : undefined}
        unit="pts"
        basis={basis}
        before={prevMargin != null ? (fmtPct(prevMargin, locale, false) as string) : undefined}
        tag={f.marginBps?.label}
      />
      <KeyFigure id="result" label={resultLabel} value={money(resultNow, locale)} deltaBps={resultDelta?.deltaBps ?? null} basis={basis} before={resultDelta ? money(resultDelta.previousCents, locale) : undefined} tag={f.resultCents?.label} spark={per((b) => b.column.contributionCents)} />
    </FigureGrid>
  );
}
