'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { QuestionSection } from '@/components/reports/QuestionSection';
import { SeriesTable } from '@/components/reports/SeriesTable';
import { HBars } from '@/components/reports/charts/Bars';
import { Waterfall, type WaterfallStep } from '@/components/reports/charts/Columns';
import { fmtPct } from '@/lib/reports/comparison';
import { pctText } from '@/lib/reports/format';
import { resultLabelOf } from '@/lib/reports/result-label';
import type { PnlReportDTO } from '@/types/reports-pnl';
import { money } from '../m9/salesFormat';

type Q = Pick<UseQueryResult<PnlReportDTO>, 'data' | 'isLoading' | 'isError' | 'error' | 'refetch'>;

/** Pasos de la cascada, en el orden del contrato; solo los ≠ 0. Las posiciones son geometría sobre cifras del servidor. */
function cascade(d: PnlReportDTO, tr: (k: string) => string, locale: AppLocale, resultLabel: (key: string, n: number) => string): WaterfallStep[] {
  const c = d.total;
  const out: WaterfallStep[] = [{ id: 'gross', label: tr('grossSales'), from: 0, to: c.grossSalesCents, text: money(c.grossSalesCents, locale), kind: 'total' }];
  let run = c.grossSalesCents;
  const step = (id: string, signed: number) => {
    if (signed === 0) return;
    const next = run + signed;
    out.push({ id, label: tr(id), from: run, to: next, text: money(signed, locale), kind: signed < 0 ? 'minus' : 'plus' });
    run = next;
  };
  step('discounts', -c.discountsCents);
  step('refunds', -c.refundsCents);
  step('cogs', -c.cogsCents);
  step('paymentFee', -c.sellingCosts.paymentFeeCents);
  step('shippingResult', c.sellingCosts.shippingResultCents);
  if (c.fixedCostsCents != null) step('fixedCosts', -c.fixedCostsCents);
  const rl = resultLabelOf(c.resultCents != null, d.fixedCosts);
  const end = c.resultCents ?? c.contributionCents;
  out.push({ id: 'result', label: resultLabel(rl.key, rl.n), from: 0, to: end, text: money(end, locale), kind: 'total' });
  return out;
}

/** Finanzas › «¿A dónde se va cada peso?» (cascada) y «¿Qué línea aporta más?» (ranking con variación). Tablas plegadas. */
export function FinanceQuestions({ query }: { query: Q }) {
  const tk = useTranslations('admin.reports.kit');
  const tw = useTranslations('admin.reports.kit.cascade');
  const tl = useTranslations('admin.reports.headline.lines');
  const locale = useLocale() as AppLocale;
  const d = query.data;
  const line = (k: string) => (tl.has(k) ? tl(k) : k);
  const steps = d ? cascade(d, (k) => tw(k), locale, (k, n) => tk(k, { n })) : [];
  const lines = d ? Object.entries(d.own).filter(([k]) => k !== 'total').sort((a, b) => b[1].contributionCents - a[1].contributionCents) : [];
  const top = lines[0];
  const biggest = steps.filter((s) => s.kind === 'minus').sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from))[0];
  return (
    <div className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-2" data-testid="finance-questions">
      <QuestionSection
        id="cascade"
        kicker={tk('cascade.kicker')}
        question={tk('cascade.q')}
        answer={d && biggest ? tk('cascade.answer', { step: biggest.label, amount: money(Math.abs(biggest.to - biggest.from), locale) }) : undefined}
        queries={[query]}
        table={<SeriesTable caption={tk('cascade.q')} head={[tk('step'), tk('amount')]} rows={steps.map((s) => [s.label, s.text])} />}
      >
        <Waterfall steps={steps} ariaLabel={tk('cascade.aria', { gross: steps[0]?.text ?? '', result: steps.at(-1)?.text ?? '' })} />
      </QuestionSection>
      <QuestionSection
        id="lines"
        kicker={tk('lines.kicker')}
        question={tk('lines.q')}
        answer={top ? tk('lines.answer', { line: line(top[0]), amount: money(top[1].contributionCents, locale) }) : undefined}
        queries={[query]}
        table={
          <SeriesTable
            caption={tk('lines.q')}
            head={[tk('line'), tk('byLine.contribution'), tk('delta')]}
            rows={lines.map(([k, c]) => [line(k), money(c.contributionCents, locale), d?.comparison ? pctText(d.comparison.byLine[k as keyof typeof d.comparison.byLine]?.contributionCents.deltaBps, locale) : '—'])}
          />
        }
      >
        <HBars
          ariaLabel={tk('lines.aria')}
          rows={lines.map(([k, c]) => {
            const dl = d?.comparison && d.comparison.basis !== 'none' ? d.comparison.byLine[k as keyof typeof d.comparison.byLine]?.contributionCents.deltaBps : null;
            return {
              id: k,
              label: line(k),
              sub: dl != null ? `${dl >= 0 ? '▲ +' : '▼ −'}${fmtPct(Math.abs(dl), locale, false)}` : undefined,
              value: c.contributionCents,
              text: money(c.contributionCents, locale),
              tone: c.contributionCents < 0 ? 'attention' : 'ink',
            };
          })}
        />
      </QuestionSection>
    </div>
  );
}
