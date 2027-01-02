/**
 * §CREDITO-TIENDA B0 — el libro contra Postgres REAL: concurrencia (saldo nunca negativo), llave repetida, ciclo del
 * apartado, trigger de solo-agrega, CHECKs de la migración y los cuatro endpoints (§6).
 */
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { runSerializable } from '../../src/common/serializable-retry';
import { StoreCreditService, storeCreditKeys } from '../../src/modules/store-credit/store-credit.service';
import { E2EHarness } from './helpers/e2e-app';

describe('crédito en tienda (B0)', () => {
  let h: E2EHarness;
  let credit: StoreCreditService;
  let adminId: string;
  let admin: string;
  let operator: string;
  let customer: string;
  let customerId: string;

  const TX = { maxWait: 20_000, timeout: 20_000 };
  const inTx = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) => h.prisma.$transaction(fn, TX);

  const newUser = async (balanceCents = 0) => {
    const u = await h.prisma.user.create({ data: { email: `sc-${randomUUID()}@e2e.local`, name: 'Crédito', role: 'customer' } });
    if (balanceCents) {
      await inTx((tx) =>
        credit.adjust(tx, { userId: u.id, amountCents: balanceCents, reason: 'semilla', clientRequestId: randomUUID(), actorUserId: adminId }),
      );
    }
    return u.id;
  };
  const newOrder = async (userId: string, totalCents = 10_000) =>
    (
      await h.prisma.order.create({
        data: { userId, status: 'failed', subtotalCents: totalCents, processingFeeCents: 0, ivaCents: 0, totalCents, priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_INCLUDED' },
      })
    ).id;
  /** El invariante del libro: saldo = Σ entradas, y ninguna foto de saldo negativa. */
  const assertLedger = async (userId: string, balanceCents: number) => {
    const entries = await h.prisma.storeCreditEntry.findMany({ where: { userId } });
    expect((await credit.getBalance(userId)).balanceCents).toBe(balanceCents);
    expect(entries.reduce((a, e) => a + e.amountCents, 0)).toBe(balanceCents);
    expect(entries.every((e) => e.balanceAfterCents >= 0)).toBe(true);
    return entries;
  };

  beforeAll(async () => {
    h = await E2EHarness.create();
    credit = h.app.get(StoreCreditService);
    [admin, operator, customer] = await Promise.all(
      [E2E_USERS.admin, E2E_USERS.operator, E2E_USERS.customer].map((u) => h.login(u.email, u.password)),
    );
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
    customerId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email } })).id;
  });

  afterAll(async () => {
    await h.close();
  });

  describe.each([
    ['read committed', (fn: (tx: Prisma.TransactionClient) => Promise<unknown>) => inTx(fn)],
    ['serializable', (fn: (tx: Prisma.TransactionClient) => Promise<unknown>) => runSerializable(h.prisma, fn, { ...TX, attempts: 20 })],
  ])('concurrencia (%s)', (_name, run) => {
    it('10 apartados simultáneos de 400 sobre 1000 ⇒ entran 2, saldo 200, nunca negativo', async () => {
      const userId = await newUser(1000);
      const orders = await Promise.all(Array.from({ length: 10 }, () => newOrder(userId)));
      const res = await Promise.allSettled(orders.map((orderId) => run((tx) => credit.hold(tx, { userId, orderId, amountCents: 400 }))));
      expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
      for (const r of res) if (r.status === 'rejected') expect(r.reason.code).toBe('STORE_CREDIT_INSUFFICIENT');
      await assertLedger(userId, 200);
      expect(await credit.getBalance(userId)).toEqual({ balanceCents: 200, reservedCents: 800, frozen: false });
      // La orden rechazada no quedó con crédito aplicado.
      const applied = await h.prisma.order.aggregate({ where: { userId }, _sum: { creditAppliedCents: true } });
      expect(applied._sum.creditAppliedCents).toBe(800);
    });

    it('la misma llave 10 veces en paralelo ⇒ un solo abono y ningún error', async () => {
      // Cuenta YA existente: en una nueva, el alta de la fila serializa sola y la prueba no mediría el candado.
      const userId = await newUser(5);
      const sr = await h.prisma.sellRequest.create({ data: { userId, status: 'abandonada' } });
      const res = await Promise.allSettled(
        Array.from({ length: 10 }, () => run((tx) => credit.grant(tx, { userId, sellRequestId: sr.id, amountCents: 770, actorUserId: adminId }))),
      );
      expect(res.map((r) => (r.status === 'rejected' ? r.reason.message : 'ok'))).toEqual(Array(10).fill('ok'));
      expect(res.filter((r) => r.status === 'fulfilled' && (r.value as { applied: boolean }).applied)).toHaveLength(1);
      expect(await assertLedger(userId, 775)).toHaveLength(2);
    });
  });

  it('liberar 10 veces devuelve una sola vez; reapartar y volver a liberar funciona; consumir no toca el saldo', async () => {
    const userId = await newUser(1000);
    const orderId = await newOrder(userId);
    await inTx((tx) => credit.hold(tx, { userId, orderId, amountCents: 600 }));
    expect((await inTx((tx) => credit.hold(tx, { userId, orderId, amountCents: 600 }))).applied).toBe(false);
    await expect(inTx((tx) => credit.hold(tx, { userId, orderId, amountCents: 601 }))).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });

    const rel = await Promise.all(Array.from({ length: 10 }, () => inTx((tx) => credit.release(tx, { orderId }))));
    expect(rel.filter((r) => r.applied)).toHaveLength(1);
    await assertLedger(userId, 1000);

    // Pago tardío.
    expect(await inTx((tx) => credit.consume(tx, { orderId }))).toEqual({ status: 'released', amountCents: 600 });
    expect((await inTx((tx) => credit.rehold(tx, { orderId }))).applied).toBe(true);
    await assertLedger(userId, 400);
    expect((await inTx((tx) => credit.release(tx, { orderId }))).applied).toBe(true);
    await assertLedger(userId, 1000);
    await inTx((tx) => credit.rehold(tx, { orderId }));
    expect((await inTx((tx) => credit.consume(tx, { orderId }))).status).toBe('consumed');
    expect((await inTx((tx) => credit.consume(tx, { orderId }))).status).toBe('already_consumed');
    expect((await inTx((tx) => credit.release(tx, { orderId }))).applied).toBe(false);
    await assertLedger(userId, 400);
  });

  it('pago tardío sin saldo ⇒ rehold lanza y no deja nada; cuenta congelada no gasta pero sí recibe', async () => {
    const userId = await newUser(500);
    const orderId = await newOrder(userId);
    await inTx((tx) => credit.hold(tx, { userId, orderId, amountCents: 500 }));
    await inTx((tx) => credit.release(tx, { orderId }));
    const other = await newOrder(userId);
    await inTx((tx) => credit.hold(tx, { userId, orderId: other, amountCents: 100 }));
    await expect(inTx((tx) => credit.rehold(tx, { orderId }))).rejects.toMatchObject({ code: 'STORE_CREDIT_INSUFFICIENT' });
    expect((await h.prisma.storeCreditHold.findUniqueOrThrow({ where: { orderId } })).status).toBe('released');

    await h.prisma.storeCreditAccount.update({ where: { userId }, data: { frozenAt: new Date() } });
    const third = await newOrder(userId);
    await expect(inTx((tx) => credit.hold(tx, { userId, orderId: third, amountCents: 100 }))).rejects.toMatchObject({ code: 'STORE_CREDIT_UNAVAILABLE' });
    expect((await inTx((tx) => credit.release(tx, { orderId: other }))).applied).toBe(true);
    await assertLedger(userId, 500);
  });

  it('devolución: idempotente por llave, 0 sin entrada, y nunca a quien no es dueño de la orden', async () => {
    const userId = await newUser();
    const orderId = await newOrder(userId);
    const input = { userId, orderId, amountCents: 300, idempotencyKey: storeCreditKeys.orderRefunded(orderId) };
    const res = await Promise.all(Array.from({ length: 5 }, () => inTx((tx) => credit.refund(tx, input))));
    expect(res.filter((r) => r.applied)).toHaveLength(1);
    expect(await inTx((tx) => credit.refund(tx, { ...input, amountCents: 0, idempotencyKey: 'refund:cero' }))).toEqual({ applied: false, entry: null });
    const stranger = await newUser();
    await expect(inTx((tx) => credit.refund(tx, { ...input, userId: stranger }))).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    await expect(inTx((tx) => credit.refund(tx, { ...input, userId: stranger, idempotencyKey: `refund:${randomUUID()}` }))).rejects.toThrow(/no es de la cuenta/);
    await assertLedger(userId, 300);
    await assertLedger(stranger, 0);
  });

  it('el movimiento revierte con la tx del llamador y sin transacción se rechaza', async () => {
    const userId = await newUser(1000);
    const orderId = await newOrder(userId);
    await expect(
      inTx(async (tx) => {
        await credit.hold(tx, { userId, orderId, amountCents: 1000 });
        throw new Error('falla después');
      }),
    ).rejects.toThrow('falla después');
    await assertLedger(userId, 1000);
    await expect(credit.hold(h.prisma, { userId, orderId, amountCents: 100 })).rejects.toThrow(/transacción/);
  });

  it('el libro solo se agrega: UPDATE y DELETE fallan en la base', async () => {
    const userId = await newUser(100);
    const entry = await h.prisma.storeCreditEntry.findFirstOrThrow({ where: { userId } });
    await expect(h.prisma.storeCreditEntry.update({ where: { id: entry.id }, data: { amountCents: 1_000_000 } })).rejects.toThrow(/append-only/);
    await expect(h.prisma.storeCreditEntry.delete({ where: { id: entry.id } })).rejects.toThrow(/append-only/);
    await expect(h.prisma.$executeRaw`UPDATE "StoreCreditEntry" SET "reason" = 'x' WHERE "id" = ${entry.id}`).rejects.toThrow(/append-only/);
    expect((await h.prisma.storeCreditEntry.findUniqueOrThrow({ where: { id: entry.id } })).amountCents).toBe(100);
  });

  it('CHECKs de la base: saldo negativo y crédito mayor que el total no entran', async () => {
    const userId = await newUser(100);
    await expect(h.prisma.storeCreditAccount.update({ where: { userId }, data: { balanceCents: -1 } })).rejects.toThrow(/nonneg/);
    const orderId = await newOrder(userId, 2000);
    await expect(h.prisma.order.update({ where: { id: orderId }, data: { creditAppliedCents: 2001 } })).rejects.toThrow(/credit_applied/);
  });

  describe('endpoints §6', () => {
    it('GET /users/me/store-credit: saldo, apartado y movimientos sin motivo ni actor', async () => {
      const before = await credit.getBalance(customerId);
      await h.api('POST', `/admin/users/${customerId}/store-credit/adjust`, { token: admin, json: { amountCents: 2500, reason: 'cortesía', clientRequestId: randomUUID() } });
      const res = await h.api('GET', '/users/me/store-credit?pageSize=1', { token: customer });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ balanceCents: before.balanceCents + 2500, frozen: false, page: 1, pageSize: 1 });
      expect(Object.keys(res.body.data[0]).sort()).toEqual(['amountCents', 'createdAt', 'id', 'kind', 'orderNumber', 'sellRequestId']);
      expect((await h.api('GET', '/users/me/store-credit')).status).toBe(401);
    });

    it('ajuste repetido (también en paralelo) con el mismo clientRequestId ⇒ un movimiento y una fila de bitácora', async () => {
      const userId = await newUser();
      const json = { amountCents: 900, reason: '  compensación  ', clientRequestId: randomUUID() };
      const res = await Promise.all(Array.from({ length: 5 }, () => h.api('POST', `/admin/users/${userId}/store-credit/adjust`, { token: admin, json })));
      expect(res.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
      expect(res.filter((r) => r.body.applied)).toHaveLength(1);
      await assertLedger(userId, 900);
      expect(await h.prisma.auditLog.count({ where: { action: 'user.store_credit.adjust', entityId: userId } })).toBe(1);

      const clash = await h.api('POST', `/admin/users/${userId}/store-credit/adjust`, { token: admin, json: { ...json, amountCents: 901 } });
      expect([clash.status, clash.body.error.code]).toEqual([409, 'IDEMPOTENCY_CONFLICT']);

      const get = await h.api('GET', `/admin/users/${userId}/store-credit`, { token: admin });
      expect(get.body).toMatchObject({ balanceCents: 900, reservedCents: 0, total: 1 });
      expect(get.body.data[0]).toMatchObject({ kind: 'ajuste', reason: 'compensación', actor: { userId: adminId, name: expect.any(String) } });
    });

    it('nunca deja saldo negativo y valida el cuerpo', async () => {
      const userId = await newUser(100);
      const post = (json: unknown) => h.api('POST', `/admin/users/${userId}/store-credit/adjust`, { token: admin, json });
      const over = await post({ amountCents: -101, reason: 'quitar', clientRequestId: randomUUID() });
      expect([over.status, over.body.error.code]).toEqual([422, 'STORE_CREDIT_INSUFFICIENT']);
      const ok = { amountCents: -1, reason: 'quitar', clientRequestId: randomUUID() };
      for (const bad of [{ amountCents: 0 }, { amountCents: 1.5 }, { amountCents: '5' }, { amountCents: 3e9 }, { reason: ' a ' }, { reason: 'x'.repeat(501) }, { clientRequestId: 'no' }]) {
        const r = await post({ ...ok, ...bad });
        expect([bad, r.status]).toEqual([bad, 400]);
      }
      await assertLedger(userId, 100);
      expect((await h.api('GET', '/admin/users/no-existe/store-credit', { token: admin })).status).toBe(404);
    });

    it('el operador y el cliente no ven saldos ni ajustan (403); el intento del operador queda auditado', async () => {
      const userId = await newUser(100);
      const json = { amountCents: 500, reason: 'para mí', clientRequestId: randomUUID() };
      for (const token of [operator, customer]) {
        expect((await h.api('GET', `/admin/users/${userId}/store-credit`, { token })).status).toBe(403);
        expect((await h.api('GET', '/admin/store-credit/summary', { token })).status).toBe(403);
        expect((await h.api('POST', `/admin/users/${userId}/store-credit/adjust`, { token, json })).status).toBe(403);
      }
      const blocked = await h.prisma.auditLog.count({ where: { action: 'money_out.blocked', entityId: { contains: `${userId}/store-credit/adjust` } } });
      expect(blocked).toBe(1);
      await assertLedger(userId, 100);
    });

    it('summary: outstanding = disponible + apartado', async () => {
      const before = (await h.api('GET', '/admin/store-credit/summary', { token: admin })).body;
      const userId = await newUser(1000);
      const orderId = await newOrder(userId);
      await inTx((tx) => credit.hold(tx, { userId, orderId, amountCents: 300 }));
      const after = (await h.api('GET', '/admin/store-credit/summary', { token: admin })).body;
      expect({
        outstanding: after.outstandingCents - before.outstandingCents,
        available: after.availableCents - before.availableCents,
        reserved: after.reservedCents - before.reservedCents,
        accounts: after.accounts - before.accounts,
      }).toEqual({ outstanding: 1000, available: 700, reserved: 300, accounts: 1 });
    });
  });
});
