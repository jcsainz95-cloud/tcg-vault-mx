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
});
