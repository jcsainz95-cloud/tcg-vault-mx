import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { routeMetadata } from '@/lib/seo';
import { BuylistView } from './BuylistView';
import { fetchStoreCreditOnForServer } from '@/lib/api/store-credit-server';
import { RouteMessages } from '@/components/i18n/RouteMessages';

/** C4 (BRIEF_MKT Ola 2): título, descripción y canonical propios (antes heredaba los de la portada, sin canonical). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const [t, tc, tsc, creditOn] = await Promise.all([
    getTranslations({ locale, namespace: 'seo.pages.buylist' }),
    getTranslations({ locale, namespace: 'common' }),
    getTranslations({ locale, namespace: 'storeCredit.sell' }),
    fetchStoreCreditOnForServer(),
  ]);
  return routeMetadata({
    locale,
    path: '/buylist',
    title: `${tc('appName')} — ${t('title')}`,
    // §CREDITO-TIENDA C2: con crédito encendido no se promete «solo por SPEI».
    description: creditOn ? tsc('metaDescription') : t('description'),
  });
}

export default function BuylistPage() {
  // §DYN.6.7 (c1): el ámbito `storefront` de esta página (`RouteMessages`; la raíz manda solo `SHELL`).
  return (
    <RouteMessages scope="storefront">
      <BuylistView />
    </RouteMessages>
  );
}
