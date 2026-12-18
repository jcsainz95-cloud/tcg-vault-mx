/**
 * buylist-buscar-carta.e2e-spec.ts — §BUYLIST-BUSCAR-CARTA (docs/API_CONTRACT_BUYLIST_BUSCAR_CARTA.md, BC-1..11 / BCA-1..7), lado servidor.
 * El primer buscador de la página de venta reutiliza `GET /buylist/cards?q=` (sin endpoint nuevo). Aquí se demuestra, contra Postgres REAL
 * y HTTP real: forma del DTO, set presente en /buylist/sets, acotamiento de `q`, tope de profundidad, 429 a la 61.ª, y que la búsqueda
 * NO lleva ningún importe (el precio de Compra sale solo de `POST /buylist/quote[/batch]`, misma función) — BCA-4, en centavos enteros.
 * Especies INVENTADAS («Zorvakel») para que ninguna otra suite mueva el resultado.
 */
import { randomBytes } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { clearCardSearchKeysCache } from '../../src/common/card-search';

const RUN = randomBytes(3).toString('hex');
const NAME = `Zorvakel${RUN.replace(/[0-9]/g, 'x')}`;
const BULK = `Kvorbulk${RUN.replace(/[0-9]/g, 'y')}`;
const today = () => new Date(new Date().toISOString().slice(0, 10));
const ip = () => `10.77.${randomBytes(1)[0]}.${randomBytes(1)[0]}`;

describe('E2E — §BUYLIST-BUSCAR-CARTA: GET /buylist/cards?q= como buscador de cartas del primer buscador', () => {
  let h: E2EHarness;
  let setId: string;
  const cardIds: string[] = [];
  let unpricedId: string;
  const get = (qs: string, headers: Record<string, string> = { 'x-forwarded-for': ip() }) => h.api<any>('GET', `/buylist/cards?${qs}`, { headers });
  const qq = (q: string, extra = 'pageSize=8&page=1') => get(`q=${encodeURIComponent(q)}&${extra}`);

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    const set = await h.prisma.cardSet.create({
      data: { externalId: `bc-${RUN}`, name: `Set Buscar Carta ${RUN}`, series: 'BC', ptcgoCode: `B${RUN.slice(0, 2).toUpperCase()}`.replace(/[^A-Z]/g, 'Q'), printedTotal: 30, releaseDate: '2026/01/01' } as never,
    });
    setId = set.id;
    for (let n = 1; n <= 12; n++) {
      const c = await h.prisma.card.create({
        data: { externalId: `bc-${RUN}-${n}`, setId, name: `${NAME} ${n}`, number: String(n), rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal', 'reverse_holo'], imageSmallUrl: `https://img.example/${n}.png` },
      });
      cardIds.push(c.id);
      for (const [finish, cents] of [['normal', 1000 + n * 137], ['reverse_holo', 2500 + n * 211]] as const) {
        await h.prisma.priceReference.create({
          data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish, source: 'manual', priceMxnCents: cents, capturedDate: today(), isManualOverride: true, refKind: 'market' },
        });
      }
    }
    const u = await h.prisma.card.create({ data: { externalId: `bc-${RUN}-u`, setId, name: `${NAME} SinPrecio`, number: '99', rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal'] } });
    unpricedId = u.id;
    // 1 010 cartas de una especie aparte: el tope de profundidad (1 000) solo se ve con más de 1 000 filas.
    await h.prisma.card.createMany({
      data: Array.from({ length: 1010 }, (_, i) => ({ externalId: `bc-${RUN}-b${i}`, setId, name: `${BULK} ${i}`, number: `b${i}`, rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal'] })),
    });
    clearCardSearchKeysCache();
  });

  afterAll(async () => {
    await h?.prisma.priceReference.deleteMany({ where: { card: { externalId: { startsWith: `bc-${RUN}` } } } });
    await h?.prisma.card.deleteMany({ where: { externalId: { startsWith: `bc-${RUN}` } } });
    await h?.prisma.cardSet.deleteMany({ where: { externalId: `bc-${RUN}` } });
    await h?.close();
  });

  const KEYS = ['id', 'externalId', 'name', 'number', 'numberSort', 'numberPrefix', 'rarity', 'supertype', 'subtypes', 'setId', 'setName', 'setPtcgoCode', 'setPrintedTotal', 'imageSmallUrl', 'imageLargeUrl', 'availableFinishes', 'displayFinishes'];

  it('BC-4/BC-5: una carta por nombre + número trae lo que el panel pinta y navega; forma exacta; ningún importe ni dato interno', async () => {
    const r = await qq(`${NAME} 3`);
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(1);
    expect(Object.keys(r.body).sort()).toEqual(['data', 'page', 'pageSize', 'total']);
    const c = r.body.data[0];
    expect(Object.keys(c).sort()).toEqual([...KEYS].sort());
    expect(c).toMatchObject({ id: cardIds[2], name: `${NAME} 3`, number: '3', setId, setName: `Set Buscar Carta ${RUN}`, imageSmallUrl: 'https://img.example/3.png', availableFinishes: ['normal', 'reverse_holo'], displayFinishes: ['normal', 'reverse_holo'] });
    expect(c.setPtcgoCode).toMatch(/^[A-Z]{3}$/);
    expect(JSON.stringify(r.body)).not.toMatch(/cents|price|cost|stock|inventory/i);
  });

  it('BC-6: el set de cada resultado está en GET /buylist/sets (el servidor no puede devolver una carta de un set ausente)', async () => {
    const r = await qq(NAME, 'pageSize=100&page=1');
    expect(r.body.total).toBe(13);
    const sets = await h.api<any>('GET', '/buylist/sets', { headers: { 'x-forwarded-for': ip() } });
    const ids = new Set((sets.body.data as { id: string }[]).map((s) => s.id));
    for (const c of r.body.data) expect(ids.has(c.setId)).toBe(true);
  });

  it('BC-7 (medido): el servidor NO filtra por cotizable; displayFinishes nunca es vacío, así que no distingue «sin precio» — el filtro útil es la cotización', async () => {
    const r = await qq(`${NAME} SinPrecio`);
    expect(r.body.data.map((c: any) => c.id)).toEqual([unpricedId]);
    expect(r.body.data[0].displayFinishes.length).toBeGreaterThan(0);
    const q = await h.api<any>('POST', '/buylist/quote', { json: { cardId: unpricedId, productType: 'raw', rawCondition: 'NM', finish: 'normal' }, headers: { 'x-forwarded-for': ip() } });
    expect(q.body.quote).toEqual({ status: 'precio_pendiente', quotedPriceCents: null, currency: 'MXN' });
  });

  it('BC-3: pageSize=8 acota a 8 filas y total dice cuántas hay (total > 8 ⇒ «hay más»); pageSize se topa en 100', async () => {
    const r = await qq(NAME);
    expect(r.body.data).toHaveLength(8);
    expect(r.body.total).toBe(13);
    expect(r.body.total > r.body.data.length).toBe(true);
    const big = await get(`q=${encodeURIComponent(NAME)}&pageSize=100000`);
    expect(big.body.pageSize).toBe(100);
  });

  it('BCA-6: q hostil o degenerada ⇒ 200 acotado, nunca 500; los comodines son texto, no coinciden con todo', async () => {
    const wild = ['%', '_', '%%%', '\\', "'", '"', "'; DROP TABLE \"Card\"; --", '<script>alert(1)</script>', 'Zorvakel%', '日本語', 'Pokémon', '  ', 'ab', 'a', '%_%'];
    for (const q of wild) {
      const r = await qq(q);
      expect([q, r.status]).toEqual([q, 200]);
      expect(r.body.data.length).toBeLessThanOrEqual(8);
    }
    for (const q of ['%', '_', '%%%', '\\', '%_%']) expect([q, (await qq(q)).body.total]).toEqual([q, 0]);
    const long = await qq(`${NAME} ${'x'.repeat(200)}`);
    expect(long.status).toBe(200);
    const tooMany = await qq('a b c d e f g h i j k l m n o p');
    expect(tooMany.status).toBe(200);
    expect(await h.prisma.card.count({ where: { setId } })).toBe(1023); // nada se borró
  });

  it('BCA-6: con q y sin setId, page × pageSize > 1000 no pasa de 1000 filas (data vacía; total sigue)', async () => {
    const q = encodeURIComponent(BULK);
    const last = await get(`q=${q}&page=125&pageSize=8`); // skip 992 + 8 = 1000 ⇒ aún se sirve
    expect(last.body.total).toBe(1010);
    expect(last.body.data).toHaveLength(8);
    const over = await get(`q=${q}&page=126&pageSize=8`); // 1000 + 8 > 1000 ⇒ solo se cuenta
    expect(over.status).toBe(200);
    expect(over.body.data).toEqual([]);
    expect(over.body.total).toBe(1010);
  });

  it('BCA-6 / BC-S1: un carácter NUL en q, setId o rarity NO da 500 (Postgres lo rechaza): responde 200 con la búsqueda sin el NUL; /buylist/sets sigue 200', async () => {
    const clean = await qq('char'); // referencia: lo que devuelve «char» sin NUL
    expect(clean.status).toBe(200);
    for (const qs of ['q=char%00zard', 'q=%00', `q=${encodeURIComponent(NAME)}%00`, `setId=${setId}%00`, 'setId=%00', 'rarity=Com%00mon', 'rarity=%00']) {
      const r = await get(`${qs}&pageSize=8&page=1`);
      expect({ qs, status: r.status }).toEqual({ qs, status: 200 });
      expect(Array.isArray(r.body.data)).toBe(true);
    }
    // El NUL se limpia (no cambia el sentido de la búsqueda): «Zorvakel…\0» encuentra lo mismo que sin NUL.
    const withNul = await get(`q=${encodeURIComponent(NAME)}%00&pageSize=8&page=1`);
    const without = await qq(NAME);
    expect(withNul.body.total).toBe(without.body.total);
    expect(withNul.body.total).toBeGreaterThan(0);
    expect((await h.api<any>('GET', '/buylist/sets', { headers: { 'x-forwarded-for': ip() } })).status).toBe(200);
  });

  it('BCA-4: la búsqueda no lleva importes; el precio de Compra de 10 cartas × 2 acabados es el MISMO por /quote y /quote/batch (centavos enteros)', async () => {
    const found = await qq(NAME, 'pageSize=100&page=1');
    const sample = (found.body.data as any[]).filter((c) => c.id !== unpricedId).slice(0, 10);
    expect(sample).toHaveLength(10);
    const ipA = ip();
    const items = sample.flatMap((c) => (c.displayFinishes as string[]).map((finish) => ({ cardId: c.id, productType: 'raw', rawCondition: 'NM', finish })));
    expect(items).toHaveLength(20);
    const batch = await h.api<any>('POST', '/buylist/quote/batch', { json: { items }, headers: { 'x-forwarded-for': ipA } });
    expect(batch.status).toBe(200);
    let same = 0;
    for (const [i, it] of items.entries()) {
      const single = await h.api<any>('POST', '/buylist/quote', { json: it, headers: { 'x-forwarded-for': ip() } });
      const cents = single.body.quote.quotedPriceCents;
      expect(Number.isInteger(cents) && cents > 0).toBe(true);
      if (batch.body.results[i].ok && batch.body.results[i].quote.quotedPriceCents === cents) same++;
    }
    expect(same).toBe(20);
  });

  describe('BCA-6: límite de peticiones (throttle real)', () => {
    let h2: E2EHarness;
    let prev: string | undefined;
    beforeAll(async () => {
      prev = process.env.E2E_ENABLE_THROTTLER;
      process.env.E2E_ENABLE_THROTTLER = 'true';
      h2 = await E2EHarness.create();
    });
    afterAll(async () => {
      await h2?.close();
      if (prev === undefined) delete process.env.E2E_ENABLE_THROTTLER;
      else process.env.E2E_ENABLE_THROTTLER = prev;
    });

    it('60 peticiones/min por IP pasan; la 61.ª da 429 RATE_LIMITED con Retry-After; otra IP no se afecta', async () => {
      const headers = { 'x-forwarded-for': ip() };
      const path = `/buylist/cards?q=${encodeURIComponent(NAME)}&pageSize=8&page=1`;
      const statuses: number[] = [];
      for (let i = 0; i < 60; i++) statuses.push((await h2.api('GET', path, { headers })).status);
      expect(statuses).toEqual(Array(60).fill(200));
      const limited = await h2.api<any>('GET', path, { headers });
      expect(limited.status).toBe(429);
      expect(limited.body.error.code).toBe('RATE_LIMITED');
      const ra = Number(limited.headers['retry-after']);
      expect(Number.isInteger(ra) && ra > 0).toBe(true);
      expect((await h2.api('GET', path, { headers: { 'x-forwarded-for': ip() } })).status).toBe(200);
    });
  });
});
