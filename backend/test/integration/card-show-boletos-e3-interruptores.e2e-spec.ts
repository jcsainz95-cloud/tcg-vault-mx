/**
 * card-show-boletos-e3-interruptores.e2e-spec.ts — §CARDSHOW-BOLETOS E3, §11 «interruptores» (CSB-3, CSB-45): el `PATCH` del
 * evento y el `PUT` de temporada prenden y apagan la venta en línea. Contra Postgres real. Datos inventados.
 */
import { randomBytes } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { CardShowBoletosService } from '../../src/modules/card-show/eventos/card-show-boletos.service';

const BASE = '/admin/card-show';
const RUN = `csb6i-${randomBytes(3).toString('hex')}`;
const mx = (local: string): number => Date.parse(`${local}-06:00`);
type ApiError = { error: { code: string; details?: Record<string, unknown> } };

describe('§CARDSHOW-BOLETOS E3 — interruptores de venta', () => {
  let h: E2EHarness;
  let admin: string;
  let operator: string;
  let boletos: CardShowBoletosService;
  const eventIds: string[] = [];
  let seq = 0;
  const api = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, json?: unknown, token: string = admin) =>
    h.api(method, `${BASE}${path}`, { token, ...(json !== undefined ? { json } : {}) });

  /** Completo para anunciar, SIN anunciar y apagado. */
  const mkEvent = async (over: Record<string, unknown> = {}, days = ['2027-04-17', '2027-04-18']) => {
    const ev = await h.prisma.cardShowEvent.create({
      data: {
        slug: `${RUN}-${++seq}`,
        name: `Evento ${RUN}`,
        shortName: 'CSB',
        venueName: 'Sede de prueba',
        entryPriceCents: 10000,
        salesOpenAt: new Date(mx('2027-01-15T00:00:00')),
        salesCloseAt: new Date(mx('2027-04-18T20:00:00')),
        ...over,
        days: { create: days.map((d) => ({ date: new Date(`${d}T00:00:00Z`), opensAt: '10:00', closesAt: '20:00' })) },
      },
    });
    eventIds.push(ev.id);
    return ev;
  };
  const row = (id: string) => h.prisma.cardShowEvent.findUniqueOrThrow({ where: { id } });
  const audits = (entityId: string) => h.prisma.auditLog.findMany({ where: { entityId, action: { in: ['card_show.event_updated', 'card_show.pass_season_set'] } }, orderBy: { createdAt: 'asc' } });
  const season = { priceCents: 15000, capacity: 200, salesOpenAt: '2027-01-15T00:00:00-06:00', salesLastDay: null, onCancel: 'share' };

  beforeAll(async () => {
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    boletos = h.app.get(CardShowBoletosService);
  }, 180_000);
  afterEach(async () => {
    await h.prisma.cardShowPassSeason.deleteMany({ where: { year: 2027 } });
    await h.prisma.cardShowEvent.deleteMany({ where: { OR: [{ id: { in: eventIds } }, { name: { contains: RUN } }] } });
    eventIds.length = 0;
  });
  afterAll(async () => h?.close());

  it('CSB-45: prender un evento incompleto ⇒ 409 CS_EVENT_INCOMPLETE con lo que falta, y queda apagado', async () => {
    for (const [over, days, missing] of [
      [{ venueName: '' }, ['2027-04-17', '2027-04-18'], ['venue']],
      [{ entryPriceCents: null }, [], ['days', 'entryPrice']],
      [{ salesOpenAt: null, salesCloseAt: null }, ['2027-04-17', '2027-04-18'], ['salesWindow']],
    ] as const) {
      const ev = await mkEvent(over, [...days]);
      const r = await api('PATCH', `/events/${ev.id}`, { version: 1, onlineSalesEnabled: true });
      expect([r.status, (r.body as ApiError).error.code, (r.body as ApiError).error.details?.missing]).toEqual([409, 'CS_EVENT_INCOMPLETE', missing]);
      expect([(await row(ev.id)).onlineSalesEnabled, (await row(ev.id)).version]).toEqual([false, 1]);
    }
  });

  it('prender un evento completo y apagarlo deja quién y cuándo; guardar el mismo valor no cambia nada; apagar no exige nada', async () => {
    const ev = await mkEvent();
    const on = await api('PATCH', `/events/${ev.id}`, { version: 1, onlineSalesEnabled: true });
    expect([on.status, (on.body as { onlineSalesEnabled: boolean }).onlineSalesEnabled]).toEqual([200, true]);
    expect((await api('PATCH', `/events/${ev.id}`, { version: 2, onlineSalesEnabled: true })).body).toMatchObject({ onlineSalesEnabled: true });
    expect((await api('PATCH', `/events/${ev.id}`, { version: 3, onlineSalesEnabled: false })).body).toMatchObject({ onlineSalesEnabled: false });
    const rows = await audits(ev.id);
    expect(rows.map((a) => [a.before, (a.after as Record<string, unknown>).onlineSalesEnabled])).toEqual([
      [{ onlineSalesEnabled: false }, true],
      [null, undefined],
      [{ onlineSalesEnabled: true }, false],
    ]);
    expect(rows.every((a) => !!a.actorUserId && !!a.createdAt)).toBe(true);
    // Apagar un evento que ya no está completo también se puede.
    const broken = await mkEvent({ venueName: '', onlineSalesEnabled: true });
    expect((await api('PATCH', `/events/${broken.id}`, { version: 1, onlineSalesEnabled: false })).body).toMatchObject({ onlineSalesEnabled: false });
    // Ya prendido, guardar `true` no es «prender»: no se rechaza.
    const already = await mkEvent({ venueName: '', onlineSalesEnabled: true });
    expect((await api('PATCH', `/events/${already.id}`, { version: 1, onlineSalesEnabled: true })).status).toBe(200);
  });

  it('nace apagado (alta y duplicado), solo booleano y solo super_admin', async () => {
    expect((await api('POST', '/events', { name: `n ${RUN}`, shortName: 'x', venueName: 'Sede', onlineSalesEnabled: true })).status).toBe(400);
    const made = await api('POST', '/events', { name: `n ${RUN}`, shortName: 'x', venueName: 'Sede' });
    expect([made.status, (made.body as { onlineSalesEnabled: boolean }).onlineSalesEnabled]).toEqual([201, false]);
    const on = await mkEvent({ onlineSalesEnabled: true });
    const dup = await api('POST', `/events/${on.id}/duplicate`, { name: `d ${RUN}` });
    expect([dup.status, (dup.body as { onlineSalesEnabled: boolean }).onlineSalesEnabled]).toEqual([201, false]);
    const ev = await mkEvent();
    for (const v of [null, 'true', 1]) expect([v, (await api('PATCH', `/events/${ev.id}`, { version: 1, onlineSalesEnabled: v })).status]).toEqual([v, 400]);
    expect((await api('PATCH', `/events/${ev.id}`, { version: 1, onlineSalesEnabled: true }, operator)).status).toBe(403);
    for (const v of [null, 'true', 1]) expect([v, (await api('PUT', '/pass-seasons/2027', { ...season, onlineSalesEnabled: v })).status]).toEqual([v, 400]);
    expect((await api('PUT', '/pass-seasons/2027', { ...season, onlineSalesEnabled: true }, operator)).status).toBe(403);
    expect(await h.prisma.cardShowPassSeason.count({ where: { year: 2027 } })).toBe(0);
    expect((await row(ev.id)).onlineSalesEnabled).toBe(false);
  });

  it('CSB-3 / Pase: el PUT prende y apaga; sin la propiedad conserva lo guardado; queda en la bitácora', async () => {
    await mkEvent({ announceAt: new Date(mx('2027-01-01T00:00:00')) });
    const put = async (over: Record<string, unknown> = {}) => (await api('PUT', '/pass-seasons/2027', { ...season, ...over })).body as { onlineSalesEnabled: boolean };
    const passAt = async (t: string) => (await boletos.publicPass(mx(t)))?.selling;
    expect((await put()).onlineSalesEnabled).toBe(false);
    expect(await passAt('2027-02-01T12:00:00')).toBe(false);
    expect((await put({ onlineSalesEnabled: true })).onlineSalesEnabled).toBe(true);
    expect([await passAt('2027-01-14T23:59:00'), await passAt('2027-01-15T00:00:00')]).toEqual([false, true]);
    expect((await put({ priceCents: 16000 })).onlineSalesEnabled).toBe(true);
    expect((await put({ onlineSalesEnabled: false })).onlineSalesEnabled).toBe(false);
    const id = (await h.prisma.cardShowPassSeason.findUniqueOrThrow({ where: { year: 2027 } })).id;
    const rows = await audits(id);
    expect(rows.map((a) => [(a.before as { onlineSalesEnabled: boolean }).onlineSalesEnabled, (a.after as { onlineSalesEnabled: boolean }).onlineSalesEnabled])).toEqual([
      [false, false],
      [false, true],
      [true, true],
      [true, false],
    ]);
    expect(rows.every((a) => !!a.actorUserId)).toBe(true);
  });
});
