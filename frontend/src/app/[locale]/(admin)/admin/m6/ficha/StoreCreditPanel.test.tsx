import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import * as creditApi from '@/lib/api/store-credit';
import { StoreCreditPanel } from './StoreCreditPanel';

beforeEach(() => vi.restoreAllMocks());

describe('§CREDITO-TIENDA · ficha del cliente', () => {
  it('ajuste que resta: exige motivo y manda centavos con signo y `clientRequestId`', async () => {
    vi.spyOn(creditApi, 'getUserStoreCredit').mockResolvedValue({
      balanceCents: 50000, reservedCents: 0, frozen: false, page: 1, pageSize: 20, total: 1,
      data: [{ id: 'e', kind: 'ajuste', amountCents: 50000, createdAt: '2026-12-01T00:00:00Z', reason: 'compensación', actor: { userId: 'a', name: 'Dueño' } }],
    });
    const adjust = vi.spyOn(creditApi, 'adjustStoreCredit').mockResolvedValue({});
    const user = userEvent.setup();
    renderWithProviders(<StoreCreditPanel userId="u1" isSuperAdmin />);
    expect(await screen.findByText('compensación')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ajustar saldo' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'Restar' }));
    await user.type(within(dialog).getByLabelText('Monto (MXN)'), '12.50');
    expect(within(dialog).getByRole('button', { name: 'Restar MX$12.50' })).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Motivo'), 'error de captura');
    await user.click(within(dialog).getByRole('button', { name: 'Restar MX$12.50' }));
    await waitFor(() => expect(adjust).toHaveBeenCalled());
    expect(adjust.mock.calls[0]).toEqual(['u1', { amountCents: -1250, reason: 'error de captura', clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/) }]);
  });

  it('quien no es súper-admin no ve el botón de ajuste', async () => {
    vi.spyOn(creditApi, 'getUserStoreCredit').mockResolvedValue({ balanceCents: 0, reservedCents: 0, frozen: false, page: 1, pageSize: 20, total: 0, data: [] });
    renderWithProviders(<StoreCreditPanel userId="u1" isSuperAdmin={false} />);
    await screen.findByTestId('ficha-store-credit');
    expect(screen.queryByRole('button', { name: 'Ajustar saldo' })).toBeNull();
  });
});
