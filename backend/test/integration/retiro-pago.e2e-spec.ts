/**
 * 💰 §RETIRO-PAGO (docs/API_CONTRACT_RETIRO_PAGO.md) — pagar, cancelar y reintentar un retiro sin pagar, contra Postgres REAL, por
 * HTTP y webhook Stripe FIRMADO. Criterios RP-1..9 (RP-9 de pedidos y `pickup_lak` lo cubren además las suites existentes).
 * Las carreras se miden N rondas (`RP_RACE_N`, por defecto 30) y se reporta k/N.
 */
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb } from './helpers/boveda-acc-db';

const RUN = `rp${Date.now().toString(36)}`;
const N = Number(process.env.RP_RACE_N ?? 30);

describe('💰 §RETIRO-PAGO — pagar, cancelar y reintentar un retiro pendiente (Postgres real)', () => {
  let h: E2EHarness;
  let fx: BovedaAccDb;
  const code = (r: { status: number; body: any }) => `${r.status}:${r.body?.error?.code ?? ''}`;
  const report = (id: string, outcomes: string[], ok: (o: string) => boolean) => {
    const k = outcomes.filter(ok).length;
    // eslint-disable-next-line no-console
    console.log(`[RP-RACE ${id}] ${k}/${outcomes.length} · ${[...new Set(outcomes)].join(' | ')}`);
    return k;
  };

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
    h.stripe.voucherUntil = null;
    h.stripe.cancelOutcome = 'canceled';
  });

  const pay = (id: string, token: string) => h.api('POST', `/shipments/${id}/payment`, { token });
  const cancel = (id: string, token: string) => h.api('POST', `/shipments/${id}/cancel`, { token });
  const row = (id: string) => h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id } });
  const hook = (type: string, pi: string, extra: Record<string, unknown> = {}) =>
    h.sendStripeWebhook({ type, data: { object: { id: pi, object: 'payment_intent', ...extra } } });
  const succeeded = (pi: string, cents: number) => hook('payment_intent.succeeded', pi, { amount: cents, amount_received: cents, currency: 'mxn' });

  /** Cliente con una carta y 3 unidades de un accesorio en bóveda. */
  async function world() {
    const c = await fx.customer('rp');
    const a = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 20, unitCostCents: 3000 });
    const paid = await fx.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: 3 }] });
    const placed = await fx.place(paid.orderId);
    if (placed.status !== 200) throw new Error(`place ${placed.status} ${placed.text}`);
    const addr = await fx.address(c.user.id);
    const piece = await fx.vp.mkPiece(c.user.id, null);
    const custody = async () => (await fx.accessoryItems(paid.orderId))[0].custodyQty;
    const body = { addressId: addr.id, inventoryItemIds: [piece.id], accessories: [{ accessoryId: a.id, quantity: 2 }] };
    const withdraw = async () => {
      const r = await fx.withdraw(c.token, body);
      if (r.status !== 201) throw new Error(`withdraw ${r.status} ${r.text}`);
      return { id: r.body.shipmentId as string, pi: r.body.stripe.paymentIntentId as string, total: r.body.breakdown.totalCents as number, clientSecret: r.body.stripe.clientSecret as string };
    };
    return { c, a, body, withdraw, custody };
  }

  it('RP-1: reanudar devuelve el MISMO PaymentIntent y `totalCents`, N veces, sin PI ni retiro nuevos', async () => {
    const w = await world();
    const s = await w.withdraw();
    const intents = h.stripe.createdIntents.length;
    for (let i = 0; i < 3; i++) {
      const r = await pay(s.id, w.c.token);
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ shipmentId: s.id, totalCents: s.total, state: 'payable', stripe: { paymentIntentId: s.pi, clientSecret: s.clientSecret } });
    }
    expect(h.stripe.createdIntents.length).toBe(intents);
    expect(await h.prisma.shipmentRequest.count({ where: { userId: w.c.user.id } })).toBe(1);
  });

  it('RP-2: ajeno, inexistente, invitado o entrada (userId nulo) ⇒ 404 en pagar y cancelar, sin tocar Stripe ni la fila', async () => {
    const w = await world();
    const s = await w.withdraw();
    const other = await fx.customer('otro');
    const calls = h.stripe.callLog.length;
    for (const [id, token] of [[s.id, other.token], ['no-existe', w.c.token]]) {
      expect(code(await pay(id, token))).toBe('404:SHIPMENT_NOT_FOUND');
      expect(code(await cancel(id, token))).toBe('404:SHIPMENT_NOT_FOUND');
    }
    await h.prisma.shipmentRequest.update({ where: { id: s.id }, data: { userId: null } });
    expect(code(await pay(s.id, w.c.token))).toBe('404:SHIPMENT_NOT_FOUND');
    expect(code(await cancel(s.id, w.c.token))).toBe('404:SHIPMENT_NOT_FOUND');
    await h.prisma.shipmentRequest.update({ where: { id: s.id }, data: { userId: w.c.user.id } });
    expect(h.stripe.callLog.length).toBe(calls);
    expect((await row(s.id)).status).toBe('solicitado');
    expect((await h.api('POST', `/shipments/${s.id}/payment`, {})).status).toBe(401);
  });

  it('RP-3: estados del PI, voucher, no pagable y `canceled` (cancela el retiro y devuelve)', async () => {
    const w = await world();
    const s = await w.withdraw();
    for (const st of ['processing', 'succeeded', 'requires_capture']) {
      h.stripe.piStatus.set(s.pi, st);
      expect((await pay(s.id, w.c.token)).body).toEqual({ shipmentId: s.id, totalCents: s.total, state: 'processing', stripe: null });
    }
    h.stripe.piStatus.set(s.pi, 'requires_confirmation');
    expect((await pay(s.id, w.c.token)).body.state).toBe('payable');
    h.stripe.piStatus.set(s.pi, 'requires_action');
    expect((await pay(s.id, w.c.token)).body.stripe).toEqual({ paymentIntentId: s.pi, clientSecret: s.clientSecret });
    h.stripe.voucherUntil = new Date('2027-02-01T00:00:00Z');
    expect((await pay(s.id, w.c.token)).body).toEqual({ shipmentId: s.id, totalCents: s.total, state: 'awaiting_voucher', stripe: null, voucherExpiresAt: '2027-02-01T00:00:00.000Z' });
    expect((await row(s.id)).status).toBe('solicitado');

    h.stripe.piStatus.set(s.pi, 'canceled');
    const r = await pay(s.id, w.c.token);
    expect(code(r)).toBe('409:SHIPMENT_NOT_PAYABLE');
    expect(r.body.error.details).toEqual({ status: 'cancelado' });
    expect((await row(s.id)).status).toBe('cancelado');
    expect(await w.custody()).toBe(3);
    expect(code(await pay(s.id, w.c.token))).toBe('409:SHIPMENT_NOT_PAYABLE');

    const s2 = await w.withdraw();
    for (const data of [{ status: 'picking' as const, pickingAt: new Date() }, { status: 'enviado' as const }]) {
      await h.prisma.shipmentRequest.update({ where: { id: s2.id }, data });
      const no = await pay(s2.id, w.c.token);
      expect(code(no)).toBe('409:SHIPMENT_NOT_PAYABLE');
      expect(no.body.error.details).toEqual({ status: data.status });
    }
    // Envío de un pedido: ni se paga ni se cancela por aquí.
    const order = await h.prisma.order.findFirstOrThrow({ where: { userId: w.c.user.id } });
    await h.prisma.shipmentRequest.update({ where: { id: s2.id }, data: { status: 'solicitado', pickingAt: null, orderId: order.id } });
    expect(code(await pay(s2.id, w.c.token))).toBe('409:SHIPMENT_NOT_PAYABLE');
    expect(code(await cancel(s2.id, w.c.token))).toBe('409:SHIPMENT_NOT_CANCELABLE');
    await h.prisma.shipmentRequest.update({ where: { id: s2.id }, data: { orderId: null } });
  });

  it(`RP-4: sin PI guardado, dos reanudaciones simultáneas dejan UN solo PI, ${N} rondas`, async () => {
    const w = await world();
    const s = await w.withdraw();
    const outcomes: string[] = [];
    for (let i = 0; i < N; i++) {
      await h.prisma.shipmentRequest.update({ where: { id: s.id }, data: { stripePaymentIntentId: null } });
      const before = h.stripe.createdIntents.length;
      // La llave de `create` ya devolvería el PI viejo (Stripe la recuerda 24 h): se olvida para medir el caso sin memoria.
      (h.stripe as unknown as { byIdempotencyKey: Map<string, unknown> }).byIdempotencyKey.delete(`pi-shipment-${s.id}`);
      const rs = await Promise.all([pay(s.id, w.c.token), pay(s.id, w.c.token)]);
      const stored = (await row(s.id)).stripePaymentIntentId;
      const created = h.stripe.createdIntents.slice(before).map((p) => p.id);
      const alive = created.filter((id) => !h.stripe.canceledIntents.includes(id));
      const ok = rs.every((r) => r.status === 200 && r.body.stripe?.paymentIntentId === stored) && alive.length === 1 && alive[0] === stored;
      outcomes.push(ok ? 'ok' : `${rs.map(code).join('+')} creados=${created.length} vivos=${alive.length}`);
      expect(h.stripe.createdIntents[h.stripe.createdIntents.length - 1]).toMatchObject({ amountCents: s.total, metadata: { shipmentId: s.id, userId: w.c.user.id, kind: 'shipment' } });
    }
    expect(report('RP-4', outcomes, (o) => o === 'ok')).toBe(N);
  });

  it('RP-4: reanudar mientras el alta aún espera a Stripe (con `Idempotency-Key` propia) ⇒ el alta pierde el CAS: 409 sin `clientSecret` y cancela el suyo', async () => {
    const w = await world();
    const release = h.stripe.holdNextCreate();
    const before = h.stripe.createdIntents.length;
    const alta = h.api('POST', '/shipments', { token: w.c.token, json: w.body, headers: { 'idempotency-key': `rp-${RUN}-alta` } });
    let id: string | undefined;
    for (let i = 0; i < 200 && !id; i++) {
      id = (await h.prisma.shipmentRequest.findFirst({ where: { userId: w.c.user.id } }))?.id;
      if (!id) await new Promise((r) => setTimeout(r, 25));
    }
    const resumed = await pay(id!, w.c.token);
    release();
    const created = await alta;
    expect(code(created)).toBe('409:SHIPMENT_NOT_PAYABLE');
    expect(JSON.stringify(created.body)).not.toContain('_secret');
    const stored = (await row(id!)).stripePaymentIntentId!;
    expect(resumed.body.stripe.paymentIntentId).toBe(stored);
    const alive = h.stripe.createdIntents.slice(before).filter((p) => !h.stripe.canceledIntents.includes(p.id));
    expect(alive.map((p) => p.id)).toEqual([stored]);
  });

  it('RP-4: si mientras Stripe crea el PI el retiro cambia (otro PI guardado o cancelado), el CAS pierde: ⛔ no pisa y cancela el suyo', async () => {
    const w = await world();
    const s = await w.withdraw();
    const memory = (h.stripe as unknown as { byIdempotencyKey: Map<string, unknown> }).byIdempotencyKey;
    const resumeHeld = async (meanwhile: () => Promise<unknown>) => {
      await h.prisma.shipmentRequest.update({ where: { id: s.id }, data: { stripePaymentIntentId: null } });
      memory.delete(`pi-shipment-${s.id}`);
      const release = h.stripe.holdNextCreate();
      const before = h.stripe.createdIntents.length;
      const call = pay(s.id, w.c.token);
      await new Promise((r) => setTimeout(r, 200));
      await meanwhile();
      release();
      const r = await call;
      const [mine] = h.stripe.createdIntents.slice(before);
      return { r, mine: mine.id };
    };

    const other = await resumeHeld(() => h.prisma.shipmentRequest.update({ where: { id: s.id }, data: { stripePaymentIntentId: s.pi } }));
    expect(other.r.body.stripe.paymentIntentId).toBe(s.pi);
    expect((await row(s.id)).stripePaymentIntentId).toBe(s.pi);
    expect(h.stripe.canceledIntents).toContain(other.mine);

    const gone = await resumeHeld(async () => expect((await cancel(s.id, w.c.token)).status).toBe(200));
    expect(code(gone.r)).toBe('409:SHIPMENT_NOT_PAYABLE');
    expect((await row(s.id)).stripePaymentIntentId).toBeNull();
    expect(h.stripe.canceledIntents).toContain(gone.mine);
  });

  it('RP-17: si el retiro se cancela mientras el alta espera a Stripe ⇒ 409 sin `clientSecret`, PI anulado y sin guardar', async () => {
    const w = await world();
    const release = h.stripe.holdNextCreate();
    const before = h.stripe.createdIntents.length;
    const alta = h.api('POST', '/shipments', { token: w.c.token, json: w.body });
    let id: string | undefined;
    for (let i = 0; i < 200 && !id; i++) {
      id = (await h.prisma.shipmentRequest.findFirst({ where: { userId: w.c.user.id } }))?.id;
      if (!id) await new Promise((r) => setTimeout(r, 25));
    }
    expect((await cancel(id!, w.c.token)).status).toBe(200);
    release();
    const created = await alta;
    expect(code(created)).toBe('409:SHIPMENT_NOT_PAYABLE');
    expect(created.body.error.details).toEqual({ status: 'cancelado' });
    expect(JSON.stringify(created.body)).not.toContain('_secret');
    expect((await row(id!)).stripePaymentIntentId).toBeNull();
    expect(h.stripe.canceledIntents).toContain(h.stripe.createdIntents[before].id);
    expect(await w.custody()).toBe(3);
  });

  it('RP-5: cancelar cancela PRIMERO el PI; cobrado, en proceso o desconocido ⇒ 409 y nada cambia', async () => {
    const w = await world();
    const s = await w.withdraw();
    for (const outcome of ['throws-succeeded', 'requires_capture', 'throws-unknown'] as const) {
      h.stripe.cancelOutcome = outcome;
      expect(code(await cancel(s.id, w.c.token))).toBe('409:PAID_SHIPMENT_NOT_CANCELLABLE');
      expect((await row(s.id)).status).toBe('solicitado');
      expect(await w.custody()).toBe(1);
    }
    h.stripe.cancelOutcome = 'canceled';
    const r = await cancel(s.id, w.c.token);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ id: s.id, status: 'cancelado' });
    expect(h.stripe.canceledIntents).toContain(s.pi);
    expect((await row(s.id)).cancelReason).toBeNull();
    expect(h.stripe.refundCreateCalls).toHaveLength(0);
  });

  it(`RP-6: doble clic y webhook \`canceled\` en cualquier orden devuelven UNA vez; las cartas vuelven a ser retirables, ${N} rondas`, async () => {
    const w = await world();
    const outcomes: string[] = [];
    for (let i = 0; i < N; i++) {
      const s = await w.withdraw(); // la ronda anterior liberó carta y accesorios
      const calls =
        i % 3 === 0
          ? [cancel(s.id, w.c.token), cancel(s.id, w.c.token)]
          : i % 3 === 1
            ? [cancel(s.id, w.c.token), hook('payment_intent.canceled', s.pi)]
            : [hook('payment_intent.canceled', s.pi), cancel(s.id, w.c.token)];
      const rs = await Promise.all(calls);
      const custody = await w.custody();
      const ok = rs.every((r) => r.status === 200) && custody === 3 && (await row(s.id)).status === 'cancelado';
      outcomes.push(ok ? 'ok' : `${rs.map(code).join('+')} custody=${custody}`);
      expect((await cancel(s.id, w.c.token)).status).toBe(200);
      expect(await w.custody()).toBe(3);
    }
    expect(report('RP-6', outcomes, (o) => o === 'ok')).toBe(N);
  });

  it('RP-7: `succeeded` tardío sobre un cancelado ⇒ un solo reembolso completo, nunca `picking`', async () => {
    const w = await world();
    const s = await w.withdraw();
    expect((await cancel(s.id, w.c.token)).status).toBe(200);
    h.stripe.chargedByIntent.set(s.pi, s.total);
    expect((await succeeded(s.pi, s.total)).status).toBe(200);
    expect((await succeeded(s.pi, s.total)).status).toBe(200);
    expect(h.stripe.refundCreateCalls.map((c) => [c.paymentIntentId, c.amountCents])).toEqual([[s.pi, s.total]]);
    expect((await row(s.id))).toMatchObject({ status: 'cancelado', pickingAt: null });
    expect(await w.custody()).toBe(3);
  });

  it(`RP-7 carrera: cancelar ‖ \`succeeded\` ⇒ nunca \`picking\` tras cancelar, a lo más un reembolso, ${N} rondas`, async () => {
    const w = await world();
    const outcomes: string[] = [];
    for (let i = 0; i < N; i++) {
      const s = await w.withdraw();
      h.stripe.chargedByIntent.set(s.pi, s.total);
      h.stripe.refundCreateCalls.length = 0;
      // El doble deja cancelar (peor caso: Stripe dijo `canceled` y aun así llega el cobro).
      const [r, hk] = await Promise.all([cancel(s.id, w.c.token), succeeded(s.pi, s.total)]);
      const st = await row(s.id);
      const refunds = h.stripe.refundCreateCalls.length;
      const ok =
        hk.status === 200 &&
        ((r.status === 200 && st.status === 'cancelado' && st.pickingAt === null && refunds === 1) ||
          (r.status === 409 && st.status === 'picking' && refunds === 0));
      outcomes.push(ok ? `ok:${st.status}` : `${code(r)} ${st.status} reembolsos=${refunds}`);
      if (st.status === 'picking') {
        // Libera carta y accesorios para la siguiente ronda.
        expect((await h.api('POST', `/shipments/${s.id}/cancel`, { token: w.c.token })).status).toBe(409);
        await h.prisma.shipmentVaultAccessoryLine.deleteMany({ where: { shipmentRequestId: s.id } });
        await h.prisma.shipmentRequest.delete({ where: { id: s.id } });
        await h.prisma.vaultPlacementAccessoryItem.updateMany({ where: { accessoryId: w.a.id }, data: { custodyQty: 3 } });
      }
    }
    expect(report('RP-7', outcomes, (o) => o.startsWith('ok:'))).toBe(N);
  });

  it('RP-8: `payment_failed` deja `solicitado` (reservado y pagable); el segundo intento pasa a `picking` sin reembolso', async () => {
    const w = await world();
    const s = await w.withdraw();
    const failed = { last_payment_error: { type: 'card_error', code: 'card_declined' } };
    expect((await hook('payment_intent.payment_failed', s.pi, failed)).status).toBe(200);
    expect((await row(s.id)).status).toBe('solicitado');
    expect(await w.custody()).toBe(1);
    expect(code(await fx.withdraw(w.c.token, { addressId: w.body.addressId, inventoryItemIds: w.body.inventoryItemIds }))).toBe('409:ITEM_IN_ANOTHER_SHIPMENT');
    expect((await pay(s.id, w.c.token)).body.state).toBe('payable');
    expect((await succeeded(s.pi, s.total)).status).toBe(200);
    expect((await row(s.id)).status).toBe('picking');
    expect(h.stripe.refundCreateCalls).toHaveLength(0);
    expect(code(await pay(s.id, w.c.token))).toBe('409:SHIPMENT_NOT_PAYABLE');
    expect(code(await cancel(s.id, w.c.token))).toBe('409:SHIPMENT_NOT_CANCELABLE');
  });

  it(`RP-8 carrera: \`payment_failed\` ‖ \`succeeded\` ⇒ siempre \`picking\` sin reembolso, ${N} rondas`, async () => {
    const w = await world();
    const s = await w.withdraw();
    const outcomes: string[] = [];
    for (let i = 0; i < N; i++) {
      await h.prisma.shipmentRequest.update({ where: { id: s.id }, data: { status: 'solicitado', pickingAt: null } });
      await Promise.all([hook('payment_intent.payment_failed', s.pi), succeeded(s.pi, s.total)]);
      outcomes.push((await row(s.id)).status);
    }
    expect(h.stripe.refundCreateCalls).toHaveLength(0);
    expect(report('RP-8', outcomes, (o) => o === 'picking')).toBe(N);
  });
});
