/**
 * §CARDSHOW-BOLETOS E2a (CSB-32): apertura propuesta del evento = la mayor entre el 15-ene-2027 y hoy.
 */
import { describe, expect, it } from 'vitest';
import type { CsEvent } from '@/lib/api/card-show-events';
import { proposedSalesWindow } from './sale-status';

const EVENT = {
  isLegacy: false, salesOpenAt: null, salesCloseAt: null,
  days: [{ date: '2027-08-07', opensAt: '10:00', closesAt: '19:00' }],
} as unknown as CsEvent;

describe('proposedSalesWindow', () => {
  it('el 1-jul-2027 propone ese día', () => {
    expect(proposedSalesWindow(EVENT, new Date('2027-07-01T12:00:00Z')).open).toBe('2027-07-01T00:00');
  });
  it('el 10-ene-2027 propone el 15', () => {
    expect(proposedSalesWindow(EVENT, new Date('2027-01-10T12:00:00Z')).open).toBe('2027-01-15T00:00');
  });
  it('«hoy» es el de la zona del evento, no el de UTC', () => {
    expect(proposedSalesWindow(EVENT, new Date('2027-07-02T03:00:00Z')).open).toBe('2027-07-01T00:00');
  });
  it('si hoy ya pasó el fin del evento, no propone apertura', () => {
    expect(proposedSalesWindow(EVENT, new Date('2027-09-01T12:00:00Z')).open).toBeUndefined();
  });
});
