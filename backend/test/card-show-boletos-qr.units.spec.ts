/**
 * card-show-boletos-qr.units.spec.ts — §CARDSHOW-BOLETOS §4 (CSB-38): el PNG del QR se genera en casa y se DECODIFICA a la URL
 * exacta; el nombre del adjunto va saneado.
 */
import { BinaryBitmap, DecodeHintType, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from '@zxing/library';
import sharp from 'sharp';
import { qrFilename, ticketQrPng, ticketQrUrl } from '../src/modules/card-show/eventos/card-show-qr.util';

async function decode(png: Buffer, pure: boolean): Promise<string | null> {
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  const lum = new Uint8ClampedArray(info.width * info.height);
  for (let i = 0; i < lum.length; i++) lum[i] = data[i * info.channels];
  const bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(lum, info.width, info.height)));
  try {
    return new QRCodeReader().decode(bitmap, pure ? new Map([[DecodeHintType.PURE_BARCODE, true]]) : undefined).getText();
  } catch {
    return null;
  }
}
/** Códigos fijos y repetibles (mismo tamaño que los reales: 128 bits en base64url). */
const fixedCode = (i: number): string => Buffer.from(`codigo-fijo-${String(i).padStart(4, '0')}`).toString('base64url').slice(0, 22);

describe('§CARDSHOW-BOLETOS §4 — QR del boleto', () => {
  it('la URL es la del contrato, con el código en el fragmento', () => {
    expect(ticketQrUrl('abc_DEF-123')).toBe('https://tcghunt.mx/card-show/boleto#abc_DEF-123');
  });

  it('CSB-38: el PNG se decodifica a la URL exacta; 200 de 200 con el lector por omisión (el de la puerta)', async () => {
    const bad: number[] = [];
    for (let i = 0; i < 200; i++) {
      const { png, readable } = await ticketQrPng(fixedCode(i));
      expect(readable).toBe(true);
      expect(png.subarray(0, 4).toString('latin1')).toBe('\x89PNG');
      const url = `https://tcghunt.mx/card-show/boleto#${fixedCode(i)}`;
      if ((await decode(png, false)) !== url) bad.push(i);
      expect(await decode(png, true)).toBe(url);
      expect(png.length).toBeLessThan(4096);
    }
    expect(bad).toEqual([]);
  }, 60_000);

  it('el nombre del adjunto va saneado: sin rutas, saltos de línea ni caracteres raros', () => {
    expect(qrFilename(1, 'Ana Peña', '2027-04-17')).toBe('qr-1-Ana-Pena-2027-04-17.png');
    expect(qrFilename(2, '../../etc/pass\r\nwd <x>"', 'pase')).toBe('qr-2-etc-pass-wd-x-pase.png');
    expect(qrFilename(3, '••• ///', 'pase')).toBe('qr-3-boleto-pase.png');
    expect(qrFilename(4, 'a'.repeat(200), 'pase').length).toBeLessThanOrEqual(56);
  });
});
