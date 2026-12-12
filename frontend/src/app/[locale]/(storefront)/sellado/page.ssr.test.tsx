import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTranslator } from 'next-intl';
import { renderToString } from 'react-dom/server';
import es from '../../../../../messages/es.json';
import en from '../../../../../messages/en.json';
import { mockSealedGroups } from '@/lib/mock/fixtures';

/*
 * §SSR-SELLADO · SSR-1/2/3/6/7 sobre el HTML que produce el servidor (sin JS): `generateMetadata` (canonical/noindex), el
 * `ItemList` sin Offer y el cascarón sin «Sin productos» cuando el backend no responde.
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
vi.mock('@/lib/catalog-ssr', () => ({ loadSealedPageForSSR: async () => ssr.value }));
vi.mock('@/components/i18n/RouteMessages', () => ({ RouteMessages: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/i18n/navigation', () => ({
  redirect: ({ href, locale }: { href: string; locale: string }) => {
    throw new Error(`REDIRECT ${locale} ${href}`);
  },
}));
vi.mock('./SealedShopView', () => ({ SealedShopView: () => null }));
vi.mock('@/components/seo/JsonLd', () => ({
  JsonLd: ({ data }: { data: unknown }) => <script data-ld={JSON.stringify(data)} />,
}));

import SealedShopPage, { generateMetadata } from './page';

const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://tcghunt.mx').replace(/\/+$/, '');
const list = (n: number, total = n) => ({
  data: { data: mockSealedGroups.slice(0, n), page: 1, pageSize: 20, total },
  ageMs: 0,
});
const meta = (q: Record<string, string>, locale: 'es' | 'en' = 'es') =>
  generateMetadata({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(q) });

beforeEach(() => {
  ssr.value = list(3);
});

describe('§SSR-SELLADO · generateMetadata (§6)', () => {
  it('/sellado: canonical propio, indexable, con es/en', async () => {
    const m = await meta({});
    expect(m.alternates?.canonical).toBe(`${SITE}/es/sellado`);
    expect(m.robots).toBeUndefined();
    expect((m.alternates?.languages as Record<string, string>).en).toBe(`${SITE}/en/sellado`);
  });
  it('?page=2 y ?sealedSubtype=box: canonical propio con su parámetro; título con « — página N»', async () => {
    const p = await meta({ page: '2' });
    expect(p.alternates?.canonical).toBe(`${SITE}/es/sellado?page=2`);
    expect(String(p.title)).toMatch(/— página 2$/);
    const s = await meta({ sealedSubtype: 'box' });
    expect(s.alternates?.canonical).toBe(`${SITE}/es/sellado?sealedSubtype=box`);
    expect(s.robots).toBeUndefined();
  });
  it.each<Record<string, string>>([{ setId: 'sv08' }, { condition: 'mint' }, { sort: 'price_asc' }])('%o ⇒ noindex y canonical a /sellado', async (q) => {
    const m = await meta(q);
    expect(m.robots).toEqual({ index: false, follow: true });
    expect(m.alternates?.canonical).toBe(`${SITE}/es/sellado`);
  });
  it('resultado vacío legítimo ⇒ noindex; backend caído (null) NO se toma por vacío', async () => {
    ssr.value = list(0);
    expect((await meta({ page: '9' })).robots).toEqual({ index: false, follow: true });
    ssr.value = null;
    expect((await meta({ page: '9' })).robots).toBeUndefined();
  });
  it('SSR-10 · un valor inválido no se refleja en canonical ni en el HTML', async () => {
    const m = await meta({ sealedSubtype: '"><script>', page: 'x' });
    expect(m.alternates?.canonical).toBe(`${SITE}/es/sellado`);
    expect(JSON.stringify(m)).not.toContain('<script');
  });
});

describe('§SSR-SELLADO · JSON-LD (SSR-6)', () => {
  async function ld(q: Record<string, string> = {}) {
    const el = await SealedShopPage({ params: Promise.resolve({ locale: 'es' }), searchParams: Promise.resolve(q) });
    const html = renderToString(el as React.ReactElement);
    return JSON.parse(/data-ld="([^"]*)"/.exec(html)![1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  }
  it('ItemList con N elementos = N tejas, urls absolutas a la ficha, y ninguna Offer/Product', async () => {
    const data = await ld();
    const items = data['@graph'].find((x: { '@type': string }) => x['@type'] === 'ItemList');
    expect(items.itemListElement).toHaveLength(3);
    expect(items.itemListElement[0]).toMatchObject({ '@type': 'ListItem', position: 1 });
    expect(items.itemListElement[0].url).toBe(`${SITE}/es/sellado/${mockSealedGroups[0].representativeItemId}`);
    const s = JSON.stringify(data);
    expect(s).not.toContain('"Offer"');
    expect(s).not.toContain('"Product"');
    expect(data['@graph'].some((x: { '@type': string }) => x['@type'] === 'BreadcrumbList')).toBe(true);
  });
  it('la posición continúa entre páginas', async () => {
    const data = await ld({ page: '2' });
    const items = data['@graph'].find((x: { '@type': string }) => x['@type'] === 'ItemList');
    expect(items.itemListElement[0].position).toBe(21);
  });
  it('SSR-7 · backend caído: 200, sin ItemList y sin «Sin productos»', async () => {
    ssr.value = null;
    const data = await ld();
    expect(data['@graph'].some((x: { '@type': string }) => x['@type'] === 'ItemList')).toBe(false);
  });
});

describe('§SSR-SELLADO · ?page fuera de rango', () => {
  const render = (q: Record<string, string>) =>
    SealedShopPage({ params: Promise.resolve({ locale: 'es' }), searchParams: Promise.resolve(q) });
  it('página vacía con total > 0 ⇒ redirige a la última página válida (nunca «N productos» + vacío)', async () => {
    ssr.value = { data: { data: [], page: 9, pageSize: 20, total: 45 }, ageMs: 0 };
    await expect(render({ page: '9' })).rejects.toThrow('REDIRECT es /sellado?page=3');
  });
  it('con una sola página válida redirige a /sellado sin parámetro', async () => {
    ssr.value = { data: { data: [], page: 4, pageSize: 20, total: 5 }, ageMs: 0 };
    await expect(render({ page: '4' })).rejects.toThrow('REDIRECT es /sellado');
  });
  it('vacío legítimo (total 0) o página válida no redirigen', async () => {
    ssr.value = { data: { data: [], page: 1, pageSize: 20, total: 0 }, ageMs: 0 };
    await expect(render({ page: '3' })).resolves.toBeTruthy();
    ssr.value = list(3, 45);
    await expect(render({ page: '2' })).resolves.toBeTruthy();
  });
});
