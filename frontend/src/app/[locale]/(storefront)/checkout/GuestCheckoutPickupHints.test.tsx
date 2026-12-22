import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { guestQuote } from '@/test/accessories.testkit';
import es from '../../../../../messages/es.json';
import en from '../../../../../messages/en.json';
import type { PublicShippingRuleDTO } from '@/types/contract';

/** §CONTACTO §3.5 (CT-15): al recoger, ninguna ayuda habla de envío ni paquetería; a domicilio no cambian. */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/checkout',
}));

import { GuestCheckoutView } from './GuestCheckoutView';
import { setCheckoutViewport } from './test-viewport';

const RULE: PublicShippingRuleDTO = {
  cardsOnlyFeeCents: 8900,
  sealedFeeCents: 12900,
  freeFromCents: 400_000,
  currency: 'MXN',
  ivaIncluded: true,
  v3Enabled: false,
  pickupLak: { enabled: true, name: 'Lugar de prueba', address: 'Calle de prueba 1' },
};

const COPY = {
  es: {
    m: es, ship: /Envío a mi domicilio/, cp: 'Código postal', notListed: 'Mi colonia no está',
    phone: '10 dígitos. Lo usamos para coordinar contigo la entrega por WhatsApp.',
    references: 'Referencias (opcional)', referencesHint: /^Hasta \d+ caracteres\.$/,
    manualHint: 'Escríbela como aparece en un recibo de luz o de agua.',
    notInCatalog: 'No tenemos la lista de colonias del CP 99999. Si está bien escrito, escribe tu colonia, municipio y estado.',
    forbidden: /paquetería|enviar|repartidor|guía/i, shipPhone: /paquetería/,
  },
  en: {
    m: en, ship: /Ship to my address/, cp: 'Postal code', notListed: 'My neighborhood isn’t listed',
    phone: '10 digits. We use it to arrange your pickup on WhatsApp.',
    references: 'References (optional)', referencesHint: /^Up to \d+ characters\.$/,
    manualHint: 'Type it as it appears on an electricity or water bill.',
    notInCatalog: 'We don’t have the neighborhood list for postal code 99999. If it’s correct, type your neighborhood, municipality and state.',
    forbidden: /shipping|carrier|courier|label/i, shipPhone: /carrier/,
  },
} as const;

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: ['inv-1002'], accessories: [], deckPulls: [], updatedAt: Date.now() }));
  vi.spyOn(api, 'getAccessorySuggestions').mockResolvedValue({ items: [] });
  vi.spyOn(api, 'getGuestCheckoutQuote').mockResolvedValue(guestQuote({}));
  vi.spyOn(api, 'getPublicShippingRule').mockResolvedValue(RULE);
});

describe.each(['es', 'en'] as const)('CT-15 · ayudas al recoger (%s)', (locale) => {
  setCheckoutViewport('desktop');
  const c = COPY[locale];
  const group = () => document.getElementById('guest-shipping-group')!.closest('section')!;

  it('celular, referencias, colonia a mano y CP sin catálogo, sin hablar de envío', async () => {
    const user = userEvent.setup();
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, locale);
    await user.click(await screen.findByTestId('destination-pickup'));
    expect(group()).toHaveTextContent(c.phone);

    await user.click(screen.getByRole('button', { name: c.m.checkout.guest.optionalFold }));
    const references = screen.getByLabelText(c.references);
    expect(references).toHaveAccessibleDescription(expect.stringMatching(/\d+/));
    expect(group().textContent).not.toMatch(c.forbidden);

    await user.type(screen.getByLabelText(c.cp), '03100');
    await user.click(await screen.findByRole('button', { name: c.notListed }));
    expect(group()).toHaveTextContent(c.manualHint);
    expect(group().textContent).not.toMatch(c.forbidden);

    await user.clear(screen.getByLabelText(c.cp));
    await user.type(screen.getByLabelText(c.cp), '99999');
    await waitFor(() => expect(group()).toHaveTextContent(c.notInCatalog));
    expect(group().textContent).not.toMatch(c.forbidden);
  });

  it('a domicilio las ayudas no cambian', async () => {
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, locale);
    await screen.findByLabelText(c.cp);
    expect(group()).toHaveTextContent(c.shipPhone);
    expect(group()).toHaveTextContent(c.m.addresses.phoneHint);
  });
});
