/**
 * La PUERTA del Card Show (E6), API_CONTRACT_CARDSHOW_PUERTA §2.1–§2.2: escanear, «Registrar entrada», buscar y el resumen
 * del día. Sin sesión: el personal entra con un enlace secreto cuyo token viaja SOLO en `X-Mostrador-Token` (nunca en query,
 * cuerpo ni log). El veredicto es del servidor; aquí no se decide quién entra.
 */
import { config } from '../config';

export const DOOR_RESULTS = [
  'ok',
  'already',
  'too_early',
  'used_up',
  'wrong_day',
  'not_paid',
  'void',
  'other_event',
  'unknown',
] as const;
export type DoorResult = (typeof DOOR_RESULTS)[number];
export type DoorKind = 'day' | 'pass';

export interface DoorCheck {
  result: DoorResult;
  kind: DoorKind | null;
  id: string | null;
  attendee: string | null;
  isMinor: boolean | null;
  number: string | null;
  tier: string | null;
  date: string | null;
  arrivedAt: string | null;
  opensFor: string | null;
  used: number | null;
  entries: number | null;
}

export interface DoorTicket {
  kind: DoorKind;
  id: string;
  attendee: string;
  isMinor: boolean;
  number: string;
  origin: 'online' | 'door';
  date: string | null;
  arrivedAt: string | null;
  used: number | null;
  entries: number | null;
}

export interface DoorSummary {
  event: { name: string } | null;
  day: { date: string; opensAt: string | null; closesAt: string | null } | null;
  sold: number;
  arrived: number;
  toArrive: number;
  passArrived: number;
  /** E7: boletos vendidos en la puerta y lo que se puede cobrar ahora (antes de E7: ceros y `false`). */
  door: { card: number; cash: number };
  cashCents: number;
  pendingCount: number;
  sells: { card: boolean; cash: boolean };
}

/** `offline`: no llegó respuesta (sin red o se agotó la espera); `link`: 401, el enlace ya no sirve. */
export type DoorErrorKind = 'offline' | 'link' | 'rate' | 'error';
export class DoorError extends Error {
  constructor(
    public kind: DoorErrorKind,
    /** `error.code` del servidor, si respondió con uno (`CS_SOLD_OUT`, `CS_ORDER_CLOSED`…). */
    public code: string | null = null,
    public details: Record<string, unknown> = {},
  ) {
    super(kind);
    this.name = 'DoorError';
  }
}

/** Con mala señal, una petición colgada no puede detener la fila. */
export const DOOR_TIMEOUT_MS = 10_000;

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const kindOf = (v: unknown): DoorKind | null => (v === 'day' || v === 'pass' ? v : null);
const day = (v: unknown): string | null => str(v)?.slice(0, 10) ?? null;

/** Un `result` que no se conoce es un ERROR, nunca un «Pasa» supuesto. */
export function parseDoorCheck(raw: unknown): DoorCheck {
  const r = rec(raw);
  const result = DOOR_RESULTS.find((x) => x === r.result);
  if (!result) throw new DoorError('error');
  return {
    result,
    kind: kindOf(r.kind),
    id: str(r.id),
    attendee: str(r.attendee),
    isMinor: typeof r.isMinor === 'boolean' ? r.isMinor : null,
    number: str(r.number),
    tier: str(r.tier),
    date: day(r.date),
    arrivedAt: str(r.arrivedAt),
    opensFor: str(r.opensFor),
    used: int(r.used),
    entries: int(r.entries),
  };
}

export function parseDoorTickets(raw: unknown): DoorTicket[] {
  const items = rec(raw).items;
  if (!Array.isArray(items)) throw new DoorError('error');
  return items.flatMap((x): DoorTicket[] => {
    const r = rec(x);
    const kind = kindOf(r.kind);
    const id = str(r.id);
    if (!kind || !id) return [];
    return [
      {
        kind,
        id,
        attendee: str(r.attendee) ?? '—',
        isMinor: r.isMinor === true,
        number: str(r.number) ?? '',
        origin: r.origin === 'door' ? 'door' : 'online',
        date: day(r.date),
        arrivedAt: str(r.arrivedAt),
        used: int(r.used),
        entries: int(r.entries),
      },
    ];
  });
}

export function parseDoorSummary(raw: unknown): DoorSummary {
  const r = rec(raw);
  const e = rec(r.event);
  const d = rec(r.day);
  const date = day(d.date);
  return {
    event: str(e.name) ? { name: str(e.name)! } : null,
    day: date ? { date, opensAt: str(d.opensAt), closesAt: str(d.closesAt) } : null,
    sold: int(r.sold) ?? 0,
    arrived: int(r.arrived) ?? 0,
    toArrive: int(r.toArrive) ?? 0,
    passArrived: int(r.passArrived) ?? 0,
    door: { card: int(rec(r.door).card) ?? 0, cash: int(rec(r.door).cash) ?? 0 },
    cashCents: int(r.cashCents) ?? 0,
    pendingCount: int(r.pendingCount) ?? 0,
    sells: { card: rec(r.sells).card === true, cash: rec(r.sells).cash === true },
  };
}

export async function doorCall(token: string, path: string, body?: unknown, signal?: AbortSignal): Promise<unknown> {
  if (config.useMocks) {
    const { mockDoor } = await import('./card-show-door.mock');
    return mockDoor(path, body);
  }
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), DOOR_TIMEOUT_MS);
  const cancel = () => abort.abort();
  signal?.addEventListener('abort', cancel);
  try {
    const headers: Record<string, string> = { Accept: 'application/json', 'X-Mostrador-Token': token };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${config.apiBaseUrl}/card-show/mostrador${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: abort.signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 401) throw new DoorError('link');
    if (!res.ok) {
      const error = rec(rec(await res.json().catch(() => null)).error);
      throw new DoorError(res.status === 429 ? 'rate' : 'error', str(error.code), rec(error.details));
    }
    // El cuerpo cortado a media descarga también es «sin conexión».
    return await res.json();
  } catch (e) {
    if (e instanceof DoorError) throw e;
    throw new DoorError(e instanceof SyntaxError ? 'error' : 'offline');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

export const getDoorSummary = async (token: string): Promise<DoorSummary> => parseDoorSummary(await doorCall(token, '/summary'));
/**
 * `attemptId` (§11.2): nuevo en cada lectura o toque y repetido SOLO por «Reintentar», para que quien acaba de entrar y
 * perdió la respuesta vea «Pasa» y no «Ya entró». Quien llama lo genera fuera de la petición que se repite.
 */
export const scanDoor = async (token: string, code: string, attemptId: string): Promise<DoorCheck> =>
  parseDoorCheck(await doorCall(token, '/scan', { code, attemptId }));
export const checkinDoor = async (token: string, kind: DoorKind, id: string, attemptId: string): Promise<DoorCheck> =>
  parseDoorCheck(await doorCall(token, '/checkin', { kind, id, attemptId }));
export const searchDoorTickets = async (token: string, q: string, signal?: AbortSignal): Promise<DoorTicket[]> =>
  parseDoorTickets(await doorCall(token, `/tickets?q=${encodeURIComponent(q)}`, undefined, signal));

/* ── El enlace guardado en este teléfono (§2.4) ───────────────────────────────────────────────────────────────────── */

const LINK_SLOT = 'cs-mostrador-link';

export function readDoorLink(): string | null {
  try {
    return window.localStorage.getItem(LINK_SLOT);
  } catch {
    return null;
  }
}
/** Se guarda SOLO tras validarlo contra el servidor. */
export function saveDoorLink(token: string): void {
  try {
    window.localStorage.setItem(LINK_SLOT, token);
  } catch {
    /* sin almacenamiento (navegación privada): el mostrador funciona igual; «Registrar entrada» no aparece */
  }
}
/** Borra el enlace guardado solo si es ESE (un enlace viejo abierto no tira el nuevo). */
export function forgetDoorLink(token: string): void {
  try {
    if (window.localStorage.getItem(LINK_SLOT) === token) window.localStorage.removeItem(LINK_SLOT);
  } catch {
    /* idem */
  }
}
