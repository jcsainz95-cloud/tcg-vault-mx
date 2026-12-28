import type { Metadata } from 'next';
import { BoletoClient } from './BoletoClient';

/** A donde lleva el QR: código en el fragmento. Sin indexar, sin referente y sin medición (CSB-38). */
export const metadata: Metadata = {
  title: 'Boleto — Card Show',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
  alternates: {},
  openGraph: null,
  twitter: null,
};

export default function BoletoPage() {
  return <BoletoClient />;
}
