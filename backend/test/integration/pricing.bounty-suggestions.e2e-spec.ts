/**
 * §BOUNTY-SUGERENCIAS (API_CONTRACT_BOUNTY_SUGERENCIAS §6, criterios 1-3, 5, 6, 8-13 del servidor; el 4 es unitario en
 * `test/pricing.bounty-suggested-price.spec.ts`). `GET /admin/pricing/bounty-suggestions` contra Postgres real y la app viva.
 * Datos inventados. `Date` va fingido (los 90 días no dependen del día en que corra la suite); los timers son reales.
 */
import { Finish, OrderStatus, Prisma } from '@prisma/client';
import { createWshWorld, WshWorld } from './helpers/wishlist-db';
import { DemandCardSignalsService } from '../../src/modules/demand/demand-card-signals.service';
import { DemandGapsService } from '../../src/modules/demand/demand-gaps.service';
import { WishlistDemandService } from '../../src/modules/wishlist/wishlist-demand.service';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { PriceEvidenceService } from '../../src/modules/pricing/price-evidence.service';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { resolveBuyFromCurve, PricingCurve } from '../../src/common/pricing-curve';

const NOW = new Date('2031-03-15T18:00:00.000Z');
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY);
const URL_ = '/admin/pricing/bounty-suggestions';
const KEYS = ['generatedAt', 'rows', 'salesWindowDays', 'searchWindowDays', 'skipped', 'sources'];
const ROW_KEYS = [
  'cardId', 'curveQuoteCents', 'finish', 'imageSmallUrl', 'marketCapturedDate', 'marketCents', 'name', 'number', 'onHandQty',
  'priorAcquiredQty', 'searchPeople', 'setName', 'soldPieces', 'suggestedPriceCents', 'wantedQty', 'wishlistCustomers',
];

let w: WshWorld;
let curve: PricingCurve;
let seq = 0;

beforeAll(async () => {
  jest.useFakeTimers({
    now: NOW,
    doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
  });
  w = await createWshWorld();
  foreignSettled = await w.h.prisma.order.findMany({ where: inWindow(), select: { id: true, settledAt: true } });
  curve = await w.h.app.get(PricingService).loadPricingCurve();
});
afterAll(async () => {
  await cleanSignals();
  // Los pedidos ajenos que caían dentro de la ventana fingida vuelven a como estaban.
  for (const o of foreignSettled) await w.h.prisma.order.update({ where: { id: o.id }, data: { settledAt: o.settledAt } });
  await w?.close();
  jest.useRealTimers();
});

/**
 * La BD es compartida. Solo se tocan los pedidos que la lectura podría contar (liquidados en la ventana del reloj fingido, 2031):
 * los de la semilla y los de otras suites con fecha real quedan intactos.
 */
const inWindow = (): Prisma.OrderWhereInput => ({ settledAt: { gte: daysAgo(120) } });
let foreignSettled: { id: string; settledAt: Date | null }[] = [];

/**
 * Cada caso parte de cero: sin ventas, deseos, búsquedas ni bounties de otros casos. Deseos y búsquedas se borran enteros (la
 * lectura es GLOBAL y una fila ajena saldría en la lista); es lo que ya hacen `demand-gaps` y el arnés de deseos con esas tablas.
 */
async function cleanSignals(): Promise<void> {
  const p = w.h.prisma;
  await p.order.updateMany({ where: inWindow(), data: { settledAt: null } });
  await p.wishlistItem.deleteMany({});
  await p.searchDemandDaily.deleteMany({});
  await p.searchNoResultDaily.deleteMany({});
  await p.demandTermMatch.deleteMany({});
  await p.variantPriceOverride.deleteMany({ where: { card: { setId: w.setId } } });
}
beforeEach(async () => {
  await cleanSignals();
  await evidenceMode('shadow');
});

async function evidenceMode(m: 'off' | 'shadow' | 'on'): Promise<void> {
  await w.setDial('price_evidence_mode', m);
  w.h.app.get(PriceEvidenceService).resetCache();
}

/** Carta con mercado en `normal` (centavos MXN); `null` ⇒ sin precio de mercado. */
async function card(market: number | null = 10000, finishes: Finish[] = ['normal', 'reverse_holo']): Promise<string> {
  const c = await w.card({ finishes });
  if (market != null) for (const f of finishes) await w.market(c.id, f, market, daysAgo(1));
  return c.id;
}

interface SaleOpts {
  ago?: number;
  status?: OrderStatus;
  finish?: Finish | null;
  line?: Partial<Prisma.OrderItemUncheckedCreateWithoutOrderInput>;
  inv?: Partial<Prisma.InventoryItemUncheckedCreateInput>;
}
/** Una pieza VENDIDA: ya fuera del inventario (`delivered`) con su renglón en un pedido liquidado. */
async function sale(cardId: string, o: SaleOpts = {}): Promise<void> {
  const finish = o.finish === undefined ? 'normal' : o.finish;
  const inventoryItemId = await w.piece(cardId, { status: 'delivered', finish: finish ?? 'normal', ...o.inv } as never);
  await w.h.prisma.order.create({
    data: {
      status: o.status ?? 'settled',
      settledAt: daysAgo(o.ago ?? 10),
      priceConvention: 'IVA_INCLUSIVE',
      feeConvention: 'FEE_ON_TOP',
      subtotalCents: 100,
      processingFeeCents: 0,
      ivaCents: 0,
      totalCents: 100,
      guestEmail: `bs-${++seq}@e2e.local`,
      fulfillmentMode: 'direct_ship',
      shippingAddressSnapshot: { line1: 'Calle Inventada 1' },
      items: { create: [{ inventoryItemId, cardSnapshot: {}, unitPriceCents: 100, finish, ...o.line }] },
    },
  });
}

const get = (query = '', token = w.adminToken) => w.h.api('GET', `${URL_}${query}`, { token });
async function list(): Promise<any> {
  const r = await get();
  expect(r.status).toBe(200);
  return r.body;
}
const rowsOf = async (cardId: string) => (await list()).rows.filter((r: any) => r.cardId === cardId);
const one = async (cardId: string, finish: Finish = 'normal') => {
  const r = await get(`?cardId=${cardId}&finish=${finish}`);
  expect(r.status).toBe(200);
  return r.body as any;
};
const want = async (cardId: string, finish: Finish = 'normal') => {
  const u = await w.customer();
  await w.h.prisma.wishlistItem.create({ data: { userId: u.id, cardId, finish, maxPct: 10 } });
  return u;
};
const search = (cardId: string, perDay: number[]) =>
  w.h.prisma.searchDemandDaily.createMany({
    data: perDay.map((people, i) => ({ cardId, day: new Date(daysAgo(i + 1).toISOString().slice(0, 10)), people })),
  });
const control = (cardId: string, data: Partial<Prisma.VariantPriceOverrideUncheckedCreateInput>, finish: Finish = 'normal') =>
  w.h.prisma.variantPriceOverride.create({ data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish, ...data } });
const put = (cardId: string, finish: string, priceCents: number, targetQty: number) =>
  w.h.api('PUT', `/admin/pricing/variant-controls/${cardId}/${finish}`, { token: w.adminToken, json: { bounty: { enabled: true, priceCents, targetQty } } });
const quote = async (cardId: string, finish: string) => {
  const r = await w.h.api('POST', '/buylist/quote', { json: { cardId, productType: 'raw', rawCondition: 'NM', finish } });
  expect(r.status).toBe(200);
  return r.body as any;
};

describe('criterio 1 — vendida + hueco', () => {
  it('vendida hace 10 días con 0 o 1 pieza y T < M aparece; con 2 no', async () => {
    const [zero, oneLeft, two] = [await card(), await card(), await card()];
    for (const c of [zero, oneLeft, two]) await sale(c);
    await w.piece(oneLeft, { status: 'in_stock' });
    await w.piece(two, { status: 'in_stock' });
    await w.piece(two, { status: 'listed' });
    expect((await rowsOf(zero))[0]).toMatchObject({ soldPieces: 1, onHandQty: 0, finish: 'normal', marketCents: 10000, wantedQty: 2, priorAcquiredQty: 0 });
    expect((await rowsOf(oneLeft))[0]).toMatchObject({ onHandQty: 1 });
    expect(await rowsOf(two)).toEqual([]);
  });
  it('lo apartado, de un cliente o dado de baja no es existencia', async () => {
    const c = await card();
    await sale(c);
    const u = await w.customer();
    for (const status of ['reserved', 'picking', 'lost', 'damaged'] as const) await w.piece(c, { status });
    await w.piece(c, { status: 'listed', ownerType: 'customer', ownerUserId: u.id });
    expect((await rowsOf(c))[0]).toMatchObject({ onHandQty: 0 });
  });
  it('91 días atrás, `refunded` y `pending` no cuentan; 89 días y `chargeback` sí', async () => {
    const [old, refunded, pending, edge, cb] = [await card(), await card(), await card(), await card(), await card()];
    await sale(old, { ago: 91 });
    await sale(refunded, { status: 'refunded' });
    await sale(pending, { status: 'pending' });
    await sale(edge, { ago: 89 });
    await sale(cb, { status: 'chargeback' });
    const ids = (await list()).rows.map((r: any) => r.cardId);
    expect(ids.filter((id: string) => [old, refunded, pending].includes(id))).toEqual([]);
    expect(ids).toEqual(expect.arrayContaining([edge, cb]));
  });
  it('el acabado es el del renglón y, si falta, el de la pieza; cada variante con lo suyo', async () => {
    const c = await card();
    await sale(c, { finish: 'reverse_holo' });
    await sale(c, { finish: null, inv: { finish: 'reverse_holo' } });
    expect((await rowsOf(c)).map((r: any) => [r.finish, r.soldPieces])).toEqual([['reverse_holo', 2]]);
  });
  it('si el renglón y la pieza dicen acabados distintos, manda el del renglón', async () => {
    const c = await card();
    await sale(c, { finish: 'reverse_holo', inv: { finish: 'normal' } });
    expect((await rowsOf(c)).map((r: any) => [r.finish, r.soldPieces])).toEqual([['reverse_holo', 1]]);
  });
});

describe('criterio 2 — la demanda', () => {
  it('lista de deseos o búsquedas sobre una carta sin ventas ni piezas la hacen aparecer', async () => {
    const [wished, searched] = [await card(), await card(10000, ['reverse_holo', 'holofoil'])];
    await want(wished, 'reverse_holo');
    await search(searched, [3, 2]);
    const body = await list();
    expect(body).toMatchObject({ searchWindowDays: 30, sources: { sales: 'ok', wishlist: 'ok', search: 'ok' } });
    expect(body.rows.find((r: any) => r.cardId === wished)).toMatchObject({ finish: 'reverse_holo', soldPieces: 0, wishlistCustomers: 1, searchPeople: 0 });
    // Sin ventas ni deseo: el primero de `availableFinishes` en orden normal, holofoil, reverse holo.
    expect(body.rows.find((r: any) => r.cardId === searched)).toMatchObject({ finish: 'holofoil', soldPieces: 0, wishlistCustomers: 0, searchPeople: 5 });
  });
  it('búsqueda con señal baja (`lowSignal`) o término sin carta: no', async () => {
    const c = await card();
    await search(c, [1]);
    await w.h.prisma.searchNoResultDaily.create({ data: { termNormalized: 'zzz inventado', day: new Date(daysAgo(1).toISOString().slice(0, 10)), people: 40 } });
    const body = await list();
    expect(body.rows.filter((r: any) => r.cardId === c)).toEqual([]);
    expect(body.rows.every((r: any) => typeof r.cardId === 'string' && r.cardId.length > 0)).toBe(true);
  });
  it('la demanda se cuelga del acabado más vendido de la carta', async () => {
    const c = await card();
    await sale(c, { finish: 'reverse_holo' });
    await want(c, 'normal');
    expect((await rowsOf(c)).map((r: any) => [r.finish, r.soldPieces, r.wishlistCustomers])).toEqual([['reverse_holo', 1, 1]]);
  });
});

describe('criterio 3 — gradeada, sellado, español, liga, patrón o producto aparte no suman', () => {
  async function product(cardId: string, kind: 'stamped' | 'promo' | 'variant'): Promise<number> {
    const id = 880_000_000 + Math.floor(Math.random() * 1_000_000) + ++seq;
    await w.h.prisma.cardProduct.create({
      data: {
        cardId,
        tcgplayerProductId: id,
        kind,
        name: `Producto inventado ${id}`,
        finishes: kind === 'variant' ? ['reverse_holo'] : ['normal'],
        ...(kind === 'stamped' ? { stampType: 'league' as const, stampLabel: 'Liga inventada', sourceGroupId: 1539 } : {}),
        ...(kind === 'variant' ? { pattern: 'poke_ball', patternLabel: 'Poke Ball' } : {}),
      },
    });
    return id;
  }
  const otras = async (cardId: string) => {
    const [liga, promo] = [await product(cardId, 'stamped'), await product(cardId, 'promo')];
    return [
      { inv: { productType: 'graded', gradingCompany: 'PSA', gradeValue: '10', rawCondition: null } },
      { inv: { productType: 'sealed', sealedSubtype: 'box', rawCondition: null } },
      { inv: { language: 'es' }, line: { language: 'es' } },
      { inv: { cardProductId: liga }, line: { stampType: 'league' } },
      { inv: { cardProductId: promo } },
    ] as SaleOpts[];
  };
  it('ventas: solo cuenta la suelta en inglés sin sello', async () => {
    const [mixed, onlyOthers] = [await card(), await card()];
    await sale(mixed);
    for (const o of await otras(mixed)) await sale(mixed, o);
    await sale(mixed, { line: { patternCode: 'poke_ball' } });
    for (const o of await otras(onlyOthers)) await sale(onlyOthers, o);
    expect((await rowsOf(mixed)).map((r: any) => r.soldPieces)).toEqual([1]);
    expect(await rowsOf(onlyOthers)).toEqual([]);
  });
  it('inventario: ninguna de ellas cubre el hueco', async () => {
    const c = await card();
    await sale(c);
    for (const o of await otras(c)) await w.piece(c, { status: 'listed', ...o.inv } as never);
    const pattern = await product(c, 'variant');
    await w.piece(c, { status: 'listed', cardProductId: pattern } as never);
    await w.piece(c, { status: 'listed', cardProductId: pattern } as never);
    expect((await rowsOf(c))[0]).toMatchObject({ soldPieces: 1, onHandQty: 0 });
  });
});

describe('criterio 5 — exclusiones y `skipped`', () => {
  const NONE = { noMarket: 0, ruleAboveMarket: 0, manualBuyPrice: 0 };
  it('control: la variante normal sí sale', async () => {
    const c = await card();
    await sale(c);
    expect(await one(c)).toMatchObject({ skipped: NONE, rows: [{ cardId: c }] });
  });
  it('acabado fuera de `availableFinishes`: no sale', async () => {
    const c = await card(10000, ['normal']);
    await sale(c, { finish: 'holofoil' });
    await w.market(c, 'holofoil', 10000, daysAgo(1));
    expect(await one(c, 'holofoil')).toMatchObject({ skipped: NONE, rows: [] });
  });
  it.each([
    ['activa', { bountyEnabled: true, bountyPriceCents: 9000, bountyTargetQty: 3 }],
    ['completada', { bountyEnabled: true, bountyPriceCents: 9000, bountyTargetQty: 1, bountyAcquiredQty: 1 }],
    ['rebasada', { bountyEnabled: true, bountyPriceCents: 1, bountyTargetQty: 3 }],
  ])('bounty encendido (%s): no sale ni se cuenta', async (_n, data) => {
    const c = await card();
    await sale(c);
    await control(c, data);
    expect(await one(c)).toMatchObject({ skipped: NONE, rows: [] });
  });
  it('bounty APAGADO con historial sí se sugiere, con su contador', async () => {
    const c = await card();
    await sale(c);
    await control(c, { bountyEnabled: false, bountyPriceCents: 9000, bountyTargetQty: 3, bountyAcquiredQty: 3 });
    expect((await one(c)).rows).toMatchObject([{ priorAcquiredQty: 3, wantedQty: 2 }]);
  });
  it('precio de compra a mano ⇒ `manualBuyPrice`', async () => {
    const c = await card();
    await sale(c);
    await control(c, { buyOverrideCents: 5000 });
    expect(await one(c)).toMatchObject({ skipped: { ...NONE, manualBuyPrice: 1 }, rows: [] });
  });
  it('sin precio de mercado ⇒ `noMarket`', async () => {
    const c = await card(null);
    await sale(c);
    expect(await one(c)).toMatchObject({ skipped: { ...NONE, noMarket: 1 }, rows: [] });
  });
  it('caso de revisión de precio vigente (el cotizador no paga) ⇒ `noMarket`', async () => {
    const c = await card();
    await sale(c);
    await w.h.prisma.priceReviewCase.create({
      data: { cardId: c, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', axis: 'buy', proposedMxnCents: 99999, jumpFactorMilli: 9000, sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [] },
    });
    expect((await quote(c, 'normal')).quote).toMatchObject({ status: 'precio_pendiente', quotedPriceCents: null });
    expect(await one(c)).toMatchObject({ skipped: { ...NONE, noMarket: 1 }, rows: [] });
    await w.h.prisma.priceReviewCase.deleteMany({ where: { cardId: c } });
  });
  it('tarifa ≥ mercado ⇒ `ruleAboveMarket`', async () => {
    const c = await card(2);
    expect(resolveBuyFromCurve(2, curve).cents as number).toBeGreaterThanOrEqual(2);
    await sale(c);
    expect(await one(c)).toMatchObject({ skipped: { ...NONE, ruleAboveMarket: 1 }, rows: [] });
  });
});

describe('criterio 6 — lo sugerido se puede crear y queda activo', () => {
  it('cada fila, tal cual, al `PUT` real ⇒ 200 y activa; con historial de 3, `targetQty` = 5', async () => {
    const [fresh, history, cheap] = [await card(), await card(25000), await card(100000)];
    for (const c of [fresh, history, cheap]) await sale(c);
    await control(history, { bountyEnabled: false, bountyPriceCents: 9000, bountyTargetQty: 3, bountyAcquiredQty: 3 });
    const rows = (await list()).rows.filter((r: any) => [fresh, history, cheap].includes(r.cardId));
    expect(rows).toHaveLength(3);
    for (const r of rows) {
      const res = await put(r.cardId, r.finish, r.suggestedPriceCents, r.priorAcquiredQty + r.wantedQty);
      expect(res.status).toBe(200);
      expect(res.body.pricing.bounty).toMatchObject({ enabled: true, effective: true, payoutCents: r.suggestedPriceCents, completedAt: null });
      if (r.cardId === history) expect(res.body.pricing.bounty.targetQty).toBe(5);
    }
    const consola = await w.h.api('GET', `/admin/pricing/bounties?state=activa&pageSize=100&setId=${w.setId}`, { token: w.adminToken });
    expect(consola.body.data.map((b: any) => b.cardId)).toEqual(expect.arrayContaining([fresh, history, cheap]));
    expect((await list()).rows.filter((r: any) => [fresh, history, cheap].includes(r.cardId))).toEqual([]);
  });
});

describe('criterio 8 (servidor) — el `GET` no escribe ni encola', () => {
  it('con piezas sin precio del día a la vista de la demanda: 0 escrituras en todas las tablas y 0 trabajos', async () => {
    const c = await card();
    await sale(c);
    await want(c, 'normal');
    // Pieza publicada SIN fila de precio del día: «Demanda sin stock» la calcularía en vivo y encolaría `missing_row`.
    await w.piece(c, { status: 'listed' });
    await w.h.prisma.listingPrice.deleteMany({});
    const tables = await w.h.prisma.$queryRawUnsafe<{ tablename: string }[]>(`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`);
    const x = (sql: string) => w.h.prisma.$executeRawUnsafe(sql);
    await x(`CREATE TABLE IF NOT EXISTS zz_bs_writes (t text)`);
    await x(`CREATE OR REPLACE FUNCTION zz_bs_log() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO zz_bs_writes VALUES (TG_TABLE_NAME); RETURN NULL; END $$`);
    const enqueue = jest.spyOn(w.h.app.get(ListingPriceService), 'enqueue');
    try {
      for (const t of tables) await x(`CREATE TRIGGER zz_bs AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "${t.tablename}" FOR EACH STATEMENT EXECUTE FUNCTION zz_bs_log()`);
      const body = await list();
      await one(c);
      await w.h.app.get(ListingPriceService).idle();
      await new Promise((r) => setTimeout(r, 700));
      expect(body.sources).toEqual({ sales: 'ok', wishlist: 'ok', search: 'ok' });
      expect(enqueue).not.toHaveBeenCalled();
      expect(await w.h.prisma.$queryRawUnsafe(`SELECT t, count(*)::int AS n FROM zz_bs_writes GROUP BY t ORDER BY t`)).toEqual([]);
    } finally {
      enqueue.mockRestore();
      for (const t of tables) await x(`DROP TRIGGER IF EXISTS zz_bs ON "${t.tablename}"`);
      await x(`DROP TABLE zz_bs_writes`);
      await x(`DROP FUNCTION zz_bs_log()`);
    }
  });
});

describe('criterio 9 — permisos, forma y lista blanca', () => {
  it('sin sesión ⇒ 401; cliente y operador ⇒ 403', async () => {
    expect((await w.h.api('GET', URL_)).status).toBe(401);
    const u = await w.customer();
    for (const token of [u.token, w.operatorToken]) expect((await get('', token)).status).toBe(403);
  });
  it('las claves son exactamente las de §3 y no viaja ningún dato de cliente', async () => {
    const c = await card();
    await sale(c);
    const u = await want(c);
    const body = await list();
    expect(Object.keys(body).sort()).toEqual(KEYS);
    expect(Object.keys(body.sources).sort()).toEqual(['sales', 'search', 'wishlist']);
    expect(Object.keys(body.skipped).sort()).toEqual(['manualBuyPrice', 'noMarket', 'ruleAboveMarket']);
    const row = body.rows.find((r: any) => r.cardId === c);
    expect(Object.keys(row).sort()).toEqual(ROW_KEYS);
    expect(body.generatedAt).toBe(NOW.toISOString());
    expect(body.salesWindowDays).toBe(90);
    expect(row.marketCapturedDate).toBe(daysAgo(1).toISOString().slice(0, 10));
    expect(row.curveQuoteCents).toBe(resolveBuyFromCurve(10000, curve).cents);
    expect(JSON.stringify(body)).not.toMatch(new RegExp(`${u.id}|@e2e\\.local|userId|guestEmail`));
  });
  it('`finish` fuera de enum o `cardId` repetido ⇒ 400; vacíos ≡ ausentes', async () => {
    for (const q of ['?cardId=x&finish=otro', '?finish=otro', '?cardId=a&cardId=b&finish=normal', '?cardId=a&cardId=b']) {
      const r = await get(q);
      expect([q, r.status, r.body.error?.code ?? r.body.code]).toEqual([q, 400, 'VALIDATION_ERROR']);
    }
    expect((await get('?cardId=&finish=')).status).toBe(200);
    expect((await get('?cardId=no-existe&finish=normal')).body.rows).toEqual([]);
  });
  it('criterio 21 — `cardId` con carácter de control (antes de recortar) o de más de 200 ⇒ 400; `x` ⇒ 200 vacío', async () => {
    // Incluye los controles que además son espacio (%09, %0A): el control se mira antes de recortar.
    const bad = ['%00', 'a%01', '%7F', '%1F', '%09', '%0A', 'x%0D', '%20%0Cx', 'a'.repeat(201), '%20'.repeat(201)];
    const got: unknown[] = [];
    for (const v of bad) {
      const r = await get(`?cardId=${v}`);
      got.push([v, r.status, r.body.error?.code ?? r.body.code]);
    }
    expect(got).toEqual(bad.map((v) => [v, 400, 'VALIDATION_ERROR']));
    for (const v of ['x', 'a'.repeat(200)]) {
      const r = await get(`?cardId=${v}`);
      expect([v, r.status, r.body.rows]).toEqual([v, 200, []]);
    }
    expect((await get('?cardId=%20%20')).status).toBe(200);
  });
  it('criterio 17 — `cardId` y `finish`, cada uno solo ⇒ 200 filtrado', async () => {
    const [both, other] = [await card(), await card()];
    await sale(both);
    await sale(both, { finish: 'reverse_holo' });
    await sale(other);
    const pairs = async (q: string) => {
      const r = await get(q);
      expect([q, r.status]).toEqual([q, 200]);
      return r.body.rows.map((x: any) => `${x.cardId}|${x.finish}`).sort();
    };
    expect(await pairs(`?cardId=${both}`)).toEqual([`${both}|normal`, `${both}|reverse_holo`]);
    expect(await pairs('?finish=reverse_holo')).toEqual([`${both}|reverse_holo`]);
    expect(await pairs('?finish=normal&cardId=')).toEqual([`${both}|normal`, `${other}|normal`].sort());
    expect(await pairs('?finish=holofoil')).toEqual([]);
  });
});

describe('criterio 10 — fallas', () => {
  const boom = () => Promise.reject(new Error('boom'));
  async function world() {
    const [sold, wished] = [await card(), await card()];
    await sale(sold);
    await want(wished);
    return { sold, wished, mine: (b: any) => b.rows.map((r: any) => r.cardId).filter((id: string) => id === sold || id === wished) };
  }
  it('fallan las ventas ⇒ 200 con lo pedido y `sales:error`', async () => {
    const f = await world();
    const spy = jest.spyOn(w.h.prisma.orderItem, 'findMany').mockImplementationOnce(boom as never);
    const body = await list();
    spy.mockRestore();
    expect(body.sources).toEqual({ sales: 'error', wishlist: 'ok', search: 'ok' });
    expect(f.mine(body)).toEqual([f.wished]);
  });
  it('falla la demanda ⇒ 200 con lo vendido y el aviso', async () => {
    const f = await world();
    const spy = jest.spyOn(w.h.app.get(DemandCardSignalsService), 'read').mockImplementationOnce(boom);
    const body = await list();
    spy.mockRestore();
    expect(body.sources).toEqual({ sales: 'ok', wishlist: 'error', search: 'error' });
    expect(body.searchWindowDays).toBeNull();
    expect(f.mine(body)).toEqual([f.sold]);
  });
  it('búsquedas apagadas ⇒ `search:off` y `searchWindowDays:null`', async () => {
    await world();
    await w.setDial('marketing_search_log', 'off');
    const body = await list();
    await w.h.prisma.configSetting.deleteMany({ where: { key: 'marketing_search_log' } });
    expect([body.sources.search, body.searchWindowDays]).toEqual(['off', null]);
  });
  it('fallan ventas y demanda ⇒ 500', async () => {
    await world();
    const a = jest.spyOn(w.h.prisma.orderItem, 'findMany').mockImplementationOnce(boom as never);
    const b = jest.spyOn(w.h.app.get(DemandCardSignalsService), 'read').mockImplementationOnce(boom);
    const r = await get();
    a.mockRestore();
    b.mockRestore();
    expect(r.status).toBe(500);
    expect(r.body.rows).toBeUndefined();
  });
  it.each([
    ['inventario', () => jest.spyOn(w.h.prisma.inventoryItem, 'groupBy').mockImplementationOnce(boom as never)],
    ['referencias de precio', () => jest.spyOn(w.h.app.get(PricingService), 'getReferencesBatch').mockImplementationOnce(boom)],
    ['bounties', () => jest.spyOn(w.h.app.get(PricingService), 'getVariantOverridesBatch').mockImplementationOnce(boom)],
    ['curva', () => jest.spyOn(w.h.app.get(PricingService), 'loadPricingCurve').mockImplementation(boom)],
    ['evidencia', () => jest.spyOn(w.h.app.get(PriceEvidenceService), 'readerForCards').mockImplementationOnce(boom)],
  ])('falla %s ⇒ error, sin filas', async (_n, break_) => {
    const f = await world();
    // La demanda se fija para que la falla solo pueda venir de la lectura propia.
    const real = await w.h.app.get(DemandCardSignalsService).read(new Date(), { limit: 200 });
    const demand = jest.spyOn(w.h.app.get(DemandCardSignalsService), 'read').mockResolvedValue(real);
    const spy = break_() as jest.SpyInstance;
    const r = await get();
    spy.mockRestore();
    demand.mockRestore();
    expect(r.status).toBe(500);
    expect(r.body.rows).toBeUndefined();
    expect(f.mine(await list()).sort()).toEqual([f.sold, f.wished].sort());
  });
});

describe('criterio 11 — las consultas propias no crecen con las filas', () => {
  let count = -1;
  beforeAll(() => {
    w.h.prisma.$use(async (params, next) => {
      if (count >= 0) count += 1;
      return next(params);
    });
  });
  it('1 sugerible y 25 sugeribles ⇒ el mismo número de consultas', async () => {
    const empty = await w.h.app.get(DemandCardSignalsService).read(new Date(), { limit: 1 });
    const demand = jest.spyOn(w.h.app.get(DemandCardSignalsService), 'read').mockResolvedValue({ ...empty, cards: [] });
    const measure = async (expected: number) => {
      await list(); // calienta las cachés de ajustes
      count = 0;
      const body = await list();
      const n = count;
      count = -1;
      expect(body.rows).toHaveLength(expected);
      return n;
    };
    await sale(await card());
    const small = await measure(1);
    for (let i = 0; i < 24; i++) {
      const c = await card();
      await sale(c);
      await w.piece(c, { status: 'listed' });
    }
    const big = await measure(25);
    demand.mockRestore();
    expect(small).toBeGreaterThan(5);
    expect(big).toBe(small);
  });
});

describe('criterio 13 y orden', () => {
  it('con 25 sugeribles la respuesta trae 25', async () => {
    for (let i = 0; i < 25; i++) await sale(await card());
    expect((await list()).rows).toHaveLength(25);
  });
  it('vendidas ↓, clientes + personas ↓, en inventario ↑, mercado ↓', async () => {
    const [two, wished, plain, stocked, expensive] = [await card(), await card(), await card(), await card(), await card(20000)];
    await sale(two);
    await sale(two);
    await sale(wished);
    await want(wished);
    await sale(plain);
    await sale(stocked);
    await w.piece(stocked, { status: 'in_stock' });
    await sale(expensive);
    // `stocked` tiene una pieza publicable o no según su estado; aquí solo importa el orden.
    expect((await list()).rows.map((r: any) => r.cardId)).toEqual([two, wished, expensive, plain, stocked]);
  });
});

describe('criterios 4, 6 y 12 — lo que se sugiere es lo que paga el cotizador (`off`, `shadow`, `on`)', () => {
  async function withEvidence(): Promise<{ clean: string; evidenced: string }> {
    const [clean, evidenced] = [await card(), await card()];
    for (const c of [clean, evidenced]) await sale(c);
    const cp = await w.h.prisma.cardProduct.create({
      data: { cardId: evidenced, tcgplayerProductId: 890_000_000 + Math.floor(Math.random() * 1_000_000) + ++seq, kind: 'set_base', name: 'Base inventada', finishes: ['normal'] },
    });
    await w.h.prisma.priceEvidence.create({
      data: { cardProductId: cp.id, finish: 'normal', marketUsdCents: 1000, verdict: 'sin_respaldo', verdictSince: daysAgo(3), buyAnchorUsdCents: 100, capturedDate: daysAgo(1) },
    });
    return { clean, evidenced };
  }
  it.each(['off', 'shadow', 'on'] as const)('modo %s', async (m) => {
    const f = await withEvidence();
    await evidenceMode(m);
    const body = await list();
    const mine = body.rows.filter((r: any) => r.cardId === f.clean || r.cardId === f.evidenced);
    expect(mine.map((r: any) => r.cardId).sort()).toEqual((m === 'on' ? [f.clean] : [f.clean, f.evidenced]).sort());
    expect((await one(f.evidenced)).skipped.noMarket).toBe(m === 'on' ? 1 : 0);
    for (const r of mine) {
      expect((await put(r.cardId, r.finish, r.suggestedPriceCents, r.priorAcquiredQty + r.wantedQty)).status).toBe(200);
      expect((await quote(r.cardId, r.finish)).quote.quotedPriceCents).toBe(r.suggestedPriceCents);
    }
  });
});

const reader = () => w.h.app.get(DemandCardSignalsService);
const today = (ago: number) => new Date(daysAgo(ago).toISOString().slice(0, 10));
/** Un término de búsqueda ya asociado a una carta, con sus personas por día. */
async function term(name: string, cardId: string, perDay: number[]): Promise<void> {
  await w.h.prisma.demandTermMatch.create({ data: { termNormalized: name, cardId, status: 'matched', matchedAt: new Date() } });
  await w.h.prisma.searchNoResultDaily.createMany({ data: perDay.map((people, i) => ({ termNormalized: name, day: today(i + 1), people })) });
}

describe('criterio 14 — ni la lista ni la fila ejecutan los reportes', () => {
  it('0 llamadas a «Demanda sin stock» y a la lista de compra de deseos', async () => {
    const c = await card();
    await want(c);
    const gaps = jest.spyOn(w.h.app.get(DemandGapsService), 'report');
    const wishes = jest.spyOn(w.h.app.get(WishlistDemandService), 'report');
    const all = await list();
    const single = await one(c);
    expect([all.rows.length, single.rows.length]).toEqual([1, 1]);
    expect([gaps.mock.calls.length, wishes.mock.calls.length]).toEqual([0, 0]);
    gaps.mockRestore();
    wishes.mockRestore();
  });
});

describe('criterio 15 — el lector ligero dice lo mismo que el reporte', () => {
  it('mismas cartas, conteos y acabado deseado que las filas `card` sin `lowSignal` de `report`', async () => {
    const [tie, most, inactive, onSale, searched, low, byTerm, both] = [await card(), await card(), await card(), await card(), await card(), await card(), await card(), await card()];
    // Empate de acabados (gana por nombre), mayoría, y una cuenta en los dos acabados (cuenta una vez).
    await want(tie, 'reverse_holo');
    await want(tie, 'normal');
    const u = await want(most, 'reverse_holo');
    await w.h.prisma.wishlistItem.create({ data: { userId: u.id, cardId: most, finish: 'normal', maxPct: 10 } });
    await want(most, 'reverse_holo');
    const blocked = await want(inactive);
    await w.h.prisma.user.update({ where: { id: blocked.id }, data: { status: 'blocked' } });
    await want(onSale, 'reverse_holo');
    await w.piece(onSale, { status: 'listed' });
    await search(searched, [3, 2]);
    await search(low, [4]);
    await term('termino inventado uno', byTerm, [2, 3]);
    await want(both);
    await search(both, [1]);

    const report = await w.h.app.get(DemandGapsService).report({ limit: '200' }, NOW);
    const fromReport = report.rows
      .filter((r) => r.kind === 'card' && !r.lowSignal)
      .map((r) => [r.cardId, r.signals.find((x) => x.kind === 'wishlist')?.count ?? 0, r.signals.find((x) => x.kind === 'search')?.count ?? 0, r.finish])
      .sort();
    const light = await reader().read(NOW);
    expect(light.cards.map((c) => [c.cardId, c.wishlist, c.searchPeople, c.wishlistFinish]).sort()).toEqual(fromReport);
    expect(fromReport.map((r) => r[0]).sort()).toEqual([tie, most, searched, byTerm, both].sort());
    expect(light.sources).toEqual({ wishlist: 'ok', search: 'ok' });
  });
  it('200 términos con más score no desplazan a una carta', async () => {
    const c = await card();
    await want(c);
    await w.h.prisma.searchNoResultDaily.createMany({
      data: Array.from({ length: 200 }, (_, i) => `zzz inventado ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`).flatMap((t) => [
        { termNormalized: t, day: today(1), people: 30 },
        { termNormalized: t, day: today(2), people: 30 },
      ]),
    });
    expect((await list()).rows.map((r: any) => r.cardId)).toEqual([c]);
  });
  it('el tope va DESPUÉS de filtrar: una carta con pieza a la venta o con señal baja no ocupa lugar', async () => {
    const [stocked, low, free] = [await card(), await card(), await card()];
    for (let i = 0; i < 3; i++) await want(stocked);
    await w.piece(stocked, { status: 'listed' });
    await search(low, [50]);
    await want(free);
    expect((await reader().read(NOW, { limit: 1 })).cards.map((c) => c.cardId)).toEqual([free]);
  });
});

describe('criterio 16 — la fila se lee solo de su carta', () => {
  it('misma fila que la lista, y ventas y demanda leídas SOLO de esa carta', async () => {
    const [sold, asked] = [await card(), await card()];
    await sale(sold);
    await want(sold, 'reverse_holo');
    await sale(asked, { finish: 'reverse_holo' });
    await want(asked);
    await search(asked, [3, 2]);
    await term('termino inventado dos', asked, [2, 2]);
    const all = await list();
    const sales = jest.spyOn(w.h.prisma.orderItem, 'findMany');
    const demand = jest.spyOn(reader(), 'read');
    const single = await one(asked, 'reverse_holo');
    expect(single.rows).toEqual(all.rows.filter((r: any) => r.cardId === asked));
    expect(single.rows[0]).toMatchObject({ soldPieces: 1, wishlistCustomers: 1, searchPeople: 9 });
    expect((sales.mock.calls[0][0] as any).where.inventoryItem.cardId).toBe(asked);
    expect(demand.mock.calls[0][1]).toEqual({ cardId: asked, limit: undefined });
    sales.mockRestore();
    demand.mockRestore();
    expect((await reader().read(NOW, { cardId: asked })).cards).toEqual((await reader().read(NOW)).cards.filter((c) => c.cardId === asked));
  });
  it('sin topes: la variante 201 en ventas no sale en la lista y sí al pedir su carta', async () => {
    const last = await card();
    await sale(last);
    for (let i = 0; i < 200; i++) {
      const c = await card();
      await sale(c);
      await sale(c);
    }
    expect((await list()).rows.map((r: any) => r.cardId)).not.toContain(last);
    expect((await one(last)).rows).toMatchObject([{ cardId: last, soldPieces: 1 }]);
  }, 120_000);
});
