/**
 * lak-spei-gates.e2e-spec.ts — correcciones de §SPEI tras los gates de qa y seguridad-lead (SPEI-S1..S4, QA BLOQUEANTE-1, IMPORTANTE-1/2, menores 1/2/5).
 * Postgres REAL + app Nest REAL + Stripe SIMULADO. Cada prueba nace ROJA contra el código del commit a366f27e.
 */
import { E2EHarness } from './helpers/e2e-app';
import { CaptureMail } from './helpers/spend-db';
import { MAIL_PORT } from '../../src/modules/mail/mail.port';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_FOLIOS, E2E_USERS } from '../../prisma/e2e-fixtures';
import { OrderReservationSweepJobService } from '../../src/jobs/order-reservation-sweep.service';
import { SpeiJobsService } from '../../src/modules/payments/spei/spei-jobs.service';
import { SPEI_CACHE, SpeiCache } from '../../src/modules/payments/spei/spei-cache';
import { SpeiService, SPEI_RETURN_BACKOFF_MIN, SPEI_RETURN_NAMESPACE } from '../../src/modules/payments/spei/spei.service';
import { OrdersService } from '../../src/modules/orders/orders.service';

const RUN = `g${Date.now().toString(36)}`;
const ADDRESS = {
  line1: 'Av. Reforma 100', line2: 'Depto 3', neighborhood: 'Juárez', city: 'Ciudad de México', state: 'CDMX', postalCode: '06600', country: 'MX', phone: '5512345678',
  recipientFirstName: 'Juan', recipientLastName: 'Pérez López',
};
const DAY = 24 * 3_600_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('E2E — §SPEI correcciones de los gates', () => {
  let h: E2EHarness;
  let mail: CaptureMail;
  let adminToken: string;
  let operatorToken: string;
  let template: { cardId: string; locationId: string | null };
  let seq = 0;

  const email = () => `speigate.${RUN}.${++seq}@example.com`;
  const mkItem = async (): Promise<string> =>
    (
      await h.prisma.inventoryItem.create({
        data: { folio: `E2E-SG-${RUN}-${++seq}`, cardId: template.cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal', ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 70000, locationId: template.locationId },
      })
    ).id;
  const setSetting = (key: string, value: unknown) => h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value as never }, update: { valueJson: value as never } });
  const clearSetting = (key: string) => h.prisma.configSetting.deleteMany({ where: { key } });
  const spei = () => h.app.get(SpeiService);
  const jobs = () => h.app.get(SpeiJobsService);
  const cache = () => h.app.get<SpeiCache>(SPEI_CACHE);
  const session = (body: Record<string, unknown>) => h.api('POST', '/checkout/guest/session', { json: { email: email(), acceptedTerms: true, locale: 'es', ...body } });
  const speiOrder = async () => {
    const itemId = await mkItem();
    const em = email();
    const res = await session({ inventoryItemIds: [itemId], email: em, shippingAddress: ADDRESS, paymentMethod: 'spei' });
    expect(res.status).toBe(201);
    const order = await h.prisma.order.findUniqueOrThrow({ where: { id: res.body.orderId } });
    return { itemId, email: em, order, orderId: order.id, pi: order.stripePaymentIntentId as string, customerId: order.stripeCustomerId as string };
  };
  const succeededEvent = (pi: string) => h.sendStripeWebhook({ type: 'payment_intent.succeeded', data: { object: h.stripe.rawSpeiPi(pi) } });
  const fundsAvailable = (customer: string) => h.sendStripeWebhook({ type: 'cash_balance.funds_available', data: { object: { object: 'cash_balance', customer } } });
  const rowsOf = (customerId: string) => h.prisma.speiBalanceReturn.findMany({ where: { stripeCustomerId: customerId } });
  const callsOf = (customerId: string) => h.stripe.balanceReturnCalls.filter((c) => c.customerId === customerId);
  const mailsTo = (to: string) => mail.sent.filter((m) => m.to === to);
  const ageOut = async (orderId: string) => {
    const past = new Date(Date.now() - 5 * 60_000);
    await h.prisma.order.update({ where: { id: orderId }, data: { paymentExpiresAt: past } });
    await h.prisma.inventoryItem.updateMany({ where: { reservedByOrderId: orderId }, data: { reservedUntil: past } });
  };
  /** Excedente de 3000c + Stripe caído ⇒ 6 fallos ⇒ cuarentena `retries_exhausted`. El dinero SIGUE en el saldo del Customer. */
  const toQuarantine = async () => {
    h.stripe.balanceReturnOutcome = 'transient';
    const o = await speiOrder();
    h.stripe.fundSpei(o.customerId, o.order.totalCents + 3000);
    await succeededEvent(o.pi);
    await fundsAvailable(o.customerId);
    expect(callsOf(o.customerId)).toHaveLength(0); // §SPEI-NADA-SALE-SOLO: marcar no llama a Stripe
    expect((await devolver(o.customerId)).status).toBe(200); // 1.er intento (falla ⇒ backoff)
    let t = Date.now();
    for (let k = 2; k <= 6; k++) {
      t += SPEI_RETURN_BACKOFF_MIN[k - 2] * 60_000 + 1000;
      await jobs().runBalanceReturns(new Date(t));
    }
    const rows = await rowsOf(o.customerId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'quarantine', reason: 'retries_exhausted', amountCents: 3000 });
    expect(callsOf(o.customerId)).toHaveLength(6);
    return { ...o, row: rows[0] };
  };
  /** §SPEI-NADA-SALE-SOLO: el humano pulsa «Devolver» sobre la marca abierta del Customer (la ÚNICA vía hacia Stripe). */
  const openExcess = (customerId: string) => h.prisma.speiExcess.findFirst({ where: { stripeCustomerId: customerId, status: 'open' } });
  const devolver = async (customerId: string, token = adminToken) => {
    const ex = await openExcess(customerId);
    expect(ex).toBeTruthy();
    return h.api('POST', `/admin/spei-excesses/${ex!.id}/return`, { token });
  };
  const resolve = (id: string, json: Record<string, unknown>, token = adminToken) => h.api('POST', `/admin/spei/returns/${id}/resolve`, { token, json });

  beforeAll(async () => {
    mail = new CaptureMail();
    h = await E2EHarness.create((b) => b.overrideProvider(MAIL_PORT).useValue(mail));
    await seedE2E(h.prisma);
    adminToken = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operatorToken = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    template = (await h.prisma.inventoryItem.findUnique({ where: { folio: E2E_FOLIOS.listedCharizard }, select: { cardId: true, locationId: true } }))!;
  });
  beforeEach(async () => {
    mail.reset();
    await h.prisma.order.updateMany({ where: { paymentMethod: 'spei', status: 'pending' }, data: { status: 'failed', failureReason: 'canceled', failedAt: new Date() } });
    await h.prisma.speiBalanceReturn.deleteMany({});
    await h.prisma.speiExcess.deleteMany({});
    h.stripe.speiCapabilityValue = true;
    h.stripe.speiCreateFails = false;
    h.stripe.speiInstructionsMissing = false;
    h.stripe.balanceReturnOutcome = 'ok';
    for (const k of ['spei_mode', 'spei_reservation_ttl_hours', 'spei_max_pending_global']) await clearSetting(k);
    await jobs().runProbe(new Date(Date.now() + 7 * DAY));
    spei().resetPublicMemo();
  });
  afterAll(async () => {
    if (h) {
      const ids = (await h.prisma.order.findMany({ where: { guestEmail: { contains: `speigate.${RUN}` } }, select: { id: true } })).map((o) => o.id);
      await h.prisma.speiBalanceReturn.deleteMany({});
      await h.prisma.speiExcess.deleteMany({});
      await h.prisma.orderNotice.deleteMany({});
      await h.prisma.auditLog.deleteMany({ where: { action: 'spei.return_resolved' } });
      await h.prisma.order.deleteMany({ where: { id: { in: ids } } }).catch(() => undefined);
      await h.prisma.inventoryItem.deleteMany({ where: { folio: { startsWith: `E2E-SG-${RUN}-` } } }).catch(() => undefined);
    }
    await h?.close();
  });

  // ============================================================================================ A. SPEI-S1 / BLOQUEANTE-1
  describe('A. doble devolución tras cuarentena', () => {
    it('6 fallos ⇒ cuarentena ⇒ `resolve` sin verificar ⇒ 409 SPEI_BALANCE_NOT_ZERO; con `returnedOutsideStripe` cierra ⇒ Stripe se recupera ⇒ el barrido NO devuelve otra vez (0 llamadas nuevas)', async () => {
      const q = await toQuarantine();
      const refuse = await resolve(q.row.id, { note: 'devuelto por banco' });
      expect(refuse.status).toBe(409);
      expect(refuse.body.error.code).toBe('SPEI_BALANCE_NOT_ZERO');
      expect((await rowsOf(q.customerId))[0].status).toBe('quarantine'); // sigue congelada
      const ok = await resolve(q.row.id, { note: 'devuelto por banco', returnedOutsideStripe: true });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ status: 'returned', changed: true });
      const audit = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'spei.return_resolved', entityId: q.row.id } });
      expect(audit.after).toMatchObject({ stripeBalanceCents: 3000, returnedOutsideStripe: true });
      // Stripe se recupera; el saldo (3000c) sigue ahí porque se devolvió FUERA de Stripe.
      h.stripe.balanceReturnOutcome = 'ok';
      await jobs().runDailyBalanceScan();
      expect(await openExcess(q.customerId)).toBeNull(); // saldo = piso congelado: nada que marcar
      await fundsAvailable(q.customerId);
      expect(callsOf(q.customerId)).toHaveLength(6); // 0 llamadas nuevas a refunds.create
      expect(await rowsOf(q.customerId)).toHaveLength(1);
    });

    it('cuarentena SIN resolver + 3 barridos + un evento de saldo ⇒ 0 filas nuevas y 0 llamadas nuevas', async () => {
      const q = await toQuarantine();
      h.stripe.balanceReturnOutcome = 'ok';
      for (let i = 0; i < 3; i++) await jobs().runDailyBalanceScan(new Date(Date.now() + (i + 1) * DAY));
      await fundsAvailable(q.customerId);
      expect(await rowsOf(q.customerId)).toHaveLength(1);
      expect(callsOf(q.customerId)).toHaveLength(6);
    });

    it('`resolve` con el saldo en 0 en Stripe cierra, guarda el saldo leído en la auditoría, y un depósito NUEVO después sí se devuelve', async () => {
      const q = await toQuarantine();
      h.stripe.cashBalance.set(q.customerId, 0); // el dinero salió de verdad
      const ok = await resolve(q.row.id, { note: 'verificado en el panel de Stripe' });
      expect(ok.status).toBe(200);
      const audit = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'spei.return_resolved', entityId: q.row.id } });
      expect(audit.after).toMatchObject({ stripeBalanceCents: 0, returnedOutsideStripe: false });
      expect(await resolve(q.row.id, { note: 'otra vez' }).then((r) => r.body.changed)).toBe(false);
      h.stripe.balanceReturnOutcome = 'ok';
      h.stripe.cashBalance.set(q.customerId, 1200); // llegó dinero nuevo
      await jobs().runDailyBalanceScan(new Date(Date.now() + 8 * 3_600_000 + 49 * 3_600_000));
      expect(await rowsOf(q.customerId)).toHaveLength(1); // marcar no crea devolución
      expect(callsOf(q.customerId)).toHaveLength(6);
      expect((await openExcess(q.customerId))).toMatchObject({ amountCents: 1200 });
      expect((await devolver(q.customerId)).status).toBe(200); // el humano lo devuelve
      const rows = await rowsOf(q.customerId);
      expect(rows).toHaveLength(2);
      expect(rows.find((r) => r.amountCents === 1200)).toMatchObject({ approvedBy: expect.any(String) });
    });

    it('el saldo se lee DENTRO del candado: dos eventos simultáneos con el saldo ya devuelto por el primero ⇒ UNA devolución', async () => {
      h.stripe.balanceReturnOutcome = 'succeeded';
      const o = await speiOrder();
      h.stripe.fundSpei(o.customerId, o.order.totalCents + 2500);
      await succeededEvent(o.pi);
      await Promise.all([1, 2, 3, 4].map((i) => spei().markBalance(o.customerId, `race-${i}`)));
      expect(await rowsOf(o.customerId)).toHaveLength(0); // SPEI-26: marcar no devuelve nada
      expect(callsOf(o.customerId)).toHaveLength(0);
      expect(await h.prisma.speiExcess.findMany({ where: { stripeCustomerId: o.customerId } })).toMatchObject([{ status: 'open', reason: 'excess', amountCents: 2500 }]); // 4 eventos ⇒ 1 marca
      // 4 clics simultáneos en «Devolver» ⇒ UNA devolución y UNA llamada (saldo leído bajo el candado, idempotente).
      const ex = await openExcess(o.customerId);
      const clicks = await Promise.all([1, 2, 3, 4].map(() => h.api('POST', `/admin/spei-excesses/${ex!.id}/return`, { token: adminToken })));
      expect(clicks.map((c) => c.status)).toEqual([200, 200, 200, 200]);
      expect(await rowsOf(o.customerId)).toHaveLength(1);
      expect(callsOf(o.customerId)).toHaveLength(1);
      expect((await rowsOf(o.customerId))[0]).toMatchObject({ stripeTxnId: `manual:${ex!.id}`, amountCents: 2500, status: 'returned' });
    });

    it('«Devolver» simultáneo cuando quien tiene el candado FALLA con 409: los que esperan reciben ese MISMO 409 al reintentar (no 503 BUSY_TRY_AGAIN)', async () => {
      h.stripe.balanceReturnOutcome = 'succeeded';
      const o = await speiOrder();
      h.stripe.fundSpei(o.customerId, o.order.totalCents + 2500);
      await spei().markBalance(o.customerId, 'f409-0');
      const ex = (await openExcess(o.customerId))!;
      const st = h.stripe as any;
      const origRead = st.getCustomerCashBalanceCents.bind(h.stripe);
      st.getCustomerCashBalanceCents = async () => { await sleep(600); return 0; }; // el saldo ya no existe ⇒ 409 SPEI_EXCESS_NOT_RETURNABLE bajo el candado
      try {
        const clicks = await Promise.all([1, 2, 3].map(() => h.api('POST', `/admin/spei-excesses/${ex.id}/return`, { token: adminToken })));
        expect(clicks.map((c) => `${c.status}:${c.body?.error?.code}`)).toEqual(Array(3).fill('409:SPEI_EXCESS_NOT_RETURNABLE'));
      } finally {
        st.getCustomerCashBalanceCents = origRead;
      }
      expect(await rowsOf(o.customerId)).toHaveLength(0);
      expect(callsOf(o.customerId)).toHaveLength(0);
    });

    it('SPEI-RACE-DEVOLUCION (determinista): lectura de saldo VIEJA (anterior a la baja de Stripe) con la fila 1 ya `returned` ⇒ UNA fila y UNA llamada, porque la llamada a Stripe va bajo el mismo candado', async () => {
      h.stripe.balanceReturnOutcome = 'succeeded';
      const o = await speiOrder();
      h.stripe.fundSpei(o.customerId, o.order.totalCents + 2500);
      const st = h.stripe as any;
      const origRead = st.getCustomerCashBalanceCents.bind(h.stripe);
      const origReturn = st.createBalanceReturn.bind(h.stripe);
      let reads = 0;
      // Stripe tarda 200 ms en aplicar la devolución; la 2.ª lectura de saldo se toma ANTES de esa baja pero llega cuando la fila 1 ya está `returned`.
      st.createBalanceReturn = async (...a: unknown[]) => { await sleep(200); return origReturn(...a); };
      st.getCustomerCashBalanceCents = async (id: string) => {
        reads += 1;
        const v = await origRead(id);
        if (reads >= 2) await sleep(900); // ya hay 1 fila `returned`; este valor quedó viejo
        return v;
      };
      try {
        await spei().markBalance(o.customerId, 'det-0'); // marca (lee el saldo, no llama a Stripe)
        const ex = (await openExcess(o.customerId))!;
        reads = 0;
        const first = spei().returnExcess(ex.id, 'actor-1');
        await sleep(50);
        const second = spei().returnExcess(ex.id, 'actor-2').catch((e: unknown) => e);
        await Promise.all([first, second]);
      } finally {
        st.getCustomerCashBalanceCents = origRead;
        st.createBalanceReturn = origReturn;
      }
      expect(await rowsOf(o.customerId)).toHaveLength(1);
      expect(callsOf(o.customerId)).toHaveLength(1);
    });

    it('QA menor 2: el correo «Te devolvemos» sale SOLO cuando Stripe confirma la devolución', async () => {
      const o = await speiOrder();
      await h.prisma.order.update({ where: { id: o.orderId }, data: { paymentExpiresAt: new Date(Date.now() - 60_000) } });
      await ageOut(o.orderId);
      await h.app.get(OrderReservationSweepJobService).run();
      h.stripe.fundSpei(o.customerId, o.order.totalCents);
      await h.sendStripeWebhook({ type: 'customer_cash_balance_transaction.created', data: { object: { id: `cbt_${RUN}_m2`, object: 'customer_cash_balance_transaction', type: 'funded', customer: o.customerId, net_amount: 1 } } });
      expect(await rowsOf(o.customerId)).toHaveLength(0); // marcado, no devuelto
      expect((await devolver(o.customerId)).status).toBe(200);
      const row = (await rowsOf(o.customerId))[0];
      expect(row.status).toBe('pending');
      expect(mailsTo(o.email).filter((m) => m.subject.includes('Te devolvemos'))).toHaveLength(0); // Stripe aún no confirmó
      await h.sendStripeWebhook({ type: 'refund.updated', data: { object: { id: row.stripeRefundId, object: 'refund', status: 'succeeded', amount: row.amountCents, metadata: { speiReturnId: row.id } } } });
      expect(mailsTo(o.email).filter((m) => m.subject.includes('Te devolvemos'))).toHaveLength(1);
      // Y un fallo de Stripe ⇒ ningún correo de «te devolvemos».
      const o2 = await speiOrder();
      h.stripe.fundSpei(o2.customerId, o2.order.totalCents + 900);
      await succeededEvent(o2.pi);
      await fundsAvailable(o2.customerId);
      await devolver(o2.customerId);
      const r2 = (await rowsOf(o2.customerId))[0];
      await h.sendStripeWebhook({ type: 'refund.failed', data: { object: { id: r2.stripeRefundId, object: 'refund', status: 'failed', amount: 900, metadata: { speiReturnId: r2.id } } } });
      expect(mailsTo(o2.email).filter((m) => m.subject.includes('Te devolvemos'))).toHaveLength(0);
    });

    it('QA menor 5: la cuarentena nunca guarda `stripeCustomerId: unknown`; sin Customer no se crea la fila', async () => {
      const o = await speiOrder();
      await h.prisma.order.update({ where: { id: o.orderId }, data: { stripeCustomerId: null } });
      await spei().onOrderRefundFailed({ id: `re_${RUN}_unk`, amount: 4000, payment_intent: o.pi });
      expect(await h.prisma.speiBalanceReturn.count({ where: { stripeCustomerId: 'unknown' } })).toBe(0);
      expect(await h.prisma.speiBalanceReturn.count({ where: { stripeTxnId: `refund-failed:re_${RUN}_unk` } })).toBe(0);
    });
  });

  // ============================================================================================ F. re-gate QA (I-1, I-2, M-1, M-5)
  describe('F. re-gate de QA', () => {
    const lastAudit = (id: string) => h.prisma.auditLog.findFirstOrThrow({ where: { action: 'spei.return_resolved', entityId: id } });

    it('I-1 / Q4: `returnedOutsideStripe` guarda `frozenCents` (fila y auditoría); una transferencia NUEVA de 5000 después ⇒ 1 devolución de exactamente 5000', async () => {
      const q = await toQuarantine();
      h.stripe.cashBalance.set(q.customerId, 8000);
      expect((await resolve(q.row.id, { note: 'devuelto por banco', returnedOutsideStripe: true })).status).toBe(200);
      expect((await rowsOf(q.customerId))[0]).toMatchObject({ status: 'returned', reason: 'manual_outside_stripe', frozenCents: 8000 });
      expect((await lastAudit(q.row.id)).after).toMatchObject({ stripeBalanceCents: 8000, frozenCents: 8000, returnedOutsideStripe: true });
      // Sin dinero nuevo: nada se devuelve (el saldo congelado ya salió por fuera).
      await jobs().runDailyBalanceScan();
      expect(await openExcess(q.customerId)).toBeNull(); // el saldo congelado ya salió por fuera: no se marca
      expect(callsOf(q.customerId)).toHaveLength(6);
      h.stripe.balanceReturnOutcome = 'ok';
      h.stripe.cashBalance.set(q.customerId, 13000); // llegan 5000 nuevos
      await fundsAvailable(q.customerId);
      expect(callsOf(q.customerId)).toHaveLength(6); // se MARCA, no se devuelve solo
      expect((await openExcess(q.customerId))).toMatchObject({ amountCents: 5000 });
      expect((await devolver(q.customerId)).status).toBe(200);
      const calls = callsOf(q.customerId);
      expect(calls).toHaveLength(7);
      expect(calls[6].amountCents).toBe(5000);
      expect((await rowsOf(q.customerId)).filter((r) => r.status !== 'returned' || r.reason !== 'manual_outside_stripe').filter((r) => r.amountCents === 5000)).toHaveLength(1);
    });

    it('I-1 / Q6: cuarentena de otra causa + 2000 nuevos ⇒ nada se devuelve y `resolve` sin indicador da 409; con el indicador congela 5000 y un depósito posterior sí se devuelve', async () => {
      const q = await toQuarantine(); // 3000 atascados
      h.stripe.cashBalance.set(q.customerId, 5000); // +2000
      h.stripe.balanceReturnOutcome = 'ok';
      await fundsAvailable(q.customerId);
      expect(callsOf(q.customerId)).toHaveLength(6); // congelado por la cuarentena
      const refuse = await resolve(q.row.id, { note: 'sin verificar el saldo' });
      expect(refuse.status).toBe(409);
      expect(refuse.body.error.code).toBe('SPEI_BALANCE_NOT_ZERO');
      expect((await resolve(q.row.id, { note: 'devuelto por banco', returnedOutsideStripe: true })).status).toBe(200);
      expect((await rowsOf(q.customerId))[0].frozenCents).toBe(5000);
      h.stripe.cashBalance.set(q.customerId, 6000);
      await fundsAvailable(q.customerId);
      expect((await devolver(q.customerId)).status).toBe(200);
      const calls = callsOf(q.customerId);
      expect(calls).toHaveLength(7);
      expect(calls[6].amountCents).toBe(1000);
    });

    it('M-1: dinero NUEVO mayor que lo ya devuelto y confirmado ⇒ se devuelve la diferencia exacta, aun con 4 eventos en paralelo (el saldo se lee dentro del candado)', async () => {
      h.stripe.balanceReturnOutcome = 'succeeded';
      const o = await speiOrder();
      h.stripe.fundSpei(o.customerId, o.order.totalCents + 2500);
      await succeededEvent(o.pi);
      await fundsAvailable(o.customerId);
      expect(callsOf(o.customerId)).toHaveLength(0);
      await devolver(o.customerId);
      expect(callsOf(o.customerId).map((c) => c.amountCents)).toEqual([2500]);
      expect((await rowsOf(o.customerId))[0].status).toBe('returned');
      expect(await h.prisma.speiExcess.count({ where: { stripeCustomerId: o.customerId, status: 'returned' } })).toBe(1); // Stripe confirmó ⇒ la marca se cierra
      h.stripe.cashBalance.set(o.customerId, 4200); // 4200 nuevos, SIN esperar 48 h ni 72 h
      await Promise.all([1, 2, 3, 4].map((i) => spei().markBalance(o.customerId, `m1-${i}`)));
      expect(callsOf(o.customerId)).toHaveLength(1); // marcar no llama a Stripe
      await devolver(o.customerId);
      expect(callsOf(o.customerId).map((c) => c.amountCents)).toEqual([2500, 4200]);
      expect(await rowsOf(o.customerId)).toHaveLength(2);
    });

    it('M-1: con el saldo de Stripe atrasado (la devolución pedida aún no lo bajó) y dinero nuevo ⇒ se devuelve SOLO lo nuevo en el mismo barrido', async () => {
      h.stripe.balanceReturnOutcome = 'ok';
      const o = await speiOrder();
      h.stripe.fundSpei(o.customerId, o.order.totalCents + 2500);
      await succeededEvent(o.pi);
      await fundsAvailable(o.customerId);
      await devolver(o.customerId);
      expect(callsOf(o.customerId).map((c) => c.amountCents)).toEqual([2500]);
      expect((await rowsOf(o.customerId))[0].status).toBe('pending');
      h.stripe.cashBalance.set(o.customerId, 2500 + 1700); // el saldo no bajó y llegaron 1700
      await jobs().runDailyBalanceScan(new Date(Date.now() + 3_600_000));
      expect(callsOf(o.customerId)).toHaveLength(1); // el barrido NUNCA devuelve; con la devolución en vuelo no abre otra marca
      // Stripe confirma la 1.ª ⇒ la marca se cierra; el saldo real baja y el dinero nuevo se MARCA en el siguiente barrido.
      const first = (await rowsOf(o.customerId))[0];
      await h.sendStripeWebhook({ type: 'refund.updated', data: { object: { id: first.stripeRefundId, object: 'refund', status: 'succeeded', amount: 2500, metadata: { speiReturnId: first.id } } } });
      h.stripe.cashBalance.set(o.customerId, 1700);
      await jobs().runDailyBalanceScan(new Date(Date.now() + 2 * DAY));
      expect(callsOf(o.customerId)).toHaveLength(1);
      expect((await openExcess(o.customerId))).toMatchObject({ amountCents: 1700 });
      await devolver(o.customerId);
      expect(callsOf(o.customerId).map((c) => c.amountCents)).toEqual([2500, 1700]);
    });

    it('M-1: el saldo se lee DENTRO del candado: si otro proceso ya lo devolvió mientras esta llamada esperaba el candado ⇒ 0 llamadas a Stripe', async () => {
      h.stripe.balanceReturnOutcome = 'succeeded';
      const o = await speiOrder();
      h.stripe.fundSpei(o.customerId, o.order.totalCents);
      await succeededEvent(o.pi);
      expect(await rowsOf(o.customerId)).toHaveLength(0);
      h.stripe.cashBalance.set(o.customerId, 4200); // dinero sobrante en el saldo
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      let locked!: () => void;
      const gotLock = new Promise<void>((r) => (locked = r));
      const holder = h.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SPEI_RETURN_NAMESPACE}::int, hashtext(${o.customerId}))`;
          locked();
          await held;
        },
        { timeout: 20_000 },
      );
      await gotLock;
      const waiting = spei().markBalance(o.customerId, 'm1-inside-lock'); // espera el candado
      await sleep(400);
      h.stripe.cashBalance.set(o.customerId, 0); // mientras tanto el dinero salió (otro proceso lo devolvió y Stripe lo confirmó)
      release();
      await holder;
      expect(await waiting).toBe('none');
      expect(callsOf(o.customerId)).toHaveLength(0);
      expect(await rowsOf(o.customerId)).toHaveLength(0);
    });

    it('I-2: tope global 5 y 12 sesiones paralelas desde IPs DISTINTAS ⇒ exactamente 5; el límite de 3 por IP sigue igual', async () => {
      await setSetting('spei_max_pending_global', 5);
      const items = await Promise.all(Array.from({ length: 12 }, () => mkItem()));
      const res = await Promise.all(
        items.map((itemId, i) =>
          h.api('POST', '/checkout/guest/session', { headers: { 'x-forwarded-for': `203.0.113.${10 + i}` }, json: { email: email(), acceptedTerms: true, locale: 'es', inventoryItemIds: [itemId], shippingAddress: ADDRESS, paymentMethod: 'spei' } }),
        ),
      );
      expect(res.filter((r) => r.status === 201)).toHaveLength(5);
      expect(res.filter((r) => r.status === 409 && r.body.error?.code === 'SPEI_PENDING_LIMIT')).toHaveLength(7);
      expect(await h.prisma.order.count({ where: { paymentMethod: 'spei', status: 'pending' } })).toBe(5);
    });

    it('M-5: sin instrucciones y con el PI aún abierto (no se puede cancelar) la reserva y el «pendiente» se liberan EN EL ACTO, sin esperar 72 h', async () => {
      h.stripe.speiInstructionsMissing = true;
      h.stripe.voucherUntil = new Date(Date.now() + 72 * 3_600_000); // closePaymentIntent ⇒ closed=false
      try {
        const itemId = await mkItem();
        const res = await session({ inventoryItemIds: [itemId], shippingAddress: ADDRESS, paymentMethod: 'spei' });
        expect(res.status).toBe(503);
        expect(res.body.error.code).toBe('SPEI_INSTRUCTIONS_UNAVAILABLE');
        expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: itemId } })).status).toBe('listed');
        expect(await h.prisma.order.count({ where: { paymentMethod: 'spei', status: 'pending' } })).toBe(0);
      } finally {
        h.stripe.voucherUntil = null;
      }
    });
  });

  // ============================================================================================ B. sondeo fuera del camino público
  describe('B. el sondeo no corre en peticiones públicas', () => {
    const expireCache = async () => {
      await cache().set('spei:capability', '{}', 1); // lo que fuera que usara la caché corta: caducada
      await sleep(1100);
      spei().resetPublicMemo();
    };

    it('con la caché vencida, `GET /checkout/shipping-rule` hace 0 llamadas a Stripe y sigue mostrando el último resultado guardado', async () => {
      await expireCache();
      const before = h.stripe.speiCapabilityCalls;
      const rule = await h.api('GET', '/checkout/shipping-rule');
      expect(rule.status).toBe(200);
      expect(rule.body.speiAvailable).toBe(true);
      expect(h.stripe.speiCapabilityCalls).toBe(before);
    });

    it('sin resultado guardado ⇒ `speiAvailable=false` (y el checkout 409) con 0 llamadas; el job lo escribe y vuelve a ser true', async () => {
      await cache().set('spei:lastProbe', '{}', 1);
      await sleep(1100);
      spei().resetPublicMemo();
      const before = h.stripe.speiCapabilityCalls;
      expect((await h.api('GET', '/checkout/shipping-rule')).body.speiAvailable).toBe(false);
      const res = await session({ inventoryItemIds: [await mkItem()], shippingAddress: ADDRESS, paymentMethod: 'spei' });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SPEI_UNAVAILABLE');
      expect(h.stripe.speiCapabilityCalls).toBe(before);
      await jobs().runProbe(new Date(Date.now() + 7 * DAY));
      spei().resetPublicMemo();
      expect(h.stripe.speiCapabilityCalls).toBe(before + 1);
      expect((await h.api('GET', '/checkout/shipping-rule')).body.speiAvailable).toBe(true);
    });

    it('el job mide cada 15 min mientras SPEI está inactivo y cada 6 h mientras está activo, y siempre escribe el resultado', async () => {
      h.stripe.speiCapabilityValue = false;
      await jobs().runProbe(new Date(Date.now() + 7 * DAY));
      const base = h.stripe.speiCapabilityCalls;
      await jobs().runProbe(new Date(Date.now() + 7 * DAY + 15 * 60_000)); // inactivo ⇒ mide siempre
      expect(h.stripe.speiCapabilityCalls).toBe(base + 1);
      h.stripe.speiCapabilityValue = true;
      await jobs().runProbe(new Date(Date.now() + 7 * DAY));
      const active = h.stripe.speiCapabilityCalls;
      await jobs().runProbe(new Date(Date.now() + 15 * 60_000)); // activo y reciente ⇒ no mide
      expect(h.stripe.speiCapabilityCalls).toBe(active);
      await jobs().runProbe(new Date(Date.now() + 7 * 3_600_000)); // activo hace > 6 h ⇒ mide
      expect(h.stripe.speiCapabilityCalls).toBe(active + 1);
      expect(JSON.parse((await cache().get('spei:lastProbe')) as string)).toMatchObject({ available: true });
    });
  });

  // ============================================================================================ C. SPEI sin instrucciones
  describe('C. instrucciones no disponibles', () => {
    it('sin instrucciones, la sesión responde 503 SPEI_INSTRUCTIONS_UNAVAILABLE (nunca parece de tarjeta) y la pieza vuelve a estar a la venta', async () => {
      h.stripe.speiInstructionsMissing = true;
      const itemId = await mkItem();
      const res = await session({ inventoryItemIds: [itemId], shippingAddress: ADDRESS, paymentMethod: 'spei' });
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('SPEI_INSTRUCTIONS_UNAVAILABLE');
      expect(res.body.clientSecret).toBeUndefined();
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: itemId } })).status).toBe('listed');
      h.stripe.speiInstructionsMissing = false;
      expect((await session({ inventoryItemIds: [itemId], shippingAddress: ADDRESS, paymentMethod: 'spei' })).status).toBe(201);
    });
  });

  // ============================================================================================ D. límite de pendientes
  describe('D. límite de pendientes sin carrera', () => {
    it('SPEI-S2: 12 sesiones paralelas de la MISMA IP con correos distintos ⇒ exactamente 3 pasan', async () => {
      const items = await Promise.all(Array.from({ length: 12 }, () => mkItem()));
      const res = await Promise.all(items.map((itemId) => session({ inventoryItemIds: [itemId], shippingAddress: ADDRESS, paymentMethod: 'spei' })));
      const ok = res.filter((r) => r.status === 201);
      const limited = res.filter((r) => r.status === 409 && r.body.error?.code === 'SPEI_PENDING_LIMIT');
      expect(ok).toHaveLength(3);
      expect(limited).toHaveLength(9);
    });

    it('`spei_max_pending_global`: al superarlo ⇒ 409 SPEI_PENDING_LIMIT aunque la IP y el correo estén libres', async () => {
      await setSetting('spei_max_pending_global', 2);
      await h.prisma.order.updateMany({ where: { paymentMethod: 'spei', status: 'pending' }, data: { status: 'failed', failureReason: 'canceled', failedAt: new Date() } });
      expect((await session({ inventoryItemIds: [await mkItem()], shippingAddress: ADDRESS, paymentMethod: 'spei' })).status).toBe(201);
      expect((await session({ inventoryItemIds: [await mkItem()], shippingAddress: ADDRESS, paymentMethod: 'spei' })).status).toBe(201);
      const third = await session({ inventoryItemIds: [await mkItem()], shippingAddress: ADDRESS, paymentMethod: 'spei' });
      expect(third.status).toBe(409);
      expect(third.body.error.code).toBe('SPEI_PENDING_LIMIT');
      // La tarjeta no cuenta.
      expect((await session({ inventoryItemIds: [await mkItem()], shippingAddress: ADDRESS })).status).toBe(201);
    });

    it('los alias `+` NO se normalizan (decisión del arquitecto): a+1@ y a+2@ son correos distintos para el límite por correo', async () => {
      const base = `speigate.${RUN}.alias`;
      for (const tag of ['+1', '+2', '+3']) expect((await session({ inventoryItemIds: [await mkItem()], email: `${base}${tag}@example.com`, shippingAddress: ADDRESS, paymentMethod: 'spei' })).status).toBe(201);
    });
  });

  // ============================================================================================ E. menores
  describe('E. menores', () => {
    it('SPEI-S3: el `vault_operator` NO recibe CLABE ni referencia en `GET /admin/orders/:id`; el super_admin sí', async () => {
      const o = await speiOrder();
      const asOperator = await h.api('GET', `/admin/orders/${o.orderId}`, { token: operatorToken });
      expect(asOperator.status).toBe(200);
      expect(asOperator.body.payment).toBeUndefined();
      expect(JSON.stringify(asOperator.body)).not.toContain('646180110400000007');
      const asAdmin = await h.api('GET', `/admin/orders/${o.orderId}`, { token: adminToken });
      expect(asAdmin.body.payment).toMatchObject({ kind: 'spei', clabe: '646180110400000007' });
    });

    it('SPEI-S4: sin secreto el hash de IP nunca usa clave vacía: SPEI deja de ofrecerse (409) en lugar de degradar a `\'\'`', async () => {
      const saved = { jwt: process.env.JWT_ACCESS_SECRET, own: process.env.SPEI_IP_HASH_SECRET };
      try {
        delete process.env.SPEI_IP_HASH_SECRET;
        process.env.JWT_ACCESS_SECRET = '';
        spei().resetPublicMemo();
        await expect(h.app.get(OrdersService).prepareSpei('spei', '203.0.113.9')).rejects.toMatchObject({ response: { code: 'SPEI_UNAVAILABLE' } });
        expect(await spei().available()).toBe(false);
      } finally {
        if (saved.jwt === undefined) delete process.env.JWT_ACCESS_SECRET;
        else process.env.JWT_ACCESS_SECRET = saved.jwt;
        if (saved.own !== undefined) process.env.SPEI_IP_HASH_SECRET = saved.own;
        spei().resetPublicMemo();
      }
      const ok = await h.app.get(OrdersService).prepareSpei('spei', '203.0.113.9');
      expect(ok?.ipHash).toMatch(/^[0-9a-f]{32}$/);
    });

    it('QA menor 1: `spei-reconcile` con el PI `canceled` y el pedido `pending` ⇒ UN correo «venció» (idempotente)', async () => {
      const o = await speiOrder();
      h.stripe.speiIntents.get(o.pi)!.status = 'canceled'; // Stripe lo canceló y el webhook se perdió
      const r = await jobs().runReconcile();
      expect(r.canceled).toBeGreaterThanOrEqual(1);
      expect((await h.prisma.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe('failed');
      expect(mailsTo(o.email).filter((m) => m.subject.includes('venció'))).toHaveLength(1);
      await jobs().runReconcile();
      expect(mailsTo(o.email).filter((m) => m.subject.includes('venció'))).toHaveLength(1);
    });
  });

  // ============================================================================================ G. re-gate 2 de QA (B-1, I-3, M-5b, M-5c, M-7)
  describe('G. re-gate 2 de QA', () => {
    const stripeAny = () => h.stripe as any;
    const patch = <T,>(name: string, fn: (...a: any[]) => any, run: () => Promise<T>): Promise<T> => {
      const orig = stripeAny()[name].bind(h.stripe);
      stripeAny()[name] = fn;
      return run().finally(() => { stripeAny()[name] = orig; });
    };

    it('B-1: `resolve` con `returnedOutsideStripe:true` y el saldo de Stripe ilegible ⇒ 503, la fila sigue en cuarentena sin `frozenCents`, y el barrido no devuelve nada', async () => {
      const q = await toQuarantine();
      h.stripe.cashBalance.set(q.customerId, 3000); // ya pagados por banco; siguen en Stripe
      const res = await patch('getCustomerCashBalanceCents', async () => { throw new Error('e2e: stripe down'); }, () => resolve(q.row.id, { note: 'devuelto por banco', returnedOutsideStripe: true }));
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('PAYMENT_PROVIDER_UNAVAILABLE');
      expect((await rowsOf(q.customerId))[0]).toMatchObject({ status: 'quarantine', frozenCents: null });
      expect(await h.prisma.auditLog.count({ where: { action: 'spei.return_resolved', entityId: q.row.id } })).toBe(0);
      h.stripe.balanceReturnOutcome = 'succeeded';
      await jobs().runDailyBalanceScan(new Date(Date.now() + DAY));
      expect(callsOf(q.customerId)).toHaveLength(6); // 0 llamadas nuevas
      // Con lectura real, el mismo `resolve` sí cierra y congela 3000.
      expect((await resolve(q.row.id, { note: 'devuelto por banco', returnedOutsideStripe: true })).status).toBe(200);
      expect((await rowsOf(q.customerId))[0]).toMatchObject({ status: 'returned', frozenCents: 3000 });
    });

    it('I-3: piso congelado 8000, el saldo baja a 0 (lectura) y luego llegan 3000 ⇒ 1 devolución de exactamente 3000; el piso queda en 0', async () => {
      const q = await toQuarantine();
      h.stripe.cashBalance.set(q.customerId, 8000);
      expect((await resolve(q.row.id, { note: 'banco', returnedOutsideStripe: true })).status).toBe(200);
      h.stripe.balanceReturnOutcome = 'succeeded';
      h.stripe.cashBalance.set(q.customerId, 0);
      expect(await spei().markBalance(q.customerId, `i3a-${RUN}`)).toBe('none'); // lectura real en 0 ⇒ el piso baja
      expect((await rowsOf(q.customerId))[0].frozenCents).toBe(0);
      h.stripe.cashBalance.set(q.customerId, 3000);
      expect(await spei().markBalance(q.customerId, `i3b-${RUN}`)).toBe('marked');
      expect(callsOf(q.customerId)).toHaveLength(6);
      await devolver(q.customerId);
      expect(callsOf(q.customerId).slice(6).map((c) => c.amountCents)).toEqual([3000]);
    });

    it('B-2: la bajada del piso escribe `spei.floor_lowered` (anterior, nuevo, Customer, fila) en la misma transacción y no se repite sin nueva bajada', async () => {
      const q = await toQuarantine();
      h.stripe.cashBalance.set(q.customerId, 8000);
      expect((await resolve(q.row.id, { note: 'banco', returnedOutsideStripe: true })).status).toBe(200);
      h.stripe.cashBalance.set(q.customerId, 2500);
      await spei().markBalance(q.customerId, `b2a-${RUN}`);
      const logs = await h.prisma.auditLog.findMany({ where: { action: 'spei.floor_lowered', entityId: q.row.id } });
      expect(logs).toHaveLength(1);
      expect(logs[0].before).toMatchObject({ frozenCents: 8000 });
      expect(logs[0].after).toMatchObject({ frozenCents: 2500, stripeCustomerId: q.customerId, rowId: q.row.id });
      // Sin bajada (saldo igual al piso) no hay segunda fila.
      await spei().markBalance(q.customerId, `b2b-${RUN}`);
      expect(await h.prisma.auditLog.count({ where: { action: 'spei.floor_lowered', entityId: q.row.id } })).toBe(1);
    });

    for (const type of ['return_initiated', 'refunded_from_payment', 'applied_to_payment', 'funding_reversed', 'adjusted_for_overdraft']) {
      it(`I-3b: un evento de saldo \`${type}\` dispara la lectura: piso 8000, el saldo sale a 0 y luego entran 3000 ⇒ 1 devolución de 3000`, async () => {
        const q = await toQuarantine();
        h.stripe.cashBalance.set(q.customerId, 8000);
        expect((await resolve(q.row.id, { note: 'banco', returnedOutsideStripe: true })).status).toBe(200);
        h.stripe.balanceReturnOutcome = 'succeeded';
        h.stripe.cashBalance.set(q.customerId, 0);
        expect(await spei().onCashBalanceTransaction({ id: `cbt_out_${type}_${RUN}`, type, customer: q.customerId, net_amount: -8000 })).toBe('none');
        expect((await rowsOf(q.customerId))[0].frozenCents).toBe(0);
        h.stripe.cashBalance.set(q.customerId, 3000);
        expect(await spei().onCashBalanceTransaction({ id: `cbt_in_${type}_${RUN}`, type: 'funded', customer: q.customerId, net_amount: 3000 })).toBe('marked');
        expect(callsOf(q.customerId)).toHaveLength(6);
        await devolver(q.customerId);
        expect(callsOf(q.customerId).slice(6).map((c) => c.amountCents)).toEqual([3000]);
      });
    }

    it('I-3: una lectura FALLIDA no baja el piso (frozen 8000 sigue en 8000) y el exceso por encima del piso se devuelve normal', async () => {
      const q = await toQuarantine();
      h.stripe.cashBalance.set(q.customerId, 8000);
      expect((await resolve(q.row.id, { note: 'banco', returnedOutsideStripe: true })).status).toBe(200);
      h.stripe.balanceReturnOutcome = 'succeeded';
      await patch('getCustomerCashBalanceCents', async () => { throw new Error('e2e: stripe down'); }, () => spei().markBalance(q.customerId, `i3c-${RUN}`));
      expect((await rowsOf(q.customerId))[0].frozenCents).toBe(8000);
      h.stripe.cashBalance.set(q.customerId, 8000 + 1200);
      expect(await spei().markBalance(q.customerId, `i3d-${RUN}`)).toBe('marked');
      expect(callsOf(q.customerId)).toHaveLength(6);
      await devolver(q.customerId);
      expect(callsOf(q.customerId).slice(6).map((c) => c.amountCents)).toEqual([1200]);
    });

    it('M-7: con saldo = piso (nada que devolver) el resultado es `nothing_to_return`, no `frozen`; con la fila en cuarentena sí es `frozen`', async () => {
      const q = await toQuarantine();
      h.stripe.cashBalance.set(q.customerId, 5000);
      expect(await spei().markBalance(q.customerId, `m7a-${RUN}`)).toBe('frozen'); // cuarentena: congelado de verdad
      expect((await resolve(q.row.id, { note: 'banco', returnedOutsideStripe: true })).status).toBe(200);
      expect(await spei().markBalance(q.customerId, `m7b-${RUN}`)).toBe('nothing_to_return');
    });

    const noInstructions = async () => {
      h.stripe.speiInstructionsMissing = true;
      h.stripe.voucherUntil = new Date(Date.now() + 72 * 3_600_000); // `closePaymentIntent` ⇒ closed=false, requires_action
      const itemId = await mkItem();
      return itemId;
    };
    const itemStatus = async (id: string) => (await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id } })).status;

    it('M-5c: sin instrucciones y voucher vigente ⇒ el PI se CANCELA explícitamente y se libera la reserva', async () => {
      const itemId = await noInstructions();
      const canceledBefore = h.stripe.canceledIntents.length;
      try {
        const res = await session({ inventoryItemIds: [itemId], shippingAddress: ADDRESS, paymentMethod: 'spei' });
        expect(res.status).toBe(503);
        expect(h.stripe.canceledIntents.length - canceledBefore).toBe(1);
        expect(await itemStatus(itemId)).toBe('listed');
      } finally {
        h.stripe.voucherUntil = null;
      }
    });

    it('M-5c: si la cancelación del PI FALLA, la reserva NO se libera (espera el barrido normal) y sigue habiendo 503', async () => {
      const itemId = await noInstructions();
      try {
        const res = await patch('cancelPaymentIntent', async () => { throw new Error('e2e: cancel down'); }, () => session({ inventoryItemIds: [itemId], shippingAddress: ADDRESS, paymentMethod: 'spei' }));
        expect(res.status).toBe(503);
        expect(res.body.error.code).toBe('SPEI_INSTRUCTIONS_UNAVAILABLE');
        expect(await itemStatus(itemId)).not.toBe('listed');
        expect(await h.prisma.order.count({ where: { paymentMethod: 'spei', status: 'pending' } })).toBe(1);
      } finally {
        h.stripe.voucherUntil = null;
      }
    });

    it('M-5e: si la cancelación explícita lanza pero Stripe dice que el PI ya está `canceled`, la reserva se libera en el acto', async () => {
      const itemId = await noInstructions();
      try {
        const res = await patch('cancelPaymentIntent', async () => { throw new Error('e2e: cancel down'); }, () =>
          patch('getPaymentIntentStatus', async (id: string) => (id.startsWith('pi_') ? 'canceled' : null), () => session({ inventoryItemIds: [itemId], shippingAddress: ADDRESS, paymentMethod: 'spei' })),
        );
        expect(res.status).toBe(503);
        expect(await itemStatus(itemId)).toBe('listed');
      } finally {
        h.stripe.voucherUntil = null;
      }
    });

    // `processing` y `succeeded`: el doble de Stripe lanza al cancelar ambos, como Stripe real (M-5d).
    for (const state of ['succeeded', 'processing'] as const) {
      it(`M-5b: sin instrucciones y el PI ya está \`${state}\` ⇒ NO se libera la reserva ni el pedido`, async () => {
        h.stripe.speiInstructionsMissing = true;
        const itemId = await mkItem();
        const create = stripeAny().createSpeiPaymentIntent.bind(h.stripe);
        const res = await patch(
          'createSpeiPaymentIntent',
          async (...a: unknown[]) => {
            const read = await create(...a);
            stripeAny().speiIntents.get(read.id).status = state;
            return read;
          },
          () => session({ inventoryItemIds: [itemId], shippingAddress: ADDRESS, paymentMethod: 'spei' }),
        );
        expect(res.status).toBe(503);
        expect(await itemStatus(itemId)).not.toBe('listed');
        expect(await h.prisma.order.count({ where: { paymentMethod: 'spei', status: 'pending' } })).toBe(1);
      });
    }
  });
});
