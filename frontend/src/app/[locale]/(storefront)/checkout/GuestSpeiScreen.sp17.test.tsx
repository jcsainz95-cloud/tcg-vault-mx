import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import es from '../../../../../messages/es.json';
import en from '../../../../../messages/en.json';
import { setStoredUser } from '@/lib/session';
import { fillGuestDetails } from '@/test/guest-details';
import type { GuestCheckoutSessionResponse, SpeiPaymentDTO } from '@/types/contract';

/** SPEI-PANTALLA SP-17/18/19: la pantalla de la transferencia del invitado. */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: unknown; children: React.ReactNode }) => <a href={String(href)} {...props}>{children}</a>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/checkout',
}));
vi.mock('@/components/domain/StripePaymentModal', () => ({ StripePaymentModal: () => null }));
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, createGuestCheckoutSession: vi.fn(), getPublicShippingRule: vi.fn(), getSupportContact: vi.fn() };
});
import { createGuestCheckoutSession, getPublicShippingRule, getSupportContact } from '@/lib/api';
import { CheckoutView } from './CheckoutView';
import { GuestSpeiScreen } from './GuestSpeiScreen';
import { GUEST_RETRY_TOKEN_KEY } from './guest-retry-token';
import { setCheckoutViewport } from './test-viewport';
setCheckoutViewport('desktop');

const payment: SpeiPaymentDTO = { kind: 'spei', clabe: '646180000000000008', bankName: 'STP (prueba)', reference: '0000777', amountCents: 104_500, amountRemainingCents: 104_500, expiresAt: '2030-01-02T18:00:00.000Z' };

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: ['inv-1002'], updatedAt: Date.now() }));
  setStoredUser(null);
  document.documentElement.scrollTop = 500;
  vi.mocked(getSupportContact).mockResolvedValue({ contact: 'buzon@prueba.test' });
});

describe.each(['es', 'en'] as const)('pantalla del invitado (%s)', (locale) => {
  const m = (locale === 'es' ? es : en) as typeof es;

  it('SP-17: sube al inicio, foco en el título y el primer Tab va a «Copiar» el número', async () => {
    renderWithProviders(<GuestSpeiScreen orderNumber="TCG-000777" email="juan@dominio.com" payment={payment} trackToken="tok" />, locale);
    expect(screen.getByRole('heading', { level: 1, name: m.checkout.spei.screenTitle })).toHaveFocus();
    expect(document.documentElement.scrollTop).toBe(0);
    await userEvent.setup().tab();
    expect(screen.getByRole('button', { name: m.checkout.confirmation.copyOrderNumber })).toHaveFocus();
  });

  it('SP-18/31: bajo la nota del correo, cómo volver y a dónde escribir (literal del contrato)', async () => {
    renderWithProviders(<GuestSpeiScreen orderNumber="TCG-000777" email="juan@dominio.com" payment={payment} trackToken="tok" />, locale);
    await screen.findByText(/buzon@prueba\.test/);
    expect(screen.getByTestId('spei-guest-return')).toHaveTextContent(
      locale === 'es'
        ? 'Para volver a estos datos, abre el correo "Transferencia pendiente" y toca "Ver mi pedido". No hagas otro pedido. Si un dato de entrega está mal, escríbenos a buzon@prueba.test con tu número de pedido.'
        : 'To see these details again, open the "Pending transfer" email and tap "See my order". Do not place another order. If a delivery detail is wrong, write to buzon@prueba.test with your order number.',
    );
  });

  it('SP-31: sin buzón aún cargado se omite solo la frase del dato de entrega', () => {
    vi.mocked(getSupportContact).mockReturnValue(new Promise(() => {}));
    renderWithProviders(<GuestSpeiScreen orderNumber="TCG-000777" payment={payment} trackToken="tok" />, locale);
    const note = screen.getByTestId('spei-guest-return').textContent!;
    expect(note).toBe(m.checkout.spei.guestReturn);
    expect(note).not.toMatch(/\{contact\}|dato de entrega|delivery detail/);
  });

  it('con cuenta: ni el texto de invitado ni el foco en el título', () => {
    renderWithProviders(<GuestSpeiScreen orderNumber="TCG-000777" payment={payment} accountOrders orderId="ord-1" />, locale);
    expect(screen.queryByTestId('spei-guest-return')).toBeNull();
    expect(screen.getByTestId('spei-instructions')).toHaveFocus();
  });
});

describe('SP-17/19 · pagando de verdad', () => {
  it.each(['clic', 'Enter'])('con %s: foco en el título; sin token ni carrito guardados', async (how) => {
    vi.mocked(getPublicShippingRule).mockReset().mockResolvedValue({ cardsOnlyFeeCents: 8900, sealedFeeCents: 12900, freeFromCents: 400_000, currency: 'MXN', ivaIncluded: true, v3Enabled: false, speiAvailable: true, speiTtlHours: 24 } as Awaited<ReturnType<typeof getPublicShippingRule>>);
    vi.mocked(createGuestCheckoutSession).mockReset().mockResolvedValue({ orderId: 'ord-1', orderNumber: 'TCG-000777', breakdown: { subtotalCents: 1, shippingFeeCents: 0, processingFeeCents: 0, totalCents: 1 }, checkoutToken: 'tok', checkoutTokenExpiresAt: '2030-01-01T00:00:00.000Z', payment } as unknown as GuestCheckoutSessionResponse);
    const usr = userEvent.setup();
    renderWithProviders(<CheckoutView />, 'es');
    await usr.type(await screen.findByLabelText('Correo electrónico'), 'juan@dominio.com');
    await usr.click(screen.getByRole('checkbox', { name: /Confirmo que/ }));
    await fillGuestDetails(usr);
    await usr.click(screen.getByRole('checkbox', { name: /Acepto los términos/ }));
    await usr.click(screen.getByTestId('payment-method-spei'));
    const button = screen.getAllByRole('button', { name: es.checkout.paymentMethod.speiPay }).at(-1)!;
    await vi.waitFor(() => expect(button).toBeEnabled());
    if (how === 'clic') await usr.click(button);
    else {
      button.focus();
      await usr.keyboard('{Enter}');
    }
    const title = await screen.findByRole('heading', { level: 1, name: es.checkout.spei.screenTitle });
    await vi.waitFor(() => expect(title).toHaveFocus());
    expect(window.sessionStorage.getItem(GUEST_RETRY_TOKEN_KEY)).toBeNull();
    expect(JSON.parse(window.localStorage.getItem('tcg.cart')!).ids).toEqual([]);
  });
});
