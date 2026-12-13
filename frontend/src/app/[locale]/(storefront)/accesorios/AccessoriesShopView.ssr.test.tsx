import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToString } from 'react-dom/server';
import { waitFor, fireEvent, render } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { act } from 'react';
import * as api from '@/lib/api';
import { accCard } from '@/test/accessories.testkit';
import es from '../../../../../messages/es.json';

/*
 * §SSR-CATALOGO · SSRC-1/3/4/7 sobre el HTML de la vista de accesorios con `initialData` (lo que ve quien no ejecuta JS) y
 * su hidratación. Mutantes que lo ponen rojo: precio calculado/multiplicado, «Agregar»/AGOTADO invertido, paginador sin
 * `hrefFor`, categorías sin `href`, `initialData` sin pasar a `useQuery`, «Sin productos» con el backend caído.
 */
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/accesorios',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));
const { urlParams } = vi.hoisted(() => ({ urlParams: { current: new URLSearchParams() } }));
vi.mock('next/navigation', () => ({ useSearchParams: () => urlParams.current }));
vi.mock('@/lib/session', async (orig) => ({
  ...(await orig<typeof import('@/lib/session')>()),
  useSession: () => ({ user: null, isAuthenticated: false, ready: true }),
}));

import { AccessoriesShopView } from './AccessoriesShopView';

const ITEMS = [
  accCard({ id: 'acc-1', name: 'Penny sleeves x100', priceCents: 8900 }),
  accCard({ id: 'acc-2', name: 'Playmat Dragapult', category: 'playmats', priceCents: 45000, soldOut: true }),
  accCard({ id: 'acc-3', name: 'Toploader 35pt', category: 'toploaders', priceCents: 12345 }),
];
const data = { items: ITEMS, page: 1, pageSize: 24, total: ITEMS.length };
const tree = (qc: QueryClient, props: React.ComponentProps<typeof AccessoriesShopView>) => (
  <NextIntlClientProvider locale="es" messages={es as never} timeZone="America/Mexico_City">
    <QueryClientProvider client={qc}>
      <AccessoriesShopView {...props} />
    </QueryClientProvider>
  </NextIntlClientProvider>
);
const newQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const ssr = (props: React.ComponentProps<typeof AccessoriesShopView>) => renderToString(tree(newQc(), props));

beforeEach(() => {
  vi.restoreAllMocks();
  urlParams.current = new URLSearchParams();
  window.history.replaceState(null, '', '/es/accesorios');
});

describe('§SSR-CATALOGO · HTML del servidor de /accesorios (SSRC-1)', () => {
  it('cada producto trae nombre, precio EXACTO del servidor, <img> y enlace a su ficha; el agotado dice AGOTADO y no ofrece «Agregar»', () => {
    const html = ssr({ initialData: data, initialAgeMs: 0, initialFilters: {} });
    for (const a of ITEMS) {
      expect(html).toContain(`href="/accesorios/${a.id}"`);
      expect(html).toContain(a.name);
    }
    expect(html.match(/href="\/accesorios\/acc-[^"]+"/g)).toEqual(['href="/accesorios/acc-1"', 'href="/accesorios/acc-2"', 'href="/accesorios/acc-3"']);
    expect(html).toContain('$89.00');
    expect(html).toContain('$450.00');
    expect(html).toContain('$123.45');
    expect(html).not.toMatch(/\$(1,?423|0\.89|8,900)/);
    expect(html).toContain('<img');
    expect(html).toContain('AGOTADO');
    expect(html.match(/Agregar [^"]*al carrito/g)).toHaveLength(2);
    expect(html).not.toContain('Agregar Playmat Dragapult al carrito');
    expect(html).not.toContain('Pronto tendremos accesorios aquí');
  });
  it('SSRC-3 · categorías como <a href="?category=…"> y paginación con rel next y enlace ?page=2', () => {
    const html = ssr({ initialData: { ...data, total: 60 }, initialAgeMs: 0, initialFilters: {} });
    expect(html).toContain('href="/accesorios?category=playmats"');
    expect(html).toContain('href="/accesorios?category=sleeves"');
    expect(html).toContain('href="/accesorios?page=2"');
    expect(html).toMatch(/<a[^>]*rel="next"/);
    expect(html).not.toMatch(/rel="prev"/);
  });
  it('en la página 2 hay rel prev y next conservando la categoría', () => {
    urlParams.current = new URLSearchParams('category=toploaders&page=2');
    const html = ssr({ initialData: { ...data, page: 2, total: 100 }, initialAgeMs: 0, initialFilters: { category: 'toploaders', page: 2 } });
    expect(html).toContain('href="/accesorios?category=toploaders"');
    expect(html).toContain('href="/accesorios?category=toploaders&amp;page=3"');
    expect(html).toMatch(/rel="prev"/);
    expect(html).toMatch(/rel="next"/);
  });
  it('un valor inválido en la URL no se refleja en el HTML', () => {
    urlParams.current = new URLSearchParams('category=%22%3E%3Cscript%3E&page=zq9x');
    const html = ssr({ initialData: data, initialAgeMs: 0, initialFilters: {} });
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('zq9x');
    expect(html).not.toContain('aria-current="true">Playmats');
  });
  it('SSRC-7 · sin datos del servidor: cascarón de carga y NUNCA «Pronto tendremos…» ni «No hay …»', () => {
    const html = ssr({ initialData: null, initialAgeMs: null, initialFilters: {} });
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain('Pronto tendremos accesorios aquí');
    expect(html).not.toContain('por ahora');
  });
  it('vacío legítimo (respuesta real con 0) ⇒ estado vacío en el HTML', () => {
    const html = ssr({ initialData: { items: [], page: 1, pageSize: 24, total: 0 }, initialAgeMs: 0, initialFilters: {} });
    expect(html).toContain('Pronto tendremos accesorios aquí');
  });
});

describe('§SSR-CATALOGO · hidratación de /accesorios (SSRC-4)', () => {
  it('hidrata sin avisos, sin duplicar tejas y sin pedir de nuevo si el dato es fresco; la categoría actualiza la URL sin recargar', async () => {
    const spy = vi.spyOn(api, 'getAccessories').mockResolvedValue(data);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const props = { initialData: data, initialAgeMs: 1000, initialFilters: {} };
    const el = document.createElement('div');
    document.body.appendChild(el);
    el.innerHTML = renderToString(tree(newQc(), props));
    const before = el.querySelectorAll('[data-testid^="accessory-tile-"]').length;
    await act(async () => {
      hydrateRoot(el, tree(newQc(), props));
    });
    expect(before).toBe(ITEMS.length);
    expect(el.querySelectorAll('[data-testid^="accessory-tile-"]').length).toBe(before);
    expect(errors.mock.calls.filter((c) => /hydrat|did not match/i.test(String(c[0])))).toHaveLength(0);
    expect(spy).not.toHaveBeenCalled();

    const push = vi.spyOn(window.history, 'pushState');
    await act(async () => {
      fireEvent.click(el.querySelector('a[href="/accesorios?category=playmats"]')!);
    });
    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ category: 'playmats', page: 1 })));
    expect(push).toHaveBeenCalled();
    expect(window.location.search).toBe('?category=playmats');
    el.remove();
  });
  it('un dato del servidor viejo (> 30 s) se vuelve a pedir al montar; uno fresco no', async () => {
    const spy = vi.spyOn(api, 'getAccessories').mockResolvedValue(data);
    const mount = async (initialAgeMs: number | null) => {
      const el = document.createElement('div');
      document.body.appendChild(el);
      const props = { initialData: data, initialAgeMs, initialFilters: {} };
      el.innerHTML = renderToString(tree(newQc(), props));
      await act(async () => {
        hydrateRoot(el, tree(newQc(), props));
      });
      return el;
    };
    const fresh = await mount(1000);
    expect(spy).not.toHaveBeenCalled();
    const stale = await mount(120_000);
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const unknown = await mount(null);
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    [fresh, stale, unknown].forEach((e) => e.remove());
  });
  it('con otros filtros que los del servidor consulta como hoy (initialData solo vale para SU clave)', async () => {
    const spy = vi.spyOn(api, 'getAccessories').mockResolvedValue({ ...data, items: [ITEMS[1]!], total: 1 });
    urlParams.current = new URLSearchParams('category=playmats');
    render(tree(newQc(), { initialData: data, initialAgeMs: 0 }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ category: 'playmats' })));
  });
});
