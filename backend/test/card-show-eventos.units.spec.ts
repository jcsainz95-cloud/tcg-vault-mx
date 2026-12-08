/** §CARDSHOW-EVENTOS entrega 1 — funciones puras: etapas, resultado, seguimiento, normalización y zona horaria. */
import { computeStage, isCurrentEvent } from '../src/modules/card-show/eventos/event-stage.util';
import { buildResult, ZERO_INPUTS } from '../src/modules/card-show/eventos/event-result.util';
import { computeFollowUp, maskEmail, nameNormOf, normText } from '../src/modules/card-show/eventos/contact.util';
import { isRealIsoDay, todayInTz, zonedInstant } from '../src/modules/card-show/eventos/event-time.util';

const TZ = 'America/Mexico_City';
const d = (s: string) => new Date(s);
const ev = (o: Partial<Parameters<typeof computeStage>[0]> = {}) => ({ cancelledAt: null, announceAt: d('2031-01-01T00:00:00Z'), salesOpenAt: d('2031-02-01T00:00:00Z'), salesCloseAt: d('2031-03-01T00:00:00Z'), timezone: TZ, ...o });
const days = [{ date: d('2031-03-10T00:00:00Z'), opensAt: '10:00', closesAt: '20:00' }];
const start = Date.parse('2031-03-10T16:00:00Z'); // 10:00 CDMX (UTC-6)
const end = Date.parse('2031-03-11T02:00:00Z'); // 20:00 CDMX

describe('zona horaria', () => {
  it('HH:mm locales ⇒ instante UTC; hoy en la zona del evento', () => {
    expect(zonedInstant('2031-03-10', '10:00', TZ)).toBe(start);
    expect(todayInTz(Date.parse('2031-03-11T05:59:00Z'), TZ)).toBe('2031-03-10');
    expect(todayInTz(Date.parse('2031-03-11T06:00:00Z'), TZ)).toBe('2031-03-11');
    expect(isRealIsoDay('2026-02-31')).toBe(false);
    expect(isRealIsoDay('2026-02-28')).toBe(true);
  });
});

describe('computeStage — cada borde', () => {
  const st = (now: number, over = {}, sales = true) => computeStage(ev(over), days, now, sales);
  it('draft / scheduled / announced / on_sale / live / ended / cancelled', () => {
    expect(st(0, { announceAt: null })).toBe('draft');
    expect(st(Date.parse('2030-12-31T23:59:59.999Z'))).toBe('scheduled');
    expect(st(Date.parse('2031-01-01T00:00:00Z'))).toBe('announced');
    expect(st(Date.parse('2031-02-01T00:00:00Z'))).toBe('on_sale');
    expect(st(Date.parse('2031-02-01T00:00:00Z'), {}, false)).toBe('announced');
    expect(st(Date.parse('2031-02-28T23:59:59.999Z'))).toBe('on_sale');
    expect(st(Date.parse('2031-03-01T00:00:00Z'))).toBe('announced');
    expect(st(start - 1)).toBe('announced');
    expect(st(start)).toBe('live');
    expect(st(end)).toBe('live');
    expect(st(end + 1)).toBe('ended');
    expect(st(start, { cancelledAt: d('2031-01-05T00:00:00Z') })).toBe('cancelled');
  });
  it('evento vigente: no legado, no cancelado, announceAt ≤ ahora ≤ fin', () => {
    expect(isCurrentEvent(ev(), days, Date.parse('2031-01-01T00:00:00Z'))).toBe(true);
    expect(isCurrentEvent(ev(), days, end)).toBe(true);
    expect(isCurrentEvent(ev(), days, end + 1)).toBe(false);
    expect(isCurrentEvent(ev({ isLegacy: true }), days, start)).toBe(false);
    expect(isCurrentEvent(ev({ cancelledAt: d('2031-01-02T00:00:00Z') }), days, start)).toBe(false);
  });
});

describe('buildResult (§7)', () => {
  it('fórmula entera y keepPer100', () => {
    const r = buildResult({ ...ZERO_INPUTS, tablesCents: 100_000, sponsorshipsCents: 300_000, expensesCents: 40_000, plannedUnpaidCents: 70_000 });
    expect(r).toMatchObject({ incomeCents: 400_000, resultCents: 360_000, keepPer100: 90, plannedUnpaidCents: 70_000 });
  });
  it('sin ingresos keepPer100 es null; faltante e ingresos de tarjeta/efectivo; comisión resta', () => {
    expect(buildResult(ZERO_INPUTS).keepPer100).toBeNull();
    const r = buildResult({ ...ZERO_INPUTS, ticketsCardCents: 100_000, ticketsCashCents: 50_000, shortfallCents: 20_000, cardFeeCents: 5_000 });
    expect(r).toMatchObject({ incomeCents: 130_000, resultCents: 125_000, keepPer100: 96 });
  });
});

describe('seguimiento derivado (§2.2)', () => {
  const n = (followUpOn: string | null, at: string) => ({ followUpOn: followUpOn ? d(`${followUpOn}T00:00:00Z`) : null, createdAt: d(at) });
  it('none / contacted / closed y due solo con la ÚLTIMA nota', () => {
    expect(computeFollowUp([], false, '2031-01-01')).toMatchObject({ state: 'none', due: false });
    const notes = [n('2020-01-01', '2030-01-01T00:00:00Z'), n('2999-01-01', '2030-01-02T00:00:00Z')];
    expect(computeFollowUp(notes, false, '2031-01-01')).toMatchObject({ state: 'contacted', due: false });
    expect(computeFollowUp([n('2031-01-01', '2030-01-01T00:00:00Z')], false, '2031-01-01')).toMatchObject({ due: true });
    expect(computeFollowUp([n('2020-01-01', '2030-01-01T00:00:00Z')], true, '2031-01-01')).toMatchObject({ state: 'closed', due: false });
  });
});

describe('normalización', () => {
  it('sin acentos ni mayúsculas', () => {
    expect(normText('Kōbō')).toBe('kobo');
    expect(nameNormOf('José', 'López')).toBe('jose lopez');
    expect(maskEmail('juan@gmail.com')).toBe('j***@g***.com');
  });
});
