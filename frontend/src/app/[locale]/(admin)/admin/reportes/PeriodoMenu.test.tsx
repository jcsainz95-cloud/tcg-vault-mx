import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { AdminSidebar } from '@/components/layout/AdminSidebar';
import { periodFor, parsePeriod } from '@/lib/reports/period';
import { resetCurrentPeriodForTests, setCurrentPeriod } from '@/lib/reports/period-store';
import { DEFAULT_STATE, parseDashState } from '@/lib/reports/dashboard/state';
import { SalesScreen } from '@/components/reports/dashboard/screens/Sales';

/**
 * §REPORTES-CEO §2 (I-3b, qa): el periodo vigente VIAJA por el menú. Cada prueba mide el MENÚ (`nav`), no los enlaces de las
 * franjas, y muere si `useReportPeriodSearch` se anula o si una pantalla no publica su periodo.
 */
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/admin/reportes',
  Link: ({ href, children, ...rest }: { href: unknown; children: ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/hooks/usePickingSummary', () => ({
  usePickingSummary: () => ({ isLoading: false, isError: false, refetch: () => {}, data: undefined }),
}));

const menu = () => within(screen.getAllByRole('navigation')[0]); // el primero es el menú lateral
const menuHref = (name: string) => menu().getByRole('link', { name: new RegExp(name) }).getAttribute('href');

beforeEach(() => {
  resetCurrentPeriodForTests();
  window.history.replaceState({}, '', '/');
});

describe('el menú lleva el periodo vigente (solo el menú)', () => {
  it('un periodo publicado en el almacén sale en los seis enlaces de Reportes y NO en Inicio, Pedidos ni Marketing', () => {
    setCurrentPeriod(periodFor('30d'));
    renderWithProviders(<AdminSidebar />, 'es');
    for (const [n, h] of [
      ['^Resumen', '/admin/reportes'],
      ['Finanzas', '/admin/m7'],
      ['^Ventas', '/admin/m9'],
      ['Compras a vendedores', '/admin/reportes/compras'],
      ['^Inventario$', '/admin/reportes/inventario'],
      ['Operación', '/admin/reportes/operacion'],
    ]) {
      expect(menuHref(n)).toBe(`${h}?preset=30d`);
    }
    expect(menuHref('^Inicio')).toBe('/admin');
    expect(menuHref('^Pedidos$')).toBe('/admin/m3');
    expect(menuHref('Marketing')).toBe('/admin/marketing');
  });
});

describe('el tablero publica su periodo al menú', () => {
  it('tocar «1 mes» en la tira de Ventas llega al menú', async () => {
    renderWithProviders(
      <>
        <AdminSidebar />
        <SalesScreen initial={parseDashState({ preset: 'custom', from: '2026-09-01', to: '2026-10-31' }).state} notice={null} />
      </>,
      'es',
    );
    await waitFor(() => expect(menuHref('Finanzas')).toBe('/admin/m7?preset=custom&from=2026-09-01&to=2026-10-31'));
    await waitFor(() => expect(screen.getByTestId('preset-1')).toBeEnabled());
    fireEvent.click(screen.getByTestId('preset-1'));
    await waitFor(() => expect(menuHref('Finanzas')).toBe('/admin/m7?preset=custom&from=2026-10-01&to=2026-10-31'));
  });

  it('un atajo viejo abierto directo (?preset=7d) se convierte en sus fechas y así viaja', async () => {
    renderWithProviders(
      <>
        <AdminSidebar />
        <SalesScreen initial={parseDashState({ preset: '7d' }).state} notice={null} />
      </>,
      'es',
    );
    const p = periodFor('7d');
    await waitFor(() => expect(menuHref('Finanzas')).toBe(`/admin/m7?preset=custom&from=${p.from}&to=${p.to}`));
  });

  it('sin periodo en la URL no se inventa uno en la URL', async () => {
    window.history.replaceState({}, '', '/admin/m9');
    renderWithProviders(<SalesScreen initial={DEFAULT_STATE} notice={null} />, 'es');
    await screen.findByTestId('kpis');
    expect(window.location.search).toBe('');
  });
});

describe('«hasta» futuro por URL (m-15)', () => {
  it('?preset=custom con un «hasta» posterior a hoy cae al defecto, como prohíbe el selector', () => {
    expect(parsePeriod({ preset: 'custom', from: '2026-11-01', to: '2027-06-01' }, '2026-11-22').preset).toBe('month');
  });
});

