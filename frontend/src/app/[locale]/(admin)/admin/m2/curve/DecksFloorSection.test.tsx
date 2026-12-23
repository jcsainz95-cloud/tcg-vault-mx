import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import es from '../../../../../../../messages/es.json';
import en from '../../../../../../../messages/en.json';
import { DecksFloorSection } from './DecksFloorSection';
import { PricingCurveSection } from './PricingCurveSection';

/** PD-10 · piso de decks: montos del servidor, confirmación, es/en, apagado con 0, 422 y sin permiso. */

const role = vi.hoisted(() => ({ isSuperAdmin: true }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ isSuperAdmin: role.isSuperAdmin, role: role.isSuperAdmin ? 'super_admin' : 'vault_operator' }),
}));
const get = vi.hoisted(() => vi.fn());
const put = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/decks-floor', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/decks-floor')>()),
  getDecksFloor: get,
  updateDecksFloor: put,
}));

// Cifras deliberadamente raras: solo pueden salir de la respuesta del servidor.
const dto = (over = {}) => ({
  floorCents: 3100,
  generalFloorShownCents: 777,
  cardCount: 137,
  deckCount: 9,
  lastGoodAt: '2026-12-22T12:00:00.000Z',
  ...over,
});
const L = { es: es.admin.m2.curve.decksFloor, en: en.admin.m2.curve.decksFloor };

const input = () => screen.getByRole('textbox', { name: /Piso para cartas de decks|Deck card floor/ }) as HTMLInputElement;
const saveButton = () => screen.getByTestId('decks-floor-save') as HTMLButtonElement;
const type = (v: string) => fireEvent.change(input(), { target: { value: v } });
const ready = () => screen.findByTestId('decks-floor-applies');

beforeEach(() => {
  vi.restoreAllMocks();
  get.mockReset();
  put.mockReset();
  role.isSuperAdmin = true;
  get.mockResolvedValue(dto());
});

describe('PD-10 · bloque «Piso para cartas de decks»', () => {
  it.each([
    ['es', 'Aplica a 137 cartas de 9 decks.', 'Las cartas de decks se venderán a no menos de MX$25.00. ¿Guardar?'],
    ['en', 'Applies to 137 cards from 9 decks.', 'Deck cards will sell for at least MX$25.00. Save?'],
  ] as const)('%s: pinta lo del servidor, confirma antes de escribir y se resiembra con la respuesta', async (loc, applies, confirm) => {
    put.mockResolvedValue(dto({ floorCents: 2500, cardCount: 140 }));
    renderWithProviders(<DecksFloorSection />, loc);
    expect((await ready()).textContent).toBe(applies);
    expect(screen.getByRole('heading', { name: L[loc].title })).toBeTruthy();
    expect(screen.getByText(L[loc].hint)).toBeTruthy();
    expect(input().value).toBe('31.00');
    expect(saveButton().disabled).toBe(true);

    type('25');
    fireEvent.click(saveButton());
    expect(screen.getByTestId('decks-floor-confirm-body').textContent?.replace(/\s/g, ' ')).toBe(confirm);
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('decks-floor-confirm'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toBe(2500);
    expect(await screen.findByText(L[loc].saved)).toBeTruthy();
    expect(input().value).toBe('25.00');
    expect(screen.getByTestId('decks-floor-applies').textContent).toContain('140');
  });

  it('cancelar la confirmación no escribe', async () => {
    renderWithProviders(<DecksFloorSection />);
    await ready();
    type('25');
    fireEvent.click(saveButton());
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: es.common.cancel }));
    expect(screen.queryByTestId('decks-floor-confirm-body')).toBeNull();
    expect(put).not.toHaveBeenCalled();
  });

  it.each(['es', 'en'] as const)('%s: 0 apaga, con su propio texto de confirmación', async (loc) => {
    put.mockResolvedValue(dto({ floorCents: 0 }));
    renderWithProviders(<DecksFloorSection />, loc);
    await ready();
    type('0');
    fireEvent.click(saveButton());
    expect(screen.getByTestId('decks-floor-confirm-body').textContent).toBe(L[loc].confirmOff);
    fireEvent.click(screen.getByTestId('decks-floor-confirm'));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0][0]).toBe(0);
  });

  it('solo deja guardar 0 o pesos enteros de 1 a 200', async () => {
    renderWithProviders(<DecksFloorSection />);
    await ready();
    for (const bad of ['', '0.99', '23.50', '201']) {
      type(bad);
      expect(saveButton().disabled, `«${bad}»`).toBe(true);
      expect(screen.getByText(L.es.invalid)).toBeTruthy();
      expect(input().getAttribute('aria-invalid')).toBe('true');
    }
    for (const ok of ['0', '1', '200']) {
      type(ok);
      expect(saveButton().disabled, `«${ok}»`).toBe(false);
      expect(screen.queryByText(L.es.invalid)).toBeNull();
    }
  });

  it.each(['es', 'en'] as const)('%s: el 422 del servidor se dice claro y no se da por guardado', async (loc) => {
    put.mockRejectedValue(
      new ApiClientError(422, { code: 'VALIDATION_ERROR', message: 'x', details: { field: 'floorCents' } }),
    );
    renderWithProviders(<DecksFloorSection />, loc);
    await ready();
    type('25');
    fireEvent.click(saveButton());
    fireEvent.click(screen.getByTestId('decks-floor-confirm'));
    expect((await screen.findByText(L[loc].rejected)).closest('[role="alert"]')).toBeTruthy();
    expect(screen.queryByText(L[loc].saved)).toBeNull();
    expect(input().value).toBe('25');
  });

  it('lastGoodAt null: dice que aún no se calculó, sin «0 cartas de 0 decks»', async () => {
    get.mockResolvedValue(dto({ cardCount: 0, deckCount: 0, lastGoodAt: null }));
    renderWithProviders(<DecksFloorSection />);
    expect((await ready()).textContent).toBe(L.es.neverComputed);
  });

  it.each(['es', 'en'] as const)('PD-11 %s: con el piso guardado en 0 no sale «Aplica a…» ni «Aún no se ha calculado…»', async (loc) => {
    for (const lastGoodAt of ['2026-12-22T12:00:00.000Z', null]) {
      get.mockResolvedValue(dto({ floorCents: 0, lastGoodAt }));
      const view = renderWithProviders(<DecksFloorSection />, loc);
      await screen.findByTestId('decks-floor-save');
      expect(screen.queryByTestId('decks-floor-applies')).toBeNull();
      expect(screen.queryByText(L[loc].neverComputed)).toBeNull();
      view.unmount();
    }
  });

  it('PD-11: manda lo GUARDADO — teclear 0 no la esconde; guardar 0 sí, y volver a poner piso la trae', async () => {
    put.mockResolvedValueOnce(dto({ floorCents: 0 })).mockResolvedValueOnce(dto({ floorCents: 2300 }));
    renderWithProviders(<DecksFloorSection />);
    await ready();
    type('0');
    expect(screen.getByTestId('decks-floor-applies')).toBeTruthy();
    fireEvent.click(saveButton());
    fireEvent.click(screen.getByTestId('decks-floor-confirm'));
    await waitFor(() => expect(screen.queryByTestId('decks-floor-applies')).toBeNull());
    type('23');
    fireEvent.click(saveButton());
    fireEvent.click(screen.getByTestId('decks-floor-confirm'));
    expect(await ready()).toBeTruthy();
  });

  it('sin super_admin no se pinta el bloque ni se pide el dial (tampoco desde el editor de la curva)', async () => {
    role.isSuperAdmin = false;
    renderWithProviders(
      <>
        <DecksFloorSection />
        <PricingCurveSection />
      </>,
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId('decks-floor-section')).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });
});

describe('PD-10 / PISO-TEXTO · en el editor de la curva', () => {
  it.each([
    ['es', 'El guardado se ve en la tienda a MX$7.77.'],
    ['en', 'The saved value shows in the store as MX$7.77.'],
  ] as const)('%s: el bloque va en la curva y bajo «Piso de venta» sale el monto del servidor', async (loc, text) => {
    renderWithProviders(<PricingCurveSection />, loc);
    expect(await screen.findByTestId('decks-floor-section')).toBeTruthy();
    await waitFor(() =>
      expect(document.getElementById('curve-floor-hint')?.textContent?.replace(/\s/g, ' ')).toContain(text),
    );
  });

  it('al guardar la curva se vuelve a pedir el monto mostrado', async () => {
    vi.spyOn(api, 'updatePricingCurve').mockImplementation(async (c) => c);
    renderWithProviders(<PricingCurveSection />);
    await screen.findByTestId('decks-floor-section');
    await waitFor(() => expect(get).toHaveBeenCalled());
    get.mockResolvedValue(dto({ generalFloorShownCents: 1234 }));
    fireEvent.change(document.getElementById('curve-floor') as HTMLInputElement, { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: es.admin.m2.curve.save.submit }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: es.admin.m2.curve.diff.cta }));
    await waitFor(() =>
      expect(document.getElementById('curve-floor-hint')?.textContent?.replace(/\s/g, ' ')).toContain('MX$12.34'),
    );
  });
});
