import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ramp } from './ramp';

/** El contraste se mide con los colores de `globals.css`: si cambia un token, la prueba lo ve. */
const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');
const token = (name: string): number[] => {
  const v = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6}|var\\(--([\\w-]+)\\))`).exec(css);
  if (!v) throw new Error(name);
  if (v[2]) return token(v[2]);
  return [1, 3, 5].map((i) => parseInt(v[1].substring(i, i + 2), 16));
};
const lum = (c: number[]) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('rampa de matrices y día×hora', () => {
  const data = token('color-data');
  const panel = token('color-panel');
  const ink = token('color-text');

  it('la cifra llega a 4.5:1 en todo el recorrido y más alto nunca es más claro', () => {
    let last = 0;
    for (let i = 0; i <= 1000; i++) {
      const { pct, dark } = ramp(i / 1000);
      const bg = data.map((d, k) => (d * pct + panel[k] * (100 - pct)) / 100);
      expect(contrast(dark ? [255, 255, 255] : ink, bg), `x=${i / 1000} (${pct} %)`).toBeGreaterThanOrEqual(4.5);
      expect(pct).toBeGreaterThanOrEqual(last);
      last = pct;
    }
  });
});
