/**
 * piso-costo-f0-motor.e2e-spec.ts — §PISO-COSTO F0 «un solo motor de precios» (API_CONTRACT_MOTOR_PRECIO §F0) contra la app REAL y Postgres real.
 *
 *  MP-1 binder = catálogo = carrito (centavos) en ≥ 20 cartas (acabados, rarezas, override de variante y precio a mano de la pieza); caso f:
 *       mercado $100 ⇒ el binder muestra el precio FINAL con IVA y comisión (no $100).
 *  MP-2 cola de publicación del admin y lista de deseos = catálogo en las mismas ≥ 20 cartas, también con fila STALE (cambio de `iva_pct`).
 *  MP-4 regresión: los precios del catálogo/carrito siguen siendo la fórmula de siempre (`saleDisplayCentsOf(decideSalePrice(...))`), N ≥ 200 SKU.
 *  MP-5 `pending` / sin mercado en el binder ⇒ `null`, nunca 0.
 * (MP-3, el censo estático, es unitario: `test/pricing.single-engine-census.spec.ts`.)
 * Alcance honesto: el binder solo ofrece la versión por defecto (inglés, sin liga: `defaultVersionWhere`), así que español/liga no entran en la comparación.
 */
import { createWshWorld, WshCard, WshWorld } from './helpers/wishlist-db';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { InventoryService } from '../../src/modules/inventory/inventory.service';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { WishlistMarketService } from '../../src/modules/wishlist/wishlist-market.service';
import { saleDisplayCentsOf } from '../../src/common/money';
import { Finish } from '@prisma/client';

let w: WshWorld;
let cust: { id: string; token: string };
const RARITIES = ['Common', 'Uncommon', 'Rare', 'Rare Holo'];

interface Row {
  card: WshCard;
  finish: Finish;
  itemId: string;
  marketCents: number | null;
  manualCents: number | null;
}
const rows: Row[] = [];

beforeAll(async () => {
  w = await createWshWorld();
  cust = await w.customer();
  // 24 cartas × 2 acabados = 48 SKU. Mezcla: rarezas, mercado, override de variante (cada 7.ª) y precio a mano de la pieza (cada 11.ª).
  let n = 0;
  for (let i = 0; i < 24; i++) {
    const card = await w.card({ rarity: RARITIES[i % RARITIES.length] });
    for (const finish of ['normal', 'reverse_holo'] as const) {
      n += 1;
      const marketCents = 15000 + n * 3700;
      await w.market(card.id, finish, marketCents);
      let manualCents: number | null = null;
      if (n % 11 === 0) manualCents = 22000 + n * 100;
      if (n % 7 === 0) {
        await w.h.prisma.variantPriceOverride.create({
          data: { cardId: card.id, productType: 'raw', gradeKey: 'raw:NM', finish, sellOverrideCents: 30000 + n * 50 },
        });
      }
      const itemId = await w.piece(card.id, { finish, listCents: manualCents, acquisitionCostCents: 1000 });
      rows.push({ card, finish, itemId, marketCents, manualCents });
    }
  }
  // La carta «binder»: una pieza del CLIENTE en bóveda para que el set aparezca en su binder; todas las demás le faltan.
  const mine = await w.card();
  await w.piece(mine.id, {
    ownerType: 'customer', ownerUserId: cust.id, ownershipStatus: 'settled', status: 'in_custody', acquisitionCostCents: null,
  } as never);
  await w.h.app.get(ListingPriceService).run('manual_price', rows.map((r) => r.itemId));
});
afterAll(async () => {
  await w?.close();
});

const binderBuyables = async (): Promise<Map<string, { inventoryItemId: string; salePriceCents: number } | null>> => {
  const r = await w.h.api('GET', `/vault/master-sets/${w.setId}`, { token: cust.token });
  expect(r.status).toBe(200);
  const out = new Map<string, { inventoryItemId: string; salePriceCents: number } | null>();
  for (const cell of r.body.cells) for (const v of cell.variants) if (v.covered === false || 'buyable' in v) out.set(`${cell.cardId}|${v.finish}`, v.buyable ?? null);
  return out;
};
/** Mueve `iva_pct` por escritura directa (sin recálculo: las filas quedan STALE) y suelta la bandera en memoria de la fórmula (TTL 60 s), como la ruta real del dial. */
const staleDial = async (pct: number) => {
  await w.setDial('iva_pct', pct);
  w.h.app.get(ListingPriceService).resetFormulaStaleCache();
};
const catalogPrice = async (id: string) => (await w.h.api('GET', `/catalog/listings/${id}`)).body.displayPriceCents as number | undefined;
const cartPrice = async (id: string) => {
  const q = await w.h.api('POST', '/checkout/quote', { token: cust.token, json: { inventoryItemIds: [id] } });
  expect(q.status).toBe(200);
  return q.body.items[0].unitPriceCents as number;
};

describe('MP-1 — binder = catálogo = carrito (centavos)', () => {
  it('48 SKU (24 cartas × 2 acabados, con override de variante y precio a mano): 0 discrepancias', async () => {
    const binder = await binderBuyables();
    let diffs = 0;
    const detail: string[] = [];
    for (const r of rows) {
      const b = binder.get(`${r.card.id}|${r.finish}`);
      const cat = await catalogPrice(r.itemId);
      const cart = await cartPrice(r.itemId);
      if (!(b?.salePriceCents === cat && cat === cart && cat != null && cat > 0)) {
        diffs++;
        detail.push(`${r.card.id.slice(0, 6)}|${r.finish}: binder=${b?.salePriceCents} catálogo=${cat} carrito=${cart}`);
      }
    }
    // eslint-disable-next-line no-console
    console.log(`[MP-1] N=${rows.length} SKU · ${diffs} discrepancias binder/catálogo/carrito`);
    expect(detail).toEqual([]);
    expect(rows.length).toBeGreaterThanOrEqual(20);
  });

  it('caso f: mercado $100 ⇒ el binder muestra el precio FINAL con IVA y comisión, NO $100', async () => {
    const c = await w.card({ rarity: 'Common' });
    await w.market(c.id, 'normal', 10000);
    const id = await w.piece(c.id, { listCents: null, acquisitionCostCents: 500 });
    await w.h.app.get(ListingPriceService).run('manual_price', [id]);
    const cat = await catalogPrice(id);
    const b = (await binderBuyables()).get(`${c.id}|normal`);
    expect(b?.salePriceCents).toBe(cat);
    expect(b!.salePriceCents).toBeGreaterThan(10000); // sin IVA ni comisión era (a lo sumo) la curva sobre $100
    // la cifra es la derivación completa: P = saleDisplayCentsOf(L) con los diales vivos, no L.
    const dials = await w.h.app.get(SettingsService).getIvaDials();
    const L = (await w.h.prisma.listingPrice.findUniqueOrThrow({ where: { inventoryItemId: id } })).listPriceCents!;
    expect(b!.salePriceCents).toBe(saleDisplayCentsOf({ listPriceCents: L, fixedDisplayCents: null }, dials));
    expect(b!.salePriceCents).not.toBe(L);
  });

  it('con la fila STALE (cambio de `iva_pct`) binder, catálogo y carrito siguen iguales entre sí y reflejan el IVA nuevo', async () => {
    const before = await catalogPrice(rows[0].itemId);
    await staleDial(8);
    try {
      const sample = rows.slice(0, 12);
      const binder = await binderBuyables();
      const diffs: string[] = [];
      for (const r of sample) {
        const b = binder.get(`${r.card.id}|${r.finish}`)?.salePriceCents;
        const cat = await catalogPrice(r.itemId);
        const cart = await cartPrice(r.itemId);
        if (!(b === cat && cat === cart)) diffs.push(`${r.itemId}: ${b}/${cat}/${cart}`);
      }
      expect(diffs).toEqual([]);
      expect(await catalogPrice(rows[0].itemId)).not.toBe(before); // sí cambió con el dial: la prueba no es vacía
    } finally {
      await staleDial(16);
    }
  });
});

describe('MP-2 — admin (cola de publicación) y lista de deseos = catálogo', () => {
  /**
   * La cola `pending-publish` solo lista lo que NO tiene precio (`missing: []` ⇒ no entra, se auto-publica), así que el precio de una pieza
   * con precio se observa por la MISMA derivación que decide si se publica: `pendingPublishStateOf` sobre `loadPublishPricingCtx`
   * (los dos privados de `InventoryService`; ⛔ no se duplica su cálculo aquí). Piezas `in_stock`, mismas cartas/acabados/mercado que las listadas.
   */
  it('derivación de publicación del admin: `resolvedDisplayPriceCents` = precio del catálogo de la misma variante (24 SKU; también con fila stale) y la verdad de la cola coincide', async () => {
    const sample = rows.filter((r) => r.manualCents == null).slice(0, 24);
    expect(sample.length).toBeGreaterThanOrEqual(20);
    const queued = new Map<string, string>();
    for (const r of sample) queued.set(r.itemId, await w.piece(r.card.id, { finish: r.finish, status: 'in_stock', listCents: null, acquisitionCostCents: 900 }));
    // dos SKU SIN precio (sin mercado; premium en el piso): pending en el catálogo Y en la cola, `null` en la derivación, nunca 0.
    const noMarket = await w.card({ rarity: 'Common' });
    const noMarketId = await w.piece(noMarket.id, { status: 'in_stock', listCents: null, acquisitionCostCents: 900 });
    const svc = w.h.app.get(InventoryService) as unknown as {
      loadPublishPricingCtx(items: unknown[]): Promise<unknown>;
      pendingPublishStateOf(item: unknown, ctx: unknown): { resolvedDisplayPriceCents: number | null; missing: string[]; priceBasis: string | null };
    };
    const check = async (label: string) => {
      const items = await w.h.prisma.inventoryItem.findMany({ where: { id: { in: [...queued.values(), noMarketId] } }, include: { card: true, sealedProduct: true } });
      const ctx = await svc.loadPublishPricingCtx(items);
      const stateOf = new Map(items.map((i) => [i.id, svc.pendingPublishStateOf(i, ctx)]));
      const diffs: string[] = [];
      let compared = 0;
      for (const [listedId, queuedId] of queued) {
        compared++;
        const cat = await catalogPrice(listedId);
        const st = stateOf.get(queuedId)!;
        if (st.resolvedDisplayPriceCents !== cat || st.missing.length !== 0) diffs.push(`${queuedId}: admin=${st.resolvedDisplayPriceCents} catálogo=${cat} missing=${st.missing}`);
      }
      // eslint-disable-next-line no-console
      console.log(`[MP-2 admin/${label}] N=${compared}/${sample.length} SKU comparados · ${diffs.length} discrepancias`);
      expect(compared).toBe(sample.length); // ⛔ una comparación vacía no es una prueba
      expect(diffs).toEqual([]);
      const none = stateOf.get(noMarketId)!;
      expect({ price: none.resolvedDisplayPriceCents, missing: none.missing, basis: none.priceBasis }).toEqual({ price: null, missing: ['price'], basis: 'pending' });
    };
    await check('fila vigente');
    await staleDial(8);
    try {
      await check('fila stale (iva_pct 16→8)');
    } finally {
      await staleDial(16);
    }
    // y la cola HTTP: la pieza sin precio SÍ aparece (missing price); las 24 con precio NO.
    const q = await w.h.api('GET', `/admin/inventory/pending-publish?setId=${w.setId}&pageSize=100`, { token: w.adminToken });
    expect(q.status).toBe(200);
    const inQueue = new Set(q.body.data.map((r: any) => r.inventoryItemId));
    expect(inQueue.has(noMarketId)).toBe(true);
    for (const queuedId of queued.values()) expect(inQueue.has(queuedId)).toBe(false);
  });

  it('lista de deseos (`normalPriceOf`, previewLive) = catálogo en 24 SKU, también con fila stale', async () => {
    const market = w.h.app.get(WishlistMarketService);
    const sample = rows.filter((r) => r.manualCents == null);
    const run = async (label: string) => {
      const dials = await w.h.app.get(SettingsService).getIvaDials();
      const cards = await w.h.prisma.card.findMany({ where: { id: { in: sample.map((r) => r.card.id) } }, include: { set: true } });
      const byId = new Map(cards.map((c) => [c.id, c]));
      const out = await market.normalPriceOf(sample.map((r) => ({ cardId: r.card.id, finish: r.finish, card: byId.get(r.card.id)! })), new Map(), dials);
      const diffs: string[] = [];
      for (const r of sample) {
        const wish = out.get(`${r.card.id}|${r.finish}`)?.displayCents;
        const cat = await catalogPrice(r.itemId);
        if (wish !== cat) diffs.push(`${r.card.id.slice(0, 6)}|${r.finish}: deseos=${wish} catálogo=${cat}`);
      }
      // eslint-disable-next-line no-console
      console.log(`[MP-2 deseos/${label}] N=${sample.length} SKU · ${diffs.length} discrepancias`);
      expect(diffs).toEqual([]);
      expect(sample.length).toBeGreaterThanOrEqual(20);
    };
    await run('fila vigente');
    await staleDial(8);
    try {
      await run('fila stale (iva_pct 16→8)');
    } finally {
      await staleDial(16);
    }
  });
});

describe('MP-4 — regresión: los precios públicos son la fórmula de siempre (N ≥ 200 SKU)', () => {
  it('250 SKU: `salesFor` (catálogo/carrito) = `saleDisplayCentsOf(decideSalePrice(...))` calculado aparte, 0 diferencias', async () => {
    const pricing = w.h.app.get(PricingService);
    const lp = w.h.app.get(ListingPriceService);
    const dials = await w.h.app.get(SettingsService).getIvaDials();
    const curve = await pricing.loadPricingCurve();
    const policy = await pricing.loadSalePremiumFloorPolicy();
    const set = await w.h.prisma.cardSet.create({ data: { externalId: `mp4-${w.run}`, name: `MP4 ${w.run}`, ptcgoCode: `M${w.run.slice(0, 3).toUpperCase()}` } });
    const made: { id: string; market: number; rarity: string }[] = [];
    for (let i = 0; i < 250; i++) {
      const rarity = RARITIES[i % RARITIES.length];
      const card = await w.h.prisma.card.create({
        data: { externalId: `mp4-${w.run}-${i}`, setId: set.id, name: `MP4 ${i}`, number: String(i + 1), rarity, rarityCanonical: rarity, availableFinishes: ['normal'] },
      });
      const market = 3000 + ((i * 7919) % 400000);
      await w.market(card.id, 'normal', market);
      const id = await w.piece(card.id, { listCents: null, acquisitionCostCents: 100 });
      made.push({ id, market, rarity });
    }
    await lp.run('manual_price', made.map((m) => m.id));
    const items = await w.h.prisma.inventoryItem.findMany({ where: { id: { in: made.map((m) => m.id) } }, include: { card: { include: { set: true } }, sealedProduct: true } });
    const sales = await lp.salesFor(items as never, dials);
    let diffs = 0;
    let priced = 0;
    for (const m of made) {
      const old = pricing.decideSalePrice({ referenceMxnCents: m.market, rarityCanonical: m.rarity, controls: null, curve, premiumFloorPolicy: policy });
      const expected = old.priceCents == null ? null : saleDisplayCentsOf({ listPriceCents: old.priceCents, fixedDisplayCents: null }, dials);
      const s = sales.get(m.id);
      const got = s?.kind === 'priced' ? s.decision.unitPriceCents : null;
      if (got !== expected) diffs++;
      if (got != null) priced++;
    }
    // eslint-disable-next-line no-console
    console.log(`[MP-4] N=${made.length} SKU (${priced} con precio) · ${diffs} diferencias vs la fórmula de siempre`);
    expect(priced).toBeGreaterThanOrEqual(200);
    expect(diffs).toBe(0);
  });
});

describe('MP-5 — `pending` / sin mercado en el binder ⇒ `null`, nunca 0', () => {
  it('pieza listada sin referencia de mercado ⇒ buyable null; con mercado, su precio; jamás 0', async () => {
    const noMarket = await w.card({ rarity: 'Common' });
    await w.piece(noMarket.id, { listCents: null, acquisitionCostCents: 500 });
    const withMarket = await w.card({ rarity: 'Common' });
    await w.market(withMarket.id, 'normal', 20000);
    const okId = await w.piece(withMarket.id, { listCents: null, acquisitionCostCents: 500 });
    await w.h.app.get(ListingPriceService).run('manual_price', [okId]);
    const binder = await binderBuyables();
    expect(binder.get(`${noMarket.id}|normal`)).toBeNull();
    const ok = binder.get(`${withMarket.id}|normal`);
    expect(ok?.salePriceCents).toBeGreaterThan(0);
    for (const v of binder.values()) expect(v === null || v.salePriceCents > 0).toBe(true);
  });
});
