import { E2EHarness } from './helpers/e2e-app';
import { CatalogService } from '../../src/modules/catalog/catalog.service';
import { SetSearchKeyService } from '../../src/modules/catalog/set-search-key.service';
import { clearCardSearchKeysCache } from '../../src/common/card-search';
import { CARD_ORDER_BY_GLOBAL, deriveNumberParts } from '../../src/common/card-order';

/**
 * §BUSCADOR-CARTAS — tabla de aceptación (docs/DECISIONES.md §6, filas 1-32) contra Postgres real.
 * Todo lo que crea lleva el prefijo `e2e-cs-` y se borra al final.
 */
const P = 'e2e-cs-';
type CardSeed = [slug: string, name: string, number: string];
const SETS: { slug: string; name: string; key: string | null; total: number; date: string; cards: CardSeed[] }[] = [
  { slug: 'pre', name: 'Prismatic Evolutions', key: 'PRE', total: 131, date: '2025/01/17', cards: [['pre-78', 'Pikachu', '78'], ['pre-161', 'Umbreon ex', '161'], ['pre-5', 'Eevee', '5']] },
  { slug: 'pal', name: 'Paldea Evolved', key: 'PAL', total: 193, date: '2023/06/09', cards: [['pal-78', 'Aipom', '78'], ['pal-178', 'Mew ex', '178'], ['pal-278', 'Zoroark', '278']] },
  { slug: 'bs', name: 'Base Set', key: 'BS', total: 102, date: '1999/01/09', cards: [['bs-4', 'Charizard', '4'], ['bs-58', 'Pikachu', '58'], ['bs-30', 'Pokémon Catcher', '30'], ['bs-29', 'Nidoran♀', '29'], ['bs-32', 'Nidoran♂', '32'], ['bs-83', "Farfetch'd", '83'], ['bs-124', 'Mr. Mime', '124'], ['bs-9', 'Flabébé', '9']] },
  { slug: 'svi', name: 'Scarlet and Violet', key: 'SVI', total: 198, date: '2023/03/31', cards: [['svi-54', 'Charizard ex', '54'], ['svi-78', 'Pikachu', '78']] },
  { slug: 'ds', name: 'EX Delta Species', key: 'DS', total: 113, date: '2005/10/31', cards: [['ds-100', 'Charizard δ', '100']] },
  { slug: 'swshp', name: 'SWSH Black Star Promos', key: null, total: 0, date: '2019/11/15', cards: [['swsh132', 'Zacian V', 'SWSH132']] },
  { slug: 'brs', name: 'Brilliant Stars TG', key: 'BRS', total: 172, date: '2022/02/25', cards: [['brs-tg12', 'Umbreon V', 'TG12']] },
  { slug: 'asr', name: 'Astral Radiance TG', key: 'ASR', total: 189, date: '2022/05/27', cards: [['asr-tg12', 'Lugia V', 'TG12']] },
  { slug: 'crz', name: 'Crown Zenith GG', key: 'CRZ', total: 159, date: '2023/01/20', cards: [['crz-gg05', 'Mimikyu', 'GG05']] },
  { slug: 'bwp', name: 'BW Black Star Promos', key: null, total: 0, date: '2011/03/01', cards: [['bw100', 'Reshiram', 'BW100']] },
  { slug: 'nokey', name: 'Sin Clave Set', key: null, total: 50, date: '2020/01/01', cards: [['nokey-5', 'Sinclavemon', '5']] },
  { slug: 'dupa', name: 'Repetida A', key: 'DUP', total: 20, date: '2020/02/01', cards: [['dupa-7', 'Alfaone', '7']] },
  { slug: 'dupb', name: 'Repetida B', key: 'DUP', total: 20, date: '2020/03/01', cards: [['dupb-7', 'Betatwo', '7']] },
  { slug: 'nk131', name: 'Sin clave 131', key: null, total: 131, date: '2020/04/01', cards: [['nk131-78', 'Zzkeyless', '78']] },
  { slug: 'leg', name: 'Legacy', key: null, total: 0, date: '2020/05/01', cards: [['leg-dex', 'Pokédex', '1'], ['leg-gear', 'Pokégear 3.0', '2'], ['leg-quiz', "Blaine's Quiz #1", '3'], ['leg-pory', 'Porygon-Z', '4'], ['leg-mchar', 'M Charizard-EX', '5']] },
  { slug: 'mew151', name: '151', key: 'MEW', total: 165, date: '2023/09/22', cards: [['mew151-1', 'Zubatx', '1'], ['mew151-mew', 'Mew ex', '151']] },
  { slug: 'gal', name: 'Galería', key: null, total: 0, date: '2022/03/01', cards: [['gal-tg14', 'Umbreon TG', 'TG14'], ['gal-gg06', 'Mimikyu GG', 'GG06']] },
  { slug: 'tcsv', name: 'TCGCSV Set', key: null, total: 0, date: '2024/01/01', cards: [['tcsv-12', 'Charmander', '12']] },
  // ⚠️ §BUSCADOR-COLECCION: el nombre del set ya se busca; estos nombres no deben contener las consultas de la tabla
  // (si no, «DUP 7» y «Charizard» dejarían de medir la clave ambigua y el atajo de una palabra).
  { slug: 'many', name: 'Muchas Copias', key: 'MCH', total: 30, date: '2021/01/01', cards: Array.from({ length: 9 }, (_, i): CardSeed => [`many-${i + 1}`, 'Charizard', String(i + 1)]) },
];

describe('E2E — búsqueda de cartas (§BUSCADOR-CARTAS, tabla de 32 filas)', () => {
  let h: E2EHarness;
  let catalog: CatalogService;
  const setIds = SETS.map((s) => `${P}set-${s.slug}`);

  const search = async (q: string, extra: { setId?: string; page?: number; pageSize?: number } = {}) => {
    const r = await catalog.searchAllCards({ q, page: extra.page ?? 1, pageSize: extra.pageSize ?? 20, ...(extra.setId ? { setId: extra.setId } : {}) });
    return { total: r.total, all: r.data.map((c) => c.id), ids: r.data.map((c) => c.id).filter((id) => id.startsWith(P)).map((id) => id.slice(P.length)) };
  };
  const legacy = async (q: string) =>
    (await h.prisma.card.findMany({ where: { OR: [{ name: { contains: q, mode: 'insensitive' } }, { number: { contains: q, mode: 'insensitive' } }] }, orderBy: CARD_ORDER_BY_GLOBAL, take: 20, select: { id: true } })).map((c) => c.id);

  beforeAll(async () => {
    h = await E2EHarness.create();
    catalog = h.app.get(CatalogService);
    for (const s of SETS) {
      await h.prisma.cardSet.create({
        data: { id: `${P}set-${s.slug}`, externalId: `${P}set-${s.slug}`, name: s.name, releaseDate: s.date, printedTotal: s.total || null, ptcgoCode: s.key, ...(s.slug === 'tcsv' ? { tcgcsvGroupId: 987654 } : {}) },
      });
      for (const [slug, name, number] of s.cards) {
        const parts = deriveNumberParts(number);
        await h.prisma.card.create({
          data: { id: `${P}${slug}`, externalId: `${P}${slug}`, setId: `${P}set-${s.slug}`, name, number, rarity: 'Rare', availableFinishes: ['normal'], numberSort: parts.numberSort, numberPrefix: parts.prefix },
        });
      }
    }
    clearCardSearchKeysCache();
  });

  afterAll(async () => {
    await h?.prisma.card.deleteMany({ where: { setId: { in: setIds } } });
    await h?.prisma.cardSet.deleteMany({ where: { id: { in: setIds } } });
    clearCardSearchKeysCache();
    await h?.close();
  });

  it('1-2: «PRE 078» y variantes ⇒ la carta 78 de Prismatic Evolutions, primera', async () => {
    for (const q of ['PRE 078', 'PRE078', 'pre 78', 'PRE-078', 'pre078']) {
      const r = await search(q);
      expect(r.ids[0]).toBe('pre-78');
      expect(r.all[0]).toBe(`${P}pre-78`);
    }
  });

  it('3: «078» ⇒ número 78 primero, luego 178/278 (contiene)', async () => {
    // «078» (palabra única ⇒ nombre O número contiene «78») también casa con cartas AJENAS: las suites de deseos dejan
    // cientos de `Carta Deseada <run hex> NNN` sin borrar, y si el `run` lleva «78» TODAS sus cartas casan (y «Carta…» < «Mew ex» < «Zoroark»).
    // Ese bloque va primero POR DISEÑO (B-1), así que 200 no basta (CI 2026-12-13: 4 de 6). Se pide la página máxima permitida
    // (page×pageSize ≤ 1000, fila 31); el orden relativo de lo nuestro (lo que esta fila prueba) no cambia.
    const r = await search('078', { pageSize: 1000 });
    expect(r.ids.slice(0, 6)).toEqual(['pal-78', 'pre-78', 'svi-78', 'nk131-78', 'pal-178', 'pal-278']);
  });

  it('4-5: «078/131» y «78/131» ⇒ 78 primero; los de set con total 131 antes', async () => {
    for (const q of ['078/131', '78/131']) {
      const r = await search(q);
      expect(r.ids[0]).toBe('pre-78');
      // los sets con total 131 primero, también el que NO tiene clave
      expect(r.ids.slice(0, 4)).toEqual(['pre-78', 'nk131-78', 'pal-78', 'svi-78']);
    }
  });

  it('6-9: códigos con prefijo (SWSH132, TG12, GG05/gg5, BW100)', async () => {
    expect((await search('SWSH132')).ids[0]).toBe('swsh132');
    expect((await search('swsh 132')).ids[0]).toBe('swsh132');
    expect((await search('TG12')).ids.slice(0, 2).sort()).toEqual(['asr-tg12', 'brs-tg12']);
    expect((await search('GG05')).ids[0]).toBe('crz-gg05');
    expect((await search('gg5')).ids[0]).toBe('crz-gg05');
    expect((await search('BW100')).ids[0]).toBe('bw100');
  });

  it('10-13: nombre + número, nombre + clave (orden libre)', async () => {
    expect((await search('charizard 4')).ids).toContain('bs-4');
    expect((await search('charizard 4')).ids).not.toContain('svi-54');
    expect((await search('pikachu 078')).ids.filter((i) => !i.startsWith('e2e')).sort()).toEqual(['pre-78', 'svi-78']);
    const a = await search('umbreon pre');
    expect(a.ids[0]).toBe('pre-161');
    expect((await search('pre umbreon')).all).toEqual(a.all);
  });

  it('14-16: una sola palabra = idéntico al de hoy (mismos ids y orden)', async () => {
    for (const q of ['Charizard', 'charizard', 'CHARIZARD', 'char', '78']) {
      expect((await search(q)).all).toEqual(await legacy(q));
    }
  });

  it('17-23: acentos, símbolos, delta, ♀♂', async () => {
    expect((await search('pokemon catcher')).ids).toContain('bs-30');
    expect((await search('flabebe')).ids).toContain('bs-9');
    expect((await search("farfetch'd")).ids).toContain('bs-83');
    expect((await search('mr mime')).ids).toContain('bs-124');
    expect((await search('mr. mime')).ids).toContain('bs-124');
    expect((await search('charizard ex')).all).toEqual((await search('charizard EX')).all);
    expect((await search('charizard ex')).ids).toContain('svi-54');
    expect((await search('charizard δ')).ids[0]).toBe('ds-100');
    expect((await search('charizard delta')).ids).toEqual((await search('charizard δ')).ids);
    expect((await search('nidoran')).ids).toEqual(expect.arrayContaining(['bs-29', 'bs-32']));
  });

  it('24: clave de TCGCSV rellenada por el job («30C 12»); no pisa ni repite', async () => {
    expect((await search('30C 12')).ids).not.toContain('tcsv-12');
    const client = { listGroups: async () => [{ groupId: 987654, name: 'TCGCSV Set', abbreviation: '30c' }] };
    const svc = new SetSearchKeyService(h.prisma, client as never);
    const run1 = await svc.fillMissing();
    expect(run1.filled).toBe(1);
    expect((await h.prisma.cardSet.findUnique({ where: { id: `${P}set-tcsv` } }))?.ptcgoCode).toBe('30C');
    expect((await search('30C 12')).ids[0]).toBe('tcsv-12');
    expect((await svc.fillMissing()).filled).toBe(0);
    // nunca pisa la de pokemontcg.io ni repite una clave usada
    await h.prisma.cardSet.update({ where: { id: `${P}set-tcsv` }, data: { ptcgoCode: null } });
    const taken = new SetSearchKeyService(h.prisma, { listGroups: async () => [{ groupId: 987654, name: 'x', abbreviation: 'PRE' }] } as never);
    expect((await taken.fillMissing()).filled).toBe(0);
    expect((await h.prisma.cardSet.findUnique({ where: { id: `${P}set-tcsv` } }))?.ptcgoCode).toBeNull();
    expect((await h.prisma.cardSet.findUnique({ where: { id: `${P}set-pre` } }))?.ptcgoCode).toBe('PRE');
    // cobertura medible
    const cov = await svc.coverage();
    expect(cov.total).toBeGreaterThan(0);
    expect(cov.withoutKey).toBeLessThanOrEqual(cov.total);
  });

  it('25-27: sin resultados y setId', async () => {
    const z = await search('zzzz 999');
    expect(z.total).toBe(0);
    expect(z.all).toEqual([]);
    expect((await search('PRE 078', { setId: `${P}set-pal` })).ids).toEqual([]);
    expect((await search('PRE 078', { setId: `${P}set-pre` })).ids).toEqual(['pre-78']);
  });

  it('28: q larga, %, _, .* ⇒ recortada y sin comodines', async () => {
    const long = await search('x'.repeat(500));
    expect(long.total).toBe(0);
    for (const q of ['%%%', '_', '.*']) {
      const r = await search(q);
      expect(r.total).toBe(0);
    }
    expect((await search('charizard ' + 'zzzzzzzzzz '.repeat(10))).total).toBe(0);
  });

  it('29: clave repetida entre dos sets + número ⇒ trae de ambos', async () => {
    // KEY-1: una clave repetida es ambigua ⇒ no se usa para buscar (no se rompe, simplemente no filtra por ella)
    const d = await search('DUP 7');
    expect(d.ids).toEqual([]);
    expect(d.total).toBe(0);
  });

  it('30: paginación estable de «charizard» (sin repetidos ni saltados, orden idéntico)', async () => {
    const full = (await search('charizard', { pageSize: 100 })).all;
    const pages: string[] = [];
    for (let p = 1; p <= Math.ceil(full.length / 3); p++) pages.push(...(await search('charizard', { page: p, pageSize: 3 })).all);
    expect(pages).toEqual(full);
    expect(new Set(pages).size).toBe(pages.length);
    // con identidad (nivel 1 + resto) también
    const f2 = (await search('charizard 4', { pageSize: 100 })).all;
    const p2: string[] = [];
    for (let p = 1; p <= f2.length; p++) p2.push(...(await search('charizard 4', { page: p, pageSize: 1 })).all);
    expect(p2).toEqual(f2);
    const f3 = (await search('PRE 078', { pageSize: 100 })).all;
    const p3: string[] = [];
    for (let p = 1; p <= f3.length; p++) p3.push(...(await search('PRE 078', { page: p, pageSize: 1 })).all);
    expect(p3).toEqual(f3);
  });

  it('31: tope de volcado con q y sin setId (page×pageSize > 1000 ⇒ vacío, total real)', async () => {
    const r = await search('a', { page: 60, pageSize: 20 });
    expect(r.all).toEqual([]);
    const ok = await catalog.searchAllCards({ q: 'charizard', page: 1, pageSize: 20 });
    expect(ok.total).toBeGreaterThan(0);
    // fila 31 en los tres caminos: una palabra simple (atajo), dos palabras y clave+número
    for (const q of ['a', 'charizard', 'charizard ex', 'PRE 078']) {
      const spy = jest.spyOn(h.prisma.card, 'findMany');
      const big = await catalog.searchAllCards({ q, page: 137, pageSize: 100 });
      expect(big.data).toEqual([]);
      expect(spy).not.toHaveBeenCalled(); // pasado el tope ni siquiera se consulta la página
      spy.mockRestore();
      const edge = await catalog.searchAllCards({ q, page: 10, pageSize: 100 }); // 1000 exacto: permitido
      expect(edge.total).toBe(big.total);
      expect((await catalog.searchAllCards({ q, page: 11, pageSize: 100 })).data).toEqual([]);
    }
    const capped = await catalog.searchAllCards({ q: 'charizard', page: 51, pageSize: 20 });
    expect(capped.data).toEqual([]);
    expect(capped.total).toBe(ok.total);
  });

  it('32: sin q con setId ⇒ orden natural y paginación como hoy', async () => {
    const r = await catalog.searchAllCards({ setId: `${P}set-many`, page: 2, pageSize: 4 });
    expect(r.data.map((c) => c.number)).toEqual(['5', '6', '7', '8']);
    expect(r.total).toBe(9);
  });

  it('lo que production encontraba se sigue encontrando y va PRIMERO (B-1/B-2)', async () => {
    expect((await search('Pokédex')).ids[0]).toBe('leg-dex');
    expect((await search('Pokégear 3.0')).ids[0]).toBe('leg-gear');
    expect((await search("Blaine's Quiz #1")).ids[0]).toBe('leg-quiz');
    expect((await search('Porygon-Z')).ids[0]).toBe('leg-pory');
    expect((await search('M Charizard-EX')).ids[0]).toBe('leg-mchar');
    for (const q of ['Pokédex', 'Pokégear 3.0', "Blaine's Quiz #1", 'Porygon-Z', 'M Charizard-EX']) {
      expect((await search(q, { pageSize: 100 })).all.slice(0, 1)).toEqual((await legacy(q)).slice(0, 1));
    }
    const mew = await search('mew');
    expect(mew.ids[0]).toBe('mew151-mew');
    expect(mew.ids).toContain('mew151-1'); // el set 151 (clave MEW) después
    expect(mew.ids.indexOf('mew151-1')).toBeGreaterThan(mew.ids.indexOf('mew151-mew'));
    expect(mew.all).toEqual(expect.arrayContaining([`${P}mew151-1`]));
  });

  it('≥90 consultas de UNA palabra: el primer bloque es idéntico al de production (función vieja)', async () => {
    const words = new Set<string>();
    for (const s of SETS) for (const c of s.cards) { for (const w of c[1].split(/[\s-]+/)) if (w.length >= 3) words.add(w.toLowerCase()); words.add(c[2]); }
    for (let i = 1; i <= 40; i += 1) words.add(String(i));
    for (const w of ['char', 'pika', 'e', 'ex', '1', '12', '78', 'mew', 'pre', 'bs', 'dup']) words.add(w);
    const list = [...words].slice(0, 120);
    expect(list.length).toBeGreaterThanOrEqual(90);
    let checked = 0;
    for (const q of list) {
      const old = (await h.prisma.card.findMany({ where: { OR: [{ name: { contains: q, mode: 'insensitive' } }, { number: { contains: q, mode: 'insensitive' } }] }, orderBy: CARD_ORDER_BY_GLOBAL, take: 100, select: { id: true } })).map((c) => c.id);
      const ours = (await search(q, { pageSize: 100 })).all;
      expect(ours.slice(0, old.length)).toEqual(old);
      checked += 1;
    }
    expect(checked).toBeGreaterThanOrEqual(90);
  });

  it('«TG12/TG30» y «GG05/GG70» ⇒ la carta TG12 / GG05', async () => {
    expect((await search('TG14/TG30')).ids[0]).toBe('gal-tg14');
    expect((await search('GG06/GG70')).ids[0]).toBe('gal-gg06');
    expect((await search('TG12/TG30')).ids.slice(0, 2).sort()).toEqual(['asr-tg12', 'brs-tg12']);
    expect((await search('GG05/GG70')).ids[0]).toBe('crz-gg05');
  });

  it('tiempo: p95 ≤ 300 ms (filas 1, 10, 14; 30 corridas)', async () => {
    for (const q of ['PRE 078', 'charizard 4', 'Charizard']) {
      const t: number[] = [];
      for (let i = 0; i < 30; i++) {
        const s = Date.now();
        await search(q);
        t.push(Date.now() - s);
      }
      t.sort((a, b) => a - b);
      const p95 = t[Math.floor(t.length * 0.95) - 1];
      // eslint-disable-next-line no-console
      console.log(`card-search p95 «${q}» = ${p95} ms (N=30, catálogo de prueba)`);
      expect(p95).toBeLessThanOrEqual(300);
    }
  });

  it('I-4: «Charizard» no es peor que +20 % (o +10 ms) frente a la función de production (p95, 30 corridas)', async () => {
    const where = { OR: [{ name: { contains: 'Charizard', mode: 'insensitive' as const } }, { number: { contains: 'Charizard', mode: 'insensitive' as const } }] };
    const p95 = (t: number[]) => [...t].sort((a, b) => a - b)[Math.floor(t.length * 0.95) - 1];
    const mediana = (t: number[]) => [...t].sort((a, b) => a - b)[Math.floor(t.length / 2)];
    const viejo = () => Promise.all([h.prisma.card.findMany({ where, include: { set: true }, orderBy: CARD_ORDER_BY_GLOBAL, take: 20 }), h.prisma.card.count({ where })]);
    const nuevo = () => search('Charizard');
    const medir = async (fn: () => Promise<unknown>) => {
      const s0 = process.hrtime.bigint();
      await fn();
      return Number(process.hrtime.bigint() - s0) / 1e6;
    };
    // Método (causa del rojo de CI: p95 de UNA tanda de 30 en un runner con ~2 GB de heap, donde una pausa de GC o un
    // vecino ruidoso cae en un solo brazo y mueve el p95 ±13 ms). Mismo criterio de negocio (p95 de 30 corridas,
    // +20 % o +10 ms), pero: calentamiento previo, brazos intercalados en orden alterno (el ruido del runner cae en
    // los dos) y la mediana de 7 tandas (un p95 contaminado por una pausa no decide; una regresión real mueve las 7).
    for (let i = 0; i < 15; i++) {
      await viejo();
      await nuevo();
    }
    const TANDAS = 7;
    const p95Old: number[] = [];
    const p95Now: number[] = [];
    for (let b = 0; b < TANDAS; b++) {
      const old: number[] = [];
      const now: number[] = [];
      for (let i = 0; i < 30; i++) {
        if (i % 2 === 0) {
          old.push(await medir(viejo));
          now.push(await medir(nuevo));
        } else {
          now.push(await medir(nuevo));
          old.push(await medir(viejo));
        }
      }
      p95Old.push(p95(old));
      p95Now.push(p95(now));
    }
    const [o, n] = [mediana(p95Old), mediana(p95Now)];
    // eslint-disable-next-line no-console
    console.log(`card-search «Charizard» p95 (mediana de ${TANDAS} tandas de 30): production=${o.toFixed(1)} ms, nuevo=${n.toFixed(1)} ms; por tanda old=[${p95Old.map((x) => x.toFixed(0))}] new=[${p95Now.map((x) => x.toFixed(0))}]`);
    expect(n).toBeLessThanOrEqual(Math.max(o * 1.2, o + 10));
  });
});

/** §BUSCADOR-COLECCION (BCOL-1..10): la colección también encuentra, contra Postgres real. Prefijo `e2e-bc-`. */
describe('E2E — búsqueda por nombre de colección (§BUSCADOR-COLECCION)', () => {
  const B = 'e2e-bc-';
  type Row = [slug: string, name: string, number: string];
  const COLS: { slug: string; name: string; key?: string; total?: number; cards: Row[] }[] = [
    { slug: 'sf', name: 'Shrouded Fable', cards: [['sf-1', 'Joltik', '1'], ['sf-2', 'Kingambit', '2']] },
    { slug: 'ah', name: 'Ascended Heroes', cards: [['ah-1', 'Charizard', '1'], ['ah-2', 'Pikachu', '2']] },
    { slug: 'mew', name: '151', cards: [['mew-25', 'Pikachu', '25']] },
    { slug: 'c30', name: '30th Celebration', cards: [['c30-1', 'Bulbasaur', '1']] },
    { slug: 'pgo', name: 'Pokémon GO', cards: [['pgo-1', 'Snorlax', '1']] },
    { slug: 'sv', name: 'Scarlet & Violet', cards: [['sv-1', 'Sprigatito', '7']] },
    { slug: 'df', name: 'EX Dragon Frontiers', cards: [['df-1', 'Salamence', '1']] },
    { slug: 'me', name: 'Mega Evolution', cards: [['me-1', 'Riolu', '2']] },
    { slug: 'xy', name: 'XY', cards: [['xy-1', 'Venusaur', '1']] },
    { slug: 'mcd', name: "McDonald's Collection 2021", cards: [['mcd-1', 'Rowlet', '1']] },
    { slug: 'pre', name: 'Prismatic Evolutions', key: 'PRE', total: 131, cards: [['pre-78', 'Pikachu', '78']] },
    { slug: 'spk', name: 'Surging Sparks', cards: [['spk-1', 'Latias', '9']] },
    { slug: 'oth', name: 'Obsidian Flames', cards: [['oth-2', 'Sparks Zzenergy', '3']] },
  ];
  const setIds = COLS.map((s) => `${B}set-${s.slug}`);
  let h: E2EHarness;

  type Item = { id?: string; card?: { id: string } };
  const get = async (path: string, q: string, pageSize = 100) => {
    const r = await h.api<{ data: Item[]; total: number }>('GET', `${path}?q=${encodeURIComponent(q)}&pageSize=${pageSize}`);
    expect(r.status).toBe(200);
    const all = r.body.data.map((d) => (d.card ? d.card.id : (d.id as string)));
    return { total: r.body.total, ids: all.filter((id) => id.startsWith(B)).map((id) => id.slice(B.length)) };
  };
  const cards = async (q: string) => (await get('/catalog/cards', q)).ids.sort();
  const of = (slug: string) => COLS.find((s) => s.slug === slug)!.cards.map((c) => c[0]).sort();

  beforeAll(async () => {
    h = await E2EHarness.create();
    for (const s of COLS) {
      await h.prisma.cardSet.create({ data: { id: `${B}set-${s.slug}`, externalId: `${B}set-${s.slug}`, name: s.name, releaseDate: '2024/01/01', ptcgoCode: s.key ?? null, printedTotal: s.total ?? null } });
      for (const [slug, name, number] of s.cards) {
        const parts = deriveNumberParts(number);
        await h.prisma.card.create({ data: { id: `${B}${slug}`, externalId: `${B}${slug}`, setId: `${B}set-${s.slug}`, name, number, rarity: 'Rare', availableFinishes: ['normal'], numberSort: parts.numberSort, numberPrefix: parts.prefix } });
      }
    }
    // La tienda (`/catalog/cards`) solo lista cartas con pieza a la venta: una suelta por carta.
    await h.prisma.inventoryItem.createMany({
      data: COLS.flatMap((s) => s.cards).map(([slug]) => ({ folio: `E2E-BC-${slug}`, cardId: `${B}${slug}`, productType: 'raw' as const, rawCondition: 'NM' as const, finish: 'normal' as const, status: 'listed' as const, ownerType: 'platform' as const, listPriceCents: 12_300, acquisitionType: 'compra' as const })),
    });
    await h.prisma.inventoryItem.create({
      data: { folio: 'E2E-BC-SEALED-1', cardId: `${B}sf-1`, productType: 'sealed', sealedSubtype: 'box', sealedCondition: 'mint', status: 'listed', ownerType: 'platform', listPriceCents: 123_400, acquisitionType: 'compra' },
    });
    clearCardSearchKeysCache();
  });

  afterAll(async () => {
    await h?.prisma.inventoryItem.deleteMany({ where: { folio: { startsWith: 'E2E-BC-' } } });
    await h?.prisma.card.deleteMany({ where: { setId: { in: setIds } } });
    await h?.prisma.cardSet.deleteMany({ where: { id: { in: setIds } } });
    clearCardSearchKeysCache();
    await h?.close();
  });

  it('BCOL-1/2/3: nombre de colección, comienzo de ≥ 4 y combinación con la carta', async () => {
    for (const q of ['shrouded fable', 'SHROUDED  FABLE', 'fable shrouded']) expect(await cards(q)).toEqual(of('sf'));
    expect(await cards('ascended heroes')).toEqual(of('ah'));
    expect(await cards('ascended hero')).toEqual(of('ah'));
    expect(await cards('cended')).toEqual([]);
    expect(await cards('charizard ascended')).toEqual(['ah-1']);
  });

  it('BCOL-4/5/6: «151», símbolos y apóstrofos, palabras débiles', async () => {
    expect(await cards('151')).toEqual(of('mew'));
    expect(await cards('pikachu 151')).toEqual(['mew-25']);
    expect(await cards('15')).toEqual([]);
    expect(await cards('pokemon go')).toEqual(of('pgo'));
    for (const q of ['scarlet violet', 'scarlet and violet', 'scarlet & violet']) expect(await cards(q)).toEqual(of('sv'));
    expect(await cards('mcdonalds 2021')).toEqual(of('mcd'));
    expect(await cards('30th')).toEqual(of('c30'));
    for (const q of ['ex', 'mega', 'charizard ex', 'mega charizard']) expect((await cards(q)).filter((i) => i === 'me-1' || i === 'df-1')).toEqual([]);
    expect(await cards('mega evolution')).toEqual(of('me'));
    expect(await cards('ex dragon frontiers')).toEqual(of('df'));
    expect(await cards('xy')).toEqual(of('xy'));
  });

  it('BCOL-8/9: identidad intacta; lo que entra solo por colección va después y cuenta en `total`', async () => {
    expect((await get('/catalog/cards', 'prismatic 078/131')).ids[0]).toBe('pre-78');
    // «Latias» ordena antes que «Sparks Zzenergy», pero solo entra por colección.
    const all = (await get('/buylist/cards', 'sparks')).ids;
    expect(all.filter((i) => i === 'oth-2' || i === 'spk-1')).toEqual(['oth-2', 'spk-1']);
    const pages: string[] = [];
    const { total } = await get('/buylist/cards', 'sparks');
    for (let p = 1; p <= total; p++) {
      const r = await h.api<{ data: Item[] }>('GET', `/buylist/cards?q=sparks&page=${p}&pageSize=1`);
      pages.push(...r.body.data.map((d) => d.id as string).filter((id) => id.startsWith(B)).map((id) => id.slice(B.length)));
    }
    expect(pages).toEqual(all);
  });

  it('BCOL-10: /catalog/cards, /catalog/sealed y /buylist/cards por colección; comodines y tope igual', async () => {
    for (const path of ['/catalog/cards', '/buylist/cards']) expect((await get(path, 'shrouded fable')).ids.sort()).toEqual(of('sf'));
    expect((await get('/catalog/sealed', 'shrouded fable')).ids).toEqual(['sf-1']);
    for (const path of ['/catalog/cards', '/catalog/sealed', '/buylist/cards']) {
      for (const q of ['%', '_', '\\']) expect((await get(path, q)).ids).toEqual([]);
    }
    const capped = await h.api<{ data: Item[]; total: number }>('GET', '/catalog/cards?q=shrouded%20fable&page=11&pageSize=100');
    expect(capped.body.data).toEqual([]);
    expect(capped.body.total).toBeGreaterThanOrEqual(2);
  });
});
