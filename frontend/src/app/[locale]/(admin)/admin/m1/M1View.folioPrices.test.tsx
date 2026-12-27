import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, within, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { M1View } from './M1View';
import { config } from '@/lib/config';
import { RoleProvider } from '@/lib/role';
import { setStoredUser } from '@/lib/session';
import * as fx from '@/lib/mock/fixtures';
import type { MasterSetBinderResponse, Role, UserDTO, VariantControlsRequest, VariantPricingDTO } from '@/types/contract';
import es from '../../../../../../messages/es.json';

/**
 * BINDER-FOLIO-SIN-PRECIOS (BM-Q1): al panel de la variante también se llega por «Buscar por folio» y por `?folio=`.
 * Aquí NO se simula `useRole` ni `@/lib/api`: corren el `RoleProvider` y las funciones reales, contra un `fetch` de
 * mentira que además deja contar las peticiones.
 */

const nav = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(nav.search) }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));

const PIECE = fx.mockInventory.find((i) => i.folio === 'INV-000201')!;
const SET_ID = PIECE.card.setId;

// Precios inventados de la variante (carta de la pieza, acabado normal). El «servidor» los guarda y el PUT los cambia.
let server: VariantPricingDTO;
const startPricing = (): VariantPricingDTO => ({
  buy: { suggestedCents: 111_100, overrideCents: 123_400, effectiveCents: 123_400, source: 'override', premiumAtFloor: false },
  sell: { suggestedCents: 222_200, overrideCents: 234_500, effectiveCents: 234_500, source: 'override', premiumAtFloor: false },
  bounty: {
    enabled: true,
    priceCents: 345_600,
    targetQty: 3,
    acquiredQty: 1,
    completedAt: null,
    effective: true,
    curveQuoteCents: 111_100,
    payoutCents: 345_600,
    cappedByMarket: false,
  },
});

let binderMode: 'ok' | 'pending' | 'fail' = 'ok';
let release: Array<() => void> = [];
let requests: string[] = [];

function binderBody(): MasterSetBinderResponse {
  const body = fx.mockMasterSetBinder(SET_ID);
  return {
    ...body,
    cells: body.cells.map((c) =>
      c.cardId !== PIECE.card.id ? c : { ...c, variants: c.variants.map((v) => (v.finish === 'normal' ? { ...v, pricing: structuredClone(server) } : v)) },
    ),
  };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const method = init?.method ?? 'GET';
  requests.push(`${method} ${path}`);
  const byFolio = path.match(/^\/admin\/inventory\/by-folio\/(.+)$/);
  if (byFolio) {
    const it = fx.mockInventory.find((i) => i.folio === decodeURIComponent(byFolio[1]))!;
    return Promise.resolve(json({ id: it.id, folio: it.folio, status: it.status, productType: it.productType, finish: it.finish, owner: { type: 'platform' }, card: { id: it.card.id, name: it.card.name } }));
  }
  if (path === '/admin/inventory/items') {
    const q = url.searchParams.get('q');
    const cardId = url.searchParams.get('cardId');
    const finish = url.searchParams.get('finish');
    const data = url.searchParams.get('stamped')
      ? []
      : fx.mockInventory.filter((i) => (!q || i.folio === q) && (!cardId || i.card.id === cardId) && (!finish || i.finish === finish));
    return Promise.resolve(json({ data, total: data.length, page: 1, pageSize: 100 }));
  }
  if (path === '/admin/inventory/master-sets') return Promise.resolve(json(fx.mockMasterSetIndex({})));
  if (path === `/admin/inventory/master-sets/${SET_ID}`) {
    if (binderMode === 'fail') return Promise.resolve(json({ error: { code: 'INTERNAL', message: 'boom' } }, 500));
    if (binderMode === 'pending') return new Promise((res) => release.push(() => res(json(binderBody()))));
    return Promise.resolve(json(binderBody()));
  }
  if (method === 'PUT' && path === `/admin/pricing/variant-controls/${PIECE.card.id}/normal`) {
    const req = JSON.parse(String(init?.body)) as VariantControlsRequest;
    if (req.sellOverrideCents != null) server.sell = { ...server.sell, overrideCents: req.sellOverrideCents, effectiveCents: req.sellOverrideCents };
    if (req.buyOverrideCents != null) server.buy = { ...server.buy, overrideCents: req.buyOverrideCents, effectiveCents: req.buyOverrideCents };
    if (req.bounty?.priceCents != null) server.bounty = { ...server.bounty!, priceCents: req.bounty.priceCents, payoutCents: req.bounty.priceCents };
    return Promise.resolve(json({ cardId: PIECE.card.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', pricing: structuredClone(server) }));
  }
  return new Promise(() => {});
}

const user = (role: Role): UserDTO =>
  ({ id: `u-${role}`, email: `${role}@example.test`, name: 'Cuenta de prueba', role, locale: 'es' }) as UserDTO;

const mocksBefore = config.useMocks;
beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/es/admin/m1');
  config.useMocks = false;
  nav.search = '';
  server = startPricing();
  binderMode = 'ok';
  release = [];
  requests = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch);
});
afterEach(() => {
  config.useMocks = mocksBefore;
  window.localStorage.clear();
});

function renderM1(role: Role) {
  setStoredUser(user(role));
  return renderWithProviders(
    <RoleProvider>
      <M1View />
    </RoleProvider>,
    'es',
  );
}

async function searchFolio(folio = PIECE.folio) {
  fireEvent.change(screen.getByLabelText(es.admin.inventory.folioSearch.label), { target: { value: folio } });
  fireEvent.click(screen.getByRole('button', { name: es.admin.inventory.folioSearch.cta }));
  return screen.findByRole('dialog', { name: /Charizard|Zapdos/ });
}

async function openFromAlbum() {
  fireEvent.click(await screen.findByRole('button', { name: /Base Set/ }));
  const tile = await waitFor(() => {
    const found = screen
      .getAllByRole('button')
      .find((b) => b.getAttribute('aria-haspopup') === 'dialog' && /Charizard/.test(b.textContent ?? '') && /Normal/.test(b.textContent ?? ''));
    if (!found) throw new Error('sin teja');
    return found;
  });
  fireEvent.click(tile);
  return screen.findByRole('dialog', { name: /Charizard/ });
}

const toggle = (d: HTMLElement) => within(d).queryByRole('button', { name: /^Precios\b/ });
const region = (d: HTMLElement) => within(d).findByRole('region', { name: es.admin.pricing.console.title });
const bountySwitch = (d: HTMLElement) => within(d).queryByRole('switch', { name: (n) => n.startsWith(es.admin.bounty.toggle) });
const binderCalls = () => requests.filter((r) => r === `GET /admin/inventory/master-sets/${SET_ID}`).length;
const rowFolio = async (d: HTMLElement) => (await within(d).findByRole('button', { name: PIECE.folio })).closest('li');
/** Lo que enseña «Precios»: el texto de la consola y lo tecleado en sus campos. */
function snapshot(r: HTMLElement) {
  return { text: r.textContent, inputs: Array.from(r.querySelectorAll('input')).map((i) => `${i.type}:${i.value}:${i.checked}`) };
}

describe('folio ⇒ «Precios» · criterio 1: igual que desde el álbum', () => {
  it('dueño, «Buscar por folio» ⇒ abierta, con compra, venta y bounty; la fila sigue resaltada', async () => {
    renderM1('super_admin');
    const d = await searchFolio();
    const r = await region(d);
    expect(toggle(d)).toHaveAttribute('aria-expanded', 'true');
    expect(within(r).getByText(es.admin.pricing.console.buyLong)).toBeInTheDocument();
    expect(within(r).getByText(es.admin.pricing.console.sellLong)).toBeInTheDocument();
    expect(bountySwitch(d)).toBeInTheDocument();
    for (const v of ['1234', '2345', '3456']) expect(within(r).getByDisplayValue(v)).toBeInTheDocument();
    expect(await rowFolio(d)).toHaveClass('bg-surface-2');
  });

  it('dueño, liga ?folio= ⇒ lo mismo que enseña el álbum, carácter por carácter', async () => {
    nav.search = `folio=${PIECE.folio}`;
    renderM1('super_admin');
    const byLink = snapshot(await region(await screen.findByRole('dialog', { name: /Charizard/ })));
    fireEvent.click(screen.getByRole('button', { name: es.admin.drawer.close }));
    const byAlbum = snapshot(await region(await openFromAlbum()));
    expect(byLink).toEqual(byAlbum);
    expect(byLink.inputs.join()).toContain('3456');
  });

  it('operador ⇒ plegada; al abrirla, solo lectura y con la línea de la cuenta del dueño', async () => {
    renderM1('vault_operator');
    const d = await searchFolio();
    const btn = await within(d).findByRole('button', { name: /^Precios\b/ });
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(within(d).queryByRole('region', { name: es.admin.pricing.console.title })).toBeNull();
    fireEvent.click(btn);
    const r = await region(d);
    expect(within(d).getByText(es.admin.drawer.pricesOwnerOnly)).toBeInTheDocument();
    expect(within(r).queryAllByRole('textbox')).toHaveLength(0);
    expect(within(r).queryByRole('button', { name: es.admin.pricing.console.save })).toBeNull();
    expect(bountySwitch(d)).toBeNull();
  });
});

describe('folio ⇒ «Precios» · criterio 2: guardar', () => {
  it('guardar venta y bounty ⇒ valores nuevos sin recargar; plegar y abrir, y el álbum, tampoco enseñan viejos', async () => {
    renderM1('super_admin');
    const d = await searchFolio();
    let r = await region(d);
    const before = binderCalls();
    fireEvent.change(within(r).getByDisplayValue('2345'), { target: { value: '5678' } });
    fireEvent.change(within(r).getByDisplayValue('3456'), { target: { value: '6789' } });
    fireEvent.click(within(r).getByRole('button', { name: es.admin.pricing.console.save }));
    await waitFor(() => expect(requests.some((q) => q.startsWith('PUT /admin/pricing/variant-controls'))).toBe(true));
    await waitFor(() => expect(binderCalls()).toBeGreaterThan(before));
    expect(server.sell.overrideCents).toBe(567_800);
    r = await region(d);
    expect(within(r).getByDisplayValue('5678')).toBeInTheDocument();

    // Plegar y abrir vuelve a montar la consola: toma lo del servidor, no la foto de antes de guardar.
    fireEvent.click(toggle(d)!);
    fireEvent.click(toggle(d)!);
    r = await region(d);
    expect(within(r).getByDisplayValue('5678')).toBeInTheDocument();
    expect(within(r).getByDisplayValue('6789')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: es.admin.drawer.close }));
    const again = await region(await openFromAlbum());
    expect(within(again).getByDisplayValue('5678')).toBeInTheDocument();
    expect(within(again).getByDisplayValue('6789')).toBeInTheDocument();
  });
});

describe('folio ⇒ «Precios» · criterio 3: si tardan o fallan', () => {
  it('tardan ⇒ el panel abre con sus piezas y dice que está cargando; al llegar, aparecen', async () => {
    binderMode = 'pending';
    renderM1('super_admin');
    const d = await searchFolio();
    expect(await rowFolio(d)).toHaveClass('bg-surface-2');
    expect(within(d).getByText(es.admin.drawer.pricesLoading)).toBeInTheDocument();
    expect(toggle(d)).toBeNull();
    expect(within(d).queryByText('MX$0.00')).toBeNull();
    release.forEach((go) => go());
    await region(d);
    expect(within(d).queryByText(es.admin.drawer.pricesLoading)).toBeNull();
  });

  it('no cargan ⇒ lo dice y deja reintentar; al reintentar aparecen', async () => {
    binderMode = 'fail';
    renderM1('super_admin');
    const d = await searchFolio();
    expect(await within(d).findByText(es.admin.drawer.pricesError, undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(await rowFolio(d)).toBeInTheDocument();
    expect(toggle(d)).toBeNull();
    binderMode = 'ok';
    fireEvent.click(within(d).getByRole('button', { name: es.admin.drawer.pricesRetry }));
    await region(d);
    expect(within(d).queryByText(es.admin.drawer.pricesError)).toBeNull();
  });

  it('con precios viejos ya en memoria, no se enseñan mientras llegan los vigentes', async () => {
    renderM1('super_admin');
    await openFromAlbum();
    fireEvent.click(screen.getByRole('button', { name: es.admin.drawer.close }));
    server.sell = { ...server.sell, overrideCents: 999_900, effectiveCents: 999_900 };
    binderMode = 'pending';
    const d = await searchFolio();
    await within(d).findByText(es.admin.drawer.pricesLoading);
    expect(within(d).queryByDisplayValue('2345')).toBeNull();
    release.forEach((go) => go());
    expect(within(await region(d)).getByDisplayValue('9999')).toBeInTheDocument();
  });

  it('con precios viejos en memoria y la lectura nueva fallida ⇒ aviso, no los viejos', async () => {
    renderM1('super_admin');
    await openFromAlbum();
    fireEvent.click(screen.getByRole('button', { name: es.admin.drawer.close }));
    binderMode = 'fail';
    const d = await searchFolio();
    await within(d).findByText(es.admin.drawer.pricesError, undefined, { timeout: 4000 });
    expect(within(d).queryByDisplayValue('2345')).toBeNull();
    expect(toggle(d)).toBeNull();
  });
});

describe('folio ⇒ «Precios» · criterio 4: sin cambio', () => {
  it('desde el álbum no sale ninguna petición nueva', async () => {
    renderM1('super_admin');
    await screen.findByRole('button', { name: /Base Set/ });
    const d = await openFromAlbum();
    await region(d);
    await within(d).findByText(PIECE.folio);
    await new Promise((res) => setTimeout(res, 100));
    const afterOpen = requests.length;
    expect(binderCalls()).toBe(1);
    // Cifra total de la apertura desde el álbum (índice, set, piezas ×2 y lo que M1 pide al montarse).
    console.info(`[criterio 4] peticiones por el álbum: ${afterOpen} · ${JSON.stringify(requests)}`);
  });

  it.each(['INV-000101', 'INV-000108'])('%s (gradeada o sellado) ⇒ sin «Precios», sin aviso y sin leer el set', async (folio) => {
    renderM1('super_admin');
    fireEvent.change(screen.getByLabelText(es.admin.inventory.folioSearch.label), { target: { value: folio } });
    fireEvent.click(screen.getByRole('button', { name: es.admin.inventory.folioSearch.cta }));
    const d = await screen.findByRole('dialog');
    await within(d).findByText(folio);
    expect(toggle(d)).toBeNull();
    expect(within(d).queryByText(es.admin.drawer.pricesLoading)).toBeNull();
    expect(requests.filter((r) => /master-sets\//.test(r))).toHaveLength(0);
  });
});
