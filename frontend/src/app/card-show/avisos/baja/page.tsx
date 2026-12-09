import type { Metadata } from 'next';
import { UnsubscribeNotices } from '../../_page/UnsubscribeNotices';

/**
 * Baja de los avisos de próximos Card Show (CRITERIOS §H): el enlace firmado del correo trae `?t=`. El GET ⛔ no muta: solo lee el
 * token y espera el clic; la baja la hace el POST del botón. `noindex` y fuera del sitemap.
 */
export const metadata: Metadata = {
  title: 'Darte de baja — Card Show · TCG HUNT',
  robots: { index: false, follow: false, nocache: true },
};

export default async function NoticesUnsubscribePage({ searchParams }: { searchParams: Promise<{ t?: string | string[] }> }) {
  const { t } = await searchParams;
  return <UnsubscribeNotices token={Array.isArray(t) ? t[0] : t} />;
}
