import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import { guestQuote } from '@/test/accessories.testkit';
import { fillGuestDetails, GUEST_DETAILS } from '@/test/guest-details';
import es from '../../../../../messages/es.json';
import en from '../../../../../messages/en.json';
import type { GuestCheckoutQuoteResponse, PublicShippingRuleDTO } from '@/types/contract';

/** §CONTACTO lote 1 (docs/API_CONTRACT_CONTACTO.md §3.1, §3.5; CT-8): recoger en persona pide el mismo formulario. */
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
  pickupLak: { enabled: true, name: 'Lugar de prueba', address: 'Calle de prueba 1' },
  speiAvailable: false,
};

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: ['inv-1002'], accessories: [], deckPulls: [], updatedAt: Date.now() }));
  vi.spyOn(api, 'getAccessorySuggestions').mockResolvedValue({ items: [] });
  vi.spyOn(api, 'getGuestCheckoutQuote').mockResolvedValue(guestQuote({ items: [CARD_ITEM] }));
  vi.spyOn(api, 'getPublicShippingRule').mockResolvedValue(RULE);
});

type User = ReturnType<typeof userEvent.setup>;
const payButton = () => screen.getAllByRole('button', { name: /^Pagar/ }).at(-1)!;

async function start() {
  const user = userEvent.setup();
  renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'es');
  await user.click(await screen.findByTestId('destination-pickup'));
  return user;
}

async function email(user: User) {
  await user.type(screen.getByLabelText('Correo electrónico'), 'recoge@example.com');
  await user.click(screen.getByRole('checkbox', { name: /Confirmo que/ }));
  await user.click(screen.getByRole('checkbox', { name: /Acepto los términos/ }));
}

async function payRejectedWith(error: ApiClientError) {
  const session = vi.spyOn(api, 'createGuestCheckoutSession').mockRejectedValue(error);
  const user = await start();
  await fillGuestDetails(user);
  // La casilla va al final: en el teléfono la barra de PAGAR se esconde mientras se teclea.
  await email(user);
  await waitFor(() => expect(payButton()).toBeEnabled());
  await user.click(payButton());
  await waitFor(() => expect(session).toHaveBeenCalledTimes(1));
  return user;
}

describe.each(['desktop', 'mobile'] as const)('§CONTACTO: recoger en persona pide los datos (%s)', (kind) => {
  setCheckoutViewport(kind);

  it('CT-8: pinta «Tus datos» con nombre, apellido, celular y dirección, y el texto nuevo', async () => {
    await start();
    expect(screen.getByRole('heading', { name: 'Tus datos' })).toBeVisible();
    for (const label of ['Nombre', 'Apellidos', 'Teléfono', 'Calle y número', 'Código postal']) {
      expect(screen.getByLabelText(label)).toBeVisible();
    }
    expect(screen.getByTestId('pickup-details')).toHaveTextContent(es.checkout.pickupLak.hint);
    expect(es.checkout.pickupLak.hint).toBe(
      'Agendas tu cita por WhatsApp después de pagar. Sin cita no podemos entregarte. Te pedimos nombre, celular y domicilio para coordinar contigo; no se envía nada.',
    );
    expect(en.checkout.pickupLak.hint).toBe(
      "You schedule your appointment on WhatsApp after paying. Without an appointment we can't hand it over. We ask for your name, mobile number and address so we can reach you; nothing is shipped.",
    );
    expect([es.checkout.pickupLak.detailsTitle, en.checkout.pickupLak.detailsTitle]).toEqual(['Tus datos', 'Your details']);
    expect(JSON.stringify([es, en])).not.toMatch(/No pedimos dirección|We don't ask for a shipping address/);
  });

  it('CT-8: cambiar de forma de entrega no borra lo escrito', async () => {
    const user = await start();
    await fillGuestDetails(user);
    await user.click(screen.getByRole('button', { name: /Envío a mi domicilio/ }));
    expect(screen.getByLabelText('Nombre')).toHaveValue(GUEST_DETAILS.first);
    await user.click(screen.getByRole('button', { name: /Guardar en mi bóveda/ }));
    await user.click(screen.getByTestId('destination-pickup'));
    expect(screen.getByLabelText('Nombre')).toHaveValue(GUEST_DETAILS.first);
    expect(screen.getByLabelText('Teléfono')).toHaveValue(GUEST_DETAILS.phone);
    expect(screen.getByLabelText('Calle y número')).toHaveValue(GUEST_DETAILS.line1);
  });

  it('sin datos no crea sesión: dice «Para pagar, completa tus datos.» y ese aviso lleva al primer campo que falta', async () => {
    const session = vi.spyOn(api, 'createGuestCheckoutSession');
    const user = await start();
    await email(user);
    await waitFor(() => expect(payButton()).toBeEnabled());
    await user.click(payButton());
    const link = await screen.findByRole('button', { name: 'Para pagar, completa tus datos.' });
    expect(session).not.toHaveBeenCalled();
    await user.click(link);
    expect(screen.getByLabelText('Nombre')).toHaveFocus();
  });

  it.each([400, 422])('%i PHONE_INVALID: bajo el celular, aviso con foco, «No se cobró nada» y salto al campo', async (status) => {
    const user = await payRejectedWith(new ApiClientError(status, { code: 'PHONE_INVALID', message: 'x', details: { field: 'phone' } }));
    const box = screen.getByTestId('pay-rejection');
    await waitFor(() => expect(box).toHaveFocus());
    expect(box).toHaveTextContent('No se cobró nada.');
    expect(screen.getByLabelText('Teléfono')).toHaveAccessibleDescription(new RegExp(es.addresses.guestPhoneInvalid.slice(0, 20)));
    await user.click(within(box).getByRole('button', { name: /^Teléfono:/ }));
    expect(screen.getByLabelText('Teléfono')).toHaveFocus();
    await user.type(screen.getByLabelText('Teléfono'), '1');
    expect(within(box).queryByRole('alert')).toBeNull();
  });

  it('400 VALIDATION_ERROR del nombre (`details.field`): bajo la casilla y en el aviso', async () => {
    await payRejectedWith(new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'x', details: { field: 'recipientLastName', reason: 'repeated' } }));
    const box = screen.getByTestId('pay-rejection');
    await waitFor(() => expect(box).toHaveFocus());
    expect(within(box).getByRole('button', { name: /^Apellidos:/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Apellidos')).toHaveAttribute('aria-invalid', 'true');
  });

  it('400 del `ValidationPipe` (`details.message[]`): calle y código postal, cada uno en su casilla', async () => {
    await payRejectedWith(
      new ApiClientError(400, {
        code: 'VALIDATION_ERROR',
        message: 'x',
        details: { message: ['shippingAddress.line1 must be longer than or equal to 1 characters', 'shippingAddress.postalCode must match /x/ regular expression'] },
      }),
    );
    const box = screen.getByTestId('pay-rejection');
    await waitFor(() => expect(box).toHaveFocus());
    expect(screen.getByLabelText('Calle y número')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Código postal')).toHaveAttribute('aria-invalid', 'true');
    expect(within(box).getAllByRole('button')).toHaveLength(2);
  });

  it.each(['ADDRESS_NOT_MX', 'VALIDATION_ERROR'])('%s sin campo: aviso con foco que dice que no se cobró nada', async (code) => {
    await payRejectedWith(new ApiClientError(422, { code, message: 'x' }));
    const box = screen.getByTestId('pay-rejection');
    await waitFor(() => expect(box).toHaveFocus());
    expect(within(box).getByRole('alert')).toHaveTextContent(/^No se cobró nada\./);
  });

  it('correo sin confirmar (PAGAR apagado): el motivo lleva a la casilla', async () => {
    const user = await start();
    await user.type(screen.getByLabelText('Correo electrónico'), 'recoge@example.com');
    await user.tab();
    await waitFor(() => expect(payButton()).toBeDisabled());
    await user.click(screen.getByRole('button', { name: 'Ir a la casilla' }));
    expect(screen.getByRole('checkbox', { name: /Confirmo que/ })).toHaveFocus();
  });
});
