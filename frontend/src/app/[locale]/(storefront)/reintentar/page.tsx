import type { Metadata } from 'next';
import { RetryPage } from './RetryPage';
import { RouteMessages } from '@/components/i18n/RouteMessages';

/**
 * `/{locale}/reintentar?t=` — enlace «Intentar de nuevo» del correo de recuperación (API_CONTRACT_PEDIDOS_FALLIDOS §5).
 * `noindex` + `no-referrer`: la URL lleva un token.
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
};

export default function RetryRoute() {
  return (
    <RouteMessages scope="storefront">
      <RetryPage />
    </RouteMessages>
  );
}
