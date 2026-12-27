import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { MAIL_PORT } from '../../src/modules/mail/mail.port';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { PriceEvidenceService } from '../../src/modules/pricing/price-evidence.service';
import { resetEvidenceSignal } from '../../src/modules/pricing/price-evidence-signal';
import { Fixture, addProduct, cleanup, newFixture } from './helpers/price-evidence-kit';

/**
 * §PROVEEDORES-ANCLA (CA-S1) contra Postgres real: criterios 1 a 12 del contrato. Números del §5: crudo 74160 centavos, ancla 14832
 * (800 ¢USD × 18 × 1.03), 70 %. Datos inventados.
 */
jest.setTimeout(120_000);

const RAW = 74160;
const CHECKED = 14832;
const PCT_CHECKED = 10300; // floor al peso de 70 % de 14832
const PCT_RAW = 51900; // floor al peso de 70 % de 74160
const ANCHOR_USD = 800;

type Mode = 'off' | 'shadow' | 'on';
/** `anchor`: centavos USD · `null` = fila con veredicto pero sin ancla · `'none'` = sin fila de evidencia. */
type Anchor = number | null | 'none';

describe('E2E §PROVEEDORES-ANCLA', () => {
  let h: E2EHarness;
  let evidence: PriceEvidenceService;
  let pricing: PricingService;
  let admin: string;
  let supplier = '';
  let operator = '';
  let fx: Fixture;
  let prevMode: { valueJson: unknown } | null = null;
  let fxSpy: jest.SpyInstance;
  const mails: { to: string; text: string }[] = [];

  const A = (m: string, p: string, token: string, json?: unknown, headers?: Record<string, string>) => h.api(m as never, p, { token, json, headers });
  const code = (r: { body: any }) => r.body?.error?.code;
  const mode = async (m: Mode) => {
    await h.prisma.configSetting.upsert({ where: { key: 'price_evidence_mode' }, create: { key: 'price_evidence_mode', valueJson: m }, update: { valueJson: m } });
    evidence.resetCache();
  };

  async function setAnchor(c: { cardProductId: string }, anchor: Anchor) {
    await h.prisma.priceEvidence.deleteMany({ where: { cardProductId: c.cardProductId } });
    if (anchor === 'none') return;
    await h.prisma.priceEvidence.create({
      data: { cardProductId: c.cardProductId, finish: 'holofoil', lowUsdCents: ANCHOR_USD, midUsdCents: ANCHOR_USD, highUsdCents: ANCHOR_USD, marketUsdCents: 4000, verdict: 'sin_respaldo', verdictSince: new Date(), capturedDate: new Date(), buyAnchorUsdCents: anchor, sellOwnAnchorUsdCents: anchor },
    });
  }
  async function setRaw(cardId: string, cents: number | null) {
    await h.prisma.priceReference.deleteMany({ where: { cardId } });
    if (cents == null) return;
    await h.prisma.priceReference.create({
      data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'manual', priceMxnCents: cents, capturedDate: new Date(), isManualOverride: true, refKind: 'market' },
    });
  }
  let seq = 0;
  async function card(anchor: Anchor = ANCHOR_USD, raw: number | null = RAW) {
    seq += 1;
    const c = await addProduct(h.prisma, fx, `Ancla ${seq}`, ['holofoil']);
    await setRaw(c.cardId, raw);
    await setAnchor(c, anchor);
    return c;
  }
  const check = (cardId: string) => A('GET', `/admin/supply-requests/market-check?cardId=${cardId}&finish=holofoil`, admin);
  const post = (cardId: string, extra: Record<string, unknown> = {}, qty = 1) => A('POST', '/admin/supply-requests', admin, { cardId, finish: 'holofoil', minCondition: 'NM', qty, ...extra });
  const mk = async (cardId: string, extra: Record<string, unknown> = {}, qty = 1) => {
    const r = await post(cardId, extra, qty);
    expect([r.status, code(r)]).toEqual([201, undefined]);
    return r.body as any;
  };
  const patch = (id: string, body: unknown) => A('PATCH', `/admin/supply-requests/${id}`, admin, body);
  const get = (id: string) => A('GET', `/admin/supply-requests/${id}`, admin);
  const dbRequest = (id: string) => h.prisma.supplyRequest.findUniqueOrThrow({ where: { id } });

  async function wipeSupply() {
    const p = h.prisma;
    await p.inventoryItem.deleteMany({ where: { cardId: { in: fx.cardIds } } });
    await p.supplyPurchaseUnit.deleteMany({});
    await p.supplyPurchase.deleteMany({});
    await p.supplyOfferEvent.deleteMany({});
    await p.supplyOffer.deleteMany({});
    await p.supplySuggestion.deleteMany({});
    await p.supplyRequest.deleteMany({});
  }

  beforeAll(async () => {
    h = await E2EHarness.create((b) => b.overrideProvider(MAIL_PORT).useValue({ send: async (m: any) => { mails.push({ to: m.to, text: m.text }); return {}; } }));
    await seedE2E(h.prisma);
    evidence = h.app.get(PriceEvidenceService);
    pricing = h.app.get(PricingService);
    fxSpy = jest.spyOn(pricing, 'fxSnapshotSafe');
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    const email = 'prov-ancla@e2e.local';
    await A('POST', '/admin/suppliers/invite', admin, { businessName: 'Tienda Ancla', email });
    const token = decodeURIComponent(/token=([^\s&]+)/.exec([...mails].reverse().find((m) => m.to === email)!.text)![1]);
    const acc = await h.api('POST', '/auth/supplier/accept-invite', { json: { token, password: 'Proveedor123!' } });
    supplier = (acc.body as any).accessToken as string;
    expect(typeof supplier).toBe('string');
    prevMode = await h.prisma.configSetting.findUnique({ where: { key: 'price_evidence_mode' }, select: { valueJson: true } });
    fx = await newFixture(h.prisma, 'prov-ancla');
  });

  beforeEach(async () => {
    fxSpy.mockResolvedValue({ rate: 18, bufferPct: 3 });
    resetEvidenceSignal();
    await wipeSupply();
    await mode('on');
  });

  afterAll(async () => {
    const p = h?.prisma;
    if (p) {
      await wipeSupply();
      if (prevMode) await p.configSetting.update({ where: { key: 'price_evidence_mode' }, data: { valueJson: prevMode.valueJson as never } });
      else await p.configSetting.deleteMany({ where: { key: 'price_evidence_mode' } });
      await p.supplierInvite.deleteMany({});
      const sups = await p.supplier.findMany({ select: { userId: true } });
      await p.supplier.deleteMany({});
      await p.user.deleteMany({ where: { id: { in: sups.map((s) => s.userId!).filter(Boolean) } } });
      await cleanup(p, [fx]);
    }
    await h?.close();
  });

  // ─────────────────────────── 1, 2, 3: consulta, alta y edición ───────────────────────────

  it('1: consulta `marketCents`=`capCents`=14832, sugerido 10300; el alta por % publica 10300', async () => {
    const c = await card();
    const mc = await check(c.cardId);
    expect(mc.body).toMatchObject({ marketCents: CHECKED, capCents: CHECKED, hasMarket: true, priceBasis: 'checked', suggestedUnitCents: PCT_CHECKED });
    const r = await mk(c.cardId);
    expect(r).toMatchObject({ unitCents: PCT_CHECKED, marketCents: CHECKED, capCents: CHECKED, priceBasis: 'checked', aboveCap: false });
    expect((await get(r.id)).body).toMatchObject({ unitCents: PCT_CHECKED, priceBasis: 'checked' });
    const list = await A('GET', '/admin/supply-requests', admin);
    expect(list.body.data[0]).toMatchObject({ unitCents: PCT_CHECKED, marketCents: CHECKED, capCents: CHECKED, priceBasis: 'checked' });
  });

  it('2: alta y PATCH con fijo 14833 ⇒ 422 `ABOVE_CHECKED_CAP` y 0 escrituras; 14832 pasa', async () => {
    const c = await card();
    const over = await post(c.cardId, { fixedUnitCents: CHECKED + 1 });
    expect([over.status, code(over)]).toEqual([422, 'ABOVE_CHECKED_CAP']);
    expect(await h.prisma.supplyRequest.count()).toBe(0);
    const r = await mk(c.cardId, { fixedUnitCents: CHECKED });
    expect(r).toMatchObject({ unitCents: CHECKED, aboveCap: false });
    const before = await dbRequest(r.id);
    const p = await patch(r.id, { fixedUnitCents: CHECKED + 1, qtyWanted: 5 });
    expect([p.status, code(p)]).toEqual([422, 'ABOVE_CHECKED_CAP']);
    expect(await dbRequest(r.id)).toEqual(before);
    expect((await patch(r.id, { fixedUnitCents: CHECKED })).status).toBe(200);
  });

  it('2: una solicitud fija creada antes y ahora sobre el tope se ve con aviso (`aboveCap`)', async () => {
    const c = await card();
    await mode('shadow');
    const r = await mk(c.cardId, { fixedUnitCents: PCT_RAW });
    await mode('on');
    expect((await get(r.id)).body).toMatchObject({ unitCents: PCT_RAW, capCents: CHECKED, aboveCap: true });
  });

  it('3 (alta y PATCH): sin ancla ⇒ sin fijo 422 `NO_CHECKED_PRICE`; fijo 74160 pasa, 74161 no', async () => {
    const c = await card(null);
    expect((await check(c.cardId)).body).toMatchObject({ marketCents: null, hasMarket: false, capCents: RAW, priceBasis: 'unchecked', suggestedUnitCents: null });
    for (const extra of [{}, { pctBps: 5000 }]) {
      const r = await post(c.cardId, extra);
      expect([r.status, code(r)]).toEqual([422, 'NO_CHECKED_PRICE']);
    }
    const over = await post(c.cardId, { fixedUnitCents: RAW + 1 });
    expect([over.status, code(over)]).toEqual([422, 'ABOVE_MARKET_CAP']);
    expect(await h.prisma.supplyRequest.count()).toBe(0);
    const r = await mk(c.cardId, { fixedUnitCents: RAW });
    expect(r).toMatchObject({ unitCents: RAW, marketCents: null, capCents: RAW, priceBasis: 'unchecked', aboveCap: false });
    const before = await dbRequest(r.id);
    const p = await patch(r.id, { pctBps: 5000 });
    expect([p.status, code(p)]).toEqual([422, 'NO_CHECKED_PRICE']);
    expect(await dbRequest(r.id)).toEqual(before);
    expect((await patch(r.id, { qtyWanted: 4 })).status).toBe(200); // PATCH sin precio: como hoy
  });

  // ─────────────────────────── 3, 4, 5: la tienda, «Aceptar» y los acuerdos ───────────────────────────

  const offer = (requestId: string, qty = 1) => A('POST', `/supplier/requests/${requestId}/offers`, supplier, { qty, condition: 'NM' });
  const accept = (offerId: string) => A('POST', `/admin/supply-offers/${offerId}/respond`, admin, { action: 'accept' });
  const seen = async () => ((await A('GET', '/supplier/requests', supplier)).body.data as { id: string; unitCents: number }[]);
  const snapshot = async () => ({
    offers: await h.prisma.supplyOffer.findMany({ orderBy: { id: 'asc' } }),
    requests: await h.prisma.supplyRequest.findMany({ orderBy: { id: 'asc' } }),
    purchases: await h.prisma.supplyPurchase.count(),
    events: await h.prisma.supplyOfferEvent.count(),
  });
  const forbidden = ['priceBasis', 'capCents', 'capNowCents', 'marketCents', 'pctBps', 'pctOfMarketBps', 'aboveCap'];
  const noLeak = (body: unknown) => {
    const txt = JSON.stringify(body);
    for (const k of forbidden) expect(txt).not.toContain(k);
  };

  it('3 (tienda y aceptar): sin ancla la solicitud por % no se ve ni admite oferta o aceptación; al aparecer el ancla vuelve sin escrituras', async () => {
    const c = await card();
    const r = await mk(c.cardId, {}, 3);
    const o = await offer(r.id);
    expect([o.status, o.body.unitCents]).toEqual([201, PCT_CHECKED]);
    await setAnchor(c, null);
    const before = await snapshot();
    expect(await seen()).toEqual([]);
    expect((await get(r.id)).body).toMatchObject({ unitCents: null, marketCents: null, capCents: RAW, priceBasis: 'unchecked' });
    const acc = await accept(o.body.id);
    expect([acc.status, code(acc)]).toEqual([422, 'NO_CHECKED_PRICE']);
    await A('POST', `/supplier/offers/${o.body.id}/respond`, supplier, { action: 'withdraw' });
    const again = await offer(r.id);
    expect([again.status, code(again)]).toEqual([409, 'REQUEST_NOT_OPEN']);
    await setAnchor(c, ANCHOR_USD);
    expect(await seen()).toMatchObject([{ id: r.id, unitCents: PCT_CHECKED }]);
    expect((await dbRequest(r.id))).toEqual(before.requests[0]);
  });

  it('3: fija sobre el precio comprobado ⇒ oculta a la tienda y sin ofertas', async () => {
    const c = await card();
    await mode('shadow');
    const r = await mk(c.cardId, { fixedUnitCents: PCT_RAW });
    await mode('on');
    expect(await seen()).toEqual([]);
    const o = await offer(r.id);
    expect([o.status, code(o)]).toEqual([409, 'REQUEST_NOT_OPEN']);
  });

  it('4: oferta de 51900 creada en «Vigilando»; en «Activa» aceptar ⇒ 422, sin acuerdo ni reserva', async () => {
    const c = await card();
    await mode('shadow');
    const r = await mk(c.cardId, {}, 3);
    const o = await offer(r.id);
    expect([o.status, o.body.unitCents]).toEqual([201, PCT_RAW]);
    await mode('on');
    const listed = await A('GET', '/admin/supply-offers', admin);
    expect(listed.body.data[0]).toMatchObject({ unitCents: PCT_RAW, marketCents: CHECKED, capCents: CHECKED, priceBasis: 'checked', aboveCap: true, pctOfMarketBps: Math.round((PCT_RAW * 10000) / CHECKED) });
    expect((await get(r.id)).body.offers[0]).toMatchObject({ capCents: CHECKED, priceBasis: 'checked', aboveCap: true });
    const before = await snapshot();
    const acc = await accept(o.body.id);
    expect([acc.status, code(acc)]).toEqual([422, 'ABOVE_CHECKED_CAP']);
    expect(await snapshot()).toEqual(before);
  });

  it('4: una oferta bajo el tope se acepta con la regla de hoy y la respuesta trae la forma de admin', async () => {
    const c = await card();
    const r = await mk(c.cardId, {}, 3);
    const o = await offer(r.id);
    const acc = await accept(o.body.id);
    expect(acc.status).toBe(200);
    expect(acc.body.offer).toMatchObject({ unitCents: PCT_CHECKED, capCents: CHECKED, priceBasis: 'checked', aboveCap: false, pctOfMarketBps: Math.round((PCT_CHECKED * 10000) / CHECKED) });
    expect(acc.body.purchase).toMatchObject({ agreedUnitCents: PCT_CHECKED, capNowCents: null });
  });

  it('5: acuerdo previo de 51900: revisión y pago por 51900; `capNowCents`=14832 en admin y nada para la tienda', async () => {
    const c = await card();
    await mode('shadow');
    const r = await mk(c.cardId, {}, 1);
    const o = await offer(r.id);
    const acc = await accept(o.body.id);
    expect(acc.body.purchase).toMatchObject({ agreedUnitCents: PCT_RAW, capNowCents: null });
    const id = acc.body.purchase.id as string;
    await mode('on');
    const admins = async () => [(await A('GET', `/admin/supply-purchases/${id}`, operator)).body, (await A('GET', '/admin/supply-purchases', admin)).body.data[0]];
    for (const v of await admins()) expect(v).toMatchObject({ agreedUnitCents: PCT_RAW, capNowCents: CHECKED });
    noLeak((await A('GET', '/supplier/purchases', supplier)).body);
    noLeak((await A('GET', `/supplier/purchases/${id}`, supplier)).body);
    noLeak((await A('GET', '/supplier/offers', supplier)).body);
    noLeak((await A('GET', `/supplier/offers/${o.body.id}`, supplier)).body);
    const rec = await A('POST', `/admin/supply-purchases/${id}/receive`, operator, { units: [{ n: 1, condition: 'NM' }] });
    expect(rec.body).toMatchObject({ capNowCents: CHECKED });
    const ver = await A('POST', `/admin/supply-purchases/${id}/verify`, operator, { units: [{ n: 1, result: 'ok' }] });
    expect(ver.body).toMatchObject({ status: 'verified', payableCents: PCT_RAW, capNowCents: CHECKED });
    const paid = await A('POST', `/admin/supply-purchases/${id}/pay`, admin, { method: 'cash' });
    expect(paid.body).toMatchObject({ status: 'paid', payableCents: PCT_RAW, capNowCents: null });
  });

  it('la tienda no recibe campos nuevos en sus solicitudes ni ofertas', async () => {
    const c = await card();
    const r = await mk(c.cardId, {}, 3);
    noLeak((await A('GET', '/supplier/requests', supplier)).body);
    noLeak((await A('GET', `/supplier/requests/${r.id}`, supplier)).body);
    noLeak((await offer(r.id)).body);
  });
});
