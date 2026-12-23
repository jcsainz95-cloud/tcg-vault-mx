import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import es from '../../../../../messages/es.json';
import { setStoredUser } from '@/lib/session';
import { ApiClientError } from '@/lib/api-client';
import { fillGuestDetails } from '@/test/guest-details';
import type { UserDTO } from '@/types/contract';

/** SPEI-PANTALLA: cuándo se quita el aviso del 409 (§2) y que cada 409 lleve foco y vista a él (SP-16). */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/checkout',
}));
vi.mock('@/components/domain/StripePaymentModal', () => ({ StripePaymentModal: () => null }));
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, createCheckoutSession: vi.fn(), createGuestCheckoutSession: vi.fn(), getPublicShippingRule: vi.fn(), getGuestCheckoutQuote: vi.fn(actual.getGuestCheckoutQuote) };
});
vi.mock('@/lib/api/shipping-quote', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/shipping-quote')>();
  return { ...actual, postShippingQuote: vi.fn() };
});
import { createCheckoutSession, createGuestCheckoutSession, getGuestCheckoutQuote, getPublicShippingRule } from '@/lib/api';
import { postShippingQuote } from '@/lib/api/shipping-quote';
import { CheckoutView } from './CheckoutView';
import { setShippingQuoteDebounceMs } from './use-shipping-quote';
import { setCheckoutViewport } from './test-viewport';
setCheckoutViewport('desktop');

const user: UserDTO = { id: 'u-1', email: 'cliente@example.com', name: 'Cliente', role: 'customer', locale: 'es', emailVerified: true };
const rule = (v3 = false) => ({ cardsOnlyFeeCents: 8900, sealedFeeCents: 12900, freeFromCents: 40_000_000, currency: 'MXN', ivaIncluded: true, v3Enabled: v3, speiAvailable: true, speiTtlHours: 24, pickupLak: { enabled: true, name: 'Punto', address: 'Calle Inventada 1' } }) as Awaited<ReturnType<typeof getPublicShippingRule>>;
const conflict = () =>
  new ApiClientError(409, { code: 'PAYMENT_IN_PROGRESS', message: 'x', details: { orderId: 'ord-spei', orderNumber: 'TCG-000123', paymentMethod: 'spei', paymentExpiresAt: '2030-01-02T18:00:00.000Z' } });
const scroll = vi.fn();

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><NextIntlClientProvider locale="es" messages={es}><CheckoutView /></NextIntlClientProvider></QueryClientProvider>);
  return client;
}
const payButton = () => screen.getAllByRole('button', { name: /^(Pagar|Obtener datos)/ }).at(-1)!;
async function pay(usr: ReturnType<typeof userEvent.setup>) {
  await vi.waitFor(() => expect(payButton()).toBeEnabled());
  await usr.click(payButton());
  return screen.findByTestId('payment-in-progress');
}
async function guestTo409(usr: ReturnType<typeof userEvent.setup>) {
  setStoredUser(null);
  const client = mount();
  await usr.type(await screen.findByLabelText('Correo electrónico'), 'juan@dominio.com');
  await usr.click(screen.getByRole('checkbox', { name: /Confirmo que/ }));
  await fillGuestDetails(usr);
  await usr.click(screen.getByRole('checkbox', { name: /Acepto los términos/ }));
  await pay(usr);
  return client;
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: ['inv-1002', 'inv-1001'], updatedAt: Date.now() }));
  setStoredUser(user);
  scroll.mockReset();
  Element.prototype.scrollIntoView = scroll;
  vi.mocked(createCheckoutSession).mockReset().mockRejectedValue(conflict());
  vi.mocked(createGuestCheckoutSession).mockReset().mockRejectedValue(conflict());
  vi.mocked(getPublicShippingRule).mockReset().mockResolvedValue(rule());
});
afterEach(() => {
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});

describe.each(['cuenta', 'invitado'] as const)('SP-16 · foco y vista en cada 409 (%s)', (who) => {
  it('el primero y el repetido', async () => {
    const usr = userEvent.setup();
    if (who === 'cuenta') {
      mount();
      await screen.findByTestId('vault-address-summary');
      await pay(usr);
    } else {
      await guestTo409(usr);
    }
    const first = screen.getByTestId('payment-in-progress');
    expect(first).toHaveAttribute('role', 'alert');
    expect(first).toHaveFocus();
    expect(scroll.mock.contexts).toContain(first);
    scroll.mockClear();

    await usr.click(screen.getByTestId('payment-method-spei'));
    expect(screen.queryByTestId('payment-in-progress')).toBeNull();
    const again = await pay(usr);
    expect(again).toHaveFocus();
    expect(scroll.mock.contexts).toContain(again);
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ block: 'center' }));
  });
});

describe('§2 · el aviso se quita al cambiar cualquier dato que viaja al pagar (invitado)', () => {
  const change = (label: string | RegExp, value: string) => () => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  /** Interior y referencias van plegados (T5). */
  const folded = (label: string | RegExp, value: string) => () => {
    fireEvent.click(screen.getByRole('button', { name: new RegExp(es.checkout.guest.optionalFold.replace(/[()]/g, '\\$&')) }));
    change(label, value)();
  };
  it.each([
    ['nombre', change('Nombre', 'Otra')],
    ['apellidos', change('Apellidos', 'Distinta')],
    ['celular', change('Teléfono', '5587654321')],
    ['correo', change('Correo electrónico', 'otra@dominio.com')],
    ['calle', change('Calle y número', 'Calle Inventada 99')],
    ['colonia', () => {
      const el = screen.getByLabelText(/^Colonia/) as HTMLSelectElement | HTMLInputElement;
      const value = el instanceof HTMLSelectElement ? [...el.options].map((o) => o.value).find((v) => v && v !== el.value)! : 'Otra colonia';
      fireEvent.change(el, { target: { value } });
    }],
    ['código postal', change('Código postal', '06600')],
    ['interior', folded(es.addresses.line2, 'Int. 4')],
    ['referencias', folded(/^Referencias/, 'Portón negro')],
    ['entrega', () => fireEvent.click(screen.getByTestId('destination-pickup'))],
    ['método', () => fireEvent.click(screen.getByTestId('payment-method-spei'))],
    ['carrito', () => fireEvent.click(screen.getAllByRole('button', { name: /^Quitar/ })[0]!)],
  ])('%s', async (_name, act_) => {
    const usr = userEvent.setup();
    await guestTo409(usr);
    act_(); // `fireEvent` ya envuelve en `act`; otro `act` por fuera retrasaría el desplegado de los campos plegados
    await vi.waitFor(() => expect(screen.queryByTestId('payment-in-progress')).toBeNull());
  });

  it('el código de descuento', async () => {
    const usr = userEvent.setup();
    await guestTo409(usr);
    await usr.click(screen.getByRole('button', { name: '¿Tienes un código?' }));
    await usr.type(screen.getByLabelText('Código de descuento'), 'SEPT10');
    await usr.click(screen.getByRole('button', { name: 'Aplicar' }));
    await vi.waitFor(() => expect(screen.queryByTestId('payment-in-progress')).toBeNull());
  });
});

describe('§2 · un refresco de la cotización NO quita el aviso', () => {
  it('invitado: la cotización de envío se renueva (otro identificador e importe) y el aviso sigue', async () => {
    setShippingQuoteDebounceMs(0);
    setStoredUser(null);
    vi.mocked(getPublicShippingRule).mockResolvedValue(rule(true));
    const quote = (quoteId: string, shippingFeeCents: number) => ({ quoteId, shippingFeeCents, service: 'Paquetería', etaDays: 1, expiresAt: new Date(Date.now() + 30 * 60_000).toISOString() });
    vi.mocked(postShippingQuote).mockReset().mockResolvedValue(quote('sq-1', 21000));
    const usr = userEvent.setup();
    const client = await guestTo409(usr);
    vi.mocked(postShippingQuote).mockResolvedValue(quote('sq-2', 25500));
    await act(async () => {
      await client.refetchQueries();
    });
    await vi.waitFor(() => expect(vi.mocked(getGuestCheckoutQuote).mock.calls.some((c) => JSON.stringify(c).includes('sq-2'))).toBe(true));
    expect(screen.getByTestId('payment-in-progress')).toBeInTheDocument();
  });

  it('cuenta: se vuelve a leer todo y el aviso sigue', async () => {
    const usr = userEvent.setup();
    const client = mount();
    await screen.findByTestId('vault-address-summary');
    await pay(usr);
    await act(async () => {
      await client.refetchQueries();
    });
    expect(screen.getByTestId('payment-in-progress')).toBeInTheDocument();
  });
});
