import { damerauLevenshtein, squash, tcgFold } from '../../common/card-fuzzy';
import { AiRead } from './photo.types';

/**
 * photo-match.ts — §FOTO FT-15/16. Puntuación PURA del emparejamiento con el catálogo local (sin BD, sin IA):
 * candidato fuerte = número + printedTotal + set coincidentes; el nombre solo desempata (sin acentos, tolerante a 1-2 caracteres).
 */

/** `025` → `25`; `tg12` → `TG12`. Texto vacío ⇒ null. */
export function normNumber(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const head = raw.split('/')[0].trim().toUpperCase();
  const m = /^([A-Z]*)0*(\d+)$/.exec(head);
  if (m) return `${m[1]}${m[2]}`;
  return head === '' ? null : head;
}

/** Variantes con que `Card.number` pudo guardarse (sin cero, 2 y 3 dígitos). */
export function numberVariants(raw: string | null | undefined): string[] {
  const n = normNumber(raw);
  if (n == null) return [];
  const m = /^([A-Z]*)(\d+)$/.exec(n);
  if (!m) return [n];
  return [...new Set([n, `${m[1]}${m[2].padStart(2, '0')}`, `${m[1]}${m[2].padStart(3, '0')}`])];
}

export function nameTolerance(len: number): number {
  return len <= 5 ? 1 : 2;
}

/** ¿Coincide el nombre leído con el del catálogo? Sin acentos, ignora signos, tolera 1-2 caracteres (FT-15). */
export function nameMatches(read: string | null | undefined, cardName: string): boolean {
  if (!read) return false;
  const a = squash(tcgFold(read));
  const b = squash(tcgFold(cardName));
  if (a === '' || b === '') return false;
  return damerauLevenshtein(a, b) <= nameTolerance(Math.min(a.length, b.length));
}

export interface SetLike {
  name: string;
  ptcgoCode: string | null;
  externalId: string;
  printedTotal: number | null;
}

/** ¿La pista de set (nombre o código) corresponde a este set? */
export function setHintMatches(hint: string | null | undefined, set: SetLike): boolean {
  if (!hint) return false;
  // «&» y «and» no cuentan (Scarlet & Violet = Scarlet and Violet).
  const flat = (x: string) => squash(tcgFold(x).replace(/\band\b/g, ' '));
  const h = flat(hint);
  if (h === '') return false;
  const codes = [set.ptcgoCode, set.externalId].filter((x): x is string => !!x).map((x) => squash(tcgFold(x)));
  if (codes.includes(h)) return true;
  const n = flat(set.name);
  if (n === h) return true;
  if (h.length >= 5 && (n.includes(h) || h.includes(n))) return true;
  return h.length >= 6 && damerauLevenshtein(n, h) <= 2;
}

export interface CardLike {
  id: string;
  name: string;
  number: string;
  set: SetLike;
}

export interface Scored<C extends CardLike> {
  card: C;
  score: number;
  strong: boolean;
  nameOk: boolean;
}

export function scoreCard<C extends CardLike>(read: AiRead, card: C, authoritative = false): Scored<C> {
  const num = normNumber(read.number);
  const numOk = num != null && normNumber(card.number) === num;
  const totalOk = read.printedTotal != null && card.set.printedTotal === read.printedTotal;
  const setProvided = !!read.setHint;
  const setOk = setProvided && setHintMatches(read.setHint, card.set);
  const nameOk = nameMatches(read.name, card.name);
  // `authoritative` (PSA): la fuente da carta, número y set pero no el total impreso ⇒ número + set + nombre bastan.
  const strong = authoritative ? numOk && setOk && nameOk : numOk && totalOk && (!setProvided || setOk);
  const score = (numOk ? 40 : 0) + (totalOk ? 20 : 0) + (setOk ? 20 : 0) + (nameOk ? 20 : 0);
  return { card, score, strong, nameOk };
}

/**
 * Elige los candidatos de carta: los fuertes (si hay varios, el nombre desempata cuando alguno coincide) o, si ninguno es fuerte, los
 * plausibles (número + nombre, o solo nombre cuando no hubo número). Devuelve a lo más 3, mejor primero.
 */
export function pickCards<C extends CardLike>(read: AiRead, cards: C[], authoritative = false): { picked: Scored<C>[]; strongUnique: boolean } {
  const scored = cards.map((c) => scoreCard(read, c, authoritative));
  let strong = scored.filter((s) => s.strong);
  if (strong.length > 1 && strong.some((s) => s.nameOk)) strong = strong.filter((s) => s.nameOk);
  if (strong.length > 0) {
    strong.sort((a, b) => b.score - a.score);
    return { picked: strong.slice(0, 3), strongUnique: strong.length === 1 };
  }
  const plausible = scored.filter((s) => s.nameOk && (normNumber(read.number) == null || normNumber(s.card.number) === normNumber(read.number)));
  plausible.sort((a, b) => b.score - a.score);
  return { picked: plausible.slice(0, 3), strongUnique: false };
}

/** Palabras plegadas (≥ 2 caracteres) para comparar nombres de sellado. */
export function words(raw: string): string[] {
  return tcgFold(raw)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
}

/** Similitud de Jaccard entre dos nombres (0..1). */
export function wordSimilarity(a: string, b: string): number {
  const A = new Set(words(a));
  const B = new Set(words(b));
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Fracción de las palabras de lo LEÍDO que aparecen en el nombre del catálogo (0..1). */
export function wordCoverage(read: string, catalogName: string): number {
  const A = new Set(words(read));
  const B = new Set(words(catalogName));
  if (A.size === 0) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / A.size;
}
