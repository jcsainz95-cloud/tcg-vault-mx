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
 * ofrece «Recoger en persona (con cita)» (con los datos de siempre, §CONTACTO) y SPEI solo si el servidor lo dice; la pantalla de SPEI muestra CLABE,
 * banco, referencia, monto exacto y vigencia; el enlace de cita sale de `CONTACT_PHONE` con el folio.
 */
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

describe.each(['desktop', 'mobile'] as const)('§LAK / §SPEI en el checkout de invitado (%s)', (kind) => {
  setCheckoutViewport(kind);

  it('LAK-1/LAK-5: sin `pickupLak` en la sesión pública la opción no se pinta', async () => {
    vi.spyOn(api, 'getPublicShippingRule').mockResolvedValue({ ...RULE, pickupLak: undefined });
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'es');
    await screen.findByLabelText('Correo electrónico');
    await screen.findByRole('button', { name: /Envío a mi domicilio/ });
    expect(screen.queryByTestId('destination-pickup')).not.toBeInTheDocument();
  });

  it('SPEI-1: con `speiAvailable=false` no hay elección de método de pago', async () => {
    vi.spyOn(api, 'getPublicShippingRule').mockResolvedValue({ ...RULE, speiAvailable: false });
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'es');
    await screen.findByTestId('destination-pickup');
    expect(screen.queryByTestId('payment-method-spei')).not.toBeInTheDocument();
    expect(screen.queryByText(/OXXO/i)).not.toBeInTheDocument();
  });

  it('LAK-2/LAK-3: «Recoger en persona» cotiza con `fulfillment` y paga con nombre, celular y dirección, sin cotizar envío', async () => {
    vi.spyOn(api, 'getPublicShippingRule').mockResolvedValue(RULE);
    const session = vi.spyOn(api, 'createGuestCheckoutSession').mockResolvedValue({
      ...SPEI_SESSION,
      payment: undefined,
      stripe: { paymentIntentId: 'pi_1', clientSecret: 'pi_1_secret' },
    });
    const user = userEvent.setup();
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'es');
    const pickup = await screen.findByTestId('destination-pickup');
    await user.click(pickup);
    expect(pickup).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('pickup-details')).toHaveTextContent('Pico de Verapaz 435');
    await fillEmailAndTerms(user);
    await waitFor(() => {
      const last = vi.mocked(api.getGuestCheckoutQuote).mock.calls.at(-1);
      expect(last?.[3]).toMatchObject({ fulfillment: 'pickup_lak' });
    });
    const pay = screen.getAllByRole('button', { name: /^Pagar/ }).at(-1)!;
    await waitFor(() => expect(pay).toBeEnabled());
    await user.click(pay);
    await waitFor(() => expect(session).toHaveBeenCalledTimes(1));
    const body = session.mock.calls[0]![0];
    expect(body.fulfillment).toBe('pickup_lak');
    expect(body.shippingAddress).toMatchObject({ recipientFirstName: 'Persona', recipientLastName: 'Ficticia', phone: '5512345670', line1: 'Calle Inventada 10', postalCode: '03100', country: 'MX' });
    expect(body).not.toHaveProperty('shippingQuoteId');
    expect(body).not.toHaveProperty('paymentMethod');
  });

  it('SPEI-17/SPEI-21: SPEI + Lak ⇒ pantalla con CLABE, banco, referencia, monto y vigencia; sin botón de cita hasta pagar', async () => {
    vi.spyOn(api, 'getPublicShippingRule').mockResolvedValue(RULE);
    const session = vi.spyOn(api, 'createGuestCheckoutSession').mockResolvedValue(SPEI_SESSION);
    const onPaid = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<GuestCheckoutView onPaid={onPaid} onAccountReady={vi.fn()} />, 'es');
    await user.click(await screen.findByTestId('destination-pickup'));
    await user.click(await screen.findByTestId('payment-method-spei'));
    await fillEmailAndTerms(user);
    const pay = screen.getAllByRole('button', { name: /Obtener datos de transferencia/ }).at(-1)!;
    await waitFor(() => expect(pay).toBeEnabled());
    await user.click(pay);
    const screenEl = await screen.findByTestId('spei-screen');
    expect(session.mock.calls[0]![0]).toMatchObject({ fulfillment: 'pickup_lak', paymentMethod: 'spei' });
    expect(within(screenEl).getByTestId('spei-clabe')).toHaveTextContent('646180000000000008');
    expect(within(screenEl).getByText('STP')).toBeInTheDocument();
    expect(within(screenEl).getByTestId('spei-reference')).toHaveTextContent('0000777');
    expect(within(screenEl).getByTestId('spei-amount')).toHaveTextContent('1,045.00');
    expect(within(screenEl).getByTestId('spei-expires')).toBeInTheDocument();
    expect(within(screenEl).getByTestId('spei-status')).toHaveTextContent('Esperando transferencia');
    expect(within(screenEl).getByRole('link', { name: /Ver instrucciones en Stripe/ })).toHaveAttribute('href', 'https://payments.stripe.com/x');
    expect(within(screenEl).getByRole('button', { name: 'Copiar CLABE' })).toBeInTheDocument();
    // La cita espera al pago confirmado.
    expect(within(screenEl).queryByTestId('lak-whatsapp')).not.toBeInTheDocument();
    expect(onPaid).toHaveBeenCalled();
  });

  it('pago y entrega son dos grupos independientes: las 4 combinaciones (tarjeta/SPEI × envío/recoger) se pueden elegir', async () => {
    vi.spyOn(api, 'getPublicShippingRule').mockResolvedValue(RULE);
    const user = userEvent.setup();
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'es');
    const pickup = await screen.findByTestId('destination-pickup');
    const ship = screen.getByRole('button', { name: /Envío a mi domicilio/ });
    const card = screen.getByTestId('payment-method-card');
    const spei = screen.getByTestId('payment-method-spei');
    // Dos secciones distintas, cada una con su título.
    expect(pickup.closest('section')).not.toBe(card.closest('section'));
    for (const dest of [ship, pickup]) {
      for (const pay of [card, spei]) {
        await user.click(dest);
        await user.click(pay);
        expect(dest).toHaveAttribute('aria-pressed', 'true');
        expect(pay).toHaveAttribute('aria-pressed', 'true');
        expect((dest === ship ? pickup : ship)).toHaveAttribute('aria-pressed', 'false');
        expect((pay === card ? spei : card)).toHaveAttribute('aria-pressed', 'false');
      }
    }
  });

  it('SPEI sin instrucciones (503 o respuesta sin `payment`): mensaje propio, NUNCA el modal de tarjeta, y se puede cambiar a tarjeta', async () => {
    vi.spyOn(api, 'getPublicShippingRule').mockResolvedValue(RULE);
    const { ApiClientError } = await import('@/lib/api-client');
    const session = vi
      .spyOn(api, 'createGuestCheckoutSession')
      .mockRejectedValueOnce(new ApiClientError(503, { code: 'SPEI_INSTRUCTIONS_UNAVAILABLE', message: 'x' }))
      .mockResolvedValueOnce({ ...SPEI_SESSION, payment: undefined, stripe: { paymentIntentId: 'pi_x', clientSecret: null as unknown as string } });
    const user = userEvent.setup();
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'es');
    await user.click(await screen.findByTestId('destination-pickup'));
    await user.click(await screen.findByTestId('payment-method-spei'));
    await fillEmailAndTerms(user);
    const pay = screen.getAllByRole('button', { name: /Obtener datos de transferencia/ }).at(-1)!;
    await waitFor(() => expect(pay).toBeEnabled());
    await user.click(pay);
    const msg = 'No pudimos generar los datos de la transferencia. No se cobró nada; intenta de nuevo o paga con tarjeta.';
    expect(await screen.findByText(msg)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    // Reintento: respuesta 201 sin bloque `payment` ⇒ mismo mensaje y tampoco modal.
    await user.click(screen.getAllByRole('button', { name: /Obtener datos de transferencia/ }).at(-1)!);
    await waitFor(() => expect(session).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(msg)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Pagar con tarjeta' }));
    expect(screen.getByTestId('payment-method-card')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText(msg)).toBeNull();
  });

  it('cabecera del checkout: refleja el método y la entrega elegidos', async () => {
    vi.spyOn(api, 'getPublicShippingRule').mockResolvedValue(RULE);
    const user = userEvent.setup();
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'es');
    const pickup = await screen.findByTestId('destination-pickup');
    expect(screen.getByTestId('about-strip-payment')).toHaveTextContent('Pago seguro con tarjeta');
    expect(screen.getByTestId('about-strip-delivery')).toHaveTextContent('Entrega en 4 a 10 días hábiles');
    await user.click(screen.getByTestId('payment-method-spei'));
    expect(screen.getByTestId('about-strip-payment')).toHaveTextContent('Pago por transferencia SPEI');
    await user.click(pickup);
    expect(screen.getByTestId('about-strip-delivery')).toHaveTextContent('Recoges en persona con cita');
    expect(screen.getByTestId('about-strip-delivery')).not.toHaveTextContent('días hábiles');
  });

  it('SPEI_UNAVAILABLE: se vuelve a tarjeta y se explica, sin cobro', async () => {
    vi.spyOn(api, 'getPublicShippingRule').mockResolvedValue(RULE);
    const { ApiClientError } = await import('@/lib/api-client');
    vi.spyOn(api, 'createGuestCheckoutSession').mockRejectedValue(new ApiClientError(409, { code: 'SPEI_UNAVAILABLE', message: 'x' }));
    const user = userEvent.setup();
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'es');
    await user.click(await screen.findByTestId('payment-method-spei'));
    await user.type(await screen.findByLabelText('Correo electrónico'), 'juan@dominio.com');
    await user.click(screen.getByRole('checkbox', { name: /Confirmo que/ }));
    await user.click(screen.getByTestId('destination-pickup'));
    await fillGuestDetails(user);
    await user.click(screen.getByRole('checkbox', { name: /Acepto los términos/ }));
    const pay = screen.getAllByRole('button', { name: /Obtener datos de transferencia/ }).at(-1)!;
    await waitFor(() => expect(pay).toBeEnabled());
    await user.click(pay);
    expect(await screen.findByText(/transferencia SPEI no está disponible/i)).toBeInTheDocument();
    expect(screen.getByTestId('payment-method-card')).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('LakAppointment · enlace de WhatsApp (LAK-7)', () => {
  it('usa CONTACT_PHONE y el folio codificado, es y en', async () => {
    const { LakAppointment } = await import('./LakAppointment');
    const digits = CONTACT_PHONE.en.replace(/\D/g, '');
    const es = renderWithProviders(<LakAppointment folio="TCG-000123" place={{ name: 'Lak Rincón Deli', address: 'Pico de Verapaz 435' }} />, 'es');
    const hrefEs = es.getByTestId('lak-whatsapp').getAttribute('href')!;
    expect(hrefEs.startsWith(`https://wa.me/${digits}?text=`)).toBe(true);
    expect(decodeURIComponent(hrefEs.split('?text=')[1]!)).toBe('Hola, quiero agendar mi cita para recoger mi pedido TCG-000123 en Lak Rincón Deli.');
    es.unmount();
    const en = renderWithProviders(<LakAppointment folio="TCG-000123" />, 'en');
    expect(decodeURIComponent(en.getByTestId('lak-whatsapp').getAttribute('href')!.split('?text=')[1]!)).toBe(
      "Hi, I'd like to schedule a pickup appointment for order TCG-000123 at Lak Rincón Deli.",
    );
  });

  it('SPEI-21: esperando pago no hay botón', async () => {
    const { LakAppointment } = await import('./LakAppointment');
    renderWithProviders(<LakAppointment folio="TCG-000123" awaitingPayment />, 'es');
    expect(screen.queryByTestId('lak-whatsapp')).not.toBeInTheDocument();
    expect(screen.getByText(/Cuando confirmemos tu transferencia/)).toBeInTheDocument();
  });
});

describe('SpeiInstructions · estados', () => {
  it('pago parcial: lo recibido y lo que falta salen del servidor', async () => {
    const { SpeiInstructions } = await import('./SpeiInstructions');
    renderWithProviders(
      <SpeiInstructions clabe="646180000000000008" bankName="STP" reference="1" amountCents={104_500} amountRemainingCents={54_500} receivedCents={50_000} expiresAt="2026-12-14T18:00:00.000Z" status="partial" />,
      'es',
    );
    expect(screen.getByTestId('spei-status')).toHaveTextContent('Pago parcial');
    expect(screen.getByTestId('spei-partial')).toHaveTextContent('500.00');
    expect(screen.getByTestId('spei-partial')).toHaveTextContent('545.00');
    expect(screen.getByTestId('spei-amount')).toHaveTextContent('545.00');
  });

  it('pagado: sin CLABE', async () => {
    const { SpeiInstructions } = await import('./SpeiInstructions');
    renderWithProviders(
      <SpeiInstructions clabe="646180000000000008" bankName="STP" reference="1" amountCents={104_500} amountRemainingCents={0} expiresAt="2026-12-14T18:00:00.000Z" status="paid" />,
      'en',
    );
    expect(screen.getByTestId('spei-status')).toHaveTextContent('Paid');
    expect(screen.queryByTestId('spei-clabe')).not.toBeInTheDocument();
  });
});
