import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { config } from '@/lib/config';
import * as client from '@/lib/api-client';
import { ApiClientError } from '@/lib/api-client';
import * as download from '@/lib/download';
import { MOCK_CUSTOMER_PIECE } from '@/lib/api/inventory-folio';
import { PieceByFolioDialog } from './PieceByFolioDialog';

/** §BITACORA §4: la ficha de «Buscar por folio» también descarga el historial (solo súper-admin). */
const roleState = vi.hoisted(() => ({ role: 'super_admin' }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: roleState.role, setRole: () => {}, isSuperAdmin: roleState.role === 'super_admin', canSwitchRole: false }),
}));

beforeEach(() => {
  roleState.role = 'super_admin';
  config.useMocks = false;
});
afterEach(() => {
  vi.restoreAllMocks();
  config.useMocks = true;
});

const open = (locale: 'es' | 'en' = 'es') => renderWithProviders(<PieceByFolioDialog piece={MOCK_CUSTOMER_PIECE} onClose={() => {}} />, locale);
const NAME = 'Descargar historial de esta pieza';

describe('PieceByFolioDialog · historial', () => {
  it('súper-admin: descarga mandando solo el folio', async () => {
    const get = vi.spyOn(client, 'requestBlob').mockResolvedValue({ blob: new Blob(['x']), filename: null });
    const save = vi.spyOn(download, 'downloadBlobFile').mockImplementation(() => {});
    open();
    fireEvent.click(screen.getByRole('button', { name: NAME }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(get).toHaveBeenCalledWith('/admin/reports/inventory-log.csv', {
      query: { card: undefined, folio: 'INV-001306', from: undefined, to: undefined },
    });
  });

  it('en inglés', () => {
    open('en');
    expect(screen.getByRole('button', { name: "Download this item's history" })).toBeInTheDocument();
  });

  it('429: aviso dentro de la ficha', async () => {
    vi.spyOn(client, 'requestBlob').mockRejectedValue(new ApiClientError(429, { code: 'RATE_LIMITED', message: 'x' }));
    open();
    fireEvent.click(screen.getByRole('button', { name: NAME }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Demasiadas solicitudes, intenta más tarde.');
  });

  it('operador: no ve el botón', () => {
    roleState.role = 'vault_operator';
    open();
    expect(screen.getByTestId('piece-by-folio')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: NAME })).not.toBeInTheDocument();
  });
});
