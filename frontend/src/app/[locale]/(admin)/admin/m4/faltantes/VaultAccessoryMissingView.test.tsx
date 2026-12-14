import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { VaultAccessoryMissingView } from './VaultAccessoryMissingView';
import * as vaccApi from '@/lib/api/vault-accessories';
import type { VaultAccessoryMissingRowDTO } from '@/types/contract';

const role = { superAdmin: true };
vi.mock('@/lib/role', async (orig) => ({
  ...(await orig<typeof import('@/lib/role')>()),
  useRole: () => ({ role: role.superAdmin ? 'super_admin' : 'vault_operator', setRole: () => {}, isSuperAdmin: role.superAdmin, canSwitchRole: false }),
}));

const row = (over: Partial<VaultAccessoryMissingRowDTO> = {}): VaultAccessoryMissingRowDTO => ({
  shipmentId: 'shp-1',
  shipmentFolio: 'R-0001',
  shipmentStatus: 'entregado',
  lineId: 'val-1',
  accessoryName: 'Fundas rojas',
  photo: null,
  missingQty: 2,
  refundCents: 9900,
  state: 'offered',
  lastAttemptFailed: false,
  customer: { userId: 'u1', fullName: 'Ana', email: 'ana@x.mx' },
  ...over,
});

beforeEach(() => vi.restoreAllMocks());

describe('Faltantes por reembolsar (BWA-36)', () => {
  it('lista retiros entregados y reembolsa con el monto del servidor', async () => {
    role.superAdmin = true;
    const list = vi.spyOn(vaccApi, 'getVaultAccessoryMissing').mockResolvedValue({ data: [row()], page: 1, pageSize: 20, total: 1 });
    const spy = vi.spyOn(vaccApi, 'refundMissingVaultAccessoryLine').mockResolvedValue({ refunds: [], missingRefund: { refundCents: 9900, state: 'refunded' } });
    renderWithProviders(<VaultAccessoryMissingView />, 'es');
    const li = await screen.findByTestId('vacc-missing-val-1');
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ state: 'offered' }));
    fireEvent.click(within(li).getByRole('button', { name: /Reembolsar/ }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith('shp-1', 'val-1', 9900));
  });

  it('operador: ve el faltante pero el botón está deshabilitado', async () => {
    role.superAdmin = false;
    vi.spyOn(vaccApi, 'getVaultAccessoryMissing').mockResolvedValue({ data: [row({ lastAttemptFailed: true })], page: 1, pageSize: 20, total: 1 });
    renderWithProviders(<VaultAccessoryMissingView />, 'es');
    const li = await screen.findByTestId('vacc-missing-val-1');
    expect(within(li).getByRole('button', { name: /Reembolsar/ })).toBeDisabled();
    expect(within(li).getByText('Falló, reintenta')).toBeInTheDocument();
  });
});
