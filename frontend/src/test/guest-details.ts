import { screen, waitFor } from '@testing-library/react';
import { expect } from 'vitest';
import type userEvent from '@testing-library/user-event';

/** §CONTACTO: datos ficticios para llenar el formulario de invitado (domicilio y recoger en persona). */
export const GUEST_DETAILS = {
  first: 'Persona',
  last: 'Ficticia',
  postalCode: '03100',
  neighborhood: 'Del Valle Centro',
  line1: 'Calle Inventada 10',
  phone: '5512345670',
};

export async function fillGuestDetails(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText('Nombre'), GUEST_DETAILS.first);
  await user.type(screen.getByLabelText('Apellidos'), GUEST_DETAILS.last);
  await user.type(screen.getByLabelText('Código postal'), GUEST_DETAILS.postalCode);
  // La colonia sale de la lista (mock) o se escribe, según el modo.
  const colonia = await screen.findByLabelText(/^Colonia/);
  if (colonia instanceof HTMLSelectElement) {
    await waitFor(() => expect(colonia.options.length).toBeGreaterThan(1));
    await user.selectOptions(colonia, colonia.options[1].value);
  } else {
    await user.type(colonia, GUEST_DETAILS.neighborhood);
  }
  await user.type(screen.getByLabelText('Calle y número'), GUEST_DETAILS.line1);
  await user.type(screen.getByLabelText('Teléfono'), GUEST_DETAILS.phone);
}
