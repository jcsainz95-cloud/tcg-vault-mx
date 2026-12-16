import { deflateSync } from 'node:zlib';
import type { BrowserContext } from '@playwright/test';

/**
 * E2E-MED-LOAD — la suite de medición NO debe depender de la velocidad de un servidor de fotos ajeno.
 *
 * `page.goto` espera el evento `load`, y `load` espera a cada `<img>` de la página. Las cartas de los mocks
 * apuntan a `images.pokemontcg.io` (y otros hosts de `image-optimizer-hosts.mjs`): desde los runners de GitHub
 * ese host tardó 61.9 s en una foto (> `navigationTimeout` 60 s) y, otra vez, nunca terminó una; un rojo 1/39
 * ajeno al diff. Aquí toda petición de IMAGEN a un host que no es local se responde en el acto con un PNG con la
 * proporción real de una carta (245×342, la de `images.pokemontcg.io/.../*.png`): la caja de la foto mide lo
 * mismo que con la foto verdadera (L-8/L-10 miden tejas, no píxeles) y no sale nada a Internet.
 *
 * - Solo `resourceType === 'image'`: scripts, XHR y el resto pasan a las demás rutas (`fallback`).
 * - Se registra ANTES que las de Google/Meta, así que estas (que se registran después) ganan primero: el conteo
 *   de peticiones de C-F3 no cambia. El evento `request` que cuenta `recordRequests` se emite igual.
 */

const W = 245;
const H = 342;

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** PNG gris liso de `W`×`H` (RGB 8 bits), generado en memoria: sin binarios en el repo. */
export function placeholderCardPng(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // profundidad
  ihdr[9] = 2; // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(W * 3, 0xc8)]);
  const raw = Buffer.concat(Array.from({ length: H }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const isRemote = (url: URL) => /^https?:$/.test(url.protocol) && !LOCAL_HOSTS.has(url.hostname);

/** Registrar ANTES de `interceptThirdParties` (ver nota arriba). */
export async function stubRemoteImages(context: BrowserContext): Promise<void> {
  const png = placeholderCardPng();
  await context.route(isRemote, (route) =>
    route.request().resourceType() === 'image'
      ? route.fulfill({ status: 200, contentType: 'image/png', body: png })
      : route.fallback(),
  );
}
