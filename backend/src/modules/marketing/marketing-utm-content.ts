/**
 * Dato personal en `utm_content` (API_CONTRACT §MKT.G; `DECISIONES.md` §MKT-PAGADOS, MKTP-S3). ÚNICO helper: lo usan
 * `paid-orders`, la clave de b3 (y con ella `paidByPiece`) y el auditor de cruces.
 *
 * Quitando `._-` y espacios: racha de 10 a 14 dígitos (teléfono) o CURP completa ⇒ `(oculto)`. ⛔ No es `containsPii`:
 * ocultaría fechas (8 dígitos) e ids de anuncio (15-18).
 */
import { CURP } from './marketing-pii-filter';

export const UTM_CONTENT_HIDDEN = '(oculto)';

/** La racha se mide entera: 18 dígitos seguidos no son «un teléfono de 14». */
const PHONE_RUN = /(?<!\d)\d{10,14}(?!\d)/;

export function maskUtmContent(content: string | null): string | null {
  if (content === null) return null;
  const s = content.toLowerCase().replace(/[\s._-]/g, '');
  return PHONE_RUN.test(s) || CURP.test(s) ? UTM_CONTENT_HIDDEN : content;
}
