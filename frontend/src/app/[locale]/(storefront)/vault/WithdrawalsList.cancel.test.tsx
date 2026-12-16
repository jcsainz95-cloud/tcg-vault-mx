import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import * as cancel from '@/lib/api/shipments-cancel';
import { ApiClientError } from '@/lib/api-client';
import type { ShipmentDTO, ShipmentStatus } from '@/types/contract';
import { WithdrawalsList } from './WithdrawalsList';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

beforeEach(() => {
  vi.restoreAllMocks();
});

const ship = (id: string, status: ShipmentStatus, fulfillment: 'pickup_lak' | 'ship'): ShipmentDTO =>
  ({
    id,
    status,
    fulfillment,
    createdAt: '2026-12-01T10:00:00Z',
    items: [],
    pickup: fulfillment === 'pickup_lak' ? { address: 'Lak 1', whatsappUrl: 'https://wa.me/5' } : undefined,
  }) as unknown as ShipmentDTO;

describe('BLK-13..16 · cancelar retiro en Lak (cliente)', () => {
  it('botón solo para pickup_lak en solicitado|picking', async () => {
    vi.spyOn(api, 'getShipments').mockResolvedValue([
      ship('a', 'solicitado', 'pickup_lak'),
      ship('b', 'picking', 'pickup_lak'),
      ship('c', 'guia', 'pickup_lak'),
      ship('d', 'picking', 'ship'),
    ]);
    renderWithProviders(<WithdrawalsList />, 'es');
    await screen.findByRole('link', { name: 'a' });
    expect(screen.getByTestId('pickup-cancel-a')).toBeInTheDocument();
    expect(screen.getByTestId('pickup-cancel-b')).toBeInTheDocument();
    expect(screen.queryByTestId('pickup-cancel-c')).toBeNull();
    expect(screen.queryByTestId('pickup-cancel-d')).toBeNull();
  });

  it('pide confirmación y llama a POST /shipments/:id/cancel', async () => {
    vi.spyOn(api, 'getShipments').mockResolvedValue([ship('a', 'picking', 'pickup_lak')]);
    const spy = vi.spyOn(cancel, 'cancelMyPickup').mockResolvedValue({ id: 'a', status: 'cancelado' });
    renderWithProviders(<WithdrawalsList />, 'es');
    fireEvent.click(await screen.findByTestId('pickup-cancel-a'));
    expect(spy).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Sí, cancelar retiro' }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith('a'));
    expect(await screen.findByTestId('pickup-cancel-done')).toHaveTextContent('Retiro cancelado');
  });

  it('al cancelar refresca también vault-accessories', async () => {
    vi.spyOn(api, 'getShipments').mockResolvedValue([ship('a', 'picking', 'pickup_lak')]);
    vi.spyOn(cancel, 'cancelMyPickup').mockResolvedValue({ id: 'a', status: 'cancelado' });
    const inv = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    renderWithProviders(<WithdrawalsList />, 'es');
    fireEvent.click(await screen.findByTestId('pickup-cancel-a'));
    fireEvent.click(await screen.findByRole('button', { name: 'Sí, cancelar retiro' }));
    await waitFor(() => expect(inv).toHaveBeenCalledWith({ queryKey: ['vault-accessories'] }));
  });

  it.each([
    [404, 'SHIPMENT_NOT_FOUND', 'No encontramos ese retiro'],
    [409, 'SHIPMENT_NOT_CANCELABLE', 'ya no se puede cancelar'],
  ])('%s %s se traduce', async (status, code, text) => {
    vi.spyOn(api, 'getShipments').mockResolvedValue([ship('a', 'picking', 'pickup_lak')]);
    vi.spyOn(cancel, 'cancelMyPickup').mockRejectedValue(new ApiClientError(status, { code, message: 'x' }));
    renderWithProviders(<WithdrawalsList />, 'es');
    fireEvent.click(await screen.findByTestId('pickup-cancel-a'));
    fireEvent.click(await screen.findByRole('button', { name: 'Sí, cancelar retiro' }));
    expect(await screen.findByTestId('pickup-cancel-error')).toHaveTextContent(text);
  });

  it('en inglés', async () => {
    vi.spyOn(api, 'getShipments').mockResolvedValue([ship('a', 'solicitado', 'pickup_lak')]);
    renderWithProviders(<WithdrawalsList />, 'en');
    expect(await screen.findByRole('button', { name: 'Cancel withdrawal' })).toBeInTheDocument();
  });
});
