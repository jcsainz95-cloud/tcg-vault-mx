/**
 * card-fuzzy.ts — §BUSCADOR (API_CONTRACT_BUSCADOR §1). Parte PURA del respaldo difuso del buscador de cartas: plegado, distancia
 * Damerau-Levenshtein (una transposición = 1), umbrales por longitud y elección con empate. Sin BD, sin red, sin regex con texto del usuario.
 * La consulta de candidatos (pg_trgm) vive en `catalog/card-name-matcher.service.ts`; este fichero decide.
 */

/** Plegado `fold(x)`: minúsculas + sin acentos + espacios colapsados. MISMA función que `tcg_fold()` en SQL (BUS-2). */
export function tcgFold(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[øØ]/g, 'o')
    .replace(/[æÆ]/g, 'ae')
    .replace(/[œŒ]/g, 'oe')
    .replace(/ß/g, 'ss')
    .replace(/[łŁ]/g, 'l')
    .replace(/[đĐ]/g, 'd')
    .replace(/[‘’‚′]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Solo letras y dígitos (para comparar «mr mime» con «Mr. Mime»). */
export function squash(folded: string): string {
  return folded.replace(/[^a-z0-9]+/g, '');
}

/** Damerau-Levenshtein (variante OSA: transposición adyacente = 1). PURA. */
export function damerauLevenshtein(a: string, b: string): number {
  const n = a.length;
  const m = b.length;
  if (n === 0) return m;
  if (m === 0) return n;
  const d: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 0; i <= n; i++) d[i][0] = i;
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[n][m];
}

/** Longitud mínima (sin espacios) para activar el difuso: menos ⇒ solo subcadena. */
export const FUZZY_MIN_LEN = 4;

/** Umbral de aceptación sobre `fold(q)` sin espacios: 4–5 ⇒ 1; 6–9 ⇒ 2; ≥ 10 ⇒ 3; < 4 ⇒ -1 (sin difuso). */
export function fuzzyThreshold(len: number): number {
  if (len < FUZZY_MIN_LEN) return -1;
  if (len <= 5) return 1;
  if (len <= 9) return 2;
  return 3;
}

export interface FuzzyGroup {
  /** Prefijo plegado (sin espacios) con el que se compara; las cartas «Gengar» y «Gengar ex» comparten el grupo `gengar`. */
  key: string;
  distance: number;
  /** Nombres EXACTOS del catálogo del grupo. */
  names: string[];
}

/** Palabras alfanuméricas del nombre ya plegado. */
function wordsOf(folded: string): string[] {
  return folded.split(/[^a-z0-9]+/).filter(Boolean);
}

/**
 * Re-rank: agrupa los nombres candidatos por el prefijo (de 1 a `maxWords` palabras) que más se acerca a `q` y devuelve los grupos
 * ordenados por distancia, luego `key`. `qFolded` ya viene plegado. No filtra por umbral (lo hace `chooseFuzzy`).
 */
export function rankFuzzy(qFolded: string, candidateNames: string[], maxWords = 6): FuzzyGroup[] {
  const q = squash(qFolded);
  const groups = new Map<string, FuzzyGroup>();
  for (const name of candidateNames) {
    const words = wordsOf(tcgFold(name));
    if (words.length === 0) continue;
    let best = { d: Number.POSITIVE_INFINITY, key: '' };
    let prefix = '';
    for (let j = 0; j < Math.min(words.length, maxWords); j++) {
      prefix += words[j];
      if (prefix.length > q.length + 3) break; // ya no puede acercarse
      const d = damerauLevenshtein(q, prefix);
      if (d < best.d) best = { d, key: prefix };
    }
    if (!Number.isFinite(best.d)) continue;
    const g = groups.get(best.key) ?? { key: best.key, distance: best.d, names: [] };
    g.names.push(name);
    groups.set(best.key, g);
  }
  return [...groups.values()].sort((a, b) => a.distance - b.distance || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export type FuzzyChoice =
  | { kind: 'winner'; group: FuzzyGroup }
  | { kind: 'tie'; groups: FuzzyGroup[] }
  | { kind: 'none' };

/**
 * Decisión (§1.2): el mejor gana solo si cumple el umbral y su distancia es ESTRICTAMENTE menor que la del segundo grupo; si no, empate
 * (`tie`, con los grupos que cumplen el umbral) o nada. Nunca se corrige con duda.
 */
export function chooseFuzzy(qFolded: string, groups: FuzzyGroup[]): FuzzyChoice {
  const th = fuzzyThreshold(squash(qFolded).length);
  if (th < 0) return { kind: 'none' };
  const ok = groups.filter((g) => g.distance <= th);
  if (ok.length === 0) return { kind: 'none' };
  const second = groups[1];
  if (ok.length === 1 || (second && ok[0].distance < second.distance)) return { kind: 'winner', group: ok[0] };
  return { kind: 'tie', groups: ok };
}

/** Nombre representativo de un grupo: el de menos palabras/caracteres (p. ej. «Gengar» antes que «Gengar ex»), luego alfabético. */
export function representativeName(names: string[]): string {
  return [...names].sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))[0];
}

// ── Familia (especie) ── §BUSCADOR B-3: se sugiere y se cuenta por Pokémon, no por el nombre completo de la carta más corto.
const TRAILING_MECHANIC = /[\s\-‑–]+(?:v[\s-]?union|vmax|vstar|v|ex|gx|break|prime|legend|star|lv\.?\s?x|☆|δ)\s*$/iu;
const LEADING_FORM = /^(?:radiant|galarian|alolan|hisuian|paldean|dark|light|shining|mega|primal|m)\s+(?=\S)/iu;
const POSSESSIVE = /^[\p{L}0-9.]+(?:\s+[\p{L}0-9.]+)?['’]s\s+(?=\S)/u;

/**
 * Nombre de la ESPECIE de una carta: quita mecánicas finales como palabras completas (V, VMAX, VSTAR, V-UNION, ex, GX, BREAK, LV.X, Prime, ☆, δ…) y
 * prefijos de forma (Radiant/Galarian/Alolan/Hisuian/Paldean/Dark/Light/Shining/Mega/Primal/M, «Team Rocket's X», «Blaine's X»).
 * «Zeraora VMAX» ⇒ «Zeraora»; «Mewtwo» ⇒ «Mewtwo» (≠ «Mew»). Sin nada que quitar ⇒ el nombre tal cual. Límite: las cartas de equipo
 * («Gengar & Mimikyu-GX» ⇒ «Gengar & Mimikyu») son otra familia.
 */
export function speciesName(name: string): string {
  let out = name.trim();
  for (let i = 0; i < 3; i++) {
    const next = out.replace(POSSESSIVE, '').replace(LEADING_FORM, '');
    if (next === out || next.trim() === '') break;
    out = next;
  }
  for (let i = 0; i < 4; i++) {
    const next = out.replace(TRAILING_MECHANIC, '');
    if (next === out || next.trim() === '') break;
    out = next;
  }
  return out.trim() || name.trim();
}

/** Llave de familia: plegado y sin separadores («Mr. Mime» ⇒ `mrmime`). */
export const speciesKey = (name: string): string => squash(tcgFold(speciesName(name)));

/** Nombre de especie representativo de un conjunto de nombres de carta: el más corto, luego alfabético («Zeraora» y no «Zeraora V»). */
export function representativeSpecies(names: string[]): string {
  return [...new Set(names.map(speciesName))].sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))[0];
}
