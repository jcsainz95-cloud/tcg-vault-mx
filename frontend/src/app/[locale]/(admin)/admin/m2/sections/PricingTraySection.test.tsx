import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as tray from '@/lib/api/pricing-tray';
import { ApiClientError } from '@/lib/api-client';
import { PricingTraySection } from './PricingTraySection';

const roleState = vi.hoisted(() => ({ role: 'super_admin' }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: roleState.role, setRole: () => {}, isSuperAdmin: roleState.role === 'super_admin', canSwitchRole: false }),
}));

const QUIET = { promoRoute: 0, notInProvider: 0, noMarketWaiting: 0, casesNoStock: 0, setsFullyLinked: 0 };
const raw = (n: number, extra: Record<string, unknown> = {}) => ({
  generatedAt: '2026-12-17T18:00:00Z',
  needsOwner: Array.from({ length: n }, (_, i) => ({
    kind: 'group_confirm', key: `set-${i}`, reasonCode: 'tie', evidence: { setName: `Set ${i}`, n: 3 }, valueCents: 100000 - i,
    action: { code: 'confirm_group', method: 'POST', path: `/admin/catalog/link-exceptions/set-${i}/confirm`, body: { groupId: 7 } },
  })),
  moreCount: 0, quiet: QUIET, ...extra,
});

beforeEach(() => { vi.restoreAllMocks(); roleState.role = 'super_admin'; });

describe('PricingTraySection (PA-1)', () => {
  it('vacío: «No hay nada que revisar» y nada de «se confirmó solo»', async () => {
    vi.spyOn(tray, 'getPricingTray').mockResolvedValue(tray.readPricingTray(raw(0, { autoResolved: { groupsAutoConfirmed: 4 } })));
    renderWithProviders(<PricingTraySection />);
    expect((await screen.findByTestId('tray-empty')).textContent).toBe('No hay nada que revisar.');
    expect(screen.getByTestId('pricing-tray').textContent).not.toMatch(/se confirm|automátic/i);
  });
  it('carga: muestra estado de carga', () => {
    vi.spyOn(tray, 'getPricingTray').mockReturnValue(new Promise(() => {}));
    renderWithProviders(<PricingTraySection />);
    expect(screen.getByTestId('tray-loading')).toBeTruthy();
  });
  it('≤ 20 filas + «y N más»; el lector recorta lo que el servidor mande de más', async () => {
    vi.spyOn(tray, 'getPricingTray').mockResolvedValue(tray.readPricingTray(raw(23, { moreCount: 5 })));
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    expect(screen.getAllByTestId('tray-row')).toHaveLength(20);
    expect(screen.getByTestId('tray-more').textContent).toMatch(/y 8 más/);
    expect(screen.getByTestId('tray-count').textContent).toMatch(/28 cosas/);
  });
  it('dinero en centavos formateado y fila informativa sin botón', async () => {
    const r = raw(1);
    r.needsOwner.push({ kind: 'stale_no_market', key: 'n', reasonCode: 'x', evidence: { n: 3 }, valueCents: null, action: null } as never);
    vi.spyOn(tray, 'getPricingTray').mockResolvedValue(tray.readPricingTray(r));
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    expect(screen.getByText(/1,000/)).toBeTruthy();
    expect(screen.getAllByTestId('tray-info')).toHaveLength(1);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
  it('los sets A3 (promos) no se muestran: solo se cuentan en el resumen', async () => {
    vi.spyOn(tray, 'getPricingTray').mockResolvedValue(tray.readPricingTray(raw(0, { quiet: { ...QUIET, promoRoute: 6 } })));
    renderWithProviders(<PricingTraySection />);
    expect((await screen.findByTestId('tray-quiet')).textContent).toMatch(/6 sets de promos siguen su propia ruta/);
    expect(screen.queryByTestId('tray-row')).toBeNull();
  });
  it('textos desde códigos: motivo y acción conocidos en ES; código desconocido ⇒ genérico + código, la fila no se descarta', async () => {
    const r = raw(1);
    r.needsOwner.push({ kind: 'high_value_veto', key: 'u', reasonCode: 'algo_nuevo', evidence: { cardName: 'Rocket Mewtwo' }, valueCents: 4781300, action: { code: 'accion_nueva', method: 'POST', path: '/admin/x/y', body: null } } as never);
    vi.spyOn(tray, 'getPricingTray').mockResolvedValue(tray.readPricingTray(r));
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    const rows = screen.getAllByTestId('tray-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toMatch(/Set 0: elige el grupo.*Hay dos grupos igual de probables.*Confirmar grupo/);
    expect(rows[1].textContent).toMatch(/Rocket Mewtwo.*Motivo: algo_nuevo.*Acción \(accion_nueva\)/);
  });
  it('acción GET (open_inventory) es un enlace, no un botón que escribe', async () => {
    const r = raw(0);
    r.needsOwner.push({ kind: 'stale_no_market', key: 'g', reasonCode: 'x', evidence: { n: 2 }, valueCents: null, action: { code: 'open_inventory', method: 'GET', path: '/admin/m3', body: null } } as never);
    vi.spyOn(tray, 'getPricingTray').mockResolvedValue(tray.readPricingTray(r));
    const act = vi.spyOn(tray, 'runTrayAction').mockResolvedValue();
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    expect(screen.getByRole('link', { name: /Ir a inventario/ })).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(act).not.toHaveBeenCalled();
  });
  it('error: aviso con reintento', async () => {
    vi.spyOn(tray, 'getPricingTray').mockRejectedValue(new ApiClientError(500, { code: 'INTERNAL', message: 'x' }));
    renderWithProviders(<PricingTraySection />);
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.queryByTestId('tray-empty')).toBeNull();
  });
  it('la acción llama su endpoint y recarga; rutas fuera de /admin se descartan', async () => {
    const r = raw(1);
    r.needsOwner.push({ kind: 'finish_review', key: 'bad', reasonCode: '', evidence: {}, valueCents: null, action: { code: 'hack_code', method: 'POST', path: 'https://evil.test/x', body: null } } as never);
    const get = vi.spyOn(tray, 'getPricingTray').mockResolvedValue(tray.readPricingTray(r));
    const act = vi.spyOn(tray, 'runTrayAction').mockResolvedValue();
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    expect(screen.queryByText(/hack_code/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Confirmar grupo/ }));
    await waitFor(() => expect(act).toHaveBeenCalledTimes(1));
    expect(act.mock.calls[0][0].path).toBe('/admin/catalog/link-exceptions/set-0/confirm');
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(1));
  });
  it('otro rol: no pide ni pinta la bandeja', () => {
    roleState.role = 'operator';
    const get = vi.spyOn(tray, 'getPricingTray').mockResolvedValue(tray.readPricingTray(raw(1)));
    const { container } = renderWithProviders(<PricingTraySection />);
    expect(container.textContent).toBe('');
    expect(get).not.toHaveBeenCalled();
  });
});
