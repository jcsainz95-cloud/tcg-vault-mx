import type { Metadata } from 'next';
import { ResendClient } from './ResendClient';

/** «Reenviar mis boletos»: pide un correo. Sin indexar ni compartir. */
export const metadata: Metadata = {
  title: 'Reenviar mis boletos — Card Show',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
  alternates: {},
  openGraph: null,
  twitter: null,
};

export default function ReenviarPage() {
  return <ResendClient />;
}
