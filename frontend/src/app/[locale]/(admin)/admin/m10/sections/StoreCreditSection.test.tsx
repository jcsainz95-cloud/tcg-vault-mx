import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import type { SettingsDTO } from '@/types/contract';
import { StoreCreditSection } from './StoreCreditSection';

vi.mock('@/lib/role', () => ({ useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }) }));

const settings = { storeCreditEnabled: 'off', storeCreditBonusPct: 10, storeCreditScope: ['raw'] } as unknown as SettingsDTO;

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('§CREDITO-TIENDA · M10', () => {
  it('guarda SOLO las claves que cambiaron; fuera de 0..50 no se manda', async () => {
    vi.spyOn(api, 'getSettings').mockResolvedValue(settings);
    const save = vi.spyOn(api, 'updateSettings').mockResolvedValue(settings);
    const user = userEvent.setup();
    renderWithProviders(<StoreCreditSection />);
    const pct = await screen.findByLabelText('Porcentaje extra sobre el efectivo');
    await user.clear(pct);
    await user.type(pct, '51');
    expect(screen.getByTestId('m10-store-credit-save')).toBeDisabled();
    await user.clear(pct);
    await user.type(pct, '12');
    await user.click(screen.getByRole('switch', { name: 'Ofrecer crédito en tienda' }));
    await user.click(screen.getByTestId('m10-store-credit-save'));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ storeCreditEnabled: 'on', storeCreditBonusPct: 12 }));
  });

  it('servidor sin los ajustes: lo dice, sin campos', async () => {
    vi.spyOn(api, 'getSettings').mockResolvedValue({} as SettingsDTO);
    renderWithProviders(<StoreCreditSection />);
    expect(await screen.findByText(/todavía no tiene estos ajustes/)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
  });
});
