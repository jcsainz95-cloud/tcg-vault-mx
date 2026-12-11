import type { PhotoCandidate, PhotoCandidateVersion } from '@/lib/api/photo';

export interface VersionQuery {
  language: string;
  finish: string;
  cardProductId?: number;
}

/**
 * FT-3/FT-22: mercado y 70 % de la versión elegida, tomados de `Candidate.versions[]` (solo súper-admin).
 * Nunca multiplica: usa `buySuggestedCents` del servidor. `undefined` = el candidato no trae `versions`;
 * `null` = trae versiones pero la elegida no está (⇒ «sin mercado»).
 */
export function findVersion(c: PhotoCandidate, q: VersionQuery): PhotoCandidateVersion | null | undefined {
  if (!c.versions) return undefined;
  const lang = q.language === 'es' ? 'es' : 'en';
  const rows = c.versions.filter((v) => v.finish === q.finish);
  const hit =
    q.cardProductId !== undefined
      ? (rows.find((v) => v.language === lang && v.cardProductId === q.cardProductId) ??
        rows.find((v) => v.language === lang && v.stampType === 'league'))
      : (rows.find((v) => v.language === lang && v.cardProductId === undefined && !v.stampType) ??
        rows.find((v) => v.language === lang && (v.stampType ?? null) === (c.stampType ?? null) && v.cardProductId === undefined));
  return hit ?? null;
}
