/**
 * §FOTO FT-26: la imagen que sale del navegador se re-codifica con canvas (lado largo ≤ 1280 px, JPEG ~0.8), lo que
 * elimina EXIF/GPS. Tope del servidor: 1.5 MB (campo `image`), así que si pesa más se reintenta más chico.
 */
export const PHOTO_MAX_SIDE = 1280;
export const PHOTO_QUALITY = 0.8;
export const PHOTO_MAX_BYTES = 1.5 * 1024 * 1024;

export function fitWithin(width: number, height: number, maxSide: number = PHOTO_MAX_SIDE): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= maxSide) return { width: Math.round(width), height: Math.round(height) };
  const k = maxSide / long;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/jpeg', quality);
  });
}

/** Re-codifica `source` como JPEG sin metadatos. Devuelve también el canvas reducido (para código de barras/nitidez). */
export async function downscaleToJpeg(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
): Promise<{ blob: Blob; canvas: HTMLCanvasElement }> {
  let side = PHOTO_MAX_SIDE;
  let quality = PHOTO_QUALITY;
  for (let attempt = 0; ; attempt += 1) {
    const { width, height } = fitWithin(srcWidth, srcHeight, side);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.drawImage(source, 0, 0, width, height);
    const blob = await toBlob(canvas, quality);
    if (blob.size <= PHOTO_MAX_BYTES || attempt >= 3) return { blob, canvas };
    side = Math.round(side * 0.8);
    quality = Math.max(0.5, quality - 0.1);
  }
}

/** Foto del input `capture` (archivo) → bitmap respetando la orientación EXIF (que luego se descarta al re-codificar). */
export async function bitmapFromFile(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}
