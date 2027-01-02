/**
 * §MOTOR-CARTAS lote 1 · B5/B6 — piezas PURAS: qué grupo de TCGCSV es una expansión nueva y cómo se arma cada carta.
 * Literales de TCGCSV medidos el 2027-01-02 sobre los 222 grupos de la categoría 3 (`Card Type`, `Stage`, `CardText`).
 */
import { CardProductKind } from '@prisma/client';
import { classifyCardProductKind } from '../pricing/providers/tcgcsv-singles.provider';
import { ERA_PREFIX_PATTERN, stripEraPrefix, stripTrailingMarks } from './catalog-identity';
import { contentKeyOf } from './promo-collection-link';
import { PROMO_NAME_PATTERN } from './tcgcsv-group-discovery';

export const EXPANSION_SUPPLEMENT_PATTERN =
  /japan|\bjp\b|chinese|korean|jumbo|deck|\bkit\b|theme|prize pack|trick or trade|world championship|mcdonald|battle academy|my first/i;
export const EXPANSION_MIN_NUMBERED = 20;
export const MAX_NEW_EXPANSIONS_PER_RUN = 3;
export const EXPANSION_FLOOR_SETS = 10;

export const isPromoOrSupplementName = (name: string): boolean => PROMO_NAME_PATTERN.test(name) || EXPANSION_SUPPLEMENT_PATTERN.test(name);

/** Forma de expansión: prefijo de era, o hay booster box/pack (producto sin `Number`). */
export function hasExpansionShape(name: string, products: { name: string; number: string | null }[]): boolean {
  return ERA_PREFIX_PATTERN.test(name) || products.some((p) => (p.number ?? '').trim() === '' && /booster (box|pack)/i.test(p.name));
}

export interface FloorSet {
  releaseDate: string | null;
  groupIds: number[];
}
/** Piso: el menor `groupId` conocido entre los 10 sets más recientes (de pokemontcg.io y no promo; el llamador filtra). `null` ⇒ sin piso. */
export function expansionFloor(sets: FloorSet[]): number | null {
  const recent = [...sets].sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '')).slice(0, EXPANSION_FLOOR_SETS);
  const ids = recent.flatMap((s) => s.groupIds);
  return ids.length > 0 ? Math.min(...ids) : null;
}

export const eraLetters = (groupName: string): string | null =>
  ERA_PREFIX_PATTERN.test(groupName) ? (/^[A-Z]+/.exec(groupName)?.[0] ?? null) : null;

/** Denominador más frecuente de los `Number` puramente numéricos («057/112»); `null` si ninguno. */
export function printedTotalOf(numbers: (string | null)[]): number | null {
  const count = new Map<number, number>();
  for (const n of numbers) {
    // Denominador de 1 a 4 cifras: uno mayor («/999…») no cabe en `printedTotal` y no cuenta.
    const m = /^\s*\d+\s*\/\s*(\d{1,4})\s*$/.exec(n ?? '');
    if (m && Number(m[1]) > 0) count.set(Number(m[1]), (count.get(Number(m[1])) ?? 0) + 1);
  }
  let best: number | null = null;
  for (const [total, k] of count) if (best == null || k > count.get(best)!) best = total;
  return best;
}

export interface ProductFields {
  name: string;
  rarity: string | null;
  hp?: string | null;
  cardType?: string | null;
  stage?: string | null;
  cardText?: string | null;
  attacks?: string[];
  textTooLong?: true;
}

const TRAINER_TYPE = /trainer|supporter|\bitem\b|stadium|\btool\b|technical machine|secret machine/i;

/**
 * `supertype` con los literales de pokemontcg.io. `Card Type` manda antes que HP: los fósiles («Trainer - Item» con HP) son `Trainer`
 * en pokemontcg.io.
 */
export function supertypeOf(p: ProductFields): 'Pokémon' | 'Energy' | 'Trainer' {
  const type = p.cardType ?? '';
  if (/energy/i.test(type)) return 'Energy';
  if (TRAINER_TYPE.test(type)) return 'Trainer';
  return (p.hp ?? '').trim() !== '' ? 'Pokémon' : 'Trainer';
}

const POKEMON_STAGES: Record<string, string> = { basic: 'Basic', 'stage 1': 'Stage 1', 'stage 2': 'Stage 2', vmax: 'VMAX', vstar: 'VSTAR' };

/** `subtypes` desde `Stage` / `Card Type`, con los literales de pokemontcg.io. */
export function subtypesOf(p: ProductFields, cardName: string): string[] {
  const out: string[] = [];
  const supertype = supertypeOf(p);
  const stage = (p.stage ?? '').trim().toLowerCase();
  const type = p.cardType ?? '';
  if (supertype === 'Pokémon') {
    if (POKEMON_STAGES[stage]) out.push(POKEMON_STAGES[stage]);
    const isEx = / ex$/.test(cardName);
    if (isEx && /^Mega /.test(cardName)) out.push('MEGA');
    if (isEx) out.push('ex');
  } else if (supertype === 'Energy') {
    if (/special/i.test(type) || /special/i.test(p.stage ?? '')) out.push('Special');
    else if (/basic/i.test(type) || /^basic /i.test(cardName)) out.push('Basic');
  } else {
    const kind = `${type} ${p.stage ?? ''}`;
    if (/tool/i.test(kind)) out.push('Pokémon Tool');
    else if (/supporter/i.test(kind)) out.push('Supporter');
    else if (/stadium/i.test(kind)) out.push('Stadium');
    else if (/technical machine/i.test(kind)) out.push('Technical Machine');
    else if (/\bitem\b/i.test(kind)) out.push('Item');
  }
  if (p.rarity === 'ACE SPEC Rare') out.push('ACE SPEC');
  return out;
}

const ENERGY_LETTERS: Record<string, string> = {
  G: 'Grass', R: 'Fire', W: 'Water', L: 'Lightning', P: 'Psychic', F: 'Fighting', D: 'Darkness', M: 'Metal', N: 'Dragon', Y: 'Fairy', C: 'Colorless',
};
const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", nbsp: ' ', lt: '<', gt: '>', eacute: 'é', rsquo: '’', times: '×' };

/** HTML de TCGCSV → texto plano (entrada externa: solo se usa para derivar la clave de contenido). */
export function plainCardText(html: string): string {
  return html
    .replace(/<[^<>]*>/g, ' ')
    .replace(/&#(\d{1,6});/g, (_m, n: string) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\{\{e\}\}/gi, 'Colorless')
    .replace(/\[([GRWLPFDMNYC])\]/g, (_m, l: string) => ENERGY_LETTERS[l])
    .replace(/\s+/g, ' ')
    .trim();
}

/** Nombre de un ataque desde `"[CC] Nombre (120+)<br> texto"`. */
export function attackNameOf(raw: string): string {
  const head = raw.split(/<br\s*\/?>/i)[0] ?? '';
  const noCost = plainCardText(head.replace(/^\s*\[[^\]\[]*\]/, ' '));
  return stripTrailingMarks(noCost);
}

// Texto hostil: cada expresión recorre el texto UNA vez (sin cuantificadores adyacentes que compitan por los mismos caracteres).
const STRONG_TAG = /<strong>([^<]*)<\/strong>/gi;
const ABILITY_LABEL = /^(?:Ability|Pok[eé](?:&eacute;)?[- ]?(?:Power|Body|mon Power))/i;
const ABILITY_SEPARATORS = ':-—–';

export function abilityNamesOf(cardText: string): string[] {
  const names: string[] = [];
  for (const m of cardText.matchAll(STRONG_TAG)) {
    const inner = m[1].trimStart();
    const label = ABILITY_LABEL.exec(inner);
    if (!label) continue;
    let rest = inner.slice(label[0].length).trimStart();
    if (rest !== '' && ABILITY_SEPARATORS.includes(rest.charAt(0))) rest = rest.slice(1);
    const name = plainCardText(rest);
    if (name !== '') names.push(name);
  }
  return names;
}

/** Clave de contenido (la misma función que el camino pokemontcg.io) desde HP, ataques, habilidades y `CardText`. */
export function contentKeyFromProduct(p: ProductFields, cardName: string): string | null {
  if (p.textTooLong) return null; // §MOTOR-CARTAS B6
  const text = p.cardText ?? '';
  // La habilidad de un Entrenador (fósiles) no forma parte de sus `rules` en pokemontcg.io: se corta ahí.
  const abilityAt = text.search(/<strong>\s*Ability/i);
  const rules = plainCardText(abilityAt >= 0 ? text.slice(0, abilityAt) : text);
  return contentKeyOf({
    name: cardName,
    supertype: supertypeOf(p),
    hp: p.hp ?? null,
    attacks: (p.attacks ?? []).map((a) => ({ name: attackNameOf(a) })),
    abilities: abilityNamesOf(text).map((name) => ({ name })),
    rules: rules === '' ? null : [rules],
  });
}

const FINAL_MARK = /[)\]]\s*$/;
/** Producto BASE de un número: el que clasifica `set_base` sin paréntesis/corchete final; empate: menor `productId`. */
export function pickBaseProduct<T extends { productId: number; name: string }>(products: T[]): T {
  const kind = (p: T): CardProductKind => classifyCardProductKind(p.name, { variantEnabled: true });
  const rank = (p: T): number => (kind(p) !== 'set_base' ? 2 : FINAL_MARK.test(p.name) ? 1 : 0);
  return [...products].sort((a, b) => rank(a) - rank(b) || a.productId - b.productId)[0];
}

const ENERGY_NAME = / \[?([GRWLPFDM])\]? Energy$/;
/**
 * Nombre de carta como lo escribe el catálogo: TCGCSV abrevia el tipo en las energías especiales («Nitro R Energy») y
 * escribe «Nidoran F/M» sin el signo. Solo esos dos casos; el resto queda igual.
 */
export function catalogCardName(name: string, cardType: string | null | undefined): string {
  if (name === 'Nidoran F') return 'Nidoran♀';
  if (name === 'Nidoran M') return 'Nidoran♂';
  const letter = ENERGY_NAME.exec(name);
  const type = letter ? ENERGY_LETTERS[letter[1]] : null;
  // Solo si el «Card Type» confirma la letra: «Nitro R Energy» es `Special Fire Energy`.
  if (!type || !(cardType ?? '').includes(`${type} Energy`)) return name;
  return name.replace(ENERGY_NAME, ` ${type} Energy`);
}

export const expansionSetName = (groupName: string): string => stripEraPrefix(groupName);

/** Hoy en CDMX, `yyyy/MM/dd` (mismo formato que `releaseDate`). */
export function todayMx(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now).replace(/-/g, '/');
}
