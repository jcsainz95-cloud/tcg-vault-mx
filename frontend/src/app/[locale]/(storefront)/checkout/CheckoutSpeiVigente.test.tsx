import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import es from '../../../../../messages/es.json';
import en from '../../../../../messages/en.json';
import { setStoredUser } from '@/lib/session';
import { formatDateTimeMx } from '@/lib/format';
import { ApiClientError } from '@/lib/api-client';
import type { UserDTO } from '@/types/contract';

/** SPEI-PANTALLA SP-2 y §2 (aviso del `409 PAYMENT_IN_PROGRESS` con `paymentMethod:'spei'`). */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/checkout',
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('') }));
vi.mock('@/components/domain/StripePaymentModal', () => ({ StripePaymentModal: () => null }));
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, createCheckoutSession: vi.fn(), createGuestCheckoutSession: vi.fn(), getPublicShippingRule: vi.fn(), getOrders: vi.fn() };
});
import { createCheckoutSession, createGuestCheckoutSession, getOrders, getPublicShippingRule } from '@/lib/api';
import { fillGuestDetails } from '@/test/guest-details';
import { CheckoutView } from './CheckoutView';
import { setCheckoutViewport } from './test-viewport';
setCheckoutViewport('desktop');

const user: UserDTO = { id: 'u-1', email: 'cliente@example.com', name: 'Cliente', role: 'customer', locale: 'es', emailVerified: true };
const rule = (spei: boolean) => ({ cardsOnlyFeeCents: 8900, sealedFeeCents: 12900, freeFromCents: 400_000, currency: 'MXN', ivaIncluded: true, v3Enabled: false, speiAvailable: spei, speiTtlHours: 24 }) as Awaited<ReturnType<typeof getPublicShippingRule>>;
const list = (rows: object[]) => ({ data: rows, page: 1, pageSize: 20, total: rows.length }) as unknown as Awaited<ReturnType<typeof getOrders>>;
const until = '2030-01-02T18:00:00.000Z';
const conflict = () =>
  new ApiClientError(409, { code: 'PAYMENT_IN_PROGRESS', message: 'x', details: { orderId: 'ord-spei', orderNumber: 'TCG-000123', paymentMethod: 'spei', paymentExpiresAt: until } });

const setCart = (ids: string[]) => window.localStorage.setItem('tcg.cart', JSON.stringify({ ids, updatedAt: Date.now() }));

beforeEach(() => {
  window.localStorage.clear();
  setCart(['inv-1002']);
  setStoredUser(user);
  vi.mocked(createCheckoutSession).mockReset().mockRejectedValue(conflict());
  vi.mocked(getPublicShippingRule).mockReset().mockResolvedValue(rule(true));
  vi.mocked(getOrders).mockReset().mockResolvedValue(list([]));
});

describe('SP-2 · el enlace no depende de speiAvailable y solo lista los vigentes', () => {
  it('con SPEI apagado, el pedido vigente sigue enlazado; el vencido no', async () => {
    setCart([]);
    vi.mocked(getPublicShippingRule).mockResolvedValue(rule(false));
    vi.mocked(getOrders).mockResolvedValue(list([
      { id: 'ord-vigente', orderNumber: 'TCG-000123', status: 'pending', paymentMethod: 'spei', paymentExpiresAt: until },
      { id: 'ord-vencido', orderNumber: 'TCG-000124', status: 'pending', paymentMethod: 'spei', paymentExpiresAt: '2020-01-01T00:00:00Z' },
    ]));
    renderWithProviders(<CheckoutView />, 'es');
    const notice = await screen.findByTestId('pending-spei-orders');
    const links = within(notice).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/orders/ord-vigente');
  });
});

describe.each(['es', 'en'] as const)('409 con transferencia vigente, con cuenta (%s)', (locale) => {
  const m = (locale === 'es' ? es : en) as typeof es;
  const pay = new RegExp(`^${m.checkout.pay.split('{')[0]}`);

  it('folio y fecha, enlace a los datos, sin «Reintentar»; «Pagar» apagado hasta cambiar el método', async () => {
    const usr = userEvent.setup();
    renderWithProviders(<CheckoutView />, locale);
    await screen.findByTestId('vault-address-summary');
    await usr.click(await screen.findByRole('button', { name: pay }));

    const notice = await screen.findByTestId('payment-in-progress');
    expect(notice).toHaveTextContent('TCG-000123');
    expect(notice).toHaveTextContent(formatDateTimeMx(until, locale));
    expect(within(notice).getByRole('link', { name: m.checkout.retry.speiSee })).toHaveAttribute('href', '/orders/ord-spei');
    expect(within(notice).queryByRole('button')).toBeNull();
    expect(screen.getByRole('button', { name: pay })).toBeDisabled();

    await usr.click(screen.getByTestId('payment-method-spei'));
    expect(screen.queryByTestId('payment-in-progress')).toBeNull();
    expect(screen.getByRole('button', { name: m.checkout.paymentMethod.speiPay })).toBeEnabled();
  });
});

describe('409 · cambiar el carrito y el 409 de tarjeta', () => {
  it('quitar una pieza quita el aviso y reactiva «Pagar»', async () => {
    setCart(['inv-1002', 'inv-1001']);
    const usr = userEvent.setup();
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByTestId('vault-address-summary');
    await usr.click(await screen.findByRole('button', { name: /^Pagar/ }));
    await screen.findByTestId('payment-in-progress');
    await usr.click(screen.getAllByRole('button', { name: /^Quitar/ })[0]!);
    expect(screen.queryByTestId('payment-in-progress')).toBeNull();
    expect(await screen.findByRole('button', { name: /^Pagar/ })).toBeEnabled();
  });

  it('sin `paymentMethod` en `details` el aviso de tarjeta es el de siempre, con «Reintentar»', async () => {
    vi.mocked(createCheckoutSession).mockRejectedValue(new ApiClientError(409, { code: 'PAYMENT_IN_PROGRESS', message: 'x', details: { orderId: 'ord-1' } }));
    const usr = userEvent.setup();
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByTestId('vault-address-summary');
    await usr.click(await screen.findByRole('button', { name: /^Pagar/ }));
    const notice = await screen.findByTestId('payment-in-progress');
    expect(notice).toHaveTextContent(es.error.PAYMENT_IN_PROGRESS);
    expect(within(notice).getByRole('button', { name: es.checkout.retry.retrySoon })).toBeInTheDocument();
  });
});

describe('409 con transferencia vigente, invitado', () => {
  it('folio, fecha y dónde están los datos; sin enlace ni «Reintentar»; cambiar de método reactiva «Pagar»', async () => {
    setStoredUser(null);
    vi.mocked(createGuestCheckoutSession).mockReset().mockRejectedValue(conflict());
    const usr = userEvent.setup();
    renderWithProviders(<CheckoutView />, 'es');
    await usr.type(await screen.findByLabelText('Correo electrónico'), 'juan@dominio.com');
    await usr.click(screen.getByRole('checkbox', { name: /Confirmo que/ }));
    await fillGuestDetails(usr);
    await usr.click(screen.getByRole('checkbox', { name: /Acepto los términos/ }));
    const payButton = () => screen.getAllByRole('button', { name: /^Pagar/ }).at(-1)!;
    await vi.waitFor(() => expect(payButton()).toBeEnabled());
    await usr.click(payButton());

    const notice = await screen.findByTestId('payment-in-progress');
    expect(notice).toHaveTextContent('TCG-000123');
    expect(notice).toHaveTextContent(formatDateTimeMx(until, 'es'));
    expect(notice).toHaveTextContent(es.checkout.retry.speiEmail);
    expect(within(notice).queryByRole('link')).toBeNull();
    expect(within(notice).queryByRole('button')).toBeNull();
    expect(payButton()).toBeDisabled();

    await usr.click(screen.getByTestId('payment-method-spei'));
    expect(screen.queryByTestId('payment-in-progress')).toBeNull();
  });
});
