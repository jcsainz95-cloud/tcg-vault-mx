import { randomUUID } from 'crypto';
/**
 * §BALL — COTIZADOR Y BUYLIST DE LA VERSIÓN CON PATRÓN, POR HTTP, CONTRA POSTGRES REAL (API_CONTRACT_BALL §4; BALL-10, BALL-11).
 * «Te pagamos» de la versión = curva sobre SU mercado (precio de su producto, no el de la reverse base); español = castigo UNA vez y luego curva;
 * ciclo solicitud ⇒ oferta ⇒ recepción ⇒ pieza con el `cardProductId` del patrón. Propiedad: backend.
 */
import { E2EHarness } from './helpers/e2e-app';
import { alignLineIds } from './helpers/align-lines';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { DEFAULT_PRICING_CURVE, resolveBuyFromCurve } from '../../src/common/pricing-curve';

jest.setTimeout(180_000);

const CLABE = '012345678901234567';
const DIALS = [
  'buylist_spanish_enabled', 'buylist_spanish_penalty_pct', 'buylist_league_enabled', 'buylist_cap_per_month_cents', 'buylist_cap_per_request_cents',
  'buylist_minimum_request_cents', 'buylist_minimum_offer_net_cents', 'buylist_shipping_fee_cents', 'buylist_operator_offer_cap_cents', 'ine_threshold_cents',
] as const;
const curveOf = (market: number) => resolveBuyFromCurve(market, DEFAULT_PRICING_CURVE).cents as number;

describe('E2E — §BALL cotizador y buylist con patrón', () => {
  let h: E2EHarness;
  let customer: string;
  let operator: string;
  let admin: string;
  let customerUserId: string;
  let addressId: string;
  let setId = '';
  let spy: jest.SpyInstance;
  const run = randomUUID().slice(0, 8);
  const prev: Record<string, unknown> = {};
  const cardIds: string[] = [];
  const converted: string[] = [];
  let pid = 830_000_000 + Math.floor(Math.random() * 60_000_000);
  const today = () => new Date(new Date().toISOString().slice(0, 10));
  const err = (r: { body: unknown }) => (r.body as { error: { code: string; details?: Record<string, any> } }).error;
  const setDial = (key: string, value: unknown) => h.prisma.configSetting.upsert({ where: { key }, update: { valueJson: value as never }, create: { key, valueJson: value as never } });

  /** Eevee con reverse base (`baseRev`) y un patrón Poke Ball cuyo mercado TCGCSV es «holofoil» (`pokeMkt`), en centavos MXN. */
  async function eevee(baseRev: number, pokeMkt: number | null) {
    const c = await h.prisma.card.create({
      data: { externalId: `bb-${run}-${cardIds.length}`, setId, name: `Eevee BB ${run} ${cardIds.length}`, number: `${cardIds.length + 1}`, rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal', 'reverse_holo'] },
    });
    cardIds.push(c.id);
    const base = await h.prisma.cardProduct.create({ data: { cardId: c.id, tcgplayerProductId: (pid += 1), kind: 'set_base', name: c.name, finishes: ['reverse_holo'] } });
    await h.prisma.priceReference.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'reverse_holo', cardProductId: base.id, source: 'manual', isManualOverride: true, priceMxnCents: baseRev, capturedDate: today(), refKind: 'market' } });
    const poke = await h.prisma.cardProduct.create({ data: { cardId: c.id, tcgplayerProductId: (pid += 1), kind: 'variant', name: `${c.name} (Poke Ball Pattern)`, finishes: ['holofoil'], pattern: 'poke_ball', patternLabel: 'Poke Ball Pattern' } });
    if (pokeMkt != null) await h.prisma.priceReference.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', cardProductId: poke.id, source: 'tcgcsv_singles', priceMxnCents: pokeMkt, priceUsdCents: null, capturedDate: today() } });
    return { cardId: c.id, pokeId: poke.tcgplayerProductId };
  }
  const quote = (json: Record<string, unknown>) => h.api<any>('POST', '/buylist/quote', { json: { productType: 'raw', rawCondition: 'NM', ...json } });
  const detail = async (srId: string) => (await h.api<any>('GET', `/admin/buylist/${srId}`, { token: admin })).body;

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    customer = await h.login(E2E_USERS.customer2.email, E2E_USERS.customer2.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    const u = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer2.email } });
    customerUserId = u.id;
    addressId = (await h.prisma.address.findFirstOrThrow({ where: { userId: u.id } })).id;
    setId = (await h.prisma.cardSet.create({ data: { externalId: `bb-${run}`, name: `Set BB ${run}` } })).id;
    for (const k of DIALS) prev[k] = (await h.prisma.configSetting.findUnique({ where: { key: k } }))?.valueJson;
    await setDial('buylist_spanish_enabled', true);
    await setDial('buylist_spanish_penalty_pct', 15);
    await setDial('buylist_league_enabled', false); // el patrón NO depende del dial de la liga
    for (const k of ['buylist_cap_per_month_cents', 'buylist_cap_per_request_cents', 'ine_threshold_cents', 'buylist_operator_offer_cap_cents']) await setDial(k, 1_000_000_000);
    for (const k of ['buylist_minimum_request_cents', 'buylist_minimum_offer_net_cents', 'buylist_shipping_fee_cents']) await setDial(k, 0);
    await h.prisma.kycProfile.upsert({
      where: { userId: customerUserId },
      update: { capPerMonthCentsOverride: 1_000_000_000, ineFrontKey: 'kyc/bb-front', ineBackKey: 'kyc/bb-back' },
      create: { userId: customerUserId, capPerMonthCentsOverride: 1_000_000_000, ineFrontKey: 'kyc/bb-front', ineBackKey: 'kyc/bb-back' },
    });
    spy = jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (_m: MailMessage) => ({ id: 'm' }) as never);
  });
  afterAll(async () => {
    spy?.mockRestore();
    if (h) {
      if (converted.length) await h.prisma.inventoryItem.updateMany({ where: { id: { in: converted } }, data: { status: 'withdrawn' } });
      await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
      // Las cartas siguen colgadas de solicitudes de venta (FK): el patrón se desactiva para no contaminar a los demás suites (jobs globales).
      await h.prisma.cardProduct.updateMany({ where: { cardId: { in: cardIds } }, data: { kind: 'other', pattern: null, patternLabel: null, name: 'BB limpieza' } });
      for (const k of DIALS) {
        if (prev[k] === undefined) await h.prisma.configSetting.deleteMany({ where: { key: k } });
        else await setDial(k, prev[k]);
      }
      await h.close();
    }
  });

  it('BALL-10: «Te pagamos» de la versión = curva sobre SU mercado (3 precios de frontera) — no el de la reverse base; es = castigo UNA vez y luego la curva', async () => {
    for (const mkt of [800, 3000, 25_000]) {
      const c = await eevee(40, mkt);
      const poke = await quote({ cardId: c.cardId, finish: 'reverse_holo', productId: c.pokeId });
      expect([poke.status, poke.body.quote.quotedPriceCents]).toEqual([200, curveOf(mkt)]);
      const base = await quote({ cardId: c.cardId, finish: 'reverse_holo' });
      expect(base.body.quote.quotedPriceCents).toBe(curveOf(40)); // la base NO cambia
      expect(poke.body.quote.quotedPriceCents).toBeGreaterThan(base.body.quote.quotedPriceCents);
      const es = await quote({ cardId: c.cardId, finish: 'reverse_holo', productId: c.pokeId, language: 'es' });
      expect(es.status).toBe(200);
      const adj = Math.round((mkt * 85) / 100); // castigo 15 % UNA vez, entero half-up
      expect(es.body.offers.es).toBe(curveOf(adj));
      expect(es.body.offers.es).toBeLessThanOrEqual(poke.body.offers.en);
      // `pattern` viaja en versions[] (con `stamp:null`)
      const row = (poke.body.versions as any[]).find((v) => v.pattern?.code === 'poke_ball' && v.language === 'en');
      expect([row?.stamp, row?.offerCents]).toEqual([null, curveOf(mkt)]);
      // CB-4: `versions[].pattern` lleva `productId`; `patternOptions[]` lista el patrón en la línea elegida y en la base
      expect(row.pattern).toEqual({ productId: c.pokeId, code: 'poke_ball', label: 'Poke Ball Pattern' });
      expect(Object.keys(row.pattern).sort()).toEqual(['code', 'label', 'productId']); // BALL-21: forma exacta
      expect(poke.body.patternOptions).toEqual([{ productId: c.pokeId, code: 'poke_ball', label: 'Poke Ball Pattern' }]);
      expect(base.body.patternOptions).toEqual([{ productId: c.pokeId, code: 'poke_ball', label: 'Poke Ball Pattern' }]);
    }
  });

  it('CB-4/BALL-21: `patternOptions` va ordenado por `code` (y `productId`), es `[]` sin patrones o con otro acabado, y cada versión de patrón trae su `productId`', async () => {
    const c = await eevee(40, 3000);
    const master = await h.prisma.cardProduct.create({ data: { cardId: c.cardId, tcgplayerProductId: (pid += 1), kind: 'variant', name: 'Eevee BB (Master Ball Pattern)', finishes: ['holofoil'], pattern: 'master_ball', patternLabel: 'Master Ball Pattern' } });
    const q = await quote({ cardId: c.cardId, finish: 'reverse_holo' });
    expect(q.body.patternOptions).toEqual([
      { productId: master.tcgplayerProductId, code: 'master_ball', label: 'Master Ball Pattern' },
      { productId: c.pokeId, code: 'poke_ball', label: 'Poke Ball Pattern' },
    ]);
    const withPid = (q.body.versions as any[]).filter((v) => v.pattern != null);
    expect(withPid.map((v) => v.pattern.productId).sort()).toEqual([c.pokeId, c.pokeId, master.tcgplayerProductId, master.tcgplayerProductId].sort());
    expect((q.body.versions as any[]).filter((v) => v.pattern == null).length).toBeGreaterThan(0);
    // otro acabado ⇒ sin patrones
    const n = await quote({ cardId: c.cardId, finish: 'normal' });
    expect(n.body.patternOptions).toEqual([]);
  });

  it('BALL-10: sin mercado del patrón ⇒ sin oferta (jamás el de la reverse base); acabado ≠ reverse ⇒ PATTERN_FINISH_MISMATCH; producto de otra carta ⇒ PRODUCT_CARD_MISMATCH/NOT_FOUND', async () => {
    const c = await eevee(500, null);
    const q = await quote({ cardId: c.cardId, finish: 'reverse_holo', productId: c.pokeId });
    expect(q.status).toBe(200);
    expect(q.body.quote.quotedPriceCents ?? null).toBeNull();
    const bad = await quote({ cardId: c.cardId, finish: 'normal', productId: c.pokeId });
    expect([bad.status, err(bad).code]).toEqual([422, 'PATTERN_FINISH_MISMATCH']);
    const other = await eevee(500, 900);
    const x = await quote({ cardId: c.cardId, finish: 'reverse_holo', productId: other.pokeId });
    expect(x.status).toBeGreaterThanOrEqual(400);
  });

  it('BALL-11: ciclo — solicitud con el patrón ⇒ oferta ⇒ recepción ⇒ pieza con el `cardProductId` del patrón y reverse_holo; el pago ≤ mercado de esa versión', async () => {
    const mkt = 6000;
    const c = await eevee(300, mkt);
    const items = [{ productType: 'raw', rawCondition: 'NM', cardId: c.cardId, finish: 'reverse_holo', productId: c.pokeId, qty: 1 }];
    const res = await h.api<any>('POST', '/buylist/requests', { token: customer, json: { items, clabe: CLABE, addressId } });
    expect([res.status, res.status === 201 ? '' : JSON.stringify(res.body)]).toEqual([201, '']);
    const srId = res.body.sellRequestId as string;
    const d0 = await detail(srId);
    const ids: string[] = alignLineIds(d0.items, items as Record<string, unknown>[]);
    expect((await h.prisma.sellRequestItem.findUniqueOrThrow({ where: { id: ids[0] } })).cardProductId).toBe(c.pokeId);
    expect(d0.items[0].pattern?.code).toBe('poke_ball');
    expect(d0.items[0].stamp ?? null).toBeNull();
    expect((await h.api('POST', `/admin/buylist/${srId}/offer`, { token: operator, json: { lines: ids.map((itemId) => ({ itemId, decision: 'buy' })) } })).status).toBe(200);
    expect((await h.api('POST', `/buylist/requests/${srId}/offer-response`, { token: customer, json: { decision: 'accept' } })).status).toBe(200);
    expect((await h.api('POST', `/admin/buylist/${srId}/confirm-shipment`, { token: operator, json: {} })).status).toBe(200);
    const rcv = await h.api<any>('POST', `/admin/buylist/${srId}/receive`, { token: operator, json: {} });
    expect([rcv.status, JSON.stringify(rcv.body).slice(0, 300)]).toEqual([200, expect.anything()]);
    expect((await h.api('POST', `/admin/buylist/${srId}/verify`, { token: operator })).status).toBe(200);
    for (const id of ids) expect((await h.api('PATCH', `/admin/buylist/items/${id}/decision`, { token: operator, json: { decision: 'approve', receivedLanguage: 'en', receivedProductId: c.pokeId } })).status).toBe(200);
    const loc = await h.prisma.vaultLocation.create({ data: { zone: 'platform_stock', box: `BB${Date.now()}`, row: '1', slot: '1', label: 'BB-1' } });
    const cv = await h.api<any>('POST', `/admin/buylist/${srId}/convert-all`, { token: operator, json: { locationId: loc.id } });
    expect(cv.status).toBe(200);
    const inv = await h.prisma.inventoryItem.findMany({ where: { sourceSellRequestItemId: { in: ids } } });
    converted.push(...inv.map((i) => i.id));
    expect(inv.length).toBe(1);
    expect([inv[0].cardProductId, inv[0].finish]).toEqual([c.pokeId, 'reverse_holo']);
    const paid = (await detail(srId)).items[0].approvedPriceCents ?? (await detail(srId)).items[0].offeredPriceCents;
    expect(paid).toBeLessThanOrEqual(mkt);
    expect(paid).toBe(curveOf(mkt));
  });
});
