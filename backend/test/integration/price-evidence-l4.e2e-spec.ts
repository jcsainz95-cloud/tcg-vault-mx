/**
 * price-evidence-l4.e2e-spec.ts — 💰 §EVIDENCIA-L4 «la compra anuncia lo que paga» (API_CONTRACT_EVIDENCIA_L4, criterios 1-14), por HTTP contra
 * Postgres REAL. Anunciado = cotizado = congelado = pagado. «Romper» = la tabla `PriceEvidence` renombrada. Propiedad: backend.
 */
import { E2EHarness, closeOpenSellRequests } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { PriceEvidenceService } from '../../src/modules/pricing/price-evidence.service';
import { resetEvidenceSignal } from '../../src/modules/pricing/price-evidence-signal';
import { usdToMxnCents } from '../../src/common/money';
import { DEFAULT_PRICING_CURVE, resolveBuyFromCurve } from '../../src/common/pricing-curve';
import { FakePpt, FakeTcgcsv, Fixture, cleanup, newFixture, withFakes } from './helpers/price-evidence-kit';

jest.setTimeout(240_000);

const CLABE = '012345678901234567';
const MARK = '@anclado';
/** Mercado y ancla en centavos USD: con evidencia de corte la compra debe salir del ancla, no del mercado. */
const MARKET_USD = 4_000;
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

type Version = { key: string; language: string; stamp: { productId: number } | null; pattern: { productId: number } | null; offerCents: number | null; reason: string | null };
type Quoted = { quote: { quotedPriceCents: number | null }; versions: Version[]; offers: { en: number | null; es: number | null }; referencePrice: { status: string } };
interface Item {
  cardId: string;
  productId?: number;
  finish?: 'holofoil' | 'reverse_holo';
  language?: 'en' | 'es';
}
interface World {
  cardId: string;
  finish: 'holofoil' | 'reverse_holo';
  baseCpId: string;
  league?: { productId: number; cardProductId: string };
  pattern?: { productId: number; cardProductId: string };
}
interface Side {
  market?: number;
  /** `null` = sin evidencia (fila coherente para la compra). */
  anchor?: number | null;
}

describe('E2E — §EVIDENCIA-L4: la compra anuncia lo que paga', () => {
  let h: E2EHarness;
  let pricing: PricingService;
  let evidence: PriceEvidenceService;
  let customer: string;
  let operator: string;
  let admin: string;
  let addressId: string;
  let fx: Fixture;
  let FX = { rate: 20, bufferPct: 0 };
  let seq = 0;
  let pid = 910_000_000 + Math.floor(Math.random() * 50_000_000);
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

  const breakTable = async () => {
    await h.prisma.$executeRawUnsafe('ALTER TABLE "PriceEvidence" RENAME TO "PriceEvidence_roto"');
    evidence.resetCache();
    resetEvidenceSignal();
  };
  const repairTable = async () => {
    await h.prisma.$executeRawUnsafe('ALTER TABLE IF EXISTS "PriceEvidence_roto" RENAME TO "PriceEvidence"');
    evidence.resetCache();
  };
  async function broken<T>(fn: () => Promise<T>): Promise<T> {
    await breakTable();
    try {
      return await fn();
    } finally {
      await repairTable();
    }
  }

  async function ref(cardId: string, finish: 'holofoil' | 'reverse_holo', cardProductId: string | null, usd: number) {
    await h.prisma.priceReference.create({
      data: { cardId, cardProductId, productType: 'raw', gradeKey: 'raw:NM', finish, source: 'tcgcsv_singles', priceMxnCents: mxn(usd), capturedDate: today(), refKind: 'market' },
    });
  }
  async function cut(cardProductId: string, finish: 'holofoil' | 'reverse_holo', anchor: number | null | undefined, market: number) {
    if (anchor == null) return;
    await h.prisma.priceEvidence.create({
      data: { cardProductId, finish, lowUsdCents: anchor, midUsdCents: anchor, highUsdCents: anchor, marketUsdCents: market, verdict: 'sin_respaldo', verdictSince: new Date(), capturedDate: today(), buyAnchorUsdCents: anchor, sellOwnAnchorUsdCents: anchor },
    });
    evidence.resetCache();
  }
  const setAnchor = async (cardProductId: string, anchor: number) => {
    await h.prisma.priceEvidence.updateMany({ where: { cardProductId }, data: { buyAnchorUsdCents: anchor } });
    evidence.resetCache();
  };

  /** Carta + set_base (+ liga y/o patrón), cada uno con SU mercado y, si trae ancla, SU evidencia de corte. */
  async function world(o: { base?: Side; league?: Side; pattern?: Side } = {}): Promise<World> {
    seq += 1;
    const finish = o.pattern ? 'reverse_holo' : 'holofoil';
    const card = await h.prisma.card.create({
      data: { externalId: `l4-${fx.setExternalId}-${seq}`, setId: fx.setId, name: `L4 ${fx.setExternalId} ${seq}`, number: `${seq}`, rarity: 'Rare', rarityCanonical: 'Rare', availableFinishes: [finish] },
    });
    cardIds.push(card.id);
    fx.cardIds.push(card.id);
    const base = await h.prisma.cardProduct.create({ data: { cardId: card.id, tcgplayerProductId: (pid += 1), kind: 'set_base', name: card.name, finishes: [finish] } });
    const bm = o.base?.market ?? MARKET_USD;
    await ref(card.id, finish, null, bm);
    await cut(base.id, finish, o.base?.anchor, bm);
    const w: World = { cardId: card.id, finish, baseCpId: base.id };
    if (o.league) {
      const cp = await h.prisma.cardProduct.create({ data: { cardId: card.id, tcgplayerProductId: (pid += 1), kind: 'stamped', stampType: 'league', stampLabel: 'League', name: `${card.name} (League)`, finishes: [finish] } });
      const m = o.league.market ?? MARKET_USD;
      await ref(card.id, finish, cp.id, m);
      await cut(cp.id, finish, o.league.anchor, m);
      w.league = { productId: cp.tcgplayerProductId, cardProductId: cp.id };
    }
    if (o.pattern) {
      const cp = await h.prisma.cardProduct.create({ data: { cardId: card.id, tcgplayerProductId: (pid += 1), kind: 'variant', pattern: 'poke_ball', patternLabel: 'Poke Ball Pattern', name: `${card.name} (Poke Ball Pattern)`, finishes: ['holofoil'] } });
      const m = o.pattern.market ?? MARKET_USD;
      await ref(card.id, 'holofoil', cp.id, m);
      await cut(cp.id, 'holofoil', o.pattern.anchor, m);
      w.pattern = { productId: cp.tcgplayerProductId, cardProductId: cp.id };
    }
    return w;
  }

  const override = (w: World, data: { buyOverrideCents?: number; bountyEnabled?: boolean; bountyPriceCents?: number }) =>
    h.prisma.variantPriceOverride.create({ data: { cardId: w.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: w.finish, ...data } });
  const dropOverrides = () => h.prisma.variantPriceOverride.deleteMany({ where: { cardId: { in: cardIds } } });

  const itemOf = (i: Item) => ({ cardId: i.cardId, productType: 'raw', rawCondition: 'NM', finish: i.finish ?? 'holofoil', ...(i.productId != null ? { productId: i.productId } : {}), ...(i.language ? { language: i.language } : {}) });
  async function batch(items: Item[]): Promise<Quoted[]> {
    const r = await h.api<{ results: ({ ok: boolean } & Quoted)[] }>('POST', '/buylist/quote/batch', { json: { items: items.map(itemOf) } });
    expect([r.status, r.body.results?.filter((x) => !x.ok)]).toEqual([200, []]);
    return r.body.results;
  }
  const quote = async (i: Item): Promise<Quoted> => {
    const r = await h.api<Quoted>('POST', '/buylist/quote', { json: itemOf(i) });
    expect(r.status).toBe(200);
    return r.body;
  };
  const versionOf = (q: Quoted, language: string, productId: number | null) =>
    q.versions.find((v) => v.language === language && (v.stamp?.productId ?? v.pattern?.productId ?? null) === productId)!;
  async function showcase(mine: World[]): Promise<{ cardId: string; bountyPriceCents: number }[]> {
    const r = await h.api<{ data: { cardId: string; bountyPriceCents: number }[] }>('GET', '/buylist/bounties');
    expect(r.status).toBe(200);
    const ids = new Set(mine.map((w) => w.cardId));
    return r.body.data.filter((d) => ids.has(d.cardId)).map((d) => ({ cardId: d.cardId, bountyPriceCents: d.bountyPriceCents }));
  }

  // ─── solicitud y ciclo ───
  async function request(items: Item[]): Promise<{ id: string; rows: Awaited<ReturnType<typeof rowsOf>> }> {
    await closeOpenSellRequests(h.prisma);
    const r = await h.api<{ sellRequestId: string }>('POST', '/buylist/requests', { token: customer, json: { items: items.map((i) => ({ ...itemOf(i), qty: 1 })), clabe: CLABE, addressId } });
    expect([r.status, r.status === 201 ? '' : JSON.stringify(r.body)]).toEqual([201, '']);
    return { id: r.body.sellRequestId, rows: await rowsOf(r.body.sellRequestId) };
  }
  const rowsOf = (sellRequestId: string) => h.prisma.sellRequestItem.findMany({ where: { sellRequestId } });
  const map = (j: unknown) => j as Record<string, number | null>;
  async function toTransit(id: string, itemIds: string[]) {
    expect((await h.api('POST', `/admin/buylist/${id}/offer`, { token: operator, json: { lines: itemIds.map((itemId) => ({ itemId, decision: 'buy' })) } })).status).toBe(200);
    expect((await h.api('POST', `/buylist/requests/${id}/offer-response`, { token: customer, json: { decision: 'accept' } })).status).toBe(200);
    expect((await h.api('POST', `/admin/buylist/${id}/confirm-shipment`, { token: operator, json: {} })).status).toBe(200);
  }
  type Received = { itemId: string; receivedLanguage?: 'en' | 'es'; receivedProductId?: number | null };
  const receive = (id: string, items: Received[]) => h.api<{ error?: { code: string; details?: { reason?: string } } }>('POST', `/admin/buylist/${id}/receive`, { token: operator, json: { items } });
  const paidOf = async (itemId: string) => {
    const row = await h.prisma.sellRequestItem.findUniqueOrThrow({ where: { id: itemId } });
    return (row.receivedBreakdown as { finalOfferCents?: number } | null)?.finalOfferCents ?? null;
  };

  /** Cuenta las lecturas de `PriceEvidence` que hace `fn`. */
  async function reads<T>(fn: () => Promise<T>): Promise<{ n: number; out: T }> {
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
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    const u = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer2.email } });
    addressId = (await h.prisma.address.findFirstOrThrow({ where: { userId: u.id } })).id;
    prev = await h.prisma.configSetting.findMany({ where: { key: { in: TOUCHED } }, select: { key: true, valueJson: true } });
    for (const [k, v] of DIALS) await setDial(k, v);
    await h.prisma.kycProfile.upsert({
      where: { userId: u.id },
      update: { capPerMonthCentsOverride: 2_000_000_000, capPerRequestCentsOverride: 2_000_000_000, ineFrontKey: 'kyc/l4-front', ineBackKey: 'kyc/l4-back' },
      create: { userId: u.id, capPerMonthCentsOverride: 2_000_000_000, capPerRequestCentsOverride: 2_000_000_000, ineFrontKey: 'kyc/l4-front', ineBackKey: 'kyc/l4-back' },
    });
    fx = await newFixture(h.prisma, 'l4');
    spy = jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (_m: MailMessage) => ({ id: 'm' }) as never);
  });

  beforeEach(async () => {
    await repairTable();
    await mode('on');
    await setDial('buylist_spanish_penalty_pct', 15);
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
    await cleanup(h.prisma, [fx]);
    await h.prisma.configSetting.deleteMany({ where: { key: { in: TOUCHED } } });
    for (const r of prev) await h.prisma.configSetting.create({ data: { key: r.key, valueJson: r.valueJson as never } });
    await h.close();
  });

  // ───────────────────────────── 1 ─────────────────────────────
  it('1: `versions[]` de liga (en/es) = cotizar esa versión, 30/30 (y la normal vista desde la liga)', async () => {
    const ws: World[] = [];
    for (let i = 0; i < 15; i++) ws.push(await world({ base: { anchor: null }, league: { anchor: ANCHOR_USD + i } }));
    for (let i = 0; i < 15; i++) ws.push(await world({ base: { anchor: ANCHOR_USD + i }, league: { anchor: null } }));
    const fromNormal = await batch(ws.map((w) => ({ cardId: w.cardId })));
    const fromLeague = await batch(ws.map((w) => ({ cardId: w.cardId, productId: w.league!.productId })));
    const leagueEs = await batch(ws.map((w) => ({ cardId: w.cardId, productId: w.league!.productId, language: 'es' as const })));
    const normalEs = await batch(ws.map((w) => ({ cardId: w.cardId, language: 'es' as const })));
    const announced: unknown[] = [];
    const quoted: unknown[] = [];
    ws.forEach((w, i) => {
      const id = w.league!.productId;
      announced.push([versionOf(fromNormal[i], 'en', id).offerCents, versionOf(fromNormal[i], 'es', id).offerCents]);
      quoted.push([fromLeague[i].quote.quotedPriceCents, leagueEs[i].quote.quotedPriceCents]);
      announced.push([versionOf(fromLeague[i], 'en', null).offerCents, versionOf(fromLeague[i], 'es', null).offerCents]);
      quoted.push([fromNormal[i].quote.quotedPriceCents, normalEs[i].quote.quotedPriceCents]);
    });
    expect(announced).toEqual(quoted);
    // control: la liga cortada paga su ancla, no el mercado
    expect(quoted[0]).toEqual([curveOf(mxn(ANCHOR_USD)), curveOf(Math.round((mxn(ANCHOR_USD) * 85) / 100))]);
  });

  // ───────────────────────────── 2 ─────────────────────────────
  it('2: patrón cortado y reverse normal no ⇒ paga su ancla; al revés ⇒ sin tope; `versions[]` = cotización', async () => {
    const a = await world({ base: { anchor: null }, pattern: { anchor: ANCHOR_USD } });
    const b = await world({ base: { anchor: ANCHOR_USD }, pattern: { anchor: null } });
    for (const [w, pattern, normal] of [
      [a, curveOf(mxn(ANCHOR_USD)), curveOf(mxn(MARKET_USD))],
      [b, curveOf(mxn(MARKET_USD)), curveOf(mxn(ANCHOR_USD))],
    ] as const) {
      const id = w.pattern!.productId;
      const p = await quote({ cardId: w.cardId, finish: 'reverse_holo', productId: id });
      const n = await quote({ cardId: w.cardId, finish: 'reverse_holo' });
      expect([p.quote.quotedPriceCents, n.quote.quotedPriceCents]).toEqual([pattern, normal]);
      expect([versionOf(n, 'en', id).offerCents, versionOf(p, 'en', null).offerCents]).toEqual([pattern, normal]);
      const pEs = await quote({ cardId: w.cardId, finish: 'reverse_holo', productId: id, language: 'es' });
      expect(versionOf(n, 'es', id).offerCents).toBe(pEs.quote.quotedPriceCents);
    }
  });

  // ───────────────────────────── 3 ─────────────────────────────
  it('3: vitrina de bounties = cotización, 30/30, ordenada por lo pagado', async () => {
    const ws: World[] = [];
    // mercado creciente y ancla decreciente: ordenar por la referencia cruda invierte la lista
    for (let i = 0; i < 30; i++) {
      const w = await world({ base: { market: 6_000_000 + i * 1_000, anchor: 3_000_000 - i * 1_000 } });
      await override(w, { bountyEnabled: true, bountyPriceCents: 2_000_000_000 });
      ws.push(w);
    }
    const shown = await showcase(ws);
    const quoted = await batch(ws.map((w) => ({ cardId: w.cardId })));
    const byCard = new Map(ws.map((w, i) => [w.cardId, quoted[i].quote.quotedPriceCents]));
    expect(shown.length).toBe(30);
    expect(shown.map((s) => s.bountyPriceCents)).toEqual(shown.map((s) => byCard.get(s.cardId)));
    expect(shown.map((s) => s.cardId)).toEqual(ws.map((w) => w.cardId));
    expect(shown[0].bountyPriceCents).toBe(mxn(3_000_000));
  });

  // ───────────────────────────── 4 ─────────────────────────────
  it('4: solicitud → mesa → recibir otra versión: `versionOffers`/`versionMarkets` = cotización/ancla y el pago ≤ cotización', async () => {
    const a = await world({ base: { market: 600, anchor: null }, league: { anchor: ANCHOR_USD } });
    const b = await world({ base: { market: 600, anchor: null }, pattern: { anchor: ANCHOR_USD } });
    const q = {
      league: await quote({ cardId: a.cardId, productId: a.league!.productId }),
      leagueEs: await quote({ cardId: a.cardId, productId: a.league!.productId, language: 'es' }),
      pattern: await quote({ cardId: b.cardId, finish: 'reverse_holo', productId: b.pattern!.productId }),
    };
    const { id, rows } = await request([{ cardId: a.cardId }, { cardId: b.cardId, finish: 'reverse_holo' }]);
    const ra = rows.find((r) => r.cardId === a.cardId)!;
    const rb = rows.find((r) => r.cardId === b.cardId)!;
    const l = a.league!.productId;
    const p = b.pattern!.productId;
    expect([map(ra.versionOffers)[`en.${l}`], map(ra.versionOffers)[`es.${l}`], map(rb.versionOffers)[`en.${p}`]]).toEqual([q.league.quote.quotedPriceCents, q.leagueEs.quote.quotedPriceCents, q.pattern.quote.quotedPriceCents]);
    expect([map(ra.versionMarkets)[`en.${l}`], map(ra.versionMarkets)[`es.${l}`], map(rb.versionMarkets)[`en.${p}`]]).toEqual([mxn(ANCHOR_USD), mxn(ANCHOR_USD), mxn(ANCHOR_USD)]);
    expect([map(ra.versionMarkets)[MARK], map(rb.versionMarkets)[MARK]]).toEqual([1, 1]);
    await toTransit(id, [ra.id, rb.id]);
    const r = await receive(id, [
      { itemId: ra.id, receivedLanguage: 'es', receivedProductId: l },
      { itemId: rb.id, receivedProductId: p },
    ]);
    expect([r.status, r.body.error ?? null]).toEqual([200, null]);
    expect([await paidOf(ra.id), await paidOf(rb.id)]).toEqual([q.leagueEs.quote.quotedPriceCents, q.pattern.quote.quotedPriceCents]);
  });

  // ───────────────────────────── 5 ─────────────────────────────
  it('5: ilegible (tabla caída o sin tipo de cambio) ⇒ ningún bounty en `versions[]`, vitrina ni solicitud; el precio a mano sí', async () => {
    const BOUNTY = 60_000;
    const MANUAL = 55_000;
    const big = 5_000; // mercado sobre el bounty y curva bajo él: legible, el bounty se paga entero
    const lg = await world({ base: { market: big, anchor: big }, league: {} });
    const pt = await world({ base: { market: big, anchor: big }, pattern: {} });
    const man = await world({ base: { market: big, anchor: big }, league: {} });
    await override(lg, { bountyEnabled: true, bountyPriceCents: BOUNTY });
    await override(pt, { bountyEnabled: true, bountyPriceCents: BOUNTY });
    await override(man, { buyOverrideCents: MANUAL, bountyEnabled: true, bountyPriceCents: BOUNTY });
    const items: Item[] = [
      { cardId: lg.cardId, productId: lg.league!.productId },
      { cardId: pt.cardId, finish: 'reverse_holo', productId: pt.pattern!.productId },
      { cardId: man.cardId, productId: man.league!.productId },
    ];
    // control legible: el bounty SÍ sale en las tres superficies
    expect((await batch(items)).map((q) => versionOf(q, 'en', null).offerCents)).toEqual([BOUNTY, BOUNTY, BOUNTY]);
    expect((await showcase([lg, pt, man])).length).toBe(3);
    const check = async () => {
      const qs = await batch(items);
      expect(qs.map((q) => [versionOf(q, 'en', null).offerCents, versionOf(q, 'en', null).reason])).toEqual([
        [null, 'no_reference'],
        [null, 'no_reference'],
        [MANUAL, null],
      ]);
      expect(qs.flatMap((q) => q.versions.map((v) => v.offerCents))).not.toContain(BOUNTY);
      expect(await showcase([lg, pt, man])).toEqual([]);
    };
    await broken(async () => {
      await check();
      const normals = await batch([{ cardId: lg.cardId }, { cardId: man.cardId }]);
      expect(normals.map((q) => q.quote.quotedPriceCents)).toEqual([null, MANUAL]);
      const { rows } = await request([{ cardId: man.cardId, productId: man.league!.productId }, { cardId: lg.cardId, productId: lg.league!.productId }, { cardId: man.cardId }]);
      const offers = rows.flatMap((r) => Object.values(map(r.versionOffers)));
      expect(offers).not.toContain(BOUNTY);
      expect(rows.map((r) => r.quotedPriceCents)).not.toContain(BOUNTY);
      expect(map(rows.find((r) => r.cardId === man.cardId && r.cardProductId != null)!.versionOffers).en).toBe(MANUAL);
      // PE-16 no congela nada crudo: con la evidencia ilegible y modo `on`, la solicitud lleva marca
      expect(rows.map((r) => map(r.versionMarkets)[MARK])).toEqual([1, 1, 1]);
      expect(rows.flatMap((r) => Object.entries(map(r.versionMarkets)).filter(([k]) => k !== MARK).map(([, v]) => v))).not.toContain(mxn(big));
    });
    const noFx = jest.spyOn(pricing, 'fxSnapshotSafe').mockResolvedValue(null);
    try {
      // sin tipo de cambio solo es ilegible lo que TIENE evidencia: la reverse/holo normal de estas cartas
      await check();
    } finally {
      noFx.mockRestore();
    }
  });

  // ───────────────────────────── 6 ─────────────────────────────
  for (const m of ['off', 'shadow'] as const) {
    it(`6: \`${m}\`: respuestas iguales a las de sin evidencia, 0 lecturas de \`PriceEvidence\`, solicitud sin marca`, async () => {
      const lg = await world({ base: { anchor: ANCHOR_USD }, league: { anchor: ANCHOR_USD } });
      const pt = await world({ base: { anchor: ANCHOR_USD }, pattern: { anchor: ANCHOR_USD } });
      await override(lg, { bountyEnabled: true, bountyPriceCents: 2_000_000_000 });
      await mode(m);
      const items: Item[] = [{ cardId: lg.cardId }, { cardId: lg.cardId, productId: lg.league!.productId }, { cardId: pt.cardId, finish: 'reverse_holo' }, { cardId: pt.cardId, finish: 'reverse_holo', productId: pt.pattern!.productId }];
      const run = () =>
        reads(async () => {
          const single = await quote(items[1]);
          const all = await batch(items);
          const vit = await showcase([lg]);
          const { id, rows } = await request([items[0], items[2]]);
          await toTransit(id, rows.map((r) => r.id));
          const rl = rows.find((r) => r.cardId === lg.cardId)!;
          const r = await receive(id, [{ itemId: rl.id, receivedProductId: lg.league!.productId }]);
          expect(r.status).toBe(200);
          const frozen = rows
            .sort((x, y) => x.cardId.localeCompare(y.cardId))
            .map((x) => ({ quoted: x.quotedPriceCents, offers: x.versionOffers, markets: x.versionMarkets }));
          return { single, all, vit, frozen, paid: await paidOf(rl.id) };
        });
      const withEvidence = await run();
      expect(withEvidence.n).toBe(0);
      expect(withEvidence.out.frozen.map((f) => map(f.markets)[MARK])).toEqual([undefined, undefined]);
      expect(withEvidence.out.paid).toBe(curveOf(mxn(MARKET_USD)));
      await h.prisma.priceEvidence.deleteMany({ where: { cardProduct: { cardId: { in: [lg.cardId, pt.cardId] } } } });
      expect((await run()).out).toEqual(withEvidence.out);
    });
  }

  // ───────────────────────────── 7 ─────────────────────────────
  /** Declara la normal (sin corte) y deja la liga con evidencia de corte. */
  async function declaredNormal(created: 'on' | 'shadow' | 'off', language?: 'es') {
    const w = await world({ base: { market: 600, anchor: null }, league: { anchor: ANCHOR_USD } });
    await mode(created);
    const { id, rows } = await request([{ cardId: w.cardId, ...(language ? { language } : {}) }]);
    await mode('on');
    return { w, id, row: rows[0], league: w.league!.productId, raw: curveOf(mxn(MARKET_USD)), today: curveOf(mxn(ANCHOR_USD)) };
  }

  it('7: creada en `shadow`, recibida en `on` ⇒ paga la cotización de hoy, no lo congelado sin ancla', async () => {
    const s = await declaredNormal('shadow');
    expect([map(s.row.versionOffers)[`en.${s.league}`], map(s.row.versionMarkets)[MARK]]).toEqual([s.raw, undefined]);
    expect((await quote({ cardId: s.w.cardId, productId: s.league })).quote.quotedPriceCents).toBe(s.today);
    await toTransit(s.id, [s.row.id]);
    const items = [{ itemId: s.row.id, receivedProductId: s.league }];
    const r = await receive(s.id, items);
    expect([r.status, r.body.error ?? null]).toEqual([200, null]);
    expect(await paidOf(s.row.id)).toBe(s.today);
    // repetir lo ya decidido sigue siendo idempotente aunque hoy no haya cotización
    await broken(async () => expect((await receive(s.id, items)).status).toBe(200));
    expect(await paidOf(s.row.id)).toBe(s.today);
  });

  it('7: creada en `on` ⇒ lleva marca y paga lo congelado aunque el ancla baje después', async () => {
    const s = await declaredNormal('on');
    expect(map(s.row.versionMarkets)[MARK]).toBe(1);
    await toTransit(s.id, [s.row.id]);
    await setAnchor(s.w.league!.cardProductId, ANCHOR_USD / 2);
    expect((await receive(s.id, [{ itemId: s.row.id, receivedProductId: s.league }])).status).toBe(200);
    expect(await paidOf(s.row.id)).toBe(s.today);
  });

  it('7: sin marca, español ⇒ el castigo es el CONGELADO; y si la cotización de hoy es mayor, se paga lo congelado', async () => {
    const s = await declaredNormal('off', 'es');
    await toTransit(s.id, [s.row.id]);
    await setDial('buylist_spanish_penalty_pct', 50);
    expect((await receive(s.id, [{ itemId: s.row.id, receivedProductId: s.league }])).status).toBe(200);
    expect(await paidOf(s.row.id)).toBe(curveOf(Math.round((mxn(ANCHOR_USD) * 85) / 100)));
    const up = await declaredNormal('off');
    await toTransit(up.id, [up.row.id]);
    await setAnchor(up.w.league!.cardProductId, MARKET_USD * 2);
    await h.prisma.priceReference.updateMany({ where: { cardProductId: up.w.league!.cardProductId }, data: { priceMxnCents: mxn(MARKET_USD * 2) } });
    expect((await receive(up.id, [{ itemId: up.row.id, receivedProductId: up.league }])).status).toBe(200);
    expect(await paidOf(up.row.id)).toBe(up.raw);
  });

  it('7: sin marca y sin cotización hoy, o con la evidencia ilegible ⇒ 422 `VERSION_PRICE_UNAVAILABLE` `no_price` sin escritura', async () => {
    const s = await declaredNormal('shadow');
    await toTransit(s.id, [s.row.id]);
    const attempt = async () => {
      const r = await receive(s.id, [{ itemId: s.row.id, receivedProductId: s.league }]);
      return [r.status, r.body.error?.code, r.body.error?.details?.reason];
    };
    const rejected = [422, 'VERSION_PRICE_UNAVAILABLE', 'no_price'];
    expect(await broken(attempt)).toEqual(rejected);
    await h.prisma.priceEvidence.updateMany({ where: { cardProductId: s.w.league!.cardProductId }, data: { buyAnchorUsdCents: null } });
    evidence.resetCache();
    expect(await attempt()).toEqual(rejected);
    expect((await h.prisma.sellRequestItem.findUniqueOrThrow({ where: { id: s.row.id } })).receivedVersionSet).toBeFalsy();
  });

  it('7: sin marca y sin evidencia de corte en lo recibido ⇒ se respeta lo congelado', async () => {
    const w = await world({ base: { market: 600, anchor: null }, league: {} });
    await mode('shadow');
    const { id, rows } = await request([{ cardId: w.cardId }]);
    await mode('on');
    await toTransit(id, [rows[0].id]);
    await h.prisma.priceReference.updateMany({ where: { cardProductId: w.league!.cardProductId }, data: { priceMxnCents: mxn(100) } });
    expect((await receive(id, [{ itemId: rows[0].id, receivedProductId: w.league!.productId }])).status).toBe(200);
    expect(await paidOf(rows[0].id)).toBe(curveOf(mxn(MARKET_USD)));
  });

  it('7: fila anterior a F3 (sin versiones congeladas) EN → ES normal ⇒ también topa con la cotización de hoy', async () => {
    const w = await world({ base: { anchor: null } });
    const { id, rows } = await request([{ cardId: w.cardId }]);
    await h.prisma.$executeRawUnsafe(`UPDATE "SellRequestItem" SET "versionOffers" = '{}'::jsonb, "versionMarkets" = NULL WHERE "id" = '${rows[0].id}'`);
    await toTransit(id, [rows[0].id]);
    await cut(w.baseCpId, 'holofoil', ANCHOR_USD, MARKET_USD);
    expect((await receive(id, [{ itemId: rows[0].id, receivedLanguage: 'es' }])).status).toBe(200);
    expect(await paidOf(rows[0].id)).toBe(curveOf(Math.round((mxn(ANCHOR_USD) * 85) / 100)));
  });

  // ───────────────────────────── 8 ─────────────────────────────
  it('8: 50 líneas (cotizar y solicitar) o 500 bounties: tantas consultas de evidencia como con 5', async () => {
    const ws: World[] = [];
    for (let i = 0; i < 25; i++) ws.push(await world({ base: { anchor: ANCHOR_USD }, league: { anchor: ANCHOR_USD } }));
    const lines: Item[] = ws.flatMap((w) => [{ cardId: w.cardId }, { cardId: w.cardId, productId: w.league!.productId }]);
    const few = lines.slice(0, 5);
    const q5 = (await reads(() => batch(few))).n;
    const q50 = (await reads(() => batch(lines))).n;
    const r5 = (await reads(() => request(few))).n;
    const r50 = (await reads(() => request(lines))).n;
    const bountyWorlds: World[] = [];
    for (let i = 0; i < 500; i++) bountyWorlds.push(await world({ base: { anchor: ANCHOR_USD } }));
    for (const w of bountyWorlds.slice(0, 5)) await override(w, { bountyEnabled: true, bountyPriceCents: 2_000_000_000 });
    const b5 = (await reads(() => showcase(bountyWorlds))).n;
    await h.prisma.variantPriceOverride.createMany({
      data: bountyWorlds.slice(5).map((w) => ({ cardId: w.cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'holofoil' as const, bountyEnabled: true, bountyPriceCents: 2_000_000_000 })),
    });
    const b500 = await reads(() => showcase(bountyWorlds));
    expect(b500.out.length).toBe(50);
    expect({ q50, r50, b500: b500.n }).toEqual({ q50: q5, r50: r5, b500: b5 });
    expect([q5, r5, b5]).toEqual([1, 1, 1]);
  });

  // ───────────────────────────── 9 y 10 ─────────────────────────────
  /** Declarada normal en `shadow` (sin marca) con la liga SIN referencia al crear (sin oferta congelada); después la liga gana mercado y, si `anchor`, evidencia de corte. */
  async function superior(anchor: number | null) {
    const w = await world({ base: { anchor: null }, league: {} });
    const league = w.league!;
    await h.prisma.priceReference.deleteMany({ where: { cardProductId: league.cardProductId } });
    await mode('shadow');
    const { id, rows } = await request([{ cardId: w.cardId }]);
    await mode('on');
    // La oferta de la mesa sale ANTES de que exista la evidencia: la de la liga también mueve el precio de la normal (llave carta+acabado).
    await toTransit(id, [rows[0].id]);
    await ref(w.cardId, 'holofoil', league.cardProductId, MARKET_USD);
    if (anchor != null) await cut(league.cardProductId, 'holofoil', anchor, MARKET_USD);
    const declared = curveOf(mxn(MARKET_USD));
    const row = rows[0];
    expect([map(row.versionOffers)[`en.${league.productId}`], map(row.versionMarkets)[MARK], row.quotedPriceCents]).toEqual([null, undefined, declared]);
    return { w, id, row, league, declared, today: curveOf(mxn(ANCHOR_USD)), items: [{ itemId: row.id, receivedProductId: league.productId }] };
  }
  const lineOf = (id: string) => h.prisma.sellRequestItem.findUniqueOrThrow({ where: { id } });
  /** Lo que la tienda termina pagando: si hay baja, la acepta el vendedor (queda aprobada); si no, aprueba el operador. */
  async function settle(sellRequestId: string, itemId: string) {
    const before = await lineOf(itemId);
    const r =
      before.revisionState === 'pending'
        ? await h.api('POST', `/buylist/requests/${sellRequestId}/items/${itemId}/revision-response`, { token: customer, json: { decision: 'accept', expectedRevisedPriceCents: before.revisedPriceCents } })
        : await h.api('PATCH', `/admin/buylist/items/${itemId}/decision`, { token: admin, json: { decision: 'approve' } });
    expect(r.status).toBe(200);
    const after = await lineOf(itemId);
    expect(after.itemStatus).toBe('aprobada');
    return after.approvedPriceCents;
  }

  it('9: sin marca, liga sin oferta congelada («superior») que hoy cotiza menos con corte ⇒ baja y paga la cotización de hoy', async () => {
    const s = await superior(ANCHOR_USD);
    expect(s.today).toBeLessThan(s.declared);
    expect((await quote({ cardId: s.w.cardId, productId: s.league.productId })).quote.quotedPriceCents).toBe(s.today);
    const r = await receive(s.id, s.items);
    expect([r.status, r.body.error ?? null]).toEqual([200, null]);
    const row = await lineOf(s.row.id);
    const seen = [row.revisionState, row.revisionReasonCode, row.revisedPriceCents, await paidOf(s.row.id)];
    // primero el dinero (lo que acaba pagando la tienda), después cómo quedó la línea al recibir
    expect([await settle(s.id, s.row.id), ...seen]).toEqual([s.today, 'pending', 'version_mismatch', s.today, s.today]);
  });

  it('9: sin corte en lo recibido ⇒ se paga lo declarado, sin baja', async () => {
    const s = await superior(null);
    expect((await receive(s.id, s.items)).status).toBe(200);
    const row = await lineOf(s.row.id);
    expect([row.revisionState, row.receivedVersionSet, row.receivedBreakdown]).toEqual([null, true, null]);
    expect(await settle(s.id, s.row.id)).toBe(s.declared);
  });

  it('9: «superior» sin cotización hoy o con la evidencia ilegible ⇒ 422 `VERSION_PRICE_UNAVAILABLE` `no_price` sin escritura', async () => {
    const s = await superior(ANCHOR_USD);
    const attempt = async () => {
      const r = await receive(s.id, s.items);
      return [r.status, r.body.error?.code, r.body.error?.details?.reason];
    };
    const rejected = [422, 'VERSION_PRICE_UNAVAILABLE', 'no_price'];
    expect(await broken(attempt)).toEqual(rejected);
    await h.prisma.priceEvidence.updateMany({ where: { cardProductId: s.league.cardProductId }, data: { buyAnchorUsdCents: null } });
    evidence.resetCache();
    expect(await attempt()).toEqual(rejected);
    expect((await lineOf(s.row.id)).receivedVersionSet).toBeFalsy();
  });

  /** Con la versión ya escrita (tope guardado = `saved`), baja por condición reenviando la MISMA versión: por encima de lo guardado ⇒ 422 sin escrituras. */
  async function reviseOverSaved(s: { row: { id: string }; league: { productId: number } }, saved: number, over: number, under: number) {
    const revise = (revisedPriceCents: number) =>
      h.api<{ error?: { code: string; details?: { capCents?: number } } }>('POST', `/admin/buylist/items/${s.row.id}/revise-price`, {
        token: operator,
        json: { revisedPriceCents, reasonCode: 'condition_mismatch', receivedProductId: s.league.productId },
      });
    const before = await lineOf(s.row.id);
    expect(await paidOf(s.row.id)).toBe(saved);
    const res = await revise(over);
    expect([res.status, res.body.error?.code, res.body.error?.details?.capCents, (await lineOf(s.row.id)).revisedPriceCents]).toEqual([422, 'OVER_VERSION_CAP', saved, before.revisedPriceCents]);
    expect(await lineOf(s.row.id)).toEqual(before);
    expect((await revise(under)).status).toBe(200);
    const after = await lineOf(s.row.id);
    expect([after.revisedPriceCents, after.revisionReasonCode, await paidOf(s.row.id)]).toEqual([under, 'condition_mismatch', saved]);
  }

  it('10: tras 9, la versión ya escrita topa con lo GUARDADO: baja por condición reenviando la liga con más ⇒ 422 `OVER_VERSION_CAP`, 0 escrituras; con menos pasa', async () => {
    const s = await superior(ANCHOR_USD);
    expect((await receive(s.id, s.items)).status).toBe(200);
    expect(s.today + 2_000).toBeLessThan(s.declared);
    await reviseOverSaved(s, s.today, s.today + 2_000, s.today - 1_000);
  });

  it('10: también cuando lo guardado lo topó la regla 7 (versión con oferta congelada sin ancla)', async () => {
    const w = await world({ base: { anchor: null }, league: {} });
    const league = w.league!;
    await mode('shadow');
    const { id, rows } = await request([{ cardId: w.cardId }]);
    await mode('on');
    await toTransit(id, [rows[0].id]);
    await cut(league.cardProductId, 'holofoil', ANCHOR_USD, MARKET_USD);
    expect((await receive(id, [{ itemId: rows[0].id, receivedProductId: league.productId }])).status).toBe(200);
    const today = curveOf(mxn(ANCHOR_USD));
    expect(today + 2_000).toBeLessThan(curveOf(mxn(MARKET_USD)));
    await reviseOverSaved({ row: rows[0], league }, today, today + 2_000, today - 1_000);
  });

  it('11: como 9 con normal ES → liga ES sin mercado al crear ⇒ la baja guarda `languagePenalty: null` (no «−MX$0.00»)', async () => {
    const w = await world({ base: { anchor: null }, league: {} });
    const league = w.league!;
    await h.prisma.priceReference.deleteMany({ where: { cardProductId: league.cardProductId } });
    await mode('shadow');
    const { id, rows } = await request([{ cardId: w.cardId, language: 'es' }]);
    await mode('on');
    await toTransit(id, [rows[0].id]);
    await ref(w.cardId, 'holofoil', league.cardProductId, MARKET_USD);
    await cut(league.cardProductId, 'holofoil', ANCHOR_USD, MARKET_USD);
    const row = rows[0];
    const esOf = (cents: number) => curveOf(Math.round((cents * 85) / 100));
    expect([map(row.versionOffers)[`es.${league.productId}`], map(row.versionMarkets)[`es.${league.productId}`], row.spanishPenaltyPctAtQuote, row.quotedPriceCents]).toEqual([null, null, 15, esOf(mxn(MARKET_USD))]);
    expect((await receive(id, [{ itemId: row.id, receivedProductId: league.productId }])).status).toBe(200);
    const after = await lineOf(row.id);
    const b = after.receivedBreakdown as { marketMxnCents: number | null; languagePenalty: unknown; finalOfferCents: number };
    expect([after.revisionState, b.marketMxnCents, b.languagePenalty, b.finalOfferCents]).toEqual(['pending', null, null, esOf(mxn(ANCHOR_USD))]);
  });

  // ───────────────────────────── 12 ─────────────────────────────
  for (const verdict of ['sin_respaldo', 'sospechosa'] as const) {
    it(`12: fila \`${verdict}\` SIN ancla de compra ⇒ bounty en pausa en cotizar, \`versions[]\`, vitrina, solicitud y recepción; a mano sí; \`off\`/\`shadow\` como hoy`, async () => {
      const MARKET = 74_160;
      const BOUNTY = 50_000_000;
      const MANUAL = 55_000;
      /** Normal con fila sin ancla (mercado 74160) + liga con ancla. */
      async function noAnchor(data: { buyOverrideCents?: number }) {
        const w = await world({ league: { anchor: ANCHOR_USD } });
        await h.prisma.priceReference.updateMany({ where: { cardId: w.cardId, cardProductId: null }, data: { priceMxnCents: MARKET } });
        await h.prisma.priceEvidence.create({
          data: { cardProductId: w.baseCpId, finish: w.finish, lowUsdCents: null, midUsdCents: null, highUsdCents: null, marketUsdCents: MARKET_USD, verdict, verdictSince: new Date(), capturedDate: today(), buyAnchorUsdCents: null, sellOwnAnchorUsdCents: null },
        });
        evidence.resetCache();
        await override(w, { bountyEnabled: true, bountyPriceCents: BOUNTY, ...data });
        return w;
      }
      const w = await noAnchor({});
      const man = await noAnchor({ buyOverrideCents: MANUAL });
      const league = w.league!.productId;
      const surfaces = async (card: World) => {
        const one = await quote({ cardId: card.cardId });
        const v = versionOf(await quote({ cardId: card.cardId, productId: card.league!.productId }), 'en', null);
        return { quote: one.quote.quotedPriceCents, version: [v.offerCents, v.reason], showcase: (await showcase([card])).map((d) => d.bountyPriceCents) };
      };

      for (const m of ['off', 'shadow'] as const) {
        await mode(m);
        expect(await surfaces(w)).toEqual({ quote: MARKET, version: [MARKET, null], showcase: [MARKET] });
        const { rows } = await request([{ cardId: w.cardId }]);
        expect(rows[0].quotedPriceCents).toBe(MARKET);
      }

      await mode('on');
      const seen = await surfaces(w);
      const normal = (await request([{ cardId: w.cardId }])).rows[0];
      const { id, rows } = await request([{ cardId: w.cardId, productId: league }]);
      const declared = rows[0];
      const frozen = JSON.stringify([normal, declared]);
      await toTransit(id, [declared.id]);
      const before = await lineOf(declared.id);
      const r = await receive(id, [{ itemId: declared.id, receivedProductId: null }]);
      expect({
        ...seen,
        request: [normal.quotedPriceCents, map(normal.versionOffers).en, map(declared.versionOffers).en, map(declared.versionMarkets).en],
        leaked: [BOUNTY, MARKET].filter((n) => new RegExp(`:${n}[,}\\]]`).test(frozen)),
        receive: [r.status, r.body.error?.code, r.body.error?.details?.reason],
      }).toEqual({
        quote: null,
        version: [null, 'no_reference'],
        showcase: [],
        request: [null, null, null, null],
        leaked: [],
        receive: [422, 'VERSION_PRICE_UNAVAILABLE', 'no_price'],
      });
      expect(await lineOf(declared.id)).toEqual(before);

      expect(await surfaces(man)).toEqual({ quote: MANUAL, version: [MANUAL, null], showcase: [] });
    });
  }

  // ───────────────────────────── 13 ─────────────────────────────
  it('13: la marca sale del lector USADO: `readerForCards` sin lector en `on` (modo cambiado a mitad) ⇒ sin `@anclado`; lectura fallida ⇒ con marca', async () => {
    const w = await world({ base: { anchor: ANCHOR_USD } });
    const reader = jest.spyOn(evidence, 'readerForCards').mockResolvedValueOnce(null);
    try {
      const { rows } = await request([{ cardId: w.cardId }]);
      expect([reader.mock.calls.length, await evidence.mode(), map(rows[0].versionMarkets)[MARK]]).toEqual([1, 'on', undefined]);
    } finally {
      reader.mockRestore();
    }
    const failed = await broken(() => request([{ cardId: w.cardId }]));
    expect(map(failed.rows[0].versionMarkets)[MARK]).toBe(1);
  });

  // ───────────────────────────── 14 ─────────────────────────────
  it('14: tras 9, pasar a `off`: reenviar la liga por encima de lo guardado ⇒ 422 `OVER_VERSION_CAP` con lo guardado, 0 escrituras', async () => {
    const s = await superior(ANCHOR_USD);
    expect((await receive(s.id, s.items)).status).toBe(200);
    expect(s.today + 2_000).toBeLessThan(s.declared);
    await mode('off');
    await reviseOverSaved(s, s.today, s.today + 2_000, s.today - 1_000);
  });

  it('8b: la mesa con 10 líneas consulta la evidencia las mismas veces que con 2', async () => {
    const ws: World[] = [];
    for (let i = 0; i < 5; i++) ws.push(await world({ base: { anchor: ANCHOR_USD }, league: { anchor: ANCHOR_USD } }));
    const lines: Item[] = ws.flatMap((w) => [{ cardId: w.cardId }, { cardId: w.cardId, productId: w.league!.productId }]);
    const table = async (items: Item[]) => {
      const { id } = await request(items);
      return (await reads(async () => expect((await h.api('GET', `/admin/buylist/${id}/decision-table`, { token: admin })).status).toBe(200))).n;
    };
    expect(await table(lines)).toBe(await table(lines.slice(0, 2)));
  });
});
