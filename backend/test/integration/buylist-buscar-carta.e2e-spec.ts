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
/** Una IP distinta de `other` POR CONSTRUCCIÓN (no por azar): sorteada, y si cae igual se desplaza el último byte. */
const ipOtherThan = (other: string) => {
  const c = ip();
  return c !== other ? c : c.replace(/\.(\d+)$/, (_, b) => `.${(Number(b) + 1) % 256}`);
};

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

  // ── BC-12: el precio de la fila sale de POST /buylist/quote/batch (sin endpoint ni campo nuevo) ──────────────────────────
  describe('BC-12 / BCA-4: precio de la fila = el del binder (misma carta, acabado, NM) por /quote/batch', () => {
    const SPECIES = `Quendrax${RUN.replace(/[0-9]/g, 'w')}`;
    const FINISH_ORDER = ['normal', 'reverse_holo', 'holofoil', 'first_edition_holofoil', 'first_edition'];
    let set2: string;
    const multi: string[] = []; // ≥3 cartas con varios acabados de precio distinto
    const single: string[] = []; // ≥2 de un solo acabado
    let pending: string; // 1 sin precio ⇒ precio_pendiente
    const batchOf = (items: unknown[], headers: Record<string, string> = { 'x-forwarded-for': ip() }) =>
      h.api<any>('POST', '/buylist/quote/batch', { json: { items }, headers });

    beforeAll(async () => {
      const s = await h.prisma.cardSet.create({ data: { externalId: `bc-${RUN}-s2`, name: `Set BC12 ${RUN}`, series: 'BC', ptcgoCode: 'QQX', printedTotal: 20, releaseDate: '2026/01/02' } as never });
      set2 = s.id;
      const mk = async (n: string, finishes: string[], prices: Record<string, number>) => {
        const c = await h.prisma.card.create({ data: { externalId: `bc-${RUN}-s2-${n}`, setId: set2, name: `${SPECIES} ${n}`, number: n, rarity: 'Common', rarityCanonical: 'Common', availableFinishes: finishes as never } });
        for (const [finish, cents] of Object.entries(prices)) {
          await h.prisma.priceReference.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: finish as never, source: 'manual', priceMxnCents: cents, capturedDate: today(), isManualOverride: true, refKind: 'market' } });
        }
        return c.id;
      };
      multi.push(await mk('1', ['normal', 'reverse_holo', 'holofoil'], { normal: 1237, reverse_holo: 2951, holofoil: 8420 }));
      multi.push(await mk('2', ['normal', 'reverse_holo'], { normal: 3333, reverse_holo: 1999 })); // el menor NO es el primero
      multi.push(await mk('3', ['normal', 'reverse_holo', 'holofoil'], { normal: 5100, reverse_holo: 5100, holofoil: 9999 }));
      multi.push(await mk('4', ['normal', 'reverse_holo'], { normal: 777, reverse_holo: 1555 }));
      single.push(await mk('5', ['normal'], { normal: 4321 }));
      single.push(await mk('6', ['holofoil'], { holofoil: 15075 }));
      single.push(await mk('7', ['normal'], { normal: 1103 }));
      pending = await mk('8', ['normal'], {});
      clearCardSearchKeysCache();
    });
    afterAll(async () => {
      await h?.prisma.priceReference.deleteMany({ where: { card: { setId: set2 } } });
      await h?.prisma.card.deleteMany({ where: { setId: set2 } });
      await h?.prisma.cardSet.deleteMany({ where: { id: set2 } });
    });

    /** Lo que hace la pantalla: GET /buylist/cards?q=…&pageSize=8 y un ítem NM por cada acabado de displayFinishes. */
    const searchItems = async () => {
      const found = await qq(SPECIES);
      expect(found.body.data).toHaveLength(8);
      const items = (found.body.data as any[]).flatMap((c) => (c.displayFinishes as string[]).map((finish) => ({ cardId: c.id, productType: 'raw', rawCondition: 'NM', finish })));
      return { found, items };
    };
    /** Lo que hace `fetchQuoterBinder` (MasterSetBinder.tsx:170): páginas de GET /buylist/cards?setId (50), ítems NM por availableFinishes en FINISH_ORDER, lotes ≤50. */
    const binderQuotes = async () => {
      const cards: any[] = [];
      for (let page = 1; ; page++) {
        const r = await get(`setId=${set2}&page=${page}&pageSize=50`);
        cards.push(...r.body.data);
        if (cards.length >= r.body.total || r.body.data.length === 0) break;
      }
      const items: any[] = [];
      const keys: string[] = [];
      for (const c of cards) for (const f of FINISH_ORDER.filter((x) => c.availableFinishes.includes(x))) { items.push({ cardId: c.id, productType: 'raw', rawCondition: 'NM', finish: f }); keys.push(`${c.id}:${f}`); }
      const byKey = new Map<string, any>();
      for (let i = 0; i < items.length; i += 50) {
        const res = await batchOf(items.slice(i, i + 50));
        expect(res.status).toBe(200);
        res.body.results.forEach((r: any) => byKey.set(keys[i + r.index], r));
      }
      return byKey;
    };

    it('8 cartas (3+ multiacabado de precio distinto, 2+ de un acabado, 1 pendiente): status y quotedPriceCents del batch de la búsqueda = los del binder = los de /quote', async () => {
      const { items, found } = await searchItems();
      expect(items.length).toBeLessThanOrEqual(48);
      expect(items).toHaveLength(14);
      const batch = await batchOf(items);
      expect(batch.status).toBe(200);
      expect(batch.body.results).toHaveLength(items.length);
      const binder = await binderQuotes();
      let same = 0;
      let cotizadas = 0;
      for (const [i, it] of items.entries()) {
        const r = batch.body.results[i];
        expect(r.index).toBe(i);
        expect(r.cardId).toBe(it.cardId);
        expect(r.ok).toBe(true);
        const b = binder.get(`${it.cardId}:${it.finish}`);
        const s = await h.api<any>('POST', '/buylist/quote', { json: it, headers: { 'x-forwarded-for': ip() } });
        if (r.quote.status === 'cotizada') {
          cotizadas++;
          expect(Number.isInteger(r.quote.quotedPriceCents) && r.quote.quotedPriceCents > 0).toBe(true);
        } else {
          expect(r.quote).toEqual({ status: 'precio_pendiente', quotedPriceCents: null, currency: 'MXN' });
        }
        if (r.quote.status === b.quote.status && r.quote.quotedPriceCents === b.quote.quotedPriceCents && r.quote.status === s.body.quote.status && r.quote.quotedPriceCents === s.body.quote.quotedPriceCents) same++;
      }
      expect(same).toBe(items.length);
      expect(cotizadas).toBe(13); // 14 ítems − 1 carta pendiente
      // La carta pendiente sí salió en la búsqueda y su única variante es precio_pendiente (BC-7 / BC-12 «Sin precio por ahora»).
      expect(found.body.data.map((c: any) => c.id)).toContain(pending);
      expect(batch.body.results[items.findIndex((x) => x.cardId === pending)].quote.status).toBe('precio_pendiente');
      // El importe de la fila (BC-12) = el menor cotizado por carta (multi) o el único (single): se calcula SOLO con la respuesta del batch.
      const rowPrice = (id: string) => {
        const c = items.map((x, i) => ({ x, r: batch.body.results[i] })).filter((p) => p.x.cardId === id && p.r.quote.status === 'cotizada' && p.r.quote.quotedPriceCents > 0).map((p) => p.r.quote.quotedPriceCents as number);
        return c.length ? Math.min(...c) : null;
      };
      const priceSets = multi.map((id) => new Set(items.map((x, i) => (x.cardId === id ? batch.body.results[i].quote.quotedPriceCents : null)).filter((v) => v != null)).size);
      expect(priceSets.filter((n) => n > 1).length).toBeGreaterThanOrEqual(3);
      for (const id of single) expect(items.filter((x) => x.cardId === id)).toHaveLength(1);
      expect(rowPrice(pending)).toBeNull();
      for (const id of [...multi, ...single]) expect(rowPrice(id)).toBeGreaterThan(0);
      // Importes fijados (el 100 % de la oferta depende de la curva del dueño: si ésta cambia, cambian a la vez batch, binder y /quote, que es lo que se compara arriba).
      expect(rowPrice(multi[1])).toBeLessThan(batch.body.results[items.findIndex((x) => x.cardId === multi[1] && x.finish === 'normal')].quote.quotedPriceCents);
    });

    it('la respuesta PÚBLICA del batch no trae costo, margen ni existencias: solo las claves del contrato', async () => {
      const { items } = await searchItems();
      const batch = await batchOf(items);
      expect(Object.keys(batch.body)).toEqual(['results']);
      const ok = batch.body.results.filter((r: any) => r.ok);
      const okKeys = new Set<string>();
      for (const r of ok) Object.keys(r).forEach((k) => okKeys.add(k));
      // Claves que pueden aparecer en un resultado ok (medidas): ver STATUS. Prohibido cualquier clave de costo/margen/existencias.
      const banned = /cost|margin|stock|inventory|owner|profit|supplier|markup|onHand|qty|quantity|sku|email/i;
      expect([...okKeys].filter((k) => banned.test(k))).toEqual([]);
      expect(Object.keys(ok[0].quote).sort()).toEqual(['currency', 'quotedPriceCents', 'status']);
      expect(JSON.stringify(batch.body)).not.toMatch(/\bcost|margin|stock|inventory|onHand|profit/i);
      // Claves MEDIDAS de un resultado ok (candado: si el servidor añade una, esta prueba obliga a revisarla). La pantalla (BC-12) SOLO lee `quote.status` y `quote.quotedPriceCents`.
      expect([...okKeys].sort()).toEqual(['atCap', 'breakdown', 'cardId', 'creditPriceCents', 'finish', 'index', 'language', 'offers', 'ok', 'patternOptions', 'paymentNotice', 'priceBasis', 'quote', 'rarity', 'referencePrice', 'spanishEligible', 'stampOptions', 'versions']);
    });

    it('GET /buylist/cards sigue con las mismas 17 claves y NINGUNA lleva importe (price/cents/cost)', async () => {
      const r = await qq(SPECIES);
      expect(r.body.data).toHaveLength(8);
      for (const c of r.body.data) {
        expect(Object.keys(c).sort()).toEqual([...KEYS].sort());
        expect(Object.keys(c)).toHaveLength(17);
        expect(Object.keys(c).filter((k) => /price|cents|cost|margin|stock/i.test(k))).toEqual([]);
      }
      expect(Object.keys(r.body).sort()).toEqual(['data', 'page', 'pageSize', 'total']);
    });

    it('medido: tope BUYLIST_QUOTE_BATCH_MAX = 50 (50 pasa, 51 ⇒ 400 VALIDATION_ERROR) y costo de un batch de 48 ítems', async () => {
      const { BUYLIST_QUOTE_BATCH_MAX } = await import('../../src/modules/buylist/dto/buylist.dto');
      expect(BUYLIST_QUOTE_BATCH_MAX).toBe(50);
      const { items } = await searchItems();
      const mk = (n: number) => Array.from({ length: n }, (_, i) => items[i % items.length]);
      const ok50 = await batchOf(mk(50));
      expect(ok50.status).toBe(200);
      const r51 = await batchOf(mk(51));
      expect(r51.status).toBe(400);
      expect(r51.body.error.code).toBe('VALIDATION_ERROR');
      const ms: number[] = [];
      for (let k = 0; k < 10; k++) {
        const t0 = process.hrtime.bigint();
        const r = await batchOf(mk(48));
        ms.push(Number(process.hrtime.bigint() - t0) / 1e6);
        expect(r.status).toBe(200);
        expect(r.body.results).toHaveLength(48);
      }
      // eslint-disable-next-line no-console
      console.log(`BC12-MEDIDO batch48 ms (10 corridas): ${ms.map((m) => m.toFixed(0)).join(',')} · r51=${r51.status} ${JSON.stringify(r51.body.error).slice(0, 160)}`);
      expect(Math.max(...ms)).toBeLessThan(5000);
    });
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
      const ip1 = ip();
      const ip2 = ipOtherThan(ip1);
      expect(ip2).not.toBe(ip1);
      const headers = { 'x-forwarded-for': ip1 };
      const path = `/buylist/cards?q=${encodeURIComponent(NAME)}&pageSize=8&page=1`;
      const statuses: number[] = [];
      for (let i = 0; i < 60; i++) statuses.push((await h2.api('GET', path, { headers })).status);
      expect(statuses).toEqual(Array(60).fill(200));
      const limited = await h2.api<any>('GET', path, { headers });
      expect(limited.status).toBe(429);
      expect(limited.body.error.code).toBe('RATE_LIMITED');
      const ra = Number(limited.headers['retry-after']);
      expect(Number.isInteger(ra) && ra > 0).toBe(true);
      // Si esta aserción falla, el mensaje enseña las dos IP y las cabeceras del freno (diagnóstico de un fallo futuro).
      const other = await h2.api('GET', path, { headers: { 'x-forwarded-for': ip2 } });
      const brake = Object.fromEntries(Object.entries(other.headers).filter(([k]) => /retry-after|ratelimit/i.test(k)));
      if (other.status !== 200) throw new Error(`la otra IP no debía frenarse: status=${other.status} ip1=${ip1} ip2=${ip2} cabeceras=${JSON.stringify(brake)}`);
      expect(other.status).toBe(200);
    });
  });
});
