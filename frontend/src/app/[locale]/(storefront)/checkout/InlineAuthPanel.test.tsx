import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';
import { getStoredUser } from '@/lib/session';
import { PrivacyLinkProvider } from '@/components/legal/PrivacyNoticeLink';
import { InlineAuthPanel } from './InlineAuthPanel';

// Aislamos las llamadas de red del panel (mismo patrón que AuthForm.test).
const login = vi.fn();
const registerEmailOnly = vi.fn();
const register = vi.fn();
const forgotPassword = vi.fn();
const loginWithGoogle = vi.fn();
vi.mock('@/lib/api', () => ({
  login: (...a: unknown[]) => login(...a),
  registerEmailOnly: (...a: unknown[]) => registerEmailOnly(...a),
  register: (...a: unknown[]) => register(...a),
  forgotPassword: (...a: unknown[]) => forgotPassword(...a),
  loginWithGoogle: (...a: unknown[]) => loginWithGoogle(...a),
}));

const BUYER = { firstName: 'Juan', lastName: 'Pérez' };
const TAKEN = 'Ese correo ya tiene una cuenta. Ingresa y sigue con tu compra: tu carrito no cambia.';
const HINT = 'Solo tu correo. Te mandamos un enlace para ponerle contraseña a tu cuenta.';

function emailTaken() {
  return new ApiClientError(409, { code: 'EMAIL_TAKEN', message: 'taken' });
}

function cartSnapshot() {
  return window.localStorage.getItem('tcg.cart');
}

beforeEach(() => {
  login.mockReset();
  registerEmailOnly.mockReset();
  register.mockReset();
  forgotPassword.mockReset();
  window.localStorage.clear();
  window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: ['inv-1', 'inv-2'], updatedAt: 1 }));
});

/**
 * CTA-F1 (API_CONTRACT §CTA.9, criterio 969): «Crear cuenta» del carrito y del upsell pide UN campo (correo) y la
 * leyenda del 504 con sus dos enlaces; ningún campo de contraseña, nombre o celular; envía `registerEmailOnly`.
 * Mutación: el formulario viejo (nombre + correo + contraseña con `register`).
 */
describe('CTA-F1 · alta con solo el correo', () => {
  it('un solo campo (correo), leyenda del 504 con Términos y Aviso, y nada más que teclear', () => {
    renderWithProviders(
      <PrivacyLinkProvider linked>
        <InlineAuthPanel variant="register" phone="5512345678" buyerName={BUYER} defaultEmail="ana@x.mx" onSuccess={vi.fn()} />
      </PrivacyLinkProvider>,
      'es',
    );
    const form = screen.getByRole('button', { name: 'Crear cuenta' }).closest('form')!;
    const fields = form.querySelectorAll('input:not([type="hidden"]), select, textarea');
    expect(fields).toHaveLength(1);
    expect(within(form).getByLabelText('Correo')).toHaveValue('ana@x.mx');
    expect(form.querySelector('input[type="password"]')).toBeNull();
    expect(within(form).queryByLabelText(/Nombre|Celular|Teléfono|Contraseña/)).toBeNull();
    const legend = within(form).getByTestId('privacy-site-register');
    expect(legend).toHaveTextContent(/Al crear tu cuenta aceptas los Términos.*y el Aviso de privacidad/);
    expect(within(legend).getByRole('link', { name: /Términos/ })).toHaveAttribute('href', '/es/terminos');
    expect(within(legend).getByRole('link', { name: /Aviso de privacidad/ })).toHaveAttribute('href', '/es/privacidad');
  });

  it('envía registerEmailOnly con el correo, el celular y el nombre del comprador, sin contraseña, y continúa el flujo', async () => {
    const user = userEvent.setup();
    registerEmailOnly.mockResolvedValue({ user: { role: 'customer' }, accessToken: 'a', refreshToken: 'r' });
    const onSuccess = vi.fn();
    renderWithProviders(<InlineAuthPanel variant="register" phone="5512345678" buyerName={BUYER} defaultEmail=" ana@x.mx " onSuccess={onSuccess} />, 'es');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(registerEmailOnly).toHaveBeenCalledTimes(1);
    const body = registerEmailOnly.mock.calls[0][0] as Record<string, unknown>;
    expect(body.email).toBe('ana@x.mx');
    // §CELULAR-ALTA §6.3 + §NOMBRE-APELLIDO NA-3: lleva el celular y el nombre del comprador (normalizados); sin contraseña.
    expect(Object.keys(body).sort()).toEqual(['email', 'firstName', 'lastName', 'locale', 'phone']);
    expect(body.firstName).toBe('Juan');
    expect(body.lastName).toBe('Pérez');
    expect(body.phone).toBe('5512345678');
    expect(register).not.toHaveBeenCalled();
  });

  it('en EN también: un solo campo y la leyenda', () => {
    renderWithProviders(<InlineAuthPanel variant="register" phone="5512345678" buyerName={BUYER} onSuccess={vi.fn()} />, 'en');
    const form = screen.getByTestId('privacy-site-register').closest('form')!;
    expect(form.querySelectorAll('input:not([type="hidden"])')).toHaveLength(1);
    expect(registerEmailOnly).not.toHaveBeenCalled();
  });
});

/**
 * CTA-F2 (criterio 970, P-CTA-3 = A): `409 EMAIL_TAKEN` ⇒ copy con «Ingresar a cuenta» (entrada con el correo puesto)
 * y «¿Olvidaste tu contraseña?»; el carrito no cambia; no se guarda sesión. Mutación: guardar sesión o vaciar carrito.
 */
describe('CTA-F2 · correo con cuenta ⇒ «Ingresar a cuenta»', () => {
  it('pinta el aviso con las dos salidas, sin sesión y con el carrito intacto', async () => {
    const user = userEvent.setup();
    registerEmailOnly.mockRejectedValue(emailTaken());
    const before = cartSnapshot();
    const onSuccess = vi.fn();
    renderWithProviders(<InlineAuthPanel variant="register" phone="5512345678" buyerName={BUYER} defaultEmail="juan@dominio.com" onSuccess={onSuccess} />, 'es');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(await screen.findByText(TAKEN)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ingresar a cuenta' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '¿Olvidaste tu contraseña?' })).toBeInTheDocument();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(getStoredUser()).toBeNull();
    expect(window.localStorage.getItem('tcg.token')).toBeNull();
    expect(cartSnapshot()).toBe(before);
  });

  it('«Ingresar a cuenta» abre la entrada con el correo ya escrito, enfoca la contraseña y entra con login', async () => {
    const user = userEvent.setup();
    registerEmailOnly.mockRejectedValue(emailTaken());
    login.mockResolvedValue({ user: { role: 'customer' }, accessToken: 'a', refreshToken: 'r' });
    const onSuccess = vi.fn();
    const before = cartSnapshot();
    renderWithProviders(<InlineAuthPanel variant="register" phone="5512345678" buyerName={BUYER} defaultEmail="juan@dominio.com" onSuccess={onSuccess} />, 'es');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    await user.click(await screen.findByRole('button', { name: 'Ingresar a cuenta' }));

    expect(screen.getByLabelText('Correo')).toHaveValue('juan@dominio.com');
    expect(screen.queryByText(TAKEN)).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Contraseña')).toHaveFocus());
    await user.type(screen.getByLabelText('Contraseña'), 'secret123');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() => expect(login).toHaveBeenCalledWith({ email: 'juan@dominio.com', password: 'secret123' }));
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(cartSnapshot()).toBe(before);
  });

  it('en el upsell (con onSwitchVariant) «Ingresar a cuenta» delega el cambio de variante al padre', async () => {
    const user = userEvent.setup();
    registerEmailOnly.mockRejectedValue(emailTaken());
    const onSwitchVariant = vi.fn();
    renderWithProviders(
      <InlineAuthPanel
        variant="register"
        phone="5512345678"
        buyerName={BUYER}
        defaultEmail="juan@dominio.com"
        onSwitchVariant={onSwitchVariant}
        switchLabel="Ya tengo cuenta"
        onSuccess={vi.fn()}
      />,
      'es',
    );
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    await user.click(await screen.findByRole('button', { name: 'Ingresar a cuenta' }));
    expect(onSwitchVariant).toHaveBeenCalledTimes(1);
  });

  it('«¿Olvidaste tu contraseña?» llama a forgot-password con ese correo, sin salir', async () => {
    const user = userEvent.setup();
    registerEmailOnly.mockRejectedValue(emailTaken());
    forgotPassword.mockResolvedValue({ ok: true });
    renderWithProviders(<InlineAuthPanel variant="register" phone="5512345678" buyerName={BUYER} defaultEmail="juan@dominio.com" onSuccess={vi.fn()} />, 'es');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    await user.click(await screen.findByRole('button', { name: '¿Olvidaste tu contraseña?' }));
    await waitFor(() => expect(forgotPassword).toHaveBeenCalledWith('juan@dominio.com'));
    expect(await screen.findByText('Te mandamos un enlace a ese correo para poner una contraseña nueva.')).toBeInTheDocument();
    expect(getStoredUser()).toBeNull();
  });

  it('en EN: «Sign in to your account» (§CTA-UX.2)', async () => {
    const user = userEvent.setup();
    registerEmailOnly.mockRejectedValue(emailTaken());
    renderWithProviders(<InlineAuthPanel variant="register" phone="5512345678" buyerName={BUYER} defaultEmail="j@d.com" onSuccess={vi.fn()} />, 'en');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('button', { name: 'Sign in to your account' })).toBeInTheDocument();
  });
});

/**
 * DESIGN_SYSTEM §CTA-UX.2 (vCTA-1, peticiones 1 y 3):
 *  - ayuda bajo el único campo (`auth.emailOnly.hint`, ligada con `aria-describedby`), solo en el alta;
 *  - el aviso del `409` es `Banner info` (el cliente no se equivocó), no `warning`;
 *  - el tope de «¿Olvidaste tu contraseña?» va en tinta, no en `text-warning`.
 * Mutaciones: quitar el `hint`; volver a `variant="warning"`; volver a `text-warning`.
 */
describe('CTA-UX.2 · ayuda, aviso informativo y tope en tinta', () => {
  it('alta: la ayuda describe el campo de correo; en la entrada no aparece', () => {
    const { unmount } = renderWithProviders(<InlineAuthPanel variant="register" phone="5512345678" buyerName={BUYER} onSuccess={vi.fn()} />, 'es');
    expect(screen.getByLabelText('Correo')).toHaveAccessibleDescription(HINT);
    unmount();
    renderWithProviders(<InlineAuthPanel variant="login" onSuccess={vi.fn()} />, 'es');
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it('409 ⇒ Banner info con role=status', async () => {
    const user = userEvent.setup();
    registerEmailOnly.mockRejectedValue(emailTaken());
    renderWithProviders(<InlineAuthPanel variant="register" phone="5512345678" buyerName={BUYER} defaultEmail="juan@dominio.com" onSuccess={vi.fn()} />, 'es');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    const banner = (await screen.findByText(TAKEN)).closest('[role="status"]')!;
    expect(banner).toHaveAttribute('data-variant', 'info');
  });

  it('el tope del «¿Olvidaste tu contraseña?» va en tinta (no text-warning)', async () => {
    const user = userEvent.setup();
    registerEmailOnly.mockRejectedValue(emailTaken());
    forgotPassword.mockRejectedValue(new ApiClientError(429, { code: 'RATE_LIMITED', message: 'x' }));
    renderWithProviders(<InlineAuthPanel variant="register" phone="5512345678" buyerName={BUYER} defaultEmail="juan@dominio.com" onSuccess={vi.fn()} />, 'es');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    await user.click(await screen.findByRole('button', { name: '¿Olvidaste tu contraseña?' }));
    const tope = await screen.findByText('Ya pediste varios enlaces. Espera unos minutos y vuelve a intentarlo.');
    expect(tope).toHaveClass('text-text');
    expect(tope).not.toHaveClass('text-warning');
  });
});

/**
 * TL-CTA-9 (DESIGN_SYSTEM §CTA-UX.3b): «¿Olvidaste tu contraseña?» del `409` con un 5xx o un fallo de red NO dice
 * «enviado»: `Banner danger` `role=alert` con `auth.emailOnly.resetError`, el correo sigue en el campo y el botón sigue
 * para reintentar. Mutación: volver a tratar el 5xx como enviado ⇒ rojo.
 */
describe('TL-CTA-9 · «¿Olvidaste tu contraseña?» con 5xx o red ⇒ error, no «enviado»', () => {
  const SENT = 'Te mandamos un enlace a ese correo para poner una contraseña nueva.';
  const ERR = 'No pudimos mandar el enlace. Inténtalo de nuevo en unos minutos.';
  it.each([
    ['500', () => new ApiClientError(500, { code: 'INTERNAL', message: 'x' })],
    ['red caída', () => new TypeError('Failed to fetch')],
  ])('%s ⇒ Banner danger role=alert, correo conservado y reintento', async (_l, mkErr) => {
    const user = userEvent.setup();
    registerEmailOnly.mockRejectedValue(emailTaken());
    forgotPassword.mockRejectedValueOnce(mkErr());
    renderWithProviders(<InlineAuthPanel variant="register" phone="5512345678" buyerName={BUYER} defaultEmail="juan@dominio.com" onSuccess={vi.fn()} />, 'es');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    await user.click(await screen.findByRole('button', { name: '¿Olvidaste tu contraseña?' }));
    const banner = (await screen.findByText(ERR)).closest('[data-variant]')!;
    expect(banner).toHaveAttribute('data-variant', 'danger');
    expect(banner).toHaveAttribute('role', 'alert');
    expect(screen.queryByText(SENT)).toBeNull();
    for (const s of screen.queryAllByRole('status')) expect(s).not.toHaveTextContent(SENT);
    expect(screen.getByLabelText('Correo')).toHaveValue('juan@dominio.com');
    forgotPassword.mockResolvedValueOnce({ ok: true });
    await user.click(screen.getByRole('button', { name: '¿Olvidaste tu contraseña?' }));
    expect(await screen.findByText(SENT)).toBeInTheDocument();
    expect(forgotPassword).toHaveBeenCalledTimes(2);
    expect(forgotPassword).toHaveBeenLastCalledWith('juan@dominio.com');
    expect(screen.queryByText(ERR)).toBeNull();
  });

  it('EN: «We couldn\'t send the link…»', async () => {
    const user = userEvent.setup();
    registerEmailOnly.mockRejectedValue(emailTaken());
    forgotPassword.mockRejectedValueOnce(new ApiClientError(502, { code: 'INTERNAL', message: 'x' }));
    renderWithProviders(<InlineAuthPanel variant="register" phone="5512345678" buyerName={BUYER} defaultEmail="j@d.com" onSuccess={vi.fn()} />, 'en');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await user.click(await screen.findByRole('button', { name: 'Forgot your password?' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't send the link. Try again in a few minutes.");
    expect(screen.queryByText('We sent a link to that email to set a new password.')).toBeNull();
  });
});

/** §NOMBRE-APELLIDO NA-3 · el alta solo-correo exige nombre y apellidos válidos: con los del checkout no pide nada; sin ellos, dos casillas. */
describe('NA-3 · alta solo-correo del checkout pide nombre y apellidos', () => {
  it('sin nombre del comprador: dos casillas, mensajes que dicen qué falta y NO llama a la API', async () => {
    const user = userEvent.setup();
    renderWithProviders(<InlineAuthPanel variant="register" phone="5512345678" defaultEmail="ana@x.mx" onSuccess={vi.fn()} />, 'es');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(await screen.findByText('Escribe tu nombre')).toBeInTheDocument();
    expect(screen.getByText('Escribe tu apellido')).toBeInTheDocument();
    expect(registerEmailOnly).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Nombre'), 'Ana');
    await user.type(screen.getByLabelText('Apellidos'), 'ana95');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(await screen.findByText('Solo letras, sin números, @ ni _')).toBeInTheDocument();
    expect(registerEmailOnly).not.toHaveBeenCalled();
  });

  it('con nombre escrito válido ⇒ registerEmailOnly lleva firstName/lastName; un nombre inválido del checkout (usuario) se vuelve a pedir', async () => {
    const user = userEvent.setup();
    registerEmailOnly.mockResolvedValue({ user: { role: 'customer' }, accessToken: 'a', refreshToken: 'r' });
    const onSuccess = vi.fn();
    renderWithProviders(
      <InlineAuthPanel variant="register" phone="5512345678" defaultEmail="jcsainz95@x.mx" buyerName={{ firstName: 'jcsainz', lastName: 'Pérez' }} onSuccess={onSuccess} />,
      'es',
    );
    // «jcsainz» = la parte local del correo ⇒ no se acepta del checkout: se piden las casillas.
    expect(screen.getByLabelText('Nombre')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Nombre'));
    await user.type(screen.getByLabelText('Nombre'), 'Juan Carlos');
    await user.clear(screen.getByLabelText('Apellidos'));
    await user.type(screen.getByLabelText('Apellidos'), 'Sainz Núñez');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(registerEmailOnly.mock.calls[0][0]).toMatchObject({ firstName: 'Juan Carlos', lastName: 'Sainz Núñez' });
  });

  it('el servidor manda: 400 con details.field/reason ⇒ el motivo bajo su casilla', async () => {
    const user = userEvent.setup();
    registerEmailOnly.mockRejectedValue(
      new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'x', details: { field: 'lastName', reason: 'not_a_name' } }),
    );
    renderWithProviders(<InlineAuthPanel variant="register" phone="5512345678" defaultEmail="ana@x.mx" onSuccess={vi.fn()} />, 'es');
    await user.type(screen.getByLabelText('Nombre'), 'Ana');
    await user.type(screen.getByLabelText('Apellidos'), 'López');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(await screen.findByText('Escribe tu apellido real')).toBeInTheDocument();
  });
});
