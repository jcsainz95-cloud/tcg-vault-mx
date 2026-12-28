/**
 * card-show-recupera.e2e-spec.ts — §CS-RECUPERA (CSR-3..9, CSR-15, CSR-19, CSR-21) contra Postgres y Redis REALES y la app Nest completa.
 * Propiedad: backend. Contrato: docs/API_CONTRACT_CARDSHOW_RECUPERA.md. El transporte de correo se sustituye por un espía (0 envíos reales).
 */
import { randomBytes } from 'crypto';
import IORedis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { CardShowPageService } from '../../src/modules/card-show/eventos/card-show-page.service';
import { CardShowNoticesService } from '../../src/modules/card-show/eventos/card-show-notices.service';
import { CardShowSignupService, SIGNUP_BACKOFF_BASE_MS } from '../../src/modules/card-show/eventos/card-show-signup.service';
import { ENV, INTERNAL_NOTICE_CC } from '../../src/modules/card-show/card-show.constants';
import { CardShowTokensService } from '../../src/modules/card-show/card-show-tokens.service';
import { noticePrivacyVersions } from '../../src/modules/card-show/eventos/notice-consent.util';
import { DEFAULT_PRIVACY_VERSION } from '../../src/modules/card-show/privacy-version';

jest.setTimeout(60_000);

const RUN = `csr${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
const VALID_VENDOR = { kind: 'vendor', firstName: 'Ana', lastName: 'Lopez', phone: '55 1234 5678', brand: 'Cartas Ana', vendorGame: 'pokemon', adult: true };
const VALID_SPONSOR = { kind: 'sponsor', firstName: 'Beto', lastName: 'Ruiz', phone: '+52 1 55 8765 4321', brand: 'Marca Beto', adult: true };

describe('§CS-RECUPERA — backend (CSR-x)', () => {
  let h: E2EHarness;
  let admin: string;
  let redis: IORedis;
  let page: CardShowPageService;
  let signup: CardShowSignupService;
  let sent: MailMessage[] = [];
  let failMail = false;
  const ips: string[] = [];
  let seq = 0;
  const ip = (): string => {
    const v = `198.19.${(Date.now() >> 4) % 200}.${(++seq % 250) + 1}`;
    ips.push(v);
    return v;
  };
  const em = (n: string): string => `${RUN}-${n}@csr.local`;
  const token = (): string => h.app.get(CardShowTokensService).issueFormToken('leads', Date.now() - 10_000);
  const notify = (email: string, over: Record<string, unknown> = {}) =>
    h.api('POST', '/card-show/notify', { json: { email, consent: true, formToken: token(), ...over }, headers: { 'x-forwarded-for': ip() } });
  const contactOf = (email: string) => h.prisma.cardShowContact.findFirst({ where: { email } });
  const mails = (email: string) => h.prisma.cardShowSignupMail.findMany({ where: { contact: { email } }, orderBy: [{ kind: 'asc' }, { mailType: 'asc' }] });

  beforeAll(async () => {
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    page = h.app.get(CardShowPageService);
    signup = h.app.get(CardShowSignupService);
    signup.kickInline = false; // las pruebas drenan la cola a mano (determinista)
    redis = new IORedis(process.env.REDIS_URL as string);
    jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (msg: MailMessage) => {
      if (failMail) throw new Error('boom');
      sent.push(msg);
      return {};
    });
  }, 180_000);

  afterAll(async () => {
    if (!h) return;
    await h.prisma.configSetting.deleteMany({ where: { key: 'card_show_jakomi_collab' } });
    await h.prisma.cardShowContact.deleteMany({ where: { email: { contains: RUN } } });
    await h.prisma.cardShowLead.deleteMany({ where: { email: { contains: RUN } } });
    for (const v of ips) await redis.del(`cardshow:t:notify:h:${v}`);
    await redis.quit();
    jest.restoreAllMocks();
    await h.close();
  });

  beforeEach(() => {
    sent = [];
    failMail = false;
    page.clearCache();
  });

  afterEach(async () => {
    await h.prisma.cardShowContact.deleteMany({ where: { email: { contains: RUN } } });
    await h.prisma.cardShowLead.deleteMany({ where: { email: { contains: RUN } } });
  });

  it('sin `kind` (front viejo) ⇒ attendee: 202, lead visitor y contacto con kind attendee; 0 correos', async () => {
    const r = await notify(em('a1'));
    expect(r.status).toBe(202);
    expect(r.body).toEqual({ ok: true });
    expect(await h.prisma.cardShowLead.count({ where: { email: em('a1') } })).toBe(1);
    expect(await contactOf(em('a1'))).toMatchObject({ kind: 'attendee', isMerchant: false, isSponsor: false });
    expect(await mails(em('a1'))).toHaveLength(0);
  });

  it('CSR-22: attendee acepta `adult` (con o sin él) y lo ignora; `adult` nunca llega a la BD', async () => {
    expect((await notify(em('ad1'), { adult: true })).status).toBe(202);
    expect((await notify(em('ad2'))).status).toBe(202);
    expect((await notify(em('ad3'), { adult: false })).status).toBe(202);
    await notify(em('ad4'), VALID_VENDOR);
    const rows = await h.prisma.cardShowContact.findMany({ where: { email: { in: [em('ad1'), em('ad2'), em('ad3'), em('ad4')] } } });
    expect(rows).toHaveLength(4);
    expect(JSON.stringify(rows)).not.toMatch(/adult/i);
    expect(JSON.stringify(await h.prisma.cardShowLead.findMany({ where: { email: { contains: RUN } } }))).not.toMatch(/adult/i);
  });

  it('vendor válido: contacto con sus campos, flag, origen con kind y versión 0.8, sin lead; encola 2 correos y se envían', async () => {
    const r = await notify(em('v1'), VALID_VENDOR);
    expect(r.status).toBe(202);
    expect(r.body).toEqual({ ok: true });
    const c = await contactOf(em('v1'));
    expect(c).toMatchObject({ kind: 'vendor', isMerchant: true, isSponsor: false, firstName: 'Ana', lastName: 'Lopez', phone: '5512345678', brand: 'Cartas Ana', vendorGame: 'pokemon' });
    expect(c?.consentOrigins).toEqual([expect.objectContaining({ source: 'notify_next', kind: 'vendor', privacyVersion: DEFAULT_PRIVACY_VERSION })]);
    expect(DEFAULT_PRIVACY_VERSION).toBe('0.8-provisional-2026-12-09');
    expect(await h.prisma.cardShowLead.count({ where: { email: em('v1') } })).toBe(0);
    expect((await mails(em('v1'))).map((m) => `${m.kind}:${m.mailType}:${m.status}`)).toEqual(['vendor:confirm:queued', 'vendor:internal:queued']);
    process.env.CARD_SHOW_INTERNAL_RECIPIENTS = 'jsainz@tcghunt.mx, cardshow@jakomi.mx'; // aunque el entorno lo pusiera, Jakomi no recibe PII
    const out = await signup.processQueue().finally(() => delete process.env.CARD_SHOW_INTERNAL_RECIPIENTS);
    expect(out.sent).toBeGreaterThanOrEqual(2);
    const internal = sent.find((m) => m.subject.includes('VENDEDOR'));
    expect(internal).toBeDefined();
    expect(internal?.text).toContain('Ana Lopez');
    expect(internal?.text).toContain('5512345678');
    expect(internal?.text).toContain(em('v1'));
    expect(internal?.text).toContain('Cartas Ana');
    expect(internal?.text).toContain('Pokémon');
    // Nunca Jakomi en To/CC/BCC.
    const rcpt = [internal?.to, ...(internal?.cc ?? []), ...((internal as { bcc?: string[] }).bcc ?? [])].join(',');
    expect(rcpt).not.toMatch(/jakomi/i);
    const conf = sent.find((m) => m.to === em('v1'));
    expect(conf).toBeDefined();
    expect(`${conf?.subject}${conf?.html}${conf?.text}`).not.toMatch(/jakomi|\$|mesa/i);
    expect(conf?.headers?.['List-Unsubscribe']).toMatch(/notices\/unsubscribe\?t=/);
    expect(conf?.text).toMatch(/avisos\/baja\?t=/);
    expect((await mails(em('v1'))).every((m) => m.status === 'sent')).toBe(true);
    // Segunda corrida y reenvío del formulario: 0 correos más (idempotente por contacto+tipo).
    sent = [];
    expect((await notify(em('v1'), VALID_VENDOR)).status).toBe(202);
    await signup.processQueue();
    expect(sent.filter((m) => m.to === em('v1') || m.subject.includes('VENDEDOR'))).toHaveLength(0);
    expect(await mails(em('v1'))).toHaveLength(2);
  });

  it('validación estricta por tipo (400 {field}): falta uno de su tipo, sobra uno de otro, celular o juego inválidos, kind desconocido', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ ...VALID_VENDOR, phone: undefined }, 'phone'],
      [{ ...VALID_VENDOR, brand: undefined }, 'brand'],
      [{ ...VALID_VENDOR, lastName: undefined }, 'lastName'],
      [{ ...VALID_VENDOR, firstName: undefined }, 'firstName'],
      [{ ...VALID_VENDOR, phone: '123' }, 'phone'],
      [{ ...VALID_VENDOR, vendorGame: 'yugioh' }, 'vendorGame'],
      [{ ...VALID_SPONSOR, vendorGame: 'pokemon' }, 'vendorGame'],
      [{ kind: 'attendee', brand: 'x' }, 'brand'],
      [{ brand: 'x' }, 'brand'], // sin kind ⇒ attendee: el campo de otro tipo se rechaza
      [{ kind: 'admin' }, 'kind'],
      [{ ...VALID_VENDOR, adult: undefined }, 'adult'],
      [{ ...VALID_VENDOR, adult: false }, 'adult'],
      [{ ...VALID_SPONSOR, adult: undefined }, 'adult'],
    ];
    for (const [body, field] of cases) {
      const r = await notify(em('bad'), body);
      expect(r.status).toBe(400);
      expect(r.body?.error?.details?.field ?? r.body?.details?.field).toBe(field);
    }
    expect(await contactOf(em('bad'))).toBeNull();
    expect(await h.prisma.cardShowLead.count({ where: { email: em('bad') } })).toBe(0);
  });

  it('el tipo solo sube: vendor→sponsor suma la bandera y sus correos; sponsor→vendor NO baja; reenvíos no duplican', async () => {
    await notify(em('s1'), VALID_VENDOR);
    await notify(em('s1'), VALID_SPONSOR);
    let c = await contactOf(em('s1'));
    expect(c).toMatchObject({ kind: 'sponsor', isMerchant: true, isSponsor: true });
    expect((await mails(em('s1'))).map((m) => `${m.kind}:${m.mailType}`)).toEqual(['vendor:confirm', 'vendor:internal', 'sponsor:confirm', 'sponsor:internal']);
    await notify(em('s1'), VALID_VENDOR);
    await notify(em('s1'));
    c = await contactOf(em('s1'));
    expect(c?.kind).toBe('sponsor');
    expect(await mails(em('s1'))).toHaveLength(4);
    // Lo ya lleno no se sobrescribe (el segundo envío traía otro celular y otro negocio).
    expect(c).toMatchObject({ phone: '5512345678', brand: 'Cartas Ana', firstName: 'Ana' });
    // attendee→vendor sube.
    await notify(em('s2'));
    expect((await contactOf(em('s2')))?.kind).toBe('attendee');
    await notify(em('s2'), VALID_VENDOR);
    expect(await contactOf(em('s2'))).toMatchObject({ kind: 'vendor', isMerchant: true, phone: '5512345678' });
    const subj = await signup.processQueue();
    expect(subj.sent).toBeGreaterThan(0);
    expect(sent.some((m) => m.subject.includes('VENDEDOR'))).toBe(true);
  });

  it('un contacto viejo SIN tipo no se rompe: conserva sus datos; sin tipo en el panel; sube al enviar y respeta lo borrado en el panel', async () => {
    const hmac = (h.app.get(CardShowNoticesService) as unknown as { mailboxHmac(e: string): string }).mailboxHmac(em('old'));
    await h.prisma.cardShowContact.create({
      data: { firstName: 'Viejo', lastName: null, nameNorm: 'viejo', email: em('old'), mailboxHmac: hmac, phone: '5500000000', isMerchant: true, panelClearedFields: ['brand'], consentOrigins: [{ source: 'lead', type: 'merchant', consentAt: '2026-11-01T00:00:00.000Z', privacyVersion: '0.7-provisional-2026-12-08' }] },
    });
    const list = (await h.api('GET', `/admin/card-show/contacts?q=${em('old')}`, { token: admin })).body;
    expect(list.items[0]).toMatchObject({ kind: null });
    expect((await h.api('GET', `/admin/card-show/contacts?q=${em('old')}&kind=none`, { token: admin })).body.total).toBe(1);
    expect((await h.api('GET', `/admin/card-show/contacts?q=${em('old')}&kind=vendor`, { token: admin })).body.total).toBe(0);
    expect((await h.api('GET', `/admin/card-show/contacts?kind=otro`, { token: admin })).status).toBe(400);
    // Un attendee que reenvía NO borra nada; el viejo queda attendee pero conserva isMerchant y su celular.
    await notify(em('old'));
    expect(await contactOf(em('old'))).toMatchObject({ kind: 'attendee', isMerchant: true, phone: '5500000000' });
    await notify(em('old'), VALID_VENDOR);
    const c = await contactOf(em('old'));
    expect(c).toMatchObject({ kind: 'vendor', phone: '5500000000', brand: null, lastName: 'Lopez', vendorGame: 'pokemon' }); // brand estaba en panelClearedFields
    // Los orígenes 0.7 siguen contando para avisos (CSR-21).
    expect(noticePrivacyVersions({ get: () => undefined })).toEqual(expect.arrayContaining(['0.7-provisional-2026-12-08', '0.8-provisional-2026-12-09']));
  });

  const withBaja = async (name: string): Promise<void> => {
    const hmac = (h.app.get(CardShowNoticesService) as unknown as { mailboxHmac(e: string): string }).mailboxHmac(em(name));
    await h.prisma.cardShowContact.create({ data: { firstName: 'Baja', nameNorm: 'baja', email: em(name), mailboxHmac: hmac, noticesUnsubscribedAt: new Date('2026-11-01T00:00:00Z'), noticesUnsubscribedBy: 'self' } });
  };

  it('I-2: baja+attendee ⇒ 202 sin cambios ni correos; baja+vendor y baja+sponsor SE GUARDAN, avisan al dueño UNA vez, sin confirmación y conservan la baja', async () => {
    await withBaja('bajaA');
    expect((await notify(em('bajaA'))).status).toBe(202);
    expect(await contactOf(em('bajaA'))).toMatchObject({ kind: null, phone: null, isMerchant: false });
    expect(await mails(em('bajaA'))).toHaveLength(0);
    for (const [n, body, kind, flag] of [['bajaV', VALID_VENDOR, 'vendor', 'isMerchant'], ['bajaS', VALID_SPONSOR, 'sponsor', 'isSponsor']] as const) {
      await withBaja(n);
      expect((await notify(em(n), body)).status).toBe(202);
      const c = await contactOf(em(n));
      expect(c).toMatchObject({ kind, [flag]: true, phone: expect.any(String) });
      expect(c?.noticesUnsubscribedAt?.toISOString()).toBe('2026-11-01T00:00:00.000Z');
      expect((await mails(em(n))).map((m) => `${m.mailType}`)).toEqual(['internal']);
      await notify(em(n), body); // repetición: no duplica
      expect(await mails(em(n))).toHaveLength(1);
    }
    sent = [];
    await signup.processQueue();
    expect(sent.some((m) => m.to === em('bajaV') || m.to === em('bajaS'))).toBe(false);
    expect(sent.filter((m) => m.subject.includes('VENDEDOR') || m.subject.includes('PATROCINADOR'))).toHaveLength(2);
  });

  it('M-6: patrocinador que pide mesa conserva kind=sponsor, marca isMerchant y avisa «VENDEDOR (ya patrocinador)»; repetición idéntica no guarda ni avisa', async () => {
    await notify(em('sv'), VALID_SPONSOR);
    expect((await contactOf(em('sv')))?.isMerchant).toBe(false);
    await notify(em('sv'), VALID_VENDOR);
    expect(await contactOf(em('sv'))).toMatchObject({ kind: 'sponsor', isSponsor: true, isMerchant: true });
    expect((await mails(em('sv'))).map((m) => `${m.kind}:${m.mailType}`)).toEqual(['vendor:confirm', 'vendor:internal', 'sponsor:confirm', 'sponsor:internal']);
    sent = [];
    await signup.processQueue();
    expect(sent.some((m) => m.subject.includes('VENDEDOR (ya patrocinador)'))).toBe(true);
    await notify(em('sv'), VALID_VENDOR);
    expect(await mails(em('sv'))).toHaveLength(4);
  });

  it('M-5: el aviso interno descarta «Nombre <x@jakomi.mx>» del To', async () => {
    const cfg = h.app.get(ConfigService);
    const real = cfg.get.bind(cfg);
    const spy = jest.spyOn(cfg, 'get').mockImplementation(((k: string, ...r: unknown[]) => (k === ENV.INTERNAL_RECIPIENTS ? 'Dueño <dueno@tcghunt.mx>, Jakomi <cardshow@jakomi.mx>' : (real as (...a: unknown[]) => unknown)(k, ...r))) as never);
    try {
      await notify(em('jk'), VALID_VENDOR);
      sent = [];
      await signup.processQueue();
      const m = sent.find((x) => x.subject.includes('VENDEDOR'));
      expect(m).toBeDefined();
      expect(JSON.stringify([m?.to, m?.cc])).not.toMatch(/jakomi/i);
      // §CORREOS-RESUMEN §4: el de vendedor va solo a la otra dirección.
      expect(String(m?.to)).toBe(INTERNAL_NOTICE_CC.join(', '));
      // Patrocinador: la comprobación de siempre (la variable, sin `@jakomi.mx`).
      await notify(em('jks'), VALID_SPONSOR);
      sent = [];
      await signup.processQueue();
      const sp = sent.find((x) => x.subject.includes('PATROCINADOR'));
      expect(sp).toBeDefined();
      expect(JSON.stringify([sp?.to, sp?.cc])).not.toMatch(/jakomi/i);
      expect(String(sp?.to)).toContain('dueno@tcghunt.mx');
    } finally {
      spy.mockRestore();
    }
  });

  it('una baja previa se respeta en la confirmación: una baja antes del envío salta SOLO la confirmación', async () => {
    // Alta normal y baja ANTES de que salga el correo.
    await notify(em('baja2'), VALID_SPONSOR);
    await h.prisma.cardShowContact.updateMany({ where: { email: em('baja2') }, data: { noticesUnsubscribedAt: new Date(), noticesUnsubscribedBy: 'self' } });
    await signup.processQueue();
    expect(sent.some((m) => m.to === em('baja2'))).toBe(false);
    expect(sent.some((m) => m.subject.includes('PATROCINADOR'))).toBe(true); // el aviso interno al dueño sí sale
    expect((await mails(em('baja2'))).map((m) => `${m.mailType}:${m.status}`)).toEqual(['confirm:skipped', 'internal:sent']);
  });

  it('reintento: un fallo del transporte reprograma con espera exponencial y luego envía UNA sola vez', async () => {
    await notify(em('r1'), VALID_VENDOR);
    const t0 = Date.now() + 1000;
    failMail = true;
    const a = await signup.processQueue(t0);
    expect(a.retried).toBeGreaterThanOrEqual(2);
    const rows = await mails(em('r1'));
    expect(rows.every((m) => m.status === 'queued' && m.attempts === 1 && m.nextAttemptAt && m.nextAttemptAt.getTime() >= t0 + SIGNUP_BACKOFF_BASE_MS - 1)).toBe(true);
    failMail = false;
    expect((await signup.processQueue(t0 + 60_000)).sent).toBe(0); // aún no toca (espera)
    const b = await signup.processQueue(t0 + SIGNUP_BACKOFF_BASE_MS + 60_000);
    expect(b.sent).toBeGreaterThanOrEqual(2);
    expect(sent.filter((m) => m.to === em('r1'))).toHaveLength(1);
    expect((await signup.processQueue(t0 + 10 * SIGNUP_BACKOFF_BASE_MS)).sent).toBe(0);
    expect(sent.filter((m) => m.to === em('r1'))).toHaveLength(1);
  });

  it('Contactos: columna y filtro por tipo, combinables; el CSV trae «Tipo» con «Sin tipo» para los viejos', async () => {
    await notify(em('f1'), VALID_VENDOR);
    await notify(em('f2'), VALID_SPONSOR);
    await notify(em('f3'));
    await h.prisma.cardShowContact.create({ data: { firstName: 'Antiguo', nameNorm: 'antiguo', email: em('f4'), mailboxHmac: `mb-${RUN}-f4` } });
    const q = (qs: string) => h.api('GET', `/admin/card-show/contacts?q=${RUN}&${qs}`, { token: admin });
    expect((await q('kind=vendor')).body.items.map((i: { email: string }) => i.email)).toEqual([em('f1')]);
    expect((await q('kind=sponsor')).body.items[0]).toMatchObject({ email: em('f2'), kind: 'sponsor' });
    expect((await q('kind=attendee')).body.items[0]).toMatchObject({ email: em('f3'), kind: 'attendee' });
    expect((await q('kind=none')).body.items[0]).toMatchObject({ email: em('f4'), kind: null });
    expect((await q('kind=vendor&notices=no')).body.total).toBe(0); // combina con los otros filtros
    expect((await q('')).body.total).toBe(4);
    const csv = await h.api('GET', `/admin/card-show/contacts/export.csv?purpose=other&purposeNote=prueba&q=${RUN}&kind=none`, { token: admin });
    expect(csv.status).toBe(200);
    const text = typeof csv.body === 'string' ? csv.body : (csv.text ?? '');
    expect(text).toContain('kind');
    expect(text).toContain('Sin tipo');
    expect(text).not.toContain('Patrocinador');
  });

  it('interruptor cardShowJakomiCollab: default ON; apagado ⇒ brand.jakomi=false en /page y /header sin despliegue; solo super_admin', async () => {
    const both = async () => [(await h.api('GET', '/card-show/page')).body.brand, (await h.api('GET', '/card-show/header')).body.brand];
    expect(await both()).toEqual([{ jakomi: true }, { jakomi: true }]);
    const op = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    expect((await h.api('PUT', '/admin/settings', { token: op, json: { cardShowJakomiCollab: false } })).status).toBe(403);
    const off = await h.api('PUT', '/admin/settings', { token: admin, json: { cardShowJakomiCollab: false } });
    expect(off.status).toBe(200);
    page.clearCache();
    expect(await both()).toEqual([{ jakomi: false }, { jakomi: false }]);
    expect((await h.api('PUT', '/admin/settings', { token: admin, json: { cardShowJakomiCollab: 'no' } })).status).toBe(422);
    await h.api('PUT', '/admin/settings', { token: admin, json: { cardShowJakomiCollab: true } });
    page.clearCache();
    expect(await both()).toEqual([{ jakomi: true }, { jakomi: true }]);
  });
});
