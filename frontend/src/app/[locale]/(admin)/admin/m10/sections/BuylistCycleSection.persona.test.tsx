import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { mockSettings } from '@/lib/mock/fixtures';
import { BuylistCycleSection } from './BuylistCycleSection';

/** §BUYLIST-PERSONA criterio 12: el plazo de entrega en persona se ve y se edita solo con la cuenta del dueño. */
const owner = vi.hoisted(() => ({ isOwner: true }));
vi.mock('../../_owner/useIsOwner', () => ({ useIsOwner: () => ({ isOwner: owner.isOwner, known: true, userId: 'u1' }) }));

beforeEach(() => {
  vi.restoreAllMocks();
  owner.isOwner = true;
});

describe('plazo de entrega en persona (M10)', () => {
  it('dueño: se ve, es editable y el PUT lleva solo esa clave', async () => {
    vi.spyOn(api, 'getSettings').mockResolvedValue({ ...mockSettings, buylistPersonaDeadlineDays: 7 });
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<BuylistCycleSection />, 'es');
    const input = (await screen.findByTestId('m10-cycle-buylistPersonaDeadlineDays')) as HTMLInputElement;
    expect(input.value).toBe('7');
    fireEvent.change(input, { target: { value: '10' } });
    fireEvent.click(screen.getByTestId('m10-cycle-save'));
    await waitFor(() => expect(put).toHaveBeenCalledWith({ buylistPersonaDeadlineDays: 10 }));
  });

  it('no dueño (aunque sea super_admin): el campo no se pinta', async () => {
    owner.isOwner = false;
    renderWithProviders(<BuylistCycleSection />, 'es');
    await screen.findByTestId('m10-cycle-buylistMinimumRequestCents');
    expect(screen.queryByTestId('m10-cycle-buylistPersonaDeadlineDays')).toBeNull();
  });
});
