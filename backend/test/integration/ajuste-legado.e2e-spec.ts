/**
 * `ajuste-legado.e2e-spec.ts` — **§AJUSTE-LEGADO** (`docs/API_CONTRACT_AJUSTE_LEGADO.md`). Propiedad: backend.
 * Postgres real; las puertas van por HTTP. Lo que no se puede fabricar por la puerta se siembra por Prisma y se dice.
 */
import { E2EHarness } from './helpers/e2e-app';
import { pinBuylistEsDialsOff } from './helpers/buylist-es-dials';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_CARDS, E2E_USERS } from '../../prisma/e2e-fixtures';
import { BuylistService } from '../../src/modules/buylist/buylist.service';

/** CLABE válida (18 dígitos). */
const CLABE = '012345678901234567';
/** Precio ofertado por línea comprada (centavos). El envío sale del dial: el neto esperado es 50000 − envío. */
const OFFERED = 50_000;

describe('E2E — §AJUSTE-LEGADO', () => {
  let h: E2EHarness;
  let restoreEsDials: (() => Promise<void>) | undefined;
  let cus: string;
  let op: string;
  let adm: string;
  let adminId: string;
  let cardId: string;
  let addressId: string;

  const post = (path: string, token: string, json?: Record<string, unknown>) => h.api('POST', path, { token, json });
  const decide = (itemId: string, json: Record<string, unknown>) =>
    h.api('PATCH', `/admin/buylist/items/${itemId}/decision`, { token: op, json });
  const pay = (srId: string, expectedNetCents: number) =>
    post(`/admin/buylist/${srId}/pay-spei`, adm, { speiReference: 'SPEI-AJUSTE', expectedNetCents });
  const errorOf = (res: { body: unknown }) => (res.body as { error: { code: string; details?: Record<string, unknown> } }).error;
  const detail = async (srId: string) => {
    const res = await h.api('GET', `/admin/buylist/${srId}`, { token: adm });
    expect(res.status).toBe(200);
    return res.body as any;
  };
  const rowOf = async (srId: string) => (await h.prisma.sellRequest.findUnique({ where: { id: srId } }))!;
  const linesOf = (srId: string) => h.prisma.sellRequestItem.findMany({ where: { sellRequestId: srId }, orderBy: { id: 'asc' } });
  /** Fila + líneas completas: para afirmar «cero escrituras». */
  const snapshot = async (srId: string) => JSON.stringify([await rowOf(srId), await linesOf(srId)]);

  async function create(n: number): Promise<{ srId: string; ids: string[] }> {
    const res = await post('/buylist/requests', cus, {
      items: Array.from({ length: n }, () => ({ cardId, productType: 'raw', rawCondition: 'NM' })),
      clabe: CLABE,
      addressId,
    });
    expect(res.status).toBe(201);
    const srId = (res.body as { sellRequestId: string }).sellRequestId;
    const ids = (await detail(srId)).items.map((i: { id: string }) => i.id);
    return { srId, ids };
  }

  async function offer(srId: string, ids: string[], lines: ('buy' | 'skip')[]): Promise<void> {
    const res = await post(`/admin/buylist/${srId}/offer`, op, {
      lines: ids.map((itemId, i) => ({
        itemId,
        decision: lines[i],
        ...(lines[i] === 'buy' ? { overridePriceCents: OFFERED, overrideReason: 'precio fijado en la prueba' } : {}),
      })),
    });
    expect(res.status).toBe(200);
  }

  async function toVerification(srId: string): Promise<void> {
    expect((await post(`/buylist/requests/${srId}/offer-response`, cus, { decision: 'accept' })).status).toBe(200);
    expect((await post(`/admin/buylist/${srId}/confirm-shipment`, op, {})).status).toBe(200);
    expect((await post(`/admin/buylist/${srId}/receive`, op)).status).toBe(200);
    expect((await post(`/admin/buylist/${srId}/verify`, op)).status).toBe(200);
  }

  /** El caso S2: ajuste sobre `cotizada` → oferta con esa línea `skip` y la otra `buy` → verificada y aprobada. */
  async function s2(adjusted: number): Promise<{ srId: string; ids: string[]; net: number }> {
    const { srId, ids } = await create(2);
    // El ajuste anterior a la oferta (hoy `adjust` sin recepción responde `422`): los campos que dejaba.
    await h.prisma.sellRequestItem.update({ where: { id: ids[1] }, data: { itemStatus: 'ajustada', approvedPriceCents: adjusted } });
    await h.prisma.sellRequest.update({ where: { id: srId }, data: { adjustmentSentAt: new Date() } });
    await offer(srId, ids, ['buy', 'skip']);
    await toVerification(srId);
    expect((await decide(ids[0], { decision: 'approve' })).status).toBe(200);
    return { srId, ids, net: OFFERED - (await rowOf(srId)).offerShippingFeeCents! };
  }

  /**
   * Las filas S2 que existen en la tienda se ajustaron ANTES de la regla 2 (hoy esa puerta responde otra cosa): se
   * fabrican con los mismos campos que dejaba `adjust`.
   */
  async function s2Legacy(adjusted: number): Promise<{ srId: string; ids: string[]; net: number }> {
    const { srId, ids } = await create(2);
    await offer(srId, ids, ['buy', 'skip']);
    await toVerification(srId);
    expect((await decide(ids[0], { decision: 'approve' })).status).toBe(200);
    await h.prisma.sellRequestItem.update({ where: { id: ids[1] }, data: { itemStatus: 'ajustada', approvedPriceCents: adjusted } });
    await h.prisma.sellRequest.update({
      where: { id: srId },
      data: { adjustmentSentAt: new Date(), approvedTotalCents: OFFERED + adjusted },
    });
    return { srId, ids, net: OFFERED - (await rowOf(srId)).offerShippingFeeCents! };
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    restoreEsDials = await pinBuylistEsDialsOff(h.prisma);
    await seedE2E(h.prisma);
    cus = await h.login(E2E_USERS.customer2.email, E2E_USERS.customer2.password);
    op = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    adm = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    adminId = (await h.prisma.user.findUnique({ where: { email: E2E_USERS.admin.email } }))!.id;
    cardId = (await h.prisma.card.findUnique({ where: { externalId: E2E_CARDS.charizard.externalId } }))!.id;
    const u = await h.prisma.user.findUnique({ where: { email: E2E_USERS.customer2.email } });
    addressId = (await h.prisma.address.findFirst({ where: { userId: u!.id } }))!.id;
  });

  afterAll(async () => {
    await restoreEsDials?.();
    await h?.close();
  });

  describe('regla 0 — una línea no comprada no suma y el pago deriva su total de las líneas', () => {
    for (const adjusted of [50_000, 80_000]) {
      it(`AL-10 (ajuste ${adjusted}): total inflado guardado ⇒ la lectura dice el neto comprado y el inflado no se paga`, async () => {
        const { srId, net } = await s2Legacy(adjusted);
        expect((await rowOf(srId)).approvedTotalCents).toBe(OFFERED + adjusted);
        expect((await detail(srId)).payout.netCents).toBe(net);

        const before = await snapshot(srId);
        const inflated = net + adjusted;
        const res = await pay(srId, inflated);
        expect(res.status).toBe(409);
        expect(errorOf(res).code).toBe('PAYOUT_CHANGED');
        expect(errorOf(res).details).toEqual({ expectedNetCents: inflated, currentNetCents: net });
        expect(await snapshot(srId)).toBe(before);

        expect((await pay(srId, net)).status).toBe(200);
        const row = await rowOf(srId);
        expect([row.status, row.payoutNetCents, row.approvedTotalCents]).toEqual(['pagada', net, OFFERED]);
      });

      it(`AL-10 (ajuste ${adjusted}): sin monto esperado sella el neto comprado`, async () => {
        // La API exige `expectedNetCents` (400 sin él): el «sin monto» solo existe en la firma del servicio.
        const { srId, net } = await s2Legacy(adjusted);
        await h.app.get(BuylistService).paySpei(srId, 'SPEI-AJUSTE-SM', adminId);
        const row = await rowOf(srId);
        expect([row.status, row.payoutNetCents, row.approvedTotalCents]).toEqual(['pagada', net, OFFERED]);
      });
    }

    it('AL-10: el tope mensual se mide con el total derivado, no con el guardado', async () => {
      const { srId, net } = await s2Legacy(80_000);
      const key = 'buylist_cap_per_month_cents';
      const paidSoFar = await h.prisma.sellRequest.aggregate({
        where: { userId: (await rowOf(srId)).userId, paidAt: { not: null } },
        _sum: { approvedTotalCents: true },
      });
      const prev = await h.prisma.configSetting.findUnique({ where: { key } });
      const cap = (paidSoFar._sum.approvedTotalCents ?? 0) + OFFERED;
      try {
        await h.prisma.configSetting.upsert({ where: { key }, update: { valueJson: cap }, create: { key, valueJson: cap } });
        expect((await pay(srId, net)).status).toBe(200);
      } finally {
        if (prev) await h.prisma.configSetting.update({ where: { key }, data: { valueJson: prev.valueJson as never } });
        else await h.prisma.configSetting.delete({ where: { key } });
      }
    });

    it('AL-12: compradas rechazadas y `skip` con precio ⇒ no pagable, `422` sin escribir', async () => {
      const { srId, ids } = await s2Legacy(50_000);
      // Fila atorada (anterior al cierre de §PNL.12): se siembra tal cual, viva y con su total.
      await h.prisma.sellRequestItem.update({ where: { id: ids[0] }, data: { itemStatus: 'rechazada', approvedPriceCents: null } });
      await h.prisma.sellRequest.update({ where: { id: srId }, data: { adjustmentSentAt: null, approvedTotalCents: 50_000 } });
      expect((await detail(srId)).isPayable).toBe(false);
      const before = await snapshot(srId);
      const res = await pay(srId, 0);
      expect(res.status).toBe(422);
      expect(errorOf(res).code).toBe('VALIDATION_ERROR');
      expect(await snapshot(srId)).toBe(before);
      // Con el neto que hoy se pagaría tampoco: ni cae a lo guardado ni a `offerGrossCents`.
      const res2 = await pay(srId, 32_000);
      expect(res2.status).toBe(422);
      expect(await snapshot(srId)).toBe(before);
    });

    it('AL-13: decidir en el caso S2 guarda solo lo comprado; emitir la oferta limpia el precio de la `skip`', async () => {
      const { srId, ids, net } = await s2(80_000);
      expect((await rowOf(srId)).approvedTotalCents).toBe(OFFERED);
      expect((await linesOf(srId)).find((l) => l.id === ids[1])!.approvedPriceCents).toBeNull();
      expect((await pay(srId, net)).status).toBe(200);
      expect((await rowOf(srId)).payoutNetCents).toBe(net);
    });

    it('AL-13: `recompute` no suma una `skip` que conserva precio', async () => {
      const { srId, ids } = await s2Legacy(80_000);
      // Re-decidir la comprada dispara el recálculo sobre la `skip` con precio viejo.
      expect((await decide(ids[0], { decision: 'approve' })).status).toBe(200);
      expect((await rowOf(srId)).approvedTotalCents).toBe(OFFERED);
    });

    it('AL-13: cancelar la oferta limpia el precio aprobado de las líneas', async () => {
      const { srId, ids } = await create(2);
      await offer(srId, ids, ['buy', 'skip']);
      await h.prisma.sellRequestItem.update({ where: { id: ids[1] }, data: { approvedPriceCents: 50_000 } });
      expect((await post(`/admin/buylist/${srId}/offer/cancel`, adm, { reason: 'se reemite en la prueba' })).status).toBe(200);
      expect((await linesOf(srId)).map((l) => l.approvedPriceCents)).toEqual([null, null]);
    });

    it('AL-13: sin oferta (`offerDecision` nulo) suma y paga igual que hoy', async () => {
      const { srId, ids } = await create(2);
      await h.prisma.sellRequest.update({
        where: { id: srId },
        data: { status: 'verificacion', receivedAt: new Date(), verifiedAt: new Date(), approvedTotalCents: 100 },
      });
      await h.prisma.sellRequestItem.updateMany({
        where: { sellRequestId: srId },
        data: { itemStatus: 'aprobada', approvedPriceCents: 50 },
      });
      expect((await decide(ids[0], { decision: 'approve', approvedPriceCents: 70 })).status).toBe(200);
      expect((await rowOf(srId)).approvedTotalCents).toBe(120);
      expect((await detail(srId)).isPayable).toBe(true);
      expect((await pay(srId, 120)).status).toBe(200);
      const row = await rowOf(srId);
      expect([row.payoutNetCents, row.approvedTotalCents]).toEqual([120, 120]);
    });
  });
});
