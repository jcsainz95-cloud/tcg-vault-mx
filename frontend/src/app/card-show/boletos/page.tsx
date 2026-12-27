import type { Metadata } from 'next';
import { TicketsClient } from './TicketsClient';

/** «Mis boletos»: pantalla con secreto en el fragmento. Sin indexar, sin referente y sin medición (CSB-38). */
export const metadata: Metadata = {
  title: 'Mis boletos — Card Show',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
  alternates: {},
  openGraph: null,
  twitter: null,
};

export default function BoletosPage() {
  return <TicketsClient />;
}
