/**
 * §LECTURA-2 lote D §7 — el supuesto del que depende `porPagarCents`: TODA solicitud pagable (`isPayableSellRequestWithItems`, o
 * `aprobada` por la vía heredada) tiene un neto DEFINITIVO en `projectPayoutNetCents`. Barrido exhaustivo de dos líneas.
 */
import { SellItemStatus, SellRequestStatus } from '@prisma/client';
import { isPayableSellRequestWithItems } from '../src/common/sell-request-states';
import { projectPayoutNetCents } from '../src/modules/buylist/buylist-payout';

describe('§LECTURA-2 lote D: pagable ⇒ isFinal', () => {
  const at = new Date('2026-01-01T00:00:00.000Z');
  const lines = Object.values(SellItemStatus).flatMap((itemStatus) =>
    ([null, 'buy', 'skip'] as const).flatMap((offerDecision) =>
      ([null, 'pending', 'accepted', 'declined', 'expired'] as const).flatMap((revisionState) =>
        ([null, 'not_received'] as const).map((rejectionCode) => ({ itemStatus, offerDecision, revisionState, rejectionCode, offeredPriceCents: 100, approvedPriceCents: null, revisedPriceCents: 50 })),
      ),
    ),
  );

  it('ciclo de oferta (offerSentAt) y fuera de él (sin líneas `buy`): ninguna pagable queda con neto provisional', () => {
    let payable = 0;
    const bad: unknown[] = [];
    for (const status of Object.values(SellRequestStatus)) {
      for (const offerSentAt of [at, null]) {
        const sr = { status, receivedAt: at, verifiedAt: at, approvedTotalCents: 100, offerSentAt };
        for (const a of lines) {
          for (const b of lines) {
            // Sin oferta enviada no hay líneas `buy` en una solicitud recibida (cancelar las limpia).
            if (offerSentAt == null && (a.offerDecision === 'buy' || b.offerDecision === 'buy')) continue;
            const items = [{ id: 'a', ...a }, { id: 'b', ...b }];
            if (!isPayableSellRequestWithItems(sr, items)) continue;
            payable += 1;
            if (!projectPayoutNetCents({ lines: items, offerShippingFeeCents: 0, legacy: { ...sr, offerGrossCents: null, quotedTotalCents: 100, offerShippingFeeCents: 0 } }).isFinal) bad.push([status, offerSentAt, a, b]);
          }
        }
      }
    }
    expect(payable).toBeGreaterThan(1000);
    expect(bad.slice(0, 3)).toEqual([]);
  });
});
