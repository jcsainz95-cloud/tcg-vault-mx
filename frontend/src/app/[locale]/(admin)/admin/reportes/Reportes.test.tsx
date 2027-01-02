import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { DEFAULT_STATE } from '@/lib/reports/dashboard/state';
import { OperationsScreen } from '@/components/reports/dashboard/screens/Operations';
import { SummaryScreen } from '@/components/reports/dashboard/screens/Summary';
import { mockPutReportSettings, mockSettingsReset } from '@/lib/mock/reports-a';
import PurchasesPage from './compras/page';
import OpsPage from './operacion/page';
import * as api from '@/lib/api';
import { StockView } from './StockView';


const roleState = vi.hoisted(() => ({ isSuperAdmin: true }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: roleState.isSuperAdmin ? 'super_admin' : 'vault_operator', setRole: () => {}, isSuperAdmin: roleState.isSuperAdmin, canSwitchRole: false }),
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
  usePickingSummary: () => ({
    isLoading: false,
    isError: false,
    refetch: () => {},
    data: { ship: 4, vault: 2, toReplace: 3, toReplaceOverdue: 1, stuckRefunds: 0, oldestRequestedAt: null, oldestOpenCaseAt: null, manualRefundsPending: null },
  }),
}));

beforeEach(() => {
  roleState.isSuperAdmin = true;
  mockSettingsReset();
  window.history.replaceState({}, '', '/admin/reportes');
});

vi.setConfig({ testTimeout: 20_000 });

const summary = <SummaryScreen initial={DEFAULT_STATE} notice={null} />;
const ops = <OperationsScreen initial={DEFAULT_STATE} notice={null} />;

async function openExtras() {
  const fold = (await screen.findByTestId('fold-legacy')) as HTMLDetailsElement;
  fold.open = true;
  fireEvent(fold, new Event('toggle'));
  return fold;
}

describe('§REPORTES-TABLERO · Resumen: lo que se conserva', () => {
  it('colecciones, metas (ancla `metas`) y «a la fecha», plegado y con el periodo de la pantalla', async () => {
    const spy = vi.spyOn(api, 'getLaunchMetrics');
    renderWithProviders(summary, 'es');
    await screen.findByTestId('kpis', {}, { timeout: 12_000 });
    expect(spy).not.toHaveBeenCalled(); // se pide al abrir
    const fold = await openExtras();
    const metas = await within(fold).findByTestId('q-metas');
    expect(metas).toHaveAttribute('id', 'metas');
    for (const l of ['Usuarios activos', 'Ventas liquidadas', 'Compras a vendedores pagadas', 'Retiros sin disputa']) {
      expect(await within(metas).findByText(l)).toBeInTheDocument();
    }
    expect(within(fold).getByTestId('q-topSets')).toBeInTheDocument();
    await waitFor(() => expect(spy).toHaveBeenCalled());
    vi.restoreAllMocks();
  });

  it('`juntaSections` ordena y oculta', async () => {
    mockPutReportSettings({ juntaSections: ['queues', 'goals'] });
    renderWithProviders(summary, 'es');
    await screen.findByTestId('kpis', {}, { timeout: 12_000 });
    await waitFor(() => expect(screen.queryByTestId('card-trend')).toBeNull());
    expect(screen.getByTestId('today-queues')).toBeInTheDocument();
    const fold = await openExtras();
    expect(await within(fold).findByTestId('q-metas')).toBeInTheDocument();
    expect(within(fold).queryByTestId('q-topSets')).toBeNull();
  });
});

describe('§REPORTES-CEO F1 · Inventario (Qué reponer) y roles', () => {
  it('súper-admin: la sección «Qué reponer»', async () => {
    renderWithProviders(<StockView />, 'es');
    expect(await screen.findByRole('region', { name: 'Qué reponer' })).toBeInTheDocument();
  });

  it('operador: solo unidades; no pide dinero ni la lista de compra (CR-4)', async () => {
    roleState.isSuperAdmin = false;
    const inv = vi.spyOn(api, 'getInventoryValue');
    const demand = vi.spyOn(api, 'getWishlistDemand');
    window.localStorage.setItem('tcg.role', 'vault_operator');
    const { container } = renderWithProviders(<StockView />, 'es');
    expect(await screen.findByTestId('stock-operator')).toBeInTheDocument();
    window.localStorage.removeItem('tcg.role');
    expect(container.textContent).not.toMatch(/MX\$/);
    expect(inv).not.toHaveBeenCalled();
    expect(demand).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe('§REPORTES-TABLERO · Operación y candados de página', () => {
  it('Operación para el operador: sin un solo importe y sin consultar ventas', async () => {
    roleState.isSuperAdmin = false;
    window.localStorage.setItem('tcg.role', 'vault_operator');
    try {
      const sales = vi.spyOn(api, 'getSalesReport');
      const { container } = renderWithProviders(ops, 'es');
      await screen.findByTestId('kpis', {}, { timeout: 12_000 });
      expect(container.textContent).not.toMatch(/\$\d/);
      expect(sales).not.toHaveBeenCalled();
    } finally {
      window.localStorage.removeItem('tcg.role');
      vi.restoreAllMocks();
    }
  });

  it('Compras a vendedores (página): candado de súper-admin', async () => {
    roleState.isSuperAdmin = false;
    const pnl = vi.spyOn(api, 'getPnlReport');
    renderWithProviders(await PurchasesPage({ searchParams: Promise.resolve({}) }), 'es');
    expect(await screen.findByText('Acceso restringido')).toBeInTheDocument();
    expect(pnl).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('Operación (página): abierta al operador', async () => {
    roleState.isSuperAdmin = false;
    renderWithProviders(await OpsPage({ searchParams: Promise.resolve({}) }), 'es');
    expect(await screen.findByTestId('kpis')).toBeInTheDocument();
    expect(screen.queryByText('Acceso restringido')).toBeNull();
  });
});
