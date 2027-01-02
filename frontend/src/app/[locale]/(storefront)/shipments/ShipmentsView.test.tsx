import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';
import * as api from '@/lib/api';
import type { AddressDTO, UserDTO } from '@/types/contract';
import { setStoredUser } from '@/lib/session';

// useSearchParams: sin ?item= (selección arranca vacía).
vi.mock('next/navigation', () => ({
  useSearchParams: () => ({ get: () => null }),
}));

// Link de i18n (deep-link al detalle del retiro) → <a> simple en el test.
const { routerPush } = vi.hoisted(() => ({ routerPush: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push: routerPush, replace: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

// Módulo de API real (rama mock) salvo createShipment, que controlamos para el caso 403.
// vi.hoisted: la fábrica de vi.mock se iza al top, así que el mock debe crearse con hoisted.
const { createShipmentMock } = vi.hoisted(() => ({ createShipmentMock: vi.fn() }));
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, createShipment: createShipmentMock };
});

import { ShipmentsView } from './ShipmentsView';

beforeEach(() => {
  vi.restoreAllMocks();
  createShipmentMock.mockReset();
  routerPush.mockReset();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

/** Dirección MX del picker; `recipientName: null` = fila anterior a M-52 (contrato v1.67). */
function address(recipientName: string | null): AddressDTO {
  return {
    id: 'addr-old',
    recipientName,
    line1: 'Calle Falsa 123',
    neighborhood: 'Guadalajara Centro',
    city: 'Guadalajara',
    state: 'JAL',
    postalCode: '44100',
    country: 'MX',
    phone: '3331234567',
    references: null,
    isDefault: true,
    complete: true,
  };
}

function asCustomer(overrides: Partial<UserDTO> = {}) {
  setStoredUser({
    id: 'u-777',
    email: 'ash@example.com',
    name: 'Ash Ketchum',
    role: 'customer',
    locale: 'es',
    emailVerified: true,
    ...overrides,
  });
}

describe('ShipmentsView · estado del botón de retiro (WS-F · F3)', () => {
  it('el botón se habilita solo con dirección (auto-default MX) + al menos un ítem', async () => {
    renderWithProviders(<ShipmentsView />, 'es');

    // Espera a que carguen holdings (checkbox de una carta settled) y la dirección default.
    const blastoise = await screen.findByText('Blastoise');
    await screen.findByText(/Av\. Reforma 222/);

    const button = screen.getByRole('button', { name: 'Pagar envío y solicitar' });
    // Con dirección auto-seleccionada pero sin ítems → deshabilitado.
    expect(button).toBeDisabled();

    // Selecciona la carta settled → habilitado.
    const row = blastoise.closest('label')!;
    const checkbox = row.querySelector('input[type="checkbox"]') as HTMLInputElement;
    fireEvent.click(checkbox);

    await waitFor(() => expect(button).not.toBeDisabled());
  });

  it('BWA-17: solo accesorios en custodia habilita el retiro y viajan en el MISMO envío (un solo createShipment)', async () => {
    vi.spyOn(api, 'getVaultAccessories').mockResolvedValue({
      data: [{ accessoryId: 'acc-1', name: 'Penny sleeves x100', category: 'sleeves', photo: null, units: 3, lines: [] }],
    });
    createShipmentMock.mockRejectedValue(new ApiClientError(409, { code: 'ACCESSORY_CUSTODY_INSUFFICIENT', message: 'x' }));
    renderWithProviders(<ShipmentsView />, 'es');
    const group = await screen.findByTestId('withdraw-accessories');
    await screen.findByText(/Av\. Reforma 222/);
    const plus = Array.from(group.querySelectorAll('button')).find((b) => /Agregar una/i.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))!;
    fireEvent.click(plus);
    // BWA-22: solo accesorios cobra el envío normal; la cotización lo dice.
    expect(await screen.findByTestId('ship-accessories-only-note')).toHaveTextContent(/se cobra el envío normal/);
    const button = screen.getByRole('button', { name: 'Pagar envío y solicitar' });
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.click(button);
    await waitFor(() => expect(createShipmentMock).toHaveBeenCalledWith([], 'addr-1', undefined, [{ accessoryId: 'acc-1', quantity: 1 }]));
    expect(await screen.findByText(/No tienes tantas unidades de ese accesorio/)).toBeInTheDocument();
  });

  it('un 403 EMAIL_NOT_VERIFIED muestra el banner de verificación (no un error genérico)', async () => {
    createShipmentMock.mockRejectedValue(
      new ApiClientError(403, { code: 'EMAIL_NOT_VERIFIED', message: 'verify email' }),
    );
    renderWithProviders(<ShipmentsView />, 'es');

    const blastoise = await screen.findByText('Blastoise');
    await screen.findByText(/Av\. Reforma 222/);
    const checkbox = blastoise.closest('label')!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    fireEvent.click(checkbox);

    const button = screen.getByRole('button', { name: 'Pagar envío y solicitar' });
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.click(button);

    // El banner de verificación (verifyEmail.blockedTitle) aparece; createShipment fue llamado.
    await screen.findByText('Verifica tu correo para completar esta acción');
    expect(createShipmentMock).toHaveBeenCalledWith(['inv-1002'], 'addr-1');
  });
});

/**
 * §33.4 — /shipments es SOLO la pantalla de solicitar: las listas «Mis retiros» y «Mis disputas»
 * viven en la pestaña «Retiros» de la bóveda (`vault/WithdrawalsList`, con sus tests).
 */
describe('ShipmentsView · solo solicitar (§33.4)', () => {
  it('no lista retiros ni disputas; título «Solicitar retiro» y vuelta «← Mi bóveda» a /vault?tab=retiros', async () => {
    const own = vi.spyOn(api, 'getShipments');
    const disputes = vi.spyOn(api, 'getDisputes');
    renderWithProviders(<ShipmentsView />, 'es');
    await screen.findByText('Blastoise');

    expect(screen.getByRole('heading', { level: 1, name: 'Solicitar retiro' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Mi bóveda/ })).toHaveAttribute('href', '/vault?tab=retiros');
    expect(screen.queryByRole('heading', { name: 'Mis retiros' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Mis disputas' })).not.toBeInTheDocument();
    expect(own).not.toHaveBeenCalled();
    expect(disputes).not.toHaveBeenCalled();
  });
});

/**
 * F10 · §33.10b (contrato v1.67, M-52): ningún envío sale sin destinatario. Con una dirección sin
 * `recipientName` el CTA queda deshabilitado con motivo, se captura el nombre INLINE, se guarda
 * con `PATCH /users/me/addresses/:id` y la cotización se pide sola. Si el servidor responde
 * `422 RECIPIENT_NAME_REQUIRED`, se abre la misma captura para ESA dirección.
 */
describe('ShipmentsView · destinatario del envío (F10)', () => {
  it('dirección sin destinatario: CTA deshabilitado con motivo, sin pedir cotización; «Envío a:» ausente', async () => {
    asCustomer();
    vi.spyOn(api, 'listAddresses').mockResolvedValue([address(null)]);
    const quote = vi.spyOn(api, 'getShipmentQuote');
    renderWithProviders(<ShipmentsView />, 'es');

    const blastoise = await screen.findByText('Blastoise');
    await screen.findByText(/Calle Falsa 123/);
    fireEvent.click(blastoise.closest('label')!.querySelector('input[type="checkbox"]')!);

    const capture = await screen.findByTestId('recipient-capture');
    expect(within(capture).getByText('Completa el nombre de quien recibe en la dirección elegida para continuar.')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Pagar envío y solicitar' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-describedby', 'recipient-required');
    expect(screen.queryByTestId('ship-to')).not.toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 30));
    expect(quote).not.toHaveBeenCalled();
  });

  it('con `nameSource=derived` el campo nace VACÍO (nunca se propone el nombre fabricado)', async () => {
    asCustomer({ name: 'jcsainz95', nameSource: 'derived' });
    vi.spyOn(api, 'listAddresses').mockResolvedValue([address(null)]);
    renderWithProviders(<ShipmentsView />, 'es');
    await screen.findByText(/Calle Falsa 123/);

    const input = (await screen.findByLabelText('Nombre')) as HTMLInputElement;
    expect(input.value).toBe('');
    expect((screen.getByLabelText('Apellidos') as HTMLInputElement).value).toBe('');
  });

  it('con `nameSource=user` se proponen nombre y apellidos de la cuenta (editables)', async () => {
    asCustomer({ name: 'Ash Ketchum', firstName: 'Ash', lastName: 'Ketchum', nameSource: 'user' });
    vi.spyOn(api, 'listAddresses').mockResolvedValue([address(null)]);
    renderWithProviders(<ShipmentsView />, 'es');
    await screen.findByText(/Calle Falsa 123/);

    expect(((await screen.findByLabelText('Nombre')) as HTMLInputElement).value).toBe('Ash');
    expect((screen.getByLabelText('Apellidos') as HTMLInputElement).value).toBe('Ketchum');
  });

  it('M-6 · sin `nameSource` (login antiguo) pero con firstName/lastName: se prellena', async () => {
    asCustomer({ name: 'Ash Ketchum', firstName: 'Ash', lastName: 'Ketchum' });
    vi.spyOn(api, 'listAddresses').mockResolvedValue([address(null)]);
    renderWithProviders(<ShipmentsView />, 'es');
    await screen.findByText(/Calle Falsa 123/);
    expect(((await screen.findByLabelText('Nombre')) as HTMLInputElement).value).toBe('Ash');
    expect((screen.getByLabelText('Apellidos') as HTMLInputElement).value).toBe('Ketchum');
  });

  it('guardar el nombre → PATCH de la dirección, la cotización se pide sola, «Envío a:» y CTA habilitado', async () => {
    asCustomer({ nameSource: 'derived' });
    const list = vi.spyOn(api, 'listAddresses').mockResolvedValue([address(null)]);
    const patch = vi.spyOn(api, 'updateAddress').mockImplementation(async (_id, input) => {
      const saved = address(`${input.recipientFirstName} ${input.recipientLastName}`);
      list.mockResolvedValue([saved]);
      return saved;
    });
    const quote = vi.spyOn(api, 'getShipmentQuote');
    renderWithProviders(<ShipmentsView />, 'es');

    const blastoise = await screen.findByText('Blastoise');
    await screen.findByText(/Calle Falsa 123/);
    fireEvent.click(blastoise.closest('label')!.querySelector('input[type="checkbox"]')!);

    fireEvent.change(await screen.findByLabelText('Nombre'), { target: { value: '  Misty ' } });
    fireEvent.change(screen.getByLabelText('Apellidos'), { target: { value: 'Waterflower' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar nombre' }));

    await waitFor(() => expect(patch).toHaveBeenCalledWith('addr-old', { recipientFirstName: 'Misty', recipientLastName: 'Waterflower' }));
    // B-1: jamás `recipientName` suelto (el servidor lo rechaza con 400 use_first_last).
    expect(patch.mock.calls[0]![1]).not.toHaveProperty('recipientName');
    // Con el nombre guardado: la captura desaparece, la cotización se pide y el CTA se habilita.
    await waitFor(() => expect(screen.queryByTestId('recipient-capture')).not.toBeInTheDocument());
    await waitFor(() => expect(quote).toHaveBeenCalledWith(['inv-1002'], 'addr-old'));
    expect(await screen.findByTestId('ship-to')).toHaveTextContent('Envío a: Misty Waterflower · Guadalajara, JAL');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pagar envío y solicitar' })).not.toBeDisabled());
  });

  it('B-1 · un 400 de nombre del servidor se pinta en su casilla y no se cierra la captura', async () => {
    asCustomer({ nameSource: 'derived' });
    vi.spyOn(api, 'listAddresses').mockResolvedValue([address(null)]);
    vi.spyOn(api, 'updateAddress').mockRejectedValue(
      new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'x', details: { field: 'recipientLastName', reason: 'bad_chars' } }),
    );
    renderWithProviders(<ShipmentsView />, 'es');
    const blastoise = await screen.findByText('Blastoise');
    await screen.findByText(/Calle Falsa 123/);
    fireEvent.click(blastoise.closest('label')!.querySelector('input[type="checkbox"]')!);
    fireEvent.change(await screen.findByLabelText('Nombre'), { target: { value: 'Misty' } });
    fireEvent.change(screen.getByLabelText('Apellidos'), { target: { value: 'Waterflower' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar nombre' }));
    expect(await screen.findByText('Solo letras, sin números, @ ni _')).toBeInTheDocument();
    expect(screen.getByTestId('recipient-capture')).toBeInTheDocument();
  });

  it('422 RECIPIENT_NAME_REQUIRED al crear (DTO con nombre pero el servidor dice que falta) abre la captura', async () => {
    asCustomer();
    vi.spyOn(api, 'listAddresses').mockResolvedValue([address('Ash Ketchum')]);
    createShipmentMock.mockRejectedValue(
      new ApiClientError(422, {
        code: 'RECIPIENT_NAME_REQUIRED',
        message: 'recipient required',
        details: { field: 'recipientName', addressId: 'addr-old' },
      }),
    );
    renderWithProviders(<ShipmentsView />, 'es');

    const blastoise = await screen.findByText('Blastoise');
    await screen.findByText(/Calle Falsa 123/);
    fireEvent.click(blastoise.closest('label')!.querySelector('input[type="checkbox"]')!);
    const button = screen.getByRole('button', { name: 'Pagar envío y solicitar' });
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.click(button);

    expect(await screen.findByTestId('recipient-capture')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Completa el nombre de quien recibe');
    expect(button).toBeDisabled();
    expect(createShipmentMock).toHaveBeenCalledWith(['inv-1002'], 'addr-old');
  });

  it('tras pagar navega a /vault?tab=retiros y deja la marca de «Retiro solicitado»', async () => {
    asCustomer();
    vi.spyOn(api, 'listAddresses').mockResolvedValue([address('Ash Ketchum')]);
    createShipmentMock.mockResolvedValue({
      shipmentId: 'shp-new',
      status: 'solicitado',
      breakdown: { subtotalCents: 17500, ivaCents: 2800, ivaRatePct: 16, processingFeeCents: 0, totalCents: 20300, currency: 'MXN' },
      stripe: { paymentIntentId: 'pi_x', clientSecret: 'pi_x_secret_mock' },
    });
    renderWithProviders(<ShipmentsView />, 'es');

    const blastoise = await screen.findByText('Blastoise');
    await screen.findByText(/Calle Falsa 123/);
    fireEvent.click(blastoise.closest('label')!.querySelector('input[type="checkbox"]')!);
    const button = screen.getByRole('button', { name: 'Pagar envío y solicitar' });
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.click(button);

    const modal = await screen.findByRole('dialog', { name: 'Pagar envío' });
    fireEvent.click(within(modal).getByRole('button', { name: /Pagar/ }));

    await waitFor(() => expect(routerPush).toHaveBeenCalledWith('/vault?tab=retiros'));
    expect(window.sessionStorage.getItem('tcg.vault.withdrawalRequested')).toBe('1');
  });
});

/**
 * v1.81 (`API_CONTRACT §M4-SHIP.19.5`, criterio 235): una dirección con `complete:false` no sirve para
 * el retiro. La pantalla lo dice ANTES de pagar y ofrece completarla con el formulario de la libreta;
 * si el `422 ADDRESS_INCOMPLETE` llega igual, manda el servidor.
 */
describe('ShipmentsView · dirección incompleta (v1.81)', () => {
  it('complete:false ⇒ CTA deshabilitado con motivo enlazado y «Completar dirección» abre la edición de ESA dirección', async () => {
    asCustomer();
    vi.spyOn(api, 'listAddresses').mockResolvedValue([{ ...address('Ana'), neighborhood: null, complete: false }]);
    renderWithProviders(<ShipmentsView />, 'es');
    const blastoise = await screen.findByText('Blastoise');
    await screen.findByText(/Calle Falsa 123/);
    fireEvent.click(blastoise.closest('label')!.querySelector('input[type="checkbox"]')!);

    const block = await screen.findByTestId('address-incomplete-block');
    // §43.18h.1: sin «no se cobró nada» (el bloque aparece ANTES de cualquier intento de pago).
    expect(block).toHaveTextContent(
      'A la dirección elegida le falta la colonia. Complétala para pagar el envío y solicitar el retiro.',
    );
    expect(block).not.toHaveTextContent(/cobr/);
    const button = screen.getByRole('button', { name: 'Pagar envío y solicitar' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-describedby', 'address-incomplete');

    fireEvent.click(within(block).getByRole('button', { name: 'Completar dirección' }));
    const dialog = await screen.findByRole('dialog');
    // §43.18g: modo completar.
    expect(within(dialog).getByRole('heading', { name: 'Completar dirección' })).toBeInTheDocument();
    expect(within(dialog).getByTestId('address-complete-intro')).toHaveTextContent(
      'A esta dirección le falta la colonia. Lo que guardes se queda en tu libreta de direcciones.',
    );
    expect(within(dialog).getByLabelText('Calle y número')).toHaveValue('Calle Falsa 123');
  });

  it('UX-ADR-4 · faltan destinatario Y dirección ⇒ botón apagado con LOS DOS motivos en aria-describedby', async () => {
    asCustomer();
    vi.spyOn(api, 'listAddresses').mockResolvedValue([{ ...address(null), neighborhood: null, complete: false }]);
    renderWithProviders(<ShipmentsView />, 'es');
    const blastoise = await screen.findByText('Blastoise');
    await screen.findByTestId('address-incomplete-block');
    fireEvent.click(blastoise.closest('label')!.querySelector('input[type="checkbox"]')!);
    const button = screen.getByRole('button', { name: 'Pagar envío y solicitar' });
    expect(button).toBeDisabled();
    expect(button.getAttribute('aria-describedby')?.split(' ').sort()).toEqual(['address-incomplete', 'recipient-required']);
    expect(button).toHaveAccessibleDescription(/nombre de quien recibe.*A la dirección elegida le falta la colonia/);
  });

  it('§43.18h.4 · al guardar en modo completar: foco al radio de la dirección elegida y status «Dirección completa…»', async () => {
    asCustomer();
    const incompleteRow = { ...address('Ana'), neighborhood: null, complete: false };
    const fixed = { ...address('Ana'), neighborhood: 'Americana', complete: true };
    vi.spyOn(api, 'listAddresses').mockResolvedValueOnce([incompleteRow]).mockResolvedValue([fixed]);
    const update = vi.spyOn(api, 'updateAddress').mockResolvedValue(fixed);
    renderWithProviders(<ShipmentsView />, 'es');
    const block = await screen.findByTestId('address-incomplete-block');
    expect(screen.getByTestId('address-saved-status')).toHaveTextContent('');
    fireEvent.click(within(block).getByRole('button', { name: 'Completar dirección' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('option', { name: 'Americana' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Colonia' }), { target: { value: 'Americana' } });
    // §NOMBRE-APELLIDO §6: al editar, el destinatario de una fila vieja («Ana») pide su apellido.
    fireEvent.change(within(dialog).getByLabelText('Apellidos'), { target: { value: 'Torres' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId('address-incomplete-block')).toBeNull());
    const radio = screen.getByRole('radio', { checked: true, name: /Calle Falsa/ });
    await waitFor(() => expect(radio).toHaveFocus());
    expect(screen.getByTestId('address-saved-status')).toHaveAttribute('role', 'status');
    expect(screen.getByTestId('address-saved-status')).toHaveTextContent(
      'Dirección completa. Revisa el costo del envío y paga para solicitar el retiro.',
    );
  });

  it('complete:true ⇒ sin bloqueo', async () => {
    asCustomer();
    vi.spyOn(api, 'listAddresses').mockResolvedValue([address('Ana')]);
    renderWithProviders(<ShipmentsView />, 'es');
    const blastoise = await screen.findByText('Blastoise');
    await screen.findByText(/Calle Falsa 123/);
    fireEvent.click(blastoise.closest('label')!.querySelector('input[type="checkbox"]')!);
    const button = screen.getByRole('button', { name: 'Pagar envío y solicitar' });
    await waitFor(() => expect(button).not.toBeDisabled());
    expect(screen.queryByTestId('address-incomplete-block')).toBeNull();
  });

  it('422 ADDRESS_INCOMPLETE del servidor (caché vieja) ⇒ se marca ESA dirección con lo que dice `missing`', async () => {
    asCustomer();
    vi.spyOn(api, 'listAddresses').mockResolvedValue([address('Ana')]);
    createShipmentMock.mockRejectedValue(
      new ApiClientError(422, {
        code: 'ADDRESS_INCOMPLETE',
        message: 'x',
        details: { addressId: 'addr-old', missing: ['neighborhood', 'phone'] },
      }),
    );
    renderWithProviders(<ShipmentsView />, 'es');
    const blastoise = await screen.findByText('Blastoise');
    await screen.findByText(/Calle Falsa 123/);
    fireEvent.click(blastoise.closest('label')!.querySelector('input[type="checkbox"]')!);
    const button = screen.getByRole('button', { name: 'Pagar envío y solicitar' });
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.click(button);

    const block = await screen.findByTestId('address-incomplete-block');
    expect(block).toHaveTextContent('le falta la colonia y un teléfono de 10 dígitos');
    expect(button).toBeDisabled();
    // UX-ADR-4 / §43.18h.2: bajo el botón, lo que el bloque no dice; ⛔ no `error.ADDRESS_INCOMPLETE`.
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('No se solicitó el retiro ni se cobró nada: completa la dirección.');
    expect(alert).not.toHaveTextContent(/le faltan datos para la guía/);
  });
});

/**
 * Paquete A (dueño, `HECHOS.md` 2026-11-02 «Checkout con menos captura: paquete A…» (2)): el alta de dirección del
 * retiro prellena nombre (solo `nameSource !== 'derived'`) y teléfono de la cuenta (`GET /users/me`), editables.
 */
describe('ShipmentsView · alta de dirección prellenada desde la cuenta', () => {
  it('nombre y teléfono de la cuenta en «Nueva dirección»', async () => {
    asCustomer({ name: 'Ash Ketchum', firstName: 'Ash', lastName: 'Ketchum', nameRequired: false, nameSource: 'user', phone: '5512345678' });
    renderWithProviders(<ShipmentsView />, 'es');
    await screen.findByText(/Av\. Reforma 222/);
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByLabelText('Nombre')).toHaveValue('Ash'));
    expect(within(dialog).getByLabelText('Apellidos')).toHaveValue('Ketchum');
    expect(within(dialog).getByLabelText('Teléfono')).toHaveValue('5512345678');
  });

  it('⛔ con el nombre derivado del correo el destinatario queda vacío (el teléfono sí)', async () => {
    asCustomer({ name: 'ash', nameSource: 'derived', phone: '5512345678' });
    renderWithProviders(<ShipmentsView />, 'es');
    await screen.findByText(/Av\. Reforma 222/);
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByLabelText('Teléfono')).toHaveValue('5512345678'));
    expect(within(dialog).getByLabelText('Nombre')).toHaveValue('');
    expect(within(dialog).getByLabelText('Apellidos')).toHaveValue('');
  });
});

describe('ShipmentsView · Recoger en Lak (§BOVEDA-LAK)', () => {
  beforeEach(() => createShipmentMock.mockReset());

  it('«Recoger en Lak (sin costo)»: sin dirección ni cobro, dice WhatsApp y el 55 6489 3921, y crea con fulfillment pickup_lak', async () => {
    const pickup = { address: 'Lak Rincón Deli, Tlalpan', whatsappUrl: 'https://wa.me/525564893921?text=x' };
    createShipmentMock.mockResolvedValue({ shipmentId: 's1', status: 'picking', breakdown: {}, stripe: null, fulfillment: 'pickup_lak', pickup });
    renderWithProviders(<ShipmentsView />, 'es');
    const row = (await screen.findByText('Blastoise')).closest('label')!;
    fireEvent.click(row.querySelector('input[type="checkbox"]') as HTMLInputElement);
    expect(screen.getByRole('radio', { name: 'Enviar a domicilio' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Recoger en Lak (sin costo)' }));
    expect(screen.queryByText('Pagar envío y solicitar')).toBeNull();
    expect(screen.getByTestId('pickup-info')).toHaveTextContent(/WhatsApp.*55 6489 3921/);
    expect(screen.getByTestId('pickup-info')).toHaveTextContent(/30 días/);
    await screen.findByTestId('pickup-free');
    const confirm = screen.getByRole('button', { name: 'Confirmar retiro en Lak' });
    await waitFor(() => expect(confirm).not.toBeDisabled());
    fireEvent.click(confirm);
    const done = await screen.findByTestId('pickup-done');
    expect(createShipmentMock).toHaveBeenCalledWith(expect.any(Array), '', undefined, undefined, 'pickup_lak');
    expect(within(done).getByTestId('pickup-whatsapp')).toHaveAttribute('href', pickup.whatsappUrl);
    expect(routerPush).not.toHaveBeenCalled();
  });

  it('en EN el mismo aviso nombra WhatsApp y el número de trabajo', async () => {
    renderWithProviders(<ShipmentsView />, 'en');
    await screen.findByText('Blastoise');
    fireEvent.click(screen.getByRole('radio', { name: 'Pick up at Lak (free)' }));
    expect(screen.getByTestId('pickup-info')).toHaveTextContent(/WhatsApp.*55 6489 3921/);
  });
});

describe('§RETIRO-PAGO · ShipmentsView', () => {
  const created = {
    shipmentId: 'shp-9',
    status: 'solicitado' as const,
    breakdown: { subtotalCents: 17500, ivaCents: 2800, ivaRatePct: 16, processingFeeCents: 1050, totalCents: 21350, currency: 'MXN' as const },
    stripe: { paymentIntentId: 'pi_9', clientSecret: 'pi_9_secret_q' },
  };

  async function openPayment() {
    createShipmentMock.mockResolvedValue(created);
    renderWithProviders(<ShipmentsView />, 'es');
    const row = (await screen.findByText('Blastoise')).closest('label')!;
    await screen.findByText(/Av\. Reforma 222/);
    fireEvent.click(row.querySelector('input[type="checkbox"]')!);
    const button = screen.getByRole('button', { name: 'Pagar envío y solicitar' });
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.click(button);
    await screen.findByRole('dialog');
  }

  it('RP-11 · cerrar la ventana sin pagar va a la lista de retiros y deja «saved» (solo el id)', async () => {
    await openPayment();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(routerPush).toHaveBeenCalledWith('/vault?tab=retiros');
    expect(window.sessionStorage.getItem('tcg.vault.withdrawalRequested')).toBe('saved:shp-9');
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain('secret');
  });

  it('RP-11 · pagar marca «confirming» para ese retiro; cerrar a media confirmación no hace nada', async () => {
    await openPayment();
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /213\.50/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(routerPush).not.toHaveBeenCalled();
    await waitFor(() => expect(routerPush).toHaveBeenCalledWith('/vault?tab=retiros'), { timeout: 3000 });
    expect(window.sessionStorage.getItem('tcg.vault.withdrawalRequested')).toBe('1');
    expect(window.sessionStorage.getItem('tcg.shipments.confirming')).toContain('shp-9');
  });

  it('RP-10 · no elegibles: «Retiro sin pagar» + «Pagar o cancelar» solo en solicitado', async () => {
    const base = (await api.getHoldings()).data[0]!;
    vi.spyOn(api, 'getHoldings').mockResolvedValue({
      data: (['solicitado', 'picking'] as const).map((stage, i) => ({
        ...base,
        inventoryItemId: `i${i}`,
        folio: `INV-00${i}`,
        shipmentState: stage,
        activeShipmentId: `shp-${i}`,
        withdrawable: false,
        withdrawableReason: 'in_withdrawal' as const,
      })),
    } as never);
    renderWithProviders(<ShipmentsView />, 'es');
    const link = await screen.findByRole('link', { name: 'Pagar o cancelar · INV-000' });
    expect(link).toHaveAttribute('href', '/shipments/shp-0');
    expect(screen.getByText('Retiro sin pagar')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Pagar o cancelar · INV-001/ })).toBeNull();
  });
});

describe('RP-13 · el botón apagado dice qué falta', () => {
  const button = () => screen.getByRole('button', { name: /Pagar envío y solicitar|Confirmar retiro en Lak/ });
  const holdings = async (stages: ('solicitado' | 'enviado')[]) => {
    const base = (await api.getHoldings()).data[0]!;
    vi.spyOn(api, 'getHoldings').mockResolvedValue({
      data: stages.map((stage, i) => ({
        ...base,
        inventoryItemId: `i${i}`,
        folio: `INV-00${i}`,
        shipmentState: stage,
        activeShipmentId: `shp-${i}`,
        withdrawable: false,
        withdrawableReason: 'in_withdrawal' as const,
      })),
    } as never);
    vi.spyOn(api, 'getVaultAccessories').mockResolvedValue({ data: [] });
  };

  it('sin marcar: «Marca al menos una carta», enlazado; desaparece al marcar', async () => {
    renderWithProviders(<ShipmentsView />, 'es');
    await screen.findByText(/Av\. Reforma 222/);
    const reason = await screen.findByText('Marca al menos una carta para continuar.');
    expect(button()).toBeDisabled();
    expect(button()).toHaveAttribute('aria-describedby', reason.id);
    fireEvent.click((await screen.findByText('Blastoise')).closest('label')!.querySelector('input')!);
    await waitFor(() => expect(screen.queryByTestId('withdraw-reasons')).toBeNull());
    expect(button()).not.toBeDisabled();
    expect(button()).not.toHaveAttribute('aria-describedby');
  });

  it.each([
    [['solicitado', 'solicitado']],
    [['solicitado', 'enviado']],
  ] as const)('nada que marcar y alguna en retiro sin pagar (%s): lo dice y liga a la lista', async (stages) => {
    await holdings([...stages]);
    renderWithProviders(<ShipmentsView />, 'es');
    expect(await screen.findByText(/Tienes cartas en un retiro sin pagar\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver mis retiros' })).toHaveAttribute('href', '/vault?tab=retiros');
    expect(screen.queryByText('Marca al menos una carta para continuar.')).toBeNull();
  });

  it('nada que marcar por otra causa', async () => {
    await holdings(['enviado']);
    renderWithProviders(<ShipmentsView />, 'es');
    expect(await screen.findByText('No tienes cartas disponibles para retirar.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ver mis retiros' })).toBeNull();
  });

  it('sin dirección: «Elige una dirección de envío»; en Lak no se pide', async () => {
    vi.spyOn(api, 'listAddresses').mockResolvedValue([]);
    renderWithProviders(<ShipmentsView />, 'es');
    const reason = await screen.findByText('Elige una dirección de envío.');
    expect(button().getAttribute('aria-describedby')).toContain(reason.id);
    fireEvent.click(screen.getByRole('radio', { name: 'Recoger en Lak (sin costo)' }));
    expect(screen.queryByText('Elige una dirección de envío.')).toBeNull();
    expect(await screen.findByText('Marca al menos una carta para continuar.')).toBeInTheDocument();
  });

  it('mientras cargan la bóveda y las direcciones no inventa un motivo', async () => {
    vi.spyOn(api, 'getHoldings').mockReturnValue(new Promise(() => {}));
    vi.spyOn(api, 'listAddresses').mockReturnValue(new Promise(() => {}));
    renderWithProviders(<ShipmentsView />, 'es');
    const box = await screen.findByTestId('withdraw-reasons');
    expect(box).toHaveTextContent(/^Cargando/);
    expect(box.textContent).not.toMatch(/Marca|Elige|No tienes|sin pagar/);
  });

  it('en inglés', async () => {
    renderWithProviders(<ShipmentsView />, 'en');
    expect(await screen.findByText('Check at least one card to continue.')).toBeInTheDocument();
  });
});

describe('RP-13 · motivo según lo que haya por marcar', () => {
  const accessory = { accessoryId: 'acc-1', name: 'Penny sleeves x100', category: 'sleeves' as const, photo: null, units: 3, lines: [] };

  it.each([
    ['solo cartas', true, false, 'Marca al menos una carta para continuar.'],
    ['solo accesorios', false, true, 'Elige al menos un accesorio para continuar.'],
    ['ambos', true, true, 'Marca al menos una carta o accesorio para continuar.'],
  ])('%s', async (_name, cards, accessories, text) => {
    if (!cards) vi.spyOn(api, 'getHoldings').mockResolvedValue({ data: [] } as never);
    vi.spyOn(api, 'getVaultAccessories').mockResolvedValue({ data: accessories ? [accessory] : [] });
    renderWithProviders(<ShipmentsView />, 'es');
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('un 409 SHIPMENT_NOT_PAYABLE del alta se lee en español y no abre la ventana', async () => {
    createShipmentMock.mockRejectedValue(new ApiClientError(409, { code: 'SHIPMENT_NOT_PAYABLE', message: 'raw english' }));
    renderWithProviders(<ShipmentsView />, 'es');
    const row = (await screen.findByText('Blastoise')).closest('label')!;
    await screen.findByText(/Av\. Reforma 222/);
    fireEvent.click(row.querySelector('input')!);
    const button = screen.getByRole('button', { name: 'Pagar envío y solicitar' });
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.click(button);
    expect(await screen.findByText('Este retiro ya no está pendiente de pago.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
