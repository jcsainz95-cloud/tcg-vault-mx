/**
 * price-evidence-l3.e2e-spec.ts — 💰 §EVIDENCIA-L3 (API_CONTRACT_EVIDENCIA_L3, R1…R7, A31…A39) contra Postgres REAL.
 * «Conservada» = pieza raw propia sin precio fijo, con fila `priced` no retirada y evidencia `sin_verificar` (o ilegible).
 * Los `P` literales salen de base 40000 con IVA 16, traslado 100 y comisión 3.6 % (48500).
 */
import { randomUUID } from 'crypto';
import { Logger } from '@nestjs/common';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { PriceEvidenceService } from '../../src/modules/pricing/price-evidence.service';
import { LISTING_PRICE_FORMULA_VERSION_KEY, ListingPriceService, formulaVersionOf } from '../../src/modules/pricing/listing-price.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { SEALED_SALE_PRICE_INCLUDE, saleDisplayCentsOf, usdToMxnCents } from '../../src/common/money';
import { resetEvidenceSignal } from '../../src/modules/pricing/price-evidence-signal';
import type { SaleItem } from '../../src/modules/pricing/sale-decision.service';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { CostFloorService } from '../../src/modules/pricing/cost-floor.service';
import { isCostFloorHeld } from '../../src/modules/pricing/cost-floor';
import { costSkuKeyOf } from '../../src/modules/inventory/cost-capture';
import { FakePpt, FakeTcgcsv, Fixture, addProduct, cleanup, newFixture, withFakes } from './helpers/price-evidence-kit';

jest.setTimeout(240_000);

const MARKET_USD = 1_395;
const MID_USD = 790;
const FX = { rate: 20, bufferPct: 0 };
const RUN_ERROR = 'price_evidence_unreadable';
const BASE = 40_000;
const P_BASE = 48_500; // 3.6 %, IVA 16, traslado 100
const P_STRIPE_5 = 49_300; // comisión 5 %
const P_IVA_8 = 45_000; // IVA 8
const P_TRANSFER_50 = 45_100; // traslado 50
const MIN_P = 61_200; // mínimo del freno (P fijo)
const ADDRESS = { line1: 'Av. Reforma 100', neighborhood: 'Juárez', city: 'Ciudad de México', state: 'CDMX', postalCode: '06600', country: 'MX', phone: '5512345678', recipientFirstName: 'Juan', recipientLastName: 'Pérez López' };
const DIALS = { iva_pct: 16, iva_transfer_pct: 100, stripe_fee_pct: 0.036 };
const TOUCHED = ['price_evidence_mode', 'price_provider', 'thin_market_sell_policy', 'cost_floor_mode', ...Object.keys(DIALS)];

describe('E2E — §EVIDENCIA-L3: piezas conservadas, cambio de fórmula y precio fijo retirado', () => {
  let h: E2EHarness;
  let pricing: PricingService;
  let evidence: PriceEvidenceService;
  let lp: ListingPriceService;
  let settings: SettingsService;
  let admin: string;
  let prevSettings: { key: string; valueJson: unknown }[] = [];
  const tcgcsv = new FakeTcgcsv();
  const ppt = new FakePpt();
  const fixtures: Fixture[] = [];
  let MARKET_MXN = 0;
  let seq = 0;

  const today = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);

  async function setting(key: string, value: unknown): Promise<void> {
    await h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value as never }, update: { valueJson: value as never } });
    evidence.resetCache();
    lp.resetFormulaStaleCache();
  }
  const mode = (m: 'off' | 'shadow' | 'on') => setting('price_evidence_mode', m);

  const breakTable = async () => {
    await h.prisma.$executeRawUnsafe('ALTER TABLE "PriceEvidence" RENAME TO "PriceEvidence_roto"');
    evidence.resetCache();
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
      await lp.idle();
      await repairTable();
    }
  }

  async function world(verdict: string | null) {
    seq += 1;
    const fx = await newFixture(h.prisma, `l3${seq}`);
    fixtures.push(fx);
    const p = await addProduct(h.prisma, fx, `L3 ${seq} ${randomUUID().slice(0, 6)}`, ['holofoil']);
    await h.prisma.priceReference.create({
      data: { cardId: p.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: MARKET_MXN, capturedDate: today(), refKind: 'market' },
    });
    if (verdict) await seedEvidence(p.cardProductId, verdict);
    return p;
  }
  async function seedEvidence(cardProductId: string, verdict: string) {
    await h.prisma.priceEvidence.create({
      data: {
        cardProductId, finish: 'holofoil', lowUsdCents: MID_USD, midUsdCents: MID_USD, highUsdCents: MID_USD, marketUsdCents: MARKET_USD, verdict,
        verdictSince: new Date(), capturedDate: today(), buyAnchorUsdCents: MID_USD, sellOwnAnchorUsdCents: MID_USD,
      },
    });
    evidence.resetCache();
  }
  async function ownItem(cardId: string, extra: { listPriceCents?: number; acquisitionCostCents?: number } = {}): Promise<string> {
    seq += 1;
    return (
      await h.prisma.inventoryItem.create({
        data: {
          folio: `PL3-${Date.now()}-${seq}`, cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil', ownerType: 'platform', status: 'listed',
          acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date(), ...extra,
        },
      })
    ).id;
  }

  const row = (id: string) => h.prisma.listingPrice.findUnique({ where: { inventoryItemId: id } });
  const rowPrice = async (id: string) => (await row(id))?.unitPriceCents ?? null;
  const run = async (ids: string[] | undefined, trigger: 'manual_price' | 'daily' | 'dial_change' = 'manual_price') => {
    await lp.idle();
    const r = await lp.run(trigger, ids);
    await lp.idle();
    return r;
  };
  const loadItem = async (id: string) =>
    (await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id }, include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE } })) as unknown as SaleItem;
  const dials = () => settings.getIvaDials();

  /** El `P` en vivo de la pieza (cuerpo único, sin filas). */
  const live = async (id: string) => {
    const s = (await lp.previewLive([await loadItem(id)], await dials())).get(id)!;
    return s.kind === 'priced' ? s.decision.unitPriceCents : s.kind;
  };
  /** Exhibido por `salesFor` y cobrado por `chargeDecisionsFor`. */
  const sale = async (id: string) => {
    const s = (await lp.salesFor([await loadItem(id)], await dials())).get(id)!;
    return s.kind === 'priced' ? s.decision.unitPriceCents : s.kind;
  };
  const charge = async (id: string) => {
    try {
      return (await lp.chargeDecisionsFor([await loadItem(id)], await dials()))[0].unitPriceCents;
    } catch (e) {
      return (e as { code?: string }).code ?? (e as Error).message;
    }
  };
  const listing = async (id: string) => {
    const r = await h.api<{ displayPriceCents?: number }>('GET', `/catalog/listings/${id}`);
    return r.status === 200 ? (r.body.displayPriceCents ?? null) : `HTTP ${r.status}`;
  };
  const cart = async (id: string) => {
    const r = await h.api<{ items: { inventoryItemId: string; unitPriceCents: number }[] }>('POST', '/checkout/guest/quote', { json: { inventoryItemIds: [id] } });
    return r.status === 200 ? (r.body.items.find((i) => i.inventoryItemId === id)?.unitPriceCents ?? null) : `HTTP ${r.status}`;
  };

  /** Fija la base de la fila (mismo `P` que daría la corrida con los diales de partida). */
  const rebase = (id: string) =>
    h.prisma.listingPrice.update({ where: { inventoryItemId: id }, data: { listPriceCents: BASE, unitPriceCents: P_BASE, fixedDisplayCents: null, priceBasis: 'market' } });

  /** Conservada con base 40000 y una normal (misma referencia, sin evidencia) con la misma fila. */
  async function pair() {
    const c = await world(null);
    const conserved = await ownItem(c.cardId);
    const n = await world(null);
    const normal = await ownItem(n.cardId);
    await run([conserved, normal]);
    await rebase(conserved);
    await rebase(normal);
    await seedEvidence(c.cardProductId, 'sin_verificar');
    return { conserved, normal, card: c };
  }

  const storedVersion = async () =>
    ((await h.prisma.configSetting.findUnique({ where: { key: LISTING_PRICE_FORMULA_VERSION_KEY } }))?.valueJson as { v?: string } | undefined)?.v;
  const currentVersion = async () => formulaVersionOf(await dials());
  async function pinFormula() {
    await setting(LISTING_PRICE_FORMULA_VERSION_KEY, { v: await currentVersion() });
  }
  const missingRuns = async () => h.prisma.listingPriceRun.count({ where: { trigger: 'missing_row' } });
  const ageUnreadableRuns = (minutes: number) =>
    h.prisma.listingPriceRun.updateMany({ where: { error: RUN_ERROR }, data: { startedAt: new Date(Date.now() - minutes * 60_000) } });

  beforeAll(async () => {
    h = await E2EHarness.create(withFakes(tcgcsv, ppt));
    await seedE2E(h.prisma);
    pricing = h.app.get(PricingService);
    evidence = h.app.get(PriceEvidenceService);
    lp = h.app.get(ListingPriceService);
    settings = h.app.get(SettingsService);
    await repairTable().catch(() => undefined);
    prevSettings = await h.prisma.configSetting.findMany({ where: { key: { in: TOUCHED } }, select: { key: true, valueJson: true } });
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    await setting('price_provider', 'tcgcsv_singles');
    const fx = (await pricing.fxSnapshotSafe()) ?? FX;
    MARKET_MXN = usdToMxnCents(MARKET_USD, fx.rate, fx.bufferPct);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  beforeEach(async () => {
    await lp.idle();
    await repairTable();
    await h.prisma.priceEvidence.deleteMany({});
    await h.prisma.costFloorPiece.deleteMany({});
    await h.prisma.costFloorSku.deleteMany({});
    resetEvidenceSignal();
    await h.prisma.listingPriceRun.updateMany({ where: { error: RUN_ERROR }, data: { error: null } });
    for (const [k, v] of Object.entries(DIALS)) await setting(k, v);
    await setting('cost_floor_mode', 'shadow');
    await setting('thin_market_sell_policy', 'listado');
    await mode('on');
    await pinFormula();
    await lp.idle();
  });

  afterAll(async () => {
    if (!h) return;
    await lp.idle();
    await repairTable();
    await h.prisma.priceEvidence.deleteMany({});
    await h.prisma.costFloorPiece.deleteMany({});
    await h.prisma.costFloorSku.deleteMany({});
    await h.prisma.listingPriceRun.updateMany({ where: { error: RUN_ERROR }, data: { error: null } });
    await cleanup(h.prisma, fixtures);
    await h.prisma.configSetting.deleteMany({ where: { key: { in: TOUCHED } } });
    for (const r of prevSettings) await h.prisma.configSetting.create({ data: { key: r.key, valueJson: r.valueJson as never } });
    lp.resetFormulaStaleCache();
    await h.close();
  });

  it('S1 sin cambiar diales, R2 (`saleDisplayCentsOf` sobre la fila) da el `unitPriceCents` guardado en TODA fila `priced`', async () => {
    const a = await world(null);
    const market = await ownItem(a.cardId);
    const b = await world(null);
    const manual = await ownItem(b.cardId, { listPriceCents: 33_333 });
    const c = await world(null);
    const override = await ownItem(c.cardId);
    await h.prisma.variantPriceOverride.create({ data: { cardId: c.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', sellOverrideCents: 12_345 } });
    await run(undefined, 'daily');
    const d = await dials();
    const rows = await h.prisma.listingPrice.findMany({ where: { status: 'priced' } });
    const off = rows.filter((r) => saleDisplayCentsOf({ listPriceCents: r.listPriceCents!, fixedDisplayCents: r.fixedDisplayCents }, d) !== r.unitPriceCents);
    // eslint-disable-next-line no-console
    console.log('[medida S1]', rows.length, 'filas priced;', off.length, 'distintas; bases', [...new Set(rows.map((r) => r.priceBasis))]);
    expect(off).toEqual([]);
    for (const id of [market, manual, override]) expect(rows.some((r) => r.inventoryItemId === id)).toBe(true);
  });

  it('una raw con bounty configurado NO nace con base `bounty` en la fila de venta', async () => {
    const a = await world(null);
    const id = await ownItem(a.cardId);
    await h.prisma.variantPriceOverride.create({ data: { cardId: a.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', bountyEnabled: true, bountyPriceCents: 9_000_000 } });
    await run([id]);
    expect((await row(id))?.priceBasis).toBe('market');
    expect(await h.prisma.listingPrice.count({ where: { priceBasis: 'bounty' } })).toBe(0);
  });

  // ───────────────────────────── A31…A37 fórmula ─────────────────────────────

  it.each([
    ['Comisión Stripe', 'stripe_fee_pct', 0.05, P_STRIPE_5],
    ['IVA', 'iva_pct', 8, P_IVA_8],
  ] as const)('A31 cambia %s con una conservada: `formulaTick` `ran`, versión escrita y fila = P del mismo precio base', async (_n, key, value, expected) => {
    const w = await pair();
    const before = (await row(w.conserved))!;
    await setting(key, value);
    expect((await lp.formulaTick()).status).toBe('ran');
    expect(await storedVersion()).toBe(await currentVersion());
    const after = (await row(w.conserved))!;
    expect(after.unitPriceCents).toBe(expected);
    const d = await dials();
    expect([after.ivaRatePct, after.ivaTransferPct]).toEqual([d.ivaRatePct, d.ivaTransferPct]);
    expect([after.listPriceCents, after.priceBasis, after.fixedDisplayCents, after.marketMxnCents, after.referenceMxnCents, after.referenceCapturedDate, after.variantKey]).toEqual([
      BASE, before.priceBasis, null, before.marketMxnCents, before.referenceMxnCents, before.referenceCapturedDate, before.variantKey,
    ]);
    expect(after.runId).not.toBe(before.runId);
    expect(after.computedAt.getTime()).toBeGreaterThan(before.computedAt.getTime());
    // La normal se recalculó (ya no tiene la base forzada).
    expect((await row(w.normal))!.listPriceCents).not.toBe(BASE);
  });

  it('A32 antes del tic: `salesFor`, ficha, carrito y cobro dan el P de la conservada; la normal, en vivo; nada se escribe', async () => {
    const w = await pair();
    await setting('stripe_fee_pct', 0.05);
    const before = await row(w.conserved);
    const expectedNormal = await live(w.normal);
    expect(expectedNormal).not.toBe(P_STRIPE_5);
    expect([await sale(w.conserved), await charge(w.conserved), await listing(w.conserved), await cart(w.conserved)]).toEqual([P_STRIPE_5, P_STRIPE_5, P_STRIPE_5, P_STRIPE_5]);
    expect([await sale(w.normal), await charge(w.normal), await listing(w.normal), await cart(w.normal)]).toEqual([expectedNormal, expectedNormal, expectedNormal, expectedNormal]);
    await lp.idle();
    expect(await row(w.conserved)).toEqual(before);
  });

  it('A33 «Fracción trasladada» + `dial_change`: cambia P, no la base ni la referencia', async () => {
    const w = await pair();
    const before = (await row(w.conserved))!;
    await setting('iva_transfer_pct', 50);
    expect((await run([w.conserved], 'dial_change')).status).toBe('ok');
    const after = (await row(w.conserved))!;
    expect(after.unitPriceCents).toBe(P_TRANSFER_50);
    expect([after.listPriceCents, after.referenceMxnCents, after.referenceCapturedDate, after.ivaTransferPct]).toEqual([BASE, before.referenceMxnCents, before.referenceCapturedDate, 50]);
  });

  it('A34 conservada al mínimo del freno: mismo P (también al cambiar la fórmula) y ningún `missing_row`', async () => {
    const w = await pair();
    await h.prisma.listingPrice.update({ where: { inventoryItemId: w.conserved }, data: { priceBasis: 'override', fixedDisplayCents: MIN_P, unitPriceCents: MIN_P, listPriceCents: 50_000 } });
    const t0 = await missingRuns();
    expect([await sale(w.conserved), await charge(w.conserved)]).toEqual([MIN_P, MIN_P]);
    await setting('stripe_fee_pct', 0.05);
    expect([await sale(w.conserved), await charge(w.conserved)]).toEqual([MIN_P, MIN_P]);
    expect((await lp.formulaTick()).status).toBe('ran');
    expect([await rowPrice(w.conserved), (await row(w.conserved))!.fixedDisplayCents]).toEqual([MIN_P, MIN_P]);
    expect([await sale(w.conserved), await charge(w.conserved)]).toEqual([MIN_P, MIN_P]);
    await lp.idle();
    expect(await missingRuns()).toBe(t0);
  });

  it('A35 una pieza bloqueada por otra `tx` ⇒ `partial` y la versión no se escribe', async () => {
    const w = await pair();
    await setting('stripe_fee_pct', 0.05);
    let release!: () => void;
    let locked!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const ready = new Promise<void>((r) => (locked = r));
    const holder = h.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id = ${w.conserved} FOR UPDATE`;
        locked();
        await gate;
      },
      { timeout: 60_000 },
    );
    await ready;
    try {
      expect((await lp.formulaTick()).status).toBe('partial');
      expect(await storedVersion()).not.toBe(await currentVersion());
    } finally {
      release();
      await holder;
    }
  });

  it('A36 evidencia ilegible + cambio de fórmula: el lector da R2, la corrida es `failed` y no hay versión; sin fila no se escribe', async () => {
    const w = await pair();
    const nueva = await ownItem((await world(null)).cardId);
    await setting('stripe_fee_pct', 0.05);
    const got = await broken(async () => ({
      sale: await sale(w.conserved),
      charge: await charge(w.conserved),
      listing: await listing(w.conserved),
      cart: await cart(w.conserved),
      tick: (await lp.formulaTick()).status,
    }));
    expect(got).toEqual({ sale: P_STRIPE_5, charge: P_STRIPE_5, listing: P_STRIPE_5, cart: P_STRIPE_5, tick: 'failed' });
    expect(await rowPrice(w.conserved)).toBe(P_STRIPE_5);
    expect(await row(nueva)).toBeNull();
    expect(await storedVersion()).not.toBe(await currentVersion());
    const last = await h.prisma.listingPriceRun.findFirstOrThrow({ orderBy: { startedAt: 'desc' } });
    expect([last.status, last.error]).toEqual(['failed', RUN_ERROR]);
  });

  it.each(['shadow', 'off'] as const)('A37 `%s` con fórmula vieja: todo en vivo', async (m) => {
    const w = await pair();
    await mode(m);
    await setting('stripe_fee_pct', 0.05);
    const expected = [await live(w.conserved), await live(w.normal)];
    expect(expected).not.toContain(P_STRIPE_5);
    expect([await sale(w.conserved), await sale(w.normal)]).toEqual(expected);
    expect([await charge(w.conserved), await charge(w.normal)]).toEqual(expected);
  });

  // ───────────────────────────── A38 / A39 precio retirado (R7) ─────────────────────────────

  type Kind = 'precio a mano' | 'sellOverrideCents' | 'precio bajo costo';
  const patchPrice = async (id: string, listPriceCents: number | null) => {
    const r = await h.api('PATCH', `/admin/inventory/items/${id}`, { token: admin, json: { listPriceCents } });
    expect([r.status, r.status === 200 ? null : r.body]).toEqual([200, null]);
    await lp.idle();
  };
  const putSellOverride = async (cardId: string, sellOverrideCents: number | null) => {
    const r = await h.api('PUT', `/admin/pricing/variant-controls/${cardId}/holofoil`, { token: admin, json: { sellOverrideCents } });
    expect([r.status, r.status === 200 ? null : r.body]).toEqual([200, null]);
    await lp.idle();
  };

  /** Pieza conservada (`sin_verificar`) cuyo precio vigente lo puso el dueño por la ruta real. `retire` lo quita por la misma ruta. */
  async function ownerPriced(kind: Kind) {
    const w = await world(null);
    const cost = Math.round(MARKET_MXN / 2);
    const id = await ownItem(w.cardId, kind === 'precio bajo costo' ? { acquisitionCostCents: cost } : {});
    await run([id]);
    await seedEvidence(w.cardProductId, 'sin_verificar');
    if (kind === 'precio bajo costo') await setting('cost_floor_mode', 'on');
    if (kind === 'sellOverrideCents') await putSellOverride(w.cardId, 6_100);
    else await patchPrice(id, kind === 'precio bajo costo' ? 1_000 : 6_100);
    const retire = () => (kind === 'sellOverrideCents' ? putSellOverride(w.cardId, null) : patchPrice(id, null));
    return { id, retire };
  }

  it.each(['precio a mano', 'sellOverrideCents', 'precio bajo costo'] as const)('A38 conservada: retirar %s por la ruta real ⇒ ficha, cobro y fila = precio en vivo', async (kind) => {
    const w = await ownerPriced(kind);
    if (kind === 'precio bajo costo') expect((await row(w.id))!.status).toBe('held');
    else expect([(await row(w.id))!.priceBasis, await cart(w.id)]).toEqual(['override', await rowPrice(w.id)]);
    await w.retire();
    const expected = await live(w.id);
    expect(typeof expected).toBe('number');
    expect({ sheet: await listing(w.id), cart: await cart(w.id), row: await rowPrice(w.id) }).toEqual({ sheet: expected, cart: expected, row: expected });
  });

  it.each(['precio a mano', 'sellOverrideCents'] as const)('A39 retirar %s durante la falla y reparar: vivo al instante; pasados 60 min, `missing_row` corrige la fila', async (kind) => {
    const w = await ownerPriced(kind);
    const retired = await rowPrice(w.id);
    await broken(async () => {
      await w.retire();
      expect(await rowPrice(w.id)).toBe(retired); // PE-19: retirada e ilegible ⇒ no se escribe
    });
    const expected = await live(w.id);
    expect(expected).not.toBe(retired);
    expect({ sheet: await listing(w.id), cart: await cart(w.id) }).toEqual({ sheet: expected, cart: expected });
    await lp.idle();
    expect(await rowPrice(w.id)).toBe(retired); // el freno de 60 min aún rige
    await ageUnreadableRuns(61);
    await listing(w.id);
    await lp.idle();
    expect(await rowPrice(w.id)).toBe(expected);
  });

  it.each(['off', 'shadow', 'on'] as const)('R7 en `%s`: la fila retirada (sin corrida de por medio) se precia en vivo en ficha y cobro', async (m) => {
    await mode(m);
    const w = await world(null);
    const id = await ownItem(w.cardId, { listPriceCents: 6_100 });
    await run([id]);
    const retired = await rowPrice(id);
    await h.prisma.inventoryItem.update({ where: { id }, data: { listPriceCents: null } }); // sin disparador: la corrida no llegó
    const expected = await live(id);
    expect(expected).not.toBe(retired);
    expect([await charge(id), await listing(id), await cart(id)]).toEqual([expected, expected, expected]);
    await lp.idle();
    expect(await rowPrice(id)).toBe(expected); // `missing_row`
  });

  it.each(['off', 'shadow'] as const)('R6/R7 en `%s`: lo NO retirado sigue saliendo de su fila', async (m) => {
    await mode(m);
    const mk = async (extra: { listPriceCents?: number } = {}) => {
      const w = await world(null);
      return { card: w.cardId, id: await ownItem(w.cardId, extra) };
    };
    const market = await mk();
    const manual = await mk({ listPriceCents: 33_000 });
    const override = await mk();
    await h.prisma.variantPriceOverride.create({ data: { cardId: override.card, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', sellOverrideCents: 12_000 } });
    const min = await mk();
    const ids = [market.id, manual.id, override.id, min.id];
    await run(ids);
    await rebase(market.id);
    await h.prisma.listingPrice.update({ where: { inventoryItemId: min.id }, data: { priceBasis: 'override', fixedDisplayCents: MIN_P, unitPriceCents: MIN_P, listPriceCents: 50_000 } });
    const rows = [await rowPrice(market.id), await rowPrice(manual.id), await rowPrice(override.id), await rowPrice(min.id)];
    // La referencia se mueve: quien salga en vivo daría otro número.
    await h.prisma.priceReference.updateMany({ where: { cardId: { in: [market.card, override.card, min.card] } }, data: { priceMxnCents: MARKET_MXN * 3 } });
    const t0 = await missingRuns();
    const got: unknown[] = [];
    for (const id of ids) got.push(await sale(id));
    expect(got).toEqual(rows);
    await lp.idle();
    expect(await missingRuns()).toBe(t0);
  });

  it('si la lectura que decide «retirada» falla: nunca 500 y nunca un precio exhibido distinto del cobrado (no se ofrece)', async () => {
    const w = await world(null);
    const id = await ownItem(w.cardId);
    await h.prisma.variantPriceOverride.create({ data: { cardId: w.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', sellOverrideCents: 12_000 } });
    const otra = await ownItem((await world(null)).cardId);
    await run([id, otra]);
    const ok = await rowPrice(id);
    const spy = jest.spyOn(pricing, 'getVariantOverridesBatch').mockRejectedValue(new Error('boom'));
    try {
      expect(await sale(id)).toBe('held');
      expect(await charge(id)).toBe('ITEM_UNAVAILABLE');
      expect([await listing(id), await cart(id)]).toEqual(['HTTP 404', null]); // el carrito no la incluye
      // Una fila de mercado no depende de esa lectura.
      expect(await sale(otra)).toBe(await rowPrice(otra));
    } finally {
      spy.mockRestore();
    }
    expect([await sale(id), await charge(id)]).toEqual([ok, ok]);
  });

  // ───────────────────────────── A41 apartado con freno de costo (R9) ─────────────────────────────

  const skuOfCard = (cardId: string) => costSkuKeyOf({ cardId, finish: 'holofoil', language: 'en', cardProductId: null });
  const pieceCache = (pieceId: string) => h.prisma.costFloorPiece.findUnique({ where: { pieceId } });
  const skuState = (cardId: string, status: 'blocked' | 'released', minPriceCents: number | null = null) =>
    h.prisma.costFloorSku.create({
      data: {
        skuKey: skuOfCard(cardId), status, minPriceCents, avgCostNetCents: 1_000, minCostCents: 1_000, maxCostCents: 1_000, marketPriceCents: 100, marketNetCents: 50,
        estLossPerPieceCents: 950, piecesCount: 1, blockedSince: new Date(), evaluatedAt: new Date(), lastStockAt: new Date(),
      },
    });

  /** El apartado solo (`reserveItems` en su `tx`), con `quoted` como precio de la línea. Deja todo como estaba. */
  async function reserve(id: string, quoted?: number): Promise<string> {
    const piece = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id } });
    seq += 1;
    const order = await h.prisma.order.create({
      data: {
        userId: null, fulfillmentMode: 'direct_ship', orderNumber: `PL3R-${Date.now()}-${seq}`, status: 'pending', subtotalCents: 100, processingFeeCents: 0, ivaCents: 0,
        totalCents: 100, priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP', shippingAddressSnapshot: { line1: 'x' }, guestEmail: `pl3r.${Date.now()}.${seq}@example.com`,
      },
    });
    const priced = {
      id, folio: piece.folio, language: piece.language, cardProductId: piece.cardProductId, listPriceCents: piece.listPriceCents,
      gradingCompany: piece.gradingCompany, gradeValue: piece.gradeValue,
    };
    try {
      await h.prisma.$transaction((tx) =>
        h.app.get(OrdersService).reserveItems(tx, [priced as never], null, { orderId: order.id, reservedUntil: new Date(Date.now() + 600_000) }, quoted == null ? undefined : new Map([[id, quoted]])),
      );
      return (await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id } })).status;
    } catch (e) {
      return isCostFloorHeld(e) ? 'cost_floor_held' : ((e as { code?: string }).code ?? (e as Error).message);
    } finally {
      await h.prisma.inventoryItem.update({ where: { id }, data: { status: 'listed', reservedByOrderId: null, reservedUntil: null } });
      await h.prisma.order.delete({ where: { id: order.id } });
    }
  }

  type Source = 'precio a mano' | 'sellOverrideCents';
  /**
   * Pieza con precio del dueño `po`, su fila `priced` ya escrita con el freno en `on`. `loses`: el costo sube DESPUÉS y la evaluación de piezas deja
   * la caché `held` de ese precio sin que la fila se reescriba. `retire` quita el precio SIN disparador (la corrida no llegó).
   */
  async function unrewritten(source: Source, kind: 'wins' | 'loses') {
    const po = kind === 'wins' ? MARKET_MXN * 2 : 1_000;
    const w = await world(null);
    const id = await ownItem(w.cardId, { acquisitionCostCents: 500, ...(source === 'precio a mano' ? { listPriceCents: po } : {}) });
    if (source === 'sellOverrideCents') {
      await h.prisma.variantPriceOverride.create({ data: { cardId: w.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', sellOverrideCents: po } });
    }
    await setting('cost_floor_mode', 'on');
    await run([id]);
    const first = (await row(id))!;
    expect([first.status, first.priceBasis]).toEqual(['priced', 'override']);
    if (kind === 'loses') {
      await h.prisma.inventoryItem.update({ where: { id }, data: { acquisitionCostCents: Math.round(MARKET_MXN / 2) } });
      const floor = h.app.get(CostFloorService);
      await floor.evaluatePieces(
        [{ pieceId: id, skuKey: skuOfCard(w.cardId), source: source === 'precio a mano' ? 'piece' : 'override', po: first.unitPriceCents! }],
        [id],
        await floor.config(),
      );
      expect((await pieceCache(id))?.status).toBe('held');
    }
    const retire = async () => {
      if (source === 'precio a mano') await h.prisma.inventoryItem.update({ where: { id }, data: { listPriceCents: null } });
      else await h.prisma.variantPriceOverride.deleteMany({ where: { cardId: w.cardId } });
    };
    return { id, cardId: w.cardId, po: first.unitPriceCents!, retire };
  }
  it.each(['precio a mano', 'sellOverrideCents'] as const)('A41a retirada (%s) con la caché de pieza `held` del precio viejo: la ficha la ofrece en vivo y se aparta', async (source) => {
    const w = await unrewritten(source, 'loses');
    await w.retire();
    const spy = jest.spyOn(lp, 'enqueue').mockResolvedValue(undefined); // la fila sigue sin reescribirse
    try {
      const expected = (await live(w.id)) as number;
      expect([await listing(w.id), await cart(w.id)]).toEqual([expected, expected]);
      expect(await reserve(w.id, expected)).toBe('reserved');
      expect([(await row(w.id))!.priceBasis, (await pieceCache(w.id))?.status]).toEqual(['override', 'held']);
    } finally {
      spy.mockRestore();
    }
  });

  it('A41a checkout de invitado (Stripe doble) de una retirada sin reescribir: `201` y cobra el precio en vivo exhibido', async () => {
    const w = await unrewritten('precio a mano', 'loses');
    await w.retire();
    const spy = jest.spyOn(lp, 'enqueue').mockResolvedValue(undefined);
    try {
      const expected = await live(w.id);
      const r = await h.api<{ orderId: string }>('POST', '/checkout/guest/session', {
        json: { inventoryItemIds: [w.id], email: `pl3.${Date.now()}@example.com`, shippingAddress: ADDRESS, acceptedTerms: true, locale: 'es' },
      });
      expect([r.status, r.status === 201 ? null : r.body]).toEqual([201, null]);
      const line = await h.prisma.orderItem.findFirstOrThrow({ where: { orderId: r.body.orderId } });
      expect(line.unitPriceCents).toBe(expected);
      // Sin esto la limpieza del archivo no puede borrar la pieza.
      await h.prisma.orderItem.deleteMany({ where: { orderId: r.body.orderId } });
      await h.prisma.inventoryItem.update({ where: { id: w.id }, data: { status: 'listed', reservedByOrderId: null, reservedUntil: null } });
      await h.prisma.order.delete({ where: { id: r.body.orderId } });
    } finally {
      spy.mockRestore();
    }
  });

  it.each(['precio a mano', 'sellOverrideCents'] as const)('A41b retirada (%s) en un SKU frenado ⇒ `cost_floor_held`', async (source) => {
    const w = await unrewritten(source, 'wins');
    await w.retire();
    await skuState(w.cardId, 'blocked');
    expect(await reserve(w.id)).toBe('cost_floor_held');
  });

  it('A41b retirada con el mínimo del SKU subido tras cotizar ⇒ `cost_floor_held`; cotizada en el mínimo, se aparta', async () => {
    const w = await unrewritten('precio a mano', 'wins');
    await w.retire();
    const quoted = (await live(w.id)) as number;
    await skuState(w.cardId, 'released', quoted + 1_000);
    expect(await reserve(w.id, quoted)).toBe('cost_floor_held');
    expect(await reserve(w.id, quoted + 1_000)).toBe('reserved');
  });

  it('A41 retirada: tampoco cuenta una caché de pieza `released` (rigen las guardas del SKU)', async () => {
    const w = await unrewritten('precio a mano', 'wins');
    await w.retire();
    await h.prisma.costFloorPiece.create({
      data: {
        pieceId: w.id, skuKey: skuOfCard(w.cardId), source: 'piece', ownPriceCents: w.po, avgCostNetCents: 1_000, netCents: 500, lossCents: 500, status: 'released',
        releasedPriceCents: MARKET_MXN * 9, releasedAt: new Date(), evaluatedAt: new Date(),
      },
    });
    expect(await reserve(w.id, (await live(w.id)) as number)).toBe('reserved');
  });

  it.each(['precio a mano', 'sellOverrideCents'] as const)('A41 con precio fijo vigente (%s), como hoy: el SKU frenado no le aplica y bajo costo no se aparta', async (source) => {
    const gana = await unrewritten(source, 'wins');
    await skuState(gana.cardId, 'blocked');
    expect(await reserve(gana.id, gana.po)).toBe('reserved');
    const pierde = await unrewritten(source, 'loses');
    expect(await reserve(pierde.id, pierde.po)).toBe('cost_floor_held');
  });

  it('A41 si la lectura nueva falla dentro del apartado: no se aparta (`ITEM_UNAVAILABLE`, 409), nunca 500', async () => {
    const w = await unrewritten('precio a mano', 'wins');
    await w.retire();
    const spy = jest.spyOn(pricing, 'getVariantOverridesBatch').mockRejectedValue(new Error('boom'));
    try {
      expect(await reserve(w.id)).toBe('ITEM_UNAVAILABLE');
    } finally {
      spy.mockRestore();
    }
    expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: w.id } })).status).toBe('listed');
  });

  // ───────────────────────────── A42 fila de otra llave (R1) ─────────────────────────────

  it('A42 congelada con fila de OTRA llave: la corrida escribe la llave vigente con el precio en vivo', async () => {
    const w = await pair();
    const vigente = (await row(w.conserved))!.variantKey;
    await h.prisma.listingPrice.update({ where: { inventoryItemId: w.conserved }, data: { variantKey: `${vigente}|v:vieja` } });
    const expected = await live(w.conserved);
    expect(expected).not.toBe(P_BASE);
    expect((await run([w.conserved])).status).toBe('ok');
    const after = (await row(w.conserved))!;
    expect([after.variantKey, after.unitPriceCents]).toEqual([vigente, expected]);
    expect(after.listPriceCents).not.toBe(BASE);
  });

  // ───────────────────────────── A40 falla cerrada (R8), una prueba por lectura ─────────────────────────────

  const snapshot = async () => ({
    rows: await h.prisma.listingPrice.findMany({ orderBy: { inventoryItemId: 'asc' } }),
    runs: await h.prisma.listingPriceRun.count(),
  });
  /** Ficha, carrito, cobro y sesión (HTTP) de una pieza que no se puede ofrecer. */
  async function expectNotOffered(id: string) {
    expect([await sale(id), await charge(id), await listing(id), await cart(id)]).toEqual(['held', 'ITEM_UNAVAILABLE', 'HTTP 404', null]);
    const r = await h.api('POST', '/checkout/guest/session', {
      json: { inventoryItemIds: [id], email: `pl3h.${Date.now()}@example.com`, shippingAddress: ADDRESS, acceptedTerms: true, locale: 'es' },
    });
    expect(r.status).toBe(409);
  }

  it('A40 falla la lectura de las filas conservadas (fórmula vieja): ficha 404, el carrito la omite, cobro 409, nada escrito', async () => {
    const w = await pair();
    await setting('stripe_fee_pct', 0.05);
    const before = await snapshot();
    const normal = await live(w.normal);
    const spy = jest.spyOn(lp, 'rowsFor').mockRejectedValue(new Error('boom'));
    try {
      await expectNotOffered(w.conserved);
      expect([await sale(w.normal), await charge(w.normal)]).toEqual([normal, normal]); // lo no conservado sigue en vivo
    } finally {
      spy.mockRestore();
    }
    await lp.idle();
    expect(await snapshot()).toEqual(before);
    expect(await sale(w.conserved)).toBe(P_STRIPE_5);
  });

  it('A40 falla la lectura que decide «retirada»: ficha 404, el carrito la omite, cobro 409, nada escrito', async () => {
    const w = await world(null);
    const id = await ownItem(w.cardId);
    await h.prisma.variantPriceOverride.create({ data: { cardId: w.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', sellOverrideCents: 12_000 } });
    await run([id]);
    const before = await snapshot();
    const spy = jest.spyOn(pricing, 'getVariantOverridesBatch').mockRejectedValue(new Error('boom'));
    try {
      await expectNotOffered(id);
    } finally {
      spy.mockRestore();
    }
    await lp.idle();
    expect(await snapshot()).toEqual(before);
  });

  // ───────────────────────────── A43 apartar no borra la fila (R10) ─────────────────────────────

  /** Aparta por la ruta real: `vault` = con cuenta (la pieza pasa a ser del cliente, `pending`); `ship` = invitado con envío. */
  async function hold(id: string, to: 'vault' | 'ship'): Promise<{ orderId: string; line: number }> {
    const r =
      to === 'vault'
        ? await h.api<{ orderId: string }>('POST', '/checkout/session', { token: await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password), json: { inventoryItemIds: [id] } })
        : await h.api<{ orderId: string }>('POST', '/checkout/guest/session', {
            json: { inventoryItemIds: [id], email: `pl3v.${Date.now()}@example.com`, shippingAddress: ADDRESS, acceptedTerms: true, locale: 'es' },
          });
    expect([r.status, r.status === 201 ? null : r.body]).toEqual([201, null]);
    const piece = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id } });
    expect([piece.status, piece.ownerType]).toEqual(['reserved', to === 'vault' ? 'customer' : 'platform']);
    return { orderId: r.body.orderId, line: (await h.prisma.orderItem.findFirstOrThrow({ where: { orderId: r.body.orderId } })).unitPriceCents };
  }
  async function dropOrder(id: string, orderId: string) {
    await h.prisma.orderItem.deleteMany({ where: { orderId } });
    await h.prisma.inventoryItem.update({ where: { id }, data: { status: 'listed', ownerType: 'platform', ownerUserId: null, ownershipStatus: null, reservedByOrderId: null, reservedUntil: null } });
    await h.prisma.order.delete({ where: { id: orderId } });
  }

  it.each([
    ['vault', 'daily'],
    ['vault', 'formulaTick'],
    ['ship', 'daily'],
    ['ship', 'formulaTick'],
  ] as const)('A43 conservada apartada (%s) + `%s` + soltar ⇒ ficha y cobro = P de R2; el pedido no cambia', async (to, trigger) => {
    const w = await pair();
    const id = w.conserved;
    const held = await hold(id, to);
    expect(held.line).toBe(P_BASE);
    try {
      const orderBefore = await h.prisma.order.findUniqueOrThrow({ where: { id: held.orderId }, include: { items: true } });
      const expected = trigger === 'daily' ? P_BASE : P_STRIPE_5;
      if (trigger === 'daily') {
        expect((await run(undefined, 'daily')).status).toBe('ok');
      } else {
        await setting('stripe_fee_pct', 0.05);
        expect((await lp.formulaTick()).status).toBe('ran');
        await lp.idle();
      }
      const during = await row(id);
      expect(await h.prisma.order.findUniqueOrThrow({ where: { id: held.orderId }, include: { items: true } })).toEqual(orderBefore);
      await h.app.get(OrdersService).releaseReservation(held.orderId, [id]);
      await lp.idle();
      const back = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id } });
      expect([back.status, back.ownerType]).toEqual(['listed', 'platform']);
      expect([await sale(id), await charge(id), await listing(id), await cart(id)]).toEqual([expected, expected, expected, expected]);
      // La fila estuvo ahí mientras la pieza estaba apartada, con su base: no la puso una corrida posterior al soltar.
      expect([during?.unitPriceCents, during?.listPriceCents]).toEqual([expected, BASE]);
    } finally {
      await lp.idle();
      await dropOrder(id, held.orderId);
    }
  });

  // «sola» = sin otra pieza de la tienda del SKU (nadie más pide su estado de freno en el lote).
  it.each([['vault', 'con otra del SKU'], ['vault', 'sola'], ['ship', 'con otra del SKU']] as const)('A43 R10: apartada (%s, %s) en un SKU que se frena después ⇒ su fila no se reescribe, como toda apartada', async (to, company) => {
    await setting('cost_floor_mode', 'on');
    const w = await pair();
    const id = w.conserved;
    // Otra pieza del mismo SKU, cara: la evaluación de la corrida lo MANTIENE frenado.
    if (company !== 'sola') await ownItem(w.card.cardId, { acquisitionCostCents: MARKET_MXN * 3 });
    const held = await hold(id, to);
    try {
      await skuState(w.card.cardId, 'blocked');
      const before = await row(id);
      await setting('stripe_fee_pct', 0.05);
      expect((await run(undefined, 'daily')).status).toBe('ok');
      expect((await h.prisma.costFloorSku.findFirstOrThrow()).status).toBe('blocked');
      expect(await row(id)).toEqual(before);
    } finally {
      await lp.idle();
      await dropOrder(id, held.orderId);
    }
  });

  // ───────────────────────────── A46 un cambio de precio alcanza a la apartada (R11) ─────────────────────────────

  /** Pieza cuyo precio lo fija el dueño: por variante (`sellOverrideCents`) o por producto sellado. `reprice` usa la ruta real; `P` literal antes y después. */
  async function priced(kind: 'variante' | 'sellado') {
    const w = await world(null);
    if (kind === 'variante') {
      const id = await ownItem(w.cardId);
      await putSellOverride(w.cardId, 12_000);
      await run([id]);
      return { id, before: 14_600, after: 24_300, reprice: () => putSellOverride(w.cardId, 20_000), extra: () => ownItem(w.cardId), drop: async () => undefined };
    }
    const sp = await h.prisma.sealedProduct.create({
      data: {
        setId: fixtures[fixtures.length - 1].setId, tcgplayerProductId: 800_000_000 + Math.floor(Math.random() * 99_999_999), tcgplayerGroupId: 1,
        name: `ETB L3 ${randomUUID().slice(0, 6)}`, subtype: 'etb', ownerDisplayPriceCents: 100_000,
      },
    });
    const piece = async () => {
      const id = await ownItem(w.cardId);
      await h.prisma.inventoryItem.update({ where: { id }, data: { productType: 'sealed', rawCondition: null, finish: 'normal', sealedSubtype: 'etb', sealedCondition: 'mint', sealedProductId: sp.id, sealedProductName: sp.name } });
      return id;
    };
    const id = await piece();
    await run([id]);
    return {
      id,
      before: 100_000,
      after: 150_000,
      reprice: async () => {
        const r = await h.api('PUT', `/admin/inventory/sealed-products/${sp.id}/sale-price`, { token: admin, json: { displayPriceCents: 150_000, expectedDisplayPriceCents: 100_000 } });
        expect([r.status, r.status === 200 ? null : r.body]).toEqual([200, null]);
      },
      extra: piece,
      drop: async () => {
        await h.prisma.listingPrice.deleteMany({ where: { inventoryItem: { sealedProductId: sp.id } } });
        await h.prisma.inventoryItem.deleteMany({ where: { sealedProductId: sp.id } });
        await h.prisma.sealedProduct.delete({ where: { id: sp.id } });
      },
    };
  }

  it.each([
    ['off', 'variante', 'vault'], ['on', 'variante', 'vault'], ['off', 'sellado', 'vault'], ['on', 'sellado', 'vault'],
    ['off', 'variante', 'ship'], ['on', 'variante', 'ship'], ['off', 'sellado', 'ship'], ['on', 'sellado', 'ship'],
  ] as const)('A46 `%s`, %s, apartada (%s) + `daily` + precio nuevo (solo lo encolado) + soltar ⇒ ficha y cobro = precio nuevo', async (m, kind, to) => {
    await mode(m);
    const w = await priced(kind);
    let orderId: string | undefined;
    try {
      expect([await sale(w.id), await charge(w.id)]).toEqual([w.before, w.before]);
      const held = await hold(w.id, to);
      orderId = held.orderId;
      expect(held.line).toBe(w.before);
      expect((await run(undefined, 'daily')).status).toBe('ok');
      await w.reprice();
      await lp.idle();
      const during = await rowPrice(w.id);
      await h.app.get(OrdersService).releaseReservation(held.orderId, [w.id]);
      await lp.idle();
      expect([await sale(w.id), await charge(w.id), await listing(w.id), await cart(w.id)]).toEqual([w.after, w.after, w.after, w.after]);
      expect(during).toBe(w.after);
    } finally {
      await lp.idle();
      if (orderId) await dropOrder(w.id, orderId);
      await w.drop();
    }
  });

  it.each(['variante', 'sellado'] as const)('A46 (%s) una pieza de cliente NO apartada (`in_custody` con fila) ni una apartada a bóveda SIN fila se encolan', async (kind) => {
    const w = await priced(kind);
    try {
      const custody = await w.extra();
      const noRow = await w.extra();
      await run([custody]);
      expect(await rowPrice(custody)).toBe(w.before);
      const ownerUserId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email } })).id;
      await h.prisma.inventoryItem.update({ where: { id: custody }, data: { status: 'in_custody', ownerType: 'customer', ownerUserId } });
      await h.prisma.inventoryItem.update({ where: { id: noRow }, data: { status: 'reserved', ownerType: 'customer', ownerUserId } });
      await h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: noRow } });
      const enqueue = jest.spyOn(lp, 'enqueue');
      try {
        await w.reprice();
        await lp.idle();
        const queued = enqueue.mock.calls.flatMap(([, ids]) => ids ?? []);
        expect([queued.includes(w.id), queued.includes(custody), queued.includes(noRow)]).toEqual([true, false, false]);
      } finally {
        enqueue.mockRestore();
      }
    } finally {
      await lp.idle();
      await h.prisma.listingPrice.deleteMany({ where: { inventoryItem: { ownerType: 'customer', cardId: { in: fixtures[fixtures.length - 1].cardIds } } } });
      await h.prisma.inventoryItem.deleteMany({ where: { ownerType: 'customer', cardId: { in: fixtures[fixtures.length - 1].cardIds } } });
      await w.drop();
    }
  });

  // ───────────────────────────── A44 la escritura de la conservada exige lo leído ─────────────────────────────

  /** Corre `daily` sobre la pieza y, ENTRE que el escritor lee su fila y la escribe, otro escritor (otra conexión) hace `between`. */
  async function runWithWriterInBetween(id: string, between: () => Promise<unknown>) {
    const read = lp.rowsFor.bind(lp);
    let done = false;
    const spy = jest.spyOn(lp, 'rowsFor').mockImplementation(async (ids, db) => {
      const rows = await read(ids, db);
      if (!done && db != null && rows.has(id)) {
        done = true;
        await between();
      }
      return rows;
    });
    try {
      const r = await run([id], 'daily');
      expect(done).toBe(true);
      return r;
    } finally {
      spy.mockRestore();
    }
  }

  it.each([
    ['la base', { listPriceCents: 80_000, unitPriceCents: 97_000 }],
    ['el mínimo', { fixedDisplayCents: MIN_P, unitPriceCents: MIN_P }],
  ] as const)('A44 entre leer y escribir cambia %s de la conservada ⇒ 0 filas: la fila queda como la dejó el otro escritor', async (_what, change) => {
    const w = await pair();
    await setting('stripe_fee_pct', 0.05);
    let left: unknown;
    await runWithWriterInBetween(w.conserved, async () => {
      left = await h.prisma.listingPrice.update({ where: { inventoryItemId: w.conserved }, data: change });
    });
    expect(await row(w.conserved)).toEqual(left);
  });

  // ───────────────────────────── A45 la página de la carta y el listado también fallan cerrado (R8) ─────────────────────────────

  type Detail = { listings: { displayPriceCents: number }[]; units: { inventoryItemId: string; displayPriceCents: number }[]; versions: { fromPriceCents: number }[]; pricePending: boolean };
  const page = (cardId: string) => h.api<Detail>('GET', `/catalog/cards/${cardId}`);
  const listed = async (cardId: string) => {
    const { setId } = await h.prisma.card.findUniqueOrThrow({ where: { id: cardId } });
    const r = await h.api<{ data: { card: { id: string }; displayPriceCents: number }[] }>('GET', `/catalog/cards?setId=${setId}`);
    expect(r.status).toBe(200);
    return r.body.data.filter((g) => g.card.id === cardId).map((g) => g.displayPriceCents);
  };
  /** Pieza cuya fila obliga a preguntar «¿retirada?» (override de variante, `P` de 12 000). */
  async function askingPiece() {
    const w = await world(null);
    const id = await ownItem(w.cardId);
    await h.prisma.variantPriceOverride.create({ data: { cardId: w.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', sellOverrideCents: 12_000 } });
    await run([id]);
    return { id, cardId: w.cardId };
  }
  async function withBrokenOverrides<T>(fn: () => Promise<T>): Promise<T> {
    const spy = jest.spyOn(pricing, 'getVariantOverridesBatch').mockRejectedValue(new Error('boom'));
    try {
      return await fn();
    } finally {
      spy.mockRestore();
    }
  }

  it('A45 falla la lectura de «retirada» y es la única pieza de la carta: página `200` sin ella y listado sin ella', async () => {
    const w = await askingPiece();
    expect((await page(w.cardId)).body.units.map((u) => u.inventoryItemId)).toEqual([w.id]);
    expect(await listed(w.cardId)).toHaveLength(1);
    await withBrokenOverrides(async () => {
      const r = await page(w.cardId);
      expect([r.status, r.status === 200 ? null : r.body]).toEqual([200, null]);
      expect([r.body.listings, r.body.units, r.body.versions, r.body.pricePending]).toEqual([[], [], [], false]);
      expect(await listed(w.cardId)).toEqual([]);
    });
  });

  it('A45 con otra pieza ofrecible en la carta: nada de la que no se puede comprobar en `units` ni en un «desde»', async () => {
    const w = await askingPiece();
    const other = await ownItem(w.cardId, { listPriceCents: 33_333 });
    await run([other]);
    const price = (await live(other)) as number;
    await withBrokenOverrides(async () => {
      const r = await page(w.cardId);
      expect(r.status).toBe(200);
      expect(r.body.units.map((u) => u.inventoryItemId)).toEqual([other]);
      expect([r.body.listings.map((l) => l.displayPriceCents), r.body.versions.map((v) => v.fromPriceCents), await listed(w.cardId)]).toEqual([[price], [price], [price]]);
    });
  });

  // ───────────────────────────── huecos que dejó la compuerta de seguridad (L3-S-4) ─────────────────────────────

  it('L3-S-4 fórmula vieja: una congelada a la que le pusieron precio fijo (corrida sin llegar) NO sale de su fila recalculada', async () => {
    const w = await pair();
    await h.prisma.variantPriceOverride.create({ data: { cardId: w.card.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', sellOverrideCents: 70_000 } });
    await setting('stripe_fee_pct', 0.05);
    const expected = (await live(w.conserved)) as number;
    expect(expected).not.toBe(P_STRIPE_5);
    expect([await sale(w.conserved), await charge(w.conserved), await listing(w.conserved), await cart(w.conserved)]).toEqual([expected, expected, expected, expected]);
  });

  it('L3-S-4 la conservada no pisa la fila que dejó una corrida que empezó DESPUÉS (`computedAt`)', async () => {
    const w = await pair();
    await setting('stripe_fee_pct', 0.05);
    let left: unknown;
    await runWithWriterInBetween(w.conserved, async () => {
      left = await h.prisma.listingPrice.update({ where: { inventoryItemId: w.conserved }, data: { computedAt: new Date(Date.now() + 3_600_000), unitPriceCents: 55_555 } });
    });
    expect(await row(w.conserved)).toEqual(left);
  });

  it('L3-S-4 la conservada cuenta en `pricedCount`', async () => {
    const w = await pair();
    const r = await run([w.conserved, w.normal]);
    expect([r.status, r.pricedCount, r.pendingCount]).toEqual(['ok', 2, 0]);
  });

  it('L3-S-4 el escritor lee la fila de las conservadas dentro de su `tx`', async () => {
    const w = await pair();
    const spy = jest.spyOn(lp, 'rowsFor');
    try {
      await run([w.conserved]);
      const dbs = spy.mock.calls.map(([, db]) => (db == null ? 'sin tx' : '$transaction' in db ? 'fuera de tx' : 'tx'));
      expect(dbs).toEqual(['tx']);
    } finally {
      spy.mockRestore();
    }
  });

  it('L3-S-4 el apartado lee el precio fijo por SU `tx`: ve el retiro que esa transacción acaba de hacer', async () => {
    const w = await unrewritten('sellOverrideCents', 'wins');
    await skuState(w.cardId, 'blocked');
    const piece = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: w.id } });
    const priced = { id: w.id, folio: piece.folio, language: piece.language, cardProductId: null, listPriceCents: null, gradingCompany: null, gradeValue: null };
    const undo = new Error('deshacer');
    let outcome = 'reserved';
    await expect(
      h.prisma.$transaction(async (tx) => {
        await tx.variantPriceOverride.deleteMany({ where: { cardId: w.cardId } });
        try {
          await h.app.get(CostFloorService).assertReservable(tx, [priced as never]);
        } catch (e) {
          outcome = isCostFloorHeld(e) ? 'cost_floor_held' : String(e);
        }
        throw undo; // nada de esto queda escrito
      }),
    ).rejects.toBe(undo);
    expect(outcome).toBe('cost_floor_held');
  });

  it('L3-S-4 los avisos de la falla llevan clase y código del error, nunca su mensaje', async () => {
    const boom = Object.assign(new Error('correo@cliente.example'), { code: 'P2021' });
    const warned = async (arrange: () => jest.SpyInstance, act: () => Promise<unknown>) => {
      const warn = jest.spyOn(Logger.prototype, 'warn');
      warn.mockClear();
      const spy = arrange();
      try {
        await act();
      } finally {
        spy.mockRestore();
      }
      const lines = warn.mock.calls.map(([m]) => String(m));
      expect(lines.filter((m) => m.includes('correo@cliente'))).toEqual([]);
      return lines.filter((m) => m.includes('Error P2021')).map((m) => m.split(':').slice(0, 2).join(':'));
    };
    const overrides = () => jest.spyOn(pricing, 'getVariantOverridesBatch').mockRejectedValue(boom);

    const c = await pair();
    await setting('stripe_fee_pct', 0.05);
    expect((await warned(() => jest.spyOn(lp, 'rowsFor').mockRejectedValue(boom), () => sale(c.conserved)))[0]).toContain('conservadas');
    for (const [k, v] of Object.entries(DIALS)) await setting(k, v);
    await pinFormula();

    const w = await askingPiece();
    expect((await warned(overrides, () => sale(w.id)))[0]).toContain('precio fijo');
    expect((await warned(overrides, () => page(w.cardId))).join(' | ')).toContain('pricePending');

    const r = await unrewritten('precio a mano', 'wins');
    await r.retire();
    expect((await warned(overrides, () => reserve(r.id))).join(' | ')).toContain('reserva rechazada');
  });
});
