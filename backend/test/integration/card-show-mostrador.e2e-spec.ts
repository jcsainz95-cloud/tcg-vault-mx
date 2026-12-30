/**
 * card-show-mostrador.e2e-spec.ts — el ENLACE del personal (§CARDSHOW-MOSTRADOR, docs/DECISIONES.md) sobre las rutas de
 * §CARDSHOW-PUERTA E6, contra Postgres + Redis REALES y por HTTP. Propiedad: backend. Las rutas de dic-2026 (`search`,
 * `arrive`, `signups`, `visitors`) se retiraron con sus CM-4 a CM-8; la conducta de la puerta está en `card-show-puerta-e6`.
 *
 * | # | Qué fija |
 * |---|---|
 * | CM-1 | token ≥ 256 bits; `ConfigSetting` solo guarda el hash sha256 (64 hex), nunca el token; el enlace nuevo invalida el viejo |
 * | CM-2 | revocar ⇒ 401 en las 4 rutas; DELETE x2 ⇒ 204; panel solo super_admin; GET de estado sin token ni hash |
 * | CM-3 | caducidad exacta (reloj simulado) en las 4 rutas; sin cabecera / token en query ⇒ 401 (mismo cuerpo) |
 * | CM-9 | 601.ª llamada con el mismo token ⇒ 429; 600 desde 1 IP o varias ⇒ 0 por IP; el throttler global no aplica |
 */
import { createHash } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { CardShowMostradorService } from '../../src/modules/card-show/card-show-mostrador.service';
import { CardShowMostradorController } from '../../src/modules/card-show/card-show-mostrador.controller';
import { MOSTRADOR_CONFIG_KEY, THROTTLE } from '../../src/modules/card-show/card-show.constants';

jest.setTimeout(120_000);

const H = 'x-mostrador-token';

describe('E2E — CARDSHOW-MOSTRADOR: el enlace del personal (CM-1, 2, 3, 9)', () => {
  let h: E2EHarness;
  let adminToken: string;
  let customerToken: string;

  beforeAll(async () => {
    h = await E2EHarness.create();
    adminToken = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    customerToken = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
  }, 180_000);

  afterAll(async () => {
    if (!h) return;
    await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'card_show.mostrador_' } } });
    await h.prisma.configSetting.deleteMany({ where: { key: MOSTRADOR_CONFIG_KEY } });
    await h.close();
  });

  afterEach(() => jest.restoreAllMocks());

  const link = async (json?: unknown) => h.api('POST', '/admin/card-show/mostrador/link', { token: adminToken, json });
  const newToken = async (json?: unknown): Promise<string> => {
    const r = await link(json);
    expect(r.status).toBe(201);
    return r.body.token as string;
  };
  const auth = (t: string | undefined): Record<string, string> => (t ? { [H]: t } : {});
  const summary = (t: string | undefined) => h.api('GET', '/card-show/mostrador/summary', { headers: auth(t) });
  const search = (t: string | undefined) => h.api('GET', '/card-show/mostrador/tickets?q=ana', { headers: auth(t) });
  const scan = (t: string | undefined) => h.api('POST', '/card-show/mostrador/scan', { headers: auth(t), json: { code: 'nada' } });
  const checkin = (t: string | undefined) => h.api('POST', '/card-show/mostrador/checkin', { headers: auth(t), json: { kind: 'day', id: 'nada' } });
  const all = [summary, search, scan, checkin];

  const isInvalid = (r: { status: number; body: any }) => {
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('MOSTRADOR_LINK_INVALID');
  };

  // ───────────────────────────────────────── CM-1 ─────────────────────────────────────────
  it('CM-1 token ≥ 256 bits, solo el hash sha256 en ConfigSetting, el enlace nuevo invalida el viejo', async () => {
    const r = await link();
    expect(r.status).toBe(201);
    expect(r.headers['cache-control']).toContain('no-store');
    const token: string = r.body.token;
    expect(Buffer.from(token, 'base64url').length).toBeGreaterThanOrEqual(32);
    expect(typeof r.body.expiresAt).toBe('string');
    const row = await h.prisma.configSetting.findUniqueOrThrow({ where: { key: MOSTRADOR_CONFIG_KEY } });
    expect(JSON.stringify(row)).not.toContain(token);
    const v = row.valueJson as { hash: string; expiresAt: string; createdAt: string };
    expect(v.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(v.hash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(Object.keys(v).sort()).toEqual(['createdAt', 'expiresAt', 'hash']);
    expect((await summary(token)).status).toBe(200);

    const token2 = await newToken();
    expect(token2).not.toBe(token);
    isInvalid(await summary(token));
    expect((await summary(token2)).status).toBe(200);
    // auditoría sin token ni hash
    const logs = await h.prisma.auditLog.findMany({ where: { action: 'card_show.mostrador_link_create' } });
    expect(logs.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(logs)).not.toContain(token);
    expect(JSON.stringify(logs)).not.toContain(v.hash);
  });

  it('CM-1 expiresAt del body: pasado / > 7 d / basura / campo extra ⇒ 400; futuro ≤ 7 d ⇒ se respeta', async () => {
    for (const bad of [
      { expiresAt: new Date(Date.now() - 1000).toISOString() },
      { expiresAt: new Date(Date.now() + 8 * 86400_000).toISOString() },
      { expiresAt: 'mañana' },
      { expiresAt: 12345 },
      { expiresAt: new Date(Date.now() + 3600_000).toISOString(), x: 1 },
    ]) {
      const r = await link(bad);
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('VALIDATION_ERROR');
    }
    const at = new Date(Date.now() + 3 * 3600_000).toISOString();
    const r = await link({ expiresAt: at });
    expect(r.status).toBe(201);
    expect(r.body.expiresAt).toBe(at);
  });

  // ───────────────────────────────────────── CM-2 ─────────────────────────────────────────
  it('CM-2 revocar ⇒ 401 en las 4 rutas; DELETE x2 ⇒ 204; GET de estado; solo super_admin', async () => {
    const t = await newToken();
    const g1 = await h.api('GET', '/admin/card-show/mostrador/link', { token: adminToken });
    expect(g1.status).toBe(200);
    expect(g1.body.active).toBe(true);
    expect(Object.keys(g1.body).sort()).toEqual(['active', 'createdAt', 'expiresAt']);
    expect(JSON.stringify(g1.body)).not.toContain(t);
    expect(JSON.stringify(g1.body)).not.toMatch(/[0-9a-f]{64}/);

    expect((await h.api('GET', '/admin/card-show/mostrador/link', { token: customerToken })).status).toBe(403);
    expect((await h.api('DELETE', '/admin/card-show/mostrador/link', { token: customerToken })).status).toBe(403);
    expect((await h.api('POST', '/admin/card-show/mostrador/link', { token: customerToken })).status).toBe(403);
    expect((await h.api('GET', '/admin/card-show/mostrador/link')).status).toBe(401);
    expect((await summary(t)).status).toBe(200); // el intento ajeno no revocó

    expect((await h.api('DELETE', '/admin/card-show/mostrador/link', { token: adminToken })).status).toBe(204);
    expect((await h.api('DELETE', '/admin/card-show/mostrador/link', { token: adminToken })).status).toBe(204);
    for (const call of all) isInvalid(await call(t));
    const g2 = await h.api('GET', '/admin/card-show/mostrador/link', { token: adminToken });
    expect(g2.body).toEqual({ active: false, expiresAt: null, createdAt: null });
    expect(await h.prisma.auditLog.count({ where: { action: 'card_show.mostrador_link_revoke' } })).toBeGreaterThanOrEqual(1);
  });

  // ───────────────────────────────────────── CM-3 ─────────────────────────────────────────
  it('CM-3 caducidad exacta en las 4 rutas (reloj simulado); sin cabecera o token en query ⇒ 401 igual', async () => {
    const expiresAt = new Date(Date.now() + 3 * 86400_000);
    const t = await newToken({ expiresAt: expiresAt.toISOString() });
    const realNow = Date.now.bind(Date);
    const at = (ms: number) => jest.spyOn(Date, 'now').mockImplementation(() => ms);

    at(expiresAt.getTime() - 2000);
    for (const call of all) expect((await call(t)).status).toBe(200);
    // (el JWT del panel caduca con el reloj simulado: el estado se lee del servicio con el reloj explícito)
    const svc = h.app.get(CardShowMostradorService);
    expect((await svc.linkStatus(expiresAt.getTime() - 2000)).active).toBe(true);

    at(expiresAt.getTime() + 2000);
    for (const call of all) isInvalid(await call(t));
    expect((await svc.linkStatus(expiresAt.getTime() + 2000)).active).toBe(false);
    jest.restoreAllMocks();
    expect(Math.abs(Date.now() - realNow())).toBeLessThan(1000);

    const valid = await newToken();
    const a = await summary(undefined);
    const b = await h.api('GET', `/card-show/mostrador/summary?token=${valid}`);
    const c = await summary('x'.repeat(43));
    isInvalid(a);
    isInvalid(b);
    isInvalid(c);
    expect(a.body).toEqual(b.body);
    expect(b.body).toEqual(c.body);
    // ni por body
    isInvalid(await h.api('POST', '/card-show/mostrador/scan', { json: { code: 'nada', token: valid } }));
  });

  // ───────────────────────────────────────── CM-9 ─────────────────────────────────────────
  it('CM-9 600/min por token (601.ª ⇒ 429 con Retry-After); 0 por IP desde 1 o varias IP; el throttler global no aplica', async () => {
    expect(THROTTLE.MOSTRADOR_PER_MIN).toBe(600);
    const t = await newToken();
    const codes = new Set<number>();
    for (let i = 0; i < 300; i++) codes.add((await summary(t)).status); // 1 sola IP
    for (let i = 0; i < 300; i++) {
      codes.add((await h.api('GET', '/card-show/mostrador/summary', { headers: { [H]: t, 'x-forwarded-for': `198.19.7.${(i % 250) + 1}` } })).status); // IP distintas
    }
    expect([...codes]).toEqual([200]);
    const r601 = await summary(t);
    expect(r601.status).toBe(429);
    expect(r601.body.error.code).toBe('RATE_LIMITED');
    expect(Number(r601.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    // otro token tiene su propio cubo
    const t2 = await newToken();
    expect((await summary(t2)).status).toBe(200);
  });

  it('CM-9b @SkipThrottle: con el throttler global ENCENDIDO, 320 llamadas desde 1 IP no dan 429 (el default es 300/min); una ruta no marcada sí', async () => {
    expect(Reflect.getMetadata('THROTTLER:SKIPdefault', CardShowMostradorController)).toBe(true);
    process.env.E2E_ENABLE_THROTTLER = 'true';
    try {
      const codes = new Set<number>();
      const ip = { 'x-forwarded-for': '198.19.9.9' };
      for (let i = 0; i < 320; i++) codes.add((await h.api('GET', '/card-show/mostrador/summary', { headers: ip })).status);
      expect([...codes]).toEqual([401]); // 401 por falta de token, jamás 429 del guard global
      // control: una ruta pública SIN @SkipThrottle bajo el mismo throttler sí llega al 429 (300/min por IP)
      const ctrl = new Set<number>();
      for (let i = 0; i < 320; i++) ctrl.add((await h.api('GET', '/catalog/sealed/no-existe', { headers: { 'x-forwarded-for': '198.19.9.11' } })).status);
      expect(ctrl.has(429)).toBe(true);
    } finally {
      delete process.env.E2E_ENABLE_THROTTLER;
    }
  });
});
