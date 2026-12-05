/** Registro público en sitio del Card Show (sin token). GET /card-show/registro/estado, POST /card-show/registro. */
import { config } from './config';
import type { MostradorVisitorBody, MostradorVisitorResult } from './card-show-mostrador-api';

export class RegistroApiError extends Error {
  status: number;
  code: string;
  field?: string;
  constructor(status: number, code: string, field?: string) {
    super(code);
    this.name = 'RegistroApiError';
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  if (config.useMocks) {
    if (path === '/estado') return { open: true } as T;
    const b = body as MostradorVisitorBody;
    return { status: 'registered', lead: { name: b.name, email: b.email, gameInterest: b.gameInterest, isMinor: b.isMinor } } as T;
  }
  const res = await fetch(`${config.apiBaseUrl}/card-show/registro${path === '/estado' ? '/estado' : ''}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    cache: 'no-store',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.ok) return (await res.json().catch(() => ({}))) as T;
  const payload = (await res.json().catch(() => null)) as { error?: { code?: string; field?: string; details?: { field?: string; fields?: string[] } } } | null;
  const d = payload?.error?.details;
  throw new RegistroApiError(res.status, payload?.error?.code ?? 'ERROR', payload?.error?.field ?? d?.field ?? d?.fields?.[0]);
}

export function getRegistroEstado(): Promise<{ open: boolean }> {
  return call('/estado');
}

export function createRegistroVisitor(body: MostradorVisitorBody): Promise<MostradorVisitorResult> {
  return call('', { website: '', ...body });
}
