/**
 * card-show-boletos-e3-permisos.e2e-spec.ts — §CARDSHOW-BOLETOS §11: TODO lo de E3 es `super_admin`; operador y cliente ⇒ 403,
 * sin sesión ⇒ 401, y ninguna de esas peticiones cambia nada. Una fila por ruta.
 */
import { randomBytes, randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { cardShowSeed } from './helpers/card-show-e3-seed';
import { E2E_USERS } from '../../prisma/e2e-fixtures';

const RUN = `csb6p-${randomBytes(3).toString('hex')}`;

describe('§CARDSHOW-BOLETOS E3 — permisos por ruta', () => {
  let h: E2EHarness;
  let admin: string;
  let operator: string;
  let customer: string;
  let seed: ReturnType<typeof cardShowSeed>;

  beforeAll(async () => {
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    customer = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    seed = cardShowSeed(h, RUN);
  }, 180_000);
  afterAll(async () => {
    await seed?.wipe();
    await h?.close();
  });

  it('operador y cliente ⇒ 403 y sin sesión ⇒ 401 en cada ruta de §11; super_admin pasa', async () => {
    const ev = await seed.event();
    await seed.season(2027);
    const contact = await h.prisma.cardShowContact.create({ data: { firstName: 'Ana', lastName: 'Prueba', nameNorm: 'ana prueba', email: `${RUN}-c@csb.local` } });
    const season = { priceCents: 15000, capacity: 200, salesOpenAt: null, salesLastDay: null, onCancel: 'share', onlineSalesEnabled: true };
    const routes: [string, string, unknown?][] = [
      ['GET', `/events/${ev.id}/sales`],
      ['GET', `/events/${ev.id}/attendees`],
      ['GET', `/events/${ev.id}/attendees/export.csv?purpose=event_logistics`],
      ['POST', '/preview-link', {}],
      ['PATCH', `/events/${ev.id}`, { version: 1, onlineSalesEnabled: true }],
      ['PUT', '/pass-seasons/2027', season],
      ['GET', `/contacts/${contact.id}`],
    ];
    for (const [method, path, json] of routes) {
      const call = (token?: string) => h.api(method, `/admin/card-show${path}`, { ...(token ? { token } : {}), ...(json !== undefined ? { json } : {}) });
      expect([method, path, (await call()).status, (await call(operator)).status, (await call(customer)).status]).toEqual([method, path, 401, 403, 403]);
    }
    expect((await h.prisma.cardShowEvent.findUniqueOrThrow({ where: { id: ev.id } })).onlineSalesEnabled).toBe(false);
    expect((await h.prisma.cardShowPassSeason.findUniqueOrThrow({ where: { year: 2027 } })).onlineSalesEnabled).toBe(false);
    for (const [method, path, json] of routes.filter(([, p]) => !p.includes('export'))) {
      const r = await h.api(method, `/admin/card-show${path}`, { token: admin, ...(json !== undefined ? { json } : {}) });
      expect([path, r.status < 300]).toEqual([path, true]);
    }
    expect((await h.api('GET', `/admin/card-show/events/${randomUUID()}/sales`, { token: operator })).status).toBe(403);
  });
});
