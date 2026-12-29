/**
 * card-show-puerta-e7.e2e-spec.ts — §CARDSHOW-PUERTA E7 «cobrar en la puerta con tarjeta» (docs/API_CONTRACT_CARDSHOW_PUERTA.md
 * §3 y §6; criterios CSB-84, CSB-85 y CSB-87) contra Postgres real. El reloj se inyecta en el servicio (fechas de 2033, sin
 * choque con otras suites); por HTTP, reloj real con un evento de HOY. Stripe: el doble local (⛔ sin red). Datos inventados.
 */
import { randomBytes, randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { FakeStripe } from './helpers/card-show-fake-stripe';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { CardShowOrdersService } from '../../src/modules/card-show/eventos/card-show-orders.service';
import { CardShowDoorService } from '../../src/modules/card-show/eventos/card-show-door.service';
import { CardShowGateService } from '../../src/modules/card-show/eventos/card-show-gate.service';
import { CardShowSettlementService } from '../../src/modules/card-show/eventos/card-show-settlement.service';
import { CardShowOrderJobsService } from '../../src/modules/card-show/eventos/card-show-order-jobs.service';
import { CardShowMostradorService } from '../../src/modules/card-show/card-show-mostrador.service';
import { CardShowTokensService } from '../../src/modules/card-show/card-show-tokens.service';
import { CreateCardShowDoorOrderDto } from '../../src/modules/card-show/eventos/card-show-door.dto';
import { todayInTz } from '../../src/modules/card-show/eventos/event-time.util';
import { MOSTRADOR_CONFIG_KEY } from '../../src/modules/card-show/card-show.constants';

jest.setTimeout(180_000);

const RUN = `e7${randomBytes(3).toString('hex')}`;
const TZ = 'America/Mexico_City';
/** Instante de una hora LOCAL del evento (UTC-6, sin horario de verano). */
const mx = (day: string, hhmm: string): number => Date.parse(`${day}T${hhmm}:00-06:00`);
const MIN = 60_000;
const SAT = '2033-04-16';
const SUN = '2033-04-17';
const NOON = mx(SAT, '12:00');
const H = 'x-mostrador-token';
const MIGRATION = `${__dirname}/../../prisma/migrations/20270120000000_card_show_puerta_e7/migration.sql`;

describe('§CARDSHOW-PUERTA E7 — vender en la puerta y cobrar con tarjeta', () => {
  let h: E2EHarness;
  let orders: CardShowOrdersService;
  let door: CardShowDoorService;
  let gate: CardShowGateService;
  let settlement: CardShowSettlementService;
  let jobs: CardShowOrderJobsService;
  let link: CardShowMostradorService;
  let tokens: CardShowTokensService;
  let admin: string;
  let adminId: string;
  let stripe = new FakeStripe();
  const eventIds: string[] = [];
  let seq = 0;

  const mkEvent = async (over: Record<string, unknown> = {}, dates: string[] = [SAT, SUN], hours: [string, string] = ['10:00', '18:00']) => {
    const ev = await h.prisma.cardShowEvent.create({
      data: {
        slug: `${RUN}-${++seq}`,
        name: `Evento ${RUN}-${seq}`,
        shortName: 'E7',
        venueName: 'Sede de prueba',
        entryPriceCents: 10000,
        earlyPriceCents: 6000,
        announceAt: new Date('2026-01-01T00:00:00Z'),
        ...over,
        days: { create: dates.map((d) => ({ date: new Date(`${d}T00:00:00Z`), opensAt: hours[0], closesAt: hours[1] })) },
      },
      include: { days: { orderBy: { date: 'asc' } } },
    });
    eventIds.push(ev.id);
    return ev;
  };

  const person = (i = 0, over: Record<string, unknown> = {}) => ({ firstName: `Ana${'abcdefghijk'[i] ?? ''}`, lastName: 'Lopez Prueba', isMinor: false, ...over });
  const body = (n = 1, over: Record<string, unknown> = {}) => ({
    clientKey: randomUUID(),
    attendees: Array.from({ length: n }, (_, i) => person(i)),
    payer: { attendeeIndex: 0 },
    phone: '55 0000 0000',
    email: `${RUN}-${++seq}@e7.invalid`,
    expectedTotalCents: 10000 * n,
    consent: true,
    ...over,
  });
  const sell = (json: Record<string, unknown>, now = NOON) => orders.createDoor(json as unknown as CreateCardShowDoorOrderDto, now);
  const sold = async (n = 1, now = NOON) => (await sell(body(n), now)).order;
  const row = (id: string) =>
    h.prisma.cardShowTicketOrder.findUniqueOrThrow({ where: { id }, include: { tickets: { include: { arrivals: true } }, refunds: true } });
  const code = (p: Promise<unknown>) =>
    p.then(
      () => 'ok',
      (e: { code?: string; getStatus?: () => number; details?: unknown }) => `${e.getStatus?.()} ${e.code} ${JSON.stringify(Object.keys(e.details ?? {}).length ? e.details : null)}`,
    );
  const charge = async (orderId: string, now = NOON) => {
    const o = await row(orderId);
    const pi = stripe.get(o.stripePaymentIntentId as string);
    pi.status = 'succeeded';
    await settlement.settlePaid(orderId, { id: pi.id, amount: pi.amount, amount_received: pi.amount, currency: pi.currency }, now);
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
    h.stripe.stripeFeeCentsToReturn = null;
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
    tokens = h.app.get(CardShowTokensService);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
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

  describe('migración E7 (§6)', () => {
    it('la casilla «tarjeta en puerta» nace encendida y se enciende en los eventos no heredados; repetirla no falla', async () => {
      const born = await mkEvent();
      expect(born.doorCardEnabled).toBe(true);
      const off = await mkEvent({ doorCardEnabled: false }, ['2033-05-01']);
      const legacy = await mkEvent({ doorCardEnabled: false, isLegacy: true }, ['2033-06-01']);
      const sql = readFileSync(MIGRATION, 'utf8')
        .split('\n')
        .filter((l) => !l.trim().startsWith('--'))
        .join('\n');
      for (let round = 0; round < 2; round++) {
        for (const statement of sql.split(';').map((s) => s.trim()).filter(Boolean)) await h.prisma.$executeRawUnsafe(statement);
      }
      const flag = async (id: string) => (await h.prisma.cardShowEvent.findUniqueOrThrow({ where: { id } })).doorCardEnabled;
      expect(await flag(off.id)).toBe(true);
      expect(await flag(legacy.id)).toBe(false);
      // Columnas nuevas del corte.
      expect(Object.keys(await h.prisma.cardShowEventDay.findFirstOrThrow({ where: { eventId: born.id } }))).toContain('cutReminderSentAt');
    });
  });

  describe('alta en la puerta (CSB-84)', () => {
    it('precio del día, canal `door`, el día de hoy, apartado de 15 min y SIN PaymentIntent; con la venta en línea apagada', async () => {
      const ev = await mkEvent({ onlineSalesEnabled: false, entryCapacity: null });
      const made = await sell(body(2));
      expect(made.created).toBe(true);
      expect(Object.keys(made.order).sort()).toEqual(['accessToken', 'number', 'orderId', 'reservedUntil', 'totalCents']);
      expect(made.order).toMatchObject({ totalCents: 20000, reservedUntil: new Date(NOON + 15 * MIN).toISOString() });
      const o = await row(made.order.orderId);
      expect(o).toMatchObject({ channel: 'door', kind: 'day', status: 'pending', eventId: ev.id, stripePaymentIntentId: null, paymentMethod: null });
      expect(o.tickets.map((t) => [t.dayId, t.status, t.entryPriceCents, t.priceTier, t.arrivals.length])).toEqual([
        [ev.days[0].id, 'reserved', 10000, 'day', 0],
        [ev.days[0].id, 'reserved', 10000, 'day', 0],
      ]);
      expect(stripe.intents.size).toBe(0);
    });

    it('el total lo pone el servidor: otro `expectedTotalCents` ⇒ `409 CS_TOTAL_CHANGED` y nada', async () => {
      const ev = await mkEvent();
      expect(await code(sell(body(1, { expectedTotalCents: 6000 })))).toBe('409 CS_TOTAL_CHANGED {"totalCents":10000,"tier":"day"}');
      expect(await h.prisma.cardShowTicketOrder.count({ where: { eventId: ev.id } })).toBe(0);
    });

    it('idempotente por `clientKey`: repetir devuelve la misma (también ya cerrada la puerta); otro cuerpo ⇒ `409 CONFLICT`', async () => {
      const ev = await mkEvent();
      const json = body(1);
      const first = await sell(json);
      const again = await sell(json, mx(SAT, '19:00'));
      expect(again.created).toBe(false);
      expect(again.order).toEqual(first.order);
      expect(await code(sell({ ...json, phone: '55 0000 0001' }))).toBe('409 CONFLICT null');
      expect(await h.prisma.cardShowTicketOrder.count({ where: { eventId: ev.id } })).toBe(1);
    });

    it('el tope de 5 por correo no aplica en la puerta, ni estas compras cuentan para el tope en línea', async () => {
      const ev = await mkEvent({ onlineSalesEnabled: true, salesOpenAt: new Date('2026-01-01T00:00:00Z'), salesCloseAt: new Date('2033-04-18T00:00:00Z'), maxPerOrder: 2 });
      const email = `${RUN}-tope@e7.invalid`;
      const online = (n: number) =>
        orders.create(
          {
            kind: 'day',
            eventId: ev.id,
            clientKey: randomUUID(),
            attendees: Array.from({ length: n }, (_, i) => ({ ...person(i), dayIds: [ev.days[1].id] })),
            payer: { attendeeIndex: 0 },
            phone: '55 0000 0000',
            email,
            expectedTotalCents: 6000 * n,
            consent: true,
            formToken: tokens.issueFormToken('leads', Date.now() - 5000),
          } as never,
          Date.now(),
        );
      // Primero 3 en puerta (más que `maxPerOrder`), que no deben contar…
      const atDoor = await sell(body(3, { email }));
      expect(atDoor.created).toBe(true);
      await online(2);
      await online(2);
      await online(1);
      expect(await code(online(1))).toBe('409 CS_ACCOUNT_LIMIT {"max":5}');
      // …y con los 5 en línea agotados la puerta sigue vendiendo.
      expect((await sell(body(3, { email }))).created).toBe(true);
    });

    it('fuera del horario del día de hoy, o con las dos casillas apagadas ⇒ `409 CS_DOOR_CLOSED {method:null}`', async () => {
      await mkEvent();
      const closed = '409 CS_DOOR_CLOSED {"method":null}';
      expect(await code(sell(body(), mx(SAT, '09:59')))).toBe(closed);
      expect(await code(sell(body(), mx(SAT, '18:01')))).toBe(closed);
      expect(await code(sell(body(), mx('2033-04-15', '12:00')))).toBe(closed);
      expect(await code(sell(body(), mx(SAT, '10:00')))).toBe('ok');
      expect(await code(sell(body(), mx(SAT, '18:00')))).toBe('ok');
      await h.prisma.cardShowEvent.updateMany({ where: { id: { in: eventIds } }, data: { doorCardEnabled: false, cashEnabled: false } });
      expect(await code(sell(body()))).toBe(closed);
    });

    it('menor sin consentimiento y quien paga menor de edad se rechazan como en línea', async () => {
      await mkEvent();
      expect(await code(sell(body(1, { attendees: [person(0, { isMinor: true })] })))).toContain('400 GUARDIAN_CONSENT_REQUIRED');
      expect(await code(sell(body(1, { attendees: [person(0, { isMinor: true, guardianConsent: true })] })))).toContain('400 CS_PAYER_MINOR');
    });

    it('100 compras pendientes ⇒ `429`; las vencidas no cuentan', async () => {
      const ev = await mkEvent();
      await h.prisma.cardShowTicketOrder.createMany({
        data: Array.from({ length: 100 }, (_, i) => ({
          number: `CS-${RUN}-p${i}`,
          eventId: ev.id,
          buyerFirstName: 'Paga',
          buyerLastName: 'Inventada',
          buyerPhone: '+525500000000',
          buyerEmail: `${RUN}-p${i}@e7.invalid`,
          mailboxHmac: `hmac-${RUN}-p${i}`,
          totalCents: 10000,
          channel: 'door' as const,
          reservedUntil: new Date(NOON + 15 * MIN),
          consentAt: new Date(NOON),
          privacyVersion: 'provisional',
          clientKey: randomUUID(),
          accessTokenHash: 'x',
        })),
      });
      expect(await code(sell(body()))).toContain('429 RATE_LIMITED');
      expect(await code(sell(body(), NOON + 16 * MIN))).toBe('ok');
    });
  });

  describe('cupo en la puerta (CSB-85)', () => {
    const rush = async (n: number) => {
      const results = await Promise.all(Array.from({ length: n }, () => code(sell(body(1)))));
      return { ok: results.filter((r) => r === 'ok').length, soldOut: results.filter((r) => r.startsWith('409 CS_SOLD_OUT')).length };
    };
    it('cupo 1 y 20 altas a la vez ⇒ exactamente 1', async () => {
      await mkEvent({ entryCapacity: 1 });
      expect(await rush(20)).toEqual({ ok: 1, soldOut: 19 });
    });
    it('cupo vacío ⇒ las 20', async () => {
      await mkEvent({ entryCapacity: null });
      expect(await rush(20)).toEqual({ ok: 20, soldOut: 0 });
    });
  });

  describe('pagar con el celular (CSB-87)', () => {
    const pay = (id: string, token: string, now = NOON) => door.pay(id, token, now);

    it('crea UN PaymentIntent `pi-cs-<orderId>` con el total; repetir da el mismo', async () => {
      await mkEvent();
      const o = await sold(2);
      const first = await pay(o.orderId, o.accessToken, NOON + MIN);
      const second = await pay(o.orderId, o.accessToken, NOON + 2 * MIN);
      expect(Object.keys(first).sort()).toEqual(['clientSecret', 'holdSeconds', 'number', 'reservedUntil', 'totalCents']);
      // §11.1: `pay` ya trae descontado el minuto en que se cierra.
      expect(first).toMatchObject({ number: o.number, totalCents: 20000, reservedUntil: new Date(Date.parse(o.reservedUntil as string) - MIN).toISOString(), holdSeconds: 13 * 60 });
      expect(second.clientSecret).toBe(first.clientSecret);
      expect(stripe.intents.size).toBe(1);
      const stored = await row(o.orderId);
      expect(stripe.get(stored.stripePaymentIntentId as string)).toMatchObject({ amount: 20000, currency: 'mxn', metadata: { kind: 'card_show', orderId: o.orderId } });
    });

    it('pagada: boletos válidos con UNA llegada de hoy, correo en cola, contacto sin avisos; escanearla da `already`', async () => {
      await mkEvent();
      const json = body(2);
      const o = (await sell(json)).order;
      await pay(o.orderId, o.accessToken);
      await charge(o.orderId, NOON + MIN);
      await charge(o.orderId, NOON + 2 * MIN);
      const paid = await row(o.orderId);
      expect(paid).toMatchObject({ status: 'paid', paymentMethod: 'card', channel: 'door', mailAttempts: 0 });
      expect(paid.mailNextAttemptAt).not.toBeNull();
      expect(paid.tickets.map((t) => [t.status, t.arrivals.length, t.arrivals[0].arrivedAt.getTime(), t.arrivals[0].dayId === t.dayId])).toEqual([
        ['valid', 1, NOON + MIN, true],
        ['valid', 1, NOON + MIN, true],
      ]);
      const scanned = await gate.scan(tokens.ticketCode(paid.tickets[0].id), NOON + 3 * MIN);
      expect(scanned.result).toBe('already');
      const contact = await h.prisma.cardShowContact.findFirstOrThrow({ where: { email: json.email } });
      const versions = (contact.consentOrigins as { privacyVersion: string }[]).map((x) => x.privacyVersion);
      expect(versions).toHaveLength(1);
      expect(versions[0].startsWith('staff-capture:')).toBe(true);
      expect((await pay(o.orderId, o.accessToken).catch((e) => e.code))).toBe('CS_ORDER_CLOSED');
    });

    it('token ajeno, sin token o compra en línea ⇒ `404`; vencida ⇒ `CS_ORDER_CLOSED`; casilla o horario ⇒ `CS_DOOR_CLOSED`', async () => {
      const ev = await mkEvent();
      const o = await sold(1);
      const other = await sold(1);
      expect(await code(pay(o.orderId, other.accessToken))).toContain('404');
      expect(await code(door.pay(o.orderId, undefined, NOON))).toContain('404');
      await h.prisma.cardShowTicketOrder.update({ where: { id: other.orderId }, data: { channel: 'online' } });
      expect(await code(pay(other.orderId, other.accessToken))).toContain('404');
      expect(await code(pay(o.orderId, o.accessToken, NOON + 15 * MIN))).toBe('409 CS_ORDER_CLOSED null');
      const late = await sold(1, mx(SAT, '17:59'));
      expect(await code(pay(late.orderId, late.accessToken, mx(SAT, '18:01')))).toBe('409 CS_DOOR_CLOSED {"method":"card"}');
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { doorCardEnabled: false } });
      expect(await code(pay(o.orderId, o.accessToken))).toBe('409 CS_DOOR_CLOSED {"method":"card"}');
      expect(stripe.intents.size).toBe(0);
    });

    it('la compra se cancela mientras Stripe responde ⇒ el cobro se cancela y no se entrega `clientSecret`', async () => {
      await mkEvent();
      const o = await sold(1);
      stripe.onCreate = async () => {
        stripe.onCreate = undefined;
        await door.cancel(o.orderId, NOON);
      };
      expect(await code(pay(o.orderId, o.accessToken))).toBe('409 CS_ORDER_CLOSED null');
      expect([...stripe.intents.values()].map((i) => i.status)).toEqual(['canceled']);
      expect((await row(o.orderId)).status).toBe('cancelled');
    });

    it('pago tardío con el día cerrado ⇒ reembolso `auto`, sin boleto válido ni llegada', async () => {
      await mkEvent();
      const o = await sold(1, mx(SAT, '17:55'));
      await pay(o.orderId, o.accessToken, mx(SAT, '17:56'));
      await charge(o.orderId, mx(SAT, '18:30'));
      const done = await row(o.orderId);
      expect(done.status).toBe('refunded');
      expect(done.refunds.map((r) => [r.source, r.amountCents])).toEqual([['auto', 10000]]);
      expect(done.tickets.map((t) => [t.status === 'valid', t.arrivals.length])).toEqual([[false, 0]]);
    });

    it('pago tardío el mismo día, aunque quede lugar ⇒ se devuelve: la compra vencida en la puerta está muerta (§11.1)', async () => {
      await mkEvent({ entryCapacity: 5, announceAt: null });
      const o = await sold(1);
      await pay(o.orderId, o.accessToken);
      await charge(o.orderId, NOON + 20 * MIN);
      expect((await row(o.orderId)).status).toBe('refunded');
    });

    it('sin pagar a los 15 min ⇒ `expired` (y su cobro cancelado)', async () => {
      await mkEvent();
      const o = await sold(1);
      await pay(o.orderId, o.accessToken);
      await jobs.expireOrders(NOON + 14 * MIN);
      expect((await row(o.orderId)).status).toBe('pending');
      await jobs.expireOrders(NOON + 16 * MIN);
      expect((await row(o.orderId)).status).toBe('expired');
      expect([...stripe.intents.values()].map((i) => i.status)).toEqual(['canceled']);
    });
  });

  describe('pendientes, consulta, cancelar y resumen', () => {
    it('lista las pendientes vivas con etiqueta, sin correo ni celular; la consulta da estado y total', async () => {
      await mkEvent();
      const a = await sold(3);
      const b = await sold(1, NOON + MIN);
      const list = await door.pending(NOON + 2 * MIN);
      expect(list.items).toEqual([
        { orderId: a.orderId, number: a.number, label: 'Anaa L. + 2 más', totalCents: 30000, reservedUntil: a.reservedUntil },
        { orderId: b.orderId, number: b.number, label: 'Anaa L.', totalCents: 10000, reservedUntil: b.reservedUntil },
      ]);
      expect((await door.pending(NOON + 15 * MIN)).items.map((i) => i.orderId)).toEqual([b.orderId]);
      expect(await door.get(a.orderId)).toEqual({ number: a.number, status: 'pending', paymentMethod: null, totalCents: 30000 });
      expect(await code(door.get(randomUUID()))).toContain('404');
    });

    it('cancelar anula el cobro, es idempotente y una pagada ⇒ `CS_ORDER_CLOSED`', async () => {
      await mkEvent();
      const o = await sold(2);
      await door.pay(o.orderId, o.accessToken, NOON);
      expect((await door.cancel(o.orderId, NOON)).status).toBe('cancelled');
      expect((await door.cancel(o.orderId, NOON)).status).toBe('cancelled');
      expect([...stripe.intents.values()].map((i) => i.status)).toEqual(['canceled']);
      expect((await row(o.orderId)).tickets.map((t) => t.status)).toEqual(['cancelled', 'cancelled']);
      const p = await sold(1);
      await door.pay(p.orderId, p.accessToken, NOON);
      await charge(p.orderId);
      expect(await code(door.cancel(p.orderId, NOON))).toBe('409 CS_ORDER_CLOSED null');
    });

    it('si Stripe no deja cancelar el cobro ⇒ `409 CS_PAYMENT_IN_PROGRESS` y la compra no se toca', async () => {
      await mkEvent();
      const o = await sold(1);
      await door.pay(o.orderId, o.accessToken, NOON);
      stripe.cancelDown = true;
      expect(await code(door.cancel(o.orderId, NOON))).toBe('409 CS_PAYMENT_IN_PROGRESS null');
      expect((await row(o.orderId)).status).toBe('pending');
    });

    it('el aviso `payment_intent.canceled` (lo provoca nuestra propia cancelación) no vence una compra de puerta viva', async () => {
      await mkEvent();
      const o = await sold(1);
      await door.pay(o.orderId, o.accessToken, NOON);
      const pi = (await row(o.orderId)).stripePaymentIntentId as string;
      stripe.get(pi).status = 'canceled';
      await h.sendStripeWebhook({ type: 'payment_intent.canceled', data: { object: { id: pi, object: 'payment_intent', metadata: { kind: 'card_show', orderId: o.orderId } } } });
      await jobs.reconcile(NOON + MIN);
      expect((await row(o.orderId)).status).toBe('pending');
    });

    it('resumen: boletos de puerta por tarjeta, pendientes y qué se puede vender ahora', async () => {
      const ev = await mkEvent();
      const paid = await sold(2);
      await door.pay(paid.orderId, paid.accessToken, NOON);
      await charge(paid.orderId);
      await sold(1);
      expect(await gate.summary(NOON + MIN)).toMatchObject({ sold: 2, arrived: 2, door: { card: 2, cash: 0 }, cashCents: 0, pendingCount: 1, sells: { card: true, cash: true } });
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { doorCardEnabled: false } });
      expect((await gate.summary(NOON)).sells).toEqual({ card: false, cash: true });
      expect((await gate.summary(mx(SAT, '18:01'))).sells).toEqual({ card: false, cash: false });
    });
  });

  describe('por HTTP (permisos, formas y límite por enlace)', () => {
    let secret: string;
    beforeEach(async () => {
      secret = (await link.createLink(adminId, {})).token;
    });
    const today = () => todayInTz(Date.now(), TZ);
    const post = (path: string, json: unknown, headers: Record<string, string> = { [H]: secret }) =>
      h.api('POST', `/card-show/mostrador${path}`, { headers, json });

    it('alta 201 / repetida 200; 11 personas o sin consentimiento ⇒ 400; sin enlace o con sesión de admin ⇒ 401', async () => {
      await mkEvent({}, [today()], ['00:00', '23:59']);
      const json = body(1);
      const made = await post('/orders', json);
      expect(made.status).toBe(201);
      expect(made.headers['cache-control']).toBe('no-store');
      expect((await post('/orders', json)).status).toBe(200);
      expect((await post('/orders', body(11))).status).toBe(400);
      expect((await post('/orders', body(1, { consent: false }))).status).toBe(400);
      expect((await post('/orders', { ...body(1), totalCents: 1 })).status).toBe(400);
      expect((await post('/orders', body(1), {})).status).toBe(401);
      expect((await h.api('POST', '/card-show/mostrador/orders', { token: admin, json: body(1) })).status).toBe(401);
      const get = (path: string) => h.api('GET', `/card-show/mostrador${path}`, { headers: { [H]: secret } });
      expect((await get('/orders/pending')).body.items).toHaveLength(1);
      expect((await get(`/orders/${made.body.orderId}`)).body.status).toBe('pending');
      const pay = await h.api('POST', `/card-show/orders/${made.body.orderId}/pay`, { headers: { 'x-cs-order-token': made.body.accessToken } });
      expect(pay.status).toBe(200);
      expect(pay.body.clientSecret).toBeTruthy();
      expect((await h.api('POST', `/card-show/orders/${made.body.orderId}/pay`, {})).status).toBe(404);
      const cancel = await post(`/orders/${made.body.orderId}/cancel`, {});
      expect([cancel.status, cancel.body.status]).toEqual([200, 'cancelled']);
    });

    it('61.ª alta del minuto por enlace ⇒ `429` con `Retry-After`', async () => {
      await mkEvent({}, [today()], ['00:00', '23:59']);
      const json = body(1);
      for (let i = 0; i < 60; i++) expect((await post('/orders', json)).status).toBeLessThan(300);
      const last = await post('/orders', json);
      expect(last.status).toBe(429);
      expect(Number(last.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    });
  });
});
