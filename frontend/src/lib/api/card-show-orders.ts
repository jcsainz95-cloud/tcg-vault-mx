/**
 * Compra de boletos y Pase anual, y «mis boletos» — API_CONTRACT_CARDSHOW_BOLETOS §5.
 * `GET /card-show/offer`, `POST /card-show/orders`, `GET /card-show/orders/:id`. Endpoints públicos, sin cuenta: no pasan
 * por `api-client` (mismo criterio que `card-show-api.ts`). Dinero en centavos enteros; aquí no se calcula ninguno.
 */
import { config } from '../config';
import { CardShowApiError } from '../card-show-api';
import type { CsLeft } from './card-show-page';
import type { CsPassCancelRule } from './card-show-pass';

export interface CsOfferDay { dayId: string; date: string; unitCents: number | null; buyable: boolean; left: CsLeft; /** §12.1 b): 0 libres por compras sin pagar, aún sin vender todo. */ pending: boolean }
export interface CsOfferPass {
  year: number;
  selling: boolean;
  reason: string | null;
  unitCents: number | null;
  /** Lo que se devuelve por una entrada (regla `share`). Lo calcula el servidor; ausente ⇒ no se vende con esa regla. */
  shareCents: number | null;
  left: CsLeft;
  pending: boolean;
  entries: number;
  onCancel: CsPassCancelRule;
  eventId: string | null;
}
export interface CsOffer {
  eventId: string | null;
  selling: boolean;
  reason: string | null;
  tier: 'early' | 'day' | null;
  maxPerOrder: number;
  days: CsOfferDay[];
  pass: CsOfferPass | null;
  /** Solo cuando se pidió con liga de prueba (§11): `true` sirve; `false`, vencida o alterada. */
  preview?: boolean;
}

export interface CsOrderAttendee {
  firstName: string;
  lastName: string;
  isMinor: boolean;
  guardianConsent?: boolean;
  dayIds?: string[];
}
export interface CsOrderBody {
  kind: 'day' | 'pass';
  eventId: string;
  clientKey: string;
  attendees: CsOrderAttendee[];
  payer: { attendeeIndex: number } | { firstName: string; lastName: string };
  phone: string;
  email: string;
  expectedTotalCents: number;
  expectedOnCancel?: CsPassCancelRule;
  consent: true;
  formToken: string;
  website?: string;
}
export interface CsCreatedOrder {
  orderId: string;
  number: string;
  accessToken: string;
  totalCents: number;
  reservedUntil: string | null;
  /** Segundos de apartado que quedan según el reloj del SERVIDOR (§12.3); `null` = compra sin reloj. */
  holdSeconds: number | null;
  /** Compra SIN apartado (§12.1 b): el lugar se asigna al confirmarse el pago. */
  placeOnPayment: boolean;
  clientSecret: string | null;
}

export type CsOrderStatus = 'pending' | 'paid' | 'expired' | 'cancelled' | 'refunded' | 'disputed';
export interface CsOrderTicket {
  label: string;
  date: string | null;
  code: string | null;
  status: string;
  used: number | null;
  entries: number | null;
}
export interface CsOrderView {
  number: string;
  status: CsOrderStatus;
  kind: 'day' | 'pass';
  totalCents: number | null;
  buyerEmailMasked: string | null;
  /** El pago llegó sin lugar y se devuelve completo (§12.1 b). */
  autoRefund: boolean;
  tickets: CsOrderTicket[];
}

type Raw = Record<string, unknown>;
const isRec = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
const left = (v: unknown): CsLeft => (v === 'available' ? 'available' : int(v));
const rule = (v: unknown): CsPassCancelRule => (v === 'all' || v === 'none' ? v : 'share');

export function parseCsOffer(raw: unknown): CsOffer {
  const r = isRec(raw) ? raw : {};
  const p = isRec(r.pass) ? r.pass : null;
  const year = p ? int(p.year) : null;
  const entries = p ? int(p.entries) : null;
  return {
    eventId: str(r.eventId),
    selling: r.selling === true,
    reason: str(r.reason),
    ...(typeof r.preview === 'boolean' ? { preview: r.preview } : {}),
    tier: r.tier === 'early' || r.tier === 'day' ? r.tier : null,
    maxPerOrder: int(r.maxPerOrder) ?? 1,
    days: (Array.isArray(r.days) ? r.days : []).filter(isRec).flatMap((d) => {
      const dayId = str(d.dayId);
      const date = str(d.date);
      return dayId && date ? [{ dayId, date: date.slice(0, 10), unitCents: int(d.unitCents), buyable: d.buyable === true, left: left(d.left), pending: d.pending === true }] : [];
    }),
    pass:
      p && year !== null && entries !== null
        ? {
            year,
            entries,
            selling: p.selling === true,
            reason: str(p.reason),
            unitCents: int(p.unitCents),
            shareCents: int(p.shareCents),
            left: left(p.left),
            pending: p.pending === true,
            onCancel: rule(p.onCancel),
            eventId: str(p.eventId),
          }
        : null,
  };
}

function parseView(raw: unknown): CsOrderView {
  const r = isRec(raw) ? raw : {};
  const status = str(r.status);
  if (!status) throw new CardShowApiError(200, 'BAD_RESPONSE', 'respuesta sin estado');
  return {
    number: str(r.number) ?? '',
    status: status as CsOrderStatus,
    kind: r.kind === 'pass' ? 'pass' : 'day',
    totalCents: int(r.totalCents),
    buyerEmailMasked: str(r.buyerEmailMasked),
    autoRefund: r.autoRefund === true,
    tickets: (Array.isArray(r.tickets) ? r.tickets : []).filter(isRec).map((t) => ({
      label: str(t.label) ?? '',
      date: str(t.date)?.slice(0, 10) ?? null,
      code: str(t.code),
      status: str(t.status) ?? '',
      used: int(t.used),
      entries: int(t.entries),
    })),
  };
}

const url = (path: string) => `${config.apiBaseUrl}/card-show${path}`;

/** `Retry-After` de la cabecera o, si el navegador no la deja leer, `details.retryAfterSeconds`. */
export async function failure(res: Response): Promise<CardShowApiError> {
  const j = (await res.json().catch(() => null)) as { error?: { code?: string; details?: Raw } } | null;
  const details = j?.error?.details;
  const header = Number.parseInt(res.headers.get('Retry-After') ?? '', 10);
  const retry = Number.isFinite(header) && header >= 1 ? header : (int(details?.retryAfterSeconds) ?? undefined);
  return new CardShowApiError(res.status, j?.error?.code ?? 'ERROR', 'error', details, retry || undefined);
}

/** La liga de prueba viaja en `X-CS-Preview`, y SOLO en `offer` y al crear la compra (§11). */
const previewHeader = (token?: string | null): Record<string, string> => (token ? { 'X-CS-Preview': token } : {});

export async function fetchCsOffer(preview?: string | null): Promise<CsOffer> {
  const res = await fetch(url('/offer'), { headers: { Accept: 'application/json', ...previewHeader(preview) }, cache: 'no-store' });
  if (!res.ok) throw await failure(res);
  return parseCsOffer(await res.json());
}

/** `201` compra nueva o `200` la misma (mismo `clientKey` y cuerpo). `clientSecret: null` = cerrada sin cobro. */
export async function createCsOrder(body: CsOrderBody, preview?: string | null): Promise<CsCreatedOrder> {
  const res = await fetch(url('/orders'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...previewHeader(preview) },
    cache: 'no-store',
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await failure(res);
  const made = (await res.json()) as CsCreatedOrder;
  const hold: unknown = made.holdSeconds;
  return {
    ...made,
    holdSeconds: typeof hold === 'number' && Number.isFinite(hold) ? Math.max(0, hold) : null,
    placeOnPayment: made.placeOnPayment === true,
  };
}

/** El token viaja SOLO en la cabecera, nunca en la dirección. */
export async function fetchCsOrder(orderId: string, token: string): Promise<CsOrderView> {
  const res = await fetch(url(`/orders/${encodeURIComponent(orderId)}`), {
    headers: { Accept: 'application/json', 'X-CS-Order-Token': token },
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  });
  if (!res.ok) throw await failure(res);
  return parseView(await res.json());
}
