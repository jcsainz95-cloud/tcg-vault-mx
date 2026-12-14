import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { VaultAccessoriesPanel } from './VaultAccessoriesPanel';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

beforeEach(() => vi.restoreAllMocks());

describe('Bóveda · accesorios en custodia (BWA-14)', () => {
  it('muestra unidades y pedidos, sin precios, con el enlace para retirar', async () => {
    vi.spyOn(api, 'getVaultAccessories').mockResolvedValue({
      data: [{ accessoryId: 'acc-1', name: 'Penny sleeves x100', category: 'sleeves', photoVersion: 1, units: 3, lines: [{ orderId: 'o1', orderNumber: 'TCG-000123', units: 3 }] }],
    });
    renderWithProviders(<VaultAccessoriesPanel />, 'es');
    const row = await screen.findByTestId('vault-accessory-acc-1');
    expect(row).toHaveTextContent('Penny sleeves x100');
    expect(row).toHaveTextContent('3 unidades');
    expect(row).toHaveTextContent('TCG-000123');
    expect(row.textContent).not.toMatch(/\$|MXN/);
    expect(screen.getByRole('link', { name: 'Retirar con mis cartas' })).toHaveAttribute('href', '/shipments');
  });

  it('sin accesorios: texto vacío, sin botón', async () => {
    vi.spyOn(api, 'getVaultAccessories').mockResolvedValue({ data: [] });
    renderWithProviders(<VaultAccessoriesPanel />, 'en');
    expect(await screen.findByTestId('vault-accessories-empty')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
