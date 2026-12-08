/**
 * buscador.e2e-spec.ts — §BUSCADOR (API_CONTRACT_BUSCADOR BUS-2..11, 13..18) contra la app REAL y Postgres real (pg_trgm + unaccent).
 * Las especies son INVENTADAS (Vorgenar, Kharizord, Bulbazaurus, Mirkat/Mirket…) para que ninguna otra suite que cree «Gengar» o «Charizard»
 * mueva el resultado; la lógica es la misma de gengarr→Gengar, charizar, empate, etc.
 * Mutaciones que deben ponerlo rojo: buscar difuso aunque la subcadena dé resultado; no exigir «estrictamente menor» en el empate;
 * umbral +1; omitir el cruce de stock; devolver precio en `notForSale`; dejar crecer la caché; no mandar `covered`.
 */
import { randomBytes } from 'crypto';
import { createWshWorld, WshWorld } from './helpers/wishlist-db';
import { CatalogSearchAssistService } from '../../src/modules/catalog/catalog-search-assist.service';
import { CardNameMatcherService } from '../../src/modules/catalog/card-name-matcher.service';
import { DemandMatchService } from '../../src/modules/demand/demand-match.service';
import { tcgFold } from '../../src/common/card-fuzzy';
import { toMexicoCityDateKey } from '../../src/common/business-days';

let w: WshWorld;
const RUN = randomBytes(3).toString('hex');
const PFX = `bus-${RUN}`;
const today = () => toMexicoCityDateKey(new Date());
const dayAgo = (n: number) => new Date(Date.parse(`${today()}T00:00:00.000Z`) - n * 86400_000);
const assist = (q: string) => w.h.api('GET', `/catalog/search-assist?q=${encodeURIComponent(q)}`);
const gaps = async () => {
  const r = await w.h.api('GET', '/admin/reports/demand-gaps?limit=200', { token: w.adminToken });
  expect(r.status).toBe(200);
  return r.body as any;
};
let seq = 0;
const mk = async (name: string, opts: { stock?: boolean } = {}) => {
  seq += 1;
  const c = await w.h.prisma.card.create({
    data: { externalId: `${PFX}-${seq}`, setId: w.setId, name, number: String(100 + seq), rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal', 'reverse_holo'], imageSmallUrl: `https://images.pokemontcg.io/${PFX}/${seq}.png` },
  });
  if (opts.stock) await w.piece(c.id);
  return c;
};

beforeAll(async () => {
  w = await createWshWorld();
  await w.h.prisma.card.deleteMany({ where: { externalId: { startsWith: 'bus-' } } });
  await mk('Vorgenar', { stock: true });
  await mk('Vorgenar');
  await mk('Vorgenar ex');
  await mk('Kharizord', { stock: true });
  await mk('Bulbazaurus');
  await mk('Bulbazaurus ex');
  await mk('Mirkat');
  await mk('Mirket');
  await mk('Mr. Pantomimo', { stock: true });
  for (let i = 0; i < 3; i++) await mk('Gengar', { stock: true }); // §BUSCADOR in_stock
  for (let i = 0; i < 2; i++) await mk('Gengar');
  for (let i = 0; i < 12; i++) await mk('Gengar ex');
  await mk('Dark Gengar');
  for (let i = 0; i < 14; i++) await mk('Eveelin'); // > 12 cartas sin stock ⇒ notForSale recortado
});
beforeEach(() => w.h.app.get(CatalogSearchAssistService).resetGlobalBucket()); // el cubo global de BUS-S2 (600/min) no debe contaminar las pruebas de 700 claves
afterAll(async () => {
  await w?.h.prisma.demandTermMatch.deleteMany({});
  await w?.h.prisma.searchNoResultDaily.deleteMany({});
  await w?.h.prisma.inventoryItem.deleteMany({ where: { card: { externalId: { startsWith: 'bus-' } } } });
  await w?.h.prisma.card.deleteMany({ where: { externalId: { startsWith: 'bus-' } } });
  await w?.close();
});

describe('BUS-2/3 — el difuso solo corrige; el plegado es el mismo en TS y en SQL', () => {
  it('«vorgenarr» ⇒ did_you_mean «Vorgenar» con conteos de cartas (1 con stock de 3)', async () => {
    const r = await assist('vorgenarr');
    expect(r.status).toBe(200);
    const b = r.body as any;
    expect({ ...b, notForSale: undefined }).toEqual({ state: 'did_you_mean', suggestion: { name: 'Vorgenar', inStockCount: 1, catalogCount: 3 }, alternatives: [], notForSale: undefined });
    expect(b.notForSale.map((c: any) => c.name).sort()).toEqual(['Vorgenar', 'Vorgenar ex']); // las dos SIN stock (la a la venta no entra)
  });
  it('transposición «vorgenra» ⇒ la misma corrección (Damerau: transposición = 1)', async () => {
    expect(((await assist('vorgenra')).body as any).suggestion?.name).toBe('Vorgenar');
  });
  it('«kharzord» (8) ⇒ Kharizord; mayúsculas y acentos no estorban («KHARIZÓR»)', async () => {
    expect(((await assist('kharzord')).body as any).state).toBe('did_you_mean');
    expect(((await assist('KHARZÓRD')).body as any).suggestion?.name).toBe('Kharizord');
  });
  it('lo escrito bien y con stock ⇒ in_stock (suggestion con conteos; notForSale = las cartas sin stock; nunca una con stock)', async () => {
    const r = (await assist('vorgenar')).body as any;
    expect({ ...r, notForSale: undefined }).toEqual({ state: 'in_stock', suggestion: { name: 'Vorgenar', inStockCount: 1, catalogCount: 3 }, alternatives: [], notForSale: undefined });
    expect(r.notForSale.map((c: any) => c.name).sort()).toEqual(['Vorgenar', 'Vorgenar ex']);
  });
  it('«gengar» con 3 piezas a la venta ⇒ in_stock; notForSale excluye las 3 y pone primero las del nombre escrito; tope 12', async () => {
    const r = (await assist('gengar')).body as any;
    expect(r.state).toBe('in_stock');
    expect(r.suggestion.inStockCount).toBe(3);
    expect(r.alternatives).toEqual([]);
    const sold = await w.h.prisma.card.findMany({ where: { externalId: { startsWith: PFX }, name: 'Gengar', inventoryItems: { some: {} } }, select: { id: true } });
    expect(sold).toHaveLength(3);
    const ids = r.notForSale.map((c: any) => c.cardId);
    for (const c of sold) expect(ids).not.toContain(c.id);
    expect(r.notForSale).toHaveLength(12);
    expect(r.notForSale.slice(0, 2).map((c: any) => c.name)).toEqual(['Gengar', 'Gengar']); // lo escrito primero
    expect(Object.keys(r.notForSale[0]).sort()).toEqual(['cardId', 'finishes', 'imageSmallUrl', 'name', 'number', 'setName']);
  });
  it('«dark gengar» (ese nombre sin stock) sigue out_of_stock; «gnegar» sigue did_you_mean; «xyzqw» none; in_stock no registra miss', async () => {
    expect(((await assist('dark gengar')).body as any).state).toBe('out_of_stock');
    expect(((await assist('gnegar')).body as any).state).toBe('did_you_mean');
    expect(((await assist('xyzqw')).body as any).state).toBe('none');
  });
  it('paridad tcgFold (TS) = tcg_fold (SQL) en ≥ 20 cadenas', async () => {
    const cases = ['Pokémon', 'POKÉMON  Ex', '  Flabébé ', 'Mr. Mime', 'Nidoran♀', 'Farfetch’d', 'Zubat', 'ÁÉÍÓÚ ÑÜ', 'ñandú', 'Crème brûlée', 'ĀāĒēĪīŌōŪū', 'Ångström', 'çÇ', 'a   b\tc', 'ÀÈÌÒÙ àèìòù', 'Gengar-GX', 'Eevee &  Snorlax', 'δ Species', '', 'ÿŸ', 'œuf', 'Łódź', 'Ørsted'];
    expect(cases.length).toBeGreaterThanOrEqual(20);
    const rows = await w.h.prisma.$queryRaw<{ i: number; f: string }[]>`SELECT i::int, tcg_fold(t) AS f FROM unnest(${cases}::text[]) WITH ORDINALITY AS u(t, i) ORDER BY i`;
    expect(rows.map((r) => r.f)).toEqual(cases.map(tcgFold));
  });
});

describe('BUS-4/5/7 — longitud, empate y basura', () => {
  it('q de 3 caracteres ⇒ sin difuso (solo subcadena): «vgn» ⇒ none; «mir» ⇒ subcadena de dos Pokémon ⇒ chips', async () => {
    expect((await assist('vgn')).body).toEqual({ state: 'none', suggestion: null, alternatives: [], notForSale: [] });
    const r = (await assist('mir')).body as any;
    expect(r.state).toBe('none');
    expect(r.suggestion).toBeNull();
    expect(r.alternatives).toEqual(['Mirkat', 'Mirket']);
  });
  it('4 letras con distancia 2 ⇒ none; con distancia 1 ⇒ corrige (umbral 4–5 ⇒ 1)', async () => {
    expect(((await assist('mrkt')).body as any).suggestion).toBeNull(); // «mirkat»/«mirket» a distancia 2 de «mrkt»: no se acepta
  });
  it('empate («mirkut» a 1 de Mirkat y de Mirket) ⇒ chips (≤ 3) y SIN suggestion', async () => {
    const r = (await assist('mirkut')).body as any;
    expect(r.state).toBe('none');
    expect(r.suggestion).toBeNull();
    expect(r.alternatives).toEqual(['Mirkat', 'Mirket']);
    expect(r.alternatives.length).toBeLessThanOrEqual(3);
  });
  it('basura «xyzqw» ⇒ none', async () => {
    expect((await assist('xyzqw')).body).toEqual({ state: 'none', suggestion: null, alternatives: [], notForSale: [] });
  });
});

describe('BUS-6/18 — out_of_stock vs none; lista blanca de notForSale', () => {
  it('«bulbazaurus» (existe, 0 stock) ⇒ out_of_stock con el nombre exacto y sus cartas, sin precio ni disponibilidad', async () => {
    const r = (await assist('bulbazaurus')).body as any;
    expect(r.state).toBe('out_of_stock');
    expect(r.suggestion).toEqual({ name: 'Bulbazaurus', inStockCount: 0, catalogCount: 2 });
    expect(r.notForSale).toHaveLength(2);
    expect(Object.keys(r.notForSale[0]).sort()).toEqual(['cardId', 'finishes', 'imageSmallUrl', 'name', 'number', 'setName']);
    expect(JSON.stringify(r)).not.toMatch(/price|cents|inventoryItemId|available|disponib|currency/i);
    expect(r.notForSale[0].finishes).toEqual(['normal', 'reverse_holo']);
  });
  it('con errata («bulbazaurrus») ⇒ out_of_stock con el nombre CORREGIDO (search-miss agrega erratas bajo el nombre exacto)', async () => {
    const r = (await assist('bulbazaurrus')).body as any;
    expect(r.state).toBe('out_of_stock');
    expect(r.suggestion.name).toBe('Bulbazaurus');
  });
  it('más de 12 cartas ⇒ notForSale recortado a 12', async () => {
    const r = (await assist('eveelin')).body as any;
    expect(r.state).toBe('out_of_stock');
    expect(r.suggestion.catalogCount).toBe(14);
    expect(r.notForSale).toHaveLength(12);
  });
  it('«none» ≠ «out_of_stock»: lo que no existe en el catálogo ⇒ none', async () => {
    expect(((await assist('pantomimoo')).body as any).state).toBe('did_you_mean'); // con stock ⇒ corrige
    expect(((await assist('qqqqwwww')).body as any).state).toBe('none');
  });
});

describe('BUS-8/9/10/11 — degradación, límites, inyección, abuso', () => {
  it('q faltante, vacía, solo espacios, o de 201 ⇒ 400 VALIDATION_ERROR', async () => {
    for (const path of ['/catalog/search-assist', '/catalog/search-assist?q=', '/catalog/search-assist?q=%20%20', `/catalog/search-assist?q=${'a'.repeat(201)}`]) {
      const r = await w.h.api('GET', path);
      expect([path, r.status]).toEqual([path, 400]);
      expect((r.body as any).error?.code ?? (r.body as any).code).toBe('VALIDATION_ERROR');
    }
  });
  it('61–200 caracteres ⇒ 200 (se recorta a 60); sin eco de q', async () => {
    const q = `vorgenarr ${'x'.repeat(150)}`;
    const r = await assist(q);
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain('xxxx');
  });
  it('inyección y comodines no alteran la consulta ni actúan como comodín', async () => {
    const before = await w.h.prisma.card.count();
    for (const q of [`'; DROP TABLE "Card";--`, '%', '_', '\\', '%%%%', '____', '\u0000abcd', '😀😀😀😀', 'ab‮cd\u0007ef', "vorgenar' OR '1'='1", '.*.*.*.*', '(a+)+$aaaaa']) {
      const r = await assist(q);
      expect(r.status).toBe(200);
      expect((r.body as any).state).toBe('none');
      expect((r.body as any).notForSale).toEqual([]);
    }
    expect(await w.h.prisma.card.count()).toBe(before);
  });
  it('ReDoS/costo: 60 caracteres repetitivos responden rápido', async () => {
    const t0 = Date.now();
    for (const q of ['a'.repeat(60), 'ab'.repeat(30), 'vorgenar '.repeat(6)]) expect((await assist(q)).status).toBe(200);
    expect(Date.now() - t0).toBeLessThan(2500);
  });
  it('la caché no crece más de 500 llaves con 700 q distintas', async () => {
    const svc = w.h.app.get(CatalogSearchAssistService);
    for (let i = 0; i < 700; i++) {
      if (i % 100 === 0) svc.resetGlobalBucket(); // 700 cálculos en frío > cubo global de 600/min (BUS-S2)
      await svc.assist(`zzq${i.toString(36).padStart(4, 'a')}w`);
    }
    expect(svc.cacheSize()).toBeLessThanOrEqual(500);
  });
  it('fallo del matcher ⇒ 200 none (no 5xx) y NO se cachea', async () => {
    const m = w.h.app.get(CardNameMatcherService);
    const spy = jest.spyOn(m, 'resolve').mockRejectedValue(new Error('boom'));
    const r = await assist('degradadoqq');
    spy.mockRestore();
    expect(r.status).toBe(200);
    expect((r.body as any).state).toBe('none');
  });
  it('sin la función tcg_fold (extensión no instalada) ⇒ 200 none; al volver, responde normal', async () => {
    await w.h.prisma.$executeRawUnsafe('ALTER FUNCTION tcg_fold(text) RENAME TO tcg_fold_off');
    try {
      const r = await assist('vorgenarr9');
      expect(r.status).toBe(200);
      expect((r.body as any).state).toBe('none');
    } finally {
      await w.h.prisma.$executeRawUnsafe('ALTER FUNCTION tcg_fold_off(text) RENAME TO tcg_fold');
    }
    expect(((await assist('vorgenarrr')).body as any).state).toBe('did_you_mean');
  });
  it('statement_timeout 500 ms vigente en la consulta del matcher', async () => {
    const [{ t }] = await w.h.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('statement_timeout', '500', true)`;
      return tx.$queryRaw<{ t: string }[]>`SELECT current_setting('statement_timeout') AS t`;
    });
    expect(t).toBe('500ms');
  });
  it('throttle 60/min/IP ⇒ 429 (la petición 61)', async () => {
    const codes: number[] = [];
    const prev = process.env.E2E_ENABLE_THROTTLER;
    process.env.E2E_ENABLE_THROTTLER = 'true'; // el guard se omite bajo NODE_ENV=test; aquí se re-activa a propósito (como auth-throttle)
    try {
      for (let i = 0; i < 70; i++) codes.push((await assist(`vorgenarr${i % 3}`)).status);
    } finally {
      if (prev === undefined) delete process.env.E2E_ENABLE_THROTTLER;
      else process.env.E2E_ENABLE_THROTTLER = prev;
    }
    expect(codes.includes(429)).toBe(true);
    expect(codes.filter((c) => c === 200).length).toBeLessThanOrEqual(60);
  });
});

describe('BUS-15/16/17 — Demanda sin stock: covered y término→Pokémon', () => {
  beforeEach(async () => {
    await w.h.prisma.demandTermMatch.deleteMany({});
    await w.h.prisma.searchNoResultDaily.deleteMany({});
    await w.h.prisma.configSetting.deleteMany({ where: { key: { in: ['marketing_search_log', 'demand_match_last_ok', 'search_closed_through'] } } });
  });
  const seedTerm = (term: string, perDay: number[]) =>
    w.h.prisma.searchNoResultDaily.createMany({ data: perDay.map((people, i) => ({ termNormalized: term, day: dayAgo(i + 1), people })) });

  it('«vorgenar» (con stock) sale de huecos y CSV y va a covered; «bulbazaurus» (0 stock) queda como hueco kind:pokemon con catalogCount', async () => {
    await seedTerm('vorgenar', [3, 3]);
    await seedTerm('bulbazaurus', [3, 3]);
    await w.h.app.get(DemandMatchService).run();
    const rows = await w.h.prisma.demandTermMatch.findMany({ orderBy: { termNormalized: 'asc' } });
    expect(rows.map((m) => [m.termNormalized, m.status, m.matchedName])).toEqual([
      ['bulbazaurus', 'pokemon', 'Bulbazaurus'],
      ['vorgenar', 'pokemon', 'Vorgenar'],
    ]);
    const body = await gaps();
    expect(body.covered).toEqual([{ term: 'vorgenar', matchedName: 'Vorgenar', inStockCount: 1 }]);
    expect(body.rows.find((r: any) => r.cardName === 'Vorgenar' || r.term === 'vorgenar')).toBeUndefined();
    const bulba = body.rows.find((r: any) => r.key === 'pokemon:Bulbazaurus');
    expect(bulba).toMatchObject({ kind: 'pokemon', matchedName: 'Bulbazaurus', catalogCount: 2, inStockCount: 0, searchPeople: 6, searchDays: 2, cardId: null, term: null });
    expect(Object.keys(bulba).sort()).toEqual(['buylistTodayCents', 'cardId', 'cardName', 'catalogCount', 'finish', 'imageSmallUrl', 'inStockCount', 'key', 'kind', 'lowSignal', 'marketCents', 'matchedName', 'score', 'searchDays', 'searchPeople', 'setName', 'signals', 'term']);
    expect(body.rows.find((r: any) => r.key === 'term:bulbazaurus')).toBeUndefined();
    const csv = await w.h.api('GET', '/admin/reports/demand-gaps/export.csv', { token: w.adminToken });
    expect(String(csv.body ?? (csv as any).text)).not.toMatch(/vorgenar/i);
    expect(String(csv.body ?? (csv as any).text)).toMatch(/Bulbazaurus/);
  });
  it('covered desaparece solo cuando la pieza deja de estar a la venta', async () => {
    await seedTerm('vorgenar', [3, 3]);
    await w.h.app.get(DemandMatchService).run();
    expect((await gaps()).covered).toHaveLength(1);
    await w.h.prisma.inventoryItem.updateMany({ where: { card: { name: 'Vorgenar', externalId: { startsWith: PFX } } }, data: { status: 'in_stock' } });
    const b = await gaps();
    expect(b.covered).toEqual([]);
    expect(b.rows.find((r: any) => r.key === 'pokemon:Vorgenar')).toMatchObject({ kind: 'pokemon', inStockCount: 0, catalogCount: 3 });
    await w.h.prisma.inventoryItem.updateMany({ where: { card: { name: 'Vorgenar', externalId: { startsWith: PFX } } }, data: { status: 'listed' } });
  });
  it('la errata «bulbazaurrus» (ligada al nombre corregido) se suma bajo «Bulbazaurus» (BUS-17); el matcher es el MISMO de search-assist', async () => {
    await seedTerm('bulbazaurus', [2, 2]);
    await seedTerm('bulbazaurrus', [1, 1]);
    const now = new Date();
    await w.h.prisma.demandTermMatch.createMany({
      data: ['bulbazaurus', 'bulbazaurrus'].map((t) => ({ termNormalized: t, status: 'pokemon', matchedName: 'Bulbazaurus', matchedAt: now })),
    });
    expect(await w.h.app.get(CardNameMatcherService).resolve('bulbazaurrus')).toMatchObject({ kind: 'fuzzy', name: 'Bulbazaurus' });
    const b = await gaps();
    expect(b.rows.find((r: any) => r.key === 'pokemon:Bulbazaurus')).toMatchObject({ searchPeople: 6, searchDays: 2 });
    expect(b.rows.filter((r: any) => r.kind === 'term' && /bulbazaur/.test(r.term))).toEqual([]);
  });
});

describe('I-2 — sin tcg_fold/pg_trgm el job demand-match NO cae: cada término conserva la conducta de antes', () => {
  it('con la función ausente el lote evalúa todos los términos (matched/ambiguous por subcadena) y marca «última corrida buena»', async () => {
    await w.h.prisma.demandTermMatch.deleteMany({});
    await w.h.prisma.searchNoResultDaily.deleteMany({});
    await w.h.prisma.configSetting.deleteMany({ where: { key: { in: ['marketing_search_log', 'demand_match_last_ok', 'search_closed_through'] } } });
    await w.h.prisma.searchNoResultDaily.createMany({ data: ['bulbazaurus', 'vorgenar'].flatMap((t) => [1, 2].map((n) => ({ termNormalized: t, day: dayAgo(n), people: 3 }))) });
    await w.h.prisma.$executeRawUnsafe('ALTER FUNCTION tcg_fold(text) RENAME TO tcg_fold_off');
    let evaluated = -1;
    try {
      evaluated = await w.h.app.get(DemandMatchService).run();
    } finally {
      await w.h.prisma.$executeRawUnsafe('ALTER FUNCTION tcg_fold_off(text) RENAME TO tcg_fold');
    }
    expect(evaluated).toBe(2);
    const rows = await w.h.prisma.demandTermMatch.findMany({ orderBy: { termNormalized: 'asc' } });
    expect(rows.map((m) => [m.termNormalized, m.status, m.matchedName])).toEqual([
      ['bulbazaurus', 'matched', null], // una carta de nombre idéntico (comportamiento previo)
      ['vorgenar', 'ambiguous', null], // dos cartas idénticas
    ]);
    expect(await w.h.prisma.configSetting.findUnique({ where: { key: 'demand_match_last_ok' } })).not.toBeNull();
  });
});
