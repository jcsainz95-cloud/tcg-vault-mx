/**
 * photo-pattern-cost.e2e-spec.ts — §FOTO-PATRON-COSTO (API_CONTRACT_FOTO: «costo de compra prellenado al 70 % del mercado de esa
 * versión»; API_CONTRACT_BALL: «precio de la versión = mercado de SU producto»). La pantalla manda el patrón SOLO por su código
 * (`pattern`, sin `cardProductId`): el costo y el tope del súper-admin se miden contra el mercado de ESE patrón, nunca contra el de
 * la reverse normal. Postgres REAL, HTTP real. Alta por lote con `source: 'photo'`; no hay lector de fotos en juego.
 */
import { randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';

const PREFIX = `fpc-${Date.now().toString(36)}`;
const REVERSE_NORMAL_CENTS = 1_000;
const PATTERN_CENTS = 8_220;

interface World {
  cardId: string;
  productId: number;
}

describe('§FOTO-PATRON-COSTO — alta por foto de un patrón mandado por su código', () => {
  let h: E2EHarness;
  let admin: string;
  let operator: string;
  let setId: string;
  let pid = 600_000_000 + Math.floor(Math.random() * 90_000_000);
  let n = 0;
  const cardIds: string[] = [];
  const batchKeys: string[] = [];

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    setId = (await h.prisma.cardSet.create({ data: { externalId: PREFIX, name: 'Patron Set', printedTotal: 165 } })).id;
  });

  // Solo filas PROPIAS: `photo.e2e-spec` cuenta la auditoría del operador en la misma base.
  afterAll(async () => {
    if (!h) return;
    const items = await h.prisma.inventoryItem.findMany({ where: { cardId: { in: cardIds } }, select: { id: true, folio: true } });
    const ids = items.map((i) => i.id);
    await h.prisma.auditLog.deleteMany({
      where: { action: { in: ['inventory.photo_create', 'inventory.photo_cost_ignored'] }, entityId: { in: items.map((i) => i.folio) } },
    });
    await h.prisma.inventoryMovement.deleteMany({ where: { itemId: { in: ids } } });
    await h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: ids } } }).catch(() => undefined);
    await h.prisma.inventoryItem.deleteMany({ where: { id: { in: ids } } });
    await h.prisma.inventoryBatch.deleteMany({ where: { id: { in: batchKeys } } });
    await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.cardProduct.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
    await h.prisma.cardSet.deleteMany({ where: { id: setId } });
    await h.close();
  });

  /** Carta con reverse normal (1000) y holofoil (1000) + el patrón Poké Ball con SU mercado (`null` ⇒ sin mercado). */
  async function world(patternCents: number | null = PATTERN_CENTS): Promise<World> {
    n += 1;
    const card = await h.prisma.card.create({
      data: { externalId: `${PREFIX}-${n}`, setId, name: `Patron ${n}`, number: String(n), availableFinishes: ['reverse_holo', 'holofoil'], rarity: 'Rare Holo' },
    });
    cardIds.push(card.id);
    const ref = { cardId: card.id, productType: 'raw' as const, gradeKey: 'raw:NM', source: 'tcgcsv_singles' as const, capturedDate: new Date(), refKind: 'market' as const };
    for (const finish of ['reverse_holo', 'holofoil'] as const) await h.prisma.priceReference.create({ data: { ...ref, finish, priceMxnCents: REVERSE_NORMAL_CENTS } });
    const productId = (pid += 1);
    const cp = await h.prisma.cardProduct.create({
      data: { cardId: card.id, tcgplayerProductId: productId, kind: 'variant', pattern: 'poke_ball', patternLabel: 'Poke Ball Pattern', name: 'Poke Ball', finishes: ['holofoil'] },
    });
    if (patternCents != null) await h.prisma.priceReference.create({ data: { ...ref, cardProductId: cp.id, finish: 'holofoil', priceMxnCents: patternCents } });
    return { cardId: card.id, productId };
  }

  const line = (w: World, extra: Record<string, unknown>) => ({
    source: 'photo', productType: 'raw', acquisitionType: 'compra', cardId: w.cardId, finish: 'reverse_holo', language: 'en', rawCondition: 'NM', ...extra,
  });
  const byCode = (w: World, extra: Record<string, unknown> = {}) => line(w, { pattern: 'poke_ball', ...extra });
  const byId = (w: World, extra: Record<string, unknown> = {}) => line(w, { cardProductId: w.productId, ...extra });

  function confirm(token: string, item: Record<string, unknown>) {
    const batchKey = randomUUID();
    batchKeys.push(batchKey);
    return h.api<{ results?: { ok: boolean; error?: { code: string } }[]; error?: { code: string; details?: Record<string, unknown> } }>(
      'POST', '/admin/inventory/items/batch', { token, json: { batchKey, items: [item] } },
    );
  }
  const costsOf = async (w: World) =>
    (await h.prisma.inventoryItem.findMany({ where: { cardId: w.cardId }, select: { acquisitionCostCents: true } })).map((p) => p.acquisitionCostCents);

  async function costAfter(token: string, make: (w: World) => Record<string, unknown>) {
    const w = await world();
    const r = await confirm(token, make(w));
    expect([r.status, r.body.results?.[0]?.ok]).toEqual([200, true]);
    return costsOf(w);
  }

  it('1a: operador — por código anota lo mismo que por `cardProductId`: 70 % del mercado del patrón (5754)', async () => {
    expect({ code: await costAfter(operator, byCode), id: await costAfter(operator, byId) }).toEqual({ code: [5_754], id: [5_754] });
  });

  it('1b: súper-admin que no teclea costo — por código y por `cardProductId`: 5754', async () => {
    expect({ code: await costAfter(admin, byCode), id: await costAfter(admin, byId) }).toEqual({ code: [5_754], id: [5_754] });
  });

  it('2a: súper-admin que teclea el 70 % del patrón (5754) — pasa (sin `COST_ABOVE_MARKET`)', async () => {
    expect(await costAfter(admin, (w) => byCode(w, { acquisitionCostCents: 5_754 }))).toEqual([5_754]);
  });

  it('2b: el tope es el mercado del PATRÓN: 8221 ⇒ rechazo con `marketCents: 8220`; 8220 ⇒ pasa', async () => {
    const w = await world();
    const above = await confirm(admin, byCode(w, { acquisitionCostCents: 8_221 }));
    expect([above.status, above.body.error?.code, above.body.error?.details]).toEqual([400, 'COST_ABOVE_MARKET', { index: 0, marketCents: PATTERN_CENTS }]);
    expect(await costsOf(w)).toEqual([]);
    expect((await confirm(admin, byCode(w, { acquisitionCostCents: PATTERN_CENTS }))).status).toBe(200);
    expect(await costsOf(w)).toEqual([PATTERN_CENTS]);
  });

  it('3: patrón sin mercado — por código igual que por `cardProductId`: 422 `PHOTO_MARKET_UNAVAILABLE`, 0 piezas', async () => {
    for (const token of [operator, admin]) {
      for (const make of [byId, byCode]) {
        const w = await world(null);
        const r = await confirm(token, make(w));
        expect([r.status, r.body.error?.code, r.body.error?.details]).toEqual([422, 'PHOTO_MARKET_UNAVAILABLE', { index: 0 }]);
        expect(await costsOf(w)).toEqual([]);
      }
    }
  });

  it('4a: reverse normal (`pattern: null`) sigue con SU mercado: 700', async () => {
    expect(await costAfter(operator, (w) => line(w, { pattern: null }))).toEqual([700]);
  });

  it('4b: código inexistente o acabado equivocado ⇒ el error de la línea de siempre y 0 piezas', async () => {
    for (const [extra, code] of [
      [{ pattern: 'no_existe' }, 'PATTERN_NOT_FOUND'],
      [{ pattern: 'poke_ball', finish: 'holofoil' }, 'PATTERN_FINISH_MISMATCH'],
    ] as const) {
      const w = await world();
      const r = await confirm(operator, line(w, extra));
      expect([r.status, r.body.results?.[0]?.ok, r.body.results?.[0]?.error?.code]).toEqual([200, false, code]);
      expect(await costsOf(w)).toEqual([]);
    }
  });
});
