/**
 * §BOVEDA-WA-ACC_4 §4.2 (BWA-77/78/79/81) — los campos de pedido que el cliente ve igual que el panel, contra Postgres REAL, por HTTP:
 * `lineStatus`, `replacedCard`, `shipments[]`, `vaultStatus`, `vaultPieces[]`, `refunds[]`, `manualRefunds`, `shippingFeeCents`.
 * Casos: reembolso parcial `succeeded`, reemplazo, envío asociado (directo) y retiro con la pieza en camino (bóveda).
 * ⛔ Solo lectura de lo probado; los fixtures siembran filas con Prisma (como `orders-public-status`).
 */
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { ShipPrepDb } from './helpers/ship-prep-db';
import { ORDER_FIELD_CLASS, ORDER_ITEM_FIELD_CLASS } from '../../src/modules/orders/order-customer-mirror';

const RUN = `epc${Date.now().toString(36)}`;
const FORBIDDEN = ['unitCostCents', 'costCents', 'folio', 'replacedFolio', 'remedy', 'operatorName', 'markedBy', 'idempotencyKey', 'stripeRefundId', 'clabe', 'preparedAt', 'notes', 'note', 'currentLocation', 'currentZone', 'placementId', 'requestedBy', 'failureCode', 'stripePaymentIntentId', 'orderItemId', 'deliveredRefund', 'reason'];
const keysDeep = (v: unknown, acc = new Set<string>()): Set<string> => {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, acc));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { acc.add(k); keysDeep(x, acc); }
  return acc;
};
const REFUND_STATE: Record<string, string> = { requested: 'pending', submitted: 'pending', succeeded: 'succeeded', failed: 'failed' };
const LINE: Record<string, string> = { assigned: 'ready', replaced: 'replaced', needs_attention: 'preparing', unassigned: 'preparing' };

describe('§BOVEDA-WA-ACC_4 §4.2 — espejo de campos del pedido (Postgres real)', () => {
  let h: E2EHarness;
  let db: ShipPrepDb;

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    db = new ShipPrepDb(h, RUN);
    await db.init();
  });
  afterAll(async () => {
    await db.cleanup();
    await h?.close();
  });

  const both = async (orderId: string, token: string) => ({ a: (await db.adminOrder(orderId)).body, c: (await db.clientOrder(orderId, token)) });

  it('directo con cuenta: envío cobrado, envío asociado con guía y reembolso parcial `succeeded` iguales en panel y cliente', async () => {
    const u = await db.mkUser('EPC-1');
    const tok = await db.loginCustomer(u.email!);
    const d = await db.mkDirect({ userId: u.id, guestEmail: null });
    await h.prisma.shipmentRequest.update({ where: { id: d.shipment.id }, data: { carrier: 'DHL', trackingNumber: 'T-EPC-1', status: 'guia' } });
    await h.prisma.paymentRefund.create({
      data: {
        idempotencyKey: `epc:${RUN}:1`, kind: 'item_missing', status: 'succeeded', orderId: d.order.id, orderItemId: d.orderItems[0].id,
        shipmentItemId: d.shipment.items[0].id, missingReason: 'damaged', amountCents: 25000, merchandiseCents: 25000, merchandiseIvaCents: 3448,
        shippingCents: 0, shippingIvaCents: 0, processingFeeCents: 0, requestedByUserId: db.operatorId, requestedByRole: 'vault_operator', stripeRefundId: `re_${RUN}_1`, succeededAt: new Date(),
      },
    });
    const { a, c } = await both(d.order.id, tok);
    expect(c.status).toBe(200);
    // envío cobrado
    expect(c.body.shippingFeeCents).toBe(a.shippingFeeCents);
    // envío asociado: mismas filas (id, estado, guía, faltantes), sin `preparedAt`
    expect(c.body.shipments).toHaveLength(1);
    const { preparedAt, ...adminRow } = a.shipments[0];
    void preparedAt;
    expect(c.body.shipments[0]).toEqual(expect.objectContaining({ id: adminRow.id, status: 'guia', kind: adminRow.kind, carrier: 'DHL', trackingNumber: 'T-EPC-1', missingCount: adminRow.missingCount }));
    expect(Object.keys(c.body.shipments[0]).sort()).toEqual(['carrier', 'id', 'kind', 'missingCount', 'requestedAt', 'status', 'trackingNumber']);
    // reembolso parcial: monto y estado idénticos; el ledger del panel mapeado al vocabulario del cliente
    expect(c.body.refunds).toEqual(a.refunds.map((r: any) => ({ amountCents: r.amountCents, state: REFUND_STATE[r.status], kind: r.kind, createdAt: r.requestedAt })));
    expect(c.body.refunds).toEqual([expect.objectContaining({ amountCents: 25000, state: 'succeeded', kind: 'item_missing' })]);
    expect(c.body.refundedCents).toBe(a.refundedCents);
    expect(c.body.items.find((i: any) => i.inventoryItemId === d.pieces[0].id).refund).toMatchObject({ amountCents: 25000 });
    expect(c.body.manualRefunds).toEqual([]);
    // estado de cada línea sin jerga ↔ `fulfillmentState` del panel
    for (const it of a.items) expect(c.body.items.find((i: any) => i.inventoryItemId === it.inventoryItemId).lineStatus).toBe(LINE[it.fulfillmentState]);
    expect(c.body.vaultStatus).toBeUndefined();
    expect(c.body.vaultPieces).toBeUndefined();
  });

  it('bóveda: reemplazo (`lineStatus`+`replacedCard`), estado de colocación y piezas con retiro en camino iguales al panel', async () => {
    const u = await db.mkUser('EPC-2');
    const tok = await db.loginCustomer(u.email!);
    const drawer = await db.mkDrawer();
    const v = await db.mkVaultOrder(u.id, { placement: 'placed', locationId: drawer.id });
    // reemplazo: la línea 0 ahora lleva OTRA carta; `replacedInventoryItemId` es la original
    const nuevaCard = await db.mkCard(5000, 'Carta Nueva EPC');
    const spare = await db.mkPiece({ status: 'in_custody', ownerType: 'customer', ownerUserId: u.id, ownershipStatus: 'settled', locationId: drawer.id, cardId: nuevaCard.id });
    await h.prisma.orderItem.update({ where: { id: v.orderItems[0].id }, data: { inventoryItemId: spare.id, replacedInventoryItemId: v.pieces[0].id } });
    // retiro con la otra pieza ya preparada
    await db.mkWithdrawal(u.id, [v.pieces[1].id], 'picking', { prepared: true });
    const { a, c } = await both(v.order.id, tok);
    expect(c.status).toBe(200);
    const byInv = (b: any, id: string) => b.items.find((i: any) => i.inventoryItemId === id);
    expect(byInv(a, spare.id).fulfillmentState).toBe('replaced');
    expect(byInv(c.body, spare.id).lineStatus).toBe('replaced');
    expect(byInv(c.body, spare.id).replacedCard).toMatchObject({ card: { name: nuevaCard.name }, finishLabel: expect.any(String) });
    expect(byInv(c.body, v.pieces[1].id).lineStatus).toBe('ready');
    expect(byInv(c.body, v.pieces[1].id).replacedCard).toBeUndefined();
    // colocación y piezas
    expect(c.body.vaultStatus).toEqual({ status: a.vaultPlacement.status });
    const adminPieces = new Map<string, string>(a.vaultPieces.map((p: any) => [p.inventoryItemId, p.state]));
    const cust = new Map<string, string>(c.body.vaultPieces.map((p: any) => [p.inventoryItemId, p.physical.state]));
    expect([...cust.keys()].sort()).toEqual([...adminPieces.keys()].sort());
    const PIECE: Record<string, string> = { in_custody: 'in_drawer', in_packed_withdrawal: 'in_withdrawal', already_withdrawn: 'withdrawn', open_case: 'to_replace', returned: 'returned', not_customer: 'returned', ambiguous: 'preparing', other_purchase: 'preparing' };
    for (const [id, st] of adminPieces) expect(cust.get(id)).toBe(PIECE[st]);
    expect(cust.get(spare.id)).toBe('in_drawer');
    expect(c.body.shipments).toEqual([]); // el retiro no cuelga del pedido (sin orderId)
  });

  it('BWA-78/79 el cuerpo del cliente: 0 claves prohibidas y toda clave nueva clasificada; toda clave del panel clasificada', async () => {
    const u = await db.mkUser('EPC-3');
    const tok = await db.loginCustomer(u.email!);
    const d = await db.mkDirect({ userId: u.id, guestEmail: null });
    const v = await db.mkVaultOrder(u.id, { placement: 'placed', locationId: (await db.mkDrawer()).id });
    for (const id of [d.order.id, v.order.id]) {
      const { a, c } = await both(id, tok);
      expect(FORBIDDEN.filter((k) => keysDeep(c.body).has(k))).toEqual([]);
      for (const k of Object.keys(c.body)) expect(ORDER_FIELD_CLASS[k]).toBe('client');
      for (const i of c.body.items) for (const k of Object.keys(i)) expect(ORDER_ITEM_FIELD_CLASS[k]).toBe('client');
      expect(Object.keys(a).filter((k) => !(k in ORDER_FIELD_CLASS))).toEqual([]);
      for (const i of a.items) expect(Object.keys(i).filter((k) => !(k in ORDER_ITEM_FIELD_CLASS))).toEqual([]);
    }
  });

  it('BWA-76 un pedido ajeno ⇒ 404 (igual que uno inexistente)', async () => {
    const u = await db.mkUser('EPC-4');
    const other = await db.mkUser('EPC-5');
    const tok = await db.loginCustomer(other.email!);
    const d = await db.mkDirect({ userId: u.id, guestEmail: null });
    const r = await db.clientOrder(d.order.id, tok);
    const none = await db.clientOrder('00000000-0000-4000-8000-000000000000', tok);
    expect(r.status).toBe(404);
    expect(r.body.error.code).toBe(none.body.error.code);
  });
});
