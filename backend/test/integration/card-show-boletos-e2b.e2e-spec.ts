/**
 * card-show-boletos-e2b.e2e-spec.ts — §CARDSHOW-BOLETOS etapa E2b (parte 1): COBRAR. Avisos de Stripe, compra pagada, pago
 * tardío, reembolsos, disputas y trabajos de reloj (docs/API_CONTRACT_CARDSHOW_BOLETOS.md §1, §5, §6; CSB-6, 9, 10, 31, 35, 36,
 * 37, 52). Contra Postgres real y la aplicación ARMADA: los avisos entran firmados por `POST /webhooks/stripe`. Stripe: un doble en
 * memoria en lugar del SDK (⛔ sin red). Datos inventados.
 */
import { randomBytes, randomUUID } from 'crypto';
import Stripe from 'stripe';
import { E2EHarness } from './helpers/e2e-app';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { CardShowOrdersService } from '../../src/modules/card-show/eventos/card-show-orders.service';
import { CardShowBoletosService } from '../../src/modules/card-show/eventos/card-show-boletos.service';
import { CardShowPageService } from '../../src/modules/card-show/eventos/card-show-page.service';
import { CardShowSettlementService } from '../../src/modules/card-show/eventos/card-show-settlement.service';
import { CardShowOrderJobsService } from '../../src/modules/card-show/eventos/card-show-order-jobs.service';
import { CardShowStripePort } from '../../src/modules/card-show/card-show-stripe.port';
import { CardShowTokensService } from '../../src/modules/card-show/card-show-tokens.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { CreateCardShowOrderDto } from '../../src/modules/card-show/eventos/card-show-orders.dto';

const RUN = `csb3-${randomBytes(3).toString('hex')}`;
const DAY_MS = 86_400_000;
const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const near = Date.now() + 100 * DAY_MS;
const base = isoDay(near).slice(0, 4) === isoDay(near + 40 * DAY_MS).slice(0, 4) ? near : near + 40 * DAY_MS;
const FIRST = isoDay(base);
const SECOND = isoDay(base + DAY_MS);
const YEAR = Number(FIRST.slice(0, 4));

interface FakeIntent {
  id: string;
  status: string;
  amount: number;
  currency: string;
  metadata: Record<string, string>;
  declined: number;
}
interface FakeRefund {
  id: string;
  payment_intent: string;
  amount: number;
  status: string;
  metadata: Record<string, string>;
  created: number;
}

/** Doble del SDK: PaymentIntents, cargos rechazados y reembolsos, con las reglas de Stripe que aquí importan. */
class FakeStripe {
  intents = new Map<string, FakeIntent>();
  refundRows: FakeRefund[] = [];
  refundCreates: { params: Record<string, unknown>; key: string | undefined }[] = [];
  private byKey = new Map<string, FakeIntent>();
  private refundByKey = new Map<string, FakeRefund>();
  /** TODAS las llamadas a `refunds.create`, creen o no. */
  createCalls = 0;
  /** A las 24 h Stripe olvida la llave de idempotencia. */
  expireKeys(): void {
    this.refundByKey.clear();
  }
  noSecret = false;
  cancelDown = false;
  refundDown = false;
  /** Gancho: corre tras crear el PaymentIntent y antes de responder (la carrera con el vencimiento). */
  onCreate?: () => Promise<void>;
  /** La verificación de firma del webhook es la REAL del SDK (sin red). */
  webhooks = new Stripe('llave_inventada').webhooks;

  private view = (i: FakeIntent) => ({
    id: i.id,
    object: 'payment_intent',
    status: i.status,
    amount: i.amount,
    amount_received: i.status === 'succeeded' ? i.amount : 0,
    currency: i.currency,
    metadata: i.metadata,
    client_secret: this.noSecret ? null : `${i.id}_secret_test`,
    last_payment_error: i.declined ? { code: 'card_declined', decline_code: 'insufficient_funds' } : null,
  });

  seed(over: Partial<FakeIntent> = {}): FakeIntent {
    const i: FakeIntent = { id: `pi_cs_${randomUUID().replace(/-/g, '')}`, status: 'requires_payment_method', amount: 0, currency: 'mxn', metadata: {}, declined: 0, ...over };
    this.intents.set(i.id, i);
    return i;
  }
  get(id: string): FakeIntent {
    const i = this.intents.get(id);
    if (!i) throw Object.assign(new Error('No such payment_intent'), { type: 'StripeInvalidRequestError', code: 'resource_missing' });
    return i;
  }

  paymentIntents = {
    create: async (params: { amount: number; currency: string; metadata: Record<string, string> }, opts?: { idempotencyKey?: string }) => {
      const key = opts?.idempotencyKey;
      let i = key ? this.byKey.get(key) : undefined;
      if (!i) {
        i = this.seed({ amount: params.amount, currency: params.currency, metadata: params.metadata });
        if (key) this.byKey.set(key, i);
      }
      await this.onCreate?.();
      return this.view(i);
    },
    retrieve: async (id: string) => this.view(this.get(id)),
    cancel: async (id: string) => {
      if (this.cancelDown) throw Object.assign(new Error('boom'), { type: 'StripeConnectionError' });
      const i = this.get(id);
      if (i.status === 'succeeded' || i.status === 'processing' || i.status === 'canceled') {
        throw Object.assign(new Error('not cancelable'), { type: 'StripeInvalidRequestError', code: 'payment_intent_unexpected_state' });
      }
      i.status = 'canceled';
      return this.view(i);
    },
  };

  charges = {
    list: async (p: { payment_intent: string }) => ({ data: Array.from({ length: this.get(p.payment_intent).declined }, () => ({ status: 'failed' })), has_more: false }),
  };

  addRefund(pi: string, amount: number, over: Partial<FakeRefund> = {}): FakeRefund {
    const r: FakeRefund = { id: `re_${randomUUID().replace(/-/g, '')}`, payment_intent: pi, amount, status: 'succeeded', metadata: {}, created: Math.floor(Date.now() / 1000), ...over };
    this.refundRows.push(r);
    return r;
  }

  refunds = {
    list: async (p: { payment_intent: string }) => ({ data: this.refundRows.filter((r) => r.payment_intent === p.payment_intent), has_more: false }),
    create: async (params: { payment_intent: string; amount?: number; metadata: Record<string, string> }, opts?: { idempotencyKey?: string }) => {
      this.createCalls++;
      if (this.refundDown) throw Object.assign(new Error('boom'), { type: 'StripeConnectionError' });
      const same = opts?.idempotencyKey ? this.refundByKey.get(opts.idempotencyKey) : undefined;
      if (same) return same;
      const i = this.get(params.payment_intent);
      const left = i.amount - this.refundRows.filter((r) => r.payment_intent === i.id && r.status !== 'failed' && r.status !== 'canceled').reduce((a, r) => a + r.amount, 0);
      const amount = params.amount ?? left;
      if (left <= 0 || amount > left) throw Object.assign(new Error('already refunded'), { type: 'StripeInvalidRequestError', code: 'charge_already_refunded' });
      this.refundCreates.push({ params, key: opts?.idempotencyKey });
      const r = this.addRefund(i.id, amount, { metadata: params.metadata });
      if (opts?.idempotencyKey) this.refundByKey.set(opts.idempotencyKey, r);
      return r;
    },
  };
}

describe('§CARDSHOW-BOLETOS E2b — cobrar: avisos, pago tardío, reembolsos, disputas y relojes', () => {
  let h: E2EHarness;
  let orders: CardShowOrdersService;
  let boletos: CardShowBoletosService;
  let pages: CardShowPageService;
  let jobs: CardShowOrderJobsService;
  let tokens: CardShowTokensService;
  let payments: PaymentsService;
  let ivaRatePct: number;
  let stripe = new FakeStripe();
  const eventIds: string[] = [];
  let seq = 0;

  const mkEvent = async (over: Record<string, unknown> = {}, dates: string[] = [FIRST, SECOND]) => {
    const ev = await h.prisma.cardShowEvent.create({
      data: {
        slug: `${RUN}-${++seq}`,
        name: `Evento ${RUN}`,
        shortName: 'CSB',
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

  const person = (over: Record<string, unknown> = {}) => ({ firstName: 'Ana', lastName: 'Prueba', isMinor: false, ...over });
  const body = (over: Record<string, unknown>, now = Date.now()) => ({
    clientKey: randomUUID(),
    payer: { attendeeIndex: 0 },
    phone: '55 0000 0000',
    email: `${RUN}-${++seq}@csb.local`,
    consent: true,
    formToken: tokens.issueFormToken('leads', now - 5000),
    ...over,
  });
  const create = async (json: Record<string, unknown>) => (await orders.create(json as unknown as CreateCardShowOrderDto)).order;
  /** Compra de boletos ya creada (y su PaymentIntent). */
  const dayOrder = async (ev: Ev, n = 1, dayId = ev.days[0].id) => {
    const attendees = Array.from({ length: n }, (_, i) => person({ firstName: `Ana${i}`, dayIds: [dayId] }));
    const made = await create(body({ kind: 'day', eventId: ev.id, attendees, expectedTotalCents: 6000 * n }));
    return row(made.orderId);
  };
  const passOrder = async (ev: Ev, n = 1) => {
    const attendees = Array.from({ length: n }, (_, i) => person({ firstName: `Ana${i}` }));
    const made = await create(body({ kind: 'pass', eventId: ev.id, attendees, expectedTotalCents: 15000 * n, expectedOnCancel: 'share' }));
    return row(made.orderId);
  };

  const row = (id: string) => h.prisma.cardShowTicketOrder.findUniqueOrThrow({ where: { id }, include: { tickets: true, passes: true, refunds: { orderBy: [{ refundedAt: 'asc' }, { id: 'asc' }] } } });
  type Row = Awaited<ReturnType<typeof row>>;
  const piOf = (o: Row) => o.stripePaymentIntentId as string;
  const statuses = (o: Row) => [...new Set([...o.tickets, ...o.passes].map((t) => t.status))].sort();
  const overdue = (id: string) => h.prisma.cardShowTicketOrder.update({ where: { id }, data: { reservedUntil: new Date(Date.now() - 1000) } });

  const send = async (type: string, object: Record<string, unknown>, id?: string) => h.sendStripeWebhook({ ...(id ? { id } : {}), type, data: { object } });
  const piObject = (pi: FakeIntent) => ({
    id: pi.id,
    object: 'payment_intent',
    amount: pi.amount,
    amount_received: pi.status === 'succeeded' ? pi.amount : 0,
    currency: pi.currency,
    status: pi.status,
    metadata: pi.metadata,
    ...(pi.declined ? { last_payment_error: { code: 'card_declined', decline_code: 'insufficient_funds' } } : {}),
  });
  /** Stripe cobra y avisa. */
  const charge = async (o: Row, over: Partial<FakeIntent> = {}, eventId?: string) => {
    const pi = stripe.get(piOf(o));
    Object.assign(pi, { status: 'succeeded' }, over);
    return send('payment_intent.succeeded', piObject(pi), eventId);
  };
  /** Avisos SIN `metadata` (así llegan los reembolsos hechos a mano y las disputas). */
  const chargeRefunded = (o: Row) => send('charge.refunded', { id: `ch_${piOf(o)}`, object: 'charge', payment_intent: piOf(o), metadata: {} });
  const refundEvent = (type: string, r: FakeRefund) => send(type, { id: r.id, object: 'refund', payment_intent: r.payment_intent, status: r.status, amount: r.amount, metadata: r.metadata });
  const disputeEvent = (type: string, o: Row, id: string, status: string) =>
    send(`charge.dispute.${type}`, { id, object: 'dispute', payment_intent: piOf(o), status, amount: o.totalCents, created: Math.floor(Date.now() / 1000) });
  const pendingNotice = (r: Row['refunds'][number]) => r.noticeSentAt === null && r.noticeAttempts === 0 && r.noticeNextAttemptAt !== null;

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
    h.stripe.stripeFeeCentsToReturn = null;
  };

  beforeAll(async () => {
    h = await E2EHarness.create();
    Object.defineProperty(h.stripe, 'stripe', { configurable: true, get: () => stripe });
    orders = h.app.get(CardShowOrdersService);
    boletos = h.app.get(CardShowBoletosService);
    pages = h.app.get(CardShowPageService);
    jobs = h.app.get(CardShowOrderJobsService);
    tokens = h.app.get(CardShowTokensService);
    payments = h.app.get(PaymentsService);
    ivaRatePct = (await h.app.get(SettingsService).getIvaDials()).ivaRatePct;
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await wipe();
  });
  afterAll(async () => {
    await h.close();
  });

  describe('compra pagada (CSB-6, CSB-10)', () => {
    it('cobra y guarda lo congelado aunque el precio haya subido; boletos válidos, IVA, comisión, correo en cola y contacto', async () => {
      const ev = await mkEvent();
      const o = await dayOrder(ev, 2);
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { earlyPriceCents: 9000 } });
      h.stripe.stripeFeeCentsToReturn = 731;
      expect((await charge(o)).status).toBe(200);
      const paid = await row(o.id);
      expect([paid.status, paid.paymentMethod, paid.totalCents, paid.tickets.map((t) => t.entryPriceCents), statuses(paid)]).toEqual(['paid', 'card', 12000, [6000, 6000], ['valid']]);
      expect([paid.ivaCents, paid.stripeFeeCents]).toEqual([12000 - Math.round((12000 * 100) / (100 + ivaRatePct)), 731]);
      expect([paid.paidAt !== null, paid.mailNextAttemptAt !== null, paid.mailAttempts]).toEqual([true, true, 0]);
      const contact = await h.prisma.cardShowContact.findFirstOrThrow({ where: { email: paid.buyerEmail } });
      expect([contact.firstName, contact.id]).toEqual(['Ana0', paid.contactId]);
      const view = await orders.view(o.id, tokens.orderToken(o.id));
      expect([view.status, view.tickets.every((t) => typeof t.code === 'string')]).toEqual(['paid', true]);
    });

    it('pase a 15000: se cobra lo congelado', async () => {
      const ev = await mkEvent();
      await mkSeason();
      const o = await passOrder(ev);
      await h.prisma.cardShowPassSeason.update({ where: { year: YEAR }, data: { priceCents: 20000 } });
      await charge(o);
      const paid = await row(o.id);
      expect([paid.status, paid.totalCents, paid.passes.map((p) => [p.status, p.priceCents])]).toEqual(['paid', 15000, [['valid', 15000]]]);
    });

    it('tres entregas (dos con el mismo id) ⇒ un solo cambio', async () => {
      const ev = await mkEvent();
      const o = await dayOrder(ev);
      const id = `evt_${randomUUID()}`;
      await charge(o, {}, id);
      const first = await row(o.id);
      await h.prisma.cardShowTicketOrder.update({ where: { id: o.id }, data: { mailNextAttemptAt: null } });
      expect([(await charge(o, {}, id)).status, (await charge(o)).status]).toEqual([200, 200]);
      const after = await row(o.id);
      expect([after.status, after.paidAt, after.mailNextAttemptAt, after.refunds.length]).toEqual(['paid', first.paidAt, null, 0]);
      expect(await h.prisma.cardShowContact.count({ where: { email: o.buyerEmail } })).toBe(1);
    });

    it('el aviso nunca llega ⇒ la conciliación la paga; la comisión que faltaba se rellena después', async () => {
      const ev = await mkEvent();
      const o = await dayOrder(ev);
      stripe.get(piOf(o)).status = 'succeeded';
      await jobs.reconcile();
      expect([(await row(o.id)).status, (await row(o.id)).stripeFeeCents]).toEqual(['paid', null]);
      h.stripe.stripeFeeCentsToReturn = 512;
      await jobs.reconcile();
      expect((await row(o.id)).stripeFeeCents).toBe(512);
    });

    it.each([
      ['monto', { amount: 5999 }],
      ['moneda', { currency: 'usd' }],
    ])('%s distinto ⇒ reembolso entero, sin boletos, sin paidAt', async (_n, over) => {
      const ev = await mkEvent();
      const o = await dayOrder(ev);
      expect((await charge(o, over)).status).toBe(200);
      const r = await row(o.id);
      expect([r.status, r.paidAt, statuses(r)]).toEqual(['refunded', null, ['refunded']]);
      expect(r.refunds.map((x) => [x.source, x.amountCents, pendingNotice(x)])).toEqual([['auto', stripe.get(piOf(o)).amount, true]]);
      expect(stripe.refundCreates).toEqual([{ key: `re-cs-${o.id}`, params: { payment_intent: piOf(o), metadata: { kind: 'card_show', orderId: o.id, source: 'auto' } } }]);
      expect((await orders.view(o.id, tokens.orderToken(o.id))).tickets[0].code).toBeNull();
    });

    it('payment_failed guarda el motivo; al 5.º rechazo contado en Stripe se cancela el cobro y vence', async () => {
      const ev = await mkEvent();
      const o = await dayOrder(ev);
      const pi = stripe.get(piOf(o));
      pi.declined = 4;
      await send('payment_intent.payment_failed', piObject(pi));
      expect([(await row(o.id)).status, (await row(o.id)).failureReason, pi.status]).toEqual(['pending', 'insufficient_funds', 'requires_payment_method']);
      pi.declined = 5;
      await send('payment_intent.payment_failed', piObject(pi));
      const r = await row(o.id);
      expect([r.status, r.failureReason, statuses(r), pi.status]).toEqual(['expired', 'too_many_declines', ['expired'], 'canceled']);
    });

    it('canceled ⇒ expired; requires_action, processing y un tipo no nombrado ⇒ 200 y nada', async () => {
      const ev = await mkEvent();
      const o = await dayOrder(ev);
      const pi = stripe.get(piOf(o));
      for (const type of ['payment_intent.requires_action', 'payment_intent.processing', 'payment_intent.partially_funded', 'payment_intent.amount_capturable_updated']) {
        expect((await send(type, piObject(pi))).status).toBe(200);
      }
      expect((await row(o.id)).status).toBe('pending');
      pi.status = 'canceled';
      await send('payment_intent.canceled', piObject(pi));
      expect([(await row(o.id)).status, statuses(await row(o.id))]).toEqual(['expired', ['expired']]);
    });
  });

  describe('pago tardío (CSB-9, CSB-31, CSB-36)', () => {
    it('vencida por reloj y todavía `pending`, con lugar ⇒ se honra', async () => {
      const ev = await mkEvent({ entryCapacity: 1 });
      const o = await dayOrder(ev);
      await overdue(o.id);
      await charge(o);
      expect([(await row(o.id)).status, statuses(await row(o.id))]).toEqual(['paid', ['valid']]);
    });

    it('sin lugar ⇒ fila `auto`, sin paidAt, sin boletos, con el aviso pendiente y la comisión guardada', async () => {
      const ev = await mkEvent({ entryCapacity: 1 });
      const o = await dayOrder(ev);
      await overdue(o.id);
      const other = await dayOrder(ev);
      h.stripe.stripeFeeCentsToReturn = 400;
      expect((await charge(o)).status).toBe(200);
      const r = await row(o.id);
      expect([r.status, r.paidAt, r.stripeFeeCents, statuses(r), r.failureReason]).toEqual(['refunded', null, 400, ['refunded'], 'auto_refunded']);
      expect(r.refunds.map((x) => [x.source, x.amountCents, x.reversedAt, pendingNotice(x)])).toEqual([['auto', 6000, null, true]]);
      expect((await row(other.id)).status).toBe('pending');
      expect(stripe.refundCreates).toHaveLength(1);
    });

    it.each([
      ['el día ya cerró', async (ev: Ev) => h.prisma.cardShowEventDay.update({ where: { id: ev.days[0].id }, data: { date: new Date('2026-01-02T00:00:00Z') } })],
      ['el evento se canceló', async (ev: Ev) => h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { cancelledAt: new Date() } })],
      ['dejó de estar anunciado', async (ev: Ev) => h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { announceAt: null } })],
    ])('%s ⇒ devuelta', async (_n, breakIt) => {
      const ev = await mkEvent();
      const o = await dayOrder(ev);
      await overdue(o.id);
      await breakIt(ev);
      await charge(o);
      expect([(await row(o.id)).status, (await row(o.id)).paidAt]).toEqual(['refunded', null]);
    });

    it('apagar el interruptor no quita el pago tardío', async () => {
      const ev = await mkEvent();
      const o = await dayOrder(ev);
      await overdue(o.id);
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { onlineSalesEnabled: false } });
      await charge(o);
      expect((await row(o.id)).status).toBe('paid');
    });

    it('pase: vencido sin lugar ⇒ devuelto; con la venta cerrada ⇒ devuelto; con lugar ⇒ pagado', async () => {
      const ev = await mkEvent();
      await mkSeason({ capacity: 1 });
      const late = await passOrder(ev);
      await overdue(late.id);
      const winner = await passOrder(ev);
      await charge(late);
      expect([(await row(late.id)).status, statuses(await row(late.id))]).toEqual(['refunded', ['refunded']]);
      await overdue(winner.id);
      await charge(winner);
      expect((await row(winner.id)).status).toBe('paid');

      await h.prisma.cardShowPassSeason.update({ where: { year: YEAR }, data: { capacity: 5 } });
      const closed = await passOrder(ev);
      await overdue(closed.id);
      await h.prisma.cardShowPassSeason.update({ where: { year: YEAR }, data: { salesLastDay: new Date('2026-01-02T00:00:00Z') } });
      await charge(closed);
      expect((await row(closed.id)).status).toBe('refunded');
    });

    it('si Stripe no deja devolver, el aviso falla, nadie la honra después y el trabajo la devuelve', async () => {
      const ev = await mkEvent({ entryCapacity: 1 });
      const o = await dayOrder(ev);
      await overdue(o.id);
      const other = await dayOrder(ev);
      stripe.refundDown = true;
      const id = `evt_${randomUUID()}`;
      expect((await charge(o, {}, id)).status).toBeGreaterThanOrEqual(500);
      // Se libera el lugar: la decisión ya está tomada y no cambia.
      await h.prisma.cardShowTicket.updateMany({ where: { orderId: other.id }, data: { status: 'expired' } });
      expect((await charge(o, {}, id)).status).toBeGreaterThanOrEqual(500);
      expect([(await row(o.id)).status, (await row(o.id)).paidAt]).toEqual(['expired', null]);
      stripe.refundDown = false;
      await jobs.expireOrders();
      const r = await row(o.id);
      expect([r.status, r.paidAt, r.refunds.map((x) => x.source)]).toEqual(['refunded', null, ['auto']]);
      await jobs.expireOrders();
      expect(stripe.refundCreates).toHaveLength(1);
    });

    it('CSB-52: no honrado, dos devoluciones a la vez ⇒ 1 reembolso; otra a las 25 h ⇒ 0 `refunds.create`', async () => {
      const ev = await mkEvent();
      const o = await dayOrder(ev);
      stripe.get(piOf(o)).status = 'succeeded';
      // La decisión queda escrita y la primera devolución no sale (Stripe caído).
      await h.prisma.cardShowTicketOrder.update({ where: { id: o.id }, data: { status: 'expired', failureReason: 'auto_refund_pending' } });
      const settlement = h.app.get(CardShowSettlementService);
      await Promise.all([settlement.autoRefund(o.id), settlement.autoRefund(o.id)]);
      expect([stripe.refundRows.length, stripe.refundCreates.length]).toEqual([1, 1]);
      expect((await row(o.id)).refunds.map((x) => [x.source, x.amountCents])).toEqual([['auto', 6000]]);

      // El proceso murió tras crear en Stripe y antes de anotarlo; 25 h después la llave ya caducó.
      await h.prisma.cardShowRefund.deleteMany({ where: { orderId: o.id } });
      await h.prisma.cardShowTicketOrder.update({ where: { id: o.id }, data: { status: 'expired', failureReason: 'auto_refund_pending' } });
      stripe.expireKeys();
      const before = stripe.createCalls;
      await jobs.expireOrders(Date.now() + 25 * 3600_000);
      expect(stripe.createCalls - before).toBe(0);
      const r = await row(o.id);
      expect([r.status, r.failureReason, r.refunds.map((x) => x.source), stripe.refundRows.length]).toEqual(['refunded', 'auto_refunded', ['auto'], 1]);
    });

    it('CSB-52: cobro sin compra, dos avisos a la vez ⇒ 1 reembolso; otro a las 25 h ⇒ 0 `refunds.create`', async () => {
      const orderId = randomUUID();
      const pi = stripe.seed({ status: 'succeeded', amount: 6000, metadata: { kind: 'card_show', orderId } });
      await Promise.all([send('payment_intent.succeeded', piObject(pi)), send('payment_intent.succeeded', piObject(pi))]);
      expect(stripe.refundRows).toHaveLength(1);
      stripe.expireKeys();
      const before = stripe.createCalls;
      expect((await send('payment_intent.succeeded', piObject(pi))).status).toBe(200);
      expect([stripe.createCalls - before, stripe.refundRows.length]).toEqual([0, 1]);
    });

    it('CSB-36: último lugar, el cobro tardío a la par de otra compra ⇒ nunca los dos (8 rondas)', async () => {
      const outcomes: string[] = [];
      for (let round = 0; round < 8; round++) {
        const ev = await mkEvent({ entryCapacity: 1 });
        const o = await dayOrder(ev);
        await overdue(o.id);
        const rival = body({ kind: 'day', eventId: ev.id, attendees: [person({ dayIds: [ev.days[0].id] })], expectedTotalCents: 6000 });
        const pay = () => charge(o);
        const buy = () => create(rival).then(() => 'bought', (e: { code?: string }) => e.code ?? String(e));
        // Alterna quién sale primero, con y sin ventaja, para que las dos órdenes ocurran.
        const slow = <T>(fn: () => Promise<T>, ms: number) => new Promise<void>((r) => setTimeout(r, ms)).then(fn);
        const [paid, bought] = await Promise.all([slow(pay, 0), slow(buy, round % 2 ? 40 : 0)]);
        expect(paid.status).toBe(200);
        const late = await row(o.id);
        const taken = await h.prisma.cardShowTicket.count({ where: { eventId: ev.id, OR: [{ status: 'valid' }, { status: 'reserved', order: { reservedUntil: { gt: new Date() } } }] } });
        expect(taken).toBe(1);
        expect([late.status, bought]).toEqual(late.status === 'paid' ? ['paid', 'CS_SOLD_OUT'] : ['refunded', 'bought']);
        outcomes.push(late.status);
      }
      process.stdout.write(`CSB-36 rondas: ${outcomes.join(',')}\n`);
    });
  });

  describe('reembolsos (CSB-35, CSB-37)', () => {
    const paidOrder = async (n = 2) => {
      const ev = await mkEvent();
      const o = await dayOrder(ev, n);
      await charge(o);
      return row(o.id);
    };

    it('a mano y parcial: fila `manual`, alerta pendiente y los boletos siguen valiendo; el total los anula; no se duplica', async () => {
      const o = await paidOrder();
      stripe.addRefund(piOf(o), 6000);
      await chargeRefunded(o);
      await chargeRefunded(o);
      let r = await row(o.id);
      expect([r.status, statuses(r), r.refunds.map((x) => [x.source, x.amountCents, pendingNotice(x)])]).toEqual(['paid', ['valid'], [['manual', 6000, true]]]);
      const second = stripe.addRefund(piOf(o), 6000, { created: Math.floor(Date.now() / 1000) + 5 });
      await refundEvent('refund.created', second);
      r = await row(o.id);
      expect([r.status, statuses(r), r.refundId, r.refunds.length, r.refundedAt !== null]).toEqual(['refunded', ['refunded'], second.id, 2, true]);
    });

    it('uno `failed` no cuenta; uno que falla después revierte, vuelve a `paid` y alerta otra vez con el monto', async () => {
      const o = await paidOrder();
      const bad = stripe.addRefund(piOf(o), 12000, { status: 'failed' });
      await refundEvent('refund.failed', bad);
      let r = await row(o.id);
      expect([r.status, r.refunds.map((x) => [x.amountCents, x.reversedAt !== null, pendingNotice(x)])]).toEqual(['paid', [[12000, true, true]]]);

      const late = stripe.addRefund(piOf(o), 12000, { status: 'pending', created: Math.floor(Date.now() / 1000) + 5 });
      await refundEvent('refund.created', late);
      expect((await row(o.id)).status).toBe('refunded');
      await h.prisma.cardShowRefund.updateMany({ where: { stripeRefundId: late.id }, data: { noticeSentAt: new Date(), noticeNextAttemptAt: null } });
      late.status = 'canceled';
      await refundEvent('charge.refund.updated', late);
      r = await row(o.id);
      expect([r.status, statuses(r), r.refundedAt, r.refundId]).toEqual(['paid', ['valid'], null, null]);
      expect(pendingNotice(r.refunds.find((x) => x.stripeRefundId === late.id)!)).toBe(true);
    });

    it('uno del sistema (con su metadata) no queda `manual`', async () => {
      const o = await paidOrder();
      const r = stripe.addRefund(piOf(o), 6000, { metadata: { kind: 'card_show', orderId: o.id, source: 'cancel' } });
      await refundEvent('refund.updated', r);
      expect((await row(o.id)).refunds.map((x) => x.source)).toEqual(['cancel']);
    });

    it('a mano en una compra de un solo pase ⇒ la fila lleva el pase', async () => {
      const ev = await mkEvent();
      await mkSeason();
      const o = await passOrder(ev);
      await charge(o);
      stripe.addRefund(piOf(o), 1000);
      await chargeRefunded(o);
      expect((await row(o.id)).refunds.map((x) => [x.source, x.passId])).toEqual([['manual', o.passes[0].id]]);
    });

    it('el reembolso llega ANTES que el cobro ⇒ mismas cifras', async () => {
      const ev = await mkEvent();
      const a = await dayOrder(ev, 2);
      const b = await dayOrder(ev, 2);
      h.stripe.stripeFeeCentsToReturn = 700;
      // En orden.
      await charge(a);
      stripe.addRefund(piOf(a), 12000);
      await chargeRefunded(a);
      // Al revés.
      stripe.get(piOf(b)).status = 'succeeded';
      stripe.addRefund(piOf(b), 12000);
      await chargeRefunded(b);
      await charge(b);
      const figures = async (id: string) => {
        const r = await row(id);
        return [r.status, r.paidAt !== null, r.ivaCents, r.stripeFeeCents, statuses(r), r.refunds.map((x) => [x.source, x.amountCents, x.reversedAt])];
      };
      expect(await figures(b.id)).toEqual(await figures(a.id));
      expect((await row(b.id)).refunds).toHaveLength(1);
    });

    it('CSB-35: reembolso y disputa sin metadata actúan en el Card Show y no en la tienda; los de la tienda no cambian', async () => {
      const spies = (['onChargeRefunded', 'onRefundUpdated', 'onChargeDispute', 'onChargeDisputeClosed', 'onPaymentSucceeded'] as const).map((m) => jest.spyOn(payments as any, m));
      const calls = () => spies.map((s) => s.mock.calls.length);
      const o = await paidOrder();
      const r = stripe.addRefund(piOf(o), 1000);
      expect((await chargeRefunded(o)).status).toBe(200);
      await refundEvent('refund.updated', r);
      await disputeEvent('created', o, 'dp_solo_cs', 'needs_response');
      await disputeEvent('closed', o, 'dp_solo_cs', 'won');
      expect([(await row(o.id)).status, (await row(o.id)).refunds.length, calls()]).toEqual(['paid', 2, [0, 0, 0, 0, 0]]);

      const store = `pi_tienda_${randomUUID()}`;
      await send('charge.refunded', { id: 'ch_tienda', object: 'charge', payment_intent: store, amount: 100, amount_refunded: 100, metadata: {} });
      await send('charge.dispute.created', { id: 'dp_tienda', object: 'dispute', payment_intent: store, status: 'needs_response', amount: 100, metadata: {} });
      await send('payment_intent.succeeded', { id: store, object: 'payment_intent', amount: 100, amount_received: 100, currency: 'mxn', metadata: {} });
      expect(calls()).toEqual([1, 0, 1, 0, 1]);
      expect(stripe.refundCreates).toHaveLength(0);
    });

    it('sin manejador conectado, un aviso `card_show` falla (Stripe reintenta) y uno de la tienda no', async () => {
      const port = h.app.get(CardShowStripePort);
      const handler = port.target!;
      const ev = await mkEvent();
      const o = await dayOrder(ev);
      port.connect(undefined as never);
      try {
        const id = `evt_${randomUUID()}`;
        expect((await charge(o, {}, id)).status).toBeGreaterThanOrEqual(500);
        expect(await h.prisma.processedStripeEvent.findUnique({ where: { id } })).toBeNull();
        expect((await send('payment_intent.processing', { id: 'pi_tienda', object: 'payment_intent', metadata: {} })).status).toBe(200);
      } finally {
        port.connect(handler);
      }
    });
  });

  describe('disputas', () => {
    const paid = async () => {
      const ev = await mkEvent();
      const o = await dayOrder(ev);
      await charge(o);
      return row(o.id);
    };
    const view = async (id: string) => {
      const r = await row(id);
      return [r.status, statuses(r), r.refunds.map((x) => [x.source, x.reversedAt !== null])];
    };

    it('abierta ⇒ `disputed` sin validez; ganada ⇒ vuelven; un `created` atrasado no la reabre', async () => {
      const o = await paid();
      await disputeEvent('created', o, 'dp_1', 'needs_response');
      expect(await view(o.id)).toEqual(['disputed', ['cancelled'], [['dispute', false]]]);
      expect(pendingNotice((await row(o.id)).refunds[0])).toBe(true);
      await disputeEvent('closed', o, 'dp_1', 'won');
      await disputeEvent('created', o, 'dp_1', 'needs_response');
      expect(await view(o.id)).toEqual(['paid', ['valid'], [['dispute', true]]]);
    });

    it('perdida ⇒ queda; fondos repuestos ⇒ como ganada', async () => {
      const o = await paid();
      await disputeEvent('created', o, 'dp_2', 'needs_response');
      await disputeEvent('closed', o, 'dp_2', 'lost');
      expect(await view(o.id)).toEqual(['disputed', ['cancelled'], [['dispute', false]]]);
      await send('charge.dispute.funds_reinstated', { id: 'dp_2', object: 'dispute', payment_intent: piOf(o), status: 'needs_response', amount: o.totalCents });
      expect(await view(o.id)).toEqual(['paid', ['valid'], [['dispute', true]]]);
    });

    it('consulta (`warning_*`) ⇒ solo la alerta; si termina perdida, cuenta', async () => {
      const o = await paid();
      await disputeEvent('created', o, 'dp_3', 'warning_needs_response');
      expect(await view(o.id)).toEqual(['paid', ['valid'], [['dispute', true]]]);
      expect(pendingNotice((await row(o.id)).refunds[0])).toBe(true);
      await disputeEvent('closed', o, 'dp_3', 'lost');
      expect(await view(o.id)).toEqual(['disputed', ['cancelled'], [['dispute', false]]]);
    });

    it('la disputa llega antes que el cobro ⇒ primero se registra el cobro', async () => {
      const ev = await mkEvent();
      const o = await dayOrder(ev);
      stripe.get(piOf(o)).status = 'succeeded';
      await disputeEvent('created', o, 'dp_4', 'needs_response');
      const r = await row(o.id);
      expect([r.status, r.paidAt !== null, statuses(r)]).toEqual(['disputed', true, ['cancelled']]);
    });
  });

  describe('cobro `card_show` sin compra', () => {
    it('`succeeded` ⇒ se devuelve entero una vez, con alerta en bitácora; lo demás solo registro', async () => {
      const orderId = randomUUID();
      const pi = stripe.seed({ status: 'succeeded', amount: 6000, metadata: { kind: 'card_show', orderId } });
      expect((await send('payment_intent.succeeded', piObject(pi))).status).toBe(200);
      expect((await send('payment_intent.succeeded', piObject(pi))).status).toBe(200);
      expect(stripe.refundCreates).toEqual([{ key: `re-cs-${orderId}`, params: { payment_intent: pi.id, metadata: { kind: 'card_show', orderId, source: 'auto' } } }]);
      expect((await send('charge.refunded', { id: 'ch_x', object: 'charge', payment_intent: pi.id, metadata: { kind: 'card_show', orderId } })).status).toBe(200);
      const log = await h.prisma.auditLog.findMany({ where: { action: 'card_show.payment_without_order', entityId: orderId } });
      expect(log.map((x) => x.after)).toEqual([{ paymentIntentId: pi.id, refundedCents: 6000, currency: 'mxn' }]);
    });
  });

  describe('trabajos de reloj', () => {
    it('vencida con cobro pagable ⇒ se cancela en Stripe y SOLO entonces `expired`; una vigente no se toca', async () => {
      const ev = await mkEvent({ entryCapacity: 9 });
      const o = await dayOrder(ev);
      const live = await dayOrder(ev);
      await overdue(o.id);
      await jobs.expireOrders();
      const r = await row(o.id);
      expect([r.status, statuses(r), stripe.get(piOf(o)).status]).toEqual(['expired', ['expired'], 'canceled']);
      expect([(await row(live.id)).status, stripe.get(piOf(live)).status]).toEqual(['pending', 'requires_payment_method']);
    });

    it('si la cancelación falla sigue `pending` y se reintenta; `processing` espera; `succeeded` es pago tardío', async () => {
      const ev = await mkEvent({ entryCapacity: 9 });
      const stuck = await dayOrder(ev);
      const processing = await dayOrder(ev);
      const charged = await dayOrder(ev);
      for (const o of [stuck, processing, charged]) await overdue(o.id);
      stripe.get(piOf(processing)).status = 'processing';
      stripe.get(piOf(charged)).status = 'succeeded';
      stripe.cancelDown = true;
      await jobs.expireOrders();
      expect([(await row(stuck.id)).status, (await row(processing.id)).status, (await row(charged.id)).status]).toEqual(['pending', 'pending', 'paid']);
      stripe.cancelDown = false;
      await jobs.expireOrders();
      expect([(await row(stuck.id)).status, (await row(processing.id)).status]).toEqual(['expired', 'pending']);
    });

    it('sin PaymentIntent ⇒ `expired`; sin cupo vence a los 60 min, no antes', async () => {
      const ev = await mkEvent();
      const o = await dayOrder(ev);
      await h.prisma.cardShowTicketOrder.update({ where: { id: o.id }, data: { stripePaymentIntentId: null } });
      await jobs.expireOrders(o.createdAt.getTime() + 59 * 60_000);
      expect((await row(o.id)).status).toBe('pending');
      await jobs.expireOrders(o.createdAt.getTime() + 60 * 60_000);
      expect([(await row(o.id)).status, statuses(await row(o.id))]).toEqual(['expired', ['expired']]);
    });

    it('la compra vence mientras Stripe responde ⇒ no queda un cobro pagable ni se entrega `clientSecret`', async () => {
      const ev = await mkEvent({ entryCapacity: 9 });
      let pi = '';
      stripe.onCreate = async () => {
        stripe.onCreate = undefined;
        await jobs.expireOrders(Date.now() + 16 * 60_000);
        pi = [...stripe.intents.keys()][0];
      };
      const made = await create(body({ kind: 'day', eventId: ev.id, attendees: [person({ dayIds: [ev.days[0].id] })], expectedTotalCents: 6000 }));
      const r = await row(made.orderId);
      expect([r.status, r.stripePaymentIntentId, made.clientSecret, stripe.get(pi).status]).toEqual(['expired', null, null, 'canceled']);
    });
  });

  describe('ajustes del contrato', () => {
    it('`clientSecret` nunca vacío (503 y el mismo clientKey reintenta); `null` solo con la compra cerrada sin cobro', async () => {
      const ev = await mkEvent();
      const json = body({ kind: 'day', eventId: ev.id, attendees: [person({ dayIds: [ev.days[0].id] })], expectedTotalCents: 6000 });
      stripe.noSecret = true;
      const failed = await h.api<{ error: { code: string } }>('POST', '/card-show/orders', { json, headers: { 'x-forwarded-for': '10.9.9.9' } });
      expect([failed.status, failed.body.error?.code]).toEqual([503, 'PAYMENT_PROVIDER_UNAVAILABLE']);
      await expect(create(json)).rejects.toMatchObject({ code: 'PAYMENT_PROVIDER_UNAVAILABLE' });
      stripe.noSecret = false;
      const made = await create(json);
      expect(made.clientSecret).toBe(`${piOf(await row(made.orderId))}_secret_test`);
      await charge(await row(made.orderId));
      expect((await create(json)).clientSecret).toBe(made.clientSecret);
      await h.prisma.cardShowTicketOrder.update({ where: { id: made.orderId }, data: { status: 'expired', paidAt: null } });
      expect((await create(json)).clientSecret).toBeNull();
    });

    it('`offer` y `page` mandan `pass.shareCents` = ⌊precio / entradas⌋, la misma del panel', async () => {
      await mkEvent();
      await mkSeason();
      expect((await boletos.offer()).pass?.shareCents).toBe(5000);
      await h.prisma.cardShowPassSeason.update({ where: { year: YEAR }, data: { priceCents: 16000 } });
      expect([(await boletos.offer()).pass?.shareCents, (await boletos.getSeason(String(YEAR))).shareCents]).toEqual([5333, 5333]);
    });

    it('`page` lleva `entry.reason` solo con `onSale=false`', async () => {
      const ev = await mkEvent();
      const entry = async () => {
        const view = (await (pages as unknown as { eventView: (e: unknown, now: number) => Promise<Record<string, unknown>> }).eventView(
          await h.prisma.cardShowEvent.findUniqueOrThrow({ where: { id: ev.id }, include: { days: { orderBy: { date: 'asc' } } } }),
          Date.now(),
        )) as { onSale: boolean; entry: Record<string, unknown> };
        return [view.onSale, 'reason' in view.entry, view.entry.reason];
      };
      expect(await entry()).toEqual([true, false, undefined]);
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { onlineSalesEnabled: false } });
      expect(await entry()).toEqual([false, true, 'switchOff']);
    });
  });
});
