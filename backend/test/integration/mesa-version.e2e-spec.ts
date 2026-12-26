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
    expect(audit?.after).toEqual({ revisedPriceCents: 3000, reasonCode: 'other', receivedProductId: null });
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
});
