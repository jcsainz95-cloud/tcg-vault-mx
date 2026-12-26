/**
 * price-evidence-l6.e2e-spec.ts — 💰 §EVIDENCIA-L6 (docs/API_CONTRACT_EVIDENCIA_L6.md, criterios 1-8 y 10-13; el 9, en `-liga`) contra Postgres REAL.
 * La evidencia de una versión (`promo`, `deck_exclusive`, `stamped`) no mueve el precio de VENTA de la normal; la compra no cambia.
 * Montaje: la normal (coherente) publica 106000; la fila del hermano, aplicada a ella, daría 3700 (barato) o 1035100 (caro, `alto`).
 */
import { randomUUID } from 'crypto';
import { Logger } from '@nestjs/common';
import { CardProductKind, Finish } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { PriceEvidenceService, frozenKeyOf } from '../../src/modules/pricing/price-evidence.service';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { LISTING_PRICE_FORMULA_VERSION_KEY, ListingPriceService, formulaVersionOf } from '../../src/modules/pricing/listing-price.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { SEALED_SALE_PRICE_INCLUDE, saleDisplayCentsOf, usdToMxnCents } from '../../src/common/money';
import { resetEvidenceSignal } from '../../src/modules/pricing/price-evidence-signal';
import type { SaleItem } from '../../src/modules/pricing/sale-decision.service';
import { FakePpt, FakeTcgcsv, Fixture, addProduct, cleanup, newFixture, withFakes } from './helpers/price-evidence-kit';

jest.setTimeout(240_000);

const NORMAL_P = 106_000;
const CHEAP_P = 3_700;
const EXPENSIVE_P = 1_035_100;
const STAFF_P = 260_300;
const STAFF_LOW_P = 7_300;
const DIALS = { iva_pct: 16, iva_transfer_pct: 100, stripe_fee_pct: 0.036 };
const TOUCHED = ['price_evidence_mode', 'price_provider', 'thin_market_sell_policy', 'cost_floor_mode', ...Object.keys(DIALS)];
const SIBLING_KINDS = ['promo', 'deck_exclusive', 'stamped'] as const;
const POLICIES = ['listado', 'alto'] as const;
const DAY = 86_400_000;

describe('E2E — §EVIDENCIA-L6: la evidencia de una versión no mueve el precio de venta de otra', () => {
  let h: E2EHarness;
  let pricing: PricingService;
  let evidence: PriceEvidenceService;
  let ingest: PriceIngestService;
  let lp: ListingPriceService;
  let settings: SettingsService;
  let prevSettings: { key: string; valueJson: unknown }[] = [];
  const fixtures: Fixture[] = [];
  let seq = 0;
  let dayOffset = 400;
  let pid = 66_000_000 + Math.floor(Math.random() * 900_000);
  /** Referencia MXN de la normal (publica 106000) y anclas USD del hermano (3700 y 1035100), resueltas con la curva y el TC vigentes. */
  let REF_MXN = 0;
  let CHEAP_USD = 0;
  let EXPENSIVE_USD = 0;
  let MARKET_USD = 0;
  /** Referencias MXN de una versión con sello que publica 260300 / 7300. */
  let STAFF_MXN = 0;
  let STAFF_LOW_MXN = 0;

  const today = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  const daysAgo = (n: number) => new Date(today().getTime() - n * DAY);

  async function setting(key: string, value: unknown): Promise<void> {
    await h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value as never }, update: { valueJson: value as never } });
    evidence.resetCache();
    lp.resetFormulaStaleCache();
  }
  const mode = (m: 'off' | 'shadow' | 'on') => setting('price_evidence_mode', m);
  const policy = (p: (typeof POLICIES)[number]) => setting('thin_market_sell_policy', p);

  async function evidenceRow(cardProductId: string, verdict: string, anchorUsd: number, sellAnchor: number | null = anchorUsd) {
    await h.prisma.priceEvidence.create({
      data: {
        cardProductId, finish: 'holofoil', lowUsdCents: anchorUsd, midUsdCents: anchorUsd, highUsdCents: anchorUsd, marketUsdCents: MARKET_USD, verdict,
        verdictSince: new Date(), capturedDate: today(), buyAnchorUsdCents: anchorUsd, sellOwnAnchorUsdCents: sellAnchor,
      },
    });
    evidence.resetCache();
  }
  async function quoteRow(cardId: string, cents: number, day: Date = today()) {
    await h.prisma.priceReference.create({
      data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: cents, capturedDate: day, refKind: 'market' },
    });
  }
  /** Carta + `set_base` + mercado propio; `verdict` = la fila de evidencia de la normal (`null` = sin fila). */
  async function world(verdict: string | null = 'coherente', anchorUsd: number = MARKET_USD) {
    seq += 1;
    const fx = await newFixture(h.prisma, `l6${seq}`);
    fixtures.push(fx);
    const p = await addProduct(h.prisma, fx, `L6 ${seq} ${randomUUID().slice(0, 6)}`, ['holofoil']);
    await quoteRow(p.cardId, REF_MXN);
    if (verdict) await evidenceRow(p.cardProductId, verdict, anchorUsd);
    return p;
  }
  /** Un hermano: otro producto de la MISMA carta y acabado, con su evidencia y (salvo `bare`) su mercado. */
  async function sibling(cardId: string, kind: CardProductKind, verdict: string, anchorUsd: number, sellAnchor: number | null = anchorUsd) {
    pid += 1;
    const cp = await h.prisma.cardProduct.create({
      data: { cardId, tcgplayerProductId: pid, kind, name: `Hermano ${pid}`, finishes: ['holofoil'], ...(kind === 'stamped' ? { stampType: 'league', stampLabel: 'League' } : {}) },
    });
    await evidenceRow(cp.id, verdict, anchorUsd, sellAnchor);
    return cp;
  }
  async function ownItem(cardId: string, extra: { cardProductId?: number; finish?: Finish } = {}): Promise<string> {
    seq += 1;
    return (
      await h.prisma.inventoryItem.create({
        data: {
          folio: `PL6-${Date.now()}-${seq}`, cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil', ownerType: 'platform', status: 'listed',
          acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date(), ...extra,
        },
      })
    ).id;
  }

  const row = (id: string) => h.prisma.listingPrice.findUnique({ where: { inventoryItemId: id } });
  const run = async (ids: string[]) => {
    await lp.idle();
    await lp.run('manual_price', ids);
    await lp.idle();
  };
  /** La corrida diaria de verdad (`dailyTick`), en un día de portada futuro que aún no la tiene. Se deshace al final. */
  async function daily(): Promise<void> {
    await lp.idle();
    dayOffset += 1;
    expect((await lp.dailyTick(new Date(Date.now() + dayOffset * DAY))).status).toBe('ran');
    await lp.idle();
  }
  const loadItem = async (id: string) =>
    (await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id }, include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE } })) as unknown as SaleItem;
  const dials = () => settings.getIvaDials();
  const live = async (id: string) => {
    const s = (await lp.previewLive([await loadItem(id)], await dials())).get(id)!;
    return s.kind === 'priced' ? s.decision.unitPriceCents : s.kind;
  };
  const charge = async (id: string) => (await lp.chargeDecisionsFor([await loadItem(id)], await dials()))[0].unitPriceCents;
  const listing = async (id: string) => {
    const r = await h.api<{ displayPriceCents?: number }>('GET', `/catalog/listings/${id}`);
    return r.status === 200 ? (r.body.displayPriceCents ?? null) : `HTTP ${r.status}`;
  };
  const cart = async (id: string) => {
    const r = await h.api<{ items: { inventoryItemId: string; unitPriceCents: number }[] }>('POST', '/checkout/guest/quote', { json: { inventoryItemIds: [id] } });
    return r.status === 200 ? (r.body.items.find((i) => i.inventoryItemId === id)?.unitPriceCents ?? null) : `HTTP ${r.status}`;
  };
  /** [en vivo, fila, ficha, carrito, cobro] de una pieza recién calculada. */
  async function surfaces(id: string) {
    await run([id]);
    return [await live(id), (await row(id))?.unitPriceCents ?? null, await listing(id), await cart(id), await charge(id)];
  }
  const all = (p: number) => [p, p, p, p, p];

  beforeAll(async () => {
    h = await E2EHarness.create(withFakes(new FakeTcgcsv(), new FakePpt()));
    await seedE2E(h.prisma);
    pricing = h.app.get(PricingService);
    evidence = h.app.get(PriceEvidenceService);
    ingest = h.app.get(PriceIngestService);
    lp = h.app.get(ListingPriceService);
    settings = h.app.get(SettingsService);
    prevSettings = await h.prisma.configSetting.findMany({ where: { key: { in: TOUCHED } }, select: { key: true, valueJson: true } });
    await setting('price_provider', 'tcgcsv_singles');
    for (const [k, v] of Object.entries(DIALS)) await setting(k, v);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    const fx = (await pricing.fxSnapshotSafe())!;
    const curve = await pricing.loadPricingCurve();
    const premiumFloorPolicy = await pricing.loadSalePremiumFloorPolicy();
    const d = await settings.getIvaDials();
    const shown = (referenceMxnCents: number): number => {
      const s = pricing.decideSalePrice({ referenceMxnCents, rarityCanonical: 'Rare', controls: null, curve, premiumFloorPolicy });
      return saleDisplayCentsOf({ listPriceCents: s.priceCents!, fixedDisplayCents: null }, d);
    };
    const find = (target: number, f: (x: number) => number): number => {
      let lo = 1;
      let hi = 2_000_000;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (f(m) < target) lo = m + 1;
        else hi = m;
      }
      expect(f(lo)).toBe(target);
      return lo;
    };
    REF_MXN = find(NORMAL_P, shown);
    STAFF_MXN = find(STAFF_P, shown);
    STAFF_LOW_MXN = find(STAFF_LOW_P, shown);
    CHEAP_USD = find(CHEAP_P, (u) => shown(usdToMxnCents(u, fx.rate, fx.bufferPct)));
    EXPENSIVE_USD = find(EXPENSIVE_P, (u) => shown(usdToMxnCents(u, fx.rate, fx.bufferPct)));
    MARKET_USD = EXPENSIVE_USD * 2; // tope de `alto`: el market nunca recorta las anclas del montaje
  });

  beforeEach(async () => {
    await lp.idle();
    await h.prisma.priceEvidence.deleteMany({});
    await h.prisma.costFloorPiece.deleteMany({});
    await h.prisma.costFloorSku.deleteMany({});
    resetEvidenceSignal();
    await setting('cost_floor_mode', 'shadow');
    await policy('listado');
    await mode('on');
    await setting(LISTING_PRICE_FORMULA_VERSION_KEY, { v: formulaVersionOf(await dials()) });
  });

  afterEach(() => {
    evidence.resetCache();
  });

  afterAll(async () => {
    if (!h) return;
    await lp.idle();
    await h.prisma.priceEvidence.deleteMany({});
    await h.prisma.costFloorPiece.deleteMany({});
    await h.prisma.costFloorSku.deleteMany({});
    // Las corridas diarias de días futuros dejarían la salud de la portada en «al día» para las demás suites.
    await h.prisma.listingPriceRun.updateMany({ where: { trigger: 'daily', businessDate: { gt: new Date(Date.now() + 300 * DAY) } }, data: { trigger: 'manual_price', businessDate: today() } });
    await cleanup(h.prisma, fixtures);
    await h.prisma.configSetting.deleteMany({ where: { key: { in: TOUCHED } } });
    for (const r of prevSettings) await h.prisma.configSetting.create({ data: { key: r.key, valueJson: r.valueJson as never } });
    lp.resetFormulaStaleCache();
    await h.close();
  });

  // ───────────────────────────── criterios 1 y 2 ─────────────────────────────
  // Con la normal «coherente» con fila, la regla 2 (dos productos ⇒ sin ancla) ya impide el ancla; SIN fila propia (regla 3) solo el filtro
  // por `kind` protege. Los dos montajes.
  const NORMALS = [['coherente', 'coherente'], ['sin fila propia', null]] as const;
  it.each(POLICIES.flatMap((p) => NORMALS.map(([n, v]) => [p, n, v] as const)))('C1 `%s`, normal %s: con un hermano `promo` barato, ficha, carrito, cobro y fila dan 106000', async (p, _n, verdict) => {
    await policy(p);
    const w = await world(verdict);
    const id = await ownItem(w.cardId);
    await sibling(w.cardId, 'promo', 'sin_respaldo', CHEAP_USD);
    expect(await surfaces(id)).toEqual(all(NORMAL_P));
  });

  it.each(SIBLING_KINDS.flatMap((k) => NORMALS.map(([n, v]) => [k, n, v] as const)))('C2 `alto`: un hermano caro `%s` no sube la normal %s (106000)', async (kind, _n, verdict) => {
    await policy('alto');
    const w = await world(verdict);
    const id = await ownItem(w.cardId);
    await sibling(w.cardId, kind, 'sin_respaldo', EXPENSIVE_USD);
    expect(await surfaces(id)).toEqual(all(NORMAL_P));
  });

  // ───────────────────────────── criterio 3 ─────────────────────────────
  it.each([
    ['sin_verificar', 'sin_verificar', true],
    ['sin ancla de venta', 'sin_respaldo', false],
  ] as const)('C3 fila contaminada en 3700 y hermano %s: el `daily` la deja en 106000, sin botón', async (_name, verdict, withSellAnchor) => {
    const w = await world();
    const id = await ownItem(w.cardId);
    await run([id]);
    const d = await dials();
    let list = 1;
    while (saleDisplayCentsOf({ listPriceCents: list, fixedDisplayCents: null }, d) < CHEAP_P) list += 1;
    await h.prisma.listingPrice.update({ where: { inventoryItemId: id }, data: { listPriceCents: list, unitPriceCents: CHEAP_P, fixedDisplayCents: null, priceBasis: 'market' } });
    await sibling(w.cardId, 'promo', verdict, CHEAP_USD, withSellAnchor ? CHEAP_USD : null);
    await daily();
    expect([(await row(id))?.unitPriceCents, await listing(id), await cart(id), await charge(id)]).toEqual([NORMAL_P, NORMAL_P, NORMAL_P, NORMAL_P]);
  });

  // ───────────────────────────── criterio 4 ─────────────────────────────
  const key = (cardId: string) => ({ cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'holofoil' as const });
  const sweep = (cardId: string) => (ingest as unknown as { runPriceCandado(k: ReturnType<typeof key>[]): Promise<void> }).runPriceCandado([key(cardId)]);
  async function openCase(cardId: string, proposed: number, baseline: number) {
    const at = new Date(daysAgo(3).getTime() + 3 * 3_600_000);
    await h.prisma.priceReviewCase.create({
      data: {
        cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', axis: 'sell', proposedMxnCents: proposed, baselineMxnCents: baseline, jumpFactorMilli: 12_000,
        sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [], status: 'open', createdAt: at, chainStartedAt: at,
      },
    });
  }
  const candado = async (cardId: string) => ({
    cases: (await h.prisma.priceReviewCase.findMany({ where: { cardId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map((c) => [c.status, c.resolvedAction, c.proposedMxnCents, c.baselineMxnCents]),
    refs: (await h.prisma.priceReference.findMany({ where: { cardId }, orderBy: { capturedDate: 'asc' } })).map((r) => [r.capturedDate.toISOString(), r.source, r.priceMxnCents, r.cardProductId]),
  });

  it.each([
    ['salto ×1.87 de hoy (bajo `price_jump_factor`)', 1.87, false],
    ['caso viejo sin salto de hoy', 1, true],
    ['salto ×10 de hoy', 10, false],
  ] as const)('C4 hermano `sospechosa`, %s: el candado decide como sin hermano', async (_name, jump, withCase) => {
    const scenario = async (withSibling: boolean) => {
      const w = await world();
      for (let n = 1; n <= 3; n += 1) await quoteRow(w.cardId, withCase ? REF_MXN : Math.round(REF_MXN / jump), daysAgo(n));
      if (withCase) await openCase(w.cardId, REF_MXN, Math.round(REF_MXN / 1.87));
      if (withSibling) await sibling(w.cardId, 'promo', 'sospechosa', CHEAP_USD);
      await sweep(w.cardId);
      return candado(w.cardId);
    };
    const alone = await scenario(false);
    expect(await scenario(true)).toEqual(alone);
  });

  // ───────────────────────────── criterio 5 ─────────────────────────────
  it.each(['set_base', 'other'] as const)('C5 un solo `%s` `sin_respaldo` en `alto` publica su ancla', async (kind) => {
    await policy('alto');
    const w = await world('sin_respaldo', EXPENSIVE_USD);
    await h.prisma.cardProduct.update({ where: { id: w.cardProductId }, data: { kind } });
    const id = await ownItem(w.cardId);
    expect(await surfaces(id)).toEqual(all(EXPENSIVE_P));
  });

  it('C5 un solo `set_base` `sin_verificar` conserva su precio', async () => {
    const w = await world(null);
    const id = await ownItem(w.cardId);
    await run([id]);
    await h.prisma.priceReference.updateMany({ where: { cardId: w.cardId }, data: { priceMxnCents: REF_MXN * 2 } });
    await evidenceRow(w.cardProductId, 'sin_verificar', CHEAP_USD);
    await daily();
    expect([(await row(id))?.unitPriceCents, await charge(id)]).toEqual([NORMAL_P, NORMAL_P]);
  });

  // ───────────────────────────── criterio 6 ─────────────────────────────
  it.each(POLICIES)('C6 `%s`: `set_base` coherente + `other` `sin_respaldo` (barato o caro) ⇒ 106000', async (p) => {
    await policy(p);
    for (const usd of [CHEAP_USD, EXPENSIVE_USD]) {
      const w = await world();
      const id = await ownItem(w.cardId);
      await sibling(w.cardId, 'other', 'sin_respaldo', usd);
      expect(await surfaces(id)).toEqual(all(NORMAL_P));
    }
  });

  it('regla 2: con dos `set_base`/`other`, conservar mira todas las filas (`other` `sin_verificar` conserva)', async () => {
    const w = await world();
    const id = await ownItem(w.cardId);
    await run([id]);
    await h.prisma.priceReference.updateMany({ where: { cardId: w.cardId }, data: { priceMxnCents: REF_MXN * 2 } });
    await sibling(w.cardId, 'other', 'sin_verificar', CHEAP_USD);
    await daily();
    expect((await row(id))?.unitPriceCents).toBe(NORMAL_P);
  });

  // ───────────────────────────── criterio 7 ─────────────────────────────
  type Quoted = { quote: { quotedPriceCents: number | null } };
  const itemOf = (cardId: string) => ({ cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil' });
  const buy = async (cardId: string) => {
    const r = await h.api<Quoted>('POST', '/buylist/quote', { json: itemOf(cardId) });
    expect(r.status).toBe(200);
    return r.body.quote.quotedPriceCents;
  };
  const buyBatch = async (cardId: string) => {
    const r = await h.api<{ results: Quoted[] }>('POST', '/buylist/quote/batch', { json: { items: [itemOf(cardId)] } });
    expect(r.status).toBe(200);
    return r.body.results[0].quote.quotedPriceCents;
  };

  it('C7 compra: la cotización y el lote de la normal siguen topados por el hermano', async () => {
    const free = await buy((await world()).cardId);
    const own = await buy((await world('sin_respaldo', CHEAP_USD)).cardId);
    const w = await world();
    await sibling(w.cardId, 'promo', 'sin_respaldo', CHEAP_USD);
    expect(own).not.toBe(free);
    expect([await buy(w.cardId), await buyBatch(w.cardId)]).toEqual([own, own]);
  });

  it.each(['venta primero', 'compra primero'] as const)('C7 %s, dentro de 30 s: la caché no cruza los lados', async (order) => {
    const w = await world();
    const id = await ownItem(w.cardId);
    await sibling(w.cardId, 'promo', 'sin_respaldo', CHEAP_USD);
    evidence.resetCache();
    const sale = async () => expect(await live(id)).toBe(NORMAL_P);
    // `infoFor` sin el parámetro (y con él `infoForVariant`) queda como hoy: ve al hermano.
    const unsided = async () => expect((await evidence.infoForVariant(w.cardId, 'holofoil'))?.buyAnchorUsdCents).toBe(CHEAP_USD);
    const steps = order === 'venta primero' ? [sale, unsided, sale, unsided] : [unsided, sale, unsided, sale];
    for (const step of steps) await step();
  });

  // ───────────────────────────── criterio 8 ─────────────────────────────
  it.each(['off', 'shadow'] as const)('C8 `%s`: 0 lecturas de `PriceEvidence` en venta, reprecio y candado', async (m) => {
    const w = await world();
    const id = await ownItem(w.cardId);
    await sibling(w.cardId, 'promo', 'sin_respaldo', CHEAP_USD);
    await mode(m);
    const spies = (['findMany', 'findUnique', 'findFirst', 'count'] as const).map((n) => jest.spyOn(h.prisma.priceEvidence, n));
    try {
      expect(await surfaces(id)).toEqual(all(NORMAL_P));
      await sweep(w.cardId);
      expect(spies.reduce((a, s) => a + s.mock.calls.length, 0)).toBe(0);
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });

  it('C8 1,300 pares: tantas consultas como sin filtrar (3 de productos y 3 de evidencia)', async () => {
    const fx = await newFixture(h.prisma, 'l6bulk');
    fixtures.push(fx);
    const ids = Array.from({ length: 1300 }, () => randomUUID());
    await h.prisma.card.createMany({
      data: ids.map((id, i) => ({ id, externalId: `l6b-${id}`, setId: fx.setId, name: `B${i}`, number: `${i}`, rarity: 'Rare', rarityCanonical: 'Rare', imageSmallUrl: 'https://images.pokemontcg.io/pe/1.png', availableFinishes: ['holofoil'] })),
    });
    fx.cardIds.push(...ids);
    const bulk = 67_000_000 + Math.floor(Math.random() * 900_000);
    await h.prisma.cardProduct.createMany({ data: ids.map((cardId, i) => ({ cardId, tcgplayerProductId: bulk + i, kind: 'set_base' as const, name: `B${i}`, finishes: ['holofoil' as const] })) });
    const pairs = ids.map((cardId) => ({ cardId, finish: 'holofoil' as Finish }));
    await evidence.mode();
    const products = jest.spyOn(h.prisma.cardProduct, 'findMany');
    const rows = jest.spyOn(h.prisma.priceEvidence, 'findMany');
    const count = async (read: () => Promise<unknown>) => {
      evidence.resetCache();
      products.mockClear();
      rows.mockClear();
      await read();
      return [products.mock.calls.length, rows.mock.calls.length];
    };
    try {
      expect(await count(() => evidence.infoFor(pairs))).toEqual([3, 3]);
      expect(await count(() => evidence.infoFor(pairs, { sale: true }))).toEqual([3, 3]);
      expect(await count(() => evidence.frozenOwnKeys(pairs))).toEqual([3, 3]);
    } finally {
      products.mockRestore();
      rows.mockRestore();
    }
  });

  it('regla 2: dos `set_base`/`other` en tandas distintas también quedan sin ancla', async () => {
    await policy('alto');
    const fx = await newFixture(h.prisma, 'l6tanda');
    fixtures.push(fx);
    const ids = Array.from({ length: 501 }, () => randomUUID());
    await h.prisma.card.createMany({
      data: ids.map((id, i) => ({ id, externalId: `l6t-${id}`, setId: fx.setId, name: `T${i}`, number: `${i}`, rarity: 'Rare', rarityCanonical: 'Rare', imageSmallUrl: 'https://images.pokemontcg.io/pe/1.png', availableFinishes: ['holofoil'] })),
    });
    fx.cardIds.push(...ids);
    const bulk = 68_000_000 + Math.floor(Math.random() * 900_000);
    // Los 501 `set_base` primero y los 501 `other` después: los dos productos de una carta caen en tandas de 500 distintas.
    const products = (['set_base', 'other'] as const).flatMap((kind, k) =>
      ids.map((cardId, i) => ({ id: randomUUID(), cardId, tcgplayerProductId: bulk + k * 1000 + i, kind, name: `T${i}`, finishes: ['holofoil' as const] })),
    );
    await h.prisma.cardProduct.createMany({ data: products });
    await h.prisma.priceEvidence.createMany({
      data: products.map((p) => ({
        cardProductId: p.id, finish: 'holofoil' as const, verdict: 'sin_respaldo', midUsdCents: CHEAP_USD, marketUsdCents: MARKET_USD,
        buyAnchorUsdCents: CHEAP_USD, sellOwnAnchorUsdCents: CHEAP_USD, verdictSince: new Date(), capturedDate: today(),
      })),
    });
    for (const cardId of [ids[0], ids[250], ids[500]]) await quoteRow(cardId, REF_MXN);
    const own = [await ownItem(ids[0]), await ownItem(ids[250]), await ownItem(ids[500])];
    // Un solo lote con las 501 cartas pedidas, para que la lectura se parta en tandas.
    evidence.resetCache();
    await evidence.frozenOwnKeys(ids.map((cardId) => ({ cardId, finish: 'holofoil' as const })));
    const items = await Promise.all(own.map(loadItem));
    const out = await lp.previewLive(items, await dials());
    expect(own.map((id) => (out.get(id) as { decision: { unitPriceCents: number } }).decision.unitPriceCents)).toEqual([NORMAL_P, NORMAL_P, NORMAL_P]);
  });

  // ───────────────────────────── criterios 10-12: cada versión conserva por SU fila ─────────────────────────────
  /** Un producto `stamped` de la carta, con SU referencia de mercado (`refMxn`; `null` = sin mercado propio) y sin fila de evidencia. */
  async function stampedVersion(cardId: string, refMxn: number | null, extra: { inheritsBase?: boolean } = {}) {
    pid += 1;
    const cp = await h.prisma.cardProduct.create({
      data: { cardId, tcgplayerProductId: pid, kind: 'stamped', name: `Staff ${pid}`, finishes: ['holofoil'], stampType: 'staff', stampLabel: 'Staff', ...extra },
    });
    if (refMxn != null) {
      await h.prisma.priceReference.create({
        data: { cardId, cardProductId: cp.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: refMxn, capturedDate: today(), refKind: 'market' },
      });
    }
    return cp;
  }
  const normalRef = (cardId: string, cents: number) => h.prisma.priceReference.updateMany({ where: { cardId, cardProductId: null }, data: { priceMxnCents: cents } });
  const stored = async (id: string) => (await row(id))?.unitPriceCents;
  const sold = async (id: string) => [await stored(id), await listing(id), await charge(id)];

  it.each([
    ['con su fila `coherente`', true],
    ['sin fila', false],
  ] as const)('C10 Staff %s y normal `sin_verificar`: la Staff sigue SU referencia (7300) y la normal conserva (106000)', async (_name, withRow) => {
    const w = await world();
    const staff = await stampedVersion(w.cardId, STAFF_MXN);
    if (withRow) await evidenceRow(staff.id, 'coherente', MARKET_USD);
    const normalId = await ownItem(w.cardId);
    const staffId = await ownItem(w.cardId, { cardProductId: staff.tcgplayerProductId });
    await run([normalId, staffId]);
    expect([await stored(normalId), await stored(staffId)]).toEqual([NORMAL_P, STAFF_P]);
    await h.prisma.priceReference.updateMany({ where: { cardProductId: staff.id }, data: { priceMxnCents: STAFF_LOW_MXN } });
    await normalRef(w.cardId, REF_MXN * 2);
    await h.prisma.priceEvidence.deleteMany({ where: { cardProductId: w.cardProductId } });
    await evidenceRow(w.cardProductId, 'sin_verificar', CHEAP_USD);
    await daily();
    expect([await sold(staffId), await sold(normalId)]).toEqual([[STAFF_LOW_P, STAFF_LOW_P, STAFF_LOW_P], [NORMAL_P, NORMAL_P, NORMAL_P]]);
  });

  it.each(POLICIES)('C12 `%s`: `set_base` principal SIN fila + otro `set_base`/`other` `sin_respaldo` barato ⇒ 106000', async (p) => {
    await policy(p);
    for (const kind of ['set_base', 'other'] as const) {
      const w = await world(null);
      const id = await ownItem(w.cardId);
      await sibling(w.cardId, kind, 'sin_respaldo', CHEAP_USD);
      expect(await surfaces(id)).toEqual(all(NORMAL_P));
    }
  });

  it.each(POLICIES)('C11 `%s`: versión `inheritsBase` sin fila y normal `sin_verificar` ⇒ conserva (106000)', async (p) => {
    await policy(p);
    const w = await world();
    const version = await stampedVersion(w.cardId, null, { inheritsBase: true });
    const id = await ownItem(w.cardId, { cardProductId: version.tcgplayerProductId });
    await run([id]);
    expect(await stored(id)).toBe(NORMAL_P);
    await normalRef(w.cardId, REF_MXN * 2);
    await h.prisma.priceEvidence.deleteMany({ where: { cardProductId: w.cardProductId } });
    await evidenceRow(w.cardProductId, 'sin_verificar', CHEAP_USD);
    await daily();
    expect(await sold(id)).toEqual([NORMAL_P, NORMAL_P, NORMAL_P]);
  });

  it('regla 4: versión `inheritsBase` con SU fila `sin_verificar` y normal sana ⇒ conserva (260300)', async () => {
    const w = await world();
    const version = await stampedVersion(w.cardId, STAFF_MXN, { inheritsBase: true });
    const id = await ownItem(w.cardId, { cardProductId: version.tcgplayerProductId });
    await run([id]);
    expect(await stored(id)).toBe(STAFF_P);
    await h.prisma.priceReference.updateMany({ where: { cardProductId: version.id }, data: { priceMxnCents: STAFF_LOW_MXN } });
    await evidenceRow(version.id, 'sin_verificar', CHEAP_USD, null);
    await daily();
    expect(await sold(id)).toEqual([STAFF_P, STAFF_P, STAFF_P]);
  });

  it('regla 4: cada `stamped`, `promo` y `deck_exclusive` conserva por su fila; el resto (sin producto, normal, `variant`) por la de la normal', async () => {
    const own = await world(); // normal sana; la versión con su fila `sin_verificar`
    const normal = await world('sin_verificar', CHEAP_USD); // normal `sin_verificar`; la versión sana o sin fila
    const pairs: { cardId: string; finish: Finish; cardProductId?: number }[] = [];
    const expected: string[] = [];
    for (const kind of SIBLING_KINDS) {
      const a = await sibling(own.cardId, kind, 'sin_verificar', CHEAP_USD, null);
      const b = await sibling(normal.cardId, kind, 'coherente', CHEAP_USD);
      pairs.push({ cardId: own.cardId, finish: 'holofoil', cardProductId: a.tcgplayerProductId });
      pairs.push({ cardId: normal.cardId, finish: 'holofoil', cardProductId: b.tcgplayerProductId });
      expected.push(frozenKeyOf({ cardId: own.cardId, finish: 'holofoil', cardProductId: a.tcgplayerProductId }));
    }
    const variant = await sibling(normal.cardId, 'variant', 'coherente', CHEAP_USD);
    for (const extra of [{}, { cardProductId: normal.productId }, { cardProductId: variant.tcgplayerProductId }]) {
      const pair = { cardId: normal.cardId, finish: 'holofoil' as const, ...extra };
      pairs.push(pair, { cardId: own.cardId, finish: 'holofoil' });
      expected.push(frozenKeyOf(pair));
    }
    expect([...(await evidence.frozenOwnKeys(pairs))].sort()).toEqual(expected.sort());
  });

  // ───────────────────────────── criterio 13: el patrón conserva por SU fila, en el acabado de su fila de mercado ─────────────────────────────
  /** Carta con la normal `reverse_holo` (106000) y su patrón: pieza `reverse_holo`, mercado y evidencia del producto en `holofoil`. */
  async function patternWorld() {
    seq += 1;
    const fx = await newFixture(h.prisma, `l6p${seq}`);
    fixtures.push(fx);
    const p = await addProduct(h.prisma, fx, `L6P ${seq} ${randomUUID().slice(0, 6)}`, ['reverse_holo']);
    await h.prisma.priceReference.create({
      data: { cardId: p.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'reverse_holo', source: 'tcgcsv_singles', priceMxnCents: REF_MXN, capturedDate: today(), refKind: 'market' },
    });
    await normalRow(p.cardProductId, 'coherente');
    const pattern = await patternProduct(p.cardId, STAFF_MXN);
    const normalId = await ownItem(p.cardId, { finish: 'reverse_holo' });
    const patternId = await ownItem(p.cardId, { finish: 'reverse_holo', cardProductId: pattern.tcgplayerProductId });
    await run([normalId, patternId]);
    expect([await stored(normalId), await stored(patternId)]).toEqual([NORMAL_P, STAFF_P]);
    return { ...p, pattern, normalId, patternId };
  }
  async function patternProduct(cardId: string, refMxn: number) {
    pid += 1;
    const cp = await h.prisma.cardProduct.create({
      data: { cardId, tcgplayerProductId: pid, kind: 'variant', pattern: 'poke_ball', patternLabel: 'Poke Ball Pattern', name: `Patrón ${pid}`, finishes: ['holofoil'] },
    });
    await h.prisma.priceReference.create({
      data: { cardId, cardProductId: cp.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: refMxn, capturedDate: today(), refKind: 'market' },
    });
    return cp;
  }
  async function normalRow(cardProductId: string, verdict: string) {
    await h.prisma.priceEvidence.deleteMany({ where: { cardProductId } });
    await h.prisma.priceEvidence.create({
      data: {
        cardProductId, finish: 'reverse_holo', lowUsdCents: CHEAP_USD, midUsdCents: CHEAP_USD, highUsdCents: CHEAP_USD, marketUsdCents: MARKET_USD, verdict,
        verdictSince: new Date(), capturedDate: today(), buyAnchorUsdCents: CHEAP_USD, sellOwnAnchorUsdCents: CHEAP_USD,
      },
    });
    evidence.resetCache();
  }

  it.each([
    ['con su fila `coherente`', true],
    ['sin fila', false],
  ] as const)('C13 (i) patrón %s y normal `sin_verificar`: el patrón sigue SU referencia (7300) y la normal conserva (106000)', async (_name, withRow) => {
    const w = await patternWorld();
    if (withRow) await evidenceRow(w.pattern.id, 'coherente', MARKET_USD);
    await h.prisma.priceReference.updateMany({ where: { cardProductId: w.pattern.id }, data: { priceMxnCents: STAFF_LOW_MXN } });
    await normalRef(w.cardId, REF_MXN * 2);
    await normalRow(w.cardProductId, 'sin_verificar');
    await daily();
    expect([await sold(w.patternId), await sold(w.normalId)]).toEqual([[STAFF_LOW_P, STAFF_LOW_P, STAFF_LOW_P], [NORMAL_P, NORMAL_P, NORMAL_P]]);
  });

  it('C13 (ii) patrón con SU fila `sin_verificar` y normal sana: conserva 260300', async () => {
    const w = await patternWorld();
    await h.prisma.priceReference.updateMany({ where: { cardProductId: w.pattern.id }, data: { priceMxnCents: STAFF_LOW_MXN } });
    await evidenceRow(w.pattern.id, 'sin_verificar', CHEAP_USD, null); // `evidenceRow` escribe en `holofoil`: el acabado de la fila de mercado del patrón
    await daily();
    expect([await sold(w.patternId), await sold(w.normalId)]).toEqual([[STAFF_P, STAFF_P, STAFF_P], [NORMAL_P, NORMAL_P, NORMAL_P]]);
  });

  it('regla 4: una `variant` SIN `pattern` conserva como la normal, no por su fila', async () => {
    const own = await world(); // normal sana; el `variant` con su fila `sin_verificar` ⇒ sigue la referencia de la normal
    const a = await sibling(own.cardId, 'variant', 'sin_verificar', CHEAP_USD, null);
    const ownId = await ownItem(own.cardId, { cardProductId: a.tcgplayerProductId });
    const normal = await world(); // normal `sin_verificar`; el `variant` sin fila ⇒ conserva
    pid += 1;
    await h.prisma.cardProduct.create({ data: { cardId: normal.cardId, tcgplayerProductId: pid, kind: 'variant', name: `Alterno ${pid}`, finishes: ['holofoil'] } });
    const normalId = await ownItem(normal.cardId, { cardProductId: pid });
    await run([ownId, normalId]);
    expect([await stored(ownId), await stored(normalId)]).toEqual([NORMAL_P, NORMAL_P]);
    await normalRef(own.cardId, STAFF_LOW_MXN);
    await normalRef(normal.cardId, STAFF_LOW_MXN);
    await h.prisma.priceEvidence.deleteMany({ where: { cardProductId: normal.cardProductId } });
    await evidenceRow(normal.cardProductId, 'sin_verificar', CHEAP_USD);
    await daily();
    expect([await sold(ownId), await sold(normalId)]).toEqual([[STAFF_LOW_P, STAFF_LOW_P, STAFF_LOW_P], [NORMAL_P, NORMAL_P, NORMAL_P]]);
  });

  it('C8 con patrones: 3 lecturas más por tanda (productos, evidencia y fila de mercado), 0 en `shadow`', async () => {
    const w = await patternWorld();
    const second = await patternProduct(w.cardId, STAFF_MXN);
    const pairs = [w.pattern, second].map((v) => ({ cardId: w.cardId, finish: 'reverse_holo' as const, cardProductId: v.tcgplayerProductId }));
    await evidence.mode();
    const spies = [jest.spyOn(h.prisma.cardProduct, 'findMany'), jest.spyOn(h.prisma.priceEvidence, 'findMany'), jest.spyOn(h.prisma.priceReference, 'findMany')];
    const count = async (read: () => Promise<unknown>) => {
      evidence.resetCache();
      for (const s of spies) s.mockClear();
      await read();
      return spies.map((s) => s.mock.calls.length);
    };
    try {
      expect(await count(() => evidence.frozenOwnKeys(pairs.map(({ cardId, finish }) => ({ cardId, finish }))))).toEqual([1, 1, 0]);
      expect(await count(() => evidence.frozenOwnKeys(pairs))).toEqual([2, 2, 1]);
      await mode('shadow');
      await evidence.mode();
      expect(await count(() => evidence.frozenOwnKeys(pairs))).toEqual([0, 0, 0]);
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });

  // ───────────────────────────── criterio 5, el otro producto SIN el acabado ─────────────────────────────
  it.each(['en `CardProduct.finishes`', 'con fila'] as const)('C5 otro `other` sin ese acabado (%s) no quita el ancla', async (where) => {
    await policy('alto');
    const w = await world('sin_respaldo', EXPENSIVE_USD);
    pid += 1;
    const other = await h.prisma.cardProduct.create({ data: { cardId: w.cardId, tcgplayerProductId: pid, kind: 'other', name: `Otro ${pid}`, finishes: ['reverse_holo'] } });
    if (where === 'con fila') {
      await h.prisma.priceEvidence.create({ data: { cardProductId: other.id, finish: 'reverse_holo', marketUsdCents: MARKET_USD, verdict: 'coherente', verdictSince: new Date(), capturedDate: today() } });
    }
    const id = await ownItem(w.cardId);
    expect(await surfaces(id)).toEqual(all(EXPENSIVE_P));
  });

  it('regla 2: un segundo producto que solo declara el acabado (sin fila) ya quita el ancla', async () => {
    await policy('alto');
    const w = await world('sin_respaldo', EXPENSIVE_USD);
    pid += 1;
    await h.prisma.cardProduct.create({ data: { cardId: w.cardId, tcgplayerProductId: pid, kind: 'other', name: `Otro ${pid}`, finishes: ['holofoil'] } });
    const id = await ownItem(w.cardId);
    expect(await surfaces(id)).toEqual(all(NORMAL_P));
  });

  // ───────────────────────────── variante (b) de los criterios 3, 4 y 7: la normal SIN fila ─────────────────────────────
  it.each([
    ['sin_verificar', 'sin_verificar', true],
    ['sin ancla de venta', 'sin_respaldo', false],
  ] as const)('C3 (b) normal sin fila, fila contaminada en 3700 y hermano %s: el `daily` la deja en 106000', async (_name, verdict, withSellAnchor) => {
    const w = await world(null);
    const id = await ownItem(w.cardId);
    await run([id]);
    const d = await dials();
    let list = 1;
    while (saleDisplayCentsOf({ listPriceCents: list, fixedDisplayCents: null }, d) < CHEAP_P) list += 1;
    await h.prisma.listingPrice.update({ where: { inventoryItemId: id }, data: { listPriceCents: list, unitPriceCents: CHEAP_P, fixedDisplayCents: null, priceBasis: 'market' } });
    await sibling(w.cardId, 'promo', verdict, CHEAP_USD, withSellAnchor ? CHEAP_USD : null);
    await daily();
    expect([(await row(id))?.unitPriceCents, await listing(id), await cart(id), await charge(id)]).toEqual([NORMAL_P, NORMAL_P, NORMAL_P, NORMAL_P]);
  });

  it.each([
    ['salto ×1.87 de hoy (bajo `price_jump_factor`)', 1.87, false],
    ['caso viejo sin salto de hoy', 1, true],
    ['salto ×10 de hoy', 10, false],
  ] as const)('C4 (b) normal sin fila, hermano `sospechosa`, %s: el candado decide como sin hermano', async (_name, jump, withCase) => {
    const scenario = async (withSibling: boolean) => {
      const w = await world(null);
      for (let n = 1; n <= 3; n += 1) await quoteRow(w.cardId, withCase ? REF_MXN : Math.round(REF_MXN / jump), daysAgo(n));
      if (withCase) await openCase(w.cardId, REF_MXN, Math.round(REF_MXN / 1.87));
      if (withSibling) await sibling(w.cardId, 'promo', 'sospechosa', CHEAP_USD);
      await sweep(w.cardId);
      return candado(w.cardId);
    };
    const alone = await scenario(false);
    expect(await scenario(true)).toEqual(alone);
  });

  it('C7 (b) normal sin fila: la cotización y el lote siguen topados por el hermano', async () => {
    const free = await buy((await world(null)).cardId);
    const own = await buy((await world('sin_respaldo', CHEAP_USD)).cardId);
    const w = await world(null);
    await sibling(w.cardId, 'promo', 'sin_respaldo', CHEAP_USD);
    expect(own).not.toBe(free);
    expect([await buy(w.cardId), await buyBatch(w.cardId)]).toEqual([own, own]);
  });

  it.each(['venta primero', 'compra primero'] as const)('C7 (b) normal sin fila, %s, dentro de 30 s: la caché no cruza los lados', async (order) => {
    const w = await world(null);
    const id = await ownItem(w.cardId);
    await sibling(w.cardId, 'promo', 'sin_respaldo', CHEAP_USD);
    evidence.resetCache();
    const sale = async () => expect(await live(id)).toBe(NORMAL_P);
    const unsided = async () => expect((await evidence.infoForVariant(w.cardId, 'holofoil'))?.buyAnchorUsdCents).toBe(CHEAP_USD);
    const steps = order === 'venta primero' ? [sale, unsided, sale, unsided] : [unsided, sale, unsided, sale];
    for (const step of steps) await step();
  });

  // ───────────────────────────── criterio 8 con piezas de producto ─────────────────────────────
  it.each(['off', 'shadow'] as const)('C8 `%s` con piezas de versión: «conservar» no lee ni productos ni evidencia', async (m) => {
    const w = await world();
    const version = await stampedVersion(w.cardId, STAFF_MXN);
    await mode(m);
    const spies = [jest.spyOn(h.prisma.priceEvidence, 'findMany'), jest.spyOn(h.prisma.cardProduct, 'findMany')];
    try {
      expect((await evidence.frozenOwnKeys([{ cardId: w.cardId, finish: 'holofoil', cardProductId: version.tcgplayerProductId }])).size).toBe(0);
      expect(spies.map((s) => s.mock.calls.length)).toEqual([0, 0]);
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });

  it('C8 con piezas de versión: 2 lecturas más por tanda (no por pieza)', async () => {
    const w = await world();
    const versions = [];
    for (let n = 0; n < 3; n += 1) versions.push(await stampedVersion(w.cardId, STAFF_MXN));
    const pairs = versions.map((v) => ({ cardId: w.cardId, finish: 'holofoil' as const, cardProductId: v.tcgplayerProductId }));
    await evidence.mode();
    const products = jest.spyOn(h.prisma.cardProduct, 'findMany');
    const rows = jest.spyOn(h.prisma.priceEvidence, 'findMany');
    const count = async (read: () => Promise<unknown>) => {
      evidence.resetCache();
      products.mockClear();
      rows.mockClear();
      await read();
      return [products.mock.calls.length, rows.mock.calls.length];
    };
    try {
      expect(await count(() => evidence.frozenOwnKeys(pairs.map(({ cardId, finish }) => ({ cardId, finish }))))).toEqual([1, 1]);
      expect(await count(() => evidence.frozenOwnKeys(pairs))).toEqual([2, 2]);
    } finally {
      products.mockRestore();
      rows.mockRestore();
    }
  });

  it.each(POLICIES)('C1 (c) `%s`: la normal sin fila y sin el acabado en su producto no toma el ancla del hermano `promo` barato', async (p) => {
    await policy(p);
    const w = await world(null);
    await h.prisma.cardProduct.update({ where: { id: w.cardProductId }, data: { finishes: ['reverse_holo'] } });
    const id = await ownItem(w.cardId);
    await sibling(w.cardId, 'promo', 'sin_respaldo', CHEAP_USD);
    expect(await surfaces(id)).toEqual(all(NORMAL_P));
  });

  // Con la regla 2 contando productos, un `set_base` que declara el acabado ya impide el ancla ajena por sí solo: aquí la normal no declara el
  // acabado, y lo único que protege es que el lado de venta no mire a las versiones (regla 1).
  it.each(SIBLING_KINDS)('C1-C2 (c) `alto`: la normal sin fila y sin el acabado en su producto no toma el ancla del hermano `%s`', async (kind) => {
    await policy('alto');
    const w = await world(null);
    await h.prisma.cardProduct.update({ where: { id: w.cardProductId }, data: { finishes: ['reverse_holo'] } });
    const id = await ownItem(w.cardId);
    await sibling(w.cardId, kind, 'sin_respaldo', EXPENSIVE_USD);
    expect(await surfaces(id)).toEqual(all(NORMAL_P));
  });
});
