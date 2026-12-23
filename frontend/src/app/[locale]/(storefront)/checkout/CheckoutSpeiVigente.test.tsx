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
  return { ...actual, createCheckoutSession: vi.fn(), createGuestCheckoutSession: vi.fn(), getCheckoutQuote: vi.fn(actual.getCheckoutQuote), getGuestCheckoutQuote: vi.fn(actual.getGuestCheckoutQuote), getPublicShippingRule: vi.fn(), getOrders: vi.fn() };
});
import * as api from '@/lib/api';
import { createCheckoutSession, createGuestCheckoutSession, getCheckoutQuote, getGuestCheckoutQuote, getOrders, getPublicShippingRule } from '@/lib/api';
import { fillGuestDetails } from '@/test/guest-details';
import { CheckoutView } from './CheckoutView';
import { setCheckoutViewport } from './test-viewport';
setCheckoutViewport('desktop');

const user: UserDTO = { id: 'u-1', email: 'cliente@example.com', name: 'Cliente', role: 'customer', locale: 'es', emailVerified: true };
const rule = (spei: boolean) => ({ cardsOnlyFeeCents: 8900, sealedFeeCents: 12900, freeFromCents: 400_000, currency: 'MXN', ivaIncluded: true, v3Enabled: false, speiAvailable: spei, speiTtlHours: 24 }) as Awaited<ReturnType<typeof getPublicShippingRule>>;
const list = (rows: object[]) => ({ data: rows, page: 1, pageSize: 20, total: rows.length }) as unknown as Awaited<ReturnType<typeof getOrders>>;
const until = '2030-01-02T18:00:00.000Z';
const conflict = (paymentExpiresAt: string = until) =>
  new ApiClientError(409, { code: 'PAYMENT_IN_PROGRESS', message: 'x', details: { orderId: 'ord-spei', orderNumber: 'TCG-000123', paymentMethod: 'spei', paymentExpiresAt } });
/** Contrato §2 «Aviso del 409», literal: uno solo y cierto aunque el dinero ya haya llegado. */
const NOTICE = {
  es: (end: string) => `Tu pedido TCG-000123 se paga por transferencia y no se cambió nada. Si ya transferiste el total, no pagues otra vez: te avisaremos por correo. Si no, hazlo antes ${end}.`,
  en: (end: string) => `Order TCG-000123 is paid by bank transfer and nothing was changed. If you already sent the full amount, do not pay again: we will email you. If not, send it before ${end}.`,
};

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
    // SP-21: la fecha en español acaba en «p.m.»; la frase no le suma otro punto.
    const date = formatDateTimeMx(until, locale).replace(/\.$/, '');
    expect(notice).toHaveTextContent(NOTICE[locale](locale === 'es' ? `del ${date}` : date));
    expect(notice.textContent).not.toContain('..');
    expect(notice).not.toHaveTextContent(/No se cobró|weren't charged/);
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

describe.each(['es', 'en'] as const)('409 sin fecha (%s)', (locale) => {
  it('acaba en «antes de que venza el plazo», sin decir que no se cobró', async () => {
    vi.mocked(createCheckoutSession).mockRejectedValue(conflict(''));
    const m = (locale === 'es' ? es : en) as typeof es;
    const usr = userEvent.setup();
    renderWithProviders(<CheckoutView />, locale);
    await screen.findByTestId('vault-address-summary');
    await usr.click(await screen.findByRole('button', { name: new RegExp(`^${m.checkout.pay.split('{')[0]}`) }));
    const notice = await screen.findByTestId('payment-in-progress');
    expect(notice).toHaveTextContent(NOTICE[locale](locale === 'es' ? 'de que venza el plazo' : 'the deadline'));
    expect(notice).not.toHaveTextContent(/No se cobró|weren't charged/);
  });
});

describe('409 · cambiar el código o la entrega también quita el aviso', () => {
  it('cuenta: aplicar un código', async () => {
    const usr = userEvent.setup();
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByTestId('vault-address-summary');
    await usr.click(await screen.findByRole('button', { name: /^Pagar/ }));
    await screen.findByTestId('payment-in-progress');
    await usr.click(screen.getByRole('button', { name: '¿Tienes un código?' }));
    await usr.type(screen.getByLabelText('Código de descuento'), 'SEPT10');
    await usr.click(screen.getByRole('button', { name: 'Aplicar' }));
    await vi.waitFor(() => expect(screen.queryByTestId('payment-in-progress')).toBeNull());
    expect(await screen.findByRole('button', { name: /^Pagar/ })).toBeEnabled();
  });
});

describe('SP-13 · la reserva propia es una transferencia vigente', () => {
  const own = (over: object) => ({ orderId: 'ord-spei', orderNumber: 'TCG-000123', reservedUntil: until, expired: false, coversCart: true, ...over });
  let actual: typeof api;
  beforeEach(async () => {
    actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  });
  const withOwn = (value: object) =>
    vi.mocked(getCheckoutQuote).mockImplementation(async (ids) => ({ ...(await actual.getCheckoutQuote(ids)), ownReservation: value as never }));

  it.each(['es', 'en'] as const)('cuenta (%s): texto, enlace a los datos, sin «al pagar recuperas» y «Pagar» activo', async (locale) => {
    const m = (locale === 'es' ? es : en) as typeof es;
    withOwn(own({ paymentMethod: 'spei' }));
    renderWithProviders(<CheckoutView />, locale);
    const line = await screen.findByTestId('own-reservation-spei');
    expect(line).toHaveTextContent(m.checkout.retry.speiOwn.replace('{orderNumber}', 'TCG-000123'));
    expect(screen.getByRole('link', { name: m.checkout.retry.speiSee })).toHaveAttribute('href', '/orders/ord-spei');
    expect(screen.queryByTestId('own-reservation-active')).toBeNull();
    expect(screen.queryByTestId('reservation-countdown')).toBeNull();
    await screen.findByTestId('vault-address-summary');
    expect(screen.getByRole('button', { name: new RegExp(`^${m.checkout.pay.split('{')[0]}`) })).toBeEnabled();
  });

  it.each([
    ['tarjeta', own({ paymentMethod: 'card' }), 'own-reservation-active'],
    ['SPEI vencido', own({ paymentMethod: 'spei', expired: true, reservedUntil: '2020-01-01T00:00:00Z' }), 'own-reservation-expired'],
  ])('%s: el aviso de siempre', async (_name, value, testid) => {
    withOwn(value);
    renderWithProviders(<CheckoutView />, 'es');
    expect(await screen.findByTestId(testid)).toBeInTheDocument();
    expect(screen.queryByTestId('own-reservation-spei')).toBeNull();
  });

  it('invitado: texto y la línea del correo, sin enlace', async () => {
    setStoredUser(null);
    vi.mocked(getGuestCheckoutQuote).mockImplementation(async (...args) => ({ ...(await actual.getGuestCheckoutQuote(...args)), ownReservation: own({ paymentMethod: 'spei' }) as never }));
    renderWithProviders(<CheckoutView />, 'es');
    const notice = await screen.findByTestId('checkout-retry-notice');
    expect(notice).toHaveTextContent('Estas piezas están en tu pedido TCG-000123, que espera tu transferencia.');
    expect(notice).toHaveTextContent(es.checkout.retry.speiEmail);
    expect(within(notice).queryByRole('link')).toBeNull();
  });
});

describe.each(['cuenta', 'invitado'] as const)('SP-20 · con el aviso 409 no se apila el de la reserva propia (%s)', (who) => {
  it('se quita SP-13 y vuelve al quitarse el 409', async () => {
    const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
    const value = { orderId: 'ord-spei', orderNumber: 'TCG-000123', reservedUntil: until, expired: false, coversCart: true, paymentMethod: 'spei' };
    vi.mocked(getCheckoutQuote).mockImplementation(async (ids) => ({ ...(await actual.getCheckoutQuote(ids)), ownReservation: value as never }));
    vi.mocked(getGuestCheckoutQuote).mockImplementation(async (...args) => ({ ...(await actual.getGuestCheckoutQuote(...args)), ownReservation: value as never }));
    vi.mocked(createGuestCheckoutSession).mockReset().mockRejectedValue(conflict());
    if (who === 'invitado') setStoredUser(null);
    const usr = userEvent.setup();
    renderWithProviders(<CheckoutView />, 'es');
    if (who === 'invitado') {
      await usr.type(await screen.findByLabelText('Correo electrónico'), 'juan@dominio.com');
      await usr.click(screen.getByRole('checkbox', { name: /Confirmo que/ }));
      await fillGuestDetails(usr);
      await usr.click(screen.getByRole('checkbox', { name: /Acepto los términos/ }));
    } else {
      await screen.findByTestId('vault-address-summary');
    }
    await screen.findByTestId('own-reservation-spei');
    const payButton = () => screen.getAllByRole('button', { name: /^Pagar/ }).at(-1)!;
    await vi.waitFor(() => expect(payButton()).toBeEnabled());
    await usr.click(payButton());
    await screen.findByTestId('payment-in-progress');
    expect(screen.queryByTestId('own-reservation-spei')).toBeNull();

    await usr.click(screen.getByTestId('payment-method-spei'));
    expect(screen.queryByTestId('payment-in-progress')).toBeNull();
    expect(await screen.findByTestId('own-reservation-spei')).toBeInTheDocument();
  });
});

describe('409 con transferencia vigente, invitado', () => {
  it.each(['payment-method-spei', 'destination-pickup'])('folio, fecha y dónde están los datos; cambiar (%s) quita el aviso', async (control) => {
    setStoredUser(null);
    vi.mocked(getPublicShippingRule).mockResolvedValue({ ...rule(true), pickupLak: { enabled: true, name: 'Punto', address: 'Calle Inventada 1' } });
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
    expect(notice).toHaveTextContent(formatDateTimeMx(until, 'es').replace(/\.$/, ''));
    expect(notice).toHaveTextContent(es.checkout.retry.speiEmail);
    expect(within(notice).queryByRole('link')).toBeNull();
    expect(within(notice).queryByRole('button')).toBeNull();
    expect(payButton()).toBeDisabled();

    await usr.click(screen.getByTestId(control));
    expect(screen.queryByTestId('payment-in-progress')).toBeNull();
  });
});
