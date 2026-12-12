import type { PhotoCandidate, PhotoCandidateVersion } from '@/lib/api/photo';
import type { PatternDTO } from '@/types/contract';

export interface VersionQuery {
  language: string;
  finish: string;
  cardProductId?: number;
  /** §BALL: `string` = esa versión con patrón; `null`/`undefined` = reverse normal u otra sin patrón. */
  pattern?: string | null;
}

/** §BALL: versiones con patrón que ofrece la carta (de `patternOptions` y de `versions[].pattern`), sin repetir, en su orden. */
export function patternOptionsOf(c: Pick<PhotoCandidate, 'patternOptions' | 'versions'>): PatternDTO[] {
  const out = new Map<string, PatternDTO>();
  for (const p of c.patternOptions ?? []) out.set(p.code, p);
  for (const v of c.versions ?? []) if (v.pattern) out.set(v.pattern.code, v.pattern);
  return [...out.values()];
}

/** §BALL-3: ¿se ofrece «Reverse normal»? Solo `false` explícito la quita (ASC: 25 cartas con patrón y sin reverse base). */
export function reverseNormalOffered(c: Pick<PhotoCandidate, 'reverseNormal'>): boolean {
  return c.reverseNormal !== false;
}

/** §BALL-2: `cardProductId` del producto de un patrón (de `patternOptions[]` o, si no, de `versions[]`); el cotizador manda ESTE, nunca el código. */
export function patternProductId(c: Pick<PhotoCandidate, 'patternOptions' | 'versions'>, code: string): number | undefined {
  const o = c.patternOptions?.find((p) => p.code === code);
  if (o) return o.cardProductId;
  return c.versions?.find((v) => v.pattern?.code === code)?.cardProductId;
}

/** §BALL-9: con acabado reverse y alguna versión con patrón, hay que elegir (no hay predeterminado). */
export function patternChoiceRequired(c: Pick<PhotoCandidate, 'kind' | 'patternOptions' | 'versions'>, finish: string): boolean {
  return c.kind === 'single' && finish === 'reverse_holo' && patternOptionsOf(c).length > 0;
}

/**
 * FT-3/FT-22: mercado y 70 % de la versión elegida, tomados de `Candidate.versions[]` (solo súper-admin).
 * Nunca multiplica: usa `buySuggestedCents` del servidor. `undefined` = el candidato no trae `versions`;
 * `null` = trae versiones pero la elegida no está (⇒ «sin mercado»).
 */
export function findVersion(c: PhotoCandidate, q: VersionQuery): PhotoCandidateVersion | null | undefined {
  if (!c.versions) return undefined;
  const lang = q.language === 'es' ? 'es' : 'en';
  const wanted = q.pattern ?? null;
  const rows = c.versions.filter((v) => v.finish === q.finish && (v.pattern?.code ?? null) === wanted);
  // §BALL: una versión con patrón se identifica por su código (el servidor resuelve el `cardProductId` del producto).
  const hit =
    wanted !== null
      ? rows.find((v) => v.language === lang)
      : q.cardProductId !== undefined
      ? (rows.find((v) => v.language === lang && v.cardProductId === q.cardProductId) ??
        rows.find((v) => v.language === lang && v.stampType === 'league'))
      : (rows.find((v) => v.language === lang && v.cardProductId === undefined && !v.stampType) ??
        rows.find((v) => v.language === lang && (v.stampType ?? null) === (c.stampType ?? null) && v.cardProductId === undefined));
  return hit ?? null;
}
