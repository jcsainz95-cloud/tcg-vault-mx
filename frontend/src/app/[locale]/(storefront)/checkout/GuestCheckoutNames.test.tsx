import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/checkout',
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, createGuestCheckoutSession: vi.fn() };
});

import { createGuestCheckoutSession } from '@/lib/api';
import { GuestCheckoutView } from './GuestCheckoutView';
import { setCheckoutViewport } from './test-viewport';

/**
 * §NOMBRE-APELLIDO NA-9 · checkout de invitado: quien recibe lleva DOS casillas (Nombre / Apellidos) y los errores dicen
 * qué falta («Escribe tu apellido», «Solo letras, sin números, @ ni _»), nunca «inválido» a secas. No se paga con nombre malo.
 */
describe.each(['desktop', 'mobile'] as const)('GuestCheckoutView · nombre y apellidos del destinatario (%s)', (viewport) => {
  setCheckoutViewport(viewport);
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.mocked(createGuestCheckoutSession).mockReset();
    window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: ['inv-1002'], updatedAt: Date.now() }));
  });

  it('dos casillas separadas (ya no «Nombre de quien recibe»), con autocompletado de nombre y apellido', async () => {
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'es');
    const first = await screen.findByLabelText('Nombre');
    const last = screen.getByLabelText('Apellidos');
    expect(first).toHaveAttribute('autocomplete', 'shipping given-name');
    expect(last).toHaveAttribute('autocomplete', 'shipping family-name');
    expect(screen.queryByLabelText('Nombre de quien recibe')).toBeNull();
  });

  it('«Juan2» y apellido vacío: mensajes que dicen qué falta bajo la casilla; no crea la sesión de pago', async () => {
    const usr = userEvent.setup();
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'es');
    await usr.type(await screen.findByLabelText('Nombre'), 'Juan2');
    await usr.click(screen.getByLabelText('Apellidos'));
    await usr.tab();
    expect(await screen.findAllByText('Solo letras, sin números, @ ni _')).not.toHaveLength(0);
    expect(await screen.findAllByText('Escribe tu apellido')).not.toHaveLength(0);
    (document.activeElement as HTMLElement | null)?.blur();
    await usr.click(await screen.findByRole('button', { name: /^Pagar/ }));
    expect(screen.getAllByText('Solo letras, sin números, @ ni _').length).toBeGreaterThan(0);
    expect(createGuestCheckoutSession).not.toHaveBeenCalled();
  });

  it('en inglés: «First name» / «Last name» y el mensaje en inglés', async () => {
    const usr = userEvent.setup();
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'en');
    await usr.type(await screen.findByLabelText('First name'), 'A');
    await usr.tab();
    expect(await screen.findByText('Enter your full first name, not a single letter')).toBeInTheDocument();
    expect(screen.getByLabelText('Last name')).toBeInTheDocument();
  });
});
