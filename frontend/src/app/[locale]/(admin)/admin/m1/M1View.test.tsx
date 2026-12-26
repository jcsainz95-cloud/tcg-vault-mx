import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { M1View } from './M1View';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';

// Rol controlable por test (P-24: las tarjetas de valor son solo super_admin).
const roleState = vi.hoisted(() => ({ role: 'super_admin' }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({
    role: roleState.role,
    setRole: () => {},
    isSuperAdmin: roleState.role === 'super_admin',
    canSwitchRole: false,
  }),
}));

// Link de next-intl no resuelve bajo vitest; se stubea a <a href> (patrón AdminDashboard.test).
const nav = vi.hoisted(() => ({ search: '', replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(nav.search) }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  vi.restoreAllMocks();
  roleState.role = 'super_admin';
  nav.search = '';
  nav.replace.mockReset();
  window.history.replaceState(null, '', '/');
});

describe('M1View · Layout P-17 (pestañas + buscador por folio + tarjetas de valor)', () => {
  it('abre en Master Set por default, con pestañas Sellado y Gradeadas — SIN pestaña Piezas', async () => {
    renderWithProviders(<M1View />, 'es');

    const tabs = screen.getAllByRole('tab');
    // §PISO-COSTO F0b: la pestaña «Piezas sin costo» es solo de super_admin (el conteo, si hay, es la insignia).
    expect(tabs.map((t) => t.textContent)).toEqual(['Master Set', 'Sellado', 'Gradeadas', 'Piezas sin costo', 'Frenadas por costo']);
    expect(screen.getByRole('tab', { name: 'Master Set' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('tab', { name: 'Piezas' })).not.toBeInTheDocument();
    // El binder Master Set (índice de sets) es el contenido default.
    expect(await screen.findByLabelText('Buscar set')).toBeInTheDocument();
  });

  it('P-24: super_admin ve las 4 tarjetas de valor (a mercado + costo + N sin precio → M2)', async () => {
    renderWithProviders(<M1View />, 'es');

    expect(await screen.findByText('Valor total')).toBeInTheDocument();
    expect(screen.getByText('Sueltas')).toBeInTheDocument();
    // "Sellado"/"Gradeadas" aparecen también como pestañas → basta el total + sueltas + cifras.
    expect(screen.getByText('MX$84,300.00')).toBeInTheDocument(); // atReferenceCents total
    expect(screen.getByText('Costo: MX$59,010.00')).toBeInTheDocument();
    // Exclusión visible: la línea "sin precio" enlaza a la cola M2 (context=inventory).
    const pending = screen.getByRole('link', { name: '3 piezas sin precio' });
    expect(pending.getAttribute('href')).toContain('/admin/m2');
  });

  it('P-24: para vault_operator la fila de valor se OMITE por completo (sin candados)', async () => {
    roleState.role = 'vault_operator';
    renderWithProviders(<M1View />, 'es');

    await screen.findByLabelText('Buscar set');
    expect(screen.queryByText('Valor total')).not.toBeInTheDocument();
    // §PISO-COSTO F0b: «Piezas sin costo» es solo del dueño.
    expect(screen.queryByRole('tab', { name: /Piezas sin costo/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/sin precio/)).not.toBeInTheDocument();
  });

  it('la pestaña activa se refleja en la URL (?tab=) al cambiar a Sellado', async () => {
    renderWithProviders(<M1View />, 'es');
    fireEvent.click(screen.getByRole('tab', { name: 'Sellado' }));

    await waitFor(() => expect(window.location.search).toContain('tab=sealed'));
    expect(screen.getByRole('tab', { name: 'Sellado' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('M1View · Buscador por folio persistente (§16.1.1)', () => {
  it('un folio válido abre el DRILL-DOWN de la variante dueña con la pieza resaltada', async () => {
    renderWithProviders(<M1View />, 'es');

    fireEvent.change(screen.getByLabelText('Buscar por folio'), {
      target: { value: 'INV-000110' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Buscar folio' }));

    // INV-000110 (fixtures) = Zapdos raw holofoil → drill-down de ESA variante.
    const drawer = await screen.findByRole('dialog', { name: /Zapdos/ });
    expect(within(drawer).getByText(/RAW · NM · HOLOFOIL/)).toBeInTheDocument();
    // La fila de la pieza está presente (folio copiable).
    expect(await within(drawer).findByText(/INV-000110/)).toBeInTheDocument();
  });

  it('folio inexistente → mensaje inline bajo el input (no toast)', async () => {
    renderWithProviders(<M1View />, 'es');

    fireEvent.change(screen.getByLabelText('Buscar por folio'), {
      target: { value: 'INV-999999' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Buscar folio' }));

    expect(await screen.findByText('No existe ese folio.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('M1View · «Alta por lote» (§ALTA-LOTE: página completa; la ventana P-5 se retiró)', () => {
  it('criterio 10 · el botón es un enlace a /admin/m1/alta y no abre ninguna ventana', () => {
    renderWithProviders(<M1View />, 'es');
    const link = screen.getByRole('link', { name: /Alta por lote/ });
    expect(link).toHaveAttribute('href', '/admin/m1/alta');
    fireEvent.click(link);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('criterio 10 · `?addQ=` redirige a la página con esa búsqueda', async () => {
    nav.search = 'addQ=PRE%20161';
    renderWithProviders(<M1View />, 'es');
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith({ pathname: '/admin/m1/alta', query: { q: 'PRE 161' } }));
  });
});

describe('M1View · Drill-down: detalle por pieza (capacidades de la ex-pestaña Piezas)', () => {
  async function openDrawerByFolio(folio: string) {
    renderWithProviders(<M1View />, 'es');
    fireEvent.change(screen.getByLabelText('Buscar por folio'), { target: { value: folio } });
    fireEvent.click(screen.getByRole('button', { name: 'Buscar folio' }));
    return screen.findByRole('dialog');
  }

  it('desde la fila del drill-down se abre el detalle con historial de movimientos', async () => {
    const drawer = await openDrawerByFolio('INV-000110');

    fireEvent.click(await within(drawer).findByRole('button', { name: 'Ver detalle de INV-000110' }));
    const detail = await screen.findByRole('dialog', { name: 'Detalle de pieza' });
    expect(await within(detail).findByText('Historial de movimientos')).toBeInTheDocument();
    expect(within(detail).getAllByText('INV-000110').length).toBeGreaterThan(0);
  });

  it('merma exige nota obligatoria y llama a POST /admin/inventory/adjustments', async () => {
    const spy = vi.spyOn(api, 'createInventoryAdjustment');
    const drawer = await openDrawerByFolio('INV-000110');

    fireEvent.click(await within(drawer).findByRole('button', { name: 'Merma de INV-000110' }));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Merma de INV-000110' });

    const confirmBtn = within(confirmDialog).getByRole('button', { name: 'Registrar merma' });
    expect(confirmBtn).toBeDisabled(); // sin nota no hay merma

    fireEvent.change(within(confirmDialog).getByLabelText(/Nota/), {
      target: { value: 'No apareció en levantamiento' },
    });
    expect(confirmBtn).not.toBeDisabled();
    fireEvent.click(confirmBtn);

    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith({
        reason: 'perdida',
        inventoryItemId: 'inv-1010',
        note: 'No apareció en levantamiento',
      }),
    );
  });
});

describe('M1View · Ubicaciones de bóveda (capacidad conservada)', () => {
  it('crea una ubicación (POST /admin/locations) y confirma con el label', async () => {
    const spy = vi.spyOn(api, 'createLocation');
    renderWithProviders(<M1View />, 'es');

    fireEvent.click(screen.getByRole('button', { name: /Ubicaciones/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Ubicaciones de bóveda' });

    expect(await within(dialog).findByText('C03-F02-S15')).toBeInTheDocument();

    const createBtn = within(dialog).getByRole('button', { name: /Crear ubicación/ });
    expect(createBtn).toBeDisabled();

    fireEvent.change(within(dialog).getByLabelText('Caja'), { target: { value: 'C99' } });
    fireEvent.change(within(dialog).getByLabelText('Fila'), { target: { value: 'F01' } });
    fireEvent.change(within(dialog).getByLabelText('Slot'), { target: { value: 'S01' } });
    fireEvent.click(createBtn);

    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith({ zone: 'platform_stock', box: 'C99', row: 'F01', slot: 'S01' }),
    );
    expect(await within(dialog).findByText('Ubicación C99-F01-S01 creada.')).toBeInTheDocument();
  });
});

describe('M1View · Exportar a Excel (P-31)', () => {
  it('descarga el .xlsx del set/tab actual (blob → descarga) y avisa con toast', async () => {
    const blob = new Blob(['x'], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const exportSpy = vi
      .spyOn(api, 'exportAdminInventoryXlsx')
      .mockResolvedValue({ blob, filename: null });
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:mock') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    renderWithProviders(<M1View />, 'es');
    fireEvent.click(screen.getByRole('button', { name: /Exportar a Excel/ }));

    await waitFor(() => expect(exportSpy).toHaveBeenCalledTimes(1));
    // Master Set sin set abierto → sin filtro de set ni de tipo.
    expect(exportSpy).toHaveBeenCalledWith({ setId: undefined, productType: undefined });
    // La descarga se disparó (blob → objectURL → <a download> click).
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledWith(blob));
    expect(clickSpy).toHaveBeenCalled();
    expect(await screen.findByText('Inventario exportado.')).toBeInTheDocument();
  });

  it('en la pestaña Gradeadas exporta filtrando por productType=graded', async () => {
    const exportSpy = vi.spyOn(api, 'exportAdminInventoryXlsx').mockResolvedValue({
      blob: new Blob(['x'], { type: 'application/octet-stream' }),
      filename: null,
    });
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:mock') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    renderWithProviders(<M1View />, 'es');
    fireEvent.click(screen.getByRole('tab', { name: 'Gradeadas' }));
    fireEvent.click(screen.getByRole('button', { name: /Exportar a Excel/ }));

    await waitFor(() =>
      expect(exportSpy).toHaveBeenCalledWith({ setId: undefined, productType: 'graded' }),
    );
  });

  it('un error de exportación se comunica legible (toast) sin descargar', async () => {
    vi.spyOn(api, 'exportAdminInventoryXlsx').mockRejectedValue(
      new ApiClientError(500, { code: 'INTERNAL', message: 'boom' }),
    );
    renderWithProviders(<M1View />, 'es');
    fireEvent.click(screen.getByRole('button', { name: /Exportar a Excel/ }));

    expect(
      await screen.findByText('No se pudo exportar el inventario. Intenta de nuevo.'),
    ).toBeInTheDocument();
  });
});

describe('M1View · Pestañas Sellado y Gradeadas (P-25 / P-20)', () => {
  it('Sellado: índice por set con piezas/listadas/valor y badge de no-mapeados', async () => {
    renderWithProviders(<M1View />, 'es');
    fireEvent.click(screen.getByRole('tab', { name: 'Sellado' }));

    // sv08 (fixtures): 1 pieza sellada mapeada con referencia MX$3,200.00. (La DataTable pinta
    // tabla md+ y bloques <md → el mismo texto aparece dos veces.)
    expect((await screen.findAllByText('Surging Sparks')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('MX$3,200.00').length).toBeGreaterThan(0);
    // super_admin ve el acceso a la cola de precios pendientes (unmappedTotal global > 0).
    // v1.42 (menor): el label dejó de decir «no mapeados» (contaba piezas SIN PRECIO, no sin mapeo).
    expect(screen.getByRole('link', { name: /Cola de precios pendientes/ })).toBeInTheDocument();
  });

  it('Sellado: para vault_operator NO existe el enlace a la cola de no-mapeados', async () => {
    roleState.role = 'vault_operator';
    renderWithProviders(<M1View />, 'es');
    fireEvent.click(screen.getByRole('tab', { name: 'Sellado' }));

    await screen.findAllByText('Surging Sparks');
    expect(screen.queryByRole('link', { name: /Cola de precios pendientes/ })).not.toBeInTheDocument();
  });

  it('Gradeadas: lista por carta+grado con valor manual ·M y costo (super_admin)', async () => {
    renderWithProviders(<M1View />, 'es');
    fireEvent.click(screen.getByRole('tab', { name: 'Gradeadas' }));

    /*
     * Charizard PSA 9 (fixtures) con valor de mercado manual (MX$32,600.00 ·M).
     *
     * ⚠️ **Se espera por «PSA 9», no por «Charizard».** El nombre de la carta ya NO es un ancla
     * exclusiva de esta pestaña: la cola «listas para publicar» de fase 8 vive en la misma
     * pantalla y también lista Charizard, así que un `await` sobre ese texto resuelve **antes** de
     * que carguen las gradeadas y las aserciones siguientes miden un DOM a medias. El ancla tiene
     * que ser lo único que solo existe aquí — el grado.
     */
    expect((await screen.findAllByText('PSA 9')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Charizard').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/MX\$32,600\.00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('·M').length).toBeGreaterThan(0);
  });
});
