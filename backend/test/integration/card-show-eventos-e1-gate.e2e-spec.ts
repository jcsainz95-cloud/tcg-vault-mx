/**
 * card-show-eventos-e1-gate.e2e-spec.ts — cierre del gate de la entrega 1 (qa + seguridad-lead): identidad estable del contacto ante
 * ediciones de correo, el panel gana a la sincronía (CSE-S3), NUL ⇒ 400 (CSE-S4), CSV enmascarado, auditoría sin texto libre,
 * origen del consentimiento (CSE-S1) y el evento legado nunca recibe avisos de anuncio (CSE-S2). Postgres y Redis REALES, por HTTP.
 */
import { randomBytes } from 'crypto';
import IORedis from 'ioredis';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { CardShowContactsSyncService } from '../../src/modules/card-show/eventos/card-show-contacts-sync.service';

jest.setTimeout(30_000);

const RUN = `cseg${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
const BASE = '/admin/card-show';

describe('Card Show E1 — cierre de gate', () => {
  let h: E2EHarness;
  let admin: string;
  let adminId: string;
  let redis: IORedis;
  const mailboxes: string[] = [];
  const eventIds: string[] = [];
  const api = (method: 'GET' | 'POST' | 'PATCH', path: string, json?: unknown) => h.api(method, `${BASE}${path}`, { token: admin, ...(json !== undefined ? { json } : {}) });
  const mbox = (): string => {
    const m = `${RUN}-mb-${mailboxes.length}`;
    mailboxes.push(m);
    return m;
  };
  const lead = (mailboxHmac: string, over: Record<string, unknown> = {}) => ({
    type: 'merchant' as const,
    name: `Tienda ${RUN}`,
    phone: '5511112222',
    email: `${RUN}-${randomBytes(3).toString('hex')}@cseg.local`,
    mailboxHmac,
    consentAt: new Date('2026-11-01T10:00:00Z'),
    privacyVersion: 'cseg-v1',
    source: 'cta_hero' as const,
    status: 'new' as const,
    confirmedAt: new Date('2026-11-02T00:00:00Z'),
    createdAt: new Date('2026-11-03T12:00:00Z'),
    ...over,
  });

  beforeAll(async () => {
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
    redis = new IORedis(process.env.REDIS_URL as string);
    await redis.del(`cardshow:t:contacts-export:h:${adminId}`);
  }, 180_000);

  afterAll(async () => {
    if (!h) return;
    const p = h.prisma;
    await p.cardShowContactNote.deleteMany({ where: { contact: { OR: [{ firstName: { contains: RUN } }, { mailboxHmac: { in: mailboxes } }] } } });
    await p.cardShowNoticeSend.deleteMany({ where: { eventId: { in: eventIds } } });
    await p.cardShowEvent.deleteMany({ where: { id: { in: eventIds } } });
    await p.cardShowContact.deleteMany({ where: { OR: [{ firstName: { contains: RUN } }, { mailboxHmac: { in: mailboxes } }, { mailboxAliases: { hasSome: mailboxes } }] } });
    await p.cardShowLead.deleteMany({ where: { mailboxHmac: { in: mailboxes } } });
    await p.cardShowPlayerSignup.deleteMany({ where: { mailboxHmac: { in: mailboxes } } });
    await redis.del(`cardshow:t:contacts-export:h:${adminId}`);
    await redis.quit();
    await h.close();
  });

  it('QA-1 — editar el correo de un contacto sincronizado y darlo de baja: la sincronía NO recrea un duplicado ni deshace la baja', async () => {
    const sync = h.app.get(CardShowContactsSyncService);
    const m = mbox();
    await h.prisma.cardShowLead.create({ data: lead(m) });
    await sync.run();
    const c = await h.prisma.cardShowContact.findUniqueOrThrow({ where: { mailboxHmac: m } });
    expect((await api('POST', `/contacts/${c.id}/unsubscribe`)).status).toBe(200);
    const newEmail = `${RUN}-nuevo@cseg.local`;
    expect((await api('PATCH', `/contacts/${c.id}`, { email: newEmail })).status).toBe(200);
    for (let i = 0; i < 3; i++) await sync.run();
    const all = await h.prisma.cardShowContact.findMany({ where: { OR: [{ firstName: { contains: RUN } }, { mailboxHmac: m }] } });
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id: c.id, email: newEmail });
    expect(all[0].noticesUnsubscribedAt).not.toBeNull();
    expect(all[0].mailboxAliases).toEqual([m]);
    // el historial sigue viendo la fila fuente del buzón anterior
    const d = (await api('GET', `/contacts/${c.id}`)).body as { events: { legacy: unknown[] }[]; interestedInNext: unknown[] };
    expect(d.events.reduce((n, e) => n + e.legacy.length, 0) + d.interestedInNext.length).toBe(1);
  });

  it('S3 — lo que el panel borra (teléfono, marca, bandera) sobrevive a la sincronía; si se vuelve a llenar, se desmarca', async () => {
    const sync = h.app.get(CardShowContactsSyncService);
    const m = mbox();
    await h.prisma.cardShowLead.create({ data: lead(m, { name: `Marca ${RUN}` }) });
    await sync.run();
    const c = await h.prisma.cardShowContact.findUniqueOrThrow({ where: { mailboxHmac: m } });
    expect(c).toMatchObject({ phone: '5511112222', brand: `Marca ${RUN}`, isMerchant: true });
    expect((await api('PATCH', `/contacts/${c.id}`, { phone: null, brand: null, isMerchant: false, isSponsor: true })).status).toBe(200);
    await sync.run();
    await sync.run();
    expect(await h.prisma.cardShowContact.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ phone: null, brand: null, isMerchant: false, isSponsor: true });
    expect((await api('PATCH', `/contacts/${c.id}`, { phone: '5599990000' })).status).toBe(200);
    expect((await h.prisma.cardShowContact.findUniqueOrThrow({ where: { id: c.id } })).panelClearedFields).not.toContain('phone');
  });

  it('S4 — NUL en nombre, marca, nota o nota de finalidad ⇒ 400 (no 500)', async () => {
    expect((await api('POST', '/contacts', { firstName: `A\u0000${RUN}`, isMerchant: true })).status).toBe(400);
    const ok = await api('POST', '/contacts', { firstName: `Nul ${RUN}`, isMerchant: true });
    expect(ok.status).toBe(201);
    const id = (ok.body as { id: string }).id;
    expect((await api('PATCH', `/contacts/${id}`, { brand: 'x\u0000y' })).status).toBe(400);
    const ev = await h.prisma.cardShowEvent.findFirstOrThrow({ where: { isLegacy: true } });
    expect((await api('POST', `/contacts/${id}/notes`, { text: 'hola\u0000', eventId: ev.id })).status).toBe(400);
    expect((await api('POST', `/contacts/${id}/notes`, { text: 'hola', eventId: ev.id })).status).toBe(201);
    expect((await h.api('GET', `${BASE}/contacts/export.csv?purpose=other&purposeNote=a%00b`, { token: admin })).status).toBe(400);
  });

  it('QA-2 — el CSV con otra finalidad enmascara el correo de las bajas; la auditoría guarda solo la longitud de la nota', async () => {
    await redis.del(`cardshow:t:contacts-export:h:${adminId}`);
    const email = `${RUN}-baja-csv@cseg.local`;
    const c = (await api('POST', '/contacts', { firstName: `Baja ${RUN}`, email, isMerchant: true })).body as { id: string };
    await api('POST', `/contacts/${c.id}/unsubscribe`);
    const note = `texto-libre-${RUN}`;
    const r = await h.api('GET', `${BASE}/contacts/export.csv?q=${RUN}&purpose=other&purposeNote=${note}`, { token: admin });
    expect(r.status).toBe(200);
    expect(r.text).not.toContain(email);
    expect(r.text).toContain('***');
    const audit = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'card_show.contacts_export' }, orderBy: { createdAt: 'desc' } });
    expect(audit.after).toMatchObject({ purpose: 'other', purposeNoteLength: note.length });
    expect(JSON.stringify(audit)).not.toContain(note);
  });

  it('S1 — el contacto guarda el origen del consentimiento por fila fuente (fecha y versión del aviso), sin duplicar en corridas repetidas', async () => {
    const sync = h.app.get(CardShowContactsSyncService);
    const m = mbox();
    await h.prisma.cardShowLead.createMany({
      data: [lead(m, { type: 'visitor', name: `Vis ${RUN}`, phone: null }), lead(m, { consentAt: new Date('2026-11-05T10:00:00Z'), privacyVersion: 'cseg-v2' })],
    });
    await h.prisma.cardShowPlayerSignup.create({
      data: { day: 'sat', game: 'shardbugs', playerName: `Jug ${RUN}`, email: `${RUN}-j@cseg.local`, mailboxHmac: m, isMinor: false, consentAt: new Date('2026-11-06T10:00:00Z'), privacyVersion: 'cseg-v3', confirmedAt: new Date(), status: 'confirmed' },
    });
    for (let i = 0; i < 3; i++) await sync.run();
    const c = await h.prisma.cardShowContact.findUniqueOrThrow({ where: { mailboxHmac: m } });
    expect(c.consentOrigins).toEqual([
      { source: 'lead', type: 'visitor', consentAt: '2026-11-01T10:00:00.000Z', privacyVersion: 'cseg-v1' },
      { source: 'lead', type: 'merchant', consentAt: '2026-11-05T10:00:00.000Z', privacyVersion: 'cseg-v2' },
      { source: 'signup', consentAt: '2026-11-06T10:00:00.000Z', privacyVersion: 'cseg-v3' },
    ]);
    expect(await sync.run()).toMatchObject({ created: 0, updated: 0 });
    const manual = (await api('POST', '/contacts', { firstName: `Manual ${RUN}`, isMerchant: true })).body as { id: string };
    expect((await h.prisma.cardShowContact.findUniqueOrThrow({ where: { id: manual.id } })).consentOrigins).toEqual([]);
  });

  it('S2 — la BD rechaza un envío de anuncio al evento legado; a un evento normal sí lo permite', async () => {
    const legacy = await h.prisma.cardShowEvent.findFirstOrThrow({ where: { isLegacy: true } });
    const c = await h.prisma.cardShowContact.create({ data: { firstName: `Sd ${RUN}`, nameNorm: `sd ${RUN}`.toLowerCase() } });
    await expect(h.prisma.cardShowNoticeSend.create({ data: { eventId: legacy.id, contactId: c.id } })).rejects.toThrow(/CS_EVENT_LEGACY/);
    const ev = await h.prisma.cardShowEvent.create({ data: { slug: `${RUN}-ev`, name: `Ev ${RUN}`, shortName: `E ${RUN}`.slice(0, 40), venueName: 'Sede' } });
    eventIds.push(ev.id);
    await expect(h.prisma.cardShowNoticeSend.create({ data: { eventId: ev.id, contactId: c.id } })).resolves.toBeTruthy();
    await expect(h.prisma.cardShowNoticeSend.updateMany({ where: { eventId: ev.id }, data: { eventId: legacy.id } })).rejects.toThrow(/CS_EVENT_LEGACY/);
  });
});
