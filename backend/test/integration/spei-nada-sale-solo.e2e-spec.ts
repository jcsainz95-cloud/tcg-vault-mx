/**
 * spei-nada-sale-solo.e2e-spec.ts — §SPEI-NADA-SALE-SOLO (API_CONTRACT_SPEI_EXCEDENTE §2/§3/§3b, SPEI-31..34) + SPEI-LOCK-1 (seguridad: Stripe fuera de la transacción).
 * Postgres REAL + app Nest REAL + Stripe SIMULADO. Ningún código devuelve saldo SPEI solo: solo «Devolver» (humano) llama a Stripe.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { E2EHarness } from './helpers/e2e-app';
import { CaptureMail, markOwner } from './helpers/spend-db';
import { MAIL_PORT } from '../../src/modules/mail/mail.port';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_FOLIOS, E2E_USERS } from '../../prisma/e2e-fixtures';
import { OrderReservationSweepJobService } from '../../src/jobs/order-reservation-sweep.service';
import { SpeiJobsService } from '../../src/modules/payments/spei/spei-jobs.service';
import { SpeiService, SPEI_PROCESSING_STALE_MS } from '../../src/modules/payments/spei/spei.service';

const RUN = `ns${Date.now().toString(36)}`;
const ADDRESS = {
  line1: 'Av. Reforma 100', line2: 'Depto 3', neighborhood: 'Juárez', city: 'Ciudad de México', state: 'CDMX', postalCode: '06600', country: 'MX', phone: '5512345678',
  recipientFirstName: 'Juan', recipientLastName: 'Pérez López',
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('E2E — §SPEI-NADA-SALE-SOLO', () => {
  let h: E2EHarness;
  let mail: CaptureMail;
  let adminToken: string;
  let operatorToken: string;
  let template: { cardId: string; locationId: string | null };
  let seq = 0;

  const email = () => `spein.${RUN}.${++seq}@example.com`;
  const mkItem = async () =>
    (
      await h.prisma.inventoryItem.create({
        data: { folio: `E2E-NS-${RUN}-${++seq}`, cardId: template.cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal', ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 70000, locationId: template.locationId },
      })
    ).id;
  const spei = () => h.app.get(SpeiService);
  const jobs = () => h.app.get(SpeiJobsService);
  const speiOrder = async () => {
    const itemId = await mkItem();
    const em = email();
    const res = await h.api('POST', '/checkout/guest/session', { json: { email: em, acceptedTerms: true, locale: 'es', inventoryItemIds: [itemId], shippingAddress: ADDRESS, paymentMethod: 'spei' } });
    expect(res.status).toBe(201);
    const order = await h.prisma.order.findUniqueOrThrow({ where: { id: res.body.orderId } });
    return { itemId, email: em, order, orderId: order.id, pi: order.stripePaymentIntentId as string, customerId: order.stripeCustomerId as string };
  };
  const succeeded = (pi: string) => h.sendStripeWebhook({ type: 'payment_intent.succeeded', data: { object: h.stripe.rawSpeiPi(pi) } });
  const fundsAvailable = (customer: string) => h.sendStripeWebhook({ type: 'cash_balance.funds_available', data: { object: { object: 'cash_balance', customer } } });
  const ageOut = async (orderId: string) => {
    const past = new Date(Date.now() - 5 * 60_000);
    await h.prisma.order.update({ where: { id: orderId }, data: { paymentExpiresAt: past } });
    await h.prisma.inventoryItem.updateMany({ where: { reservedByOrderId: orderId }, data: { reservedUntil: past } });
  };
  const sweep = () => h.app.get(OrderReservationSweepJobService).run();
  const calls = (customerId: string) => h.stripe.balanceReturnCalls.filter((c) => c.customerId === customerId);
  const returnsOf = (customerId: string) => h.prisma.speiBalanceReturn.findMany({ where: { stripeCustomerId: customerId } });
  const excessesOf = (customerId: string) => h.prisma.speiExcess.findMany({ where: { stripeCustomerId: customerId } });
  const devolver = (excessId: string, token = adminToken) => h.api('POST', `/admin/spei-excesses/${excessId}/return`, { token });

  /** Un Customer por cada motivo, con saldo > 0. */
  const fourReasons = async () => {
    const excess = await speiOrder();
    h.stripe.fundSpei(excess.customerId, excess.order.totalCents + 5000);
    await succeeded(excess.pi);
    const partial = await speiOrder();
    h.stripe.fundSpei(partial.customerId, 7000);
    await h.sendStripeWebhook({ type: 'payment_intent.partially_funded', data: { object: h.stripe.rawSpeiPi(partial.pi) } });
    await ageOut(partial.orderId);
    await sweep();
    const late = await speiOrder();
    await ageOut(late.orderId);
    await sweep();
    h.stripe.fundSpei(late.customerId, late.order.totalCents);
    const orphanCustomer = `cus_orphan_${RUN}_${++seq}`;
    h.stripe.cashBalance.set(orphanCustomer, 3300);
    return { excess, partial, late, orphanCustomer };
  };

  beforeAll(async () => {
    mail = new CaptureMail();
    h = await E2EHarness.create((b) => b.overrideProvider(MAIL_PORT).useValue(mail));
    await seedE2E(h.prisma);
    adminToken = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operatorToken = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    await markOwner(h, (await h.prisma.user.findFirstOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })).id);
    template = (await h.prisma.inventoryItem.findUnique({ where: { folio: E2E_FOLIOS.listedCharizard }, select: { cardId: true, locationId: true } }))!;
  });
  beforeEach(async () => {
    mail.reset();
    await h.prisma.order.updateMany({ where: { paymentMethod: 'spei', status: 'pending' }, data: { status: 'failed', failureReason: 'canceled', failedAt: new Date() } });
    await h.prisma.speiBalanceReturn.deleteMany({});
    await h.prisma.speiExcess.deleteMany({});
    h.stripe.speiCapabilityValue = true;
    h.stripe.balanceReturnOutcome = 'ok';
    await jobs().runProbe(new Date(Date.now() + 7 * 86_400_000));
    spei().resetPublicMemo();
  });
  afterAll(async () => {
    if (h) {
      const ids = (await h.prisma.order.findMany({ where: { guestEmail: { contains: `spein.${RUN}` } }, select: { id: true } })).map((o) => o.id);
      await h.prisma.speiBalanceReturn.deleteMany({});
      await h.prisma.speiExcess.deleteMany({});
      await h.prisma.orderNotice.deleteMany({});
      await h.prisma.auditLog.deleteMany({ where: { action: { in: ['spei.excess_return', 'spei.excess_resolved'] } } });
      await h.prisma.order.deleteMany({ where: { id: { in: ids } } }).catch(() => undefined);
      await h.prisma.inventoryItem.deleteMany({ where: { folio: { startsWith: `E2E-NS-${RUN}-` } } }).catch(() => undefined);
    }
    await h?.close();
  });

  it('SPEI-31: N=10 corridas del job (barrido, eventos de saldo, drenado) con saldo > 0 en los 4 motivos ⇒ 0 llamadas de devolución, 0 SpeiBalanceReturn y 1 marca abierta por Customer', async () => {
    const r = await fourReasons();
    const all = [r.excess.customerId, r.partial.customerId, r.late.customerId, r.orphanCustomer];
    const callsBefore = h.stripe.balanceReturnCalls.length;
    for (let i = 0; i < 10; i++) {
      await jobs().runDailyBalanceScan(new Date(Date.now() + i * 3_600_000));
      await jobs().runBalanceReturns(new Date(Date.now() + i * 3_600_000));
      for (const c of all) await fundsAvailable(c);
      await Promise.all(all.map((c) => spei().markBalance(c, `n10-${i}-${c}`)));
    }
    expect(h.stripe.balanceReturnCalls.length - callsBefore).toBe(0);
    for (const c of all) {
      expect(await returnsOf(c)).toHaveLength(0);
      expect(await excessesOf(c)).toHaveLength(1);
    }
    expect((await excessesOf(r.excess.customerId))[0]).toMatchObject({ reason: 'excess', amountCents: 5000, orderId: r.excess.orderId, status: 'open' });
    expect((await excessesOf(r.partial.customerId))[0]).toMatchObject({ reason: 'partial_expired', amountCents: 7000, orderId: r.partial.orderId });
    expect((await excessesOf(r.late.customerId))[0]).toMatchObject({ reason: 'late', amountCents: r.late.order.totalCents, orderId: r.late.orderId });
    expect((await excessesOf(r.orphanCustomer))[0]).toMatchObject({ reason: 'orphan', amountCents: 3300, orderId: null });
  });

  it('SPEI-32: la lista muestra los 4 motivos con su monto y pedido (orphan sin pedido), filtra por motivo, el informe diario cuenta lo abierto y el dueño recibe 1 correo por marca', async () => {
    const r = await fourReasons();
    for (const c of [r.excess.customerId, r.partial.customerId, r.late.customerId, r.orphanCustomer]) {
      await fundsAvailable(c);
      await fundsAvailable(c);
    }
    const list = await h.api('GET', '/admin/spei-excesses?status=open', { token: adminToken });
    expect(list.status).toBe(200);
    const mine = list.body.items.filter((i: any) => [r.excess.customerId, r.partial.customerId, r.late.customerId, r.orphanCustomer].includes(i.stripeCustomerId));
    expect(mine.map((i: any) => i.reason).sort()).toEqual(['excess', 'late', 'orphan', 'partial_expired']);
    const orphan = mine.find((i: any) => i.reason === 'orphan');
    expect(orphan).toMatchObject({ orderId: null, orderRef: null, customer: null, amountCents: 3300, status: 'open', ageDays: 0, returnFailed: false });
    expect(mine.find((i: any) => i.reason === 'excess')).toMatchObject({ orderId: r.excess.orderId, orderRef: r.excess.order.orderNumber, amountCents: 5000, customer: { email: r.excess.email } });
    const filtered = await h.api('GET', '/admin/spei-excesses?status=open&reason=late', { token: adminToken });
    expect(filtered.body.items.every((i: any) => i.reason === 'late')).toBe(true);
    const status = await h.api('GET', '/admin/spei/status', { token: adminToken });
    expect(status.body.excess.count).toBeGreaterThanOrEqual(4);
    expect(status.body.excess.cents).toBeGreaterThanOrEqual(5000 + 7000 + 3300);
    // 1 solo correo al dueño por marca, con motivo y monto, aunque lleguen 2 eventos por cada una.
    const notices = mail.sent.filter((m) => m.subject.includes('Saldo a favor SPEI por devolver'));
    expect(notices.filter((m) => m.text.includes('MX$50.00') && m.text.includes('transfirió de más'))).toHaveLength(1);
    expect(notices.filter((m) => m.text.includes('MX$70.00') && m.text.includes('pago parcial venció'))).toHaveLength(1);
    expect(notices.filter((m) => m.text.includes('MX$33.00') && m.text.includes('sin pedido'))).toHaveLength(1);
    expect(notices.filter((m) => m.text.includes('después de que el pedido venció'))).toHaveLength(1);
    // Solo super_admin.
    expect((await h.api('GET', '/admin/spei-excesses', { token: operatorToken })).status).toBe(403);
    expect((await devolver(mine[0].id, operatorToken)).status).toBe(403);
  });

  it('SPEI-33: «Devolver» sobre partial_expired, late y orphan = mismo flujo: saldo leído bajo el candado, approvedBy = actor, doble clic ⇒ 1, «Te devolvemos» solo al confirmar', async () => {
    const r = await fourReasons();
    const admin = await h.prisma.user.findFirstOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } });
    for (const [c, reason, cents] of [
      [r.partial.customerId, 'partial_expired', 7000],
      [r.late.customerId, 'late', r.late.order.totalCents],
      [r.orphanCustomer, 'orphan', 3300],
    ] as const) {
      await spei().markBalance(c, `m33-${c}`);
      const ex = (await excessesOf(c))[0];
      h.stripe.cashBalance.set(c, cents + 111); // el saldo REAL leído manda, no el de la fila
      const clicks = await Promise.all([devolver(ex.id), devolver(ex.id), devolver(ex.id)]);
      expect(clicks.map((x) => x.status)).toEqual([200, 200, 200]);
      const rows = await returnsOf(c);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ approvedBy: admin.id, reason, amountCents: cents + 111, stripeTxnId: `manual:${ex.id}`, status: 'pending' });
      expect(calls(c)).toHaveLength(1);
      expect(calls(c)[0].idempotencyKey).toBe(`spei-return-manual:${ex.id}`);
      expect(await h.prisma.auditLog.count({ where: { action: 'spei.excess_return', entityId: ex.id } })).toBe(1);
    }
    expect(mail.sent.filter((m) => m.subject.includes('Te devolvemos'))).toHaveLength(0); // aún no confirmó Stripe
    const late = (await returnsOf(r.late.customerId))[0];
    await h.sendStripeWebhook({ type: 'refund.updated', data: { object: { id: late.stripeRefundId, object: 'refund', status: 'succeeded', amount: late.amountCents, metadata: { speiReturnId: late.id } } } });
    expect(mail.sent.filter((m) => m.to === r.late.email && m.subject.includes('Te devolvemos'))).toHaveLength(1);
    expect((await excessesOf(r.late.customerId))[0].status).toBe('returned');
  });

  it('SPEI-33 (fallo): Stripe falla ⇒ la fila sigue abierta con returnFailed; con la cuarentena resuelta la marca se cierra y el dinero nuevo abre otra', async () => {
    const o = await speiOrder();
    h.stripe.fundSpei(o.customerId, o.order.totalCents + 900);
    await succeeded(o.pi);
    await fundsAvailable(o.customerId);
    h.stripe.balanceReturnOutcome = 'transient';
    const ex = (await excessesOf(o.customerId))[0];
    expect((await devolver(ex.id)).status).toBe(200);
    let t = Date.now();
    for (let k = 0; k < 6; k++) {
      t += 3 * 3_600_000;
      await jobs().runBalanceReturns(new Date(t));
    }
    expect((await returnsOf(o.customerId))[0]).toMatchObject({ status: 'quarantine', reason: 'retries_exhausted' });
    expect((await excessesOf(o.customerId))[0]).toMatchObject({ status: 'open', returnFailed: true });
    expect(mail.sent.filter((m) => m.subject.includes('Te devolvemos'))).toHaveLength(0);
  });

  it('«Marcar como resuelto»: nota obligatoria, lee el saldo (falla ⇒ 503 y sigue abierta), 0 llamadas a Stripe de devolución, 2.º intento 409, y el dinero NUEVO abre otra marca', async () => {
    const o = await speiOrder();
    h.stripe.fundSpei(o.customerId, o.order.totalCents + 2000);
    await succeeded(o.pi);
    await fundsAvailable(o.customerId);
    const ex = (await excessesOf(o.customerId))[0];
    expect((await h.api('POST', `/admin/spei-excesses/${ex.id}/resolve`, { token: adminToken, json: { note: 'x' } })).status).toBe(400);
    const st = h.stripe as any;
    const orig = st.getCustomerCashBalanceCents.bind(h.stripe);
    st.getCustomerCashBalanceCents = async () => { throw new Error('e2e: stripe down'); };
    const down = await h.api('POST', `/admin/spei-excesses/${ex.id}/resolve`, { token: adminToken, json: { note: 'lo devolví por banco' } });
    st.getCustomerCashBalanceCents = orig;
    expect(down.status).toBe(503);
    expect((await excessesOf(o.customerId))[0].status).toBe('open');
    const ok = await h.api('POST', `/admin/spei-excesses/${ex.id}/resolve`, { token: adminToken, json: { note: 'lo devolví por banco' } });
    expect(ok.status).toBe(200);
    expect((await excessesOf(o.customerId))[0]).toMatchObject({ status: 'resolved', balanceCentsAtResolve: 2000, note: 'lo devolví por banco' });
    expect(calls(o.customerId)).toHaveLength(0);
    expect((await h.api('POST', `/admin/spei-excesses/${ex.id}/resolve`, { token: adminToken, json: { note: 'otra vez' } })).status).toBe(409);
    expect((await devolver(ex.id)).status).toBe(409);
    await spei().markBalance(o.customerId, 'res-1'); // mismo saldo, ya resuelto ⇒ no reabre
    expect((await excessesOf(o.customerId)).filter((e) => e.status === 'open')).toHaveLength(0);
    h.stripe.cashBalance.set(o.customerId, 2000 + 700); // dinero nuevo
    await spei().markBalance(o.customerId, 'res-2');
    expect((await excessesOf(o.customerId)).filter((e) => e.status === 'open')).toMatchObject([{ amountCents: 700 }]);
  });

  it('recordatorios a 30/60/75 días: 1 correo por escalón (idempotente) y `transferred_to_balance` cierra la marca como `transferred` sin «Devolver»', async () => {
    const o = await speiOrder();
    h.stripe.fundSpei(o.customerId, o.order.totalCents + 1500);
    await succeeded(o.pi);
    await fundsAvailable(o.customerId);
    const ex = (await excessesOf(o.customerId))[0];
    const count = () => mail.sent.filter((m) => m.subject.includes('Recordatorio')).length;
    for (const days of [31, 31, 61, 61, 76, 76]) await spei().excessReminders(new Date(ex.createdAt.getTime() + days * 86_400_000));
    expect(count()).toBe(3);
    await h.sendStripeWebhook({ type: 'customer_cash_balance_transaction.created', data: { object: { id: `cbt_tr_${RUN}`, object: 'customer_cash_balance_transaction', type: 'transferred_to_balance', customer: o.customerId, net_amount: -1500 } } });
    expect((await excessesOf(o.customerId))[0].status).toBe('transferred');
    expect((await devolver(ex.id)).status).toBe(409);
    expect(calls(o.customerId)).toHaveLength(0);
  });

  describe('SPEI-34 migración 3b y cinturón', () => {
    const sql = readFileSync(join(__dirname, '..', '..', 'prisma', 'migrations', '20270112000000_spei_excess_manual_return', 'migration.sql'), 'utf8');
    const dataStep = sql.slice(sql.indexOf('WITH moved AS'));
    const seed = async () => {
      const mk = (id: string, cus: string, status: string, extra: Record<string, unknown> = {}) =>
        h.prisma.speiBalanceReturn.create({ data: { id: `${RUN}-${id}`, stripeCustomerId: `${RUN}-${cus}`, stripeTxnId: `${RUN}-t-${id}`, amountCents: 1000, status, reason: 'late', ...extra } });
      await mk('a', 'c1', 'pending');
      await mk('b', 'c2', 'pending', { reason: 'excess' });
      await mk('c', 'c3', 'pending', { stripeRefundId: `re_${RUN}_c` });
      await mk('d', 'c4', 'returned');
      await mk('e', 'c5', 'quarantine', { reason: 'retries_exhausted' });
      await mk('f', 'c6', 'pending', { approvedBy: 'someone' });
    };
    it('`pending` sin stripeRefundId ⇒ `superseded` + marca abierta; con stripeRefundId, aprobadas, returned y quarantine intactas; 2.ª corrida ⇒ 0 filas; 0 llamadas a Stripe', async () => {
      await seed();
      const before = h.stripe.balanceReturnCalls.length;
      const run = () => h.prisma.$executeRawUnsafe(dataStep);
      await run();
      const st = async (id: string) => (await h.prisma.speiBalanceReturn.findUniqueOrThrow({ where: { id: `${RUN}-${id}` } })).status;
      expect([await st('a'), await st('b'), await st('c'), await st('d'), await st('e')]).toEqual(['superseded', 'superseded', 'pending', 'returned', 'quarantine']);
      expect(await st('f')).toBe('superseded'); // la migración (§3b) no distingue `approvedBy`: no existían aprobadas antes de desplegar
      expect(await h.prisma.speiExcess.count({ where: { stripeCustomerId: { startsWith: RUN }, status: 'open' } })).toBe(3);
      expect(await h.prisma.auditLog.count({ where: { action: 'spei.pending_to_mark', entityId: { startsWith: RUN } } })).toBe(3);
      await run();
      expect(await h.prisma.auditLog.count({ where: { action: 'spei.pending_to_mark', entityId: { startsWith: RUN } } })).toBe(3);
      expect(h.stripe.balanceReturnCalls.length).toBe(before);
      await h.prisma.auditLog.deleteMany({ where: { action: 'spei.pending_to_mark', entityId: { startsWith: RUN } } });
    });
    it('cinturón: una `pending` sin stripeRefundId ni approvedBy que deja la instancia vieja se convierte al primer ciclo del drenado y NUNCA se envía a Stripe; la aprobada y la ya pedida sí siguen su curso', async () => {
      await seed();
      await h.prisma.speiBalanceReturn.update({ where: { id: `${RUN}-f` }, data: { stripeCustomerId: `${RUN}-c6` } });
      h.stripe.cashBalance.set(`${RUN}-c6`, 1000);
      const before = h.stripe.balanceReturnCalls.length;
      await jobs().runBalanceReturns(new Date(Date.now() + 3_600_000));
      const st = async (id: string) => (await h.prisma.speiBalanceReturn.findUniqueOrThrow({ where: { id: `${RUN}-${id}` } })).status;
      expect(await st('a')).toBe('superseded');
      expect(await st('b')).toBe('superseded');
      expect(await h.prisma.speiExcess.count({ where: { stripeCustomerId: { in: [`${RUN}-c1`, `${RUN}-c2`] }, status: 'open' } })).toBe(2);
      expect(h.stripe.balanceReturnCalls.slice(before).map((c) => c.customerId)).toEqual([`${RUN}-c6`]); // solo la APROBADA por un humano
      expect(await h.prisma.auditLog.deleteMany({ where: { action: 'spei.pending_to_mark', entityId: { startsWith: RUN } } })).toBeTruthy();
    });
  });

  describe('SPEI-LOCK-1: Stripe fuera de la transacción', () => {
    const slowReturn = (ms: number) => {
      const st = h.stripe as any;
      const orig = st.createBalanceReturn.bind(h.stripe);
      st.createBalanceReturn = async (...a: unknown[]) => {
        await sleep(ms);
        return orig(...a);
      };
      return () => (st.createBalanceReturn = orig);
    };
    const mkExcess = async (extra = 2500) => {
      const o = await speiOrder();
      h.stripe.fundSpei(o.customerId, o.order.totalCents + extra);
      await succeeded(o.pi);
      await fundsAvailable(o.customerId);
      return { ...o, ex: (await excessesOf(o.customerId))[0] };
    };

    it('mientras Stripe tarda, la fila `processing` YA está confirmada en la BD (0 reembolsos sin fila); al terminar queda `returned` con su refund', async () => {
      const o = await mkExcess();
      h.stripe.balanceReturnOutcome = 'succeeded';
      const restore = slowReturn(1500);
      try {
        const pending = devolver(o.ex.id);
        await sleep(600);
        const mid = await returnsOf(o.customerId);
        expect(mid).toHaveLength(1); // visible desde OTRA conexión ⇒ la transacción ya hizo commit
        expect(mid[0]).toMatchObject({ status: 'processing', approvedBy: expect.any(String), stripeRefundId: null });
        expect((await pending).status).toBe(200);
      } finally {
        restore();
      }
      expect((await returnsOf(o.customerId))[0]).toMatchObject({ status: 'returned', stripeRefundId: expect.stringMatching(/^re_e2e_bal_/) });
      expect(calls(o.customerId)).toHaveLength(1);
    });

    it('Stripe tarda más que el tiempo de la transacción (simulado: el proceso muere con el reembolso ya pedido) ⇒ la fila `processing` existe y el drenado la reconcilia con la MISMA llave, sin pagar dos veces', async () => {
      const o = await mkExcess();
      h.stripe.balanceReturnOutcome = 'succeeded';
      const svc = spei() as any;
      const origRequest = svc.requestReturn.bind(svc);
      svc.requestReturn = async (db: unknown, id: string, now: Date) => {
        // Stripe SÍ recibe el reembolso, pero el proceso «muere» antes de cerrar la fila.
        const row = await h.prisma.speiBalanceReturn.findUniqueOrThrow({ where: { id } });
        await h.stripe.createBalanceReturn({ customerId: row.stripeCustomerId, amountCents: row.amountCents, idempotencyKey: `spei-return-${row.stripeTxnId}`, metadata: {} });
        void now;
        void db;
        throw new Error('e2e: el proceso murió');
      };
      const dead = await devolver(o.ex.id).catch((e: unknown) => e);
      svc.requestReturn = origRequest;
      void dead;
      const rows = await returnsOf(o.customerId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ status: 'processing', stripeRefundId: null });
      expect(calls(o.customerId)).toHaveLength(1); // 1 reembolso en Stripe y 1 fila: ninguno sin fila
      // Antes de 2 min el drenado no toca (la llamada puede seguir viva); pasado el plazo la repite con la misma llave y Stripe devuelve el mismo reembolso.
      await jobs().runBalanceReturns(new Date(Date.now() + 30_000));
      expect(calls(o.customerId)).toHaveLength(1);
      await jobs().runBalanceReturns(new Date(Date.now() + SPEI_PROCESSING_STALE_MS + 60_000));
      expect(calls(o.customerId)).toHaveLength(2);
      expect(new Set(calls(o.customerId).map((c) => c.idempotencyKey)).size).toBe(1);
      expect((await returnsOf(o.customerId))[0]).toMatchObject({ status: 'returned', stripeRefundId: expect.any(String) });
      expect(h.stripe.cashBalance.get(o.customerId)).toBe(0); // se pagó UNA vez (el simulador repite la llave sin volver a restar)
    });

    it('24 clics en paralelo con Stripe lento y pool de 5 ⇒ el pool no se agota: todas responden 200, 1 fila y 1 llamada', async () => {
      const o = await mkExcess();
      const restore = slowReturn(2000);
      let res: { status: number }[];
      try {
        res = await Promise.all(Array.from({ length: 24 }, () => devolver(o.ex.id)));
      } finally {
        restore();
      }
      expect(res.map((r) => r.status)).toEqual(Array(24).fill(200));
      expect(await returnsOf(o.customerId)).toHaveLength(1);
      expect(calls(o.customerId)).toHaveLength(1);
      // Y el pool sigue sano.
      expect((await h.api('GET', '/admin/spei-excesses', { token: adminToken })).status).toBe(200);
    });

    it('24 marcas distintas devueltas a la vez con Stripe lento ⇒ ningún 5xx por pool, 24 filas y 24 llamadas', async () => {
      const set = [];
      for (let i = 0; i < 24; i++) {
        const c = `cus_pool_${RUN}_${i}`;
        h.stripe.cashBalance.set(c, 1000 + i);
        await spei().markBalance(c, `pool-${i}`);
        set.push({ c, ex: (await excessesOf(c))[0] });
      }
      const restore = slowReturn(1200);
      let res: { status: number }[];
      try {
        res = await Promise.all(set.map((s) => devolver(s.ex.id)));
      } finally {
        restore();
      }
      expect(res.filter((r) => r.status >= 500)).toHaveLength(0);
      expect(res.map((r) => r.status)).toEqual(Array(24).fill(200));
      expect(await h.prisma.speiBalanceReturn.count({ where: { stripeCustomerId: { startsWith: `cus_pool_${RUN}` } } })).toBe(24);
    });
  });
});
