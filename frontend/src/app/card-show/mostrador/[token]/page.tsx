import type { Metadata } from 'next';
import { MostradorClient } from '../MostradorClient';

/**
 * Mostrador de check-in del Card Show (§CARDSHOW-MOSTRADOR). Enlace secreto: noindex, fuera del sitemap,
 * `Referrer-Policy: no-referrer` y `X-Robots-Tag` (next.config.mjs). El token se lee del path y va a la API
 * SOLO en la cabecera `X-Mostrador-Token`.
 */
export const metadata: Metadata = {
  title: 'Mostrador — Card Show',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
  alternates: {},
  openGraph: null,
  twitter: null,
};

export default async function MostradorPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <MostradorClient token={token} />;
}
