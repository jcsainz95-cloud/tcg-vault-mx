/**
 * Leer el QR con `@zxing/library` (§2.4: cámara trasera, intenta con cada cuadro) y decidir qué se le manda al servidor
 * (§2.1: SOLO lo que va tras `#` en la liga del boleto).
 */
import type * as Zxing from '@zxing/library';
import { CARD_SHOW } from '@/content/card-show';

/** El código del boleto o pase: 128 bits en base64url. */
const CODE = /^[A-Za-z0-9_-]{22}$/;

/** `null` = no es la liga de un boleto ni un código ⇒ «No reconocido» sin llamar al servidor. */
export function codeFromQr(text: string): string | null {
  const raw = text.trim();
  if (CODE.test(raw)) return raw;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const home = new URL(CARD_SHOW.homeUrl).hostname;
  const ours = [home, `www.${home}`, typeof window === 'undefined' ? home : window.location.hostname];
  if (!ours.includes(url.hostname) || url.pathname !== '/card-show/boleto') return null;
  const code = url.hash.slice(1);
  return CODE.test(code) ? code : null;
}

/** Lado mayor con el que se analiza un cuadro: más no lee mejor y sí se arrastra en un teléfono modesto. */
export const FRAME_MAX = 800;

function luminance(rgba: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const gray = new Uint8ClampedArray(width * height);
  for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) gray[i] = (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114) / 1000;
  return gray;
}

/** Dibuja `source` reducido a `max` y busca un QR. `null` = no hay. */
export function readQr(
  z: typeof Zxing,
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  width: number,
  height: number,
  max: number = FRAME_MAX,
): string | null {
  if (width < 8 || height < 8) return null;
  const scale = Math.min(1, max / Math.max(width, height));
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  try {
    const lum = new z.RGBLuminanceSource(luminance(data, canvas.width, canvas.height), canvas.width, canvas.height);
    const hints = new Map<Zxing.DecodeHintType, unknown>([[z.DecodeHintType.TRY_HARDER, true]]);
    return new z.QRCodeReader().decode(new z.BinaryBitmap(new z.HybridBinarizer(lum)), hints).getText();
  } catch {
    return null; // NotFoundException y parientes: este cuadro no trae un QR legible
  }
}

/** Una foto: se prueba a varios tamaños, porque el localizador falla a unos y no a otros. */
export async function readPhoto(file: Blob): Promise<string | null> {
  const [z, bitmap] = await Promise.all([import('@zxing/library'), createImageBitmap(file)]);
  const canvas = document.createElement('canvas');
  try {
    for (const max of [1000, 700, 1600, 480]) {
      const text = readQr(z, canvas, bitmap, bitmap.width, bitmap.height, max);
      if (text !== null) return text;
    }
    return null;
  } finally {
    bitmap.close?.();
  }
}
