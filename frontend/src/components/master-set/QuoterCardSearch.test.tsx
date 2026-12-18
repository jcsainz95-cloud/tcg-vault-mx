import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';
import * as api from '@/lib/api';
import type { BuylistSetDTO, CardDTO } from '@/types/contract';
import { MasterSetPanel } from './MasterSetPanel';

// §BUYLIST-BUSCAR-CARTA (BC-1..9, BCA-1/2/5/7): el primer buscador de Compra también busca cartas.
const SET_A: BuylistSetDTO = { id: 'sv1', name: 'Scarlet Base', year: 2023, logoUrl: null, ptcgoCode: 'SVI' };
const SET_B: BuylistSetDTO = { id: 'sv2', name: 'Charizard Gala', year: 2024, logoUrl: null, ptcgoCode: 'CGA' };
const card = (i: number, over: Partial<CardDTO> = {}): CardDTO => ({
  id: `c${i}`, externalId: `x${i}`, name: `Charizard ex ${i}`, number: `${i}`, rarity: 'Rare',
  supertype: 'Pokémon', subtypes: [], setId: 'sv1', setName: 'Scarlet Base', setPtcgoCode: 'SVI',
  imageSmallUrl: `https://img.test/${i}.png`, imageLargeUrl: `https://img.test/${i}_hi.png`,
  availableFinishes: ['normal'], ...over,
});
const page = (data: CardDTO[], total = data.length) => ({ data, page: 1, pageSize: 8, total });
const TYPE = (v: string) => fireEvent.change(screen.getByLabelText('Buscar set o carta'), { target: { value: v } });
const MIN = 350;

function mount() {
  renderWithProviders(<MasterSetPanel mode="quoter" onAddToSellCart={vi.fn()} />, 'es');
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(api, 'listBuylistSets').mockResolvedValue([SET_A, SET_B]);
});
afterEach(() => vi.useRealTimers());

describe('QuoterCardSearch', () => {
  it('rótulo del campo dice que busca set o carta', async () => {
    mount();
    expect(await screen.findByLabelText('Buscar set o carta')).toBeInTheDocument();
  });

  it('BCA-2: con 1-2 letras NO llama a /buylist/cards y los sets se filtran', async () => {
    const spy = vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([]));
    mount();
    await screen.findByLabelText('Buscar set o carta');
    TYPE('ch');
    await new Promise((r) => setTimeout(r, MIN + 100));
    expect(spy).not.toHaveBeenCalled();
    expect(screen.queryByText('Cartas')).toBeNull();
    expect(await screen.findByRole('button', { name: /Charizard Gala/ })).toBeInTheDocument();
  });

  it('BCA-1: 9 letras seguidas = 1 sola petición tras la espera, con q tal cual, pageSize=8', async () => {
    const spy = vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([card(1)]));
    mount();
    await screen.findByLabelText('Buscar set o carta');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    for (const v of ['cha', 'char', 'chari', 'chariz', 'charizar', 'charizard']) TYPE(v);
    expect(spy).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(MIN - 50); });
    expect(spy).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0][0]).toEqual({ q: 'charizard', page: 1, pageSize: 8 });
  });

  it('la petición anterior se cancela al cambiar el texto', async () => {
    const signals: AbortSignal[] = [];
    vi.spyOn(api, 'searchBuylistCards').mockImplementation((_f, opts) => {
      signals.push(opts!.signal!);
      return new Promise(() => {});
    });
    mount();
    await screen.findByLabelText('Buscar set o carta');
    TYPE('char');
    await waitFor(() => expect(signals).toHaveLength(1), { timeout: 2000 });
    TYPE('chari');
    await waitFor(() => expect(signals).toHaveLength(2), { timeout: 2000 });
    // BC-S2: sin `signal` en la petición no hay cancelación; la prueba debe ponerse roja.
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
  });

  it('máx. 8 filas + aviso si hay más; fila con foto, nombre, número, set y clave; SIN precio', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page(Array.from({ length: 9 }, (_, i) => card(i + 1)), 30));
    mount();
    await screen.findByLabelText('Buscar set o carta');
    TYPE('charizard');
    const rows = await screen.findAllByTestId('card-search-row', undefined, { timeout: 3000 });
    expect(rows).toHaveLength(8);
    expect(screen.getByText('Hay más; escribe más del nombre o el número')).toBeInTheDocument();
    const r = rows[0];
    expect(within(r).getByText('Charizard ex 1')).toBeInTheDocument();
    expect(within(r).getByText('#1')).toBeInTheDocument();
    expect(r.textContent).toContain('Scarlet Base');
    expect(r.textContent).toContain('SVI');
    expect(r.querySelector('img')?.getAttribute('src')).toBe('https://img.test/1.png');
    expect(r.textContent).not.toMatch(/\$|MX|MXN/);
  });

  it('BCA-5: carta sin precio SÍ aparece; la de un set ausente de /buylist/sets no sale', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(
      page([card(1), card(2, { availableFinishes: ['normal'], displayFinishes: ['normal'] }), card(3, { setId: 'ghost' })]),
    );
    mount();
    await screen.findByLabelText('Buscar set o carta');
    TYPE('charizard');
    const rows = await screen.findAllByTestId('card-search-row', undefined, { timeout: 3000 });
    expect(rows).toHaveLength(2);
    expect(rows[1].textContent).toContain('Charizard ex 2');
    expect(screen.queryByText(/Charizard ex 3/)).toBeNull();
  });

  it('BC-5: tocar una carta abre el binder de SU set con «Buscar carta» = número', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([card(7, { number: '007' })]));
    mount();
    await screen.findByLabelText('Buscar set o carta');
    TYPE('charizard');
    fireEvent.click((await screen.findAllByTestId('card-search-row', undefined, { timeout: 3000 }))[0]);
    const filter = (await screen.findByLabelText('Buscar carta')) as HTMLInputElement;
    expect(filter.value).toBe('007');
    expect(screen.queryByLabelText('Buscar set o carta')).toBeNull();
  });

  it('BC-8: error de red ⇒ texto breve en el grupo y los sets siguen', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockRejectedValue(new ApiClientError(500, { code: 'INTERNAL', message: 'boom' }));
    mount();
    await screen.findByLabelText('Buscar set o carta');
    TYPE('charizard');
    expect(await screen.findByText(/No pudimos buscar cartas ahora/, undefined, { timeout: 3000 })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Charizard Gala/ })).toBeInTheDocument();
  });

  it('BC-8: 429 ⇒ aviso llano con cuenta atrás, sin bucle de reintentos, sets siguen', async () => {
    const spy = vi.spyOn(api, 'searchBuylistCards').mockRejectedValue(
      new ApiClientError(429, { code: 'RATE_LIMITED', message: 'slow', details: { retryAfterSeconds: 30 } }),
    );
    mount();
    await screen.findByLabelText('Buscar set o carta');
    TYPE('charizard');
    expect(await screen.findByText(/Muchas búsquedas seguidas/, undefined, { timeout: 3000 })).toBeInTheDocument();
    expect(spy.mock.calls.length).toBeLessThanOrEqual(1);
    expect(screen.getByRole('button', { name: /Charizard Gala/ })).toBeInTheDocument();
  });

  // §BUYLIST-BUSCAR-CARTA (ajuste): el vacío grande de sets no debe aparecer si hay cartas.
  const pika = (over: Partial<CardDTO> = {}) => card(1, { name: 'Pikachu', ...over });

  it('cartas ≥ 1 y sets 0 ⇒ NO hay vacío de sets', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([pika()]));
    mount();
    await screen.findByLabelText('Buscar set o carta');
    TYPE('pikachu');
    await screen.findAllByTestId('card-search-row', undefined, { timeout: 3000 });
    expect(screen.queryByText('Sin sets')).toBeNull();
    expect(screen.queryByText(/No hay sets que coincidan/)).toBeNull();
  });

  it('cartas 0 y sets 0 ⇒ vacío con el texto de sets y cartas', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([]));
    mount();
    await screen.findByLabelText('Buscar set o carta');
    TYPE('pikachu');
    expect(await screen.findByText('No encontramos sets ni cartas con ese nombre.', undefined, { timeout: 3000 })).toBeInTheDocument();
    // Un solo vacío coherente: título «Sin resultados», sin «Sin sets» ni el aviso duplicado de cartas.
    expect(screen.getByText('Sin resultados')).toBeInTheDocument();
    expect(screen.queryByText('Sin sets')).toBeNull();
    expect(screen.queryByText('No hay cartas con ese nombre que compremos.')).toBeNull();
    expect(screen.queryByText('Cartas')).toBeNull();
  });

  it('cargando cartas ⇒ sin vacío de sets', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockImplementation(() => new Promise(() => {}));
    mount();
    await screen.findByLabelText('Buscar set o carta');
    TYPE('pikachu');
    expect(await screen.findByText('Buscando cartas…', undefined, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.queryByText('Sin sets')).toBeNull();
  });

  it('modo no cotizador ⇒ vacío de sets como antes', async () => {
    vi.spyOn(api, 'getMasterSets').mockResolvedValue({ data: [], page: 1, pageSize: 24, total: 0, scope: 'platform' } as never);
    renderWithProviders(<MasterSetPanel mode="platform" />, 'es');
    expect(await screen.findByText('Sin sets')).toBeInTheDocument();
    expect(screen.getByText('No hay sets que coincidan con tu búsqueda.')).toBeInTheDocument();
  });
});
