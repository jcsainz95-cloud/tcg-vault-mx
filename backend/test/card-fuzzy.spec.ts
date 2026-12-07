/**
 * card-fuzzy.spec.ts — §BUSCADOR (API_CONTRACT_BUSCADOR §1, BUS-3/4/5): parte pura del difuso (sin BD).
 */
import { chooseFuzzy, damerauLevenshtein, fuzzyThreshold, rankFuzzy, representativeName, representativeSpecies, speciesKey, speciesName, squash, tcgFold } from '../src/common/card-fuzzy';
import { parseSearchAssistQ, SEARCH_ASSIST_Q_MAX } from '../src/modules/catalog/catalog-search-assist.service';
import { nameWordsOf } from '../src/modules/catalog/card-name-matcher.service';

const NAMES = ['Gengar', 'Gengar ex', 'Gengar V', 'Charizard', 'Charmander', 'Mr. Mime', 'Pikachu', 'Zubat', 'Zubit'];
const pick = (q: string) => chooseFuzzy(tcgFold(q), rankFuzzy(tcgFold(q), NAMES));

describe('Damerau-Levenshtein y plegado', () => {
  it('transposición = 1, inserción/borrado/sustitución = 1', () => {
    expect(damerauLevenshtein('gnegar', 'gengar')).toBe(1);
    expect(damerauLevenshtein('gengarr', 'gengar')).toBe(1);
    expect(damerauLevenshtein('gengar', 'gengar')).toBe(0);
    expect(damerauLevenshtein('', 'abc')).toBe(3);
    expect(damerauLevenshtein('abc', 'xyz')).toBe(3);
  });
  it('tcgFold: minúsculas, sin acentos, espacios colapsados', () => {
    expect(tcgFold('  Flabébé   EX ')).toBe('flabebe ex');
    expect(squash('mr. mime')).toBe('mrmime');
  });
});

describe('umbrales por longitud (BUS-4)', () => {
  it.each([
    [3, -1],
    [4, 1],
    [5, 1],
    [6, 2],
    [9, 2],
    [10, 3],
    [24, 3],
  ])('longitud %i ⇒ umbral %i', (len, th) => expect(fuzzyThreshold(len)).toBe(th));
  it('límite 4: distancia 1 corrige, distancia 2 no', () => {
    expect(chooseFuzzy('zuba', rankFuzzy('zuba', ['Zubat'])).kind).toBe('winner'); // d=1
    expect(chooseFuzzy('zbat', rankFuzzy('zbat', ['Zubat'])).kind).toBe('winner'); // d=1
    expect(chooseFuzzy('zbaa', rankFuzzy('zbaa', ['Zubat'])).kind).toBe('none'); // d=2
  });
  it('límite 6 (umbral 2) y 10 (umbral 3)', () => {
    expect(chooseFuzzy('gngaar', rankFuzzy('gngaar', ['Gengar'])).kind).toBe('winner'); // d=2
    expect(chooseFuzzy('gngaarx', rankFuzzy('gngaarx', ['Gengar'])).kind).toBe('none'); // 7 letras, d=3 > 2
    expect(chooseFuzzy('charzardxyz', rankFuzzy('charzardxyz', ['Charizard'])).kind).toBe('none'); // 11 letras, d=4 > 3
    expect(chooseFuzzy('charizardxyz', rankFuzzy('charizardxyz', ['Charizard'])).kind).toBe('winner'); // 12 letras, d=3
  });
});

describe('decisión con empate (BUS-3/5)', () => {
  it('gengarr y gnegar ⇒ ganador «Gengar» (el grupo incluye «Gengar ex»/«Gengar V»)', () => {
    for (const q of ['gengarr', 'gnegar']) {
      const c = pick(q);
      expect(c.kind).toBe('winner');
      if (c.kind === 'winner') expect(representativeName(c.group.names)).toBe('Gengar');
    }
  });
  it('charizar ⇒ Charizard', () => {
    const c = pick('charizar');
    expect(c.kind === 'winner' && representativeName(c.group.names)).toBe('Charizard');
  });
  it('empate (zubut a 1 de Zubat y de Zubit) ⇒ tie con ambos, nunca ganador', () => {
    const c = pick('zubut');
    expect(c.kind).toBe('tie');
    if (c.kind === 'tie') expect(c.groups.map((g) => representativeName(g.names)).sort()).toEqual(['Zubat', 'Zubit']);
  });
  it('«mr mime» y «mrmime» se acercan a «Mr. Mime» (prefijos sin espacios)', () => {
    expect(pick('mr mimee').kind).toBe('winner');
    expect(pick('mrmimee').kind).toBe('winner');
  });
  it('basura ⇒ none', () => expect(pick('xyzqw').kind).toBe('none'));
});

describe('entrada del endpoint', () => {
  it('parseSearchAssistQ: faltante, no-texto, vacía, espacios o > 200 ⇒ 400', () => {
    for (const bad of [undefined, null, 5, ['a'], '', '   ', 'a'.repeat(SEARCH_ASSIST_Q_MAX + 1)]) {
      expect(() => parseSearchAssistQ(bad)).toThrow();
    }
    expect(parseSearchAssistQ('a'.repeat(SEARCH_ASSIST_Q_MAX))).toHaveLength(200);
  });
  it('nameWordsOf: ≤ 6 palabras, ≤ 24 letras, recorta a 60; números ⇒ no es un nombre', () => {
    expect(nameWordsOf('a b c d e f g h i j')).toBeNull(); // letras sueltas
    expect(nameWordsOf('uno dos tres cuatro cinco seis siete ocho')!.length).toBeLessThanOrEqual(6);
    expect(nameWordsOf('x'.repeat(100))![0].length).toBeLessThanOrEqual(24);
    expect(nameWordsOf('pikachu 025')).toBeNull();
    expect(nameWordsOf('78/131')).toBeNull();
    expect(nameWordsOf(`'; DROP TABLE "Card";--`)).toEqual(['drop', 'table', 'card']);
  });
});

describe('familia / especie (B-3)', () => {
  it.each([
    ['Zeraora VMAX', 'Zeraora'],
    ['Zeraora V', 'Zeraora'],
    ['Charizard-GX', 'Charizard'],
    ['Charizard ex', 'Charizard'],
    ['Charizard LV.X', 'Charizard'],
    ['Charizard ☆', 'Charizard'],
    ['Charizard ex δ', 'Charizard'],
    ['Kyurem V-UNION', 'Kyurem'],
    ['Arceus VSTAR', 'Arceus'],
    ['Pikachu BREAK', 'Pikachu'],
    ['Radiant Greninja', 'Greninja'],
    ['Galarian Zigzagoon', 'Zigzagoon'],
    ["Team Rocket's Mewtwo", 'Mewtwo'],
    ["Blaine's Ponyta", 'Ponyta'],
    ['M Charizard-EX', 'Charizard'],
    ['Mewtwo', 'Mewtwo'],
    ['Mew', 'Mew'],
    ['Mr. Mime', 'Mr. Mime'],
    ['Ho-Oh ex', 'Ho-Oh'],
    ['Gengar & Mimikyu-GX', 'Gengar & Mimikyu'],
    ['V', 'V'],
  ])('%s ⇒ %s', (name, sp) => expect(speciesName(name)).toBe(sp));
  it('Mew y Mewtwo son familias distintas; el representante es la especie, no la carta más corta', () => {
    expect(speciesKey('Mew ex')).not.toBe(speciesKey('Mewtwo'));
    expect(representativeSpecies(['Zeraora V', 'Zeraora VMAX'])).toBe('Zeraora');
  });
});
