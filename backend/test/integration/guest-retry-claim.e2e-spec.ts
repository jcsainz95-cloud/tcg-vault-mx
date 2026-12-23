/**
 * §SPEI-ANTES L1, V-7 y A6 (SA-S1 = SA-Q1): un invitado con el MISMO token no produce dos pedidos a la vez
 * (docs/API_CONTRACT_SPEI_ANTES.md §1). Carrito sin piezas: la `tx` que crea el pedido anota en `AuditLog`
 * (`order.guest_retry_claimed`) y la siguiente petición con ese token, bajo la puerta del correo, da `409 ORDER_SUPERSEDED`.
 * Postgres REAL + app Nest REAL + Stripe SIMULADO (`TestStripeService`); nunca llaves ni cuenta reales.
 */
import { E2EHarness, ApiResponse } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb, Cust } from './helpers/boveda-acc-db';
import { OrderReservationSweepJobService } from '../../src/jobs/order-reservation-sweep.service';
import { SpeiJobsService } from '../../src/modules/payments/spei/spei-jobs.service';
import { SpeiService } from '../../src/modules/payments/spei/spei.service';
import { OrderAccessTokenService } from '../../src/modules/orders/order-access-token.service';

const RUN = `rc${Date.now().toString(36)}`;
const DAY = 86_400_000;
const ACTION = 'order.guest_retry_claimed';
const N = 10;

type Method = 'spei' | 'card';

describe('E2E — §SPEI-ANTES L1 V-7: el mismo token de invitado no produce dos pedidos a la vez', () => {
  let h: E2EHarness;
  let fx: BovedaAccDb;
  let seq = 0;

  const code = (r: ApiResponse) => `${r.status}:${r.body?.error?.code ?? ''}`;
  const guestMail = () => `retryclaim.${RUN}.${++seq}@example.com`;
  const orderRow = (id: string) => h.prisma.order.findUniqueOrThrow({ where: { id } });
  const pendingOf = (guestEmail: string) => h.prisma.order.count({ where: { guestEmail, status: 'pending' } });
  const claims = (orderId: string) => h.prisma.auditLog.findMany({ where: { action: ACTION, entityId: orderId }, orderBy: { createdAt: 'asc' } });
  const sweep = () => h.app.get(OrderReservationSweepJobService).run();
  /** Los SPEI pendientes de iteraciones anteriores no cuentan para el tope por IP. */
  const clearSpei = () =>
    h.prisma.order.updateMany({ where: { paymentMethod: 'spei', status: 'pending' }, data: { status: 'failed', failureReason: 'canceled', failedAt: new Date() } });

  /** Un invitado de solo accesorios (o con una pieza) y su PRIMER pedido; `send(token, qty)` repite el checkout. */
  const guest = async (method: Method, cart: 'accesorios' | 'piezas' = 'accesorios') => {
    await clearSpei();
    const email = guestMail();
    const accessoryId = cart === 'accesorios' ? (await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 20 })).id : '';
    const itemId = cart === 'piezas' ? (await fx.acc.mkItem()).id : '';
    const body = (qty: number) => ({
      inventoryItemIds: itemId ? [itemId] : [],
      ...(accessoryId ? { accessoryLines: [{ accessoryId, quantity: qty }] } : {}),
      ...(method === 'spei' ? { paymentMethod: 'spei' } : {}),
    });
    const send = (token?: string, qty = 2) => fx.acc.session({ ...body(qty), ...(token ? { retryOfCheckoutToken: token } : {}) }, { email });
    const first = await send();
    expect(code(first)).toBe('201:');
    return { email, accessoryId, send, first, orderId: first.body.orderId as string, token: first.body.checkoutToken as string };
  };

  /** Deja vencido el pedido: la reserva (y, en SPEI, el plazo). `reservedFuture`: la reserva sigue viva. */
  const expire = async (orderId: string, method: Method, reservedFuture = false) => {
    const past = new Date(Date.now() - 60_000);
    const reservedUntil = reservedFuture ? new Date(Date.now() + 10 * 60_000) : past;
    if (method === 'spei') await h.prisma.order.update({ where: { id: orderId }, data: { paymentExpiresAt: past } });
    await h.prisma.inventoryItem.updateMany({ where: { reservedByOrderId: orderId }, data: { reservedUntil } });
    await h.prisma.orderAccessoryLine.updateMany({ where: { orderId, status: 'reserved' }, data: { reservedUntil } });
  };

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    fx = new BovedaAccDb(h, RUN);
    await fx.init();
    h.stripe.speiCapabilityValue = true;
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

  // S9 (§7): el token de un pedido `failed` (sustituido o barrido) aún valida; de eso depende que V-7 lo encuentre.
  describe('S9 — el token de un pedido `failed` aún valida', () => {
    it.each(['spei', 'card'] as const)('%s: sustituido y barrido', async (method) => {
      const tokens = h.app.get(OrderAccessTokenService);
      const replaced = await guest(method);
      await expire(replaced.orderId, method);
      expect(code(await replaced.send(replaced.token))).toBe('201:');
      const swept = await guest(method);
      await expire(swept.orderId, method);
      await sweep();
      for (const b of [replaced, swept]) {
        expect((await orderRow(b.orderId)).status).toBe('failed');
        expect(await tokens.validate(b.token)).toMatchObject({ ok: true, token: { orderId: b.orderId } });
      }
    });
  });

  describe('A6 — dos a la vez, mismo token, solo accesorios ⇒ un 201 y un 409 ORDER_SUPERSEDED', () => {
    it.each<[string, Method, (orderId: string) => Promise<unknown>, number]>([
      ['SPEI, reserva pasada', 'spei', (id) => expire(id, 'spei'), 2],
      ['SPEI, reserva futura', 'spei', (id) => expire(id, 'spei', true), 2],
      ['SPEI, ya barrido', 'spei', async (id) => (await expire(id, 'spei'), sweep()), 2],
      ['tarjeta, reserva pasada', 'card', (id) => expire(id, 'card'), 2],
      ['tarjeta, carrito cambiado', 'card', async () => undefined, 3],
    ])(
      `%s (${N}/${N})`,
      async (_name, method, prepare, qty) => {
        const got: unknown[] = [];
        for (let i = 0; i < N; i++) {
          const b = await guest(method);
          await prepare(b.orderId);
          const res = await Promise.all([b.send(b.token, qty), b.send(b.token, qty)]);
          const loser = res.find((r) => r.status === 409);
          got.push({
            codes: res.map(code).sort(),
            details: loser?.body.error.details ?? null,
            pending: await pendingOf(b.email),
            reserved: (await fx.acc.stockOf(b.accessoryId)).reservedQty,
            claims: (await claims(b.orderId)).length,
          });
        }
        expect(got).toEqual(Array(N).fill({ codes: ['201:', '409:ORDER_SUPERSEDED'], details: {}, pending: 1, reserved: qty, claims: 1 }));
      },
      120_000,
    );
  });

  describe('V-7 — la segunda petición, una tras otra: 409 con cero escrituras', () => {
    it.each(['spei', 'card'] as const)('%s', async (method) => {
      const b = await guest(method);
      await expire(b.orderId, method);
      const next = await b.send(b.token);
      expect(code(next)).toBe('201:');
      const [claim] = await claims(b.orderId);
      expect(claim).toMatchObject({ entityType: 'Order', actorUserId: null, after: { orderId: next.body.orderId } });
      const footprint = async () => ({
        orders: await h.prisma.order.findMany({ where: { guestEmail: b.email }, orderBy: { createdAt: 'asc' } }),
        lines: await h.prisma.orderAccessoryLine.findMany({ where: { orderId: { in: [b.orderId, next.body.orderId] } }, orderBy: { id: 'asc' } }),
        stock: await fx.acc.stockOf(b.accessoryId),
        audit: await h.prisma.auditLog.count({ where: { entityId: { in: [b.orderId, next.body.orderId] } } }),
        tokens: await h.prisma.orderAccessToken.count({ where: { orderId: { in: [b.orderId, next.body.orderId] } } }),
        created: h.stripe.createdIntents.length,
        spei: h.stripe.speiCreateCalls.length,
        canceled: h.stripe.canceledIntents.length,
      });
      const before = await footprint();
      const again = await b.send(b.token);
      expect(code(again)).toBe('409:ORDER_SUPERSEDED');
      expect(again.body.error.details).toEqual({}); // «sin details» = el sobre vacío de §0
      expect(await footprint()).toEqual(before);
    });
  });

  describe('A6 — los piezas y la cuenta, como estaban', () => {
    it.each(['spei', 'card'] as const)(
      `invitado con piezas, %s (${N}/${N}) ⇒ 201 + 409 ITEM_UNAVAILABLE y ninguna anotación`,
      async (method) => {
        const got: unknown[] = [];
        for (let i = 0; i < N; i++) {
          const b = await guest(method, 'piezas');
          await expire(b.orderId, method);
          const res = await Promise.all([b.send(b.token), b.send(b.token)]);
          got.push({ codes: res.map(code).sort(), pending: await pendingOf(b.email), claims: (await claims(b.orderId)).length });
        }
        expect(got).toEqual(Array(N).fill({ codes: ['201:', '409:ITEM_UNAVAILABLE'], pending: 1, claims: 0 }));
      },
      120_000,
    );

    it.each<[Method, 'accesorios' | 'piezas']>([
      ['spei', 'accesorios'],
      ['card', 'accesorios'],
      ['spei', 'piezas'],
      ['card', 'piezas'],
    ])(
      `cuenta, %s con %s (${N}/${N}) ⇒ 1 pedido pendiente`,
      async (method, cart) => {
        const got: number[] = [];
        for (let i = 0; i < N; i++) {
          await clearSpei();
          const c: Cust = await fx.customer(`rc${++seq}`);
          const body: Record<string, unknown> = { inventoryItemIds: [], ...(method === 'spei' ? { paymentMethod: 'spei' } : {}) };
          if (cart === 'piezas') body.inventoryItemIds = [(await fx.acc.mkItem()).id];
          else body.accessoryLines = [{ accessoryId: (await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 20 })).id, quantity: 2 }];
          const first = await fx.session(c.token, body);
          expect(code(first)).toBe('201:');
          await expire(first.body.orderId, method);
          await Promise.all([fx.session(c.token, body), fx.session(c.token, body)]);
          got.push(await h.prisma.order.count({ where: { userId: c.user.id, status: 'pending' } }));
        }
        expect(got).toEqual(Array(N).fill(1));
      },
      120_000,
    );
  });

  describe(`A6 — LEGÍTIMO: una petición sola sigue recibiendo 201 (${N}/${N} por método)`, () => {
    const many = async (one: () => Promise<string>) => {
      const got: string[] = [];
      for (let i = 0; i < N; i++) got.push(await one());
      expect(got).toEqual(Array(N).fill('201:'));
    };
    /** `T` ya sustituido por `B` (una anotación sobre `T`). */
    const claimed = async (method: Method) => {
      const b = await guest(method);
      await expire(b.orderId, method);
      const next = await b.send(b.token);
      expect(code(next)).toBe('201:');
      expect(await claims(b.orderId)).toHaveLength(1);
      return { ...b, next };
    };

    it.each(['spei', 'card'] as const)('%s: token sin anotación', async (method) => {
      await many(async () => {
        const b = await guest(method);
        await expire(b.orderId, method);
        return code(await b.send(b.token));
      });
    }, 120_000);

    it.each(['spei', 'card'] as const)('%s: anotación de más de 2 minutos', async (method) => {
      await many(async () => {
        const b = await claimed(method);
        await h.prisma.auditLog.updateMany({ where: { action: ACTION, entityId: b.orderId }, data: { createdAt: new Date(Date.now() - 2 * 60_000 - 1_000) } });
        return code(await b.send(b.token));
      });
    }, 120_000);

    it.each(['spei', 'card'] as const)('%s: el pedido de la anotación quedó `failed`', async (method) => {
      await many(async () => {
        const b = await claimed(method);
        await expire(b.next.body.orderId, method);
        await sweep();
        expect((await orderRow(b.next.body.orderId)).status).toBe('failed');
        return code(await b.send(b.token));
      });
    }, 120_000);

    it('tarjeta: el token del 201 recién dado, con el carrito cambiado', async () => {
      await many(async () => {
        const b = await guest('card');
        const next = await b.send(b.token, 3);
        expect(code(next)).toBe('201:');
        return code(await b.send(next.body.checkoutToken, 4));
      });
    }, 120_000);
  });
});
