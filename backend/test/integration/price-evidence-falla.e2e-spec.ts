/**
 * price-evidence-falla.e2e-spec.ts — 💰 §EVIDENCIA-FALLA (API_CONTRACT_EVIDENCIA_FALLA, A23…A30) contra Postgres REAL.
 * «Romper» = la tabla `PriceEvidence` ilegible (renombrada) con `price_evidence_mode=on`. TCGCSV/PPT/TCGdex simulados (0 créditos).
 */
import { randomUUID } from 'crypto';
import { Logger } from '@nestjs/common';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { PriceEvidenceService } from '../../src/modules/pricing/price-evidence.service';
import { LISTING_PRICE_FORMULA_VERSION_KEY, ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { SEALED_SALE_PRICE_INCLUDE, usdToMxnCents } from '../../src/common/money';
import { CardProductResolverService } from '../../src/modules/catalog/card-product-resolver.service';
import { resetEvidenceSignal } from '../../src/modules/pricing/price-evidence-signal';
import { evidenceEmittedUsd } from '../../src/modules/pricing/price-evidence-writer';
import { FakePpt, FakeTcgcsv, Fixture, addProduct, cleanup, newFixture, withFakes } from './helpers/price-evidence-kit';

jest.setTimeout(240_000);

const MARKET_USD = 1_395; // 279.00 MXN con FX 20
const MID_USD = 790; // 158.00 MXN con FX 20
const FX = { rate: 20, bufferPct: 0 };
const CLABE = '012345678901234567';
const AUDIT_ALARM = 'pricing.evidence_alarm';
const RUN_ERROR = 'price_evidence_unreadable';
const TOUCHED_SETTINGS = ['price_evidence_mode', 'price_provider', 'thin_market_sell_policy', 'price_evidence_max_suspects'];

describe('E2E — §EVIDENCIA-FALLA: evidencia de precio ilegible y empates', () => {
  let h: E2EHarness;
  let ingest: PriceIngestService;
  let pricing: PricingService;
  let evidence: PriceEvidenceService;
  let lp: ListingPriceService;
  let customerToken: string;
  let prevSettings: { key: string; valueJson: unknown }[] = [];
  let addressId: string;
  const tcgcsv = new FakeTcgcsv();
  const ppt = new FakePpt();
  const fixtures: Fixture[] = [];
  const warns: string[] = [];
  let FXS = FX;
  let MARKET_MXN = 0;
  let MID_MXN = 0;
  let seq = 0;

  const today = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  const daysAgo = (n: number) => new Date(today().getTime() - n * 86_400_000);

  async function setting(key: string, value: unknown): Promise<void> {
    await h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value as never }, update: { valueJson: value as never } });
    evidence.resetCache();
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

  async function quoteRow(cardId: string, cents: number, day: Date = today()) {
    const where = { cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'holofoil' as const, source: 'tcgcsv_singles' as const, capturedDate: day, cardProductId: null };
    const n = await h.prisma.priceReference.updateMany({ where, data: { priceMxnCents: cents } });
    if (n.count === 0) await h.prisma.priceReference.create({ data: { ...where, priceMxnCents: cents, refKind: 'market' } });
  }

  async function seedEvidence(cardProductId: string, verdict: string | null, extra: Record<string, unknown> = {}) {
    if (!verdict) return;
    await h.prisma.priceEvidence.create({
      data: {
        cardProductId, finish: 'holofoil', lowUsdCents: MID_USD, midUsdCents: MID_USD, highUsdCents: MID_USD, marketUsdCents: MARKET_USD, verdict,
        verdictSince: new Date(), capturedDate: today(), buyAnchorUsdCents: MID_USD, sellOwnAnchorUsdCents: MID_USD, ...extra,
      },
    });
    evidence.resetCache();
  }

  /** Carta + producto set_base + referencia de mercado (MXN) + evidencia opcional. */
  async function world(verdict: string | null, refMxn: number = MARKET_MXN, extra: Record<string, unknown> = {}) {
    seq += 1;
    const fx = await newFixture(h.prisma, `fa${seq}`);
    fixtures.push(fx);
    const p = await addProduct(h.prisma, fx, `Falla ${seq} ${randomUUID().slice(0, 6)}`, ['holofoil']);
    await quoteRow(p.cardId, refMxn);
    await seedEvidence(p.cardProductId, verdict, extra);
    const card = await h.prisma.card.findUniqueOrThrow({ where: { id: p.cardId } });
    return { fx, ...p, name: card.name };
  }

  /** Producto SEPARADO (promo) de una carta, con su referencia y evidencia: la rama `productId` del cotizador. */
  async function separate(cardId: string, verdict: string | null, extra: Record<string, unknown> = {}) {
    seq += 1;
    const productId = 63_000_000 + Math.floor(Math.random() * 900_000);
    const cp = await h.prisma.cardProduct.create({ data: { cardId, tcgplayerProductId: productId, kind: 'promo', name: `Promo ${seq}`, finishes: ['holofoil'] } });
    await h.prisma.priceReference.create({
      data: { cardId, cardProductId: cp.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: MARKET_MXN, capturedDate: today(), refKind: 'market' },
    });
    await seedEvidence(cp.id, verdict, extra);
    return { productId, cardProductId: cp.id };
  }

  async function ownItem(cardId: string, extra: { listPriceCents?: number } = {}): Promise<string> {
    seq += 1;
    return (
      await h.prisma.inventoryItem.create({
        data: {
          folio: `PEF-${Date.now()}-${seq}`, cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil', ownerType: 'platform', status: 'listed',
          acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date(), ...extra,
        },
      })
    ).id;
  }
  const row = (id: string) => h.prisma.listingPrice.findUnique({ where: { inventoryItemId: id } });
  const rowPrice = async (id: string) => (await row(id))?.unitPriceCents ?? null;
  const runFor = async (ids: string[], trigger: 'manual_price' | 'daily' = 'manual_price') => {
    await lp.idle();
    const r = await lp.run(trigger, ids);
    await lp.idle();
    const rec = await h.prisma.listingPriceRun.findUniqueOrThrow({ where: { id: r.runId } });
    return { status: rec.status, error: rec.error };
  };
  const dropRows = async (ids: string[]) => {
    await lp.idle();
    await h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: ids } } });
  };

  // ── lectores de venta ──
  const listing = async (id: string) => {
    const r = await h.api<{ displayPriceCents?: number }>('GET', `/catalog/listings/${id}`);
    return r.status === 200 ? r.body.displayPriceCents ?? null : `HTTP ${r.status}`;
  };
  const sheet = async (cardId: string, id: string) => {
    const r = await h.api<{ listings: { representativeInventoryItemId: string; displayPriceCents: number }[] }>('GET', `/catalog/cards/${cardId}`);
    return r.status === 200 ? r.body.listings.find((l) => l.representativeInventoryItemId === id)?.displayPriceCents ?? null : `HTTP ${r.status}`;
  };
  const grid = async (name: string) => {
    const r = await h.api<{ data?: unknown[]; items?: unknown[] }>('GET', `/catalog/cards?q=${encodeURIComponent(name)}&pageSize=20`);
    return r.status === 200 ? JSON.stringify(r.body.data ?? r.body.items) : `HTTP ${r.status}`;
  };
  const cart = async (id: string) => {
    const r = await h.api<{ items: { inventoryItemId: string; unitPriceCents: number }[] }>('POST', '/checkout/guest/quote', { json: { inventoryItemIds: [id] } });
    return r.status === 200 ? r.body.items.find((i) => i.inventoryItemId === id)?.unitPriceCents ?? null : `HTTP ${r.status}`;
  };

  // ── compra ──
  interface Quote {
    quote: { status: string; quotedPriceCents: number | null };
    referencePrice: { status: string; priceMxnCents?: number };
    priceBasis: string;
  }
  const buy = async (cardId: string, productId?: number) => {
    const r = await h.api<Quote>('POST', '/buylist/quote', { json: { cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil', ...(productId != null ? { productId } : {}) } });
    return r.status === 200 ? r.body.quote.quotedPriceCents : `HTTP ${r.status}`;
  };
  const buyBatch = async (items: { cardId: string; productId?: number }[]) => {
    const r = await h.api<{ results: ({ ok: boolean } & Quote)[] }>('POST', '/buylist/quote/batch', {
      json: { items: items.map((i) => ({ ...i, productType: 'raw', rawCondition: 'NM', finish: 'holofoil' })) },
    });
    return { status: r.status, results: r.body.results };
  };
  const alarms = () => h.prisma.auditLog.findMany({ where: { action: AUDIT_ALARM, entityId: { startsWith: 'unreadable:' } } });
  const signalWarns = (consumer: string) => warns.filter((w) => w.includes('evidencia ilegible') && w.includes(consumer));

  const setOverride = (cardId: string, data: { buyOverrideCents?: number; bountyEnabled?: boolean; bountyPriceCents?: number }) =>
    h.prisma.variantPriceOverride.create({ data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', ...data } });

  beforeAll(async () => {
    h = await E2EHarness.create(withFakes(tcgcsv, ppt));
    await seedE2E(h.prisma);
    await repairTable().catch(() => undefined);
    prevSettings = await h.prisma.configSetting.findMany({ where: { key: { in: TOUCHED_SETTINGS } }, select: { key: true, valueJson: true } });
    ingest = h.app.get(PriceIngestService);
    pricing = h.app.get(PricingService);
    evidence = h.app.get(PriceEvidenceService);
    lp = h.app.get(ListingPriceService);
    customerToken = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    const customer = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email } });
    addressId = (await h.prisma.address.findFirstOrThrow({ where: { userId: customer.id } })).id;
    await setting('price_provider', 'tcgcsv_singles');
    FXS = (await pricing.fxSnapshotSafe()) ?? FX;
    MARKET_MXN = usdToMxnCents(MARKET_USD, FXS.rate, FXS.bufferPct);
    MID_MXN = usdToMxnCents(MID_USD, FXS.rate, FXS.bufferPct);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation((m: unknown) => {
      warns.push(String(m));
    });
  });

  beforeEach(async () => {
    await repairTable();
    await h.prisma.priceEvidence.deleteMany({});
    await h.prisma.auditLog.deleteMany({ where: { action: AUDIT_ALARM } });
    await h.prisma.priceEvidenceBudget.deleteMany({});
    warns.length = 0;
    resetEvidenceSignal();
    await h.prisma.listingPriceRun.updateMany({ where: { error: RUN_ERROR }, data: { error: null } });
    await mode('on');
    await setting('thin_market_sell_policy', 'listado');
    await setting('price_evidence_max_suspects', 150);
    await h.app.get(ListingPriceService).idle();
  });

  afterAll(async () => {
    if (h) {
      await lp.idle();
      await repairTable();
      await h.prisma.priceEvidence.deleteMany({});
      await h.prisma.auditLog.deleteMany({ where: { action: AUDIT_ALARM } });
      // El freno de PE-19 es global (última corrida con ese error): sin esto, las demás suites no escribirían `missing_row` durante 60 min.
      await h.prisma.listingPriceRun.updateMany({ where: { error: RUN_ERROR }, data: { error: null } });
      await cleanup(h.prisma, fixtures);
      // Los ajustes son GLOBALES para las demás suites: se dejan como estaban.
      await h.prisma.configSetting.deleteMany({ where: { key: { in: TOUCHED_SETTINGS } } });
      for (const r of prevSettings) await h.prisma.configSetting.create({ data: { key: r.key, valueJson: r.valueJson as never } });
      await h.close();
    }
  });

  // ───────────────────────────── A23 compra ─────────────────────────────
  /** Cinco líneas: sin precio a mano, `productId`, con bounty 60000, a mano 55000, a mano + bounty. */
  async function buyWorlds() {
    const plain = await world('sin_respaldo');
    const sep = await separate(plain.cardId, 'sin_respaldo');
    const bounty = await world('sin_respaldo');
    await setOverride(bounty.cardId, { bountyEnabled: true, bountyPriceCents: 60_000 });
    const manual = await world('sin_respaldo');
    await setOverride(manual.cardId, { buyOverrideCents: 55_000 });
    const both = await world('sin_respaldo');
    await setOverride(both.cardId, { buyOverrideCents: 55_000, bountyEnabled: true, bountyPriceCents: 60_000 });
    const items: { cardId: string; productId?: number }[] = [
      { cardId: plain.cardId },
      { cardId: plain.cardId, productId: sep.productId },
      { cardId: bounty.cardId },
      { cardId: manual.cardId },
      { cardId: both.cardId },
    ];
    return { plain, bounty, manual, both, items };
  }
  const NO_EVIDENCE = [null, null, null, 55_000, 55_000];
  const quoteAll = async (items: { cardId: string; productId?: number }[]) => {
    const out: (number | string | null)[] = [];
    for (const i of items) out.push(await buy(i.cardId, i.productId));
    return out;
  };
  const statusesOf = (amounts: (number | null)[]) => amounts.map((c) => [true, c == null ? 'precio_pendiente' : 'cotizada', c]);

  it('A23 quote y quote/batch con la evidencia ilegible: 200; sin precio a mano `precio_pendiente` sin monto (también con bounty); a mano 55000', async () => {
    const w = await buyWorlds();
    const got = await broken(async () => ({ one: await quoteAll(w.items), batch: await buyBatch(w.items) }));
    expect(got.one).toEqual(NO_EVIDENCE);
    expect(got.batch.status).toBe(200);
    expect(got.batch.results.map((r) => [r.ok, r.quote.status, r.quote.quotedPriceCents])).toEqual(statusesOf(NO_EVIDENCE));
    expect(got.batch.results.slice(0, 3).map((r) => r.referencePrice.status)).toEqual(['pending', 'pending', 'pending']);
  });

  it('A23 con evidencia legible y sin tipo de cambio: igual (sin monto, bounty apagado; a mano 55000)', async () => {
    const w = await buyWorlds();
    const spy = jest.spyOn(pricing, 'fxSnapshotSafe').mockResolvedValue(null);
    try {
      expect(await quoteAll(w.items)).toEqual(NO_EVIDENCE);
    } finally {
      spy.mockRestore();
    }
  });

  it('A23 / §EVIDENCIA-L4 4b: una `sospechosa` sin referencia de compra y con bounty no ofrece nada (bounty en pausa)', async () => {
    const a = await world('sospechosa', MARKET_MXN, { buyAnchorUsdCents: null, sellOwnAnchorUsdCents: null });
    await setOverride(a.cardId, { bountyEnabled: true, bountyPriceCents: 60_000 });
    expect(await buy(a.cardId)).toBeNull();
  });

  it('A23 la solicitud con la evidencia ilegible: no congela el bounty, no crea PendingPriceEntry ni llama a settlePendingForVariant', async () => {
    const w = await buyWorlds();
    // Una línea pendiente exige INE (cierre Fase 0.3): el vendedor ya la tiene en archivo.
    const { id: userId } = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email }, select: { id: true } });
    const prev = await h.prisma.kycProfile.findUnique({ where: { userId }, select: { ineFrontKey: true, ineBackKey: true } });
    const keys = { ineFrontKey: `ine/${userId}/pef-front.jpg`, ineBackKey: `ine/${userId}/pef-back.jpg` };
    await h.prisma.kycProfile.upsert({ where: { userId }, create: { userId, ...keys }, update: keys });
    const settle = jest.spyOn(pricing, 'settlePendingForVariant');
    try {
      const cards = [w.manual.cardId, w.bounty.cardId, w.plain.cardId];
      const res = await broken(() =>
        h.api('POST', '/buylist/requests', {
          token: customerToken,
          json: { items: cards.map((cardId) => ({ cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil' })), clabe: CLABE, addressId },
        }),
      );
      expect([res.status, res.body.error ?? null]).toEqual([201, null]);
      const items = await h.prisma.sellRequestItem.findMany({ where: { cardId: { in: cards } } });
      expect(cards.map((c) => items.find((i) => i.cardId === c)?.quotedPriceCents ?? null)).toEqual([55_000, null, null]);
      expect(await h.prisma.pendingPriceEntry.count({ where: { cardId: { in: cards } } })).toBe(0);
      expect(settle.mock.calls.filter((c) => cards.includes((c[1] as { cardId: string }).cardId))).toHaveLength(0);
    } finally {
      settle.mockRestore();
      await h.prisma.kycProfile.update({ where: { userId }, data: { ineFrontKey: prev?.ineFrontKey ?? null, ineBackKey: prev?.ineBackKey ?? null } });
    }
  });

  // ───────────────────────────── A24 venta ─────────────────────────────
  it('A24 con fila: catálogo, ficha, listado y carrito responden 200 con el MISMO precio', async () => {
    const a = await world('sin_respaldo');
    const id = await ownItem(a.cardId);
    await runFor([id]);
    const before = { row: await rowPrice(id), listing: await listing(id), sheet: await sheet(a.cardId, id), cart: await cart(id), grid: await grid(a.name) };
    const after = await broken(async () => ({ row: await rowPrice(id), listing: await listing(id), sheet: await sheet(a.cardId, id), cart: await cart(id), grid: await grid(a.name) }));
    // eslint-disable-next-line no-console
    console.log('[medida 2.a CON fila] legible', { ...before, grid: undefined }, 'ilegible', { ...after, grid: undefined });
    expect(typeof before.listing).toBe('number');
    expect(after).toEqual(before);
    // una sola lectura de la fila: ni se reprecia ni cambia
    expect(await rowPrice(id)).toBe(before.row);
  });

  it('A24 sin fila: 200 y el precio de la referencia guardada (sin ancla de la evidencia)', async () => {
    const a = await world('sin_respaldo');
    const control = await world(null);
    const id = await ownItem(a.cardId);
    const cid = await ownItem(control.cardId);
    const read = async () => {
      const out: (number | string | null)[] = [];
      for (const f of [() => listing(id), () => sheet(a.cardId, id), () => cart(id)]) {
        await dropRows([id]);
        out.push(await f());
      }
      await dropRows([id]);
      return out;
    };
    const healthy = await read();
    const expected = await listing(cid);
    const got = await broken(read);
    // eslint-disable-next-line no-console
    console.log('[medida 2.a SIN fila] legible', healthy, 'ilegible', got, 'referencia', expected);
    expect(got[0]).toBe(expected);
    expect(got[1]).toBe(expected);
    expect(typeof got[2]).toBe('number');
  });

  it('A24 fórmula desactualizada: 200; con fila, su precio base (§EVIDENCIA-L3 R5: conservada); sin fila, en vivo con la referencia guardada', async () => {
    const a = await world('sin_respaldo');
    const id = await ownItem(a.cardId);
    await runFor([id]);
    const conserved = await rowPrice(id);
    const b = await world('sin_respaldo');
    const sinFila = await ownItem(b.cardId);
    await dropRows([sinFila]);
    const control = await world(null);
    const expected = await listing(await ownItem(control.cardId));
    expect(conserved).not.toBe(expected);
    const spy = jest.spyOn(lp, 'isFormulaStale').mockResolvedValue(true);
    try {
      const got = await broken(async () => ({
        conFila: [await listing(id), await sheet(a.cardId, id), await cart(id)],
        sinFila: [await listing(sinFila), await sheet(b.cardId, sinFila), await cart(sinFila)],
      }));
      expect(got.conFila).toEqual([conserved, conserved, conserved]);
      expect(got.sinFila).toEqual([expected, expected, expected]);
    } finally {
      spy.mockRestore();
    }
  });

  it('A24 sin fila y con caso vigente: la referencia guardada entra CON su retención; sin referencia, PRICE_PENDING (nunca 500)', async () => {
    const a = await world('sin_respaldo');
    await openCase(a.cardId, MARKET_MXN, MID_MXN, 1);
    const id = await ownItem(a.cardId);
    const control = await world(null, MID_MXN);
    const expected = await listing(await ownItem(control.cardId));
    await dropRows([id]);
    expect(await broken(() => listing(id))).toBe(expected);
    const none = await world('sin_respaldo');
    await h.prisma.priceReference.deleteMany({ where: { cardId: none.cardId } });
    const nid = await ownItem(none.cardId);
    await dropRows([nid]);
    const got = await broken(async () => [await cart(nid), await sheet(none.cardId, nid)]);
    expect(got).toEqual(['HTTP 422', null]);
  });

  // ───────────────────────────── A25 escritor ─────────────────────────────
  it('A25 (a) `findUnique` falla por error inyectado, `tx` sana: `on` ⇒ 0 (no se escribe); `off` y `shadow` ⇒ null (se escribe lo que trae)', async () => {
    for (const m of ['on', 'off', 'shadow'] as const) {
      const prisma = {
        priceEvidence: { findUnique: async () => Promise.reject(new Error('boom')) },
        configSetting: h.prisma.configSetting,
      };
      const got = await evidenceEmittedUsd({ prisma: prisma as never, settings: { getRaw: async () => m } }, randomUUID(), 'holofoil', MARKET_USD);
      expect([m, got]).toEqual([m, m === 'on' ? 0 : null]);
    }
  });

  it('A25 (b) tabla ilegible REAL (escritor dentro de una transacción): 0 referencias escritas en los tres modos', async () => {
    const out: unknown[] = [];
    for (const m of ['on', 'off', 'shadow'] as const) {
      await mode(m);
      seq += 1;
      const fx = await newFixture(h.prisma, `w${seq}`);
      fixtures.push(fx);
      const p = await addProduct(h.prisma, fx, `Escritor ${seq}`, ['holofoil']);
      tcgcsv.set(fx.groupId, [{ productId: p.productId, name: `Escritor ${seq}`, number: p.number, subs: [{ sub: 'Holofoil', market: MARKET_USD / 100, low: MARKET_USD / 100, mid: MARKET_USD / 100, high: MARKET_USD / 100 }] }]);
      const err = await broken(() => ingest.ingestSetByExternalId(fx.setExternalId, FX).then(() => 'sin error', (e: Error) => (/25P02/.test(e.message) ? 'transacción abortada (25P02)' : e.name)));
      out.push([m, err, 'referencias escritas', await h.prisma.priceReference.count({ where: { cardId: p.cardId } })]);
    }
    expect(out.map((o) => (o as unknown[])[3])).toEqual([0, 0, 0]);
  });

  // ───────────────────────────── A26 reprecio ─────────────────────────────
  async function frozenWorld() {
    const a = await world(null);
    const id = await ownItem(a.cardId);
    const coh = await world(null);
    const cohId = await ownItem(coh.cardId);
    const nueva = await world(null);
    const nuevaId = await ownItem(nueva.cardId);
    const manual = await world(null);
    const manualId = await ownItem(manual.cardId);
    await runFor([id, cohId, manualId]);
    const before = [await rowPrice(id), await rowPrice(cohId), await rowPrice(manualId)];
    await seedEvidence(a.cardProductId, 'sin_verificar');
    await quoteRow(a.cardId, MID_MXN);
    await quoteRow(coh.cardId, MID_MXN);
    await h.prisma.inventoryItem.update({ where: { id: manualId }, data: { listPriceCents: 77_700 } });
    return { id, cohId, nuevaId, manualId, ids: [id, cohId, nuevaId, manualId], before };
  }

  it('A26 ilegible: la fila sin precio a mano se conserva, lo demás se procesa, corrida `failed`; reparada, `ok`', async () => {
    const w = await frozenWorld();
    const got = await broken(async () => ({
      run: await runFor(w.ids, 'daily'),
      rows: [await rowPrice(w.id), await rowPrice(w.cohId)],
      manual: await rowPrice(w.manualId),
      nueva: await rowPrice(w.nuevaId),
    }));
    // eslint-disable-next-line no-console
    console.log('[medida A26] antes', w.before, 'ilegible', got);
    expect(got.rows).toEqual([w.before[0], w.before[1]]);
    expect(got.manual).not.toBe(w.before[2]);
    expect(got.nueva).toBeNull(); // PE-19: sin fila y sin precio fijo, sigue sin ella
    expect(got.run).toEqual({ status: 'failed', error: RUN_ERROR });
    const ok = await runFor(w.ids, 'daily');
    expect(ok.status).toBe('ok');
    expect(typeof (await rowPrice(w.nuevaId))).toBe('number'); // reparada, la escribe
    expect(await rowPrice(w.id)).toBe(w.before[0]); // `sin_verificar` sigue congelada
    expect(await rowPrice(w.cohId)).not.toBe(w.before[1]);
  });

  it.each([
    ['solo la lectura del lote (loadBatch)', () => jest.spyOn(evidence, 'infoFor').mockRejectedValueOnce(new Error('boom'))],
    ['solo frozenOwnKeys', () => jest.spyOn(evidence, 'frozenOwnKeys').mockRejectedValue(new Error('boom'))],
  ])('A26 falla %s: conserva y la corrida es `failed`', async (_n, arm) => {
    const w = await frozenWorld();
    const spy = arm();
    try {
      const run = await runFor(w.ids, 'daily');
      expect([await rowPrice(w.id), await rowPrice(w.cohId)]).toEqual([w.before[0], w.before[1]]);
      expect(run).toEqual({ status: 'failed', error: RUN_ERROR });
    } finally {
      spy.mockRestore();
    }
  });

  /** Versión de la fórmula vigente, por el tic de siempre (§EVIDENCIA-L3: una congelada ya no lo deja `partial`). */
  async function pinFormula(): Promise<void> {
    expect(['ran', 'current']).toContain((await lp.formulaTick()).status);
    lp.resetFormulaStaleCache();
  }
  const ageUnreadableRuns = (minutes: number) =>
    h.prisma.listingPriceRun.updateMany({ where: { error: RUN_ERROR }, data: { startedAt: new Date(Date.now() - minutes * 60_000) } });
  const unreadableRuns = () => h.prisma.listingPriceRun.count({ where: { error: RUN_ERROR } });

  it.each([
    ['dailyTick', async () => {
      await h.prisma.listingPriceRun.updateMany({ where: { trigger: 'daily', status: 'ok' }, data: { status: 'failed' } });
      return () => lp.dailyTick(new Date());
    }],
    ['formulaTick', async () => {
      await h.prisma.configSetting.upsert({ where: { key: LISTING_PRICE_FORMULA_VERSION_KEY }, create: { key: LISTING_PRICE_FORMULA_VERSION_KEY, valueJson: { v: 'vieja' } }, update: { valueJson: { v: 'vieja' } } });
      lp.resetFormulaStaleCache();
      return () => lp.formulaTick();
    }],
  ] as const)('A26 %s: a los 15 min no relanza; a los 60 sí', async (_name, arm) => {
    const w = await frozenWorld();
    const tick = await arm();
    await h.prisma.listingPriceRun.updateMany({ where: { error: RUN_ERROR }, data: { error: null } });
    await broken(async () => {
      await tick();
      expect(await unreadableRuns()).toBe(1);
      await ageUnreadableRuns(15);
      await tick();
      expect(await unreadableRuns()).toBe(1);
      await ageUnreadableRuns(61);
      await tick();
      expect(await unreadableRuns()).toBe(2);
    });
    expect(w.ids).toHaveLength(4);
    await h.prisma.listingPriceRun.updateMany({ where: { error: RUN_ERROR }, data: { error: null } });
    await pinFormula();
  });

  // ── A26b…A26d: qué se conserva y qué no se escribe (segunda ratificación: QA-EF1, QA-EF2/EVF-S1) ──
  async function gradedItem(cardId: string): Promise<string> {
    seq += 1;
    return (
      await h.prisma.inventoryItem.create({
        data: {
          folio: `PEF-${Date.now()}-${seq}`, cardId, productType: 'graded', gradingCompany: 'PSA', gradeValue: '10', certNumber: `PEF${Date.now()}${seq}`, finish: 'holofoil',
          ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date(),
        },
      })
    ).id;
  }
  const sellOverride = (cardId: string, sellOverrideCents: number) =>
    h.prisma.variantPriceOverride.create({ data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', sellOverrideCents } });

  /** Piezas CON fila, con override de solo bounty, solo compra, solo venta, y una `es` que comparte carta con la de venta. */
  async function overrideWorld() {
    const mk = async () => {
      const w = await world(null);
      return { ...w, id: await ownItem(w.cardId) };
    };
    const bounty = await mk();
    const compra = await mk();
    const venta = await mk();
    seq += 1;
    const esId = (
      await h.prisma.inventoryItem.create({
        data: {
          folio: `PEF-${Date.now()}-${seq}`, cardId: venta.cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil', language: 'es', ownerType: 'platform', status: 'listed',
          acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date(),
        },
      })
    ).id;
    const control = await mk();
    await sellOverride(control.cardId, 88_800);
    const ids = [bounty.id, compra.id, venta.id, esId];
    await runFor([...ids, control.id]);
    const ventaEsperada = await rowPrice(control.id);
    const before = [await rowPrice(bounty.id), await rowPrice(compra.id)];
    const esBefore = await rowPrice(esId);
    await setOverride(bounty.cardId, { bountyEnabled: true, bountyPriceCents: 60_000 });
    await setOverride(compra.cardId, { buyOverrideCents: 55_000 });
    await sellOverride(venta.cardId, 88_800);
    for (const w of [bounty, compra, venta]) await quoteRow(w.cardId, MID_MXN);
    const read = async () => ({ bountyYCompra: [await rowPrice(bounty.id), await rowPrice(compra.id)], venta: await rowPrice(venta.id), es: await rowPrice(esId) });
    return { ids, bounty, compra, venta, esId, before, esBefore, ventaEsperada, read };
  }

  it('A26b ilegible: override de solo bounty o solo compra conserva la fila; con `sellOverrideCents` se reprecia a él', async () => {
    await pinFormula();
    const w = await overrideWorld();
    expect(w.before.every((p) => typeof p === 'number')).toBe(true);
    const got = await broken(async () => ({ run: await runFor(w.ids, 'daily'), ...(await w.read()) }));
    expect(got.bountyYCompra).toEqual(w.before);
    expect(got.venta).toBe(w.ventaEsperada);
    // La `es` no hereda el override de la inglesa (D-IDS-L): sin precio fijo ⇒ conserva su fila.
    expect(got.es).toBe(w.esBefore);
    expect(got.run.status).toBe('failed');
  });

  it('A26b legible `sin_verificar`: override de solo bounty o solo compra conserva la fila; con `sellOverrideCents` se reprecia', async () => {
    const w = await overrideWorld();
    for (const x of [w.bounty, w.compra, w.venta]) await seedEvidence(x.cardProductId, 'sin_verificar');
    expect((await runFor(w.ids, 'daily')).status).toBe('ok');
    const got = await w.read();
    expect(got.bountyYCompra).toEqual(w.before);
    expect(got.venta).toBe(w.ventaEsperada);
  });

  it.each(['listado', 'alto'] as const)('A26c (%s) raw sin fila ni precio fijo en corrida ilegible: 0 filas; graded y precio fijo sí; reparada, = control', async (policy) => {
    await setting('thin_market_sell_policy', policy);
    await pinFormula();
    const raw = await world('sin_respaldo');
    const rawId = await ownItem(raw.cardId);
    const control = await world('sin_respaldo');
    const controlId = await ownItem(control.cardId);
    const manual = await world('sin_respaldo');
    const manualId = await ownItem(manual.cardId, { listPriceCents: 77_700 });
    const fixed = await world('sin_respaldo');
    const fixedId = await ownItem(fixed.cardId);
    await sellOverride(fixed.cardId, 88_800);
    const graded = await world('sin_respaldo');
    const gradedId = await gradedItem(graded.cardId);
    const ids = [rawId, manualId, fixedId, gradedId];
    await dropRows([...ids, controlId]);
    const run = await broken(() => runFor(ids));
    expect(run.status).toBe('failed');
    expect(await row(rawId)).toBeNull();
    for (const id of [manualId, fixedId, gradedId]) expect(await row(id)).not.toBeNull();
    // Sin `daily` ni tic: tienda y cobro = una pieza idéntica que nunca vio la falla.
    const got = { listing: await listing(rawId), cart: await cart(rawId) };
    expect(typeof got.listing).toBe('number');
    expect(got).toEqual({ listing: await listing(controlId), cart: await cart(controlId) });
    await lp.idle();
  });

  const missingRuns = (since: Date) => h.prisma.listingPriceRun.count({ where: { trigger: 'missing_row', startedAt: { gte: since } } });
  const dbNow = async () => (await h.prisma.$queryRaw<{ now: Date }[]>`SELECT statement_timestamp() AS now`)[0].now;
  async function visit(read: () => Promise<unknown>) {
    expect(await read()).toEqual(expect.any(Number));
    await lp.idle();
  }

  it('A26d 20 visitas a una raw sin fila ⇒ 1 corrida `missing_row`; la graded sí obtiene la suya; reparada y pasados 60 min, se escribe', async () => {
    await pinFormula();
    const raw = await world('sin_respaldo');
    const rawId = await ownItem(raw.cardId);
    const graded = await world('sin_respaldo');
    const gradedId = await gradedItem(graded.cardId);
    await dropRows([rawId, gradedId]);
    const t0 = await dbNow();
    await broken(async () => {
      for (let n = 0; n < 20; n += 1) await visit(() => (n % 2 ? cart(rawId) : listing(rawId)));
      expect(await missingRuns(t0)).toBe(1);
      // La graded no tiene referencia (la ficha no la exhibe): se le pide el precio por el mismo lector de la tienda, `salesFor`.
      const item = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: gradedId }, include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE } });
      await lp.salesFor([item], await h.app.get(SettingsService).getIvaDials());
      await lp.idle();
      expect(await row(gradedId)).not.toBeNull();
      expect(await row(rawId)).toBeNull();
    });
    await ageUnreadableRuns(61);
    await visit(() => listing(rawId));
    expect(await row(rawId)).not.toBeNull();
  });

  it('A26d si consultar el freno falla, se encola y la petición sigue', async () => {
    await pinFormula();
    const raw = await world('sin_respaldo');
    const rawId = await ownItem(raw.cardId);
    await dropRows([rawId]);
    const spy = jest.spyOn(lp as unknown as { unreadableRunRecently(): Promise<boolean> }, 'unreadableRunRecently').mockRejectedValue(new Error('boom'));
    try {
      await visit(() => listing(rawId));
      expect(spy).toHaveBeenCalled();
      expect(await row(rawId)).not.toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  // ───────────────────────────── A27 candado del set ─────────────────────────────
  const key = (cardId: string) => ({ cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'holofoil' as const });
  const sweep = (cardId: string) => (ingest as unknown as { runPriceCandado(k: ReturnType<typeof key>[]): Promise<void> }).runPriceCandado([key(cardId)]);
  const cases = (cardId: string) => h.prisma.priceReviewCase.findMany({ where: { cardId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  async function openCase(cardId: string, proposed: number, baseline: number, ageDays: number) {
    const at = new Date(daysAgo(ageDays).getTime() + 3 * 3_600_000);
    await h.prisma.priceReviewCase.create({
      data: {
        cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', axis: 'sell', proposedMxnCents: proposed, baselineMxnCents: baseline, jumpFactorMilli: 12_000,
        sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [], status: 'open', createdAt: at, chainStartedAt: at,
      },
    });
  }

  it('A27 ilegible: un salto ≥ factor abre caso y no caduca', async () => {
    const a = await world('sin_respaldo', MID_MXN);
    await quoteRow(a.cardId, Math.round(MID_MXN / 10), daysAgo(1));
    await broken(() => sweep(a.cardId));
    expect((await cases(a.cardId)).filter((c) => c.status === 'open')).toHaveLength(1);

    const b = await world('sin_respaldo', MID_MXN);
    for (let n = 1; n <= 3; n += 1) await quoteRow(b.cardId, MID_MXN, daysAgo(n));
    await openCase(b.cardId, MID_MXN, Math.round(MID_MXN / 10), 3);
    await broken(() => sweep(b.cardId));
    const cs = await cases(b.cardId);
    expect(cs.map((c) => [c.status, c.resolvedAction])).toEqual([['open', null]]);
  });

  it('A27 ilegible: un caso vigente sin salto de hoy no se cierra ni caduca', async () => {
    const a = await world('sin_respaldo', MID_MXN);
    for (let n = 1; n <= 3; n += 1) await quoteRow(a.cardId, MID_MXN, daysAgo(n));
    await openCase(a.cardId, MID_MXN, Math.round(MID_MXN / 1.87), 3);
    await broken(() => sweep(a.cardId));
    expect((await cases(a.cardId)).map((c) => [c.status, c.resolvedAction])).toEqual([['open', null]]);
  });

  // ───────────────────────────── A28 señal ─────────────────────────────
  const unreadableWarns = () => warns.filter((w) => w.includes('evidencia ilegible'));
  async function consumers() {
    const a = await world('sin_respaldo');
    const id = await ownItem(a.cardId);
    return {
      a,
      id,
      compra: async () => void (await buyBatch([{ cardId: a.cardId }])),
      venta: async () => {
        await dropRows([id]);
        await listing(id);
      },
      reprecio: async () => void (await runFor([id])),
      candado: async () => sweep(a.cardId),
    };
  }

  it.each(['compra', 'venta', 'reprecio', 'candado'] as const)('A28 el consumidor %s deja su `warn` y la alarma del día', async (name) => {
    const c = await consumers();
    await runFor([c.id]);
    resetEvidenceSignal();
    warns.length = 0;
    await h.prisma.auditLog.deleteMany({ where: { action: AUDIT_ALARM } });
    await broken(c[name]);
    expect(signalWarns(name)).toHaveLength(1);
    expect((await alarms()).map((r) => r.entityId)).toEqual([`unreadable:${new Date().toISOString().slice(0, 10)}`]);
    for (const w of unreadableWarns()) expect(w).not.toMatch(/PriceEvidence"|does not exist|\n/);
  });

  it('A28 (PE-18) el escritor deja solo `warn`, sin alarma', async () => {
    const got: string[] = [];
    const prisma = { priceEvidence: { findUnique: async () => Promise.reject(new TypeError('dato-secreto')) }, configSetting: h.prisma.configSetting };
    const call = () => evidenceEmittedUsd({ prisma: prisma as never, settings: { getRaw: async () => 'on' }, warn: (m) => got.push(m) }, randomUUID(), 'holofoil', MARKET_USD);
    for (let i = 0; i < 100; i += 1) await call();
    expect(got).toHaveLength(1);
    expect(got[0]).toContain('evidencia ilegible en escritor (TypeError)');
    expect(got[0]).not.toContain('dato-secreto');
    expect(await alarms()).toHaveLength(0);
  });

  it('A28 (PE-18) el escritor del resolver de catálogo también deja su `warn`', async () => {
    const resolver = h.app.get(CardProductResolverService) as unknown as {
      upsertVariantPrice(row: Record<string, unknown>, fx: typeof FX, db: unknown): Promise<void>;
    };
    const written: unknown[] = [];
    const db = {
      $executeRaw: async () => 0,
      $queryRaw: async () => [],
      priceReference: { findUnique: async () => null, findFirst: async () => null, create: async (a: unknown) => written.push(a), upsert: async (a: unknown) => written.push(a) },
      priceEvidence: { findUnique: async () => Promise.reject(new TypeError('x')) },
      configSetting: h.prisma.configSetting,
    };
    await resolver.upsertVariantPrice({ cardId: randomUUID(), cardProductId: randomUUID(), finish: 'holofoil', marketUsdCents: MARKET_USD }, FX, db);
    expect(signalWarns('escritor')).toHaveLength(1);
    expect(written).toHaveLength(0);
  });

  it('A28 100 peticiones ⇒ 1 `warn` por consumidor y 1 fila; pasados 10 min avisa otra vez, sin segunda fila', async () => {
    const c = await consumers();
    warns.length = 0;
    await broken(async () => {
      for (let i = 0; i < 100; i += 1) await c.compra();
      for (let i = 0; i < 100; i += 1) await c.venta();
    });
    expect([signalWarns('compra').length, signalWarns('venta').length]).toEqual([1, 1]);
    expect(await alarms()).toHaveLength(1);
    const t = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(t + 11 * 60_000);
    try {
      await broken(c.compra);
    } finally {
      clock.mockRestore();
    }
    expect(signalWarns('compra')).toHaveLength(2);
    expect(await alarms()).toHaveLength(1);
  });

  it('PE-23 `off`/`shadow` con la evidencia ilegible: todo como hoy y sin señal', async () => {
    const a = await world('sin_respaldo');
    const id = await ownItem(a.cardId);
    for (const m of ['off', 'shadow'] as const) {
      await mode(m);
      await dropRows([id]);
      const before = [await buy(a.cardId), await listing(id)];
      await dropRows([id]);
      warns.length = 0;
      const got = await broken(async () => {
        const out = [await buy(a.cardId), await listing(id)];
        const run = await runFor([id]);
        await sweep(a.cardId);
        return { out, run };
      });
      expect([m, got.out]).toEqual([m, before]);
      expect(got.run.status).toBe('ok');
      expect(warns.filter((w) => w.includes('evidencia ilegible'))).toHaveLength(0);
      expect(await alarms()).toHaveLength(0);
    }
  });

  // ───────────────────────────── A29 desempate (PE-22) ─────────────────────────────
  type Row = { verdict: string; buy: number | null; sellA: number | null; mid: number | null; market: number };
  const base: Row = { verdict: 'sin_respaldo', buy: 500, sellA: 500, mid: 500, market: 1000 };
  const r = (o: Partial<Row>): Row => ({ ...base, ...o });
  /** [nombre, filas del par, índice de la que manda, frozen, propia congelada]. Cada caso lo decide UN criterio y el siguiente diría lo contrario. */
  const CASES: [string, Row[], number, boolean, boolean][] = [
    ['(1) ancla de compra null primero', [r({ buy: 100, verdict: 'sospechosa' }), r({ buy: null, sellA: 900 })], 1, true, false],
    ['(1) ancla de compra menor', [r({ buy: 400, verdict: 'sospechosa' }), r({ buy: 300 })], 1, true, false],
    ['(2) sospechosa > sin_verificar', [r({ verdict: 'sin_verificar', sellA: 100 }), r({ verdict: 'sospechosa' })], 1, true, true],
    ['(2) sin_verificar > sin_respaldo', [r({ sellA: 100 }), r({ verdict: 'sin_verificar' })], 1, false, true],
    ['(3) ancla de venta null primero', [r({ sellA: 100, mid: 100 }), r({ sellA: null })], 1, false, true],
    ['(3) ancla de venta menor', [r({ sellA: 400, mid: 100 }), r({ sellA: 300 })], 1, false, false],
    ['(4) mid null primero', [r({ mid: 100, market: 100 }), r({ mid: null })], 1, false, false],
    ['(4) mid menor', [r({ mid: 400, market: 100 }), r({ mid: 300 })], 1, false, false],
    ['(5) market menor', [r({ market: 900 }), r({ market: 800 })], 1, false, false],
    ['empate total', [r({}), r({})], 0, false, false],
    ['null en los tres anclajes', [r({ buy: null, sellA: null, mid: null, market: 900 }), r({ buy: null, sellA: null, mid: null, market: 800 })], 1, false, true],
    ['alguna `sin_verificar` congela la propia aunque no mande', [r({ buy: 300 }), r({ verdict: 'sin_verificar', buy: 900 })], 0, false, true],
    ['alguna sin ancla de venta congela la propia aunque no mande', [r({ buy: 300 }), r({ buy: 900, sellA: null })], 0, false, true],
    ['frozen de la que NO manda', [r({ buy: 300 }), r({ verdict: 'sospechosa', buy: 900 })], 0, true, false],
  ];

  it('A29 inserción permutada, tandas 1, 2, 499, 500, 501, en frío y con caché ⇒ mismo resultado', async () => {
    const run = async (reversed: boolean) => {
      seq += 1;
      const fx = await newFixture(h.prisma, `t${seq}`);
      fixtures.push(fx);
      const N = 501;
      const ids = Array.from({ length: N }, () => randomUUID());
      await h.prisma.card.createMany({
        data: ids.map((id, i) => ({ id, externalId: `pef-${id}`, setId: fx.setId, name: `T${i}`, number: String(i), rarity: 'Rare', rarityCanonical: 'Rare', imageSmallUrl: 'https://images.pokemontcg.io/pe/1.png', availableFinishes: ['holofoil'] })),
      });
      fx.cardIds.push(...ids);
      const products: { id: string; cardId: string; tcgplayerProductId: number; kind: 'set_base' | 'other'; name: string; finishes: ['holofoil'] }[] = [];
      const evs: Record<string, unknown>[] = [];
      // Sin sorteo (dos corridas chocaban a veces): se sigue por encima de lo que YA haya en el bloque de A29 (otra corrida o restos de una anterior).
      const top = await h.prisma.cardProduct.aggregate({ where: { tcgplayerProductId: { gte: 64_000_000, lt: 66_000_000 } }, _max: { tcgplayerProductId: true } });
      const bulk = (top._max.tcgplayerProductId ?? 64_000_000) + 1;
      ids.forEach((cardId, i) => {
        const [, rows] = CASES[i % CASES.length];
        const order = reversed ? rows.map((_x, j) => rows.length - 1 - j) : rows.map((_x, j) => j);
        order.forEach((j, k) => {
          const pid = randomUUID();
          const x = rows[j];
          products.push({ id: pid, cardId, tcgplayerProductId: bulk + i * 4 + k, kind: k === 0 ? 'set_base' : 'other', name: `T${i}-${k}`, finishes: ['holofoil'] });
          evs.push({ cardProductId: pid, finish: 'holofoil', verdict: x.verdict, buyAnchorUsdCents: x.buy, sellOwnAnchorUsdCents: x.sellA, midUsdCents: x.mid, marketUsdCents: x.market, verdictSince: new Date(), capturedDate: today() });
        });
      });
      await h.prisma.cardProduct.createMany({ data: products });
      await h.prisma.priceEvidence.createMany({ data: evs as never });
      return ids;
    };
    const check = (ids: string[], info: Map<string, { verdict: string; buyAnchorUsdCents: number | null; sellOwnAnchorUsdCents: number | null; midUsdCents: number | null; marketUsdCents: number; frozen: boolean }>, frozenKeys: Set<string>, label: string) => {
      const bad: string[] = [];
      ids.forEach((id, i) => {
        const [name, rows, w, frozen, own] = CASES[i % CASES.length];
        const got = info.get(`${id}|holofoil`);
        const x = rows[w];
        const want = [x.verdict, x.buy, x.sellA, x.mid, x.market, frozen, own];
        const have = got ? [got.verdict, got.buyAnchorUsdCents, got.sellOwnAnchorUsdCents, got.midUsdCents, got.marketUsdCents, got.frozen, frozenKeys.has(`${id}|holofoil`)] : [];
        if (JSON.stringify(want) !== JSON.stringify(have)) bad.push(name);
      });
      expect([label, [...new Set(bad)].sort()]).toEqual([label, []]);
    };
    for (const reversed of [false, true]) {
      const ids = await run(reversed);
      const pairs = ids.map((cardId) => ({ cardId, finish: 'holofoil' as const }));
      for (const size of [1, 2, 499, 500, 501]) {
        evidence.resetCache();
        const slice = pairs.slice(0, size === 1 || size === 2 ? CASES.length : size);
        for (const temp of ['frío', 'caché']) {
          const info = new Map<string, never>();
          const frozen = new Set<string>();
          for (let i = 0; i < slice.length; i += size) {
            const part = slice.slice(i, i + size);
            for (const [k, v] of await evidence.infoFor(part)) info.set(k, v as never);
            for (const k of await evidence.frozenOwnKeys(part)) frozen.add(k);
          }
          check(slice.map((p) => p.cardId), info, frozen, `${reversed ? 'invertida' : 'directa'} tanda ${size} ${temp}`);
        }
      }
    }
  });

  // ───────────────────────────── A30 caché ─────────────────────────────
  it('A30 antes de 30 s no relee; después sí', async () => {
    const a = await world('sin_respaldo');
    const t0 = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(t0);
    try {
      evidence.resetCache();
      expect((await evidence.infoForVariant(a.cardId, 'holofoil'))?.buyAnchorUsdCents).toBe(MID_USD);
      await h.prisma.priceEvidence.updateMany({ where: { cardProductId: a.cardProductId }, data: { buyAnchorUsdCents: 1 } });
      clock.mockReturnValue(t0 + 29_000);
      expect((await evidence.infoForVariant(a.cardId, 'holofoil'))?.buyAnchorUsdCents).toBe(MID_USD);
      clock.mockReturnValue(t0 + 31_000);
      expect((await evidence.infoForVariant(a.cardId, 'holofoil'))?.buyAnchorUsdCents).toBe(1);
    } finally {
      clock.mockRestore();
    }
  });
});
