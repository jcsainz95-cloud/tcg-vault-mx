/**
 * §CARDSHOW-BOLETOS enmienda 4-bis (CSB-29): el espejo del panel da el mismo motivo que el servidor. Primera edición
 * cancelada ⇒ `noEdition` antes y después de abrir, con o sin último día guardado.
 */
import { describe, expect, it } from 'vitest';
import type { CsPassSeason } from '@/lib/api/card-show-pass';
import { passSaleStatus } from './sale-status';

const season = (over: Partial<CsPassSeason> = {}) =>
  ({
    year: 2027, saved: true, priceCents: 15000, capacity: 200, sold: 0, reserved: 0, onlineSalesEnabled: true,
    salesOpenAt: '2027-01-15T06:00:00Z', lastSaleDay: '2027-04-18',
    editions: [{ dates: ['2027-04-17'], venueName: null, cancelled: true }],
    ...over,
  }) as unknown as CsPassSeason;

describe('passSaleStatus con la primera edición cancelada', () => {
  it.each([
    ['antes de abrir', '2027-01-10T12:00:00Z'],
    ['ya abierta', '2027-02-01T12:00:00Z'],
    ['pasado el último día', '2027-05-01T12:00:00Z'],
  ])('%s ⇒ noEdition', (_n, now) => {
    expect(passSaleStatus(season(), new Date(now))).toMatchObject({ selling: false, reason: 'noEdition' });
  });
});
