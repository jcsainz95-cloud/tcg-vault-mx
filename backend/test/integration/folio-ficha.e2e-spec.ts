/**
 * folio-ficha.e2e-spec.ts — §FOLIO-FICHA (API_CONTRACT_FOLIO_FICHA) contra la app REAL y Postgres real.
 * `GET /admin/inventory/by-folio/:folio`: FF-1 a FF-9 (origen e historial de la pieza).
 * Mutaciones que deben ponerlo rojo: mandar `createdBy`/`by` al operador; dar `name` de quien no es personal; devolver la nota,
 * el precio o el id de un cliente; quitar el tope de 50 o contar solo los 50; sacar `how` de los 50 recientes; una consulta por
 * movimiento; que la ficha y el CSV deriven el origen por separado; dejar de responder 400/404.
 * Todos los datos personales de aquí son INVENTADOS.
 */
import { randomBytes, randomInt } from 'crypto';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { PrismaService } from '../../src/prisma/prisma.service';
import { E2EHarness } from './helpers/e2e-app';

const RUN = randomBytes(3).toString('hex');
const L = RUN.replace(/\d/g, (c) => 'ghijklmnop'[Number(c)]);
const NAME = `Zzfichamon${L}`;
const PII = {
  name: `Zzcomprador Inventado ${L}`,
  vendor: `Zzaliada Inventada ${L}`,
  email: `zz-ficha-${RUN}@example.test`,
  phone: '5500112233',
  street: `Calle Zzinventada ${L} 77`,
};
const NOTE = `nota secreta ${PII.name} ${PII.email} ${PII.phone} ${PII.street} ${PII.vendor}`;
const PRICE = 7_654_321;
const COST = 1_234_567;
const FOLIO_BASE = randomInt(100_000, 999_999) * 1000;

type Actor = { role: string; name: string | null };
type Movement = { at: string; reason: string; fromStatus: string | null; toStatus: string | null; fromLocation: string | null; toLocation: string | null; by?: Actor };
type Ficha = {
  folio: string;
  status: string;
  owner: Record<string, unknown>;
  origin: { how: string; createdAt: string; createdBy?: Actor; purchase: null | { type: string; ref: string | null; status: string | null } };
  history: {
    total: number;
    movements: Movement[];
    orders: { orderNumber: string | null; status: string; date: string; paid: boolean; replaced: boolean }[];
    shipments: { folio: string; status: string }[];
  };
};

let h: E2EHarness;
let admin: string;
let operator: string;
let adminId: string;
let operatorId: string;
let clientId: string;
let vendorUserId: string;
let supplierId: string;
let setId: string;
let cardId: string;
let drawer1: string;
let drawer2: string;
let sellRequestId: string;
let purchaseId: string;
const itemIds: string[] = [];
const orderIds: string[] = [];
let seq = 0;

const at = (iso: string) => new Date(iso);
const get = (folio: string, token: string | undefined = admin) => h.api<Ficha>('GET', `/admin/inventory/by-folio/${folio}`, { token });
const ficha = async (folio: string, token: string = admin) => {
  const r = await get(folio, token);
  expect(r.status).toBe(200);
  return r.body;
};

async function mkItem(over: Record<string, unknown> = {}, movements: Record<string, unknown>[] = [{}]) {
  const item = await h.prisma.inventoryItem.create({
    data: {
      folio: `INV-${FOLIO_BASE + seq++}`, cardId, productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: COST,
      listPriceCents: PRICE, createdAt: at('2021-05-01T18:00:00Z'), ...over,
    } as never,
  });
  itemIds.push(item.id);
  if (movements.length) {
    await h.prisma.inventoryMovement.createMany({
      data: movements.map((m) => ({ itemId: item.id, reason: 'alta', toStatus: 'in_stock', actorUserId: adminId, note: NOTE, createdAt: at('2021-05-01T18:00:00Z'), ...m }) as never),
    });
  }
  return item;
}
async function mkOrder(n: number, status: string, itemId: string, over: Record<string, unknown> = {}, orderOver: Record<string, unknown> = {}) {
  const o = await h.prisma.order.create({
    data: {
      userId: clientId, orderNumber: `TCG-FF-${RUN}-${n}`, status, priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_ON_TOP',
      subtotalCents: PRICE, processingFeeCents: 0, ivaCents: 0, totalCents: PRICE, createdAt: at(`2021-05-1${n}T18:00:00Z`), ...orderOver,
    } as never,
  });
  orderIds.push(o.id);
  await h.prisma.orderItem.create({ data: { orderId: o.id, inventoryItemId: itemId, cardSnapshot: {}, unitPriceCents: PRICE, ...over } });
}
const mkShipment = (status: string, itemId: string, requestedAt: string) =>
  h.prisma.shipmentRequest.create({
    data: {
      userId: clientId, status, requestedAt: at(requestedAt), addressSnapshot: { line1: PII.street, recipientName: PII.name, phone: PII.phone },
      shippingFeeCents: PRICE, priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_ON_TOP', items: { create: { inventoryItemId: itemId } },
    } as never,
  });

const pieces = {} as Record<'withdrawn' | 'delivered' | 'inStock' | 'buylist' | 'supplier' | 'found' | 'noPiece' | 'photo' | 'none' | 'noneManualPhoto' | 'replaced' | 'copy' | 'one' | 'sixty', { id: string; folio: string }>;

beforeAll(async () => {
  h = await E2EHarness.create();
  admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
  operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
  adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
  operatorId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.operator.email } })).id;
  clientId = (
    await h.prisma.user.create({
      data: {
        email: PII.email, name: PII.name, phone: PII.phone, role: 'customer', emailVerified: true,
        addresses: { create: { recipientName: PII.name, line1: PII.street, city: 'CDMX', state: 'CDMX', postalCode: '01000', phone: PII.phone } },
      } as never,
    })
  ).id;
  const supplier = await h.prisma.supplier.create({ data: { email: `ff-${RUN}@example.test`, businessName: PII.vendor, status: 'active' } });
  supplierId = supplier.id;
  vendorUserId = (await h.prisma.user.create({ data: { email: `ff-vendor-${RUN}@example.test`, name: PII.vendor, role: 'supplier', emailVerified: true } as never })).id;
  setId = (await h.prisma.cardSet.create({ data: { externalId: `ff-${RUN}`, name: `Zz Set ${L}` } })).id;
  cardId = (await h.prisma.card.create({ data: { externalId: `ff-${RUN}-c`, setId, name: NAME, number: '7' } })).id;
  const drawer = async (slot: string) =>
    (await h.prisma.vaultLocation.create({ data: { zone: 'platform_stock', box: `FF-${RUN}`, row: '1', slot, label: `Cajón FF ${L} ${slot}` } })).id;
  drawer1 = await drawer('1');
  drawer2 = await drawer('2');

  // Retirada por un cliente: alta → cambio de cajón → venta cobrada → retiro; dos pedidos y dos envíos.
  pieces.withdrawn = await mkItem({ ownerType: 'customer', ownerUserId: clientId, status: 'withdrawn', locationId: drawer2 }, [
    { toLocationId: drawer1, actorUserId: operatorId },
    { reason: 'move', fromStatus: 'in_stock', fromLocationId: drawer1, toLocationId: drawer2, createdAt: at('2021-05-02T18:00:00Z') },
    { reason: 'settle', fromStatus: 'reserved', toStatus: 'in_custody', actorUserId: null, createdAt: at('2021-05-13T18:00:00Z') },
    { reason: 'withdrawal', fromStatus: 'in_custody', toStatus: 'withdrawn', actorUserId: clientId, createdAt: at('2021-05-14T18:00:00Z') },
  ]);
  await mkOrder(2, 'settled', pieces.withdrawn.id, {}, { settledAt: at('2021-05-13T18:00:00Z') });
  await mkOrder(1, 'failed', pieces.withdrawn.id);
  await mkShipment('entregado', pieces.withdrawn.id, '2021-05-20T18:00:00Z');
  await mkShipment('cancelado', pieces.withdrawn.id, '2021-05-15T18:00:00Z');
  await h.prisma.auditLog.create({ data: { actorUserId: clientId, actorRole: 'customer', action: 'ff.pii', entityType: 'InventoryItem', entityId: pieces.withdrawn.id, after: { note: NOTE } } });

  pieces.delivered = await mkItem({ status: 'delivered' }, [{ actorUserId: vendorUserId }, { reason: 'sale', actorUserId: '00000000-0000-0000-0000-000000000000', createdAt: at('2021-05-03T18:00:00Z') }]);
  pieces.inStock = await mkItem({ status: 'in_stock', locationId: drawer1 });

  const sr = await h.prisma.sellRequest.create({ data: { userId: clientId, status: 'aprobada' } });
  sellRequestId = sr.id;
  const line = await h.prisma.sellRequestItem.create({ data: { sellRequestId, cardId, productType: 'raw', finish: 'normal', rejectionReason: NOTE, revisionNote: NOTE, quotedPriceCents: PRICE } as never });
  pieces.buylist = await mkItem({ sourceSellRequestItemId: line.id, acquisitionType: 'buylist' }, [{ reason: 'buylist_convert' }]);

  const req = await h.prisma.supplyRequest.create({ data: { cardId, qtyWanted: 1, pctBps: 7000, expiresAt: new Date(Date.now() + 86400_000), createdById: 'x' } });
  const offer = await h.prisma.supplyOffer.create({ data: { requestId: req.id, supplierId, qty: 1, condition: 'NM', unitCents: PRICE, status: 'accepted', expiresAt: new Date(Date.now() + 86400_000) } });
  purchaseId = (
    await h.prisma.supplyPurchase.create({ data: { offerId: offer.id, supplierId, requestId: req.id, cardId, finish: 'normal', qty: 1, agreedUnitCents: PRICE, pickupDueAt: new Date(Date.now() + 86400_000) } })
  ).id;
  pieces.supplier = await mkItem({ supplyPurchaseId: purchaseId });

  pieces.found = await mkItem({ source: 'photo' }, [{ reason: 'adjustment' }]);
  pieces.noPiece = await mkItem({}, [{ reason: 'settle', actorUserId: null }]);
  pieces.photo = await mkItem({ source: 'photo' });
  pieces.none = await mkItem({}, []);
  pieces.noneManualPhoto = await mkItem({ source: 'photo' }, []);

  pieces.replaced = await mkItem({ status: 'lost' });
  pieces.copy = await mkItem({ status: 'in_custody' });
  await mkOrder(3, 'settled', pieces.copy.id, { replacedInventoryItemId: pieces.replaced.id }, { settledAt: at('2021-05-13T18:00:00Z') });

  // FF-6/FF-8: misma forma de datos, 1 movimiento contra 60 (con cajones y actor).
  pieces.one = await mkItem({}, [{ reason: 'adjustment', toLocationId: drawer1 }]);
  pieces.sixty = await mkItem({}, Array.from({ length: 60 }, (_, i) => ({
    reason: i ? 'move' : 'adjustment',
    fromLocationId: i ? drawer1 : null,
    toLocationId: i % 2 ? drawer2 : drawer1,
    actorUserId: i % 2 ? operatorId : adminId,
    createdAt: new Date(Date.UTC(2021, 4, 1, 12, i)),
  })));
});

afterAll(async () => {
  await h.prisma.auditLog.deleteMany({ where: { action: 'ff.pii', actorUserId: clientId } });
  await h.prisma.shipmentRequest.deleteMany({ where: { userId: clientId } });
  await h.prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await h.prisma.inventoryItem.deleteMany({ where: { id: { in: itemIds } } });
  await h.prisma.sellRequest.deleteMany({ where: { userId: clientId } });
  await h.prisma.supplyPurchase.deleteMany({ where: { cardId } });
  await h.prisma.supplyOffer.deleteMany({ where: { request: { cardId } } });
  await h.prisma.supplyRequest.deleteMany({ where: { cardId } });
  await h.prisma.card.deleteMany({ where: { id: cardId } });
  await h.prisma.supplier.deleteMany({ where: { id: supplierId } });
  await h.prisma.cardSet.deleteMany({ where: { id: setId } });
  await h.prisma.vaultLocation.deleteMany({ where: { box: `FF-${RUN}` } });
  await h.prisma.user.deleteMany({ where: { id: { in: [clientId, vendorUserId] } } });
  await h?.close();
});

describe('§FOLIO-FICHA — origen e historial en «Buscar por folio»', () => {
  const label = (slot: number) => `Cajón FF ${L} ${slot}`;

  it('FF-1: pieza retirada de un cliente: origen, movimientos con cajones (recientes primero), pedidos y envíos (antiguos primero)', async () => {
    const f = await ficha(pieces.withdrawn.folio);
    expect(f.origin).toEqual({ how: 'manual', createdAt: '2021-05-01T18:00:00.000Z', createdBy: { role: 'vault_operator', name: E2E_USERS.operator.name }, purchase: null });
    expect(f.history.total).toBe(4);
    expect(f.history.movements.map((m) => [m.at, m.reason, m.fromStatus, m.toStatus, m.fromLocation, m.toLocation])).toEqual([
      ['2021-05-14T18:00:00.000Z', 'withdrawal', 'in_custody', 'withdrawn', null, null],
      ['2021-05-13T18:00:00.000Z', 'settle', 'reserved', 'in_custody', null, null],
      ['2021-05-02T18:00:00.000Z', 'move', 'in_stock', 'in_stock', label(1), label(2)],
      ['2021-05-01T18:00:00.000Z', 'alta', null, 'in_stock', null, label(1)],
    ]);
    expect(f.history.orders).toEqual([
      { orderNumber: `TCG-FF-${RUN}-1`, status: 'failed', date: '2021-05-11T18:00:00.000Z', paid: false, replaced: false },
      { orderNumber: `TCG-FF-${RUN}-2`, status: 'settled', date: '2021-05-13T18:00:00.000Z', paid: true, replaced: false },
    ]);
    expect(f.history.shipments).toEqual([
      { folio: expect.stringMatching(/^ENV-\d+$/), status: 'cancelado' },
      { folio: expect.stringMatching(/^ENV-\d+$/), status: 'entregado' },
    ]);
  });

  it('FF-1: la sustituida lo dice y la copia no', async () => {
    const order = { orderNumber: `TCG-FF-${RUN}-3`, status: 'settled', date: '2021-05-13T18:00:00.000Z', paid: true };
    expect((await ficha(pieces.replaced.folio)).history.orders).toEqual([{ ...order, replaced: true }]);
    expect((await ficha(pieces.copy.folio)).history.orders).toEqual([{ ...order, replaced: false }]);
  });

  it('FF-2: vendida, entregada y en tienda responden 200 con ambos bloques, a súper-admin y operador', async () => {
    for (const token of [admin, operator]) {
      for (const p of [pieces.withdrawn, pieces.delivered, pieces.inStock]) {
        const f = await ficha(p.folio, token);
        expect(f.folio).toBe(p.folio);
        expect(Object.keys(f.origin)).toEqual(expect.arrayContaining(['how', 'createdAt', 'purchase']));
        expect(Object.keys(f.history).sort()).toEqual(['movements', 'orders', 'shipments', 'total']);
      }
    }
  });

  it('FF-3: el operador no recibe `createdBy` ni `by`; el súper-admin sí, con nombre solo del personal', async () => {
    const op = await ficha(pieces.withdrawn.folio, operator);
    expect(op.origin).not.toHaveProperty('createdBy');
    for (const m of op.history.movements) expect(m).not.toHaveProperty('by');
    expect(JSON.stringify(op)).not.toContain(E2E_USERS.admin.name);
    expect((await ficha(pieces.withdrawn.folio)).history.movements.map((m) => m.by)).toEqual([
      { role: 'customer', name: null },
      { role: 'system', name: null },
      { role: 'super_admin', name: E2E_USERS.admin.name },
      { role: 'vault_operator', name: E2E_USERS.operator.name },
    ]);
    const other = await ficha(pieces.delivered.folio);
    expect(other.origin.createdBy).toEqual({ role: 'supplier', name: null });
    expect(other.history.movements[0].by).toEqual({ role: 'unknown', name: null });
  });

  it('FF-4: ningún rol recibe datos ni ids de clientes o vendedores, notas, precios, costos ni auditoría', async () => {
    for (const token of [admin, operator]) {
      for (const p of Object.values(pieces)) {
        const f = await ficha(p.folio, token);
        const all = JSON.stringify(f);
        for (const secret of [PII.name, PII.vendor, PII.email, PII.phone, PII.street, 'nota secreta', 'ff.pii', String(PRICE), String(COST)]) expect(all).not.toContain(secret);
        // En los bloques nuevos, además, ningún id (`owner` sigue como antes).
        const blocks = JSON.stringify([f.origin, f.history]);
        for (const id of [clientId, vendorUserId, supplierId, adminId, operatorId, drawer1, drawer2, ...orderIds, ...itemIds]) expect(blocks).not.toContain(id);
      }
    }
  });

  it('FF-5: sin movimientos: `total:0` y `how` por la pieza o `unknown`', async () => {
    const empty = { total: 0, movements: [], orders: [], shipments: [] };
    const none = await ficha(pieces.none.folio);
    expect(none.history).toEqual(empty);
    expect(none.origin).toEqual({ how: 'unknown', createdAt: '2021-05-01T18:00:00.000Z', purchase: null });
    expect((await ficha(pieces.noneManualPhoto.folio)).origin.how).toBe('photo');
  });

  it('FF-6: con 60 movimientos viajan los 50 recientes, `total:60` y `how` sale del primero', async () => {
    const f = await ficha(pieces.sixty.folio);
    expect(f.history.total).toBe(60);
    expect(f.history.movements).toHaveLength(50);
    expect(f.history.movements[0].at).toBe('2021-05-01T12:59:00.000Z');
    expect(f.history.movements[49].at).toBe('2021-05-01T12:10:00.000Z');
    expect(f.origin.how).toBe('found'); // el primero (`adjustment`) quedó fuera de los 50
    expect(f.origin.createdBy).toEqual({ role: 'super_admin', name: E2E_USERS.admin.name });
  });

  it('FF-7: inexistente 404 y mal formado 400, como hoy', async () => {
    const missing = await get('INV-999999999999');
    expect(missing.status).toBe(404);
    for (const bad of ['INV-', 'ABC-1', 'INV-1234567890123', 'INV-1%00']) {
      const r = await get(bad);
      expect([bad, r.status, (r.body as any).error.code]).toEqual([bad, 400, 'VALIDATION_ERROR']);
    }
  });

  it('FF-8: las mismas consultas con 1 y con 60 movimientos', async () => {
    const prisma = h.app.get(PrismaService) as unknown as { $use: (f: (p: { model?: string; action: string }, next: (p: unknown) => Promise<unknown>) => Promise<unknown>) => void };
    let counting = false;
    let queries: string[] = [];
    prisma.$use(async (p, next) => {
      if (counting) queries.push(`${p.model ?? 'raw'}.${p.action}`);
      return next(p);
    });
    for (const token of [admin, operator]) {
      const count = async (folio: string) => {
        queries = [];
        counting = true;
        const f = await ficha(folio, token);
        counting = false;
        return { queries: [...queries].sort(), total: f.history.total };
      };
      const one = await count(pieces.one.folio);
      const many = await count(pieces.sixty.folio);
      expect([one.total, many.total]).toEqual([1, 60]);
      expect(one.queries.filter((q) => q.startsWith('InventoryMovement.')).length).toBeGreaterThan(0);
      expect(many.queries).toEqual(one.queries);
    }
  });

  it('FF-9: mismo `how` y folio de compra que el CSV para la misma pieza', async () => {
    const CSV_HOW: Record<string, string> = {
      buylist: 'Compra a cliente (buylist)',
      supplier: 'Compra a tienda aliada',
      found: 'Encontrada en el binder',
      paid_order_no_piece: 'Creada al asignar un pedido pagado sin pieza',
      photo: 'Alta por foto',
      manual: 'Alta manual o por lote',
      unknown: 'Sin registro',
    };
    const csv = await h.api('GET', `/admin/reports/inventory-log.csv?card=${NAME}`, { token: admin });
    expect(csv.status).toBe(200);
    const cells = (l: string) => [...l.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1].replace(/""/g, '"'));
    const [head, ...rows] = csv.text.replace(/^\ufeff/, '').split('\r\n').filter(Boolean).map(cells);
    const byFolio = new Map(rows.map((r) => [r[0], Object.fromEntries(head.map((k, i) => [k, r[i]]))]));
    const hows = new Set<string>();
    for (const p of Object.values(pieces)) {
      const { origin } = await ficha(p.folio);
      const row = byFolio.get(p.folio)!;
      hows.add(origin.how);
      expect([p.folio, CSV_HOW[origin.how], origin.purchase?.ref ?? '']).toEqual([p.folio, row['Cómo se dio de alta'], row['Folio de la compra']]);
    }
    expect([...hows].sort()).toEqual(Object.keys(CSV_HOW).sort());
    expect((await ficha(pieces.buylist.folio)).origin.purchase).toEqual({ type: 'buylist', ref: sellRequestId, status: 'aprobada' });
    expect((await ficha(pieces.supplier.folio)).origin.purchase).toEqual({ type: 'supplier', ref: purchaseId, status: 'agreed' });
  });
});
