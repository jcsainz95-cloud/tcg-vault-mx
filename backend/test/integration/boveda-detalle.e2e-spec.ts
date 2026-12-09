/**
 * boveda-detalle.e2e-spec.ts — §BOVEDA-DETALLE (docs/API_CONTRACT_BOVEDA_DETALLE.md), Postgres real, app por HTTP.
 * BD-5 (campos aditivos, los existentes intactos), BD-6 (cliente solo ve lo suyo; sin datos de otros),
 * BD-7 (sin dinero nuevo), BD-8 (sellado = null). Cubre las cinco superficies del §1.
 */
import { E2EHarness } from './helpers/e2e-app';
import { ShipPrepDb } from './helpers/ship-prep-db';
import { VaultOrphansDb } from './helpers/vault-orphans-db';
import { VaultOrphanRepairService } from '../../src/jobs/vault-orphan-repair.service';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';

const RUN = Date.now().toString(36);
const LARGE = `http://e2e.local/large-${RUN}.png`;

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('§BOVEDA-DETALLE — número, colección y foto grande en las tres vistas', () => {
  let h: E2EHarness;
  let db: ShipPrepDb;
  let fx: VaultOrphansDb;
  let admin: string;
  let custToken: string;
  let otherToken: string;
  let userId: string;
  let rawId: string;
  let sealedId: string;
  let cardId: string;
  let setId: string;
  let before: { printedTotal: number | null; ptcgoCode: string | null; imageLargeUrl: string | null };
  const ghostIds: string[] = [];

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    db = new ShipPrepDb(h, RUN);
    await db.init();
    fx = new VaultOrphansDb(h, RUN);
    await fx.init();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);

    const u = await db.mkUser(`Cliente Detalle ${RUN}`);
    userId = u.id;
    custToken = await db.loginCustomer(u.email!);
    const u2 = await db.mkUser(`Otro Detalle ${RUN}`);
    otherToken = await db.loginCustomer(u2.email!);
    const drawer = await db.mkDrawer();
    const vo = await db.mkVaultOrder(u.id, { placement: 'placed', locationId: drawer.id });
    rawId = vo.pieces[1].id;
    sealedId = vo.pieces[0].id;
    await h.prisma.inventoryItem.update({
      where: { id: sealedId },
      data: { productType: 'sealed', rawCondition: null, sealedSubtype: 'box', sealedCondition: 'mint', sealedProductName: `Caja ${RUN}`, sealedImageUrl: `http://e2e.local/box-${RUN}.png` },
    });
    const raw = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: rawId }, include: { card: { include: { set: true } } } });
    cardId = raw.cardId;
    setId = raw.card.setId;
    before = { printedTotal: raw.card.set.printedTotal, ptcgoCode: raw.card.set.ptcgoCode, imageLargeUrl: raw.card.imageLargeUrl };
    await h.prisma.cardSet.update({ where: { id: setId }, data: { printedTotal: 198, ptcgoCode: 'CEL' } });
    await h.prisma.card.update({ where: { id: cardId }, data: { imageLargeUrl: LARGE } });
    await db.mkWithdrawal(u.id, [rawId, sealedId], 'picking');
  });

  afterAll(async () => {
    if (h) {
      await h.prisma.cardSet.update({ where: { id: setId }, data: { printedTotal: before.printedTotal, ptcgoCode: before.ptcgoCode } });
      await h.prisma.card.update({ where: { id: cardId }, data: { imageLargeUrl: before.imageLargeUrl } });
      await fx.cleanup(ghostIds);
      await db.cleanup();
      await h.close();
    }
  });

  it('M4 «Pedidos por preparar» (ship): imageLargeUrl, setCode y setPrintedTotal; sellado null (BD-5, BD-8)', async () => {
    const q = await db.queue();
    expect(q.status).toBe(200);
    const items = (q.body.data as any[]).flatMap((r) => r.items as any[]);
    const raw = items.find((i) => i.inventoryItemId === rawId).card;
    expect(raw).toMatchObject({ imageLargeUrl: LARGE, setCode: 'CEL', setPrintedTotal: 198, isSealed: false });
    // existentes intactos
    for (const k of ['name', 'setName', 'finish', 'conditionLabel', 'imageSmallUrl', 'setKey', 'setReleaseDate', 'number', 'numberSort', 'numberPrefix', 'language']) expect(raw).toHaveProperty(k);
    const sealed = items.find((i) => i.inventoryItemId === sealedId).card;
    expect(sealed).toMatchObject({ imageLargeUrl: null, setCode: null, setPrintedTotal: null, number: null, isSealed: true });
    expect(JSON.stringify(raw)).not.toMatch(/cents|price/i); // BD-7
  });

  it('«Mi bóveda»: holdings con setPrintedTotal; sellado null; solo piezas propias y sin datos de otros (BD-6, BD-8)', async () => {
    const res = await h.api('GET', '/vault/holdings', { token: custToken });
    expect(res.status).toBe(200);
    const rows = res.body.data as any[];
    expect(rows.find((r) => r.inventoryItemId === rawId).card).toMatchObject({ setPrintedTotal: 198, setPtcgoCode: 'CEL', imageLargeUrl: LARGE });
    expect(rows.find((r) => r.inventoryItemId === sealedId).card.setPrintedTotal).toBeNull();
    const detail = await h.api('GET', `/vault/holdings/${rawId}`, { token: custToken });
    expect(detail.status).toBe(200);
    expect(detail.body.card.setPrintedTotal).toBe(198);
    // el otro cliente no ve estas piezas ni por listado ni por detalle
    const other = await h.api('GET', '/vault/holdings', { token: otherToken });
    expect((other.body.data as any[]).map((r) => r.inventoryItemId)).not.toEqual(expect.arrayContaining([rawId]));
    expect((await h.api('GET', `/vault/holdings/${rawId}`, { token: otherToken })).status).toBe(403);
    expect(JSON.stringify(other.body)).not.toContain(userId);
  });

  it('/admin/vaults/:userId — física: items con campos nuevos (M4 vault = misma función) (BD-5)', async () => {
    const phys = await h.api('GET', `/admin/vaults/${userId}/physical-inventory`, { token: admin });
    expect(phys.status).toBe(200);
    const raw = (phys.body.items as any[]).find((i) => i.inventoryItemId === rawId);
    expect(raw.card).toMatchObject({ imageLargeUrl: LARGE, setCode: 'CEL', setPrintedTotal: 198, number: expect.any(String), isSealed: false });
    const sealed = (phys.body.items as any[]).find((i) => i.inventoryItemId === sealedId);
    expect(sealed.card).toMatchObject({ imageLargeUrl: null, setCode: null, setPrintedTotal: null, isSealed: true });
  });

  it('master set: la celda trae imageLargeUrl (admin y cliente); sin grande, la clave no viaja', async () => {
    const other = await h.prisma.card.findFirst({ where: { setId, id: { not: cardId } }, select: { id: true, imageLargeUrl: true } });
    for (const [path, token] of [
      [`/admin/vaults/${userId}/master-sets/${setId}`, admin],
      [`/vault/master-sets/${setId}`, custToken],
    ] as const) {
      const res = await h.api('GET', path, { token });
      expect(res.status).toBe(200);
      const cells = res.body.cells as any[];
      const mine = cells.find((c) => c.cardId === cardId);
      expect(mine.imageLargeUrl).toBe(LARGE);
      expect(mine).toHaveProperty('imageSmallUrl');
      if (other && !other.imageLargeUrl) expect(cells.find((c) => c.cardId === other.id)).not.toHaveProperty('imageLargeUrl');
      expect(JSON.stringify(mine)).not.toContain('"userId"');
    }
  });

  it('«Qué debe haber»: línea pagada sin pieza trae imageLargeUrl y setPrintedTotal; el detalle viejo sigue (BD-5)', async () => {
    const ghost = await fx.user('ghost');
    ghostIds.push(ghost.id);
    const other = await fx.user('other');
    const card = await fx.card('bd');
    await h.prisma.card.update({ where: { id: card.id }, data: { imageLargeUrl: LARGE } });
    const lost = await fx.piece(card.id, { status: 'in_custody', ownerType: 'customer', ownerUserId: other.id, ownershipStatus: 'settled' });
    const { order } = await fx.settledVaultOrder(ghost.id, [lost]);
    await h.app.get(VaultOrphanRepairService).run('deploy', new Date(), { onlyOrderIds: [order.id] });
    const phys = await h.api('GET', `/admin/vaults/${ghost.id}/physical-inventory`, { token: admin });
    expect(phys.status).toBe(200);
    expect(phys.body.unassignedLines).toHaveLength(1);
    const line = phys.body.unassignedLines[0];
    expect(line.card).toMatchObject({ imageLargeUrl: LARGE, setPrintedTotal: 198, setCode: 'CEL', setKey: expect.any(String) });
    for (const k of ['name', 'setName', 'number', 'productType', 'rawCondition']) expect(line.card).toHaveProperty(k);
    expect(JSON.stringify(line)).not.toMatch(/cents|amount/i);
  });

  it('«Pagadas sin asignar» de sellado: number, setCode y setPrintedTotal en null (BD-8, B-2)', async () => {
    const ghost = await fx.user('ghostsealed');
    ghostIds.push(ghost.id);
    const other = await fx.user('othersealed');
    const card = await fx.card('bds');
    await h.prisma.card.update({ where: { id: card.id }, data: { imageLargeUrl: LARGE } });
    const lost = await fx.piece(card.id, { status: 'in_custody', ownerType: 'customer', ownerUserId: other.id, ownershipStatus: 'settled' });
    const { order } = await fx.settledVaultOrder(ghost.id, [lost]);
    await h.app.get(VaultOrphanRepairService).run('deploy', new Date(), { onlyOrderIds: [order.id] });
    const ois = await h.prisma.orderItem.findMany({ where: { orderId: order.id }, select: { inventoryItemId: true } });
    await h.prisma.inventoryItem.updateMany({
      where: { id: { in: ois.map((o) => o.inventoryItemId).filter((x): x is string => !!x) } },
      data: { productType: 'sealed', rawCondition: null, sealedSubtype: 'box', sealedCondition: 'mint', sealedProductName: `Caja ${RUN}` },
    });
    await h.prisma.orderItem.updateMany({ where: { orderId: order.id }, data: { cardSnapshot: { productType: 'sealed', name: 'Caja', number: '25', setName: 'X' } } });
    const phys = await h.api('GET', `/admin/vaults/${ghost.id}/physical-inventory`, { token: admin });
    const line = phys.body.unassignedLines[0];
    expect(line.card).toMatchObject({ productType: 'sealed', number: null, setCode: null, setPrintedTotal: null, imageLargeUrl: null });
  });
});
