/**
 * §BOVEDA-WA-ACC_4 §4.2 (BWA-77/78/79/81) — los campos de pedido que el cliente ve igual que el panel, contra Postgres REAL, por HTTP:
 * `lineStatus`, `replacedCard`, `shipments[]`, `vaultStatus`, `vaultPieces[]`, `refunds[]`, `manualRefunds`, `shippingFeeCents`.
 * Casos: reembolso parcial `succeeded`, reemplazo, envío asociado (directo) y retiro con la pieza en camino (bóveda).
 * ⛔ Solo lectura de lo probado; los fixtures siembran filas con Prisma (como `orders-public-status`).
 */
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { ShipPrepDb } from './helpers/ship-prep-db';
import { ORDER_FIELD_CLASS, ORDER_ITEM_FIELD_CLASS, unclassifiedOrderKeys } from '../../src/modules/orders/order-customer-mirror';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { OrderMirrorService, withMirror } from '../../src/modules/orders/order-mirror.service';

const RUN = `epc${Date.now().toString(36)}`;
const FORBIDDEN = ['unitCostCents', 'costCents', 'folio', 'replacedFolio', 'remedy', 'operatorName', 'markedBy', 'idempotencyKey', 'stripeRefundId', 'clabe', 'preparedAt', 'notes', 'note', 'currentLocation', 'currentZone', 'placementId', 'requestedBy', 'failureCode', 'stripePaymentIntentId', 'orderItemId', 'deliveredRefund', 'reason'];
const keysDeep = (v: unknown, acc = new Set<string>()): Set<string> => {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, acc));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { acc.add(k); keysDeep(x, acc); }
  return acc;
};
const REFUND_STATE: Record<string, string> = { requested: 'pending', submitted: 'pending', succeeded: 'succeeded', failed: 'failed' };
/** EXCEPCIÓN `_4` §4.1: `replaced` ⇒ `ready` (reemplazo invisible); `refunded` solo con reembolso `succeeded`. */
const MISSING_KINDS = new Set(['item_missing', 'case_refund', 'order_remaining', 'shipment_fee']);
const LINE: Record<string, string> = { assigned: 'ready', replaced: 'ready', needs_attention: 'preparing', unassigned: 'preparing' };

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
    expect(c.body.shipments[0]).toEqual(expect.objectContaining({ id: adminRow.id, status: 'guia', kind: 'ship', carrier: 'DHL', trackingNumber: 'T-EPC-1' }));
    expect(c.body.shipments[0]).not.toHaveProperty('missingCount'); // EXCEPCIÓN `_4` §4.1
    void adminRow;
    expect(Object.keys(c.body.shipments[0]).sort()).toEqual(['carrier', 'id', 'kind', 'requestedAt', 'status', 'trackingNumber']);
    // reembolso parcial: monto y estado idénticos; el ledger del panel mapeado al vocabulario del cliente
    expect(c.body.refunds).toEqual(a.refunds.map((r: any) => ({ amountCents: r.amountCents, creditCents: 0, cardCents: r.amountCents, state: REFUND_STATE[r.status], kind: MISSING_KINDS.has(r.kind) ? 'refund' : r.kind, createdAt: r.requestedAt })));
    expect(c.body.refunds).toEqual([expect.objectContaining({ amountCents: 25000, state: 'succeeded', kind: 'refund' })]);
    expect(c.body.refundedCents).toBe(a.refunds.filter((r: any) => r.status === 'succeeded').reduce((t: number, r: any) => t + r.amountCents, 0)); // solo `succeeded` (`_4` §4.1)
    expect(c.body.items.find((i: any) => i.inventoryItemId === d.pieces[0].id).refund).toMatchObject({ amountCents: 25000 });
    expect(c.body.manualRefunds).toEqual([]);
    // estado de cada línea sin jerga ↔ `fulfillmentState` del panel
    for (const it of a.items) expect(c.body.items.find((i: any) => i.inventoryItemId === it.inventoryItemId).lineStatus).toBe(it.refund?.status === 'succeeded' ? 'refunded' : LINE[it.fulfillmentState]);
    expect(c.body.vaultStatus).toBeUndefined();
    expect(c.body.vaultPieces).toBeUndefined();
  });

  it('bóveda: reemplazo invisible (`lineStatus` ready, sin `replacedCard`), estado de colocación y piezas con retiro en camino iguales al panel', async () => {
    const u = await db.mkUser('EPC-2');
    const tok = await db.loginCustomer(u.email!);
    const drawer = await db.mkDrawer();
    const v = await db.mkVaultOrder(u.id, { placement: 'placed', locationId: drawer.id });
    // reemplazo: la línea 0 ahora lleva OTRA carta; `replacedInventoryItemId` es la original
    const nuevaCard = await db.mkCard(5000, 'Carta Nueva EPC');
    const spare = await db.mkPiece({ status: 'in_custody', ownerType: 'customer', ownerUserId: u.id, ownershipStatus: 'settled', locationId: drawer.id, cardId: nuevaCard.id });
    await h.prisma.orderItem.update({ where: { id: v.orderItems[0].id }, data: { inventoryItemId: spare.id, replacedInventoryItemId: v.pieces[0].id } });
    // retiro con la otra pieza ya preparada
    const wdId = (await db.mkWithdrawal(u.id, [v.pieces[1].id], 'picking', { prepared: true })).shipment.id;
    const { a, c } = await both(v.order.id, tok);
    expect(c.status).toBe(200);
    const byInv = (b: any, id: string) => b.items.find((i: any) => i.inventoryItemId === id);
    expect(byInv(a, spare.id).fulfillmentState).toBe('replaced');
    expect(byInv(c.body, spare.id).lineStatus).toBe('ready'); // EXCEPCIÓN `_4` §4.1
    expect(byInv(c.body, spare.id).replacedCard).toBeUndefined();
    expect(byInv(c.body, v.pieces[1].id).lineStatus).toBe('ready');
    expect(byInv(c.body, v.pieces[1].id).replacedCard).toBeUndefined();
    // colocación y piezas
    expect(c.body.vaultStatus).toEqual({ status: a.vaultPlacement.status, label: 'Guardado en tu bóveda' });
    const adminPieces = new Map<string, string>(a.vaultPieces.map((p: any) => [p.inventoryItemId, p.state]));
    const cust = new Map<string, string>(c.body.vaultPieces.map((p: any) => [p.inventoryItemId, p.physical.state]));
    expect([...cust.keys()].sort()).toEqual([...adminPieces.keys()].sort());
    const PIECE: Record<string, string> = { in_custody: 'in_drawer', in_packed_withdrawal: 'in_withdrawal', already_withdrawn: 'withdrawn', open_case: 'in_drawer', returned: 'returned', not_customer: 'returned', ambiguous: 'preparing', other_purchase: 'preparing' };
    for (const [id, st] of adminPieces) expect(cust.get(id)).toBe(id === v.pieces[1].id ? 'in_withdrawal' : PIECE[st]); // con retiro vivo manda «en retiro» (BWA-81)
    expect(cust.get(spare.id)).toBe('in_drawer');
    expect(c.body.shipments).toEqual([]); // el retiro NO va en `shipments[]` (BWA-81): sin orderId, puede mezclar piezas de varios pedidos
    // …sino por pieza: la que está en el retiro lleva `withdrawal`, idéntico en panel y cliente; las demás no
    const wdOf = (b: any, id: string) => b.vaultPieces.find((p: any) => p.inventoryItemId === id).withdrawal;
    expect(wdOf(c.body, v.pieces[1].id)).toEqual({ id: wdId, status: 'picking', statusLabel: 'Preparando tu retiro' });
    expect(wdOf(a, v.pieces[1].id)).toEqual(wdOf(c.body, v.pieces[1].id));
    expect(wdOf(c.body, spare.id)).toBeUndefined();
    expect(wdOf(a, spare.id)).toBeUndefined();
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
      expect(unclassifiedOrderKeys(a)).toEqual([]); // BWA-79 anidado, también en el panel
      expect(unclassifiedOrderKeys(c.body)).toEqual([]);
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

  // ================================================================ BWA-79 anidado · BWA-81 · BWA-77 (N≥10 por modo)

  /** PRNG determinista (mulberry32): la semilla se imprime en el título para reproducir una corrida roja. */
  const prng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const SEED = 20261215;
  const N = 10;
  const PIECE: Record<string, string> = { in_custody: 'in_drawer', in_packed_withdrawal: 'in_withdrawal', already_withdrawn: 'withdrawn', open_case: 'in_drawer', returned: 'returned', not_customer: 'returned', ambiguous: 'preparing', other_purchase: 'preparing' };
  const STATUS_LABEL: Record<string, string> = { solicitado: 'Retiro solicitado', picking: 'Preparando tu retiro', guia: 'Guía generada', enviado: 'En camino', entregado: 'Entregado', cancelado: 'Retiro cancelado' };
  const CANCEL_LABEL: Record<string, string> = { emptied_by_refund: 'Cancelado porque se reembolsó tu compra', emptied_by_chargeback: 'Cancelado por contracargo de tu pago' };
  const KNOWN = new Set(Object.keys(CANCEL_LABEL));
  const VAULT_LABELS = ['Por colocar en tu bóveda', 'Guardado en tu bóveda', 'Cancelado: se reembolsó tu compra', 'Cancelado por contracargo', 'Sin piezas por guardar', 'Cancelado'];
  const expectedWd = (sh: { id: string; status: string; cancelReason: string | null }) => ({
    id: sh.id,
    status: sh.status,
    statusLabel: STATUS_LABEL[sh.status],
    ...(sh.status === 'cancelado' ? { ...(sh.cancelReason && KNOWN.has(sh.cancelReason) ? { cancelReason: sh.cancelReason } : {}), cancelLabel: CANCEL_LABEL[sh.cancelReason ?? ''] ?? 'Cancelado' } : {}),
  });
  /** Estado del retiro/placement por sus propias filas: la fuente de la ESPERA, no el panel. */
  const cancelPlacement = (orderId: string, reason: 'full_refund' | 'chargeback' | 'nothing_to_place' | null) =>
    h.prisma.vaultPlacement.update({ where: { orderId }, data: { status: 'cancelled', cancelledAt: new Date(), cancelledByUserId: null, cancelReason: reason, placedAt: null, placedByUserId: null, preparedAt: null, preparedByUserId: null, locationId: null } });

  /** BWA-77: el conjunto `{línea, cantidad, estado, monto de reembolso}` del panel = el del cliente; la diferencia son SOLO las exclusiones de §4.2. */
  const expectParity = (a: any, c: any) => {
    expect(c.shippingFeeCents).toBe(a.shippingFeeCents);
    expect(c.refundedCents).toBe(a.refunds.filter((r: any) => r.status === 'succeeded').reduce((t: number, r: any) => t + r.amountCents, 0));
    expect(c.items).toHaveLength(a.items.length);
    for (const it of a.items) {
      const ci = c.items.find((i: any) => i.inventoryItemId === it.inventoryItemId);
      expect(ci.unitPriceCents).toBe(it.unitPriceCents);
      expect(ci.lineStatus).toBe(it.refund?.status === 'succeeded' ? 'refunded' : LINE[it.fulfillmentState]);
      // el panel trae su propia fila (actor, estado, fallos); el cliente, solo la `succeeded`, con monto y SIN motivo (EXCEPCIÓN `_4` §4.1)
      const accepted = !!it.refund && it.refund.status === 'succeeded';
      expect(!!ci.refund).toBe(accepted);
      if (accepted) expect(ci.refund).toEqual({ amountCents: it.refund.amountCents, refundedAt: expect.any(String) });
      expect(ci).not.toHaveProperty('replacement');
      expect(ci).not.toHaveProperty('replacedCard');
    }
    expect(c.refunds).toEqual(
      a.refunds
        .filter((r: any) => !MISSING_KINDS.has(r.kind) || r.status === 'succeeded') // un reembolso de faltante sin dinero movido no se ve
        .map((r: any) => ({ amountCents: r.amountCents, creditCents: 0, cardCents: r.amountCents, state: REFUND_STATE[r.status], kind: MISSING_KINDS.has(r.kind) ? 'refund' : r.kind, createdAt: r.requestedAt })),
    );
    expect(c.manualRefunds.map((m: any) => m.amountCents)).toEqual((a.manualRefunds ?? []).filter((m: any) => m.status === 'paid').map((m: any) => m.amountCents));
    // `shipments[]` = solo envíos directos del pedido, mismas filas que el panel salvo `preparedAt` y `kind` (cliente: 'ship')
    expect(c.shipments.map((x: any) => x.id)).toEqual(a.shipments.map((x: any) => x.id));
    for (const sh of a.shipments) {
      const { preparedAt, kind, missingCount, ...rest } = sh;
      void preparedAt; void kind; void missingCount; // `missingCount` ⛔ EXCEPCIÓN `_4` §4.1
      // BWA-93: un `cancelado` SIN motivo (cierre por faltante) con dinero de faltante sin `succeeded` se ve «en preparación» (estado previo, sin motivo)
      const hidden = sh.status === 'cancelado' && !sh.cancelReason && a.refunds.some((r: any) => MISSING_KINDS.has(r.kind) && r.status !== 'succeeded');
      if (hidden) {
        const { status: _s, cancelReason: _r, cancelLabel: _l, ...rest2 } = rest as any;
        void _s; void _r; void _l;
        expect(c.shipments.find((x: any) => x.id === sh.id)).toEqual({ ...rest2, status: 'picking', kind: 'ship' });
      } else expect(c.shipments.find((x: any) => x.id === sh.id)).toEqual({ ...rest, kind: 'ship' });
    }
    for (const x of c.shipments) expect(x.kind).toBe('ship');
    if (a.vaultPlacement) {
      expect(c.vaultStatus.status).toBe(a.vaultPlacement.status);
      expect(VAULT_LABELS).toContain(c.vaultStatus.label);
      expect(c.vaultStatus.label).not.toBe(c.vaultStatus.status);
      if (c.vaultStatus.status !== 'cancelled') expect(c.vaultStatus).not.toHaveProperty('cancelReason');
    } else expect(c.vaultStatus).toBeUndefined();
    if (a.vaultPieces) {
      expect(c.vaultPieces.map((p: any) => p.inventoryItemId).sort()).toEqual(a.vaultPieces.map((p: any) => p.inventoryItemId).sort());
      for (const p of a.vaultPieces) {
        const cp = c.vaultPieces.find((x: any) => x.inventoryItemId === p.inventoryItemId);
        expect(cp.physical.state).toBe(p.withdrawal && p.withdrawal.status !== 'cancelado' ? 'in_withdrawal' : PIECE[p.state]);
        expect(cp.withdrawal).toEqual(p.withdrawal); // idéntico en panel y cliente (ambos `undefined` si no hay)
      }
    }
    expect(unclassifiedOrderKeys(c)).toEqual([]);
    expect(FORBIDDEN.filter((k) => keysDeep(c).has(k) && k !== 'reason')).toEqual([]);
  };

  it(`BWA-77 modo ship: ${N} pedidos aleatorios (semilla ${SEED}) con envío cobrado, guía/cancelación y reembolso parcial`, async () => {
    const rnd = prng(SEED);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
    let withRefund = 0;
    let cancelled = 0;
    for (let n = 0; n < N; n++) {
      const u = await db.mkUser(`EPC-S${n}`);
      const tok = await db.loginCustomer(u.email!);
      const prices = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => 5000 * (1 + Math.floor(rnd() * 12)));
      const d = await db.mkDirect({ userId: u.id, guestEmail: null, prices });
      const st = pick(['picking', 'guia', 'cancelado'] as const);
      await h.prisma.shipmentRequest.update({
        where: { id: d.shipment.id },
        data: { status: st, ...(st === 'guia' ? { carrier: pick(['DHL', 'FedEx', 'Estafeta']), trackingNumber: `T-${RUN}-${n}` } : {}), ...(st === 'cancelado' ? { cancelReason: pick(['emptied_by_refund', 'emptied_by_chargeback', 'motivo_interno_nuevo', null]) } : {}) },
      });
      if (st === 'cancelado') cancelled++;
      if (rnd() < 0.6) {
        const idx = Math.floor(rnd() * prices.length);
        const rs = pick(['succeeded', 'failed', 'requested'] as const);
        await h.prisma.paymentRefund.create({
          data: {
            idempotencyKey: `epc:${RUN}:s${n}`, kind: 'item_missing', status: rs, orderId: d.order.id, orderItemId: d.orderItems[idx].id,
            shipmentItemId: d.lines[idx].id, missingReason: 'damaged', amountCents: prices[idx], merchandiseCents: prices[idx], merchandiseIvaCents: 0,
            shippingCents: 0, shippingIvaCents: 0, processingFeeCents: 0, requestedByUserId: db.operatorId, requestedByRole: 'vault_operator', stripeRefundId: `re_${RUN}_s${n}`, ...(rs === 'failed' ? { failedAt: new Date(), succeededAt: null } : rs === 'succeeded' ? { succeededAt: new Date() } : { succeededAt: null }),
          },
        });
        withRefund++;
      }
      const { a, c } = await both(d.order.id, tok);
      expect(c.status).toBe(200);
      expect(c.body.fulfillmentMode).toBe('direct_ship');
      expect(a.shipments).toHaveLength(1);
      expectParity(a, c.body);
      if (st === 'cancelado') {
        const reason = (await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: d.shipment.id } })).cancelReason;
        expect(c.body.shipments[0].cancelLabel).toBe(CANCEL_LABEL[reason ?? ''] ?? 'Cancelado');
        if (!reason || !KNOWN.has(reason)) expect(c.body.shipments[0]).not.toHaveProperty('cancelReason'); // el código interno no se filtra
      } else expect(c.body.shipments[0]).not.toHaveProperty('cancelLabel');
    }
    expect(withRefund).toBeGreaterThan(0); // no vacuo
    expect(cancelled).toBeGreaterThan(0);
  });

  it(`BWA-77/81 modo vault: ${N} pedidos aleatorios (semilla ${SEED}) con colocación, reemplazo y retiros vivos/cancelados por pieza`, async () => {
    const rnd = prng(SEED + 1);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
    const drawer = await db.mkDrawer();
    const seen = { live: 0, cancelled: 0, cancelledPlacement: 0, replaced: 0, unknownReason: 0 };
    for (let n = 0; n < N; n++) {
      const u = await db.mkUser(`EPC-V${n}`);
      const tok = await db.loginCustomer(u.email!);
      const prices = Array.from({ length: 2 + Math.floor(rnd() * 2) }, () => 5000 * (1 + Math.floor(rnd() * 12)));
      const placement = pick(['pending', 'placed', 'cancelled'] as const);
      const v = await db.mkVaultOrder(u.id, { prices, placement: placement === 'cancelled' ? 'pending' : placement, locationId: drawer.id });
      let placementReason: 'full_refund' | 'chargeback' | 'nothing_to_place' | null = null;
      if (placement === 'cancelled') {
        placementReason = pick(['full_refund', 'chargeback', 'nothing_to_place'] as const);
        await cancelPlacement(v.order.id, placementReason);
        seen.cancelledPlacement++;
      }
      if (rnd() < 0.5) {
        const card = await db.mkCard(5000, `Carta Nueva EPC-V${n}`);
        const spare = await db.mkPiece({ status: 'in_custody', ownerType: 'customer', ownerUserId: u.id, ownershipStatus: 'settled', locationId: drawer.id, cardId: card.id });
        await h.prisma.orderItem.update({ where: { id: v.orderItems[0].id }, data: { inventoryItemId: spare.id, replacedInventoryItemId: v.pieces[0].id } });
        seen.replaced++;
      }
      // pieza 1: retiro (vivo o cancelado); pieza 0 se queda en el cajón
      const wdStatus = pick(['solicitado', 'picking', 'guia', 'cancelado'] as const);
      const wd = await db.mkWithdrawal(u.id, [v.pieces[1].id], wdStatus === 'cancelado' ? 'picking' : wdStatus, { prepared: wdStatus === 'guia' || wdStatus === 'picking' });
      let reason: string | null = null;
      if (wdStatus === 'cancelado') {
        reason = pick(['emptied_by_refund', 'emptied_by_chargeback', 'cancelado_por_cliente', null] as const);
        await h.prisma.shipmentRequest.update({ where: { id: wd.shipment.id }, data: { status: 'cancelado', cancelReason: reason } });
        seen.cancelled++;
        if (reason && !KNOWN.has(reason)) seen.unknownReason++;
      }
      const { a, c } = await both(v.order.id, tok);
      expect(c.status).toBe(200);
      expect(c.body.fulfillmentMode).toBe('vault');
      expect(c.body.shipments).toEqual([]); // BWA-81: ningún retiro en `shipments[]`
      expectParity(a, c.body);
      // la ESPERA sale de las filas sembradas, no del panel
      const wdOfPiece = (b: any, id: string) => b.vaultPieces.find((p: any) => p.inventoryItemId === id)?.withdrawal;
      const target = (a.vaultPieces as any[]).find((p) => p.inventoryItemId === v.pieces[1].id);
      if (wdStatus === 'cancelado') expect(wdOfPiece(c.body, v.pieces[1].id)).toEqual(expectedWd({ id: wd.shipment.id, status: 'cancelado', cancelReason: reason }));
      else {
        expect(target.state).toBe('in_custody');
        expect(wdOfPiece(c.body, v.pieces[1].id)).toEqual(expectedWd({ id: wd.shipment.id, status: wdStatus, cancelReason: null }));
        expect(c.body.vaultPieces.find((p: any) => p.inventoryItemId === v.pieces[1].id).physical.state).toBe('in_withdrawal');
        seen.live++;
      }
      expect(wdOfPiece(c.body, v.pieces[0].id)).toBeUndefined();
      // `vaultStatus.label` desde las filas sembradas
      if (placement === 'cancelled') {
        const want = ({ full_refund: 'Cancelado: se reembolsó tu compra', chargeback: 'Cancelado por contracargo', nothing_to_place: 'Sin piezas por guardar' } as Record<string, string>)[placementReason ?? ''] ?? 'Cancelado';
        expect(c.body.vaultStatus).toEqual({ status: 'cancelled', label: want, cancelReason: placementReason });
      } else expect(c.body.vaultStatus).toEqual({ status: placement, label: placement === 'placed' ? 'Guardado en tu bóveda' : 'Por colocar en tu bóveda' }); // sin `cancelReason` fuera de `cancelled`
    }
    expect(seen.cancelled).toBeGreaterThan(0);
    expect(seen.live).toBeGreaterThan(0);
    expect(seen.cancelledPlacement).toBeGreaterThan(0);
  });

  it('BWA-81 un retiro vaciado por reembolso muestra «Cancelado porque se reembolsó tu compra»; un código desconocido, «Cancelado» sin el código', async () => {
    const u = await db.mkUser('EPC-W1');
    const tok = await db.loginCustomer(u.email!);
    const drawer = await db.mkDrawer();
    const v = await db.mkVaultOrder(u.id, { placement: 'placed', locationId: drawer.id });
    const wd = await db.mkWithdrawal(u.id, [v.pieces[1].id], 'solicitado');
    await h.prisma.shipmentRequest.update({ where: { id: wd.shipment.id }, data: { status: 'cancelado', cancelReason: 'emptied_by_refund' } });
    let { a, c } = await both(v.order.id, tok);
    const w = (b: any) => b.vaultPieces.find((p: any) => p.inventoryItemId === v.pieces[1].id).withdrawal;
    expect(w(c.body)).toEqual({ id: wd.shipment.id, status: 'cancelado', statusLabel: 'Retiro cancelado', cancelReason: 'emptied_by_refund', cancelLabel: 'Cancelado porque se reembolsó tu compra' });
    expect(w(a)).toEqual(w(c.body));
    await h.prisma.shipmentRequest.update({ where: { id: wd.shipment.id }, data: { cancelReason: 'fraude_interno_xyz' } });
    ({ a, c } = await both(v.order.id, tok));
    expect(w(c.body)).toEqual({ id: wd.shipment.id, status: 'cancelado', statusLabel: 'Retiro cancelado', cancelLabel: 'Cancelado' });
    expect(JSON.stringify(c.body)).not.toContain('fraude_interno_xyz');
    expect(w(a)).toEqual(w(c.body));
    // el retiro aparece UNA vez por pieza y jamás en `shipments[]`
    expect(c.body.shipments).toEqual([]);
  });

  it('ESP-S3 un retiro cancelado de OTRO usuario (pieza revendida) no aparece en el pedido del dueño actual, ni en panel ni en cliente', async () => {
    const a = await db.mkUser('EPC-S3A');
    const b = await db.mkUser('EPC-S3B');
    const tok = await db.loginCustomer(b.email!);
    const drawer = await db.mkDrawer();
    const v = await db.mkVaultOrder(b.id, { placement: 'placed', locationId: drawer.id });
    // la pieza fue de A (retiro cancelado de A) y se revendió a B
    const wd = await db.mkWithdrawal(a.id, [v.pieces[1].id], 'solicitado');
    await h.prisma.shipmentRequest.update({ where: { id: wd.shipment.id }, data: { status: 'cancelado', cancelReason: 'emptied_by_refund' } });
    const r = await both(v.order.id, tok);
    for (const body of [r.a, r.c.body]) {
      expect(body.vaultPieces.find((p: any) => p.inventoryItemId === v.pieces[1].id)).not.toHaveProperty('withdrawal');
      expect(JSON.stringify(body)).not.toContain(wd.shipment.id);
    }
  });

  it('BWA-79 anidado sobre el detalle PREVIO al filtro (el que arma el servicio): 0 subclaves sin clasificar con envío, reembolso, reemplazo y retiro', async () => {
    const u = await db.mkUser('EPC-N1');
    const drawer = await db.mkDrawer();
    const orders = h.app.get(OrdersService);
    const mirror = h.app.get(OrderMirrorService);
    // directo: envío con guía + reembolso entregado (clientRefundOf)
    const d = await db.mkDirect({ userId: u.id, guestEmail: null });
    await h.prisma.shipmentRequest.update({ where: { id: d.shipment.id }, data: { carrier: 'DHL', trackingNumber: 'T-N1', status: 'guia' } });
    await h.prisma.paymentRefund.create({
      data: {
        idempotencyKey: `epc:${RUN}:n1`, kind: 'item_missing', status: 'succeeded', orderId: d.order.id, orderItemId: d.orderItems[0].id, shipmentItemId: d.lines[0].id,
        missingReason: 'damaged', amountCents: 25000, merchandiseCents: 25000, merchandiseIvaCents: 3448, shippingCents: 0, shippingIvaCents: 0, processingFeeCents: 0,
        requestedByUserId: db.operatorId, requestedByRole: 'vault_operator', stripeRefundId: `re_${RUN}_n1`, succeededAt: new Date(),
      },
    });
    // bóveda: reemplazo (caso con reembolso), retiro vivo y colocación
    const v = await db.mkVaultOrder(u.id, { placement: 'placed', locationId: drawer.id });
    const pi = await h.prisma.vaultPlacementItem.findFirstOrThrow({ where: { orderItemId: v.orderItems[0].id } });
    await h.prisma.replacementCase.create({ data: { source: 'vault_purchase', customerUserId: u.id, originalInventoryItemId: v.pieces[0].id, originOrderItemId: v.orderItems[0].id, placementItemId: pi.id, missingReason: 'not_found', openedAt: new Date(), openedByUserId: u.id } });
    await db.mkWithdrawal(u.id, [v.pieces[1].id], 'picking', { prepared: true });
    let nested = 0;
    for (const id of [d.order.id, v.order.id]) {
      const raw = await orders.getOrder(u.id, id);
      const detail = withMirror(raw, await mirror.forOrder(id));
      expect(unclassifiedOrderKeys(detail)).toEqual([]);
      expect(unclassifiedOrderKeys(raw as never)).toEqual([]); // `replacement` ya no sale (EXCEPCIÓN `_4` §4.1) pero sus claves siguen clasificadas
      expect(unclassifiedOrderKeys((await db.adminOrder(id)).body)).toEqual([]);
      const keys = new Set([...keysDeep(raw), ...keysDeep(detail)]);
      for (const k of ['refund', 'replacement', 'shipment', 'shipments', 'withdrawal']) if (keys.has(k)) nested++;
    }
    expect(nested).toBeGreaterThanOrEqual(5); // no vacuo: los 5 bloques anidados estuvieron presentes
    const detailD = withMirror(await orders.getOrder(u.id, d.order.id), await mirror.forOrder(d.order.id));
    const lineD = (detailD.items as any[]).find((i) => i.inventoryItemId === d.pieces[0].id);
    expect(lineD.refund).toEqual({ amountCents: 25000, refundedAt: expect.any(String) });
    expect(lineD).not.toHaveProperty('replacement');
  });
  it('panel: la razón de una colocación cancelada llega igual que vaultStatus.cancelReason del cliente', async () => {
    const u = await db.mkUser('EPC-CR');
    const v = await db.mkVaultOrder(u.id, { placement: 'pending' });
    await h.prisma.vaultPlacement.update({ where: { orderId: v.order.id }, data: { status: 'cancelled', cancelReason: 'full_refund', cancelledAt: new Date() } });
    expect((await db.adminOrder(v.order.id)).body.vaultPlacement).toMatchObject({ status: 'cancelled', cancelReason: 'full_refund' });
    const vivo = await db.mkVaultOrder(u.id, { placement: 'pending' });
    expect((await db.adminOrder(vivo.order.id)).body.vaultPlacement).not.toHaveProperty('cancelReason');
  });
});
