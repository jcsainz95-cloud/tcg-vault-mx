/**
 * piso-costo-f0b.e2e-spec.ts — §PISO-COSTO F0b «captura de costo» (API_CONTRACT_MOTOR_PRECIO §F0b) contra la app REAL y Postgres real.
 *
 *  CB-1 alta `compra` sin costo ⇒ 422 `ACQUISITION_COST_REQUIRED` en cada entrada (alta única, lote, graduada; el ajuste «encontrada» no lleva costo en su DTO y queda «desconocido»);
 *       con `0` explícito ⇒ 201 y la pieza queda como REGALO (fuera de «Piezas sin costo»).
 *  CB-3 pieza histórica sin costo/0 sale en la lista; tras PATCH sale de ella, entra al promedio (neto > 0) y `cost_change` queda encolado.
 *  CB-4 PATCH idempotente (misma llave ⇒ 1 `AuditLog`); no `super_admin` ⇒ 403; pieza de cliente ⇒ 404.
 *  CB-5 `zeroCostPieces` por SKU = conteo de la lista por SKU (N ≥ 10 SKU, 0 discrepancias).
 *  CB-6 nada cambia de precios públicos ni de ventas (el costo no entra al precio): el precio del catálogo es el mismo antes y después del PATCH.
 *  (CB-2, buylist sin precio, es unitario: `test/buylist.convert-cost-missing.spec.ts`.)
 */
import { createWshWorld, WshWorld } from './helpers/wishlist-db';
import { costSkuKeyOf, skuCostStats, zeroCostPiecesBySku } from '../../src/modules/inventory/cost-capture';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';

let w: WshWorld;
const code = (r: { status: number; body: any }) => `${r.status}:${r.body?.error?.code ?? ''}`;

beforeAll(async () => {
  w = await createWshWorld();
});
afterAll(async () => {
  await w?.close();
});

const missing = async (page = 1) => (await w.h.api('GET', `/admin/inventory/missing-cost?page=${page}`, { token: w.adminToken })).body;
/** TODAS las páginas de la lista (la BD de pruebas es persistente: la lista global crece entre corridas, 50 por página). */
const allMissing = async (): Promise<any[]> => {
  const out: any[] = [];
  for (let page = 1; ; page++) {
    const r = await missing(page);
    out.push(...r.items);
    if (page * 50 >= r.total) return out;
  }
};

describe('CB-1 — alta de COMPRA sin costo ⇒ 422; con 0 explícito ⇒ 201 (regalo)', () => {
  let cardId: string;
  beforeAll(async () => {
    cardId = (await w.card({ finishes: ['normal'] })).id;
  });
  const post = (path: string, json: unknown) => w.h.api('POST', path, { token: w.adminToken, json });
  const single = (over: Record<string, unknown> = {}) => ({ cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal', acquisitionType: 'compra', ...over });

  it('entrada 1 · alta única (raw): sin costo ⇒ 422; con 0 ⇒ 201 y costExplicit; con 5000 ⇒ 201', async () => {
    const before = await w.h.prisma.inventoryItem.count({ where: { cardId } });
    expect(code(await post('/admin/inventory/items', single()))).toBe('422:ACQUISITION_COST_REQUIRED');
    expect(await w.h.prisma.inventoryItem.count({ where: { cardId } })).toBe(before);
    const gift = await post('/admin/inventory/items', single({ acquisitionCostCents: 0 }));
    expect(gift.status).toBe(201);
    const row = await w.h.prisma.inventoryItem.findFirstOrThrow({ where: { cardId }, orderBy: { createdAt: 'desc' } });
    expect({ cost: row.acquisitionCostCents, explicit: row.costExplicit }).toEqual({ cost: 0, explicit: true });
    expect((await post('/admin/inventory/items', single({ acquisitionCostCents: 5000 }))).status).toBe(201);
  });

  it('entrada 2 · alta por lote (master set / modal admin): la línea sin costo falla sola; la de 0 pasa', async () => {
    const r = await post('/admin/inventory/items/batch', {
      batchKey: `cb1-${w.run}`,
      items: [single(), single({ acquisitionCostCents: 0 }), single({ acquisitionCostCents: 7000 })],
    });
    expect(r.status).toBe(200);
    expect(r.body.results.map((x: any) => (x.ok ? 'ok' : x.error.code))).toEqual(['ACQUISITION_COST_REQUIRED', 'ok', 'ok']);
  });

  it('entrada 3 · graduada: sin costo ⇒ 422; con 0 ⇒ 201', async () => {
    const g = (over: Record<string, unknown> = {}) => single({ productType: 'graded', rawCondition: undefined, gradingCompany: 'PSA', gradeValue: '9', certNumber: `C${w.run}`, ...over });
    expect(code(await post('/admin/inventory/items', g()))).toBe('422:ACQUISITION_COST_REQUIRED');
    // ⛔ sin referencia graduada el alta de COMPRA no necesita mercado: solo costo.
    expect((await post('/admin/inventory/items', g({ acquisitionCostCents: 0 }))).status).toBe(201);
  });

  it('ajuste «encontrada» (no es alta de compra: su DTO no lleva costo): sigue creando la pieza y nace «costo desconocido» en la lista', async () => {
    const r = await post('/admin/inventory/adjustments', { reason: 'encontrada', item: single({ qty: 1 }) });
    expect(r.status).toBe(201);
    const ids: string[] = r.body.data?.inventoryItemIds ?? r.body.inventoryItemIds;
    expect((await allMissing()).map((i: any) => i.itemId)).toContain(ids[0]);
  });

  it('aportación y buylist (que calculan su costo) NO se tocan: la aportación sigue sin teclear costo', async () => {
    await w.market(cardId, 'normal', 10000);
    const r = await post('/admin/inventory/items', single({ acquisitionType: 'aportacion_en_especie', acquisitionPct: 70 }));
    expect(r.status).toBe(201);
  });

  it('el regalo (0 explícito) NO está en «Piezas sin costo»; el 0 histórico sí', async () => {
    const hist = await w.piece(cardId, { acquisitionCostCents: 0, status: 'in_stock' }); // costExplicit = false (default)
    const gift = await w.h.prisma.inventoryItem.findFirstOrThrow({ where: { cardId, acquisitionCostCents: 0, costExplicit: true } });
    const ids = (await allMissing()).map((i: any) => i.itemId);
    expect(ids).toContain(hist);
    expect(ids).not.toContain(gift.id);
  });
});

describe('CB-3 / CB-4 — lista «Piezas sin costo» y PATCH del costo', () => {
  const patch = (id: string, json: unknown, token = w.adminToken) => w.h.api('PATCH', `/admin/inventory/${id}/cost`, { token, json });

  it('CB-3: sale en la lista (sin costo y con 0 histórico); tras PATCH sale, entra al promedio con su NETO y `cost_change` queda encolado', async () => {
    const c = await w.card({ finishes: ['normal'] });
    const a = await w.piece(c.id, { acquisitionCostCents: null, acquisitionCostIvaCents: 0 });
    const b = await w.piece(c.id, { acquisitionCostCents: 0 });
    const sib = await w.piece(c.id, { acquisitionCostCents: 8000 });
    let ids = (await allMissing()).map((i: any) => i.itemId);
    expect(ids).toEqual(expect.arrayContaining([a, b]));
    expect(ids).not.toContain(sib);
    const item = (await allMissing()).find((i: any) => i.itemId === a);
    expect(item).toMatchObject({ card: { id: c.id, name: c.name }, finish: 'normal', language: 'en', condition: 'NM', source: 'compra', currentCostCents: null });
    expect(typeof item.acquiredAt).toBe('string');

    const stats = async () => skuCostStats(await w.h.prisma.inventoryItem.findMany({ where: { cardId: c.id } }));
    // antes: solo la pieza con costo entra al promedio; a (NULL) y b (0 histórico) son «costo desconocido».
    expect(await stats()).toEqual({ avgCostNetCents: 8000, minCostCents: 8000, maxCostCents: 8000, piecesCount: 1, zeroCostPieces: 2 });
    const lp = w.h.app.get(ListingPriceService);
    const enq = jest.spyOn(lp, 'enqueueWhere');
    const r = await patch(a, { costCents: 11600, idempotencyKey: `cb3-${w.run}-a` });
    expect(r.status).toBe(200);
    // IVA 16 %: base = round(11600/1.16) = 10000 ⇒ neto 10000 (mismo cálculo del alta).
    expect(r.body).toMatchObject({ itemId: a, costCents: 11600, netCostCents: 10000, previous: { costCents: null, ivaCents: 0 } });
    const row = await w.h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: a } });
    expect({ cost: row.acquisitionCostCents, iva: row.acquisitionCostIvaCents, explicit: row.costExplicit }).toEqual({ cost: 11600, iva: 1600, explicit: true });
    ids = (await allMissing()).map((i: any) => i.itemId);
    expect(ids).not.toContain(a);
    // entra al promedio con su NETO (10000): C = round((8000 + 10000)/2) = 9000 y el hueco baja a 1.
    expect(await stats()).toEqual({ avgCostNetCents: 9000, minCostCents: 8000, maxCostCents: 10000, piecesCount: 2, zeroCostPieces: 1 });
    // `cost_change` del SKU: alcance = las piezas en existencia del MISMO SKU (a, b, sib).
    expect(enq).toHaveBeenCalledTimes(1);
    const [trigger, where] = enq.mock.calls[0] as [string, any];
    expect(trigger).toBe('cost_change');
    expect(where).toMatchObject({ cardId: c.id, finish: 'normal', language: 'en', cardProductId: null, productType: 'raw' });
    await lp.idle();
    expect(await w.h.prisma.listingPriceRun.count({ where: { trigger: 'cost_change' } })).toBeGreaterThanOrEqual(1);
    enq.mockRestore();
    // `0` con `explicitZero` ⇒ regalo confirmado: sale de la lista; `0` a secas NO.
    expect((await patch(b, { costCents: 0, idempotencyKey: `cb3-${w.run}-b0` })).status).toBe(200);
    expect((await allMissing()).map((i: any) => i.itemId)).toContain(b);
    expect((await patch(b, { costCents: 0, explicitZero: true, idempotencyKey: `cb3-${w.run}-b1` })).status).toBe(200);
    expect((await allMissing()).map((i: any) => i.itemId)).not.toContain(b);
  });

  it('CB-4: misma `idempotencyKey` ⇒ 1 efecto y 1 AuditLog (réplica = misma respuesta; también en paralelo)', async () => {
    const c = await w.card({ finishes: ['normal'] });
    const id = await w.piece(c.id, { acquisitionCostCents: null });
    const key = `cb4-${w.run}`;
    const rs = await Promise.all([1, 2, 3, 4].map(() => patch(id, { costCents: 5800, idempotencyKey: key })));
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(rs.map((r) => JSON.stringify(r.body))).toEqual(Array(4).fill(JSON.stringify(rs[0].body)));
    const logs = await w.h.prisma.auditLog.findMany({ where: { action: 'inventory.cost_set', entityId: id } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ actorRole: 'super_admin', before: { costCents: null }, entityType: 'InventoryItem' });
    // otra llave = otra captura (corrige el costo): 2 logs.
    expect((await patch(id, { costCents: 6000, idempotencyKey: `${key}-2` })).status).toBe(200);
    expect(await w.h.prisma.auditLog.count({ where: { action: 'inventory.cost_set', entityId: id } })).toBe(2);
  });

  it('CB-4: no super_admin ⇒ 403 (operador y cliente) y 401 sin sesión; la lista igual', async () => {
    const c = await w.card({ finishes: ['normal'] });
    const id = await w.piece(c.id, { acquisitionCostCents: null });
    const cust = await w.customer();
    for (const token of [w.operatorToken, cust.token]) {
      expect((await patch(id, { costCents: 100, idempotencyKey: `x-${w.run}` }, token)).status).toBe(403);
      expect((await w.h.api('GET', '/admin/inventory/missing-cost', { token })).status).toBe(403);
    }
    expect((await w.h.api('GET', '/admin/inventory/missing-cost')).status).toBe(401);
    const row = await w.h.prisma.inventoryItem.findUniqueOrThrow({ where: { id } });
    expect(row.acquisitionCostCents).toBeNull();
  });

  it('CB-4: pieza de cliente (bóveda) ⇒ 404 y no se toca; inexistente ⇒ 404; pieza vendida ⇒ 409 (el COGS no se reescribe)', async () => {
    const cust = await w.customer();
    const c = await w.card({ finishes: ['normal'] });
    const own = await w.piece(c.id, { ownerType: 'customer', ownerUserId: cust.id, ownershipStatus: 'settled', status: 'in_custody', acquisitionCostCents: null } as never);
    expect(code(await patch(own, { costCents: 500, idempotencyKey: `c-${w.run}-1` }))).toBe('404:NOT_FOUND');
    expect((await w.h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: own } })).acquisitionCostCents).toBeNull();
    expect(code(await patch('no-existe', { costCents: 500, idempotencyKey: `c-${w.run}-2` }))).toBe('404:NOT_FOUND');
    const sold = await w.piece(c.id, { status: 'shipped', acquisitionCostCents: 1000 });
    expect(code(await patch(sold, { costCents: 500, idempotencyKey: `c-${w.run}-3` }))).toBe('409:CONFLICT');
    expect(await w.h.prisma.auditLog.count({ where: { action: 'inventory.cost_set', entityId: { in: [own, sold] } } })).toBe(0);
    // las piezas de cliente jamás están en la lista
    expect((await allMissing()).map((i: any) => i.itemId)).not.toContain(own);
  });

  it('entrada inválida ⇒ 400 (class-validator): costo negativo, fraccionario, sin llave', async () => {
    const c = await w.card({ finishes: ['normal'] });
    const id = await w.piece(c.id, { acquisitionCostCents: null });
    for (const body of [{ costCents: -1, idempotencyKey: 'k' }, { costCents: 10.5, idempotencyKey: 'k' }, { costCents: 100 }, { costCents: 100, ivaCents: 200, idempotencyKey: 'k2' }]) {
      const r = await patch(id, body);
      expect([400, 422]).toContain(r.status);
    }
    expect((await w.h.prisma.inventoryItem.findUniqueOrThrow({ where: { id } })).acquisitionCostCents).toBeNull();
  });
});

describe('CB-5 — `zeroCostPieces` por SKU = conteo de la lista por SKU (N ≥ 10 SKU)', () => {
  it('≥ 10 SKU (cartas × acabados) con huecos variados: 0 discrepancias', async () => {
    const cards = [];
    for (let i = 0; i < 6; i++) cards.push(await w.card({ finishes: ['normal', 'reverse_holo'] }));
    const expected = new Map<string, number>();
    let n = 0;
    for (const [i, c] of cards.entries()) {
      for (const finish of ['normal', 'reverse_holo'] as const) {
        const holes = (i + (finish === 'normal' ? 1 : 2)) % 4; // 0..3 piezas sin costo por SKU
        for (let k = 0; k < holes; k++) {
          await w.piece(c.id, { finish, acquisitionCostCents: k % 2 === 0 ? null : 0 });
          n++;
        }
        await w.piece(c.id, { finish, acquisitionCostCents: 9000 }); // con costo: no cuenta
        await w.piece(c.id, { finish, acquisitionCostCents: 0, costExplicit: true }); // regalo: no cuenta
        await w.piece(c.id, { finish, acquisitionCostCents: null, status: 'shipped' }); // vendida: no cuenta
        if (holes > 0) expected.set(costSkuKeyOf({ cardId: c.id, finish, language: 'en', cardProductId: null }), holes);
      }
    }
    expect(expected.size).toBeGreaterThanOrEqual(10);
    // la lista completa (todas las páginas) agrupada por SKU
    const ours = new Set(cards.map((c) => c.id));
    const fromList = new Map<string, number>();
    let seen = 0;
    for (let page = 1; ; page++) {
      const r = await missing(page);
      for (const it of r.items) {
        if (!ours.has(it.card.id)) continue;
        const k = costSkuKeyOf({ cardId: it.card.id, finish: it.finish, language: it.language, cardProductId: null });
        fromList.set(k, (fromList.get(k) ?? 0) + 1);
        seen++;
      }
      if (page * 50 >= r.total) break;
    }
    const panel = await zeroCostPiecesBySku(w.h.prisma as never);
    const panelOurs = new Map([...panel].filter(([k]) => ours.has(k.split('|')[0])));
    const diffs = [...new Set([...expected.keys(), ...fromList.keys(), ...panelOurs.keys()])].filter(
      (k) => !(expected.get(k) === fromList.get(k) && fromList.get(k) === panelOurs.get(k)),
    );
    // eslint-disable-next-line no-console
    console.log(`[CB-5] ${expected.size} SKU · ${n} piezas sin costo sembradas · ${seen} en la lista · ${diffs.length} discrepancias`);
    expect(seen).toBe(n);
    expect(diffs).toEqual([]);
  });
});

describe('CB-6 — el costo no mueve precios públicos ni ventas', () => {
  it('el precio del catálogo de una pieza es idéntico antes y después de capturarle costo', async () => {
    const c = await w.card({ finishes: ['normal'] });
    await w.market(c.id, 'normal', 120000);
    const id = await w.piece(c.id, { listCents: null, acquisitionCostCents: null });
    await w.h.app.get(ListingPriceService).run('manual_price', [id]);
    const before = (await w.h.api('GET', `/catalog/listings/${id}`)).body;
    expect(before.displayPriceCents).toBeGreaterThan(0);
    expect((await w.h.api('PATCH', `/admin/inventory/${id}/cost`, { token: w.adminToken, json: { costCents: 99999999 > 0 ? 500000 : 0, idempotencyKey: `cb6-${w.run}` } })).status).toBe(200);
    await w.h.app.get(ListingPriceService).idle();
    const after = (await w.h.api('GET', `/catalog/listings/${id}`)).body;
    expect(after.displayPriceCents).toBe(before.displayPriceCents);
    expect(await w.h.prisma.listingPrice.findUnique({ where: { inventoryItemId: id } })).toMatchObject({ status: 'priced' });
  });
});
