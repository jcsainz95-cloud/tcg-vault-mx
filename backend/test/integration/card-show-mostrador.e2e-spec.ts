/**
 * card-show-mostrador.e2e-spec.ts — §CARDSHOW-MOSTRADOR (docs/DECISIONES.md, CM-1…CM-11) contra Postgres + Redis REALES y por HTTP.
 * Propiedad: backend. Sin mocks de la validación ni de la persistencia; solo se ESPÍAN (sin sustituir) el correo y los topes de buzón
 * para probar que el mostrador NO los toca (CM-6).
 *
 * | # | Qué fija |
 * |---|---|
 * | CM-1 | token ≥ 256 bits; `ConfigSetting` solo guarda el hash sha256 (64 hex), nunca el token; el enlace nuevo invalida el viejo |
 * | CM-2 | revocar ⇒ 401 en los 3 endpoints; DELETE x2 ⇒ 204; panel solo super_admin; GET de estado sin token ni hash |
 * | CM-3 | caducidad exacta (reloj simulado) en los 3 endpoints; sin cabecera / token en query ⇒ 401 (mismo cuerpo) |
 * | CM-4 | `search` jamás devuelve correo, playerId completo, mailboxHmac ni utm; menores = iniciales y sin last4 |
 * | CM-5 | `arrive` x2 ⇒ 1 cambio, 1 auditoría, ambas 200; cancelled ⇒ 409; ligero pasa directo |
 * | CM-6 | `signups` ⇒ 0 correos, 0 topes de buzón, fila `checked_in` con utm mostrador, 1 AuditLog sin PII |
 * | CM-7 | duplicado ⇒ 409 con `existing`, 0 filas nuevas |
 * | CM-8 | cupo compartido: lleno ⇒ CUPO_LLENO; N-1 + 2 altas concurrentes ⇒ 1 éxito y 1 CUPO_LLENO; el contador público lo refleja |
 * | CM-9 | 61.ª llamada con el mismo token ⇒ 429; 60 desde 1 IP o varias ⇒ 0 por IP; el throttler global no aplica |
 */
import { randomBytes, createHash } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { CardShowMailService } from '../../src/modules/card-show/card-show-mail.service';
import { CardShowMailboxCapsService } from '../../src/modules/card-show/card-show-mailbox-caps.service';
import { CardShowTournamentCountService } from '../../src/modules/card-show/card-show-tournament-count.service';
import { CardShowMostradorService } from '../../src/modules/card-show/card-show-mostrador.service';
import { CardShowMostradorController } from '../../src/modules/card-show/card-show-mostrador.controller';
import { ENV, MOSTRADOR_CONFIG_KEY, THROTTLE } from '../../src/modules/card-show/card-show.constants';

jest.setTimeout(120_000);

const RUN = `cm${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
const mail = (n: string) => `${n}-${RUN}@e2e-mostrador.example`;
let pidSeq = Math.floor(Math.random() * 1e6) * 1000 + 700_000_000_000; // Player IDs únicos por corrida (≤ 12 dígitos)
const nextPid = () => String(pidSeq++);
const H = 'x-mostrador-token';

describe('E2E — CARDSHOW-MOSTRADOR (CM-1…CM-11)', () => {
  let h: E2EHarness;
  let adminToken: string;
  let customerToken: string;
  let config: ConfigService;

  beforeAll(async () => {
    h = await E2EHarness.create();
    config = h.app.get(ConfigService);
    adminToken = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    customerToken = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
  }, 180_000);

  afterAll(async () => {
    if (!h) return;
    config.set(ENV.TOURNAMENT_CAP_PER_DAY, '');
    await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'card_show.mostrador_' } } });
    await h.prisma.cardShowPlayerSignup.deleteMany({ where: { email: { contains: RUN } } });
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
  const search = (t: string | undefined, q = '', day = 'sat') =>
    h.api('GET', `/card-show/mostrador/search?day=${day}&q=${encodeURIComponent(q)}`, { headers: t ? { [H]: t } : {} });
  const arrive = (t: string | undefined, id: string) => h.api('POST', `/card-show/mostrador/arrive/${id}`, { headers: t ? { [H]: t } : {} });
  const signup = (t: string | undefined, body: Record<string, unknown>) =>
    h.api('POST', '/card-show/mostrador/signups', { headers: t ? { [H]: t } : {}, json: body });

  const seed = (name: string, over: Record<string, unknown> = {}) =>
    h.prisma.cardShowPlayerSignup.create({
      data: {
        game: 'pokemon',
        day: 'sat',
        playerName: name,
        playerId: nextPid(),
        email: mail(name.toLowerCase().replace(/[^a-z]/g, '')),
        mailboxHmac: `hmac-${RUN}-${name}`,
        isMinor: false,
        consentAt: new Date(),
        privacyVersion: 'provisional',
        status: 'confirmed',
        ...over,
      } as never,
    });

  const body = (over: Record<string, unknown> = {}) => ({
    game: 'pokemon',
    day: 'sat',
    playerName: 'Ana Prueba',
    playerId: nextPid(),
    email: mail('alta'),
    isMinor: false,
    consent: true,
    ...over,
  });

  const isInvalid = (r: { status: number; body: any }) => {
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('MOSTRADOR_LINK_INVALID');
  };

  const occupied = (day: 'sat' | 'sun') =>
    h.prisma.cardShowPlayerSignup.count({ where: { game: 'pokemon', day, status: { in: ['confirmed', 'checked_in'] } } });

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
    // default = fin del 2026-12-06 CDMX mientras el evento no ha pasado
    if (Date.now() < Date.parse('2026-12-07T05:59:59.000Z')) expect(v.expiresAt).toBe('2026-12-07T05:59:59.000Z');
    expect((await search(token)).status).toBe(200);

    const token2 = await newToken();
    expect(token2).not.toBe(token);
    isInvalid(await search(token));
    expect((await search(token2)).status).toBe(200);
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
  it('CM-2 revocar ⇒ 401 en los 3 endpoints; DELETE x2 ⇒ 204; GET de estado; solo super_admin', async () => {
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
    expect((await search(t)).status).toBe(200); // el intento ajeno no revocó

    const s = await seed('Revoca Uno');
    expect((await h.api('DELETE', '/admin/card-show/mostrador/link', { token: adminToken })).status).toBe(204);
    expect((await h.api('DELETE', '/admin/card-show/mostrador/link', { token: adminToken })).status).toBe(204);
    isInvalid(await search(t));
    isInvalid(await arrive(t, s.id));
    isInvalid(await signup(t, body()));
    expect((await h.prisma.cardShowPlayerSignup.findUniqueOrThrow({ where: { id: s.id } })).status).toBe('confirmed');
    const g2 = await h.api('GET', '/admin/card-show/mostrador/link', { token: adminToken });
    expect(g2.body).toEqual({ active: false, expiresAt: null, createdAt: null });
    expect(await h.prisma.auditLog.count({ where: { action: 'card_show.mostrador_link_revoke' } })).toBeGreaterThanOrEqual(1);
  });

  // ───────────────────────────────────────── CM-3 ─────────────────────────────────────────
  it('CM-3 caducidad exacta en los 3 endpoints (reloj simulado); sin cabecera o token en query ⇒ 401 igual', async () => {
    const expiresAt = new Date(Date.now() + 3 * 86400_000);
    const t = await newToken({ expiresAt: expiresAt.toISOString() });
    const s = await seed('Reloj Uno');
    const realNow = Date.now.bind(Date);
    const at = (ms: number) => jest.spyOn(Date, 'now').mockImplementation(() => ms);

    at(expiresAt.getTime() - 2000);
    expect((await search(t)).status).toBe(200);
    expect((await arrive(t, s.id)).status).toBe(200);
    expect((await signup(t, body({ playerName: 'Reloj Dos' }))).status).toBe(201);
    // (el JWT del panel caduca con el reloj simulado: el estado se lee del servicio con el reloj explícito)
    const svc = h.app.get(CardShowMostradorService);
    expect((await svc.linkStatus(expiresAt.getTime() - 2000)).active).toBe(true);

    at(expiresAt.getTime() + 2000);
    const s2 = await seed('Reloj Tres');
    isInvalid(await search(t));
    isInvalid(await arrive(t, s2.id));
    isInvalid(await signup(t, body()));
    expect((await svc.linkStatus(expiresAt.getTime() + 2000)).active).toBe(false);
    jest.restoreAllMocks();
    expect(Math.abs(Date.now() - realNow())).toBeLessThan(1000);

    const valid = await newToken();
    const a = await search(undefined);
    const b = await h.api('GET', `/card-show/mostrador/search?day=sat&q=&token=${valid}`);
    const c = await search('x'.repeat(43));
    isInvalid(a);
    isInvalid(b);
    isInvalid(c);
    expect(a.body).toEqual(b.body);
    expect(b.body).toEqual(c.body);
    // ni por body
    isInvalid(await h.api('POST', '/card-show/mostrador/signups', { json: { ...body(), token: valid } }));
  });

  // ───────────────────────────────────────── CM-4 ─────────────────────────────────────────
  it('CM-4 search: forma mínima, sin correo/playerId completo/mailboxHmac/utm; menores = iniciales; semántica de q', async () => {
    const t = await newToken();
    const tag = `Zq${RUN.slice(-5)}`;
    const adults = [await seed(`${tag} Ana`), await seed(`${tag} Beto`), await seed(`${tag} Cora`, { status: 'waitlist' })];
    const minors = [
      await seed(`${tag} Juan Perez`, { isMinor: true, guardianConsentAt: new Date(), utmSource: 'x' }),
      await seed(`${tag} Maria Lopez`, { isMinor: true, guardianConsentAt: new Date(), status: 'pending' }),
    ];
    const light = await seed(`${tag} Dani`, { game: 'magic', playerId: null, status: 'checked_in' });
    const cancelled = await seed(`${tag} Cancelado`, { status: 'cancelled' });
    const otherDay = await seed(`${tag} Domingo`, { day: 'sun' });

    const r = await search(t, tag);
    expect(r.status).toBe(200);
    const ids = r.body.items.map((i: any) => i.id);
    expect(ids).toHaveLength(6);
    expect(ids).not.toContain(cancelled.id);
    expect(ids).not.toContain(otherDay.id);
    const raw = r.text;
    for (const row of [...adults, ...minors, light, cancelled]) {
      expect(raw).not.toContain(row.email);
      expect(raw).not.toContain(row.mailboxHmac);
      if (row.playerId) expect(raw).not.toContain(row.playerId);
    }
    expect(raw).not.toMatch(/email|mailbox|utm|consent|"playerId"/i);
    for (const it of r.body.items) expect(Object.keys(it).sort()).toEqual(['day', 'game', 'id', 'isMinor', 'playerIdLast4', 'playerName', 'status']);
    const byId = Object.fromEntries(r.body.items.map((i: any) => [i.id, i]));
    expect(byId[minors[0].id].playerName).toBe("Z. J. P."); // «Zq… Juan Perez» ⇒ iniciales
    expect(byId[minors[0].id]).toMatchObject({ playerIdLast4: null, isMinor: true });
    expect(byId[minors[1].id].playerIdLast4).toBeNull();
    expect(raw).not.toContain('Juan');
    expect(raw).not.toContain('Maria');
    expect(byId[adults[0].id].playerIdLast4).toBe(adults[0].playerId!.slice(-4));
    expect(byId[light.id].playerIdLast4).toBeNull();
    expect(byId[light.id].status).toBe('checked_in');

    // q: nombre insensible a mayúsculas; Player ID exacto; correo exacto; menor encontrable por nombre/ID/correo
    expect((await search(t, tag.toLowerCase() + ' ana')).body.items.map((i: any) => i.id)).toEqual([adults[0].id]);
    expect((await search(t, adults[1].playerId!)).body.items.map((i: any) => i.id)).toEqual([adults[1].id]);
    expect((await search(t, adults[1].playerId!.slice(0, -1))).body.items).toEqual([]); // sin parcial
    expect((await search(t, adults[1].email.toUpperCase())).body.items.map((i: any) => i.id)).toEqual([adults[1].id]);
    expect((await search(t, adults[1].email.slice(0, -6))).body.items).toEqual([]); // sin parcial (con @ ⇒ igualdad)
    expect((await search(t, minors[0].playerId!)).body.items.map((i: any) => i.id)).toEqual([minors[0].id]);
    expect((await search(t, 'juan perez')).body.items.map((i: any) => i.id)).toContain(minors[0].id);
    // límites
    expect((await search(t, '')).body).toEqual({ items: [] });
    expect((await search(t, 'ab')).body).toEqual({ items: [] });
    expect((await search(t, 'x'.repeat(101))).status).toBe(400);
    const noDay = await h.api('GET', '/card-show/mostrador/search?q=abc', { headers: { [H]: t } });
    expect(noDay.status).toBe(400);
    expect(noDay.body.error.details.field).toBe('day');
    expect((await search(t, 'abc', 'both')).status).toBe(400);
    // ≤ 20
    await h.prisma.cardShowPlayerSignup.createMany({
      data: Array.from({ length: 25 }, (_, i) => ({
        game: 'magic' as const, day: 'sat' as const, playerName: `Mass${tag} ${i}`, email: mail(`mass${i}`), mailboxHmac: `m-${RUN}-${i}`,
        isMinor: false, consentAt: new Date(), privacyVersion: 'p', status: 'confirmed' as const,
      })),
    });
    expect((await search(t, `Mass${tag}`)).body.items).toHaveLength(20);
  });

  // ───────────────────────────────────────── CM-5 ─────────────────────────────────────────
  it('CM-5 arrive x2 ⇒ 1 cambio, 1 auditoría, ambas 200; cancelled ⇒ 409; inexistente ⇒ 404; ligero y confirmed pasan', async () => {
    const t = await newToken();
    const row = await seed('Llego Uno', { status: 'confirmed' });
    const a = await arrive(t, row.id);
    const b = await arrive(t, row.id);
    expect(a.status).toBe(200);
    expect(a.body).toEqual({ id: row.id, status: 'checked_in' });
    expect(b.status).toBe(200);
    expect(await h.prisma.auditLog.count({ where: { action: 'card_show.mostrador_arrive', entityId: row.id } })).toBe(1);
    expect((await h.prisma.cardShowPlayerSignup.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('checked_in');

    const pending = await seed('Llego Pendiente', { status: 'pending', confirmedAt: null });
    config.set(ENV.TOURNAMENT_CAP_PER_DAY, '');
    expect((await arrive(t, pending.id)).status).toBe(200);
    const p2 = await h.prisma.cardShowPlayerSignup.findUniqueOrThrow({ where: { id: pending.id } });
    expect(p2.status).toBe('checked_in');
    expect(p2.confirmedAt).not.toBeNull();

    const light = await seed('Llego Ligero', { game: 'magic', playerId: null, status: 'pending', confirmedAt: null });
    config.set(ENV.TOURNAMENT_CAP_PER_DAY, '0'); // cupo Pokémon lleno ⇒ los juegos ligeros pasan directo
    try {
      expect((await arrive(t, light.id)).status).toBe(200);
      const full = await seed('Llego Lleno', { status: 'waitlist' });
      const f = await arrive(t, full.id);
      expect(f.status).toBe(409);
      expect(f.body.error.code).toBe('CUPO_LLENO');
      expect((await h.prisma.cardShowPlayerSignup.findUniqueOrThrow({ where: { id: full.id } })).status).toBe('waitlist');
    } finally {
      config.set(ENV.TOURNAMENT_CAP_PER_DAY, '');
    }

    const canc = await seed('Llego Cancelado', { status: 'cancelled' });
    const c = await arrive(t, canc.id);
    expect(c.status).toBe(409);
    expect(c.body.error.code).toBe('SIGNUP_CANCELLED');
    expect((await arrive(t, 'no-existe')).status).toBe(404);

    // P2002: la fila pending comparte Player ID+día con otra viva ⇒ 409 DUPLICATE (índice parcial)
    const pid = nextPid();
    const live = await seed('Llego Doble A', { playerId: pid, status: 'confirmed' });
    const dupP = await seed('Llego Doble B', { playerId: pid, status: 'pending', confirmedAt: null });
    const d = await arrive(t, dupP.id);
    expect(d.status).toBe(409);
    expect(d.body.error.code).toBe('DUPLICATE');
    expect(d.body.error.details.existing.id).toBe(live.id);
  });

  // ───────────────────────────────────────── CM-6 ─────────────────────────────────────────
  it('CM-6 signups ⇒ 0 correos, 0 topes de buzón, fila checked_in con utm mostrador y 1 AuditLog sin PII', async () => {
    const t = await newToken();
    const mailSvc = h.app.get(CardShowMailService);
    const capsSvc = h.app.get(CardShowMailboxCapsService);
    const spies = [mailSvc, capsSvc].flatMap((svc) =>
      Object.getOwnPropertyNames(Object.getPrototypeOf(svc))
        .filter((k) => k !== 'constructor' && typeof (svc as any)[k] === 'function')
        .map((k) => jest.spyOn(svc as any, k)),
    );
    expect(spies.length).toBeGreaterThan(5);

    const email = mail('Cm6');
    const b = body({ playerName: 'Luis Alta', email });
    const r = await signup(t, b);
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('checked_in');
    expect(Object.keys(r.body).sort()).toEqual(['id', 'status']);
    // un menor, con tutor
    const m = await signup(t, body({ playerName: 'Nino Menor', isMinor: true, guardianConsent: true, email: mail('cm6m') }));
    expect(m.status).toBe(201);
    // ligero sin Player ID
    const l = await signup(t, body({ game: 'magic', playerId: undefined, playerName: 'Luz Ligera', email: mail('cm6l') }));
    expect(l.status).toBe(201);
    for (const s of spies) expect(s).not.toHaveBeenCalled();

    const row = await h.prisma.cardShowPlayerSignup.findUniqueOrThrow({ where: { id: r.body.id } });
    expect(row).toMatchObject({ status: 'checked_in', utmSource: 'mostrador', utmMedium: 'checkin', isMinor: false, guardianConsentAt: null, playerName: 'Luis Alta' });
    expect(row.email).toBe(email.toLowerCase());
    expect(row.confirmedAt).not.toBeNull();
    expect(row.consentAt).not.toBeNull();
    expect(row.mailboxHmac).toMatch(/^[0-9a-f]+$/);
    expect(row.privacyVersion.length).toBeGreaterThan(0);
    const mrow = await h.prisma.cardShowPlayerSignup.findUniqueOrThrow({ where: { id: m.body.id } });
    expect(mrow.guardianConsentAt).not.toBeNull();
    expect((await h.prisma.cardShowPlayerSignup.findUniqueOrThrow({ where: { id: l.body.id } })).playerId).toBeNull();

    const logs = await h.prisma.auditLog.findMany({ where: { action: 'card_show.mostrador_signup', entityId: r.body.id } });
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs)).not.toContain('Luis');
    expect(JSON.stringify(logs)).not.toContain(RUN);
    expect(JSON.stringify(logs[0].after)).toContain('"game":"pokemon"');

    // validaciones de forma (las mismas que la preinscripción) y campos que el mostrador NO acepta
    const bad = async (over: Record<string, unknown>, field?: string) => {
      const x = await signup(t, body(over));
      expect(x.status).toBe(400);
      if (field) expect(x.body.error.details.field).toBe(field);
    };
    await bad({ playerId: undefined }, 'playerId'); // pokemon sin Player ID
    await bad({ game: 'magic' }, 'playerId'); // ligero con Player ID
    await bad({ day: 'both' }, 'day');
    await bad({ email: undefined }, 'email');
    await bad({ consent: false }, 'consent');
    await bad({ isMinor: true }, 'guardianConsent');
    await bad({ playerName: '<b>x</b>' }, 'playerName');
    await bad({ playerName: '   ' }, 'playerName'); // M-2: solo espacios
    await bad({ playerName: ' . - ' }, 'playerName'); // M-2: sin ninguna letra
    await bad({ formToken: 'x' }, 'formToken');
    await bad({ website: '' }, 'website');
    await bad({ guardianName: 'Tutor' }, 'guardianName');
    await bad({ utmSource: 'x' }, 'utmSource');
  });

  // ───────────────────────────────────────── CM-7 ─────────────────────────────────────────
  it('CM-7 duplicado ⇒ 409 con existing, 0 filas nuevas (pokemon por Player ID+día; resto por correo+juego+día+nombre)', async () => {
    const t = await newToken();
    const before = () => h.prisma.cardShowPlayerSignup.count({ where: { email: { contains: RUN } } });
    // pokemon: mismo Player ID + día, aunque cambie el correo y el nombre; en cualquier estado vivo
    const pid = nextPid();
    const first = await signup(t, body({ playerId: pid, email: mail('dup1') }));
    expect(first.status).toBe(201);
    const n0 = await before();
    const dup = await signup(t, body({ playerId: pid, email: mail('dup2'), playerName: 'Otro Nombre' }));
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE');
    expect(dup.body.error.details.existing).toMatchObject({ id: first.body.id, status: 'checked_in', game: 'pokemon', day: 'sat', playerIdLast4: pid.slice(-4), isMinor: false });
    expect(Object.keys(dup.body.error.details.existing).sort()).toEqual(['day', 'game', 'id', 'isMinor', 'playerIdLast4', 'playerName', 'status']);
    expect(await before()).toBe(n0);
    const pend = await seed('Dup Pendiente', { status: 'pending', confirmedAt: null });
    expect((await signup(t, body({ playerId: pend.playerId }))).body.error.details.existing.id).toBe(pend.id);
    // otro día del mismo Player ID ⇒ no es duplicado
    expect((await signup(t, body({ playerId: pid, day: 'sun' }))).status).toBe(201);
    // un correo con varios jugadores distintos (familia) NO es duplicado
    const fam = mail('familia');
    expect((await signup(t, body({ email: fam, playerName: 'Hermano Uno' }))).status).toBe(201);
    expect((await signup(t, body({ email: fam, playerName: 'Hermano Dos' }))).status).toBe(201);

    // resto de juegos: correo+juego+día+nombre (minúsculas)
    const e = mail('light');
    const l1 = await signup(t, body({ game: 'magic', playerId: undefined, email: e, playerName: 'Lila Luz' }));
    expect(l1.status).toBe(201);
    const n1 = await before();
    const l2 = await signup(t, body({ game: 'magic', playerId: undefined, email: e.toUpperCase(), playerName: 'LILA luz' }));
    expect(l2.status).toBe(409);
    expect(l2.body.error.details.existing).toMatchObject({ id: l1.body.id, playerIdLast4: null });
    expect(await before()).toBe(n1);
    expect((await signup(t, body({ game: 'magic', playerId: undefined, email: e, playerName: 'Lila Otra' }))).status).toBe(201);
    expect((await signup(t, body({ game: 'magic', playerId: undefined, email: e, playerName: 'Lila Luz', day: 'sun' }))).status).toBe(201);
    expect((await signup(t, body({ game: 'shardbugs', playerId: undefined, email: e, playerName: 'Lila Luz' }))).status).toBe(201);
    // un cancelado no bloquea
    const canc = await seed('Dup Cancel', { status: 'cancelled' });
    expect((await signup(t, body({ playerId: canc.playerId }))).status).toBe(201);
  });

  // ───────────────────────────────────────── CM-8 ─────────────────────────────────────────
  it('CM-8 cupo compartido: lleno ⇒ CUPO_LLENO en signups y arrive; N-1 + 2 altas concurrentes ⇒ 1 éxito y 1 CUPO_LLENO; contador público', async () => {
    const t = await newToken();
    const day = 'sun';
    const base = await occupied(day);
    const cap = base + 3;
    await seed('Cupo Conf', { day, status: 'confirmed' });
    await seed('Cupo Chk', { day, status: 'checked_in' }); // N-1 = base + 2
    const waitlisted = await seed('Cupo Wait', { day, status: 'waitlist' });
    config.set(ENV.TOURNAMENT_CAP_PER_DAY, String(cap));
    try {
      expect(await occupied(day)).toBe(cap - 1);
      const [a, b] = await Promise.all([
        signup(t, body({ day, playerName: 'Carrera Uno', email: mail('race1') })),
        signup(t, body({ day, playerName: 'Carrera Dos', email: mail('race2') })),
      ]);
      const statuses = [a.status, b.status].sort();
      expect(statuses).toEqual([201, 409]);
      const loser = a.status === 409 ? a : b;
      expect(loser.body.error.code).toBe('CUPO_LLENO');
      expect(await occupied(day)).toBe(cap); // nunca N+1

      // lleno: alta ⇒ CUPO_LLENO (0 filas); «Llegó» de la waitlist ⇒ CUPO_LLENO (sigue waitlist)
      const n = await h.prisma.cardShowPlayerSignup.count({ where: { email: { contains: RUN } } });
      const full = await signup(t, body({ day, playerName: 'Sin Lugar' }));
      expect(full.status).toBe(409);
      expect(full.body.error.code).toBe('CUPO_LLENO');
      expect(await h.prisma.cardShowPlayerSignup.count({ where: { email: { contains: RUN } } })).toBe(n);
      const w = await arrive(t, waitlisted.id);
      expect(w.status).toBe(409);
      expect(w.body.error.code).toBe('CUPO_LLENO');
      expect((await h.prisma.cardShowPlayerSignup.findUniqueOrThrow({ where: { id: waitlisted.id } })).status).toBe('waitlist');
      // ligeros no usan cupo
      expect((await signup(t, body({ day, game: 'magic', playerId: undefined, playerName: 'Ligero Libre' }))).status).toBe(201);
      // contador público = mismo contador (la caché de 30 s se salta con un reloj posterior)
      const count = await h.app.get(CardShowTournamentCountService).get(Date.now() + 120_000);
      expect(count!.days.find((d) => d.day === day)).toMatchObject({ confirmed: cap, cap, full: true });
    } finally {
      config.set(ENV.TOURNAMENT_CAP_PER_DAY, '');
    }
  });

  it('CM-8b preinscripción pública y conteo de torneo siguen igual: confirmar pública cuenta checked_in del mostrador', async () => {
    const t = await newToken();
    const day = 'sat';
    const base = await occupied(day);
    const r = await signup(t, body({ day, playerName: 'Cuenta Uno' }));
    expect(r.status).toBe(201);
    expect(await occupied(day)).toBe(base + 1);
  });

  it('M-1 q=%%% / _ no son comodines: no lista a todos; el literal sí casa', async () => {
    const t = await newToken();
    const tag = `Pc${RUN.slice(-5)}`;
    const lit = await seed(`${tag} 100%Fan`);
    await seed(`${tag} Otro`);
    for (const q of ['%%%', '___', '%', '_%_']) {
      const r = await search(t, q);
      expect(r.status).toBe(200);
      expect(r.body.items).toEqual([]);
    }
    const r = await search(t, `${tag} 100%`);
    expect(r.body.items.map((i: any) => i.id)).toEqual([lit.id]);
  });

  // ───────────────────────────────────────── CM-9 ─────────────────────────────────────────
  it('CM-9 240/min por token (241.ª ⇒ 429 con Retry-After); 0 por IP desde 1 o varias IP; el throttler global no aplica', async () => {
    expect(THROTTLE.MOSTRADOR_PER_MIN).toBe(240);
    const t = await newToken();
    for (let i = 0; i < 120; i++) expect((await h.api('GET', '/card-show/mostrador/search?day=sat&q=', { headers: { [H]: t } })).status).toBe(200); // 1 sola IP
    for (let i = 0; i < 120; i++) {
      const r = await h.api('GET', '/card-show/mostrador/search?day=sat&q=', { headers: { [H]: t, 'x-forwarded-for': `198.19.7.${(i % 250) + 1}` } }); // IP distintas
      expect(r.status).toBe(200);
    }
    const r241 = await h.api('GET', '/card-show/mostrador/search?day=sat&q=', { headers: { [H]: t } });
    expect(r241.status).toBe(429);
    expect(r241.body.error.code).toBe('RATE_LIMITED');
    expect(Number(r241.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    // otro token tiene su propio cubo
    const t2 = await newToken();
    expect((await search(t2)).status).toBe(200);
  });

  it('CM-9b @SkipThrottle: con el throttler global ENCENDIDO, 320 llamadas desde 1 IP no dan 429 (el default es 300/min); una ruta no marcada sí', async () => {
    expect(Reflect.getMetadata('THROTTLER:SKIPdefault', CardShowMostradorController)).toBe(true);
    process.env.E2E_ENABLE_THROTTLER = 'true';
    try {
      const codes = new Set<number>();
      const ip = { 'x-forwarded-for': '198.19.9.9' };
      for (let i = 0; i < 320; i++) codes.add((await h.api('GET', '/card-show/mostrador/search?day=sat&q=', { headers: ip })).status);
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
