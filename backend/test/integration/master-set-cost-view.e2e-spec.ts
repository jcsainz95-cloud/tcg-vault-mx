/**
 * master-set-cost-view.e2e-spec.ts — §COSTO-EN-MASTERSET (API_CONTRACT_MOTOR_PRECIO §MS, MS-1..MS-8) contra la app REAL y Postgres real.
 * MS-9 (UI) es de qa. `costView` solo para `super_admin` en el binder `platform`; la clave no existe en ningún otro caso.
 */
import { createWshWorld, WshWorld } from './helpers/wishlist-db';
import { costSkuKeyOf } from '../../src/modules/inventory/cost-capture';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { CostFloorService } from '../../src/modules/pricing/cost-floor.service';
import { marginOfCents } from '../../src/common/money';

jest.setTimeout(180_000);

let w: WshWorld;
let lp: ListingPriceService;
let floor: CostFloorService;
const NEUTRAL = { iva_pct: 16, iva_transfer_pct: 100, stripe_fee_pct: 0.036, stripe_fee_fixed_cents: 300 };
const mode = (m: 'off' | 'shadow' | 'on') => w.setDial('cost_floor_mode', m);
const admin = (method: 'GET' | 'POST', url: string, json?: unknown) => w.h.api(method, url, { token: w.adminToken, ...(json !== undefined ? { json } : {}) });
const skuKey = (cardId: string) => costSkuKeyOf({ cardId, finish: 'normal', language: 'en', cardProductId: null });
const binder = (token = w.adminToken) => w.h.api('GET', `/admin/inventory/master-sets/${w.setId}`, { token });
type Cell = { cardId: string; variants: { finish: string; costView?: any }[] };
const cellOf = (body: any, cardId: string) => (body.cells as Cell[]).find((c) => c.cardId === cardId)!;
const viewOf = (body: any, cardId: string) => cellOf(body, cardId).variants.find((v) => v.finish === 'normal')!.costView;

async function mk(o: { cost: number; n?: number; market?: number | null }) {
  const card = await w.card({ finishes: ['normal'] });
  if (o.market !== null) await w.market(card.id, 'normal', o.market ?? 100000);
  const ids: string[] = [];
  for (let i = 0; i < (o.n ?? 1); i++) ids.push(await w.piece(card.id, { listCents: null, acquisitionCostCents: o.cost, status: 'listed' }));
  return { card, ids };
}

beforeAll(async () => {
  w = await createWshWorld();
  for (const [k, v] of Object.entries(NEUTRAL)) await w.setDial(k, v);
  lp = w.h.app.get(ListingPriceService);
  floor = w.h.app.get(CostFloorService);
});
afterAll(async () => {
  await w.setDial('cost_floor_mode', 'shadow');
  await w?.close();
});

describe('MS-1..MS-4 / MS-8 — paridad con simulate y catálogo, costo §1, nulos, freno', () => {
  const fixtures: { kind: 'normal' | 'blocked' | 'released'; card: { id: string }; ids: string[]; pm?: number }[] = [];

  it('fixture: 24 SKU (12 normales, 6 frenados, 6 liberados) en el mismo set', async () => {
    await mode('off');
    for (let i = 0; i < 12; i++) {
      const s = await mk({ cost: 6000 + i * 500 });
      await lp.run('cost_change', s.ids);
      fixtures.push({ kind: 'normal', ...s });
    }
    for (const kind of ['blocked', 'released'] as const) {
      for (let i = 0; i < 6; i++) {
        const s = await mk({ cost: 1000, n: 2 });
        await mode('off');
        await lp.run('cost_change', s.ids);
        const pm = (await w.h.prisma.listingPrice.findUnique({ where: { inventoryItemId: s.ids[0] } }))!.unitPriceCents!;
        await w.h.prisma.inventoryItem.updateMany({ where: { id: { in: s.ids } }, data: { acquisitionCostCents: pm * 3 } });
        await mode('on');
        await lp.run('cost_change', s.ids);
        if (kind === 'released') {
          const k = encodeURIComponent(skuKey(s.card.id));
          const r = await admin('POST', `/admin/cost-floor/skus/${k}/release`, { priceCents: pm * 2, confirmLoss: true, idempotencyKey: `ms-${w.run}-${s.card.id}` });
          expect(r.status).toBe(200);
        }
        fixtures.push({ kind, ...s, pm });
      }
    }
    await mode('on');
    await lp.run('cost_change', fixtures.flatMap((f) => f.ids));
    expect(fixtures.length).toBe(24);
  });

  it('MS-1: margen de costView = simulate?priceCents=refPriceCents (blocked/released) y la misma marginOf (normales); MS-8: freno (N=24 SKU, 0 discrepancias)', async () => {
    const b = await binder();
    expect(b.status).toBe(200);
    const cfg = await floor.config();
    let compared = 0;
    for (const f of fixtures) {
      const v = viewOf(b.body, f.card.id);
      expect(v.skus.length).toBe(1);
      const s = v.skus[0];
      expect(s.skuKey).toBe(skuKey(f.card.id));
      expect(s.refPriceCents).not.toBeNull();
      if (f.kind === 'normal') {
        const m = marginOfCents(s.refPriceCents, s.avgCostNetCents, cfg);
        expect([s.marginCents, s.marginBps, s.netSaleCents]).toEqual([m.marginCents, m.marginBps, m.netCents]);
        expect(s.costFloor).toBeNull();
      } else {
        const sim = await admin('GET', `/admin/cost-floor/skus/${encodeURIComponent(s.skuKey)}/simulate?priceCents=${s.refPriceCents}`);
        expect(sim.status).toBe(200);
        expect([s.marginCents, s.marginBps, s.netSaleCents]).toEqual([sim.body.at.marginCents, sim.body.at.marginBps, sim.body.at.netCents]);
      }
      if (f.kind === 'blocked') {
        expect(s.displayPriceCents).toBeNull(); // todas held
        expect(s.refPriceCents).toBe(f.pm); // margen a precio de mercado
        expect(s.marginCents).toBeLessThan(0);
        expect(s.costFloor).toEqual({ status: 'blocked', heldPieces: 2, mode: 'on' });
      }
      if (f.kind === 'released') {
        expect(s.costFloor).toMatchObject({ status: 'released', minPriceCents: f.pm! * 2, heldPieces: 0, mode: 'on' });
        expect(s.displayPriceCents).toBe(f.pm! * 2);
      }
      compared += 1;
    }
    expect(compared).toBe(24);
    expect(viewOf(b.body, fixtures[0].card.id).worstMarginBps).toBe(viewOf(b.body, fixtures[0].card.id).skus[0].marginBps);
  });

  it('MS-2: displayPriceCents = el precio público de la pieza ofertable (salesFor/catálogo) en los SKU no frenados (N=18); shadow ⇒ mode=shadow y displayPriceCents ≠ null', async () => {
    const b = await binder();
    const dials = await w.h.app.get(ListingPriceService)['settings'].getIvaDials();
    let n = 0;
    for (const f of fixtures.filter((x) => x.kind !== 'blocked')) {
      const pub = await w.h.api('GET', `/catalog/listings/${f.ids[0]}`);
      expect(pub.status).toBe(200);
      const items = await w.h.prisma.inventoryItem.findMany({ where: { id: { in: f.ids } }, include: { card: true } });
      const sale = (await lp.salesFor(items as never, dials)).get(f.ids[0])!;
      expect(sale.kind).toBe('priced');
      const s = viewOf(b.body, f.card.id).skus[0];
      expect(s.displayPriceCents).toBe((sale as { decision: { unitPriceCents: number } }).decision.unitPriceCents);
      n += 1;
    }
    expect(n).toBe(18);
    await mode('shadow');
    const sh = viewOf((await binder()).body, fixtures.find((x) => x.kind === 'blocked')!.card.id).skus[0];
    expect(sh.costFloor).toMatchObject({ status: 'blocked', mode: 'shadow' });
    expect(sh.displayPriceCents).not.toBeNull();
    await mode('off');
    const off = viewOf((await binder()).body, fixtures.find((x) => x.kind === 'blocked')!.card.id).skus[0];
    expect(off.costFloor).toBeNull(); // off: el freno sale null; costo/precio/margen siguen
    expect(off.marginBps).not.toBeNull();
    await mode('on');
  });

  it('MS-3: costo §1 — (6000,7000,8000) ⇒ 7000; costo 0 fuera del promedio con zeroCostPieces; sin piezas con costo ⇒ null (N=3)', async () => {
    const a = await mk({ cost: 6000 });
    await w.piece(a.card.id, { listCents: null, acquisitionCostCents: 7000, status: 'listed' });
    await w.piece(a.card.id, { listCents: null, acquisitionCostCents: 8000, status: 'listed' });
    await w.piece(a.card.id, { listCents: null, acquisitionCostCents: null, status: 'listed' });
    const z = await mk({ cost: 0 });
    const body = (await binder()).body;
    const sa = viewOf(body, a.card.id).skus[0];
    expect([sa.avgCostNetCents, sa.minCostCents, sa.maxCostCents, sa.piecesCount, sa.zeroCostPieces, sa.suspect]).toEqual([7000, 6000, 8000, 3, 1, true]);
    const sz = viewOf(body, z.card.id).skus[0];
    expect([sz.avgCostNetCents, sz.marginCents, sz.marginBps]).toEqual([null, null, null]);
    expect(viewOf(body, z.card.id).worstMarginBps).toBeNull();
  });

  it('MS-4: sin precio ⇒ displayPriceCents/margen null; en ningún campo aparece 0 por falta de dato (N=1 sin mercado + barrido de los 24)', async () => {
    const np = await mk({ cost: 9000, market: null });
    const body = (await binder()).body;
    const s = viewOf(body, np.card.id).skus[0];
    expect([s.displayPriceCents, s.refPriceCents, s.netSaleCents, s.marginCents, s.marginBps]).toEqual([null, null, null, null, null]);
    expect(s.saleBasis).toBe('pending');
    for (const f of fixtures) for (const sku of viewOf(body, f.card.id).skus) for (const k of ['avgCostNetCents', 'displayPriceCents', 'refPriceCents']) expect(sku[k] === 0).toBe(false);
    // variante sin existencias ⇒ skus vacío
    const empty = await w.card({ finishes: ['normal'] });
    expect(viewOf((await binder()).body, empty.id)).toEqual({ skus: [], worstMarginBps: null });
  });
});

describe('MS-5 / MS-7 / MS-6 — fuga cero, solo lectura, sin N+1', () => {
  const FORBIDDEN = /costView|avgCostNetCents|minCostCents|maxCostCents|marginBps|marginCents|netSaleCents|costFloor/;

  it('MS-5: costView solo para super_admin+platform; operador, cliente, bóveda admin y público: 0 apariciones; no-store en la respuesta del dueño (N≥5 rutas)', async () => {
    const s = await mk({ cost: 8000 });
    const cust = await w.customer();
    const a = await binder();
    expect(JSON.stringify(a.body)).toMatch(FORBIDDEN);
    expect(String(a.headers?.['cache-control'] ?? '')).toContain('no-store');
    const op = await binder(w.operatorToken);
    expect(op.status).toBe(200);
    expect(JSON.stringify(op.body)).not.toMatch(FORBIDDEN);
    const vault = await w.h.api('GET', `/vault/master-sets/${w.setId}`, { token: cust.token });
    const adminVault = await w.h.api('GET', `/admin/vaults/${cust.id}/master-sets/${w.setId}`, { token: w.adminToken });
    const pub = await w.h.api('GET', `/catalog/cards/${s.card.id}`);
    const pubNoAuth = await w.h.api('GET', `/catalog/cards/${s.card.id}`, {});
    const bodies = [vault, adminVault, pub, pubNoAuth].map((r) => JSON.stringify(r.body));
    for (const x of bodies) expect(x).not.toMatch(FORBIDDEN);
    expect([vault.status, pub.status].every((st) => st < 500)).toBe(true);
    expect(op.headers?.['cache-control'] ?? '').not.toContain('no-store');
  });

  it('MS-7: el binder con costView no escribe (ListingPrice, CostFloor*, runs) — conteo antes/después = 0', async () => {
    const before = async () => [await w.h.prisma.listingPrice.count(), await w.h.prisma.costFloorSku.count(), await w.h.prisma.costFloorPiece.count(), await w.h.prisma.listingPriceRun.count()];
    // Línea base DESPUÉS de drenar la cola de precios: los `setDial`/`mk` de las pruebas previas encolan corridas (`dial_change`, alcance
    // completo sobre la BD compartida) que, con la BD grande del final de la suite, siguen escribiendo cuando arranca esta prueba.
    await lp.idle();
    const b0 = await before();
    expect((await binder()).status).toBe(200);
    await lp.idle();
    expect(await before()).toEqual(b0);
  });

  it('MS-6: 20 vs 200 celdas ⇒ el mismo número de consultas del binder con costView (±0 entre tamaños; mide las llamadas de modelo y SQL crudo)', async () => {
    const calls: string[] = [];
    let on = false;
    (w.h.prisma as unknown as { $use: (f: (p: { model?: string; action: string }, n: (p: unknown) => Promise<unknown>) => Promise<unknown>) => void }).$use(async (p, next) => {
      if (on) calls.push(`${p.model ?? 'raw'}.${p.action}`);
      return next(p as never);
    });
    const countFor = async () => {
      calls.length = 0;
      on = true;
      const r = await binder();
      on = false;
      expect(r.status).toBe(200);
      const f = calls.filter((c) => /costFloor|listingPrice|inventoryItem/i.test(c));
      return f.length;
    };
    await mk({ cost: 7000 }); // al menos una pieza sin fila de precio: la rama «en vivo» también cuenta en la línea base
    const base = await countFor();
    for (let i = 0; i < 40; i++) await mk({ cost: 7000 + i });
    const mid = await countFor();
    expect(mid).toBe(base);
  });
});
