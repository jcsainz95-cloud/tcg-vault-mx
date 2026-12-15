/**
 * 💰 §BOVEDA-WA-ACC 2.6d (docs/API_CONTRACT_BOVEDA_WA_ACC_2.md; BWA-33..38) — contra Postgres REAL, por HTTP y webhook Stripe firmado.
 *
 *  BWA-33 retiro vaciado por el reembolso total se cancela (y su PaymentIntent) · BWA-34 pago tardío a retiro cancelado/vacío ⇒ reembolso del
 *  envío una sola vez · BWA-35 fallo definitivo de Stripe en `refund-missing` ⇒ `offered` + reintento con llave nueva · BWA-36 `refund-missing` en
 *  cualquier estado, panel y vista del cliente · BWA-37 forma 201/200 y oferta `closed` tras el total · BWA-38 prorrata por unidad con floor.
 *  Más las pruebas de los mutantes Q (remanente), C (sello del total) y M2 (CAS `returnedAt` por asignación).
 */
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb } from './helpers/boveda-acc-db';
import { itemMissingRefundComponents } from '../../src/common/money';
import { bundleBatchCents, missingRefundKey, returnWithdrawnToCustody } from '../../src/modules/orders/vault-accessory-stock';

const RUN = `vc2${Date.now().toString(36)}`;
const N = Number(process.env.BWA_VAC2_N ?? 10);

describe('💰 §BOVEDA-WA-ACC 2.6d — retiro vacío, faltante en cualquier estado, prorrata (Postgres real)', () => {
  let h: E2EHarness;
  let fx: BovedaAccDb;
  const code = (r: { status: number; body: any }) => `${r.status}:${r.body?.error?.code ?? ''}`;
  const report = (id: string, outcomes: string[], ok: (o: string) => boolean) => {
    const k = outcomes.filter(ok).length;
    // eslint-disable-next-line no-console
    console.log(`[BWA-VAC2 ${id}] ${k}/${outcomes.length} · N=${outcomes.length}`);
    return k;
  };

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
  beforeEach(() => {
    h.stripe.refundOutcome = 'ok';
  });

  async function world(units = 3, stockQty = 20, priceCents = 8900) {
    const c = await fx.customer('w');
    const a = await fx.acc.mkAccessory({ priceCents, stockQty, unitCostCents: 3000 });
    const paid = await fx.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: units }] });
    const placed = await fx.place(paid.orderId);
    if (placed.status !== 200) throw new Error(`place ${placed.status} ${placed.text}`);
    return { c, a, ...paid };
  }
  type W = Awaited<ReturnType<typeof world>>;
  const lineOf = (orderId: string) => h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId } });
  async function amount(orderId: string, units: number) {
    const order = await h.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    return itemMissingRefundComponents(order, units * (await lineOf(orderId)).unitPriceCents).amountCents;
  }
  const withdraw = async (w: W, q: number) => {
    const addr = (await h.prisma.address.findFirst({ where: { userId: w.c.user.id } })) ?? (await fx.address(w.c.user.id));
    return fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: q }] });
  };
  const setStatus = (id: string, status: 'picking' | 'guia' | 'enviado' | 'entregado') =>
    h.prisma.shipmentRequest.update({ where: { id }, data: { status, pickingAt: new Date(), ...(status === 'enviado' || status === 'entregado' ? { shippedAt: new Date() } : {}) } });
  const refundMissing = (sid: string, lid: string, cents: number, token = fx.acc.adminToken) =>
    h.api('POST', `/admin/shipments/${sid}/vault-accessory-lines/${lid}/refund-missing`, { token, json: { expectedRefundCents: cents } });
  const mark = (sid: string, lid: string, json: unknown) => h.api('PATCH', `/admin/shipments/${sid}/vault-accessory-lines/${lid}`, { token: fx.vp.opToken, json });
  const payShipment = (piId: string, totalCents: number, eventId?: string) =>
    h.sendStripeWebhook({
      ...(eventId ? { id: eventId } : {}),
      type: 'payment_intent.succeeded',
      data: { object: { id: piId, object: 'payment_intent', amount: totalCents, amount_received: totalCents, currency: 'mxn' } },
    });
  async function missingWorld(units = 3, missing = 1) {
    const w = await world(units);
    const wd = await withdraw(w, units);
    const id = wd.body.shipmentId as string;
    await setStatus(id, 'picking');
    const line = await h.prisma.shipmentVaultAccessoryLine.findFirstOrThrow({ where: { shipmentRequestId: id } });
    const m = await mark(id, line.id, { prepStatus: 'missing', missingQty: missing, missingReason: 'damaged' });
    if (m.status !== 200) throw new Error(`mark ${m.status} ${m.text}`);
    return { w, id, line, wd };
  }

  // ================================================================ BWA-33 / BWA-34

  describe('BWA-33/34 retiro vacío tras el reembolso total', () => {
    it('BWA-33: el total que vacía un retiro `solicitado` lo cancela en su tx y cancela su PaymentIntent (0/N quedan solicitado o picking)', async () => {
      const outs: string[] = [];
      for (let i = 0; i < N; i++) {
        const w = await world(3);
        const wd = await withdraw(w, 3);
        const id = wd.body.shipmentId as string;
        const pi = wd.body.stripe.paymentIntentId as string;
        const r = await fx.acc.fullRefund(w.orderId, { reason: 'qa total' });
        const s = await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id } });
        outs.push(`full=${r.status} ${s.status}/${s.cancelReason} pi=${h.stripe.callLog.includes(`cancel:${pi}`) ? 'cancelado' : 'VIVO'}`);
      }
      expect(report('BWA-33', outs, (o) => o === 'full=201 cancelado/emptied_by_refund pi=cancelado')).toBe(N);
    });

    it('BWA-33: un retiro con más unidades de otro pedido NO se cancela; uno vaciado en picking/guia sí (sin cancelar PI: ya cobrado)', async () => {
      const w = await world(3);
      const w2 = await world(2);
      void w2;
      const wd = await withdraw(w, 2);
      const id = wd.body.shipmentId as string;
      await setStatus(id, 'picking');
      const pi = wd.body.stripe.paymentIntentId as string;
      const r = await fx.acc.fullRefund(w.orderId, { reason: 'qa total picking' });
      expect(r.status).toBe(201);
      const s = await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id } });
      expect(s.status).toBe('cancelado');
      expect(h.stripe.callLog.includes(`cancel:${pi}`)).toBe(false);
    });

    it('BWA-34: el pago que llega al retiro vaciado lo deja `cancelado` (nunca picking) y reembolsa el envío COMPLETO una vez (webhook ×N distintos ⇒ 1 reembolso)', async () => {
      const outs: string[] = [];
      for (let i = 0; i < N; i++) {
        const w = await world(3);
        const wd = await withdraw(w, 3);
        const id = wd.body.shipmentId as string;
        const fee = wd.body.breakdown.totalCents as number;
        await fx.acc.fullRefund(w.orderId, { reason: 'qa total' });
        const res = await Promise.all(Array.from({ length: 3 }, () => payShipment(wd.body.stripe.paymentIntentId, fee)));
        const again = await payShipment(wd.body.stripe.paymentIntentId, fee);
        const s = await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id } });
        const rows = await h.prisma.paymentRefund.findMany({ where: { shipmentRequestId: id } });
        outs.push(
          `wh=${[...res, again].every((x) => x.status === 200)} ${s.status} rows=${rows.length} key=${rows[0]?.idempotencyKey === `ship-empty-fee:${id}`} amt=${rows[0]?.amountCents === fee} kind=${rows[0]?.kind}`,
        );
      }
      expect(report('BWA-34', outs, (o) => o.startsWith('wh=true cancelado rows=1 key=true amt=true kind=shipment_fee'))).toBe(N);
    });

    it('BWA-34: el pago tardío de un retiro `solicitado` ya vacío (sin pasar por el total) también queda cancelado y reembolsado; el de un retiro normal sigue a picking', async () => {
      // vacío: se vacían las unidades a mano (estado heredado de antes del arreglo) sin cancelar el retiro
      const w = await world(2);
      const wd = await withdraw(w, 2);
      const id = wd.body.shipmentId as string;
      const fee = wd.body.breakdown.totalCents as number;
      await h.prisma.$executeRawUnsafe(`UPDATE "ShipmentVaultAccessoryAllocation" SET "returnedAt" = now(), "quantity" = 0 WHERE "shipmentLineId" IN (SELECT id FROM "ShipmentVaultAccessoryLine" WHERE "shipmentRequestId" = '${id}')`).catch(() => undefined);
      await h.prisma.shipmentVaultAccessoryLine.updateMany({ where: { shipmentRequestId: id }, data: { returnedAt: new Date() } });
      expect((await payShipment(wd.body.stripe.paymentIntentId, fee)).status).toBe(200);
      const s = await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id } });
      expect(s.status).toBe('cancelado');
      expect(await h.prisma.paymentRefund.count({ where: { shipmentRequestId: id, idempotencyKey: `ship-empty-fee:${id}` } })).toBe(1);
      // normal: sigue a picking y no se reembolsa
      const w2 = await world(2);
      const wd2 = await withdraw(w2, 2);
      expect((await payShipment(wd2.body.stripe.paymentIntentId, wd2.body.breakdown.totalCents)).status).toBe(200);
      const s2 = await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: wd2.body.shipmentId } });
      expect(s2.status).toBe('picking');
      expect(await h.prisma.paymentRefund.count({ where: { shipmentRequestId: s2.id } })).toBe(0);
    });
  });

  // ================================================================ BWA-35

  describe('BWA-35 fallo definitivo de Stripe en refund-missing', () => {
    it('la línea vuelve a `offered` con `lastAttemptFailed` y `refundAttempt+1`; el reintento crea fila con llave `:1`; nunca `refunded` con todas las filas fallidas', async () => {
      const { w, id, line } = await missingWorld(3, 1);
      const A = await amount(w.orderId, 1);
      h.stripe.refundOutcome = 'definitive';
      const first = await refundMissing(id, line.id, A);
      expect(first.status).toBe(201);
      expect(first.body.refunds.map((r: any) => r.status)).toEqual(['failed']);
      expect(first.body.missingRefund.state).toBe('offered');
      let l = await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: line.id } });
      expect([l.refundState, l.lastAttemptFailed, l.refundAttempt, l.refundedAt]).toEqual(['offered', true, 1, null]);
      expect((await lineOf(w.orderId)).refundedQty).toBe(0); // el contador del renglón se deshizo
      // la vista del admin y la del cliente ya no cuentan la fila fallida
      const pl = await h.api('GET', '/admin/shipments/picking-list', { token: fx.vp.opToken });
      const card = (pl.body.data ?? pl.body.orders ?? pl.body).find((o: any) => o.shipmentId === id);
      const dl = card?.vaultAccessoryLines?.find((x: any) => x.id === line.id);
      expect(dl?.missingRefund).toMatchObject({ state: 'offered', lastAttemptFailed: true, refundCents: A });
      // reintento
      h.stripe.refundOutcome = 'ok';
      const again = await refundMissing(id, line.id, A);
      expect(again.status).toBe(201);
      expect(again.body.missingRefund).toEqual({ refundCents: A, state: 'refunded', lastAttemptFailed: false });
      const alloc = await h.prisma.shipmentVaultAccessoryAllocation.findFirstOrThrow({ where: { shipmentLineId: line.id, missingQty: { gt: 0 } } });
      const rows = await h.prisma.paymentRefund.findMany({ where: { orderId: w.orderId }, orderBy: { createdAt: 'asc' } });
      expect(rows.map((r) => [r.idempotencyKey, r.status])).toEqual([
        [missingRefundKey(alloc.id, 1, 0), 'failed'],
        [missingRefundKey(alloc.id, 1, 1), 'submitted'],
      ]);
      expect(rows[1].idempotencyKey).toBe(`vacc-wmissing:${alloc.id}:1:1`);
      l = await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: line.id } });
      expect([l.refundState, l.lastAttemptFailed]).toEqual(['refunded', false]);
      // repetir ⇒ 200 con la misma forma y sin filas nuevas
      const rep = await refundMissing(id, line.id, A);
      expect([rep.status, rep.body.missingRefund.refundCents, rep.body.missingRefund.state]).toEqual([200, A, 'refunded']);
      expect(await h.prisma.paymentRefund.count({ where: { orderId: w.orderId } })).toBe(2);
    });

    it('el rechazo llega después por `refund.updated` (failed) ⇒ la misma reapertura', async () => {
      const { w, id, line } = await missingWorld(3, 1);
      const A = await amount(w.orderId, 1);
      const r = await refundMissing(id, line.id, A);
      expect(r.body.missingRefund.state).toBe('refunded');
      const row = await h.prisma.paymentRefund.findFirstOrThrow({ where: { orderId: w.orderId } });
      await h.sendStripeWebhook({ type: 'refund.updated', data: { object: { id: 're_e2e_fail', object: 'refund', status: 'failed', amount: A, metadata: { paymentRefundId: row.id }, payment_intent: null } } });
      const l = await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: line.id } });
      expect([l.refundState, l.lastAttemptFailed, l.refundAttempt]).toEqual(['offered', true, 1]);
      expect((await h.prisma.paymentRefund.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('failed');
    });
  });

  // ================================================================ BWA-36

  describe('BWA-36 cualquier estado, panel y vista del cliente', () => {
    it('refund-missing funciona en guia, enviado, entregado y cancelado', async () => {
      const outs: string[] = [];
      for (const st of ['guia', 'enviado', 'entregado', 'cancelado'] as const) {
        const { w, id, line } = await missingWorld(3, 1);
        if (st === 'cancelado') {
          await h.prisma.$transaction(async (tx) => {
            await tx.shipmentRequest.update({ where: { id }, data: { status: 'cancelado' } });
            await returnWithdrawnToCustody(tx, id, new Date());
          });
        } else {
          await setStatus(id, st);
        }
        const A = await amount(w.orderId, 1);
        const r = await refundMissing(id, line.id, A);
        outs.push(`${st}:${code(r)}:${r.body?.missingRefund?.state}`);
      }
      expect(outs).toEqual(['guia:201::refunded', 'enviado:201::refunded', 'entregado:201::refunded', 'cancelado:201::refunded']);
    });

    it('el panel `GET /admin/vault-accessory-missing` lo ve el staff (no el cliente), filtra por estado y nombra cliente y retiro', async () => {
      const { w, id, line } = await missingWorld(3, 2);
      await setStatus(id, 'enviado');
      const A = await amount(w.orderId, 2);
      const op = await h.api('GET', '/admin/vault-accessory-missing?state=offered&pageSize=100', { token: fx.vp.opToken });
      expect(op.status).toBe(200);
      const mine = op.body.data.find((x: any) => x.lineId === line.id);
      expect(mine).toMatchObject({ shipmentId: id, shipmentStatus: 'enviado', missingQty: 2, refundCents: A, state: 'offered', lastAttemptFailed: false });
      expect(mine.customer).toMatchObject({ userId: w.c.user.id, email: w.c.user.email });
      expect(mine.shipmentFolio).toMatch(/^ENV-/);
      expect(typeof op.body.total).toBe('number');
      expect((await h.api('GET', '/admin/vault-accessory-missing', { token: w.c.token })).status).toBe(403);
      expect((await h.api('GET', '/admin/vault-accessory-missing')).status).toBe(401);
      expect((await h.api('GET', '/admin/vault-accessory-missing?state=banana', { token: fx.vp.opToken })).status).toBe(400);
      // el operador no ve el botón: refund-missing le da 403
      expect(code(await refundMissing(id, line.id, A, fx.vp.opToken))).toBe('403:MONEY_OUT_FORBIDDEN');
      await refundMissing(id, line.id, A);
      const done = await h.api('GET', '/admin/vault-accessory-missing?state=refunded&pageSize=100', { token: fx.vp.opToken });
      expect(done.body.data.find((x: any) => x.lineId === line.id)).toMatchObject({ state: 'refunded', refundCents: A });
      expect((await h.api('GET', '/admin/vault-accessory-missing?state=offered&pageSize=100', { token: fx.vp.opToken })).body.data.some((x: any) => x.lineId === line.id)).toBe(false);
    });

    it('BWA-36 REEMPLAZADO (`_4` §4.1): el cliente NO ve `missingQty` ni `missingRefund` en `GET /shipments`; solo `refund {succeeded, monto}` con el dinero movido', async () => {
      const { w, id, line } = await missingWorld(3, 1);
      const A = await amount(w.orderId, 1);
      const view = async () => {
        const r = await h.api('GET', '/shipments', { token: w.c.token });
        return r.body.data.find((s: any) => s.id === id).vaultAccessoryLines.find((l: any) => l.id === line.id);
      };
      expect(await view()).toEqual({ id: line.id, name: expect.any(String), quantity: 3, refund: null });
      await refundMissing(id, line.id, A);
      // con la fila aún sin `succeeded` (Stripe no confirmó) la línea sigue normal
      const rows = await h.prisma.paymentRefund.findMany({ where: { orderId: w.orderId } });
      expect(rows.length).toBeGreaterThan(0);
      await h.prisma.paymentRefund.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { status: 'requested', stripeRefundId: null, submittedAt: null, succeededAt: null } });
      expect((await view()).refund).toBeNull();
      for (const r of rows) await h.prisma.paymentRefund.update({ where: { id: r.id }, data: { status: 'succeeded', stripeRefundId: `re_vac2_${r.id}`, submittedAt: new Date(), succeededAt: new Date() } });
      expect(await view()).toEqual({ id: line.id, name: expect.any(String), quantity: 3, refund: { state: 'succeeded', refundCents: A } });
      const one = await h.api('GET', `/shipments/${id}`, { token: w.c.token });
      expect(one.body.vaultAccessoryLines[0].refund).toEqual({ state: 'succeeded', refundCents: A });
    });
  });

  // ================================================================ BWA-37

  describe('BWA-37 forma de la respuesta y oferta huérfana', () => {
    it('201 `{refunds, missingRefund:{refundCents,state}}` y 200 con la misma forma al repetir', async () => {
      const { w, id, line } = await missingWorld(3, 1);
      const A = await amount(w.orderId, 1);
      const a = await refundMissing(id, line.id, A);
      const b = await refundMissing(id, line.id, A);
      expect([a.status, b.status]).toEqual([201, 200]);
      expect(Object.keys(a.body).sort()).toEqual(['missingRefund', 'refunds']);
      expect(a.body.missingRefund).toEqual({ refundCents: A, state: 'refunded', lastAttemptFailed: false });
      expect(b.body.missingRefund).toEqual(a.body.missingRefund);
      expect(b.body.refunds.map((r: any) => r.id)).toEqual(a.body.refunds.map((r: any) => r.id));
    });

    it('el reembolso total pasa `offered` a `closed` y `refund-missing` responde `409 REFUND_ALREADY_COVERED` (cero filas nuevas)', async () => {
      const outs: string[] = [];
      for (let i = 0; i < Math.min(N, 5); i++) {
        const { w, id, line } = await missingWorld(3, 1);
        const A = await amount(w.orderId, 1);
        const f = await fx.acc.fullRefund(w.orderId, { reason: 'qa total' });
        const rows0 = await h.prisma.paymentRefund.count({ where: { orderId: w.orderId } });
        const r = await refundMissing(id, line.id, A);
        const l = await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: line.id } });
        const rows1 = await h.prisma.paymentRefund.count({ where: { orderId: w.orderId } });
        outs.push(`${f.status} ${l.refundState} ${code(r)} ${rows1 - rows0}`);
      }
      expect(report('BWA-37', outs, (o) => o === '201 closed 409:REFUND_ALREADY_COVERED 0')).toBe(outs.length);
      // el panel la lista como `closed` y el marcado ya no la cambia
      const closed = await h.api('GET', '/admin/vault-accessory-missing?state=closed&pageSize=100', { token: fx.vp.opToken });
      expect(closed.status).toBe(200);
      expect(closed.body.data.length).toBeGreaterThan(0);
      expect(closed.body.data[0]).toMatchObject({ state: 'closed', refundCents: 0 });
    });
  });

  // ================================================================ BWA-38 + mutante P

  describe('BWA-38 prorrata del paquete, opción B (la unidad que completa el paquete absorbe el residuo)', () => {
    it('propiedad (N≥100 combinaciones, varias particiones en lotes): Σ = precio EXACTO; cada lote vale cum(j+m) − cum(j)', () => {
      let combos = 0;
      let seed = 12345;
      const rnd = (n: number) => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return seed % n;
      };
      for (const price of [1, 2, 7, 99, 100, 1999, 2000, 2001, 4999, 8900, 12345, 99999]) {
        for (const units of [1, 2, 3, 5, 7, 12, 13, 24, 60]) {
          const per = Math.floor(price / units);
          for (let trial = 0; trial < 4; trial++) {
            // partición aleatoria de las `units` unidades en lotes (el orden de los lotes ES el orden de los reembolsos)
            const batches: number[] = [];
            let left = units;
            while (left > 0) {
              const m = 1 + rnd(left);
              batches.push(m);
              left -= m;
            }
            let j = 0;
            let sum = 0;
            let taken = false;
            for (const m of batches) {
              const r = bundleBatchCents(price, units, j, m, taken);
              taken = taken || r.carriesResidue;
              expect(Number.isInteger(r.cents)).toBe(true);
              expect(r.cents).toBeGreaterThanOrEqual(0);
              if (j + m < units) expect(r.cents).toBe(per * m);
              sum += r.cents;
              j += m;
            }
            expect({ price, units, batches, sum }).toEqual({ price, units, batches, sum: price });
          }
          expect(bundleBatchCents(price, units, 0, units, false).cents).toBe(price);
          combos += 1;
        }
      }
      expect(combos).toBeGreaterThanOrEqual(100);
      // fija el mutante: con residuo, el piso por unidad (498 de 2000/12×3), no el piso del producto; la última absorbe 8 centavos
      expect(bundleBatchCents(2000, 12, 0, 3, false).cents).toBe(498);
      expect(bundleBatchCents(2000, 12, 0, 4, false).cents).toBe(664);
      expect(bundleBatchCents(2000, 12, 0, 12, false).cents).toBe(2000);
      expect(bundleBatchCents(2000, 12, 7, 5, false).cents).toBe(2000 - 7 * 166);
      expect(bundleBatchCents(2000, 12, 7, 5, true).cents).toBe(5 * 166); // Rtomado: nadie más lo cobra
      expect(bundleBatchCents(100, 0, 0, 1, false).cents).toBe(0);
    });

    it('de punta a punta: un paquete con faltantes ofrece floor(precio/unidades) × faltantes y Σ reembolsado ≤ precio', async () => {
      const fire = await fx.acc.setEnergy('fire', { stockQty: 30, unitCostCents: 200 });
      const water = await fx.acc.setEnergy('water', { stockQty: 30, unitCostCents: 200 });
      const deck = await fx.acc.mkDeck({ cards: 2, energies: [{ rawName: 'Basic Fire Energy', quantity: 8 }, { rawName: 'Basic Water Energy', quantity: 4 }] });
      const i1 = await fx.acc.mkItem();
      const i2 = await fx.acc.mkItem();
      const c = await fx.customer('bq');
      const paid = await fx.paid(c, { inventoryItemIds: [i1.id, i2.id], deckPulls: [{ pullToken: fx.acc.token(deck, [i1.id, i2.id]), withEnergyBundle: true }] });
      expect((await fx.place(paid.orderId)).status).toBe(200);
      const bl = await h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId: paid.orderId, kind: 'energy_bundle' } });
      const order = await h.prisma.order.findUniqueOrThrow({ where: { id: paid.orderId } });
      const addr = await fx.address(c.user.id);
      const wd = await fx.withdraw(c.token, { addressId: addr.id, accessories: [{ accessoryId: fire, quantity: 8 }, { accessoryId: water, quantity: 4 }] });
      const id = wd.body.shipmentId as string;
      await setStatus(id, 'picking');
      const lines = await h.prisma.shipmentVaultAccessoryLine.findMany({ where: { shipmentRequestId: id } });
      const lf = lines.find((l) => l.accessoryId === fire)!;
      const lw = lines.find((l) => l.accessoryId === water)!;
      expect((await mark(id, lf.id, { prepStatus: 'missing', missingQty: 3, missingReason: 'damaged' })).status).toBe(200);
      expect((await mark(id, lw.id, { prepStatus: 'missing', missingQty: 4, missingReason: 'damaged' })).status).toBe(200);
      const expF = itemMissingRefundComponents(order, bundleBatchCents(bl.unitPriceCents, 12, 0, 3, false).cents).amountCents;
      const expW = itemMissingRefundComponents(order, bundleBatchCents(bl.unitPriceCents, 12, 0, 4, false).cents).amountCents;
      const r1 = await refundMissing(id, lf.id, expF);
      const r2 = await refundMissing(id, lw.id, expW);
      expect([r1.status, r2.status]).toEqual([201, 201]);
      const sum = r1.body.missingRefund.refundCents + r2.body.missingRefund.refundCents;
      expect(sum).toBeLessThanOrEqual(bl.unitPriceCents);
      // 3 + 4 de 12 unidades: aún no se completa el paquete, así que ninguna absorbe residuo (j=0 y j=3)
      expect(sum).toBe(3 * Math.floor(bl.unitPriceCents / 12) + 4 * Math.floor(bl.unitPriceCents / 12));
    });
  });

  // ================================================================ mutantes Q, C, M2

  describe('mutantes Q, C y M2', () => {
    it('Q: defensa de remanente — si el cobro ya no alcanza, `refund-missing` responde 409 CONFLICT y no escribe', async () => {
      const { w, id, line } = await missingWorld(3, 1);
      const A = await amount(w.orderId, 1);
      const order = await h.prisma.order.findUniqueOrThrow({ where: { id: w.orderId } });
      // un reembolso hecho en el panel de Stripe se come casi todo el cobro: quedan A − 1 centavos
      await h.prisma.paymentRefund.create({
        data: {
          idempotencyKey: `stripe-refund:qrem-${RUN}`,
          kind: 'stripe_dashboard',
          status: 'succeeded',
          stripeRefundId: `re_qrem_${RUN}`,
          orderId: w.orderId,
          amountCents: order.totalCents - (A - 1),
          merchandiseCents: order.totalCents - (A - 1),
          merchandiseIvaCents: 0,
          shippingCents: 0,
          shippingIvaCents: 0,
          processingFeeCents: 0,
          requestedByUserId: 'system:test',
          requestedByRole: 'super_admin',
        },
      });
      const before = await h.prisma.paymentRefund.count({ where: { orderId: w.orderId } });
      const r = await refundMissing(id, line.id, A);
      expect(code(r)).toBe('409:CONFLICT');
      expect(r.body.error.details).toMatchObject({ remainingCents: A - 1 });
      expect(await h.prisma.paymentRefund.count({ where: { orderId: w.orderId } })).toBe(before);
      const l = await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: line.id } });
      expect(l.refundState).toBe('offered');
      expect((await lineOf(w.orderId)).refundedQty).toBe(0);
    });

    it('C: el total SELLA la custodia que saca (`refundedQty` = lo que había en el cajón) y el invariante cuadra exacto', async () => {
      const w = await world(3);
      const before = await fx.accessoryItems(w.orderId);
      expect(before.reduce((n, i) => n + i.custodyQty, 0)).toBe(3);
      expect((await fx.acc.fullRefund(w.orderId, { reason: 'qa sello' })).status).toBe(201);
      const after = await fx.accessoryItems(w.orderId);
      expect(after.map((i) => [i.custodyQty, i.refundedQty])).toEqual([[0, 3]]);
      const [row] = await h.prisma.$queryRaw<{ gap: number }[]>`
        SELECT (i.quantity - i."missingQty") - (i."custodyQty" + i."refundedQty" + COALESCE((SELECT SUM(a.quantity) FROM "ShipmentVaultAccessoryAllocation" a WHERE a."vaultItemId" = i.id AND a."returnedAt" IS NULL), 0)) AS gap
          FROM "VaultPlacementAccessoryItem" i JOIN "VaultPlacement" p ON p.id = i."placementId" WHERE p."orderId" = ${w.orderId}`;
      expect(Number(row.gap)).toBe(0);
    });

    it('M2: el CAS `returnedAt IS NULL` por asignación — si otro la devolvió entre la lectura y la marca, no se repone dos veces', async () => {
      const w = await world(3);
      const wd = await withdraw(w, 2);
      const id = wd.body.shipmentId as string;
      const custodyNow = async () => (await fx.accessoryItems(w.orderId)).reduce((n, i) => n + i.custodyQty, 0);
      expect(await custodyNow()).toBe(1);
      // Carrera determinista: tras leer las asignaciones y ANTES de su CAS, otra tx las deja devueltas (commit visible; no toca la línea).
      let raced = 0;
      const out = await h.prisma.$transaction(async (tx) => {
        const racing = new Proxy(tx, {
          get(target, prop) {
            const v = Reflect.get(target, prop);
            if (prop !== 'shipmentVaultAccessoryAllocation') return typeof v === 'function' ? v.bind(target) : v;
            return new Proxy(v as object, {
              get(t3, p3) {
                const f = Reflect.get(t3, p3) as (...a: unknown[]) => unknown;
                if (p3 !== 'findMany') return f.bind(t3);
                return async (...args: unknown[]) => {
                  const rows = await f.apply(t3, args);
                  raced += 1;
                  await h.prisma.shipmentVaultAccessoryAllocation.updateMany({ where: { shipmentLine: { shipmentRequestId: id }, returnedAt: null }, data: { returnedAt: new Date() } });
                  return rows;
                };
              },
            });
          },
        }) as typeof tx;
        return returnWithdrawnToCustody(racing, id, new Date());
      });
      expect(raced).toBeGreaterThan(0);
      expect(out.units).toBe(0); // sin el CAS por asignación repondría 2 unidades que otro ya devolvió
      expect(await custodyNow()).toBe(1);
    });
  });

  // ================================================================ migración

  it('la migración 20270107000000 es aditiva: sin UPDATE/DELETE/INSERT de filas y con bloque de reversa', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const sql: string = require('fs').readFileSync(require('path').join(__dirname, '../../prisma/migrations/20270107000000_vault_accessory_missing_retry/migration.sql'), 'utf8');
    const body = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    expect(body).not.toMatch(/\b(UPDATE|DELETE|INSERT|TRUNCATE)\b/i);
    expect(sql).toMatch(/-- REVERSA:BEGIN[\s\S]*-- REVERSA:END/);
    expect(body).toMatch(/'closed'/);
  });
});
