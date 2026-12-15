/**
 * §BOVEDA-WA-ACC_4 §4.5a (QA R4 → R5, BWA-93), contra Postgres REAL, por HTTP.
 *  Cierre por faltante sin `order_remaining` (resto 0) y caso mixto: sin dinero `succeeded` el cliente ve «en preparación».
 */
import { Prisma } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { ShipPrepDb } from './helpers/ship-prep-db';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { RefundLedgerService } from '../../src/modules/payments/refunds/refund-ledger.service';
import { OrderAccessTokenService } from '../../src/modules/orders/order-access-token.service';

const RUN = `r5${Date.now().toString(36)}`;
/** BWA-84 (R4): ninguna clave `missing*` ni `byTransferCents` en el cuerpo del cliente, a toda profundidad (ni en 0). */
const badKeys = (b: unknown, path = ''): string[] =>
  b && typeof b === 'object'
    ? Object.entries(b as Record<string, unknown>).flatMap(([k, v]) => [...(/^missing|byTransferCents/i.test(k) ? [`${path}.${k}`] : []), ...badKeys(v, `${path}.${k}`)])
    : [];
const ST = ['requested', 'submitted', 'failed'] as const;

describe('§BOVEDA-WA-ACC_4 §4.5a/§4.5f — espejo R5 (Postgres real)', () => {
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

  const refundData = (o: { kind: 'item_missing' | 'order_remaining' | 'shipment_fee'; status: string; orderId?: string; orderItemId?: string; shipmentItemId?: string; shipmentRequestId?: string; amountCents: number }): Prisma.PaymentRefundUncheckedCreateInput => {
    seq += 1;
    const { status, ...rest } = o;
    return {
      idempotencyKey: `r5:${RUN}:${seq}`, ...rest, status: status as 'requested', missingReason: 'not_found' as const,
      merchandiseCents: o.amountCents, merchandiseIvaCents: 0, shippingCents: 0, shippingIvaCents: 0, processingFeeCents: 0,
      requestedByUserId: db.operatorId, requestedByRole: 'vault_operator' as const,
      ...(status === 'requested' ? {} : { stripeRefundId: `re_${RUN}_${seq}`, submittedAt: new Date() }),
      ...(status === 'succeeded' ? { succeededAt: new Date() } : {}),
      ...(status === 'failed' ? { failedAt: new Date(), failureCode: 'x' } : {}),
    };
  };

  /**
   * Directo con TODAS las cartas faltantes y el envío `cancelado`. `mode='zero'`: resto 0 (sin fila `order_remaining`; los
   * `item_missing` suman el total); `mode='mixed'`: `order_remaining` `succeeded` + `item_missing` en `st`.
   */
  async function allMissing(mode: 'zero' | 'mixed', st: (typeof ST)[number] | 'succeeded', tag: string) {
    const u = await db.mkUser(`R5-${tag}`);
    const tok = await db.loginCustomer(u.email!);
    const d = await db.mkDirect({ userId: u.id, guestEmail: null });
    await h.prisma.shipmentRequest.update({ where: { id: d.shipment.id }, data: { userId: u.id, status: 'cancelado' } });
    for (const it of d.shipment.items) await h.prisma.shipmentItem.update({ where: { id: it.id }, data: { prepStatus: 'missing', prepMarkedAt: new Date(), prepMarkedByUserId: db.operatorId, missingReason: 'not_found' } });
    const sum = d.orderItems.reduce((a, o) => a + o.unitPriceCents, 0);
    for (const [i, oi] of d.orderItems.entries()) {
      const amt = mode === 'zero' && i === d.orderItems.length - 1 ? d.order.totalCents - (sum - oi.unitPriceCents) : oi.unitPriceCents;
      await h.prisma.paymentRefund.create({ data: refundData({ kind: 'item_missing', status: st, orderId: d.order.id, orderItemId: oi.id, shipmentItemId: d.shipment.items.find((x) => x.inventoryItemId === oi.inventoryItemId)!.id, amountCents: amt }) });
    }
    if (mode === 'mixed') await h.prisma.paymentRefund.create({ data: refundData({ kind: 'order_remaining', status: 'succeeded', orderId: d.order.id, amountCents: d.order.totalCents - sum }) });
    return { u, tok, d };
  }

  describe('§4.5a / BWA-93 — cierre sin `order_remaining` (resto 0) y caso mixto ⇒ «en preparación»', () => {
    for (const mode of ['zero', 'mixed'] as const) {
      it(`${mode}: N=12 (requested|submitted|failed): pedido, lista, envío e invitado dicen preparando; 0 envíos cancelados; líneas \`ready\`; con TODO \`succeeded\` «Reembolsado»`, async () => {
        for (let i = 0; i < 12; i++) {
          const { tok, d } = await allMissing(mode, ST[i % 3], `${mode}${i}`);
          const o = (await db.clientOrder(d.order.id, tok)).body;
          expect(badKeys(o)).toEqual([]);
          expect(o.publicStatus).toBe('preparando');
          expect(o.shipments.map((s: { status: string }) => s.status)).toEqual(['picking']);
          expect(o.shipments[0]).not.toHaveProperty('cancelReason');
          expect(o.shipments[0]).not.toHaveProperty('cancelLabel');
          expect(o.shipment.status).toBe('picking');
          expect(o.items.every((x: { lineStatus: string }) => x.lineStatus === 'ready')).toBe(true);
          expect(JSON.stringify(o)).not.toMatch(/cancelado/);
          const l = (await db.clientOrders(tok)).body.data.find((x: { id: string }) => x.id === d.order.id);
          expect(l.publicStatus).toBe('preparando');
          const s = (await db.clientShipment(d.shipment.id, tok)).body;
          expect(badKeys(s)).toEqual([]);
          expect(s.status).toBe('picking');
          expect(s.cancelReason).toBeNull();
          const ls = (await h.api('GET', '/shipments', { token: tok })).body.data.find((x: { id: string }) => x.id === d.shipment.id);
          expect(ls.status).toBe('picking');
          const { clear } = await h.app.get(OrderAccessTokenService).issue(d.order.id);
          expect((await db.guestTrack(clear)).body.status).toBe('preparando');
        }
        const { tok, d } = await allMissing(mode, 'submitted', `${mode}-ok`);
        await h.prisma.paymentRefund.updateMany({ where: { orderId: d.order.id }, data: { status: 'succeeded', succeededAt: new Date() } });
        const o = (await db.clientOrder(d.order.id, tok)).body;
        expect(o.publicStatus).toBe('reembolsado');
        expect(o.shipments[0]).toMatchObject({ status: 'cancelado', cancelLabel: 'Cancelado' });
        expect(o.items.every((x: { lineStatus: string }) => x.lineStatus === 'refunded')).toBe(true);
        expect((await db.clientShipment(d.shipment.id, tok)).body.status).toBe('cancelado');
        const l = (await db.clientOrders(tok)).body.data.find((x: { id: string }) => x.id === d.order.id);
        expect(l.publicStatus).toBe('reembolsado');
        // el panel NO cambia con un reembolso en curso (BWA-87)
        const w = await allMissing(mode, 'submitted', `${mode}-panel`);
        const a = (await h.api('GET', `/admin/orders/${w.d.order.id}`, { token: db.adminToken })).body;
        expect(JSON.stringify(a)).toMatch(/cancelado/);
      });
    }
  });

  describe('§4.5f / BWA-94 + BWA-95 — AV-12 solo con `succeeded`, neutro, una vez por reembolso', () => {
    it('N=12: 0 correos con requested|submitted|failed; al pasar a `succeeded` UNO por reembolso con el texto exacto (ES/EN), sin faltante/reponer/«todo»; reintentos no duplican', async () => {
      const bandeja: MailMessage[] = [];
      const spy = jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (m: MailMessage) => {
        bandeja.push(m);
        return {};
      });
      const ledger = h.app.get(RefundLedgerService);
      const BAD = /falt|repon|reemplaz|todo|no pudimos|no sali|replac|missing|in full|everything|could not/i;
      try {
        for (let i = 0; i < 12; i++) {
          bandeja.length = 0;
          const { d } = await allMissing('zero', ST[i % 3], `av${i}`);
          const rows = await h.prisma.paymentRefund.findMany({ where: { orderId: d.order.id } });
          await h.prisma.order.update({ where: { id: d.order.id }, data: { locale: i % 2 ? 'en' : 'es' } });
          await ledger.notifyCustomer(rows.map((r) => r.id));
          expect(bandeja).toHaveLength(0);
          // una fila `failed` no pasa a `succeeded` por sí sola (acción humana): 0 correos; las demás, UNO por reembolso
          const want = ST[i % 3] === 'failed' ? 0 : rows.length;
          for (const r of rows) await ledger.onRefundUpdated({ id: `re_${r.id}`, status: 'succeeded', metadata: { paymentRefundId: r.id } });
          expect(bandeja).toHaveLength(want);
          for (const r of rows) await ledger.onRefundUpdated({ id: `re_${r.id}`, status: 'succeeded', metadata: { paymentRefundId: r.id } });
          await ledger.notifyCustomer(rows.map((r) => r.id));
          expect(bandeja).toHaveLength(want);
          const en = i % 2 === 1;
          for (const m of bandeja) {
            expect(m.text).toContain(en ? 'We refunded MX$' : 'Te reembolsamos MX$');
            expect(`${m.subject}\n${m.text}`).not.toMatch(BAD);
          }
        }
      } finally {
        spy.mockRestore();
      }
    });
  });
});
