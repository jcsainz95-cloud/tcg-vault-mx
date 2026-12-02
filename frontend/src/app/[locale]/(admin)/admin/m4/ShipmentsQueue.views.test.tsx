/** §ENVIOS-ARCHIVO — el selector manda `view` al servidor; por defecto «En curso»; vacío claro. */
import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { ShipmentsQueue } from './ShipmentsQueue';

vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

describe('ShipmentsQueue · vistas', () => {
  it('por defecto sin view (servidor = en curso), vacío claro y «Archivados» manda view=archived', async () => {
    const spy = vi.spyOn(api, 'getAdminShipments').mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    renderWithProviders(<ShipmentsQueue onCaptureGuide={() => {}} />);
    expect(await screen.findByText('Sin envíos en curso')).toBeInTheDocument();
    expect(spy.mock.calls[0][0]).toMatchObject({ view: undefined, status: undefined });
    fireEvent.change(screen.getByLabelText('Filtrar por estado'), { target: { value: 'archived' } });
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'archived' })));
    expect(await screen.findByText('Sin envíos archivados')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filtrar por estado'), { target: { value: 'picking' } });
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'picking', view: undefined })));
  });
  it.each([
    ['folio', { initialFolio: 'ENV-000123' }],
    ['userId', { initialUserId: 'u-1' }],
    ['alerta', { initialAlert: true }],
  ])('entrando con %s sin vista elegida el selector muestra «Todos»', async (_n, props) => {
    vi.spyOn(api, 'getAdminShipments').mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    renderWithProviders(<ShipmentsQueue onCaptureGuide={() => {}} {...props} />);
    const sel = screen.getByLabelText('Filtrar por estado') as HTMLSelectElement;
    expect(sel.value).toBe('all');
    expect(sel.selectedOptions[0].textContent).toBe('Todos');
  });

  it('el mock trata userId/alert/labelSource como todos y ordena requestedAt desc', async () => {
    const all = await api.getAdminShipments({ view: 'all', pageSize: 100 });
    const alerts = await api.getAdminShipments({ alert: true, pageSize: 100 });
    const alertsAll = all.data.filter((s) => s.carrierAlert != null || s.labelAlert != null);
    expect(alerts.data.map((s) => s.id).sort()).toEqual(alertsAll.map((s) => s.id).sort());
    const inPerson = await api.getAdminShipments({ labelSource: 'in_person', pageSize: 100 });
    expect(inPerson.data.every((s) => s.labelSource === 'in_person')).toBe(true);
    const dates = all.data.map((s) => s.requestedAt ?? '');
    expect(dates).toEqual([...dates].sort().reverse());
  });
});
