/**
 * §BOVEDA-WA-ACC_4 §4.5 (QA R3 → R4), contra Postgres REAL, por HTTP.
 *  (a) BWA-88 `order_remaining` no `succeeded` ⇒ «en preparación» en pedido, lista, envío e invitado; `succeeded` ⇒ «Reembolsado» coherente ·
 *  (d) BWA-91 holdings y holdings/:id: sin `replacement`, sin `damaged` con caso abierto, sin `in_custody`+`not_in_custody` ·
 *  (e) BWA-91 `GET /shipments`: `refundedCents` y reembolsos de cartas solo con `succeeded` (N≥10).
 */
import { Prisma } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { ShipPrepDb } from './helpers/ship-prep-db';
import { OrderAccessTokenService } from '../../src/modules/orders/order-access-token.service';

const RUN = `r4${Date.now().toString(36)}`;
/** BWA-84 (R4): ninguna clave `missing*` ni `byTransferCents` en el cuerpo del cliente, a toda profundidad (ni en 0). */
const badKeys = (b: unknown, path = ''): string[] =>
  b && typeof b === 'object'
    ? Object.entries(b as Record<string, unknown>).flatMap(([k, v]) => [...(/^missing|byTransferCents/i.test(k) ? [`${path}.${k}`] : []), ...badKeys(v, `${path}.${k}`)])
    : [];
const ST = ['requested', 'submitted', 'failed'] as const;

describe('§BOVEDA-WA-ACC_4 §4.5 — cierre de huecos del espejo (R4, Postgres real)', () => {
  let h: E2EHarness;
  let db: ShipPrepDb;
  let seq = 0;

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

  const refundData = (o: { kind: 'item_missing' | 'order_remaining' | 'shipment_fee'; status: string; orderId?: string; orderItemId?: string; shipmentItemId?: string; shipmentRequestId?: string; amountCents: number }): Prisma.PaymentRefundUncheckedCreateInput => {
    seq += 1;
    const { status, ...rest } = o;
    return {
      idempotencyKey: `r4:${RUN}:${seq}`, ...rest, status: status as 'requested', missingReason: 'not_found' as const,
      merchandiseCents: o.amountCents, merchandiseIvaCents: 0, shippingCents: 0, shippingIvaCents: 0, processingFeeCents: 0,
      requestedByUserId: db.operatorId, requestedByRole: 'vault_operator' as const,
      ...(status === 'requested' ? {} : { stripeRefundId: `re_${RUN}_${seq}`, submittedAt: new Date() }),
      ...(status === 'succeeded' ? { succeededAt: new Date() } : {}),
      ...(status === 'failed' ? { failedAt: new Date(), failureCode: 'x' } : {}),
    };
  };

  /** Directo con TODAS las cartas faltantes: envío `cancelado` + `item_missing` por línea + `order_remaining`, todos en `st`. */
  async function allMissing(st: (typeof ST)[number] | 'succeeded', tag: string) {
    const u = await db.mkUser(`R4-${tag}`);
    const tok = await db.loginCustomer(u.email!);
    const d = await db.mkDirect({ userId: u.id, guestEmail: null });
    await h.prisma.shipmentRequest.update({ where: { id: d.shipment.id }, data: { userId: u.id, status: 'cancelado' } });
    for (const it of d.shipment.items) await h.prisma.shipmentItem.update({ where: { id: it.id }, data: { prepStatus: 'missing', prepMarkedAt: new Date(), prepMarkedByUserId: db.operatorId, missingReason: 'not_found' } });
    for (const oi of d.orderItems) {
      await h.prisma.paymentRefund.create({ data: refundData({ kind: 'item_missing', status: st, orderId: d.order.id, orderItemId: oi.id, shipmentItemId: d.shipment.items.find((x) => x.inventoryItemId === oi.inventoryItemId)!.id, amountCents: oi.unitPriceCents }) });
    }
    const rest = d.order.totalCents - d.orderItems.reduce((a, o) => a + o.unitPriceCents, 0);
    await h.prisma.paymentRefund.create({ data: refundData({ kind: 'order_remaining', status: st, orderId: d.order.id, amountCents: rest }) });
    return { u, tok, d };
  }

  describe('§4.5a / BWA-88 — `order_remaining` sin `succeeded` ⇒ «en preparación»', () => {
    it('N=12 (requested|submitted|failed): pedido, lista, envío e invitado dicen preparando; 0 envíos cancelados; líneas `ready`; con `succeeded` «Reembolsado» coherente', async () => {
      for (let i = 0; i < 12; i++) {
        const { u, tok, d } = await allMissing(ST[i % 3], `a${i}`);
        const o = (await db.clientOrder(d.order.id, tok)).body;
        expect(badKeys(o)).toEqual([]);
        expect(o.publicStatus).toBe('preparando');
        expect(o.shipments.map((s: { status: string }) => s.status)).toEqual(['picking']);
        expect(o.shipments[0]).not.toHaveProperty('cancelReason');
        expect(o.shipments[0]).not.toHaveProperty('cancelLabel');
        expect(o.shipment.status).toBe('picking');
        expect(o.items.every((x: { lineStatus: string }) => x.lineStatus === 'ready')).toBe(true);
        expect(JSON.stringify(o)).not.toMatch(/cancelado/);
        const l = (await db.clientOrders(tok)).body.data.find((x: { id: string }) => x.id === d.order.id);
        expect(l.publicStatus).toBe('preparando');
        const s = (await db.clientShipment(d.shipment.id, tok)).body;
        expect(badKeys(s)).toEqual([]);
        expect(s.status).toBe('picking');
        expect(s.cancelReason).toBeNull();
        const ls = (await h.api('GET', '/shipments', { token: tok })).body.data.find((x: { id: string }) => x.id === d.shipment.id);
        expect(ls.status).toBe('picking');
        const { clear } = await h.app.get(OrderAccessTokenService).issue(d.order.id);
        const g = (await db.guestTrack(clear)).body;
        expect(g.status).toBe('preparando');
        void u;
      }
      const { tok, d } = await allMissing('submitted', 'a-ok');
      await h.prisma.paymentRefund.updateMany({ where: { orderId: d.order.id }, data: { status: 'succeeded', succeededAt: new Date() } });
      const o = (await db.clientOrder(d.order.id, tok)).body;
      expect(o.publicStatus).toBe('reembolsado');
      expect(o.shipments[0]).toMatchObject({ status: 'cancelado', cancelLabel: 'Cancelado' });
      expect(o.items.every((x: { lineStatus: string }) => x.lineStatus === 'refunded')).toBe(true);
      expect((await db.clientShipment(d.shipment.id, tok)).body.status).toBe('cancelado');
      const l = (await db.clientOrders(tok)).body.data.find((x: { id: string }) => x.id === d.order.id);
      expect(l.publicStatus).toBe('reembolsado');
      // el panel NO cambia con un reembolso en curso (BWA-87)
      const w = await allMissing('submitted', 'a-panel');
      const a = (await h.api('GET', `/admin/orders/${w.d.order.id}`, { token: db.adminToken })).body;
      expect(JSON.stringify(a)).toMatch(/cancelado/);
    });
  });

  describe('§4.5d / BWA-91 — holdings y holdings/:id', () => {
    it('pieza `damaged`/`lost` con caso abierto (N=8): `status in_custody`, sin `replacement`, sin `not_in_custody` junto a `in_custody`; el detalle igual; el panel conserva el caso', async () => {
      for (let i = 0; i < 8; i++) {
        const u = await db.mkUser(`R4-H${i}`);
        const tok = await db.loginCustomer(u.email!);
        const drawer = await db.mkDrawer();
        const v = await db.mkVaultOrder(u.id, { placement: 'placed', locationId: drawer.id });
        const bad = i % 2 === 0 ? 'damaged' : 'lost';
        await h.prisma.inventoryItem.update({ where: { id: v.pieces[0].id }, data: { status: bad } });
        const pi = await h.prisma.vaultPlacementItem.findFirstOrThrow({ where: { inventoryItemId: v.pieces[0].id } });
        await h.prisma.replacementCase.create({
          data: { source: 'vault_purchase', status: 'open', placementItemId: pi.id, customerUserId: u.id, originalInventoryItemId: v.pieces[0].id, missingReason: 'damaged', originOrderItemId: v.orderItems[0].id, openedAt: new Date(), openedByUserId: db.operatorId },
        });
        expect(badKeys((await h.api('GET', '/vault/physical-inventory', { token: tok })).body)).toEqual([]);
        const hs = (await db.holdings(tok)).body.data as Record<string, unknown>[];
        expect(hs.length).toBeGreaterThan(1);
        for (const x of hs) {
          expect(x).not.toHaveProperty('replacement');
          expect(!(x.status === 'in_custody' && x.withdrawableReason === 'not_in_custody')).toBe(true);
          expect(x.status).not.toBe('damaged');
        }
        const mine = hs.find((x) => x.inventoryItemId === v.pieces[0].id)!;
        expect(mine.status).toBe('in_custody');
        const det = await h.api('GET', `/vault/holdings/${v.pieces[0].id}`, { token: tok });
        expect(det.status).toBe(200);
        expect(det.body.status).toBe('in_custody');
        expect(det.body).not.toHaveProperty('replacement');
        expect(JSON.stringify(det.body)).not.toMatch(/damaged|"lost"/);
      }
    });
  });

  describe('§4.5e / BWA-91 — GET /shipments', () => {
    it('N=12: `refundedCents` del retiro y `items[].refund` suman SOLO `succeeded` (requested|submitted|failed no)', async () => {
      const states = ['requested', 'submitted', 'failed', 'succeeded'] as const;
      for (let i = 0; i < 12; i++) {
        const st = states[i % 4];
        const u = await db.mkUser(`R4-S${i}`);
        const tok = await db.loginCustomer(u.email!);
        const drawer = await db.mkDrawer();
        const v = await db.mkVaultOrder(u.id, { placement: 'placed', locationId: drawer.id });
        const w = await db.mkWithdrawal(u.id, [v.pieces[0].id], 'picking');
        await h.prisma.paymentRefund.create({ data: refundData({ kind: 'shipment_fee', status: st, shipmentRequestId: w.shipment.id, amountCents: 21405 }) });
        await h.prisma.paymentRefund.create({ data: refundData({ kind: 'item_missing', status: st, orderId: v.order.id, orderItemId: v.orderItems[0].id, shipmentItemId: w.shipment.items[0].id, amountCents: 25000 }) });
        const list = (await h.api('GET', '/shipments', { token: tok })).body.data.find((x: { id: string }) => x.id === w.shipment.id);
        const one = (await db.clientShipment(w.shipment.id, tok)).body;
        for (const s of [list, one]) {
          expect(s.refundedCents).toBe(st === 'succeeded' ? 21405 : 0);
          expect(s.items[0].refund === null).toBe(st !== 'succeeded');
        }
      }
    });
  });
});
