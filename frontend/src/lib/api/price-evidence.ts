/**
 * §PRECIO-EVIDENCIA PE-15 (`docs/API_CONTRACT_PRECIO_EVIDENCIA.md`): estado de «Precios con evidencia», solo dueño.
 *  - `GET /admin/pricing/evidence/status` → {@link PriceEvidenceStatusDTO}.
 *  - Los diales se guardan por el `PUT /admin/settings` de siempre (`priceEvidenceMode`, `thinMarketSellPolicy`).
 * ⛔ El front no suma ni calcula precios: muestra las cifras del servidor tal cual.
 */
import { apiRequest } from '../api-client';
import { config } from '../config';
import type { PriceEvidenceStatusDTO } from '@/types/contract';

export const PRICE_EVIDENCE_KEY = ['admin-price-evidence'] as const;

export function getPriceEvidenceStatus(): Promise<PriceEvidenceStatusDTO> {
  if (config.useMocks) {
    return Promise.resolve({
      mode: 'shadow',
      sellPolicy: 'listado',
      shadowRuns: 0,
      lastRunAt: null,
      counts: { coherente: 0, respaldada: 0, sinRespaldo: 0, sinVerificar: 0, mercadoBajo: 0 },
      wouldChange: 0,
      fuseTripped: false,
    });
  }
  return apiRequest<PriceEvidenceStatusDTO>('/admin/pricing/evidence/status');
}
