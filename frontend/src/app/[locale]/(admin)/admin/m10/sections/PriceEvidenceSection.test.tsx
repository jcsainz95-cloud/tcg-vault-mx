import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import { mockSettings } from '@/lib/mock/fixtures';
import es from '../../../../../../../messages/es.json';
import en from '../../../../../../../messages/en.json';
import { PriceEvidenceSection } from './PriceEvidenceSection';

/** §PRECIO-EVIDENCIA PE-15 · sección «Precios con evidencia» en M10: 3 modos, confirmación con wouldChange, aviso al salir de on, política, 422, fusible, solo dueño. */

const role = vi.hoisted(() => ({ isOwner: true }));
vi.mock('../../_owner/useIsOwner', () => ({ useIsOwner: () => ({ isOwner: role.isOwner, known: true, userId: 'u1' }) }));
const status = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/price-evidence', async (orig) => ({ ...(await orig<typeof import('@/lib/api/price-evidence')>()), getPriceEvidenceStatus: status }));

const T = es.admin.m10.priceEvidence;
const s = (over = {}) => ({
  mode: 'shadow',
  sellPolicy: 'listado',
  shadowRuns: 1,
  autoPromotion: 'pending',
  lastRunAt: '2026-12-19T10:00:00.000Z',
  counts: { coherente: 41000, respaldada: 7, sinRespaldo: 26, sinVerificar: 3, mercadoBajo: 2398 },
  wouldChange: 36,
  fuseTripped: false,
  ...over,
});

beforeEach(() => {
  vi.restoreAllMocks();
  status.mockReset();
  role.isOwner = true;
});

describe('PE-15 · precios con evidencia', () => {
  it('muestra el estado con palabras de negocio y las cifras del servidor tal cual', async () => {
    status.mockResolvedValue(s());
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    expect(screen.getByTestId('price-evidence-current').textContent).toBe('Hoy está: Vigilando (no cambia precios).');
    expect(screen.getByTestId('price-evidence-would-change').textContent).toBe('36 precios cambiarían en la última revisión.');
    expect(screen.getByTestId('price-evidence-count-respaldada').textContent).toBe('7 precios con ventas que lo respaldan');
    expect(screen.getByTestId('price-evidence-count-sinRespaldo').textContent).toContain('sin ventas que lo respalden');
    expect(screen.getByTestId('price-evidence-count-sinVerificar').textContent).toContain('sin verificar todavía');
    expect(screen.getByTestId('price-evidence-count-mercadoBajo').textContent).toContain('mercado por debajo de lo anunciado');
    expect(screen.getByTestId('price-evidence-auto').textContent).toBe('Vigilando: no cambia ningún precio. Lleva 1 de 2 corridas; después se enciende sola y te avisamos por correo.');
    expect(screen.getByTestId('price-evidence-auto-warning').textContent).toBe(T.auto.pendingWarning);
    expect(screen.queryByTestId('price-evidence-fuse')).toBeNull();
    expect(screen.getByTestId('price-evidence-section').textContent).not.toMatch(/shadow|sin_respaldo|fusible|IVA incluido/i);
  });

  it('en Encendida dice cuántos precios cambiaron y no repite el aviso de encendido solo', async () => {
    status.mockResolvedValue(s({ mode: 'on', wouldChange: 1, autoPromotion: 'done' }));
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    expect(screen.getByTestId('price-evidence-would-change').textContent).toBe('1 precio cambió en la última revisión.');
    expect(screen.getByTestId('price-evidence-auto').textContent).not.toMatch(/no se enciende sola/i);
    expect(screen.queryByTestId('price-evidence-auto-warning')).toBeNull();
  });

  it('Apagada y Observando guardan directo con priceEvidenceMode, sin confirmación', async () => {
    status.mockResolvedValue(s());
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    fireEvent.click(screen.getByTestId('price-evidence-mode-off'));
    fireEvent.click(screen.getByTestId('price-evidence-mode-save'));
    await waitFor(() => expect(put).toHaveBeenCalledWith({ priceEvidenceMode: 'off' }));
    expect(screen.queryByTestId('price-evidence-confirm')).toBeNull();
  });

  it('pasar a Encendida pide confirmar con wouldChange leído en ese momento y guarda al confirmar', async () => {
    status.mockResolvedValueOnce(s()).mockResolvedValue(s({ wouldChange: 41 }));
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    fireEvent.click(screen.getByTestId('price-evidence-mode-on'));
    fireEvent.click(screen.getByTestId('price-evidence-mode-save'));
    expect((await screen.findByTestId('price-evidence-enable-count')).textContent).toBe('En la última revisión cambiarían 41 precios.');
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('price-evidence-confirm'));
    await waitFor(() => expect(put).toHaveBeenCalledWith({ priceEvidenceMode: 'on' }));
  });

  it('cancelar la confirmación no escribe; con 0 lo dice y deja continuar', async () => {
    status.mockResolvedValue(s({ wouldChange: 0 }));
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    fireEvent.click(screen.getByTestId('price-evidence-mode-on'));
    fireEvent.click(screen.getByTestId('price-evidence-mode-save'));
    expect((await screen.findByTestId('price-evidence-enable-count')).textContent).toBe(T.enable.none);
    expect((screen.getByTestId('price-evidence-confirm') as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: es.common.cancel }));
    expect(put).not.toHaveBeenCalled();
  });

  it('si la lectura falla al abrir, no se puede confirmar', async () => {
    status.mockResolvedValueOnce(s()).mockRejectedValueOnce(new ApiClientError(500, { code: 'INTERNAL', message: 'x' }));
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    fireEvent.click(screen.getByTestId('price-evidence-mode-on'));
    fireEvent.click(screen.getByTestId('price-evidence-mode-save'));
    await screen.findByText(T.enable.countError);
    expect((screen.getByTestId('price-evidence-confirm') as HTMLButtonElement).disabled).toBe(true);
    expect(put).not.toHaveBeenCalled();
  });

  it('salir de Encendida avisa que lo publicado no se reescribe y guarda al confirmar', async () => {
    status.mockResolvedValue(s({ mode: 'on' }));
    vi.spyOn(api, 'getSettings').mockResolvedValue({ ...mockSettings, priceEvidenceMode: 'on' });
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    fireEvent.click(screen.getByTestId('price-evidence-mode-shadow'));
    fireEvent.click(screen.getByTestId('price-evidence-mode-save'));
    expect((await screen.findByTestId('price-evidence-disable-note')).textContent).toBe(T.disable.body);
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('price-evidence-confirm'));
    await waitFor(() => expect(put).toHaveBeenCalledWith({ priceEvidenceMode: 'shadow' }));
  });

  it('autoPromotion: vigilando+disabled, apagada, activa+done y campo ausente', async () => {
    status.mockResolvedValue(s({ autoPromotion: 'disabled' }));
    const a = renderWithProviders(<PriceEvidenceSection />, 'es');
    expect((await screen.findByTestId('price-evidence-auto')).textContent).toBe(T.auto.shadowDisabled);
    expect(screen.queryByTestId('price-evidence-auto-warning')).toBeNull();
    a.unmount();
    status.mockResolvedValue(s({ mode: 'off', autoPromotion: 'disabled' }));
    const b = renderWithProviders(<PriceEvidenceSection />, 'es');
    expect((await screen.findByTestId('price-evidence-auto')).textContent).toBe(T.auto.off);
    b.unmount();
    status.mockResolvedValue(s({ mode: 'on', autoPromotion: 'done' }));
    const c = renderWithProviders(<PriceEvidenceSection />, 'es');
    expect((await screen.findByTestId('price-evidence-auto')).textContent).toBe(T.auto.onDone);
    expect(screen.getByTestId('price-evidence-auto').textContent).not.toMatch(/no se enciende sola/i);
    c.unmount();
    status.mockResolvedValue(s({ mode: 'on', autoPromotion: undefined }));
    const d = renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    expect(screen.queryByTestId('price-evidence-auto')).toBeNull();
    d.unmount();
    status.mockResolvedValue(s({ autoPromotion: undefined }));
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    expect(screen.queryByTestId('price-evidence-auto')).toBeNull();
    expect(screen.queryByTestId('price-evidence-auto-warning')).toBeNull();
  });

  it('el fusible muestra el aviso en llano', async () => {
    status.mockResolvedValue(s({ fuseTripped: true }));
    renderWithProviders(<PriceEvidenceSection />, 'es');
    expect((await screen.findByTestId('price-evidence-fuse')).textContent).toBe(T.fuse);
  });

  it('política: guarda thinMarketSellPolicy y cada opción dice su riesgo', async () => {
    status.mockResolvedValue(s());
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    expect((screen.getByTestId('price-evidence-policy-listado') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(T.policy.listado.risk)).toBeTruthy();
    expect(screen.getByText(T.policy.alto.risk)).toBeTruthy();
    fireEvent.click(screen.getByTestId('price-evidence-policy-alto'));
    fireEvent.click(screen.getByTestId('price-evidence-policy-save'));
    await waitFor(() => expect(put).toHaveBeenCalledWith({ thinMarketSellPolicy: 'alto' }));
    await screen.findByText(T.policy.saved);
  });

  it('un 422 VALIDATION se muestra con el manejo de errores común (modo y política)', async () => {
    status.mockResolvedValue(s());
    vi.spyOn(api, 'updateSettings').mockRejectedValue(new ApiClientError(422, { code: 'VALIDATION', message: 'bad' }));
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    fireEvent.click(screen.getByTestId('price-evidence-mode-off'));
    fireEvent.click(screen.getByTestId('price-evidence-mode-save'));
    await screen.findByTestId('price-evidence-mode-error');
    fireEvent.click(screen.getByTestId('price-evidence-policy-alto'));
    fireEvent.click(screen.getByTestId('price-evidence-policy-save'));
    await screen.findByTestId('price-evidence-policy-error');
  });

  it('si no eres el dueño no se pinta nada ni se llama al servidor', () => {
    role.isOwner = false;
    const { container } = renderWithProviders(<PriceEvidenceSection />, 'es');
    expect(container.querySelector('[data-testid="price-evidence-section"]')).toBeNull();
    expect(status).not.toHaveBeenCalled();
  });

  it('paridad es/en: mismas claves', () => {
    const keys = (o: object, p = ''): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
    expect(keys(en.admin.m10.priceEvidence).sort()).toEqual(keys(T).sort());
  });
});
