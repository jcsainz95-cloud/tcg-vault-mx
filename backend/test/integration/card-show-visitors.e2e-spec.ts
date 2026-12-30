/**
 * card-show-visitors.e2e-spec.ts — alta de VISITANTE por autorregistro QR
 * (`POST /card-show/registro`, `GET /card-show/registro/estado`; la del mostrador se retiró con §CARDSHOW-PUERTA E6) contra Postgres + Redis REALES por HTTP. Propiedad: backend.
 * | CV-1 | alta OK: 201 registered, lead visitor confirmado, 0 correos, utm mostrador/autoregistro, auditoría sin PII |
 * | CV-3 | menor sin tutor ⇒ 400; menor con tutor ⇒ marca utmContent; campo extra (day/playerId) ⇒ 400 |
 * | CV-4 | autorregistro: abierto ⇒ 201/200 (utm autoregistro); apagado/vencido ⇒ 403 REGISTRO_CERRADO; estado {open}; honeypot ⇒ 0 filas |
 * | CV-5 | límite por IP: la 31.ª en 1 min ⇒ 429 con Retry-After; otra IP no |
 */
import { randomBytes } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { CardShowMailService } from '../../src/modules/card-show/card-show-mail.service';
import { MOSTRADOR_CONFIG_KEY, THROTTLE } from '../../src/modules/card-show/card-show.constants';

jest.setTimeout(120_000);
const RUN = `cv${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
const mail = (n: string) => `${n}-${RUN}@e2e-visitor.example`;

describe('E2E — CARDSHOW visitantes (autorregistro)', () => {
  let h: E2EHarness;
  let adminToken: string;

  beforeAll(async () => {
    h = await E2EHarness.create();
    adminToken = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
  }, 180_000);
  afterAll(async () => {
    if (!h) return;
    await h.prisma.auditLog.deleteMany({ where: { action: 'card_show.mostrador_visitor' } });
    await h.prisma.cardShowLead.deleteMany({ where: { email: { contains: RUN } } });
    await h.prisma.configSetting.deleteMany({ where: { key: MOSTRADOR_CONFIG_KEY } });
    await h.close();
  });
  afterEach(() => jest.restoreAllMocks());

  const newToken = async (): Promise<string> => {
    const r = await h.api('POST', '/admin/card-show/mostrador/link', { token: adminToken, json: {} });
    expect(r.status).toBe(201);
    return r.body.token as string;
  };
  const ok = (n: string, over: Record<string, unknown> = {}) => ({ name: `Ana ${n}`, email: mail(n), gameInterest: 'lorcana', isMinor: false, consent: true, ...over });
  const registro = (body: Record<string, unknown>, ip?: string) =>
    h.api('POST', '/card-show/registro', { json: body, headers: ip ? { 'x-forwarded-for': ip } : {} });
  const row = (email: string) => h.prisma.cardShowLead.findUnique({ where: { email_type: { email, type: 'visitor' } } });

  it('CV-1 alta OK sin correo, con utm mostrador/autoregistro y auditoría sin PII', async () => {
    await newToken(); // abre el autorregistro
    const sendSpy = jest.spyOn(h.app.get(CardShowMailService), 'sendConfirmation' as never).mockImplementation((() => undefined) as never);
    const b = ok('uno');
    const r = await registro(b, '198.19.41.1');
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ status: 'registered', lead: { name: b.name, email: b.email, gameInterest: 'lorcana', isMinor: false } });
    const l = await row(b.email as string);
    expect(l).toMatchObject({ type: 'visitor', raffleOptIn: false, gameInterest: 'lorcana', utmSource: 'mostrador', utmMedium: 'autoregistro', utmContent: null });
    expect(l!.confirmedAt).not.toBeNull();
    expect(sendSpy).not.toHaveBeenCalled();
    const a = await h.prisma.auditLog.findMany({ where: { entityId: l!.id, action: 'card_show.mostrador_visitor' } });
    expect(a).toHaveLength(1);
    expect(JSON.stringify(a)).not.toContain(RUN);
    expect(JSON.stringify(a)).not.toContain('Ana');
  });

  it('CV-3 menor sin tutor 400; menor con tutor marca; campos fuera de contrato 400', async () => {
    await newToken();
    const post = (b: Record<string, unknown>) => registro(b, '198.19.42.1');
    const m = await post(ok('menor', { isMinor: true }));
    expect(m.status).toBe(400);
    expect(m.body.error.details.field).toBe('guardianConsent');
    expect(await row(mail('menor'))).toBeNull();
    const g = await post(ok('menor2', { isMinor: true, guardianConsent: true }));
    expect(g.status).toBe(201);
    expect(g.body.lead.isMinor).toBe(true);
    expect((await row(mail('menor2')))!.utmContent).toBe('menor_con_tutor');
    expect((await post(ok('x1', { day: 'sat' }))).status).toBe(400);
    expect((await post(ok('x2', { playerId: '123' }))).status).toBe(400);
    expect((await post(ok('x3', { consent: false }))).status).toBe(400);
    expect((await post(ok('x4', { gameInterest: 'POKEMON' }))).status).toBe(400);
  });

  it('CV-4 autorregistro: abierto 201 (duplicado también 201); apagado 403; vencido 403; estado; honeypot', async () => {
    await h.prisma.configSetting.deleteMany({ where: { key: MOSTRADOR_CONFIG_KEY } });
    expect((await h.api('GET', '/card-show/registro/estado')).body).toEqual({ open: false });
    const closed = await registro(ok('cerr'), '198.19.40.1');
    expect(closed.status).toBe(403);
    expect(closed.body.error.code).toBe('REGISTRO_CERRADO');
    expect(await row(mail('cerr'))).toBeNull();

    await newToken();
    expect((await h.api('GET', '/card-show/registro/estado')).body).toEqual({ open: true });
    const b = ok('auto', { gameInterest: undefined });
    const r = await registro(b, '198.19.40.2');
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ status: 'registered', lead: { name: b.name, email: b.email, gameInterest: null, isMinor: false } });
    expect(await row(b.email as string)).toMatchObject({ utmSource: 'mostrador', utmMedium: 'autoregistro' });
    const again = await registro(b, '198.19.40.2');
    expect(again.status).toBe(201); // anti-enumeración: igual que un alta
    expect(again.body.status).toBe('registered');

    const hp = await registro(ok('hp', { website: 'http://spam' }), '198.19.40.3');
    expect(hp.status).toBe(201);
    expect(await row(mail('hp'))).toBeNull();
    expect((await registro(ok('ex', { day: 'sat' }), '198.19.40.3')).status).toBe(400);

    // vencido
    await h.prisma.configSetting.update({
      where: { key: MOSTRADOR_CONFIG_KEY },
      data: { valueJson: { hash: 'a'.repeat(64), createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() - 1000).toISOString() } },
    });
    expect((await h.api('GET', '/card-show/registro/estado')).body).toEqual({ open: false });
    expect((await registro(ok('venc'), '198.19.40.4')).status).toBe(403);
  });

  it('CV-6 /registro duplicado: 201 y misma forma que un alta, con lo ENVIADO (no el nombre guardado); 1 fila; nada pisado', async () => {
    await h.prisma.configSetting.deleteMany({ where: { key: MOSTRADOR_CONFIG_KEY } });
    await newToken();
    const first = ok('enum', { isMinor: true, guardianConsent: true });
    expect((await registro(first, '198.19.60.1')).status).toBe(201);
    const second = ok('enum', { name: 'Intruso Curioso', gameInterest: 'magic', isMinor: false });
    const r = await registro(second, '198.19.60.2');
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ status: 'registered', lead: { name: 'Intruso Curioso', email: second.email, gameInterest: 'magic', isMinor: false } });
    expect(JSON.stringify(r.body)).not.toContain('Ana');
    expect(await h.prisma.cardShowLead.count({ where: { email: second.email as string } })).toBe(1);
    expect(await row(second.email as string)).toMatchObject({ name: first.name, gameInterest: 'lorcana', utmContent: 'menor_con_tutor' });
  });

  it('CV-5 límite por IP: la 31.ª en 1 minuto ⇒ 429; otra IP no', async () => {
    expect(THROTTLE.REGISTRO_PER_MIN).toBe(30);
    for (let i = 0; i < 30; i++) expect((await h.api('GET', '/card-show/registro/estado', { headers: { 'x-forwarded-for': '198.19.50.1' } })).status).toBe(200);
    const r = await h.api('GET', '/card-show/registro/estado', { headers: { 'x-forwarded-for': '198.19.50.1' } });
    expect(r.status).toBe(429);
    expect(Number(r.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect((await h.api('GET', '/card-show/registro/estado', { headers: { 'x-forwarded-for': '198.19.50.2' } })).status).toBe(200);
  });
});
