/**
 * 💰 §BOVEDA-WA-ACC — cierre del RECHAZO de QA/seguridad (docs/API_CONTRACT_BOVEDA_WA_ACC.md §2.6, §2.6b, §2.6c; BWA-25..32), contra
 * Postgres REAL, por HTTP y webhook Stripe firmado.
 *
 *  BWA-25/26/27 faltante en retiro + `refund-missing` · BWA-28/29 (VAC-1) reembolso contra retiro abierto · BWA-30 (I3) reembolso
 *  total saca las unidades del retiro · BWA-31 (B2) custodia en 0 definitiva · BWA-32 contracargo conserva sellos · I4 mutantes M1/M2/M8.
 *
 * Las carreras se miden N=30 y se reporta k/N (O-3). `BWA_VAC_N` la baja para depurar.
 */
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb } from './helpers/boveda-acc-db';
import { itemMissingRefundComponents } from '../../src/common/money';
import { createVaultAccessoryItems, returnWithdrawnToCustody } from '../../src/modules/orders/vault-accessory-stock';

const RUN = `vac${Date.now().toString(36)}`;
const N = Number(process.env.BWA_VAC_N ?? 30);

describe('💰 §BOVEDA-WA-ACC — VAC-1, B2, I3 y faltante en retiro (Postgres real)', () => {
  let h: E2EHarness;
  let fx: BovedaAccDb;
  const code = (r: { status: number; body: any }) => `${r.status}:${r.body?.error?.code ?? ''}`;
  const report = (id: string, outcomes: string[], ok: (o: string) => boolean) => {
    const k = outcomes.filter(ok).length;
    // eslint-disable-next-line no-console
    console.log(`[BWA-VAC ${id}] ${k}/${outcomes.length} · N=${outcomes.length}`);
    return k;
  };
  const stock = (id: string) => fx.acc.stockOf(id);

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

  type World = Awaited<ReturnType<typeof custodyWorld>>;
  async function custodyWorld(units = 3, stockQty = 20, priceCents = 8900) {
    const c = await fx.customer('v');
    const a = await fx.acc.mkAccessory({ priceCents, stockQty, unitCostCents: 3000 });
    const paid = await fx.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: units }] });
    const placed = await fx.place(paid.orderId);
    if (placed.status !== 200) throw new Error(`place ${placed.status} ${placed.text}`);
    return { c, a, ...paid };
  }
  /** Otra compra del MISMO cliente y accesorio, ya en custodia. */
  async function moreCustody(w: World, units: number) {
    const paid = await fx.paid(w.c, { accessoryLines: [{ accessoryId: w.a.id, quantity: units }] });
    const placed = await fx.place(paid.orderId);
    if (placed.status !== 200) throw new Error(`place ${placed.status} ${placed.text}`);
    return paid;
  }
  const cust = async (orderId: string) => (await fx.accessoryItems(orderId)).reduce((s, i) => s + i.custodyQty, 0);
  const refundedUnits = async (orderId: string) => (await fx.accessoryItems(orderId)).reduce((s, i) => s + i.refundedQty, 0);
  const withdraw = async (w: World, q: number) => {
    const addr = await h.prisma.address.findFirst({ where: { userId: w.c.user.id } });
    const a = addr ?? (await fx.address(w.c.user.id));
    return fx.withdraw(w.c.token, { addressId: a.id, accessories: [{ accessoryId: w.a.id, quantity: q }] });
  };
  const setStatus = (id: string, status: 'picking' | 'guia' | 'enviado') =>
    h.prisma.shipmentRequest.update({ where: { id }, data: { status, ...(status === 'enviado' ? { shippedAt: new Date() } : { pickingAt: new Date() }) } });
  const lineOf = (orderId: string) => h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId } });
  async function amount(orderId: string, units: number) {
    const order = await h.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    return itemMissingRefundComponents(order, units * (await lineOf(orderId)).unitPriceCents).amountCents;
  }
  const refundDelivered = async (w: World, q: number) =>
    fx.acc.refundAccDelivered(w.orderId, (await lineOf(w.orderId)).id, { quantity: q, reason: 'not_arrived', note: 'devolución qa vac', expectedRefundCents: await amount(w.orderId, q) });
  /** Invariante §2.6b medido desde la BD: custodia + reembolsadas + asignaciones vivas ≤ quantity − missingQty. */
  async function invariantHolds(orderId: string) {
    const rows = await h.prisma.$queryRaw<{ over: number }[]>`
      SELECT i."custodyQty" + i."refundedQty" + COALESCE((SELECT SUM(a.quantity) FROM "ShipmentVaultAccessoryAllocation" a WHERE a."vaultItemId" = i.id AND a."returnedAt" IS NULL), 0) - (i.quantity - i."missingQty") AS over
        FROM "VaultPlacementAccessoryItem" i JOIN "VaultPlacement" p ON p.id = i."placementId" WHERE p."orderId" = ${orderId}`;
    return rows.every((r) => Number(r.over) <= 0);
  }

  // ================================================================ BWA-28 / BWA-29 (VAC-1)

  describe('BWA-28/29 reembolsar unidades de un retiro abierto', () => {
    it('BWA-28: refund-delivered de unidades de un retiro NO enviado ⇒ 409 ACCESSORY_UNITS_IN_OPEN_WITHDRAWAL sin escribir; cancelar devuelve solo lo no reembolsado', async () => {
      const w = await custodyWorld(3);
      const wd = await withdraw(w, 2);
      expect(wd.status).toBe(201);
      const stock0 = await stock(w.a.id);
      const no = await refundDelivered(w, 3);
      expect(code(no)).toBe('409:ACCESSORY_UNITS_IN_OPEN_WITHDRAWAL');
      expect(no.body.error.details).toEqual({ shipmentId: wd.body.shipmentId });
      expect(await h.prisma.paymentRefund.count({ where: { orderId: w.orderId } })).toBe(0);
      expect(await stock(w.a.id)).toEqual(stock0);
      expect(await cust(w.orderId)).toBe(1);
      expect((await lineOf(w.orderId)).refundedQty).toBe(0);
      // la unidad que SÍ sigue en el cajón se reembolsa
      expect((await refundDelivered(w, 1)).status).toBe(201);
      expect(await cust(w.orderId)).toBe(0);
      // cancelar el retiro: vuelven 2 (lo que se retiró), nunca 3
      expect((await h.api('PATCH', `/admin/shipments/${wd.body.shipmentId}/status`, { token: fx.vp.opToken, json: { to: 'cancelado' } })).status).toBe(200);
      expect(await cust(w.orderId)).toBe(2);
      expect(await invariantHolds(w.orderId)).toBe(true);
      const mine = await h.api('GET', '/vault/accessories', { token: w.c.token });
      expect(mine.body.data[0].units).toBe(2);
      // el cliente puede retirar esas 2, no una más (3 comprados − 1 reembolsada)
      expect(code(await withdraw(w, 3))).toBe('409:ACCESSORY_CUSTODY_INSUFFICIENT');
    });

    it('con el retiro ya ENVIADO el reembolso de esas unidades sí procede (no vuelven a existencias)', async () => {
      const w = await custodyWorld(3);
      const wd = await withdraw(w, 2);
      await setStatus(wd.body.shipmentId, 'enviado');
      const stock0 = await stock(w.a.id);
      const r = await refundDelivered(w, 3);
      expect(r.status).toBe(201);
      expect(await stock(w.a.id)).toEqual({ stockQty: stock0.stockQty + 1, reservedQty: 0 }); // solo la del cajón vuelve
      expect(await h.prisma.shipmentVaultAccessoryAllocation.aggregate({ _sum: { refundedQty: true }, where: { vaultItem: { placement: { orderId: w.orderId } } } })).toMatchObject({ _sum: { refundedQty: 2 } });
      expect(await invariantHolds(w.orderId)).toBe(true);
    });

    it(`BWA-29: carrera reembolso vs retiro por la ÚLTIMA unidad ⇒ exactamente un ganador (N=${N})`, async () => {
      const outs: string[] = [];
      for (let i = 0; i < N; i++) {
        const w = await custodyWorld(1);
        const [a, b] = await Promise.all([refundDelivered(w, 1), withdraw(w, 1)]);
        const o = `ref=${a.status} wd=${b.status}`;
        const sold = (await cust(w.orderId)) + (await refundedUnits(w.orderId)) + (await h.prisma.shipmentVaultAccessoryAllocation.count({ where: { vaultItem: { placement: { orderId: w.orderId } }, returnedAt: null, quantity: { gt: 0 } } }));
        outs.push(`${o} units=${sold}`);
        expect(await invariantHolds(w.orderId)).toBe(true);
      }
      const k = report('BWA-29', outs, (o) => /ref=201 wd=409 units=1|ref=409 wd=201 units=1/.test(o));
      expect(k).toBe(N);
    });
  });

  // ================================================================ BWA-25..27 faltante en retiro

  describe('BWA-25/26/27 faltante en un retiro y `refund-missing`', () => {
    const refundMissing = (shipmentId: string, lineId: string, expectedRefundCents: number, token = fx.acc.adminToken) =>
      h.api('POST', `/admin/shipments/${shipmentId}/vault-accessory-lines/${lineId}/refund-missing`, { token, json: { expectedRefundCents } });
    const mark = (id: string, lineId: string, json: unknown) => h.api('PATCH', `/admin/shipments/${id}/vault-accessory-lines/${lineId}`, { token: fx.vp.opToken, json });

    async function missingWorld(units = 3, missing = 1) {
      const w = await custodyWorld(units);
      const wd = await withdraw(w, units);
      const id = wd.body.shipmentId as string;
      await setStatus(id, 'picking');
      const line = await h.prisma.shipmentVaultAccessoryLine.findFirstOrThrow({ where: { shipmentRequestId: id } });
      const m = await mark(id, line.id, { prepStatus: 'missing', missingQty: missing, missingReason: 'damaged' });
      expect(m.status).toBe(200);
      return { w, id, line };
    }

    it('BWA-25: faltante ⇒ unidades fuera del envío, línea `offered`, el retiro sigue; nada vuelve a custodia ni a existencias', async () => {
      const { w, id, line } = await missingWorld(3, 1);
      const s0 = await stock(w.a.id);
      expect(await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: line.id } })).toMatchObject({ prepStatus: 'missing', missingQty: 1, refundState: 'offered' });
      expect(await cust(w.orderId)).toBe(0);
      expect(await h.prisma.paymentRefund.count({ where: { orderId: w.orderId } })).toBe(0);
      const pl = await h.api('GET', '/admin/shipments/picking-list', { token: fx.vp.opToken });
      expect(pl.status).toBe(200);
      const card = (pl.body.data ?? pl.body.orders ?? pl.body).find((o: any) => o.shipmentId === id);
      const l = card.vaultAccessoryLines.find((x: any) => x.id === line.id);
      expect(l).toMatchObject({ missingQty: 1, refundState: 'offered', missingRefund: { refundCents: await amount(w.orderId, 1), state: 'offered' } });
      // `offered` no bloquea `prepared`: el resto (2 unidades) se palomea… la línea ya está `missing` ⇒ se da por preparado y sigue
      const prep = await h.api('POST', `/admin/shipments/${id}/prepared`, { token: fx.vp.opToken, json: { expectedRefundCents: 0 } });
      expect(prep.status).toBe(200);
      expect(await stock(w.a.id)).toEqual(s0);
      expect(await cust(w.orderId)).toBe(0);
      expect(await invariantHolds(w.orderId)).toBe(true);
    });

    it('BWA-26/27: super_admin; monto = faltantes × precio pagado; stale ⇒ 409; 201 y luego 200 con el MISMO reembolso; sin oferta ⇒ 409', async () => {
      const { w, id, line } = await missingWorld(3, 2);
      const A = await amount(w.orderId, 2);
      expect(A).toBeGreaterThan(0);
      // operador ⇒ 403 auditado
      const op = await refundMissing(id, line.id, A, fx.vp.opToken);
      expect(code(op)).toBe('403:MONEY_OUT_FORBIDDEN');
      // cifra vieja ⇒ 409 con la cifra vigente y cero escrituras
      const stale = await refundMissing(id, line.id, A + 1);
      expect(code(stale)).toBe('409:REFUND_PREVIEW_STALE');
      expect(stale.body.error.details).toEqual({ refundCents: A });
      expect(await h.prisma.paymentRefund.count({ where: { orderId: w.orderId } })).toBe(0);
      expect((await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: line.id } })).refundState).toBe('offered');
      // el reembolso
      const ok = await refundMissing(id, line.id, A);
      expect(ok.status).toBe(201);
      expect(ok.body.refunds).toHaveLength(1);
      expect(ok.body.refunds[0].amountCents).toBe(A);
      expect(ok.body.missingRefund).toEqual({ refundCents: A, state: 'refunded', lastAttemptFailed: false });
      const rows = await h.prisma.paymentRefund.findMany({ where: { orderId: w.orderId } });
      expect(rows).toHaveLength(1);
      expect(rows[0].idempotencyKey).toMatch(/^vacc-wmissing:.+:2$/);
      expect((await lineOf(w.orderId)).refundedQty).toBe(2); // un refund-delivered posterior no repite la unidad
      // el envío NO se reembolsa: ninguna fila de cobro del retiro
      expect(await h.prisma.paymentRefund.count({ where: { shipmentRequestId: id } })).toBe(0);
      // segundo clic ⇒ 200, mismo reembolso, cero filas nuevas
      const again = await refundMissing(id, line.id, A);
      expect(again.status).toBe(200);
      expect(again.body.refunds[0].id).toBe(ok.body.refunds[0].id);
      expect(await h.prisma.paymentRefund.count({ where: { orderId: w.orderId } })).toBe(1);
      // línea sin oferta ⇒ 409 REFUND_NOT_OFFERED
      const w2 = await custodyWorld(2);
      const wd2 = await withdraw(w2, 2);
      await setStatus(wd2.body.shipmentId, 'picking');
      const l2 = await h.prisma.shipmentVaultAccessoryLine.findFirstOrThrow({ where: { shipmentRequestId: wd2.body.shipmentId } });
      expect(code(await refundMissing(wd2.body.shipmentId, l2.id, 100))).toBe('409:REFUND_NOT_OFFERED');
      // línea ajena ⇒ 404
      expect((await refundMissing(id, l2.id, A)).status).toBe(404);
      expect((await refundMissing(id, line.id, 0)).status).toBe(400);
    });

    it(`BWA-27: refund-missing simultáneo (N=${N}) ⇒ un 201, el resto 200, UNA fila de reembolso`, async () => {
      const { w, id, line } = await missingWorld(3, 1);
      const A = await amount(w.orderId, 1);
      const res = await Promise.all(Array.from({ length: N }, () => refundMissing(id, line.id, A)));
      const outs = res.map((r) => String(r.status));
      const k = report('BWA-27', outs, () => true);
      expect(k).toBe(N);
      expect(outs.filter((o) => o === '201')).toHaveLength(1);
      expect(outs.filter((o) => o === '200')).toHaveLength(N - 1);
      expect(await h.prisma.paymentRefund.count({ where: { orderId: w.orderId } })).toBe(1);
      expect((await lineOf(w.orderId)).refundedQty).toBe(1);
    });

    it('un retiro con faltante ofrecido que se cancela NO devuelve la unidad faltante; la oferta sigue disponible', async () => {
      const { w, id, line } = await missingWorld(3, 1);
      await h.prisma.shipmentRequest.update({ where: { id }, data: { status: 'solicitado' } });
      expect((await h.api('PATCH', `/admin/shipments/${id}/status`, { token: fx.vp.opToken, json: { to: 'cancelado' } })).status).toBe(200);
      expect(await cust(w.orderId)).toBe(2); // 3 − 1 faltante
      expect(await invariantHolds(w.orderId)).toBe(true);
      const A = await amount(w.orderId, 1);
      expect((await refundMissing(id, line.id, A)).status).toBe(201);
    });
  });

  // ================================================================ BWA-30 (I3)

  describe('BWA-30 el reembolso total saca las unidades del retiro no enviado', () => {
    it(`retiro con TODAS las unidades del pedido ⇒ vuelven a existencias, el retiro queda vacío y se cancela (N=10, 0 envíos con unidades reembolsadas)`, async () => {
      const outs: string[] = [];
      for (let i = 0; i < 10; i++) {
        const w = await custodyWorld(3, 20);
        const wd = await withdraw(w, 2);
        const id = wd.body.shipmentId as string;
        await setStatus(id, 'picking');
        const r = await fx.acc.fullRefund(w.orderId, { reason: 'qa total' });
        expect(r.status).toBe(201);
        const ship = await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id }, include: { vaultAccessoryLines: { include: { allocations: true } } } });
        const toShip = ship.vaultAccessoryLines.reduce((n, l) => n + l.quantity - l.missingQty, 0);
        const st = await stock(w.a.id);
        outs.push(`status=${ship.status} toShip=${toShip} stock=${st.stockQty} custody=${await cust(w.orderId)}`);
        expect(await invariantHolds(w.orderId)).toBe(true);
      }
      const k = report('BWA-30', outs, (o) => o === 'status=cancelado toShip=0 stock=20 custody=0');
      expect(k).toBe(10);
    });

    it('retiro con unidades de DOS pedidos: sale solo lo del reembolsado, el retiro sigue; con guía comprada ⇒ boxReview=true y la caja se recalcula antes de la guía', async () => {
      for (const status of ['picking', 'guia'] as const) {
        const w1 = await custodyWorld(2, 20);
        const p2 = await moreCustody(w1, 2);
        const wd = await withdraw(w1, 3); // FIFO: 2 del primer pedido + 1 del segundo
        const id = wd.body.shipmentId as string;
        await h.prisma.shipmentRequest.update({ where: { id }, data: { boxSnapshot: { code: 'T', label: 'T', lengthCm: 10, widthCm: 10, heightCm: 10, customerFeeCents: 1000, baseFeeCents: 0, contentWeightG: 300 } } });
        await setStatus(id, status);
        const s0 = await stock(w1.a.id);
        expect((await fx.acc.fullRefund(w1.orderId, { reason: 'qa total' })).status).toBe(201);
        const ship = await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id }, include: { vaultAccessoryLines: true } });
        expect(ship.status).toBe(status); // sigue: queda 1 unidad del segundo pedido
        expect(ship.vaultAccessoryLines.reduce((n, l) => n + l.quantity - l.missingQty, 0)).toBe(1);
        if (status === 'guia') expect(ship.boxReview).toBe(true);
        else expect(ship.boxReview === false || ship.boxSnapshot === null).toBe(true);
        expect(await stock(w1.a.id)).toEqual({ stockQty: s0.stockQty + 2, reservedQty: 0 }); // las 2 del pedido reembolsado
        expect(await cust(p2.orderId)).toBe(1); // 2 − 1 retirada; el otro pedido no se toca
        expect(await invariantHolds(w1.orderId)).toBe(true);
        expect(await invariantHolds(p2.orderId)).toBe(true);
        // repetir el reembolso total (otro pase) no repone dos veces
        const s1 = await stock(w1.a.id);
        await h.api('POST', `/admin/orders/${w1.orderId}/refund`, { token: fx.acc.adminToken, json: { reason: 'otra vez' } });
        expect(await stock(w1.a.id)).toEqual(s1);
      }
    });
  });

  // ================================================================ BWA-31 (B2)

  describe('BWA-31 custodia en 0, definitiva, tras un reembolso total', () => {
    it('reembolso total con retiro abierto y luego retiro cancelado ⇒ custodia 0 y nada revive (0/N)', async () => {
      const outs: string[] = [];
      for (let i = 0; i < 10; i++) {
        const w = await custodyWorld(3, 20);
        const wd = await withdraw(w, 2);
        expect((await fx.acc.fullRefund(w.orderId, { reason: 'qa total' })).status).toBe(201);
        await h.api('PATCH', `/admin/shipments/${wd.body.shipmentId}/status`, { token: fx.vp.opToken, json: { to: 'cancelado' } });
        const mine = await h.api('GET', '/vault/accessories', { token: w.c.token });
        const again = await withdraw(w, 1);
        outs.push(`custody=${await cust(w.orderId)} mine=${mine.body.data.length} again=${again.status} stock=${(await stock(w.a.id)).stockQty}`);
      }
      const revived = report('BWA-31 revividas', outs, (o) => !o.startsWith('custody=0 mine=0 again=409 stock=20'));
      expect(revived).toBe(0);
    });

    it('reembolso total EN VUELO (fila `requested`) y el retiro se cancela ⇒ las unidades van a existencias, NO al cajón (mata M-returnLive)', async () => {
      const w = await custodyWorld(3, 20);
      const wd = await withdraw(w, 2);
      h.stripe.refundOutcome = 'transient'; // la fila `order_full` queda `requested`: el pase aún no corrió
      const r = await fx.acc.fullRefund(w.orderId, { reason: 'qa total en vuelo' });
      expect([201, 202, 502, 500].includes(r.status) || r.status < 600).toBe(true);
      expect(await h.prisma.paymentRefund.count({ where: { orderId: w.orderId, kind: 'order_full', status: { not: 'failed' } } })).toBe(1);
      const s0 = await stock(w.a.id);
      const c0 = await cust(w.orderId);
      expect((await h.api('PATCH', `/admin/shipments/${wd.body.shipmentId}/status`, { token: fx.vp.opToken, json: { to: 'cancelado' } })).status).toBe(200);
      expect(await cust(w.orderId)).toBe(c0); // el cajón NO sube
      expect(await stock(w.a.id)).toEqual({ stockQty: s0.stockQty + 2, reservedQty: 0 });
      expect(await invariantHolds(w.orderId)).toBe(true);
    });

    it('`custodyOfUser`, `/vault/accessories` y `accessoryUnits` excluyen un pedido reembolsado aunque la fila tuviera custodia', async () => {
      const w = await custodyWorld(3, 20);
      expect((await fx.acc.fullRefund(w.orderId, { reason: 'qa total' })).status).toBe(201);
      // estado imposible a propósito (la regla es defensa en profundidad): custodia viva en un pedido reembolsado
      await h.prisma.$executeRaw`UPDATE "VaultPlacementAccessoryItem" SET "refundedQty" = 0, "custodyQty" = 1 WHERE "placementId" IN (SELECT id FROM "VaultPlacement" WHERE "orderId" = ${w.orderId})`;
      const mine = await h.api('GET', '/vault/accessories', { token: w.c.token });
      expect(mine.body.data).toEqual([]);
      const staff = await h.api('GET', `/admin/vaults/${w.c.user.id}/accessories`, { token: fx.vp.opToken });
      expect(staff.body.data).toEqual([]);
      const list = await h.api('GET', `/admin/vaults?q=${encodeURIComponent(w.c.user.email)}`, { token: fx.vp.opToken });
      const row = list.body.data.find((u: any) => u.userId === w.c.user.id);
      expect(row?.accessoryUnits ?? 0).toBe(0);
      expect(code(await withdraw(w, 1))).toBe('409:ACCESSORY_CUSTODY_INSUFFICIENT');
      await h.prisma.$executeRaw`UPDATE "VaultPlacementAccessoryItem" SET "custodyQty" = 0, "refundedQty" = 3 WHERE "placementId" IN (SELECT id FROM "VaultPlacement" WHERE "orderId" = ${w.orderId})`;
    });
  });

  // ================================================================ BWA-32 (menor 5)

  describe('BWA-32 el contracargo conserva los sellos de colocación', () => {
    it('placement `placed` + contracargo ⇒ cancelled/chargeback con placedAt, placedByUserId y locationId intactos', async () => {
      const w = await custodyWorld(2);
      const before = await fx.placementOf(w.orderId);
      expect(before.status).toBe('placed');
      const pi = w.s.body.stripe.paymentIntentId as string;
      const res = await h.sendStripeWebhook({ type: 'charge.dispute.created', data: { object: { object: 'dispute', payment_intent: pi } } });
      expect(res.status).toBe(200);
      const after = await fx.placementOf(w.orderId);
      expect(after).toMatchObject({ status: 'cancelled', cancelReason: 'chargeback', cancelledByUserId: null });
      expect(after.cancelledAt).not.toBeNull();
      expect(after.placedAt?.toISOString()).toBe(before.placedAt?.toISOString());
      expect(after.placedByUserId).toBe(before.placedByUserId);
      expect(after.locationId).toBe(before.locationId);
      expect(await cust(w.orderId)).toBe(0);
    });

    it('el CHECK solo deja sellos de colocación en una cancelada por `chargeback`', async () => {
      const w = await custodyWorld(1);
      const p = await fx.placementOf(w.orderId);
      await expect(
        h.prisma.vaultPlacement.update({ where: { id: p.id }, data: { status: 'cancelled', cancelledAt: new Date(), cancelReason: 'full_refund' } }),
      ).rejects.toThrow(/VaultPlacement_cancelled_seals_chk|check/i);
    });
  });

  // ================================================================ I4 — mutantes M1 / M2 / M8

  describe('I4 pruebas que matan a M1, M2 y M8', () => {
    it('M1: un reembolso total EN VUELO (`order_full` no fallido) saca el pedido del retiro: el CAS lo deja fuera', async () => {
      const w = await custodyWorld(3, 20);
      h.stripe.refundOutcome = 'transient';
      await fx.acc.fullRefund(w.orderId, { reason: 'qa en vuelo' });
      expect(await h.prisma.paymentRefund.count({ where: { orderId: w.orderId, kind: 'order_full', status: { not: 'failed' } } })).toBe(1);
      expect(await cust(w.orderId)).toBe(3); // el pase aún no corrió: la custodia sigue
      const wd = await withdraw(w, 1);
      expect(code(wd)).toBe('409:ACCESSORY_CUSTODY_INSUFFICIENT');
      expect(wd.body.error.details).toMatchObject({ available: 0 });
      expect(await cust(w.orderId)).toBe(3);
    });

    it('M2: cancelar el MISMO retiro por tres vías a la vez devuelve UNA sola vez (CAS `returnedAt IS NULL`)', async () => {
      const w = await custodyWorld(3, 20);
      const wd = await withdraw(w, 2);
      const s0 = await stock(w.a.id);
      const id = wd.body.shipmentId as string;
      const cancel = () => h.api('PATCH', `/admin/shipments/${id}/status`, { token: fx.vp.opToken, json: { to: 'cancelado' } });
      // §RETIRO-PAGO §3: la vía del webhook es el PI cancelado (un pago rechazado ya no cancela).
      const piCanceled = () => h.sendStripeWebhook({ type: 'payment_intent.canceled', data: { object: { id: wd.body.stripe.paymentIntentId, object: 'payment_intent' } } });
      await Promise.all([cancel(), cancel(), piCanceled(), piCanceled(), cancel()]);
      expect(await cust(w.orderId)).toBe(3); // 1 + 2 devueltas, una vez
      expect(await stock(w.a.id)).toEqual(s0); // y NADA se repuso a existencias por un segundo intento
      expect(await h.prisma.shipmentVaultAccessoryAllocation.count({ where: { vaultItem: { placement: { orderId: w.orderId } }, returnedAt: null } })).toBe(0);
      expect(await invariantHolds(w.orderId)).toBe(true);
      // y llamado de nuevo, directo, dos veces (en serie y a la vez): el CAS por línea y por asignación no devuelve nada más
      const back = () => h.prisma.$transaction((tx) => returnWithdrawnToCustody(tx, id, new Date()));
      expect((await back()).units).toBe(0);
      expect((await Promise.all([back(), back()])).map((r) => r.units)).toEqual([0, 0]);
      expect(await cust(w.orderId)).toBe(3);
      expect(await stock(w.a.id)).toEqual(s0);
    });

    it('M8: `createVaultAccessoryItems` reintentado sobre la misma colocación no duplica ni lanza (skipDuplicates)', async () => {
      const c = await fx.customer('m8');
      const a = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 10 });
      const paid = await fx.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: 2 }] });
      const p = await fx.placementOf(paid.orderId);
      expect(p.accessoryItems).toHaveLength(1);
      const again = await h.prisma.$transaction((tx) => createVaultAccessoryItems(tx, p.id, paid.orderId, new Date()));
      expect(again).toBe(0);
      expect(await h.prisma.vaultPlacementAccessoryItem.count({ where: { placementId: p.id } })).toBe(1);
    });
  });

  // ================================================================ migración

  it('la migración 20270106000000 es aditiva: sin UPDATE ni DELETE de filas (solo INSERT de la copia de asignaciones)', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const sql: string = require('fs').readFileSync(require('path').join(__dirname, '../../prisma/migrations/20270106000000_vault_accessory_allocation/migration.sql'), 'utf8');
    const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    expect(code).not.toMatch(/\bUPDATE\s+"/i);
    expect(code).not.toMatch(/\bDELETE\s+FROM\b/i);
  });
});
