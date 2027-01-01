/**
 * §CREDITO-TIENDA B2 — el crédito en el checkout contra Postgres REAL (API_CONTRACT_CREDITO_TIENDA §2, §4, §6; criterios 12-20
 * y 23): apartar / consumir / liberar, concurrencia, pago tardío, compra 100 % con crédito, barrido y reembolso del panel.
 */
import { randomUUID } from 'crypto';
import { StoreCreditSweepJobService } from '../../src/jobs/store-credit-sweep.service';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { MeasurementService } from '../../src/modules/measurement/measurement.service';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { SettingKey } from '../../src/modules/settings/settings.constants';
import { StoreCreditService } from '../../src/modules/store-credit/store-credit.service';
import { WishlistService } from '../../src/modules/wishlist/wishlist.service';
import { E2E_FOLIOS, E2E_USERS } from '../../prisma/e2e-fixtures';
import { E2EHarness } from './helpers/e2e-app';
import { seedUsableAddress } from './helpers/usable-address';

describe('crédito en tienda — checkout (B2)', () => {
  let h: E2EHarness;
  let credit: StoreCreditService;
  let orders: OrdersService;
  let sweep: StoreCreditSweepJobService;
  let admin: string;
  let adminId: string;
  let scopeBefore: string[];
  let mails: MailMessage[];
  let seq = 0;
  const RUN = Date.now().toString(36);

  beforeAll(async () => {
    h = await E2EHarness.create();
    credit = h.app.get(StoreCreditService);
    orders = h.app.get(OrdersService);
    sweep = h.app.get(StoreCreditSweepJobService);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
    scopeBefore = (await credit.getConfig()).scope;
  });

  beforeEach(async () => {
    mails = [];
    jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (m: MailMessage) => {
      mails.push(m);
      return { id: 'm' } as never;
    });
    await setScope(['raw']);
    h.stripe.cancelOutcome = 'canceled';
    h.stripe.refundOutcome = 'succeeded';
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await setScope(scopeBefore);
    await h.close();
  });

  const setScope = async (scope: string[]) => {
    await h.prisma.configSetting.upsert({
      where: { key: SettingKey.STORE_CREDIT_SCOPE },
      create: { key: SettingKey.STORE_CREDIT_SCOPE, valueJson: scope },
      update: { valueJson: scope },
    });
  };

  /** Comprador propio (saldo y reservas aislados), con sesión y dirección utilizable. */
  async function buyer(balanceCents: number) {
    const tpl = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email } });
    const email = `sc2-${RUN}-${(seq += 1)}-${randomUUID().slice(0, 6)}@e2e.local`;
    const u = await h.prisma.user.create({
      data: { email, name: 'Compra Crédito', firstName: 'Compra', lastName: 'Crédito', role: 'customer', passwordHash: tpl.passwordHash, phone: tpl.phone, emailVerified: true },
    });
    await seedUsableAddress(h.prisma, u.id);
    const token = await h.login(email, E2E_USERS.customer.password);
    if (balanceCents) await give(u.id, balanceCents);
    return { id: u.id, token };
  }

  const give = (userId: string, amountCents: number) =>
    h.prisma.$transaction((tx) => credit.adjust(tx, { userId, amountCents, reason: 'prueba', clientRequestId: randomUUID(), actorUserId: adminId }));

  async function piece(over: Record<string, unknown> = {}) {
    const tpl = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { folio: E2E_FOLIOS.listedCharizard } });
    const p = await h.prisma.inventoryItem.create({
      data: {
        folio: `E2E-SC2-${RUN}-${(seq += 1)}`,
        cardId: tpl.cardId,
        productType: 'raw',
        rawCondition: 'NM',
        finish: 'normal',
        ownerType: 'platform',
        status: 'listed',
        acquisitionType: 'compra',
        acquisitionCostCents: 1000,
        locationId: tpl.locationId,
        ...over,
      },
    });
    return p.id;
  }

  const quote = (token: string, ids: string[], extra: Record<string, unknown> = {}) =>
    h.api('POST', '/checkout/quote', { token, json: { inventoryItemIds: ids, ...extra } });
  const session = (token: string, ids: string[], extra: Record<string, unknown> = {}) =>
    h.api('POST', '/checkout/session', { token, json: { inventoryItemIds: ids, ...extra } });
  const withCredit = (token: string, ids: string[], expectedCreditCents: number) => session(token, ids, { useStoreCredit: true, expectedCreditCents });
  const totalOf = async (token: string, ids: string[]) => {
    const res = await quote(token, ids);
    if (res.status !== 200) throw new Error(`quote ${res.status} ${res.text}`);
    return res.body.breakdown.totalCents as number;
  };

  const order = (id: string) => h.prisma.order.findUniqueOrThrow({ where: { id } });
  const balance = async (userId: string) => (await credit.getBalance(userId)).balanceCents;
  const entries = (orderId: string) => h.prisma.storeCreditEntry.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } });
  const kinds = async (orderId: string) => (await entries(orderId)).map((e) => e.kind);
  const count = async (orderId: string, kind: string) => (await kinds(orderId)).filter((k) => k === kind).length;

  const succeeded = (pi: string, cents: number, id?: string) =>
    h.sendStripeWebhook({
      id,
      type: 'payment_intent.succeeded',
      data: { object: { id: pi, object: 'payment_intent', amount: cents, amount_received: cents, currency: 'mxn' } },
    });
  const piEvent = (type: string, pi: string) => h.sendStripeWebhook({ type, data: { object: { id: pi, object: 'payment_intent' } } });
  const chargeRefunded = (pi: string, amount: number, refunded: number, id?: string) =>
    h.sendStripeWebhook({ id, type: 'charge.refunded', data: { object: { object: 'charge', payment_intent: pi, amount, amount_refunded: refunded } } });

  /** Sesión con crédito parcial: saldo 3000 y una pieza; la tarjeta paga el resto. */
  async function partialOrder(balanceCents = 3000) {
    const b = await buyer(balanceCents);
    const item = await piece();
    const total = await totalOf(b.token, [item]);
    expect(total).toBeGreaterThan(balanceCents + 1000);
    const res = await withCredit(b.token, [item], balanceCents);
    expect(res.status).toBe(201);
    return { ...b, item, total, card: total - balanceCents, orderId: res.body.orderId as string, pi: res.body.stripe.paymentIntentId as string, res };
  }

  describe('cotización y sesión', () => {
    it('quote: null sin saldo; con saldo viaja aun sin useStoreCredit (aplicado 0, con scope); con él, aplicado', async () => {
      const none = await buyer(0);
      const item = await piece();
      expect((await quote(none.token, [item])).body.storeCredit).toBeNull();
      const b = await buyer(3000);
      const off = (await quote(b.token, [item])).body;
      const total = off.breakdown.totalCents;
      expect(off.storeCredit).toEqual({ balanceCents: 3000, eligibleCents: off.items[0].unitPriceCents, appliedCents: 0, cardCents: total, unavailableReason: null, scope: ['raw'] });
      const on = (await quote(b.token, [item], { useStoreCredit: true })).body;
      expect(on.storeCredit).toMatchObject({ appliedCents: 3000, cardCents: total - 3000 });
      // 20: el desglose es idéntico con y sin crédito.
      expect(on.breakdown).toEqual(off.breakdown);
    });

    it('16/20: aparta, cobra total − crédito, no cambia el desglose ni el descuento; el detalle lo muestra', async () => {
      const o = await partialOrder();
      expect(o.res.body.storeCredit).toEqual({ appliedCents: 3000, cardCents: o.card });
      expect(h.stripe.createdIntents.find((p) => p.id === o.pi)!.amountCents).toBe(o.card);
      const row = await order(o.orderId);
      expect(row).toMatchObject({ creditAppliedCents: 3000, totalCents: o.total, discountCents: 0 });
      expect(row.subtotalCents + row.processingFeeCents).toBe(row.totalCents);
      expect(await balance(o.id)).toBe(0);
      expect(await kinds(o.orderId)).toEqual(['apartado']);
      const detail = await h.api('GET', `/orders/${o.orderId}`, { token: o.token });
      expect(detail.body.storeCredit).toEqual({ appliedCents: 3000, cardCents: o.card });
      const adminDetail = await h.api('GET', `/admin/orders/${o.orderId}`, { token: admin });
      expect(adminDetail.body.storeCredit).toEqual({ appliedCents: 3000, cardCents: o.card });
      // El cobro completo (sin restar el crédito) descuadra: no liquida. El de total − crédito sí.
      await succeeded(o.pi, o.total);
      expect((await order(o.orderId)).status).toBe('pending');
      await succeeded(o.pi, o.card);
      expect((await order(o.orderId)).status).toBe('settled');
      expect(await kinds(o.orderId)).toEqual(['apartado', 'consumo']);
      expect(await balance(o.id)).toBe(0);
      const mail = mails.find((m) => m.text.includes('Crédito en tienda'))!;
      expect(mail.text).toContain('Pagado con tarjeta');
    });

    it('16: resto menor a MX$10 ⇒ se aplica menos y la tarjeta paga 1000', async () => {
      const b = await buyer(0);
      const item = await piece();
      const total = await totalOf(b.token, [item]);
      // Saldo que dejaría MX$5 a la tarjeta. El elegible es el subtotal, así que la comisión va incluida (== total).
      await give(b.id, total - 500);
      const q = (await quote(b.token, [item], { useStoreCredit: true })).body.storeCredit;
      expect(q).toMatchObject({ appliedCents: total - 1000, cardCents: 1000 });
      const res = await withCredit(b.token, [item], total - 1000);
      expect(res.status).toBe(201);
      expect(h.stripe.createdIntents.find((p) => p.id === res.body.stripe.paymentIntentId)!.amountCents).toBe(1000);
      expect(await balance(b.id)).toBe(500);
    });

    it('6: importe distinto del mostrado ⇒ 409 STORE_CREDIT_CHANGED sin efectos; cuenta congelada ⇒ aplicado 0', async () => {
      const b = await buyer(3000);
      const item = await piece();
      const total = await totalOf(b.token, [item]);
      const res = await withCredit(b.token, [item], 2000);
      expect(res.status).toBe(409);
      expect(res.body.error).toMatchObject({ code: 'STORE_CREDIT_CHANGED', details: { appliedCents: 3000, cardCents: total - 3000 } });
      expect(await h.prisma.order.count({ where: { userId: b.id } })).toBe(0);
      expect(await balance(b.id)).toBe(3000);
      expect((await session(b.token, [item], { useStoreCredit: true })).status).toBe(400);
      await h.prisma.storeCreditAccount.update({ where: { userId: b.id }, data: { frozenAt: new Date() } });
      expect((await quote(b.token, [item], { useStoreCredit: true })).body.storeCredit).toMatchObject({ appliedCents: 0, unavailableReason: 'frozen' });
      const frozen = await withCredit(b.token, [item], 3000);
      expect(frozen.body.error).toMatchObject({ code: 'STORE_CREDIT_CHANGED', details: { appliedCents: 0, cardCents: total } });
    });

    it('18: crédito + código o + SPEI ⇒ 422 sin efectos', async () => {
      const b = await buyer(3000);
      const item = await piece();
      for (const [extra, w] of [[{ discountCode: 'NOEXISTE' }, 'discount_code'], [{ paymentMethod: 'spei' }, 'spei']] as const) {
        const res = await session(b.token, [item], { ...extra, useStoreCredit: true, expectedCreditCents: 3000 });
        expect(res.status).toBe(422);
        expect(res.body.error).toMatchObject({ code: 'STORE_CREDIT_NOT_COMBINABLE', details: { with: w } });
      }
      expect(await h.prisma.order.count({ where: { userId: b.id } })).toBe(0);
      expect(await balance(b.id)).toBe(3000);
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: item } })).status).toBe('listed');
    });

    it('18/19: lo que está fuera del alcance no se cubre; abrirlo en el dial lo hace elegible sin desplegar', async () => {
      const b = await buyer(9_000_000);
      const raw = await piece();
      const graded = await piece({ productType: 'graded', rawCondition: null, gradingCompany: 'PSA', gradeValue: '10', listPriceCents: 5000 });
      const before = (await quote(b.token, [raw, graded], { useStoreCredit: true })).body;
      const unit = (id: string) => before.items.find((i: any) => i.inventoryItemId === id).unitPriceCents as number;
      expect(before.storeCredit).toMatchObject({ eligibleCents: unit(raw), appliedCents: Math.min(unit(raw), before.breakdown.totalCents - 1000) });
      await setScope(['raw', 'graded']);
      const after = (await quote(b.token, [raw, graded], { useStoreCredit: true })).body;
      expect(after.storeCredit).toMatchObject({ eligibleCents: unit(raw) + unit(graded), scope: expect.arrayContaining(['raw', 'graded']) });
      await setScope(['sealed']);
      expect((await quote(b.token, [raw], { useStoreCredit: true })).body.storeCredit).toMatchObject({ appliedCents: 0, unavailableReason: 'nothing_eligible' });
    });

    it('reintentar un pago: lo apartado en un pedido PROPIO pendiente sigue disponible (la casilla no desaparece)', async () => {
      const o = await partialOrder(); // el saldo entero quedó apartado
      expect(await balance(o.id)).toBe(0);
      for (const ids of [[o.item], [o.item, await piece()]]) {
        const res = await quote(o.token, ids, { useStoreCredit: true });
        expect(res.body.storeCredit).toMatchObject({ balanceCents: 3000, appliedCents: 3000, cardCents: res.body.breakdown.totalCents - 3000 });
      }
    });
  });

  describe('concurrencia e idempotencia', () => {
    it('12: dos checkouts simultáneos por el mismo saldo ⇒ un solo apartado, nunca negativo (5 rondas)', async () => {
      for (let round = 0; round < 5; round += 1) {
        const b = await buyer(3000);
        const [x, y] = [await piece(), await piece()];
        const res = await Promise.all([withCredit(b.token, [x], 3000), withCredit(b.token, [y], 3000)]);
        expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
        expect(res.find((r) => r.status === 409)!.body.error.code).toBe('STORE_CREDIT_CHANGED');
        expect(await balance(b.id)).toBe(0);
        const holds = await h.prisma.storeCreditHold.findMany({ where: { userId: b.id } });
        expect(holds.map((x) => [x.status, x.amountCents])).toEqual([['reserved', 3000]]);
      }
    });

    it('15: doble clic ⇒ una orden, un apartado, un PaymentIntent por total − crédito', async () => {
      const b = await buyer(3000);
      const item = await piece();
      const total = await totalOf(b.token, [item]);
      const before = h.stripe.createdIntents.length;
      const res = await Promise.all([withCredit(b.token, [item], 3000), withCredit(b.token, [item], 3000)]);
      expect(res.map((r) => r.status).sort()).toEqual([200, 201]);
      expect(new Set(res.map((r) => r.body.orderId)).size).toBe(1);
      expect(new Set(res.map((r) => r.body.stripe.paymentIntentId)).size).toBe(1);
      expect(h.stripe.createdIntents.slice(before).map((p) => p.amountCents)).toEqual([total - 3000]);
      expect(await h.prisma.storeCreditHold.count({ where: { userId: b.id } })).toBe(1);
      // Con la reserva propia congelada, la cotización muestra lo apartado (y el saldo que volvería).
      expect((await quote(b.token, [item], { useStoreCredit: true })).body.storeCredit).toMatchObject({ balanceCents: 3000, appliedCents: 3000, cardCents: total - 3000 });
    });
  });

  describe('13: el apartado vuelve una sola vez', () => {
    const released = async (o: { id: string; orderId: string }) => {
      expect((await order(o.orderId)).status).toBe('failed');
      expect(await count(o.orderId, 'liberacion')).toBe(1);
      expect(await balance(o.id)).toBe(3000);
    };

    it('rechazo de tarjeta + cancelación del mismo PI', async () => {
      const o = await partialOrder();
      await piEvent('payment_intent.payment_failed', o.pi);
      await piEvent('payment_intent.canceled', o.pi);
      await released(o);
    });

    it('vencimiento', async () => {
      const o = await partialOrder();
      await orders.sweepExpiredReservations(new Date(Date.now() + 2 * 3_600_000));
      await sweep.run();
      await released(o);
    });

    it('sustitución (cambia a sin crédito) y falla de Stripe al crear el PI', async () => {
      const o = await partialOrder();
      const res = await session(o.token, [o.item]);
      expect(res.status).toBe(201);
      expect(res.body.supersededOrderIds).toEqual([o.orderId]);
      await released(o);

      const b = await buyer(3000);
      const item = await piece();
      jest.spyOn(h.stripe, 'createPaymentIntent').mockRejectedValueOnce(new Error('stripe down'));
      expect((await withCredit(b.token, [item], 3000)).status).toBe(503);
      const row = await h.prisma.order.findFirstOrThrow({ where: { userId: b.id } });
      await released({ id: b.id, orderId: row.id });
    });
  });

  describe('14: pago tardío', () => {
    it('con saldo ⇒ reaparta, liquida y consume (webhook duplicado no repite)', async () => {
      const o = await partialOrder();
      await piEvent('payment_intent.payment_failed', o.pi);
      await succeeded(o.pi, o.card, `evt_late_${o.orderId}`);
      await succeeded(o.pi, o.card, `evt_late_${o.orderId}`);
      await succeeded(o.pi, o.card);
      expect((await order(o.orderId)).status).toBe('settled');
      expect(await kinds(o.orderId)).toEqual(['apartado', 'liberacion', 'apartado', 'consumo']);
      expect(await balance(o.id)).toBe(0);
    });

    it('sin saldo ⇒ no liquida y devuelve la tarjeta una sola vez, aunque luego haya saldo', async () => {
      const o = await partialOrder();
      await piEvent('payment_intent.payment_failed', o.pi);
      await give(o.id, -3000);
      const calls = h.stripe.refundCreateCalls.length;
      await Promise.all([succeeded(o.pi, o.card), succeeded(o.pi, o.card)]);
      const mine = h.stripe.refundCreateCalls.slice(calls);
      expect(new Set(mine.map((c) => c.idempotencyKey))).toEqual(new Set([`late-nocredit:${o.orderId}`]));
      expect(mine.every((c) => c.amountCents === o.card)).toBe(true);
      expect((await order(o.orderId)).status).toBe('failed');
      expect(await count(o.orderId, 'consumo')).toBe(0);
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: o.item } })).status).toBe('listed');
      await give(o.id, 3000);
      await succeeded(o.pi, o.card);
      expect((await order(o.orderId)).status).toBe('failed');
      expect(await balance(o.id)).toBe(3000);
    });
  });

  describe('17: 100 % con crédito', () => {
    async function fullBuyer() {
      const b = await buyer(0);
      const item = await piece();
      const total = await totalOf(b.token, [item]);
      await give(b.id, total);
      return { ...b, item, total };
    }
    const assertSettledOnce = async (b: { id: string; item: string }, orderId: string) => {
      expect(await order(orderId)).toMatchObject({ status: 'settled', stripeFeeCents: 0, stripePaymentIntentId: null });
      expect(await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: b.item } })).toMatchObject({ status: 'in_custody', ownershipStatus: 'settled', ownerUserId: b.id });
      expect(await h.prisma.inventoryMovement.count({ where: { itemId: b.item, reason: 'settle' } })).toBe(1);
      expect(await h.prisma.vaultPlacement.count({ where: { orderId } })).toBe(1);
      expect(await kinds(orderId)).toEqual(['apartado', 'consumo']);
      expect(await balance(b.id)).toBe(0);
    };

    it('sin Stripe: liquida en la misma petición con correo, medición y lista de deseos', async () => {
      const measure = jest.spyOn(h.app.get(MeasurementService), 'enqueuePurchase');
      const wishes = jest.spyOn(h.app.get(WishlistService), 'consumeForSettledOrder');
      const b = await fullBuyer();
      const before = h.stripe.createdIntents.length;
      const res = await withCredit(b.token, [b.item], b.total);
      expect(res.status).toBe(201);
      expect(res.body.stripe).toBeUndefined();
      expect(res.body).toMatchObject({ storeCredit: { appliedCents: b.total, cardCents: 0 }, payment: { method: 'store_credit', status: 'paid' } });
      expect(h.stripe.createdIntents.length).toBe(before);
      await assertSettledOnce(b, res.body.orderId);
      expect(measure).toHaveBeenCalledWith(res.body.orderId);
      expect(wishes).toHaveBeenCalledWith(res.body.orderId);
      const mail = mails.find((m) => m.text.includes('Crédito en tienda'))!;
      expect(mail.text).not.toContain('Pagado con tarjeta');
    });

    it('si el proceso muere tras el commit: no se sustituye ni vence; el barrido liquida una sola vez', async () => {
      const b = await fullBuyer();
      const dead = jest.spyOn(orders, 'settleStoreCreditOrder').mockResolvedValue(undefined);
      const res = await withCredit(b.token, [b.item], b.total);
      expect(res.status).toBe(201);
      const orderId = res.body.orderId as string;
      expect((await order(orderId)).status).toBe('pending');
      dead.mockRestore();
      await Promise.all([sweep.run(), sweep.run(), sweep.run()]);
      await sweep.run();
      await assertSettledOnce(b, orderId);
    });

    it('un segundo intento sobre la pendiente la liquida y responde 409 PAYMENT_IN_PROGRESS', async () => {
      const b = await fullBuyer();
      const dead = jest.spyOn(orders, 'settleStoreCreditOrder').mockResolvedValueOnce(undefined);
      const res = await withCredit(b.token, [b.item], b.total);
      const other = await piece();
      const again = await session(b.token, [b.item, other]);
      expect(again.status).toBe(409);
      expect(again.body.error).toMatchObject({ code: 'PAYMENT_IN_PROGRESS', details: { orderId: res.body.orderId } });
      expect(dead).toHaveBeenCalledTimes(2);
      await assertSettledOnce(b, res.body.orderId);
    });

    it('el barrido de reservas vencidas tampoco la vence: la liquida', async () => {
      const b = await fullBuyer();
      jest.spyOn(orders, 'settleStoreCreditOrder').mockResolvedValueOnce(undefined);
      const res = await withCredit(b.token, [b.item], b.total);
      await orders.sweepExpiredReservations(new Date(Date.now() + 2 * 3_600_000));
      await assertSettledOnce(b, res.body.orderId);
    });
  });

  describe('barrido: cuadre saldo vs libro', () => {
    it('manda el libro: corrige el saldo, una vez al día', async () => {
      const b = await buyer(700);
      await h.prisma.storeCreditAccount.update({ where: { userId: b.id }, data: { balanceCents: 900 } });
      const day = new Date(Date.UTC(2031, 0, 1, 12) + seq * 86_400_000 * 2 + (Date.now() % 100_000) * 86_400_000);
      const first = await sweep.run(day);
      expect(first.reconciled!.corrected).toBeGreaterThanOrEqual(1);
      expect(await balance(b.id)).toBe(700);
      expect((await sweep.run(day)).reconciled).toBeNull();
    });
  });

  describe('SC-6: `charge.refunded` a la vez que el pago, con crédito', () => {
    it('ningún 503 por interbloqueo y el saldo vuelve una sola vez (30 rondas)', async () => {
      const codes: string[] = [];
      for (let n = 0; n < 30; n += 1) {
        const s = await partialOrder();
        const [pay, ref] = await Promise.all([succeeded(s.pi, s.card), chargeRefunded(s.pi, s.card, s.card)]);
        codes.push(`${pay.status}/${ref.status}`);
        await succeeded(s.pi, s.card);
        await chargeRefunded(s.pi, s.card, s.card);
        expect(await balance(s.id)).toBe(3000);
        expect((await order(s.orderId)).status).toBe('refunded');
      }
      // eslint-disable-next-line no-console
      console.log(`[SC-6 pago‖reembolso] sin error: ${codes.filter((c) => c === '200/200').length}/30`);
      expect(codes.filter((c) => c !== '200/200')).toEqual([]);
    }, 120_000);
  });

  describe('23: panel de Stripe y contracargo', () => {
    it('total desde el panel ⇒ el crédito consumido vuelve una sola vez; parcial ⇒ no', async () => {
      const o = await partialOrder();
      await succeeded(o.pi, o.card);
      await chargeRefunded(o.pi, o.card, 500);
      expect(await balance(o.id)).toBe(0);
      await chargeRefunded(o.pi, o.card, o.card, `evt_full_${o.orderId}`);
      await chargeRefunded(o.pi, o.card, o.card, `evt_full_${o.orderId}`);
      await chargeRefunded(o.pi, o.card, o.card);
      expect((await order(o.orderId)).status).toBe('refunded');
      expect(await balance(o.id)).toBe(3000);
      expect(await count(o.orderId, 'devolucion')).toBe(1);
    });

    it('total de una orden nunca liquidada ⇒ libera el apartado', async () => {
      const o = await partialOrder();
      await chargeRefunded(o.pi, o.card, o.card);
      expect((await order(o.orderId)).status).toBe('refunded');
      expect(await kinds(o.orderId)).toEqual(['apartado', 'liberacion']);
      expect(await balance(o.id)).toBe(3000);
    });

    it('contracargo: no abona; un apartado vivo pasa a consumido', async () => {
      const o = await partialOrder();
      await h.sendStripeWebhook({ type: 'charge.dispute.created', data: { object: { object: 'dispute', payment_intent: o.pi } } });
      expect((await order(o.orderId)).status).toBe('chargeback');
      expect((await h.prisma.storeCreditHold.findUniqueOrThrow({ where: { orderId: o.orderId } })).status).toBe('consumed');
      expect(await balance(o.id)).toBe(0);
      expect(await count(o.orderId, 'devolucion')).toBe(0);
    });
  });

});
