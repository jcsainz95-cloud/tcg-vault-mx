/**
 * event-time.util.ts — §CARDSHOW-EVENTOS §2.1. Fechas del evento en SU zona horaria (`CardShowEvent.timezone`).
 * Cada día trae `date` (día calendario) y `opensAt`/`closesAt` (HH:mm locales); aquí se convierten a instantes UTC.
 * Sin dependencias: `Intl` resuelve el desfase de la zona (México no tiene horario de verano desde 2022, pero la zona es dato).
 */
export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** ¿`YYYY-MM-DD` es un día calendario real (no 2026-02-31)? */
export function isRealIsoDay(s: string): boolean {
  if (!ISO_DAY.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function offsetMs(tz: string, utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const g = (t: string): number => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Instante UTC (ms) de `YYYY-MM-DD` + `HH:mm` locales de `tz`. */
export function zonedInstant(isoDay: string, hhmm: string, tz: string): number {
  const [y, m, d] = isoDay.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const first = guess - offsetMs(tz, guess);
  return guess - offsetMs(tz, first);
}

/** Día calendario (`YYYY-MM-DD`) que es «hoy» en `tz`. */
export function todayInTz(nowMs: number, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(nowMs));
  const g = (t: string): string => parts.find((p) => p.type === t)?.value ?? '';
  return `${g('year')}-${g('month')}-${g('day')}`;
}

/** `Date` de columna `@db.Date` → `YYYY-MM-DD`. */
export function dayToIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}
