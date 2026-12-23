/**
 * §SPEI-ANTES L1 «vencido sin barrer» (docs/API_CONTRACT_SPEI_ANTES.md §1, A1-A4; S1/S2 de §7): una transferencia cuyo plazo ya
 * venció y que el barrido aún no cerró no se reusa, y ningún correo con CLABE sale con el plazo cumplido.
 * Postgres REAL + app Nest REAL + Stripe SIMULADO (`TestStripeService`); nunca llaves ni cuenta reales.
 */
import { E2EHarness } from './helpers/e2e-app';
import { CaptureMail } from './helpers/spend-db';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb, Cust } from './helpers/boveda-acc-db';
import { OrderReservationSweepJobService } from '../../src/jobs/order-reservation-sweep.service';
import { SpeiJobsService } from '../../src/modules/payments/spei/spei-jobs.service';
import { SpeiService } from '../../src/modules/payments/spei/spei.service';
import { MAIL_PORT } from '../../src/modules/mail/mail.port';

const RUN = `sv${Date.now().toString(36)}`;
const DAY = 86_400_000;

describe('E2E — §SPEI-ANTES L1: transferencia vencida y sin barrer', () => {
  let h: E2EHarness;
  let fx: BovedaAccDb;
  const mail = new CaptureMail();
  let seq = 0;

  const code = (r: { status: number; body: any }) => `${r.status}:${r.body?.error?.code ?? ''}`;
  const mkItem = async () => (await fx.acc.mkItem()).id;
  const mkAcc = () => fx.acc.mkAccessory({ priceCents: 8900, stockQty: 10 });
  const orderRow = (id: string) => h.prisma.order.findUniqueOrThrow({ where: { id } });
  const notices = (orderId: string, kind: string) => h.prisma.orderNotice.count({ where: { orderId, kind } });
  const guestMail = () => `speivencido.${RUN}.${++seq}@example.com`;

  type Channel = 'cuenta' | 'invitado';
  type Cart = 'piezas' | 'solo accesorios';

  /** Un comprador con su carrito: `checkout()` manda SIEMPRE lo mismo (el invitado, con el token de su último pedido). */
  const buyer = async (channel: Channel, cart: Cart) => {
    const body: Record<string, unknown> = { inventoryItemIds: [], paymentMethod: 'spei' };
    if (cart === 'piezas') body.inventoryItemIds = [await mkItem()];
    else body.accessoryLines = [{ accessoryId: (await mkAcc()).id, quantity: 2 }];
    if (channel === 'cuenta') {
      const c: Cust = await fx.customer(`v${++seq}`);
      return { body, email: c.user.email, checkout: () => fx.session(c.token, body) };
    }
    const email = guestMail();
    let token: string | undefined;
    return {
      body,
      email,
      checkout: async () => {
        const r = await fx.acc.session({ ...body, ...(token ? { retryOfCheckoutToken: token } : {}) }, { email });
        token = r.body?.checkoutToken ?? token;
        return r;
      },
    };
  };

  /** Solo los correos AL COMPRADOR: en una BD compartida el aviso de saldo a favor va además al dueño. */
  const mailsTo = (to: string) => mail.sent.filter((m) => m.to === to).length;

  /** Foto de lo que una sustitución tocaría: «cero escrituras» = no cambia. */
  const snapshot = async (orderId: string) => ({
    order: await orderRow(orderId),
    pieces: await h.prisma.inventoryItem.findMany({ where: { reservedByOrderId: orderId }, orderBy: { id: 'asc' }, select: { id: true, status: true, reservedUntil: true } }),
    orders: await h.prisma.order.count(),
    notices: await h.prisma.orderNotice.count(),
    intents: h.stripe.createdIntents.length,
  });

  /** Deja el plazo cumplido. `reservedFuture`: la reserva sigue viva (lo que deja `extendBlockedReservation`). */
  const expire = async (orderId: string, reservedFuture: boolean) => {
    const past = new Date(Date.now() - 60_000);
    const reservedUntil = reservedFuture ? new Date(Date.now() + 10 * 60_000) : past;
    await h.prisma.order.update({ where: { id: orderId }, data: { paymentExpiresAt: past } });
    await h.prisma.inventoryItem.updateMany({ where: { reservedByOrderId: orderId }, data: { reservedUntil } });
    await h.prisma.orderAccessoryLine.updateMany({ where: { orderId, status: 'reserved' }, data: { reservedUntil } });
  };

  const partial = async (orderId: string, cents: number) => {
    const order = await orderRow(orderId);
    h.stripe.fundSpei(order.stripeCustomerId as string, cents);
    const res = await h.sendStripeWebhook({ type: 'payment_intent.partially_funded', data: { object: h.stripe.rawSpeiPi(order.stripePaymentIntentId!) } });
    expect(res.status).toBe(200);
  };

  /** El pedido vencido quedó sustituido por uno nuevo, con cobro, plazo y correo propios. */
  const expectReplaced = async (first: { body: any }, next: { status: number; body: any }) => {
    expect(code(next)).toBe('201:');
    expect(next.body.orderId).not.toBe(first.body.orderId);
    expect(next.body.reused).toBe(false);
    expect(next.body.supersededOrderIds).toEqual([first.body.orderId]);
    const [old, fresh] = [await orderRow(first.body.orderId), await orderRow(next.body.orderId)];
    expect(old.status).toBe('failed');
    expect(h.stripe.canceledIntents).toContain(old.stripePaymentIntentId);
    expect(fresh.stripePaymentIntentId).not.toBe(old.stripePaymentIntentId);
    expect(fresh.paymentExpiresAt!.getTime()).toBeGreaterThan(Date.now());
    expect(next.body.payment.clabe).toBeTruthy();
    expect(next.body.payment.reference).not.toBe(first.body.payment.reference);
    expect(await notices(fresh.id, 'spei_instructions')).toBe(1);
  };

  beforeAll(async () => {
    h = await E2EHarness.create((b) => b.overrideProvider(MAIL_PORT).useValue(mail));
    await seedE2E(h.prisma);
    fx = new BovedaAccDb(h, RUN);
    await fx.init();
  });
  beforeEach(async () => {
    await h.prisma.order.updateMany({ where: { paymentMethod: 'spei', status: 'pending' }, data: { status: 'failed', failureReason: 'canceled', failedAt: new Date() } });
    jest.restoreAllMocks();
    h.stripe.speiCapabilityValue = true;
    h.stripe.speiCreateFails = false;
    h.stripe.cancelOutcome = 'canceled';
    h.stripe.stripeDown = false;
    await h.prisma.configSetting.deleteMany({ where: { key: { in: ['spei_mode', 'spei_reservation_ttl_hours', 'ship_v3_enabled'] } } });
    await h.app.get(SpeiJobsService).runProbe(new Date(Date.now() + 7 * DAY));
    h.app.get(SpeiService).resetPublicMemo();
    mail.reset();
  });
  afterAll(async () => {
    if (h) {
      h.stripe.stripeDown = false;
      await h.prisma.speiBalanceReturn.deleteMany({});
      await h.prisma.speiExcess.deleteMany({});
      await h.prisma.orderNotice.deleteMany({});
      for (const id of fx?.orders ?? []) fx.acc.orders.add(id);
    }
    await fx?.cleanup().catch(() => undefined);
    await h?.close();
  });

  const CASES: [Channel, Cart][] = [
    ['cuenta', 'piezas'],
    ['cuenta', 'solo accesorios'],
    ['invitado', 'piezas'],
    ['invitado', 'solo accesorios'],
  ];

  describe('A1 — plazo pasado y `reservedUntil` futuro ⇒ 201, otro pedido', () => {
    it.each(CASES)('%s, %s', async (channel, cart) => {
      const b = await buyer(channel, cart);
      const first = await b.checkout();
      expect(first.status).toBe(201);
      await expire(first.body.orderId, true);
      await expectReplaced(first, await b.checkout());
    });
  });

  describe('S1 — con las DOS fechas pasadas sale 201 (ya era así)', () => {
    it.each(CASES)('%s, %s', async (channel, cart) => {
      const b = await buyer(channel, cart);
      const first = await b.checkout();
      expect(first.status).toBe(201);
      await expire(first.body.orderId, false);
      await expectReplaced(first, await b.checkout());
    });
  });

  describe('A2 — vigente, mismo carrito ⇒ 200 reused, misma CLABE', () => {
    it.each(CASES)('%s, %s', async (channel, cart) => {
      const b = await buyer(channel, cart);
      const first = await b.checkout();
      expect(first.status).toBe(201);
      const next = await b.checkout();
      expect([next.status, next.body.reused, next.body.orderId]).toEqual([200, true, first.body.orderId]);
      expect([next.body.payment.clabe, next.body.payment.reference]).toEqual([first.body.payment.clabe, first.body.payment.reference]);
    });
  });

  // S2 (con el doble; Stripe real NO MEDIDO): las dos salidas de sustituir un vencido con abono parcial.
  describe('V-2 / S2 — cancelar el cobro del vencido', () => {
    const PAID = 5_000;

    it('se puede cancelar ⇒ sustituye y lo abonado vuelve al saldo del cliente', async () => {
      const b = await buyer('cuenta', 'piezas');
      const first = await b.checkout();
      await partial(first.body.orderId, PAID);
      await expire(first.body.orderId, true);
      const old = await orderRow(first.body.orderId);
      await expectReplaced(first, await b.checkout());
      expect(h.stripe.cashBalance.get(old.stripeCustomerId as string)).toBe(PAID);
      expect((await orderRow(old.id)).speiReceivedCents).toBe(PAID);
    });

    it('Stripe caído ⇒ POOL_T1, nada se toca', async () => {
      const b = await buyer('cuenta', 'piezas');
      const first = await b.checkout();
      await expire(first.body.orderId, true);
      const before = await snapshot(first.body.orderId);
      h.stripe.stripeDown = true;
      expect(code(await b.checkout())).toBe('503:PAYMENT_PROVIDER_UNAVAILABLE');
      expect(await snapshot(first.body.orderId)).toEqual(before);
    });
  });

  describe.each(['cuenta', 'invitado'] as const)('A5 — vencido que Stripe no deja cancelar (%s)', (channel) => {
    const cannotCancel = () => jest.spyOn(h.stripe, 'cancelPaymentIntent').mockRejectedValue(new Error('e2e: cannot cancel'));

    it.each([
      ['reserva viva', true],
      ['reserva vencida', false],
    ])('el cobro sigue `requires_action` (%s) ⇒ 503 reintentable y cero escrituras', async (_n, reservedFuture) => {
      const b = await buyer(channel, 'piezas');
      const first = await b.checkout();
      await expire(first.body.orderId, reservedFuture);
      const before = await snapshot(first.body.orderId);
      const cancel = cannotCancel();
      expect(code(await b.checkout())).toBe('503:PAYMENT_PROVIDER_UNAVAILABLE');
      expect(cancel).toHaveBeenCalled();
      expect(await snapshot(first.body.orderId)).toEqual(before);
    });

    it('el cobro ya es `succeeded` ⇒ 409 PAYMENT_IN_PROGRESS, sin método ni plazo, y cero escrituras', async () => {
      const b = await buyer(channel, 'piezas');
      const first = await b.checkout();
      const order = await orderRow(first.body.orderId);
      // El dinero entra y el webhook aún no llega.
      h.stripe.fundSpei(order.stripeCustomerId as string, order.totalCents);
      expect(await h.stripe.getPaymentIntentStatus(order.stripePaymentIntentId!)).toBe('succeeded');
      await expire(order.id, true);
      const before = await snapshot(order.id);
      const next = await b.checkout();
      expect(code(next)).toBe('409:PAYMENT_IN_PROGRESS');
      expect(next.body.error.details).toEqual({ orderId: order.id, orderNumber: order.orderNumber });
      expect(await snapshot(order.id)).toEqual(before);
    });

    it('VIGENTE con el cobro `requires_action` ⇒ 409 como siempre', async () => {
      const b = await buyer(channel, 'piezas');
      const first = await b.checkout();
      const before = await snapshot(first.body.orderId);
      const cancel = cannotCancel();
      b.body.paymentMethod = 'card';
      const next = await b.checkout();
      expect(code(next)).toBe('409:PAYMENT_IN_PROGRESS');
      expect(next.body.error.details.paymentMethod).toBe('spei');
      expect(cancel).not.toHaveBeenCalled();
      expect(await snapshot(first.body.orderId)).toEqual(before);
    });
  });

  describe('V-3 — invitado SIN token: sin cambio', () => {
    it('piezas ⇒ 409 ITEM_UNAVAILABLE hasta el barrido', async () => {
      const id = await mkItem();
      const email = guestMail();
      const first = await fx.acc.session({ inventoryItemIds: [id], paymentMethod: 'spei' }, { email });
      expect(first.status).toBe(201);
      await expire(first.body.orderId, false);
      expect(code(await fx.acc.session({ inventoryItemIds: [id], paymentMethod: 'spei' }, { email }))).toBe('409:ITEM_UNAVAILABLE');
    });
  });

  describe.each(['cuenta', 'invitado'] as const)('A3 / A4 — abono parcial (%s)', (channel) => {
    const PAID = 5_000;

    it('A3: sobre vencido ⇒ se guarda lo recibido y NO sale correo; tras barrer, un «venció» y marca `partial_expired`', async () => {
      const b = await buyer(channel, 'piezas');
      const first = await b.checkout();
      const id = first.body.orderId as string;
      await expire(id, false);
      const before = mailsTo(b.email);
      await partial(id, PAID);
      expect((await orderRow(id)).speiReceivedCents).toBe(PAID);
      expect(await notices(id, 'spei_partial')).toBe(0);
      expect(mailsTo(b.email)).toBe(before);

      await h.app.get(OrderReservationSweepJobService).run();
      const order = await orderRow(id);
      expect(order.status).toBe('failed');
      expect(await notices(id, 'spei_expired')).toBe(1);
      expect(mailsTo(b.email)).toBe(before + 1);
      expect(await h.prisma.speiExcess.findMany({ where: { stripeCustomerId: order.stripeCustomerId as string } })).toMatchObject([{ reason: 'partial_expired', status: 'open', amountCents: PAID }]);
    });

    it('A4: sobre vigente ⇒ un correo', async () => {
      const b = await buyer(channel, 'piezas');
      const first = await b.checkout();
      const id = first.body.orderId as string;
      const before = mailsTo(b.email);
      await partial(id, PAID);
      expect(await notices(id, 'spei_partial')).toBe(1);
      expect(mailsTo(b.email)).toBe(before + 1);
    });
  });
});
