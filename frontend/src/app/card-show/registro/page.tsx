import type { Metadata } from 'next';
import { RegistroClient } from './RegistroClient';

/** Registro público en sitio (QR impreso). noindex y fuera del sitemap. */
export const metadata: Metadata = {
  title: 'Registro — Card Show',
  robots: { index: false, follow: false, nocache: true },
  alternates: {},
  openGraph: null,
  twitter: null,
};

export default function RegistroPage() {
  return <RegistroClient />;
}
