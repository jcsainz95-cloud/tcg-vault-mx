/**
 * card-show-boletos-e2a.e2e-spec.ts — §CARDSHOW-BOLETOS etapa E2a: CREAR la compra (docs/API_CONTRACT_CARDSHOW_BOLETOS.md
 * §1–§3, §5, §6; criterios CSB-5, 7, 8, 9, 12 (lo de la compra) y 15). Contra Postgres real, por HTTP o con el reloj
 * inyectado en el servicio. Stripe: un cliente de prueba en memoria en lugar del SDK (⛔ sin red). Datos inventados.
 */
import { randomBytes, randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { CardShowOrdersService } from '../../src/modules/card-show/eventos/card-show-orders.service';
import { CardShowBoletosService } from '../../src/modules/card-show/eventos/card-show-boletos.service';
import { CardShowTokensService } from '../../src/modules/card-show/card-show-tokens.service';
import { CreateCardShowOrderDto } from '../../src/modules/card-show/eventos/card-show-orders.dto';
import { PrismaService } from '../../src/prisma/prisma.service';

const RUN = `csb2-${randomBytes(3).toString('hex')}`;
/** Instante de una hora LOCAL del evento (UTC-6, sin horario de verano). */
const mx = (local: string): number => Date.parse(`${local}-06:00`);
const DAY_MS = 86_400_000;
const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
/**
 * Para las pruebas por HTTP (reloj real): un evento siempre en el futuro, con la venta ya abierta. `LATER` es la segunda
 * edición: cae en el MISMO año que `FIRST` corra el día que corra (si no cabe, las dos se recorren al año siguiente).
 */
const near = Date.now() + 100 * DAY_MS;
const base = isoDay(near).slice(0, 4) === isoDay(near + 40 * DAY_MS).slice(0, 4) ? near : near + 40 * DAY_MS;
const FIRST = isoDay(base);
const SECOND = isoDay(base + DAY_MS);
const LATER = isoDay(base + 30 * DAY_MS);
const YEAR = Number(FIRST.slice(0, 4));

interface IntentCall {
  params: Record<string, unknown> & { amount: number; metadata: Record<string, string> };
  key: string | undefined;
  id: string;
}

/** Doble del SDK: como Stripe, la misma `idempotencyKey` devuelve el mismo PaymentIntent. */
class FakeStripe {
  calls: IntentCall[] = [];
  private byKey = new Map<string, { id: string; client_secret: string }>();
  failNext = false;
  paymentIntents = {
    create: async (params: IntentCall['params'], opts?: { idempotencyKey?: string }) => {
      if (this.failNext) {
        this.failNext = false;
        throw Object.assign(new Error('boom'), { type: 'StripeConnectionError' });
      }
      const key = opts?.idempotencyKey;
      const same = key ? this.byKey.get(key) : undefined;
      if (same) return same;
      const id = `pi_cs_${randomUUID().replace(/-/g, '')}`;
      this.calls.push({ params, key, id });
      const pi = { id, client_secret: `${id}_secret_test` };
      if (key) this.byKey.set(key, pi);
      return pi;
    },
    retrieve: async (id: string) => ({ id, client_secret: `${id}_secret_test` }),
  };
}

type ApiError = { error: { code: string; details?: Record<string, unknown> } };
type Created = { orderId: string; number: string; accessToken: string; totalCents: number; reservedUntil: string | null; clientSecret: string };

describe('§CARDSHOW-BOLETOS E2a — crear la compra: precio congelado, cupos, idempotencia y PaymentIntent', () => {
  let h: E2EHarness;
  let admin: string;
  let orders: CardShowOrdersService;
  let boletos: CardShowBoletosService;
  let tokens: CardShowTokensService;
  const stripe = new FakeStripe();
  const eventIds: string[] = [];
  let seq = 0;

  type DaySpec = { date: string; opensAt?: string; closesAt?: string };
  const mkEvent = async (over: Record<string, unknown> = {}, days: DaySpec[] = [{ date: FIRST }, { date: SECOND }]) => {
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
        salesCloseAt: new Date(`${days[days.length - 1].date}T23:00:00Z`),
        onlineSalesEnabled: true,
        ...over,
        days: { create: days.map((d) => ({ date: new Date(`${d.date}T00:00:00Z`), opensAt: d.opensAt ?? '10:00', closesAt: d.closesAt ?? '20:00' })) },
      },
      include: { days: { orderBy: { date: 'asc' } } },
    });
    eventIds.push(ev.id);
    return ev;
  };
  type Ev = Awaited<ReturnType<typeof mkEvent>>;

  const mkSeason = (over: Record<string, unknown> = {}, year = YEAR) =>
    h.prisma.cardShowPassSeason.create({
      data: { year, priceCents: 15000, capacity: 200, salesOpenAt: new Date('2026-01-01T00:00:00Z'), onlineSalesEnabled: true, ...over },
    });

  const person = (over: Record<string, unknown> = {}) => ({ firstName: 'Ana', lastName: 'Prueba', isMinor: false, ...over });
  const body = (over: Record<string, unknown> = {}, now = Date.now()): Record<string, unknown> => ({
    clientKey: randomUUID(),
    payer: { attendeeIndex: 0 },
    phone: '55 0000 0000',
    email: `${RUN}-${++seq}@csb.local`,
    consent: true,
    formToken: tokens.issueFormToken('leads', now - 5000),
    ...over,
  });
  const dayBody = (ev: Ev, dayIds: string[], expected: number, over: Record<string, unknown> = {}, now = Date.now()) =>
    body({ kind: 'day', eventId: ev.id, attendees: [person({ dayIds })], expectedTotalCents: expected, ...over }, now);
  const passBody = (ev: Ev, over: Record<string, unknown> = {}, now = Date.now()) =>
    body({ kind: 'pass', eventId: ev.id, attendees: [person()], expectedTotalCents: 15000, expectedOnCancel: 'share', ...over }, now);

  const ip = () => `10.${randomBytes(1)[0]}.${randomBytes(1)[0]}.${randomBytes(1)[0]}`;
  const post = (json: Record<string, unknown>, from = ip()) => h.api<Created & ApiError>('POST', '/card-show/orders', { json, headers: { 'x-forwarded-for': from } });
  const view = (id: string, token?: string) => h.api('GET', `/card-show/orders/${id}`, { headers: token ? { 'x-cs-order-token': token } : {} });
  const codeOf = (r: { body: unknown }) => (r.body as ApiError).error?.code;
  const detailsOf = (r: { body: unknown }) => (r.body as ApiError).error?.details;
  const create = (json: Record<string, unknown>, now: number) => orders.create(json as unknown as CreateCardShowOrderDto, now);
  const failure = async (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e: { code?: string }) => e.code ?? String(e));

  const ofEvent = async () => {
    const where = { order: { eventId: { in: eventIds } } };
    return Promise.all([
      h.prisma.cardShowTicketOrder.count({ where: { eventId: { in: eventIds } } }),
      h.prisma.cardShowTicket.count({ where }),
      h.prisma.cardShowPass.count({ where }),
    ]);
  };

  const wipe = async () => {
    const p = h.prisma;
    const where = { order: { eventId: { in: eventIds } } };
    await p.cardShowPass.deleteMany({ where });
    await p.cardShowTicket.deleteMany({ where });
    await p.cardShowTicketOrder.deleteMany({ where: { eventId: { in: eventIds } } });
    await p.cardShowPassSeason.deleteMany({ where: { year: { in: [YEAR, YEAR + 1, 2027] } } });
    await p.cardShowEvent.deleteMany({ where: { id: { in: eventIds } } });
    eventIds.length = 0;
    stripe.calls = [];
    stripe.failNext = false;
  };

  beforeAll(async () => {
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    Object.defineProperty(h.stripe, 'stripe', { configurable: true, get: () => stripe });
    orders = h.app.get(CardShowOrdersService);
    boletos = h.app.get(CardShowBoletosService);
    tokens = h.app.get(CardShowTokensService);
  });
  afterEach(wipe);
  afterAll(async () => {
    await h.close();
  });

  describe('CSB-5 — el precio es del servidor y queda congelado', () => {
    it('201 con el total calculado, número CS-, precio y escalón por boleto, PaymentIntent solo tarjeta sin datos personales', async () => {
      const ev = await mkEvent();
      const [sat, sun] = ev.days.map((d) => d.id);
      const r = await post(body({ kind: 'day', eventId: ev.id, attendees: [person({ dayIds: [sat, sun] }), person({ firstName: 'Beto', dayIds: [sat] })], expectedTotalCents: 18000 }));
      expect([r.status, r.body.totalCents, r.body.reservedUntil]).toEqual([201, 18000, null]);
      expect(r.body.number).toMatch(/^CS-\d{6,}$/);
      const order = await h.prisma.cardShowTicketOrder.findUniqueOrThrow({ where: { id: r.body.orderId }, include: { tickets: true } });
      expect([order.status, order.kind, order.totalCents, order.buyerPhone, order.paidAt, order.paymentMethod]).toEqual(['pending', 'day', 18000, '5500000000', null, null]);
      expect(order.tickets.map((t) => [t.status, t.priceTier, t.entryPriceCents])).toEqual(Array(3).fill(['reserved', 'early', 6000]));
      expect(order.tickets.map((t) => t.dayId).sort()).toEqual([sat, sat, sun].sort());
      expect(stripe.calls).toHaveLength(1);
      expect(stripe.calls[0].params).toEqual({ amount: 18000, currency: 'mxn', payment_method_types: ['card'], metadata: { kind: 'card_show', orderId: order.id } });
      expect(stripe.calls[0].key).toBe(`pi-cs-${order.id}`);
      expect([order.stripePaymentIntentId, r.body.clientSecret]).toEqual([stripe.calls[0].id, `${stripe.calls[0].id}_secret_test`]);

      // Congelado: subir el precio no toca la compra.
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { earlyPriceCents: 9000 } });
      const again = await h.prisma.cardShowTicketOrder.findUniqueOrThrow({ where: { id: order.id }, include: { tickets: true } });
      expect([again.totalCents, again.tickets.map((t) => t.entryPriceCents)]).toEqual([18000, [6000, 6000, 6000]]);
    });

    it('precio cambiado antes de enviar ⇒ 409 CS_TOTAL_CHANGED con el nuevo, 0 compras y 0 PaymentIntent', async () => {
      const ev = await mkEvent();
      await mkSeason();
      const sat = ev.days[0].id;
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { earlyPriceCents: 7000 } });
      const r = await post(dayBody(ev, [sat], 6000));
      expect([r.status, codeOf(r), detailsOf(r)]).toEqual([409, 'CS_TOTAL_CHANGED', { totalCents: 7000, tier: 'early' }]);
      const low = await post(dayBody(ev, [sat], 1000));
      expect([low.status, codeOf(low)]).toEqual([409, 'CS_TOTAL_CHANGED']);
      const pass = await post(passBody(ev, { expectedTotalCents: 1000 }));
      expect([pass.status, codeOf(pass), detailsOf(pass)]).toEqual([409, 'CS_TOTAL_CHANGED', { totalCents: 15000 }]);
      expect([await ofEvent(), stripe.calls.length]).toEqual([[0, 0, 0], 0]);
    });

    it('cuerpo estricto: `pass` con dayIds, `day` sin ellos, torneos, precio o edad en el cuerpo ⇒ 400 y nada escrito', async () => {
      const ev = await mkEvent();
      await mkSeason();
      const sat = ev.days[0].id;
      const cases: [string, Record<string, unknown>][] = [
        ['pass con dayIds', passBody(ev, { attendees: [person({ dayIds: [sat] })] })],
        ['pass con dayIds vacío', passBody(ev, { attendees: [person({ dayIds: [] })] })],
        ['day sin dayIds', body({ kind: 'day', eventId: ev.id, attendees: [person()], expectedTotalCents: 6000 })],
        ['pass sin expectedOnCancel', passBody(ev, { expectedOnCancel: undefined })],
        ['torneos en el cuerpo', dayBody(ev, [sat], 6000, { tournaments: [] })],
        ['torneos en el asistente', dayBody(ev, [sat], 6000, { attendees: [person({ dayIds: [sat], tournaments: [] })] })],
        ['precio del cliente', dayBody(ev, [sat], 6000, { totalCents: 1000 })],
        ['nacimiento', dayBody(ev, [sat], 6000, { attendees: [person({ dayIds: [sat], birthDate: '2020-01-01' })] })],
        ['correo de asistente', dayBody(ev, [sat], 6000, { attendees: [person({ dayIds: [sat], email: 'x@csb.local' })] })],
        ['sin consentimiento', dayBody(ev, [sat], 6000, { consent: false })],
        ['nombre con enlace', dayBody(ev, [sat], 6000, { attendees: [person({ firstName: 'http://x', dayIds: [sat] })] })],
        ['día repetido', dayBody(ev, [sat, sat], 12000)],
        ['día ajeno', dayBody(ev, [randomUUID()], 6000)],
        ['pagador doble', dayBody(ev, [sat], 6000, { payer: { attendeeIndex: 0, firstName: 'Ana', lastName: 'Prueba' } })],
        ['pagador fuera de rango', dayBody(ev, [sat], 6000, { payer: { attendeeIndex: 3 } })],
      ];
      for (const [name, json] of cases) {
        const r = await post(json);
        expect([name, r.status, codeOf(r)]).toEqual([name, 400, 'VALIDATION_ERROR']);
      }
      expect([await ofEvent(), stripe.calls.length]).toEqual([[0, 0, 0], 0]);
    });

    it('menores 12–17 con autorización (boleto y pase); sin ella, pagador menor o teléfono malo ⇒ 400 con su código', async () => {
      const ev = await mkEvent();
      await mkSeason();
      const sat = ev.days[0].id;
      const minor = { firstName: 'Caro', lastName: 'Prueba', isMinor: true };
      const rows: [Record<string, unknown>, string][] = [
        [dayBody(ev, [sat], 6000, { attendees: [{ ...minor, dayIds: [sat] }] }), 'GUARDIAN_CONSENT_REQUIRED'],
        [passBody(ev, { attendees: [minor] }), 'GUARDIAN_CONSENT_REQUIRED'],
        [passBody(ev, { attendees: [{ ...minor, guardianConsent: true }] }), 'CS_PAYER_MINOR'],
        [dayBody(ev, [sat], 6000, { phone: '123' }), 'PHONE_INVALID'],
      ];
      for (const [json, code] of rows) {
        const r = await post(json);
        expect([r.status, codeOf(r)]).toEqual([400, code]);
      }
      const ok = await post(passBody(ev, { attendees: [{ ...minor, guardianConsent: true }], payer: { firstName: 'Dora', lastName: 'Prueba' } }));
      expect(ok.status).toBe(201);
      const pass = await h.prisma.cardShowPass.findFirstOrThrow({ where: { orderId: ok.body.orderId } });
      expect([pass.isMinor, pass.guardianConsentAt !== null, pass.priceCents, pass.onCancel, pass.status]).toEqual([true, true, 15000, 'share', 'reserved']);
    });

    it('venta apagada, sin anunciar o fuera de ventana ⇒ CS_NOT_ON_SALE; día ya cerrado ⇒ CS_DAY_CLOSED; más de maxPerOrder ⇒ 400', async () => {
      const off = await mkEvent({ onlineSalesEnabled: false });
      const hidden = await mkEvent({ announceAt: null });
      const early = await mkEvent({ salesOpenAt: new Date(Date.now() + DAY_MS) });
      for (const ev of [off, hidden, early]) {
        const r = await post(dayBody(ev, [ev.days[0].id], 6000));
        expect([r.status, codeOf(r)]).toEqual([409, 'CS_NOT_ON_SALE']);
      }
      const gone = await post(dayBody({ ...off, id: randomUUID() }, [off.days[0].id], 6000));
      expect([gone.status, codeOf(gone)]).toEqual([409, 'CS_NOT_ON_SALE']);

      const live = await mkEvent({}, [{ date: '2027-04-17' }, { date: '2027-04-18' }]);
      const now = mx('2027-04-17T20:00:00');
      const closed = dayBody(live, [live.days[0].id], 10000, {}, now);
      await expect(create(closed, now)).rejects.toMatchObject({ code: 'CS_DAY_CLOSED', details: { dayId: live.days[0].id } });
      expect((await create(dayBody(live, [live.days[1].id], 10000, {}, now), now)).order.totalCents).toBe(10000);

      const two = await mkEvent({ maxPerOrder: 1 });
      const many = await post(dayBody(two, two.days.map((d) => d.id), 12000));
      expect([many.status, codeOf(many)]).toEqual([400, 'VALIDATION_ERROR']);
    });
  });

  describe('CSB-7 — idempotencia por clientKey y cuerpo', () => {
    it('mismo clientKey 2 veces en paralelo ⇒ 1 compra, 1 PaymentIntent, mismo token (201 y 200)', async () => {
      const ev = await mkEvent({ entryCapacity: 50 });
      const json = dayBody(ev, [ev.days[0].id], 6000);
      const [a, b] = await Promise.all([post(json), post(json)]);
      expect([a.status, b.status].sort()).toEqual([200, 201]);
      expect([a.body.orderId, a.body.accessToken, a.body.number]).toEqual([b.body.orderId, b.body.accessToken, b.body.number]);
      expect([await ofEvent(), stripe.calls.length]).toEqual([[1, 1, 0], 1]);
    });

    it('repetirla tras cambiar precio y apagar la venta ⇒ 200 la misma; otro cuerpo ⇒ 409 CONFLICT', async () => {
      const ev = await mkEvent({ entryCapacity: 50 });
      const json = dayBody(ev, [ev.days[0].id], 6000);
      const first = await post(json);
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { earlyPriceCents: 9000, onlineSalesEnabled: false } });
      // El formulario puede renovarse (recarga) sin cambiar la compra.
      const again = await post({ ...json, formToken: tokens.issueFormToken('leads', Date.now() - 3000) });
      expect([first.status, again.status, again.body]).toEqual([201, 200, first.body]);
      for (const change of [{ phone: '55 1111 1111' }, { email: `${RUN}-otro@csb.local` }, { attendees: [person({ firstName: 'Beto', dayIds: [ev.days[0].id] })] }, { expectedTotalCents: 9000 }]) {
        const other = await post({ ...json, ...change });
        expect([Object.keys(change)[0], other.status, codeOf(other)]).toEqual([Object.keys(change)[0], 409, 'CONFLICT']);
      }
      expect([await ofEvent(), stripe.calls.length]).toEqual([[1, 1, 0], 1]);
    });

    it('si Stripe falla al crear ⇒ 503, el lugar queda apartado y el mismo clientKey lo completa sin duplicar', async () => {
      const ev = await mkEvent({ entryCapacity: 1 });
      const json = dayBody(ev, [ev.days[0].id], 6000);
      stripe.failNext = true;
      const down = await post(json);
      expect([down.status, codeOf(down)]).toEqual([503, 'PAYMENT_PROVIDER_UNAVAILABLE']);
      const retry = await post(json);
      expect([retry.status, retry.body.clientSecret]).toEqual([200, `${stripe.calls[0].id}_secret_test`]);
      expect([await ofEvent(), stripe.calls.length]).toEqual([[1, 1, 0], 1]);
    });
  });

  describe('CSB-8 — el cupo es por día, con candado', () => {
    it('cupo 1 del primer día y 20 compras a la vez ⇒ 1 `201` y 19 CS_SOLD_OUT; el otro día intacto; el pase no lo consume', async () => {
      const ev = await mkEvent({ entryCapacity: 1 });
      await mkSeason();
      const [sat, sun] = ev.days.map((d) => d.id);
      expect((await post(passBody(ev))).status).toBe(201);
      const results = await Promise.all(Array.from({ length: 20 }, () => post(dayBody(ev, [sat], 6000))));
      const tally = results.map((r) => (r.status === 201 ? '201' : `${r.status} ${codeOf(r)}`)).sort();
      expect(tally).toEqual(['201', ...Array(19).fill('409 CS_SOLD_OUT')]);
      expect(detailsOf(results.find((r) => r.status === 409)!)).toEqual({ dayId: sat, left: 0, pending: true });
      expect(await h.prisma.cardShowTicket.count({ where: { dayId: sat } })).toBe(1);
      const sunday = await post(dayBody(ev, [sun], 6000));
      expect(sunday.status).toBe(201);
      expect(new Date(sunday.body.reservedUntil!).getTime() - Date.now()).toBeGreaterThan(14 * 60_000);
      // El pase + los dos ganadores: ninguna compra rechazada dejó PaymentIntent.
      expect(stripe.calls).toHaveLength(3);
    });

    it('el apartado vencido libera el lugar; sin cupo no hay reloj, y si luego se pone cupo esa compra ocupa hasta los 60 min', async () => {
      const ev = await mkEvent({ entryCapacity: 1 }, [{ date: '2027-04-17' }]);
      const sat = ev.days[0].id;
      const t0 = mx('2027-02-01T12:00:00');
      const at = (now: number) => failure(create(dayBody(ev, [sat], 6000, {}, now), now));
      expect((await create(dayBody(ev, [sat], 6000, {}, t0), t0)).order.reservedUntil).toBe(new Date(t0 + 15 * 60_000).toISOString());
      expect(await at(t0 + 15 * 60_000 - 1000)).toBe('CS_SOLD_OUT');
      expect(await at(t0 + 15 * 60_000)).toBe('ok');

      const free = await mkEvent({}, [{ date: '2027-04-17' }]);
      const day = free.days[0].id;
      expect((await create(dayBody(free, [day], 6000, {}, t0), t0)).order.reservedUntil).toBeNull();
      await h.prisma.cardShowEvent.update({ where: { id: free.id }, data: { entryCapacity: 1 } });
      expect(await failure(create(dayBody(free, [day], 6000, {}, t0 + 59 * 60_000), t0 + 59 * 60_000))).toBe('CS_SOLD_OUT');
      expect((await boletos.offer(t0 + 59 * 60_000)).days[0].left).toBeDefined();
      expect(await failure(create(dayBody(free, [day], 6000, {}, t0 + 60 * 60_000), t0 + 60 * 60_000))).toBe('ok');
    });
  });

  describe('CSB-9 — los 200 pases, con candado', () => {
    /** 199 ocupados: 180 `valid` y 19 apartados vigentes; además 5 apartados VENCIDOS, que no cuentan. */
    const fill = async (ev: Ev, seasonId: string) => {
      const seed = async (n: number, status: 'valid' | 'reserved', reservedUntil: Date) => {
        const id = randomUUID();
        await h.prisma.cardShowTicketOrder.create({
          data: {
            id, number: `${RUN}-s${++seq}`, eventId: ev.id, kind: 'pass', buyerFirstName: 'Sem', buyerLastName: 'Prueba', buyerPhone: '5500000000',
            buyerEmail: `${RUN}-s${seq}@csb.local`, mailboxHmac: `${RUN}-mb-${seq}`, totalCents: 15000 * n, status: status === 'valid' ? 'paid' : 'pending',
            reservedUntil, consentAt: new Date(), privacyVersion: 'x', clientKey: `${RUN}-s-${seq}`, accessTokenHash: 'x',
            passes: { create: Array.from({ length: n }, (_, i) => ({ seasonId, firstName: 'Sem', lastName: 'Prueba', nameNorm: 'sem prueba', priceCents: 15000, onCancel: 'share' as const, status, codeHash: `${id}-${i}` })) },
          },
        });
      };
      // §12.1: con R ≤ 20 lo apartado sigue topando (con R > 20 habría compra sin apartado, CSB-69).
      await seed(180, 'valid', new Date(Date.now() - DAY_MS));
      await seed(19, 'reserved', new Date(Date.now() + 10 * 60_000));
      await seed(5, 'reserved', new Date(Date.now() - 1000));
    };

    it('199 pases y 20 compras a la vez ⇒ 1 `201` y 19 CS_SOLD_OUT; nunca 201 pases', async () => {
      const ev = await mkEvent({ entryCapacity: 1 });
      const season = await mkSeason();
      await fill(ev, season.id);
      const two = await post(passBody(ev, { attendees: [person(), person({ firstName: 'Beto' })], expectedTotalCents: 30000 }));
      expect([two.status, codeOf(two), detailsOf(two)]).toEqual([409, 'CS_SOLD_OUT', { left: 1, pending: false }]);
      const results = await Promise.all(Array.from({ length: 20 }, () => post(passBody(ev))));
      const tally = results.map((r) => (r.status === 201 ? '201' : `${r.status} ${codeOf(r)}`)).sort();
      expect(tally).toEqual(['201', ...Array(19).fill('409 CS_SOLD_OUT')]);
      const taken = await h.prisma.cardShowPass.count({ where: { seasonId: season.id, OR: [{ status: 'valid' }, { status: 'reserved', order: { reservedUntil: { gt: new Date() } } }] } });
      expect([taken, stripe.calls.length]).toEqual([200, 1]);
    });

    it('cuelga de la primera edición (otra ⇒ 400); regla de cancelación distinta ⇒ CS_TERMS_CHANGED; 3 pases = 3 códigos', async () => {
      const first = await mkEvent();
      const later = await mkEvent({}, [{ date: LATER }]);
      await mkSeason({ salesLastDay: new Date(`${SECOND}T00:00:00Z`) });
      const offer = await boletos.offer();
      expect([offer.eventId, offer.pass!.eventId]).toEqual([first.id, first.id]);
      expect(later.days[0].date.getUTCFullYear()).toBe(YEAR); // sin esto la comprobación siguiente no diría nada
      const other = await post(passBody(later));
      expect([other.status, codeOf(other)]).toEqual([400, 'VALIDATION_ERROR']);
      const terms = await post(passBody(first, { expectedOnCancel: 'all' }));
      expect([terms.status, codeOf(terms), detailsOf(terms)]).toEqual([409, 'CS_TERMS_CHANGED', { onCancel: 'share' }]);
      const three = await post(passBody(first, { attendees: [person(), person({ firstName: 'Beto' }), person({ firstName: 'Caro' })], expectedTotalCents: 45000 }));
      expect([three.status, three.body.totalCents]).toEqual([201, 45000]);
      const passes = await h.prisma.cardShowPass.findMany({ where: { orderId: three.body.orderId } });
      expect(new Set(passes.map((p) => p.codeHash)).size).toBe(3);
    });
  });

  describe('CSB-15 — último día de venta del pase, al comprar', () => {
    const APRIL = [{ date: '2027-04-17' }, { date: '2027-04-18' }];
    const buy = async (ev: Ev, local: string) => failure(create(passBody(ev, {}, mx(local)), mx(local)));

    it('hasta el `closesAt` de la primera edición; cancelada no se alarga a la siguiente', async () => {
      const april = await mkEvent({}, APRIL);
      await mkEvent({}, [{ date: '2027-08-07' }]);
      await mkSeason({ salesOpenAt: new Date(mx('2027-01-15T00:00:00')) }, 2027);
      expect(await buy(april, '2027-01-14T23:59:59')).toBe('CS_NOT_ON_SALE');
      expect(await buy(april, '2027-04-18T19:59:59')).toBe('ok');
      expect(await buy(april, '2027-04-18T20:00:00')).toBe('CS_NOT_ON_SALE');
      await h.prisma.cardShowEvent.update({ where: { id: april.id }, data: { cancelledAt: new Date(mx('2027-03-01T00:00:00')) } });
      expect(await buy(april, '2027-04-10T12:00:00')).toBe('CS_NOT_ON_SALE');
      expect(await buy(april, '2027-05-10T12:00:00')).toBe('CS_NOT_ON_SALE');
    });

    it('con fecha fija: hasta las 23:59:59 de ese día en la zona de la temporada (en UTC ya es el siguiente); a las 00:00 no', async () => {
      const april = await mkEvent({}, APRIL);
      await mkSeason({ salesOpenAt: new Date(mx('2027-01-15T00:00:00')), salesLastDay: new Date('2027-05-01T00:00:00Z') }, 2027);
      expect(await buy(april, '2027-05-01T23:59:59')).toBe('ok');
      expect(await buy(april, '2027-05-02T00:00:00')).toBe('CS_NOT_ON_SALE');
    });
  });

  describe('CSB-12 — código y token: ni en claro en la base, ni en logs, ni en Stripe', () => {
    it('solo el hash se guarda; `GET` sin token o con otro ⇒ 404; los códigos salen solo con la compra pagada', async () => {
      const ev = await mkEvent({ entryCapacity: 50 });
      await mkSeason();
      const out: string[] = [];
      const spies = [process.stdout, process.stderr].map((s) =>
        jest.spyOn(s, 'write').mockImplementation(((chunk: unknown) => {
          out.push(String(chunk));
          return true;
        }) as never),
      );
      const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => jest.spyOn(console, m).mockImplementation((...a: unknown[]) => void out.push(a.map(String).join(' '))));
      const secrets: string[] = [];
      let day: Created;
      let pass: Created;
      let pending: unknown;
      let paidView: { tickets: { code: string }[] };
      let paidPass: { tickets: { code: string; used: number; entries: number }[] };
      let denied: number[];
      try {
        const email = `${RUN}-vista@csb.local`;
        day = (await post(dayBody(ev, [ev.days[0].id], 6000, { email }))).body;
        pass = (await post(passBody(ev))).body;
        const r = await view(day.orderId, day.accessToken);
        expect(r.status).toBe(200);
        pending = r.body;
        denied = [
          (await view(day.orderId)).status,
          (await view(day.orderId, pass.accessToken)).status,
          (await view(day.orderId, `${day.accessToken}x`)).status,
          (await view(randomUUID(), day.accessToken)).status,
          (await view('no-es-uuid', day.accessToken)).status,
        ];
        await h.prisma.cardShowTicketOrder.updateMany({ where: { id: { in: [day.orderId, pass.orderId] } }, data: { status: 'paid' } });
        paidView = (await view(day.orderId, day.accessToken)).body as typeof paidView;
        paidPass = (await view(pass.orderId, pass.accessToken)).body as typeof paidPass;
      } finally {
        [...spies, ...consoles].forEach((s) => s.mockRestore());
      }
      expect(denied).toEqual([404, 404, 404, 404, 404]);
      expect(pending).toEqual({
        number: day.number,
        status: 'pending',
        kind: 'day',
        autoRefund: false,
        totalCents: 6000,
        buyerEmailMasked: expect.stringContaining('***'),
        tickets: [{ label: 'Ana Prueba', date: FIRST, tier: 'early', code: null, status: 'reserved' }],
      });
      expect(paidPass.tickets).toEqual([{ label: 'Ana Prueba', code: expect.any(String), status: 'reserved', used: 0, entries: 3 }]);

      const ticket = await h.prisma.cardShowTicket.findFirstOrThrow({ where: { orderId: day.orderId } });
      const thePass = await h.prisma.cardShowPass.findFirstOrThrow({ where: { orderId: pass.orderId } });
      secrets.push(paidView.tickets[0].code, paidPass.tickets[0].code, day.accessToken, pass.accessToken);
      // 128 bits en base64url, derivados del id: el reenvío puede recalcularlos.
      expect(secrets.map((s) => s.length)).toEqual([22, 22, 22, 22]);
      expect(secrets.slice(0, 2)).toEqual([tokens.ticketCode(ticket.id), tokens.passCode(thePass.id)]);
      expect([ticket.codeHash, thePass.codeHash]).toEqual(secrets.slice(0, 2).map((s) => CardShowTokensService.hash(s)));

      const rows = await h.prisma.cardShowTicketOrder.findMany({ where: { id: { in: [day.orderId, pass.orderId] } }, include: { tickets: true, passes: true } });
      const stored = JSON.stringify(rows) + JSON.stringify(await h.prisma.auditLog.findMany({ where: { entityId: { in: [day.orderId, pass.orderId] } } }));
      const sent = JSON.stringify(stripe.calls);
      const logged = out.join('\n');
      for (const s of secrets) {
        expect([stored.includes(s), sent.includes(s), logged.includes(s)]).toEqual([false, false, false]);
      }
      for (const personal of [`${RUN}-vista@csb.local`, 'Prueba', '5500000000']) expect(sent).not.toContain(personal);
    });
  });

  describe('CSB-27 — con ventas vivas no se retira el anuncio', () => {
    const patch = (ev: Ev, json: Record<string, unknown>) => h.api('PATCH', `/admin/card-show/events/${ev.id}`, { token: admin, json: { version: 1, ...json } });
    const putDays = (ev: Ev, dates: string[]) => h.api('PUT', `/admin/card-show/events/${ev.id}/days`, { token: admin, json: { days: dates.map((date) => ({ date, opensAt: '10:00', closesAt: '20:00' })) } });
    const nextYear = [`${YEAR + 1}-03-06`, `${YEAR + 1}-03-07`];
    const announced = async (id: string) => (await h.prisma.cardShowEvent.findUniqueOrThrow({ where: { id } })).announceAt !== null;

    it('boleto vivo ⇒ retirar o posponer el anuncio 409; vencido o reembolsado ⇒ pasa', async () => {
      const ev = await mkEvent({ entryCapacity: 5 });
      const r = await post(dayBody(ev, [ev.days[0].id], 6000));
      expect(r.status).toBe(201);
      for (const announceAt of [null, new Date(Date.now() + 30 * DAY_MS).toISOString()]) {
        const no = await patch(ev, { announceAt });
        expect([announceAt, no.status, codeOf(no)]).toEqual([announceAt, 409, 'CS_EVENT_HAS_SALES']);
      }
      const moved = await putDays(ev, nextYear);
      expect([moved.status, codeOf(moved)]).toEqual([409, 'CS_EVENT_HAS_SALES']);
      await h.prisma.cardShowTicketOrder.update({ where: { id: r.body.orderId }, data: { reservedUntil: new Date(Date.now() - 1000) } });
      expect((await patch(ev, { announceAt: null })).status).toBe(200);

      const sold = await mkEvent({ announceAt: new Date('2026-02-01T00:00:00Z') });
      const s = await post(dayBody(sold, [sold.days[0].id], 6000));
      await h.prisma.cardShowTicket.updateMany({ where: { orderId: s.body.orderId }, data: { status: 'valid' } });
      expect((await patch(sold, { announceAt: null })).status).toBe(409);
      await h.prisma.cardShowTicket.updateMany({ where: { orderId: s.body.orderId }, data: { status: 'refunded' } });
      expect((await patch(sold, { announceAt: null })).status).toBe(200);
    });

    it('pase vivo ⇒ ninguna edición anunciada de ese año se retira ni cambia de año', async () => {
      const first = await mkEvent();
      const later = await mkEvent({}, [{ date: LATER }]);
      await mkSeason();
      expect((await post(passBody(first))).status).toBe(201);
      expect(later.days[0].date.getUTCFullYear()).toBe(YEAR);
      for (const ev of [first, later]) {
        const no = await patch(ev, { announceAt: null });
        expect([no.status, codeOf(no)]).toEqual([409, 'CS_EVENT_HAS_SALES']);
        const moved = await putDays(ev, nextYear);
        expect([moved.status, codeOf(moved)]).toEqual([409, 'CS_EVENT_HAS_SALES']);
      }
      await h.prisma.cardShowPass.updateMany({ where: { order: { eventId: first.id } }, data: { status: 'refunded' } });
      // Solo un evento vigente a la vez (regla de §CARDSHOW-EVENTOS): la otra edición sale de en medio por la base.
      await h.prisma.cardShowEvent.update({ where: { id: later.id }, data: { announceAt: null } });
      const free = await putDays(first, nextYear);
      expect([free.status, codeOf(free)]).toEqual([200, undefined]);
    });

    it('compra y retiro del anuncio a la par: nunca pasan los dos (10 rondas de boleto y 10 de pase)', async () => {
      for (const kind of ['day', 'pass'] as const) {
        for (let i = 0; i < 10; i++) {
          const ev = await mkEvent();
          if (kind === 'pass') await mkSeason();
          const [buy, hide] = await Promise.all([post(kind === 'day' ? dayBody(ev, [ev.days[0].id], 6000) : passBody(ev)), patch(ev, { announceAt: null })]);
          const both = buy.status === 201 && !(await announced(ev.id));
          expect([kind, i, both, [201, 409].includes(buy.status), [200, 409].includes(hide.status)]).toEqual([kind, i, false, true, true]);
          await wipe();
        }
      }
    });
  });

  describe('§12.3 — `holdSeconds`: lo que le queda al apartado, por el reloj del servidor', () => {
    it('compra nueva ⇒ 900; repetida 10 min después ⇒ 300; pasado el plazo ⇒ 0; sin cupo ⇒ null; también por HTTP', async () => {
      const ev = await mkEvent({ entryCapacity: 5 }, [{ date: '2027-04-17' }]);
      const t0 = mx('2027-02-01T12:00:00');
      const json = dayBody(ev, [ev.days[0].id], 6000, {}, t0);
      // El reloj inyectado manda; solo se le suma lo que tarda la propia petición (nunca da de más).
      const left = async (now: number) => (await create(json, now)).order.holdSeconds;
      const between = (v: number | null, max: number) => {
        expect(v).not.toBeNull();
        expect(v!).toBeLessThanOrEqual(max);
        expect(v!).toBeGreaterThanOrEqual(max - 5);
      };
      between(await left(t0), 900);
      between(await left(t0 + 10 * 60_000), 300);
      expect(await left(t0 + 20 * 60_000)).toBe(0);

      const free = await mkEvent({}, [{ date: '2027-04-17' }]);
      expect((await create(dayBody(free, [free.days[0].id], 6000, {}, t0), t0)).order.holdSeconds).toBeNull();

      const live = await mkEvent({ entryCapacity: 5 });
      const r = await post(dayBody(live, [live.days[0].id], 6000));
      expect(r.status).toBe(201);
      between((r.body as unknown as { holdSeconds: number }).holdSeconds, 900);
    });
  });

  describe('CSB-75 — la fila de compras no agota la base (pool de 5)', () => {
    it('200 compras a la vez ⇒ nunca más de 2 transacciones de creación, sin 500, la tienda responde < 1 s y el exceso es 503 CS_BUSY sin fila', async () => {
      expect(process.env.DATABASE_URL).toContain('connection_limit=5');
      const ev = await mkEvent();
      const sat = ev.days[0].id;
      const prisma = h.app.get(PrismaService) as unknown as { $transaction: (...a: unknown[]) => Promise<unknown> };
      const original = prisma.$transaction;
      let current = 0;
      let max = 0;
      prisma.$transaction = async function (this: unknown, ...args: unknown[]) {
        current += 1;
        max = Math.max(max, current);
        try {
          return await original.apply(this, args);
        } finally {
          current -= 1;
        }
      };
      try {
        const burst = Promise.all(Array.from({ length: 200 }, () => post(dayBody(ev, [sat], 6000))));
        await new Promise((r) => setTimeout(r, 200));
        const t = Date.now();
        const store = await h.api('GET', '/card-show/offer');
        const storeMs = Date.now() - t;
        const results = await burst;
        const tally: Record<string, number> = {};
        for (const r of results) {
          const k = r.status === 201 ? '201' : `${r.status} ${codeOf(r)}`;
          tally[k] = (tally[k] ?? 0) + 1;
        }
        expect(Object.keys(tally).sort()).toEqual(['201', '503 CS_BUSY']);
        expect(max).toBeLessThanOrEqual(2);
        expect([store.status, storeMs < 1000]).toEqual([200, true]);
        const busy = results.find((r) => r.status === 503)!;
        expect(busy.headers['retry-after']).toBe('5');
        expect(await ofEvent()).toEqual([tally['201'], tally['201'], 0]);
      } finally {
        prisma.$transaction = original;
      }
    }, 90_000);
  });

  describe('§5 — límites y antibot', () => {
    it('honeypot, formulario falsificado, demasiado rápido o vencido ⇒ 400 y nada escrito', async () => {
      const ev = await mkEvent();
      const sat = ev.days[0].id;
      const rows: [Record<string, unknown>, string][] = [
        [{ website: 'x' }, 'VALIDATION_ERROR'],
        [{ formToken: 'a.b' }, 'VALIDATION_ERROR'],
        [{ formToken: tokens.issueFormToken('players', Date.now() - 5000) }, 'VALIDATION_ERROR'],
        [{ formToken: tokens.issueFormToken('leads') }, 'VALIDATION_ERROR'],
        [{ formToken: tokens.issueFormToken('leads', Date.now() - 3 * 3600_000) }, 'FORM_EXPIRED'],
      ];
      for (const [over, code] of rows) {
        const r = await post(dayBody(ev, [sat], 6000, over));
        expect([r.status, codeOf(r)]).toEqual([400, code]);
      }
      expect([await ofEvent(), stripe.calls.length]).toEqual([[0, 0, 0], 0]);
    });

    it('el 6.º boleto del mismo buzón ⇒ 409 CS_ACCOUNT_LIMIT (§12.1), también si llegan a la vez', async () => {
      const ev = await mkEvent();
      const sat = ev.days[0].id;
      const email = `${RUN}-buzon@csb.local`;
      const results = await Promise.all(Array.from({ length: 8 }, (_, i) => post(dayBody(ev, [sat], 6000, { email: i % 2 ? email : `${RUN}-buzon+${i}@csb.local` }))));
      expect(results.map((r) => r.status).sort()).toEqual([201, 201, 201, 201, 201, 409, 409, 409]);
      expect(results.filter((r) => r.status === 409).map(codeOf)).toEqual(Array(3).fill('CS_ACCOUNT_LIMIT'));
      expect(await ofEvent()).toEqual([5, 5, 0]);
    });

    it('la 301.ª compra en 10 min desde la misma IP ⇒ 429 (§12.1 c)', async () => {
      const from = ip();
      const statuses: number[] = [];
      for (let i = 0; i < 301; i++) statuses.push((await post(body({ kind: 'day', eventId: randomUUID(), attendees: [person({ dayIds: [randomUUID()] })], expectedTotalCents: 6000 }), from)).status);
      expect(statuses.slice(0, 300)).toEqual(Array(300).fill(409));
      expect(statuses[300]).toBe(429);
    });
  });
});
