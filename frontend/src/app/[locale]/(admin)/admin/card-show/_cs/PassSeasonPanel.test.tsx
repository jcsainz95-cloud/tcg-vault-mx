/**
 * §CARDSHOW-BOLETOS E1 · panel del Pase anual (temporada).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';
import type { CsPassSeason } from '@/lib/api/card-show-pass';
import { PassSeasonPanel } from './PassSeasonPanel';

const m = vi.hoisted(() => ({ getCsPassSeason: vi.fn(), putCsPassSeason: vi.fn() }));
vi.mock('@/lib/api/card-show-pass', async (orig) => ({ ...(await orig<typeof import('@/lib/api/card-show-pass')>()), ...m }));

const NEW: CsPassSeason = {
  year: 2027, saved: false, priceCents: null, capacity: null, salesOpenAt: null, salesLastDay: null, onlineSalesEnabled: false, onCancel: 'share',
  entries: 3, sold: 0, reserved: 0, lastSaleDay: null, editions: [], shareCents: null,
};
const SAVED: CsPassSeason = {
  ...NEW, saved: true, priceCents: 15000, capacity: 200, salesOpenAt: '2027-01-15T06:00:00Z', sold: 4, reserved: 2, lastSaleDay: '2027-04-18', shareCents: 5000,
  editions: [
    { dates: ['2027-04-17', '2027-04-18'], venueName: 'Sede de prueba', cancelled: false },
    { dates: ['2027-08-07'], venueName: null, cancelled: true },
  ],
};

beforeEach(() => {
  m.getCsPassSeason.mockReset().mockResolvedValue(NEW);
  m.putCsPassSeason.mockReset().mockImplementation(async (_y: number, b: object) => ({ ...SAVED, ...b }));
});

afterEach(() => vi.useRealTimers());

const price = () => screen.findByLabelText('Precio del pase') as Promise<HTMLInputElement>;

describe('Pase anual', () => {
  it('sin temporada guardada propone 150, 200 y 15-ene-2027, y no guarda hasta que el dueño guarde', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-10T12:00:00Z'));
    const u = userEvent.setup();
    renderWithProviders(<PassSeasonPanel />, 'es');
    expect((await price()).value).toBe('150');
    expect((screen.getByLabelText('Cupo de pases') as HTMLInputElement).value).toBe('200');
    expect((screen.getByLabelText('Abre la venta del pase') as HTMLInputElement).value).toBe('2027-01-15T00:00');
    expect((screen.getByLabelText('Último día de venta del pase (opcional)') as HTMLInputElement).value).toBe('');
    await u.click(await price());
    await u.tab();
    expect(m.putCsPassSeason).not.toHaveBeenCalled();
    await u.click(screen.getByRole('button', { name: 'Guardar Pase anual' }));
    await waitFor(() => expect(m.putCsPassSeason).toHaveBeenCalledWith(2027, {
      priceCents: 15000, capacity: 200, salesOpenAt: '2027-01-15T00:00:00-06:00', salesLastDay: null, onCancel: 'share', onlineSalesEnabled: false,
    }));
  });

  it('cada regla enseña el texto exacto que leerá el comprador', async () => {
    m.getCsPassSeason.mockResolvedValue(SAVED);
    renderWithProviders(<PassSeasonPanel />, 'es');
    await price();
    const rules = screen.getByRole('group', { name: 'Si se cancela una edición' });
    expect(rules).toHaveTextContent('«Sin devoluciones. Si una edición se cancela o no se realiza y te deja sin fecha para una de tus entradas, te devolvemos MX$50.00 por esa entrada.»');
    expect(rules).toHaveTextContent('«Sin devoluciones. Si una edición se cancela o no se realiza y te deja sin fecha para una de tus entradas, te devolvemos lo que no se te haya devuelto del pase y deja de valer.»');
    expect(rules).toHaveTextContent('«Sin devoluciones, aunque una edición se cancele o no se realice.»');
    expect(within(rules).getAllByRole('radio')).toHaveLength(3);
  });

  it('con un precio sin guardar no calcula el monto: lo manda el servidor al guardar', async () => {
    m.getCsPassSeason.mockResolvedValue(SAVED);
    const u = userEvent.setup();
    renderWithProviders(<PassSeasonPanel />, 'es');
    await u.clear(await price());
    await u.type(await price(), '210');
    const rules = screen.getByRole('group', { name: 'Si se cancela una edición' });
    expect(rules).toHaveTextContent('te devolvemos [monto al guardar] por esa entrada.');
    expect(rules).not.toHaveTextContent('MX$70.00');
  });

  it('vendidos, apartados, ediciones (la cancelada rotulada) y el interruptor apagado (E3)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-02-01T12:00:00Z'));
    m.getCsPassSeason.mockResolvedValue(SAVED);
    renderWithProviders(<PassSeasonPanel />, 'es');
    await price();
    expect(screen.getByTestId('cs-pass-sold')).toHaveTextContent('Vendidos: 4 · Apartados: 2');
    const list = screen.getByTestId('cs-pass-editions');
    expect(list).toHaveTextContent('Sede de prueba');
    expect(within(list).getByText('Cancelada')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Venta del Pase anual' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('cs-pass-status')).toHaveTextContent('No se está vendiendo: la venta en línea está apagada.');
  });

  it('cupo menor que lo vendido: error junto al cupo', async () => {
    m.getCsPassSeason.mockResolvedValue(SAVED);
    m.putCsPassSeason.mockRejectedValue(new ApiClientError(409, { code: 'CS_CAPACITY_BELOW_SOLD', message: 'x', details: { sold: 4 } }));
    const u = userEvent.setup();
    renderWithProviders(<PassSeasonPanel />, 'es');
    const cap = await screen.findByLabelText('Cupo de pases');
    await u.clear(cap);
    await u.type(cap, '2');
    await u.click(screen.getByRole('button', { name: 'Guardar Pase anual' }));
    expect(await screen.findByText('El cupo no puede ser menor a lo vendido (4).')).toBeInTheDocument();
    expect(cap).toHaveAttribute('aria-invalid', 'true');
  });

  it('precio por debajo de MX$10: error junto al campo y no se manda', async () => {
    const u = userEvent.setup();
    renderWithProviders(<PassSeasonPanel />, 'es');
    await u.clear(await price());
    await u.type(await price(), '5');
    await u.click(screen.getByRole('button', { name: 'Guardar Pase anual' }));
    expect(await screen.findByText('El precio mínimo es MX$10.')).toBeInTheDocument();
    expect(m.putCsPassSeason).not.toHaveBeenCalled();
  });
});
