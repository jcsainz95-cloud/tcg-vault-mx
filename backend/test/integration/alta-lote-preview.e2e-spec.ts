/**
 * alta-lote-preview.e2e-spec.ts — §ALTA-LOTE (docs/API_CONTRACT_ALTA_LOTE.md, AL-17/18/19/29; criterios 1 a 4).
 * `POST /admin/inventory/items/batch/preview`: solo lectura. Postgres y HTTP reales.
 */
import { randomUUID } from 'crypto';
import IORedis from 'ioredis';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';

const RUN = `alp-${Date.now().toString(36)}`;
type Finish = 'normal' | 'reverse_holo' | 'holofoil';
type Version = Record<string, unknown> & { finish: string; language: string; pattern: { code: string } | null; stamp: { productId: number } | null; recentPurchaseDaysAgo: number | null };
interface Preview {
  aportacionPctDefault: number;
  cards: { cardId: string; inStore: number; versions?: Version[] }[];
  notFound: string[];
}
const MONEY_KEYS = ['previewPriceCents', 'buySuggestedCents', 'baseReferenceMxnCents'];

/** Todas las claves de un JSON, a cualquier profundidad. */
function keysDeep(v: unknown, out: string[] = []): string[] {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v != null && typeof v === 'object') for (const [k, x] of Object.entries(v)) (out.push(k), keysDeep(x, out));
  return out;
}

describe('§ALTA-LOTE — consulta para revisar (solo lectura)', () => {
  let h: E2EHarness;
  let admin: string;
  let operator: string;
  let customerId: string;
  let setId: string;
  let redis: IORedis;
  let n = 0;
  let pid = 910_000_000 + Math.floor(Math.random() * 1_000_000);
  const cardIds: string[] = [];
  const today = () => new Date(new Date().toISOString().slice(0, 10));

  async function card(o: { finishes?: Finish[]; price?: number | null; pattern?: number; stamped?: number } = {}): Promise<{ id: string; patternId: number | null; stampedId: number | null }> {
    n += 1;
    const finishes = o.finishes ?? ['normal'];
    const c = await h.prisma.card.create({
      data: { externalId: `${RUN}-${n}`, setId, name: `Lote ${RUN} ${n}`, number: String(n), rarity: 'Common', rarityCanonical: 'Common', availableFinishes: finishes },
    });
    cardIds.push(c.id);
    const ref = (finish: Finish, cents: number, cardProductId: string | null = null) =>
      h.prisma.priceReference.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish, cardProductId, source: 'tcgcsv_singles', priceMxnCents: cents, capturedDate: today() } });
    if (o.price !== null) for (const f of finishes) await ref(f, o.price ?? 10_000);
    let patternId: number | null = null;
    let stampedId: number | null = null;
    if (o.pattern != null) {
      patternId = pid += 1;
      const cp = await h.prisma.cardProduct.create({ data: { cardId: c.id, tcgplayerProductId: patternId, kind: 'variant', name: 'Poke Ball', finishes: ['reverse_holo'], pattern: 'poke_ball', patternLabel: 'Poke Ball' } });
      await ref('reverse_holo', o.pattern, cp.id);
    }
    if (o.stamped != null) {
      stampedId = pid += 1;
      const cp = await h.prisma.cardProduct.create({ data: { cardId: c.id, tcgplayerProductId: stampedId, kind: 'stamped', name: 'Liga', finishes: ['normal'], stampType: 'league' } });
      await ref('normal', o.stamped, cp.id);
    }
    return { id: c.id, patternId, stampedId };
  }

  async function piece(cardId: string, o: Record<string, unknown> = {}) {
    const [folio] = await h.prisma.nextFolios(1);
    return h.prisma.inventoryItem.create({
      data: { folio, cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal', language: 'en', ownerType: 'platform', status: 'in_stock', acquisitionType: 'compra', ...o } as never,
    });
  }

  const preview = (ids: string[], token = admin, detail: 'full' | 'stock' = 'full') => h.api<Preview>('POST', '/admin/inventory/items/batch/preview', { token, json: { cardIds: ids, detail } });

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    customerId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email } })).id;
    setId = (await h.prisma.cardSet.create({ data: { externalId: RUN, name: `Set ${RUN}` } })).id;
    redis = new IORedis(process.env.REDIS_URL!);
  }, 60_000);

  afterAll(async () => {
    if (h) {
      const where = { cardId: { in: cardIds } };
      await h.prisma.listingPrice.deleteMany({ where: { inventoryItem: where } });
      await h.prisma.inventoryItem.deleteMany({ where });
      await h.prisma.pendingPriceEntry.deleteMany({ where });
      await h.prisma.priceReference.deleteMany({ where });
      await h.prisma.cardProduct.deleteMany({ where });
      await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
      await h.prisma.cardSet.deleteMany({ where: { id: setId } });
      redis.disconnect();
      await h.close();
    }
  });

  it('criterio 1: 200 cartas en UNA respuesta, con versiones (patrón y liga incluidos), `inStore` y el MISMO decisor que `GET …/versions`', async () => {
    const special = await card({ finishes: ['normal', 'reverse_holo'], pattern: 90_000, stamped: 30_000 });
    const ids = [special.id];
    for (let i = 0; i < 199; i++) ids.push((await card({ price: i % 2 === 0 ? 10_000 : null })).id);
    await piece(special.id);
    const missing = randomUUID();
    const r = await preview(ids.slice(0, 199).concat(missing));
    expect(r.status).toBe(200);
    expect(r.body.notFound).toEqual([missing]);
    expect(r.body.cards.map((c) => c.cardId)).toEqual(ids.slice(0, 199));
    expect(r.body.aportacionPctDefault).toEqual(expect.any(Number));
    const all = await preview(ids);
    expect(all.body.cards).toHaveLength(200);
    expect(all.body.cards.every((c) => (c.versions?.length ?? 0) > 0)).toBe(true);
    const got = all.body.cards[0];
    expect(got.inStore).toBe(1);
    expect(got.versions!.filter((v) => v.pattern?.code === 'poke_ball').map((v) => v.language).sort()).toEqual(['en', 'es']);
    expect(got.versions!.some((v) => v.stamp?.productId === special.stampedId)).toBe(true);
    // Paridad: la consulta por lote dice, combinación a combinación, lo mismo que la de una carta.
    for (const id of [ids[0], ids[1], ids[2]]) {
      const one = await h.api<{ combos: Record<string, unknown>[] }>('GET', `/admin/inventory/cards/${id}/versions`, { token: admin });
      const expected = one.body.combos.map(({ baseReferenceMxnCents: _a, appliedMarketPct: _b, ...rest }) => ({ ...rest, recentPurchaseDaysAgo: null }));
      expect(all.body.cards.find((c) => c.cardId === id)!.versions).toEqual(expected);
    }
    // `detail:"stock"`: solo existencias.
    const stock = await preview(ids.slice(0, 2), admin, 'stock');
    expect(stock.body.cards).toEqual([
      { cardId: ids[0], inStore: 1 },
      { cardId: ids[1], inStore: 0 },
    ]);
  }, 120_000);

  it('criterio 1 (entrada): 201 cartas, repetidas o `detail` ajeno ⇒ 400; sin sesión ⇒ 401', async () => {
    const id = randomUUID();
    const post = (json: unknown, token: string | undefined = admin) => h.api('POST', '/admin/inventory/items/batch/preview', { token, json });
    expect((await post({ cardIds: Array.from({ length: 201 }, () => randomUUID()), detail: 'stock' })).status).toBe(400);
    expect((await post({ cardIds: [id, id], detail: 'stock' })).status).toBe(400);
    expect((await post({ cardIds: [], detail: 'stock' })).status).toBe(400);
    expect((await post({ cardIds: [id], detail: 'todo' })).status).toBe(400);
    expect((await post({ cardIds: [id] })).status).toBe(400);
    expect((await h.api('POST', '/admin/inventory/items/batch/preview', { json: { cardIds: [id], detail: 'stock' } })).status).toBe(401);
  });

  it('criterio 2: al operador no le llega NINGUNA clave de dinero (ni `null`); el súper-admin sí las recibe', async () => {
    const a = await card({ finishes: ['normal', 'reverse_holo'], pattern: 90_000, stamped: 30_000 });
    const b = await card({ price: null });
    const op = await preview([a.id, b.id], operator);
    expect(op.status).toBe(200);
    expect(op.body.cards[0].versions!.length).toBeGreaterThan(0);
    expect(keysDeep(op.body).filter((k) => MONEY_KEYS.includes(k) || /cents/i.test(k))).toEqual([]);
    const sa = await preview([a.id, b.id], admin);
    for (const v of sa.body.cards.flatMap((c) => c.versions!)) expect(Object.keys(v)).toEqual(expect.arrayContaining(['previewPriceCents', 'buySuggestedCents']));
    expect(sa.body.cards[0].versions![0].previewPriceCents).toEqual(expect.any(Number));
  });

  it('criterio 3: antes y después (con cartas sin precio) hay los mismos conteos de filas y de trabajos', async () => {
    const ids = [(await card({ price: null })).id, (await card({ price: null, finishes: ['holofoil'] })).id, (await card()).id];
    const snapshot = async () => {
      const tables = await h.prisma.$queryRaw<{ t: string }[]>`SELECT table_name::text AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`;
      const rows: Record<string, number> = {};
      for (const { t } of tables) rows[t] = Number((await h.prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${t}"`))[0].n);
      const jobs = (await redis.keys('bull:*')).filter((k) => !k.endsWith(':meta') && !k.includes('stalled')).sort();
      return { rows, jobs };
    };
    const before = await snapshot();
    expect(Object.keys(before.rows)).toContain('PendingPriceEntry');
    for (const token of [admin, operator]) {
      expect((await preview(ids, token, 'full')).status).toBe(200);
      expect((await preview(ids, token, 'stock')).status).toBe(200);
    }
    await new Promise((r) => setTimeout(r, 300));
    expect(await snapshot()).toEqual(before);
  });

  it('criterio 4: `inStore` no cuenta sellado ni piezas de cliente; «repetida» sale a 13 días y no a 15, ni con otro idioma o versión', async () => {
    const a = await card({ finishes: ['normal', 'reverse_holo'], stamped: 30_000, pattern: 90_000 });
    const days = (d: number) => new Date(Date.now() - d * 86_400_000 - 60_000);
    // Existencias: 1 raw + 1 gradeada de la tienda cuentan; sellado anclado, pieza de cliente y retirada no.
    await piece(a.id);
    await piece(a.id, { productType: 'graded', rawCondition: null, gradingCompany: 'PSA', gradeValue: '10' });
    await piece(a.id, { productType: 'sealed', rawCondition: null, acquisitionType: 'buylist' });
    await piece(a.id, { ownerType: 'customer', ownerUserId: customerId, status: 'in_custody', acquisitionType: 'buylist', finish: 'reverse_holo' });
    await piece(a.id, { status: 'withdrawn', acquisitionType: 'buylist', finish: 'reverse_holo' });
    const combo = (r: Preview, finish: string, language: string, productId: number | null = null) =>
      r.cards[0].versions!.find((v) => v.finish === finish && v.language === language && (v.stamp?.productId ?? (v.pattern ? a.patternId : null)) === productId)!;
    let r = (await preview([a.id])).body;
    expect(r.cards[0].inStore).toBe(2);
    expect(r.cards[0].versions!.every((v) => v.recentPurchaseDaysAgo === null)).toBe(true);

    await piece(a.id, { acquisitionType: 'buylist', createdAt: days(15) });
    await piece(a.id, { acquisitionType: 'buylist', finish: 'reverse_holo', language: 'es', createdAt: days(13) });
    await piece(a.id, { acquisitionType: 'buylist', cardProductId: a.stampedId, createdAt: days(2) });
    await piece(a.id, { acquisitionType: 'buylist', cardProductId: a.patternId, finish: 'reverse_holo', createdAt: days(5) });
    r = (await preview([a.id], operator)).body;
    expect(combo(r, 'normal', 'en').recentPurchaseDaysAgo).toBeNull(); // 15 días: fuera
    expect(combo(r, 'reverse_holo', 'es').recentPurchaseDaysAgo).toBe(13);
    expect(combo(r, 'reverse_holo', 'en').recentPurchaseDaysAgo).toBeNull(); // otro idioma
    expect(combo(r, 'normal', 'es').recentPurchaseDaysAgo).toBeNull(); // otro acabado
    expect(combo(r, 'normal', 'en', a.stampedId).recentPurchaseDaysAgo).toBe(2); // la liga no «contagia» a la normal
    expect(combo(r, 'reverse_holo', 'en', a.patternId).recentPurchaseDaysAgo).toBe(5);
    expect(combo(r, 'reverse_holo', 'es', a.patternId).recentPurchaseDaysAgo).toBeNull();

    await piece(a.id, { acquisitionType: 'buylist', createdAt: days(13) });
    r = (await preview([a.id])).body;
    expect(combo(r, 'normal', 'en').recentPurchaseDaysAgo).toBe(13);
  });
});
