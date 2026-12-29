/**
 * §CARDSHOW-BOLETOS E1 · panel del evento: precios del boleto, propuestas que no guardan y estado de venta.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';
import type { CsEvent } from '@/lib/api/card-show-events';
import { EventEditor } from './EventEditor';

const m = vi.hoisted(() => ({ getCsEvent: vi.fn(), patchCsEvent: vi.fn(), putCsDays: vi.fn() }));
vi.mock('@/lib/api/card-show-events', async (orig) => ({ ...(await orig<typeof import('@/lib/api/card-show-events')>()), ...m }));

const EVENT: CsEvent = {
  id: 'e2', slug: '2027-04', name: 'Card Show de prueba', shortName: 'Prueba', venueName: 'Sede de prueba', venueArea: null, venueAddress: null,
  stage: 'announced', isLegacy: false, announceAt: '2027-01-09T18:00:00Z', salesOpenAt: null, salesCloseAt: null, entryName: 'Entrada general', entryNote: null,
  entryPriceCents: null, earlyPriceCents: null, earlyLastDay: null, passEligible: true, entryCapacity: null, maxPerOrder: 10,
  doorCardEnabled: true, cashEnabled: true, tablePriceCents: null, rulesJson: [], version: 3,
  days: [{ id: 'd1', date: '2027-04-17', opensAt: '10:00', closesAt: '19:00' }, { id: 'd2', date: '2027-04-18', opensAt: '10:00', closesAt: '18:00' }],
  tournaments: [], tables: [], sponsorships: [], expenses: [],
};

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.getCsEvent.mockResolvedValue(EVENT);
  m.patchCsEvent.mockImplementation(async (_id: string, b: object) => ({ ...EVENT, ...b, version: 4 }));
});
afterEach(() => vi.useRealTimers());

const open = (tab: 'data' | 'tournaments' = 'tournaments', locale: 'es' | 'en' = 'es') => renderWithProviders(<EventEditor eventId="e2" initialTab={tab} />, locale);
const early = () => screen.findByLabelText('Early Bird') as Promise<HTMLInputElement>;
const day = () => screen.getByLabelText('Precio del día') as HTMLInputElement;

describe('precios del boleto', () => {
  it('con los precios vacíos propone 60 y 100 pesos y salir del campo NO guarda', async () => {
    const u = userEvent.setup();
    open();
    expect((await early()).value).toBe('60');
    expect(day().value).toBe('100');
    await u.click(await early());
    await u.tab();
    await u.click(day());
    await u.tab();
    expect(m.patchCsEvent).not.toHaveBeenCalled();
    await u.click(screen.getByRole('button', { name: 'Guardar precios' }));
    await waitFor(() => expect(m.patchCsEvent).toHaveBeenCalledWith('e2', { earlyPriceCents: 6000, entryPriceCents: 10000, version: 3 }));
  });

  it('cambiar un precio propuesto tampoco guarda; el botón manda los dos y valida Early Bird ≤ día', async () => {
    const u = userEvent.setup();
    open();
    const f = await early();
    await u.clear(f);
    await u.type(f, '120');
    await u.tab();
    expect(m.patchCsEvent).not.toHaveBeenCalled();
    expect(day().value).toBe('100');
    await u.click(screen.getByRole('button', { name: 'Guardar precios' }));
    expect(await screen.findByText('El Early Bird no puede ser mayor que el precio del día.')).toBeInTheDocument();
    expect(m.patchCsEvent).not.toHaveBeenCalled();
    await u.clear(f);
    await u.type(f, '70');
    await u.click(screen.getByRole('button', { name: 'Guardar precios' }));
    await waitFor(() => expect(m.patchCsEvent).toHaveBeenCalledWith('e2', { earlyPriceCents: 7000, entryPriceCents: 10000, version: 3 }));
  });

  it('con un precio ya puesto no propone nada', async () => {
    m.getCsEvent.mockResolvedValue({ ...EVENT, entryPriceCents: 12000 });
    open();
    expect((await early()).value).toBe('');
    expect(screen.queryByRole('button', { name: 'Guardar precios' })).toBeNull();
  });

  it('Early Bird mayor que el precio del día: error junto al campo y no se manda', async () => {
    m.getCsEvent.mockResolvedValue({ ...EVENT, entryPriceCents: 10000 });
    const u = userEvent.setup();
    open();
    const f = await early();
    await u.type(f, '120');
    await u.tab();
    expect(await screen.findByText('El Early Bird no puede ser mayor que el precio del día.')).toBeInTheDocument();
    expect(f).toHaveAttribute('aria-invalid', 'true');
    expect(m.patchCsEvent).not.toHaveBeenCalled();
  });

  it('bajar el precio del día por debajo del Early Bird tampoco se manda', async () => {
    m.getCsEvent.mockResolvedValue({ ...EVENT, entryPriceCents: 10000, earlyPriceCents: 6000 });
    const u = userEvent.setup();
    open();
    await early();
    await u.clear(day());
    await u.type(day(), '50');
    await u.tab();
    expect(await screen.findByText('El Early Bird no puede ser mayor que el precio del día.')).toBeInTheDocument();
    expect(m.patchCsEvent).not.toHaveBeenCalled();
  });

  it('el 400 CS_EARLY_ABOVE_DAY del servidor se lee en español', async () => {
    m.getCsEvent.mockResolvedValue({ ...EVENT, entryPriceCents: 10000 });
    m.patchCsEvent.mockRejectedValue(new ApiClientError(400, { code: 'CS_EARLY_ABOVE_DAY', message: 'x' }));
    const u = userEvent.setup();
    open();
    await u.type(await early(), '60');
    await u.tab();
    expect(await screen.findByRole('alert')).toHaveTextContent('El Early Bird no puede ser mayor que el precio del día.');
  });

  it('Early Bird vacío lo quita (null) y «hasta» guarda la fecha', async () => {
    m.getCsEvent.mockResolvedValue({ ...EVENT, entryPriceCents: 10000, earlyPriceCents: 6000 });
    const u = userEvent.setup();
    open();
    await u.clear(await early());
    await u.tab();
    await waitFor(() => expect(m.patchCsEvent).toHaveBeenCalledWith('e2', { earlyPriceCents: null, version: 3 }));
    const last = screen.getByLabelText('Early Bird hasta (opcional)');
    fireEvent.change(last, { target: { value: '2027-04-10' } });
    fireEvent.blur(last);
    await waitFor(() => expect(m.patchCsEvent).toHaveBeenCalledWith('e2', { earlyLastDay: '2027-04-10', version: 4 }));
  });

  it('cupo por día con su nota, y «Cuenta para el Pase anual» nace encendida y se guarda', async () => {
    const u = userEvent.setup();
    open();
    expect(await screen.findByLabelText('Cupo por día (vacío = sin cupo)')).toBeInTheDocument();
    expect(screen.getByText('Se aplica a cada día por separado; no cuenta a los menores de 12.')).toBeInTheDocument();
    const box = screen.getByLabelText('Cuenta para el Pase anual') as HTMLInputElement;
    expect(box.checked).toBe(true);
    await u.click(box);
    await waitFor(() => expect(m.patchCsEvent).toHaveBeenCalledWith('e2', { passEligible: false, version: 3 }));
  });

  it('409 CS_EVENT_HAS_PASSES al cambiar la casilla lo explica', async () => {
    m.patchCsEvent.mockRejectedValue(new ApiClientError(409, { code: 'CS_EVENT_HAS_PASSES', message: 'x' }));
    const u = userEvent.setup();
    open();
    await u.click(await screen.findByLabelText('Cuenta para el Pase anual'));
    expect(await screen.findByRole('alert')).toHaveTextContent('La casilla del Pase anual solo se cambia antes de anunciar el evento.');
  });

  it('E3: el evento tiene su interruptor «Venta en línea», apagado; el del Pase no vive aquí', async () => {
    open();
    await early();
    expect(screen.getByRole('switch', { name: 'Venta en línea' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('switch', { name: 'Venta del Pase anual' })).toBeNull();
  });
});

describe('fechas de venta propuestas', () => {
  it('propone abrir el 15-ene-2027 y cerrar al fin del evento; no guarda hasta que el dueño guarde', async () => {
    // La propuesta es la mayor entre 15-ene-2027 y hoy (§8): reloj fijo antes del 15.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-10T12:00:00Z'));
    const u = userEvent.setup();
    open('data');
    const openAt = (await screen.findByLabelText('Abre la venta en línea')) as HTMLInputElement;
    const closeAt = screen.getByLabelText('Cierra la venta en línea') as HTMLInputElement;
    expect(openAt.value).toBe('2027-01-15T00:00');
    expect(closeAt.value).toBe('2027-04-18T18:00');
    await u.click(openAt);
    await u.tab();
    await u.tab();
    expect(m.patchCsEvent).not.toHaveBeenCalled();
    await u.click(screen.getByRole('button', { name: 'Guardar fechas propuestas' }));
    await waitFor(() => expect(m.patchCsEvent).toHaveBeenCalledWith('e2', { salesOpenAt: '2027-01-15T00:00:00-06:00', salesCloseAt: '2027-04-18T18:00:00-06:00', version: 3 }));
  });
});

describe('estado de la venta', () => {
  const selling = { ...EVENT, entryPriceCents: 10000, salesOpenAt: '2027-01-15T06:00:00Z', salesCloseAt: '2027-04-19T00:00:00Z' };
  const status = () => screen.findByTestId('cs-sale-status');

  it('sin encender la venta dice por qué no se vende', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-02-01T12:00:00Z'));
    m.getCsEvent.mockResolvedValue(selling);
    open();
    expect(await status()).toHaveTextContent('No se está vendiendo: la venta en línea está apagada.');
  });

  it('antes de la apertura lo dice', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-10T12:00:00Z'));
    m.getCsEvent.mockResolvedValue({ ...selling, onlineSalesEnabled: true });
    open();
    expect(await status()).toHaveTextContent(/No se está vendiendo: la venta abre el 15 ene 2027/);
  });

  it('manda lo que diga el servidor: «Vendiendo ahora»', async () => {
    m.getCsEvent.mockResolvedValue({ ...EVENT, sale: { selling: true } });
    open();
    expect(await status()).toHaveTextContent('Vendiendo ahora');
  });

  it('sin precio del día lo dice; en inglés también', async () => {
    m.getCsEvent.mockResolvedValue({ ...selling, entryPriceCents: null, onlineSalesEnabled: true });
    open('tournaments', 'en');
    expect(await status()).toHaveTextContent('Not on sale: the day price is missing.');
  });
});
