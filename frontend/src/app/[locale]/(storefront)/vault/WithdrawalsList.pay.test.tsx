import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import * as pay from '@/lib/api/shipments-pay';
import * as cancel from '@/lib/api/shipments-cancel';
import { ApiClientError } from '@/lib/api-client';
import { CONFIRMING_KEY, markConfirming } from '@/lib/withdrawal-confirming';
import type { ShipmentDTO, ShipmentStatus } from '@/types/contract';
import es from '../../../../../messages/es.json';
import { WithdrawalsList } from './WithdrawalsList';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

beforeEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

const ship = (id: string, status: ShipmentStatus, fulfillment: 'ship' | 'pickup_lak' = 'ship'): ShipmentDTO =>
  ({ id, status, fulfillment, createdAt: '2026-12-01T10:00:00Z', items: [], totalCents: 21350 }) as unknown as ShipmentDTO;

const PAY = 'Pagar envío · MX$213.50';
const SECRET = 'pi_1_secret_abc';
const payable: pay.ShipmentPaymentResult = {
  shipmentId: 'a',
  totalCents: 21350,
  state: 'payable',
  stripe: { paymentIntentId: 'pi_1', clientSecret: SECRET },
};

function list(rows: ShipmentDTO[] = [ship('a', 'solicitado')]) {
  return vi.spyOn(api, 'getShipments').mockResolvedValue(rows);
}

const clickPay = async () => fireEvent.click(await screen.findByRole('button', { name: /Pagar envío ·/ }));

describe('RP-10 · acciones solo en retiros pagables (lista)', () => {
  it('solicitado a domicilio sí; Lak y demás estados no', async () => {
    list([
      ship('a', 'solicitado'),
      ship('b', 'solicitado', 'pickup_lak'),
      ship('c', 'picking'),
      ship('d', 'cancelado'),
      ship('e', 'entregado'),
    ]);
    renderWithProviders(<WithdrawalsList />, 'es');
    await screen.findByRole('link', { name: 'a' });
    expect(screen.getByTestId('withdrawal-actions-a')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: PAY })).toHaveLength(1);
    for (const id of ['b', 'c', 'd', 'e']) expect(screen.queryByTestId(`withdrawal-actions-${id}`)).toBeNull();
  });
});

describe('§1 · los cuatro estados del cobro', () => {
  it('payable abre la ventana con el monto del servidor; doble clic = una sola llamada; el secret no se guarda', async () => {
    list();
    const spy = vi.spyOn(pay, 'resumeShipmentPayment').mockResolvedValue(payable);
    const log = vi.spyOn(console, 'log');
    renderWithProviders(<WithdrawalsList />, 'es');
    const button = await screen.findByRole('button', { name: PAY });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByRole('dialog')).toHaveTextContent('MX$213.50');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify({ ...window.sessionStorage, ...window.localStorage })).not.toContain(SECRET);
    expect(log.mock.calls.flat().join(' ')).not.toContain(SECRET);
  });

  it('cerrar la ventana (p. ej. tras un rechazo) deja los botones y se puede reintentar', async () => {
    list();
    const spy = vi.spyOn(pay, 'resumeShipmentPayment').mockResolvedValue(payable);
    renderWithProviders(<WithdrawalsList />, 'es');
    await clickPay();
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await clickPay();
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
  });

  it('RP-11 · pagado sin webhook: «confirming» sin botones; la marca solo lleva id y hora', async () => {
    list();
    vi.spyOn(pay, 'resumeShipmentPayment').mockResolvedValue(payable);
    renderWithProviders(<WithdrawalsList />, 'es');
    await clickPay();
    fireEvent.click(await screen.findByRole('button', { name: /MX\$213\.50.*\(|Simular|demo/i }));
    expect(await screen.findByTestId('withdrawal-confirming-a', {}, { timeout: 3000 })).toHaveTextContent(
      'Estamos confirmando tu pago. No vuelvas a pagar.',
    );
    expect(screen.queryByRole('button', { name: /Pagar envío|Cancelar retiro/ })).toBeNull();
    expect(Object.keys(JSON.parse(window.sessionStorage.getItem(CONFIRMING_KEY)!))).toEqual(['a']);
  });

  it('pasado 1 minuto vuelven los botones', async () => {
    window.sessionStorage.setItem(CONFIRMING_KEY, JSON.stringify({ a: Date.now() - 61_000 }));
    list();
    renderWithProviders(<WithdrawalsList />, 'es');
    expect(await screen.findByRole('button', { name: PAY })).toBeInTheDocument();
    expect(screen.queryByTestId('withdrawal-confirming-a')).toBeNull();
  });

  it('la marca vigente oculta los botones', async () => {
    markConfirming('a');
    list();
    renderWithProviders(<WithdrawalsList />, 'es');
    expect(await screen.findByTestId('withdrawal-confirming-a')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: PAY })).toBeNull();
  });

  it('processing muestra «confirming» y no abre ventana', async () => {
    list();
    vi.spyOn(pay, 'resumeShipmentPayment').mockResolvedValue({ ...payable, state: 'processing', stripe: null });
    renderWithProviders(<WithdrawalsList />, 'es');
    await clickPay();
    expect(await screen.findByTestId('withdrawal-confirming-a')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('awaiting_voucher muestra el vencimiento, quita «Pagar» y deja «Cancelar»', async () => {
    list();
    vi.spyOn(pay, 'resumeShipmentPayment').mockResolvedValue({
      ...payable,
      state: 'awaiting_voucher',
      stripe: null,
      voucherExpiresAt: '2027-01-05T18:00:00Z',
    });
    renderWithProviders(<WithdrawalsList />, 'es');
    await clickPay();
    expect(await screen.findByText(/Tienes una ficha de pago pendiente\. Vence el .*2027/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: PAY })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancelar retiro' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    [409, 'SHIPMENT_NOT_PAYABLE', 'Este retiro ya no está pendiente de pago.'],
    [503, 'PAYMENT_PROVIDER_UNAVAILABLE', 'No pudimos contactar al procesador de pago'],
  ])('%s %s se traduce y refresca la lista', async (status, code, text) => {
    const get = list();
    vi.spyOn(pay, 'resumeShipmentPayment').mockRejectedValue(new ApiClientError(status, { code, message: 'x' }));
    renderWithProviders(<WithdrawalsList />, 'es');
    await clickPay();
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(1));
  });
});

describe('textos', () => {
  it.each([
    ['es', /Vence el .*p\.m\.$/, /Pagar envío ·/],
    ['en', /It expires on .*PM\.$/, /Pay shipping ·/],
  ] as const)('ficha en %s: un solo punto final', async (locale, text, button) => {
    list();
    vi.spyOn(pay, 'resumeShipmentPayment').mockResolvedValue({
      ...payable,
      state: 'awaiting_voucher',
      stripe: null,
      voucherExpiresAt: '2027-01-05T18:00:00Z',
    });
    renderWithProviders(<WithdrawalsList />, locale);
    fireEvent.click(await screen.findByRole('button', { name: button }));
    const notice = await screen.findByText(text);
    expect(notice.textContent).not.toContain('..');
  });

  it.each(['RATE_LIMITED', 'INTERNAL'])('429 (%s) se lee «Demasiadas solicitudes»', async (code) => {
    list();
    vi.spyOn(pay, 'resumeShipmentPayment').mockRejectedValue(
      new ApiClientError(429, { code, message: 'ThrottlerException: Too Many Requests' }),
    );
    renderWithProviders(<WithdrawalsList />, 'es');
    await clickPay();
    expect(await screen.findByRole('alert')).toHaveTextContent('Demasiadas solicitudes, intenta más tarde.');
  });
});

describe('RP-Q4 · motivo del retiro cancelado por reembolso, en la lista', () => {
  const emptied = (extra: Partial<ShipmentDTO>) => ({ ...ship('a', 'cancelado'), cancelReason: 'emptied_by_refund', ...extra });

  it('sin monto: dice el motivo y no afirma que no se cobró', async () => {
    list([emptied({})]);
    renderWithProviders(<WithdrawalsList />, 'es');
    const note = await screen.findByTestId('cancelled-emptied-note');
    expect(note).toHaveTextContent('se reembolsó la compra de una o más cartas de este retiro');
    expect(note).not.toHaveTextContent(/cobr/);
  });

  it('con monto devuelto usa la variante con el importe', async () => {
    list([emptied({ refundedCents: 21350 })]);
    renderWithProviders(<WithdrawalsList />, 'es');
    expect(await screen.findByTestId('cancelled-emptied-note')).toHaveTextContent('MX$213.50');
  });

  it('cancelado por otra causa no lo muestra', async () => {
    list([ship('a', 'cancelado')]);
    renderWithProviders(<WithdrawalsList />, 'es');
    await screen.findByRole('link', { name: 'a' });
    expect(screen.queryByTestId('cancelled-emptied-note')).toBeNull();
  });
});

describe('§2 · cancelar con confirmación', () => {
  const openConfirm = async () => fireEvent.click(await screen.findByRole('button', { name: 'Cancelar retiro' }));

  it('confirma, cancela una sola vez y el aviso sobrevive al refresco', async () => {
    const get = list();
    const spy = vi.spyOn(cancel, 'cancelMyWithdrawal').mockResolvedValue({ id: 'a', status: 'cancelado' });
    renderWithProviders(<WithdrawalsList />, 'es');
    await openConfirm();
    expect(screen.getByRole('dialog')).toHaveTextContent('No se te cobra nada');
    expect(spy).not.toHaveBeenCalled();
    get.mockResolvedValue([ship('a', 'cancelado')]);
    const yes = screen.getByRole('button', { name: 'Sí, cancelar retiro' });
    fireEvent.click(yes);
    fireEvent.click(yes);
    expect(await screen.findByText('Retiro cancelado. No se te cobró nada.')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('button', { name: PAY })).toBeNull());
  });

  it('409 PAID_SHIPMENT_NOT_CANCELLABLE con el texto del cliente', async () => {
    list();
    vi.spyOn(cancel, 'cancelMyWithdrawal').mockRejectedValue(
      new ApiClientError(409, { code: 'PAID_SHIPMENT_NOT_CANCELLABLE', message: 'x' }),
    );
    renderWithProviders(<WithdrawalsList />, 'es');
    await openConfirm();
    fireEvent.click(screen.getByRole('button', { name: 'Sí, cancelar retiro' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Tu pago ya entró o está en proceso');
  });
});

describe('RP-12 · copy', () => {
  it('ninguna clave de §4 en ES dice «settled»', () => {
    const keys = [es.shipments.pay, es.shipments.onlySettledNotice, es.error.ITEM_NOT_SETTLED];
    expect(JSON.stringify(keys).toLowerCase()).not.toContain('settled');
  });
});
