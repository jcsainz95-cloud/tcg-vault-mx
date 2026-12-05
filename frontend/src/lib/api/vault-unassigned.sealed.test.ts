import { describe, expect, it } from 'vitest';
import { lineCardFacts } from './vault-unassigned';

describe('lineCardFacts · sellado', () => {
  it('detecta sellado por productType o isSealed y trae subtipo', () => {
    expect(lineCardFacts({ productType: 'sealed', sealedSubtype: 'etb', card: { name: 'X' } })).toMatchObject({ isSealed: true, sealedSubtype: 'etb' });
    expect(lineCardFacts({ isSealed: true }).isSealed).toBe(true);
    expect(lineCardFacts({ card: { name: 'Pikachu' } }).isSealed).toBe(false);
  });
});
