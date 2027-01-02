/**
 * Rampa de un solo color de las matrices y del día×hora: cuánto `--color-data` se mezcla sobre blanco y si la cifra va en
 * blanco. Entre ~75 % y ~81 % ni la tinta ni el blanco llegan a 4.5:1, así que la rampa SALTA esa banda: tinta hasta 72 %
 * y blanco desde 84 % (AA en todo el recorrido; el candado está en `ramp.test.ts`).
 */
export function ramp(x: number): { pct: number; dark: boolean } {
  const raw = 5 + 75 * Math.min(1, Math.max(0, x));
  if (raw <= 72) return { pct: Math.round(raw), dark: false };
  return { pct: Math.round(84 + ((raw - 72) / 8) * 11), dark: true };
}

export const rampBackground = (pct: number) => `color-mix(in srgb, var(--color-data) ${pct}%, var(--color-panel))`;
