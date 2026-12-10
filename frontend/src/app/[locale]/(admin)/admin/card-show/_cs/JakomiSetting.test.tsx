/**
 * Interruptor «× Jakomi» (CSR-15/26): fija la ruta `PUT /admin/settings` con `cardShowJakomiCollab` y que un fallo de
 * GET/PUT NO pinte «Encendido» como si hubiera guardado (M-2/M-3 del gate §CS-RECUPERA).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';

const api = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock('@/lib/api-client', async (orig) => ({ ...(await orig<typeof import('@/lib/api-client')>()), apiRequest: api.apiRequest }));
import { JakomiSetting } from './EventsTab';
import { putCsJakomiCollab } from '@/lib/api/card-show-events';

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('cardShowJakomiCollab', () => {
  it('PUT /admin/settings con { cardShowJakomiCollab }', async () => {
    api.apiRequest.mockResolvedValueOnce({ cardShowJakomiCollab: false });
    await expect(putCsJakomiCollab(false)).resolves.toBe(false);
    expect(api.apiRequest).toHaveBeenCalledWith('/admin/settings', { method: 'PUT', body: { cardShowJakomiCollab: false } });
  });

  it('si el GET falla no pinta «Encendido»: avisa y reintenta', async () => {
    api.apiRequest.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ cardShowJakomiCollab: false });
    const u = userEvent.setup();
    renderWithProviders(<JakomiSetting />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/No pudimos/);
    expect(screen.queryByText('Encendido')).toBeNull();
    await u.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.getByRole('switch')).toHaveTextContent('Apagado'));
  });

  it('si el PUT falla mantiene el estado, avisa y no dice «Guardado»', async () => {
    api.apiRequest.mockResolvedValueOnce({ cardShowJakomiCollab: true }).mockRejectedValueOnce(new Error('boom'));
    const u = userEvent.setup();
    renderWithProviders(<JakomiSetting />);
    await waitFor(() => expect(screen.getByRole('switch')).toBeEnabled());
    await u.click(screen.getByRole('switch'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(/Guardado/)).toBeNull();
    expect(api.apiRequest).toHaveBeenLastCalledWith('/admin/settings', { method: 'PUT', body: { cardShowJakomiCollab: false } });
  });

  it('«Reintentar» tras un PUT fallido reenvía el PUT y no usa aria-checked=mixed', async () => {
    api.apiRequest.mockResolvedValueOnce({ cardShowJakomiCollab: true }).mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ cardShowJakomiCollab: false });
    const u = userEvent.setup();
    renderWithProviders(<JakomiSetting />);
    await waitFor(() => expect(screen.getByRole('switch')).toBeEnabled());
    await u.click(screen.getByRole('switch'));
    await screen.findByRole('alert');
    expect(screen.getByRole('switch')).not.toHaveAttribute('aria-checked', 'mixed');
    await u.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(api.apiRequest).toHaveBeenCalledTimes(3));
    expect(api.apiRequest).toHaveBeenLastCalledWith('/admin/settings', { method: 'PUT', body: { cardShowJakomiCollab: false } });
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});
