import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { setStoredUser } from '@/lib/session';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import { accCard, breakdownOf, guestQuote, quoteLine } from '@/test/accessories.testkit';
import type { CheckoutQuoteResponse, CheckoutSessionResponse, UserDTO } from '@/types/contract';

/**
 * Revisión de §SURTIDO (SUR-QA-2/3/4/5, SUR-S3): el carrito no cambia mientras se paga, el modal anuncia lo que se
 * cobra, solo sale del carrito lo comprado, un accesorio agotado se corrige solo y el bloque no pierde el foco.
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
import { GuestCheckoutView } from './GuestCheckoutView';
import { clearAccessoryNotices } from './accessory-notice';
import { setCheckoutViewport } from './test-viewport';

setCheckoutViewport('desktop');

const USER: UserDTO = { id: 'u-1', email: 'cliente@example.com', name: 'Cliente', role: 'customer', locale: 'es', emailVerified: true };
const SUGGESTED = accCard({ id: 'acc-9', name: 'Toploaders x25', category: 'toploaders', priceCents: 12000 });
const ADD = 'Agregar Toploaders x25 al carrito';

function seed(ids: string[], accessories: { id: string; qty: number }[]) {
  window.localStorage.setItem('tcg.cart', JSON.stringify({ ids, accessories, deckPulls: [], updatedAt: Date.now() }));
}
const stored = () => JSON.parse(window.localStorage.getItem('tcg.cart')!);
/** Lo que haría otra pestaña: un accesorio entra al carrito sin pasar por los controles (apagados) de esta. */
function addFromElsewhere(id: string) {
  const c = stored();
  window.localStorage.setItem('tcg.cart', JSON.stringify({ ...c, accessories: [...c.accessories, { id, qty: 1 }] }));
  act(() => {
    window.dispatchEvent(new Event('tcg.cart.changed'));
  });
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const lines = (asked: { accessoryId: string; quantity: number }[]) =>
  asked.map((l) => quoteLine({ accessoryId: l.accessoryId, name: `Renglón ${l.accessoryId}`, quantity: l.quantity }));

/** Cotización con cuenta: la del mock con los renglones pedidos y lo que la prueba quiera encima. */
function mockQuote(over: (asked: { accessoryId: string; quantity: number }[]) => Partial<CheckoutQuoteResponse> = () => ({}), gate?: Promise<void>) {
  const real = api.getCheckoutQuote;
  return vi.spyOn(api, 'getCheckoutQuote').mockImplementation(async (ids, _code, extras) => {
    const asked = extras?.accessoryLines ?? [];
    if (gate && asked.length) await gate;
    const base = await real(ids);
    return { ...base, accessoryLines: lines(asked), ...over(asked) };
  });
}

/** El total de la SESIÓN, a propósito distinto de cualquier cotización. */
const SESSION = {
  orderId: 'ord-1',
  orderNumber: 'TCG-000200',
  breakdown: breakdownOf(19800, 17500, 55_555),
  stripe: { paymentIntentId: 'pi_1', clientSecret: 'cs_1' },
} as unknown as CheckoutSessionResponse;

const aside = () => screen.getByRole('complementary');
const desktopPay = () => within(aside()).getByRole('button', { name: /Pagar/ });

async function ready() {
  await screen.findByTestId('vault-address-summary');
  await screen.findByRole('region', { name: '¿Te falta algo?' });
  await waitFor(() => expect(desktopPay()).toBeEnabled());
}

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearAccessoryNotices();
  setStoredUser(USER);
  vi.spyOn(api, 'getAccessorySuggestions').mockResolvedValue({ items: [SUGGESTED] });
});

describe('SUR-QA-2 · con cuenta: el carrito no cambia entre «Pagar» y el cierre del pago', () => {
  it('controles apagados con la sesión en vuelo, el modal dice el total de la SESIÓN y solo sale lo comprado', async () => {
    const usr = userEvent.setup();
    seed(['inv-1002'], [{ id: 'acc-1', qty: 2 }]);
    mockQuote();
    const session = deferred<CheckoutSessionResponse>();
    vi.spyOn(api, 'createCheckoutSession').mockReturnValue(session.promise);
    renderWithProviders(<CheckoutView />, 'es');
    await ready();

    await usr.click(desktopPay());
    const add = screen.getByRole('button', { name: ADD });
    expect(add).toBeDisabled();
    const row = screen.getByTestId('cart-accessory-acc-1');
    expect(within(row).getByRole('button', { name: 'Agregar una' })).toBeDisabled();
    expect(within(row).getByRole('button', { name: /Quitar Renglón/ })).toBeDisabled();
    for (const b of screen.getAllByRole('button', { name: 'Quitar' })) expect(b).toBeDisabled();
    await usr.click(add);
    expect(stored().accessories).toEqual([{ id: 'acc-1', qty: 2 }]);

    await act(async () => session.resolve(SESSION));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /555\.55/ })).toBeInTheDocument();
    expect(add).toBeDisabled();

    addFromElsewhere('acc-9');
    await usr.click(within(dialog).getByRole('button', { name: /555\.55/ }));
    await waitFor(() => expect(stored().ids).toEqual([]), { timeout: 3000 });
    expect(stored().accessories).toEqual([{ id: 'acc-9', qty: 1 }]);
  });

  it('si la sesión falla, los controles vuelven', async () => {
    const usr = userEvent.setup();
    seed(['inv-1002'], []);
    mockQuote();
    const session = deferred<CheckoutSessionResponse>();
    vi.spyOn(api, 'createCheckoutSession').mockReturnValue(session.promise);
    renderWithProviders(<CheckoutView />, 'es');
    await ready();
    await usr.click(desktopPay());
    expect(screen.getByRole('button', { name: ADD })).toBeDisabled();
    await act(async () => session.reject(new ApiClientError(500, { code: 'INTERNAL', message: 'x' })));
    await waitFor(() => expect(screen.getByRole('button', { name: ADD })).toBeEnabled());
  });
});

async function fillGuestForm(usr: ReturnType<typeof userEvent.setup>) {
  await screen.findByLabelText('Correo electrónico');
  await usr.type(screen.getByLabelText('Correo electrónico'), 'juan@dominio.com');
  await usr.click(screen.getByRole('checkbox', { name: /Confirmo que/ }));
  await usr.type(screen.getByLabelText('Nombre'), 'Juan');
  await usr.type(screen.getByLabelText('Apellidos'), 'Pérez');
  await usr.type(screen.getByLabelText('Calle y número'), 'Av. Reforma 123');
  await usr.type(screen.getByLabelText('Código postal'), '06600');
  await screen.findByRole('option', { name: 'Juárez' });
  await usr.selectOptions(screen.getByRole('combobox', { name: 'Colonia' }), 'Juárez');
  await usr.type(screen.getByLabelText('Teléfono'), '5512345678');
  await usr.click(screen.getByRole('checkbox', { name: /Acepto los términos/ }));
}

function mockGuestQuote(gate?: Promise<void>) {
  return vi.spyOn(api, 'getGuestCheckoutQuote').mockImplementation(async (_ids, _e, _r, extras) => {
    const asked = extras?.accessoryLines ?? [];
    if (gate && asked.some((a) => a.accessoryId === 'acc-9')) await gate;
    return guestQuote({ accessoryLines: lines(asked) });
  });
}
const GUEST_SESSION = {
  ...SESSION,
  checkoutToken: 'tok',
  checkoutTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
} as unknown as Awaited<ReturnType<typeof api.createGuestCheckoutSession>>;
const guest = () => renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'es');

describe('SUR-QA-2 · invitado: la misma carrera', () => {
  it('controles apagados con la sesión en vuelo y solo sale del carrito lo comprado', async () => {
    const usr = userEvent.setup();
    setStoredUser(null);
    seed([], [{ id: 'acc-1', qty: 1 }]);
    mockGuestQuote();
    const session = deferred<Awaited<ReturnType<typeof api.createGuestCheckoutSession>>>();
    vi.spyOn(api, 'createGuestCheckoutSession').mockReturnValue(session.promise);
    guest();
    await fillGuestForm(usr);
    await usr.click(desktopPay());

    const add = screen.getByRole('button', { name: ADD });
    expect(add).toBeDisabled();
    expect(within(screen.getByTestId('cart-accessory-acc-1')).getByRole('button', { name: /Quitar Renglón/ })).toBeDisabled();

    await act(async () => session.resolve(GUEST_SESSION));
    const dialog = await screen.findByRole('dialog');
    addFromElsewhere('acc-9');
    await usr.click(within(dialog).getByRole('button', { name: /555\.55/ }));
    await waitFor(() => expect(stored().accessories).toEqual([{ id: 'acc-9', qty: 1 }]), { timeout: 3000 });
  });
});

describe('SUR-QA-3 · accesorio agotado con cuenta', () => {
  it('agotado ⇒ sale del carrito con aviso; con menos existencias ⇒ baja la cantidad', async () => {
    seed(['inv-1002'], [{ id: 'acc-1', qty: 1 }, { id: 'acc-2', qty: 5 }]);
    mockQuote((asked) => {
      const gone = asked.some((a) => a.accessoryId === 'acc-1') ? [{ accessoryId: 'acc-1', name: 'Fundas', reason: 'sold_out' as const }] : [];
      const short = asked.some((a) => a.accessoryId === 'acc-2' && a.quantity > 2)
        ? [{ accessoryId: 'acc-2', name: 'Carpeta', reason: 'insufficient' as const, availableQty: 2 }]
        : [];
      return { unavailableAccessories: [...gone, ...short] };
    });
    renderWithProviders(<CheckoutView />, 'es');
    await waitFor(() => expect(stored().accessories).toEqual([{ id: 'acc-2', qty: 2 }]));
    const notices = await screen.findByTestId('accessory-notices');
    expect(notices).toHaveTextContent('Fundas');
    expect(notices).toHaveTextContent('Carpeta');
  });

  it('409 al pagar ⇒ mensaje traducido sin ids, carrito corregido y nueva cotización', async () => {
    const usr = userEvent.setup();
    seed(['inv-1002'], [{ id: 'acc-1', qty: 2 }]);
    const quote = mockQuote();
    vi.spyOn(api, 'createCheckoutSession').mockRejectedValue(
      new ApiClientError(409, { code: 'ACCESSORY_INSUFFICIENT_STOCK', message: 'Accessory acc-1 has 1 left', details: { accessoryId: 'acc-1', availableQty: 1 } }),
    );
    renderWithProviders(<CheckoutView />, 'es');
    await ready();
    await usr.click(desktopPay());
    expect(
      await screen.findByText('Ya no hay suficientes Renglón acc-1: quedan 1. No se cobró nada. Ajustamos la cantidad: revisa y vuelve a pagar.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Accessory acc-1/)).not.toBeInTheDocument();
    await waitFor(() => expect(quote.mock.calls.at(-1)![2]?.accessoryLines).toEqual([{ accessoryId: 'acc-1', quantity: 1 }]));
  });
});

describe('SUR-S3 · `pay()` no crea sesión mientras se re-cotiza', () => {
  it('«Reintentar» (no se apaga solo) no hace nada con la cotización vieja en pantalla', async () => {
    const usr = userEvent.setup();
    seed(['inv-1002'], []);
    const gate = deferred<void>();
    mockQuote(undefined, gate.promise);
    const session = vi
      .spyOn(api, 'createCheckoutSession')
      .mockRejectedValue(new ApiClientError(409, { code: 'PAYMENT_IN_PROGRESS', message: 'x', details: {} }));
    renderWithProviders(<CheckoutView />, 'es');
    await ready();
    await usr.click(desktopPay());
    const retry = await within(aside()).findByRole('button', { name: /Reintentar/ });
    expect(session).toHaveBeenCalledTimes(1);

    await usr.click(screen.getByRole('button', { name: ADD }));
    await usr.click(retry);
    expect(session).toHaveBeenCalledTimes(1);
    await act(async () => gate.resolve());
  });
});

describe('SUR-QA-4 · «Agregar» conserva el foco y el sitio', () => {
  it('el foco se queda en el botón y el empujón del renglón nuevo se compensa con scroll', async () => {
    const usr = userEvent.setup();
    seed(['inv-1002'], []);
    mockQuote();
    const scrollBy = vi.fn();
    window.scrollBy = scrollBy as unknown as typeof window.scrollBy;
    renderWithProviders(<CheckoutView />, 'es');
    await ready();
    const add = screen.getByRole('button', { name: ADD });
    // jsdom no maqueta: el botón «baja» 268 px cuando el renglón nuevo aparece en el carrito.
    vi.spyOn(add, 'getBoundingClientRect').mockImplementation(
      () => ({ top: screen.queryByTestId('cart-accessory-acc-9') ? 768 : 500 }) as DOMRect,
    );
    await usr.click(add);
    await screen.findByTestId('cart-accessory-acc-9');
    await waitFor(() => expect(scrollBy).toHaveBeenCalledWith({ top: 268, behavior: 'instant' }));
    const same = screen.getByRole('button', { name: /En el carrito/ });
    expect(same).toHaveFocus();
    // jsdom no tira el foco de un botón `disabled`; el navegador sí.
    expect(same).not.toHaveAttribute('disabled');
    await usr.click(same);
    expect(stored().accessories).toEqual([{ id: 'acc-9', qty: 1 }]);
  });
});

describe('SUR-QA-5 · mientras re-cotiza no se anuncia el total anterior', () => {
  it('con cuenta, escritorio: dice «Actualizando…»', async () => {
    const usr = userEvent.setup();
    seed(['inv-1002'], []);
    const gate = deferred<void>();
    mockQuote(undefined, gate.promise);
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByRole('region', { name: '¿Te falta algo?' });
    await screen.findByTestId('vault-address-summary');
    expect(aside()).not.toHaveTextContent('Actualizando…');
    await usr.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() => expect(aside()).toHaveTextContent('Actualizando…'));
    await act(async () => gate.resolve());
    await waitFor(() => expect(aside()).not.toHaveTextContent('Actualizando…'));
  });

  it('invitado: resumen «Actualizando…», y el importe de una sesión cerrada no sobrevive a un cambio de carrito', async () => {
    const usr = userEvent.setup();
    setStoredUser(null);
    seed([], [{ id: 'acc-1', qty: 1 }]);
    const gate = deferred<void>();
    mockGuestQuote(gate.promise);
    vi.spyOn(api, 'createGuestCheckoutSession').mockResolvedValue(GUEST_SESSION);
    guest();
    await fillGuestForm(usr);
    await usr.click(desktopPay());
    const dialog = await screen.findByRole('dialog');
    await usr.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(desktopPay()).toHaveTextContent('555.55');
    await usr.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() => expect(aside()).toHaveTextContent('Actualizando…'));
    expect(desktopPay()).not.toHaveTextContent('555.55');
    await act(async () => gate.resolve());
  });
});

describe('SUR-QA-5 · barra fija (móvil)', () => {
  setCheckoutViewport('mobile');

  it('con cuenta, móvil: dice «Actualizando…»', async () => {
    const usr = userEvent.setup();
    seed(['inv-1002'], []);
    const gate = deferred<void>();
    mockQuote(undefined, gate.promise);
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByRole('region', { name: '¿Te falta algo?' });
    await screen.findByTestId('vault-address-summary');
    expect(screen.getByTestId('checkout-pay-bar')).not.toHaveTextContent('Actualizando…');
    await usr.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() => expect(screen.getByTestId('checkout-pay-bar')).toHaveTextContent('Actualizando…'));
    await act(async () => gate.resolve());
    await waitFor(() => expect(screen.getByTestId('checkout-pay-bar')).not.toHaveTextContent('Actualizando…'));
  });
});
