import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { setStoredUser } from '@/lib/session';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import { resetMockDiscounts } from '@/lib/mock/discounts';
import { breakdownOf } from '@/test/accessories.testkit';
import type { CheckoutSessionResponse, UserDTO } from '@/types/contract';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/checkout',
}));

// eslint-disable-next-line import/first
import { CheckoutView } from './CheckoutView';
// eslint-disable-next-line import/first
import { setCheckoutViewport } from './test-viewport';

setCheckoutViewport('desktop');

/** §CREDITO-TIENDA · checkout con cuenta contra el simulador (apagado salvo que la prueba lo encienda). */
const USER: UserDTO = { id: 'u-cr', email: 'cliente@example.com', name: 'Cliente', role: 'customer', locale: 'es', emailVerified: true };

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  resetMockDiscounts();
  setStoredUser(USER);
  window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: ['inv-1002'], accessories: [], deckPulls: [], updatedAt: Date.now() }));
});

const aside = () => screen.getByRole('complementary');
const money = (c: number) => `MX$${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(c / 100)}`;

async function ready() {
  renderWithProviders(<CheckoutView />, 'es');
  await within(await screen.findByRole('complementary')).findByTestId('amount-breakdown');
  await screen.findByTestId('vault-address-summary');
}

describe('§CREDITO-TIENDA · checkout con cuenta', () => {
  it('apagado / sin saldo: no hay casilla y las llamadas son las de hoy', async () => {
    const quote = vi.spyOn(api, 'getCheckoutQuote');
    await ready();
    expect(screen.queryByTestId('store-credit-section')).toBeNull();
    expect(quote.mock.calls.every((c) => c.length === 1)).toBe(true);
  });

  it('mixto: pinta crédito y tarjeta del servidor y la sesión lleva `expectedCreditCents`', async () => {
    window.localStorage.setItem('tcg.mock.storeCredit', 'on');
    window.localStorage.setItem('tcg.mock.storeCredit.balance', '5000');
    const session = vi.spyOn(api, 'createCheckoutSession');
    const user = userEvent.setup();
    await ready();
    await user.click(screen.getByRole('checkbox', { name: /Usar mi crédito \(MX\$50\.00\)/ }));
    const summary = await within(aside()).findByTestId('store-credit-summary');
    const served = await api.getCheckoutQuote(['inv-1002'], undefined, undefined, true);
    expect(summary).toHaveTextContent(money(served.storeCredit!.cardCents));
    expect(screen.queryByRole('button', { name: '¿Tienes un código?' })).toBeNull();
    await user.click(within(aside()).getByRole('button', { name: `Pagar ${money(served.storeCredit!.cardCents)}` }));
    await waitFor(() => expect(session).toHaveBeenCalledWith(['inv-1002'], undefined, undefined, { expectedCreditCents: 5000 }));
  });

  it('100 % crédito: «Pagar con mi crédito», sin Stripe, confirmación propia', async () => {
    window.localStorage.setItem('tcg.mock.storeCredit', 'on');
    window.localStorage.setItem('tcg.mock.storeCredit.balance', '99999999');
    const user = userEvent.setup();
    await ready();
    await user.click(screen.getByRole('checkbox', { name: /Usar mi crédito/ }));
    await user.click(await within(aside()).findByRole('button', { name: 'Pagar con mi crédito' }));
    expect(await screen.findByRole('heading', { name: 'Pagado con tu crédito' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('409 STORE_CREDIT_CHANGED: no abre el cobro, avisa y vuelve a cotizar', async () => {
    window.localStorage.setItem('tcg.mock.storeCredit', 'on');
    vi.spyOn(api, 'createCheckoutSession').mockRejectedValue(new ApiClientError(409, { code: 'STORE_CREDIT_CHANGED', message: 'x' }));
    const quote = vi.spyOn(api, 'getCheckoutQuote');
    const user = userEvent.setup();
    await ready();
    await user.click(screen.getByRole('checkbox', { name: /Usar mi crédito/ }));
    await within(aside()).findByTestId('store-credit-summary');
    const before = quote.mock.calls.length;
    await user.click(within(aside()).getByRole('button', { name: /Pagar/ }));
    expect(await screen.findByText('Tu crédito cambió. Revisa el total y vuelve a pagar.')).toBeInTheDocument();
    await waitFor(() => expect(quote.mock.calls.length).toBeGreaterThan(before));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('con un código aplicado la casilla queda apagada y lo explica', async () => {
    window.localStorage.setItem('tcg.mock.storeCredit', 'on');
    const user = userEvent.setup();
    await ready();
    await user.click(screen.getByRole('button', { name: '¿Tienes un código?' }));
    await user.type(screen.getByLabelText('Código de descuento'), 'SEPT10');
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    await within(aside()).findByTestId('amount-breakdown-discount');
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /Usar mi crédito/ })).toBeDisabled());
    expect(screen.getByTestId('store-credit-section')).toHaveTextContent('no se combina con códigos');
  });
});

/** La casilla y las cifras mientras se crea la sesión y con el pago abierto: manda la SESIÓN. */
describe('§CREDITO-TIENDA · sesión en vuelo y pago abierto', () => {
  const refocus = () =>
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });

  async function checked(balance: string) {
    window.localStorage.setItem('tcg.mock.storeCredit', 'on');
    window.localStorage.setItem('tcg.mock.storeCredit.balance', balance);
    const user = userEvent.setup();
    await ready();
    await user.click(screen.getByRole('checkbox', { name: /Usar mi crédito/ }));
    await within(aside()).findByTestId('store-credit-summary');
    return user;
  }

  it('casilla apagada en vuelo y con el pago abierto; el total no cambia aunque se relea la cotización', async () => {
    let resolve!: (v: CheckoutSessionResponse) => void;
    vi.spyOn(api, 'createCheckoutSession').mockReturnValue(new Promise((r) => (resolve = r)));
    const quote = vi.spyOn(api, 'getCheckoutQuote');
    const user = await checked('5000');
    const shown = within(aside()).getByTestId('store-credit-summary').textContent;
    const box = screen.getByRole('checkbox', { name: /Usar mi crédito/ });
    await user.click(within(aside()).getByRole('button', { name: /Pagar/ }));
    expect(box).toBeDisabled();

    // Otra pestaña gasta saldo: la cotización releída ya no dice lo mismo, la pantalla sí.
    window.localStorage.setItem('tcg.mock.storeCredit.balance', '100');
    const before = quote.mock.calls.length;
    refocus();
    await waitFor(() => expect(quote.mock.calls.length).toBeGreaterThan(before));
    await act(() => new Promise((r) => setTimeout(r, 400)));
    expect(within(aside()).getByTestId('store-credit-summary').textContent).toBe(shown);

    await act(async () =>
      resolve({
        orderId: 'ord-1',
        orderNumber: 'TCG-000300',
        breakdown: breakdownOf(55_000, 0, 55_555),
        storeCredit: { appliedCents: 4_444, cardCents: 51_111 },
        stripe: { paymentIntentId: 'pi_cr', clientSecret: 'cs_cr' },
      } as unknown as CheckoutSessionResponse),
    );
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(money(51_111));
    const side = screen.getByRole('complementary', { hidden: true });
    const summary = within(side).getByTestId('store-credit-summary');
    expect(summary).toHaveTextContent(money(4_444));
    expect(summary).toHaveTextContent(money(51_111));
    expect(within(side).getByTestId('amount-breakdown')).toHaveTextContent(money(55_555));
    expect(screen.getByRole('checkbox', { name: /Usar mi crédito/, hidden: true })).toBeDisabled();
  });

  it('con la casilla marcada y el crédito releyéndose, «Reintentar» no crea una sesión sin crédito', async () => {
    const session = vi
      .spyOn(api, 'createCheckoutSession')
      .mockRejectedValue(new ApiClientError(409, { code: 'PAYMENT_IN_PROGRESS', message: 'x' }));
    const user = await checked('5000');
    await user.click(within(aside()).getByRole('button', { name: /Pagar/ }));
    const retry = await within(aside()).findByRole('button', { name: /intentar|reintentar/i });
    const quote = vi.spyOn(api, 'getCheckoutQuote').mockReturnValue(new Promise(() => {}));
    refocus();
    await waitFor(() => expect(quote).toHaveBeenCalled());
    await user.click(retry);
    expect(session).toHaveBeenCalledTimes(1);
  });
});
