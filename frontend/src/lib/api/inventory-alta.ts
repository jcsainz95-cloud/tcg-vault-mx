/**
 * §ALTA-LOTE (`docs/API_CONTRACT_ALTA_LOTE.md`) — la capa de la página «Alta por lote».
 *
 *  - `POST /admin/inventory/items/batch/preview` (AL-17): consulta de SOLO lectura.
 *  - `POST /admin/inventory/items/batch` (AL-20, AL-22): la subida, por tandas.
 *  - `GET  /admin/inventory/items/batch/:batchKey` (AL-24): qué pasó con una tanda.
 *
 * ⛔ El navegador no calcula precios: `previewPriceCents` y `buySuggestedCents` son del servidor y para quien no es
 * súper-admin las claves NO vienen. Mocks en `inventory-alta-mock.ts` (solo con `NEXT_PUBLIC_USE_MOCKS=true`).
 */
import { apiRequest } from '../api-client';
import { config } from '../config';
import type {
  BatchCreateInventoryRequest,
  CardLanguage,
  Finish,
  FinishLabel,
  PatternDTO,
  StampDTO,
  VersionUnavailableReason,
} from '@/types/contract';
import * as mock from './inventory-alta-mock';

const MOCKS_BUILD = process.env.NEXT_PUBLIC_USE_MOCKS === 'true';

/** Arnés E2E: con esta clave, el simulador sale por la red (Playwright la intercepta y puede cortarla). */
export const MOCK_NET_KEY = 'tcg.mock.altaNet';

function mocked(): boolean {
  if (!(MOCKS_BUILD && config.useMocks)) return false;
  return typeof window === 'undefined' || window.localStorage.getItem(MOCK_NET_KEY) !== '1';
}

export interface PreviewVersion {
  finish: Finish;
  finishLabel: FinishLabel;
  language: CardLanguage;
  stamp: StampDTO | null;
  pattern: PatternDTO | null;
  priceSource: 'own_market' | 'inherited_base' | null;
  unavailableReason: VersionUnavailableReason | null;
  recentPurchaseDaysAgo: number | null;
  /** AUSENTE si no es súper-admin. */
  previewPriceCents?: number | null;
  /** AUSENTE si no es súper-admin. */
  buySuggestedCents?: number | null;
  /** §CONSOLAS-ANCLA: solo súper-admin y solo si aplica. No se guarda en el dispositivo. */
  buyNoVerifiedPrice?: true;
}

export interface PreviewCard {
  cardId: string;
  inStore: number;
  /** Solo con `detail:'full'`. */
  versions?: PreviewVersion[];
}

export interface PreviewResponse {
  aportacionPctDefault: number;
  cards: PreviewCard[];
  notFound: string[];
}

export type PreviewDetail = 'full' | 'stock';

/** AL-30: la página pide el `409 IDEMPOTENCY_CONFLICT` si la llave ya se usó con otro cuerpo (binder y alta rápida no). */
export type AltaBatchRequest = BatchCreateInventoryRequest & { onBodyMismatch?: 'reject' };

/** AL-32: `removed` = retirada o dada de baja; nada automático la repone. */
export type UnpublishedReason = 'price_pending' | 'cost_floor' | 'removed' | 'not_publishable' | 'busy_retry' | 'pending';

export type AltaLineResult =
  | {
      index: number;
      ok: true;
      folios: string[];
      inventoryItemIds: string[];
      published?: boolean;
      publishedCount?: number;
      unpublishedReason?: UnpublishedReason | null;
    }
  | { index: number; ok: false; error: { code: string; message: string } };

export interface AltaBatchResponse {
  batchKey: string;
  idempotentReplay?: boolean;
  results: AltaLineResult[];
}

/** Sin respuesta en este plazo = «sin respuesta» (AL-26 i): se reenvía lo mismo con la misma llave. */
export const BATCH_TIMEOUT_MS = 60_000;

function timeoutSignal(ms: number): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(ms) : undefined;
}

export function previewBatch(cardIds: string[], detail: PreviewDetail): Promise<PreviewResponse> {
  if (mocked()) return mock.mockPreview(cardIds, detail);
  return apiRequest<PreviewResponse>('/admin/inventory/items/batch/preview', {
    method: 'POST',
    body: { cardIds, detail },
    signal: timeoutSignal(BATCH_TIMEOUT_MS),
  });
}

export function postAltaBatch(body: AltaBatchRequest): Promise<AltaBatchResponse> {
  if (mocked()) return mock.mockPostBatch(body);
  return apiRequest<AltaBatchResponse>('/admin/inventory/items/batch', {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': body.batchKey },
    signal: timeoutSignal(BATCH_TIMEOUT_MS),
  });
}

export function getAltaBatch(batchKey: string): Promise<AltaBatchResponse> {
  if (mocked()) return mock.mockGetBatch(batchKey);
  return apiRequest<AltaBatchResponse>(`/admin/inventory/items/batch/${encodeURIComponent(batchKey)}`, {
    signal: timeoutSignal(BATCH_TIMEOUT_MS),
  });
}
