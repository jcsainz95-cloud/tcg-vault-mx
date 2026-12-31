import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToString } from 'react-dom/server';
import { waitFor, fireEvent } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { act } from 'react';
import { SealedShopView } from './SealedShopView';
import * as api from '@/lib/api';
import { mockSealedGroups } from '@/lib/mock/fixtures';
import es from '../../../../../messages/es.json';

vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/sellado',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));
const { urlParams } = vi.hoisted(() => ({ urlParams: { current: new URLSearchParams() } }));
vi.mock('next/navigation', () => ({ useSearchParams: () => urlParams.current }));

const data = { data: mockSealedGroups, page: 1, pageSize: 20, total: mockSealedGroups.length };
const tree = (qc: QueryClient, props: React.ComponentProps<typeof SealedShopView>) => (
  <NextIntlClientProvider locale="es" messages={es as never} timeZone="America/Mexico_City">
    <QueryClientProvider client={qc}>
      <SealedShopView {...props} />
    </QueryClientProvider>
  </NextIntlClientProvider>
);
const newQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

beforeEach(() => {
  vi.restoreAllMocks();
  urlParams.current = new URLSearchParams();
});

describe('§SSR-SELLADO · HTML del servidor (SSR-1/2/3/7)', () => {
  it('SSR-1/2 · con initialData el HTML trae cada producto con nombre, precio, stock, img y enlace a la ficha', () => {
    const html = renderToString(tree(newQc(), { initialData: data, initialAgeMs: 0, initialFilters: {} }));
    for (const g of mockSealedGroups) {
      expect(html).toContain(`href="/sellado/${g.representativeItemId}"`);
      expect(html).toContain(g.productName.replace(/&/g, '&amp;'));
    }
    expect(html.match(/href="\/sellado\/[^"]+"/g)).toHaveLength(mockSealedGroups.length);
    expect(html).toMatch(/\$[\d,]+\.\d\d/);
    expect(html).toContain('en stock');
    expect(html).toContain('<img');
    expect(html).not.toContain('Sin productos');
    expect(html).not.toContain('aspect-[5/7]');
  });
  it('SSR-3 · presentación como enlaces `?sealedSubtype=` y paginación con rel next', () => {
    const big = { ...data, total: 45 };
    const html = renderToString(tree(newQc(), { initialData: big, initialAgeMs: 0, initialFilters: {} }));
    expect(html).toContain('href="/sellado?sealedSubtype=box"');
    expect(html).toMatch(/rel="next"[^>]*>|href="\/sellado\?page=2"/);
    expect(html).toContain('href="/sellado?page=2"');
  });
  it('SSR-7 · sin datos del servidor el HTML trae el cascarón de carga y NUNCA «Sin productos»', () => {
    const html = renderToString(tree(newQc(), { initialData: null, initialAgeMs: null, initialFilters: {} }));
    expect(html).not.toContain('Sin productos');
    expect(html).not.toContain('Aún no hay sellado');
    expect(html).toContain('aspect-square');
  });
  it('vacío legítimo (datos con 0 grupos) ⇒ EmptyState en el HTML', () => {
    const html = renderToString(
      tree(newQc(), { initialData: { data: [], page: 1, pageSize: 20, total: 0 }, initialAgeMs: 0, initialFilters: { sealedSubtype: 'box' } }),
    );
    expect(html).toContain('Sin productos');
  });
});

describe('§SSR-SELLADO · hidratación (SSR-4)', () => {
  it('hidrata sin avisos, sin duplicar tejas y sin pedir de nuevo si el dato es fresco; cambiar filtro actualiza la URL sin recargar', async () => {
    const spy = vi.spyOn(api, 'getSealedGroups').mockResolvedValue(data);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const qc = newQc();
    const props = { initialData: data, initialAgeMs: 1000, initialFilters: {} };
    const html = renderToString(tree(qc, props));
    const el = document.createElement('div');
    document.body.appendChild(el);
    el.innerHTML = html;
    const before = el.querySelectorAll('a[href^="/sellado/"]').length;
    await act(async () => {
      hydrateRoot(el, tree(newQc(), props));
    });
    expect(el.querySelectorAll('a[href^="/sellado/"]').length).toBe(before);
    expect(before).toBe(mockSealedGroups.length);
    expect(errors.mock.calls.filter((c) => /hydrat|did not match/i.test(String(c[0])))).toHaveLength(0);
    expect(spy).not.toHaveBeenCalled();

    const replaceState = vi.spyOn(window.history, 'replaceState');
    await act(async () => {
      fireEvent.change(el.querySelectorAll('select')[1], { target: { value: 'etb' } });
    });
    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ sealedSubtype: 'etb' })));
    expect(replaceState).toHaveBeenCalled();
    expect(window.location.search).toContain('sealedSubtype=etb');
    el.remove();
  });
});

describe('§SSR-SELLADO · la teja no inventa precio ni stock, y la edad del dato cuenta', () => {
  const one = (over: Partial<(typeof mockSealedGroups)[number]>) => ({ ...data, total: 1, data: [{ ...mockSealedGroups[0]!, ...over }] });
  const render = (d: ReturnType<typeof one>) => renderToString(tree(newQc(), { initialData: d, initialAgeMs: 0, initialFilters: {} }));

  it('el precio de la teja es EXACTAMENTE `fromPriceCents` del servidor (sin dividir ni multiplicar)', () => {
    const html = render(one({ fromPriceCents: 320000 }));
    expect(html).toContain('$3,200.00');
    expect(html).not.toContain('2,758');
    expect(render(one({ fromPriceCents: 116000 }))).toContain('$1,160.00');
  });

  it('el distintivo de stock sale del conteo real: N en stock, Último (1), Agotado (0)', () => {
    expect(render(one({ availableCount: 4 }))).toContain('4 en stock');
    const last = render(one({ availableCount: 1 }));
    expect(last).toContain('Último');
    expect(last).not.toContain('en stock');
    const none = render(one({ availableCount: 0 }));
    expect(none).toContain('Agotado');
    expect(none).not.toContain('en stock');
  });

  it('un dato del servidor viejo (> 30 s) se vuelve a pedir al montar; uno fresco no', async () => {
    const spy = vi.spyOn(api, 'getSealedGroups').mockResolvedValue(data);
    const mount = async (initialAgeMs: number) => {
      const el = document.createElement('div');
      document.body.appendChild(el);
      el.innerHTML = renderToString(tree(newQc(), { initialData: data, initialAgeMs, initialFilters: {} }));
      await act(async () => {
        hydrateRoot(el, tree(newQc(), { initialData: data, initialAgeMs, initialFilters: {} }));
      });
      return el;
    };
    const fresh = await mount(1000);
    expect(spy).not.toHaveBeenCalled();
    const stale = await mount(120_000);
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    fresh.remove();
    stale.remove();
  });
});
