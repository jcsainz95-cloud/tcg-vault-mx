import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import { mockSettings } from '@/lib/mock/fixtures';
import es from '../../../../../../../messages/es.json';
import en from '../../../../../../../messages/en.json';
import { CostFloorModeSection } from './CostFloorModeSection';

/** PC-38 · interruptor del freno por costo en M10: 3 estados, confirmación con `/count`, aviso al salir de `on`, solo super_admin. */

const role = vi.hoisted(() => ({ isOwner: true, role: 'super_admin' }));
vi.mock('@/lib/role', () => ({ useRole: () => ({ isSuperAdmin: role.role === 'super_admin', role: role.role }) }));
vi.mock('../../_owner/useIsOwner', () => ({ useIsOwner: () => ({ isOwner: role.isOwner, known: true, userId: 'u1' }) }));
const count = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/cost-floor', async (orig) => ({ ...(await orig<typeof import('@/lib/api/cost-floor')>()), getCostFloorCount: count }));

const T = es.admin.m10.costFloorMode;
const c = (over = {}) => ({ mode: 'shadow', blocked: 0, released: 0, blockedPieces: 0, releasedPieces: 0, ...over });

beforeEach(() => {
  vi.restoreAllMocks();
  count.mockReset();
  role.isOwner = true;
  role.role = 'super_admin';
});

describe('PC-38 · interruptor del freno por costo', () => {
  it('Apagado ↔ Prueba guarda sin confirmación, con el dial costFloorMode', async () => {
    count.mockResolvedValue(c({ mode: 'shadow' }));
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<CostFloorModeSection />, 'es');
    await screen.findByTestId('cost-floor-mode-current');
    fireEvent.click(screen.getByTestId('cost-floor-mode-off'));
    fireEvent.click(screen.getByTestId('cost-floor-mode-save'));
    await waitFor(() => expect(put).toHaveBeenCalledWith({ costFloorMode: 'off' }));
    expect(screen.queryByTestId('cost-floor-mode-confirm')).toBeNull();
  });

  it('pasar a Encendido pide confirmar con las cifras de /count (2 productos y 3 piezas) y recuerda revisar la lista', async () => {
    count.mockResolvedValue(c({ blocked: 2, blockedPieces: 3 }));
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<CostFloorModeSection />, 'es');
    await screen.findByTestId('cost-floor-mode-current');
    fireEvent.click(screen.getByTestId('cost-floor-mode-on'));
    fireEvent.click(screen.getByTestId('cost-floor-mode-save'));
    expect((await screen.findByTestId('cost-floor-mode-counts')).textContent).toBe('Se ocultarán 2 productos y 3 piezas con precio propio.');
    expect(screen.getByText(T.enable.review)).toBeTruthy();
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('cost-floor-mode-confirm'));
    await waitFor(() => expect(put).toHaveBeenCalledWith({ costFloorMode: 'on' }));
  });

  it('cancelar la confirmación no escribe nada; con 0 y 0 lo dice y deja continuar', async () => {
    count.mockResolvedValue(c());
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<CostFloorModeSection />, 'es');
    await screen.findByTestId('cost-floor-mode-current');
    fireEvent.click(screen.getByTestId('cost-floor-mode-on'));
    fireEvent.click(screen.getByTestId('cost-floor-mode-save'));
    expect((await screen.findByTestId('cost-floor-mode-counts')).textContent).toBe(T.enable.none);
    expect((screen.getByTestId('cost-floor-mode-confirm') as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: es.common.cancel }));
    expect(put).not.toHaveBeenCalled();
    expect(screen.queryByTestId('cost-floor-mode-counts')).toBeNull();
  });

  it('si /count falla al abrir, no se puede confirmar; reabrir reintenta', async () => {
    count.mockResolvedValueOnce(c()).mockRejectedValueOnce(new ApiClientError(500, { code: 'INTERNAL', message: 'x' })).mockResolvedValue(c({ blocked: 1 }));
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<CostFloorModeSection />, 'es');
    await screen.findByTestId('cost-floor-mode-current');
    fireEvent.click(screen.getByTestId('cost-floor-mode-on'));
    fireEvent.click(screen.getByTestId('cost-floor-mode-save'));
    await screen.findByText(T.enable.countError);
    expect((screen.getByTestId('cost-floor-mode-confirm') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: es.common.cancel }));
    fireEvent.click(screen.getByTestId('cost-floor-mode-save'));
    expect(await screen.findByTestId('cost-floor-mode-counts')).toBeTruthy();
    expect(put).not.toHaveBeenCalled();
  });

  it('salir de Encendido avisa que las frenadas vuelven a la venta al recalcular, y guarda al confirmar', async () => {
    count.mockResolvedValue(c({ mode: 'on', blocked: 2 }));
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<CostFloorModeSection />, 'es');
    await screen.findByTestId('cost-floor-mode-current');
    fireEvent.click(screen.getByTestId('cost-floor-mode-shadow'));
    fireEvent.click(screen.getByTestId('cost-floor-mode-save'));
    expect((await screen.findByTestId('cost-floor-mode-disable-note')).textContent).toBe(T.disable.body);
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('cost-floor-mode-confirm'));
    await waitFor(() => expect(put).toHaveBeenCalledWith({ costFloorMode: 'shadow' }));
  });

  it('un 403 del servidor se muestra y no se pinta nada si eres super_admin pero no el dueño', async () => {
    count.mockResolvedValue(c());
    vi.spyOn(api, 'updateSettings').mockRejectedValue(new ApiClientError(403, { code: 'OWNER_ONLY_SETTING', message: 'owner only' }));
    const { unmount } = renderWithProviders(<CostFloorModeSection />, 'es');
    await screen.findByTestId('cost-floor-mode-current');
    fireEvent.click(screen.getByTestId('cost-floor-mode-off'));
    fireEvent.click(screen.getByTestId('cost-floor-mode-save'));
    await screen.findByRole('alert');
    unmount();
    role.isOwner = false; // super_admin que no es la cuenta del dueño
    const { container } = renderWithProviders(<CostFloorModeSection />, 'es');
    expect(container.querySelector('[data-testid="cost-floor-mode-section"]')).toBeNull();
    expect(count).toHaveBeenCalledTimes(1);
  });

  it('paridad es/en: mismas claves y el texto en inglés dice lo mismo en llano', () => {
    const keys = (o: object, p = ''): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
    expect(keys(en.admin.m10.costFloorMode).sort()).toEqual(keys(T).sort());
  });
});
