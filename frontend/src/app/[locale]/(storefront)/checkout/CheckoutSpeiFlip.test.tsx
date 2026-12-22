import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import es from '../../../../../messages/es.json';
import { setStoredUser } from '@/lib/session';
import type { UserDTO } from '@/types/contract';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/checkout',
}));
vi.mock('@/components/domain/StripePaymentModal', () => ({
  StripePaymentModal: ({ open, clientSecret }: { open: boolean; clientSecret: string | null }) => (open ? <div data-testid="qa-card-modal">{clientSecret}</div> : null),
}));
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, createCheckoutSession: vi.fn(), getPublicShippingRule: vi.fn() };
});
import { createCheckoutSession, getPublicShippingRule } from '@/lib/api';
import { CheckoutView } from './CheckoutView';
import { setCheckoutViewport } from './test-viewport';
setCheckoutViewport('desktop');

const user: UserDTO = { id: 'u-1', email: 'cliente@example.com', name: 'Cliente', role: 'customer', locale: 'es', emailVerified: true };
const rule = (spei: boolean) => ({ cardsOnlyFeeCents: 8900, sealedFeeCents: 12900, freeFromCents: 400_000, currency: 'MXN', ivaIncluded: true, v3Enabled: false, speiAvailable: spei, speiTtlHours: 72 }) as Awaited<ReturnType<typeof getPublicShippingRule>>;
const cardSession = { orderId: 'ord-1', orderNumber: 'TCG-1', breakdown: { subtotalCents: 1000, ivaCents: 0, ivaRatePct: 16, processingFeeCents: 0, totalCents: 1000, currency: 'MXN', priceConvention: 'IVA_INCLUSIVE', ivaIncluded: true }, stripe: { paymentIntentId: 'pi_1', clientSecret: 'cs_qa_1' }, reused: false, supersededOrderIds: [] } as unknown as Awaited<ReturnType<typeof createCheckoutSession>>;

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><NextIntlClientProvider locale="es" messages={es}><CheckoutView /></NextIntlClientProvider></QueryClientProvider>);
  return client;
}
beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: ['inv-1002'], updatedAt: Date.now() }));
  setStoredUser(user);
  vi.mocked(createCheckoutSession).mockReset().mockResolvedValue(cardSession);
});

describe('§SPEI F1: SPEI desaparece tras elegirlo (cuenta)', () => {
  it('control: tarjeta ⇒ el modal abre', async () => {
    vi.mocked(getPublicShippingRule).mockResolvedValue(rule(true));
    const usr = userEvent.setup();
    mount();
    await screen.findByTestId('vault-address-summary'); // §BOVEDA-DIRECCION: libreta leída ⇒ PAGAR encendido
    await usr.click(await screen.findByRole('button', { name: /^Pagar/ }));
    expect(await screen.findByTestId('qa-card-modal')).toBeInTheDocument();
  });
  it('elige SPEI, el servidor deja de ofrecerlo ⇒ se cobra con tarjeta: ¿abre el modal?', async () => {
    vi.mocked(getPublicShippingRule).mockResolvedValue(rule(true));
    const usr = userEvent.setup();
    const client = mount();
    await usr.click(await screen.findByTestId('payment-method-spei'));
    vi.mocked(getPublicShippingRule).mockResolvedValue(rule(false));
    await act(async () => { await client.refetchQueries(); });
    expect(screen.queryByTestId('payment-method-spei')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('La transferencia SPEI no está disponible por ahora; puedes pagar con tarjeta.');
    await screen.findByTestId('vault-address-summary'); // §BOVEDA-DIRECCION: libreta leída ⇒ PAGAR encendido
    await usr.click(await screen.findByRole('button', { name: /^Pagar/ }));
    const call = vi.mocked(createCheckoutSession).mock.calls[0];
    expect(call?.length).toBe(1); // sin opciones SPEI: la llamada de hoy
    expect(await screen.findByTestId('qa-card-modal')).toBeInTheDocument();
  });
});
