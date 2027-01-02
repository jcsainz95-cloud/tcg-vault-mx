/**
 * §CREDITO-TIENDA §8.1 (criterios 38-45) contra Postgres REAL: los correos releen la fila y su cifra es la del
 * `GET /buylist/requests/:id` de quien vende. Entrega en persona (envío y reintento), recordatorio de envío y
 * «no llegó».
 */
import { randomBytes } from 'crypto';
import { Role } from '@prisma/client';
import { BuylistSweepJobService } from '../../src/jobs/buylist-sweep.service';
import { AuthService } from '../../src/modules/auth/auth.service';
import { money } from '../../src/modules/buylist/buylist-mail.templates';
import { MAIL_PORT } from '../../src/modules/mail/mail.port';
import { E2EHarness } from './helpers/e2e-app';
import { CaptureMail } from './helpers/spend-db';

const RUN = randomBytes(4).toString('hex');
const DAY = 24 * 3600 * 1000;
/** Un «ahora» PASADO para el barrido: sus reglas con plazo no alcanzan filas de otras suites. Miércoles. */
const PAST_NOW = new Date('2026-09-09T18:00:00.000Z');
const KEYS = ['store_credit_enabled', 'store_credit_bonus_pct'];
const NOT_CREDIT = /SPEI|transferencia|bank transfer|se te deposita|se te depositan|deposited to you/i;

describe('§CREDITO-TIENDA §8.1 — correos según cómo cobra (Postgres real)', () => {
  let h: E2EHarness;
  const mail = new CaptureMail();
  let sweep: BuylistSweepJobService;
  let adminToken: string;
  let cardId: string;
  let seq = 0;
  let before: { key: string; valueJson: unknown }[] = [];
  const mine: string[] = [];

  const setDial = (key: string, value: string | number) =>
    h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value }, update: { valueJson: value } });

  beforeAll(async () => {
    h = await E2EHarness.create((b) => b.overrideProvider(MAIL_PORT).useValue(mail));
    sweep = h.app.get(BuylistSweepJobService);
    const u = await h.prisma.user.create({
      data: { role: Role.super_admin, name: `adm ${RUN}`, firstName: 'Ada', lastName: 'Admin', email: `scm-adm-${RUN}@e2e.local`, emailVerified: true, phone: '5512340000' },
    });
    adminToken = (await h.app.get(AuthService).issueTokens(u)).accessToken;
    cardId = (await h.prisma.card.findFirstOrThrow({ select: { id: true } })).id;
    before = await h.prisma.configSetting.findMany({ where: { key: { in: KEYS } } });
    await setDial('store_credit_enabled', 'on');
    await setDial('store_credit_bonus_pct', 10);
  }, 120_000);

  afterAll(async () => {
    if (!h) return;
    await h.prisma.sellRequest.updateMany({ where: { id: { in: mine }, closedAt: null }, data: { status: 'abandonada', closedAt: new Date() } });
    await h.prisma.configSetting.deleteMany({ where: { key: { in: KEYS } } });
    for (const s of before) await setDial(s.key, s.valueJson as string);
    await h.close();
  });

  beforeEach(() => mail.reset());

  /** Oferta enviada con 10 %: efectivo 70000 − guía 18000 = 52000; crédito 77000 − 18000 = 59000. */
  async function request(over: Record<string, unknown> = {}, locale: 'es' | 'en' = 'es') {
    seq += 1;
    const u = await h.prisma.user.create({
      data: { role: 'customer', name: `Vende ${seq}`, firstName: 'Vera', lastName: 'Venta', email: `scm-${RUN}-${seq}@e2e.local`, emailVerified: true, phone: '5511112222', locale },
    });
    const token = (await h.app.get(AuthService).issueTokens(u)).accessToken;
    const sr = await h.prisma.sellRequest.create({
      data: {
        userId: u.id,
        status: 'aceptada',
        acceptedAt: new Date(PAST_NOW.getTime() - DAY),
        offerState: 'sent',
        offerSentAt: new Date(PAST_NOW.getTime() - 2 * DAY),
        offerGrossCents: 70000,
        offerShippingFeeCents: 18000,
        offerNetCents: 52000,
        quotedTotalCents: 70000,
        storeCreditBonusPct: 10,
        ...over,
      },
    });
    mine.push(sr.id);
    const item = await h.prisma.sellRequestItem.create({
      data: { sellRequestId: sr.id, cardId, productType: 'raw', rawCondition: 'NM', offerDecision: 'buy', offeredPriceCents: 70000, quotedPriceCents: 70000 },
    });
    return { id: sr.id, itemId: item.id, email: u.email!, token };
  }
  type Req = Awaited<ReturnType<typeof request>>;

  const seen = async (r: Req) => (await h.api('GET', `/buylist/requests/${r.id}`, { token: r.token })).body.storeCredit as { netCents: number };
  const mark = (id: string) => h.api('PUT', `/admin/buylist/${id}/in-person`, { token: adminToken, json: {} });
  const only = (r: Req) => {
    const all = mail.sent.filter((m) => m.to === r.email);
    expect(all).toHaveLength(1);
    return all[0];
  };
  const expectCredit = (m: { html: string; text: string }, netCents: number, locale: 'es' | 'en' = 'es') => {
    for (const part of [m.html, m.text]) {
      expect(part).toContain(money(netCents, locale));
      expect(part).not.toMatch(NOT_CREDIT);
    }
  };

  it('en persona, crédito elegido: la cifra es la del GET de la solicitud', async () => {
    const r = await request({ payoutMethod: 'store_credit' });
    expect((await mark(r.id)).status).toBe(200);
    const m = only(r);
    // La marca quita la guía: 77000, no 59000.
    expect((await seen(r)).netCents).toBe(77000);
    expectCredit(m, 77000);
    expect(m.text).toContain('Te abonamos el total acordado $770.00 en crédito en tienda tras verificar.');
  });

  it('en persona sin aceptar: las dos cantidades', async () => {
    const r = await request({ status: 'ofertada', acceptedAt: null });
    expect((await mark(r.id)).status).toBe(200);
    expect(only(r).text).toContain('$700.00 por transferencia o $770.00 en crédito en tienda');
  });

  it('reintento: sale con la forma y el neto VIGENTES, no con lo guardado en la bitácora', async () => {
    const credit = await request({}, 'en');
    const cash = await request({ payoutMethod: 'store_credit' });
    mail.failNext = 2;
    expect((await mark(credit.id)).status).toBe(200);
    expect((await mark(cash.id)).status).toBe(200);
    expect(mail.sent).toHaveLength(0);
    // Cambian de método y baja el precio antes del reintento.
    await h.prisma.sellRequest.update({ where: { id: credit.id }, data: { payoutMethod: 'store_credit' } });
    await h.prisma.sellRequest.update({ where: { id: cash.id }, data: { payoutMethod: 'spei' } });
    for (const r of [credit, cash]) await h.prisma.sellRequestItem.update({ where: { id: r.itemId }, data: { offeredPriceCents: 60000 } });
    await sweep.run(PAST_NOW);
    expectCredit(only(credit), 66000, 'en');
    expect(only(cash).text).toContain('Se te paga el total acordado $600.00 por SPEI tras verificar.');
  });

  it('recordatorio de envío en crédito: una sola cifra, la del GET', async () => {
    const r = await request({
      payoutMethod: 'store_credit',
      shipDeadlineAt: new Date(PAST_NOW.getTime() + 20 * 3600 * 1000),
      guideSentAt: new Date(PAST_NOW.getTime() - DAY),
    });
    await sweep.run(PAST_NOW);
    const m = only(r);
    expect((await seen(r)).netCents).toBe(59000);
    expectCredit(m, 59000);
    expect(m.text).toContain('CRÉDITO EN TIENDA: $590.00');
    for (const part of [m.html, m.text]) expect(part).not.toContain('$520.00');
  });

  it('carta que no llegó, en crédito: dice que el resto va a crédito', async () => {
    const r = await request({ status: 'verificacion', payoutMethod: 'store_credit', receivedAt: new Date() });
    await h.prisma.sellRequestItem.create({
      data: { sellRequestId: r.id, cardId, productType: 'raw', rawCondition: 'NM', offerDecision: 'buy', offeredPriceCents: 30000, quotedPriceCents: 30000 },
    });
    const res = await h.api('POST', `/admin/buylist/${r.id}/reject-items`, { token: adminToken, json: { itemIds: [r.itemId], reasonCode: 'not_received' } });
    expect(res.status).toBe(200);
    const m = only(r);
    for (const part of [m.html, m.text]) {
      expect(part).toContain('se te abona el resto en crédito en tienda, menos el envío que aceptaste.');
      expect(part).not.toMatch(/se te deposita/);
    }
  });
});
