import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTranslator } from 'next-intl';
import { renderToString } from 'react-dom/server';
import es from '../../../../../messages/es.json';
import en from '../../../../../messages/en.json';
import { accCard } from '@/test/accessories.testkit';

/*
 * §SSR-CATALOGO · SSRC-3/5/6/7 sobre lo que produce el servidor en /accesorios: `generateMetadata` (canonical/noindex), el
 * `ItemList` sin Offer, el 307 fuera de rango y el cascarón sin «Pronto tendremos accesorios aquí» cuando el backend cae.
 */
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  cache: <F,>(fn: F) => fn,
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next-intl/server', () => ({
  getTranslations: async ({ locale, namespace }: { locale: string; namespace?: string }) =>
    createTranslator({ locale, messages: locale === 'en' ? en : es, namespace } as never),
}));
const ssr = vi.hoisted(() => ({ value: null as unknown, calls: [] as unknown[] }));
vi.mock('@/lib/catalog-ssr', () => ({
  loadAccessoriesPageForSSR: async (f: unknown) => {
    ssr.calls.push(f);
    return ssr.value;
  },
}));
vi.mock('@/components/i18n/RouteMessages', () => ({ RouteMessages: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/i18n/navigation', () => ({
  redirect: ({ href, locale }: { href: string; locale: string }) => {
    throw new Error(`REDIRECT ${locale} ${href}`);
  },
}));
vi.mock('./AccessoriesShopView', () => ({ AccessoriesShopView: () => null }));
vi.mock('@/components/seo/JsonLd', () => ({
  JsonLd: ({ data }: { data: unknown }) => <script data-ld={JSON.stringify(data)} />,
}));

import AccessoriesPage, { generateMetadata } from './page';

const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://tcghunt.mx').replace(/\/+$/, '');
const ITEMS = [accCard({ id: 'acc-1', name: 'Penny sleeves x100' }), accCard({ id: 'acc-2', name: 'Toploader 35pt' }), accCard({ id: 'acc-3', name: 'Carpeta 9 bolsillos' })];
const list = (n: number, total = n) => ({ data: { items: ITEMS.slice(0, n), page: 1, pageSize: 24, total }, ageMs: 0 });
const meta = (q: Record<string, string>, locale: 'es' | 'en' = 'es') =>
  generateMetadata({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(q) });
const render = (q: Record<string, string> = {}) =>
  AccessoriesPage({ params: Promise.resolve({ locale: 'es' }), searchParams: Promise.resolve(q) });

beforeEach(() => {
  ssr.value = list(3);
  ssr.calls = [];
});

describe('§SSR-CATALOGO · /accesorios generateMetadata (B2.4)', () => {
  it('/accesorios: canonical propio, indexable, con es/en', async () => {
    const m = await meta({});
    expect(m.alternates?.canonical).toBe(`${SITE}/es/accesorios`);
    expect(m.robots).toBeUndefined();
    expect((m.alternates?.languages as Record<string, string>).en).toBe(`${SITE}/en/accesorios`);
  });
  it('?page=2 sin filtros: canonical propio y título con « — página 2»', async () => {
    const p = await meta({ page: '2' });
    expect(p.alternates?.canonical).toBe(`${SITE}/es/accesorios?page=2`);
    expect(p.robots).toBeUndefined();
    expect(String(p.title)).toMatch(/— página 2$/);
    expect(String((await meta({ page: '2' }, 'en')).title)).toMatch(/— page 2$/);
  });
  it.each<Record<string, string>>([{ q: 'sleeves' }, { category: 'playmats' }, { category: 'playmats', page: '2' }])('%o ⇒ noindex,follow y canonical a /accesorios', async (q) => {
    const m = await meta(q);
    expect(m.robots).toEqual({ index: false, follow: true });
    expect(m.alternates?.canonical).toBe(`${SITE}/es/accesorios`);
  });
  it('vacío legítimo ⇒ noindex; backend caído (null) NO se toma por vacío', async () => {
    ssr.value = list(0);
    expect((await meta({})).robots).toEqual({ index: false, follow: true });
    ssr.value = null;
    expect((await meta({})).robots).toBeUndefined();
  });
  it('SSRC-6/11 · un valor inválido no se refleja en canonical ni en el HTML y se ignora al leer', async () => {
    const m = await meta({ category: '"><script>', page: 'abc' });
    expect(m.alternates?.canonical).toBe(`${SITE}/es/accesorios`);
    expect(m.robots).toBeUndefined();
    expect(JSON.stringify(m)).not.toContain('<script');
    expect(ssr.calls.at(-1)).toEqual({});
  });
});

describe('§SSR-CATALOGO · /accesorios JSON-LD (SSRC-5) y cascarón (SSRC-7)', () => {
  async function ld(q: Record<string, string> = {}) {
    const html = renderToString((await render(q)) as React.ReactElement);
    return JSON.parse(/data-ld="([^"]*)"/.exec(html)![1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  }
  it('ItemList con N elementos = N tejas, urls absolutas a la ficha, y ninguna Offer/Product', async () => {
    const data = await ld();
    const items = data['@graph'].find((x: { '@type': string }) => x['@type'] === 'ItemList');
    expect(items.itemListElement).toHaveLength(3);
    expect(items.itemListElement[0]).toMatchObject({ '@type': 'ListItem', position: 1, name: 'Penny sleeves x100' });
    expect(items.itemListElement[0].url).toBe(`${SITE}/es/accesorios/acc-1`);
    const s = JSON.stringify(data);
    expect(s).not.toContain('"Offer"');
    expect(s).not.toContain('"Product"');
    expect(s).not.toContain('price');
    expect(data['@graph'].some((x: { '@type': string }) => x['@type'] === 'BreadcrumbList')).toBe(true);
  });
  it('la posición continúa entre páginas (24 por página)', async () => {
    ssr.value = list(3, 60);
    const data = await ld({ page: '2' });
    const items = data['@graph'].find((x: { '@type': string }) => x['@type'] === 'ItemList');
    expect(items.itemListElement[0].position).toBe(25);
  });
  it('backend caído: 200 (resuelve), sin ItemList', async () => {
    ssr.value = null;
    const data = await ld();
    expect(data['@graph'].some((x: { '@type': string }) => x['@type'] === 'ItemList')).toBe(false);
  });
  it('M-1 · backend caído ⇒ la vista recibe initialData=null (nunca [] ni una lista vacía)', async () => {
    ssr.value = null;
    const found: Record<string, unknown>[] = [];
    const walk = (n: unknown) => {
      if (!n || typeof n !== 'object') return;
      const el = n as { props?: { children?: unknown } & Record<string, unknown> };
      if (el.props && 'initialData' in el.props) found.push(el.props);
      const c = el.props?.children;
      (Array.isArray(c) ? c : [c]).forEach(walk);
    };
    walk(await render());
    expect(found).toHaveLength(1);
    expect(found[0].initialData).toBeNull();
    expect(found[0].initialAgeMs).toBeNull();
  });
  it('B2.1 · la página NO envuelve la vista en <Suspense>', async () => {
    const seen: unknown[] = [];
    const walk = (n: unknown) => {
      if (!n || typeof n !== 'object') return;
      const el = n as { type?: unknown; props?: { children?: unknown } };
      seen.push(el.type);
      const c = el.props?.children;
      (Array.isArray(c) ? c : [c]).forEach(walk);
    };
    walk(await render());
    expect(seen).not.toContain(Symbol.for('react.suspense'));
  });
});

describe('§SSR-CATALOGO · /accesorios ?page fuera de rango ⇒ redirect 307 (SSRC-6)', () => {
  it('página vacía con total > 0 ⇒ redirige a la última página válida (24/página)', async () => {
    ssr.value = { data: { items: [], page: 9, pageSize: 24, total: 50 }, ageMs: 0 };
    await expect(render({ page: '9' })).rejects.toThrow('REDIRECT es /accesorios?page=3');
  });
  it('conserva la categoría y, con una sola página válida, va sin parámetro', async () => {
    ssr.value = { data: { items: [], page: 4, pageSize: 24, total: 5 }, ageMs: 0 };
    await expect(render({ page: '4', category: 'binders' })).rejects.toThrow('REDIRECT es /accesorios?category=binders');
    await expect(render({ page: '4' })).rejects.toThrow('REDIRECT es /accesorios');
  });
  it('vacío legítimo (total 0), página válida o backend caído no redirigen', async () => {
    ssr.value = { data: { items: [], page: 1, pageSize: 24, total: 0 }, ageMs: 0 };
    await expect(render({ page: '3' })).resolves.toBeTruthy();
    ssr.value = list(3, 50);
    await expect(render({ page: '2' })).resolves.toBeTruthy();
    ssr.value = null;
    await expect(render({ page: '9' })).resolves.toBeTruthy();
  });
});
