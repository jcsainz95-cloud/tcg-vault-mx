import { cache } from 'react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import type { AppLocale } from '@/i18n/routing';
import { JsonLd } from '@/components/seo/JsonLd';
import { NONCE_HEADER } from '@/security/csp';
import { breadcrumbJsonLd, routeMetadata, siteAbsoluteUrl } from '@/lib/seo';
import { loadSealedPageForSSR } from '@/lib/catalog-ssr';
import { parseSealedSearchParams, sealedHref } from '@/lib/sealed-url';
import { SealedShopView } from './SealedShopView';
import { redirect } from '@/i18n/navigation';
import { RouteMessages } from '@/components/i18n/RouteMessages';
import type { SealedFilters } from '@/lib/api';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** pageSize del contrato (§2): respaldo de la posición del `ItemList` si la respuesta no lo trae. */
const FALLBACK_PAGE_SIZE = 20;

/**
 * §SSR-SELLADO — la lectura del servidor UNA vez por render (`generateMetadata` decide `noindex` con ella y la página la
 * pinta). `cache()` compara por identidad: la clave es la query normalizada (string).
 */
const loadForRequest = cache((query: string) => loadSealedPageForSSR(parseSealedSearchParams(new URLSearchParams(query))));

/** Query normalizada por el parser (solo claves válidas): es la clave de caché y nunca repite texto del visitante. */
function normalizedQuery(filters: SealedFilters): string {
  return sealedHref(filters).split('?')[1] ?? '';
}

/**
 * C4 (BRIEF_MKT Ola 2) título/descripción propios + §SSR-SELLADO §6: `/sellado`, `?page=N` y `?sealedSubtype=` llevan
 * canonical propio; `setId`, `condition`, `sort` y el resultado vacío ⇒ `noindex, follow` y canonical a `/sellado`.
 */
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams?: SearchParams;
}): Promise<Metadata> {
  const { locale } = await params;
  const filters = parseSealedSearchParams((await searchParams) ?? {});
  const page = filters.page ?? 1;
  const noindexByFilter = !!(filters.setId || filters.condition || filters.sort);
  // La lectura es la MISMA que hará la página (`cache()`): sin coste extra. Sirve para saber si el resultado está vacío.
  const needsRead = !noindexByFilter;
  const [t, tc, ts, read] = await Promise.all([
    getTranslations({ locale, namespace: 'seo.pages.sealed' }),
    getTranslations({ locale, namespace: 'common' }),
    getTranslations({ locale, namespace: 'sealed' }),
    needsRead ? loadForRequest(normalizedQuery(filters)) : Promise.resolve(null),
  ]);
  // Vacío legítimo (la lectura respondió y no hay grupos) ⇒ noindex. Backend caído (`null`) no se interpreta como vacío.
  const empty = !!read && read.data.data.length === 0;
  const noindex = noindexByFilter || empty;
  const own = noindex ? {} : { sealedSubtype: filters.sealedSubtype, page: filters.page };
  const path = sealedHref(own);
  const meta = routeMetadata({
    locale,
    path,
    title: `${tc('appName')} — ${t('title')}${page >= 2 && !noindex ? ts('pageSuffix', { page }) : ''}`,
    description: t('description'),
  });
  return noindex ? { ...meta, alternates: routeMetadata({ locale, path: '/sellado', title: '', description: '' }).alternates, robots: { index: false, follow: true } } : meta;
}

export default async function SealedShopPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: AppLocale }>;
  searchParams?: SearchParams;
}) {
  const { locale } = await params;
  const filters = parseSealedSearchParams((await searchParams) ?? {});
  const [t, nonce, read] = await Promise.all([
    getTranslations({ locale }),
    headers().then((h) => h.get(NONCE_HEADER) ?? undefined),
    loadForRequest(normalizedQuery(filters)),
  ]);

  const pageSize = read?.data.pageSize ?? FALLBACK_PAGE_SIZE;
  // `?page` fuera de rango (hay productos pero esta página está vacía): nunca «N productos» junto a «Aún no hay sellado».
  // Se redirige desde el servidor a la última página válida.
  if (read && (filters.page ?? 1) > 1 && read.data.data.length === 0 && read.data.total > 0) {
    const last = Math.max(1, Math.ceil(read.data.total / pageSize));
    redirect({ href: sealedHref({ ...filters, page: last > 1 ? last : undefined }), locale });
  }
  const offset = ((filters.page ?? 1) - 1) * pageSize;
  // ItemList + migas, SIN Product/Offer: el precio y la disponibilidad los publica solo la ficha sellada.
  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@graph': [
      breadcrumbJsonLd([
        { name: t('common.appName'), url: siteAbsoluteUrl(`/${locale}`) },
        { name: t('sealed.title'), url: siteAbsoluteUrl(`/${locale}/sellado`) },
      ]),
      ...(read && read.data.data.length > 0
        ? [
            {
              '@type': 'ItemList',
              itemListElement: read.data.data.map((g, i) => ({
                '@type': 'ListItem',
                position: offset + i + 1,
                url: siteAbsoluteUrl(`/${locale}/sellado/${g.representativeItemId}`),
                name: g.productName,
              })),
            },
          ]
        : []),
    ],
  };

  // SIN `<Suspense>` (medido, §SSR-SELLADO SSR-1): la página es dinámica (lee `searchParams`), así que `useSearchParams`
  // de StoreTabs/la vista no necesita frontera; y una frontera con más de ~12,8 KB de HTML la OUTLINEA React Fizz
  // (`<div hidden>` + script de revelado): sin JS el visitante veía la página en blanco aunque el HTML trajera los productos.
  // §DYN.6.7 (c1): el ámbito `storefront` de esta página (`RouteMessages`; la raíz manda solo `SHELL`).
  return (
    <RouteMessages scope="storefront">
      <>
        <JsonLd data={jsonLd} nonce={nonce} />
        <SealedShopView initialData={read?.data ?? null} initialAgeMs={read?.ageMs ?? null} initialFilters={filters} />
      </>
    </RouteMessages>
  );
}
