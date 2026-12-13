import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTranslator } from 'next-intl';
import { renderToString } from 'react-dom/server';
import es from '../../../../../messages/es.json';
import en from '../../../../../messages/en.json';

/*
 * §SSR-CATALOGO · SSRC-2/5/6/7 sobre la página de /catalog: sin <Suspense> alrededor de la vista, `ItemList` sin Offer con
 * `position` continuo, 307 fuera de rango y la página viva cuando el backend no responde.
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
const ssr = vi.hoisted(() => ({ value: null as unknown }));
vi.mock('@/lib/catalog-ssr', () => ({ loadCatalogPageForSSR: async () => ssr.value }));
vi.mock('@/components/i18n/RouteMessages', () => ({ RouteMessages: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/i18n/navigation', () => ({
  redirect: ({ href, locale }: { href: string; locale: string }) => {
    throw new Error(`REDIRECT ${locale} ${href}`);
  },
}));
vi.mock('./CatalogView', () => ({ CatalogView: () => null }));
vi.mock('@/components/seo/JsonLd', () => ({
  JsonLd: ({ data }: { data: unknown }) => <script data-ld={JSON.stringify(data)} />,
}));

import CatalogPage from './page';

const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://tcghunt.mx').replace(/\/+$/, '');
const g = (id: string, name: string, versionOptionKey = 'en', language = 'en') => ({
  card: { id, name },
  versionOptionKey,
  version: { language },
});
const GROUPS = [g('c1', 'Charizard ex'), g('c2', 'Pikachu', 'es-liga', 'es'), g('c3', 'Mew')];
const list = (n: number, total = n, pageSize = 20) => ({ data: { data: GROUPS.slice(0, n), page: 1, pageSize, total }, ageMs: 0 });
const render = (q: Record<string, string> = {}) =>
  CatalogPage({ params: Promise.resolve({ locale: 'es' }), searchParams: Promise.resolve(q) });
async function ld(q: Record<string, string> = {}) {
  const html = renderToString((await render(q)) as React.ReactElement);
  return JSON.parse(/data-ld="([^"]*)"/.exec(html)![1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
}

beforeEach(() => {
  ssr.value = list(3);
});

describe('§SSR-CATALOGO · /catalog sin Suspense (B2.1)', () => {
  it('la página NO envuelve la vista en <Suspense>', async () => {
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

describe('§SSR-CATALOGO · /catalog JSON-LD (SSRC-5)', () => {
  it('ItemList con N elementos = N tejas, url absoluta a la ficha (con ?version si no es la por defecto) y sin Offer/Product', async () => {
    const data = await ld();
    const items = data['@graph'].find((x: { '@type': string }) => x['@type'] === 'ItemList');
    expect(items.itemListElement).toHaveLength(3);
    expect(items.itemListElement[0]).toMatchObject({ position: 1, name: 'Charizard ex', url: `${SITE}/es/catalog/c1` });
    expect(items.itemListElement[1].url).toBe(`${SITE}/es/catalog/c2?version=es-liga`);
    const s = JSON.stringify(data);
    expect(s).not.toContain('"Offer"');
    expect(s).not.toContain('"Product"');
    expect(s).not.toContain('price');
    expect(data['@graph'].some((x: { '@type': string }) => x['@type'] === 'BreadcrumbList')).toBe(true);
  });
  it('M-2 · una carta con teja raw y gradeada (misma URL) aparece una sola vez y `position` sigue consecutiva', async () => {
    ssr.value = { data: { data: [g('c1', 'Charizard ex'), g('c1', 'Charizard ex'), g('c3', 'Mew')], page: 1, pageSize: 20, total: 3 }, ageMs: 0 };
    const items = (await ld())['@graph'].find((x: { '@type': string }) => x['@type'] === 'ItemList');
    expect(items.itemListElement.map((i: { url: string }) => i.url)).toEqual([`${SITE}/es/catalog/c1`, `${SITE}/es/catalog/c3`]);
    expect(items.itemListElement.map((i: { position: number }) => i.position)).toEqual([1, 2]);
  });
  it('la posición continúa entre páginas', async () => {
    ssr.value = list(3, 100);
    const items = (await ld({ page: '3' }))['@graph'].find((x: { '@type': string }) => x['@type'] === 'ItemList');
    expect(items.itemListElement[0].position).toBe(41);
  });
  it('backend caído: la página sigue viva (resuelve) y sin ItemList', async () => {
    ssr.value = null;
    expect((await ld())['@graph'].some((x: { '@type': string }) => x['@type'] === 'ItemList')).toBe(false);
  });
});

describe('§SSR-CATALOGO · /catalog ?page fuera de rango ⇒ redirect 307 (SSRC-6)', () => {
  it('página vacía con total > 0 ⇒ redirige a la última página válida conservando filtros', async () => {
    ssr.value = { data: { data: [], page: 9, pageSize: 20, total: 45 }, ageMs: 0 };
    await expect(render({ page: '9' })).rejects.toThrow('REDIRECT es /catalog?page=3');
    await expect(render({ page: '9', rarity: 'Rare' })).rejects.toThrow(/REDIRECT es \/catalog\?.*page=3/);
  });
  it('con una sola página válida redirige a /catalog sin parámetro', async () => {
    ssr.value = { data: { data: [], page: 4, pageSize: 20, total: 5 }, ageMs: 0 };
    await expect(render({ page: '4' })).rejects.toThrow('REDIRECT es /catalog');
  });
  it('vacío legítimo (total 0), página válida o backend caído no redirigen', async () => {
    ssr.value = { data: { data: [], page: 1, pageSize: 20, total: 0 }, ageMs: 0 };
    await expect(render({ page: '3' })).resolves.toBeTruthy();
    ssr.value = list(3, 45);
    await expect(render({ page: '2' })).resolves.toBeTruthy();
    ssr.value = null;
    await expect(render({ page: '9' })).resolves.toBeTruthy();
  });
});
