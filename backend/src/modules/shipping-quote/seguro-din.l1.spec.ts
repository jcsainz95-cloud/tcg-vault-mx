/**
 * seguro-din.l1.spec.ts — §SEGURO-DIN L1 (docs/API_CONTRACT_SEGURO_DINAMICO.md): SD-1, SD-2, SD-4, SD-5, SD-6, SD-7, SD-12, SD-13,
 * SD-15, SD-19, SD-20 (forma/validadores/nombres), SD-3. Todo con dobles: ⛔ cero red, ⛔ cero compras.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Logger } from '@nestjs/common';
import {
  insuranceAnchorsOf,
  insuranceBackupCostFor,
  insuranceCoverageFor,
  insuranceCoverageForSettings,
  insuranceDeclaredFor,
  InsuranceSettings,
} from '../shipments/insurance';
import { SETTING_DEFAULTS, SETTING_DTO_MAP, SETTING_VALIDATORS, SettingKey, SettingKeyType } from '../settings/settings.constants';
import { SettingsService } from '../settings/settings.service';
import { DEFAULT_SHIPPING_INSURANCE_CURVE_AUTO, DEFAULT_SHIPPING_INSURANCE_TIERS, sameInsuranceCurve } from '../settings/shipping-dials';
import { MTY_ENVELOPE } from './fixtures';
import { MemoryShipQuoteCache } from './ship-quote-cache';
import { MemoryShipQuoteControl } from './ship-quote-control';
import { ShipCartInput, ShipDials, shipProfileOf } from './ship-profile';
import { ShippingQuoteService } from './shipping-quote.service';

const RULE = { stepCents: 50_000, floorCents: 50_000, capCents: 1_000_000 };
const DIAL = { sealedWeightsG: {}, envelopeMaxCards: 60, insuranceCoverages: [250000, 1000000] };
const settingsFor = (over: Partial<InsuranceSettings> = {}): InsuranceSettings => ({
  mode: 'dynamic',
  ...RULE,
  tiers: DEFAULT_SHIPPING_INSURANCE_TIERS,
  curve: DEFAULT_SHIPPING_INSURANCE_CURVE_AUTO,
  ...over,
});

describe('SD-1 / SD-2 — la regla D (insuranceDeclaredFor)', () => {
  it.each([
    [30_000, 50_000],
    [80_000, 100_000],
    [240_000, 250_000],
    [250_000, 250_000],
    [260_000, 300_000],
    [1_000_000, 1_000_000],
  ])('SD-1: %i ⇒ D %i', (v, d) => expect(insuranceDeclaredFor(v, RULE)).toBe(d));

  it('SD-1: 1,000,001 ⇒ null (sin cobertura ⇒ 409)', () => expect(insuranceDeclaredFor(1_000_001, RULE)).toBeNull());

  it('SD-2: propiedad — D ≥ valor y D es múltiplo del paso (o el piso) con 20,000 valores aleatorios y ajustes aleatorios', () => {
    for (let i = 0; i < 20_000; i++) {
      const step = (100 + Math.floor(Math.random() * 901)) * 100; // 10,000..100,000 múltiplo de 100
      const floor = 100 + Math.floor(Math.random() * 100_000);
      const cap = floor + Math.floor(Math.random() * 5_000_000);
      const v = 1 + Math.floor(Math.random() * 6_000_000);
      const d = insuranceDeclaredFor(v, { stepCents: step, floorCents: floor, capCents: cap });
      if (d === null) {
        expect(Math.max(floor, Math.ceil(v / step) * step)).toBeGreaterThan(cap);
      } else {
        expect(d).toBeGreaterThanOrEqual(v);
        expect(d === floor || d % step === 0).toBe(true);
        expect(d).toBeLessThanOrEqual(Math.max(floor, v + step - 1));
      }
    }
  });
});

describe('§2.2 — respaldo «por arriba»', () => {
  const anchors = insuranceAnchorsOf(DEFAULT_SHIPPING_INSURANCE_CURVE_AUTO, DEFAULT_SHIPPING_INSURANCE_TIERS);
  it('el menor ancla con cobertura ≥ D (nunca por debajo); la tabla gana en la misma cobertura', () => {
    expect(insuranceBackupCostFor(300_000, anchors)).toBe(3000);
    expect(insuranceBackupCostFor(150_000, anchors)).toBe(2000); // 150,000 no medido ⇒ el ancla de 200,000
    const withTable = insuranceAnchorsOf(DEFAULT_SHIPPING_INSURANCE_CURVE_AUTO, [{ coverageCents: 300_000, costCents: 9999, measuredAt: '2026-12-20' }]);
    expect(insuranceBackupCostFor(300_000, withTable)).toBe(9999);
  });
  it('sobre la última ancla: proporcional sobre ella, nunca 0', () => {
    expect(insuranceBackupCostFor(1_100_000, anchors)).toBe(Math.ceil((1_100_000 * 17_000) / 1_000_000));
    expect(insuranceBackupCostFor(1_000_001, anchors)).toBeGreaterThan(0);
  });
});

describe('semilla de la curva = §3 del contrato (SD-20, sin captura a mano)', () => {
  it('19 puntos, exactamente los del contrato', () => {
    const md = readFileSync(join(__dirname, '..', '..', '..', '..', 'docs', 'API_CONTRACT_SEGURO_DINAMICO.md'), 'utf8');
    const line = md.split('\n').find((l) => l.startsWith('**Semilla L1**')) as string;
    const pts = [...line.matchAll(/(\d[\d,]*)→(\d[\d,]*)/g)].map((m) => [Number(m[1].replace(/,/g, '')), Number(m[2].replace(/,/g, ''))]);
    expect(pts).toHaveLength(19);
    expect(DEFAULT_SHIPPING_INSURANCE_CURVE_AUTO.map((p) => [p.coverageCents, p.costCents])).toEqual(pts);
    expect(new Set(DEFAULT_SHIPPING_INSURANCE_CURVE_AUTO.map((p) => p.measuredAt))).toEqual(new Set(['2026-12-20']));
  });
});

describe('SD-20 — ajustes: nombres fijos (frontend), defectos, rangos, curva solo lectura', () => {
  const NAMES: Record<string, string> = {
    shippingInsuranceMode: 'shipping_insurance_mode',
    shippingInsuranceStepCents: 'shipping_insurance_step_cents',
    shippingInsuranceFloorCents: 'shipping_insurance_floor_cents',
    shippingInsuranceCapCents: 'shipping_insurance_cap_cents',
    shippingInsuranceCurveAuto: 'shipping_insurance_curve_auto',
  };
  it('los cinco nombres DTO → clave están en la respuesta de ajustes (junto a shippingInsuranceTiers)', () => {
    for (const [dto, key] of Object.entries(NAMES)) expect(SETTING_DTO_MAP[dto]).toBe(key);
    expect(SETTING_DTO_MAP.shippingInsuranceTiers).toBe('shipping_insurance_tiers');
  });
  it('getAllDto los devuelve con sus defectos', async () => {
    const svc = new SettingsService({ configSetting: { findUnique: async () => null } } as never);
    const dto = await svc.getAllDto();
    expect(dto).toMatchObject({ shippingInsuranceMode: 'dynamic', shippingInsuranceStepCents: 50_000, shippingInsuranceFloorCents: 50_000, shippingInsuranceCapCents: 1_000_000 });
    expect(dto.shippingInsuranceCurveAuto).toHaveLength(19);
    expect(dto.shippingInsuranceTiers).toEqual(DEFAULT_SHIPPING_INSURANCE_TIERS);
  });
  const v = (k: string, x: unknown) => SETTING_VALIDATORS[k as SettingKeyType]?.(x) ?? null;
  it('rangos', () => {
    expect(v(SettingKey.SHIPPING_INSURANCE_MODE, 'dynamic')).toBeNull();
    expect(v(SettingKey.SHIPPING_INSURANCE_MODE, 'tiers')).toBeNull();
    for (const bad of ['auto', '', null, 1]) expect(v(SettingKey.SHIPPING_INSURANCE_MODE, bad)).not.toBeNull();
    for (const ok of [10_000, 50_000, 100_000, 12_300]) expect(v(SettingKey.SHIPPING_INSURANCE_STEP_CENTS, ok)).toBeNull();
    for (const bad of [9_900, 100_100, 50_050, 50_000.5, '50000']) expect(v(SettingKey.SHIPPING_INSURANCE_STEP_CENTS, bad)).not.toBeNull();
    for (const ok of [100, 50_000]) expect(v(SettingKey.SHIPPING_INSURANCE_FLOOR_CENTS, ok)).toBeNull();
    for (const bad of [99, 0, -1, 1.5]) expect(v(SettingKey.SHIPPING_INSURANCE_FLOOR_CENTS, bad)).not.toBeNull();
    expect(v(SettingKey.SHIPPING_INSURANCE_CAP_CENTS, 1_000_000)).toBeNull();
    expect(v(SettingKey.SHIPPING_INSURANCE_CAP_CENTS, 99)).not.toBeNull();
  });
  it('el PUT que trae la curva automática se rechaza (422); los demás pasan la validación por clave', () => {
    const svc = new SettingsService({} as never);
    expect(() => svc.validatePayload({ shippingInsuranceCurveAuto: DEFAULT_SHIPPING_INSURANCE_CURVE_AUTO })).toThrow();
    expect(() => svc.validatePayload({ shippingInsuranceCurveAuto: [] })).toThrow();
    expect(svc.validatePayload({ shippingInsuranceMode: 'tiers', shippingInsuranceStepCents: 20_000 })).toHaveLength(2);
  });
});

describe('SD-20 — sameInsuranceCurve (PS-161: la curva igual a la vigente se ignora; la distinta, no)', () => {
  const cur = DEFAULT_SHIPPING_INSURANCE_CURVE_AUTO;
  const clone = () => cur.map((p) => ({ ...p }));
  it('igual y reordenada ⇒ true', () => {
    expect(sameInsuranceCurve(clone(), cur)).toBe(true);
    expect(sameInsuranceCurve(clone().reverse(), cur)).toBe(true);
  });
  it('un punto de más o de menos, un campo cambiado o extra, o no arreglo ⇒ false', () => {
    expect(sameInsuranceCurve(clone().slice(1), cur)).toBe(false);
    expect(sameInsuranceCurve([...clone(), { coverageCents: 1_050_000, costCents: 1, measuredAt: '2026-12-20' }], cur)).toBe(false);
    for (const f of ['coverageCents', 'costCents'] as const) {
      const c = clone();
      c[3] = { ...c[3], [f]: c[3][f] + 1 };
      expect(sameInsuranceCurve(c, cur)).toBe(false);
    }
    const d = clone();
    d[0] = { ...d[0], measuredAt: '2026-12-21' };
    expect(sameInsuranceCurve(d, cur)).toBe(false);
    expect(sameInsuranceCurve(clone().map((p) => ({ ...p, extra: 1 })), cur)).toBe(false);
    for (const bad of [null, undefined, {}, 'x', 5, []]) expect(sameInsuranceCurve(bad, cur)).toBe(false);
  });
});

describe('SD-6 / SD-13 / SD-19 — perfil de la cotización del cliente', () => {
  const dyn: ShipDials = { ...DIAL, insuranceRule: { stepCents: 50_000, floorCents: 50_000 } };
  const two = (valueCents: number): ShipCartInput => ({ cards: 0, sealedSubtypes: [], accessoryGrams: [3000, 3000], valueCents });
  it('SD-6: dos cajas ⇒ D por caja con ceil(total/2); el piso aplica por caja', () => {
    const p = shipProfileOf(two(520_001), dyn);
    expect(p.boxes).toBe(2);
    expect(p.perBoxCoverageCents).toBe(300_000); // ceil(520001/2)=260001 ⇒ 300,000
    expect(shipProfileOf(two(40_000), dyn).perBoxCoverageCents).toBe(50_000); // 20,000 ⇒ piso
  });
  it('SD-3: 250,001 ⇒ D 300,000 (antes 1,000,000); sobre: una caja', () => {
    expect(shipProfileOf({ cards: 3, sealedSubtypes: [], accessoryGrams: [], valueCents: 250_001 }, dyn)).toMatchObject({ boxes: 1, perBoxCoverageCents: 300_000 });
    expect(shipProfileOf({ cards: 3, sealedSubtypes: [], accessoryGrams: [], valueCents: 250_001 }, DIAL).perBoxCoverageCents).toBe(1_000_000);
  });
  it('SD-2/SD-12: D ≥ valor también sobre el tope (estimado: nunca recortado)', () => {
    expect(shipProfileOf({ cards: 3, sealedSubtypes: [], accessoryGrams: [], valueCents: 1_100_000 }, dyn).perBoxCoverageCents).toBe(1_100_000);
  });
});

describe('SD-19 — modo tiers = la regla de hoy, exacta', () => {
  it('insuranceCoverageForSettings(tiers) ≡ insuranceCoverageFor para valores aleatorios', () => {
    for (let i = 0; i < 2000; i++) {
      const v = 1 + Math.floor(Math.random() * 1_200_000);
      expect(insuranceCoverageForSettings(v, settingsFor({ mode: 'tiers' }))).toEqual(insuranceCoverageFor(v, DEFAULT_SHIPPING_INSURANCE_TIERS));
    }
  });
  it('dynamic: 250,001 ⇒ D 300,000 costo 3000; 1,000,001 ⇒ null', () => {
    expect(insuranceCoverageForSettings(250_001, settingsFor())).toEqual({ coverageCents: 300_000, costCents: 3000 });
    expect(insuranceCoverageForSettings(1_000_001, settingsFor())).toBeNull();
    expect(insuranceCoverageForSettings(50_000, settingsFor())).toEqual({ coverageCents: 50_000, costCents: 500 }); // SD-3: MX$500 ⇒ MX$5
  });
});

// ── servicio (dobles) ────────────────────────────────────────────────────────────────────────────────────────────
const TEST_KEY = randomBytes(32);
const pii = {
  domainHmac: (d: string, v: string) => createHmac('sha256', TEST_KEY).update(d + v).digest('hex'),
  constantTimeEquals: (a?: string | null, b?: string | null) => !!a && !!b && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b)),
};
const ZONE = [{ prefix2: '64', profileKey: 'envelope:1', serviceCode: 'standard_overnight', costCents: 15000, samples: 2 }];
const cart = (valueCents: number): ShipCartInput => ({ cards: 3, sealedSubtypes: [], accessoryGrams: [], valueCents });
function build(over: { settings?: Record<string, unknown>; quote?: jest.Mock } = {}) {
  const pinned: Record<string, unknown> = { ...over.settings };
  const settings = {
    get: jest.fn(async (k: string) => (k in pinned ? pinned[k] : k === 'skydropx_origin_address_template_id' ? 'tpl-1' : (SETTING_DEFAULTS as Record<string, unknown>)[k])),
    getNumber: jest.fn(async (k: string) => Number(k in pinned ? pinned[k] : (SETTING_DEFAULTS as Record<string, unknown>)[k])),
  };
  const prisma = { shippingZoneRate: { findMany: jest.fn(async () => ZONE) }, shippingQuoteLog: { createMany: jest.fn(async () => ({ count: 1 })), create: jest.fn() } };
  const postal = { resolvePostalCode: jest.fn(async () => ({ postalCode: '64000', source: 'local', entries: [{ neighborhood: 'Centro', municipality: 'Monterrey', state: 'Nuevo León' }] })) };
  const quote =
    over.quote ?? jest.fn(async () => ({ providerQuotationId: 'q', completed: true, rates: MTY_ENVELOPE, excluded: {}, insuranceEcho: { ok: true }, raw: null }));
  const svc = new ShippingQuoteService(prisma as never, settings as never, pii as never, postal as never, { quote } as never, new MemoryShipQuoteCache(), new MemoryShipQuoteControl());
  return { svc, quote };
}
const echoBad = () => jest.fn(async () => ({ providerQuotationId: 'q', completed: true, rates: MTY_ENVELOPE.map((r) => ({ ...r, insuranceCents: null })), excluded: {}, insuranceEcho: { ok: false, echoedProtected: true, echoedDeclaredValueCents: 250_000 }, raw: null }));

describe('cotización del cliente en modo dynamic (defecto)', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => { warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined); });
  afterEach(() => warn.mockRestore());

  it('SD-4 / SD-7: eco válido ⇒ seguro de la cotización viva; el snapshot congela D y la fuente `quote`', async () => {
    const { svc, quote } = build();
    const dto = await svc.quote({ cp: '64000', cart: cart(250_001), subtotalCents: 250_001 });
    expect((quote.mock.calls[0][0] as { parcel: { coverageCents: number } }).parcel.coverageCents).toBe(300_000);
    const t = svc.verifyToken(dto.quoteId);
    expect(t.ok && t.payload.snap).toMatchObject({ declaredPerBoxCents: 300_000, insuranceSource: 'quote', source: 'live', profile: { perBoxCoverageCents: 300_000 } });
    expect(t.ok && t.payload.snap.costQuotedCents).toBe(14186 + 1500); // seguro de la tarifa (fixture), no el de la curva
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('insurance_echo_mismatch'));
  });

  it('SD-5 / SD-4: eco distinto ⇒ warn insurance_echo_mismatch y costo del respaldo POR ARRIBA (curva), fuente tier_table; D ≥ valor', async () => {
    const { svc } = build({ quote: echoBad() });
    const dto = await svc.quote({ cp: '64000', cart: cart(250_001), subtotalCents: 250_001 });
    const t = svc.verifyToken(dto.quoteId);
    expect(t.ok && t.payload.snap).toMatchObject({ declaredPerBoxCents: 300_000, insuranceSource: 'tier_table' });
    expect(t.ok && t.payload.snap.costQuotedCents).toBe(14186 + 3000);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('insurance_echo_mismatch'));
  });

  it('SD-12: valor sobre el tope ⇒ estimado proporcional sobre la última ancla (nunca 0)', async () => {
    const { svc } = build({ quote: echoBad() });
    const dto = await svc.quote({ cp: '64000', cart: cart(1_100_000), subtotalCents: 100_000 });
    const t = svc.verifyToken(dto.quoteId);
    expect(t.ok && t.payload.snap.declaredPerBoxCents).toBe(1_100_000);
    expect(t.ok && t.payload.snap.costQuotedCents).toBe(14186 + Math.ceil((1_100_000 * 17_000) / 1_000_000));
  });

  it('SD-13: la clave de caché lleva D — distinto D ⇒ cotización nueva; mismo D (otro valor) ⇒ reutiliza', async () => {
    const { svc, quote } = build();
    await svc.quote({ cp: '64000', cart: cart(250_001), subtotalCents: 250_001 }); // D 300,000
    await svc.quote({ cp: '64000', cart: cart(290_000), subtotalCents: 290_000 }); // D 300,000 ⇒ caché
    expect(quote).toHaveBeenCalledTimes(1);
    await svc.quote({ cp: '64000', cart: cart(350_001), subtotalCents: 350_001 }); // D 400,000 ⇒ nueva
    expect(quote).toHaveBeenCalledTimes(2);
    expect((quote.mock.calls[1][0] as { parcel: { coverageCents: number } }).parcel.coverageCents).toBe(400_000);
  });

  it('SD-15: proveedor caído ⇒ checkout con respaldo de tabla + seguro por arriba (curva); sin precio inventado', async () => {
    const { svc } = build({ quote: jest.fn(async () => { throw new Error('down'); }) });
    const dto = await svc.quote({ cp: '64000', cart: cart(250_001), subtotalCents: 250_001 });
    const t = svc.verifyToken(dto.quoteId);
    expect(t.ok && t.payload.snap).toMatchObject({ source: 'table', insuranceSource: 'tier_table', declaredPerBoxCents: 300_000, costQuotedCents: 15000 + 3000 });
  });
});

describe('SD-19 — modo tiers en la cotización del cliente: coberturas y snapshot como hoy', () => {
  it('250,001 ⇒ escalón 1,000,000 y el snapshot NO gana campos nuevos', async () => {
    const { svc, quote } = build({ settings: { shipping_insurance_mode: 'tiers' } });
    const dto = await svc.quote({ cp: '64000', cart: cart(250_001), subtotalCents: 250_001 });
    expect((quote.mock.calls[0][0] as { parcel: { coverageCents: number } }).parcel.coverageCents).toBe(1_000_000);
    const t = svc.verifyToken(dto.quoteId);
    expect(t.ok && Object.keys(t.payload.snap)).not.toContain('declaredPerBoxCents');
    expect(t.ok && Object.keys(t.payload.snap)).not.toContain('insuranceSource');
  });
});
