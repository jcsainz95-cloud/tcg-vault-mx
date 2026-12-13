import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import es from '../../../../../../messages/es.json';
import en from '../../../../../../messages/en.json';

const quote = vi.fn();
vi.mock('@/lib/api/photo', async (orig) => ({ ...(await orig<typeof import('@/lib/api/photo')>()), quotePhoto: (b: unknown) => quote(b) }));
vi.mock('@/i18n/navigation', () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { StockLine } from './StockLine';
import { QuoteCard } from './QuoteCard';

const stock = (total: number) => ({
  total, cap: 10,
  byVersion: [
    { language: 'es', stampType: null, finish: 'holofoil', cardProductId: null, count: 5 },
    { language: 'en', stampType: null, finish: 'reverse_holo', cardProductId: 109, count: 2 },
    { language: 'es', stampType: 'league', finish: 'holofoil', cardProductId: 9, count: 0 },
  ],
});
const card = (over: object = {}) => ({
  rank: 1, kind: 'single', cardId: 'c1', name: 'Umbreon', setName: 'PRE', setCode: 'PRE', number: '1', language: 'en', finish: 'holofoil', stampType: null, imageUrl: null, confidence: 90,
  patternOptions: [{ code: 'poke_ball', label: 'Poke Ball Pattern', cardProductId: 109 }],
  ...over,
}) as never;

function wrap(node: React.ReactNode, locale: 'es' | 'en' = 'es') {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale={locale} messages={locale === 'es' ? es : en}>{node}</NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe('§FOTO-STOCK · línea «En tienda N de 10»', () => {
  it('muestra la línea y, al tocarla, el desglose por versión (idioma, acabado, patrón); omite filas en 0', () => {
    wrap(<StockLine c={card({ stock: stock(7) })} requested={1} />);
    expect(screen.getByTestId('stock-line').textContent).toContain('En tienda 7 de 10');
    expect(screen.queryByTestId('stock-breakdown')).toBeNull();
    fireEvent.click(screen.getByTestId('stock-line'));
    const rows = screen.getByTestId('stock-breakdown').textContent ?? '';
    expect(rows).toMatch(/ES · .*5/);
    expect(rows).toContain('Poke Ball Pattern');
    expect(rows).not.toMatch(/Liga/);
  });

  it('estados de color: verde < 80 %, ámbar 80-100 %, rojo si pasaría (FS-9)', () => {
    const tone = (total: number, req: number) => {
      const { unmount } = wrap(<StockLine c={card({ stock: stock(total) })} requested={req} />);
      const t = screen.getByTestId('stock').getAttribute('data-tone');
      unmount();
      return t;
    };
    expect(tone(7, 1)).toBe('ok');
    expect(tone(8, 1)).toBe('warn');
    expect(tone(8, 3)).toBe('over');
  });

  it('FS-11: aviso con los números del ejemplo, en español y en inglés', () => {
    const a = wrap(<StockLine c={card({ stock: stock(8) })} requested={3} />);
    expect(screen.getByTestId('stock-warning').textContent).toBe('Ya tienes 8; con estas 3 pasarías de 10');
    a.unmount();
    wrap(<StockLine c={card({ stock: stock(8) })} requested={3} />, 'en');
    expect(screen.getByTestId('stock-warning').textContent).toBe('You already have 8; with these 3 you would go over 10');
  });

  it('sin aviso en el límite exacto (7 + 3 = 10)', () => {
    wrap(<StockLine c={card({ stock: stock(7) })} requested={3} />);
    expect(screen.queryByTestId('stock-warning')).toBeNull();
  });

  it('stock:null ⇒ «No se pudo contar»; stock ausente o slab ⇒ nada', () => {
    const a = wrap(<StockLine c={card({ stock: null })} requested={1} />);
    expect(screen.getByTestId('stock-unknown').textContent).toContain('No se pudo contar');
    a.unmount();
    const b = wrap(<StockLine c={card()} requested={1} />);
    expect(screen.queryByTestId('stock')).toBeNull();
    b.unmount();
    wrap(<StockLine c={card({ kind: 'slab', stock: stock(9) })} requested={1} />);
    expect(screen.queryByTestId('stock')).toBeNull();
  });

  it('alta (FS-14): solo «En tienda N», sin «de 10», sin color ni aviso aunque pase; es/en', () => {
    const a = wrap(<StockLine c={card({ stock: stock(8) })} requested={3} alta />);
    expect(screen.getByTestId('stock-line').textContent).toContain('En tienda 8');
    expect(screen.getByTestId('stock-line').textContent).not.toContain('de 10');
    expect(screen.getByTestId('stock').getAttribute('data-tone')).toBe('neutral');
    expect(screen.queryByTestId('stock-warning')).toBeNull();
    a.unmount();
    wrap(<StockLine c={card({ stock: stock(8) })} requested={3} alta />, 'en');
    expect(screen.getByTestId('stock-line').textContent).toContain('In store 8');
    expect(screen.getByTestId('stock-line').textContent).not.toContain('of 10');
  });

  it('FS-5: la línea nunca pinta dinero', () => {
    wrap(<StockLine c={card({ stock: stock(8), prefill: { marketCents: 100000, buySuggestedCents: 70000 } })} requested={3} />);
    expect(screen.getByTestId('stock').textContent).not.toMatch(/MX\$|\$/);
  });
});

describe('§FOTO-STOCK · cotizador (FS-9)', () => {
  it('con total+cantidad > tope avisa y la oferta es la misma que sin aviso; no hay botón de compra', async () => {
    const shot = (c: object) => ({ id: 's1', mode: 'quote', createdAt: 1, thumb: 'blob:x', status: 'ready', response: null, chosen: c, edits: null, retakeStreak: 0, showManual: false, confirm: { state: 'idle' } });
    const offer = async (c: object, requested: number) => {
      quote.mockResolvedValue({ status: 'offer', offerCents: 59500 });
      const r = wrap(<QuoteCard shot={shot(c) as never} isSuperAdmin={false} online requested={requested} onRetake={() => {}} onChoose={() => {}} onToggleManual={() => {}} onRemove={() => {}} />);
      const text = (await screen.findByTestId('offer')).textContent;
      const warn = screen.queryByTestId('stock-warning');
      const buttons = screen.queryAllByRole('button').map((b) => b.textContent ?? '');
      r.unmount();
      return { text, warn: warn?.textContent ?? null, buttons };
    };
    const without = await offer(card({ stock: stock(5) }), 1);
    const withWarn = await offer(card({ stock: stock(10) }), 1);
    await waitFor(() => expect(withWarn.warn).toBe('Ya tienes 10; con esta pasarías de 10'));
    expect(without.warn).toBeNull();
    expect(withWarn.text).toBe(without.text);
    expect(withWarn.buttons.join('|')).not.toMatch(/alta|comprar|confirm/i);
  });

  it('el selector de versión muestra «(N)» por versión', async () => {
    quote.mockResolvedValue({ status: 'offer', offerCents: 1 });
    const c = card({ stock: stock(7), versions: [{ language: 'en', stampType: null, finish: 'holofoil', stockCount: 2 }, { language: 'es', stampType: null, finish: 'holofoil', stockCount: 5 }] });
    const shot = { id: 's1', mode: 'quote', createdAt: 1, thumb: 'blob:x', status: 'ready', response: null, chosen: c, edits: null, retakeStreak: 0, showManual: false, confirm: { state: 'idle' } };
    wrap(<QuoteCard shot={shot as never} isSuperAdmin={false} online onRetake={() => {}} onChoose={() => {}} onToggleManual={() => {}} onRemove={() => {}} />);
    expect(await screen.findByRole('option', { name: 'Español (5)' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Inglés (2)' })).toBeTruthy();
  });
});
