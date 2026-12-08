import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { setStoredUser } from '@/lib/session';
import { ApiClientError } from '@/lib/api-client';
import * as api from '@/lib/api';
import * as assistApi from '@/lib/api/search-assist';
import * as miss from '@/lib/search-miss';
import es from '../../../../../messages/es.json';
import en from '../../../../../messages/en.json';
import { CatalogView } from './CatalogView';
import { NOTIFY_INTENT_KEY } from './SearchAssistPanel';
import type { UserDTO } from '@/types/contract';

/** §BUSCADOR (API_CONTRACT_BUSCADOR §3, BUS-20..24): 0 resultados ⇒ UNA llamada a `search-assist`. */

const { routerSpies, urlParams } = vi.hoisted(() => ({
  routerSpies: { push: vi.fn(), replace: vi.fn() },
  urlParams: { current: new URLSearchParams() },
}));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/catalog',
  useRouter: () => routerSpies,
  Link: ({ href, children, ...p }: { href: string | { pathname: string }; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : href.pathname} {...p}>
      {children}
    </a>
  ),
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => urlParams.current }));

const customer: UserDTO = { id: 'u-1', email: 'a@b.mx', name: 'Ana', role: 'customer', locale: 'es', authProvider: 'local', emailVerified: true };
const A = es.catalogAssist;
const empty = { data: [], total: 0, page: 1, pageSize: 20 } as unknown as Awaited<ReturnType<typeof api.getCatalog>>;

const bulba: assistApi.SearchAssistResponse = {
  state: 'out_of_stock',
  suggestion: { name: 'Bulbasaur', inStockCount: 0, catalogCount: 2 },
  alternatives: [],
  notForSale: [
    { cardId: 'card-b1', name: 'Bulbasaur', setName: '151', number: '001', imageSmallUrl: null, finishes: ['holofoil', 'normal'] },
    { cardId: 'card-b2', name: 'Bulbasaur', setName: 'Base', number: '044', imageSmallUrl: null, finishes: ['normal'] },
  ],
};

let missSpy: ReturnType<typeof vi.spyOn>;
let assistSpy: ReturnType<typeof vi.spyOn>;
let wishSpy: ReturnType<typeof vi.spyOn>;
let listing: Awaited<ReturnType<typeof api.getCatalog>>;

beforeEach(async () => {
  vi.restoreAllMocks();
  routerSpies.push.mockClear();
  window.localStorage.clear();
  window.sessionStorage.clear();
  listing = await api.getCatalog({});
  missSpy = vi.spyOn(miss, 'sendSearchMiss').mockImplementation(() => undefined);
  wishSpy = vi.spyOn(api, 'addWishlistItem').mockResolvedValue({ id: 'w1' } as never);
  vi.spyOn(api, 'getCatalog').mockImplementation(async (f) => (f?.q === 'Gengar' ? listing : empty));
  assistSpy = vi.spyOn(assistApi, 'getSearchAssist');
});

function go(q: string, extra = '') {
  urlParams.current = new URLSearchParams(`q=${q}${extra}`);
  return renderWithProviders(<CatalogView />, 'es');
}

describe('CatalogView · search-assist', () => {
  it('did_you_mean: aviso con el nombre exacto, resultados de ese nombre, URL intacta y SIN search-miss', async () => {
    assistSpy.mockResolvedValue({ state: 'did_you_mean', suggestion: { name: 'Gengar', inStockCount: 3, catalogCount: 3 }, alternatives: [], notForSale: [] });
    go('gengarr');
    const box = await screen.findByTestId('assist-did-you-mean');
    expect(screen.getByTestId('assist-banner')).toHaveTextContent('¿Quisiste decir Gengar?');
    expect(box.querySelector('strong')).toHaveTextContent('Gengar');
    expect(screen.getByTestId('assist-have')).toHaveTextContent(A.sectionHave);
    expect(screen.queryByTestId('assist-notify')).toBeNull(); // ② oculta con notForSale vacío
    expect((await screen.findAllByRole('button', { name: 'Añadir al carrito' })).length).toBeGreaterThan(0);
    expect(assistSpy).toHaveBeenCalledTimes(1);
    expect(assistSpy).toHaveBeenCalledWith('gengarr');
    expect(window.location.search).not.toContain('Gengar');
    expect(missSpy).not.toHaveBeenCalled();
    // «Buscar justo lo que escribí» vuelve al vacío normal.
    fireEvent.click(screen.getByRole('button', { name: A.exact }));
    expect(screen.queryByTestId('assist-did-you-mean')).toBeNull();
    expect(screen.getByText(es.common.cardSearch.lead)).toBeInTheDocument();
    expect(assistSpy).toHaveBeenCalledTimes(1);
  });

  it('did_you_mean con notForSale: ① tejas con carrito y ② «Avísame» (sin precio) separadas', async () => {
    assistSpy.mockResolvedValue({
      state: 'did_you_mean',
      suggestion: { name: 'Gengar', inStockCount: 3, catalogCount: 5 },
      alternatives: [],
      notForSale: [{ cardId: 'card-gf', name: 'Gengar', setName: 'Fossil', number: '005', imageSmallUrl: null, finishes: ['holofoil'] }],
    });
    go('gnegar');
    await screen.findByTestId('assist-have');
    expect((await screen.findAllByRole('button', { name: 'Añadir al carrito' })).length).toBeGreaterThan(0);
    const notify = screen.getByTestId('assist-notify');
    expect(notify).toHaveTextContent(A.sectionNotify);
    expect(notify.textContent).not.toMatch(/\bDisponible\b|\$|MX/);
    expect(notify.querySelector('button')).toHaveTextContent(A.notifyShort);
    expect(missSpy).not.toHaveBeenCalled();
  });

  it('did_you_mean con lista corregida vacía ⇒ estado none (sin «Mostramos sus resultados»)', async () => {
    assistSpy.mockResolvedValue({ state: 'did_you_mean', suggestion: { name: 'Nada', inStockCount: 1, catalogCount: 1 }, alternatives: [], notForSale: [] });
    go('nadax');
    expect(await screen.findByText(A.noneTitle)).toBeInTheDocument();
    expect(screen.queryByTestId('assist-did-you-mean')).toBeNull();
  });

  it('empate: chips (≤ 3) para elegir, sin resultados, search-miss con lo escrito', async () => {
    assistSpy.mockResolvedValue({ state: 'none', suggestion: null, alternatives: ['Gengar', 'Genesect', 'Gible', 'Extra'], notForSale: [] });
    go('gengxr');
    const chips = await screen.findAllByRole('button', { name: /^(Gengar|Genesect|Gible|Extra)$/ });
    expect(chips.map((c) => c.textContent)).toEqual(['Gengar', 'Genesect', 'Gible']);
    expect(screen.queryByRole('button', { name: 'Añadir al carrito' })).toBeNull();
    await waitFor(() => expect(missSpy).toHaveBeenCalledWith('gengxr', 'card'));
    fireEvent.click(chips[0]);
    await waitFor(() => expect(screen.getByRole('searchbox', { name: es.common.cardSearch.placeholder })).toHaveValue('Gengar'));
  });

  it('none: vacío amable y search-miss con lo escrito; fallo ⇒ estado neutro SIN search-miss', async () => {
    assistSpy.mockResolvedValue({ state: 'none', suggestion: null, alternatives: [], notForSale: [] });
    const first = go('xyzqw');
    expect(await screen.findByText(A.noneTitle)).toBeInTheDocument();
    expect(screen.getByText(A.noneBody)).toBeInTheDocument();
    await waitFor(() => expect(missSpy).toHaveBeenCalledWith('xyzqw', 'card'));
    first.unmount();
    missSpy.mockClear();
    assistSpy.mockRejectedValue(new ApiClientError(429, { code: 'RATE_LIMITED', message: 'x' }));
    go('xyzqq');
    expect(await screen.findByTestId('assist-failed', undefined, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.queryByText(A.noneTitle)).toBeNull();
    expect(missSpy).not.toHaveBeenCalled();
  });

  it('out_of_stock: tarjetas SIN precio, SIN «Disponible», SIN carrito; etiqueta y «Avísame»; miss con el nombre exacto', async () => {
    assistSpy.mockResolvedValue(bulba);
    go('bulbasaurr');
    const cards = await screen.findAllByTestId('not-for-sale-card');
    expect(cards).toHaveLength(2);
    for (const c of cards) {
      expect(c).toHaveTextContent(A.unavailable);
      expect(c.textContent).not.toMatch(/\bDisponible\b/);
      expect(c.textContent).not.toMatch(/\d+[.,]\d{2}/);
      expect(c.querySelector('a[href*="checkout"]')).toBeNull();
    }
    expect(screen.queryByRole('button', { name: /carrito/i })).toBeNull();
    expect(screen.getByTestId('assist-banner')).toHaveTextContent('Por ahora no tenemos Bulbasaur.');
    expect(screen.getByTestId('assist-have-empty')).toHaveTextContent(A.noneHave);
    expect(screen.getByTestId('assist-notify')).toHaveTextContent(A.sectionNotify);
    await waitFor(() => expect(missSpy).toHaveBeenCalledWith('Bulbasaur', 'card'));
  });

  it('out_of_stock con stock de la especie: encabezado, resultados normales con carrito debajo, luego las no disponibles; SIN botón', async () => {
    assistSpy.mockResolvedValue({
      state: 'out_of_stock',
      suggestion: { name: 'Gengar', inStockCount: 3, catalogCount: 5 },
      alternatives: [],
      notForSale: [{ cardId: 'card-dg', name: 'Dark Gengar', setName: 'Team Rocket', number: '010', imageSmallUrl: null, finishes: ['holofoil'] }],
    });
    go('dark%20gengar');
    await screen.findByTestId('assist-have');
    expect(screen.getByTestId('assist-banner')).toHaveTextContent('No tenemos Dark Gengar. Mira lo que sí tenemos de Gengar:');
    expect(screen.queryByTestId('assist-have-empty')).toBeNull();
    expect((await screen.findAllByRole('button', { name: 'Añadir al carrito' })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Ver las de/ })).toBeNull();
    const card = screen.getByTestId('not-for-sale-card');
    expect(card).toHaveTextContent(A.unavailable);
    expect(card.textContent).not.toMatch(/\bDisponible\b|\$|MX/);
    expect(card.querySelector('button')).toHaveTextContent(A.notifyShort);
    await waitFor(() => expect(missSpy).toHaveBeenCalledWith('dark gengar', 'card'));
    expect(missSpy).not.toHaveBeenCalledWith('Gengar', 'card');
  });

  it('out_of_stock con especie cuya lista llega vacía: ① dice que no hay y ② sigue', async () => {
    assistSpy.mockResolvedValue({
      state: 'out_of_stock',
      suggestion: { name: 'Nada', inStockCount: 2, catalogCount: 5 },
      alternatives: [],
      notForSale: [{ cardId: 'card-dg', name: 'Dark Nada', setName: 'Team Rocket', number: '010', imageSmallUrl: null, finishes: ['holofoil'] }],
    });
    go('dark%20nada');
    await screen.findByTestId('not-for-sale-card');
    expect(screen.getByTestId('assist-have-empty')).toHaveTextContent(A.noneHave);
  });

  it('out_of_stock con inStockCount 0: banner «Por ahora no tenemos» y ① vacío', async () => {
    assistSpy.mockResolvedValue(bulba);
    go('bulbasaurr');
    await screen.findAllByTestId('not-for-sale-card');
    expect(screen.getByTestId('assist-banner')).toHaveTextContent('Por ahora no tenemos Bulbasaur.');
    expect(screen.getByTestId('assist-have-empty')).toBeInTheDocument();
  });

  it('Avísame con sesión: 1 POST con el primer acabado canónico y maxPct 10; 2.º clic no duplica; 409 ⇒ «Ya te avisaremos»', async () => {
    setStoredUser(customer);
    assistSpy.mockResolvedValue(bulba);
    go('bulbasaurr');
    const btns = await screen.findAllByRole('button', { name: /Avísame cuando llegue/ });
    fireEvent.click(btns[0]);
    await screen.findByText(A.saved);
    expect(wishSpy).toHaveBeenCalledTimes(1);
    expect(wishSpy).toHaveBeenCalledWith({ cardId: 'card-b1', finish: 'normal', maxPct: 10 });
    expect(screen.getAllByRole('button', { name: /Avísame cuando llegue/ })).toHaveLength(1);
    wishSpy.mockRejectedValueOnce(new ApiClientError(409, { code: 'WISHLIST_DUPLICATE', message: 'dup', details: { wishlistItemId: 'w', maxPct: 10 } }));
    fireEvent.click(screen.getByRole('button', { name: /Avísame cuando llegue/ }));
    await screen.findByText(A.duplicate);
  });

  it('Avísame: 422 WISHLIST_LIMIT_REACHED ⇒ enlace a la lista', async () => {
    setStoredUser(customer);
    assistSpy.mockResolvedValue(bulba);
    wishSpy.mockRejectedValue(new ApiClientError(422, { code: 'WISHLIST_LIMIT_REACHED', message: 'lim', details: { limit: 50, count: 50 } }));
    go('bulbasaurr');
    fireEvent.click((await screen.findAllByRole('button', { name: /Avísame cuando llegue/ }))[0]);
    expect(await screen.findByRole('link', { name: A.seeList })).toHaveAttribute('href', '/account/wishlist');
  });

  it('Avísame como invitado: guarda la intención y va a login con retorno a la búsqueda; sin POST', async () => {
    assistSpy.mockResolvedValue(bulba);
    go('bulbasaurr');
    fireEvent.click((await screen.findAllByRole('button', { name: /Avísame cuando llegue/ }))[1]);
    expect(wishSpy).not.toHaveBeenCalled();
    expect(routerSpies.push).toHaveBeenCalledWith({ pathname: '/login', query: { next: '/catalog?q=bulbasaurr' } });
    expect(JSON.parse(window.sessionStorage.getItem(NOTIFY_INTENT_KEY)!)).toMatchObject({ cardId: 'card-b2', finish: 'normal' });
  });

  it('al volver autenticado la intención se ejecuta sola, una vez, y se borra', async () => {
    setStoredUser(customer);
    window.sessionStorage.setItem(NOTIFY_INTENT_KEY, JSON.stringify({ cardId: 'card-b2', finish: 'normal', at: Date.now() }));
    assistSpy.mockResolvedValue(bulba);
    go('bulbasaurr');
    await screen.findByText(A.saved);
    expect(wishSpy).toHaveBeenCalledTimes(1);
    expect(wishSpy).toHaveBeenCalledWith({ cardId: 'card-b2', finish: 'normal', maxPct: 10 });
    expect(window.sessionStorage.getItem(NOTIFY_INTENT_KEY)).toBeNull();
  });

  it('con otros filtros activos 0 resultados NO llama a search-assist ni registra miss; con resultados tampoco', async () => {
    go('gengarr', '&setId=sv3');
    await waitFor(() => expect(api.getCatalog).toHaveBeenCalled());
    await screen.findByText(es.common.cardSearch.lead);
    expect(assistSpy).not.toHaveBeenCalled();
    expect(missSpy).not.toHaveBeenCalled();
  });

  it('el texto buscado jamás se pinta como HTML (ni se repite en la pantalla)', async () => {
    assistSpy.mockResolvedValue({ state: 'none', suggestion: null, alternatives: [], notForSale: [] });
    const { container } = go('%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E');
    await screen.findByTestId('assist-none');
    expect(container.querySelector('img[src="x"]')).toBeNull();
  });

  it('ES/EN con las mismas claves de assist', () => {
    expect(Object.keys(en.catalogAssist).sort()).toEqual(Object.keys(es.catalogAssist).sort());
  });

  it('in_stock: grilla normal + ② «Avísame» sin banner, sin search-miss y UNA sola llamada', async () => {
    vi.mocked(api.getCatalog).mockImplementation(async () => listing);
    assistSpy.mockResolvedValue({
      state: 'in_stock',
      suggestion: { name: 'Gengar', inStockCount: 3, catalogCount: 5 },
      alternatives: [],
      notForSale: [{ cardId: 'card-gf', name: 'Gengar', setName: 'Fossil', number: '005', imageSmallUrl: null, finishes: ['holofoil'] }],
    });
    go('gengar');
    const notify = await screen.findByTestId('assist-notify');
    expect((await screen.findAllByRole('button', { name: 'Añadir al carrito' })).length).toBeGreaterThan(0);
    expect(notify).toHaveTextContent(A.sectionNotify);
    expect(notify.textContent).not.toMatch(/\$|MX/);
    expect(notify.querySelector('button')).toHaveTextContent(A.notifyShort);
    expect(screen.queryByTestId('assist-banner')).toBeNull();
    expect(screen.queryByTestId('assist-have')).toBeNull();
    expect(assistSpy).toHaveBeenCalledTimes(1);
    expect(missSpy).not.toHaveBeenCalled();
  });

  it('in_stock con notForSale vacío ⇒ sin ②; con <3 letras ⇒ no se llama', async () => {
    vi.mocked(api.getCatalog).mockImplementation(async () => listing);
    assistSpy.mockResolvedValue({ state: 'in_stock', suggestion: { name: 'Gengar', inStockCount: 3, catalogCount: 3 }, alternatives: [], notForSale: [] });
    const { unmount } = go('gengar');
    expect((await screen.findAllByRole('button', { name: 'Añadir al carrito' })).length).toBeGreaterThan(0);
    await waitFor(() => expect(assistSpy).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('assist-notify')).toBeNull();
    unmount();
    assistSpy.mockClear();
    go('ge');
    expect((await screen.findAllByRole('button', { name: 'Añadir al carrito' })).length).toBeGreaterThan(0);
    expect(assistSpy).not.toHaveBeenCalled();
  });

  it('tecleo lento (450 ms/letra) ⇒ exactamente 1 llamada a search-assist, solo con el término asentado', async () => {
    assistSpy.mockResolvedValue({ state: 'none', suggestion: null, alternatives: [], notForSale: [] });
    urlParams.current = new URLSearchParams('');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderWithProviders(<CatalogView />, 'es');
      const input = screen.getAllByRole('searchbox')[0];
      const word = 'bulbasaur';
      for (let n = 1; n <= word.length; n++) {
        fireEvent.change(input, { target: { value: word.slice(0, n) } });
        await vi.advanceTimersByTimeAsync(450);
      }
      expect(assistSpy).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1000);
      await waitFor(() => expect(assistSpy).toHaveBeenCalledTimes(1));
      expect(assistSpy).toHaveBeenCalledWith('bulbasaur');
    } finally {
      vi.useRealTimers();
    }
  });

  it('429 con 0 resultados ⇒ estado neutro (no «anotamos»), sin search-miss', async () => {
    assistSpy.mockRejectedValue(new ApiClientError(429, { code: 'RATE_LIMITED', message: 'x' } as never));
    go('bulbasaur');
    const box = await screen.findByTestId('assist-failed', undefined, { timeout: 3000 });
    expect(box).toHaveTextContent('No encontramos resultados para «bulbasaur»');
    expect(box).toHaveTextContent(A.failBody);
    expect(box.textContent).not.toMatch(/Anotamos/);
    expect(missSpy).not.toHaveBeenCalled();
  });

  it('503 BUSY_TRY_AGAIN con Retry-After: 1 ⇒ un reintento silencioso y se muestra el resultado', async () => {
    const busy = new ApiClientError(503, { code: 'BUSY_TRY_AGAIN', message: 'x' } as never);
    busy.retryAfter = '0';
    assistSpy.mockRejectedValueOnce(busy).mockResolvedValueOnce({ state: 'none', suggestion: null, alternatives: [], notForSale: [] });
    go('xyzqv');
    expect(await screen.findByText(A.noneTitle, undefined, { timeout: 3000 })).toBeInTheDocument();
    expect(assistSpy).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('assist-failed')).toBeNull();
  });
});
