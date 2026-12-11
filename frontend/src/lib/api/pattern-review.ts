/**
 * §BALL (`API_CONTRACT_BALL.md` §5) — lista de revisión manual de versiones con patrón (Poké Ball, Master Ball…).
 * Solo `super_admin`. Nada se cambia solo: cada pieza se reclasifica a mano, con confirmación. Mocks en
 * `pattern-review-mock.ts` (solo con `NEXT_PUBLIC_USE_MOCKS=true`). El navegador no calcula precios: muestra los del servidor.
 */
import { apiRequest } from '../api-client';
import { config } from '../config';
import type { PatternReviewResponse, SetItemPatternRequest, SetItemPatternResponse } from '@/types/contract';
import * as mock from './pattern-review-mock';

const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCKS === 'true' && config.useMocks;

export interface PatternReviewQuery {
  /** Se manda tal cual lo ofrece el filtro de set (código del set). */
  setCode?: string;
  pattern?: string;
  cursor?: string | null;
  limit?: number;
}

export function getPatternReview(q: PatternReviewQuery = {}): Promise<PatternReviewResponse> {
  if (USE_MOCK) return mock.mockReview(q);
  return apiRequest<PatternReviewResponse>('/admin/inventory/pattern-review', {
    query: { setCode: q.setCode, pattern: q.pattern, cursor: q.cursor ?? undefined, limit: q.limit ?? 30 },
  });
}

export function setItemPattern(itemId: string, body: SetItemPatternRequest): Promise<SetItemPatternResponse> {
  if (USE_MOCK) return mock.mockSet(itemId, body);
  return apiRequest<SetItemPatternResponse>(`/admin/inventory/items/${encodeURIComponent(itemId)}/pattern`, { method: 'POST', body });
}
