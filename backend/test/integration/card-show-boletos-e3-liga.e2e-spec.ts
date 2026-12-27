/**
 * card-show-boletos-e3-liga.e2e-spec.ts — §CARDSHOW-BOLETOS E3, §11 «Comprar antes de abrir» (CSB-26): la liga de prueba
 * firmada (`cs-preview`, 24 h) ignora SOLO los interruptores y `salesOpenAt`. Contra la aplicación armada; Stripe es un
 * doble. Datos inventados.
 */
import { Logger } from '@nestjs/common';
import { randomBytes, randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { FakeStripe } from './helpers/card-show-fake-stripe';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { CardShowTokensService } from '../../src/modules/card-show/card-show-tokens.service';
import { CardShowThrottleService } from '../../src/modules/card-show/card-show-throttle.service';

const RUN = `csb6l-${randomBytes(3).toString('hex')}`;
const DAY_MS = 86_400_000;
const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const near = Date.now() + 100 * DAY_MS;
const base = isoDay(near).slice(0, 4) === isoDay(near + 40 * DAY_MS).slice(0, 4) ? near : near + 40 * DAY_MS;
const FIRST = isoDay(base);
const SECOND = isoDay(base + DAY_MS);
const YEAR = Number(FIRST.slice(0, 4));

type ApiError = { error: { code: string; details?: Record<string, unknown> } };
type Offer = { preview?: boolean; selling: boolean; reason?: string; days: { buyable: boolean }[]; pass: { selling: boolean; reason?: string } | null };

describe('§CARDSHOW-BOLETOS E3 — liga de «Comprar antes de abrir»', () => {
  let h: E2EHarness;
  let admin: string;
  let operator: string;
  let customer: string;
  let tokens: CardShowTokensService;
  let stripe = new FakeStripe();
  const eventIds: string[] = [];
  let seq = 0;
  let logged: string[] = [];

  /** Anunciado, con la venta APAGADA y que abre dentro de 30 días. */
  const mkEvent = async (over: Record<string, unknown> = {}) => {
    const ev = await h.prisma.cardShowEvent.create({
      data: {
        slug: `${RUN}-${++seq}`,
        name: `Evento ${RUN}`,
        shortName: 'CSB',
        venueName: 'Sede de prueba',
        entryPriceCents: 10000,
        announceAt: new Date('2026-01-01T00:00:00Z'),
        salesOpenAt: new Date(Date.now() + 30 * DAY_MS),
        salesCloseAt: new Date(`${SECOND}T23:00:00Z`),
        onlineSalesEnabled: false,
        ...over,
        days: { create: [FIRST, SECOND].map((d) => ({ date: new Date(`${d}T00:00:00Z`), opensAt: '10:00', closesAt: '20:00' })) },
      },
      include: { days: { orderBy: { date: 'asc' } } },
    });
    eventIds.push(ev.id);
    return ev;
  };
  type Ev = Awaited<ReturnType<typeof mkEvent>>;
  const mkSeason = (over: Record<string, unknown> = {}) =>
    h.prisma.cardShowPassSeason.create({ data: { year: YEAR, priceCents: 15000, capacity: 200, salesOpenAt: new Date(Date.now() + 30 * DAY_MS), onlineSalesEnabled: false, ...over } });

  const withPreview = (token?: string) => (token === undefined ? {} : { headers: { 'x-cs-preview': token } });
  const offer = async (token?: string) => (await h.api('GET', '/card-show/offer', withPreview(token))).body as Offer;
  const body = (ev: Ev, over: Record<string, unknown> = {}) => ({
    kind: 'day',
    eventId: ev.id,
    clientKey: randomUUID(),
    attendees: [{ firstName: 'Ana', lastName: 'Ledesma', isMinor: false, dayIds: [ev.days[0].id] }],
    payer: { attendeeIndex: 0 },
    phone: '55 0000 0000',
    email: `${RUN}-${++seq}@csb.local`,
    expectedTotalCents: 10000,
    consent: true,
    formToken: tokens.issueFormToken('leads', Date.now() - 5000),
    ...over,
  });
  const passBody = (ev: Ev) => body(ev, { kind: 'pass', attendees: [{ firstName: 'Ana', lastName: 'Ledesma', isMinor: false }], expectedTotalCents: 15000, expectedOnCancel: 'share' });
  const buy = (json: unknown, token?: string) => h.api('POST', '/card-show/orders', { json, ...withPreview(token) });
  const orders = () => h.prisma.cardShowTicketOrder.count({ where: { eventId: { in: eventIds } } });
  const link = async (token: string = admin) => h.api('POST', '/admin/card-show/preview-link', { token, json: {} });
  const tokenOf = (url: string) => url.split('#preview=')[1];

  beforeAll(async () => {
    h = await E2EHarness.create();
    Object.defineProperty(h.stripe, 'stripe', { configurable: true, get: () => stripe });
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    customer = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    tokens = h.app.get(CardShowTokensService);
  }, 180_000);
  beforeEach(() => {
    logged = [];
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => void logged.push(args.map((a) => String(a)).join(' ')));
    }
    jest.spyOn(h.app.get(CardShowThrottleService), 'hitOrder').mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    const p = h.prisma;
    const where = { order: { eventId: { in: eventIds } } };
    await p.cardShowPass.deleteMany({ where });
    await p.cardShowTicket.deleteMany({ where });
    await p.cardShowTicketOrder.deleteMany({ where: { eventId: { in: eventIds } } });
    await p.cardShowPassSeason.deleteMany({ where: { year: YEAR } });
    await p.cardShowEvent.deleteMany({ where: { id: { in: eventIds } } });
    eventIds.length = 0;
    stripe = new FakeStripe();
  });
  afterAll(async () => h?.close());

  it('la emisión queda en la bitácora con quién y hasta cuándo, sin liga ni token; sin permiso no queda nada', async () => {
    const rows = () => h.prisma.auditLog.findMany({ where: { action: 'card_show.preview_link_create', createdAt: { gte: since } } });
    const since = new Date();
    await h.api('POST', '/admin/card-show/preview-link', { json: {} });
    for (const t of [operator, customer]) await link(t);
    expect(await rows()).toEqual([]);
    const r = await link();
    expect(r.status).toBe(201);
    const { url, expiresAt } = r.body as { url: string; expiresAt: string };
    const got = await rows();
    const actor = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } });
    expect(got.map((a) => [a.actorUserId, a.entityType, a.after])).toEqual([[actor.id, 'CardShow', { expiresAt }]]);
    const all = JSON.stringify(got);
    expect([all.includes(url), all.includes(tokenOf(url)), all.includes('preview=')]).toEqual([false, false, false]);
  });

  it('CSB-26: solo super_admin la emite; va en el fragmento y vale 24 h; no se guarda en la base', async () => {
    expect((await h.api('POST', '/admin/card-show/preview-link', { json: {} })).status).toBe(401);
    for (const t of [operator, customer]) expect((await link(t)).status).toBe(403);
    const before = Date.now();
    const r = await link();
    expect(r.status).toBe(201);
    const { url, expiresAt } = r.body as { url: string; expiresAt: string };
    expect(Object.keys(r.body as object).sort()).toEqual(['expiresAt', 'url']);
    expect(url).toMatch(/^https?:\/\/[^/]+\/card-show\/comprar#preview=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(Math.abs(Date.parse(expiresAt) - (before + DAY_MS))).toBeLessThan(10_000);
    // Lo único que deja en la base es su renglón de bitácora (arriba); ni la liga ni una fila propia.
    const written = await h.prisma.auditLog.findMany({ where: { createdAt: { gte: new Date(before) }, action: { startsWith: 'card_show.' } }, select: { action: true } });
    expect(written).toEqual([{ action: 'card_show.preview_link_create' }]);
  });

  it('CSB-26: el público no compra antes de abrir; con la liga vigente, boleto y pase sí, y cobra de verdad', async () => {
    const ev = await mkEvent();
    await mkSeason();
    const token = tokenOf(((await link()).body as { url: string }).url);

    const pub = await offer();
    expect([pub.selling, pub.days.map((d) => d.buyable), pub.pass?.selling, 'preview' in pub]).toEqual([false, [false, false], false, false]);
    for (const json of [body(ev), passBody(ev)]) {
      const r = await buy(json);
      expect([r.status, (r.body as ApiError).error.code]).toEqual([409, 'CS_NOT_ON_SALE']);
    }
    expect(await orders()).toBe(0);

    const seen = await offer(token);
    expect([seen.preview, seen.selling, seen.reason, seen.days.map((d) => d.buyable), seen.pass?.selling, seen.pass?.reason]).toEqual([true, true, undefined, [true, true], true, undefined]);
    const day = await buy(body(ev), token);
    const pass = await buy(passBody(ev), token);
    expect([day.status, pass.status]).toEqual([201, 201]);
    expect([...stripe.intents.values()].map((i) => i.amount).sort()).toEqual([10000, 15000]);
    // El token no queda en la compra, en Stripe ni en los registros.
    const stored = JSON.stringify([await h.prisma.cardShowTicketOrder.findMany({ where: { eventId: ev.id } }), [...stripe.intents.values()], await h.prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 20 })]);
    expect(stored).not.toContain(token);
    expect(logged.join('\n')).not.toContain(token);
    // La cabecera no abre nada más: la página pública sigue igual.
    const page = (await h.api('GET', '/card-show/page', withPreview(token))).body as { event?: { entry?: { onSale?: boolean } } };
    expect(page.event?.entry?.onSale).not.toBe(true);
  });

  it('CSB-26: vencida, alterada, de otra firma o de otro uso ⇒ preview:false, lo mismo que el público y CS_NOT_ON_SALE', async () => {
    const ev = await mkEvent();
    await mkSeason();
    const good = tokenOf(((await link()).body as { url: string }).url);
    const [payload, sig] = good.split('.');
    const forged = Buffer.from(JSON.stringify({ t: Date.now() + 1000 })).toString('base64url');
    const bad: [string, string][] = [
      ['vencida', tokens.previewToken(Date.now() - DAY_MS - 1000)],
      ['del futuro', tokens.previewToken(Date.now() + 60_000)],
      ['firma alterada', `${payload}.${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`],
      ['cuerpo alterado', `${forged}.${sig}`],
      ['de formulario', tokens.issueFormToken('leads', Date.now() - 5000)],
      ['de enlace', tokens.issueLinkToken('lead', 'x', 'confirm')],
      ['de una compra', tokens.orderToken(randomUUID())],
      ['vacía', ''],
      ['basura', 'x.y'],
    ];
    const pub = await offer();
    for (const [name, token] of bad) {
      const seen = await offer(token);
      expect([name, seen]).toEqual([name, { ...pub, preview: false }]);
      for (const json of [body(ev), passBody(ev)]) {
        const r = await buy(json, token);
        expect([name, r.status, (r.body as ApiError).error.code]).toEqual([name, 409, 'CS_NOT_ON_SALE']);
        if (token.length > 10) expect(r.text).not.toContain(token);
      }
    }
    expect(await orders()).toBe(0);
    // Vigente hasta el último segundo de las 24 h.
    expect((await offer(tokens.previewToken(Date.now() - DAY_MS + 60_000))).preview).toBe(true);
  });

  it('CSB-26: con liga se respetan precio, cupo, anuncio, cancelación y cierre', async () => {
    const token = tokens.previewToken();
    const ev = await mkEvent({ entryCapacity: 1 });
    await mkSeason({ capacity: 1 });
    const code = async (json: unknown) => {
      const r = await buy(json, token);
      return [r.status, (r.body as ApiError).error?.code];
    };
    expect(await code(body(ev, { expectedTotalCents: 1 }))).toEqual([409, 'CS_TOTAL_CHANGED']);
    expect((await buy(body(ev), token)).status).toBe(201);
    expect(await code(body(ev))).toEqual([409, 'CS_SOLD_OUT']);
    expect((await buy(passBody(ev), token)).status).toBe(201);
    expect(await code(passBody(ev))).toEqual([409, 'CS_SOLD_OUT']);
    expect([(await offer(token)).pass?.reason, (await offer(token)).preview]).toEqual(['soldOut', true]);

    for (const over of [{ announceAt: null }, { cancelledAt: new Date() }, { salesCloseAt: new Date(Date.now() - 1000), salesOpenAt: new Date(Date.now() - DAY_MS) }]) {
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { announceAt: new Date('2026-01-01T00:00:00Z'), cancelledAt: null, salesCloseAt: new Date(`${SECOND}T23:00:00Z`), salesOpenAt: new Date(Date.now() + DAY_MS), ...over } });
      expect([Object.keys(over), await code(body(ev))]).toEqual([Object.keys(over), [409, 'CS_NOT_ON_SALE']]);
    }
  });
});
