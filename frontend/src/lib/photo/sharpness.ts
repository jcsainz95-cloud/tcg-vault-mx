/**
 * §FOTO FT-17(a): nitidez medida EN EL CLIENTE antes de subir (varianza del Laplaciano sobre la imagen en gris a
 * 320 px de ancho). Función pura sobre píxeles; el dibujo en canvas vive aparte (`measureSharpness`).
 * FT-17/FT-A9 (anexo ababbb48): el cliente SOLO AVISA («Parece movida, ¿repetir?»), nunca bloquea: la foto se sube
 * igual y el bloqueo lo da el servidor con `retake`. Meta obligatoria: 0/28 buenas con aviso.
 * Medido en Chromium real (canvas 320 px) con las 61 fotos del piloto (750×1000): buenas 824–4 854, borrosas 631–1 552.
 * Con 1 100 ⇒ 2/28 buenas con aviso (incumple); con 800 ⇒ 0/28 buenas y 3/12 borrosas con aviso.
 */
export const SHARPNESS_WIDTH = 320;
export const SHARPNESS_THRESHOLD = 800;

/** RGBA → gris (Rec. 601) en `Float32Array`. */
export function toGray(rgba: ArrayLike<number>, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  for (let i = 0, p = 0; i < out.length; i += 1, p += 4) {
    out[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }
  return out;
}

/** Varianza del Laplaciano de 4 vecinos sobre el interior de la imagen. Más alto = más nítido. */
export function laplacianVariance(gray: Float32Array, width: number, height: number): number {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const v = gray[i - width] + gray[i + width] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
      sum += v;
      sumSq += v * v;
      n += 1;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

export function isBlurry(variance: number, threshold: number = SHARPNESS_THRESHOLD): boolean {
  return variance < threshold;
}

/** Dibuja la fuente a `SHARPNESS_WIDTH` de ancho y mide. Sin canvas (SSR/jsdom) ⇒ `null` (sin aviso). */
export function measureSharpness(source: CanvasImageSource, srcWidth: number, srcHeight: number): number | null {
  if (typeof document === 'undefined' || srcWidth <= 0 || srcHeight <= 0) return null;
  const w = Math.min(SHARPNESS_WIDTH, srcWidth);
  const h = Math.max(3, Math.round((srcHeight * w) / srcWidth));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, w, h);
  try {
    const { data } = ctx.getImageData(0, 0, w, h);
    return laplacianVariance(toGray(data, w, h), w, h);
  } catch {
    return null;
  }
}
