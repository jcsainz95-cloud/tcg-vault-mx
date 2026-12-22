import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import es from '../../../../../messages/es.json';
import en from '../../../../../messages/en.json';
import { setStoredUser } from '@/lib/session';
import { formatDateTimeMx, formatMoneyCents } from '@/lib/format';
import type { UserDTO } from '@/types/contract';

/** SPEI-PANTALLA: con cuenta, pedir los datos de transferencia vacía el carrito y la pantalla DEBE enseñarlos. */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/checkout',
}));
vi.mock('@/components/domain/StripePaymentModal', () => ({
  StripePaymentModal: ({ open }: { open: boolean }) => (open ? <div data-testid="card-modal" /> : null),
}));
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, createCheckoutSession: vi.fn(), getPublicShippingRule: vi.fn(), getOrders: vi.fn() };
});
import { createCheckoutSession, getOrders, getPublicShippingRule } from '@/lib/api';
import { CheckoutView } from './CheckoutView';
import { setCheckoutViewport } from './test-viewport';

const user: UserDTO = { id: 'u-1', email: 'cliente@example.com', name: 'Cliente', role: 'customer', locale: 'es', emailVerified: true };
const rule = (spei: boolean) => ({ cardsOnlyFeeCents: 8900, sealedFeeCents: 12900, freeFromCents: 400_000, currency: 'MXN', ivaIncluded: true, v3Enabled: false, speiAvailable: spei, speiTtlHours: 24 }) as Awaited<ReturnType<typeof getPublicShippingRule>>;
const payment = { kind: 'spei' as const, clabe: '646180000000000008', bankName: 'STP (prueba)', reference: '0000123', amountCents: 123_456, amountRemainingCents: 123_456, expiresAt: '2030-01-02T18:00:00.000Z', hostedInstructionsUrl: 'https://example.com/instrucciones' };
const speiSession = { orderId: 'ord-spei', orderNumber: 'TCG-000123', breakdown: { subtotalCents: 123_456, ivaCents: 0, ivaRatePct: 16, processingFeeCents: 0, totalCents: 123_456, currency: 'MXN', priceConvention: 'IVA_INCLUSIVE', ivaIncluded: true }, payment, reused: false, supersededOrderIds: [] } as unknown as Awaited<ReturnType<typeof createCheckoutSession>>;
const list = (rows: object[]) => ({ data: rows, page: 1, pageSize: 20, total: rows.length }) as unknown as Awaited<ReturnType<typeof getOrders>>;

function mount(locale: 'es' | 'en' = 'es') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><NextIntlClientProvider locale={locale} messages={locale === 'es' ? es : en} timeZone="America/Mexico_City"><CheckoutView /></NextIntlClientProvider></QueryClientProvider>);
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: ['inv-1002'], updatedAt: Date.now() }));
  setStoredUser(user);
  vi.mocked(createCheckoutSession).mockReset().mockResolvedValue(speiSession);
  vi.mocked(getPublicShippingRule).mockReset().mockResolvedValue(rule(true));
  vi.mocked(getOrders).mockReset().mockResolvedValue(list([]));
});

async function paySpei(usr: ReturnType<typeof userEvent.setup>, messages: typeof es) {
  await usr.click(await screen.findByTestId('payment-method-spei'));
  await screen.findByTestId('vault-address-summary');
  await usr.click(await screen.findByRole('button', { name: messages.checkout.paymentMethod.speiPay }));
}

describe.each([
  ['desktop', 'es'],
  ['mobile', 'es'],
  ['desktop', 'en'],
] as const)('SPEI con cuenta (%s, %s)', (viewport, locale) => {
  it('enseña CLABE, monto, plazo y referencia del servidor; nunca «carrito vacío»; foco en el bloque', async () => {
    setCheckoutViewport(viewport);
    const messages = (locale === 'es' ? es : en) as typeof es;
    const usr = userEvent.setup();
    mount(locale);
    await paySpei(usr, messages);

    const block = await screen.findByTestId('spei-instructions');
    expect(within(block).getByTestId('spei-clabe')).toHaveTextContent(payment.clabe);
    expect(within(block).getByTestId('spei-reference')).toHaveTextContent(payment.reference);
    expect(within(block).getByTestId('spei-amount')).toHaveTextContent(formatMoneyCents(123_456, locale), { normalizeWhitespace: false });
    expect(within(block).getByTestId('spei-expires')).toHaveTextContent(formatDateTimeMx(payment.expiresAt, locale));
    expect(block).toHaveTextContent(messages.checkout.spei.intro);
    expect(screen.queryByText(messages.checkout.empty)).toBeNull();
    expect(block).toHaveFocus();
    expect(screen.getByTestId('spei-account-kept')).toHaveTextContent('TCG-000123');
    expect(screen.getByRole('link', { name: messages.checkout.spei.trackCta })).toHaveAttribute('href', '/orders/ord-spei');
    expect(JSON.parse(window.localStorage.getItem('tcg.cart')!).ids).toEqual([]);
    expect(screen.queryByTestId('card-modal')).toBeNull();
  });
});

describe('SPEI con cuenta: recargar o volver más tarde', () => {
  const emptyCart = () => window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: [], updatedAt: Date.now() }));

  it('con un pedido esperando transferencia, el carrito vacío lleva a sus datos', async () => {
    emptyCart();
    vi.mocked(getOrders).mockResolvedValue(list([
      { id: 'ord-spei', orderNumber: 'TCG-000123', status: 'pending', paymentMethod: 'spei', totalCents: 1, createdAt: '2030-01-01T00:00:00Z' },
      { id: 'ord-card', orderNumber: 'TCG-000124', status: 'pending', paymentMethod: 'card', totalCents: 1, createdAt: '2030-01-01T00:00:00Z' },
      { id: 'ord-paid', orderNumber: 'TCG-000125', status: 'settled', paymentMethod: 'spei', totalCents: 1, createdAt: '2030-01-01T00:00:00Z' },
    ]));
    mount();
    const notice = await screen.findByTestId('pending-spei-orders');
    const links = within(notice).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/orders/ord-spei');
    expect(links[0]).toHaveTextContent('TCG-000123');
  });

  it('con SPEI apagado (producción hoy) el carrito vacío no consulta pedidos ni cambia', async () => {
    emptyCart();
    vi.mocked(getPublicShippingRule).mockResolvedValue(rule(false));
    mount();
    await screen.findByText(es.checkout.empty);
    await vi.waitFor(() => expect(getPublicShippingRule).toHaveBeenCalled());
    expect(getOrders).not.toHaveBeenCalled();
    expect(screen.queryByTestId('pending-spei-orders')).toBeNull();
  });

  it('invitado con el carrito vacío: no consulta pedidos', async () => {
    emptyCart();
    setStoredUser(null);
    mount();
    await screen.findByText(es.checkout.empty);
    await vi.waitFor(() => expect(getPublicShippingRule).toHaveBeenCalled());
    expect(getOrders).not.toHaveBeenCalled();
  });
});
