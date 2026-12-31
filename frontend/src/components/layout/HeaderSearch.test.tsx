import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, useState } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import es from '../../../messages/es.json';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { StorefrontHeader } from './StorefrontHeader';
import { CatalogView } from '@/app/[locale]/(storefront)/catalog/CatalogView';

/**
 * §BUSCADOR-MOVIL (pedido del dueño): campo siempre visible en < lg. jsdom no maqueta: aquí se fija la mecánica (clases,
 * navegación, estado y URL); la geometría la mide `e2e/header-search-mobile.spec.ts`.
 */
const { push, nav } = vi.hoisted(() => ({
  push: vi.fn(),
  nav: { pathname: '/', params: new URLSearchParams() },
}));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push, replace: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => nav.params }));
vi.mock('@/lib/api/card-show-page', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/card-show-page')>()),
  fetchCardShowHeaderTab: vi.fn(async () => false),
}));

const header = () => within(screen.getByTestId('header-search'));
const field = () => header().getByRole('searchbox') as HTMLInputElement;
const url = () => new URLSearchParams(window.location.search);

beforeEach(() => {
  push.mockReset();
  window.localStorage.clear();
  nav.pathname = '/';
  nav.params = new URLSearchParams();
  window.history.replaceState(null, '', '/es');
});

describe('Buscador de la cabecera · < lg', () => {
  it.each([
    ['es', 'Busca tu carta: Pikachu, PRE 078', 'Buscar carta', 'Borrar búsqueda'],
    ['en', 'Find your card: Pikachu, PRE 078', 'Search cards', 'Clear search'],
  ] as const)('%s: formulario de búsqueda solo en < lg, con etiqueta, texto y letra de 16 px', (locale, ph, label, clear) => {
    renderWithProviders(<StorefrontHeader />, locale);
    const form = screen.getByRole('search');
    expect(form.className.split(/\s+/)).toContain('lg:hidden');
    expect(form).toHaveAttribute('action', `/${locale}/catalog`);
    const input = field();
    expect(input).toHaveAttribute('placeholder', ph);
    expect(input).toHaveAccessibleName(label);
    expect(input).toHaveAttribute('type', 'search');
    expect(input).toHaveAttribute('name', 'q');
    expect(input).toHaveAttribute('enterkeyhint', 'search');
    expect(input.className.split(/\s+/)).toEqual(expect.arrayContaining(['text-[16px]', 'h-[46px]', 'w-full']));
    expect(header().queryByRole('button')).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'x' } });
    expect(header().getByRole('button', { name: clear })).toBeInTheDocument();
  });

  it('fuera de Comprar: enviar navega a /catalog?q=… y sin texto no navega', () => {
    renderWithProviders(<StorefrontHeader />, 'es');
    fireEvent.submit(screen.getByRole('search'));
    fireEvent.change(field(), { target: { value: '   ' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(push).not.toHaveBeenCalled();
    fireEvent.change(field(), { target: { value: ' PRE 078 ' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(push).toHaveBeenCalledWith('/catalog?q=PRE%20078');
  });

  it('en Comprar filtra ahí mismo, conserva filtros, pestaña y orden; la ✕ borra solo el término', async () => {
    nav.pathname = '/catalog';
    const start = 'q=Char&productType=raw&rarity=Rare+Holo&sort=price_asc';
    nav.params = new URLSearchParams(start);
    window.history.replaceState(null, '', `/es/catalog?${start}`);
    renderWithProviders(
      <>
        <StorefrontHeader />
        <CatalogView />
      </>,
      'es',
    );
    await waitFor(() => expect(field()).toHaveValue('Char'));
    const kept = () => {
      expect(url().get('productType')).toBe('raw');
      expect(url().get('rarity')).toBe('Rare Holo');
      expect(url().get('sort')).toBe('price_asc');
    };

    fireEvent.change(field(), { target: { value: 'Chariz' } });
    fireEvent.submit(screen.getByRole('search'));
    await waitFor(() => expect(url().get('q')).toBe('Chariz'));
    kept();
    expect(push).not.toHaveBeenCalled();
    // El campo de FILTROS enseña siempre lo mismo (y al revés).
    const sheetFields = () => screen.getAllByRole('searchbox', { name: /Nombre, colección, número/ }) as HTMLInputElement[];
    for (const el of sheetFields()) expect(el).toHaveValue('Chariz');
    fireEvent.change(sheetFields()[0], { target: { value: 'Charizard' } });
    await waitFor(() => expect(field()).toHaveValue('Charizard'));

    fireEvent.click(header().getByRole('button', { name: 'Borrar búsqueda' }));
    expect(field()).toHaveValue('');
    await waitFor(() => expect(url().has('q')).toBe(false));
    kept();
    for (const el of sheetFields()) expect(el).toHaveValue('');
  });

  it('al salir de Comprar el campo queda vacío y vuelve a navegar', async () => {
    nav.pathname = '/catalog';
    nav.params = new URLSearchParams('q=Pikachu');
    function Harness() {
      const [inShop, setInShop] = useState(true);
      return (
        <>
          <StorefrontHeader />
          {inShop && <CatalogView />}
          <button type="button" onClick={() => setInShop(false)}>
            salir
          </button>
        </>
      );
    }
    renderWithProviders(<Harness />, 'es');
    await waitFor(() => expect(field()).toHaveValue('Pikachu'));
    fireEvent.click(screen.getByRole('button', { name: 'salir' }));
    await waitFor(() => expect(field()).toHaveValue(''));
    fireEvent.change(field(), { target: { value: 'Mew' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(push).toHaveBeenCalledWith('/catalog?q=Mew');
  });
});

/**
 * BM-Q1: el HTML del servidor llega antes que el JavaScript; lo que el cliente ya escribió no se borra al hidratar.
 */
describe('Buscador de la cabecera · escrito antes de cargar', () => {
  async function hydrateTyped(typed: string, inShop: boolean, extra?: React.ReactNode) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const tree = (
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="es" messages={es}>
          <StorefrontHeader />
          {inShop && <CatalogView />}
          {extra}
        </NextIntlClientProvider>
      </QueryClientProvider>
    );
    const container = document.body.appendChild(document.createElement('div'));
    container.innerHTML = renderToString(tree);
    const input = container.querySelector<HTMLInputElement>('[data-testid="header-search"] input')!;
    expect(input.value).toBe('');
    input.focus();
    input.value = typed;
    const root = await act(async () => hydrateRoot(container, tree));
    return {
      input,
      cleanup: () => {
        act(() => root.unmount());
        container.remove();
      },
    };
  }

  it('fuera de Comprar: se conserva, sale la ✕ y Enter navega con ese texto', async () => {
    const { input, cleanup } = await hydrateTyped('Pik', false);
    expect(field()).toBe(input);
    expect(input).toHaveValue('Pik');
    expect(input).toHaveFocus();
    expect(header().getByRole('button', { name: 'Borrar búsqueda' })).toBeInTheDocument();
    fireEvent.submit(screen.getByRole('search'));
    expect(push).toHaveBeenCalledWith('/catalog?q=Pik');
    cleanup();
  });

  it('en Comprar con ?q=: gana lo escrito, llega a la URL y conserva filtros y orden', async () => {
    nav.pathname = '/catalog';
    const start = 'q=Char&productType=raw&sort=price_asc';
    nav.params = new URLSearchParams(start);
    window.history.replaceState(null, '', `/es/catalog?${start}`);
    const { input, cleanup } = await hydrateTyped('Pik', true);
    await waitFor(() => expect(url().get('q')).toBe('Pik'));
    expect(input).toHaveValue('Pik');
    expect(url().get('productType')).toBe('raw');
    expect(url().get('sort')).toBe('price_asc');
    for (const el of screen.getAllByRole('searchbox', { name: /Nombre, colección, número/ })) expect(el).toHaveValue('Pik');
    expect(push).not.toHaveBeenCalled();
    cleanup();
  });

  it('BQ1-S1: lo escrito en otra página, sin enviar, no se aplica al llegar a Comprar con ?q=', async () => {
    function LaterShop() {
      const [inShop, setInShop] = useState(false);
      return inShop ? (
        <CatalogView />
      ) : (
        <button type="button" onClick={() => setInShop(true)}>
          ir a Comprar
        </button>
      );
    }
    const { input, cleanup } = await hydrateTyped('Mew', false, <LaterShop />);
    expect(input).toHaveValue('Mew');
    nav.pathname = '/catalog';
    nav.params = new URLSearchParams('q=Char');
    window.history.replaceState(null, '', '/es/catalog?q=Char');
    fireEvent.click(screen.getByRole('button', { name: 'ir a Comprar' }));
    await waitFor(() => expect(input).toHaveValue('Char'));
    for (const el of screen.getAllByRole('searchbox', { name: /Nombre, colección, número/ })) expect(el).toHaveValue('Char');
    expect(url().get('q')).toBe('Char');
    cleanup();
  });
});
