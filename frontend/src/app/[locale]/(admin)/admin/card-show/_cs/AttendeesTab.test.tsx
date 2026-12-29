/**
 * §CARDSHOW-BOLETOS §11 (CSB-44, CSB-50): «Asistentes» y su descarga. Solo los campos nombrados: nunca correo ni celular.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';
import { config } from '@/lib/config';
import { AttendeesTab } from './AttendeesTab';

const m = vi.hoisted(() => ({ request: vi.fn(), blob: vi.fn(), download: vi.fn() }));
vi.mock('@/lib/api-client', async (orig) => ({ ...(await orig<typeof import('@/lib/api-client')>()), apiRequest: m.request, requestBlob: m.blob }));
vi.mock('./shared', async (orig) => ({ ...(await orig<typeof import('./shared')>()), triggerBlobDownload: m.download }));

const PATH = '/admin/card-show/events/e2/attendees';
const DAYS = [{ id: 'd1', date: '2027-04-17', opensAt: '10:00', closesAt: '19:00' }, { id: 'd2', date: '2027-04-18', opensAt: '10:00', closesAt: '18:00' }];
// El servidor no debe mandar correo ni celular; aunque los mandara (y un token), no se pintan.
const ITEM = {
  kind: 'day', id: 'id-interno-1', attendee: 'Ana Prueba', isMinor: true, date: '2027-04-17', tier: 'early', priceCents: 6000, origin: 'online', paymentMethod: 'card',
  arrivals: ['2027-04-17T17:05:00Z'], used: null, entries: null,
  email: 'ana@ejemplo.test', phone: '5512345678', qrToken: 'QR-SECRETO',
  order: { number: 'CS-000007', buyerName: 'Beto Prueba', email: 'beto@ejemplo.test', phone: '5598765432' },
};
const PASS_ITEM = { ...ITEM, kind: 'pass', id: 'id-interno-2', attendee: 'Caro Prueba', isMinor: false, date: null, tier: null, priceCents: 15000, paymentMethod: 'cash', arrivals: [], used: 1, entries: 3 };

const mocks = config.useMocks;
beforeEach(() => {
  (config as { useMocks: boolean }).useMocks = false;
  m.request.mockReset().mockImplementation(async (_p: string, o?: { query?: { kind?: string } }) => ({ total: 1, page: 1, pageSize: 50, items: [o?.query?.kind === 'pass' ? PASS_ITEM : ITEM] }));
  m.blob.mockReset().mockResolvedValue({ blob: new Blob(['x']), filename: 'asistentes.csv' });
  m.download.mockReset();
});
afterEach(() => {
  (config as { useMocks: boolean }).useMocks = mocks;
});

const show = (locale: 'es' | 'en' = 'es') => renderWithProviders(<AttendeesTab eventId="e2" days={DAYS} />, locale);
const lastQuery = () => m.request.mock.calls[m.request.mock.calls.length - 1][1].query as Record<string, unknown>;

describe('Asistentes', () => {
  it('pinta SOLO los campos nombrados: nunca correo, celular, id ni QR', async () => {
    show();
    const row = (await screen.findAllByRole('row'))[1];
    for (const text of ['Ana Prueba', 'Menor', '17 abr', 'Early Bird', 'MX$60.00', 'En línea', 'Tarjeta', '11:05', 'CS-000007', 'Beto Prueba']) expect(row).toHaveTextContent(text);
    expect(document.body.innerHTML).not.toMatch(/ejemplo\.test|5512345678|5598765432|QR-SECRETO|id-interno/);
    expect(screen.queryByRole('button', { name: /reenviar/i })).toBeNull();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Asistente', 'Fecha', 'Tarifa', 'Precio', 'Cómo compró', 'Llegadas', 'Compra']);
    expect(m.request).toHaveBeenCalledWith(PATH, { query: { kind: 'day', page: 1 } });
  });

  it('filtra por día, tarifa, origen, llegada y nombre o número', async () => {
    const u = userEvent.setup();
    show();
    await screen.findByText('Ana Prueba');
    await u.selectOptions(screen.getByLabelText('Día'), 'd2');
    await u.selectOptions(screen.getByLabelText('Tarifa'), 'early');
    await u.selectOptions(screen.getByLabelText('Dónde compró'), 'online');
    await u.selectOptions(screen.getByLabelText('¿Ya llegó?'), 'no');
    await u.type(screen.getByLabelText('Nombre o número de compra'), 'CS-000007');
    await u.click(screen.getByRole('button', { name: 'Buscar' }));
    await waitFor(() => expect(lastQuery()).toEqual({ kind: 'day', dayId: 'd2', tier: 'early', origin: 'online', arrived: 'no', q: 'CS-000007', page: 1 }));
  });

  it('pases: sin filtro de día ni tarifa, con entradas usadas', async () => {
    const u = userEvent.setup();
    show();
    await screen.findByText('Ana Prueba');
    await u.selectOptions(screen.getByLabelText('Día'), 'd2');
    await u.selectOptions(screen.getByLabelText('Qué ver'), 'pass');
    const row = await screen.findByText('Caro Prueba').then((e) => e.closest('tr') as HTMLElement);
    expect(row).toHaveTextContent('1 de 3 entradas usadas');
    expect(row).toHaveTextContent('Efectivo');
    expect(screen.queryByLabelText('Día')).toBeNull();
    expect(screen.queryByLabelText('Tarifa')).toBeNull();
    expect(lastQuery()).toEqual({ kind: 'pass', page: 1 });
  });

  it('páginas de 50', async () => {
    const u = userEvent.setup();
    m.request.mockImplementation(async (_p: string, o: { query: { page: number } }) => ({ total: 51, page: o.query.page, pageSize: 50, items: [ITEM] }));
    show();
    expect(await screen.findByText('Página 1 de 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    await u.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByText('Página 2 de 2')).toBeInTheDocument();
    expect(lastQuery()).toEqual({ kind: 'day', page: 2 });
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
  });

  it('vacío y error tienen su estado', async () => {
    m.request.mockResolvedValue({ total: 0, page: 1, pageSize: 50, items: [] });
    show();
    expect(await screen.findByText('No hay nadie con esos filtros.')).toBeInTheDocument();
  });

  it('error', async () => {
    m.request.mockRejectedValue(new ApiClientError(500, { code: 'INTERNAL', message: 'x' }));
    show();
    expect(await screen.findByRole('button', { name: /reintentar/i })).toBeInTheDocument();
  });

  it('la descarga pide para qué, manda los mismos filtros sin página y guarda el archivo', async () => {
    const u = userEvent.setup();
    show();
    await screen.findByText('Ana Prueba');
    await u.selectOptions(screen.getByLabelText('Dónde compró'), 'door');
    await u.click(screen.getByRole('button', { name: 'Descargar lista (CSV)' }));
    const dialog = screen.getByRole('dialog');
    await u.selectOptions(within(dialog).getByLabelText('Finalidad'), 'other');
    expect(within(dialog).getByRole('button', { name: 'Descargar' })).toBeDisabled();
    await u.type(within(dialog).getByLabelText('Cuál (obligatorio)'), 'Revisar la puerta');
    await u.click(within(dialog).getByRole('button', { name: 'Descargar' }));
    await waitFor(() => expect(m.download).toHaveBeenCalledWith(expect.any(Blob), 'asistentes.csv'));
    expect(m.blob).toHaveBeenCalledWith(`${PATH}/export.csv`, { query: { kind: 'day', origin: 'door', purpose: 'other', purposeNote: 'Revisar la puerta' } });
  });

  it('429: dice el límite de descargas', async () => {
    const u = userEvent.setup();
    m.blob.mockRejectedValue(new ApiClientError(429, { code: 'RATE_LIMITED', message: 'x' }));
    show();
    await screen.findByText('Ana Prueba');
    await u.click(screen.getByRole('button', { name: 'Descargar lista (CSV)' }));
    await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Descargar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Llegaste al límite de 10 descargas por hora.');
    expect(m.download).not.toHaveBeenCalled();
  });
});
