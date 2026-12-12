import { cache } from 'react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import type { AppLocale } from '@/i18n/routing';
import { JsonLd } from '@/components/seo/JsonLd';
import { NONCE_HEADER } from '@/security/csp';
import { breadcrumbJsonLd, routeMetadata, siteAbsoluteUrl } from '@/lib/seo';
import { loadAccessoriesPageForSSR } from '@/lib/catalog-ssr';
import { ACCESSORIES_PAGE_SIZE, accessoriesHref, parseAccessoriesSearchParams, type AccessoryFilters } from '@/lib/accessories-url';
import { redirect } from '@/i18n/navigation';
import { RouteMessages } from '@/components/i18n/RouteMessages';
import { AccessoriesShopView } from './AccessoriesShopView';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Query normalizada por el parser (solo claves válidas): es la clave de caché y solo repite lo que el parser aceptó. */
function normalizedQuery(filters: AccessoryFilters): string {
  return accessoriesHref(filters).split('?')[1] ?? '';
}

/**
 * §SSR-CATALOGO — la lectura del servidor UNA vez por render (`generateMetadata` decide `noindex` con ella y la página la
 * pinta). `cache()` compara por identidad: la clave es la query normalizada (string).
 */
const loadForRequest = cache((query: string) => loadAccessoriesPageForSSR(parseAccessoriesSearchParams(new URLSearchParams(query))));

/**
 * C4 (BRIEF_MKT Ola 2) título/descripción propios + §SSR-CATALOGO B2.4: canonical propio solo en `/accesorios` y en
 * `?page=N` sin filtros; `q`, `category` y el resultado vacío ⇒ `robots: noindex,follow` y canonical a `/accesorios`
 * (`?category=` no tiene página propia indexable hoy ⇒ noindex).
 */
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams?: SearchParams;
}): Promise<Metadata> {
  const { locale } = await params;
  const filters = parseAccessoriesSearchParams((await searchParams) ?? {});
  const noindexByFilter = !!(filters.q || filters.category);
  const [t, tc, ta, read] = await Promise.all([
    getTranslations({ locale, namespace: 'seo.pages.accessories' }),
    getTranslations({ locale, namespace: 'common' }),
    getTranslations({ locale, namespace: 'accessories' }),
    noindexByFilter ? Promise.resolve(null) : loadForRequest(normalizedQuery(filters)),
  ]);
  // Vacío legítimo (la lectura respondió y no hay piezas) ⇒ noindex. Backend caído (`null`) no se interpreta como vacío.
  const empty = !!read && read.data.items.length === 0;
  const noindex = noindexByFilter || empty;
  const page = filters.page ?? 1;
  const meta = routeMetadata({
    locale,
    path: noindex ? '/accesorios' : accessoriesHref({ page: filters.page }),
    title: `${tc('appName')} — ${t('title')}${page >= 2 && !noindex ? ta('pageSuffix', { page }) : ''}`,
    description: t('description'),
  });
  return noindex ? { ...meta, robots: { index: false, follow: true } } : meta;
}

export default async function AccessoriesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: AppLocale }>;
  searchParams?: SearchParams;
}) {
  const { locale } = await params;
  const filters = parseAccessoriesSearchParams((await searchParams) ?? {});
  const [t, nonce, read] = await Promise.all([
    getTranslations({ locale }),
    headers().then((h) => h.get(NONCE_HEADER) ?? undefined),
    loadForRequest(normalizedQuery(filters)),
  ]);

  const pageSize = read?.data.pageSize || ACCESSORIES_PAGE_SIZE;
  // `?page` fuera de rango (hay productos pero esta página está vacía) ⇒ 307 (temporal, nunca 308) a la última válida.
  if (read && (filters.page ?? 1) > 1 && read.data.items.length === 0 && read.data.total > 0) {
    const last = Math.max(1, Math.ceil(read.data.total / pageSize));
    redirect({ href: accessoriesHref({ ...filters, page: last > 1 ? last : undefined }), locale });
  }
  const offset = ((filters.page ?? 1) - 1) * pageSize;
  // ItemList + migas, SIN Product/Offer: el precio y la disponibilidad los publica solo la ficha.
  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@graph': [
      breadcrumbJsonLd([
        { name: t('common.appName'), url: siteAbsoluteUrl(`/${locale}`) },
        { name: t('accessories.title'), url: siteAbsoluteUrl(`/${locale}/accesorios`) },
      ]),
      ...(read && read.data.items.length > 0
        ? [
            {
              '@type': 'ItemList',
              itemListElement: read.data.items.map((a, i) => ({
                '@type': 'ListItem',
                position: offset + i + 1,
                url: siteAbsoluteUrl(`/${locale}/accesorios/${a.id}`),
                name: a.name,
              })),
            },
          ]
        : []),
    ],
  };

  // SIN `<Suspense>` (§SSRC-B2.1, medido en §SSR-SELLADO): la página es dinámica (lee `searchParams`), así que
  // `useSearchParams` de StoreTabs/la vista no necesita frontera; y una frontera con más de ~12,8 KB de HTML la OUTLINEA
  // React Fizz (`<div hidden>`): sin JS el visitante veía la página en blanco aunque el HTML trajera los productos.
  // §DYN.6.7 (c1): el ámbito `storefront` de esta página (`RouteMessages`; la raíz manda solo `SHELL`).
  return (
    <RouteMessages scope="storefront">
      <>
        <JsonLd data={jsonLd} nonce={nonce} />
        <AccessoriesShopView initialData={read?.data ?? null} initialAgeMs={read?.ageMs ?? null} initialFilters={filters} />
      </>
    </RouteMessages>
  );
}
