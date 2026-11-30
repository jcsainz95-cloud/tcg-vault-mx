/**
 * buylist-persona.spec.ts — §BUYLIST-PERSONA, partes puras (el comportamiento contra la base vive en `integration/buylist-persona.e2e-spec.ts`).
 */
import { guideClockRunning, guideClockRunningWhere, personaCloseDueWhere, personaDueAtOf } from '../src/modules/buylist/guide-clock';
import { PERSONA_ABSORB_GUIDE_COST, personaPayoutOf } from '../src/modules/buylist/buylist-persona';
import { sellRequestPersonaClosedTemplate, sellRequestPersonaMarkedTemplate } from '../src/modules/buylist/buylist-persona-mail.templates';
import { SETTING_DEFAULTS, SETTING_DTO_MAP, SETTING_VALIDATORS, SettingKey } from '../src/modules/settings/settings.constants';

const DAY = 86_400_000;
const T = new Date('2026-09-11T18:00:00.000Z');
const sr = (over: Record<string, unknown> = {}) => ({
  status: 'aceptada' as const,
  closedAt: null,
  guideSentAt: null,
  shipmentTrackingNumber: null,
  sellerShippedDeclaredAt: null,
  shipmentConfirmedAt: null,
  inboundGuideClockStartedAt: null,
  acceptedAt: new Date(T.getTime() - 8 * DAY),
  ...over,
});

describe('reloj de guía vs. entrega en persona', () => {
  it('una `in_person` NO corre el reloj de guía (JS y Prisma), una `ship` sí', () => {
    expect(guideClockRunning(sr(), null)).toBe(true);
    expect(guideClockRunning(sr({ deliveryMode: 'ship' }), null)).toBe(true);
    expect(guideClockRunning(sr({ deliveryMode: 'in_person' }), null)).toBe(false);
    expect(guideClockRunningWhere()).toMatchObject({ deliveryMode: 'ship' });
  });

  it('plazo propio: corre desde el ÚLTIMO entre aceptación y marca; sin ancla, cerrada o no marcada ⇒ null', () => {
    const marked = new Date(T.getTime() - 3 * DAY);
    const base = { status: 'aceptada' as const, closedAt: null, deliveryMode: 'in_person' as const, acceptedAt: new Date(T.getTime() - 8 * DAY), personaMarkedAt: marked };
    expect(personaDueAtOf(base, 7)).toEqual(new Date(marked.getTime() + 7 * DAY));
    expect(personaDueAtOf({ ...base, personaMarkedAt: new Date(T.getTime() - 10 * DAY) }, 7)).toEqual(new Date(T.getTime() - 8 * DAY + 7 * DAY));
    expect(personaDueAtOf({ ...base, deliveryMode: 'ship' as never }, 7)).toBeNull();
    expect(personaDueAtOf({ ...base, personaMarkedAt: null }, 7)).toBeNull();
    expect(personaDueAtOf({ ...base, closedAt: T }, 7)).toBeNull();
    expect(personaDueAtOf({ ...base, status: 'ofertada' as never }, 7)).toBeNull();
  });

  it('el predicado del barrido pide AMBAS anclas ≤ corte (⇔ el último ≤ corte) y `in_person`', () => {
    const w = personaCloseDueWhere(T, 7) as Record<string, unknown>;
    const cutoff = new Date(T.getTime() - 7 * DAY);
    expect(w).toMatchObject({ status: 'aceptada', closedAt: null, deliveryMode: 'in_person', acceptedAt: { not: null, lte: cutoff }, personaMarkedAt: { not: null, lte: cutoff } });
  });
});

describe('neto en persona (centavos enteros)', () => {
  it.each([
    [150000, 18000],
    [20000, 18000],
    [10000, 18000],
    [18000, 18000],
  ])('Q1 A (default): bruto %i con envío congelado %i ⇒ envío 0, neto = bruto, también con guía comprada', (gross, fee) => {
    expect(PERSONA_ABSORB_GUIDE_COST).toBe(true);
    for (const hadPurchasedGuide of [false, true]) {
      const p = personaPayoutOf({ offerGrossCents: gross }, { originalShippingFeeCents: fee, hadPurchasedGuide });
      expect(p).toEqual({ grossCents: gross, shippingFeeCents: 0, netCents: gross });
      expect(Number.isInteger(p.netCents)).toBe(true);
    }
  });

  it('Q1 B (`absorbGuideCost=false`): con guía comprada se conserva la tarifa congelada; sin guía, bruto íntegro; nunca negativo', () => {
    const b = { absorbGuideCost: false, originalShippingFeeCents: 18000 };
    expect(personaPayoutOf({ offerGrossCents: 150000 }, { ...b, hadPurchasedGuide: true })).toEqual({ grossCents: 150000, shippingFeeCents: 18000, netCents: 132000 });
    expect(personaPayoutOf({ offerGrossCents: 10000 }, { ...b, hadPurchasedGuide: true }).netCents).toBe(0);
    expect(personaPayoutOf({ offerGrossCents: 150000 }, { ...b, hadPurchasedGuide: false })).toEqual({ grossCents: 150000, shippingFeeCents: 0, netCents: 150000 });
  });
});

describe('dial `buylist_persona_deadline_days` (Q2)', () => {
  it('default 7, rango entero 3..30, nombre del DTO', () => {
    expect(SETTING_DEFAULTS[SettingKey.BUYLIST_PERSONA_DEADLINE_DAYS]).toBe(7);
    expect(SETTING_DTO_MAP.buylistPersonaDeadlineDays).toBe('buylist_persona_deadline_days');
    const v = SETTING_VALIDATORS[SettingKey.BUYLIST_PERSONA_DEADLINE_DAYS]!;
    for (const ok of [3, 7, 14, 30]) expect(v(ok)).toBeNull();
    for (const bad of [2, 31, 7.5, '7', null]) expect(v(bad)).not.toBeNull();
  });
});

describe('correos de la entrega en persona', () => {
  const params = { folio: 'F-123', netCents: 150000, deadlineDays: 7, guideCancelled: true, portalUrl: 'https://x.test/p' };
  it.each(['es', 'en'] as const)('%s: folio, monto, plazo; sin «imprimir/print», sin dirección ni punto de entrega', (locale) => {
    const m = sellRequestPersonaMarkedTemplate(params, 'Ana', locale);
    const closed = sellRequestPersonaClosedTemplate({ folio: 'F-123', deadlineDays: 7 }, 'Ana', locale);
    for (const msg of [m, closed]) {
      for (const part of [msg.text, msg.html, msg.subject]) {
        expect(part).not.toMatch(/imprimir|print/i);
        expect(part).not.toMatch(/calle|street|domicilio|address/i);
      }
      expect(msg.text).toContain('F-123');
      expect(msg.text).toMatch(/\b7\b/);
    }
    expect(m.text).toContain('1,500.00');
    expect(m.text).toMatch(locale === 'es' ? /guía anterior quedó cancelada/ : /previous label was cancelled/);
    expect(sellRequestPersonaMarkedTemplate({ ...params, guideCancelled: false }, 'Ana', locale).text).not.toMatch(/cancelada|cancelled/);
  });
});
