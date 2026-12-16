import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { ShipmentsQueue } from './ShipmentsQueue';
import * as api from '@/lib/api';
import * as cancel from '@/lib/api/shipments-cancel';
import { ApiClientError } from '@/lib/api-client';
import type { AdminShipmentDTO } from '@/types/contract';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>{children}</a>
  ),
}));

beforeEach(() => {
  vi.restoreAllMocks();
});

const row = (id: string, over: Partial<AdminShipmentDTO> = {}): AdminShipmentDTO =>
  ({
    id,
    userId: 'u-1',
    kind: 'vault_withdrawal',
    orderId: null,
    status: 'picking',
    fulfillment: 'pickup_lak',
    requestedAt: '2026-12-01T10:00:00Z',
    addressSnapshot: { recipientName: 'Misty' },
    customer: { userId: 'u-1', fullName: 'Misty', email: 'm@example.com' },
    items: [{ inventoryItemId: 'inv-1' }],
    ...over,
  }) as AdminShipmentDTO;

function serve(rows: AdminShipmentDTO[]) {
  return vi.spyOn(api, 'getAdminShipments').mockResolvedValue({ data: rows, page: 1, pageSize: 20, total: rows.length });
}

describe('BLK-16 · «Cancelar retiro» en M4', () => {
  it('solo pickup_lak en solicitado|picking (BLK-13b)', async () => {
    serve([
      row('ok'),
      row('sol', { status: 'solicitado' }),
      row('guia', { status: 'guia' }),
      row('envio', { fulfillment: 'ship' }),
    ]);
    renderWithProviders(<ShipmentsQueue onCaptureGuide={() => {}} />, 'es');
    await screen.findByText('ok');
    expect(screen.getByTestId('cancel-pickup-ok')).toBeInTheDocument();
    expect(screen.getByTestId('cancel-pickup-sol')).toBeInTheDocument();
    expect(screen.queryByTestId('cancel-pickup-guia')).toBeNull();
    expect(screen.queryByTestId('cancel-pickup-envio')).toBeNull();
  });

  it('confirma y llama a cancel-pickup', async () => {
    serve([row('ok')]);
    const spy = vi.spyOn(cancel, 'cancelAdminPickup').mockResolvedValue({ id: 'ok', status: 'cancelado' });
    renderWithProviders(<ShipmentsQueue onCaptureGuide={() => {}} />, 'es');
    fireEvent.click(await screen.findByTestId('cancel-pickup-ok'));
    expect(spy).not.toHaveBeenCalled();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Cancelar retiro' })).at(-1)!);
    await waitFor(() => expect(spy).toHaveBeenCalledWith('ok'));
  });

  it('409 SHIPMENT_NOT_CANCELABLE se traduce en la fila', async () => {
    serve([row('ok')]);
    vi.spyOn(cancel, 'cancelAdminPickup').mockRejectedValue(new ApiClientError(409, { code: 'SHIPMENT_NOT_CANCELABLE', message: 'x' }));
    renderWithProviders(<ShipmentsQueue onCaptureGuide={() => {}} />, 'es');
    fireEvent.click(await screen.findByTestId('cancel-pickup-ok'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancelar retiro' }).at(-1)!);
    expect(await screen.findByText(/ya no se puede cancelar/)).toBeInTheDocument();
  });
});
