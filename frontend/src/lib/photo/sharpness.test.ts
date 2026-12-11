import { describe, expect, it } from 'vitest';
import { SHARPNESS_THRESHOLD, isBlurry, laplacianVariance, toGray } from './sharpness';

/** PRNG determinista para que el «piloto sintético» no cambie entre corridas. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const W = 320;
const H = 448;

/** Carta de mentira: bloques de contraste (texto/arte) sobre papel; `block` chico = detalle fino. */
function sharpCard(seed: number): Float32Array {
  const r = rng(seed);
  const g = new Float32Array(W * H).fill(220);
  const block = 3 + Math.floor(r() * 6);
  for (let by = 0; by < H; by += block) {
    for (let bx = 0; bx < W; bx += block) {
      if (r() < 0.35) {
        const v = r() < 0.5 ? 20 : 120;
        for (let y = by; y < Math.min(H, by + block); y += 1) for (let x = bx; x < Math.min(W, bx + block); x += 1) g[y * W + x] = v;
      }
    }
  }
  return g;
}

/** Movimiento/desenfoque: caja de radio `rad`, `passes` pasadas. */
function blur(src: Float32Array, rad: number, passes: number): Float32Array {
  let cur = src;
  for (let p = 0; p < passes; p += 1) {
    const out = new Float32Array(cur.length);
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        let sum = 0;
        let n = 0;
        for (let dy = -rad; dy <= rad; dy += 1) {
          for (let dx = -rad; dx <= rad; dx += 1) {
            const yy = y + dy;
            const xx = x + dx;
            if (yy >= 0 && yy < H && xx >= 0 && xx < W) {
              sum += cur[yy * W + xx];
              n += 1;
            }
          }
        }
        out[y * W + x] = sum / n;
      }
    }
    cur = out;
  }
  return cur;
}

describe('§FOTO FT-17(a) · nitidez en el cliente', () => {
  it('toGray pesa el verde más que el azul', () => {
    const g = toGray([0, 255, 0, 255, 0, 0, 255, 255], 2, 1);
    expect(g[0]).toBeGreaterThan(g[1]);
  });

  it('una imagen plana tiene varianza 0 y cuenta como movida', () => {
    const flat = new Float32Array(W * H).fill(128);
    expect(laplacianVariance(flat, W, H)).toBe(0);
    expect(isBlurry(0)).toBe(true);
  });

  it('piloto SINTÉTICO: 25 nítidas sobre el umbral y 12 movidas bajo el umbral (k/N)', () => {
    let sharpOk = 0;
    for (let i = 0; i < 25; i += 1) if (!isBlurry(laplacianVariance(sharpCard(100 + i), W, H))) sharpOk += 1;
    let blurOk = 0;
    for (let i = 0; i < 12; i += 1) {
      const blurred = blur(sharpCard(500 + i), 3 + (i % 3), 2);
      if (isBlurry(laplacianVariance(blurred, W, H))) blurOk += 1;
    }
    expect(sharpOk).toBe(25);
    expect(blurOk).toBe(12);
  });

  it('el umbral es una sola constante positiva y las buenas del piloto real (mín. 824) no avisan', () => {
    expect(SHARPNESS_THRESHOLD).toBeGreaterThan(0);
    expect(isBlurry(824)).toBe(false);
    expect(isBlurry(631)).toBe(true);
  });
});
