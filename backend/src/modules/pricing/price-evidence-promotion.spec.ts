import { coverageStreakStart } from './price-evidence-promotion';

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
