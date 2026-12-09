import { describe, expect, it } from 'vitest';
import { parseCardShowPage } from '@/lib/api/card-show-page';
import { RAW_ON_SALE_SOON } from '@/lib/api/card-show-page.fixtures';
import { buildEventIcs } from './ics-event';

describe('buildEventIcs', () => {
  it('una VEVENT por día, en hora de CDMX, con CRLF y sede', () => {
    const e = parseCardShowPage(RAW_ON_SALE_SOON).event!;
    const ics = buildEventIcs(e, new Date('2027-01-20T12:00:00Z'));
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain('BEGIN:VTIMEZONE\r\nTZID:America/Mexico_City');
    expect(ics).toContain('TZOFFSETTO:-0600');
    expect(ics.indexOf('END:VTIMEZONE')).toBeLessThan(ics.indexOf('BEGIN:VEVENT'));
    expect(ics).toContain('DTSTART;TZID=America/Mexico_City:20270213T100000');
    expect(ics).toContain('DTEND;TZID=America/Mexico_City:20270214T190000');
    expect(ics).toContain('SUMMARY:Card Show Vol. 2 · día 1');
    expect(ics).toContain('LOCATION:Expo Reforma\\, Salón B\\, Av. Morelos 67\\, Juárez\\, CDMX');
    expect(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  });
});
