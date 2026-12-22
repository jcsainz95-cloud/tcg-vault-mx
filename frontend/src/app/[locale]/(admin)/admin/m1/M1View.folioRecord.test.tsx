import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { M1View } from './M1View';

/** §FOLIO-FICHA FF-10/FF-11: pieza de la tienda con fila en la lista ⇒ ficha ENCIMA del cajón. */
const roleState = vi.hoisted(() => ({ role: 'super_admin' }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: roleState.role, setRole: () => {}, isSuperAdmin: roleState.role === 'super_admin', canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  roleState.role = 'super_admin';
  window.history.replaceState(null, '', '/es/admin/m1');
});

const input = () => screen.getByLabelText('Buscar por folio', { selector: 'input' });
async function search(folio: string) {
  renderWithProviders(<M1View />);
  fireEvent.change(input(), { target: { value: folio } });
  fireEvent.keyDown(input(), { key: 'Enter' });
  return screen.findByRole('dialog', { name: 'Detalle de pieza' });
}
const drawer = () => screen.queryByRole('dialog', { name: /Zapdos/ });
const card = () => screen.queryByRole('dialog', { name: 'Detalle de pieza' });
const highlighted = async () => {
  const row = (await within(drawer()!).findByText('INV-000110')).closest('li')!;
  return row;
};

describe('M1 · folio de una pieza de la tienda', () => {
  it.each(['super_admin', 'vault_operator'])('FF-10 (%s): ve la ficha encima del cajón, con el foco dentro', async (role) => {
    roleState.role = role;
    const dlg = await search('INV-000110');
    expect(drawer()).toBeInTheDocument();
    // Encima = mismo z y después en el DOM.
    expect(drawer()!.compareDocumentPosition(dlg) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await waitFor(() => expect(dlg).toHaveFocus());
  });

  it.each([
    ['el botón «Cerrar»', (dlg: HTMLElement) => fireEvent.click(within(dlg).getByRole('button', { name: 'Cerrar' }))],
    ['el fondo', (dlg: HTMLElement) => fireEvent.click(dlg.parentElement!)],
    ['Escape', () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })],
  ])('FF-11: cerrar con %s deja el cajón abierto, la fila resaltada y el foco en él', async (_n, close) => {
    const dlg = await search('INV-000110');
    const before = (await highlighted()).className;
    close(dlg);
    await waitFor(() => expect(card()).toBeNull());
    expect(drawer()).toBeInTheDocument();
    expect((await highlighted()).className).toBe(before);
    expect(before).toContain('bg-surface-2');
    expect(drawer()).toHaveFocus();
    // Destapado, el cajón vuelve a atender Escape.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(drawer()).toBeNull();
  });

  it('sin cajón (pieza de un cliente), al cerrar el foco vuelve al buscador', async () => {
    await search('INV-001306');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(card()).toBeNull();
    expect(input()).toHaveFocus();
  });

  it('FF-14: con la ficha abierta, cajón y fondo quedan `inert`; al cerrarla se reactivan', async () => {
    const dlg = await search('INV-000110');
    const overlay = screen.getByTestId('variant-drawer-overlay');
    expect(overlay).toHaveAttribute('inert');
    expect(input().closest('[inert]')).not.toBeNull();
    expect(dlg.closest('[inert]')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(card()).toBeNull();
    expect(document.querySelector('[inert]')).toBeNull();
  });
});
