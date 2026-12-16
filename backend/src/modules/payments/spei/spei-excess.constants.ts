/**
 * Dominios de `GET /admin/spei-excesses` (C-EQ-1, API_CONTRACT_SPEI_EXCEDENTE §3). `SpeiExcess.status`/`reason` son `String` en el
 * schema (no hay enum Prisma), así que ESTA es la única fuente: controlador, servicio y canario `enum-query-axes` la importan.
 */
export const SPEI_EXCESS_STATUSES = ['open', 'resolved', 'returned', 'transferred'] as const;
/** `status` del query: los estados + `all` (explícito; ausente o vacío ⇒ `open`). */
export const SPEI_EXCESS_STATUS_FILTERS = [...SPEI_EXCESS_STATUSES, 'all'] as const;
export const SPEI_EXCESS_REASONS = ['excess', 'partial_expired', 'late', 'orphan'] as const;
