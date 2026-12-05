/**
 * Cliente del MOSTRADOR del Card Show (API_CONTRACT §card-show, DECISIONES §CARDSHOW-MOSTRADOR).
 *
 * Sin sesión ni `api-client.ts`: el staff entra con un enlace secreto. El token viaja SOLO en la cabecera
 * `X-Mostrador-Token` (⛔ nunca en query, body ni log). 401 ⇒ enlace vencido/revocado.
 */
import { config } from './config';
import type { CardShowGame } from './card-show-api';

export type MostradorDay = 'sat' | 'sun';

export interface MostradorItem {
  id: string;
  playerName: string;
  game: CardShowGame;
  day: MostradorDay;
  status: 'pending' | 'confirmed' | 'waitlist' | 'checked_in';
  playerIdLast4: string | null;
  isMinor: boolean;
}

export interface MostradorSignupBody {
  game: CardShowGame;
  day: MostradorDay;
  playerName: string;
  playerId?: string;
  email: string;
  isMinor: boolean;
  guardianConsent?: boolean;
  consent: true;
}

export class MostradorApiError extends Error {
  status: number;
  code: string;
  existing?: MostradorItem;
  constructor(status: number, code: string, existing?: MostradorItem) {
    super(code);
    this.name = 'MostradorApiError';
    this.status = status;
    this.code = code;
    this.existing = existing;
  }
}

async function call<T>(token: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  if (config.useMocks) return mock<T>(path);
  const headers: Record<string, string> = { Accept: 'application/json', 'X-Mostrador-Token': token };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${config.apiBaseUrl}/card-show/mostrador${path}`, {
    method: init.method ?? 'GET',
    headers,
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (res.ok) return (await res.json().catch(() => ({}))) as T;
  const payload = (await res.json().catch(() => null)) as {
    error?: { code?: string; details?: { existing?: MostradorItem }; existing?: MostradorItem };
    existing?: MostradorItem;
  } | null;
  const code = res.status === 401 ? 'MOSTRADOR_LINK_INVALID' : (payload?.error?.code ?? 'ERROR');
  const existing = payload?.existing ?? payload?.error?.existing ?? payload?.error?.details?.existing;
  throw new MostradorApiError(res.status, code, existing);
}

function mock<T>(path: string): T {
  if (path.startsWith('/search')) return { items: [] } as T;
  if (path.startsWith('/visitors')) return { status: 'registered', lead: { name: 'Mock', email: 'mock@example.com', gameInterest: 'pokemon', isMinor: false } } as T;
  return { id: 'mock', status: 'checked_in' } as T;
}

export function searchMostrador(token: string, day: MostradorDay, q: string): Promise<{ items: MostradorItem[] }> {
  return call(token, `/search?day=${day}&q=${encodeURIComponent(q)}`);
}

export function arriveMostrador(token: string, id: string): Promise<{ id: string; status: 'checked_in' }> {
  return call(token, `/arrive/${encodeURIComponent(id)}`, { method: 'POST', body: {} });
}

export function createMostradorSignup(token: string, body: MostradorSignupBody): Promise<{ id: string; status: MostradorItem['status'] }> {
  return call(token, '/signups', { method: 'POST', body });
}

export interface MostradorVisitorBody {
  name: string;
  email: string;
  gameInterest: CardShowGame;
  isMinor: boolean;
  guardianConsent?: boolean;
  consent: true;
  /** Honeypot del autorregistro público: '' para personas. */
  website?: string;
}

export interface MostradorVisitorResult {
  status: 'registered' | 'already_registered';
  lead: { name: string; email: string; gameInterest: CardShowGame | null; isMinor?: boolean };
}

export function createMostradorVisitor(token: string, body: MostradorVisitorBody): Promise<MostradorVisitorResult> {
  return call(token, '/visitors', { method: 'POST', body });
}
