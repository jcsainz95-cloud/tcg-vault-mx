/**
 * consolas-ancla.e2e-spec.ts — 💰 §CONSOLAS-ANCLA «el panel dice lo que la tienda paga» (API_CONTRACT_CONSOLAS_ANCLA, criterios 1-4 y 7-13),
 * por HTTP contra Postgres REAL. «Romper» = la tabla `PriceEvidence` renombrada. Propiedad: backend.
 */
import { E2EHarness, closeOpenSellRequests } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { PhotoService } from '../../src/modules/photo/photo.service';
import { PriceEvidenceService } from '../../src/modules/pricing/price-evidence.service';
import { resetEvidenceSignal } from '../../src/modules/pricing/price-evidence-signal';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { flushStockChanges } from '../../src/modules/pricing/stock-change';
import { usdToMxnCents } from '../../src/common/money';
import { DEFAULT_PRICING_CURVE, resolveBuyFromCurve } from '../../src/common/pricing-curve';
import { randomUUID } from 'crypto';
import { FakePpt, FakeTcgcsv, Fixture, cleanup, newFixture, withFakes } from './helpers/price-evidence-kit';

jest.setTimeout(240_000);

/** Mercado y ancla en centavos USD. */
const MARKET_USD = 4_000;
const ANCHOR_USD = 800;
const BOUNTY = 50_000_000;
const MANUAL = 55_000;
const CLABE = '012345678901234567';
const DIALS: [string, unknown][] = [
  ['buylist_cap_per_month_cents', 2_000_000_000],
  ['buylist_cap_per_request_cents', 2_000_000_000],
  ['ine_threshold_cents', 2_000_000_000],
  ['buylist_operator_offer_cap_cents', 2_000_000_000],
  ['buylist_minimum_request_cents', 0],
  ['buylist_minimum_offer_net_cents', 0],
  ['buylist_shipping_fee_cents', 0],
];
const TOUCHED = [...DIALS.map(([k]) => k), 'price_evidence_mode'];

type Finish = 'holofoil' | 'reverse_holo';
interface Pricing {
  market: { status: string; referenceMxnCents: number | null };
  buy: { suggestedCents: number | null; overrideCents: number | null; effectiveCents: number | null; source: string; premiumAtFloor: boolean; noVerifiedPrice?: true };
  sell: unknown;
  bounty?: { enabled: boolean; priceCents: number | null; effective: boolean; payoutCents: number | null; cappedByMarket: boolean; paused?: true; cappedByAnchor?: true } | null;
}
interface BountyList {
  data: { cardId: string; state: string; pricing: Pricing }[];
  counts: Record<string, number>;
  total: number;
}
interface Combo {
  finish: string;
  language: 'en' | 'es';
  stamp: { productId: number } | null;
  pattern: unknown;
  buySuggestedCents?: number | null;
  buyNoVerifiedPrice?: true;
}
interface World {
  cardId: string;
  number: string;
  cpId: string;
}

describe('E2E — §CONSOLAS-ANCLA: el panel dice lo que la tienda paga', () => {
  let h: E2EHarness;
  let pricing: PricingService;
  let evidence: PriceEvidenceService;
  let customer: string;
  let admin: string;
  let operator: string;
  let addressId: string;
  const fixtures: Fixture[] = [];
  let fx: Fixture;
  let FX = { rate: 20, bufferPct: 0 };
  let seq = 0;
  let pid = 960_000_000 + Math.floor(Math.random() * 30_000_000);
  const cardIds: string[] = [];
  let prev: { key: string; valueJson: unknown }[] = [];
  let spy: jest.SpyInstance;

  const today = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  const mxn = (usd: number) => usdToMxnCents(usd, FX.rate, FX.bufferPct);
  const curveOf = (cents: number) => resolveBuyFromCurve(cents, DEFAULT_PRICING_CURVE).cents as number;
  const setDial = async (key: string, value: unknown) => {
    await h.prisma.configSetting.upsert({ where: { key }, update: { valueJson: value as never }, create: { key, valueJson: value as never } });
    evidence.resetCache();
  };
  const mode = (m: 'off' | 'shadow' | 'on') => setDial('price_evidence_mode', m);
  const repairTable = async () => {
    await h.prisma.$executeRawUnsafe('ALTER TABLE IF EXISTS "PriceEvidence_roto" RENAME TO "PriceEvidence"');
    evidence.resetCache();
  };
  async function broken<T>(fn: () => Promise<T>): Promise<T> {
    await h.prisma.$executeRawUnsafe('ALTER TABLE "PriceEvidence" RENAME TO "PriceEvidence_roto"');
    evidence.resetCache();
    resetEvidenceSignal();
    try {
      return await fn();
    } finally {
      await repairTable();
    }
  }

  /** Carta + set_base con SU mercado y su evidencia de corte: `anchor` en USD, `null` = sin ancla, `undefined` = sin fila de evidencia. */
  async function world(o: { anchor?: number | null; finish?: Finish; market?: number | null; set?: Fixture } = {}): Promise<World> {
    seq += 1;
    const set = o.set ?? fx;
    const finish = o.finish ?? 'holofoil';
    const number = String(seq);
    const card = await h.prisma.card.create({
      data: { externalId: `ca-${set.setExternalId}-${seq}`, setId: set.setId, name: `CA ${set.setExternalId} ${seq}`, number, numberSort: seq, rarity: 'Rare', rarityCanonical: 'Rare', availableFinishes: [finish] },
    });
    cardIds.push(card.id);
    set.cardIds.push(card.id);
    const base = await h.prisma.cardProduct.create({ data: { cardId: card.id, tcgplayerProductId: (pid += 1), kind: 'set_base', name: card.name, finishes: [finish] } });
    const market = o.market === undefined ? MARKET_USD : o.market;
    if (market != null) {
      await h.prisma.priceReference.create({
        data: { cardId: card.id, productType: 'raw', gradeKey: 'raw:NM', finish, source: 'tcgcsv_singles', priceMxnCents: mxn(market), capturedDate: today(), refKind: 'market' },
      });
    }
    if (o.anchor !== undefined) await cut(base.id, finish, o.anchor);
    return { cardId: card.id, number, cpId: base.id };
  }
  async function cut(cardProductId: string, finish: Finish, anchor: number | null) {
    await h.prisma.priceEvidence.create({
      data: { cardProductId, finish, lowUsdCents: anchor, midUsdCents: anchor, highUsdCents: anchor, marketUsdCents: MARKET_USD, verdict: 'sin_respaldo', verdictSince: new Date(), capturedDate: today(), buyAnchorUsdCents: anchor, sellOwnAnchorUsdCents: anchor },
    });
    evidence.resetCache();
  }
  const override = (w: World, data: { buyOverrideCents?: number; bountyEnabled?: boolean; bountyPriceCents?: number; bountyTargetQty?: number }, finish: Finish = 'holofoil') =>
    h.prisma.variantPriceOverride.create({ data: { cardId: w.cardId, productType: 'raw', gradeKey: 'raw:NM', finish, ...data } });
  const bountied = (w: World, extra: { buyOverrideCents?: number } = {}) => override(w, { bountyEnabled: true, bountyPriceCents: BOUNTY, bountyTargetQty: 3, ...extra });
  const dropOverrides = () => h.prisma.variantPriceOverride.deleteMany({ where: { cardId: { in: cardIds } } });

  // ─── las superficies ───
  async function binderCells(set: Fixture = fx) {
    const r = await h.api<{ cells: { cardId: string; variants: { finish: string; pricing?: Pricing }[] }[] }>('GET', `/admin/inventory/master-sets/${set.setId}`, { token: admin });
    expect([r.status, r.status === 200 ? '' : JSON.stringify(r.body)]).toEqual([200, '']);
    return r.body.cells;
  }
  const binderOf = async (w: World) => (await binderCells()).find((c) => c.cardId === w.cardId)!.variants[0].pricing!;
  async function bounties(set: Fixture = fx, query = ''): Promise<BountyList> {
    const r = await h.api<BountyList>('GET', `/admin/pricing/bounties?setId=${set.setId}&pageSize=100${query}`, { token: admin });
    expect([r.status, r.status === 200 ? '' : JSON.stringify(r.body)]).toEqual([200, '']);
    return r.body;
  }
  const bountyRow = async (w: World) => (await bounties()).data.find((d) => d.cardId === w.cardId)!;
  async function controls(w: World, body: Record<string, unknown>, finish: Finish = 'holofoil'): Promise<{ status: number; pricing: Pricing; error?: unknown }> {
    const r = await h.api<{ pricing: Pricing; error?: unknown }>('PUT', `/admin/pricing/variant-controls/${w.cardId}/${finish}`, { token: admin, json: body });
    return { status: r.status, pricing: r.body.pricing, error: r.body.error };
  }
  /** Las tres superficies de consola de una carta. `controls` = PUT sin campos (lectura tras el write). */
  const surfaces = async (w: World) => ({ binder: await binderOf(w), bounty: await bountyRow(w), controls: (await controls(w, {})).pricing });
  const quoteOf = async (w: World, finish: Finish = 'holofoil') => {
    const r = await h.api<{ quote: { quotedPriceCents: number | null } }>('POST', '/buylist/quote', { json: { cardId: w.cardId, productType: 'raw', rawCondition: 'NM', finish } });
    expect(r.status).toBe(200);
    return r.body.quote.quotedPriceCents;
  };

  async function request(w: World[]): Promise<string> {
    await closeOpenSellRequests(h.prisma);
    const items = w.map((x) => ({ cardId: x.cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil', qty: 1 }));
    const r = await h.api<{ sellRequestId: string }>('POST', '/buylist/requests', { token: customer, json: { items, clabe: CLABE, addressId } });
    expect([r.status, r.status === 201 ? '' : JSON.stringify(r.body)]).toEqual([201, '']);
    return r.body.sellRequestId;
  }

  const versionsOf = async (w: World, token = admin): Promise<Combo[]> => {
    const r = await h.api<{ combos: Combo[] }>('GET', `/admin/inventory/cards/${w.cardId}/versions`, { token });
    expect([r.status, r.status === 200 ? '' : JSON.stringify(r.body)]).toEqual([200, '']);
    return r.body.combos;
  };
  const previewOf = async (ws: World[], token = admin): Promise<{ cardId: string; versions: Combo[] }[]> => {
    const r = await h.api<{ cards: { cardId: string; versions: Combo[] }[] }>('POST', '/admin/inventory/items/batch/preview', { token, json: { cardIds: ws.map((w) => w.cardId), detail: 'full' } });
    expect([r.status, r.status === 200 ? '' : JSON.stringify(r.body)]).toEqual([200, '']);
    return r.body.cards;
  };
  /** La combinación en `GET …/versions` Y en la consulta del lote (el mismo decisor): deben coincidir. */
  async function combo(w: World, language: 'en' | 'es', productId: number | null = null, finish: Finish = 'holofoil'): Promise<Combo> {
    const pick = (cs: Combo[]) => cs.find((c) => c.language === language && c.finish === finish && (c.stamp?.productId ?? null) === productId && (productId != null || !c.pattern))!;
    const one = pick(await versionsOf(w));
    const many = pick((await previewOf([w]))[0].versions);
    expect({ cents: many.buySuggestedCents, mark: many.buyNoVerifiedPrice }).toEqual({ cents: one.buySuggestedCents, mark: one.buyNoVerifiedPrice });
    return one;
  }
  const spanishPct = async () => {
    const all = await versionsOf(await world());
    return (all.find((c) => c.language === 'es') as unknown as { appliedMarketPct: number }).appliedMarketPct;
  };
  async function league(w: World, o: { anchor?: number | null; market?: number | null; inheritsBase?: boolean }): Promise<number> {
    const cp = await h.prisma.cardProduct.create({ data: { cardId: w.cardId, tcgplayerProductId: (pid += 1), kind: 'stamped', stampType: 'league', stampLabel: 'League', name: 'League', finishes: ['holofoil'], inheritsBase: o.inheritsBase ?? false } });
    if (o.market != null) {
      await h.prisma.priceReference.create({ data: { cardId: w.cardId, cardProductId: cp.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: mxn(o.market), capturedDate: today(), refKind: 'market' } });
    }
    if (o.anchor !== undefined) await cut(cp.id, 'holofoil', o.anchor);
    return cp.tcgplayerProductId;
  }
  /** Carta de patrón (pieza `reverse_holo`, fila de mercado y evidencia en «holofoil» de SU producto). */
  async function patternWorld(anchor: number | null): Promise<{ w: World; productId: number }> {
    const w = await world({ finish: 'reverse_holo' });
    const cp = await h.prisma.cardProduct.create({ data: { cardId: w.cardId, tcgplayerProductId: (pid += 1), kind: 'variant', pattern: 'poke_ball', patternLabel: 'Poke Ball Pattern', name: 'Poke Ball', finishes: ['holofoil'] } });
    await h.prisma.priceReference.create({ data: { cardId: w.cardId, cardProductId: cp.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: mxn(MARKET_USD), capturedDate: today(), refKind: 'market' } });
    await cut(cp.id, 'holofoil', anchor);
    return { w, productId: cp.tcgplayerProductId };
  }

  // ─── alta por foto ───
  const PHOTO = (w: World, extra: Record<string, unknown> = {}) => ({
    source: 'photo', productType: 'raw', acquisitionType: 'compra', cardId: w.cardId, finish: 'holofoil', language: 'en', rawCondition: 'NM', ...extra,
  });
  const confirmPhoto = (token: string, items: unknown[]) =>
    h.api<{ results: { ok: boolean }[]; error?: { code: string; details?: Record<string, unknown> } }>('POST', '/admin/inventory/items/batch', { token, json: { batchKey: randomUUID(), items } });
  const piecesOf = (w: World) => h.prisma.inventoryItem.findMany({ where: { cardId: w.cardId }, select: { acquisitionCostCents: true } });
  const costsOf = async (w: World) => (await piecesOf(w)).map((p) => p.acquisitionCostCents);
  const pct70 = (cents: number) => Math.round(cents * 0.7);
  /** `prefill` por el cuerpo real de la respuesta del reconocimiento (sin visión): súper-admin, modo alta. */
  async function prefillOf(w: World) {
    const svc = h.app.get(PhotoService) as unknown as { respond(role: string, mode: string, shotId: string, s: unknown): Promise<{ candidates: { prefill?: unknown; versions?: { language: string; buySuggestedCents?: number | null; marketCents?: number | null }[] }[] }> };
    const r = await svc.respond('super_admin', 'alta', randomUUID(), { status: 'recognized', kind: 'single', source: 'vision', read: {}, candidates: [{ kind: 'single', cardId: w.cardId, finish: 'holofoil', language: 'en' }] });
    return r.candidates[0];
  }

  /**
   * El recálculo de precios en segundo plano también lee `PriceEvidence` y los espías cuentan TODO el proceso: las piezas de las
   * pruebas de foto dejan un aviso `cost_change` con debounce de 2 s cuya corrida (leyendo aún `on`) caía dentro del conteo.
   */
  async function backgroundIdle() {
    const listing = h.app.get(ListingPriceService);
    await flushStockChanges(); // lo que aún espera al temporizador
    await listing.drainQueued(); // las filas durables y la pasada en vuelo (cadena aparte: `idle()` sola no la espera)
    await listing.idle();
  }

  /** Cuenta las lecturas de `PriceEvidence` que hace `fn`. */
  async function reads<T>(fn: () => Promise<T>): Promise<{ n: number; out: T }> {
    await backgroundIdle();
    evidence.resetCache();
    const spies = (['findMany', 'findUnique', 'findFirst', 'count'] as const).map((m) => jest.spyOn(h.prisma.priceEvidence, m));
    try {
      const out = await fn();
      return { n: spies.reduce((a, s) => a + s.mock.calls.length, 0), out };
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  }

  beforeAll(async () => {
    h = await E2EHarness.create(withFakes(new FakeTcgcsv(), new FakePpt()));
    await seedE2E(h.prisma);
    pricing = h.app.get(PricingService);
    evidence = h.app.get(PriceEvidenceService);
    await repairTable().catch(() => undefined);
    FX = (await pricing.fxSnapshotSafe()) ?? FX;
    customer = await h.login(E2E_USERS.customer2.email, E2E_USERS.customer2.password);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    const u = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer2.email } });
    addressId = (await h.prisma.address.findFirstOrThrow({ where: { userId: u.id } })).id;
    prev = await h.prisma.configSetting.findMany({ where: { key: { in: TOUCHED } }, select: { key: true, valueJson: true } });
    for (const [k, v] of DIALS) await setDial(k, v);
    await h.prisma.kycProfile.upsert({
      where: { userId: u.id },
      update: { capPerMonthCentsOverride: 2_000_000_000, capPerRequestCentsOverride: 2_000_000_000, ineFrontKey: 'kyc/ca-front', ineBackKey: 'kyc/ca-back' },
      create: { userId: u.id, capPerMonthCentsOverride: 2_000_000_000, capPerRequestCentsOverride: 2_000_000_000, ineFrontKey: 'kyc/ca-front', ineBackKey: 'kyc/ca-back' },
    });
    fx = await newFixture(h.prisma, 'ca');
    fixtures.push(fx);
    spy = jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (_m: MailMessage) => ({ id: 'm' }) as never);
  });

  beforeEach(async () => {
    await repairTable();
    await mode('on');
    resetEvidenceSignal();
    await dropOverrides();
  });

  afterAll(async () => {
    spy?.mockRestore();
    if (!h) return;
    await repairTable();
    await dropOverrides();
    await closeOpenSellRequests(h.prisma);
    await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
    await cleanup(h.prisma, fixtures);
    // Las confirmaciones por foto dejan auditoría del operador; `photo.e2e-spec` la cuenta en la misma base.
    await h.prisma.auditLog.deleteMany({ where: { action: { in: ['inventory.photo_create', 'inventory.photo_cost_ignored'] } } });
    await h.prisma.configSetting.deleteMany({ where: { key: { in: TOUCHED } } });
    for (const r of prev) await h.prisma.configSetting.create({ data: { key: r.key, valueJson: r.valueJson as never } });
    await h.close();
  });

  /** Lo que una consola en pausa NUNCA dice: compra sobre el mercado sin comprobar ni el bounty pagando. */
  function expectPaused(p: Pricing, o: { manual?: number } = {}) {
    expect(p.buy).toMatchObject({ suggestedCents: null, effectiveCents: o.manual ?? null, source: o.manual != null ? 'override' : 'pending', noVerifiedPrice: true });
    expect(p.bounty).toMatchObject({ enabled: true, priceCents: BOUNTY, effective: false, payoutCents: null, cappedByMarket: false, paused: true });
    expect(p.bounty!.cappedByAnchor).toBeUndefined();
    expect(p.market).toMatchObject({ status: 'priced', referenceMxnCents: mxn(MARKET_USD) });
  }

  // ───────────────────────────── 1 ─────────────────────────────
  it('1: sin ancla ⇒ binder, Bounties y controles en pausa (compra null, `en_pausa`, ningún pago de bounty); `market` y `sell` intactos', async () => {
    const w = await world({ anchor: null });
    await bountied(w);
    const on = await surfaces(w);
    await mode('off');
    const off = await surfaces(w);
    await mode('on');
    for (const p of [on.binder, on.bounty.pricing, on.controls]) {
      expectPaused(p);
      expect(p.sell).toEqual(off.binder.sell);
      expect(p.market).toEqual(off.binder.market);
    }
    expect(on.bounty.state).toBe('en_pausa');
    expect((await bounties()).counts).toMatchObject({ en_pausa: 1, activa: 0, rebasada: 0 });
    expect((await bounties(fx, '&state=en_pausa')).data.map((d) => d.cardId)).toEqual([w.cardId]);
    expect(await quoteOf(w)).toBeNull();
  });

  // ───────────────────────────── 2 ─────────────────────────────
  it('2: con precio a mano 55000 ⇒ efectivo 55000 en las tres y la pausa sigue visible; `enabled` y `priceCents` se conservan', async () => {
    const w = await world({ anchor: null });
    await bountied(w, { buyOverrideCents: MANUAL });
    const s = await surfaces(w);
    for (const p of [s.binder, s.bounty.pricing, s.controls]) {
      expectPaused(p, { manual: MANUAL });
      expect(p.buy.overrideCents).toBe(MANUAL);
    }
    expect(s.bounty.state).toBe('en_pausa');
    expect(await quoteOf(w)).toBe(MANUAL);
  });

  // ───────────────────────────── 3 ─────────────────────────────
  it('3: con ancla A la consola dice lo que cotiza; bounty topado ⇒ `cappedByAnchor`; sin bounty, sugerido sobre A', async () => {
    const w = await world({ anchor: ANCHOR_USD });
    await bountied(w);
    const s = await surfaces(w);
    const quoted = await quoteOf(w);
    expect(quoted).toBe(mxn(ANCHOR_USD));
    for (const p of [s.binder, s.bounty.pricing, s.controls]) {
      expect(p.buy).toMatchObject({ effectiveCents: quoted, source: 'bounty', suggestedCents: curveOf(mxn(ANCHOR_USD)) });
      expect(p.bounty).toMatchObject({ payoutCents: quoted, cappedByMarket: true, cappedByAnchor: true, effective: true });
      expect(p.bounty!.paused).toBeUndefined();
      expect(p.buy.noVerifiedPrice).toBeUndefined();
    }
    expect(s.bounty.state).toBe('activa');
    expect((await bounties()).counts.en_pausa).toBeUndefined();
    await dropOverrides();
    const plain = await binderOf(w);
    expect(plain.buy.effectiveCents).toBe(await quoteOf(w));
    expect(plain.buy.effectiveCents).toBe(curveOf(mxn(ANCHOR_USD)));
  });

  it('3: `versions[]` y la consulta del lote parten de A — normal (en/es), liga, liga que hereda y patrón (misma llave que la cotización)', async () => {
    const pct = await spanishPct();
    const es = (cents: number) => Math.round((cents * pct) / 100);
    const fromA = curveOf(mxn(ANCHOR_USD));
    const w = await world({ anchor: ANCHOR_USD });
    const own = await league(w, { anchor: ANCHOR_USD * 2, market: MARKET_USD });
    const inherits = await league(w, { inheritsBase: true });
    expect((await combo(w, 'en')).buySuggestedCents).toBe(fromA);
    expect((await combo(w, 'es')).buySuggestedCents).toBe(es(fromA));
    expect((await combo(w, 'en', own)).buySuggestedCents).toBe(curveOf(mxn(ANCHOR_USD * 2)));
    expect((await combo(w, 'en', inherits)).buySuggestedCents).toBe(fromA);
    expect((await combo(w, 'es', inherits)).buySuggestedCents).toBe(es(fromA));
    const pat = await patternWorld(ANCHOR_USD);
    expect((await combo(pat.w, 'en', null, 'reverse_holo')).buySuggestedCents).toBe(curveOf(mxn(MARKET_USD))); // la reverse normal no tiene corte
    const patternCombo = (await versionsOf(pat.w)).find((c) => c.pattern && c.language === 'en')!;
    expect(patternCombo.buySuggestedCents).toBe(fromA);
    const q = await h.api<{ quote: { quotedPriceCents: number } }>('POST', '/buylist/quote', { json: { cardId: pat.w.cardId, productType: 'raw', rawCondition: 'NM', finish: 'reverse_holo', productId: pat.productId } });
    expect(q.body.quote.quotedPriceCents).toBe(fromA);
  });

  // ───────────────────────────── 13 ─────────────────────────────
  it('13: súper-admin — sin ancla y sin precio a mano `null` + `buyNoVerifiedPrice`; con a mano 55000, también sin mercado; el operador, ninguna de las dos claves', async () => {
    const bare = await world({ anchor: null });
    await bountied(bare);
    const manual = await world({ anchor: null });
    await bountied(manual, { buyOverrideCents: MANUAL });
    const noMarket = await world({ anchor: null, market: null });
    await bountied(noMarket, { buyOverrideCents: MANUAL });
    const noRow = await world({ market: null });
    await override(noRow, { buyOverrideCents: MANUAL });
    const anchored = await world({ anchor: ANCHOR_USD });
    await bountied(anchored);

    for (const lang of ['en', 'es'] as const) expect(await combo(bare, lang)).toMatchObject({ buySuggestedCents: null, buyNoVerifiedPrice: true });
    for (const w of [manual, noMarket]) expect(await combo(w, 'en')).toMatchObject({ buySuggestedCents: MANUAL, buyNoVerifiedPrice: true });
    expect((await combo(manual, 'es')).buySuggestedCents).toBeNull(); // el precio a mano es solo inglés sin liga
    const plain = await combo(noRow, 'en');
    expect(plain.buySuggestedCents).toBe(MANUAL);
    expect(plain).not.toHaveProperty('buyNoVerifiedPrice');
    const ok = await combo(anchored, 'en');
    expect(ok.buySuggestedCents).toBe(mxn(ANCHOR_USD));
    expect(ok).not.toHaveProperty('buyNoVerifiedPrice');

    for (const combos of [await versionsOf(manual, operator), (await previewOf([manual, bare], operator))[0].versions]) {
      for (const c of combos) {
        expect(c).not.toHaveProperty('buySuggestedCents');
        expect(c).not.toHaveProperty('buyNoVerifiedPrice');
      }
    }
    await broken(async () => {
      expect(await combo(anchored, 'en')).toMatchObject({ buySuggestedCents: null, buyNoVerifiedPrice: true });
    });
  });

  it('S5: la consulta del lote con 200 cartas y evidencia: las consultas no crecen por carta y p95 ≤ 2 s', async () => {
    const set = await newFixture(h.prisma, 'ca-s5');
    fixtures.push(set);
    const all: World[] = [];
    for (let i = 0; i < 200; i++) {
      const w = await world({ anchor: i % 2 ? null : ANCHOR_USD, set });
      await bountied(w);
      all.push(w);
    }
    const count = async (ws: World[]) => {
      evidence.resetCache();
      const spies = [h.prisma.priceEvidence, h.prisma.cardProduct, h.prisma.priceReference, h.prisma.card].flatMap((d) => [jest.spyOn(d, 'findMany'), jest.spyOn(d, 'findUnique')]);
      try {
        await previewOf(ws);
        return spies.reduce((a, s) => a + s.mock.calls.length, 0);
      } finally {
        spies.forEach((s) => s.mockRestore());
      }
    };
    expect(await count(all)).toBe(await count(all.slice(0, 5)));
    expect((await reads(() => previewOf(all))).n).toBe((await reads(() => previewOf(all.slice(0, 5)))).n);
    const ms: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t = Date.now();
      await previewOf(all);
      ms.push(Date.now() - t);
    }
    ms.sort((a, b) => a - b);
    console.log(`S5 ms p50=${ms[9]} p95=${ms[18]} max=${ms[19]}`);
    expect(ms[18]).toBeLessThanOrEqual(2000);
  });

  // ───────────────────────────── 4 ─────────────────────────────
  it('4: evidencia ilegible o sin tipo de cambio ⇒ 200 en pausa en las tres (como 1)', async () => {
    const w = await world({ anchor: ANCHOR_USD });
    await bountied(w);
    await broken(async () => {
      const s = await surfaces(w);
      for (const p of [s.binder, s.bounty.pricing, s.controls]) expectPaused(p);
      expect(s.bounty.state).toBe('en_pausa');
    });
    const noFx = jest.spyOn(pricing, 'fxSnapshotSafe').mockResolvedValue(null);
    try {
      const s = await surfaces(w);
      for (const p of [s.binder, s.bounty.pricing, s.controls]) expectPaused(p);
    } finally {
      noFx.mockRestore();
    }
  });

  // ───────────────────────────── 5 ─────────────────────────────
  it('5: foto, operador: sin ancla ⇒ 422 `no_verified_price` y 0 piezas (envío entero); con A < mercado, costo = 70 % de A', async () => {
    const bare = await world({ anchor: null });
    const ok = await world({ anchor: ANCHOR_USD });
    const r = await confirmPhoto(operator, [PHOTO(ok), PHOTO(bare)]);
    expect([r.status, r.body.error?.code, r.body.error?.details]).toEqual([422, 'PHOTO_MARKET_UNAVAILABLE', { index: 1, reason: 'no_verified_price' }]);
    expect([await piecesOf(ok), await piecesOf(bare)]).toEqual([[], []]);
    expect((await confirmPhoto(operator, [PHOTO(ok, { acquisitionCostCents: 1 })])).status).toBe(200);
    expect(await costsOf(ok)).toEqual([pct70(mxn(ANCHOR_USD))]);
    const noMarket = await world({ anchor: null, market: null });
    const nm = await confirmPhoto(operator, [PHOTO(noMarket)]);
    expect([nm.status, nm.body.error?.details]).toEqual([422, { index: 0 }]); // sin mercado, como hoy
    const noRow = await world();
    expect((await confirmPhoto(operator, [PHOTO(noRow)])).status).toBe(200);
    expect(await costsOf(noRow)).toEqual([pct70(mxn(MARKET_USD))]);
  });

  it('5b: `prefill` y `versions[]` del reconocimiento — sin ancla la compra va `null` (el mercado sigue); con ancla, 70 % del menor', async () => {
    const bare = await world({ anchor: null });
    const b = await prefillOf(bare);
    expect(b.prefill).toEqual({ marketCents: mxn(MARKET_USD), buySuggestedCents: null });
    expect(b.versions!.find((v) => v.language === 'en')!.buySuggestedCents).toBeNull();
    const ok = await world({ anchor: ANCHOR_USD });
    const a = await prefillOf(ok);
    expect(a.prefill).toEqual({ marketCents: mxn(MARKET_USD), buySuggestedCents: pct70(mxn(ANCHOR_USD)) });
    await mode('off');
    expect((await prefillOf(bare)).prefill).toEqual({ marketCents: mxn(MARKET_USD), buySuggestedCents: pct70(mxn(MARKET_USD)) });
  });

  // ───────────────────────────── 12 ─────────────────────────────
  it('12: foto, súper-admin, A < costo ≤ mercado sin confirmar ⇒ 400 `COST_ABOVE_MARKET` (`above_verified_price`), 0 piezas; confirmado guarda; sin ancla, contra el mercado', async () => {
    const w = await world({ anchor: ANCHOR_USD });
    const cost = mxn(ANCHOR_USD) + 100;
    const r = await confirmPhoto(admin, [PHOTO(w, { acquisitionCostCents: cost })]);
    expect([r.status, r.body.error?.code, r.body.error?.details]).toEqual([400, 'COST_ABOVE_MARKET', { index: 0, marketCents: mxn(ANCHOR_USD), reason: 'above_verified_price' }]);
    expect(await piecesOf(w)).toEqual([]);
    expect((await confirmPhoto(admin, [PHOTO(w, { acquisitionCostCents: cost, confirmAboveMarket: true })])).status).toBe(200);
    expect(await costsOf(w)).toEqual([cost]);
    const bare = await world({ anchor: null });
    expect((await confirmPhoto(admin, [PHOTO(bare, { acquisitionCostCents: mxn(MARKET_USD) })])).status).toBe(200);
    const above = await confirmPhoto(admin, [PHOTO(bare, { acquisitionCostCents: mxn(MARKET_USD) + 1 })]);
    expect([above.status, above.body.error?.details]).toEqual([400, { index: 0, marketCents: mxn(MARKET_USD) }]);
    const none = await confirmPhoto(admin, [PHOTO(bare)]); // sin teclear costo no hay de dónde sacarlo
    expect([none.status, none.body.error?.details]).toEqual([422, { index: 0, reason: 'no_verified_price' }]);
  });

  // ───────────────────────────── 15 ─────────────────────────────
  it('15: foto en español, mercado inglés 100000, ancla 50000, español 75 % ⇒ costo 26250 (tope = ancla × %); patrón, con SU ancla', async () => {
    const fx20 = jest.spyOn(pricing, 'fxSnapshotSafe').mockResolvedValue({ rate: 20, bufferPct: 0 });
    const prevPct = await h.prisma.configSetting.findUnique({ where: { key: 'spanish_market_pct' } });
    await setDial('spanish_market_pct', 75);
    try {
      const w = await world({ anchor: 2_500, market: null }); // 2500 USD¢ × 20 = 50000
      await h.prisma.priceReference.create({ data: { cardId: w.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: 100_000, capturedDate: today(), refKind: 'market' } });
      // El ancla de VENTA en el mercado: así el mercado de la línea ES es 100000 × 75 % y solo el ancla de COMPRA × % puede topar.
      await h.prisma.priceEvidence.updateMany({ where: { cardProductId: w.cpId }, data: { sellOwnAnchorUsdCents: 5_000, midUsdCents: 5_000 } });
      evidence.resetCache();
      expect((await confirmPhoto(operator, [PHOTO(w, { language: 'es' })])).status).toBe(200);
      expect(await costsOf(w)).toEqual([26_250]);
      const pat = await patternWorld(2_500);
      expect((await confirmPhoto(operator, [PHOTO(pat.w, { finish: 'reverse_holo', cardProductId: pat.productId })])).status).toBe(200);
      expect(await costsOf(pat.w)).toEqual([35_000]);
    } finally {
      fx20.mockRestore();
      if (prevPct) await setDial('spanish_market_pct', prevPct.valueJson);
      else await h.prisma.configSetting.delete({ where: { key: 'spanish_market_pct' } });
    }
  });

  // ───────────────────────────── 20 ─────────────────────────────
  it('20: foto con patrón — mercado y ancla del MISMO patrón, por código o por `cardProductId`; sin mercado, como «sin mercado»', async () => {
    const fx20 = jest.spyOn(pricing, 'fxSnapshotSafe').mockResolvedValue({ rate: 20, bufferPct: 0 });
    // Reverse normal 1000, patrón 8220 (MXN centavos); ancla del patrón en USD¢ × 20.
    const mk = async (anchor: number, patternMarket: number | null = 8_220) => {
      const w = await world({ finish: 'reverse_holo', market: null });
      const ref = { cardId: w.cardId, productType: 'raw' as const, gradeKey: 'raw:NM', source: 'tcgcsv_singles' as const, capturedDate: today(), refKind: 'market' as const };
      await h.prisma.priceReference.create({ data: { ...ref, finish: 'reverse_holo', priceMxnCents: 1_000 } });
      const cp = await h.prisma.cardProduct.create({ data: { cardId: w.cardId, tcgplayerProductId: (pid += 1), kind: 'variant', pattern: 'poke_ball', patternLabel: 'Poke Ball Pattern', name: 'Poke Ball', finishes: ['holofoil'] } });
      if (patternMarket != null) await h.prisma.priceReference.create({ data: { ...ref, cardProductId: cp.id, finish: 'holofoil', priceMxnCents: patternMarket } });
      await cut(cp.id, 'holofoil', anchor);
      return { w, byCode: PHOTO(w, { finish: 'reverse_holo', pattern: 'poke_ball' }), byId: PHOTO(w, { finish: 'reverse_holo', cardProductId: cp.tcgplayerProductId }) };
    };
    const costOf = async (anchor: number, how: 'byCode' | 'byId') => {
      const p = await mk(anchor);
      expect((await confirmPhoto(operator, [p[how]])).status).toBe(200);
      return costsOf(p.w);
    };
    try {
      for (const [m, anchor, cents] of [['off', 300, 5_754], ['on', 500, 5_754], ['on', 300, 4_200]] as const) {
        await mode(m);
        expect({ m, anchor, code: await costOf(anchor, 'byCode'), id: await costOf(anchor, 'byId') }).toEqual({ m, anchor, code: [cents], id: [cents] });
      }
      await mode('on');
      const bare = await mk(500, null);
      for (const line of [bare.byCode, bare.byId]) {
        const r = await confirmPhoto(operator, [line]);
        expect([r.status, r.body.error?.code, r.body.error?.details]).toEqual([422, 'PHOTO_MARKET_UNAVAILABLE', { index: 0 }]);
      }
      expect(await piecesOf(bare.w)).toEqual([]);
      // `COST_ABOVE_MARKET` del súper-admin: contra el mercado del patrón, no contra el de la reverse normal.
      const top = await mk(500);
      const above = await confirmPhoto(admin, [{ ...top.byCode, acquisitionCostCents: 8_221 }]);
      expect([above.status, above.body.error?.details]).toEqual([400, { index: 0, marketCents: 8_220 }]);
      expect((await confirmPhoto(admin, [{ ...top.byCode, acquisitionCostCents: 8_220 }])).status).toBe(200);
      expect(await costsOf(top.w)).toEqual([8_220]);
      // La reverse normal de la misma carta (`pattern: null`) sigue con SU mercado.
      const normal = await mk(500);
      expect((await confirmPhoto(operator, [PHOTO(normal.w, { finish: 'reverse_holo', pattern: null })])).status).toBe(200);
      expect(await costsOf(normal.w)).toEqual([700]);
    } finally {
      fx20.mockRestore();
    }
  });

  // ───────────────────────────── 7 ─────────────────────────────
  it('7: mesa de decisión, bounty en pausa con meta ⇒ `bountyActive:false`, `bountyPaused`, regla `variant_cap`; con ancla, como hoy', async () => {
    const paused = await world({ anchor: null });
    const live = await world({ anchor: ANCHOR_USD });
    await bountied(paused);
    await bountied(live);
    const id = await request([paused, live]);
    const r = await h.api<Record<string, unknown>>('GET', `/admin/buylist/${id}/decision-table`, { token: admin });
    expect(r.status).toBe(200);
    const found: Record<string, unknown>[] = [];
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        if (o.suggestion) found.push(o);
        else Object.values(o).forEach(walk);
      }
    };
    walk(r.body);
    const suggestionOf = (w: World) => found.find((l) => JSON.stringify(l).includes(w.cardId))!.suggestion;
    expect(suggestionOf(paused)).toMatchObject({ bountyActive: false, bountyPaused: true, rule: 'variant_cap' });
    expect(suggestionOf(live)).toMatchObject({ bountyActive: true, rule: 'bounty_target', thresholdQty: 3 });
    expect(suggestionOf(live)).not.toHaveProperty('bountyPaused');
  });

  // ───────────────────────────── 8 ─────────────────────────────
  it('8: solicitud de una carta sin ancla, con mercado y sin precio ⇒ 0 `PendingPriceEntry`, ni abre ni cierra', async () => {
    const w = await world({ anchor: null });
    const open = await world({ anchor: null });
    const before = await h.prisma.pendingPriceEntry.create({ data: { cardId: open.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', reason: 'no_market', status: 'open', context: 'buylist' } });
    await request([w, open]);
    expect(await h.prisma.pendingPriceEntry.count({ where: { cardId: w.cardId } })).toBe(0);
    const rows = await h.prisma.pendingPriceEntry.findMany({ where: { cardId: open.cardId } });
    expect(rows).toEqual([before]);
    // Sin mercado crudo NO es este caso: la entrada se abre como siempre.
    const noMarket = await world({ anchor: null, market: null });
    await request([noMarket]);
    expect(await h.prisma.pendingPriceEntry.count({ where: { cardId: noMarket.cardId } })).toBe(1);
  });

  // ───────────────────────────── 9 ─────────────────────────────
  for (const m of ['off', 'shadow'] as const) {
    it(`9: \`${m}\`: consolas iguales a las de sin evidencia (mismas claves) y 0 lecturas de \`PriceEvidence\``, async () => {
      const w = await world({ anchor: null });
      const bare = await world();
      await bountied(w);
      await bountied(bare);
      await mode(m);
      const money = (cs: Combo[]) => cs.map((c) => ({ language: c.language, cents: c.buySuggestedCents, mark: c.buyNoVerifiedPrice }));
      const { n, out } = await reads(async () => ({
        a: await surfaces(w),
        b: await surfaces(bare),
        va: money(await versionsOf(w)),
        vb: money(await versionsOf(bare)),
      }));
      expect(out.va).toEqual(out.vb);
      expect(n).toBe(0);
      expect(out.a.binder).toEqual(out.b.binder);
      expect(out.a.controls).toEqual(out.b.controls);
      expect(out.a.bounty.pricing).toEqual(out.b.bounty.pricing);
      expect(out.a.bounty.state).toBe('activa');
      expect(out.a.binder.bounty!.payoutCents).toBe(mxn(MARKET_USD));
      const keys = JSON.stringify(out);
      for (const k of ['noVerifiedPrice', 'buyNoVerifiedPrice', 'paused', 'cappedByAnchor', 'en_pausa']) expect(keys).not.toContain(k);
      expect((await bounties()).counts).not.toHaveProperty('en_pausa');
    });
  }

  // ───────────────────────────── 10 ─────────────────────────────
  it('10: binder y Bounties con 300 variantes consultan la evidencia las mismas veces que con 5', async () => {
    const build = async (n: number) => {
      const set = await newFixture(h.prisma, `ca10-${n}`);
      fixtures.push(set);
      for (let i = 0; i < n; i++) {
        const w = await world({ anchor: i % 2 ? null : ANCHOR_USD, set });
        await bountied(w);
      }
      return set;
    };
    const small = await build(5);
    const big = await build(300);
    const count = async (set: Fixture) => ({
      binder: (await reads(() => binderCells(set))).n,
      bounties: (await reads(() => bounties(set))).n,
    });
    const five = await count(small);
    expect((await binderCells(big)).length).toBe(300);
    expect(await count(big)).toEqual(five);
    expect(five.bounties).toBe(1);
  });

  // ───────────────────────────── 11 ─────────────────────────────
  it('11: guardar un bounty sin ancla ⇒ 200 con `paused` (la regla no se juzga contra el mercado sin comprobar); con ancla sí', async () => {
    const w = await world({ anchor: null });
    const low = curveOf(mxn(MARKET_USD)) - 1_000;
    const body = { bounty: { enabled: true, priceCents: low, targetQty: 2 } };
    const saved = await controls(w, body);
    expect([saved.status, saved.error]).toEqual([200, undefined]);
    expect(saved.pricing.bounty).toMatchObject({ enabled: true, priceCents: low, paused: true, payoutCents: null });
    const anchored = await world({ anchor: ANCHOR_USD });
    const rejected = await controls(anchored, { bounty: { enabled: true, priceCents: curveOf(mxn(ANCHOR_USD)) - 100, targetQty: 2 } });
    expect(rejected.status).toBe(422);
    await mode('off');
    expect((await controls(w, body)).status).toBe(422);
  });
});
