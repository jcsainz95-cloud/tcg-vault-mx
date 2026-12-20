/**
 * seguro-din-l1.e2e-spec.ts — 💰 §SEGURO-DIN L1 (docs/API_CONTRACT_SEGURO_DINAMICO.md) contra Postgres REAL y la app completa por HTTP,
 * con el proveedor DOBLE (⛔ nunca la red, ⛔ nunca una compra). Cubre en la guía: SD-3/SD-4 (costo de la cotización viva), SD-5 (eco
 * distinto ⇒ respaldo por arriba), SD-12 (409 con el tope), SD-14 (reutilización por D), SD-19 (reversión `tiers`), SD-20 (ajustes:
 * roles, rangos, curva solo lectura, auditoría).
 */
import { E2EHarness } from './helpers/e2e-app';
import { R, ShipPrepDb } from './helpers/ship-prep-db';
import { createLabelWorld, dial, errCode, providerOn, ready, restoreDials } from './helpers/label-db';
import { FakeShippingProvider } from '../../src/modules/shipping-provider/fake-shipping-provider';
import { ManualLabelClock } from '../../src/modules/shipments/label-clock';
import { QuoteInput } from '../../src/modules/shipping-provider/shipping-provider.port';

import { Logger } from '@nestjs/common';

const RUN = `sdl1${Date.now().toString(36)}`;

describe('💰 §SEGURO-DIN L1 — la guía sigue el valor real', () => {
  let h: E2EHarness;
  let db: ShipPrepDb;
  let fake: FakeShippingProvider;
  let clock: ManualLabelClock;
  let warn: jest.SpyInstance;

  const quote = (id: string, json: unknown = {}, token = db.opToken): Promise<R> => {
    clock.advance(1);
    return h.api('POST', `/admin/shipments/${id}/quote`, { token, json });
  };
  const quoteCalls = () => fake.callsOf('quote').length;
  const lastQuoteInput = () => fake.callsOf('quote').slice(-1)[0].input as QuoteInput;
  const readyDirect = async (prices: readonly number[]) => {
    const d = await db.mkDirect({ prices });
    await ready(db, d.shipment.id);
    return d;
  };

  beforeAll(async () => {
    ({ h, db, fake, clock } = await createLabelWorld(RUN));
    await providerOn(h);
  });
  afterAll(async () => {
    await restoreDials(h);
    await db.cleanup();
    await h?.close();
  });
  beforeEach(() => {
    fake.calls.length = 0;
    fake.reuseQuotations = false;
    fake.forgetQuotations();
    clock.set(new Date());
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  it('SD-3/SD-4: MX$300 ⇒ D = MX$500 (piso), el doble recibe 50,000 y el costo es el de la cotización viva (fuente `quote`)', async () => {
    const d = await readyDirect([20000, 10000]);
    const r = await quote(d.shipment.id);
    expect(r.status).toBe(200);
    expect(lastQuoteInput().parcel.coverageCents).toBe(50000);
    expect(r.body.insurance).toMatchObject({ insuredValueCents: 30000, coverageCents: 50000 });
    expect(r.body.rates.every((x: any) => x.insuranceSource === 'quote')).toBe(true);
    const rec = r.body.rates[0];
    expect(r.body.insurance.costCents).toBe(rec.breakdown.insuranceCents);
    const row = await h.prisma.shipmentQuote.findFirstOrThrow({ where: { shipmentRequestId: d.shipment.id } });
    expect(row.declaredValueCents).toBe(50000); // D en la fila (SD-7: no se recalcula)
    expect(row.insuredValueCents).toBe(30000);
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('insurance_echo_mismatch'));
  });

  it('SD-3: MX$2,500.01 ⇒ D = MX$3,000 (antes MX$10,000); exacto MX$2,500 ⇒ D 250,000; 260,000 ⇒ 300,000', async () => {
    const a = await readyDirect([250000]);
    await quote(a.shipment.id);
    expect(lastQuoteInput().parcel.coverageCents).toBe(250000);
    const b = await readyDirect([250001]);
    const rb = await quote(b.shipment.id);
    expect(lastQuoteInput().parcel.coverageCents).toBe(300000);
    expect(rb.body.insurance).toMatchObject({ insuredValueCents: 250001, coverageCents: 300000 });
  });

  it('SD-12: D > tope ⇒ 409 {missing:[insurance_tier], insuredValueCents, maxCoverageCents:cap} y CERO llamadas', async () => {
    const d = await readyDirect([600000, 400001]);
    const r = await quote(d.shipment.id);
    expect(errCode(r)).toBe('409:SHIPPING_PROVIDER_NOT_CONFIGURED');
    expect(r.body.error.details).toEqual({ missing: ['insurance_tier'], insuredValueCents: 1000001, maxCoverageCents: 1000000 });
    expect(quoteCalls()).toBe(0);
  });

  it('SD-5/SD-4: eco distinto (el proveedor reutiliza la cotización) ⇒ warn insurance_echo_mismatch y respaldo POR ARRIBA con la curva (`tier_table`)', async () => {
    fake.reuseQuotations = true;
    const a = await readyDirect([1000]); // D 50,000
    const ra = await quote(a.shipment.id);
    expect(ra.body.rates.every((x: any) => x.insuranceSource === 'quote')).toBe(true);
    const b = await readyDirect([260000]); // D 300,000, misma ruta y medidas ⇒ MISMO id con el seguro de la primera
    const rb = await quote(b.shipment.id);
    expect(rb.body.providerQuotationId).toBe(ra.body.providerQuotationId);
    expect(rb.body.insurance.coverageCents).toBe(300000);
    expect(rb.body.rates.every((x: any) => x.insuranceSource === 'tier_table' && x.breakdown.insuranceCents === 3000)).toBe(true);
    expect(rb.body.insurance.costCents).toBe(3000);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('insurance_echo_mismatch'));
  });

  it('SD-14: mismos (paquete, D, dirección) ⇒ reutiliza con CERO llamadas; otro D ⇒ cotización nueva (otro envío, otro D)', async () => {
    const d = await readyDirect([20000, 10000]);
    const a = await quote(d.shipment.id);
    const b = await quote(d.shipment.id);
    expect({ reused: b.body.reused, quoteId: b.body.quoteId, calls: quoteCalls() }).toEqual({ reused: true, quoteId: a.body.quoteId, calls: 1 });
    // La reutilización se busca por `declaredValueCents` = D (no por el valor): otro D ⇒ llamada nueva.
    const c = await readyDirect([260000]);
    await quote(c.shipment.id);
    expect(quoteCalls()).toBe(2);
  });

  it('SD-19: modo `tiers` ⇒ la regla de hoy (250,001 ⇒ escalón 1,000,000 costo 17,000); volver a `dynamic` es un ajuste, sin despliegue', async () => {
    await dial(h, 'shipping_insurance_mode', 'tiers');
    try {
      const d = await readyDirect([250001]);
      const r = await quote(d.shipment.id);
      expect(lastQuoteInput().parcel.coverageCents).toBe(1000000);
      expect(r.body.insurance).toMatchObject({ insuredValueCents: 250001, coverageCents: 1000000 });
    } finally {
      await dial(h, 'shipping_insurance_mode', 'dynamic');
    }
    const e = await readyDirect([250001]);
    await quote(e.shipment.id);
    expect(lastQuoteInput().parcel.coverageCents).toBe(300000);
  });

  describe('SD-20 — ajustes: solo super_admin, validados, auditados; la curva automática solo se lee', () => {
    const put = (json: unknown, token: string) => h.api('PUT', '/admin/settings', { token, json });
    it('operador ⇒ 403; la respuesta de ajustes trae los cinco nombres con sus defectos', async () => {
      expect((await put({ shippingInsuranceCapCents: 900000 }, db.opToken)).status).toBe(403);
      const g = await h.api('GET', '/admin/settings', { token: db.adminToken });
      expect(g.body).toMatchObject({ shippingInsuranceMode: 'dynamic', shippingInsuranceStepCents: 50000, shippingInsuranceFloorCents: 50000, shippingInsuranceCapCents: 1000000 });
      expect(g.body.shippingInsuranceCurveAuto).toHaveLength(19);
      expect(g.body.shippingInsuranceTiers).toHaveLength(2);
    });
    it('rangos (422) y curva automática rechazada (422); cap < floor ⇒ 422; nada se escribe', async () => {
      for (const bad of [{ shippingInsuranceStepCents: 50050 }, { shippingInsuranceStepCents: 5000 }, { shippingInsuranceMode: 'auto' }, { shippingInsuranceFloorCents: 99 }, { shippingInsuranceCurveAuto: [] }]) {
        expect((await put(bad, db.adminToken)).status).toBe(422);
      }
      expect((await put({ shippingInsuranceCapCents: 40000 }, db.adminToken)).status).toBe(422); // floor 50,000 > cap
      const g = await h.api('GET', '/admin/settings', { token: db.adminToken });
      expect(g.body).toMatchObject({ shippingInsuranceStepCents: 50000, shippingInsuranceCapCents: 1000000 });
    });
    describe('curva automática (§3, PS-161): igual a la vigente se ignora; distinta ⇒ 422', () => {
      const curveRow = () => h.prisma.configSetting.findUnique({ where: { key: 'shipping_insurance_curve_auto' } });
      const curveAudits = async () =>
        (await h.prisma.auditLog.findMany({ where: { action: 'settings.update', entityType: 'ConfigSetting' } })).filter((a) => JSON.stringify(a.after ?? {}).includes('shippingInsuranceCurveAuto')).length;
      const current = async () => (await h.api('GET', '/admin/settings', { token: db.adminToken })).body.shippingInsuranceCurveAuto as any[];

      it('formulario ENTERO del GET (curva igual) ⇒ 200, otra clave se escribe, la curva ni se crea ni se audita', async () => {
        const form = (await h.api('GET', '/admin/settings', { token: db.adminToken })).body;
        const rowBefore = await curveRow();
        const auditsBefore = await curveAudits();
        try {
          const r = await put({ ...form, shippingInsuranceStepCents: 40000 }, db.adminToken);
          expect(r.status).toBe(200);
          expect((await h.api('GET', '/admin/settings', { token: db.adminToken })).body.shippingInsuranceStepCents).toBe(40000);
          expect(await curveRow()).toEqual(rowBefore);
          expect(await curveAudits()).toBe(auditsBefore);
        } finally {
          await put({ shippingInsuranceStepCents: 50000 }, db.adminToken);
        }
      });
      it('solo la curva igual (y reordenada) ⇒ 200 sin escribir', async () => {
        const c = await current();
        const rowBefore = await curveRow();
        expect((await put({ shippingInsuranceCurveAuto: c }, db.adminToken)).status).toBe(200);
        expect((await put({ shippingInsuranceCurveAuto: [...c].reverse() }, db.adminToken)).status).toBe(200);
        expect(await curveRow()).toEqual(rowBefore);
      });
      it('curva distinta (campo cambiado, punto de menos, de más, no arreglo) ⇒ 422 y NADA del mismo PUT se escribe', async () => {
        const c = await current();
        const changed = c.map((p, i) => (i === 3 ? { ...p, costCents: p.costCents + 1 } : p));
        const variants = [changed, c.slice(1), [...c, { coverageCents: 1_050_000, costCents: 18000, measuredAt: '2026-12-20' }], 'x', {}];
        for (const v of variants) {
          const r = await put({ shippingInsuranceStepCents: 30000, shippingInsuranceCurveAuto: v }, db.adminToken);
          expect(r.status).toBe(422);
        }
        const g = (await h.api('GET', '/admin/settings', { token: db.adminToken })).body;
        expect(g.shippingInsuranceStepCents).toBe(50000);
        expect(g.shippingInsuranceCurveAuto).toEqual(c);
        expect(await curveAudits()).toBe(0);
      });
      it('operador con la curva (igual o distinta) ⇒ 403 y nada se escribe', async () => {
        const c = await current();
        const rowBefore = await curveRow();
        expect((await put({ shippingInsuranceCurveAuto: c }, db.opToken)).status).toBe(403);
        expect((await put({ shippingInsuranceCurveAuto: [] }, db.opToken)).status).toBe(403);
        expect(await curveRow()).toEqual(rowBefore);
      });
    });

    it('super_admin cambia el paso ⇒ 200, auditado (settings.update), y la guía lo usa (D por el nuevo paso)', async () => {
      try {
        const r = await put({ shippingInsuranceStepCents: 20000 }, db.adminToken);
        expect(r.status).toBe(200);
        const log = await h.prisma.auditLog.findFirst({ where: { action: 'settings.update', entityType: 'ConfigSetting' }, orderBy: { createdAt: 'desc' } });
        expect(JSON.stringify(log?.after)).toContain('shippingInsuranceStepCents');
        const d = await readyDirect([260000]);
        await quote(d.shipment.id);
        expect(lastQuoteInput().parcel.coverageCents).toBe(260000); // ceil(260000/20000)*20000
      } finally {
        await put({ shippingInsuranceStepCents: 50000 }, db.adminToken);
      }
    });
  });
});
