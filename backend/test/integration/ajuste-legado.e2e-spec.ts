/**
 * `ajuste-legado.e2e-spec.ts` — **§AJUSTE-LEGADO** (`docs/API_CONTRACT_AJUSTE_LEGADO.md`). Propiedad: backend.
 * Postgres real; las puertas van por HTTP. Lo que no se puede fabricar por la puerta se siembra por Prisma y se dice.
 */
import { E2EHarness } from './helpers/e2e-app';
import { pinBuylistEsDialsOff } from './helpers/buylist-es-dials';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_CARDS, E2E_USERS } from '../../prisma/e2e-fixtures';
import { BuylistService } from '../../src/modules/buylist/buylist.service';
import { diferida, esperarBloqueoDeFila } from './helpers/row-lock-barrier';
import { BuylistSweepJobService } from '../../src/jobs/buylist-sweep.service';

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
  const created: string[] = [];
  /** La base es compartida: lo de este archivo no puede seguir contando para los topes del vendedor de prueba. */
  const release = (ids: string[]) =>
    h.prisma.sellRequest.updateMany({ where: { id: { in: ids } }, data: { status: 'rechazada', closedAt: new Date() } });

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
    expect([res.status, res.status === 201 ? '' : res.body]).toEqual([201, '']);
    const srId = (res.body as { sellRequestId: string }).sellRequestId;
    created.push(srId);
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
    await release(created);
    await restoreEsDials?.();
    await h?.close();
  });

  describe('regla 0 — una línea no comprada no suma y el pago deriva su total de las líneas', () => {
    for (const adjusted of [50_000, 80_000]) {
      it(`AL-10 (ajuste ${adjusted}): total inflado guardado ⇒ la lectura dice el neto comprado y el inflado no se paga`, async () => {
        const { srId, net } = await s2Legacy(adjusted);
        expect((await rowOf(srId)).approvedTotalCents).toBe(OFFERED + adjusted);
        expect((await detail(srId)).payout.netCents).toBe(net);
        expect((await detail(srId)).isPayable).toBe(true);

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

  describe('S5 · AL-14 — rechazar una línea contra pagar la solicitud: nunca se paga una rechazada', () => {
    const LINE = 5_000;

    /** Fila sin oferta, recibida, verificada y con sus dos líneas aprobadas (pagable por 2 × LINE). */
    async function payable(): Promise<{ srId: string; ids: string[] }> {
      const { srId, ids } = await create(2);
      await h.prisma.sellRequest.update({
        where: { id: srId },
        data: { status: 'verificacion', receivedAt: new Date(), verifiedAt: new Date(), approvedTotalCents: 2 * LINE },
      });
      await h.prisma.sellRequestItem.updateMany({
        where: { sellRequestId: srId },
        data: { itemStatus: 'aprobada', approvedPriceCents: LINE },
      });
      return { srId, ids };
    }
    const reject = (itemId: string) =>
      decide(itemId, { decision: 'reject', reasonCode: 'other', reason: 'no llegó como se declaró' });
    /** Lo que quedó: ¿se pagó una rechazada? El sello tiene que ser la suma de las líneas que cuentan. */
    async function outcome(srId: string, itemId: string) {
      const row = await rowOf(srId);
      const lines = await linesOf(srId);
      const counting = lines
        .filter((l) => l.itemStatus !== 'rechazada')
        .reduce((n, l) => n + (l.approvedPriceCents ?? 0), 0);
      const rejected = lines.find((l) => l.id === itemId)!.itemStatus === 'rechazada';
      const paid = row.status === 'pagada';
      return {
        paid,
        rejected,
        paidRejected: paid && (rejected || row.payoutNetCents !== counting || row.approvedTotalCents !== counting),
      };
    }
    it('30 intentos a la vez: 0 rechazadas pagadas', async () => {
      const tally: Record<string, number> = {};
      let bad = 0;
      for (let i = 0; i < 30; i++) {
        const { srId, ids } = await payable();
        const rej = () => reject(ids[0]);
        const p = () => pay(srId, 2 * LINE);
        const [a, b] = await Promise.all(i % 2 === 0 ? [rej(), p()] : [p(), rej()]);
        const [r, paid] = i % 2 === 0 ? [a, b] : [b, a];
        const o = await outcome(srId, ids[0]);
        const key = `pay=${paid.status} reject=${r.status} pagada=${o.paid} rechazada=${o.rejected}`;
        tally[key] = (tally[key] ?? 0) + 1;
        if (o.paidRejected) bad++;
        expect([200, 409, 422, 503]).toContain(paid.status);
        expect([200, 409, 503]).toContain(r.status);
        await release([srId]);
      }
      // eslint-disable-next-line no-console
      console.log(`S5 30 a la vez: rechazadas pagadas ${bad}/30`, tally);
      expect(bad).toBe(0);
    }, 180_000);

    it('forzado: el rechazo confirma entre que el pago lee las líneas y escribe la solicitud (candado de fila)', async () => {
      const { srId, ids } = await payable();
      const lock = diferida();
      const locked = diferida();
      // La prueba toma la fila `SellRequest`: el pago lee las líneas y se queda esperando en su `UPDATE`.
      const holder = h.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "SellRequest" WHERE id = ${srId} FOR UPDATE`;
          locked.abrir();
          await lock.promesa;
        },
        { timeout: 20_000 },
      );
      await locked.promesa;
      let paying: ReturnType<typeof pay>;
      let rejecting: ReturnType<typeof reject>;
      let committedBeforeWrite = false;
      try {
      paying = pay(srId, 2 * LINE).then((res) => res);
      await esperarBloqueoDeFila(h.prisma, 'SellRequest', 1);
      rejecting = reject(ids[0]).then((res) => res);
      // Hasta que el rechazo confirme su línea, o (con una sola transacción) se forme detrás del pago.
      for (let i = 0; i < 80; i++) {
        committedBeforeWrite = (await linesOf(srId)).some((l) => l.id === ids[0] && l.itemStatus === 'rechazada');
        if (committedBeforeWrite) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      await esperarBloqueoDeFila(h.prisma, 'SellRequest', 2);
      } finally {
        lock.abrir();
        await holder;
      }
      const [paid, rejected] = await Promise.all([paying, rejecting]);
      const o = await outcome(srId, ids[0]);
      // eslint-disable-next-line no-console
      console.log('S5 forzado (candado)', { committedBeforeWrite, pay: paid.status, reject: rejected.status, ...o });
      expect(o.paidRejected).toBe(false);
      // Regla 9: el pago llegó primero a la fila; la decisión reintenta, la ve `pagada` y no escribe.
      expect([paid.status, rejected.status]).toEqual([200, 409]);
      expect(errorOf(rejected).code).toBe('NO_LIVE_ADJUSTMENT');
      await release([srId]);
    }, 60_000);

    it('forzado: el rechazo entero responde entre que el pago lee las líneas y escribe ⇒ 409 PAYOUT_CHANGED', async () => {
      const { srId, ids } = await payable();
      const svc = h.app.get(BuylistService) as any;
      const read = diferida();
      const go = diferida();
      const original = svc.monthCommittedGrossPaidCentsTx.bind(svc);
      // Ese acumulado se lee DESPUÉS de sumar las líneas y ANTES del `UPDATE`: ahí se detiene el primer intento.
      const spy = jest.spyOn(svc, 'monthCommittedGrossPaidCentsTx').mockImplementationOnce(async (...args: unknown[]) => {
        read.abrir();
        await go.promesa;
        return original(...args);
      });
      try {
        const paying = pay(srId, 2 * LINE).then((res) => res);
        await read.promesa;
        const rejected = await reject(ids[0]);
        go.abrir();
        const paid = await paying;
        const o = await outcome(srId, ids[0]);
        // eslint-disable-next-line no-console
        console.log('S5 forzado (en proceso)', { pay: paid.status, reject: rejected.status, ...o });
        expect(rejected.status).toBe(200);
        expect(o.paidRejected).toBe(false);
        expect(paid.status).toBe(409);
        expect(errorOf(paid).code).toBe('PAYOUT_CHANGED');
      } finally {
        go.abrir();
        spy.mockRestore();
      }
      await release([srId]);
    }, 60_000);
  });

  describe('reglas 1 a 7 — ajuste sin responder, recepción y barrido', () => {
    const LINE = 5_000;
    const DAY = 24 * 3600 * 1000;
    const ago = (days: number) => new Date(Date.now() - days * DAY);
    const svc = () => h.app.get(BuylistService) as any;
    const sweep = () => h.app.get(BuylistSweepJobService).run(new Date());
    const respond = (srId: string, decision: string) => post(`/buylist/requests/${srId}/respond`, cus, { decision });
    const payNet = (srId: string) => pay(srId, 2 * LINE);
    // El tope mensual del vendedor de prueba cuenta todo lo vivo y lo pagado: cada caso empieza sin lo anterior.
    beforeEach(() => release(created));
    afterEach(() => jest.restoreAllMocks());

    /**
     * Fila SIN oferta, recibida y verificada, con dos líneas. `second` = estado de la segunda; `sent` = sello del
     * ajuste (las filas así son anteriores a la regla 2: se fabrican con los campos que dejaba `adjust`).
     */
    async function legacy(second: 'aprobada' | 'ajustada', sent: Date | null): Promise<{ srId: string; ids: string[] }> {
      const { srId, ids } = await create(2);
      await h.prisma.sellRequestItem.updateMany({
        where: { sellRequestId: srId },
        data: { itemStatus: 'aprobada', approvedPriceCents: LINE },
      });
      await h.prisma.sellRequestItem.update({ where: { id: ids[1] }, data: { itemStatus: second } });
      await h.prisma.sellRequest.update({
        where: { id: srId },
        data: {
          status: 'verificacion',
          receivedAt: new Date(),
          verifiedAt: new Date(),
          approvedTotalCents: 2 * LINE,
          adjustmentSentAt: sent,
        },
      });
      return { srId, ids };
    }
    const revisionPending = (res: { status: number; body: unknown }, itemIds: string[]) => {
      expect(res.status).toBe(409);
      expect(errorOf(res).code).toBe('REVISION_PENDING');
      expect(errorOf(res).details).toEqual({ itemIds });
    };
    /** Detiene el primer pago después de sumar las líneas y antes de escribir. */
    async function whilePaying(srId: string, act: () => Promise<void>) {
      const read = diferida();
      const go = diferida();
      const original = svc().monthCommittedGrossPaidCentsTx.bind(svc());
      const spy = jest.spyOn(svc(), 'monthCommittedGrossPaidCentsTx').mockImplementationOnce(async (...args: unknown[]) => {
        read.abrir();
        await go.promesa;
        return original(...args);
      });
      try {
        const paying = payNet(srId).then((res) => res);
        await read.promesa;
        await act();
        go.abrir();
        return await paying;
      } finally {
        go.abrir();
        spy.mockRestore();
      }
    }

    it('AL-1: ajuste sin responder ⇒ 30/30 `409 REVISION_PENDING`; sin `pagada`, correo ni bounty', async () => {
      const { srId, ids } = await legacy('ajustada', new Date());
      const mail = jest.spyOn(svc(), 'claimAndNotifySellRequest');
      const bounty = jest.spyOn(svc(), 'countBountyAcquisitionsTx');
      const before = await snapshot(srId);
      const results = await Promise.all(Array.from({ length: 30 }, () => payNet(srId)));
      for (const res of results) revisionPending(res, [ids[1]]);
      expect(await snapshot(srId)).toBe(before);
      expect([mail.mock.calls.length, bounty.mock.calls.length]).toEqual([0, 0]);
      expect((await detail(srId)).isPayable).toBe(false);
      mail.mockRestore();
      bounty.mockRestore();
      await release([srId]);
    });

    it('AL-2: un ajuste que entra a media operación ⇒ `REVISION_PENDING`, no sale dinero', async () => {
      const { srId, ids } = await legacy('aprobada', null);
      const paid = await whilePaying(srId, async () => {
        expect((await decide(ids[1], { decision: 'adjust', approvedPriceCents: LINE })).status).toBe(200);
      });
      revisionPending(paid, [ids[1]]);
      expect((await rowOf(srId)).status).toBe('verificacion');
      expect((await rowOf(srId)).payoutNetCents).toBeNull();
      await release([srId]);
    });

    it('AL-3: sello puesto y la línea ya aprobada ⇒ paga `200`', async () => {
      const { srId } = await legacy('aprobada', new Date());
      expect((await detail(srId)).isPayable).toBe(true);
      expect((await payNet(srId)).status).toBe(200);
      expect((await rowOf(srId)).payoutNetCents).toBe(2 * LINE);
      await release([srId]);
    });

    it('AL-4: esa misma fila a los 8 días queda intacta', async () => {
      const { srId } = await legacy('aprobada', ago(8));
      await h.prisma.sellRequest.update({ where: { id: srId }, data: { verifiedAt: ago(8) } });
      const before = await snapshot(srId);
      await sweep();
      expect(await snapshot(srId)).toBe(before);
      await release([srId]);
    });

    it('AL-5: sin responder, a los 8 días `rechazada`; a los 6, no', async () => {
      const old = await legacy('ajustada', ago(8));
      const young = await legacy('ajustada', ago(6));
      await h.prisma.sellRequest.update({ where: { id: old.srId }, data: { verifiedAt: ago(8) } });
      await h.prisma.sellRequest.update({ where: { id: young.srId }, data: { verifiedAt: ago(6) } });
      await sweep();
      expect((await rowOf(old.srId)).status).toBe('rechazada');
      expect((await rowOf(young.srId)).status).toBe('verificacion');
      await release([old.srId, young.srId]);
    });

    it('AL-6: dos pagos a la vez sobre AL-3 ⇒ un pago y un correo', async () => {
      const { srId } = await legacy('aprobada', new Date());
      const mail = jest.spyOn(svc(), 'claimAndNotifySellRequest');
      const results = await Promise.all([payNet(srId), payNet(srId)]);
      expect(results.filter((r) => r.status === 200).length).toBeGreaterThanOrEqual(1);
      expect((await rowOf(srId)).status).toBe('pagada');
      expect(mail.mock.calls.length).toBe(1);
      mail.mockRestore();
      await release([srId]);
    });

    it('AL-7: `respond` sobre AL-3 ⇒ `409 NO_LIVE_ADJUSTMENT`, nada cambia', async () => {
      const { srId } = await legacy('aprobada', new Date());
      const before = await snapshot(srId);
      for (const decision of ['accept', 'decline']) {
        const res = await respond(srId, decision);
        expect(res.status).toBe(409);
        expect(errorOf(res).code).toBe('NO_LIVE_ADJUSTMENT');
      }
      expect(await snapshot(srId)).toBe(before);
      await release([srId]);
    });

    it('AL-8: `adjust` en `cotizada`, `aceptada` y `en_transito` ⇒ 3/3 `422`, nada cambia', async () => {
      for (const status of ['cotizada', 'aceptada', 'en_transito'] as const) {
        const { srId, ids } = await create(1);
        await h.prisma.sellRequest.update({ where: { id: srId }, data: { status } });
        const before = await snapshot(srId);
        const res = await decide(ids[0], { decision: 'adjust', approvedPriceCents: LINE });
        expect(res.status).toBe(422);
        expect(errorOf(res).code).toBe('REQUEST_NOT_RECEIVED');
        expect(errorOf(res).details).toEqual({ sellRequestId: srId, status });
        expect(await snapshot(srId)).toBe(before);
        await release([srId]);
      }
    });

    it('AL-9: con oferta y sello de 8 días no vence; resuelta paga, sin resolver `422 ITEMS_NOT_DECIDED`', async () => {
      const done = await s2Legacy(80_000);
      const open = await s2Legacy(80_000);
      await h.prisma.sellRequestItem.update({ where: { id: open.ids[0] }, data: { itemStatus: 'ajustada' } });
      await h.prisma.sellRequest.updateMany({
        where: { id: { in: [done.srId, open.srId] } },
        data: { adjustmentSentAt: ago(8), verifiedAt: ago(8) },
      });
      await sweep();
      expect([(await rowOf(done.srId)).status, (await rowOf(open.srId)).status]).toEqual(['verificacion', 'verificacion']);
      expect((await pay(done.srId, done.net)).status).toBe(200);
      const res = await pay(open.srId, open.net);
      expect(res.status).toBe(422);
      expect(errorOf(res).code).toBe('ITEMS_NOT_DECIDED');
      await release([done.srId, open.srId]);
    });

    it('AL-11: a los 31 días lo pagable sigue (2/2), lo no pagable se abandona (3/3) y con total sin precios sigue', async () => {
      const verif = await legacy('aprobada', null);
      const approved = await legacy('aprobada', null);
      await h.prisma.sellRequest.update({ where: { id: approved.srId }, data: { status: 'aprobada' } });
      const received = await legacy('aprobada', null);
      await h.prisma.sellRequest.update({ where: { id: received.srId }, data: { status: 'recibida' } });
      // Sin decidir: con oferta y una línea comprada sin veredicto.
      const undecided = await legacy('aprobada', null);
      await h.prisma.sellRequest.update({ where: { id: undecided.srId }, data: { offerSentAt: ago(32) } });
      await h.prisma.sellRequestItem.updateMany({ where: { sellRequestId: undecided.srId }, data: { offerDecision: 'buy' } });
      await h.prisma.sellRequestItem.update({ where: { id: undecided.ids[1] }, data: { itemStatus: 'verificacion' } });
      const unapproved = await legacy('aprobada', null);
      await h.prisma.sellRequest.update({ where: { id: unapproved.srId }, data: { approvedTotalCents: null } });
      const artificial = await legacy('aprobada', null);
      await h.prisma.sellRequestItem.updateMany({ where: { sellRequestId: artificial.srId }, data: { approvedPriceCents: null } });
      const all = [verif, approved, received, undecided, unapproved, artificial].map((r) => r.srId);
      await h.prisma.sellRequest.updateMany({ where: { id: { in: all } }, data: { receivedAt: ago(31) } });

      await sweep();

      const statuses = [];
      for (const id of all) statuses.push((await rowOf(id)).status);
      expect(statuses).toEqual(['verificacion', 'aprobada', 'abandonada', 'abandonada', 'abandonada', 'verificacion']);
      await release(all);
    });

    /** Los tres verbos de la decisión por carta, con un importe distinto del que tiene la línea. */
    const VERBS = [
      ['approve', { decision: 'approve', approvedPriceCents: 7_000 }],
      ['adjust', { decision: 'adjust', approvedPriceCents: 4_000 }],
      ['reject', { decision: 'reject', reasonCode: 'other', reason: 'no llegó como se declaró' }],
    ] as const;

    it.each(VERBS)('AL-15 (%s): el recálculo falla una vez ⇒ `5xx` con línea, total y sello intactos', async (_verb, body) => {
      const { srId, ids } = await legacy('aprobada', null);
      const before = await snapshot(srId);
      const spy = jest
        .spyOn(svc(), 'countingLinesTotalCents')
        .mockImplementationOnce(() => Promise.reject(new Error('fallo forzado del recálculo')));
      const res = await decide(ids[0], { ...body });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(Math.floor(res.status / 100)).toBe(5);
      expect(await snapshot(srId)).toBe(before);
      await release([srId]);
    });

    it.each(VERBS)('AL-16 (%s): la decisión espera la solicitud sin haber tomado su línea; al soltar, `200`', async (_verb, body) => {
      const { srId, ids } = await legacy('aprobada', null);
      const locked = diferida();
      const go = diferida();
      const holder = h.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "SellRequest" WHERE id = ${srId} FOR UPDATE`;
          locked.abrir();
          await go.promesa;
        },
        { timeout: 20_000 },
      );
      await locked.promesa;
      let deciding: ReturnType<typeof decide> | undefined;
      try {
        deciding = decide(ids[0], { ...body }).then((res) => res);
        await esperarBloqueoDeFila(h.prisma, 'SellRequest', 1);
        // `NOWAIT`: si la decisión ya tuviera la línea tomada, esto fallaría con 55P03.
        const free = await h.prisma.$transaction(
          (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SellRequestItem" WHERE id = ${ids[0]} FOR UPDATE NOWAIT`,
        );
        expect(free).toEqual([{ id: ids[0] }]);
      } finally {
        go.abrir();
        await holder;
        await deciding;
      }
      expect((await deciding!).status).toBe(200);
      await release([srId]);
    }, 60_000);

    it('AL-17: ajuste a otro importe a media operación ⇒ `409 PAYOUT_CHANGED` sin escribir; pagar el nuevo neto, `409 REVISION_PENDING`', async () => {
      const { srId, ids } = await legacy('aprobada', null);
      let afterAdjust = '';
      const paid = await whilePaying(srId, async () => {
        expect((await decide(ids[1], { decision: 'adjust', approvedPriceCents: 6_000 })).status).toBe(200);
        afterAdjust = await snapshot(srId);
      });
      expect(paid.status).toBe(409);
      expect(errorOf(paid).code).toBe('PAYOUT_CHANGED');
      expect(errorOf(paid).details).toMatchObject({ currentNetCents: LINE + 6_000 });
      expect(await snapshot(srId)).toBe(afterAdjust);
      revisionPending(await pay(srId, LINE + 6_000), [ids[1]]);
      expect(await snapshot(srId)).toBe(afterAdjust);
      await release([srId]);
    });

    // ── Reglas 10 y 11: candado por fila y plazo desde la verificación ──────────────────────────────────────────────

    /** Espera a que `other` quede detenida en un candado de la base, o a que termine sin detenerse. */
    async function blockedOrDone(done: () => boolean): Promise<void> {
      const hasta = Date.now() + 4_000;
      while (!done()) {
        const [{ n }] = await h.prisma.$queryRaw<{ n: bigint }[]>`
          SELECT count(*) AS n FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock' AND state = 'active'`;
        if (Number(n) >= 1) return;
        if (Date.now() > hasta) throw new Error('la segunda operación ni se detuvo en un candado ni terminó');
        await new Promise((r) => setTimeout(r, 25));
      }
    }
    /**
     * Detiene a `first` con su línea YA escrita y sin recalcular ni confirmar (entra a `recomputeApprovedTotal`), deja
     * que `other` llegue hasta donde pueda, y suelta.
     */
    async function whileWriting<A, B>(first: () => PromiseLike<A>, other: () => PromiseLike<B>): Promise<[A, B]> {
      const reached = diferida();
      const go = diferida();
      const original = svc().recomputeApprovedTotal.bind(svc());
      const spy = jest.spyOn(svc(), 'recomputeApprovedTotal').mockImplementationOnce(async (...args: unknown[]) => {
        reached.abrir();
        await go.promesa;
        return original(...args);
      });
      let done = false;
      try {
        const a = Promise.resolve(first().then((res) => res));
        // Si `first` responde sin llegar al recálculo, la prueba lo dice en vez de colgarse.
        await Promise.race([
          reached.promesa,
          a.then((res) => {
            throw new Error(`la primera operación terminó sin recalcular: ${JSON.stringify((res as any).body)}`);
          }),
        ]);
        const b = Promise.resolve(other().then((res) => res)).finally(() => {
          done = true;
        });
        await blockedOrDone(() => done);
        go.abrir();
        return await Promise.all([a, b]);
      } finally {
        go.abrir();
        spy.mockRestore();
      }
    }
    const openRow = async (srId: string) => {
      const row = await rowOf(srId);
      return [row.status, row.closedAt];
    };
    /** Sin responder desde hace 8 días y verificada entonces: el barrido de 7 días ya puede vencerla. */
    async function expiring(): Promise<{ srId: string; ids: string[] }> {
      const r = await legacy('ajustada', ago(8));
      await h.prisma.sellRequest.update({ where: { id: r.srId }, data: { verifiedAt: ago(8) } });
      return r;
    }

    it('AL-18 (barrido 7 días): decisión con la línea ya escrita contra el barrido ⇒ `200` y solicitud abierta', async () => {
      const { srId, ids } = await expiring();
      const [decided] = await whileWriting(() => decide(ids[1], { decision: 'approve' }), sweep);
      expect(decided.status).toBe(200);
      expect(await openRow(srId)).toEqual(['verificacion', null]);
      await release([srId]);
    });

    it('AL-18 (barrido 30 días): decisión de la última línea contra el barrido ⇒ `200` y solicitud abierta', async () => {
      // Con oferta y la segunda línea comprada sin veredicto: no es pagable hasta que la decisión confirme.
      const { srId, ids } = await legacy('aprobada', null);
      await h.prisma.sellRequestItem.updateMany({ where: { sellRequestId: srId }, data: { offerDecision: 'buy', offeredPriceCents: LINE } });
      await h.prisma.sellRequestItem.update({ where: { id: ids[1] }, data: { itemStatus: 'verificacion', approvedPriceCents: null } });
      await h.prisma.sellRequest.update({
        where: { id: srId },
        data: { offerSentAt: ago(32), receivedAt: ago(31), verifiedAt: ago(31), approvedTotalCents: LINE },
      });
      const [decided] = await whileWriting(() => decide(ids[1], { decision: 'approve' }), sweep);
      expect(decided.status).toBe(200);
      expect(await openRow(srId)).toEqual(['verificacion', null]);
      await release([srId]);
    });

    it.each(['accept', 'decline'])('AL-19 (%s): decisión con la línea ya escrita contra `respond` ⇒ `409 NO_LIVE_ADJUSTMENT`, sin cerrar', async (answer) => {
      const { srId, ids } = await legacy('ajustada', new Date());
      const [decided, answered] = await whileWriting(
        () => decide(ids[1], { decision: 'approve' }),
        () => respond(srId, answer),
      );
      expect(decided.status).toBe(200);
      expect(answered.status).toBe(409);
      expect(errorOf(answered).code).toBe('NO_LIVE_ADJUSTMENT');
      expect(await openRow(srId)).toEqual(['verificacion', null]);
      await release([srId]);
    });

    /** Una línea con baja de precio pendiente (ciclo de oferta), recibida hace 31 días: el barrido de 30 la abandona. */
    async function revisionPendingOld(): Promise<{ srId: string; itemId: string; answer: () => ReturnType<typeof post> }> {
      const { srId, ids } = await create(1);
      await offer(srId, ids, ['buy']);
      await toVerification(srId);
      const revised = await post(`/admin/buylist/items/${ids[0]}/revise-price`, op, {
        revisedPriceCents: 40_000,
        reasonCode: 'condition_mismatch',
      });
      expect(revised.status).toBe(200);
      await h.prisma.sellRequest.update({ where: { id: srId }, data: { receivedAt: ago(31) } });
      const answer = () =>
        post(`/buylist/requests/${srId}/items/${ids[0]}/revision-response`, cus, {
          decision: 'accept',
          expectedRevisedPriceCents: 40_000,
        });
      return { srId, itemId: ids[0], answer };
    }

    it('AL-20: aceptar la baja con la línea ya escrita contra el barrido de 30 días ⇒ `200`, sin abandonar', async () => {
      const { srId, answer } = await revisionPendingOld();
      const [accepted] = await whileWriting(answer, sweep);
      expect(accepted.status).toBe(200);
      expect(await openRow(srId)).toEqual(['verificacion', null]);
      expect((await rowOf(srId)).approvedTotalCents).toBe(40_000);
      await release([srId]);
    });

    it('AL-20: con el barrido primero ⇒ `409 NO_LIVE_ADJUSTMENT`, línea intacta', async () => {
      const { srId, answer } = await revisionPendingOld();
      const before = JSON.stringify(await linesOf(srId));
      const reached = diferida();
      const go = diferida();
      // La respuesta ya leyó la solicitud viva; el barrido cierra antes de que escriba.
      const original = svc().versionRequired.bind(svc());
      jest.spyOn(svc(), 'versionRequired').mockImplementationOnce(async (...args: unknown[]) => {
        reached.abrir();
        await go.promesa;
        return original(...args);
      });
      const answering = answer().then((res) => res);
      try {
        await reached.promesa;
        await sweep();
        expect((await rowOf(srId)).status).toBe('abandonada');
      } finally {
        go.abrir();
      }
      const res = await answering;
      expect(res.status).toBe(409);
      expect(errorOf(res).code).toBe('NO_LIVE_ADJUSTMENT');
      expect(JSON.stringify(await linesOf(srId))).toBe(before);
      await release([srId]);
    });

    /** Ajuste enviado hace 8 días con la solicitud `recibida`; se verifica por la puerta. */
    async function adjustedOnArrival(): Promise<string> {
      const { srId, ids } = await create(1);
      await h.prisma.sellRequest.update({ where: { id: srId }, data: { status: 'recibida', receivedAt: ago(9) } });
      expect((await decide(ids[0], { decision: 'adjust', approvedPriceCents: LINE })).status).toBe(200);
      await h.prisma.sellRequest.update({ where: { id: srId }, data: { adjustmentSentAt: ago(8) } });
      expect((await post(`/admin/buylist/${srId}/verify`, op)).status).toBe(200);
      return srId;
    }

    it('AL-21: ajuste en `recibida` hace 8 días, verificado hoy ⇒ no vence y `accept` da `200`', async () => {
      const srId = await adjustedOnArrival();
      await sweep();
      expect(await openRow(srId)).toEqual(['verificacion', null]);
      expect((await respond(srId, 'accept')).status).toBe(200);
      await release([srId]);
    });

    it('AL-21: verificado hace 8 días ⇒ `rechazada`', async () => {
      const srId = await adjustedOnArrival();
      await h.prisma.sellRequest.update({ where: { id: srId }, data: { verifiedAt: ago(8) } });
      await sweep();
      expect((await rowOf(srId)).status).toBe('rechazada');
      await release([srId]);
    });
  });
});
