import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { BuylistView } from './BuylistView';
import { SELL_CART_KEY } from './useSellCart';
import * as api from '@/lib/api';
import type { BuylistBatchQuoteResultDTO, BuylistQuoteItemDTO, BuylistSetDTO, CardDTO, Finish } from '@/types/contract';

// §BUYLIST-AGREGAR-FILA AFA-1/AFA-6: la línea que queda en `tcg.sellCart` al añadir desde la FILA es la MISMA que la del BINDER.
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

const SET_A: BuylistSetDTO = { id: 'sv1', name: 'Scarlet Base', year: 2023, logoUrl: null, ptcgoCode: 'SVI' };
const card = (finishes: Finish[]): CardDTO =>
  ({
    id: 'c1', externalId: 'x1', name: 'Charizard ex', number: '5', rarity: 'Rare',
    supertype: 'Pokémon', subtypes: [], setId: 'sv1', setName: 'Scarlet Base', setPtcgoCode: 'SVI',
    imageSmallUrl: 'https://img.test/s.png', imageLargeUrl: 'https://img.test/l.png', availableFinishes: finishes, displayFinishes: finishes,
  }) as CardDTO;

interface Scenario {
  name: string;
  finishes: Finish[];
  cents: Partial<Record<Finish, number>>;
  extra?: Record<string, unknown>;
  spanish?: boolean;
  pick: { finish: Finish; es?: boolean };
}
const STAMP = { type: 'league', label: 'Liga', productId: 501 };
const PATTERN = { productId: 77, key: 'pokeball', label: 'Poké Ball' };
const SCENARIOS: Scenario[] = [
  { name: 'un acabado', finishes: ['normal'], cents: { normal: 5000 }, pick: { finish: 'normal' } },
  { name: 'multiacabado', finishes: ['normal', 'holofoil'], cents: { normal: 5000, holofoil: 12000 }, pick: { finish: 'holofoil' } },
  {
    name: 'español elegible (EN)', finishes: ['normal'], cents: { normal: 5000 }, spanish: true, pick: { finish: 'normal' },
    extra: { offers: { en: 5000, es: 3500 }, spanishEligible: true, stampOptions: [STAMP],
      versions: [{ key: 'en', language: 'en', stamp: null, offerCents: 5000, reason: null }, { key: 'es', language: 'es', stamp: null, offerCents: 3500, reason: null }] },
  },
  {
    name: 'español elegible (ES)', finishes: ['normal'], cents: { normal: 5000 }, spanish: true, pick: { finish: 'normal', es: true },
    extra: { offers: { en: 5000, es: 3500 }, spanishEligible: true, stampOptions: [STAMP] },
  },
  {
    name: 'con patternOptions', finishes: ['reverse_holo'], cents: { reverse_holo: 700 }, pick: { finish: 'reverse_holo' },
    extra: { patternOptions: [PATTERN], versions: [{ key: 'p', language: 'en', stamp: null, pattern: PATTERN, offerCents: 900, reason: null }] },
  },
];

function mockApi(s: Scenario) {
  vi.spyOn(api, 'listBuylistSets').mockResolvedValue([SET_A]);
  vi.spyOn(api, 'getBuylistQuotePolicy').mockResolvedValue({ minimumRequestCents: 0, spanishEnabled: !!s.spanish, leagueEnabled: true, spanishPenaltyPct: 30 });
  vi.spyOn(api, 'searchBuylistCards').mockImplementation(async (p) => {
    const hit = p?.setId === 'sv1' || (p?.q ?? '').toLowerCase().includes('charizard');
    const data = hit ? [card(s.finishes)] : [];
    return { data, page: 1, pageSize: 50, total: data.length };
  });
  vi.spyOn(api, 'batchQuote').mockImplementation(async (items: BuylistQuoteItemDTO[]) => ({
    results: items.map((it, index) => {
      const cents = s.cents[it.finish as Finish];
      if (cents == null) return { index, cardId: it.cardId, ok: false, error: { code: 'NOT_FOUND', message: 'x' } };
      return {
        index, cardId: it.cardId, ok: true, rarity: 'Rare', finish: it.finish, priceBasis: 'market', referencePrice: { status: 'priced', priceMxnCents: 9000 },
        paymentNotice: 'PAY_AFTER_RECEIPT',
        quote: { status: 'cotizada', quotedPriceCents: cents, currency: 'MXN' },
        ...(s.extra ?? {}),
      };
    }) as unknown as BuylistBatchQuoteResultDTO[],
  }));
}

const stored = (): Array<Record<string, unknown>> => {
  const raw = JSON.parse(window.localStorage.getItem(SELL_CART_KEY) ?? '{}') as { lines?: Array<Record<string, unknown>> };
  return (raw.lines ?? []).map((l) => ({ ...l, id: '#' }));
};
const SEARCH = () => screen.getByLabelText('Buscar set o carta');
const FIN_ES: Record<string, string> = { normal: 'Normal', holofoil: 'Holofoil', reverse_holo: 'Reverse Holo' };

async function addFromBinder(s: Scenario) {
  renderWithProviders(<BuylistView />, 'es');
  await screen.findByLabelText('Buscar set o carta');
  fireEvent.change(SEARCH(), { target: { value: 'Scarlet' } });
  fireEvent.click(await screen.findByRole('button', { name: /Scarlet Base/ }));
  const f = FIN_ES[s.pick.finish];
  const btn = await screen.findByRole('button', {
    name: s.pick.es
      ? new RegExp(`^Agregar Charizard ex \\(${f}\\) en español`)
      : s.spanish
        ? new RegExp(`^Agregar Charizard ex \\(${f}\\) en inglés`)
        : new RegExp(`^Agregar Charizard ex \\(${f}\\) a la venta`),
  });
  await waitFor(() => expect(btn).toBeEnabled());
  fireEvent.click(btn);
  await waitFor(() => expect(stored()).toHaveLength(1));
  const line = stored();
  cleanup();
  window.localStorage.clear();
  return line;
}

async function addFromRow(s: Scenario) {
  renderWithProviders(<BuylistView />, 'es');
  await screen.findByLabelText('Buscar set o carta');
  fireEvent.change(SEARCH(), { target: { value: 'charizard' } });
  const f = FIN_ES[s.pick.finish];
  const btn = await screen.findByRole('button', {
    name: s.pick.es
      ? new RegExp(`^Agregar Charizard ex \\(${f}\\) en español`)
      : s.spanish
        ? new RegExp(`^Agregar Charizard ex \\(${f}\\) en inglés`)
        : new RegExp(`^Agregar Charizard ex \\(${f}\\) a mi lista`),
  }, { timeout: 3000 });
  fireEvent.click(btn);
  await waitFor(() => expect(stored()).toHaveLength(1));
  return stored();
}

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('BuylistView · añadir desde la fila = añadir desde el binder (AFA-1)', () => {
  for (const s of SCENARIOS) {
    it(`${s.name}: la línea guardada en tcg.sellCart es idéntica`, async () => {
      mockApi(s);
      const fromBinder = await addFromBinder(s);
      const fromRow = await addFromRow(s);
      expect(fromRow).toEqual(fromBinder);
      if (s.extra?.patternOptions) expect((fromRow[0].quote as { patternOptions?: unknown }).patternOptions).toEqual(s.extra.patternOptions);
      expect(fromRow[0]).toMatchObject({ rawCondition: 'NM', quantity: 1, finish: s.pick.finish });
      // El importe es el que mandó el servidor (nada se calcula en la fila).
      const q = ((fromRow[0].quote as { quote: { quotedPriceCents: number } }).quote).quotedPriceCents;
      expect(q).toBe(s.pick.es ? 3500 : s.cents[s.pick.finish]);
    });
  }

  it('AFA-6 y total: añadir y «Quitar» deja la lista como estaba; el FAB cuenta lo añadido', async () => {
    const s = SCENARIOS[0];
    mockApi(s);
    renderWithProviders(<BuylistView />, 'es');
    await screen.findByLabelText('Buscar set o carta');
    fireEvent.change(SEARCH(), { target: { value: 'charizard' } });
    const add = await screen.findByTestId('row-add', undefined, { timeout: 3000 });
    expect(stored()).toHaveLength(0);
    fireEvent.click(add);
    await waitFor(() => expect(screen.getByTestId('row-add')).toHaveTextContent('En la lista · 1'));
    expect(screen.getByTestId('sell-cart-fab')).toHaveAttribute('aria-label', 'Carrito de venta, 1 carta(s)');
    fireEvent.click(screen.getByTestId('row-remove'));
    await waitFor(() => expect(stored()).toHaveLength(0));
    expect(screen.getByTestId('row-add')).toHaveTextContent('Agregar');
  });

  it('AF-8: añadir hace UNA consulta de tope de 1 ítem además del batch de precios', async () => {
    const s = SCENARIOS[0];
    mockApi(s);
    renderWithProviders(<BuylistView />, 'es');
    await screen.findByLabelText('Buscar set o carta');
    fireEvent.change(SEARCH(), { target: { value: 'charizard' } });
    const add = await screen.findByTestId('row-add', undefined, { timeout: 3000 });
    const spy = vi.mocked(api.batchQuote);
    const before = spy.mock.calls.length;
    fireEvent.click(add);
    await waitFor(() => expect(spy.mock.calls.length).toBe(before + 1));
    expect(spy.mock.calls[before][0]).toHaveLength(1);
  });
});
