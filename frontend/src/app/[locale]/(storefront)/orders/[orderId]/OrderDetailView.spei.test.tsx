import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { OrderDetailView } from './OrderDetailView';
import * as api from '@/lib/api';
import { setStoredUser } from '@/lib/session';
import { formatMoneyCents } from '@/lib/format';
import es from '../../../../../../messages/es.json';
import type { OrderDetailDTO } from '@/types/contract';

/** SPEI-PANTALLA (punto 2): el detalle del pedido vuelve a enseñar las instrucciones mientras el pedido espera. */
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/orders',
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('') }));

const payment = { kind: 'spei' as const, clabe: '646180000000000008', bankName: 'STP (prueba)', reference: '0000123', amountCents: 123_456, amountRemainingCents: 23_456, expiresAt: '2030-01-02T18:00:00.000Z' };

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  setStoredUser({ id: 'u-1', email: 'cliente@example.com', name: 'Cliente', role: 'customer', locale: 'es', emailVerified: true });
});

async function orderWith(patch: Partial<OrderDetailDTO>) {
  const base = await api.getOrder('ord-9001');
  const order = { ...structuredClone(base), ...patch };
  const spy = vi.spyOn(api, 'getOrder').mockResolvedValue(order);
  renderWithProviders(<OrderDetailView orderId={order.id} />, 'es');
  await screen.findByRole('heading', { level: 1 });
  return { order, spy };
}

describe('detalle del pedido · transferencia SPEI', () => {
  it('pendiente ⇒ CLABE, referencia y monto del servidor', async () => {
    await orderWith({ status: 'pending', paymentMethod: 'spei', payment });
    const block = screen.getByTestId('spei-instructions');
    expect(within(block).getByTestId('spei-clabe')).toHaveTextContent(payment.clabe);
    expect(within(block).getByTestId('spei-reference')).toHaveTextContent(payment.reference);
    expect(within(block).getByTestId('spei-amount')).toHaveTextContent(formatMoneyCents(123_456, 'es'), { normalizeWhitespace: false });
  });

  it('con pago parcial ⇒ lo que falta, según el servidor', async () => {
    await orderWith({ status: 'pending', paymentMethod: 'spei', payment, speiReceivedCents: 100_000 });
    expect(screen.getByTestId('spei-amount')).toHaveTextContent(formatMoneyCents(23_456, 'es'), { normalizeWhitespace: false });
    expect(screen.getByTestId('spei-status')).toHaveTextContent(es.checkout.spei.statusPartial);
  });

  it('pendiente sin `payment` (no se pudo leer) ⇒ se dice y «Reintentar» relee', async () => {
    const { spy } = await orderWith({ status: 'pending', paymentMethod: 'spei', payment: undefined });
    expect(screen.getByTestId('order-spei-unavailable')).toHaveTextContent(es.checkout.spei.loadFailed);
    const before = spy.mock.calls.length;
    await userEvent.setup().click(screen.getByRole('button', { name: es.checkout.spei.retry }));
    expect(spy.mock.calls.length).toBeGreaterThan(before);
  });

  it('SP-4: plazo vencido y aún pendiente ⇒ «no transfieras», sin CLABE ni «Copiar»', async () => {
    await orderWith({ status: 'pending', paymentMethod: 'spei', payment, paymentExpiresAt: '2020-01-01T00:00:00Z' });
    expect(screen.getByTestId('spei-lapsed')).toHaveTextContent(es.checkout.spei.lapsed);
    expect(screen.queryByTestId('spei-clabe')).toBeNull();
    expect(screen.queryByText(payment.clabe)).toBeNull();
    expect(screen.queryByRole('button', { name: es.checkout.spei.copy })).toBeNull();
  });

  it('SP-30: vencido y el servidor ya no manda `payment` ⇒ «no transfieras», no «no se pudieron leer»', async () => {
    await orderWith({ status: 'pending', paymentMethod: 'spei', payment: undefined, paymentExpiresAt: '2020-01-01T00:00:00Z' });
    expect(screen.getByTestId('spei-lapsed')).toHaveTextContent(es.checkout.spei.lapsed);
    expect(screen.queryByTestId('order-spei-unavailable')).toBeNull();
    expect(screen.queryByText(es.checkout.spei.loadFailed)).toBeNull();
    expect(screen.queryByRole('button', { name: es.checkout.spei.retry })).toBeNull();
  });

  it('SP-5: sin «Reanudar pago»; el plazo, sin enlace (los datos ya están arriba)', async () => {
    await orderWith({ status: 'pending', paymentMethod: 'spei', payment, reservedUntil: payment.expiresAt, paymentExpiresAt: payment.expiresAt });
    expect(screen.queryByRole('button', { name: es.orders.resume.cta })).toBeNull();
    expect(screen.getByTestId('spei-waiting')).toHaveTextContent('Esperando tu transferencia');
    expect(screen.queryByRole('link', { name: es.orders.resume.speiSee })).toBeNull();
  });

  it('pagado, o pendiente con tarjeta ⇒ sin bloque', async () => {
    await orderWith({ status: 'settled', paymentMethod: 'spei' });
    expect(screen.queryByTestId('order-spei')).toBeNull();
  });
  it('pendiente con tarjeta ⇒ sin bloque', async () => {
    await orderWith({ status: 'pending', paymentMethod: 'card' });
    expect(screen.queryByTestId('order-spei')).toBeNull();
  });
});
