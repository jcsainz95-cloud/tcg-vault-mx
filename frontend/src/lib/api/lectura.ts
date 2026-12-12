/**
 * «Acceso de lectura» (`docs/API_CONTRACT_LECTURA.md §3`, solo `super_admin`). Rutas de SESIÓN del panel.
 * ⛔ El claro del token (`issueLecturaToken`) se devuelve al llamador y NADA de aquí lo guarda.
 */
import { apiRequest } from '../api-client';
import { config } from '../config';
import * as mock from './lectura-mock';

const MOCKS_BUILD = process.env.NEXT_PUBLIC_USE_MOCKS === 'true';

export type LecturaTokenStatus = 'active' | 'revoked' | 'expired';
/** `GET /admin/lectura/tokens` — sin hash ni claro. */
export interface LecturaToken {
  id: string;
  label: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  status: LecturaTokenStatus;
}
/** `POST /admin/lectura/tokens` → 201; `token` solo aquí, una vez. */
export interface LecturaTokenIssued {
  id: string;
  label: string;
  scope: string;
  expiresAt: string;
  token: string;
}
/** `GET /admin/lectura/accesos` — IP ya truncada por el servidor. */
export interface LecturaAccess {
  tokenId: string | null;
  label: string | null;
  /** Corto: `ventas`, `finanzas`, `mas-vendido`… */
  route: string | null;
  period: string | null;
  ip: string | null;
  createdAt: string;
}

async function mocked<T>(fn: () => T): Promise<T> {
  await new Promise((r) => setTimeout(r, 60));
  return fn();
}
const isMock = () => MOCKS_BUILD && config.useMocks;

export function listLecturaTokens(): Promise<{ items: LecturaToken[] }> {
  if (!isMock()) return apiRequest<{ items: LecturaToken[] }>('/admin/lectura/tokens');
  return mocked(() => mock.mockLecturaList());
}
export function issueLecturaToken(label: string): Promise<LecturaTokenIssued> {
  if (!isMock()) return apiRequest<LecturaTokenIssued>('/admin/lectura/tokens', { method: 'POST', body: { label } });
  return mocked(() => mock.mockLecturaIssue(label));
}
export function revokeLecturaToken(id: string): Promise<LecturaToken> {
  if (!isMock()) return apiRequest<LecturaToken>(`/admin/lectura/tokens/${encodeURIComponent(id)}/revoke`, { method: 'POST' });
  return mocked(() => mock.mockLecturaRevoke(id));
}
export function listLecturaAccesses(limit = 20): Promise<{ items: LecturaAccess[] }> {
  if (!isMock()) return apiRequest<{ items: LecturaAccess[] }>('/admin/lectura/accesos', { query: { limit: String(limit) } });
  return mocked(() => mock.mockLecturaAccesses(limit));
}
