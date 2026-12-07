import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { mockSettings } from '@/lib/mock/fixtures';
import { OrderRecoverySection } from './OrderRecoverySection';

beforeEach(() => vi.restoreAllMocks());

describe('§PEDIDOS-FALLIDOS PF-14 · interruptor del correo de recuperación', () => {
  it('sin la clave ⇒ encendido por defecto; apagar manda off', async () => {
    vi.spyOn(api, 'getSettings').mockResolvedValue({ ...mockSettings });
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue({ ...mockSettings, orderRecoveryEmailEnabled: false });
    renderWithProviders(<OrderRecoverySection />, 'es');
    expect(await screen.findByTestId('order-recovery-state')).toHaveTextContent('Ahora: encendido');
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Enviar correo de recuperación a quien no terminó de pagar')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('order-recovery-toggle'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toEqual({ orderRecoveryEmailEnabled: false });
  });
  it('apagado ⇒ encender manda on', async () => {
    vi.spyOn(api, 'getSettings').mockResolvedValue({ ...mockSettings, orderRecoveryEmailEnabled: false });
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue({ ...mockSettings, orderRecoveryEmailEnabled: true });
    renderWithProviders(<OrderRecoverySection />, 'es');
    expect(await screen.findByTestId('order-recovery-state')).toHaveTextContent('Ahora: apagado');
    fireEvent.click(screen.getByTestId('order-recovery-toggle'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toEqual({ orderRecoveryEmailEnabled: true });
  });
});
