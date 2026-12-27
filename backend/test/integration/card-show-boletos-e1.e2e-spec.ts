/**
 * card-show-boletos-e1.e2e-spec.ts — §CARDSHOW-BOLETOS etapa E1 (docs/API_CONTRACT_CARDSHOW_BOLETOS.md §1–§3, §5, §9 CSB-1..3).
 * Contra Postgres real, con reloj inyectado en los servicios. Datos inventados. El evento de prueba es el 17 y 18 de abril de
 * 2027 (America/Mexico_City, UTC-6).
 */
import { randomBytes } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { CardShowBoletosService } from '../../src/modules/card-show/eventos/card-show-boletos.service';
import { CardShowPageService } from '../../src/modules/card-show/eventos/card-show-page.service';
import { CardShowEventsService } from '../../src/modules/card-show/eventos/card-show-events.service';
import { CardShowNoticesService } from '../../src/modules/card-show/eventos/card-show-notices.service';
import { CardShowMailService } from '../../src/modules/card-show/card-show-mail.service';
import { DEFAULT_PRIVACY_VERSION } from '../../src/modules/card-show/privacy-version';
import { CardShowPageCache } from '../../src/modules/card-show/eventos/card-show-page.cache';
import { PrismaService } from '../../src/prisma/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';

const BASE = '/admin/card-show';
const RUN = `csb1-${randomBytes(3).toString('hex')}`;
/** Instante de una hora LOCAL del evento (UTC-6, sin horario de verano). */
const mx = (local: string): number => Date.parse(`${local}-06:00`);

type Offer = Awaited<ReturnType<CardShowBoletosService['offer']>>;
type ApiError = { error: { code: string; details?: Record<string, unknown> } };

describe('§CARDSHOW-BOLETOS E1 — precios, oferta, temporada del Pase anual y página', () => {
  let h: E2EHarness;
  let admin: string;
  let operator: string;
  let customer: string;
  let boletos: CardShowBoletosService;
  let page: CardShowPageService;
  let events: CardShowEventsService;
  const eventIds: string[] = [];
  const orderIds: string[] = [];
  let seq = 0;
  const api = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, json?: unknown, token: string = admin) =>
    h.api(method, `${BASE}${path}`, { token, ...(json !== undefined ? { json } : {}) });

  type DaySpec = { date: string; opensAt?: string; closesAt?: string };
  const APRIL: DaySpec[] = [{ date: '2027-04-17' }, { date: '2027-04-18' }];
  const mkEvent = async (over: Record<string, unknown> = {}, days: DaySpec[] = APRIL) => {
    const ev = await h.prisma.cardShowEvent.create({
      data: {
        slug: `${RUN}-${eventIds.length}`,
        name: `Evento ${RUN}`,
        shortName: 'CSB',
        venueName: 'Sede de prueba',
        entryPriceCents: 10000,
        earlyPriceCents: 6000,
        announceAt: new Date(mx('2027-01-01T00:00:00')),
        salesOpenAt: new Date(mx('2027-01-15T00:00:00')),
        salesCloseAt: new Date(mx('2027-04-18T20:00:00')),
        onlineSalesEnabled: true,
        ...over,
        days: { create: days.map((d) => ({ date: new Date(`${d.date}T00:00:00Z`), opensAt: d.opensAt ?? '10:00', closesAt: d.closesAt ?? '20:00' })) },
      },
      include: { days: { orderBy: { date: 'asc' } } },
    });
    eventIds.push(ev.id);
    return ev;
  };

  /** Siembra una compra (E1 no compra: se escribe directo en la base) con boletos `valid` o `reserved`. */
  const seedOrder = async (eventId: string, tickets: { dayId: string | null; status?: 'valid' | 'reserved' | 'expired' }[], over: Record<string, unknown> = {}) => {
    const n = ++seq;
    const o = await h.prisma.cardShowTicketOrder.create({
      data: {
        number: `${RUN}-${n}`,
        eventId,
        buyerFirstName: 'Ana',
        buyerLastName: 'Prueba',
        buyerPhone: '5500000000',
        buyerEmail: `${RUN}-${n}@csb.local`,
        mailboxHmac: `${RUN}-mb-${n}`,
        totalCents: 10000 * Math.max(1, tickets.length),
        status: 'paid',
        paymentMethod: 'card',
        consentAt: new Date(),
        privacyVersion: 'x',
        clientKey: `${RUN}-k-${n}`,
        accessTokenHash: 'x',
        ...over,
        tickets: {
          create: tickets.map((t, i) => ({ eventId, firstName: 'Ana', lastName: 'Prueba', nameNorm: 'ana prueba', entryPriceCents: 10000, status: t.status ?? 'valid', dayId: t.dayId, codeHash: `${RUN}-c-${n}-${i}` })),
        },
      },
    });
    orderIds.push(o.id);
    return o;
  };

  const cleanup = async () => {
    const p = h.prisma;
    await p.cardShowRefund.deleteMany({ where: { orderId: { in: orderIds } } });
    await p.cardShowPass.deleteMany({ where: { orderId: { in: orderIds } } });
    await p.cardShowTicket.deleteMany({ where: { orderId: { in: orderIds } } });
    await p.cardShowTicketOrder.deleteMany({ where: { id: { in: orderIds } } });
    await p.cardShowPassSeason.deleteMany({ where: { year: { in: [2027, 2028] } } });
    await p.cardShowNoticeSend.deleteMany({ where: { eventId: { in: eventIds } } });
    await p.cardShowContact.deleteMany({ where: { email: { contains: RUN } } });
    await p.cardShowEvent.deleteMany({ where: { id: { in: eventIds } } });
    orderIds.length = 0;
    eventIds.length = 0;
    page.clearCache();
  };

  const putSeason = async (over: Record<string, unknown> = {}, year = 2027) => {
    const r = await api('PUT', `/pass-seasons/${year}`, { priceCents: 15000, capacity: 200, salesOpenAt: '2027-01-15T00:00:00-06:00', salesLastDay: null, onCancel: 'share', ...over });
    return r;
  };
  /** El interruptor llega en E3: aquí se enciende directo en la base. */
  const switchPassOn = () => h.prisma.cardShowPassSeason.updateMany({ where: { year: 2027 }, data: { onlineSalesEnabled: true } });

  beforeAll(async () => {
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    customer = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    boletos = h.app.get(CardShowBoletosService);
    page = h.app.get(CardShowPageService);
    events = h.app.get(CardShowEventsService);
    delete process.env.CS_SALES_ENABLED;
  }, 180_000);
  afterEach(async () => {
    delete process.env.CS_SALES_ENABLED;
    await cleanup();
  });
  afterAll(async () => h?.close());

  const pageEntry = async (now: number) => (await page.publicPage(now)).event!.entry as { priceCents: number; tier: string; dayPriceCents: number; earlyLastDay: string | null; left: unknown };
  const prices = (o: Offer) => o.days.map((d) => d.unitCents);

  // ─────────────────────────── CSB-1 ───────────────────────────
  describe('CSB-1 — precio vigente al segundo, con el reloj del evento', () => {
    it('23:59:59 de la víspera ⇒ 6000 early en los dos días; 00:00:00 del primer día ⇒ 10000 day en los dos', async () => {
      await mkEvent();
      const eve = await boletos.offer(mx('2027-04-16T23:59:59'));
      expect(eve.tier).toBe('early');
      expect(prices(eve)).toEqual([6000, 6000]);
      expect(await pageEntry(mx('2027-04-16T23:59:59'))).toMatchObject({ priceCents: 6000, tier: 'early', dayPriceCents: 10000, earlyLastDay: null });
      const first = await boletos.offer(mx('2027-04-17T00:00:00'));
      expect(first.tier).toBe('day');
      expect(prices(first)).toEqual([10000, 10000]);
      expect(await pageEntry(mx('2027-04-17T00:00:00'))).toMatchObject({ priceCents: 10000, tier: 'day', dayPriceCents: 10000 });
    });

    it('«Early Bird hasta» entero es early; al día siguiente ya es precio del día', async () => {
      await mkEvent({ earlyLastDay: new Date('2027-04-10T00:00:00Z') });
      const last = await boletos.offer(mx('2027-04-10T23:59:59'));
      expect([last.tier, prices(last), last.earlyLastDay]).toEqual(['early', [6000, 6000], '2027-04-10']);
      const after = await boletos.offer(mx('2027-04-11T00:00:00'));
      expect([after.tier, prices(after)]).toEqual(['day', [10000, 10000]]);
    });

    it('el precio propio de un día manda sobre el del evento', async () => {
      const ev = await mkEvent();
      await h.prisma.cardShowEventDay.update({ where: { id: ev.days[1].id }, data: { earlyPriceCents: 7000, entryPriceCents: 12000 } });
      expect(prices(await boletos.offer(mx('2027-02-01T12:00:00')))).toEqual([6000, 7000]);
      expect(prices(await boletos.offer(mx('2027-04-17T12:00:00')))).toEqual([10000, 12000]);
    });
  });

  // ─────────────────────────── CSB-2 ───────────────────────────
  describe('CSB-2 — validación de Early Bird', () => {
    const create = (body: Record<string, unknown>) => api('POST', '/events', { name: `Val ${RUN}`, shortName: 'V', ...body });
    const track = (r: { status: number; body: unknown }) => {
      if (r.status === 201) eventIds.push((r.body as { id: string }).id);
      return r;
    };

    it('sin Early Bird ⇒ precio del día todo el tiempo', async () => {
      await mkEvent({ earlyPriceCents: null });
      const o = await boletos.offer(mx('2027-02-01T12:00:00'));
      expect([o.tier, prices(o)]).toEqual(['day', [10000, 10000]]);
    });

    it('Early > precio del día ⇒ 400 CS_EARLY_ABOVE_DAY (al crear, al subir Early y al bajar el precio del día)', async () => {
      const bad = track(await create({ entryPriceCents: 6000, earlyPriceCents: 6001 }));
      expect([bad.status, (bad.body as ApiError).error.code]).toEqual([400, 'CS_EARLY_ABOVE_DAY']);
      const ok = track(await create({ entryPriceCents: 10000, earlyPriceCents: 10000, earlyLastDay: '2027-04-10' }));
      expect(ok.status).toBe(201);
      const ev = ok.body as { id: string; version: number; earlyPriceCents: number; earlyLastDay: string; passEligible: boolean; onlineSalesEnabled: boolean };
      expect([ev.earlyPriceCents, ev.earlyLastDay, ev.passEligible, ev.onlineSalesEnabled]).toEqual([10000, '2027-04-10', true, false]);
      for (const patch of [{ earlyPriceCents: 10001 }, { entryPriceCents: 9999 }]) {
        const r = await api('PATCH', `/events/${ev.id}`, { version: 1, ...patch });
        expect([r.status, (r.body as ApiError).error.code]).toEqual([400, 'CS_EARLY_ABOVE_DAY']);
      }
      const cleared = await api('PATCH', `/events/${ev.id}`, { version: 1, earlyPriceCents: null, earlyLastDay: null });
      expect(cleared.status).toBe(200);
      expect(cleared.body).toMatchObject({ earlyPriceCents: null, earlyLastDay: null });
    });

    it('decimal, menor que 1000, mayor que el tope o fecha imposible ⇒ 400', async () => {
      for (const body of [{ earlyPriceCents: 6000.5 }, { earlyPriceCents: 999 }, { earlyPriceCents: 100000001 }, { earlyPriceCents: '6000' }, { earlyLastDay: '2027-02-31' }, { earlyLastDay: '10/04/2027' }]) {
        const r = track(await create({ entryPriceCents: 100000000, ...body }));
        expect([JSON.stringify(body), r.status]).toEqual([JSON.stringify(body), 400]);
      }
    });

    it('duplicar copia los precios y no «Early Bird hasta» ni interruptores', async () => {
      const src = await mkEvent({ earlyLastDay: new Date('2027-04-10T00:00:00Z'), passEligible: false });
      const r = await api('POST', `/events/${src.id}/duplicate`);
      expect(r.status).toBe(201);
      const copy = r.body as { id: string };
      eventIds.push(copy.id);
      expect(r.body).toMatchObject({ earlyPriceCents: 6000, entryPriceCents: 10000, earlyLastDay: null, onlineSalesEnabled: false, passEligible: true });
    });
  });

  // ─────────────────────────── CSB-3 ───────────────────────────
  describe('CSB-3 — se vende solo con interruptor, anuncio y ventana', () => {
    const state = async (now: number) => {
      const o = await boletos.offer(now);
      return o.selling ? 'selling' : o.reason;
    };

    it('14-ene 23:59 no vende; 15-ene 00:00 sí: boleto y pase', async () => {
      await mkEvent();
      expect((await putSeason()).status).toBe(200);
      await switchPassOn();
      const before = await boletos.offer(mx('2027-01-14T23:59:00'));
      expect([before.selling, before.reason, before.pass!.selling, before.pass!.reason]).toEqual([false, 'notOpenYet', false, 'notOpenYet']);
      expect(before.days.map((d) => d.buyable)).toEqual([false, false]);
      const open = await boletos.offer(mx('2027-01-15T00:00:00'));
      expect([open.selling, open.pass!.selling]).toEqual([true, true]);
      expect(open.days.map((d) => d.buyable)).toEqual([true, true]);
      expect((await page.publicPage(mx('2027-01-14T23:59:00'))).event!.onSale).toBe(false);
      expect((await page.publicPage(mx('2027-01-15T00:00:00'))).event!.onSale).toBe(true);
    });

    it('CS_SALES_ENABLED ya no se lee: ni enciende con el interruptor apagado ni apaga con él encendido', async () => {
      const ev = await mkEvent({ onlineSalesEnabled: false });
      const now = mx('2027-02-01T12:00:00');
      process.env.CS_SALES_ENABLED = 'true';
      expect(await state(now)).toBe('switchOff');
      expect((await events.get(ev.id, now)).stage).toBe('announced');
      expect((await page.publicPage(now)).event!.onSale).toBe(false);
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { onlineSalesEnabled: true } });
      page.clearCache();
      for (const env of ['false', undefined]) {
        if (env === undefined) delete process.env.CS_SALES_ENABLED;
        else process.env.CS_SALES_ENABLED = env;
        expect(await state(now)).toBe('selling');
        expect((await events.get(ev.id, now)).stage).toBe('on_sale');
        expect((await page.publicPage(now)).event!.onSale).toBe(true);
      }
    });

    it('sin anunciar, cancelado o sin precio no vende; al cierre de la venta tampoco', async () => {
      const ev = await mkEvent();
      expect(await state(mx('2027-04-18T19:59:59'))).toBe('selling');
      expect(await state(mx('2027-04-18T20:00:00'))).not.toBe('selling');
      const set = (data: Record<string, unknown>) => h.prisma.cardShowEvent.update({ where: { id: ev.id }, data });
      const now = mx('2027-02-01T12:00:00');
      await set({ announceAt: new Date(mx('2027-03-01T00:00:00')) });
      expect(await state(now)).toBe('noEvent');
      await set({ announceAt: new Date(mx('2027-01-01T00:00:00')), cancelledAt: new Date() });
      expect(await state(now)).toBe('noEvent');
      await set({ cancelledAt: null, entryPriceCents: null, earlyPriceCents: null });
      expect(await state(now)).toBe('noPrice');
      await set({ entryPriceCents: 10000, salesCloseAt: new Date(mx('2027-01-31T00:00:00')) });
      expect(await state(now)).toBe('closed');
    });

    it('durante el evento la venta sigue: el día cerrado no se compra y el que sigue abierto sí', async () => {
      await mkEvent();
      const live = await boletos.offer(mx('2027-04-17T20:00:00')); // el sábado acaba de cerrar
      expect(live.selling).toBe(true);
      expect(live.days.map((d) => d.buyable)).toEqual([false, true]);
      const p = await page.publicPage(mx('2027-04-18T12:00:00'));
      expect([p.stage, p.event!.onSale]).toEqual(['live', true]);
    });

    it('anunciar acepta que la venta cierre al fin del evento, no después', async () => {
      const ev = await mkEvent({ announceAt: null, salesCloseAt: new Date(mx('2027-04-18T20:00:01')) });
      const late = await api('PATCH', `/events/${ev.id}`, { version: 1, announceAt: '2027-01-01T00:00:00Z' });
      expect([late.status, (late.body as ApiError).error.details]).toEqual([409, { missing: ['salesWindow'] }]);
      const ok = await api('PATCH', `/events/${ev.id}`, { version: 1, announceAt: '2027-01-01T00:00:00Z', salesCloseAt: '2027-04-18T20:00:00-06:00' });
      expect(ok.status).toBe(200);
    });

    it('el correo de aviso dice «a la venta» según el interruptor guardado, no según la variable', async () => {
      await mkEvent({ onlineSalesEnabled: false });
      await h.prisma.cardShowContact.create({
        data: { firstName: 'Ana', nameNorm: 'ana', email: `${RUN}-aviso@csb.local`, mailboxHmac: `${RUN}-aviso`, consentOrigins: [{ source: 'lead', consentAt: '2027-01-01T00:00:00.000Z', privacyVersion: DEFAULT_PRIVACY_VERSION }] },
      });
      const sent: boolean[] = [];
      const spy = jest.spyOn(h.app.get(CardShowMailService), 'sendAnnounceNotice').mockImplementation(async (m) => {
        if (m.to === `${RUN}-aviso@csb.local`) sent.push(m.salesOpen);
        return true;
      });
      process.env.CS_SALES_ENABLED = 'true';
      try {
        await h.app.get(CardShowNoticesService).run(mx('2027-02-01T12:00:00'));
      } finally {
        spy.mockRestore();
      }
      expect(sent).toEqual([false]);
    });

    it('en E1 nadie puede encender la venta ni comprar', async () => {
      const ev = await mkEvent({ onlineSalesEnabled: false });
      const patch = await api('PATCH', `/events/${ev.id}`, { version: 1, onlineSalesEnabled: true });
      expect(patch.status).toBe(400);
      expect((await api('POST', '/events', { name: 'x', shortName: 'x', onlineSalesEnabled: true })).status).toBe(400);
      expect((await putSeason({ onlineSalesEnabled: true })).status).toBe(400);
      expect((await putSeason()).status).toBe(200);
      const season = await h.prisma.cardShowPassSeason.findUniqueOrThrow({ where: { year: 2027 } });
      expect(season.onlineSalesEnabled).toBe(false);
      expect((await h.prisma.cardShowEvent.findUniqueOrThrow({ where: { id: ev.id } })).onlineSalesEnabled).toBe(false);
      const counts = () => Promise.all([h.prisma.cardShowTicketOrder.count(), h.prisma.cardShowTicket.count(), h.prisma.cardShowPass.count()]);
      const before = await counts();
      // E2a abrió `POST /card-show/orders`: un cuerpo como este ya no es 404 sino 400, y sigue sin escribir nada.
      expect((await h.api('POST', '/card-show/orders', { json: { kind: 'day', eventId: ev.id } })).status).toBe(400);
      expect((await h.api('GET', '/card-show/orders/x')).status).toBe(404);
      // E2b abrió `tickets/check` y `tickets/resend`: con este cuerpo ya no son 404 sino 400, y siguen sin escribir nada.
      for (const path of ['/card-show/tickets/check', '/card-show/tickets/resend']) {
        expect([path, (await h.api('POST', path, { json: { kind: 'day', eventId: ev.id } })).status]).toEqual([path, 400]);
      }
      expect(await counts()).toEqual(before);
    });
  });

  // ─────────────────────────── §2 cupo por día ───────────────────────────
  describe('§2 — el cupo es por día', () => {
    it('left por día; un boleto sin día ocupa en todos; el vencido no ocupa', async () => {
      const ev = await mkEvent({ entryCapacity: 3 });
      const [sat, sun] = ev.days.map((d) => d.id);
      await seedOrder(ev.id, [{ dayId: sat }, { dayId: sat }, { dayId: sun }]);
      await seedOrder(ev.id, [{ dayId: null }]);
      await seedOrder(ev.id, [{ dayId: sun, status: 'expired' }, { dayId: sun, status: 'reserved' }], { status: 'pending', reservedUntil: new Date(mx('2027-01-20T00:00:00')) });
      const o = await boletos.offer(mx('2027-02-01T12:00:00'));
      expect(o.days.map((d) => [d.left, d.buyable])).toEqual([[0, false], [1, true]]);
      expect((await pageEntry(mx('2027-02-01T12:00:00'))).left).toBe(1); // la página: el día con más lugares
    });

    it('CS_CAPACITY_BELOW_SOLD compara por día, no la suma', async () => {
      const ev = await mkEvent({ entryCapacity: 10 });
      const [sat, sun] = ev.days.map((d) => d.id);
      await seedOrder(ev.id, [{ dayId: sat }, { dayId: sat }, { dayId: sun }, { dayId: sun }]);
      await seedOrder(ev.id, [{ dayId: null }]);
      const low = await api('PATCH', `/events/${ev.id}`, { version: 1, entryCapacity: 2 });
      expect([low.status, (low.body as ApiError).error.details]).toEqual([409, { sold: 3 }]);
      expect((await api('PATCH', `/events/${ev.id}`, { version: 1, entryCapacity: 3 })).status).toBe(200);
    });

    it('un día con boletos vivos no se borra, ni el evento cambia de zona; el horario sí', async () => {
      const ev = await mkEvent();
      const [sat, sun] = ev.days.map((d) => d.id);
      await seedOrder(ev.id, [{ dayId: sun }]);
      const removed = await api('PUT', `/events/${ev.id}/days`, { days: [{ date: '2027-04-17', opensAt: '10:00', closesAt: '20:00' }] });
      expect([removed.status, (removed.body as ApiError).error]).toMatchObject([409, { code: 'CS_DAY_IN_USE', details: { dates: ['2027-04-18'] } }]);
      const tz = await api('PATCH', `/events/${ev.id}`, { version: 1, timezone: 'America/Tijuana' });
      expect([tz.status, (tz.body as ApiError).error.code]).toEqual([409, 'CS_DAY_IN_USE']);
      const hours = await api('PUT', `/events/${ev.id}/days`, { days: [{ date: '2027-04-17', opensAt: '11:00', closesAt: '20:00' }, { date: '2027-04-18', opensAt: '10:00', closesAt: '20:00' }] });
      expect(hours.status).toBe(200);
      expect((hours.body as { days: { id: string }[] }).days.map((d) => d.id)).toEqual([sat, sun]); // conserva los id
    });
  });

  // ─────────────────────────── §3 Pase anual ───────────────────────────
  describe('§3 y §5 — temporada del Pase anual', () => {
    const seasonGet = async (year = 2027) => (await api('GET', `/pass-seasons/${year}`)).body as Record<string, unknown>;

    it('solo super_admin; sin guardar todo viene vacío y el GET no crea nada', async () => {
      for (const t of [operator, customer]) {
        expect((await api('GET', '/pass-seasons/2027', undefined, t)).status).toBe(403);
        expect((await api('PUT', '/pass-seasons/2027', {}, t)).status).toBe(403);
      }
      expect((await h.api('GET', `${BASE}/pass-seasons/2027`)).status).toBe(401);
      expect(await seasonGet()).toMatchObject({ year: 2027, saved: false, priceCents: null, capacity: null, salesOpenAt: null, salesLastDay: null, onlineSalesEnabled: false, onCancel: 'share', sold: 0, reserved: 0, entries: 3 });
      expect(await h.prisma.cardShowPassSeason.count({ where: { year: 2027 } })).toBe(0);
      expect((await api('GET', '/pass-seasons/27')).status).toBe(404);
      expect((await boletos.offer(mx('2027-02-01T12:00:00'))).pass).toBeNull();
    });

    it('PUT guarda (y reescribe) y audita; valores fuera de rango ⇒ 400', async () => {
      expect((await putSeason()).body).toMatchObject({ saved: true, priceCents: 15000, capacity: 200, salesOpenAt: '2027-01-15T06:00:00.000Z', shareCents: 5000, onCancel: 'share' });
      expect((await putSeason({ priceCents: 16000, onCancel: 'none', salesLastDay: '2027-04-10' })).body).toMatchObject({ priceCents: 16000, onCancel: 'none', salesLastDay: '2027-04-10', lastSaleDay: '2027-04-10', shareCents: 5333 });
      for (const bad of [{ priceCents: 999 }, { priceCents: 15000.5 }, { capacity: 0 }, { onCancel: 'refund' }, { salesLastDay: '2027-02-31' }, { salesOpenAt: 'pronto' }, { entries: 4 }]) {
        expect([JSON.stringify(bad), (await putSeason(bad)).status]).toEqual([JSON.stringify(bad), 400]);
      }
      const row = await h.prisma.cardShowPassSeason.findUniqueOrThrow({ where: { year: 2027 } });
      expect(await h.prisma.auditLog.count({ where: { action: 'card_show.pass_season_set', entityId: row.id } })).toBe(2);
    });

    it('capacity por debajo de lo vendido ⇒ 409 CS_CAPACITY_BELOW_SOLD; cuenta vendidos y apartados', async () => {
      // Anunciado también para el reloj real: sin ninguna edición anunciada no hay `pass` público (CSB-28).
      const ev = await mkEvent({ announceAt: new Date('2026-01-01T00:00:00Z') });
      await putSeason();
      const season = await h.prisma.cardShowPassSeason.findUniqueOrThrow({ where: { year: 2027 } });
      const o = await seedOrder(ev.id, [], { kind: 'pass', status: 'pending', reservedUntil: new Date(Date.now() + 3_600_000), totalCents: 45000 });
      await h.prisma.cardShowPass.createMany({
        data: (['valid', 'reserved', 'expired'] as const).map((status, i) => ({ orderId: o.id, seasonId: season.id, firstName: 'A', lastName: 'B', nameNorm: 'a b', priceCents: 15000, onCancel: 'share', status, codeHash: `${RUN}-p-${i}` })),
      });
      const low = await putSeason({ capacity: 1 });
      expect([low.status, (low.body as ApiError).error]).toMatchObject([409, { code: 'CS_CAPACITY_BELOW_SOLD', details: { sold: 2 } }]);
      expect((await putSeason({ capacity: 2 })).body).toMatchObject({ sold: 1, reserved: 1 });
      expect((await boletos.offer(Date.now())).pass!.left).toBe(0);
    });

    it('ediciones: solo las anunciadas viajan al público; la cancelada se rotula; la no elegible y la de otro año no cuentan', async () => {
      await mkEvent();
      await mkEvent({ venueName: 'Agosto sin anunciar', announceAt: null }, [{ date: '2027-08-07' }]);
      await mkEvent({ venueName: 'Cancelada', cancelledAt: new Date(mx('2027-01-05T00:00:00')) }, [{ date: '2027-11-06' }]);
      await mkEvent({ venueName: 'No cuenta', passEligible: false }, [{ date: '2027-06-05' }]);
      await mkEvent({ venueName: 'Otro año' }, [{ date: '2028-02-05' }]);
      await putSeason();
      const pub = (await boletos.offer(mx('2027-02-01T12:00:00'))).pass!;
      expect(pub).toMatchObject({ year: 2027, unitCents: 15000, left: 'available', entries: 3, earlyMinutes: 30, onCancel: 'share', lastSaleDay: '2027-04-18' });
      expect(pub.editions).toEqual([
        { dates: ['2027-04-17', '2027-04-18'], venueName: 'Sede de prueba', cancelled: false },
        { dates: ['2027-11-06'], venueName: 'Cancelada', cancelled: true },
      ]);
      expect(JSON.stringify(pub)).not.toContain('Agosto');
      expect((await page.publicPage(mx('2027-02-01T12:00:00'))).pass).toEqual(pub);
      const panel = (await seasonGet()).editions as { venueName: string; announced: boolean }[];
      expect(panel.map((e) => e.venueName)).toEqual(['Sede de prueba', 'Agosto sin anunciar', 'Cancelada']);
    });

    it('primera edición SIN anunciar: su fecha no viaja como lastSaleDay (offer y page); el panel sí la ve; la fecha fija sí viaja', async () => {
      await mkEvent({ venueName: 'Abril sin anunciar', announceAt: null });
      await mkEvent({ venueName: 'Agosto anunciado' }, [{ date: '2027-08-07' }]);
      await putSeason();
      const now = mx('2027-02-01T12:00:00');
      const offer = (await boletos.offer(now)).pass!;
      const pagePass = (await page.publicPage(now)).pass!;
      expect([offer.lastSaleDay, pagePass.lastSaleDay]).toEqual([null, null]);
      expect(JSON.stringify([offer, pagePass])).not.toContain('2027-04');
      expect((await seasonGet()).lastSaleDay).toBe('2027-04-18');
      await putSeason({ salesLastDay: '2027-05-01' });
      expect((await boletos.offer(now)).pass!.lastSaleDay).toBe('2027-05-01');
    });

    it('último día: hasta el cierre de la primera edición; cancelada no se alarga; con fecha fija, entero en la zona de la temporada', async () => {
      const april = await mkEvent();
      await mkEvent({}, [{ date: '2027-08-07' }]);
      await putSeason();
      await switchPassOn();
      const pass = async (now: number) => (await boletos.offer(now)).pass!;
      expect((await pass(mx('2027-04-18T19:59:59'))).selling).toBe(true);
      expect(await pass(mx('2027-04-18T20:00:00'))).toMatchObject({ selling: false, reason: 'closed' });
      await h.prisma.cardShowEvent.update({ where: { id: april.id }, data: { cancelledAt: new Date(mx('2027-02-01T00:00:00')) } });
      expect(await pass(mx('2027-03-01T12:00:00'))).toMatchObject({ selling: false, reason: 'noEdition', lastSaleDay: '2027-04-18' });
      await h.prisma.cardShowEvent.update({ where: { id: april.id }, data: { cancelledAt: null } });
      await h.prisma.cardShowPassSeason.updateMany({ where: { year: 2027 }, data: { salesLastDay: new Date('2027-03-31T00:00:00Z') } });
      expect((await pass(mx('2027-03-31T23:59:59'))).selling).toBe(true); // ya es 1-abr en UTC
      expect(await pass(mx('2027-04-01T00:00:00'))).toMatchObject({ selling: false, reason: 'closed' });
    });

    it('sin la primera edición anunciada no vende', async () => {
      await mkEvent({ announceAt: null });
      await putSeason();
      await switchPassOn();
      expect((await boletos.offer(mx('2027-02-01T12:00:00'))).pass).toBeNull();
      await mkEvent({}, [{ date: '2027-08-07' }]);
      expect((await boletos.offer(mx('2027-02-01T12:00:00'))).pass).toMatchObject({ selling: false, reason: 'noEdition' });
    });

    it('passEligible solo cambia antes de anunciar', async () => {
      const draft = await mkEvent({ announceAt: null });
      const ok = await api('PATCH', `/events/${draft.id}`, { version: 1, passEligible: false });
      expect([ok.status, (ok.body as { passEligible: boolean }).passEligible]).toEqual([200, false]);
      await h.prisma.cardShowEvent.update({ where: { id: draft.id }, data: { announceAt: new Date('2026-12-01T00:00:00Z') } });
      const late = await api('PATCH', `/events/${draft.id}`, { version: 2, passEligible: true });
      expect([late.status, (late.body as ApiError).error.code]).toEqual([409, 'CS_EVENT_HAS_PASSES']);
      expect((await api('PATCH', `/events/${draft.id}`, { version: 2, passEligible: false, entryName: 'Entrada' })).status).toBe(200);
    });
  });

  // ─────────────────────────── enmienda 3: CSB-28, CSB-29 y CSB-30 ───────────────────────────
  describe('CSB-28/29 — ediciones por confirmar, edición cancelada y cuándo se publica el pase', () => {
    const NOW = mx('2027-02-01T12:00:00');
    const CANCELLED = new Date(mx('2027-01-20T00:00:00'));
    const passes = async () => [(await boletos.offer(NOW)).pass, (await page.publicPage(NOW)).pass];
    const seasonPublic = async () => ((await api('GET', '/pass-seasons/2027')).body as { public: boolean }).public;

    it('abril cancelada y agosto anunciada ⇒ «1 edición más» y `noEdition`; noviembre cancelada sin anunciar cuenta y no viaja', async () => {
      await mkEvent({ cancelledAt: CANCELLED });
      await mkEvent({}, [{ date: '2027-08-07' }]);
      await putSeason();
      await switchPassOn();
      for (const p of await passes()) expect(p).toMatchObject({ moreEditions: 1, selling: false, reason: 'noEdition' });
      await mkEvent({ venueName: 'Sede secreta', announceAt: null, cancelledAt: CANCELLED }, [{ date: '2027-11-06' }]);
      for (const p of await passes()) {
        expect(p).toMatchObject({ moreEditions: 0 });
        expect(JSON.stringify(p)).not.toMatch(/2027-11|secreta/);
      }
    });

    it('sin canceladas cuenta las anunciadas; la no anunciada no resta; nunca baja de cero', async () => {
      await mkEvent();
      await mkEvent({ announceAt: null }, [{ date: '2027-08-07' }]);
      await putSeason();
      for (const p of await passes()) expect(p).toMatchObject({ moreEditions: 2 });
      for (const date of ['2027-09-04', '2027-10-02', '2027-11-06']) await mkEvent({}, [{ date }]);
      for (const p of await passes()) expect(p).toMatchObject({ moreEditions: 0 });
    });

    it('primera edición cancelada: `noEdition`, también antes de abrir la venta', async () => {
      await mkEvent({ cancelledAt: CANCELLED });
      await putSeason();
      await switchPassOn();
      expect((await boletos.offer(mx('2027-01-14T23:59:59'))).pass!.reason).toBe('noEdition');
      expect((await boletos.offer(mx('2027-01-15T00:00:00'))).pass!.reason).toBe('noEdition');
    });

    it('el pase solo se publica con una edición del año anunciada; el panel lo dice con `public`', async () => {
      await mkEvent({ announceAt: null });
      const august = await mkEvent({ announceAt: null }, [{ date: '2027-08-07' }]);
      await mkEvent({}, [{ date: '2028-02-05' }]);
      expect(await seasonPublic()).toBe(false); // sin guardar
      await putSeason({ salesLastDay: '2027-04-18' });
      expect(await passes()).toEqual([null, null]);
      expect(await seasonPublic()).toBe(false);
      await h.prisma.cardShowEvent.update({ where: { id: august.id }, data: { announceAt: new Date(mx('2027-01-01T00:00:00')) } });
      for (const p of await passes()) expect(p).toMatchObject({ year: 2027 });
    });
  });

  describe('CSB-30 — guardar evento, días o temporada limpia la caché de `page`', () => {
    type Pub = { event: { entry: { priceCents: number } | null; days?: unknown } | null; pass: { unitCents: number } | null };
    const PAST = new Date('2026-01-01T00:00:00Z');
    const get = async () => (await h.api<Pub>('GET', '/card-show/page')).body;
    const mkLive = () => mkEvent({ announceAt: PAST, salesOpenAt: PAST });

    it('precio del evento, horario de un día, anuncio y temporada: el siguiente GET ya lo trae', async () => {
      const ev = await mkLive();
      await putSeason();
      page.clearCache();
      expect((await get()).pass!.unitCents).toBe(15000);
      const before = await get();
      expect((await api('PATCH', `/events/${ev.id}`, { version: 1, earlyPriceCents: 6500 })).status).toBe(200);
      expect((await get()).event!.entry!.priceCents).toBe(6500);
      expect(JSON.stringify(await get())).not.toBe(JSON.stringify(before));
      expect((await api('PUT', `/events/${ev.id}/days`, { days: [{ date: '2027-04-17', opensAt: '11:17', closesAt: '20:00' }, { date: '2027-04-18', opensAt: '10:00', closesAt: '20:00' }] })).status).toBe(200);
      expect(JSON.stringify(await get())).toContain('11:17');
      await putSeason({ priceCents: 17000 });
      expect((await get()).pass!.unitCents).toBe(17000);
      expect((await api('PATCH', `/events/${ev.id}`, { version: 2, announceAt: null })).status).toBe(200);
      expect((await get()).event).toBeNull();
    });

    it('una lectura que ya iba en camino cuando se guardó no deja el dato viejo en la caché', async () => {
      await mkLive();
      await putSeason();
      page.clearCache();
      const real = boletos.publicPass.bind(boletos);
      const spy = jest.spyOn(boletos, 'publicPass').mockImplementationOnce(async (now?: number) => {
        const old = await real(now);
        await putSeason({ priceCents: 18000 });
        return old;
      });
      expect((await get()).pass!.unitCents).toBe(15000);
      spy.mockRestore();
      expect((await get()).pass!.unitCents).toBe(18000);
    });

    it('con dos procesos, el que no guardó atrasa como mucho 60 s (cada uno con su caché)', async () => {
      await mkLive();
      await putSeason();
      page.clearCache();
      // Segundo «proceso»: mismo servicio y misma base, con su propia memoria de caché.
      const other = new CardShowPageService(h.app.get(PrismaService), h.app.get(AuditService), boletos, new CardShowPageCache());
      const t0 = Date.now();
      const clock = jest.spyOn(Date, 'now').mockReturnValue(t0);
      try {
        expect((await other.publicPage()).pass!.unitCents).toBe(15000);
        await putSeason({ priceCents: 19000 });
        expect((await page.publicPage()).pass!.unitCents).toBe(19000);
        clock.mockReturnValue(t0 + 59_999);
        expect((await other.publicPage()).pass!.unitCents).toBe(15000);
        clock.mockReturnValue(t0 + 60_000);
        expect((await other.publicPage()).pass!.unitCents).toBe(19000);
      } finally {
        clock.mockRestore();
      }
    });
  });

  // ─────────────────────────── §5 y finanzas ya publicadas ───────────────────────────
  describe('§5 — rutas y cálculos', () => {
    it('GET /card-show/offer es público, sin caché; sin evento vigente lo dice', async () => {
      const r = await h.api('GET', '/card-show/offer');
      expect(r.status).toBe(200);
      expect(r.headers['cache-control']).toBe('no-store');
      expect(r.body).toEqual({ selling: false, reason: 'noEvent', tier: null, earlyLastDay: null, maxPerOrder: 0, days: [], pass: null });
    });

    it('el resultado del evento no suma la compra de pases colgada de él (kind)', async () => {
      const ev = await mkEvent();
      await seedOrder(ev.id, [{ dayId: ev.days[0].id }], { stripeFeeCents: 500 });
      await seedOrder(ev.id, [], { kind: 'pass', totalCents: 45000, stripeFeeCents: 2000 });
      const s = await events.summary(ev.id);
      expect(s.kpis.ordersPaid).toBe(1);
      expect(s.result).toMatchObject({ ticketsCardCents: 10000, cardFeeCents: 500 });
    });
  });
});
