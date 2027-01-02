/**
 * 💰 §RETIRO-PAGO §7 (docs/API_CONTRACT_RETIRO_PAGO.md) — el retiro sin pagar sigue a la compra, contra Postgres REAL, por HTTP y
 * webhook Stripe FIRMADO. Criterios RP-14..18. Carreras: N rondas (`RP_RACE_N`, por defecto 30), se reporta k/N y el reparto.
 */
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb } from './helpers/boveda-acc-db';
import { ShipPrepDb } from './helpers/ship-prep-db';
import { OrderReservationSweepJobService } from '../../src/jobs/order-reservation-sweep.service';

const RUN = `rpc${Date.now().toString(36)}`;
const N = Number(process.env.RP_RACE_N ?? 30);

describe('💰 §RETIRO-PAGO §7 — el retiro sin pagar sigue a la compra (Postgres real)', () => {
  let h: E2EHarness;
  let db: ShipPrepDb;
  let fx: BovedaAccDb;
  const code = (r: { status: number; body: any }) => `${r.status}:${r.body?.error?.code ?? ''}`;

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    db = new ShipPrepDb(h, RUN);
    await db.init();
    fx = new BovedaAccDb(h, RUN);
    await fx.init();
  });
  afterAll(async () => {
    // Primero las piezas de `db` (las del cliente de `fx` incluidas), después los usuarios.
    await db?.cleanup();
    await fx?.cleanup();
    await h?.close();
  });
  beforeEach(() => {
    h.stripe.refundCreateCalls.length = 0;
    h.stripe.refundOutcome = 'ok';
    h.stripe.cancelOutcome = 'canceled';
  });

  const pay = (id: string, token: string) => h.api('POST', `/shipments/${id}/payment`, { token });
  const row = (id: string) => h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id } });
  const succeeded = (pi: string, cents: number) =>
    h.sendStripeWebhook({ type: 'payment_intent.succeeded', data: { object: { id: pi, object: 'payment_intent', amount: cents, amount_received: cents, currency: 'mxn' } } });
  const dispute = (pi: string) => h.sendStripeWebhook({ type: 'charge.dispute.created', data: { object: { object: 'dispute', payment_intent: pi } } });
  const sweep = () => h.app.get(OrderReservationSweepJobService).run();
  const shipmentRefunds = (id: string) => h.prisma.paymentRefund.findMany({ where: { shipmentRequestId: id } });

  /** Cliente con una compra a bóveda por carta (`n` compras) y su retiro SIN pagar con las primeras `take`. */
  async function world(n = 2, take = n) {
    const u = await db.mkUser('Retiro');
    const drawer = await db.mkDrawer();
    const buys = [];
    for (let i = 0; i < n; i++) buys.push(await db.mkVaultOrder(u.id, { prices: [50000], placement: 'placed', locationId: drawer.id }));
    const token = await db.loginCustomer(u.email!);
    const addr = await db.mkAddress(u.id);
    const ids = buys.slice(0, take).map((b) => b.pieces[0].id);
    const r = await db.createShipment(token, { inventoryItemIds: ids, addressId: addr.id });
    if (r.status !== 201) throw new Error(`withdraw ${r.status} ${JSON.stringify(r.body)}`);
    h.stripe.chargedByIntent.set(r.body.stripe.paymentIntentId, r.body.breakdown.totalCents);
    return { u, token, addr, buys, id: r.body.shipmentId as string, pi: r.body.stripe.paymentIntentId as string, total: r.body.breakdown.totalCents as number };
  }

  it('RP-14 (reembolso total M3) — retiro con cartas de dos compras + accesorios de una tercera: se cancela ENTERO, PI anulado, accesorios a custodia UNA vez y la otra carta se vuelve a pedir', async () => {
    const c = await fx.customer('m3');
    const a = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 20, unitCostCents: 3000 });
    const acc = await fx.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: 3 }] });
    expect((await fx.place(acc.orderId)).status).toBe(200);
    const custody = async () => (await fx.accessoryItems(acc.orderId))[0].custodyQty;
    const drawer = await db.mkDrawer();
    const b1 = await db.mkVaultOrder(c.user.id, { prices: [50000], placement: 'placed', locationId: drawer.id });
    const b2 = await db.mkVaultOrder(c.user.id, { prices: [30000], placement: 'placed', locationId: drawer.id });
    const addr = await fx.address(c.user.id);
    const w = await fx.withdraw(c.token, { addressId: addr.id, inventoryItemIds: [b1.pieces[0].id, b2.pieces[0].id], accessories: [{ accessoryId: a.id, quantity: 2 }] });
    expect(w.status).toBe(201);
    expect(await custody()).toBe(1);
    const pi = w.body.stripe.paymentIntentId as string;

    const r = await db.m3Refund(b1.order.id, { reason: 'cobro duplicado', confirmPiecesWithCustomer: true });
    expect(r.status).toBe(201);
    expect(await row(w.body.shipmentId)).toMatchObject({ status: 'cancelado', cancelReason: 'emptied_by_refund', pickingAt: null });
    expect(h.stripe.canceledIntents).toContain(pi);
    expect(await custody()).toBe(3);
    expect(await shipmentRefunds(w.body.shipmentId)).toHaveLength(0); // no hubo cobro
    await h.sendStripeWebhook({ type: 'payment_intent.canceled', data: { object: { id: pi, object: 'payment_intent' } } });
    await sweep();
    expect(await custody()).toBe(3);
    expect((await fx.withdraw(c.token, { addressId: addr.id, inventoryItemIds: [b2.pieces[0].id] })).status).toBe(201);
  });

  it.each([
    ['charge.refunded total', 'emptied_by_refund', (b: any) => db.chargeRefunded(b.pi, b.order.totalCents)],
    ['contracargo', 'emptied_by_chargeback', (b: any) => dispute(b.pi)],
  ])('RP-14 (%s) ⇒ retiro `cancelado` (%s), PI anulado, la otra carta queda libre', async (_n, reason, undo) => {
    const w = await world(2);
    expect((await undo(w.buys[0])).status).toBe(200);
    expect(await row(w.id)).toMatchObject({ status: 'cancelado', cancelReason: reason, pickingAt: null });
    expect(h.stripe.canceledIntents).toContain(w.pi);
    expect(await shipmentRefunds(w.id)).toHaveLength(0);
    expect((await db.createShipment(w.token, { inventoryItemIds: [w.buys[1].pieces[0].id], addressId: w.addr.id })).status).toBe(201);
    // Un cobro que llegue después se devuelve completo, una vez.
    await succeeded(w.pi, w.total);
    await succeeded(w.pi, w.total);
    expect(h.stripe.refundCreateCalls.filter((c) => c.paymentIntentId === w.pi).map((c) => c.amountCents)).toEqual([w.total]);
    expect((await row(w.id)).status).toBe('cancelado');
  });

  it('RP-14 (`reclaim-vault`) — compra sellada sin haber reclamado la carta ⇒ el reclamo cierra el retiro sin pagar y anula su PI (post-commit)', async () => {
    const w = await world(1);
    await h.prisma.order.update({ where: { id: w.buys[0].order.id }, data: { status: 'refunded', refundedAt: new Date(), fullRefundClosedAt: new Date() } });
    const r = await db.reclaimVault(w.buys[0].order.id, { confirmUnpacked: false, note: 'reclamo de prueba' });
    expect(r.status).toBe(200);
    expect(await row(w.id)).toMatchObject({ status: 'cancelado', cancelReason: 'emptied_by_refund' });
    expect(h.stripe.canceledIntents).toContain(w.pi);
  });

  it('RP-15 — retiro ya atorado: `payment` responde 409 y lo cancela; PI en proceso ⇒ `processing` sin escribir; sin clic, lo cierra el barrido (y reintenta si Stripe falla)', async () => {
    const undone = (orderId: string) => h.prisma.order.update({ where: { id: orderId }, data: { status: 'refunded', refundedAt: new Date() } });
    const a = await world(2);
    await undone(a.buys[0].order.id);
    h.stripe.piStatus.set(a.pi, 'processing');
    expect((await pay(a.id, a.token)).body).toEqual({ shipmentId: a.id, totalCents: a.total, state: 'processing', stripe: null });
    expect((await row(a.id)).status).toBe('solicitado');
    h.stripe.piStatus.delete(a.pi);
    const r = await pay(a.id, a.token);
    expect(code(r)).toBe('409:SHIPMENT_NOT_PAYABLE');
    expect(r.body.error.details).toEqual({ status: 'cancelado' });
    expect(await row(a.id)).toMatchObject({ status: 'cancelado', cancelReason: 'emptied_by_refund' });
    expect(h.stripe.canceledIntents).toContain(a.pi);

    const b = await world(1);
    await undone(b.buys[0].order.id);
    h.stripe.cancelOutcome = 'throws-unknown';
    await sweep();
    expect((await row(b.id)).status).toBe('solicitado');
    h.stripe.cancelOutcome = 'canceled';
    await sweep();
    expect(await row(b.id)).toMatchObject({ status: 'cancelado', cancelReason: 'emptied_by_refund' });
    expect(h.stripe.canceledIntents).toContain(b.pi);
  });

  it(`RP-15 — un retiro SANO sin pagar sobrevive a ${N} corridas del barrido, sin tocar Stripe`, async () => {
    const w = await world(2);
    const before = await row(w.id);
    const calls = h.stripe.callLog.length;
    for (let i = 0; i < N; i++) await sweep();
    expect(await row(w.id)).toEqual(before);
    expect(h.stripe.callLog.slice(calls).filter((c) => c.endsWith(w.pi))).toEqual([]);
    expect((await pay(w.id, w.token)).body.state).toBe('payable');
  });

  it('RP-15/16 — carta perdida que SIGUE siendo del cliente: `succeeded` NO reembolsa (pasa a `picking`); sin cobro, no es retirable y se cancela sin motivo', async () => {
    const a = await world(1);
    await h.prisma.inventoryItem.update({ where: { id: a.buys[0].pieces[0].id }, data: { status: 'lost' } });
    expect((await succeeded(a.pi, a.total)).status).toBe(200);
    expect((await row(a.id)).status).toBe('picking');
    expect(h.stripe.refundCreateCalls.filter((c) => c.paymentIntentId === a.pi)).toHaveLength(0);

    const b = await world(1);
    await h.prisma.inventoryItem.update({ where: { id: b.buys[0].pieces[0].id }, data: { status: 'damaged' } });
    expect(code(await pay(b.id, b.token))).toBe('409:SHIPMENT_NOT_PAYABLE');
    expect(await row(b.id)).toMatchObject({ status: 'cancelado', cancelReason: null });
  });

  it('RP-16 — `succeeded` sobre un `solicitado` con la compra ya deshecha ⇒ `cancelado`, UN reembolso completo, nunca `picking`', async () => {
    const w = await world(2);
    await h.prisma.order.update({ where: { id: w.buys[0].order.id }, data: { status: 'refunded', refundedAt: new Date() } });
    expect((await succeeded(w.pi, w.total)).status).toBe(200);
    expect((await succeeded(w.pi, w.total)).status).toBe(200);
    expect(await row(w.id)).toMatchObject({ status: 'cancelado', cancelReason: 'emptied_by_refund', pickingAt: null });
    expect(h.stripe.refundCreateCalls.filter((c) => c.paymentIntentId === w.pi).map((c) => c.amountCents)).toEqual([w.total]);
    expect(await shipmentRefunds(w.id)).toHaveLength(1);
  });

  it('RP-17 — más de 10 llamadas por minuto a `payment` ⇒ 429', async () => {
    const w = await world(1);
    const prev = process.env.E2E_ENABLE_THROTTLER;
    process.env.E2E_ENABLE_THROTTLER = 'true';
    try {
      const codes: number[] = [];
      for (let i = 0; i < 11; i++) codes.push((await pay(w.id, w.token)).status);
      expect(codes).toEqual([...Array(10).fill(200), 429]);
    } finally {
      if (prev === undefined) delete process.env.E2E_ENABLE_THROTTLER;
      else process.env.E2E_ENABLE_THROTTLER = prev;
    }
  });

  it('reembolso POR CARTA: las vías de preparación no tocan un retiro sin pagar (409) y la carta sigue en él', async () => {
    const w = await world(1);
    const line = await h.prisma.shipmentItem.findFirstOrThrow({ where: { shipmentRequestId: w.id } });
    expect((await db.mark(w.id, line.id, { status: 'missing', missingReason: 'damaged' })).status).toBe(409);
    expect((await db.prepare(w.id, 0)).status).toBe(409);
    expect(await db.piece(w.buys[0].pieces[0].id)).toMatchObject({ status: 'in_custody', ownerUserId: w.u.id });
    expect(await h.prisma.replacementCase.count({ where: { shipmentRequestId: w.id } })).toBe(0);
    expect((await row(w.id)).status).toBe('solicitado');
  });

  it('RP-18 — el panel desde `solicitado` solo cancela (`picking` ⇒ 409 CONFLICT); el detalle trae `priceConvention`', async () => {
    const w = await world(1);
    const detail = await h.api('GET', `/shipments/${w.id}`, { token: w.token });
    expect(detail.body.priceConvention).toBe('IVA_INCLUSIVE');
    expect(code(await db.status(w.id, 'picking'))).toBe('409:CONFLICT');
    expect((await row(w.id)).status).toBe('solicitado');
    expect((await db.status(w.id, 'cancelado')).status).toBe(200);
  });

  /**
   * Carrera cobro ‖ compra deshecha. Finales admitidos: `cancelado` con 0 o 1 reembolso según si hubo cobro (aquí `succeeded` siempre
   * se envía ⇒ exactamente 1), o `picking` sin reembolso = el cobro entró ANTES de que la compra se deshiciera (retiro ya pagado).
   */
  it.each([
    ['reembolso total', (b: any) => db.chargeRefunded(b.pi, b.order.totalCents)],
    ['contracargo', (b: any) => dispute(b.pi)],
  ])(`carrera pagar ‖ %s, ${N} rondas: nunca cobrado sin envío y sin devolución; un solo reembolso`, async (label, undo) => {
    const outcomes: string[] = [];
    for (let i = 0; i < N; i++) {
      const w = await world(1);
      const later = <T>(ms: number, f: () => Promise<T>) => new Promise<void>((r) => setTimeout(r, ms)).then(f);
      const skew = (i % 5) * 4;
      const [p, u, s] = await Promise.all([
        pay(w.id, w.token),
        later(i % 2 ? skew : 0, () => undo(w.buys[0])),
        later(i % 2 ? 0 : skew, () => succeeded(w.pi, w.total)),
      ]);
      // Reentrega de Stripe (idempotente).
      await succeeded(w.pi, w.total);
      const st = await row(w.id);
      const refunds = h.stripe.refundCreateCalls.filter((c) => c.paymentIntentId === w.pi);
      const ok =
        [u.status, s.status].every((x) => x === 200) &&
        [200, 409].includes(p.status) &&
        ((st.status === 'cancelado' && st.pickingAt === null && refunds.length === 1 && refunds[0].amountCents === w.total) ||
          (st.status === 'picking' && refunds.length === 0));
      outcomes.push(ok ? `ok:${st.status}` : `pay=${code(p)} undo=${u.status} succ=${s.status} ${st.status} reembolsos=${refunds.length}`);
    }
    const dist = outcomes.reduce<Record<string, number>>((m, o) => ({ ...m, [o]: (m[o] ?? 0) + 1 }), {});
    // eslint-disable-next-line no-console
    console.log(`[RP-RACE pagar‖${label}] N=${N} ${JSON.stringify(dist)}`);
    expect(outcomes.filter((o) => o.startsWith('ok:'))).toHaveLength(N);
  });
});
