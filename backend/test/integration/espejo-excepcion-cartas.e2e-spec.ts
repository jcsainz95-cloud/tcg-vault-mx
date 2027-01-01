/**
 * §BOVEDA-WA-ACC_4 §4.1 EXCEPCIÓN del dueño (HECHOS 2026-12-15) — CARTAS, contra Postgres REAL, por HTTP.
 * El cliente NO ve el reemplazo ni el faltante en curso; solo el reembolso `succeeded` («Reembolsada · MX$X»). El PANEL no cambia.
 *  BWA-84 faltante ofrecido/pendiente ⇒ línea normal (N=10 por modo `ship` y `vault`) · BWA-85 `succeeded` ⇒ «Reembolsada» sin razón ·
 *  BWA-86 reemplazo invisible · BWA-87 panel intacto · «Tu cajón»: un faltante en curso no se descuenta.
 */
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { ShipPrepDb } from './helpers/ship-prep-db';
import { OrderAccessTokenService } from '../../src/modules/orders/order-access-token.service';

const RUN = `exc${Date.now().toString(36)}`;
/** Cualquier rastro de faltante/oferta/reemplazo en el CUERPO del cliente (claves y textos), ES y EN. */
const LEAK = /missing|faltante|no encontrad|da[ñn]ad|damaged|lastAttemptFailed|offer|replac|reemplaz|reponer|to_replace/i;
const ST = ['none', 'requested', 'submitted', 'failed'] as const;
/** `counts.toReplace` en 0 sigue por contrato (`_4` §4.4); toda clave `missing*` se OMITE (BWA-84, R4): ya no hay carve-out. */
const text = (b: unknown) => JSON.stringify(b).replace(/"toReplace":0/g, '');

describe('§BOVEDA-WA-ACC_4 §4.1 excepción — cartas (Postgres real)', () => {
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

  /** Fila del libro de reembolso de UNA carta del pedido (faltante de la preparación). */
  async function refundRow(orderId: string, orderItemId: string, shipmentItemId: string | null, status: 'requested' | 'submitted' | 'succeeded' | 'failed', amountCents = 25000) {
    seq += 1;
    return h.prisma.paymentRefund.create({
      data: {
        idempotencyKey: `exc:${RUN}:${seq}`, kind: 'item_missing', status, orderId, orderItemId, ...(shipmentItemId ? { shipmentItemId } : {}),
        missingReason: 'damaged', amountCents, merchandiseCents: amountCents, merchandiseIvaCents: 3448, shippingCents: 0, shippingIvaCents: 0, processingFeeCents: 0,
        requestedByUserId: db.operatorId, requestedByRole: 'vault_operator',
        ...(status === 'requested' ? {} : { stripeRefundId: `re_${RUN}_${seq}`, submittedAt: new Date() }),
        ...(status === 'succeeded' ? { succeededAt: new Date() } : {}),
        ...(status === 'failed' ? { failedAt: new Date(), failureCode: 'x' } : {}),
      },
    });
  }

  async function directMissing(st: (typeof ST)[number] | 'succeeded', i: number) {
    const u = await db.mkUser(`EXC-D${i}`);
    const tok = await db.loginCustomer(u.email!);
    const d = await db.mkDirect({ userId: u.id, guestEmail: null });
    await h.prisma.shipmentRequest.update({ where: { id: d.shipment.id }, data: { userId: u.id } });
    await h.prisma.shipmentItem.update({ where: { id: d.shipment.items[0].id }, data: { prepStatus: 'missing', prepMarkedAt: new Date(), prepMarkedByUserId: db.operatorId, missingReason: 'damaged' } });
    const rf = st === 'none' ? null : await refundRow(d.order.id, d.orderItems.find((o) => o.inventoryItemId === d.shipment.items[0].inventoryItemId)!.id, d.shipment.items[0].id, st);
    return { u, tok, d, rf, missingPieceId: d.shipment.items[0].inventoryItemId };
  }

  describe('BWA-84 — faltante ofrecido/pendiente ⇒ línea normal', () => {
    it('modo ship, N=10 (reembolso none|requested|submitted|failed): 0 rastros de faltante en el pedido y en el envío; la línea sale `ready`', async () => {
      for (let i = 0; i < 10; i++) {
        const { tok, d, missingPieceId } = await directMissing(ST[i % 4], i);
        const o = await db.clientOrder(d.order.id, tok);
        expect(o.status).toBe(200);
        expect(text(o.body)).not.toMatch(LEAK);
        const it = o.body.items.find((x: { inventoryItemId: string }) => x.inventoryItemId === missingPieceId);
        expect(it.lineStatus).toBe('ready');
        expect(it.refund ?? null).toBeNull();
        expect(o.body.refunds.every((r: { kind: string }) => !/missing|case/.test(r.kind))).toBe(true);
        expect(o.body.shipments[0]).not.toHaveProperty('missingCount');
        const s = await db.clientShipment(d.shipment.id, tok);
        expect(text(s.body)).not.toMatch(LEAK);
      }
    });

    it('modo vault, N=10: carta marcada faltante al colocar (con o sin reembolso en curso) ⇒ 0 rastros y pieza `in_drawer` en pedido y en «Mi bóveda»', async () => {
      for (let i = 0; i < 10; i++) {
        const u = await db.mkUser(`EXC-V${i}`);
        const tok = await db.loginCustomer(u.email!);
        const drawer = await db.mkDrawer();
        const v = await db.mkVaultOrder(u.id, { placement: 'placed', locationId: drawer.id });
        await h.prisma.vaultPlacementItem.updateMany({ where: { inventoryItemId: v.pieces[0].id }, data: { prepStatus: 'missing', prepMarkedAt: new Date(), prepMarkedByUserId: db.operatorId, missingReason: 'damaged' } });
        // el reembolso en curso nace de una línea de retiro (CHECK `item_missing`); el retiro vivo es `picking`
        if (ST[i % 4] !== 'none') await refundRow(v.order.id, v.orderItems[0].id, (await db.mkWithdrawal(u.id, [v.pieces[0].id], 'picking')).shipment.items[0].id, ST[i % 4] as 'requested');
        const o = await db.clientOrder(v.order.id, tok);
        expect(text(o.body)).not.toMatch(LEAK);
        expect(o.body.items.find((x: { inventoryItemId: string }) => x.inventoryItemId === v.pieces[0].id).lineStatus).toBe('ready');
        expect(['in_drawer', 'in_withdrawal']).toContain(o.body.vaultPieces.find((p: { inventoryItemId: string }) => p.inventoryItemId === v.pieces[0].id).physical.state);
        const m = await h.api('GET', '/vault/physical-inventory', { token: tok });
        expect(text(m.body)).not.toMatch(LEAK);
        expect(m.body.items.map((x: { physical: { state: string } }) => x.physical.state)).toEqual(['in_drawer', 'in_drawer']);
        expect(m.body.counts).toMatchObject({ total: 2, inDrawer: 2, unlocated: 0 });
        expect(m.body.counts).not.toHaveProperty('toReplace');
        expect(m.body.counts).not.toHaveProperty('missing');
      }
    });

    it('«Tu cajón»: faltante marcado + caso «por reponer» abierto no se descuentan; el PANEL los sigue contando (BWA-87)', async () => {
      const u = await db.mkUser('EXC-CAJ');
      const tok = await db.loginCustomer(u.email!);
      const drawer = await db.mkDrawer();
      const v = await db.mkVaultOrder(u.id, { placement: 'placed', locationId: drawer.id, prices: [50000, 30000, 20000] });
      await h.prisma.vaultPlacementItem.updateMany({ where: { inventoryItemId: v.pieces[0].id }, data: { prepStatus: 'missing', prepMarkedAt: new Date(), prepMarkedByUserId: db.operatorId, missingReason: 'damaged' } });
      await h.prisma.inventoryItem.update({ where: { id: v.pieces[1].id }, data: { status: 'damaged' } });
      const pi = await h.prisma.vaultPlacementItem.findFirstOrThrow({ where: { inventoryItemId: v.pieces[1].id } });
      await h.prisma.replacementCase.create({
        data: { source: 'vault_purchase', status: 'open', placementItemId: pi.id, customerUserId: u.id, originalInventoryItemId: v.pieces[1].id, missingReason: 'damaged', originOrderItemId: v.orderItems[1].id, openedAt: new Date(), openedByUserId: db.operatorId },
      });
      const p = (await h.api('GET', `/admin/vaults/${u.id}/physical-inventory`, { token: db.adminToken })).body;
      expect(p.counts).toMatchObject({ missing: 1, toReplace: 1 });
      expect(p.items.map((x: { physical: { state: string } }) => x.physical.state).sort()).toEqual(['in_drawer', 'missing', 'to_replace']);
      const m = (await h.api('GET', '/vault/physical-inventory', { token: tok })).body;
      expect(text(m)).not.toMatch(LEAK);
      expect(m.items.map((x: { physical: { state: string } }) => x.physical.state)).toEqual(['in_drawer', 'in_drawer', 'in_drawer']);
      { const { missing: _x, ...acc } = p.counts.accessories; void _x;
      expect(m.counts).toEqual({ total: 3, inDrawer: 3, pendingPlacement: 0, inWithdrawal: 0, unlocated: 0, accessories: acc }); }
      expect(m.items.every((x: { physical: Record<string, unknown> }) => !('reason' in x.physical) && !('openedAt' in x.physical))).toBe(true);
    });
  });

  describe('BWA-85 — reembolso `succeeded` ⇒ «Reembolsada · MX$X» sin la razón', () => {
    it('directo: lineStatus `refunded` con monto; sin `reason`/`kind` crudo; el envío del cliente igual; requested|submitted|failed ⇒ normal', async () => {
      const { tok, d, missingPieceId } = await directMissing('succeeded', 90);
      const o = await db.clientOrder(d.order.id, tok);
      const it = o.body.items.find((x: { inventoryItemId: string }) => x.inventoryItemId === missingPieceId);
      expect(it.lineStatus).toBe('refunded');
      expect(it.refundedCents).toBe(25000);
      expect(it.refund).toEqual({ amountCents: 25000, refundedAt: expect.any(String) });
      expect(text(o.body)).not.toMatch(LEAK);
      const s = await db.clientShipment(d.shipment.id, tok);
      expect(text(s.body)).not.toMatch(LEAK);
      expect(s.body.items.find((x: { inventoryItemId: string }) => x.inventoryItemId === missingPieceId).refund).toEqual({ amountCents: 25000, refundedAt: expect.any(String) });
      // el panel ve la misma cifra, con su razón
      const a = (await db.adminOrder(d.order.id)).body;
      expect(a.items.find((x: { inventoryItemId: string }) => x.inventoryItemId === missingPieceId).refund).toMatchObject({ amountCents: 25000, missingReason: 'damaged' });
    });

    it('bóveda: pieza faltante con reembolso `succeeded` ⇒ línea «Reembolsada»', async () => {
      const u = await db.mkUser('EXC-V91');
      const tok = await db.loginCustomer(u.email!);
      const drawer = await db.mkDrawer();
      const v = await db.mkVaultOrder(u.id, { placement: 'placed', locationId: drawer.id });
      await h.prisma.vaultPlacementItem.updateMany({ where: { inventoryItemId: v.pieces[0].id }, data: { prepStatus: 'missing', prepMarkedAt: new Date(), prepMarkedByUserId: db.operatorId, missingReason: 'damaged' } });
      await refundRow(v.order.id, v.orderItems[0].id, (await db.mkWithdrawal(u.id, [v.pieces[0].id], 'picking')).shipment.items[0].id, 'succeeded', 50000);
      const o = await db.clientOrder(v.order.id, tok);
      const it = o.body.items.find((x: { inventoryItemId: string }) => x.inventoryItemId === v.pieces[0].id);
      expect(it).toMatchObject({ lineStatus: 'refunded', refundedCents: 50000, refund: { amountCents: 50000 } });
      expect(text(o.body)).not.toMatch(LEAK);
    });
  });

  describe('BWA-86 — reemplazo invisible', () => {
    it('línea reemplazada + caso abierto: `lineStatus=ready`, 0 claves replacement|replacedCard|replacedAt; la carta que ve es la normal', async () => {
      const u = await db.mkUser('EXC-R1');
      const tok = await db.loginCustomer(u.email!);
      const d = await db.mkDirect({ userId: u.id, guestEmail: null });
      await h.prisma.shipmentRequest.update({ where: { id: d.shipment.id }, data: { userId: u.id } });
      const nueva = await db.mkCard(5000, 'Carta Nueva EXC');
      const spare = await db.mkPiece({ status: 'picking', ownerType: 'platform', cardId: nueva.id });
      await h.prisma.orderItem.update({ where: { id: d.orderItems[0].id }, data: { inventoryItemId: spare.id, replacedInventoryItemId: d.pieces[0].id } });
      await h.prisma.replacementCase.create({
        data: { source: 'withdrawal', status: 'open', shipmentItemId: d.shipment.items[1].id, shipmentRequestId: d.shipment.id, customerUserId: u.id, originalInventoryItemId: d.pieces[1].id, missingReason: 'damaged', originOrderItemId: d.orderItems[1].id, openedAt: new Date(), openedByUserId: db.operatorId },
      });
      const o = await db.clientOrder(d.order.id, tok);
      expect(o.status).toBe(200);
      expect(text(o.body)).not.toMatch(LEAK);
      expect(o.body.items.map((x: { lineStatus: string }) => x.lineStatus)).toEqual(['ready', 'ready']);
      const s = await db.clientShipment(d.shipment.id, tok);
      expect(text(s.body)).not.toMatch(LEAK);
      expect(s.body.items.every((x: Record<string, unknown>) => !('replacement' in x))).toBe(true);
      // BWA-87: el panel conserva el reemplazo y el caso
      const a = (await db.adminOrder(d.order.id)).body;
      expect(a.items.find((x: { inventoryItemId: string }) => x.inventoryItemId === spare.id).fulfillmentState).toBe('replaced');
      expect(a.items.find((x: { inventoryItemId: string }) => x.inventoryItemId === d.pieces[1].id).replacement).toMatchObject({ status: 'open', reason: 'damaged' });
    });

    it('bóveda: pieza reemplazada ⇒ `lineStatus=ready` (no `replaced`), sin `replacedCard`; el panel sigue en `replaced`', async () => {
      const u = await db.mkUser('EXC-R2');
      const tok = await db.loginCustomer(u.email!);
      const drawer = await db.mkDrawer();
      const v = await db.mkVaultOrder(u.id, { placement: 'placed', locationId: drawer.id });
      const nueva = await db.mkCard(5000, 'Carta Nueva EXC2');
      const spare = await db.mkPiece({ status: 'in_custody', ownerType: 'customer', ownerUserId: u.id, ownershipStatus: 'settled', locationId: drawer.id, cardId: nueva.id });
      await h.prisma.orderItem.update({ where: { id: v.orderItems[0].id }, data: { inventoryItemId: spare.id, replacedInventoryItemId: v.pieces[0].id } });
      const o = await db.clientOrder(v.order.id, tok);
      expect(text(o.body)).not.toMatch(LEAK);
      expect(o.body.items.find((x: { inventoryItemId: string }) => x.inventoryItemId === spare.id).lineStatus).toBe('ready');
      const a = (await db.adminOrder(v.order.id)).body;
      expect(a.items.find((x: { inventoryItemId: string }) => x.inventoryItemId === spare.id).fulfillmentState).toBe('replaced');
    });
  });

  describe('«Mi bóveda» (holdings) y dinero del pedido — solo lo que ya movió dinero', () => {
    it('GET /vault/holdings: una pieza con caso «Por reponer» abierto se ve normal (sin `replacement`, en custodia, sin `replacing`); el panel conserva el caso', async () => {
      const u = await db.mkUser('EXC-H1');
      const tok = await db.loginCustomer(u.email!);
      const drawer = await db.mkDrawer();
      const v = await db.mkVaultOrder(u.id, { placement: 'placed', locationId: drawer.id });
      await h.prisma.inventoryItem.update({ where: { id: v.pieces[0].id }, data: { status: 'damaged' } });
      const pi = await h.prisma.vaultPlacementItem.findFirstOrThrow({ where: { inventoryItemId: v.pieces[0].id } });
      await h.prisma.replacementCase.create({
        data: { source: 'vault_purchase', status: 'open', placementItemId: pi.id, customerUserId: u.id, originalInventoryItemId: v.pieces[0].id, missingReason: 'damaged', originOrderItemId: v.orderItems[0].id, openedAt: new Date(), openedByUserId: db.operatorId },
      });
      const r = await db.holdings(tok);
      expect(r.status).toBe(200);
      const hd = r.body.data.find((x: { inventoryItemId: string }) => x.inventoryItemId === v.pieces[0].id);
      expect(hd).not.toHaveProperty('replacement'); // R4 §4.5d: ni la clave
      expect(hd.status).toBe('in_custody');
      expect(hd.withdrawableReason).not.toBe('replacing');
      expect(text(hd)).not.toMatch(LEAK);
      expect((await h.api('GET', '/admin/replacement-cases', { token: db.adminToken })).body.data.length).toBeGreaterThan(0);
    });

    it('refundedCents del cliente suma solo `succeeded`; manualRefunds solo `paid` (pending|cancelled delatan un faltante en curso); el panel conserva todo', async () => {
      const u = await db.mkUser('EXC-M1');
      const tok = await db.loginCustomer(u.email!);
      const d = await db.mkDirect({ userId: u.id, guestEmail: null });
      const rf = await refundRow(d.order.id, d.orderItems[0].id, d.shipment.items[0].id, 'submitted', 25000);
      const m = await h.prisma.manualRefund.create({
        data: { idempotencyKey: `exc:${RUN}:mr`, source: 'withdrawal_delivered', customerUserId: u.id, orderId: d.order.id, amountCents: 1000, merchandiseCents: 1000, merchandiseIvaCents: 0, processingFeeCents: 0, compensationCents: 0, createdByUserId: db.adminId, shipmentItemId: d.shipment.items[1].id, deliveredReason: 'not_arrived', deliveredNote: 'x' },
      });
      const a0 = (await db.adminOrder(d.order.id)).body;
      let o = (await db.clientOrder(d.order.id, tok)).body;
      expect(a0.refundedCents).toBe(25000); // el panel cuenta `submitted`
      expect(o.refundedCents).toBe(0);
      expect(o.manualRefunds).toEqual([]);
      expect(o.manualRefundedCents).toBe(0);
      await h.prisma.paymentRefund.update({ where: { id: rf.id }, data: { status: 'succeeded', succeededAt: new Date() } });
      o = (await db.clientOrder(d.order.id, tok)).body;
      expect(o.refundedCents).toBe(25000);
      expect((await db.adminOrder(d.order.id)).body.manualRefunds).toHaveLength(1); // el panel ve la `pending`
      await h.prisma.manualRefund.update({ where: { id: m.id }, data: { status: 'paid', paidAt: new Date(), paidByUserId: db.adminId } });
      o = (await db.clientOrder(d.order.id, tok)).body;
      expect(o.manualRefunds).toEqual([{ amountCents: 1000, creditCents: 0, transferCents: 1000, state: 'paid' }]);
    });
  });

  describe('ESP-R3-1 — invitado y lista: misma regla (solo `succeeded`, sin razón ni kind de faltante)', () => {
    it('POST /orders/guest/track y GET /orders con un reembolso `submitted` de TODO el pedido: refundedCents 0, línea sin refund, estado no «reembolsado»; con `succeeded` sí, sin razón ni kind', async () => {
      const u = await db.mkUser('EXC-G1');
      const tok = await db.loginCustomer(u.email!);
      const d = await db.mkDirect({ userId: u.id, guestEmail: `exc.g1.${RUN}@e2e.local` });
      const { clear } = await h.app.get(OrderAccessTokenService).issue(d.order.id);
      const rf = await h.prisma.paymentRefund.create({
        data: {
          idempotencyKey: `exc:${RUN}:g1`, kind: 'order_remaining', status: 'submitted', orderId: d.order.id, orderItemId: d.orderItems[0].id,
          missingReason: 'not_found', amountCents: d.order.totalCents, merchandiseCents: d.order.totalCents, merchandiseIvaCents: 0, shippingCents: 0, shippingIvaCents: 0, processingFeeCents: 0,
          requestedByUserId: db.operatorId, requestedByRole: 'vault_operator', stripeRefundId: `re_${RUN}_g1`, submittedAt: new Date(),
        },
      });
      const g = await db.guestTrack(clear);
      expect(g.status).toBe(200);
      expect(g.body.refundedCents).toBe(0);
      expect(g.body.status).not.toBe('reembolsado');
      expect(text(g.body)).not.toMatch(/missing_at_prep|not_found|"reason"/);
      expect(g.body.items.every((x: { refund: unknown }) => x.refund === null)).toBe(true);
      const l = (await db.clientOrders(tok)).body.data.find((x: { id: string }) => x.id === d.order.id);
      expect(l.publicStatus).not.toBe('reembolsado');
      if (l.refundedCents !== undefined) expect(l.refundedCents).toBe(0);
      const det = (await db.clientOrder(d.order.id, tok)).body;
      expect(det.publicStatus).not.toBe('reembolsado');
      await h.prisma.paymentRefund.update({ where: { id: rf.id }, data: { status: 'succeeded', succeededAt: new Date() } });
      const g2 = await db.guestTrack(clear);
      expect(g2.body.refundedCents).toBe(d.order.totalCents);
      expect(g2.body.status).toBe('reembolsado');
      expect(text(g2.body)).not.toMatch(/missing_at_prep|not_found|"reason"/);
    });
  });
});
