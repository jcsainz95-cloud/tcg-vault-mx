// @vitest-environment jsdom
import * as zxing from '@zxing/library';
import { describe, expect, it } from 'vitest';
import { codeFromQr, readQr } from './qr-read';
import { pickQr, qrText } from '../boletos/QrCode';
import { DOOR_STRINGS } from '@/lib/card-show-door-i18n';

const CODE = 'zUWwgLxDBYpKmWcG29L4uQ';

describe('§2.1: al servidor solo va lo que sigue a `#` en la liga del boleto', () => {
  it('liga de la tienda (con y sin www) y código suelto', () => {
    expect(codeFromQr(qrText(CODE))).toBe(CODE);
    expect(codeFromQr(`https://www.tcghunt.mx/card-show/boleto#${CODE}`)).toBe(CODE);
    expect(codeFromQr(` ${CODE} `)).toBe(CODE);
  });
  it.each([
    `https://ejemplo.test/card-show/boleto#${CODE}`,
    `https://tcghunt.mx/card-show/boletos#${CODE}`,
    'https://tcghunt.mx/card-show/boleto',
    `https://tcghunt.mx/card-show/boleto#${CODE}extra`,
    'WIFI:S:algo;;',
    '',
  ])('no es un boleto: %s', (text) => expect(codeFromQr(text)).toBeNull());
});

/** El QR que se manda por correo y se dibuja en la web, leído por el lector de la puerta a partir de sus píxeles. */
describe('lectura real con @zxing de un QR de boleto', () => {
  function painted(scale: number) {
    const { size, path } = pickQr(zxing, qrText(CODE));
    const side = size * scale;
    const rgba = new Uint8ClampedArray(side * side * 4).fill(255);
    for (const [, x, y] of path.matchAll(/M(\d+) (\d+)/g)) {
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const i = ((Number(y) * scale + dy) * side + Number(x) * scale + dx) * 4;
          rgba[i] = rgba[i + 1] = rgba[i + 2] = 0;
        }
      }
    }
    return { side, rgba };
  }
  it('encuentra el código', () => {
    const { side, rgba } = painted(8);
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: () => {}, getImageData: () => ({ data: rgba }) }),
    } as unknown as HTMLCanvasElement;
    const text = readQr(zxing, canvas, {} as CanvasImageSource, side, side, side);
    expect(codeFromQr(text!)).toBe(CODE);
  });
});

describe('paridad es/en de la puerta', () => {
  it('mismas claves y ningún texto vacío', () => {
    expect(Object.keys(DOOR_STRINGS.en).sort()).toEqual(Object.keys(DOOR_STRINGS.es).sort());
    for (const v of Object.values(DOOR_STRINGS.en)) expect(String(v).length).toBeGreaterThan(0);
  });
});
