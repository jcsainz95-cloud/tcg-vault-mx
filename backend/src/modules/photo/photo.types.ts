/**
 * photo.types.ts — §FOTO (docs/API_CONTRACT_FOTO.md). Tipos, constantes y el VALIDADOR de la salida de la IA (FT-14). Sin BD ni red.
 * El texto que aparezca en la foto es DATO: la salida del modelo solo se usa tras `parseAiRead` (JSON, esquema fijo, topes de largo).
 */

import { roundHalfUp } from '../../common/pricing-curve';

export type PhotoKind = 'single' | 'slab' | 'sealed';
export type PhotoMode = 'alta' | 'quote';
export type PhotoStatus = 'matched' | 'choose' | 'retake' | 'not_found';
export type PhotoSource = 'printed_number' | 'barcode' | 'psa_cert' | 'ai';
export type RetakeReason = 'blur' | 'glare' | 'cropped' | 'dark' | 'not_a_card';

export const PHOTO_KINDS: readonly PhotoKind[] = ['single', 'slab', 'sealed'];
export const PHOTO_MODES: readonly PhotoMode[] = ['alta', 'quote'];
export const RETAKE_REASONS: readonly RetakeReason[] = ['blur', 'glare', 'cropped', 'dark', 'not_a_card'];

/** FT-26/FT-A7: el tope de imagen del contrato (JPEG ≤ 1.5 MB) y el lado largo que sale hacia la IA. */
export const PHOTO_MAX_BYTES = 1_500_000;
export const PHOTO_MAX_SIDE = 1280;
/** FT-35/FT-36: vida de la caché por `clientShotId`. */
export const PHOTO_CACHE_MS = 24 * 3600 * 1000;
export const PHOTO_RATE_PER_MIN = 30;

/** Lo que el servidor lee de la foto (FT-14), ya validado. */
export interface AiRead {
  name: string;
  number: string | null;
  printedTotal: number | null;
  setHint: string | null;
  language: 'en' | 'es' | 'ja' | 'other';
  finish: string | null;
  stamp: string | null;
  kind: PhotoKind | 'other';
  certNumber: string | null;
  gradeCompany: string | null;
  grade: string | null;
  legible: boolean;
  confidence: number;
  problem: RetakeReason | null;
}

export interface ReadView {
  name: string;
  number: string | null;
  printedTotal: number | null;
  setHint: string | null;
  language: string;
  finish: string | null;
  stamp: string | null;
  confidence: number;
}

export interface Candidate {
  rank: number;
  kind: PhotoKind;
  cardId?: string;
  sealedProductId?: string;
  cert?: string;
  gradingCompany?: 'PSA' | 'CGC';
  gradeValue?: string;
  name: string;
  setName: string;
  setCode: string;
  number: string;
  language: 'en' | 'es';
  finish: string;
  stampType: string | null;
  /** `CardProduct.tcgplayerProductId` de la versión de liga (para `cardProductId` del alta). */
  cardProductId?: number;
  imageUrl: string | null;
  confidence: number;
  prefill?: { marketCents: number | null; buySuggestedCents: number | null };
  /** FT-22: solo `super_admin` + `alta` + `kind='single'`; nunca cacheado. Una fila por versión (idioma × liga × acabado) del catálogo. */
  versions?: CandidateVersion[];
  /**
   * §BALL (CB-3): patrones de reverse de la carta, orden `code`. Solo `single` con `cardId`, en `alta` y `quote`. NO es dinero ⇒ también al operador.
   * El alta manda el `code` como `pattern`; el cotizador manda `cardProductId` (nunca `pattern`).
   */
  patternOptions?: PatternOption[];
  /** §BALL (CB-3/CB-8): `reverse_holo ∈ availableFinishes` de la carta. `false` (p. ej. ASC) ⇒ no se ofrece «Reverse normal». */
  reverseNormal?: boolean;
  /** §FOTO-STOCK: existencias de la tienda de esta carta (todas sus versiones). Solo `single` con `cardId`; `null` = conteo no disponible. Nunca cacheado. */
  stock?: CandidateStock | null;
}

export interface CandidateStock {
  total: number;
  cap: number;
  byVersion: Array<{ language: 'en' | 'es'; stampType: string | null; finish: string; cardProductId: number | null; count: number }>;
}

export interface PatternOption {
  code: string;
  label: string;
  cardProductId: number;
}

export interface CandidateVersion {
  language: 'en' | 'es';
  stampType: string | null;
  /** §BALL (CB-3): `PatternDTO` de esta versión; ausente/`null` = sin patrón. Con patrón, `cardProductId` es el de ese producto. */
  pattern?: { code: string; label: string } | null;
  finish: string;
  cardProductId?: number;
  marketCents?: number | null;
  buySuggestedCents?: number | null;
  /** §FOTO-STOCK: piezas de la tienda de esta versión (0 si no hay). Ausente si el conteo no está disponible. */
  stockCount?: number;
}

/** Lo que se cachea en `PhotoRecognition.resultJson`: SIN dinero y SIN imagen (el dinero se calcula al responder, según el rol). */
export interface StoredResult {
  status: PhotoStatus;
  kind: PhotoKind;
  source: PhotoSource;
  read: ReadView | null;
  candidates: Candidate[];
  retakeReason?: RetakeReason;
  /** UPC leído en el navegador (para el autoaprendizaje FT-20 cuando la foto se resolvió por IA). */
  barcode?: string;
}

const clip = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return s === '' ? null : s.slice(0, max);
};

/** Saca el objeto JSON del texto del modelo (tolera una valla ``` y texto alrededor). Devuelve `null` si no hay JSON válido. */
export function extractJson(text: string): unknown {
  if (typeof text !== 'string') return null;
  let s = text.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(s);
  if (fence) s = fence[1];
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(s.slice(a, b + 1));
  } catch {
    return null;
  }
}

/** FT-14: valida la salida de la IA contra el esquema fijo. `null` ⇒ inválida (el servicio reintenta UNA vez y luego `retake`). */
export function parseAiRead(text: string): AiRead | null {
  const o = extractJson(text);
  if (o == null || typeof o !== 'object' || Array.isArray(o)) return null;
  const r = o as Record<string, unknown>;
  if (typeof r.legible !== 'boolean') return null;
  const confRaw = typeof r.confidence === 'number' ? r.confidence : Number(r.confidence);
  if (!Number.isFinite(confRaw)) return null;
  const confidence = Math.max(0, Math.min(100, Math.round(confRaw)));
  const name = clip(r.name, 120);
  if (r.legible && name == null) return null;
  const language = ['en', 'es', 'ja', 'other'].includes(String(r.language)) ? (String(r.language) as AiRead['language']) : 'other';
  const kindRaw = String(r.kind);
  const kind: AiRead['kind'] = (PHOTO_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as PhotoKind) : 'other';
  const totalNum = r.printedTotal == null ? null : Number(r.printedTotal);
  const printedTotal = totalNum != null && Number.isInteger(totalNum) && totalNum > 0 && totalNum < 10000 ? totalNum : null;
  const problemRaw = String(r.problem ?? '');
  return {
    name: name ?? '',
    number: clip(r.number, 12),
    printedTotal,
    setHint: clip(r.setHint, 80),
    language,
    finish: clip(r.finish, 30)?.toLowerCase() ?? null,
    stamp: clip(r.stamp, 30)?.toLowerCase() ?? null,
    kind,
    certNumber: clip(r.certNumber, 14)?.replace(/\D/g, '') || null,
    gradeCompany: clip(r.gradeCompany, 10)?.toUpperCase() ?? null,
    grade: clip(r.grade, 6),
    legible: r.legible,
    confidence,
    problem: (RETAKE_REASONS as readonly string[]).includes(problemRaw) ? (problemRaw as RetakeReason) : null,
  };
}

/** Vista de lo leído para el cliente (sin campos internos). */
export function readView(a: AiRead): ReadView {
  return {
    name: a.name,
    number: a.number,
    printedTotal: a.printedTotal,
    setHint: a.setHint,
    language: a.language,
    finish: a.finish,
    stamp: a.stamp,
    confidence: a.confidence,
  };
}

/** FT-7/FT-22: costo prellenado = 70 % del mercado de ESA versión, redondeo half-up exacto (`roundHalfUp` de `pricing-curve.ts`). */
export const PHOTO_COST_PCT = 70;
export function photoCostFromMarket(marketCents: number): number {
  return roundHalfUp((marketCents * PHOTO_COST_PCT) / 100);
}
