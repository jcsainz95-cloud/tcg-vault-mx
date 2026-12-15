/**
 * §BOVEDA-WA-ACC_4 §4.1 EXCEPCIÓN del dueño (HECHOS 2026-12-15) — ACCESORIOS, contra Postgres REAL, por HTTP.
 * El cliente no ve el faltante ni su oferta; solo el reembolso `succeeded` («Reembolsada · MX$X»). El PANEL no cambia.
 *  BWA-84 faltante ofrecido/pendiente ⇒ línea normal (N=10 por modo: retiro de bóveda y pedido directo) ·
 *  BWA-85 `succeeded` ⇒ `refund {state:'succeeded', refundCents}` · BWA-87 panel intacto · BWA-36 reemplazado (sin `missingRefund` en el retiro).
 */
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb, Cust } from './helpers/boveda-acc-db';
import { itemMissingRefundComponents } from '../../src/common/money';

const RUN = `exa${Date.now().toString(36)}`;
const LEAK = /missing|faltante|no encontrad|da[ñn]ad|damaged|lastAttemptFailed|offer|replac|reemplaz|reponer/i;
/** Los contadores en 0 (`counts.missing`, `accessories.missing`, `accessoryItems[].missingQty`, `counts.toReplace`) SIGUEN en el cuerpo por contrato (`_4` §4.4: «=0»); no son rastro. */
const text = (b: unknown) => JSON.stringify(b).replace(/"(missing|missingQty|toReplace)":0/g, '');
const N = 10;

describe('§BOVEDA-WA-ACC_4 §4.1 excepción — accesorios (Postgres real)', () => {
  let h: E2EHarness;
  let fx: BovedaAccDb;
  const admin = () => fx.acc.adminToken;

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    fx = new BovedaAccDb(h, RUN);
    await fx.init();
  });
  afterAll(async () => {
    await fx?.cleanup();
    await h?.close();
  });

  /** Cliente con 3 unidades en el cajón, un retiro `picking` de las 3 y 1 marcada faltante (oferta `offered`). */
  async function withdrawalWithMissing(tag: string) {
    const k = await fx.customer(tag);
    const acc = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 20, unitCostCents: 3000 });
    const paid = await fx.paid(k, { accessoryLines: [{ accessoryId: acc.id, quantity: 3 }] });
    expect((await fx.place(paid.orderId)).status).toBe(200);
    const addr = await fx.address(k.user.id);
    const wd = await fx.withdraw(k.token, { addressId: addr.id, accessories: [{ accessoryId: acc.id, quantity: 3 }] });
    const sid = wd.body.shipmentId as string;
    await h.prisma.shipmentRequest.update({ where: { id: sid }, data: { status: 'picking', pickingAt: new Date() } });
    const line = await h.prisma.shipmentVaultAccessoryLine.findFirstOrThrow({ where: { shipmentRequestId: sid } });
    expect((await h.api('PATCH', `/admin/shipments/${sid}/vault-accessory-lines/${line.id}`, { token: fx.vp.opToken, json: { prepStatus: 'missing', missingQty: 1, missingReason: 'damaged' } })).status).toBe(200);
    return { k, acc, paid, sid, line };
  }

  const views = async (k: Cust, orderId: string, sid: string | null) => ({
    order: await h.api('GET', `/orders/${orderId}`, { token: k.token }),
    inv: await h.api('GET', '/vault/physical-inventory', { token: k.token }),
    ship: sid ? await h.api('GET', `/shipments/${sid}`, { token: k.token }) : null,
  });

  describe('BWA-84 — faltante ofrecido ⇒ línea normal', () => {
    it(`retiro de bóveda, N=${N} (oferta con y sin intento fallido): 0 rastros en pedido, retiro y «Mi bóveda»; cantidad normal`, async () => {
      for (let i = 0; i < N; i++) {
        const w = await withdrawalWithMissing(`n${i}`);
        if (i % 2 === 1) await h.prisma.shipmentVaultAccessoryLine.update({ where: { id: w.line.id }, data: { lastAttemptFailed: true } });
        const v = await views(w.k, w.paid.orderId, w.sid);
        for (const r of [v.order, v.inv, v.ship!]) {
          expect(r.status).toBe(200);
          expect(text(r.body)).not.toMatch(LEAK);
        }
        expect(v.order.body.accessoryLines[0]).toMatchObject({ quantity: 3, refund: null });
        expect(v.ship!.body.vaultAccessoryLines).toEqual([{ id: w.line.id, name: expect.any(String), quantity: 3, refund: null }]);
        expect(v.inv.body.accessoryItems[0]).toMatchObject({ missingQty: 0, totalQty: 3 });
        expect(v.inv.body.counts.accessories).toMatchObject({ missing: 0, total: 3 });
        expect(v.inv.body.counts).toMatchObject({ missing: 0, unlocated: 0, toReplace: 0 });
      }
    });

    it(`pedido directo (cuenta), N=${N}: faltante marcado con reembolso none|requested|submitted|failed ⇒ línea con su cantidad normal y refund null`, async () => {
      const states = ['none', 'requested', 'submitted', 'failed'] as const;
      for (let i = 0; i < N; i++) {
        const k = await fx.customer(`d${i}`);
        const acc = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 20, unitCostCents: 3000 });
        const o = await fx.acc.paidOrder({ accessoryLines: [{ accessoryId: acc.id, quantity: 3 }] });
        await h.prisma.order.update({ where: { id: o.orderId }, data: { userId: k.user.id, guestEmail: null } });
        const sal = await h.prisma.shipmentAccessoryLine.findFirstOrThrow({ where: { shipmentRequestId: o.shipmentId } });
        expect((await fx.acc.markAcc(o.shipmentId, sal.id, { status: 'missing', missingQty: 1, missingReason: 'damaged' })).status).toBe(200);
        const st = states[i % 4];
        if (st !== 'none') {
          const order = await h.prisma.order.findUniqueOrThrow({ where: { id: o.orderId } });
          const cents = itemMissingRefundComponents(order, 8900).amountCents;
          expect((await fx.acc.prepare(o.shipmentId, cents)).status).toBe(200);
          await h.prisma.paymentRefund.updateMany({ where: { orderId: o.orderId }, data: { status: st, ...(st === 'failed' ? { failedAt: new Date(), failureCode: 'x' } : {}), ...(st === 'requested' ? { stripeRefundId: null, submittedAt: null } : {}) } });
        }
        const v = await views(k, o.orderId, o.shipmentId);
        expect(v.order.status).toBe(200);
        expect(text(v.order.body)).not.toMatch(LEAK);
        expect(v.order.body.accessoryLines[0]).toMatchObject({ quantity: 3, refund: null });
        expect(v.order.body.refunds.every((r: { kind: string }) => !/missing|case|remaining/.test(r.kind))).toBe(true);
        expect(text(v.ship!.body)).not.toMatch(LEAK);
        // BWA-87: el panel conserva faltante y oferta
        const a = (await h.api('GET', `/admin/orders/${o.orderId}`, { token: admin() })).body;
        expect(a.accessoryLines[0]).toMatchObject({ missingQty: 1 });
        expect(a.accessoryLines[0].missingRefund).toBeTruthy();
      }
    });
  });

  describe('BWA-85 — reembolso `succeeded` ⇒ «Reembolsada · MX$X»', () => {
    it('retiro: tras refund-missing y con la fila `succeeded`, el cliente ve `refund {succeeded, monto}` (= panel); con `submitted` o `failed` sigue normal; sin la palabra faltante', async () => {
      const w = await withdrawalWithMissing('s85');
      const order = await h.prisma.order.findUniqueOrThrow({ where: { id: w.paid.orderId } });
      const cents = itemMissingRefundComponents(order, 8900).amountCents;
      const ok = await h.api('POST', `/admin/shipments/${w.sid}/vault-accessory-lines/${w.line.id}/refund-missing`, { token: admin(), json: { expectedRefundCents: cents } });
      expect(ok.status).toBe(201);
      const rows = await h.prisma.paymentRefund.findMany({ where: { orderId: w.paid.orderId } });
      expect(rows.length).toBeGreaterThan(0);
      const setAll = async (status: 'submitted' | 'succeeded' | 'failed') => {
        for (const r of rows) {
          await h.prisma.paymentRefund.update({
            where: { id: r.id },
            data: {
              status,
              stripeRefundId: status === 'failed' ? null : `re_${RUN}_${r.id}`,
              submittedAt: status === 'failed' ? null : new Date(),
              succeededAt: status === 'succeeded' ? new Date() : null,
              failedAt: status === 'failed' ? new Date() : null,
              failureCode: status === 'failed' ? 'x' : null,
            },
          });
        }
      };
      for (const st of ['submitted', 'failed'] as const) {
        await setAll(st);
        const v = await views(w.k, w.paid.orderId, w.sid);
        expect(v.order.body.accessoryLines[0].refund).toBeNull();
        expect(v.ship!.body.vaultAccessoryLines[0].refund).toBeNull();
        for (const r of [v.order, v.inv, v.ship!]) expect(text(r.body)).not.toMatch(LEAK);
      }
      await setAll('succeeded');
      const v = await views(w.k, w.paid.orderId, w.sid);
      expect(v.order.body.accessoryLines[0].refund).toEqual({ state: 'succeeded', refundCents: cents });
      expect(v.ship!.body.vaultAccessoryLines[0]).toEqual({ id: w.line.id, name: expect.any(String), quantity: 3, refund: { state: 'succeeded', refundCents: cents } });
      for (const r of [v.order, v.inv, v.ship!]) expect(text(r.body)).not.toMatch(LEAK);
      // el panel ve el mismo monto
      const a = (await h.api('GET', `/admin/orders/${w.paid.orderId}`, { token: admin() })).body;
      expect(a.accessoryLines[0].missingRefund).toMatchObject({ state: 'refunded', refundCents: cents });
    });
  });
});
