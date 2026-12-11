/**
 * ball-costfloor.e2e-spec.ts — §BALL BALL-24 / CB-9 (docs/API_CONTRACT_BALL.md §5 «deuda aceptada») contra Postgres REAL y la app por HTTP.
 * MIDE si la corrida diaria cubre el SKU VIEJO de `CostFloorSku` (sin `cardProductId`) tras reclasificar una pieza a un patrón:
 *  (a) mientras al SKU viejo le quede ≥ 1 pieza en alcance, la corrida diaria lo reevalúa (piecesCount baja) — cubierto;
 *  (b) si la pieza reclasificada era la ÚLTIMA del SKU viejo, la corrida diaria NO lo toca (ninguna pieza lo nombra): la fila queda hasta la purga por
 *      `lastStockAt` (`COST_FLOOR_PURGE_DAYS`). Sin piezas no hay nada que frenar; se reporta, no se asume. Propiedad: backend.
 */
import { createWshWorld, WshWorld } from './helpers/wishlist-db';
import { costSkuKeyOf } from '../../src/modules/inventory/cost-capture';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { flushStockChanges } from '../../src/modules/pricing/stock-change';

jest.setTimeout(120_000);

let w: WshWorld;
let lp: ListingPriceService;
const cardIds: string[] = [];
let pid = 650_000_000 + Math.floor(Math.random() * 90_000_000);
const NEUTRAL = { iva_pct: 16, iva_transfer_pct: 100, stripe_fee_pct: 0.036, stripe_fee_fixed_cents: 300 };
const oldKey = (cardId: string) => costSkuKeyOf({ cardId, finish: 'reverse_holo', language: 'en', cardProductId: null });
const oldRow = (cardId: string) => w.h.prisma.costFloorSku.findUnique({ where: { skuKey: oldKey(cardId) } });
const reclassify = (itemId: string) => w.h.api<any>('POST', `/admin/inventory/items/${itemId}/pattern`, { token: w.adminToken, json: { pattern: 'poke_ball', expectedCardProductId: null } });

async function sku(n: number) {
  const card = await w.card({ finishes: ['normal', 'reverse_holo'] });
  cardIds.push(card.id);
  await w.market(card.id, 'reverse_holo', 100_000);
  const cp = await w.h.prisma.cardProduct.create({ data: { cardId: card.id, tcgplayerProductId: (pid += 1), kind: 'variant', name: `${card.name} (Poke Ball Pattern)`, finishes: ['holofoil'], pattern: 'poke_ball', patternLabel: 'Poke Ball Pattern' } });
  await w.h.prisma.priceReference.create({
    data: { cardId: card.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', cardProductId: cp.id, source: 'tcgcsv_singles', priceMxnCents: 300_000, priceUsdCents: null, capturedDate: new Date(new Date().toISOString().slice(0, 10)) },
  });
  const ids: string[] = [];
  for (let i = 0; i < n; i++) ids.push(await w.piece(card.id, { listCents: null, finish: 'reverse_holo', acquisitionCostCents: 300_000, status: 'listed' }));
  await lp.run('cost_change', ids);
  return { card, ids };
}

beforeAll(async () => {
  w = await createWshWorld();
  for (const [k, v] of Object.entries(NEUTRAL)) await w.setDial(k, v);
  await w.setDial('cost_floor_mode', 'shadow');
  lp = w.h.app.get(ListingPriceService);
});
afterAll(async () => {
  await w.setDial('cost_floor_mode', 'shadow');
  if (w) {
    // Limpia lo propio: un producto `variant` con piezas vivas de otra suite contamina a `pattern-reclassify` (el job mide TODA la BD).
    const db = w.h.prisma;
    await lp?.idle();
    const items = (await db.inventoryItem.findMany({ where: { cardId: { in: cardIds } }, select: { id: true } })).map((i) => i.id);
    await db.costFloorPiece.deleteMany({ where: { pieceId: { in: items } } });
    await db.costFloorSku.deleteMany({ where: { skuKey: { in: cardIds.map(oldKey) } } });
    await db.listingPrice.deleteMany({ where: { inventoryItemId: { in: items } } });
    await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...items, ...cardIds] } }, { entityId: { in: cardIds.map(oldKey) } }] } });
    await db.inventoryMovement.deleteMany({ where: { itemId: { in: items } } });
    await db.inventoryItem.deleteMany({ where: { id: { in: items } } });
    await db.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
    await db.cardProduct.deleteMany({ where: { cardId: { in: cardIds } } });
  }
  await w?.close();
});

describe('BALL-24 — la corrida diaria y el SKU viejo de CostFloor', () => {
  it('(a) con piezas que le quedan al SKU viejo: reclasificar una deja su fila vieja (deuda ≤ 1 día) y la corrida DIARIA la reevalúa', async () => {
    const s = await sku(3);
    expect(await oldRow(s.card.id)).toMatchObject({ status: 'blocked', piecesCount: 3 });
    const r = await reclassify(s.ids[0]);
    expect([r.status, r.body.to?.finish]).toEqual([200, 'reverse_holo']);
    await flushStockChanges();
    await lp.idle();
    // el SKU NUEVO se recalcula en el acto (`notifyStockChange`); el VIEJO conserva su foto hasta la corrida diaria
    expect((await oldRow(s.card.id))!.piecesCount).toBe(3);
    await lp.run('daily');
    expect(await oldRow(s.card.id)).toMatchObject({ status: 'blocked', piecesCount: 2 });
  });

  it('(b) si era la ÚLTIMA pieza del SKU viejo, la corrida diaria NO toca su fila (queda hasta la purga por `lastStockAt`)', async () => {
    const s = await sku(1);
    expect(await oldRow(s.card.id)).toMatchObject({ piecesCount: 1 });
    expect((await reclassify(s.ids[0])).status).toBe(200);
    await flushStockChanges();
    await lp.idle();
    const before = await oldRow(s.card.id);
    await lp.run('daily');
    const after = await oldRow(s.card.id);
    expect(after).not.toBeNull();
    expect(after!.evaluatedAt.getTime()).toBe(before!.evaluatedAt.getTime());
    expect(after!.piecesCount).toBe(1); // foto vieja: ninguna pieza viva la nombra; no frena nada, la barre la purga
  });
});
