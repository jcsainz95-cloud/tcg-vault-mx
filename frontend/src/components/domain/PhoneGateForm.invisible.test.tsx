import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import type { UserDTO } from '@/types/contract';
import { PhoneGateForm } from './PhoneGateForm';

/** §CONTACTO §2 (CT-14, CT-Q6): el nombre prellenado llega limpio; solo invisibles ⇒ casilla vacía. */
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/',
}));

const user = (firstName: string, lastName: string) =>
  ({ id: 'u-1', email: 'persona@example.com', name: 'x', firstName, lastName, nameRequired: true, phoneRequired: false }) as unknown as UserDTO;

describe('PhoneGateForm · invisibles en el nombre', () => {
  it('un invisible suelto se borra del prellenado', async () => {
    vi.spyOn(api, 'listAddresses').mockResolvedValue([]);
    renderWithProviders(<PhoneGateForm user={user('Ana\u3164', 'Fic\u200Bticia')} />, 'es');
    expect(await screen.findByLabelText('Nombre')).toHaveValue('Ana');
    expect(screen.getByLabelText('Apellidos')).toHaveValue('Ficticia');
    expect(screen.queryByText(/Solo letras/)).toBeNull();
  });
  it('solo invisibles ⇒ casilla vacía', async () => {
    vi.spyOn(api, 'listAddresses').mockResolvedValue([]);
    renderWithProviders(<PhoneGateForm user={user('\u3164\u3164', '\u115F')} />, 'es');
    expect(await screen.findByLabelText('Nombre')).toHaveValue('');
    expect(screen.getByLabelText('Apellidos')).toHaveValue('');
  });
});
