import { suggestedBountyPriceCents } from '../src/modules/pricing/bounty-suggested-price';
import { isBountyEffective } from '../src/common/pricing-curve';
import { bountyPayoutCents } from '../src/common/money';

/** §BOUNTY-SUGERENCIAS §2 y criterio 4 — el precio sugerido (centavos enteros). */
describe('suggestedBountyPriceCents', () => {
  it.each([
    [6000, 10000, 8000],
    [6001, 10000, 8100],
    [9990, 10000, 10000],
  ])('criterio 4: T=%i, M=%i ⇒ %i', (t, m, expected) => {
    expect(suggestedBountyPriceCents(t, m)).toBe(expected);
  });

  it('barrido: siempre entero, > T, ≤ M, pasa el gate del alta y se paga completo', () => {
    const bad: string[] = [];
    const markets = [1, 2, 99, 100, 101, 199, 200, 201, 999, 1000, 1001, 9999, 10000, 10001, 54321, 100000, 2147483647];
    let n = 0;
    for (const m of markets) {
      const step = Math.max(1, Math.floor(m / 997));
      for (let t = 0; t < m; t += step) {
        for (const tt of [t, m - 1]) {
          n++;
          const p = suggestedBountyPriceCents(tt, m);
          if (p === null || !Number.isInteger(p) || !(p > tt) || !(p <= m) || !isBountyEffective(p, tt, m) || bountyPayoutCents(p, m) !== p) {
            bad.push(`T=${tt} M=${m} ⇒ ${p}`);
          }
        }
      }
    }
    expect(n).toBeGreaterThan(10000);
    expect(bad.slice(0, 5)).toEqual([]);
  });

  it.each([
    [10000, 10000],
    [10001, 10000],
    [0, 0],
    [1.5, 100],
    [10, 100.5],
    [-1, 100],
    [Number.NaN, 100],
  ])('sin sugerencia: T=%p, M=%p ⇒ null', (t, m) => {
    expect(suggestedBountyPriceCents(t, m)).toBeNull();
  });
});
