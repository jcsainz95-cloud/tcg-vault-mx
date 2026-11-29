import { describe, it, expect } from 'vitest';
import { hasTwoPrices } from './QuoterPickButtons';

/** M-4: la pista «Toca el precio…» y los botones usan LA MISMA regla (`hasTwoPrices`). */
const q = (over: Record<string, unknown>) =>
  ({ status: 'cotizada', quotedPriceCents: 5000, spanishEligible: true, offers: { en: 5000, es: 4250 }, ...over }) as never;

describe('hasTwoPrices', () => {
  it('dial apagado, no elegible o sin cifra en español: falso', () => {
    expect(hasTwoPrices(q({}), false)).toBe(false);
    expect(hasTwoPrices(q({ spanishEligible: false }), true)).toBe(false);
    expect(hasTwoPrices(q({ offers: { en: 5000, es: null } }), true)).toBe(false);
  });
  it('precio pendiente o sin precio en inglés: falso (antes la pista decía sí y no había botones)', () => {
    expect(hasTwoPrices(q({ status: 'precio_pendiente' }), true)).toBe(false);
    expect(hasTwoPrices(q({ quotedPriceCents: null }), true)).toBe(false);
  });
  it('dial encendido, elegible y con las dos cifras: verdadero', () => {
    expect(hasTwoPrices(q({}), true)).toBe(true);
  });
});
