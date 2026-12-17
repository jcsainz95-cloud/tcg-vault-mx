/**
 * piso-costo-m8.e2e-spec.ts — §PISO-COSTO M8 (API_CONTRACT_PISO_COSTO §2, «Recién publicada (A1)»): `publish` evalúa el SKU EN LÍNEA, en la MISMA
 * transacción que deja la pieza `listed`. En `on` falla cerrado (error ⇒ rollback COMPLETO: ni la pieza `listed` ni la fila del SKU; 503
 * `BUSY_TRY_AGAIN`); en `off`/`shadow` solo se loguea y publica. Dos caminos: `bulk-publish` (sin `audited`) y `PATCH` publicante (`audited`).
 *
 * 2. Rendimiento de `on` sin N+1: la lista y el conteo de /admin/cost-floor hacen el MISMO número de consultas con 20 que con 200 SKU.
 */
import { randomUUID } from 'crypto';
import { flushStockChanges } from '../../src/modules/pricing/stock-change';
import { createWshWorld, WshWorld } from './helpers/wishlist-db';
import { costSkuKeyOf } from '../../src/modules/inventory/cost-capture';
import { PrismaService } from '../../src/prisma/prisma.service';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { CostFloorService } from '../../src/modules/pricing/cost-floor.service';
import { CostFloorAdminService } from '../../src/modules/pricing/cost-floor-admin.service';
import { SaleDecisionService } from '../../src/modules/pricing/sale-decision.service';

let w: WshWorld;
let floor: CostFloorService;
const NEUTRAL = { iva_pct: 16, iva_transfer_pct: 100, stripe_fee_pct: 0.036, stripe_fee_fixed_cents: 300 };
const mode = (m: 'off' | 'shadow' | 'on') => w.setDial('cost_floor_mode', m);
const admin = (method: 'GET' | 'POST' | 'PATCH', url: string, json?: unknown) => w.h.api(method, url, { token: w.adminToken, ...(json !== undefined ? { json } : {}) });
const skuKey = (cardId: string) => costSkuKeyOf({ cardId, finish: 'normal', language: 'en', cardProductId: null });
const floorRow = (cardId: string) => w.h.prisma.costFloorSku.findUnique({ where: { skuKey: skuKey(cardId) } });
const statusOf = async (id: string) => (await w.h.prisma.inventoryItem.findUnique({ where: { id } }))!.status;

/** SKU de UNA pieza `in_stock` con costo muy sobre el mercado ⇒ en `on` la evaluación lo frena. */
async function underCost() {
  const card = await w.card({ finishes: ['normal'] });
  await w.market(card.id, 'normal', 10000);
  const id = await w.piece(card.id, { listCents: null, acquisitionCostCents: 90000, status: 'in_stock' });
  return { card, id };
}
const bulk = (id: string) => admin('POST', '/admin/inventory/items/bulk-publish', { items: [{ inventoryItemId: id }] });
const patch = (id: string) => admin('PATCH', `/admin/inventory/items/${id}`, { status: 'listed' });
const PATHS: [string, (id: string) => Promise<any>, (r: any) => { ok: boolean; code?: string }][] = [
  ['bulk-publish (sin audited)', bulk, (r) => ({ ok: r.body?.results?.[0]?.ok === true, code: r.body?.results?.[0]?.error?.code })],
  ['PATCH publicante (audited)', patch, (r) => ({ ok: r.status === 200, code: r.body?.code ?? r.body?.error?.code })],
];

beforeAll(async () => {
  w = await createWshWorld();
  for (const [k, v] of Object.entries(NEUTRAL)) await w.setDial(k, v);
  floor = w.h.app.get(CostFloorService);
});
afterAll(async () => {
  await w.h.prisma.costFloorPiece.deleteMany({});
  await w.h.prisma.costFloorSku.deleteMany({});
  await w.setDial('cost_floor_mode', 'shadow');
  await w?.close();
});

describe.each(PATHS)('M8 · %s', (_name, publish, read) => {
  afterEach(() => jest.restoreAllMocks());

  it('on: la fila del SKU NO es visible para otra conexión hasta el commit que deja la pieza listed (misma tx); al terminar, listed + blocked', async () => {
    await mode('on');
    const s = await underCost();
    const real = floor.evaluateSkus.bind(floor);
    const seen: { row: unknown; status: string }[] = [];
    jest.spyOn(floor, 'evaluateSkus').mockImplementation(async (...a) => {
      const out = await real(...a);
      if (!a[3]) return out; // la corrida asíncrona posterior (`publish` encolado) no cuenta: solo la evaluación EN LÍNEA
      seen.push({ row: await floorRow(s.card.id), status: await statusOf(s.id) }); // otra conexión (committed view)
      return out;
    });
    const r = read(await publish(s.id));
    expect(r.ok).toBe(true);
    expect(seen).toEqual([{ row: null, status: 'in_stock' }]);
    expect(await statusOf(s.id)).toBe('listed');
    expect(await floorRow(s.card.id)).toMatchObject({ status: 'blocked' });
  }, 60_000);

  it('on: un error DESPUÉS de escribir la fila blocked ⇒ rollback completo: 503 BUSY_TRY_AGAIN, la pieza sigue sin publicar y 0 filas del SKU (N=5)', async () => {
    await mode('on');
    jest.spyOn(floor, 'evaluatePieces').mockRejectedValue(new Error('boom'));
    let clean = 0;
    for (let i = 0; i < 5; i++) {
      const s = await underCost();
      const r = read(await publish(s.id));
      if (!r.ok && r.code === 'BUSY_TRY_AGAIN' && (await statusOf(s.id)) === 'in_stock' && (await floorRow(s.card.id)) == null) clean++;
    }
    expect(clean).toBe(5);
  }, 120_000);

  it('shadow: el error de la evaluación (incluso un error SQL que abortaría la tx) NO bloquea: publica (N=3)', async () => {
    await mode('shadow');
    jest.spyOn(floor, 'evaluateSkus').mockImplementation(async (_m, _c, _n, tx) => {
      if (tx) await tx.$executeRaw`SELECT 1/0`;
      throw new Error('boom');
    });
    let ok = 0;
    for (let i = 0; i < 3; i++) {
      const s = await underCost();
      if (read(await publish(s.id)).ok && (await statusOf(s.id)) === 'listed') ok++;
    }
    expect(ok).toBe(3);
  }, 120_000);
});

describe('M8-3 · TOCTOU de mercado: Pm leído fuera del candado no libera un SKU que otra evaluación bloqueó después', () => {
  afterEach(() => jest.restoreAllMocks());
  it('A prepara con Pm 200000, el mercado cae a 10000 (costo 90000), B publica y bloquea, A escribe ⇒ el SKU sigue blocked', async () => {
    await mode('on');
    const lp = w.h.app.get(ListingPriceService);
    const card = await w.card({ finishes: ['normal'] });
    await w.market(card.id, 'normal', 200000);
    const id = await w.piece(card.id, { listCents: null, acquisitionCostCents: 90000, status: 'listed' });
    await w.h.prisma.costFloorSku.create({ data: {
      skuKey: skuKey(card.id), status: 'blocked', avgCostNetCents: 90000, minCostCents: 90000, maxCostCents: 90000, zeroCostPieces: 0, marketPriceCents: 10000,
      marketNetCents: 9000, estLossPerPieceCents: 81000, piecesCount: 1, belowCost: false, blockedSince: new Date(Date.now() - 60_000), evaluatedAt: new Date(Date.now() - 60_000), lastStockAt: new Date(),
    } });
    const load = async () => (await w.h.prisma.inventoryItem.findUnique({ where: { id }, include: { card: { include: { set: true } } } })) as never;
    const prepA = await lp.prepareCostFloorEval([await load()]); // A: Pm 200000 ⇒ recuperaría el SKU
    expect(prepA?.kind).toBe('ready');
    await w.market(card.id, 'normal', 10000); // el mercado cae
    await new Promise((r) => setTimeout(r, 20));
    await lp.evaluateCostFloorFor([await load()]); // B publica con Pm fresco: refresca/bloquea (evaluatedAt posterior a la lectura de A)
    const afterB = (await floorRow(card.id))!;
    expect(afterB.status).toBe('blocked');
    expect(afterB.marketPriceCents).toBeLessThan(20000); // Pm fresco (mercado 10000 con sus ajustes), no el de 200000
    await w.h.prisma.$transaction(async (tx) => { await lp.evaluateCostFloorFor([await load()], tx, prepA); }); // A escribe con su Pm viejo
    expect(await floorRow(card.id)).toMatchObject({ status: 'blocked', marketPriceCents: afterB.marketPriceCents });
    await lp.idle();
  }, 60_000);
});

/** Siembra un SKU `blocked` (costo 90000) con mercado alto (200000): una evaluación con ESE Pm lo recuperaría. */
async function blockedSkuWithHighMarket(evaluatedAt: Date = new Date(Date.now() - 60_000), marketPriceCents = 10000) {
  const card = await w.card({ finishes: ['normal'] });
  await w.market(card.id, 'normal', 200000);
  const id = await w.piece(card.id, { listCents: null, acquisitionCostCents: 90000, status: 'listed' });
  await w.h.prisma.costFloorSku.create({ data: {
    skuKey: skuKey(card.id), status: 'blocked', avgCostNetCents: 90000, minCostCents: 90000, maxCostCents: 90000, zeroCostPieces: 0, marketPriceCents,
    marketNetCents: 9000, estLossPerPieceCents: 81000, piecesCount: 1, belowCost: false, blockedSince: new Date(Date.now() - 60_000), evaluatedAt, lastStockAt: new Date(),
  } });
  return { card, id };
}
const FAKE_ONLY_DATE = ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] as const;

describe('PISO-ANTES-DE-ON · la guarda de frescura de mercado vale también en la corrida en segundo plano y no depende de relojes de proceso', () => {
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

  it('(1) runNow: otra evaluación escribe el SKU ENTRE la lectura de mercado de la corrida (loadBatch) y su marca de tiempo ⇒ la corrida NO lo recupera (M8; N=5)', async () => {
    await mode('on');
    const lp = w.h.app.get(ListingPriceService);
    const dec = w.h.app.get(SaleDecisionService);
    let ok = 0;
    for (let i = 0; i < 5; i++) {
      const s = await blockedSkuWithHighMarket();
      const real = dec.loadBatch.bind(dec);
      let armed = true;
      let inner = false;
      jest.spyOn(dec, 'loadBatch').mockImplementation(async (...a: Parameters<typeof dec.loadBatch>) => {
        const out = await real(...a);
        // La corrida de fondo (sin opciones) ya leyó el mercado (200000); aquí, y no dentro de `evaluateSkus`, entra la otra evaluación con el mercado nuevo.
        if (armed && !inner && a[1] === undefined && (a[0] as readonly { id: string }[]).some((x) => x.id === s.id)) {
          armed = false;
          inner = true;
          await w.market(s.card.id, 'normal', 10000);
          await lp.evaluateCostFloorFor([(await w.h.prisma.inventoryItem.findUnique({ where: { id: s.id }, include: { card: { include: { set: true } } } })) as never]);
          inner = false;
        }
        return out;
      });
      await lp.run('cost_change', [s.id]);
      jest.restoreAllMocks();
      const r = await floorRow(s.card.id);
      if (r?.status === 'blocked' && (r.marketPriceCents ?? 0) < 20000) ok++;
      await lp.idle();
    }
    expect(ok).toBe(5);
  }, 120_000);

  it('(1b) prepare (publish): otra evaluación escribe ENTRE la lectura de mercado de `prepare` y su marca de tiempo ⇒ A no recupera (M10; N=5)', async () => {
    await mode('on');
    const lp = w.h.app.get(ListingPriceService);
    const dec = w.h.app.get(SaleDecisionService);
    const load = async (id: string) => (await w.h.prisma.inventoryItem.findUnique({ where: { id }, include: { card: { include: { set: true } } } })) as never;
    let ok = 0;
    for (let i = 0; i < 5; i++) {
      const s = await blockedSkuWithHighMarket();
      const real = dec.loadBatch.bind(dec);
      let armed = true;
      let inner = false;
      jest.spyOn(dec, 'loadBatch').mockImplementation(async (...a: Parameters<typeof dec.loadBatch>) => {
        const out = await real(...a);
        if (armed && !inner && a[1]?.costFloor && (a[0] as readonly { id: string }[]).some((x) => x.id === s.id)) {
          armed = false;
          inner = true;
          await w.market(s.card.id, 'normal', 10000);
          await lp.evaluateCostFloorFor([await load(s.id)]);
          inner = false;
        }
        return out;
      });
      const prepA = await lp.prepareCostFloorEval([await load(s.id)]);
      jest.restoreAllMocks();
      await w.h.prisma.$transaction(async (tx) => { await lp.evaluateCostFloorFor([await load(s.id)], tx, prepA); });
      const r = await floorRow(s.card.id);
      if (r?.status === 'blocked' && (r.marketPriceCents ?? 0) < 20000) ok++;
      await lp.idle();
    }
    expect(ok).toBe(5);
  }, 120_000);

  it('(1c) lo diferido se RE-ENCOLA: con el mercado fresco que sí permite recuperar, la corrida siguiente lo recupera sola (M5; N=3)', async () => {
    await mode('on');
    const lp = w.h.app.get(ListingPriceService);
    const dec = w.h.app.get(SaleDecisionService);
    let ok = 0;
    for (let i = 0; i < 3; i++) {
      const s = await blockedSkuWithHighMarket();
      const real = dec.loadBatch.bind(dec);
      let armed = true;
      let inner = false;
      jest.spyOn(dec, 'loadBatch').mockImplementation(async (...a: Parameters<typeof dec.loadBatch>) => {
        const out = await real(...a);
        if (armed && !inner && a[1] === undefined && (a[0] as readonly { id: string }[]).some((x) => x.id === s.id)) {
          armed = false;
          inner = true;
          await w.market(s.card.id, 'normal', 10000);
          await lp.evaluateCostFloorFor([(await w.h.prisma.inventoryItem.findUnique({ where: { id: s.id }, include: { card: { include: { set: true } } } })) as never]);
          await w.market(s.card.id, 'normal', 200000); // el mercado vuelve: una evaluación fresca SÍ recupera
          inner = false;
        }
        return out;
      });
      await lp.run('cost_change', [s.id]);
      const mid = await floorRow(s.card.id);
      jest.restoreAllMocks();
      await quiet();
      if (mid?.status === 'blocked' && (await floorRow(s.card.id)) == null) ok++;
    }
    expect(ok).toBe(3);
  }, 120_000);

  it('(1d) guarda `>=` (empate difiere), solo lo que libera o refresca, y lo que frena NO difiere (M1, M9)', async () => {
    await mode('on');
    const cfg = await floor.config();
    const D = new Date(Date.now() - 30_000);
    // empate evaluatedAt == readAt, Pm alto (recuperaría) ⇒ diferido y la fila sigue
    const tie = await blockedSkuWithHighMarket(D);
    const evTie = await floor.evaluateSkus(new Map([[skuKey(tie.card.id), 200000]]), cfg, new Date(), undefined, D);
    expect(evTie.stale).toEqual([skuKey(tie.card.id)]);
    expect(await floorRow(tie.card.id)).toMatchObject({ status: 'blocked' });
    // lectura 1 ms DESPUÉS de la escritura ⇒ no hay carrera ⇒ recupera
    const after = await blockedSkuWithHighMarket(D);
    const evAfter = await floor.evaluateSkus(new Map([[skuKey(after.card.id), 200000]]), cfg, new Date(), undefined, new Date(D.getTime() + 1));
    expect(evAfter.stale).toEqual([]);
    expect(await floorRow(after.card.id)).toBeNull();
    // refresco (Pm distinto pero sigue frenado: upsert sin evento) con la guarda ⇒ diferido, la fila no cambia
    const fresh = await blockedSkuWithHighMarket(D, 10000);
    const evRef = await floor.evaluateSkus(new Map([[skuKey(fresh.card.id), 12000]]), cfg, new Date(), undefined, D);
    expect(evRef.stale).toEqual([skuKey(fresh.card.id)]);
    expect((await floorRow(fresh.card.id))!.marketPriceCents).toBe(10000);
    // sin la guarda (sin marketReadAt) el mismo refresco SÍ escribe: la guarda es lo que lo difería
    await floor.evaluateSkus(new Map([[skuKey(fresh.card.id), 12000]]), cfg, new Date());
    expect((await floorRow(fresh.card.id))!.marketPriceCents).toBe(12000);
  }, 60_000);

  it('(1e) `evaluatedAt` usa clock_timestamp() (avanza dentro de la transacción), no now() (el inicio de la tx) (M11)', async () => {
    const [start, later] = await w.h.prisma.$transaction(async (tx) => {
      const [{ t }] = await tx.$queryRaw<{ t: Date }[]>`SELECT now() AS t`;
      await tx.$executeRaw`SELECT pg_sleep(0.3)`;
      return [t, await floor.dbNow(tx)] as const;
    });
    expect(later.getTime() - start.getTime()).toBeGreaterThanOrEqual(250);
  }, 30_000);

  it('(1f) PISO-S1: liberar SKU y pieza escribe `evaluatedAt` con el reloj de la BD aunque el proceso vaya 1 h adelantado', async () => {
    await mode('on');
    const u = (await w.h.prisma.user.findFirst({ where: { role: 'super_admin' } }))!;
    const adm = w.h.app.get(CostFloorAdminService);
    const lp = w.h.app.get(ListingPriceService);
    // SKU
    const s = await blockedSkuWithHighMarket();
    jest.useFakeTimers({ now: Date.now() + 3_600_000, doNotFake: [...FAKE_ONLY_DATE] });
    await adm.release(skuKey(s.card.id), { priceCents: 120000, confirmLoss: true, idempotencyKey: `s1-sku-${w.run}` }, { id: u.id, role: u.role });
    jest.useRealTimers();
    const r = (await floorRow(s.card.id))!;
    expect(r.status).toBe('released');
    expect(Math.abs(r.evaluatedAt.getTime() - Date.now())).toBeLessThan(60_000);
    // pieza del dueño
    const card = await w.card({ finishes: ['normal'] });
    await w.market(card.id, 'normal', 10000);
    const own = await w.piece(card.id, { listCents: 20000, acquisitionCostCents: 90000, status: 'listed' });
    await lp.run('cost_change', [own]);
    jest.useFakeTimers({ now: Date.now() + 3_600_000, doNotFake: [...FAKE_ONLY_DATE] });
    await adm.releasePiece(own, { priceCents: 60000, confirmLoss: true, idempotencyKey: `s1-pc-${w.run}` }, { id: u.id, role: u.role });
    jest.useRealTimers();
    const pr = (await w.h.prisma.costFloorPiece.findUnique({ where: { pieceId: own } }))!;
    expect(pr.status).toBe('released');
    expect(Math.abs(pr.evaluatedAt.getTime() - Date.now())).toBeLessThan(60_000);
    await quiet();
  }, 60_000);

  it('(1g) PISO-S1: con la marca del SKU adelantada (+1 h) la corrida diferida NO se re-encola sin fin: 1 + 3 reintentos y se detiene', async () => {
    await mode('on');
    const lp = w.h.app.get(ListingPriceService);
    const s = await blockedSkuWithHighMarket(new Date(Date.now() + 3_600_000));
    const spy = jest.spyOn(floor, 'evaluateSkus');
    await lp.run('cost_change', [s.id]);
    await new Promise((r) => setTimeout(r, 3_000));
    await quiet();
    const n = spy.mock.calls.filter((c) => c[4] instanceof Date).length;
    await new Promise((r) => setTimeout(r, 2_000));
    await quiet();
    const n2 = spy.mock.calls.filter((c) => c[4] instanceof Date).length;
    expect([n, n2]).toEqual([4, 4]);
    expect(await floorRow(s.card.id)).toMatchObject({ status: 'blocked' }); // la fila vigente (más segura) manda
  }, 60_000);

  it('(1h) m-2: re-encolar SOLO los SKU diferidos, no el lote entero (otro SKU del mismo lote no se re-evalúa)', async () => {
    await mode('on');
    const lp = w.h.app.get(ListingPriceService);
    const late = await blockedSkuWithHighMarket(new Date(Date.now() + 3_600_000)); // difiere
    const ok = await blockedSkuWithHighMarket(); // se recupera a la primera
    const spy = jest.spyOn(lp as unknown as { skuPieceIds: (ids: string[]) => Promise<string[]> }, 'skuPieceIds');
    await lp.run('cost_change', [late.id, ok.id]);
    await quiet();
    const asked = spy.mock.calls.flatMap((c) => c[0]);
    expect(asked).toContain(late.id);
    expect(asked).not.toContain(ok.id);
    expect(await floorRow(ok.card.id)).toBeNull();
  }, 60_000);

  it('(2) reloj de proceso desfasado 1 h en OTRA instancia: su evaluación posterior sigue contando como más nueva ⇒ A no recupera con su Pm viejo', async () => {
    await mode('on');
    const lp = w.h.app.get(ListingPriceService);
    const s = await blockedSkuWithHighMarket();
    const load = async () => (await w.h.prisma.inventoryItem.findUnique({ where: { id: s.id }, include: { card: { include: { set: true } } } })) as never;
    const prepA = await lp.prepareCostFloorEval([await load()]); // A: Pm 200000 ⇒ recuperaría
    expect(prepA?.kind).toBe('ready');
    await w.market(s.card.id, 'normal', 10000); // el mercado cae
    await new Promise((r) => setTimeout(r, 20));
    jest.useFakeTimers({ now: Date.now() - 3_600_000, doNotFake: [...FAKE_ONLY_DATE] }); // la «instancia B» tiene el reloj 1 h atrás
    await lp.evaluateCostFloorFor([await load()]); // B refresca con Pm fresco
    jest.useRealTimers();
    const afterB = (await floorRow(s.card.id))!;
    expect(afterB.status).toBe('blocked');
    expect(afterB.marketPriceCents).toBeLessThan(20000);
    await w.h.prisma.$transaction(async (tx) => { await lp.evaluateCostFloorFor([await load()], tx, prepA); }); // A escribe con su Pm viejo
    expect(await floorRow(s.card.id)).toMatchObject({ status: 'blocked', marketPriceCents: afterB.marketPriceCents });
    await lp.idle();
  }, 60_000);

  it('(1i) `Pm` en vivo UNA vez por SKU en la lista de piezas: 3 piezas del dueño de 1 SKU sin fila ⇒ 1 medición; 2 SKU ⇒ 2 (M7)', async () => {
    await mode('on');
    const lp = w.h.app.get(ListingPriceService);
    const ids: string[] = [];
    const keys: string[] = [];
    for (let k = 0; k < 2; k++) {
      const card = await w.card({ finishes: ['normal'] });
      await w.market(card.id, 'normal', 10000);
      for (let j = 0; j < 3; j++) ids.push(await w.piece(card.id, { listCents: 20000 + j * 100, acquisitionCostCents: 90000, status: 'listed' }));
      keys.push(skuKey(card.id));
    }
    await lp.run('cost_change', ids);
    await quiet();
    expect(await w.h.prisma.costFloorPiece.count({ where: { pieceId: { in: ids }, status: 'held' } })).toBe(6);
    await w.h.prisma.costFloorSku.deleteMany({ where: { skuKey: { in: keys } } }); // sin fila del SKU ⇒ la lista mide `Pm` en vivo
    const spy = jest.spyOn(lp, 'marketPriceOf');
    let seen = 0;
    for (let pg = 1; pg <= 50 && seen < 6; pg++) {
      const r = await admin('GET', `/admin/cost-floor/skus?kind=piece&page=${pg}`);
      seen += (r.body.items as { id: string }[]).filter((x) => ids.includes(x.id)).length;
      if (pg * 50 >= r.body.total) break;
    }
    expect(seen).toBe(6);
    expect(spy.mock.calls.filter((c) => ids.includes((c[0] as { id: string }).id)).length).toBe(2);
  }, 120_000);

  /**
   * `skuPieceIds` tiene DOS llamadores: la cola de la ráfaga (`enqueueSkuOfItems`, dentro de `chain`) y el worker de avisos durables (`drainQueued`,
   * en `drainChain`, que `idle()` NO espera: lo despierta el debounce de 2 s de `notifyStockChange` de pruebas anteriores). La promesa es «la ráfaga
   * hace UNA lectura», no «el servicio entero hace una»: se cuentan las lecturas que traen ids de la ráfaga.
   */
  const burstReads = (spy: jest.SpyInstance, ids: string[]) => spy.mock.calls.filter((c) => (c[0] as string[]).some((x) => ids.includes(x)));

  it('(4) una ráfaga de N publicaciones con SKU diferido hace UNA sola lectura de alcance (no N)', async () => {
    const lp = w.h.app.get(ListingPriceService);
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await blockedSkuWithHighMarket()).id); // piezas REALES
    await quiet(); // también la cola durable (avisos de pruebas anteriores), no solo `chain`
    const spy = jest.spyOn(lp as unknown as { skuPieceIds: (ids: string[]) => Promise<string[]> }, 'skuPieceIds');
    for (const id of ids) void lp.enqueueSkuOfItems([id]);
    await lp.idle();
    const reads = burstReads(spy, ids);
    expect(reads).toHaveLength(1);
    expect((reads[0][0] as string[]).slice().sort()).toEqual(ids.slice().sort()); // los 5 en esa única lectura
    await quiet();
  }, 60_000);

  it('(4b) intercalación forzada: un aviso durable drenándose a la vez que la ráfaga NO cuenta como lectura de la ráfaga (sigue siendo UNA)', async () => {
    const lp = w.h.app.get(ListingPriceService);
    const ids = Array.from({ length: 5 }, () => randomUUID());
    const other = randomUUID();
    await quiet();
    await w.h.prisma.listingPriceRun.create({ data: { businessDate: new Date(), trigger: 'cost_change', status: 'queued', scopeItemCount: 1, scopeItemIds: [other] } });
    // La lectura devuelve `[]`: no hay corrida ni reintentos diferidos que se escapen al resto del spec; se mide solo QUIÉN lee y cuántas veces.
    const spy = jest.spyOn(lp as unknown as { skuPieceIds: (ids: string[]) => Promise<string[]> }, 'skuPieceIds').mockResolvedValue([]);
    try {
      const drain = lp.drainQueued(); // el worker durable, fuera de `chain`
      for (const id of ids) void lp.enqueueSkuOfItems([id]);
      await lp.idle();
      await drain;
      expect(spy.mock.calls.length - burstReads(spy, ids).length).toBeGreaterThanOrEqual(1); // la corrida durable hizo SU lectura (la 2.ª llamada de CI), sin ids de la ráfaga…
      const reads = burstReads(spy, ids);
      expect(reads).toHaveLength(1); // …y la ráfaga, UNA
      expect((reads[0][0] as string[]).slice().sort()).toEqual(ids.slice().sort());
    } finally {
      spy.mockRestore();
    }
    await quiet();
  }, 60_000);
});

/** I-B: espera a que no quede NADA en segundo plano (cadena de corridas Y avisos durables de `drainQueued`), dos pasadas por si una encola a la otra. */
async function quiet() {
  const lp = w.h.app.get(ListingPriceService);
  for (let i = 0; i < 2; i++) { await lp.idle(); await lp.drainQueued(); await lp.idle(); }
}
let counted = false;
let counting = false;
let q = 0;
let ops = 0;
const QUIET_WINDOW_MS = 1_100;
describe('M8 · rendimiento de `on` sin N+1 (lista y conteo de /admin/cost-floor)', () => {
  /** Siembra `n` SKU frenados (filas directas: se mide la LECTURA, no la evaluación). */
  async function seed(n: number) {
    const keys: string[] = [];
    for (let i = 0; i < n; i++) {
      const card = await w.card({ finishes: ['normal'] });
      await w.market(card.id, 'normal', 10000);
      await w.piece(card.id, { listCents: null, acquisitionCostCents: 90000, status: 'listed' });
      keys.push(skuKey(card.id));
    }
    await w.h.prisma.costFloorSku.createMany({
      data: keys.map((k) => ({
        skuKey: k, status: 'blocked' as const, avgCostNetCents: 90000, minCostCents: 90000, maxCostCents: 90000, zeroCostPieces: 0, marketPriceCents: 10000,
        marketNetCents: 9000, estLossPerPieceCents: 81000, piecesCount: 1, belowCost: false, blockedSince: new Date(), evaluatedAt: new Date(), lastStockAt: new Date(),
      })),
    });
  }
  /** Operaciones de Prisma (findMany, queryRaw, …, también las de `$transaction`) que dispara UNA petición: un N+1 las multiplica por SKU. */
  async function queriesOf(url: string): Promise<{ q: number; total: number }> {
    const prisma = w.h.app.get(PrismaService) as unknown as { $use: (f: (p: unknown, next: (p: unknown) => Promise<unknown>) => Promise<unknown>) => void };
    if (!counted) {
      prisma.$use(async (params, next) => { ops++; if (counting) q++; return next(params); });
      counted = true;
    }
    // Determinista: lo que corre en segundo plano (el aviso en memoria de `notifyStockChange`, los reintentos diferidos `setTimeout` de hasta (n-1)×500 ms de
    // pruebas anteriores…) NO está en `chain` y `idle()` no lo espera: si cae a media medición, sus consultas se contarían como de la petición. Se espera a
    // una ventana SIN ninguna operación Prisma más larga que el reintento más lejano (1 s); solo entonces se mide.
    for (let i = 0; i < 20; i++) {
      await flushStockChanges();
      await quiet();
      const before = ops; // `quiet()` consulta por su cuenta: la ventana se mide DESPUÉS de él y sin él dentro
      await new Promise((r) => setTimeout(r, QUIET_WINDOW_MS));
      if (ops === before) break;
      expect(i).toBeLessThan(19); // el segundo plano nunca se calla: no se mide con ruido
    }
    q = 0;
    counting = true;
    const r = await admin('GET', url);
    counting = false;
    await quiet();
    expect(r.status).toBe(200);
    expect(q).toBeGreaterThan(0);
    return { q, total: r.body.total ?? r.body.blocked };
  }

  it('on: mismo número de consultas con 20 y con 200 SKU (lista página 1 y conteo)', async () => {
    await mode('on');
    await quiet();
    await w.h.prisma.costFloorSku.deleteMany({});
    // I-B: la lista incluye las piezas con precio del dueño (`CostFloorPiece`, N+1 acotado a la página): las que dejaron las suites anteriores en la misma BD
    // ocupan parte de la página y su número varía con el orden de la suite. Aquí se mide el costo por SKU, así que se parte de una caché de piezas vacía.
    await w.h.prisma.costFloorPiece.deleteMany({});
    await seed(20);
    const a = await queriesOf('/admin/cost-floor/skus?status=all&page=1');
    const ca = await queriesOf('/admin/cost-floor/count');
    await seed(180);
    const b = await queriesOf('/admin/cost-floor/skus?status=all&page=1');
    const cb = await queriesOf('/admin/cost-floor/count');
    expect(a.total).toBeGreaterThanOrEqual(20); // ≥: una corrida asíncrona de las pruebas anteriores puede haber dejado alguna fila
    expect(b.total).toBe(a.total + 180);
    expect(b.q).toBe(a.q);
    expect(cb.q).toBe(ca.q);
  }, 300_000);
});
