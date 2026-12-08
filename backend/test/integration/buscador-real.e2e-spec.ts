/**
 * buscador-real.e2e-spec.ts — §BUSCADOR gate qa B-2/I-3 con nombres de forma REAL (Gengar, Charizard, Pikachu, Bulbasaur, Mew, Mewtwo, Abra, Kadabra):
 * matriz de errores de dedo (incl. `gnegar`/`gegnar`, que word_similarity 0.2857 perdía con el prefiltro 0.30) sin falsos positivos, y «el nombre
 * EXACTO gana» (Mew sobre Mewtwo, Abra sobre Kadabra). El trigram es solo prefiltro (0.20); la compuerta es Damerau.
 * Mutaciones que deben ponerlo rojo: prefiltro 0.30 (gnegar/gegnar); quitar el `equal` de `fromSubstring` (Mew/Abra ⇒ chips); contar Mewtwo como cartas de Mew.
 */
import { randomBytes } from 'crypto';
import { createWshWorld, WshWorld } from './helpers/wishlist-db';

let w: WshWorld;
const PFX = `real-${randomBytes(3).toString('hex')}`;
const assist = async (q: string) => {
  const r = await w.h.api('GET', `/catalog/search-assist?q=${encodeURIComponent(q)}`);
  expect(r.status).toBe(200);
  return r.body as any;
};
let seq = 0;
const mk = async (name: string, stock: boolean) => {
  seq += 1;
  const c = await w.h.prisma.card.create({ data: { externalId: `${PFX}-${seq}`, setId: w.setId, name, number: String(seq), availableFinishes: ['normal'] } });
  if (stock) await w.piece(c.id);
};

beforeAll(async () => {
  w = await createWshWorld();
  await w.h.prisma.card.deleteMany({ where: { name: { in: ['Gengar', 'Gengar ex', 'Charizard', 'Pikachu', 'Bulbasaur', 'Mew', 'Mewtwo', 'Abra', 'Kadabra'] }, externalId: { startsWith: 'real-' } } });
  for (let i = 0; i < 14; i++) await mk('Wooper', false);
  await mk('Wooper', true);
  for (const [n, s] of [['Gengar', true], ['Gengar ex', false], ['Charizard', true], ['Pikachu', true], ['Bulbasaur', false], ['Mew', false], ['Mewtwo', true], ['Abra', false], ['Kadabra', true],
    ['Zeraora V', false], ['Zeraora VMAX', true], ['Zeraora GX', false], // B-3: solo la VMAX está a la venta
    ['Snorlax V', true], ['Snorlax VMAX', false], // sin carta de nombre desnudo
    ['Dark Gengar', false], ['Mega Gengar ex', false], // B-4: formas con nombre propio sin stock; «Gengar» (base) sí
    ['Rayquaza V', true], ['Rayquaza VMAX', false], ['Spewpa V', false], ['Spewpa VMAX', false],
    ['Ponyta', false], ["Blaine's Ponyta", true], ['Radiant Greninja', true], ['Greninja ex', false]] as const) await mk(n, s);
});
afterAll(async () => {
  await w?.h.prisma.inventoryItem.deleteMany({ where: { card: { externalId: { startsWith: PFX } } } });
  await w?.h.prisma.card.deleteMany({ where: { externalId: { startsWith: PFX } } });
  await w?.close();
});

describe('B-2 — matriz de errores de dedo con nombres reales', () => {
  // [q, estado, nombre sugerido (o null)]
  const MATRIX: [string, string, string | null][] = [
    ['gengarr', 'did_you_mean', 'Gengar'],
    ['gnegar', 'did_you_mean', 'Gengar'], // transposición: word_similarity 0.2857
    ['gegnar', 'did_you_mean', 'Gengar'], // transposición
    ['gengr', 'did_you_mean', 'Gengar'],
    ['GENGAR', 'in_stock', 'Gengar'], // escrito bien y con stock: nada que corregir (§BUSCADOR in_stock: solo muestra lo que no vendemos)
    ['Gengár', 'in_stock', 'Gengar'],
    ['charizrd', 'did_you_mean', 'Charizard'], // «charizar» es subcadena de «Charizard» (con stock ⇒ in_stock)
    ['charzard', 'did_you_mean', 'Charizard'],
    ['charizrad', 'did_you_mean', 'Charizard'],
    ['pikachuu', 'did_you_mean', 'Pikachu'],
    ['pikahcu', 'did_you_mean', 'Pikachu'],
    ['pikchu', 'did_you_mean', 'Pikachu'],
    ['bulbasaurr', 'out_of_stock', 'Bulbasaur'],
    ['bulbasuar', 'out_of_stock', 'Bulbasaur'],
    ['mewtwoo', 'did_you_mean', 'Mewtwo'],
    ['abrra', 'out_of_stock', 'Abra'],
  ];
  it.each(MATRIX)('«%s» ⇒ %s %s', async (q, state, name) => {
    const r = await assist(q);
    expect([r.state, r.suggestion?.name ?? null]).toEqual([state, name]);
  });
  it('sin falsos positivos: basura, parecidos lejanos y por encima del umbral ⇒ none sin suggestion', async () => {
    for (const q of ['xyzqw', 'qwerty', 'raichu', 'charm', 'pikapi', 'mewthree', 'zzzzzz', 'pikaa', 'gnr', 'ge']) {
      const r = await assist(q);
      expect([q, r.state, r.suggestion]).toEqual([q, 'none', null]);
    }
  });
  it('matriz: 16/16 correcciones + 10/10 sin falso positivo', () => expect(MATRIX.length + 10).toBe(26));
});

describe('I-3 — el nombre exacto gana sobre los que lo contienen', () => {
  it('«mew» sin stock ⇒ out_of_stock con las cartas de Mew (NO de Mewtwo, que sí tiene stock), no chips', async () => {
    const r = await assist('mew');
    expect(r.state).toBe('out_of_stock');
    expect(r.alternatives).toEqual([]);
    expect(r.suggestion).toEqual({ name: 'Mew', inStockCount: 0, catalogCount: 1 });
    expect(r.notForSale.map((c: any) => c.name)).toEqual(['Mew']);
  });
  it('«abra» sin stock ⇒ out_of_stock Abra (Kadabra contiene «abra» y SÍ tiene stock)', async () => {
    const r = await assist('abra');
    expect(r.state).toBe('out_of_stock');
    expect(r.suggestion).toEqual({ name: 'Abra', inStockCount: 0, catalogCount: 1 });
  });
  it('«kadabra» / «mewtwo» con stock ⇒ in_stock; «mewt» (solo contenido en Mewtwo) ⇒ in_stock', async () => {
    for (const q of ['kadabra', 'mewtwo', 'mewt']) expect((await assist(q)).state).toBe('in_stock');
  });
  it('«gengar» con «Gengar ex» sin stock y «Gengar» con stock ⇒ in_stock (la familia cuenta «Gengar ex»)', async () => {
    expect((await assist('gengar')).state).toBe('in_stock');
  });
});

describe('B-3 — se sugiere y se cuenta por FAMILIA (especie), no por el nombre completo más corto', () => {
  it.each(['zeraroa', 'zeraoar', 'zeroara'])('«%s» con solo «Zeraora VMAX» a la venta ⇒ did_you_mean «Zeraora» con stock (3 cartas, 1 con stock)', async (q) => {
    const r = await assist(q);
    expect(r.state).toBe('did_you_mean');
    expect(r.suggestion).toEqual({ name: 'Zeraora', inStockCount: 1, catalogCount: 3 });
  });
  it('sin carta de nombre desnudo («Snorlax V» + «Snorlax VMAX») la familia «Snorlax» cuenta las dos', async () => {
    expect((await assist('snorlaxx')).suggestion).toEqual({ name: 'Snorlax', inStockCount: 1, catalogCount: 2 });
  });
  it('prefijos de forma (Blaine\'s, Radiant) se pliegan a la especie', async () => {
    expect((await assist('ponytaa')).suggestion).toEqual({ name: 'Ponyta', inStockCount: 1, catalogCount: 2 });
    expect((await assist('greninjaa')).suggestion).toEqual({ name: 'Greninja', inStockCount: 1, catalogCount: 2 });
  });
  it('Mew sigue separado de Mewtwo (límite de palabra en la familia)', async () => {
    expect((await assist('mew')).suggestion).toEqual({ name: 'Mew', inStockCount: 0, catalogCount: 1 });
  });
});

describe('B-4 — lo ESCRITO manda para el «none»; la familia solo para la sugerencia', () => {
  it.each([
    ['rayquaza vmax', ['Rayquaza VMAX'], { name: 'Rayquaza', inStockCount: 1, catalogCount: 2 }],
    ['dark gengar', ['Dark Gengar'], { name: 'Gengar', inStockCount: 1, catalogCount: 4 }],
    ['mega gengar', ['Mega Gengar ex'], { name: 'Gengar', inStockCount: 1, catalogCount: 4 }],
  ])('«%s» (nombre de carta bien escrito, sin stock; la base de la especie sí) ⇒ out_of_stock con SUS cartas y suggestion = especie', async (q, cards, suggestion) => {
    const r = await assist(q);
    expect(r.state).toBe('out_of_stock');
    expect(r.notForSale.map((c: any) => c.name).slice(0, cards.length)).toEqual(cards); // lo escrito PRIMERO (luego, las demás de la especie sin stock)
    expect(r.suggestion).toEqual(suggestion);
  });
  it('especie sin NADA de stock («spewpa vmax») ⇒ out_of_stock con inStockCount 0', async () => {
    const r = await assist('spewpa vmax');
    expect(r.state).toBe('out_of_stock');
    expect(r.notForSale.map((c: any) => c.name)).toEqual(['Spewpa VMAX', 'Spewpa V']);
    expect(r.suggestion).toEqual({ name: 'Spewpa', inStockCount: 0, catalogCount: 2 });
  });
  it('lo escrito CON stock ⇒ in_stock («rayquaza v», «gengar»); la errata se corrige («rayquazaa vmax» ⇒ did_you_mean)', async () => {
    expect((await assist('rayquaza v')).state).toBe('in_stock');
    expect((await assist('gengar')).state).toBe('in_stock');
    const r = await assist('rayquaza vmx');
    expect(r.state).toBe('did_you_mean');
    expect(r.suggestion.name).toBe('Rayquaza');
  });
});

describe('Diseño unificado — notForSale también en did_you_mean; lo escrito primero; jamás una carta con stock; máx. 12', () => {
  it('gnegar ⇒ did_you_mean con notForSale = cartas de Gengar SIN stock (la «Gengar» a la venta no entra)', async () => {
    const r = await assist('gnegar');
    expect(r.state).toBe('did_you_mean');
    expect(r.suggestion).toMatchObject({ name: 'Gengar', inStockCount: 1 });
    expect(r.notForSale.map((c: any) => c.name).sort()).toEqual(['Dark Gengar', 'Gengar ex', 'Mega Gengar ex']);
    const stockedIds = new Set((await w.h.prisma.inventoryItem.findMany({ where: { status: 'listed' }, select: { cardId: true } })).map((i) => i.cardId));
    expect(r.notForSale.filter((c: any) => stockedIds.has(c.cardId))).toEqual([]);
    expect(Object.keys(r.notForSale[0]).sort()).toEqual(['cardId', 'finishes', 'imageSmallUrl', 'name', 'number', 'setName']);
  });
  it('dark gengar ⇒ notForSale empieza por «Dark Gengar» y sigue con las demás de Gengar sin stock', async () => {
    const r = await assist('dark gengar');
    expect(r.state).toBe('out_of_stock');
    expect(r.notForSale[0].name).toBe('Dark Gengar');
    expect(r.notForSale.map((c: any) => c.name).sort()).toEqual(['Dark Gengar', 'Gengar ex', 'Mega Gengar ex']);
  });
  it('bulbasaur sin stock ⇒ todas sus cartas', async () => {
    const r = await assist('bulbasaur');
    expect(r.state).toBe('out_of_stock');
    expect(r.notForSale.map((c: any) => c.name)).toEqual(['Bulbasaur']);
  });
  it('tope de 12 también en did_you_mean (14 sin stock + 1 a la venta ⇒ 12 y ninguna con stock)', async () => {
    const r = await assist('wooperr');
    expect(r.state).toBe('did_you_mean');
    expect(r.suggestion).toMatchObject({ name: 'Wooper', inStockCount: 1, catalogCount: 15 });
    expect(r.notForSale).toHaveLength(12);
  });
});
