import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { periodFor } from '@/lib/reports/period';
import { mockPutReportSettings, mockSettingsReset } from '@/lib/mock/reports-a';
import { mockFixedCostsReset } from '@/lib/mock/fixed-costs-store';
import { parseSalesUrl } from '../m9/salesParams';
import { M7View } from '../m7/M7View';
import { SalesTab } from '../m9/SalesTab';
import { StockView } from './StockView';

const roleState = vi.hoisted(() => ({ isSuperAdmin: true }));
vi.mock('@/lib/role', () => ({ useRole: () => ({ role: roleState.isSuperAdmin ? 'super_admin' : 'vault_operator', setRole: () => {}, isSuperAdmin: roleState.isSuperAdmin, canSwitchRole: false }) }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/admin/reportes',
  Link: ({ href, children, ...rest }: { href: unknown; children: ReactNode }) => <a href={typeof href === 'string' ? href : '#'} {...rest}>{children}</a>,
}));
vi.mock('@/hooks/usePickingSummary', () => ({
  usePickingSummary: () => ({ isLoading: false, isError: false, refetch: () => {}, data: { ship: 4, vault: 2, toReplace: 3, toReplaceOverdue: 1, stuckRefunds: 0, oldestRequestedAt: null, oldestOpenCaseAt: null, manualRefundsPending: null } }),
}));

const period = periodFor('month', '2026-11-22');
beforeEach(() => {
  roleState.isSuperAdmin = true;
  mockSettingsReset();
  mockFixedCostsReset();
});

/** RA-12 (a escala de jsdom): cada área trae titular, cifras, secciones-pregunta con UNA gráfica y la tabla en `<details>` cerrado. */
function expectSections(root: HTMLElement) {
  const secs = Array.from(root.querySelectorAll('section[data-testid^="q-"]'));
  expect(secs.length).toBeGreaterThan(0);
  for (const s of secs) {
    expect(s.querySelector('h2'), s.getAttribute('data-testid') ?? '').not.toBeNull();
    expect(s.querySelectorAll('[role="img"]').length, `${s.getAttribute('data-testid')}: una gráfica`).toBeLessThanOrEqual(1);
    const fold = s.querySelector('details');
    if (fold) expect(fold).not.toHaveAttribute('open');
  }
}

describe('Finanzas', () => {
  it('titular + 4 cifras + cascada + líneas; el resultado se rotula «antes de gastos fijos» sin captura', async () => {
    const { container } = renderWithProviders(<M7View initialPeriod={period} />, 'es');
    expect(await screen.findByTestId('report-headline')).toBeInTheDocument();
    expect(await screen.findByTestId('figure-result')).toHaveTextContent('Resultado antes de gastos fijos');
    await screen.findByTestId('q-cascade');
    await within(screen.getByTestId('q-cascade')).findByTestId('chart-waterfall');
    await screen.findByTestId('q-lines');
    expectSections(container);
    // la tabla de siempre sigue ahí, plegada
    expect(screen.getByTestId('pnl-lines-table').closest('details')).not.toHaveAttribute('open');
  });

  it('pestaña «Gastos fijos» (solo súper-admin)', async () => {
    renderWithProviders(<M7View initialPeriod={period} />, 'es');
    fireEvent.click(await screen.findByRole('tab', { name: 'Gastos fijos' }));
    expect(await screen.findByTestId('fixed-costs')).toBeInTheDocument();
    expect(screen.queryByTestId('report-headline')).toBeNull();
  });
});

describe('Ventas', () => {
  it('titular + 4 cifras + acumulado vs anterior + días + sets; las tablas de siempre plegadas', async () => {
    const { container } = renderWithProviders(<SalesTab initial={parseSalesUrl({ preset: '30d' })} />, 'es');
    expect(await screen.findByTestId('report-headline')).toBeInTheDocument();
    for (const id of ['netSales', 'orders', 'ticket', 'refunds']) expect(await screen.findByTestId(`figure-${id}`)).toBeInTheDocument();
    await screen.findByTestId('q-sales-weekday');
    expectSections(container);
    expect(screen.getByTestId('fold-sales-daily')).not.toHaveAttribute('open');
  });

  it('RA-11: rankingSize 3 ⇒ 3 sets en la gráfica y el resto queda en la tabla', async () => {
    mockPutReportSettings({ rankingSize: 3 });
    renderWithProviders(<SalesTab initial={parseSalesUrl({ preset: '30d' })} />, 'es');
    const sec = await screen.findByTestId('q-sales-sets');
    await within(sec).findByTestId('chart-hbars');
    await waitFor(() => expect(within(sec).getByTestId('chart-hbars').querySelectorAll('li')).toHaveLength(3));
    expect(within(sec).getByTestId('series-table').querySelectorAll('tbody tr').length).toBeGreaterThanOrEqual(3);
  });
});

describe('Inventario', () => {
  it('súper-admin: «Qué reponer» a rankingSize, plegable y sin romper las reglas de sección', async () => {
    mockPutReportSettings({ rankingSize: 3 });
    const { container } = renderWithProviders(<StockView />, 'es');
    const restock = await screen.findByTestId('q-restock');
    await waitFor(() => expect(within(restock).getByTestId('chart-hbars').querySelectorAll('li')).toHaveLength(3));
    expectSections(container);
  });
});
