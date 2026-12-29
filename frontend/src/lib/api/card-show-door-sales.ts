/**
 * La venta en la puerta (E7), API_CONTRACT_CARDSHOW_PUERTA §3 y §3.1: alta, pendientes, efectivo y corte. Mismo enlace
 * secreto que el lector (`X-Mostrador-Token`). Dinero en centavos: lo que se enseña lo manda el servidor.
 */
import { config } from '../config';
import { doorCall, DoorError } from './card-show-door';

export interface DoorSaleAttendee {
  firstName: string;
  lastName: string;
  isMinor: boolean;
  guardianConsent?: boolean;
}
export interface DoorSaleBody {
  clientKey: string;
  attendees: DoorSaleAttendee[];
  payer: { attendeeIndex: number } | { firstName: string; lastName: string };
  phone: string;
  email: string;
  expectedTotalCents: number;
  consent: true;
}
export interface DoorCreated {
  orderId: string;
  number: string;
  accessToken: string | null;
  totalCents: number;
  reservedUntil: string | null;
}
export type DoorOrderStatus = 'pending' | 'paid' | 'expired' | 'cancelled' | 'refunded' | 'disputed';
export interface DoorOrder {
  number: string;
  status: DoorOrderStatus;
  paymentMethod: 'card' | 'cash' | null;
  totalCents: number;
}
export interface DoorPending {
  orderId: string;
  number: string;
  label: string;
  totalCents: number;
  reservedUntil: string | null;
}
export interface DoorCutDay {
  dayId: string;
  date: string;
  expectedCents: number;
  cashOrders: number;
  lastCut: { seq: number; diffCents: number } | null;
}
export interface DoorCutBody {
  dayId: string;
  countedCents: number;
  closedByName: string;
  note?: string;
  /** El «Debía haber» que estaba en pantalla (§11.3): si ya no coincide ⇒ `409 CS_CUT_EXPECTED_CHANGED`. */
  seenExpectedCents: number;
  clientKey: string;
}
export interface DoorCutResult {
  seq: number;
  expectedCents: number;
  countedCents: number;
  diffCents: number;
}

type Raw = Record<string, unknown>;
const rec = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
/** Un importe que no es un entero ≥ 0 es una respuesta rota: nunca se enseña como cero. */
function cents(v: unknown): number {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0) return v;
  throw new DoorError('error');
}
const signed = (v: unknown): number => {
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  throw new DoorError('error');
};
function req(v: unknown): string {
  const s = str(v);
  if (s === null) throw new DoorError('error');
  return s;
}

const STATUSES: readonly DoorOrderStatus[] = ['pending', 'paid', 'expired', 'cancelled', 'refunded', 'disputed'];
const id = (orderId: string) => `/orders/${encodeURIComponent(orderId)}`;

export async function createDoorOrder(token: string, body: DoorSaleBody): Promise<DoorCreated> {
  const r = rec(await doorCall(token, '/orders', body));
  return {
    orderId: req(r.orderId),
    number: str(r.number) ?? '',
    accessToken: str(r.accessToken),
    totalCents: cents(r.totalCents),
    reservedUntil: str(r.reservedUntil),
  };
}

export async function getDoorOrder(token: string, orderId: string): Promise<DoorOrder> {
  const r = rec(await doorCall(token, id(orderId)));
  const status = STATUSES.find((s) => s === r.status);
  // Un estado desconocido es un error: nunca un «pagado» supuesto.
  if (!status) throw new DoorError('error');
  return {
    number: str(r.number) ?? '',
    status,
    paymentMethod: r.paymentMethod === 'cash' || r.paymentMethod === 'card' ? r.paymentMethod : null,
    totalCents: cents(r.totalCents),
  };
}

export async function getDoorPending(token: string): Promise<DoorPending[]> {
  const items = rec(await doorCall(token, '/orders/pending')).items;
  if (!Array.isArray(items)) throw new DoorError('error');
  return items.map((x) => {
    const r = rec(x);
    return { orderId: req(r.orderId), number: str(r.number) ?? '', label: str(r.label) ?? '—', totalCents: cents(r.totalCents), reservedUntil: str(r.reservedUntil) };
  });
}

export async function cancelDoorOrder(token: string, orderId: string): Promise<void> {
  await doorCall(token, `${id(orderId)}/cancel`, {});
}

/** ⛔ El cuerpo no lleva monto (§3). Repetido ⇒ `200`: tocar otra vez no cobra dos veces. */
export async function payDoorCash(token: string, orderId: string, deviceLabel: string): Promise<{ number: string; totalCents: number }> {
  const r = rec(await doorCall(token, `${id(orderId)}/cash`, { deviceLabel }));
  if (r.status !== 'paid') throw new DoorError('error');
  return { number: str(r.number) ?? '', totalCents: cents(r.totalCents) };
}

export async function getDoorCut(token: string): Promise<DoorCutDay[]> {
  const days = rec(await doorCall(token, '/cut')).days;
  if (!Array.isArray(days)) throw new DoorError('error');
  return days.map((x) => {
    const r = rec(x);
    const last = r.lastCut === null || r.lastCut === undefined ? null : rec(r.lastCut);
    return {
      dayId: req(r.dayId),
      date: req(r.date).slice(0, 10),
      expectedCents: cents(r.expectedCents),
      cashOrders: cents(r.cashOrders),
      lastCut: last ? { seq: cents(last.seq), diffCents: signed(last.diffCents) } : null,
    };
  });
}

export async function closeDoorCut(token: string, body: DoorCutBody): Promise<DoorCutResult> {
  const r = rec(await doorCall(token, '/cut', body));
  return { seq: cents(r.seq), expectedCents: cents(r.expectedCents), countedCents: cents(r.countedCents), diffCents: signed(r.diffCents) };
}

/**
 * El precio de HOY por persona, de la oferta pública (mismo `dayPrice` del servidor; no depende de «Venta en línea»). Solo
 * arma `expectedTotalCents`; si no se puede leer, el servidor responde `CS_TOTAL_CHANGED` con el total.
 */
export async function getDoorUnitCents(date: string): Promise<number | null> {
  if (config.useMocks) return 10_000;
  try {
    const res = await fetch(`${config.apiBaseUrl}/card-show/offer`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!res.ok) return null;
    const days = rec(await res.json()).days;
    const day = Array.isArray(days) ? days.map(rec).find((d) => str(d.date)?.slice(0, 10) === date) : undefined;
    const unit = day?.unitCents;
    return typeof unit === 'number' && Number.isInteger(unit) && unit >= 0 ? unit : null;
  } catch {
    return null;
  }
}

/* ── La llave de pago que este teléfono recibió al capturar (para volver a enseñar el QR) ─────────────────────────── */

const slot = (orderId: string) => `cs-door-pay-${orderId}`;
export function readPayToken(orderId: string): string | null {
  try {
    return window.sessionStorage.getItem(slot(orderId));
  } catch {
    return null;
  }
}
export function savePayToken(orderId: string, accessToken: string | null): void {
  try {
    if (accessToken) window.sessionStorage.setItem(slot(orderId), accessToken);
    else window.sessionStorage.removeItem(slot(orderId));
  } catch {
    /* sin almacenamiento: el QR sigue mientras la pantalla esté abierta */
  }
}
