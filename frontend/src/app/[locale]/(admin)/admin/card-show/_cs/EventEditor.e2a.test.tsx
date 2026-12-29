/**
 * §CARDSHOW-BOLETOS E2a (§3): `409 CS_EVENT_HAS_SALES` se explica junto a lo que el dueño intentó.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';
import type { CsEvent } from '@/lib/api/card-show-events';
import { EventEditor } from './EventEditor';

const m = vi.hoisted(() => ({ getCsEvent: vi.fn(), patchCsEvent: vi.fn(), putCsDays: vi.fn() }));
vi.mock('@/lib/api/card-show-events', async (orig) => ({ ...(await orig<typeof import('@/lib/api/card-show-events')>()), ...m }));

const EVENT: CsEvent = {
  id: 'e2', slug: '2027-04', name: 'Card Show de prueba', shortName: 'Prueba', venueName: 'Sede de prueba', venueArea: null, venueAddress: null,
  stage: 'announced', isLegacy: false, announceAt: '2027-01-09T18:00:00Z', salesOpenAt: '2027-01-15T06:00:00Z', salesCloseAt: '2027-04-19T00:00:00Z',
  entryName: 'Entrada general', entryNote: null, entryPriceCents: 10000, earlyPriceCents: 6000, earlyLastDay: null, passEligible: true, entryCapacity: null,
  maxPerOrder: 10, doorCardEnabled: true, cashEnabled: true, tablePriceCents: null, rulesJson: [], version: 3,
  days: [{ id: 'd1', date: '2027-04-17', opensAt: '10:00', closesAt: '19:00' }],
  tournaments: [], tables: [], sponsorships: [], expenses: [],
};
const ES = 'Hay boletos o pases vendidos o apartados: no se puede quitar el anuncio ni mover la edición a otro año. El cambio no se guardó. Se libera al reembolsar lo vendido; lo apartado vence solo en 1 hora como máximo.';
const sold = () => new ApiClientError(409, { code: 'CS_EVENT_HAS_SALES', message: 'x' });

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.getCsEvent.mockResolvedValue(EVENT);
});

const open = (locale: 'es' | 'en' = 'es') => renderWithProviders(<EventEditor eventId="e2" initialTab="data" />, locale);

describe('con ventas vivas', () => {
  it('quitar el anuncio: el aviso sale junto a la fecha de anuncio y el campo vuelve a lo guardado', async () => {
    m.patchCsEvent.mockRejectedValue(sold());
    open();
    const f = (await screen.findByLabelText(/Fecha de anuncio/)) as HTMLInputElement;
    const saved = f.value;
    fireEvent.change(f, { target: { value: '' } });
    fireEvent.blur(f);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(ES);
    expect(screen.getByTestId('cs-sales-block-announce')).toContainElement(alert);
    expect(screen.getByTestId('cs-sales-block-announce')).toContainElement(f);
    expect(screen.getAllByText(ES)).toHaveLength(1);
    await waitFor(() => expect(f.value).toBe(saved));
  });

  it('mover la edición a otro año: el aviso sale junto a los días', async () => {
    m.putCsDays.mockRejectedValue(sold());
    open();
    const f = await screen.findByLabelText('Fecha');
    fireEvent.change(f, { target: { value: '2028-04-17' } });
    fireEvent.blur(f);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(ES);
    expect(screen.getByTestId('cs-sales-block-days')).toContainElement(alert);
  });

  it('en inglés', async () => {
    m.patchCsEvent.mockRejectedValue(sold());
    open('en');
    const f = await screen.findByLabelText(/Announcement date/);
    fireEvent.change(f, { target: { value: '' } });
    fireEvent.blur(f);
    expect(await screen.findByRole('alert')).toHaveTextContent('Tickets or passes are sold or on hold');
  });
});

describe('§12.1: el máximo por compra no pasa de 5', () => {
  const field = async (re: RegExp) => (await screen.findByLabelText(re)) as HTMLInputElement;
  const write = (f: HTMLInputElement, v: string) => {
    fireEvent.change(f, { target: { value: v } });
    fireEvent.blur(f);
  };

  it('6 no se guarda; 5 sí; y dice que la tienda vende máximo 5', async () => {
    m.patchCsEvent.mockResolvedValue({ ...EVENT, maxPerOrder: 5 });
    open();
    const f = await field(/Máx\. entradas por compra/);
    expect(screen.getByText('Máximo 5. Si aquí ves un número mayor, la tienda vende máximo 5.')).toBeInTheDocument();
    write(f, '6');
    expect(m.patchCsEvent).not.toHaveBeenCalled();
    expect(f).toHaveAttribute('aria-invalid', 'true');
    write(f, '5');
    await waitFor(() => expect(m.patchCsEvent).toHaveBeenCalledTimes(1));
    expect(m.patchCsEvent.mock.calls[0]).toEqual(expect.arrayContaining([expect.objectContaining({ maxPerOrder: 5 })]));
  });

  it('en inglés', async () => {
    open('en');
    await field(/Max entries per purchase/);
    expect(screen.getByText('5 at most. If you see a higher number here, the store sells at most 5.')).toBeInTheDocument();
  });
});
