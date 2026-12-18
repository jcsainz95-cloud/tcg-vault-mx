import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useState } from 'react';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import type { BuylistBatchQuoteResultDTO, BuylistQuoteItemDTO, BuylistSetDTO, CardDTO, CardLanguage, Finish } from '@/types/contract';
import { QuoterCardSearch } from './QuoterCardSearch';
import type { RowSell } from './QuoterRowAdd';

// §BUYLIST-AGREGAR-FILA AFA-2..6, AFA-8: botones «Agregar» en la fila del buscador de cartas.
const SET_A: BuylistSetDTO = { id: 'sv1', name: 'Scarlet Base', year: 2023, logoUrl: null, ptcgoCode: 'SVI' };
const card = (i: number, finishes: Finish[]): CardDTO =>
  ({
    id: `c${i}`, externalId: `x${i}`, name: `Charizard ex ${i}`, number: `${i}`, rarity: 'Rare',
    supertype: 'Pokémon', subtypes: [], setId: 'sv1', setName: 'Scarlet Base', setPtcgoCode: 'SVI',
    imageSmallUrl: 'https://img.test/s.png', imageLargeUrl: 'https://img.test/l.png', availableFinishes: finishes, displayFinishes: finishes,
  }) as CardDTO;
const page = (data: CardDTO[]) => ({ data, page: 1, pageSize: 8, total: data.length });
type Spec = { status: 'cotizada' | 'precio_pendiente'; cents: number | null; es?: number };
function planBatch(plan: Record<string, Spec>) {
  return vi.spyOn(api, 'batchQuote').mockImplementation(async (items: BuylistQuoteItemDTO[]) => ({
    results: items.map((it, index) => {
      const p = plan[`${it.cardId}:${it.finish}`];
      if (!p) return { index, cardId: it.cardId, ok: false, error: { code: 'NOT_FOUND', message: 'x' } };
      return {
        index, cardId: it.cardId, ok: true, rarity: 'Rare', priceBasis: 'market', referencePrice: null,
        quote: { status: p.status, quotedPriceCents: p.cents },
        ...(p.es != null ? { offers: { en: p.cents, es: p.es }, spanishEligible: true } : {}),
      };
    }) as unknown as BuylistBatchQuoteResultDTO[],
  }));
}

/** Lista de venta mínima en memoria: misma firma que `RowSell`; registra cada alta para medir lo que llega a `addFromMasterSet`. */
const adds = vi.fn();
function Harness({ spanish = false, onOpenSet = vi.fn() }: { spanish?: boolean; onOpenSet?: () => void }) {
  const [qty, setQty] = useState<Record<string, number>>({});
  const sell: RowSell = {
    spanishEnabled: spanish,
    onAdd: (cell, variant, code, language) => {
      adds(cell, variant, code, language);
      const k = `${cell.cardId}:${variant.finish}:${language ?? 'en'}`;
      setQty((q) => ({ ...q, [k]: (q[k] ?? 0) + 1 }));
    },
    qtyOf: (id, f, l) => qty[`${id}:${f}:${l}`] ?? 0,
    onRemove: (id, f, l: CardLanguage) => setQty((q) => ({ ...q, [`${id}:${f}:${l}`]: Math.max(0, (q[`${id}:${f}:${l}`] ?? 0) - 1) })),
  };
  return <QuoterCardSearch q="charizard" onOpenSet={onOpenSet} sell={sell} />;
}
const addButtons = () => screen.queryAllByTestId('row-add');
const waitPrice = () => waitFor(() => {
  const p = screen.queryAllByTestId('card-search-price');
  expect(p.length).toBeGreaterThan(0);
  expect(p.every((x) => x.textContent !== '…')).toBe(true);
}, { timeout: 3000 });

beforeEach(() => {
  vi.restoreAllMocks();
  adds.mockClear();
  vi.spyOn(api, 'listBuylistSets').mockResolvedValue([SET_A]);
});
afterEach(() => vi.useRealTimers());

describe('QuoterRowAdd · AF-2/AF-3 qué botones salen', () => {
  it('un acabado cotizado ⇒ un botón «Agregar» con aria de nombre + acabado + importe, hermano de la fila', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([card(1, ['normal'])]));
    planBatch({ 'c1:normal': { status: 'cotizada', cents: 5000 } });
    renderWithProviders(<Harness />, 'es');
    const btn = await screen.findByRole('button', { name: 'Agregar Charizard ex 1 (Normal) a mi lista, MX$50.00' });
    expect(btn).toHaveTextContent('Agregar');
    expect(btn.className).toContain('min-h-[44px]');
    expect(btn.className).toContain('min-w-[44px]');
    const row = screen.getByTestId('card-search-row');
    expect(row.contains(btn)).toBe(false); // no hay botón dentro de botón
    expect(row.querySelector('button')).toBeNull();
    expect(btn.closest('li')).toBe(row.closest('li'));
  });

  it('varios acabados ⇒ un botón por acabado cotizado con etiqueta e importe; el no cotizado no se pinta', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([card(1, ['normal', 'reverse_holo', 'holofoil'])]));
    planBatch({
      'c1:normal': { status: 'cotizada', cents: 5000 },
      'c1:reverse_holo': { status: 'precio_pendiente', cents: 800 },
      'c1:holofoil': { status: 'cotizada', cents: 12000 },
    });
    renderWithProviders(<Harness />, 'es');
    await waitFor(() => expect(addButtons()).toHaveLength(2), { timeout: 3000 });
    expect(addButtons()[0]).toHaveTextContent('+ Normal · MX$50.00');
    expect(addButtons()[1]).toHaveTextContent('+ Holofoil · MX$120.00');
    expect(screen.queryByRole('button', { name: /Reverse Holo/ })).toBeNull();
  });

  it('AFA-2: sin precio, pendiente, importe 0 o nulo ⇒ 0 botones (nunca se añade lo no cotizado)', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(
      page([card(1, ['normal']), card(2, ['normal']), card(3, ['normal']), card(4, ['normal'])]),
    );
    planBatch({
      'c1:normal': { status: 'precio_pendiente', cents: 999 },
      'c2:normal': { status: 'cotizada', cents: 0 },
      'c3:normal': { status: 'cotizada', cents: null },
    });
    renderWithProviders(<Harness />, 'es');
    await waitPrice();
    expect(screen.getAllByText('Sin precio por ahora')).toHaveLength(4);
    expect(addButtons()).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /a mi lista/ })).toBeNull();
  });

  it('AFA-2: con el precio pendiente («…») o el batch fallido ⇒ 0 botones', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([card(1, ['normal'])]));
    vi.spyOn(api, 'batchQuote').mockImplementation(() => new Promise(() => {}));
    renderWithProviders(<Harness />, 'es');
    await screen.findByTestId('card-search-row');
    expect(screen.getByTestId('card-search-price').textContent).toBe('…');
    expect(addButtons()).toHaveLength(0);
  });

  it('AFA-2: batch fallido ⇒ «Sin precio por ahora» y 0 botones', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([card(1, ['normal'])]));
    vi.spyOn(api, 'batchQuote').mockRejectedValue(new Error('boom'));
    renderWithProviders(<Harness />, 'es');
    await waitFor(() => expect(screen.getByTestId('card-search-price').textContent).toBe('Sin precio por ahora'), { timeout: 3000 });
    expect(addButtons()).toHaveLength(0);
  });

  it('sin la prop `sell` (otros usos) la fila no pinta botones', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([card(1, ['normal'])]));
    planBatch({ 'c1:normal': { status: 'cotizada', cents: 5000 } });
    renderWithProviders(<QuoterCardSearch q="charizard" onOpenSet={vi.fn()} />, 'es');
    await waitPrice();
    expect(addButtons()).toHaveLength(0);
  });
});

describe('QuoterRowAdd · AF-4 idioma', () => {
  it('con español elegible reutiliza QuoterPickButtons (EN/ES con su cifra) y ES entrega language="es" y la oferta del servidor', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([card(1, ['normal'])]));
    planBatch({ 'c1:normal': { status: 'cotizada', cents: 5000, es: 3500 } });
    renderWithProviders(<Harness spanish />, 'es');
    const es = await screen.findByRole('button', { name: /en español · te pagamos MX\$35\.00/ });
    expect(addButtons()).toHaveLength(0);
    fireEvent.click(es);
    expect(adds).toHaveBeenCalledTimes(1);
    expect(adds.mock.calls[0][3]).toBe('es');
    expect(adds.mock.calls[0][1].quote.offers.es).toBe(3500);
    expect(screen.getByTestId('row-in-list')).toHaveTextContent('Español · En la lista · 1');
  });

  it('dial apagado ⇒ un solo botón, aunque el servidor mande `offers.es`', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([card(1, ['normal'])]));
    planBatch({ 'c1:normal': { status: 'cotizada', cents: 5000, es: 3500 } });
    renderWithProviders(<Harness spanish={false} />, 'es');
    await waitFor(() => expect(addButtons()).toHaveLength(1), { timeout: 3000 });
    expect(screen.queryByRole('button', { name: /en español/ })).toBeNull();
  });
});

describe('QuoterRowAdd · AF-7 feedback, doble toque, foco, quitar', () => {
  async function setup() {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([card(1, ['normal'])]));
    planBatch({ 'c1:normal': { status: 'cotizada', cents: 5000 } });
    const onOpenSet = vi.fn();
    renderWithProviders(<Harness onOpenSet={onOpenSet} />, 'es');
    await waitFor(() => expect(addButtons()).toHaveLength(1), { timeout: 3000 });
    return { onOpenSet };
  }

  it('AFA-3: doble toque rápido ⇒ 1 alta; un segundo toque deliberado después ⇒ cantidad 2', async () => {
    await setup();
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1_000_000);
    fireEvent.click(addButtons()[0]);
    now.mockReturnValue(1_000_150);
    fireEvent.click(addButtons()[0]);
    expect(adds).toHaveBeenCalledTimes(1);
    expect(addButtons()[0]).toHaveTextContent('En la lista · 1');
    now.mockReturnValue(1_000_900);
    fireEvent.click(addButtons()[0]);
    expect(adds).toHaveBeenCalledTimes(2);
    expect(addButtons()[0]).toHaveTextContent('En la lista · 2');
  });

  it('AFA-4: teclado (Tab/Enter/Espacio), foco estable al cambiar a «En la lista · N», «Quitar» operable y foco vuelve a «Agregar»', async () => {
    const user = userEvent.setup();
    const { onOpenSet } = await setup();
    await user.tab(); // fila (abre el binder)
    expect(screen.getByTestId('card-search-row')).toHaveFocus();
    await user.tab();
    const add = addButtons()[0];
    expect(add).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(add).toHaveTextContent('En la lista · 1');
    expect(add).toHaveFocus(); // mismo nodo, foco intacto
    await user.tab();
    const remove = screen.getByTestId('row-remove');
    expect(remove).toHaveFocus();
    expect(onOpenSet).not.toHaveBeenCalled(); // tocar un botón NO abre el binder
    await user.keyboard(' ');
    expect(addButtons()[0]).toHaveTextContent('Agregar');
    expect(screen.queryByTestId('row-remove')).toBeNull();
    expect(addButtons()[0]).toHaveFocus(); // el foco no se pierde al desaparecer «Quitar»
  });

  it('AFA-4: tocar la fila fuera de los botones abre el binder; tocar «Agregar» no', async () => {
    const { onOpenSet } = await setup();
    fireEvent.click(addButtons()[0]);
    expect(onOpenSet).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('card-search-row'));
    expect(onOpenSet).toHaveBeenCalledTimes(1);
  });

  it('AFA-6: «Quitar» deja la lista como estaba (cantidad 2 → 1 → sin línea)', async () => {
    await setup();
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(2_000_000);
    fireEvent.click(addButtons()[0]);
    now.mockReturnValue(2_001_000);
    fireEvent.click(addButtons()[0]);
    expect(addButtons()[0]).toHaveTextContent('En la lista · 2');
    fireEvent.click(screen.getByTestId('row-remove'));
    expect(addButtons()[0]).toHaveTextContent('En la lista · 1');
    fireEvent.click(screen.getByTestId('row-remove'));
    expect(addButtons()[0]).toHaveTextContent('Agregar');
    expect(screen.queryByTestId('row-remove')).toBeNull();
  });

  it('textos en inglés (paridad)', async () => {
    vi.spyOn(api, 'searchBuylistCards').mockResolvedValue(page([card(1, ['normal'])]));
    planBatch({ 'c1:normal': { status: 'cotizada', cents: 5000 } });
    renderWithProviders(<Harness />, 'en');
    const btn = await screen.findByRole('button', { name: /^Add Charizard ex 1 \(.+\) to my list, / });
    fireEvent.click(btn);
    expect(within(btn.closest('li') as HTMLElement).getByTestId('row-add')).toHaveTextContent('In list · 1');
    expect(screen.getByRole('button', { name: /^Remove Charizard ex 1/ })).toBeInTheDocument();
  });
});
