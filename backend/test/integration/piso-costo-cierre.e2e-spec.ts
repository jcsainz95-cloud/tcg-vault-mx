/**
 * piso-costo-cierre.e2e-spec.ts — §PISO-COSTO: cierre del gate de qa sobre c53e0e4f (API_CONTRACT_PISO_COSTO_CRITERIOS, 160a5e84) contra la app REAL y Postgres real.
 *
 *  PC-32 (B4) filas `piece` con `skuStatus`, `minPriceCents` (mínimo vigente) y `minSource` · PC-33 (I3) `shadow` solo informa: 409 `reason='shadow'`
 *  PC-34 (SC-1) la reserva recalcula `decide` en la tx: cotizado < mínimo vigente ⇒ 0 filas · PC-35 (SC-2) aviso DURABLE (`queued`) + evaluación en línea
 *  PC-36 (M2/M4/M8) chip `costFloor` solo en `on`, sin mercado ⇒ null (la pieza ordena por C−N(Po)), `publish` falla cerrado en `on`.
 * El orden de las carreras lo fuerza el gancho (pasos secuenciales), no el tiempo. Concurrencia ≤ 2 transacciones abiertas (pool CI = 5).
 */
import { createWshWorld, WshWorld } from './helpers/wishlist-db';
import { netOfSaleCents } from '../../src/common/money';
import { costSkuKeyOf } from '../../src/modules/inventory/cost-capture';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { CostFloorService } from '../../src/modules/pricing/cost-floor.service';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { discardInMemoryStockChanges, notifyStockChange } from '../../src/modules/pricing/stock-change';

let w: WshWorld;
let lp: ListingPriceService;
let floor: CostFloorService;
let orders: OrdersService;
const NEUTRAL = { iva_pct: 16, iva_transfer_pct: 100, stripe_fee_pct: 0.036, stripe_fee_fixed_cents: 300 };

const mode = (m: 'off' | 'shadow' | 'on') => w.setDial('cost_floor_mode', m);
const admin = (method: 'GET' | 'POST' | 'PATCH', url: string, json?: unknown) => w.h.api(method, url, { token: w.adminToken, ...(json !== undefined ? { json } : {}) });
const skuKey = (cardId: string) => costSkuKeyOf({ cardId, finish: 'normal', language: 'en', cardProductId: null });
const keyOf = (cardId: string) => encodeURIComponent(skuKey(cardId));
const row = (id: string) => w.h.prisma.listingPrice.findUnique({ where: { inventoryItemId: id } });
const floorRow = (cardId: string) => w.h.prisma.costFloorSku.findUnique({ where: { skuKey: skuKey(cardId) } });
const run = (ids: string[]) => lp.run('cost_change', ids);
let seq = 0;
const idem = (k: string) => `pcc-${w.run}-${k}-${seq++}`;

async function allItems(qs: string) {
  const out: any[] = [];
  for (let pg = 1; pg <= 50; pg++) {
    const r = await admin('GET', `/admin/cost-floor/skus?${qs}&page=${pg}`);
    out.push(...r.body.items);
    if (pg * 50 >= r.body.total) break;
  }
  return out;
}

async function mkSku(o: { n?: number; cost?: number; market?: number; status?: 'listed' | 'in_stock' } = {}) {
  const card = await w.card({ finishes: ['normal'] });
  await w.market(card.id, 'normal', o.market ?? 100000);
  const ids: string[] = [];
  for (let i = 0; i < (o.n ?? 2); i++) ids.push(await w.piece(card.id, { listCents: null, acquisitionCostCents: o.cost ?? 1000, status: o.status ?? 'listed' }));
  return { card, ids };
}
async function pmOf(ids: string[]) {
  await mode('off');
  await run(ids);
  return (await row(ids[0]))!.unitPriceCents!;
}
/** SKU frenado (en `on`) con `n` piezas: costo = 3×Pm. */
async function blockedSku(n = 2, market = 100000) {
  const s = await mkSku({ n, market });
  const pm = await pmOf(s.ids);
  await w.h.prisma.inventoryItem.updateMany({ where: { id: { in: s.ids } }, data: { acquisitionCostCents: pm * 3 } });
  await mode('on');
  await run(s.ids);
  return { ...s, pm };
}
const releaseSku = (cardId: string, priceCents: number) =>
  admin('POST', `/admin/cost-floor/skus/${keyOf(cardId)}/release`, { priceCents, confirmLoss: true, idempotencyKey: idem('sku') });

/** Reserva UNA pieza en una tx propia con el precio cotizado dado (lo que hace el checkout después de cotizar). `ITEM_UNAVAILABLE` ⇒ 0 filas. */
async function reserve(id: string, quoted: number | undefined): Promise<string> {
  const prisma = w.h.prisma;
  const order = await prisma.order.create({
    data: {
      userId: null, fulfillmentMode: 'direct_ship', orderNumber: `PCC-${w.run}-${seq++}`, status: 'pending', subtotalCents: 100, processingFeeCents: 0, ivaCents: 0, totalCents: 100,
      priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP', shippingAddressSnapshot: { line1: 'x' }, guestEmail: `pcc.${w.run}.${seq}@example.com`,
    } as never,
  });
  const piece = (await prisma.inventoryItem.findUnique({ where: { id } }))!;
  const priced = { id, folio: piece.folio, language: piece.language, cardProductId: piece.cardProductId, listPriceCents: piece.listPriceCents, gradingCompany: piece.gradingCompany, gradeValue: piece.gradeValue };
  try {
    await prisma.$transaction(async (tx) => {
      await orders.reserveItems(tx, [priced as never], null, { orderId: order.id, reservedUntil: new Date(Date.now() + 600_000) }, quoted == null ? undefined : new Map([[id, quoted]]));
    });
    return 'reserved';
  } catch (e) {
    return (e as { code?: string }).code ?? 'error';
  }
}

beforeAll(async () => {
  w = await createWshWorld();
  for (const [k, v] of Object.entries(NEUTRAL)) await w.setDial(k, v);
  lp = w.h.app.get(ListingPriceService);
  floor = w.h.app.get(CostFloorService);
  orders = w.h.app.get(OrdersService);
});
afterAll(async () => {
  // La lista del freno es paginada y global: esta suite no deja filas del freno (ni avisos sin atender) que desplacen a las de otras suites.
  await w.h.prisma.costFloorPiece.deleteMany({});
  await w.h.prisma.costFloorSku.deleteMany({});
  await w.h.prisma.listingPriceRun.deleteMany({ where: { status: 'queued' } });
  await w.setDial('cost_floor_mode', 'shadow');
  await w?.close();
});

describe('PC-32 (B4) — la fila `piece` trae skuStatus, minPriceCents (mínimo vigente) y minSource', () => {
  it('3 casos: SKU released ⇒ minSource sku y liberar sin precio ⇒ 200; pieza liberada con mínimo propio ⇒ own; sin ninguno ⇒ null', async () => {
    // (1) SKU `released` + pieza del dueño `held`: el modal solo muestra el mínimo del SKU y NO pide precio
    const s1 = await blockedSku(1);
    const A1 = await w.piece(s1.card.id, { listCents: 3000, acquisitionCostCents: s1.pm * 3, status: 'listed' });
    await run([...s1.ids, A1]);
    expect((await releaseSku(s1.card.id, 700000)).status).toBe(200);
    await run([...s1.ids, A1]);
    const h1 = (await allItems('kind=piece')).find((x) => x.id === A1);
    expect(h1).toMatchObject({ kind: 'piece', status: 'blocked', skuStatus: 'released', minSource: 'sku', minPriceCents: 700000 });
    const rel1 = await admin('POST', `/admin/cost-floor/pieces/${A1}/release`, { confirmLoss: true, idempotencyKey: idem('p1') });
    expect(rel1.status).toBe(200);
    expect(rel1.body).toMatchObject({ status: 'released', minPriceCents: 700000 });
    // (2) pieza liberada con mínimo PROPIO (SKU `blocked`, sin mínimo)
    const s2 = await blockedSku(1);
    const A2 = await w.piece(s2.card.id, { listCents: 3000, acquisitionCostCents: s2.pm * 3, status: 'listed' });
    await run([...s2.ids, A2]);
    expect((await admin('POST', `/admin/cost-floor/pieces/${A2}/release`, { priceCents: 500000, confirmLoss: true, idempotencyKey: idem('p2') })).status).toBe(200);
    const h2 = (await allItems('kind=piece')).find((x) => x.id === A2);
    expect(h2).toMatchObject({ status: 'released', skuStatus: 'blocked', minSource: 'own', minPriceCents: 500000 });
    // (3) sin ningún mínimo ⇒ null explícito (no ausente)
    const s3 = await blockedSku(1);
    const A3 = await w.piece(s3.card.id, { listCents: 3000, acquisitionCostCents: s3.pm * 3, status: 'listed' });
    await run([...s3.ids, A3]);
    const h3 = (await allItems('kind=piece')).find((x) => x.id === A3);
    expect(h3).toMatchObject({ status: 'blocked', skuStatus: 'blocked', minSource: null, minPriceCents: null });
    expect(h3).toHaveProperty('minSource');
    expect(h3).toHaveProperty('minPriceCents');
    // (3b) SKU sin fila ⇒ skuStatus normal
    const s4 = await mkSku({ n: 0 });
    const A4 = await w.piece(s4.card.id, { listCents: 3000, acquisitionCostCents: 900000, status: 'listed' });
    await mode('on');
    await run([A4]);
    expect((await allItems('kind=piece')).find((x) => x.id === A4)).toMatchObject({ skuStatus: 'normal', minSource: null, minPriceCents: null });
  }, 60_000);
});

describe('PC-33 (I3) — shadow es solo informativo: release/revoke/simulate ⇒ 409 con reason shadow y 0 filas escritas', () => {
  it('sku y pieza (1 por kind × 3 acciones) en shadow ⇒ 409 COST_FLOOR_NOT_BLOCKED reason=shadow; las filas y la bitácora no cambian', async () => {
    const s = await blockedSku(1);
    const A = await w.piece(s.card.id, { listCents: 3000, acquisitionCostCents: s.pm * 3, status: 'listed' });
    await run([...s.ids, A]);
    expect(await floorRow(s.card.id)).toMatchObject({ status: 'blocked' });
    await mode('shadow');
    const count = async () => [
      await w.h.prisma.costFloorSku.count(),
      await w.h.prisma.costFloorPiece.count(),
      await w.h.prisma.auditLog.count({ where: { action: { startsWith: 'cost_floor.' } } }),
    ];
    const before = await count();
    const k = keyOf(s.card.id);
    const calls = [
      admin('POST', `/admin/cost-floor/skus/${k}/release`, { priceCents: 700000, confirmLoss: true, idempotencyKey: idem('sh1') }),
      admin('POST', `/admin/cost-floor/skus/${k}/revoke`, {}),
      admin('POST', `/admin/cost-floor/pieces/${A}/release`, { priceCents: 500000, confirmLoss: true, idempotencyKey: idem('sh2') }),
      admin('POST', `/admin/cost-floor/pieces/${A}/revoke`, {}),
      admin('GET', `/admin/cost-floor/skus/${k}/simulate?priceCents=500000`),
      admin('GET', `/admin/cost-floor/skus/${k}/simulate?priceCents=500000&pieceId=${A}`),
    ];
    for (const r of await Promise.all(calls)) {
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('COST_FLOOR_NOT_BLOCKED');
      expect(r.body.error.details).toMatchObject({ reason: 'shadow' });
    }
    expect(await count()).toEqual(before);
    expect(await floorRow(s.card.id)).toMatchObject({ status: 'blocked', minPriceCents: null });
    // `on` vuelve a operar (el 409 es del modo, no del SKU)
    await mode('on');
    expect((await releaseSku(s.card.id, 700000)).status).toBe(200);
  }, 60_000);
});

describe('PC-34 (SC-1) — la reserva recalcula decide en la transacción: cotizado < mínimo vigente ⇒ 0 filas', () => {
  const N = 10;
  it(`SKU liberado: el dueño SUBE el mínimo entre cotizar y reservar (orden forzado, N=${N}) ⇒ ${N}/${N} 0 reservas bajo el mínimo; el cotizado ≥ mínimo sí reserva`, async () => {
    const out: string[] = [];
    const ctrl: string[] = [];
    for (let i = 0; i < N; i++) {
      const s = await blockedSku(2);
      const min1 = Math.ceil((s.pm * 2) / 100) * 100;
      expect((await releaseSku(s.card.id, min1)).status).toBe(200);
      await run(s.ids);
      const quoted = (await row(s.ids[0]))!.unitPriceCents!;
      expect(quoted).toBe(min1); // el mínimo domina: lo que el cliente vio
      expect((await releaseSku(s.card.id, min1 + 10_000)).status).toBe(200); // GANCHO: el re-release sube el mínimo ANTES de reservar
      out.push(await reserve(s.ids[0], quoted));
      expect((await w.h.prisma.inventoryItem.findUnique({ where: { id: s.ids[0] } }))!.status).toBe('listed');
      ctrl.push(await reserve(s.ids[1], min1 + 10_000)); // control: cotizado = mínimo vigente ⇒ reserva
    }
    expect(out).toEqual(Array(N).fill('ITEM_UNAVAILABLE'));
    expect(ctrl).toEqual(Array(N).fill('reserved'));
  }, 180_000);

  it(`pieza liberada (sigue el mínimo del SKU): el SKU sube el mínimo entre cotizar y reservar (N=${N}) ⇒ ${N}/${N} 0 reservas`, async () => {
    const out: string[] = [];
    for (let i = 0; i < N; i++) {
      const s = await blockedSku(1);
      const A = await w.piece(s.card.id, { listCents: 3000, acquisitionCostCents: s.pm * 3, status: 'listed' });
      await run([...s.ids, A]);
      const min1 = Math.ceil((s.pm * 2) / 100) * 100;
      expect((await releaseSku(s.card.id, min1)).status).toBe(200);
      expect((await admin('POST', `/admin/cost-floor/pieces/${A}/release`, { confirmLoss: true, idempotencyKey: idem('pc34') })).status).toBe(200);
      await run([...s.ids, A]);
      const quoted = (await row(A))!.unitPriceCents!;
      expect(quoted).toBe(min1);
      expect((await releaseSku(s.card.id, min1 + 10_000)).status).toBe(200);
      out.push(await reserve(A, quoted));
      expect((await w.h.prisma.inventoryItem.findUnique({ where: { id: A } }))!.status).toBe('listed');
    }
    expect(out).toEqual(Array(N).fill('ITEM_UNAVAILABLE'));
  }, 180_000);

  it(`mercado que BAJA después de cotizar (cotizado ≥ mínimo) ⇒ la reserva congela el cotizado (N=${N})`, async () => {
    const out: string[] = [];
    for (let i = 0; i < N; i++) {
      const s = await blockedSku(1);
      const min = 2500;
      expect((await releaseSku(s.card.id, min)).status).toBe(200);
      await run(s.ids);
      const quoted = (await row(s.ids[0]))!.unitPriceCents!;
      expect(quoted).toBeGreaterThan(min); // domina el mercado
      await w.market(s.card.id, 'normal', 5000); // GANCHO: el mercado cae antes de reservar
      out.push(await reserve(s.ids[0], quoted));
    }
    expect(out).toEqual(Array(N).fill('reserved'));
  }, 180_000);
});

describe('PC-35 (SC-2) — aviso durable (fila queued en la MISMA transacción) y evaluación en línea en la reserva', () => {
  const N = 10;
  it(`el costo sube en la misma tx que el aviso y el aviso en memoria se pierde (N=${N}) ⇒ ${N}/${N} fila queued ya commiteada, 0 reservas bajo costo antes del worker; el worker la deja ok y escribe la fila blocked`, async () => {
    const reserved: string[] = [];
    let queuedOk = 0;
    let workerOk = 0;
    for (let i = 0; i < N; i++) {
      const s = await mkSku({ n: 1, cost: 1000 });
      const id = s.ids[0];
      await mode('on');
      await run([id]);
      const quoted = (await row(id))!.unitPriceCents!;
      expect(await floorRow(s.card.id)).toBeNull();
      await w.h.prisma.$transaction(async (tx) => {
        await tx.inventoryItem.update({ where: { id }, data: { acquisitionCostCents: quoted * 3 } });
        await notifyStockChange([id], tx);
      });
      discardInMemoryStockChanges(); // el aviso en memoria se pierde (reinicio, caída)
      const q = await w.h.prisma.listingPriceRun.findMany({ where: { status: 'queued', scopeItemIds: { has: id } } });
      if (q.length === 1 && q[0].trigger === 'cost_change') queuedOk++;
      expect(await floorRow(s.card.id)).toBeNull(); // el worker aún no corrió
      reserved.push(await reserve(id, quoted)); // la reserva evalúa EN LÍNEA el SKU sin fila
      expect((await w.h.prisma.inventoryItem.findUnique({ where: { id } }))!.status).toBe('listed');
      await lp.drainQueued();
      if ((await w.h.prisma.listingPriceRun.findUnique({ where: { id: q[0].id } }))!.status === 'ok' && (await floorRow(s.card.id))?.status === 'blocked') workerOk++;
    }
    expect(queuedOk).toBe(N);
    expect(reserved).toEqual(Array(N).fill('ITEM_UNAVAILABLE'));
    expect(workerOk).toBe(N);
  }, 180_000);

  it('si la transacción se deshace, el aviso también (0 filas queued) (N=10)', async () => {
    let leaked = 0;
    for (let i = 0; i < N; i++) {
      const s = await mkSku({ n: 1, cost: 1000 });
      const id = s.ids[0];
      await expect(
        w.h.prisma.$transaction(async (tx) => {
          await tx.inventoryItem.update({ where: { id }, data: { acquisitionCostCents: 777777 } });
          await notifyStockChange([id], tx);
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      discardInMemoryStockChanges();
      leaked += await w.h.prisma.listingPriceRun.count({ where: { scopeItemIds: { has: id } } });
    }
    expect(leaked).toBe(0);
  }, 120_000);

  it('PATCH de costo (real) escribe el aviso durable en su transacción (N=10)', async () => {
    let hits = 0;
    for (let i = 0; i < N; i++) {
      const s = await mkSku({ n: 1, cost: 1000 });
      const id = s.ids[0];
      const r = await admin('PATCH', `/admin/inventory/${id}/cost`, { costCents: 2000 + i, idempotencyKey: idem('cost') });
      expect(r.status).toBe(200);
      discardInMemoryStockChanges();
      if ((await w.h.prisma.listingPriceRun.count({ where: { scopeItemIds: { has: id }, trigger: 'cost_change' } })) >= 1) hits++;
    }
    expect(hits).toBe(N);
    await lp.idle();
    await lp.drainQueued();
  }, 120_000);
});

describe('SC-6 (menor) — una sola fila de aviso por transacción de reserva', () => {
  it('reservar 3 piezas en UNA transacción deja 1 fila `queued` con las 3 piezas (N=5); una reserva que falla no deja ninguna', async () => {
    let ok = 0;
    for (let i = 0; i < 5; i++) {
      const s = await mkSku({ n: 3, cost: 1000 });
      await mode('off');
      await run(s.ids);
      const order = await w.h.prisma.order.create({
        data: {
          userId: null, fulfillmentMode: 'direct_ship', orderNumber: `PCC-${w.run}-m${seq++}`, status: 'pending', subtotalCents: 100, processingFeeCents: 0, ivaCents: 0, totalCents: 100,
          priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP', shippingAddressSnapshot: { line1: 'x' }, guestEmail: `pcm.${w.run}.${seq}@example.com`,
        } as never,
      });
      const pieces = await w.h.prisma.inventoryItem.findMany({ where: { id: { in: s.ids } } });
      const priced = pieces.map((p) => ({ id: p.id, folio: p.folio, language: p.language, cardProductId: p.cardProductId, listPriceCents: p.listPriceCents, gradingCompany: p.gradingCompany, gradeValue: p.gradeValue }));
      await w.h.prisma.$transaction(async (tx) => {
        await orders.reserveItems(tx, priced as never, null, { orderId: order.id, reservedUntil: new Date(Date.now() + 600_000) });
      });
      discardInMemoryStockChanges();
      const q = await w.h.prisma.listingPriceRun.findMany({ where: { status: 'queued', scopeItemIds: { hasSome: s.ids } } });
      if (q.length === 1 && [...q[0].scopeItemIds].sort().join() === [...s.ids].sort().join() && q[0].scopeItemCount === 3) ok++;
      await lp.drainQueued();
    }
    expect(ok).toBe(5);
    // una pieza no disponible en la tercera línea ⇒ ITEM_UNAVAILABLE y 0 avisos
    const s = await mkSku({ n: 3, cost: 1000 });
    await mode('off');
    await run(s.ids);
    await w.h.prisma.inventoryItem.update({ where: { id: s.ids[2] }, data: { status: 'shipped' } });
    const order = await w.h.prisma.order.create({
      data: {
        userId: null, fulfillmentMode: 'direct_ship', orderNumber: `PCC-${w.run}-m${seq++}`, status: 'pending', subtotalCents: 100, processingFeeCents: 0, ivaCents: 0, totalCents: 100,
        priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP', shippingAddressSnapshot: { line1: 'x' }, guestEmail: `pcm.${w.run}.${seq}@example.com`,
      } as never,
    });
    const pieces = await w.h.prisma.inventoryItem.findMany({ where: { id: { in: s.ids } } });
    const priced = pieces.map((p) => ({ id: p.id, folio: p.folio, language: p.language, cardProductId: p.cardProductId, listPriceCents: p.listPriceCents, gradingCompany: p.gradingCompany, gradeValue: p.gradeValue }));
    await expect(
      w.h.prisma.$transaction(async (tx) => {
        await orders.reserveItems(tx, priced as never, null, { orderId: order.id, reservedUntil: new Date(Date.now() + 600_000) });
      }),
    ).rejects.toMatchObject({ code: 'ITEM_UNAVAILABLE' });
    discardInMemoryStockChanges();
    expect(await w.h.prisma.listingPriceRun.count({ where: { scopeItemIds: { hasSome: s.ids } } })).toBe(0);
  }, 120_000);
});

describe('SC-6 (menor) — `page` de /admin/cost-floor/skus es un entero decimal o 400', () => {
  it.each(['1.0', '0x2', '1e1', '+2', ' 2', '-1', '0', '1.5', 'abc', '100001', '1234567'])('page=%s ⇒ 400 VALIDATION_ERROR {field:page}', async (page) => {
    const r = await admin('GET', `/admin/cost-floor/skus?page=${encodeURIComponent(page)}`);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatchObject({ code: 'VALIDATION_ERROR', details: { field: 'page' } });
  });
  it.each(['1', '2', '007'])('page=%s ⇒ 200', async (page) => {
    expect((await admin('GET', `/admin/cost-floor/skus?page=${page}`)).status).toBe(200);
  });
});

describe('PC-35b (SC-6) — una fila `running` huérfana (el proceso murió tras reclamarla) se retoma, una sola vez, bajo el candado', () => {
  const N = 5;
  const STALE = 15 * 60_000;
  it(`el reclamo muere antes de evaluar y de cerrar (N=${N}) ⇒ ${N}/${N} queda running, no se retoma antes del umbral, y una pasada posterior la deja ok con el SKU evaluado; dos pasadas a la vez la atienden UNA vez`, async () => {
    let stuck = 0;
    let notEarly = 0;
    let retaken = 0;
    let evaluated = 0;
    let once = 0;
    const created: string[] = [];
    for (let i = 0; i < N; i++) {
      const s = await mkSku({ n: 1, cost: 1000 });
      const id = s.ids[0];
      await mode('on');
      await run([id]);
      const quoted = (await row(id))!.unitPriceCents!;
      await w.h.prisma.$transaction(async (tx) => {
        await tx.inventoryItem.update({ where: { id }, data: { acquisitionCostCents: quoted * 3 } });
        await notifyStockChange([id], tx);
      });
      discardInMemoryStockChanges();
      const q = (await w.h.prisma.listingPriceRun.findMany({ where: { status: 'queued', scopeItemIds: { has: id } } }))[0];
      created.push(q.id);
      // El proceso muere tras reclamar: ni la evaluación ni la actualización final ocurren.
      const upd = jest.spyOn(w.h.prisma.listingPriceRun, 'updateMany');
      const runSpy = jest.spyOn(lp, 'run').mockRejectedValueOnce(new Error('proceso muerto'));
      const orig = w.h.prisma.listingPriceRun.updateMany.bind(w.h.prisma.listingPriceRun);
      upd.mockImplementation(((a: { data?: { status?: string } }) => (a?.data?.status === 'ok' || a?.data?.status === 'failed' ? Promise.reject(new Error('muerte')) : orig(a as never))) as never);
      const claimedAt = new Date();
      await lp.drainQueued(claimedAt);
      upd.mockRestore();
      runSpy.mockRestore();
      if ((await w.h.prisma.listingPriceRun.findUnique({ where: { id: q.id } }))!.status === 'running' && (await floorRow(s.card.id)) === null) stuck++;
      // Antes del umbral NO se retoma (podría estar viva en otra instancia).
      await lp.drainQueued(new Date(claimedAt.getTime() + STALE - 60_000));
      if ((await w.h.prisma.listingPriceRun.findUnique({ where: { id: q.id } }))!.status === 'running' && (await floorRow(s.card.id)) === null) notEarly++;
      // Pasado el umbral, dos pasadas a la vez: una sola la atiende (el reclamo reescribe `startedAt`).
      const later = new Date(claimedAt.getTime() + STALE + 60_000);
      const [a, b] = await Promise.all([lp.drainQueued(later), lp.drainQueued(later)]);
      if (a + b === 1) once++;
      if ((await w.h.prisma.listingPriceRun.findUnique({ where: { id: q.id } }))!.status === 'ok') retaken++;
      if ((await floorRow(s.card.id))?.status === 'blocked') evaluated++;
    }
    // La retoma reescribe `startedAt` con un «ahora» FUTURO de la prueba: se borran estas filas para no ser la «última corrida» de otras suites (`piso-costo-f1` PC-12).
    await w.h.prisma.listingPriceRun.deleteMany({ where: { id: { in: created } } });
    expect([stuck, notEarly, once, retaken, evaluated]).toEqual([N, N, N, N, N]);
  }, 180_000);

  it('M1 · dos instancias (dos apps sobre la misma BD) con un aviso `queued` de > 15 min: UNA sola atención (reclamar sella `startedAt`)', async () => {
    const { E2EHarness } = await import('./helpers/e2e-app');
    const h2 = await E2EHarness.create();
    const lp2 = h2.app.get(ListingPriceService);
    const created: string[] = [];
    let once = 0;
    const R = 3;
    try {
      for (let i = 0; i < R; i++) {
        const s = await mkSku({ n: 1, cost: 1000 });
        const old = new Date(Date.now() - 20 * 60_000);
        const q = await w.h.prisma.listingPriceRun.create({
          data: { businessDate: new Date('2030-02-01'), trigger: 'cost_change', status: 'queued', scopeItemCount: 1, scopeItemIds: s.ids, startedAt: old },
        });
        created.push(q.id);
        // La instancia A reclama y queda EN VUELO (su evaluación no termina); la B pasa entonces: no debe retomarla.
        let release: () => void = () => undefined;
        const gate = new Promise<void>((r) => { release = r; });
        const runSpy = jest.spyOn(lp, 'run').mockImplementation((async () => { await gate; return { status: 'ok' }; }) as never);
        const first = lp.drainQueued(new Date());
        for (let t = 0; t < 100 && (await w.h.prisma.listingPriceRun.findUnique({ where: { id: q.id } }))!.status !== 'running'; t++) await new Promise((r) => setTimeout(r, 20));
        const second = await lp2.drainQueued(new Date());
        release();
        const firstN = await first;
        runSpy.mockRestore();
        if (firstN + second === 1 && second === 0) once++;
      }
    } finally {
      await w.h.prisma.listingPriceRun.deleteMany({ where: { id: { in: created } } });
      await h2.close();
    }
    expect(once).toBe(R);
  }, 120_000);

  it('una fila `running` de una corrida normal (sin piezas en `scopeItemIds`) NUNCA se retoma', async () => {
    const r = await w.h.prisma.listingPriceRun.create({
      data: { businessDate: new Date('2030-01-01'), trigger: 'cost_change', status: 'running', scopeItemCount: 3, startedAt: new Date('2030-01-01T00:00:00Z') },
    });
    try {
      expect(await lp.drainQueued(new Date('2031-01-01T00:00:00Z'))).toBe(0);
      expect((await w.h.prisma.listingPriceRun.findUnique({ where: { id: r.id } }))!.status).toBe('running');
    } finally {
      await w.h.prisma.listingPriceRun.delete({ where: { id: r.id } });
    }
  });
});

describe('PC-36 (M2/M4/M8) — chip solo en on, sin mercado ⇒ null (la pieza ordena por su pérdida), publish falla cerrado en on', () => {
  const chipOf = async (cardId: string, id: string) => {
    const inv = await admin('GET', `/admin/inventory/items?cardId=${cardId}&pageSize=50`);
    return (inv.body.data as any[]).find((x) => x.id === id).costFloor;
  };

  it('costFloor del inventario: off y shadow ⇒ null; on ⇒ chip; pieza con N(Po) ≥ C dentro de un SKU frenado ⇒ null (N=3 modos × 2 piezas)', async () => {
    const s = await blockedSku(1, 10000); // mercado bajo ⇒ el SKU se frena con costo 3×Pm
    const B = await w.piece(s.card.id, { listCents: 100000, acquisitionCostCents: s.pm * 3, status: 'listed' }); // Po muy sobre el costo: gana
    await run([...s.ids, B]);
    expect(await floorRow(s.card.id)).toMatchObject({ status: 'blocked' });
    expect((await row(B))!.status).toBe('priced');
    expect(await chipOf(s.card.id, s.ids[0])).toEqual({ kind: 'sku', status: 'blocked' });
    expect(await chipOf(s.card.id, B)).toBeNull(); // se vende a su precio: nada que explicar
    await mode('shadow');
    expect(await chipOf(s.card.id, s.ids[0])).toBeNull();
    expect(await chipOf(s.card.id, B)).toBeNull();
    await mode('off');
    expect(await chipOf(s.card.id, s.ids[0])).toBeNull();
    await mode('on');
  }, 60_000);

  it('sin mercado: marketPriceCents/marketNetCents null (nunca 0), pero estLoss de la PIEZA = C−N(Po) (nunca null) y ordena por él: la que pierde más va primero (N=2 piezas)', async () => {
    await mode('on');
    // A: con mercado, pérdida chica. Z: sin mercado, pérdida enorme.
    const sa = await mkSku({ n: 0 });
    const A = await w.piece(sa.card.id, { listCents: 3000, acquisitionCostCents: 20000, status: 'listed' });
    const sz = await mkSku({ n: 0 });
    const Z = await w.piece(sz.card.id, { listCents: 3000, acquisitionCostCents: 900000, status: 'listed' });
    await w.h.prisma.priceReference.deleteMany({ where: { cardId: sz.card.id } });
    await run([A, Z]);
    const items = await allItems('kind=piece&status=all');
    const a = items.find((x) => x.id === A);
    const z = items.find((x) => x.id === Z);
    expect(a).toBeDefined();
    expect(z).toBeDefined();
    expect(a.marketPriceCents).not.toBeNull();
    expect(z.marketPriceCents).toBeNull();
    expect(z.marketNetCents).toBeNull();
    // `estLoss*` de la pieza NO depende del mercado: C − N(Po), nunca null.
    const cfg = await floor.config();
    const cz = (await w.h.prisma.costFloorPiece.findUniqueOrThrow({ where: { pieceId: Z } })).avgCostNetCents;
    expect(typeof z.estLossPerPieceCents).toBe('number');
    expect(z.estLossPerPieceCents).toBe(cz - netOfSaleCents(z.ownPriceCents, cfg));
    expect(z.estLossTotalCents).toBe(z.estLossPerPieceCents);
    expect(z.estLossTotalCents).toBeGreaterThan(a.estLossTotalCents); // pierde más…
    expect(items.indexOf(z)).toBeLessThan(items.indexOf(a)); // …y va ANTES (orden por pérdida, sin degradar por falta de mercado)
    for (let i = 1; i < items.length; i++) expect(items[i - 1].estLossTotalCents).toBeGreaterThanOrEqual(items[i].estLossTotalCents);
  }, 60_000);

  it('publish: en on, si la evaluación del SKU falla ⇒ la pieza NO queda listed y 0 filas a mercado (N=10); en shadow/off solo se loguea y publica', async () => {
    const spy = jest.spyOn(floor, 'evaluateSkus').mockRejectedValue(new Error('boom'));
    try {
      let notListed = 0;
      const codes: string[] = [];
      for (let i = 0; i < 10; i++) {
        const s = await mkSku({ n: 1, status: 'in_stock' });
        await mode('on');
        const r = await admin('POST', '/admin/inventory/items/bulk-publish', { items: [{ inventoryItemId: s.ids[0] }] });
        codes.push(r.body?.results?.[0]?.error?.code);
        const it = await w.h.prisma.inventoryItem.findUnique({ where: { id: s.ids[0] } });
        if (it!.status === 'in_stock' && (await row(s.ids[0])) == null) notListed++;
      }
      expect(notListed).toBe(10);
      expect(codes).toEqual(Array(10).fill('BUSY_TRY_AGAIN'));
      // el 503 reintentable de la propia evaluación
      const probe = await mkSku({ n: 1, status: 'in_stock' });
      await mode('on');
      await expect(lp.evaluateCostFloorFor([(await w.h.prisma.inventoryItem.findUnique({ where: { id: probe.ids[0] }, include: { card: { include: { set: true } } } })) as never])).rejects.toMatchObject({ code: 'BUSY_TRY_AGAIN', status: 503 });
      // shadow: solo se loguea y publica (= hoy)
      await mode('shadow');
      const s2 = await mkSku({ n: 1, status: 'in_stock' });
      const r2 = await admin('POST', '/admin/inventory/items/bulk-publish', { items: [{ inventoryItemId: s2.ids[0] }] });
      expect(r2.body.results[0].ok).toBe(true);
      expect((await w.h.prisma.inventoryItem.findUnique({ where: { id: s2.ids[0] } }))!.status).toBe('listed');
      // off: publica
      await mode('off');
      const s3 = await mkSku({ n: 1, status: 'in_stock' });
      const r3 = await admin('POST', '/admin/inventory/items/bulk-publish', { items: [{ inventoryItemId: s3.ids[0] }] });
      expect(r3.body.results[0].ok).toBe(true);
    } finally {
      spy.mockRestore();
    }
  }, 120_000);
});
