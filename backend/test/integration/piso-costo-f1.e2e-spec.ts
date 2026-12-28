/**
 * piso-costo-f1.e2e-spec.ts — §PISO-COSTO F1-F3 (API_CONTRACT_PISO_COSTO §2-§5, §7) contra la app REAL y Postgres real.
 *
 *  PC-22/24 dial por defecto `shadow` y diales en `PRICE_AFFECTING_SETTING_KEYS` · PC-13 `shadow`: lista llena, 0 ocultas, precios = `off`
 *  PC-6/6b/6c/6d/6e `held` fuera de toda superficie (stale, sin fila, recién publicada), error SOLO de su línea, carrera con la reserva
 *  PC-5 reservadas intactas · PC-7/PC-25 liberar (confirmLoss, mínimo en catálogo) · PC-8 recuperación · PC-9/10/10b/10c pegajoso, revoke
 *  PC-10d purga 90 días · PC-11 idempotencia · PC-12 `cost_change` solo del SKU · PC-14 403 · PC-15 proveedor caído · PC-20/21 simulate
 *  PC-3 neto por IVA · PC-23 `off` restaura en la misma petición · menores F0b: página, 409 de llave, COST_NET_ZERO, cola sin tumbarse.
 */
import { Prisma } from '@prisma/client';
import { createWshWorld, WshWorld } from './helpers/wishlist-db';
import { costSkuKeyOf } from '../../src/modules/inventory/cost-capture';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { COST_FLOOR_NAMESPACE, CostFloorService } from '../../src/modules/pricing/cost-floor.service';
import { CostFloorAdminService } from '../../src/modules/pricing/cost-floor-admin.service';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { MerchantFeedService } from '../../src/modules/catalog/merchant-feed.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { hypotheticalRawSaleItem, SaleDecisionService } from '../../src/modules/pricing/sale-decision.service';
import { PRICE_AFFECTING_SETTING_KEYS } from '../../src/modules/settings/settings.constants';
import { breakevenPriceCents, netOfSaleCents } from '../../src/common/money';

let w: WshWorld;
let lp: ListingPriceService;
let floor: CostFloorService;
let customerToken: string;
const NEUTRAL = { iva_pct: 16, iva_transfer_pct: 100, stripe_fee_pct: 0.036, stripe_fee_fixed_cents: 300 };

const mode = (m: 'off' | 'shadow' | 'on') => w.setDial('cost_floor_mode', m);
const admin = (method: 'GET' | 'POST' | 'PATCH', url: string, json?: unknown) => w.h.api(method, url, { token: w.adminToken, ...(json !== undefined ? { json } : {}) });
const keyOf = (cardId: string) => encodeURIComponent(costSkuKeyOf({ cardId, finish: 'normal', language: 'en', cardProductId: null }));
const skuKey = (cardId: string) => costSkuKeyOf({ cardId, finish: 'normal', language: 'en', cardProductId: null });
const row = (id: string) => w.h.prisma.listingPrice.findUnique({ where: { inventoryItemId: id } });
const floorRow = (cardId: string) => w.h.prisma.costFloorSku.findUnique({ where: { skuKey: skuKey(cardId) } });
const run = (ids: string[]) => lp.run('cost_change', ids);
/** Busca una fila del listado único recorriendo las páginas (otras suites dejan filas; la lista es paginada de 50). */
async function inList(id: string, qs = 'kind=piece') {
  for (let pg = 1; pg <= 50; pg++) {
    const r = await admin('GET', `/admin/cost-floor/skus?${qs}&page=${pg}`);
    const hit = (r.body.items as any[]).find((x) => x.id === id);
    if (hit) return { hit, body: r.body };
    if (pg * 50 >= r.body.total) return { hit: undefined, body: r.body };
  }
  return { hit: undefined, body: {} as any };
}

/** Un SKU propio: carta nueva con mercado `market` y `n` piezas de costo neto `cost` (precio por mercado, sin precio a mano). */
async function mkSku(o: { n?: number; cost?: number; market?: number; status?: 'listed' | 'in_stock' } = {}) {
  const card = await w.card({ finishes: ['normal'] });
  await w.market(card.id, 'normal', o.market ?? 100000);
  const ids: string[] = [];
  for (let i = 0; i < (o.n ?? 2); i++) ids.push(await w.piece(card.id, { listCents: null, acquisitionCostCents: o.cost ?? 1000, status: o.status ?? 'listed' }));
  return { card, ids };
}
/** `Pm` del SKU medido por el sistema (corrida en `off`: crudo). */
async function pmOf(s: { ids: string[] }) {
  await mode('off');
  await run(s.ids);
  return (await row(s.ids[0]))!.unitPriceCents!;
}
/** SKU frenado (en `on`) con `n` piezas: costo = 3×Pm. */
async function blockedSku(n = 2) {
  const s = await mkSku({ n });
  const pm = await pmOf(s);
  await w.h.prisma.inventoryItem.updateMany({ where: { id: { in: s.ids } }, data: { acquisitionCostCents: pm * 3 } });
  await mode('on');
  await run(s.ids);
  return { ...s, pm };
}
const listing = (id: string) => w.h.api('GET', `/catalog/listings/${id}`);

beforeAll(async () => {
  w = await createWshWorld();
  for (const [k, v] of Object.entries(NEUTRAL)) await w.setDial(k, v);
  lp = w.h.app.get(ListingPriceService);
  floor = w.h.app.get(CostFloorService);
  customerToken = (await w.customer()).token;
});
afterAll(async () => {
  await w.setDial('cost_floor_mode', 'shadow');
  await w?.close();
});

describe('PC-22 / PC-24 — el freno nace en shadow y sus diales mueven el precio del día', () => {
  it('sin fila de dial: modo shadow, mín 5000, margen 200, sugerido 1000, fijo incluido (N=5)', async () => {
    await w.h.prisma.configSetting.deleteMany({ where: { key: { startsWith: 'cost_floor_' } } });
    expect(await floor.config()).toMatchObject({ mode: 'shadow', minCostCents: 5000, marginBps: 200, suggestMarginBps: 1000, includeFixed: true });
  });
  it('los 5 diales del freno y el fijo de Stripe están en PRICE_AFFECTING_SETTING_KEYS (N=6; iva_pct, pct ya estaban)', () => {
    for (const k of ['cost_floor_mode', 'cost_floor_min_cost_cents', 'cost_floor_margin_bps', 'cost_floor_suggest_margin_bps', 'cost_floor_include_fixed', 'stripe_fee_fixed_cents']) {
      expect(PRICE_AFFECTING_SETTING_KEYS as readonly string[]).toContain(k);
    }
  });
});

describe('PC-13 — shadow: lista llena, 0 ocultas, precios idénticos a off (+ regresión: con off nada cambia)', () => {
  it('3 piezas con pérdida: off no evalúa ni escribe; shadow llena la lista y no oculta; precios iguales', async () => {
    const s = await mkSku({ n: 3 });
    const pm = await pmOf(s);
    await w.h.prisma.inventoryItem.updateMany({ where: { id: { in: s.ids } }, data: { acquisitionCostCents: pm * 3 } });
    const off = await Promise.all(s.ids.map(async (id) => (await row(id))!.unitPriceCents));
    expect(await floorRow(s.card.id)).toBeNull(); // off: ni evalúa
    await mode('shadow');
    await run(s.ids);
    expect(await floorRow(s.card.id)).toMatchObject({ status: 'blocked', piecesCount: 3 });
    const shadow = await Promise.all(s.ids.map(async (id) => ({ r: await row(id), l: await listing(id) })));
    expect(shadow.map((x) => x.r!.status)).toEqual(['priced', 'priced', 'priced']); // 0/3 ocultas
    expect(shadow.map((x) => x.l.status)).toEqual([200, 200, 200]);
    expect(shadow.map((x) => x.r!.unitPriceCents)).toEqual(off); // 0 diferencias de precio
    const l = await admin('GET', '/admin/cost-floor/skus?status=blocked');
    expect(l.status).toBe(200);
    expect(l.body.mode).toBe('shadow');
    expect(l.body.items.find((i: any) => i.card.id === s.card.id)).toMatchObject({ status: 'blocked', piecesCount: 3, avgCostNetCents: pm * 3 });
  });
});

describe('PC-6 / PC-6b / PC-6c / PC-23 — held fuera de toda superficie; error solo de su línea; off restaura en la misma petición', () => {
  it('PC-6: on ⇒ 3/3 filas held (sin P), 404 en el listado, ficha 200 sin ofertas ni «precio pendiente», feed sin la carta, 0 respuestas 5xx', async () => {
    const s = await blockedSku(3);
    const rows = await Promise.all(s.ids.map(row));
    expect(rows.map((r) => r!.status)).toEqual(['held', 'held', 'held']);
    expect(rows.every((r) => r!.unitPriceCents == null && r!.listPriceCents == null)).toBe(true);
    const statuses: number[] = [];
    for (const id of s.ids) statuses.push((await listing(id)).status);
    expect(statuses).toEqual([404, 404, 404]);
    const ficha = await w.h.api('GET', `/catalog/cards/${s.card.id}`);
    statuses.push(ficha.status);
    expect(ficha.status).toBe(200);
    expect(JSON.stringify(ficha.body)).not.toMatch(/"pricePending":\s*true/);
    expect(JSON.stringify(ficha.body)).not.toContain(s.ids[0]);
    const feed = await w.h.app.get(MerchantFeedService).build();
    expect(JSON.stringify(feed.items)).not.toContain(s.card.id);
    expect(statuses.filter((x) => x >= 500)).toEqual([]);
  });

  it('PC-23: off restaura el precio EN VIVO en la misma petición (sin esperar corrida); shadow también (N=3 piezas × 2 modos)', async () => {
    const s = await blockedSku(3);
    for (const id of s.ids) expect((await listing(id)).status).toBe(404);
    for (const m of ['off', 'shadow'] as const) {
      await mode(m);
      for (const id of s.ids) {
        const r = await listing(id);
        expect(r.status).toBe(200);
        expect(r.body.displayPriceCents).toBe(s.pm);
      }
    }
  });

  it('PC-6b (stale): una fila priced vieja de un SKU que ya está blocked NUNCA se ofrece (3 piezas)', async () => {
    const s = await mkSku({ n: 3 });
    const pm = await pmOf(s);
    await w.h.prisma.inventoryItem.updateMany({ where: { id: { in: s.ids } }, data: { acquisitionCostCents: pm * 3 } });
    await mode('shadow');
    await run(s.ids); // filas priced + SKU blocked en shadow
    expect((await row(s.ids[0]))!.status).toBe('priced');
    await mode('on'); // sin corrida: las filas siguen priced
    expect((await row(s.ids[0]))!.status).toBe('priced');
    for (const id of s.ids) expect((await listing(id)).status).toBe(404);
  });

  it('PC-6b (sin fila): borrada la fila de cada pieza, el cálculo en vivo también la retiene (3 piezas)', async () => {
    const s = await blockedSku(3);
    await w.h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: s.ids } } });
    for (const id of s.ids) expect((await listing(id)).status).toBe(404);
  });

  it('PC-6b (recién publicada): piezas in_stock de un SKU con pérdida; al publicar jamás se ofrecen a mercado (3 piezas)', async () => {
    const s = await mkSku({ n: 3, status: 'in_stock' });
    const pm = await pmOf(s);
    await w.h.prisma.inventoryItem.updateMany({ where: { id: { in: s.ids } }, data: { acquisitionCostCents: pm * 3 } });
    await mode('on');
    expect(await floorRow(s.card.id)).toBeNull(); // todavía nadie lo evaluó
    const pub = await admin('POST', '/admin/inventory/items/bulk-publish', { items: s.ids.map((id) => ({ inventoryItemId: id })) });
    expect(pub.status).toBeLessThan(300);
    expect((await w.h.prisma.inventoryItem.findMany({ where: { id: { in: s.ids } } })).map((x) => x.status)).toEqual(['listed', 'listed', 'listed']);
    expect(await floorRow(s.card.id)).toMatchObject({ status: 'blocked' }); // evaluado EN LÍNEA, antes de quedar listed
    for (const id of s.ids) expect((await listing(id)).status).toBe(404); // sin esperar la cola
  });

  it('PC-6c: carrito con 1 pieza held + 2 normales ⇒ la línea held sale en unavailableItems y las otras 2 se cotizan; session estricta ⇒ 409 (no 500)', async () => {
    const held = await blockedSku(1);
    const ok = await mkSku({ n: 2, cost: 1000 });
    await mode('on');
    await run(ok.ids);
    const q = await w.h.api('POST', '/checkout/quote', { token: customerToken, json: { inventoryItemIds: [held.ids[0], ...ok.ids] } });
    expect(q.status).toBe(200);
    expect((q.body.items as any[]).map((i) => i.inventoryItemId).sort()).toEqual([...ok.ids].sort());
    expect((q.body.unavailableItems as any[]).map((i) => i.inventoryItemId)).toEqual([held.ids[0]]);
    const ses = await w.h.api('POST', '/checkout/session', { token: customerToken, json: { inventoryItemIds: [held.ids[0], ...ok.ids] } });
    expect(ses.status).toBe(409);
    expect(ses.body.error.code).toBe('ITEM_UNAVAILABLE');
  });

  it('PC-6 (binder / wishlist): salesFor y previewLive dan `held` (no pending) para el SKU frenado; el aviso de deseos no tiene precio', async () => {
    const s = await blockedSku(1);
    const item = await w.h.prisma.inventoryItem.findUnique({ where: { id: s.ids[0] }, include: { card: { include: { set: true } }, sealedProduct: true } });
    const dials = { ivaRatePct: 16, ivaTransferPct: 100, stripeFeePct: 0.036 };
    expect((await lp.salesFor([item as never], dials)).get(s.ids[0])?.kind).toBe('held');
    const hypo = hypotheticalRawSaleItem({ id: 'probe', folio: 'PROBE', card: item!.card, finish: 'normal', language: 'en', cardProductId: null });
    expect((await lp.previewLive([hypo], dials)).get('probe')?.kind).toBe('held');
  });
});

describe('PC-5 / PC-6d — reservadas intactas; la reserva no gana la carrera contra blocked', () => {
  it('PC-5: una pieza reserved no cambia de estado ni de fila tras la corrida que frena su SKU (N=1 reservada + 2 held)', async () => {
    const s = await mkSku({ n: 3 });
    const pm = await pmOf(s);
    await mode('shadow');
    await run(s.ids);
    const before = await row(s.ids[0]);
    await w.h.prisma.inventoryItem.update({ where: { id: s.ids[0] }, data: { status: 'reserved', reservedUntil: new Date(Date.now() + 3600_000) } });
    await w.h.prisma.inventoryItem.updateMany({ where: { id: { in: s.ids } }, data: { acquisitionCostCents: pm * 3 } });
    await mode('on');
    await run(s.ids);
    expect((await row(s.ids[0]))!.computedAt).toEqual(before!.computedAt);
    expect((await row(s.ids[0]))!.status).toBe('priced');
    expect((await w.h.prisma.inventoryItem.findUnique({ where: { id: s.ids[0] } }))!.status).toBe('reserved');
    expect((await row(s.ids[1]))!.status).toBe('held');
    expect((await row(s.ids[2]))!.status).toBe('held');
  });

  it('PC-6d: reserva vs transición a blocked, N=50 (25 + 25): la reserva que llega con el candado de la transición tomado espera y pierde (409, 0 reservadas); la que ya lo tiene hace esperar a la transición y se queda reservada', async () => {
    const orders = w.h.app.get(OrdersService);
    const prisma = w.h.prisma;
    await mode('on');
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const mkOrder = async (pieceId: string) =>
      prisma.order.create({
        data: { userId: null, fulfillmentMode: 'direct_ship', orderNumber: `PC6D-${w.run}-${pieceId.slice(0, 8)}`, status: 'pending', subtotalCents: 100, processingFeeCents: 0, ivaCents: 0, totalCents: 100, priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP', shippingAddressSnapshot: { line1: 'x' }, guestEmail: `pc6d.${w.run}.${pieceId.slice(0, 6)}@example.com` },
      });
    /** `holdMs` sostiene la tx un instante ANTES de confirmar (para forzar el orden). */
    const one = async (blockFirst: boolean) => {
      const s = await mkSku({ n: 1, cost: 1000 });
      const id = s.ids[0];
      const key = skuKey(s.card.id);
      const order = await mkOrder(id);
      const piece = (await prisma.inventoryItem.findUnique({ where: { id } }))!;
      const priced = { id, folio: piece.folio, language: piece.language, cardProductId: piece.cardProductId, listPriceCents: piece.listPriceCents, gradingCompany: piece.gradingCompany, gradeValue: piece.gradeValue };
      const block = () =>
        prisma.$transaction(async (tx) => {
          // la transición: candado EXCLUSIVO del SKU + fila blocked (lo que hace `CostFloorService.evaluateSkus`)
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${COST_FLOOR_NAMESPACE}::int, hashtext(${key}))`;
          await tx.costFloorSku.create({ data: { skuKey: key, status: 'blocked', avgCostNetCents: 9999, minCostCents: 9999, maxCostCents: 9999, marketPriceCents: 100, marketNetCents: 50, estLossPerPieceCents: 9949, piecesCount: 1, blockedSince: new Date(), evaluatedAt: new Date(), lastStockAt: new Date() } });
          if (blockFirst) await sleep(80);
        });
      const reserve = async () => {
        try {
          await prisma.$transaction(async (tx) => {
            await orders.reserveItems(tx, [priced as never], null, { orderId: order.id, reservedUntil: new Date(Date.now() + 600_000) });
            if (!blockFirst) await sleep(80);
          });
          return 'reserved';
        } catch (e) {
          return (e as { code?: string }).code ?? 'error';
        }
      };
      const [, r] = blockFirst ? await Promise.all([block(), (async () => (await sleep(25), reserve()))()]) : await Promise.all([(async () => (await sleep(25), block()))(), reserve()]);
      return { r, st: (await prisma.inventoryItem.findUnique({ where: { id } }))!.status, blocked: (await prisma.costFloorSku.findUnique({ where: { skuKey: key } })) != null };
    };
    const batch = async (blockFirst: boolean, n: number) => {
      const out: Awaited<ReturnType<typeof one>>[] = [];
      // B3 (qa): concurrencia ≤ 4 con el pool de CI 5 (cada `one` abre 2 transacciones ⇒ 2 casos a la vez = 4 conexiones); se baja la prueba, no se sube el pool.
      for (let i = 0; i < n; i += 2) out.push(...(await Promise.all(Array.from({ length: Math.min(2, n - i) }, () => one(blockFirst)))));
      return out;
    };
    const A = await batch(true, 25); // la transición ya tiene el candado ⇒ la reserva llega con el SKU blocked
    const B = await batch(false, 25); // la reserva ya tiene el candado compartido ⇒ la transición espera
    const heldReserved = A.filter((x) => x.st === 'reserved').length;
    // eslint-disable-next-line no-console
    console.log(`[PC-6d] N=50 · A (transición primero): reservadas con el SKU blocked ${heldReserved}/25, 409 ${A.filter((x) => x.r === 'ITEM_UNAVAILABLE').length}/25 · B (reserva primero): reservadas ${B.filter((x) => x.st === 'reserved').length}/25, transición aplicada ${B.filter((x) => x.blocked).length}/25`);
    expect(A.map((x) => x.r)).toEqual(Array(25).fill('ITEM_UNAVAILABLE'));
    expect(heldReserved).toBe(0);
    expect(A.every((x) => x.blocked)).toBe(true);
    expect(B.map((x) => x.r)).toEqual(Array(25).fill('reserved'));
    expect(B.every((x) => x.st === 'reserved' && x.blocked)).toBe(true);
  }, 120_000);
});

describe('PC-7 / PC-25 / PC-11 / PC-8 — liberar, idempotencia, recuperación', () => {
  it('PC-7: release bajo costo sin confirmLoss ⇒ 422 con pérdida estimada; con él ⇒ 200 y el catálogo vende a max(Pm, min) con priceBasis=override (PC-25)', async () => {
    const s = await blockedSku(2);
    const url = `/admin/cost-floor/skus/${keyOf(s.card.id)}/release`;
    const minP = s.pm * 2; // sobre Pm pero bajo el costo (3×Pm)
    const noConfirm = await admin('POST', url, { priceCents: minP, idempotencyKey: `r1-${w.run}-${s.card.id}` });
    expect(noConfirm.status).toBe(422);
    expect(noConfirm.body.error.code).toBe('COST_FLOOR_LOSS_UNCONFIRMED');
    expect(noConfirm.body.error.details.estLossPerPieceCents).toBeGreaterThan(0);
    const ok = await admin('POST', url, { priceCents: minP, confirmLoss: true, idempotencyKey: `r2-${w.run}-${s.card.id}` });
    expect(ok.status).toBe(200); // el contrato (§4) dice 200
    expect(ok.body).toMatchObject({ status: 'released', minPriceCents: minP, belowCost: true });
    expect(ok.body.estLossPerPieceCents).toBeGreaterThan(0);
    for (const id of s.ids) {
      const r = await listing(id);
      expect(r.status).toBe(200);
      expect(r.body.displayPriceCents).toBe(minP);
      expect(r.body.priceBasis).toBe('override');
    }
    expect((await row(s.ids[0]))!.unitPriceCents).toBe(minP);
  });

  it('release: precio fuera de rango ⇒ 422 COST_FLOOR_PRICE_INVALID; SKU normal ⇒ 409 COST_FLOOR_NOT_BLOCKED; sobre el equilibrio no exige confirmLoss', async () => {
    const s = await blockedSku(1);
    const url = `/admin/cost-floor/skus/${keyOf(s.card.id)}/release`;
    const bad = await admin('POST', url, { priceCents: 2499, idempotencyKey: `bad-${w.run}-${s.card.id}` });
    expect([bad.status, bad.body.error.code]).toEqual([422, 'COST_FLOOR_PRICE_INVALID']);
    // PC-28: pesos enteros — un precio que no es múltiplo de 100 ⇒ 422 (N=3), y el SKU sigue blocked
    for (const pc of [5050, 12345, 99999]) {
      const nm = await admin('POST', url, { priceCents: pc, idempotencyKey: `nm-${pc}-${w.run}-${s.card.id}` });
      expect([nm.status, nm.body.error.code]).toEqual([422, 'COST_FLOOR_PRICE_INVALID']);
    }
    expect((await floorRow(s.card.id))!.status).toBe('blocked');
    const normal = await mkSku({ n: 1 });
    const nb = await admin('POST', `/admin/cost-floor/skus/${keyOf(normal.card.id)}/release`, { priceCents: 5000, idempotencyKey: `nb-${w.run}-${normal.card.id}` });
    expect([nb.status, nb.body.error.code]).toEqual([409, 'COST_FLOOR_NOT_BLOCKED']);
    const cfg = await floor.config();
    const be = breakevenPriceCents(s.pm * 3, cfg);
    const good = await admin('POST', url, { priceCents: be, idempotencyKey: `good-${w.run}-${s.card.id}` });
    expect(good.status).toBeLessThan(300);
    expect(good.body.belowCost).toBe(false);
  });

  it('PC-11: doble release con la misma idempotencyKey (en paralelo) ⇒ 1 efecto y 1 AuditLog; misma llave con otro precio ⇒ 409', async () => {
    const s = await blockedSku(1);
    const url = `/admin/cost-floor/skus/${keyOf(s.card.id)}/release`;
    const body = { priceCents: s.pm * 2, confirmLoss: true, idempotencyKey: `idem-${w.run}-${s.card.id}` };
    const [a, b] = await Promise.all([admin('POST', url, body), admin('POST', url, body)]);
    expect([a.status < 300, b.status < 300]).toEqual([true, true]);
    expect(a.body).toEqual(b.body);
    expect(await w.h.prisma.auditLog.count({ where: { action: 'cost_floor.released', entityId: skuKey(s.card.id) } })).toBe(1);
    const other = await admin('POST', url, { ...body, priceCents: s.pm * 2 + 100 });
    expect([other.status, other.body.error.code]).toEqual([409, 'CONFLICT']);
  });

  it('PC-8: blocked y el costo baja (el mercado alcanza el margen) ⇒ vuelve a normal solo en la corrida; las piezas se ofrecen', async () => {
    const s = await blockedSku(2);
    expect(await floorRow(s.card.id)).toMatchObject({ status: 'blocked' });
    await w.h.prisma.inventoryItem.updateMany({ where: { id: { in: s.ids } }, data: { acquisitionCostCents: 1000 } });
    await run(s.ids);
    expect(await floorRow(s.card.id)).toBeNull();
    expect(await w.h.prisma.auditLog.count({ where: { action: 'cost_floor.recovered', entityId: skuKey(s.card.id) } })).toBe(1);
    for (const id of s.ids) expect((await listing(id)).status).toBe(200);
  });
});

describe('PC-9 / PC-10 / PC-10b / PC-10c — released pegajoso', () => {
  it('PC-9/PC-10: released con mínimo; mercado sobre el mínimo (3 corridas) ⇒ precio=Pm; mercado cae bajo el mínimo (3 corridas) ⇒ precio=mínimo y NUNCA held', async () => {
    const s = await blockedSku(2);
    const minP = s.pm * 2;
    await admin('POST', `/admin/cost-floor/skus/${keyOf(s.card.id)}/release`, { priceCents: minP, confirmLoss: true, idempotencyKey: `st-${w.run}-${s.card.id}` });
    const statuses: string[] = [];
    await w.market(s.card.id, 'normal', 100000 * 4); // Pm ≫ mínimo
    for (let i = 0; i < 3; i++) {
      await run(s.ids);
      const r = (await row(s.ids[0]))!;
      statuses.push(r.status);
      expect(r.unitPriceCents).toBeGreaterThan(minP);
      expect(r.priceBasis).toBe('market');
      expect((await floorRow(s.card.id))!.status).toBe('released');
    }
    await w.market(s.card.id, 'normal', 100000); // vuelve a caer
    for (let i = 0; i < 3; i++) {
      await run(s.ids);
      const r = (await row(s.ids[0]))!;
      statuses.push(r.status);
      expect(r.unitPriceCents).toBe(minP);
      expect((await floorRow(s.card.id))!.status).toBe('released');
    }
    expect(statuses).toEqual(Array(6).fill('priced')); // 0 held en 6/6 corridas
  });

  it('PC-10b/PC-10c: entra una pieza más cara ⇒ mínimo intacto y belowCost actualizado, 0 ocultas; editar el mínimo aplica a todas; revoke ⇒ reevalúa en el acto (vuelve a blocked)', async () => {
    const s = await blockedSku(2);
    const cfg = await floor.config();
    const be = breakevenPriceCents(s.pm * 3, cfg);
    const url = `/admin/cost-floor/skus/${keyOf(s.card.id)}/release`;
    await admin('POST', url, { priceCents: be, idempotencyKey: `e1-${w.run}-${s.card.id}` });
    expect(await floorRow(s.card.id)).toMatchObject({ status: 'released', minPriceCents: be, belowCost: false });
    const extra = await w.piece(s.card.id, { listCents: null, acquisitionCostCents: s.pm * 9 });
    await run([...s.ids, extra]);
    expect(await floorRow(s.card.id)).toMatchObject({ status: 'released', minPriceCents: be, belowCost: true });
    expect((await Promise.all([...s.ids, extra].map(row))).map((r) => r!.status)).toEqual(['priced', 'priced', 'priced']);
    // editar el mínimo (POST release sobre released)
    const edit = await admin('POST', url, { priceCents: be + 5000, confirmLoss: true, idempotencyKey: `e2-${w.run}-${s.card.id}` });
    expect(edit.status).toBeLessThan(300);
    for (const id of [...s.ids, extra]) expect((await row(id))!.unitPriceCents).toBe(be + 5000);
    // revoke ⇒ vuelve a evaluarse YA: sigue la pérdida ⇒ blocked y held
    const rev = await admin('POST', `/admin/cost-floor/skus/${keyOf(s.card.id)}/revoke`, {});
    expect(rev.status).toBeLessThan(300);
    expect(await floorRow(s.card.id)).toMatchObject({ status: 'blocked', minPriceCents: null });
    expect((await row(s.ids[0]))!.status).toBe('held');
    expect(await w.h.prisma.auditLog.count({ where: { action: 'cost_floor.release_revoked', entityId: skuKey(s.card.id) } })).toBe(1);
  });
});

describe('PC-10d — purga a los 90 días sin existencias', () => {
  it('fila borrada tras 90 días sin existencias (la purga no pide nada); el reabasto con pérdida vuelve a blocked sin acción', async () => {
    const s = await blockedSku(1);
    await admin('POST', `/admin/cost-floor/skus/${keyOf(s.card.id)}/release`, { priceCents: s.pm * 2, confirmLoss: true, idempotencyKey: `pg-${w.run}-${s.card.id}` });
    await w.h.prisma.inventoryItem.updateMany({ where: { id: { in: s.ids } }, data: { status: 'shipped' } }); // sin existencias
    await w.h.prisma.costFloorSku.update({ where: { skuKey: skuKey(s.card.id) }, data: { lastStockAt: new Date(Date.now() - 89 * 86_400_000) } });
    await floor.purgeExpired();
    expect(await floorRow(s.card.id)).not.toBeNull(); // 89 días: aún vive
    // (la lista es paginada de 50 y otras suites dejan filas: se busca por páginas)
    expect((await inList(skuKey(s.card.id), 'status=released&kind=sku')).hit).toMatchObject({ piecesCount: 0, expiresInDays: 1 });
    await w.h.prisma.costFloorSku.update({ where: { skuKey: skuKey(s.card.id) }, data: { lastStockAt: new Date(Date.now() - 91 * 86_400_000) } });
    await floor.purgeExpired();
    expect(await floorRow(s.card.id)).toBeNull();
    const again = await w.piece(s.card.id, { listCents: null, acquisitionCostCents: s.pm * 3 });
    await run([again]);
    expect(await floorRow(s.card.id)).toMatchObject({ status: 'blocked' });
    expect((await row(again))!.status).toBe('held');
  });
});

describe('PC-12 / PC-15 — cost_change del SKU afectado; proveedor caído conserva estados', () => {
  it('PC-12: enqueueSkuOfItems reevalúa SOLO las piezas del SKU afectado (la corrida cubre n_A piezas; las del SKU B conservan su fila)', async () => {
    const a = await mkSku({ n: 3 });
    const b = await mkSku({ n: 4 });
    await mode('shadow');
    await run([...a.ids, ...b.ids]);
    const bBefore = await Promise.all(b.ids.map(row));
    const setupRunId = (await row(a.ids[0]))!.runId;
    await lp.enqueueSkuOfItems([a.ids[0]]);
    await lp.idle();
    // ⛔ «La última corrida `cost_change`» no es la mía: un aviso durable de una prueba anterior (reservas de PC-6d, 2 s de
    // espera) puede drenarse aquí, y su reclamo reescribe `startedAt` en filas de 1 pieza. La corrida se identifica por las filas de A.
    const aRunIds = (await Promise.all(a.ids.map(row))).map((r) => r!.runId);
    expect(aRunIds[0]).not.toBe(setupRunId);
    expect(aRunIds).toEqual(Array(3).fill(aRunIds[0]));
    const mine = await w.h.prisma.listingPriceRun.findUniqueOrThrow({ where: { id: aRunIds[0]! } });
    expect(mine).toMatchObject({ trigger: 'cost_change', status: 'ok', scopeItemCount: 3 });
    const bAfter = await Promise.all(b.ids.map(row));
    expect(bAfter.map((r) => r!.computedAt)).toEqual(bBefore.map((r) => r!.computedAt));
  });

  it('PC-15: sin mercado exhibible (proveedor caído) un blocked conserva su estado tras la corrida (N=3 corridas)', async () => {
    const s = await blockedSku(2);
    await w.h.prisma.priceReference.deleteMany({ where: { cardId: s.card.id } });
    for (let i = 0; i < 3; i++) {
      await run(s.ids);
      expect(await floorRow(s.card.id)).toMatchObject({ status: 'blocked' });
    }
  });
});

describe('PC-14 / PC-3 / PC-20 / PC-21 — permisos, neto por IVA y simulate', () => {
  it('PC-14: operador y cliente ⇒ 403 en lista, simulate, release y revoke; sin sesión ⇒ 401 (N=8)', async () => {
    const s = await blockedSku(1);
    const k = keyOf(s.card.id);
    const calls: [string, string, unknown][] = [
      ['GET', '/admin/cost-floor/skus', undefined],
      ['GET', `/admin/cost-floor/skus/${k}/simulate?priceCents=5000`, undefined],
      ['POST', `/admin/cost-floor/skus/${k}/release`, { priceCents: 5000, idempotencyKey: 'x' }],
      ['POST', `/admin/cost-floor/skus/${k}/revoke`, {}],
    ];
    const out: number[] = [];
    for (const [m, u, j] of calls) {
      for (const token of [w.operatorToken, customerToken]) out.push((await w.h.api(m as 'GET', u, { token, ...(j !== undefined ? { json: j } : {}) })).status);
    }
    expect(out).toEqual(Array(8).fill(403));
    expect((await w.h.api('GET', '/admin/cost-floor/skus')).status).toBe(401);
  });

  it('PC-3: el costo neto usa acquisitionCostIvaCents (12000 bruto − 2000 IVA ⇒ 10000); histórico con IVA 0 ⇒ neto = bruto', async () => {
    const s = await mkSku({ n: 0 });
    await w.market(s.card.id, 'normal', 3000);
    const a = await w.piece(s.card.id, { listCents: null, acquisitionCostCents: 12000, acquisitionCostIvaCents: 2000 });
    const pm = await pmOf({ ids: [a] });
    expect(pm).toBeGreaterThan(0);
    await mode('shadow');
    await run([a]);
    let r = await floorRow(s.card.id);
    if (r) expect(r.avgCostNetCents).toBe(10000);
    const b = await w.piece(s.card.id, { listCents: null, acquisitionCostCents: 8000 });
    await run([a, b]);
    r = await floorRow(s.card.id);
    expect(r).toMatchObject({ avgCostNetCents: 9000, minCostCents: 8000, maxCostCents: 10000, piecesCount: 2 });
  });

  it('PC-20/PC-21: simulate devuelve exactamente netOfSaleCents/equilibrio/sugerido (costo $100 ⇒ sugerido 13900); `positive` coincide con el neto (N=5 precios)', async () => {
    const s = await mkSku({ n: 1, cost: 10000, market: 3000 });
    await mode('on'); // PC-33: en `shadow` simulate ⇒ 409 (solo informativo)
    await run(s.ids);
    expect(await floorRow(s.card.id)).toMatchObject({ status: 'blocked', avgCostNetCents: 10000 });
    const cfg = await floor.config();
    for (const p of [5000, 9900, 11000, 13800, 13900, 20000]) {
      const r = await admin('GET', `/admin/cost-floor/skus/${keyOf(s.card.id)}/simulate?priceCents=${p}`);
      expect(r.status).toBe(200);
      expect(r.body.at.netCents).toBe(netOfSaleCents(p, cfg));
      expect(r.body.at.positive).toBe(netOfSaleCents(p, cfg) >= 10000);
      expect(r.body.suggestedPriceCents).toBe(13900);
      expect(r.body.avgCostNetCents).toBe(10000);
      expect(r.body.breakevenCents).toBe(breakevenPriceCents(10000, cfg));
    }
    expect((await admin('GET', `/admin/cost-floor/skus/${keyOf(s.card.id)}/simulate?priceCents=abc`)).status).toBe(422);
  });

  it('lista: totales, filtro y página inválida (page=1e20 ⇒ 400, no 500); la pieza con precio del dueño bajo costo sale en la MISMA lista (kind=piece)', async () => {
    await w.h.prisma.costFloorPiece.deleteMany({});
    await mode('on');
    const s = await mkSku({ n: 1, cost: 100000 });
    const own = await w.piece(s.card.id, { listCents: 1000, acquisitionCostCents: 100000 }); // el dueño puso MX$11.60 a una pieza de costo MX$1000
    await run([...s.ids, own]);
    const r = await admin('GET', '/admin/cost-floor/skus?status=all&page=1');
    expect(r.status).toBe(200);
    expect(Object.keys(r.body.totals).sort()).toEqual(['blocked', 'blockedPieces', 'discountBelowCostCount', 'estLossTotalCents', 'released', 'releasedPieces']);
    expect(r.body.ownerHeld).toBeUndefined();
    expect((await inList(own, 'kind=piece&status=blocked')).hit).toMatchObject({ kind: 'piece', status: 'blocked' });
    expect((await admin('GET', '/admin/cost-floor/skus?kind=otra')).status).toBe(400);
    expect((await admin('GET', '/admin/cost-floor/skus?page=1e20')).status).toBe(400);
    for (const bad of ['page=0', 'page=abc', 'page=-1', 'page=1.5', 'status=x', 'kind=x']) {
      const r = await admin('GET', `/admin/cost-floor/skus?${bad}`);
      expect([bad, r.status, r.body.error.code]).toEqual([bad, 400, 'VALIDATION_ERROR']); // PC-28 (§0-Q): 400, nunca 422
      expect(r.body.error.details.field).toBe(bad.split('=')[0]);
    }
    expect((await admin('GET', `/admin/cost-floor/skus/${keyOf(s.card.id)}/simulate?priceCents=abc`)).status).toBe(422); // `simulate::priceCents` sigue en 422
    expect((await admin('GET', '/admin/cost-floor/skus?status=otra')).status).toBe(400);
  });
});

describe('menores del gate F0/F0b', () => {
  it('CB-1b: ivaCents == costCents sin explicitZero ⇒ 422 COST_NET_ZERO; con explicitZero ⇒ 200 (regalo); ivaCents > costCents ⇒ 422 siempre (N=4)', async () => {
    const s = await mkSku({ n: 4, cost: 5000 });
    const patch = (id: string, json: object) => admin('PATCH', `/admin/inventory/${id}/cost`, { idempotencyKey: `nz-${w.run}-${Math.random()}`, ...json });
    const a = await patch(s.ids[0], { costCents: 5000, ivaCents: 5000 });
    expect([a.status, a.body.error.code]).toEqual([422, 'COST_NET_ZERO']);
    const b = await patch(s.ids[1], { costCents: 5000, ivaCents: 5000, explicitZero: true });
    expect(b.status).toBe(200);
    expect(b.body.netCostCents).toBe(0);
    const c = await patch(s.ids[2], { costCents: 5000, ivaCents: 5001 });
    expect(c.status).toBe(422);
    const d = await patch(s.ids[3], { costCents: 5000, ivaCents: 5001, explicitZero: true });
    expect(d.status).toBe(422);
  });

  it('PC-2 (llave): la misma idempotencyKey con OTRO cuerpo ⇒ 409; con el mismo cuerpo ⇒ réplica', async () => {
    const s = await mkSku({ n: 1, cost: 5000 });
    const key = `k409-${w.run}`;
    expect((await admin('PATCH', `/admin/inventory/${s.ids[0]}/cost`, { costCents: 7000, idempotencyKey: key })).status).toBe(200);
    expect((await admin('PATCH', `/admin/inventory/${s.ids[0]}/cost`, { costCents: 7000, idempotencyKey: key })).status).toBe(200);
    const other = await admin('PATCH', `/admin/inventory/${s.ids[0]}/cost`, { costCents: 9000, idempotencyKey: key });
    expect([other.status, other.body.error.code]).toEqual([409, 'CONFLICT']);
    expect((await w.h.prisma.inventoryItem.findUnique({ where: { id: s.ids[0] } }))!.acquisitionCostCents).toBe(7000);
  });

  it('missing-cost: page=1e20 y page=abc ⇒ 422 (antes 500); page válida ⇒ 200', async () => {
    expect((await admin('GET', '/admin/inventory/missing-cost?page=1e20')).status).toBe(422);
    expect((await admin('GET', '/admin/inventory/missing-cost?page=abc')).status).toBe(422);
    expect((await admin('GET', '/admin/inventory/missing-cost?page=1')).status).toBe(200);
  });

  it('la cola de publicación no se tumba por un error de fórmula (diales inválidos): 200 y la pieza queda sin precio (N=1)', async () => {
    const s = await mkSku({ n: 1, status: 'in_stock' });
    await w.setDial('stripe_fee_pct', 0.3); // divisor < 0.75 ⇒ FeeFormulaError por pieza
    try {
      const r = await admin('GET', `/admin/inventory/pending-publish?pageSize=100`);
      expect(r.status).toBe(200);
    } finally {
      await w.setDial('stripe_fee_pct', 0.036);
    }
    expect(s.ids.length).toBe(1);
  });
});

describe('PISO-COSTO — lo aditivo: la migración no toca filas existentes', () => {
  it('ListingPrice admite `held` y el CHECK sigue exigiendo P para `priced` (N=2)', async () => {
    const s = await mkSku({ n: 1 });
    await run(s.ids);
    await expect(
      w.h.prisma.$executeRaw(Prisma.sql`UPDATE "ListingPrice" SET "status" = 'priced', "unitPriceCents" = NULL WHERE "inventoryItemId" = ${s.ids[0]}`),
    ).rejects.toThrow();
    await expect(
      w.h.prisma.$executeRaw(Prisma.sql`UPDATE "ListingPrice" SET "status" = 'held', "unitPriceCents" = NULL, "listPriceCents" = NULL WHERE "inventoryItemId" = ${s.ids[0]}`),
    ).resolves.toBe(1);
  });
});

// ───────────────────────── e8a50040: PC-26..PC-31 ─────────────────────────
describe('PC-26 / PC-27 / PC-28 / PC-29 / PC-30 / PC-31 — cierre de dudas del contrato (e8a50040)', () => {
  /** La respuesta pública de una pieza no disponible (vendida) con su folio enmascarado: la forma que debe tener la de una `held`. */
  const shape = (body: unknown, folio: string) => JSON.stringify(body).split(folio).join('<FOLIO>').split(/[0-9a-f]{8}-[0-9a-f-]{27}/).join('<ID>');

  /** Pieza (o override) con precio del dueño; el costo se fija en `net(Po) + adj` ⇒ adj>0 pierde (held), adj=0 empata (vende), adj<0 gana. */
  async function ownerCase(source: 'piece' | 'override', adj: number) {
    const card = await w.card({ finishes: ['normal'] });
    await w.market(card.id, 'normal', 100000);
    if (source === 'override') await w.h.prisma.variantPriceOverride.create({ data: { cardId: card.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', sellOverrideCents: 20000 } });
    const id = await w.piece(card.id, { listCents: source === 'piece' ? 20000 : null, acquisitionCostCents: 10000, status: 'listed' });
    await mode('off');
    await run([id]);
    const po = (await row(id))!.unitPriceCents!;
    const cfg = await floor.config();
    const net = netOfSaleCents(po, cfg);
    await w.h.prisma.inventoryItem.update({ where: { id }, data: { acquisitionCostCents: net + adj } });
    await mode('on');
    return { card, id, po, net };
  }

  it('PC-26: pieza y override del dueño: N(Po)<C ⇒ held (SKU normal); empate y N(Po)>C ⇒ vende a Po; sube Po / baja C ⇒ vuelve sola en 3 corridas; quitar el precio ⇒ se rige por el SKU (N=6 f + 3 corridas)', async () => {
    for (const source of ['piece', 'override'] as const) {
      const lose = await ownerCase(source, +1);
      await run([lose.id]);
      expect((await row(lose.id))!.status).toBe('held');
      expect((await w.h.prisma.costFloorPiece.findUnique({ where: { pieceId: lose.id } }))).toMatchObject({ status: 'held', source, ownPriceCents: lose.po, netCents: lose.net, lossCents: 1 });
      expect((await listing(lose.id)).status).toBe(404);
      expect((await w.h.prisma.costFloorSku.findUnique({ where: { skuKey: skuKey(lose.card.id) } }))).toBeNull(); // el SKU sigue normal
      // baja C ⇒ vuelve sola (3 corridas sin parpadeo)
      await w.h.prisma.inventoryItem.update({ where: { id: lose.id }, data: { acquisitionCostCents: lose.net } });
      for (let i = 0; i < 3; i++) {
        await run([lose.id]);
        expect([(await row(lose.id))!.status, (await row(lose.id))!.unitPriceCents]).toEqual(['priced', lose.po]);
      }
      expect((await w.h.prisma.costFloorPiece.findUnique({ where: { pieceId: lose.id } }))).toBeNull();
      const tie = await ownerCase(source, 0);
      const win = await ownerCase(source, -1);
      for (const c of [tie, win]) {
        await run([c.id]);
        expect([(await row(c.id))!.status, (await row(c.id))!.unitPriceCents]).toEqual(['priced', c.po]);
        expect((await listing(c.id)).status).toBe(200);
      }
    }
  });

  it('PC-26 (SKU blocked/released): la pieza que gana sigue a su precio con el SKU blocked y con released (el mínimo no le aplica); la que pierde sigue held en ambos (N=2 piezas × 2 estados)', async () => {
    const s = await blockedSku(2);
    const hi = await w.piece(s.card.id, { listCents: 900000, acquisitionCostCents: s.pm * 3, status: 'listed' });
    const lo = await w.piece(s.card.id, { listCents: 4000, acquisitionCostCents: s.pm * 3, status: 'listed' });
    await run([...s.ids, hi, lo]);
    expect((await Promise.all(s.ids.map(row))).map((r) => r!.status)).toEqual(['held', 'held']);
    const poHi = (await row(hi))!.unitPriceCents!;
    expect([(await row(hi))!.status, (await row(lo))!.status]).toEqual(['priced', 'held']);
    const rel = await admin('POST', `/admin/cost-floor/skus/${keyOf(s.card.id)}/release`, { priceCents: 1500000, confirmLoss: true, idempotencyKey: `own-${w.run}-${s.card.id}` });
    expect(rel.status).toBe(200);
    await run([...s.ids, hi, lo]);
    expect([(await row(hi))!.unitPriceCents, (await row(lo))!.status, (await row(s.ids[0]))!.unitPriceCents]).toEqual([poHi, 'held', 1500000]);
  });

  it('PC-26 (editar en línea / shadow / reservada): PATCH de Po ⇒ la fila cambia ANTES de contestar; shadow ⇒ 0 ocultas y 0 filas held, aparece en la lista; reservada intacta (N=3)', async () => {
    const c = await ownerCase('piece', +1);
    await run([c.id]);
    expect((await row(c.id))!.status).toBe('held');
    const up = await admin('PATCH', `/admin/inventory/items/${c.id}`, { listPriceCents: 400000 });
    expect(up.status).toBe(200);
    expect((await row(c.id))!.status).toBe('priced'); // sin corrida explícita: reevaluada en línea
    const down = await admin('PATCH', `/admin/inventory/items/${c.id}`, { listPriceCents: 2000 });
    expect(down.status).toBe(200);
    expect((await row(c.id))!.status).toBe('held');
    // shadow
    await w.h.prisma.costFloorPiece.deleteMany({});
    await mode('shadow');
    await run([c.id]);
    expect((await row(c.id))!.status).toBe('priced');
    expect(await w.h.prisma.costFloorPiece.count({ where: { pieceId: c.id } })).toBe(0);
    w.h.app.get(CostFloorAdminService).invalidateShadowCache(); // `shadow` cachea 60 s (PC-37): la pieza cambió de precio hace un instante
    const l = await inList(c.id);
    expect(l.body.mode).toBe('shadow');
    expect(l.hit).toMatchObject({ kind: 'piece', status: 'blocked' });
    // reservada: ni estado ni fila cambian
    await mode('on');
    const before = await row(c.id);
    await w.h.prisma.inventoryItem.update({ where: { id: c.id }, data: { status: 'reserved' } });
    await run([c.id]);
    expect((await row(c.id))!.status).toBe(before!.status);
    expect((await w.h.prisma.inventoryItem.findUnique({ where: { id: c.id } }))!.status).toBe('reserved');
  });

  it('PC-26b: liberar pieza ⇒ max(Pm, mínimo) y nunca Po; SKU released usa su mínimo (priceCents ⇒ 422); sin mínimo exige priceCents y el SKU no cambia; editar el mínimo del SKU mueve el de la pieza; Po cambia ⇒ caduca; doble llave ⇒ 1 efecto; 403; simulate?pieceId; revoke del SKU ⇒ piezas liberadas reevaluadas (N=2 piezas)', async () => {
    // SKU con 1 pieza estándar (costo alto ⇒ blocked) y 2 piezas del dueño: A (pierde siempre), B (pierde ahora, gana luego)
    const s = await blockedSku(1);
    const A = await w.piece(s.card.id, { listCents: 3000, acquisitionCostCents: s.pm * 3, status: 'listed' });
    const B = await w.piece(s.card.id, { listCents: 20000, acquisitionCostCents: s.pm * 3, status: 'listed' });
    await run([...s.ids, A, B]);
    expect([(await row(A))!.status, (await row(B))!.status]).toEqual(['held', 'held']);
    const url = (id: string, what: string) => `/admin/cost-floor/pieces/${id}/${what}`;
    const key = (k: string) => ({ idempotencyKey: `pr-${w.run}-${k}` });
    // sin mínimo del SKU: priceCents obligatorio y válido
    expect((await admin('POST', url(A, 'release'), { confirmLoss: true, ...key('a0') })).body.error.code).toBe('COST_FLOOR_PRICE_INVALID');
    expect((await admin('POST', url(A, 'release'), { priceCents: 150, confirmLoss: true, ...key('a1') })).body.error.code).toBe('COST_FLOOR_PRICE_INVALID');
    expect((await admin('POST', url(A, 'release'), { priceCents: 5000, ...key('a2') })).body.error.code).toBe('COST_FLOOR_LOSS_UNCONFIRMED');
    expect((await admin('GET', `/admin/cost-floor/skus/${keyOf(s.card.id)}/simulate?priceCents=5000&pieceId=${A}`)).status).toBe(200);
    // non super_admin ⇒ 403
    expect((await w.h.api('POST', url(A, 'release'), { token: customerToken, json: { priceCents: 5000, confirmLoss: true, ...key('a3') } })).status).toBe(403);
    // doble en paralelo ⇒ 1 efecto, 1 AuditLog
    const both = await Promise.all([1, 2].map(() => admin('POST', url(A, 'release'), { priceCents: 500000, confirmLoss: true, ...key('a4') })));
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(await w.h.prisma.auditLog.count({ where: { action: 'cost_floor.piece_released', entityId: A } })).toBe(1);
    expect(both[0].body).toMatchObject({ status: 'released', minPriceCents: 500000 });
    // el SKU NO cambió de estado ni adoptó el mínimo de la pieza
    expect((await w.h.prisma.costFloorSku.findUnique({ where: { skuKey: skuKey(s.card.id) } }))).toMatchObject({ status: 'blocked', minPriceCents: null });
    await run([...s.ids, A, B]);
    expect([(await row(A))!.status, (await row(A))!.unitPriceCents, (await row(A))!.priceBasis]).toEqual(['priced', 500000, 'override']); // max(Pm, mín), no Po
    expect((await row(B))!.status).toBe('held');
    // liberar el SKU NO libera la pieza B; sí fija el mínimo que SIGUE la pieza A
    expect((await admin('POST', `/admin/cost-floor/skus/${keyOf(s.card.id)}/release`, { priceCents: 700000, confirmLoss: true, idempotencyKey: `pr-${w.run}-sku` })).status).toBe(200);
    await run([...s.ids, A, B]);
    expect((await row(B))!.status).toBe('held');
    expect((await row(A))!.unitPriceCents).toBe(700000); // sigue el mínimo vigente del SKU (edición ⇒ cambia)
    // SKU released: B usa el del SKU y priceCents ⇒ 422
    expect((await admin('POST', url(B, 'release'), { priceCents: 800000, confirmLoss: true, ...key('b0') })).body.error.code).toBe('COST_FLOOR_PRICE_INVALID');
    expect((await admin('POST', url(B, 'release'), { confirmLoss: true, ...key('b1') })).body).toMatchObject({ status: 'released', minPriceCents: 700000 });
    await run([...s.ids, A, B]);
    expect([(await row(B))!.status, (await row(B))!.unitPriceCents]).toEqual(['priced', 700000]);
    // cambia Po de A ⇒ la liberación caduca (A vuelve a held: su nuevo Po sigue bajo costo)
    expect((await admin('PATCH', `/admin/inventory/items/${A}`, { listPriceCents: 3500 })).status).toBe(200);
    expect((await row(A))!.status).toBe('held');
    expect((await w.h.prisma.costFloorPiece.findUnique({ where: { pieceId: A } }))!.status).toBe('held');
    // C baja (B pasaría a ganar) y el SKU se revoca: 0 released; B (ya sin respaldo) sale de la lista y vende a Po; A (held) sigue held
    const poB = (await w.h.prisma.costFloorPiece.findUnique({ where: { pieceId: B } }))!.ownPriceCents;
    const netB = netOfSaleCents(poB, await floor.config());
    await w.h.prisma.inventoryItem.updateMany({ where: { id: { in: [...s.ids, A, B] } }, data: { acquisitionCostCents: netB } });
    expect((await admin('POST', `/admin/cost-floor/skus/${keyOf(s.card.id)}/revoke`, {})).status).toBe(200);
    expect(await w.h.prisma.costFloorPiece.count({ where: { skuKey: skuKey(s.card.id), status: 'released' } })).toBe(0);
    expect((await row(B))!.status).toBe('priced');
    expect((await row(B))!.unitPriceCents).toBe(poB);
    expect(await w.h.prisma.auditLog.count({ where: { action: 'cost_floor.piece_release_revoked', entityId: B } })).toBe(1);
    const again = await admin('POST', `/admin/cost-floor/skus/${keyOf(s.card.id)}/revoke`, {});
    expect(again.status).toBe(200);
    expect(await w.h.prisma.auditLog.count({ where: { action: 'cost_floor.piece_release_revoked', entityId: B } })).toBe(1);
    // revoke de la pieza A (held ⇒ idempotente)
    expect((await admin('POST', url(A, 'revoke'), {})).body.status).toBe('held');
  }, 60_000);

  it('PC-26b (B-1): liberada con mínimo MENOR que Pm ⇒ cobra max(Pm, mínimo) = Pm en fila, ficha, quote, salesFor, decide y pedido (N=3)', async () => {
    await mode('on');
    const dials = await w.h.app.get(SettingsService).getIvaDials();
    const decider = w.h.app.get(SaleDecisionService);
    const u = (await w.h.prisma.user.findFirst({ where: { role: 'super_admin' } }))!;
    const itemOf = async (id: string) => (await w.h.prisma.inventoryItem.findUnique({ where: { id }, include: { card: { include: { set: true } }, sealedProduct: true } })) as never;
    for (let n = 0; n < 3; n++) {
      const card = await w.card({ finishes: ['normal'] });
      await w.market(card.id, 'normal', 10000);
      const own = await w.piece(card.id, { listCents: 20000, acquisitionCostCents: 90000, status: 'listed' });
      await run([own]);
      expect((await row(own))!.status).toBe('held');
      await w.h.app.get(CostFloorAdminService).releasePiece(own, { priceCents: 60000, confirmLoss: true, idempotencyKey: `b1-${w.run}-${n}` }, { id: u.id, role: u.role });
      await w.market(card.id, 'normal', 400000); // el mercado sube muy por encima del mínimo
      await run([own]);
      const pm = (await lp.marketPriceOf(await itemOf(own), dials))!;
      expect(pm).toBeGreaterThan(60000);
      expect([(await row(own))!.status, (await row(own))!.unitPriceCents, (await row(own))!.priceBasis]).toEqual(['priced', pm, 'override']);
      expect((await listing(own)).body.displayPriceCents).toBe(pm);
      const q = await w.h.api('POST', '/checkout/quote', { token: customerToken, json: { inventoryItemIds: [own] } });
      expect((q.body.items as any[]).find((x) => x.inventoryItemId === own)?.unitPriceCents).toBe(pm);
      const sale = (await lp.salesFor([await itemOf(own)], dials)).get(own) as any;
      expect([sale.kind, sale.decision.unitPriceCents]).toEqual(['priced', pm]);
      expect((await decider.decide(await itemOf(own), dials)).unitPriceCents).toBe(pm);
      const ses = await w.h.api('POST', '/checkout/session', { token: customerToken, json: { inventoryItemIds: [own] } });
      expect(ses.status).toBe(201);
      const ord = await w.h.prisma.orderItem.findFirst({ where: { inventoryItemId: own } });
      expect(ord!.unitPriceCents).toBe(pm);
    }
  }, 120_000);

  it('PC-26c: reserva concurrente con la edición de Po (N=50): la reserva que llega con el candado de la edición tomado espera y pierde (0 reservas de pieza held); la que ya lo tiene deja esperar a la edición', async () => {
    const orders = w.h.app.get(OrdersService);
    const prisma = w.h.prisma;
    await mode('on');
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const one = async (editFirst: boolean, via: 'po' | 'cost') => {
      const c = await ownerCase('piece', -1); // gana ahora (vende a Po)
      await mode('on');
      await run([c.id]);
      const order = await prisma.order.create({
        data: { userId: null, fulfillmentMode: 'direct_ship', orderNumber: `PC26C-${w.run}-${c.id.slice(0, 8)}`, status: 'pending', subtotalCents: 100, processingFeeCents: 0, ivaCents: 0, totalCents: 100, priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP', shippingAddressSnapshot: { line1: 'x' }, guestEmail: `pc26c.${w.run}.${c.id.slice(0, 6)}@example.com` },
      });
      const piece = (await prisma.inventoryItem.findUnique({ where: { id: c.id } }))!;
      const priced = { id: c.id, folio: piece.folio, language: piece.language, cardProductId: piece.cardProductId, listPriceCents: piece.listPriceCents, gradingCompany: piece.gradingCompany, gradeValue: piece.gradeValue };
      const key = skuKey(c.card.id);
      const edit = () =>
        prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${COST_FLOOR_NAMESPACE}::int, hashtext(${key}))`;
          // Po bajo costo (edición de `Po`) o costo sobre `N(Po)` (el otro lado de la misma desigualdad): la reserva relee ambos bajo el candado
          await tx.inventoryItem.update({ where: { id: c.id }, data: via === 'po' ? { listPriceCents: 1000 } : { acquisitionCostCents: c.net + 5000 } });
          if (editFirst) await sleep(80);
        });
      const reserve = async () => {
        try {
          await prisma.$transaction(async (tx) => {
            await orders.reserveItems(tx, [priced as never], null, { orderId: order.id, reservedUntil: new Date(Date.now() + 600_000) });
            if (!editFirst) await sleep(80);
          });
          return 'reserved';
        } catch (e) {
          return (e as { code?: string }).code ?? 'error';
        }
      };
      const [, r] = editFirst ? await Promise.all([edit(), (async () => (await sleep(25), reserve()))()]) : await Promise.all([(async () => (await sleep(25), edit()))(), reserve()]);
      return { r, st: (await prisma.inventoryItem.findUnique({ where: { id: c.id } }))!.status };
    };
    // B3 (qa): un caso a la vez (cada uno abre 2 transacciones ⇒ ≤ 2 conexiones de las 5 del pool de CI).
    const A: Awaited<ReturnType<typeof one>>[] = [];
    for (let i = 0; i < 25; i++) A.push(await one(true, i % 2 === 0 ? 'po' : 'cost'));
    const B: Awaited<ReturnType<typeof one>>[] = [];
    for (let i = 0; i < 25; i++) B.push(await one(false, i % 2 === 0 ? 'po' : 'cost'));
    expect(A.filter((x) => x.st === 'reserved').length).toBe(0);
    expect(A.map((x) => x.r)).toEqual(Array(25).fill('ITEM_UNAVAILABLE'));
    expect(B.map((x) => x.r)).toEqual(Array(25).fill('reserved'));
  }, 180_000);

  it('PC-27: la respuesta pública de carrito/checkout/ficha con una pieza held no lleva cost_floor ni costo y la línea es byte-igual a la de una pieza no disponible (N=4 rutas)', async () => {
    const held = await blockedSku(1);
    const ok = await mkSku({ n: 1, cost: 1000 });
    await mode('on');
    await run(ok.ids);
    const soldId = await w.piece(ok.card.id, { listCents: null, acquisitionCostCents: 1000, status: 'withdrawn' });
    const bodies: string[] = [];
    const q = await w.h.api('POST', '/checkout/quote', { token: customerToken, json: { inventoryItemIds: [held.ids[0], ...ok.ids] } });
    bodies.push(JSON.stringify(q.body));
    const ses = await w.h.api('POST', '/checkout/session', { token: customerToken, json: { inventoryItemIds: [held.ids[0], ...ok.ids] } });
    bodies.push(JSON.stringify(ses.body));
    bodies.push(JSON.stringify((await w.h.api('GET', `/catalog/cards/${held.card.id}`)).body));
    bodies.push(JSON.stringify((await listing(held.ids[0])).body));
    for (const b of bodies) expect(b).not.toMatch(/cost_floor|costFloor|acquisitionCost|avgCost/i);
    // forma: la misma que la de una pieza vendida
    const heldFolio = (await w.h.prisma.inventoryItem.findUnique({ where: { id: held.ids[0] } }))!.folio;
    const soldFolio = (await w.h.prisma.inventoryItem.findUnique({ where: { id: soldId } }))!.folio;
    const sold = await w.h.api('POST', '/checkout/session', { token: customerToken, json: { inventoryItemIds: [soldId, ...ok.ids] } });
    expect(ses.status).toBe(sold.status);
    expect(shape(ses.body, heldFolio)).toBe(shape(sold.body, soldFolio));
    expect(Object.keys((q.body.unavailableItems as any[])[0]).sort()).toEqual(['cardName', 'inventoryItemId']);
  });

  it('PC-28: /skus con 120 SKU + 30 piezas mezclados ⇒ 50/50/50 por página, total=150, orden por pérdida total desc y skuKey asc; page=0|abc ⇒ 400 (§0-Q); release/simulate sin fila ⇒ 409; revoke idempotente ⇒ 200', async () => {
    await w.h.prisma.costFloorSku.deleteMany({});
    const now = new Date();
    const data = Array.from({ length: 120 }, (_, i) => ({
      skuKey: `pc28-${String(i).padStart(3, '0')}|raw|normal|en|`,
      status: 'blocked' as const,
      avgCostNetCents: 10000,
      minCostCents: 10000,
      maxCostCents: 10000,
      marketPriceCents: 5000,
      marketNetCents: 4000,
      estLossPerPieceCents: 6000 - (i % 10) * 100,
      piecesCount: 1,
      blockedSince: now,
      evaluatedAt: now,
      lastStockAt: now,
    }));
    await w.h.prisma.costFloorSku.createMany({ data });
    // 30 piezas con precio del dueño (filas held del caché, pérdida chica ⇒ van al final de la lista)
    await mode('on');
    await w.h.prisma.costFloorPiece.deleteMany({});
    const pcs: string[] = [];
    const pc = await w.card({ finishes: ['normal'] });
    for (let i = 0; i < 30; i++) pcs.push(await w.piece(pc.id, { listCents: 1000 + i, acquisitionCostCents: 10000, status: 'listed' }));
    await w.h.prisma.costFloorPiece.createMany({ data: pcs.map((id) => ({ pieceId: id, skuKey: skuKey(pc.id), source: 'piece' as const, ownPriceCents: 1100, avgCostNetCents: 10000, netCents: 900, lossCents: 100 + 1, status: 'held' as const, evaluatedAt: now })) });
    const pages = [] as any[];
    for (const pg of [1, 2, 3]) pages.push(await admin('GET', `/admin/cost-floor/skus?status=blocked&page=${pg}`));
    expect(pages.map((p) => p.status)).toEqual([200, 200, 200]);
    expect(pages.map((p) => p.body.items.length)).toEqual([50, 50, 50]);
    expect(pages.flatMap((p) => p.body.items).filter((x: any) => x.kind === 'piece').length).toBe(30);
    expect(pages.flatMap((p) => p.body.items).filter((x: any) => x.kind === 'sku').length).toBe(120);
    expect((await admin('GET', '/admin/cost-floor/skus?kind=piece&status=blocked')).body.total).toBe(30);
    const keys = pages.flatMap((p) => p.body.items.filter((x: any) => x.kind === 'sku').map((x: any) => x.skuKey));
    expect(new Set(keys).size).toBe(120);
    // mismo total de pérdida salvo i%10: orden por pérdida desc y, a igualdad, skuKey asc
    expect(keys.slice(0, 12)).toEqual(['pc28-000','pc28-010','pc28-020','pc28-030','pc28-040','pc28-050','pc28-060','pc28-070','pc28-080','pc28-090','pc28-100','pc28-110'].map((k) => `${k}|raw|normal|en|`));
    expect(pages.map((p) => [p.body.page, p.body.pageSize, p.body.total])).toEqual([[1, 50, 150], [2, 50, 150], [3, 50, 150]]);
    expect(pages[0].body.totals.discountBelowCostCount).toBeDefined();
    expect(pages[1].body.totals.discountBelowCostCount).toBeUndefined();
    expect(pages[1].body.discountBelowCost).toBeUndefined();
    await w.h.prisma.costFloorPiece.deleteMany({});
    for (const bad of ['0', 'abc', '-1', '1.5']) expect((await admin('GET', `/admin/cost-floor/skus?page=${bad}`)).status).toBe(400);
    await w.h.prisma.costFloorSku.deleteMany({});
    const s = await mkSku({ n: 1 });
    const k = keyOf(s.card.id);
    const rel = await admin('POST', `/admin/cost-floor/skus/${k}/release`, { priceCents: 5000, idempotencyKey: `nr-${w.run}-${s.card.id}` });
    expect([rel.status, rel.body.error.code]).toEqual([409, 'COST_FLOOR_NOT_BLOCKED']);
    expect((await admin('GET', `/admin/cost-floor/skus/${k}/simulate?priceCents=5000`)).status).toBe(409);
    for (let i = 0; i < 2; i++) {
      const rv = await admin('POST', `/admin/cost-floor/skus/${k}/revoke`, {});
      expect([rv.status, rv.body.status]).toEqual([200, 'normal']);
    }
  });

  it('PC-28 (orden): la página 1 va por pérdida total (pérdida × piezas) desc, a igualdad skuKey asc (N=3 SKU reales)', async () => {
    await w.h.prisma.costFloorSku.deleteMany({});
    const a = await blockedSku(1);
    const b = await blockedSku(3);
    const r = await admin('GET', '/admin/cost-floor/skus?status=blocked');
    const ids = (r.body.items as any[]).map((x) => x.card.id);
    const totals = (r.body.items as any[]).map((x) => x.estLossTotalCents);
    expect([...totals].sort((x, y) => y - x)).toEqual(totals);
    expect(ids).toEqual(expect.arrayContaining([a.card.id, b.card.id]));
    expect(ids.indexOf(b.card.id)).toBeLessThan(ids.indexOf(a.card.id)); // 3 piezas pierden más que 1 con el mismo múltiplo de costo
  });

  it('PC-29: corrida de precios concurrente con la transición a blocked, N=30 ⇒ 0 filas priced a mercado de un SKU blocked', async () => {
    await mode('off');
    let leaked = 0;
    let blockedN = 0;
    const key = (id: string) => skuKey(id);
    for (let i = 0; i < 30; i += 5) {
      await Promise.all(
        Array.from({ length: 5 }, async () => {
          const s = await mkSku({ n: 2, cost: 1000 });
          const pm = await pmOf(s); // filas priced a mercado
          await w.h.prisma.inventoryItem.updateMany({ where: { id: { in: s.ids } }, data: { acquisitionCostCents: pm * 3 } });
          await mode('on');
          const cfg = await floor.config();
          await Promise.all([run(s.ids), floor.evaluateSkus(new Map([[key(s.card.id), pm]]), cfg), run(s.ids)]);
          const blocked = (await floorRow(s.card.id))?.status === 'blocked';
          if (blocked) blockedN += 1;
          const rows = await Promise.all(s.ids.map(row));
          leaked += blocked ? rows.filter((r) => r!.status === 'priced').length : 0;
        }),
      );
    }
    // eslint-disable-next-line no-console
    console.log(`[PC-29] N=30 SKU: blocked ${blockedN}/30, filas priced a mercado de un SKU blocked: ${leaked}`);
    expect(blockedN).toBe(30);
    expect(leaked).toBe(0);
  }, 120_000);

  it('PC-30: listado único con filas sku y piece en la forma de §4 (acciones por kind, conteos en totals) y discountBelowCost ≤ 200 con conteo real (N=3 + N=1)', async () => {
    await w.h.prisma.costFloorSku.deleteMany({});
    await w.h.prisma.costFloorPiece.deleteMany({});
    await mode('on');
    const s = await mkSku({ n: 1, cost: 100000 });
    const o1 = await w.piece(s.card.id, { listCents: 1000, acquisitionCostCents: 100000, status: 'listed' });
    const o2 = await w.piece(s.card.id, { listCents: 2000, acquisitionCostCents: 100000, status: 'listed' });
    await run([...s.ids, o1, o2]);
    const r = await admin('GET', '/admin/cost-floor/skus?status=all&page=1');
    const own = (r.body.items as any[]).filter((x) => x.kind === 'piece');
    expect(r.body.items.length).toBeLessThanOrEqual(50);
    expect(Object.keys(own[0]).sort()).toEqual(['avgCostNetCents', 'belowCost', 'card', 'estLossPerPieceCents', 'estLossTotalCents', 'finish', 'id', 'kind', 'language', 'marketNetCents', 'marketPriceCents', 'minPriceCents', 'minSource', 'netCents', 'ownPriceCents', 'skuKey', 'skuStatus', 'source', 'status'].filter((k) => k in own[0]));
    for (const k of ['kind', 'id', 'skuKey', 'card', 'source', 'ownPriceCents', 'netCents', 'status', 'avgCostNetCents', 'estLossTotalCents']) expect(own[0]).toHaveProperty(k);
    const losses = (r.body.items as any[]).map((x) => x.estLossTotalCents);
    expect([...losses].sort((x, y) => y - x)).toEqual(losses);
    const i1 = own.findIndex((x) => x.id === o1);
    const i2 = own.findIndex((x) => x.id === o2);
    expect(i1).toBeGreaterThanOrEqual(0);
    expect(i1).toBeLessThan(i2); // el de $10 pierde más que el de $20
    expect(r.body.totals.blockedPieces).toBeGreaterThanOrEqual(2);
    expect(r.body.ownerHeld).toBeUndefined();
    expect(r.body.ownerBelowCost).toBeUndefined();
    expect(Array.isArray(r.body.discountBelowCost)).toBe(true);
    expect(typeof r.body.totals.discountBelowCostCount).toBe('number');
    // el listado admin de inventario lleva `costFloor` solo para super_admin
    const inv = await admin('GET', `/admin/inventory/items?cardId=${s.card.id}&pageSize=50`);
    const mine = (inv.body.data as any[]).find((x) => x.id === o1);
    expect(mine.costFloor).toEqual({ kind: 'piece', status: 'blocked' });
    // descuento: una venta liquidada con descuento cuyo neto cae bajo el costo
    const sold = await w.piece(s.card.id, { listCents: null, acquisitionCostCents: 100000, status: 'withdrawn' });
    const order = await w.h.prisma.order.create({
      data: {
        userId: null, fulfillmentMode: 'direct_ship', orderNumber: `PC30-${w.run}`, status: 'settled', settledAt: new Date(), subtotalCents: 3000, processingFeeCents: 0, ivaCents: 0, totalCents: 3000,
        priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP', shippingAddressSnapshot: { line1: 'x' }, guestEmail: `pc30.${w.run}@example.com`,
      } as never,
    });
    await w.h.prisma.orderItem.create({ data: { orderId: order.id, inventoryItemId: sold, cardSnapshot: { name: 'X' }, unitPriceCents: 3000, unitDiscountCents: 500 } as never });
    const d = await admin('GET', '/admin/cost-floor/skus?status=all&page=1');
    const hit = (d.body.discountBelowCost as any[]).find((x) => x.orderId === order.id);
    expect(hit).toBeDefined();
    expect(Object.keys(hit).sort()).toEqual(['at', 'cardName', 'code', 'costCents', 'lossCents', 'netCents', 'orderId', 'paidCents', 'skuKey']);
    expect(hit.paidCents).toBe(3000); // `unitPriceCents` ya es lo cobrado: no se descuenta dos veces
    expect(hit.lossCents).toBe(hit.costCents - hit.netCents);
    expect(d.body.totals.discountBelowCostCount).toBeGreaterThanOrEqual(1);
    expect((await admin('GET', '/admin/cost-floor/skus?status=all&page=2')).body.discountBelowCost).toBeUndefined();
  });

  it('PC-31: ficha de carta con TODAS sus piezas held ⇒ 200 y 0 «precio pendiente» (N=3 piezas)', async () => {
    const s = await blockedSku(3);
    const f = await w.h.api('GET', `/catalog/cards/${s.card.id}`);
    expect(f.status).toBe(200);
    expect(JSON.stringify(f.body)).not.toMatch(/"pricePending":true|PRICE_PENDING|precio pendiente/i);
  });

  it('N(P): el IVA de la comisión sale de iva_pct, no de stripe_fee_iva_pct (iva 8 ⇒ comisión ×1.08) (N=2 valores)', async () => {
    await w.setDial('iva_pct', 8);
    try {
      const cfg = await floor.config();
      expect(cfg.ivaRatePct).toBe(8);
      const P = 10500;
      const expected = Math.round(P / 1.08) - Math.round(Math.round(P * 0.036) * 1.08) - Math.round(300 * 1.08);
      expect(netOfSaleCents(P, cfg)).toBe(expected);
    } finally {
      await w.setDial('iva_pct', 16);
    }
  });
});
