/**
 * §NETO-VENDEDOR §1 — `sellerDepositOf`, la función pura: las puertas (estado, oferta), el borde del vencimiento y los
 * totales de una solicitud pagada. Lo que pasa por HTTP está en `integration/neto-vendedor.e2e-spec.ts`.
 */
import { sellerDepositOf, SellerDepositLine } from '../src/modules/buylist/buylist-payout';
import { revisionCutoff } from '../src/modules/buylist/buylist-flujo-dto';

const NOW = new Date('2027-01-05T12:00:00Z');

const line = (over: Partial<SellerDepositLine> = {}): SellerDepositLine => ({
  id: 'a',
  offerDecision: 'buy',
  itemStatus: 'cotizada',
  offeredPriceCents: 50_000,
  approvedPriceCents: null,
  revisionState: null,
  revisedPriceCents: null,
  revisionProposedAt: null,
  rejectionCode: null,
  ...over,
});
const pending = (proposedAt: Date | null) =>
  line({ itemStatus: 'ajustada', revisionState: 'pending', revisedPriceCents: 40_000, revisionProposedAt: proposedAt });

type Row = Parameters<typeof sellerDepositOf>[0];
const row = (over: Partial<Row> = {}): Row => ({
  status: 'verificacion',
  offerState: 'sent',
  closedAt: null,
  payoutNetCents: null,
  approvedTotalCents: null,
  offerGrossCents: 50_000,
  quotedTotalCents: 50_000,
  offerShippingFeeCents: 18_000,
  lines: [line()],
  ...over,
});

describe('§NETO-VENDEDOR — sellerDepositOf', () => {
  it.each(['aceptada', 'en_transito', 'recibida', 'verificacion', 'aprobada'] as const)('con oferta enviada y sin pagar (%s) hay depósito', (status) => {
    expect(sellerDepositOf(row({ status }), NOW).deposit).toEqual({
      state: 'estimated',
      grossCents: 50_000,
      shippingFeeCents: 18_000,
      netCents: 32_000,
      pendingRevision: false,
    });
  });

  it.each(['cotizada', 'ofertada', 'rechazada', 'abandonada', 'expirada'] as const)('%s ⇒ `null`', (status) => {
    const out = sellerDepositOf(row({ status }), NOW);
    expect([out.deposit, out.depositCentsByItemId.size]).toEqual([null, 0]);
  });

  it.each([null, 'pending_authorization', 'cancelled'])('oferta %s ⇒ `null`', (offerState) => {
    expect(sellerDepositOf(row({ offerState }), NOW).deposit).toBeNull();
  });

  it.each([
    ['justo en el corte', 0, 'vencida'],
    ['un milisegundo antes de vencer', 1, 'viva'],
  ] as const)('baja %s ⇒ %s', (_n, ms, outcome) => {
    const out = sellerDepositOf(row({ lines: [pending(new Date(revisionCutoff(NOW).getTime() + ms))] }), NOW);
    const dead = outcome === 'vencida';
    expect([out.deposit!.grossCents, out.deposit!.pendingRevision, [...out.expiredItemIds]]).toEqual([
      dead ? 0 : 40_000,
      !dead,
      dead ? ['a'] : [],
    ]);
  });

  it('una solicitud cerrada no da por vencida ninguna baja: el barrido tampoco la sella', () => {
    const lines = [pending(new Date('2026-01-01T00:00:00Z'))];
    expect(sellerDepositOf(row({ status: 'rechazada', closedAt: NOW, lines }), NOW).expiredItemIds.size).toBe(0);
  });

  it('no muta las líneas que recibe', () => {
    const lines = [pending(new Date('2026-01-01T00:00:00Z')), line({ id: 'b', itemStatus: 'aprobada', revisionState: 'accepted', revisedPriceCents: 40_000, approvedPriceCents: 50_000 })];
    const before = JSON.stringify(lines);
    sellerDepositOf(row({ lines }), NOW);
    expect(JSON.stringify(lines)).toBe(before);
  });

  it('una línea `skip` suma 0', () => {
    const out = sellerDepositOf(row({ lines: [line(), line({ id: 'b', offerDecision: 'skip', offeredPriceCents: null })] }), NOW);
    expect([...out.depositCentsByItemId]).toEqual([['a', 50_000], ['b', 0]]);
  });

  it('pagada: no exige oferta, y `skip` o rechazada con precio guardado no suman', () => {
    const out = sellerDepositOf(
      row({
        status: 'pagada',
        offerState: null,
        offerShippingFeeCents: null,
        approvedTotalCents: 50_000,
        payoutNetCents: 50_000,
        lines: [
          line({ offerDecision: null, itemStatus: 'aprobada', approvedPriceCents: 50_000 }),
          line({ id: 'b', offerDecision: 'skip', itemStatus: 'aprobada', approvedPriceCents: 7_000 }),
          line({ id: 'c', itemStatus: 'rechazada', approvedPriceCents: 9_000 }),
        ],
      }),
      NOW,
    );
    expect(out.deposit).toEqual({ state: 'paid', grossCents: 50_000, shippingFeeCents: 0, netCents: 50_000, pendingRevision: false });
    expect([...out.depositCentsByItemId]).toEqual([['a', 50_000], ['b', 0], ['c', 0]]);
  });
});
