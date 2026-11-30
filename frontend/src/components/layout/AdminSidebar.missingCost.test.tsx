import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';

/** §PISO-COSTO F0b: «Inventario» lleva la insignia con el conteo de piezas sin costo (solo super_admin). */
const state = vi.hoisted(() => ({ role: 'super_admin', count: 7 as number | undefined, floor: undefined as number | undefined }));
vi.mock('@/hooks/usePickingSummary', () => ({ PICKING_SUMMARY_KEY: ['x'], usePickingSummary: () => ({ data: undefined }) }));
vi.mock('@/hooks/useMissingCostCount', () => ({ useMissingCostCount: () => (state.role === 'super_admin' ? state.count : undefined) }));
vi.mock('@/hooks/useCostFloorCount', () => ({ useCostFloorCount: () => (state.role === 'super_admin' ? state.floor : undefined) }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: state.role, setRole: () => {}, isSuperAdmin: state.role === 'super_admin', canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/admin',
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
// eslint-disable-next-line import/first
import { AdminSidebar } from './AdminSidebar';

beforeEach(() => {
  state.role = 'super_admin';
  state.count = 7;
  state.floor = undefined;
});

describe('AdminSidebar · insignia de piezas sin costo', () => {
  it('super_admin: «Inventario» muestra el conteo del servidor', () => {
    renderWithProviders(<AdminSidebar />, 'es');
    const badge = screen.getByTestId('nav-badge-m1');
    expect(badge).toHaveTextContent('7');
    expect(badge).toHaveAttribute('aria-label', '7 piezas sin costo');
  });
  it('sin dato o cero ⇒ sin insignia (nunca un 0 inventado)', () => {
    state.count = undefined;
    renderWithProviders(<AdminSidebar />, 'es');
    expect(screen.queryByTestId('nav-badge-m1')).toBeNull();
  });
  it('PISO-COSTO F3: con SKU frenados la insignia suma y el texto dice ambos', () => {
    state.floor = 3;
    renderWithProviders(<AdminSidebar />, 'es');
    const badge = screen.getByTestId('nav-badge-m1');
    expect(badge).toHaveTextContent('10');
    expect(badge).toHaveAttribute('aria-label', '7 piezas sin costo · 3 frenadas por costo');
  });
  it('operador ⇒ sin insignia', () => {
    state.role = 'vault_operator';
    renderWithProviders(<AdminSidebar />, 'es');
    expect(screen.queryByTestId('nav-badge-m1')).toBeNull();
  });
});
