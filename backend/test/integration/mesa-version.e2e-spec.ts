/**
 * mesa-version.e2e-spec.ts — 💰 §MESA-VERSION «la mesa de compra paga la versión que de verdad llegó» (API_CONTRACT_MESA_VERSION, criterios 1-15), por
 * HTTP contra Postgres REAL. Los criterios 1-7 (L4-Q4) solo con `on`; los 9-15 (regla 8) en todos los modos. Propiedad: backend.
 */
import { E2EHarness, closeOpenSellRequests } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { PriceEvidenceService } from '../../src/modules/pricing/price-evidence.service';
import { BuylistService } from '../../src/modules/buylist/buylist.service';
import { usdToMxnCents } from '../../src/common/money';
import { DEFAULT_PRICING_CURVE, resolveBuyFromCurve } from '../../src/common/pricing-curve';
import { FakePpt, FakeTcgcsv, Fixture, cleanup, newFixture, withFakes } from './helpers/price-evidence-kit';

jest.setTimeout(240_000);

const CLABE = '012345678901234567';
/** Mercado de la versión «cara» (centavos MXN) y ancla (centavos USD) de la «barata». */
const MARKET = 74_160;
const BOUNTY = 50_000_000;
const ANCHOR_USD = 800;
const DIALS: [string, unknown][] = [
  ['buylist_spanish_enabled', true],
  ['buylist_spanish_penalty_pct', 15],
  ['buylist_league_enabled', true],
  ['buylist_cap_per_month_cents', 2_000_000_000],
  ['buylist_cap_per_request_cents', 2_000_000_000],
  ['ine_threshold_cents', 2_000_000_000],
  ['buylist_operator_offer_cap_cents', 2_000_000_000],
  ['buylist_minimum_request_cents', 0],
  ['buylist_minimum_offer_net_cents', 0],
  ['buylist_shipping_fee_cents', 0],
];
const TOUCHED = [...DIALS.map(([k]) => k), 'price_evidence_mode'];

type Mode = 'off' | 'shadow' | 'on';
type Err = { error?: { code: string; details?: Record<string, unknown> } };
interface World {
  cardId: string;
  baseCpId: string;
  league: { productId: number; cardProductId: string };
}
interface Line {
  cardId: string;
  productId?: number;
  language?: 'en' | 'es';
}

describe('E2E — §MESA-VERSION: la mesa paga la versión que llegó', () => {
  let h: E2EHarness;
  let svc: BuylistService;
  let pricing: PricingService;
  let evidence: PriceEvidenceService;
  let customer: string;
  let operator: string;
  let admin: string;
  let addressId: string;
  let fx: Fixture;
  let FX = { rate: 20, bufferPct: 0 };
  let seq = 0;
  let pid = 930_000_000 + Math.floor(Math.random() * 20_000_000);
  const cardIds: string[] = [];
  const mails: MailMessage[] = [];
  let prev: { key: string; valueJson: unknown }[] = [];
  let spy: jest.SpyInstance;

  const today = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  const mxn = (usd: number) => usdToMxnCents(usd, FX.rate, FX.bufferPct);
  const curveOf = (cents: number) => resolveBuyFromCurve(cents, DEFAULT_PRICING_CURVE).cents as number;
  const setDial = async (key: string, value: unknown) => {
    await h.prisma.configSetting.upsert({ where: { key }, update: { valueJson: value as never }, create: { key, valueJson: value as never } });
    evidence.resetCache();
  };
  const mode = (m: Mode) => setDial('price_evidence_mode', m);

  // ─── mundo ───
  async function ref(cardId: string, cardProductId: string | null, cents: number) {
    await h.prisma.priceReference.create({
      data: { cardId, cardProductId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: cents, capturedDate: today(), refKind: 'market' },
    });
  }
  async function cut(cardProductId: string, anchor: number | null) {
    await h.prisma.priceEvidence.create({
      data: { cardProductId, finish: 'holofoil', lowUsdCents: anchor, midUsdCents: anchor, highUsdCents: anchor, marketUsdCents: 4_000, verdict: 'sin_respaldo', verdictSince: new Date(), capturedDate: today(), buyAnchorUsdCents: anchor, sellOwnAnchorUsdCents: anchor },
    });
    evidence.resetCache();
  }
  async function card() {
    seq += 1;
    const c = await h.prisma.card.create({
      data: { externalId: `mv-${fx.setExternalId}-${seq}`, setId: fx.setId, name: `MV ${fx.setExternalId} ${seq}`, number: `${seq}`, rarity: 'Rare', rarityCanonical: 'Rare', availableFinishes: ['holofoil'] },
    });
    cardIds.push(c.id);
    fx.cardIds.push(c.id);
    const base = await h.prisma.cardProduct.create({ data: { cardId: c.id, tcgplayerProductId: (pid += 1), kind: 'set_base', name: c.name, finishes: ['holofoil'] } });
    return { c, base };
  }
  const stamped = async (cardId: string, name: string) =>
    h.prisma.cardProduct.create({ data: { cardId, tcgplayerProductId: (pid += 1), kind: 'stamped', stampType: 'league', stampLabel: 'League', name: `${name} (League)`, finishes: ['holofoil'] } });

  /** Criterios 1-7: la normal SIN ancla (sin precio con `on`) y con bounty; la liga con ancla (la declarada, oferta chica). */
  async function noPriceNormal(): Promise<World> {
    const { c, base } = await card();
    await ref(c.id, null, MARKET);
    await cut(base.id, null);
    const cp = await stamped(c.id, c.name);
    await ref(c.id, cp.id, mxn(ANCHOR_USD));
    await cut(cp.id, ANCHOR_USD);
    await h.prisma.variantPriceOverride.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', bountyEnabled: true, bountyPriceCents: BOUNTY } });
    return { cardId: c.id, baseCpId: base.id, league: { productId: cp.tcgplayerProductId, cardProductId: cp.id } };
  }

  // ─── solicitud y ciclo ───
  const itemOf = (i: Line) => ({ cardId: i.cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil', ...(i.productId != null ? { productId: i.productId } : {}), ...(i.language ? { language: i.language } : {}) });
  const rowsOf = (sellRequestId: string) => h.prisma.sellRequestItem.findMany({ where: { sellRequestId } });
  const lineOf = (id: string) => h.prisma.sellRequestItem.findUniqueOrThrow({ where: { id } });
  /** Solicitud ofertada, aceptada, en tránsito y RECIBIDA. La primera línea es la que se mide; el relleno evita el autocierre. */
  async function received(line: Line): Promise<{ id: string; itemId: string; offered: number }> {
    const { c } = await card();
    await ref(c.id, null, MARKET);
    await closeOpenSellRequests(h.prisma);
    const r = await h.api<{ sellRequestId: string }>('POST', '/buylist/requests', { token: customer, json: { items: [line, { cardId: c.id }].map((i) => ({ ...itemOf(i), qty: 1 })), clabe: CLABE, addressId } });
    expect([r.status, r.status === 201 ? '' : JSON.stringify(r.body)]).toEqual([201, '']);
    const id = r.body.sellRequestId;
    const rows = await rowsOf(id);
    expect((await h.api('POST', `/admin/buylist/${id}/offer`, { token: operator, json: { lines: rows.map((x) => ({ itemId: x.id, decision: 'buy' })) } })).status).toBe(200);
    expect((await h.api('POST', `/buylist/requests/${id}/offer-response`, { token: customer, json: { decision: 'accept' } })).status).toBe(200);
    expect((await h.api('POST', `/admin/buylist/${id}/confirm-shipment`, { token: operator, json: {} })).status).toBe(200);
    expect((await h.api('POST', `/admin/buylist/${id}/receive`, { token: operator, json: {} })).status).toBe(200);
    const row = await lineOf(rows.find((x) => x.cardId === line.cardId)!.id);
    mails.length = 0;
    return { id, itemId: row.id, offered: row.offeredPriceCents as number };
  }
  type Recv = { receivedLanguage?: 'en' | 'es'; receivedProductId?: number | null };
  const approve = (itemId: string, recv: Recv = {}) => h.api<Err & { itemStatus?: string }>('PATCH', `/admin/buylist/items/${itemId}/decision`, { token: admin, json: { decision: 'approve', ...recv } });
  const revise = (itemId: string, cents: number, recv: Recv = {}, extra: { reasonCode?: string; note?: string } = {}, token = operator) =>
    h.api<Err>('POST', `/admin/buylist/items/${itemId}/revise-price`, { token, json: { revisedPriceCents: cents, reasonCode: extra.reasonCode ?? 'other', note: extra.note ?? 'llego otra version', ...recv } });
  const respond = (id: string, itemId: string, decision: 'accept' | 'decline', cents?: number) =>
    h.api<Err>('POST', `/buylist/requests/${id}/items/${itemId}/revision-response`, { token: customer, json: { decision, ...(cents != null ? { expectedRevisedPriceCents: cents } : {}) } });
  const codeOf = (r: { status: number; body: Err }) => [r.status, r.body.error?.code ?? null];

  /** Foto de todo lo que un acto rechazado no puede tocar. */
  async function photo(id: string) {
    const items = (await rowsOf(id)).sort((a, b) => a.id.localeCompare(b.id));
    const req = await h.prisma.sellRequest.findUniqueOrThrow({ where: { id } });
    return JSON.stringify([items, req.status, req.approvedTotalCents, req.closedAt, mails.length]);
  }

  beforeAll(async () => {
    h = await E2EHarness.create(withFakes(new FakeTcgcsv(), new FakePpt()));
    await seedE2E(h.prisma);
    svc = h.app.get(BuylistService);
    pricing = h.app.get(PricingService);
    evidence = h.app.get(PriceEvidenceService);
    FX = (await pricing.fxSnapshotSafe()) ?? FX;
    customer = await h.login(E2E_USERS.customer2.email, E2E_USERS.customer2.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    const u = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer2.email } });
    addressId = (await h.prisma.address.findFirstOrThrow({ where: { userId: u.id } })).id;
    prev = await h.prisma.configSetting.findMany({ where: { key: { in: TOUCHED } }, select: { key: true, valueJson: true } });
    for (const [k, v] of DIALS) await setDial(k, v);
    await h.prisma.kycProfile.upsert({
      where: { userId: u.id },
      update: { capPerMonthCentsOverride: 2_000_000_000, capPerRequestCentsOverride: 2_000_000_000, ineFrontKey: 'kyc/mv-front', ineBackKey: 'kyc/mv-back' },
      create: { userId: u.id, capPerMonthCentsOverride: 2_000_000_000, capPerRequestCentsOverride: 2_000_000_000, ineFrontKey: 'kyc/mv-front', ineBackKey: 'kyc/mv-back' },
    });
    fx = await newFixture(h.prisma, 'mv');
    spy = jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (m: MailMessage) => {
      mails.push(m);
      return { id: 'm' } as never;
    });
  });

  beforeEach(async () => {
    await mode('on');
    mails.length = 0;
  });

  afterAll(async () => {
    spy?.mockRestore();
    if (!h) return;
    await h.prisma.variantPriceOverride.deleteMany({ where: { cardId: { in: cardIds } } });
    await closeOpenSellRequests(h.prisma);
    await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
    await cleanup(h.prisma, [fx]);
    await h.prisma.configSetting.deleteMany({ where: { key: { in: TOUCHED } } });
    for (const r of prev) await h.prisma.configSetting.create({ data: { key: r.key, valueJson: r.valueJson as never } });
    await h.close();
  });

  /** Ejecuta `a` y `b` haciendo que las dos lleguen a `method` antes de que ninguna siga (orden forzado de la carrera). */
  async function together<A, B>(method: string, a: () => Promise<A>, b: () => Promise<B>): Promise<[A, B]> {
    const target = svc as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const real = target[method].bind(svc);
    let n = 0;
    let open!: () => void;
    const both = new Promise<void>((res) => (open = res));
    const gate = jest.spyOn(target, method).mockImplementation(async (...args: unknown[]) => {
      const out = await real(...args);
      if (++n === 2) open();
      await both;
      return out;
    });
    try {
      return await Promise.all([a(), b()]);
    } finally {
      gate.mockRestore();
    }
  }

  // ═════════════════════════════ L4-Q4 (solo `on`) ═════════════════════════════
  /** Declarada la liga (oferta O chica), llega la normal, sin precio. */
  async function leagueDeclared() {
    const w = await noPriceNormal();
    const s = await received({ cardId: w.cardId, productId: w.league.productId });
    expect(s.offered).toBe(curveOf(mxn(ANCHOR_USD)));
    expect(s.offered).toBeGreaterThan(4_000);
    return { w, ...s };
  }
  const NORMAL: Recv = { receivedProductId: null };

  it('1: aprobar ⇒ 422 con la marca y 0 escrituras; bajar 3000 ⇒ `ajustada`/`pending` con lo recibido y la bitácora', async () => {
    const s = await leagueDeclared();
    const before = await photo(s.id);
    const a = await approve(s.itemId, NORMAL);
    expect([codeOf(a), a.body.error?.details?.reason, a.body.error?.details?.manualPriceAllowed]).toEqual([[422, 'VERSION_PRICE_UNAVAILABLE'], 'no_price', true]);
    expect(await photo(s.id)).toBe(before);
    // recibir sigue en 422 sin marca
    const rc = await h.api<Err>('POST', `/admin/buylist/${s.id}/receive`, { token: operator, json: { items: [{ itemId: s.itemId, ...NORMAL }] } });
    expect([codeOf(rc), rc.body.error?.details?.manualPriceAllowed]).toEqual([[422, 'VERSION_PRICE_UNAVAILABLE'], undefined]);

    expect((await revise(s.itemId, 3000, NORMAL)).status).toBe(200);
    const row = await lineOf(s.itemId);
    expect({
      st: row.itemStatus,
      rev: row.revisionState,
      cents: row.revisedPriceCents,
      why: row.revisionReasonCode,
      note: row.revisionNote,
      set: row.receivedVersionSet,
      lang: row.receivedLanguage,
      product: row.receivedCardProductId,
      offered: row.offeredPriceCents,
      approved: row.approvedPriceCents,
    }).toEqual({ st: 'ajustada', rev: 'pending', cents: 3000, why: 'version_mismatch', note: 'llego otra version', set: true, lang: 'en', product: null, offered: s.offered, approved: null });
    expect(row.receivedBreakdown).toMatchObject({ source: 'received', marketMxnCents: null, languagePenalty: null, finalOfferCents: 3000 });
    const audit = await h.prisma.auditLog.findFirst({ where: { action: 'buylist.item.revise_price', entityId: s.itemId } });
    expect(audit?.after).toEqual({ revisedPriceCents: 3000, reasonCode: 'version_mismatch', receivedProductId: null });
  });

  it('2: el vendedor acepta ⇒ `approvedPriceCents` 3000 y la pieza entra como NORMAL con costo 3000', async () => {
    const s = await leagueDeclared();
    expect((await revise(s.itemId, 3000, NORMAL)).status).toBe(200);
    expect((await respond(s.id, s.itemId, 'accept', 3000)).status).toBe(200);
    expect((await approve(s.itemId, NORMAL)).status).toBe(200); // versión ya escrita e igual: no da 422
    expect((await lineOf(s.itemId)).approvedPriceCents).toBe(3000);
    const c = await h.api<Err>('POST', `/admin/buylist/items/${s.itemId}/convert-to-inventory`, { token: admin, json: {} });
    expect([c.status, c.body.error ?? null]).toEqual([200, null]);
    const row = await lineOf(s.itemId);
    const piece = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: row.inventoryItemId as string } });
    expect([piece.cardProductId, piece.acquisitionCostCents]).toEqual([null, 3000]);
  });

  it('3: O, 74160 o 50000000 ⇒ 422 `REVISION_NOT_LOWER`, 0 escrituras', async () => {
    const s = await leagueDeclared();
    const before = await photo(s.id);
    for (const cents of [s.offered, MARKET, BOUNTY]) {
      expect(codeOf(await revise(s.itemId, cents, NORMAL))).toEqual([422, 'REVISION_NOT_LOWER']);
    }
    expect(await photo(s.id)).toBe(before);
  });

  it('4: lo enviado queda como tope: 2000 pasa, 4000 ⇒ 422 `OVER_VERSION_CAP`; con la baja viva aprobar ⇒ 409', async () => {
    const s = await leagueDeclared();
    expect((await revise(s.itemId, 3000, NORMAL)).status).toBe(200);
    expect((await revise(s.itemId, 2000, NORMAL)).status).toBe(200);
    const before = await photo(s.id);
    const over = await revise(s.itemId, 4000, NORMAL);
    expect([codeOf(over), over.body.error?.details?.capCents]).toEqual([[422, 'OVER_VERSION_CAP'], 3000]);
    expect(codeOf(await approve(s.itemId, NORMAL))).toEqual([409, 'VERSION_MISMATCH_PENDING']);
    expect(codeOf(await approve(s.itemId))).toEqual([409, 'VERSION_MISMATCH_PENDING']);
    expect(await photo(s.id)).toBe(before);
    expect((await lineOf(s.itemId)).revisionReasonCode).toBe('version_mismatch');
  });

  for (const reasonCode of ['condition_mismatch', 'wrong_card']) {
    it(`5: motivo \`${reasonCode}\` ⇒ se guarda \`version_mismatch\` y el correo nombra lo recibido contra lo declarado, sin «otra carta»`, async () => {
      const s = await leagueDeclared();
      await h.prisma.user.update({ where: { email: E2E_USERS.customer2.email }, data: { locale: 'es' } });
      expect((await revise(s.itemId, 3000, NORMAL, { reasonCode, note: 'mira la nota' })).status).toBe(200);
      expect((await lineOf(s.itemId)).revisionReasonCode).toBe('version_mismatch');
      expect(mails).toHaveLength(1);
      const text = mails[0].text as string;
      expect(text).toContain('llegó como Inglés y declaraste Inglés · De liga (mira la nota)');
      expect(text).not.toMatch(/otra carta|condición distinta/i);
      const mine = await h.api<{ items: { id: string; receivedStamp: unknown; stamp: { productId: number } | null; receivedBreakdown: Record<string, unknown> }[] }>('GET', `/buylist/requests/${s.id}`, { token: customer });
      const line = mine.body.items.find((i) => i.id === s.itemId)!;
      expect([line.receivedStamp, line.stamp?.productId]).toEqual([null, s.w.league.productId]);
      expect(line.receivedBreakdown).not.toHaveProperty('manual');
    });
  }

  it('6: dos bajas a la vez (3000 y 4000) ⇒ una 200 y una 409; el monto es el tope, 20/20', async () => {
    for (let round = 0; round < 20; round++) {
      const s = await leagueDeclared();
      const [a, b] = await together('manualPriceOpen', () => revise(s.itemId, 3000, NORMAL), () => revise(s.itemId, 4000, NORMAL, {}, admin));
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      const row = await lineOf(s.itemId);
      const winner = a.status === 200 ? 3000 : 4000;
      expect([row.revisedPriceCents, (row.receivedBreakdown as { finalOfferCents: number }).finalOfferCents]).toEqual([winner, winner]);
      expect((a.status === 200 ? b : a).body.error?.details?.reason).toBe('CONCURRENT_UPDATE');
      expect(mails).toHaveLength(1);
    }
  });

  it('7: producto de OTRA carta ⇒ `wrong_card`, sin marca ni salida', async () => {
    const s = await leagueDeclared();
    const other = await noPriceNormal();
    const before = await photo(s.id);
    const recv = { receivedProductId: other.league.productId };
    const a = await approve(s.itemId, recv);
    expect([codeOf(a), a.body.error?.details?.reason, a.body.error?.details?.manualPriceAllowed]).toEqual([[422, 'VERSION_PRICE_UNAVAILABLE'], 'wrong_card', undefined]);
    expect(codeOf(await revise(s.itemId, 3000, recv))).toEqual([422, 'VERSION_PRICE_UNAVAILABLE']);
    expect(await photo(s.id)).toBe(before);
  });

  for (const m of ['off', 'shadow'] as const) {
    it(`7: \`${m}\`: una versión sin precio sigue como hoy: 422 sin marca al aprobar y al bajar`, async () => {
      await mode(m);
      const s = await leagueDeclared0();
      // una liga dada de alta DESPUÉS de cotizar: de la carta, pero sin congelado ⇒ `no_price`
      const late = await stamped(s.w.cardId, 'tarde');
      const before = await photo(s.id);
      const recv = { receivedProductId: late.tcgplayerProductId };
      const a = await approve(s.itemId, recv);
      expect([codeOf(a), a.body.error?.details?.reason, a.body.error?.details?.manualPriceAllowed]).toEqual([[422, 'VERSION_PRICE_UNAVAILABLE'], 'no_price', undefined]);
      expect(codeOf(await revise(s.itemId, 3000, recv))).toEqual([422, 'VERSION_PRICE_UNAVAILABLE']);
      expect(await photo(s.id)).toBe(before);
    });
  }
  /** Como `leagueDeclared` fuera de `on` (la oferta sale del mercado, no del ancla). */
  async function leagueDeclared0() {
    const w = await noPriceNormal();
    const s = await received({ cardId: w.cardId, productId: w.league.productId });
    return { w, ...s };
  }

  // ═════════════════════════════ L4-Q5 · regla 8 (TODOS los modos) ═════════════════════════════
  const O = () => curveOf(MARKET);
  const L = () => curveOf(mxn(ANCHOR_USD));
  const ES = () => curveOf(Math.round((MARKET * 85) / 100));
  interface Lost {
    id: string;
    itemId: string;
    cardId: string;
    low: Recv;
    high: Recv;
    equal: Recv;
  }
  /** Declarada la NORMAL (oferta O), con una liga que vale menos (L), otra que vale más y otra igual; recibida. */
  async function normalDeclared(m: Mode = 'on'): Promise<Lost> {
    await mode(m);
    // Sin filas de evidencia: la de una liga toparía también la normal (llave carta+acabado) y aquí se mide la regla 8, igual en todos los modos.
    const { c } = await card();
    await ref(c.id, null, MARKET);
    const low = await stamped(c.id, 'baja');
    await ref(c.id, low.id, mxn(ANCHOR_USD));
    const high = await stamped(c.id, 'alta');
    await ref(c.id, high.id, MARKET * 2);
    const equal = await stamped(c.id, 'igual');
    await ref(c.id, equal.id, MARKET);
    const s = await received({ cardId: c.id });
    expect(s.offered).toBe(O());
    expect([L() > 4_000, L() < ES(), ES() < O()]).toEqual([true, true, true]);
    return { ...s, cardId: c.id, low: { receivedLanguage: 'en', receivedProductId: low.tcgplayerProductId }, high: { receivedProductId: high.tcgplayerProductId }, equal: { receivedProductId: equal.tcgplayerProductId } };
  }
  const notReceived = async (itemId: string) => expect((await h.api('PATCH', `/admin/buylist/items/${itemId}/decision`, { token: admin, json: { decision: 'reject', reasonCode: 'not_received' } })).status).toBe(200);
  async function lost(m: Mode = 'on'): Promise<Lost> {
    const s = await normalDeclared(m);
    await notReceived(s.itemId);
    mails.length = 0;
    return s;
  }
  const state = async (itemId: string) => {
    const r = await lineOf(itemId);
    return { st: r.itemStatus, rev: r.revisionState, cents: r.revisedPriceCents, approved: r.approvedPriceCents, why: r.revisionReasonCode, cause: r.rejectionCode, rejectedAt: r.rejectedAt, pickup: r.pickupMethod };
  };
  const pendingAt = (cents: number) => ({ st: 'ajustada', rev: 'pending', cents, approved: null, why: 'version_mismatch', cause: null, rejectedAt: null, pickup: null });
  const verify = async (id: string) => expect((await h.api('POST', `/admin/buylist/${id}/verify`, { token: operator, json: {} })).status).toBe(200);
  const netOf = async (id: string) => (await h.api<{ payout: { netCents: number } }>('GET', `/admin/buylist/${id}`, { token: admin })).body.payout.netCents;
  const paySpei = (id: string, expectedNetCents: number) => h.api<Err>('POST', `/admin/buylist/${id}/pay-spei`, { token: admin, json: { speiReference: `MV-${(seq += 1)}`, expectedNetCents } });
  const totalOf = async (id: string) => (await h.prisma.sellRequest.findUniqueOrThrow({ where: { id } })).approvedTotalCents;

  for (const m of ['on', 'off', 'shadow'] as const) {
    it(`9 (\`${m}\`): «No llegó» → aprobar como la que llegó ⇒ \`ajustada\` con baja, sin pagar; el «sí» ⇒ paga lo llegado`, async () => {
      const s = await lost(m);
      const r = await approve(s.itemId, s.low);
      expect([r.status, r.body.error ?? null, r.body.itemStatus]).toEqual([200, null, 'ajustada']);
      expect(await state(s.itemId)).toEqual(pendingAt(L()));
      const row = await lineOf(s.itemId);
      expect([row.receivedLanguage, row.receivedCardProductId, (row.receivedBreakdown as { finalOfferCents: number }).finalOfferCents]).toEqual(['en', s.low.receivedProductId, L()]);
      expect(await totalOf(s.id)).toBeNull();
      expect(mails).toHaveLength(1);
      expect(mails[0].text).toContain('llegó como Inglés · De liga y declaraste Inglés');
      expect((await respond(s.id, s.itemId, 'accept', L())).status).toBe(200);
      expect((await lineOf(s.itemId)).approvedPriceCents).toBe(L());
    });
  }

  it('9: en español (normal) ⇒ baja de lo que vale en español', async () => {
    const s = await lost();
    expect((await approve(s.itemId, { receivedLanguage: 'es', receivedProductId: null })).status).toBe(200);
    expect(await state(s.itemId)).toEqual(pendingAt(ES()));
  });

  it('10: baja automática → «No llegó» → aprobar con la misma versión ⇒ baja otra vez; con una baja retirada menor, esa', async () => {
    const s = await normalDeclared();
    expect((await approve(s.itemId, s.low)).status).toBe(200);
    await notReceived(s.itemId);
    expect([(await lineOf(s.itemId)).revisionState, (await lineOf(s.itemId)).rejectionCode]).toEqual(['cancelled', 'not_received']);
    expect((await approve(s.itemId, s.low)).status).toBe(200);
    expect(await state(s.itemId)).toEqual(pendingAt(L()));
    expect((await revise(s.itemId, 3000, s.low)).status).toBe(200);
    await notReceived(s.itemId);
    expect((await approve(s.itemId, s.low)).status).toBe(200);
    expect(await state(s.itemId)).toEqual(pendingAt(3000));
  });

  it('11: aprobada como declarada → «No llegó» → llega la menor ⇒ baja y lo escrito reemplazado; otra que paga igual o más ⇒ 409', async () => {
    const s = await normalDeclared();
    expect((await approve(s.itemId, { receivedLanguage: 'en', receivedProductId: null })).status).toBe(200);
    await notReceived(s.itemId);
    const before = await photo(s.id);
    for (const recv of [s.high, s.equal]) expect(codeOf(await approve(s.itemId, recv))).toEqual([409, 'VERSION_ALREADY_SET']);
    expect(await photo(s.id)).toBe(before);
    expect((await approve(s.itemId, s.low)).status).toBe(200);
    expect(await state(s.itemId)).toEqual(pendingAt(L()));
    const row = await lineOf(s.itemId);
    expect([row.receivedCardProductId, (row.receivedBreakdown as { finalOfferCents: number }).finalOfferCents]).toEqual([s.low.receivedProductId, L()]);
  });

  it('11: escrita una menor, llega otra que paga más que ella (aunque menos que lo ofertado) ⇒ 409, 0 escrituras', async () => {
    const s = await normalDeclared();
    expect((await approve(s.itemId, s.low)).status).toBe(200);
    await notReceived(s.itemId);
    const before = await photo(s.id);
    const es: Recv = { receivedLanguage: 'es', receivedProductId: null };
    expect(codeOf(await approve(s.itemId, es))).toEqual([409, 'VERSION_ALREADY_SET']);
    expect(codeOf(await revise(s.itemId, 3000, es))).toEqual([409, 'VERSION_ALREADY_SET']);
    expect(await photo(s.id)).toBe(before);
  });

  /** Declarada la liga con O (sin evidencia) y la normal SIN precio (`on`); «No llegó». */
  async function lostNoPrice() {
    const { c, base } = await card();
    await ref(c.id, null, MARKET);
    await cut(base.id, null);
    const cp = await stamped(c.id, c.name);
    await ref(c.id, cp.id, MARKET);
    const s = await received({ cardId: c.id, productId: cp.tcgplayerProductId });
    expect(s.offered).toBe(O());
    await notReceived(s.itemId);
    mails.length = 0;
    return s;
  }

  it('12: versión sin precio: aprobar ⇒ 422 con marca; 37080 ⇒ `REVISION_NOT_LOWER`; bajar 3000 ⇒ 200', async () => {
    const s = await lostNoPrice();
    const before = await photo(s.id);
    const a = await approve(s.itemId, NORMAL);
    expect([codeOf(a), a.body.error?.details?.manualPriceAllowed]).toEqual([[422, 'VERSION_PRICE_UNAVAILABLE'], true]);
    expect(codeOf(await revise(s.itemId, O(), NORMAL))).toEqual([422, 'REVISION_NOT_LOWER']);
    expect(await photo(s.id)).toBe(before);
    expect((await revise(s.itemId, 3000, NORMAL)).status).toBe(200);
    expect(await state(s.itemId)).toEqual(pendingAt(3000));
    expect(mails).toHaveLength(1);
    expect(mails[0].text).toContain('llegó como Inglés y declaraste Inglés · De liga');
  });

  it('13: solicitud cerrada ⇒ `NO_LIVE_ADJUSTMENT`; rebaja aceptada ⇒ `OVER_VERSION_CAP`; otra causa o sin oferta ⇒ `ITEM_FINAL`; 0 escrituras', async () => {
    const closed = await lost();
    await h.prisma.sellRequest.update({ where: { id: closed.id }, data: { status: 'abandonada', closedAt: new Date() } });
    let before = await photo(closed.id);
    expect(codeOf(await approve(closed.itemId, closed.low))).toEqual([409, 'NO_LIVE_ADJUSTMENT']);
    expect((await revise(closed.itemId, 3000, closed.low)).status).toBeGreaterThanOrEqual(409);
    expect(await photo(closed.id)).toBe(before);

    const accepted = await normalDeclared();
    const cents = L() + 1_000;
    expect((await revise(accepted.itemId, cents, { receivedProductId: null }, { reasonCode: 'condition_mismatch' })).status).toBe(200);
    expect((await respond(accepted.id, accepted.itemId, 'accept', cents)).status).toBe(200);
    await notReceived(accepted.itemId);
    // lo escrito (la declarada) se reemplazaría: la llegada vale menos que lo aceptado
    before = await photo(accepted.id);
    const over = await approve(accepted.itemId, accepted.low);
    expect([over.status, over.body.error?.code]).toEqual([409, 'VERSION_ALREADY_SET']);
    expect(codeOf(await revise(accepted.itemId, 3000, accepted.low))).toEqual([409, 'REVISION_ALREADY_RESOLVED']);
    expect(await photo(accepted.id)).toBe(before);

    const other = await normalDeclared();
    expect((await h.api('PATCH', `/admin/buylist/items/${other.itemId}/decision`, { token: admin, json: { decision: 'reject', reasonCode: 'other', reason: 'otra causa' } })).status).toBe(200);
    before = await photo(other.id);
    const a = await approve(other.itemId, other.low);
    expect([codeOf(a), a.body.error?.details?.reason, a.body.error?.details?.itemStatus]).toEqual([[409, 'CONFLICT'], 'ITEM_FINAL', 'rechazada']);
    expect(codeOf(await revise(other.itemId, 3000, other.low))).toEqual([409, 'REVISION_ALREADY_RESOLVED']);
    expect(await photo(other.id)).toBe(before);

    const legacy = await lost();
    await h.prisma.sellRequestItem.update({ where: { id: legacy.itemId }, data: { offerDecision: null, offeredPriceCents: null } });
    await h.prisma.sellRequest.update({ where: { id: legacy.id }, data: { offerSentAt: null } });
    before = await photo(legacy.id);
    const g = await h.api<Err>('PATCH', `/admin/buylist/items/${legacy.itemId}/decision`, { token: admin, json: { decision: 'approve', approvedPriceCents: L(), ...legacy.low } });
    expect([codeOf(g), g.body.error?.details?.reason]).toEqual([[409, 'CONFLICT'], 'ITEM_FINAL']);
    expect(await photo(legacy.id)).toBe(before);
  });

  it('13: rebaja ACEPTADA sin versión escrita y lo llegado vale menos que ella ⇒ 422 `OVER_VERSION_CAP`, 0 escrituras', async () => {
    const s = await normalDeclared();
    const cents = L() + 1_000;
    expect((await revise(s.itemId, cents, { receivedProductId: null }, { reasonCode: 'condition_mismatch' })).status).toBe(200);
    expect((await respond(s.id, s.itemId, 'accept', cents)).status).toBe(200);
    await h.prisma.sellRequestItem.update({ where: { id: s.itemId }, data: { receivedVersionSet: false, receivedLanguage: null, receivedCardProductId: null } });
    await notReceived(s.itemId);
    const before = await photo(s.id);
    expect(codeOf(await approve(s.itemId, s.low))).toEqual([422, 'OVER_VERSION_CAP']);
    expect(codeOf(await revise(s.itemId, 3000, s.low))).toEqual([409, 'REVISION_ALREADY_RESOLVED']);
    expect(await photo(s.id)).toBe(before);
  });

  it('13: «Bajar precio» sin versión menor ⇒ el 409 de hoy (o `OVER_VERSION_CAP` por encima de lo que vale), 0 escrituras y 0 correos', async () => {
    const s = await lost();
    const before = await photo(s.id);
    expect(codeOf(await revise(s.itemId, 3000))).toEqual([409, 'REVISION_ALREADY_RESOLVED']);
    for (const recv of [{ receivedProductId: null }, s.high, s.equal]) expect(codeOf(await revise(s.itemId, 3000, recv))).toEqual([409, 'REVISION_ALREADY_RESOLVED']);
    expect(codeOf(await revise(s.itemId, L() + 1, s.low))).toEqual([422, 'OVER_VERSION_CAP']);
    expect(await photo(s.id)).toBe(before);
    expect(mails).toHaveLength(0);
    // con la versión menor, por un monto ≤ lo que vale, la admite
    expect((await revise(s.itemId, L(), s.low, { reasonCode: 'condition_mismatch', note: 'doblada' })).status).toBe(200);
    expect(await state(s.itemId)).toEqual({ ...pendingAt(L()), why: 'condition_mismatch' });
  });

  it('8e: la vista previa admite la reaparecida y la cuenta al monto tecleado, sin escribir', async () => {
    const s = await lost();
    const before = await photo(s.id);
    const r = await h.api<{ payout: { grossCents: number } }>('GET', `/admin/buylist/items/${s.itemId}/revise-price/preview?revisedPriceCents=3000`, { token: operator });
    const filler = (await rowsOf(s.id)).find((x) => x.id !== s.itemId)!;
    expect([r.status, r.body.payout?.grossCents]).toEqual([200, (filler.offeredPriceCents as number) + 3000]);
    expect(await photo(s.id)).toBe(before);
  });

  // ─── carreras ───
  it('14: dos aprobaciones de la reaparecida ⇒ un solo efecto, 20/20', async () => {
    for (let round = 0; round < 20; round++) {
      const s = await lost();
      const other: Recv = round % 2 ? { receivedLanguage: 'es', receivedProductId: null } : s.low;
      const [a, b] = await together('planReceivedVersion', () => approve(s.itemId, s.low), () => approve(s.itemId, other));
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      expect((a.status === 409 ? a : b).body.error?.details?.reason).toBe('CONCURRENT_UPDATE');
      expect(await state(s.itemId)).toEqual(pendingAt(a.status === 200 || other === s.low ? L() : ES()));
      expect(mails).toHaveLength(1);
    }
  });

  it('14: aprobar contra `reject-items` (los dos órdenes y 20 rondas): nunca `approvedPriceCents` sin «sí»', async () => {
    const rejectItems = (s: Lost) => h.api<Err>('POST', `/admin/buylist/${s.id}/reject-items`, { token: operator, json: { itemIds: [s.itemId], reasonCode: 'other', reason: 'lote de prueba' } });
    // `reject-items` primero: la reaparecida ya está rechazada ⇒ 409; después la aprobación abre la baja.
    const a = await lost();
    await verify(a.id);
    expect((await rejectItems(a)).status).toBe(409);
    expect((await approve(a.itemId, a.low)).status).toBe(200);
    // aprobar primero: el lote, que ya la lee `ajustada`, la rechaza y retira la baja.
    expect((await rejectItems(a)).status).toBe(200);
    expect(await state(a.itemId)).toMatchObject({ st: 'rechazada', rev: 'cancelled', approved: null });
    for (let round = 0; round < 20; round++) {
      const s = await lost();
      await verify(s.id);
      const [p, r] = await Promise.all([approve(s.itemId, s.low), rejectItems(s)]);
      expect(p.status).toBe(200);
      const now = await state(s.itemId);
      expect(now.approved).toBeNull();
      expect([now.st, now.rev]).toEqual(r.status === 200 ? ['rechazada', 'cancelled'] : ['ajustada', 'pending']);
    }
  });

  it('carrera 1: aprobar la reaparecida contra `pay-spei` (orden forzado y 20 rondas): nunca pago con la baja viva', async () => {
    const ready = async () => {
      const s = await normalDeclared();
      const filler = (await rowsOf(s.id)).find((x) => x.id !== s.itemId)!;
      await verify(s.id);
      expect((await approve(filler.id, { receivedLanguage: 'en', receivedProductId: null })).status).toBe(200);
      await notReceived(s.itemId);
      return { ...s, net: filler.offeredPriceCents as number };
    };
    const paidAt = async (id: string) => (await h.prisma.sellRequest.findUniqueOrThrow({ where: { id } })).paidAt;

    // el pago confirma entre la lectura y la escritura de la aprobación
    const late = await ready();
    const target = svc as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const real = target.planReceivedVersion.bind(svc);
    const gate = jest.spyOn(target, 'planReceivedVersion').mockImplementationOnce(async (...args: unknown[]) => {
      const plan = await real(...args);
      expect((await paySpei(late.id, late.net)).status).toBe(200);
      return plan;
    });
    const lateApprove = await approve(late.itemId, late.low);
    gate.mockRestore();
    expect(codeOf(lateApprove)).toEqual([409, 'NO_LIVE_ADJUSTMENT']);
    expect(await state(late.itemId)).toMatchObject({ st: 'rechazada', rev: null, approved: null, cause: 'not_received' });

    // la baja confirma primero: el pago se niega
    const early = await ready();
    expect((await approve(early.itemId, early.low)).status).toBe(200);
    expect((await paySpei(early.id, await netOf(early.id))).body.error?.code).toBe('REVISION_PENDING');
    expect(await paidAt(early.id)).toBeNull();

    const seen = { approve: 0, pay: 0 };
    for (let round = 0; round < 20; round++) {
      const s = await ready();
      const delay = () => new Promise((res) => setTimeout(res, (round % 5) * 6));
      const [a, p] = await Promise.all([
        round % 2 ? delay().then(() => approve(s.itemId, s.low)) : approve(s.itemId, s.low),
        round % 2 ? paySpei(s.id, s.net) : delay().then(() => paySpei(s.id, s.net)),
      ]);
      expect([a.status, p.status].filter((x) => x === 200)).toHaveLength(1);
      const paid = await paidAt(s.id);
      const now = await state(s.itemId);
      expect(now.approved).toBeNull();
      expect([now.st, paid != null]).toEqual(p.status === 200 ? ['rechazada', true] : ['ajustada', false]);
      seen[a.status === 200 ? 'approve' : 'pay'] += 1;
    }
    process.stdout.write(`carrera 1: ${JSON.stringify(seen)}\n`);
  });

  it('carrera 2: aprobar la reaparecida contra marcarla «No llegó» otra vez (los dos órdenes y 20 rondas)', async () => {
    const again = (itemId: string) => h.api<Err>('PATCH', `/admin/buylist/items/${itemId}/decision`, { token: admin, json: { decision: 'reject', reasonCode: 'not_received' } });
    // «No llegó» lee antes de que la aprobación escriba: no-op y la baja queda.
    const s = await lost();
    const target = svc as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const real = target.planReceivedVersion.bind(svc);
    const gate = jest.spyOn(target, 'planReceivedVersion').mockImplementationOnce(async (...args: unknown[]) => {
      const plan = await real(...args);
      expect((await again(s.itemId)).status).toBe(200);
      return plan;
    });
    expect((await approve(s.itemId, s.low)).status).toBe(200);
    gate.mockRestore();
    expect(await state(s.itemId)).toEqual(pendingAt(L()));
    // después: retira la baja.
    expect((await again(s.itemId)).status).toBe(200);
    expect(await state(s.itemId)).toMatchObject({ st: 'rechazada', rev: 'cancelled', approved: null, cause: 'not_received' });

    for (let round = 0; round < 20; round++) {
      const r = await lost();
      const [a, b] = await Promise.all([approve(r.itemId, r.low), again(r.itemId)]);
      expect([a.status, b.status]).toEqual([200, 200]);
      const now = await state(r.itemId);
      expect(now.approved).toBeNull();
      expect(['ajustada/pending', 'rechazada/cancelled']).toContain(`${now.st}/${now.rev}`);
    }
  });

  it('carrera 3: dos «Bajar precio» sobre la reaparecida sin precio ⇒ una 200 y una 409; el tope es el ganador, 20/20', async () => {
    for (let round = 0; round < 20; round++) {
      const s = await lostNoPrice();
      const [a, b] = await together('manualPriceOpen', () => revise(s.itemId, 3000, NORMAL), () => revise(s.itemId, 4000, NORMAL, {}, admin));
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      const winner = a.status === 200 ? 3000 : 4000;
      expect(await state(s.itemId)).toEqual(pendingAt(winner));
      expect(((await lineOf(s.itemId)).receivedBreakdown as { finalOfferCents: number }).finalOfferCents).toBe(winner);
      expect(mails).toHaveLength(1);
    }
  });

  for (const how of ['rechaza', 'vence'] as const) {
    it(`15: el vendedor ${how} ⇒ \`rechazada\` con recogida y la línea no suma`, async () => {
      const s = await lost();
      expect((await approve(s.itemId, s.low)).status).toBe(200);
      expect(await state(s.itemId)).toEqual(pendingAt(L())); // la causa «No llegó» no sobrevive a la propuesta
      if (how === 'rechaza') expect((await respond(s.id, s.itemId, 'decline')).status).toBe(200);
      else expect(await svc.sweepExpiredRevisions(new Date(Date.now() + 8 * 86_400_000))).toBeGreaterThanOrEqual(1);
      const row = await lineOf(s.itemId);
      expect([row.itemStatus, row.rejectionCode, row.approvedPriceCents]).toEqual(['rechazada', how === 'rechaza' ? 'revision_declined' : 'revision_expired', null]);
      // la carta sí llegó: se le ofrece recogerla
      expect((await h.api('POST', `/buylist/requests/${s.id}/items/${s.itemId}/pickup`, { token: customer, json: { method: 'in_person' } })).status).toBeLessThan(300);
      const filler = (await rowsOf(s.id)).find((x) => x.id !== s.itemId)!;
      expect((await approve(filler.id, { receivedLanguage: 'en', receivedProductId: null })).status).toBe(200);
      expect(await totalOf(s.id)).toBe(filler.offeredPriceCents);
      // y ya no es «reaparecida»: no se reabre
      expect(codeOf(await approve(s.itemId, s.low))).not.toEqual([200, null]);
    });
  }

  it('S6: la reaparecida que queda `ajustada` sale como una baja cualquiera: portal, correo, total, «Se deposita» y vista previa', async () => {
    // Cada propuesta tiene su propio plazo de 7 días: los dos actos pueden caer en minutos distintos.
    const DEADLINE = /Tienes 7 días: hasta el \p{L}+, \d{1,2} de \p{L}+ de \d{4}, \d{1,2}:\d{2}\s[ap]\.\s?m\./u;
    const see = async (s: Lost) => {
      const filler = (await rowsOf(s.id)).find((x) => x.id !== s.itemId)!;
      const mail = mails[mails.length - 1];
      expect(String(mail.text)).toMatch(DEADLINE);
      const mine = await h.api<{ items: Record<string, unknown>[] } & Record<string, unknown>>('GET', `/buylist/requests/${s.id}`, { token: customer });
      const line = mine.body.items.find((i) => i.id === s.itemId)!;
      const pre = await h.api<{ payout: unknown }>('GET', `/admin/buylist/items/${s.itemId}/revise-price/preview?revisedPriceCents=3000`, { token: operator });
      const table = await h.api<{ payout?: unknown }>('GET', `/admin/buylist/${s.id}`, { token: admin });
      const names = (await h.prisma.card.findUniqueOrThrow({ where: { id: s.cardId } })).name;
      const revision = line.revision as Record<string, unknown> | null;
      return {
        line: [line.itemStatus, line.approvedPriceCents, line.offeredPriceCents, line.rejectionCode ?? null, line.pickup ?? null, revision?.state, revision?.revisedPriceCents, revision?.reasonCode],
        total: [mine.body.approvedTotalCents, mine.body.payout, table.body.payout, pre.body.payout],
        mail: String(mail.text).split(names).join('X').split(s.id).join('F').replace(/ · #\d+\)/g, ' · #N)').replace(DEADLINE, 'Tienes 7 días: hasta el PLAZO'),
        filler: filler.itemStatus,
      };
    };
    const plain = await normalDeclared();
    expect((await approve(plain.itemId, plain.low)).status).toBe(200);
    const a = await see(plain);
    const back = await lost();
    expect((await approve(back.itemId, back.low)).status).toBe(200);
    expect(await see(back)).toEqual(a);
    expect([a.line[0], a.line[1] ?? null]).toEqual(['ajustada', null]);
  });

  // ═════════════════════════════ orden forzado y bordes ratificados ═════════════════════════════
  it('14(b): la reapertura confirma ENTRE la lectura de fuera de `pay-spei` y su transacción ⇒ 409 `REVISION_PENDING`, 0 pago, nada sellado', async () => {
    const s = await normalDeclared();
    const filler = (await rowsOf(s.id)).find((x) => x.id !== s.itemId)!;
    await verify(s.id);
    expect((await approve(filler.id, { receivedLanguage: 'en', receivedProductId: null })).status).toBe(200);
    await notReceived(s.itemId);
    const request = () => h.prisma.sellRequest.findUniqueOrThrow({ where: { id: s.id } });
    const net = filler.offeredPriceCents as number;
    expect(await netOf(s.id)).toBe(net);
    mails.length = 0;

    // `adminCycleDials` es lo que `pay-spei` hace entre sus chequeos de fuera y su transacción: ahí se confirma la reapertura.
    const target = svc as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const real = target.adminCycleDials.bind(svc);
    let sealed: string | null = null;
    let lineBefore: string | null = null;
    const gate = jest.spyOn(target, 'adminCycleDials').mockImplementationOnce(async () => {
      lineBefore = (await lineOf(s.itemId)).itemStatus; // los chequeos de fuera ya pasaron con la línea aún rechazada
      expect((await approve(s.itemId, s.low)).status).toBe(200);
      sealed = await photo(s.id) + JSON.stringify(await request());
      return real();
    });
    const p = await paySpei(s.id, net);
    gate.mockRestore();

    expect(lineBefore).toBe('rechazada');
    const req = await request();
    expect({ http: p.status, code: p.body.error?.code, itemIds: p.body.error?.details?.itemIds, status: req.status, paidAt: req.paidAt, paidBy: req.paidBy, speiReference: req.speiReference, payoutNetCents: req.payoutNetCents, closedAt: req.closedAt }).toEqual({
      http: 409,
      code: 'REVISION_PENDING',
      itemIds: [s.itemId],
      status: 'verificacion',
      paidAt: null,
      paidBy: null,
      speiReference: null,
      payoutNetCents: null,
      closedAt: null,
    });
    // ni la solicitud (total incluido), ni las líneas, ni el correo cambian después de la reapertura
    expect((await photo(s.id)) + JSON.stringify(req)).toBe(sealed);
    expect(await state(s.itemId)).toEqual(pendingAt(L()));
    expect(await h.prisma.auditLog.count({ where: { action: 'sellrequest.pay_spei', entityId: s.id } })).toBe(0);
  });

  it('7: baja viva por condición SIN versión escrita + versión sin precio + el MISMO monto ⇒ propuesta nueva `version_mismatch`; repetirla no escribe ni envía', async () => {
    const { c } = await card();
    await ref(c.id, null, MARKET);
    const s = await received({ cardId: c.id });
    // Con el dial del español apagado, una línea normal admite la baja por condición sin confirmar versión.
    await setDial('buylist_spanish_enabled', false);
    try {
      expect((await revise(s.itemId, 3000, {}, { reasonCode: 'condition_mismatch', note: 'doblada' })).status).toBe(200);
    } finally {
      await setDial('buylist_spanish_enabled', true);
    }
    const old = new Date(Date.now() - 3 * 86_400_000);
    await h.prisma.sellRequestItem.update({ where: { id: s.itemId }, data: { revisionProposedAt: old, revisionReminderSentAt: new Date(old.getTime() + 86_400_000) } });
    const prior = await lineOf(s.itemId);
    expect([prior.revisionState, prior.revisedPriceCents, prior.revisionReasonCode, prior.receivedVersionSet]).toEqual(['pending', 3000, 'condition_mismatch', false]);
    // una liga dada de alta DESPUÉS de cotizar: de la carta, sin precio
    const late = await stamped(c.id, 'tarde');
    const recv: Recv = { receivedProductId: late.tcgplayerProductId };
    mails.length = 0;

    const t0 = Date.now();
    expect((await revise(s.itemId, 3000, recv, { reasonCode: 'condition_mismatch', note: 'doblada' })).status).toBe(200);
    const row = await lineOf(s.itemId);
    expect([row.itemStatus, row.revisionState, row.revisedPriceCents, row.revisionReasonCode, row.revisionReminderSentAt, row.receivedVersionSet, row.receivedCardProductId]).toEqual(['ajustada', 'pending', 3000, 'version_mismatch', null, true, late.tcgplayerProductId]);
    expect(row.receivedBreakdown).toMatchObject({ source: 'received', manual: true, finalOfferCents: 3000 });
    expect(row.revisionProposedAt!.getTime()).toBeGreaterThanOrEqual(t0);
    expect(mails).toHaveLength(1);
    expect(mails[0].text).toContain('llegó como');

    mails.length = 0;
    const before = await photo(s.id);
    for (const reasonCode of ['condition_mismatch', 'other']) expect((await revise(s.itemId, 3000, recv, { reasonCode, note: 'doblada' })).status).toBe(200);
    expect(await photo(s.id)).toBe(before);
    expect(mails).toHaveLength(0);
  });

  it('8h: línea sin oferta con monto (enviado u omitido) MAYOR que lo llegado ⇒ 422 `OVER_VERSION_CAP` antes que `ITEM_FINAL`, 0 escrituras y 0 correos', async () => {
    const legacy = await lost();
    await h.prisma.sellRequestItem.update({ where: { id: legacy.itemId }, data: { offerDecision: null, offeredPriceCents: null } });
    await h.prisma.sellRequest.update({ where: { id: legacy.id }, data: { offerSentAt: null } });
    expect((await lineOf(legacy.itemId)).quotedPriceCents).toBeGreaterThan(L()); // sin monto en el cuerpo, se tomaría lo cotizado
    const before = await photo(legacy.id);
    for (const amount of [{ approvedPriceCents: L() + 1 }, {}]) {
      const r = await h.api<Err>('PATCH', `/admin/buylist/items/${legacy.itemId}/decision`, { token: admin, json: { decision: 'approve', ...amount, ...legacy.low } });
      expect([codeOf(r), r.body.error?.details?.capCents]).toEqual([[422, 'OVER_VERSION_CAP'], L()]);
    }
    expect(await photo(legacy.id)).toBe(before);
    expect(mails).toHaveLength(0);
  });

  // ═════════════════════════════ regla 9 · criterio 17 ═════════════════════════════
  /** El envío de la pantalla CON la marca: `manualPrice` y el motivo de relleno. */
  const byHand = (itemId: string, cents: number, recv: Recv = NORMAL, manualPrice: unknown = true) =>
    h.api<Err>('POST', `/admin/buylist/items/${itemId}/revise-price`, { token: operator, json: { revisedPriceCents: cents, reasonCode: 'condition_mismatch', ...recv, manualPrice } });
  /** La versión llegada (sin precio hasta ahora) recibe su ancla y ya cotiza `L`. `productId` `null` = la normal. */
  async function priceAppears(itemId: string, recv: Recv) {
    const { cardId } = await lineOf(itemId);
    const pid = recv.receivedProductId;
    const cp = await h.prisma.cardProduct.findFirstOrThrow({ where: { cardId, ...(pid == null ? { kind: 'set_base' } : { tcgplayerProductId: pid }) } });
    const written = await h.prisma.priceEvidence.updateMany({
      where: { cardProductId: cp.id },
      data: { lowUsdCents: ANCHOR_USD, midUsdCents: ANCHOR_USD, highUsdCents: ANCHOR_USD, buyAnchorUsdCents: ANCHOR_USD, sellOwnAnchorUsdCents: ANCHOR_USD },
    });
    expect(written.count).toBe(1);
    evidence.resetCache();
  }
  /**
   * MV-Q7/MV-S8: cotizada en `off` (congelado SIN ancla): con `on` la liga que llega no tiene precio (marca), y si el modo cambia o aparece precio vuelve a
   * valer su congelado. Sin la regla 9, lo tecleado se guardaba como `condition_mismatch`.
   */
  async function unanchored(reappeared: boolean) {
    const s = await normalDeclared('off');
    await mode('on');
    const low = await h.prisma.cardProduct.findFirstOrThrow({ where: { cardId: s.cardId, tcgplayerProductId: s.low.receivedProductId as number } });
    await cut(low.id, null);
    if (reappeared) await notReceived(s.itemId);
    mails.length = 0;
    return { id: s.id, itemId: s.itemId, recv: s.low };
  }
  const marked = async (s: { itemId: string; recv: Recv }) => expect((await approve(s.itemId, s.recv)).body.error?.details?.manualPriceAllowed).toBe(true);
  /** 409 de la regla 9, línea y solicitud intactas, 0 correos. */
  async function refused(s: { id: string; itemId: string }, act: () => Promise<{ status: number; body: Err }>) {
    const before = await photo(s.id);
    const r = await act();
    expect([codeOf(r), r.body.error?.details]).toEqual([[409, 'CONFLICT'], { reason: 'MANUAL_PRICE_NOT_APPLICABLE', itemId: s.itemId }]);
    expect(await photo(s.id)).toBe(before);
    expect(mails).toHaveLength(0);
  }

  const LINES = [
    ['cotizada sin ancla, sin resolver', async () => unanchored(false)],
    ['cotizada sin ancla, reaparecida', async () => unanchored(true)],
    ['sin precio al cotizar, sin resolver', async () => ({ ...(await leagueDeclared()), recv: NORMAL })],
    ['sin precio al cotizar, reaparecida', async () => ({ ...(await lostNoPrice()), recv: NORMAL })],
  ] as const;
  const CHANGES = [
    ['(a) el modo pasa a `off`', async (_s: { itemId: string; recv: Recv }) => mode('off')],
    ['(a) el modo pasa a `shadow`', async (_s: { itemId: string; recv: Recv }) => mode('shadow')],
    ['(b) aparece precio para la versión', async (s: { itemId: string; recv: Recv }) => priceAppears(s.itemId, s.recv)],
  ] as const;
  for (const [which, make] of LINES) {
    // Con el congelado en `null` (sin precio al cotizar) un precio posterior no llega a la línea: el envío sigue siendo a mano.
    for (const [what, change] of CHANGES.filter(([w]) => !(which.startsWith('sin precio') && w.startsWith('(b)')))) {
      it(`17 · ${which}: con la marca, ${what} ⇒ 409, 0 escrituras, 0 correos`, async () => {
        const s = await make();
        await marked(s);
        await change(s);
        await refused(s, () => byHand(s.itemId, 3000, s.recv));
      });
    }
  }

  it('17: el 409 va ANTES que `OVER_VERSION_CAP`: apareció un precio menor que lo tecleado', async () => {
    for (const reappeared of [false, true]) {
      const s = await unanchored(reappeared);
      await marked(s);
      await priceAppears(s.itemId, s.recv);
      await refused(s, () => byHand(s.itemId, L() + 100, s.recv));
    }
  });

  it('17: el 409 va ANTES que el `REVISION_ALREADY_RESOLVED` de 8e: lo que llegó ya no vale menos, o no se envía versión', async () => {
    const s = await lost();
    await refused(s, () => byHand(s.itemId, 3000, s.high));
    await refused(s, () => byHand(s.itemId, 3000, {}));
  });

  it('17: el 409 va ANTES que `VERSION_ALREADY_SET`: otra versión ya escrita', async () => {
    const s = await leagueDeclared();
    expect((await byHand(s.itemId, 3000)).status).toBe(200);
    mails.length = 0;
    await refused(s, () => byHand(s.itemId, 2000, { receivedProductId: s.w.league.productId }));
  });

  it('17: el 409 va ANTES que el retorno idempotente: baja viva por el mismo monto, sin versión guardada a mano', async () => {
    const s = await lost();
    expect((await approve(s.itemId, s.low)).status).toBe(200);
    mails.length = 0;
    await refused(s, () => byHand(s.itemId, L(), s.low));
  });

  it('17: tras un envío a mano con éxito, repetirlo ⇒ 200 sin escribir, aunque cambie el modo o aparezca precio; y re-proponer menor sigue', async () => {
    const s = await unanchored(false);
    await marked(s);
    expect((await byHand(s.itemId, 3000, s.recv)).status).toBe(200);
    expect(mails).toHaveLength(1);
    const before = await photo(s.id);
    const again = async () => expect((await byHand(s.itemId, 3000, s.recv)).status).toBe(200);
    await again();
    await priceAppears(s.itemId, s.recv);
    await again();
    await mode('off');
    await again();
    expect(await photo(s.id)).toBe(before);
    expect((await byHand(s.itemId, 2000, s.recv)).status).toBe(200);
    expect(await state(s.itemId)).toMatchObject({ st: 'ajustada', cents: 2000, why: 'version_mismatch' });
  });

  it('17: la reaparecida con la versión ya guardada a mano se vuelve a proponer con la marca', async () => {
    const s = await lostNoPrice();
    expect((await byHand(s.itemId, 3000)).status).toBe(200);
    await notReceived(s.itemId);
    await mode('off');
    expect((await byHand(s.itemId, 3000)).status).toBe(200);
    expect(await state(s.itemId)).toEqual(pendingAt(3000));
  });

  it('17: `manualPrice` que no es booleano ⇒ 400 y 0 escrituras; con `false` o sin él, como hoy', async () => {
    const s = await unanchored(false);
    const before = await photo(s.id);
    for (const bad of ['true', 'false', 1, 0, null, {}]) {
      expect([bad, (await byHand(s.itemId, 3000, s.recv, bad)).status]).toEqual([bad, 400]);
    }
    expect(await photo(s.id)).toBe(before);
    await mode('off');
    expect((await byHand(s.itemId, 3000, s.recv, false)).status).toBe(200);
    expect((await lineOf(s.itemId)).revisionReasonCode).toBe('condition_mismatch');
  });

  // ═════════════════════════════ MV-S11 · dos envíos a mano cruzados ═════════════════════════════
  /** `second` lee la línea, y ANTES de que siga, `first` se envía entero (orden forzado, no al azar). */
  async function crossed<A, B>(first: () => Promise<A>, second: () => Promise<B>): Promise<[A, B]> {
    const target = svc as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const real = target.loadRevisableItem.bind(svc);
    let a: A | undefined;
    const gate = jest.spyOn(target, 'loadRevisableItem').mockImplementationOnce(async (...args: unknown[]) => {
      const read = await real(...args);
      a = await first();
      return read;
    });
    try {
      const b = await second();
      return [a as A, b];
    } finally {
      gate.mockRestore();
    }
  }
  const HAND_SENDS = [
    ['con la marca, mismo monto', (itemId: string) => byHand(itemId, 3000), 3000],
    ['con la marca, monto menor', (itemId: string) => byHand(itemId, 2000), 2000],
    ['sin el campo `manualPrice`', (itemId: string) => revise(itemId, 3000, NORMAL, { reasonCode: 'condition_mismatch', note: 'doblada' }, admin), 3000],
  ] as const;
  for (const [what, second, cents] of HAND_SENDS) {
    it(`MV-S11: dos «Bajar precio» a mano cruzados (${what}) ⇒ \`version_mismatch\` y ningún correo dice «condición distinta»`, async () => {
      await h.prisma.user.update({ where: { email: E2E_USERS.customer2.email }, data: { locale: 'es' } });
      const s = await leagueDeclared();
      const [a, b] = await crossed(() => byHand(s.itemId, 3000), () => second(s.itemId));
      expect([a.status, b.status]).toEqual([200, 200]);
      expect(await state(s.itemId)).toMatchObject({ st: 'ajustada', cents, why: 'version_mismatch' });
      expect(mails.length).toBeGreaterThanOrEqual(1);
      for (const m of mails) {
        expect(String(m.text)).toContain('llegó como');
        expect(String(m.text)).not.toMatch(/condición distinta/i);
      }
    });
  }

  // ═════════════════════════════ MV-T2 · el plazo que se le escribe al vendedor ═════════════════════════════
  it('MV-T2: el correo y el portal dan 7 días desde el envío, con la fecha escrita', async () => {
    await h.prisma.user.update({ where: { email: E2E_USERS.customer2.email }, data: { locale: 'es' } });
    const s = await leagueDeclared();
    const t0 = Date.now();
    expect((await revise(s.itemId, 3000, NORMAL)).status).toBe(200);
    const t1 = Date.now();
    const sentAt = (await lineOf(s.itemId)).revisionProposedAt!;
    expect(sentAt.getTime()).toBeGreaterThanOrEqual(t0);
    expect(sentAt.getTime()).toBeLessThanOrEqual(t1);
    // El 7 va literal y la fecha sale de lo guardado: ni la constante del servidor ni el minuto en que corre la prueba.
    const deadline = new Date(sentAt.getTime() + 7 * 86_400_000);
    const written = new Intl.DateTimeFormat('es-MX', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Mexico_City' }).format(deadline);
    expect(mails).toHaveLength(1);
    expect(mails[0].text).toContain(`Tienes 7 días: hasta el ${written}`);
    const mine = await h.api<{ items: { id: string; revision: { expiresAt: string } | null }[] }>('GET', `/buylist/requests/${s.id}`, { token: customer });
    expect(mine.body.items.find((i) => i.id === s.itemId)!.revision?.expiresAt).toBe(deadline.toISOString());
  });

  // ═════════════════════════════ MV-S12 · «Aprobar» cruzado con «Bajar precio» ═════════════════════════════
  /**
   * Línea EN normal que no exige versión (dial del español apagado), solicitud verificada con la otra carta ya aprobada (solo falta ésta para poder pagar) y
   * una baja VIVA por condición, sin versión escrita. `sin` = una versión llegada sin precio.
   */
  async function liveCut(cents: number | null) {
    const s = await normalDeclared();
    await setDial('buylist_spanish_enabled', false);
    await verify(s.id);
    const filler = (await rowsOf(s.id)).find((x) => x.id !== s.itemId)!;
    expect((await approve(filler.id)).status).toBe(200);
    if (cents != null) expect((await revise(s.itemId, cents, {}, { reasonCode: 'condition_mismatch' })).status).toBe(200);
    const sin: Recv = { receivedProductId: (await stamped(s.cardId, 'sin')).tcgplayerProductId };
    mails.length = 0;
    return { ...s, sin };
  }
  const spanishBack = () => setDial('buylist_spanish_enabled', true);
  /** `approve` (sin `received*`) lee la línea y, ANTES de que escriba, `other` se envía entero. `before` = la foto que dejó `other`. */
  async function approveCrossed(s: { id: string; itemId: string }, other: () => Promise<unknown>) {
    const target = svc as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const real = target.versionRequired.bind(svc);
    let before = '';
    const gate = jest.spyOn(target, 'versionRequired').mockImplementationOnce(async (...args: unknown[]) => {
      await other();
      before = await photo(s.id);
      return real(...args);
    });
    try {
      const r = await approve(s.itemId);
      return { r, before };
    } finally {
      gate.mockRestore();
    }
  }
  const sent = async (act: Promise<{ status: number; body: Err }>) => expect(codeOf(await act)).toEqual([200, null]);
  type Cut = Awaited<ReturnType<typeof liveCut>>;
  const OTHERS: [string, number, (s: Cut) => Promise<unknown>][] = [
    ['monto a mano (versión sin precio)', 35_000, (s) => sent(byHand(s.itemId, 3000, s.sin))],
    ['versión con precio', 4000, (s) => sent(revise(s.itemId, 3000, s.low, { reasonCode: 'condition_mismatch' }))],
    // Cada campo del candado, por separado:
    ['solo cambia el monto', 35_000, (s) => sent(revise(s.itemId, 30_000, {}, { reasonCode: 'condition_mismatch' }))],
    [
      'solo cambia el motivo (el monto va y vuelve)',
      35_000,
      async (s) => {
        await sent(revise(s.itemId, 30_000, {}, { reasonCode: 'condition_mismatch' }));
        await sent(revise(s.itemId, 35_000, {}, { reasonCode: 'wrong_card' }));
      },
    ],
    ['solo se guarda lo que llegó (mismo monto)', 3000, (s) => sent(revise(s.itemId, 3000, s.low, { reasonCode: 'condition_mismatch' }))],
  ];
  for (const [what, first, other] of OTHERS) {
    it(`MV-S12: «Aprobar» sin versión × «Bajar precio» (${what}) ⇒ 409 \`CONCURRENT_UPDATE\`, 0 escrituras, 0 correos y no se paga`, async () => {
      try {
        const s = await liveCut(first);
        const { r, before } = await approveCrossed(s, () => other(s));
        const after = await photo(s.id);
        const pay = await paySpei(s.id, await netOf(s.id));
        expect([codeOf(r), r.body.error?.details?.reason, codeOf(pay)]).toEqual([[409, 'CONFLICT'], 'CONCURRENT_UPDATE', [409, 'REVISION_PENDING']]);
        expect(after).toBe(before);
      } finally {
        await spanishBack();
      }
    });
  }

  it('MV-S12: sin cruce, con y sin el cuerpo de la pantalla, aprobar retira la baja por condición y paga lo pactado, como antes', async () => {
    try {
      for (const recv of [{}, { receivedLanguage: 'en', receivedProductId: null }] as Recv[]) {
        const s = await liveCut(35_000);
        const r = await approve(s.itemId, recv);
        expect([codeOf(r), r.body.itemStatus]).toEqual([[200, null], 'aprobada']);
        expect(await state(s.itemId)).toMatchObject({ st: 'aprobada', rev: 'cancelled', approved: (await lineOf(s.itemId)).offeredPriceCents });
        expect((await lineOf(s.itemId)).receivedVersionSet).toBe('receivedProductId' in recv);
        expect(mails).toHaveLength(1);
      }
    } finally {
      await spanishBack();
    }
  });

  // ═════════════════════════════ MV-Q12 · envío sin versión cruzado con uno a mano ═════════════════════════════
  for (const cents of [4000, 2000]) {
    it(`MV-Q12: un envío sin versión (${cents}) que leyó antes de que otro guardara 3000 a mano ⇒ 409, no escribe ni manda correo`, async () => {
      try {
        const s = await liveCut(null);
        const target = svc as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
        const real = target.loadRevisableItem.bind(svc);
        let before = '';
        const gate = jest.spyOn(target, 'loadRevisableItem').mockImplementationOnce(async (...args: unknown[]) => {
          const read = await real(...args);
          await sent(byHand(s.itemId, 3000, s.sin));
          before = await photo(s.id);
          return read;
        });
        const r = await revise(s.itemId, cents, {}, { reasonCode: 'condition_mismatch' });
        gate.mockRestore();
        expect([codeOf(r), r.body.error?.details?.reason]).toEqual([[409, 'CONFLICT'], 'CONCURRENT_UPDATE']);
        expect(await photo(s.id)).toBe(before);
        expect(await state(s.itemId)).toMatchObject({ st: 'ajustada', cents: 3000, why: 'version_mismatch' });
        expect(mails).toHaveLength(1);
      } finally {
        await spanishBack();
      }
    });
  }

  // ═════════════════════════════ MV-Q13 · re-proponer sin versión sobre una guardada a mano ═════════════════════════════
  it('MV-Q13: con la versión guardada a mano, un envío sin `received*` sigue siendo `version_mismatch`', async () => {
    const s = await leagueDeclared();
    expect((await byHand(s.itemId, 3000)).status).toBe(200);
    expect((await revise(s.itemId, 2000, {}, { reasonCode: 'condition_mismatch' })).status).toBe(200);
    expect(await state(s.itemId)).toMatchObject({ st: 'ajustada', cents: 2000, why: 'version_mismatch' });
  });
});
