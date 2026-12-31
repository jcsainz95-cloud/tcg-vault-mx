import type { CardDTO } from '@/types/contract';

// TL-DYN3R-2 · centinela PROPIO de este módulo (candado de `lib/home-bundle.test.ts`).
(globalThis as { __thMockBundle?: string }).__thMockBundle = 'th-mock-bundle-sentinel-5c1e';

const stripZeros = (s: string) => s.replace(/^0+(?=\d)/, '');
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const splitWords = (s: string) => s.split(/[^a-z0-9]+/).filter(Boolean);

/** §BUSCADOR-COLECCION.4 — palabras que por sí solas no traen una colección. */
const WEAK_SET_WORDS = new Set(['mega', 'set', 'the', 'and']);
const isWeak = (w: string) => w.length <= 2 || WEAK_SET_WORDS.has(w);

/** §BUSCADOR-COLECCION.3 — palabra igual, o comienzo de ≥ 4 caracteres (los números, solo exactos). */
const startsSetWord = (w: string, setWords: string[]) =>
  setWords.some((sw) => sw === w || (w.length >= 4 && !/^\d+$/.test(w) && sw.startsWith(w)));

/** Cada palabra casa por colección, nombre o número, y al menos una por colección (así solo suma). */
function matchesBySet(card: Pick<CardDTO, 'name' | 'number' | 'setName'>, q: string): boolean {
  const words = splitWords(fold(q)).filter((w) => !/^[a-z]$/.test(w));
  const setWords = splitWords(fold(card.setName).replace(/['’]/g, '').replace(/&/g, ' and '));
  const setCounts =
    words.some((w) => !isWeak(w) && startsSetWord(w, setWords)) ||
    (setWords.length > 0 && setWords.every((sw) => words.includes(sw)));
  if (!setCounts) return false;
  return words.every(
    (w) =>
      startsSetWord(w, setWords) ||
      fold(card.name).includes(w) ||
      (/^\d{1,3}$/.test(w) && stripZeros(card.number.toLowerCase()) === stripZeros(w)),
  );
}

/**
 * MOCK de `q` en `GET /catalog/cards` (la regla real es del servidor, `backend/src/common/card-search.ts`): subcadena del
 * nombre, número («078» ≡ «78»), código impreso + número («PRE 078») o palabras de la colección (§BUSCADOR-COLECCION).
 */
export function mockCardMatchesQuery(
  card: Pick<CardDTO, 'name' | 'number' | 'setName' | 'setPtcgoCode'>,
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (card.name.toLowerCase().includes(q)) return true;
  if (matchesBySet(card, q)) return true;
  const m = /^(?:([a-z]{2,5})[\s-]*)?(\d{1,3})$/.exec(q);
  if (!m) return false;
  const [, code, number] = m;
  if (code && card.setPtcgoCode?.toLowerCase() !== code) return false;
  return stripZeros(card.number.toLowerCase()) === stripZeros(number);
}
