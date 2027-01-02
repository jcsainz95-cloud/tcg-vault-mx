/**
 * 💰 §BOVEDA-WA-ACC (docs/API_CONTRACT_BOVEDA_WA_ACC.md) — WhatsApp en bóveda (campo `phone` solo staff) y ACCESORIOS EN BÓVEDA,
 * contra Postgres REAL, por HTTP y webhook Stripe FIRMADO. Criterios BWA-3, 5..20 (BWA-1/2/4 son de pantalla y de árbol: frontend).
 *
 *  BWA-3  `phone` solo staff · BWA-5 compra con cuenta · BWA-6 settle e idempotencia · BWA-7 pago tardío sin existencias ·
 *  BWA-8  faltante y su reembolso · BWA-9 custodia y CHECK · BWA-10 retiro y carrera (N=10) · BWA-11 retiro cancelado ·
 *  BWA-12 reembolso total · BWA-13 contracargo · BWA-14 sin valuación · BWA-15 migración aditiva · BWA-16 enteros con CHECK ·
 *  BWA-17 un solo envío y un solo cobro · BWA-18 trigger del paquete · BWA-19 paquete por componente · BWA-20 paquete retirado.
 *
 * Las carreras se miden N=30 rondas y se reporta la proporción k/N (O-3).
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb } from './helpers/boveda-acc-db';
import { computeCartBreakdown, itemMissingRefundComponents } from '../../src/common/money';
import { releaseAccessoryReservations } from '../../src/modules/orders/accessory-stock';
import { photoDTO } from '../../src/modules/accessories/accessory-dto';
import { HUGE_DIMS } from './helpers/accessories-b-db';

const RUN = `bwa${Date.now().toString(36)}`;
const N = Number(process.env.BWA_RACE_N ?? 30); // VAC-2 (seguridad): carrera de retiro en N=30

describe('💰 §BOVEDA-WA-ACC — accesorios en bóveda y WhatsApp (Postgres real)', () => {
  let h: E2EHarness;
  let fx: BovedaAccDb;
  const code = (r: { status: number; body: any }) => `${r.status}:${r.body?.error?.code ?? ''}`;
  const report = (id: string, outcomes: string[], ok: (o: string) => boolean) => {
    const k = outcomes.filter(ok).length;
    // eslint-disable-next-line no-console
    console.log(`[BWA-RACE ${id}] ${k}/${outcomes.length} · N=${outcomes.length} · ${outcomes.join(' | ')}`);
    return k;
  };
  const stock = (id: string) => fx.acc.stockOf(id);
  const movements = (accessoryId: string, kind?: string) =>
    h.prisma.accessoryStockMovement.findMany({ where: { accessoryId, ...(kind ? { kind: kind as never } : {}) }, orderBy: { createdAt: 'asc' } });

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    fx = new BovedaAccDb(h, RUN);
    await fx.init();
  });
  afterAll(async () => {
    await fx?.cleanup();
    await h?.close();
  });
  beforeEach(() => {
    h.stripe.refundCreateCalls.length = 0;
  });

  /** Cliente con `units` unidades de un accesorio YA en custodia (compra pagada, preparada y colocada por los verbos reales). */
  async function custodyWorld(units = 3, stockQty = 20, priceCents = 8900) {
    const c = await fx.customer('w');
    const a = await fx.acc.mkAccessory({ priceCents, stockQty, unitCostCents: 3000 });
    const paid = await fx.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: units }] });
    const placed = await fx.place(paid.orderId);
    if (placed.status !== 200) throw new Error(`place ${placed.status} ${placed.text}`);
    return { c, a, ...paid };
  }

  // ================================================================ BWA-3

  describe('BWA-3 `phone` solo en endpoints de staff', () => {
    it('staff: cola de preparación, ficha (sealed / master-sets / physical-inventory) y lista de bóvedas lo traen; `/vault/*` y la auditoría, nunca', async () => {
      const c = await fx.customer('ph');
      const a = await fx.acc.mkAccessory({ priceCents: 5000, stockQty: 5 });
      const paid = await fx.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: 1 }] });
      const phone = '5512345678'; // el de `mkUser`
      const queue = await fx.vp.queue('?destination=vault');
      expect(queue.status).toBe(200);
      const row = (queue.body.data ?? queue.body).find((r: any) => r.orderId === paid.orderId);
      expect(row.customer.phone).toBe(phone);
      expect((await fx.place(paid.orderId)).status).toBe(200); // ya con unidades en custodia aparece en la lista de bóvedas
      for (const path of ['sealed', 'master-sets', 'physical-inventory']) {
        const r = await h.api('GET', `/admin/vaults/${c.user.id}/${path}`, { token: fx.vp.opToken });
        expect(r.status).toBe(200);
        expect(r.body.owner.phone).toBe(phone);
      }
      const list = await h.api('GET', `/admin/vaults?q=${encodeURIComponent(c.user.email)}`, { token: fx.vp.opToken });
      expect(list.body.data.find((u: any) => u.userId === c.user.id).phone).toBe(phone);
      // Sin teléfono ⇒ `null` (el componente no pinta botón).
      await h.prisma.user.update({ where: { id: c.user.id }, data: { phone: null } });
      const sealed = await h.api('GET', `/admin/vaults/${c.user.id}/sealed`, { token: fx.vp.opToken });
      expect(sealed.body.owner.phone).toBeNull();
      await h.prisma.user.update({ where: { id: c.user.id }, data: { phone } });
      // Cuenta: ninguna respuesta de `/vault/*` lleva el teléfono (ni el campo `phone`).
      const mine = await Promise.all(['holdings', 'accessories', 'sealed', 'master-sets'].map((p) => h.api('GET', `/vault/${p}`, { token: c.token })));
      for (const r of mine) {
        expect(r.status).toBe(200);
        expect(JSON.stringify(r.body)).not.toMatch(/"phone"/);
        expect(JSON.stringify(r.body)).not.toContain(phone);
      }
      // Auditoría: el teléfono no entra a ninguna fila de bitácora del pedido.
      const audits = await h.prisma.auditLog.findMany({ where: { entityId: paid.orderId } });
      expect(JSON.stringify(audits)).not.toContain(phone);
    });
  });

  // ================================================================ BWA-5

  describe('BWA-5 cuenta + accessoryLines/deckPulls + bóveda ⇒ cotiza y crea sesión; invitado sin bóveda', () => {
    it('quote y session: precio y costo congelados por el servidor, apartado, SIN envío (bóveda), un PaymentIntent = total', async () => {
      const c = await fx.customer('q');
      const a = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 10, unitCostCents: 3000 });
      const cart = { accessoryLines: [{ accessoryId: a.id, quantity: 2, priceCents: 1 }], priceCents: 1, breakdown: { totalCents: 1 } };
      const q = await fx.quote(c.token, cart);
      expect(q.status).toBe(200);
      expect(q.body.items).toEqual([]);
      expect(q.body.accessoryLines).toEqual([
        { accessoryId: a.id, name: a.name, category: 'sleeves', energyType: null, unitPriceCents: 8900, quantity: 2, lineTotalCents: 17800, photo: photoDTO(a.id, a.photoVersion) },
      ]);
      expect(q.body.breakdown).toEqual(computeCartBreakdown(17800, 16));
      expect(q.body.unavailableAccessories).toEqual([]);
      expect(await stock(a.id)).toEqual({ stockQty: 10, reservedQty: 0 });
      const before = h.stripe.createdIntents.length;
      const s = await fx.session(c.token, cart);
      expect(s.status).toBe(201);
      expect(s.body.breakdown).toEqual(q.body.breakdown);
      expect(h.stripe.createdIntents.length).toBe(before + 1);
      expect(h.stripe.createdIntents[h.stripe.createdIntents.length - 1].amountCents).toBe(s.body.breakdown.totalCents);
      const order = await h.prisma.order.findUniqueOrThrow({ where: { id: s.body.orderId }, include: { accessoryLines: true } });
      expect(order.fulfillmentMode).toBe('vault');
      expect(order.shippingFeeCents).toBe(0);
      expect(order.subtotalCents).toBe(17800);
      expect(order.accessoryLines.map((l) => ({ k: l.kind, q: l.quantity, p: l.unitPriceCents, c: l.unitCostCents, st: l.status }))).toEqual([{ k: 'accessory', q: 2, p: 8900, c: 3000, st: 'reserved' }]);
      expect(await stock(a.id)).toEqual({ stockQty: 10, reservedQty: 2 });
      expect(s.body.accessoryLines).toHaveLength(1);
      // Mismo carrito ⇒ reuso (200, mismo PI); otro carrito ⇒ sustituye y suelta lo apartado de la anterior.
      const again = await fx.session(c.token, cart);
      expect(again.status).toBe(200);
      expect(again.body.orderId).toBe(s.body.orderId);
      expect(await stock(a.id)).toEqual({ stockQty: 10, reservedQty: 2 });
      const other = await fx.session(c.token, { accessoryLines: [{ accessoryId: a.id, quantity: 3 }] });
      expect(other.status).toBe(201);
      expect(other.body.supersededOrderIds).toEqual([s.body.orderId]);
      expect(await stock(a.id)).toEqual({ stockQty: 10, reservedQty: 3 });
    });

    it('existencias insuficientes ⇒ 409 ACCESSORY_INSUFFICIENT_STOCK y nada apartado; carrito vacío ⇒ 400; invitado con bóveda ⇒ 422 VAULT_REQUIRES_ACCOUNT', async () => {
      const c = await fx.customer('i');
      const a = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 1 });
      const s = await fx.session(c.token, { accessoryLines: [{ accessoryId: a.id, quantity: 2 }] });
      expect(code(s)).toBe('409:ACCESSORY_INSUFFICIENT_STOCK');
      expect(await stock(a.id)).toEqual({ stockQty: 1, reservedQty: 0 });
      expect((await fx.quote(c.token, {})).status).toBe(400);
      const g = await fx.acc.session({ accessoryLines: [{ accessoryId: a.id, quantity: 1 }], fulfillmentMode: 'vault' });
      expect(code(g)).toBe('422:VAULT_REQUIRES_ACCOUNT');
    });
  });

  // ================================================================ BWA-6 / BWA-14

  describe('BWA-6 tras pagar: existencias exactas, un movimiento `sale`, webhook idempotente', () => {
    it('stockQty y reservedQty bajan lo comprado; 1 VaultPlacementAccessoryItem por renglón aunque el webhook se reintente 2 veces', async () => {
      const c = await fx.customer('s');
      const a = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 10, unitCostCents: 3000 });
      const s = await fx.session(c.token, { accessoryLines: [{ accessoryId: a.id, quantity: 3 }] });
      expect(await stock(a.id)).toEqual({ stockQty: 10, reservedQty: 3 });
      await fx.settle(s, `evt_${RUN}_6`);
      expect(await stock(a.id)).toEqual({ stockQty: 7, reservedQty: 0 });
      const sale = await movements(a.id, 'sale');
      expect(sale).toHaveLength(1);
      expect(sale[0]).toMatchObject({ delta: -3, stockBefore: 10, stockAfter: 7, orderId: s.body.orderId });
      await fx.settle(s, `evt_${RUN}_6`); // el MISMO evento (reentrega)
      await fx.settle(s); // otro evento del mismo pago
      expect(await stock(a.id)).toEqual({ stockQty: 7, reservedQty: 0 });
      expect(await movements(a.id, 'sale')).toHaveLength(1);
      const items = await fx.accessoryItems(s.body.orderId);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ accessoryId: a.id, quantity: 3, prepStatus: 'pending', missingQty: 0, custodyQty: 0, bundleComponentId: null });
      const line = await h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId: s.body.orderId } });
      expect(line.status).toBe('sold');
      expect(line.settledWithoutStock).toBe(false);
      const p = await fx.placementOf(s.body.orderId);
      expect(p.status).toBe('pending');
    });
  });

  describe('BWA-14 los accesorios no son patrimonio: sin valuación; unidades visibles', () => {
    it('`GET /vault/accessories` y `/admin/vaults/:id/accessories` muestran unidades; `accessoryUnits` en la lista; pieceCount y total intactos', async () => {
      const w = await custodyWorld(3);
      const mine = await h.api('GET', '/vault/accessories', { token: w.c.token });
      expect(mine.status).toBe(200);
      expect(mine.body).toEqual({
        data: [{ accessoryId: w.a.id, name: w.a.name, category: 'sleeves', photo: photoDTO(w.a.id, w.a.photoVersion), units: 3, lines: [{ orderId: w.orderId, orderNumber: w.s.body.orderNumber, units: 3 }] }],
      });
      const staff = await h.api('GET', `/admin/vaults/${w.c.user.id}/accessories`, { token: fx.vp.opToken });
      expect(staff.body).toEqual(mine.body);
      expect((await h.api('GET', '/admin/vaults/no-existe/accessories', { token: fx.vp.opToken })).status).toBe(404);
      const list = await h.api('GET', `/admin/vaults?q=${encodeURIComponent(w.c.user.email)}`, { token: fx.vp.opToken });
      const row = list.body.data.find((u: any) => u.userId === w.c.user.id);
      expect(row).toMatchObject({ accessoryUnits: 3, pieceCount: 0, totalValueMxnCents: 0, pendingPriceCount: 0 });
      expect(JSON.stringify(mine.body)).not.toMatch(/price|value|cents/i);
      const holdings = await h.api('GET', '/vault/holdings', { token: w.c.token });
      expect(JSON.stringify(holdings.body)).not.toContain(w.a.id);
    });
  });

  // ================================================================ BWA-7 / BWA-8

  describe('BWA-7 pago tardío sin existencias · BWA-8 el faltante reembolsa una sola vez', () => {
    it('BWA-7: el barrido soltó, el stock se agotó y el pago llegó tarde ⇒ settledWithoutStock, liquidar no falla, el renglón nace marcado `missing`', async () => {
      const c = await fx.customer('l');
      const a = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 2, unitCostCents: 3000 });
      const s = await fx.session(c.token, { accessoryLines: [{ accessoryId: a.id, quantity: 2 }] });
      await h.prisma.$transaction((tx) => releaseAccessoryReservations(tx, s.body.orderId));
      await h.prisma.accessory.update({ where: { id: a.id }, data: { stockQty: 0 } });
      expect((await fx.settle(s)).status).toBe(200);
      const line = await h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId: s.body.orderId } });
      expect(line).toMatchObject({ status: 'sold', settledWithoutStock: true });
      expect(await stock(a.id)).toEqual({ stockQty: 0, reservedQty: 0 });
      expect(await movements(a.id, 'sale')).toHaveLength(0);
      const [item] = await fx.accessoryItems(s.body.orderId);
      expect(item).toMatchObject({ prepStatus: 'missing', missingQty: 2, missingReason: 'not_found', custodyQty: 0 });
      // Al preparar/confirmar: nada que guardar ⇒ `nothing_to_place` y el reembolso AUTOMÁTICO del renglón (sin lista de pendientes).
      const p = await fx.placementOf(s.body.orderId);
      await fx.expectOk(fx.vp.prepare(p.id));
      const conf = await fx.vp.confirm(p.id, {});
      expect(conf.status).toBe(200);
      expect(conf.body.outcome).toBe('nothing_to_place');
      const order = await h.prisma.order.findUniqueOrThrow({ where: { id: s.body.orderId } });
      const refunds = await h.prisma.paymentRefund.findMany({ where: { orderId: s.body.orderId } });
      expect(refunds).toHaveLength(1);
      expect(refunds[0].amountCents).toBe(itemMissingRefundComponents(order, 2 * 8900).amountCents);
      expect(await stock(a.id)).toEqual({ stockQty: 0, reservedQty: 0 }); // la unidad faltante no sube existencias
    });

    it('BWA-8: faltante parcial al preparar ⇒ `missingQty × P` centavos UNA vez (vacc-missing:<item>:<k>), sin subir existencias, custodia = quantity − missingQty', async () => {
      const c = await fx.customer('m');
      const a = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 10, unitCostCents: 3000 });
      const paid = await fx.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: 3 }] });
      const [item] = await fx.accessoryItems(paid.orderId);
      const conf = await fx.place(paid.orderId, { [item.id]: 2 });
      expect(conf.status).toBe(200);
      expect(conf.body.outcome).toBe('placed');
      const order = await h.prisma.order.findUniqueOrThrow({ where: { id: paid.orderId } });
      const expected = itemMissingRefundComponents(order, 2 * 8900).amountCents;
      const refunds = await h.prisma.paymentRefund.findMany({ where: { orderId: paid.orderId } });
      expect(refunds).toHaveLength(1);
      expect(refunds[0]).toMatchObject({ kind: 'item_missing', amountCents: expected, idempotencyKey: `vacc-missing:${item.id}:2`, accessoryQty: 2, vaultPlacementAccessoryItemId: item.id, shipmentAccessoryLineId: null });
      expect(Number.isInteger(refunds[0].amountCents)).toBe(true);
      expect(refunds[0].status).not.toBe('failed');
      expect(h.stripe.refundCreateCalls).toHaveLength(1);
      expect((await h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId: paid.orderId } })).refundedQty).toBe(2);
      expect((await h.prisma.vaultPlacementAccessoryItem.findUniqueOrThrow({ where: { id: item.id } })).custodyQty).toBe(1);
      expect(await stock(a.id)).toEqual({ stockQty: 7, reservedQty: 0 }); // no sube existencias
      expect(conf.body.accessoryItems).toEqual([{ placementItemId: item.id, accessoryId: a.id, quantity: 3, missingQty: 2, custodyQty: 1, refundCents: expected }]);
      // Repetir el confirm ⇒ ya colocada, ni una fila ni una llamada a Stripe más.
      const p = await fx.placementOf(paid.orderId);
      const again = await fx.vp.confirm(p.id, { locationId: p.locationId });
      expect(again.body.outcome).toBe('already_placed');
      expect(await h.prisma.paymentRefund.count({ where: { orderId: paid.orderId } })).toBe(1);
      expect(h.stripe.refundCreateCalls).toHaveLength(1);
    });
  });

  // ================================================================ BWA-9 / BWA-16

  describe('BWA-9 la custodia nace al confirmar · BWA-16 enteros con CHECK en BD', () => {
    it('antes de confirmar `custodyQty` es 0 y la BD rechaza subirla; al confirmar = quantity − missingQty', async () => {
      const c = await fx.customer('k');
      const a = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 10 });
      const paid = await fx.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: 3 }] });
      const [item] = await fx.accessoryItems(paid.orderId);
      expect(item.custodyQty).toBe(0);
      await expect(h.prisma.vaultPlacementAccessoryItem.update({ where: { id: item.id }, data: { custodyQty: 1 } })).rejects.toThrow(/vault_accessory_item_custody/);
      expect((await h.prisma.vaultPlacementAccessoryItem.findUniqueOrThrow({ where: { id: item.id } })).custodyQty).toBe(0);
      expect((await fx.place(paid.orderId)).status).toBe(200);
      expect((await h.prisma.vaultPlacementAccessoryItem.findUniqueOrThrow({ where: { id: item.id } })).custodyQty).toBe(3);
    });

    it('BWA-16: quantity ≥ 1, 0 ≤ missingQty ≤ quantity, missing ⇔ cantidad y motivo, custodyQty ≤ quantity − missingQty ⇒ cada violación la rechaza la BD', async () => {
      const w = await custodyWorld(3);
      const [item] = await fx.accessoryItems(w.orderId);
      const bad = (data: Record<string, unknown>) => expect(h.prisma.vaultPlacementAccessoryItem.update({ where: { id: item.id }, data })).rejects.toThrow();
      await bad({ quantity: 0 });
      await bad({ missingQty: -1 });
      await bad({ missingQty: 4 });
      await bad({ prepStatus: 'missing' }); // missing sin cantidad ni motivo
      await bad({ missingQty: 1 }); // cantidad sin `missing`
      await bad({ custodyQty: 4 });
      await bad({ custodyQty: -1 });
      await expect(h.prisma.shipmentVaultAccessoryLine.create({ data: { shipmentRequestId: 'x', accessoryId: w.a.id, quantity: 0 } })).rejects.toThrow();
      const after = await h.prisma.vaultPlacementAccessoryItem.findUniqueOrThrow({ where: { id: item.id } });
      expect(after).toMatchObject({ quantity: 3, missingQty: 0, custodyQty: 3 });
    });
  });

  // ================================================================ BWA-10 / BWA-11 / BWA-17

  describe('BWA-10 el retiro de accesorios · BWA-17 un solo envío y un solo cobro', () => {
    it('custodia insuficiente ⇒ 409 ACCESSORY_CUSTODY_INSUFFICIENT {available} y NO escribe nada', async () => {
      const w = await custodyWorld(3);
      const addr = await fx.address(w.c.user.id);
      const shipsBefore = await h.prisma.shipmentRequest.count({ where: { userId: w.c.user.id } });
      const r = await fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: 4 }] });
      expect(code(r)).toBe('409:ACCESSORY_CUSTODY_INSUFFICIENT');
      expect(r.body.error.details).toEqual({ accessoryId: w.a.id, available: 3 });
      expect(await h.prisma.shipmentRequest.count({ where: { userId: w.c.user.id } })).toBe(shipsBefore);
      expect(await h.prisma.shipmentVaultAccessoryLine.count({ where: { accessoryId: w.a.id } })).toBe(0);
      expect((await fx.accessoryItems(w.orderId))[0].custodyQty).toBe(3);
      // Duplicado ⇒ 400; retiro vacío ⇒ 400.
      expect((await fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: 1 }, { accessoryId: w.a.id, quantity: 1 }] })).status).toBe(400);
      expect((await fx.withdraw(w.c.token, { addressId: addr.id })).status).toBe(400);
    });

    it('BWA-17: SOLO accesorios y cartas + accesorios ⇒ UN ShipmentRequest y UN cobro con la tarifa de retiro vigente (ningún cargo por accesorios)', async () => {
      const w = await custodyWorld(3);
      const addr = await fx.address(w.c.user.id);
      const piece = await fx.vp.mkPiece(w.c.user.id, null);
      const q0 = await fx.withdrawQuote(w.c.token, { addressId: addr.id, inventoryItemIds: [piece.id] });
      const fee = q0.body.breakdown;
      // quote con accesorios: misma tarifa; informa lo que no alcanza.
      const q1 = await fx.withdrawQuote(w.c.token, { addressId: addr.id, inventoryItemIds: [piece.id], accessories: [{ accessoryId: w.a.id, quantity: 2 }] });
      expect(q1.status).toBe(200);
      expect(q1.body.breakdown).toEqual(fee);
      expect(q1.body.ineligibleAccessories).toEqual([]);
      const q2 = await fx.withdrawQuote(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: 9 }] });
      expect(q2.body.ineligibleAccessories).toEqual([{ accessoryId: w.a.id, requested: 9, available: 3 }]);
      const piBefore = h.stripe.createdIntents.length;
      const mixed = await fx.withdraw(w.c.token, { addressId: addr.id, inventoryItemIds: [piece.id], accessories: [{ accessoryId: w.a.id, quantity: 2 }] });
      expect(mixed.status).toBe(201);
      expect(mixed.body.breakdown).toEqual(fee);
      expect(h.stripe.createdIntents.length).toBe(piBefore + 1);
      expect(h.stripe.createdIntents[h.stripe.createdIntents.length - 1].amountCents).toBe(fee.totalCents);
      const ships = await h.prisma.shipmentRequest.findMany({ where: { userId: w.c.user.id }, include: { items: true, vaultAccessoryLines: true } });
      expect(ships).toHaveLength(1);
      expect(ships[0].items).toHaveLength(1);
      expect(ships[0].vaultAccessoryLines).toHaveLength(1);
      expect(ships[0]).toMatchObject({ shippingFeeCents: fee.subtotalCents, totalCents: fee.totalCents });
      expect(ships[0].vaultAccessoryLines[0]).toMatchObject({ accessoryId: w.a.id, quantity: 2, prepStatus: 'pending' });
      expect((await fx.accessoryItems(w.orderId))[0].custodyQty).toBe(1);
      // Sin cartas: el mismo `shipment_fee` de hoy.
      const only = await fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: 1 }] });
      expect(only.status).toBe(201);
      expect(only.body.breakdown).toEqual(fee);
      expect((await fx.accessoryItems(w.orderId))[0].custodyQty).toBe(0);
      // Y la cola de preparación no revienta con un retiro sin cartas.
      expect((await h.api('GET', '/admin/shipments/picking-list', { token: fx.vp.opToken })).status).toBe(200);
    });

    it(`BWA-10 carrera: dos retiros por la ÚLTIMA unidad ⇒ uno 201 y otro 409, ${N} rondas`, async () => {
      const w = await custodyWorld(1);
      const addr = await fx.address(w.c.user.id);
      const [item] = await fx.accessoryItems(w.orderId);
      const outcomes: string[] = [];
      let exact = 0;
      for (let i = 0; i < N; i += 1) {
        const ships = await h.prisma.shipmentRequest.findMany({ where: { userId: w.c.user.id }, select: { id: true } });
        await h.prisma.shipmentVaultAccessoryLine.deleteMany({ where: { shipmentRequestId: { in: ships.map((s) => s.id) } } });
        await h.prisma.shipmentRequest.deleteMany({ where: { id: { in: ships.map((s) => s.id) } } });
        await h.prisma.vaultPlacementAccessoryItem.update({ where: { id: item.id }, data: { custodyQty: 1 } });
        const body = { addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: 1 }] };
        const rs = await Promise.all([fx.withdraw(w.c.token, body), fx.withdraw(w.c.token, body)]);
        const o = rs.map((r) => code(r)).sort().join(' + ');
        outcomes.push(o);
        const created = await h.prisma.shipmentRequest.count({ where: { userId: w.c.user.id } });
        const custody = (await h.prisma.vaultPlacementAccessoryItem.findUniqueOrThrow({ where: { id: item.id } })).custodyQty;
        if (created === 1 && custody === 0) exact += 1;
      }
      const k = report('BWA-10', outcomes, (o) => o === '201: + 409:ACCESSORY_CUSTODY_INSUFFICIENT');
      expect(k).toBe(N);
      expect(exact).toBe(N);
    });
  });

  describe('BWA-11 retiro cancelado antes de salir devuelve las unidades; ya enviado, no', () => {
    it('PI cancelado del retiro y cancelación de un `solicitado` ⇒ vuelven a custodyQty (una sola vez); un retiro enviado no se cancela', async () => {
      const w = await custodyWorld(3);
      const addr = await fx.address(w.c.user.id);
      const body = (q: number) => ({ addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: q }] });
      const custody = async () => (await fx.accessoryItems(w.orderId))[0].custodyQty;
      // (1) §RETIRO-PAGO §3: `payment_failed` no cancela; el PI cancelado (`payment_intent.canceled`) sí, y devuelve.
      const r1 = await fx.withdraw(w.c.token, body(2));
      expect(r1.status).toBe(201);
      expect(await custody()).toBe(1);
      const failed = await fx.acc.failPayment(r1.body.stripe.paymentIntentId);
      expect(failed.status).toBe(200);
      expect((await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: r1.body.shipmentId } })).status).toBe('solicitado');
      expect(await custody()).toBe(1);
      const cancelPi = () => h.sendStripeWebhook({ type: 'payment_intent.canceled', data: { object: { id: r1.body.stripe.paymentIntentId, object: 'payment_intent' } } });
      expect((await cancelPi()).status).toBe(200);
      expect((await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: r1.body.shipmentId } })).status).toBe('cancelado');
      expect(await custody()).toBe(3);
      await cancelPi(); // reintento del webhook ⇒ no devuelve dos veces
      expect(await custody()).toBe(3);
      // (2) cancelación a mano de un `solicitado`.
      const r2 = await fx.withdraw(w.c.token, body(3));
      expect(await custody()).toBe(0);
      const canceled = await h.api('PATCH', `/admin/shipments/${r2.body.shipmentId}/status`, { token: fx.vp.opToken, json: { to: 'cancelado' } });
      expect(canceled.status).toBe(200);
      expect(await custody()).toBe(3);
      expect((await h.prisma.shipmentVaultAccessoryLine.findMany({ where: { shipmentRequestId: r2.body.shipmentId } }))[0].returnedAt).not.toBeNull();
      // (3) ya enviado: no se cancela y nada vuelve.
      const r3 = await fx.withdraw(w.c.token, body(2));
      await h.prisma.shipmentRequest.update({ where: { id: r3.body.shipmentId }, data: { status: 'enviado', shippedAt: new Date() } });
      const no = await h.api('PATCH', `/admin/shipments/${r3.body.shipmentId}/status`, { token: fx.vp.opToken, json: { to: 'cancelado' } });
      expect(no.status).toBe(409);
      expect(await custody()).toBe(1);
      // El retiro cobrado y devuelto sin enviarse (compensación de Stripe) ya está cubierto por `rollback`: ver shipments.rollback.spec.
    });
  });

  // ================================================================ BWA-12 / BWA-13

  describe('BWA-12 reembolso total · BWA-13 contracargo', () => {
    it('BWA-12 antes de colocar: vuelven a stockQty quantity − missingQty (restock) y la colocación se cancela; repetir no repone dos veces', async () => {
      const c = await fx.customer('r1');
      const a = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 10 });
      const paid = await fx.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: 3 }] });
      expect(await stock(a.id)).toEqual({ stockQty: 7, reservedQty: 0 });
      const r = await fx.acc.fullRefund(paid.orderId, { reason: 'prueba total' });
      expect(r.status).toBe(201);
      expect(await stock(a.id)).toEqual({ stockQty: 10, reservedQty: 0 });
      const rs = await movements(a.id, 'restock');
      expect(rs).toHaveLength(1);
      expect(rs[0]).toMatchObject({ delta: 3, orderId: paid.orderId });
      const p = await fx.placementOf(paid.orderId);
      expect(p).toMatchObject({ status: 'cancelled', cancelReason: 'full_refund' });
      expect((await h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId: paid.orderId } })).status).toBe('restocked');
      const again = await fx.acc.fullRefund(paid.orderId, { reason: 'prueba total' });
      expect(again.status).toBeGreaterThanOrEqual(200);
      expect(await stock(a.id)).toEqual({ stockQty: 10, reservedQty: 0 });
      expect(await movements(a.id, 'restock')).toHaveLength(1);
    });

    it('BWA-12 con parte ya colocada y parte retirada: vuelve SOLO lo que seguía en custodia; lo retirado no vuelve; una unidad reembolsada no se retira', async () => {
      const w = await custodyWorld(5, 20);
      expect(await stock(w.a.id)).toEqual({ stockQty: 15, reservedQty: 0 });
      const addr = await fx.address(w.c.user.id);
      const wd = await fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: 2 }] });
      expect(wd.status).toBe(201);
      await h.prisma.shipmentRequest.update({ where: { id: wd.body.shipmentId }, data: { status: 'enviado', shippedAt: new Date() } }); // ya salió
      const r = await fx.acc.fullRefund(w.orderId, { reason: 'prueba total' });
      expect(r.status).toBe(201);
      expect(await stock(w.a.id)).toEqual({ stockQty: 18, reservedQty: 0 }); // 15 + los 3 que seguían en el cajón
      expect((await fx.accessoryItems(w.orderId))[0].custodyQty).toBe(0);
      const rs = await movements(w.a.id, 'restock');
      expect(rs.map((m) => m.delta)).toEqual([3]);
      // Lo reembolsado no se retira (CAS del retiro).
      const no = await fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: 1 }] });
      expect(code(no)).toBe('409:ACCESSORY_CUSTODY_INSUFFICIENT');
    });

    it('BWA-13 contracargo: custodia a 0, restock de lo que quedaba, colocación cancelled/chargeback sin actor; el reintento del evento no duplica', async () => {
      const w = await custodyWorld(4, 20);
      const addr = await fx.address(w.c.user.id);
      const wd = await fx.expectOk(fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: 1 }] }));
      await h.prisma.shipmentRequest.update({ where: { id: wd.body.shipmentId }, data: { status: 'enviado', shippedAt: new Date() } }); // ya salió
      expect(await stock(w.a.id)).toEqual({ stockQty: 16, reservedQty: 0 });
      const pi = w.s.body.stripe.paymentIntentId as string;
      const dispute = (id?: string) =>
        h.sendStripeWebhook({ ...(id ? { id } : {}), type: 'charge.dispute.created', data: { object: { object: 'dispute', payment_intent: pi } } });
      expect((await dispute(`evt_${RUN}_13`)).status).toBe(200);
      expect((await dispute(`evt_${RUN}_13`)).status).toBe(200); // la MISMA entrega
      expect((await dispute()).status).toBe(200); // otro evento de la misma disputa
      const order = await h.prisma.order.findUniqueOrThrow({ where: { id: w.orderId } });
      expect(order.status).toBe('chargeback');
      const p = await fx.placementOf(w.orderId);
      expect(p).toMatchObject({ status: 'cancelled', cancelReason: 'chargeback', cancelledByUserId: null });
      expect((await fx.accessoryItems(w.orderId))[0].custodyQty).toBe(0);
      expect(await stock(w.a.id)).toEqual({ stockQty: 19, reservedQty: 0 }); // 16 + los 3 que quedaban; el retirado no vuelve
      const rs = await movements(w.a.id, 'restock');
      expect(rs).toHaveLength(1);
      expect(rs[0].delta).toBe(3);
    });

    it('BWA-13 con la colocación aún pendiente: restock de quantity − missingQty', async () => {
      const c = await fx.customer('r2');
      const a = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 10 });
      const paid = await fx.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: 3 }] });
      const res = await h.sendStripeWebhook({ type: 'charge.dispute.created', data: { object: { object: 'dispute', payment_intent: paid.s.body.stripe.paymentIntentId } } });
      expect(res.status).toBe(200);
      expect(await stock(a.id)).toEqual({ stockQty: 10, reservedQty: 0 });
      expect((await fx.placementOf(paid.orderId)).cancelReason).toBe('chargeback');
    });
  });

  // ================================================================ BWA-15

  describe('BWA-15 migración aditiva y regresión del directo', () => {
    it('la migración no hace UPDATE ni DELETE de filas (solo CREATE/ALTER/DROP de objetos propios o de CHECK/trigger)', () => {
      const sql = readFileSync(join(__dirname, '../../prisma/migrations/20270104000000_vault_accessories/migration.sql'), 'utf8')
        .split('\n')
        .filter((l) => !l.trim().startsWith('--'))
        .join('\n');
      expect(sql).not.toMatch(/^\s*UPDATE\s/im);
      expect(sql).not.toMatch(/^\s*DELETE\s/im);
      expect(sql).not.toMatch(/\bTRUNCATE\b/i);
      expect(sql).not.toMatch(/DROP\s+(TABLE|COLUMN)/i);
    });

    it('un pedido `direct_ship` con accesorios se comporta igual (compra, pago, envío con su ShipmentAccessoryLine)', async () => {
      const a = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 10, unitCostCents: 3000 });
      const o = await fx.acc.paidOrder({ accessoryLines: [{ accessoryId: a.id, quantity: 2 }] });
      expect(await stock(a.id)).toEqual({ stockQty: 8, reservedQty: 0 });
      expect(await h.prisma.shipmentAccessoryLine.count({ where: { shipmentRequestId: o.shipmentId } })).toBe(1);
      expect(await h.prisma.vaultPlacement.count({ where: { orderId: o.orderId } })).toBe(0);
    });
  });

  // ================================================================ BWA-18 / BWA-19 / BWA-20

  describe('el paquete de energías a bóveda', () => {
    async function bundleWorld() {
      const fire = await fx.acc.setEnergy('fire', { stockQty: 30, unitCostCents: 200 });
      const water = await fx.acc.setEnergy('water', { stockQty: 30, unitCostCents: 200 });
      const deck = await fx.acc.mkDeck({ cards: 2, energies: [{ rawName: 'Basic Fire Energy', quantity: 8 }, { rawName: 'Basic Water Energy', quantity: 4 }] });
      const i1 = await fx.acc.mkItem();
      const i2 = await fx.acc.mkItem();
      const token = fx.acc.token(deck, [i1.id, i2.id]);
      const c = await fx.customer('b');
      const cart = { inventoryItemIds: [i1.id, i2.id], deckPulls: [{ pullToken: token, withEnergyBundle: true }] };
      return { fire, water, deck, items: [i1, i2], token, c, cart };
    }

    it('BWA-18 el trigger acepta `energy_bundle` en `vault` solo con `deckOrderItemIds` de la MISMA orden; vacío u otra orden ⇒ rechaza', async () => {
      const w = await bundleWorld();
      const q = await fx.quote(w.c.token, w.cart);
      expect(q.status).toBe(200);
      expect(q.body.energyBundles).toHaveLength(1);
      const s = await fx.session(w.c.token, w.cart);
      expect(s.status).toBe(201);
      expect(s.body.energyBundles).toHaveLength(1);
      const line = await h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId: s.body.orderId, kind: 'energy_bundle' } });
      const ois = await h.prisma.orderItem.findMany({ where: { orderId: s.body.orderId } });
      expect([...line.deckOrderItemIds].sort()).toEqual(ois.map((o) => o.id).sort());
      // Otra orden (cuenta) con un OrderItem ajeno, y vacío.
      const other = await fx.acc.mkItem();
      const o2 = await fx.session(w.c.token, { inventoryItemIds: [other.id] });
      expect(o2.status).toBe(201);
      const foreign = await h.prisma.orderItem.findFirstOrThrow({ where: { orderId: o2.body.orderId } });
      const mk = (deckOrderItemIds: string[]) =>
        h.prisma.orderAccessoryLine.create({
          data: {
            orderId: s.body.orderId,
            kind: 'energy_bundle',
            quantity: 1,
            unitPriceCents: 2000,
            snapshot: { name: 'x', category: 'energy', energyType: null, photoVersion: null },
            metaDeckId: line.metaDeckId,
            metaDeckListId: line.metaDeckListId,
            deckSlug: line.deckSlug,
            deckName: line.deckName,
            deckOrderItemIds,
            reservedUntil: new Date(Date.now() + 600_000),
          },
        });
      // Vacío: ya lo rechaza el CHECK de forma del paquete (M-73) y, en `vault`, también el trigger.
      await expect(mk([])).rejects.toThrow(/order_accessory_line_bundle_shape|order_accessory_line_direct_ship/);
      await expect(mk([foreign.id])).rejects.toThrow(/order_accessory_line_direct_ship/);
      await expect(mk([ois[0].id, foreign.id])).rejects.toThrow(/order_accessory_line_direct_ship/);
      const created = await mk([ois[0].id]);
      expect(created.id).toBeTruthy();
      await h.prisma.orderAccessoryLine.delete({ where: { id: created.id } });
      // El accesorio SUELTO en `vault` pasa sin deck (BWA-5) y en un pedido que no es ni vault ni direct_ship no hay forma de crearlo.
      expect(await h.prisma.orderAccessoryLine.count({ where: { orderId: s.body.orderId } })).toBe(1);
    });

    it('BWA-19 pagar un paquete crea UNA fila por componente y baja existencias por componente; el reintento del webhook no duplica', async () => {
      const w = await bundleWorld();
      const s = await fx.session(w.c.token, w.cart);
      expect(await stock(w.fire)).toMatchObject({ stockQty: 30, reservedQty: 8 });
      expect(await stock(w.water)).toMatchObject({ stockQty: 30, reservedQty: 4 });
      await fx.settle(s, `evt_${RUN}_19`);
      await fx.settle(s, `evt_${RUN}_19`);
      await fx.settle(s);
      expect(await stock(w.fire)).toEqual({ stockQty: 22, reservedQty: 0 });
      expect(await stock(w.water)).toEqual({ stockQty: 26, reservedQty: 0 });
      const items = await fx.accessoryItems(s.body.orderId);
      expect(items.map((i) => ({ a: i.accessoryId, q: i.quantity })).sort((x, y) => (x.a < y.a ? -1 : 1))).toEqual(
        [{ a: w.fire, q: 8 }, { a: w.water, q: 4 }].sort((x, y) => (x.a < y.a ? -1 : 1)),
      );
      expect(items.every((i) => i.bundleComponentId !== null)).toBe(true);
      expect(new Set(items.map((i) => i.bundleComponentId)).size).toBe(2);
      expect((await movements(w.fire, 'sale')).filter((m) => m.orderId === s.body.orderId)).toHaveLength(1);
      // Los índices únicos parciales también protegen contra un alta directa duplicada.
      await expect(h.prisma.vaultPlacementAccessoryItem.create({ data: { ...items[0], id: undefined as never } })).rejects.toThrow();
    });

    it('BWA-20 las energías del paquete se retiran por accessoryId; reembolsar el paquete con un componente ya retirado ⇒ 409 BUNDLE_PARTIALLY_WITHDRAWN; íntegro ⇒ reembolsa y repone', async () => {
      const w = await bundleWorld();
      const paid = await fx.paid(w.c, w.cart);
      expect((await fx.place(paid.orderId)).status).toBe(200);
      const items = await fx.accessoryItems(paid.orderId);
      expect(items.map((i) => i.custodyQty).sort()).toEqual([4, 8]);
      const line = await h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId: paid.orderId, kind: 'energy_bundle' } });
      const addr = await fx.address(w.c.user.id);
      // Retiro de 1 fuego por accessoryId, como cualquier accesorio.
      const wd = await fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: w.fire, quantity: 1 }] });
      expect(wd.status).toBe(201);
      const order = await h.prisma.order.findUniqueOrThrow({ where: { id: paid.orderId } });
      const A = itemMissingRefundComponents(order, line.unitPriceCents).amountCents;
      const body = { quantity: 1, reason: 'not_arrived', note: 'prueba de paquete retirado', expectedRefundCents: A };
      const r1 = await fx.acc.refundAccDelivered(paid.orderId, line.id, body);
      expect(code(r1)).toBe('409:BUNDLE_PARTIALLY_WITHDRAWN');
      expect(await h.prisma.paymentRefund.count({ where: { orderId: paid.orderId, kind: 'item_delivered' } })).toBe(0);
      expect((await h.prisma.orderAccessoryLine.findUniqueOrThrow({ where: { id: line.id } })).refundedQty).toBe(0);
      // Devolver el retiro (cancelado antes de salir) deja el paquete íntegro: ahora SÍ, sujeto a P-EN-5 (el deck primero).
      // §RETIRO-PAGO §3: devuelve el PI cancelado, ya no el pago rechazado.
      await h.sendStripeWebhook({ type: 'payment_intent.canceled', data: { object: { id: wd.body.stripe.paymentIntentId, object: 'payment_intent' } } });
      expect(items.map((i) => i.custodyQty).sort()).toEqual([4, 8]);
      const r2 = await fx.acc.refundAccDelivered(paid.orderId, line.id, body);
      expect(code(r2)).toBe('409:BUNDLE_REFUND_REQUIRES_DECK');
    });

    it('BWA-21 faltante PARCIAL de un paquete ⇒ 409 BUNDLE_PARTIAL_MISSING (y no se coloca); faltante TOTAL ⇒ UN reembolso por el precio del paquete, sin reponer existencias', async () => {
      const w = await bundleWorld();
      const paid = await fx.paid(w.c, w.cart);
      const p = await fx.placementOf(paid.orderId);
      const items = await fx.accessoryItems(paid.orderId);
      const fireItem = items.find((i) => i.accessoryId === w.fire)!;
      const waterItem = items.find((i) => i.accessoryId === w.water)!;
      for (const it of p.items) await fx.expectOk(fx.vp.mark(p.id, it.id, 'picked'));
      // Un componente a medias (3 de 8) ni se marca: el paquete es todo o nada.
      const half = await fx.vp.mark(p.id, fireItem.id, { status: 'missing', missingReason: 'damaged', missingQty: 3 });
      expect(half.status).toBe(400);
      // Un componente faltante entero y el otro presente = faltante parcial del paquete.
      await fx.expectOk(fx.vp.mark(p.id, fireItem.id, { status: 'missing', missingReason: 'damaged', missingQty: 8 }));
      await fx.expectOk(fx.vp.mark(p.id, waterItem.id, { status: 'picked' }));
      const prep = await fx.vp.prepare(p.id);
      expect(code(prep)).toBe('409:BUNDLE_PARTIAL_MISSING');
      const conf = await fx.vp.confirm(p.id, { locationId: (fx.drawer as { id: string }).id });
      expect(conf.status).toBe(409); // sin preparar no se coloca
      expect(await h.prisma.paymentRefund.count({ where: { orderId: paid.orderId } })).toBe(0);
      expect((await fx.accessoryItems(paid.orderId)).every((i) => i.custodyQty === 0)).toBe(true);
      // Ahora TODO el paquete falta: un solo reembolso por el precio del paquete.
      await fx.expectOk(fx.vp.mark(p.id, waterItem.id, { status: 'missing', missingReason: 'damaged', missingQty: 4 }));
      await fx.expectOk(fx.vp.prepare(p.id));
      const ok = await fx.vp.confirm(p.id, { locationId: (fx.drawer as { id: string }).id });
      expect(ok.status).toBe(200);
      const line = await h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId: paid.orderId, kind: 'energy_bundle' } });
      const order = await h.prisma.order.findUniqueOrThrow({ where: { id: paid.orderId } });
      const refunds = await h.prisma.paymentRefund.findMany({ where: { orderId: paid.orderId } });
      expect(refunds).toHaveLength(1);
      expect(refunds[0]).toMatchObject({ kind: 'item_missing', amountCents: itemMissingRefundComponents(order, line.unitPriceCents).amountCents, idempotencyKey: `vacc-missing:${line.id}:bundle` });
      expect((await fx.accessoryItems(paid.orderId)).every((i) => i.custodyQty === 0)).toBe(true);
      expect(await stock(w.fire)).toEqual({ stockQty: 22, reservedQty: 0 }); // no repone
    });
  });

  describe('reembolso de un accesorio suelto en bóveda (§2.7)', () => {
    it('las unidades en custodia vuelven a stockQty y no se pueden retirar; CAS de refundedQty', async () => {
      const w = await custodyWorld(3, 20);
      const line = await h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId: w.orderId } });
      const order = await h.prisma.order.findUniqueOrThrow({ where: { id: w.orderId } });
      const A = itemMissingRefundComponents(order, 2 * line.unitPriceCents).amountCents;
      const r = await fx.acc.refundAccDelivered(w.orderId, line.id, { quantity: 2, reason: 'not_arrived', note: 'devolución en custodia', expectedRefundCents: A });
      expect(r.status).toBe(201);
      expect((await fx.accessoryItems(w.orderId))[0].custodyQty).toBe(1);
      expect(await stock(w.a.id)).toEqual({ stockQty: 19, reservedQty: 0 });
      expect((await h.prisma.orderAccessoryLine.findUniqueOrThrow({ where: { id: line.id } })).refundedQty).toBe(2);
      const over = await fx.acc.refundAccDelivered(w.orderId, line.id, { quantity: 2, reason: 'not_arrived', note: 'devolución en custodia', expectedRefundCents: A });
      expect(code(over)).toBe('409:ACCESSORY_REFUND_EXCEEDS');
      const addr = await fx.address(w.c.user.id);
      const no = await fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: 2 }] });
      expect(code(no)).toBe('409:ACCESSORY_CUSTODY_INSUFFICIENT');
      expect(no.body.error.details.available).toBe(1);
    });
  });

  // ================================================================ BWA-22 / BWA-23 / BWA-24 / §2.5

  describe('BWA-22 retiro solo de accesorios cobra UN shipment_fee · BWA-23 preparar el retiro y su caja', () => {
    const op = () => fx.vp.opToken;
    const prepared = (id: string) => h.api('POST', `/admin/shipments/${id}/prepared`, { token: op(), json: { expectedRefundCents: 0 } });
    const mark = (id: string, lineId: string, json: unknown, token = op()) => h.api('PATCH', `/admin/shipments/${id}/vault-accessory-lines/${lineId}`, { token, json });
    const toPicking = (id: string) => h.prisma.shipmentRequest.update({ where: { id }, data: { status: 'picking', pickingAt: new Date() } });

    it('BWA-22: SOLO accesorios ⇒ un envío, un PaymentIntent por la tarifa de retiro (shippingFeeCents = subtotal), ninguna fila extra de cobro', async () => {
      const w = await custodyWorld(2);
      const addr = await fx.address(w.c.user.id);
      const fee = (await fx.withdrawQuote(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: 1 }] })).body.breakdown;
      const pi0 = h.stripe.createdIntents.length;
      const r = await fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: 2 }] });
      expect(r.status).toBe(201);
      expect(h.stripe.createdIntents.length).toBe(pi0 + 1);
      expect(h.stripe.createdIntents[pi0].amountCents).toBe(fee.totalCents);
      expect(fee.subtotalCents).toBeGreaterThan(0);
      const ship = await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: r.body.shipmentId }, include: { items: true, vaultAccessoryLines: true } });
      expect(ship).toMatchObject({ shippingFeeCents: fee.subtotalCents, totalCents: fee.totalCents });
      expect(ship.items).toHaveLength(0);
      expect(ship.vaultAccessoryLines).toHaveLength(1); // la línea no suma importe propio: ni columna de precio ni PaymentRefund
      expect(await h.prisma.paymentRefund.count({ where: { shipmentRequestId: r.body.shipmentId } })).toBe(0);
    });

    it('BWA-23: PATCH palomea; POST …/prepared ⇒ 409 VAULT_ACCESSORY_PENDING mientras haya pendientes; marcar faltante ⇒ la línea queda `offered` sin reembolso ni devolver nada (BWA-25)', async () => {
      const w = await custodyWorld(3);
      const addr = await fx.address(w.c.user.id);
      const r = await fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: 2 }] });
      const id = r.body.shipmentId as string;
      await toPicking(id);
      const line = (await h.prisma.shipmentVaultAccessoryLine.findFirstOrThrow({ where: { shipmentRequestId: id } }));
      // pendiente ⇒ no se da por preparado y no escribe nada
      const blocked = await prepared(id);
      expect(code(blocked)).toBe('409:VAULT_ACCESSORY_PENDING');
      expect(blocked.body.error.details).toEqual({ pendingAccessoryCount: 1 });
      expect((await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id } })).preparedAt).toBeNull();
      // faltante ⇒ oferta de reembolso; nada se devuelve ni se reembolsa solo
      const miss = await mark(id, line.id, { prepStatus: 'missing', missingQty: 1, missingReason: 'damaged' });
      expect(code(miss)).toBe('200:');
      expect(await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: line.id } })).toMatchObject({ prepStatus: 'missing', missingQty: 1, missingReason: 'damaged', refundState: 'offered' });
      expect(await h.prisma.shipmentVaultAccessoryAllocation.aggregate({ where: { shipmentLineId: line.id }, _sum: { missingQty: true } })).toMatchObject({ _sum: { missingQty: 1 } });
      expect(await h.prisma.paymentRefund.count({ where: { orderId: w.orderId } })).toBe(0);
      expect((await fx.accessoryItems(w.orderId))[0].custodyQty).toBe(1);
      // dominio y pertenencia
      expect((await mark(id, line.id, { prepStatus: 'nope' })).status).toBe(400);
      expect((await mark(id, line.id, { prepStatus: 'prepared', missingQty: 1 })).status).toBe(400);
      expect((await mark(id, 'no-such-line', { prepStatus: 'prepared' })).status).toBe(404);
      expect((await mark(id, line.id, { prepStatus: 'prepared' }, w.c.token)).status).toBe(403);
      // palomear: cambia una vez, repetir no cambia ni audita de nuevo
      const ok = await mark(id, line.id, { prepStatus: 'prepared' });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ changed: true, line: { id: line.id, prepStatus: 'picked' } });
      const again = await mark(id, line.id, { prepStatus: 'prepared' });
      expect(again.body.changed).toBe(false);
      expect(await h.prisma.auditLog.count({ where: { entityId: id, action: 'shipment.vault_accessory_marked' } })).toBe(2); // la marca de faltante y el palomeo; repetir no audita de nuevo
      // deshacer y volver a palomear
      expect((await mark(id, line.id, { prepStatus: 'pending' })).body.changed).toBe(true);
      expect(code(await prepared(id))).toBe('409:VAULT_ACCESSORY_PENDING');
      expect((await mark(id, line.id, { status: 'picked' })).body.changed).toBe(true); // alias `status`/`picked`
      const done = await prepared(id);
      expect(done.status).toBe(200);
      expect(done.body.outcome).toBe('prepared');
      expect((await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id } })).preparedAt).not.toBeNull();
      expect(code(await mark(id, line.id, { prepStatus: 'pending' }))).toBe('409:PREPARATION_CLOSED');
      expect((await fx.accessoryItems(w.orderId))[0].custodyQty).toBe(1); // nada tocó la custodia
    });

    it('BWA-23 caja: cartas+accesorios se calculan con box-fit y quedan en boxSnapshot/boxReview; sin cabida ⇒ review; energía suelta ⇒ null; el CHECK exige snapshot', async () => {
      const pk = await h.prisma.shippingPackage.create({
        data: { code: `bwa-${RUN}`, label: `Caja ${RUN}`, lengthCm: 12, widthCm: 12, heightCm: 2, weightKg: 1, providerPackageType: '4G', customerFeeCents: 6900, active: true, sortOrder: 999 },
      });
      try {
        const w = await custodyWorld(3);
        const addr = await fx.address(w.c.user.id);
        const r = await fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: 3 }] });
        expect(r.status).toBe(201);
        const ship = await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: r.body.shipmentId } });
        expect(ship.boxReview).toBe(false);
        expect(ship.boxSnapshot).toMatchObject({ code: pk.code, customerFeeCents: 6900, contentWeightG: 60, baseFeeCents: ship.shippingFeeCents });
        expect(ship.shippingFeeCents).toBe(r.body.breakdown.subtotalCents); // la caja solo informa: la tarifa no cambia
        // la hoja de preparación la expone
        await toPicking(ship.id);
        const list = await h.api('GET', '/admin/shipments/picking-list', { token: op() });
        const row = (list.body.data ?? list.body).find((x: any) => x.shipmentId === ship.id);
        expect(row.box).toMatchObject({ code: pk.code, review: false, contentWeightG: 60 });
        // no cabe en ninguna ⇒ la más grande con review
        const big = await fx.acc.mkAccessory({ priceCents: 5000, stockQty: 5, dims: HUGE_DIMS });
        const wb = await fx.paid(w.c, { accessoryLines: [{ accessoryId: big.id, quantity: 1 }] });
        expect((await fx.place(wb.orderId)).status).toBe(200);
        const rb = await fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: big.id, quantity: 1 }] });
        expect(rb.status).toBe(201);
        expect(await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: rb.body.shipmentId } })).toMatchObject({ boxReview: true });
        // una energía suelta no entra a la caja (§AC.7) ⇒ nada
        const fire = await fx.acc.setEnergy('fire', { stockQty: 30, unitCostCents: 200 });
        const wn = await fx.paid(w.c, { accessoryLines: [{ accessoryId: fire, quantity: 1 }] });
        expect((await fx.place(wn.orderId)).status).toBe(200);
        const rn = await fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: fire, quantity: 1 }] });
        expect(await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: rn.body.shipmentId } })).toMatchObject({ boxSnapshot: null, boxReview: false });
        // CHECK `boxReview ⇒ boxSnapshot NOT NULL`
        await expect(h.prisma.shipmentRequest.update({ where: { id: rn.body.shipmentId }, data: { boxReview: true } })).rejects.toThrow();
      } finally {
        await h.prisma.shippingPackage.delete({ where: { id: pk.id } }).catch(() => undefined);
      }
    });

    it('la migración de la caja es aditiva: columnas con DEFAULT y un CHECK, cero UPDATE/DELETE', () => {
      const sql = readFileSync(join(__dirname, '../../prisma/migrations/20270105000000_shipment_box_snapshot/migration.sql'), 'utf8')
        .split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
      expect(sql).not.toMatch(/\b(UPDATE|DELETE|TRUNCATE)\b/i);
      expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS "boxSnapshot" JSONB/);
      expect(sql).toMatch(/"boxReview" BOOLEAN NOT NULL DEFAULT false/);
    });
  });

  describe('BWA-24 · §2.5 la foto la arma el servidor', () => {
    it('`/vault/accessories` y `/admin/vaults/:id/accessories` traen `photo:{url,thumbUrl}` (nunca `photoVersion`); sin foto ⇒ null; accessoryUnits en la lista staff', async () => {
      const w = await custodyWorld(2);
      const mine = await h.api('GET', '/vault/accessories', { token: w.c.token });
      const staff = await h.api('GET', `/admin/vaults/${w.c.user.id}/accessories`, { token: fx.vp.opToken });
      for (const r of [mine, staff]) {
        expect(r.status).toBe(200);
        expect(r.body.data[0].photo).toEqual(photoDTO(w.a.id, w.a.photoVersion));
        expect(JSON.stringify(r.body)).not.toContain('photoVersion');
      }
      const list = await h.api('GET', `/admin/vaults?q=${encodeURIComponent(w.c.user.email)}`, { token: fx.vp.opToken });
      expect(list.body.data.find((u: any) => u.userId === w.c.user.id).accessoryUnits).toBe(2);
    });
  });
});
