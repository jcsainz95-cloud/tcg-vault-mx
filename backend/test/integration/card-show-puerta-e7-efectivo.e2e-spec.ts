/**
 * card-show-puerta-e7-efectivo.e2e-spec.ts — §CARDSHOW-PUERTA E7 «efectivo y corte» (docs/API_CONTRACT_CARDSHOW_PUERTA.md §3 y
 * §3.1; criterios CSB-86, CSB-87 y CSB-88) contra Postgres real. Reloj inyectado (fechas de 2033). Stripe: el doble local.
 * Datos inventados.
 */
import { randomBytes, randomUUID } from 'crypto';
import { FakeStripe } from './helpers/card-show-fake-stripe';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { CardShowOrdersService } from '../../src/modules/card-show/eventos/card-show-orders.service';
import { CardShowDoorService } from '../../src/modules/card-show/eventos/card-show-door.service';
import { CardShowGateService } from '../../src/modules/card-show/eventos/card-show-gate.service';
import { CardShowSettlementService } from '../../src/modules/card-show/eventos/card-show-settlement.service';
import { CardShowOrderJobsService } from '../../src/modules/card-show/eventos/card-show-order-jobs.service';
import { CardShowMostradorService } from '../../src/modules/card-show/card-show-mostrador.service';
import { CardShowMailService } from '../../src/modules/card-show/card-show-mail.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { CreateCardShowDoorOrderDto } from '../../src/modules/card-show/eventos/card-show-door.dto';
import { todayInTz } from '../../src/modules/card-show/eventos/event-time.util';
import { MOSTRADOR_CONFIG_KEY } from '../../src/modules/card-show/card-show.constants';
import { taxBaseCentsOf } from '../../src/common/money';

jest.setTimeout(180_000);

const RUN = `e7c${randomBytes(3).toString('hex')}`;
const mx = (day: string, hhmm: string): number => Date.parse(`${day}T${hhmm}:00-06:00`);
const MIN = 60_000;
const SAT = '2033-04-16';
const SUN = '2033-04-17';
const NOON = mx(SAT, '12:00');
const H = 'x-mostrador-token';

describe('§CARDSHOW-PUERTA E7 — efectivo y corte de caja', () => {
  let h: E2EHarness;
  let orders: CardShowOrdersService;
  let door: CardShowDoorService;
  let gate: CardShowGateService;
  let settlement: CardShowSettlementService;
  let jobs: CardShowOrderJobsService;
  let link: CardShowMostradorService;
  let mail: CardShowMailService;
  let adminId: string;
  let ivaRatePct: number;
  let stripe = new FakeStripe();
  const eventIds: string[] = [];
  let seq = 0;

  const mkEvent = async (over: Record<string, unknown> = {}, dates: string[] = [SAT, SUN], hours: [string, string] = ['10:00', '18:00']) => {
    const ev = await h.prisma.cardShowEvent.create({
      data: {
        slug: `${RUN}-${++seq}`,
        name: `Evento ${RUN}-${seq}`,
        shortName: 'E7C',
        venueName: 'Sede de prueba',
        entryPriceCents: 10000,
        announceAt: new Date('2026-01-01T00:00:00Z'),
        ...over,
        days: { create: dates.map((d) => ({ date: new Date(`${d}T00:00:00Z`), opensAt: hours[0], closesAt: hours[1] })) },
      },
      include: { days: { orderBy: { date: 'asc' } } },
    });
    eventIds.push(ev.id);
    return ev;
  };

  const body = (n = 1) => ({
    clientKey: randomUUID(),
    attendees: Array.from({ length: n }, (_, i) => ({ firstName: `Ana${'abcdefghij'[i]}`, lastName: 'Lopez Prueba', isMinor: false })),
    payer: { attendeeIndex: 0 },
    phone: '55 0000 0000',
    email: `${RUN}-${++seq}@e7.invalid`,
    expectedTotalCents: 10000 * n,
    consent: true,
  });
  const sold = async (n = 1, now = NOON) => (await orders.createDoor(body(n) as unknown as CreateCardShowDoorOrderDto, now)).order;
  const cashSale = async (n = 1, now = NOON) => {
    const o = await sold(n, now);
    await door.cash(o.orderId, undefined, now);
    return o;
  };
  const row = (id: string) =>
    h.prisma.cardShowTicketOrder.findUniqueOrThrow({ where: { id }, include: { tickets: { include: { arrivals: true } }, refunds: true } });
  const code = (p: Promise<unknown>) =>
    p.then(
      () => 'ok',
      (e: { code?: string; getStatus?: () => number; details?: Record<string, unknown> }) =>
        `${e.getStatus?.()} ${e.code} ${JSON.stringify(e.details && Object.keys(e.details).length ? e.details : null)}`,
    );
  const intents = () => [...stripe.intents.values()].map((i) => i.status);
  const audits = (orderId: string) => h.prisma.auditLog.findMany({ where: { action: 'card_show.cash_sale', entityId: orderId } });
  /** §11.3: cierra sobre la cifra que ve la pantalla; si cambió entre verla y cerrar, se relee y se vuelve a tocar. */
  const cut = async (dayId: string, countedCents: number, over: Record<string, unknown> = {}, now = NOON) => {
    for (;;) {
      const seenExpectedCents = (await door.cut(now)).days.find((d) => d.dayId === dayId)?.expectedCents ?? 0;
      try {
        return await door.closeCut({ dayId, seenExpectedCents, countedCents, closedByName: 'Cajera Inventada', clientKey: randomUUID(), ...over } as never, now);
      } catch (e) {
        if ((e as { code?: string }).code !== 'CS_CUT_EXPECTED_CHANGED') throw e;
      }
    }
  };

  const wipe = async () => {
    const p = h.prisma;
    const where = { order: { eventId: { in: eventIds } } };
    await p.cardShowRefund.deleteMany({ where });
    await p.cardShowTicket.deleteMany({ where });
    await p.cardShowTicketOrder.deleteMany({ where: { eventId: { in: eventIds } } });
    await p.cardShowCashCut.deleteMany({ where: { eventId: { in: eventIds } } });
    await p.cardShowEvent.deleteMany({ where: { id: { in: eventIds } } });
    await p.cardShowContact.deleteMany({ where: { email: { startsWith: RUN } } });
    eventIds.length = 0;
    stripe = new FakeStripe();
  };

  beforeAll(async () => {
    h = await E2EHarness.create();
    Object.defineProperty(h.stripe, 'stripe', { configurable: true, get: () => stripe });
    orders = h.app.get(CardShowOrdersService);
    door = h.app.get(CardShowDoorService);
    gate = h.app.get(CardShowGateService);
    settlement = h.app.get(CardShowSettlementService);
    jobs = h.app.get(CardShowOrderJobsService);
    link = h.app.get(CardShowMostradorService);
    mail = h.app.get(CardShowMailService);
    ivaRatePct = (await h.app.get(SettingsService).getIvaDials()).ivaRatePct;
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await wipe();
  });
  afterAll(async () => {
    await h.prisma.configSetting.deleteMany({ where: { key: MOSTRADOR_CONFIG_KEY } });
    await h.close();
  });

  describe('cobrar en efectivo (CSB-86)', () => {
    it('sin PaymentIntent y con Stripe caído ⇒ `paid` en efectivo: IVA congelado, comisión 0, llegada, correo y auditoría sin datos', async () => {
      await mkEvent();
      const o = await sold(2);
      const boom = () => Promise.reject(new Error('Stripe caído'));
      stripe.paymentIntents = { create: boom, retrieve: boom, cancel: boom } as never;
      expect(await door.cash(o.orderId, 'Caja 1', NOON + MIN)).toEqual({ number: o.number, status: 'paid', totalCents: 20000 });
      const paid = await row(o.orderId);
      expect(paid).toMatchObject({
        status: 'paid',
        paymentMethod: 'cash',
        stripePaymentIntentId: null,
        stripeFeeCents: 0,
        ivaCents: 20000 - taxBaseCentsOf(20000, ivaRatePct),
        deviceLabel: 'Caja 1',
        mailAttempts: 0,
      });
      expect(paid.paidAt?.getTime()).toBe(NOON + MIN);
      expect(paid.mailNextAttemptAt).not.toBeNull();
      expect(paid.tickets.map((t) => [t.status, t.arrivals.length])).toEqual([['valid', 1], ['valid', 1]]);
      const log = await audits(o.orderId);
      expect(log).toHaveLength(1);
      expect(JSON.stringify(log[0])).not.toMatch(/Lopez|invalid|5500000000/);
      // Repetido ⇒ 200 y no cobra ni anota dos veces.
      expect(await door.cash(o.orderId, undefined, NOON + 2 * MIN)).toEqual({ number: o.number, status: 'paid', totalCents: 20000 });
      expect(await audits(o.orderId)).toHaveLength(1);
      expect((await row(o.orderId)).paidAt?.getTime()).toBe(NOON + MIN);
    });

    it('con QR ya generado: PRIMERO se cancela el cobro y después queda pagada', async () => {
      await mkEvent();
      const o = await sold(1);
      await door.pay(o.orderId, o.accessToken, NOON);
      const pi = (await row(o.orderId)).stripePaymentIntentId as string;
      let statusAtCancel = '';
      const real = stripe.paymentIntents.cancel;
      stripe.paymentIntents.cancel = async (id: string) => {
        statusAtCancel = (await row(o.orderId)).status;
        return real(id);
      };
      await door.cash(o.orderId, undefined, NOON);
      expect(statusAtCancel).toBe('pending');
      expect(stripe.get(pi).status).toBe('canceled');
      expect((await row(o.orderId)).paymentMethod).toBe('cash');
    });

    it('si el cobro no se puede cancelar (ya cobrado, en proceso o Stripe caído) ⇒ `409 CS_PAYMENT_IN_PROGRESS`, sin `paid`', async () => {
      await mkEvent();
      for (const state of ['succeeded', 'processing', 'down']) {
        const o = await sold(1);
        await door.pay(o.orderId, o.accessToken, NOON);
        const pi = stripe.get((await row(o.orderId)).stripePaymentIntentId as string);
        if (state === 'down') stripe.cancelDown = true;
        else pi.status = state;
        expect(await code(door.cash(o.orderId, undefined, NOON))).toBe('409 CS_PAYMENT_IN_PROGRESS null');
        expect((await row(o.orderId)).status).toBe('pending');
        expect(await audits(o.orderId)).toHaveLength(0);
        stripe.cancelDown = false;
      }
    });

    it('si aparece otro PaymentIntent mientras se cancelaba, se cancela también antes de cobrar', async () => {
      await mkEvent();
      const o = await sold(1);
      await door.pay(o.orderId, o.accessToken, NOON);
      const second = stripe.seed({ amount: 10000 });
      const real = stripe.paymentIntents.cancel;
      stripe.paymentIntents.cancel = async (id: string) => {
        stripe.paymentIntents.cancel = real;
        const out = await real(id);
        await h.prisma.cardShowTicketOrder.update({ where: { id: o.orderId }, data: { stripePaymentIntentId: second.id } });
        return out;
      };
      await door.cash(o.orderId, undefined, NOON);
      expect(intents()).toEqual(['canceled', 'canceled']);
      expect((await row(o.orderId)).status).toBe('paid');
    });

    it('el aviso de cancelación que llega A MEDIO cobro no vence la compra', async () => {
      await mkEvent();
      const o = await sold(1);
      await door.pay(o.orderId, o.accessToken, NOON);
      const real = stripe.paymentIntents.cancel;
      stripe.paymentIntents.cancel = async (id: string) => {
        const out = await real(id);
        await h.sendStripeWebhook({ type: 'payment_intent.canceled', data: { object: { id, object: 'payment_intent', metadata: { kind: 'card_show', orderId: o.orderId } } } });
        return out;
      };
      // El aviso lee el reloj real (antes de 2033): la compra sigue viva.
      expect(await code(door.cash(o.orderId, undefined, NOON))).toBe('ok');
      expect((await row(o.orderId)).status).toBe('paid');
    });

    it('`pay` y `cash` a la par, 24 corridas ⇒ nunca dos cobros: con efectivo, todo cobro de esa compra queda cancelado', async () => {
      await mkEvent();
      const seen = { cashPaid: 0, secretThenCanceled: 0, payClosed: 0 };
      const N = 24;
      for (let i = 0; i < N; i++) {
        const o = await sold(1);
        stripe.onCreate = () => new Promise<void>((r) => setTimeout(r, i % 6));
        const [pay, cash] = await Promise.allSettled([
          door.pay(o.orderId, o.accessToken, NOON),
          new Promise((r) => setTimeout(r, (i * 7) % 11)).then(() => door.cash(o.orderId, undefined, NOON)),
        ]);
        expect(cash.status).toBe('fulfilled');
        const mine = [...stripe.intents.values()].filter((x) => x.metadata.orderId === o.orderId);
        expect(mine.length).toBeLessThanOrEqual(1);
        expect(mine.map((x) => x.status)).toEqual(mine.map(() => 'canceled'));
        expect((await row(o.orderId)).paymentMethod).toBe('cash');
        seen.cashPaid++;
        if (pay.status === 'fulfilled') seen.secretThenCanceled++;
        else seen.payClosed++;
      }
      expect(seen.cashPaid).toBe(N);
      process.stdout.write(`CSB-86 pay‖cash: ${JSON.stringify(seen)}\n`);
    });

    it('pagada con tarjeta ⇒ `CS_PAYMENT_IN_PROGRESS`; vencida o cancelada ⇒ `CS_ORDER_CLOSED`; en línea ⇒ `404`', async () => {
      await mkEvent();
      const card = await sold(1);
      await door.pay(card.orderId, card.accessToken, NOON);
      const pi = stripe.get((await row(card.orderId)).stripePaymentIntentId as string);
      pi.status = 'succeeded';
      await settlement.settlePaid(card.orderId, { id: pi.id, amount: pi.amount, amount_received: pi.amount, currency: 'mxn' }, NOON);
      expect(await code(door.cash(card.orderId, undefined, NOON))).toBe('409 CS_PAYMENT_IN_PROGRESS null');
      const late = await sold(1);
      expect(await code(door.cash(late.orderId, undefined, NOON + 15 * MIN))).toBe('409 CS_ORDER_CLOSED null');
      const gone = await sold(1);
      await door.cancel(gone.orderId, NOON);
      expect(await code(door.cash(gone.orderId, undefined, NOON))).toBe('409 CS_ORDER_CLOSED null');
      const online = await sold(1);
      await h.prisma.cardShowTicketOrder.update({ where: { id: online.orderId }, data: { channel: 'online' } });
      expect(await code(door.cash(online.orderId, undefined, NOON))).toContain('404');
    });

    it('casilla de efectivo apagada o fuera de horario ⇒ `409 CS_DOOR_CLOSED {method:cash}` sin tocar el cobro con tarjeta', async () => {
      const ev = await mkEvent();
      const o = await sold(1, mx(SAT, '17:59'));
      await door.pay(o.orderId, o.accessToken, mx(SAT, '17:59'));
      expect(await code(door.cash(o.orderId, undefined, mx(SAT, '18:01')))).toBe('409 CS_DOOR_CLOSED {"method":"cash"}');
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { cashEnabled: false } });
      expect(await code(door.cash(o.orderId, undefined, mx(SAT, '17:59')))).toBe('409 CS_DOOR_CLOSED {"method":"cash"}');
      expect(intents()).toEqual(['requires_payment_method']);
      expect((await row(o.orderId)).status).toBe('pending');
    });

    it('un cobro con tarjeta que apareciera sobre una compra pagada en efectivo se devuelve entero', async () => {
      await mkEvent();
      const o = await cashSale(1);
      const pi = stripe.seed({ amount: 10000, status: 'succeeded', metadata: { kind: 'card_show', orderId: o.orderId } });
      await h.sendStripeWebhook({
        type: 'payment_intent.succeeded',
        data: { object: { id: pi.id, object: 'payment_intent', amount: 10000, amount_received: 10000, currency: 'mxn', status: 'succeeded', metadata: pi.metadata } },
      });
      expect(stripe.refundRows.map((r) => [r.payment_intent, r.amount])).toEqual([[pi.id, 10000]]);
      expect(await row(o.orderId)).toMatchObject({ status: 'paid', paymentMethod: 'cash', stripePaymentIntentId: null });
    });
  });

  describe('corte de caja (CSB-88)', () => {
    it('debía haber = efectivo sin cortar del día; mismo `clientKey` ⇒ un corte; faltante exige nota; el segundo solo lo nuevo', async () => {
      const ev = await mkEvent();
      const sat = ev.days[0].id;
      await cashSale(2);
      await cashSale(1);
      await sold(1); // pendiente: no cuenta
      expect(await door.cut(NOON)).toEqual({ days: [{ dayId: sat, date: SAT, expectedCents: 30000, cashOrders: 2, lastCut: null }] });
      expect(await code(cut(sat, 29000))).toBe('400 CS_CUT_NOTE_REQUIRED {"field":"note"}');
      expect(await code(cut(sat, 29000, { note: '   ' }))).toContain('400 CS_CUT_NOTE_REQUIRED');
      const key = randomUUID();
      const first = await cut(sat, 29000, { note: 'faltó un billete', clientKey: key });
      expect(first).toEqual({ created: true, cut: { seq: 1, expectedCents: 30000, countedCents: 29000, diffCents: -1000 } });
      expect(await cut(sat, 1, { note: 'otra', clientKey: key })).toEqual({ created: false, cut: first.cut });
      expect(await h.prisma.cardShowCashCut.count({ where: { eventId: ev.id } })).toBe(1);
      await cashSale(1);
      expect((await cut(sat, 10000)).cut).toEqual({ seq: 2, expectedCents: 10000, countedCents: 10000, diffCents: 0 });
      expect((await door.cut(NOON)).days[0]).toMatchObject({ expectedCents: 0, cashOrders: 0, lastCut: { seq: 2, diffCents: 0 } });
      expect(await gate.summary(NOON)).toMatchObject({ cashCents: 40000, door: { card: 0, cash: 4 } });
    });

    it('cobro y corte a la par ⇒ cada compra queda en UN corte y lo esperado cuadra con las compras de ese corte', async () => {
      const ev = await mkEvent();
      const sat = ev.days[0].id;
      const made = [];
      for (let i = 0; i < 12; i++) made.push(await sold(1));
      await Promise.all([
        ...made.map((o, i) => new Promise((r) => setTimeout(r, i * 3)).then(() => door.cash(o.orderId, undefined, NOON))),
        new Promise((r) => setTimeout(r, 12)).then(() => cut(sat, 0, { note: 'a la par' })),
        new Promise((r) => setTimeout(r, 24)).then(() => cut(sat, 0, { note: 'a la par' })),
      ]);
      await cut(sat, 0, { note: 'último' });
      const cuts = await h.prisma.cardShowCashCut.findMany({ where: { eventId: ev.id }, include: { orders: true }, orderBy: { seq: 'asc' } });
      expect(cuts.map((c) => c.seq)).toEqual([1, 2, 3]);
      for (const c of cuts) expect(c.expectedCents).toBe(c.orders.reduce((s, o) => s + o.totalCents, 0));
      expect(cuts.reduce((s, c) => s + c.expectedCents, 0)).toBe(120000);
    });

    it('el sábado sin cortar aparece el domingo, y día ajeno o futuro ⇒ `404`', async () => {
      const ev = await mkEvent();
      await cashSale(1);
      const sunday = await door.cut(mx(SUN, '12:00'));
      expect(sunday.days.map((d) => [d.date, d.expectedCents])).toEqual([[SAT, 10000], [SUN, 0]]);
      // Lunes: ya no hay día hoy, pero lo sin cortar sigue ahí.
      expect((await door.cut(mx('2033-04-18', '09:00'))).days.map((d) => d.date)).toEqual([SAT]);
      expect(await code(cut(randomUUID(), 0))).toContain('404');
      expect(await code(cut(ev.days[1].id, 0))).toContain('404'); // mañana
    });
  });

  describe('correos del corte', () => {
    const spies = (accept = true) => {
      jest.spyOn(mail, 'sendTickets').mockResolvedValue(true);
      return {
        done: jest.spyOn(mail, 'sendCashCut').mockResolvedValue(accept),
        open: jest.spyOn(mail, 'sendCashCutOpen').mockResolvedValue(accept),
      };
    };

    it('el correo del corte sale UNA vez y se reintenta si falla', async () => {
      const ev = await mkEvent();
      await cashSale(1);
      await cut(ev.days[0].id, 9000, { note: 'faltante de prueba' });
      const s = spies(false);
      await jobs.sendMail(NOON + MIN);
      await jobs.sendMail(NOON + 2 * MIN);
      expect(s.done).toHaveBeenCalledTimes(2);
      s.done.mockResolvedValue(true);
      await jobs.sendMail(NOON + 3 * MIN);
      await jobs.sendMail(NOON + 4 * MIN);
      expect(s.done).toHaveBeenCalledTimes(3);
      expect(s.done.mock.calls[2][0]).toMatchObject({ date: SAT, seq: 1, expectedCents: 10000, countedCents: 9000, diffCents: -1000, closedByName: 'Cajera Inventada', note: 'faltante de prueba' });
    });

    it('«corte sin cerrar»: 2 h después del cierre con efectivo sin cortar, una vez; sin efectivo suelto, nada', async () => {
      const ev = await mkEvent();
      await cashSale(2);
      const s = spies();
      await jobs.sendMail(mx(SAT, '19:59'));
      expect(s.open).not.toHaveBeenCalled();
      await jobs.sendMail(mx(SAT, '20:00'));
      await jobs.sendMail(mx(SAT, '20:05'));
      expect(s.open).toHaveBeenCalledTimes(1);
      expect(s.open.mock.calls[0][0]).toMatchObject({ date: SAT, expectedCents: 20000, cashOrders: 1 });
      expect((await h.prisma.cardShowEventDay.findUniqueOrThrow({ where: { id: ev.days[0].id } })).cutReminderSentAt).not.toBeNull();
      // Domingo: todo cortado ⇒ sin aviso.
      await cashSale(1, mx(SUN, '12:00'));
      await cut(ev.days[1].id, 10000, {}, mx(SUN, '12:30'));
      await jobs.sendMail(mx(SUN, '21:00'));
      expect(s.open).toHaveBeenCalledTimes(1);
    });

    it('los dos van solo al buzón interno (nunca `@jakomi.mx`) y sin datos del cliente', async () => {
      const port = (mail as unknown as { mail: { send: (m: unknown) => Promise<void> } }).mail;
      const sent = jest.spyOn(port, 'send').mockResolvedValue(undefined);
      await mail.sendCashCut({ cutId: 'c1', date: SAT, eventName: 'Evento <x>', seq: 1, expectedCents: 10000, countedCents: 9000, diffCents: -1000, closedByName: '<b>Caja</b>', note: null, byDevice: [] });
      await mail.sendCashCutOpen({ dayId: 'd1', date: SAT, eventName: 'Evento', expectedCents: 10000, cashOrders: 1 });
      const messages = sent.mock.calls.map((c) => c[0] as { to: string; cc?: unknown; html: string; idempotencyKey: string });
      expect(messages.map((m) => m.idempotencyKey)).toEqual(['cs-cut-c1', 'cs-cut-open-d1']);
      for (const m of messages) {
        expect(m.to).not.toContain('jakomi.mx');
        expect(m.cc).toBeUndefined();
      }
      expect(messages[0].html).not.toContain('<b>Caja</b>');
      expect(messages[0].html).toContain('Faltan $10.00');
    });
  });

  describe('por HTTP', () => {
    it('efectivo sin monto en el cuerpo; corte 201 y repetido 200; sin enlace ⇒ 401', async () => {
      const today = todayInTz(Date.now(), 'America/Mexico_City');
      const ev = await mkEvent({}, [today], ['00:00', '23:59']);
      const secret = (await link.createLink(adminId, {})).token;
      const post = (path: string, json: unknown, headers: Record<string, string> = { [H]: secret }) => h.api('POST', `/card-show/mostrador${path}`, { headers, json });
      const made = await post('/orders', body(1));
      expect((await post(`/orders/${made.body.orderId}/cash`, { amountCents: 1 })).status).toBe(400);
      expect((await post(`/orders/${made.body.orderId}/cash`, {}, {})).status).toBe(401);
      const paid = await post(`/orders/${made.body.orderId}/cash`, { deviceLabel: 'Caja 2' });
      expect([paid.status, paid.body]).toEqual([200, { number: made.body.number, status: 'paid', totalCents: 10000 }]);
      const get = await h.api('GET', '/card-show/mostrador/cut', { headers: { [H]: secret } });
      expect(get.body.days[0]).toMatchObject({ dayId: ev.days[0].id, expectedCents: 10000, cashOrders: 1 });
      const json = { dayId: ev.days[0].id, seenExpectedCents: 10000, countedCents: 10000, closedByName: 'Cajera', clientKey: randomUUID() };
      const first = await post('/cut', json);
      expect([first.status, first.body]).toEqual([201, { seq: 1, expectedCents: 10000, countedCents: 10000, diffCents: 0 }]);
      expect((await post('/cut', json)).status).toBe(200);
      expect((await post('/cut', { ...json, clientKey: randomUUID(), countedCents: -1 })).status).toBe(400);
      expect((await post('/cut', { ...json, clientKey: randomUUID(), countedCents: 1.5 })).status).toBe(400);
      expect((await h.api('GET', '/card-show/mostrador/cut', {})).status).toBe(401);
    });
  });
});
