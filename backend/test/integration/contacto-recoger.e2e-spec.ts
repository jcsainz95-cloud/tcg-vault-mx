/**
 * contacto-recoger.e2e-spec.ts — §CONTACTO lote 1 (API_CONTRACT_CONTACTO.md §§2, 3, 5, 6): ningún pedido de invitado sin nombre,
 * apellido, celular y dirección, también al recoger en persona, y lo que se recoge NUNCA se vuelve enviable. CT-1..CT-7 y CT-9
 * contra la app REAL y Postgres real (proveedor de guías = doble). Datos propios e inventados de la corrida.
 */
import { E2EHarness, ApiResponse } from './helpers/e2e-app';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { BovedaAccDb } from './helpers/boveda-acc-db';
import { ShipPrepDb } from './helpers/ship-prep-db';
import { buyBody, createLabelWorld, dial, providerOn, purchaseOn, ready, restoreDials } from './helpers/label-db';
import { E2E_FOLIOS, E2E_USERS } from '../../prisma/e2e-fixtures';
import { FakeShippingProvider } from '../../src/modules/shipping-provider/fake-shipping-provider';
import { DiscountsService } from '../../src/modules/discounts/discounts.service';
import { SpeiJobsService } from '../../src/modules/payments/spei/spei-jobs.service';
import { SpeiService } from '../../src/modules/payments/spei/spei.service';

const RUN = `ct${Date.now().toString(36)}`;

/** Lo que manda el comprador (celular con lada y espacios a propósito: se guarda normalizado). */
const ADDRESS = {
  line1: 'Calle Inventada 100',
  line2: 'Int. 2',
  neighborhood: 'Colonia Ficticia',
  // Los canónicos del catálogo para este CP: así lo guardado es exactamente lo enviado.
  city: 'Cuauhtémoc',
  state: 'Ciudad de México',
  postalCode: '06600',
  country: 'MX',
  phone: '+52 55 1234 5678',
  recipientFirstName: 'Comprador',
  recipientLastName: `Ficticio ${'abcdefghij'[Date.now() % 10]}ona`,
  references: 'Puerta azul',
};
const NAME = `${ADDRESS.recipientFirstName} ${ADDRESS.recipientLastName}`;
const PHONE = '5512345678';

describe('E2E — §CONTACTO: recoger en persona con nombre, celular y dirección', () => {
  let h: E2EHarness;
  let db: ShipPrepDb;
  let fake: FakeShippingProvider;
  let fx: BovedaAccDb;
  let template: { cardId: string; locationId: string | null };
  const codeIds: string[] = [];
  let seq = 0;

  const email = (tag = 'g') => `contacto.${RUN}.${tag}.${++seq}@example.com`;
  const mkItem = async (): Promise<string> =>
    (
      await h.prisma.inventoryItem.create({
        data: { folio: `E2E-CT-${RUN}-${++seq}`, cardId: template.cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal', ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 70000, locationId: template.locationId },
      })
    ).id;
  const session = (body: Record<string, unknown>) => h.api('POST', '/checkout/guest/session', { json: { email: email(), acceptedTerms: true, locale: 'es', ...body } });
  const pickupBody = (ids: string[], extra: Record<string, unknown> = {}) => ({ inventoryItemIds: ids, fulfillment: 'pickup_lak', shippingAddress: ADDRESS, ...extra });
  const orderRow = (id: string) => h.prisma.order.findUniqueOrThrow({ where: { id } });
  const errorOf = (r: { status: number; body: any }) => ({ status: r.status, code: r.body?.error?.code });
  const pay = async (r: ApiResponse) => {
    const res = await h.sendStripeWebhook({ type: 'payment_intent.succeeded', data: { object: { id: r.body.stripe.paymentIntentId, amount: r.body.breakdown.totalCents, amount_received: r.body.breakdown.totalCents, currency: 'mxn' } } });
    expect(res.status).toBe(200);
  };
  /** Pedido para recoger pagado y su envío (en `picking`). */
  async function paidPickup(em = email()) {
    const itemId = await mkItem();
    const r = await session(pickupBody([itemId], { email: em }));
    expect(r.status).toBe(201);
    await pay(r);
    const shipment = await h.prisma.shipmentRequest.findFirstOrThrow({ where: { orderId: r.body.orderId } });
    return { orderId: r.body.orderId as string, orderNumber: r.body.orderNumber as string, shipmentId: shipment.id, shipment, itemId, email: em, checkoutToken: r.body.checkoutToken as string };
  }
  /** Lo deja como un pedido ANTERIOR a §CONTACTO: solo el marcador, sin nombre ni celular. */
  async function ageToLegacy(orderId: string) {
    await h.prisma.order.update({ where: { id: orderId }, data: { shippingAddressSnapshot: { pickup: 'lak' } } });
    await h.prisma.shipmentRequest.updateMany({ where: { orderId }, data: { addressSnapshot: { pickup: 'lak' } } });
  }
  const lastOrderNumber = async () => Number((await h.prisma.$queryRaw<{ last_value: bigint }[]>`SELECT last_value FROM order_number_seq`)[0].last_value);

  /** Todo lo que un checkout podría haber tocado: idéntico tras un rechazo. */
  async function footprint(itemIds: string[]) {
    return {
      orders: await h.prisma.order.count({ where: { guestEmail: { contains: RUN } } }),
      pieces: await h.prisma.inventoryItem.findMany({ where: { id: { in: itemIds } }, orderBy: { id: 'asc' }, select: { status: true, reservedByOrderId: true, reservedUntil: true } }),
      intents: h.stripe.createdIntents.length,
      cancels: h.stripe.canceledIntents.length,
      spei: h.stripe.speiCreateCalls.length,
      throttle: await h.prisma.discountCodeThrottle.count(),
      redemptions: await h.prisma.discountRedemption.count({ where: { codeId: { in: codeIds } } }),
      skydropx: fake.calls.length,
      orderSeq: await lastOrderNumber(),
    };
  }
  async function rejectedWithoutEffects(body: Record<string, unknown>, expected: { status: number; code: string; details?: unknown }, itemIds: string[]) {
    const before = await footprint(itemIds);
    const r = await session(body);
    expect({ ...errorOf(r), ...(expected.details !== undefined ? { details: r.body?.error?.details } : {}) }).toEqual(expected);
    expect(await footprint(itemIds)).toEqual(before);
    return r;
  }
  async function mkCode() {
    const admin = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } });
    const c = await h.app.get(DiscountsService).createCode({ code: `C${RUN}-${++seq}`, createdByUserId: admin.id, kind: 'percent', percentPct: 10 });
    codeIds.push(c.id);
    return c;
  }

  beforeAll(async () => {
    ({ h, db, fake } = await createLabelWorld(RUN));
    fx = new BovedaAccDb(h, RUN);
    await fx.init();
    template = (await h.prisma.inventoryItem.findUnique({ where: { folio: E2E_FOLIOS.listedCharizard }, select: { cardId: true, locationId: true } }))!;
    h.stripe.speiCapabilityValue = true;
    await h.app.get(SpeiJobsService).runProbe(new Date(Date.now() + 7 * 86_400_000));
    h.app.get(SpeiService).resetPublicMemo();
  });
  beforeEach(async () => {
    // El tope de transferencias pendientes es por IP (todo sale de 127.0.0.1): lo de la prueba anterior no cuenta.
    await h.prisma.order.updateMany({ where: { paymentMethod: 'spei', status: 'pending' }, data: { status: 'failed', failureReason: 'canceled', failedAt: new Date() } });
  });
  afterAll(async () => {
    if (!h) return;
    // Todo lo propio se entrega al limpiador del arnés (borra también los libros de guía, que son RESTRICT): una fila que quede
    // de un pedido `@example.com` rompe la siembra de las suites siguientes.
    const ids = (await h.prisma.order.findMany({ where: { guestEmail: { contains: RUN } }, select: { id: true } })).map((o) => o.id);
    db.orders.push(...ids);
    db.items.push(...(await h.prisma.inventoryItem.findMany({ where: { folio: { startsWith: `E2E-CT-${RUN}-` } }, select: { id: true } })).map((i) => i.id));
    await h.prisma.discountRedemption.deleteMany({ where: { codeId: { in: codeIds } } });
    await h.prisma.discountCodeThrottle.deleteMany({});
    await h.prisma.orderNotice.deleteMany({ where: { orderId: { in: ids } } });
    await h.prisma.orderAccessoryLine.deleteMany({ where: { orderId: { in: ids } } });
    await restoreDials(h);
    await db.cleanup();
    await fx.cleanup();
    await h.prisma.discountCode.deleteMany({ where: { id: { in: codeIds } } });
    await h.close();
  });

  // ───────────────────────────────────────────── CT-1 ─────────────────────────────────────────────

  describe('CT-1 — recoger con un dato mal o ausente: mismos códigos que a domicilio y CERO efectos', () => {
    const bad: [string, unknown, number, string, Record<string, unknown>?][] = [
      ['sin shippingAddress', undefined, 400, 'VALIDATION_ERROR', undefined],
      ['shippingAddress null', null, 400, 'VALIDATION_ERROR', undefined],
      ['shippingAddress texto', 'x', 400, 'VALIDATION_ERROR', undefined],
      ['shippingAddress arreglo vacío', [], 422, 'ADDRESS_NOT_MX', undefined],
      ['sin nombre', { ...ADDRESS, recipientFirstName: undefined }, 400, 'VALIDATION_ERROR', { field: 'recipientFirstName', reason: 'too_short' }],
      ['sin apellido', { ...ADDRESS, recipientLastName: undefined }, 400, 'VALIDATION_ERROR', { field: 'recipientLastName', reason: 'too_short' }],
      ['nombre de un carácter', { ...ADDRESS, recipientFirstName: 'A' }, 400, 'VALIDATION_ERROR', { field: 'recipientFirstName', reason: 'too_short' }],
      ['nombre solo invisibles (U+3164 U+115F)', { ...ADDRESS, recipientFirstName: '\u3164\u115F' }, 400, 'VALIDATION_ERROR', { field: 'recipientFirstName', reason: 'too_short' }],
      ['apellido solo invisibles (U+200B)', { ...ADDRESS, recipientLastName: '\u200B\u200B' }, 400, 'VALIDATION_ERROR', { field: 'recipientLastName', reason: 'too_short' }],
      ['nombre HTML', { ...ADDRESS, recipientFirstName: '<b>x</b>' }, 400, 'VALIDATION_ERROR', { field: 'recipientFirstName', reason: 'bad_chars' }],
      ['sin calle', { ...ADDRESS, line1: undefined }, 400, 'VALIDATION_ERROR', undefined],
      ['calle vacía', { ...ADDRESS, line1: '' }, 400, 'VALIDATION_ERROR', undefined],
      ['sin colonia', { ...ADDRESS, neighborhood: undefined }, 400, 'VALIDATION_ERROR', undefined],
      ['sin ciudad', { ...ADDRESS, city: ' ' }, 400, 'VALIDATION_ERROR', undefined],
      ['sin estado', { ...ADDRESS, state: undefined }, 400, 'VALIDATION_ERROR', undefined],
      ['CP mal', { ...ADDRESS, postalCode: '1' }, 400, 'VALIDATION_ERROR', undefined],
      ['sin celular', { ...ADDRESS, phone: undefined }, 422, 'PHONE_INVALID', { field: 'phone' }],
      ['celular de ceros', { ...ADDRESS, phone: '0000000000' }, 422, 'PHONE_INVALID', { field: 'phone' }],
      ['celular 1234567890', { ...ADDRESS, phone: '1234567890' }, 422, 'PHONE_INVALID', { field: 'phone' }],
      ['celular arreglo', { ...ADDRESS, phone: [PHONE] }, 422, 'PHONE_INVALID', { field: 'phone' }],
      ['país US', { ...ADDRESS, country: 'US' }, 422, 'ADDRESS_NOT_MX', undefined],
    ];

    it.each(bad)('%s (tarjeta y SPEI)', async (_name, shippingAddress, status, code, details) => {
      const id = await mkItem();
      for (const paymentMethod of ['card', 'spei']) {
        await rejectedWithoutEffects(pickupBody([id], { shippingAddress, paymentMethod }), { status, code, ...(details ? { details } : {}) }, [id]);
      }
    });

    it('campos de más y `fulfillment` mezclado: se ignora lo que sobra (igual que a domicilio) y nada de ello se guarda', async () => {
      const r = await session(pickupBody([await mkItem()], { shippingAddress: { ...ADDRESS, sorpresa: 'x', pickup: 'otra' } }));
      expect(r.status).toBe(201);
      expect(JSON.stringify((await orderRow(r.body.orderId)).shippingAddressSnapshot)).not.toMatch(/sorpresa|otra/);
      const id = await mkItem();
      await rejectedWithoutEffects(pickupBody([id], { fulfillment: ['pickup_lak', 'ship'] }), { status: 400, code: 'VALIDATION_ERROR' }, [id]);
    });

    it('solo accesorios, deckPulls y con código de descuento: tampoco reservan ni cuentan intento', async () => {
      const a = await fx.acc.mkAccessory({ priceCents: 5000, stockQty: 5 });
      await fx.acc.setEnergy('fire', { stockQty: 30, unitCostCents: 200 });
      await fx.acc.setEnergy('water', { stockQty: 30, unitCostCents: 200 });
      const deck = await fx.acc.mkDeck({ cards: 2, energies: [{ rawName: 'Basic Fire Energy', quantity: 8 }, { rawName: 'Basic Water Energy', quantity: 4 }] });
      const ids = [await mkItem(), await mkItem()];
      const code = await mkCode();
      const noPhone = { ...ADDRESS, phone: undefined };
      const expected = { status: 422, code: 'PHONE_INVALID' };
      await rejectedWithoutEffects(pickupBody([], { accessoryLines: [{ accessoryId: a.id, quantity: 2 }], shippingAddress: noPhone }), expected, []);
      await rejectedWithoutEffects(pickupBody(ids, { deckPulls: [{ pullToken: fx.acc.token(deck, ids), withEnergyBundle: true }], shippingAddress: noPhone }), expected, ids);
      for (const discountCode of [code.code, `NOPE-${RUN}`]) await rejectedWithoutEffects(pickupBody([ids[0]], { discountCode, shippingAddress: noPhone }), expected, ids);
      expect(await fx.acc.stockOf(a.id)).toMatchObject({ stockQty: 5, reservedQty: 0 });
      // Con los datos completos, el mismo carrito de accesorios sí pasa (el carrito era válido).
      expect((await session(pickupBody([], { accessoryLines: [{ accessoryId: a.id, quantity: 2 }] }))).status).toBe(201);
    });

    it('`PICKUP_DISABLED` va antes que los datos que valida el servicio', async () => {
      await dial(h, 'lak_pickup_enabled', false);
      try {
        const id = await mkItem();
        await rejectedWithoutEffects(pickupBody([id], { shippingAddress: { ...ADDRESS, phone: undefined } }), { status: 409, code: 'PICKUP_DISABLED' }, [id]);
      } finally {
        await dial(h, 'lak_pickup_enabled', true);
      }
    });

    it('un quote previo no abre la puerta: `session` sigue exigiendo los datos', async () => {
      const id = await mkItem();
      const q = await h.api('POST', '/checkout/guest/quote', { json: { inventoryItemIds: [id], fulfillment: 'pickup_lak' } });
      expect(q.status).toBe(200);
      await rejectedWithoutEffects({ inventoryItemIds: [id], fulfillment: 'pickup_lak' }, { status: 400, code: 'VALIDATION_ERROR' }, [id]);
    });
  });

  // ───────────────────────────────────────────── CT-2 / CT-3 ─────────────────────────────────────────────

  it('CT-2 — recoger con datos válidos: envío 0, mismo total que el quote, 0 llamadas al proveedor, snapshot anidado y celular normalizado', async () => {
    await providerOn(h);
    await dial(h, 'ship_v3_enabled', 'on');
    try {
      const id = await mkItem();
      const before = fake.calls.length;
      const q = await h.api('POST', '/checkout/guest/quote', { json: { inventoryItemIds: [id], fulfillment: 'pickup_lak' } });
      const r = await session(pickupBody([id], { shippingAddress: { ...ADDRESS, line1: '  Calle Inventada 100  ' }, shippingQuoteId: 'basura-que-se-ignora' }));
      expect(r.status).toBe(201);
      expect(r.body.breakdown.shippingFeeCents).toBe(0);
      expect(r.body.breakdown.totalCents).toBe(q.body.breakdown.totalCents);
      expect(fake.calls.length).toBe(before);
      const order = await orderRow(r.body.orderId);
      expect(order).toMatchObject({ fulfillment: 'pickup_lak', shippingFeeCents: 0, totalCents: r.body.breakdown.totalCents, shippingQuoteSnapshot: { free: 'pickup' } });
      const { phone: _p, recipientFirstName: _f, recipientLastName: _l, ...address } = ADDRESS;
      expect(order.shippingAddressSnapshot).toEqual({ pickup: 'lak', recipientName: NAME, phone: PHONE, address });
      await pay(r);
      const shipment = await h.prisma.shipmentRequest.findFirstOrThrow({ where: { orderId: order.id } });
      expect(shipment).toMatchObject({ fulfillment: 'ship', status: 'picking' });
      expect(shipment.addressSnapshot).toEqual(order.shippingAddressSnapshot);
    } finally {
      await dial(h, 'ship_v3_enabled', 'off');
    }
  });

  it.each(['ship', 'pickup_lak'])('CT-3 — calle vacía o de solo espacios ⇒ 400 sin efectos (%s)', async (fulfillment) => {
    const id = await mkItem();
    for (const line1 of ['', '     ', '\t\n']) {
      await rejectedWithoutEffects({ inventoryItemIds: [id], fulfillment, shippingAddress: { ...ADDRESS, line1 } }, { status: 400, code: 'VALIDATION_ERROR' }, [id]);
    }
  });

  describe.each(['ship', 'pickup_lak'])('CT-12 / CT-13 / CT-14 — %s', (fulfillment) => {
    const body = (id: string, extra: Record<string, unknown>) => ({ inventoryItemIds: [id], fulfillment, shippingAddress: { ...ADDRESS, ...extra } });
    const invalid = { status: 400, code: 'VALIDATION_ERROR' };

    it('CT-12 — line1 de 201, 5,000 y 95,000 ⇒ 400 sin efectos; de 200 pasa', async () => {
      const id = await mkItem();
      for (const n of [201, 5000, 95_000]) await rejectedWithoutEffects(body(id, { line1: 'a'.repeat(n) }), invalid, [id]);
      const ok = await session(body(id, { line1: 'a'.repeat(200) }));
      expect(ok.status).toBe(201);
    });

    it('CT-13 — calle, colonia, ciudad o estado solo invisibles ⇒ 400 sin efectos; mezclados se guardan limpios', async () => {
      const id = await mkItem();
      for (const field of ['line1', 'neighborhood', 'city', 'state']) await rejectedWithoutEffects(body(id, { [field]: '\u200B\u3164' }), invalid, [id]);
      const r = await session(body(id, { line1: 'Calle\u200B Inventada\uFE0F 100', neighborhood: 'Colonia \u3164Ficticia', recipientFirstName: 'Ana\uFE0F' }));
      expect(r.status).toBe(201);
      const snap = (await orderRow(r.body.orderId)).shippingAddressSnapshot as any;
      expect(snap.address ?? snap).toMatchObject({ line1: 'Calle Inventada 100', neighborhood: 'Colonia Ficticia' });
      expect(snap.recipientName).toBe(`Ana ${ADDRESS.recipientLastName}`); // CT-14
    });
  });

  it('CT-12 — `quote` a domicilio conserva su tope de 200', async () => {
    const q = (line1: string) => h.api('POST', '/checkout/guest/quote', { json: { inventoryItemIds: [], accessoryLines: [], shippingAddress: { ...ADDRESS, line1 } } });
    expect(errorOf(await q('a'.repeat(201)))).toEqual({ status: 400, code: 'VALIDATION_ERROR' });
  });

  it('CT-14 — una cuenta que ya tenía un invisible en el nombre no vuelve a ver la puerta; al guardar queda limpio', async () => {
    const em = `contacto.${RUN}.nombre@example.com`;
    const user = await db.mkUser('Cliente Invisible', { email: em });
    await h.prisma.user.update({ where: { id: user.id }, data: { firstName: 'Ana\uFE0F', lastName: 'Ficticia' } });
    const token = await db.loginCustomer(em);
    const me = await h.api('GET', '/users/me', { token });
    expect(me.body.nameRequired).toBe(false);
    const saved = await h.api('PATCH', '/users/me', { token, json: { firstName: 'Ana\uFE0F', lastName: 'Fic\u200Bticia' } });
    expect(saved.status).toBe(200);
    expect(await h.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ firstName: 'Ana', lastName: 'Ficticia' });
  });

  // ───────────────────────────────────────────── CT-4 ─────────────────────────────────────────────

  describe('CT-4 — reintento', () => {
    const changes: [string, Record<string, unknown>][] = [
      ['otro celular', { phone: '5587654321' }],
      ['otro nombre', { recipientFirstName: 'Persona' }],
      ['otra calle', { line1: 'Calle Distinta 200' }],
      ['otra referencia', { references: 'Puerta roja' }],
    ];

    describe.each(['ship', 'pickup_lak'])('%s', (fulfillment) => {
      it('con los mismos datos ⇒ 200 reused (el mismo pedido y el mismo PI)', async () => {
        const body = { inventoryItemIds: [await mkItem()], email: email(), fulfillment, shippingAddress: ADDRESS };
        const first = await session(body);
        expect(first.status).toBe(201);
        const again = await session({ ...body, shippingAddress: { ...ADDRESS, phone: '55 1234 5678' }, retryOfCheckoutToken: first.body.checkoutToken });
        expect([again.status, again.body.reused, again.body.orderId]).toEqual([200, true, first.body.orderId]);
        expect(again.body.stripe.paymentIntentId).toBe(first.body.stripe.paymentIntentId);
      });

      it.each(changes)('con %s ⇒ 201 con los nuevos datos y el PI viejo cancelado', async (_n, change) => {
        const body = { inventoryItemIds: [await mkItem()], email: email(), fulfillment, shippingAddress: ADDRESS };
        const first = await session(body);
        const next = await session({ ...body, shippingAddress: { ...ADDRESS, ...change }, retryOfCheckoutToken: first.body.checkoutToken });
        expect([next.status, next.body.reused, next.body.supersededOrderIds]).toEqual([201, false, [first.body.orderId]]);
        expect(h.stripe.canceledIntents).toContain(first.body.stripe.paymentIntentId);
        expect((await orderRow(first.body.orderId)).status).toBe('failed');
        const snap = (await orderRow(next.body.orderId)).shippingAddressSnapshot as any;
        const flat = { ...(snap.address ?? snap), recipientName: snap.recipientName, phone: snap.phone };
        if ('phone' in change) expect(flat.phone).toBe(change.phone);
        if ('recipientFirstName' in change) expect(flat.recipientName).toBe(`Persona ${ADDRESS.recipientLastName}`);
        if ('line1' in change) expect(flat.line1).toBe(change.line1);
        if ('references' in change) expect(flat.references).toBe(change.references);
      });
    });

    it('sobre un pendiente SIN datos (anterior al cambio) ⇒ 201 con los datos; el pendiente viejo queda fallido y su PI cancelado', async () => {
      const body = pickupBody([await mkItem()], { email: email() });
      const first = await session(body);
      await h.prisma.order.update({ where: { id: first.body.orderId }, data: { shippingAddressSnapshot: { pickup: 'lak' } } });
      const next = await session({ ...body, retryOfCheckoutToken: first.body.checkoutToken });
      expect([next.status, next.body.supersededOrderIds]).toEqual([201, [first.body.orderId]]);
      expect(h.stripe.canceledIntents).toContain(first.body.stripe.paymentIntentId);
      expect((await orderRow(next.body.orderId)).shippingAddressSnapshot).toMatchObject({ recipientName: NAME, phone: PHONE });
    });

    // §SPEI-PANTALLA SP-12: el SPEI vigente no se sustituye; nombre, celular y dirección se corrigen EN el pedido.
    describe('SP-12 — SPEI vigente: corregir datos', () => {
      // El tope de SPEI pendientes por IP (3) no es lo que se mide aquí.
      beforeEach(async () => {
        await h.prisma.order.updateMany({ where: { paymentMethod: 'spei', status: 'pending', guestEmail: { contains: RUN } }, data: { status: 'failed', failureReason: 'canceled', failedAt: new Date() } });
      });
      const flatOf = (o: { shippingAddressSnapshot: unknown }) => {
        const snap = o.shippingAddressSnapshot as any;
        return { ...(snap.address ?? snap), recipientName: snap.recipientName, phone: snap.phone };
      };
      const speiFirst = async (fulfillment: string) => {
        const body = { inventoryItemIds: [await mkItem()], email: email(), fulfillment, shippingAddress: ADDRESS, paymentMethod: 'spei' };
        const first = await session(body);
        expect(first.status).toBe(201);
        return { body: { ...body, retryOfCheckoutToken: first.body.checkoutToken }, first, row: await orderRow(first.body.orderId) };
      };

      it.each(['ship', 'pickup_lak'].flatMap((f) => changes.map(([n, c]) => [f, n, c] as const)))('%s, %s ⇒ 200 reused: mismo cobro sin cancelar, importe y plazo iguales, datos nuevos y auditoría sin valores', async (fulfillment, _n, change) => {
        const { body, row } = await speiFirst(fulfillment);
        const next = await session({ ...body, shippingAddress: { ...ADDRESS, ...change } });
        expect([next.status, next.body.reused, next.body.orderId]).toEqual([200, true, row.id]);
        const after = await orderRow(row.id);
        expect([after.status, after.stripePaymentIntentId, after.totalCents, after.paymentExpiresAt]).toEqual(['pending', row.stripePaymentIntentId, row.totalCents, row.paymentExpiresAt]);
        expect(h.stripe.canceledIntents).not.toContain(row.stripePaymentIntentId);
        const flat = flatOf(after);
        if ('phone' in change) expect(flat.phone).toBe(change.phone);
        if ('recipientFirstName' in change) expect(flat.recipientName).toBe(`Persona ${ADDRESS.recipientLastName}`);
        if ('line1' in change) expect(flat.line1).toBe(change.line1);
        if ('references' in change) expect(flat.references).toBe(change.references);
        const audit = await h.prisma.auditLog.findMany({ where: { action: 'order.contact_updated', entityId: row.id } });
        expect(audit).toHaveLength(1);
        expect([audit[0].before, audit[0].after]).toEqual([null, null]);
      });

      it('otro CP, otra entrega u otro código ⇒ 409 y los datos intactos', async () => {
        const { body, row } = await speiFirst('ship');
        const code = await mkCode();
        for (const extra of [{ shippingAddress: { ...ADDRESS, postalCode: '64000' } }, { fulfillment: 'pickup_lak' }, { discountCode: code.code, shippingAddress: { ...ADDRESS, phone: '5587654321' } }]) {
          const r = await session({ ...body, ...extra });
          expect([r.status, r.body.error?.code, r.body.error?.details?.orderId]).toEqual([409, 'PAYMENT_IN_PROGRESS', row.id]);
        }
        const after = await orderRow(row.id);
        expect([after.status, after.shippingAddressSnapshot]).toEqual(['pending', row.shippingAddressSnapshot]);
        expect(h.stripe.canceledIntents).not.toContain(row.stripePaymentIntentId);
        expect(await h.prisma.auditLog.count({ where: { action: 'order.contact_updated', entityId: row.id } })).toBe(0);
      });
    });

    it('un reintento SIN datos no toca el pendiente', async () => {
      const id = await mkItem();
      const em = email();
      const first = await session(pickupBody([id], { email: em }));
      await rejectedWithoutEffects({ inventoryItemIds: [id], email: em, fulfillment: 'pickup_lak', retryOfCheckoutToken: first.body.checkoutToken }, { status: 400, code: 'VALIDATION_ERROR' }, [id]);
      expect((await orderRow(first.body.orderId)).status).toBe('pending');
    });

    it('dos reintentos a la vez con datos distintos y el mismo token ⇒ UN solo pedido vivo, con los datos de quien se lo llevó', async () => {
      const id = await mkItem();
      const em = email();
      const first = await session(pickupBody([id], { email: em }));
      const phones = ['5587654321', '5598765432'];
      const res = await Promise.all(phones.map((phone) => session(pickupBody([id], { email: em, retryOfCheckoutToken: first.body.checkoutToken, shippingAddress: { ...ADDRESS, phone } }))));
      const live = await h.prisma.order.findMany({ where: { guestEmail: em, status: 'pending' } });
      expect(live).toHaveLength(1);
      const winner = res.findIndex((r) => r.status === 201 && r.body.orderId === live[0].id);
      expect(winner).toBeGreaterThanOrEqual(0);
      expect(live[0].shippingAddressSnapshot).toMatchObject({ phone: phones[winner] });
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id } })).reservedByOrderId).toBe(live[0].id);
    });
  });

  // ───────────────────────────────────────────── CT-5 ─────────────────────────────────────────────

  it('CT-5 — pagado: la búsqueda por nombre lo halla y tarjeta/detalle traen nombre y celular (la dirección, anidada)', async () => {
    const o = await paidPickup();
    const list = await h.api('GET', `/admin/orders?q=${encodeURIComponent(ADDRESS.recipientLastName)}&pageSize=100`, { token: db.adminToken });
    const row = list.body.data.find((x: any) => x.id === o.orderId);
    expect(row).toMatchObject({ pickupLak: true, shippingAddressSnapshot: { recipientName: NAME, phone: PHONE } });
    const detail = await h.api('GET', `/admin/orders/${o.orderId}`, { token: db.adminToken });
    expect(detail.body.shippingAddressSnapshot).toMatchObject({ recipientName: NAME, phone: PHONE, address: { line1: ADDRESS.line1 } });
    const picking = await h.api('GET', '/admin/shipments/picking-list?fulfillment=pickup_lak', { token: db.opToken });
    const card = picking.body.data.find((x: any) => x.orderId === o.orderId);
    expect(card).toMatchObject({ pickupLak: true, shipTo: { recipientName: NAME, phone: PHONE, line1: '' }, customer: { fullName: NAME, email: o.email } });
    // §6 PII: el seguimiento público solo da el nombre enmascarado; ni celular, ni calle.
    const track = await h.api('POST', '/orders/guest/track', { json: { token: o.checkoutToken } });
    expect(track.status).toBe(200);
    expect(track.body.shipping.recipientNameMasked).toBeTruthy();
    for (const secret of [PHONE, ADDRESS.line1, ADDRESS.neighborhood, NAME]) expect(track.text).not.toContain(secret);
  });

  // ───────────────────────────────────────────── CT-6 ─────────────────────────────────────────────

  describe('CT-6 — lo que se recoge nunca se vuelve enviable (envío `ship`, pedido `pickup_lak`)', () => {
    const CONFLICT = { status: 409, code: 'CONFLICT' };
    const address = (id: string) => h.api('PUT', `/admin/shipments/${id}/address`, { token: db.opToken, json: { expectedAddressVersion: 0, line1: 'Otra 1', neighborhood: 'Centro', city: 'CDMX', state: 'CDMX', postalCode: '06600', recipientName: 'Otra Persona' } });

    async function assertNeverShippable(shipmentId: string) {
      const snapshotOf = () => h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: shipmentId }, select: { status: true, labelSource: true, trackingNumber: true, addressSnapshot: true, addressVersion: true, shippedAt: true } });
      const before = await snapshotOf();
      const calls = fake.calls.length;
      const quote = await h.api('POST', `/admin/shipments/${shipmentId}/quote`, { token: db.opToken, json: {} });
      const label = await h.api('POST', `/admin/shipments/${shipmentId}/label`, { token: db.adminToken, json: buyBody({ quoteId: 'no-existe' }, { rateId: 'x', priceCents: 1, marginCents: 0 }) });
      const tracking = await db.tracking(shipmentId);
      const guia = await db.status(shipmentId, 'guia');
      const enviado = await db.status(shipmentId, 'enviado');
      const fix = await address(shipmentId);
      expect({ quote: errorOf(quote), label: errorOf(label), tracking: errorOf(tracking), guia: errorOf(guia), enviado: errorOf(enviado), address: errorOf(fix) }).toEqual({
        quote: CONFLICT,
        label: CONFLICT,
        tracking: CONFLICT,
        guia: CONFLICT,
        enviado: CONFLICT,
        address: CONFLICT,
      });
      expect(fake.calls.length).toBe(calls);
      expect(await snapshotOf()).toEqual(before);
    }

    beforeAll(async () => {
      await purchaseOn(h);
    });

    it('recién pagado (sin preparar)', async () => {
      const o = await paidPickup();
      await assertNeverShippable(o.shipmentId);
    });

    it('preparado y AUNQUE el envío trajera una dirección completa: 409 y 0 llamadas; cancelar sigue negado; «Entregado en persona» funciona', async () => {
      const o = await paidPickup();
      await ready(db, o.shipmentId); // dirección plana completa en el envío: solo el pedido dice que se recoge
      await assertNeverShippable(o.shipmentId);
      expect(errorOf(await db.status(o.shipmentId, 'cancelado'))).toEqual({ status: 409, code: 'PAID_SHIPMENT_NOT_CANCELLABLE' });
      const delivered = await h.api('POST', `/admin/shipments/${o.shipmentId}/delivered-in-person`, { token: db.opToken });
      expect(delivered.status).toBe(200);
      expect((await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: o.shipmentId } })).status).toBe('entregado');
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: o.itemId } })).status).toBe('delivered');
    });

    it('un envío que ya estuviera en `guia` (capturada a mano antes del cambio) no sale: ni «Salida de hoy» ni `enviado`', async () => {
      const o = await paidPickup();
      await ready(db, o.shipmentId);
      await h.prisma.shipmentRequest.update({ where: { id: o.shipmentId }, data: { status: 'guia', labelSource: 'manual', carrier: 'DHL', trackingNumber: `T-${RUN}-old` } });
      const departed = await h.api('POST', '/admin/shipments/departed', { token: db.opToken, json: { shipmentIds: [o.shipmentId] } });
      expect(departed.body.results).toEqual([{ shipmentId: o.shipmentId, outcome: 'rejected', code: 'CONFLICT' }]);
      expect(errorOf(await db.status(o.shipmentId, 'enviado'))).toEqual(CONFLICT);
      expect(errorOf(await db.tracking(o.shipmentId))).toEqual(CONFLICT);
      expect((await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: o.shipmentId } })).status).toBe('guia');
    });

    it('control: a domicilio las mismas puertas siguen abiertas', async () => {
      const id = await mkItem();
      const r = await session({ inventoryItemIds: [id], shippingAddress: ADDRESS });
      await pay(r);
      const shipment = await h.prisma.shipmentRequest.findFirstOrThrow({ where: { orderId: r.body.orderId } });
      await ready(db, shipment.id);
      expect((await h.api('POST', `/admin/shipments/${shipment.id}/quote`, { token: db.opToken, json: {} })).status).toBeLessThan(300);
      expect((await db.tracking(shipment.id)).status).toBeLessThan(300);
      expect((await db.status(shipment.id, 'enviado')).status).toBe(200);
    });
  });

  // ───────────────────────────────────────────── CT-10 / CT-11 ─────────────────────────────────────────────

  describe('CT-10 / CT-11 — salida de lo que ya quedó en `guia`', () => {
    let sent: MailMessage[] = [];
    let spy: jest.SpyInstance;
    const deliveredMails = () => sent.filter((m) => /Tu pedido fue entregado/.test(m.subject));
    const deliver = (id: string, token: string | undefined = db.opToken) => h.api('POST', `/admin/shipments/${id}/delivered-in-person`, { token, json: {} });
    const rowOf = (id: string) => h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id } });
    const movesOf = async (itemId: string) => (await h.prisma.inventoryMovement.findMany({ where: { itemId, toStatus: { in: ['shipped', 'delivered'] } } })).map((m) => m.toStatus).sort();
    /** Como lo dejaba el código anterior: pedido para recoger con guía capturada a mano. */
    const toLegacyGuide = (id: string, labelSource: 'manual' | null, trackingNumber: string | null) =>
      h.prisma.shipmentRequest.update({ where: { id }, data: { status: 'guia', labelSource, carrier: trackingNumber ? 'DHL' : null, trackingNumber } });
    async function legacyInGuide(labelSource: 'manual' | null = 'manual', trackingNumber: string | null = `T-${RUN}-${++seq}`) {
      const o = await paidPickup();
      await ready(db, o.shipmentId);
      await toLegacyGuide(o.shipmentId, labelSource, trackingNumber);
      return { ...o, trackingNumber };
    }
    const departure = async () => (await h.api('GET', '/admin/shipments/departure', { token: db.opToken })).body;
    const idsOnBoard = (b: any) => b.groups.flatMap((g: any) => g.shipments.map((s: any) => s.shipmentId));

    beforeAll(() => {
      spy = jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (m: MailMessage) => {
        sent.push(m);
        return {};
      });
    });
    afterAll(() => spy?.mockRestore());
    beforeEach(() => {
      sent = [];
    });

    it.each([
      ['guía a mano', 'manual' as const, true],
      ['número sin origen (fila antigua)', null, true],
      ['sin origen ni número', null, false],
    ])('%s ⇒ 200, `in_person`, sin guía, piezas una vez, lo anterior en la bitácora; repetir ⇒ 200 sin correo', async (_n, source, withNumber) => {
      const o = await legacyInGuide(source, withNumber ? `T-${RUN}-${++seq}` : null);
      const res = await deliver(o.shipmentId);
      expect([res.status, res.body.status, res.body.labelSource]).toEqual([200, 'entregado', 'in_person']);
      expect(await rowOf(o.shipmentId)).toMatchObject({ status: 'entregado', labelSource: 'in_person', carrier: null, trackingNumber: null });
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: o.itemId } })).status).toBe('delivered');
      expect(await movesOf(o.itemId)).toEqual(['delivered', 'shipped']);
      const audit = await h.prisma.auditLog.findMany({ where: { action: 'shipment.delivered_in_person', entityId: o.shipmentId } });
      expect(audit).toHaveLength(1);
      expect(audit[0].before).toEqual({ status: 'guia', labelSource: source, carrier: withNumber ? 'DHL' : null, trackingNumber: o.trackingNumber });
      expect(deliveredMails()).toHaveLength(1);
      expect((await deliver(o.shipmentId)).status).toBe(200);
      expect(deliveredMails()).toHaveLength(1);
      expect(await movesOf(o.itemId)).toEqual(['delivered', 'shipped']);
    });

    it('carrera: 12 «Entregado en persona» a la vez ⇒ todos 200, una sola salida de piezas, una bitácora y un correo', async () => {
      const o = await legacyInGuide();
      const rs = await Promise.all(Array.from({ length: 12 }, () => deliver(o.shipmentId)));
      expect(rs.map((r) => r.status)).toEqual(Array(12).fill(200));
      expect(await movesOf(o.itemId)).toEqual(['delivered', 'shipped']);
      expect(await h.prisma.auditLog.count({ where: { action: 'shipment.delivered_in_person', entityId: o.shipmentId } })).toBe(1);
      expect(deliveredMails()).toHaveLength(1);
    });

    it('sin sesión ⇒ 401; un cliente ⇒ 403; sin preparar ⇒ 409; nada cambia', async () => {
      const o = await legacyInGuide();
      const em = `contacto.${RUN}.intruso.${++seq}@example.com`;
      await db.mkUser('Cliente Intruso', { email: em });
      expect((await h.api('POST', `/admin/shipments/${o.shipmentId}/delivered-in-person`, { json: {} })).status).toBe(401);
      expect((await deliver(o.shipmentId, await db.loginCustomer(em))).status).toBe(403);
      await h.prisma.shipmentRequest.update({ where: { id: o.shipmentId }, data: { preparedAt: null, preparedByUserId: null } });
      expect(errorOf(await deliver(o.shipmentId))).toEqual({ status: 409, code: 'SHIPMENT_NOT_PREPARED' });
      expect((await rowOf(o.shipmentId)).status).toBe('guia');
      expect(await movesOf(o.itemId)).toEqual([]);
    });

    it('a domicilio en `guia` sigue `409 SHIPMENT_HAS_LABEL`', async () => {
      const r = await session({ inventoryItemIds: [await mkItem()], shippingAddress: ADDRESS });
      await pay(r);
      const shipment = await h.prisma.shipmentRequest.findFirstOrThrow({ where: { orderId: r.body.orderId } });
      await ready(db, shipment.id);
      expect((await db.tracking(shipment.id)).status).toBeLessThan(300);
      expect(errorOf(await deliver(shipment.id))).toEqual({ status: 409, code: 'SHIPMENT_HAS_LABEL' });
      expect((await rowOf(shipment.id)).status).toBe('guia');
    });

    it('con guía Skydropx ⇒ 409; tras «Anular guía» ⇒ 200', async () => {
      await purchaseOn(h);
      // La guía se compra mientras el pedido aún cuenta como envío (como antes del cambio) y luego se marca «para recoger».
      const r = await session({ inventoryItemIds: [await mkItem()], shippingAddress: ADDRESS });
      await pay(r);
      const shipment = await h.prisma.shipmentRequest.findFirstOrThrow({ where: { orderId: r.body.orderId } });
      await ready(db, shipment.id);
      const q = await h.api('POST', `/admin/shipments/${shipment.id}/quote`, { token: db.opToken, json: {} });
      const rate = q.body.rates.find((x: any) => x.deliveryKind !== 'branch' && x.marginCents >= 0 && !x.hidden) ?? q.body.rates[0];
      const bought = await h.api('POST', `/admin/shipments/${shipment.id}/label`, { token: db.adminToken, json: buyBody(q.body, rate) });
      expect([bought.status, (await rowOf(shipment.id)).labelSource]).toEqual([200, 'skydropx']);
      expect(idsOnBoard(await departure())).toContain(shipment.id); // control: como envío SÍ está en «Salida de hoy»
      await h.prisma.order.update({ where: { id: r.body.orderId }, data: { fulfillment: 'pickup_lak' } });
      expect(idsOnBoard(await departure())).not.toContain(shipment.id); // CT-11
      expect(errorOf(await deliver(shipment.id))).toEqual({ status: 409, code: 'SHIPMENT_HAS_LABEL' });
      const voided = await h.api('POST', `/admin/shipments/${shipment.id}/label/cancel`, { token: db.opToken, json: { reason: 'Se recoge en persona' } });
      expect(voided.status).toBe(200);
      const done = await deliver(shipment.id);
      expect([done.status, done.body.status, done.body.labelSource]).toEqual([200, 'entregado', 'in_person']);
    });

    it('CT-11 — «Salida de hoy» no lo cuenta ni lo agrupa (a domicilio sí)', async () => {
      const before = await departure();
      const pickup = await legacyInGuide();
      expect((await departure()).manualPending).toBe(before.manualPending);
      const r = await session({ inventoryItemIds: [await mkItem()], shippingAddress: ADDRESS });
      await pay(r);
      const home = await h.prisma.shipmentRequest.findFirstOrThrow({ where: { orderId: r.body.orderId } });
      await ready(db, home.id);
      await toLegacyGuide(home.id, 'manual', `T-${RUN}-${++seq}`);
      expect((await departure()).manualPending).toBe(before.manualPending + 1);
      await h.prisma.shipmentRequest.updateMany({ where: { id: { in: [home.id, pickup.shipmentId] } }, data: { status: 'cancelado' } });
    });
  });

  // ───────────────────────────────────────────── CT-7 ─────────────────────────────────────────────

  it('CT-7 — pedido para recoger ANTERIOR (sin datos): lista, detalle, tarjeta, seguimiento y entrega siguen funcionando', async () => {
    const o = await paidPickup();
    await ageToLegacy(o.orderId);
    const list = await h.api('GET', '/admin/orders?fulfillment=pickup_lak&pageSize=100', { token: db.adminToken });
    expect(list.body.data.find((x: any) => x.id === o.orderId)).toMatchObject({ pickupLak: true, shippingAddressSnapshot: { pickup: 'lak' } });
    expect((await h.api('GET', `/admin/orders/${o.orderId}`, { token: db.adminToken })).status).toBe(200);
    const picking = await h.api('GET', '/admin/shipments/picking-list?fulfillment=pickup_lak', { token: db.opToken });
    expect(picking.body.data.find((x: any) => x.orderId === o.orderId)).toMatchObject({ shipTo: { recipientName: null, phone: '' }, customer: { email: o.email, fullName: null } });
    expect((await h.api('GET', `/admin/shipments/${o.shipmentId}`, { token: db.opToken })).status).toBe(200);
    expect((await h.api('GET', '/admin/shipments?pageSize=100', { token: db.opToken })).status).toBe(200);
    expect((await h.api('POST', '/orders/guest/track', { json: { token: o.checkoutToken } })).status).toBe(200);
    await h.prisma.shipmentItem.updateMany({ where: { shipmentRequestId: o.shipmentId }, data: { prepStatus: 'picked', prepMarkedAt: new Date(), prepMarkedByUserId: db.operatorId } });
    await h.prisma.shipmentRequest.update({ where: { id: o.shipmentId }, data: { preparedAt: new Date(), preparedByUserId: db.operatorId } });
    expect((await h.api('POST', `/admin/shipments/${o.shipmentId}/delivered-in-person`, { token: db.opToken })).status).toBe(200);
  });

  it('CT-7 — un pendiente anterior sin datos aún se puede pagar: el webhook no rechaza dinero por falta de datos', async () => {
    const r = await session(pickupBody([await mkItem()]));
    await h.prisma.order.update({ where: { id: r.body.orderId }, data: { shippingAddressSnapshot: { pickup: 'lak' } } });
    await pay(r);
    expect((await orderRow(r.body.orderId)).status).toBe('settled');
    expect(await h.prisma.shipmentRequest.count({ where: { orderId: r.body.orderId, status: 'picking' } })).toBe(1);
  });

  // ───────────────────────────────────────────── CT-9 ─────────────────────────────────────────────

  it('CT-9 — a domicilio el snapshot sigue plano', async () => {
    const r = await session({ inventoryItemIds: [await mkItem()], shippingAddress: ADDRESS });
    expect(r.status).toBe(201);
    const { recipientFirstName: _f, recipientLastName: _l, ...rest } = ADDRESS;
    expect((await orderRow(r.body.orderId)).shippingAddressSnapshot).toEqual({ ...rest, phone: PHONE, recipientName: NAME });
  });

  it('CT-9 — reclamar un pedido para recoger copia el celular a la cuenta y guarda la dirección en la libreta', async () => {
    const em = `contacto.${RUN}.claim@example.com`;
    const o = await paidPickup(em);
    const user = await db.mkUser('Cliente Reclamo', { email: em });
    await h.prisma.user.update({ where: { id: user.id }, data: { phone: null } });
    const token = await db.loginCustomer(em);
    const res = await h.api('POST', '/orders/claim', { token, json: { orderIds: [o.orderId] } });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ claimed: [o.orderId], addressesSaved: 1 });
    expect((await h.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).phone).toBe(PHONE);
    const saved = await h.prisma.address.findMany({ where: { userId: user.id } });
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ recipientName: NAME, phone: PHONE, line1: ADDRESS.line1, neighborhood: ADDRESS.neighborhood, postalCode: ADDRESS.postalCode });
  });
});
