import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { config } from '@/lib/config';
import * as client from '@/lib/api-client';
import { ApiClientError } from '@/lib/api-client';
import * as download from '@/lib/download';
import { mockInventory, mockLocations } from '@/lib/mock/fixtures';
import type { AdminInventoryItemDetailDTO } from '@/types/contract';
import { ItemDetailModal } from './ItemDetailModal';

vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/admin/m1',
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));
const roleState = vi.hoisted(() => ({ role: 'super_admin' }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: roleState.role, setRole: () => {}, isSuperAdmin: roleState.role === 'super_admin', canSwitchRole: false }),
}));

const item: AdminInventoryItemDetailDTO = { ...mockInventory[0], folio: 'INV-000123', movements: [], sealedProductId: null };

beforeEach(() => {
  roleState.role = 'super_admin';
  vi.spyOn(api, 'getAdminInventoryItem').mockResolvedValue(item);
});
afterEach(() => {
  vi.restoreAllMocks();
  config.useMocks = true;
});

async function open(locale: 'es' | 'en' = 'es') {
  renderWithProviders(<ItemDetailModal itemId="inv-1001" onClose={() => {}} locations={mockLocations} />, locale);
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByText('INV-000123');
  return dialog;
}

describe('§BITACORA §4 · detalle de pieza', () => {
  it('súper-admin: junto a «Historial de movimientos» descarga mandando solo el folio', async () => {
    const dialog = await open();
    config.useMocks = false;
    const get = vi.spyOn(client, 'requestBlob').mockResolvedValue({ blob: new Blob(['x']), filename: null });
    const save = vi.spyOn(download, 'downloadBlobFile').mockImplementation(() => {});
    const section = within(dialog).getByRole('heading', { name: 'Historial de movimientos' }).closest('section')!;
    fireEvent.click(within(section).getByRole('button', { name: 'Descargar historial de esta pieza' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(get).toHaveBeenCalledWith('/admin/reports/inventory-log.csv', {
      query: { card: undefined, folio: 'INV-000123', from: undefined, to: undefined },
    });
  });

  it('en inglés', async () => {
    const dialog = await open('en');
    expect(within(dialog).getByRole('button', { name: "Download this item's history" })).toBeInTheDocument();
  });

  it('429: aviso dentro del detalle', async () => {
    const dialog = await open();
    config.useMocks = false;
    vi.spyOn(client, 'requestBlob').mockRejectedValue(new ApiClientError(429, { code: 'RATE_LIMITED', message: 'x' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Descargar historial de esta pieza' }));
    expect(await within(dialog).findByText('Demasiadas solicitudes, intenta más tarde.')).toBeInTheDocument();
  });

  it('operador: no ve el botón', async () => {
    roleState.role = 'vault_operator';
    const dialog = await open();
    expect(within(dialog).queryByRole('button', { name: /Descargar historial/ })).not.toBeInTheDocument();
  });
});
