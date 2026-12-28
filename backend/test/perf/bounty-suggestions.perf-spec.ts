/**
 * §BOUNTY-SUGERENCIAS §5/§7 — siembra y medición de TIEMPOS (no corre en CI: ni la unitaria ni la de integración recogen
 * `-spec.ts` fuera de `test/integration/`). Datos inventados. Necesita una base PROPIA cuyo nombre contenga `perf`, ya migrada,
 * y Redis. Desde `backend/`, con el entorno de la suite de integración y `DATABASE_URL` apuntando a esa base (p. ej. `…/tcg_perf`);
 * para empezar de cero, borrar y recrear la base:
 *
 *   npx prisma migrate deploy
 *   npx jest --config test/jest-integration.config.js --runInBand --testRegex 'test/perf/bounty-suggestions\.perf-spec\.ts$'
 *
 * Siembra (solo la primera vez sobre esa base): 20,000 cartas, 200,021 referencias, 40,025 piezas, 10,003 renglones vendidos,
 * 3,000 deseos (1,500 cartas × 2 cuentas) y 6,000 búsquedas (600 cartas × 10 días). 30 % de las cartas pedidas tienen pieza a la
 * venta. Mide: p95 de 20 llamadas (lista ≤ 3 s, una fila ≤ 1 s) e imprime el reparto por tramo.
 */
import { createHash } from 'crypto';
import { E2EHarness } from '../integration/helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { CatalogService } from '../../src/modules/catalog/catalog.service';
import { DemandCardSignalsService } from '../../src/modules/demand/demand-card-signals.service';
import { DemandGapsService } from '../../src/modules/demand/demand-gaps.service';
import { BountySuggestionsService } from '../../src/modules/pricing/bounty-suggestions.service';
import { WishlistDemandService } from '../../src/modules/wishlist/wishlist-demand.service';

const CARDS = 20_000;
const SETS = 100;
const REFS_PER_VARIANT = 5;
const EXTRA_REFS = 21;
const PIECES = 40_025;
const LINES = 10_003;
const SOLD_CARDS = 2_000;
const WISH_FROM = 5_000;
const WISH_CARDS = 1_500;
const WISH_USERS = 2;
const SEARCH_FROM = 8_000;
const SEARCH_CARDS = 600;
const SEARCH_DAYS = 10;
const STOCK_FROM = 10_000;
const DAY = 86_400_000;
const URL_ = '/admin/pricing/bounty-suggestions';

const uid = (kind: string, n: number): string => {
  const h = createHash('md5').update(`bsperf-${kind}-${n}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const cardId = (n: number) => uid('card', n);
const dayUtc = (ago: number) => new Date(new Date(Date.now() - ago * DAY).toISOString().slice(0, 10));

let h: E2EHarness;
let token: string;

async function inChunks<T>(total: number, make: (i: number) => T, write: (rows: T[]) => Promise<unknown>, size = 4000): Promise<void> {
  for (let from = 0; from < total; from += size) {
    await write(Array.from({ length: Math.min(size, total - from) }, (_, k) => make(from + k)));
  }
}

async function seed(): Promise<void> {
  const p = h.prisma;
  if ((await p.searchDemandDaily.count({ where: { cardId: cardId(SEARCH_FROM) } })) > 0) return;
  if ((await p.card.count({ where: { externalId: { startsWith: 'bsperf-' } } })) > 0) throw new Error('perf: siembra a medias; recrea la base');
  await inChunks(SETS, (i) => ({ id: uid('set', i), externalId: `bsperf-set-${i}`, name: `Set Perf ${i}` }), (data) => p.cardSet.createMany({ data }));
  await inChunks(
    CARDS,
    (i) => ({
      id: cardId(i), externalId: `bsperf-${i}`, setId: uid('set', i % SETS), name: `Carta Perf ${i}`, number: String(i),
      rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal' as const, 'reverse_holo' as const],
    }),
    (data) => p.card.createMany({ data }),
  );
  const refs = CARDS * 2 * REFS_PER_VARIANT;
  await inChunks(
    refs + EXTRA_REFS,
    (i) => {
      const j = i < refs ? i : i - refs;
      const card = i < refs ? Math.floor(j / (2 * REFS_PER_VARIANT)) : j;
      const finish = i >= refs || j % 2 === 0 ? ('normal' as const) : ('reverse_holo' as const);
      const ago = i < refs ? 1 + (Math.floor(j / 2) % REFS_PER_VARIANT) : 30;
      return { cardId: cardId(card), productType: 'raw' as const, gradeKey: 'raw:NM', finish, source: 'manual' as const, isManualOverride: true, priceMxnCents: 10_000 + (card % 500) * 10, capturedDate: dayUtc(ago) };
    },
    (data) => p.priceReference.createMany({ data }),
  );
  // Piezas: LINES vendidas (ya fuera), una a la venta en el 30 % de las cartas pedidas y el resto repartidas en cartas sin señal.
  const stockedDemand = [
    ...Array.from({ length: WISH_CARDS * 0.3 }, (_, k) => WISH_FROM + k),
    ...Array.from({ length: SEARCH_CARDS * 0.3 }, (_, k) => SEARCH_FROM + k),
  ];
  await inChunks(
    PIECES,
    (i) => {
      const sold = i < LINES;
      const k = i - LINES;
      const card = sold ? i % SOLD_CARDS : k < stockedDemand.length ? stockedDemand[k] : STOCK_FROM + ((k - stockedDemand.length) % (CARDS - STOCK_FROM));
      return {
        id: uid('piece', i), folio: `BSP-${i}`, cardId: cardId(card), productType: 'raw' as const, rawCondition: 'NM' as const, finish: 'normal' as const,
        ownerType: 'platform' as const, status: sold ? ('delivered' as const) : ('listed' as const), acquisitionType: 'compra' as const,
        acquisitionCostCents: 1000, listPriceCents: 100_000,
      };
    },
    (data) => p.inventoryItem.createMany({ data }),
  );
  await inChunks(
    LINES,
    (i) => ({
      id: uid('order', i), status: 'settled' as const, settledAt: new Date(Date.now() - (1 + (i % 85)) * DAY), priceConvention: 'IVA_INCLUSIVE' as const,
      feeConvention: 'FEE_ON_TOP' as const, subtotalCents: 100, processingFeeCents: 0, ivaCents: 0, totalCents: 100,
      guestEmail: `bsperf-${i}@e2e.local`, fulfillmentMode: 'direct_ship' as const, shippingAddressSnapshot: { line1: 'Calle Inventada 1' },
    }),
    (data) => p.order.createMany({ data }),
  );
  await inChunks(
    LINES,
    (i) => ({ orderId: uid('order', i), inventoryItemId: uid('piece', i), cardSnapshot: {}, unitPriceCents: 100, finish: 'normal' as const }),
    (data) => p.orderItem.createMany({ data }),
  );
  await inChunks(
    WISH_USERS,
    (i) => ({ id: uid('user', i), role: 'customer' as const, name: `Cuenta Perf ${i}`, firstName: 'Cuenta', lastName: 'Perf', email: `bsperf-u${i}@e2e.local`, emailVerified: true, phone: '5512340000' }),
    (data) => p.user.createMany({ data }),
  );
  await inChunks(
    WISH_CARDS * WISH_USERS,
    (i) => ({ userId: uid('user', i % WISH_USERS), cardId: cardId(WISH_FROM + Math.floor(i / WISH_USERS)), finish: 'normal' as const, maxPct: 10 }),
    (data) => p.wishlistItem.createMany({ data }),
  );
  await inChunks(
    SEARCH_CARDS * SEARCH_DAYS,
    (i) => {
      const card = Math.floor(i / SEARCH_DAYS);
      const d = i % SEARCH_DAYS;
      // Una de cada seis cartas buscadas pesa más que un deseo de 2 cuentas; el resto, menos: el tope de 200 mezcla las dos fuentes.
      return { cardId: cardId(SEARCH_FROM + card), day: dayUtc(1 + d), people: card % 6 === 0 ? 3 : d < 2 ? 2 : d === 2 ? 1 : 0 };
    },
    (data) => p.searchDemandDaily.createMany({ data }),
  );
  await p.$executeRaw`ANALYZE`;
}

beforeAll(async () => {
  if (!/\/[^/?]*perf[^/?]*(\?|$)/.test(process.env.DATABASE_URL ?? '')) throw new Error('perf: DATABASE_URL debe apuntar a una base propia con «perf» en el nombre');
  h = await E2EHarness.create();
  await seed();
  token = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
}, 900_000);
afterAll(async () => {
  await h?.close();
});

const call = async (query: string) => {
  const t0 = performance.now();
  const r = await h.api('GET', `${URL_}${query}`, { token });
  const ms = performance.now() - t0;
  expect(r.status).toBe(200);
  return { ms, body: r.body as any };
};
async function timing(query: string): Promise<{ p50: number; p95: number; max: number; rows: number; sources: unknown }> {
  const all: number[] = [];
  let body: any;
  for (let i = 0; i < 20; i++) {
    const r = await call(query);
    all.push(r.ms);
    body = r.body;
  }
  all.sort((a, b) => a - b);
  return { p50: Math.round((all[9] + all[10]) / 2), p95: Math.round(all[18]), max: Math.round(all[19]), rows: body.rows.length, sources: body.sources };
}

it('conteos de la siembra', async () => {
  const p = h.prisma;
  const counts = {
    cards: await p.card.count({ where: { externalId: { startsWith: 'bsperf-' } } }),
    refs: await p.priceReference.count({ where: { card: { externalId: { startsWith: 'bsperf-' } } } }),
    pieces: await p.inventoryItem.count({ where: { folio: { startsWith: 'BSP-' } } }),
    lines: await p.orderItem.count({ where: { order: { guestEmail: { startsWith: 'bsperf-' } } } }),
    wishes: await p.wishlistItem.count(),
    searches: await p.searchDemandDaily.count(),
  };
  process.stdout.write(`SIEMBRA ${JSON.stringify(counts)}\n`);
  expect(counts).toMatchObject({ cards: CARDS, refs: 200_021, pieces: PIECES, lines: LINES });
});

/**
 * Reparto del tiempo por tramo (media de 3 llamadas, con los métodos envueltos) y medida de «a la venta» sobre TODAS las cartas
 * pedidas (supuesto S7). No afirma nada: imprime.
 */
it('reparto por tramo', async () => {
  const acc = new Map<string, number>();
  const restore: (() => void)[] = [];
  const wrap = (cls: new (...a: never[]) => unknown, name: string) => {
    const obj = h.app.get(cls) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    if (typeof obj[name] !== 'function') return;
    const real = obj[name].bind(obj);
    const key = `${cls.name}.${name}`;
    obj[name] = async (...a) => {
      const t0 = performance.now();
      try {
        return await real(...a);
      } finally {
        acc.set(key, (acc.get(key) ?? 0) + performance.now() - t0);
      }
    };
    restore.push(() => {
      delete (obj as Record<string, unknown>)[name];
    });
  };
  for (const n of ['readSales', 'candidatesOf', 'price']) wrap(BountySuggestionsService, n);
  wrap(DemandCardSignalsService, 'read');
  wrap(DemandGapsService, 'report'); // debe no aparecer (criterio 14)
  wrap(WishlistDemandService, 'report');
  wrap(WishlistDemandService, 'buylistToday');
  wrap(CatalogService, 'cardIdsWithSellable');
  const N = 3;
  let total = 0;
  for (let i = 0; i < N; i++) total += (await call('')).ms;
  restore.forEach((r) => r());
  const out = [...acc].map(([k, v]) => `${k} ${Math.round(v / N)} ms`);
  const ids = [
    ...new Set(
      [
        ...(await h.prisma.wishlistItem.findMany({ select: { cardId: true } })),
        ...(await h.prisma.searchDemandDaily.findMany({ select: { cardId: true } })),
      ].map((r) => r.cardId),
    ),
  ];
  const t: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    await h.app.get(CatalogService).cardIdsWithSellable(ids);
    t.push(Math.round(performance.now() - t0));
  }
  const rows: any[] = (await call('')).body.rows;
  process.stdout.write(
    `REPARTO total=${Math.round(total / N)} ms\n${out.join('\n')}\nS7 cardIdsWithSellable(${ids.length} cartas) ms=${t.join(',')}\n` +
      `FORMA filas=${rows.length} vendidas=${rows.filter((r) => r.soldPieces > 0).length} deseos=${rows.filter((r) => r.wishlistCustomers > 0).length} busqueda=${rows.filter((r) => r.searchPeople > 0).length}\n`,
  );
}, 900_000);

it('p95 de 20 llamadas: lista ≤ 3 s, una fila ≤ 1 s', async () => {
  await call(''); // calentamiento
  const list = await timing('');
  const row = (await call('')).body.rows[0];
  const single = await timing(`?cardId=${row.cardId}&finish=${row.finish}`);
  const wishedRow = (await call('')).body.rows.find((r: any) => r.wishlistCustomers > 0);
  const wished = await timing(`?cardId=${wishedRow.cardId}&finish=${wishedRow.finish}`);
  process.stdout.write(`TIEMPOS lista=${JSON.stringify(list)}\nTIEMPOS fila-vendida=${JSON.stringify(single)}\nTIEMPOS fila-pedida=${JSON.stringify(wished)}\n`);
  expect(list.p95).toBeLessThanOrEqual(3000);
  expect(single.p95).toBeLessThanOrEqual(1000);
  expect(wished.p95).toBeLessThanOrEqual(1000);
}, 900_000);
