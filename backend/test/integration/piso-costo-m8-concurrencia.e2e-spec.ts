/**
 * piso-costo-m8-concurrencia.e2e-spec.ts — §PISO-COSTO M8, gate qa 2026-12-02 (B-1) y seguridad-lead (M8-1, M8-2), contra la app REAL, Postgres real y
 * `connection_limit=5` (el pool de CI; DATABASE_URL de esta corrida lo trae).
 *
 *  B-1 / M8-1: N=30 publicaciones concurrentes del MISMO SKU (PATCH publicante y `bulk-publish`), en `shadow` y en `on`: la evaluación del freno dentro de la
 *      tx de `publish` NO pide una 2.ª conexión (antes: `decider.loadBatch` por `this.prisma` ⇒ el pool se agota ⇒ 500). Criterio: 0 respuestas 5xx distintas de
 *      503 `BUSY_TRY_AGAIN` (P2024/P2028 se mapean ahí); en `shadow` TODAS publican; ninguna pieza `listed` sin evaluar (el SKU tiene su fila del freno).
 *  M8-2: carrera publish vs liberar el SKU vs vender (reservar) piezas del mismo SKU: sin deadlock y con estados coherentes.
 */
import { createWshWorld, WshWorld } from './helpers/wishlist-db';
import { costSkuKeyOf } from '../../src/modules/inventory/cost-capture';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { CostFloorService } from '../../src/modules/pricing/cost-floor.service';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { InventoryService } from '../../src/modules/inventory/inventory.service';

let w: WshWorld;
let orders: OrdersService;
let floor: CostFloorService;
let inventory: InventoryService;
const N = 30;
const NEUTRAL = { iva_pct: 16, iva_transfer_pct: 100, stripe_fee_pct: 0.036, stripe_fee_fixed_cents: 300 };
const mode = (m: 'off' | 'shadow' | 'on') => w.setDial('cost_floor_mode', m);
const admin = (method: 'GET' | 'POST' | 'PATCH', url: string, json?: unknown) => w.h.api(method, url, { token: w.adminToken, ...(json !== undefined ? { json } : {}) });
const skuKey = (cardId: string) => costSkuKeyOf({ cardId, finish: 'normal', language: 'en', cardProductId: null });
const floorRow = (cardId: string) => w.h.prisma.costFloorSku.findUnique({ where: { skuKey: skuKey(cardId) } });
let seq = 0;

/** UN SKU con `n` piezas `in_stock` (costo muy sobre el mercado ⇒ el freno lo evalúa y, en `on`, lo frena). */
async function sku(n: number) {
  const card = await w.card({ finishes: ['normal'] });
  await w.market(card.id, 'normal', 10000);
  const ids: string[] = [];
  for (let i = 0; i < n; i++) ids.push(await w.piece(card.id, { listCents: null, acquisitionCostCents: 90000, status: 'in_stock' }));
  return { card, ids };
}
const statuses = async (ids: string[]) => new Map((await w.h.prisma.inventoryItem.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } })).map((r) => [r.id, r.status]));

beforeAll(async () => {
  w = await createWshWorld();
  for (const [k, v] of Object.entries(NEUTRAL)) await w.setDial(k, v);
  orders = w.h.app.get(OrdersService);
  floor = w.h.app.get(CostFloorService);
  inventory = w.h.app.get(InventoryService);
});
afterAll(async () => {
  // Las ~120 publicaciones encolaron corridas `publish` asíncronas: se esperan para no ensuciar la medición de la suite siguiente (conteo de consultas).
  await w.h.app.get(ListingPriceService).idle();
  await w.h.prisma.costFloorPiece.deleteMany({});
  await w.h.prisma.costFloorSku.deleteMany({});
  await w.setDial('cost_floor_mode', 'shadow');
  await w?.close();
});

describe.each(['shadow', 'on'] as const)('B-1 / M8-1 · %s · %i publicaciones concurrentes del mismo SKU con pool 5', (m) => {
  it(`PATCH publicante x${N}: 0 respuestas 5xx distintas de 503 BUSY_TRY_AGAIN; ${m === 'shadow' ? 'todas publican; ' : ''}ninguna pieza listed sin evaluar`, async () => {
    await mode(m);
    const s = await sku(N);
    const rs = await Promise.all(s.ids.map((id) => admin('PATCH', `/admin/inventory/items/${id}`, { status: 'listed' })));
    const bad = rs.filter((r) => r.status >= 500 && !(r.status === 503 && r.body?.error?.code === 'BUSY_TRY_AGAIN'));
    expect({ bad: bad.map((r) => [r.status, r.body?.error?.code]), statuses: rs.map((r) => r.status).sort().join(',') }).toMatchObject({ bad: [] });
    const st = await statuses(s.ids);
    const listed = s.ids.filter((id) => st.get(id) === 'listed');
    // Una respuesta 200 ⇔ la pieza quedó `listed`; una 503 deja la pieza SIN publicar (rollback completo).
    expect(rs.filter((r) => r.status === 200).length).toBe(listed.length);
    for (const [i, r] of rs.entries()) if (r.status === 503) expect(st.get(s.ids[i])).toBe('in_stock');
    if (m === 'shadow') expect(listed.length).toBe(N);
    else expect(listed.length).toBeGreaterThan(0);
    // Ninguna pieza `listed` sin evaluar: el SKU tiene su fila del freno.
    if (listed.length > 0) expect(await floorRow(s.card.id)).not.toBeNull();
  }, 120_000);

  it(`bulk-publish x${N} (una pieza cada uno): 0 5xx distintas de 503 ni líneas con error distinto de BUSY_TRY_AGAIN; ${m === 'shadow' ? 'todas publican; ' : ''}ninguna pieza listed sin evaluar`, async () => {
    await mode(m);
    const s = await sku(N);
    const rs = await Promise.all(s.ids.map((id) => admin('POST', '/admin/inventory/items/bulk-publish', { items: [{ inventoryItemId: id }] })));
    const bad = rs.filter((r) => (r.status >= 500 && !(r.status === 503 && r.body?.error?.code === 'BUSY_TRY_AGAIN')) || (r.status === 200 && r.body.results.some((l: any) => !l.ok && l.error?.code !== 'BUSY_TRY_AGAIN')));
    expect({ bad: bad.map((r) => [r.status, r.body?.error?.code ?? r.body?.results?.map((l: any) => l.error?.code)]) }).toMatchObject({ bad: [] });
    const st = await statuses(s.ids);
    const listed = s.ids.filter((id) => st.get(id) === 'listed');
    if (m === 'shadow') expect(listed.length).toBe(N);
    else expect(listed.length).toBeGreaterThan(0);
    if (listed.length > 0) expect(await floorRow(s.card.id)).not.toBeNull();
  }, 120_000);
});

describe('M8-2 · carrera publish vs liberar el SKU vs vender (reservar) piezas del mismo SKU (pool 5)', () => {
  async function reserve(id: string, quoted: number): Promise<string> {
    const prisma = w.h.prisma;
    const order = await prisma.order.create({
      data: {
        userId: null, fulfillmentMode: 'direct_ship', orderNumber: `M8C-${w.run}-${seq++}`, status: 'pending', subtotalCents: 100, processingFeeCents: 0, ivaCents: 0, totalCents: 100,
        priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP', shippingAddressSnapshot: { line1: 'x' }, guestEmail: `m8c.${w.run}.${seq}@example.com`,
      } as never,
    });
    const piece = (await prisma.inventoryItem.findUnique({ where: { id } }))!;
    const priced = { id, folio: piece.folio, language: piece.language, cardProductId: piece.cardProductId, listPriceCents: piece.listPriceCents, gradingCompany: piece.gradingCompany, gradeValue: piece.gradeValue };
    try {
      await prisma.$transaction(async (tx) => {
        await orders.reserveItems(tx, [priced as never], null, { orderId: order.id, reservedUntil: new Date(Date.now() + 600_000) }, new Map([[id, quoted]]));
      });
      return 'reserved';
    } catch (e) {
      return (e as { code?: string }).code ?? 'error';
    }
  }

  it('on, 6 rondas: publicar (PATCH) + liberar SKU + reservar otra pieza a la vez ⇒ sin deadlock, sin 5xx salvo 503 y estados coherentes', async () => {
    await mode('on');
    const out: string[] = [];
    for (let round = 0; round < 6; round++) {
      const s = await sku(4);
      const [toPublish, toSell, ...rest] = s.ids;
      // El SKU nace frenado: se publican dos piezas y se evalúa.
      expect((await admin('PATCH', `/admin/inventory/items/${rest[0]}`, { status: 'listed' })).status).toBe(200);
      expect((await admin('PATCH', `/admin/inventory/items/${toSell}`, { status: 'listed' })).status).toBe(200);
      const [pub, rel, sale, pub2] = await Promise.all([
        admin('PATCH', `/admin/inventory/items/${toPublish}`, { status: 'listed' }),
        admin('POST', `/admin/cost-floor/skus/${encodeURIComponent(skuKey(s.card.id))}/release`, { priceCents: 700000, confirmLoss: true, idempotencyKey: `m8c-${w.run}-${seq++}` }),
        reserve(toSell, 700000),
        admin('PATCH', `/admin/inventory/items/${rest[1]}`, { status: 'listed' }),
      ]);
      for (const r of [pub, rel, pub2]) expect(r.status < 500 || (r.status === 503 && r.body?.error?.code === 'BUSY_TRY_AGAIN')).toBe(true);
      expect(['reserved', 'ITEM_UNAVAILABLE', 'COST_FLOOR_HELD', 'BUSY_TRY_AGAIN', 'CONFLICT']).toContain(sale);
      const st = await statuses(s.ids);
      expect(st.get(toPublish)).toBe(pub.status === 200 ? 'listed' : 'in_stock');
      expect(st.get(rest[1])).toBe(pub2.status === 200 ? 'listed' : 'in_stock');
      expect(st.get(toSell)).toBe(sale === 'reserved' ? 'reserved' : 'listed');
      expect(await floorRow(s.card.id)).not.toBeNull();
      out.push(`${pub.status}/${rel.status}/${sale}/${pub2.status}`);
    }
    expect(out).toHaveLength(6);
  }, 180_000);
});

describe('M-1 · si el modo NO se pudo leer, la evaluación falla CERRADA (503) y la pieza no queda listed', () => {
  afterEach(() => jest.restoreAllMocks());
  it.each([
    ['PATCH publicante', (id: string) => admin('PATCH', `/admin/inventory/items/${id}`, { status: 'listed' }), (r: any) => r.status === 503 && r.body?.error?.code === 'BUSY_TRY_AGAIN'],
    ['bulk-publish', (id: string) => admin('POST', '/admin/inventory/items/bulk-publish', { items: [{ inventoryItemId: id }] }), (r: any) => r.body?.results?.[0]?.error?.code === 'BUSY_TRY_AGAIN'],
  ])('%s: la lectura del modo por la tx lanza ⇒ 503, pieza in_stock, 0 filas del SKU (shadow y on, N=2 c/u)', async (_n, publish, closed) => {
    let ok = 0;
    for (const m of ['shadow', 'on'] as const) {
      await mode(m);
      // Solo la lectura DENTRO de la tx (con `db`); la lectura previa y la del cuerpo de precio (sin `db`) siguen reales.
      const realConfig = floor.config.bind(floor);
      jest.spyOn(floor, 'config').mockImplementation(async (db) => { if (db) throw new Error('lectura del modo falló'); return realConfig(); });
      for (let i = 0; i < 2; i++) {
        const s = await sku(1);
        const r = await publish(s.ids[0]);
        if (closed(r) && (await statuses(s.ids)).get(s.ids[0]) === 'in_stock' && (await floorRow(s.card.id)) == null) ok++;
      }
      jest.restoreAllMocks();
    }
    expect(ok).toBe(4);
  }, 120_000);
});

describe('M-2 · el publicador automático no reporta un 503 BUSY_TRY_AGAIN como «perdió la carrera»', () => {
  afterEach(() => jest.restoreAllMocks());
  it('on: el freno no se puede evaluar ⇒ outcome busy_retry (no not_publishable), la pieza sigue in_stock; transitorio (falla 1 vez) ⇒ published', async () => {
    await mode('on');
    const s = await sku(2);
    await w.h.prisma.inventoryItem.updateMany({ where: { id: { in: s.ids } }, data: { listPriceCents: null } });
    jest.spyOn(floor, 'evaluatePieces').mockRejectedValue(new Error('boom'));
    const [r] = await inventory.reevaluateForPublication([s.ids[0]]);
    expect(r.outcome).toBe('busy_retry');
    expect((await statuses(s.ids)).get(s.ids[0])).toBe('in_stock');
    jest.restoreAllMocks();
    const real = floor.evaluatePieces.bind(floor);
    let calls = 0;
    jest.spyOn(floor, 'evaluatePieces').mockImplementation(async (...a) => {
      if (calls++ === 0) throw new Error('transitorio');
      return real(...a);
    });
    const [r2] = await inventory.reevaluateForPublication([s.ids[1]]);
    expect(r2.outcome).toBe('published');
    expect((await statuses(s.ids)).get(s.ids[1])).toBe('listed');
  }, 60_000);
});
