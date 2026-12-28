import type { Metadata } from 'next';
import { fetchCardShowPage } from '@/lib/api/card-show-page';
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

export default async function BoletosPage() {
  // El contacto de ayuda es el de `/card-show`; si la página no responde, no se enseña ninguno.
  const contact = (await fetchCardShowPage())?.contact ?? null;
  return <TicketsClient contact={contact} />;
}
