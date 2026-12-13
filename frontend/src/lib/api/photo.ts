/**
 * §FOTO — alta y cotizador desde el celular con foto (`docs/API_CONTRACT_FOTO.md`, FT-1..FT-41). Un solo punto de
 * mapeo; el servidor decide (el cliente jamás calcula dinero: el 70 % y la oferta son del servidor, FT-25/FT-34).
 * Mocks en `photo-mock.ts` (solo con `NEXT_PUBLIC_USE_MOCKS=true`).
 */
import { apiRequest, apiRequestMultipart } from '../api-client';
import { config } from '../config';
import type { BatchInventoryItemInput, BatchCreateInventoryResponse, Finish, PatternDTO } from '@/types/contract';
import * as mock from './photo-mock';

const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCKS === 'true' && config.useMocks;

export type PhotoMode = 'alta' | 'quote';
export type PhotoKind = 'single' | 'slab' | 'sealed';
export type PhotoStatus = 'matched' | 'choose' | 'retake' | 'not_found';
export type RetakeReason = 'blur' | 'glare' | 'cropped' | 'dark' | 'not_a_card';

/** Una fila por versión (idioma × liga × acabado) del catálogo; solo `super_admin`, `alta`, `kind='single'` (FT-3). */
export interface PhotoCandidateVersion {
  language: 'en' | 'es';
  stampType: string | null;
  finish: Finish;
  cardProductId?: number;
  /** §BALL: versión con patrón (`finish:'reverse_holo'`); ausente/`null` = sin patrón. */
  pattern?: PatternDTO | null;
  /** ausentes para `vault_operator` (FT-3) */
  marketCents?: number | null;
  buySuggestedCents?: number | null;
  /** §FOTO-STOCK (FS-3): piezas nuestras de esta versión; ambos roles y ambos modos (es un conteo, no dinero). */
  stockCount?: number;
}

/** §FOTO-STOCK: existencias de la tienda por carta. `total` = suma de todas las versiones; `cap` = `photo_max_copies_per_card`. */
export interface PhotoStockVersion {
  language: 'en' | 'es';
  stampType: string | null;
  finish: Finish;
  cardProductId?: number | null;
  count: number;
}
export interface PhotoStock {
  total: number;
  cap: number;
  byVersion: PhotoStockVersion[];
}

/** §BALL: opción de patrón de un candidato; `cardProductId` es lo que el cotizador manda (`API_CONTRACT_BALL.md` §4). */
export interface PhotoPatternOption extends PatternDTO {
  cardProductId: number;
}

export interface PhotoCandidate {
  rank: number;
  kind: PhotoKind;
  cardId?: string;
  sealedProductId?: string;
  cert?: string;
  /** versión de liga (`CardProduct`), si la hay */
  cardProductId?: number;
  name: string;
  setName: string;
  setCode: string;
  number: string;
  language: string;
  finish: Finish;
  stampType: string | null;
  imageUrl: string | null;
  confidence: number;
  /** solo `super_admin` y `mode=alta` (FT-A1) */
  prefill?: { marketCents: number | null; buySuggestedCents: number | null };
  versions?: PhotoCandidateVersion[];
  /** §FOTO-STOCK: solo `kind='single'`. `null` = el conteo falló («No se pudo contar», el alta pide confirmación); ausente = no aplica. */
  stock?: PhotoStock | null;
  /** §BALL (BALL-21): versiones con patrón que tiene la carta (también para el operador, sin cifras). Con ellas + reverse la elección es obligatoria. */
  patternOptions?: PhotoPatternOption[];
  /** §BALL: `true` si la carta tiene «Reverse normal» (`reverse_holo ∈ availableFinishes`). `false` (p. ej. ASC) = no se ofrece. Ausente = se ofrece. */
  reverseNormal?: boolean;
  gradingCompany?: string | null;
  gradeValue?: string | null;
}

export interface PhotoRecognizeResponse {
  shotId: string;
  status: PhotoStatus;
  kind: PhotoKind;
  source: 'printed_number' | 'barcode' | 'psa_cert' | 'ai';
  read: { name: string; number: string | null; printedTotal: string | number | null; setHint: string | null; language: string | null; finish: string | null; stamp: string | null; confidence: number } | null;
  candidates: PhotoCandidate[];
  retakeReason?: RetakeReason;
}

export interface RecognizeInput {
  image: Blob;
  clientShotId: string;
  mode: PhotoMode;
  kindHint?: PhotoKind;
  barcode?: string;
  certNumber?: string;
}

/** `cardId` es obligatorio solo si `kind='single'` (slab/sealed no lo llevan). */
export type PhotoQuoteRequest = PhotoQuoteBase & ({ kind: 'single'; cardId: string } | { kind: Exclude<PhotoKind, 'single'>; cardId?: string });

interface PhotoQuoteBase {
  finish: Finish;
  language: string;
  /**
   * §BALL-2: la versión con patrón se cotiza por su `cardProductId` (+ `finish:'reverse_holo'`); ausente = reverse normal.
   * ⛔ NUNCA `pattern`: el servidor lo descarta en silencio y cotizaría la reverse normal.
   */
  cardProductId?: number;
  condition: 'NM';
  gradingCompany?: string;
  gradeValue?: string;
  sealedProductId?: string;
}

export interface PhotoQuoteResponse {
  status: 'offer' | 'pending_price' | 'no_offer';
  offerCents: number | null;
  reason?: string;
  /** Solo `super_admin`; para el operador la clave NO existe. */
  trace?: {
    marketMxnCents: number;
    languagePenalty: { pct: number; cents: number };
    adjustedMarketCents: number;
    curvePct: number;
    finalOfferCents: number;
  };
}

export interface PhotoUsageDay {
  date: string;
  shots: number;
  aiCalls: number;
  byKind: Record<string, number>;
  byStatus: Record<string, number>;
  tokensIn: number;
  tokensOut: number;
  costCentsMxn: number;
  /** true si nunca hubo tipo de cambio: el costo en centavos no se puede calcular */
  costUnknown: boolean;
}
export interface PhotoUsageResponse {
  aiEnabled: boolean;
  days: PhotoUsageDay[];
  total: { shots: number; aiCalls: number; tokensIn: number; tokensOut: number; costCentsMxn: number; costUnknown: boolean };
  capUser: number;
  capGlobal: number;
  costAlert: { thresholdCents: number; todayCostCents: number; active: boolean };
}

export function recognizePhoto(input: RecognizeInput): Promise<PhotoRecognizeResponse> {
  if (USE_MOCK) return mock.mockRecognize(input);
  const form = new FormData();
  form.append('image', input.image, `${input.clientShotId}.jpg`);
  form.append('clientShotId', input.clientShotId);
  form.append('mode', input.mode);
  if (input.kindHint) form.append('kindHint', input.kindHint);
  if (input.barcode) form.append('barcode', input.barcode);
  if (input.certNumber) form.append('certNumber', input.certNumber);
  return apiRequestMultipart<PhotoRecognizeResponse>('/admin/photo/recognize', form);
}

export function quotePhoto(body: PhotoQuoteRequest): Promise<PhotoQuoteResponse> {
  if (USE_MOCK) return mock.mockQuote(body);
  return apiRequest<PhotoQuoteResponse>('/admin/photo/quote', { method: 'POST', body });
}

export function getPhotoUsage(range: { from?: string; to?: string } = {}): Promise<PhotoUsageResponse> {
  if (USE_MOCK) return mock.mockUsage();
  return apiRequest<PhotoUsageResponse>('/admin/photo/usage', { query: { from: range.from, to: range.to } });
}

/** Lo que el alta confirma por tarjeta (FT-23). `costCents` solo lo manda el súper-admin que lo editó a mano. */
export interface ConfirmPhotoInput {
  clientShotId: string;
  candidate: PhotoCandidate;
  quantity: number;
  language: string;
  finish: Finish;
  cardProductId?: number;
  /** §BALL: `undefined` = sin elegir (no viaja), `null` = «Reverse normal», código = esa versión. */
  pattern?: string | null;
  gradingCompany?: string;
  gradeValue?: string;
  certNumber?: string;
  costCents?: number;
  confirmAboveMarket?: boolean;
}

/** Línea de `items/batch` para la foto; añade `source:'photo'` (FT-23) sobre el tipo ya existente. */
export type PhotoBatchItem = Omit<BatchInventoryItemInput, 'acquisitionType'> & { source: 'photo'; confirmAboveMarket?: boolean };

export function buildPhotoBatchItem(i: ConfirmPhotoInput): PhotoBatchItem {
  const c = i.candidate;
  const base: PhotoBatchItem = {
    productType: c.kind === 'slab' ? 'graded' : c.kind === 'sealed' ? 'sealed' : 'raw',
    qty: i.quantity,
    finish: i.finish,
    source: 'photo',
  };
  if (c.cardId) base.cardId = c.cardId;
  if (c.kind === 'single') {
    base.rawCondition = 'NM';
    if (i.language !== 'en') base.language = i.language as 'es';
    if (i.cardProductId !== undefined) base.cardProductId = i.cardProductId;
    // §BALL-8: el patrón solo viaja con reverse; `null` explícito = «Reverse normal».
    if (i.pattern !== undefined && i.finish === 'reverse_holo') base.pattern = i.pattern;
  }
  if (c.kind === 'slab') {
    if (i.gradingCompany) base.gradingCompany = i.gradingCompany as 'PSA';
    if (i.gradeValue) base.gradeValue = i.gradeValue;
    // Vaciar el campo = sin certificado: nunca se reenvía el que leyó la IA (FT-22b).
    if (i.certNumber) base.certNumber = i.certNumber;
  }
  if (c.kind === 'sealed' && c.sealedProductId) base.sealedProductId = c.sealedProductId;
  // El operador no manda dinero (el servidor aplica el 70 %); el súper-admin solo si lo tecleó.
  if (i.costCents !== undefined) base.acquisitionCostCents = i.costCents;
  if (i.confirmAboveMarket) base.confirmAboveMarket = true;
  return base;
}

/** Cuerpo de `items/batch`. */
export function buildPhotoConfirmBody(i: ConfirmPhotoInput) {
  return { batchKey: i.clientShotId, items: [buildPhotoBatchItem(i)] };
}

/** FT-37: `batchKey = clientShotId` ⇒ doble toque o reintento = UNA pieza. */
export function confirmPhotoItem(i: ConfirmPhotoInput): Promise<BatchCreateInventoryResponse & { alreadyApplied?: boolean }> {
  if (USE_MOCK) return mock.mockConfirm(i);
  return apiRequest('/admin/inventory/items/batch', {
    method: 'POST',
    body: buildPhotoConfirmBody(i),
    headers: { 'Idempotency-Key': i.clientShotId },
  });
}

/** ¿El fallo es «sin señal / servidor caído / tope» ⇒ la foto se queda en cola (FT-33, FT-28)? */
export function isRetryableShotError(e: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const status = (e as { status?: number } | null)?.status;
  if (typeof status === 'number') return status === 503 || status === 502 || status === 504 || status === 429 || status === 408;
  return e instanceof TypeError; // fetch sin red
}

/** §FOTO-STOCK (FS-6): `GET|PATCH /admin/photo/settings` (solo `super_admin`); el tope es un entero 1..1000. */
export interface PhotoSettings {
  photo_max_copies_per_card: number;
  /** §FOTO-STOCK §8 (FS-24): máximo de solicitudes de venta abiertas por cliente, 1..20; ausente ⇒ 3. */
  buylist_max_open_requests?: number;
  [key: string]: number | undefined;
}
export const PHOTO_MAX_COPIES_MIN = 1;
export const PHOTO_MAX_COPIES_MAX = 1000;
export const BUYLIST_OPEN_MIN = 1;
export const BUYLIST_OPEN_MAX = 20;
export const BUYLIST_OPEN_DEFAULT = 3;
/** PATCH parcial: solo viajan las claves que cambiaron. */
export type PhotoSettingsPatch = Partial<Pick<PhotoSettings, 'photo_max_copies_per_card' | 'buylist_max_open_requests'>>;

export function getPhotoSettings(): Promise<PhotoSettings> {
  if (USE_MOCK) return mock.mockGetSettings();
  return apiRequest<PhotoSettings>('/admin/photo/settings');
}

export function patchPhotoSettings(body: PhotoSettingsPatch): Promise<PhotoSettings> {
  if (USE_MOCK) return mock.mockPatchSettings(body);
  return apiRequest<PhotoSettings>('/admin/photo/settings', { method: 'PATCH', body });
}
