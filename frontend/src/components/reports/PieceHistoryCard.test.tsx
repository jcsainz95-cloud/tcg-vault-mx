import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { config } from '@/lib/config';
import * as client from '@/lib/api-client';
import { ApiClientError } from '@/lib/api-client';
import * as download from '@/lib/download';
import { PieceHistoryCard } from './PieceHistoryCard';

/** §BITACORA §4: tarjeta «Historial de piezas» de Reportes › Inventario. */
const BOM_CSV = new Blob(['\uFEFFFolio de la pieza\r\n'], { type: 'text/csv;charset=utf-8' });
const PATH = '/admin/reports/inventory-log.csv';
const NEED_FILTER = 'Elige una carta, un folio o un rango de hasta 92 días.';

let get: ReturnType<typeof vi.spyOn>;
let save: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  config.useMocks = false;
  get = vi.spyOn(client, 'requestBlob').mockResolvedValue({ blob: BOM_CSV, filename: null });
  save = vi.spyOn(download, 'downloadBlobFile').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  config.useMocks = true;
});

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name = 'Descargar historial (CSV)') => fireEvent.click(screen.getByRole('button', { name }));
const query = () => (get.mock.calls[0]![1] as { query: Record<string, string | undefined> }).query;

describe('PieceHistoryCard', () => {
  it('pinta título, ayuda, cuatro campos con etiqueta y el botón (ES)', () => {
    renderWithProviders(<PieceHistoryCard />);
    expect(screen.getByRole('heading', { name: 'Historial de piezas' })).toBeInTheDocument();
    expect(screen.getByText('De cada pieza: cómo entró, quién la dio de alta, de qué compra viene y en qué pedido salió.')).toBeInTheDocument();
    for (const l of ['Carta o número', 'Folio de la pieza', 'Desde', 'Hasta']) expect(screen.getByLabelText(l)).toBeInTheDocument();
  });

  it('textos en inglés', () => {
    renderWithProviders(<PieceHistoryCard />, 'en');
    expect(screen.getByRole('heading', { name: 'Item history' })).toBeInTheDocument();
    expect(screen.getByText('For each item: how it came in, who added it, which purchase it came from and which order it left in.')).toBeInTheDocument();
    for (const l of ['Card or number', 'Item ID', 'From', 'To']) expect(screen.getByLabelText(l)).toBeInTheDocument();
    press('Download history (CSV)');
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a card, an item ID or a range of up to 92 days.');
  });

  it('viajan card, folio, from y to recortados; el archivo se guarda sin tocar sus bytes', async () => {
    renderWithProviders(<PieceHistoryCard />);
    type('Carta o número', '  chespin 058 ');
    type('Folio de la pieza', ' INV-000123 ');
    type('Desde', '2026-01-01');
    type('Hasta', '2026-12-01');
    press();
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(get.mock.calls[0]![0]).toBe(PATH);
    expect(query()).toEqual({ card: 'chespin 058', folio: 'INV-000123', from: '2026-01-01', to: '2026-12-01' });
    expect(save).toHaveBeenCalledWith('historial-piezas_2026-01-01_2026-12-01.csv', BOM_CSV);
  });

  it('solo carta: sin fechas; el nombre usa «inicio» y hoy', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-22T18:00:00Z'));
    renderWithProviders(<PieceHistoryCard />);
    type('Carta o número', 'chespin 058');
    press();
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(query()).toEqual({ card: 'chespin 058', folio: undefined, from: undefined, to: undefined });
    expect(save).toHaveBeenCalledWith('historial-piezas_inicio_2026-12-22.csv', BOM_CSV);
  });

  it('usa el nombre que manda el servidor', async () => {
    get.mockResolvedValue({ blob: BOM_CSV, filename: 'historial-piezas_inicio_2026-12-20.csv' });
    renderWithProviders(<PieceHistoryCard />);
    type('Folio de la pieza', 'INV-1');
    press();
    await waitFor(() => expect(save).toHaveBeenCalledWith('historial-piezas_inicio_2026-12-20.csv', BOM_CSV));
  });

  it.each([
    ['sin nada', {}, NEED_FILTER],
    ['93 días sin carta ni folio', { Desde: '2026-01-01', Hasta: '2026-04-03' }, NEED_FILTER],
    ['desde posterior a hasta sin carta', { Desde: '2026-02-02', Hasta: '2026-02-01' }, NEED_FILTER],
    ['una sola fecha sin carta', { Desde: '2026-02-02' }, NEED_FILTER],
    ['una sola fecha con carta', { 'Carta o número': 'chespin', Hasta: '2026-02-02' }, 'Pon las dos fechas o ninguna.'],
    ['desde posterior a hasta con folio', { 'Folio de la pieza': 'INV-1', Desde: '2026-02-02', Hasta: '2026-02-01' }, '«Desde» no puede ser posterior a «Hasta».'],
    ['carta de 1 carácter', { 'Carta o número': 'c' }, 'Escribe entre 2 y 80 caracteres.'],
    ['carta de 81 caracteres', { 'Carta o número': 'c'.repeat(81) }, 'Escribe entre 2 y 80 caracteres.'],
  ])('%s: avisa y no pide nada', (_name, fields, message) => {
    renderWithProviders(<PieceHistoryCard />);
    for (const [l, v] of Object.entries(fields)) type(l, v as string);
    press();
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    ['92 días exactos', { Desde: '2026-01-01', Hasta: '2026-04-02' }],
    ['más de 92 días con carta', { 'Carta o número': 'ch', Desde: '2025-01-01', Hasta: '2026-04-03' }],
    ['carta de 80 caracteres', { 'Carta o número': 'c'.repeat(80) }],
  ])('%s: sí pide', async (_name, fields) => {
    renderWithProviders(<PieceHistoryCard />);
    for (const [l, v] of Object.entries(fields)) type(l, v);
    press();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
  });

  it.each([
    ['422 EXPORT_TOO_LARGE', new ApiClientError(422, { code: 'EXPORT_TOO_LARGE', message: 'too large', details: { limit: 20000 } }), 'Son demasiadas filas; acorta las fechas.'],
    ['429', new ApiClientError(429, { code: 'RATE_LIMITED', message: 'slow down' }), 'Demasiadas solicitudes, intenta más tarde.'],
    ['red caída', new TypeError('Failed to fetch'), 'Error del servidor. Intenta de nuevo.'],
  ])('%s: muestra el aviso y no guarda archivo', async (_name, error, message) => {
    get.mockRejectedValue(error);
    renderWithProviders(<PieceHistoryCard />);
    type('Folio de la pieza', 'INV-1');
    press();
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    ['fechas sueltas', { 'Card or number': 'chespin', To: '2026-02-02' }, 'Enter both dates or neither.'],
    ['orden', { 'Item ID': 'INV-1', From: '2026-02-02', To: '2026-02-01' }, '“From” can\'t be after “To”.'],
    ['largo de carta', { 'Card or number': 'c' }, 'Type 2 to 80 characters.'],
  ])('aviso en inglés ratificado: %s', (_name, fields, message) => {
    renderWithProviders(<PieceHistoryCard />, 'en');
    for (const [l, v] of Object.entries(fields)) type(l, v as string);
    press('Download history (CSV)');
    expect(screen.getByRole('alert')).toHaveTextContent(message);
  });

  it('al corregir un campo se retira el aviso anterior', () => {
    renderWithProviders(<PieceHistoryCard />);
    press();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    type('Folio de la pieza', 'INV-1');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
