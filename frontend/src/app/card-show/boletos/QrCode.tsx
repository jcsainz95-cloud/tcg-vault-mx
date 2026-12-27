'use client';

/**
 * El QR se dibuja AQUÍ, desde el código que manda el servidor, con la librería que la tienda ya trae (`@zxing/library`):
 * sin imagen remota ni código en ninguna dirección salvo el fragmento (§CARDSHOW-BOLETOS §4, CSB-38).
 */
import { useEffect, useState } from 'react';
import { CARD_SHOW } from '@/content/card-show';

/** El contenido del QR (§4): la liga pública con el código en el fragmento. */
export const qrText = (code: string): string => `${CARD_SHOW.homeUrl}/card-show/boleto#${code}`;

async function matrix(text: string): Promise<{ size: number; path: string }> {
  const z = await import('@zxing/library');
  const hints = new Map();
  hints.set(z.EncodeHintType.ERROR_CORRECTION, 'M');
  hints.set(z.EncodeHintType.MARGIN, 4); // zona en blanco que exige la norma
  const m = new z.QRCodeWriter().encode(text, z.BarcodeFormat.QR_CODE, 0, 0, hints);
  const size = m.getWidth();
  let path = '';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (m.get(x, y)) path += `M${x} ${y}h1v1h-1z`;
  return { size, path };
}

export function QrCode({ code, label }: { code: string; label: string }) {
  const [qr, setQr] = useState<{ size: number; path: string } | null>(null);
  useEffect(() => {
    let alive = true;
    void matrix(qrText(code)).then((m) => alive && setQr(m));
    return () => {
      alive = false;
    };
  }, [code]);
  // Siempre negro sobre blanco (no sigue el tema): es lo que un lector lee.
  if (!qr) return <div className="aspect-square w-full max-w-[280px] bg-[#fff]" aria-hidden="true" />;
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" className="aspect-square w-full max-w-[280px] bg-[#fff]">
      <path d={qr.path} fill="#000" />
    </svg>
  );
}
