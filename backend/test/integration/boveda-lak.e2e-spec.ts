/**
 * 💰 §BOVEDA-LAK — Recoger en Lak un retiro de bóveda (docs/API_CONTRACT_BOVEDA_LAK.md, BLK-1..11) contra Postgres REAL, por HTTP,
 * con el webhook de Stripe firmado y el correo capturado. Dueño (2026-12-14): recoger NO se cobra; la cita se agenda por WhatsApp
 * (explícito en pantalla y mensajes); a los 30 días sin recoger se avisa y el retiro queda apartado (⛔ no se cancela solo).
 * Las carreras se miden N=30 y se reporta k/N (O-3). `BLK_N` la baja para depurar.
 */
import { MAIL_PORT } from '../../src/modules/mail/mail.port';
import { E2EHarness } from './helpers/e2e-app';
import { CaptureMail } from './helpers/spend-db';
import { BovedaAccDb } from './helpers/boveda-acc-db';
import { ShipPrepDb } from './helpers/ship-prep-db';
import { itemMissingRefundComponents } from '../../src/common/money';
import { seedE2E } from '../../prisma/seed-e2e';
import { PickupService } from '../../src/modules/payments/spei/pickup.service';
import { ShippingQuoteService } from '../../src/modules/shipping-quote/shipping-quote.service';
import { ShipmentQuoteService } from '../../src/modules/shipments/label-quote.service';
import { ShipmentLabelService } from '../../src/modules/shipments/label-purchase.service';
import { OrderReservationSweepJobService } from '../../src/jobs/order-reservation-sweep.service';
import { LAK_PICKUP, pickupWhatsappUrl } from '../../src/modules/orders/lak-pickup';
import { vaultDeliveredTemplate, vaultPickupTemplate } from '../../src/modules/payments/spei/spei.templates';

const RUN = `blk${Date.now().toString(36)}`;
const N = Number(process.env.BLK_N ?? 30);
const DAY = 86_400_000;
/** El WhatsApp de TRABAJO (HECHOS 2026-11-01): 55 6489 3921. ⛔ Nunca un número personal. */
const WORK_WA = '525564893921';

describe('💰 §BOVEDA-LAK — recoger en Lak un retiro de bóveda (Postgres real)', () => {
  let h: E2EHarness;
  let fx: BovedaAccDb;
  let db: ShipPrepDb;
  let mail: CaptureMail;
  const code = (r: { status: number; body: any }) => `${r.status}:${r.body?.error?.code ?? ''}`;
  const setSetting = (key: string, value: unknown) => h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value as never }, update: { valueJson: value as never } });
  const clearSetting = (key: string) => h.prisma.configSetting.deleteMany({ where: { key } });
  const pickupSvc = () => h.app.get(PickupService);

  beforeAll(async () => {
    mail = new CaptureMail();
    h = await E2EHarness.create((b) => b.overrideProvider(MAIL_PORT).useValue(mail));
    await seedE2E(h.prisma);
    fx = new BovedaAccDb(h, RUN);
    await fx.init();
    db = new ShipPrepDb(h, RUN);
    await db.init();
  });
  afterAll(async () => {
    await clearSetting('lak_pickup_enabled');
    await db?.cleanup();
    await fx?.cleanup();
    await h?.close();
  });
  beforeEach(async () => {
    mail.reset();
    await clearSetting('lak_pickup_enabled');
    h.stripe.refundOutcome = 'ok';
  });

  // ------------------------------------------------------------------ mundo: cartas en custodia + accesorios en custodia
  type World = Awaited<ReturnType<typeof world>>;
  async function world(o: { cards?: number; units?: number; stockQty?: number } = {}) {
    const c = await fx.customer('l');
    const a = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: o.stockQty ?? 20, unitCostCents: 3000 });
    const units = o.units ?? 3;
    const paid = units > 0 ? await fx.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: units }] }) : null;
    if (paid) expect((await fx.place(paid.orderId)).status).toBe(200);
    const vo = (o.cards ?? 2) > 0 ? await db.mkVaultOrder(c.user.id, { prices: Array.from({ length: o.cards ?? 2 }, () => 40000), placement: 'placed', locationId: (fx.drawer as { id: string }).id }) : null;
    return { c, a, paid, pieces: vo?.pieces ?? [] };
  }
  const pickup = (w: World, body: Record<string, unknown> = {}) =>
    h.api('POST', '/shipments', { token: w.c.token, json: { fulfillment: 'pickup_lak', inventoryItemIds: w.pieces.map((p) => p.id), accessories: w.paid ? [{ accessoryId: w.a.id, quantity: 2 }] : undefined, ...body } });
  const quotePickup = (w: World, body: Record<string, unknown> = {}) =>
    h.api('POST', '/shipments/quote', { token: w.c.token, json: { fulfillment: 'pickup_lak', inventoryItemIds: w.pieces.map((p) => p.id), ...body } });
  const rowOf = (id: string) => h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id }, include: { items: true, vaultAccessoryLines: true } });
  const custody = async (orderId: string) => (await fx.accessoryItems(orderId)).reduce((s, i) => s + i.custodyQty, 0);
  const mailsOf = (re: RegExp) => mail.sent.filter((m) => re.test(m.subject));
  const mark = (shipmentId: string, lineId: string, json: unknown) => h.api('PATCH', `/admin/shipments/${shipmentId}/vault-accessory-lines/${lineId}`, { token: fx.vp.opToken, json });
  const markCard = (shipmentId: string, lineId: string) => db.mark(shipmentId, lineId, { status: 'picked' });
  /** Palomea todo (cartas y accesorios) y da por preparado. */
  async function prepareAll(shipmentId: string) {
    const r = await rowOf(shipmentId);
    for (const l of r.items) expect((await markCard(shipmentId, l.id)).status).toBe(200);
    for (const l of r.vaultAccessoryLines) if (l.prepStatus === 'pending') expect((await mark(shipmentId, l.id, { prepStatus: 'picked' })).status).toBe(200);
    const p = await db.prepare(shipmentId, 0);
    expect(p.status).toBe(200);
  }
  const deliver = (id: string, token = fx.vp.opToken) => h.api('POST', `/admin/shipments/${id}/delivered-in-person`, { token, json: {} });
  const ageDays = (id: string, days: number) => h.prisma.shipmentRequest.update({ where: { id }, data: { pickingAt: new Date(Date.now() - days * DAY), requestedAt: new Date(Date.now() - days * DAY) } });

  // ================================================================ BLK-1
  describe('BLK-1 pedir el retiro sin dirección', () => {
    it('`quote` y `create` con pickup_lak no piden `addressId`; el desglose es 0; con `lak_pickup_enabled=off` ⇒ 422 PICKUP_DISABLED y NO se escribe nada', async () => {
      const w = await world({ cards: 1, units: 0 });
      const q = await quotePickup(w);
      expect(q.status).toBe(200);
      expect(q.body.breakdown).toMatchObject({ subtotalCents: 0, ivaCents: 0, processingFeeCents: 0, totalCents: 0 });
      expect(q.body.eligibleItemIds).toEqual([w.pieces[0].id]);
      await setSetting('lak_pickup_enabled', false);
      expect(code(await quotePickup(w))).toBe('422:PICKUP_DISABLED');
      const before = await h.prisma.shipmentRequest.count({ where: { userId: w.c.user.id } });
      expect(code(await pickup(w))).toBe('422:PICKUP_DISABLED');
      expect(await h.prisma.shipmentRequest.count({ where: { userId: w.c.user.id } })).toBe(before);
      await setSetting('lak_pickup_enabled', true);
      const ok = await pickup(w);
      expect(ok.status).toBe(201);
      expect(ok.body).toMatchObject({ status: 'picking', stripe: null, fulfillment: 'pickup_lak', breakdown: { totalCents: 0 } });
    });

    it('regresión: sin `fulfillment` todo sigue igual — la dirección es obligatoria (400) y el retiro por paquetería cobra su envío con PaymentIntent', async () => {
      const w = await world({ cards: 1, units: 1 });
      const noAddr = await h.api('POST', '/shipments', { token: w.c.token, json: { inventoryItemIds: [w.pieces[0].id] } });
      expect(code(noAddr)).toBe('400:VALIDATION_ERROR');
      const quoteNo = await h.api('POST', '/shipments/quote', { token: w.c.token, json: { inventoryItemIds: [w.pieces[0].id] } });
      expect(quoteNo.status).toBe(400);
      // `ship` explícito y sin dirección ⇒ 400 VALIDATION_ERROR {field:'fulfillment'}
      const ship = await h.api('POST', '/shipments', { token: w.c.token, json: { fulfillment: 'ship', inventoryItemIds: [w.pieces[0].id] } });
      expect(code(ship)).toBe('400:VALIDATION_ERROR');
      expect(ship.body.error.details).toMatchObject({ field: 'fulfillment' });
      // y el de siempre: con dirección, se cobra
      const addr = await fx.address(w.c.user.id);
      const pis = h.stripe.createdIntents.length;
      const r = await h.api('POST', '/shipments', { token: w.c.token, json: { inventoryItemIds: [w.pieces[0].id], accessories: [{ accessoryId: w.a.id, quantity: 1 }], addressId: addr.id } });
      expect(r.status).toBe(201);
      expect(r.body.status).toBe('solicitado');
      expect(r.body.breakdown.totalCents).toBeGreaterThan(0);
      expect(r.body.stripe.paymentIntentId).toBeTruthy();
      expect(h.stripe.createdIntents.length).toBe(pis + 1);
      expect(h.stripe.createdIntents[h.stripe.createdIntents.length - 1].amountCents).toBe(r.body.breakdown.totalCents);
      const row = await rowOf(r.body.shipmentId);
      expect(row).toMatchObject({ fulfillment: 'ship', status: 'solicitado' });
      expect(row.shippingFeeCents).toBeGreaterThan(0);
      // el ship explícito CON dirección también cobra
      const w2 = await world({ cards: 1, units: 0 });
      const a2 = await fx.address(w2.c.user.id);
      const r2 = await h.api('POST', '/shipments', { token: w2.c.token, json: { fulfillment: 'ship', inventoryItemIds: [w2.pieces[0].id], addressId: a2.id } });
      expect(r2.status).toBe(201);
      expect(r2.body.stripe.paymentIntentId).toBeTruthy();
    });

    it('un `fulfillment` fuera del dominio ⇒ 400', async () => {
      const w = await world({ cards: 1, units: 0 });
      expect((await h.api('POST', '/shipments', { token: w.c.token, json: { fulfillment: 'dron', inventoryItemIds: [w.pieces[0].id] } })).status).toBe(400);
    });

    it('elegibilidad idéntica a la del envío: pieza ajena ⇒ 422 NOT_FOUND; vacío ⇒ 422/400; pieza ya en otro retiro ⇒ 409', async () => {
      const w = await world({ cards: 1, units: 0 });
      const other = await world({ cards: 1, units: 0 });
      const alien = await pickup(w, { inventoryItemIds: [other.pieces[0].id] });
      expect(code(alien)).toBe('422:NOT_FOUND');
      expect((await pickup(w, { inventoryItemIds: [], accessories: undefined })).status).toBe(400);
      expect((await pickup(w)).status).toBe(201);
      expect(code(await pickup(w))).toBe('409:ITEM_IN_ANOTHER_SHIPMENT');
    });
  });

  // ================================================================ BLK-2
  describe('BLK-2 sin paquetería, sin guía, sin cobro', () => {
    it('0 llamadas a Skydropx/FedEx/§ENV3, sin guía, shippingFeeCents=0, cero PaymentIntent, snapshot sin datos personales; la base impide guía o cobro', async () => {
      await setSetting('ship_v3_enabled', 'on');
      const quote = h.app.get(ShippingQuoteService);
      const spies = [jest.spyOn(quote, 'quote'), jest.spyOn(quote, 'gate'), jest.spyOn(quote, 'view'), jest.spyOn(h.app.get(ShipmentQuoteService), 'quote'), jest.spyOn(h.app.get(ShipmentLabelService), 'purchase')];
      const fetchSpy = jest.spyOn(globalThis, 'fetch');
      try {
        const w = await world({ cards: 1, units: 2 });
        const pis = h.stripe.createdIntents.length;
        expect((await quotePickup(w, { accessories: [{ accessoryId: w.a.id, quantity: 1 }] })).status).toBe(200);
        const r = await pickup(w);
        expect(r.status).toBe(201);
        expect(h.stripe.createdIntents.length).toBe(pis);
        for (const s of spies) expect(s).not.toHaveBeenCalled();
        expect(fetchSpy.mock.calls.filter(([u]) => /skydropx|fedex/i.test(String(u)))).toHaveLength(0);
        const row = await rowOf(r.body.shipmentId);
        expect(row).toMatchObject({ fulfillment: 'pickup_lak', status: 'picking', shippingFeeCents: 0, ivaCents: 0, processingFeeCents: 0, totalCents: 0, trackingNumber: null, carrier: null, stripePaymentIntentId: null, labelSource: null, addressSnapshot: { pickup: 'lak' } });
        expect(row.pickingAt).not.toBeNull();
        expect(JSON.stringify(row.addressSnapshot)).not.toMatch(/phone|line1|recipient/);
        // CHECK en la base: ni guía ni envío cobrado a un retiro que se recoge
        await expect(h.prisma.shipmentRequest.update({ where: { id: row.id }, data: { trackingNumber: 'X1' } })).rejects.toThrow(/ShipmentRequest_pickup_lak_chk/);
        await expect(h.prisma.shipmentRequest.update({ where: { id: row.id }, data: { shippingFeeCents: 100 } })).rejects.toThrow(/ShipmentRequest_pickup_lak_chk/);
        // ni por el verbo de staff: guía, captura de guía o `enviado` ⇒ 409
        for (const to of ['guia', 'enviado']) expect(code(await db.status(row.id, to))).toBe('409:CONFLICT');
        expect(code(await db.tracking(row.id))).toBe('409:CONFLICT');
        expect(await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: 'picking', trackingNumber: null });
      } finally {
        spies.forEach((s) => s.mockRestore());
        fetchSpy.mockRestore();
        await clearSetting('ship_v3_enabled');
      }
    });
  });

  // ================================================================ BLK-3
  describe('BLK-3 custodia de cartas, accesorios y paquete de energías', () => {
    it('cartas + accesorio + energías del paquete en UN retiro de Lak: custodia comprometida con asignaciones; el resto del cajón no se toca', async () => {
      const fire = await fx.acc.setEnergy('fire', { stockQty: 30, unitCostCents: 200 });
      const water = await fx.acc.setEnergy('water', { stockQty: 30, unitCostCents: 200 });
      const deck = await fx.acc.mkDeck({ cards: 2, energies: [{ rawName: 'Basic Fire Energy', quantity: 8 }, { rawName: 'Basic Water Energy', quantity: 4 }] });
      const i1 = await fx.acc.mkItem();
      const i2 = await fx.acc.mkItem();
      const c = await fx.customer('lb');
      const paid = await fx.paid(c, { inventoryItemIds: [i1.id, i2.id], deckPulls: [{ pullToken: fx.acc.token(deck, [i1.id, i2.id]), withEnergyBundle: true }] });
      expect((await fx.place(paid.orderId)).status).toBe(200);
      const a = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 10, unitCostCents: 3000 });
      const paid2 = await fx.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: 3 }] });
      expect((await fx.place(paid2.orderId)).status).toBe(200);
      const r = await h.api('POST', '/shipments', {
        token: c.token,
        json: { fulfillment: 'pickup_lak', inventoryItemIds: [i1.id, i2.id], accessories: [{ accessoryId: fire, quantity: 5 }, { accessoryId: water, quantity: 4 }, { accessoryId: a.id, quantity: 2 }] },
      });
      expect(r.status).toBe(201);
      const row = await rowOf(r.body.shipmentId);
      expect(row.items).toHaveLength(2);
      expect(row.vaultAccessoryLines.map((l) => l.quantity).sort()).toEqual([2, 4, 5]);
      const allocs = await h.prisma.shipmentVaultAccessoryAllocation.findMany({ where: { shipmentLine: { shipmentRequestId: row.id } } });
      expect(allocs.reduce((s, x) => s + x.quantity, 0)).toBe(11);
      expect(await custody(paid.orderId)).toBe(12 - 9); // 8+4 en el paquete, 5+4 retiradas
      expect(await custody(paid2.orderId)).toBe(1);
      // un segundo retiro de lo que ya no está ⇒ 409 y cero escrituras
      const n0 = await h.prisma.shipmentRequest.count({ where: { userId: c.user.id } });
      const over = await h.api('POST', '/shipments', { token: c.token, json: { fulfillment: 'pickup_lak', accessories: [{ accessoryId: a.id, quantity: 2 }] } });
      expect(code(over)).toBe('409:ACCESSORY_CUSTODY_INSUFFICIENT');
      expect(await h.prisma.shipmentRequest.count({ where: { userId: c.user.id } })).toBe(n0);
      expect(await custody(paid2.orderId)).toBe(1);
      // `quote` informa lo que no alcanza, sin escribir
      const q = await h.api('POST', '/shipments/quote', { token: c.token, json: { fulfillment: 'pickup_lak', accessories: [{ accessoryId: a.id, quantity: 2 }] } });
      expect(q.body.ineligibleAccessories).toEqual([{ accessoryId: a.id, requested: 2, available: 1 }]);
    });

    it(`carrera por la ÚLTIMA unidad entre dos retiros de Lak ⇒ exactamente un ganador (N=${N})`, async () => {
      const outs: string[] = [];
      for (let i = 0; i < N; i++) {
        const w = await world({ cards: 0, units: 1 });
        const body = { accessories: [{ accessoryId: w.a.id, quantity: 1 }], inventoryItemIds: [] };
        const [x, y] = await Promise.all([pickup(w, body), pickup(w, body)]);
        const ok = [x, y].filter((r) => r.status === 201).length;
        const lost = [x, y].filter((r) => code(r) === '409:ACCESSORY_CUSTODY_INSUFFICIENT').length;
        const lines = await h.prisma.shipmentVaultAccessoryLine.count({ where: { shipmentRequest: { userId: w.c.user.id } } });
        outs.push(`ok=${ok} lost=${lost} lines=${lines} cust=${await custody(w.paid!.orderId)}`);
      }
      const k = outs.filter((o) => o === 'ok=1 lost=1 lines=1 cust=0').length;
      // eslint-disable-next-line no-console
      console.log(`[BLK-3 carrera última unidad] ${k}/${N} · N=${N}`);
      // eslint-disable-next-line no-console
      if (k !== N) console.log(`[BLK-3 fallos] ${JSON.stringify(outs.filter((o) => o !== 'ok=1 lost=1 lines=1 cust=0'))}`);
      expect(k).toBe(N);
      // Presupuesto de tiempo proporcional a N (≈0.25 s por carrera sin carga; bajo carga N=100 pasaba de los 30 s globales y moría por
      // tiempo, no por la carrera). La aserción `k === N` no cambia.
    }, Math.max(30_000, N * 1_500));
  });

  // ================================================================ BLK-4 / BLK-10 correos
  describe('BLK-4/10 correos: «Cómo recoger» y «listo para recoger», uno por retiro, con la cita por WhatsApp', () => {
    it('«Cómo recoger» al crear (folio ENV-, dirección, botón, «se agenda por WhatsApp»); «listo» al preparar; cada uno 1 vez aunque se reintente o corra el job', async () => {
      const w = await world({ cards: 1, units: 2 });
      const r = await pickup(w);
      expect(r.status).toBe(201);
      const row = await rowOf(r.body.shipmentId);
      const how = mailsOf(/Agenda tu cita/);
      expect(how).toHaveLength(1);
      expect(how[0].subject).toContain(row.folio);
      expect(how[0].subject).toMatch(/Agenda tu cita/);
      for (const body of [how[0].text, how[0].html]) {
        expect(body).toContain(row.folio);
        expect(body).toContain('Pico de Verapaz 435');
        expect(body).toMatch(/se agenda por WhatsApp/);
        expect(body).toMatch(/Sin cita no podemos entregarte/);
      }
      expect(how[0].text).toContain('AGENDAR CITA POR WHATSAPP');
      expect(how[0].text).toContain(`https://wa.me/${WORK_WA}?text=`);
      expect(decodeURIComponent(how[0].text)).toContain(row.folio);
      // reintentos: a mano y por el job ⇒ sigue 1
      expect(await pickupSvc().sendHowToForShipment(row.id)).toBe('skipped');
      await pickupSvc().run();
      expect(mailsOf(/Agenda tu cita/)).toHaveLength(1);
      // preparar ⇒ «listo para recoger»
      mail.reset();
      await prepareAll(row.id);
      const ready = mailsOf(/listo para recoger/);
      expect(ready).toHaveLength(1);
      expect(ready[0].text).toMatch(/se agenda por WhatsApp/);
      expect(ready[0].text).toContain('AGENDAR CITA POR WHATSAPP');
      await pickupSvc().sendReadyForShipment(row.id);
      await pickupSvc().run();
      await pickupSvc().run();
      expect(mailsOf(/listo para recoger/)).toHaveLength(1);
    });

    it('un fallo del correo no deshace el retiro y el reintento (job) lo manda UNA vez', async () => {
      const w = await world({ cards: 1, units: 0 });
      mail.failNext = 1;
      const r = await pickup(w);
      expect(r.status).toBe(201);
      expect(mail.sent).toHaveLength(0);
      expect((await rowOf(r.body.shipmentId)).status).toBe('picking');
      expect(await pickupSvc().sendHowToForShipment(r.body.shipmentId)).toBe('sent');
      expect(await pickupSvc().sendHowToForShipment(r.body.shipmentId)).toBe('skipped');
      expect(mail.sent.filter((m) => m.to === w.c.user.email)).toHaveLength(1);
    });

    it('BLK-10: es y en — «cómo recoger», «listo», recordatorios de 7, 14 y 30 días dicen que la cita se agenda por WhatsApp y traen el botón', () => {
      const url = pickupWhatsappUrl('ENV-000001');
      for (const kind of ['how', 'ready', 'remind', 'overdue'] as const) {
        for (const locale of ['es', 'en'] as const) {
          for (const days of kind === 'remind' ? [7, 14] : kind === 'overdue' ? [30] : [undefined]) {
            const m = vaultPickupTemplate({ folio: 'ENV-000001', address: LAK_PICKUP.address, whatsappUrl: url, kind, days }, locale);
            const re = locale === 'es' ? /se agenda por WhatsApp/ : /scheduled through WhatsApp/;
            expect(m.text).toMatch(re);
            expect(m.html).toMatch(re);
            expect(m.text).toContain(locale === 'es' ? 'AGENDAR CITA POR WHATSAPP' : 'SCHEDULE VIA WHATSAPP');
            expect(m.html).toContain(`https://wa.me/${WORK_WA}?text=`);
            expect(m.text).toMatch(locale === 'es' ? /Sin cita no podemos entregarte/ : /Without an appointment/);
            expect(m.text).toMatch(locale === 'es' ? /no tiene costo/ : /free of charge/);
            if (days) expect(m.text).toContain(`${days} ${locale === 'es' ? 'días' : 'days'}`);
          }
        }
      }
      // 30 días: dice que sigue apartado y que NO se cancela solo
      expect(vaultPickupTemplate({ folio: 'ENV-1', address: 'x', whatsappUrl: url, kind: 'overdue', days: 30 }, 'es').text).toMatch(/Sigue apartado para ti y no lo cancelamos/);
    });

    it('BLK-8: el WhatsApp es el de trabajo 55 6489 3921; ningún número personal en las constantes ni en los enlaces', () => {
      expect(LAK_PICKUP.whatsappIntl.replace(/\D/g, '')).toBe(WORK_WA);
      expect(pickupWhatsappUrl('ENV-1')).toContain(`wa.me/${WORK_WA}`);
    });
  });

  // ================================================================ BLK-5 / BLK-11 cola, recordatorios y 30 días
  describe('BLK-5/11 cola de armado, recordatorios 7/14 y 30 días sin recoger', () => {
    it('M4 muestra «Recoger en persona» (fulfillment=pickup_lak, pickupLak) y el filtro ?fulfillment=pickup_lak lo incluye; el envío por paquetería sigue `ship`', async () => {
      const w = await world({ cards: 1, units: 1 });
      const r = await pickup(w, { accessories: [{ accessoryId: w.a.id, quantity: 1 }] });
      const addr = await fx.address(w.c.user.id);
      const w2 = await world({ cards: 1, units: 0 });
      const shipped = await h.api('POST', '/shipments', { token: w2.c.token, json: { inventoryItemIds: [w2.pieces[0].id], addressId: (await fx.address(w2.c.user.id)).id } });
      expect(addr.id).toBeTruthy();
      expect(shipped.status).toBe(201);
      const list = await h.api('GET', '/admin/shipments/picking-list', { token: fx.vp.opToken });
      const card = list.body.data.find((o: any) => o.shipmentId === r.body.shipmentId);
      expect(card).toMatchObject({ kind: 'vault_withdrawal', fulfillment: 'pickup_lak', pickupLak: true, pickupOverdue: false });
      const only = await h.api('GET', '/admin/shipments/picking-list?fulfillment=pickup_lak', { token: fx.vp.opToken });
      expect(only.body.data.map((o: any) => o.shipmentId)).toContain(r.body.shipmentId);
      expect(only.body.data.every((o: any) => o.fulfillment === 'pickup_lak')).toBe(true);
      const detail = await h.api('GET', `/admin/shipments/${r.body.shipmentId}`, { token: fx.vp.opToken });
      expect(detail.body).toMatchObject({ fulfillment: 'pickup_lak', pickupOverdue: false, shippingFeeCents: 0 });
      const adminList = await h.api('GET', '/admin/shipments?pageSize=100', { token: fx.vp.opToken });
      expect(adminList.body.data.find((s: any) => s.id === r.body.shipmentId)).toMatchObject({ fulfillment: 'pickup_lak' });
    });

    it('avisos a los 7 y a los 14 días, UNA vez cada uno aunque el job corra varias veces; a los 30: aviso + pickupOverdue; el retiro sigue `picking` y apartado (0 cancelaciones)', async () => {
      const w = await world({ cards: 1, units: 3 });
      const r = await pickup(w, { accessories: [{ accessoryId: w.a.id, quantity: 3 }] });
      const id = r.body.shipmentId as string;
      const bandeja = () => mail.sent.filter((m) => m.to === w.c.user.email && /lleva \d+ días/.test(m.text));
      mail.reset();
      await ageDays(id, 3);
      await pickupSvc().run();
      expect(bandeja()).toHaveLength(0);
      await ageDays(id, 8);
      await pickupSvc().run();
      await pickupSvc().run();
      expect(bandeja()).toHaveLength(1);
      expect(bandeja()[0].text).toContain('lleva 7 días');
      expect(bandeja()[0].text).toMatch(/se agenda por WhatsApp/);
      await ageDays(id, 15);
      await pickupSvc().run();
      await pickupSvc().run();
      expect(bandeja()).toHaveLength(2);
      expect(bandeja()[1].text).toContain('lleva 14 días');
      expect(await h.prisma.orderNotice.count({ where: { orderId: id, kind: 'vpickup_overdue' } })).toBe(0);
      expect((await h.api('GET', `/admin/shipments/${id}`, { token: fx.vp.opToken })).body.pickupOverdue).toBe(false);
      // 31 días simulados: aviso + marca; el job corre varias veces y OTROS barridos también
      await ageDays(id, 31);
      for (let i = 0; i < 3; i++) await pickupSvc().run();
      await h.app.get(OrderReservationSweepJobService).run();
      const overdueMail = mail.sent.filter((m) => m.to === w.c.user.email && /sigue apartado/.test(m.text));
      expect(overdueMail).toHaveLength(1);
      expect(overdueMail[0].text).toMatch(/se agenda por WhatsApp/);
      expect(overdueMail[0].text).toContain('AGENDAR CITA POR WHATSAPP');
      expect(await h.prisma.orderNotice.count({ where: { orderId: id, kind: 'vpickup_overdue' } })).toBe(1);
      const notices = await h.prisma.orderNotice.findMany({ where: { orderId: id, kind: 'vpickup_reminder' }, orderBy: { ref: 'asc' } });
      expect(notices.map((n) => n.ref)).toEqual(['14', '30', '7']);
      const list = await h.api('GET', '/admin/shipments/picking-list', { token: fx.vp.opToken });
      expect(list.body.data.find((o: any) => o.shipmentId === id)).toMatchObject({ pickupLak: true, pickupOverdue: true });
      expect((await h.api('GET', `/admin/shipments/${id}`, { token: fx.vp.opToken })).body.pickupOverdue).toBe(true);
      // BLK-11: sigue picking con sus unidades apartadas; 0 cancelaciones
      const row = await rowOf(id);
      expect(row.status).toBe('picking');
      expect(row.cancelReason).toBeNull();
      expect(await h.prisma.shipmentVaultAccessoryAllocation.count({ where: { shipmentLine: { shipmentRequestId: id }, returnedAt: { not: null } } })).toBe(0);
      expect(await custody(w.paid!.orderId)).toBe(0);
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: w.pieces[0].id } })).status).toBe('in_custody');
      expect(await h.prisma.shipmentRequest.count({ where: { userId: w.c.user.id, status: 'cancelado' } })).toBe(0);
      // el resumen diario cuenta el retiro por recoger y vencido
      const sum = await pickupSvc().dailySummary();
      expect(sum.toPickUp).toBeGreaterThanOrEqual(1);
      expect(sum.overdue).toBeGreaterThanOrEqual(1);
    });

    it('con el job caído y 10 días de retraso sale SOLO el aviso vigente (14 si pasó), sin ráfaga de correos', async () => {
      const w = await world({ cards: 1, units: 0 });
      const r = await pickup(w);
      mail.reset();
      await ageDays(r.body.shipmentId, 16);
      await pickupSvc().run();
      const m = mail.sent.filter((x) => x.to === w.c.user.email);
      expect(m).toHaveLength(1);
      expect(m[0].text).toContain('lleva 14 días');
    });
  });

  // ================================================================ BLK-6 / BLK-7
  describe('BLK-6/7 entrega en persona y comprobante', () => {
    it('«Entregado en persona»: entregado, sella quién/cuándo, UN correo-comprobante con cartas y accesorios, 0 AG-25, 2 pulsaciones concurrentes ⇒ 1 entrega', async () => {
      const w = await world({ cards: 2, units: 3 });
      const r = await pickup(w, { accessories: [{ accessoryId: w.a.id, quantity: 3 }] });
      const id = r.body.shipmentId as string;
      // sin preparar no se entrega
      expect(code(await deliver(id))).toBe('409:SHIPMENT_NOT_PREPARED');
      await prepareAll(id);
      mail.reset();
      const rs = await Promise.all([deliver(id), deliver(id)]);
      expect(rs.map((x) => x.status)).toEqual([200, 200]);
      const row = await rowOf(id);
      expect(row).toMatchObject({ status: 'entregado', labelSource: 'in_person', trackingNumber: null, deliveredByUserId: db.operatorId });
      expect(row.pickupDeliveredAt).not.toBeNull();
      expect(row.deliveredAt).not.toBeNull();
      expect(row.pickupDeliveredAt!.getTime()).toBe(row.deliveredAt!.getTime());
      for (const p of w.pieces) expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('withdrawn');
      expect(await h.prisma.inventoryMovement.count({ where: { itemId: { in: w.pieces.map((p) => p.id) }, toStatus: 'withdrawn' } })).toBe(2);
      // UN correo-comprobante (y ningún AV-20 «Tu pedido fue entregado»)
      const to = mail.sent.filter((m) => m.to === w.c.user.email);
      expect(to).toHaveLength(1);
      expect(to[0].subject).toContain('Entrega registrada');
      expect(to[0].subject).toContain(row.folio);
      for (const p of w.pieces) expect(to[0].text).toContain(p.folio);
      expect(to[0].text).toMatch(/CARTAS ENTREGADAS/);
      expect(to[0].text).toMatch(/× 3/);
      expect(to[0].text).toMatch(/hora de CDMX/);
      expect(to[0].text).not.toMatch(/FALTANTES/);
      expect(await h.prisma.spendAlert.count({ where: { kind: 'in_person_with_fee', shipmentRequestId: id } })).toBe(0);
      expect(await h.prisma.auditLog.count({ where: { action: 'shipment.delivered_in_person', entityId: id } })).toBe(1);
      // BLK-4.4: ya entregado ⇒ 200 sin efectos
      mail.reset();
      expect((await deliver(id)).status).toBe(200);
      expect(mail.sent).toHaveLength(0);
      expect(await h.prisma.auditLog.count({ where: { action: 'shipment.delivered_in_person', entityId: id } })).toBe(1);
      // la cuenta del cliente: el comprobante y ya sin botón de cita
      const mine = await h.api('GET', `/shipments/${id}`, { token: w.c.token });
      expect(mine.status).toBe(200);
      expect(mine.body).toMatchObject({ status: 'entregado', fulfillment: 'pickup_lak', shippingFeeCents: 0 });
      expect(mine.body.pickup).toBeUndefined();
      expect(mine.body.pickupDeliveredAt).toBeTruthy();
      expect(mine.body.items).toHaveLength(2);
      expect(mine.body.vaultAccessoryLines.length).toBeGreaterThan(0);
    });

    it('pantalla del cliente mientras está por recoger: `pickup:{address, whatsappUrl}` con la dirección de Lak y el folio; en la lista también', async () => {
      const w = await world({ cards: 1, units: 0 });
      const r = await pickup(w);
      const row = await rowOf(r.body.shipmentId);
      const mine = await h.api('GET', `/shipments/${row.id}`, { token: w.c.token });
      expect(mine.body.fulfillment).toBe('pickup_lak');
      expect(mine.body.pickup).toEqual({ address: LAK_PICKUP.address, whatsappUrl: pickupWhatsappUrl(row.folio) });
      expect(mine.body.pickup.whatsappUrl).toContain(`wa.me/${WORK_WA}`);
      expect(mine.body.addressSnapshot).toEqual({ pickup: 'lak' });
      const list = await h.api('GET', '/shipments', { token: w.c.token });
      expect(list.body.data.find((s: any) => s.id === row.id).pickup.whatsappUrl).toContain(`wa.me/${WORK_WA}`);
      // el retiro por paquetería no lleva `pickup`
      const other = await world({ cards: 1, units: 0 });
      const ship = await h.api('POST', '/shipments', { token: other.c.token, json: { inventoryItemIds: [other.pieces[0].id], addressId: (await fx.address(other.c.user.id)).id } });
      const m2 = await h.api('GET', `/shipments/${ship.body.shipmentId}`, { token: other.c.token });
      expect(m2.body.fulfillment).toBe('ship');
      expect(m2.body.pickup).toBeUndefined();
      // y otro cliente no lo ve
      expect((await h.api('GET', `/shipments/${row.id}`, { token: other.c.token })).status).toBe(404);
    });

    it('BLK-7: faltante de accesorio en un retiro de Lak ⇒ oferta `offered` (NO reembolso automático) y no bloquea la entrega; el comprobante NO lo lista (BLK-12); `refund-missing` sigue siendo del super_admin', async () => {
      const w = await world({ cards: 1, units: 3 });
      const r = await pickup(w, { accessories: [{ accessoryId: w.a.id, quantity: 3 }] });
      const id = r.body.shipmentId as string;
      const row0 = await rowOf(id);
      for (const l of row0.items) await markCard(id, l.id);
      const line = row0.vaultAccessoryLines[0];
      expect((await mark(id, line.id, { prepStatus: 'missing', missingQty: 1, missingReason: 'damaged' })).status).toBe(200);
      expect((await db.prepare(id, 0)).status).toBe(200);
      const l = await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: line.id } });
      expect(l).toMatchObject({ missingQty: 1, refundState: 'offered' });
      expect(await h.prisma.paymentRefund.count({ where: { shipmentRequestId: id } })).toBe(0);
      mail.reset();
      expect((await deliver(id)).status).toBe(200);
      expect((await rowOf(id)).status).toBe('entregado');
      const rc = mail.sent.filter((m) => m.to === w.c.user.email);
      expect(rc).toHaveLength(1);
      // BLK-12: lista SOLO lo entregado (3 − 1 = 2); un faltante abierto no aparece: ni «faltante», ni «× 1», ni la oferta.
      expect(rc[0].text).toMatch(/× 2/);
      expect(rc[0].text).not.toMatch(/FALTANTE|MISSING|× 1\b|Reembols|Refund/i);
      expect(rc[0].text).not.toContain(String(l.offerCents));
      expect(await h.prisma.paymentRefund.count({ where: { shipmentRequestId: id } })).toBe(0); // sigue siendo una OFERTA
      expect(code(await h.api('POST', `/admin/shipments/${id}/vault-accessory-lines/${line.id}/refund-missing`, { token: fx.vp.opToken, json: { expectedRefundCents: 1 } }))).toBe('403:MONEY_OUT_FORBIDDEN');
    });

    it('BLK-12: con el reembolso del faltante `succeeded` el comprobante dice «Reembolsada · MX$X» sin razón', async () => {
      const w = await world({ cards: 1, units: 3 });
      const r = await pickup(w, { accessories: [{ accessoryId: w.a.id, quantity: 3 }] });
      const id = r.body.shipmentId as string;
      const row0 = await rowOf(id);
      for (const l of row0.items) await markCard(id, l.id);
      const line = row0.vaultAccessoryLines[0];
      expect((await mark(id, line.id, { prepStatus: 'missing', missingQty: 1, missingReason: 'damaged' })).status).toBe(200);
      expect((await db.prepare(id, 0)).status).toBe(200);
      const order = await h.prisma.order.findUniqueOrThrow({ where: { id: w.paid!.orderId } });
      const cents = itemMissingRefundComponents(order, 8900).amountCents;
      expect((await h.api('POST', `/admin/shipments/${id}/vault-accessory-lines/${line.id}/refund-missing`, { token: fx.acc.adminToken, json: { expectedRefundCents: cents } })).status).toBe(201);
      const rows = await h.prisma.paymentRefund.findMany({ where: { orderId: w.paid!.orderId } });
      expect(rows.length).toBeGreaterThan(0);
      for (const x of rows) await h.prisma.paymentRefund.update({ where: { id: x.id }, data: { status: 'succeeded', stripeRefundId: `re_${RUN}_${x.id}`, submittedAt: new Date(), succeededAt: new Date() } });
      mail.reset();
      expect((await deliver(id)).status).toBe(200);
      const rc = mail.sent.filter((m) => m.to === w.c.user.email);
      expect(rc).toHaveLength(1);
      expect(rc[0].text).toMatch(/Reembolsada · MX\$/);
      expect(rc[0].text).toContain(`MX$${(cents / 100).toFixed(2)}`);
      expect(rc[0].text).not.toMatch(/damaged|dañ|motivo|razón/i);
      expect(rc[0].text).toMatch(/× 2/);
    });

    it('la plantilla del comprobante es pura: solo lo entregado y los reembolsos `succeeded`, en es y en', () => {
      const p = { folio: 'ENV-000002', deliveredAt: new Date('2026-12-14T18:30:00Z'), cards: [{ name: 'Charizard', folio: 'TCG-1' }], accessories: [{ name: 'Fundas', quantity: 2 }], refunded: [{ name: 'Fundas', amountCents: 8900 }] };
      const es = vaultDeliveredTemplate(p, 'es');
      expect(es.text).toContain('Charizard (TCG-1)');
      expect(es.text).toContain('Fundas × 2');
      expect(es.text).toContain('Reembolsada · MX$89.00');
      expect(es.text).not.toMatch(/FALTANTE/);
      expect(es.text).toMatch(/12:30/); // 18:30Z = 12:30 CDMX
      expect(vaultDeliveredTemplate(p, 'en').text).toContain('CARDS HANDED OVER');
      expect(vaultDeliveredTemplate({ ...p, refunded: [] }, 'es').text).not.toMatch(/Reembols/);
    });
  });

  // ================================================================ BLK-8 migración
  describe('BLK-8 migración aditiva', () => {
    it('3 columnas nuevas + CHECK; el enum es el reutilizado; las filas viejas quedan `ship` con los sellos en NULL', async () => {
      const cols = await h.prisma.$queryRaw<{ column_name: string; data_type: string; udt_name: string; is_nullable: string; column_default: string | null }[]>`
        SELECT column_name, data_type, udt_name, is_nullable, column_default FROM information_schema.columns
         WHERE table_name = 'ShipmentRequest' AND column_name IN ('fulfillment','pickupDeliveredAt','deliveredByUserId') ORDER BY column_name`;
      expect(cols.map((c) => c.column_name)).toEqual(['deliveredByUserId', 'fulfillment', 'pickupDeliveredAt']);
      expect(cols.find((c) => c.column_name === 'fulfillment')).toMatchObject({ udt_name: 'OrderFulfillment', is_nullable: 'NO' });
      expect(cols.find((c) => c.column_name === 'fulfillment')!.column_default).toContain("'ship'");
      expect(cols.filter((c) => c.column_name !== 'fulfillment').every((c) => c.is_nullable === 'YES')).toBe(true);
      const chk = await h.prisma.$queryRaw<{ def: string }[]>`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'ShipmentRequest_pickup_lak_chk'`;
      expect(chk).toHaveLength(1);
      expect(chk[0].def).toMatch(/trackingNumber.*IS NULL/);
      const dirty = await h.prisma.shipmentRequest.count({ where: { fulfillment: 'ship', OR: [{ pickupDeliveredAt: { not: null } }, { deliveredByUserId: { not: null } }] } });
      expect(dirty).toBe(0);
      // las filas que ya existían (el seed y las de otras suites) son `ship`; el único `pickup_lak` son los de ESTA suite
      const others = await h.prisma.shipmentRequest.count({ where: { fulfillment: 'pickup_lak', userId: { notIn: [] }, orderId: { not: null } } });
      expect(others).toBe(0);
    });
  });

  // ================================================================ BLK-9 cancelar
  describe('BLK-9 cancelar un retiro de Lak', () => {
    it('devuelve a custodia SOLO lo no faltante ni reembolsado (VAC-1); el cancelado no se vuelve a cancelar ni devuelve dos veces; sin Stripe', async () => {
      const w = await world({ cards: 1, units: 3 });
      const r = await pickup(w, { accessories: [{ accessoryId: w.a.id, quantity: 3 }] });
      const id = r.body.shipmentId as string;
      expect(await custody(w.paid!.orderId)).toBe(0);
      const row0 = await rowOf(id);
      expect((await mark(id, row0.vaultAccessoryLines[0].id, { prepStatus: 'missing', missingQty: 1, missingReason: 'damaged' })).status).toBe(200);
      const cancels = jest.spyOn(h.stripe, 'cancelPaymentIntent');
      try {
        const c1 = await db.status(id, 'cancelado');
        expect(c1.status).toBe(200);
        expect(cancels).not.toHaveBeenCalled(); // no hay PaymentIntent que cancelar
      } finally {
        cancels.mockRestore();
      }
      expect((await rowOf(id)).status).toBe('cancelado');
      expect(await custody(w.paid!.orderId)).toBe(2); // 3 − 1 faltante
      expect(await h.prisma.paymentRefund.count({ where: { shipmentRequestId: id } })).toBe(0);
      // la pieza nunca salió de custodia; y puede pedirse otro retiro
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: w.pieces[0].id } })).status).toBe('in_custody');
      expect(code(await db.status(id, 'cancelado'))).toBe('409:CONFLICT');
      expect(await custody(w.paid!.orderId)).toBe(2);
      const again = await pickup(w, { accessories: [{ accessoryId: w.a.id, quantity: 2 }] });
      expect(again.status).toBe(201);
    });

    describe('BLK-13..15 rutas de cancelación', () => {
      const cancelMine = (id: string, token: string) => h.api('POST', `/shipments/${id}/cancel`, { token, json: {} });
      const cancelStaff = (id: string, token = fx.vp.opToken) => h.api('POST', `/admin/shipments/${id}/cancel-pickup`, { token, json: {} });
      const mk = async (units = 3) => {
        const w = await world({ cards: 1, units });
        const r = await pickup(w, units > 0 ? { accessories: [{ accessoryId: w.a.id, quantity: units }] } : {});
        return { w, id: r.body.shipmentId as string };
      };

      it('BLK-13/14: el dueño cancela en `picking`: 200, custodia de vuelta, 0 dinero/paquetería, UN correo «Retiro cancelado»; la repetición y la carrera cliente+staff ⇒ 1 efecto', async () => {
        const { w, id } = await mk();
        expect(await custody(w.paid!.orderId)).toBe(0);
        const cancels = jest.spyOn(h.stripe, 'cancelPaymentIntent');
        mail.reset();
        try {
          const [a, b] = await Promise.all([cancelMine(id, w.c.token), cancelMine(id, w.c.token)]);
          expect([a.status, b.status]).toEqual([200, 200]);
          expect(a.body).toEqual({ id, status: 'cancelado' });
          expect(code(await cancelMine(id, w.c.token))).toBe('200:');
          expect(code(await cancelStaff(id))).toBe('200:'); // ya cancelado ⇒ idempotente también para el staff
          expect(cancels).not.toHaveBeenCalled();
        } finally {
          cancels.mockRestore();
        }
        expect((await rowOf(id)).status).toBe('cancelado');
        expect(await custody(w.paid!.orderId)).toBe(3); // ni se duplica ni se pierde
        expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: w.pieces[0].id } })).status).toBe('in_custody');
        expect(await h.prisma.paymentRefund.count({ where: { shipmentRequestId: id } })).toBe(0);
        const rc = mail.sent.filter((m) => m.to === w.c.user.email && /Retiro cancelado/.test(m.subject));
        expect(rc).toHaveLength(1);
        expect(rc[0].text).not.toMatch(/reembols/i);
      });

      it('BLK-13b: en `solicitado` el staff TAMBIÉN cancela (200, custodia de vuelta, UNA auditoría aunque se repita) y el dueño igual; el staff cancela en `picking` y vuelve a custodia solo lo no faltante', async () => {
        const a = await mk();
        await h.prisma.shipmentRequest.update({ where: { id: a.id }, data: { status: 'solicitado', pickingAt: null } });
        expect(code(await cancelStaff(a.id))).toBe('200:');
        expect((await rowOf(a.id)).status).toBe('cancelado');
        expect(await custody(a.w.paid!.orderId)).toBe(3);
        expect(code(await cancelStaff(a.id))).toBe('200:'); // repetición ⇒ idempotente
        expect(code(await cancelMine(a.id, a.w.c.token))).toBe('200:');
        expect(await custody(a.w.paid!.orderId)).toBe(3);
        expect(await h.prisma.auditLog.count({ where: { action: 'shipment.cancel_pickup', entityId: a.id } })).toBe(1);
        const s2 = await mk();
        await h.prisma.shipmentRequest.update({ where: { id: s2.id }, data: { status: 'solicitado', pickingAt: null } });
        expect(code(await cancelMine(s2.id, s2.w.c.token))).toBe('200:');
        expect(code(await cancelStaff(s2.id))).toBe('200:'); // ya cancelado por el dueño ⇒ el staff no audita nada
        expect(await h.prisma.auditLog.count({ where: { action: 'shipment.cancel_pickup', entityId: s2.id } })).toBe(0);
        const b = await mk();
        const row0 = await rowOf(b.id);
        expect((await mark(b.id, row0.vaultAccessoryLines[0].id, { prepStatus: 'missing', missingQty: 1, missingReason: 'damaged' })).status).toBe(200);
        mail.reset();
        expect(code(await cancelStaff(b.id))).toBe('200:');
        expect((await rowOf(b.id)).status).toBe('cancelado');
        expect(await custody(b.w.paid!.orderId)).toBe(2); // 3 − 1 faltante
        expect(mail.sent.filter((m) => m.to === b.w.c.user.email && /Retiro cancelado/.test(m.subject))).toHaveLength(1);
      });

      it('BLK-15: ajeno ⇒ 404 SHIPMENT_NOT_FOUND (igual que inexistente, sin efecto); paquetería ⇒ 409; guia|enviado|entregado ⇒ 409; sin sesión ⇒ 401; cliente en la ruta de staff ⇒ 403', async () => {
        const { w, id } = await mk();
        const other = await fx.customer('x');
        expect(code(await cancelMine(id, other.token))).toBe('404:SHIPMENT_NOT_FOUND');
        expect(code(await cancelMine('00000000-0000-4000-8000-000000000000', w.c.token))).toBe('404:SHIPMENT_NOT_FOUND');
        expect((await rowOf(id)).status).not.toBe('cancelado');
        expect(await custody(w.paid!.orderId)).toBe(0);
        expect(code(await h.api('POST', `/shipments/${id}/cancel`, { json: {} }))).toBe('401:UNAUTHENTICATED');
        expect(code(await cancelStaff(id, w.c.token))).toMatch(/^403:/);
        expect(code(await cancelStaff('00000000-0000-4000-8000-000000000000'))).toBe('404:SHIPMENT_NOT_FOUND');
        // estados sin cancelación
        for (const st of ['guia', 'enviado', 'entregado'] as const) {
          await h.prisma.shipmentRequest.update({ where: { id }, data: { status: st } });
          expect(code(await cancelMine(id, w.c.token))).toBe('409:SHIPMENT_NOT_CANCELABLE');
          expect(code(await cancelStaff(id))).toBe('409:SHIPMENT_NOT_CANCELABLE');
        }
      });
    });

    it('un retiro que se ENVÍA y está pagado NO se puede cancelar a mano (regresión de §M4-SHIP.9)', async () => {
      const w = await world({ cards: 1, units: 0 });
      const addr = await fx.address(w.c.user.id);
      const ship = await h.api('POST', '/shipments', { token: w.c.token, json: { inventoryItemIds: [w.pieces[0].id], addressId: addr.id } });
      await h.prisma.shipmentRequest.update({ where: { id: ship.body.shipmentId }, data: { status: 'picking', pickingAt: new Date() } });
      expect(code(await db.status(ship.body.shipmentId, 'cancelado'))).toBe('409:PAID_SHIPMENT_NOT_CANCELLABLE');
      // BLK-15: las rutas nuevas son solo de `pickup_lak`; la paquetería sigue sin cancelación manual
      expect(code(await h.api('POST', `/shipments/${ship.body.shipmentId}/cancel`, { token: w.c.token, json: {} }))).toBe('409:SHIPMENT_NOT_CANCELABLE');
      expect(code(await h.api('POST', `/admin/shipments/${ship.body.shipmentId}/cancel-pickup`, { token: fx.vp.opToken, json: {} }))).toBe('409:SHIPMENT_NOT_CANCELABLE');
    });
  });
});
