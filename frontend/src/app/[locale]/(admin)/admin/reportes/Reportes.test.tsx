import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { periodFor } from '@/lib/reports/period';
import { BoardView } from './BoardView';
import PurchasesPage from './compras/page';
import OpsPage from './operacion/page';
import * as api from '@/lib/api';
import { mockPnlReport } from '@/lib/mock/pnl-lines';
import { StockView } from './StockView';

import { OpsView } from './OpsView';
import { PurchasesView } from './PurchasesView';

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

const period = periodFor('month', '2026-11-22');
beforeEach(() => {
  roleState.isSuperAdmin = true;
});

describe('§REPORTES-A · Junta de dirección', () => {
  it('titular, cuatro cifras y las secciones-pregunta en el orden de los ajustes, con su enlace y el periodo en la URL', async () => {
    renderWithProviders(<BoardView initialPeriod={period} />, 'es');
    expect(screen.getByRole('heading', { level: 1, name: 'Junta de dirección' })).toBeInTheDocument();
    expect(await screen.findByTestId('report-headline')).toBeInTheDocument();
    for (const id of ['netSales', 'grossProfit', 'margin', 'result']) expect(await screen.findByTestId(`figure-${id}`)).toBeInTheDocument();
    const secs = await screen.findByTestId('junta-sections');
    await within(secs).findByTestId('q-trend');
    expect(Array.from(secs.querySelectorAll(':scope > section')).map((e) => e.getAttribute('data-testid'))).toEqual(['q-trend', 'q-byLine', 'q-topSets', 'q-metas', 'q-to-date', 'q-queues']);
    expect(within(screen.getByTestId('q-trend')).getByRole('link', { name: /Ver Ventas/ })).toHaveAttribute('href', '/admin/m9?preset=month');
    expect(within(screen.getByTestId('q-byLine')).getByRole('link', { name: /Ver Finanzas/ })).toHaveAttribute('href', '/admin/m7');
    expect(within(screen.getByTestId('q-queues')).getByRole('link', { name: /Ver Operación/ })).toHaveAttribute('href', '/admin/reportes/operacion');
  });

  it('cada gráfica se anuncia con aria-label y trae su tabla plegada en «Ver tabla»', async () => {
    renderWithProviders(<BoardView initialPeriod={period} />, 'es');
    const trend = await screen.findByTestId('q-trend');
    await within(trend).findByTestId('chart-line');
    expect(within(trend).getByRole('img')).toHaveAttribute('aria-label', expect.stringMatching(/Ventas netas acumuladas/));
    const fold = within(trend).getByTestId('fold-trend');
    expect(fold.tagName).toBe('DETAILS');
    expect(fold).not.toHaveAttribute('open');
  });

  it('no pinta cifras que aún no existen (caja, dinero comprometido, metas inventadas)', async () => {
    const { container } = renderWithProviders(<BoardView initialPeriod={period} />, 'es');
    await screen.findByTestId('figure-netSales');
    for (const nope of ['Caja disponible', 'Dinero comprometido', 'próximamente', 'EBITDA', 'buylist']) {
      expect(container.textContent?.toLowerCase()).not.toContain(nope.toLowerCase());
    }
  });

  it('sin base de comparación la variación es «—», nunca 0 %', async () => {
    const r = mockPnlReport({ from: period.from, to: period.to, kind: 'month' });
    vi.spyOn(api, 'getPnlReport').mockResolvedValue({ ...r, comparison: { ...r.comparison!, basis: 'none', total: { ...r.comparison!.total, netSalesCents: { cents: 1, previousCents: 0, deltaCents: 1, deltaBps: null } } } });
    renderWithProviders(<BoardView initialPeriod={period} />, 'es');
    const d = await screen.findByTestId('figure-netSales-delta');
    expect(d).toHaveTextContent('—');
    expect(d).not.toHaveTextContent('0.0 %');
    vi.restoreAllMocks();
  });

  it('operador: sin titular, sin cifras de dinero y sin pedir P&L, ventas ni titular', async () => {
    roleState.isSuperAdmin = false;
    const pnl = vi.spyOn(api, 'getPnlReport');
    const sales = vi.spyOn(api, 'getSalesReport');
    const head = vi.spyOn(api, 'getReportHeadline');
    const { container } = renderWithProviders(<BoardView initialPeriod={period} />, 'es');
    await screen.findByTestId('q-queues');
    expect(screen.queryByTestId('report-headline')).toBeNull();
    expect(screen.queryByTestId('figure-netSales')).toBeNull();
    expect(screen.queryByTestId('q-trend')).toBeNull();
    expect(container.textContent).not.toMatch(/MX\$/);
    expect(pnl).not.toHaveBeenCalled();
    expect(sales).not.toHaveBeenCalled();
    expect(head).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe('§REPORTES-CEO F1 · Inventario (Qué reponer) y roles', () => {
  it('súper-admin: valor de inventario y la sección «Qué reponer»', async () => {
    renderWithProviders(<StockView />, 'es');
    expect(await screen.findByTestId('figure-atReference')).toHaveTextContent('Inventario (a referencia)');
    expect(await screen.findByTestId('figure-potential')).toBeInTheDocument(); // del servidor: referencia − costo
    expect(screen.getByRole('region', { name: 'Qué reponer' })).toBeInTheDocument();
  });

  it('operador: solo unidades; no pide dinero ni la lista de compra (CR-4)', async () => {
    roleState.isSuperAdmin = false;
    const api = await import('@/lib/api');
    const inv = vi.spyOn(api, 'getInventoryValue');
    const demand = vi.spyOn(api, 'getWishlistDemand');
    window.localStorage.setItem('tcg.role', 'vault_operator');
    const { container } = renderWithProviders(<StockView />, 'es');
    expect(await screen.findByTestId('stock-operator')).toBeInTheDocument();
    await screen.findByTestId('headline-main');
    window.localStorage.removeItem('tcg.role');
    expect(container.textContent).not.toMatch(/MX\$/);
    expect(inv).not.toHaveBeenCalled();
    expect(demand).not.toHaveBeenCalled();
    inv.mockRestore();
    demand.mockRestore();
  });
});

describe('§REPORTES-CEO F1 · Operación y Compras a vendedores', () => {
  it('Operación para el operador: colas en unidades y ninguna consulta de ventas', async () => {
    roleState.isSuperAdmin = false;
    const api = await import('@/lib/api');
    const sales = vi.spyOn(api, 'getSalesReport');
    const { container } = renderWithProviders(<OpsView initialPeriod={period} />, 'es');
    expect(await screen.findByText('Envíos por preparar')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/MX\$/);
    expect(sales).not.toHaveBeenCalled();
    sales.mockRestore();
  });

  it('Compras a vendedores: pagado, tarifa descontada y guías', async () => {
    renderWithProviders(<PurchasesView initialPeriod={period} />, 'es');
    expect(await screen.findByTestId('figure-fee')).toHaveTextContent('Tarifa retenida');
    expect(screen.getByTestId('figure-guideMargin')).toHaveTextContent('Resultado de guías');
    expect(await screen.findByTestId('q-profit')).toBeInTheDocument();
  });
});

describe('§REPORTES-CEO CR-2b · metas de lanzamiento en la Junta, con el periodo de la Junta', () => {
  it('sección «Metas» con las cuatro cifras y su avance contra la meta (raya en la barra)', async () => {
    const spy = vi.spyOn(api, 'getLaunchMetrics');
    renderWithProviders(<BoardView initialPeriod={period} />, 'es');
    const sec = await screen.findByTestId('q-metas');
    expect(sec).toHaveAttribute('id', 'metas'); // ancla de `?tab=actividad`
    for (const l of ['Usuarios activos', 'Ventas liquidadas', 'Compras a vendedores pagadas', 'Retiros sin disputa']) {
      expect(await within(sec).findByText(l)).toBeInTheDocument();
    }
    expect(await within(sec).findByText('42 / 100')).toBeInTheDocument();
    expect(within(sec).getAllByTestId('goal-bar')[0]).toHaveTextContent('42.0 %');
    // Mismo periodo que el resto de la Junta (días de México).
    expect(spy).toHaveBeenCalledWith({ from: '2026-11-01', to: '2026-11-22' });
    spy.mockRestore();
  });
});

describe('§REPORTES-CEO I-3 · un solo selector, «Hora de México» y fechas siempre visibles', () => {
  it('la Junta muestra el selector único con los atajos del contrato y «Todo» desactivado (máx. 366 días)', async () => {
    renderWithProviders(<BoardView initialPeriod={period} />, 'es');
    const group = screen.getByRole('group', { name: 'Periodo' });
    for (const l of ['Hoy', '7 días', '30 días', 'Este mes', 'Mes pasado', 'Este trimestre', 'Este año', 'Fechas…']) {
      expect(within(group).getByRole('button', { name: l })).toBeInTheDocument();
    }
    expect(within(group).getByRole('button', { name: /Todo/ })).toBeDisabled();
    expect(within(group).getByRole('button', { name: /Todo/ }).textContent).toContain('máx. 366 días');
    expect(screen.getByTestId('period-resolved').textContent).toBe('Hora de México · Del 1 nov al 22 nov 2026');
  });
});

describe('§REPORTES-CEO I-6 · mutaciones que antes sobrevivían', () => {
  it('la ganancia bruta de la Junta es `grossProfitCents` del servidor, tal cual (⛔ no se calcula en el cliente)', async () => {
    const r = mockPnlReport({ from: period.from, to: period.to, kind: 'month' });
    vi.spyOn(api, 'getPnlReport').mockResolvedValue({ ...r, total: { ...r.total, grossProfitCents: 123_456_789 } });
    renderWithProviders(<BoardView initialPeriod={period} />, 'es');
    expect(await screen.findByTestId('figure-grossProfit-value')).toHaveTextContent('MX$1,234,567.89');
    vi.restoreAllMocks();
  });

  it('Operación para el operador: sin sección de dinero y sin ninguna consulta de ventas (el periodo sirve a «entran vs salen», en conteos)', async () => {
    roleState.isSuperAdmin = false;
    const sales = vi.spyOn(api, 'getSalesReport');
    renderWithProviders(<OpsView initialPeriod={period} />, 'es');
    await screen.findByText('Envíos por preparar');
    expect(screen.queryByRole('heading', { name: 'Envíos y contracargos del periodo' })).toBeNull();
    expect(screen.queryByTestId('q-shipping')).toBeNull();
    expect(screen.queryByText(/Costo de guías/)).toBeNull();
    expect(sales).not.toHaveBeenCalled();
    sales.mockRestore();
  });

  it.each([
    ['Compras a vendedores', () => PurchasesPage({ searchParams: Promise.resolve({}) })],
  ])('%s: la página del servidor lleva el candado de súper-admin (operador ⇒ acceso restringido, cero consultas)', async (_n, make) => {
    roleState.isSuperAdmin = false;
    const pnl = vi.spyOn(api, 'getPnlReport');
    const sales = vi.spyOn(api, 'getSalesReport');
    renderWithProviders(await make(), 'es');
    expect(await screen.findByText('Acceso restringido')).toBeInTheDocument();
    expect(pnl).not.toHaveBeenCalled();
    expect(sales).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('Operación (página): abierta al operador, sin candado de súper-admin', async () => {
    roleState.isSuperAdmin = false;
    renderWithProviders(await OpsPage({ searchParams: Promise.resolve({}) }), 'es');
    expect(await screen.findByText('Envíos por preparar')).toBeInTheDocument();
    expect(screen.queryByText('Acceso restringido')).toBeNull();
  });
});
