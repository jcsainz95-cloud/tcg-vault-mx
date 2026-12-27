import type { Metadata } from 'next';
import es from '../../../../messages/es.json';
import { BuyClient } from './BuyClient';

/** Compra de boletos y Pase anual (§CARDSHOW-BOLETOS §2–§5). Solo español, como el resto de `/card-show`. */
export const metadata: Metadata = {
  title: 'Elige tus boletos — Card Show',
  robots: { index: false, follow: true },
  alternates: {},
  openGraph: null,
  twitter: null,
};

export default function ComprarPage() {
  // Solo el bloque `payment` cruza al navegador: lo usa el modal de pago de la tienda.
  return <BuyClient paymentMessages={es.payment} />;
}
