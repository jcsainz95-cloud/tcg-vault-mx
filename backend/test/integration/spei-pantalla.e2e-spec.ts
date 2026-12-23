/**
 * §SPEI-PANTALLA (docs/API_CONTRACT_SPEI_PANTALLA.md §2, §4 SP-6…10, §5) — un pedido que espera transferencia NO se sustituye.
 * Postgres REAL + app Nest REAL + Stripe SIMULADO (`TestStripeService`); nunca llaves ni cuenta reales.
 */
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb, Cust } from './helpers/boveda-acc-db';
import { OrderReservationSweepJobService } from '../../src/jobs/order-reservation-sweep.service';
import { SpeiJobsService } from '../../src/modules/payments/spei/spei-jobs.service';
import { SpeiService } from '../../src/modules/payments/spei/spei.service';
import { SPEI_CACHE, SpeiCache } from '../../src/modules/payments/spei/spei-cache';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { ShippingQuoteService } from '../../src/modules/shipping-quote/shipping-quote.service';
import { ADDRESS } from './helpers/accessories-b-db';
import { MAIL_PORT, MailPort } from '../../src/modules/mail/mail.port';

const RUN = `sp${Date.now().toString(36)}`;
const N = Number(process.env.SPEI_RACE_N ?? 10);
const DAY = 86_400_000;

describe('E2E — §SPEI-PANTALLA: un SPEI vigente no se sustituye', () => {
  let h: E2EHarness;
  let fx: BovedaAccDb;
  let seq = 0;

  const code = (r: { status: number; body: any }) => `${r.status}:${r.body?.error?.code ?? ''}`;
  const mkItem = async () => (await fx.acc.mkItem()).id;
  const mkAcc = (stockQty = 10) => fx.acc.mkAccessory({ priceCents: 8900, stockQty });
  const orderRow = (id: string) => h.prisma.order.findUniqueOrThrow({ where: { id } });
  const itemStatus = async (ids: string[]) => (await h.prisma.inventoryItem.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' } })).map((i) => i.status);
  const pendingOf = (userId: string) => h.prisma.order.count({ where: { userId, status: 'pending' } });
  const canceled = (pi: string | null) => h.stripe.canceledIntents.includes(pi as string);

  const card = (c: Cust, items: string[], extra: Record<string, unknown> = {}) => fx.session(c.token, { inventoryItemIds: items, ...extra });
  const spei = (c: Cust, items: string[], extra: Record<string, unknown> = {}) => card(c, items, { paymentMethod: 'spei', ...extra });
  /** Pedido SPEI vigente de cuenta, con su fila. */
  const speiOrder = async (c: Cust, items: string[], extra: Record<string, unknown> = {}) => {
    const res = await spei(c, items, extra);
    expect(res.status).toBe(201);
    return { res, order: await orderRow(res.body.orderId) };
  };

  const guestMail = () => `speipantalla.${RUN}.${++seq}@example.com`;
  const guest = (email: string, json: Record<string, unknown>) => fx.acc.session(json, { email });

  /** «Cero escrituras y cero cancelaciones»: foto de todo lo que una sustitución tocaría. */
  const snapshot = async () => ({
    orders: (await h.prisma.order.findMany({ where: { id: { in: [...fx.orders, ...fx.acc.orders] } }, orderBy: { id: 'asc' }, select: { id: true, status: true, stripePaymentIntentId: true, paymentExpiresAt: true } })),
    canceled: h.stripe.canceledIntents.length,
    created: h.stripe.createdIntents.length,
  });
  const expect409 = async (res: { status: number; body: any }, order: { id: string; orderNumber: string | null; paymentExpiresAt: Date | null }) => {
    expect(code(res)).toBe('409:PAYMENT_IN_PROGRESS');
    expect(res.body.error.details).toEqual({ orderId: order.id, orderNumber: order.orderNumber, paymentMethod: 'spei', paymentExpiresAt: order.paymentExpiresAt!.toISOString() });
  };

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    fx = new BovedaAccDb(h, RUN);
    await fx.init();
  });
  beforeEach(async () => {
    // El límite anti-abuso cuenta pendientes por IP (todas salen de 127.0.0.1): lo de la prueba anterior no cuenta.
    await h.prisma.order.updateMany({ where: { paymentMethod: 'spei', status: 'pending' }, data: { status: 'failed', failureReason: 'canceled', failedAt: new Date() } });
    h.stripe.speiCapabilityValue = true;
    h.stripe.speiCreateFails = false;
    h.stripe.cancelOutcome = 'canceled';
    await h.prisma.configSetting.deleteMany({ where: { key: { in: ['spei_mode', 'spei_reservation_ttl_hours', 'ship_v3_enabled'] } } });
    await h.app.get(SpeiJobsService).runProbe(new Date(Date.now() + 7 * DAY));
    h.app.get(SpeiService).resetPublicMemo();
  });
  afterAll(async () => {
    if (h) {
      await h.prisma.speiBalanceReturn.deleteMany({});
      await h.prisma.speiExcess.deleteMany({});
      await h.prisma.orderNotice.deleteMany({});
      for (const id of fx?.orders ?? []) fx.acc.orders.add(id);
    }
    await fx?.cleanup().catch(() => undefined);
    await h?.close();
  });

  // ------------------------------------------------------------------------------------------------ SP-6
  describe('SP-6 — mismas piezas (o una más, o una menos) con tarjeta ⇒ 409, nada se toca', () => {
    it.each([
      ['las mismas piezas', (a: string, b: string, _c: string) => [a, b]],
      ['una pieza más', (a: string, b: string, c: string) => [a, b, c]],
      ['una pieza menos', (a: string, _b: string, _c: string) => [a]],
    ])('cuenta: %s', async (_n, cart) => {
      const c = await fx.customer('6');
      const [a, b, x] = [await mkItem(), await mkItem(), await mkItem()];
      const { order } = await speiOrder(c, [a, b]);
      const before = await snapshot();
      await expect409(await card(c, cart(a, b, x)), order);
      expect(await snapshot()).toEqual(before);
      expect(await itemStatus([a, b])).toEqual(['reserved', 'reserved']);
      expect(await itemStatus([x])).toEqual(['listed']);
    });

    it('invitado con token: mismas piezas con tarjeta, o una más ⇒ 409', async () => {
      const em = guestMail();
      const [a, b] = [await mkItem(), await mkItem()];
      const first = await guest(em, { inventoryItemIds: [a], paymentMethod: 'spei' });
      expect(first.status).toBe(201);
      const order = await orderRow(first.body.orderId);
      const before = await snapshot();
      const claim = { retryOfCheckoutToken: first.body.checkoutToken };
      await expect409(await guest(em, { inventoryItemIds: [a], ...claim }), order);
      await expect409(await guest(em, { inventoryItemIds: [a, b], ...claim }), order);
      expect(await snapshot()).toEqual(before);
      expect(await itemStatus([a])).toEqual(['reserved']);
      expect(await itemStatus([b])).toEqual(['listed']);
    });

    it('accesorios sin piezas: el mismo carrito con tarjeta (cuenta e invitado) ⇒ 409', async () => {
      const a = await mkAcc();
      const cart = { accessoryLines: [{ accessoryId: a.id, quantity: 2 }] };
      const c = await fx.customer('6a');
      const mine = await speiOrder(c, [], cart);
      const em = guestMail();
      const g = await guest(em, { ...cart, paymentMethod: 'spei' });
      expect(g.status).toBe(201);
      const before = await snapshot();
      await expect409(await card(c, [], cart), mine.order);
      await expect409(await guest(em, { ...cart, retryOfCheckoutToken: g.body.checkoutToken }), await orderRow(g.body.orderId));
      expect(await snapshot()).toEqual(before);
      expect(await fx.acc.stockOf(a.id)).toEqual({ stockQty: 10, reservedQty: 4 });
    });
  });

  // ------------------------------------------------------------------------------------------------ SP-7
  it('SP-7: mismo carrito con SPEI ⇒ 200 reused, misma CLABE, un solo pedido (cuenta e invitado)', async () => {
    const c = await fx.customer('7');
    const a = await mkItem();
    const mine = await speiOrder(c, [a]);
    const again = await spei(c, [a]);
    expect([again.status, again.body.reused, again.body.orderId]).toEqual([200, true, mine.order.id]);
    expect(again.body.payment.clabe).toBe(mine.res.body.payment.clabe);
    expect(await pendingOf(c.user.id)).toBe(1);

    const em = guestMail();
    const b = await mkItem();
    const g = await guest(em, { inventoryItemIds: [b], paymentMethod: 'spei' });
    const g2 = await guest(em, { inventoryItemIds: [b], paymentMethod: 'spei', retryOfCheckoutToken: g.body.checkoutToken });
    expect([g2.status, g2.body.reused, g2.body.orderId]).toEqual([200, true, g.body.orderId]);
    expect(g2.body.payment.clabe).toBe(g.body.payment.clabe);
    expect(await h.prisma.order.count({ where: { guestEmail: em } })).toBe(1);
  });

  // ------------------------------------------------------------------------------------------------ SP-8
  describe('SP-8 — nada en común ⇒ pedido nuevo y el SPEI intacto', () => {
    it('cartas y accesorios distintos (cuenta): 201, sin sustituidos, PI del SPEI sin cancelar', async () => {
      const c = await fx.customer('8');
      const [a, b] = [await mkItem(), await mkItem()];
      const acc = await mkAcc();
      const other = await mkAcc();
      const mine = await speiOrder(c, [a], { accessoryLines: [{ accessoryId: acc.id, quantity: 1 }] });
      const next = await card(c, [b], { accessoryLines: [{ accessoryId: other.id, quantity: 1 }] });
      expect([next.status, next.body.supersededOrderIds]).toEqual([201, []]);
      expect((await orderRow(mine.order.id)).status).toBe('pending');
      expect(canceled(mine.order.stripePaymentIntentId)).toBe(false);
      expect(await itemStatus([a])).toEqual(['reserved']);
    });

    it('la última unidad de un accesorio apartada por el SPEI ⇒ sin existencias, y el SPEI intacto (cuenta)', async () => {
      const c = await fx.customer('8b');
      const acc = await mkAcc(2);
      const mine = await speiOrder(c, [], { accessoryLines: [{ accessoryId: acc.id, quantity: 2 }] });
      const before = await snapshot();
      const next = await card(c, [await mkItem()], { accessoryLines: [{ accessoryId: acc.id, quantity: 1 }] });
      expect(next.status).toBe(409);
      expect(next.body.error.code).toMatch(/^ACCESSORY_/);
      expect(await snapshot()).toEqual(before);
      expect((await orderRow(mine.order.id)).status).toBe('pending');
      expect(await fx.acc.stockOf(acc.id)).toEqual({ stockQty: 2, reservedQty: 2 });
    });

    it('invitado con token: carrito sin nada en común (con el SPEI de piezas + accesorios) ⇒ pedido nuevo, SPEI intacto', async () => {
      const em = guestMail();
      const acc = await mkAcc();
      const [a, b] = [await mkItem(), await mkItem()];
      const g = await guest(em, { inventoryItemIds: [a], accessoryLines: [{ accessoryId: acc.id, quantity: 1 }], paymentMethod: 'spei' });
      expect(g.status).toBe(201);
      const next = await guest(em, { inventoryItemIds: [b], retryOfCheckoutToken: g.body.checkoutToken });
      expect([next.status, next.body.supersededOrderIds]).toEqual([201, []]);
      const order = await orderRow(g.body.orderId);
      expect(order.status).toBe('pending');
      expect(canceled(order.stripePaymentIntentId)).toBe(false);
      expect(await fx.acc.stockOf(acc.id)).toEqual({ stockQty: 10, reservedQty: 1 });
    });
  });

  // ------------------------------------------------------------------------------------------------ SP-9
  it('SP-9: la tarjeta vigente se sigue sustituyendo (y con SPEI sobre ella también)', async () => {
    const c = await fx.customer('9');
    const [a, b] = [await mkItem(), await mkItem()];
    const first = await card(c, [a]);
    const second = await card(c, [a, b]);
    expect([second.status, second.body.supersededOrderIds]).toEqual([201, [first.body.orderId]]);
    expect(canceled(first.body.stripe.paymentIntentId)).toBe(true);
    const third = await spei(c, [a, b]);
    expect([third.status, third.body.supersededOrderIds]).toEqual([201, [second.body.orderId]]);
    expect(canceled(second.body.stripe.paymentIntentId)).toBe(true);
  });

  // ------------------------------------------------------------------------------------------------ SP-10 y excepciones
  it('SP-10: vencido ⇒ el barrido cancela y libera; la transferencia posterior deja 1 marca `late` y 0 devoluciones', async () => {
    const c = await fx.customer('10');
    const a = await mkItem();
    const { order } = await speiOrder(c, [a]);
    const past = new Date(Date.now() - 5 * 60_000);
    await h.prisma.order.update({ where: { id: order.id }, data: { paymentExpiresAt: past } });
    await h.prisma.inventoryItem.updateMany({ where: { reservedByOrderId: order.id }, data: { reservedUntil: past } });
    await h.app.get(OrderReservationSweepJobService).run();
    expect((await orderRow(order.id)).status).toBe('failed');
    expect(canceled(order.stripePaymentIntentId)).toBe(true);
    expect(await itemStatus([a])).toEqual(['listed']);
    h.stripe.fundSpei(order.stripeCustomerId as string, order.totalCents);
    await h.sendStripeWebhook({ type: 'customer_cash_balance_transaction.created', data: { object: { id: `cbt_${RUN}_${order.id}`, object: 'customer_cash_balance_transaction', type: 'funded', customer: order.stripeCustomerId, net_amount: 1 } } });
    const where = { where: { stripeCustomerId: order.stripeCustomerId as string } };
    expect(await h.prisma.speiExcess.findMany(where)).toMatchObject([{ reason: 'late', status: 'open', amountCents: order.totalCents }]);
    expect(await h.prisma.speiBalanceReturn.findMany(where)).toHaveLength(0);
  });

  it('vencido y AÚN sin barrer ⇒ sustituible como hoy', async () => {
    const c = await fx.customer('10b');
    const a = await mkItem();
    const { order } = await speiOrder(c, [a]);
    const past = new Date(Date.now() - 60_000);
    await h.prisma.order.update({ where: { id: order.id }, data: { paymentExpiresAt: past } });
    await h.prisma.inventoryItem.updateMany({ where: { reservedByOrderId: order.id }, data: { reservedUntil: past } });
    const next = await card(c, [a]);
    expect([next.status, next.body.supersededOrderIds]).toEqual([201, [order.id]]);
  });

  it('§2.5: sin PI — recién creado ⇒ 409; creado hace ≥ 2 min (nunca hubo CLABE) ⇒ sustituible', async () => {
    const c = await fx.customer('25');
    const a = await mkItem();
    const { order } = await speiOrder(c, [a]);
    await h.prisma.order.update({ where: { id: order.id }, data: { stripePaymentIntentId: null } });
    expect(code(await card(c, [a]))).toBe('409:PAYMENT_IN_PROGRESS');
    await h.prisma.order.update({ where: { id: order.id }, data: { createdAt: new Date(Date.now() - 3 * 60_000) } });
    const next = await card(c, [a]);
    expect([next.status, next.body.supersededOrderIds]).toEqual([201, [order.id]]);
  });

  // ------------------------------------------------------------------------------------------------ §5 ataques
  it(`§5 carrera: SPEI ∥ tarjeta, ${N} veces ⇒ nunca queda cancelado un SPEI con CLABE entregada`, async () => {
    const outcomes: string[] = [];
    let ok = 0;
    for (let i = 0; i < N; i++) {
      await h.prisma.order.updateMany({ where: { paymentMethod: 'spei', status: 'pending' }, data: { status: 'failed', failureReason: 'canceled', failedAt: new Date() } });
      const c = await fx.customer('race');
      const a = await mkItem();
      const [s, k] = await Promise.all([spei(c, [a]), card(c, [a])]);
      outcomes.push(`${code(s)}|${code(k)}`);
      if (!s.body?.payment?.clabe) {
        ok++; // no se entregó CLABE: no hay nada que proteger
        continue;
      }
      const order = await orderRow(s.body.orderId);
      if (order.status === 'pending' && !canceled(order.stripePaymentIntentId)) ok++;
    }
    // eslint-disable-next-line no-console
    console.log(`[SPEI-PANTALLA RACE] ${ok}/${N} · ${outcomes.join(' · ')}`);
    expect(ok).toBe(N);
  });

  it('§5 carrito mixto con un pedido de tarjeta propio: el 409 no cancela ningún cobro', async () => {
    const c = await fx.customer('mix');
    const [a, b, x] = [await mkItem(), await mkItem(), await mkItem()];
    const mine = await speiOrder(c, [a]);
    const other = await card(c, [b]);
    expect([other.status, other.body.supersededOrderIds]).toEqual([201, []]);
    const before = await snapshot();
    await expect409(await card(c, [a, b, x]), mine.order);
    await expect409(await spei(c, [a, b]), mine.order);
    expect(await snapshot()).toEqual(before);
  });

  it('§5 ajenos: otro cliente, invitado sin token o con token ajeno ⇒ ITEM_UNAVAILABLE, sin datos del pedido', async () => {
    const em = guestMail();
    const a = await mkItem();
    const owner = await guest(em, { inventoryItemIds: [a], paymentMethod: 'spei' });
    const otherEmail = guestMail();
    const foreign = await guest(otherEmail, { inventoryItemIds: [await mkItem()], paymentMethod: 'spei' });
    const stranger = await fx.customer('aj');
    const before = await snapshot();
    for (const res of [
      await card(stranger, [a]),
      await guest(em, { inventoryItemIds: [a] }),
      await guest(otherEmail, { inventoryItemIds: [a], retryOfCheckoutToken: foreign.body.checkoutToken }),
      await guest(em, { inventoryItemIds: [a], retryOfCheckoutToken: foreign.body.checkoutToken }),
    ]) {
      expect(code(res)).toBe('409:ITEM_UNAVAILABLE');
      expect(JSON.stringify(res.body)).not.toContain(owner.body.orderId);
      expect(JSON.stringify(res.body)).not.toContain(owner.body.orderNumber);
    }
    const after = await snapshot();
    expect([after.orders, after.canceled]).toEqual([before.orders, before.canceled]);
  });

  // ------------------------------------------------------------------------------------------------ §2.2 (SP-22, SP-14) y SP-13
  describe('§2.2 — el invitado NO corrige datos', () => {
    const address = (over: Record<string, unknown> = {}) => ({ ...ADDRESS, ...over });
    const speiGuest = async (extra: Record<string, unknown> = {}) => {
      const em = guestMail();
      const a = await mkItem();
      const body = { inventoryItemIds: [a], paymentMethod: 'spei', ...extra };
      const first = await guest(em, body);
      expect(first.status).toBe(201);
      return { em, a, first, body: { ...body, retryOfCheckoutToken: first.body.checkoutToken as string }, row: await orderRow(first.body.orderId) };
    };
    const phoneOf = async (id: string) => ((await orderRow(id)).shippingAddressSnapshot as any).phone as string;
    const succeeded = (pi: string) => h.sendStripeWebhook({ type: 'payment_intent.succeeded', data: { object: h.stripe.rawSpeiPi(pi) } });

    /** El pedido, sus piezas, su bitácora, sus enlaces y los cobros: nada de esto cambia con un 409. */
    const footprint = async (orderId: string, itemId: string) => ({
      order: await orderRow(orderId),
      item: await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: itemId } }),
      audit: await h.prisma.auditLog.count({ where: { entityId: orderId } }),
      tokens: await h.prisma.orderAccessToken.count({ where: { orderId } }),
      canceled: h.stripe.canceledIntents.length,
      created: h.stripe.createdIntents.length,
      spei: h.stripe.speiCreateCalls.length,
    });
    /** El token que viaja en el correo «Transferencia pendiente» (botón «Ver mi pedido»). */
    const emailedToken = async (act: () => Promise<unknown>) => {
      const mail = h.app.get<MailPort>(MAIL_PORT);
      const sent = jest.spyOn(mail, 'send');
      try {
        await act();
        const text = sent.mock.calls.map((c) => c[0].text ?? '').join('\n');
        return decodeURIComponent(/\/pedido\?token=([^\s]+)/.exec(text)![1]);
      } finally {
        sent.mockRestore();
      }
    };

    const CHANGES: [string, Record<string, unknown>][] = [
      ['nombre', { recipientFirstName: 'Persona' }],
      ['celular', { phone: '5587654321' }],
      ['calle', { line1: 'Calle Distinta 200' }],
      ['colonia', { neighborhood: 'Colonia Distinta' }],
      ['referencia', { references: 'Puerta roja' }],
      ['CP', { postalCode: '64000' }],
    ];

    it.each([
      ['a domicilio', 'ship', 'del correo'],
      ['a domicilio', 'ship', 'de checkout'],
      ['para recoger', 'pickup_lak', 'del correo'],
      ['para recoger', 'pickup_lak', 'de checkout'],
    ])('SP-22 %s (%s) con el token %s: cambiar nombre, celular, calle, colonia, referencia o CP ⇒ 409 y 0 escrituras; iguales ⇒ 200, misma CLABE', async (_n, fulfillment, kind) => {
      let g!: Awaited<ReturnType<typeof speiGuest>>;
      const fromMail = await emailedToken(async () => {
        g = await speiGuest({ fulfillment });
      });
      const body = { ...g.body, retryOfCheckoutToken: kind === 'del correo' ? fromMail : g.body.retryOfCheckoutToken };
      const before = await footprint(g.row.id, g.a);
      for (const [name, change] of CHANGES) {
        const res = await guest(g.em, { ...body, shippingAddress: address(change) });
        expect([name, code(res)]).toEqual([name, '409:PAYMENT_IN_PROGRESS']);
        await expect409(res, g.row);
        expect([name, await footprint(g.row.id, g.a)]).toEqual([name, before]);
      }
      const same = await guest(g.em, body);
      expect([same.status, same.body.reused, same.body.orderId]).toEqual([200, true, g.row.id]);
      expect(same.body.payment).toEqual(g.first.body.payment);
      expect((await orderRow(g.row.id)).shippingAddressSnapshot).toEqual(g.row.shippingAddressSnapshot);
    });

    it('con envío por CP: con los datos iguales, una cotización más cara ⇒ 200 y el importe congelado; con datos nuevos ⇒ 409', async () => {
      await h.prisma.configSetting.create({ data: { key: 'ship_v3_enabled', valueJson: 'on' } });
      let fee = 17_500;
      let n = 0;
      const gate = jest.spyOn(h.app.get(ShippingQuoteService), 'gate').mockImplementation(() => ({ ok: true, feeCents: fee, snapshot: { serviceCode: 'ground', marginCents: 0, quotedAt: new Date(Date.now() + ++n).toISOString() } as never }));
      try {
        const g = await speiGuest();
        fee = 19_900;
        const before = await snapshot();
        await expect409(await guest(g.em, { ...g.body, shippingAddress: address({ phone: '5599999999' }) }), g.row);
        expect(await snapshot()).toEqual(before);
        const same = await guest(g.em, g.body);
        expect([same.status, same.body.breakdown.totalCents]).toEqual([200, g.row.totalCents]);
      } finally {
        gate.mockRestore();
      }
    });

    /** Ejecuta `during` entre la lectura del pedido que hace el webhook (fuera de la tx) y su transacción. */
    const payWithInterleave = async (event: () => Promise<{ status: number }>, during: () => Promise<{ status: number; body: any }>) => {
      const payments = h.app.get(PaymentsService) as unknown as { settleTx: (fn: unknown) => Promise<unknown> };
      const real = payments.settleTx.bind(payments);
      let answer: { status: number; body: any } | null = null;
      const spy = jest.spyOn(payments, 'settleTx').mockImplementationOnce(async (fn: unknown) => {
        answer = await during();
        return real(fn);
      });
      try {
        expect((await event()).status).toBe(200);
      } finally {
        spy.mockRestore();
      }
      return answer as unknown as { status: number; body: any };
    };
    const shipmentPhone = async (orderId: string) => ((await h.prisma.shipmentRequest.findFirstOrThrow({ where: { orderId } })).addressSnapshot as any).phone as string;

    it('SP-14: un cambio de datos mientras se liquida el pago ⇒ 409; pedido y guía con los datos de antes', async () => {
      const g = await speiGuest();
      h.stripe.fundSpei(g.row.stripeCustomerId as string, g.row.totalCents);
      const change = await payWithInterleave(
        () => succeeded(g.row.stripePaymentIntentId as string),
        () => guest(g.em, { ...g.body, shippingAddress: address({ phone: '5587654321' }) }),
      );
      expect(code(change)).toBe('409:PAYMENT_IN_PROGRESS');
      expect([await phoneOf(g.row.id), await shipmentPhone(g.row.id)]).toEqual([ADDRESS.phone, ADDRESS.phone]);
    });

    it('SP-14: con el token y el pedido ya liquidado ⇒ compra nueva; el pedido pagado y su envío, intactos', async () => {
      const g = await speiGuest();
      h.stripe.fundSpei(g.row.stripeCustomerId as string, g.row.totalCents);
      expect((await succeeded(g.row.stripePaymentIntentId as string)).status).toBe(200);
      const paid = await orderRow(g.row.id);
      const changed = address({ phone: '5587654321' });
      expect(code(await guest(g.em, { ...g.body, shippingAddress: changed }))).toBe('409:ITEM_UNAVAILABLE');
      const next = await guest(g.em, { ...g.body, inventoryItemIds: [await mkItem()], shippingAddress: changed });
      expect([next.status, next.body.reused, next.body.supersededOrderIds]).toEqual([201, false, []]);
      expect(next.body.orderId).not.toBe(g.row.id);
      expect(await orderRow(g.row.id)).toEqual(paid);
      expect(await shipmentPhone(g.row.id)).toBe(ADDRESS.phone);
    });

    it(`§5: cambio de datos ∥ webhook de pago, ${N} veces ⇒ nunca 200 sobre ese pedido; pedido y guía con los datos de antes`, async () => {
      const outcomes: string[] = [];
      let ok = 0;
      for (let i = 0; i < N; i++) {
        await h.prisma.order.updateMany({ where: { paymentMethod: 'spei', status: 'pending' }, data: { status: 'failed', failureReason: 'canceled', failedAt: new Date() } });
        const g = await speiGuest();
        h.stripe.fundSpei(g.row.stripeCustomerId as string, g.row.totalCents);
        const [change, paid] = await Promise.all([guest(g.em, { ...g.body, shippingAddress: address({ phone: '5587654321' }) }), succeeded(g.row.stripePaymentIntentId as string)]);
        outcomes.push(`${code(change)}|${paid.status}`);
        const phones = [await phoneOf(g.row.id), await shipmentPhone(g.row.id)];
        if (change.status === 409 && paid.status === 200 && phones.every((p) => p === ADDRESS.phone)) ok++;
      }
      // eslint-disable-next-line no-console
      console.log(`[SPEI-PANTALLA CONTACT RACE] ${ok}/${N} · ${outcomes.join(' · ')}`);
      expect(ok).toBe(N);
    });

    it('§5: sin token o con token ajeno no se cambian datos de otro', async () => {
      const victim = await speiGuest();
      const attacker = await speiGuest();
      const evil = address({ phone: '5500000000' });
      const { retryOfCheckoutToken: _t, ...noToken } = victim.body;
      for (const res of [
        await guest(victim.em, { ...noToken, shippingAddress: evil }),
        await guest(victim.em, { ...victim.body, retryOfCheckoutToken: attacker.first.body.checkoutToken, shippingAddress: evil }),
        await guest(attacker.em, { ...victim.body, retryOfCheckoutToken: attacker.first.body.checkoutToken, shippingAddress: evil }),
      ]) {
        expect(code(res)).toBe('409:ITEM_UNAVAILABLE');
      }
      expect((await orderRow(victim.row.id)).shippingAddressSnapshot).toEqual(victim.row.shippingAddressSnapshot);
    });

    // SP-25: el reclamo de propiedad exige un token VIVO (`resolveRetryClaim`).
    it.each(['vencido', 'revocado'].flatMap((st) => ['spei', 'card'].map((m) => [st, m] as const)))('SP-25: token %s (pedido %s) no reclama nada ⇒ ITEM_UNAVAILABLE, sin reuso ni sustitución', async (state, method) => {
      const g = await speiGuest({ paymentMethod: method });
      await h.prisma.orderAccessToken.updateMany({ where: { orderId: g.row.id }, data: state === 'vencido' ? { expiresAt: new Date(Date.now() - 1000) } : { revokedAt: new Date() } });
      const before = await footprint(g.row.id, g.a);
      for (const extra of [{}, { shippingAddress: address({ phone: '5587654321' }) }]) {
        const res = await guest(g.em, { ...g.body, ...extra });
        expect(code(res)).toBe('409:ITEM_UNAVAILABLE');
        expect(JSON.stringify(res.body)).not.toContain(g.row.orderNumber);
        expect(await footprint(g.row.id, g.a)).toEqual(before);
      }
      const q = await h.api('POST', '/checkout/guest/quote', { json: { inventoryItemIds: [g.a], retryOfCheckoutToken: g.body.retryOfCheckoutToken, email: g.em } });
      expect(q.body.ownReservation ?? null).toBeNull();
    });

    // SP-25: lo apartado por el SPEI que se queda no cuenta como disponible (se recalcula antes de crear el pedido nuevo).
    it.each(['cuenta', 'invitado'])('SP-25 %s: paquete de energías con las energías apartadas por el SPEI vigente ⇒ 422 sin existencias, nada se toca', async (who) => {
      const fire = await fx.acc.setEnergy('fire', { stockQty: 8, unitCostCents: 200 });
      const deck = await fx.acc.mkDeck({ cards: 2, energies: [{ rawName: 'Basic Fire Energy', quantity: 8 }] });
      const pieces = [await mkItem(), await mkItem()];
      const wantsBundle = { inventoryItemIds: pieces, deckPulls: [{ pullToken: fx.acc.token(deck, pieces), withEnergyBundle: true }] };
      const held = { accessoryLines: [{ accessoryId: fire, quantity: 8 }] };
      let next: () => Promise<{ status: number; body: any }>;
      if (who === 'cuenta') {
        const c = await fx.customer('25');
        await speiOrder(c, [await mkItem()], held);
        next = () => card(c, pieces, { deckPulls: wantsBundle.deckPulls });
      } else {
        const g = await speiGuest(held);
        next = () => guest(g.em, { ...wantsBundle, retryOfCheckoutToken: g.body.retryOfCheckoutToken });
      }
      const before = await snapshot();
      const res = await next();
      expect(code(res)).toBe('422:ENERGY_BUNDLE_INVALID');
      expect(res.body.error.details).toEqual({ index: 0, deckSlug: deck.slug, reason: 'insufficient_stock' });
      expect(await snapshot()).toEqual(before);
      expect(await fx.acc.stockOf(fire)).toEqual({ stockQty: 8, reservedQty: 8 });
      expect(await itemStatus(pieces)).toEqual(['listed', 'listed']);
    });

    it('SP-13: `ownReservation` de la cotización (cuenta e invitado) dice el método de pago', async () => {
      const g = await speiGuest();
      const q = await h.api('POST', '/checkout/guest/quote', { json: { inventoryItemIds: [g.a], retryOfCheckoutToken: g.first.body.checkoutToken, email: g.em } });
      expect(q.body.ownReservation).toMatchObject({ orderId: g.row.id, paymentMethod: 'spei' });
      const c = await fx.customer('13');
      const b = await mkItem();
      await card(c, [b]);
      const mine = await fx.quote(c.token, { inventoryItemIds: [b] });
      expect(mine.body.ownReservation).toMatchObject({ paymentMethod: 'card' });
    });
  });

  it('§5 acaparar: el SPEI que no se sustituye sigue contando para el tope de 3', async () => {
    const c = await fx.customer('max');
    for (let i = 0; i < 3; i++) await speiOrder(c, [await mkItem()]);
    expect(code(await spei(c, [await mkItem()]))).toBe('409:SPEI_PENDING_LIMIT');
    expect(await pendingOf(c.user.id)).toBe(3);
  });

  // ------------------------------------------------------------------------------------------------ SP-29 / SP-30
  describe('SP-29 / SP-30 — el bloque `payment` se fija al responder', () => {
    const TOTAL = 149_300;
    const PAID = 50_000;
    const cache = () => h.app.get<SpeiCache>(SPEI_CACHE);
    const cacheKey = (pi: string) => `spei:instr:${pi}`;
    const dropCopy = (key: string) => cache().set(key, '', 1); // una cadena vacía no es copia
    /** Pedido SPEI de MX$1,493.00 (un accesorio; el invitado recoge en persona) con su lectura de detalle / `/pedido` y el reuso. */
    const speiOf = async (who: 'cuenta' | 'invitado') => {
      const acc = await fx.acc.mkAccessory({ priceCents: TOTAL, stockQty: 10 });
      const cart = { accessoryLines: [{ accessoryId: acc.id, quantity: 1 }], paymentMethod: 'spei' };
      if (who === 'cuenta') {
        const c = await fx.customer('29');
        const first = await card(c, [], cart);
        expect([first.status, first.body.error]).toEqual([201, undefined]);
        return {
          first,
          order: await orderRow(first.body.orderId),
          read: () => h.api('GET', `/orders/${first.body.orderId}`, { token: c.token }),
          reuse: () => card(c, [], cart),
        };
      }
      const em = guestMail();
      const pickup = { ...cart, fulfillment: 'pickup_lak' };
      const first = await guest(em, pickup);
      expect(first.status).toBe(201);
      let token: string = first.body.checkoutToken;
      return {
        first,
        order: await orderRow(first.body.orderId),
        read: () => h.api('POST', '/orders/guest/track', { json: { token } }),
        reuse: async () => {
          const r = await guest(em, { ...pickup, retryOfCheckoutToken: token });
          token = r.body.checkoutToken ?? token;
          return r;
        },
      };
    };

    it.each(['cuenta', 'invitado'] as const)('SP-29 %s (3/3): abono de 50,000 con la copia caliente ⇒ 99,300 en la primera lectura, aun reponiendo la copia vieja', async (who) => {
      for (let i = 0; i < 3; i++) {
        const s = await speiOf(who);
        expect(s.order.totalCents).toBe(TOTAL);
        const key = cacheKey(s.order.stripePaymentIntentId!);
        await dropCopy(key);
        const before = await s.read();
        expect([before.status, before.body.payment.amountRemainingCents]).toEqual([200, TOTAL]);
        const stale = (await cache().get(key))!;
        expect(stale).toBeTruthy();
        h.stripe.fundSpei(s.order.stripeCustomerId!, PAID);
        expect((await h.sendStripeWebhook({ type: 'payment_intent.partially_funded', data: { object: h.stripe.rawSpeiPi(s.order.stripePaymentIntentId!) } })).status).toBe(200);
        expect((await orderRow(s.order.id)).speiReceivedCents).toBe(PAID);
        await cache().set(key, stale, 30); // la carrera: una lectura en vuelo repone la copia vieja DESPUÉS del aviso
        const after = await s.read();
        expect([after.status, after.body.payment.amountRemainingCents, after.body.payment.amountCents]).toEqual([200, TOTAL - PAID, TOTAL]);
        const reused = await s.reuse();
        expect([reused.status, reused.body.reused, reused.body.payment.amountRemainingCents]).toEqual([200, true, TOTAL - PAID]);
      }
    });

    it('SP-29: gana el MENOR — Stripe atrasado frente al pedido (lectura fresca) y aviso aún sin llegar', async () => {
      const lagging = await speiOf('cuenta');
      await h.prisma.order.update({ where: { id: lagging.order.id }, data: { speiReceivedCents: PAID } });
      await dropCopy(cacheKey(lagging.order.stripePaymentIntentId!));
      expect((await lagging.read()).body.payment.amountRemainingCents).toBe(TOTAL - PAID);

      const unnotified = await speiOf('cuenta');
      h.stripe.fundSpei(unnotified.order.stripeCustomerId!, PAID);
      await dropCopy(cacheKey(unnotified.order.stripePaymentIntentId!));
      expect((await unnotified.read()).body.payment.amountRemainingCents).toBe(TOTAL - PAID);
      expect((await orderRow(unnotified.order.id)).speiReceivedCents).toBe(0);
    });

    it.each(['cuenta', 'invitado'] as const)('SP-30 %s: vencido hace 1 s ⇒ 200 sin bloque ni CLABE (copia caliente o fría) y sin llamar a Stripe', async (who) => {
      const s = await speiOf(who);
      const { clabe, hostedInstructionsUrl } = s.first.body.payment;
      const key = cacheKey(s.order.stripePaymentIntentId!);
      expect((await s.read()).body.payment.clabe).toBe(clabe);
      expect(await cache().get(key)).toBeTruthy();
      const expiresAt = new Date(Date.now() - 1000);
      await h.prisma.order.update({ where: { id: s.order.id }, data: { paymentExpiresAt: expiresAt } });
      const spy = jest.spyOn(h.stripe, 'retrieveSpeiPayment');
      try {
        for (const state of ['copia caliente', 'sin copia']) {
          if (state === 'sin copia') await dropCopy(key);
          const res = await s.read();
          expect([state, res.status, res.body.payment, res.body.paymentExpiresAt]).toEqual([state, 200, undefined, expiresAt.toISOString()]);
          expect(JSON.stringify(res.body)).not.toContain(clabe);
          expect(JSON.stringify(res.body)).not.toContain(hostedInstructionsUrl);
        }
        expect(spy).not.toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    });
  });
});
