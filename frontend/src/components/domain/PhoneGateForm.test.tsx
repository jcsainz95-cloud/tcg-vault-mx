import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { PhoneGate } from './PhoneGateForm';
import * as api from '@/lib/api';
import { setStoredUser } from '@/lib/session';
import type { UserDTO } from '@/types/contract';

/**
 * §CELULAR · variante B (modal sobre la página). Candados: el visitante anónimo no ve nada; con sesión y sin celular
 * aparece el modal; al guardar se cierra SIN navegar y el carrito sigue; «Cerrar sesión» es la única salida.
 */
const replace = vi.fn();
const push = vi.fn();
let pathname = '/checkout';
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => pathname,
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

const USER: UserDTO = {
  id: 'u1',
  email: 'g@example.com',
  name: 'G',
  role: 'customer',
  locale: 'es',
  authProvider: 'google',
  phoneRequired: true,
};

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  replace.mockClear();
  pathname = '/checkout';
});

describe('PhoneGate — puerta del celular (modal B)', () => {
  it('visitante anónimo: sin modal', () => {
    renderWithProviders(<PhoneGate />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('con sesión y phoneRequired:false: sin modal', () => {
    setStoredUser({ ...USER, phone: '5512345678', phoneRequired: false });
    renderWithProviders(<PhoneGate />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('con sesión y sin celular: modal con título, foco en el campo y botón apagado', async () => {
    setStoredUser(USER);
    renderWithProviders(<PhoneGate />);
    const dialog = await screen.findByRole('dialog', { name: 'Completa tu celular' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const field = within(dialog).getByLabelText('Celular (10 dígitos)');
    expect(field).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: 'Guardar y continuar' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument();
    // Esc no lo cierra.
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('aplica también al personal del admin', async () => {
    pathname = '/admin';
    setStoredUser({ ...USER, role: 'super_admin' });
    renderWithProviders(<PhoneGate />);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('no estorba en /login ni con la contraseña temporal pendiente', () => {
    setStoredUser(USER);
    pathname = '/login';
    const { unmount } = renderWithProviders(<PhoneGate />);
    expect(screen.queryByRole('dialog')).toBeNull();
    unmount();
    pathname = '/checkout';
    setStoredUser({ ...USER, mustChangePassword: true });
    renderWithProviders(<PhoneGate />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('muestra el carrito conservado y al guardar el carrito sigue intacto', async () => {
    window.localStorage.setItem('tcg.cart', JSON.stringify({ version: 3, ids: ['a', 'b'], accessories: [], deckPulls: [] }));
    setStoredUser(USER);
    renderWithProviders(<PhoneGate />);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(screen.getByTestId('phone-gate-cart')).toHaveTextContent(/\(2\)/));
    const before = window.localStorage.getItem('tcg.cart');
    fireEvent.change(within(dialog).getByLabelText('Celular (10 dígitos)'), { target: { value: '5512345678' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar y continuar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(window.localStorage.getItem('tcg.cart')).toBe(before);
  });

  it('pegar «+52 55-1234-5678» normaliza a 10 dígitos; guardar manda el normalizado, cierra y NO navega', async () => {
    setStoredUser(USER);
    const spy = vi.spyOn(api, 'updateMe');
    renderWithProviders(<PhoneGate />);
    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByLabelText('Celular (10 dígitos)') as HTMLInputElement;
    fireEvent.change(field, { target: { value: '+52 55-1234-5678' } });
    expect(field.value).toBe('5512345678');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar y continuar' }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ phone: '5512345678' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(replace).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it('un celular falso (0000000000) no habilita guardar', async () => {
    setStoredUser(USER);
    renderWithProviders(<PhoneGate />);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Celular (10 dígitos)'), { target: { value: '0000000000' } });
    expect(within(dialog).getByRole('button', { name: 'Guardar y continuar' })).toBeDisabled();
  });

  it('el servidor rechaza con PHONE_INVALID: error en línea y el modal sigue', async () => {
    setStoredUser(USER);
    const { ApiClientError } = await import('@/lib/api-client');
    vi.spyOn(api, 'updateMe').mockRejectedValueOnce(new ApiClientError(422, { code: 'PHONE_INVALID', message: 'x' }));
    renderWithProviders(<PhoneGate />);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Celular (10 dígitos)'), { target: { value: '5512345678' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar y continuar' }));
    expect(await within(dialog).findByText('Escribe un celular de 10 dígitos válido')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('error de red o 500 NO se dice como error de formato', async () => {
    setStoredUser(USER);
    const { ApiClientError } = await import('@/lib/api-client');
    vi.spyOn(api, 'updateMe').mockRejectedValueOnce(new ApiClientError(500, { code: 'INTERNAL', message: 'x' }));
    renderWithProviders(<PhoneGate />);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Celular (10 dígitos)'), { target: { value: '5512345678' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar y continuar' }));
    expect(await within(dialog).findByText(/No se pudo guardar/)).toBeInTheDocument();
    expect(within(dialog).queryByText('Escribe un celular de 10 dígitos válido')).toBeNull();
  });

  it.each([
    ['+52 55 1234 5678'],
    ['52 55 1234 5678'],
    ['+52 1 55 1234 5678'],
    ['+5215512345678'],
  ])('pegado «%s» queda en 5512345678', async (pasted) => {
    setStoredUser(USER);
    renderWithProviders(<PhoneGate />);
    const field = within(await screen.findByRole('dialog')).getByLabelText('Celular (10 dígitos)') as HTMLInputElement;
    fireEvent.change(field, { target: { value: pasted } });
    expect(field.value).toBe('5512345678');
  });

  it.each([['+52 55 1234 5678'], ['52 55 1234 5678'], ['+52 1 55 1234 5678']])('tecleado «%s» carácter a carácter queda en 5512345678', async (typed) => {
    setStoredUser(USER);
    renderWithProviders(<PhoneGate />);
    const field = within(await screen.findByRole('dialog')).getByLabelText('Celular (10 dígitos)') as HTMLInputElement;
    for (let i = 1; i <= typed.length; i++) {
      // El campo es controlado: cada tecla se añade al valor que muestra.
      fireEvent.change(field, { target: { value: field.value + typed[i - 1] } });
    }
    expect(field.value).toBe('5512345678');
  });

  it('letras se descartan: «ab5512345678» no se acepta como número con letras', async () => {
    setStoredUser(USER);
    renderWithProviders(<PhoneGate />);
    const field = within(await screen.findByRole('dialog')).getByLabelText('Celular (10 dígitos)') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'ab55' } });
    expect(field.value).toBe('55');
  });

  it('prellena con el celular de la dirección predeterminada', async () => {
    setStoredUser(USER);
    renderWithProviders(<PhoneGate />);
    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByLabelText('Celular (10 dígitos)') as HTMLInputElement;
    await waitFor(() => expect(field.value).toBe('5555123456'));
  });

  it('«Cerrar sesión» cierra la sesión y vuelve al inicio', async () => {
    setStoredUser(USER);
    const spy = vi.spyOn(api, 'logout');
    renderWithProviders(<PhoneGate />);
    const dialog = await screen.findByRole('dialog');
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar sesión' }));
    });
    await waitFor(() => expect(spy).toHaveBeenCalled());
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
  });

  it('sesión vieja sin la bandera: relee GET /users/me una vez', async () => {
    const { phoneRequired: _p, ...old } = USER;
    void _p;
    setStoredUser(old);
    const spy = vi.spyOn(api, 'getMe');
    renderWithProviders(<PhoneGate />);
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
  });
});

/**
 * §NOMBRE-APELLIDO NA-4/NA-5/NA-6 · la MISMA puerta pide nombre y apellidos (casillas separadas) a los ya registrados con
 * nombre incompleto: sugerencia del servidor para confirmar o corregir, solo las casillas que faltan, un solo PATCH.
 */
describe('PhoneGate — «Completa tus datos» con nombre y apellidos', () => {
  const NAMED: UserDTO = {
    ...USER,
    id: 'u2',
    email: 'ana@example.com',
    name: 'Ana López Ruiz',
    authProvider: 'local',
    phone: '5512345678',
    phoneRequired: false,
    nameRequired: true,
    firstName: null,
    lastName: null,
    nameSuggestion: { firstName: 'Ana', lastName: 'López Ruiz' },
  };

  it('NA-5 · solo falta el nombre: título «Completa tus datos», sin casilla de celular, casillas prellenadas con la sugerencia y foco en Nombre', async () => {
    setStoredUser(NAMED);
    renderWithProviders(<PhoneGate />);
    const dialog = await screen.findByRole('dialog', { name: 'Completa tus datos' });
    expect(within(dialog).queryByLabelText('Celular (10 dígitos)')).toBeNull();
    expect(within(dialog).getByLabelText('Nombre')).toHaveValue('Ana');
    expect(within(dialog).getByLabelText('Apellidos')).toHaveValue('López Ruiz');
    expect(within(dialog).getByLabelText('Nombre')).toHaveFocus();
    expect(within(dialog).getByTestId('phone-gate-suggestion')).toHaveTextContent('Confírmalo o corrígelo');
    expect(within(dialog).getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument();
  });

  it('NA-5/NA-6 · confirmar manda SOLO la pareja (sin `name`), cierra la puerta y NO navega', async () => {
    setStoredUser(NAMED);
    const spy = vi.spyOn(api, 'updateMe');
    renderWithProviders(<PhoneGate />);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar y continuar' }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ firstName: 'Ana', lastName: 'López Ruiz' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(replace).not.toHaveBeenCalled();
    // La sesión queda con la pareja y sin la bandera: no se vuelve a pedir.
    expect(window.localStorage.getItem('tcg.user')).toContain('"nameRequired":false');
  });

  it('NA-4 · «jcsainz» (parece usuario): sin sugerencia ⇒ casillas vacías; el botón espera ambas; «Juan2» dice qué falta', async () => {
    setStoredUser({ ...NAMED, email: 'jcsainz95@gmail.com', name: 'jcsainz', nameSuggestion: null });
    renderWithProviders(<PhoneGate />);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Nombre')).toHaveValue('');
    expect(within(dialog).queryByTestId('phone-gate-suggestion')).toBeNull();
    const save = within(dialog).getByRole('button', { name: 'Guardar y continuar' });
    expect(save).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Nombre'), { target: { value: 'Juan2' } });
    fireEvent.blur(within(dialog).getByLabelText('Nombre'));
    expect(within(dialog).getByText('Solo letras, sin números, @ ni _')).toBeInTheDocument();
    fireEvent.blur(within(dialog).getByLabelText('Apellidos'));
    expect(within(dialog).getByText('Escribe tu apellido')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Nombre'), { target: { value: 'Juan Carlos' } });
    fireEvent.change(within(dialog).getByLabelText('Apellidos'), { target: { value: 'Sainz' } });
    expect(save).toBeEnabled();
  });

  it('faltan nombre Y celular: «Completa tus datos», las dos secciones y un único PATCH con todo', async () => {
    setStoredUser({ ...NAMED, phone: undefined, phoneRequired: true });
    const spy = vi.spyOn(api, 'updateMe');
    renderWithProviders(<PhoneGate />);
    const dialog = await screen.findByRole('dialog', { name: 'Completa tus datos' });
    const save = within(dialog).getByRole('button', { name: 'Guardar y continuar' });
    expect(save).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Celular (10 dígitos)'), { target: { value: '5512345678' } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ firstName: 'Ana', lastName: 'López Ruiz', phone: '5512345678' }));
  });

  it('el servidor manda: 400 con reason ⇒ el motivo bajo su casilla y la puerta sigue', async () => {
    const { ApiClientError } = await import('@/lib/api-client');
    setStoredUser(NAMED);
    vi.spyOn(api, 'updateMe').mockRejectedValueOnce(
      new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'x', details: { field: 'lastName', reason: 'not_a_name' } }),
    );
    renderWithProviders(<PhoneGate />);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar y continuar' }));
    expect(await within(dialog).findByText('Escribe tu apellido real')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('red caída ⇒ «No se pudo guardar», no «nombre inválido»', async () => {
    setStoredUser(NAMED);
    vi.spyOn(api, 'updateMe').mockRejectedValueOnce(new Error('network'));
    renderWithProviders(<PhoneGate />);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar y continuar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('No se pudo guardar');
  });

  it('en inglés: «Complete your details» y «Last name»', async () => {
    setStoredUser({ ...NAMED, locale: 'en' });
    renderWithProviders(<PhoneGate />, 'en');
    const dialog = await screen.findByRole('dialog', { name: 'Complete your details' });
    expect(within(dialog).getByLabelText('Last name')).toHaveValue('López Ruiz');
  });

  it('nameRequired:false y phoneRequired:false ⇒ sin puerta', () => {
    setStoredUser({ ...NAMED, nameRequired: false, firstName: 'Ana', lastName: 'López Ruiz' });
    renderWithProviders(<PhoneGate />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sesión vieja sin `nameRequired`: relee GET /users/me una vez', async () => {
    const { nameRequired: _n, ...old } = NAMED;
    void _n;
    setStoredUser({ ...old, nameSuggestion: undefined });
    const spy = vi.spyOn(api, 'getMe');
    renderWithProviders(<PhoneGate />);
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
  });
});

