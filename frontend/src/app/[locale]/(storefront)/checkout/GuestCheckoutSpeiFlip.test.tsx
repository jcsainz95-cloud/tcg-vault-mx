import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { fillGuestDetails } from '@/test/guest-details';
import { guestQuote } from '@/test/accessories.testkit';
import { CONTACT_PHONE } from '@/lib/about';
import type { GuestCheckoutQuoteResponse, GuestCheckoutSessionResponse, PublicShippingRuleDTO } from '@/types/contract';

/**
 * §LAK / §SPEI (docs/API_CONTRACT_LAK_SPEI.md; LAK-1, LAK-2, LAK-3, LAK-7, SPEI-1, SPEI-17, SPEI-21): el checkout de invitado
 * ofrece «Recoger en persona (con cita)» sin dirección y SPEI solo si el servidor lo dice; la pantalla de SPEI muestra CLABE,
 * banco, referencia, monto exacto y vigencia; el enlace de cita sale de `CONTACT_PHONE` con el folio.
 */
vi.mock("@/components/domain/StripePaymentModal", () => ({ StripePaymentModal: ({ open }: { open: boolean }) => (open ? <div data-testid="qa-card-modal" /> : null) }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : JSON.stringify(href)} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/checkout',
}));

import { GuestCheckoutView } from './GuestCheckoutView';
import { setCheckoutViewport } from './test-viewport';

const CARD_ITEM = {
  inventoryItemId: 'inv-1002',
  card: { cardId: 'c-1', name: 'Charizard', setName: 'Base Set', number: '4', productType: 'raw', rawCondition: 'NM', imageSmallUrl: null },
  unitPriceCents: 100_000,
} as unknown as GuestCheckoutQuoteResponse['items'][number];

const RULE: PublicShippingRuleDTO = {
  cardsOnlyFeeCents: 8900,
  sealedFeeCents: 12900,
  freeFromCents: 400_000,
  currency: 'MXN',
  ivaIncluded: true,
  v3Enabled: false,
  pickupLak: { enabled: true, name: 'Lak Rincón Deli', address: 'Pico de Verapaz 435, local 1, Jardines en la Montaña, Tlalpan, CDMX' },
  speiAvailable: true,
  speiTtlHours: 72,
};

const SPEI_SESSION: GuestCheckoutSessionResponse = {
  orderId: 'ord-1',
  orderNumber: 'TCG-000777',
  breakdown: { subtotalCents: 100_000, shippingFeeCents: 0, processingFeeCents: 0, totalCents: 104_500 } as GuestCheckoutSessionResponse['breakdown'],
  checkoutToken: 'tok',
  checkoutTokenExpiresAt: '2026-12-12T00:00:00.000Z',
  fulfillment: 'pickup_lak',
  payment: {
    kind: 'spei',
    clabe: '646180000000000008',
    bankName: 'STP',
    reference: '0000777',
    amountCents: 104_500,
    amountRemainingCents: 104_500,
    expiresAt: '2026-12-14T18:00:00.000Z',
    hostedInstructionsUrl: 'https://payments.stripe.com/x',
  },
};

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: ['inv-1002'], accessories: [], deckPulls: [], updatedAt: Date.now() }));
  vi.spyOn(api, 'getAccessorySuggestions').mockResolvedValue({ items: [] });
  vi.spyOn(api, 'getGuestCheckoutQuote').mockResolvedValue(guestQuote({ items: [CARD_ITEM] }));
});

async function fillEmailAndTerms(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText('Correo electrónico'), 'juan@dominio.com');
  await user.click(screen.getByRole('checkbox', { name: /Confirmo que/ }));
  await fillGuestDetails(user);
  await user.click(screen.getByRole('checkbox', { name: /Acepto los términos/ }));
}
import { render, act } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import es from '../../../../../messages/es.json';
setCheckoutViewport('desktop');
describe('§SPEI F1: SPEI desaparece tras elegirlo (invitado)', () => {
  it.each([false, true])('control=%s', async (control) => {
    const rule = vi.spyOn(api, 'getPublicShippingRule').mockResolvedValue(RULE);
    const session = vi.spyOn(api, 'createGuestCheckoutSession').mockResolvedValue({ ...SPEI_SESSION, payment: undefined, stripe: { paymentIntentId: 'pi_1', clientSecret: 'pi_1_secret' } });
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(<QueryClientProvider client={client}><NextIntlClientProvider locale="es" messages={es}><GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} /></NextIntlClientProvider></QueryClientProvider>);
    await user.click(await screen.findByTestId('destination-pickup'));
    if (!control) await user.click(await screen.findByTestId('payment-method-spei'));
    rule.mockResolvedValue({ ...RULE, speiAvailable: false });
    await act(async () => { await client.refetchQueries(); });
    await fillEmailAndTerms(user);
    const pay = screen.getAllByRole('button', { name: /^Pagar/ }).at(-1)!;
    await waitFor(() => expect(pay).toBeEnabled());
    await user.click(pay);
    await waitFor(() => expect(session).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('qa-card-modal')).toBeInTheDocument();
    expect(session.mock.calls[0]![0].paymentMethod ?? 'card').toBe('card');
  });
});
