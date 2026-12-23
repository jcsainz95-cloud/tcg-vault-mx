/**
 * lak-spei.e2e-spec.ts — §LAK (Recoger en persona con cita) + §SPEI (transferencia con customer_balance), API_CONTRACT_LAK_SPEI.
 * Postgres REAL + app Nest REAL + Stripe SIMULADO (`TestStripeService`: PaymentIntent con estado, saldo del Customer, devoluciones): ⛔ nunca llaves ni cuenta
 * reales. Cubre LAK-1..12 y SPEI-1..22 que el servidor puede medir (los de pantalla son del frontend).
 */
import { Role } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { CaptureMail, markOwner } from './helpers/spend-db';
import { MAIL_PORT } from '../../src/modules/mail/mail.port';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_FOLIOS, E2E_USERS } from '../../prisma/e2e-fixtures';
import { OrderRecoveryMailJob } from '../../src/modules/orders/order-recovery-mail.job';
import { OrderReservationSweepJobService } from '../../src/jobs/order-reservation-sweep.service';
import { SpeiJobsService } from '../../src/modules/payments/spei/spei-jobs.service';
import { SpeiService, SPEI_RETURN_BACKOFF_MIN } from '../../src/modules/payments/spei/spei.service';
import { PickupService } from '../../src/modules/payments/spei/pickup.service';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { ShippingQuoteService } from '../../src/modules/shipping-quote/shipping-quote.service';

const RUN = Date.now().toString(36);
const ADDRESS = {
  line1: 'Av. Reforma 100', line2: 'Depto 3', neighborhood: 'Juárez', city: 'Ciudad de México', state: 'CDMX', postalCode: '06600', country: 'MX', phone: '5512345678',
  recipientFirstName: 'Juan', recipientLastName: 'Pérez López',
};
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('E2E — §LAK recoger en Lak + §SPEI transferencia', () => {
  let h: E2EHarness;
  let mail: CaptureMail;
  let adminToken: string;
  let template: { cardId: string; locationId: string | null };
  let seq = 0;

  const email = () => `lakspei.${RUN}.${++seq}@example.com`;
  const mkItem = async (): Promise<string> =>
    (
      await h.prisma.inventoryItem.create({
        data: { folio: `E2E-LS-${RUN}-${++seq}`, cardId: template.cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal', ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 70000, locationId: template.locationId },
      })
    ).id;
  const setSetting = (key: string, value: unknown) => h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value as never }, update: { valueJson: value as never } });
  const clearSetting = (key: string) => h.prisma.configSetting.deleteMany({ where: { key } });
  const spei = () => h.app.get(SpeiService);
  const jobs = () => h.app.get(SpeiJobsService);

  const session = (body: Record<string, unknown>) => h.api('POST', '/checkout/guest/session', { json: { email: email(), acceptedTerms: true, locale: 'es', ...body } });
  const speiSession = async (extra: Record<string, unknown> = {}) => {
    const itemId = await mkItem();
    const em = email();
    const res = await session({ inventoryItemIds: [itemId], email: em, shippingAddress: ADDRESS, paymentMethod: 'spei', ...extra });
    return { res, itemId, email: em };
  };
  /** Pedido SPEI vigente y su estado en BD. */
  const speiOrder = async (extra: Record<string, unknown> = {}) => {
    const s = await speiSession(extra);
    expect(s.res.status).toBe(201);
    const order = await h.prisma.order.findUniqueOrThrow({ where: { id: s.res.body.orderId } });
    return { ...s, order, orderId: order.id, pi: order.stripePaymentIntentId as string, customerId: order.stripeCustomerId as string };
  };
  const succeededEvent = (pi: string, id?: string) => h.sendStripeWebhook({ ...(id ? { id } : {}), type: 'payment_intent.succeeded', data: { object: h.stripe.rawSpeiPi(pi) } });
  /** Transferencia completa: Stripe aplica el saldo al PI y el webhook lo paga. */
  const payInFull = async (o: { pi: string; customerId: string; order: { totalCents: number } }) => {
    h.stripe.fundSpei(o.customerId, o.order.totalCents);
    return succeededEvent(o.pi);
  };
  const ageOut = async (orderId: string) => {
    const past = new Date(Date.now() - 5 * 60_000);
    await h.prisma.order.update({ where: { id: orderId }, data: { paymentExpiresAt: past } });
    await h.prisma.inventoryItem.updateMany({ where: { reservedByOrderId: orderId }, data: { reservedUntil: past } });
  };
  const sweep = () => h.app.get(OrderReservationSweepJobService).run();
  const mailsTo = (to: string) => mail.sent.filter((m) => m.to === to);
  const orderRow = (id: string) => h.prisma.order.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    mail = new CaptureMail();
    h = await E2EHarness.create((b) => b.overrideProvider(MAIL_PORT).useValue(mail));
    await seedE2E(h.prisma);
    adminToken = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    await markOwner(h, (await h.prisma.user.findFirstOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })).id); // el aviso de saldo a favor va al dueño
    template = (await h.prisma.inventoryItem.findUnique({ where: { folio: E2E_FOLIOS.listedCharizard }, select: { cardId: true, locationId: true } }))!;
  });
  beforeEach(async () => {
    mail.reset();
    // El límite anti-abuso cuenta pendientes por IP (todas las pruebas salen de 127.0.0.1): lo que dejó la prueba anterior no cuenta.
    await h.prisma.order.updateMany({ where: { paymentMethod: 'spei', status: 'pending' }, data: { status: 'failed', failureReason: 'canceled', failedAt: new Date() } });
    h.stripe.speiCapabilityValue = true;
    h.stripe.speiCreateFails = false;
    h.stripe.balanceReturnOutcome = 'ok';
    h.stripe.cancelOutcome = 'canceled';
    await clearSetting('spei_mode');
    await clearSetting('lak_pickup_enabled');
    await clearSetting('spei_reservation_ttl_hours');
    await clearSetting('ship_v3_enabled');
    await jobs().runProbe(new Date(Date.now() + 7 * DAY)); // fuerza una medición nueva con la capacidad guionizada
    spei().resetPublicMemo();
  });
  afterAll(async () => {
    // El reembolso de la prueba SPEI-18 deja filas del libro con FK RESTRICT a los pedidos `@example.com` que la siembra del arnés borra: se limpian aquí.
    // Y su rastro compartido: la cuarentena y los pedidos «por recoger» alimentan el informe diario (otras suites miden «sin avisos ⇒ empty» sobre la misma BD).
    if (h) {
      const mine = { guestEmail: { contains: `lakspei.${RUN}` } };
      const ids = (await h.prisma.order.findMany({ where: mine, select: { id: true } })).map((o) => o.id);
      await h.prisma.paymentRefund.deleteMany({ where: { orderId: { in: ids } } });
      await h.prisma.speiBalanceReturn.deleteMany({});
      await h.prisma.speiExcess.deleteMany({});
      await h.prisma.orderNotice.deleteMany({});
      await h.prisma.shipmentRequest.deleteMany({ where: { orderId: { in: ids } } });
      await h.prisma.order.deleteMany({ where: { id: { in: ids } } }).catch(() => undefined);
      await h.prisma.inventoryItem.deleteMany({ where: { folio: { startsWith: `E2E-LS-${RUN}-` } } }).catch(() => undefined);
    }
    await h?.close();
  });

  // ============================================================================================ §LAK
  describe('§LAK — Recoger en persona (con cita)', () => {
    it('LAK-1/5: la sesión pública ofrece la opción (dirección de UNA constante); con `lak_pickup_enabled=off` desaparece y la sesión da 409 PICKUP_DISABLED', async () => {
      const on = await h.api('GET', '/checkout/shipping-rule');
      expect(on.body.pickupLak).toEqual({ enabled: true, name: 'Lak Rincón Deli', address: expect.stringContaining('Pico de Verapaz 435, local 1, Jardines en la Montaña, Tlalpan, CDMX') });
      await setSetting('lak_pickup_enabled', false);
      const off = await h.api('GET', '/checkout/shipping-rule');
      expect(off.body.pickupLak.enabled).toBe(false);
      const itemId = await mkItem();
      const res = await session({ inventoryItemIds: [itemId], fulfillment: 'pickup_lak', shippingAddress: ADDRESS });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('PICKUP_DISABLED');
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: itemId } })).status).toBe('listed'); // nada se reservó
    });

    it('LAK-2/3/4: pickup_lak con datos de contacto (§CONTACTO), envío 0, 0 llamadas de cotización, snapshot free=pickup; omitir `fulfillment` ⇒ `ship` y la dirección sigue siendo obligatoria', async () => {
      await setSetting('ship_v3_enabled', 'on');
      const quote = h.app.get(ShippingQuoteService);
      const spies = [jest.spyOn(quote, 'quote'), jest.spyOn(quote, 'gate'), jest.spyOn(quote, 'view')];
      try {
        const itemId = await mkItem();
        const q = await h.api('POST', '/checkout/guest/quote', { json: { inventoryItemIds: [itemId], fulfillment: 'pickup_lak' } });
        expect(q.status).toBe(200);
        expect(q.body.breakdown.shippingFeeCents).toBe(0);
        const res = await session({ inventoryItemIds: [itemId], fulfillment: 'pickup_lak', shippingAddress: ADDRESS }); // sin cotización
        expect(res.status).toBe(201);
        expect(res.body.fulfillment).toBe('pickup_lak');
        expect(res.body.breakdown.shippingFeeCents).toBe(0);
        // LAK-3: lo mostrado = lo cobrado (total sin envío) y el PI cobra exactamente eso.
        expect(res.body.breakdown.totalCents).toBe(q.body.breakdown.totalCents);
        expect(res.body.breakdown.totalCents).toBe(res.body.breakdown.subtotalCents + res.body.breakdown.processingFeeCents);
        expect(h.stripe.createdIntents.find((i) => i.metadata.orderId === res.body.orderId)!.amountCents).toBe(res.body.breakdown.totalCents);
        const order = await orderRow(res.body.orderId);
        expect(order).toMatchObject({ fulfillment: 'pickup_lak', shippingFeeCents: 0, shippingAddressSnapshot: { pickup: 'lak', recipientName: 'Juan Pérez López', phone: ADDRESS.phone, address: { line1: ADDRESS.line1, postalCode: ADDRESS.postalCode } }, shippingQuoteSnapshot: { free: 'pickup' } });
        for (const s of spies) expect(s).not.toHaveBeenCalled(); // LAK-2: ni Skydropx ni el motor §ENV3
        // LAK-4: sin `fulfillment` = envío (regresión).
        await clearSetting('ship_v3_enabled'); // LAK-4: la regla fija de siempre
        const item2 = await mkItem();
        const ship = await session({ inventoryItemIds: [item2], shippingAddress: ADDRESS });
        expect(ship.status).toBe(201);
        expect((await orderRow(ship.body.orderId)).fulfillment).toBe('ship');
        const noAddr = await session({ inventoryItemIds: [await mkItem()] });
        expect(noAddr.status).toBe(400);
        expect(noAddr.body.error.code).toBe('VALIDATION_ERROR');
        expect(JSON.stringify(noAddr.body.error)).toContain('shippingAddress');
      } finally {
        spies.forEach((s) => s.mockRestore());
      }
    });

    it('con destino bóveda (cuenta) `pickup_lak` ⇒ 400 VALIDATION_ERROR y no se toca nada', async () => {
      const user = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email } });
      const itemId = await mkItem();
      await expect(h.app.get(OrdersService).createSession(user.id, [itemId], undefined, {}, { fulfillment: 'pickup_lak' })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: itemId } })).status).toBe('listed');
    });

    it('LAK-6/7/9: pagado ⇒ correo con «Cómo recoger» (enlace wa.me con el folio, sin guía), «Preparado» ⇒ 1 correo «listo», «Entregado en persona» ⇒ entregado, 1 correo, 0 AG-25; 2 pulsaciones ⇒ 1', async () => {
      const em = email();
      const itemId = await mkItem();
      const res = await session({ inventoryItemIds: [itemId], email: em, fulfillment: 'pickup_lak', shippingAddress: ADDRESS });
      expect(res.status).toBe(201);
      const orderId = res.body.orderId as string;
      const folio = res.body.orderNumber as string;
      const pi = res.body.stripe.paymentIntentId as string;
      const paid = await h.sendStripeWebhook({ type: 'payment_intent.succeeded', data: { object: { id: pi, amount: res.body.breakdown.totalCents, amount_received: res.body.breakdown.totalCents, currency: 'mxn' } } });
      expect(paid.status).toBe(200);
      const confirm = mailsTo(em).find((m) => m.subject.includes('Confirmación'));
      expect(confirm).toBeDefined();
      const wa = `https://wa.me/525564893921?text=${encodeURIComponent(`Hola, quiero agendar mi cita para recoger mi pedido ${folio} en Lak Rincón Deli.`)}`;
      expect(confirm!.html).toContain(wa.replace(/&/g, '&amp;'));
      expect(confirm!.text).toContain(wa);
      expect(confirm!.text).toContain('Sin cita no podemos entregarte');
      expect(confirm!.text).not.toMatch(/gu[ií]a de rastreo|trackingNumber/i);
      // El pedido pagado trae `pickup {address, whatsappUrl}` en el seguimiento y en el admin.
      const shipment = await h.prisma.shipmentRequest.findFirstOrThrow({ where: { orderId } });
      expect(shipment.status).toBe('picking');
      const adminDetail = await h.api('GET', `/admin/orders/${orderId}`, { token: adminToken });
      expect(adminDetail.body.fulfillment).toBe('pickup_lak');
      expect(adminDetail.body.pickup.whatsappUrl).toBe(wa);
      // «Preparado» (marca de armado) ⇒ correo «listo para recoger», UNO aunque el job lo vuelva a ver.
      const admin = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } });
      await h.prisma.shipmentRequest.update({ where: { id: shipment.id }, data: { preparedAt: new Date(), preparedByUserId: admin.id } });
      const pickup = h.app.get(PickupService);
      await pickup.sendReadyForShipment(shipment.id);
      await pickup.sendReadyForShipment(shipment.id);
      await pickup.run();
      expect(mailsTo(em).filter((m) => m.subject.includes('listo para recoger'))).toHaveLength(1);
      // Entrega en persona: 2 pulsaciones ⇒ 1 entrega, 1 correo, 0 AG-25.
      const before = await h.prisma.spendAlert.count({ where: { kind: 'in_person_with_fee' } });
      const d1 = await h.api('POST', `/admin/shipments/${shipment.id}/delivered-in-person`, { token: adminToken });
      const d2 = await h.api('POST', `/admin/shipments/${shipment.id}/delivered-in-person`, { token: adminToken });
      expect([d1.status, d2.status]).toEqual([200, 200]);
      const done = await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: shipment.id } });
      expect(done).toMatchObject({ status: 'entregado', labelSource: 'in_person' });
      expect(await h.prisma.spendAlert.count({ where: { kind: 'in_person_with_fee' } })).toBe(before);
      expect(mailsTo(em).filter((m) => /entreg/i.test(m.subject) && !m.subject.includes('Confirmación'))).toHaveLength(1);
      // Entregado ⇒ ya no hay bloque de recogida.
      const after = await h.api('GET', `/admin/orders/${orderId}`, { token: adminToken });
      expect(after.body.pickup).toBeUndefined();
    });

    it('LAK-10: el reporte de flujo filtra por `fulfillment` y «Por recoger» no se suma a «Por enviar»; filtro inválido ⇒ 400', async () => {
      const mkPaid = async (extra: Record<string, unknown>) => {
        const r = await session({ inventoryItemIds: [await mkItem()], shippingAddress: ADDRESS, ...extra });
        await h.sendStripeWebhook({ type: 'payment_intent.succeeded', data: { object: { id: r.body.stripe.paymentIntentId, amount: r.body.breakdown.totalCents, currency: 'mxn' } } });
        return r.body.orderId as string;
      };
      const pickupId = await mkPaid({ fulfillment: 'pickup_lak' });
      const shipId = await mkPaid({});
      const day = new Date(Date.now() - 6 * HOUR).toISOString().slice(0, 10);
      const day2 = new Date(Date.now() + DAY).toISOString().slice(0, 10);
      const all = await h.api('GET', `/admin/reports/operations/flow?from=${day}&to=${day2}`, { token: adminToken });
      expect(all.status).toBe(200);
      expect(all.body.byFulfillment.toPickUp).toBeGreaterThanOrEqual(1);
      expect(all.body.byFulfillment.toShip).toBeGreaterThanOrEqual(1);
      const onlyPickup = await h.api('GET', `/admin/reports/operations/flow?from=${day}&to=${day2}&fulfillment=pickup_lak`, { token: adminToken });
      expect(onlyPickup.body.byFulfillment.toShip).toBe(0);
      expect(onlyPickup.body.total.ordersIn).toBeLessThan(all.body.total.ordersIn);
      expect((await h.api('GET', `/admin/reports/operations/flow?from=${day}&to=${day2}&fulfillment=banana`, { token: adminToken })).status).toBe(400);
      // Lista de pedidos del admin: filtro `fulfillment` (clase E) y etiqueta «Recoger en persona».
      const list = await h.api('GET', '/admin/orders?fulfillment=pickup_lak&pageSize=100', { token: adminToken });
      expect(list.body.data.some((o: any) => o.id === pickupId && o.pickupLak === true)).toBe(true);
      expect(list.body.data.some((o: any) => o.id === shipId)).toBe(false);
      expect(list.body.data.every((o: any) => o.speiRequestIpHash === undefined && o.stripeCustomerId === undefined)).toBe(true);
      expect((await h.api('GET', '/admin/orders?fulfillment=banana', { token: adminToken })).status).toBe(400);
      // «Armado» (picking-list): etiqueta «Recoger en persona» y filtro `fulfillment`; los retiros de bóveda no son de ninguno de los dos.
      const picking = await h.api('GET', '/admin/shipments/picking-list?fulfillment=pickup_lak', { token: adminToken });
      expect(picking.status).toBe(200);
      expect(picking.body.data.some((r: any) => r.orderId === pickupId && r.pickupLak === true && r.fulfillment === 'pickup_lak')).toBe(true);
      expect(picking.body.data.some((r: any) => r.orderId === shipId)).toBe(false);
      expect(picking.body.data.every((r: any) => r.pickupLak === true)).toBe(true);
      const pickingShip = await h.api('GET', '/admin/shipments/picking-list?fulfillment=ship', { token: adminToken });
      expect(pickingShip.body.data.some((r: any) => r.orderId === shipId && r.pickupLak === false)).toBe(true);
      expect((await h.api('GET', '/admin/shipments/picking-list?fulfillment=banana', { token: adminToken })).status).toBe(400);
    });

    it('LAK-6 (anexo CAMBIOS-BACKEND 1/2): `GET /admin/shipments` y picking-list llevan `fulfillment` y `pickupOverdue` (marca sí / marca no / pedido de envío / retiro de bóveda), sin N+1', async () => {
      const mkPaid = async (extra: Record<string, unknown>) => {
        const r = await session({ inventoryItemIds: [await mkItem()], shippingAddress: ADDRESS, ...extra });
        await h.sendStripeWebhook({ type: 'payment_intent.succeeded', data: { object: { id: r.body.stripe.paymentIntentId, amount: r.body.breakdown.totalCents, currency: 'mxn' } } });
        return r.body.orderId as string;
      };
      const marked = await mkPaid({ fulfillment: 'pickup_lak' });
      const unmarked = await mkPaid({ fulfillment: 'pickup_lak' });
      const shipId = await mkPaid({});
      await h.prisma.orderNotice.create({ data: { orderId: marked, kind: 'pickup_overdue', ref: '' } });
      const user = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email } });
      const vault = await h.prisma.shipmentRequest.create({ data: { userId: user.id, addressSnapshot: {}, shippingFeeCents: 0, priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_ON_TOP' } });
      const spy = jest.spyOn(h.prisma.orderNotice, 'findMany');
      const list = await h.api('GET', '/admin/shipments?pageSize=100', { token: adminToken });
      expect(list.status).toBe(200);
      expect(spy.mock.calls.filter(([a]: any) => a?.where?.kind === 'pickup_overdue')).toHaveLength(1);
      spy.mockRestore();
      const row = (orderId: string) => list.body.data.find((r: any) => r.orderId === orderId);
      expect(row(marked)).toMatchObject({ fulfillment: 'pickup_lak', pickupOverdue: true });
      expect(row(unmarked)).toMatchObject({ fulfillment: 'pickup_lak', pickupOverdue: false });
      expect(row(shipId)).toMatchObject({ fulfillment: 'ship', pickupOverdue: false });
      expect(list.body.data.find((r: any) => r.id === vault.id)).toMatchObject({ kind: 'vault_withdrawal', fulfillment: 'ship', pickupOverdue: false });
      const picking = await h.api('GET', '/admin/shipments/picking-list', { token: adminToken });
      const prow = (orderId: string) => picking.body.data.find((r: any) => r.orderId === orderId);
      expect(prow(marked)).toMatchObject({ fulfillment: 'pickup_lak', pickupLak: true, pickupOverdue: true });
      expect(prow(unmarked)).toMatchObject({ pickupLak: true, pickupOverdue: false });
      expect(prow(shipId)).toMatchObject({ fulfillment: 'ship', pickupOverdue: false });
    });

    it('un fallo del correo libera la marca y el siguiente ciclo reintenta (nunca un correo perdido ni dos)', async () => {
      const em = email();
      const r = await session({ inventoryItemIds: [await mkItem()], email: em, fulfillment: 'pickup_lak', shippingAddress: ADDRESS });
      await h.sendStripeWebhook({ type: 'payment_intent.succeeded', data: { object: { id: r.body.stripe.paymentIntentId, amount: r.body.breakdown.totalCents, currency: 'mxn' } } });
      await h.prisma.order.update({ where: { id: r.body.orderId }, data: { settledAt: new Date(Date.now() - 8 * DAY) } });
      const pickup = h.app.get(PickupService);
      mail.failNext = 1;
      await pickup.run();
      expect(mailsTo(em).filter((m) => m.subject.includes('te espera'))).toHaveLength(0);
      expect(await h.prisma.orderNotice.count({ where: { orderId: r.body.orderId, kind: 'pickup_remind_7' } })).toBe(0);
      await pickup.run();
      await pickup.run();
      expect(mailsTo(em).filter((m) => m.subject.includes('te espera'))).toHaveLength(1);
    });

    it('LAK-11/12: recordatorios a 7 y 14 días (1 correo c/u, sin duplicar) y a 30 días `pickup_overdue` SIN cancelar ni reembolsar', async () => {
      const em = email();
      const r = await session({ inventoryItemIds: [await mkItem()], email: em, fulfillment: 'pickup_lak', shippingAddress: ADDRESS });
      await h.sendStripeWebhook({ type: 'payment_intent.succeeded', data: { object: { id: r.body.stripe.paymentIntentId, amount: r.body.breakdown.totalCents, currency: 'mxn' } } });
      const orderId = r.body.orderId as string;
      const pickup = h.app.get(PickupService);
      const at = async (days: number) => {
        await h.prisma.order.update({ where: { id: orderId }, data: { settledAt: new Date(Date.now() - days * DAY - HOUR) } });
        return pickup.run();
      };
      const reminders = () => mailsTo(em).filter((m) => m.subject.includes('te espera'));
      await at(3);
      expect(reminders()).toHaveLength(0);
      await at(7);
      await at(7);
      expect(reminders()).toHaveLength(1); // re-ejecutar no duplica
      await at(14);
      await at(14);
      expect(reminders()).toHaveLength(2);
      expect(await h.prisma.orderNotice.count({ where: { orderId, kind: 'pickup_overdue' } })).toBe(0);
      const thirty = await at(30);
      await at(31);
      expect(thirty.overdue).toBe(1);
      expect(await h.prisma.orderNotice.count({ where: { orderId, kind: 'pickup_overdue' } })).toBe(1);
      expect(reminders()).toHaveLength(2); // 30 días no manda un tercero
      const order = await orderRow(orderId);
      expect(order.status).toBe('settled'); // ni se cancela ni se reembolsa solo
      expect(await h.prisma.paymentRefund.count({ where: { orderId } })).toBe(0);
      const sum = await h.api('GET', '/admin/spei/status', { token: adminToken });
      expect(sum.body.pickup.pickupOverdue).toBeGreaterThanOrEqual(1);
    });
  });

  // ============================================================================================ §SPEI
  describe('§SPEI — disponibilidad (SPEI-1/2/3)', () => {
    it('SPEI-1: sin capacidad en Stripe ⇒ `speiAvailable=false` y `paymentMethod=spei` ⇒ 409 SPEI_UNAVAILABLE (nada reservado)', async () => {
      h.stripe.speiCapabilityValue = false;
      await jobs().runProbe(new Date(Date.now() + 8 * DAY));
      spei().resetPublicMemo();
      const rule = await h.api('GET', '/checkout/shipping-rule');
      expect(rule.body.speiAvailable).toBe(false);
      expect(rule.body.speiTtlHours).toBe(24); // SPEI-23 (HECHOS 2026-12-13; antes 72)
      const itemId = await mkItem();
      const res = await session({ inventoryItemIds: [itemId], shippingAddress: ADDRESS, paymentMethod: 'spei' });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SPEI_UNAVAILABLE');
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: itemId } })).status).toBe('listed');
      const panel = await h.api('GET', '/admin/spei/status', { token: adminToken });
      expect(panel.body.state).toBe('pending_stripe');
    });

    it('SPEI-2: cuando Stripe lo activa la opción aparece SOLA con el sondeo (≤ 15 min), sin tocar el panel', async () => {
      h.stripe.speiCapabilityValue = false;
      await jobs().runProbe(new Date(Date.now() + 8 * DAY));
      spei().resetPublicMemo();
      expect((await h.api('GET', '/checkout/shipping-rule')).body.speiAvailable).toBe(false);
      h.stripe.speiCapabilityValue = true; // Stripe lo activó
      await jobs().runProbe(new Date(Date.now() + 9 * DAY));
      spei().resetPublicMemo();
      expect((await h.api('GET', '/checkout/shipping-rule')).body.speiAvailable).toBe(true);
      expect((await h.api('GET', '/admin/spei/status', { token: adminToken })).body.state).toBe('active');
    });

    it('SPEI-3: `spei_mode=off` apaga la opción aunque Stripe lo tenga activo (y el PUT de ajustes lo valida)', async () => {
      await setSetting('spei_mode', 'off');
      spei().resetPublicMemo();
      expect((await h.api('GET', '/checkout/shipping-rule')).body.speiAvailable).toBe(false);
      const { res } = await speiSession();
      expect(res.status).toBe(409);
      expect((await h.api('GET', '/admin/spei/status', { token: adminToken })).body.state).toBe('off');
      const bad = await h.api('PUT', '/admin/settings', { token: adminToken, json: { speiMode: 'banana' } });
      expect(bad.status).toBe(422);
      const ttl = await h.api('PUT', '/admin/settings', { token: adminToken, json: { speiReservationTtlHours: 12 } });
      expect(ttl.status).toBe(422); // rango 24–168
    });
  });

  describe('§SPEI — el pedido y su reserva (SPEI-4/5/6/17/20)', () => {
    it('SPEI-4/5/6/17: Customer por pedido + PI customer_balance; sin `clientSecret`; reserva 24 h y la pieza no se vende a otro; tarjeta sigue a 60 min; mismo checkout ⇒ mismo PI y mismo Customer', async () => {
      const em = email();
      const itemId = await mkItem();
      const t0 = Date.now();
      const res = await session({ inventoryItemIds: [itemId], email: em, shippingAddress: ADDRESS, paymentMethod: 'spei' });
      expect(res.status).toBe(201);
      expect(res.body.stripe).toBeUndefined(); // sin clientSecret
      expect(res.body.payment).toMatchObject({ kind: 'spei', clabe: '646180110400000007', bankName: 'STP', amountCents: res.body.breakdown.totalCents, amountRemainingCents: res.body.breakdown.totalCents, hostedInstructionsUrl: expect.stringContaining('instructions') });
      expect(res.body.payment.reference).toMatch(/^REF/);
      const order = await orderRow(res.body.orderId);
      expect(order).toMatchObject({ paymentMethod: 'spei', status: 'pending', speiReceivedCents: 0 });
      expect(order.stripeCustomerId).toMatch(/^cus_/);
      // Reserva 24 h (SPEI-6; SPEI-23, antes 72) hasta `paymentExpiresAt`.
      expect(order.paymentExpiresAt!.getTime() - t0).toBeGreaterThan(24 * HOUR - 60_000);
      expect(order.paymentExpiresAt!.getTime() - t0).toBeLessThan(24 * HOUR + 60_000);
      const piece = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: itemId } });
      expect(piece.status).toBe('reserved');
      expect(piece.reservedUntil!.getTime()).toBe(order.paymentExpiresAt!.getTime());
      // Un segundo cliente no puede comprarla.
      const other = await session({ inventoryItemIds: [itemId], shippingAddress: ADDRESS });
      expect(other.status).toBe(409);
      // La tarjeta sigue en 60 min.
      const cardItem = await mkItem();
      const card = await session({ inventoryItemIds: [cardItem], shippingAddress: ADDRESS });
      expect(card.status).toBe(201);
      expect(card.body.stripe.clientSecret).toBeTruthy();
      expect(new Date(card.body.reservedUntil).getTime() - Date.now()).toBeLessThan(61 * 60_000);
      expect((await orderRow(card.body.orderId)).paymentMethod).toBe('card');
      // SPEI-5: reintentar el MISMO checkout (con su token) ⇒ mismo pedido, mismo PI, mismo Customer; la reserva no se acorta.
      const retry = await session({ inventoryItemIds: [itemId], email: em, shippingAddress: ADDRESS, paymentMethod: 'spei', retryOfCheckoutToken: res.body.checkoutToken });
      expect(retry.status).toBe(200);
      expect(retry.body.reused).toBe(true);
      expect(retry.body.orderId).toBe(res.body.orderId);
      expect(retry.body.payment.reference).toBe(res.body.payment.reference);
      // El reuso NO acorta la reserva de 72 h a los 60 min de tarjeta.
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: itemId } })).reservedUntil!.getTime()).toBe(order.paymentExpiresAt!.getTime());
      expect((await orderRow(res.body.orderId)).stripePaymentIntentId).toBe(order.stripePaymentIntentId);
      expect(h.stripe.speiCreateCalls.filter((c) => c.idempotencyKey === `pi-order-${order.id}`)).toHaveLength(1);
      expect([...h.stripe.speiCustomers.keys()].filter((k) => k === `cus-order-${order.id}`)).toHaveLength(1);
      // SPEI-17: el correo «Transferencia pendiente» lleva CLABE, banco, referencia, monto exacto, plazo y enlace de Stripe, SIN botón de cita.
      const instr = mailsTo(em).filter((m) => m.subject.includes('Transferencia pendiente'));
      expect(instr).toHaveLength(1);
      expect(instr[0].text).toContain('646180110400000007');
      expect(instr[0].text).toContain('STP');
      expect(instr[0].text).toContain(res.body.payment.reference);
      expect(instr[0].text).toContain('https://payments.stripe.test/instructions/');
      // La página sigue accesible TODO el plazo: el token del pedido vive ≥ ttl + 7 días y el seguimiento trae las instrucciones.
      expect(new Date(res.body.checkoutTokenExpiresAt).getTime() - t0).toBeGreaterThan((24 + 7 * 24) * HOUR - 60_000); // vida del enlace = plazo + 7 días (antes 72 + 7×24)
      expect(new Date(res.body.checkoutTokenExpiresAt).getTime() - t0).toBeLessThan((24 + 7 * 24) * HOUR + 60_000);
      const track = await h.api('POST', '/orders/guest/track', { json: { token: res.body.checkoutToken } });
      expect(track.status).toBe(200);
      expect(track.body.payment).toMatchObject({ kind: 'spei', clabe: '646180110400000007', amountRemainingCents: order.totalCents });
      expect(track.body.paymentMethod).toBe('spei');
    });

    it('SPEI-5 (doble clic): dos checkouts SPEI simultáneos de la misma pieza ⇒ UN pedido, UN Customer y UN PI', async () => {
      const itemId = await mkItem();
      const em = email();
      const body = { inventoryItemIds: [itemId], email: em, shippingAddress: ADDRESS, paymentMethod: 'spei' };
      const [a, b] = await Promise.all([session(body), session(body)]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect(await h.prisma.order.count({ where: { guestEmail: em } })).toBe(1);
      const order = await h.prisma.order.findFirstOrThrow({ where: { guestEmail: em } });
      expect(h.stripe.speiCreateCalls.filter((c) => c.idempotencyKey === `pi-order-${order.id}`)).toHaveLength(1);
      expect([...h.stripe.speiCustomers.keys()].filter((k) => k === `cus-order-${order.id}`)).toHaveLength(1);
    });

    it('SPEI-4 (sustitución, §SPEI-PANTALLA §2): de tarjeta a SPEI cancela el PI de tarjeta; de SPEI vigente a tarjeta ⇒ 409 y nada se toca', async () => {
      const em = email();
      const itemId = await mkItem();
      const first = await session({ inventoryItemIds: [itemId], email: em, shippingAddress: ADDRESS });
      expect(first.status).toBe(201);
      const second = await session({ inventoryItemIds: [itemId], email: em, shippingAddress: ADDRESS, paymentMethod: 'spei', retryOfCheckoutToken: first.body.checkoutToken });
      expect(second.status).toBe(201);
      expect(second.body.supersededOrderIds).toContain(first.body.orderId);
      expect((await orderRow(first.body.orderId)).status).toBe('failed');
      expect(h.stripe.canceledIntents).toContain(first.body.stripe.paymentIntentId);
      const third = await session({ inventoryItemIds: [itemId], email: em, shippingAddress: ADDRESS, retryOfCheckoutToken: second.body.checkoutToken });
      expect([third.status, third.body.error.code]).toEqual([409, 'PAYMENT_IN_PROGRESS']);
      const kept = await orderRow(second.body.orderId);
      expect(kept.status).toBe('pending');
      expect(h.stripe.canceledIntents).not.toContain(kept.stripePaymentIntentId);
    });

    it('SPEI-20: el 4.º pedido SPEI pendiente del mismo correo ⇒ 409 SPEI_PENDING_LIMIT (y por IP)', async () => {
      const em = email();
      for (let i = 0; i < 3; i++) expect((await session({ inventoryItemIds: [await mkItem()], email: em, shippingAddress: ADDRESS, paymentMethod: 'spei' })).status).toBe(201);
      const fourth = await session({ inventoryItemIds: [await mkItem()], email: em, shippingAddress: ADDRESS, paymentMethod: 'spei' });
      expect(fourth.status).toBe(409);
      expect(fourth.body.error.code).toBe('SPEI_PENDING_LIMIT');
      // Por IP: pedidos de OTROS correos pero la misma IP ya cuentan (los tres de arriba salieron de esta IP).
      const byIp = await session({ inventoryItemIds: [await mkItem()], email: email(), shippingAddress: ADDRESS, paymentMethod: 'spei' });
      expect(byIp.status).toBe(409);
      expect(byIp.body.error.code).toBe('SPEI_PENDING_LIMIT');
      // Un pedido de tarjeta no cuenta.
      expect((await session({ inventoryItemIds: [await mkItem()], email: em, shippingAddress: ADDRESS })).status).toBe(201);
      // Se libera al vencer: tras expirar los de ese correo, de nuevo se puede (y los IP-hash viejos ya no cuentan).
      await h.prisma.order.updateMany({ where: { guestEmail: em, paymentMethod: 'spei' }, data: { status: 'failed', failureReason: 'expired', failedAt: new Date() } });
      expect((await session({ inventoryItemIds: [await mkItem()], email: em, shippingAddress: ADDRESS, paymentMethod: 'spei' })).status).toBe(201);
    });

    it('mínimo MX$10 y máximo MX$999,999.99: ⇒ AMOUNT_TOO_LOW/LARGE ANTES de reservar y de llamar a Stripe', async () => {
      const orders = h.app.get(OrdersService);
      expect(() => orders.assertSpeiAmount(999)).toThrow(expect.objectContaining({ code: 'AMOUNT_TOO_LOW' }));
      expect(() => orders.assertSpeiAmount(1000)).not.toThrow();
      expect(() => orders.assertSpeiAmount(100_000_000)).toThrow(expect.objectContaining({ code: 'AMOUNT_TOO_LARGE' }));
    });
  });

  describe('§SPEI — pago, webhooks e idempotencia (SPEI-9/10/15/16)', () => {
    it('SPEI-9: `payment_intent.succeeded` paga como tarjeta (titularidad, correo, finanzas) y 1 sola vez ante evento duplicado; `processing`/`requires_action` no pagan ni liberan (SPEI-15)', async () => {
      const o = await speiOrder();
      for (const type of ['payment_intent.requires_action', 'payment_intent.processing']) {
        const r = await h.sendStripeWebhook({ type, data: { object: h.stripe.rawSpeiPi(o.pi) } });
        expect(r.status).toBe(200);
      }
      let cur = await orderRow(o.orderId);
      expect(cur.status).toBe('pending');
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: o.itemId } })).status).toBe('reserved');
      h.stripe.fundSpei(o.customerId, o.order.totalCents);
      const evt = `evt_dup_${RUN}_${o.orderId}`;
      expect((await succeededEvent(o.pi, evt)).status).toBe(200);
      expect((await succeededEvent(o.pi, evt)).status).toBe(200); // reentrega del MISMO evento
      expect((await succeededEvent(o.pi)).status).toBe(200); // OTRO evento del mismo pago
      cur = await orderRow(o.orderId);
      expect(cur.status).toBe('settled');
      expect(cur.paymentMethodBrand).toBeNull(); // sin tarjeta
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: o.itemId } })).status).toBe('picking');
      expect(await h.prisma.shipmentRequest.count({ where: { orderId: o.orderId } })).toBe(1);
      expect(mailsTo(o.email).filter((m) => m.subject.includes('Confirmación'))).toHaveLength(1);
      // Finanzas: SPEI cobrado separado de tarjeta; comisión sin tarifa supuesta.
      const fin = await h.api('GET', '/admin/spei/finance', { token: adminToken });
      expect(fin.body.spei.collected.cents).toBeGreaterThanOrEqual(o.order.totalCents);
      expect(fin.body.spei.stripeFeeCents).toBeNull(); // Stripe aún no la dio ⇒ null, nunca un valor inventado
      expect(fin.body.card).toHaveProperty('collectedCents');
    });

    it('SPEI-10: `partially_funded` guarda lo recibido (monótono, fuera de orden), 1 correo por monto, no libera ni extiende la reserva', async () => {
      const o = await speiOrder();
      const total = o.order.totalCents;
      const part1 = Math.floor(total / 3);
      const part2 = Math.floor(total / 2);
      h.stripe.fundSpei(o.customerId, part1);
      const e1 = { type: 'payment_intent.partially_funded', data: { object: h.stripe.rawSpeiPi(o.pi) } };
      h.stripe.fundSpei(o.customerId, part2 - part1);
      const e2 = { type: 'payment_intent.partially_funded', data: { object: h.stripe.rawSpeiPi(o.pi) } };
      // Llegan DESORDENADOS: primero el de mayor monto, luego el viejo; y el viejo repetido.
      expect((await h.sendStripeWebhook(e2)).status).toBe(200);
      expect((await h.sendStripeWebhook(e1)).status).toBe(200);
      expect((await h.sendStripeWebhook({ ...e2, id: `evt_again_${RUN}_${o.orderId}` })).status).toBe(200);
      const cur = await orderRow(o.orderId);
      expect(cur.speiReceivedCents).toBe(part2);
      expect(cur.status).toBe('pending');
      expect(cur.paymentExpiresAt!.getTime()).toBe(o.order.paymentExpiresAt!.getTime()); // no se extiende
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: o.itemId } })).status).toBe('reserved');
      const partial = mailsTo(o.email).filter((m) => m.subject.includes('pago parcial'));
      expect(partial).toHaveLength(1); // el monto menor llegó tarde y no baja ni repite
      expect(partial[0].text).toContain('faltan');
      // Parcial → completo: la segunda transferencia completa el PI y el pedido se paga por su monto.
      h.stripe.fundSpei(o.customerId, total - part2);
      expect((await succeededEvent(o.pi)).status).toBe(200);
      expect((await orderRow(o.orderId)).status).toBe('settled');
    });

    it('SPEI-16: evento perdido ⇒ `spei-reconcile` paga el pedido con el MISMO manejador (y una segunda corrida no hace nada); parcial perdido ⇒ lo recupera', async () => {
      const lost = await speiOrder();
      h.stripe.fundSpei(lost.customerId, lost.order.totalCents); // el webhook nunca llegó
      const partialLost = await speiOrder();
      h.stripe.fundSpei(partialLost.customerId, 1000);
      const r1 = await jobs().runReconcile();
      expect(r1.errors).toBe(0);
      expect((await orderRow(lost.orderId)).status).toBe('settled');
      const pl = await orderRow(partialLost.orderId);
      expect(pl.status).toBe('pending');
      expect(pl.speiReceivedCents).toBe(1000);
      expect(mailsTo(lost.email).filter((m) => m.subject.includes('Confirmación'))).toHaveLength(1);
      await jobs().runReconcile();
      expect(mailsTo(lost.email).filter((m) => m.subject.includes('Confirmación'))).toHaveLength(1);
      expect(await h.prisma.shipmentRequest.count({ where: { orderId: lost.orderId } })).toBe(1);
    });
  });

  describe('§SPEI — vencimiento, recordatorios y carreras (SPEI-7/8)', () => {
    it('SPEI-8: recordatorios a 24 h y 6 h (1 correo cada uno; re-ejecutar el barrido no duplica)', async () => {
      // SPEI-24: el aviso de 24 h solo existe con un plazo > 24 h; se fija 72 a propósito (ya no es el default).
      await setSetting('spei_reservation_ttl_hours', 72);
      const o = await speiOrder();
      // Queden 20 h de un plazo de 72: `createdAt` retrocede con el vencimiento.
      await h.prisma.order.update({ where: { id: o.orderId }, data: { createdAt: new Date(Date.now() - 52 * HOUR), paymentExpiresAt: new Date(Date.now() + 20 * HOUR) } });
      await sweep();
      await sweep();
      expect(mailsTo(o.email).filter((m) => m.subject.includes('vence en 24 h'))).toHaveLength(1);
      await h.prisma.order.update({ where: { id: o.orderId }, data: { paymentExpiresAt: new Date(Date.now() + 5 * HOUR) } });
      await sweep();
      await sweep();
      expect(mailsTo(o.email).filter((m) => m.subject.includes('vence en 6 h'))).toHaveLength(1);
      expect(mailsTo(o.email).filter((m) => m.subject.includes('vence en 24 h'))).toHaveLength(1);
      // Con el job caído y 5 h por delante: sale SOLO el de 6 h (no un «24 h» tardío).
      const late = await speiOrder();
      await h.prisma.order.update({ where: { id: late.orderId }, data: { paymentExpiresAt: new Date(Date.now() + 5 * HOUR) } });
      await sweep();
      expect(mailsTo(late.email).filter((m) => m.subject.includes('vence en'))).toHaveLength(1);
      expect(mailsTo(late.email).filter((m) => m.subject.includes('vence en 6 h'))).toHaveLength(1);
    });

    it('SPEI-7: vencido ⇒ PI cancelado, pieza `listed`, UN correo «venció»; el barrido repetido no duplica; el genérico de recuperación no corre', async () => {
      const o = await speiOrder();
      await ageOut(o.orderId);
      await sweep();
      await sweep();
      const cur = await orderRow(o.orderId);
      expect(cur).toMatchObject({ status: 'failed', failureReason: 'expired' });
      expect(h.stripe.canceledIntents).toContain(o.pi);
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: o.itemId } })).status).toBe('listed');
      expect(mailsTo(o.email).filter((m) => m.subject.includes('venció'))).toHaveLength(1);
      // El correo genérico de recuperación (§PEDIDOS-FALLIDOS, 30 min después) NO corre para SPEI: ya recibió el suyo.
      await h.prisma.order.update({ where: { id: o.orderId }, data: { failedAt: new Date(Date.now() - 2 * HOUR) } });
      await h.app.get(OrderRecoveryMailJob).run();
      expect(mailsTo(o.email).filter((m) => m.subject.includes('no se completó'))).toHaveLength(0);
      expect(mailsTo(o.email).filter((m) => m.subject.includes('venció'))).toHaveLength(1);
    });

    it('SPEI-7 (carrera): el pago llega mientras el barrido cancela ⇒ NO se libera (guarda B3) y el pedido se paga', async () => {
      const o = await speiOrder();
      await ageOut(o.orderId);
      h.stripe.fundSpei(o.customerId, o.order.totalCents); // el dinero entró: el PI ya está `succeeded` en Stripe
      await sweep(); // cancel ⇒ lanza (succeeded) ⇒ closed=false ⇒ NO libera
      expect((await orderRow(o.orderId)).status).toBe('pending');
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: o.itemId } })).status).toBe('reserved');
      expect((await succeededEvent(o.pi)).status).toBe(200);
      expect((await orderRow(o.orderId)).status).toBe('settled');
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: o.itemId } })).status).toBe('picking');
      expect(mailsTo(o.email).filter((m) => m.subject.includes('venció'))).toHaveLength(0);
    });
  });

  describe('§SPEI — excedentes, tardíos y devoluciones de saldo (SPEI-11..14)', () => {
    const balanceEvent = (customer: string, id = `cbt_${RUN}_${++seq}`, type = 'unapplied_from_payment') =>
      h.sendStripeWebhook({ type: 'customer_cash_balance_transaction.created', data: { object: { id, object: 'customer_cash_balance_transaction', type, customer, net_amount: 1 } } });
    const returns = (customerId: string) => h.prisma.speiBalanceReturn.findMany({ where: { stripeCustomerId: customerId } });
    const excesses = (customerId: string) => h.prisma.speiExcess.findMany({ where: { stripeCustomerId: customerId } });
    const calls = (customerId: string) => h.stripe.balanceReturnCalls.filter((c) => c.customerId === customerId);
    /** §SPEI-NADA-SALE-SOLO: «Devolver» (el humano) sobre la marca abierta del Customer. */
    const devolver = async (customerId: string) => {
      const ex = await h.prisma.speiExcess.findFirstOrThrow({ where: { stripeCustomerId: customerId, status: 'open' } });
      return h.api('POST', `/admin/spei-excesses/${ex.id}/return`, { token: adminToken });
    };

    it('SPEI-12 (enmendado): excedente ⇒ el pedido se paga por SU monto y el sobrante se MARCA (0 devoluciones, 0 llamadas); «Devolver» lo devuelve por el saldo leído; nunca ingreso', async () => {
      const o = await speiOrder();
      h.stripe.fundSpei(o.customerId, o.order.totalCents + 5000); // transfirió de más: Stripe aplica solo hasta el monto del PI
      await succeededEvent(o.pi);
      await h.sendStripeWebhook({ type: 'cash_balance.funds_available', data: { object: { object: 'cash_balance', customer: o.customerId, available: { mxn: 5000 } } } });
      expect((await orderRow(o.orderId)).status).toBe('settled');
      expect(await returns(o.customerId)).toHaveLength(0);
      expect(calls(o.customerId)).toHaveLength(0);
      expect(await excesses(o.customerId)).toMatchObject([{ status: 'open', reason: 'excess', amountCents: 5000, orderId: o.orderId }]);
      // El mismo evento y otros concurrentes ⇒ SIGUE 1 marca y 0 llamadas (SPEI-26).
      await h.sendStripeWebhook({ type: 'cash_balance.funds_available', data: { object: { object: 'cash_balance', customer: o.customerId, available: { mxn: 0 } } } });
      await balanceEvent(o.customerId);
      expect(await excesses(o.customerId)).toHaveLength(1);
      expect(calls(o.customerId)).toHaveLength(0);
      // Aviso al dueño: 1 solo correo, con motivo y monto.
      const ownerMails = mail.sent.filter((m) => m.subject.includes('Saldo a favor SPEI por devolver'));
      expect(ownerMails.filter((m) => m.text.includes('MX$50.00') && m.text.includes('transfirió de más'))).toHaveLength(1);
      // «Devolver» (humano) ⇒ 1 devolución con `approvedBy`, idempotente.
      const res = await devolver(o.customerId);
      expect(res.status).toBe(200);
      const rows = await returns(o.customerId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ amountCents: 5000, reason: 'excess', status: 'pending', approvedBy: expect.any(String) });
      expect(calls(o.customerId)).toHaveLength(1);
      expect(calls(o.customerId)[0].idempotencyKey).toBe(`spei-return-${rows[0].stripeTxnId}`);
      expect(rows[0].stripeTxnId).toMatch(/^manual:/);
      // `refund.updated` succeeded ⇒ returned (la marca también). El sobrante nunca suma a ingresos.
      const refundId = rows[0].stripeRefundId as string;
      expect(refundId).toMatch(/^re_e2e_bal_/);
      await h.sendStripeWebhook({ type: 'refund.updated', data: { object: { id: refundId, object: 'refund', status: 'succeeded', amount: 5000, metadata: { speiReturnId: rows[0].id } } } });
      expect((await returns(o.customerId))[0].status).toBe('returned');
      expect((await excesses(o.customerId))[0].status).toBe('returned');
      expect((await orderRow(o.orderId)).totalCents).toBe(o.order.totalCents);
      expect(mailsTo(o.email).filter((m) => m.subject.includes('Te devolvemos'))).toHaveLength(1);
      expect(mailsTo(o.email).find((m) => m.subject.includes('Te devolvemos'))!.text).toContain('5 días hábiles');
    });

    it('SPEI-13 (enmendado): dinero llegado tras vencer ⇒ no se paga el pedido, se MARCA `late` (0 devoluciones); «Devolver» y solo entonces el cliente recibe correo', async () => {
      const o = await speiOrder();
      await ageOut(o.orderId);
      await sweep(); // vence y cancela el PI
      expect((await orderRow(o.orderId)).status).toBe('failed');
      h.stripe.fundSpei(o.customerId, o.order.totalCents); // llega tarde: no hay PI abierto ⇒ queda en el saldo
      await balanceEvent(o.customerId, `cbt_late_${RUN}_${o.orderId}`, 'funded');
      expect((await orderRow(o.orderId)).status).toBe('failed'); // no se resucita
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: o.itemId } })).status).toBe('listed');
      expect(await returns(o.customerId)).toHaveLength(0);
      expect(calls(o.customerId)).toHaveLength(0);
      expect(await excesses(o.customerId)).toMatchObject([{ status: 'open', reason: 'late', amountCents: o.order.totalCents }]);
      expect(mailsTo(o.email).filter((m) => m.subject.includes('Te devolvemos'))).toHaveLength(0);
      expect((await devolver(o.customerId)).status).toBe(200);
      const rows = await returns(o.customerId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ amountCents: o.order.totalCents, reason: 'late' });
      // El correo «Te devolvemos» sale cuando Stripe CONFIRMA la devolución (no al pedirla).
      expect(mailsTo(o.email).filter((m) => m.subject.includes('Te devolvemos'))).toHaveLength(0);
      await h.sendStripeWebhook({ type: 'refund.updated', data: { object: { id: rows[0].stripeRefundId, object: 'refund', status: 'succeeded', amount: rows[0].amountCents, metadata: { speiReturnId: rows[0].id } } } });
      expect(mailsTo(o.email).filter((m) => m.subject.includes('Te devolvemos'))).toHaveLength(1);
      // Evento repetido ⇒ sigue siendo UNA devolución y UN correo.
      await balanceEvent(o.customerId, `cbt_late_${RUN}_${o.orderId}`, 'funded');
      expect(await returns(o.customerId)).toHaveLength(1);
      expect(mailsTo(o.email).filter((m) => m.subject.includes('Te devolvemos'))).toHaveLength(1);
    });

    it('SPEI-11 (enmendado): parcial vencido ⇒ PI cancelado y lo recibido se MARCA `partial_expired` (0 devoluciones, 0 llamadas); el correo «venció» no promete devolución', async () => {
      const o = await speiOrder();
      h.stripe.fundSpei(o.customerId, 7000);
      await h.sendStripeWebhook({ type: 'payment_intent.partially_funded', data: { object: h.stripe.rawSpeiPi(o.pi) } });
      expect((await orderRow(o.orderId)).speiReceivedCents).toBe(7000);
      await ageOut(o.orderId);
      await sweep(); // cancela ⇒ lo recibido vuelve al saldo ⇒ se marca
      expect(await returns(o.customerId)).toHaveLength(0);
      expect(await excesses(o.customerId)).toMatchObject([{ status: 'open', reason: 'partial_expired', amountCents: 7000 }]);
      expect(calls(o.customerId)).toHaveLength(0);
      expect(mailsTo(o.email).filter((m) => m.subject.includes('venció'))).toHaveLength(1);
      expect(mailsTo(o.email).find((m) => m.subject.includes('venció'))!.text).not.toMatch(/devolvemos|returning/i);
      await balanceEvent(o.customerId, `cbt_${RUN}_dup`); // el evento del cancel llega después: sigue 1 marca
      expect(await excesses(o.customerId)).toHaveLength(1);
      expect((await devolver(o.customerId)).status).toBe(200);
      expect(await returns(o.customerId)).toMatchObject([{ amountCents: 7000, reason: 'partial_expired', approvedBy: expect.any(String) }]);
      expect(calls(o.customerId)).toHaveLength(1);
    });

    it('SPEI-14: fallo de devolución ⇒ 6 intentos con backoff 10-20-40-80-160 y luego `quarantine` visible en el panel y en el informe diario; la resolución manual queda auditada', async () => {
      h.stripe.balanceReturnOutcome = 'transient';
      const o = await speiOrder();
      h.stripe.fundSpei(o.customerId, o.order.totalCents + 3000);
      await succeededEvent(o.pi);
      await h.sendStripeWebhook({ type: 'cash_balance.funds_available', data: { object: { object: 'cash_balance', customer: o.customerId } } });
      expect(await returns(o.customerId)).toHaveLength(0); // la cuarentena nace de «Devolver», no del evento
      expect((await devolver(o.customerId)).status).toBe(200);
      let row = (await returns(o.customerId))[0];
      expect(row).toMatchObject({ status: 'pending', attempts: 1 });
      expect(Math.round((row.nextAttemptAt.getTime() - Date.now()) / 60_000)).toBeGreaterThanOrEqual(SPEI_RETURN_BACKOFF_MIN[0] - 1);
      // Antes de vencer el backoff, el drenado no reintenta.
      await jobs().runBalanceReturns();
      expect((await returns(o.customerId))[0].attempts).toBe(1);
      let t = Date.now();
      for (let k = 2; k <= 6; k++) {
        const wait = SPEI_RETURN_BACKOFF_MIN[k - 2] * 60_000;
        t += wait + 1000;
        await jobs().runBalanceReturns(new Date(t));
        row = (await returns(o.customerId))[0];
        expect(row.attempts).toBe(k);
        if (k < 6) expect(row.status).toBe('pending');
      }
      expect(row.status).toBe('quarantine');
      expect(row.reason).toBe('retries_exhausted');
      expect(h.stripe.balanceReturnCalls.filter((c) => c.customerId === o.customerId)).toHaveLength(6);
      expect((await excesses(o.customerId))[0]).toMatchObject({ status: 'open', returnFailed: true }); // SPEI-33: la fila sigue abierta con `returnFailed`
      const panel = await h.api('GET', '/admin/spei/status', { token: adminToken });
      expect(panel.body.returns.quarantine.count).toBeGreaterThanOrEqual(1);
      expect(panel.body.quarantine.some((q: any) => q.id === row.id && q.amountCents === 3000)).toBe(true);
      // Informe diario: una línea de cuarentena.
      const digest = await import('../../src/modules/spend-alerts/spend-alert.mail');
      const lines = digest.opsDigestLines({ toPickUp: 0, oldestPickupDays: null, pickupOverdue: 0, quarantineCount: panel.body.returns.quarantine.count, quarantineCents: panel.body.returns.quarantine.cents }, 'es');
      expect(lines.join(' ')).toContain('cuarentena');
      // Resolución manual (devuelto fuera de Stripe; el saldo sigue en Stripe ⇒ hace falta el indicador): auditada e idempotente.
      const res1 = await h.api('POST', `/admin/spei/returns/${row.id}/resolve`, { token: adminToken, json: { note: 'SPEI manual 2026-12-11', returnedOutsideStripe: true } });
      const res2 = await h.api('POST', `/admin/spei/returns/${row.id}/resolve`, { token: adminToken, json: { note: 'otra vez' } });
      expect([res1.body.changed, res2.body.changed]).toEqual([true, false]);
      expect(await h.prisma.auditLog.count({ where: { action: 'spei.return_resolved', entityId: row.id } })).toBe(1);
    });

    it('`refund.failed` de una devolución de saldo ⇒ `quarantine` (el dinero vuelve a NUESTRO saldo); `transferred_to_balance` (90 días) también y nunca cuenta como ingreso', async () => {
      const o = await speiOrder();
      h.stripe.fundSpei(o.customerId, o.order.totalCents + 2000);
      await succeededEvent(o.pi);
      await h.sendStripeWebhook({ type: 'cash_balance.funds_available', data: { object: { object: 'cash_balance', customer: o.customerId } } });
      await devolver(o.customerId);
      const row = (await returns(o.customerId))[0];
      const refundId = (await returns(o.customerId))[0].stripeRefundId as string;
      // El evento llega con la fila aún sin `stripeRefundId` conocido por Stripe-evento: se resuelve por `metadata.speiReturnId`.
      await h.sendStripeWebhook({ type: 'refund.failed', data: { object: { id: refundId, object: 'refund', status: 'failed', amount: 2000, metadata: { speiReturnId: row.id } } } });
      expect((await returns(o.customerId))[0]).toMatchObject({ status: 'quarantine', reason: 'refund_failed' });
      const o2 = await speiOrder();
      await h.sendStripeWebhook({ type: 'customer_cash_balance_transaction.created', data: { object: { id: `cbt_t2b_${RUN}`, object: 'customer_cash_balance_transaction', type: 'transferred_to_balance', customer: o2.customerId, net_amount: -4000 } } });
      expect((await returns(o2.customerId))[0]).toMatchObject({ status: 'quarantine', reason: 'transferred_to_balance', amountCents: 4000 });
      expect(h.stripe.balanceReturnCalls.filter((c) => c.customerId === o2.customerId)).toHaveLength(0);
    });

    it('barrido diario 04:30: dinero huérfano en el saldo sin evento ⇒ se MARCA (0 devoluciones); un pedido abierto con saldo NO se toca', async () => {
      const done = await speiOrder();
      await ageOut(done.orderId);
      await sweep();
      h.stripe.cashBalance.set(done.customerId, 1500); // llegó sin que nadie lo avisara
      const open = await speiOrder();
      h.stripe.cashBalance.set(open.customerId, 900); // saldo visible mientras el PI sigue abierto: Stripe lo aplicará al PI, NO se marca
      const r = await jobs().runDailyBalanceScan();
      expect(r.marked).toBeGreaterThanOrEqual(1);
      expect((await excesses(done.customerId))[0]).toMatchObject({ amountCents: 1500, reason: 'late', status: 'open' });
      expect(await returns(done.customerId)).toHaveLength(0);
      expect(calls(done.customerId)).toHaveLength(0);
      expect(await excesses(open.customerId)).toHaveLength(0);
      await balanceEvent(open.customerId, `cbt_open_${RUN}`, 'funded'); // y tampoco por evento
      expect(await excesses(open.customerId)).toHaveLength(0);
      expect(calls(open.customerId)).toHaveLength(0);
    });
  });

  describe('§SPEI — reembolsos del pedido pagado por transferencia (SPEI-18)', () => {
    it('reembolso total: misma acción, `pending` hasta `refund.updated`, correo «a la cuenta desde la que pagaste; hasta 5 días hábiles»; `refund.failed` ⇒ cuarentena visible', async () => {
      const o = await speiOrder();
      await payInFull(o);
      expect((await orderRow(o.orderId)).status).toBe('settled');
      h.stripe.chargedByIntent.set(o.pi, o.order.totalCents);
      const refund = await h.api('POST', `/admin/orders/${o.orderId}/refund`, { token: adminToken, json: { reason: 'prueba de reembolso SPEI' } });
      expect([200, 201]).toContain(refund.status);
      const row = await h.prisma.paymentRefund.findFirstOrThrow({ where: { orderId: o.orderId, kind: 'order_full' } });
      expect(['requested', 'pending', 'submitted']).toContain(row.status);
      expect(row.status).not.toBe('succeeded'); // pendiente hasta que Stripe confirme
      const call = h.stripe.refundCreateCalls.filter((c) => c.paymentIntentId === o.pi);
      expect(call).toHaveLength(1);
      expect(call[0].amountCents).toBe(o.order.totalCents);
      const stripeRefund = h.stripe.refundsByIntent.get(o.pi)![0];
      await h.sendStripeWebhook({ type: 'refund.updated', data: { object: { id: stripeRefund.id, object: 'refund', status: 'succeeded', amount: o.order.totalCents, payment_intent: o.pi, metadata: stripeRefund.metadata } } });
      expect((await h.prisma.paymentRefund.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('succeeded');
      const note = mailsTo(o.email).filter((m) => /reembols/i.test(m.subject));
      expect(note.length).toBeGreaterThanOrEqual(1);
      expect(note.map((m) => m.text).join('\n')).toContain('cuenta desde la que pagaste');
      expect(note.map((m) => m.text).join('\n')).toContain('5 días hábiles');
      // Falla ⇒ cuarentena visible (idempotente: el evento repetido no duplica).
      const failEvt = { type: 'refund.failed', data: { object: { id: `re_fail_${RUN}`, object: 'refund', status: 'failed', amount: 1234, payment_intent: o.pi, metadata: {} } } };
      await h.sendStripeWebhook(failEvt);
      await h.sendStripeWebhook({ ...failEvt, id: `evt_fail_again_${RUN}` });
      const q = await h.prisma.speiBalanceReturn.findMany({ where: { stripeTxnId: `refund-failed:re_fail_${RUN}` } });
      expect(q).toHaveLength(1);
      expect(q[0]).toMatchObject({ status: 'quarantine', reason: 'order_refund_failed', amountCents: 1234 });
    });
  });

  describe('§SPEI + §LAK combinados (SPEI-21) y anti-regresión', () => {
    it('SPEI-21: pickup_lak + SPEI ⇒ el correo de instrucciones NO lleva el botón de cita; el de confirmación de pago SÍ', async () => {
      const em = email();
      const res = await session({ inventoryItemIds: [await mkItem()], email: em, fulfillment: 'pickup_lak', paymentMethod: 'spei', shippingAddress: ADDRESS });
      expect(res.status).toBe(201);
      expect(res.body.breakdown.shippingFeeCents).toBe(0);
      const instr = mailsTo(em).find((m) => m.subject.includes('Transferencia pendiente'))!;
      expect(instr.html).not.toContain('wa.me');
      expect(instr.text).not.toContain('wa.me');
      const order = await orderRow(res.body.orderId);
      await payInFull({ pi: order.stripePaymentIntentId!, customerId: order.stripeCustomerId!, order });
      const confirm = mailsTo(em).find((m) => m.subject.includes('Confirmación'))!;
      expect(confirm.text).toContain('https://wa.me/525564893921?text=');
      // `spei_mode=off` no rompe un pedido SPEI ya creado: se sigue pudiendo pagar.
    });

    it('ningún PaymentIntent de TCG HUNT lleva `oxxo`: los PI creados por la tienda nunca declaran ese tipo', async () => {
      const spies = h.stripe.createdIntents.map((i) => JSON.stringify(i));
      expect(spies.join('|')).not.toMatch(/oxxo/i);
    });
  });

  it('la sesión de cuenta (bóveda) también ofrece SPEI: Customer por pedido y sin `clientSecret`', async () => {
    const customer = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer2.email } });
    await h.prisma.user.update({ where: { id: customer.id }, data: { emailVerifiedAt: new Date() } as never }).catch(() => undefined);
    const itemId = await mkItem();
    const out = await h.app.get(OrdersService).createSession(customer.id, [itemId], undefined, {}, { paymentMethod: 'spei', ip: '203.0.113.7' });
    expect(out.stripe).toBeUndefined();
    expect(out.payment).toMatchObject({ kind: 'spei', clabe: '646180110400000007' });
    const order = await orderRow(out.orderId);
    expect(order).toMatchObject({ paymentMethod: 'spei', fulfillmentMode: 'vault', userId: customer.id });
    expect(order.stripeCustomerId).toMatch(/^cus_/);
    // Cuenta: el correo de instrucciones sale al correo de la cuenta.
    expect(mailsTo(E2E_USERS.customer2.email).some((m) => m.subject.includes('Transferencia pendiente'))).toBe(true);
    await h.prisma.order.update({ where: { id: order.id }, data: { status: 'failed', failureReason: 'canceled', failedAt: new Date() } });
    await h.prisma.inventoryItem.update({ where: { id: itemId }, data: { status: 'listed', ownerType: 'platform', ownerUserId: null, ownershipStatus: null, reservedByOrderId: null, reservedUntil: null } });
    void Role;
  });
});
