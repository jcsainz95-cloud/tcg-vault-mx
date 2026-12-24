/**
 * `baja-aceptada.e2e-spec.ts` — **§BAJA-ACEPTADA** (`docs/API_CONTRACT_BAJA_ACEPTADA.md`): lo que el vendedor aceptó es
 * lo que se paga. Propiedad: backend. Postgres real; las puertas van por HTTP. Lo que no se puede fabricar por la puerta
 * (una fila ya mal, lo recibido valiendo más) se siembra por Prisma y se dice.
 */
import { E2EHarness } from './helpers/e2e-app';
import { pinBuylistEsDialsOff } from './helpers/buylist-es-dials';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_CARDS, E2E_USERS } from '../../prisma/e2e-fixtures';
import { BuylistService } from '../../src/modules/buylist/buylist.service';
import { diferida } from './helpers/row-lock-barrier';

/** CLABE válida (18 dígitos). */
const CLABE = '012345678901234567';
/** Centavos. El neto es la línea menos el envío `F` de la oferta. */
const OFFERED = 50_000;
const ACCEPTED = 40_000;

describe('E2E — §BAJA-ACEPTADA', () => {
  let h: E2EHarness;
  let restoreEsDials: (() => Promise<void>) | undefined;
  let cus: string;
  let op: string;
  let adm: string;
  let cardId: string;
  let addressId: string;
  const created: string[] = [];

  const post = (path: string, token: string, json?: Record<string, unknown>) => h.api('POST', path, { token, json });
  const decide = (itemId: string, json: Record<string, unknown>) =>
    h.api('PATCH', `/admin/buylist/items/${itemId}/decision`, { token: op, json });
  const approve = (itemId: string) => decide(itemId, { decision: 'approve' });
  const pay = (srId: string, expectedNetCents: number) =>
    post(`/admin/buylist/${srId}/pay-spei`, adm, { speiReference: 'SPEI-BAJA', expectedNetCents });
  const errorOf = (res: { body: unknown }) => (res.body as { error: { code: string; details?: Record<string, unknown> } }).error;
  const rowOf = async (srId: string) => (await h.prisma.sellRequest.findUnique({ where: { id: srId } }))!;
  const lineOf = async (itemId: string) => (await h.prisma.sellRequestItem.findUnique({ where: { id: itemId } }))!;
  /** La base es compartida y el vendedor de prueba tiene topes: lo anterior deja de contar. */
  const release = () =>
    h.prisma.sellRequest.updateMany({ where: { id: { in: created } }, data: { status: 'rechazada', closedAt: new Date() } });

  interface Sale {
    srId: string;
    itemId: string;
    fee: number;
    /** Lo que suma la segunda línea, si la hay. */
    rest: number;
    accept: () => ReturnType<typeof post>;
    decline: () => ReturnType<typeof post>;
  }

  /**
   * Oferta de 50000 por línea, recibida y verificada. `withOther` añade una segunda línea comprada y ya aprobada: con
   * una sola, rechazar o declinar cierra la solicitud entera y ya no hay `approve` posible.
   */
  async function sale(withOther = false): Promise<Sale> {
    const res = await post('/buylist/requests', cus, {
      items: Array.from({ length: withOther ? 2 : 1 }, () => ({ cardId, productType: 'raw', rawCondition: 'NM' })),
      clabe: CLABE,
      addressId,
    });
    expect([res.status, res.status === 201 ? '' : res.body]).toEqual([201, '']);
    const srId = (res.body as { sellRequestId: string }).sellRequestId;
    created.push(srId);
    const detail = await h.api('GET', `/admin/buylist/${srId}`, { token: adm });
    const ids = (detail.body as { items: { id: string }[] }).items.map((i) => i.id);
    const offered = await post(`/admin/buylist/${srId}/offer`, op, {
      lines: ids.map((itemId) => ({
        itemId,
        decision: 'buy',
        overridePriceCents: OFFERED,
        overrideReason: 'precio fijado en la prueba',
      })),
    });
    expect(offered.status).toBe(200);
    expect((await post(`/buylist/requests/${srId}/offer-response`, cus, { decision: 'accept' })).status).toBe(200);
    expect((await post(`/admin/buylist/${srId}/confirm-shipment`, op, {})).status).toBe(200);
    expect((await post(`/admin/buylist/${srId}/receive`, op)).status).toBe(200);
    expect((await post(`/admin/buylist/${srId}/verify`, op)).status).toBe(200);
    const fee = (await rowOf(srId)).offerShippingFeeCents!;
    expect(fee).toBeGreaterThan(0);
    if (withOther) expect((await approve(ids[1])).status).toBe(200);
    const respond = (json: Record<string, unknown>) => () =>
      post(`/buylist/requests/${srId}/items/${ids[0]}/revision-response`, cus, json);
    return {
      srId,
      itemId: ids[0],
      fee,
      rest: withOther ? OFFERED : 0,
      accept: respond({ decision: 'accept', expectedRevisedPriceCents: ACCEPTED }),
      decline: respond({ decision: 'decline' }),
    };
  }

  async function revise(s: Sale): Promise<void> {
    const res = await post(`/admin/buylist/items/${s.itemId}/revise-price`, op, {
      revisedPriceCents: ACCEPTED,
      reasonCode: 'condition_mismatch',
    });
    expect(res.status).toBe(200);
  }

  async function accepted(withOther = false): Promise<Sale> {
    const s = await sale(withOther);
    await revise(s);
    expect((await s.accept()).status).toBe(200);
    return s;
  }

  const reject = async (s: Sale) => {
    const res = await decide(s.itemId, { decision: 'reject', reasonCode: 'other', reason: 'rechazo de la prueba' });
    expect([res.status, res.status === 200 ? '' : res.body]).toEqual([200, '']);
  };

  /** La línea y el total en `cents`, y el pago del neto correspondiente sella lo mismo. */
  async function expectPaidAt(s: Sale, cents: number): Promise<void> {
    expect((await lineOf(s.itemId)).approvedPriceCents).toBe(cents);
    const total = cents + s.rest;
    expect((await rowOf(s.srId)).approvedTotalCents).toBe(total);
    expect((await pay(s.srId, total - s.fee)).status).toBe(200);
    const row = await rowOf(s.srId);
    expect([row.status, row.approvedTotalCents, row.payoutNetCents]).toEqual(['pagada', total, total - s.fee]);
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    restoreEsDials = await pinBuylistEsDialsOff(h.prisma);
    await seedE2E(h.prisma);
    cus = await h.login(E2E_USERS.customer2.email, E2E_USERS.customer2.password);
    op = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    adm = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    cardId = (await h.prisma.card.findUnique({ where: { externalId: E2E_CARDS.charizard.externalId } }))!.id;
    const u = await h.prisma.user.findUnique({ where: { email: E2E_USERS.customer2.email } });
    addressId = (await h.prisma.address.findFirst({ where: { userId: u!.id } }))!.id;
  });

  afterAll(async () => {
    await release();
    await restoreEsDials?.();
    await h?.close();
  });

  // El tope mensual del vendedor de prueba cuenta lo vivo y lo pagado: cada caso empieza sin lo anterior.
  beforeEach(() => release());
  afterEach(() => jest.restoreAllMocks());

  it('BA-1: aceptar y `approve` ⇒ línea y total 40000, neto 40000−F, y `pay-spei` sella lo mismo', async () => {
    const s = await accepted();
    expect((await approve(s.itemId)).status).toBe(200);
    const detail = await h.api('GET', `/admin/buylist/${s.srId}`, { token: adm });
    expect((detail.body as { payout: { netCents: number } }).payout.netCents).toBe(ACCEPTED - s.fee);
    await expectPaidAt(s, ACCEPTED);
  });

  it('BA-1 (regla 1): `accepted` sin precio revisado ⇒ `500 OFFERED_PRICE_MISSING`, sin escribir; nunca lo ofertado', async () => {
    const s = await accepted();
    // No alcanzable por las puertas: se siembra.
    await h.prisma.sellRequestItem.update({ where: { id: s.itemId }, data: { revisedPriceCents: null } });
    const before = JSON.stringify(await lineOf(s.itemId));
    const res = await approve(s.itemId);
    expect(res.status).toBe(500);
    expect(errorOf(res).code).toBe('OFFERED_PRICE_MISSING');
    expect(JSON.stringify(await lineOf(s.itemId))).toBe(before);
  });

  it('BA-2: aceptar, `reject`, `approve` ⇒ 40000', async () => {
    const s = await accepted(true);
    await reject(s);
    expect((await lineOf(s.itemId)).approvedPriceCents).toBeNull();
    expect((await approve(s.itemId)).status).toBe(200);
    await expectPaidAt(s, ACCEPTED);
  });

  it('BA-3: lo recibido vale 60000 ⇒ se paga lo aceptado, 40000', async () => {
    const s = await accepted();
    // Lo recibido valiendo más se siembra con la forma que escribe la versión recibida.
    await h.prisma.sellRequestItem.update({
      where: { id: s.itemId },
      data: { receivedVersionSet: true, receivedBreakdown: { source: 'received', finalOfferCents: 60_000 } },
    });
    expect((await approve(s.itemId)).status).toBe(200);
    await expectPaidAt(s, ACCEPTED);
  });

  it('BA-4: `approve` con la baja `pending` ⇒ 50000 y la retira', async () => {
    const s = await sale();
    await revise(s);
    expect((await approve(s.itemId)).status).toBe(200);
    expect((await lineOf(s.itemId)).revisionState).toBe('cancelled');
    await expectPaidAt(s, OFFERED);
  });

  it('BA-4: `approve` sin baja ⇒ 50000', async () => {
    const s = await sale();
    expect((await approve(s.itemId)).status).toBe(200);
    await expectPaidAt(s, OFFERED);
  });

  it('BA-4: `approve` con la baja `declined` ⇒ 50000', async () => {
    const s = await sale(true);
    await revise(s);
    expect((await s.decline()).status).toBe(200);
    expect((await approve(s.itemId)).status).toBe(200);
    expect((await lineOf(s.itemId)).revisionState).toBe('declined');
    await expectPaidAt(s, OFFERED);
  });

  /** `accepted` con 50000 (lo que dejaba el `approve` de antes): no se puede fabricar por la puerta. */
  async function broken(itemStatus: 'aprobada' | 'convertida_inventario'): Promise<Sale> {
    const s = await accepted();
    await h.prisma.sellRequestItem.update({ where: { id: s.itemId }, data: { itemStatus, approvedPriceCents: OFFERED } });
    await h.prisma.sellRequest.update({ where: { id: s.srId }, data: { approvedTotalCents: OFFERED } });
    return s;
  }

  describe('BA-5 — una fila que ya está mal se corrige al pagar', () => {
    it.each(['aprobada', 'convertida_inventario'] as const)(
      'BA-5 (%s): el neto viejo da `409 PAYOUT_CHANGED` sin pago y con la línea ya en 40000; el nuevo, `200`',
      async (itemStatus) => {
        const s = await broken(itemStatus);
        const res = await pay(s.srId, OFFERED - s.fee);
        expect(res.status).toBe(409);
        expect(errorOf(res).code).toBe('PAYOUT_CHANGED');
        expect(errorOf(res).details).toMatchObject({ currentNetCents: ACCEPTED - s.fee });
        const row = await rowOf(s.srId);
        expect([row.status === 'pagada', row.paidAt, row.closedAt]).toEqual([false, null, null]);
        await expectPaidAt(s, ACCEPTED);
      },
    );

    it('BA-5 (regla 4): una solicitud ya pagada no se reescribe', async () => {
      const s = await broken('aprobada');
      await h.prisma.sellRequest.update({ where: { id: s.srId }, data: { status: 'pagada', paidAt: new Date(), closedAt: new Date() } });
      expect((await pay(s.srId, OFFERED - s.fee)).status).toBe(200);
      expect((await lineOf(s.itemId)).approvedPriceCents).toBe(OFFERED);
      expect((await rowOf(s.srId)).approvedTotalCents).toBe(OFFERED);
    });
  });

  describe('BA-7 — una fila ya mal que se convierte antes de pagarse nace con el costo aceptado', () => {
    const convert = (itemId: string) => post(`/admin/buylist/items/${itemId}/convert-to-inventory`, adm, {});
    const costOf = async (itemId: string) =>
      (await h.prisma.inventoryItem.findFirst({ where: { sourceSellRequestItemId: itemId } }))!.acquisitionCostCents;

    it('BA-7: sin `paidAt` ⇒ costo 40000, y la línea no se escribe aquí', async () => {
      const s = await broken('aprobada');
      expect((await convert(s.itemId)).status).toBe(200);
      expect(await costOf(s.itemId)).toBe(ACCEPTED);
      expect((await lineOf(s.itemId)).approvedPriceCents).toBe(OFFERED);
    });

    it('BA-7: con `paidAt` ⇒ costo 50000, lo que se pagó', async () => {
      const s = await broken('aprobada');
      await h.prisma.sellRequest.update({ where: { id: s.srId }, data: { status: 'pagada', paidAt: new Date(), closedAt: new Date() } });
      expect((await convert(s.itemId)).status).toBe(200);
      expect(await costOf(s.itemId)).toBe(OFFERED);
    });

    it('BA-7 (carrera): `pay-spei` corrige y paga entre la lectura de la línea y el alta ⇒ costo 40000', async () => {
      const s = await broken('aprobada');
      const items = h.prisma.sellRequestItem;
      const original = items.findUnique.bind(items) as (args: unknown) => Promise<unknown>;
      let paid: number | undefined;
      // La primera lectura de la línea es la de la conversión: se entrega YA leída (vieja) después de pagar.
      const spy = jest.spyOn(items, 'findUnique').mockImplementationOnce(((args: unknown) =>
        (async () => {
          const stale = await original(args);
          expect((await pay(s.srId, OFFERED - s.fee)).status).toBe(409);
          paid = (await pay(s.srId, ACCEPTED - s.fee)).status;
          return stale;
        })()) as never);
      try {
        expect((await convert(s.itemId)).status).toBe(200);
      } finally {
        spy.mockRestore();
      }
      expect(paid).toBe(200);
      expect(await costOf(s.itemId)).toBe(ACCEPTED);
      expect((await lineOf(s.itemId)).approvedPriceCents).toBe(ACCEPTED);
    });
  });

  describe('BA-6 — `approve` contra `accept` al mismo instante', () => {
    it('BA-6: `approve` pausado tras leer `pending`, entra `accept` ⇒ `409` y la línea queda en 40000', async () => {
      const s = await sale();
      await revise(s);
      const svc = h.app.get(BuylistService) as any;
      const reached = diferida();
      const go = diferida();
      const original = svc.assertApprovedPriceWithinCap.bind(svc);
      jest.spyOn(svc, 'assertApprovedPriceWithinCap').mockImplementationOnce(async (...args: unknown[]) => {
        reached.abrir();
        await go.promesa;
        return original(...args);
      });
      const approving = approve(s.itemId).then((res) => res);
      try {
        await reached.promesa;
        expect((await s.accept()).status).toBe(200);
      } finally {
        go.abrir();
      }
      expect((await approving).status).toBe(409);
      const line = await lineOf(s.itemId);
      expect([line.revisionState, line.approvedPriceCents]).toEqual(['accepted', ACCEPTED]);
      expect((await rowOf(s.srId)).approvedTotalCents).toBe(ACCEPTED);
    });

    it('BA-6: N=30 a la vez ⇒ nunca `accepted` con 50000', async () => {
      const seen: string[] = [];
      for (let i = 0; i < 30; i++) {
        await release();
        const s = await sale();
        await revise(s);
        const [a, b] = await Promise.all([approve(s.itemId), s.accept()]);
        const line = await lineOf(s.itemId);
        seen.push(`${a.status}/${b.status} ${line.revisionState} ${line.approvedPriceCents}`);
      }
      // Gana uno solo: o se aceptó (40000) o el `approve` retiró la baja (50000, `cancelled`).
      expect(seen.filter((x) => !/^(409\/200 accepted 40000|200\/409 cancelled 50000|200\/200 accepted 40000)$/.test(x))).toEqual([]);
      process.stdout.write(`BA-6 ${JSON.stringify(seen.reduce<Record<string, number>>((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {}))}\n`);
    });
  });
});
