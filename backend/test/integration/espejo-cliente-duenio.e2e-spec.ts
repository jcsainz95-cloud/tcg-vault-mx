/**
 * §BOVEDA-WA-ACC_3 + _4 (docs/API_CONTRACT_BOVEDA_WA_ACC_3.md, _4.md) — ESPEJO cliente ↔ dueño contra Postgres REAL, por HTTP.
 *  BWA-68/69/70 `accessoryItems` y contadores · BWA-74/75/76 `accessoryLines` y `accessoryUnits` del cliente · BWA-77 paridad de pedido ·
 *  BWA-78 lista blanca (claves prohibidas) · BWA-79 clasificación obligatoria · BWA-80 faltante · BWA-82/83 espejo de bóveda.
 * Solo lectura: nada de lo probado mueve dinero ni inventario (los fixtures sí, por los verbos reales).
 */
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb, Cust } from './helpers/boveda-acc-db';
import { itemMissingRefundComponents } from '../../src/common/money';
import { PHYSICAL_FIELD_CLASS } from '../../src/modules/vault/vault-physical-mirror';
import { ORDER_FIELD_CLASS, ORDER_ITEM_FIELD_CLASS, ORDER_ACCESSORY_LINE_FIELD_CLASS, unclassifiedOrderKeys } from '../../src/modules/orders/order-customer-mirror';

const RUN = `esp${Date.now().toString(36)}`;

/** Claves que el cliente NUNCA debe ver (BWA-78 / §4.4 «No pasa»), en cualquier nivel del cuerpo. */
const FORBIDDEN = [
  'unitCostCents', 'costCents', 'marginCents', 'margin', 'commission', 'deliveredRefund', 'folio', 'replacedFolio', 'remedy', 'operatorName',
  'markedBy', 'markedAt', 'idempotencyKey', 'stripeRefundId', 'clabe', 'preparedAt', 'notes', 'note', 'currentLocation', 'currentZone', 'drawer',
  'placementId', 'inventoryItemIdPlacement', 'locationId', 'actor', 'actorUserId', 'unassignedLines', 'owner', 'email', 'phone', 'shipmentId', 'caseId',
];
const keysDeep = (v: unknown, acc = new Set<string>()): Set<string> => {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, acc));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { acc.add(k); keysDeep(x, acc); }
  return acc;
};

describe('§BOVEDA-WA-ACC_3/_4 — espejo cliente ↔ dueño (Postgres real)', () => {
  let h: E2EHarness;
  let fx: BovedaAccDb;
  let c: Cust;
  let w: Awaited<ReturnType<typeof build>>;
  const admin = () => fx.acc.adminToken;

  async function build() {
    const fire = await fx.acc.setEnergy('fire', { stockQty: 40, unitCostCents: 200 });
    const water = await fx.acc.setEnergy('water', { stockQty: 40, unitCostCents: 200 });
    const sleeves = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 30, unitCostCents: 3000 });
    const deck = await fx.acc.mkDeck({ cards: 2, energies: [{ rawName: 'Basic Fire Energy', quantity: 5 }, { rawName: 'Basic Water Energy', quantity: 3 }] });
    const i1 = await fx.acc.mkItem();
    const i2 = await fx.acc.mkItem();
    const token = fx.acc.token(deck, [i1.id, i2.id]);
    const cust = await fx.customer('esp');
    // Pedido 1: 2 cartas + paquete de energías (Fuego ×5, Agua ×3) + Sleeves ×2; 1 Sleeve faltante al colocar.
    const o1 = await fx.paid(cust, { inventoryItemIds: [i1.id, i2.id], deckPulls: [{ pullToken: token, withEnergyBundle: true }], accessoryLines: [{ accessoryId: sleeves.id, quantity: 2 }] });
    const sleeveItem = (await fx.accessoryItems(o1.orderId)).find((x) => x.accessoryId === sleeves.id)!;
    const placed = await fx.place(o1.orderId, { [sleeveItem.id]: 1 });
    if (placed.status !== 200) throw new Error(`place ${placed.status} ${placed.text}`);
    // Pedido 2: Sleeves ×3 SIN colocar (por colocar).
    const o2 = await fx.paid(cust, { accessoryLines: [{ accessoryId: sleeves.id, quantity: 3 }] });
    return { fire, water, sleeves, cust, o1, o2 };
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    fx = new BovedaAccDb(h, RUN);
    await fx.init();
    w = await build();
    c = w.cust;
  });
  afterAll(async () => {
    await fx?.cleanup();
    await h?.close();
  });

  const panel = async () => (await h.api('GET', `/admin/vaults/${c.user.id}/physical-inventory`, { token: admin() })).body;
  const mine = async (q = '') => h.api('GET', `/vault/physical-inventory${q}`, { token: c.token });

  describe('BWA-68/69/70 — el panel lista accesorios por energía y suma unidades', () => {
    it('accessoryItems: Fuego en el cajón, Agua en el cajón, Sleeves en el cajón + faltante + por colocar; sin fila de paquete', async () => {
      const p = await panel();
      const by = (id: string) => p.accessoryItems.find((a: { accessoryId: string }) => a.accessoryId === id);
      expect(by(w.fire)).toMatchObject({ custodyQty: 5, pendingQty: 0, missingQty: 0, totalQty: 5 });
      expect(by(w.fire).orderRefs[0]).toMatchObject({ orderId: w.o1.orderId, qty: 5 });
      expect(by(w.fire).orderRefs[0].bundleDeckName).toEqual(expect.any(String));
      expect(by(w.water)).toMatchObject({ custodyQty: 3, totalQty: 3 });
      // 2 Sleeves del pedido 1 (1 en el cajón, 1 faltante) + 3 por colocar del pedido 2.
      expect(by(w.sleeves.id)).toMatchObject({ custodyQty: 1, missingQty: 1, pendingQty: 3, totalQty: 5 });
      expect(p.accessoryItems).toHaveLength(3);
      expect(p.accessoryItems[0].accessoryId).toBe(w.sleeves.id); // faltante primero
      expect(p.accessoryItems.some((a: { name: string }) => /paquete/i.test(a.name))).toBe(false);
    });

    it('counts = cartas + accesorios (unidades); `accessories` es el desglose y su total = Σ de sus 4 estados', async () => {
      const p = await panel();
      expect(p.counts.accessories).toEqual({ total: 13, inDrawer: 9, pendingPlacement: 3, missing: 1, inWithdrawal: 0 });
      const a = p.counts.accessories;
      expect(a.total).toBe(a.inDrawer + a.pendingPlacement + a.missing + a.inWithdrawal);
      const cards = p.items.filter((i: { physical: { state: string } }) => i.physical.state === 'in_drawer').length;
      expect(p.counts.inDrawer).toBe(cards + a.inDrawer);
      expect(p.counts.total).toBe(p.items.length + a.total);
      expect(p.counts.unlocated).toBe(0);
    });

    it('cliente sin accesorios ⇒ accessoryItems [] y accessories en 0 (0 regresiones en cartas)', async () => {
      const other = await fx.customer('vacio');
      const r = await h.api('GET', `/admin/vaults/${other.user.id}/physical-inventory`, { token: admin() });
      expect(r.body.accessoryItems).toEqual([]);
      expect(r.body.counts.accessories).toEqual({ total: 0, inDrawer: 0, pendingPlacement: 0, missing: 0, inWithdrawal: 0 });
      expect(r.body.counts.total).toBe(0);
    });
  });

  describe('BWA-82/83 — GET /vault/physical-inventory espeja al panel', () => {
    it('mismos contadores (unlocated plegado), mismas filas de accesorio y mismo conjunto {carta, estado} que el panel', async () => {
      const [p, r] = [await panel(), await mine()];
      expect(r.status).toBe(200);
      // EXCEPCIÓN `_4` §4.1: el faltante en curso (y «por reponer») se pliega en «en tu cajón»; el panel sigue contándolo.
      const pc = p.counts;
      const { missing: _pm, toReplace: _tr, ...pcNoMissing } = pc; // BWA-96: `counts.toReplace` también se OMITE // R4 BWA-84: toda clave `missing*` se OMITE del cliente
      const { missing: _am, ...accNoMissing } = pc.accessories;
      void _pm; void _am; void _tr;
      expect(r.body.counts).toEqual({ ...pcNoMissing, needsAttention: undefined, total: pc.total + pc.toReplace, inDrawer: pc.inDrawer + pc.unlocated + pc.missing + pc.toReplace, unlocated: 0, accessories: { ...accNoMissing, inDrawer: pc.accessories.inDrawer + pc.accessories.missing } });
      expect(r.body.counts).not.toHaveProperty('missing');
      expect(r.body.counts).not.toHaveProperty('toReplace');
      expect(r.body.counts.accessories).not.toHaveProperty('missing');
      expect(r.body.accessoryItems).toEqual(p.accessoryItems.map(({ missingQty, ...a }: { custodyQty: number; missingQty: number }) => ({ ...a, custodyQty: a.custodyQty + missingQty })));
      const key = (i: { card: { name: string; number: string | null; finish: string }; physical: { state: string } }) => `${i.card.name}|${i.card.number}|${i.card.finish}|${['unlocated', 'missing', 'to_replace'].includes(i.physical.state) ? 'in_drawer' : i.physical.state}`;
      expect(r.body.items.map(key).sort()).toEqual(p.items.map(key).sort());
      expect(r.body.items.length).toBeGreaterThan(0);
    });

    it('el cliente ve «Energía Fuego ×5 en tu cajón» y la línea de paquete única en su pedido (BWA-83)', async () => {
      const r = await mine();
      const fire = r.body.accessoryItems.find((a: { accessoryId: string }) => a.accessoryId === w.fire);
      expect(fire).toMatchObject({ custodyQty: 5, pendingQty: 0 });
      const o = await h.api('GET', `/orders/${w.o1.orderId}`, { token: c.token });
      const bundles = o.body.accessoryLines.filter((l: { kind: string }) => l.kind === 'energy_bundle');
      expect(bundles).toHaveLength(1);
      expect(bundles[0].components).toEqual(expect.arrayContaining([{ energyType: 'fire', quantity: 5 }, { energyType: 'water', quantity: 3 }]));
    });

    it('BWA-78/82 el cuerpo del cliente no contiene ninguna clave prohibida y toda clave suya está clasificada `client`', async () => {
      const r = await mine();
      const ks = keysDeep(r.body);
      expect(FORBIDDEN.filter((k) => ks.has(k))).toEqual([]);
      for (const k of ks) {
        const bare = PHYSICAL_FIELD_CLASS[k] ?? PHYSICAL_FIELD_CLASS[`counts.${k}`] ?? PHYSICAL_FIELD_CLASS[`items.${k}`] ?? PHYSICAL_FIELD_CLASS[`physical.${k}`] ?? PHYSICAL_FIELD_CLASS[`origin.${k}`] ?? PHYSICAL_FIELD_CLASS[`accessoryItems.${k}`];
        // claves de la carta, de la foto, de orderRefs y de counts.accessories no son del DTO del panel de primer nivel
        if (bare !== undefined) expect(bare).toBe('client');
      }
      expect(ks.has('inventoryItemId')).toBe(false);
    });

    it('BWA-79 toda clave del DTO del panel está clasificada (clave nueva sin clasificar ⇒ rojo)', async () => {
      const p = await panel();
      const unclassified: string[] = [];
      const need = (prefix: string, o: Record<string, unknown>) => Object.keys(o).forEach((k) => { if (!(`${prefix}${k}` in PHYSICAL_FIELD_CLASS)) unclassified.push(`${prefix}${k}`); });
      need('', p);
      need('counts.', p.counts);
      for (const it of p.items) { need('items.', it); need('physical.', it.physical); if (it.origin) need('origin.', it.origin); }
      for (const a of p.accessoryItems) need('accessoryItems.', a);
      expect(unclassified).toEqual([]);
    });

    it('el parámetro userId se ignora: 0 filas ajenas (N=10 pares)', async () => {
      const others: Cust[] = [];
      for (let i = 0; i < 10; i += 1) others.push(await fx.customer(`aj${i}`));
      const base = await mine();
      for (const o of others) {
        const r = await mine(`?userId=${o.user.id}`);
        expect(r.status).toBe(200);
        expect(r.body).toEqual(base.body);
        const theirs = await h.api('GET', '/vault/physical-inventory', { token: o.token });
        expect(theirs.body.accessoryItems).toEqual([]);
        expect(theirs.body.items).toEqual([]);
      }
      // sin sesión ⇒ 401
      expect((await h.api('GET', '/vault/physical-inventory')).status).toBe(401);
    });
  });

  describe('BWA-71 — retiro con faltante visto igual por ambos', () => {
    it('retiro picking de 2 Fuego con 1 faltante offered: inWithdrawal 1, missing 1 en panel y cliente', async () => {
      const addr = (await h.prisma.address.findFirst({ where: { userId: c.user.id } })) ?? (await fx.address(c.user.id));
      const wd = await fx.withdraw(c.token, { addressId: addr.id, accessories: [{ accessoryId: w.fire, quantity: 2 }] });
      expect(wd.status).toBe(201);
      const sid = wd.body.shipmentId as string;
      await h.prisma.shipmentRequest.update({ where: { id: sid }, data: { status: 'picking', pickingAt: new Date() } });
      const line = await h.prisma.shipmentVaultAccessoryLine.findFirstOrThrow({ where: { shipmentRequestId: sid } });
      const m = await h.api('PATCH', `/admin/shipments/${sid}/vault-accessory-lines/${line.id}`, { token: fx.vp.opToken, json: { prepStatus: 'missing', missingQty: 1, missingReason: 'damaged' } });
      expect(m.status).toBe(200);
      const [p, r] = [await panel(), await mine()];
      const f = (b: { accessoryItems: { accessoryId: string; missingQty: number; custodyQty: number; inWithdrawalQty: number }[] }) => b.accessoryItems.find((a) => a.accessoryId === w.fire)!;
      expect(f(p)).toMatchObject({ custodyQty: 3, inWithdrawalQty: 1, missingQty: 1, totalQty: 5 });
      // el panel ve el faltante; el cliente lo ve plegado en su cajón (`_4` §4.1)
      // R4 §4.5c: el faltante de un RETIRO va a `inWithdrawalQty` (no al cajón) y ninguna clave `missing*` viaja.
      const { missingQty: _mq, ...fp } = f(p);
      void _mq;
      expect(f(r.body)).toEqual({ ...fp, inWithdrawalQty: f(p).inWithdrawalQty + 1 });
      const { missing: _m2, ...accP } = p.counts.accessories;
      void _m2;
      // el panel cuenta 2 faltantes (1 de colocación + 1 del retiro): el de colocación sigue en el cajón, el del retiro va a «en retiro»
      expect(r.body.counts.accessories).toEqual({ ...accP, inDrawer: p.counts.accessories.inDrawer + p.counts.accessories.missing - 1, inWithdrawal: p.counts.accessories.inWithdrawal + 1 });
      expect(r.body.counts.inWithdrawal).toBe(p.counts.inWithdrawal + 1);
      // BWA-80 (reemplazado): el panel ve el faltante del paquete (en unidades del PAQUETE) y su oferta; el cliente, su línea normal.
      const before = await h.api('GET', `/orders/${w.o1.orderId}`, { token: c.token });
      const bl = before.body.accessoryLines.find((l: { kind: string }) => l.kind === 'energy_bundle');
      expect(bl).not.toHaveProperty('missingQty');
      expect(bl).not.toHaveProperty('missingRefund');
      expect(bl.refund).toBeNull();
      const pb = (await h.api('GET', `/admin/orders/${w.o1.orderId}`, { token: admin() })).body.accessoryLines.find((l: { kind: string }) => l.kind === 'energy_bundle');
      expect(pb).toMatchObject({ missingQty: 1, missingRefund: { state: 'offered', lastAttemptFailed: false } });
    });

    it('BWA-80 (reemplazado) accesorio suelto: faltante `offered` invisible; tras refund-missing y `succeeded`, `refund` con el monto del panel', async () => {
      const k = await fx.customer('f80');
      const acc = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 20, unitCostCents: 3000 });
      const paid = await fx.paid(k, { accessoryLines: [{ accessoryId: acc.id, quantity: 3 }] });
      expect((await fx.place(paid.orderId)).status).toBe(200);
      const addr = await fx.address(k.user.id);
      const wd = await fx.withdraw(k.token, { addressId: addr.id, accessories: [{ accessoryId: acc.id, quantity: 3 }] });
      const sid = wd.body.shipmentId as string;
      await h.prisma.shipmentRequest.update({ where: { id: sid }, data: { status: 'picking', pickingAt: new Date() } });
      const line = await h.prisma.shipmentVaultAccessoryLine.findFirstOrThrow({ where: { shipmentRequestId: sid } });
      expect((await h.api('PATCH', `/admin/shipments/${sid}/vault-accessory-lines/${line.id}`, { token: fx.vp.opToken, json: { prepStatus: 'missing', missingQty: 1, missingReason: 'damaged' } })).status).toBe(200);
      const get = async () => (await h.api('GET', `/orders/${paid.orderId}`, { token: k.token })).body.accessoryLines[0];
      expect(await get()).toMatchObject({ quantity: 3, refund: null });
      expect(await get()).not.toHaveProperty('missingQty');
      expect(await get()).not.toHaveProperty('missingRefund');
      const order = await h.prisma.order.findUniqueOrThrow({ where: { id: paid.orderId } });
      const cents = itemMissingRefundComponents(order, 8900).amountCents;
      const ok = await h.api('POST', `/admin/shipments/${sid}/vault-accessory-lines/${line.id}/refund-missing`, { token: admin(), json: { expectedRefundCents: cents } });
      expect(ok.status).toBe(201);
      // con el dinero sin mover (`submitted`) sigue normal; con `succeeded` sale «Reembolsada · MX$X»
      const rows = await h.prisma.paymentRefund.findMany({ where: { orderId: paid.orderId } });
      if (rows.some((r) => r.status !== 'succeeded')) expect((await get()).refund).toBeNull();
      for (const r of rows) await h.prisma.paymentRefund.update({ where: { id: r.id }, data: { status: 'succeeded', stripeRefundId: r.stripeRefundId ?? `re_${RUN}_${r.id}`, submittedAt: r.submittedAt ?? new Date(), succeededAt: new Date() } });
      const done = await get();
      expect(done.refund).toEqual({ state: 'succeeded', refundCents: cents });
      // el panel ve la misma línea con el mismo faltante
      const a = await h.api('GET', `/admin/orders/${paid.orderId}`, { token: admin() });
      expect(a.body.accessoryLines[0]).toMatchObject({ missingQty: 1, missingRefund: { state: 'refunded', refundCents: cents } });
      // y «qué debe haber» (cliente y panel): 2 en retiro, 0 faltante (ya pagado)
      const pi = (await h.api('GET', `/admin/vaults/${k.user.id}/physical-inventory`, { token: admin() })).body;
      const mi = (await h.api('GET', '/vault/physical-inventory', { token: k.token })).body;
      expect(pi.accessoryItems[0]).toMatchObject({ inWithdrawalQty: 2, missingQty: 0, totalQty: 2 });
      expect(mi.accessoryItems).toEqual(pi.accessoryItems.map(({ missingQty: _q, ...a }: { missingQty: number }) => (void _q, a)));
    });
  });

  describe('BWA-74/75/76/77/78/79 — el pedido del cliente espeja al del panel', () => {
    it('BWA-74/77 accessoryLines del cliente = las del panel salvo `deliveredRefund`; precios cobrados idénticos', async () => {
      const [a, r] = [await h.api('GET', `/admin/orders/${w.o1.orderId}`, { token: admin() }), await h.api('GET', `/orders/${w.o1.orderId}`, { token: c.token })];
      expect(r.status).toBe(200);
      expect(r.body.accessoryLines).toHaveLength(2);
      const strip = (l: Record<string, unknown>) => { const { deliveredRefund, missingQty, missingRefund, ...rest } = l; void deliveredRefund; void missingQty; void missingRefund; return { ...rest, refund: null }; }; // `_4` §4.1: faltante no reembolsado ⇒ línea normal
      expect(r.body.accessoryLines).toEqual(a.body.accessoryLines.map(strip));
      expect(a.body.accessoryLines.every((l: Record<string, unknown>) => 'deliveredRefund' in l)).toBe(true);
      expect(r.body.accessoryLines.every((l: Record<string, unknown>) => !('deliveredRefund' in l))).toBe(true);
      expect(r.body.shippingFeeCents).toBe(a.body.shippingFeeCents);
      expect(r.body.items.map((i: { inventoryItemId: string; unitPriceCents: number }) => [i.inventoryItemId, i.unitPriceCents]).sort()).toEqual(
        a.body.items.map((i: { inventoryItemId: string; unitPriceCents: number }) => [i.inventoryItemId, i.unitPriceCents]).sort(),
      );
    });

    it('BWA-78 el cuerpo de GET /orders/:id no contiene ninguna clave prohibida y sus claves están todas en la lista blanca', async () => {
      const r = await h.api('GET', `/orders/${w.o1.orderId}`, { token: c.token });
      expect(FORBIDDEN.filter((k) => keysDeep(r.body).has(k))).toEqual([]);
      for (const k of Object.keys(r.body)) expect(ORDER_FIELD_CLASS[k]).toBe('client');
      for (const i of r.body.items) for (const k of Object.keys(i)) expect(ORDER_ITEM_FIELD_CLASS[k]).toBe('client');
      for (const l of r.body.accessoryLines) for (const k of Object.keys(l)) expect(ORDER_ACCESSORY_LINE_FIELD_CLASS[k]).toBe('client');
      expect(r.body.stripePaymentIntentId).toBeUndefined();
    });

    it('BWA-79 toda clave de GET /admin/orders/:id (y de sus items y líneas) está clasificada', async () => {
      const a = await h.api('GET', `/admin/orders/${w.o1.orderId}`, { token: admin() });
      expect(Object.keys(a.body).filter((k) => !(k in ORDER_FIELD_CLASS))).toEqual([]);
      for (const i of a.body.items) expect(Object.keys(i).filter((k) => !(k in ORDER_ITEM_FIELD_CLASS))).toEqual([]);
      for (const l of a.body.accessoryLines) expect(Object.keys(l).filter((k) => !(k in ORDER_ACCESSORY_LINE_FIELD_CLASS))).toEqual([]);
    });

    it('BWA-75 GET /orders trae accessoryUnits (paquete = su quantity) y omite el campo sin accesorios', async () => {
      const r = await h.api('GET', '/orders?page=1&pageSize=50', { token: c.token });
      const by = (id: string) => r.body.data.find((o: { id: string }) => o.id === id);
      expect(by(w.o1.orderId).accessoryUnits).toBe(3); // 1 paquete + 2 sleeves
      expect(by(w.o2.orderId).accessoryUnits).toBe(3);
      const plain = await fx.customer('sin');
      expect((await h.api('GET', '/orders', { token: plain.token })).body.data).toEqual([]);
    });

    it('BWA-77 N=10 pedidos de bóveda con accesorios (cantidad y faltante aleatorios): líneas y envío cobrado iguales en panel y cliente (el faltante no reembolsado, como línea normal)', async () => {
      let seed = 20261216;
      const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const k = await fx.customer('n10');
      let withMissing = 0;
      for (let n = 0; n < 10; n++) {
        const acc = await fx.acc.mkAccessory({ priceCents: 5000 + 100 * n, stockQty: 20, unitCostCents: 2000 });
        const qty = 1 + Math.floor(rnd() * 3);
        const paid = await fx.paid(k, { accessoryLines: [{ accessoryId: acc.id, quantity: qty }] });
        const missing = rnd() < 0.5 ? 1 : 0;
        const item = (await fx.accessoryItems(paid.orderId)).find((x) => x.accessoryId === acc.id)!;
        expect((await fx.place(paid.orderId, missing ? { [item.id]: missing } : {})).status).toBe(200);
        if (missing) withMissing++;
        const [a, r] = [await h.api('GET', `/admin/orders/${paid.orderId}`, { token: admin() }), await h.api('GET', `/orders/${paid.orderId}`, { token: k.token })];
        expect(r.status).toBe(200);
        const strip = (l: Record<string, unknown>) => { const { deliveredRefund, missingQty, missingRefund, ...rest } = l; void deliveredRefund; void missingQty; void missingRefund; return { ...rest, refund: null }; };
        expect(r.body.accessoryLines).toEqual(a.body.accessoryLines.map(strip));
        expect(r.body.accessoryLines[0]).toMatchObject({ quantity: qty, refund: null });
        expect(r.body.accessoryLines[0]).not.toHaveProperty('missingQty');
        expect(a.body.accessoryLines[0]).toMatchObject({ missingQty: missing }); // el panel sí lo ve (BWA-87)
        expect(r.body.shippingFeeCents).toBe(a.body.shippingFeeCents);
        expect(r.body.fulfillmentMode).toBe('vault');
        expect(unclassifiedOrderKeys(r.body)).toEqual([]);
      }
      expect(withMissing).toBeGreaterThan(0);
      expect(withMissing).toBeLessThan(10);
    });

    it('BWA-76 un pedido ajeno no se lee', async () => {
      const other = await fx.customer('ajeno');
      const r = await h.api('GET', `/orders/${w.o1.orderId}`, { token: other.token });
      expect(r.status).toBe(404);
      expect(JSON.stringify(r.body)).not.toContain('accessoryLines');
    });
  });
});
