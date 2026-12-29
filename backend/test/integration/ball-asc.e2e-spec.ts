/**
 * ball-asc.e2e-spec.ts — §BALL-ASC (docs/API_CONTRACT_BALL.md, criterios 4-8 lado servidor) contra la app REAL y Postgres real.
 * Casilla derivada `patternReverseOnly` (solo M1), `reverseNormal` en `…/versions` y baja rápida por versión (`versionKey`).
 */
import { createWshWorld, WshWorld } from './helpers/wishlist-db';

jest.setTimeout(240_000);

let w: WshWorld;
let pid = 770_000_000 + Math.floor(Math.random() * 9_000_000);
type Finish = 'normal' | 'reverse_holo' | 'holofoil';

const admin = (url: string) => w.h.api('GET', url, { token: w.adminToken });
const cellOf = (body: any, id: string) => body.cells.find((c: any) => c.cardId === id);
const binder = async (cardId: string) => cellOf((await admin(`/admin/inventory/master-sets/${w.setId}`)).body, cardId);
const remove = (json: Record<string, unknown>) =>
  w.h.api<any>('POST', '/admin/inventory/items/bulk-remove', { token: w.adminToken, json: { reason: 'error_captura', note: 'ball-asc', quantity: 1, ...json } });
const statusOf = async (id: string) => (await w.h.prisma.inventoryItem.findUniqueOrThrow({ where: { id } })).status;
const statuses = (ids: string[]) => Promise.all(ids.map(statusOf));
const put = (cardId: string, o: Record<string, unknown> = {}) => w.piece(cardId, { status: 'in_stock', listCents: null, ...o });
const keyOf = async (itemId: string): Promise<string> => (await admin(`/admin/inventory/items/${itemId}`)).body.version.key;

/** Producto de patrón (con precio de mercado propio) o de liga. */
async function product(cardId: string, pattern: string | null) {
  const extId = (pid += 1);
  const cp = await w.h.prisma.cardProduct.create({
    data: pattern
      ? { cardId, tcgplayerProductId: extId, kind: 'variant', name: `P ${extId}`, finishes: ['holofoil'], pattern, patternLabel: pattern }
      : { cardId, tcgplayerProductId: extId, kind: 'stamped', name: `L ${extId}`, finishes: ['normal'], stampType: 'league', sourceGroupId: 1539 },
  });
  if (pattern) {
    await w.h.prisma.priceReference.create({
      data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', cardProductId: cp.id, source: 'tcgcsv_singles', priceMxnCents: 9000, capturedDate: new Date(new Date().toISOString().slice(0, 10)) },
    });
  }
  return extId;
}
const card = (finishes: Finish[]) => w.card({ finishes });

beforeAll(async () => { w = await createWshWorld(); });
afterAll(async () => { await w?.close(); });

describe('A/B — `patternReverseOnly` y `reverseNormal`', () => {
  it('solo carta con patrón y sin reverse normal; la liga no cuenta como patrón; `versions.reverseNormal`', async () => {
    const asc = await card(['holofoil']);
    await product(asc.id, 'poke_ball');
    await product(asc.id, 'master_ball');
    const pre = await card(['normal', 'reverse_holo']);
    await product(pre.id, 'poke_ball');
    const plain = await card(['holofoil']);
    await product(plain.id, null);

    expect((await binder(asc.id)).patternReverseOnly).toBe(true);
    expect('patternReverseOnly' in (await binder(pre.id))).toBe(false);
    expect('patternReverseOnly' in (await binder(plain.id))).toBe(false);
    for (const [c, expected] of [[asc, false], [pre, true], [plain, false]] as const) {
      expect((await admin(`/admin/inventory/cards/${c.id}/versions`)).body.reverseNormal).toBe(expected);
    }
  });

  it('criterio 4: alta EN+ES del patrón no mueve nada de la celda ni del índice; ausente en bóvedas y cliente', async () => {
    const c = await card(['holofoil']);
    await product(c.id, 'poke_ball');
    const owner = await w.customer();
    await put(c.id, { finish: 'holofoil', ownerType: 'customer', ownerUserId: owner.id });
    const shelf = (await w.h.prisma.vaultLocation.findFirst({ where: { zone: 'platform_stock', isActive: true } }))?.id;
    const index = async () => (await admin('/admin/inventory/master-sets?pageSize=100')).body.data ?? (await admin('/admin/inventory/master-sets?pageSize=100')).body.items;
    const rowOf = async () => JSON.stringify((await index()).find((r: any) => (r.set?.id ?? r.setId) === w.setId));
    const frozen = async () => {
      const x = await binder(c.id);
      return { variants: x.variants.map((v: any) => [v.finish, v.count, v.covered]), expected: x.expectedVariantCount, covered: x.coveredVariantCount, total: x.totalCount, finishes: x.availableFinishes, display: x.displayFinishes, counts: x.countsByFinish };
    };
    const before = await frozen();
    const rowBefore = await rowOf();
    expect(rowBefore).toBeDefined();

    for (const language of ['en', 'es']) {
      const r = await w.h.api('POST', '/admin/inventory/items', {
        token: w.adminToken,
        json: { productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: 1234, locationId: shelf, cardId: c.id, finish: 'reverse_holo', language, pattern: 'poke_ball' },
      });
      expect(r.status).toBe(201);
    }

    expect(await frozen()).toEqual(before);
    const x = await binder(c.id);
    expect(x.patternReverseOnly).toBe(true);
    expect(x.versionsByFinish.reverse_holo.total).toBe(2);
    // Índice M1: el «x de y» y el % que pinta la pantalla son los de VARIANTES (`MasterSetIndex.tsx`). `totalPieces`,
    // `distinctCardsOwned` y `completionPct` (por carta) cuentan cualquier pieza desde antes de §BALL-ASC y no se tocan aquí.
    const shown = (s: string) => { const o = JSON.parse(s); return [o.catalogCardCount, o.catalogVariantCount, o.distinctVariantsOwned, o.variantCompletionPct]; };
    expect(shown(await rowOf())).toEqual(shown(rowBefore));

    const viaAdmin = await admin(`/admin/vaults/${owner.id}/master-sets/${w.setId}`);
    expect(viaAdmin.status).toBe(200);
    expect('patternReverseOnly' in cellOf(viaAdmin.body, c.id)).toBe(false);
    const own = await w.h.api('GET', `/vault/master-sets/${w.setId}`, { token: owner.token });
    expect(own.status).toBe(200);
    expect('patternReverseOnly' in cellOf(own.body, c.id)).toBe(false);
  });
});

describe('C — baja rápida por versión', () => {
  it('criterio 5: EN + ES sin `versionKey` ⇒ 422 y 0 bajas; elegir ES deja la inglesa (más antigua)', async () => {
    const c = await card(['holofoil']);
    const p = await product(c.id, 'poke_ball');
    const en = await put(c.id, { finish: 'reverse_holo', cardProductId: p });
    const es = await put(c.id, { finish: 'reverse_holo', cardProductId: p, language: 'es' });
    expect([await keyOf(en), await keyOf(es)]).toEqual(['en.poke_ball', 'es.poke_ball']);

    const batchKey = `asc-choice-${w.run}`;
    const r = await remove({ cardId: c.id, finish: 'reverse_holo', batchKey });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('VERSION_CHOICE_REQUIRED');
    expect(r.body.error.details.versions.map((v: any) => [v.version.key, v.version.language, v.version.pattern?.code, v.available])).toEqual([
      ['en.poke_ball', 'en', 'poke_ball', 1],
      ['es.poke_ball', 'es', 'poke_ball', 1],
    ]);
    expect(await statuses([en, es])).toEqual(['in_stock', 'in_stock']);
    expect(await w.h.prisma.inventoryBatch.findUnique({ where: { id: batchKey } })).toBeNull();

    const ok = await remove({ cardId: c.id, finish: 'reverse_holo', versionKey: 'es.poke_ball', batchKey });
    expect(ok.status).toBe(200);
    expect(ok.body.inventoryItemIds).toEqual([es]);
    expect(await statuses([en, es])).toEqual(['in_stock', 'withdrawn']);
  });

  it('criterio 6: dos patrones; y reverse normal + liga + español — cada baja se lleva solo lo elegido', async () => {
    const c = await card(['holofoil']);
    const poke = await product(c.id, 'poke_ball');
    const master = await product(c.id, 'master_ball');
    const a = await put(c.id, { finish: 'reverse_holo', cardProductId: poke });
    const b = await put(c.id, { finish: 'reverse_holo', cardProductId: master });
    expect((await remove({ cardId: c.id, finish: 'reverse_holo', versionKey: 'en.master_ball' })).body.inventoryItemIds).toEqual([b]);
    expect(await statuses([a, b])).toEqual(['in_stock', 'withdrawn']);

    const d = await card(['reverse_holo']);
    const lg = await product(d.id, null);
    const normal = await put(d.id, { finish: 'reverse_holo' });
    const league = await put(d.id, { finish: 'reverse_holo', cardProductId: lg });
    const es = await put(d.id, { finish: 'reverse_holo', language: 'es' });
    const keys = [await keyOf(normal), await keyOf(league), await keyOf(es)];
    expect(keys).toEqual(['en', `en.${lg}`, 'es']);
    for (const [versionKey, id] of [[`en.${lg}`, league], ['es', es], ['en', normal]] as const) {
      const r = await remove({ cardId: d.id, finish: 'reverse_holo', versionKey });
      expect(r.body.inventoryItemIds).toEqual([id]);
    }
  });

  it('criterio 7: una sola versión sin `versionKey` responde como antes (in_stock antes que listed, FIFO)', async () => {
    const c = await card(['normal']);
    const listed = await put(c.id, { status: 'listed' });
    const old = await put(c.id);
    const young = await put(c.id);
    const r = await remove({ cardId: c.id, finish: 'normal', quantity: 2 });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ removed: 2, requested: 2, toStatus: 'withdrawn', idempotentReplay: false });
    expect(r.body.inventoryItemIds).toEqual([old, young]);
    expect(await statusOf(listed)).toBe('listed');
    const over = await remove({ cardId: c.id, finish: 'normal', quantity: 2 });
    expect(over.body.error).toMatchObject({ code: 'INSUFFICIENT_STOCK', details: { available: 1, requested: 2 } });
  });

  it('criterio 8: `available` de ESA versión, replay del mismo `batchKey`, sealed ⇒ 400, clave > 60 ⇒ 400', async () => {
    const c = await card(['normal']);
    const en1 = await put(c.id);
    const en2 = await put(c.id);
    const es = await put(c.id, { language: 'es' });
    const over = await remove({ cardId: c.id, finish: 'normal', versionKey: 'es', quantity: 2 });
    expect(over.body.error).toMatchObject({ code: 'INSUFFICIENT_STOCK', details: { available: 1, requested: 2 } });
    expect(await statuses([en1, en2, es])).toEqual(['in_stock', 'in_stock', 'in_stock']);

    const batchKey = `asc-replay-${w.run}`;
    const first = await remove({ cardId: c.id, finish: 'normal', versionKey: 'en', batchKey });
    const again = await remove({ cardId: c.id, finish: 'normal', versionKey: 'en', batchKey });
    expect(again.body).toEqual({ ...first.body, idempotentReplay: true });
    expect(await statuses([en1, en2])).toEqual(['withdrawn', 'in_stock']);

    for (const json of [{ versionKey: 'en', productType: 'sealed' }, { versionKey: 'e'.repeat(61) }]) {
      const r = await remove({ cardId: c.id, finish: 'normal', ...json });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('criterio 8: 2 bajas concurrentes de la última pieza, 20 rondas ⇒ siempre una sola gana', async () => {
    const c = await card(['normal']);
    let good = 0;
    for (let i = 0; i < 20; i++) {
      const id = await put(c.id, { language: 'es' });
      const rs = await Promise.all([0, 1].map(() => remove({ cardId: c.id, finish: 'normal', versionKey: 'es' })));
      const adjustments = await w.h.prisma.inventoryAdjustment.count({ where: { inventoryItemId: id } });
      if (rs.filter((r) => r.status === 200).length === 1 && rs.filter((r) => r.status === 422).length === 1 && adjustments === 1) good += 1;
    }
    console.log(`[§BALL-ASC] concurrencia: ${good}/20`);
    expect(good).toBe(20);
  });

  it('reclasificación concurrente entre la lectura y la escritura ⇒ 422 ITEM_NOT_ADJUSTABLE, nada se baja', async () => {
    const c = await card(['normal']);
    const id = await put(c.id);
    let pending!: ReturnType<typeof remove>;
    await w.h.prisma.$transaction(
      async (tx) => {
        await tx.inventoryItem.update({ where: { id }, data: { language: 'es' } }); // toma el candado de la fila
        pending = remove({ cardId: c.id, finish: 'normal', versionKey: 'en' });
        await new Promise((r) => setTimeout(r, 1500)); // la baja lee `en` y queda esperando el candado
      },
      { timeout: 15_000 },
    );
    const r = await pending;
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('ITEM_NOT_ADJUSTABLE');
    expect(await statusOf(id)).toBe('in_stock');
    expect(await w.h.prisma.inventoryAdjustment.count({ where: { inventoryItemId: id } })).toBe(0);
  });
});
