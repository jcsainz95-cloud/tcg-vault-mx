import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { ProfileSection } from './ProfileSection';
import * as api from '@/lib/api';
import { setStoredUser } from '@/lib/session';
import type { UserDTO } from '@/types/contract';

vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/account',
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

const USER: UserDTO = {
  id: 'u1',
  email: 'a@b.mx',
  name: 'Ash Ketchum',
  firstName: 'Ash',
  lastName: 'Ketchum',
  nameRequired: false,
  phone: '5512345678',
  role: 'customer',
  locale: 'es',
  nameSource: 'user',
  phoneRequired: false,
};

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  setStoredUser(USER);
});

describe('ProfileSection — celular de Mi cuenta (§CELULAR)', () => {
  it('no recorta lo pegado (sin maxLength) y lo normaliza al guardar', async () => {
    const spy = vi.spyOn(api, 'updateMe');
    renderWithProviders(<ProfileSection user={USER} />, 'es');
    const field = screen.getByLabelText('Celular') as HTMLInputElement;
    expect(field.maxLength).toBe(-1);
    fireEvent.change(field, { target: { value: '+52 55 8765 4321' } });
    expect(field.value).toBe('+52 55 8765 4321');
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ phone: '5587654321' }));
  });

  it('no deja vaciar el celular: muestra el error y no llama al servidor', async () => {
    const spy = vi.spyOn(api, 'updateMe');
    renderWithProviders(<ProfileSection user={USER} />, 'es');
    fireEvent.change(screen.getByLabelText('Celular'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    expect(await screen.findByText('Escribe un celular de 10 dígitos.')).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it('PHONE_INVALID del servidor se pinta en el campo', async () => {
    const { ApiClientError } = await import('@/lib/api-client');
    vi.spyOn(api, 'updateMe').mockRejectedValueOnce(
      new ApiClientError(422, { code: 'PHONE_INVALID', message: 'x', details: { field: 'phone' } }),
    );
    renderWithProviders(<ProfileSection user={USER} />, 'es');
    fireEvent.change(screen.getByLabelText('Celular'), { target: { value: '5587654321' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    expect(await screen.findByText('Escribe un celular de 10 dígitos.')).toBeInTheDocument();
  });
});

/** §NOMBRE-APELLIDO NA-5/NA-6/NA-7 · Mi cuenta: casillas separadas, sugerencia del servidor y pareja siempre junta. */
describe('ProfileSection — nombre y apellidos', () => {
  it('NA-5 · cuenta con nameRequired y sugerencia ⇒ casillas prellenadas; confirmar manda la pareja (nunca `name` suelto)', async () => {
    const spy = vi.spyOn(api, 'updateMe').mockResolvedValue({ ...USER } as never);
    const user: UserDTO = {
      ...USER,
      name: 'Ana López Ruiz',
      firstName: null,
      lastName: null,
      nameRequired: true,
      nameSuggestion: { firstName: 'Ana', lastName: 'López Ruiz' },
    };
    renderWithProviders(<ProfileSection user={user} />, 'es');
    expect(screen.getByLabelText('Nombre')).toHaveValue('Ana');
    expect(screen.getByLabelText('Apellidos')).toHaveValue('López Ruiz');
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ firstName: 'Ana', lastName: 'López Ruiz' }));
    expect(Object.keys(spy.mock.calls[0]![0]!)).not.toContain('name');
  });

  it('NA-4 · «jcsainz» sin sugerencia ⇒ casillas vacías y no se guarda sin ambas', async () => {
    const spy = vi.spyOn(api, 'updateMe');
    const user: UserDTO = { ...USER, name: 'jcsainz', firstName: null, lastName: null, nameRequired: true, nameSuggestion: null };
    renderWithProviders(<ProfileSection user={user} />, 'es');
    expect(screen.getByLabelText('Nombre')).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    expect(await screen.findByText('Escribe tu nombre')).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it('NA-1 · el motivo del servidor (400 reason) se pinta bajo la casilla', async () => {
    const { ApiClientError } = await import('@/lib/api-client');
    vi.spyOn(api, 'updateMe').mockRejectedValueOnce(
      new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'x', details: { field: 'firstName', reason: 'looks_like_username' } }),
    );
    renderWithProviders(<ProfileSection user={USER} />, 'es');
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Ashley' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    expect(await screen.findByText('Eso parece tu usuario o correo; escribe tu nombre real')).toBeInTheDocument();
  });

  it('NA-2 · «Núñez-Ruiz» y «O\'Neil» se aceptan y viajan tal cual', async () => {
    const spy = vi.spyOn(api, 'updateMe').mockResolvedValue({ ...USER } as never);
    renderWithProviders(<ProfileSection user={USER} />, 'es');
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: "O'Neil" } });
    fireEvent.change(screen.getByLabelText('Apellidos'), { target: { value: 'Núñez-Ruiz' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ firstName: "O'Neil", lastName: 'Núñez-Ruiz' }));
  });
});
