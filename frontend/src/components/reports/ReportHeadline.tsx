'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { headlineKey, headlineValues } from '@/lib/reports/headline';
import type { HeadlineDTO, HeadlineRuleDTO } from '@/types/reports-a';

/**
 * Titular en palabras (§2): 1 frase + 0-2 de apoyo que ELIGE el servidor (`ruleId`); aquí solo se sustituyen las variables.
 * `headline:null` (operador en la Junta, sin datos) ⇒ no se pinta nada. Sin IA: mismo dato ⇒ mismo texto.
 */
export function ReportHeadline({ data }: { data: HeadlineDTO | undefined }) {
  const t = useTranslations('admin.reports.headline');
  const locale = useLocale() as AppLocale;
  if (!data?.headline) return null;
  const tLine = (k: string) => (t.has(`lines.${k}`) ? t(`lines.${k}`) : k);
  const tStep = (k: string) => (t.has(`steps.${k}`) ? t(`steps.${k}`) : k);
  const tPrev = (k: string) => t(`prev.${k}`);
  const hasPrev = (k: string) => t.has(`prev.${k}`);
  const say = (r: HeadlineRuleDTO) => t(headlineKey(r, data.area, (k) => t.has(k)), headlineValues(r, data, locale, tLine, tStep, tPrev, hasPrev));
  return (
    <section aria-labelledby="report-headline" data-testid="report-headline" data-rule={data.headline.ruleId} className="flex flex-col gap-2 border-b border-border pb-5">
      <p id="report-headline" className="eyebrow">{t('eyebrow')}</p>
      <p className="max-w-3xl font-serif text-[26px] leading-tight sm:text-[34px]" data-testid="headline-main">{say(data.headline)}</p>
      {data.supporting.map((r, i) => (
        <p key={`${r.ruleId}-${i}`} className="max-w-3xl text-[15px] leading-relaxed text-text" data-testid="headline-support">{say(r)}</p>
      ))}
      <p className="text-xs text-muted">{t('rulesNote')}</p>
    </section>
  );
}
