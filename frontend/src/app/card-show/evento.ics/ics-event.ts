/**
 * VCALENDAR del evento vigente (una VEVENT por día), construido SOLO con la respuesta pública de `GET /card-show/page`.
 * Zona `America/Mexico_City` (sin DST desde 2022 ⇒ `-06:00` fijo). Texto escapado según RFC 5545.
 */
import type { CsPubEvent } from '@/lib/api/card-show-page';

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const stamp = (date: string, hhmm: string) => `${date.replace(/-/g, '')}T${(hhmm || '00:00').replace(':', '')}00`;

/** Pliegue de líneas a 75 octetos (RFC 5545 §3.1). */
function fold(line: string): string {
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > (out.length === 0 ? 75 : 74)) {
      out.push(cur);
      cur = ch;
    } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}

export function buildEventIcs(e: Pick<CsPubEvent, 'slug' | 'name' | 'days' | 'venue'>, generatedAt: Date = new Date()): string {
  const where = [e.venue.name, e.venue.area, e.venue.address].filter(Boolean).join(', ');
  const dtstamp = generatedAt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TCG HUNT//Card Show//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    // Sin VTIMEZONE, Outlook/Apple ignoran el TZID: se declara la zona (CST -06:00 fijo desde 2022-10-30, sin horario de verano).
    'BEGIN:VTIMEZONE',
    'TZID:America/Mexico_City',
    'BEGIN:STANDARD',
    'DTSTART:20221030T020000',
    'TZOFFSETFROM:-0500',
    'TZOFFSETTO:-0600',
    'TZNAME:CST',
    'END:STANDARD',
    'END:VTIMEZONE',
    ...e.days.flatMap((d, i) => [
      'BEGIN:VEVENT',
      `UID:${(e.slug || 'card-show').replace(/[^a-z0-9-]/gi, '')}-${d.date}-${i}@tcghunt.mx`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;TZID=America/Mexico_City:${stamp(d.date, d.opensAt)}`,
      `DTEND;TZID=America/Mexico_City:${stamp(d.date, d.closesAt || '23:59')}`,
      `SUMMARY:${esc(e.days.length > 1 ? `${e.name} · día ${i + 1}` : e.name)}`,
      ...(where ? [`LOCATION:${esc(where)}`] : []),
      'URL:https://tcghunt.mx/card-show',
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}
