import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { BuylistView } from './BuylistView';
import * as api from '@/lib/api';
import type { BuylistQuoteItemDTO, BuylistBatchQuoteResultDTO, BuylistQuotePolicyDTO } from '@/types/contract';

/**
 * §BUYLIST-ES-VISIBLE (dueño 2026-11-29: «B y sello de liga») + hallazgo (d): agregar desde la REJILLA no
 * debe perder `stampOptions`/`versions` (sin ellas el carrito no ofrece «De liga»). Todo monto lo manda el servidor.
 */
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const PP = { type: 'prize_pack', label: 'Prize Pack', productId: 9001 };
const v = (language: 'en' | 'es', stamp: typeof PP | null, offerCents: number | null) => ({
  key: `${language}:${stamp?.productId ?? 'n'}`,
  language,
  stamp,
  offerCents,
  reason: null,
});

function policy(on: boolean): BuylistQuotePolicyDTO {
  return { minimumRequestCents: 5000, ...(on ? { spanishEnabled: true, leagueEnabled: true, spanishPenaltyPct: 15 } : {}) } as BuylistQuotePolicyDTO;
}

/** Pikachu: liga, SIN español. Charizard: español Y liga. Zapdos: nada (carta normal de siempre). */
function mockServer(on: boolean) {
  vi.spyOn(api, 'getBuylistQuotePolicy').mockResolvedValue(policy(on));
  vi.spyOn(api, 'batchQuote').mockImplementation(async (items: BuylistQuoteItemDTO[]) => ({
    results: items.map((it, index): BuylistBatchQuoteResultDTO => {
      const base = {
        index,
        cardId: it.cardId,
        ok: true as const,
        rarity: 'Rare',
        finish: it.finish ?? ('normal' as const),
        priceBasis: 'market' as const,
        referencePrice: { status: 'priced' as const, priceMxnCents: 9000 },
        paymentNotice: 'PAY_AFTER_RECEIPT' as const,
      };
      const q = (cents: number) => ({ status: 'cotizada' as const, quotedPriceCents: cents, currency: 'MXN' as const });
      if (!on) return { ...base, quote: q(5000) };
      if (it.cardId === 'c-pikachu')
        return {
          ...base,
          quote: q(5000),
          offers: { en: 5000, es: null },
          spanishEligible: false,
          stampOptions: [PP],
          versions: [v('en', null, 5000), v('en', PP, 40000)],
        };
      if (it.cardId === 'c-charizard')
        return {
          ...base,
          quote: q(5000),
          offers: { en: 5000, es: 4250 },
          spanishEligible: true,
          stampOptions: [PP],
          versions: [v('en', null, 5000), v('es', null, 4250), v('en', PP, 40000), v('es', PP, 34000)],
        };
      return { ...base, quote: q(5000) };
    }),
  }));
}

async function openBaseSet() {
  const searchSet = screen.queryByLabelText('Buscar set o carta');
  if (!searchSet) return;
  fireEvent.change(searchSet, { target: { value: 'Base' } });
  fireEvent.click(await screen.findByRole('button', { name: /Base Set/ }));
}

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('hallazgo (d): la rejilla conserva stampOptions y versions al agregar', () => {
  it('Pikachu (liga, sin español) agregado desde la rejilla ofrece «De liga» en el carrito', async () => {
    mockServer(true);
    renderWithProviders(<BuylistView />, 'es');
    await openBaseSet();
    const btn = await screen.findByRole('button', { name: /^Agregar Pikachu \(Normal\) a la venta/ });
    await waitFor(() => expect(btn).toBeEnabled());
    fireEvent.click(btn);
    fireEvent.click(screen.getByTestId('sell-cart-fab'));
    expect(await screen.findByTestId('stamp-segment')).toBeInTheDocument();
  });
});

async function tileButtons(name: string) {
  await openBaseSet();
  return screen.findByRole('button', { name: new RegExp(`^Agregar ${name} \\(Normal\\)`) });
}

describe('§BUYLIST-ES-VISIBLE · cabecera', () => {
  it('dial encendido: el renglón sale con las dos frases (ES)', async () => {
    mockServer(true);
    renderWithProviders(<BuylistView />, 'es');
    const line = await screen.findByTestId('buylist-spanish-line');
    expect(line).toHaveTextContent('Compramos cartas en inglés y en español. También las que traen sello de liga.');
  });
  it('en inglés también', async () => {
    mockServer(true);
    renderWithProviders(<BuylistView />, 'en');
    expect(await screen.findByTestId('buylist-spanish-line')).toHaveTextContent('We buy cards in English and in Spanish.');
  });
  it('liga apagada: se quita la segunda frase', async () => {
    mockServer(true);
    vi.spyOn(api, 'getBuylistQuotePolicy').mockResolvedValue({ ...policy(true), leagueEnabled: false } as BuylistQuotePolicyDTO);
    renderWithProviders(<BuylistView />, 'es');
    const line = await screen.findByTestId('buylist-spanish-line');
    expect(line).toHaveTextContent('Compramos cartas en inglés y en español.');
    expect(line).not.toHaveTextContent('sello de liga');
  });
  it('dial apagado: nada de idioma en la cabecera', async () => {
    mockServer(false);
    renderWithProviders(<BuylistView />, 'es');
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(api.getBuylistQuotePolicy).toHaveBeenCalled());
    expect(screen.queryByTestId('buylist-spanish-line')).toBeNull();
  });
});

describe('§BUYLIST-ES-VISIBLE · rejilla', () => {
  it('carta con español: dos botones con precio del servidor; tocar «Español» agrega en español y avisa', async () => {
    mockServer(true);
    renderWithProviders(<BuylistView />, 'es');
    await openBaseSet();
    const es = await screen.findByRole('button', { name: /^Agregar Charizard \(Normal\) en español/ });
    const en = screen.getByRole('button', { name: /^Agregar Charizard \(Normal\) en inglés/ });
    expect(en).toHaveTextContent('Inglés');
    expect(en).toHaveTextContent('MX$50.00');
    expect(es).toHaveTextContent('MX$42.50');
    expect(screen.getByTestId('quoter-pick-hint')).toHaveTextContent('Toca el precio de la carta que tienes: en inglés o en español.');
    // sin idioma por defecto: ningún «Agregar» suelto para esa carta
    expect(screen.queryByRole('button', { name: /^Agregar Charizard \(Normal\) a la venta/ })).toBeNull();
    fireEvent.click(es);
    expect(screen.getByText('Charizard (Normal) agregada al carrito (en español).')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('sell-cart-fab'));
    const line = await screen.findByTestId('sell-cart-line-prices');
    expect(within(line).getByText('MX$42.50')).toBeInTheDocument();
    expect(screen.getByTestId('language-segment')).toBeInTheDocument();
    // hallazgo (d) con español: el carrito también ofrece «De liga»
    expect(screen.getByTestId('stamp-segment')).toBeInTheDocument();
  });

  it('tocar «Inglés» agrega en inglés con el precio en inglés', async () => {
    mockServer(true);
    renderWithProviders(<BuylistView />, 'es');
    await openBaseSet();
    fireEvent.click(await screen.findByRole('button', { name: /^Agregar Charizard \(Normal\) en inglés/ }));
    expect(screen.getByText('Charizard (Normal) agregada al carrito.')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('sell-cart-fab'));
    expect(within(await screen.findByTestId('sell-cart-line-prices')).getByText('MX$50.00')).toBeInTheDocument();
  });

  it('carta con liga: etiqueta «También con sello de liga»; carta sin español: un precio y «Agregar»', async () => {
    mockServer(true);
    renderWithProviders(<BuylistView />, 'es');
    const add = await tileButtons('Pikachu');
    const tile = add.closest('li')!;
    expect(within(tile).getByTestId('league-tag')).toHaveTextContent('También con sello de liga');
    expect(within(tile).queryByRole('button', { name: /en español/ })).toBeNull();
    // Zapdos: carta de siempre, sin etiqueta
    const zap = (await screen.findByRole('button', { name: /^Agregar Zapdos \(Normal\) a la venta/ })).closest('li')!;
    expect(within(zap).queryByTestId('league-tag')).toBeNull();
  });

  it('I-1: la etiqueta de liga no es un botón muerto; con la carta ya en el carrito abre el carrito donde se elige «De liga»', async () => {
    mockServer(true);
    renderWithProviders(<BuylistView />, 'es');
    const add = await tileButtons('Pikachu');
    const tile = add.closest('li')!;
    // fuera del carrito: solo informativa (no es botón) y dice dónde se elige
    expect(within(tile).getByTestId('league-tag').tagName).not.toBe('BUTTON');
    expect(within(tile).getByTestId('league-tag')).toHaveTextContent('También con sello de liga');
    await waitFor(() => expect(add).toBeEnabled());
    fireEvent.click(add);
    // en el carrito: botón que abre el carrito con el segmento «De liga»
    const tag = within(tile).getByTestId('league-tag');
    expect(tag.tagName).toBe('BUTTON');
    fireEvent.click(tag);
    expect(await screen.findByTestId('stamp-segment')).toBeInTheDocument();
  });

  it('M-1: «Te pagamos» va pegado a los botones (sin hueco de altura mínima entre ambos)', async () => {
    mockServer(true);
    renderWithProviders(<BuylistView />, 'es');
    await openBaseSet();
    const es = await screen.findByRole('button', { name: /^Agregar Charizard \(Normal\) en español/ });
    const group = es.closest('[role="group"]')!;
    const block = group.parentElement!.previousElementSibling as HTMLElement;
    expect(block).toHaveAttribute('data-testid', 'sell-price-block');
    expect(block.className).not.toMatch(/min-h/);
  });

  it('M-2: al agregar, la teja dice el idioma («En el carrito · Español») y el botón elegido queda relleno', async () => {
    mockServer(true);
    renderWithProviders(<BuylistView />, 'es');
    await openBaseSet();
    const es = await screen.findByRole('button', { name: /^Agregar Charizard \(Normal\) en español/ });
    const tile = es.closest('li')!;
    expect(es).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(es);
    expect(tile).toHaveTextContent('En el carrito · Español');
    expect(within(tile).getByRole('button', { name: /en español/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(tile).getByRole('button', { name: /en inglés/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('dial apagado: la rejilla y el carrito no muestran nada de idioma ni de liga', async () => {
    mockServer(false);
    renderWithProviders(<BuylistView />, 'es');
    const btn = await tileButtons('Charizard');
    await waitFor(() => expect(btn).toBeEnabled());
    expect(screen.queryByTestId('quoter-pick-hint')).toBeNull();
    expect(screen.queryByTestId('league-tag')).toBeNull();
    fireEvent.click(btn);
    fireEvent.click(screen.getByTestId('sell-cart-fab'));
    await screen.findByTestId('sell-cart-line-prices');
    expect(screen.queryByTestId('language-segment')).toBeNull();
    expect(screen.queryByTestId('stamp-segment')).toBeNull();
    expect(document.body.textContent).not.toMatch(/en español|sello de liga/i);
  });
});
