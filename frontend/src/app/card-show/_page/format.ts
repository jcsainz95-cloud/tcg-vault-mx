/**
 * Fechas de la página pública del Card Show. Los días llegan como `YYYY-MM-DD` (calendario del evento, zona
 * `America/Mexico_City`, sin DST desde 2022 ⇒ `-06:00`): se formatean en UTC para que el día nunca se corra.
 */
import type { CsPubDay, CsPubEvent } from '@/lib/api/card-show-page';

const TZ_OFFSET = '-06:00';
const utc = (date: string) => new Date(`${date}T00:00:00Z`);
const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', ...opts });

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** «Sábado 13 de febrero». */
export const dayLong = (date: string) => cap(fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(utc(date)));
/** «5 de febrero». */
export const dayMonth = (date: string) => fmt({ day: 'numeric', month: 'long' }).format(utc(date));
/** «Sáb 13». */
export const dayShort = (date: string) => cap(fmt({ weekday: 'short', day: 'numeric' }).format(utc(date)).replace('.', ''));

/** «13 y 14 de febrero de 2027»; si cruzan de mes, «28 de febrero y 1 de marzo de 2027». */
export function rangeLabel(days: readonly CsPubDay[]): string | null {
  if (days.length === 0) return null;
  const first = utc(days[0].date);
  const last = utc(days[days.length - 1].date);
  const y = fmt({ year: 'numeric' }).format(last);
  const m = (d: Date) => fmt({ month: 'long' }).format(d);
  const n = (d: Date) => fmt({ day: 'numeric' }).format(d);
  if (days.length === 1) return `${n(first)} de ${m(first)} de ${y}`;
  if (m(first) === m(last)) return `${n(first)} y ${n(last)} de ${m(last)} de ${y}`;
  return `${n(first)} de ${m(first)} y ${n(last)} de ${m(last)} de ${y}`;
}

/** «13–14 feb 2027» corto para la ficha del hero. */
export function rangeShort(days: readonly CsPubDay[]): string | null {
  if (days.length === 0) return null;
  const a = utc(days[0].date);
  const b = utc(days[days.length - 1].date);
  const mon = (d: Date) => fmt({ month: 'short' }).format(d).replace('.', '');
  const y = fmt({ year: 'numeric' }).format(b);
  if (days.length === 1) return `${fmt({ day: 'numeric' }).format(a)} ${mon(a)} ${y}`;
  const da = fmt({ day: 'numeric' }).format(a);
  const db = fmt({ day: 'numeric' }).format(b);
  return mon(a) === mon(b) ? `${da}–${db} ${mon(b)} ${y}` : `${da} ${mon(a)} – ${db} ${mon(b)} ${y}`;
}

export const startIso = (e: Pick<CsPubEvent, 'days'>): string | null =>
  e.days.length ? `${e.days[0].date}T${e.days[0].opensAt || '00:00'}:00${TZ_OFFSET}` : null;
export const endIso = (e: Pick<CsPubEvent, 'days'>): string | null => {
  const d = e.days[e.days.length - 1];
  return d ? `${d.date}T${d.closesAt || '23:59'}:00${TZ_OFFSET}` : null;
};
export const dayStartIso = (d: CsPubDay) => `${d.date}T${d.opensAt || '00:00'}:00${TZ_OFFSET}`;
export const dayEndIso = (d: CsPubDay) => `${d.date}T${d.closesAt || '23:59'}:00${TZ_OFFSET}`;

/** Hoy en la zona del evento, `YYYY-MM-DD`. */
export function todayMx(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
