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
  it('`_4` §4.1: línea normal sin reembolso; solo `succeeded` dice «Reembolsada · MX$X»; 0 palabras de faltante', async () => {
    vi.spyOn(api, 'getShipment').mockResolvedValue({
      ...base,
      vaultAccessoryLines: [
        { id: 'a1', name: 'Fundas', quantity: 3, refund: null },
        { id: 'a2', name: 'Dados', quantity: 2, refund: { state: 'succeeded', refundCents: 4500 } },
      ],
    });
    const { container } = renderWithProviders(<ShipmentDetailView shipmentId="shp-V" />, 'es');
    expect(await screen.findByTestId('shipment-acc-refunded-a2')).toHaveTextContent(/Reembolsada · .*45/);
    expect(screen.queryByTestId('shipment-acc-refunded-a1')).not.toBeInTheDocument();
    expect(container.textContent).toContain('Fundas ×3');
    expect(container.textContent ?? '').not.toMatch(/faltante|no encontrada|dañada|reemplaz|pendiente de reembolso/i);
  });

  it('retiro cancelado por quedar vacío: lo dice y menciona el envío reembolsado', async () => {
    vi.spyOn(api, 'getShipment').mockResolvedValue({ ...base, status: 'cancelado', cancelReason: 'emptied_by_refund', refundedCents: 20300 });
    renderWithProviders(<ShipmentDetailView shipmentId="shp-V" />, 'es');
    expect(await screen.findByTestId('cancelled-emptied-note')).toHaveTextContent(/se reembolsó la compra.*devolvimos el envío.*siguen en tu bóveda/);
  });
});
