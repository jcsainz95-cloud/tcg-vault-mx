'use client';

/**
 * El QR se dibuja AQUÍ, desde el código que manda el servidor, con la librería que la tienda ya trae (`@zxing/library`):
 * sin imagen remota ni código en ninguna dirección salvo el fragmento (§CARDSHOW-BOLETOS §4, CSB-38).
 */
import { useEffect, useState } from 'react';
import type * as Zxing from '@zxing/library';
import { CARD_SHOW } from '@/content/card-show';

/** El contenido del QR (§4): la liga pública con el código en el fragmento. */
export const qrText = (code: string): string => `${CARD_SHOW.homeUrl}/card-show/boleto#${code}`;

/**
 * El lector de `@zxing` no localiza algunos QR aun siendo dibujos perfectos, y el comprador guarda una captura que ya no
 * cambia: se prueba cada [nivel de corrección, margen] y se dibuja el primero que se lee. Misma lista y MISMO ORDEN que el
 * servidor (`backend/src/modules/card-show/eventos/card-show-qr.util.ts`), para que el correo y la web coincidan.
 */
export const QR_ATTEMPTS = [
  ['M', 4],
  ['Q', 4],
  ['L', 4],
  ['M', 5],
  ['Q', 5],
  ['H', 4],
  ['M', 6],
] as const;

/** Píxeles por módulo con los que se prueba la lectura (los del servidor). */
const SCALE = 8;

function encode(z: typeof Zxing, text: string, level: string, margin: number): Zxing.BitMatrix {
  const hints = new Map<Zxing.EncodeHintType, unknown>([
    [z.EncodeHintType.ERROR_CORRECTION, level],
    [z.EncodeHintType.MARGIN, margin],
  ]);
  return new z.QRCodeWriter().encode(text, z.BarcodeFormat.QR_CODE, 0, 0, hints);
}

function readable(z: typeof Zxing, m: Zxing.BitMatrix, text: string): boolean {
  const side = m.getWidth() * SCALE;
  const pixels = new Uint8ClampedArray(side * side).fill(255);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) if (m.get(Math.floor(x / SCALE), Math.floor(y / SCALE))) pixels[y * side + x] = 0;
  }
  try {
    const source = new z.RGBLuminanceSource(pixels, side, side);
    return new z.QRCodeReader().decode(new z.BinaryBitmap(new z.HybridBinarizer(source))).getText() === text;
  } catch {
    return false;
  }
}

/** La primera variante legible; si ninguna lo fuera, la primera (nunca una pantalla sin QR). */
export function pickQr(z: typeof Zxing, text: string) {
  let chosen: { m: Zxing.BitMatrix; level: string; margin: number } | undefined;
  for (const [level, margin] of QR_ATTEMPTS) {
    const candidate = { m: encode(z, text, level, margin), level, margin };
    chosen ??= candidate;
    if (readable(z, candidate.m, text)) {
      chosen = candidate;
      break;
    }
  }
  const { m, level, margin } = chosen!;
  const size = m.getWidth();
  let path = '';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (m.get(x, y)) path += `M${x} ${y}h1v1h-1z`;
  return { size, path, level, margin };
}

export function QrCode({ code, label }: { code: string; label: string }) {
  return <QrImage text={qrText(code)} label={label} />;
}

/** El mismo dibujo para cualquier texto (el QR de pago de la puerta, §CARDSHOW-PUERTA §3). */
export function QrImage({ text, label }: { text: string; label: string }) {
  const [qr, setQr] = useState<{ size: number; path: string } | null>(null);
  useEffect(() => {
    let alive = true;
    void import('@zxing/library').then((z) => alive && setQr(pickQr(z, text)));
    return () => {
      alive = false;
    };
  }, [text]);
  // Siempre negro sobre blanco (no sigue el tema): es lo que un lector lee.
  if (!qr) return <div className="aspect-square w-full max-w-[280px] bg-[#fff]" aria-hidden="true" />;
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" className="aspect-square w-full max-w-[280px] bg-[#fff]">
      <path d={qr.path} fill="#000" />
    </svg>
  );
}
