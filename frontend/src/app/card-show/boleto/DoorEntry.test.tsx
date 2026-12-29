/** §CARDSHOW-PUERTA §2.4 · CSB-23: «Registrar entrada» en el boleto, solo en un teléfono con el enlace guardado. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BoletoClient } from './BoletoClient';

vi.mock('@/lib/config', () => ({ config: { useMocks: false, apiBaseUrl: 'http://api.test/api/v1' } }));

const CODE = 'zUWwgLxDBYpKmWcG29L4uQ';
const CHECK = { status: 'paid', kind: 'pass', attendee: 'Beto P.', used: 0, entries: 3 };
const SCAN = { result: 'ok', kind: 'pass', id: 'p-1', attendee: 'Beto Inventado', isMinor: false, number: 'CS-000124', used: 1, entries: 3 };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s });
let scanStatus: number;
let calls: { url: string; init: RequestInit }[];

beforeEach(() => {
  scanStatus = 200;
  calls = [];
  window.localStorage.clear();
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('es-MX');
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return String(url).endsWith('/mostrador/scan') ? json(SCAN, scanStatus) : json(CHECK);
  });
  window.history.replaceState(null, '', `/card-show/boleto#${CODE}`);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('«Registrar entrada» en /card-show/boleto', () => {
  it('sin enlace guardado (el teléfono del comprador) no hay botón ni llamada al mostrador', async () => {
    render(<BoletoClient />);
    await screen.findByTestId('cs-state');
    expect(screen.queryByRole('button', { name: 'Registrar entrada' })).toBeNull();
    expect(calls.some((c) => c.url.includes('/mostrador/'))).toBe(false);
  });

  it('con enlace: llama `scan` con el código y el pase dice «PASE ANUAL · Entrada prioritaria»', async () => {
    window.localStorage.setItem('cs-mostrador-link', 'ENLACE');
    render(<BoletoClient />);
    await userEvent.click(await screen.findByRole('button', { name: 'Registrar entrada' }));
    expect(await screen.findByRole('heading', { name: 'PASE ANUAL · Entrada prioritaria' })).toBeInTheDocument();
    const scan = calls.find((c) => c.url.endsWith('/mostrador/scan'))!;
    expect(JSON.parse(scan.init.body as string)).toEqual({ code: CODE, attemptId: expect.any(String) });
    expect((scan.init.headers as Record<string, string>)['X-Mostrador-Token']).toBe('ENLACE');
    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.queryByTestId('door-result')).toBeNull();
  });

  it('en inglés dice «Check in»', async () => {
    window.localStorage.setItem('cs-mostrador-link', 'ENLACE');
    window.localStorage.setItem('cs-mostrador-lang', 'en');
    render(<BoletoClient />);
    expect(await screen.findByRole('button', { name: 'Check in' })).toBeInTheDocument();
  });

  it('401 ⇒ se borra el enlace y se dice', async () => {
    window.localStorage.setItem('cs-mostrador-link', 'ENLACE');
    scanStatus = 401;
    render(<BoletoClient />);
    await userEvent.click(await screen.findByRole('button', { name: 'Registrar entrada' }));
    expect(await screen.findByText(/Enlace vencido/)).toBeInTheDocument();
    await waitFor(() => expect(window.localStorage.getItem('cs-mostrador-link')).toBeNull());
  });
});
