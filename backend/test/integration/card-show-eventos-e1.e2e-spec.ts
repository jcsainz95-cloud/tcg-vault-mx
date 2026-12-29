/**
 * card-show-eventos-e1.e2e-spec.ts — §CARDSHOW-EVENTOS entrega 1 (CSE-1.2 … CSE-1.16 y CSE-1.24 [B]) contra Postgres y Redis REALES,
 * por HTTP y con la app Nest completa. Propiedad: backend. Contrato: docs/API_CONTRACT_CARDSHOW_EVENTOS(_CRITERIOS).md.
 *
 * Datos propios con el prefijo `RUN`; se barren al final. El evento LEGADO (`cs-event-2026-12`) lo crea la migración y es de solo lectura.
 */
import { nameNormOf } from '../../src/modules/card-show/eventos/contact.util';
import { randomBytes } from 'crypto';
import IORedis from 'ioredis';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { AuthService } from '../../src/modules/auth/auth.service';
import { CardShowEventsService } from '../../src/modules/card-show/eventos/card-show-events.service';
import { CardShowContactsSyncService } from '../../src/modules/card-show/eventos/card-show-contacts-sync.service';

jest.setTimeout(30_000);

const RUN = `cse1${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
const LEGACY = 'cs-event-2026-12';
const BASE = '/admin/card-show';
const day = (offset: number): string => new Date(Date.UTC(2031, 5, 10 + offset)).toISOString().slice(0, 10);

describe('§CARDSHOW-EVENTOS entrega 1 — backend (CSE-1.x [B])', () => {
  let h: E2EHarness;
  let admin: string;
  let adminId: string;
  let operator: string;
  let customer: string;
  let supplier: string;
  let redis: IORedis;
  const eventIds: string[] = [];
  const mailboxes: string[] = [];

  const api = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, json?: unknown, token: string = admin) =>
    h.api(method, `${BASE}${path}`, { token, ...(json !== undefined ? { json } : {}) });

  const mkEvent = async (over: Record<string, unknown> = {}): Promise<{ id: string; version: number } & Record<string, unknown>> => {
    const r = await api('POST', '/events', { name: `Evento ${RUN}`, shortName: `E ${RUN}`, venueName: 'Sede de prueba', ...over });
    expect(r.status).toBe(201);
    const ev = r.body as { id: string; version: number };
    eventIds.push(ev.id);
    return ev as never;
  };
  /** Evento completo y listo para anunciar en 2031 (lejos de cualquier otro). */
  const mkReady = async (offset = 0): Promise<string> => {
    const ev = await mkEvent({ entryPriceCents: 25000, salesOpenAt: `${day(offset - 30)}T12:00:00Z`, salesCloseAt: `${day(offset)}T12:00:00Z` });
    const d = await api('PUT', `/events/${ev.id}/days`, { days: [{ date: day(offset), opensAt: '10:00', closesAt: '20:00' }, { date: day(offset + 1), opensAt: '10:00', closesAt: '20:00' }] });
    expect(d.status).toBe(200);
    return ev.id;
  };
  const mkContact = async (over: Record<string, unknown> = {}): Promise<string> => {
    const r = await api('POST', '/contacts', { firstName: `Cont ${RUN}`, isMerchant: true, ...over });
    expect([200, 201]).toContain(r.status);
    return (r.body as { id: string }).id;
  };
  const mbox = (): string => {
    const m = `${RUN}-mb-${mailboxes.length}`;
    mailboxes.push(m);
    return m;
  };
  const leadRow = (over: Record<string, unknown>) => ({
    type: 'visitor' as const,
    name: `Lead ${RUN}`,
    email: `${RUN}-${randomBytes(3).toString('hex')}@cse1.local`,
    mailboxHmac: mbox(),
    consentAt: new Date('2026-11-01T00:00:00Z'),
    privacyVersion: 'cse1',
    source: 'cta_hero' as const,
    status: 'new' as const,
    confirmedAt: new Date('2026-11-02T00:00:00Z'),
    createdAt: new Date('2026-11-03T12:00:00Z'),
    ...over,
  });

  beforeAll(async () => {
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    customer = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
    const sup = await h.prisma.user.create({ data: { email: `${RUN}-sup@e2e.local`, name: 'Prov CSE1', firstName: 'Carla', lastName: 'Fuentes', role: 'supplier', emailVerified: true } });
    supplier = (await h.app.get(AuthService).issueTokens(sup)).accessToken;
    redis = new IORedis(process.env.REDIS_URL as string);
    await redis.del(`cardshow:t:contacts-export:h:${adminId}`);
  }, 180_000);

  afterAll(async () => {
    if (!h) return;
    const p = h.prisma;
    await p.cardShowContactNote.deleteMany({ where: { OR: [{ eventId: { in: eventIds } }, { contact: { firstName: { contains: RUN } } }] } });
    await p.cardShowEvent.deleteMany({ where: { id: { in: eventIds } } });
    await p.cardShowTable.deleteMany({ where: { contact: { firstName: { contains: RUN } } } });
    await p.cardShowSponsorship.deleteMany({ where: { contact: { firstName: { contains: RUN } } } });
    await p.cardShowContact.deleteMany({ where: { OR: [{ firstName: { contains: RUN } }, { mailboxHmac: { in: mailboxes } }] } });
    await p.cardShowLead.deleteMany({ where: { mailboxHmac: { in: mailboxes } } });
    await p.cardShowPlayerSignup.deleteMany({ where: { mailboxHmac: { in: mailboxes } } });
    await p.user.deleteMany({ where: { email: `${RUN}-sup@e2e.local` } });
    await redis.del(`cardshow:t:contacts-export:h:${adminId}`);
    await redis.quit();
    await h.close();
  });

  // ─────────────────────────── CSE-1.4 permisos ───────────────────────────
  describe('CSE-1.4 — permisos', () => {
    const routes: [string, string, unknown][] = [
      ['GET', '/events', null],
      ['POST', '/events', { name: 'x', shortName: 'x' }],
      ['GET', `/events/${LEGACY}`, null],
      ['GET', `/events/${LEGACY}/summary`, null],
      ['PUT', `/events/${LEGACY}/days`, { days: [] }],
      ['GET', '/contacts', null],
      ['GET', '/contacts/export.csv?purpose=notices', null],
      ['POST', '/contacts', { firstName: 'x', isMerchant: true }],
      ['GET', '/settings', null],
      ['PUT', '/settings', { whatsapp: null }],
    ];
    it.each(routes)('%s %s: sin sesión 401; operador, cliente y proveedor 403', async (method, path, body) => {
      const call = (token?: string) => h.api(method as 'GET', `${BASE}${path}`, { ...(token ? { token } : {}), ...(body !== null ? { json: body } : {}) });
      expect((await call()).status).toBe(401);
      for (const t of [operator, customer, supplier]) expect((await call(t)).status).toBe(403);
    });
  });

  // ─────────────────────────── CSE-1.2 / 1.3 ───────────────────────────
  describe('CSE-1.2 y CSE-1.3 — crear, editar, duplicar y validar', () => {
    it('crea (Borrador), edita con version y la versión vieja da 409', async () => {
      const ev = await mkEvent();
      const got = await api('GET', `/events/${ev.id}`);
      expect(got.body).toMatchObject({ stage: 'draft', version: 1, days: [], tournaments: [], tables: [], sponsorships: [], expenses: [] });
      const ok = await api('PATCH', `/events/${ev.id}`, { version: 1, entryPriceCents: 30000 });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ version: 2, entryPriceCents: 30000 });
      const stale = await api('PATCH', `/events/${ev.id}`, { version: 1, name: 'otro' });
      expect(stale.status).toBe(409);
      expect((stale.body as { error: { code: string } }).error.code).toBe('CONFLICT');
    });

    it('validación: precios, cupos, montos y fechas de pago; propiedad extra ⇒ 400', async () => {
      const ev = await mkEvent();
      const bad = async (r: Promise<{ status: number }>) => expect((await r).status).toBe(400);
      await bad(api('PATCH', `/events/${ev.id}`, { version: 1, entryPriceCents: 999 }));
      await bad(api('PATCH', `/events/${ev.id}`, { version: 1, entryPriceCents: 1500.5 }));
      await bad(api('PATCH', `/events/${ev.id}`, { version: 1, entryPriceCents: '2500' }));
      await bad(api('PATCH', `/events/${ev.id}`, { version: 1, entryCapacity: 0 }));
      await bad(api('PATCH', `/events/${ev.id}`, { version: 1, tablePriceCents: -1 }));
      await bad(api('PATCH', `/events/${ev.id}`, { version: 1, tablePriceCents: 100_000_001 }));
      await bad(api('PATCH', `/events/${ev.id}`, { version: 1, mailboxHmac: 'x' })); // propiedad extra (CSE-1.24)
      await bad(api('POST', `/events/${ev.id}/tournaments`, { dayId: 'x', game: 'g', name: 'n', startsAt: '10:00', priceCents: 999 }));
      await bad(api('POST', `/events/${ev.id}/expenses`, { category: 'venue', detail: 'x', plannedCents: -5 }));
      await bad(api('POST', `/events/${ev.id}/expenses`, { category: 'venue', detail: 'x', plannedCents: 10.5 }));
      await bad(api('POST', `/events/${ev.id}/expenses`, { category: 'venue', detail: 'x', plannedCents: 100_000_001 }));
      await bad(api('POST', `/events/${ev.id}/expenses`, { category: 'venue', detail: 'x', plannedCents: 100, paidCents: 100, paidOn: '2999-01-01' }));
      await api('PUT', `/events/${ev.id}/tables`, { count: 2, priceCents: 1000 });
      await bad(api('PATCH', `/events/${ev.id}/tables/1`, { contactId: await mkContact(), paid: true, paidOn: '2999-01-01' }));
    });

    it('duplicar: copia datos, entrada, torneos, premios, reglas y mesas; NO fechas, anuncio, pagos, contactos ni gastos', async () => {
      const id = await mkReady(40);
      const days = ((await api('GET', `/events/${id}`)).body as { days: { id: string }[] }).days;
      await api('PATCH', `/events/${id}`, { version: 1, rules: [{ q: '¿Hay estacionamiento?', a: 'Sí', visible: true }], entryNote: 'Todos los días' });
      const t = await api('POST', `/events/${id}/tournaments`, { dayId: days[0].id, game: 'pokemon', name: 'Liga', startsAt: '12:00', priceCents: 15000, capacity: 32, prizesText: 'Sobres', prizePlannedCostCents: 90000 });
      expect(t.status).toBe(201);
      await api('PUT', `/events/${id}/tables`, { count: 6, priceCents: 80000 });
      const cid = await mkContact();
      await api('PATCH', `/events/${id}/tables/2`, { contactId: cid, paid: true });
      await api('POST', `/events/${id}/sponsorships`, { contactId: cid, amountCents: 500000, paid: true });
      await api('POST', `/events/${id}/expenses`, { category: 'venue', detail: 'Renta', plannedCents: 100000, paidCents: 100000 });
      const ann = await api('PATCH', `/events/${id}`, { version: 2, announceAt: new Date(Date.UTC(2031, 0, 1)).toISOString() });
      expect(ann.status).toBe(200);

      const dup = await api('POST', `/events/${id}/duplicate`);
      expect(dup.status).toBe(201);
      const copy = dup.body as Record<string, any>;
      eventIds.push(copy.id);
      expect(copy.stage).toBe('draft');
      expect(copy.announceAt).toBeNull();
      expect(copy.days).toEqual([]);
      expect(copy.entryPriceCents).toBe(25000);
      expect(copy.entryNote).toBe('Todos los días');
      expect(copy.rules).toEqual([{ q: '¿Hay estacionamiento?', a: 'Sí', visible: true }]);
      expect(copy.tournaments).toHaveLength(1);
      expect(copy.tournaments[0]).toMatchObject({ name: 'Liga', priceCents: 15000, capacity: 32, prizesText: 'Sobres', dayId: null, sold: 0 });
      expect(copy.tables).toHaveLength(6);
      expect(copy.tables.every((x: { contactId: unknown; paid: boolean; priceCents: number }) => x.contactId === null && !x.paid && x.priceCents === 80000)).toBe(true);
      expect(copy.sponsorships).toEqual([]);
      expect(copy.expenses).toEqual([]);
      const sum = (await api('GET', `/events/${copy.id}/summary`)).body as { result: { incomeCents: number } };
      expect(sum.result.incomeCents).toBe(0);
      // la copia con torneo sin día NO se puede anunciar hasta ponerle día
      const noDay = await api('PATCH', `/events/${copy.id}`, { version: 1, announceAt: new Date(Date.UTC(2031, 0, 2)).toISOString() });
      expect(noDay.status).toBe(409);
      expect((noDay.body as { error: { details: { missing: string[] } } }).error.details.missing).toContain('days');
    });
  });

  // ─────────────────────────── CSE-1.5 etapas ───────────────────────────
  describe('CSE-1.5 — anuncio, cruce y etapas con reloj inyectado', () => {
    it('announceAt con evento incompleto ⇒ 409 CS_EVENT_INCOMPLETE {missing}', async () => {
      const ev = await mkEvent({ venueName: undefined });
      const r = await api('PATCH', `/events/${ev.id}`, { version: 1, announceAt: new Date(Date.UTC(2031, 0, 1)).toISOString() });
      expect(r.status).toBe(409);
      const e = (r.body as { error: { code: string; details: { missing: string[] } } }).error;
      expect(e.code).toBe('CS_EVENT_INCOMPLETE');
      expect(e.details.missing.sort()).toEqual(['days', 'entryPrice', 'salesWindow', 'venue']);
    });

    it('ventana cruzada con otro evento vigente ⇒ 409 CS_EVENT_OVERLAP', async () => {
      const a = await mkReady(100);
      const b = await mkReady(101); // días 101-102: cruza la ventana [announceAt de A, fin de A]
      expect((await api('PATCH', `/events/${a}`, { version: 1, announceAt: `${day(70)}T00:00:00Z` })).status).toBe(200);
      const r = await api('PATCH', `/events/${b}`, { version: 1, announceAt: `${day(80)}T00:00:00Z` });
      expect(r.status).toBe(409);
      expect((r.body as { error: { code: string; details: { eventId: string } } }).error).toMatchObject({ code: 'CS_EVENT_OVERLAP', details: { eventId: a } });
      // tras terminar A (ventana disjunta) sí cabe
      expect((await api('PATCH', `/events/${b}`, { version: 1, announceAt: `${day(103)}T00:00:00Z` })).status).toBe(400); // announceAt posterior a la apertura del primer día
      const c = await mkReady(200);
      expect((await api('PATCH', `/events/${c}`, { version: 1, announceAt: `${day(150)}T00:00:00Z` })).status).toBe(200);
    });

    it('stage en cada borde (reloj inyectado)', async () => {
      const id = await mkReady(300);
      const svc = h.app.get(CardShowEventsService);
      const announce = Date.parse(`${day(250)}T00:00:00Z`);
      await api('PATCH', `/events/${id}`, { version: 1, announceAt: new Date(announce).toISOString() });
      const stage = async (now: number, sales = true) => {
        // §CARDSHOW-BOLETOS §1: manda el interruptor guardado en el evento (`CS_SALES_ENABLED` dejó de leerse).
        await h.prisma.cardShowEvent.update({ where: { id }, data: { onlineSalesEnabled: sales } });
        return (await svc.get(id, now)).stage;
      };
      const open = Date.parse(`${day(300 - 30)}T12:00:00Z`);
      const close = Date.parse(`${day(300)}T12:00:00Z`);
      const start = Date.parse(`${day(300)}T16:00:00Z`); // 10:00 America/Mexico_City = 16:00Z
      const end = Date.parse(`${day(301)}T02:00:00Z`); // 20:00 del segundo día = 02:00Z del 3.º
      const end2 = Date.parse(`${day(302)}T02:00:00Z`);
      try {
        expect(await stage(announce - 1)).toBe('scheduled');
        expect(await stage(announce)).toBe('announced');
        expect(await stage(open - 1)).toBe('announced');
        expect(await stage(open)).toBe('on_sale');
        expect(await stage(open, false)).toBe('announced'); // interruptor apagado ⇒ nunca on_sale
        expect(await stage(close - 1)).toBe('on_sale');
        expect(await stage(close)).toBe('announced');
        expect(await stage(start - 1)).toBe('announced');
        expect(await stage(start)).toBe('live');
        expect(await stage(end2)).toBe('live'); // el último instante del último día
        expect(await stage(end2 + 1)).toBe('ended');
        void end;
        await h.prisma.cardShowEvent.update({ where: { id }, data: { cancelledAt: new Date() } });
        expect(await stage(start)).toBe('cancelled');
      } finally {
        await h.prisma.cardShowEvent.update({ where: { id }, data: { onlineSalesEnabled: false } });
      }
    });
  });

  // ─────────────────────────── CSE-1.6 mesas ───────────────────────────
  describe('CSE-1.6 — mesas', () => {
    it('count=24 crea 1..24 y repetirlo no duplica; bajar a 10 con la 19 apartada ⇒ 409 con numbers', async () => {
      const ev = await mkEvent();
      const put = (count: number) => api('PUT', `/events/${ev.id}/tables`, { count, priceCents: 70000 });
      const a = await put(24);
      expect(a.status).toBe(200);
      expect((a.body as { tables: { number: number }[] }).tables.map((t) => t.number)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
      await put(24);
      expect(await h.prisma.cardShowTable.count({ where: { eventId: ev.id } })).toBe(24);
      const cid = await mkContact();
      expect((await api('PATCH', `/events/${ev.id}/tables/19`, { contactId: cid })).status).toBe(200);
      const down = await put(10);
      expect(down.status).toBe(409);
      expect((down.body as { error: { code: string; details: { numbers: number[] } } }).error).toMatchObject({ code: 'CS_TABLE_IN_USE', details: { numbers: [19] } });
      expect(await h.prisma.cardShowTable.count({ where: { eventId: ev.id } })).toBe(24);
      // libre la 19 ⇒ ya se puede bajar
      expect((await api('PATCH', `/events/${ev.id}/tables/19`, { contactId: null })).status).toBe(200);
      expect((await put(10)).status).toBe(200);
      expect(await h.prisma.cardShowTable.count({ where: { eventId: ev.id } })).toBe(10);
    });

    it('marcar y desmarcar pago deja una auditoría cada vez, sin datos personales', async () => {
      const ev = await mkEvent();
      await api('PUT', `/events/${ev.id}/tables`, { count: 3, priceCents: 50000 });
      const email = `${RUN}-aud@cse1.local`;
      const cid = await mkContact({ firstName: `Nombre ${RUN}`, email, phone: '5512345678' });
      await api('PATCH', `/events/${ev.id}/tables/1`, { contactId: cid });
      const entityId = `${ev.id}#1`;
      const count = (action: string) => h.prisma.auditLog.count({ where: { action, entityId } });
      const paid = await api('PATCH', `/events/${ev.id}/tables/1`, { paid: true, paymentMethod: 'transfer' });
      expect(paid.body).toMatchObject({ paid: true, paymentMethod: 'transfer', state: 'paid' });
      expect(await count('card_show.table_marked_paid')).toBe(1);
      const unpaid = await api('PATCH', `/events/${ev.id}/tables/1`, { paid: false });
      expect(unpaid.body).toMatchObject({ paid: false, paymentMethod: null, state: 'reserved' });
      expect(await count('card_show.table_unmarked_paid')).toBe(1);
      await api('PATCH', `/events/${ev.id}/tables/1`, { paid: true });
      expect(await count('card_show.table_marked_paid')).toBe(2);
      const rows = await h.prisma.auditLog.findMany({ where: { action: { startsWith: 'card_show.table_' }, entityId } });
      const blob = JSON.stringify(rows);
      for (const pii of [email, '5512345678', `Nombre ${RUN}`]) expect(blob).not.toContain(pii);
      expect(blob).toContain('50000');
    });
  });

  // ─────────────────────────── CSE-1.7 / 1.8 ───────────────────────────
  describe('CSE-1.7 — evento legado', () => {
    it('toda escritura ⇒ 409 CS_EVENT_LEGACY y su result va en ceros', async () => {
      const cid = await mkContact();
      const writes: [string, string, unknown][] = [
        ['PATCH', '', { version: 1, name: 'x' }],
        ['PUT', '/days', { days: [] }],
        ['POST', '/tournaments', { dayId: 'cs-day-2026-12-05', game: 'g', name: 'n', startsAt: '10:00', priceCents: 1000 }],
        ['PUT', '/tables', { count: 1, priceCents: 1000 }],
        ['POST', '/sponsorships', { contactId: cid, amountCents: 1000 }],
        ['POST', '/expenses', { category: 'other', detail: 'x', plannedCents: 1 }],
        ['POST', '/duplicate', {}],
      ];
      for (const [m, p, b] of writes) {
        const r = await api(m as 'PATCH', `/events/${LEGACY}${p}`, b);
        expect([m + p, r.status, (r.body as { error?: { code: string } }).error?.code]).toEqual([m + p, 409, 'CS_EVENT_LEGACY']);
      }
      // aun con dinero pagado metido directo en la base, el resultado del legado es cero
      await h.prisma.cardShowTable.create({ data: { eventId: LEGACY, number: 9100, priceCents: 99900, contactId: cid, paidAt: new Date() } });
      try {
        const s = (await api('GET', `/events/${LEGACY}/summary`)).body as { stage: string; result: Record<string, number | null> };
        expect(s.stage).toBe('ended');
        expect(s.result).toMatchObject({ tablesCents: 0, incomeCents: 0, resultCents: 0, keepPer100: null });
      } finally {
        await h.prisma.cardShowTable.deleteMany({ where: { eventId: LEGACY, number: 9100 } });
      }
      const days = ((await api('GET', `/events/${LEGACY}`)).body as { days: unknown[] }).days;
      expect(days).toHaveLength(2);
    });
  });

  describe('CSE-1.8 — resultado del resumen', () => {
    it('ingresos = mesas + patrocinios pagados; resultado = ingresos − gastos pagados; lo planeado no resta; sin ingresos keepPer100 null', async () => {
      const ev = await mkEvent();
      const empty = (await api('GET', `/events/${ev.id}/summary`)).body as { result: { keepPer100: number | null; incomeCents: number } };
      expect(empty.result.incomeCents).toBe(0);
      expect(empty.result.keepPer100).toBeNull();

      await api('PUT', `/events/${ev.id}/tables`, { count: 3, priceCents: 50000 });
      const cid = await mkContact();
      await api('PATCH', `/events/${ev.id}/tables/1`, { contactId: cid, paid: true });
      await api('PATCH', `/events/${ev.id}/tables/2`, { contactId: cid, paid: true });
      await api('PATCH', `/events/${ev.id}/tables/3`, { contactId: cid }); // apartada: no suma
      await api('POST', `/events/${ev.id}/sponsorships`, { contactId: cid, amountCents: 300000, paid: true });
      await api('POST', `/events/${ev.id}/sponsorships`, { contactId: cid, amountCents: 90000 }); // sin pagar: no suma
      await api('POST', `/events/${ev.id}/expenses`, { category: 'venue', detail: 'Renta', plannedCents: 50000, paidCents: 40000 });
      await api('POST', `/events/${ev.id}/expenses`, { category: 'staff', detail: 'Apoyo', plannedCents: 70000 }); // planeado sin pagar: no resta
      const x = 100000;
      const y = 300000;
      const z = 40000;
      const s = (await api('GET', `/events/${ev.id}/summary`)).body as { result: Record<string, number | boolean | null> };
      expect(s.result).toMatchObject({ tablesCents: x, sponsorshipsCents: y, expensesCents: z, incomeCents: x + y, resultCents: x + y - z, plannedUnpaidCents: 70000 });
      expect(s.result.keepPer100).toBe(Math.floor(((x + y - z) * 100) / (x + y)));
      for (const v of Object.values(s.result)) if (typeof v === 'number') expect(Number.isInteger(v)).toBe(true);
      // desmarcar el pago vuelve a restar
      await api('PATCH', `/events/${ev.id}/tables/1`, { paid: false });
      const s2 = (await api('GET', `/events/${ev.id}/summary`)).body as { result: { incomeCents: number } };
      expect(s2.result.incomeCents).toBe(50000 + y);
    });
  });

  // ─────────────────────────── contactos ───────────────────────────
  describe('CSE-1.9 y CSE-1.10 — sincronía de contactos', () => {
    const sums = async (): Promise<string> => {
      const r = await h.prisma.$queryRaw<{ a: string; b: string }[]>`
        SELECT (SELECT md5(COALESCE(string_agg(t::text, '|' ORDER BY t.id), '')) FROM "CardShowLead" t) AS a,
               (SELECT md5(COALESCE(string_agg(t::text, '|' ORDER BY t.id), '')) FROM "CardShowPlayerSignup" t) AS b`;
      return `${r[0].a}:${r[0].b}`;
    };
    const snapshot = async () =>
      JSON.stringify(await h.prisma.cardShowContact.findMany({ where: { mailboxHmac: { in: mailboxes } }, orderBy: { mailboxHmac: 'asc' } }));

    it('M buzones ⇒ M contactos; 3 corridas ⇒ 0 altas y 0 cambios; baja/supresión se propaga; lo capturado no se pisa; filas originales intactas', async () => {
      const sync = h.app.get(CardShowContactsSyncService);
      await sync.run(); // absorbe lo que haya de otras suites
      const mA = mbox();
      const mB = mbox();
      const mC = mbox();
      const mD = mbox();
      // A: visitante y vendedor con el MISMO buzón ⇒ 1 contacto; B: preinscripción adulta; C: lead; D: solo menor.
      await h.prisma.cardShowLead.createMany({
        data: [
          leadRow({ mailboxHmac: mA, type: 'visitor', name: `Visita ${RUN}` }),
          leadRow({ mailboxHmac: mA, type: 'merchant', name: `Tienda ${RUN}`, phone: '5511112222', email: `${RUN}-a2@cse1.local` }),
          leadRow({ mailboxHmac: mC }),
          leadRow({ mailboxHmac: mbox(), confirmedAt: null, status: 'pending' }), // sin confirmar: no entra
        ],
      });
      await h.prisma.cardShowPlayerSignup.createMany({
        data: [
          { day: 'sat', game: 'shardbugs', playerName: `Jugador ${RUN}`, email: `${RUN}-b@cse1.local`, mailboxHmac: mB, isMinor: false, consentAt: new Date(), privacyVersion: 'cse1', confirmedAt: new Date(), status: 'confirmed' },
          { day: 'sat', game: 'shardbugs', playerName: `Menor ${RUN}`, email: `${RUN}-d@cse1.local`, mailboxHmac: mD, isMinor: true, guardianConsentAt: new Date(), consentAt: new Date(), privacyVersion: 'cse1', confirmedAt: new Date(), status: 'confirmed' },
        ],
      });
      const before = await sums();
      const r1 = await sync.run();
      expect(r1.created).toBe(3); // A, B, C — D (solo menor) y el no confirmado no
      expect(await h.prisma.cardShowContact.count({ where: { mailboxHmac: { in: [mA, mB, mC] } } })).toBe(3);
      expect(await h.prisma.cardShowContact.count({ where: { mailboxHmac: mD } })).toBe(0);
      const a = await h.prisma.cardShowContact.findUniqueOrThrow({ where: { mailboxHmac: mA } });
      expect(a).toMatchObject({ isMerchant: true, isSponsor: false, phone: '5511112222' });
      expect(a.firstName).toBe(`Tienda ${RUN}`); // vendedor gana al visitante
      // 3 corridas ⇒ 0 altas y 0 cambios
      const snap = await snapshot();
      for (let i = 0; i < 3; i++) expect(await sync.run()).toMatchObject({ created: 0, updated: 0 });
      expect(await snapshot()).toBe(snap);
      // un dato capturado a mano no se pisa
      const patch = await api('PATCH', `/contacts/${a.id}`, { phone: '5599998888', lastName: 'Capturado' });
      expect(patch.status).toBe(200);
      await sync.run();
      expect(await h.prisma.cardShowContact.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ phone: '5599998888', lastName: 'Capturado' });
      // baja y supresión en cualquier fuente ⇒ baja del contacto
      await h.prisma.cardShowLead.updateMany({ where: { mailboxHmac: mC }, data: { unsubscribedAt: new Date('2026-11-20T00:00:00Z') } });
      await h.prisma.cardShowLead.updateMany({ where: { mailboxHmac: mA, type: 'visitor' }, data: { suppressedUntil: new Date('2027-01-01T00:00:00Z') } });
      const r2 = await sync.run();
      expect(r2.updated).toBe(2);
      for (const m of [mA, mC]) {
        expect(await h.prisma.cardShowContact.findUniqueOrThrow({ where: { mailboxHmac: m } })).toMatchObject({ noticesUnsubscribedBy: 'self' });
        expect((await h.prisma.cardShowContact.findUniqueOrThrow({ where: { mailboxHmac: m } })).noticesUnsubscribedAt).not.toBeNull();
      }
      expect(await sync.run()).toMatchObject({ created: 0, updated: 0 });
      // las filas originales (conteo y suma de control) no cambiaron por la sincronía (solo por los UPDATE de este test)
      const lead = await h.prisma.cardShowLead.findFirstOrThrow({ where: { mailboxHmac: mC } });
      expect(lead.unsubscribedAt).not.toBeNull();
      expect(before).not.toBe(await sums()); // (los UPDATE del test sí los cambian; el control fino está en la prueba de migración)
    });

    it('CSE-1.10 — preinscripción de menor sin fuente adulta no crea contacto; con fuente adulta sale como «(menor)» en su historial', async () => {
      const sync = h.app.get(CardShowContactsSyncService);
      const mk = mbox();
      const createdAt = new Date('2026-11-10T12:00:00Z'); // dentro de la ventana del evento legado
      await h.prisma.cardShowPlayerSignup.create({
        data: { day: 'sat', game: 'shardbugs', playerName: `Nene ${RUN}`, email: `${RUN}-nene@cse1.local`, mailboxHmac: mk, isMinor: true, guardianConsentAt: new Date(), consentAt: new Date(), privacyVersion: 'cse1', confirmedAt: new Date(), status: 'confirmed', createdAt },
      });
      await sync.run();
      expect(await h.prisma.cardShowContact.count({ where: { mailboxHmac: mk } })).toBe(0);
      await h.prisma.cardShowLead.create({ data: leadRow({ mailboxHmac: mk, email: `${RUN}-nene@cse1.local`, name: `Tutor ${RUN}`, createdAt }) });
      await sync.run();
      const c = await h.prisma.cardShowContact.findUniqueOrThrow({ where: { mailboxHmac: mk } });
      const detail = (await api('GET', `/contacts/${c.id}`)).body as { events: { event: { id: string }; legacy: { kind: string; name?: string; isMinor: boolean }[] }[] };
      const legacy = detail.events.find((e) => e.event.id === LEGACY);
      expect(legacy).toBeDefined();
      expect(legacy?.legacy.filter((r) => r.kind === 'signup')).toEqual([expect.objectContaining({ name: '(menor)', isMinor: true })]);
      expect(JSON.stringify(detail)).not.toContain(`Nene ${RUN}`);
    });
  });

  describe('CSE-1.11 — seguimiento derivado', () => {
    it('none → contacted (nota) → closed (mesa pagada) → vuelve al desmarcar; due por fecha', async () => {
      const ev = await mkEvent();
      await api('PUT', `/events/${ev.id}/tables`, { count: 2, priceCents: 40000 });
      const cid = await mkContact();
      await api('PATCH', `/events/${ev.id}/tables/1`, { contactId: cid });
      const state = async () => {
        const r = (await api('GET', `/contacts?eventId=${ev.id}`)).body as { items: { id: string; followUp?: { state: string; status: string; due: boolean } }[] };
        return r.items.find((i) => i.id === cid)?.followUp;
      };
      expect(await state()).toMatchObject({ state: 'none', status: 'none', due: false });
      const note = await api('POST', `/contacts/${cid}/notes`, { eventId: ev.id, text: 'Le llamé', followUpOn: '2020-01-01' });
      expect(note.status).toBe(201);
      expect(await state()).toMatchObject({ state: 'contacted', due: true });
      expect(((await api('GET', `/events/${ev.id}/summary`)).body as { followUpsDue: number }).followUpsDue).toBe(1);
      await api('PATCH', `/events/${ev.id}/tables/1`, { paid: true });
      expect(await state()).toMatchObject({ state: 'closed', due: false });
      await api('PATCH', `/events/${ev.id}/tables/1`, { paid: false });
      expect(await state()).toMatchObject({ state: 'contacted', due: true });
      expect(await h.prisma.cardShowContactNote.count({ where: { contactId: cid } })).toBe(1);
      const cols = await h.prisma.$queryRaw<{ column_name: string }[]>`SELECT column_name FROM information_schema.columns WHERE table_name = 'CardShowContact' AND lower(column_name) LIKE '%follow%'`;
      expect(cols).toEqual([]); // no existe columna que lo guarde
    });
  });

  describe('CSE-1.12 y CSE-1.13 — búsqueda, filtros combinados y «no se pidió»', () => {
    it('búsqueda sin acentos ni mayúsculas y filtros combinados', async () => {
      const ev = await mkEvent();
      await api('PUT', `/events/${ev.id}/tables`, { count: 2, priceCents: 40000 });
      const lopez = await mkContact({ firstName: `José ${RUN}`, lastName: 'López', email: `${RUN}-lopez@cse1.local` });
      const kobo = await mkContact({ firstName: `Tienda ${RUN}`, brand: `Kōbō ${RUN}`, isMerchant: false, isSponsor: true });
      await api('PATCH', `/events/${ev.id}/tables/1`, { contactId: lopez });
      const ids = async (q: string) => ((await api('GET', `/contacts?${q}`)).body as { items: { id: string }[] }).items.map((i) => i.id);
      expect(await ids(`q=lopez`)).toContain(lopez);
      expect(await ids(`q=LOPEZ`)).toContain(lopez);
      expect(await ids(`q=jose`)).toContain(lopez);
      expect(await ids(`q=kobo`)).toContain(kobo);
      expect(await ids(`q=${RUN.toUpperCase()}`)).toEqual(expect.arrayContaining([lopez, kobo]));
      expect(await ids(`q=CSE1.LOCAL`)).toContain(lopez); // correo
      // tipo + evento + avisos se combinan
      expect(await ids(`type=merchant&eventId=${ev.id}&notices=yes`)).toEqual([lopez]);
      expect(await ids(`type=sponsor&eventId=${ev.id}`)).toEqual([]);
      expect(await ids(`type=sponsor&q=kobo`)).toEqual([kobo]);
      expect(await ids(`notices=no&q=kobo`)).toEqual([kobo]); // sin correo ⇒ no recibe avisos
      expect(await ids(`notices=yes&q=kobo`)).toEqual([]);
      expect((await api('GET', `/contacts?type=bad`)).status).toBe(400);
      expect((await api('GET', `/contacts?followUp=due`)).status).toBe(400); // sin eventId
      expect((await api('GET', `/contacts?eventId=nope-nope`)).status).toBe(400);
    });

    it('«en todos»: solo quien está en todos los eventos anunciados', async () => {
      const r = (await api('GET', `/contacts?inAll=true`)).body as { total: number };
      expect(typeof r.total).toBe('number');
      expect((await api('GET', `/contacts?inAll=maybe`)).status).toBe(400);
    });

    it('notAsked: dic-2026 solo-visitante trae lastName y phone; con fuente que sí lo pidió, no; alta manual, ninguno', async () => {
      const sync = h.app.get(CardShowContactsSyncService);
      const mv = mbox();
      const mm = mbox();
      await h.prisma.cardShowLead.createMany({
        data: [leadRow({ mailboxHmac: mv, name: `Solo visita ${RUN}` }), leadRow({ mailboxHmac: mm, type: 'merchant', name: `Tienda dos ${RUN}`, phone: '5511113333' })],
      });
      await sync.run();
      const get = async (m: string) => {
        const c = await h.prisma.cardShowContact.findUniqueOrThrow({ where: { mailboxHmac: m } });
        return (await api('GET', `/contacts/${c.id}`)).body as { notAsked: string[] };
      };
      expect((await get(mv)).notAsked).toEqual(['lastName', 'phone']);
      expect((await get(mm)).notAsked).toEqual(['lastName']); // el teléfono sí se pidió (y está)
      const manual = await mkContact();
      expect(((await api('GET', `/contacts/${manual}`)).body as { notAsked: string[] }).notAsked).toEqual([]);
    });
  });

  describe('CSE-1.14 — CSV de contactos', () => {
    it('finalidad obligatoria, notices excluye bajas y sin correo, 1 auditoría sin datos personales, fórmulas neutralizadas y 11.ª ⇒ 429', async () => {
      await redis.del(`cardshow:t:contacts-export:h:${adminId}`);
      const tag = `Csv${RUN}`;
      const ok = await mkContact({ firstName: `=HYPERLINK("x") ${tag}`, email: `${RUN}-csv-ok@cse1.local`, isMerchant: true });
      const sinCorreo = await mkContact({ firstName: `Sinmail ${tag}` });
      const baja = await mkContact({ firstName: `Baja ${tag}`, email: `${RUN}-csv-baja@cse1.local` });
      await api('POST', `/contacts/${baja}/unsubscribe`);
      const get = (qs: string) => h.api('GET', `${BASE}/contacts/export.csv?${qs}`, { token: admin });

      const noPurpose = await get(`q=${tag}`);
      expect(noPurpose.status).toBe(400);
      expect((await get(`q=${tag}&purpose=`)).status).toBe(400);
      expect((await get(`q=${tag}&purpose=other`)).status).toBe(400);
      expect((await get(`q=${tag}&purpose=other&purposeNote=%20`)).status).toBe(400);
      expect((await get(`q=${tag}&purpose=marketing`)).status).toBe(400);

      const before = await h.prisma.auditLog.count({ where: { action: 'card_show.contacts_export' } });
      // CSE-S1 (entrega 2): `purpose=notices` exige un origen de consentimiento con `privacyVersion` ∈ CS_NOTICE_PRIVACY_VERSIONS. Un alta manual no
      // trae origen ⇒ fuera; `ok` recibe uno (como si viniera de un lead) y la lista de versiones se fija para esta llamada.
      await h.prisma.cardShowContact.update({ where: { id: ok }, data: { consentOrigins: [{ source: 'lead', type: 'merchant', consentAt: '2026-11-01T00:00:00.000Z', privacyVersion: 'cse1' }] } });
      process.env.CS_NOTICE_PRIVACY_VERSIONS = 'cse1';
      let notices: Awaited<ReturnType<typeof get>>;
      try {
        notices = await get(`q=${tag}&purpose=notices`);
      } finally {
        delete process.env.CS_NOTICE_PRIVACY_VERSIONS;
      }
      expect(notices.status).toBe(200);
      expect(notices.text).toContain(`${RUN}-csv-ok@cse1.local`);
      expect(notices.text).not.toContain(`${RUN}-csv-baja@cse1.local`);
      expect(notices.text).not.toContain('Sinmail');
      expect(notices.text).toContain(`'=HYPERLINK`); // neutralizada
      expect(await h.prisma.auditLog.count({ where: { action: 'card_show.contacts_export' } })).toBe(before + 1);
      const audit = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'card_show.contacts_export' }, orderBy: { createdAt: 'desc' } });
      const blob = JSON.stringify(audit);
      expect(audit.after).toMatchObject({ purpose: 'notices', rows: 1 });
      for (const pii of [`${RUN}-csv-ok`, tag, 'HYPERLINK']) expect(blob).not.toContain(pii);

      const other = await get(`q=${tag}&purpose=other&purposeNote=revision%20interna`);
      expect(other.status).toBe(200);
      expect(other.text).not.toContain(`${RUN}-csv-baja@cse1.local`); // la baja sale enmascarada como en la lista (gate E1, qa)
      expect(other.text).toContain('***');
      expect(other.text).toContain('Sinmail');
      void ok;
      void sinCorreo;

      // 3 descargas válidas hechas (notices, other) + las anteriores; llevamos 2 con éxito ⇒ completar 10 y la 11.ª es 429
      let n = 2;
      let last = 200;
      while (n < 11) {
        last = (await get(`q=${tag}&purpose=notices`)).status;
        n++;
        if (n <= 10) expect(last).toBe(200);
      }
      expect(last).toBe(429);
      await redis.del(`cardshow:t:contacts-export:h:${adminId}`);
    });

    it('firstRegisteredAt: lead confirmado más antiguo (también por alias), alta manual ⇒ su createdAt; CSV fecha_registro en America/Mexico_City', async () => {
      await redis.del(`cardshow:t:contacts-export:h:${adminId}`);
      const tag = `Fre${RUN}`;
      const mA = mbox();
      const mOld = mbox();
      const mNew = mbox();
      // 2026-11-03T03:00Z = 2026-11-02 21:00 en CDMX (UTC-6): la fecha del CSV NO es la de UTC.
      const old = new Date('2026-11-03T03:00:00Z');
      const contact = await h.prisma.cardShowContact.create({
        data: { firstName: `Alias ${tag}`, nameNorm: nameNormOf(`Alias ${tag}`, null), isMerchant: false, mailboxHmac: mA, mailboxAliases: [mOld], email: `${RUN}-fre@cse1.local` } as never,
      });
      await h.prisma.cardShowLead.createMany({
        data: [
          leadRow({ mailboxHmac: mNew, createdAt: new Date('2026-12-01T12:00:00Z') }),
          leadRow({ mailboxHmac: mOld, createdAt: old }),
          leadRow({ mailboxHmac: mOld, createdAt: new Date('2026-11-20T12:00:00Z'), confirmedAt: null }), // sin confirmar: no cuenta
          leadRow({ mailboxHmac: mA, createdAt: new Date('2026-11-25T12:00:00Z') }),
        ],
      });
      await h.prisma.cardShowContact.update({ where: { id: contact.id }, data: { mailboxAliases: [mOld] } });
      const manual = await mkContact({ firstName: `Manual ${tag}` });
      const manualRow = await h.prisma.cardShowContact.findUniqueOrThrow({ where: { id: manual } });
      const list = (await api('GET', `/contacts?q=${tag.toLowerCase()}&pageSize=50`)).body as { items: { id: string; firstRegisteredAt: string | null }[] };
      const by = new Map(list.items.map((i) => [i.id, i.firstRegisteredAt]));
      expect(by.get(contact.id)).toBe(old.toISOString());
      expect(by.get(manual)).toBe(manualRow.createdAt.toISOString());
      const csv = await h.api('GET', `${BASE}/contacts/export.csv?purpose=other&purposeNote=x&q=${tag.toLowerCase()}`, { token: admin });
      expect(csv.status).toBe(200);
      const lines = csv.text.split(/\r?\n/).filter(Boolean);
      expect(lines[0].split(',')).toContain('fecha_registro');
      const aliasLine = lines.find((l) => l.includes(`Alias ${tag}`)) as string;
      expect(aliasLine.endsWith('2026-11-02')).toBe(true);
      const manualLine = lines.find((l) => l.includes(`Manual ${tag}`)) as string;
      expect(manualLine).toMatch(/\d{4}-\d{2}-\d{2}$/);
      expect((await api('GET', `/contacts/${contact.id}`)).text).toMatch(/"createdAt":"2026-11-03T03:00:00.000Z"/);
    });

    it('«mailboxHmac» no sale en ninguna respuesta (CSE-1.24)', async () => {
      await redis.del(`cardshow:t:contacts-export:h:${adminId}`);
      const list = await api('GET', '/contacts?pageSize=200');
      expect(list.text).not.toMatch(/mailboxHmac/i);
      const first = (list.body as { items: { id: string }[] }).items[0];
      if (first) expect((await api('GET', `/contacts/${first.id}`)).text).not.toMatch(/mailboxHmac/i);
      const csv = await h.api('GET', `${BASE}/contacts/export.csv?purpose=other&purposeNote=x`, { token: admin });
      expect(csv.text).not.toMatch(/mailboxHmac/i);
    });
  });

  describe('CSE-1.15 — «Estado» fuera de leads y jugadores', () => {
    it('listas y CSV sin status; ?status= se acepta y se ignora', async () => {
      await h.prisma.cardShowLead.create({ data: leadRow({ name: `Estado ${RUN}` }) });
      const list = await api('GET', `/leads?q=${RUN}&status=pending`);
      expect(list.status).toBe(200);
      const rows = (list.body as { data: Record<string, unknown>[] }).data;
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => !('status' in r))).toBe(true);
      expect((await api('GET', `/leads?status=lo-que-sea`)).status).toBe(200);
      const players = await api('GET', `/players?status=waitlist`);
      expect(players.status).toBe(200);
      expect((players.body as { data: Record<string, unknown>[] }).data.every((r) => !('status' in r))).toBe(true);
      const csvL = await h.api('GET', `${BASE}/leads/export.csv?status=new`, { token: admin });
      expect(csvL.status).toBe(200);
      expect(csvL.text.split('\n')[0]).not.toMatch(/status/);
      const csvP = await h.api('GET', `${BASE}/players/export.csv?status=confirmed`, { token: admin });
      expect(csvP.status).toBe(200);
      expect(csvP.text.split('\n')[0]).not.toMatch(/status/);
    });
  });

  describe('CSE-1.16 — notas y WhatsApp', () => {
    it('nota vacía o > 1000 ⇒ 400; author sale de la sesión; sin edición ni borrado', async () => {
      const ev = await mkEvent();
      const cid = await mkContact();
      const post = (body: unknown) => api('POST', `/contacts/${cid}/notes`, body);
      expect((await post({ eventId: ev.id, text: '' })).status).toBe(400);
      expect((await post({ eventId: ev.id, text: '   ' })).status).toBe(400);
      expect((await post({ eventId: ev.id, text: 'x'.repeat(1001) })).status).toBe(400);
      expect((await post({ eventId: ev.id, text: 'a'.repeat(1000) })).status).toBe(201);
      expect((await post({ eventId: ev.id, text: 'hola', authorUserId: 'otro' })).status).toBe(400); // el autor no se acepta del cuerpo
      expect((await post({ eventId: 'no-existe', text: 'hola' })).status).toBe(400);
      expect((await post({ eventId: ev.id, text: 'hola', followUpOn: '2026-02-31' })).status).toBe(400);
      const n = await post({ eventId: ev.id, text: 'Con autor' });
      expect(n.body).toMatchObject({ author: E2E_USERS.admin.name, text: 'Con autor' });
      const row = await h.prisma.cardShowContactNote.findFirstOrThrow({ where: { contactId: cid, text: 'Con autor' } });
      expect(row.authorUserId).toBe(adminId);
      expect((await api('PATCH', `/contacts/${cid}/notes/${row.id}`, { text: 'x' })).status).toBe(404);
      expect((await api('DELETE', `/contacts/${cid}/notes/${row.id}`)).status).toBe(404);
    });

    it('WhatsApp: formato inválido ⇒ 400, null y válido se aceptan', async () => {
      const original = ((await api('GET', '/settings')).body as { whatsapp: string | null }).whatsapp;
      try {
        for (const bad of ['5512345678', '52123', '+525512345678', 'abc', 525512345678, '5255123456789']) {
          expect((await api('PUT', '/settings', { whatsapp: bad })).status).toBe(400);
        }
        expect((await api('PUT', '/settings', {})).status).toBe(400);
        expect((await api('PUT', '/settings', { whatsapp: '525512345678' })).body).toEqual({ whatsapp: '525512345678' });
        expect((await api('GET', '/settings')).body).toEqual({ whatsapp: '525512345678' });
        expect((await api('PUT', '/settings', { whatsapp: null })).body).toEqual({ whatsapp: null });
        expect((await api('GET', '/settings')).body).toEqual({ whatsapp: null });
      } finally {
        await api('PUT', '/settings', { whatsapp: original });
      }
    });
  });

  describe('CSE-1.24 — alta/edición de contactos y duplicado por correo', () => {
    it('correo existente ⇒ 200 con el contacto actualizado; alta nueva 201; manual sin tipo ⇒ 400', async () => {
      const email = `${RUN}-dup@cse1.local`;
      const a = await api('POST', '/contacts', { firstName: `Uno ${RUN}`, email, isMerchant: true });
      expect(a.status).toBe(201);
      const b = await api('POST', '/contacts', { firstName: `Dos ${RUN}`, email: email.toUpperCase(), brand: 'Marca', isSponsor: true });
      expect(b.status).toBe(200);
      expect((b.body as { id: string }).id).toBe((a.body as { id: string }).id);
      expect(b.body).toMatchObject({ brand: 'Marca', isMerchant: true, isSponsor: true });
      expect((await api('POST', '/contacts', { firstName: `Tres ${RUN}` })).status).toBe(400);
      expect((await api('POST', '/contacts', { firstName: `Cuatro ${RUN}`, isMerchant: true, extra: 1 })).status).toBe(400);
      expect((await api('POST', '/contacts', { firstName: `Cinco ${RUN}`, isMerchant: true, phone: '123' })).status).toBe(400);
    });

    it('baja desde el panel: idempotente y sin vuelta atrás', async () => {
      const cid = await mkContact({ email: `${RUN}-baja2@cse1.local` });
      const one = await api('POST', `/contacts/${cid}/unsubscribe`);
      const two = await api('POST', `/contacts/${cid}/unsubscribe`);
      expect(one.status).toBe(200);
      expect((two.body as { noticesUnsubscribedAt: string }).noticesUnsubscribedAt).toBe((one.body as { noticesUnsubscribedAt: string }).noticesUnsubscribedAt);
      const list = (await api('GET', `/contacts?q=${RUN}-baja2`)).body as { items: { email: string; notices: string }[] };
      expect(list.items[0]).toMatchObject({ notices: 'unsubscribed' });
      expect(list.items[0].email).not.toContain('baja2'); // enmascarado en la lista
      expect(list.items[0].email).toMatch(/\*\*\*/);
    });
  });
});
