/**
 * card-show-buzon-interno.spec.ts — §CARDSHOW-PUERTA §11.7 (CSP-S5): UN solo filtro del buzón interno en los correos del Card
 * Show, y ninguno de los correos internos sale a un buzón `@jakomi.mx` (tercero). Buzones inventados.
 */
import { readFileSync } from 'fs';
import { CardShowMailService } from '../src/modules/card-show/card-show-mail.service';

describe('§11.7 CSP-S5: buzón interno', () => {
  it('el patrón del buzón de terceros está escrito UNA vez en el servicio de correo del Card Show', () => {
    const source = readFileSync(`${__dirname}/../src/modules/card-show/card-show-mail.service.ts`, 'utf8');
    expect(source.split('jakomi\\.mx').length - 1).toBe(1);
  });

  it.each([
    ['ventas@interno.invalid, aviso@jakomi.mx, x@sub.JAKOMI.mx', 'ventas@interno.invalid'],
    ['aviso@jakomi.mx', 'omision'],
  ])('con «%s» los cinco correos internos van a %s, sin copia', async (configured, expected) => {
    const sent: { to: string; cc?: unknown }[] = [];
    const port = { send: jest.fn(async (m: { to: string; cc?: unknown }) => (sent.push(m), {})) };
    const config = { get: (name: string) => (name === 'CARD_SHOW_INTERNAL_RECIPIENTS' ? configured : undefined) };
    const mail = new CardShowMailService(port as never, {} as never, config as never);
    const to = expected === 'omision' ? (mail as unknown as { ownInbox(): string }).ownInbox() : expected;
    await mail.sendMoneyAlert({ kind: 'payment_without_order', orderId: 'o', amountCents: 100, paymentIntentId: 'p' }, 'a');
    await mail.sendTicketWithoutDayAlert('t', 'CS-000001');
    await mail.sendBackupList({ dayId: 'd', date: '2033-04-16', eventName: 'E', rows: [] });
    await mail.sendCashCut({ cutId: 'c', date: '2033-04-16', eventName: 'E', seq: 1, expectedCents: 1, countedCents: 1, diffCents: 0, closedByName: 'Caja', note: null, byDevice: [] });
    await mail.sendCashCutOpen({ dayId: 'd', date: '2033-04-16', eventName: 'E', expectedCents: 1, cashOrders: 1 });
    expect(sent.map((m) => [m.to, m.cc])).toEqual(Array(5).fill([to, undefined]));
    expect(to).not.toMatch(/jakomi/i);
  });
});
