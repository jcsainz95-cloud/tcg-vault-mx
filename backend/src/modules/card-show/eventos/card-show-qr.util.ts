/**
 * card-show-qr.util.ts — §CARDSHOW-BOLETOS §4: el QR del boleto, hecho en casa (`@zxing/library` + `sharp`), sin terceros ni
 * imagen remota y sin guardarlo. Contiene SOLO `https://tcghunt.mx/card-show/boleto#<código>` (el fragmento no llega a logs).
 */
import {
  BarcodeFormat,
  BinaryBitmap,
  BitMatrix,
  EncodeHintType,
  HybridBinarizer,
  QRCodeDecoderErrorCorrectionLevel as Level,
  QRCodeReader,
  QRCodeWriter,
  RGBLuminanceSource,
} from '@zxing/library';
import sharp from 'sharp';

const QR_BASE = 'https://tcghunt.mx/card-show/boleto#';
/** Píxeles por módulo. */
const SCALE = 8;
/**
 * El lector de `@zxing` (el de la tienda) no localiza algunos QR aun siendo imágenes perfectas (medido: ~5 % con el primer
 * intento). Se prueba cada combinación y se manda la primera que él mismo lee; es determinista para un mismo código.
 */
const ATTEMPTS: readonly [Level, number][] = [
  [Level.M, 4],
  [Level.Q, 4],
  [Level.L, 4],
  [Level.M, 5],
  [Level.Q, 5],
  [Level.H, 4],
  [Level.M, 6],
];

export const ticketQrUrl = (code: string): string => `${QR_BASE}${code}`;

function render(text: string, level: Level, margin: number): { pixels: Uint8ClampedArray; side: number } {
  const hints = new Map<EncodeHintType, unknown>([
    [EncodeHintType.MARGIN, margin],
    [EncodeHintType.ERROR_CORRECTION, level],
  ]);
  const matrix: BitMatrix = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 1, 1, hints);
  const side = matrix.getWidth() * SCALE;
  const pixels = new Uint8ClampedArray(side * side).fill(255);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) if (matrix.get(Math.floor(x / SCALE), Math.floor(y / SCALE))) pixels[y * side + x] = 0;
  }
  return { pixels, side };
}

function readable(img: { pixels: Uint8ClampedArray; side: number }, text: string): boolean {
  try {
    const source = new RGBLuminanceSource(img.pixels, img.side, img.side);
    return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(source))).getText() === text;
  } catch {
    return false;
  }
}

/**
 * `readable: false` (CSB-54): ninguna variante se leyó de vuelta. El PNG es el de la primera y se manda igual (el código es
 * determinista: reintentar no cambia nada); quien lo envía lo deja en el registro.
 */
export async function ticketQrPng(code: string): Promise<{ png: Buffer; readable: boolean }> {
  const url = ticketQrUrl(code);
  let chosen: { pixels: Uint8ClampedArray; side: number } | undefined;
  let ok = false;
  for (const [level, margin] of ATTEMPTS) {
    const img = render(url, level, margin);
    chosen ??= img;
    if (readable(img, url)) {
      chosen = img;
      ok = true;
      break;
    }
  }
  const { pixels, side } = chosen as { pixels: Uint8ClampedArray; side: number };
  const png = await sharp(Buffer.from(pixels.buffer), { raw: { width: side, height: side, channels: 1 } })
    .png({ compressionLevel: 9, palette: true, colours: 2 })
    .toBuffer();
  return { png, readable: ok };
}

/** `qr-<n>-<nombre>-<día|pase>.png`: del nombre solo letras y números sin acento, separados por guion. */
export function qrFilename(n: number, name: string, tail: string): string {
  const safe = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');
  return `qr-${n}-${safe || 'boleto'}-${tail}.png`;
}
