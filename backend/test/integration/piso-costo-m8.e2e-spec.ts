/**
 * piso-costo-m8.e2e-spec.ts — §PISO-COSTO M8 (API_CONTRACT_PISO_COSTO §2, «Recién publicada (A1)»): `publish` evalúa el SKU EN LÍNEA, en la MISMA
 * transacción que deja la pieza `listed`. En `on` falla cerrado (error ⇒ rollback COMPLETO: ni la pieza `listed` ni la fila del SKU; 503
 * `BUSY_TRY_AGAIN`); en `off`/`shadow` solo se loguea y publica. Dos caminos: `bulk-publish` (sin `audited`) y `PATCH` publicante (`audited`).
 *
 * 2. Rendimiento de `on` sin N+1: la lista y el conteo de /admin/cost-floor hacen el MISMO número de consultas con 20 que con 200 SKU.
 */
import { createWshWorld, WshWorld } from './helpers/wishlist-db';
import { costSkuKeyOf } from '../../src/modules/inventory/cost-capture';
import { PrismaService } from '../../src/prisma/prisma.service';
import { CostFloorService } from '../../src/modules/pricing/cost-floor.service';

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

let counted = false;
let counting = false;
let q = 0;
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
    q = 0;
    if (!counted) {
      prisma.$use(async (params, next) => { if (counting) q++; return next(params); });
      counted = true;
    }
    counting = true;
    const r = await admin('GET', url);
    counting = false;
    expect(r.status).toBe(200);
    expect(q).toBeGreaterThan(0);
    return { q, total: r.body.total ?? r.body.blocked };
  }

  it('on: mismo número de consultas con 20 y con 200 SKU (lista página 1 y conteo)', async () => {
    await mode('on');
    await w.h.prisma.costFloorSku.deleteMany({});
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
