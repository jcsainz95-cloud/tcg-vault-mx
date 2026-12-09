import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import type { AddressDTO } from '@/types/contract';
import { ApiClientError } from '@/lib/api-client';
import { AddressManager, addressMissingRecipient } from './AddressManager';

const listAddresses = vi.fn();
const createAddress = vi.fn();
const updateAddress = vi.fn();
const deleteAddress = vi.fn();
const getPostalCode = vi.fn();
vi.mock('@/lib/api', () => ({
  getPostalCode: (cp: string) => getPostalCode(cp),
  listAddresses: () => listAddresses(),
  createAddress: (...a: unknown[]) => createAddress(...a),
  updateAddress: (...a: unknown[]) => updateAddress(...a),
  deleteAddress: (...a: unknown[]) => deleteAddress(...a),
}));

const withName: AddressDTO = {
  id: 'a-1',
  recipientName: 'Ana López',
  line1: 'Av. Reforma 222',
  neighborhood: 'Juárez',
  city: 'CDMX',
  state: 'CDMX',
  postalCode: '06600',
  country: 'MX',
  phone: '5555123456',
  references: null,
  isDefault: true,
  complete: true,
};
const legacy: AddressDTO = { ...withName, id: 'a-old', recipientName: null, isDefault: false, line1: 'Calle Vieja 1' };

/** Catálogo de CP del doble (`GET /geo/postal-codes/:cp`). */
const CATALOG: Record<string, { state: string; municipality: string; neighborhoods: string[] }> = {
  '06600': { state: 'Ciudad de México', municipality: 'Cuauhtémoc', neighborhoods: ['Juárez', 'Roma Norte'] },
  '72000': { state: 'Puebla', municipality: 'Puebla', neighborhoods: ['Centro'] },
};
function postalCodeImpl(cp: string) {
  const hit = CATALOG[cp];
  if (!hit) {
    return Promise.reject(new ApiClientError(404, { code: 'POSTAL_CODE_UNKNOWN', message: 'x', details: { postalCode: cp } }));
  }
  return Promise.resolve({ postalCode: cp, ...hit, source: 'local' as const });
}

async function fillRequired() {
  fireEvent.change(screen.getByLabelText('Calle y número'), { target: { value: 'Calle 5 de Mayo 10' } });
  fireEvent.change(screen.getByLabelText('Código postal'), { target: { value: '72000' } });
  await screen.findByRole('option', { name: 'Centro' });
  fireEvent.change(screen.getByRole('combobox', { name: 'Colonia' }), { target: { value: 'Centro' } });
  fireEvent.change(screen.getByLabelText('Teléfono'), { target: { value: '2221234567' } });
}

/** v1.67 (M-52, DESIGN_SYSTEM §33.10a): destinatario en la dirección, «Editar» y la marca de fila vieja. */
describe('AddressManager · recipientName, editar y filas sin destinatario', () => {
  beforeEach(() => {
    listAddresses.mockReset();
    createAddress.mockReset();
    updateAddress.mockReset();
    deleteAddress.mockReset();
    getPostalCode.mockReset();
    getPostalCode.mockImplementation(postalCodeImpl);
  });

  it('addressMissingRecipient: null / vacío ⇒ true', () => {
    expect(addressMissingRecipient({ recipientName: null })).toBe(true);
    expect(addressMissingRecipient({ recipientName: '  ' })).toBe(true);
    expect(addressMissingRecipient({ recipientName: 'Ana' })).toBe(false);
  });

  it('la fila con nombre pinta «Recibe: {name}»; la fila vieja pinta «Falta el nombre de quien recibe» + «Completar»', async () => {
    listAddresses.mockResolvedValue([withName, legacy]);
    renderWithProviders(<AddressManager />, 'es');
    expect(await screen.findByText('Recibe: Ana López')).toBeInTheDocument();
    expect(screen.getByText('Falta el nombre de quien recibe')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Completar' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Editar' })).toHaveLength(2);
  });

  it('el alta exige el destinatario (primer campo) y lo manda en el POST', async () => {
    listAddresses.mockResolvedValue([]);
    createAddress.mockResolvedValue({ ...withName, id: 'a-new' });
    renderWithProviders(<AddressManager />, 'es');
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Nueva dirección' })).toBeInTheDocument();
    // Orden: el destinatario va antes que «Calle y número» (§33.10a).
    const labels = Array.from(dialog.querySelectorAll('label')).map((l) => l.textContent);
    expect(labels.indexOf('Nombre')).toBeLessThan(labels.indexOf('Calle y número'));
    await fillRequired();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    // §NOMBRE-APELLIDO: mensajes que dicen qué falta, nunca «inválido» a secas.
    expect(await within(dialog).findByText('Escribe tu nombre')).toBeInTheDocument();
    expect(within(dialog).getByText('Escribe tu apellido')).toBeInTheDocument();
    expect(createAddress).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: '  Ana ' } });
    fireEvent.change(screen.getByLabelText('Apellidos'), { target: { value: ' López  Ruiz ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(createAddress).toHaveBeenCalledTimes(1));
    expect(createAddress.mock.calls[0][0]).toMatchObject({ recipientFirstName: 'Ana', recipientLastName: 'López Ruiz', line1: 'Calle 5 de Mayo 10', country: 'MX' });
  });

  it('defaultRecipientFirstName/LastName prellenan el alta (solo si quien monta lo decide: nombre confirmado)', async () => {
    listAddresses.mockResolvedValue([]);
    renderWithProviders(<AddressManager defaultRecipientFirstName="Juan" defaultRecipientLastName="Pérez" />, 'es');
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar' }));
    expect(await screen.findByLabelText('Nombre')).toHaveValue('Juan');
    expect(screen.getByLabelText('Apellidos')).toHaveValue('Pérez');
  });

  it('«Completar» abre «Editar dirección» con el foco en el destinatario y guarda con PATCH', async () => {
    listAddresses.mockResolvedValue([legacy]);
    updateAddress.mockResolvedValue({ ...legacy, recipientName: 'Rosa Martínez' });
    renderWithProviders(<AddressManager />, 'es');
    fireEvent.click(await screen.findByRole('button', { name: 'Completar' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Editar dirección' })).toBeInTheDocument();
    const recipient = within(dialog).getByLabelText('Nombre');
    await waitFor(() => expect(recipient).toHaveFocus());
    // El resto viene prellenado de la fila.
    expect(within(dialog).getByLabelText('Calle y número')).toHaveValue('Calle Vieja 1');
    fireEvent.change(recipient, { target: { value: 'Rosa' } });
    fireEvent.change(within(dialog).getByLabelText('Apellidos'), { target: { value: 'Martínez' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(updateAddress).toHaveBeenCalledWith('a-old', expect.objectContaining({ recipientFirstName: 'Rosa', recipientLastName: 'Martínez' })));
    expect(createAddress).not.toHaveBeenCalled();
  });

  it('con hideTitle no repite el eyebrow «Direcciones de envío»', async () => {
    listAddresses.mockResolvedValue([]);
    renderWithProviders(<AddressManager hideTitle />, 'es');
    await screen.findByRole('button', { name: 'Agregar' });
    expect(screen.queryByText('Direcciones de envío')).not.toBeInTheDocument();
  });
});
