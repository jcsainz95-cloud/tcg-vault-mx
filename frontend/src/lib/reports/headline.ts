import type { AppLocale } from '@/i18n/routing';
import { formatCount, formatMoneyCents } from '@/lib/format';
import { fmtCompact, fmtPct } from '@/lib/reports/comparison';
import { fmtDay } from '@/app/[locale]/(admin)/admin/m9/salesFormat';
import type { HeadlineDTO, HeadlineRuleDTO } from '@/types/reports-a';

/**
 * §REPORTES-A §2 — el servidor elige la regla (`ruleId`) y manda las variables; el navegador solo sustituye y da formato.
 * ⛔ Aquí no hay umbrales ni reglas: nada se decide ni se calcula. Convención de `vars` (ASUNCIÓN del front hasta que el
 * contrato fije los nombres): el sufijo dice la unidad — `*Cents` ⇒ pesos, `*Bps` ⇒ porcentaje (`fmtPct`, un decimal);
 * `*Step` ⇒ clave de paso del embudo; `line` ⇒ clave de línea de negocio; `since` ⇒ fecha; `x` ⇒ pesos enteros; el resto, tal cual.
 * `{period}` y `{prev}` salen de `period`/`previousPeriod` de la respuesta (mismo rótulo que `ComparisonNote`).
 */
export type Translate = ((key: string, values?: Record<string, string | number>) => string) & { has?: (key: string) => boolean };

export function headlineValues(rule: HeadlineRuleDTO, d: Pick<HeadlineDTO, 'period' | 'previousPeriod'>, locale: AppLocale, tLine: (k: string) => string, tStep: (k: string) => string): Record<string, string | number> {
  const out: Record<string, string | number> = {
    period: d.period ? fmtCompact(d.period.from, d.period.to, locale) : '',
    prev: d.previousPeriod ? fmtCompact(d.previousPeriod.from, d.previousPeriod.to, locale) : '',
  };
  for (const [k, v] of Object.entries(rule.vars)) {
    if (v == null) {
      out[k] = '—';
    } else if (typeof v === 'number' && k.endsWith('Cents')) out[k.slice(0, -5)] = formatMoneyCents(v, locale);
    else if (typeof v === 'number' && k.endsWith('Bps')) out[k.slice(0, -3)] = fmtPct(v, locale, false) ?? '—';
    else if (typeof v === 'string' && k.endsWith('Step')) out[k.slice(0, -4)] = tStep(v);
    else if (k === 'line') out.line = tLine(String(v));
    else if (k === 'since' && typeof v === 'string' && v) out.since = fmtDay(v, locale, { year: true });
    else if (typeof v === 'number') out[k] = k === 'x' ? formatCount(v, locale) : v;
    else out[k] = v;
  }
  return out;
}
