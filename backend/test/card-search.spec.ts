import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { Prisma } from '@prisma/client';
import {
  buildCardSearchPlan,
  buildCardSearchWhere,
  CardSearchSetKeys,
  clearCardSearchKeysCache,
  loadCardSearchSetKeys,
  parseCardQuery,
  searchCardsPage,
  setNameWords,
} from '../src/common/card-search';
import { candidateSetKey } from '../src/modules/catalog/set-search-key.service';

const keys: CardSearchSetKeys = {
  byKey: new Map([['pre', ['s-pre']], ['dup', ['a', 'b']]]),
  totals: new Map([['s-pre', 131]]),
  names: new Map(),
};

describe('card-search (§BUSCADOR-CARTAS) — parseo puro', () => {
  it('pliega acentos/símbolos y parte en palabras', () => {
    expect(parseCardQuery('PRE-078')?.words).toEqual(['pre', '078']);
    expect(parseCardQuery("Farfetch'd")?.words).toEqual(['farfetch']);
    expect(parseCardQuery('Charizard δ')?.words).toEqual(['charizard', 'delta']);
    expect(parseCardQuery('Pokémon  Catcher')?.words).toEqual(['pokemon', 'catcher']);
  });
  it('total impreso: «078/131» ⇒ número 078 y total 131', () => {
    const p = parseCardQuery('078/131');
    expect(p?.words).toEqual(['078']);
    expect(p?.total).toBe(131);
  });
  it('límites: 60 caracteres, 6 palabras, 24 por palabra; sin comodines', () => {
    expect(parseCardQuery('a b c d e f g h i j k l m n o')?.words.length).toBeLessThanOrEqual(6);
    expect(parseCardQuery('x'.repeat(500))?.words[0].length).toBeLessThanOrEqual(24);
    expect(parseCardQuery('%%%')?.noUsableWords).toBe(true);
    expect(parseCardQuery('  ')).toBeNull();
  });
  it('plan: «%», «_», «.*» no generan filtro abierto; «PRE 078» tiene nivel de identidad', () => {
    expect(buildCardSearchPlan('%', keys)?.matchesNothing).toBe(true);
    expect(buildCardSearchPlan('PRE 078', keys)?.identityTiers.length).toBe(1);
    expect(buildCardSearchPlan('078/131', keys)?.identityTiers.length).toBe(2);
    expect(buildCardSearchPlan('charizard', keys)?.identityTiers.length).toBe(0);
    expect(buildCardSearchPlan('78', keys)?.identityTiers.length).toBe(0);
  });
  it('BUSC-1: la rama de folio solo con allowFolio (panel); en los públicos «INV-…» es texto', () => {
    expect(JSON.stringify(buildCardSearchPlan('INV-000123', keys)?.where)).not.toContain('inventoryItems');
    expect(JSON.stringify(buildCardSearchPlan('INV-000123', keys, { allowFolio: true })?.where)).toContain('inventoryItems');
  });
  it('clave candidata de TCGCSV: 2-5 alfanuméricos en mayúsculas', () => {
    expect(candidateSetKey(' 30c ')).toBe('30C');
    expect(candidateSetKey('S')).toBeNull();
    expect(candidateSetKey('TOOLONG')).toBeNull();
    expect(candidateSetKey('a-b')).toBeNull();
    expect(candidateSetKey(undefined)).toBeNull();
  });
});

describe('card-search — nadie más escribe `contains` sobre Card', () => {
  const walk = (d: string): string[] =>
    readdirSync(d).flatMap((f) => {
      const p = join(d, f);
      return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') && !p.endsWith('.spec.ts') ? [p] : [];
    });
  it('ningún servicio filtra Card por `name/number contains` fuera de common/card-search.ts', () => {
    const offenders = walk(join(__dirname, '../src'))
      .filter((p) => !p.endsWith('common/card-search.ts'))
      .filter((p) => {
        const t = readFileSync(p, 'utf8');
        return /card:\s*\{\s*name:\s*\{\s*contains/.test(t) || /cardWhere\.name\s*=\s*\{\s*contains/.test(t) || /number:\s*\{\s*contains:\s*(params|q)\./.test(t);
      });
    expect(offenders).toEqual([]);
  });
});

/** §BUSCADOR-COLECCION: catálogo en memoria + evaluador del subconjunto de `where` que arma card-search. */
describe('card-search — §BUSCADOR-COLECCION (BCOL)', () => {
  type C = { id: string; name: string; number: string; setId: string };
  const SETS = [
    ['sf', 'Shrouded Fable'], ['ah', 'Ascended Heroes'], ['mew', '151'], ['c30', '30th Celebration'], ['pgo', 'Pokémon GO'],
    ['sv', 'Scarlet & Violet'], ['df', 'EX Dragon Frontiers'], ['me', 'Mega Evolution'], ['xy', 'XY'], ['mcd', "McDonald's Collection 2021"],
    ['pre', 'Prismatic Evolutions'], ['spk', 'Surging Sparks'], ['oth', 'Obsidian Flames'],
  ].map(([id, name]) => ({ id, name, ptcgoCode: id === 'pre' ? 'PRE' : null, printedTotal: id === 'pre' ? 131 : null }));
  const c = (id: string, name: string, number: string): C => ({ id, name, number, setId: id.split('-')[0] });
  const CARDS: C[] = [
    c('sf-1', 'Joltik', '1'), c('sf-2', 'Kingambit', '2'),
    c('ah-1', 'Charizard', '1'), c('ah-2', 'Pikachu', '2'),
    c('mew-25', 'Pikachu', '25'), c('mew-6', 'Charizard ex', '6'),
    c('c30-1', 'Bulbasaur', '1'), c('pgo-1', 'Snorlax', '1'), c('sv-1', 'Sprigatito', '7'),
    c('df-1', 'Salamence', '1'), c('me-1', 'Mega Lucario ex', '1'), c('me-2', 'Riolu', '2'),
    c('xy-1', 'Venusaur', '1'), c('mcd-1', 'Rowlet', '1'),
    c('pre-78', 'Pikachu', '78'), c('pre-161', 'Umbreon ex', '161'), c('spk-1', 'Latias', '9'),
    c('oth-1', 'Charizard ex', '151'), c('oth-2', 'Sparks Energy', '3'), c('oth-4', 'Mega Charizard', '4'), c('oth-78', 'Pikachu', '78'),
  ];

  const match = (card: C, w: Prisma.CardWhereInput): boolean =>
    Object.entries(w as Record<string, any>).every(([k, v]) => {
      if (k === 'OR') return (v as any[]).some((x) => match(card, x));
      if (k === 'AND') return (v as any[]).every((x) => match(card, x));
      if (k === 'NOT') return !match(card, v);
      const value = String((card as any)[k]).toLowerCase();
      if (v.in) return (v.in as string[]).includes((card as any)[k]);
      if (v.notIn) return !(v.notIn as string[]).includes((card as any)[k]);
      if (v.contains !== undefined) return value.includes(String(v.contains).toLowerCase());
      if (v.equals !== undefined) return value === String(v.equals).toLowerCase();
      throw new Error(`filtro no soportado: ${k}`);
    });
  const ordered = [...CARDS].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const db = {
    cardSet: { findMany: async () => SETS },
    card: {
      findMany: async (a: any) => ordered.filter((x) => match(x, a.where ?? {})).slice(a.skip ?? 0, a.take === undefined ? undefined : (a.skip ?? 0) + a.take),
      count: async (a: any) => ordered.filter((x) => match(x, a.where ?? {})).length,
    },
  } as any;

  beforeAll(() => clearCardSearchKeysCache());
  afterAll(() => clearCardSearchKeysCache());

  /** Buscadores con su propio orden (tienda, sellado, supply, bounties). */
  const ids = async (q: string): Promise<string[]> => {
    const where = await buildCardSearchWhere(db, q);
    return ordered.filter((x) => match(x, where!)).map((x) => x.id).sort();
  };
  const of = (setId: string) => CARDS.filter((x) => x.setId === setId).map((x) => x.id).sort();
  const before = async (q: string): Promise<string[]> => {
    const keys = await loadCardSearchSetKeys(db);
    const plan = buildCardSearchPlan(q, { ...keys, names: new Map() })!;
    const legacy: Prisma.CardWhereInput = { OR: [{ name: { contains: q } }, { number: { contains: q } }] };
    return ordered.filter((x) => match(x, legacy) || match(x, plan.where)).map((x) => x.id).sort();
  };
  const page = async (q: string, p = 1, pageSize = 100) => {
    const r = await searchCardsPage(db, { q, hasSetId: false, orderBy: [], page: p, pageSize, include: {} });
    return { total: r.total, ids: r.rows.map((x: any) => x.id as string) };
  };

  it('2: palabras de la colección: sin acentos ni apóstrofos, «&» ⇒ «and»', () => {
    expect(setNameWords('Pokémon GO')).toEqual(['pokemon', 'go']);
    expect(setNameWords('Scarlet & Violet')).toEqual(['scarlet', 'and', 'violet']);
    expect(setNameWords("McDonald's Collection 2021")).toEqual(['mcdonalds', 'collection', '2021']);
  });
  it('BCOL-1: nombre de colección, en cualquier orden y caja ⇒ exactamente sus cartas', async () => {
    for (const q of ['shrouded fable', 'SHROUDED  FABLE', 'fable shrouded']) expect(await ids(q)).toEqual(of('sf'));
  });
  it('BCOL-2: comienzo de ≥ 4 caracteres; nunca en medio de palabra', async () => {
    expect(await ids('ascended heroes')).toEqual(of('ah'));
    expect(await ids('ascended hero')).toEqual(of('ah'));
    expect(await ids('asc')).toEqual([]);
    expect(await ids('cended')).toEqual([]);
    expect(await ids('202')).toEqual([]);
  });
  it('BCOL-3: «charizard ascended» ⇒ solo el Charizard de Ascended Heroes', async () => {
    expect(await ids('charizard ascended')).toEqual(['ah-1']);
  });
  it('BCOL-4: «151» suma la colección 151; «pikachu 151» sus Pikachu; «15» no', async () => {
    expect(await ids('151')).toEqual([...of('mew'), 'oth-1'].sort());
    expect(await ids('pikachu 151')).toEqual(['mew-25']);
    expect(await ids('15')).toEqual(await before('15'));
    expect(await ids('15')).not.toContain('mew-25');
  });
  it('BCOL-5: «pokemon go», «scarlet …», «mcdonalds 2021», «30th»', async () => {
    expect(await ids('pokemon go')).toEqual(of('pgo'));
    for (const q of ['scarlet violet', 'scarlet and violet', 'scarlet & violet']) expect(await ids(q)).toEqual(of('sv'));
    expect(await ids('mcdonalds 2021')).toEqual(of('mcd'));
    expect(await ids("McDonald's 2021")).toEqual(of('mcd'));
    expect(await ids('30th')).toEqual(of('c30'));
  });
  it('BCOL-6: las palabras débiles no suman solas; con el nombre entero o con otra palabra de la colección, sí', async () => {
    for (const q of ['ex', 'mega', 'charizard ex', 'mega charizard', 'go', 'the', 'and', 'set']) expect(await ids(q)).toEqual(await before(q));
    for (const [q, set] of [['mega evolution', 'me'], ['ex dragon frontiers', 'df'], ['xy', 'xy']]) {
      expect(await ids(q)).toEqual(expect.arrayContaining(of(set)));
    }
  });
  it('BCOL-7: solo suma (ningún id que salía antes deja de salir)', async () => {
    for (const q of ['charizard', 'pikachu', 'PRE 078', '078/131', 'pre78', 'charizard 4', 'latias', 'sparks', 'mega', '151', '078', 'evolutions']) {
      expect(await ids(q)).toEqual(expect.arrayContaining(await before(q)));
      expect((await page(q)).ids).toEqual(expect.arrayContaining(await before(q)));
    }
  });
  it('BCOL-8: «prismatic 078/131» ⇒ la 78 de Prismatic Evolutions, primera (la colección no quita identidad)', async () => {
    expect((await page('prismatic 078/131')).ids).toEqual(['pre-78']);
    expect((await page('prismatic 78')).ids[0]).toBe('pre-78');
    // Regla 6: en el nivel de identidad el `setId IN` va en OR con el nombre; sin eso pierde la prioridad por número.
    const tiers = buildCardSearchPlan('prismatic 078/131', await loadCardSearchSetKeys(db))!.identityTiers;
    const pre78 = CARDS.find((x) => x.id === 'pre-78')!;
    expect(tiers.map((t) => match(pre78, t))).toEqual([true, true]);
  });
  it('BCOL-9: una palabra: la colección entra en `total` y va después de lo que la búsqueda de hoy encuentra', async () => {
    const keys = await loadCardSearchSetKeys(db);
    expect(buildCardSearchPlan('sparks', keys)?.sameAsLegacy).toBe(false);
    expect(buildCardSearchPlan('latias', keys)?.sameAsLegacy).toBe(true);
    // «Latias» (spk) ordena antes que «Sparks Energy» por nombre, pero entra solo por colección.
    expect(await page('sparks')).toEqual({ total: 2, ids: ['oth-2', 'spk-1'] });
  });
  it('BCOL-9: lo de la búsqueda nueva de hoy (variante «é», identidad) va antes que lo que entra por colección; la paginación no repite ni salta', async () => {
    const extra: C[] = [c('oth-90', 'Zzz Pokémon Catcher', '90'), c('pgo-99', 'Aaa', '99')];
    ordered.push(...extra);
    ordered.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    try {
      const full = await page('pokemon');
      expect(full.ids).toEqual(['oth-90', 'pgo-99', 'pgo-1']);
      // «pikachu 151»: hoy la identidad nombre+número; por colección, los Pikachu de 151.
      const pika = c('oth-151', 'Pikachu', '151');
      ordered.push(pika);
      expect((await page('pikachu 151')).ids).toEqual(['oth-151', 'mew-25']);
      for (const q of ['pokemon', 'pikachu 151', '151', 'mega']) {
        const all = await page(q);
        const paged: string[] = [];
        for (let p = 1; p <= all.total; p++) paged.push(...(await page(q, p, 1)).ids);
        expect(paged).toEqual(all.ids);
        expect(all.ids.length).toBe(all.total);
      }
      ordered.splice(ordered.indexOf(pika), 1);
    } finally {
      for (const e of extra) ordered.splice(ordered.indexOf(e), 1);
    }
  });
  it('BCOL-10: comodines sin efecto; el tope page × pageSize ≤ 1000 sigue', async () => {
    for (const q of ['%', '_', '\\', '%%%']) expect(await ids(q)).toEqual([]);
    expect(await page('shrouded', 11, 100)).toEqual({ total: 2, ids: [] });
  });
});
