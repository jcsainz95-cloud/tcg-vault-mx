import { isStableCapture, utcDayDiff } from '../src/common/robust-market';

describe('§FRENO-CADUCA — helpers puros', () => {
  it('estable: ≥ 2 días y todo dentro de ±10 % de la mediana (entero-exacto)', () => {
    expect(isStableCapture([14_000])).toBe(false);
    expect(isStableCapture([])).toBe(false);
    expect(isStableCapture([14_000, 14_000, 14_000])).toBe(true);
    expect(isStableCapture([7_040, 7_400, 7_760])).toBe(true); // el ruido real del Mewtwo
    expect(isStableCapture([14_000, 20_000])).toBe(false);
    expect(isStableCapture([1_000, 1_100, 900])).toBe(true); // borde exacto ±10 %
    expect(isStableCapture([1_000, 1_101, 900])).toBe(false);
    expect(isStableCapture([0, 0])).toBe(false);
    expect(isStableCapture([100.5, 100.5])).toBe(false); // ⛔ sin float
  });

  it('días UTC calendario', () => {
    expect(utcDayDiff(new Date('2026-12-13T23:59:59Z'), new Date('2026-12-14T00:00:01Z'))).toBe(1);
    expect(utcDayDiff(new Date('2026-12-13T00:00:00Z'), new Date('2026-12-16T23:59:59Z'))).toBe(3);
  });
});
