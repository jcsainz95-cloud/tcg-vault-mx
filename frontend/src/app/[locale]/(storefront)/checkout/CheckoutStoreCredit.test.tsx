import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { setStoredUser } from '@/lib/session';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import { resetMockDiscounts } from '@/lib/mock/discounts';
import type { UserDTO } from '@/types/contract';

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
