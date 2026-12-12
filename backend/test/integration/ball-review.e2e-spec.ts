/**
 * ball-review.e2e-spec.ts — §BALL §5 (docs/API_CONTRACT_BALL.md) contra Postgres REAL y la app por HTTP: BALL-15 (authz + alcance de la lista),
 * BALL-16 (reclasificar: auditoría, precio, idempotencia, bloqueo, carrera). Propiedad: backend.
 */
import { randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { flushStockChanges } from '../../src/modules/pricing/stock-change';

jest.setTimeout(180_000);

describe('E2E — §BALL revisión y reclasificación de piezas', () => {
  let h: E2EHarness;
  let admin: string;
  let operator: string;
  let customer: string;
  let customerId = '';
  let lp: ListingPriceService;
  const run = randomUUID().slice(0, 8);
  const cardIds: string[] = [];
  let setId = '';
  let plainSetId = '';
  let setCode = ''; // `ptcgoCode ?? externalId` (CB-2: el filtro es por código, no por uuid)
  let plainSetCode = '';
  let seq = 0;
  let pid = 810_000_000 + Math.floor(Math.random() * 80_000_000);
  const today = () => new Date(new Date().toISOString().slice(0, 10));
  const err = (r: { body: unknown }) => (r.body as { error: { code: string; details?: Record<string, any> } }).error;
  const list = (qs = '', token = admin) => h.api<any>('GET', `/admin/inventory/pattern-review?setCode=${setCode}${qs}`, { token });
  const set = (id: string, json: Record<string, unknown>, token = admin) => h.api<any>('POST', `/admin/inventory/items/${id}/pattern`, { token, json });

  async function card(n: string, inSet: string, withPatterns: boolean) {
    const c = await h.prisma.card.create({
      data: { externalId: `brev-${run}-${n}`, setId: inSet, name: `Noctowl ${run} ${n}`, number: n, rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal', 'reverse_holo'], tcgplayerId: String((pid += 10)) },
    });
    cardIds.push(c.id);
    const mk = async (name: string, kind: 'set_base' | 'variant', cents: Record<string, number>, pattern?: string) => {
      const cp = await h.prisma.cardProduct.create({ data: { cardId: c.id, tcgplayerProductId: (pid += 1), kind, name, finishes: Object.keys(cents) as ('holofoil')[], ...(pattern ? { pattern, patternLabel: name } : {}) } });
      for (const [finish, v] of Object.entries(cents)) {
        await h.prisma.priceReference.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: finish as 'holofoil', cardProductId: cp.id, source: 'tcgcsv_singles', priceMxnCents: v, priceUsdCents: null, capturedDate: today() } });
      }
      return cp;
    };
    await mk('Noctowl', 'set_base', { normal: 300, reverse_holo: 380 });
    const poke = withPatterns ? await mk('Noctowl (Poke Ball Pattern)', 'variant', { holofoil: 6000 }, 'poke_ball') : null;
    const master = withPatterns ? await mk('Noctowl (Master Ball Pattern)', 'variant', { holofoil: 16000 }, 'master_ball') : null;
    return { id: c.id, poke, master };
  }
  async function piece(cardId: string, o: { finish?: 'reverse_holo' | 'holofoil' | 'normal'; status?: string; owner?: 'platform' | 'customer' } = {}) {
    return h.prisma.inventoryItem.create({
      data: {
        folio: `BRV-${run}-${(seq += 1)}`, cardId, productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: 100,
        finish: o.finish ?? 'reverse_holo', status: (o.status ?? 'in_stock') as 'in_stock', ownerType: o.owner ?? 'platform', ...(o.owner === 'customer' ? { ownerUserId: customerId } : {}),
      } as any,
    });
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    customer = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    customerId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email } })).id;
    lp = h.app.get(ListingPriceService);
    const sRev = await h.prisma.cardSet.create({ data: { externalId: `brev-${run}`, name: `Set Rev ${run}`, ptcgoCode: `R${run.slice(0, 3).toUpperCase()}` } });
    const sPlain = await h.prisma.cardSet.create({ data: { externalId: `brevp-${run}`, name: `Set Plain ${run}` } });
    [setId, plainSetId] = [sRev.id, sPlain.id];
    [setCode, plainSetCode] = [sRev.ptcgoCode as string, sPlain.externalId];
  });

  afterAll(async () => {
    if (h) {
      await lp?.idle();
      const items = (await h.prisma.inventoryItem.findMany({ where: { cardId: { in: cardIds } }, select: { id: true } })).map((i) => i.id);
      await h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: items } } });
      await h.prisma.inventoryMovement.deleteMany({ where: { itemId: { in: items } } });
      await h.prisma.auditLog.deleteMany({ where: { entityId: { in: items } } });
      await h.prisma.inventoryItem.deleteMany({ where: { id: { in: items } } });
      await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.cardProduct.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
      await h.prisma.cardSet.deleteMany({ where: { id: { in: [setId, plainSetId] } } });
      await h.close();
    }
  });

  let A: Awaited<ReturnType<typeof card>>;
  const ids: Record<string, string> = {};

  it('BALL-15: la lista es solo de super_admin (operador 403, cliente 403, anónimo 401) y trae SOLO piezas de plataforma de sets con patrones; las de clientes se cuentan aparte', async () => {
    A = await card('1', setId, true);
    const P = await card('2', plainSetId, false); // set sin patrones
    ids.rev = (await piece(A.id)).id; // reverse (entra)
    ids.holo = (await piece(A.id, { finish: 'holofoil' })).id; // «Holofoil disfrazado» (entra)
    ids.listed = (await piece(A.id, { status: 'listed' })).id; // listed (entra)
    ids.sold = (await piece(A.id, { status: 'delivered' })).id; // terminal (NO)
    ids.cust = (await piece(A.id, { owner: 'customer' })).id; // cliente (NO; se cuenta)
    ids.plain = (await piece(P.id)).id; // set sin patrones (NO)
    expect((await h.api('GET', '/admin/inventory/pattern-review', { token: operator })).status).toBe(403);
    expect((await h.api('GET', '/admin/inventory/pattern-review', { token: customer })).status).toBe(403);
    expect((await h.api('GET', '/admin/inventory/pattern-review', { token: '' })).status).toBe(401);
    for (const t of [operator, customer]) expect((await set(ids.rev, { pattern: 'poke_ball', expectedCardProductId: null }, t)).status).toBe(403);
    const r = await list();
    expect(r.status).toBe(200);
    const got = new Set((r.body.items as { itemId: string }[]).map((i) => i.itemId));
    expect([...got].sort()).toEqual([ids.rev, ids.holo, ids.listed].sort());
    expect(r.body.totals.total).toBe(3);
    expect(Object.values(r.body.totals.bySet)).toEqual([3]);
    // CB-2: `setCode` = `ptcgoCode ?? externalId` (la misma clave de `totals.bySet`); un uuid ya no filtra y una forma inválida es 422
    expect(Object.keys(r.body.totals.bySet)).toEqual([setCode]);
    const byPlain = await h.api<any>('GET', `/admin/inventory/pattern-review?setCode=${plainSetCode}`, { token: admin });
    expect([byPlain.status, byPlain.body.items.length]).toEqual([200, 0]); // set con externalId y sin patrones
    const byUuid = await h.api<any>('GET', `/admin/inventory/pattern-review?setCode=${setId}`, { token: admin });
    expect([byUuid.status, byUuid.body.items.length]).toEqual([200, 0]);
    expect((await h.api('GET', '/admin/inventory/pattern-review?setCode=a%20b', { token: admin })).status).toBe(422);
    expect(r.body.customerOwnedExcluded).toBe(1);
    // BALL-21: la forma exacta de §5 (lista, fila y opción)
    expect(Object.keys(r.body).sort()).toEqual(['customerOwnedExcluded', 'items', 'nextCursor', 'totals']);
    expect(Object.keys(r.body.items[0]).sort()).toEqual(['cardId', 'finish', 'folio', 'itemId', 'language', 'name', 'number', 'options', 'reason', 'reverseNormal', 'setCode', 'status', 'unitPriceCents']);
    expect(Object.keys(r.body.items[0].options[0]).sort()).toEqual(['cardProductId', 'pattern', 'salePriceCents']);
    expect((r.body.items as any[]).every((i) => i.setCode === setCode)).toBe(true);
    const row = (r.body.items as any[]).find((i) => i.itemId === ids.holo);
    expect(row.reason).toBe('disguised_holofoil');
    expect((r.body.items as any[]).find((i) => i.itemId === ids.rev).reason).toBe('reverse_in_pattern_set');
    expect(row.options.map((o: any) => [o.pattern.code, o.salePriceCents > 16000 || o.pattern.code === 'poke_ball' ? 'ok' : 'bad']).sort()).toEqual([['master_ball', 'ok'], ['poke_ball', 'ok']]);
    const sale = Object.fromEntries(row.options.map((o: any) => [o.pattern.code, o.salePriceCents]));
    expect(sale.master_ball).toBeGreaterThan(sale.poke_ball); // precio de VENTA (con IVA y curva), no el mercado (16000 / 6000)
    expect(sale.poke_ball).not.toBe(6000);
    // paginación: limit=2 ⇒ cursor; `listed` primero
    const p1 = await list('&limit=2');
    expect(p1.body.items.length).toBe(2);
    expect(p1.body.items[0].itemId).toBe(ids.listed);
    expect(p1.body.nextCursor).not.toBeNull();
    expect((await list('&limit=101')).status).toBe(422);
    // pieza de un cliente: 422
    const cp = await set(ids.cust, { pattern: 'poke_ball', expectedCardProductId: null });
    expect([cp.status, err(cp).code]).toEqual([422, 'CUSTOMER_PIECE']);
  });

  it('BALL-16: reclasificar — cardProductId/finish nuevos, 1 auditoría con de/a, precio = el del producto; doble clic ⇒ 1 auditoría; STALE; PATTERN_NOT_FOUND; sale de la lista', async () => {
    const bad = await set(ids.rev, { pattern: 'great_ball', expectedCardProductId: null });
    expect([bad.status, err(bad).code]).toEqual([422, 'PATTERN_NOT_FOUND']);
    const stale = await set(ids.rev, { pattern: 'poke_ball', expectedCardProductId: 123 });
    expect([stale.status, err(stale).code]).toEqual([409, 'STALE']);
    const reqs = [set(ids.rev, { pattern: 'poke_ball', expectedCardProductId: null }), set(ids.rev, { pattern: 'poke_ball', expectedCardProductId: null })];
    const [a, b] = await Promise.all(reqs);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await h.prisma.auditLog.count({ where: { action: 'inventory.pattern_set', entityId: ids.rev } })).toBe(1);
    const row = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: ids.rev } });
    expect([row.cardProductId, row.finish, row.folio]).toEqual([A.poke!.tcgplayerProductId, 'reverse_holo', a.body.folio]);
    const ok = a.body.unitPriceCents != null ? a.body : b.body; // la 2.ª llamada (noop) puede responder antes del recálculo
    await flushStockChanges(); // el aviso durable del SKU viejo corre en el worker: se espera a que termine antes de leer la fila
    await lp.idle();
    expect(ok.to).toEqual({ cardProductId: A.poke!.tcgplayerProductId, finish: 'reverse_holo' });
    // precio publicado = el del producto (no el de la reverse base de 380): la fila vigente lleva `|pattern:poke_ball`
    const lpRow = await h.prisma.listingPrice.findUnique({ where: { inventoryItemId: ids.rev } });
    expect(lpRow?.variantKey.endsWith('|pattern:poke_ball')).toBe(true);
    expect(lpRow?.unitPriceCents).toBeGreaterThan(380);
    expect(ok.unitPriceCents).toBe(lpRow?.unitPriceCents);
    const audit = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'inventory.pattern_set', entityId: ids.rev } });
    const after = audit.after as Record<string, unknown>;
    expect([after.fromProductId, after.toProductId, after.fromFinish, after.toFinish, after.toPriceCents, after.actorId != null]).toEqual([null, A.poke!.tcgplayerProductId, 'reverse_holo', 'reverse_holo', lpRow?.unitPriceCents, true]);
    expect(JSON.stringify(audit)).not.toMatch(/@/); // sin PII (ni correos)
    expect((await list()).body.items.some((i: any) => i.itemId === ids.rev)).toBe(false);
    // la reversa (I1, CB-14): `{revert:true}`; `pattern:null` sobre pieza con producto ⇒ 422 USE_REVERT
    const useRev = await set(ids.rev, { pattern: null, expectedCardProductId: A.poke!.tcgplayerProductId, confirmNormal: true });
    expect([useRev.status, err(useRev).code]).toEqual([422, 'USE_REVERT']);
    const back = await set(ids.rev, { revert: true, expectedCardProductId: A.poke!.tcgplayerProductId });
    expect([back.status, back.body.to.cardProductId, back.body.to.finish]).toEqual([200, null, 'reverse_holo']);
    expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: ids.rev } })).cardProductId).toBeNull();
  });

  it('BALL-16: «es reverse normal» solo audita y saca la pieza; `null` sin confirmNormal ⇒ 422; pieza reservada o con pedido ⇒ 409 ITEM_LOCKED', async () => {
    const noConfirm = await set(ids.listed, { pattern: null, expectedCardProductId: null });
    expect(noConfirm.status).toBe(422);
    const n1 = await set(ids.listed, { pattern: null, expectedCardProductId: null, confirmNormal: true });
    expect([n1.status, n1.body.to.cardProductId]).toEqual([200, null]);
    const n2 = await set(ids.listed, { pattern: null, expectedCardProductId: null, confirmNormal: true });
    expect(n2.status).toBe(200);
    expect(await h.prisma.auditLog.count({ where: { action: 'inventory.pattern_reviewed', entityId: ids.listed } })).toBe(1);
    expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: ids.listed } })).finish).toBe('reverse_holo');
    // reservada
    const rsv = await piece(A.id, { status: 'reserved' });
    const lockedRes = await set(rsv.id, { pattern: 'poke_ball', expectedCardProductId: null });
    // una reservada ni siquiera es candidata, pero la ruta directa debe rechazarla igual
    expect([lockedRes.status, err(lockedRes).code]).toEqual([409, 'ITEM_LOCKED']);
    expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: rsv.id } })).cardProductId).toBeNull();
  });

  it('BALL-16: carrera con reserva 20 veces (k/N): nunca se pierde la consistencia — 200 ⇒ pieza reclasificada con 1 auditoría; 409 ⇒ pieza intacta y 0 auditorías', async () => {
    let ok = 0;
    const N = 20;
    for (let i = 0; i < N; i++) {
      const it = await piece(A.id);
      const [r, rsv] = await Promise.all([
        set(it.id, { pattern: 'master_ball', expectedCardProductId: null }),
        h.prisma.inventoryItem.updateMany({ where: { id: it.id, status: 'in_stock' }, data: { status: 'reserved' } }),
      ]);
      const row = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: it.id } });
      const audits = await h.prisma.auditLog.count({ where: { action: 'inventory.pattern_set', entityId: it.id } });
      if (r.status === 200 && audits === 1 && row.cardProductId === A.master!.tcgplayerProductId) ok += 1;
      else if (r.status === 409 && audits === 0 && row.cardProductId === null && rsv.count === 1) ok += 1;
    }
    expect(`${ok}/${N}`).toBe(`${N}/${N}`);
  });
});
