import { describe, it, expect } from 'vitest';
import { mockCardMatchesQuery } from './catalog-search';

const noctowl = { name: 'Noctowl', number: '78', setName: 'Prismatic Evolutions', setPtcgoCode: 'PRE' };

describe('mock de `q`: nombre, número y código impreso', () => {
  it.each(['noct', '78', '078', 'PRE 078', 'pre 78', 'PRE-078', 'PRE078'])('«%s» casa', (q) => {
    expect(mockCardMatchesQuery(noctowl, q)).toBe(true);
  });
  it.each(['Pikachu', '79', 'TWM 078', 'PRE 079'])('«%s» no casa', (q) => {
    expect(mockCardMatchesQuery(noctowl, q)).toBe(false);
  });
});

const card = (id: string, name: string, setName: string, number = '1') => ({ id, name, number, setName, setPtcgoCode: null });

const cards = [
  card('sf-zard', 'Charizard', 'Shrouded Fable'),
  card('sf-pika', 'Pikachu', 'Shrouded Fable', '2'),
  card('ah-zard', 'Charizard ex', 'Ascended Heroes'),
  card('ah-pika', 'Pikachu', 'Ascended Heroes', '2'),
  card('151-pika', 'Pikachu', '151', '25'),
  card('151-mew', 'Mew', '151', '151'),
  card('30-mew', 'Mew', '30th Celebration'),
  card('go-eevee', 'Eevee', 'Pokémon GO'),
  card('sv-mega', 'Mega Charizard ex', 'Scarlet & Violet'),
  card('df-flygon', 'Flygon', 'EX Dragon Frontiers'),
  card('me-bulba', 'Bulbasaur', 'Mega Evolution'),
  card('xy-venu', 'Venusaur', 'XY'),
  card('mc-pika', 'Pikachu', "McDonald's Collection 2021"),
  card('pre-noct', 'Noctowl', 'Prismatic Evolutions', '78'),
];
const found = (q: string) => cards.filter((c) => mockCardMatchesQuery(c, q)).map((c) => c.id);

describe('mock de `q`: nombre de la colección (§BUSCADOR-COLECCION, BCOL-11)', () => {
  it.each(['shrouded fable', 'SHROUDED  FABLE', 'fable shrouded'])('BCOL-1 «%s»', (q) => {
    expect(found(q)).toEqual(['sf-zard', 'sf-pika']);
  });

  it('BCOL-3: las palabras van en Y, cada una por su lado', () => {
    expect(found('charizard ascended')).toEqual(['ah-zard']);
  });

  it('BCOL-4: «151» solo exacto, suma la colección', () => {
    expect(found('151')).toEqual(['151-pika', '151-mew']);
    expect(found('pikachu 151')).toEqual(['151-pika']);
    expect(found('15')).toEqual([]);
  });

  it('comienzo de ≥ 4 caracteres, nunca en medio de palabra', () => {
    expect(found('ascended hero')).toEqual(['ah-zard', 'ah-pika']);
    expect(found('cended')).toEqual([]);
    expect(found('asc')).toEqual([]);
  });

  it('BCOL-6: las palabras débiles solas no traen colecciones', () => {
    expect(found('ex')).toEqual(['ah-zard', 'sv-mega']);
    expect(found('mega')).toEqual(['sv-mega']);
    expect(found('charizard ex')).toEqual(['ah-zard', 'sv-mega']);
    expect(found('mega charizard')).toEqual(['sv-mega']);
  });

  it.each([
    ['mega evolution', 'me-bulba'],
    ['ex dragon frontiers', 'df-flygon'],
    ['xy', 'xy-venu'],
    ['pokemon go', 'go-eevee'],
    ['scarlet violet', 'sv-mega'],
    ['scarlet and violet', 'sv-mega'],
    ['scarlet & violet', 'sv-mega'],
    ['mcdonalds 2021', 'mc-pika'],
    ['30th', '30-mew'],
  ])('«%s» ⇒ su colección', (q, id) => {
    expect(found(q)).toEqual([id]);
  });
});
