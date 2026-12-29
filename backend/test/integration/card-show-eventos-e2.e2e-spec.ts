/**
 * card-show-eventos-e2.e2e-spec.ts — §CARDSHOW-EVENTOS entrega 2 (CSE-2.1 … CSE-2.7, CSE-2.5b/2.5c, CSE-2.14 [B]) contra Postgres y Redis REALES,
 * app Nest completa y reloj INYECTADO (`now`) en los servicios. Propiedad: backend. Contrato: docs/API_CONTRACT_CARDSHOW_EVENTOS(_CRITERIOS).md.
 *
 * Los eventos de las pruebas de etapa viven en 2040 (anunciados «en el futuro» del reloj real ⇒ ningún otro test ni lector los ve). Solo el
 * evento «vigente real» (para las rutas HTTP) se crea con fechas alrededor de hoy y se barre al final de su `describe`.
 */
import * as http from 'http';
import { randomBytes } from 'crypto';
import IORedis from 'ioredis';
import sharp from 'sharp';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { hasNoticeConsent, noticePrivacyVersions } from '../../src/modules/card-show/eventos/notice-consent.util';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { CardShowPageService } from '../../src/modules/card-show/eventos/card-show-page.service';
import { CardShowNoticesService, NOTICE_BACKOFF_BASE_MS } from '../../src/modules/card-show/eventos/card-show-notices.service';
import { CardShowNoticeTokenService } from '../../src/modules/card-show/eventos/card-show-notice-token.service';
import { CardShowContactsSyncService } from '../../src/modules/card-show/eventos/card-show-contacts-sync.service';
import { DEFAULT_PRIVACY_VERSION } from '../../src/modules/card-show/privacy-version';
import { CardShowTokensService } from '../../src/modules/card-show/card-show-tokens.service';

jest.setTimeout(60_000);

const RUN = `cse2${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
const BASE = '/admin/card-show';
const VER = `ver-${RUN}`;
const T = (s: string): number => Date.parse(s);
// Evento de pruebas de etapa: días 2040-06-10 y 2040-06-11 (10:00-20:00 CDMX, UTC-6).
const ANNOUNCE = T('2040-05-01T00:00:00Z');
const START = T('2040-06-10T16:00:00Z');
const END = T('2040-06-12T02:00:00Z');
const SALES_OPEN = T('2040-05-15T00:00:00Z');
const SALES_CLOSE = T('2040-06-10T12:00:00Z');
const DAYMS = 24 * 3_600_000;

describe('§CARDSHOW-EVENTOS entrega 2 — backend (CSE-2.x [B])', () => {
  let h: E2EHarness;
  let admin: string;
  let adminId: string;
  let operator: string;
  let customer: string;
  let redis: IORedis;
  let page: CardShowPageService;
  let notices: CardShowNoticesService;
  let sent: MailMessage[] = [];
  const eventIds: string[] = [];
  const contactIds: string[] = [];
  const emails: string[] = [];
  const ips: string[] = [];
  let ipSeq = 0;
  const ip = (): string => {
    const v = `198.18.${(Date.now() >> 4) % 200}.${(++ipSeq % 250) + 1}`;
    ips.push(v);
    return v;
  };
  const api = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, json?: unknown, token: string = admin) =>
    h.api(method, `${BASE}${path}`, { token, ...(json !== undefined ? { json } : {}) });
  const dayStr = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

  /** Evento creado por BD (se salta la regla de cruce: las pruebas fijan su propio reloj). */
  const mkEvent = async (over: Record<string, unknown> = {}, days: { date: string; opensAt: string; closesAt: string }[] = [{ date: '2040-06-10', opensAt: '10:00', closesAt: '20:00' }, { date: '2040-06-11', opensAt: '10:00', closesAt: '20:00' }]) => {
    const slug = `${RUN}-${eventIds.length}`;
    const ev = await h.prisma.cardShowEvent.create({
      data: {
        slug,
        name: `Evento ${RUN}`,
        shortName: `E ${RUN}`,
        venueName: 'Sede de prueba',
        venueArea: 'Col. Prueba',
        entryPriceCents: 25000,
        announceAt: new Date(ANNOUNCE),
        salesOpenAt: new Date(SALES_OPEN),
        salesCloseAt: new Date(SALES_CLOSE),
        days: { create: days.map((d) => ({ date: new Date(`${d.date}T00:00:00Z`), opensAt: d.opensAt, closesAt: d.closesAt })) },
        ...over,
      },
    });
    eventIds.push(ev.id);
    return ev;
  };
  const mkContact = async (over: Record<string, unknown> = {}) => {
    const email = `${RUN}-${randomBytes(3).toString('hex')}@cse2.local`;
    emails.push(email);
    const c = await h.prisma.cardShowContact.create({
      data: {
        firstName: `Cont ${RUN}`,
        nameNorm: `cont ${RUN}`.toLowerCase(),
        email,
        mailboxHmac: `mb-${RUN}-${contactIds.length}`,
        consentOrigins: [{ source: 'lead', type: 'visitor', consentAt: '2026-11-01T00:00:00.000Z', privacyVersion: VER }],
        ...over,
      },
    });
    contactIds.push(c.id);
    return c;
  };
  const mailTo = (email: string) => sent.filter((m) => m.to === email);

  beforeAll(async () => {
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    customer = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
    page = h.app.get(CardShowPageService);
    notices = h.app.get(CardShowNoticesService);
    redis = new IORedis(process.env.REDIS_URL as string);
    await redis.del(`cardshow:t:contacts-export:h:${adminId}`);
    const port = h.app.get<MailPort>(MAIL_PORT);
    jest.spyOn(port, 'send').mockImplementation(async (msg: MailMessage) => {
      sent.push(msg);
      return {};
    });
    delete process.env.CS_NOTICE_PRIVACY_VERSIONS;
    delete process.env.CS_SALES_ENABLED;
  }, 180_000);

  afterAll(async () => {
    if (!h) return;
    const p = h.prisma;
    delete process.env.CS_NOTICE_PRIVACY_VERSIONS;
    delete process.env.CS_SALES_ENABLED;
    await p.cardShowNoticeSend.deleteMany({ where: { OR: [{ eventId: { in: eventIds } }, { contactId: { in: contactIds } }] } });
    await p.cardShowImage.deleteMany({ where: { eventId: { in: eventIds } } });
    await p.cardShowEvent.deleteMany({ where: { id: { in: eventIds } } });
    await p.cardShowTable.deleteMany({ where: { contactId: { in: contactIds } } });
    await p.cardShowSponsorship.deleteMany({ where: { contactId: { in: contactIds } } });
    await p.cardShowContact.deleteMany({ where: { OR: [{ id: { in: contactIds } }, { firstName: { contains: RUN } }, { email: { contains: RUN } }] } });
    await p.cardShowLead.deleteMany({ where: { email: { contains: RUN } } });
    await p.auditLog.deleteMany({ where: { action: { in: ['card_show.page_published', 'card_show.hero_image_set', 'card_show.sponsorship_logo_set'] }, entityId: { in: eventIds } } });
    for (const v of ips) await redis.del(`cardshow:t:notify:h:${v}`);
    await redis.del(`cardshow:t:contacts-export:h:${adminId}`);
    await redis.quit();
    jest.restoreAllMocks();
    await h.close();
  });

  beforeEach(() => {
    sent = [];
    page.clearCache();
  });

  /** Cada prueba deja la BD como la encontró: los eventos de 2040 se solapan entre sí y las colas de avisos no deben mezclarse. */
  afterEach(async () => {
    const p = h.prisma;
    await p.cardShowNoticeSend.deleteMany({ where: { OR: [{ eventId: { in: eventIds } }, { contactId: { in: contactIds } }] } });
    await p.cardShowImage.deleteMany({ where: { eventId: { in: eventIds } } });
    await p.cardShowTable.deleteMany({ where: { eventId: { in: eventIds } } });
    await p.cardShowSponsorship.deleteMany({ where: { eventId: { in: eventIds } } });
    await p.cardShowExpense.deleteMany({ where: { eventId: { in: eventIds } } });
    await p.cardShowEvent.deleteMany({ where: { id: { in: eventIds } } });
    await p.cardShowContact.deleteMany({ where: { OR: [{ id: { in: contactIds } }, { email: { contains: RUN } }] } }); // CSR-5: «Avísame» ya crea el contacto al instante
    await p.cardShowLead.deleteMany({ where: { email: { contains: RUN } } });
    eventIds.length = 0;
    contactIds.length = 0;
    delete process.env.CS_NOTICE_PRIVACY_VERSIONS;
    delete process.env.CS_SALES_ENABLED;
  });

  const realHmac = (email: string): string => (notices as unknown as { mailboxHmac(e: string): string }).mailboxHmac(email);

  // ─────────────────────────── permisos de las rutas nuevas del panel ───────────────────────────
  describe('permisos', () => {
    it('rutas de página e imágenes: sin sesión 401; operador y cliente 403', async () => {
      const ev = await mkEvent();
      const routes: [string, string, unknown][] = [
        ['GET', `/events/${ev.id}/page`, null],
        ['PUT', `/events/${ev.id}/page`, { sections: [] }],
        ['POST', `/events/${ev.id}/page/publish`, {}],
        ['GET', `/events/${ev.id}/page/preview?as=live`, null],
        ['POST', `/events/${ev.id}/hero-image`, {}],
        ['POST', `/events/${ev.id}/sponsorships/x/logo`, {}],
        ['GET', `/images/${'a'.repeat(32)}`, null],
      ];
      for (const [method, path, body] of routes) {
        const call = (token?: string) => h.api(method, `${BASE}${path}`, { ...(token ? { token } : {}), ...(body !== null ? { json: body } : {}) });
        expect((await call()).status).toBe(401);
        for (const t of [operator, customer]) expect((await call(t)).status).toBe(403);
      }
    });
  });

  // ─────────────────────────── CSE-2.1 etapas con reloj inyectado ───────────────────────────
  describe('CSE-2.1 — GET /card-show/page en cada borde', () => {
    it('before → on_sale → live → after → before; headerTab; evento sin anunciar o cancelado nunca viaja', async () => {
      const ev = await mkEvent();
      const at = (ms: number) => page.publicPage(ms);
      let r = await at(ANNOUNCE - 1);
      expect(r).toMatchObject({ stage: 'before', headerTab: false, event: null, sections: [], notifyOpen: true, recap: null });
      r = await at(ANNOUNCE);
      expect(r).toMatchObject({ stage: 'on_sale', headerTab: true, notifyOpen: false });
      expect((r.event as { slug: string }).slug).toBe(ev.slug);
      expect((await at(START - 1)).stage).toBe('on_sale');
      r = await at(START);
      expect(r).toMatchObject({ stage: 'live', headerTab: true });
      expect((await at(END)).stage).toBe('live');
      r = await at(END + 1);
      expect(r).toMatchObject({ stage: 'after', headerTab: false, event: null, notifyOpen: true });
      expect(r.recap).toMatchObject({ name: ev.name, dates: ['2040-06-10', '2040-06-11'], attendees: 0, tournaments: 0, tables: 0, winners: [] });
      expect((await at(END + 30 * DAYMS)).stage).toBe('after');
      expect((await at(END + 30 * DAYMS + 1)).stage).toBe('before');

      // Cancelado: nunca viaja, en ningún borde.
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { cancelledAt: new Date(ANNOUNCE + DAYMS) } });
      for (const ms of [ANNOUNCE, START, END + 1]) expect(await at(ms)).toMatchObject({ stage: 'before', headerTab: false, event: null, recap: null });
      // Sin anunciar (borrador) y legado: tampoco.
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { cancelledAt: null, announceAt: null } });
      expect(await at(START)).toMatchObject({ stage: 'before', event: null });
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { announceAt: new Date(ANNOUNCE + 400 * DAYMS) } }); // programado a futuro
      expect(await at(START)).toMatchObject({ stage: 'before', event: null });
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { announceAt: new Date(ANNOUNCE), isLegacy: true } });
      expect(await at(START)).toMatchObject({ stage: 'before', event: null });
      expect(JSON.stringify(await at(START))).not.toContain(ev.slug);
    });

    it('«Venta en línea» apagada ⇒ onSale=false SIEMPRE; encendida: solo dentro de la ventana de venta', async () => {
      const ev = await mkEvent();
      const onSale = async (ms: number) => ((await page.publicPage(ms)).event as { onSale: boolean }).onSale;
      for (const ms of [ANNOUNCE, SALES_OPEN, SALES_CLOSE - 1, START]) expect(await onSale(ms)).toBe(false); // apagado (default)
      const sales = (on: boolean) => h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { onlineSalesEnabled: on } });
      await sales(true);
      try {
        expect(await onSale(SALES_OPEN - 1)).toBe(false);
        expect(await onSale(SALES_OPEN)).toBe(true);
        expect(await onSale(SALES_CLOSE - 1)).toBe(true);
        expect(await onSale(SALES_CLOSE)).toBe(false);
        expect(await onSale(START)).toBe(false);
      } finally {
        await sales(false);
      }
      expect(await onSale(SALES_OPEN)).toBe(false);
    });

    it('left: null sin cupo, exacto si ≤ 10, «available» si más; el cupo cuenta boletos válidos y apartados vigentes', async () => {
      const ev = await mkEvent({ entryCapacity: 30 });
      const day = await h.prisma.cardShowEventDay.findFirstOrThrow({ where: { eventId: ev.id }, orderBy: { date: 'asc' } });
      await h.prisma.cardShowTournament.createMany({
        data: [
          { eventId: ev.id, dayId: day.id, game: 'pokemon', name: 'Sin cupo', startsAt: '11:00', priceCents: 20000, sortOrder: 1 },
          { eventId: ev.id, dayId: day.id, game: 'pokemon', name: 'Cupo 8', startsAt: '12:00', priceCents: 20000, capacity: 8, sortOrder: 2 },
          { eventId: ev.id, dayId: day.id, game: 'pokemon', name: 'Cupo 40', startsAt: '13:00', priceCents: 20000, capacity: 40, sortOrder: 3 },
          { eventId: ev.id, dayId: day.id, game: 'lorcana', name: 'Inactivo', startsAt: '14:00', priceCents: 20000, active: false, sortOrder: 4 },
        ],
      });
      const r = await page.publicPage(ANNOUNCE + DAYMS);
      const e = r.event as { entry: { left: unknown; priceCents: number }; tournaments: { name: string; left: unknown; priceCents: number; minorsPolicy: string }[] };
      expect(e.entry).toMatchObject({ left: 'available', priceCents: 25000 });
      expect(e.tournaments.map((t) => [t.name, t.left])).toEqual([['Sin cupo', null], ['Cupo 8', 8], ['Cupo 40', 'available']]);
      expect(e.tournaments.every((t) => Number.isInteger(t.priceCents) && t.minorsPolicy)).toBe(true);
    });

    it('HTTP: GET /card-show/page es público, con Cache-Control 60 s, y la caché sirve el mismo objeto', async () => {
      const r = await h.api('GET', '/card-show/page');
      expect(r.status).toBe(200);
      expect(r.headers['cache-control']).toBe('public, max-age=60, s-maxage=60');
      const hd = await h.api('GET', '/card-show/header');
      expect(hd.status).toBe(200);
      expect(hd.headers['cache-control']).toBe('public, max-age=60, s-maxage=60');
      expect(hd.body).toEqual({ headerTab: r.body.headerTab, brand: { jakomi: true } }); // CSR-15/19: la marca viaja en /header y /page (default ON)
      expect(r.body).toEqual(expect.objectContaining({ stage: expect.any(String), headerTab: expect.any(Boolean), contact: { whatsapp: null, email: 'contacto@tcghunt.mx' }, notifyOpen: expect.any(Boolean) }));
      page.clearCache();
      const a = await page.publicPage();
      expect(await page.publicPage()).toBe(a);
    });
  });

  // ─────────────────────────── CSE-2.2 constructor ───────────────────────────
  describe('CSE-2.2 — página: validación, borrador vs publicada, vista previa', () => {
    it('id desconocido, repetido, texto donde no toca o propiedad extra ⇒ 400 con field; legado ⇒ 409', async () => {
      const ev = await mkEvent();
      const put = (b: unknown) => api('PUT', `/events/${ev.id}/page`, b);
      for (const body of [
        { sections: [{ id: 'nope', visible: true }] },
        { sections: [{ id: 'hero', visible: true }, { id: 'hero', visible: false }] },
        { sections: [{ id: 'faq', visible: true, texts: { title: 'x' } }] },
        { sections: [{ id: 'hero', visible: true, texts: { title: 'x'.repeat(500) } }] },
        { sections: [{ id: 'hero', visible: true, texts: { title: 'a\u0000b' } }] },
        { sections: [], extra: 1 },
        { nada: true },
        { sections: [{ id: 'hero', visible: true }], recap: { winners: [{ tournamentId: 'ajeno', place: 1, name: 'A' }] } },
      ]) {
        const r = await put(body);
        expect(r.status).toBe(400);
        expect(r.body.error?.code ?? r.body.code).toBe('VALIDATION_ERROR');
      }
      const legacy = await h.prisma.cardShowEvent.findFirstOrThrow({ where: { isLegacy: true } });
      const lr = await api('PUT', `/events/${legacy.id}/page`, { sections: [] });
      expect(lr.status).toBe(409);
      expect(JSON.stringify(lr.body)).toContain('CS_EVENT_LEGACY');
      expect((await api('POST', `/events/${legacy.id}/page/publish`, {})).status).toBe(409);
      expect((await api('GET', `/events/${ev.id}/page/preview?as=otra`)).status).toBe(400);
      expect((await api('GET', `/events/${ev.id}/page/preview`)).status).toBe(400);
      expect((await api('PUT', `/events/00000000-0000-4000-8000-000000000000/page`, { sections: [] })).status).toBe(404);
    });

    it('el borrador no se ve público hasta publicar; la vista previa sí; reordenar y ocultar', async () => {
      const ev = await mkEvent();
      const draft = {
        sections: [
          { id: 'when', visible: true, texts: { howToArrive: ['Metro Mixcoac'] } },
          { id: 'hero', visible: true, texts: { eyebrow: 'Próximo', title: `Título-${RUN}`, titleAccent: 'Acento', lede: 'Texto <b>plano</b>' } },
          { id: 'faq', visible: false },
        ],
        recap: null,
      };
      const g0 = await api('GET', `/events/${ev.id}/page`);
      expect(g0.body.sections).toHaveLength(7); // sin borrador: valores por omisión
      expect(g0.body.hasUnpublishedChanges).toBe(true);
      const p = await api('PUT', `/events/${ev.id}/page`, draft);
      expect(p.status).toBe(200);
      expect(p.body.sections.map((s: { id: string }) => s.id)).toEqual(['when', 'hero', 'faq']);
      expect(p.body.publishedAt).toBeNull();

      const during = page.publicPage;
      let r = await during.call(page, ANNOUNCE + DAYMS);
      expect(JSON.stringify(r)).not.toContain(`Título-${RUN}`); // borrador ⇒ no público
      const pv = (await api('GET', `/events/${ev.id}/page/preview?as=live`)).body;
      expect(pv.stage).toBe('live');
      expect(pv.event.slug).toBe(ev.slug);
      expect(JSON.stringify(pv)).toContain(`Título-${RUN}`);
      expect(pv.sections.map((s: { id: string }) => s.id)).toEqual(['when', 'hero']); // «faq» oculta
      expect((await api('GET', `/events/${ev.id}/page/preview?as=before`)).body).toMatchObject({ stage: 'before', event: null, notifyOpen: true });

      const pub = await api('POST', `/events/${ev.id}/page/publish`, {});
      expect(pub.status).toBe(200);
      expect(pub.body).toMatchObject({ hasUnpublishedChanges: false });
      expect(pub.body.publishedAt).toEqual(expect.any(String));
      r = await page.publicPage(ANNOUNCE + DAYMS);
      expect(r.sections.map((s) => s.id)).toEqual(['when', 'hero']);
      expect(JSON.stringify(r)).toContain(`Título-${RUN}`);

      // Editar de nuevo = cambios sin publicar; lo público no cambia.
      await api('PUT', `/events/${ev.id}/page`, { sections: [{ id: 'hero', visible: true, texts: { title: `Otro-${RUN}` } }] });
      expect((await api('GET', `/events/${ev.id}/page`)).body.hasUnpublishedChanges).toBe(true);
      expect(JSON.stringify(await page.publicPage(ANNOUNCE + DAYMS))).not.toContain(`Otro-${RUN}`);
      expect(await h.prisma.auditLog.count({ where: { action: 'card_show.page_published', entityId: ev.id } })).toBe(1);
    });

    it('ganadores («Así fue»): solo de torneos del evento; viajan en la etapa after tras publicar', async () => {
      const ev = await mkEvent();
      const day = await h.prisma.cardShowEventDay.findFirstOrThrow({ where: { eventId: ev.id } });
      const t = await h.prisma.cardShowTournament.create({ data: { eventId: ev.id, dayId: day.id, game: 'pokemon', name: 'Main', startsAt: '11:00', priceCents: 20000 } });
      await api('PUT', `/events/${ev.id}/page`, { sections: [{ id: 'hero', visible: true }], recap: { winners: [{ tournamentId: t.id, place: 1, name: 'Ana Ganadora' }] } });
      expect(JSON.stringify((await page.publicPage(END + 1)).recap)).not.toContain('Ana Ganadora'); // sin publicar
      await api('POST', `/events/${ev.id}/page/publish`, {});
      const r = (await page.publicPage(END + 1)).recap as { winners: unknown[] };
      expect(r.winners).toEqual([{ tournamentId: t.id, tournamentName: 'Main', place: 1, name: 'Ana Ganadora' }]);
    });
  });

  // ─────────────────────────── CSE-2.3 imágenes ───────────────────────────
  describe('CSE-2.3 — portada y logos', () => {
    const upload = (path: string, file: Buffer | null, filename = 'x.png', ctype = 'image/png', token = admin): Promise<{ status: number; body: any }> =>
      new Promise((resolve, reject) => {
        const boundary = `----b${randomBytes(8).toString('hex')}`;
        const body = file
          ? Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${ctype}\r\n\r\n`), file, Buffer.from(`\r\n--${boundary}--\r\n`)])
          : Buffer.from(`--${boundary}--\r\n`);
        const u = new URL((h as unknown as { baseUrl: string }).baseUrl + `${BASE}${path}`);
        const req = http.request(
          { hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': `multipart/form-data; boundary=${boundary}`, 'content-length': String(body.length) } },
          (res) => {
            let s = '';
            res.on('data', (c) => (s += c));
            res.on('end', () => {
              let b: unknown;
              try {
                b = s ? JSON.parse(s) : undefined;
              } catch {
                b = undefined;
              }
              resolve({ status: res.statusCode ?? 0, body: b });
            });
          },
        );
        req.on('error', reject);
        req.end(body);
      });
    const png = (w = 40, h2 = 20) => sharp({ create: { width: w, height: h2, channels: 3, background: '#223344' } }).png().toBuffer();

    it('SVG, > 2 MB, no-imagen, sin archivo y firma falsa ⇒ 400; PNG válido ⇒ WebP recodificada con nombre generado y sin metadatos', async () => {
      const ev = await mkEvent();
      const url = `/events/${ev.id}/hero-image`;
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
      const fake = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('mentira')]);
      for (const [file, name, ct] of [
        [svg, 'a.svg', 'image/svg+xml'],
        [svg, 'a.png', 'image/png'], // extensión y mimetype mienten
        [Buffer.concat([await png(), Buffer.alloc(2 * 1024 * 1024)]), 'big.png', 'image/png'],
        [Buffer.from('hola mundo'), 'a.txt', 'text/plain'],
        [fake, 'f.png', 'image/png'],
        [null, 'x', 'image/png'],
      ] as [Buffer | null, string, string][]) {
        const r = await upload(url, file, name, ct);
        expect(r.status).toBe(400);
      }
      expect(await h.prisma.cardShowImage.count({ where: { eventId: ev.id } })).toBe(0);

      const jpeg = await sharp({ create: { width: 800, height: 400, channels: 3, background: '#aa0000' } }).jpeg().withMetadata({ exif: { IFD0: { Copyright: 'GPS-SECRETO' } } }).toBuffer();
      const ok = await upload(url, jpeg, '../../etc/passwd.jpg', 'image/jpeg');
      expect(ok.status).toBe(200);
      expect(ok.body.heroImageKey).toMatch(/^[0-9a-f]{32}$/); // nombre generado: el original (con `../`) no cuenta
      const row = await h.prisma.cardShowImage.findUniqueOrThrow({ where: { key: ok.body.heroImageKey } });
      const meta = await sharp(Buffer.from(row.webp)).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.exif).toBeUndefined();
      expect(Buffer.from(row.webp).toString('latin1')).not.toContain('GPS-SECRETO');
      expect((await h.prisma.cardShowEvent.findUniqueOrThrow({ where: { id: ev.id } })).heroImageKey).toBe(ok.body.heroImageKey);
      // Reemplazar borra la anterior (una sola imagen por portada).
      const second = await upload(url, await png(), 'b.png');
      expect(second.status).toBe(200);
      expect(await h.prisma.cardShowImage.count({ where: { eventId: ev.id, kind: 'hero' } })).toBe(1);
      // Evento legado: 409; operador: 403.
      const legacy = await h.prisma.cardShowEvent.findFirstOrThrow({ where: { isLegacy: true } });
      expect((await upload(`/events/${legacy.id}/hero-image`, await png())).status).toBe(409);
      expect((await upload(url, await png(), 'a.png', 'image/png', operator)).status).toBe(403);
    });

    it('logo de patrocinador: solo si el patrocinio es de ese evento; la imagen pública exige evento anunciado (404 si no)', async () => {
      const ev = await mkEvent({ announceAt: new Date(Date.now() + 400 * DAYMS) }); // sin anunciar en tiempo real
      const other = await mkEvent();
      const c = await mkContact();
      const sp = await h.prisma.cardShowSponsorship.create({ data: { eventId: ev.id, contactId: c.id, label: 'Marca', amountCents: 500000 } });
      expect((await upload(`/events/${other.id}/sponsorships/${sp.id}/logo`, await png())).status).toBe(404);
      const r = await upload(`/events/${ev.id}/sponsorships/${sp.id}/logo`, await png());
      expect(r.status).toBe(200);
      const key = r.body.logoKey as string;
      expect(r.body.url).toBe(`/api/v1/card-show/images/${key}`);
      const listed = (await h.api('GET', `${BASE}/events/${ev.id}`, { token: admin })).body.sponsorships.find((x: { id: string }) => x.id === sp.id);
      expect(listed.logoUrl).toBe(`/api/v1/card-show/images/${key}`);
      // Sin sesión y sin anunciar ⇒ 404 (igual que una clave inexistente).
      expect((await h.api('GET', `/card-show/images/${key}`)).status).toBe(404);
      expect((await h.api('GET', `/card-show/images/${'0'.repeat(32)}`)).status).toBe(404);
      expect((await h.api('GET', `/card-show/images/../../x`)).status).toBe(404);
      // Con sesión del panel sí se ve.
      const adminRes = await h.api('GET', `${BASE}/images/${key}`, { token: admin });
      expect(adminRes.status).toBe(200);
      expect(adminRes.headers['content-type']).toContain('image/webp');
      // Anunciado (en tiempo real) ⇒ público.
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { announceAt: new Date(Date.now() - DAYMS) } });
      const pub = await h.api('GET', `/card-show/images/${key}`);
      expect(pub.status).toBe(200);
      expect(pub.headers['content-type']).toContain('image/webp');
      expect(pub.headers['x-content-type-options']).toBe('nosniff');
      // B-4: el front (otro origen) incrusta estas imágenes ⇒ CORP cross-origin (helmet pone same-origin al resto).
      expect(pub.headers['cross-origin-resource-policy']).toBe('cross-origin');
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { announceAt: new Date(Date.now() + 400 * DAYMS) } });
    });
  });

  // ─────────────────────────── CSE-2.4 notify ───────────────────────────
  describe('CSE-2.4 — «Avísame del próximo»', () => {
    const token = (): string => h.app.get(CardShowTokensService).issueFormToken('leads', Date.now() - 10_000);
    const notify = (email: string, over: Record<string, unknown> = {}, from = '203.0.113.7') =>
      h.api('POST', '/card-show/notify', { json: { email, consent: true, formToken: token(), ...over }, headers: { 'x-forwarded-for': from } });

    it('siempre 202; repetido no duplica; 0 correos; deja un lead visitor con source notify_next; honeypot sin fila; 6.ª en 1 h por IP ⇒ 429', async () => {
      const from = ip();
      const mail = (n: string) => `${RUN}-n${n}@cse2.local`;
      const a = await notify(mail('a'), {}, from);
      expect(a.status).toBe(202);
      expect(a.body).toEqual({ ok: true });
      expect((await notify(mail('a'), {}, from)).status).toBe(202); // repetido
      expect((await notify(mail('A'.toLowerCase()), {}, from)).status).toBe(202);
      expect(await h.prisma.cardShowLead.count({ where: { email: mail('a') } })).toBe(1);
      const lead = await h.prisma.cardShowLead.findFirstOrThrow({ where: { email: mail('a') } });
      expect(lead).toMatchObject({ type: 'visitor', source: 'notify_next', raffleOptIn: false, phone: null, privacyVersion: DEFAULT_PRIVACY_VERSION });
      expect(lead.confirmedAt).not.toBeNull();
      expect(sent).toHaveLength(0); // 0 correos al capturar
      // honeypot: 202 sin fila.
      expect((await notify(mail('h'), { website: 'http://spam' }, from)).status).toBe(202);
      expect(await h.prisma.cardShowLead.count({ where: { email: mail('h') } })).toBe(0);
      // 4 llamadas gastadas arriba (a, a, A, h) + 1 más = 5; la 6.ª ⇒ 429.
      expect((await notify(mail('b'), {}, from)).status).toBe(202);
      const sixth = await notify(mail('c'), {}, from);
      expect(sixth.status).toBe(429);
      expect(Number(sixth.headers['retry-after'])).toBeGreaterThanOrEqual(1);
      expect(await h.prisma.cardShowLead.count({ where: { email: mail('c') } })).toBe(0);
      expect(sent).toHaveLength(0);
      // Otra IP no está limitada.
      expect((await notify(mail('d'), {}, ip())).status).toBe(202);
    });

    it('forma inválida ⇒ 400 (consent distinto de true, correo malo, propiedad extra, token malo); el token vencido ⇒ FORM_EXPIRED', async () => {
      const f = ip();
      expect((await notify(`${RUN}-x@cse2.local`, { consent: false }, f)).status).toBe(400);
      expect((await notify('no-es-correo', {}, f)).status).toBe(400);
      expect((await notify(`${RUN}-x@cse2.local`, { extra: 1 }, f)).status).toBe(400);
      expect((await notify(`${RUN}-x@cse2.local`, { formToken: 'basura' }, f)).status).toBe(400);
      // Demasiado rápido para un humano (< 2 s): 202 silencioso y 0 filas.
      const fresh = h.app.get(CardShowTokensService).issueFormToken('leads', Date.now());
      expect((await notify(`${RUN}-rapido@cse2.local`, { formToken: fresh }, f)).status).toBe(202);
      expect(await h.prisma.cardShowLead.count({ where: { email: `${RUN}-rapido@cse2.local` } })).toBe(0);
      const old = h.app.get(CardShowTokensService).issueFormToken('leads', Date.now() - 3 * 3_600_000);
      expect((await notify(`${RUN}-x@cse2.local`, { formToken: old }, f)).status).toBe(400);
      expect(await h.prisma.cardShowLead.count({ where: { email: `${RUN}-x@cse2.local` } })).toBe(0);
    });

    it('quien ya se dio de baja no genera fila nueva (y la respuesta es la misma 202)', async () => {
      const email = `${RUN}-baja@cse2.local`;
      await mkContact({ email, mailboxHmac: realHmac(email), noticesUnsubscribedAt: new Date(), noticesUnsubscribedBy: 'self' });
      const c = { email };
      const r = await notify(c.email as string, {}, ip());
      expect(r.status).toBe(202);
      expect(await h.prisma.cardShowLead.count({ where: { email: c.email as string } })).toBe(0);
    });

    it('B-6: lead o contacto existente que pide el aviso queda con el origen notify_next de la versión vigente, sin duplicar fila; la misma respuesta 202', async () => {
      process.env.CS_NOTICE_PRIVACY_VERSIONS = '';
      const from = ip();
      // (a) lead `visitor` previo con una versión vieja.
      const eLead = `${RUN}-b6lead@cse2.local`;
      await h.prisma.cardShowLead.create({ data: { type: 'visitor', name: 'Previo', email: eLead, mailboxHmac: realHmac(eLead), consentAt: new Date('2026-10-01T00:00:00Z'), privacyVersion: '0.6-vieja', confirmedAt: new Date(), source: 'header', status: 'new' } });
      const r1 = await notify(eLead, {}, from);
      expect(r1.status).toBe(202);
      expect(r1.body).toEqual({ ok: true });
      const leads = await h.prisma.cardShowLead.findMany({ where: { email: eLead } });
      expect(leads).toHaveLength(1);
      expect(leads[0].privacyVersion).toBe(DEFAULT_PRIVACY_VERSION);
      expect(leads[0].consentAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
      // (b) contacto previo (sin lead): recibe el origen notify_next una sola vez aunque lo pida dos veces; no se crean contactos nuevos.
      const eCon = `${RUN}-b6con@cse2.local`;
      const c = await mkContact({ email: eCon, mailboxHmac: realHmac(eCon) });
      const n0 = await h.prisma.cardShowContact.count({ where: { email: eCon } });
      expect((await notify(eCon, {}, from)).status).toBe(202);
      expect((await notify(eCon, {}, from)).status).toBe(202);
      const after = await h.prisma.cardShowContact.findUniqueOrThrow({ where: { id: c.id } });
      const origins = after.consentOrigins as { source: string; privacyVersion: string; consentAt: string }[];
      expect(origins.filter((o) => o.source === 'notify_next' && o.privacyVersion === DEFAULT_PRIVACY_VERSION)).toHaveLength(1);
      expect(await h.prisma.cardShowContact.count({ where: { email: eCon } })).toBe(n0);
      // …y con eso ya cuenta como consentimiento de avisos.
      expect(hasNoticeConsent(after.consentOrigins, noticePrivacyVersions({ get: (k: string) => process.env[k] }))).toBe(true);
      // (c) una baja previa NO se reactiva: ni contacto ni lead, y la respuesta es la misma.
      const eBaja = `${RUN}-b6baja@cse2.local`;
      const cb = await mkContact({ email: eBaja, mailboxHmac: realHmac(eBaja), noticesUnsubscribedAt: new Date('2026-11-01T00:00:00Z'), noticesUnsubscribedBy: 'self' });
      const before = JSON.stringify(cb.consentOrigins);
      const rb = await notify(eBaja, {}, from);
      expect(rb.status).toBe(202);
      expect(rb.body).toEqual({ ok: true });
      const cbAfter = await h.prisma.cardShowContact.findUniqueOrThrow({ where: { id: cb.id } });
      expect(cbAfter.noticesUnsubscribedAt).not.toBeNull();
      expect(JSON.stringify(cbAfter.consentOrigins)).toBe(before);
      const eLeadBaja = `${RUN}-b6lb@cse2.local`;
      await h.prisma.cardShowLead.create({ data: { type: 'visitor', name: 'Baja', email: eLeadBaja, mailboxHmac: realHmac(eLeadBaja), consentAt: new Date('2026-10-01T00:00:00Z'), privacyVersion: '0.6-vieja', confirmedAt: new Date(), unsubscribedAt: new Date(), source: 'header', status: 'new' } });
      expect((await notify(eLeadBaja, {}, from)).status).toBe(202);
      const lb = await h.prisma.cardShowLead.findFirstOrThrow({ where: { email: eLeadBaja } });
      expect(lb.unsubscribedAt).not.toBeNull();
      expect(lb.privacyVersion).toBe('0.6-vieja');
    });
  });

  // ─────────────────────────── CSE-2.5 / 2.5b / 2.5c avisos ───────────────────────────
  describe('CSE-2.5 — correo de anuncio', () => {
    const origin = (privacyVersion: string) => ({ source: 'lead', type: 'visitor', consentAt: '2026-11-01T00:00:00.000Z', privacyVersion });

    it('CSE-S1: sin lista en CS_NOTICE_PRIVACY_VERSIONS, un contacto con versión ajena ⇒ 0 correos y 0 filas; uno grabado con la versión vigente ⇒ 1', async () => {
      const ev = await mkEvent();
      const c = await mkContact(); // privacyVersion = VER (ajena a la vigente)
      const fresh = await mkContact({ consentOrigins: [origin(DEFAULT_PRIVACY_VERSION)] });
      delete process.env.CS_NOTICE_PRIVACY_VERSIONS;
      const r = await notices.run(ANNOUNCE);
      expect(r).toMatchObject({ events: 1, sent: 1 });
      expect(await h.prisma.cardShowNoticeSend.count({ where: { contactId: c.id } })).toBe(0);
      expect(await h.prisma.cardShowNoticeSend.count({ where: { contactId: fresh.id, eventId: ev.id } })).toBe(1);
      expect(sent.map((m) => m.to)).toEqual([fresh.email]);
    });

    it('al cruzar announceAt sale 1 correo por contacto elegible; bajas, sin correo y versiones ajenas ⇒ 0; 2.ª corrida y reinicio a media cola ⇒ 0 duplicados', async () => {
      const ev = await mkEvent();
      const good1 = await mkContact();
      const good2 = await mkContact({ consentOrigins: [origin('otra'), origin(VER)] }); // un origen válido basta
      const unsub = await mkContact({ noticesUnsubscribedAt: new Date(), noticesUnsubscribedBy: 'self' });
      const noMail = await mkContact({ email: null });
      const wrongVer = await mkContact({ consentOrigins: [origin('vieja')] });
      const noOrigin = await mkContact({ consentOrigins: [] });
      const half = await mkContact(); // «ya enviado» por una corrida anterior que murió a media cola
      await h.prisma.cardShowNoticeSend.create({ data: { eventId: ev.id, contactId: half.id, kind: 'announce', status: 'sent', sentAt: new Date() } });
      process.env.CS_NOTICE_PRIVACY_VERSIONS = ` ${VER} `;
      process.env.API_PUBLIC_URL = 'https://api.cse2.test/';
      try {
        // Antes de cruzar announceAt: nada.
        expect(await notices.run(ANNOUNCE - 1)).toMatchObject({ skipped: 'no_events', sent: 0 });
        expect(sent).toHaveLength(0);
        const r = await notices.run(ANNOUNCE);
        expect(r).toMatchObject({ events: 1, sent: 2, dropped: 0 });
        const sentAll = [...sent];
        const recipients = sent.map((m) => m.to).sort();
        expect(recipients).toEqual([good1.email, good2.email].sort());
        for (const c of [unsub, noMail, wrongVer, noOrigin, half]) expect(mailTo(c.email ?? '__none__')).toHaveLength(0);
        for (const m of sent) {
          // B-5: la URL EXACTA es la de la API pública (no la del front) y ese POST da de baja; clave de idempotencia por (evento, contacto).
          const who = m.to === good1.email ? good1 : good2;
          const exact = `https://api.cse2.test/api/v1/card-show/notices/unsubscribe?t=${encodeURIComponent(h.app.get(CardShowNoticeTokenService).issue(who.id))}`;
          expect(m.headers?.['List-Unsubscribe']).toBe(`<${exact}>`);
          expect(m.idempotencyKey).toBe(`card-show-announce:${ev.id}:${who.id}`);
          expect(m.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
          expect(m.text).toMatch(/\/card-show\/avisos\/baja\?t=v1\./);
          expect(m.html).toMatch(/\/card-show\/avisos\/baja\?t=v1\./);
          expect(m.html + m.text).not.toContain('notices/unsubscribe');
          expect(`${m.html}${m.text}${m.subject}`).not.toMatch(/gratis|\bIVA\b|confirma tu correo/i);
        }
        // 2.ª corrida (y «reinicio»): 0 duplicados.
        sent = [];
        expect(await notices.run(ANNOUNCE + 60_000)).toMatchObject({ sent: 0, enqueued: 0 });
        expect(await notices.run(ANNOUNCE + 3_600_000)).toMatchObject({ sent: 0 });
        expect(sent).toHaveLength(0);
        const rows = await h.prisma.cardShowNoticeSend.findMany({ where: { eventId: ev.id }, select: { contactId: true, status: true } });
        expect(rows.filter((x) => x.status === 'sent').map((x) => x.contactId).sort()).toEqual([good1.id, good2.id, half.id].sort());
        expect(rows).toHaveLength(3);
        // B-5: el POST a la URL exacta del correo (ruta de la API) da de baja al contacto.
        const mail1 = sentAll.find((m) => m.to === good1.email) as MailMessage;
        const url = new URL((mail1.headers?.['List-Unsubscribe'] as string).replace(/^<|>$/g, ''));
        expect(url.origin).toBe('https://api.cse2.test');
        expect((await h.api('POST', `${url.pathname.replace(/^\/api\/v1/, '')}${url.search}`)).status).toBe(200);
        expect((await h.prisma.cardShowContact.findUniqueOrThrow({ where: { id: good1.id } })).noticesUnsubscribedAt).not.toBeNull();
        expect((await h.prisma.cardShowContact.findUniqueOrThrow({ where: { id: good2.id } })).noticesUnsubscribedAt).toBeNull();
      } finally {
        delete process.env.API_PUBLIC_URL;
        delete process.env.CS_NOTICE_PRIVACY_VERSIONS;
      }
    });

    it('CSE2-S1: lo capturado por el personal (mostrador, puerta) NO es consentimiento de avisos aunque lleve la versión vigente; notify del propio interesado sí', async () => {
      const ev = await mkEvent();
      const eStaff = `${RUN}-staff@cse2.local`;
      const eNotify = `${RUN}-nfy@cse2.local`;
      const eStaffSignup = `${RUN}-staffsu@cse2.local`;
      const now = new Date('2026-12-01T00:00:00Z');
      await h.prisma.cardShowLead.createMany({
        data: [
          { type: 'visitor', name: `Mostr ${RUN}`, email: eStaff, mailboxHmac: realHmac(eStaff), consentAt: now, privacyVersion: DEFAULT_PRIVACY_VERSION, confirmedAt: now, source: 'header', status: 'new', utmSource: 'mostrador', utmMedium: 'checkin' },
          { type: 'visitor', name: `Mostr2 ${RUN}`, email: eNotify, mailboxHmac: realHmac(eNotify), consentAt: now, privacyVersion: DEFAULT_PRIVACY_VERSION, confirmedAt: now, source: 'header', status: 'new', utmSource: 'mostrador', utmMedium: 'checkin' },
        ],
      });
      await h.prisma.cardShowPlayerSignup.create({ data: { game: 'pokemon', day: 'sat', playerName: `Pl ${RUN}`, playerId: `${RUN}`.slice(0, 10), isMinor: false, email: eStaffSignup, mailboxHmac: realHmac(eStaffSignup), consentAt: now, confirmedAt: now, privacyVersion: DEFAULT_PRIVACY_VERSION, status: 'checked_in', utmSource: 'mostrador', utmMedium: 'checkin' } });
      // El propio interesado de `eNotify` pide el aviso en la web ⇒ ese sí cuenta.
      expect((await h.api('POST', '/card-show/notify', { json: { email: eNotify, consent: true, formToken: h.app.get(CardShowTokensService).issueFormToken('leads', Date.now() - 10_000) }, headers: { 'x-forwarded-for': ip() } })).status).toBe(202);
      try {
        await h.app.get(CardShowContactsSyncService).run();
        const get = (e: string) => h.prisma.cardShowContact.findFirstOrThrow({ where: { mailboxHmac: realHmac(e) } });
        const staff = await get(eStaff);
        const staffSu = await get(eStaffSignup);
        const own = await get(eNotify);
        contactIds.push(staff.id, staffSu.id, own.id);
        const versions = noticePrivacyVersions({ get: (k: string) => process.env[k] });
        expect(hasNoticeConsent(staff.consentOrigins, versions)).toBe(false);
        expect(hasNoticeConsent(staffSu.consentOrigins, versions)).toBe(false);
        expect(hasNoticeConsent(own.consentOrigins, versions)).toBe(true);
        // La 2.ª sincronía no reescribe nada (idempotente) y no revive el consentimiento.
        await h.app.get(CardShowContactsSyncService).run();
        expect(hasNoticeConsent((await get(eStaff)).consentOrigins, versions)).toBe(false);
        // El trabajo de anuncio: solo el propio interesado recibe el correo.
        const r = await notices.run(ANNOUNCE);
        expect(r.events).toBeGreaterThanOrEqual(1);
        expect(mailTo(eStaff)).toHaveLength(0);
        expect(mailTo(eStaffSignup)).toHaveLength(0);
        expect(mailTo(eNotify)).toHaveLength(1);
        expect(await h.prisma.cardShowNoticeSend.count({ where: { eventId: ev.id, contactId: { in: [staff.id, staffSu.id] } } })).toBe(0);
      } finally {
        await h.prisma.cardShowPlayerSignup.deleteMany({ where: { email: eStaffSignup } });
      }
    });

    it('CSE2-S1: una captura del personal ya sellada con la versión limpia se cura en la sincronía', async () => {
      const e = `${RUN}-heal@cse2.local`;
      const at = new Date('2026-12-01T00:00:00Z');
      await h.prisma.cardShowLead.create({ data: { type: 'visitor', name: `Heal ${RUN}`, email: e, mailboxHmac: realHmac(e), consentAt: at, privacyVersion: DEFAULT_PRIVACY_VERSION, confirmedAt: at, source: 'header', status: 'new', utmSource: 'mostrador', utmMedium: 'checkin' } });
      const c = await h.prisma.cardShowContact.create({ data: { firstName: `Heal ${RUN}`, nameNorm: `heal ${RUN}`.toLowerCase(), email: e, mailboxHmac: realHmac(e), consentOrigins: [{ source: 'lead', type: 'visitor', consentAt: at.toISOString(), privacyVersion: DEFAULT_PRIVACY_VERSION }] } });
      contactIds.push(c.id);
      const versions = noticePrivacyVersions({ get: (k: string) => process.env[k] });
      expect(hasNoticeConsent(c.consentOrigins, versions)).toBe(true);
      await h.app.get(CardShowContactsSyncService).run();
      expect(hasNoticeConsent((await h.prisma.cardShowContact.findUniqueOrThrow({ where: { id: c.id } })).consentOrigins, versions)).toBe(false);
    });

    it('CSE2-S2: una baja del LEAD del mismo buzón entre sincronías ⇒ 0 correos', async () => {
      const ev = await mkEvent();
      const e1 = `${RUN}-s2a@cse2.local`;
      const e2 = `${RUN}-s2b@cse2.local`;
      const blocked = await mkContact({ email: e1, mailboxHmac: realHmac(e1) });
      const ok = await mkContact({ email: e2, mailboxHmac: realHmac(e2) });
      const at = new Date('2026-12-01T00:00:00Z');
      await h.prisma.cardShowLead.create({ data: { type: 'visitor', name: 'Bloq', email: e1, mailboxHmac: realHmac(e1), consentAt: at, privacyVersion: VER, confirmedAt: at, unsubscribedAt: new Date(), source: 'header', status: 'new' } });
      process.env.CS_NOTICE_PRIVACY_VERSIONS = VER;
      try {
        const r = await notices.run(ANNOUNCE);
        expect(r.sent).toBe(1);
        expect(mailTo(e1)).toHaveLength(0);
        expect(mailTo(e2)).toHaveLength(1);
        expect(await h.prisma.cardShowNoticeSend.count({ where: { eventId: ev.id, contactId: blocked.id, status: 'skipped' } })).toBe(1);
        expect(await h.prisma.cardShowNoticeSend.count({ where: { eventId: ev.id, contactId: ok.id, status: 'sent' } })).toBe(1);
      } finally {
        delete process.env.CS_NOTICE_PRIVACY_VERSIONS;
      }
    });

    it('fallo del transporte ⇒ reintento con espera exponencial y luego 1 solo correo; una baja entre cola y envío ⇒ 0', async () => {
      const ev = await mkEvent();
      const flaky = await mkContact();
      const quitter = await mkContact();
      process.env.CS_NOTICE_PRIVACY_VERSIONS = VER;
      const port = h.app.get<MailPort>(MAIL_PORT);
      const spy = port.send as unknown as jest.SpyInstance;
      let fail = true;
      spy.mockImplementation(async (msg: MailMessage) => {
        if (fail && msg.to === flaky.email) throw new Error('transporte caído');
        sent.push(msg);
        return {};
      });
      try {
        // Una baja que llega DESPUÉS de encolar y ANTES de enviar: el envío la respeta.
        await notices.run(ANNOUNCE); // flaky falla, quitter sale
        expect(mailTo(quitter.email as string)).toHaveLength(1);
        expect(mailTo(flaky.email as string)).toHaveLength(0);
        const row = await h.prisma.cardShowNoticeSend.findFirstOrThrow({ where: { eventId: ev.id, contactId: flaky.id } });
        expect(row).toMatchObject({ status: 'queued', attempts: 1 });
        expect(row.nextAttemptAt!.getTime()).toBe(ANNOUNCE + NOTICE_BACKOFF_BASE_MS);
        // Antes de que venza la espera ⇒ no se reintenta.
        await notices.run(ANNOUNCE + 60_000);
        expect(mailTo(flaky.email as string)).toHaveLength(0);
        fail = false;
        await notices.run(ANNOUNCE + NOTICE_BACKOFF_BASE_MS);
        expect(mailTo(flaky.email as string)).toHaveLength(1);
        await notices.run(ANNOUNCE + 2 * NOTICE_BACKOFF_BASE_MS);
        expect(mailTo(flaky.email as string)).toHaveLength(1);
        expect(mailTo(quitter.email as string)).toHaveLength(1);
      } finally {
        spy.mockImplementation(async (msg: MailMessage) => {
          sent.push(msg);
          return {};
        });
        delete process.env.CS_NOTICE_PRIVACY_VERSIONS;
      }
    });

    it('un contacto encolado que se da de baja antes del envío ⇒ queda skipped y 0 correos', async () => {
      const ev = await mkEvent();
      const c = await mkContact();
      await h.prisma.cardShowNoticeSend.create({ data: { eventId: ev.id, contactId: c.id, kind: 'announce' } });
      await h.prisma.cardShowContact.update({ where: { id: c.id }, data: { noticesUnsubscribedAt: new Date(), noticesUnsubscribedBy: 'self' } });
      process.env.CS_NOTICE_PRIVACY_VERSIONS = VER;
      try {
        expect(await notices.run(ANNOUNCE)).toMatchObject({ sent: 0, dropped: 1 });
      } finally {
        delete process.env.CS_NOTICE_PRIVACY_VERSIONS;
      }
      expect(mailTo(c.email as string)).toHaveLength(0);
      expect((await h.prisma.cardShowNoticeSend.findFirstOrThrow({ where: { eventId: ev.id, contactId: c.id } })).status).toBe('skipped');
    });

    it('CSE-2.5b: añadir la versión a la config incluye al contacto SIN desplegar; también en el CSV purpose=notices (vacía ⇒ 0 filas)', async () => {
      await mkEvent();
      const c = await mkContact({ consentOrigins: [origin('v-tardia-' + RUN)] });
      const csv = async () => {
        await redis.del(`cardshow:t:contacts-export:h:${adminId}`);
        const r = await h.api('GET', `${BASE}/contacts/export.csv?purpose=notices&q=${RUN}`, { token: admin });
        expect(r.status).toBe(200);
        return r.text;
      };
      delete process.env.CS_NOTICE_PRIVACY_VERSIONS;
      expect(await csv()).not.toContain(c.email as string);
      process.env.CS_NOTICE_PRIVACY_VERSIONS = VER;
      try {
        expect(await csv()).not.toContain(c.email as string); // versión distinta ⇒ fuera
        expect(await notices.run(ANNOUNCE)).toMatchObject({ sent: expect.any(Number) });
        expect(mailTo(c.email as string)).toHaveLength(0);
        process.env.CS_NOTICE_PRIVACY_VERSIONS = `${VER}, v-tardia-${RUN}`; // «añadir la versión a la config»
        expect(await csv()).toContain(c.email as string);
        sent = [];
        await notices.run(ANNOUNCE + 1000);
        expect(mailTo(c.email as string)).toHaveLength(1);
      } finally {
        delete process.env.CS_NOTICE_PRIVACY_VERSIONS;
      }
    });

    it('CSE-2.5c: evento isLegacy ⇒ 0 encolados; un INSERT directo lo rechaza el trigger CS_EVENT_LEGACY', async () => {
      const ev = await mkEvent({ isLegacy: true });
      const c = await mkContact();
      process.env.CS_NOTICE_PRIVACY_VERSIONS = VER;
      try {
        expect(await notices.run(START)).toMatchObject({ skipped: 'no_events', enqueued: 0, sent: 0 });
      } finally {
        delete process.env.CS_NOTICE_PRIVACY_VERSIONS;
      }
      expect(await h.prisma.cardShowNoticeSend.count({ where: { eventId: ev.id } })).toBe(0);
      expect(mailTo(c.email as string)).toHaveLength(0);
      await expect(h.prisma.cardShowNoticeSend.create({ data: { eventId: ev.id, contactId: c.id, kind: 'announce' } })).rejects.toThrow(/CS_EVENT_LEGACY/);
      await expect(h.prisma.$executeRawUnsafe(`INSERT INTO "CardShowNoticeSend" ("id","eventId","contactId","kind","status") VALUES ('${randomBytes(8).toString('hex')}-x','${ev.id}','${c.id}','announce','queued')`)).rejects.toThrow(/CS_EVENT_LEGACY/);
    });

    it('evento cancelado o ya terminado ⇒ 0 correos', async () => {
      const ev = await mkEvent();
      const c = await mkContact();
      process.env.CS_NOTICE_PRIVACY_VERSIONS = VER;
      try {
        expect(await notices.run(END + 1)).toMatchObject({ sent: 0 });
        await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { cancelledAt: new Date(ANNOUNCE) } });
        expect(await notices.run(START)).toMatchObject({ sent: 0 });
      } finally {
        delete process.env.CS_NOTICE_PRIVACY_VERSIONS;
      }
      expect(mailTo(c.email as string)).toHaveLength(0);
    });
  });

  // ─────────────────────────── CSE-2.6 baja ───────────────────────────
  describe('CSE-2.6 — baja de un clic', () => {
    it('token alterado ⇒ 200 sin efecto; token válido (GET y POST) ⇒ 200, baja, 0 avisos después, sale con baja en el panel y la sincronía no la deshace', async () => {
      const ev = await mkEvent();
      const c = await mkContact();
      const tokens = h.app.get(CardShowNoticeTokenService);
      const good = tokens.issue(c.id);
      const unsub = (t: string, method: 'GET' | 'POST' = 'GET') => h.api(method, `/card-show/notices/unsubscribe?t=${encodeURIComponent(t)}`);
      const row = () => h.prisma.cardShowContact.findUniqueOrThrow({ where: { id: c.id } });

      for (const bad of [good.slice(0, -2) + 'xx', `v1.${c.id}.AAAA`, 'basura', '', `v1.${'0'.repeat(8)}-0000-4000-8000-${'0'.repeat(12)}.AAAA`]) {
        const r = await unsub(bad);
        expect(r.status).toBe(200);
        expect(r.body).toEqual({ ok: true });
      }
      expect((await h.api('GET', '/card-show/notices/unsubscribe')).status).toBe(200); // sin `t`
      expect((await row()).noticesUnsubscribedAt).toBeNull();

      // Un envío ya hecho antes de la baja; después: 0.
      process.env.CS_NOTICE_PRIVACY_VERSIONS = VER;
      try {
        expect((await unsub(good, 'GET')).body).toEqual({ ok: true }); // E2 §4: el GET con token VÁLIDO no escribe (un escáner no da de baja)
        expect((await row()).noticesUnsubscribedAt).toBeNull();
        const r = await unsub(good, 'POST'); // RFC 8058: POST con el token en el query
        expect(r.status).toBe(200);
        expect(r.body).toEqual({ ok: true });
        expect((await unsub(good)).status).toBe(200); // idempotente
        const after = await row();
        expect(after.noticesUnsubscribedAt).not.toBeNull();
        expect(after.noticesUnsubscribedBy).toBe('self');
        await notices.run(ANNOUNCE);
        expect(mailTo(c.email as string)).toHaveLength(0);
        expect(await h.prisma.cardShowNoticeSend.count({ where: { eventId: ev.id, contactId: c.id } })).toBe(0);
      } finally {
        delete process.env.CS_NOTICE_PRIVACY_VERSIONS;
      }
      // Panel: sale con baja, correo enmascarado.
      const list = await api('GET', `/contacts?q=${encodeURIComponent(c.email as string)}`);
      const item = list.body.items.find((i: { id: string }) => i.id === c.id);
      expect(item.notices).toBe('unsubscribed');
      expect(item.email).not.toBe(c.email);
      // La sincronía nunca deshace una baja.
      await h.app.get(CardShowContactsSyncService).run();
      expect((await row()).noticesUnsubscribedAt).not.toBeNull();
      expect(await h.prisma.auditLog.count({ where: { action: 'card_show.contact_unsubscribed', entityId: c.id } })).toBe(1);
      const aud = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'card_show.contact_unsubscribed', entityId: c.id } });
      expect(JSON.stringify(aud)).not.toContain(c.email as string);
      await h.prisma.auditLog.deleteMany({ where: { action: 'card_show.contact_unsubscribed', entityId: c.id } });
    });

    it('rebote duro de Resend ⇒ el buzón queda con baja (supresión); uno blando, no', async () => {
      const c1 = await mkContact();
      const c2 = await mkContact();
      expect(await notices.suppressBouncedMailbox('no-existe@cse2.local')).toBe(0);
      // Contactos creados a mano sin `mailboxHmac` real: se resuelve por buzón calculado, así que se crea el contacto con su HMAC.
      const hmac = realHmac;
      await h.prisma.cardShowContact.update({ where: { id: c1.id }, data: { mailboxHmac: hmac(c1.email as string) } });
      await h.prisma.cardShowContact.update({ where: { id: c2.id }, data: { mailboxHmac: hmac(c2.email as string) } });
      expect(await notices.suppressBouncedMailbox((c1.email as string).toUpperCase())).toBe(1);
      expect((await h.prisma.cardShowContact.findUniqueOrThrow({ where: { id: c1.id } })).noticesUnsubscribedAt).not.toBeNull();
      expect((await h.prisma.cardShowContact.findUniqueOrThrow({ where: { id: c2.id } })).noticesUnsubscribedAt).toBeNull();
      await h.prisma.auditLog.deleteMany({ where: { action: 'card_show.contact_suppressed_bounce' } });
    });
  });

  // ─────────────────────────── CSE-2.7 / 2.14 privacidad de la respuesta pública ───────────────────────────
  describe('CSE-2.7 / CSE-2.14 — lo que NO viaja', () => {
    it('sin montos de mesas, patrocinios ni gastos, ni datos de contactos; solo nombres con mesa pagada o showOnPage', async () => {
      const ev = await mkEvent({ tablePriceCents: 77777 });
      const sponsorC = await mkContact({ firstName: `Persona ${RUN}`, lastName: 'ApellidoSecreto', phone: '5598765432', brand: 'MarcaPatro' });
      const vendorPaid = await mkContact({ firstName: `Vend ${RUN}`, lastName: 'ApVend', phone: '5511112222', brand: `Tienda Pagada ${RUN}` });
      const vendorHold = await mkContact({ firstName: `Apart ${RUN}`, brand: `Tienda Apartada ${RUN}` });
      const vendorNoBrand = await mkContact({ firstName: `SinMarca ${RUN}`, lastName: 'ApSinMarca', brand: null }); // CSE2-S4: persona física sin marca
      await h.prisma.cardShowTable.createMany({
        data: [
          { eventId: ev.id, number: 1, priceCents: 77777, contactId: vendorPaid.id, paidAt: new Date() },
          { eventId: ev.id, number: 2, priceCents: 77777, contactId: vendorHold.id }, // apartada, sin pagar
          { eventId: ev.id, number: 3, priceCents: 77777 },
          { eventId: ev.id, number: 4, priceCents: 77777, contactId: vendorNoBrand.id, paidAt: new Date() }, // pagada, SIN marca ⇒ no se lista
        ],
      });
      await h.prisma.cardShowSponsorship.createMany({
        data: [
          { eventId: ev.id, contactId: sponsorC.id, label: `Patro Visible ${RUN}`, amountCents: 88888, paidAt: new Date(), showOnPage: true },
          { eventId: ev.id, contactId: sponsorC.id, label: `Patro Oculto ${RUN}`, amountCents: 88889, showOnPage: false },
        ],
      });
      await h.prisma.cardShowExpense.create({ data: { eventId: ev.id, category: 'venue', detail: `Renta secreta ${RUN}`, plannedCents: 99999, paidCents: 99998, paidAt: new Date() } });
      const r = await page.publicPage(ANNOUNCE + DAYMS);
      const text = JSON.stringify(r);
      for (const secret of ['77777', '88888', '88889', '99999', '99998', 'ApellidoSecreto', '5598765432', '5511112222', 'ApVend', `Renta secreta`, vendorPaid.email as string, sponsorC.email as string, `Tienda Apartada`, `Patro Oculto`]) {
        expect(text).not.toContain(secret);
      }
      const e = r.event as { vendors: string[]; partners: { name: string }[]; tablesPaid: number; tablesLeft: number };
      expect(e.vendors).toEqual([`Tienda Pagada ${RUN}`]);
      expect(e.partners.map((p) => p.name)).toEqual([`Patro Visible ${RUN}`]);
      expect(text).not.toContain(`SinMarca ${RUN}`);
      expect(text).not.toContain('ApSinMarca');
      expect(e.tablesPaid).toBe(2);
      expect(e.tablesLeft).toBe(1); // solo la 3 sin contacto
      // Ninguna clave de la respuesta es de dinero de mesas/patrocinio/gasto.
      expect(text).not.toMatch(/amountCents|plannedCents|paidCents|tablePriceCents|mailbox|prizePlannedCostCents/);
    });

    it('CSE-2.14: un evento sin anunciar no aparece en la página pública; su vista previa exige sesión', async () => {
      const ev = await mkEvent({ announceAt: null, name: `Secreto ${RUN}` });
      expect(JSON.stringify(await page.publicPage(START))).not.toContain(`Secreto ${RUN}`);
      expect(JSON.stringify((await h.api('GET', '/card-show/page')).body)).not.toContain(`Secreto ${RUN}`);
      expect((await h.api('GET', `${BASE}/events/${ev.id}/page/preview?as=live`)).status).toBe(401);
      expect((await h.api('GET', `${BASE}/events/${ev.id}/page`)).status).toBe(401);
    });
  });

  // ─────────────────────────── CSE-2.7 formularios viejos ───────────────────────────
  describe('CSE-2.7 — formularios viejos ⇒ 403 REGISTRO_CERRADO con evento vigente', () => {
    let realEventId: string | null = null;
    const formToken = (purpose: 'leads' | 'players'): string => h.app.get(CardShowTokensService).issueFormToken(purpose, Date.now() - 10_000);
    const lead = (type: string, over: Record<string, unknown> = {}, from = ip()) =>
      h.api('POST', '/card-show/leads', {
        json: { type, name: `Alta ${RUN}`, email: `${RUN}-${randomBytes(3).toString('hex')}@cse2.local`, source: 'cta_hero', consent: true, formToken: formToken('leads'), ...(type === 'visitor' ? {} : { phone: '5512345678' }), ...over },
        headers: { 'x-forwarded-for': from },
      });
    const player = (from = ip()) =>
      h.api('POST', '/card-show/players', {
        json: { game: 'lorcana', day: 'sat', playerName: "Jugador Prueba", email: `${RUN}-${randomBytes(3).toString('hex')}@cse2.local`, isMinor: false, consent: true, formToken: formToken('players') },
        headers: { 'x-forwarded-for': from },
      });
    const makeReal = async () => {
      const ev = await mkEvent({ announceAt: new Date(Date.now() - DAYMS) }, [{ date: dayStr(Date.now() + 20 * DAYMS), opensAt: '10:00', closesAt: '20:00' }]);
      realEventId = ev.id;
      return ev;
    };
    const dropReal = async () => {
      if (realEventId) await h.prisma.cardShowEvent.delete({ where: { id: realEventId } });
      eventIds.splice(eventIds.indexOf(realEventId as string), 1);
      realEventId = null;
    };

    it('sin evento vigente los formularios siguen igual; con uno vigente: visitante, jugador y autorregistro ⇒ 403; merchant y sponsor siguen', async () => {
      // Sin evento vigente (solo el legado, que nunca cuenta): 202.
      expect((await lead('visitor')).status).toBe(202);
      expect((await player()).status).toBe(202);
      await makeReal();
      try {
        for (const r of [await lead('visitor'), await player()]) {
          expect(r.status).toBe(403);
          expect(JSON.stringify(r.body)).toContain('REGISTRO_CERRADO');
        }
        expect((await lead('merchant')).status).toBe(202);
        expect((await lead('sponsor')).status).toBe(202);
        const reg = await h.api('POST', '/card-show/registro', { json: { name: 'x', email: `${RUN}-r@cse2.local`, isMinor: false, consent: true }, headers: { 'x-forwarded-for': ip() } });
        expect(reg.status).toBe(403);
        expect(JSON.stringify(reg.body)).toContain('REGISTRO_CERRADO');
        const estado = await h.api('GET', '/card-show/registro/estado', { headers: { 'x-forwarded-for': ip() } });
        expect(estado.body).toEqual({ open: false });
        // GET /card-show/page en tiempo real ya muestra el evento (anunciado hace 1 día).
        page.clearCache();
        const pub = (await h.api('GET', '/card-show/page')).body;
        expect(pub).toMatchObject({ stage: 'on_sale', headerTab: true });
        expect(pub.event.slug).toBe(`${RUN}-${eventIds.length - 1}`);
        // Imágenes del evento anunciado: servidas (cubierto arriba); aquí, el mostrador (X-Mostrador-Token) NO se rompe.
        const link = await h.api('POST', `${BASE}/mostrador/link`, { token: admin, json: {} });
        expect(link.status).toBe(201);
        const mv = await h.api('POST', '/card-show/mostrador/visitors', {
          headers: { 'x-mostrador-token': link.body.token },
          json: { name: `Mostr ${RUN}`, email: `${RUN}-m@cse2.local`, gameInterest: 'lorcana', isMinor: false, consent: true },
        });
        expect(mv.status).toBe(201);
        await h.prisma.configSetting.deleteMany({ where: { key: 'card_show.mostrador' } });
        await h.prisma.auditLog.deleteMany({ where: { action: 'card_show.mostrador_visitor' } });
      } finally {
        await dropReal();
      }
      page.clearCache();
      expect((await lead('visitor')).status).toBe(202); // se fue el evento ⇒ vuelven a abrir
    });

    it('un evento cancelado, legado o sin anunciar NO cierra los formularios', async () => {
      const ev = await makeReal();
      try {
        await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { cancelledAt: new Date() } });
        expect((await lead('visitor')).status).toBe(202);
        await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { cancelledAt: null, announceAt: new Date(Date.now() + DAYMS) } });
        expect((await lead('visitor')).status).toBe(202);
        await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { announceAt: new Date(Date.now() - DAYMS), isLegacy: true } });
        expect((await player()).status).toBe(202);
      } finally {
        await dropReal();
      }
    });
  });
});
