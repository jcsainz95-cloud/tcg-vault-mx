/**
 * §CARDSHOW-BOLETOS CSB-38: el QR de «mis boletos» se lee siempre. Se dibuja la primera variante (misma lista y orden que
 * el servidor) que el lector de `@zxing/library` lee de vuelta a la liga exacta.
 */
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import * as zxing from '@zxing/library';
import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from '@zxing/library';
import { QR_ATTEMPTS, QrCode, pickQr, qrText } from './QrCode';

/** Códigos con la forma real (contrato §4: HMAC-SHA256 recortado a 128 bits, base64url) y semilla fija. */
const CODES = Array.from({ length: 2000 }, (_, i) => createHmac('sha256', 'semilla-fija-csb38').update(String(i)).digest().subarray(0, 16).toString('base64url'));

/** Lee el dibujo (el `path` del SVG) como imagen, a 8 píxeles por módulo como el servidor. */
function decodes(size: number, path: string, text: string): boolean {
  const scale = 8;
  const w = size * scale;
  const px = new Uint8ClampedArray(w * w).fill(255);
  for (const [, x, y] of path.matchAll(/M(\d+) (\d+)/g)) {
    for (let dy = 0; dy < scale; dy++) px.fill(0, (Number(y) * scale + dy) * w + Number(x) * scale, (Number(y) * scale + dy) * w + (Number(x) + 1) * scale);
  }
  try {
    return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(px, w, w)))).getText() === text;
  } catch {
    return false;
  }
}

/** El dibujo de antes: nivel M y margen 4 fijos. */
function fixedM4(text: string): { size: number; path: string } {
  const hints = new Map<zxing.EncodeHintType, unknown>([
    [zxing.EncodeHintType.ERROR_CORRECTION, 'M'],
    [zxing.EncodeHintType.MARGIN, 4],
  ]);
  const m = new zxing.QRCodeWriter().encode(text, zxing.BarcodeFormat.QR_CODE, 0, 0, hints);
  let path = '';
  for (let y = 0; y < m.getWidth(); y++) for (let x = 0; x < m.getWidth(); x++) if (m.get(x, y)) path += `M${x} ${y}h1v1h-1z`;
  return { size: m.getWidth(), path };
}

/** Los códigos que M/4 fijo deja sin leer. */
const unreadableAtM4 = () => CODES.filter((c) => !decodes(fixedM4(qrText(c)).size, fixedM4(qrText(c)).path, qrText(c)));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('QR de «mis boletos» (CSB-38)', () => {
  it('2000 de 2000 códigos se leen de vuelta a la liga exacta', () => {
    const bad = CODES.filter((c) => {
      const qr = pickQr(zxing, qrText(c));
      return !decodes(qr.size, qr.path, qrText(c));
    });
    expect(bad.length).toBe(0);
  }, 180_000);

  it('control: con M y margen 4 fijos hay códigos que el lector no lee, y la pantalla dibuja otra variante que sí', async () => {
    const bad = unreadableAtM4();
    expect(bad.length).toBeGreaterThan(0);
    render(<QrCode code={bad[0]} label="QR de prueba" />);
    const svg = await screen.findByRole('img', { name: 'QR de prueba' });
    const size = Number(svg.getAttribute('viewBox')!.split(' ')[2]);
    expect(decodes(size, svg.querySelector('path')!.getAttribute('d')!, qrText(bad[0]))).toBe(true);
  }, 180_000);

  it('misma lista y MISMO ORDEN de variantes que el servidor', () => {
    const server = readFileSync(resolve(__dirname, '../../../../../backend/src/modules/card-show/eventos/card-show-qr.util.ts'), 'utf8');
    const list = server.slice(server.indexOf('const ATTEMPTS'), server.indexOf('export const ticketQrUrl'));
    const variants = [...list.matchAll(/\[Level\.([LMQH]), (\d+)\]/g)].map(([, level, margin]) => [level, Number(margin)]);
    expect(variants.length).toBeGreaterThan(1);
    expect(QR_ATTEMPTS).toEqual(variants);
  });

  it('si ninguna variante se leyera, se dibuja igual la primera: nunca una pantalla sin QR', () => {
    vi.spyOn(zxing.QRCodeReader.prototype, 'decode').mockImplementation(() => {
      throw new Error('ilegible');
    });
    const text = qrText(CODES[0]);
    const qr = pickQr(zxing, text);
    expect([qr.level, qr.margin]).toEqual(['M', 4]);
    expect(qr.path).toBe(fixedM4(text).path);
  });
});
