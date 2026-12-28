/**
 * §CARDSHOW-BOLETOS E2a · panel del Pase: «Aún no se ve en la página», «Último día de venta» y apertura propuesta (CSB-32).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { parseCsPassSeason, type CsPassSeason } from '@/lib/api/card-show-pass';
import { PassSeasonPanel } from './PassSeasonPanel';

const m = vi.hoisted(() => ({ getCsPassSeason: vi.fn(), putCsPassSeason: vi.fn() }));
vi.mock('@/lib/api/card-show-pass', async (orig) => ({ ...(await orig<typeof import('@/lib/api/card-show-pass')>()), ...m }));

const SAVED: CsPassSeason = {
  year: 2027, saved: true, priceCents: 15000, capacity: 200, salesOpenAt: '2027-01-15T06:00:00Z', salesLastDay: null, onlineSalesEnabled: false,
  onCancel: 'share', entries: 3, sold: 0, reserved: 0, lastSaleDay: '2027-04-18', shareCents: 5000, public: false,
  editions: [{ dates: ['2027-04-17'], venueName: 'Sede de prueba', cancelled: false, announced: false }],
};

beforeEach(() => m.getCsPassSeason.mockReset().mockResolvedValue(SAVED));
afterEach(() => vi.useRealTimers());

const clock = (iso: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
};
const openAt = async (label = 'Abre la venta del pase') => ((await screen.findByLabelText(label)) as HTMLInputElement).value;

describe('«Aún no se ve en la página»', () => {
  it('el parser conserva `public`', () => {
    expect(parseCsPassSeason(2027, { public: false }).public).toBe(false);
    expect(parseCsPassSeason(2027, {}).public).toBeUndefined();
  });

  it('con public:false lo dice junto al botón y explica que falta anunciar una edición', async () => {
    renderWithProviders(<PassSeasonPanel />, 'es');
    const note = await screen.findByTestId('cs-pass-hidden');
    expect(note).toHaveTextContent('Aún no se ve en la página');
    expect(note).toHaveTextContent('Falta anunciar una edición de 2027.');
    expect(note.parentElement).toContainElement(screen.getByRole('button', { name: 'Guardar Pase anual' }));
  });

  it('sin guardar y con la edición anunciada, el motivo es guardar (no «falta anunciar»); en inglés', async () => {
    m.getCsPassSeason.mockResolvedValue({ ...SAVED, saved: false, editions: [{ dates: ['2027-04-17'], venueName: 'x', cancelled: false }] });
    renderWithProviders(<PassSeasonPanel />, 'en');
    const note = await screen.findByTestId('cs-pass-hidden');
    expect(note).toHaveTextContent('Not on the page yet');
    expect(note).toHaveTextContent('The season has not been saved.');
    expect(note).not.toHaveTextContent('announced');
  });

  it.each([['ausente', undefined], ['true', true]])('con public %s no se dice nada', async (_n, pub) => {
    m.getCsPassSeason.mockResolvedValue({ ...SAVED, public: pub });
    renderWithProviders(<PassSeasonPanel />, 'es');
    await screen.findByLabelText('Precio del pase');
    expect(screen.queryByTestId('cs-pass-hidden')).toBeNull();
  });
});

describe('«Último día de venta»', () => {
  it('apagada no se lee «Hoy se vende»: se lee el último día', async () => {
    const { container } = renderWithProviders(<PassSeasonPanel />, 'es');
    await screen.findByLabelText('Precio del pase');
    expect(container).toHaveTextContent('Último día de venta: 18 abr 2027');
    expect(container).not.toHaveTextContent('Hoy se vende');
  });

  it('en inglés', async () => {
    const { container } = renderWithProviders(<PassSeasonPanel />, 'en');
    await screen.findByLabelText('Pass price');
    expect(container).toHaveTextContent('Last day of sales: Apr 18, 2027');
    expect(container).not.toHaveTextContent('Currently sells');
  });
});

describe('apertura propuesta del pase', () => {
  const NEW = { ...SAVED, saved: false, priceCents: null, capacity: null, salesOpenAt: null, lastSaleDay: null };

  it.each([
    ['2027-07-01T12:00:00Z', '2027-07-01T00:00'],
    ['2027-07-02T03:00:00Z', '2027-07-01T00:00'],
    ['2027-01-10T12:00:00Z', '2027-01-15T00:00'],
  ])('con el reloj en %s propone %s', async (now, proposal) => {
    clock(now);
    m.getCsPassSeason.mockResolvedValue({ ...NEW, year: 2027 });
    renderWithProviders(<PassSeasonPanel />, 'es');
    expect(await openAt()).toBe(proposal);
  });
});
