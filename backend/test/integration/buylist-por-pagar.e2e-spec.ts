/**
 * `buylist-por-pagar.e2e-spec.ts` — **§M5-POR-PAGAR regla 4, criterio MP-8** (`docs/API_CONTRACT_M5_POR_PAGAR.md`).
 * Propiedad: backend. Postgres real y todo por HTTP.
 *
 * `isPayable` que publica el panel no puede decir «pagable» de una solicitud ya pagada, ya cerrada o con un ajuste
 * sin responder (`adjustmentSentAt != null` **y** alguna línea `ajustada`).
 *
 * Cada caso parte de una fila que SÍ es pagable (se afirma antes) y cambia **una** cosa. El ciclo de oferta no puede
 * fabricar el ajuste (`422 ADJUST_NOT_ALLOWED_IN_OFFER_CYCLE`), así que la fila fuera del ciclo (recibida y
 * verificada) se monta por Prisma; el ajuste y su resolución van por la puerta.
 */
import { E2EHarness } from './helpers/e2e-app';
import { pinBuylistEsDialsOff } from './helpers/buylist-es-dials';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_CARDS, E2E_USERS } from '../../prisma/e2e-fixtures';

/** CLABE válida (18 dígitos). */
const CLABE = '012345678901234567';

describe('E2E — §M5-POR-PAGAR · MP-8: `isPayable` del panel', () => {
  let h: E2EHarness;
  let restoreEsDials: (() => Promise<void>) | undefined;
  let customerToken: string;
  let operatorToken: string;
  let adminToken: string;
  let charizardId: string;
  let addressId: string;

  /** Solicitud de dos líneas, fuera del ciclo, en `verificacion` completa (recibida, verificada y con total aprobado). */
  async function payableRow(): Promise<{ srId: string; ids: string[] }> {
    const res = await h.api('POST', '/buylist/requests', {
      token: customerToken,
      json: {
        items: [0, 1].map(() => ({ cardId: charizardId, productType: 'raw' as const, rawCondition: 'NM' as const })),
        clabe: CLABE,
        addressId,
      },
    });
    expect(res.status).toBe(201);
    const srId = (res.body as { sellRequestId: string }).sellRequestId;
    const lines = await h.prisma.sellRequestItem.findMany({ where: { sellRequestId: srId }, orderBy: { id: 'asc' } });
    const ids = lines.map((l) => l.id);
    await h.prisma.sellRequest.update({
      where: { id: srId },
      data: { status: 'verificacion', receivedAt: new Date(), verifiedAt: new Date(), approvedTotalCents: 100, offerSentAt: null },
    });
    await h.prisma.sellRequestItem.updateMany({
      where: { sellRequestId: srId },
      data: { itemStatus: 'aprobada', approvedPriceCents: 50 },
    });
    return { srId, ids };
  }

  /** El dato tal como lo recibe el panel: en el detalle Y en la lista (las dos pintan el botón). */
  async function isPayableOf(srId: string): Promise<{ detail: unknown; list: unknown }> {
    const detail = await h.api('GET', `/admin/buylist/${srId}`, { token: adminToken });
    expect(detail.status).toBe(200);
    const list = await h.api('GET', '/admin/buylist?pageSize=100', { token: adminToken });
    expect(list.status).toBe(200);
    const row = (list.body as { data: { id: string; isPayable: boolean }[] }).data.find((r) => r.id === srId);
    expect(row).toBeDefined();
    return { detail: (detail.body as { isPayable: boolean }).isPayable, list: row!.isPayable };
  }

  const YES = { detail: true, list: true };
  const NO = { detail: false, list: false };

  beforeAll(async () => {
    h = await E2EHarness.create();
    restoreEsDials = await pinBuylistEsDialsOff(h.prisma);
    await seedE2E(h.prisma);
    customerToken = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    operatorToken = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    adminToken = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    charizardId = (await h.prisma.card.findUnique({ where: { externalId: E2E_CARDS.charizard.externalId } }))!.id;
    const u = await h.prisma.user.findUnique({ where: { email: E2E_USERS.customer.email } });
    addressId = (await h.prisma.address.findFirst({ where: { userId: u!.id } }))!.id;
  });

  afterAll(async () => {
    await restoreEsDials?.();
    await h?.close();
  });

  it('con `paidAt` ⇒ false', async () => {
    const { srId } = await payableRow();
    expect(await isPayableOf(srId)).toEqual(YES);
    await h.prisma.sellRequest.update({ where: { id: srId }, data: { paidAt: new Date() } });
    expect(await isPayableOf(srId)).toEqual(NO);
  });

  it('con `closedAt` ⇒ false', async () => {
    const { srId } = await payableRow();
    expect(await isPayableOf(srId)).toEqual(YES);
    await h.prisma.sellRequest.update({ where: { id: srId }, data: { closedAt: new Date() } });
    expect(await isPayableOf(srId)).toEqual(NO);
  });

  it('con un ajuste sin responder ⇒ false; resuelta esa línea (el sello `adjustmentSentAt` se queda) ⇒ true', async () => {
    const { srId, ids } = await payableRow();
    expect(await isPayableOf(srId)).toEqual(YES);

    const adjust = await h.api('PATCH', `/admin/buylist/items/${ids[0]}/decision`, {
      token: operatorToken,
      json: { decision: 'adjust', approvedPriceCents: 40 },
    });
    expect(adjust.status).toBe(200);
    const live = await h.prisma.sellRequest.findUnique({ where: { id: srId }, include: { items: true } });
    expect(live!.status).toBe('verificacion');
    expect(live!.adjustmentSentAt).not.toBeNull();
    expect(live!.items.filter((i) => i.itemStatus === 'ajustada').map((i) => i.id)).toEqual([ids[0]]);
    expect(await isPayableOf(srId)).toEqual(NO);

    const approve = await h.api('PATCH', `/admin/buylist/items/${ids[0]}/decision`, {
      token: operatorToken,
      json: { decision: 'approve', approvedPriceCents: 40 },
    });
    expect(approve.status).toBe(200);
    const resolved = await h.prisma.sellRequest.findUnique({ where: { id: srId }, include: { items: true } });
    expect(resolved!.adjustmentSentAt).not.toBeNull();
    expect(resolved!.items.some((i) => i.itemStatus === 'ajustada')).toBe(false);
    expect(await isPayableOf(srId)).toEqual(YES);
  });

  it('una línea `ajustada` sin `adjustmentSentAt` no apaga el dato (hacen falta los dos)', async () => {
    const { srId, ids } = await payableRow();
    await h.prisma.sellRequestItem.update({ where: { id: ids[0] }, data: { itemStatus: 'ajustada' } });
    expect(await isPayableOf(srId)).toEqual(YES);
  });
});
