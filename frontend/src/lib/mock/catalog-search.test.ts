import { describe, it, expect } from 'vitest';
import { mockCardMatchesQuery } from './catalog-search';

const noctowl = { name: 'Noctowl', number: '78', setPtcgoCode: 'PRE' };

describe('mock de `q`: nombre, número y código impreso', () => {
  it.each(['noct', '78', '078', 'PRE 078', 'pre 78', 'PRE-078', 'PRE078'])('«%s» casa', (q) => {
    expect(mockCardMatchesQuery(noctowl, q)).toBe(true);
  });
  it.each(['Pikachu', '79', 'TWM 078', 'PRE 079'])('«%s» no casa', (q) => {
    expect(mockCardMatchesQuery(noctowl, q)).toBe(false);
  });
});
