/**
 * `pool-t1-supersede.e2e-spec.ts` — 💰 API_CONTRACT_POOL_T1 (PT-1…PT-8): la sustitución de un pago con tarjeta no
 * espera a Stripe (ni al PI de otra petición) con una transacción abierta. Propiedad: backend. Postgres real; Stripe
 * doble (`TestStripeService`).
 *
 * El pool de la medición (`connection_limit=5&pool_timeout=10`) lo fija ESTA suite en `DATABASE_URL` antes de levantar
 * la app: no depende de cómo la arranque quien la corre y **no puede saltarse**.
 */
import { E2EHarness } from './helpers/e2e-app';
import { VaultOrphansDb } from './helpers/vault-orphans-db';
import { seedUsableAddress } from './helpers/usable-address';
import { ADDRESS } from './helpers/accessories-b-db';
import { E2E_FOLIOS, E2E_USERS } from '../../prisma/e2e-fixtures';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { DiscountsService } from '../../src/modules/discounts/discounts.service';

jest.setTimeout(180_000);

const RUN = Date.now().toString(36);
const AJENO_MAX_MS = 3_000;

type Res = { status: number; body: any };
const tag = (r: Res) => (r.body?.error?.code ? `${r.status}:${r.body.error.code}` : String(r.status));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function until<T>(fn: () => Promise<T | null | undefined | false>, ms = 10_000): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('until: tiempo agotado');
    await sleep(25);
  }
}

describe('POOL-T1 — sustituir un pago con tarjeta sin retener la base', () => {
  let h: E2EHarness;
  let fx: VaultOrphansDb;
  let orders: OrdersService;
  let cardId: string;
  let adminId: string;
  const dbUrlBefore = process.env.DATABASE_URL;
  const guestOrders: string[] = [];
  const codeIds: string[] = [];
  const unhandled: unknown[] = [];
  const onUnhandled = (e: unknown) => unhandled.push(e);
  let ipSeq = 0;
  let mailSeq = 0;

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL as string);
    url.searchParams.set('connection_limit', '5');
    url.searchParams.set('pool_timeout', '10');
    process.env.DATABASE_URL = url.toString();
    process.on('unhandledRejection', onUnhandled);
    h = await E2EHarness.create();
    fx = new VaultOrphansDb(h, RUN);
    await fx.init();
    orders = h.app.get(OrdersService);
    cardId = (await h.prisma.inventoryItem.findUniqueOrThrow({ where: { folio: E2E_FOLIOS.listedCharizard }, select: { cardId: true } })).cardId;
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    orders.supersedeWaitMaxMs = 5_000;
    h.stripe.cancelOutcome = 'canceled';
    h.stripe.cancelDelayMs = 0;
    h.stripe.readDelayMs = 0;
    h.stripe.stripeDown = false;
  });

  afterAll(async () => {
    process.off('unhandledRejection', onUnhandled);
    if (h) {
      fx.orders.push(...guestOrders);
      await h.prisma.discountRedemption.deleteMany({ where: { codeId: { in: codeIds } } });
      await fx.cleanup([...fx.users]); // con los ids, el arnés recoge también los pedidos creados por la API
      await h.prisma.discountCode.deleteMany({ where: { id: { in: codeIds } } });
      await h.close();
    }
    process.env.DATABASE_URL = dbUrlBefore;
  });

  // ------------------------------------------------------------------------------------------------ arnés

  const ip = () => `10.${(ipSeq >> 16) & 255}.${(ipSeq >> 8) & 255}.${++ipSeq & 255}`;
  const piece = async () => (await fx.piece(cardId)).id;

  async function account(name: string) {
    const u = await fx.user(name);
    await seedUsableAddress(h.prisma, u.id);
    const token = await h.login(u.email as string, E2E_USERS.customer.password);
    const buy = (ids: string[], extra: Record<string, unknown> = {}) =>
      h.api('POST', '/checkout/session', { token, json: { inventoryItemIds: ids, ...extra }, headers: { 'x-forwarded-for': ip() } });
    const rows = () => h.prisma.order.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'asc' } });
    return { buy, rows };
  }

  function guest() {
    const email = `pool-t1.${RUN}.${++mailSeq}@example.com`;
    let claim: string | undefined;
    const buy = async (ids: string[], extra: Record<string, unknown> = {}) => {
      const r = await h.api('POST', '/checkout/guest/session', {
        json: { email, shippingAddress: ADDRESS, acceptedTerms: true, inventoryItemIds: ids, ...(claim ? { retryOfCheckoutToken: claim } : {}), ...extra },
        headers: { 'x-forwarded-for': ip() },
      });
      if (r.body?.orderId) guestOrders.push(r.body.orderId);
      return r;
    };
    /** Fija el token con el que se reintenta (el del primer pedido). */
    const claimFrom = (r: Res) => (claim = r.body.checkoutToken as string);
    const rows = () => h.prisma.order.findMany({ where: { guestEmail: email }, orderBy: { createdAt: 'asc' } });
    return { buy, rows, claimFrom };
  }

  type Buyer = { buy: (ids: string[], extra?: Record<string, unknown>) => Promise<Res>; rows: () => Promise<{ id: string; status: string; stripePaymentIntentId: string | null }[]> };

  /** Comprador con UN pedido `pending` sobre `a`; `cart` es el carrito distinto con el que reintenta. */
  async function withPending(kind: 'account' | 'guest') {
    const b: Buyer & { claimFrom?: (r: Res) => void } = kind === 'account' ? await account('pt') : guest();
    const [a, x] = [await piece(), await piece()];
    const first = await b.buy([a]);
    expect(tag(first)).toBe('201');
    b.claimFrom?.(first);
    return { ...b, a, x, cart: [a, x], first, oldId: first.body.orderId as string, oldPi: first.body.stripe.paymentIntentId as string };
  }

  const orderById = (id: string) => h.prisma.order.findUniqueOrThrow({ where: { id } });
  const livePis = (orderIds: string[]) =>
    h.stripe.createdIntents.filter((i) => orderIds.includes(i.metadata.orderId) && !h.stripe.canceledIntents.includes(i.id)).map((i) => i.id);
  /** `xmin` de pedidos y piezas: cualquier escritura (aunque deje el mismo valor) lo cambia. */
  async function snapshot(buyers: Buyer[], itemIds: string[]) {
    const orderIds = (await Promise.all(buyers.map((b) => b.rows()))).flat().map((o) => o.id);
    const o = await h.prisma.$queryRaw`SELECT id, status::text AS status, xmin::text AS v FROM "Order" WHERE id = ANY(${orderIds}) ORDER BY id`;
    const i = await h.prisma.$queryRaw`SELECT id, status::text AS status, xmin::text AS v FROM "InventoryItem" WHERE id = ANY(${itemIds}) ORDER BY id`;
    return { orderIds: orderIds.sort(), o, i, created: h.stripe.createdIntents.length };
  }

  /** Lanza las peticiones propias y, 1 s después, un cliente AJENO compra; mide cuánto tarda el ajeno. */
  async function withOutsider(own: () => Promise<Res>[]) {
    const outsider = await account('ajeno');
    const item = await piece();
    const t0 = Date.now();
    const pending = own();
    await sleep(1_000);
    const s0 = Date.now();
    const other = await outsider.buy([item]);
    const otherMs = Date.now() - s0;
    const res = await Promise.all(pending);
    return { res, other, otherMs, ownMs: Date.now() - t0 };
  }

  // ------------------------------------------------------------------------------------------------ PT-1

  describe('PT-1 (candado) — Stripe falla tras 12 s y 24 s: el ajeno compra, nadie recibe 500, 0 escrituras', () => {
    const abandoned: { check: () => Promise<void>; endsAt: number }[] = [];

    afterAll(async () => {
      // Las llamadas abandonadas terminan solas: al acabar, sigue sin haber escrituras.
      const last = Math.max(0, ...abandoned.map((a) => a.endsAt));
      await sleep(Math.max(0, last - Date.now()) + 500);
      for (const a of abandoned) await a.check();
      expect(unhandled).toEqual([]);
    });

    const scenarios = ['un invitado ×5', 'una cuenta ×5', 'cinco compradores'] as const;
    it.each([12_000, 24_000].flatMap((ms) => scenarios.map((s) => [ms, s] as const)))('Stripe a %i ms · %s', async (delay, scenario) => {
      const buyers =
        scenario === 'cinco compradores'
          ? await Promise.all(['account', 'account', 'account', 'guest', 'guest'].map((k) => withPending(k as 'account' | 'guest')))
          : [await withPending(scenario === 'un invitado ×5' ? 'guest' : 'account')];
      const items = buyers.flatMap((b) => b.cart);
      const before = await snapshot(buyers, items);

      h.stripe.stripeDown = true;
      h.stripe.cancelDelayMs = delay;
      h.stripe.readDelayMs = delay;
      const startedAt = Date.now();
      const m = await withOutsider(() =>
        buyers.length === 5 ? buyers.map((b) => b.buy(b.cart)) : Array.from({ length: 5 }, () => buyers[0].buy(buyers[0].cart)),
      );
      // eslint-disable-next-line no-console
      console.log(`[PT-1] ${delay} ms · ${scenario}: ajeno ${tag(m.other)} en ${m.otherMs} ms · propios [${m.res.map(tag).join(' ')}] en ${m.ownMs} ms`);

      expect(tag(m.other)).toBe('201');
      expect(m.otherMs).toBeLessThan(AJENO_MAX_MS);
      expect(m.res.map(tag)).toEqual(Array(5).fill('503:PAYMENT_PROVIDER_UNAVAILABLE'));
      expect(await snapshot(buyers, items)).toEqual({ ...before, created: before.created + 1 /* el PI del ajeno */ });
      const after = await snapshot(buyers, items);
      // voucher + cancelación (+ estado, si la cancelación llegó a fallar dentro del plazo): la última acaba a los 3×retardo.
      abandoned.push({
        endsAt: startedAt + 3 * delay,
        check: async () => {
          const now = await snapshot(buyers, items);
          expect({ o: now.o, i: now.i }).toEqual({ o: after.o, i: after.i });
        },
      });
    });
  });

  // ------------------------------------------------------------------------------------------------ PT-2

  describe('PT-2 — Stripe lento sin fallar (cancelación a 9 s)', () => {
    it.each(['un invitado ×5', 'una cuenta ×5', 'cinco compradores'] as const)('%s', async (scenario) => {
      const buyers =
        scenario === 'cinco compradores'
          ? await Promise.all(['account', 'account', 'account', 'guest', 'guest'].map((k) => withPending(k as 'account' | 'guest')))
          : [await withPending(scenario === 'un invitado ×5' ? 'guest' : 'account')];
      h.stripe.cancelDelayMs = 9_000;
      const m = await withOutsider(() =>
        buyers.length === 5 ? buyers.map((b) => b.buy(b.cart)) : Array.from({ length: 5 }, () => buyers[0].buy(buyers[0].cart)),
      );
      // eslint-disable-next-line no-console
      console.log(`[PT-2] ${scenario}: ajeno ${tag(m.other)} en ${m.otherMs} ms · propios [${m.res.map(tag).join(' ')}] en ${m.ownMs} ms`);

      expect(tag(m.other)).toBe('201');
      expect(m.otherMs).toBeLessThan(AJENO_MAX_MS);
      if (scenario === 'un invitado ×5') {
        // Conducta de siempre del invitado (sin cambio aquí): su token señala al pedido VIEJO, así que las gemelas que
        // llegan tras la ganadora encuentran las piezas apartadas. Ver el informe del lote (PT-2 dice 200/201).
        expect(m.res.map(tag).sort()).toEqual(['201', ...Array(4).fill('409:ITEM_UNAVAILABLE')]);
      } else if (scenario === 'una cuenta ×5') {
        expect(m.res.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 201]);
        expect(new Set(m.res.map((r) => r.body.stripe.paymentIntentId)).size).toBe(1);
      } else {
        expect(m.res.map(tag)).toEqual(Array(5).fill('201'));
      }
      // I-7: por carrito, 1 pedido `pending` y 1 PI cobrable.
      for (const b of buyers) {
        const rows = await b.rows();
        const pendings = rows.filter((o) => o.status === 'pending');
        expect(pendings).toHaveLength(1);
        expect(livePis(rows.map((o) => o.id))).toEqual([pendings[0].stripePaymentIntentId]);
      }
    });
  });

  // ------------------------------------------------------------------------------------------------ PT-3

  describe('PT-3 — «Volver a pagar»', () => {
    it.each(['account', 'guest'] as const)('%s: mismo carrito ⇒ 200 reused, mismo PI; distinto ⇒ 201, el viejo se cancela ANTES del nuevo', async (kind) => {
      const b = await withPending(kind);
      const same = await b.buy([b.a]);
      expect([same.status, same.body.reused, same.body.orderId, same.body.stripe.paymentIntentId]).toEqual([200, true, b.oldId, b.oldPi]);
      const from = h.stripe.callLog.length;
      const next = await b.buy(b.cart);
      expect([tag(next), next.body.reused, next.body.supersededOrderIds]).toEqual(['201', false, [b.oldId]]);
      expect(h.stripe.callLog.slice(from)).toEqual([`cancel:${b.oldPi}`, `create:${next.body.stripe.paymentIntentId}`]);
      expect((await orderById(b.oldId)).status).toBe('failed');
    });

    it.each(['account', 'guest'] as const)('%s con código de UN solo uso ⇒ se aplica y no suma intentos fallidos', async (kind) => {
      const discounts = h.app.get(DiscountsService);
      const code = await discounts.createCode({ code: `PT1${kind}${RUN}`, createdByUserId: adminId, kind: 'percent', percentPct: 10, maxTotalUses: 1 });
      codeIds.push(code.id);
      const failures = jest.spyOn(discounts, 'recordFailure');
      const b: Buyer & { claimFrom?: (r: Res) => void } = kind === 'account' ? await account('cod') : guest();
      const [a, x] = [await piece(), await piece()];
      const first = await b.buy([a], { discountCode: code.code });
      expect(tag(first)).toBe('201');
      b.claimFrom?.(first);
      const next = await b.buy([a, x], { discountCode: code.code });
      expect([tag(next), next.body.supersededOrderIds, next.body.discount?.outcome]).toEqual(['201', [first.body.orderId], 'applied']);
      expect((await orderById(next.body.orderId)).discountCents).toBeGreaterThan(0);
      expect(failures).not.toHaveBeenCalled();
    });
  });

  // ------------------------------------------------------------------------------------------------ PT-4

  describe('PT-4 — «Reanudar pago» y huérfana de pago', () => {
    it('cuenta: reserva viva ⇒ reusa; vencida ⇒ sustituye', async () => {
      const b = await withPending('account');
      const alive = await b.buy([b.a]);
      expect([alive.status, alive.body.stripe.paymentIntentId]).toEqual([200, b.oldPi]);
      await h.prisma.inventoryItem.updateMany({ where: { reservedByOrderId: b.oldId }, data: { reservedUntil: new Date(Date.now() - 1_000) } });
      const expired = await b.buy([b.a]);
      expect([tag(expired), expired.body.supersededOrderIds]).toEqual(['201', [b.oldId]]);
      expect(h.stripe.canceledIntents).toContain(b.oldPi);
    });

    it.each(['account', 'guest'] as const)('%s: PI ya `canceled` con el mismo carrito ⇒ 201, nunca el secreto viejo', async (kind) => {
      const b = await withPending(kind);
      h.stripe.canceledIntents.push(b.oldPi);
      const r = await b.buy([b.a]);
      expect([tag(r), r.body.reused, r.body.supersededOrderIds]).toEqual(['201', false, [b.oldId]]);
      expect(JSON.stringify(r.body)).not.toContain(`${b.oldPi}_secret`);
      expect(r.body.stripe.paymentIntentId).not.toBe(b.oldPi);
      expect((await orderById(b.oldId)).status).toBe('failed');
      expect(livePis([b.oldId, r.body.orderId])).toEqual([r.body.stripe.paymentIntentId]);
    });
  });

  // ------------------------------------------------------------------------------------------------ PT-5 / PT-6

  describe('PT-5 — sustituir ∥ `succeeded` del viejo', () => {
    it('pago ANTES de cancelar (en el hueco) ⇒ 409 PAYMENT_IN_PROGRESS y el viejo queda `settled`', async () => {
      const b = await withPending('account');
      const total = (await orderById(b.oldId)).totalCents;
      jest.spyOn(h.stripe, 'cancelPaymentIntent').mockImplementation(async () => {
        expect((await fx.paid(b.oldPi, total)).status).toBe(200);
        throw new Error('You cannot cancel this PaymentIntent because it has a status of succeeded.');
      });
      jest.spyOn(h.stripe, 'getPaymentIntentStatus').mockImplementation(async () => 'succeeded');
      const r = await b.buy(b.cart);
      expect(tag(r)).toBe('409:PAYMENT_IN_PROGRESS');
      expect((await orderById(b.oldId)).status).toBe('settled');
      expect((await b.rows()).map((o) => o.id)).toEqual([b.oldId]);
      expect((await fx.item(b.x)).status).toBe('listed');
    });

    it('pago DESPUÉS (forzado) de sustituir ⇒ se honra (I-4); ninguna pieza en dos órdenes vivas', async () => {
      const b = await withPending('account');
      const total = (await orderById(b.oldId)).totalCents;
      const next = await b.buy(b.cart);
      expect(tag(next)).toBe('201');
      expect((await fx.paid(b.oldPi, total)).status).toBe(200);
      expect((await orderById(b.oldId)).status).toBe('settled');
      expect((await fx.item(b.a)).status).toBe('in_custody');
      expect((await orderById(next.body.orderId)).status).not.toBe('pending');
      expect(await fx.violations([b.oldId, next.body.orderId])).toEqual([]);
    });
  });

  describe('PT-6 — sustituir ∥ `canceled` del viejo entre las dos transacciones', () => {
    it.each(['account', 'guest'] as const)('%s ⇒ 201, el viejo en `supersededOrderIds` y la orden nueva conserva sus piezas', async (kind) => {
      const b = await withPending(kind);
      const real = h.stripe.cancelPaymentIntent.bind(h.stripe);
      jest.spyOn(h.stripe, 'cancelPaymentIntent').mockImplementation(async (pi: string) => {
        const out = await real(pi);
        const wh = await h.sendStripeWebhook({ type: 'payment_intent.canceled', data: { object: { id: pi, object: 'payment_intent', metadata: { orderId: b.oldId, kind: 'order' } } } });
        expect(wh.status).toBe(200);
        expect((await orderById(b.oldId)).status).toBe('failed'); // el arnés entró en la ventana
        return out;
      });
      const r = await b.buy(b.cart);
      expect([tag(r), r.body.supersededOrderIds]).toEqual(['201', [b.oldId]]);
      for (const id of b.cart) expect(await fx.item(id)).toMatchObject({ status: 'reserved', reservedByOrderId: r.body.orderId });
    });
  });

  // ------------------------------------------------------------------------------------------------ PT-7

  describe('PT-7 — el PI que se adjunta tarde', () => {
    /** La petición lenta queda detenida creando su PI. */
    async function slowFirst() {
      const b = await account('tarde');
      const [a, x] = [await piece(), await piece()];
      const release = h.stripe.holdNextCreate();
      const slow = b.buy([a]);
      const o1 = await until(async () => (await b.rows()).find((o) => o.status === 'pending'));
      return { b, a, x, release, slow, o1 };
    }

    it('adjunta DESPUÉS de la sustitución ⇒ la lenta recibe 409 ORDER_SUPERSEDED y su PI queda cancelado', async () => {
      orders.supersedeWaitMaxMs = 200;
      const s = await slowFirst();
      const next = await s.b.buy([s.a, s.x]);
      expect([tag(next), next.body.supersededOrderIds]).toEqual(['201', [s.o1.id]]);
      s.release();
      expect(tag(await s.slow)).toBe('409:ORDER_SUPERSEDED');
      expect(livePis([s.o1.id, next.body.orderId])).toEqual([next.body.stripe.paymentIntentId]);
    });

    it('adjunta con la espera agotada y ANTES del CAS ⇒ la relectura lo ve y la sustitución cierra su PI', async () => {
      orders.supersedeWaitMaxMs = 0;
      const s = await slowFirst();
      const real = orders.supersedeOwnOrder.bind(orders);
      let slowRes: Res | undefined;
      jest.spyOn(orders, 'supersedeOwnOrder').mockImplementation(async (tx, own, state) => {
        if (state?.waivedOrderIds.has(own.order.id) && !slowRes) {
          s.release();
          slowRes = await s.slow; // la lenta adjunta y responde mientras esta tx ya tiene su foto SIN PI
        }
        return real(tx, own, state);
      });
      const next = await s.b.buy([s.a, s.x]);
      expect([tag(next), next.body.supersededOrderIds]).toEqual(['201', [s.o1.id]]);
      expect(tag(slowRes as Res)).toBe('201');
      const oldPi = (slowRes as Res).body.stripe.paymentIntentId as string;
      expect(h.stripe.callLog.indexOf(`cancel:${oldPi}`)).toBeLessThan(h.stripe.callLog.indexOf(`create:${next.body.stripe.paymentIntentId}`));
      expect(livePis([s.o1.id, next.body.orderId])).toEqual([next.body.stripe.paymentIntentId]);
    });

    it('la espera al PI ajeno no retiene conexión: con 5 esperando a la vez, el ajeno compra', async () => {
      const slow = await Promise.all(Array.from({ length: 5 }, () => slowFirst()));
      const m = await withOutsider(() => slow.map((s) => s.b.buy([s.a, s.x])));
      slow.forEach((s) => s.release());
      await Promise.all(slow.map((s) => s.slow));
      // eslint-disable-next-line no-console
      console.log(`[PT-7] 5 esperando PI: ajeno ${tag(m.other)} en ${m.otherMs} ms`);
      expect(tag(m.other)).toBe('201');
      expect(m.otherMs).toBeLessThan(AJENO_MAX_MS);
      expect(m.res.map(tag)).toEqual(Array(5).fill('201'));
    });
  });

  // ------------------------------------------------------------------------------------------------ PT-8

  it('PT-8 — plazo de 15 s ⇒ 503 y 0 escrituras; si la cancelación llega tarde, la huérfana se sana en el siguiente intento', async () => {
    const b = await withPending('account');
    const before = await snapshot([b], b.cart);
    h.stripe.cancelDelayMs = 18_000;
    const t0 = Date.now();
    const r = await b.buy(b.cart);
    const ms = Date.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`[PT-8] 503 a los ${ms} ms`);
    expect(tag(r)).toBe('503:PAYMENT_PROVIDER_UNAVAILABLE');
    expect(ms).toBeGreaterThanOrEqual(14_900);
    expect(ms).toBeLessThan(17_500);
    expect(await snapshot([b], b.cart)).toEqual(before);
    await until(async () => h.stripe.canceledIntents.includes(b.oldPi), 8_000);
    expect(await snapshot([b], b.cart)).toEqual(before); // huérfana legal: `pending` + PI `canceled`
    h.stripe.cancelDelayMs = 0;
    const again = await b.buy(b.cart);
    expect([tag(again), again.body.supersededOrderIds]).toEqual(['201', [b.oldId]]);
    expect(unhandled).toEqual([]);
  });
});
