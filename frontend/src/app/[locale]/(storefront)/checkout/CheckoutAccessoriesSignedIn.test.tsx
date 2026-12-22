import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { setStoredUser } from '@/lib/session';
import * as api from '@/lib/api';
import { accDetail, quoteLine } from '@/test/accessories.testkit';
import type { CheckoutQuoteResponse, UserDTO } from '@/types/contract';

/**
 * BWA-5 (`API_CONTRACT_BOVEDA_WA_ACC §2.1`): con cuenta, los accesorios y el paquete de energías viajan en la
 * cotización y en la sesión (`fulfillmentMode` vault), se pintan con cifras del servidor y llevan la nota de bóveda.
 */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/checkout',
}));

import { CheckoutView } from './CheckoutView';
import { setCheckoutViewport } from './test-viewport';

setCheckoutViewport('desktop');

const USER: UserDTO = { id: 'u-1', email: 'cliente@example.com', name: 'Cliente', role: 'customer', locale: 'es', emailVerified: true };
const SLEEVES = quoteLine({ accessoryId: 'acc-1', name: 'Penny sleeves x100', quantity: 2, lineTotalCents: 17800 });

function seed(ids: string[], accessories: { id: string; qty: number }[]) {
  window.localStorage.setItem('tcg.cart', JSON.stringify({ ids, accessories, deckPulls: [], updatedAt: Date.now() }));
}

async function withBreakdown(base: CheckoutQuoteResponse): Promise<CheckoutQuoteResponse> {
  return { ...base, accessoryLines: [SLEEVES] };
}

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  setStoredUser(USER);
  vi.spyOn(api, 'getAccessory').mockResolvedValue(accDetail({ id: 'acc-1', name: 'Penny sleeves x100' }));
});

describe('BWA-5 · checkout con cuenta con accesorios a bóveda', () => {
  it('manda accessoryLines a la cotización y a la sesión; pinta el renglón y la nota de bóveda', async () => {
    const usr = userEvent.setup();
    seed(['inv-1002'], [{ id: 'acc-1', qty: 2 }]);
    const real = api.getCheckoutQuote;
    const quote = vi.spyOn(api, 'getCheckoutQuote').mockImplementation(async (...a) => withBreakdown(await real(...a)));
    const session = vi.spyOn(api, 'createCheckoutSession');
    renderWithProviders(<CheckoutView />, 'es');

    expect(await screen.findByTestId('cart-accessory-acc-1')).toBeInTheDocument();
    expect(screen.getByTestId('accessories-to-vault')).toHaveTextContent('se guardan en tu bóveda');
    await waitFor(() => expect(quote).toHaveBeenCalled());
    expect(quote.mock.calls[0][2]).toEqual({ accessoryLines: [{ accessoryId: 'acc-1', quantity: 2 }], deckPulls: [] });

    await screen.findByTestId('vault-address-summary'); // §BOVEDA-DIRECCION: libreta leída ⇒ PAGAR encendido
    await usr.click(within(screen.getByRole('complementary')).getByRole('button', { name: /Pagar/ }));
    await waitFor(() => expect(session).toHaveBeenCalled());
    const args = session.mock.calls[0];
    expect(args[0]).toEqual(['inv-1002']);
    expect(args[3]).toEqual({ accessoryLines: [{ accessoryId: 'acc-1', quantity: 2 }], deckPulls: [] });
  });

  it('sin accesorios, la cotización es la de hoy (un solo argumento)', async () => {
    seed(['inv-1002'], []);
    const quote = vi.spyOn(api, 'getCheckoutQuote');
    renderWithProviders(<CheckoutView />, 'es');
    await waitFor(() => expect(quote).toHaveBeenCalled());
    expect(quote.mock.calls.every((c) => c.length === 1)).toBe(true);
  });

  it('carrito SOLO de accesorios: sí se cotiza (a bóveda)', async () => {
    seed([], [{ id: 'acc-1', qty: 1 }]);
    const real = api.getCheckoutQuote;
    const quote = vi.spyOn(api, 'getCheckoutQuote').mockImplementation(async (...a) => withBreakdown(await real(...a)));
    renderWithProviders(<CheckoutView />, 'es');
    await waitFor(() => expect(quote).toHaveBeenCalled());
    expect(quote.mock.calls[0][0]).toEqual([]);
  });
});
