import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { setStoredUser } from '@/lib/session';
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

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    createCheckoutSession: vi.fn(),
    getPublicShippingRule: vi.fn(),
  };
});

import { createCheckoutSession, getPublicShippingRule } from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import { CheckoutView } from './CheckoutView';
import { setCheckoutViewport } from './test-viewport';

setCheckoutViewport('desktop');

const user: UserDTO = { id: 'u-1', email: 'cliente@example.com', name: 'Cliente', role: 'customer', locale: 'es', emailVerified: true };
const MSG = 'No pudimos generar los datos de la transferencia. No se cobró nada; intenta de nuevo o paga con tarjeta.';

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: ['inv-1002'], updatedAt: Date.now() }));
  setStoredUser(user);
  vi.mocked(createCheckoutSession).mockReset();
  vi.mocked(getPublicShippingRule).mockResolvedValue({
    cardsOnlyFeeCents: 8900,
    sealedFeeCents: 12900,
    freeFromCents: 400_000,
    currency: 'MXN',
    ivaIncluded: true,
    v3Enabled: false,
    speiAvailable: true,
    speiTtlHours: 72,
  } as Awaited<ReturnType<typeof getPublicShippingRule>>);
});

describe('checkout con cuenta · SPEI sin instrucciones', () => {
  it('503 SPEI_INSTRUCTIONS_UNAVAILABLE y respuesta sin `payment`: mensaje propio, jamás el modal de tarjeta', async () => {
    vi.mocked(createCheckoutSession)
      .mockRejectedValueOnce(new ApiClientError(503, { code: 'SPEI_INSTRUCTIONS_UNAVAILABLE', message: 'x' }))
      .mockResolvedValueOnce({
        orderId: 'ord-1',
        orderNumber: 'TCG-000001',
        breakdown: { subtotalCents: 1000, ivaCents: 0, ivaRatePct: 16, processingFeeCents: 0, totalCents: 1000, currency: 'MXN', priceConvention: 'IVA_INCLUSIVE', ivaIncluded: true },
        stripe: { paymentIntentId: 'pi_1', clientSecret: null },
        reused: false,
        supersededOrderIds: [],
      } as unknown as Awaited<ReturnType<typeof createCheckoutSession>>);
    const usr = userEvent.setup();
    renderWithProviders(<CheckoutView />, 'es');
    await usr.click(await screen.findByTestId('payment-method-spei'));
    expect(screen.getByTestId('about-strip-payment')).toHaveTextContent('Pago por transferencia SPEI');
    await usr.click(await screen.findByRole('button', { name: /Obtener datos de transferencia/ }));
    expect(await screen.findByText(MSG)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    await usr.click(screen.getByRole('button', { name: /Obtener datos de transferencia/ }));
    expect(await screen.findByText(MSG)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    await usr.click(screen.getByRole('button', { name: 'Pagar con tarjeta' }));
    expect(screen.getByTestId('payment-method-card')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('about-strip-payment')).toHaveTextContent('Pago seguro con tarjeta');
  });
});
