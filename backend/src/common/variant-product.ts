/**
 * §PRICE-PATTERN (docs/DECISIONES.md): los productos de TCGplayer «X (Master Ball Pattern)», «X (Poke Ball Pattern)», «X (Friend Ball)»,
 * «X (Energy Symbol Pattern)»… son VERSIONES ALTERNAS de la misma carta con su propio precio (a veces 50× el de la carta normal). Se clasifican
 * por el SUFIJO ENTRE PARÉNTESIS AL FINAL del nombre y NO prestan su precio a la carta base.
 *
 * ⭐ UN SOLO CLASIFICADOR (prohibido un regex duplicado): el provider, el import `tcgcsv-set-import` y el job `pattern-reclassify` llaman a
 * `isVariantProductName` (el job NO tiene un patrón en SQL: pre-filtra con `ILIKE` —un superconjunto— y decide aquí). Por eso no puede haber
 * divergencia JS↔SQL con acentos.
 *  - Normalización: NFKD, sin marcas diacríticas, minúsculas («Poké Ball Pattern» ⇒ «poke ball pattern»).
 *  - Sin ReDoS: nombres de más de {@link MAX_PRODUCT_NAME_LENGTH} caracteres NUNCA son variante (el clasificador de `kind` los manda a `other`),
 *    y el sufijo se extrae con búsqueda LINEAL del último «(»; la lista de palabras se prueba solo sobre esa subcadena (≤ 200).
 */
import { normalizeMatchText } from './card-version';

export const MAX_PRODUCT_NAME_LENGTH = 200;

/** §BALL: el acabado de toda versión con patrón (impresión de reverso; TCGCSV la rotula «Holofoil» por tener un solo subtipo). `CardProduct.finishes` NO se toca. */
export const PATTERN_FINISH = 'reverse_holo' as const;

/** Las palabras que hacen «versión alterna» a un sufijo `( … )`, con límite de palabra (sobre texto YA normalizado, sin acentos). */
const VARIANT_WORDS = /\b(?:pattern|[a-z]*ball|energy symbol)\b/;

/** NFKD + sin marcas diacríticas + minúsculas (no toca espacios ni símbolos: el sufijo se busca con «(» y «)» reales). */
function foldName(name: string): string {
  return name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** El contenido del paréntesis FINAL (`X (contenido)` ⇒ `contenido`), o `null` si el nombre no termina en un paréntesis simple. Lineal. */
export function trailingParenthetical(name: string): string | null {
  const t = name.trimEnd();
  if (!t.endsWith(')')) return null;
  const open = t.lastIndexOf('(');
  if (open < 0) return null;
  const inner = t.slice(open + 1, -1);
  return inner.includes(')') ? null : inner; // `[^)]*`: sin «)» dentro
}

/** Solo el paréntesis FINAL: «Ultra Ball», «Poké Ball» (cartas de entrenador, sin paréntesis) NO califican. */
export function isVariantProductName(name: string | null | undefined): boolean {
  return variantInnerOf(name) != null;
}

/** El paréntesis final YA plegado (sin acentos, minúsculas) si es de «versión alterna»; `null` si no. UN solo lugar que aplica `VARIANT_WORDS`. */
function variantInnerOf(name: string | null | undefined): string | null {
  if (typeof name !== 'string' || name.length === 0 || name.length > MAX_PRODUCT_NAME_LENGTH) return null;
  const inner = trailingParenthetical(name);
  if (inner == null) return null;
  const folded = foldName(inner);
  return VARIANT_WORDS.test(folded) ? folded : null;
}

/** §BALL: sufijos que mandan sobre el patrón (promo/deck exclusive): «(Ball League)» NO es un patrón. */
const NON_PATTERN_WORDS = /\b(?:promo|staff|league|prerelease|pre-release|jumbo|exclusive)\b/;

/** §BALL: el código de patrón y su rótulo original. */
export interface PatternParse {
  /** `^[a-z][a-z0-9_]{0,39}$`. */
  code: string;
  /** Texto original del sufijo («Poke Ball Pattern»); lo que se muestra si el front no traduce el código. */
  label: string;
}

/** §BALL: cota del rótulo guardado (`CardProduct.patternLabel`). */
export const MAX_PATTERN_LABEL_LENGTH = 100;
const MAX_PATTERN_CODE_LENGTH = 40;

/**
 * §BALL ⭐ LA ÚNICA FUNCIÓN que convierte el nombre de un producto TCGplayer en el código de patrón (prohibido un segundo regex): se apoya en
 * `variantInnerOf` (el mismo sufijo que decide `isVariantProductName`). «Poke Ball Pattern»/«Poke Ball»/«Pokéball» ⇒ `poke_ball`;
 * «Energy Symbol Pattern» ⇒ `energy_symbol`; sin lista de sets ni de códigos. Slug vacío o > 40 ⇒ `other` (+ rótulo original).
 */
export function parsePatternSuffix(name: string | null | undefined): PatternParse | null {
  const folded = variantInnerOf(name);
  if (folded == null || NON_PATTERN_WORDS.test(folded)) return null;
  const original = (trailingParenthetical(name as string) ?? '').trim().replace(/\s+/g, ' ');
  const label = original.slice(0, MAX_PATTERN_LABEL_LENGTH);
  const words = folded
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0)
    .flatMap((w) => (w.length > 4 && w.endsWith('ball') ? [w.slice(0, -4), 'ball'] : [w]));
  if (words[words.length - 1] === 'pattern') words.pop();
  const slug = words.join('_');
  if (!/^[a-z][a-z0-9_]*$/.test(slug) || slug.length > MAX_PATTERN_CODE_LENGTH) return { code: 'other', label };
  return { code: slug, label };
}

/** Códigos con rótulo es/en en el front (API_CONTRACT_BALL §4); cualquier otro se avisa una vez (`catalog.pattern_new_code`). */
export const KNOWN_PATTERN_CODES: ReadonlySet<string> = new Set(['poke_ball', 'master_ball', 'friend_ball', 'love_ball', 'quick_ball', 'dusk_ball', 'energy_symbol']);

/** El patrón de un producto YA clasificado `variant`: lo que dice `parsePatternSuffix`, o `other` + el paréntesis original si el nombre es raro. Nunca `null`. */
export function patternOfVariantName(name: string): PatternParse {
  return parsePatternSuffix(name) ?? { code: 'other', label: (trailingParenthetical(name) ?? name).trim().replace(/\s+/g, ' ').slice(0, MAX_PATTERN_LABEL_LENGTH) };
}

/** Pre-filtro SQL (`ILIKE`, un SUPERCONJUNTO barato) para el job: la decisión final la toma `isVariantProductName`. */
export const VARIANT_PRODUCT_PREFILTER_LIKE: readonly string[] = ['%ball%', '%pattern%', '%energy symbol%'];

/** Preferencia de producto para el desempate (§PRICE-PATTERN punto 3): 0 = ES el ancla de la carta; 1 = nombre exacto; 2 = el resto. */
export type ProductPreference = 0 | 1 | 2;

export function productPreferenceOf(
  product: { tcgplayerProductId: number; name: string },
  card: { tcgplayerId: string | null; name: string },
): ProductPreference {
  if (card.tcgplayerId != null && String(product.tcgplayerProductId) === card.tcgplayerId) return 0;
  if (normalizeMatchText(product.name) === normalizeMatchText(card.name)) return 1;
  return 2;
}

/**
 * §PRICE-PATTERN v2 (docs/DECISIONES.md punto 6.1) — ⭐ LA ÚNICA FUNCIÓN de «variante efectiva» (guardia CA-9: ningún segundo cálculo).
 *
 * Un producto `variant` («… Pattern/Ball/Energy Symbol») cuenta como TAL para un combo carta×acabado solo si la carta tiene en ese combo ≥ 1
 * producto NO `variant` con precio de mercado > 0 (un precio genérico sin producto —`kind: null`: PPT, manual…— también es «base»). Si no lo
 * tiene, el patrón ES el producto base de ese combo; con varios patrones únicos gana el de MENOR precio (desempate `tcgplayerProductId` asc):
 * jamás infla. Pura: el llamador le da las filas (market > 0, la vigente por producto) y recibe las claves de los productos que SÍ valen.
 * El job la llama con `kind: 'variant'` también para los candidatos aún no reclasificados (simulación), la lectura y el reconciliador con el real.
 */
export interface EffectiveVariantRow {
  cardId: string;
  productType: string;
  gradeKey: string;
  finish: string;
  /** `null` = precio genérico sin producto (PPT, pokemontcg.io, manual): cuenta como base. */
  cardProductId: string | null;
  kind: string | null;
  tcgplayerProductId: number | null;
  /** Mercado vigente > 0 (las filas sin precio no se pasan). */
  cents: number;
}

/** `cardProductId|productType|gradeKey|finish` — la clave de un producto variante EFECTIVO en un combo. */
export function effectiveVariantKey(r: { cardProductId: string; productType: string; gradeKey: string; finish: string }): string {
  return `${r.cardProductId}|${r.productType}|${r.gradeKey}|${r.finish}`;
}

export function effectiveVariantKeys(rows: readonly EffectiveVariantRow[]): Set<string> {
  const groups = new Map<string, EffectiveVariantRow[]>();
  for (const r of rows) {
    if (!(r.cents > 0)) continue;
    const k = `${r.cardId}|${r.productType}|${r.gradeKey}|${r.finish}`;
    const arr = groups.get(k);
    if (arr) arr.push(r);
    else groups.set(k, [r]);
  }
  const out = new Set<string>();
  for (const g of groups.values()) {
    if (g.some((r) => r.kind !== 'variant')) continue; // hay base con precio ⇒ el patrón es versión aparte
    const vs = g.filter((r) => r.cardProductId != null);
    if (vs.length === 0) continue;
    vs.sort((a, b) => a.cents - b.cents || (a.tcgplayerProductId ?? Number.MAX_SAFE_INTEGER) - (b.tcgplayerProductId ?? Number.MAX_SAFE_INTEGER));
    const w = vs[0];
    out.add(effectiveVariantKey({ cardProductId: w.cardProductId!, productType: w.productType, gradeKey: w.gradeKey, finish: w.finish }));
  }
  return out;
}
