/**
 * §CARDSHOW-BOLETOS §11: «Comprar antes de abrir». La liga es un secreto de 24 h: solo se pide cuando el dueño la pide.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';
import { config } from '@/lib/config';
import { PreviewLink } from './PreviewLink';
import { PassSeasonPanel } from './PassSeasonPanel';

const m = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/lib/api-client', async (orig) => ({ ...(await orig<typeof import('@/lib/api-client')>()), apiRequest: m.request }));

const URL_ = 'https://www.tcghunt.mx/card-show/comprar#preview=tok.prueba';
const calls = () => m.request.mock.calls.filter((c) => String(c[0]).includes('preview-link'));

beforeEach(() => {
  (config as { useMocks: boolean }).useMocks = false;
  m.request.mockReset().mockImplementation(async (path: string) => {
    if (path.includes('preview-link')) return { url: URL_, expiresAt: '2027-01-11T18:30:00Z' };
    return { priceCents: 15000, capacity: 200, salesOpenAt: '2027-01-15T06:00:00Z', onlineSalesEnabled: false, onCancel: 'share', editions: [] };
  });
});

const mocks = config.useMocks;
afterEach(() => {
  (config as { useMocks: boolean }).useMocks = mocks;
});

const button = () => screen.getByRole('button', { name: 'Comprar antes de abrir' });

describe('«Comprar antes de abrir»', () => {
  it('no pide la liga sola; al pulsar la enseña para abrir o copiar, hasta cuándo sirve y que se cobra de verdad', async () => {
    const u = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const log = vi.spyOn(console, 'log');
    renderWithProviders(<PreviewLink kind="day" />, 'es');
    expect(calls()).toHaveLength(0);
    await u.click(button());
    const box = await screen.findByTestId('cs-preview-day');
    expect(calls()).toEqual([['/admin/card-show/preview-link', { method: 'POST', body: {} }]]);
    expect(within(box).getByLabelText('Liga de prueba')).toHaveValue(URL_);
    expect(within(box).getByRole('link', { name: 'Abrir la liga' })).toHaveAttribute('href', URL_);
    expect(within(box).getByRole('link', { name: 'Abrir la liga' })).toHaveAttribute('rel', 'noreferrer');
    expect(box).toHaveTextContent(/Sirve hasta el 11 ene 2027.*12:30.*Ciudad de México/);
    expect(box).toHaveTextContent('La compra se cobra de verdad.');
    await u.click(within(box).getByRole('button', { name: 'Copiar' }));
    expect(write).toHaveBeenCalledWith(URL_);
    expect(await within(box).findByRole('button', { name: 'Copiada' })).toBeInTheDocument();
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it('para el pase inserta ?pase antes del #', async () => {
    const u = userEvent.setup();
    renderWithProviders(<PreviewLink kind="pass" />, 'es');
    await u.click(button());
    expect(await screen.findByLabelText('Liga de prueba')).toHaveValue('https://www.tcghunt.mx/card-show/comprar?pase#preview=tok.prueba');
  });

  it('si el servidor no la da, se avisa y no se enseña ninguna liga', async () => {
    const u = userEvent.setup();
    m.request.mockRejectedValue(new ApiClientError(403, { code: 'FORBIDDEN', message: 'x' }));
    renderWithProviders(<PreviewLink kind="day" />, 'es');
    await u.click(button());
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo generar la liga.');
    expect(screen.queryByLabelText('Liga de prueba')).toBeNull();
  });

  it('el panel del Pase anual trae el botón y no pide la liga al abrirse', async () => {
    renderWithProviders(<PassSeasonPanel />, 'es');
    expect(await screen.findByRole('button', { name: 'Comprar antes de abrir' })).toBeInTheDocument();
    expect(calls()).toHaveLength(0);
  });
});
