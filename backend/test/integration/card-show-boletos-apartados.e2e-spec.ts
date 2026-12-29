/**
 * card-show-boletos-apartados.e2e-spec.ts — §CARDSHOW-BOLETOS §12.1 (docs/API_CONTRACT_CARDSHOW_BOLETOS.md; CSB-68, 69, 70, 77, 78):
 * 5 por correo, apartado acotado y «compra sin apartado», y topes por IP holgados. Contra Postgres real y la aplicación armada;
 * los cobros entran firmados por `POST /webhooks/stripe`. Stripe: el doble en memoria (⛔ sin red). Datos inventados.
 */
import { randomBytes, randomUUID } from 'crypto';
import { FakeIntent, FakeStripe } from './helpers/card-show-fake-stripe';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { CardShowOrdersService } from '../../src/modules/card-show/eventos/card-show-orders.service';
import { CardShowOrderJobsService } from '../../src/modules/card-show/eventos/card-show-order-jobs.service';
import { CardShowSettlementService } from '../../src/modules/card-show/eventos/card-show-settlement.service';
import { CardShowPageCache } from '../../src/modules/card-show/eventos/card-show-page.cache';
import { CardShowTokensService } from '../../src/modules/card-show/card-show-tokens.service';
import { renderBuyerRefund } from '../../src/modules/card-show/eventos/card-show-ticket.templates';
import { CreateCardShowOrderDto } from '../../src/modules/card-show/eventos/card-show-orders.dto';

const RUN = `csap-${randomBytes(3).toString('hex')}`;
const DAY_MS = 86_400_000;
const MIN = 60_000;
const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const near = Date.now() + 100 * DAY_MS;
const base = isoDay(near).slice(0, 4) === isoDay(near + 40 * DAY_MS).slice(0, 4) ? near : near + 40 * DAY_MS;
const FIRST = isoDay(base);
const YEAR = Number(FIRST.slice(0, 4));

type ApiError = { error: { code: string; details?: Record<string, unknown> } };
type Created = {
  orderId: string;
  accessToken: string;
  totalCents: number;
  reservedUntil: string | null;
  holdSeconds: number | null;
  placeOnPayment: boolean;
  clientSecret: string | null;
};

describe('§CARDSHOW-BOLETOS §12.1 — 5 por correo, apartado acotado y compra sin apartado', () => {
  let h: E2EHarness;
  let admin: string;
  let orders: CardShowOrdersService;
  let jobs: CardShowOrderJobsService;
  let settlement: CardShowSettlementService;
  let tokens: CardShowTokensService;
  let pages: CardShowPageCache;
  let stripe = new FakeStripe();
  const eventIds: string[] = [];
  let seq = 0;

  const mkEvent = async (over: Record<string, unknown> = {}, dates: string[] = [FIRST]) => {
    const ev = await h.prisma.cardShowEvent.create({
      data: {
        slug: `${RUN}-${++seq}`,
        name: `Evento ${RUN}`,
        shortName: 'CSA',
        venueName: 'Sede de prueba',
        entryPriceCents: 10000,
        earlyPriceCents: 6000,
        announceAt: new Date('2026-01-01T00:00:00Z'),
        salesOpenAt: new Date('2026-01-01T00:00:00Z'),
        salesCloseAt: new Date(`${dates[dates.length - 1]}T23:00:00Z`),
        onlineSalesEnabled: true,
        ...over,
        days: { create: dates.map((d) => ({ date: new Date(`${d}T00:00:00Z`), opensAt: '10:00', closesAt: '20:00' })) },
      },
      include: { days: { orderBy: { date: 'asc' } } },
    });
    eventIds.push(ev.id);
    return ev;
  };
  type Ev = Awaited<ReturnType<typeof mkEvent>>;

  const mkSeason = (over: Record<string, unknown> = {}) =>
    h.prisma.cardShowPassSeason.create({ data: { year: YEAR, priceCents: 15000, capacity: 200, salesOpenAt: new Date('2026-01-01T00:00:00Z'), onlineSalesEnabled: true, ...over } });

  const mail = () => `${RUN}-${++seq}@csa.local`;
  const people = (n: number, extra: Record<string, unknown> = {}) => Array.from({ length: n }, (_, i) => ({ firstName: `Ana${'abcdefghij'[i] ?? 'z'}`, lastName: 'Prueba', isMinor: false, ...extra }));
  const body = (over: Record<string, unknown>, now = Date.now()): Record<string, unknown> => ({
    clientKey: randomUUID(),
    payer: { attendeeIndex: 0 },
    phone: '55 0000 0000',
    email: mail(),
    consent: true,
    formToken: tokens.issueFormToken('leads', now - 5000),
    ...over,
  });
  const dayBody = (ev: Ev, n: number, over: Record<string, unknown> = {}, now = Date.now()) =>
    body({ kind: 'day', eventId: ev.id, attendees: people(n, { dayIds: [ev.days[0].id] }), expectedTotalCents: 6000 * n, ...over }, now);
  const passBody = (ev: Ev, n: number, over: Record<string, unknown> = {}, now = Date.now()) =>
    body({ kind: 'pass', eventId: ev.id, attendees: people(n), expectedTotalCents: 15000 * n, expectedOnCancel: 'share', ...over }, now);

  const ip = () => `10.${randomBytes(1)[0]}.${randomBytes(1)[0]}.${randomBytes(1)[0]}`;
  const post = (json: Record<string, unknown>, from = ip()) => h.api<Created & ApiError>('POST', '/card-show/orders', { json, headers: { 'x-forwarded-for': from } });
  const create = async (json: Record<string, unknown>, now = Date.now()) => (await orders.create(json as unknown as CreateCardShowOrderDto, now)).order as unknown as Created;
  const failure = async (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e: { code?: string }) => e.code ?? String(e));
  const tag = (r: { status: number; body: unknown }) => (r.status === 201 ? '201' : `${r.status} ${(r.body as ApiError).error?.code}`);

  const row = (id: string) => h.prisma.cardShowTicketOrder.findUniqueOrThrow({ where: { id }, include: { tickets: true, passes: true, refunds: true } });
  const statuses = (o: Awaited<ReturnType<typeof row>>) => [...new Set([...o.tickets, ...o.passes].map((t) => t.status))].sort();
  const holds = (o: { reservedUntil: Date | null; createdAt: Date }) => o.reservedUntil !== null && o.reservedUntil.getTime() > o.createdAt.getTime();
  const heldRows = async (ev: Ev) => (await h.prisma.cardShowTicket.findMany({ where: { eventId: ev.id }, include: { order: true } })).filter((t) => holds(t.order)).length;

  const piObject = (pi: FakeIntent) => ({ id: pi.id, object: 'payment_intent', amount: pi.amount, amount_received: pi.amount, currency: pi.currency, status: pi.status, metadata: pi.metadata });
  const intentOf = async (orderId: string) => stripe.get((await row(orderId)).stripePaymentIntentId as string);
  /** Stripe cobra y avisa. */
  const charge = async (orderId: string, eventId?: string) => {
    const pi = await intentOf(orderId);
    pi.status = 'succeeded';
    return h.sendStripeWebhook({ ...(eventId ? { id: eventId } : {}), type: 'payment_intent.succeeded', data: { object: piObject(pi) } });
  };
  const view = (o: Created) => h.api<{ status: string; autoRefund: boolean; tickets: { code: string | null; status: string }[] }>('GET', `/card-show/orders/${o.orderId}`, { headers: { 'x-cs-order-token': o.accessToken } });
  const refundsOf = async (orderId: string) => {
    const pi = (await row(orderId)).stripePaymentIntentId;
    return stripe.refundRows.filter((r) => r.payment_intent === pi).map((r) => r.amount);
  };

  /** Vendidos (`valid`) sembrados directo, sin pasar por la compra. */
  const sellSeed = async (ev: Ev, n: number, day = 0) => {
    const id = randomUUID();
    await h.prisma.cardShowTicketOrder.create({
      data: {
        id, number: `${RUN}-s${++seq}`, eventId: ev.id, kind: 'day', buyerFirstName: 'Sem', buyerLastName: 'Prueba', buyerPhone: '5500000000',
        buyerEmail: mail(), mailboxHmac: `${RUN}-mb-${seq}`, totalCents: 6000 * n, status: 'paid', paidAt: new Date(), paymentMethod: 'card',
        reservedUntil: null, consentAt: new Date(), privacyVersion: 'x', clientKey: `${RUN}-s-${seq}`, accessTokenHash: 'x',
        tickets: { create: Array.from({ length: n }, (_, i) => ({ eventId: ev.id, dayId: ev.days[day].id, firstName: 'Sem', lastName: 'Prueba', nameNorm: 'sem prueba', entryPriceCents: 6000, priceTier: 'early' as const, status: 'valid' as const, codeHash: `${id}-${i}` })) },
      },
    });
  };
  /** Cupo 21 con 20 apartados vigentes: queda 1 lugar que no está apartado. */
  const nearlyFull = async (now = Date.now()) => {
    const ev = await mkEvent({ entryCapacity: 21 });
    const held: Created[] = [];
    for (let i = 0; i < 4; i++) held.push(await create(dayBody(ev, 5, {}, now), now));
    return { ev, held };
  };

  const wipe = async () => {
    const p = h.prisma;
    const where = { order: { eventId: { in: eventIds } } };
    await p.cardShowRefund.deleteMany({ where });
    await p.cardShowPass.deleteMany({ where });
    await p.cardShowTicket.deleteMany({ where });
    await p.cardShowTicketOrder.deleteMany({ where: { eventId: { in: eventIds } } });
    await p.cardShowPassSeason.deleteMany({ where: { year: { in: [YEAR, YEAR + 1] } } });
    await p.cardShowEvent.deleteMany({ where: { id: { in: eventIds } } });
    await p.cardShowContact.deleteMany({ where: { email: { startsWith: RUN } } });
    eventIds.length = 0;
    stripe = new FakeStripe();
  };

  beforeAll(async () => {
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    Object.defineProperty(h.stripe, 'stripe', { configurable: true, get: () => stripe });
    orders = h.app.get(CardShowOrdersService);
    jobs = h.app.get(CardShowOrderJobsService);
    settlement = h.app.get(CardShowSettlementService);
    tokens = h.app.get(CardShowTokensService);
    pages = h.app.get(CardShowPageCache);
  });
  afterEach(wipe);
  afterAll(async () => {
    await h.close();
  });

  describe('CSB-68 — lo no pagado no retiene más que H, y nadie se queda sin poder comprar', () => {
    it('cupo 300: 60 compras de 5 de la misma IP a la vez ⇒ 60 `201`, 150 apartados y 30 sin apartado; otro comprador compra y al pagar queda `paid`', async () => {
      const ev = await mkEvent({ entryCapacity: 300 });
      const from = ip();
      const results = await Promise.all(Array.from({ length: 60 }, () => post(dayBody(ev, 5), from)));
      expect(results.map(tag).filter((t) => t !== '201')).toEqual([]);
      expect(await heldRows(ev)).toBe(150);
      expect(results.filter((r) => r.body.placeOnPayment).length).toBe(30);
      expect(results.filter((r) => r.body.placeOnPayment).every((r) => r.body.reservedUntil === null && r.body.holdSeconds === null && !!r.body.clientSecret)).toBe(true);
      expect(results.filter((r) => !r.body.placeOnPayment).every((r) => r.body.reservedUntil !== null && r.body.holdSeconds! > 890)).toBe(true);

      const other = await post(dayBody(ev, 5));
      expect([other.status, other.body.placeOnPayment]).toEqual([201, true]);
      expect((await charge(other.body.orderId)).status).toBe(200);
      const paid = await row(other.body.orderId);
      expect([paid.status, statuses(paid), paid.refunds.length]).toEqual(['paid', ['valid'], 0]);
    }, 60_000);

    it('200 pases: 60 compras de 5 a la vez ⇒ 60 `201`, 100 apartados y el resto sin apartado', async () => {
      const ev = await mkEvent();
      await mkSeason();
      const from = ip();
      const results = await Promise.all(Array.from({ length: 60 }, () => post(passBody(ev, 5), from)));
      expect(results.map(tag).filter((t) => t !== '201')).toEqual([]);
      const passes = await h.prisma.cardShowPass.findMany({ where: { order: { eventId: ev.id } }, include: { order: true } });
      expect([passes.length, passes.filter((x) => holds(x.order)).length, results.filter((r) => r.body.placeOnPayment).length]).toEqual([300, 100, 40]);
      const offer = await h.api<{ pass: { selling: boolean; left: unknown } }>('GET', '/card-show/offer');
      expect([offer.status, offer.body.pass.left]).toEqual([200, 'available']);
    }, 60_000);

    it('con apartado más vendido = cupo la tienda dice `pending`, no «Agotado», y no vende (boletos y pases, `offer` y `page`)', async () => {
      // Cupo 45: 22 apartados (H = 22) y luego 23 vendidos ⇒ R = 22, sin nada libre fuera de lo apartado.
      const ev = await mkEvent({ entryCapacity: 45 });
      await mkSeason({ capacity: 45 });
      for (const n of [5, 5, 5, 5, 2]) expect((await create(dayBody(ev, n))).placeOnPayment).toBe(false);
      for (const n of [5, 5, 5, 5, 2]) expect((await create(passBody(ev, n))).placeOnPayment).toBe(false);
      await sellSeed(ev, 23);
      const season = await h.prisma.cardShowPassSeason.findUniqueOrThrow({ where: { year: YEAR } });
      const paidPasses = await create(passBody(ev, 5));
      expect(paidPasses.placeOnPayment).toBe(true);
      // Se venden 23 pases sin pasar por la compra: se marcan valid en otra compra.
      const sold = await h.prisma.cardShowTicketOrder.findFirstOrThrow({ where: { eventId: ev.id, status: 'paid' } });
      await h.prisma.cardShowPass.createMany({
        data: Array.from({ length: 23 }, (_, i) => ({ orderId: sold.id, seasonId: season.id, firstName: 'Sem', lastName: 'Prueba', nameNorm: 'sem prueba', priceCents: 15000, onCancel: 'share' as const, status: 'valid' as const, codeHash: `${RUN}-p${i}-${randomUUID()}` })),
      });
      const offer = await h.api<{ days: { left: unknown; pending: boolean; buyable: boolean }[]; pass: { selling: boolean; reason?: string; left: unknown; pending: boolean } }>('GET', '/card-show/offer');
      expect([offer.body.days[0].left, offer.body.days[0].pending, offer.body.days[0].buyable]).toEqual([0, true, false]);
      expect([offer.body.pass.left, offer.body.pass.pending, offer.body.pass.selling]).toEqual([0, true, false]);
      pages.clear();
      const page = await h.api<{ event: { entry: { left: unknown; pending: boolean } } }>('GET', '/card-show/page');
      expect([page.body.event.entry.left, page.body.event.entry.pending]).toEqual([0, true]);
      await expect(create(dayBody(ev, 5))).rejects.toMatchObject({ code: 'CS_SOLD_OUT', details: { left: 0, pending: true } });
    });
  });

  /** Pases vendidos (`valid`) sembrados directo, colgados de una compra pagada. */
  const sellPassSeed = async (ev: Ev, n: number) => {
    const season = await h.prisma.cardShowPassSeason.findUniqueOrThrow({ where: { year: YEAR } });
    const id = randomUUID();
    await h.prisma.cardShowTicketOrder.create({
      data: {
        id, number: `${RUN}-sp${++seq}`, eventId: ev.id, kind: 'pass', buyerFirstName: 'Sem', buyerLastName: 'Prueba', buyerPhone: '5500000000',
        buyerEmail: mail(), mailboxHmac: `${RUN}-mb-${seq}`, totalCents: 15000 * n, status: 'paid', paidAt: new Date(), paymentMethod: 'card',
        reservedUntil: null, consentAt: new Date(), privacyVersion: 'x', clientKey: `${RUN}-sp-${seq}`, accessTokenHash: 'x',
        passes: { create: Array.from({ length: n }, (_, i) => ({ seasonId: season.id, firstName: 'Sem', lastName: 'Prueba', nameNorm: 'sem prueba', priceCents: 15000, onCancel: 'share' as const, status: 'valid' as const, codeHash: `${id}-${i}` })) },
      },
    });
  };

  describe('CSB-78 — apartado más vendido llena el cupo ⇒ no se cobra (CSB-SA-5)', () => {
    type Avail = { left: unknown; pending: unknown };
    const offer = async () =>
      (await h.api<{ days: (Avail & { buyable: boolean })[]; pass: (Avail & { selling: boolean; reason?: string }) | null }>('GET', '/card-show/offer')).body;
    const page = async () => {
      pages.clear();
      return (await h.api<{ event: { entry: Avail }; pass: Avail | null }>('GET', '/card-show/page')).body;
    };
    const avail = (x: Avail) => ({ left: x.left, pending: x.pending });
    const written = async (ev: Ev) => [await h.prisma.cardShowTicketOrder.count({ where: { eventId: ev.id } }), stripe.intents.size];
    const rejected = async (make: () => Record<string, unknown>) => {
      const seen: unknown[] = [];
      for (let i = 0; i < 10; i++) {
        const r = await post(make());
        seen.push([r.status, r.body.error?.code, r.body.error?.details]);
      }
      return seen;
    };
    /** Compra creada en `at`, cobrada y liquidada un segundo después (sin correr ningún trabajo). */
    const buyAndPay = async (json: Record<string, unknown>, at: number) => {
      const o = await create(json, at);
      const pi = await intentOf(o.orderId);
      pi.status = 'succeeded';
      await settlement.settlePaid(o.orderId, pi, at + 1000);
      return [o.placeOnPayment, (await row(o.orderId)).status];
    };

    it('boletos: 50 apartados sin pagar y 50 vendidos ⇒ `left` 0 y `pending`, 10/10 sin fila ni cobro; al minuto 16 se vende y queda `paid`', async () => {
      const ev = await mkEvent({ entryCapacity: 100 });
      const first = dayBody(ev, 5);
      const held = await create(first);
      for (let i = 0; i < 9; i++) expect((await create(dayBody(ev, 5))).placeOnPayment).toBe(false);
      await sellSeed(ev, 50);

      const o = await offer();
      expect([avail(o.days[0]), o.days[0].buyable]).toEqual([{ left: 0, pending: true }, false]);
      expect(avail((await page()).event.entry)).toEqual({ left: 0, pending: true });
      const before = await written(ev);
      expect(await rejected(() => dayBody(ev, 1))).toEqual(Array(10).fill([409, 'CS_SOLD_OUT', { dayId: ev.days[0].id, left: 0, pending: true }]));
      expect(await written(ev)).toEqual(before);
      // Se decide al crear: repetir el `clientKey` devuelve la misma compra.
      expect((await create(first)).orderId).toBe(held.orderId);

      const later = Date.now() + 16 * MIN;
      expect(await buyAndPay(dayBody(ev, 1, {}, later), later)).toEqual([false, 'paid']);
    }, 60_000);

    it('boletos: lo que cabe en lo libre se sigue vendiendo (10 libres ⇒ 5 sin apartado y `paid`); si no cabe entero, `pending:false`', async () => {
      const ev = await mkEvent({ entryCapacity: 100 });
      for (let i = 0; i < 10; i++) await create(dayBody(ev, 5));
      await sellSeed(ev, 40);
      expect(avail((await offer()).days[0])).toEqual({ left: 10, pending: false });
      expect(await buyAndPay(dayBody(ev, 5), Date.now())).toEqual([true, 'paid']);
      await sellSeed(ev, 2);
      await expect(create(dayBody(ev, 5))).rejects.toMatchObject({ code: 'CS_SOLD_OUT', details: { left: 3, pending: false } });
    });

    it('boletos: todo vendido ⇒ `pending:false` («Agotado»); con dos días, `entry.pending` basta con uno; sin cupo, `false`', async () => {
      const full = await mkEvent({ entryCapacity: 3 });
      await sellSeed(full, 3);
      expect(avail((await offer()).days[0])).toEqual({ left: 0, pending: false });
      expect(avail((await page()).event.entry)).toEqual({ left: 0, pending: false });
      await expect(create(dayBody(full, 1))).rejects.toMatchObject({ code: 'CS_SOLD_OUT', details: { left: 0, pending: false } });
      await wipe();

      const two = await mkEvent({ entryCapacity: 3 }, [FIRST, isoDay(base + DAY_MS)]);
      await sellSeed(two, 3, 0);
      await sellSeed(two, 1, 1);
      expect(avail((await page()).event.entry)).toEqual({ left: 2, pending: false });
      await create(dayBody(two, 2, { attendees: people(2, { dayIds: [two.days[1].id] }) }));
      expect((await offer()).days.map(avail)).toEqual([{ left: 0, pending: false }, { left: 0, pending: true }]);
      expect(avail((await page()).event.entry)).toEqual({ left: 0, pending: true });
      await wipe();

      await mkEvent();
      expect(avail((await offer()).days[0])).toEqual({ left: null, pending: false });
      expect(avail((await page()).event.entry)).toEqual({ left: null, pending: false });
    });

    it('pases: igual (50 apartados y 50 vendidos ⇒ 10/10 sin cobro; minuto 16 `paid`)', async () => {
      const ev = await mkEvent();
      await mkSeason({ capacity: 100 });
      for (let i = 0; i < 10; i++) expect((await create(passBody(ev, 5))).placeOnPayment).toBe(false);
      await sellPassSeed(ev, 50);
      const o = (await offer()).pass!;
      expect([avail(o), o.selling, o.reason]).toEqual([{ left: 0, pending: true }, false, 'soldOut']);
      expect(avail((await page()).pass!)).toEqual({ left: 0, pending: true });
      const before = await written(ev);
      expect(await rejected(() => passBody(ev, 1))).toEqual(Array(10).fill([409, 'CS_SOLD_OUT', { left: 0, pending: true }]));
      expect(await written(ev)).toEqual(before);
      const later = Date.now() + 16 * MIN;
      expect(await buyAndPay(passBody(ev, 1, {}, later), later)).toEqual([false, 'paid']);
    }, 60_000);

    it('pases: con 10 libres se venden 5 sin apartado; con los 100 vendidos, `pending:false`', async () => {
      const ev = await mkEvent();
      await mkSeason({ capacity: 100 });
      for (let i = 0; i < 10; i++) await create(passBody(ev, 5));
      await sellPassSeed(ev, 40);
      expect(avail((await offer()).pass!)).toEqual({ left: 10, pending: false });
      expect(await buyAndPay(passBody(ev, 5), Date.now())).toEqual([true, 'paid']);
      await sellPassSeed(ev, 55);
      expect(avail((await offer()).pass!)).toEqual({ left: 0, pending: false });
      await expect(create(passBody(ev, 1))).rejects.toMatchObject({ code: 'CS_SOLD_OUT', details: { left: 0, pending: false } });
    });
  });

  describe('CSB-69 — compra sin apartado: el lugar se asigna al pagar', () => {
    it('con lugar ⇒ `paid`; sin lugar ⇒ se devuelve TODO una sola vez, sin boleto, sin quitar lugar a un apartado vivo', async () => {
      const { ev, held } = await nearlyFull();
      const a = await create(dayBody(ev, 1));
      const b = await create(dayBody(ev, 1));
      expect([a.placeOnPayment, b.placeOnPayment, a.reservedUntil, a.holdSeconds]).toEqual([true, true, null, null]);

      expect((await charge(a.orderId)).status).toBe(200);
      const first = await row(a.orderId);
      expect([first.status, statuses(first), first.refunds.length]).toEqual(['paid', ['valid'], 0]);

      // Tres avisos (dos con el mismo id) ⇒ un solo reembolso por los 6000 cobrados.
      for (const id of [`evt_${RUN}_1`, `evt_${RUN}_1`, `evt_${RUN}_2`]) expect((await charge(b.orderId, id)).status).toBe(200);
      await Promise.all([charge(b.orderId), charge(b.orderId)]);
      await jobs.expireOrders();
      await jobs.reconcile();
      const lost = await row(b.orderId);
      expect([lost.status, lost.paidAt, statuses(lost), lost.failureReason]).toEqual(['refunded', null, ['refunded'], 'auto_refunded']);
      expect([await refundsOf(b.orderId), stripe.refundCreates.length, lost.refunds.map((r) => [r.source, r.amountCents])]).toEqual([[6000], 1, [['auto', 6000]]]);
      const seen = await view(b);
      expect([seen.body.status, seen.body.autoRefund, seen.body.tickets.map((t) => t.code)]).toEqual(['refunded', true, [null]]);
      expect((await view(a)).body.autoRefund).toBe(false);

      // Los apartados siguen con su lugar: al pagar, todos entran y el cupo queda exacto.
      for (const o of held) await charge(o.orderId);
      expect(await h.prisma.cardShowTicket.count({ where: { eventId: ev.id, status: 'valid' } })).toBe(21);
      expect(stripe.refundCreates).toHaveLength(1);
    });

    it('carrera de dos pagos por el último lugar (6 rondas, con avisos repetidos) ⇒ 1 `paid` y 1 devolución al centavo', async () => {
      for (let round = 0; round < 6; round++) {
        const { ev } = await nearlyFull();
        const a = await create(dayBody(ev, 1));
        const b = await create(dayBody(ev, 1));
        await Promise.all([charge(a.orderId), charge(b.orderId), charge(a.orderId), charge(b.orderId)]);
        const both = [await row(a.orderId), await row(b.orderId)];
        expect(both.map((o) => o.status).sort()).toEqual(['paid', 'refunded']);
        const won = both.find((o) => o.status === 'paid')!;
        const lost = both.find((o) => o.status === 'refunded')!;
        expect([statuses(won), statuses(lost), await refundsOf(won.id), await refundsOf(lost.id)]).toEqual([['valid'], ['refunded'], [], [6000]]);
        expect(await h.prisma.cardShowTicket.count({ where: { eventId: ev.id, status: 'valid' } })).toBe(1);
        await wipe();
      }
    }, 90_000);

    it('impaga: se puede pagar al minuto 14 y al 16 queda `expired` (cobro cancelado); el trabajo no la vence antes', async () => {
      const t0 = Date.now();
      const { ev } = await nearlyFull(t0);
      const a = await create(dayBody(ev, 1, {}, t0), t0);
      const stored = await row(a.orderId);
      expect(stored.reservedUntil?.getTime()).toBe(stored.createdAt.getTime());
      for (const min of [1, 14]) {
        await jobs.expireOrders(t0 + min * MIN);
        expect([min, (await row(a.orderId)).status, (await intentOf(a.orderId)).status]).toEqual([min, 'pending', 'requires_payment_method']);
      }
      await jobs.expireOrders(t0 + 16 * MIN);
      expect([(await row(a.orderId)).status, statuses(await row(a.orderId)), (await intentOf(a.orderId)).status]).toEqual(['expired', ['expired'], 'canceled']);
    });

    it('cobrada y sin aviso: el trabajo la toma como pago tardío (con lugar `paid`, sin lugar devuelta)', async () => {
      const t0 = Date.now();
      const { ev } = await nearlyFull(t0);
      const a = await create(dayBody(ev, 1, {}, t0), t0);
      const b = await create(dayBody(ev, 1, {}, t0), t0);
      (await intentOf(a.orderId)).status = 'succeeded';
      (await intentOf(b.orderId)).status = 'succeeded';
      await jobs.reconcile(t0 + MIN);
      expect([(await row(a.orderId)).status, (await row(b.orderId)).status].sort()).toEqual(['paid', 'refunded']);
      expect(stripe.refundCreates).toHaveLength(1);
    });

    it('otra compra sin apartado creada DESPUÉS del reloj del aviso no ocupa cupo', async () => {
      const t0 = Date.now();
      const { ev } = await nearlyFull(t0);
      const a = await create(dayBody(ev, 1, {}, t0), t0);
      await create(dayBody(ev, 1, {}, t0 + MIN), t0 + MIN);
      const pi = await intentOf(a.orderId);
      await settlement.settlePaid(a.orderId, pi, t0 + 1000);
      expect((await row(a.orderId)).status).toBe('paid');
    });

    it('con R ≤ 20 no hay compra sin apartado: con 1 lugar, la segunda es CS_SOLD_OUT', async () => {
      const ev = await mkEvent({ entryCapacity: 1 });
      expect((await create(dayBody(ev, 1))).placeOnPayment).toBe(false);
      await expect(create(dayBody(ev, 1))).rejects.toMatchObject({ code: 'CS_SOLD_OUT', details: { dayId: ev.days[0].id, left: 0 } });
      const twenty = await mkEvent({ entryCapacity: 20 });
      for (let i = 0; i < 4; i++) expect((await create(dayBody(twenty, 5))).placeOnPayment).toBe(false);
      expect(await failure(create(dayBody(twenty, 1)))).toBe('CS_SOLD_OUT');
    });

    it('las compras sin apartado no estorban bajar el cupo al total apartado y vendido (boletos y pases)', async () => {
      const { ev } = await nearlyFull();
      await mkSeason({ capacity: 25 });
      for (let i = 0; i < 2; i++) await create(dayBody(ev, 1));
      for (let i = 0; i < 4; i++) await create(passBody(ev, 5));
      const patch = await h.api('PATCH', `/admin/card-show/events/${ev.id}`, { token: admin, json: { entryCapacity: 21, version: ev.version } });
      expect([patch.status, (patch.body as ApiError).error?.code]).toEqual([200, undefined]);
      // Pases: H = max(⌊25/2⌋, 20) = 20 apartados; los 20 de la 5.ª compra van sin apartado y no cuentan.
      await create(passBody(ev, 5));
      const put = await h.api('PUT', `/admin/card-show/pass-seasons/${YEAR}`, { token: admin, json: { priceCents: 15000, capacity: 20, salesOpenAt: '2026-01-01T00:00:00.000Z', salesLastDay: null, onlineSalesEnabled: false, onCancel: 'share' } });
      expect([put.status, (put.body as ApiError).error?.code]).toEqual([200, undefined]);
    });

    it('un apartado que paga al filo y entra al candado ya vencido no comparte lugar con quien lo tomó', async () => {
      const ev = await mkEvent({ entryCapacity: 1 });
      const t0 = Date.now();
      const a = await create(dayBody(ev, 1, {}, t0 - 20 * MIN), t0 - 20 * MIN);
      const until = (await row(a.orderId)).reservedUntil!.getTime();
      // B toma el lugar justo después de que venció el de A.
      await create(dayBody(ev, 1, {}, until + 1), until + 1);
      const pi = await intentOf(a.orderId);
      // El aviso de A llegó 30 ms ANTES de vencer, pero el candado se lo dieron 100 ms después.
      let release!: () => void;
      const locked = new Promise<void>((ready) => {
        void h.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`LOCK TABLE "CardShowTicketOrder" IN SHARE ROW EXCLUSIVE MODE`;
          ready();
          await new Promise<void>((r) => (release = r));
        }, { timeout: 10_000 });
      });
      await locked;
      const paying = settlement.settlePaid(a.orderId, pi, until - 30);
      await new Promise((r) => setTimeout(r, 120));
      release();
      await paying;
      expect([(await row(a.orderId)).status, await h.prisma.cardShowTicket.count({ where: { eventId: ev.id, status: 'valid' } })]).toEqual(['refunded', 0]);
    });

    it('el correo de la devolución automática es neutro (sin motivo) y dice que se devolvió todo', () => {
      const first = 'Tu pago llegó, pero no pudimos completar tu compra: no se emitieron boletos ni pases.';
      const m = renderBuyerRefund({ number: 'CS-000001', amountCents: 6000, neverHonored: true, full: true });
      for (const text of [m.text, m.html]) {
        expect(text).toContain(first);
        expect(text).not.toContain('alcanz');
        expect(text).toContain('Te devolvemos todo: ordenamos la devolución de');
        expect(text).toContain('MX$60.00');
      }
      expect(m.text.split('\n\n')[0]).toBe(first);
      expect(renderBuyerRefund({ number: 'CS-000001', amountCents: 6000, neverHonored: false, full: true }).text).not.toContain('no pudimos completar');
    });
  });

  describe('CSB-70 — máximo 5 boletos por correo y evento, y 5 pases por correo y temporada', () => {
    const limit = { code: 'CS_ACCOUNT_LIMIT', details: { max: 5 } };

    it('con 3 pagados: pedir 3 ⇒ 409 {max:5} sin compra ni cobro; 2 ⇒ 201; luego 1 ⇒ 409; puntos y +etiqueta de Gmail son el mismo buzón', async () => {
      const ev = await mkEvent({}, [FIRST, isoDay(base + DAY_MS)]);
      const local = `${RUN}uno`;
      const first = await create(dayBody(ev, 3, { email: `${local}@gmail.com` }));
      await charge(first.orderId);
      const intents = stripe.intents.size;
      const three = await post(dayBody(ev, 3, { email: `${local.slice(0, 2)}.${local.slice(2)}@gmail.com` }));
      expect([three.status, three.body.error.code, three.body.error.details]).toEqual([409, 'CS_ACCOUNT_LIMIT', { max: 5 }]);
      expect([await h.prisma.cardShowTicketOrder.count({ where: { eventId: ev.id } }), stripe.intents.size]).toEqual([1, intents]);
      // Sábado y domingo suman en el mismo tope.
      const sunday = [ev.days[1].id];
      expect((await post(dayBody(ev, 2, { email: `${local}+otro@gmail.com`, attendees: people(2, { dayIds: sunday }) }))).status).toBe(201);
      await expect(create(dayBody(ev, 1, { email: `${local}@gmail.com` }))).rejects.toMatchObject(limit);
    });

    it('2 compras de 5 del mismo correo a la vez (8 rondas) ⇒ 1 `201`', async () => {
      const ev = await mkEvent();
      for (let round = 0; round < 8; round++) {
        const email = mail();
        const results = await Promise.all([post(dayBody(ev, 5, { email })), post(dayBody(ev, 5, { email }))]);
        expect(results.map(tag).sort()).toEqual(['201', '409 CS_ACCOUNT_LIMIT']);
      }
    }, 60_000);

    it('cuenta las `pending` vencidas por reloj y sin cerrar, y las disputadas; libera la vencida, la cancelada y la reembolsada', async () => {
      const ev = await mkEvent();
      const email = mail();
      const t0 = Date.now() - 30 * MIN;
      const a = await create(dayBody(ev, 5, { email }, t0), t0);
      // Sin cupo su reloj es de 60 min; aun vencida por reloj, cuenta hasta que el trabajo la cierre.
      await expect(create(dayBody(ev, 1, { email }))).rejects.toMatchObject(limit);
      await expect(create(dayBody(ev, 1, { email }, t0 + 90 * MIN), t0 + 90 * MIN)).rejects.toMatchObject(limit);
      for (const status of ['paid', 'disputed'] as const) {
        await h.prisma.cardShowTicketOrder.update({ where: { id: a.orderId }, data: { status } });
        await expect(create(dayBody(ev, 1, { email }))).rejects.toMatchObject(limit);
      }
      for (const status of ['expired', 'cancelled', 'refunded'] as const) {
        await h.prisma.cardShowTicketOrder.update({ where: { id: a.orderId }, data: { status } });
        const next = await create(dayBody(ev, 5, { email }));
        await h.prisma.cardShowTicketOrder.update({ where: { id: next.orderId }, data: { status: 'expired' } });
      }
    });

    it('repetir la misma compra (mismo clientKey) no se topa; la liga de prueba sí; otro evento tiene su propio tope', async () => {
      const ev = await mkEvent();
      const other = await mkEvent();
      const email = mail();
      const json = dayBody(ev, 5, { email });
      expect((await create(json)).orderId).toBe((await create(json)).orderId);
      expect((await create(dayBody(other, 5, { email }))).totalCents).toBe(30000);
      const preview = tokens.previewToken(Date.now());
      expect(await failure(orders.create(dayBody(ev, 1, { email }) as unknown as CreateCardShowOrderDto, Date.now(), preview))).toBe('CS_ACCOUNT_LIMIT');
    });

    it('los pases cuentan aparte y por temporada', async () => {
      const ev = await mkEvent();
      await mkSeason();
      const email = mail();
      await create(dayBody(ev, 5, { email }));
      expect((await create(passBody(ev, 5, { email }))).totalCents).toBe(75000);
      await expect(create(passBody(ev, 1, { email }))).rejects.toMatchObject(limit);
    });

    it('`maxPerOrder` efectivo = min(evento, 5): `offer` lo dice y el POST lo valida', async () => {
      const ev = await mkEvent({ maxPerOrder: 10 });
      await mkSeason();
      expect((await h.api<{ maxPerOrder: number }>('GET', '/card-show/offer')).body.maxPerOrder).toBeLessThanOrEqual(5);
      for (const json of [dayBody(ev, 6), passBody(ev, 6)]) {
        const r = await post(json);
        expect([r.status, r.body.error.code]).toEqual([400, 'VALIDATION_ERROR']);
      }
      expect((await post(dayBody(ev, 5))).status).toBe(201);
      const small = await mkEvent({ maxPerOrder: 2 });
      expect((await post(dayBody(small, 3))).status).toBe(400);
    });
  });

  describe('§12.1 a) — `maxPerOrder` ≤ 5 en el panel', () => {
    type EventView = { id: string; maxPerOrder: number; version: number; entryNote: string | null };
    const createViaPanel = async (over: Record<string, unknown> = {}) => {
      const r = await h.api<EventView & ApiError>('POST', '/admin/card-show/events', { token: admin, json: { name: `Panel ${RUN}`, shortName: `${RUN}-p${++seq}`, ...over } });
      if (r.status === 201) eventIds.push(r.body.id);
      return r;
    };
    const patch = (id: string, json: Record<string, unknown>) => h.api<EventView & ApiError>('PATCH', `/admin/card-show/events/${id}`, { token: admin, json });
    const stored = async (id: string) => (await h.prisma.cardShowEvent.findUniqueOrThrow({ where: { id } })).maxPerOrder;

    it('crear sin mandarlo ⇒ 5 guardado; mandar 6 o 10 ⇒ 400 en `POST` y `PATCH`', async () => {
      const made = await createViaPanel();
      expect([made.status, made.body.maxPerOrder, await stored(made.body.id)]).toEqual([201, 5, 5]);
      for (const maxPerOrder of [6, 10]) {
        const post = await createViaPanel({ maxPerOrder });
        expect([post.status, post.body.error?.code]).toEqual([400, 'VALIDATION_ERROR']);
        const r = await patch(made.body.id, { maxPerOrder, version: made.body.version });
        expect([r.status, r.body.error?.code]).toEqual([400, 'VALIDATION_ERROR']);
      }
      const ok = await patch(made.body.id, { maxPerOrder: 2, version: made.body.version });
      expect([ok.status, ok.body.maxPerOrder, await stored(made.body.id)]).toEqual([200, 2, 2]);
    });

    it('un evento ya guardado con 10: la vista dice 5 y los demás campos se editan sin mandar `maxPerOrder`', async () => {
      const ev = await mkEvent({ maxPerOrder: 10 });
      const seen = await h.api<EventView>('GET', `/admin/card-show/events/${ev.id}`, { token: admin });
      expect([seen.status, seen.body.maxPerOrder]).toEqual([200, 5]);
      const r = await patch(ev.id, { entryNote: 'Nota nueva', version: ev.version });
      expect([r.status, r.body.entryNote, r.body.maxPerOrder, await stored(ev.id)]).toEqual([200, 'Nota nueva', 5, 10]);
    });
  });

  describe('CSB-77 — topes por IP holgados', () => {
    const fake = () => body({ kind: 'day', eventId: randomUUID(), attendees: people(1, { dayIds: [randomUUID()] }), expectedTotalCents: 6000 });

    it('100 compras de correos distintos desde una IP ⇒ 0 `429`; la 301.ª ⇒ `429` con Retry-After', async () => {
      const from = ip();
      const statusesSeen: number[] = [];
      let last: Awaited<ReturnType<typeof post>> | undefined;
      for (let i = 0; i < 301; i++) statusesSeen.push((last = await post(fake(), from)).status);
      expect(statusesSeen.slice(0, 100).filter((s) => s === 429)).toEqual([]);
      expect(statusesSeen.slice(0, 300).filter((s) => s !== 409)).toEqual([]);
      expect([statusesSeen[300], Number(last!.headers['retry-after']) > 0]).toEqual([429, true]);
    }, 60_000);

    it('`form-token` 1200/h: la 1201.ª ⇒ 429', async () => {
      const headers = { 'x-forwarded-for': ip() };
      const seen: number[] = [];
      for (let i = 0; i < 1201; i++) seen.push((await h.api('GET', '/card-show/form-token', { headers })).status);
      expect([seen.slice(0, 1200).filter((s) => s !== 200).length, seen[1200]]).toEqual([0, 429]);
    }, 90_000);

    it('reenvío 100/h: la 101.ª ⇒ 429', async () => {
      const headers = { 'x-forwarded-for': ip() };
      const seen: number[] = [];
      for (let i = 0; i < 101; i++) seen.push((await h.api('POST', '/card-show/tickets/resend', { headers, json: { email: mail(), formToken: tokens.issueFormToken('leads', Date.now() - 5000) } })).status);
      expect([seen.slice(0, 100).filter((s) => s !== 202).length, seen[100]]).toEqual([0, 429]);
    }, 60_000);
  });
});
