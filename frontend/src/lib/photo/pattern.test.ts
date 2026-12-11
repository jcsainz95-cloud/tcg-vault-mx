/** §BALL-8/9 · alta por foto: la elección de versión es obligatoria y viaja explícita; el error del servidor se reconoce. */
import { describe, expect, it } from 'vitest';
import { buildPhotoBatchItem, type PhotoCandidate } from '@/lib/api/photo';
import { patternChoiceRequired, patternOptionsOf, findVersion, patternProductId, reverseNormalOffered } from './versions';
import { shotErrorReason } from './use-photo-shots';

const POKE = { code: 'poke_ball', label: 'Poke Ball Pattern' };
const cand: PhotoCandidate = {
  rank: 1, kind: 'single', cardId: 'c1', name: 'Noctowl', setName: 'PRE', setCode: 'PRE', number: '78', language: 'en', finish: 'reverse_holo',
  stampType: null, imageUrl: null, confidence: 90,
  versions: [
    { language: 'en', stampType: null, finish: 'reverse_holo', marketCents: 1600, buySuggestedCents: 1100 },
    { language: 'en', stampType: null, finish: 'reverse_holo', cardProductId: 7, pattern: POKE, marketCents: 8220, buySuggestedCents: 5700 },
  ],
};

describe('§BALL · foto', () => {
  it('con patrones y reverse la elección es obligatoria; con otro acabado o sin patrones, no', () => {
    expect(patternOptionsOf(cand)).toEqual([POKE]);
    expect(patternChoiceRequired(cand, 'reverse_holo')).toBe(true);
    expect(patternChoiceRequired(cand, 'holofoil')).toBe(false);
    expect(patternChoiceRequired({ ...cand, versions: [cand.versions![0]] }, 'reverse_holo')).toBe(false);
  });

  it('el mercado y el 70 % son los de la versión elegida (sin multiplicar)', () => {
    expect(findVersion(cand, { language: 'en', finish: 'reverse_holo', pattern: 'poke_ball' })?.marketCents).toBe(8220);
    expect(findVersion(cand, { language: 'en', finish: 'reverse_holo', pattern: null })?.marketCents).toBe(1600);
    expect(findVersion(cand, { language: 'en', finish: 'reverse_holo' })?.marketCents).toBe(1600);
  });

  it('`pattern:null` (reverse normal) viaja explícito; sin elegir, no viaja; con otro acabado, no viaja', () => {
    const base = { clientShotId: 's1', candidate: cand, quantity: 1, language: 'en', finish: 'reverse_holo' as const };
    expect('pattern' in buildPhotoBatchItem({ ...base, pattern: null })).toBe(true);
    expect(buildPhotoBatchItem({ ...base, pattern: null }).pattern).toBeNull();
    expect(buildPhotoBatchItem({ ...base, pattern: 'poke_ball', cardProductId: 7 }).pattern).toBe('poke_ball');
    expect('pattern' in buildPhotoBatchItem(base)).toBe(false);
    expect('pattern' in buildPhotoBatchItem({ ...base, finish: 'holofoil', pattern: 'poke_ball' })).toBe(false);
  });

  it('CF-2/CF-3: el producto de un patrón sale de `patternOptions`/`versions`; «Reverse normal» solo se quita con `false`', () => {
    expect(patternProductId(cand, 'poke_ball')).toBe(7);
    expect(patternProductId({ ...cand, patternOptions: [{ ...POKE, cardProductId: 99 }] }, 'poke_ball')).toBe(99);
    expect(patternProductId(cand, 'nope')).toBeUndefined();
    expect(reverseNormalOffered(cand)).toBe(true);
    expect(reverseNormalOffered({ ...cand, reverseNormal: true })).toBe(true);
    expect(reverseNormalOffered({ ...cand, reverseNormal: false })).toBe(false);
  });

  it('reconoce los 422 de patrón', () => {
    expect(shotErrorReason('PATTERN_CHOICE_REQUIRED')).toBe('patternRequired');
    expect(shotErrorReason('PATTERN_NOT_FOUND')).toBe('patternNotFound');
    expect(shotErrorReason('PATTERN_FINISH_MISMATCH')).toBe('patternMismatch');
  });
});
