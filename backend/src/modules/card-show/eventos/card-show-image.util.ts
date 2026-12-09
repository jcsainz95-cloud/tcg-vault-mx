import sharp from 'sharp';
import { randomBytes } from 'crypto';
import { BusinessException } from '../../../common/business.exception';
import { sniffImageType } from '../../accessories/accessory-photo';

/**
 * card-show-image.util.ts — §CARDSHOW-EVENTOS entrega 2 (§3.3 «PNG/JPG/WebP ≤ 2 MB, recodificada en servidor; nunca SVG»).
 *  - Tipo REAL por firma de bytes (⛔ ni extensión ni `mimetype`) y confirmado por el decodificador de `sharp` (`meta.format`).
 *  - SVG, > 2 MB, no-imagen o sobre el tope de píxeles ⇒ `400 VALIDATION_ERROR {field:'file', reason}`.
 *  - Se RECODIFICA a WebP: `sharp` no copia metadatos (EXIF/GPS/ICC) a la salida salvo que se pida (⛔ sin `withMetadata`).
 *  - El nombre lo genera el servidor (`key` aleatoria de 128 bits); el nombre original jamás se usa.
 */
export const CS_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const CS_IMAGE_MAX_PIXELS = 40_000_000;
export const CS_IMAGE_BOX = { hero: 1600, logo: 600 } as const;
const WEBP_QUALITY = 82;

export type CardShowImageKind = keyof typeof CS_IMAGE_BOX;
export interface ProcessedCardShowImage {
  key: string;
  webp: Buffer;
  width: number;
  height: number;
}

const invalid = (reason: string): BusinessException => BusinessException.badRequest('VALIDATION_ERROR', `invalid image: ${reason}`, { field: 'file', reason });

export async function processCardShowImage(buf: Buffer, kind: CardShowImageKind): Promise<ProcessedCardShowImage> {
  if (buf.length === 0) throw invalid('empty');
  if (buf.length > CS_IMAGE_MAX_BYTES) throw invalid('too_large');
  const type = sniffImageType(buf);
  if (type === null) throw invalid('unsupported_type'); // SVG, GIF, PDF, HTML…
  const open = () => sharp(buf, { limitInputPixels: CS_IMAGE_MAX_PIXELS, failOn: 'error' });
  try {
    const meta = await open().metadata();
    const real = meta.format;
    if (!meta.width || !meta.height || real !== type) throw invalid('not_image'); // firma de un tipo y contenido de otro
    const box = CS_IMAGE_BOX[kind];
    const out = await open().rotate().resize(box, box, { fit: 'inside', withoutEnlargement: true }).webp({ quality: WEBP_QUALITY }).toBuffer({ resolveWithObject: true });
    return { key: randomBytes(16).toString('hex'), webp: out.data, width: out.info.width, height: out.info.height };
  } catch (e) {
    if (e instanceof BusinessException) throw e;
    throw invalid(/pixel limit/i.test(e instanceof Error ? e.message : String(e)) ? 'too_many_pixels' : 'not_image');
  }
}
