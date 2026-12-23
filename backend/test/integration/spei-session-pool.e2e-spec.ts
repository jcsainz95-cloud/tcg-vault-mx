/**
 * §SPEI-PANTALLA SP-23 — con un SPEI vigente, `session` no habla con Stripe DENTRO de la transacción (cuenta e invitado).
 * Pool REAL de 5 conexiones (`connection_limit=5`), Stripe SIMULADO que tarda 24 s y falla, 5 peticiones a la vez: un cliente ajeno
 * nunca recibe `500`. Fichero aparte porque el tamaño del pool se fija al arrancar la app.
 */
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb } from './helpers/boveda-acc-db';
import { SpeiJobsService } from '../../src/modules/payments/spei/spei-jobs.service';
import { SpeiService } from '../../src/modules/payments/spei/spei.service';

const RUN = `spl${Date.now().toString(36)}`;
const STRIPE_MS = 24_000;
const DAY = 86_400_000;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe('E2E — SP-23: Stripe lento con un SPEI vigente no agota el pool', () => {
  let h: E2EHarness;
  let fx: BovedaAccDb;
  let seq = 0;
  const previousUrl = process.env.DATABASE_URL as string;

  const code = (r: { status: number; body: any }) => `${r.status}:${r.body?.error?.code ?? ''}`;
  const mkItem = async () => (await fx.acc.mkItem()).id;
  const guestMail = () => `speipool.${RUN}.${++seq}@example.com`;
  const guest = (email: string, json: Record<string, unknown>) => fx.acc.session(json, { email });

  beforeAll(async () => {
    const url = new URL(previousUrl);
    url.searchParams.set('connection_limit', '5');
    url.searchParams.set('pool_timeout', '10');
    process.env.DATABASE_URL = url.toString();
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    fx = new BovedaAccDb(h, RUN);
    await fx.init();
  });
  beforeEach(async () => {
    await h.prisma.order.updateMany({ where: { paymentMethod: 'spei', status: 'pending' }, data: { status: 'failed', failureReason: 'canceled', failedAt: new Date() } });
    h.stripe.speiCapabilityValue = true;
    await h.prisma.configSetting.deleteMany({ where: { key: { in: ['spei_mode', 'spei_reservation_ttl_hours', 'ship_v3_enabled'] } } });
    await h.app.get(SpeiJobsService).runProbe(new Date(Date.now() + 7 * DAY));
    h.app.get(SpeiService).resetPublicMemo();
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    process.env.DATABASE_URL = previousUrl;
    if (h) {
      await h.prisma.orderNotice.deleteMany({});
      for (const id of fx?.orders ?? []) fx.acc.orders.add(id);
    }
    await fx?.cleanup().catch(() => undefined);
    await h?.close();
  });

  /** Stripe tarda 24 s y falla; mientras las 5 peticiones están en vuelo, un invitado AJENO cotiza y paga. */
  async function underSlowStripe(request: () => Promise<{ status: number; body: any }>) {
    const stripe = jest.spyOn(h.stripe, 'retrieveSpeiPayment').mockImplementation(async () => {
      await sleep(STRIPE_MS);
      throw new Error('stripe caído (simulado)');
    });
    // Las piezas del ajeno se crean ANTES: el cliente Prisma de la prueba comparte el pool con la app.
    const items = [await mkItem(), await mkItem(), await mkItem()];
    const others: Array<{ status: number; body: any }> = [];
    const five = Promise.all(Array.from({ length: 5 }, request));
    for (const [i, wait] of [1_000, 3_000, 8_000].entries()) {
      await sleep(wait);
      others.push(await guest(guestMail(), { inventoryItemIds: [items[i]] }));
    }
    return { five: (await five).map(code), others: others.map(code), stripeReads: stripe.mock.calls.length };
  }

  const speiGuest = async () => {
    const em = guestMail();
    const body = { inventoryItemIds: [await mkItem()], paymentMethod: 'spei' };
    const first = await guest(em, body);
    expect(first.status).toBe(201);
    return { em, body: { ...body, retryOfCheckoutToken: first.body.checkoutToken } };
  };
  const speiAccount = async () => {
    const c = await fx.customer('pool');
    const body = { inventoryItemIds: [await mkItem()], paymentMethod: 'spei' };
    expect((await fx.session(c.token, body)).status).toBe(201);
    return { c, body };
  };
  const ADDRESS_CHANGE = { recipientFirstName: 'Persona', recipientLastName: 'Ficticia', phone: '5587654321', line1: 'Calle Distinta 200', neighborhood: 'Roma Norte', city: 'Ciudad de México', state: 'CDMX', postalCode: '06600', country: 'MX' };
  const noServerError = (codes: string[]) => expect(codes.filter((c) => c.startsWith('500'))).toEqual([]);

  it('invitado, datos cambiados ⇒ 5 × 409 sin leer Stripe; el ajeno compra', async () => {
    const g = await speiGuest();
    const r = await underSlowStripe(() => guest(g.em, { ...g.body, shippingAddress: ADDRESS_CHANGE }));
    expect(r.five).toEqual(Array(5).fill('409:PAYMENT_IN_PROGRESS'));
    expect(r.others).toEqual(Array(3).fill('201:'));
    expect(r.stripeReads).toBe(0);
  }, 120_000);

  it('invitado, datos iguales ⇒ 200 o 503; el ajeno nunca recibe 500', async () => {
    const g = await speiGuest();
    const r = await underSlowStripe(() => guest(g.em, g.body));
    expect(r.five.filter((c) => !['200:', '503:SPEI_INSTRUCTIONS_UNAVAILABLE'].includes(c))).toEqual([]);
    noServerError(r.others);
    expect(r.others).toEqual(Array(3).fill('201:'));
    expect(r.stripeReads).toBeGreaterThan(0);
  }, 120_000);

  it('cuenta, otro método de pago ⇒ 5 × 409 sin leer Stripe; el ajeno compra', async () => {
    const a = await speiAccount();
    const r = await underSlowStripe(() => fx.session(a.c.token, { ...a.body, paymentMethod: 'card' }));
    expect(r.five).toEqual(Array(5).fill('409:PAYMENT_IN_PROGRESS'));
    expect(r.others).toEqual(Array(3).fill('201:'));
    expect(r.stripeReads).toBe(0);
  }, 120_000);

  it('cuenta, mismo pedido ⇒ 200 o 503; el ajeno nunca recibe 500', async () => {
    const a = await speiAccount();
    const r = await underSlowStripe(() => fx.session(a.c.token, a.body));
    expect(r.five.filter((c) => !['200:', '503:SPEI_INSTRUCTIONS_UNAVAILABLE'].includes(c))).toEqual([]);
    expect(r.others).toEqual(Array(3).fill('201:'));
    expect(r.stripeReads).toBeGreaterThan(0);
  }, 120_000);
});
