/**
 * API_CONTRACT §MKT.H (§MKT-MEDIR-ACC, criterio 26) — las señales de accesorios y mazos, de la pantalla a
 * `gtag`/`fbq` pasando por el `track()` real. Sin consentimiento, 0 llamadas; con él, `PageView`/`ViewContent`/
 * `AddToCart` y sus GA4; `add_to_cart` solo si el carrito cambió; ⛔ nunca el texto del visitante.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { accCard, accDetail, photo } from '@/test/accessories.testkit';
import type { MetaDeckGroupsDTO, MetaDeckLineDTO } from '@/types/contract';
import { flushPendingEvents, setRuntimeConsent, track } from './track';

const { urlParams } = vi.hoisted(() => ({ urlParams: { current: new URLSearchParams() } }));
vi.mock('next/navigation', () => ({ useSearchParams: () => urlParams.current }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/accesorios',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/session', async (orig) => ({
  ...(await orig<typeof import('@/lib/session')>()),
  useSession: () => ({ user: null, isAuthenticated: false, ready: true }),
}));

import { AccessoriesShopView } from '@/app/[locale]/(storefront)/accesorios/AccessoriesShopView';
import { AccessoryDetailView } from '@/app/[locale]/(storefront)/accesorios/[id]/AccessoryDetailView';
import { DeckAvailability } from '@/app/[locale]/(storefront)/decks-meta/DeckAvailability';
import { PasteListView } from '@/app/[locale]/(storefront)/decks-meta/pegar/PasteListView';

type W = { gtag?: unknown; fbq?: unknown };
let gtag: ReturnType<typeof vi.fn>;
let fbq: ReturnType<typeof vi.fn>;
const ga = (name: string) => gtag.mock.calls.filter((c) => c[1] === name).map((c) => c[2] as Record<string, unknown>);
const px = (name: string) => fbq.mock.calls.filter((c) => c[1] === name).map((c) => c[2] as Record<string, unknown>);

const BINDER = accCard({ id: 'acc-binder', name: 'Binder 9 bolsillos', category: 'binders', priceCents: 25000 });
const BINDER_ITEM = { item_id: 'a_acc-binder', item_name: 'Binder 9 bolsillos', item_category: 'accessory', price: 250, quantity: 1 };

function at(path: string) {
  window.history.replaceState(null, '', path);
}

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  urlParams.current = new URLSearchParams();
  vi.stubEnv('NEXT_PUBLIC_MEASUREMENT_MODE', 'on');
  setRuntimeConsent({ analytics: true, ads: true });
  gtag = vi.fn();
  fbq = vi.fn();
  (window as unknown as W).gtag = gtag;
  (window as unknown as W).fbq = fbq;
  vi.spyOn(api, 'getAccessories').mockResolvedValue({ items: [BINDER], page: 1, pageSize: 24, total: 1 });
  vi.spyOn(api, 'getAccessory').mockResolvedValue(accDetail({ id: 'acc-binder', name: 'Binder 9 bolsillos', category: 'binders', priceCents: 25000, maxQty: 2 }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  setRuntimeConsent(null);
  delete (window as unknown as W).gtag;
  delete (window as unknown as W).fbq;
  at('/');
});

const addFromTile = async (usr: ReturnType<typeof userEvent.setup>) =>
  usr.click(await screen.findByRole('button', { name: /Agregar Binder 9 bolsillos/ }));

describe('§MKT.H · lista de accesorios', () => {
  it.each(['/es/accesorios', '/es/accesorios?category=binders', '/es/accesorios?category=binders&page=2'])(
    'en %s: PageView y AddToCart a Meta, page_view y add_to_cart a GA4',
    async (path) => {
      at(path);
      urlParams.current = new URLSearchParams(window.location.search);
      track('page_view', { page_location: window.location.href, page_referrer: '' });
      const usr = userEvent.setup();
      renderWithProviders(<AccessoriesShopView />, 'es');
      await addFromTile(usr);
      expect(ga('page_view')).toHaveLength(1);
      expect(px('PageView')).toHaveLength(1);
      expect(ga('add_to_cart')).toHaveLength(1);
      expect(ga('add_to_cart')[0]).toMatchObject({ items: [BINDER_ITEM], value: 250, currency: 'MXN' });
      expect(px('AddToCart')).toEqual([{ value: 250, currency: 'MXN', content_ids: ['a_acc-binder'], content_type: 'product', num_items: 1 }]);
    },
  );

  it('con `?q=` no sale nada a Meta (GA4 sí, sin el término)', async () => {
    at('/es/accesorios?q=binder');
    urlParams.current = new URLSearchParams(window.location.search);
    const usr = userEvent.setup();
    renderWithProviders(<AccessoriesShopView />, 'es');
    await addFromTile(usr);
    expect(fbq).not.toHaveBeenCalled();
    expect(ga('add_to_cart')).toHaveLength(1);
    expect(ga('add_to_cart')[0].page_location).toBe(`${window.location.origin}/es/accesorios`);
  });

  it('en el tope de 99 el carrito no cambia ⇒ no hay add_to_cart', async () => {
    at('/es/accesorios');
    window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: [], accessories: [{ id: 'acc-binder', qty: 99 }], updatedAt: Date.now() }));
    const usr = userEvent.setup();
    renderWithProviders(<AccessoriesShopView />, 'es');
    await addFromTile(usr);
    expect(ga('add_to_cart')).toHaveLength(0);
    expect(px('AddToCart')).toHaveLength(0);
  });

  it('sin consentimiento (o rechazado) ⇒ 0 llamadas; sin elegir aún, sale al aceptar', async () => {
    at('/es/accesorios');
    setRuntimeConsent({ analytics: false, ads: false });
    const usr = userEvent.setup();
    renderWithProviders(<AccessoriesShopView />, 'es');
    await addFromTile(usr);
    expect(gtag).not.toHaveBeenCalled();
    expect(fbq).not.toHaveBeenCalled();
    setRuntimeConsent(null);
    await addFromTile(usr);
    expect(gtag).not.toHaveBeenCalled();
    expect(fbq).not.toHaveBeenCalled();
    setRuntimeConsent({ analytics: true, ads: true });
    flushPendingEvents();
    expect(ga('add_to_cart')).toHaveLength(1);
  });
});

describe('§MKT.H · ficha de accesorio', () => {
  it('view_item/ViewContent una vez y add_to_cart/AddToCart con la cantidad elegida; sin cambio, nada', async () => {
    at('/es/accesorios/acc-binder');
    const usr = userEvent.setup();
    renderWithProviders(<AccessoryDetailView id="acc-binder" />, 'es');
    const add = await screen.findByRole('button', { name: 'Agregar al carrito' });
    await waitFor(() => expect(ga('view_item')).toHaveLength(1));
    expect(ga('view_item')[0]).toMatchObject({ items: [BINDER_ITEM], value: 250, currency: 'MXN' });
    expect(px('ViewContent')).toHaveLength(1);
    // Sube a 2 (el tope) y agrega.
    await usr.click(within(screen.getByRole('group', { name: 'Cantidad' })).getAllByRole('button')[1]);
    await usr.click(add);
    expect(ga('add_to_cart')).toEqual([expect.objectContaining({ items: [{ ...BINDER_ITEM, quantity: 2 }], value: 500 })]);
    expect(px('AddToCart')).toEqual([expect.objectContaining({ value: 500, num_items: 2 })]);
    await usr.click(add); // apagado: ya está todo en el carrito
    expect(ga('add_to_cart')).toHaveLength(1);
    expect(ga('view_item')).toHaveLength(1);
  });

  it('sin consentimiento ⇒ 0 llamadas', async () => {
    at('/es/accesorios/acc-binder');
    setRuntimeConsent({ analytics: false, ads: false });
    const usr = userEvent.setup();
    renderWithProviders(<AccessoryDetailView id="acc-binder" />, 'es');
    await usr.click(await screen.findByRole('button', { name: 'Agregar al carrito' }));
    expect(gtag).not.toHaveBeenCalled();
    expect(fbq).not.toHaveBeenCalled();
  });
});

const CANARY = 'canario-texto-del-visitante';
const line: MetaDeckLineDTO = {
  rawName: CANARY,
  setCode: 'TWM',
  number: '130',
  quantity: 2,
  group: 'pokemon',
  matchStatus: 'matched',
  card: { cardId: 'c-1', name: 'Dragapult ex', imageUrl: 'https://img/x.png' },
  availableQty: 2,
  unitPriceMxnCents: 61500,
  unitInventoryItemIds: ['inv-a', 'inv-b'],
};
const energyLine: MetaDeckLineDTO = {
  ...line,
  quantity: 8,
  group: 'energy',
  matchStatus: 'unmatched_basic_energy',
  card: null,
  availableQty: 0,
  unitPriceMxnCents: null,
  unitInventoryItemIds: [],
  basicEnergy: { energyType: 'fire', accessoryId: 'acc-fire', name: 'Energía Fuego', unitPriceCents: 500, soldOut: false, photo: photo('acc-fire') },
};
const groups: MetaDeckGroupsDTO = { pokemon: [line], trainer: [], energy: [energyLine] };
const CARD_ITEM = { item_id: 'c_c-1', item_name: 'Dragapult ex', item_category: 'card', price: 615 };

describe('§MKT.H · mazos', () => {
  it('«agregar todo» ⇒ UN add_to_cart con las piezas nuevas; la que ya estaba no cuenta', async () => {
    at('/es/decks-meta/dragapult-ex');
    window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: ['inv-a'], updatedAt: Date.now() }));
    const usr = userEvent.setup();
    renderWithProviders(<DeckAvailability groups={groups} />, 'es');
    await usr.click(screen.getByRole('button', { name: /de jalón/i }));
    expect(ga('add_to_cart')).toEqual([expect.objectContaining({ items: [{ ...CARD_ITEM, quantity: 1 }], value: 615 })]);
    expect(px('AddToCart')).toEqual([{ value: 615, currency: 'MXN', content_ids: ['c_c-1'], content_type: 'product', num_items: 1 }]);
  });

  it('dos piezas iguales ⇒ quantity 2; energía ⇒ a_<accesorio> con su cantidad', async () => {
    at('/es/decks-meta/dragapult-ex');
    const usr = userEvent.setup();
    renderWithProviders(<DeckAvailability groups={groups} />, 'es');
    await usr.click(screen.getByRole('button', { name: /de jalón/i }));
    expect(ga('add_to_cart')[0]).toMatchObject({ items: [{ ...CARD_ITEM, quantity: 2 }], value: 1230 });
    await usr.click(screen.getByRole('button', { name: /Agregar 8 Energía/ }));
    expect(ga('add_to_cart')[1]).toMatchObject({
      items: [expect.objectContaining({ item_id: 'a_acc-fire', item_category: 'accessory', price: 5, quantity: 8 })],
      value: 40,
    });
    expect(px('AddToCart')[1]).toMatchObject({ content_ids: ['a_acc-fire'], num_items: 8 });
  });

  it('en /en el `item_name` de la energía es el nombre del catálogo; lo visible sigue traducido', async () => {
    at('/en/decks-meta/dragapult-ex');
    const usr = userEvent.setup();
    renderWithProviders(<DeckAvailability groups={groups} />, 'en');
    expect(screen.getByText('Fire Energy')).toBeInTheDocument();
    await usr.click(screen.getByRole('button', { name: /Add 8 Fire/ }));
    expect(ga('add_to_cart')[0]).toMatchObject({ items: [{ item_id: 'a_acc-fire', item_name: 'Energía Fuego' }] });
  });

  it('sin consentimiento ⇒ 0 llamadas', async () => {
    at('/es/decks-meta/dragapult-ex');
    setRuntimeConsent({ analytics: false, ads: false });
    const usr = userEvent.setup();
    renderWithProviders(<DeckAvailability groups={groups} />, 'es');
    await usr.click(screen.getByRole('button', { name: /de jalón/i }));
    expect(gtag).not.toHaveBeenCalled();
    expect(fbq).not.toHaveBeenCalled();
  });

  it('«pegar lista»: ni el texto pegado ni `rawName` salen a Google ni a Meta', async () => {
    at('/es/decks-meta/pegar');
    vi.spyOn(api, 'pasteDeckList').mockResolvedValue({ groups: { pokemon: [line], trainer: [], energy: [] } });
    const usr = userEvent.setup();
    const { container } = renderWithProviders(<PasteListView />, 'es');
    fireEvent.change(within(container).getByRole('textbox'), { target: { value: `4 ${CANARY} TWM 130` } });
    fireEvent.submit(container.querySelector('form')!);
    await usr.click(await screen.findByRole('button', { name: /de jalón/i }));
    expect(ga('add_to_cart')).toHaveLength(1);
    expect(px('AddToCart')).toHaveLength(1);
    expect(JSON.stringify([gtag.mock.calls, fbq.mock.calls])).not.toContain(CANARY);
    // C-F5: la ruta nueva no pinta campos sensibles.
    expect(container.querySelector('input[type="password"],input[type="email"],input[type="tel"],input[autocomplete^="cc-"]')).toBeNull();
  });
});
