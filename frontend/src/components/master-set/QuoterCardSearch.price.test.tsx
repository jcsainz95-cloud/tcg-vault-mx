import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';
import * as api from '@/lib/api';
import type { BuylistBatchQuoteResultDTO, BuylistQuoteItemDTO, BuylistSetDTO, CardDTO, Finish } from '@/types/contract';
import { MasterSetPanel } from './MasterSetPanel';
import { rowPriceOf } from './QuoterCardSearch';

// §BUYLIST-BUSCAR-CARTA BC-12: precio de Compra en la fila, única fuente = POST /buylist/quote/batch.
const SET_A: BuylistSetDTO = { id: 'sv1', name: 'Scarlet Base', year: 2023, logoUrl: null, ptcgoCode: 'SVI' };
const card = (i: number, finishes: Finish[]): CardDTO =>
  ({
    id: `c${i}`, externalId: `x${i}`, name: `Charizard ex ${i}`, number: `${i}`, rarity: 'Rare',
    supertype: 'Pokémon', subtypes: [], setId: 'sv1', setName: 'Scarlet Base', setPtcgoCode: 'SVI',
    imageSmallUrl: 'https://img.test/s.png', imageLargeUrl: 'https://img.test/l.png', availableFinishes: finishes, displayFinishes: finishes,
  }) as CardDTO;
const page = (data: CardDTO[]) => ({ data, page: 1, pageSize: 8, total: data.length });
type Spec = { status: 'cotizada' | 'precio_pendiente'; cents: number | null };
/** Responde el batch según `plan[cardId:finish]`; lo no listado ⇒ ok:false. */
function planBatch(plan: Record<string, Spec>) {
  return vi.spyOn(api, 'batchQuote').mockImplementation(async (items: BuylistQuoteItemDTO[]) => ({
    results: items.map((it, index) => {
      const p = plan[`${it.cardId}:${it.finish}`];
      if (!p) return { index, cardId: it.cardId, ok: false, error: { code: 'NOT_FOUND', message: 'x' } };
      return {
        index, cardId: it.cardId, ok: true, rarity: 'Rare', priceBasis: 'market', referencePrice: null,
        quote: { status: p.status, quotedPriceCents: p.cents },
      };
    }) as unknown as BuylistBatchQuoteResultDTO[],
  }));
}
const TYPE = (v: string) => fireEvent.change(screen.getByLabelText('Buscar set o carta'), { target: { value: v } });
async function search(q = 'charizard') {
  renderWithProviders(<MasterSetPanel mode="quoter" onAddToSellCart={vi.fn()} />, 'es');
  await screen.findByLabelText('Buscar set o carta');
  TYPE(q);
}
const priceOf = async (i: number) =>
  (await screen.findAllByTestId('card-search-price', undefined, { timeout: 3000 }))[i];

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(api, 'listBuylistSets').mockResolvedValue([SET_A]);
});

describe('QuoterCardSearch · precio BC-12', () => {
  it('desde / único / iguales / sin precio, en una sola petición batch con un ítem por acabado', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(
      page([card(1, ['normal', 'holofoil']), card(2, ['normal']), card(3, ['normal', 'holofoil']), card(4, ['normal'])]),
    );
    const spy = planBatch({
      'c1:normal': { status: 'cotizada', cents: 5000 },
      'c1:holofoil': { status: 'cotizada', cents: 12000 },
      'c2:normal': { status: 'cotizada', cents: 123456 },
      'c3:normal': { status: 'cotizada', cents: 700 },
      'c3:holofoil': { status: 'cotizada', cents: 700 },
      'c4:normal': { status: 'precio_pendiente', cents: 999 },
    });
    await search();
    await waitFor(() => expect(screen.getByText('Te pagamos desde MX$50.00')).toBeInTheDocument(), { timeout: 3000 });
    expect(screen.getByText('Te pagamos MX$1,234.56')).toBeInTheDocument();
    expect(screen.getByText('Te pagamos MX$7.00')).toBeInTheDocument();
    expect(screen.getByText('Sin precio por ahora')).toBeInTheDocument();
    expect(screen.queryByText(/MX\$9\.99|MX\$0\.00|MX\$120/)).toBeNull();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toHaveLength(6);
    expect(spy.mock.calls[0][0].every((i) => i.rawCondition === 'NM' && i.productType === 'raw' && !('language' in i))).toBe(true);
  });

  it('las filas salen antes que el precio, con marcador «…» estable', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([card(1, ['normal'])]));
    vi.spyOn(api, 'batchQuote').mockImplementation(() => new Promise(() => {}));
    await search();
    expect((await priceOf(0)).textContent).toBe('…');
    expect(screen.getAllByTestId('card-search-row')).toHaveLength(1);
  });

  it('batch con error ⇒ «Sin precio por ahora»; filas y sets siguen', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([card(1, ['normal'])]));
    vi.spyOn(api, 'batchQuote').mockRejectedValue(new ApiClientError(500, { code: 'INTERNAL', message: 'boom' }));
    await search();
    await waitFor(() => expect(screen.getByText('Sin precio por ahora')).toBeInTheDocument(), { timeout: 3000 });
    expect(screen.getAllByTestId('card-search-row')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Scarlet Base/ })).toBeInTheDocument();
  });

  it('batch con 429 ⇒ «Sin precio por ahora» durante la espera, sin martillar', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([card(1, ['normal'])]));
    const spy = vi.spyOn(api, 'batchQuote').mockRejectedValue(
      Object.assign(new ApiClientError(429, { code: 'RATE_LIMITED', message: 'slow' }), { retryAfter: '30' }),
    );
    await search();
    await waitFor(() => expect(screen.getByText('Sin precio por ahora')).toBeInTheDocument(), { timeout: 3000 });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId('card-search-row')).toHaveLength(1);
  });

  it('la 2.ª petición no sale si cambia el texto antes de resolver la 1.ª', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockImplementation(() => new Promise(() => {}));
    const spy = planBatch({});
    await search();
    await new Promise((r) => setTimeout(r, 500));
    TYPE('char');
    await new Promise((r) => setTimeout(r, 500));
    expect(spy).not.toHaveBeenCalled();
  });

  it('BC-13: la fila no tiene botón de añadir', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([card(1, ['normal'])]));
    planBatch({ 'c1:normal': { status: 'cotizada', cents: 500 } });
    await search();
    await screen.findByText('Te pagamos MX$5.00', undefined, { timeout: 3000 });
    expect(screen.queryByRole('button', { name: /agregar|añadir/i })).toBeNull();
  });

  it('rowPriceOf: menor, solo cotizada y > 0', () => {
    expect(rowPriceOf([{ status: 'cotizada', cents: 900 }, { status: 'cotizada', cents: 300 }])).toEqual({ kind: 'from', cents: 300 });
    expect(rowPriceOf([{ status: 'precio_pendiente', cents: 300 }, { status: 'cotizada', cents: 0 }])).toEqual({ kind: 'none' });
    expect(rowPriceOf(undefined)).toEqual({ kind: 'none' });
  });

  it('candado: sin fórmula de precio en el archivo', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/master-set/QuoterCardSearch.tsx'), 'utf8')
      .split('\n').filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*') && !l.trim().startsWith('/*')).join('\n');
    expect(src).not.toMatch(/Math\.(round|floor)|\/\s*100\b|\*\s*(1\.|0\.)|\bmargin|\bmarkup|\* 100\b/i);
    expect(src).not.toMatch(/quotedPriceCents\s*[*+/-]/);
  });
});
