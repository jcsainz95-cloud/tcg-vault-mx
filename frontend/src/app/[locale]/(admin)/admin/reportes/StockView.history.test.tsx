import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { StockView } from './StockView';

const roleState = vi.hoisted(() => ({ role: 'super_admin' }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: roleState.role, setRole: () => {}, isSuperAdmin: roleState.role === 'super_admin', canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/admin/reportes/inventario',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: unknown; children: ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));
beforeEach(() => {
  roleState.role = 'super_admin';
});
afterEach(() => vi.restoreAllMocks());

describe('§BITACORA §4 · visibilidad de la tarjeta por rol', () => {
  it('súper-admin la ve', () => {
    renderWithProviders(<StockView />);
    expect(screen.getByRole('heading', { name: 'Historial de piezas' })).toBeInTheDocument();
  });

  it('operador no ve tarjeta ni botón', () => {
    roleState.role = 'vault_operator';
    renderWithProviders(<StockView />);
    expect(screen.queryByRole('heading', { name: 'Historial de piezas' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Descargar historial/ })).not.toBeInTheDocument();
  });
});
