/**
 * 💰 AN-B-13 (API_CONTRACT §15.6, criterio 613) — **paridad de M7 tras `pnl-core`.** `pnl()`, `ivaReport()`,
 * `exportCsv('pnl')` y `launchMetrics()` dan EXACTAMENTE lo mismo antes y después de partir `pnl()` en cubos, sobre la
 * misma fixture (`helpers/sales-db.ts`, ventana 2021 propia).
 *
 * La instantánea `fixtures/an-b-13-pnl-snapshot.json` se ESCRIBIÓ con el código ANTERIOR al refactor (commit propio,
 * previo al de `pnl-core`: `AN_PARITY_WRITE=1`) y ⛔ no se regenera para hacer pasar esto. Si M7 cambia a propósito
 * (§W 277/278), se regenera EN EL MISMO commit que lo cambia y se dice por qué. ⛔ Con `CI` definido, `AN_PARITY_WRITE=1` falla.
 *
 * TD-AN-5 (2026-10-06): la fixture ganó `insuranceCostCents: 580` en S2 (el seguro tenía 0 ⇒ hueco). La instantánea se
 * REGENERÓ con el código ANTERIOR a `pnl-core` (`d644be0d`, `admin.service.ts` sin partir) sobre la fixture nueva, y el
 * código actual la iguala: sigue siendo «antes = después», no «después = después».
 *
 * 💰 Fusión con #78 (2026-10-06): la fixture ganó los renglones del buylist (§BSD.16) y la instantánea se REGENERÓ con el
 * `pnl()` de #78 SIN partir (`origin/claude/buylist-skydropx` `f5ef59b7`, `admin.service.ts` con `pnlBuylistGuides`) sobre la
 * fixture nueva; el código fusionado (`pnlBuckets` con el buylist por cubo) la iguala: sigue siendo «antes = después».
 *
 * ⚠️⚠️ v1.95⟨pnl-finanzas⟩ / §W 277/278 (rama `fix/pnl-finanzas`, 2026-10-14) — **ESTA INSTANTÁNEA CAMBIA A PROPÓSITO y
 * HAY QUE REGENERARLA.** El arreglo B2 (§M4-SHIP.20, cierra D-AN-1) acota el ingreso del P&L por `settledAt ∈ periodo`
 * con `status IN {settled, refunded}` (ya no por `status:'settled'` vivo). La fixture tiene O3 (`refunded`, liquidada el
 * 2021-03-01, DENTRO de los rangos): antes NO contaba su ingreso/COGS/comisión; ahora SÍ (el reembolso de O3 ya restaba en
 * su fila, así que esto QUITA la doble resta). ⇒ los campos `pnl`/`csv` de los rangos que cubren el 2021-03-01 se mueven.
 * Como es un cambio DELIBERADO de M7 (§W 277/278), la instantánea se regenera en el MISMO pase que el cambio:
 * `AN_PARITY_WRITE=1 npm run test:integration -- sales-analytics-pnl-parity` (local, ⛔ no en CI), y se verifica a mano que
 * el delta es SOLO el ingreso/COGS/comisión de O3 en esos rangos. ✅ REGENERADA el 2026-10-14 contra el stack NATIVO
 * (`scripts/stack-native.sh test:integration`, Postgres/Redis/S3 reales): delta verificado línea por línea = SOLO O3
 * (ingreso +10001 = ⌊11601/1.16⌉, COGS +7000, comisión +600, ganancia +2401) en los 3 rangos que cubren el 2021-03-01
 * 18:00Z (`settledAt` de O3 = 03-01 12:00 MX); los otros 3 rangos y los campos `iva`/`byOrder`/`launch` NO se movieron
 * (O3 es `refunded`, luego nunca entra en `launch.salesSettled`).
 *
 * Rangos: los que M7/M9 reciben de verdad — fechas crudas `YYYY-MM-DD` (§REPORTES-CEO F1: días civiles de México, semiabierto;
 * ANTES D-AN-2 las tomaba como medianoche UTC con `lte`), instantes ISO y un rango que cubre toda la ventana. ⛔ Sin el «sin rango»: barrería las filas de otras suites.
 * Determinista (Postgres real, fixture fija): N=1 por corrida, dicho así.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { E2EHarness } from './helpers/e2e-app';
import { cleanupSales, seedSales } from './helpers/sales-db';
import { AdminService } from '../../src/modules/admin/admin.service';

const SNAPSHOT = join(__dirname, 'fixtures', 'an-b-13-pnl-snapshot.json');
// §REPORTES-CEO F1 — la instantánea se RE-TOMÓ a propósito para los 3 rangos `YYYY-MM-DD` (los 3 ISO no cambiaron). Cada delta se
// explica con la fixture (`helpers/sales-db.ts`), al centavo, y es exactamente el día «hasta» que antes quedaba fuera (`lte` = 00:00Z):
//  · 03-01..03-07: + O8 (…0107, liquidado dom 03-07 20:00 MX = 03-08 02:00Z; subtotal 3 000, IVA 480, comisión 200, costo 1 000) y
//    + SR4 (costo de guía manual 7 000, `shipmentConfirmedAt` dom 03-07 11:00 MX). Ingreso 60 001→63 001 (+3 000), costo 35 000→36 000
//    (+1 000), comisión 4 200→4 400 (+200), guía de entrada 36 552→43 552 (+7 000), IVA 9 600→10 080 (+480); ganancia −6 942→−12 142 =
//    +3 000 −1 000 −200 −7 000 = −5 200. 02-01..03-31 no cambia (todo cae dentro).
//  · 03-02..03-02: antes vacío (`gte = lte` = 00:00Z); ahora el día 03-02 de México = O4 (…0105, 00:10 MX) + envío S2 (costo 8 000, seguro 580)
//    + guía SR1 (15 000): −15 900. Es idéntico, bit a bit, a su gemelo ISO de México (prueba de abajo), que no cambió.
const RANGES: Array<[string, string]> = [
  ['2021-02-01', '2021-03-31'],
  ['2021-03-01', '2021-03-07'],
  ['2021-03-02', '2021-03-02'],
  ['2021-03-01T06:00:00.000Z', '2021-03-08T05:59:59.999Z'],
  ['2021-03-02T06:00:00.000Z', '2021-03-03T05:59:59.999Z'],
  ['2021-02-22T06:00:00.000Z', '2021-03-01T05:59:59.999Z'],
];

describe('AN-B-13 💰 — M7 da lo mismo antes y después de pnl-core (Postgres real)', () => {
  let h: E2EHarness;
  let admin: AdminService;

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedSales(h.prisma);
    admin = h.app.get(AdminService);
  }, 120000);

  afterAll(async () => {
    if (h) await cleanupSales(h.prisma);
    await h?.close();
  });

  async function measure() {
    const out: Record<string, unknown> = {};
    for (const [from, to] of RANGES) {
      // §CARDSHOW-BOLETOS E4 §3: `ivaReport` gana `cardShow`. En estos rangos no hay Card Show: va en ceros y el resto es la
      // instantánea de siempre, sin regenerarla.
      const { cardShow, ...iva } = await admin.ivaReport(from, to);
      expect(cardShow).toEqual({ ivaCollectedCents: 0, ivaRefundedCents: 0, ivaNetCents: 0 });
      out[`${from}..${to}`] = {
        pnl: await admin.pnl(from, to),
        iva: { ...iva, byOrder: [...iva.byOrder].sort((a, b) => a.orderId.localeCompare(b.orderId)) },
        csv: await admin.exportCsv('pnl', from, to),
        launch: await admin.launchMetrics(from, to),
      };
    }
    return JSON.parse(JSON.stringify(out));
  }

  it('instantánea idéntica (pnl, ivaReport, exportCsv pnl, launchMetrics) en 6 rangos', async () => {
    const now = await measure();
    if (process.env.AN_PARITY_WRITE === '1') {
      // TD-AN-5: la válvula NO se abre en CI — una instantánea reescrita por la propia corrida que la compara no prueba nada.
      if (process.env.CI) throw new Error('AN-B-13: AN_PARITY_WRITE=1 con CI definido — la instantánea solo se escribe a mano, en local');
      mkdirSync(join(__dirname, 'fixtures'), { recursive: true });
      writeFileSync(SNAPSHOT, `${JSON.stringify(now, null, 2)}\n`);
    }
    expect(existsSync(SNAPSHOT)).toBe(true);
    expect(now).toEqual(JSON.parse(readFileSync(SNAPSHOT, 'utf8')));
  });

  it('F1: cada rango `YYYY-MM-DD` da lo mismo que su gemelo ISO de México (semiabierto, día «hasta» incluido)', async () => {
    const twins: Array<[[string, string], [string, string]]> = [
      [['2021-03-01', '2021-03-07'], ['2021-03-01T06:00:00.000Z', '2021-03-08T05:59:59.999Z']],
      [['2021-03-02', '2021-03-02'], ['2021-03-02T06:00:00.000Z', '2021-03-03T05:59:59.999Z']],
    ];
    for (const [[f, t], [isoF, isoT]] of twins) {
      expect(await admin.exportCsv('pnl', f, t)).toBe(await admin.exportCsv('pnl', isoF, isoT));
      expect(await admin.ivaReport(f, t)).toEqual(await admin.ivaReport(isoF, isoT));
    }
  });

  it('ivaReport y su CSV salen en orden total (`settledAt`, `id`): reescribir una fila sin cambiarla no mueve ningún renglón', async () => {
    // Sin rango: Postgres recorre la tabla (no hay índice que ordene por casualidad), así que el orden solo puede venir de la consulta.
    const before = { iva: await admin.ivaReport(), csv: await admin.exportCsv('iva') };
    expect(before.iva.byOrder.length).toBeGreaterThan(1);
    // En Postgres un UPDATE escribe una versión nueva de la fila (al final de la tabla): sin `orderBy`, la lectura cambia de orden.
    for (const o of before.iva.byOrder.slice(0, -1)) {
      await h.prisma.$executeRaw`UPDATE "Order" SET "ivaCents" = "ivaCents" WHERE id = ${o.orderId}`;
      expect((await admin.ivaReport()).byOrder).toEqual(before.iva.byOrder);
    }
    expect(await admin.exportCsv('iva')).toBe(before.csv);
    const key = (o: { settledAt: Date | null; orderId: string }) => `${o.settledAt?.toISOString() ?? '~'} ${o.orderId}`;
    expect(before.iva.byOrder.map(key)).toEqual(before.iva.byOrder.map(key).sort());
  });

  it('CONTROL: la fixture mueve las cifras (una instantánea de ceros no probaría nada)', async () => {
    const p = await admin.pnl('2021-02-01', '2021-03-31');
    expect(p.incomeCents).toBeGreaterThan(0);
    expect(p.shippingAdjustmentsCents).toBe(2000);
    expect(p.refundsCents).toBeGreaterThan(0);
    expect(p.shippingCostMissingCount).toBe(1);
    // TD-AN-5: el seguro informativo (pnl-core `shippingInsuranceCents`) se mueve; con 0 en la fixture, quitar su línea pasaba.
    expect(p.shippingInsuranceCents).toBe(580);
    // 💰 Fusión con #78: los cuatro renglones del buylist (§BSD.16) se mueven, para que la instantánea los cubra.
    expect(p.buylistShippingFeeRetainedCents).toBe(18000);
    expect(p.buylistGuideCostCents).toBe(15000 + 21552 + 7000);
    expect(p.buylistGuideMarginCents).toBe(18000 - 15000);
    expect(p.buylistGuideCostMissingCount).toBe(1);
  });
});
