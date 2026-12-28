/**
 * card-show-boletos-e3-asistentes.e2e-spec.ts — §CARDSHOW-BOLETOS E3, §11 «Asistentes» y su descarga (CSB-44, CSB-50): quién
 * entra, sin correo ni celular. Contra la aplicación armada y Postgres real. Datos inventados.
 */
import Redis from 'ioredis';
import { randomBytes, randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { cardShowSeed } from './helpers/card-show-e3-seed';
import { E2E_USERS } from '../../prisma/e2e-fixtures';

const RUN = `csb6a-${randomBytes(3).toString('hex')}`;
const FIELDS = ['arrivals', 'attendee', 'date', 'entries', 'id', 'isMinor', 'kind', 'order', 'origin', 'paymentMethod', 'priceCents', 'tier', 'used'];
const HEADER = 'tipo,asistente,es_menor,fecha,tarifa,precio_mxn,origen,pago,llegadas,entradas_usadas,entradas,numero_compra,comprador';

type Item = {
  kind: string; id: string; attendee: string; isMinor: boolean; date: string | null; tier: string | null; priceCents: number;
  origin: string; paymentMethod: string; arrivals: string[]; used: number | null; entries: number | null; order: { number: string; buyerName: string };
};
type Page = { total: number; page: number; pageSize: number; items: Item[] };
type ApiError = { error: { code: string; details?: { field?: string } } };

describe('§CARDSHOW-BOLETOS E3 — «Asistentes» y su descarga', () => {
  let h: E2EHarness;
  let admin: string;
  let operator: string;
  let customer: string;
  let seed: ReturnType<typeof cardShowSeed>;
  let redis: Redis;

  const get = (path: string, token: string = admin) => h.api('GET', `/admin/card-show/events/${path}`, { token });
  const list = async (eventId: string, query = '') => (await get(`${eventId}/attendees${query}`)).body as Page;
  const names = async (eventId: string, query = '') => (await list(eventId, query)).items.map((i) => i.attendee);
  const csv = (eventId: string, query = '?purpose=event_logistics', token: string = admin) => get(`${eventId}/attendees/export.csv${query}`, token);
  const lines = (text: string) => text.replace(/^\ufeff/, '').trimEnd().split('\n');
  const freeExports = async () => {
    const keys = await redis.keys('*attendees-export*');
    if (keys.length) await redis.del(...keys);
  };

  beforeAll(async () => {
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    customer = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    seed = cardShowSeed(h, RUN);
    redis = new Redis(process.env.REDIS_URL as string);
  }, 180_000);
  beforeEach(freeExports);
  afterEach(async () => seed.wipe());
  afterAll(async () => {
    await freeExports();
    redis.disconnect();
    await h?.close();
  });

  /** Dos días, un pase usado en esta edición y en otra, puerta, menor, y todo lo que NO debe salir. */
  const scene = async () => {
    const ev = await seed.event({}, ['2027-04-17', '2027-04-18']);
    const other = await seed.event({}, ['2027-06-19']);
    const [sat, sun] = ev.days.map((d) => d.id);
    const s = await seed.season(2027);
    const a = await seed.order(ev.id, {
      tickets: [
        { dayId: sun, first: 'Ana', last: 'Ledesma', cents: 6000, tier: 'early' },
        { dayId: sat, first: 'Ana', last: 'Ledesma', cents: 6000, tier: 'early', arrivals: ['2027-04-17T17:30:00Z'] },
        { dayId: sat, first: 'Beto', last: 'Núñez', minor: true },
      ],
    });
    const door = await seed.order(ev.id, { tickets: [{ dayId: sun, first: '=HYPERLINK', last: 'Cira, "la" primera' }], over: { channel: 'door', paymentMethod: 'cash' } });
    await seed.order(ev.id, { tickets: [{ dayId: sat, first: 'Devuelta', status: 'refunded' }], over: { status: 'refunded' } });
    await seed.order(ev.id, { tickets: [{ dayId: sat, first: 'Disputa', status: 'valid' }], over: { status: 'disputed' } });
    await seed.order(ev.id, { tickets: [{ dayId: sat, first: 'Apartada', status: 'reserved' }], over: { status: 'pending', paidAt: null } });
    await seed.order(other.id, { tickets: [{ dayId: other.days[0].id, first: 'Junio' }] });
    const pass = await seed.order(ev.id, {
      passes: [
        { seasonId: s.id, first: 'Dora', last: 'Pase', entries: [{ eventId: ev.id, dayId: sat, arrivedAt: '2027-04-17T16:00:00Z' }, { eventId: other.id, dayId: other.days[0].id, arrivedAt: '2027-06-19T16:00:00Z' }] },
        { seasonId: s.id, first: 'Elia', last: 'Pase' },
        { seasonId: s.id, first: 'Fuera', last: 'Devuelto', status: 'refunded' },
      ],
    });
    return { ev, other, sat, sun, a, door, pass };
  };

  it('CSB-44: solo super_admin en las dos rutas; evento inexistente ⇒ 404', async () => {
    const { ev } = await scene();
    for (const path of [`${ev.id}/attendees`, `${ev.id}/attendees/export.csv?purpose=other&purposeNote=x`]) {
      expect((await h.api('GET', `/admin/card-show/events/${path}`)).status).toBe(401);
      for (const token of [operator, customer]) expect([path, (await get(path, token)).status]).toEqual([path, 403]);
    }
    expect((await get(`${randomUUID()}/attendees`)).status).toBe(404);
    expect((await csv(randomUUID())).status).toBe(404);
  });

  it('CSB-44: solo `valid` de compra `paid`; sin `kind`, ningún pase; nunca correo, celular ni código', async () => {
    const { ev, sat, sun, a } = await scene();
    const r = await list(ev.id);
    expect([r.total, r.page, r.pageSize]).toEqual([4, 1, 50]);
    expect(r.items.map((i) => [i.kind, i.attendee, i.date])).toEqual([
      ['day', '=HYPERLINK Cira, "la" primera', '2027-04-18'],
      ['day', 'Ana Ledesma', '2027-04-17'],
      ['day', 'Ana Ledesma', '2027-04-18'],
      ['day', 'Beto Núñez', '2027-04-17'],
    ]);
    for (const item of r.items) expect(Object.keys(item).sort()).toEqual(FIELDS);
    expect(r.items[1]).toMatchObject({
      isMinor: false, tier: 'early', priceCents: 6000, origin: 'online', paymentMethod: 'card', arrivals: ['2027-04-17T17:30:00.000Z'], used: null, entries: null,
      order: { number: a.number, buyerName: `${a.buyerFirstName} ${a.buyerLastName}` },
    });
    expect([r.items[0].origin, r.items[0].paymentMethod, r.items[3].isMinor]).toEqual(['door', 'cash', true]);
    const text = JSON.stringify(r);
    for (const secret of ['@csb.local', '5500000000', `${RUN}-c-`, `${RUN}-t-`, a.id]) expect(text).not.toContain(secret);

    expect(await names(ev.id, `?dayId=${sat}`)).toEqual(['Ana Ledesma', 'Beto Núñez']);
    expect(await names(ev.id, `?dayId=${sun}&tier=early`)).toEqual(['Ana Ledesma']);
    expect(await names(ev.id, '?origin=door')).toEqual(['=HYPERLINK Cira, "la" primera']);
    expect(await names(ev.id, '?origin=online&arrived=no')).toEqual(['Ana Ledesma', 'Beto Núñez']);
    expect(await names(ev.id, '?arrived=yes')).toEqual(['Ana Ledesma']);
    expect(await names(ev.id, `?q=${encodeURIComponent('NUNEZ')}`)).toEqual(['Beto Núñez']);
    expect(await names(ev.id, `?q=${a.number.toLowerCase()}`)).toHaveLength(3);
    // Los comodines de la base son texto: no «traen todo».
    for (const q of ['%25', '_', '%5C']) expect([q, await names(ev.id, `?q=${q}`)]).toEqual([q, []]);
  });

  it('`kind=pass`: los del año si el evento cuenta para el Pase; llegadas de esta edición y entradas usadas de todas', async () => {
    const { ev, other, pass } = await scene();
    const r = await list(ev.id, '?kind=pass');
    expect(r.items.map((i) => [i.attendee, i.date, i.tier, i.priceCents, i.used, i.entries, i.arrivals])).toEqual([
      ['Dora Pase', null, null, 15000, 2, 3, ['2027-04-17T16:00:00.000Z']],
      ['Elia Pase', null, null, 15000, 0, 3, []],
    ]);
    expect(r.items[0]).toMatchObject({ kind: 'pass', order: { number: pass.number } });
    for (const item of r.items) expect(Object.keys(item).sort()).toEqual(FIELDS);
    expect((await list(other.id, '?kind=pass')).items.map((i) => i.arrivals.length)).toEqual([1, 0]);
    expect(await names(ev.id, '?kind=pass&arrived=yes')).toEqual(['Dora Pase']);
    expect(await names(ev.id, '?kind=pass&arrived=no')).toEqual(['Elia Pase']);
    expect(await names(ev.id, '?kind=pass&q=elia')).toEqual(['Elia Pase']);
    expect(await names(ev.id, '?kind=pass&origin=door')).toEqual([]);
    await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { passEligible: false } });
    expect((await list(ev.id, '?kind=pass')).total).toBe(0);
  });

  it('páginas de 50 y filtros fuera de vocabulario ⇒ 400', async () => {
    const ev = await seed.event({}, ['2027-04-17']);
    await seed.order(ev.id, { tickets: Array.from({ length: 51 }, (_, i) => ({ dayId: ev.days[0].id, first: 'Persona', last: String(i).padStart(2, '0') })) });
    const one = await list(ev.id);
    const two = await list(ev.id, '?page=2');
    expect([one.total, one.items.length, two.items.length, two.items[0].attendee, two.page]).toEqual([51, 50, 1, 'Persona 50', 2]);
    for (const [query, field] of [['kind=both', 'kind'], ['tier=vip', 'tier'], ['origin=web', 'origin'], ['arrived=true', 'arrived'], ['page=0', 'page'], ['page=1.5', 'page'], [`dayId=${randomUUID()}`, 'dayId'], ['q=a&q=b', 'q'], ['kind=day&kind=pass', 'kind']]) {
      const r = await get(`${ev.id}/attendees?${query}`);
      expect([query, r.status, (r.body as ApiError).error.details?.field]).toEqual([query, 400, field]);
    }
  });

  it('CSB-50: el CSV trae las 13 columnas y ninguna más, sin correo ni celular, con fórmulas neutralizadas y todas las filas', async () => {
    const { ev, a, door, pass } = await scene();
    const r = await csv(ev.id);
    expect([r.status, r.headers['content-type'], r.headers['content-disposition'], r.headers['cache-control']]).toEqual([200, 'text/csv; charset=utf-8', 'attachment; filename="card-show-asistentes.csv"', 'no-store']);
    const buyer = (o: { buyerFirstName: string; buyerLastName: string }) => `${o.buyerFirstName} ${o.buyerLastName}`;
    expect(lines(r.text)).toEqual([
      HEADER,
      `boleto,"'=HYPERLINK Cira, ""la"" primera",no,2027-04-18,del día,100.00,puerta,efectivo,,,,${door.number},${buyer(door)}`,
      `boleto,Ana Ledesma,no,2027-04-17,anticipada,60.00,en línea,tarjeta,2027-04-17 11:30,,,${a.number},${buyer(a)}`,
      `boleto,Ana Ledesma,no,2027-04-18,anticipada,60.00,en línea,tarjeta,,,,${a.number},${buyer(a)}`,
      `boleto,Beto Núñez,sí,2027-04-17,del día,100.00,en línea,tarjeta,,,,${a.number},${buyer(a)}`,
    ]);
    const passes = await csv(ev.id, '?purpose=notices&kind=pass');
    expect(lines(passes.text)).toEqual([
      HEADER,
      `pase,Dora Pase,no,,,150.00,en línea,tarjeta,2027-04-17 10:00,2,3,${pass.number},${buyer(pass)}`,
      `pase,Elia Pase,no,,,150.00,en línea,tarjeta,,0,3,${pass.number},${buyer(pass)}`,
    ]);
    for (const text of [r.text, passes.text]) for (const secret of ['@csb.local', '5500000000', `${RUN}-c-`, `${RUN}-p-`, a.id]) expect(text).not.toContain(secret);
    // Sin página: 51 filas salen todas.
    const big = await seed.event({}, ['2027-04-17']);
    await seed.order(big.id, { tickets: Array.from({ length: 51 }, (_, i) => ({ dayId: big.days[0].id, last: String(i) })) });
    expect(lines((await csv(big.id, '?purpose=other&purposeNote=puerta&page=2')).text)).toHaveLength(52);
  });

  it('CSB-50: sin `purpose` ⇒ 400; la bitácora guarda finalidad, tipo y filas, sin nombres ni `q`; 10 por hora', async () => {
    const { ev } = await scene();
    for (const [query, field] of [['', 'purpose'], ['?purpose=', 'purpose'], ['?purpose=marketing', 'purpose'], ['?purpose=other', 'purposeNote'], ['?purpose=notices&purposeNote=a&purposeNote=b', 'purposeNote'], ['?purpose=event_logistics&tier=vip', 'tier']]) {
      const r = await csv(ev.id, query);
      expect([query, r.status, (r.body as ApiError).error.details?.field]).toEqual([query, 400, field]);
    }
    const audits = () => h.prisma.auditLog.findMany({ where: { entityId: ev.id, action: 'card_show.attendees_export' } });
    expect(await audits()).toEqual([]);

    expect((await csv(ev.id, '?purpose=vendor_followup&q=Ledesma')).status).toBe(200);
    const [row] = await audits();
    expect([row.after, !!row.actorUserId]).toEqual([{ purpose: 'vendor_followup', kind: 'day', filas: 2 }, true]);
    expect(JSON.stringify(row)).not.toMatch(/ledesma|csb\.local/i);

    for (let i = 2; i <= 10; i++) expect([i, (await csv(ev.id)).status]).toEqual([i, 200]);
    const eleventh = await csv(ev.id);
    expect([eleventh.status, (eleventh.body as ApiError).error.code]).toEqual([429, 'RATE_LIMITED']);
    expect((await audits()).length).toBe(10);
    // La lista no gasta del cupo de descargas.
    expect((await get(`${ev.id}/attendees`)).status).toBe(200);
  });
});
