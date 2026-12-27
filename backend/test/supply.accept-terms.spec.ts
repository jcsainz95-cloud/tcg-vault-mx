import { acceptTerms } from '../src/modules/supply/supply-pricing.service';

/** §PROVEEDORES-ANCLA §8: la función que comparten «Aceptar» y la lista del panel. Centavos MXN. */
const fixed = (cents: number) => ({ pctBps: null, fixedCents: cents });
const pct = { pctBps: 7000, fixedCents: null };
const decide = (...a: Parameters<typeof acceptTerms>) => {
  const t = acceptTerms(...a);
  return [t.unit, t.block?.code ?? null];
};

describe('§PROV — acceptTerms', () => {
  it('manda el precio vigente de la solicitud, no el de la oferta (mayor o menor)', () => {
    const price = { ref: 14832, cap: 14832, basis: 'checked' as const };
    expect(decide(fixed(14000), 10300, price)).toEqual([14000, null]);
    expect(decide(fixed(500), 10300, price)).toEqual([500, null]);
    expect(decide(pct, 500, price)).toEqual([10300, null]);
  });

  it('arriba del tope bloquea y aún dice qué precio tiene la solicitud', () => {
    expect(decide(fixed(20000), 10300, { ref: 14832, cap: 14832, basis: 'checked' })).toEqual([20000, 'ABOVE_CHECKED_CAP']);
    expect(decide(fixed(20000), 10300, { ref: 14832, cap: 14832, basis: 'market' })).toEqual([20000, 'ABOVE_MARKET_CAP']);
  });

  it('fuera de `market`, lo ofertado arriba del tope también bloquea; en `market` no', () => {
    expect(decide(fixed(500), 20000, { ref: 14832, cap: 14832, basis: 'checked' })).toEqual([500, 'ABOVE_CHECKED_CAP']);
    expect(decide(fixed(500), 20000, { ref: null, cap: 14832, basis: 'unchecked' })).toEqual([500, 'ABOVE_MARKET_CAP']);
    expect(decide(fixed(500), 20000, { ref: 14832, cap: 14832, basis: 'market' })).toEqual([500, null]);
  });

  it('por % sin base no hay precio que pagar', () => {
    expect(decide(pct, 10300, { ref: null, cap: 74160, basis: 'unchecked' })).toEqual([null, 'NO_CHECKED_PRICE']);
    expect(decide(pct, 10300, { ref: null, cap: null, basis: 'market' })).toEqual([null, 'NO_MARKET']);
  });
});
