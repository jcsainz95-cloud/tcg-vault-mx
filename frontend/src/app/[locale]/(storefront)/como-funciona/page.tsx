import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import { JsonLd } from '@/components/seo/JsonLd';
import { NONCE_HEADER } from '@/security/csp';
import { organizationJsonLd, SITE_URL } from '@/lib/seo';
import {
  breadcrumb,
  contentCanonical,
  howItWorksLastModified,
  howItWorksSections,
  webPageJsonLd,
} from '@/lib/seo-content';
import { FAQ_BLOCK_TITLE, type GuideLocale } from '@/content/seo/guia-funciones';
import { fetchStoreCreditBonusForServer } from '@/lib/api/store-credit-server';
import { HOME_SSR_BUDGET_MS } from '@/lib/home-queries';
import { withBudget } from '@/lib/ssr-budget';
import { FAQ_LAST_REVIEW, FAQ_MANUAL_VERSION } from '@/content/seo/faq.es';
import { FaqGroups } from '../_content/ContentPage';
import { FunctionsGuide } from '../_content/FunctionsGuide';
import { RouteMessages } from '@/components/i18n/RouteMessages';

/**
 * ⭐ §MKT tienda §E4 + §GUIA-FUNCIONES — `/como-funciona`. Dos bloques:
 *  1. La guía «Todo lo que puedes hacer en TCG HUNT» (`content/seo/guia-funciones.ts`), en el idioma de la
 *     página. No depende de ninguna vigencia.
 *  2. Las respuestas públicas de `RESPUESTAS.md` §12.2 compuestas por id (`content/seo/como-funciona.es.ts`),
 *     solo en español (`lang="es"` y, fuera de `es`, el aviso). Si todas vencen, el bloque no se pinta.
 * JSON-LD `WebPage` + `Organization` + `BreadcrumbList` (v1 §3.1). ⛔ Sin `FAQPage` aquí: las mismas preguntas
 * ya van marcadas en `/preguntas` y el manual pide no duplicar `Question` (§12.0 regla 5).
 */
export const revalidate = 3600;

const PATH = '/como-funciona';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'seo' });
  const tc = await getTranslations({ locale, namespace: 'common' });
  return {
    metadataBase: new URL(SITE_URL),
    title: `${tc('appName')} — ${t('howItWorks.title')}`,
    description: t('howItWorks.description'),
    alternates: { canonical: contentCanonical(PATH) },
  };
}

export default async function ComoFuncionaPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const [t, tc, nonce, creditBonusPct] = await Promise.all([
    getTranslations({ locale, namespace: 'seo' }),
    getTranslations({ locale, namespace: 'common' }),
    headers().then((h) => h.get(NONCE_HEADER) ?? undefined),
    // §CREDITO-TIENDA: el mismo interruptor y el mismo tope que la portada. Apagado, fallo o tarde ⇒ `null`.
    withBudget(fetchStoreCreditBonusForServer(), HOME_SSR_BUDGET_MS),
  ]);
  const sections = howItWorksSections();
  const guideLocale: GuideLocale = locale === 'en' ? 'en' : 'es';
  const url = contentCanonical(PATH);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      webPageJsonLd({ name: t('howItWorks.title'), url, dateModified: howItWorksLastModified() }),
      organizationJsonLd(),
      breadcrumb([
        { name: tc('appName'), path: '' },
        { name: t('howItWorks.title'), path: PATH },
      ]),
    ],
  };

  // §DYN.6.7 (c1): el ámbito `storefront` de esta página (`RouteMessages`; la raíz manda solo `SHELL`).
  return (
    <RouteMessages scope="storefront">
      <>
        <JsonLd data={jsonLd} nonce={nonce} />
        <article className="gutter mx-auto flex max-w-2xl flex-col gap-10 py-10">
          <h1 className="font-serif text-h1 font-bold">{t('howItWorks.title')}</h1>
          <FunctionsGuide locale={guideLocale} creditBonusPct={creditBonusPct} />
          {sections.length > 0 && (
            <section aria-labelledby="preguntas" className="flex flex-col gap-6 border-t-2 border-text pt-6">
              <header className="flex flex-col gap-2">
                <h2 id="preguntas" className="font-serif text-[22px] leading-tight lg:text-[29px]">
                  {FAQ_BLOCK_TITLE[guideLocale]}
                </h2>
                <p data-content-date className="font-mono text-[11px] uppercase tracking-label text-muted">
                  {t('lastReview', { date: FAQ_LAST_REVIEW, version: FAQ_MANUAL_VERSION })}
                </p>
                {locale !== 'es' && (
                  <p lang="en" className="text-sm text-muted">
                    {t('spanishOnly')}
                  </p>
                )}
              </header>
              <div lang="es" className="flex flex-col gap-8">
                <FaqGroups groups={sections} headingLevel={3} />
              </div>
            </section>
          )}
        </article>
      </>
    </RouteMessages>
  );
}
