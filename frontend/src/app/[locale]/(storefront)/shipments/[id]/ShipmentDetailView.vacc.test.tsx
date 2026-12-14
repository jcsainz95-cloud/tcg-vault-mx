import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import type { ShipmentDTO } from '@/types/contract';
import { ShipmentDetailView } from './ShipmentDetailView';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
beforeEach(() => vi.restoreAllMocks());

const base: ShipmentDTO = { id: 'shp-V', status: 'entregado', createdAt: '2026-12-01T10:00:00Z', items: [] };

describe('ShipmentDetailView · accesorios faltantes y retiro vacío (§2.6d)', () => {
  it('faltante pendiente: sin monto; reembolsado: con monto', async () => {
    vi.spyOn(api, 'getShipment').mockResolvedValue({
      ...base,
      vaultAccessoryLines: [
        { id: 'a1', name: 'Fundas', quantity: 3, missingQty: 1, missingRefund: { state: 'offered', lastAttemptFailed: false } },
        { id: 'a2', name: 'Dados', quantity: 2, missingQty: 1, missingRefund: { state: 'refunded', lastAttemptFailed: false, refundCents: 4500 } },
      ],
    });
    renderWithProviders(<ShipmentDetailView shipmentId="shp-V" />, 'es');
    const a1 = await screen.findByTestId('shipment-acc-missing-a1');
    expect(a1).toHaveTextContent('Faltante, pendiente de reembolso');
    expect(a1.textContent).not.toMatch(/\$/);
    expect(screen.getByTestId('shipment-acc-missing-a2')).toHaveTextContent(/Reembolsado: .*45/);
  });

  it('retiro cancelado por quedar vacío: lo dice y menciona el envío reembolsado', async () => {
    vi.spyOn(api, 'getShipment').mockResolvedValue({ ...base, status: 'cancelado', cancelReason: 'emptied_by_refund', refundedCents: 20300 });
    renderWithProviders(<ShipmentDetailView shipmentId="shp-V" />, 'es');
    expect(await screen.findByTestId('cancelled-emptied-note')).toHaveTextContent(/quedó sin productos.*devolvimos el envío/);
  });
});
