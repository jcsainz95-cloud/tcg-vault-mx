/**
 * §PRECIO-EVIDENCIA PE-15 (`docs/API_CONTRACT_PRECIO_EVIDENCIA.md`): estado de «Precios con evidencia», solo dueño.
 *  - `GET /admin/pricing/evidence/status` → {@link PriceEvidenceStatusDTO}.
 *  - Los diales se guardan por el `PUT /admin/settings` de siempre (`priceEvidenceMode`, `thinMarketSellPolicy`).
 *  - `GET /admin/pricing/evidence/health` → {@link PriceEvidenceHealthDTO} (§EVIDENCIA-L5).
 * ⛔ El front no suma ni calcula precios: muestra las cifras del servidor tal cual.
 */
import { config } from '../config';
import { ApiClientError, apiRequest } from '../api-client';
import type { PriceEvidenceHealthDTO, PriceEvidenceMode, PriceEvidenceStatusDTO, SettingsDTO } from '@/types/contract';

export const PRICE_EVIDENCE_KEY = ['admin-price-evidence'] as const;

/*
 * Interruptores de `localStorage` para los recorridos (§EVIDENCIA-L5 criterio 9). Solo existen en la compilación de
 * mocks (`NEXT_PUBLIC_USE_MOCKS`): fuera de ella `mockSwitch` devuelve siempre `null`.
 *  - `tcg.mock.evidenceHealth` = JSON de `readFailure` · `tcg.mock.evidenceMode` = modo vigente hasta que se guarde otro
 *  - `tcg.mock.evidenceStatusError` = '1' (el informe responde 500) · `tcg.mock.settingsDelayMs` = retraso de los ajustes
 */
const MOCKS_BUILD = process.env.NEXT_PUBLIC_USE_MOCKS === 'true';
function mockSwitch(key: string): string | null {
  return MOCKS_BUILD && typeof window !== 'undefined' ? window.localStorage.getItem(`tcg.mock.${key}`) : null;
}

export async function mockEvidenceSettings(settings: SettingsDTO): Promise<SettingsDTO> {
  const ms = Number(mockSwitch('settingsDelayMs') ?? 0);
  if (ms > 0) await new Promise((r) => setTimeout(r, ms));
  const mode = mockSwitch('evidenceMode') as PriceEvidenceMode | null;
  return mode ? { ...settings, priceEvidenceMode: mode } : settings;
}

/** Guardar un modo gana sobre el interruptor; fuera de `on` la falla deja de reportarse (regla 1). */
export function mockEvidenceModeSaved(mode: PriceEvidenceMode | undefined): void {
  if (!MOCKS_BUILD || typeof window === 'undefined' || !mode) return;
  window.localStorage.removeItem('tcg.mock.evidenceMode');
  if (mode !== 'on') window.localStorage.removeItem('tcg.mock.evidenceHealth');
}

export function getPriceEvidenceHealth(): Promise<PriceEvidenceHealthDTO> {
  if (config.useMocks) {
    return Promise.resolve({ readFailure: JSON.parse(mockSwitch('evidenceHealth') ?? 'null') });
  }
  return apiRequest<PriceEvidenceHealthDTO>('/admin/pricing/evidence/health');
}

export function getPriceEvidenceStatus(): Promise<PriceEvidenceStatusDTO> {
  if (config.useMocks) {
    if (mockSwitch('evidenceStatusError') === '1') {
      return Promise.reject(new ApiClientError(500, { code: 'INTERNAL', message: 'mock' }));
    }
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
