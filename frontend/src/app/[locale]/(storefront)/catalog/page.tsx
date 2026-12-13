import { cache } from 'react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import type { AppLocale } from '@/i18n/routing';
import { JsonLd } from '@/components/seo/JsonLd';
import { NONCE_HEADER } from '@/security/csp';
import { breadcrumbJsonLd, routeMetadata, siteAbsoluteUrl } from '@/lib/seo';
import { loadCatalogPageForSSR } from '@/lib/catalog-ssr';
import { CatalogView, type CatalogInitialPage } from './CatalogView';
import { DEFAULT_CATALOG_SORT, catalogPageHref, parseUrlFilters, sealedIntentOf } from './catalog-url';
import { isDefaultVersion } from '@/lib/version';
import { redirect } from '@/i18n/navigation';
import { catalogSeoOf, hasCatalogFilters } from './catalog-seo';
import { RouteMessages } from '@/components/i18n/RouteMessages';

/** pageSize del contrato: respaldo de la posición del `ItemList` y del cálculo de la última página. */
const CATALOG_FALLBACK_PAGE_SIZE = 20;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Los `searchParams` de la página como `URLSearchParams` (el primer valor de cada clave, como `useSearchParams().get`). */
function toUrlParams(sp: Record<string, string | string[] | undefined>): URLSearchParams {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    const first = Array.isArray(v) ? v[0] : v;
    if (first != null) out.set(k, first);
  }
  return out;
}

/**
 * La lectura SSR de la página del catálogo, UNA vez por render: la piden `generateMetadata` (¿existe `?page=n`?) y la
 * página (`initialData`). `cache()` de React compara argumentos por identidad, así que la clave es la query de la URL
 * (string) y los filtros se derivan dentro. Criterio de la respuesta tardía (aborta): `lib/ssr-budget.ts`.
 */
const loadCatalogForRequest = cache((query: string) => {
  const sp = new URLSearchParams(query);
  return sealedIntentOf(sp) ? Promise.resolve(null) : loadCatalogPageForSSR(parseUrlFilters(sp), DEFAULT_CATALOG_SORT);
});

/**
 * §E1/§E3 + ARCHITECTURE §13.8 (d) (v1.115, TL-MKT2-7) — canonical absoluto: las vistas con filtro, búsqueda u orden
 * no por defecto apuntan a `/{locale}/catalog` (no se indexan combinaciones); el catálogo sin filtros en `?page=n`
 * (n ≥ 2) tiene canonical PROPIO `/{locale}/catalog?page=n` con `hreflang` de la misma página; fuera de rango ⇒
 * `noindex, follow` y canonical `/catalog`. Regla entera en `catalog-seo.ts`. C4: título y descripción propios.
 */
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: AppLocale }>;
  searchParams?: SearchParams;
}): Promise<Metadata> {
  const { locale } = await params;
  const sp = toUrlParams((await searchParams) ?? {});
  // El total hace falta para saber si la página existe (≥ 2) o si el catálogo sin filtros está vacío (noindex); con
  // filtro/orden/sellado ya es noindex sin leer. La lectura es la misma `cache()` que la de la página.
  const needsCount = !sealedIntentOf(sp) && !hasCatalogFilters(parseUrlFilters(sp));
  const [t, tc, read] = await Promise.all([
    getTranslations({ locale, namespace: 'seo.pages.catalog' }),
    getTranslations({ locale, namespace: 'common' }),
    needsCount ? loadCatalogForRequest(sp.toString()) : Promise.resolve(null),
  ]);
  const seo = catalogSeoOf(sp, read ? { total: read.data.total, pageSize: read.data.pageSize } : null);
  const meta = routeMetadata({
    locale,
    path: seo.path,
    title: `${tc('appName')} — ${t('title')}`,
    description: t('description'),
  });
  return seo.noindex ? { ...meta, robots: { index: false, follow: true } } : meta;
}

/**
 * M-2: una carta con teja raw y gradeada comparte `card.id` y versión por defecto ⇒ misma URL; el `ItemList` no la
 * repite (queda la primera) y `position` sigue siendo consecutivo (continúa entre páginas con `offset`).
 */
function itemListEntries(groups: { card: { id: string; name: string }; version: Parameters<typeof isDefaultVersion>[0]; versionOptionKey: string }[], locale: string, offset: number) {
  const seen = new Set<string>();
  const out: { '@type': 'ListItem'; position: number; url: string; name: string }[] = [];
  for (const g of groups) {
    const url = siteAbsoluteUrl(
      `/${locale}/catalog/${g.card.id}${isDefaultVersion(g.version) ? '' : `?version=${encodeURIComponent(g.versionOptionKey)}`}`,
    );
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ '@type': 'ListItem', position: offset + out.length + 1, url, name: g.card.name });
  }
  return out;
}

/**
 * §MKT tienda §E1/§E3 (brief v1 §2.3) — `BreadcrumbList` en el catálogo (Inicio → Catálogo), en el
 * HTML del servidor, como en las fichas.
 *
 * C2 (BRIEF_MKT Ola 2) — la página pedida (`?page=`, filtros de la URL) se lee en el SERVIDOR con los mismos filtros
 * que deriva la vista (`parseUrlFilters`) y viaja como `initialData`: las tejas, con su `<a href>` a cada ficha, y el
 * paginador con `<a href="?page=n">` salen en el HTML crudo. Tope `CATALOG_SSR_BUDGET_MS`: sin dato a tiempo, el
 * HTML sale con el esqueleto y la vista pide sola (lo de antes). Una URL de sellado (D-EQ-3) no se lee aquí: la
 * vista la desvía a `/sellado`.
 */
export default async function CatalogPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: AppLocale }>;
  searchParams?: SearchParams;
}) {
  const { locale } = await params;
  const sp = toUrlParams((await searchParams) ?? {});
  const filters = parseUrlFilters(sp);
  const [t, nonce, data] = await Promise.all([
    getTranslations({ locale }),
    headers().then((h) => h.get(NONCE_HEADER) ?? undefined),
    loadCatalogForRequest(sp.toString()),
  ]);
  // B-R2 + ARCHITECTURE §4.DYN (f) 9 (regla de edad; patrón `initialData` + `initialDataUpdatedAt`): la edad viaja con
  // la página para que la vista revalide si la caché de datos sirvió una copia vieja; desconocida = vieja.
  // Respuesta tardía: §4.DYN (f) 2 (aborta: la clave la elige quien visita; `lib/ssr-budget.ts`).
  const initialPage: CatalogInitialPage | undefined = data ? { filters, data: data.data, ageMs: data.ageMs } : undefined;
  // §SSRC-B2.6: `?page` fuera de rango (hay productos, esta página está vacía) ⇒ 307 (nunca 308) a la última válida.
  if (data && (filters.page ?? 1) > 1 && data.data.data.length === 0 && data.data.total > 0) {
    const last = Math.max(1, Math.ceil(data.data.total / (data.data.pageSize || CATALOG_FALLBACK_PAGE_SIZE)));
    redirect({ href: catalogPageHref(filters, last), locale });
  }
  const offset = ((filters.page ?? 1) - 1) * (data?.data.pageSize || CATALOG_FALLBACK_PAGE_SIZE);
  // §SSRC-B2.5: ItemList + migas SIN Product/Offer (el precio lo publica la ficha). `position` continúa entre páginas.
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      breadcrumbJsonLd([
        { name: t('common.appName'), url: siteAbsoluteUrl(`/${locale}`) },
        { name: t('nav.catalog'), url: siteAbsoluteUrl(`/${locale}/catalog`) },
      ]),
      ...(data && data.data.data.length > 0
        ? [
            {
              '@type': 'ItemList',
              itemListElement: itemListEntries(data.data.data, locale, offset),
            },
          ]
        : []),
    ],
  };
  // SIN `<Suspense>` (§SSRC-B2.1, medido en §SSR-SELLADO): la página es dinámica (lee `searchParams`), así que
  // `useSearchParams` de la vista no necesita frontera; y una frontera con más de ~12,8 KB de HTML la OUTLINEA React Fizz
  // (`<div hidden>` + script de revelado): sin JS el visitante veía la página en blanco aunque el HTML trajera las tejas.
  // §DYN.6.7 (c1): el ámbito `storefront` de esta página (`RouteMessages`; la raíz manda solo `SHELL`).
  return (
    <RouteMessages scope="storefront">
      <>
        <JsonLd data={jsonLd} nonce={nonce} />
        <CatalogView initialPage={initialPage} />
      </>
    </RouteMessages>
  );
}
