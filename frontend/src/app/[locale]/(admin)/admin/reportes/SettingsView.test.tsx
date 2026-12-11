import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { mockSettingsReset } from '@/lib/mock/reports-a';
import { SettingsView } from './SettingsView';
import ReportSettingsPage from './ajustes/page';

const roleState = vi.hoisted(() => ({ isSuperAdmin: true }));
vi.mock('@/lib/role', () => ({ useRole: () => ({ role: roleState.isSuperAdmin ? 'super_admin' : 'vault_operator', setRole: () => {}, isSuperAdmin: roleState.isSuperAdmin, canSwitchRole: false }) }));
vi.mock('@/i18n/navigation', () => ({ Link: ({ href, children }: { href: unknown; children: ReactNode }) => <a href={typeof href === 'string' ? href : '#'}>{children}</a> }));

beforeEach(() => {
  roleState.isSuperAdmin = true;
  mockSettingsReset();
  vi.restoreAllMocks();
});

describe('Ajustes de reportes (§3)', () => {
  it('muestra los valores vigentes en %, pesos y días (el servidor guarda bps y centavos)', async () => {
    renderWithProviders(<SettingsView />, 'es');
    expect(await screen.findByLabelText('Umbral de «Atención» (%)')).toHaveValue('5');
    expect(screen.getByLabelText('Caída de margen que avisa (puntos)')).toHaveValue('1');
    expect(screen.getByLabelText('Días para «dinero parado»')).toHaveValue('90');
    expect(screen.getByLabelText('Tamaño de los rankings')).toHaveValue('5');
  });

  it('PUT parcial: solo viaja lo que cambió, en enteros (bps y centavos); «vacío» = defecto', async () => {
    const put = vi.spyOn(api, 'putReportSettings');
    renderWithProviders(<SettingsView />, 'es');
    fireEvent.change(await screen.findByLabelText('Umbral de «Atención» (%)'), { target: { value: '7.5' } });
    fireEvent.change(screen.getByLabelText('Meta mensual de ventas netas (pesos)'), { target: { value: '250,000.50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ajustes' }));
    await screen.findByText('Ajustes guardados.');
    await screen.findByText(/Meta actual: MX\$250,000\.50 al mes/); // el servidor ya devolvió los valores nuevos
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith({ attentionBps: 750, monthlyGoalCents: 25_000_050 });
    // sin cambios: no hay llamada
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ajustes' }));
    await screen.findByText('No hay cambios que guardar.');
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('valor inválido ⇒ 422 del servidor con el campo; se avisa cuál', async () => {
    renderWithProviders(<SettingsView />, 'es');
    fireEvent.change(await screen.findByLabelText('Tamaño de los rankings'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ajustes' }));
    expect(await screen.findByText(/No se pudo guardar: revisa «Tamaño de los rankings»/)).toBeInTheDocument();
  });

  it('secciones de la Junta: reordenar y ocultar con botones etiquetados', async () => {
    const put = vi.spyOn(api, 'putReportSettings');
    renderWithProviders(<SettingsView />, 'es');
    const field = await screen.findByTestId('junta-sections-field');
    fireEvent.click(within(field).getByRole('button', { name: 'Subir Ranking de sets' }));
    fireEvent.click(within(field).getAllByRole('button', { name: 'Ocultar' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ajustes' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    const sent = put.mock.calls[0][0].juntaSections!;
    expect(sent.indexOf('topSets')).toBeLessThan(sent.indexOf('byLine'));
    expect(sent).toHaveLength(5);
  });

  it('la página es solo de súper-admin: el operador ve el candado y no se pide nada', async () => {
    roleState.isSuperAdmin = false;
    const get = vi.spyOn(api, 'getReportSettings');
    renderWithProviders(<ReportSettingsPage />, 'es');
    expect(await screen.findByText('Acceso restringido')).toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
  });
});
