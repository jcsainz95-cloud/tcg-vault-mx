/**
 * `POST /card-show/orders/:id/pay` (§CARDSHOW-PUERTA §3): lo llama el celular del CLIENTE que escaneó el QR de la puerta.
 * El token viaja SOLO en `X-CS-Order-Token`. Total y apartado los manda el servidor.
 */
import { config } from '../config';
import { CardShowApiError } from '../card-show-api';
import { failure } from './card-show-orders';

export interface CsDoorPayment {
  number: string;
  totalCents: number;
  reservedUntil: string | null;
  clientSecret: string;
}

export async function payCsDoorOrder(orderId: string, token: string): Promise<CsDoorPayment> {
  if (config.useMocks) return { number: 'CS-000123', totalCents: 10_000, reservedUntil: null, clientSecret: 'simulado' };
  const res = await fetch(`${config.apiBaseUrl}/card-show/orders/${encodeURIComponent(orderId)}/pay`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'X-CS-Order-Token': token },
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  });
  if (!res.ok) throw await failure(res);
  const r = (await res.json()) as Partial<CsDoorPayment>;
  if (typeof r.clientSecret !== 'string' || !Number.isInteger(r.totalCents)) throw new CardShowApiError(200, 'BAD_RESPONSE', 'respuesta incompleta');
  return { number: r.number ?? '', totalCents: r.totalCents as number, reservedUntil: r.reservedUntil ?? null, clientSecret: r.clientSecret };
}
