/**
 * §REPORTES-TABLERO — SOLO formato y dibujo. ⛔ Ninguna cifra de negocio se calcula aquí: centavos, puntos base y
 * conteos llegan del servidor; estas funciones los escriben. Fechas civiles (`YYYY-MM-DD`), sin zona del navegador.
 */
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';

export type Unit = 'cents' | 'count' | 'bps' | 'hours' | 'months' | 'per100';

const tag = (l: AppLocale) => (l === 'en' ? 'en-US' : 'es-MX');
const MINUS = '−';
/** Espacio que no parte: «$404 mil» y «12.0 h» van juntos en un renglón. */
const NB = '\u00a0';
const num = (v: number, l: AppLocale, digits = 0) => new Intl.NumberFormat(tag(l), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);

/** «$1.53 M», «$542 mil» / «$542K», «$845». `tight` (etiquetas angostas) usa «k». */
export function moneyShort(cents: number, l: AppLocale, tight = false): string {
  const a = Math.abs(cents) / 100;
  const s = cents < 0 ? MINUS : '';
  if (a >= 999_500) return `${s}$${num(a / 1e6, l, 2)}${tight || l === 'en' ? 'M' : `${NB}M`}`;
  if (a >= 1e3) return `${s}$${num(a / 1e3, l, a < 9_950 ? 1 : 0)}${tight ? 'k' : l === 'en' ? 'K' : `${NB}mil`}`;
  return `${s}$${num(Math.round(a), l)}`;
}

/** Importe completo en pesos sin centavos («$149,657»): frases y cifras medianas. */
export function moneyWhole(cents: number, l: AppLocale): string {
  return `${cents < 0 ? MINUS : ''}$${num(Math.round(Math.abs(cents) / 100), l)}`;
}

export const moneyFull = (cents: number, l: AppLocale) => formatMoneyCents(cents, l);

/** «35.5%». */
export const pct = (bps: number, l: AppLocale) => `${bps < 0 ? MINUS : ''}${num(Math.abs(bps) / 100, l, 1)}%`;

export type ValueStyle = 'short' | 'tight' | 'full';

/** Un valor del servidor según su unidad. `null` ⇒ «—» (nunca 0). */
export function fmtValue(v: number | null | undefined, unit: Unit, l: AppLocale, style: ValueStyle = 'short'): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  switch (unit) {
    case 'cents':
      return style === 'full' ? moneyFull(v, l) : moneyShort(v, l, style === 'tight');
    case 'per100':
      return moneyWhole(v, l);
    case 'bps':
      return pct(v, l);
    case 'hours':
      return style === 'tight' ? `${num(Math.round(v), l)}h` : `${num(v, l, v >= 100 ? 0 : 1)}${NB}h`;
    case 'months':
      return num(v, l, 1);
    default:
      return style === 'tight' && v >= 10_000 ? `${num(v / 1e3, l, 0)}k` : num(v, l);
  }
}

/** `conversion` va en «de cada 100» (puntos base ⇒ número con un decimal). */
export const per100FromBps = (bps: number | null, l: AppLocale) => (bps === null ? '—' : num(bps / 100, l, 1));

export type Tone = 'up' | 'down' | 'flat';
export interface Change {
  /** Número solo para dibujar (altura de la barra de variación). */
  size: number;
  text: string;
  tone: Tone;
}

export type Polarity = 'more' | 'less' | 'neutral';

function tone(v: number, polarity: Polarity): Tone {
  if (v === 0 || polarity === 'neutral') return 'flat';
  return v > 0 === (polarity === 'more') ? 'up' : 'down';
}

/** Variación del servidor en puntos base; ≥ 900 % ⇒ «×N» (`_R` §2). */
export function changeFromBps(bps: number | null | undefined, l: AppLocale, polarity: Polarity = 'more'): Change | null {
  if (bps === null || bps === undefined) return null;
  const abs = Math.abs(bps);
  if (bps >= 90_000) return { size: bps, text: `×${num(bps / 10_000 + 1, l)}`, tone: tone(bps, polarity) };
  const sign = abs < 5 ? '' : bps > 0 ? '+' : MINUS;
  return { size: bps, text: `${sign}${num(abs / 100, l, abs >= 10_000 ? 0 : 1)}%`, tone: abs < 5 ? 'flat' : tone(bps, polarity) };
}

/** Diferencia en puntos (margen, conversión): «−3.3 pts». */
export function changeFromDiffBps(diff: number | null | undefined, l: AppLocale, polarity: Polarity = 'more'): Change | null {
  if (diff === null || diff === undefined) return null;
  const abs = Math.abs(diff);
  const sign = abs < 5 ? '' : diff > 0 ? '+' : MINUS;
  return { size: diff, text: `${sign}${num(abs / 100, l, 1)} pts`, tone: abs < 5 ? 'flat' : tone(diff, polarity) };
}

/** Diferencia en la propia unidad (horas, meses) cuando el servidor no manda porcentaje. */
export function changeFromDiff(diff: number | null | undefined, unit: 'hours' | 'months', l: AppLocale, polarity: Polarity = 'less'): Change | null {
  if (diff === null || diff === undefined) return null;
  const abs = Math.abs(diff);
  const sign = abs === 0 ? '' : diff > 0 ? '+' : MINUS;
  return { size: diff, text: `${sign}${num(abs, l, 1)}${unit === 'hours' ? ' h' : ''}`, tone: tone(diff, polarity) };
}

// ── Fechas civiles ──
const utc = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const fmt = (d: Date, l: AppLocale, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(tag(l), { timeZone: 'UTC', ...o }).format(d).replace(/\./g, '');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const monthShort = (ym: string, l: AppLocale) => {
  const s = fmt(utc(`${ym.substring(0, 7)}-01`), l, { month: 'short' });
  return l === 'en' ? s : s.substring(0, 3);
};
export const monthName = (ym: string, l: AppLocale) => fmt(utc(`${ym.substring(0, 7)}-01`), l, { month: 'long' });
export const monthLong = (ym: string, l: AppLocale) => cap(`${monthName(ym, l)} ${ym.substring(0, 4)}`);
/** Mes con año DENTRO de una frase: en español va en minúscula («enero 2027»); el inglés conserva la mayúscula. */
export const monthIn = (ym: string, l: AppLocale) => `${monthName(ym, l)} ${ym.substring(0, 4)}`;
export const dayMonth = (ymd: string, l: AppLocale) => fmt(utc(ymd), l, { day: 'numeric', month: 'short' });
export const dayLong = (ymd: string, l: AppLocale) => fmt(utc(ymd), l, { day: 'numeric', month: 'long' });
export const weekdayShort = (weekday: number, l: AppLocale) => fmt(utc(`2026-06-0${weekday}`), l, { weekday: 'short' });
