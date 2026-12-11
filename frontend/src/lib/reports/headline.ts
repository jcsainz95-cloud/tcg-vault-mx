import type { AppLocale } from '@/i18n/routing';
import { formatCount, formatMoneyCents } from '@/lib/format';
import { fmtCompact, fmtPct } from '@/lib/reports/comparison';
import { fmtDay } from '@/app/[locale]/(admin)/admin/m9/salesFormat';
import type { HeadlineDTO, HeadlineRuleDTO, ValueKind } from '@/types/reports-a';

/**
 * §REPORTES-A §2.1 — el servidor elige la regla (`ruleId`) y manda las variables; el navegador solo sustituye y da formato.
 * ⛔ Aquí no hay umbrales ni reglas: nada se decide ni se calcula. El formato sale del sufijo (contrato §2.1): `*Cents` ⇒ pesos,
 * `*Bps` ⇒ `fmtPct` (un decimal), `*Step` ⇒ paso del embudo, `*Count` ⇒ conteo, `line`/`lowLine` ⇒ línea, `since` ⇒ fecha,
 * `x` ⇒ pesos enteros, `value` ⇒ según `valueKind`; el sufijo se quita (`costCents`→`{cost}`). `null` ⇒ «—». Los booleanos
 * (`afterFixed`, `clamped`, `toDate`) no son texto: eligen clave. `{period}` sale de `period`; `{prev}` de `previousKind`
 * (+`toDate`) con respaldo en las fechas de `previousPeriod`.
 */
export type Translate = ((key: string, values?: Record<string, string | number>) => string) & { has?: (key: string) => boolean };
type Tr = (k: string) => string;
type Vals = Record<string, string | number>;

const CALENDAR = ['month', 'quarter', 'semester', 'year'];

function fmtValue(v: number, kind: unknown, locale: AppLocale): string {
  const k = kind as ValueKind | undefined;
  if (k === 'count' || k === 'days') return formatCount(v, locale);
  if (k === 'bps') return fmtPct(v, locale, false) ?? '—';
  return formatMoneyCents(v, locale);
}

/** Clave de la frase: `perHundred` + `afterFixed` ⇒ `perHundredAfter`; variante por área (`compras.up`) si existe. */
export function headlineKey(rule: HeadlineRuleDTO, area: string | undefined, has: (k: string) => boolean): string {
  const id = rule.ruleId === 'perHundred' && rule.vars.afterFixed === true ? 'perHundredAfter' : rule.ruleId;
  return area && has(`rules.${area}.${id}`) ? `rules.${area}.${id}` : `rules.${id}`;
}

export function headlineValues(rule: HeadlineRuleDTO, d: Pick<HeadlineDTO, 'period' | 'previousPeriod'>, locale: AppLocale, tLine: Tr, tStep: Tr, tPrev: Tr = (k) => k, hasPrev: (k: string) => boolean = () => false): Vals {
  const pk = rule.vars.previousKind;
  const key = typeof pk === 'string' ? (rule.vars.toDate === true && CALENDAR.includes(pk) ? `${pk}ToDate` : pk) : null;
  const out: Vals = {
    period: d.period ? fmtCompact(d.period.from, d.period.to, locale) : '',
    prev: key && hasPrev(key) && key !== 'span' && key !== 'rolling' ? tPrev(key) : d.previousPeriod ? fmtCompact(d.previousPeriod.from, d.previousPeriod.to, locale) : key && hasPrev(key) ? tPrev(key) : '—',
  };
  for (const [k, v] of Object.entries(rule.vars)) {
    if (k === 'valueKind' || k === 'previousKind' || k === 'periodKind' || typeof v === 'boolean') continue;
    if (v == null) { const b = k.replace(/(Cents|Bps|Step|Count)$/, ''); out[b] = '—'; if (k.endsWith('Count')) out[`${b}None`] = 'yes'; }
    else if (k === 'value' && typeof v === 'number') out.value = fmtValue(v, rule.vars.valueKind, locale);
    else if (typeof v === 'number' && k.endsWith('Cents')) out[k.slice(0, -5)] = formatMoneyCents(Math.abs(v), locale);
    else if (typeof v === 'number' && k.endsWith('Bps')) out[k.slice(0, -3)] = fmtPct(k === 'deltaBps' ? Math.abs(v) : v, locale, false) ?? '—';
    else if (typeof v === 'number' && k.endsWith('Count')) { out[k.slice(0, -5)] = v; out[`${k.slice(0, -5)}None`] = 'no'; }
    else if (typeof v === 'string' && k.endsWith('Step')) out[k.slice(0, -4)] = tStep(v);
    else if (k === 'line' || k === 'lowLine') {
      // Concordancia (es/en): la frase elige «es/son» por la clave de línea; en medio de la frase el nombre va en minúscula.
      const name = tLine(String(v));
      out[`${k}Key`] = String(v);
      out[k] = k === 'lowLine' ? name.charAt(0).toLowerCase() + name.slice(1) : name;
      if (k === 'line') out.lineLower = name.charAt(0).toLowerCase() + name.slice(1);
    }
    else if (k === 'since' && typeof v === 'string' && v) out.since = fmtDay(v, locale, { year: true });
    else if (typeof v === 'number' && k === 'x') { out.x = formatCount(Math.abs(v), locale); out.neg = v < 0 ? 'yes' : 'no'; }
    else if (typeof v === 'number') out[k] = v;
    else out[k] = v;
  }
  if (rule.ruleId === 'topLine') out.hasLow = rule.vars.lowLine != null ? 'yes' : 'no';
  return out;
}
