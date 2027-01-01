/**
 * §CREDITO-TIENDA lote B3 (docs/API_CONTRACT_CREDITO_TIENDA.md §4, §7, §8) — reembolsos por donde entró cada parte, baja
 * de cuenta con saldo y finanzas, contra Postgres REAL (app Nest por HTTP, doble de Stripe con estado). Criterios 21, 22,
 * 24, 26 y 29. El pedido «pagado con crédito» se siembra aquí con `StoreCreditService` (ajuste → apartado → consumido):
 * el checkout que lo produce es de otro lote.
 */
import { randomUUID } from 'crypto';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { StoreCreditService } from '../../src/modules/store-credit/store-credit.service';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { R, ShipPrepDb } from './helpers/ship-prep-db';
import { refundRowsInPeriod } from '../../src/modules/admin/pnl-core';

const RUN = `scr${Date.now().toString(36)}`;
const CLABE = '012345678901234567';
const PRICES = [33333, 21111, 10007];

describe('§CREDITO-TIENDA §4/§7/§8 — reembolsos, baja y finanzas (Postgres real)', () => {
  let h: E2EHarness;
  let db: ShipPrepDb;
  let credit: StoreCreditService;
  let bandeja: MailMessage[] = [];
  let spy: jest.SpyInstance;

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    db = new ShipPrepDb(h, RUN);
    await db.init();
    credit = h.app.get(StoreCreditService);
    spy = jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (msg: MailMessage) => {
      bandeja.push(msg);
      return {};
    });
  });

  afterAll(async () => {
    spy?.mockRestore();
    // El libro es solo-agregar (trigger): para limpiar la BD compartida de las suites se apaga un momento.
    const users = { userId: { in: db.users } };
    await h.prisma.$transaction([
      h.prisma.$executeRawUnsafe('ALTER TABLE "StoreCreditEntry" DISABLE TRIGGER "StoreCreditEntry_append_only"'),
      h.prisma.storeCreditEntry.deleteMany({ where: users }),
      h.prisma.$executeRawUnsafe('ALTER TABLE "StoreCreditEntry" ENABLE TRIGGER "StoreCreditEntry_append_only"'),
    ]);
    await h.prisma.storeCreditHold.deleteMany({ where: users });
    await h.prisma.storeCreditAccount.deleteMany({ where: users });
    await h.prisma.sellRequest.deleteMany({ where: users });
    await db.cleanup();
    await h?.close();
  });

  beforeEach(() => {
    bandeja = [];
    h.stripe.refundOutcome = 'ok';
  });

  // ================================================================ siembra

  const grant = (userId: string, amountCents: number) =>
    h.prisma.$transaction((tx) => credit.adjust(tx, { userId, amountCents, reason: 'siembra', clientRequestId: randomUUID(), actorUserId: db.adminId }));

  /** Deja la orden como la deja el checkout: apartado CONSUMIDO por `cents` y la tarjeta cobrada por el resto. */
  async function payWithCredit(orderId: string, userId: string, cents: number) {
    await grant(userId, cents);
    await h.prisma.$transaction(async (tx) => {
      await credit.hold(tx, { userId, orderId, amountCents: cents });
      await credit.consume(tx, { orderId });
    });
    const o = await h.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    const card = o.totalCents - cents;
    if (o.stripePaymentIntentId) h.stripe.chargedByIntent.set(o.stripePaymentIntentId, card);
    if (card === 0) await h.prisma.order.update({ where: { id: orderId }, data: { stripePaymentIntentId: null } });
    return { T: o.totalCents, K: cents };
  }

  const balanceOf = async (userId: string) => (await credit.getBalance(userId)).balanceCents;
  const rowsOf = (orderId: string) => h.prisma.paymentRefund.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } });
  const refundCalls = (pi: string) => h.stripe.refundCreateCalls.filter((c) => c.paymentIntentId === pi);

  /** Lo recuperado por cada vía: crédito = saldo de la cuenta; tarjeta = lo que Stripe aceptó. */
  async function recovered(userId: string, pi: string) {
    return {
      credit: await balanceOf(userId),
      card: (h.stripe.refundsByIntent.get(pi) ?? []).reduce((a, r) => a + r.amountCents, 0),
    };
  }

  /** Envío directo de un registrado, YA ENTREGADO (para el reembolso carta por carta). */
  async function mkDelivered(creditCents: number) {
    const u = await db.mkUser('Directo Crédito');
    const d = await db.mkDirect({ userId: u.id, prices: PRICES });
    await h.prisma.shipmentItem.updateMany({ where: { shipmentRequestId: d.shipment.id }, data: { prepStatus: 'picked', prepMarkedAt: new Date(), prepMarkedByUserId: db.operatorId } });
    await h.prisma.shipmentRequest.update({ where: { id: d.shipment.id }, data: { status: 'entregado', deliveredAt: new Date() } });
    const { T, K } = await payWithCredit(d.order.id, u.id, creditCents);
    return { u, ...d, T, K };
  }

  async function refundCard(orderId: string, orderItemId: string): Promise<R> {
    const od = await db.adminOrder(orderId);
    const item = od.body.items.find((i: any) => i.orderItemId === orderItemId);
    return h.api('POST', `/admin/orders/${orderId}/items/${orderItemId}/refund-delivered`, {
      token: db.adminToken,
      json: { reason: 'arrived_damaged', note: 'llegó doblada', expectedRefundCents: item.deliveredRefund.amountCents },
    });
  }

  const fullRefund = (orderId: string) => db.m3Refund(orderId, { reason: 'reembolso total', shippedReason: 'not_arrived' });

  // ================================================================ 21 — cada vía recupera lo que puso

  it('C21 💰 — reembolso TOTAL mixto: Stripe recibe T−K y el crédito recupera K; fila, panel y correo dicen el desglose', async () => {
    const s = await mkDelivered(40000);
    const r = await fullRefund(s.order.id);
    expect(r.status).toBe(201);
    expect(refundCalls(s.pi).map((c) => c.amountCents)).toEqual([s.T - s.K]);
    expect(await recovered(s.u.id, s.pi)).toEqual({ credit: s.K, card: s.T - s.K });
    expect(r.body.refund).toMatchObject({ amountCents: s.T, creditCents: s.K });
    const od = await db.adminOrder(s.order.id);
    expect(od.body.refunds[0].creditCents).toBe(s.K);
    const mail = bandeja.find((m) => /Reembolsamos completo/.test(m.text))!;
    expect(mail.text).toContain(`MX$${((s.T - s.K) / 100).toFixed(2)} a tu tarjeta y MX$400.00 a tu crédito`);
    const mine = await h.api('GET', `/orders/${s.order.id}`, { token: await db.loginCustomer(s.u.email as string) });
    expect(mine.body.refunds.map((x: any) => x.creditCents)).toEqual([s.K]);
  });

  it('C21 💰 — N parciales en TODOS los órdenes (y el total al final): ninguna vía se pasa nunca y suman exacto', async () => {
    const perms = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ];
    for (const [n, order] of perms.entries()) {
      // K impar y distinto cada vez: obliga a que el redondeo se compense.
      const s = await mkDelivered(12345 + n * 7001);
      for (const i of order) {
        expect((await refundCard(s.order.id, s.orderItems[i].id)).status).toBe(201);
        const got = await recovered(s.u.id, s.pi);
        expect(got.credit).toBeLessThanOrEqual(s.K);
        expect(got.card).toBeLessThanOrEqual(s.T - s.K);
      }
      expect((await fullRefund(s.order.id)).status).toBe(201);
      expect(await recovered(s.u.id, s.pi)).toEqual({ credit: s.K, card: s.T - s.K });
    }
  });

  it('C21 💰 — con una fila `failed` (antes de abonar): no abona, y el total posterior cuadra cada vía', async () => {
    const s = await mkDelivered(30000);
    h.stripe.refundOutcome = 'definitive';
    expect((await refundCard(s.order.id, s.orderItems[0].id)).status).toBe(201);
    expect((await rowsOf(s.order.id))[0]).toMatchObject({ status: 'failed' });
    expect(await balanceOf(s.u.id)).toBe(0);
    h.stripe.refundOutcome = 'ok';
    expect((await refundCard(s.order.id, s.orderItems[1].id)).status).toBe(201);
    expect((await fullRefund(s.order.id)).status).toBe(201);
    expect(await recovered(s.u.id, s.pi)).toEqual({ credit: s.K, card: s.T - s.K });
  });

  it('C21 💰 — fila que FALLA DESPUÉS de abonar: el remanente resta ese crédito; el total devuelve solo lo que falta', async () => {
    const s = await mkDelivered(30000);
    expect((await refundCard(s.order.id, s.orderItems[0].id)).status).toBe(201);
    const [row] = await rowsOf(s.order.id);
    expect(row.creditCents).toBeGreaterThan(0);
    expect(await balanceOf(s.u.id)).toBe(row.creditCents);
    await db.refundUpdated({ id: row.stripeRefundId as string, status: 'failed', metadata: { paymentRefundId: row.id } });
    h.stripe.refundsByIntent.set(s.pi, []); // Stripe no devolvió ese dinero.
    expect((await rowsOf(s.order.id))[0].status).toBe('failed');
    expect((await fullRefund(s.order.id)).status).toBe(201);
    expect(await recovered(s.u.id, s.pi)).toEqual({ credit: s.K, card: s.T - s.K });
  });

  it('C21 💰 — concurrencia: las tres cartas y el total a la vez, 8 tiradas — cada vía exacta', async () => {
    const out: string[] = [];
    for (let n = 0; n < 8; n += 1) {
      const s = await mkDelivered(20001 + n * 997);
      const amounts = (await db.adminOrder(s.order.id)).body.items.map((i: any) => ({ id: i.orderItemId, a: i.deliveredRefund.amountCents }));
      const res = await Promise.all([
        ...amounts.map((x: any) =>
          h.api('POST', `/admin/orders/${s.order.id}/items/${x.id}/refund-delivered`, { token: db.adminToken, json: { reason: 'arrived_damaged', note: 'carrera', expectedRefundCents: x.a } }),
        ),
        fullRefund(s.order.id),
      ]);
      // Alguna puede perder (409: no queda nada); ninguna es 500.
      expect(res.every((r) => r.status < 500)).toBe(true);
      // Si el total se adelantó, las cartas perdedoras no dejan remanente; si no, el total cubre el resto.
      await fullRefund(s.order.id);
      const got = await recovered(s.u.id, s.pi);
      out.push(got.credit === s.K && got.card === s.T - s.K ? 'ok' : `${got.credit}/${s.K} ${got.card}/${s.T - s.K}`);
    }
    // eslint-disable-next-line no-console
    console.log(`[SCR-RACE parciales‖total] ${out.filter((x) => x === 'ok').length}/${out.length}`);
    expect(out).toEqual(Array(8).fill('ok'));
  });

  /**
   * Orden de candados (`Order` → cuenta de crédito), determinista: con `Order` tomada por otra transacción, quien va a
   * abonar debe esperar SIN tener la cuenta. Al revés es un interbloqueo contra el reembolso total (`Order` → cuenta), y
   * `executeRefund` se lo traga como error transitorio: la fila queda `requested` y el crédito sin abonar.
   */
  async function accountFreeWhileOrderLocked(orderId: string, userId: string, act: () => Promise<unknown>) {
    let pending: Promise<unknown> | undefined;
    await h.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
        pending = act();
        await new Promise((r) => setTimeout(r, 700));
        await tx.$queryRaw`SELECT "userId" FROM "StoreCreditAccount" WHERE "userId" = ${userId} FOR UPDATE NOWAIT`;
      },
      { timeout: 20_000 },
    );
    await pending;
  }

  it('candados — el webhook `refund.updated` no toma la cuenta de crédito antes que `Order`', async () => {
    const s = await mkDelivered(30000);
    h.stripe.refundOutcome = 'transient';
    expect((await refundCard(s.order.id, s.orderItems[0].id)).status).toBe(201);
    const [row] = await rowsOf(s.order.id);
    expect(row.status).toBe('requested');
    await accountFreeWhileOrderLocked(s.order.id, s.u.id, () =>
      db.refundUpdated({ id: 're_lock', status: 'succeeded', metadata: { paymentRefundId: row.id } }),
    );
    expect(await balanceOf(s.u.id)).toBe(row.creditCents);
  });

  it('candados — el reintento de una fila mixta tampoco', async () => {
    const s = await mkDelivered(30000);
    h.stripe.refundOutcome = 'transient';
    expect((await refundCard(s.order.id, s.orderItems[0].id)).status).toBe(201);
    const [row] = await rowsOf(s.order.id);
    h.stripe.refundOutcome = 'ok';
    await accountFreeWhileOrderLocked(s.order.id, s.u.id, () => db.retry(row.id, db.adminToken));
    expect((await rowsOf(s.order.id))[0].status).toBe('submitted');
    expect(await balanceOf(s.u.id)).toBe(row.creditCents);
  });

  // ================================================================ 22 — idempotencia y 100 % crédito

  it('C22 💰 — 100 % crédito: sin PaymentIntent ni Stripe, todo vuelve a crédito; repetir y webhooks duplicados no abonan dos veces', async () => {
    const u = await db.mkUser('Todo Crédito');
    const d = await db.mkDirect({ userId: u.id, prices: PRICES });
    const { T } = await payWithCredit(d.order.id, u.id, d.order.totalCents);
    const calls = h.stripe.refundCreateCalls.length;
    const r = await db.m3Refund(d.order.id, { reason: 'todo crédito' });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('refunded');
    expect(h.stripe.refundCreateCalls.length).toBe(calls);
    const [row] = await rowsOf(d.order.id);
    expect(row).toMatchObject({ status: 'succeeded', amountCents: T, creditCents: T, stripeRefundId: null });
    expect(await balanceOf(u.id)).toBe(T);
    expect((await db.m3Refund(d.order.id, { reason: 'otra vez' })).status).not.toBe(200);
    await db.refundUpdated({ id: 're_dup', status: 'succeeded', metadata: { paymentRefundId: row.id } });
    await db.refundUpdated({ id: 're_dup', status: 'succeeded', metadata: { paymentRefundId: row.id } });
    expect(await balanceOf(u.id)).toBe(T);
    expect(await h.prisma.storeCreditEntry.count({ where: { orderId: d.order.id, kind: 'devolucion' } })).toBe(1);
    expect(bandeja.find((m) => /Reembolsamos completo/.test(m.text))!.text).toContain('a tu crédito en tienda');
  });

  it('C22 💰 — webhook `refund.updated` repetido sobre una fila mixta abona UNA vez', async () => {
    const s = await mkDelivered(30000);
    expect((await refundCard(s.order.id, s.orderItems[0].id)).status).toBe(201);
    const [row] = await rowsOf(s.order.id);
    await Promise.all([1, 2, 3].map(() => db.refundUpdated({ id: row.stripeRefundId as string, status: 'succeeded', metadata: { paymentRefundId: row.id } })));
    expect(await balanceOf(s.u.id)).toBe(row.creditCents);
    const av12 = bandeja.find((m) => /Te devolvimos|Te reembolsamos/.test(m.text))!;
    expect(av12.text).toContain('a tu crédito');
  });

  it('faltante de preparación: las filas nacen repartidas y cada vía cuadra con el envío vivo', async () => {
    const u = await db.mkUser('Faltante Crédito');
    const d = await db.mkDirect({ userId: u.id, prices: PRICES });
    const { K, T } = await payWithCredit(d.order.id, u.id, 25000);
    expect((await db.mark(d.shipment.id, d.lines[0].id, { status: 'missing', missingReason: 'not_found' })).status).toBe(200);
    for (const l of d.lines.slice(1)) expect((await db.mark(d.shipment.id, l.id, { status: 'picked' })).status).toBe(200);
    const q = (await db.queue()).body.data.find((x: any) => x.shipmentId === d.shipment.id);
    expect((await db.prepare(d.shipment.id, q.preparation.refundPreviewCents)).status).toBe(200);
    const [row] = await rowsOf(d.order.id);
    const expected = Math.floor((row.amountCents * K) / T);
    expect(row).toMatchObject({ kind: 'item_missing', creditCents: expected });
    expect(refundCalls(d.pi).map((c) => c.amountCents)).toEqual([row.amountCents - expected]);
    expect(await balanceOf(u.id)).toBe(expected);
  });

  // ================================================================ 24 — SPEI transfiere solo lo que no es crédito

  /** Compra a bóveda pagada con crédito cuya carta 0 falta al colocar ⇒ caso «Por reponer». */
  async function mkCase(creditCents: number | 'all') {
    const u = await db.mkUser('Caso Crédito');
    const drawer = await db.mkDrawer();
    const card = await db.mkCard(60000);
    const vo = await db.mkVaultOrder(u.id, { prices: [50000, 30000], placement: 'pending', locationId: drawer.id, cardIds: [card.id] });
    const { T, K } = await payWithCredit(vo.order.id, u.id, creditCents === 'all' ? vo.order.totalCents : creditCents);
    const items = await h.prisma.vaultPlacementItem.findMany({ where: { placementId: vo.placement!.id } });
    const missing = items.find((i) => i.inventoryItemId === vo.pieces[0].id)!;
    for (const it of items.filter((i) => i.id !== missing.id)) await db.vpMark(vo.placement!.id, it.id, { status: 'picked' });
    await db.vpMark(vo.placement!.id, missing.id, { status: 'missing', missingReason: 'not_found' });
    await db.vpPrepare(vo.placement!.id);
    const conf = await db.vpConfirm(vo.placement!.id, { locationId: drawer.id });
    expect(conf.status).toBe(200);
    bandeja = [];
    return { u, vo, T, K, pi: vo.pi, caseId: conf.body.items.find((i: any) => i.result === 'missing').caseId as string };
  }

  const caseBody = (pv: R, amountCents: number) => ({
    amountCents,
    reason: 'referencia de mercado',
    expectedStripeCents: pv.body.stripeCents,
    expectedManualCents: pv.body.manualCents,
  });

  it('«Por reponer» con compensación por encima del total: el excedente va ENTERO en crédito, nada que transferir, manual nace `paid`', async () => {
    const s = await mkCase(40000);
    const A = 100000;
    const excess = A - s.T;
    const pv = await db.casePreview(s.caseId, A);
    expect(pv.body).toMatchObject({ creditCents: s.K + excess, stripeCents: s.T - s.K, manualCents: 0 });
    const r = await db.caseRefund(s.caseId, caseBody(pv, A));
    expect(r.status).toBe(200);
    expect(refundCalls(s.pi).map((c) => c.amountCents)).toEqual([s.T - s.K]);
    const [mr] = await db.manualRows({ orderId: s.vo.order.id });
    expect(mr).toMatchObject({ status: 'paid', amountCents: excess, creditCents: excess });
    expect(await balanceOf(s.u.id)).toBe(s.K + excess);
    const dto = await db.mrGet(mr.id);
    expect(dto.body).toMatchObject({ creditCents: excess, transferCents: 0, paidToCurrentClabe: null });
    expect((await db.mrList('?status=pending')).body.data.map((x: any) => x.id)).not.toContain(mr.id);
    expect(bandeja.some((m) => /a tu crédito en tienda/.test(m.text))).toBe(true);
    expect(bandeja.some((m) => /depositar/.test(`${m.subject} ${m.text}`))).toBe(false);
  });

  it('«Por reponer» de una compra 100 % crédito: sin Stripe y sin CLABE', async () => {
    const s = await mkCase('all');
    const pv = await db.casePreview(s.caseId, 52885);
    expect(pv.body).toMatchObject({ creditCents: 52885, stripeCents: 0, manualCents: 0 });
    const calls = h.stripe.refundCreateCalls.length;
    expect((await db.caseRefund(s.caseId, caseBody(pv, 52885))).status).toBe(200);
    expect(h.stripe.refundCreateCalls.length).toBe(calls);
    expect(await balanceOf(s.u.id)).toBe(52885);
  });

  it('C24 💰 — `to-manual` de una fila fallida: el crédito se abona una vez y SPEI transfiere solo el resto; cancelar y re-emitir no re-abonan', async () => {
    const s = await mkCase(40000);
    await db.mkKyc(s.u.id, CLABE);
    h.stripe.refundOutcome = 'definitive';
    const pv = await db.casePreview(s.caseId, 52885);
    expect((await db.caseRefund(s.caseId, caseBody(pv, 52885))).status).toBe(200);
    const [failed] = await rowsOf(s.vo.order.id);
    expect(failed.status).toBe('failed');
    expect(await balanceOf(s.u.id)).toBe(0);
    await h.prisma.paymentRefund.update({ where: { id: failed.id }, data: { failureCode: 'insufficient_funds' } });
    h.stripe.refundOutcome = 'ok';
    const tm = await db.toManual(failed.id);
    expect(tm.status).toBe(200);
    const creditPart = Math.floor((52885 * s.K) / s.T);
    const transfer = 52885 - creditPart;
    expect(tm.body).toMatchObject({ amountCents: 52885, creditCents: creditPart, transferCents: transfer, status: 'pending' });
    expect(await balanceOf(s.u.id)).toBe(creditPart);
    expect((await db.toManual(failed.id)).body.id).toBe(tm.body.id);
    expect((await db.mrCancel(tm.body.id, { note: 'cuenta equivocada' })).status).toBe(200);
    expect(await balanceOf(s.u.id)).toBe(0); // SC-4: cancelar retira lo que abonó
    const re = await db.mrReissue(tm.body.id, { note: 'de nuevo' });
    expect(re.status).toBe(200);
    expect(re.body).toMatchObject({ creditCents: creditPart, transferCents: transfer });
    expect(await balanceOf(s.u.id)).toBe(creditPart);
    const list = await db.mrList('?status=pending&userId=' + s.u.id);
    expect(list.body.pendingCents).toBe(transfer);
    bandeja = [];
    const reveal = await db.mrReveal(re.body.id);
    expect((await db.mrPaid(re.body.id, { revealToken: reveal.body.revealToken })).status).toBe(200);
    const av15 = bandeja.find((m) => /ya fue depositado/.test(m.subject))!;
    expect(av15.text).toContain(`TE DEPOSITAMOS: $${(transfer / 100).toFixed(2)}`);
    expect(av15.text).toContain('A TU CRÉDITO');
    // §CREDITO-TIENDA: el cliente y el panel leen la parte transferida sin restar.
    const mine = await h.api('GET', `/orders/${s.vo.order.id}`, { token: await db.loginCustomer(s.u.email as string) });
    expect((mine.body as any).manualRefunds).toEqual([{ amountCents: 52885, creditCents: creditPart, transferCents: transfer, state: 'paid' }]);
    const panel = (await db.adminOrder(s.vo.order.id)).body as any;
    expect(panel.refundTotals).toEqual({ cardCents: transfer, creditCents: creditPart });
  });

  it('C24 💰 — retiro ENTREGADO de una compra con crédito: SPEI solo el resto; el total posterior no pasa ninguna vía', async () => {
    const u = await db.mkUser('Retiro Crédito');
    await db.mkKyc(u.id, CLABE);
    const drawer = await db.mkDrawer();
    const vo = await db.mkVaultOrder(u.id, { prices: [50000, 30000], placement: 'placed', locationId: drawer.id });
    const { T, K } = await payWithCredit(vo.order.id, u.id, 40000);
    const w = await db.mkWithdrawal(u.id, vo.pieces.map((p) => p.id), 'picking', { picked: true });
    await h.prisma.shipmentRequest.update({ where: { id: w.shipment.id }, data: { status: 'entregado', deliveredAt: new Date() } });
    await h.prisma.inventoryItem.updateMany({ where: { id: { in: vo.pieces.map((p) => p.id) } }, data: { status: 'withdrawn' } });
    const A = 30000;
    const url = '/admin/manual-refunds/withdrawal-delivered';
    const pv = await h.api('GET', `${url}/preview?shipmentItemId=${w.lines[0].id}&amountCents=${A}`, { token: db.adminToken });
    const part = Math.floor((A * K) / T);
    expect(pv.body).toMatchObject({ creditCents: part, transferCents: A - part });
    const res = await h.api('POST', url, { token: db.adminToken, json: { shipmentItemId: w.lines[0].id, reason: 'arrived_damaged', note: 'llegó mal', amountCents: A } });
    expect(res.status).toBe(201);
    expect(res.body.manualRefund).toMatchObject({ creditCents: part, transferCents: A - part, status: 'pending' });
    expect(await balanceOf(u.id)).toBe(part);
    expect(bandeja.find((m) => /depositar/.test(m.subject))!.text).toContain('A TU CRÉDITO');
    const full = await db.m3Refund(vo.order.id, { reason: 'todo', confirmPiecesWithCustomer: true });
    expect(full.status).toBe(201);
    const card = (h.stripe.refundsByIntent.get(vo.pi) ?? []).reduce((a, r) => a + r.amountCents, 0);
    expect(await balanceOf(u.id)).toBe(K);
    expect(card + (A - part)).toBe(T - K);
  });

  // ================================================================ una obligación, un solo abono

  /** Lo que M7 cuenta como devuelto de una orden. */
  const pnlRefunded = async (orderId: string) =>
    (await refundRowsInPeriod(h.prisma)).filter((r) => r.orderId === orderId).reduce((a, r) => a + r.amountCents, 0);

  /** Compra a bóveda con crédito cuyo retiro ya se ENTREGÓ, y la captura SPEI de su primera carta. */
  async function mkDeliveredWithdrawal() {
    const u = await db.mkUser('Recaptura Crédito');
    await db.mkKyc(u.id, CLABE);
    const drawer = await db.mkDrawer();
    const vo = await db.mkVaultOrder(u.id, { prices: [50000, 30000], placement: 'placed', locationId: drawer.id });
    const { T, K } = await payWithCredit(vo.order.id, u.id, 40000);
    const w = await db.mkWithdrawal(u.id, vo.pieces.map((p) => p.id), 'picking', { picked: true });
    await h.prisma.shipmentRequest.update({ where: { id: w.shipment.id }, data: { status: 'entregado', deliveredAt: new Date() } });
    await h.prisma.inventoryItem.updateMany({ where: { id: { in: vo.pieces.map((p) => p.id) } }, data: { status: 'withdrawn' } });
    const url = '/admin/manual-refunds/withdrawal-delivered';
    const line = w.lines[0].id;
    const capture = (amountCents: number) =>
      h.api('POST', url, { token: db.adminToken, json: { shipmentItemId: line, reason: 'arrived_damaged', note: 'llegó mal', amountCents } });
    const preview = (amountCents: number) => h.api('GET', `${url}/preview?shipmentItemId=${line}&amountCents=${amountCents}`, { token: db.adminToken });
    return { u, vo, T, K, capture, preview };
  }

  it('💰 SC-4 — cancelar retira el crédito; VOLVER A CAPTURAR parte de cero (igual, mayor o menor) y nunca queda de más', async () => {
    const s = await mkDeliveredWithdrawal();
    const A = 30000;
    const part = Math.floor((A * s.K) / s.T);
    const first = await s.capture(A);
    expect(first.status).toBe(201);
    expect(await balanceOf(s.u.id)).toBe(part);
    expect((await db.mrCancel((first.body as any).manualRefund.id, { note: 'cuenta equivocada' })).status).toBe(200);
    expect(await balanceOf(s.u.id)).toBe(0);
    expect(await pnlRefunded(s.vo.order.id)).toBe(0); // abono y reversa se cancelan en M7
    expect((await s.preview(A)).body).toMatchObject({ creditCents: part, transferCents: A - part });
    const again = await s.capture(A);
    expect(again.status).toBe(201);
    expect((again.body as any).manualRefund).toMatchObject({ creditCents: part, transferCents: A - part });
    expect(await balanceOf(s.u.id)).toBe(part);

    expect((await db.mrCancel((again.body as any).manualRefund.id, { note: 'monto equivocado' })).status).toBe(200);
    const B = 45000;
    const partB = Math.floor((B * s.K) / s.T);
    const bigger = await s.capture(B);
    expect((bigger.body as any).manualRefund).toMatchObject({ creditCents: partB, transferCents: B - partB });
    expect(await balanceOf(s.u.id)).toBe(partB);
    const id = (bigger.body as any).manualRefund.id;
    expect(await pnlRefunded(s.vo.order.id)).toBe(0); // pendiente: M7 aún no la cuenta
    // Por MENOS: el caso que dejaba saldo de más.
    expect((await db.mrCancel(id, { note: 'era menos' })).status).toBe(200);
    const C = 1000;
    const partC = Math.floor((C * s.K) / s.T);
    const smaller = await s.capture(C);
    expect((smaller.body as any).manualRefund).toMatchObject({ creditCents: partC, transferCents: C - partC });
    expect(await balanceOf(s.u.id)).toBe(partC);
    const sid = (smaller.body as any).manualRefund.id;
    const reveal = await db.mrReveal(sid);
    expect((await db.mrPaid(sid, { revealToken: (reveal.body as any).revealToken })).status).toBe(200);
    expect(await pnlRefunded(s.vo.order.id)).toBe(C);
    const reversals = await h.prisma.storeCreditEntry.findMany({ where: { orderId: s.vo.order.id, amountCents: { lt: 0 }, kind: 'devolucion' } });
    expect(reversals.map((e) => e.idempotencyKey.startsWith('mrefund-reversal:'))).toEqual([true, true, true]);
  });

  it('💰 SC-4 — con el crédito ya gastado NO se cancela (409 STORE_CREDIT_ALREADY_SPENT) y no se mueve nada', async () => {
    const s = await mkDeliveredWithdrawal();
    const part = Math.floor((30000 * s.K) / s.T);
    const id = ((await s.capture(30000)).body as any).manualRefund.id;
    await grant(s.u.id, -(part - 100));
    const r = await db.mrCancel(id, { note: 'cuenta equivocada' });
    expect(r.status).toBe(409);
    expect((r.body as any).error).toMatchObject({ code: 'STORE_CREDIT_ALREADY_SPENT', details: { creditCents: part, balanceCents: 100 } });
    expect((await h.prisma.manualRefund.findUniqueOrThrow({ where: { id } })).status).toBe('pending');
    expect(await balanceOf(s.u.id)).toBe(100);
    await grant(s.u.id, part - 100);
    const [a, b] = await Promise.all([db.mrCancel(id, { note: 'doble clic' }), db.mrCancel(id, { note: 'doble clic' })]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await balanceOf(s.u.id)).toBe(0);
  });

  it('💰 SC-4 — re-emitir tras la reversa: hereda el mismo reparto; si el total ya usó ese crédito, no abona de más', async () => {
    const plain = await mkDeliveredWithdrawal();
    const part = Math.floor((30000 * plain.K) / plain.T);
    const first = ((await plain.capture(30000)).body as any).manualRefund.id;
    expect((await db.mrCancel(first, { note: 'cuenta equivocada' })).status).toBe(200);
    expect((await db.mrReissue(first, { note: 'de nuevo' })).body).toMatchObject({ creditCents: part, transferCents: 30000 - part });
    expect(await balanceOf(plain.u.id)).toBe(part);

    const s = await mkDeliveredWithdrawal();
    const id = ((await s.capture(30000)).body as any).manualRefund.id;
    expect((await db.mrCancel(id, { note: 'cuenta equivocada' })).status).toBe(200);
    expect((await db.m3Refund(s.vo.order.id, { reason: 'todo', confirmPiecesWithCustomer: true })).status).toBe(201);
    expect(await balanceOf(s.u.id)).toBe(s.K);
    const re = await db.mrReissue(id, { note: 'de nuevo' });
    expect(re.body).toMatchObject({ creditCents: 0, transferCents: 30000 });
    expect(await balanceOf(s.u.id)).toBe(s.K);
  });

  it('💰 (b) — fila `requested` que FALLA después del total del panel de Stripe: su parte se abona exactamente una vez', async () => {
    for (const via of ['retry', 'webhook'] as const) {
      const s = await mkDelivered(40000);
      h.stripe.refundOutcome = 'transient';
      expect((await refundCard(s.order.id, s.orderItems[0].id)).status).toBe(201);
      const [row] = await rowsOf(s.order.id);
      expect(row.status).toBe('requested');
      expect(row.creditCents).toBeGreaterThan(0);
      await db.chargeRefunded(s.pi, s.T - s.K);
      expect(await balanceOf(s.u.id)).toBe(s.K - row.creditCents);
      const failed = { id: `re_${row.id}`, status: 'failed', metadata: { paymentRefundId: row.id } };
      if (via === 'retry') {
        h.stripe.refundOutcome = 'definitive';
        await db.retry(row.id, db.adminToken);
      } else await db.refundUpdated(failed);
      expect((await rowsOf(s.order.id)).find((r) => r.id === row.id)!.status).toBe('failed');
      expect(await balanceOf(s.u.id)).toBe(s.K);
      await db.refundUpdated(failed);
      await db.chargeRefunded(s.pi, s.T - s.K);
      expect(await balanceOf(s.u.id)).toBe(s.K);
      h.stripe.refundOutcome = 'ok';
    }
  });

  it('💰 total desde el panel de Stripe tras un abono huérfano y con una fila sin abonar: nunca dos veces, en cualquier orden', async () => {
    const s = await mkDelivered(40000);
    const chargeRefunded = () =>
      h.sendStripeWebhook({ type: 'charge.refunded', data: { object: { object: 'charge', payment_intent: s.pi, amount: s.T - s.K, amount_refunded: s.T - s.K } } });
    expect((await refundCard(s.order.id, s.orderItems[0].id)).status).toBe(201);
    const [row] = await rowsOf(s.order.id);
    const failedEvent = () =>
      h.sendStripeWebhook({ type: 'refund.updated', data: { object: { id: row.stripeRefundId as string, object: 'refund', status: 'failed', metadata: { paymentRefundId: row.id }, payment_intent: null } } });
    await failedEvent();
    expect(await balanceOf(s.u.id)).toBe(row.creditCents);
    await chargeRefunded();
    await chargeRefunded();
    await failedEvent();
    expect(await balanceOf(s.u.id)).toBe(s.K);
    expect(await pnlRefunded(s.order.id)).toBeGreaterThanOrEqual(s.K);
    const keys = await h.prisma.storeCreditEntry.findMany({ where: { orderId: s.order.id, kind: 'devolucion' }, select: { idempotencyKey: true } });
    expect(keys.map((k) => k.idempotencyKey).sort()).toEqual([`order-refunded:${s.order.id}`, `refund:${row.id}`]);
  });

  // ================================================================ 26 y §8 — deuda y finanzas

  it('C26 / §8 — la deuda = saldos + apartados = libro; el P&L trae los cuatro campos', async () => {
    const before = (await db.pnl()).body;
    const u = await db.mkUser('Finanzas Crédito');
    const d = await db.mkDirect({ userId: u.id, prices: PRICES });
    await payWithCredit(d.order.id, u.id, 15000);
    await grant(u.id, 7000);
    const held = await db.mkDirect({ userId: u.id, prices: PRICES });
    await h.prisma.$transaction((tx) => credit.hold(tx, { userId: u.id, orderId: held.order.id, amountCents: 2000 }));
    await h.prisma.sellRequest.create({
      data: { userId: u.id, status: 'pagada', paidAt: new Date(), payoutMethod: 'store_credit', payoutNetCents: 0, payoutCreditNetCents: 7700, payoutCashEquivalentNetCents: 7000, quotedTotalCents: 7000 },
    });
    const p = (await db.pnl()).body;
    const summary = (await h.api('GET', '/admin/store-credit/summary', { token: db.adminToken })).body;
    expect(p.storeCreditOutstandingCents).toBe(summary.outstandingCents);
    expect(p.storeCreditOutstandingCents - before.storeCreditOutstandingCents).toBe(7000);
    expect(p.storeCreditRedeemedCents - before.storeCreditRedeemedCents).toBe(15000);
    expect(p.inventoryPurchasesCreditCents - before.inventoryPurchasesCreditCents).toBe(7700);
    expect(p.storeCreditBonusCents - before.storeCreditBonusCents).toBe(700);
    const ledger = await h.prisma.storeCreditEntry.aggregate({ _sum: { amountCents: true } });
    const reserved = await h.prisma.storeCreditHold.aggregate({ where: { status: 'reserved' }, _sum: { amountCents: true } });
    expect((ledger._sum.amountCents ?? 0) + (reserved._sum.amountCents ?? 0)).toBe(summary.outstandingCents);
    await h.prisma.$transaction((tx) => credit.release(tx, { orderId: held.order.id }));
  });

  // ================================================================ 29 — baja de cuenta

  const del = (userId: string, qs = '') => h.api('DELETE', `/admin/users/${userId}${qs}`, { token: db.adminToken });

  it('C29 — baja con saldo ⇒ 409; con apartado ⇒ 409 aun renunciando; `forfeitStoreCredit=true` ⇒ ajuste a 0 y baja suave', async () => {
    const u = await db.mkUser('Baja Crédito');
    await grant(u.id, 5000);
    const r = await del(u.id);
    expect(r.status).toBe(409);
    expect(r.body.error).toMatchObject({ code: 'STORE_CREDIT_BALANCE_PRESENT', details: { balanceCents: 5000, reservedCents: 0 } });
    expect((await del(u.id, '?forfeitStoreCredit=1')).status).toBe(400);
    const held = await db.mkDirect({ userId: u.id, prices: PRICES });
    await h.prisma.$transaction((tx) => credit.hold(tx, { userId: u.id, orderId: held.order.id, amountCents: 1000 }));
    const withHold = await del(u.id, '?forfeitStoreCredit=true');
    expect(withHold.status).toBe(409);
    expect(withHold.body.error.details).toEqual({ balanceCents: 4000, reservedCents: 1000 });
    await h.prisma.$transaction((tx) => credit.release(tx, { orderId: held.order.id }));
    const ok = await del(u.id, '?forfeitStoreCredit=true');
    expect(ok.status).toBe(200);
    expect(ok.body.mode).toBe('soft');
    expect(await balanceOf(u.id)).toBe(0);
    const last = await h.prisma.storeCreditEntry.findFirstOrThrow({ where: { userId: u.id, reason: 'baja de cuenta' } });
    expect(last).toMatchObject({ kind: 'ajuste', amountCents: -5000, balanceAfterCents: 0 });
    expect((await h.prisma.user.findUniqueOrThrow({ where: { id: u.id } })).status).toBe('deleted');
  });

  it('C29 — solo movimientos en el libro (saldo 0, sin pedidos) ⇒ baja suave, no dura', async () => {
    const u = await db.mkUser('Baja Libro');
    await grant(u.id, 300);
    await grant(u.id, -300);
    const r = await del(u.id);
    expect(r.body).toMatchObject({ mode: 'soft' });
    expect(await h.prisma.storeCreditEntry.count({ where: { userId: u.id } })).toBe(2);
  });
});
