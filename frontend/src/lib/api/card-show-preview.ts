/**
 * «Comprar antes de abrir» (API_CONTRACT_CARDSHOW_BOLETOS §11): `POST /admin/card-show/preview-link`, solo `super_admin`.
 * ⛔ `url` lleva un secreto de 24 h: no va a mediciones, registros ni cachés de la pantalla.
 */
import { apiRequest } from '../api-client';
import { config } from '../config';

export interface CsPreviewLink { url: string; expiresAt: string }

export async function createCsPreviewLink(): Promise<CsPreviewLink> {
  if (config.useMocks) {
    return { url: 'http://localhost:3000/card-show/comprar#preview=liga-de-mentira', expiresAt: new Date(Date.now() + 86_400_000).toISOString() };
  }
  return apiRequest<CsPreviewLink>('/admin/card-show/preview-link', { method: 'POST', body: {} });
}

/** La liga del pase: `?pase` va antes del `#` (lo pone el panel). */
export const passPreviewUrl = (url: string): string => url.replace('#', url.split('#')[0].includes('?') ? '&pase#' : '?pase#');
