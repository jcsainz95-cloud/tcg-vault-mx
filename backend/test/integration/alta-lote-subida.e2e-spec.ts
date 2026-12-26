/**
 * alta-lote-subida.e2e-spec.ts — §ALTA-LOTE (docs/API_CONTRACT_ALTA_LOTE.md, AL-16/21/22/23/24/25/30/31/32; criterios 5 a 9, 19 y 21):
 * `POST /admin/inventory/items/batch`, `GET …/batch/:batchKey` y el job `batch-publish-retry`. Postgres y HTTP reales.
 */
import { randomUUID } from 'crypto';
import { HttpStatus } from '@nestjs/common';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { InventoryService } from '../../src/modules/inventory/inventory.service';
import { SchedulerService } from '../../src/jobs/scheduler.service';
import { BusinessException } from '../../src/common/business.exception';
import { linePublication, PiecePublicationState, UnpublishedReason } from '../../src/modules/inventory/batch-publication';

const RUN = `als-${Date.now().toString(36)}`;
type Ok = {
  index: number;
  ok: true;
  folios: string[];
  inventoryItemIds: string[];
  acquisitionCostCents?: number;
  published: boolean;
  publishedCount: number;
  unpublishedReason: string | null;
};
interface Batch {
  batchKey: string;
  idempotentReplay: boolean;
  summary: { requested: number; createdItems: number; failedLines: number };
  results: Ok[];
}

describe('§ALTA-LOTE — la subida dice la verdad y se reintenta sola', () => {
  let h: E2EHarness;
  let admin: string;
  let operator: string;
  let svc: InventoryService;
  let setId: string;
  let n = 0;
  const cardIds: string[] = [];
  const keys: string[] = [];
  let prevFloor: { valueJson: unknown } | null = null;

  async function card(price: number | null = 10_000): Promise<string> {
    n += 1;
    const c = await h.prisma.card.create({
      data: { externalId: `${RUN}-${n}`, setId, name: `Subida ${RUN} ${n}`, number: String(n), rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal'] },
    });
    cardIds.push(c.id);
    if (price != null) {
      await h.prisma.priceReference.create({
        data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'tcgcsv_singles', priceMxnCents: price, capturedDate: new Date(new Date().toISOString().slice(0, 10)) },
      });
    }
    return c.id;
  }
  const buy = (cardId: string, o: Record<string, unknown> = {}) => ({ cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal', acquisitionType: 'compra', acquisitionCostCents: 1_000, ...o });
  const give = (cardId: string, o: Record<string, unknown> = {}) => ({ cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal', acquisitionType: 'aportacion_en_especie', acquisitionPct: 70, ...o });
  const newKey = () => {
    const k = randomUUID();
    keys.push(k);
    return k;
  };
  const post = (batchKey: string, items: unknown[], token = admin, extra: Record<string, unknown> = {}) =>
    h.api<Batch>('POST', '/admin/inventory/items/batch', { token, json: { batchKey, items, ...extra } });
  /** AL-30: lo que manda la página nueva en cada tanda. */
  const REJECT = { onBodyMismatch: 'reject' };
  const get = (batchKey: string, token = admin) => h.api<Batch>('GET', `/admin/inventory/items/batch/${batchKey}`, { token });
  const statusOf = async (id: string) => (await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id } })).status;
  const pieces = (ids: string[]) => h.prisma.inventoryItem.count({ where: { cardId: { in: ids } } });
  const stored = async (k: string) => (await h.prisma.inventoryBatch.findUniqueOrThrow({ where: { id: k } })).resultJson as { publishPending?: boolean; publication?: Record<string, string>; bodyHash?: string };
  const age = (k: string, ms: number) => h.prisma.inventoryBatch.update({ where: { id: k }, data: { createdAt: new Date(Date.now() - ms) } });
  /** «Retirada a mano»: vuelve a `in_stock` y conserva `firstListedAt`, como deja la pieza el back-office. */
  const retire = (id: string) => h.prisma.inventoryItem.update({ where: { id }, data: { status: 'in_stock' } });
  const job = () => svc.retryBatchPublications();

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    svc = h.app.get(InventoryService);
    setId = (await h.prisma.cardSet.create({ data: { externalId: RUN, name: `Set ${RUN}` } })).id;
    prevFloor = await h.prisma.configSetting.findUnique({ where: { key: 'cost_floor_mode' } });
  }, 60_000);

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    if (h) {
      if (prevFloor) await h.prisma.configSetting.update({ where: { key: 'cost_floor_mode' }, data: { valueJson: prevFloor.valueJson as never } });
      else await h.prisma.configSetting.deleteMany({ where: { key: 'cost_floor_mode' } });
      const where = { cardId: { in: cardIds } };
      const ids = (await h.prisma.inventoryItem.findMany({ where, select: { id: true } })).map((i) => i.id);
      await h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: ids } } });
      await h.prisma.costFloorPiece.deleteMany({ where: { pieceId: { in: ids } } });
      await h.prisma.inventoryMovement.deleteMany({ where: { itemId: { in: ids } } });
      await h.prisma.inventoryItem.deleteMany({ where });
      await h.prisma.inventoryBatch.deleteMany({ where: { id: { in: keys } } });
      await h.prisma.pendingPriceEntry.deleteMany({ where });
      await h.prisma.priceReference.deleteMany({ where });
      await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
      await h.prisma.cardSet.deleteMany({ where: { id: setId } });
      await h.close();
    }
  });

  it('criterio 5 (AL-21/22): mismo `batchKey` y cuerpo ⇒ 0 piezas nuevas y el mismo `published`; cuerpo distinto con `onBodyMismatch:"reject"` ⇒ 409', async () => {
    const [a, b] = [await card(), await card()];
    const key = newKey();
    const items = [buy(a, { qty: 2 }), buy(b)];
    const first = await post(key, items, admin, REJECT);
    expect(first.status).toBe(200);
    expect(first.body.results.map((r) => [r.published, r.publishedCount, r.unpublishedReason])).toEqual([
      [true, 2, null],
      [true, 1, null],
    ]);
    expect((await stored(key)).bodyHash).toMatch(/^[0-9a-f]{64}$/);
    const again = await post(key, items, admin, REJECT);
    expect(again.status).toBe(200);
    expect(again.body.idempotentReplay).toBe(true);
    expect(again.body.results).toEqual(first.body.results);
    expect(await pieces([a, b])).toBe(3);
    for (const other of [[buy(a, { qty: 3 }), buy(b)], [buy(a, { qty: 2, acquisitionCostCents: 1_001 }), buy(b)], [buy(b), buy(a, { qty: 2 })]]) {
      const r = await post(key, other, admin, REJECT);
      expect([r.status, (r.body as any).error?.code]).toEqual([409, 'IDEMPOTENCY_CONFLICT']);
    }
    expect(await pieces([a, b])).toBe(3);
    // La repetición LEE el estado actual y ⛔ no publica: la pieza retirada a mano sigue retirada.
    const id = first.body.results[1].inventoryItemIds[0];
    await retire(id);
    const after = await post(key, items);
    expect(after.body.results[1]).toMatchObject({ published: false, publishedCount: 0, unpublishedReason: 'removed' });
    expect(await statusOf(id)).toBe('in_stock');
    // Lote viejo sin huella: repite como siempre aunque el cuerpo cambie.
    const { bodyHash: _h, ...legacy } = await stored(key);
    await h.prisma.inventoryBatch.update({ where: { id: key }, data: { resultJson: legacy as never } });
    const old = await post(key, [buy(a)], admin, REJECT);
    expect([old.status, old.body.idempotentReplay]).toEqual([200, true]);
    expect(await pieces([a, b])).toBe(3);
  });

  it('criterio 19 (AL-30): mismo `batchKey`, cuerpo distinto SIN `onBodyMismatch` ⇒ 200 repetición y 0 piezas nuevas', async () => {
    const [a, b] = [await card(), await card()];
    const key = newKey();
    const items = [buy(a, { qty: 2 }), buy(b)];
    const first = await post(key, items);
    expect(first.status).toBe(200);
    for (const other of [[buy(a, { qty: 3 }), buy(b)], [buy(a, { qty: 2, acquisitionCostCents: 1_001 }), buy(b)], [buy(b), buy(a, { qty: 2 })]]) {
      const r = await post(key, other);
      expect([r.status, r.body.idempotentReplay]).toEqual([200, true]);
      expect(r.body.results).toEqual(first.body.results);
    }
    expect(await pieces([a, b])).toBe(3);
    // El campo NO entra en la huella: llave estrenada sin él se repite con él (y al revés) sin 409.
    const same = await post(key, items, admin, REJECT);
    expect([same.status, same.body.idempotentReplay]).toEqual([200, true]);
  });

  it('criterio 19 (AL-16/30): el operador que repite con `compra` una llave de aportación NO recibe el costo', async () => {
    const [a, b] = [await card(), await card()];
    const key = newKey();
    expect((await post(key, [give(a), buy(b, { acquisitionCostCents: 1_234 })], operator)).status).toBe(200);
    const again = await post(key, [buy(a), give(b)], operator);
    expect([again.status, again.body.idempotentReplay]).toEqual([200, true]);
    expect(again.body.results[0]).not.toHaveProperty('acquisitionCostCents');
    // Y al revés: la línea que se GUARDÓ como compra conserva el costo que él tecleó, diga lo que diga el cuerpo nuevo.
    expect(again.body.results[1].acquisitionCostCents).toBe(1_234);
    expect(await pieces([a, b])).toBe(2);
  });

  it('AL-30: en la repetición, si las piezas no se pueden leer, el costo se omite (diga lo que diga el cuerpo)', async () => {
    const a = await card();
    const key = newKey();
    expect((await post(key, [give(a)], operator)).status).toBe(200);
    jest.spyOn(svc as any, 'pieceStates').mockRejectedValue(new Error('sin lectura'));
    const again = await post(key, [buy(a)], operator);
    const got = await get(key, operator);
    for (const res of [again, got]) {
      expect(res.status).toBe(200);
      expect(res.body.results[0]).not.toHaveProperty('acquisitionCostCents');
    }
  });

  it('AL-30: `onBodyMismatch` con otro valor ⇒ 400, 0 piezas y la llave libre', async () => {
    const a = await card();
    const key = newKey();
    for (const value of ['replace', 'REJECT', '', null, true]) {
      const r = await post(key, [buy(a)], admin, { onBodyMismatch: value });
      expect([value, r.status, (r.body as any).error?.code]).toEqual([value, 400, 'VALIDATION_ERROR']);
    }
    expect(await pieces([a])).toBe(0);
    expect(await h.prisma.inventoryBatch.findUnique({ where: { id: key } })).toBeNull();
  });

  it('criterio 21 (AL-32): retirada a mano ⇒ `removed`, antes que el precio y que lo que anote el job', async () => {
    const [a, b] = [await card(), await card(null)];
    const key = newKey();
    // La publicación muere tras el commit: hay marca y ningún resultado.
    jest.spyOn(svc as any, 'publishCreated').mockResolvedValueOnce([]);
    const first = await post(key, [buy(a), buy(b)]);
    jest.restoreAllMocks();
    const [idA, idB] = first.body.results.map((x) => x.inventoryItemIds[0]);
    // Ambas salieron a la venta y alguien las retiró; la de B, además, hoy no tiene precio.
    await h.prisma.inventoryItem.updateMany({ where: { id: { in: [idA, idB] } }, data: { status: 'in_stock', firstListedAt: new Date() } });
    const removed = { published: false, publishedCount: 0, unpublishedReason: 'removed' };
    const before = await get(key);
    expect(before.body.results).toEqual([expect.objectContaining(removed), expect.objectContaining(removed)]);
    await age(key, 3 * 60_000);
    await job();
    expect((await stored(key)).publication).toMatchObject({ [idA]: 'not_publishable', [idB]: 'not_publishable' });
    const after = await get(key);
    expect(after.body.results).toEqual([expect.objectContaining(removed), expect.objectContaining(removed)]);
    expect([await statusOf(idA), await statusOf(idB)]).toEqual(['in_stock', 'in_stock']);
  });

  it('criterio 21 (AL-32): `lost`, `damaged` y `withdrawn` ⇒ `removed`; vendida sigue «a la venta»; nunca publicable sigue `not_publishable`', async () => {
    const a = await card();
    const key = newKey();
    const first = await post(key, [buy(a), buy(a), buy(a), buy(a), buy(a, { qty: 2 })]);
    const ids = first.body.results.map((x) => x.inventoryItemIds[0]);
    for (const [i, status] of (['lost', 'damaged', 'withdrawn', 'reserved'] as const).entries()) {
      await h.prisma.inventoryItem.update({ where: { id: ids[i] }, data: { status } });
    }
    const got = await get(key);
    expect(got.body.results.map((x) => [x.published, x.unpublishedReason])).toEqual([
      [false, 'removed'],
      [false, 'removed'],
      [false, 'removed'],
      [true, null],
      [true, null],
    ]);
    // Declarada no publicable y que NUNCA salió a la venta.
    const b = await card();
    const key2 = newKey();
    jest.spyOn(svc as any, 'publishCreated').mockImplementationOnce(async (...args: any[]) =>
      (args[0] as string[]).map((inventoryItemId) => ({ inventoryItemId, outcome: 'not_publishable', missing: [] })),
    );
    const never = await post(key2, [buy(b)]);
    expect(never.body.results[0]).toMatchObject({ published: false, unpublishedReason: 'not_publishable' });
  });

  it('AL-32: el motivo de la línea va `price_pending` > `cost_floor` > `removed` > `not_publishable` > `busy_retry` > `pending`', () => {
    const order: UnpublishedReason[] = ['price_pending', 'cost_floor', 'removed', 'not_publishable', 'busy_retry', 'pending'];
    order.slice(0, -1).forEach((winner, i) => {
      const pair = [order[i + 1], winner];
      const states = new Map<string, PiecePublicationState>(pair.map((reason, k) => [String(k), { reason, contribution: false }]));
      expect([pair, linePublication(['0', '1'], states).unpublishedReason]).toEqual([pair, winner]);
    });
  });

  it('criterio 6 (AL-22): una compra sin precio ⇒ esa línea `price_pending`, las demás `published:true`', async () => {
    const [a, b, c] = [await card(), await card(null), await card()];
    const r = await post(newKey(), [buy(a), buy(b, { qty: 2 }), buy(c)]);
    expect(r.body.results.map((x) => [x.ok, x.published, x.publishedCount, x.unpublishedReason])).toEqual([
      [true, true, 1, null],
      [true, false, 0, 'price_pending'],
      [true, true, 1, null],
    ]);
  });

  it('AL-22: una pieza que el freno por costo oculta queda `listed` pero NO se dice «a la venta» (`cost_floor`)', async () => {
    await h.prisma.configSetting.upsert({ where: { key: 'cost_floor_mode' }, create: { key: 'cost_floor_mode', valueJson: 'on' }, update: { valueJson: 'on' } });
    const a = await card(500);
    const r = await post(newKey(), [buy(a, { acquisitionCostCents: 999_900 })]);
    const [line] = r.body.results;
    expect(await statusOf(line.inventoryItemIds[0])).toBe('listed');
    expect((await h.api('GET', `/catalog/listings/${line.inventoryItemIds[0]}`)).status).toBe(404);
    expect(line).toMatchObject({ published: false, publishedCount: 0, unpublishedReason: 'cost_floor' });
    await h.prisma.configSetting.update({ where: { key: 'cost_floor_mode' }, data: { valueJson: 'shadow' } });
  });

  it('criterio 7 (AL-23): la publicación muere tras el commit ⇒ el job las publica en UNA corrida, entre 2 min y 24 h', async () => {
    const a = await card();
    const key = newKey();
    jest.spyOn(svc as any, 'publishCreated').mockResolvedValueOnce([]);
    const r = await post(key, [buy(a, { qty: 3 })]);
    const ids = r.body.results[0].inventoryItemIds;
    expect(r.body.results[0]).toMatchObject({ published: false, publishedCount: 0, unpublishedReason: 'pending' });
    expect((await stored(key)).publishPending).toBe(true);
    jest.restoreAllMocks();
    await job(); // recién creado: aún puede estar publicando la petición
    expect(await statusOf(ids[0])).toBe('in_stock');
    await age(key, 25 * 3600_000); // pasadas 24 h queda en «Listas para publicar»
    await job();
    expect(await statusOf(ids[0])).toBe('in_stock');
    await age(key, 3 * 60_000);
    await h.app.get(SchedulerService).process({ name: 'batch-publish-retry' });
    for (const id of ids) expect(await statusOf(id)).toBe('listed');
    expect((await stored(key)).publishPending).toBeUndefined();
    expect((await get(key)).body.results[0]).toMatchObject({ published: true, publishedCount: 3, unpublishedReason: null });
  });

  it('criterio 7 (AL-23): con B en `busy_retry` el job publica B; A, publicada y retirada a mano, sigue retirada; sin marca no toca nada', async () => {
    const [a, b, done] = [await card(), await card(), await card()];
    const doneKey = newKey();
    const doneId = (await post(doneKey, [buy(done)])).body.results[0].inventoryItemIds[0];
    expect((await stored(doneKey)).publishPending).toBeUndefined();
    await retire(doneId);

    const key = newKey();
    const real = (svc as any).claimListed.bind(svc);
    jest.spyOn(svc as any, 'claimListed').mockImplementation(async (...args: any[]) => {
      if (args[0].cardId === b) throw new BusinessException('BUSY_TRY_AGAIN', HttpStatus.SERVICE_UNAVAILABLE, 'busy');
      return real(...args);
    });
    const r = await post(key, [buy(a), buy(b)]);
    jest.restoreAllMocks();
    const [idA, idB] = r.body.results.map((x) => x.inventoryItemIds[0]);
    expect(r.body.results[1]).toMatchObject({ published: false, unpublishedReason: 'busy_retry' });
    expect((await stored(key)).publishPending).toBe(true);
    await retire(idA);
    await age(key, 3 * 60_000);
    await age(doneKey, 3 * 60_000);
    await job();
    expect(await statusOf(idB)).toBe('listed');
    expect(await statusOf(idA)).toBe('in_stock');
    expect(await statusOf(doneId)).toBe('in_stock');
    expect((await stored(key)).publishPending).toBeUndefined();
  });

  it('AL-23: la app REAL inyecta el inventario en el planificador', async () => {
    const scheduler = h.app.get(SchedulerService) as unknown as { inventory?: InventoryService };
    expect(scheduler.inventory).toBe(svc);
  });

  it('criterio 8 (AL-25): ubicación inexistente ⇒ 422 `LOCATION_NOT_FOUND` con `index`, 0 piezas y la llave libre', async () => {
    const [a, b] = [await card(), await card()];
    const key = newKey();
    const r = await post(key, [buy(a), buy(b, { locationId: randomUUID() })]);
    expect(r.status).toBe(422);
    expect((r.body as any).error).toMatchObject({ code: 'LOCATION_NOT_FOUND', details: { index: 1 } });
    expect(await pieces([a, b])).toBe(0);
    expect(await h.prisma.inventoryBatch.findUnique({ where: { id: key } })).toBeNull();
    const ok = await post(key, [buy(a), buy(b)]);
    expect([ok.status, ok.body.summary.createdItems]).toEqual([200, 2]);
  });

  it('criterio 9 (AL-16/24): al operador no le llega el costo de una aportación (alta, repetición y GET); GET de lote ajeno ⇒ 404', async () => {
    const [a, b] = [await card(), await card()];
    const key = newKey();
    const items = [give(a), buy(b, { acquisitionCostCents: 1_234 })];
    const first = await post(key, items, operator);
    const again = await post(key, items, operator);
    const got = await get(key, operator);
    for (const res of [first, again, got]) {
      expect(res.status).toBe(200);
      expect(res.body.results[0]).not.toHaveProperty('acquisitionCostCents');
      expect(res.body.results[1].acquisitionCostCents).toBe(1_234); // lo que él mismo tecleó
    }
    expect(got.body).toEqual(again.body);
    const sa = await get(key, admin);
    expect(sa.body.results[0].acquisitionCostCents).toBe(7_000);
    // El lote del súper-admin es ajeno para el operador; uno inexistente responde igual.
    const theirs = newKey();
    await post(theirs, [buy(await card())], admin);
    for (const k of [theirs, randomUUID()]) {
      const res = await get(k, operator);
      expect([res.status, (res.body as any).error.code]).toEqual([404, 'NOT_FOUND']);
    }
    expect((await h.api('GET', `/admin/inventory/items/batch/${key}`)).status).toBe(401);
    // Un lote de OTRO tipo no se sirve por aquí.
    const otherKind = newKey();
    await h.prisma.inventoryBatch.create({ data: { id: otherKind, actorUserId: 'x', kind: 'publish_all', requested: 0, createdItems: 0, failedLines: 0, resultJson: {} } });
    expect((await get(otherKind, admin)).status).toBe(404);
  });

  it('AL-24 con un lote POR FOTO: el operador no recibe el costo (70 % del mercado) por el GET, ni `published` (FT-23)', async () => {
    const a = await card();
    const key = newKey();
    const line = { cardId: a, productType: 'raw', rawCondition: 'NM', finish: 'normal', source: 'photo' };
    expect((await post(key, [line], operator)).status).toBe(200);
    const got = await get(key, operator);
    expect(got.body).toMatchObject({ idempotentReplay: true, alreadyApplied: true });
    expect(got.body.results[0]).not.toHaveProperty('acquisitionCostCents');
    expect(got.body.results[0]).not.toHaveProperty('published');
    // AL-31 (criterio 21): ni la repetición del POST ni el GET traen NINGUNA de las tres claves.
    const again = await post(key, [line], operator);
    for (const res of [again, got]) {
      expect(res.status).toBe(200);
      for (const k of ['published', 'publishedCount', 'unpublishedReason']) expect(res.body.results[0]).not.toHaveProperty(k);
    }
    expect((await get(key, admin)).body.results[0].acquisitionCostCents).toBe(7_000);
  });

  it('doble envío simultáneo con la misma llave ⇒ N piezas', async () => {
    const [a, b] = [await card(), await card()];
    const key = newKey();
    const items = [buy(a, { qty: 5 }), buy(b, { qty: 5 })];
    const [x, y] = await Promise.all([post(key, items), post(key, items)]);
    expect([x.status, y.status]).toEqual([200, 200]);
    expect([x.body.idempotentReplay, y.body.idempotentReplay].sort()).toEqual([false, true]);
    expect(await pieces([a, b])).toBe(10);
  });

  it('el job a la vez que la subida del mismo lote ⇒ ninguna pieza se publica dos veces', async () => {
    const a = await card();
    const key = newKey();
    // La petición ya LEYÓ sus piezas (`in_stock`) y se detiene antes del primer candado; el job (lote envejecido) publica las 8 y
    // entonces la petición sigue con su lectura vieja. Es el cruce en el que sin candado cada pieza se publicaría dos veces.
    const real = (svc as any).claimListed.bind(svc);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let entered!: () => void;
    const inside = new Promise<void>((r) => (entered = r));
    let first = true;
    const claims = jest.spyOn(svc as any, 'claimListed').mockImplementation(async (...args: any[]) => {
      if (first) {
        first = false;
        entered();
        await gate;
      }
      return real(...args);
    });
    const sending = post(key, [buy(a, { qty: 8 })]);
    await inside;
    await age(key, 3 * 60_000);
    expect(await job()).toMatchObject({ published: 8 });
    release();
    const r = await sending;
    const ids = r.body.results[0].inventoryItemIds;
    const settled = await Promise.allSettled(claims.mock.results.map((c) => c.value as Promise<void>));
    expect(settled.filter((s) => s.status === 'fulfilled')).toHaveLength(8);
    const rows = await h.prisma.inventoryItem.findMany({ where: { id: { in: ids } } });
    expect(rows.every((i) => i.status === 'listed')).toBe(true);
    expect(r.body.results[0]).toMatchObject({ published: true, publishedCount: 8 });
    expect((await stored(key)).publishPending).toBeUndefined();
    expect(Object.values((await stored(key)).publication!)).toEqual(Array(8).fill('published'));
  });
});
