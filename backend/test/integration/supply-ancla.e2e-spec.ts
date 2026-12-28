import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { MAIL_PORT } from '../../src/modules/mail/mail.port';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { PriceEvidenceService } from '../../src/modules/pricing/price-evidence.service';
import { SupplyExpiryService } from '../../src/modules/supply/supply-expiry.service';
import { SupplySuggestService } from '../../src/modules/supply/supply-suggest.service';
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
  let suggest: SupplySuggestService;
  let prevPublished: string[] = [];
  const DECK = 'e2e-prov-ancla';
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
    suggest = h.app.get(SupplySuggestService);
    prevPublished = (await h.prisma.metaDeck.findMany({ where: { published: true }, select: { id: true } })).map((d) => d.id);
    await h.prisma.metaDeck.updateMany({ where: { id: { in: prevPublished } }, data: { published: false } });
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
    await wipeDecks();
    await settings({ autoPublish: false, openBudgetCents: 500000, defaultPctBps: 7000 });
    await mode('on');
  });

  afterAll(async () => {
    const p = h?.prisma;
    if (p) {
      await wipeSupply();
      await wipeDecks();
      await p.metaDeck.updateMany({ where: { id: { in: prevPublished } }, data: { published: true } });
      await p.supplySettings.update({ where: { id: 'singleton' }, data: { autoPublish: false, openBudgetCents: 500000, defaultPctBps: 7000 } });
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
  const accept = (offerId: string, expectedUnitCents: number) => A('POST', `/admin/supply-offers/${offerId}/respond`, admin, { action: 'accept', expectedUnitCents });
  const seen = async () => ((await A('GET', '/supplier/requests', supplier)).body.data as { id: string; unitCents: number }[]);
  const snapshot = async () => ({
    offers: await h.prisma.supplyOffer.findMany({ orderBy: { id: 'asc' } }),
    requests: await h.prisma.supplyRequest.findMany({ orderBy: { id: 'asc' } }),
    purchases: await h.prisma.supplyPurchase.count(),
    events: await h.prisma.supplyOfferEvent.count(),
  });
  const forbidden = ['priceBasis', 'capCents', 'capNowCents', 'marketCents', 'pctBps', 'pctOfMarketBps', 'aboveCap', 'requestFixedPrice', 'payUnitCents', 'payTotalCents', 'acceptBlock'];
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
    const acc = await accept(o.body.id, PCT_CHECKED);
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
    const acc = await accept(o.body.id, PCT_RAW);
    expect([acc.status, code(acc)]).toEqual([422, 'ABOVE_CHECKED_CAP']);
    expect(await snapshot()).toEqual(before);
  });

  it('4: una oferta bajo el tope se acepta con la regla de hoy y la respuesta trae la forma de admin', async () => {
    const c = await card();
    const r = await mk(c.cardId, {}, 3);
    const o = await offer(r.id);
    const acc = await accept(o.body.id, PCT_CHECKED);
    expect(acc.status).toBe(200);
    expect(acc.body.offer).toMatchObject({ unitCents: PCT_CHECKED, capCents: CHECKED, priceBasis: 'checked', aboveCap: false, pctOfMarketBps: Math.round((PCT_CHECKED * 10000) / CHECKED) });
    expect(acc.body.purchase).toMatchObject({ agreedUnitCents: PCT_CHECKED, capNowCents: null });
  });

  it('5: acuerdo previo de 51900: revisión y pago por 51900; `capNowCents`=14832 en admin y nada para la tienda', async () => {
    const c = await card();
    await mode('shadow');
    const r = await mk(c.cardId, {}, 1);
    const o = await offer(r.id);
    const acc = await accept(o.body.id, PCT_RAW);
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

  // ─────────────────────────── 15, 16: ofertas en pausa (lo que los textos le prometen al dueño) ───────────────────────────

  const offerRows = async () => (await A('GET', '/admin/supply-offers', admin)).body.data as Record<string, unknown>[];

  it('15: `requestFixedPrice` en la oferta de admin (lista, detalle de la solicitud, aceptar y rechazar)', async () => {
    const c = await card();
    const r = await mk(c.cardId, {}, 3);
    const o = await offer(r.id);
    expect(await offerRows()).toMatchObject([{ id: o.body.id, requestFixedPrice: false }]);
    expect((await get(r.id)).body.offers).toMatchObject([{ requestFixedPrice: false }]);
    expect((await patch(r.id, { fixedUnitCents: CHECKED })).status).toBe(200);
    expect(await offerRows()).toMatchObject([{ id: o.body.id, requestFixedPrice: true }]);
    expect((await get(r.id)).body.offers).toMatchObject([{ requestFixedPrice: true }]);
    noLeak((await A('GET', '/supplier/offers', supplier)).body);
    noLeak((await A('GET', `/supplier/offers/${o.body.id}`, supplier)).body);
    const rej = await A('POST', `/admin/supply-offers/${o.body.id}/respond`, admin, { action: 'reject' });
    expect(rej.body.offer).toMatchObject({ status: 'rejected', requestFixedPrice: true });
    const again = await offer(r.id);
    expect((await accept(again.body.id, CHECKED)).body.offer).toMatchObject({ status: 'accepted', requestFixedPrice: true });
  });

  for (const [name, pause] of [
    ['sin precio comprobado', async (c: { cardId: string; cardProductId: string }) => setAnchor(c, null)],
    ['sin precio de mercado', async (c: { cardId: string; cardProductId: string }) => setRaw(c.cardId, null)],
  ] as const) {
    it(`15: oferta en pausa (${name}); con precio fijo, al aceptar se paga el fijo y no el de la oferta`, async () => {
      const FIXED = 20000;
      const c = await card();
      const r = await mk(c.cardId, {}, 3);
      const o = await offer(r.id);
      expect([o.status, o.body.unitCents]).toEqual([201, PCT_CHECKED]);
      await pause(c);
      expect(await offerRows()).toMatchObject([{ marketCents: null, aboveCap: false, requestFixedPrice: false }]);
      expect([(await accept(o.body.id, PCT_CHECKED)).status, await h.prisma.supplyPurchase.count()]).toEqual([422, 0]);
      expect((await patch(r.id, { fixedUnitCents: FIXED })).status).toBe(200);
      expect(await offerRows()).toMatchObject([{ unitCents: PCT_CHECKED, marketCents: null, aboveCap: false, requestFixedPrice: true }]);
      const acc = await accept(o.body.id, FIXED);
      expect(acc.status).toBe(200);
      expect(acc.body.offer).toMatchObject({ unitCents: FIXED });
      expect(acc.body.purchase).toMatchObject({ agreedUnitCents: FIXED });
      expect(await h.prisma.supplyPurchase.findFirstOrThrow({})).toMatchObject({ agreedUnitCents: FIXED });
    });
  }

  for (const m of ['off', 'shadow'] as const) {
    it(`16: \`${m}\`: el mercado baja y la solicitud fija sobre el tope deja de verse para la tienda`, async () => {
      await mode(m);
      const c = await card();
      const r = await mk(c.cardId, { fixedUnitCents: RAW });
      expect(await seen()).toMatchObject([{ id: r.id, unitCents: RAW }]);
      await setRaw(c.cardId, RAW - 100);
      expect((await get(r.id)).body).toMatchObject({ aboveCap: true, capCents: RAW - 100 });
      expect(await seen()).toEqual([]);
      expect((await A('GET', `/supplier/requests/${r.id}`, supplier)).status).toBe(404);
      const o = await offer(r.id);
      expect([o.status, code(o)]).toEqual([409, 'REQUEST_NOT_OPEN']);
    });
  }

  // ─────────────────────────── 17, 18 (§8): «Aceptar» paga lo que se ve ───────────────────────────

  const respond = (offerId: string, body: unknown) => A('POST', `/admin/supply-offers/${offerId}/respond`, admin, body);
  /** Las filas que aceptar podría escribir: oferta, solicitud, acuerdo, evento y bitácora. */
  const written = async () => ({ ...(await snapshot()), audit: await h.prisma.auditLog.count() });
  const shown = async (requestId: string) => [(await offerRows())[0], (await get(requestId)).body.offers[0]];
  const NONE = { payUnitCents: null, payTotalCents: null, acceptBlock: null };

  for (const fixed of [14000, 500]) {
    it(`17: oferta de 10300 y solicitud fija después en ${fixed}: se ve antes, se confirma y el acuerdo nace en eso`, async () => {
      const c = await card();
      const r = await mk(c.cardId, {}, 3);
      const o = await offer(r.id, 2);
      for (const v of await shown(r.id)) expect(v).toMatchObject({ unitCents: PCT_CHECKED, payUnitCents: PCT_CHECKED, payTotalCents: 2 * PCT_CHECKED, acceptBlock: null });
      expect((await patch(r.id, { fixedUnitCents: fixed })).status).toBe(200);
      for (const v of await shown(r.id)) expect(v).toMatchObject({ unitCents: PCT_CHECKED, totalCents: 2 * PCT_CHECKED, payUnitCents: fixed, payTotalCents: 2 * fixed, acceptBlock: null });
      const before = await written();
      for (const bad of [{}, { expectedUnitCents: null }, { expectedUnitCents: 0 }, { expectedUnitCents: String(fixed) }, { expectedUnitCents: fixed + 0.5 }]) {
        const res = await respond(o.body.id, { action: 'accept', ...bad });
        expect([bad, res.status, code(res)]).toEqual([bad, 400, 'VALIDATION_ERROR']);
      }
      for (const stale of [PCT_CHECKED, fixed - 1, fixed + 1]) {
        const res = await accept(o.body.id, stale);
        expect([stale, res.status, code(res)]).toEqual([stale, 409, 'SUPPLY_PRICE_CHANGED']);
      }
      expect(await written()).toEqual(before);
      const ok = await accept(o.body.id, fixed);
      expect(ok.status).toBe(200);
      expect(ok.body.offer).toMatchObject({ status: 'accepted', unitCents: fixed, ...NONE });
      expect(ok.body.purchase).toMatchObject({ agreedUnitCents: fixed, totalCents: 2 * fixed });
      for (const v of await shown(r.id)) expect(v).toMatchObject(NONE);
    });
  }

  type Blocked = { c: { cardId: string; cardProductId: string }; requestId: string };
  const blocks: [string, string, number | null, boolean, () => Promise<Blocked & { offerId: string }>][] = [
    ['oferta bajo el tope, fija arriba del comprobado', 'ABOVE_CHECKED_CAP', 40000, false, async () => {
      const c = await card();
      const r = await mk(c.cardId, {}, 3);
      const o = await offer(r.id);
      await mode('shadow');
      await patch(r.id, { fixedUnitCents: 40000 });
      await mode('on');
      return { c, requestId: r.id, offerId: o.body.id };
    }],
    ['oferta bajo el tope, fija arriba del mercado que bajó', 'ABOVE_MARKET_CAP', RAW, false, async () => {
      await mode('off');
      const c = await card();
      const r = await mk(c.cardId, {}, 3);
      const o = await offer(r.id);
      await patch(r.id, { fixedUnitCents: RAW });
      await setRaw(c.cardId, 60000);
      return { c, requestId: r.id, offerId: o.body.id };
    }],
    ['oferta arriba del tope comprobado', 'ABOVE_CHECKED_CAP', PCT_CHECKED, true, async () => {
      await mode('shadow');
      const c = await card();
      const r = await mk(c.cardId, {}, 3);
      const o = await offer(r.id);
      await mode('on');
      return { c, requestId: r.id, offerId: o.body.id };
    }],
    ['por % sin precio comprobado', 'NO_CHECKED_PRICE', null, false, async () => {
      const c = await card();
      const r = await mk(c.cardId, {}, 3);
      const o = await offer(r.id);
      await setAnchor(c, null);
      return { c, requestId: r.id, offerId: o.body.id };
    }],
    ['por % sin precio de mercado', 'NO_MARKET', null, false, async () => {
      const c = await card();
      const r = await mk(c.cardId, {}, 3);
      const o = await offer(r.id);
      await setRaw(c.cardId, null);
      return { c, requestId: r.id, offerId: o.body.id };
    }],
  ];
  for (const [name, block, pay, aboveCap, arrange] of blocks) {
    it(`18: ${name} ⇒ \`acceptBlock\` ${block} = código del POST, 0 escrituras`, async () => {
      const { requestId, offerId } = await arrange();
      for (const v of await shown(requestId)) expect(v).toMatchObject({ payUnitCents: pay, payTotalCents: pay, acceptBlock: block, aboveCap });
      const before = await written();
      // El motivo de bloqueo manda sobre «el precio cambió»: cualquier precio confirmado recibe el mismo código que la lista.
      for (const expected of [pay ?? PCT_CHECKED, 1]) {
        const res = await accept(offerId, expected);
        expect([res.status, code(res)]).toEqual([422, block]);
      }
      expect(await written()).toEqual(before);
    });
  }

  it('17: rechazar no pide precio visto, y la rechazada ya no trae precio a pagar', async () => {
    const c = await card();
    const r = await mk(c.cardId, {}, 3);
    const o = await offer(r.id);
    const rej = await respond(o.body.id, { action: 'reject' });
    expect(rej.status).toBe(200);
    expect(rej.body.offer).toMatchObject(NONE);
    expect((await offerRows())[0]).toMatchObject(NONE);
  });

  // Una oferta `open` puede quedar sobre una solicitud cubierta o vencida: `acceptBlock` lo anuncia (§8, criterio 19).
  for (const [name, expected, arrange] of [
    ['cubierta (todo reservado)', 'COVERED', async (requestId: string) => {
      await h.prisma.supplyRequest.update({ where: { id: requestId }, data: { qtyReserved: 2, status: 'filled' } });
    }],
    ['cubierta al bajar la cantidad', 'COVERED', async (requestId: string) => {
      await h.prisma.supplyRequest.update({ where: { id: requestId }, data: { qtyReserved: 1 } });
      expect((await patch(requestId, { qtyWanted: 1 })).body).toMatchObject({ status: 'filled' });
    }],
    ['vencida antes de que corra el job', 'INVALID_STATE', async (requestId: string) => {
      await h.prisma.supplyRequest.update({ where: { id: requestId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    }],
  ] as const) {
    it(`Paso 0: solicitud ${name} con oferta abierta ⇒ aceptar ${expected} sin escrituras`, async () => {
      const c = await card();
      const r = await mk(c.cardId, {}, 2);
      const o = await offer(r.id);
      await arrange(r.id);
      expect((await offerRows())[0]).toMatchObject({ status: 'open', payUnitCents: PCT_CHECKED, acceptBlock: expected });
      const before = await written();
      const res = await accept(o.body.id, PCT_CHECKED);
      expect([res.status, code(res)]).toEqual([409, expected]);
      expect(await written()).toEqual(before);
    });
  }

  // ─────────────────────────── 19 (§8): la oferta abierta que ya no cabe también bloquea «Aceptar» ───────────────────────────

  const past = () => new Date(Date.now() - 1000);
  const dbOfferPast = (id: string) => h.prisma.supplyOffer.update({ where: { id }, data: { expiresAt: past() } });
  const dbRequestSet = (id: string, data: Record<string, unknown>) => h.prisma.supplyRequest.update({ where: { id }, data });
  const rowFor = async (requestId: string, offerId: string) => [
    (await offerRows()).find((x) => x.id === offerId),
    (await get(requestId)).body.offers.find((x: { id: string }) => x.id === offerId),
  ];
  let rival = '';
  /** Otra tienda (la base admite una sola oferta viva por tienda y solicitud). */
  const rivalToken = async () => {
    if (rival) return rival;
    const email = 'prov-ancla-2@e2e.local';
    await A('POST', '/admin/suppliers/invite', admin, { businessName: 'Tienda Ancla Dos', email });
    const token = decodeURIComponent(/token=([^\s&]+)/.exec([...mails].reverse().find((m) => m.to === email)!.text)![1]);
    const acc = await h.api('POST', '/auth/supplier/accept-invite', { json: { token, password: 'Proveedor123!' } });
    rival = (acc.body as any).accessToken as string;
    return rival;
  };
  /** La oferta de la otra tienda, aceptada de verdad: reserva sus piezas y nace el acuerdo. */
  const coverWithAnother = async (requestId: string, qty: number) => {
    const other = await A('POST', `/supplier/requests/${requestId}/offers`, await rivalToken(), { qty, condition: 'NM' });
    expect(other.status).toBe(201);
    const res = await accept(other.body.id, PCT_CHECKED);
    expect(res.status).toBe(200);
    return res.body.purchase.id as string;
  };
  type Ids = { requestId: string; offerId: string };
  /** [caso, código, estado HTTP, piezas pedidas, piezas de la oferta, cómo se llega] */
  const stale: [string, string, number, number, number, (x: Ids) => Promise<unknown>][] = [
    ['cubierta por la oferta de otro acuerdo', 'COVERED', 409, 2, 1, (x) => coverWithAnother(x.requestId, 2)],
    ['aún `open` con menos piezas abiertas que las de la oferta', 'COVERED', 409, 2, 2, async (x) => {
      await coverWithAnother(x.requestId, 1);
      expect((await dbRequest(x.requestId)).status).toBe('open');
    }],
    ['pasada de su fecha y sin barrer', 'INVALID_STATE', 409, 2, 1, (x) => dbRequestSet(x.requestId, { expiresAt: past() })],
    ['marcada `expired`', 'INVALID_STATE', 409, 2, 1, (x) => dbRequestSet(x.requestId, { status: 'expired' })],
    ['cerrada', 'INVALID_STATE', 409, 2, 1, (x) => dbRequestSet(x.requestId, { status: 'closed' })],
    ['vencida y además cubierta (manda la vencida)', 'INVALID_STATE', 409, 2, 1, (x) => dbRequestSet(x.requestId, { status: 'filled', qtyReserved: 2, expiresAt: past() })],
    ['viva, con la oferta pasada de su fecha y sin barrer', 'OFFER_EXPIRED', 410, 2, 1, (x) => dbOfferPast(x.offerId)],
    ['vencida y oferta vencida (manda la oferta)', 'OFFER_EXPIRED', 410, 2, 1, async (x) => {
      await dbRequestSet(x.requestId, { status: 'filled', qtyReserved: 2, expiresAt: past() });
      await dbOfferPast(x.offerId);
    }],
  ];
  for (const [name, block, status, wanted, qty, arrange] of stale) {
    for (const [priceName, fixedCents] of [['precio dentro del tope', null], ['precio además arriba del tope', 40000]] as const) {
      it(`19: solicitud ${name}; ${priceName} ⇒ \`acceptBlock\` ${block} = código del POST, 0 escrituras`, async () => {
        const c = await card();
        const r = await mk(c.cardId, {}, wanted);
        const o = await offer(r.id, qty);
        const ids = { requestId: r.id as string, offerId: o.body.id as string };
        await arrange(ids);
        // Una solicitud cubierta o vencida ya no se edita: el precio se pone por la base.
        if (fixedCents != null) await dbRequestSet(r.id, { fixedCents });
        const pay = fixedCents ?? PCT_CHECKED;
        for (const v of await rowFor(ids.requestId, ids.offerId)) {
          expect(v).toMatchObject({ status: 'open', payUnitCents: pay, payTotalCents: qty * pay, acceptBlock: block, aboveCap: false });
        }
        const before = await written();
        for (const expected of [pay, 1]) {
          const res = await accept(ids.offerId, expected);
          expect([res.status, code(res)]).toEqual([status, block]);
        }
        expect(await written()).toEqual(before);
      });
    }
  }

  const releases: [string, (purchaseId: string) => Promise<unknown>][] = [
    ['verificar sin haber recibido nada', async (id) => {
      expect((await A('POST', `/admin/supply-purchases/${id}/receive`, admin, { units: [] }, { 'idempotency-key': `rcv-${id}` })).status).toBe(200);
      expect((await A('POST', `/admin/supply-purchases/${id}/verify`, admin, { units: [] }, { 'idempotency-key': `ver-${id}` })).status).toBe(200);
    }],
    ['el job cancela el acuerdo no recogido', async (id) => {
      await h.prisma.supplyPurchase.update({ where: { id }, data: { pickupDueAt: past() } });
      expect(await h.app.get(SupplyExpiryService).run()).toMatchObject({ purchases: 1 });
    }],
  ];
  for (const [name, release] of releases) {
    it(`19: al liberarse la reserva (${name}) la oferta que seguía abierta vuelve a ser aceptable`, async () => {
      const c = await card();
      const r = await mk(c.cardId, {}, 2);
      const o = await offer(r.id);
      const purchaseId = await coverWithAnother(r.id, 2);
      for (const v of await rowFor(r.id, o.body.id)) expect(v).toMatchObject({ acceptBlock: 'COVERED' });
      await release(purchaseId);
      for (const v of await rowFor(r.id, o.body.id)) expect(v).toMatchObject({ status: 'open', payUnitCents: PCT_CHECKED, acceptBlock: null });
      const res = await accept(o.body.id, PCT_CHECKED);
      expect(res.status).toBe(200);
      expect(res.body.purchase).toMatchObject({ agreedUnitCents: PCT_CHECKED, qty: 1 });
      expect(await h.prisma.supplyPurchase.count({ where: { status: 'agreed' } })).toBe(1);
    });
  }

  it('Paso 0: «Cerrar solicitud» vence sus ofertas abiertas', async () => {
    const c = await card();
    const r = await mk(c.cardId, {}, 3);
    await offer(r.id);
    expect((await patch(r.id, { status: 'closed' })).status).toBe(200);
    expect((await offerRows())[0]).toMatchObject({ status: 'expired', ...NONE });
  });

  // ─────────────────────────── 6, 7, 8: sugeridas, publicar a mano y cupo abierto ───────────────────────────

  async function wipeDecks() {
    const p = h.prisma;
    const decks = await p.metaDeck.findMany({ where: { slug: { startsWith: DECK } }, select: { id: true } });
    const ids = decks.map((d) => d.id);
    await p.metaDeckCard.deleteMany({ where: { list: { deckId: { in: ids } } } });
    await p.metaDeck.updateMany({ where: { id: { in: ids } }, data: { currentListId: null } });
    await p.metaDeckList.deleteMany({ where: { deckId: { in: ids } } });
    await p.metaDeck.deleteMany({ where: { id: { in: ids } } });
  }
  /** Un deck publicado que pide `qty` de cada carta (puesto 6 ⇒ ×1). */
  async function deck(cardIds: string[], qty = 2) {
    seq += 1;
    const slug = `${DECK}-${seq}`;
    const d = await h.prisma.metaDeck.create({ data: { slug, name: slug, rank: 6, published: true } });
    const list = await h.prisma.metaDeckList.create({ data: { deckId: d.id, formatLabel: 'E2E', activeMarksSnapshot: {} } });
    await h.prisma.metaDeck.update({ where: { id: d.id }, data: { currentListId: list.id } });
    for (const cardId of cardIds) {
      await h.prisma.metaDeckCard.create({ data: { listId: list.id, rawName: cardId, rawSetCode: 'PA', rawNumber: '1', quantity: qty, group: 'pokemon', matchStatus: 'matched', matchedCardId: cardId } });
    }
  }
  const settings = (patchBody: { autoPublish?: boolean; openBudgetCents?: number; defaultPctBps?: number }) =>
    h.prisma.supplySettings.update({ where: { id: 'singleton' }, data: patchBody });
  const rowOf = (cardId: string) => h.prisma.supplySuggestion.findFirstOrThrow({ where: { cardId }, orderBy: { createdAt: 'desc' } });
  const listed = async (cardId: string) => (await A('GET', '/admin/supply-suggestions?pageSize=100', admin)).body.data.find((x: any) => x.card.cardId === cardId);
  let key = 0;
  const publish = (id: string) => A('POST', `/admin/supply-suggestions/${id}/publish`, admin, {}, { 'idempotency-key': `ancla-${++key}-${Date.now()}` });
  const exposure = async () => (await A('GET', '/admin/supply-settings', admin)).body.openExposureCents as number;

  it('6: publicación sola: publica en 10300; sin ancla ⇒ `unverified`, 0 solicitudes, y a mano ⇒ 409', async () => {
    const good = await card();
    const bare = await card(null);
    await deck([good.cardId, bare.cardId]);
    await settings({ autoPublish: true });
    const out = await suggest.run();
    expect(out).toMatchObject({ published: 1, skipped: 1 });
    const requests = await h.prisma.supplyRequest.findMany({});
    expect(requests.map((r) => r.cardId)).toEqual([good.cardId]);
    expect(await rowOf(good.cardId)).toMatchObject({ status: 'published', unitCents: PCT_CHECKED, marketCents: CHECKED });
    expect((await get(requests[0].id)).body).toMatchObject({ unitCents: PCT_CHECKED });
    expect(await listed(good.cardId)).toMatchObject({ status: 'published', unitCents: PCT_CHECKED, marketCents: CHECKED, priceBasis: null });
    expect(await rowOf(bare.cardId)).toMatchObject({ status: 'skipped', skipReason: 'unverified', unitCents: null, marketCents: null });
    expect(await listed(bare.cardId)).toMatchObject({ skipReason: 'unverified', unitCents: null, marketCents: null, priceBasis: 'unchecked' });
    const manual = await publish((await rowOf(bare.cardId)).id);
    expect([manual.status, code(manual), manual.body.error.details]).toEqual([409, 'QUARANTINED', { skipReason: 'unverified' }]);
    expect(await h.prisma.supplyRequest.count()).toBe(1);
    // La pausa se levanta sola cuando aparece el precio comprobado.
    await setAnchor(bare, ANCHOR_USD);
    expect(await listed(bare.cardId)).toMatchObject({ unitCents: PCT_CHECKED, marketCents: CHECKED, priceBasis: 'checked' });
    expect((await publish((await rowOf(bare.cardId)).id)).body).toMatchObject({ unitCents: PCT_CHECKED, priceBasis: 'checked' });
  });

  it('6: con el acabado de hoy en pausa no se salta a otro acabado que cueste más', async () => {
    seq += 1;
    const c = await addProduct(h.prisma, fx, `Ancla ${seq}`, ['normal', 'holofoil']);
    await h.prisma.card.update({ where: { id: c.cardId }, data: { availableFinishes: ['normal', 'holofoil'] } });
    await setRaw(c.cardId, RAW); // holofoil, más caro y sin evidencia
    await h.prisma.priceReference.create({ data: { cardId: c.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'manual', priceMxnCents: 1500, capturedDate: new Date(), isManualOverride: true, refKind: 'market' } });
    await h.prisma.priceEvidence.create({ data: { cardProductId: c.cardProductId, finish: 'normal', marketUsdCents: 81, verdict: 'sin_verificar', verdictSince: new Date(), capturedDate: new Date(), buyAnchorUsdCents: null } });
    await deck([c.cardId]);
    await settings({ autoPublish: true });
    await suggest.run();
    expect(await h.prisma.supplyRequest.count()).toBe(0);
    expect(await rowOf(c.cardId)).toMatchObject({ finish: 'normal', status: 'skipped', skipReason: 'unverified' });
  });

  it('7: solicitud manual por % sin ancla ni sugerida previa cuenta 51900×piezas en el cupo (nunca 0)', async () => {
    const c = await card();
    await mk(c.cardId, {}, 3);
    expect(await exposure()).toBe(PCT_CHECKED * 3);
    await setAnchor(c, null);
    expect(await exposure()).toBe(PCT_RAW * 3);
    // Y con la publicación sola: ese cupo ya ocupado no deja publicar otra.
    const other = await card();
    await deck([other.cardId], 1);
    await settings({ autoPublish: true, openBudgetCents: PCT_RAW * 3 + PCT_CHECKED - 1 });
    expect(await suggest.run()).toMatchObject({ published: 0, budgetSkipped: 1 });
  });

  it('8: sugerida `draft` creada antes del cambio se lee en 10300 sin correr el job', async () => {
    const c = await card();
    await deck([c.cardId]);
    await mode('shadow');
    await suggest.run();
    expect(await rowOf(c.cardId)).toMatchObject({ status: 'draft', unitCents: PCT_RAW, marketCents: RAW });
    expect(await listed(c.cardId)).toMatchObject({ unitCents: PCT_RAW, marketCents: RAW, priceBasis: 'market' });
    await mode('on');
    expect(await listed(c.cardId)).toMatchObject({ status: 'draft', unitCents: PCT_CHECKED, marketCents: CHECKED, priceBasis: 'checked' });
    expect(await rowOf(c.cardId)).toMatchObject({ unitCents: PCT_RAW }); // el GET no escribe
    const id = (await rowOf(c.cardId)).id;
    const pub = await reads(() => publish(id));
    expect([pub.out.body.unitCents, pub.readers]).toEqual([PCT_CHECKED, 1]); // criterio 12: publicar a mano también lee una vez
  });

  it('8: una sugerida `skipped` por `market_jump` se lee sin precio por pieza', async () => {
    const c = await card();
    await deck([c.cardId]);
    await mode('shadow');
    await suggest.run();
    // La cuarentena por salto, tal como la deja la corrida: sin precio por pieza y con el mercado guardado.
    await h.prisma.supplySuggestion.updateMany({ where: { cardId: c.cardId }, data: { status: 'skipped', skipReason: 'market_jump', unitCents: null } });
    expect(await listed(c.cardId)).toMatchObject({ skipReason: 'market_jump', unitCents: null, marketCents: RAW, priceBasis: 'market' });
    await mode('on');
    expect(await listed(c.cardId)).toMatchObject({ status: 'skipped', skipReason: 'market_jump', unitCents: null, marketCents: CHECKED, priceBasis: 'checked' });
  });

  // ─────────────────────────── 9, 10, 11, 12 en las superficies ───────────────────────────

  /** Cuenta las lecturas de `PriceEvidence` y las llamadas a `readerForCards` que hace `fn`. */
  async function reads<T>(fn: () => Promise<T>): Promise<{ n: number; readers: number; out: T }> {
    evidence.resetCache();
    const spies = (['findMany', 'findUnique', 'findFirst', 'count'] as const).map((m) => jest.spyOn(h.prisma.priceEvidence, m));
    const reader = jest.spyOn(evidence, 'readerForCards');
    try {
      const out = await fn();
      return { n: spies.reduce((a, s) => a + s.mock.calls.length, 0), readers: reader.mock.calls.length, out };
    } finally {
      spies.forEach((s) => s.mockRestore());
      reader.mockRestore();
    }
  }

  for (const m of ['off', 'shadow'] as const) {
    it(`9: \`${m}\`: como hoy (más \`priceBasis:'market'\` y \`capNowCents:null\`) y 0 lecturas de \`PriceEvidence\``, async () => {
      await mode(m);
      const c = await card(null); // con fila de evidencia sin ancla: en «Activa» pausaría
      const d = await card();
      await deck([d.cardId]);
      const r = await reads(async () => {
        const mc = (await check(c.cardId)).body;
        const req = await mk(c.cardId, {}, 3);
        await patch(req.id, { pctBps: 7000 });
        const o = await offer(req.id);
        const offers = (await A('GET', '/admin/supply-offers', admin)).body.data;
        const acc = (await accept(o.body.id, PCT_RAW)).body;
        const purchases = (await A('GET', '/admin/supply-purchases', admin)).body.data;
        await suggest.run();
        return { mc, req, offers, acc, purchases, row: await listed(d.cardId), exp: await exposure(), shop: await seen() };
      });
      expect(r.n).toBe(0);
      expect(r.out.mc).toMatchObject({ marketCents: RAW, capCents: RAW, priceBasis: 'market', suggestedUnitCents: PCT_RAW });
      expect(r.out.req).toMatchObject({ unitCents: PCT_RAW, marketCents: RAW, capCents: RAW, priceBasis: 'market' });
      expect(r.out.offers[0]).toMatchObject({ unitCents: PCT_RAW, marketCents: RAW, capCents: RAW, priceBasis: 'market', aboveCap: false, pctOfMarketBps: Math.round((PCT_RAW * 10000) / RAW) });
      expect(r.out.acc.purchase).toMatchObject({ agreedUnitCents: PCT_RAW, capNowCents: null });
      expect(r.out.purchases[0]).toMatchObject({ capNowCents: null });
      expect(r.out.row).toMatchObject({ unitCents: PCT_RAW, marketCents: RAW, priceBasis: 'market' });
    });
  }

  it('10: «Activa» sin fila de evidencia ⇒ como hoy; sin crudo (aunque haya ancla) ⇒ precio fijo, como hoy', async () => {
    const plain = await card('none');
    expect((await check(plain.cardId)).body).toMatchObject({ marketCents: RAW, capCents: RAW, priceBasis: 'market', suggestedUnitCents: PCT_RAW });
    const noRaw = await card(ANCHOR_USD, null);
    expect((await check(noRaw.cardId)).body).toMatchObject({ marketCents: null, capCents: null, hasMarket: false });
    const r = await post(noRaw.cardId);
    expect([r.status, code(r)]).toEqual([422, 'FIXED_PRICE_REQUIRED']);
    expect((await mk(noRaw.cardId, { fixedUnitCents: PCT_RAW })).unitCents).toBe(PCT_RAW);
  });

  const breakTable = async () => {
    await h.prisma.$executeRawUnsafe('ALTER TABLE "PriceEvidence" RENAME TO "PriceEvidence_roto"');
    evidence.resetCache();
    resetEvidenceSignal();
  };
  const repairTable = () => h.prisma.$executeRawUnsafe('ALTER TABLE IF EXISTS "PriceEvidence_roto" RENAME TO "PriceEvidence"');

  for (const fail of ['tabla ilegible', 'sin tipo de cambio'] as const) {
    it(`11: ${fail} ⇒ como «sin precio comprobado», con señal y sin 500`, async () => {
      const c = await card();
      const req = await mk(c.cardId, {}, 3);
      const o = await offer(req.id);
      await deck([(await card()).cardId]);
      const signal = jest.spyOn(evidence, 'signalUnreadable');
      if (fail === 'tabla ilegible') await breakTable();
      else fxSpy.mockResolvedValue(null);
      try {
        const mc = await check(c.cardId);
        expect([mc.status, mc.body.marketCents, mc.body.capCents, mc.body.priceBasis]).toEqual([200, null, RAW, 'unchecked']);
        const alta = await post(c.cardId);
        expect([alta.status, code(alta)]).toEqual([422, 'NO_CHECKED_PRICE']);
        const acc = await accept(o.body.id, PCT_CHECKED);
        expect([acc.status, code(acc)]).toEqual([422, 'NO_CHECKED_PRICE']);
        const shop = await A('GET', '/supplier/requests', supplier);
        expect([shop.status, shop.body.data]).toEqual([200, []]);
        for (const path of ['/admin/supply-requests', `/admin/supply-requests/${req.id}`, '/admin/supply-offers', '/admin/supply-suggestions', '/admin/supply-settings', '/admin/supply-purchases']) {
          expect([path, (await A('GET', path, admin)).status]).toEqual([path, 200]);
        }
        expect(await suggest.run()).toMatchObject({ drafts: 0, published: 0, skipped: 1 });
        expect(signal).toHaveBeenCalledWith('compra', expect.any(Error));
      } finally {
        await repairTable();
        signal.mockRestore();
      }
    });
  }

  it('12: una lista de N filas llama UNA vez a `readerForCards`', async () => {
    const cards = [await card(), await card(), await card()];
    const ids: string[] = [];
    for (const c of cards) ids.push((await mk(c.cardId, {}, 3)).id);
    for (const id of ids) await offer(id);
    await deck(cards.map((c) => c.cardId), 4);
    await suggest.run();
    for (const path of ['/admin/supply-requests', '/admin/supply-offers', '/admin/supply-suggestions', `/admin/supply-requests/${ids[0]}`, '/admin/supply-settings']) {
      const r = await reads(() => A('GET', path, admin));
      expect([path, r.out.status, r.readers]).toEqual([path, 200, 1]);
    }
    const shop = await reads(() => A('GET', '/supplier/requests', supplier));
    expect([shop.out.body.total, shop.readers]).toEqual([3, 1]);
    for (const o of (await A('GET', '/admin/supply-offers', admin)).body.data) await accept(o.id, PCT_CHECKED);
    await mode('shadow');
    await mode('on');
    const pur = await reads(() => A('GET', '/admin/supply-purchases', admin));
    expect([pur.out.body.data.length, pur.readers]).toEqual([3, 1]);
  });
});
