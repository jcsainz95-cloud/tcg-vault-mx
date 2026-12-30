import type { Metadata } from 'next';
import es from '../../../../messages/es.json';
import { SecretShell } from '../_components/SecretShell';
import { PayClient } from './PayClient';

/** Pago de una compra de la puerta (§CARDSHOW-PUERTA §3). Llave en el fragmento: sin indexar, sin referente, sin medición. */
export const metadata: Metadata = {
  title: 'Paga tu boleto — Card Show',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
  alternates: {},
  openGraph: null,
  twitter: null,
};

export default function PagarPage() {
  return (
    <SecretShell>
      <PayClient paymentMessages={es.payment} />
    </SecretShell>
  );
}
