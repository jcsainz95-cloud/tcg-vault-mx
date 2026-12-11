import { describe, expect, it } from 'vitest';
import type { PhotoCandidate } from '@/lib/api/photo';
import { findVersion } from './versions';

const base: PhotoCandidate = {
  rank: 1, kind: 'single', name: 'X', setName: 'S', setCode: 'S', number: '1', language: 'en', finish: 'holofoil', stampType: null, imageUrl: null, confidence: 90,
  versions: [
    { language: 'en', stampType: null, finish: 'holofoil', marketCents: 100000, buySuggestedCents: 70000 },
    { language: 'es', stampType: null, finish: 'holofoil', marketCents: null, buySuggestedCents: null },
    { language: 'en', stampType: 'league', finish: 'holofoil', cardProductId: 9, marketCents: 100000, buySuggestedCents: 70000 },
    { language: 'es', stampType: 'league', finish: 'holofoil', cardProductId: 9, marketCents: 5000, buySuggestedCents: 3500 },
  ],
};

describe('findVersion (FT-3)', () => {
  it('toma la fila del servidor sin multiplicar', () => {
    expect(findVersion(base, { language: 'en', finish: 'holofoil' })?.buySuggestedCents).toBe(70000);
  });
  it('versión con mercado null se devuelve tal cual', () => {
    expect(findVersion(base, { language: 'es', finish: 'holofoil' })?.marketCents).toBeNull();
  });
  it('liga por cardProductId', () => {
    expect(findVersion(base, { language: 'es', finish: 'holofoil', cardProductId: 9 })?.marketCents).toBe(5000);
  });
  it('liga ES con mismo cardProductId que EN ⇒ fila del idioma (750/525 caso)', () => {
    expect(findVersion(base, { language: 'es', finish: 'holofoil', cardProductId: 9 })?.buySuggestedCents).toBe(3500);
    expect(findVersion(base, { language: 'en', finish: 'holofoil', cardProductId: 9 })?.buySuggestedCents).toBe(70000);
  });
  it('versión ausente = null; sin versions = undefined', () => {
    expect(findVersion(base, { language: 'en', finish: 'normal' })).toBeNull();
    expect(findVersion({ ...base, versions: undefined }, { language: 'en', finish: 'normal' })).toBeUndefined();
  });
});
