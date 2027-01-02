/** §CREDITO-TIENDA — lo que las pantallas y correos leen ya separado por vía (el front no resta). */
import { sellOfferReminderTemplate } from '../src/modules/buylist/buylist-mail.templates';
import { sellStoreCreditOf } from '../src/modules/buylist/buylist-store-credit';
import { RefundLedgerService } from '../src/modules/payments/refunds/refund-ledger.service';
import { addRefund, emptyAcc, finish } from '../src/modules/sales-analytics/sales-figures';

const line = { id: 'a', offerDecision: 'buy', itemStatus: 'cotizada', productType: 'raw', creditCapMarketCents: null, offeredPriceCents: 700, approvedPriceCents: null };
const row = (over: Record<string, unknown> = {}) => ({ status: 'aceptada', offerState: 'sent', storeCreditBonusPct: 10, payoutMethod: 'spei' as const, offerShippingFeeCents: 180, ...over });

describe('cannotChooseReason', () => {
  const of = (over: Record<string, unknown>) => sellStoreCreditOf(row(over), [line], true)!;
  it('null si puede elegir; `locked` con la CLABE revelada; `settled` si ya se pagó (gana a `locked`)', () => {
    expect(of({})).toMatchObject({ canChoose: true, cannotChooseReason: null });
    expect(of({ payoutLockedAt: new Date() })).toMatchObject({ canChoose: false, cannotChooseReason: 'locked' });
    expect(of({ paidAt: new Date(), payoutLockedAt: new Date() })).toMatchObject({ canChoose: false, cannotChooseReason: 'settled' });
    expect(of({ status: 'pagada', payoutMethod: 'store_credit', payoutCreditNetCents: 590, payoutCreditGrossCents: 770 })).toMatchObject({
      canChoose: false,
      cannotChooseReason: 'settled',
    });
  });
});

describe('PaymentRefundDTO.cardCents', () => {
  const dto = (creditCents: number | null) =>
    RefundLedgerService.toDto({ amountCents: 1000, creditCents, createdAt: new Date() } as never, null);
  it('es lo que no es crédito', () => {
    expect(dto(300)).toMatchObject({ amountCents: 1000, creditCents: 300, cardCents: 700 });
    expect(dto(null)).toMatchObject({ creditCents: 0, cardCents: 1000 });
  });
});

describe('byChannel del reporte de ventas', () => {
  const channels = (rows: { channel: 'card' | 'spei' | 'credit'; amountCents: number; creditCents: number }[]) => {
    const acc = emptyAcc();
    for (const r of rows) addRefund(acc, { ...r, netCents: r.amountCents } as never);
    return finish(acc).refunds;
  };
  it('sin crédito, las mismas cifras de siempre y `credit` en cero', () => {
    const out = channels([{ channel: 'card', amountCents: 500, creditCents: 0 }, { channel: 'spei', amountCents: 200, creditCents: 0 }]);
    expect(out).toMatchObject({ count: 2, amountCents: 700 });
    expect(out.byChannel).toEqual({ card: { count: 1, amountCents: 500 }, spei: { count: 1, amountCents: 200 }, credit: { count: 0, amountCents: 0 } });
  });
  it('fila mixta se parte; la 100 % crédito y la sin fila (también su reversa) no tocan tarjeta ni SPEI', () => {
    const out = channels([
      { channel: 'card', amountCents: 1000, creditCents: 300 },
      { channel: 'card', amountCents: 400, creditCents: 400 },
      { channel: 'spei', amountCents: 900, creditCents: 100 },
      { channel: 'credit', amountCents: 250, creditCents: 250 },
      { channel: 'credit', amountCents: -250, creditCents: -250 },
    ]);
    expect(out).toMatchObject({ count: 5, amountCents: 2300 });
    expect(out.byChannel).toEqual({ card: { count: 1, amountCents: 700 }, spei: { count: 1, amountCents: 800 }, credit: { count: 4, amountCents: 800 } });
  });
});

describe('recordatorio de oferta', () => {
  const mail = (creditNetCents: number | null, locale = 'es') =>
    sellOfferReminderTemplate(
      { kind: 'accept', folio: 'BL-1', buyLineCount: 1, netCents: 52000, creditNetCents, deadlineAt: new Date('2027-01-05T18:00:00Z'), carrier: null, trackingNumber: null },
      'Ana',
      locale,
    );
  it.each([
    ['es', 'POR TRANSFERENCIA: $520.00', 'CRÉDITO EN TIENDA: $590.00', 'SE TE DEPOSITAN'],
    ['en', 'BY BANK TRANSFER: MX$520.00', 'STORE CREDIT: MX$590.00', 'DEPOSITED TO YOU'],
  ])('%s: con crédito van las dos cantidades y no se afirma un depósito', (locale, cash, credit, deposit) => {
    const m = mail(59000, locale);
    for (const body of [m.text, m.html]) {
      expect(body).not.toContain(deposit);
      expect(body).toContain('$590.00');
    }
    expect(m.text).toContain(cash);
    expect(m.text).toContain(credit);
  });
  it('sin crédito, igual que siempre', () => {
    expect(mail(null).text).toContain('SE TE DEPOSITAN: $520.00');
  });
});
