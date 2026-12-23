/**
 * lectura.e2e-spec.ts — 🔒💰 §LECTURA (API_CONTRACT_LECTURA §8, LEC-1..15 y 17) por HTTP contra Postgres REAL: la API de solo lectura del
 * asistente del dueño (token `finance-reader`). Sin mocks de guards, pipes, filtro ni Prisma. Fixture de dinero: `helpers/sales-db.ts`
 * (ventana 2021 propia, con correos/nombres/direcciones CONOCIDOS para medir «cero datos personales»).
 *
 * LEC-16 (conectividad desde fuera) y LEC-18 (UI) NO son de este fichero: son de devops/frontend.
 * Orden: los tokens activos están acotados a 3 (LEC-15), así que cada prueba gasta y devuelve su cupo; LEC-15 va la última.
 */
import { createHash, randomBytes } from 'crypto';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { cleanupSales, EMAIL, seedSales, SID } from './helpers/sales-db';
import { todayMx } from '../../src/modules/sales-analytics/sales-period';

jest.setTimeout(120_000);

const KEYS_FIXTURE = join(__dirname, 'fixtures', 'lectura-keys.json');
let ipSeq = 0;
/** Una IP de documentación distinta por grupo: `trust proxy` = 1 ⇒ `req.ip` es la última entrada de `X-Forwarded-For`. */
const junk = () => `bad-${randomBytes(6).toString('hex')}`;
const freshIp = () => `198.51.100.${(ipSeq += 1)}`;

/** Todas las rutas de claves (los elementos de un arreglo se funden en `[]`). */
function keyPaths(v: unknown, prefix = '', acc = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => keyPaths(x, `${prefix}[]`, acc));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      acc.add(`${prefix}.${k}`);
      keyPaths(x, `${prefix}.${k}`, acc);
    }
  }
  return acc;
}
const keysOf = (v: unknown) => [...keyPaths(v)].sort();

describe('E2E — §LECTURA API de solo lectura (token finance-reader)', () => {
  let h: E2EHarness;
  let adminJwt: string;
  let operatorJwt: string;
  let customerJwt: string;
  let adminId: string;
  const tokenIds: string[] = [];
  const conceptIds: string[] = [];
  let reader: { id: string; token: string };

  const lec = (path: string, token?: string, ip = freshIp(), method = 'GET') =>
    h.api(method, `/lectura/${path}`, { token, headers: { 'x-forwarded-for': ip } });

  async function issue(label: string) {
    const r = await h.api('POST', '/admin/lectura/tokens', { token: adminJwt, json: { label } });
    if (r.status === 201) tokenIds.push(r.body.id);
    return r;
  }
  async function freeSlots() {
    await h.prisma.marketingApiToken.updateMany({ where: { scope: 'finance-reader', revokedAt: null }, data: { revokedAt: new Date() } });
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    adminJwt = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operatorJwt = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    customerJwt = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })).id;
    await freeSlots();
    await seedSales(h.prisma);
    // Gastos fijos: un concepto con nombre propio y monto desde 2021-01 (prorrateado por días).
    const c = await h.prisma.fixedCostConcept.create({ data: { name: 'Renta LEC fixture', nameKey: 'renta lec fixture', createdById: adminId } });
    conceptIds.push(c.id);
    await h.prisma.fixedCostAmount.create({ data: { conceptId: c.id, effectiveMonth: new Date('2021-01-01'), monthlyCents: 310000, createdById: adminId } });
    const r = await issue('e2e lectura');
    expect(r.status).toBe(201);
    reader = { id: r.body.id, token: r.body.token };
  }, 240_000);

  afterAll(async () => {
    if (!h) return;
    await h.prisma.auditLog.deleteMany({ where: { OR: [{ entityType: 'MarketingApiToken', entityId: { in: tokenIds } }, { action: 'user.admin_action_denied', after: { path: ['attempted'], equals: 'lectura_token' } }] } });
    await h.prisma.marketingApiToken.deleteMany({ where: { id: { in: tokenIds } } });
    await h.prisma.fixedCostAmount.deleteMany({ where: { conceptId: { in: conceptIds } } });
    await h.prisma.fixedCostConcept.deleteMany({ where: { id: { in: conceptIds } } });
    await cleanupSales(h.prisma);
    await h.close();
  });

  const ROUTES = ['ventas?preset=last7', 'finanzas?from=2021-03-01&to=2021-03-07', 'mas-vendido?preset=last7'];

  it('LEC-1: sin Authorization o con basura ⇒ 401 en las 3 rutas (6/6), mismo cuerpo, no-store', async () => {
    const out: string[] = [];
    for (const r of ROUTES) {
      for (const t of [undefined, 'basura', 'tcghr_' + 'x'.repeat(43)]) {
        const res = await lec(r, t);
        out.push(`${r.split('?')[0]}:${t ? 'tok' : 'sin'}:${res.status}:${res.body?.error?.code}:${res.body?.error?.message}`);
        expect(res.headers['cache-control']).toBe('no-store');
      }
    }
    expect(out.every((l) => l.includes(':401:UNAUTHENTICATED:Invalid or missing token'))).toBe(true);
    expect(out).toHaveLength(9);
  });

  it('LEC-2: token caducado ⇒ 401 (y el mismo token vigente ⇒ 200)', async () => {
    const r = await issue('e2e caducado');
    expect((await lec('ventas?preset=today', r.body.token)).status).toBe(200);
    await h.prisma.marketingApiToken.update({ where: { id: r.body.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await lec('ventas?preset=today', r.body.token);
    expect([res.status, res.body.error.message]).toEqual([401, 'Invalid or missing token']);
  });

  it('LEC-3: revocado ⇒ 401 en la siguiente petición; revocar 2 veces ⇒ 200/200 y UN solo lectura.token_revoked', async () => {
    const r = await issue('e2e revocable');
    expect((await lec('mas-vendido?preset=today', r.body.token)).status).toBe(200);
    const a = await h.api('POST', `/admin/lectura/tokens/${r.body.id}/revoke`, { token: adminJwt });
    const b = await h.api('POST', `/admin/lectura/tokens/${r.body.id}/revoke`, { token: adminJwt });
    expect([a.status, b.status, a.body.status, b.body.revokedAt]).toEqual([200, 200, 'revoked', a.body.revokedAt]);
    expect((await lec('mas-vendido?preset=today', r.body.token)).status).toBe(401);
    expect(await h.prisma.auditLog.count({ where: { action: 'lectura.token_revoked', entityId: r.body.id } })).toBe(1);
    expect((await h.api('POST', '/admin/lectura/tokens/00000000-0000-0000-0000-000000000000/revoke', { token: adminJwt })).status).toBe(404);
  });

  it('LEC-4: el token marketing-reader ⇒ 401 en /lectura/*; el finance-reader ⇒ 401 en /admin/marketing/aggregates', async () => {
    const mk = await h.api('POST', '/admin/marketing/tokens', { token: adminJwt, json: { label: 'e2e lec marketing' } });
    expect(mk.status).toBe(201);
    tokenIds.push(mk.body.id);
    for (const r of ROUTES) expect((await lec(r, mk.body.token)).status).toBe(401);
    const ip = freshIp();
    const agg = (t: string) => h.api('GET', '/admin/marketing/aggregates?pantalla=a&month=2021-03', { token: t, headers: { 'x-forwarded-for': ip } });
    expect((await agg(reader.token)).status).toBe(401);
    expect((await agg(mk.body.token)).status).toBe(200); // control: el de marketing sí entra donde le toca
  });

  it('LEC-5: ni operador, ni customer, ni siquiera el super_admin con JWT leen /lectura/* (401); el token ⇒ 401 en /admin/* y /users/*', async () => {
    for (const jwt of [operatorJwt, customerJwt, adminJwt]) for (const r of ROUTES) expect((await lec(r, jwt)).status).toBe(401);
    expect((await lec('ventas?preset=today')).status).toBe(401);
    const admin = [
      '/admin/reports/sales?preset=today', '/admin/finance/pnl?from=2021-03-01&to=2021-03-02', '/admin/reports/finance/fixed-costs?from=2021-03-01&to=2021-03-02',
      '/admin/users', '/admin/dashboard', '/admin/marketing/tokens', '/admin/lectura/tokens', '/admin/lectura/accesos', '/admin/fixed-costs', '/admin/inventory/items', '/users/me',
    ];
    const got: Record<string, number> = {};
    for (const p of admin) got[p] = (await h.api('GET', p, { token: reader.token })).status;
    expect(got).toEqual(Object.fromEntries(admin.map((p) => [p, 401])));
    expect((await h.api('POST', '/admin/lectura/tokens', { token: reader.token, json: { label: 'x' } })).status).toBe(401);
  });

  it('LEC-6: solo super_admin crea/lista/revoca y ve accesos; operador ⇒ 403 AUDITADO (attempted lectura_token); customer ⇒ 403 (también auditado)', async () => {
    const before = await h.prisma.auditLog.count({ where: { action: 'user.admin_action_denied', after: { path: ['attempted'], equals: 'lectura_token' } } });
    const calls: Array<[string, string]> = [['POST', '/admin/lectura/tokens'], ['GET', '/admin/lectura/tokens'], ['POST', `/admin/lectura/tokens/${reader.id}/revoke`], ['GET', '/admin/lectura/accesos']];
    for (const [m, p] of calls) {
      const r = await h.api(m, p, { token: operatorJwt, json: m === 'POST' ? { label: 'intruso' } : undefined });
      expect([m, p, r.status]).toEqual([m, p, 403]);
      expect((await h.api(m, p, { token: customerJwt, json: m === 'POST' ? { label: 'intruso' } : undefined })).status).toBe(403);
    }
    const after = await h.prisma.auditLog.count({ where: { action: 'user.admin_action_denied', after: { path: ['attempted'], equals: 'lectura_token' } } });
    expect(after - before).toBe(8); // operador (4) + customer (4): el guard audita a todo no dueño
    // el rechazo no creó ni tocó nada
    expect(await h.prisma.marketingApiToken.count({ where: { label: 'intruso' } })).toBe(0);
    expect((await h.prisma.marketingApiToken.findUniqueOrThrow({ where: { id: reader.id } })).revokedAt).toBeNull();
    // el dueño sí, y label inválido ⇒ 422
    expect((await h.api('GET', '/admin/lectura/tokens', { token: adminJwt })).status).toBe(200);
    const bad = await h.api('POST', '/admin/lectura/tokens', { token: adminJwt, json: { label: '<script>' } });
    expect([bad.status, bad.body.error.details.field]).toEqual([422, 'label']);
    expect((await h.api('GET', '/admin/lectura/accesos?limit=0', { token: adminJwt })).status).toBe(400);
  });

  it('LEC-7: el claro sale UNA vez (POST), la BD guarda solo el hash, ni GET ni AuditLog ni logs lo llevan', async () => {
    const writes: string[] = [];
    const so = jest.spyOn(process.stdout, 'write').mockImplementation((c: unknown) => (writes.push(String(c)), true));
    const se = jest.spyOn(process.stderr, 'write').mockImplementation((c: unknown) => (writes.push(String(c)), true));
    let r;
    try {
      r = await issue('e2e un solo claro');
      expect((await lec('ventas?preset=today', r.body.token)).status).toBe(200);
      await lec('ventas?preset=today', r.body.token.slice(0, -1) + 'Z'); // un fallo, para que el log de errores también se mire
    } finally {
      so.mockRestore();
      se.mockRestore();
    }
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body.token).toMatch(/^tcghr_[A-Za-z0-9_-]{43}$/);
    expect(Object.keys(r.body).sort()).toEqual(['expiresAt', 'id', 'label', 'scope', 'token']);
    expect(r.body.scope).toBe('finance-reader');
    const row = await h.prisma.marketingApiToken.findUniqueOrThrow({ where: { id: r.body.id } });
    expect(row.tokenHash).toBe(createHash('sha256').update(r.body.token, 'utf8').digest('hex'));
    expect(JSON.stringify(row)).not.toContain(r.body.token);
    const list = await h.api('GET', '/admin/lectura/tokens', { token: adminJwt });
    expect(list.text).not.toContain(r.body.token);
    expect(list.text).not.toContain('tokenHash');
    expect(Object.keys(list.body.items[0]).sort()).toEqual(['createdAt', 'expiresAt', 'id', 'label', 'lastUsedAt', 'revokedAt', 'status']);
    const audits = JSON.stringify(await h.prisma.auditLog.findMany({ where: { entityId: r.body.id } }));
    expect(audits).not.toContain(r.body.token);
    expect(audits).not.toContain(row.tokenHash);
    expect(writes.join('')).not.toContain(r.body.token);
    await h.api('POST', `/admin/lectura/tokens/${r.body.id}/revoke`, { token: adminJwt });
  });

  /** Rangos del barrido de PII, de paridad y de forma. */
  const CUSTOM = { from: '2021-02-20', to: '2021-03-07' };
  const SPAN = { from: '2021-02-01', to: '2021-03-31' };

  it('LEC-8: 0 datos personales (correos, nombres, direcciones, ids de usuario/pedido) y ninguna clave prohibida', async () => {
    const forbiddenValues = [
      ...Object.values(EMAIL), 'Ana Fixture', 'Beto Fixture', 'Caro Fixture', 'Calle Fixture', '01000', 'snapshot-con-nombre', 'AN-FIX-', 'an-fixture',
      E2E_USERS.customer.email, E2E_USERS.admin.email, SID.userA, SID.userB, SID.userC, SID.o0, SID.o1, SID.o2, SID.o3, SID.o4, SID.o5, SID.o8,
    ];
    const forbiddenKeys = /^(email|name|address|addressSnapshot|phone|userId|orderId|orderNumber|guestEmail|recipientName|customerId|actorUserId|createdByUserId|notes?)$/i;
    // `name` solo es legítimo como nombre de CARTA/SET/PRODUCTO dentro de `top`/`cards`/`sets`/`sealed`.
    const personalKey = (path: string) => forbiddenKeys.test(path.split('.').pop()!.replace(/\[\]$/, '')) && !/(\.top|^)\.?(cards|sets|sealed)\[\]\.name$|\.top\.(cards|sets|sealed)\[\]\.name$|^\.(cards|sets|sealed)\[\]\.name$/.test(path);
    const bodies: unknown[] = [];
    const queries = [
      `ventas?from=${SPAN.from}&to=${SPAN.to}&groupBy=week`, `ventas?from=${CUSTOM.from}&to=${CUSTOM.to}`, 'ventas?preset=last30',
      `finanzas?from=${SPAN.from}&to=${SPAN.to}`, `finanzas?from=${CUSTOM.from}&to=${CUSTOM.to}&kind=span`, `mas-vendido?from=${SPAN.from}&to=${SPAN.to}&limit=50`,
    ];
    for (const q of queries) {
      const res = await lec(q, reader.token);
      expect([q, res.status]).toEqual([q, 200]);
      bodies.push(res.body);
      const text = JSON.stringify(res.body);
      expect(forbiddenValues.filter((v) => text.includes(v))).toEqual([]);
      expect(keysOf(res.body).filter(personalKey)).toEqual([]);
    }
    // control: la fixture SÍ tiene ventas en el rango (si no, «cero PII» sería vacuidad) y el desglose de gastos fijos tiene su concepto.
    const ventas = bodies[0] as { totals: { orders: number }; top: { cards: unknown[] } };
    expect(ventas.totals.orders).toBeGreaterThan(0);
    expect(ventas.top.cards.length).toBeGreaterThan(0);
    expect((bodies[3] as { fixedCosts: { concepts: Array<{ label: string }> } }).fixedCosts.concepts.map((c) => c.label)).toContain('Renta LEC fixture');
  });

  it('LEC-9: forma cerrada — las claves (recursivas) de cada respuesta == snapshot revisado; una clave nueva rompe', async () => {
    const got = {
      ventas: keysOf((await lec(`ventas?from=${SPAN.from}&to=${SPAN.to}&groupBy=week`, reader.token)).body),
      finanzas: keysOf((await lec(`finanzas?from=${SPAN.from}&to=${SPAN.to}`, reader.token)).body),
      masVendido: keysOf((await lec(`mas-vendido?from=${SPAN.from}&to=${SPAN.to}`, reader.token)).body),
    };
    // Las entradas `inventario`, `ventasDetalle`, `demanda`, `compras` y `alertas` (§LECTURA-2) las escriben y comparan sus propias suites: aquí se conservan.
    if (process.env.LECTURA_KEYS_WRITE === '1' && !process.env.CI) writeFileSync(KEYS_FIXTURE, JSON.stringify({ ...JSON.parse(readFileSync(KEYS_FIXTURE, 'utf8')), ...got }, null, 2) + '\n');
    expect(existsSync(KEYS_FIXTURE)).toBe(true);
    const { inventario, ventasDetalle, demanda, compras, alertas, ...panel } = JSON.parse(readFileSync(KEYS_FIXTURE, 'utf8'));
    expect([inventario.length > 0, ventasDetalle.length > 0, demanda.length > 0, compras.length > 0, alertas.length > 0]).toEqual([true, true, true, true, true]);
    expect(got).toEqual(panel);
  });

  it('LEC-10: paridad con el panel en 6 rangos — ventas ≡ /admin/reports/sales; finanzas.pnl ≡ /admin/finance/pnl; fixedCosts ≡ breakdown; mas-vendido ≡ top', async () => {
    const today = todayMx(new Date());
    const ranges: Array<{ name: string; sales: string; ymd: { from: string; to: string } }> = [
      { name: 'hoy', sales: 'preset=today', ymd: { from: today, to: today } },
      { name: '7 d', sales: 'preset=last7', ymd: { from: new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10), to: today } },
      { name: 'mes', sales: 'preset=this_month', ymd: { from: `${today.slice(0, 7)}-01`, to: today } },
      { name: 'mes pasado', sales: 'preset=last_month', ymd: { from: '', to: '' } },
      { name: 'libre cruzando fin de mes', sales: `from=${CUSTOM.from}&to=${CUSTOM.to}`, ymd: CUSTOM },
      { name: 'marzo 2021 por semana', sales: 'from=2021-03-01&to=2021-03-31&groupBy=week&topSort=pieces', ymd: { from: '2021-03-01', to: '2021-03-31' } },
      { name: 'febrero-marzo 2021 kind=month', sales: 'from=2021-03-01&to=2021-03-31&kind=month', ymd: { from: '2021-03-01', to: '2021-03-31' } },
    ];
    // «mes pasado» para finanzas: el mismo rango que el panel resolvió para ventas (su `period`).
    const lm = await h.api('GET', '/admin/reports/sales?preset=last_month', { token: adminJwt });
    ranges[3].ymd = { from: lm.body.period.from, to: lm.body.period.to };
    let checked = 0;
    for (const r of ranges) {
      const panel = await h.api('GET', `/admin/reports/sales?${r.sales}`, { token: adminJwt });
      const lect = await lec(`ventas?${r.sales}`, reader.token);
      expect([r.name, panel.status, lect.status]).toEqual([r.name, 200, 200]);
      expect(lect.body).toEqual(panel.body);
      const q = `from=${r.ymd.from}&to=${r.ymd.to}`;
      const pnl = await h.api('GET', `/admin/finance/pnl?${q}`, { token: adminJwt });
      const fixed = await h.api('GET', `/admin/reports/finance/fixed-costs?${q}`, { token: adminJwt });
      const fin = await lec(`finanzas?${q}`, reader.token);
      expect([r.name, pnl.status, fixed.status, fin.status]).toEqual([r.name, 200, 200, 200]);
      expect(fin.body.pnl).toEqual(pnl.body);
      expect(fin.body.fixedCosts.totalCents).toBe(fixed.body.totalCents);
      expect(fin.body.fixedCosts.concepts).toEqual(fixed.body.concepts.map((c: { name: string; cents: number }) => ({ label: c.name, cents: c.cents })));
      // mas-vendido no tiene `groupBy`/`kind`: se compara con el panel SIN ellos (misma llamada a `report()`).
      const topQ = r.sales.replace(/&?(groupBy|kind)=[a-z]+/g, '');
      const panelTop = (await h.api('GET', `/admin/reports/sales?${topQ}`, { token: adminJwt })).body;
      const top = await lec(`mas-vendido?${topQ}&limit=2`, reader.token);
      expect(top.status).toBe(200);
      expect(top.body.cards).toEqual(panelTop.top.cards.slice(0, 2));
      expect(top.body.sets).toEqual(panelTop.top.sets.slice(0, 2));
      expect(top.body.sealed).toEqual(panelTop.top.sealed.slice(0, 2));
      expect(top.body.sort).toBe(panelTop.top.sort);
      expect(top.body.period).toEqual(panelTop.period);
      checked += 1;
    }
    expect(checked).toBe(7);
    // `fixedCosts` no resta nada del pnl: profitCents del panel NO incluye gastos fijos (pnl-core.ts:130) y aquí tampoco.
    const fin = await lec(`finanzas?from=${SPAN.from}&to=${SPAN.to}`, reader.token);
    expect(fin.body.fixedCosts.totalCents).toBeGreaterThan(0);
    const panelPnl = await h.api('GET', `/admin/finance/pnl?from=${SPAN.from}&to=${SPAN.to}`, { token: adminJwt });
    expect(fin.body.pnl.profitCents).toBe(panelPnl.body.profitCents);
  });

  it('LEC-10/validación: rango inválido ⇒ 400/422 como el panel, sin details.value; limit fuera de 1-50 ⇒ 400; finanzas exige from/to', async () => {
    for (const q of ['ventas?preset=bogus', 'ventas?groupBy=year', 'ventas?topSort=x', 'ventas?from=2021-03-10&to=2021-03-01', 'finanzas?from=2021-03-01', 'finanzas?from=2021-03-10&to=2021-03-01', 'finanzas?from=2021-03-01&to=2021-03-02&kind=zz', 'mas-vendido?limit=0', 'mas-vendido?limit=51', 'mas-vendido?limit=abc']) {
      const res = await lec(q, reader.token);
      expect([q, res.status >= 400 && res.status < 500, res.body.error?.details?.value]).toEqual([q, true, undefined]);
    }
    expect((await lec('ventas?preset=bogus', reader.token)).status).toBe((await h.api('GET', '/admin/reports/sales?preset=bogus', { token: adminJwt })).status);
    expect((await lec('mas-vendido?preset=today&limit=50', reader.token)).status).toBe(200);
  });

  it('LEC-11: días de México — el pedido de las 23:30 del 1-mar cae en el día 1 y no en el 2; from/to inclusivos', async () => {
    const day = async (d: string) => (await lec(`ventas?from=${d}&to=${d}&groupBy=day`, reader.token)).body;
    const d1 = await day('2021-03-01');
    const d2 = await day('2021-03-02');
    const both = (await lec('ventas?from=2021-03-01&to=2021-03-02&groupBy=day', reader.token)).body;
    // O1 (10:00), O3 (12:00, reembolsado) y O2 (23:30, directo) son del día 1; O4 (00:10 del día 2) es del día 2.
    expect(d1.totals.chargedCents).toBe(both.rows[0].chargedCents);
    expect(d2.totals.chargedCents).toBe(both.rows[1].chargedCents);
    expect(both.rows.map((r: { from: string }) => r.from)).toEqual(['2021-03-01', '2021-03-02']);
    expect(d1.totals.orders + d2.totals.orders).toBe(both.totals.orders);
    const total = async (id: string) => (await h.prisma.order.findUniqueOrThrow({ where: { id } })).totalCents;
    // El día 1 contiene a O2 (23:30) y el día 2 a O4 (00:10): ni uno se cae al otro lado de la frontera.
    expect(d1.totals.chargedCents).toBeGreaterThanOrEqual(await total(SID.o2));
    expect(d2.totals.chargedCents).toBe(await total(SID.o4));
    expect(d2.totals.orders).toBe(1);
    // la frontera exacta: el mismo O2 NO aparece en el día 2 (si se contara en UTC, 23:30 CDMX = 05:30Z del día 2 ⇒ lo contaría).
    expect(d1.totals.chargedCents).toBe(both.totals.chargedCents - d2.totals.chargedCents);
  });

  it('LEC-12: solo lectura — POST/PUT/PATCH/DELETE bajo /lectura ⇒ 404/405; las 3 rutas solo escriben lastUsedAt y AuditLog', async () => {
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      for (const r of ['ventas', 'finanzas', 'mas-vendido', 'tokens', '']) {
        const res = await h.api(m, `/lectura/${r}`, { token: reader.token, json: m === 'DELETE' ? undefined : {}, headers: { 'x-forwarded-for': freshIp() } });
        expect([m, r, [404, 405].includes(res.status)]).toEqual([m, r, true]);
      }
    }
    const counts = async () => ({
      orders: await h.prisma.order.count(), items: await h.prisma.orderItem.count(), inv: await h.prisma.inventoryItem.count(), users: await h.prisma.user.count(),
      tokens: await h.prisma.marketingApiToken.count(), fixed: await h.prisma.fixedCostAmount.count(), settings: await h.prisma.configSetting.count(),
      reads: await h.prisma.auditLog.count({ where: { action: 'lectura.read' } }), audit: await h.prisma.auditLog.count(),
    });
    const before = await counts();
    const ip = freshIp();
    for (const r of ROUTES) expect((await lec(r, reader.token, ip)).status).toBe(200);
    const after = await counts();
    expect({ ...after, reads: after.reads - before.reads, audit: after.audit - before.audit }).toEqual({ ...before, reads: 3, audit: 3 });
  });

  it('LEC-14: cada lectura deja lectura.read (token, ruta, periodo, filas, ip) y /admin/lectura/accesos la lista, con IP truncada y sin claro ni hash', async () => {
    const ip = '203.0.113.77';
    const res = await lec(`finanzas?from=${CUSTOM.from}&to=${CUSTOM.to}`, reader.token, ip);
    expect(res.status).toBe(200);
    const row = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'lectura.read', entityId: reader.id }, orderBy: { createdAt: 'desc' } });
    expect(row.after).toEqual({ route: 'finanzas', period: `${CUSTOM.from}..${CUSTOM.to}`, rows: 1 });
    expect(row.ip).toBe(ip);
    expect(row.actorUserId).toBeNull();
    expect(JSON.stringify(row)).not.toContain(reader.token);
    // una lectura FALLIDA (400) no deja fila de lectura
    const n = await h.prisma.auditLog.count({ where: { action: 'lectura.read' } });
    expect((await lec('ventas?preset=bogus', reader.token)).status).toBeGreaterThanOrEqual(400);
    expect(await h.prisma.auditLog.count({ where: { action: 'lectura.read' } })).toBe(n);
    const acc = await h.api('GET', '/admin/lectura/accesos?limit=5', { token: adminJwt });
    expect(acc.status).toBe(200);
    expect(acc.body.items.length).toBeLessThanOrEqual(5);
    expect(acc.body.items[0]).toEqual({ tokenId: reader.id, label: 'e2e lectura', route: 'finanzas', period: `${CUSTOM.from}..${CUSTOM.to}`, ip: '203.0.113.0', createdAt: row.createdAt.toISOString() });
    expect(acc.text).not.toContain(reader.token);
    expect(acc.text).not.toContain('tokenHash');
    expect(acc.text).not.toContain('203.0.113.77');
  });

  it('LEC-17: un token de marketing que ya existía (sin scope explícito) conserva alcance marketing-reader y aggregates responde', async () => {
    const clear = 'legacy-' + 'a'.repeat(40);
    const legacy = await h.prisma.marketingApiToken.create({ data: { label: 'legacy', tokenHash: createHash('sha256').update(clear).digest('hex'), expiresAt: new Date(Date.now() + 864e5) } });
    tokenIds.push(legacy.id);
    expect(legacy.scope).toBe('marketing-reader');
    expect((await h.api('GET', '/admin/marketing/aggregates?pantalla=a&month=2021-03', { token: clear, headers: { 'x-forwarded-for': freshIp() } })).status).toBe(200);
    expect((await lec('ventas?preset=today', clear)).status).toBe(401);
    // y la lista de lectura NO enseña tokens de marketing
    const list = await h.api('GET', '/admin/lectura/tokens', { token: adminJwt });
    expect(list.body.items.map((i: { id: string }) => i.id)).not.toContain(legacy.id);
    // el dueño no puede revocar por aquí un token de marketing
    expect((await h.api('POST', `/admin/lectura/tokens/${legacy.id}/revoke`, { token: adminJwt })).status).toBe(404);
  });

  it('LEC-13: la petición 121 de la hora ⇒ 429 con Retry-After; 10 tokens inválidos desde una IP ⇒ 429 a esa IP y no a otra', async () => {
    const ip = freshIp();
    const fresh = await issue('e2e throttle'); // el `reader` ya gastó parte de su hora en las demás pruebas
    // `limit=0` ⇒ 400 inmediato DESPUÉS del guard: el límite cuenta peticiones, no éxitos, y no recorre la BD 120 veces.
    for (let i = 0; i < 120; i++) expect((await lec('mas-vendido?limit=0', fresh.body.token, ip)).status).toBe(400);
    const over = await lec('mas-vendido?limit=0', fresh.body.token, ip);
    expect(over.status).toBe(429);
    expect(over.body.error.code).toBe('RATE_LIMITED');
    expect(Number(over.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(Number(over.headers['retry-after'])).toBeLessThanOrEqual(3600);
    expect(over.body.error.details.retryAfterSeconds).toBe(Number(over.headers['retry-after']));
    // el token agotado también cierra desde otra IP (el límite es por token)…
    expect((await lec('ventas?preset=today', fresh.body.token)).status).toBe(429);
    // …pero los fallos de una IP no frenan a OTRA con un token bueno.
    const bad = freshIp();
    const other = await issue('e2e otra ip');
    for (let i = 0; i < 10; i++) expect((await lec('ventas?preset=today', junk(), bad)).status).toBe(401);
    const blocked = await lec('ventas?preset=today', junk(), bad);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    // LEC-S2: el token bueno NO se bloquea por la IP.
    expect((await lec('ventas?preset=today', other.body.token, bad)).status).toBe(200);
    expect((await lec('ventas?preset=today', other.body.token, freshIp())).status).toBe(200);
  });

  it('LEC-S2: 12 tokens basura desde una IP ⇒ la basura 429, y el token VÁLIDO desde esa misma IP ⇒ 200 (no 429)', async () => {
    const ip = freshIp();
    for (let i = 0; i < 10; i++) expect((await lec('ventas?preset=today', junk(), ip)).status).toBe(401);
    expect((await lec('ventas?preset=today', junk(), ip)).status).toBe(429);
    expect((await lec('ventas?preset=today', junk(), ip)).status).toBe(429);
    expect((await lec('ventas?preset=today', undefined, ip)).status).toBe(429);
    const ok = await lec('ventas?preset=today', reader.token, ip);
    expect(ok.status).toBe(200);
    expect((await lec('ventas?preset=today', junk(), ip)).status).toBe(429);
  });

  it('LEC-S3: más de 400 días ⇒ 400 VALIDATION_ERROR en las 3 rutas; 400 exactos ⇒ 200', async () => {
    const over = 'from=2021-01-01&to=2022-02-05';
    for (const r of [`ventas?${over}`, `finanzas?${over}`, `mas-vendido?${over}`]) {
      const res = await lec(r, reader.token);
      expect([r, res.status, res.body.error?.code]).toEqual([r, 400, 'VALIDATION_ERROR']);
    }
    const edge = 'from=2021-01-01&to=2022-02-04';
    for (const r of [`finanzas?${edge}`]) expect((await lec(r, reader.token)).status).toBe(200);
  });

  it('LEC-S4: parámetros repetidos o con corchetes ⇒ 400 en las 3 rutas', async () => {
    const qs = ['from[]=2021-03-01&to=2021-03-07', 'from=2021-03-01&from=2021-03-02&to=2021-03-07', 'from=2021-03-01&to[x]=2021-03-07', 'from=2021-03-01&to=2021-03-07&topSort=net&topSort=pieces', 'from=2021-03-01&to=2021-03-07&limit[]=3'];
    const out: string[] = [];
    for (const r of ['ventas', 'finanzas', 'mas-vendido']) {
      for (const q of qs) {
        const res = await lec(`${r}?${q}`, reader.token);
        out.push(`${r}?${q}:${res.status}:${res.body.error?.code}`);
      }
    }
    expect(out.filter((l) => !l.endsWith(':400:VALIDATION_ERROR'))).toEqual([]);
    const preset = await lec('ventas?preset=last7&preset=today', reader.token);
    expect(preset.status).toBe(400);
  });

  it('LEC-I2: finanzas con kind=month y sin kind ≡ /admin/finance/pnl (el kind llega al cálculo del periodo anterior)', async () => {
    const q = 'from=2021-03-01&to=2021-03-31';
    const withKind = await lec(`finanzas?${q}&kind=month`, reader.token);
    const panelKind = await h.api('GET', `/admin/finance/pnl?${q}&kind=month`, { token: adminJwt });
    const noKind = await lec(`finanzas?${q}`, reader.token);
    const panelNo = await h.api('GET', `/admin/finance/pnl?${q}`, { token: adminJwt });
    expect([withKind.status, panelKind.status, noKind.status, panelNo.status]).toEqual([200, 200, 200, 200]);
    expect(withKind.body.pnl).toEqual(panelKind.body);
    expect(noKind.body.pnl).toEqual(panelNo.body);
    // el `kind` cambia el tramo anterior: sin él NO es el mismo (si no, la prueba no distingue el mutante)
    expect(JSON.stringify(withKind.body.pnl)).not.toBe(JSON.stringify(noKind.body.pnl));
  });

  it('LEC-15: máximo 3 tokens activos finance-reader (el 4.º ⇒ 409); caducidad = +12 meses; revocar libera cupo', async () => {
    await freeSlots();
    const made = [];
    for (let i = 0; i < 3; i++) made.push(await issue(`e2e cupo ${i}`));
    expect(made.map((m) => m.status)).toEqual([201, 201, 201]);
    const fourth = await issue('e2e cupo 4');
    expect([fourth.status, fourth.body.error.code]).toEqual([409, 'CONFLICT']);
    expect(await h.prisma.marketingApiToken.count({ where: { scope: 'finance-reader', revokedAt: null } })).toBe(3);
    const row = await h.prisma.marketingApiToken.findUniqueOrThrow({ where: { id: made[0].body.id } });
    const months = (row.expiresAt.getTime() - row.createdAt.getTime()) / 864e5;
    expect(months).toBeCloseTo(365, 5);
    // un caducado no ocupa cupo, un revocado tampoco
    await h.api('POST', `/admin/lectura/tokens/${made[0].body.id}/revoke`, { token: adminJwt });
    expect((await issue('e2e cupo 5')).status).toBe(201);
    expect((await issue('e2e cupo 6')).status).toBe(409);
    await freeSlots();
  });
});
