/**
 * piso-costo-rendimiento.e2e-spec.ts — §PISO-COSTO PC-37 (I5, rendimiento) contra la app REAL y Postgres real, con un fixture de 10 000 piezas.
 *
 *  - listado `GET /admin/cost-floor/skus` en `shadow` y en `on`: p95 < 800 ms (N=40 llamadas por modo, y N=40 con la caché de `shadow` vaciada en CADA llamada = el peor caso).
 *  - `GET /admin/cost-floor/count` (super_admin): p95 < 150 ms; mismos números que `totals` del listado (shadow, on, off).
 *  - `shadow` agrega por `skuKey` en SQL: paridad con el recorrido viejo (`salesFor` + `ownerEntriesOf` pieza por pieza) sobre las 10 000 piezas.
 *  - caché 60 s por (modo, hash de diales): 1 cálculo en N=20 llamadas; otro dial ⇒ recalcula en el acto; vencida + cálculo roto ⇒ el último resultado, sin 500.
 * Los tiempos se IMPRIMEN (`[PC-37] …`) para el informe: la afirmación es el umbral del contrato, no el número.
 */
import { createWshWorld, WshWorld } from './helpers/wishlist-db';
import { SEALED_SALE_PRICE_INCLUDE } from '../../src/common/money';
import { ListingPriceService, ownerEntriesOf } from '../../src/modules/pricing/listing-price.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { CostFloorService } from '../../src/modules/pricing/cost-floor.service';
import { CostFloorAdminService } from '../../src/modules/pricing/cost-floor-admin.service';
import { ownerPieceVerdict } from '../../src/modules/pricing/cost-floor';
import { costSkuKeyOf } from '../../src/modules/inventory/cost-capture';
import type { SaleItem } from '../../src/modules/pricing/sale-decision.service';

const NEUTRAL = { iva_pct: 16, iva_transfer_pct: 100, stripe_fee_pct: 0.036, stripe_fee_fixed_cents: 300 };
const CARDS = 1000; // 1000 SKU × 10 piezas = 10 000 piezas
const PER_SKU = 10;
const HIGH_COST_SKUS = 600; // C ≥ umbral; el resto queda bajo el umbral (no se evalúa)
const OVERRIDE_CARDS = 50; // variantes con `sellOverrideCents` (precio del dueño de la variante)

let w: WshWorld;
let admin: CostFloorAdminService;
let floor: CostFloorService;
let lp: ListingPriceService;
let cardIds: string[] = [];
let prefix = '';
const mode = (m: 'off' | 'shadow' | 'on') => w.setDial('cost_floor_mode', m);
const get = (url: string, token = w.adminToken) => w.h.api('GET', url, { token });
const cacheOf = () => (admin as unknown as { shadowCache: Map<string, { at: number; value: unknown[] }> }).shadowCache;
/** Llamadas por medición de p95. Con 40 el p95 es la 38.ª muestra: descarta las 2 más lentas y ve 3 lentas. Con menos de 20 el «p95» sería el máximo. */
const N_P95 = 40;
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.ceil(0.95 * xs.length) - 1];
const fmt = (xs: number[]) => `N=${xs.length} p50=${[...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)].toFixed(0)}ms p95=${p95(xs).toFixed(0)}ms max=${Math.max(...xs).toFixed(0)}ms`;

async function timed(fn: () => Promise<{ status: number; body?: any }>, n: number, beforeEach?: () => void): Promise<{ ms: number[]; last: any }> {
  const ms: number[] = [];
  let last: any;
  for (let i = 0; i < n; i++) {
    beforeEach?.();
    const t = process.hrtime.bigint();
    const r = await fn();
    ms.push(Number(process.hrtime.bigint() - t) / 1e6);
    expect(r.status).toBe(200);
    last = r.body;
  }
  return { ms, last };
}

beforeAll(async () => {
  w = await createWshWorld();
  for (const [k, v] of Object.entries(NEUTRAL)) await w.setDial(k, v);
  await w.setDial('cost_floor_min_cost_cents', 5000);
  admin = w.h.app.get(CostFloorAdminService);
  floor = w.h.app.get(CostFloorService);
  lp = w.h.app.get(ListingPriceService);
  const prisma = w.h.prisma;
  prefix = `PCP-${w.run}`;
  // Estado propio: la lista del freno es global; esta suite parte de cero y lo deja en cero.
  await prisma.costFloorPiece.deleteMany({});
  await prisma.costFloorSku.deleteMany({});
  await prisma.card.createMany({
    data: Array.from({ length: CARDS }, (_, i) => ({
      externalId: `${prefix}-${i}`,
      setId: w.setId,
      name: `Carta Rendimiento ${w.run} ${i}`,
      number: `P${String(i).padStart(4, '0')}`,
      rarity: 'Common',
      rarityCanonical: 'Common',
      availableFinishes: ['normal'] as never,
    })),
  });
  cardIds = (await prisma.card.findMany({ where: { externalId: { startsWith: `${prefix}-` } }, orderBy: { externalId: 'asc' }, select: { id: true, externalId: true } }))
    .sort((a, b) => Number(a.externalId.split('-').pop()) - Number(b.externalId.split('-').pop()))
    .map((c) => c.id);
  expect(cardIds).toHaveLength(CARDS);
  const items: any[] = [];
  for (let i = 0; i < CARDS; i++) {
    const high = i < HIGH_COST_SKUS;
    for (let j = 0; j < PER_SKU; j++) {
      // j 0-3: precio propio BAJO (frena); j 4-5: precio propio alto (no frena); j 6: español (otra versión; sin override de variante); j 7: reservada (no cuenta);
      // j 8: enviada (no es existencia); j 9: sin precio propio (rige el override de la variante, si lo hay).
      items.push({
        folio: `${prefix}-${i}-${j}`,
        cardId: cardIds[i],
        productType: 'raw',
        rawCondition: 'NM',
        finish: 'normal',
        ownerType: 'platform',
        status: j === 7 ? 'reserved' : j === 8 ? 'shipped' : j % 2 === 0 ? 'listed' : 'in_stock',
        language: j === 6 ? 'es' : 'en',
        acquisitionType: 'compra',
        acquisitionCostCents: high ? 300000 + j * 100 : 1000,
        acquisitionCostIvaCents: high ? 40000 : 0,
        listPriceCents: j <= 3 ? 100000 + j * 1000 : j <= 5 ? 5_000_000 : null,
      });
    }
  }
  for (let i = 0; i < items.length; i += 2500) await prisma.inventoryItem.createMany({ data: items.slice(i, i + 2500) });
  await prisma.variantPriceOverride.createMany({ data: cardIds.slice(0, OVERRIDE_CARDS).map((cardId) => ({ cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', sellOverrideCents: 90000 })) });
}, 300_000);

afterAll(async () => {
  const prisma = w.h.prisma;
  await prisma.costFloorPiece.deleteMany({});
  await prisma.costFloorSku.deleteMany({});
  await prisma.variantPriceOverride.deleteMany({ where: { cardId: { in: cardIds } } });
  await prisma.inventoryItem.deleteMany({ where: { folio: { startsWith: `${prefix}-` } } });
  await prisma.card.deleteMany({ where: { id: { in: cardIds } } });
  await w.setDial('cost_floor_mode', 'shadow');
  await w?.close();
}, 300_000);

/** El recorrido VIEJO de `shadow` (pieza por pieza, `decide` por lote): el oráculo de la agregación SQL. Se corre UNA vez (N=1) y se mide. */
async function oracleHeld() {
  const prisma = w.h.prisma;
  const cfg = await floor.config();
  const dials = await w.h.app.get(SettingsService).getIvaDials();
  const ids = new Set<string>();
  const out: { pieceId: string; skuKey: string; source: string; po: number; c: number; loss: number }[] = [];
  const statsBySku = new Map<string, any>();
  let cursor: string | undefined;
  const t0 = process.hrtime.bigint();
  for (;;) {
    const pieces = (await prisma.inventoryItem.findMany({
      where: { folio: { startsWith: `${prefix}-` }, ownerType: 'platform', productType: 'raw', status: { in: ['in_stock', 'listed'] } },
      include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
      orderBy: { id: 'asc' },
      take: 500,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    })) as unknown as SaleItem[];
    if (pieces.length === 0) break;
    cursor = pieces[pieces.length - 1].id;
    const keys = [...new Set(pieces.map((p) => costSkuKeyOf(p)).filter((k) => !statsBySku.has(k)))];
    for (let i = 0; i < keys.length; i += 50) for (const [k, v] of await floor.statsFor(keys.slice(i, i + 50))) statsBySku.set(k, v);
    const sales = await lp.salesFor(pieces, dials);
    for (const e of ownerEntriesOf(pieces, sales)) {
      const v = ownerPieceVerdict(e.po, statsBySku.get(e.skuKey)?.avgCostNetCents, cfg);
      if (v == null || !v.held) continue;
      ids.add(e.pieceId);
      out.push({ pieceId: e.pieceId, skuKey: e.skuKey, source: e.source, po: e.po, c: v.costCents, loss: v.lossCents });
    }
    if (pieces.length < 500) break;
  }
  return { out, ms: Number(process.hrtime.bigint() - t0) / 1e6 };
}

describe('PC-37 — agregación SQL de shadow = el recorrido pieza por pieza (paridad, 10 000 piezas)', () => {
  it('mismas piezas, fuente, Po, C y pérdida que `salesFor`+`ownerEntriesOf` (N=1 corrida de cada una; los tiempos se imprimen)', async () => {
    await mode('shadow');
    const old = await oracleHeld();
    cacheOf().clear();
    const cfg = await floor.config();
    const t = process.hrtime.bigint();
    const fresh = (await (admin as any).computeShadowOwnerPieces(cfg, await (admin as any).settings.getIvaDials())) as any[];
    const sqlMs = Number(process.hrtime.bigint() - t) / 1e6;
    const mine = fresh.filter((e) => cardIds.some((c) => e.skuKey.startsWith(`${c}|`)));
    // eslint-disable-next-line no-console
    console.log(`[PC-37] shadow: recorrido viejo (JS, por pieza) ${old.ms.toFixed(0)} ms vs agregación SQL ${sqlMs.toFixed(0)} ms; piezas frenadas ${mine.length}`);
    const key = (x: { pieceId: string; source: string }) => `${x.pieceId}|${x.source}`;
    const a = old.out.map((o) => `${key(o)}|${o.po}|${o.c}|${o.loss}|${o.skuKey}`).sort();
    const b = mine.map((o) => `${key(o)}|${o.ownPriceCents}|${o.avgCostNetCents}|${o.lossCents}|${o.skuKey}`).sort();
    expect(b.length).toBeGreaterThan(2000); // 600 SKU × (4 de precio propio + 1 del override en 50 SKU…): el fixture sí frena miles
    expect(b).toEqual(a);
    expect(new Set(mine.map((x) => x.source))).toEqual(new Set(['piece', 'override']));
    // El español (j=6), la reservada (j=7) y la enviada (j=8) NO están entre las frenadas por override/precio propio de la variante.
    const bad = await w.h.prisma.inventoryItem.count({ where: { id: { in: mine.map((x) => x.pieceId) }, OR: [{ status: { notIn: ['in_stock', 'listed'] } }, { language: 'es', listPriceCents: null }] } });
    expect(bad).toBe(0);
  }, 300_000);
});

describe('PC-37 — listado y /count: p95 con 10 000 piezas', () => {
  it('la estadística: con N=40 el p95 descarta 2 muestras lentas y ve 3', () => {
    const conLentas = (k: number) => Array.from({ length: N_P95 }, (_, i) => (i < k ? 999 : 1));
    expect(p95(conLentas(2))).toBe(1);
    expect(p95(conLentas(3))).toBe(999);
  });

  it('shadow: listado p95 < 800 ms (N=40) y peor caso con la caché vaciada en cada llamada p95 < 800 ms (N=40); count p95 < 150 ms (N=40 y N=40 en frío)', async () => {
    await mode('shadow');
    cacheOf().clear();
    const warm = await timed(() => get('/admin/cost-floor/skus?status=all&kind=all&page=1'), N_P95);
    // eslint-disable-next-line no-console
    console.log(`[PC-37] shadow listado (1.ª llamada en frío incluida): ${fmt(warm.ms)}; frío=${warm.ms[0].toFixed(0)}ms; items=${warm.last.items.length} total=${warm.last.total}`);
    expect(warm.last.mode).toBe('shadow');
    expect(warm.last.total).toBeGreaterThan(2000);
    expect(p95(warm.ms)).toBeLessThan(800);
    const cold = await timed(() => get('/admin/cost-floor/skus?status=all&kind=all&page=3'), N_P95, () => cacheOf().clear());
    // eslint-disable-next-line no-console
    console.log(`[PC-37] shadow listado, caché vaciada en CADA llamada (peor caso): ${fmt(cold.ms)}`);
    expect(p95(cold.ms)).toBeLessThan(800);
    cacheOf().clear();
    const cnt = await timed(() => get('/admin/cost-floor/count'), N_P95);
    // eslint-disable-next-line no-console
    console.log(`[PC-37] shadow /count (1.ª en frío incluida): ${fmt(cnt.ms)}; frío=${cnt.ms[0].toFixed(0)}ms`);
    expect(p95(cnt.ms)).toBeLessThan(150);
    const cntCold = await timed(() => get('/admin/cost-floor/count'), N_P95, () => cacheOf().clear());
    // eslint-disable-next-line no-console
    console.log(`[PC-37] shadow /count con caché vaciada en CADA llamada (peor caso): ${fmt(cntCold.ms)}`);
    expect(p95(cntCold.ms)).toBeLessThan(150);
    expect(Object.keys(cnt.last).sort()).toEqual(['blocked', 'blockedPieces', 'mode', 'released', 'releasedPieces']);
  }, 300_000);

  it('on: listado p95 < 800 ms (N=40) y count p95 < 150 ms (N=40) con 200 SKU y miles de piezas frenadas en filas', async () => {
    const prisma = w.h.prisma;
    await mode('shadow');
    cacheOf().clear();
    const cfg = await floor.config();
    const held = ((await (admin as any).computeShadowOwnerPieces(cfg, await (admin as any).settings.getIvaDials())) as any[]).filter((e) => cardIds.some((c) => e.skuKey.startsWith(`${c}|`)));
    const now = new Date();
    await prisma.costFloorPiece.createMany({
      data: held.map((e) => ({ pieceId: e.pieceId, skuKey: e.skuKey, source: e.source, ownPriceCents: e.ownPriceCents, avgCostNetCents: e.avgCostNetCents, netCents: e.netCents, lossCents: e.lossCents, status: 'held' as const, evaluatedAt: now })),
    });
    await prisma.costFloorSku.createMany({
      data: cardIds.slice(100, 300).map((cardId, i) => ({
        skuKey: costSkuKeyOf({ cardId, finish: 'normal', language: 'en', cardProductId: null }),
        status: i % 5 === 0 ? ('released' as const) : ('blocked' as const),
        ...(i % 5 === 0 ? { minPriceCents: 200000, releasedAt: now } : {}),
        avgCostNetCents: 260000,
        minCostCents: 260000,
        maxCostCents: 260000,
        marketPriceCents: 100000,
        marketNetCents: 90000,
        estLossPerPieceCents: 170000 - i,
        piecesCount: 7,
        blockedSince: now,
        evaluatedAt: now,
        lastStockAt: now,
      })),
    });
    await mode('on');
    const lst = await timed(() => get('/admin/cost-floor/skus?status=all&kind=all&page=1'), N_P95);
    // eslint-disable-next-line no-console
    console.log(`[PC-37] on listado: ${fmt(lst.ms)}; filas piezas=${held.length}, SKU=200; total=${lst.last.total}`);
    expect(lst.last.mode).toBe('on');
    expect(lst.last.totals).toMatchObject({ blocked: 160, released: 40, blockedPieces: held.length, releasedPieces: 0 });
    expect(p95(lst.ms)).toBeLessThan(800);
    const cnt = await timed(() => get('/admin/cost-floor/count'), N_P95);
    // eslint-disable-next-line no-console
    console.log(`[PC-37] on /count: ${fmt(cnt.ms)}`);
    expect(p95(cnt.ms)).toBeLessThan(150);
    expect(cnt.last).toEqual({ mode: 'on', blocked: 160, released: 40, blockedPieces: held.length, releasedPieces: 0 });
  }, 300_000);
});

describe('PC-37 — /count: mismos números que `totals` del listado y solo super_admin', () => {
  it('shadow, on y off ⇒ 0 diferencias (N=3 modos); operador ⇒ 403; sin sesión ⇒ 401', async () => {
    for (const m of ['shadow', 'on', 'off'] as const) {
      await mode(m);
      const c = (await get('/admin/cost-floor/count')).body;
      const t = (await get('/admin/cost-floor/skus?status=all&kind=all&page=1')).body.totals;
      expect(c.mode).toBe(m);
      expect({ blocked: c.blocked, released: c.released, blockedPieces: c.blockedPieces, releasedPieces: c.releasedPieces }).toEqual({ blocked: t.blocked, released: t.released, blockedPieces: t.blockedPieces, releasedPieces: t.releasedPieces });
      if (m === 'off') expect(c.blockedPieces + c.releasedPieces).toBe(0);
    }
    expect((await get('/admin/cost-floor/count', w.operatorToken)).status).toBe(403);
    expect((await w.h.api('GET', '/admin/cost-floor/count', {})).status).toBe(401);
  }, 120_000);
});

describe('PC-37 — caché de shadow: 60 s por (modo, hash de diales)', () => {
  it('N=20 llamadas ⇒ 1 solo cálculo (y las simultáneas se juntan en uno)', async () => {
    await mode('shadow');
    cacheOf().clear();
    const spy = jest.spyOn(admin as any, 'computeShadowOwnerPieces');
    try {
      for (let i = 0; i < 20; i++) expect((await get('/admin/cost-floor/count')).status).toBe(200);
      expect(spy).toHaveBeenCalledTimes(1);
      cacheOf().clear();
      spy.mockClear();
      const rs = await Promise.all(Array.from({ length: 6 }, () => get('/admin/cost-floor/count')));
      expect(rs.every((r) => r.status === 200)).toBe(true);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  }, 120_000);

  it('cambiar un dial invalida en el acto (N=2 diales): el conteo cambia sin esperar 60 s', async () => {
    await mode('shadow');
    cacheOf().clear();
    const before = (await get('/admin/cost-floor/count')).body;
    expect(before.blockedPieces).toBeGreaterThan(2000);
    await w.setDial('cost_floor_min_cost_cents', 99_999_999); // ningún SKU alcanza el umbral
    const a = (await get('/admin/cost-floor/count')).body;
    expect(a.blockedPieces).toBe(0);
    await w.setDial('cost_floor_min_cost_cents', 5000);
    const b = (await get('/admin/cost-floor/count')).body;
    expect(b.blockedPieces).toBe(before.blockedPieces);
    await w.setDial('stripe_fee_fixed_cents', 99_000); // `N(P)` se hunde ⇒ más piezas bajo costo, calculado con otro dial
    const c = (await get('/admin/cost-floor/count')).body;
    expect(c.blockedPieces).toBeGreaterThanOrEqual(before.blockedPieces);
    await w.setDial('stripe_fee_fixed_cents', NEUTRAL.stripe_fee_fixed_cents);
    expect((await get('/admin/cost-floor/count')).body.blockedPieces).toBe(before.blockedPieces);
    expect(cacheOf().size).toBe(1); // lo calculado con diales viejos se purga
  }, 120_000);

  it('vencida y con el cálculo roto ⇒ devuelve el último resultado, sin 500 (N=10); y con la caché vigente la paridad con y sin caché es 0 diferencias', async () => {
    await mode('shadow');
    cacheOf().clear();
    const ref = (await get('/admin/cost-floor/skus?status=all&kind=all&page=1')).body;
    for (const e of cacheOf().values()) e.at = Date.now() - 61_000; // vencida
    const spy = jest.spyOn(admin as any, 'computeShadowOwnerPieces').mockRejectedValue(new Error('boom'));
    try {
      for (let i = 0; i < 10; i++) {
        const r = await get('/admin/cost-floor/skus?status=all&kind=all&page=1');
        expect(r.status).toBe(200);
        expect(r.body.totals).toEqual(ref.totals);
        expect(r.body.items.map((x: any) => `${x.kind}:${x.id}`)).toEqual(ref.items.map((x: any) => `${x.kind}:${x.id}`));
        for (const e of cacheOf().values()) e.at = Date.now() - 61_000; // sigue vencida
      }
      expect(spy.mock.calls.length).toBeGreaterThanOrEqual(10);
    } finally {
      spy.mockRestore();
    }
    // Paridad con y sin caché: recalcular desde cero da lo mismo que lo cacheado.
    const cached = (await get('/admin/cost-floor/skus?status=all&kind=all&page=2')).body;
    cacheOf().clear();
    const fresh = (await get('/admin/cost-floor/skus?status=all&kind=all&page=2')).body;
    expect(fresh.items.map((x: any) => `${x.kind}:${x.id}`)).toEqual(cached.items.map((x: any) => `${x.kind}:${x.id}`));
    expect(fresh.totals).toEqual(cached.totals);
  }, 120_000);

  it('vencida SIN resultado previo y con el cálculo roto ⇒ el error sube (no se inventa un conteo)', async () => {
    await mode('shadow');
    cacheOf().clear();
    const spy = jest.spyOn(admin as any, 'computeShadowOwnerPieces').mockRejectedValue(new Error('boom'));
    try {
      expect((await get('/admin/cost-floor/count')).status).toBeGreaterThanOrEqual(500);
    } finally {
      spy.mockRestore();
    }
    cacheOf().clear();
    expect((await get('/admin/cost-floor/count')).status).toBe(200);
  }, 60_000);
});
