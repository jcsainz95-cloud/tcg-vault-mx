/**
 * Servidor falso de «Acceso de lectura» (`docs/API_CONTRACT_LECTURA.md §3`, LEC-18). Solo lo importa
 * `lib/api/lectura.ts` (como `photo-mock.ts`), con `NEXT_PUBLIC_USE_MOCKS=true`. DTO según el contrato: lista SIN hash ni claro; el claro solo viaja en el alta.
 */
import { ApiClientError } from '../api-client';
import type { LecturaAccess, LecturaToken, LecturaTokenIssued } from './lectura';

function fail(status: number, code: string, message: string): never {
  throw new ApiClientError(status, { code, message });
}

const DAY = 86_400_000;
const MAX_ACTIVE = 3;
const iso = (ms: number) => new Date(ms).toISOString();

function seedTokens(): LecturaToken[] {
  const now = Date.now();
  return [
    { id: 'lec-1', label: 'Asistente (por caducar)', createdAt: iso(now - 345 * DAY), expiresAt: iso(now + 20 * DAY), revokedAt: null, lastUsedAt: iso(now - 2 * 3_600_000), status: 'active' },
    { id: 'lec-2', label: 'Asistente de prueba', createdAt: iso(now - 40 * DAY), expiresAt: iso(now + 325 * DAY), revokedAt: null, lastUsedAt: null, status: 'active' },
    { id: 'lec-0', label: 'Primer acceso', createdAt: iso(now - 200 * DAY), expiresAt: iso(now + 165 * DAY), revokedAt: iso(now - 100 * DAY), lastUsedAt: iso(now - 101 * DAY), status: 'revoked' },
  ];
}
let tokens: LecturaToken[] = seedTokens();
let seq = 2;

export function mockLecturaReset(): void {
  tokens = seedTokens();
  seq = 2;
}

function requireSuperAdmin() {
  if (typeof window !== 'undefined' && (window.localStorage.getItem('tcg.role') ?? 'super_admin') !== 'super_admin') fail(403, 'FORBIDDEN', 'Forbidden');
}

export function mockLecturaList(): { items: LecturaToken[] } {
  requireSuperAdmin();
  return { items: [...tokens].reverse() };
}

export function mockLecturaIssue(label: string): LecturaTokenIssued {
  requireSuperAdmin();
  const clean = label.trim();
  if (!clean || clean.length > 60) fail(422, 'VALIDATION_ERROR', 'label inválido');
  if (tokens.filter((t) => t.status === 'active').length >= MAX_ACTIVE) {
    fail(409, 'CONFLICT', 'Máximo de accesos activos');
  }
  const now = Date.now();
  const view: LecturaToken = { id: `lec-${++seq}`, label: clean, createdAt: iso(now), expiresAt: iso(now + 365 * DAY), revokedAt: null, lastUsedAt: null, status: 'active' };
  tokens = [...tokens, view];
  const rand = Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10)).join('');
  return { id: view.id, label: view.label, scope: 'finance-reader', expiresAt: view.expiresAt, token: `tcghr_${rand}` };
}

export function mockLecturaRevoke(id: string): LecturaToken {
  requireSuperAdmin();
  const cur = tokens.find((t) => t.id === id);
  if (!cur) fail(404, 'NOT_FOUND', 'Not found');
  if (cur.revokedAt) return cur;
  const next: LecturaToken = { ...cur, status: 'revoked', revokedAt: iso(Date.now()) };
  tokens = tokens.map((t) => (t.id === id ? next : t));
  return next;
}

export function mockLecturaAccesses(limit = 20): { items: LecturaAccess[] } {
  requireSuperAdmin();
  const now = Date.now();
  const rows: LecturaAccess[] = [
    { id: 'acc-3', tokenId: 'lec-1', tokenLabel: 'Asistente (por caducar)', route: '/lectura/ventas', period: '2026-12-01..2026-12-11', ip: '203.0.113.x', createdAt: iso(now - 2 * 3_600_000) },
    { id: 'acc-2', tokenId: 'lec-1', tokenLabel: 'Asistente (por caducar)', route: '/lectura/finanzas', period: '2026-11-01..2026-11-30', ip: '203.0.113.x', createdAt: iso(now - 26 * 3_600_000) },
    { id: 'acc-1', tokenId: 'lec-1', tokenLabel: 'Asistente (por caducar)', route: '/lectura/mas-vendido', period: '2026-11-01..2026-11-30', ip: '203.0.113.x', createdAt: iso(now - 50 * 3_600_000) },
  ];
  return { items: rows.slice(0, limit) };
}
