import { acceptDecision, acceptTerms } from '../src/modules/supply/supply-pricing.service';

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

describe('§PROV — acceptDecision: el orden de §8 (criterio 19)', () => {
  const NOW = new Date('2030-01-10T12:00:00Z');
  const later = new Date(NOW.getTime() + 1);
  const earlier = new Date(NOW.getTime() - 1);
  const live = { pctBps: null, fixedCents: 14000, status: 'open' as const, qtyWanted: 3, qtyReserved: 1, expiresAt: later };
  const open = { unitCents: 10300, qty: 2, expiresAt: later };
  const price = { ref: 14832, cap: 14832, basis: 'checked' as const };
  const run = (req: Partial<Parameters<typeof acceptDecision>[0]> = {}, offer: Partial<typeof open> = {}, p: Parameters<typeof acceptDecision>[2] = price) => {
    const t = acceptDecision({ ...live, ...req }, { ...open, ...offer }, p, NOW);
    return [t.block?.code ?? null, t.block?.getStatus() ?? null, t.unit];
  };
  const above = { fixedCents: 20000 };

  it('todo cabe: sin bloqueo (las piezas abiertas justas bastan)', () => {
    expect(run()).toEqual([null, null, 14000]);
  });

  it('1.º `OFFER_EXPIRED`: en su fecha exacta ya venció; gana a todo lo demás', () => {
    expect(run({}, { expiresAt: NOW })).toEqual(['OFFER_EXPIRED', 410, 14000]);
    expect(run({ ...above, status: 'expired', qtyReserved: 3, expiresAt: earlier }, { expiresAt: earlier })).toEqual(['OFFER_EXPIRED', 410, 20000]);
  });

  it('2.º `INVALID_STATE`: solicitud vencida o cerrada, barrida o no; gana a cubierta y a precio', () => {
    for (const req of [{ expiresAt: NOW }, { status: 'expired' as const }, { status: 'closed' as const }]) {
      expect(run({ ...above, qtyReserved: 3, ...req })).toEqual(['INVALID_STATE', 409, 20000]);
    }
  });

  it('3.º `COVERED`: cubierta o con menos piezas abiertas que la oferta; gana a precio', () => {
    expect(run({ ...above, qtyReserved: 2 })).toEqual(['COVERED', 409, 20000]);
    expect(run({ ...above, status: 'filled', qtyReserved: 3 })).toEqual(['COVERED', 409, 20000]);
    expect(run({ status: 'filled', qtyReserved: 0 })).toEqual(['COVERED', 409, 14000]);
  });

  it('4.º el precio (`ABOVE_*`, `NO_*`) solo cuando el estado deja aceptar', () => {
    expect(run(above)).toEqual(['ABOVE_CHECKED_CAP', 422, 20000]);
    expect(run({ pctBps: 7000, fixedCents: null }, {}, { ref: null, cap: null, basis: 'market' })).toEqual(['NO_MARKET', 422, null]);
    expect(run({ pctBps: 7000, fixedCents: null, qtyReserved: 3 }, {}, { ref: null, cap: null, basis: 'market' })).toEqual(['COVERED', 409, null]);
  });
});
