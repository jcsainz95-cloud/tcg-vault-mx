/**
 * buylist-agregar-desde-fila.e2e-spec.ts — §BUYLIST-AGREGAR-DESDE-FILA (docs/API_CONTRACT_BUYLIST_AGREGAR_DESDE_FILA.md, AF-1..10 / AFA-1, AFA-7), lado servidor.
 * SOLO pruebas: ningún endpoint, campo ni migración nuevos. Postgres REAL y HTTP real. Demuestra:
 *  (1) el batch de la búsqueda (≤ 8 cartas) devuelve por (carta, acabado, NM, idioma) lo MISMO que el batch del binder y que /quote:
 *      `quote`, `offers`, `versions`, `stampOptions`, `patternOptions`, `spanishEligible`, `breakdown` (centavos enteros);
 *  (2) `patternOptions` viaja SIEMPRE (arreglo; `[]` sin patrones) con la forma {productId, code, label};
 *  (3) LO QUE PROTEGE EL DINERO: `POST /buylist/requests` recotiza en servidor y NO tiene dónde escribir un importe del cliente;
 *      una línea armada desde la fila con importe inflado guarda el precio del servidor; un acabado sin cotización queda `precio_pendiente` (null, nunca el del cliente).
 * Especies INVENTADAS («Quorvex») para que ninguna otra suite mueva el resultado.
 */
import { randomBytes } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { MAIL_PORT, MailPort, MailMessage } from '../../src/modules/mail/mail.port';

const CLABE = '012345678901234567';
const RUN = randomBytes(3).toString('hex');
const SPECIES = `Quorvex${RUN.replace(/[0-9]/g, 'v')}`;
const FINISH_ORDER = ['normal', 'reverse_holo', 'holofoil', 'first_edition_holofoil', 'first_edition'];
const DIALS = [
  'buylist_spanish_enabled', 'buylist_spanish_penalty_pct', 'buylist_league_enabled', 'buylist_cap_per_month_cents', 'buylist_cap_per_request_cents',
  'buylist_minimum_request_cents', 'buylist_minimum_offer_net_cents', 'buylist_shipping_fee_cents', 'buylist_operator_offer_cap_cents', 'ine_threshold_cents', 'buylist_max_open_requests',
] as const;
const today = () => new Date(new Date().toISOString().slice(0, 10));
const ip = () => `10.88.${randomBytes(1)[0]}.${randomBytes(1)[0]}`;

describe('E2E — §BUYLIST-AGREGAR-DESDE-FILA: el batch de la fila = el del binder, y el alta recotiza en servidor', () => {
  let h: E2EHarness;
  let customer: string;
  let userId: string;
  let addressId: string;
  let setId: string;
  let spy: jest.SpyInstance;
  const prev: Record<string, unknown> = {};
  const cardIds: string[] = [];
  const multi: string[] = [];
  const single: string[] = [];
  let pending: string; // sin precio en ningún acabado
  let halfPriced: string; // availableFinishes normal+reverse_holo, solo `normal` cotizado ⇒ reverse_holo no cotizado
  let withPattern: string;
  let pokeProductId: number;
  let pid = 840_000_000 + Math.floor(Math.random() * 50_000_000);
  const setDial = (key: string, value: unknown) => h.prisma.configSetting.upsert({ where: { key }, update: { valueJson: value as never }, create: { key, valueJson: value as never } });
  const batchOf = (items: unknown[]) => h.api<any>('POST', '/buylist/quote/batch', { json: { items }, headers: { 'x-forwarded-for': ip() } });
  const quoteOne = (json: Record<string, unknown>) => h.api<any>('POST', '/buylist/quote', { json, headers: { 'x-forwarded-for': ip() } });
  const createReq = (items: Record<string, unknown>[]) => h.api<any>('POST', '/buylist/requests', { token: customer, json: { items, clabe: CLABE, addressId } });
  const cleanRequests = () => h.prisma.sellRequest.deleteMany({ where: { items: { some: { cardId: { in: cardIds } } } } });

  async function mk(n: string, finishes: string[], prices: Record<string, number>) {
    const c = await h.prisma.card.create({ data: { externalId: `af-${RUN}-${n}`, setId, name: `${SPECIES} ${n}`, number: n, rarity: 'Common', rarityCanonical: 'Common', availableFinishes: finishes as never } });
    cardIds.push(c.id);
    for (const [finish, cents] of Object.entries(prices)) {
      await h.prisma.priceReference.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: finish as never, source: 'manual', priceMxnCents: cents, capturedDate: today(), isManualOverride: true, refKind: 'market' } });
    }
    return c.id;
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    customer = await h.login(E2E_USERS.customer2.email, E2E_USERS.customer2.password);
    const u = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer2.email } });
    userId = u.id;
    addressId = (await h.prisma.address.findFirstOrThrow({ where: { userId } })).id;
    for (const k of DIALS) prev[k] = (await h.prisma.configSetting.findUnique({ where: { key: k } }))?.valueJson;
    await setDial('buylist_spanish_enabled', true);
    await setDial('buylist_spanish_penalty_pct', 15);
    await setDial('buylist_league_enabled', false);
    for (const k of ['buylist_cap_per_month_cents', 'buylist_cap_per_request_cents', 'buylist_operator_offer_cap_cents', 'ine_threshold_cents']) await setDial(k, 1_000_000_000);
    for (const k of ['buylist_minimum_request_cents', 'buylist_minimum_offer_net_cents', 'buylist_shipping_fee_cents']) await setDial(k, 0);
    await setDial('buylist_max_open_requests', 100);
    await h.prisma.kycProfile.upsert({
      where: { userId },
      update: { capPerMonthCentsOverride: 1_000_000_000, ineFrontKey: 'kyc/af-front', ineBackKey: 'kyc/af-back' },
      create: { userId, capPerMonthCentsOverride: 1_000_000_000, ineFrontKey: 'kyc/af-front', ineBackKey: 'kyc/af-back' },
    });
    setId = (await h.prisma.cardSet.create({ data: { externalId: `af-${RUN}`, name: `Set AF ${RUN}`, series: 'AF', ptcgoCode: 'QAF', printedTotal: 20, releaseDate: '2026/01/03' } as never })).id;
    multi.push(await mk('1', ['normal', 'reverse_holo', 'holofoil'], { normal: 1237, reverse_holo: 2951, holofoil: 8420 }));
    multi.push(await mk('2', ['normal', 'reverse_holo'], { normal: 3333, reverse_holo: 1999 }));
    multi.push(await mk('3', ['normal', 'reverse_holo', 'holofoil'], { normal: 5100, reverse_holo: 5100, holofoil: 9999 }));
    single.push(await mk('4', ['normal'], { normal: 4321 }));
    single.push(await mk('5', ['holofoil'], { holofoil: 15075 }));
    pending = await mk('6', ['normal'], {});
    halfPriced = await mk('7', ['normal', 'reverse_holo'], { normal: 2500 });
    // Carta con patrón (Poke Ball) sobre la reverse base: lo único que hace `patternOptions` no vacío.
    withPattern = await mk('8', ['normal', 'reverse_holo'], {});
    const base = await h.prisma.cardProduct.create({ data: { cardId: withPattern, tcgplayerProductId: (pid += 1), kind: 'set_base', name: `${SPECIES} 8`, finishes: ['reverse_holo'] } });
    await h.prisma.priceReference.create({ data: { cardId: withPattern, productType: 'raw', gradeKey: 'raw:NM', finish: 'reverse_holo', cardProductId: base.id, source: 'manual', isManualOverride: true, priceMxnCents: 4000, capturedDate: today(), refKind: 'market' } });
    const poke = await h.prisma.cardProduct.create({ data: { cardId: withPattern, tcgplayerProductId: (pid += 1), kind: 'variant', name: `${SPECIES} 8 (Poke Ball Pattern)`, finishes: ['holofoil'], pattern: 'poke_ball', patternLabel: 'Poke Ball Pattern' } });
    pokeProductId = poke.tcgplayerProductId;
    await h.prisma.priceReference.create({ data: { cardId: withPattern, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', cardProductId: poke.id, source: 'tcgcsv_singles', priceMxnCents: 9000, priceUsdCents: null, capturedDate: today() } });
    spy = jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (_m: MailMessage) => ({ id: 'af' }) as never);
  });

  afterAll(async () => {
    spy?.mockRestore();
    if (h) {
      await cleanRequests();
      await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.cardProduct.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
      await h.prisma.cardSet.deleteMany({ where: { id: setId } });
      for (const k of DIALS) {
        if (prev[k] === undefined) await h.prisma.configSetting.deleteMany({ where: { key: k } });
        else await setDial(k, prev[k]);
      }
      await h.close();
    }
  });

  /** Lo que arma la FILA: GET /buylist/cards?q=…&pageSize=8 y un ítem NM por cada `displayFinishes` (más el ES si el servidor lo ofrece). */
  const rowItems = async (language?: 'es') => {
    const found = await h.api<any>('GET', `/buylist/cards?q=${encodeURIComponent(SPECIES)}&pageSize=8&page=1`, { headers: { 'x-forwarded-for': ip() } });
    expect(found.body.data).toHaveLength(8);
    return (found.body.data as any[]).flatMap((c) => (c.displayFinishes as string[]).map((finish) => ({ cardId: c.id, productType: 'raw', rawCondition: 'NM', finish, ...(language ? { language } : {}) })));
  };
  /** Lo que arma el BINDER (`fetchQuoterBinder`): páginas por setId, ítems NM por `availableFinishes` en FINISH_ORDER. */
  const binderItems = async (language?: 'es') => {
    const cards: any[] = [];
    for (let page = 1; ; page++) {
      const r = await h.api<any>('GET', `/buylist/cards?setId=${setId}&page=${page}&pageSize=50`, { headers: { 'x-forwarded-for': ip() } });
      cards.push(...r.body.data);
      if (cards.length >= r.body.total || r.body.data.length === 0) break;
    }
    return cards.flatMap((c) => FINISH_ORDER.filter((f) => c.availableFinishes.includes(f)).map((finish) => ({ cardId: c.id, productType: 'raw', rawCondition: 'NM', finish, ...(language ? { language } : {}) })));
  };
  const key = (x: { cardId: string; finish: string; language?: string }) => `${x.cardId}:${x.finish}:${x.language ?? 'en'}`;
  const byKey = (items: any[], res: any) => new Map<string, any>(items.map((it, i) => [key(it), res.body.results[i]]));
  const CONTENT = ['quote', 'offers', 'versions', 'stampOptions', 'patternOptions', 'spanishEligible', 'breakdown', 'language', 'finish', 'priceBasis', 'referencePrice'];
  const pick = (r: any) => Object.fromEntries(CONTENT.map((k) => [k, r[k]]));

  it('AF-1/AF-4/AFA-1: batch de la fila (8 cartas, EN y ES) == batch del binder == /quote en quote, offers, versions, stampOptions, patternOptions, spanishEligible, breakdown (k/N)', async () => {
    for (const language of [undefined, 'es'] as const) {
      const rows = await rowItems(language);
      const binder = await binderItems(language);
      const rb = await batchOf(rows);
      const bb = await batchOf(binder);
      expect([rb.status, bb.status]).toEqual([200, 200]);
      const rowMap = byKey(rows, rb);
      const binderMap = byKey(binder, bb);
      let same = 0;
      let cotizadas = 0;
      for (const it of rows) {
        const r = rowMap.get(key(it));
        const b = binderMap.get(key(it));
        const s = await quoteOne(it);
        expect(r.ok).toBe(true);
        if (r.quote.status === 'cotizada') {
          cotizadas++;
          expect(Number.isInteger(r.quote.quotedPriceCents) && r.quote.quotedPriceCents > 0).toBe(true);
        } else expect(r.quote).toEqual({ status: 'precio_pendiente', quotedPriceCents: null, currency: 'MXN' });
        if (JSON.stringify(pick(r)) === JSON.stringify(pick(b)) && JSON.stringify(pick(r)) === JSON.stringify(pick(s.body))) same++;
      }
      // 8 cartas: m1(3) m2(2) m3(3) s4(1) s5(1) pending(1) half(2) pat(2) = 15 ítems; pendientes: pending·normal, half·reverse_holo, pat·normal ⇒ 12 cotizadas.
      expect(rows).toHaveLength(15);
      expect(cotizadas).toBe(12);
      expect([language ?? 'en', same]).toEqual([language ?? 'en', rows.length]);
    }
  });

  it('AF-4: con el dial de español encendido todo ítem raw trae spanishEligible:true y offers.es < offers.en (cifra del servidor); con el dial apagado, offers.es null y spanishEligible:false', async () => {
    const items = (await rowItems()).filter((it) => it.cardId === multi[0]);
    const on = await batchOf(items);
    for (const r of on.body.results) {
      expect(r.spanishEligible).toBe(true);
      expect(Number.isInteger(r.offers.en) && Number.isInteger(r.offers.es)).toBe(true);
      expect(r.offers.es).toBeLessThan(r.offers.en);
      expect(r.offers.en).toBe(r.quote.quotedPriceCents);
    }
    const es = await batchOf(items.map((it) => ({ ...it, language: 'es' })));
    es.body.results.forEach((r: any, i: number) => expect(r.quote.quotedPriceCents).toBe(on.body.results[i].offers.es));
    await setDial('buylist_spanish_enabled', false);
    try {
      const off = await batchOf(items);
      for (const r of off.body.results) expect([r.spanishEligible, r.offers.es]).toEqual([false, null]);
    } finally {
      await setDial('buylist_spanish_enabled', true);
    }
  });

  it('AF-5 (hallazgo del arquitecto): `patternOptions` viaja SIEMPRE en cada resultado del batch (arreglo; [] sin patrones) con la forma exacta {productId, code, label}', async () => {
    const items = await rowItems();
    const res = await batchOf(items);
    let conPatron = 0;
    for (const [i, it] of items.entries()) {
      const r = res.body.results[i];
      expect(Array.isArray(r.patternOptions)).toBe(true);
      expect(Array.isArray(r.stampOptions)).toBe(true);
      if (it.cardId === withPattern && it.finish === 'reverse_holo') {
        conPatron++;
        expect(r.patternOptions).toEqual([{ productId: pokeProductId, code: 'poke_ball', label: 'Poke Ball Pattern' }]);
        expect(Object.keys(r.patternOptions[0]).sort()).toEqual(['code', 'label', 'productId']);
      } else if (it.cardId !== withPattern) expect([key(it), r.patternOptions]).toEqual([key(it), []]);
    }
    expect(conPatron).toBe(1);
    // el pendiente también la trae (no es un campo que se omita al no haber precio)
    const p = res.body.results[items.findIndex((x) => x.cardId === pending)];
    expect(p.quote.status).toBe('precio_pendiente');
    expect(p).toHaveProperty('patternOptions');
  });

  it('AFA-7: el resultado del batch no trae costo, margen, existencias ni el mercado por versión', async () => {
    const res = await batchOf(await rowItems());
    const s = JSON.stringify(res.body);
    const m = s.match(/acquisitionCost|marginCents|"stock"|"marketCents"|inventory|curveOfferCents|costCents/i); // `adjustedMarketCents`/`marketMxnCents` del desglose de cliente SÍ viajan (BES-4b)
    expect(m && m[0]).toBeNull();
  });

  describe('DINERO: POST /buylist/requests recotiza y no confía en el cliente', () => {
    beforeEach(async () => {
      await cleanRequests();
    });
    const rowsOf = (srId: string) => h.prisma.sellRequestItem.findMany({ where: { sellRequestId: srId }, orderBy: [{ cardId: 'asc' }, { finish: 'asc' }, { language: 'asc' }] });
    const priceOf = async (it: Record<string, unknown>) => (await quoteOne(it)).body.quote.quotedPriceCents as number;

    it('AFA-1: la línea armada desde la fila y la del binder dan la MISMA solicitud (por línea y total)', async () => {
      const lines = [
        { cardId: multi[0], finish: 'normal' }, { cardId: multi[0], finish: 'holofoil' }, { cardId: multi[1], finish: 'reverse_holo' }, { cardId: multi[2], finish: 'holofoil' },
        { cardId: single[0], finish: 'normal' }, { cardId: single[1], finish: 'holofoil' }, { cardId: multi[0], finish: 'reverse_holo', language: 'es' }, { cardId: withPattern, finish: 'reverse_holo' },
      ].map((l) => ({ productType: 'raw', rawCondition: 'NM', ...l }));
      const fromRow = await createReq(lines.map((l) => ({ ...l })));
      expect([fromRow.status, fromRow.body?.error?.code]).toEqual([201, undefined]);
      const fromBinder = await createReq([...lines].reverse());
      expect(fromBinder.status).toBe(201);
      const a = await rowsOf(fromRow.body.sellRequestId);
      const b = await rowsOf(fromBinder.body.sellRequestId);
      const shape = (xs: typeof a) => xs.map((x) => [x.cardId, x.finish, x.rawCondition, x.language, x.quotedPriceCents, x.itemStatus, JSON.stringify(x.versionOffers)]);
      expect(shape(a)).toEqual(shape(b));
      // y cada importe = lo que el servidor cotiza para esa línea
      for (const x of a) expect(x.quotedPriceCents).toBe(await priceOf({ cardId: x.cardId, productType: 'raw', rawCondition: 'NM', finish: x.finish, language: x.language }));
      const total = a.reduce((s, x) => s + (x.quotedPriceCents ?? 0), 0);
      const sa = await h.prisma.sellRequest.findUniqueOrThrow({ where: { id: fromRow.body.sellRequestId } });
      const sb = await h.prisma.sellRequest.findUniqueOrThrow({ where: { id: fromBinder.body.sellRequestId } });
      expect([sa.quotedTotalCents, sb.quotedTotalCents]).toEqual([total, total]);
    });

    it('MONEY: importe inflado/negativo desde el cliente (en la línea y en el cuerpo) ⇒ el servidor guarda SU precio; el campo ni siquiera llega al servicio', async () => {
      const honest = { cardId: multi[0], productType: 'raw', rawCondition: 'NM', finish: 'holofoil' };
      const expected = await priceOf(honest);
      expect(expected).toBeGreaterThan(0);
      const evil = {
        ...honest,
        quotedPriceCents: 99_999_999, quote: { status: 'cotizada', quotedPriceCents: 99_999_999, currency: 'MXN' }, priceCents: 99_999_999, offerCents: 99_999_999, price: 999999,
        offers: { en: 99_999_999, es: 99_999_999 }, versions: [{ key: 'base', offerCents: 99_999_999 }], approvedPriceCents: 99_999_999, marketMxnCents: 99_999_999, itemStatus: 'cotizada',
      };
      const r = await h.api<any>('POST', '/buylist/requests', { token: customer, json: { items: [evil, { ...evil, finish: 'normal', quotedPriceCents: -5 }], quotedTotalCents: 99_999_999, clabe: CLABE, addressId } });
      expect([r.status, r.body?.error?.code]).toEqual([201, undefined]);
      const rows = await rowsOf(r.body.sellRequestId);
      expect(Object.fromEntries(rows.map((x) => [x.finish, x.quotedPriceCents]))).toEqual({ holofoil: expected, normal: await priceOf({ ...honest, finish: 'normal' }) });
      const sr = await h.prisma.sellRequest.findUniqueOrThrow({ where: { id: r.body.sellRequestId } });
      expect(sr.quotedTotalCents).toBe(rows.reduce((s, x) => s + (x.quotedPriceCents ?? 0), 0));
      expect(sr.quotedTotalCents).toBeLessThan(99_999_999);
      for (const x of rows) expect(x.approvedPriceCents ?? null).toBeNull();
    });

    it('MONEY: idioma ES con importe inflado ⇒ se guarda la cifra ES del servidor (castigo del dial), no la del cliente', async () => {
      const line = { cardId: multi[0], productType: 'raw', rawCondition: 'NM', finish: 'holofoil', language: 'es' };
      const expected = await priceOf(line);
      const en = await priceOf({ ...line, language: undefined });
      expect(expected).toBeLessThan(en);
      const r = await createReq([{ ...line, quotedPriceCents: en * 10 }]);
      expect(r.status).toBe(201);
      const [row] = await rowsOf(r.body.sellRequestId);
      expect([row.language, row.quotedPriceCents]).toEqual(['es', expected]);
    });

    it('MONEY: acabado NO cotizado (reverse_holo de una carta con solo `normal` cotizado) con importe del cliente ⇒ línea precio_pendiente con importe null, total sin ella (nunca el del cliente)', async () => {
      const noPrice = { cardId: halfPriced, productType: 'raw', rawCondition: 'NM', finish: 'reverse_holo' };
      expect((await quoteOne(noPrice)).body.quote).toEqual({ status: 'precio_pendiente', quotedPriceCents: null, currency: 'MXN' });
      const good = { cardId: halfPriced, productType: 'raw', rawCondition: 'NM', finish: 'normal' };
      const r = await createReq([{ ...noPrice, quotedPriceCents: 777_777 }, { ...good, quotedPriceCents: 777_777 }]);
      expect([r.status, r.body?.error?.code]).toEqual([201, undefined]);
      const rows = await rowsOf(r.body.sellRequestId);
      const byFinish = Object.fromEntries(rows.map((x) => [x.finish, x]));
      expect([byFinish.reverse_holo.itemStatus, byFinish.reverse_holo.quotedPriceCents]).toEqual(['precio_pendiente', null]);
      expect([byFinish.normal.itemStatus, byFinish.normal.quotedPriceCents]).toEqual(['cotizada', await priceOf(good)]);
      const sr = await h.prisma.sellRequest.findUniqueOrThrow({ where: { id: r.body.sellRequestId } });
      expect(sr.quotedTotalCents).toBe(await priceOf(good));
    });

    it('MONEY: carta SIN precio con importe del cliente ⇒ precio_pendiente null; una solicitud solo de pendientes tampoco guarda el importe del cliente', async () => {
      const line = { cardId: pending, productType: 'raw', rawCondition: 'NM', finish: 'normal', quotedPriceCents: 500_000 };
      const r = await createReq([line]);
      // comportamiento medido (con mínimo de solicitud en 0): se crea con total 0; lo que NUNCA ocurre es guardar los 500 000 del cliente.
      if (r.status === 201) {
        const [row] = await rowsOf(r.body.sellRequestId);
        expect([row.itemStatus, row.quotedPriceCents]).toEqual(['precio_pendiente', null]);
        const sr = await h.prisma.sellRequest.findUniqueOrThrow({ where: { id: r.body.sellRequestId } });
        expect(sr.quotedTotalCents).toBe(0);
      } else {
        expect(r.status).toBeGreaterThanOrEqual(400);
        expect(await h.prisma.sellRequestItem.count({ where: { cardId: pending, quotedPriceCents: 500_000 } })).toBe(0);
      }
      expect(await h.prisma.sellRequestItem.count({ where: { cardId: { in: cardIds }, quotedPriceCents: { in: [500_000, 777_777, 99_999_999] } } })).toBe(0);
    });

    it('MONEY: acabado que la carta no tiene (holofoil en una carta normal) y producto de otra carta no se pagan con el importe del cliente', async () => {
      const r = await createReq([{ cardId: single[0], productType: 'raw', rawCondition: 'NM', finish: 'holofoil', quotedPriceCents: 888_888 }]);
      if (r.status === 201) {
        const [row] = await rowsOf(r.body.sellRequestId);
        expect(row.quotedPriceCents).toBeNull();
      }
      expect(await h.prisma.sellRequestItem.count({ where: { cardId: { in: cardIds }, quotedPriceCents: 888_888 } })).toBe(0);
    });
  });
});
