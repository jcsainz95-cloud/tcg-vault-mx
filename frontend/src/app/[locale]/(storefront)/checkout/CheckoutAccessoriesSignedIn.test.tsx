import { describe, it, expect, beforeEach, vi, type MockInstance } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { setStoredUser } from '@/lib/session';
import { setRuntimeConsent } from '@/lib/measurement/track';
import * as api from '@/lib/api';
import { accCard, accDetail, quoteLine } from '@/test/accessories.testkit';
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

/** La cotización del mock más los renglones de accesorio que se le pidieron (cifras de «servidor»). */
function quoteWithAsked() {
  const real = api.getCheckoutQuote;
  return async (...a: Parameters<typeof api.getCheckoutQuote>): Promise<CheckoutQuoteResponse> => {
    const base = await real(a[0]);
    const asked = a[2]?.accessoryLines ?? [];
    return {
      ...base,
      accessoryLines: asked.map((l) => quoteLine({ accessoryId: l.accessoryId, name: `Renglón ${l.accessoryId}`, quantity: l.quantity })),
    };
  };
}

const SUGGESTED = accCard({ id: 'acc-9', name: 'Toploaders x25', category: 'toploaders', priceCents: 12000 });
const region = () => screen.queryByRole('region', { name: '¿Te falta algo?' });
const cartAccessories = () => JSON.parse(window.localStorage.getItem('tcg.cart')!).accessories;
const desktopPay = () => within(screen.getByRole('complementary')).getByRole('button', { name: /Pagar/ });

describe('§SURTIDO SUR-3..5 · «¿Te falta algo?» con sesión', () => {
  let suggest: MockInstance<typeof api.getAccessorySuggestions>;
  beforeEach(() => {
    suggest = vi.spyOn(api, 'getAccessorySuggestions').mockResolvedValue({ items: [SUGGESTED] });
  });

  it('se ve con el subtítulo de bóveda, entre «Tu dirección» y las notas legales, fuera del resumen', async () => {
    seed(['inv-1002'], [{ id: 'acc-1', qty: 1 }]);
    const answer = quoteWithAsked(); // antes del espía: si no, se captura a sí mismo
    vi.spyOn(api, 'getCheckoutQuote').mockImplementation(answer);
    renderWithProviders(<CheckoutView />, 'es');

    const block = await screen.findByRole('region', { name: '¿Te falta algo?' });
    expect(block).toHaveTextContent('Accesorios que se guardan en tu bóveda.');
    expect(block).not.toHaveTextContent('mismo envío');
    const address = await screen.findByTestId('vault-address-summary');
    expect(address.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(block.compareDocumentPosition(screen.getByText('Ver términos')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('complementary')).not.toContainElement(block);
    expect(suggest.mock.calls[0][0]).toEqual(['acc-1']); // exclude = lo que ya está en el carrito
  });

  it('«Agregar» suma 1 al carrito, lo mide, entra a la cotización y «Pagar» queda apagado mientras se re-cotiza', async () => {
    const usr = userEvent.setup();
    vi.stubEnv('NEXT_PUBLIC_MEASUREMENT_MODE', 'on');
    window.history.replaceState(null, '', '/es/checkout');
    const gtag = vi.fn();
    (window as unknown as { gtag: unknown }).gtag = gtag;
    setRuntimeConsent({ analytics: true, ads: true });
    seed(['inv-1002'], []);
    const answer = quoteWithAsked();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const quote = vi.spyOn(api, 'getCheckoutQuote').mockImplementation(async (...a) => {
      if (a[2]?.accessoryLines?.length) await gate;
      return answer(...a);
    });
    const session = vi.spyOn(api, 'createCheckoutSession');
    renderWithProviders(<CheckoutView />, 'es');

    await screen.findByTestId('vault-address-summary');
    await screen.findByRole('region', { name: '¿Te falta algo?' });
    expect(desktopPay()).toBeEnabled();
    expect(desktopPay()).toHaveTextContent('MX$');

    await usr.click(screen.getByRole('button', { name: 'Agregar Toploaders x25 al carrito' }));
    expect(cartAccessories()).toEqual([{ id: 'acc-9', qty: 1 }]);
    const added = gtag.mock.calls.filter((c) => c[1] === 'add_to_cart').map((c) => c[2]);
    expect(added).toHaveLength(1);
    expect(added[0].items[0]).toMatchObject({ item_id: 'a_acc-9' });
    // 💰 Re-cotizando: ni se puede pagar ni se anuncia el total viejo.
    await waitFor(() => expect(desktopPay()).toBeDisabled());
    expect(desktopPay()).not.toHaveTextContent('MX$');
    await usr.click(desktopPay());
    expect(session).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /En el carrito/ })).toHaveAttribute('aria-disabled', 'true');

    await act(async () => release());
    expect(await screen.findByTestId('cart-accessory-acc-9')).toBeInTheDocument();
    expect(screen.getByTestId('accessories-to-vault')).toBeInTheDocument();
    await waitFor(() => expect(desktopPay()).toBeEnabled());
    expect(desktopPay()).toHaveTextContent('MX$');
    expect(quote.mock.calls.at(-1)![2]).toEqual({ accessoryLines: [{ accessoryId: 'acc-9', quantity: 1 }], deckPulls: [] });
    // Lo agregado aquí no entra en `exclude`: la lista no se vuelve a pedir ni salta.
    expect(suggest).toHaveBeenCalledTimes(1);
    setRuntimeConsent(null);
    delete (window as unknown as { gtag?: unknown }).gtag;
    window.history.replaceState(null, '', '/');
    vi.unstubAllEnvs();
  });

  it('«No, gracias» lo oculta y no toca el carrito', async () => {
    const usr = userEvent.setup();
    seed(['inv-1002'], []);
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByRole('region', { name: '¿Te falta algo?' });
    await usr.click(screen.getByRole('button', { name: 'No, gracias' }));
    expect(region()).not.toBeInTheDocument();
    expect(cartAccessories()).toEqual([]);
  });

  it('una seed por visita: iniciar sesión en el checkout conserva la seed y el «No, gracias»', async () => {
    const usr = userEvent.setup();
    setStoredUser(null);
    seed(['inv-1002'], []);
    renderWithProviders(<CheckoutView />, 'es');

    await screen.findByRole('region', { name: '¿Te falta algo?' });
    const first = suggest.mock.calls[0][1];
    expect(Number.isInteger(first)).toBe(true);
    act(() => setStoredUser(USER));
    await screen.findByTestId('vault-address-summary');
    expect(await screen.findByRole('region', { name: '¿Te falta algo?' })).toHaveTextContent('tu bóveda');
    expect(suggest.mock.calls.every((c) => c[1] === first)).toBe(true);

    await usr.click(screen.getByRole('button', { name: 'No, gracias' }));
    act(() => setStoredUser(null));
    await waitFor(() => expect(screen.queryByTestId('vault-address-summary')).not.toBeInTheDocument());
    expect(region()).not.toBeInTheDocument();
  });
});

describe('§SURTIDO SUR-5 · barra fija (móvil) durante la re-cotización', () => {
  setCheckoutViewport('mobile');

  it('«Pagar» queda apagado hasta que llega la cotización con el accesorio', async () => {
    const usr = userEvent.setup();
    vi.spyOn(api, 'getAccessorySuggestions').mockResolvedValue({ items: [SUGGESTED] });
    seed(['inv-1002'], []);
    const answer = quoteWithAsked();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    vi.spyOn(api, 'getCheckoutQuote').mockImplementation(async (...a) => {
      if (a[2]?.accessoryLines?.length) await gate;
      return answer(...a);
    });
    renderWithProviders(<CheckoutView />, 'es');
    const pay = () => within(screen.getByTestId('checkout-pay-bar')).getByRole('button', { name: /Pagar/ });
    await screen.findByRole('region', { name: '¿Te falta algo?' });
    await waitFor(() => expect(pay()).toBeEnabled());

    await usr.click(screen.getByRole('button', { name: 'Agregar Toploaders x25 al carrito' }));
    await waitFor(() => expect(pay()).toBeDisabled());
    await act(async () => release());
    await waitFor(() => expect(pay()).toBeEnabled());
  });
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
