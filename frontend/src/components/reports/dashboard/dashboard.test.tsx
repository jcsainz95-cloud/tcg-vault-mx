import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState, type ReactNode } from 'react';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api/reports-dashboard';
import * as legacyApi from '@/lib/api';
import { mockFinance, mockMonths } from '@/lib/api/reports-dashboard-mock';
import { dashSearch, DEFAULT_STATE, parseDashState } from '@/lib/reports/dashboard/state';
import { titleArgs } from '@/lib/reports/dashboard/titles';
import { SummaryScreen } from './screens/Summary';
import { FinanceScreen } from './screens/Finance';
import { SalesScreen } from './screens/Sales';
import { PurchasesScreen } from './screens/Purchases';
import { InventoryScreen } from './screens/Inventory';

/** §REPORTES-TABLERO — TB-10, TB-11, TB-12 y TB-25 a escala de jsdom (los cinco anchos van en la e2e). */
const role = vi.hoisted(() => ({ isSuperAdmin: true }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: role.isSuperAdmin ? 'super_admin' : 'vault_operator', setRole: () => {}, isSuperAdmin: role.isSuperAdmin, canSwitchRole: false }),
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
  usePickingSummary: () => ({ isLoading: false, isError: false, refetch: () => {}, data: { ship: 4, vault: 2, toReplace: 3, toReplaceOverdue: 1, stuckRefunds: 0, oldestRequestedAt: null, oldestOpenCaseAt: null, manualRefundsPending: null } }),
}));

// Las pantallas pintan decenas de gráficas en jsdom: con la suite en paralelo los 5 s por defecto no bastan.
vi.setConfig({ testTimeout: 20_000 });

const TODAY = '2026-12-20';
const state = (sp: Record<string, string> = {}) => parseDashState(sp, TODAY).state;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-20T18:00:00Z'));
  role.isSuperAdmin = true;
  window.history.replaceState({}, '', '/admin/reportes');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const ready = () => screen.findByTestId('kpis', {}, { timeout: 12_000 });

describe('TB-11 · la URL reproduce la pantalla', () => {
  const LEGACY = ['today', '7d', '30d', 'month', 'last-month', 'quarter', 'year', 'custom', 'all'];

  it.each(LEGACY)('el enlace de siempre ?preset=%s abre y reescribirlo es estable', (preset) => {
    const sp: Record<string, string> = preset === 'custom' ? { preset, from: '2026-11-03', to: '2026-11-20' } : { preset };
    const { state: s, notice } = parseDashState(sp, TODAY);
    expect(notice).toBeNull();
    expect(s.mode).toBe(preset === 'all' ? 'all' : 'range');
    expect(s.compare).toBe(preset === 'year' ? 'year' : 'prev');
    const again = parseDashState(Object.fromEntries(new URLSearchParams(dashSearch(s))), TODAY).state;
    expect(again).toEqual(s);
  });

  it('cada filtro viaja en la URL y vuelve igual', () => {
    const s = { ...DEFAULT_STATE, mode: 'range' as const, from: '2026-08-01', to: '2026-10-31', groupBy: 'week' as const, compare: 'year' as const, line: 'sealed' as const, setId: 's1', metric: 'grossProfit', origin: 'google' as const };
    expect(parseDashState(Object.fromEntries(new URLSearchParams(dashSearch(s))), TODAY).state).toEqual(s);
  });

  it('tocar un mes cambia la URL y vuelve a pedir el tablero con ese mes y los mismos filtros', async () => {
    const spy = vi.spyOn(api, 'getFinanceDashboard');
    renderWithProviders(<FinanceScreen initial={state({ line: 'sealed' })} notice={null} />, 'es');
    await ready();
    const strip = screen.getByTestId('strip');
    fireEvent.click(strip.querySelector('[data-month="2026-09"]')!, { detail: 0 });
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ from: '2026-09-01', to: '2026-09-30', line: 'sealed' })));
    expect(window.location.search).toContain('from=2026-09-01');
    expect(window.location.search).toContain('to=2026-09-30');
    expect(window.location.search).toContain('line=sealed');
    expect(screen.getByTestId('period-label')).toHaveTextContent(/sep/i);
  });

  it('tocar una línea filtra todo lo filtrable y se quita desde su etiqueta', async () => {
    const spy = vi.spyOn(api, 'getFinanceDashboard');
    renderWithProviders(<SummaryScreen initial={state()} notice={null} />, 'es');
    await ready();
    const row = await screen.findByTestId('multiple-sealed');
    fireEvent.click(row);
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ line: 'sealed' })));
    expect(window.location.search).toContain('line=sealed');
    fireEvent.click(within(await screen.findByTestId('chips')).getByRole('button'));
    await waitFor(() => expect(window.location.search).not.toContain('line='));
  });
});

describe('TB-11 · un enlace a la misma pantalla', () => {
  it('con otro periodo en la URL, la pantalla lo toma sin volver a montarse', async () => {
    const spy = vi.spyOn(api, 'getFinanceDashboard');
    const Host = () => {
      const [s, set] = useState(state());
      return (
        <>
          <button onClick={() => set(state({ preset: 'today' }))}>hoy</button>
          <SalesScreen initial={s} notice={null} />
        </>
      );
    };
    renderWithProviders(<Host />, 'es');
    await ready();
    fireEvent.click(screen.getByText('hoy'));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ from: TODAY, to: TODAY })));
  });
});

describe('TB-10 · la pantalla escribe lo que manda el servidor, sin recalcular nada', () => {
  it('variaciones y título salen tal cual aunque no cuadren con las cifras', async () => {
    const real = mockFinance({ from: '2026-07-01', to: TODAY });
    vi.spyOn(api, 'getFinanceDashboard').mockResolvedValue({
      ...real,
      figures: {
        ...real.figures,
        netSalesCents: { cents: 111_00, previousCents: 100_00, deltaCents: 999, deltaBps: 7770 },
        marginBps: { value: 4321, previous: 100, diffBps: 50 },
      },
      titles: { ...real.titles, lead: { ruleId: 'lead.less', vars: { cents: 111_00, orders: 7, deltaCents: 1, deltaBps: 3300, compare: 'prev', partial: 'no' } } },
    });
    renderWithProviders(<SummaryScreen initial={state()} notice={null} />, 'es');
    await ready();
    expect(screen.getByTestId('kpi-netSales')).toHaveTextContent('$111');
    expect(screen.getByTestId('kpi-netSales')).toHaveTextContent('77.7%');
    expect(screen.getByTestId('kpi-marginBps')).toHaveTextContent('43.2%');
    // Sube 11 % según las cifras, pero el servidor dice «menos»: manda el servidor.
    expect(screen.getByTestId('lead')).toHaveTextContent('33% menos');
  });

  it('el % de cada fila es el del servidor, no el que saldría de las cifras', async () => {
    const real = mockFinance({ from: '2026-07-01', to: TODAY });
    vi.spyOn(api, 'getFinanceDashboard').mockResolvedValue({ ...real, byLine: real.byLine.map((b) => ({ ...b, changeBps: 7770 })) });
    renderWithProviders(<SummaryScreen initial={state()} notice={null} />, 'es');
    await ready();
    const row = await screen.findByTestId('multiple-sealed');
    expect(row).toHaveTextContent('+77.7%');
    expect(row).not.toHaveTextContent('antes');
    // El «antes» queda en la tabla de la tarjeta.
    expect(within(screen.getByTestId('card-lines')).getByRole('columnheader', { name: 'Antes', hidden: true })).toBeInTheDocument();
  });

  it('Ventas: el detalle plegado usa la agrupación de la pantalla', async () => {
    const sales = vi.spyOn(legacyApi, 'getSalesReport');
    renderWithProviders(<SalesScreen initial={state({ preset: 'custom', from: '2026-07-01', to: '2026-10-31', groupBy: 'month' })} notice={null} />, 'es');
    await ready();
    const fold = (await screen.findByTestId('fold-legacy')) as HTMLDetailsElement;
    fold.open = true;
    fireEvent(fold, new Event('toggle'));
    await waitFor(() => expect(sales).toHaveBeenCalledWith(expect.objectContaining({ groupBy: 'month' })));
  });

  const walk = (d: string, out: string[] = []): string[] => {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p, out);
      else if (/\.tsx?$/.test(e) && !/\.test\./.test(e)) out.push(p);
    }
    return out;
  };

  it('ninguna pantalla opera con importes ni elige reglas de título', () => {
    for (const f of walk(join(process.cwd(), 'src/components/reports/dashboard/screens'))) {
      const code = readFileSync(f, 'utf8');
      expect(code, f).not.toMatch(/Cents!?\s*[*/]\s*[\w(]/);
      expect(code, f).not.toMatch(/\.reduce\([^)]*Cents/);
      expect(code, f).not.toMatch(/ruleId\s*[:=][^=]/);
    }
  });

  it('los tipos del front son copia exacta de los del servidor', () => {
    const back = join(process.cwd(), '../backend/src/modules/admin/reports-dashboard/dashboard.types.ts');
    expect(readFileSync(join(process.cwd(), 'src/types/reports-dashboard.ts'), 'utf8')).toBe(readFileSync(back, 'utf8'));
  });

  it('operador: Resumen e Inventario sin un solo importe y sin pedir finanzas', async () => {
    role.isSuperAdmin = false;
    window.localStorage.setItem('tcg.role', 'vault_operator');
    try {
      const fin = vi.spyOn(api, 'getFinanceDashboard');
      const first = renderWithProviders(<SummaryScreen initial={state()} notice={null} />, 'es');
      await screen.findByTestId('today-queues');
      expect(first.container.textContent).not.toMatch(/\$/);
      expect(fin).not.toHaveBeenCalled();
      first.unmount();
      const second = renderWithProviders(<InventoryScreen initial={state()} notice={null} />, 'es');
      await ready();
      expect(second.container.textContent).not.toMatch(/\$\d/);
    } finally {
      window.localStorage.removeItem('tcg.role');
    }
  });
});

describe('TB-12 · lo de siempre sigue debajo, plegado', () => {
  async function openFold() {
    const fold = (await screen.findByTestId('fold-legacy')) as HTMLDetailsElement;
    expect(fold).not.toHaveAttribute('open');
    fold.open = true;
    fireEvent(fold, new Event('toggle'));
    return fold;
  }

  it('Finanzas: estado completo y CSV con el periodo de la pantalla', async () => {
    const csv = vi.spyOn(legacyApi, 'exportFinanceCsv').mockResolvedValue('a;b');
    renderWithProviders(<FinanceScreen initial={state({ preset: 'custom', from: '2026-10-01', to: '2026-10-31' })} notice={null} />, 'es');
    await ready();
    const fold = await openFold();
    expect(await within(fold).findByTestId('pnl-lines-table')).toBeInTheDocument();
    fireEvent.click(within(fold).getAllByRole('button', { name: /CSV/ })[0]);
    await waitFor(() => expect(csv).toHaveBeenCalledWith(expect.objectContaining({ from: '2026-10-01', to: '2026-10-31' })));
  });

  it('Ventas: el detalle de siempre y su CSV con el periodo de la pantalla', async () => {
    const csv = vi.spyOn(legacyApi, 'exportSalesCsv').mockResolvedValue('a;b' as never);
    renderWithProviders(<SalesScreen initial={state({ preset: 'custom', from: '2026-10-01', to: '2026-10-31' })} notice={null} />, 'es');
    await ready();
    const fold = await openFold();
    const button = await within(fold).findByRole('button', { name: /CSV/ });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(csv).toHaveBeenCalledWith(expect.objectContaining({ from: '2026-10-01', to: '2026-10-31' })));
  });

  it('Compras: ganancia de lo comprado y guías', async () => {
    renderWithProviders(<PurchasesScreen initial={state()} notice={null} />, 'es');
    await ready();
    const fold = await openFold();
    expect(await within(fold).findByTestId('q-profit')).toBeInTheDocument();
  });

  it('Inventario: «Qué reponer»', async () => {
    renderWithProviders(<InventoryScreen initial={state()} notice={null} />, 'es');
    await ready();
    const fold = await openFold();
    expect(await within(fold).findByRole('region', { name: 'Qué reponer' })).toBeInTheDocument();
  });

  it('con filtro de línea, el bloque avisa que muestra toda la tienda', async () => {
    renderWithProviders(<FinanceScreen initial={state({ line: 'sealed' })} notice={null} />, 'es');
    await ready();
    expect(within(screen.getByTestId('fold-legacy')).getByTestId('whole-store')).toBeInTheDocument();
  });
});

describe('TB-25 · exportar otro periodo no mueve la pantalla', () => {
  async function openSheet() {
    fireEvent.click(await screen.findByTestId('export-button'));
    return screen.findByTestId('export-sheet');
  }

  it('«mes pasado» exporta ese mes; periodo y URL de la pantalla quedan igual', async () => {
    const out = vi.spyOn(api, 'exportDashboardXlsx').mockResolvedValue({ blob: new Blob(['x']), filename: 'r.xlsx' });
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderWithProviders(<FinanceScreen initial={state({ line: 'sealed' })} notice={null} />, 'es');
    await ready();
    const label = screen.getByTestId('period-label').textContent;
    const search = window.location.search;
    const sheet = await openSheet();
    fireEvent.change(within(sheet).getByTestId('export-period'), { target: { value: 'lastMonth' } });
    fireEvent.click(within(sheet).getByTestId('export-run'));
    await waitFor(() => expect(out).toHaveBeenCalledTimes(1));
    expect(out).toHaveBeenCalledWith(expect.objectContaining({ report: 'finance', from: '2026-11-01', to: '2026-11-30', line: 'sealed', locale: 'es' }));
    expect(screen.getByTestId('period-label').textContent).toBe(label);
    expect(window.location.search).toBe(search);

    fireEvent.click(within(sheet).getByRole('checkbox'));
    fireEvent.click(within(sheet).getByTestId('export-run'));
    await waitFor(() => expect(out).toHaveBeenCalledTimes(2));
    expect(out.mock.calls[1][0]).not.toHaveProperty('line');
    expect(out.mock.calls[1][0]).not.toHaveProperty('setId');
  });

  it('el operador no puede pedir «todo» y el fallo se dice', async () => {
    role.isSuperAdmin = false;
    window.localStorage.setItem('tcg.role', 'vault_operator');
    try {
      vi.spyOn(api, 'exportDashboardXlsx').mockRejectedValue(new Error('x'));
      renderWithProviders(<InventoryScreen initial={state()} notice={null} />, 'es');
      await ready();
      const sheet = await openSheet();
      expect(within(sheet).getAllByRole('radio')).toHaveLength(1);
      fireEvent.click(within(sheet).getByTestId('export-run'));
      expect(await within(sheet).findByRole('alert')).toBeInTheDocument();
    } finally {
      window.localStorage.removeItem('tcg.role');
    }
  });
});

describe('vacío y tienda joven', () => {
  it.each([
    ['empty', 'Todavía no hay ventas en este periodo.'],
    ['young', /./],
  ])('%s: no revienta y la tira solo muestra lo que hay', async (scenario, lead) => {
    window.localStorage.setItem('tcg.mock.dashboard', scenario);
    try {
      expect(mockMonths().months.length).toBeLessThanOrEqual(3);
      const { container } = renderWithProviders(<SummaryScreen initial={state()} notice={null} />, 'es');
      await waitFor(() => expect(screen.getByTestId('lead')).toHaveTextContent(lead), { timeout: 12_000 });
      expect(container.textContent).not.toMatch(/NaN|Infinity|undefined/);
    } finally {
      window.localStorage.removeItem('tcg.mock.dashboard');
    }
  });
});

describe('hallazgos de qa', () => {
  const young = async (run: () => Promise<void>) => {
    window.localStorage.setItem('tcg.mock.dashboard', 'young');
    try {
      await run();
    } finally {
      window.localStorage.removeItem('tcg.mock.dashboard');
    }
  };
  const openExport = async () => {
    fireEvent.click(screen.getByTestId('export-button'));
    return screen.findByTestId('export-sheet');
  };

  it.each([{ preset: 'zzz' }, { preset: 'custom', from: '2027-03-01', to: '2027-03-31' }])('QA-TB-3 · %o avisa «Este mes» y es el mes que enseña', (sp) => {
    const { state: s, notice } = parseDashState(sp as Record<string, string>, TODAY);
    expect(notice).not.toBeNull();
    expect(s).toMatchObject({ mode: 'range', from: '2026-12-01', to: TODAY });
  });

  it('QA-TB-4 · tienda joven: «Año pasado» desactivado en filtros y archivo, aun con compare=year en el enlace', async () => {
    await young(async () => {
      const spy = vi.spyOn(api, 'getFinanceDashboard');
      renderWithProviders(<SummaryScreen initial={state({ compare: 'year' })} notice={null} />, 'es');
      await ready();
      const options = screen.getAllByRole('option', { name: /^Año pasado: desde [a-z]{3} 2027$/ }) as HTMLOptionElement[];
      expect(options.every((o) => o.disabled && !o.selected)).toBe(true);
      expect(spy.mock.calls.every(([q]) => q.compare !== 'year')).toBe(true);
      expect(window.location.search).not.toContain('compare=year');
      const sheet = await openExport();
      expect(within(sheet).getByRole('option', { name: /^Año pasado: desde [a-z]{3} 2027$/ })).toBeDisabled();
    });
  });

  it('429 EXPORT_IN_PROGRESS: lo dice, espera lo que pide el servidor y deja reintentar', async () => {
    window.localStorage.setItem('tcg.mock.dashboard', 'exportbusy');
    try {
      renderWithProviders(<SummaryScreen initial={state()} notice={null} />, 'es');
      await ready();
      const sheet = await openExport();
      fireEvent.click(within(sheet).getByTestId('export-run'));
      expect(await within(sheet).findByRole('alert')).toHaveTextContent('Se está generando otro archivo, intenta en unos segundos');
      expect(within(sheet).getByTestId('export-run')).toBeDisabled();
      expect(within(sheet).getByTestId('export-run')).toHaveTextContent('Reintentar en 3 s');
      await waitFor(() => expect(within(sheet).getByTestId('export-run')).toBeEnabled(), { timeout: 6_000 });
      expect(within(sheet).getByTestId('export-run')).toHaveTextContent('Reintentar');
    } finally {
      window.localStorage.removeItem('tcg.mock.dashboard');
    }
  });

  it('QA-TB-5 · el detalle plegado de Ventas no trae comparación propia', async () => {
    renderWithProviders(<SalesScreen initial={state({ preset: 'custom', from: '2026-07-01', to: '2026-10-31' })} notice={null} />, 'es');
    await ready();
    const fold = (await screen.findByTestId('fold-legacy')) as HTMLDetailsElement;
    fold.open = true;
    fireEvent(fold, new Event('toggle'));
    await within(fold).findByTestId('sales-period-label', {}, { timeout: 12_000 });
    await within(fold).findByTestId('sales-card-orders', {}, { timeout: 12_000 });
    expect(within(fold).queryByTestId('sales-compare')).toBeNull();
    expect(fold.querySelector('[data-testid^="sales-delta-"]')).toBeNull();
  });

  it('ganancia si se vende: dice cuántas piezas quedaron fuera por no tener precio (dueño y operador)', async () => {
    const first = renderWithProviders(<InventoryScreen initial={state()} notice={null} />, 'es');
    await ready();
    expect(screen.getByTestId('kpi-potential')).toHaveTextContent('37 piezas sin precio, fuera del cálculo');
    first.unmount();
    role.isSuperAdmin = false;
    window.localStorage.setItem('tcg.role', 'vault_operator');
    try {
      renderWithProviders(<InventoryScreen initial={state()} notice={null} />, 'es');
      expect(await screen.findByTestId('pending-price', {}, { timeout: 12_000 })).toHaveTextContent('37 piezas sin precio de venta.');
      expect(screen.queryByTestId('kpi-potential')).toBeNull();
    } finally {
      window.localStorage.removeItem('tcg.role');
    }
  });

  it('QA-TB-9 · un mes recortado por el periodo se dice desde qué día, no «el mes»', () => {
    const title = { ruleId: 'chart.onlyClosed' as const, vars: { metric: 'netSales', grain: 'month' as const, unit: 'cents' as const, from: '2026-12-27', to: '2026-12-31', value: 100 } };
    const ctx = { locale: 'es' as const, metric: (m: string) => m, line: (k: string) => k };
    expect(titleArgs(title, ctx)).toMatchObject({ partial: 'yes', fromDay: 27 });
    expect(titleArgs({ ...title, vars: { ...title.vars, from: '2026-12-01' } }, ctx)).toMatchObject({ partial: 'no' });
  });

  it('tienda joven: ninguna pantalla enseña claves sin traducir ni la columna «Cambio» vacía', async () => {
    await young(async () => {
      const { container } = renderWithProviders(<FinanceScreen initial={state()} notice={null} />, 'es');
      await ready();
      await screen.findByTestId('card-statement', {}, { timeout: 12_000 });
      expect(container.textContent).not.toMatch(/admin\.dash/);
      expect(screen.getByTestId('card-statement')).not.toHaveTextContent('Cambio');
    });
  });

  it('tienda joven: se marca un solo atajo, «Todo» o el que tocó la persona', async () => {
    await young(async () => {
      renderWithProviders(<SummaryScreen initial={state()} notice={null} />, 'es');
      await ready();
      const pressed = () => ['1', '3', '6', '12', 'all'].filter((k) => screen.getByTestId(`preset-${k}`).getAttribute('aria-pressed') === 'true');
      expect(pressed()).toEqual(['all']);
      fireEvent.click(screen.getByTestId('preset-12'));
      expect(pressed()).toEqual(['12']);
    });
  });
});
