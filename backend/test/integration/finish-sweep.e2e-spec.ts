/**
 * finish-sweep.e2e-spec.ts — §ACABADO-CORRIGE (DECISIONES.md) contra Postgres REAL y la app por HTTP. Propiedad: backend.
 * CA-1 (caso Genesect-EX: carta de un solo acabado holofoil, pieza «normal») · CA-2 (≥ 3 acabados únicos) · CA-3 (exclusiones; pedido,
 * envío y disputa por pieza están en card-link-repair-gates) · CA-4 idempotencia · CA-5 no toca precios · CA-6 concurrencia ·
 * CA-7 `sync-status.finishSweep` · dial y tope manual. Cartas propias (`fsw-<run>`), limpiadas al final.
 */
import { randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { FinishSweepService, DIAL_FINISH_SWEEP, FINISH_SWEEP_CURSOR_KEY } from '../../src/modules/catalog/finish-sweep.service';

jest.setTimeout(120_000);

describe('E2E — §ACABADO-CORRIGE barrido diario de acabados', () => {
  let h: E2EHarness;
  let sweep: FinishSweepService;
  let admin: string;
  const run = randomUUID().slice(0, 8);
  const setIds: string[] = [];
  const cardIds: string[] = [];
  const itemIds: string[] = [];
  let setId: string;

  const reset = async () => {
    await h.prisma.configSetting.deleteMany({ where: { key: { in: [FINISH_SWEEP_CURSOR_KEY, DIAL_FINISH_SWEEP] } } });
    await h.prisma.auditLog.deleteMany({ where: { action: 'catalog.finish_sweep' } });
  };
  async function mkCard(n: number, finishes: string[], name = `Genesect-EX ${n}`) {
    const c = await h.prisma.card.create({ data: { externalId: `fsw-${run}-${n}`, setId, name, number: String(n), availableFinishes: finishes as never } });
    cardIds.push(c.id);
    return c.id;
  }
  async function mkItem(cardId: string, over: Record<string, unknown> = {}) {
    const loc = (await h.prisma.vaultLocation.findFirst({ where: { zone: 'platform_stock', isActive: true } }))?.id ?? null;
    const it = await h.prisma.inventoryItem.create({
      data: {
        folio: `FSW-${run}-${itemIds.length}`, cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal', ownerType: 'platform', status: 'listed',
        acquisitionType: 'compra', acquisitionCostCents: 5000, firstListedAt: new Date(), locationId: loc, ...over,
      } as never,
    });
    itemIds.push(it.id);
    return it.id;
  }
  const finishOf = async (id: string) => (await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id }, select: { finish: true } })).finish;
  const pieceAudits = (ids: string[]) => h.prisma.auditLog.count({ where: { action: 'inventory.finish_corrected', entityId: { in: ids } } });
  const priceTables = async () => ({
    cp: await h.prisma.cardProduct.count(),
    pr: await h.prisma.priceReference.count(),
    ov: await h.prisma.priceReference.count({ where: { refKind: 'manual' as never } }).catch(() => -1),
  });
  const reasons = (r: { excluded: { reason: string; count: number }[] }) => Object.fromEntries(r.excluded.map((e) => [e.reason, e.count]));

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    sweep = h.app.get(FinishSweepService);
    setId = (await h.prisma.cardSet.create({ data: { externalId: `fsw-${run}`, name: `Sweep ${run}` } })).id;
    setIds.push(setId);
  });
  afterAll(async () => {
    if (h) {
      await h.prisma.inventoryMovement.deleteMany({ where: { itemId: { in: itemIds } } });
      await h.prisma.orderItem.deleteMany({ where: { inventoryItemId: { in: itemIds } } });
      await h.prisma.inventoryItem.deleteMany({ where: { id: { in: itemIds } } });
      await h.prisma.cardProduct.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
      await h.prisma.cardSet.deleteMany({ where: { id: { in: setIds } } });
      await h.prisma.order.deleteMany({ where: { orderNumber: { startsWith: `FSW-${run}` } } });
      await reset();
      await h.close();
    }
  });

  it('CA-1/2/4/5/7: Genesect-EX (holofoil único, pieza normal) y otros 2 acabados únicos se corrigen; 2.ª corrida = 0 escrituras; sin tocar precios; sync-status.finishSweep', async () => {
    await reset();
    const genesect = await mkCard(11, ['holofoil']);
    const rev = await mkCard(12, ['reverse_holo']);
    const normalOnly = await mkCard(13, ['normal']);
    const a = await mkItem(genesect); // normal en carta solo holofoil
    const b = await mkItem(rev);
    const c = await mkItem(normalOnly, { finish: 'holofoil' });
    const ok = await mkItem(genesect, { finish: 'holofoil' }); // ya correcta: no es candidata
    const tablesBefore = await priceTables();
    const r1 = (await sweep.run('manual', null)) as any;
    expect(r1.skipped).toBeUndefined();
    expect(await finishOf(a)).toBe('holofoil');
    expect(await finishOf(b)).toBe('reverse_holo');
    expect(await finishOf(c)).toBe('normal');
    expect(await finishOf(ok)).toBe('holofoil');
    const rows = await h.prisma.auditLog.findMany({ where: { action: 'inventory.finish_corrected', entityId: { in: [a, b, c, ok] } } });
    expect(rows).toHaveLength(3);
    expect(rows.find((x) => x.entityId === a)).toMatchObject({ before: { finish: 'normal' }, after: { finish: 'holofoil', cardId: genesect, trigger: 'finish_sweep' } });
    expect(await h.prisma.auditLog.count({ where: { action: 'catalog.finish_sweep' } })).toBe(1);
    // CA-5: ninguna tabla de precio cambia de tamaño.
    expect(await priceTables()).toEqual(tablesBefore);
    // CA-7
    expect(r1.corrected).toBeGreaterThanOrEqual(3);
    expect(r1.corrected + r1.excluded.reduce((n: number, e: { count: number }) => n + e.count, 0)).toBe(r1.evaluated);
    const st = await h.api<any>('GET', '/admin/catalog/sync-status', { token: admin });
    expect(st.status).toBe(200);
    expect(st.body.finishSweep).toMatchObject({ evaluated: r1.evaluated, corrected: r1.corrected });
    expect(typeof st.body.finishSweep.lastRunAt).toBe('string');
    expect(st.body.finishSweep.examples.length).toBeLessThanOrEqual(20);
    expect(st.body.finishSweep.examples.find((e: any) => e.itemId === a)).toMatchObject({ cardName: 'Genesect-EX 11', from: 'normal', to: 'holofoil', outcome: 'corrected' });
    expect(JSON.stringify(st.body.finishSweep)).not.toMatch(/email|token|secret/i);
    // CA-4: idempotencia (cursor limpio ⇒ la corrida vuelve a recorrer todo).
    const auditsBefore = await h.prisma.auditLog.count({ where: { action: 'inventory.finish_corrected' } });
    await h.prisma.configSetting.deleteMany({ where: { key: FINISH_SWEEP_CURSOR_KEY } });
    await h.prisma.auditLog.deleteMany({ where: { action: 'catalog.finish_sweep' } }); // libera el tope manual
    const r2 = (await sweep.run('manual', null)) as any;
    expect(r2.corrected).toBe(0);
    expect(await h.prisma.auditLog.count({ where: { action: 'inventory.finish_corrected' } })).toBe(auditsBefore);
    expect(await pieceAudits([a, b, c])).toBe(3);
  });

  it('CA-3: bóveda de cliente, movimiento de dinero, pedido, estado, primera edición, enlace de liga y carta de 2 acabados NO se tocan y cuentan con su motivo', async () => {
    await reset();
    const holo = await mkCard(21, ['holofoil']);
    const first = await mkCard(22, ['first_edition_holofoil']);
    const two = await mkCard(23, ['holofoil', 'reverse_holo']);
    const buyer = await h.prisma.user.findFirstOrThrow({ where: { email: E2E_USERS.customer.email } });
    const vault = await mkItem(holo, { ownerType: 'customer', ownerUserId: buyer.id, ownershipStatus: 'pending', status: 'in_stock' });
    const moved = await mkItem(holo);
    await h.prisma.inventoryMovement.create({ data: { itemId: moved, reason: 'sale', fromStatus: 'listed', toStatus: 'listed' } });
    const sold = await mkItem(holo, { status: 'withdrawn' });
    const firstItem = await mkItem(first);
    const twoItem = await mkItem(two);
    const linked = await mkItem(holo);
    const cp = await h.prisma.cardProduct.create({ data: { cardId: holo, tcgplayerProductId: 880_000_000 + (parseInt(run.slice(0, 4), 16) % 100_000), kind: 'set_base', name: 'fsw', finishes: ['holofoil'] } });
    await h.prisma.inventoryItem.update({ where: { id: linked }, data: { cardProductId: cp.tcgplayerProductId } });
    const ordered = await mkItem(holo);
    const order = await h.prisma.order.create({
      data: { userId: buyer.id, orderNumber: `FSW-${run}-o`, fulfillmentMode: 'vault', status: 'settled', settledAt: new Date(), paymentMethodLast4: '4242', subtotalCents: 3000, processingFeeCents: 100, ivaCents: 0, totalCents: 3100, priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_ON_TOP' },
    });
    await h.prisma.orderItem.create({ data: { orderId: order.id, inventoryItemId: ordered, cardSnapshot: { name: 'x' }, unitPriceCents: 1000 } });
    const r = (await sweep.run('manual', null)) as any;
    for (const id of [vault, moved, sold, firstItem, twoItem, linked, ordered]) expect(await finishOf(id)).toBe('normal');
    expect(await pieceAudits([vault, moved, sold, firstItem, twoItem, linked, ordered])).toBe(0);
    const got = reasons(r);
    expect(got.customer_vault).toBeGreaterThanOrEqual(1);
    expect(got['movement:sale']).toBeGreaterThanOrEqual(1);
    expect(got.status).toBeGreaterThanOrEqual(1);
    expect(got.first_edition_review).toBeGreaterThanOrEqual(1);
    expect(got.order).toBeGreaterThanOrEqual(1);
    expect(got.ambiguous_finishes).toBeUndefined(); // 2 acabados: ni siquiera es candidata
    expect(r.corrected + r.excluded.reduce((n: number, e: { count: number }) => n + e.count, 0)).toBe(r.evaluated);
  });

  it('CA-6: una pieza que sale de «corregible» entre la lectura y la escritura no se corrige (`changed_concurrently`)', async () => {
    await reset();
    const card = await mkCard(31, ['holofoil']);
    const item = await mkItem(card);
    const orig = h.prisma.inventoryMovement.findMany.bind(h.prisma.inventoryMovement);
    const spy = jest.spyOn(h.prisma.inventoryMovement, 'findMany').mockImplementationOnce((async (...args: any[]) => {
      await h.prisma.inventoryItem.update({ where: { id: item }, data: { status: 'reserved' } }); // la «venta concurrente»
      return (orig as any)(...args);
    }) as never);
    try {
      const r = (await sweep.run('manual', null)) as any;
      expect(await finishOf(item)).toBe('normal');
      expect(reasons(r).changed_concurrently).toBe(1);
      expect(await pieceAudits([item])).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });

  it('dial finish_sweep_enabled=false ⇒ no corre; tope manual 1/10 min ⇒ 429; solo super_admin', async () => {
    await reset();
    const card = await mkCard(41, ['holofoil']);
    const item = await mkItem(card);
    await h.prisma.configSetting.create({ data: { key: DIAL_FINISH_SWEEP, valueJson: false } });
    expect(await sweep.run('daily')).toEqual({ skipped: 'disabled' });
    expect(await finishOf(item)).toBe('normal');
    await h.prisma.configSetting.delete({ where: { key: DIAL_FINISH_SWEEP } });
    const cust = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    expect((await h.api<any>('POST', '/admin/catalog/finish-sweep', { token: cust })).status).toBe(403);
    const first = await h.api<any>('POST', '/admin/catalog/finish-sweep', { token: admin });
    expect(first.status).toBe(200);
    expect(await finishOf(item)).toBe('holofoil');
    const again = await h.api<any>('POST', '/admin/catalog/finish-sweep', { token: admin });
    expect(again.status).toBe(429);
  });
});
