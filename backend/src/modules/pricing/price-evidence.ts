/**
 * price-evidence.ts — §PRECIO-EVIDENCIA (API_CONTRACT_PRECIO_EVIDENCIA PE-2/PE-4/PE-5/PE-6/PE-7/PE-8/PE-14). MÓDULO PURO (sin infra).
 *
 * 💰 Todo en centavos ENTEROS de USD, sin float en las decisiones (las razones se comparan multiplicando).
 *  - PE-2: clase local de cada producto×acabado del feed TCGCSV (0 créditos): `coherente` | `sospechosa` | `mercado_bajo` | `clase_d`.
 *  - PE-4: veredicto de una sospechosa a partir de las ventas NM de 90 días que contestó PPT.
 *  - PE-5/6/7: referencia mostrada (mid), ancla de compra y ancla de venta de piezas PROPIAS.
 *  - PE-8: reglas del freno (`brakeDecision`), puras.
 */

export type EvidenceVerdict = 'coherente' | 'sospechosa' | 'respaldada' | 'sin_respaldo' | 'sin_verificar' | 'mercado_bajo';
/** PE-2. `clase_d` = el feed no trae market (no hay fila que emitir): sin cambio. */
export type LocalClass = 'coherente' | 'sospechosa' | 'mercado_bajo' | 'clase_d';
export type SellPolicy = 'listado' | 'alto';

/** PE-4: ventas mínimas (y razón market/high a partir de la cual se exigen 5). */
export const MIN_SALES = 3;
export const MIN_SALES_EXTREME = 5;
/** PE-4: «ventas a 0.67-1.5× del market». */
export const SALE_BAND_LOW_PCT = 67;
export const SALE_BAND_HIGH_PCT = 150;
/** PE-4: memoria de una `respaldada` y tolerancia del market respecto del verificado. */
export const MEMORY_DAYS = 14;
export const MEMORY_TOLERANCE_PCT = 10;
/** PE-8 (a2)/PE-9: un salto de ×1.5 o más se retiene / se avisa. */
export const EVIDENCE_JUMP_FACTOR = 1.5;
/** PE-14: porcentaje mínimo de filas que deben seguir trayendo low/mid/high. */
export const FUSE_MIN_ARRIVAL_PCT = 90;
/** Tope defensivo de ventas por punto de historia (un `volume` absurdo no infla el conteo). */
export const MAX_VOLUME_PER_POINT = 1000;

export interface EvidenceNumbers {
  marketCents: number | null;
  lowCents: number | null;
  midCents: number | null;
  highCents: number | null;
}

const pos = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/**
 * PE-2 — clase local. `market ausente/≤0` ⇒ clase D. `market > 1.5×high` (con high > 0) ⇒ sospechosa (`2·market > 3·high`, entero exacto).
 * `market < low` ⇒ mercado_bajo (NO se toca: solo auditoría). Sin high (null/0) ⇒ no hay con qué contradecir ⇒ coherente.
 * Mismo orden que `t1.py` (el techo se mira antes que el piso).
 */
export function classifyLocal(e: EvidenceNumbers): LocalClass {
  if (!pos(e.marketCents)) return 'clase_d';
  if (pos(e.highCents) && 2 * e.marketCents > 3 * e.highCents) return 'sospechosa';
  if (pos(e.lowCents) && e.marketCents < e.lowCents) return 'mercado_bajo';
  return 'coherente';
}

/** Veredictos guardados que la falta de `high` de hoy NO absuelve (PE-2 «clase efectiva»). */
export const NOT_ABSOLVED_BY_MISSING_HIGH: readonly string[] = ['sin_respaldo', 'sin_verificar', 'sospechosa', 'respaldada'];

/**
 * PE-2 — CLASE EFECTIVA: market > 0, sin `high` (null/0) y veredicto GUARDADO no absuelto ⇒ `sospechosa` (la ausencia del dato no absuelve; se apoya en el
 * veredicto, no en el `high` guardado, así que se sostiene en la 2.ª corrida del día y los siguientes). Si no, la clase local. Pura.
 */
export function effectiveClass(e: EvidenceNumbers, storedVerdict: string | null | undefined): LocalClass {
  if (pos(e.marketCents) && !pos(e.highCents) && storedVerdict != null && NOT_ABSOLVED_BY_MISSING_HIGH.includes(storedVerdict)) return 'sospechosa';
  return classifyLocal(e);
}

/** Una venta (o varias al mismo precio): estadísticos PONDERADOS, nunca se expande el volumen en una lista. */
export interface SalePoint {
  cents: number;
  n: number;
}
export type SaleInput = number | SalePoint;
/** Un precio de venta fuera de (0, 10^8] centavos USD (1 M USD) se descarta: ni desborda INT4 ni mueve una mediana. */
export const MAX_SALE_CENTS = 100_000_000;
/** Tope de puntos de historia leídos (90 días traen ≤ ~90; lo demás es una respuesta anómala). */
export const MAX_HISTORY_POINTS = 400;

/** Normaliza (número = una venta), descarta lo inválido y ordena por precio. */
export function toPoints(list: readonly SaleInput[]): SalePoint[] {
  const out: SalePoint[] = [];
  for (const x of list) {
    const p = typeof x === 'number' ? { cents: x, n: 1 } : x;
    if (!Number.isInteger(p.cents) || p.cents <= 0 || p.cents > MAX_SALE_CENTS || !Number.isInteger(p.n) || p.n <= 0) continue;
    out.push({ cents: p.cents, n: p.n });
  }
  return out.sort((a, b) => a.cents - b.cents);
}

/** Total de ventas (suma de pesos). */
export function totalSales(list: readonly SaleInput[]): number {
  return toPoints(list).reduce((acc, p) => acc + p.n, 0);
}

/** Mediana entera PONDERADA (par: promedio hacia abajo de los dos centrales). `null` si no hay datos. */
export function medianCents(values: readonly SaleInput[]): number | null {
  const pts = toPoints(values);
  const total = pts.reduce((acc, p) => acc + p.n, 0);
  if (total === 0) return null;
  const at = (rank: number): number => {
    let seen = 0;
    for (const p of pts) {
      seen += p.n;
      if (rank < seen) return p.cents;
    }
    return pts[pts.length - 1].cents;
  };
  const lo = at((total - 1) >> 1);
  const hi = at(total >> 1);
  return total % 2 === 1 ? lo : Math.floor((lo + hi) / 2);
}

/** Ventas dentro de la banda 0.67-1.5× del market (entero exacto). */
export function salesNearMarket(sales: readonly SaleInput[], marketCents: number): SalePoint[] {
  return toPoints(sales).filter((p) => p.cents * 100 >= SALE_BAND_LOW_PCT * marketCents && p.cents * 100 <= SALE_BAND_HIGH_PCT * marketCents);
}

/** PE-4: ventas exigidas — 3, o 5 si market/high ≥ 5 o si NO hay `high` (sin razón market/high, umbral estricto). */
export function requiredSales(marketCents: number, highCents: number | null | undefined): number {
  if (!pos(highCents)) return MIN_SALES_EXTREME;
  return marketCents >= 5 * highCents ? MIN_SALES_EXTREME : MIN_SALES;
}

/**
 * PE-4 — veredicto de una sospechosa CUANDO PPT contestó de verdad: `respaldada` con ≥ 3 ventas NM de 90 días a 0.67-1.5× del market
 * (≥ 5 si market/high ≥ 5); si no, `sin_respaldo` («una venta no hace mercado»).
 */
export function verdictFromSales(marketCents: number, highCents: number | null | undefined, salesCents: readonly SaleInput[]): 'respaldada' | 'sin_respaldo' {
  return totalSales(salesNearMarket(salesCents, marketCents)) >= requiredSales(marketCents, highCents) ? 'respaldada' : 'sin_respaldo';
}

/**
 * PE-4 — memoria: una `respaldada` dura 14 días sin reconsultar mientras el market siga a ±10 % del verificado.
 * `checkedAt` = cuándo la confirmó PPT.
 */
export function memoryHolds(
  prev: { verdict: string; verifiedMarketUsdCents: number | null; pptCheckedAt: Date | null } | undefined | null,
  marketCents: number,
  now: Date,
): boolean {
  if (!prev || prev.verdict !== 'respaldada' || !pos(prev.verifiedMarketUsdCents) || !prev.pptCheckedAt) return false;
  const ageMs = now.getTime() - prev.pptCheckedAt.getTime();
  if (ageMs < 0 || ageMs > MEMORY_DAYS * 86_400_000) return false;
  return Math.abs(marketCents - prev.verifiedMarketUsdCents) * 100 <= MEMORY_TOLERANCE_PCT * prev.verifiedMarketUsdCents;
}

/** `true` ⇒ el veredicto corta el market (la referencia que se emite es el mid). */
export const isCutVerdict = (v: string): boolean => v === 'sin_respaldo' || v === 'sin_verificar';

/**
 * PE-5 — la referencia que la regla emite HOY para la fila: el market salvo en `sin_respaldo`/`sin_verificar`, donde es el mid.
 * `null` ⇒ no hay con qué emitir (sin mid): la fila NO se emite y la referencia previa queda (STALE, nunca un número inventado).
 */
export function emittedReference(verdict: string, marketCents: number, midCents: number | null): number | null {
  if (!isCutVerdict(verdict)) return marketCents;
  return pos(midCents) ? Math.min(midCents, marketCents) : null;
}

/** Resumen de las ventas NM de 90 días del mismo acabado (lo que se guarda en `PriceEvidence`); `n = 0` si PPT no contestó. */
export interface SalesSummary {
  n: number;
  medianCents: number | null;
  maxCents: number | null;
}

export function summarizeSales(sales: readonly SaleInput[]): SalesSummary {
  const pts = toPoints(sales);
  let max: number | null = null;
  for (const p of pts) if (max == null || p.cents > max) max = p.cents;
  return { n: pts.reduce((acc, p) => acc + p.n, 0), medianCents: medianCents(pts), maxCents: max };
}

export interface AnchorInput {
  verdict: EvidenceVerdict;
  marketCents: number;
  midCents: number | null;
  sales: SalesSummary;
}

/**
 * PE-5/PE-6 — ancla de compra. En las demás veredictos = market. En `sin_respaldo`/`sin_verificar`: min(mid, mediana de ventas NM 90 d si
 * hay ≥ 3), nunca el market descartado. Sin señal creíble (sin mid y < 3 ventas) ⇒ `null` (sin oferta de compra).
 */
export function buyAnchor(i: AnchorInput): number | null {
  if (!isCutVerdict(i.verdict)) return i.marketCents;
  const med = i.sales.n >= MIN_SALES ? i.sales.medianCents : null;
  const mid = pos(i.midCents) ? i.midCents : null;
  const raw = mid != null && med != null ? Math.min(mid, med) : (mid ?? med);
  return raw == null ? null : Math.min(raw, i.marketCents); // tope: nunca más que el market del día (PE-5)
}

/**
 * PE-6 — ¿el mid del listado es SEÑAL? Debe cumplir low ≤ mid ≤ high con los campos presentes (> 0); un listado incoherente (mid invertido, low > mid)
 * ⇒ `null`: el mid no se emite ni ancla nada. Pura.
 */
export function usableMid(lowCents: number | null | undefined, midCents: number | null | undefined, highCents: number | null | undefined): number | null {
  if (!pos(midCents)) return null;
  if (pos(lowCents) && lowCents > midCents) return null;
  if (pos(highCents) && midCents > highCents) return null;
  return midCents;
}

/**
 * PE-5/PE-7 — ancla de venta de piezas PROPIAS. `listado` = mid; `alto` = max(mid, venta NM más alta de 90 d), tope market. Ancla ≤ market
 * siempre. `sin_verificar` ⇒ `null`: la pieza propia CONSERVA su último precio (ni sube ni baja). Sin señal ⇒ `null` igual. En las demás
 * veredictos = market.
 */
export function sellOwnAnchor(i: AnchorInput, policy: SellPolicy): number | null {
  if (i.verdict === 'sin_verificar') return null;
  if (i.verdict !== 'sin_respaldo') return i.marketCents;
  const mid = pos(i.midCents) ? i.midCents : null;
  const med = i.sales.n >= MIN_SALES ? i.sales.medianCents : null;
  const maxSale = i.sales.n > 0 ? i.sales.maxCents : null;
  let anchor: number | null;
  if (policy === 'alto') {
    const cands = [mid, maxSale].filter((x): x is number => x != null && x > 0);
    anchor = cands.length > 0 ? Math.max(...cands) : null;
  } else {
    anchor = mid ?? med;
  }
  return anchor == null ? null : Math.min(anchor, i.marketCents);
}

/** PE-9: ¿el cambio del precio emitido es ≥ ×1.5 (hacia arriba o hacia abajo)? Entero exacto: `2·hi ≥ 3·lo`. */
export function isBigChange(beforeCents: number, afterCents: number): boolean {
  if (!(beforeCents > 0) || !(afterCents > 0)) return false;
  const hi = Math.max(beforeCents, afterCents);
  const lo = Math.min(beforeCents, afterCents);
  return 2 * hi >= 3 * lo;
}

/**
 * PE-14 — fusible. `true` ⇒ no se aplica veredicto nuevo ese día: demasiadas sospechosas, o low/mid/high llegan en < 90 % de las filas que
 * ayer los traían (cada campo por separado).
 */
export function fuseTripped(input: {
  suspects: number;
  maxSuspects: number;
  /** Por campo: filas que ayer lo traían y de ésas las que hoy lo traen. */
  arrival: { low: { had: number; has: number }; mid: { had: number; has: number }; high: { had: number; has: number } };
}): { tripped: boolean; reason: 'suspects' | 'arrival' | null } {
  if (input.suspects > input.maxSuspects) return { tripped: true, reason: 'suspects' };
  for (const f of [input.arrival.low, input.arrival.mid, input.arrival.high]) {
    if (f.had > 0 && f.has * 100 < FUSE_MIN_ARRIVAL_PCT * f.had) return { tripped: true, reason: 'arrival' };
  }
  return { tripped: false, reason: null };
}

/**
 * PE-8 — freno para una fila cuya referencia de hoy es el MID (`sin_respaldo`/`sin_verificar`), en `on`:
 *  (a) bajada (mid < publicado) ⇒ publica el mismo día, sin retención (`evidence_cut`);
 *  (a2) subida ≥ 1.5× ⇒ se retiene como cualquier salto (sin consenso de ≥ 2 familias);
 *  si no, sigue el árbol normal. Pura: recibe el candidato y la base ya en MXN.
 */
export function brakeDecision(candidateMxnCents: number, baselineMxnCents: number | null, hasConsensus: boolean): 'publish_cut' | 'hold' | 'normal' {
  if (baselineMxnCents == null || baselineMxnCents <= 0 || candidateMxnCents <= 0) return 'normal';
  if (candidateMxnCents < baselineMxnCents) return 'publish_cut';
  if (isBigChange(baselineMxnCents, candidateMxnCents) && !hasConsensus) return 'hold';
  return 'normal';
}

/** Historia NM de PPT → ventas ponderadas (cada punto aporta `volume` ventas a su `market`; NUNCA se expande). Solo puntos de ≤ 90 días y de precio sano. */
export function salesFromHistory(
  history: ReadonlyArray<{ date?: unknown; market?: unknown; volume?: unknown }>,
  now: Date,
): SalePoint[] {
  const out: SalePoint[] = [];
  const cutoff = now.getTime() - 90 * 86_400_000;
  for (const p of history.slice(0, MAX_HISTORY_POINTS)) {
    const t = typeof p.date === 'string' ? Date.parse(p.date) : NaN;
    if (!Number.isFinite(t) || t < cutoff || t > now.getTime() + 86_400_000) continue;
    const vol = typeof p.volume === 'number' && Number.isFinite(p.volume) ? Math.min(Math.floor(p.volume), MAX_VOLUME_PER_POINT) : 0;
    const price = typeof p.market === 'number' && Number.isFinite(p.market) ? Math.round(p.market * 100) : 0;
    if (vol <= 0 || price <= 0 || price > MAX_SALE_CENTS) continue;
    out.push({ cents: price, n: vol });
  }
  return out;
}

/** Acabado nuestro → nombres de `subTypeName` de TCGplayer/PPT (la historia de PPT viene por subtipo). */
export const FINISH_TO_PPT_VARIANTS: Readonly<Record<string, readonly string[]>> = {
  normal: ['Normal'],
  holofoil: ['Holofoil'],
  reverse_holo: ['Reverse Holofoil'],
  first_edition_holofoil: ['1st Edition Holofoil'],
};

export type PptEvidenceAnswer =
  | { kind: 'answered'; salesCents: SalePoint[] }
  | { kind: 'no_variant' }
  | { kind: 'failed'; reason: 'http' | 'daily_limit' | 'no_key' | 'shape' };

/** Extrae la historia NM del subtipo pedido de la respuesta de PPT (`data.priceHistory.variants[subtipo]['Near Mint'].history`). */
export function parsePptEvidence(body: unknown, finish: string, now: Date): PptEvidenceAnswer {
  const root = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  let data: unknown = root?.['data'];
  if (Array.isArray(data)) data = data[0];
  const d = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  const ph = d?.['priceHistory'];
  const variants = ph && typeof ph === 'object' ? (ph as Record<string, unknown>)['variants'] : null;
  if (!variants || typeof variants !== 'object') return { kind: 'failed', reason: 'shape' };
  const wanted = FINISH_TO_PPT_VARIANTS[finish] ?? [];
  for (const name of wanted) {
    const v = (variants as Record<string, unknown>)[name];
    if (!v || typeof v !== 'object') continue;
    const nm = (v as Record<string, unknown>)['Near Mint'];
    const hist = nm && typeof nm === 'object' ? (nm as Record<string, unknown>)['history'] : null;
    // El subtipo existe pero sin historia NM ⇒ PPT contestó «no hay ventas» (respuesta real).
    return { kind: 'answered', salesCents: Array.isArray(hist) ? salesFromHistory(hist as never[], now) : [] };
  }
  return { kind: 'no_variant' };
}
