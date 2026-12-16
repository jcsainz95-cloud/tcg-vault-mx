/**
 * §BOVEDA-WA-ACC_4 §4.5f / BWA-94 / BWA-95: el aviso al cliente de un reembolso (AV-12) es NEUTRO (texto exacto del contrato) y
 * ninguna variante nombra faltante/reposición/«todo»; AV-14 sin `withdrawal` tampoco dice «reponer».
 */
import { ManualRefundService } from '../src/modules/payments/refunds/manual-refund.service';
import { manualRefundAnnouncedTemplate, refundNoticeTemplate, type Av12Params } from '../src/modules/payments/refunds/mail/refund-notice.templates';

const base: Av12Params = { reference: '1042', orderNumber: '1042', orderId: 'o1', cards: [{ name: 'Charizard', setName: 'Base', reason: 'not_found', amountCents: 12345 }], nothingShips: false, variant: 'item_missing', totalCents: 12345 };
const BAD = /falt|repon|reemplaz|todo|no pudimos|no sali|replac|missing|in full|everything|could not/i;

describe('AV-12 neutro (§4.5f, BWA-94/95)', () => {
  const variants: Av12Params[] = [
    base,
    { ...base, nothingShips: true },
    { ...base, variant: 'case_refund' },
    { ...base, variant: 'case_refund', nothingShips: true },
    { ...base, viaSpei: true },
  ];
  it.each(variants.map((v, i) => [i, v] as const))('variante %i: ES y EN con el texto exacto y sin palabras de faltante (N=5×2)', (_i, v) => {
    const es = refundNoticeTemplate(v, 'es');
    const en = refundNoticeTemplate(v, 'en');
    expect(es.subject).toContain('Reembolso de tu pedido #1042');
    expect(es.text).toContain('Te reembolsamos MX$123.45 de tu pedido #1042.');
    expect(en.subject).toContain('Refund for your order #1042');
    expect(en.text).toContain('We refunded MX$123.45 of your order #1042.');
    for (const m of [es, en]) {
      expect(m.subject).not.toMatch(BAD);
      expect(m.text).not.toMatch(BAD);
      expect(m.html.replace(/<style[\s\S]*?<\/style>/g, '')).not.toMatch(BAD);
      expect(m.text).not.toContain('Charizard');
    }
  });
  it('AV-14 sin `withdrawal` ya no dice «reponer»', () => {
    for (const l of ['es', 'en']) expect(manualRefundAnnouncedTemplate({ transferCents: 100, cardCents: 0, clabeMasked: null }, l).text).not.toMatch(/repon|replace/i);
  });
});

describe('AV-14 de reposición no sale al cliente (§4.5f, BWA-95)', () => {
  const mk = (source: string) => {
    const sent: unknown[] = [];
    const prisma = {
      manualRefund: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue([
          { id: 'm1', source, customerUserId: 'u1', amountCents: 5000, deliveredReason: 'not_arrived', paymentRefund: null, replacementCase: { refund: null }, shipmentItem: { shipmentRequestId: 'S1', inventoryItem: { productType: 'raw', card: { name: 'Pika' } } } },
        ]),
      },
      user: { findUnique: jest.fn().mockResolvedValue({ email: 'c@x.mx', locale: 'es', anonymizedAt: null }) },
      kycProfile: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const svc = new ManualRefundService(prisma as never, { tryDecryptOptional: () => ({ value: null }) } as never, {} as never, { send: async (m: unknown) => void sent.push(m) } as never);
    return { svc, sent };
  };
  it.each(['case_excess', 'stripe_failed'])('source %s ⇒ 0 correos (N=10 llamadas)', async (src) => {
    const { svc, sent } = mk(src);
    for (let i = 0; i < 10; i++) await svc.notifyAnnounced(['m1']);
    expect(sent).toHaveLength(0);
  });
  it('withdrawal_delivered (entrega, permitido) sí sale', async () => {
    const { svc, sent } = mk('withdrawal_delivered');
    await svc.notifyAnnounced(['m1']);
    expect(sent).toHaveLength(1);
  });
});
