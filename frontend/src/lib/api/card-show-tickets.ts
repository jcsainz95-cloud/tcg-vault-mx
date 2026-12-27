/**
 * El boleto abierto y «Reenviar mis boletos» — API_CONTRACT_CARDSHOW_BOLETOS §4–§5: `POST /card-show/tickets/check` y
 * `POST /card-show/tickets/resend`. Públicos, sin cuenta. El código y el correo viajan SOLO en el cuerpo.
 *
 * El contrato no nombra los campos de la vista pública de §4: aquí se leen `status` (`paid|pending|void`), `kind`,
 * `attendee` (ya abreviado), `event`, `venue`, `date`, `arrivedAt`, `used`, `entries`. Nada más se lee.
 */
import { config } from '../config';
import { CardShowApiError } from '../card-show-api';
import { failure } from './card-show-orders';

export type CsTicketState = 'paid' | 'pending' | 'void';
export interface CsTicketCheck {
  status: CsTicketState;
  kind: 'day' | 'pass';
  attendee: string | null;
  event: string | null;
  venue: string | null;
  date: string | null;
  arrivedAt: string | null;
  used: number | null;
  entries: number | null;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);

const post = (path: string, body: unknown): Promise<Response> =>
  fetch(`${config.apiBaseUrl}/card-show/tickets/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    body: JSON.stringify(body),
  });

/** Un estado que no se entiende es un error de consulta, nunca un «Pagado» ni un «No válido» supuestos. */
export async function checkCsTicket(code: string): Promise<CsTicketCheck> {
  const res = await post('check', { code });
  if (!res.ok) throw await failure(res);
  const r = ((await res.json()) ?? {}) as Record<string, unknown>;
  const { status, kind } = r;
  if ((status !== 'paid' && status !== 'pending' && status !== 'void') || (kind !== 'day' && kind !== 'pass')) {
    throw new CardShowApiError(200, 'BAD_RESPONSE', 'respuesta sin estado');
  }
  return {
    status,
    kind,
    attendee: str(r.attendee),
    event: str(r.event),
    venue: str(r.venue),
    date: str(r.date)?.slice(0, 10) ?? null,
    arrivedAt: str(r.arrivedAt),
    used: int(r.used),
    entries: int(r.entries),
  };
}

/** Siempre `202`, haya o no boletos: no se lee el cuerpo. */
export async function resendCsTickets(email: string, formToken: string): Promise<void> {
  const res = await post('resend', { email, formToken });
  if (!res.ok) throw await failure(res);
}
