/**
 * card-show-puerta-arreglos.e2e-spec.ts — §CARDSHOW-PUERTA §11 (arreglos tras compuertas, CSB-92 a 99) contra Postgres real.
 * Reloj inyectado (fechas de 2033). Stripe: el doble local. Datos inventados.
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
import { CardShowTokensService } from '../../src/modules/card-show/card-show-tokens.service';
import { todayInTz } from '../../src/modules/card-show/eventos/event-time.util';
import { MOSTRADOR_CONFIG_KEY } from '../../src/modules/card-show/card-show.constants';
import { taxBaseCentsOf } from '../../src/common/money';

jest.setTimeout(180_000);

const RUN = `fix${randomBytes(3).toString('hex')}`;
const mx = (day: string, hhmm: string): number => Date.parse(`${day}T${hhmm}:00-06:00`);
const MIN = 60_000;
const SAT = '2033-04-16';
const SUN = '2033-04-17';
const NOON = mx(SAT, '12:00');
const H = 'x-mostrador-token';

describe('§CARDSHOW-PUERTA §11 — arreglos tras compuertas', () => {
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
  const cut = (dayId: string, countedCents: number, over: Record<string, unknown> = {}, now = NOON) =>
    door.closeCut({ dayId, countedCents, closedByName: 'Cajera Inventada', clientKey: randomUUID(), ...over } as never, now);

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

  /** El cliente confirma en su celular el cobro que ya tenía en pantalla. Stripe no deja confirmar uno cancelado. */
  const confirm = async (orderId: string, piId: string, now: number): Promise<boolean> => {
    const pi = stripe.get(piId);
    if (pi.status === 'canceled') return false;
    pi.status = 'succeeded';
    await settlement.settlePaid(orderId, { id: pi.id, amount: pi.amount, amount_received: pi.amount, currency: pi.currency }, now);
    return true;
  };
  const withIntent = async (now = NOON) => {
    const o = await sold(1, now);
    await door.pay(o.orderId, o.accessToken, now);
    return { ...o, pi: (await row(o.orderId)).stripePaymentIntentId as string };
  };
  /** Lo que la tienda se queda por tarjeta: cobrado menos devuelto. */
  const cardKept = (): number =>
    [...stripe.intents.values()].filter((i) => i.status === 'succeeded').reduce((a, i) => a + i.amount, 0) -
    stripe.refundRows.reduce((a, r) => a + r.amount, 0);
  const EXPIRY = NOON + 15 * MIN;

  describe('§11.1 CSP-S2: la compra de puerta vencida por reloj está muerta (CSB-92, CSB-93)', () => {
    it('vencida con cobro pendiente, SIN el trabajo: `cash` cancela el cobro; recaptura en efectivo y confirmar el viejo ⇒ un solo cobro (N=30)', async () => {
      await mkEvent();
      const tally = { doubles: 0, live: 0, arrived: 0 };
      const N = 30;
      for (let i = 0; i < N; i++) {
        const old = await withIntent();
        expect(await code(door.cash(old.orderId, undefined, EXPIRY + i))).toBe('409 CS_ORDER_CLOSED null');
        const again = await cashSale(1, EXPIRY + i);
        await confirm(old.orderId, old.pi, EXPIRY + i);
        const [a, b] = [await row(old.orderId), await row(again.orderId)];
        if (a.status === 'paid') tally.doubles++;
        if (stripe.get(old.pi).status !== 'canceled') tally.live++;
        expect(b.paymentMethod).toBe('cash');
        if (a.tickets.some((t) => t.arrivals.length > 0)) tally.arrived++;
      }
      expect(tally).toEqual({ doubles: 0, live: 0, arrived: 0 });
      expect(cardKept()).toBe(0);
    });

    it('Stripe ya había cobrado (sin aviso todavía) ⇒ `cash` `409`; al asentarse: 1 reembolso, la vieja no queda `paid` ni con llegada', async () => {
      await mkEvent();
      const old = await withIntent();
      stripe.get(old.pi).status = 'succeeded';
      expect(await code(door.cash(old.orderId, undefined, EXPIRY))).toBe('409 CS_ORDER_CLOSED null');
      await cashSale(1, EXPIRY);
      await confirm(old.orderId, old.pi, EXPIRY);
      const a = await row(old.orderId);
      expect(a.status).toBe('refunded');
      expect(a.paidAt).toBeNull();
      expect(a.tickets.map((t) => [t.status, t.arrivals.length])).toEqual([['refunded', 0]]);
      expect(a.refunds.map((r) => [r.source, r.amountCents])).toEqual([['auto', 10000]]);
      expect(stripe.refundCreates).toHaveLength(1);
      expect(cardKept()).toBe(0);
    });

    it('con Stripe sin responder `cash` contesta `409` igual, sin cobrar; el cobro que entre después se devuelve', async () => {
      await mkEvent();
      const old = await withIntent();
      stripe.cancelDown = true;
      expect(await code(door.cash(old.orderId, undefined, EXPIRY))).toBe('409 CS_ORDER_CLOSED null');
      expect((await row(old.orderId)).paymentMethod).toBeNull();
      stripe.cancelDown = false;
      await confirm(old.orderId, old.pi, EXPIRY + MIN);
      expect((await row(old.orderId)).status).toBe('refunded');
      expect(cardKept()).toBe(0);
    });

    it.each(['conciliación', 'trabajo de vencimiento'])('pago tardío con lugar y día abierto, visto por %s ⇒ reembolso `auto`', async (via) => {
      await mkEvent();
      const old = await withIntent();
      stripe.get(old.pi).status = 'succeeded';
      if (via === 'conciliación') await jobs.reconcile(EXPIRY);
      else await jobs.expireOrders(EXPIRY);
      const a = await row(old.orderId);
      expect(a.status).toBe('refunded');
      expect(a.tickets.flatMap((t) => t.arrivals)).toHaveLength(0);
      expect(cardKept()).toBe(0);
    });

    it('un cobro que se asienta un milisegundo ANTES de vencer queda `paid` con su llegada', async () => {
      await mkEvent();
      const o = await withIntent();
      await confirm(o.orderId, o.pi, EXPIRY - 1000);
      const a = await row(o.orderId);
      expect(a.status).toBe('paid');
      expect(a.tickets.flatMap((t) => t.arrivals)).toHaveLength(1);
    });

    it('`pay` cierra 60 s antes: a 59 s ⇒ `409`; a 61 s ⇒ `200` con `holdSeconds` 1; `reservedUntil` ya trae el minuto descontado', async () => {
      await mkEvent();
      const o = await sold(1);
      expect(await code(door.pay(o.orderId, o.accessToken, EXPIRY - 59_000))).toBe('409 CS_ORDER_CLOSED null');
      expect(await code(door.pay(o.orderId, o.accessToken, EXPIRY - 60_000))).toBe('409 CS_ORDER_CLOSED null');
      expect(intents()).toEqual([]);
      const late = await door.pay(o.orderId, o.accessToken, EXPIRY - 61_000);
      expect(late).toMatchObject({ holdSeconds: 1, reservedUntil: new Date(EXPIRY - 60_000).toISOString() });
    });
  });

  describe('§11.2 CSP-Q1: «Reintentar» repite la misma lectura (CSB-95)', () => {
    const SEASON_YEAR = 2033;
    afterAll(async () => {
      await h.prisma.cardShowPassSeason.deleteMany({ where: { year: SEASON_YEAR } });
    });
    const rowsOf = async (id: string): Promise<number> =>
      (await h.prisma.cardShowArrival.count({ where: { ticketId: id } })) + (await h.prisma.cardShowPassEntry.count({ where: { passId: id } }));

    /** Un boleto pagado que todavía no ha llegado (vendido en puerta y sin su llegada automática). */
    const ticket = async () => {
      const o = await cashSale(1);
      const t = await h.prisma.cardShowTicket.findFirstOrThrow({ where: { orderId: o.orderId } });
      await h.prisma.cardShowArrival.deleteMany({ where: { ticketId: t.id } });
      return { kind: 'day' as const, id: t.id, orderId: o.orderId, code: h.app.get(CardShowTokensService).ticketCode(t.id) };
    };
    /** Un pase pagado del año, sin entrada. */
    const pass = async () => {
      const o = await cashSale(1);
      const season = await h.prisma.cardShowPassSeason.upsert({ where: { year: SEASON_YEAR }, create: { year: SEASON_YEAR, priceCents: 15000, capacity: 200, entries: 3, earlyMinutes: 30 }, update: {} });
      const code = randomBytes(16).toString('base64url');
      const p = await h.prisma.cardShowPass.create({
        data: { orderId: o.orderId, seasonId: season.id, firstName: 'Beto', lastName: 'Pase Ficticio', nameNorm: 'beto pase ficticio', priceCents: 15000, onCancel: 'share', status: 'valid', codeHash: CardShowTokensService.hash(code) },
      });
      return { kind: 'pass' as const, id: p.id, orderId: o.orderId, code };
    };
    const wipePasses = () => h.prisma.cardShowPass.deleteMany({ where: { season: { year: SEASON_YEAR } } });
    afterEach(async () => {
      await h.prisma.cardShowPassEntry.deleteMany({ where: { eventId: { in: eventIds } } });
      await wipePasses();
    });

    it.each(['boleto por escaneo', 'boleto por «Marcar llegada»', 'pase por escaneo', 'pase por «Marcar llegada»'])(
      '%s: respuesta perdida + «Reintentar» ⇒ `ok` y 1 fila; otra lectura ⇒ `already`; a los 6 min ⇒ `already`; reembolsado ⇒ `void`',
      async (how) => {
        await mkEvent({ passEligible: true });
        const it0 = how.startsWith('pase') ? await pass() : await ticket();
        const attempt = randomUUID();
        const read = (now: number, attemptId?: string) => (how.endsWith('escaneo') ? gate.scan(it0.code, now, attemptId) : gate.admit(it0.kind, it0.id, now, attemptId));

        const first = await read(NOON, attempt);
        expect(first.result).toBe('ok');
        // La respuesta se perdió: la MISMA petición devuelve lo mismo y no escribe.
        expect(await read(NOON + 40_000, attempt)).toEqual(first);
        expect((await read(NOON + 5 * MIN, attempt)).result).toBe('ok');
        expect((await read(NOON + MIN, randomUUID())).result).toBe('already');
        expect((await read(NOON + MIN)).result).toBe('already');
        expect((await read(NOON + 6 * MIN, attempt)).result).toBe('already');
        expect(await rowsOf(it0.id)).toBe(1);

        await h.prisma.cardShowTicketOrder.update({ where: { id: it0.orderId }, data: { status: 'refunded' } });
        expect((await read(NOON + MIN, attempt)).result).toBe('void');
      },
    );

    it('una llegada sin `attemptId` (vendida en puerta) no se toma como reintento; dos envíos a la par del mismo ⇒ los dos `ok`, 1 fila', async () => {
      await mkEvent();
      const sale = await cashSale(1);
      const sold1 = await h.prisma.cardShowTicket.findFirstOrThrow({ where: { orderId: sale.orderId } });
      expect((await gate.admit('day', sold1.id, NOON)).result).toBe('already');
      const t = await ticket();
      const attempt = randomUUID();
      const both = await Promise.all([gate.scan(t.code, NOON, attempt), gate.scan(t.code, NOON, attempt)]);
      expect(both.map((r) => r.result)).toEqual(['ok', 'ok']);
      expect(await rowsOf(t.id)).toBe(1);
    });

    it('por HTTP: `attemptId` opcional en `scan` y `checkin`; que no sea UUID ⇒ `400`', async () => {
      await h.prisma.configSetting.deleteMany({ where: { key: MOSTRADOR_CONFIG_KEY } });
      const headers = { [H]: (await link.createLink(adminId, {})).token };
      for (const [path, json] of [['scan', { code: 'nada' }], ['checkin', { kind: 'day', id: 'nada' }]] as const) {
        const post = async (extra: Record<string, unknown>) => (await h.api('POST', `/card-show/mostrador/${path}`, { headers, json: { ...json, ...extra } })).status;
        expect([path, await post({ attemptId: randomUUID() }), await post({ attemptId: 'no-es-uuid' }), await post({ attemptId: 7 })]).toEqual([path, 200, 400, 400]);
      }
    });
  });

  describe('§11.3 CSP-Q2: el corte se cierra sobre la cifra que se vio (CSB-96)', () => {
    const close = (dayId: string, seenExpectedCents: number, countedCents: number, over: Record<string, unknown> = {}) =>
      door.closeCut({ dayId, seenExpectedCents, countedCents, closedByName: 'Cajera Inventada', clientKey: randomUUID(), ...over } as never, NOON);
    const cutsOf = (eventId: string) => h.prisma.cardShowCashCut.count({ where: { eventId } });

    it('cobro desde otro teléfono entre abrir y cerrar ⇒ `409 CS_CUT_EXPECTED_CHANGED` con la cifra nueva, también con nota; no nace corte', async () => {
      const ev = await mkEvent();
      const sat = ev.days[0].id;
      await cashSale(1);
      const seen = (await door.cut(NOON)).days[0].expectedCents;
      await cashSale(2);
      for (const [counted, over] of [[seen, {}], [seen - 100, { note: 'faltante de prueba' }]] as const) {
        expect(await code(close(sat, seen, counted, over))).toBe('409 CS_CUT_EXPECTED_CHANGED {"expectedCents":30000}');
      }
      expect(await cutsOf(ev.id)).toBe(0);
      expect((await door.cut(NOON)).days[0].expectedCents).toBe(30000);
      const key = randomUUID();
      const done = await close(sat, 30000, 30000, { clientKey: key });
      expect(done.cut).toEqual({ seq: 1, expectedCents: 30000, countedCents: 30000, diffCents: 0 });
      // El mismo `clientKey` devuelve el mismo corte aunque lo visto ya no coincida.
      await cashSale(1);
      expect(await close(sat, 30000, 30000, { clientKey: key })).toEqual({ created: false, cut: done.cut });
    });

    it('por HTTP: `seenExpectedCents` es obligatorio, entero ≥ 0; el `409` trae `expectedCents`', async () => {
      const today = todayInTz(Date.now(), 'America/Mexico_City');
      const ev = await mkEvent({}, [today], ['00:00', '23:59']);
      const secret = (await link.createLink(adminId, {})).token;
      const post = (json: unknown) => h.api<{ error: { code: string; details?: unknown } }>('POST', '/card-show/mostrador/cut', { headers: { [H]: secret }, json });
      const json = { dayId: ev.days[0].id, countedCents: 0, closedByName: 'Cajera', clientKey: randomUUID() };
      for (const extra of [{}, { seenExpectedCents: -1 }, { seenExpectedCents: 1.5 }, { seenExpectedCents: '0' }]) {
        expect([extra, (await post({ ...json, ...extra })).status]).toEqual([extra, 400]);
      }
      const stale = await post({ ...json, seenExpectedCents: 500 });
      expect([stale.status, stale.body.error.code]).toEqual([409, 'CS_CUT_EXPECTED_CHANGED']);
      expect(JSON.stringify(stale.body.error)).toContain('"expectedCents":0');
      expect(await cutsOf(ev.id)).toBe(0);
      expect((await post({ ...json, seenExpectedCents: 0 })).status).toBe(201);
    });
  });

  describe('§11.4 CSP-S1: límites del enlace del personal (CSB-97)', () => {
    it('búsqueda: sin día hoy ⇒ vacía; con día, 2 letras ⇒ vacía y 3 buscan; el número de compra desde 1 dígito', async () => {
      await mkEvent();
      const o = await cashSale(1);
      const n = async (q: string, now = NOON) => (await gate.search(q, now)).items.length;
      expect([await n('an'), await n(' an '), await n('ana')]).toEqual([0, 0, 1]);
      expect(await n(o.number)).toBe(1);
      const digits = String(Number(o.number.slice(3)));
      expect(await n(digits)).toBe(1);
      expect(await n('9')).toBe(0);
      const monday = mx('2033-04-18', '12:00');
      expect([await n('ana', monday), await n(o.number, monday)]).toEqual([0, 0]);
    });

    it('a lo más 60 personas apartadas sin pagar: la 61 ⇒ `429`; las pagadas y las vencidas no cuentan', async () => {
      await mkEvent();
      for (let i = 0; i < 5; i++) await sold(10);
      await cashSale(10);
      const nine = await sold(9);
      expect(await code(sold(2))).toContain('429 RATE_LIMITED');
      await sold(1); // la 60
      expect(await code(sold(1))).toContain('429 RATE_LIMITED'); // la 61
      await door.cancel(nine.orderId, NOON);
      expect(await code(sold(9))).toBe('ok');
      expect(await code(sold(10, NOON + 16 * MIN))).toBe('ok');
    });

    it('20 altas de 10 a la vez ⇒ 6 entran: el tope no se pasa en carrera', async () => {
      await mkEvent();
      const all = await Promise.allSettled(Array.from({ length: 20 }, () => sold(10)));
      expect(all.filter((r) => r.status === 'fulfilled')).toHaveLength(6);
    });

    it('dos aparatos ⇒ el correo del corte desglosa su efectivo por etiqueta; sin etiqueta, aparte', async () => {
      const ev = await mkEvent();
      for (const [label, n] of [['AP-7K2Q', 1], ['AP-M4XD', 2], ['AP-7K2Q', 3], [undefined, 1], ['<b>x</b>', 1]] as const) {
        const o = await sold(n);
        await door.cash(o.orderId, label, NOON);
      }
      const port = (mail as unknown as { mail: { send: (m: unknown) => Promise<void> } }).mail;
      const sent = jest.spyOn(port, 'send').mockResolvedValue(undefined);
      await door.closeCut({ dayId: ev.days[0].id, seenExpectedCents: 80000, countedCents: 80000, closedByName: 'Cajera Inventada', clientKey: randomUUID() } as never, NOON);
      await jobs.sendMail(NOON + MIN);
      const cuts = sent.mock.calls.map((c) => c[0] as { subject: string; text: string; html: string }).filter((m) => m.subject.includes('Corte de caja'));
      expect(cuts).toHaveLength(1);
      expect(cuts[0].text).toContain('AP-7K2Q: $400.00 en 2 cobros.');
      expect(cuts[0].text).toContain('AP-M4XD: $200.00 en 1 cobro.');
      expect(cuts[0].text).toContain('Sin etiqueta: $100.00 en 1 cobro.');
      expect(cuts[0].html).not.toContain('<b>x</b>');
    });
  });

  describe('§2.3 CSP-Q3: la lista de respaldo no da por buenos los pases agotados (CSB-82)', () => {
    const YEAR = 2033;
    let extra: string[] = [];
    afterEach(async () => {
      await h.prisma.cardShowPassEntry.deleteMany({ where: { pass: { season: { year: YEAR } } } });
      await h.prisma.cardShowRefund.deleteMany({ where: { orderId: { in: extra } } });
      await h.prisma.cardShowPass.deleteMany({ where: { season: { year: YEAR } } });
      await h.prisma.cardShowPassSeason.deleteMany({ where: { year: YEAR } });
      extra = [];
    });

    it('sale el pase con entradas disponibles; no el que las usó todas ni aquel al que le devolvieron las que quedaban', async () => {
      const ev = await mkEvent({ passEligible: true }, [SAT]);
      const past = [await mkEvent({ passEligible: true }, ['2033-02-19']), await mkEvent({ passEligible: true }, ['2033-03-19'])];
      const season = await h.prisma.cardShowPassSeason.create({ data: { year: YEAR, priceCents: 15000, capacity: 200, entries: 2, earlyMinutes: 30 } });
      const mkPass = async (firstName: string, used: number, returned: number) => {
        const o = await cashSale(1);
        extra.push(o.orderId);
        const p = await h.prisma.cardShowPass.create({
          data: { orderId: o.orderId, seasonId: season.id, firstName, lastName: 'Ficticio', nameNorm: `${firstName.toLowerCase()} ficticio`, priceCents: 15000, onCancel: 'share', status: 'valid', codeHash: randomUUID() },
        });
        for (const e of past.slice(0, used)) await h.prisma.cardShowPassEntry.create({ data: { passId: p.id, eventId: e.id, dayId: e.days[0].id } });
        for (const e of past.slice(0, returned)) {
          await h.prisma.cardShowRefund.create({ data: { orderId: o.orderId, passId: p.id, eventId: e.id, amountCents: 100, source: 'cancel', stripeRefundId: `inventado-${randomUUID()}`, refundedAt: new Date() } });
        }
      };
      await mkPass('Quedauna', 1, 0);
      await mkPass('Agotado', 2, 0);
      await mkPass('Devuelto', 1, 1);
      await mkPass('Sinusar', 0, 0);
      const out = jest.spyOn(mail, 'sendBackupList').mockResolvedValue(true);
      await jobs.sendBackupLists(mx(SAT, '09:00'));
      const mine = out.mock.calls.map((c) => c[0]).find((c) => c.dayId === ev.days[0].id)!;
      expect(mine.rows.filter((r) => r.kind === 'pass').map((r) => r.attendee)).toEqual(['Quedauna F.', 'Sinusar F.']);
    });
  });

  describe('§11.7 CSP-S4: la lista de respaldo sale en partes de menos de 90 KB (CSB-99)', () => {
    type Msg = { subject: string; html: string; text: string; idempotencyKey: string };
    const port = () => (mail as unknown as { mail: { send: (m: unknown) => Promise<void> } }).mail;
    const size = (m: Msg) => Buffer.byteLength(m.html) + Buffer.byteLength(m.text);
    const thousand = async () => {
      const ev = await mkEvent({}, [SAT]);
      const o = await sold(1);
      await h.prisma.cardShowTicketOrder.update({ where: { id: o.orderId }, data: { status: 'paid' } });
      const first = await h.prisma.cardShowTicket.findFirstOrThrow({ where: { orderId: o.orderId } });
      await h.prisma.cardShowTicket.deleteMany({ where: { orderId: o.orderId } });
      await h.prisma.cardShowTicket.createMany({
        data: Array.from({ length: 1000 }, (_, i) => {
          const tag = `Fila${String(i).padStart(4, '0')}`;
          return { orderId: o.orderId, eventId: ev.id, dayId: first.dayId, firstName: tag, lastName: 'Ficticio', nameNorm: tag.toLowerCase(), entryPriceCents: 10000, priceTier: first.priceTier, status: 'valid' as const, codeHash: `${tag}-${randomUUID()}` };
        }),
      });
      return ev;
    };

    it('1 000 filas ⇒ cada parte < 90 KB, numerada «k de N», cada fila una vez y con su propia clave; se marca tras la última', async () => {
      const ev = await thousand();
      const sent = jest.spyOn(port(), 'send').mockResolvedValue(undefined);
      expect(await jobs.sendBackupLists(mx(SAT, '09:00'))).toEqual({ sent: 1, failed: 0 });
      const parts = sent.mock.calls.map((c) => c[0] as Msg);
      expect(parts.length).toBeGreaterThan(1);
      expect(parts.map((m) => size(m) < 90_000)).toEqual(parts.map(() => true));
      expect(parts.map((m) => m.subject.endsWith(`(${parts.indexOf(m) + 1} de ${parts.length})`))).toEqual(parts.map(() => true));
      for (const body of ['text', 'html'] as const) {
        const seen = parts.flatMap((m) => m[body].match(/Fila\d{4}/g) ?? []);
        expect([seen.length, new Set(seen).size]).toEqual([1000, 1000]);
      }
      expect(new Set(parts.map((m) => m.idempotencyKey)).size).toBe(parts.length);
      expect((await h.prisma.cardShowEventDay.findUniqueOrThrow({ where: { id: ev.days[0].id } })).backupListSentAt).not.toBeNull();
    });

    it('fallo en la parte 2 ⇒ no se marca; la siguiente vuelta las manda todas, con las mismas claves', async () => {
      const ev = await thousand();
      const sent = jest.spyOn(port(), 'send').mockResolvedValue(undefined);
      sent.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('transporte caído'));
      expect(await jobs.sendBackupLists(mx(SAT, '09:00'))).toEqual({ sent: 0, failed: 1 });
      const firstTry = sent.mock.calls.map((c) => (c[0] as Msg).idempotencyKey);
      expect(firstTry).toHaveLength(2);
      expect((await h.prisma.cardShowEventDay.findUniqueOrThrow({ where: { id: ev.days[0].id } })).backupListSentAt).toBeNull();
      sent.mockClear();
      expect(await jobs.sendBackupLists(mx(SAT, '09:05'))).toEqual({ sent: 1, failed: 0 });
      const second = sent.mock.calls.map((c) => c[0] as Msg);
      expect(second.length).toBeGreaterThan(2);
      expect(second.slice(0, 2).map((m) => m.idempotencyKey)).toEqual(firstTry);
      expect((await h.prisma.cardShowEventDay.findUniqueOrThrow({ where: { id: ev.days[0].id } })).backupListSentAt).not.toBeNull();
    });
  });
});
