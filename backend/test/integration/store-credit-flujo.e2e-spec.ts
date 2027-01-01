/**
 * §CREDITO-TIENDA — el ciclo de punta a punta contra Postgres REAL: oferta → elegir crédito → recibir y verificar →
 * pay-credit → compra mixta → reembolso parcial → compra 100 % crédito → reembolso total, con el libro cuadrado en cada
 * paso. Además: el faltante de accesorio re-ofrecido tras fallar (un solo abono) y `seedE2E` sobre usuarios con abonos.
 */
import { randomUUID } from 'crypto';
import { E2E_CARDS, E2E_FOLIOS, E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { itemMissingRefundComponents } from '../../src/common/money';
import { MAIL_PORT } from '../../src/modules/mail/mail.port';
import { unclassifiedOrderKeys } from '../../src/modules/orders/order-customer-mirror';
import { StoreCreditService } from '../../src/modules/store-credit/store-credit.service';
import { BovedaAccDb } from './helpers/boveda-acc-db';
import { pinBuylistEsDialsOff } from './helpers/buylist-es-dials';
import { E2EHarness } from './helpers/e2e-app';
import { ShipPrepDb } from './helpers/ship-prep-db';
import { seedUsableAddress } from './helpers/usable-address';

const RUN = `scfl${Date.now().toString(36)}`;
const CLABE = '012345678901234567';

describe('§CREDITO-TIENDA — de punta a punta (Postgres real)', () => {
  let h: E2EHarness;
  let db: ShipPrepDb;
  let acc: BovedaAccDb;
  let credit: StoreCreditService;
  let restoreEsDials: (() => Promise<void>) | undefined;
  let operator: string;
  let admin: string;
  let cardId: string;
  let seq = 0;

  const KEYS = ['store_credit_enabled', 'store_credit_bonus_pct', 'buylist_cap_per_month_cents', 'buylist_max_open_requests'];
  let settingsBefore: { key: string; valueJson: unknown }[] = [];
  const setDial = (key: string, value: string | number) =>
    h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value }, update: { valueJson: value } });

  const ok = async (method: 'GET' | 'POST' | 'PATCH' | 'PUT', path: string, token?: string, json?: unknown) => {
    const res = await h.api(method, path, { token, json });
    if (res.status >= 300) throw new Error(`${method} ${path} → ${res.status} ${res.text}`);
    return res.body as any;
  };

  beforeAll(async () => {
    h = await E2EHarness.create((b) => b.overrideProvider(MAIL_PORT).useValue({ send: async () => ({}) }));
    restoreEsDials = await pinBuylistEsDialsOff(h.prisma);
    await seedE2E(h.prisma);
    db = new ShipPrepDb(h, RUN);
    await db.init();
    acc = new BovedaAccDb(h, RUN);
    await acc.init();
    credit = h.app.get(StoreCreditService);
    [operator, admin] = await Promise.all([E2E_USERS.operator, E2E_USERS.admin].map((u) => h.login(u.email, u.password)));
    cardId = (await h.prisma.card.findUniqueOrThrow({ where: { externalId: E2E_CARDS.charizard.externalId } })).id;
    settingsBefore = await h.prisma.configSetting.findMany({ where: { key: { in: KEYS } } });
    await setDial('store_credit_enabled', 'on');
    await setDial('store_credit_bonus_pct', 10);
    await setDial('buylist_cap_per_month_cents', 2_000_000_000);
    await setDial('buylist_max_open_requests', 20);
  });

  afterAll(async () => {
    await h.prisma.configSetting.deleteMany({ where: { key: { in: KEYS } } });
    for (const s of settingsBefore) await setDial(s.key, s.valueJson as string);
    await restoreEsDials?.();
    await h?.close();
  });

  beforeEach(() => {
    h.stripe.refundOutcome = 'ok';
  });

  // ---------------------------------------------------------------- libro

  /** Saldo = suma del libro = último `balanceAfterCents`, y el apartado vivo esperado. */
  async function cuadre(userId: string, balanceCents: number, reservedCents = 0) {
    const [balance, sum, last] = await Promise.all([
      credit.getBalance(userId),
      h.prisma.storeCreditEntry.aggregate({ where: { userId }, _sum: { amountCents: true } }),
      h.prisma.storeCreditEntry.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 }),
    ]);
    expect({ saldo: balance.balanceCents, apartado: balance.reservedCents, libro: sum._sum.amountCents ?? 0 }).toEqual({
      saldo: balanceCents,
      apartado: reservedCents,
      libro: balanceCents,
    });
    expect(last[0]?.balanceAfterCents ?? 0).toBe(balanceCents);
  }

  /** Vendedor-comprador propio, con dirección. */
  async function persona() {
    const tpl = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email } });
    const email = `${RUN}-${(seq += 1)}@e2e.local`;
    const u = await h.prisma.user.create({
      data: { email, name: 'Ciclo Crédito', firstName: 'Ciclo', lastName: 'Crédito', role: 'customer', passwordHash: tpl.passwordHash, phone: tpl.phone, emailVerified: true },
    });
    await seedUsableAddress(h.prisma, u.id);
    const address = await h.prisma.address.findFirstOrThrow({ where: { userId: u.id } });
    return { id: u.id, addressId: address.id, token: await h.login(email, E2E_USERS.customer.password) };
  }
  type Persona = Awaited<ReturnType<typeof persona>>;

  /** Vende `lines` cartas eligiendo crédito y cobra: devuelve lo abonado. */
  async function vende(p: Persona, lines: number): Promise<number> {
    const { sellRequestId: id } = await ok('POST', '/buylist/requests', p.token, {
      items: Array.from({ length: lines }, () => ({ cardId, productType: 'raw', rawCondition: 'NM' })),
      clabe: CLABE,
      addressId: p.addressId,
    });
    const items = (await ok('GET', `/admin/buylist/${id}`, admin)).items as { id: string }[];
    await ok('POST', `/admin/buylist/${id}/offer`, admin, { lines: items.map((i) => ({ itemId: i.id, decision: 'buy' })) });
    await ok('POST', `/buylist/requests/${id}/offer-response`, p.token, { decision: 'accept', payoutMethod: 'store_credit' });
    await ok('POST', `/admin/buylist/${id}/confirm-shipment`, operator, {});
    await ok('POST', `/admin/buylist/${id}/receive`, operator);
    await ok('POST', `/admin/buylist/${id}/verify`, operator);
    for (const i of items) await ok('PATCH', `/admin/buylist/items/${i.id}/decision`, operator, { decision: 'approve' });
    const detail = await ok('GET', `/admin/buylist/${id}`, admin);
    const net = detail.storeCredit.netCents as number;
    expect(net).toBeGreaterThan(detail.payout.netCents);
    await ok('POST', `/admin/buylist/${id}/pay-credit`, admin, { expectedNetCents: net });
    await ok('POST', `/admin/buylist/${id}/pay-credit`, admin, { expectedNetCents: net }); // repetir no abona otra vez
    return net;
  }

  async function pieza() {
    const tpl = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { folio: E2E_FOLIOS.listedCharizard } });
    const p = await h.prisma.inventoryItem.create({
      data: {
        folio: `E2E-${RUN}-${(seq += 1)}`,
        cardId: tpl.cardId,
        productType: 'raw',
        rawCondition: 'NM',
        finish: 'normal',
        ownerType: 'platform',
        status: 'listed',
        acquisitionType: 'compra',
        acquisitionCostCents: 1000,
        locationId: tpl.locationId,
      },
    });
    return p.id;
  }

  const quote = (p: Persona, ids: string[]) => ok('POST', '/checkout/quote', p.token, { inventoryItemIds: ids, useStoreCredit: true });
  const session = (p: Persona, ids: string[], expectedCreditCents: number) =>
    ok('POST', '/checkout/session', p.token, { inventoryItemIds: ids, useStoreCredit: true, expectedCreditCents });
  const orderOf = (id: string) => h.prisma.order.findUniqueOrThrow({ where: { id } });

  it('oferta → crédito → pay-credit → compra mixta → reembolso parcial → compra 100 % crédito → reembolso total', async () => {
    const p = await persona();
    await cuadre(p.id, 0);

    // 1. Vende en crédito.
    const first = await vende(p, 2);
    await cuadre(p.id, first);

    // 2. Compra mixta: tantas piezas como haga falta para pasar del saldo.
    const ids = [await pieza(), await pieza()];
    let q = await quote(p, ids);
    while (q.breakdown.totalCents <= first + 1000) {
      ids.push(await pieza());
      q = await quote(p, ids);
    }
    const T = q.breakdown.totalCents as number;
    const K = q.storeCredit.appliedCents as number;
    expect(K).toBe(first);
    const s = await session(p, ids, K);
    const pi = s.stripe.paymentIntentId as string;
    await cuadre(p.id, 0, K);
    expect((await quote(p, ids)).storeCredit).toMatchObject({ balanceCents: K, appliedCents: K });
    const paid = await h.sendStripeWebhook({
      type: 'payment_intent.succeeded',
      data: { object: { id: pi, object: 'payment_intent', amount: T - K, amount_received: T - K, currency: 'mxn' } },
    });
    expect(paid.status).toBe(200);
    h.stripe.chargedByIntent.set(pi, T - K);
    expect((await orderOf(s.orderId)).status).toBe('settled');
    await cuadre(p.id, 0);

    // Panel y reporte antes de devolver nada.
    const adminOrder = (id: string) => ok('GET', `/admin/orders/${id}`, db.adminToken);
    expect(await adminOrder(s.orderId)).toMatchObject({
      refundTotals: { cardCents: 0, creditCents: 0 },
      refundPreview: { cardCents: T - K, creditCents: K },
    });
    const byChannel = async () => (await ok('GET', '/admin/reports/sales', db.adminToken)).totals.refunds.byChannel;
    const channelsBefore = await byChannel();

    // 3. Reembolso parcial: una carta falta al guardar en bóveda ⇒ «Por reponer» ⇒ se devuelve su dinero.
    const drawer = await db.mkDrawer();
    const placement = await h.prisma.vaultPlacement.findUniqueOrThrow({ where: { orderId: s.orderId }, include: { items: { orderBy: { id: 'asc' } } } });
    const [missing, ...rest] = placement.items;
    for (const it of rest) expect((await db.vpMark(placement.id, it.id, { status: 'picked' })).status).toBe(200);
    expect((await db.vpMark(placement.id, missing.id, { status: 'missing', missingReason: 'not_found' })).status).toBe(200);
    await db.vpPrepare(placement.id);
    const conf = await db.vpConfirm(placement.id, { locationId: drawer.id });
    expect(conf.status).toBe(200);
    const caseId = (conf.body as any).items.find((i: any) => i.result === 'missing').caseId as string;
    const A = (await h.prisma.orderItem.findFirstOrThrow({ where: { orderId: s.orderId, inventoryItemId: missing.inventoryItemId } })).unitPriceCents;
    const pv = (await db.casePreview(caseId, A)) as any;
    const part = Math.floor((A * K) / T);
    expect(pv.body.creditCents).toBe(part);
    const refunded = await db.caseRefund(caseId, { amountCents: A, reason: 'no llegó', expectedStripeCents: pv.body.stripeCents, expectedManualCents: pv.body.manualCents });
    expect(refunded.status).toBe(200);
    expect((h.stripe.refundsByIntent.get(pi) ?? []).map((r) => r.amountCents)).toEqual([A - part]);
    await cuadre(p.id, part);

    // Cada vía por separado: filas, totales del pedido, lo que queda y la ficha 360.
    const afterPartial = await adminOrder(s.orderId);
    expect(afterPartial.refunds).toMatchObject([{ amountCents: A, creditCents: part, cardCents: A - part }]);
    expect(afterPartial.refundTotals).toEqual({ cardCents: A - part, creditCents: part });
    const preview = { cardCents: T - K - (A - part), creditCents: K - part };
    expect(afterPartial.refundPreview).toEqual(preview);
    // BWA-79 sobre un pedido CON crédito y reembolso: nada sin clasificar, y los agregados del panel no llegan al cliente.
    expect(unclassifiedOrderKeys(afterPartial)).toEqual([]);
    const asClient = await ok('GET', `/orders/${s.orderId}`, p.token);
    expect(asClient.storeCredit).toEqual({ appliedCents: K, cardCents: T - K });
    expect(Object.keys(asClient).filter((k) => k === 'refundTotals' || k === 'refundPreview')).toEqual([]);
    const overview = await ok('GET', `/admin/users/${p.id}/overview`, db.adminToken);
    expect(overview.refunds.items).toMatchObject([{ channel: 'card', amountCents: A, creditCents: part }]);
    const channelsAfter = await byChannel();
    expect({
      card: channelsAfter.card.amountCents - channelsBefore.card.amountCents,
      spei: channelsAfter.spei.amountCents - channelsBefore.spei.amountCents,
      credit: channelsAfter.credit.amountCents - channelsBefore.credit.amountCents,
    }).toEqual({ card: A - part, spei: 0, credit: part });

    // 4. Otra venta y compra de una sola pieza pagada 100 % con crédito.
    const second = await vende(p, 4);
    const before = part + second;
    await cuadre(p.id, before);
    const one = [await pieza()];
    const q2 = await quote(p, one);
    const T2 = q2.breakdown.totalCents as number;
    expect(q2.storeCredit).toMatchObject({ appliedCents: T2, cardCents: 0 });
    const s2 = await session(p, one, T2);
    expect(s2.stripe).toBeUndefined();
    expect((await orderOf(s2.orderId)).status).toBe('settled');
    await cuadre(p.id, before - T2);

    // 5. Reembolso total de la compra 100 % crédito: todo vuelve, sin Stripe, una sola vez.
    const calls = h.stripe.refundCreateCalls.length;
    const full = await db.m3Refund(s2.orderId, { reason: 'reembolso total', confirmPiecesWithCustomer: true });
    expect(full.status).toBe(201);
    expect(h.stripe.refundCreateCalls.length).toBe(calls);
    await cuadre(p.id, before);
    await db.m3Refund(s2.orderId, { reason: 'reembolso total', confirmPiecesWithCustomer: true });
    await cuadre(p.id, before);

    // 6. Y el total de la compra mixta: cada vía recupera exactamente lo que puso.
    const rest1 = await db.m3Refund(s.orderId, { reason: 'reembolso total', confirmPiecesWithCustomer: true });
    expect(rest1.status).toBe(201);
    // La fila escrita es la que anunció la vista previa.
    expect(rest1.body.refund).toMatchObject({ amountCents: T - A, ...preview });
    const closed = await adminOrder(s.orderId);
    expect(closed.refundPreview).toBeNull();
    expect(closed.refundTotals).toEqual({ cardCents: T - K, creditCents: K });
    const mine = (await ok('GET', `/orders/${s.orderId}`, p.token)).refunds as { amountCents: number; creditCents: number; cardCents: number }[];
    expect(mine.length).toBeGreaterThan(0);
    for (const r of mine) expect(r.cardCents).toBe(r.amountCents - r.creditCents);
    await cuadre(p.id, before + (K - part));
    const card = (h.stripe.refundsByIntent.get(pi) ?? []).reduce((a, r) => a + r.amountCents, 0);
    expect(card + K).toBe(T);
  });

  it('💰 faltante de accesorio que FALLA después de abonar y se re-ofrece: no abona otra vez', async () => {
    const c = await acc.customer('re');
    const a = await acc.acc.mkAccessory({ priceCents: 8900, stockQty: 20, unitCostCents: 3000 });
    const paid = await acc.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: 1 }] });
    expect((await acc.place(paid.orderId)).status).toBe(200);
    const order = await orderOf(paid.orderId);
    const T = order.totalCents;
    const K = T - 1000;
    await h.prisma.$transaction((tx) => credit.adjust(tx, { userId: c.user.id, amountCents: K, reason: 'siembra', clientRequestId: randomUUID(), actorUserId: db.adminId }));
    await h.prisma.$transaction(async (tx) => {
      await credit.hold(tx, { userId: c.user.id, orderId: order.id, amountCents: K });
      await credit.consume(tx, { orderId: order.id });
    });
    h.stripe.chargedByIntent.set(order.stripePaymentIntentId as string, 1000);

    const addr = await h.prisma.address.findFirstOrThrow({ where: { userId: c.user.id } });
    const wd = (await acc.expectOk(acc.withdraw(c.token, { addressId: addr.id, accessories: [{ accessoryId: a.id, quantity: 1 }] }))).body as any;
    await h.prisma.shipmentRequest.update({ where: { id: wd.shipmentId }, data: { status: 'picking', pickingAt: new Date() } });
    const line = await h.prisma.shipmentVaultAccessoryLine.findFirstOrThrow({ where: { shipmentRequestId: wd.shipmentId } });
    const mark = await h.api('PATCH', `/admin/shipments/${wd.shipmentId}/vault-accessory-lines/${line.id}`, {
      token: acc.vp.opToken,
      json: { prepStatus: 'missing', missingQty: 1, missingReason: 'damaged' },
    });
    expect(mark.status).toBe(200);
    const unit = (await h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId: order.id } })).unitPriceCents;
    const A = itemMissingRefundComponents(order, unit).amountCents;
    const refundMissing = () =>
      h.api('POST', `/admin/shipments/${wd.shipmentId}/vault-accessory-lines/${line.id}/refund-missing`, { token: acc.acc.adminToken, json: { expectedRefundCents: A } });

    expect((await refundMissing()).status).toBe(201);
    const row = await h.prisma.paymentRefund.findFirstOrThrow({ where: { orderId: order.id } });
    expect(row.status).toBe('submitted');
    await cuadre(c.user.id, row.creditCents);
    expect(row.creditCents).toBeGreaterThan(0);

    for (const [pi, list] of h.stripe.refundsByIntent) h.stripe.refundsByIntent.set(pi, list.filter((x) => x.metadata.paymentRefundId !== row.id));
    await h.sendStripeWebhook({ type: 'refund.updated', data: { object: { id: row.stripeRefundId as string, object: 'refund', status: 'failed', amount: A, metadata: { paymentRefundId: row.id }, payment_intent: null } } });
    const again = await refundMissing();
    expect([again.status, (again.body as any)?.error?.code ?? '']).toEqual([201, '']);
    const live = await h.prisma.paymentRefund.findFirstOrThrow({ where: { orderId: order.id, status: 'submitted' } });
    expect(live).toMatchObject({ amountCents: A, creditCents: row.creditCents });
    await cuadre(c.user.id, row.creditCents);
  });

  it('💰 `store_credit_scope = []` frena el gasto nuevo sin romper la cotización ni la compra con tarjeta', async () => {
    const p = await persona();
    await h.prisma.$transaction((tx) => credit.adjust(tx, { userId: p.id, amountCents: 5000, reason: 'siembra', clientRequestId: randomUUID(), actorUserId: db.adminId }));
    const before = await h.prisma.configSetting.findUnique({ where: { key: 'store_credit_scope' } });
    const ids = [await pieza()];
    try {
      await ok('PUT', '/admin/settings', db.adminToken, { storeCreditScope: [] });
      const q = await quote(p, ids);
      const total = q.breakdown.totalCents as number;
      expect(q.storeCredit).toMatchObject({ balanceCents: 5000, eligibleCents: 0, appliedCents: 0, cardCents: total, scope: [], unavailableReason: 'nothing_eligible' });
      const stale = await h.api('POST', '/checkout/session', { token: p.token, json: { inventoryItemIds: ids, useStoreCredit: true, expectedCreditCents: 5000 } });
      expect([stale.status, (stale.body as any).error.code, (stale.body as any).error.details]).toEqual([409, 'STORE_CREDIT_CHANGED', { appliedCents: 0, cardCents: total }]);
      const s = await session(p, ids, 0);
      expect(s.stripe.paymentIntentId).toBeDefined();
      expect((await orderOf(s.orderId)).creditAppliedCents).toBe(0);
      await cuadre(p.id, 5000);
    } finally {
      if (before) await setDial('store_credit_scope', before.valueJson as string);
      else await h.prisma.configSetting.deleteMany({ where: { key: 'store_credit_scope' } });
    }
  });

  it('`seedE2E` no truena si un usuario fijo ya tiene abonos', async () => {
    const seeded = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email } });
    const order = await db.mkDirect({ userId: seeded.id, prices: [50000] });
    await h.prisma.$transaction((tx) => credit.adjust(tx, { userId: seeded.id, amountCents: 5000, reason: 'siembra', clientRequestId: randomUUID(), actorUserId: db.adminId }));
    await h.prisma.$transaction(async (tx) => {
      await credit.hold(tx, { userId: seeded.id, orderId: order.order.id, amountCents: 2000 });
      await credit.consume(tx, { orderId: order.order.id });
    });
    await expect(seedE2E(h.prisma)).resolves.not.toThrow();
    expect(await h.prisma.storeCreditEntry.count({ where: { userId: seeded.id } })).toBe(0);
  });
});
