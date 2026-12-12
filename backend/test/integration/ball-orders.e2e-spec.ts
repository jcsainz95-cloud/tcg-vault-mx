/**
 * ball-orders.e2e-spec.ts — §BALL CB-5 / BALL-12 (docs/API_CONTRACT_BALL.md §1, §4) contra Postgres REAL y la app por HTTP: el checkout (cuenta e invitado)
 * CONGELA el patrón en `OrderItem.patternCode/patternLabel`; las lecturas de pedido (cliente, invitado, admin) lo leen de ahí y NO de la pieza viva:
 * reclasificar la pieza después de vender no cambia el pedido. Una línea sin patrón queda con las columnas en `null`. Propiedad: backend.
 */
import { randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';

jest.setTimeout(120_000);

const ADDRESS = {
  line1: 'Av. Reforma 100', line2: 'Depto 3', neighborhood: 'Juárez', city: 'Ciudad de México', state: 'CDMX', postalCode: '06600', country: 'MX', phone: '5512345678',
  recipientFirstName: 'Juan', recipientLastName: 'Pérez López',
};

type Line = { inventoryItemId: string; unitPriceCents: number; version: { key: string; language: string; stamp: unknown; pattern: { code: string; label: string } | null }; finishLabel: string };

describe('E2E — §BALL-12 el pedido congela el patrón', () => {
  let h: E2EHarness;
  let customer: string;
  let admin: string;
  let lp: ListingPriceService;
  const run = randomUUID().slice(0, 8);
  const pid = 600_000_000 + Math.floor(Math.random() * 90_000_000);
  let setId: string;
  let cardId: string;
  let cpId: string;
  let shelf: string | null;
  let seq = 0;
  const today = () => new Date(new Date().toISOString().slice(0, 10));

  async function item(data: Record<string, unknown> = {}) {
    seq += 1;
    return h.prisma.inventoryItem.create({
      data: {
        folio: `BOD-${run}-${seq}`, cardId, productType: 'raw', rawCondition: 'NM', finish: 'reverse_holo', ownerType: 'platform', status: 'listed',
        acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date(), locationId: shelf, ...data,
      },
    });
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    customer = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    lp = h.app.get(ListingPriceService);
    shelf = (await h.prisma.vaultLocation.findFirst({ where: { zone: 'platform_stock', isActive: true } }))?.id ?? null;
    setId = (await h.prisma.cardSet.create({ data: { externalId: `bod-${run}`, name: `Set BOD ${run}` } })).id;
    cardId = (await h.prisma.card.create({ data: { externalId: `bod-${run}-1`, setId, name: `Eevee BOD ${run}`, number: '167', rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal', 'reverse_holo'] } })).id;
    await h.prisma.priceReference.create({ data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'reverse_holo', source: 'manual', priceMxnCents: 6_000, capturedDate: today(), isManualOverride: true, refKind: 'market' } });
    cpId = (await h.prisma.cardProduct.create({ data: { cardId, tcgplayerProductId: pid, kind: 'variant', name: `Eevee BOD ${run} (Poke Ball Pattern)`, finishes: ['holofoil'], pattern: 'poke_ball', patternLabel: 'Poke Ball Pattern' } })).id;
    await h.prisma.priceReference.create({ data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', cardProductId: cpId, priceMxnCents: 30_000, priceUsdCents: null, capturedDate: today() } });
  });

  afterAll(async () => {
    if (h) {
      await lp?.idle();
      const ids = (await h.prisma.inventoryItem.findMany({ where: { cardId }, select: { id: true } })).map((i) => i.id);
      const orderIds = (await h.prisma.orderItem.findMany({ where: { inventoryItemId: { in: ids } }, select: { orderId: true } })).map((o) => o.orderId);
      await h.prisma.inventoryItem.updateMany({ where: { id: { in: ids } }, data: { reservedByOrderId: null } });
      await h.prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
      await h.prisma.order.deleteMany({ where: { id: { in: orderIds } } }).catch(() => undefined);
      await h.prisma.inventoryMovement.deleteMany({ where: { itemId: { in: ids } } });
      await h.prisma.inventoryItem.deleteMany({ where: { id: { in: ids } } }).catch(() => undefined);
      await h.prisma.priceReference.deleteMany({ where: { cardId } });
      await h.prisma.cardProduct.deleteMany({ where: { cardId } });
      await h.prisma.card.deleteMany({ where: { id: cardId } }).catch(() => undefined);
      await h.prisma.cardSet.deleteMany({ where: { id: setId } }).catch(() => undefined);
      await h.close();
    }
  });

  it('BALL-12: checkout (cuenta) ⇒ columnas congeladas; la lectura del pedido (cliente y admin) sale de ellas: reclasificar la pieza (pieza y producto) después NO la cambia; la línea sin patrón queda en null', async () => {
    const ball = await item({ cardProductId: pid });
    const plain = await item(); // reverse normal: sin patrón
    await lp.run('manual_price', [ball.id, plain.id]);
    const rows = new Map((await h.prisma.listingPrice.findMany({ where: { inventoryItemId: { in: [ball.id, plain.id] } } })).map((r) => [r.inventoryItemId, r]));
    expect(rows.get(ball.id)!.status).toBe('priced');
    expect(rows.get(ball.id)!.unitPriceCents).toBeGreaterThan(rows.get(plain.id)!.unitPriceCents!);

    const q = await h.api<{ items: Line[] }>('POST', '/checkout/quote', { token: customer, json: { inventoryItemIds: [ball.id, plain.id] } });
    expect(q.status).toBe(200);
    const qLine = q.body.items.find((l) => l.inventoryItemId === ball.id)!;
    expect(qLine.version.pattern).toEqual({ code: 'poke_ball', label: 'Poke Ball Pattern' });
    expect(q.body.items.find((l) => l.inventoryItemId === plain.id)!.version.pattern).toBeNull();

    const s = await h.api<{ orderId: string }>('POST', '/checkout/session', { token: customer, json: { inventoryItemIds: [ball.id, plain.id] }, headers: { 'idempotency-key': `bod-${run}-1` } });
    expect(s.status).toBe(201);
    const ois = new Map((await h.prisma.orderItem.findMany({ where: { orderId: s.body.orderId } })).map((o) => [o.inventoryItemId, o]));
    expect([ois.get(ball.id)!.patternCode, ois.get(ball.id)!.patternLabel, ois.get(ball.id)!.stampType]).toEqual(['poke_ball', 'Poke Ball Pattern', null]);
    expect([ois.get(plain.id)!.patternCode, ois.get(plain.id)!.patternLabel]).toEqual([null, null]);
    expect(ois.get(ball.id)!.unitPriceCents).toBe(rows.get(ball.id)!.unitPriceCents);

    const read = async () => ({
      mine: (await h.api<{ items: Line[] }>('GET', `/orders/${s.body.orderId}`, { token: customer })).body.items,
      adm: (await h.api<{ items: Line[] }>('GET', `/admin/orders/${s.body.orderId}`, { token: admin })).body.items,
    });
    const before = await read();
    for (const items of [before.mine, before.adm]) {
      expect(items.find((l) => l.inventoryItemId === ball.id)!.version.pattern).toEqual({ code: 'poke_ball', label: 'Poke Ball Pattern' });
      expect(items.find((l) => l.inventoryItemId === plain.id)!.version.pattern).toBeNull();
    }
    // Reclasificar DESPUÉS de vender: la pieza vuelve a la reverse normal y el producto cambia de patrón y de rótulo.
    await h.prisma.inventoryItem.update({ where: { id: ball.id }, data: { cardProductId: null, finish: 'normal' } });
    await h.prisma.cardProduct.update({ where: { id: cpId }, data: { pattern: 'master_ball', patternLabel: 'Master Ball Pattern' } });
    const after = await read();
    expect(after).toEqual(before);
    await h.prisma.cardProduct.update({ where: { id: cpId }, data: { pattern: 'poke_ball', patternLabel: 'Poke Ball Pattern' } });
  });

  it('BALL-12: checkout de invitado ⇒ columnas congeladas y el seguimiento (`/orders/guest/track`) lee lo congelado aunque la pieza se reclasifique', async () => {
    const ball = await item({ cardProductId: pid });
    await lp.run('manual_price', [ball.id]);
    const g = await h.api<{ orderId: string; checkoutToken: string }>('POST', '/checkout/guest/session', {
      json: { inventoryItemIds: [ball.id], email: `bod.${run}@example.com`, shippingAddress: ADDRESS, acceptedTerms: true, locale: 'es' },
    });
    expect(g.status).toBe(201);
    const oi = await h.prisma.orderItem.findFirstOrThrow({ where: { orderId: g.body.orderId } });
    expect([oi.patternCode, oi.patternLabel]).toEqual(['poke_ball', 'Poke Ball Pattern']);
    const track = async () => (await h.api<{ items: Line[] }>('POST', '/orders/guest/track', { json: { token: g.body.checkoutToken } })).body.items;
    const before = await track();
    expect(before[0].version.pattern).toEqual({ code: 'poke_ball', label: 'Poke Ball Pattern' });
    await h.prisma.inventoryItem.update({ where: { id: ball.id }, data: { cardProductId: null, finish: 'normal' } });
    expect(await track()).toEqual(before);
  });

  it('CB-5/CB-6 (migración 20270102000000): CHECK de `OrderItem.patternCode/patternLabel` existe y NO hay índice nuevo en `AuditLog` (CB-20, BALL-32)', async () => {
    const idx = await h.prisma.$queryRaw<{ indexdef: string }[]>`SELECT indexdef FROM pg_indexes WHERE tablename = 'AuditLog' AND indexdef LIKE '%("entityId"%'`;
    expect(idx).toEqual([]);
    const chk = await h.prisma.$queryRaw<{ convalidated: boolean }[]>`SELECT convalidated FROM pg_constraint WHERE conname IN ('OrderItem_pattern_check','CardProduct_pattern_check')`;
    expect(chk.map((c) => c.convalidated)).toEqual([true, true]);
    const ball = await item({ cardProductId: pid });
    await lp.run('manual_price', [ball.id]);
    const s = await h.api<{ orderId: string }>('POST', '/checkout/session', { token: customer, json: { inventoryItemIds: [ball.id] }, headers: { 'idempotency-key': `bod-${run}-3` } });
    expect(s.status).toBe(201);
    const oi = await h.prisma.orderItem.findFirstOrThrow({ where: { orderId: s.body.orderId } });
    await expect(h.prisma.orderItem.update({ where: { id: oi.id }, data: { patternCode: 'Poke Ball' } })).rejects.toThrow(); // forma `^[a-z][a-z0-9_]{0,39}$`
    await expect(h.prisma.orderItem.update({ where: { id: oi.id }, data: { patternCode: null, patternLabel: 'huérfano' } })).rejects.toThrow(); // rótulo sin código
  });
});
