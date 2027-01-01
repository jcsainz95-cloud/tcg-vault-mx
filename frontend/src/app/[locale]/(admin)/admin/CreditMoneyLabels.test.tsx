import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import { resetMockM4Ship } from '@/lib/mock/m4-ship';
import { mockAdminBuylist, mockAdminBuylistDTO } from '@/lib/mock/fixtures';
import type { AdminBuylistDTO, AdminOrderDTO, AdminOrderDetailDTO, ManualRefundDTO, PaymentRefundDTO } from '@/types/contract';
import { M3OrderDetailView } from './m3/[orderId]/M3OrderDetailView';
import { RefundOrderDialog } from './m3/RefundOrderDialog';
import { ManualRefundDetailView } from './manual-refunds/[id]/ManualRefundDetailView';
import { SpeiPayModal } from './m5/BuylistFlowParts';

/**
 * §CREDITO-TIENDA · gate C1 / CT-2 / SC-1: con crédito, el panel no presenta el total como dinero a tarjeta o SPEI.
 * Las cifras de las pruebas son arbitrarias (no suman entre sí por cálculo de pantalla: la pantalla no calcula).
 */
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  vi.restoreAllMocks();
  resetMockM4Ship();
  window.localStorage.setItem('tcg.role', 'super_admin');
});

const FAILED: PaymentRefundDTO = {
  id: 'pr-x1', kind: 'case_refund', status: 'failed', amountCents: 40_000, creditCents: 22_200, missingReason: null,
  requestedAt: '2026-09-02T10:00:00Z', requestedBy: { userId: 'u-sa1', name: 'Dueño', role: 'super_admin' },
  submittedAt: null, succeededAt: null, failedAt: '2026-09-02T10:01:00Z', failureCode: 'x',
};
const ALL_CREDIT: PaymentRefundDTO = { ...FAILED, id: 'pr-x2', kind: 'order_full', status: 'succeeded', amountCents: 35_200, creditCents: 35_200 };

const DETAIL = {
  id: 'ord-7101', userId: 'u-701', orderNumber: 'TCG-007101', status: 'settled',
  breakdown: {
    subtotalCents: 40_000, ivaCents: 5_517, ivaRatePct: 16, processingFeeCents: 0, shippingFeeCents: 0,
    totalCents: 40_000, currency: 'MXN', priceConvention: 'IVA_INCLUSIVE', ivaIncluded: true,
  },
  items: [],
  fulfillmentMode: 'vault',
  createdAt: '2026-09-01T10:00:00Z',
  settledAt: '2026-09-01T10:02:00Z',
  fullRefundReview: null,
  refunds: [FAILED, ALL_CREDIT],
  refundedCents: 35_200,
  storeCredit: { appliedCents: 35_200, cardCents: 4_800 },
} as unknown as AdminOrderDetailDTO;

describe('C1 · detalle del pedido en el panel', () => {
  it('con crédito no dice «Devuelto por Stripe», y cada fila dice qué parte es crédito', async () => {
    vi.spyOn(api, 'getAdminOrder').mockResolvedValue(structuredClone(DETAIL));
    renderWithProviders(<M3OrderDetailView orderId="ord-7101" />, 'es');
    expect(await screen.findByText(/Devuelto: MX\$352\.00 \(incluye crédito\)/)).toBeInTheDocument();
    expect(screen.queryByText(/Devuelto por Stripe/)).toBeNull();
    const all = screen.getByTestId('m3-refund-pr-x2');
    expect(all).toHaveTextContent('abonado como crédito');
    expect(all).not.toHaveTextContent('aceptado por Stripe');
    expect(all).toHaveTextContent('Todo (MX$352.00) es crédito en tienda');
    expect(screen.getByTestId('m3-refund-pr-x1')).toHaveTextContent('De ese total, MX$222.00 es crédito');
  });

  it('sin crédito, el texto de siempre', async () => {
    vi.spyOn(api, 'getAdminOrder').mockResolvedValue({ ...structuredClone(DETAIL), refunds: [{ ...FAILED, creditCents: 0 }], storeCredit: null });
    renderWithProviders(<M3OrderDetailView orderId="ord-7101" />, 'es');
    expect(await screen.findByText(/Devuelto por Stripe: MX\$352\.00/)).toBeInTheDocument();
    expect(screen.queryByTestId('credit-of-total')).toBeNull();
  });

  it('con `refundTotals` y `cardCents`: las dos cifras del servidor, sin «incluye crédito»', async () => {
    vi.spyOn(api, 'getAdminOrder').mockResolvedValue({
      ...structuredClone(DETAIL),
      refunds: [{ ...FAILED, cardCents: 17_800 }],
      refundTotals: { cardCents: 1_100, creditCents: 2_200 },
    });
    renderWithProviders(<M3OrderDetailView orderId="ord-7101" />, 'es');
    expect(await screen.findByTestId('m3-refund-totals')).toHaveTextContent('MX$11.00 por tarjeta o transferencia · MX$22.00 a crédito');
    expect(screen.getByTestId('m3-refund-pr-x1')).toHaveTextContent('MX$178.00 a tarjeta · MX$222.00 a crédito');
  });

  it('«Pasar a transferencia» no propone transferir el total', async () => {
    vi.spyOn(api, 'getAdminOrder').mockResolvedValue(structuredClone(DETAIL));
    renderWithProviders(<M3OrderDetailView orderId="ord-7101" />, 'es');
    fireEvent.click(await screen.findByTestId('m3-to-manual-pr-x1'));
    const dialog = await screen.findByRole('dialog', { name: '¿Pasar a transferencia?' });
    expect(dialog).toHaveTextContent('solo por lo que no es crédito');
    expect(dialog).not.toHaveTextContent('por el mismo importe');
  });
});

describe('CT-2 · el diálogo «Reembolsar» dice el reparto antes de confirmar', () => {
  const order = { id: 'ord-7101', orderNumber: 'TCG-007101', totalCents: 40_000, fulfillmentMode: 'vault' } as AdminOrderDTO;

  it('sin nada devuelto: las dos cifras del pedido', async () => {
    vi.spyOn(api, 'getAdminOrder').mockResolvedValue({ ...structuredClone(DETAIL), refunds: [], refundedCents: 0 });
    renderWithProviders(<RefundOrderDialog order={order} open onClose={() => {}} onDone={() => {}} />, 'es');
    const split = await screen.findByTestId('m3-refund-credit-split');
    expect(split).toHaveTextContent('Regresa a su tarjeta: MX$48.00');
    expect(split).toHaveTextContent('Vuelve a su crédito en tienda: MX$352.00');
  });

  it('con `refundPreview`: pinta el reparto del servidor aunque ya haya devoluciones', async () => {
    vi.spyOn(api, 'getAdminOrder').mockResolvedValue({ ...structuredClone(DETAIL), refundedCents: 1_000, refundPreview: { cardCents: 1_100, creditCents: 2_200 } });
    renderWithProviders(<RefundOrderDialog order={order} open onClose={() => {}} onDone={() => {}} />, 'es');
    const split = await screen.findByTestId('m3-refund-credit-split');
    expect(split).toHaveTextContent('Regresa a su tarjeta: MX$11.00');
    expect(split).toHaveTextContent('Vuelve a su crédito en tienda: MX$22.00');
  });

  it('con algo ya devuelto: dice con qué se pagó y no inventa el reparto de lo que queda', async () => {
    vi.spyOn(api, 'getAdminOrder').mockResolvedValue({ ...structuredClone(DETAIL), refundedCents: 1_000 });
    renderWithProviders(<RefundOrderDialog order={order} open onClose={() => {}} onDone={() => {}} />, 'es');
    const split = await screen.findByTestId('m3-refund-credit-split');
    expect(split).toHaveTextContent('Se pagó MX$48.00 con tarjeta y MX$352.00 con crédito');
    expect(split).not.toHaveTextContent('Regresa a su tarjeta');
  });
});

describe('devolución manual con crédito · cancelar', () => {
  async function detailWithCredit() {
    const base = await api.getManualRefund('mr-1001');
    const row: ManualRefundDTO = { ...base, creditCents: 14_181, transferCents: 900 };
    vi.spyOn(api, 'getManualRefund').mockResolvedValue(row);
    renderWithProviders(<ManualRefundDetailView id="mr-1001" />, 'es');
    await screen.findByTestId('manual-credit-split');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    return screen.findByRole('dialog', { name: '¿Cancelar esta transferencia?' });
  }

  it('antes avisa que se retira el crédito; la cifra grande es la que se transfiere', async () => {
    const dialog = await detailWithCredit();
    expect(within(dialog).getByTestId('mr-cancel-credit')).toHaveTextContent('se retira el crédito');
    expect(within(dialog).getByTestId('mr-cancel-credit')).toHaveTextContent('MX$141.81');
    expect(screen.getByText('MX$9.00', { selector: 'p' })).toBeInTheDocument();
  });

  it('409 STORE_CREDIT_ALREADY_SPENT: mensaje con las dos cifras del servidor', async () => {
    vi.spyOn(api, 'cancelManualRefund').mockRejectedValue(
      new ApiClientError(409, { code: 'STORE_CREDIT_ALREADY_SPENT', message: 'x', details: { creditCents: 14_181, balanceCents: 300 } }),
    );
    const dialog = await detailWithCredit();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'error de captura' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar transferencia' }));
    const error = await screen.findByTestId('mr-error');
    expect(error).toHaveTextContent('ya gastó parte de ese crédito');
    expect(error).toHaveTextContent('MX$141.81');
    expect(error).toHaveTextContent('MX$3.00');
  });
});

describe('SC-1 · antes de revelar la CLABE se avisa que fija el pago en efectivo', () => {
  const PAYOUT = { grossCents: 70_000, shippingFeeCents: 18_000, netCents: 52_000, isFinal: true, clabeOnFile: true };
  const storeCredit = { bonusPct: 10, grossCents: 77_000, shippingFeeCents: 18_000, netCents: 59_000, cashNetCents: 52_000, canChoose: true, lines: [] };
  function open(over: Partial<AdminBuylistDTO>) {
    const row = mockAdminBuylist.find((r) => r.id === 'sr-3003')!;
    const reveal = vi.spyOn(api, 'revealBuylistClabe').mockResolvedValue({ sellRequestId: 'sr-3003', clabe: '002010077777777771', holderName: 'M' });
    const onStale = vi.fn();
    renderWithProviders(
      <SpeiPayModal req={{ ...mockAdminBuylistDTO(row), payout: PAYOUT, ...over }} onClose={() => {}} onPaid={() => {}} onStale={onStale} getError={String} />,
      'es',
    );
    return { reveal, onStale };
  }

  it('mientras el vendedor puede elegir crédito no se revela sola: aviso y botón', async () => {
    const { reveal, onStale } = open({ payoutMethod: 'spei', storeCredit });
    const warn = await screen.findByTestId('spei-reveal-warn');
    expect(warn).toHaveTextContent('ya no podrá cambiar a crédito');
    expect(reveal).not.toHaveBeenCalled();
    fireEvent.click(within(warn).getByRole('button', { name: 'Ver CLABE y pagar por transferencia' }));
    expect(await screen.findByTestId('spei-clabe')).toBeInTheDocument();
    await waitFor(() => expect(onStale).toHaveBeenCalled());
  });

  it('sin opción de crédito (o ya fijada) se revela como siempre', async () => {
    const { reveal } = open({ payoutMethod: 'spei', storeCredit: { ...storeCredit, canChoose: false } });
    expect(await screen.findByTestId('spei-clabe')).toBeInTheDocument();
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('spei-reveal-warn')).toBeNull();
  });
});
