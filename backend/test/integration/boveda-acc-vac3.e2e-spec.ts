/**
 * 💰 §BOVEDA-WA-ACC 2.6e (docs/API_CONTRACT_BOVEDA_WA_ACC_2.md; BWA-34 camino pagado, BWA-39, BWA-40, BWA-41) — contra Postgres REAL.
 *  - el reembolso total que vacía un retiro YA pagado devuelve el envío (`ship-empty-fee:<id>`), antes o después del pago;
 *  - ventana TOCTOU del webhook (settle → total → CAS) cerrada;
 *  - contracargo = misma regla que el total (BWA-39);
 *  - monto congelado `offerCents` y fallo de Stripe tras el total (BWA-40/41).
 */
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb } from './helpers/boveda-acc-db';
import { itemMissingRefundComponents } from '../../src/common/money';
import { returnWithdrawnToCustody } from '../../src/modules/orders/vault-accessory-stock';
import { RefundLedgerService } from '../../src/modules/payments/refunds/refund-ledger.service';

const RUN = `vc3${Date.now().toString(36)}`;
const N = Number(process.env.BWA_VAC3_N ?? 5);

describe('💰 §BOVEDA-WA-ACC 2.6e — envío pagado de retiro vaciado, contracargo, monto congelado (Postgres real)', () => {
  let h: E2EHarness;
  let fx: BovedaAccDb;
  const report = (id: string, outcomes: string[], ok: (o: string) => boolean) => {
    const k = outcomes.filter(ok).length;
    // eslint-disable-next-line no-console
    console.log(`[BWA-VAC3 ${id}] ${k}/${outcomes.length} · N=${outcomes.length}`);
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
    h.stripe.refundOutcome = 'ok';
  });

  async function world(units = 3, stockQty = 20, priceCents = 8900) {
    const c = await fx.customer('w');
    const a = await fx.acc.mkAccessory({ priceCents, stockQty, unitCostCents: 3000 });
    const paid = await fx.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: units }] });
    const placed = await fx.place(paid.orderId);
    if (placed.status !== 200) throw new Error(`place ${placed.status} ${placed.text}`);
    return { c, a, ...paid };
  }
  type W = Awaited<ReturnType<typeof world>>;
  const lineOf = (orderId: string) => h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId } });
  async function amount(orderId: string, units: number) {
    const order = await h.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    return itemMissingRefundComponents(order, units * (await lineOf(orderId)).unitPriceCents).amountCents;
  }
  const withdraw = async (w: W, q: number) => {
    const addr = (await h.prisma.address.findFirst({ where: { userId: w.c.user.id } })) ?? (await fx.address(w.c.user.id));
    return fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: w.a.id, quantity: q }] });
  };
  const setStatus = (id: string, status: 'picking' | 'guia' | 'enviado' | 'entregado') =>
    h.prisma.shipmentRequest.update({ where: { id }, data: { status, pickingAt: new Date(), ...(status === 'enviado' || status === 'entregado' ? { shippedAt: new Date() } : {}) } });
  const refundMissing = (sid: string, lid: string, cents: number, token = fx.acc.adminToken) =>
    h.api('POST', `/admin/shipments/${sid}/vault-accessory-lines/${lid}/refund-missing`, { token, json: { expectedRefundCents: cents } });
  const mark = (sid: string, lid: string, json: unknown) => h.api('PATCH', `/admin/shipments/${sid}/vault-accessory-lines/${lid}`, { token: fx.vp.opToken, json });
  const payShipment = (piId: string, totalCents: number, eventId?: string) =>
    h.sendStripeWebhook({
      ...(eventId ? { id: eventId } : {}),
      type: 'payment_intent.succeeded',
      data: { object: { id: piId, object: 'payment_intent', amount: totalCents, amount_received: totalCents, currency: 'mxn' } },
    });
  async function missingWorld(units = 3, missing = 1) {
    const w = await world(units);
    const wd = await withdraw(w, units);
    const id = wd.body.shipmentId as string;
    await setStatus(id, 'picking');
    const line = await h.prisma.shipmentVaultAccessoryLine.findFirstOrThrow({ where: { shipmentRequestId: id } });
    const m = await mark(id, line.id, { prepStatus: 'missing', missingQty: missing, missingReason: 'damaged' });
    if (m.status !== 200) throw new Error(`mark ${m.status} ${m.text}`);
    return { w, id, line, wd };
  }


  const summary = async (id: string) => {
    const s = await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id } });
    const rows = await h.prisma.paymentRefund.findMany({ where: { shipmentRequestId: id } });
    return `${s.status}/${s.cancelReason ?? '-'} rows=${rows.length} key=${rows.every((r) => r.idempotencyKey === `ship-empty-fee:${id}`)} sum=${rows.reduce((n, r) => n + r.amountCents, 0) === s.totalCents} sent=${rows.length > 0 && rows.every((r) => r.status === 'submitted' || r.status === 'succeeded')}`;
    // K4: «sent» = el reembolso SALIÓ a Stripe (estado `submitted`), no se quedó `requested` por falta de ejecución post-commit.
  };
  const dispute = (w: W) => h.sendStripeWebhook({ type: 'charge.dispute.created', data: { object: { object: 'dispute', payment_intent: (w as any).s.body.stripe.paymentIntentId } } });

  describe('BWA-34 camino 1: el pago entra ANTES del reembolso total', () => {
    it('el total que vacía un retiro `picking` pagado lo cancela Y devuelve el envío COMPLETO una vez (el webhook repetido no duplica)', async () => {
      const outs: string[] = [];
      for (let i = 0; i < N; i++) {
        const w = await world(2);
        const wd = await withdraw(w, 2);
        const id = wd.body.shipmentId as string;
        const pi = wd.body.stripe.paymentIntentId as string;
        const fee = wd.body.breakdown.totalCents as number;
        await payShipment(pi, fee);
        const r = await fx.acc.fullRefund(w.orderId, { reason: 'qa total pagado' });
        await payShipment(pi, fee);
        await payShipment(pi, fee, undefined);
        outs.push(`full=${r.status} ${await summary(id)}`);
      }
      expect(report('camino1', outs, (o) => o === 'full=201 cancelado/emptied_by_refund rows=1 key=true sum=true sent=true')).toBe(N);
    });
  });

  describe('BWA-34 camino 2: ventana TOCTOU del webhook', () => {
    it('settle (no muerto) → entra el total → CAS picking falla ⇒ el pago se devuelve igual, una vez', async () => {
      const ledger = h.app.get(RefundLedgerService, { strict: false });
      const orig = ledger.settleLatePaymentOfDeadShipment.bind(ledger);
      const outs: string[] = [];
      try {
        for (let i = 0; i < N; i++) {
          const w = await world(2);
          const wd = await withdraw(w, 2);
          const id = wd.body.shipmentId as string;
          const pi = wd.body.stripe.paymentIntentId as string;
          const fee = wd.body.breakdown.totalCents as number;
          let armed = true;
          (ledger as any).settleLatePaymentOfDeadShipment = async (sid: string) => {
            const r = await orig(sid);
            if (armed && !r && sid === id) {
              armed = false;
              await fx.acc.fullRefund(w.orderId, { reason: 'qa total ventana' });
            }
            return r;
          };
          const p = await payShipment(pi, fee);
          (ledger as any).settleLatePaymentOfDeadShipment = orig;
          outs.push(`wh=${p.status} ${await summary(id)}`);
        }
      } finally {
        (ledger as any).settleLatePaymentOfDeadShipment = orig;
      }
      expect(report('toctou', outs, (o) => o === 'wh=200 cancelado/emptied_by_refund rows=1 key=true sum=true sent=true')).toBe(N);
    });
  });

  describe('BWA-39 el contracargo aplica la regla del reembolso total', () => {
    it('retiro `solicitado` con todas sus unidades: queda cancelado (`emptied_by_chargeback`), se cancela su PI y, si el pago llega, se devuelve el envío una vez', async () => {
      const outs: string[] = [];
      for (let i = 0; i < N; i++) {
        const w = await world(2);
        const wd = await withdraw(w, 2);
        const id = wd.body.shipmentId as string;
        const pi = wd.body.stripe.paymentIntentId as string;
        const fee = wd.body.breakdown.totalCents as number;
        const cb = await dispute(w);
        const mid = await summary(id);
        const piCancelled = h.stripe.callLog.includes(`cancel:${pi}`);
        await payShipment(pi, fee);
        await payShipment(pi, fee);
        outs.push(`cb=${cb.status} ${mid.split(' ')[0]} pi=${piCancelled} | ${await summary(id)}`);
      }
      expect(report('cb-solicitado', outs, (o) => o.startsWith('cb=200 cancelado/emptied_by_chargeback pi=true') && o.endsWith('rows=1 key=true sum=true sent=true'))).toBe(N);
    });

    it('retiro `picking` ya pagado: el contracargo lo cancela y devuelve el envío COMPLETO; N eventos repetidos ⇒ 1 reembolso; 0 retiros vacíos vivos', async () => {
      const outs: string[] = [];
      for (let i = 0; i < N; i++) {
        const w = await world(2);
        const wd = await withdraw(w, 2);
        const id = wd.body.shipmentId as string;
        await payShipment(wd.body.stripe.paymentIntentId, wd.body.breakdown.totalCents);
        const evs = [];
        for (let k = 0; k < 4; k++) evs.push((await dispute(w)).status);
        const live = await h.prisma.shipmentRequest.count({ where: { id, status: { in: ['solicitado', 'picking', 'guia'] } } });
        outs.push(`ev=${evs.join(',')} live=${live} ${await summary(id)}`);
      }
      expect(report('cb-picking', outs, (o) => /^ev=(200,){3}200 live=0 cancelado\/emptied_by_chargeback rows=1 key=true sum=true sent=true$/.test(o))).toBe(N);
    });
  });

  describe('BWA-40/41 monto congelado y fallo de Stripe del faltante', () => {
    it('el faltante reembolsado queda en vuelo, llega el total, Stripe lo rechaza ⇒ `offered` con el `offerCents` original y el reintento lo reembolsa (0 STALE {0})', async () => {
      const { w, id, line } = await missingWorld(3, 1);
      const A = await amount(w.orderId, 1);
      const frozen = await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: line.id } });
      expect(frozen.offerCents).toBe(A);
      const r = await refundMissing(id, line.id, A);
      expect(r.body.missingRefund.state).toBe('refunded');
      const row = await h.prisma.paymentRefund.findFirstOrThrow({ where: { orderId: w.orderId, kind: 'item_delivered' } });
      const full = await fx.acc.fullRefund(w.orderId, { reason: 'qa total con faltante en vuelo' });
      expect(full.status).toBe(201);
      // el total NO cubre la unidad en vuelo
      const totalRow = await h.prisma.paymentRefund.findFirstOrThrow({ where: { orderId: w.orderId, kind: 'order_full' } });
      const order = await h.prisma.order.findUniqueOrThrow({ where: { id: w.orderId } });
      expect(totalRow.amountCents + A).toBeLessThanOrEqual(order.totalCents);
      // Stripe rechazó el reembolso: ya no cuenta contra lo cobrado en el doble
      for (const [pi, list] of h.stripe.refundsByIntent) h.stripe.refundsByIntent.set(pi, list.filter((x) => x.metadata.paymentRefundId !== row.id));
      await h.sendStripeWebhook({ type: 'refund.updated', data: { object: { id: 're_e2e_fail3', object: 'refund', status: 'failed', amount: A, metadata: { paymentRefundId: row.id }, payment_intent: null } } });
      const l = await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: line.id } });
      expect([l.refundState, l.lastAttemptFailed, l.offerCents]).toEqual(['offered', true, A]);
      const again = await refundMissing(id, line.id, A);
      expect([again.status, again.body?.error?.code ?? '', again.body?.missingRefund]).toEqual([201, '', { refundCents: A, state: 'refunded', lastAttemptFailed: false }]);
    });

    it('BWA-41: fallo definitivo ⇒ 201 con `state=offered`, `lastAttemptFailed=true`, el monto original y la fila `failed`', async () => {
      const { w, id, line } = await missingWorld(3, 2);
      const A = await amount(w.orderId, 2);
      h.stripe.refundOutcome = 'definitive';
      const r = await refundMissing(id, line.id, A);
      expect(r.status).toBe(201);
      expect(r.body.missingRefund).toEqual({ refundCents: A, state: 'offered', lastAttemptFailed: true });
      expect(r.body.refunds.map((x: any) => x.status)).toEqual(['failed']);
    });

    it('oferta mixta (N14): el total de un pedido recalcula `offerCents` sin sus unidades; `refund-missing` ofrece solo las del otro', async () => {
      const w1 = await world(1);
      const w2 = await world(1);
      const addr = (await h.prisma.address.findFirst({ where: { userId: w1.c.user.id } })) ?? (await fx.address(w1.c.user.id));
      void addr;
      // un solo cliente con dos pedidos del mismo accesorio: usamos el cliente de w1 para ambos
      const a = w1.a;
      const paid2 = await fx.paid(w1.c, { accessoryLines: [{ accessoryId: a.id, quantity: 1 }] });
      const pl2 = await fx.place(paid2.orderId);
      expect(pl2.status).toBe(200);
      void w2;
      const wd = await fx.withdraw(w1.c.token, { addressId: addr.id, accessories: [{ accessoryId: a.id, quantity: 2 }] });
      expect(wd.status).toBe(201);
      const id = wd.body.shipmentId as string;
      await setStatus(id, 'picking');
      const line = await h.prisma.shipmentVaultAccessoryLine.findFirstOrThrow({ where: { shipmentRequestId: id } });
      expect((await mark(id, line.id, { prepStatus: 'missing', missingQty: 2, missingReason: 'damaged' })).status).toBe(200);
      const both = await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: line.id } });
      const cB = await amount(paid2.orderId, 1);
      const cA = await amount(w1.orderId, 1);
      expect(both.offerCents).toBe(cA + cB);
      await fx.acc.fullRefund(w1.orderId, { reason: 'qa total mixto' });
      const after = await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: line.id } });
      // §2.6i: `offerCents` es informativo (escrito UNA vez al marcar, ⛔ no se reescribe); la oferta VIVA es la del panel/tarjeta/cliente.
      expect([after.refundState, after.offerCents]).toEqual(['offered', cA + cB]);
      // K11 (§2.6i): el monto VIVO es el de las tres vistas — panel, tarjeta de preparación del staff y cliente (sin monto mientras `offered`)
      const panel = await h.api('GET', '/admin/vault-accessory-missing?state=offered&pageSize=100', { token: fx.vp.opToken });
      expect(panel.body.data.find((r: { lineId: string }) => r.lineId === line.id)).toMatchObject({ refundCents: cB, state: 'offered' });
      const pl = await h.api('GET', '/admin/shipments/picking-list', { token: fx.vp.opToken });
      const card = (pl.body.data ?? pl.body.orders ?? pl.body).find((o: any) => o.shipmentId === id);
      expect(card?.vaultAccessoryLines?.find((x: any) => x.id === line.id)?.missingRefund).toMatchObject({ state: 'offered', refundCents: cB });
      const mine = await h.api('GET', `/shipments/${id}`, { token: w1.c.token });
      const cl = (mine.body.vaultAccessoryLines ?? mine.body.shipment?.vaultAccessoryLines ?? []).find((x: any) => x.id === line.id);
      expect(cl).toEqual({ id: line.id, name: expect.any(String), quantity: expect.any(Number), refund: null }); // `_4` §4.1: el cliente no ve la oferta
      const stale = await refundMissing(id, line.id, cA + cB);
      expect(stale.status).toBe(409);
      expect(stale.body.error.details?.refundCents ?? stale.body.error.refundCents).toBe(cB);
      const ok = await refundMissing(id, line.id, cB);
      expect(ok.status).toBe(201);
      expect(ok.body.missingRefund).toEqual({ refundCents: cB, state: 'refunded', lastAttemptFailed: false });
    });

    it('BWA-43 (N=10): faltante de dos pedidos con rechazo de UNA fila — la buena se queda, la línea queda offered con lo pendiente y el reintento reembolsa solo esa', async () => {
      h.stripe.refundOutcome = 'ok';
      let ok = 0;
      const N = 10;
      for (let i = 0; i < N; i++) {
        const w1 = await world(1);
        const paid2 = await fx.paid(w1.c, { accessoryLines: [{ accessoryId: w1.a.id, quantity: 1 }] });
        expect((await fx.place(paid2.orderId)).status).toBe(200);
        const addr = (await h.prisma.address.findFirst({ where: { userId: w1.c.user.id } })) ?? (await fx.address(w1.c.user.id));
        const wd = await fx.withdraw(w1.c.token, { addressId: addr.id, accessories: [{ accessoryId: w1.a.id, quantity: 2 }] });
        const id = wd.body.shipmentId as string;
        await setStatus(id, 'picking');
        const line = await h.prisma.shipmentVaultAccessoryLine.findFirstOrThrow({ where: { shipmentRequestId: id } });
        expect((await mark(id, line.id, { prepStatus: 'missing', missingQty: 2, missingReason: 'damaged' })).status).toBe(200);
        const a1 = await amount(w1.orderId, 1);
        const a2 = await amount(paid2.orderId, 1);
        expect((await refundMissing(id, line.id, a1 + a2)).body.missingRefund.state).toBe('refunded');
        const rows = await h.prisma.paymentRefund.findMany({ where: { idempotencyKey: { startsWith: 'vacc-wmissing:' }, orderId: { in: [w1.orderId, paid2.orderId] } }, orderBy: { id: 'asc' } });
        expect(rows).toHaveLength(2);
        const fail = (rid: string, amt: number) => h.sendStripeWebhook({ type: 'refund.updated', data: { object: { id: `re_e2e_b43_${i}_${rid}`, object: 'refund', status: 'failed', amount: amt, metadata: { paymentRefundId: rid }, payment_intent: null } } });
        await fail(rows[0].id, rows[0].amountCents);
        const l = await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: line.id } });
        // la fila buena SE QUEDA; la línea vuelve a offered con lo pendiente (la asignación de la fila fallida)
        const good = await h.prisma.paymentRefund.findUniqueOrThrow({ where: { id: rows[1].id } });
        expect(good.status).not.toBe('failed');
        expect([l.refundState, l.lastAttemptFailed]).toEqual(['offered', true]); // §2.6i: `offerCents` no se reescribe; el pendiente se ve en el panel (siguiente línea)
        const panel = await h.api('GET', '/admin/vault-accessory-missing?state=offered&pageSize=100', { token: fx.vp.opToken });
        expect(panel.body.data.find((r: { lineId: string }) => r.lineId === line.id)).toMatchObject({ refundCents: rows[0].amountCents, state: 'offered', lastAttemptFailed: true });
        // Stripe real no cuenta un reembolso `failed` contra lo cobrado: el doble de prueba tampoco debe
        for (const [pi, list] of h.stripe.refundsByIntent) h.stripe.refundsByIntent.set(pi, list.filter((r) => r.metadata?.paymentRefundId !== rows[0].id));
        // reintento: solo la asignación sin fila viva; nunca REFUND_NOT_RETRYABLE
        const retry = await refundMissing(id, line.id, rows[0].amountCents);
        expect(retry.status).toBe(201);
        expect(retry.body.missingRefund).toEqual({ refundCents: rows[0].amountCents, state: 'refunded', lastAttemptFailed: false });
        const all = await h.prisma.paymentRefund.findMany({ where: { idempotencyKey: { startsWith: 'vacc-wmissing:' }, orderId: { in: [w1.orderId, paid2.orderId] } } });
        const live = all.filter((r) => r.status !== 'failed');
        if (all.length === 3 && live.length === 2 && live.reduce((n, r) => n + r.amountCents, 0) === a1 + a2 && new Set(all.map((r) => r.idempotencyKey)).size === 3 && JSON.stringify(retry.body).indexOf('REFUND_NOT_RETRYABLE') < 0) ok += 1;
      }
      expect({ ok, N }).toEqual({ ok: N, N });
    });

    it('M2b: el CAS `returnedAt IS NULL` de la LÍNEA — si otro la devolvió entre la lectura y la marca, no se repone dos veces', async () => {
      const w = await world(3);
      const wd = await withdraw(w, 2);
      const id = wd.body.shipmentId as string;
      const custodyNow = async () => (await fx.accessoryItems(w.orderId)).reduce((n, i) => n + i.custodyQty, 0);
      expect(await custodyNow()).toBe(1);
      let raced = 0;
      const out = await h.prisma.$transaction(async (tx) => {
        const racing = new Proxy(tx, {
          get(target, prop) {
            const v = Reflect.get(target, prop);
            if (prop !== 'shipmentVaultAccessoryLine') return typeof v === 'function' ? v.bind(target) : v;
            return new Proxy(v as object, {
              get(t3, p3) {
                const f = Reflect.get(t3, p3) as (...a: unknown[]) => unknown;
                if (p3 !== 'findMany') return f.bind(t3);
                return async (...args: unknown[]) => {
                  const rows = await f.apply(t3, args);
                  raced += 1;
                  await h.prisma.shipmentVaultAccessoryLine.updateMany({ where: { shipmentRequestId: id, returnedAt: null }, data: { returnedAt: new Date() } });
                  return rows;
                };
              },
            });
          },
        }) as typeof tx;
        return returnWithdrawnToCustody(racing, id, new Date());
      });
      expect(raced).toBeGreaterThan(0);
      expect(out.units).toBe(0);
      expect(await custodyNow()).toBe(1);
    });
  });
});
