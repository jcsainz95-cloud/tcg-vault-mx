/**
 * §CARDSHOW-BOLETOS §11 (CSB-45): los dos interruptores de venta. Prender pide confirmación, y lo que se ve después es lo
 * que responde el servidor.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';
import type { CsEvent } from '@/lib/api/card-show-events';
import type { CsPassSeason } from '@/lib/api/card-show-pass';
import { EventEditor } from './EventEditor';
import { PassSeasonPanel } from './PassSeasonPanel';

const m = vi.hoisted(() => ({ getCsEvent: vi.fn(), patchCsEvent: vi.fn(), getCsPassSeason: vi.fn(), putCsPassSeason: vi.fn() }));
vi.mock('@/lib/api/card-show-events', async (orig) => ({ ...(await orig<typeof import('@/lib/api/card-show-events')>()), getCsEvent: m.getCsEvent, patchCsEvent: m.patchCsEvent }));
vi.mock('@/lib/api/card-show-pass', async (orig) => ({ ...(await orig<typeof import('@/lib/api/card-show-pass')>()), getCsPassSeason: m.getCsPassSeason, putCsPassSeason: m.putCsPassSeason }));

const EVENT: CsEvent = {
  id: 'e2', slug: '2027-04', name: 'Card Show de prueba', shortName: 'Prueba', venueName: 'Sede de prueba', venueArea: null, venueAddress: null,
  stage: 'announced', isLegacy: false, announceAt: '2027-01-09T18:00:00Z', salesOpenAt: '2027-01-15T06:00:00Z', salesCloseAt: '2027-04-19T00:00:00Z',
  entryName: 'Entrada general', entryNote: null, entryPriceCents: 10000, earlyPriceCents: 6000, earlyLastDay: null, passEligible: true, onlineSalesEnabled: false,
  entryCapacity: null, maxPerOrder: 10, doorCardEnabled: true, cashEnabled: true, tablePriceCents: null, rulesJson: [], version: 3,
  days: [{ id: 'd1', date: '2027-04-17', opensAt: '10:00', closesAt: '19:00' }],
  tournaments: [], tables: [], sponsorships: [], expenses: [],
};
const SEASON: CsPassSeason = {
  year: 2027, saved: true, priceCents: 15000, capacity: 200, salesOpenAt: '2027-01-15T06:00:00Z', salesLastDay: null, onlineSalesEnabled: false,
  onCancel: 'share', entries: 3, sold: 0, reserved: 0, lastSaleDay: '2027-04-18', editions: [], shareCents: 5000,
};
let server: CsEvent;
let season: CsPassSeason;

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  server = EVENT;
  season = SEASON;
  m.getCsEvent.mockImplementation(async () => server);
  m.patchCsEvent.mockImplementation(async (_id: string, b: Partial<CsEvent>) => (server = { ...server, ...b, version: server.version + 1 }));
  m.getCsPassSeason.mockImplementation(async () => season);
  m.putCsPassSeason.mockImplementation(async (_y: number, b: Partial<CsPassSeason>) => (season = { ...season, ...b }));
});

const editor = (locale: 'es' | 'en' = 'es') => renderWithProviders(<EventEditor eventId="e2" initialTab="data" />, locale);
const sw = (name: string) => screen.findByRole('switch', { name });
const dialog = () => screen.getByRole('dialog');

describe('«Venta en línea» del evento', () => {
  it('prender pide confirmación que dice que se cobra de verdad; sin confirmar no se manda nada', async () => {
    const u = userEvent.setup();
    editor();
    const s = await sw('Venta en línea');
    expect(s).toHaveAttribute('aria-checked', 'false');
    await u.click(s);
    expect(dialog()).toHaveTextContent(/Desde la fecha de apertura \(15 ene[^)]*\) el público podrá comprar y se le cobra de verdad\. Si falta algo para vender, esta pantalla dirá qué\./);
    await u.click(within(dialog()).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(m.patchCsEvent).not.toHaveBeenCalled();
    await u.click(s);
    await u.click(within(dialog()).getByRole('button', { name: 'Sí, prender' }));
    await waitFor(() => expect(m.patchCsEvent).toHaveBeenCalledWith('e2', { onlineSalesEnabled: true, version: 3 }));
    await waitFor(() => expect(s).toHaveAttribute('aria-checked', 'true'));
  });

  it('CSB-45: 409 de evento incompleto dice qué falta y el interruptor queda apagado', async () => {
    const u = userEvent.setup();
    m.patchCsEvent.mockRejectedValue(new ApiClientError(409, { code: 'CS_EVENT_INCOMPLETE', message: 'x', details: { missing: ['venue', 'entryPrice'] } }));
    editor();
    await u.click(await sw('Venta en línea'));
    await u.click(within(dialog()).getByRole('button', { name: 'Sí, prender' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se prendió. Falta: la sede, el precio de la entrada.');
    expect(await sw('Venta en línea')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('cs-sale-status')).not.toHaveTextContent('Vendiendo ahora');
  });

  it('manda lo que responde el servidor: si contesta apagado, se ve apagado', async () => {
    const u = userEvent.setup();
    m.patchCsEvent.mockImplementation(async () => (server = { ...server, onlineSalesEnabled: false, version: 4 }));
    editor();
    await u.click(await sw('Venta en línea'));
    await u.click(within(dialog()).getByRole('button', { name: 'Sí, prender' }));
    await waitFor(() => expect(m.patchCsEvent).toHaveBeenCalled());
    expect(await sw('Venta en línea')).toHaveAttribute('aria-checked', 'false');
  });

  it('apagar avisa que solo se detienen compras nuevas', async () => {
    const u = userEvent.setup();
    server = { ...EVENT, onlineSalesEnabled: true };
    editor();
    await u.click(await sw('Venta en línea'));
    expect(dialog()).toHaveTextContent('Ya no se podrán empezar compras nuevas. Quien ya estaba pagando puede terminar, y lo vendido sigue valiendo.');
    await u.click(within(dialog()).getByRole('button', { name: 'Sí, apagar' }));
    await waitFor(() => expect(m.patchCsEvent).toHaveBeenCalledWith('e2', { onlineSalesEnabled: false, version: 3 }));
  });

  it('en inglés', async () => {
    editor('en');
    expect(await sw('Online sales')).toHaveAttribute('aria-checked', 'false');
  });
});

describe('«Venta del Pase anual»', () => {
  const panel = () => renderWithProviders(<PassSeasonPanel />, 'es');

  it('prender pide confirmación y manda la temporada guardada con el interruptor; queda como responda el servidor', async () => {
    const u = userEvent.setup();
    panel();
    const s = await sw('Venta del Pase anual');
    await u.click(s);
    expect(dialog()).toHaveTextContent('se le cobra de verdad');
    expect(m.putCsPassSeason).not.toHaveBeenCalled();
    await u.click(within(dialog()).getByRole('button', { name: 'Sí, prender' }));
    await waitFor(() => expect(m.putCsPassSeason).toHaveBeenCalledWith(2027, {
      priceCents: 15000, capacity: 200, salesOpenAt: '2027-01-15T06:00:00Z', salesLastDay: null, onCancel: 'share', onlineSalesEnabled: true,
    }));
    await waitFor(() => expect(s).toHaveAttribute('aria-checked', 'true'));
  });

  it('un rechazo se avisa y queda apagado', async () => {
    const u = userEvent.setup();
    m.putCsPassSeason.mockRejectedValue(new ApiClientError(500, { code: 'INTERNAL', message: 'x' }));
    panel();
    await u.click(await sw('Venta del Pase anual'));
    await u.click(within(dialog()).getByRole('button', { name: 'Sí, prender' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cambiar.');
    expect(await sw('Venta del Pase anual')).toHaveAttribute('aria-checked', 'false');
  });

  it('sin temporada guardada no se puede prender', async () => {
    season = { ...SEASON, saved: false, priceCents: null, capacity: null, salesOpenAt: null };
    panel();
    expect(await sw('Venta del Pase anual')).toBeDisabled();
    expect(screen.getByText('Primero guarda el Pase anual, con su fecha de apertura.')).toBeInTheDocument();
  });

  it('«Guardar Pase anual» no prende ni apaga: manda el interruptor como está HOY en el servidor', async () => {
    const u = userEvent.setup();
    season = { ...SEASON, onlineSalesEnabled: true };
    panel();
    await sw('Venta del Pase anual');
    season = { ...season, onlineSalesEnabled: false }; // se apagó desde otro lado
    await u.click(screen.getByRole('button', { name: 'Guardar Pase anual' }));
    await waitFor(() => expect(m.putCsPassSeason).toHaveBeenCalled());
    expect(m.putCsPassSeason.mock.calls[0][1]).toMatchObject({ onlineSalesEnabled: false });
  });
});

describe('«Comprar antes de abrir» en el evento', () => {
  it('el botón está junto al interruptor', async () => {
    editor();
    await sw('Venta en línea');
    expect(screen.getByRole('button', { name: 'Comprar antes de abrir' })).toBeInTheDocument();
  });
});
