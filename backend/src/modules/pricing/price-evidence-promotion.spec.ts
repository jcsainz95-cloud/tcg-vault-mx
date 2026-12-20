import { coverageStreakStart, watchViolations } from './price-evidence-promotion';

describe('C2 racha de vigilancia que no cuenta por cobertura/base', () => {
  const m = (e: Record<string, string | null>) => new Map(Object.entries(e));
  it('1 día malo ⇒ sin racha; 2 días seguidos ⇒ la racha empieza el primero; una válida en medio la corta', () => {
    expect(coverageStreakStart(m({ '2026-12-10': 'cobertura_baja' }), '2026-12-10')).toBeNull();
    expect(coverageStreakStart(m({ '2026-12-09': 'sin_base', '2026-12-10': 'cobertura_baja' }), '2026-12-10')).toBe('2026-12-09');
    expect(coverageStreakStart(m({ '2026-12-08': 'cobertura_baja', '2026-12-09': 'sin_base', '2026-12-10': 'cobertura_baja' }), '2026-12-10')).toBe('2026-12-08');
    expect(coverageStreakStart(m({ '2026-12-08': 'cobertura_baja', '2026-12-09': null, '2026-12-10': 'cobertura_baja' }), '2026-12-10')).toBeNull();
  });
  it('un día con fusible o en otro modo no es una racha de cobertura', () => {
    expect(coverageStreakStart(m({ '2026-12-09': 'fusible', '2026-12-10': 'cobertura_baja' }), '2026-12-10')).toBeNull();
    expect(coverageStreakStart(m({ '2026-12-09': 'cobertura_baja', '2026-12-10': 'modo_off' }), '2026-12-10')).toBeNull();
  });
});

describe('A22(h) vigilancia con clase efectiva', () => {
  const row = (o: Record<string, unknown>) => ({ id: String(Math.random()), cardProductId: 'cp', finish: 'holofoil', marketUsdCents: 500_000, lowUsdCents: 6000, midUsdCents: 6000, highUsdCents: null, verdict: 'sin_respaldo', buyAnchorUsdCents: 6000, sellOwnAnchorUsdCents: 6000, ...o });
  const prismaOf = (rows: unknown[]) => ({ priceEvidence: { findMany: async () => rows } }) as never;
  it('una fila de corte sin high guardado NO cuenta como non_suspect_change; sí cuenta en cutRows y en el tope', async () => {
    const w = await watchViolations(prismaOf([row({})]), '2026-12-19', 150);
    expect(w.reasons).toEqual([]);
    expect(w.cutRows).toBe(1);
    expect((await watchViolations(prismaOf([row({}), row({})]), '2026-12-19', 1)).reasons).toContain('suspects_over_cap');
  });
  it('sigue contando emits_over_market (ancla sobre el market) y non_suspect_change para una fila de corte con high coherente', async () => {
    expect((await watchViolations(prismaOf([row({ sellOwnAnchorUsdCents: 999_999 })]), '2026-12-19', 150)).reasons).toContain('emits_over_market');
    expect((await watchViolations(prismaOf([row({ highUsdCents: 480_000 })]), '2026-12-19', 150)).reasons).toContain('non_suspect_change');
  });
});
