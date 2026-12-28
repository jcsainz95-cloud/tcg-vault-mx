/**
 * §ALTA-LOTE — modelo PURO del lote (sin React, sin red): líneas, versiones, costo, avisos y totales.
 *
 * Dinero (AL-12, AL-15): todo en centavos enteros; el cero SOLO marcando regalo; mal escrito o vacío es «falta». Los
 * precios llegan de la consulta del servidor y **no se guardan**: el sugerido se deriva al pintar, nunca se escribe en
 * la línea mientras nadie lo toque.
 */
import { acquisitionCostFor } from '@/lib/api/inventory-cost';
import type { AltaBatchRequest, AltaBatchResponse, PreviewCard, PreviewVersion, UnpublishedReason } from '@/lib/api/inventory-alta';
import type {
  BatchCreateInventoryRequest,
  BatchInventoryItemInput,
  CardDTO,
  CardLanguage,
  Finish,
  FinishLabel,
  PatternDTO,
  StampDTO,
} from '@/types/contract';

export const MAX_LINES = 200;
/** `dto.ts:58` `MAX_BATCH_QTY`. */
export const MAX_COPIES = 500;
export const BATCH_MAX_LINES = 50;
export const BATCH_MAX_PIECES = 100;
/** `dto.ts` `MAX_LIST_PRICE_CENTS`: por encima, el servidor rechaza el cuerpo entero. */
export const MAX_COST_CENTS = 100_000_000;

export interface LotCard {
  id: string;
  name: string;
  setName: string;
  setCode: string | null;
  number: string;
  imageSmallUrl: string;
  availableFinishes: Finish[];
}

export interface VersionSel {
  finish: Finish;
  cardProductId?: number;
  /** Código del patrón; ausente en un reverse de carta con patrones = «Reverse normal». */
  pattern?: string;
}

export interface LineFailure {
  code: string;
  message: string;
}

export interface LotLine {
  id: string;
  card: LotCard;
  /** `auto` = aún sin consulta; `pick` = «Elige versión» (§BALL-9); `set` = elegida. */
  versionState: 'auto' | 'pick' | 'set';
  version: VersionSel | null;
  language: CardLanguage;
  qty: number;
  cost: string;
  costTouched: boolean;
  gift: boolean;
  keepDuplicate: boolean;
  failure?: LineFailure;
  /** AL-26 (iii): «Ya entró con otros datos»; apartada, no se reenvía. */
  apart?: { folios: string[] };
}

export type Acquisition = 'compra' | 'aportacion_en_especie';
export type Step = 'armar' | 'revisar' | 'listo';

export interface VersionText {
  language: CardLanguage;
  finishLabel: FinishLabel | null;
  stamp: StampDTO | null;
  pattern: PatternDTO | null;
  /** Reverse sin dibujo de una carta con patrones. */
  normalPattern: boolean;
}

export interface UploadJob {
  lineIds: string[];
  /** Cuerpo de cada línea SIN `qty`, congelado al tocar «Subir». */
  templates: Record<string, BatchInventoryItemInput>;
  labels: Record<string, VersionText>;
  total: number;
  done: number;
  /** Líneas que viajan de una en una (500 con sobre: aislar la mala). */
  isolate: string[];
  /** Última actividad: pasado el plazo, una recarga no reanuda sola. */
  touchedAt: number;
}

export interface Inflight {
  batchKey: string;
  body: AltaBatchRequest;
  lineIds: string[];
  attempts: number;
  lastSentAt: number;
  /** Último envío que se quedó SIN respuesta (AL-26 i): llave nueva nunca antes de 15 min. */
  unansweredAt: number | null;
}

export interface DoneEntry {
  lineId: string;
  name: string;
  label: VersionText | null;
  folios: string[];
  publishedCount: number;
  unpublishedReason: UnpublishedReason | null;
}

export type LotNotice = 'location' | 'auth' | 'conflict' | null;

export interface LotState {
  v: 1;
  lines: LotLine[];
  acq: Acquisition;
  /** `null` = sin tocar: vale `aportacionPctDefault` del servidor. */
  pct: string | null;
  locationId: string;
  step: Step;
  query: string;
  setId: string;
  job: UploadJob | null;
  inflight: Inflight | null;
  done: DoneEntry[];
  /** La subida anterior quedó a medias ⇒ «Listo» junta lo ya creado con lo que se suba ahora. */
  carry: boolean;
  notice: LotNotice;
}

export function emptyLot(): LotState {
  return { v: 1, lines: [], acq: 'compra', pct: null, locationId: '', step: 'armar', query: '', setId: '', job: null, inflight: null, done: [], carry: false, notice: null };
}

export const isBusy = (s: LotState) => s.job !== null || s.inflight !== null;

export function uid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

export function lotCardOf(c: CardDTO): LotCard {
  return {
    id: c.id,
    name: c.name,
    setName: c.setName,
    setCode: c.setPtcgoCode ?? null,
    number: c.number,
    imageSmallUrl: c.imageSmallUrl,
    availableFinishes: c.availableFinishes,
  };
}

export function newLine(card: LotCard): LotLine {
  return { id: uid(), card, versionState: 'auto', version: null, language: 'en', qty: 1, cost: '', costTouched: false, gift: false, keepDuplicate: false };
}

/** AL-5: carta nueva ⇒ línea nueva; presente ⇒ suma a su línea más reciente. `full` = tope de 200 líneas. */
export function tapCard(lines: LotLine[], card: LotCard): { lines: LotLine[]; full: boolean } {
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (l.card.id === card.id && !l.apart) {
      const next = lines.slice();
      next[i] = { ...l, qty: Math.min(MAX_COPIES, l.qty + 1) };
      return { lines: next, full: false };
    }
  }
  return addLine(lines, card);
}

export function addLine(lines: LotLine[], card: LotCard): { lines: LotLine[]; full: boolean } {
  if (lines.length >= MAX_LINES) return { lines, full: true };
  return { lines: [...lines, newLine(card)], full: false };
}

/* ── versiones ── */

export const versionKey = (v: { finish: Finish; cardProductId?: number; pattern?: string }) =>
  `${v.finish}|${v.cardProductId ?? ''}|${v.pattern ?? ''}`;

export const selOf = (v: PreviewVersion): VersionSel => ({
  finish: v.finish,
  ...(v.stamp ? { cardProductId: v.stamp.productId } : {}),
  ...(v.pattern ? { pattern: v.pattern.code } : {}),
});

export const hasPatterns = (card: PreviewCard | undefined) => Boolean(card?.versions?.some((v) => v.pattern));

export function comboFor(card: PreviewCard | undefined, sel: VersionSel | null, language: CardLanguage): PreviewVersion | null {
  if (!card?.versions || !sel) return null;
  const key = versionKey(sel);
  return card.versions.find((v) => v.language === language && versionKey(selOf(v)) === key) ?? null;
}

/** Igual que el alta de hoy: inglés sin liga se crea aunque no tenga precio; una versión no default sin precio, no. */
export function canChoose(v: PreviewVersion | null | undefined): boolean {
  if (!v) return false;
  if (v.unavailableReason == null) return true;
  return v.pattern != null || (v.language === 'en' && v.stamp == null);
}

/** AL-6: al nacer, la primera; con patrones, «Elige versión». */
export function resolveAuto(line: LotLine, card: PreviewCard): LotLine {
  if (line.versionState !== 'auto' || !card.versions) return line;
  if (hasPatterns(card)) return { ...line, versionState: 'pick', version: null };
  const vs = card.versions.filter((v) => v.language === line.language);
  const first = vs.find((v) => !v.stamp && canChoose(v)) ?? vs.find(canChoose) ?? vs[0];
  return first ? { ...line, versionState: 'set', version: selOf(first) } : { ...line, versionState: 'pick', version: null };
}

/** Las versiones distintas (sin idioma) en el orden del servidor. */
export function versionChoices(card: PreviewCard | undefined): PreviewVersion[] {
  const seen = new Map<string, PreviewVersion>();
  for (const v of card?.versions ?? []) if (!seen.has(versionKey(selOf(v)))) seen.set(versionKey(selOf(v)), v);
  return [...seen.values()];
}

export function versionText(card: PreviewCard | undefined, line: LotLine): VersionText {
  const c = comboFor(card, line.version, line.language);
  return {
    language: line.language,
    finishLabel: c?.finishLabel ?? null,
    stamp: c?.stamp ?? null,
    pattern: c?.pattern ?? null,
    normalPattern: hasPatterns(card) && line.version?.finish === 'reverse_holo' && !line.version.pattern && line.version.cardProductId == null,
  };
}

/** Cambiar versión o idioma: un campo de costo VACÍO vuelve a aceptar el sugerido; lo tecleado se respeta. */
export function withVersion(line: LotLine, patch: { version?: VersionSel; language?: CardLanguage }): LotLine {
  return {
    ...line,
    ...patch,
    ...(patch.version ? { versionState: 'set' as const } : {}),
    keepDuplicate: false,
    failure: undefined,
    costTouched: line.cost.trim() === '' ? false : line.costTouched,
  };
}

/* ── costo ── */

export function centsToInput(cents: number): string {
  const whole = Math.trunc(cents / 100);
  const rest = cents - whole * 100;
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(2, '0')}`;
}

export interface Pricing {
  /** `undefined` = no es súper-admin (o el servidor no la mandó): no se pinta nada. */
  sell: number | null | undefined;
  suggested: number | null;
  /** §CONSOLAS-ANCLA: hoy no hay precio comprobado (solo súper-admin). Llega con la consulta; ⛔ no se guarda. */
  noVerified: boolean;
}

export function pricingOf(card: PreviewCard | undefined, line: LotLine, superAdmin: boolean): Pricing {
  const c = comboFor(card, line.version, line.language);
  return {
    sell: superAdmin && c ? c.previewPriceCents : undefined,
    suggested: superAdmin ? (c?.buySuggestedCents ?? null) : null,
    noVerified: superAdmin && c?.buyNoVerifiedPrice === true,
  };
}

/** Lo que muestra el campo: lo tecleado, o el sugerido mientras nadie haya escrito. */
export function costText(line: LotLine, suggested: number | null): string {
  if (line.costTouched) return line.cost;
  return suggested != null && suggested > 0 ? centsToInput(suggested) : '';
}

export function isSuggested(line: LotLine, suggested: number | null): boolean {
  return !line.gift && !line.costTouched && suggested != null && suggested > 0;
}

/** Centavos por pieza, o `null` = «falta». 0 SOLO con regalo. */
export function costCents(line: LotLine, suggested: number | null): number | null {
  const cost = acquisitionCostFor(costText(line, suggested), line.gift);
  if (!cost || cost.cents > MAX_COST_CENTS) return null;
  return cost.cents;
}

/** AL-13: costo y regalo de la primera a todas (vacía ⇒ vacía las demás). */
export function copyFirstCost(lines: LotLine[], firstSuggested: number | null): LotLine[] {
  const first = lines[0];
  if (!first) return lines;
  const cost = costText(first, firstSuggested);
  return lines.map((l, i) => (i === 0 || l.apart ? l : { ...l, cost, costTouched: true, gift: first.gift }));
}

export function parsePct(raw: string): number | null {
  const t = raw.trim();
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n >= 0 && n <= 100 ? n : null;
}

/* ── avisos y totales ── */

export type LineIssue = 'failed' | 'apart' | 'version' | 'cost' | 'price' | 'duplicate';

export interface LineView {
  line: LotLine;
  card: PreviewCard | undefined;
  combo: PreviewVersion | null;
  pricing: Pricing;
  cost: number | null;
  loading: boolean;
  unpriced: boolean;
  duplicateDays: number | null;
  issue: LineIssue | null;
  /** Detiene «Subir» de todo el lote. */
  blocks: boolean;
  /** Entra en la subida. */
  sendable: boolean;
}

export function lineView(line: LotLine, card: PreviewCard | undefined, acq: Acquisition, superAdmin: boolean): LineView {
  const loading = !card?.versions;
  const combo = comboFor(card, line.version, line.language);
  const pricing = pricingOf(card, line, superAdmin);
  const cost = acq === 'compra' ? costCents(line, pricing.suggested) : null;
  const noVersion = !loading && (line.versionState !== 'set' || !canChoose(combo));
  const noCost = !loading && acq === 'compra' && cost == null;
  const unpriced = !loading && combo != null && combo.unavailableReason != null;
  const duplicateDays = !line.keepDuplicate && combo?.recentPurchaseDaysAgo != null ? combo.recentPurchaseDaysAgo : null;
  const issue: LineIssue | null = line.apart
    ? 'apart'
    : line.failure
      ? 'failed'
      : noVersion
        ? 'version'
        : noCost
          ? 'cost'
          : unpriced
            ? 'price'
            : duplicateDays != null
              ? 'duplicate'
              : null;
  const blocks = !line.apart && (loading || noVersion || noCost);
  const sendable = !line.apart && !blocks && !(acq === 'aportacion_en_especie' && unpriced);
  return { line, card, combo, pricing, cost, loading, unpriced, duplicateDays, issue, blocks, sendable };
}

export interface Totals {
  pieces: number;
  paid: number;
  sell: number;
  unpricedPieces: number;
}

/** AL-15: copias × el valor de la consulta; sin precio suma 0 y se anota. */
export function totals(views: LineView[]): Totals {
  const out: Totals = { pieces: 0, paid: 0, sell: 0, unpricedPieces: 0 };
  for (const v of views) {
    out.pieces += v.line.qty;
    if (v.cost != null) out.paid += v.line.qty * v.cost;
    if (v.pricing.sell != null) out.sell += v.line.qty * v.pricing.sell;
    else if (v.unpriced) out.unpricedPieces += v.line.qty;
  }
  return out;
}

/* ── cuerpo de la subida ── */

/** El cuerpo de una línea sin `qty`. En aportación viaja el % y NO el costo (AL-14). */
export function templateOf(v: LineView, opts: { acq: Acquisition; pct: number; locationId: string }): BatchInventoryItemInput {
  const sel = v.line.version!;
  const patterned = hasPatterns(v.card) && sel.finish === 'reverse_holo' && sel.cardProductId == null;
  return {
    cardId: v.line.card.id,
    productType: 'raw',
    rawCondition: 'NM',
    finish: sel.finish,
    ...(v.line.language !== 'en' ? { language: v.line.language } : {}),
    ...(sel.cardProductId != null ? { cardProductId: sel.cardProductId } : {}),
    ...(patterned ? { pattern: sel.pattern ?? null } : {}),
    ...(opts.locationId ? { locationId: opts.locationId } : {}),
    acquisitionType: opts.acq,
    ...(opts.acq === 'compra' ? { acquisitionCostCents: v.cost! } : { acquisitionPct: opts.pct }),
  };
}

/* ── tandas (AL-20, AL-20b) ── */

export interface Chunk {
  lineIds: string[];
  items: BatchInventoryItemInput[];
}

/** La siguiente tanda: ≤ 50 líneas y ≤ 100 piezas; solo una línea de más de 100 copias se reparte. */
export function nextChunk(state: LotState): Chunk {
  const job = state.job;
  const chunk: Chunk = { lineIds: [], items: [] };
  if (!job) return chunk;
  const byId = new Map(state.lines.map((l) => [l.id, l]));
  let pieces = 0;
  for (const id of job.lineIds) {
    const line = byId.get(id);
    if (!line || line.failure || line.apart || line.qty < 1) continue;
    const alone = job.isolate.includes(id);
    if (alone && chunk.items.length > 0) break;
    const room = BATCH_MAX_PIECES - pieces;
    const qty = Math.min(line.qty, BATCH_MAX_PIECES);
    if (qty > room || chunk.items.length >= BATCH_MAX_LINES) break;
    chunk.lineIds.push(id);
    chunk.items.push({ ...job.templates[id], qty });
    pieces += qty;
    if (alone) break;
  }
  return chunk;
}

/** Cierra una tanda contestada en UNA sola escritura: baja copias, guarda folios y marca lo que falló. */
export function applyResponse(state: LotState, inflight: Inflight, res: AltaBatchResponse): LotState {
  let lines = state.lines.slice();
  const done = state.done.map((d) => ({ ...d, folios: d.folios.slice() }));
  let created = 0;
  for (const r of res.results) {
    const id = inflight.lineIds[r.index];
    const line = lines.find((l) => l.id === id);
    if (!line) continue;
    if (!r.ok) {
      lines = lines.map((l) => (l.id === id ? { ...l, failure: r.error } : l));
      continue;
    }
    const sent = inflight.body.items[r.index]?.qty ?? r.folios.length;
    created += sent;
    const left = line.qty - sent;
    lines = left > 0 ? lines.map((l) => (l.id === id ? { ...l, qty: left } : l)) : lines.filter((l) => l.id !== id);
    let entry = done.find((d) => d.lineId === id);
    if (!entry) {
      entry = { lineId: id, name: line.card.name, label: state.job?.labels[id] ?? null, folios: [], publishedCount: 0, unpublishedReason: null };
      done.push(entry);
    }
    entry.folios.push(...r.folios);
    entry.publishedCount += r.publishedCount ?? (r.published ? r.folios.length : 0);
    entry.unpublishedReason = r.unpublishedReason ?? entry.unpublishedReason;
  }
  return { ...state, lines, done, inflight: null, job: state.job ? { ...state.job, done: state.job.done + created } : null };
}

/** Folios consecutivos (`INV-000101`…`INV-000103`) se muestran como rango; si no, la lista. */
export function folioRange(folios: string[]): { from: string; to: string } | null {
  if (folios.length < 2) return null;
  const parsed = folios.map((f) => /^(.*?)(\d+)$/.exec(f));
  for (let i = 1; i < parsed.length; i++) {
    const a = parsed[i - 1];
    const b = parsed[i];
    if (!a || !b || a[1] !== b[1] || Number(b[2]) !== Number(a[2]) + 1) return null;
  }
  return { from: folios[0], to: folios[folios.length - 1] };
}
