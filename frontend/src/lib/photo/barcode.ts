/**
 * §FOTO FT-19: código de barras del sellado leído EN EL NAVEGADOR. Primero `BarcodeDetector` nativo (Chrome/Android,
 * sin peso); si no existe, `@zxing/library` (MIT, JS puro) cargada de forma perezosa — solo se descarga cuando el
 * operador fotografía un sellado en un navegador sin API nativa.
 * Por qué NO `zxing-wasm`: necesita `'wasm-unsafe-eval'` en `script-src` (abrir la CSP) y un .wasm de ~1 MB servido por
 * nosotros; la versión JS se carga sin tocar la CSP.
 */
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

/** 8-14 dígitos (el contrato); lo demás se descarta. */
export function normalizeBarcode(raw: string | null | undefined): string | null {
  const digits = (raw ?? '').replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 14 ? digits : null;
}

interface NativeDetector {
  detect(src: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
type NativeCtor = (new (opts: { formats: string[] }) => NativeDetector) & { getSupportedFormats?: () => Promise<string[]> };

async function viaNative(canvas: HTMLCanvasElement): Promise<string | null | undefined> {
  const Ctor = (globalThis as { BarcodeDetector?: NativeCtor }).BarcodeDetector;
  if (!Ctor) return undefined;
  try {
    const found = await new Ctor({ formats: FORMATS }).detect(canvas);
    return normalizeBarcode(found[0]?.rawValue);
  } catch {
    return undefined;
  }
}

async function viaZxing(canvas: HTMLCanvasElement): Promise<string | null> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width < 8 || canvas.height < 8) return null;
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const gray = new Uint8ClampedArray(canvas.width * canvas.height);
  for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) gray[i] = (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000;
  const z = await import('@zxing/library');
  const hints = new Map<number, unknown>([
    [z.DecodeHintType.POSSIBLE_FORMATS, [z.BarcodeFormat.EAN_13, z.BarcodeFormat.EAN_8, z.BarcodeFormat.UPC_A, z.BarcodeFormat.UPC_E]],
    [z.DecodeHintType.TRY_HARDER, true],
  ]);
  const reader = new z.MultiFormatReader();
  reader.setHints(hints as Map<import('@zxing/library').DecodeHintType, unknown>);
  try {
    const bitmap = new z.BinaryBitmap(new z.HybridBinarizer(new z.RGBLuminanceSource(gray, canvas.width, canvas.height)));
    return normalizeBarcode(reader.decode(bitmap).getText());
  } catch {
    return null; // NotFoundException: la foto no trae barras legibles
  }
}

/** `null` = sin código legible (no es error: el servidor cae a la lectura por IA). */
export async function detectBarcode(canvas: HTMLCanvasElement, opts: { allowFallback?: boolean } = {}): Promise<string | null> {
  const native = await viaNative(canvas);
  if (native !== undefined) return native;
  // El respaldo JS solo se descarga si el operador dijo «Sellado» (en «Auto» no se paga ese peso por cada foto).
  return opts.allowFallback ? viaZxing(canvas) : null;
}
