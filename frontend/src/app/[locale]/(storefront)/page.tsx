import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import { HydrationBoundary, QueryClient, dehydrate } from '@tanstack/react-query';
import type { AppLocale } from '@/i18n/routing';
import { NONCE_HEADER } from '@/security/csp';
import { JsonLd } from '@/components/seo/JsonLd';
import { organizationJsonLd, routeMetadata, webSiteJsonLd } from '@/lib/seo';
import { FEATURED_QUERY_KEY, GEMS_QUERY_KEY, HOME_SSR_BUDGET_MS } from '@/lib/home-queries';
import { loadHomeForSSR } from '@/lib/home-ssr';
import { RouteMessages } from '@/components/i18n/RouteMessages';
import { HomeView } from './HomeView';
import { fetchStoreCreditOnForServer } from '@/lib/api/store-credit-server';
import { withBudget } from '@/lib/ssr-budget';

/**
 * §E1/§E3 — la portada es un envoltorio de servidor para poder emitir el `canonical` absoluto en el
 * HTML inicial (`/{locale}`). El cuerpo (hero, cotizador, estantes) vive en `HomeView` ('use client'):
 * usa react-query, sesión y los estantes interactivos.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: AppLocale }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const [t, tc] = await Promise.all([
    getTranslations({ locale, namespace: 'seo.pages.home' }),
    getTranslations({ locale, namespace: 'common' }),
  ]);
  // C4/C6 + GEO (HECHOS 2026-11-16): título y descripción propios con «singles», «cartas sueltas», Ciudad de México y
  // envíos a todo México (también og:title/og:description, que salen de `routeMetadata`); canonical + hreflang.
  return routeMetadata({
    locale,
    path: '',
    title: `${tc('appName')} — ${t('title')}`,
    description: t('description'),
  });
}

/** Sin traductor de servidor (un fallo, o un render de prueba) ⇒ sin textos de crédito: la portada de siempre. */
async function homeCreditCopy(locale: AppLocale) {
  // `quote-policy` se lee AQUÍ (caché de 300 s, mismo tope que las otras lecturas, en paralelo): la portada no hace
  // petición ni carga JS por el crédito. Tarde, fallo o apagado ⇒ los textos de siempre.
  if (!(await withBudget(fetchStoreCreditOnForServer(), HOME_SSR_BUDGET_MS))) return undefined;
  try {
    const t = await getTranslations({ locale, namespace: 'storeCredit.sell' });
    return { sellBody: t('homeSellBody'), trustPayout: t('homeTrustPayout') };
  } catch {
    return undefined;
  }
}

/**
 * v1.113⟨portada⟩ (API_CONTRACT §DYN.6.2, DYN-F2) — la portada pide en el SERVIDOR Destacadas (`GET /catalog/featured`)
 * y la vitrina «Joyas para gradear», con la caché de datos de Next (30 s) y un tope de 400 ms (`lib/home-ssr.ts`).
 *  - Con datos: las tejas salen en el HTML (con la `<img>` líder, que precarga el carrusel) e hidratan react-query con
 *    la MISMA clave que usan los hooks del cliente. `updatedAt: 0` ⇒ el dato nace «viejo» y el cliente lo revalida al montar (una pieza
 *    vendida sale, ≤ 60 s, ARCHITECTURE §4.DYN (f) 3).
 *  - Sin datos a tiempo: no se hidrata esa clave; el carrusel pinta su MARCO con el alto reservado y el cliente rellena
 *    (criterio 937). La vitrina, por su excepción de §22.6, aparece ya resuelta o no aparece.
 * El HTML se sigue renderizando por petición (nonce de la CSP, §DYN.6.3): solo se cachean datos.
 */
export default async function HomePage({ params }: { params: Promise<{ locale: AppLocale }> }) {
  const localeP = params.then((p) => p.locale);
  const [{ featured, gems }, locale, nonce, creditCopy] = await Promise.all([
    loadHomeForSSR(),
    localeP,
    headers().then((h) => h.get(NONCE_HEADER) ?? undefined),
    localeP.then(homeCreditCopy),
  ]);
  // C6 (BRIEF_MKT Ola 2): la portada lleva JSON-LD `WebSite` + `SearchAction` y la `Organization` con su logo.
  const jsonLd = { '@context': 'https://schema.org', '@graph': [webSiteJsonLd(locale), organizationJsonLd()] };
  // ARCHITECTURE §4.DYN (f) 9 (v1.115, TL-MKT2-8) — dato servidor → cliente: aquí el patrón es `HydrationBoundary`
  // (el servidor precarga VARIAS consultas de clave fija que consumen varios componentes). Cada consulta deshidratada
  // lleva `dataUpdatedAt` = momento de la lectura en origen, ⛔ nunca la hora de deshidratar; hoy va `0` (edad
  // desconocida = vieja ⇒ relee al montar): cumple la regla a coste de una lectura. Respuesta tardía: §4.DYN (f) 2,
  // `withBudget` (claves constantes, `lib/ssr-budget.ts`).
  const client = new QueryClient();
  if (featured) client.setQueryData(FEATURED_QUERY_KEY, featured, { updatedAt: 0 });
  if (gems) client.setQueryData(GEMS_QUERY_KEY, gems, { updatedAt: 0 });
  // §CREDITO-TIENDA C2: los textos con crédito (`creditCopy`) viajan como props solo encendido, no en el catálogo `home`.
  // §DYN.6.7 (c1): la portada añade SOLO el ámbito `home` a lo que manda la raíz (`SHELL`); el único `home` del árbol.
  return (
    <RouteMessages scope="home">
      <JsonLd data={jsonLd} nonce={nonce} />
      <HydrationBoundary state={dehydrate(client)}>
        <HomeView creditCopy={creditCopy} />
      </HydrationBoundary>
    </RouteMessages>
  );
}
