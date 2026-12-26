/**
 * `baja-aceptada.e2e-spec.ts` — **§BAJA-ACEPTADA** (`docs/API_CONTRACT_BAJA_ACEPTADA.md`): lo que el vendedor aceptó es
 * lo que se paga. Propiedad: backend. Postgres real; las puertas van por HTTP. Lo que no se puede fabricar por la puerta
 * (una fila ya mal, lo recibido valiendo más) se siembra por Prisma y se dice.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { Prisma, PrismaClient } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { pinBuylistEsDialsOff } from './helpers/buylist-es-dials';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_CARDS, E2E_USERS } from '../../prisma/e2e-fixtures';
import { BuylistService } from '../../src/modules/buylist/buylist.service';
import { countingLineWhere, SELL_REQUEST_TERMINAL_STATES } from '../../src/common/sell-request-states';
import { diferida } from './helpers/row-lock-barrier';

/** CLABE válida (18 dígitos). */
const CLABE = '012345678901234567';
/** Centavos. El neto es la línea menos el envío `F` de la oferta. */
const OFFERED = 50_000;
const ACCEPTED = 40_000;
/** Regla 6: se ejecuta el TEXTO del fichero que corre `migrate deploy`, no una copia. */
const MIGRATION = join(__dirname, '../../prisma/migrations/20270116000000_baja_aceptada_restore_price/migration.sql');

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
    h.prisma.sellRequest.updateMany({
      where: { id: { in: created } },
      data: { status: 'rechazada', closedAt: new Date(), paidAt: null }, // `paidAt` cuenta para el tope mensual
    });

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
  async function sale(withOther = false, lineCount = withOther ? 2 : 1): Promise<Sale> {
    const res = await post('/buylist/requests', cus, {
      items: Array.from({ length: lineCount }, () => ({ cardId, productType: 'raw', rawCondition: 'NM' })),
      clabe: CLABE,
      addressId,
    });
    expect([res.status, res.status === 201 ? '' : res.body]).toEqual([201, '']);
    const srId = (res.body as { sellRequestId: string }).sellRequestId;
    created.push(srId);
    const detail = await h.api('GET', `/admin/buylist/${srId}`, { token: adm });
    const ids = (detail.body as { items: { id: string }[] }).items.map((i) => i.id);
    // Con cuatro líneas la oferta pasa del tope del operador: la emite el super-admin.
    const offered = await post(`/admin/buylist/${srId}/offer`, lineCount > 2 ? adm : op, {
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

  const auditsOf = (itemIds: string[]) =>
    h.prisma.auditLog.findMany({
      where: { action: 'buylist.item.accepted_price_restore', entityId: { in: itemIds } },
      orderBy: { createdAt: 'asc' },
    });
  const seedRow = (srId: string, data: Record<string, unknown>) => h.prisma.sellRequest.update({ where: { id: srId }, data });
  const seedLine = (itemId: string, data: Record<string, unknown>) =>
    h.prisma.sellRequestItem.update({ where: { id: itemId }, data });
  /**
   * Las sentencias del fichero (`SET …`, `DO …`, `RESET …`), una a una: el driver de Prisma prepara cada consulta y una
   * preparada no admite varias. `migrate deploy` manda el fichero entero en una sola consulta (una transacción
   * implícita); aquí van en la misma transacción.
   */
  const runMigrationOn = async (tx: Prisma.TransactionClient) => {
    const statements = readFileSync(MIGRATION, 'utf8')
      .split(/^(?=DO \$\$)|(?<=^END \$\$;\n)/m)
      .filter((sql) => sql.replace(/--.*$/gm, '').trim() !== '');
    for (const sql of statements) await tx.$executeRawUnsafe(sql);
  };
  const runMigration = () => h.prisma.$transaction(runMigrationOn, { timeout: 60_000 });
  /** La solicitud y sus líneas tal cual están guardadas. */
  const snapshot = async (srId: string) =>
    JSON.stringify([await rowOf(srId), await h.prisma.sellRequestItem.findMany({ where: { sellRequestId: srId }, orderBy: { id: 'asc' } })]);
  /** El agregado del servidor (`countingLineWhere()`); `null` si ninguna línea cuenta. */
  const linesTotal = async (srId: string) =>
    (await h.prisma.sellRequestItem.aggregate({ where: { sellRequestId: srId, ...countingLineWhere() }, _sum: { approvedPriceCents: true } }))
      ._sum.approvedPriceCents;

  describe('BA-8 — la migración corrige al desplegar las ventas por pagar que estuvieran mal', () => {
    it('BA-8: sin filas mal, correr el SQL no cambia nada', async () => {
      const s = await accepted();
      const before = await snapshot(s.srId);
      const count = () => h.prisma.auditLog.count({ where: { action: 'buylist.item.accepted_price_restore' } });
      const audits = await count();
      await runMigration();
      expect(await snapshot(s.srId)).toBe(before);
      expect(await count()).toBe(audits);
    });

    it('BA-8: filas mal ⇒ aceptado y total del servidor, sin intentar pagar; las aparte intactas; dos corridas, un asiento', async () => {
      // La principal: cuatro líneas, todas con precio. 0 = mal · 1 = `rechazada` · 2 = `skip` · 3 = sin `offerDecision`.
      const main = await sale(false, 4);
      await revise(main);
      expect((await main.accept()).status).toBe(200);
      const ids = (await h.prisma.sellRequestItem.findMany({ where: { sellRequestId: main.srId, id: { not: main.itemId } } })).map((i) => i.id);
      // La `rechazada` y la `skip` tienen además forma de «mal» por lo demás: el estado de la línea decide.
      const looksOff = { revisionState: 'accepted', approvedPriceCents: OFFERED, revisedPriceCents: ACCEPTED };
      await release();
      const nothing = await broken('aprobada');
      await release();
      const plain = await broken('convertida_inventario');
      await release();
      const apart: { name: string; sale: Sale; data: Record<string, unknown> }[] = [];
      for (const [name, data] of [
        ['paidAt', { status: 'aprobada', closedAt: null, paidAt: new Date() }],
        ['closedAt', { status: 'aprobada', closedAt: new Date(), paidAt: null }],
        ...SELL_REQUEST_TERMINAL_STATES.map((status) => [status, { status, closedAt: null, paidAt: null }] as const),
      ] as const) {
        apart.push({ name, sale: await broken('aprobada'), data });
        await release();
      }
      expect(apart.map((a) => a.name)).toEqual(['paidAt', 'closedAt', 'pagada', 'rechazada', 'abandonada', 'expirada']);
      for (const a of apart) await seedRow(a.sale.srId, a.data);

      await seedLine(main.itemId, { approvedPriceCents: OFFERED });
      await seedLine(ids[0], { ...looksOff, itemStatus: 'rechazada' });
      await seedLine(ids[1], { itemStatus: 'aprobada', offerDecision: 'skip', approvedPriceCents: 7_000 });
      await seedLine(ids[2], { itemStatus: 'aprobada', offerDecision: null, approvedPriceCents: 3_000 });
      // Guardan más que lo revisado, pero la baja NO se aceptó: ahí el precio mayor es el bueno. Van `skip` para no
      // mover el total que se comprueba abajo; a la línea la decide `revisionState`, no `offerDecision`.
      // Se añaden directo en la base: con seis líneas la venta de prueba pasaría el umbral de identificación.
      const notAccepted: string[] = [];
      for (const revisionState of ['declined', 'cancelled'] as const) {
        const line = await h.prisma.sellRequestItem.create({
          data: {
            sellRequestId: main.srId,
            cardId,
            productType: 'raw',
            rawCondition: 'NM',
            revisionState,
            itemStatus: 'aprobada',
            offerDecision: 'skip',
            approvedPriceCents: OFFERED,
            revisedPriceCents: ACCEPTED,
          },
        });
        notAccepted.push(line.id);
      }
      await seedRow(main.srId, { status: 'aprobada', closedAt: null, approvedTotalCents: 99_999 });
      // Ninguna línea cuenta (la mal es `skip`): el total queda nulo, como lo deja el recálculo del servidor.
      await seedLine(nothing.itemId, { offerDecision: 'skip' });
      await seedRow(nothing.srId, { status: 'aprobada', closedAt: null });
      // Una de una sola línea, como las de verdad: su neto es el que leen mesa y «Por pagar».
      await seedRow(plain.srId, { status: 'aprobada', closedAt: null });

      const untouched = await Promise.all(apart.map((a) => snapshot(a.sale.srId)));
      const others = (await h.prisma.sellRequestItem.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' } }));

      await runMigration();
      const afterFirst = [await snapshot(main.srId), await snapshot(nothing.srId)];
      await runMigration();
      expect([await snapshot(main.srId), await snapshot(nothing.srId)]).toEqual(afterFirst);

      expect((await lineOf(main.itemId)).approvedPriceCents).toBe(ACCEPTED);
      expect(await h.prisma.sellRequestItem.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' } })).toEqual(others);
      for (const [n, revisionState] of ['declined', 'cancelled'].entries()) {
        const line = await lineOf(notAccepted[n]);
        expect([line.revisionState, line.approvedPriceCents, line.revisedPriceCents]).toEqual([revisionState, OFFERED, ACCEPTED]);
      }
      expect(await auditsOf(notAccepted)).toEqual([]);
      expect((await rowOf(main.srId)).approvedTotalCents).toBe(ACCEPTED + 3_000);
      expect((await rowOf(main.srId)).approvedTotalCents).toBe(await linesTotal(main.srId));
      expect((await lineOf(nothing.itemId)).approvedPriceCents).toBe(ACCEPTED);
      expect((await rowOf(nothing.srId)).approvedTotalCents).toBeNull();
      expect(await linesTotal(nothing.srId)).toBeNull();
      for (const [n, a] of apart.entries()) expect([a.name, await snapshot(a.sale.srId)]).toEqual([a.name, untouched[n]]);

      expect((await lineOf(plain.itemId)).approvedPriceCents).toBe(ACCEPTED);
      expect((await rowOf(plain.srId)).approvedTotalCents).toBe(ACCEPTED);
      const audits = await auditsOf([main.itemId, ...ids, nothing.itemId, plain.itemId, ...apart.map((a) => a.sale.itemId)]);
      expect(audits.map((a) => a.entityId).sort()).toEqual([main.itemId, nothing.itemId, plain.itemId].sort());
      expect(audits.find((a) => a.entityId === main.itemId)).toMatchObject({
        actorUserId: null,
        actorRole: null,
        entityType: 'SellRequestItem',
        before: { approvedPriceCents: OFFERED },
        after: { approvedPriceCents: ACCEPTED, sellRequestId: main.srId },
      });

      // Las pantallas, sin intentar pagar.
      const admin = (await h.api('GET', `/admin/buylist/${main.srId}`, { token: adm })).body as {
        approvedTotalCents: number;
        payout: { netCents: number };
        items: { id: string; approvedPriceCents: number | null }[];
      };
      expect(admin.approvedTotalCents).toBe(ACCEPTED + 3_000);
      const plainAdmin = (await h.api('GET', `/admin/buylist/${plain.srId}`, { token: adm })).body as typeof admin;
      expect([plainAdmin.approvedTotalCents, plainAdmin.payout.netCents]).toEqual([ACCEPTED, ACCEPTED - plain.fee]);
      // Del vendedor solo las líneas (`items[]`): `offer` es el neto congelado de la oferta y este lote no lo mueve.
      const seller = (await h.api('GET', `/buylist/requests/${main.srId}`, { token: cus })).body as typeof admin;
      for (const view of [admin, seller]) {
        expect(view.items.find((i) => i.id === main.itemId)!.approvedPriceCents).toBe(ACCEPTED);
      }
    });
  });

  describe('BA-12 a BA-16 — la migración contra quien tiene tomado algo (regla 6, reintento)', () => {
    /** Dos solicitudes vivas, cada una con su fila mal; `a` < `b` por id, que es el orden en que el SQL las toma. */
    async function twoBroken(): Promise<[Sale, Sale]> {
      await release();
      const first = await broken('aprobada');
      await release();
      const second = await broken('aprobada');
      const [a, b] = [first, second].sort((x, y) => (x.srId < y.srId ? -1 : 1));
      for (const s of [a, b]) await seedRow(s.srId, { status: 'aprobada', closedAt: null });
      return [a, b];
    }

    /** Como la fusión de versiones manuales: escribe la línea sin tomar la solicitud. No cambia valores. */
    const touch = (tx: Prisma.TransactionClient, itemId: string) =>
      tx.$executeRaw`UPDATE "SellRequestItem" SET "cardProductId" = "cardProductId" WHERE "id" = ${itemId}`;
    const pidOf = async (tx: Prisma.TransactionClient) =>
      (await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0].pid;
    const isWaiting = async (pid: number) =>
      (await h.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_locks WHERE pid = ${pid} AND NOT granted`)[0].n > 0;

    /** No es un `sleep` de sincronización: se comprueba en `pg_locks` y, si no llega, la prueba revienta. */
    async function until(cond: () => Promise<boolean>, what: string): Promise<void> {
      const end = Date.now() + 10_000;
      while (!(await cond())) {
        if (Date.now() > end) throw new Error(what);
        await new Promise((r) => setTimeout(r, 20));
      }
    }

    /** El SQL de la migración en su propia sesión, con un ajuste local si se pide. Nunca rechaza: devuelve cómo acabó. */
    const migrationIn = (setting?: string, onPid: (pid: number) => void = () => undefined): Promise<string> =>
      h.prisma
        .$transaction(
          async (tx) => {
            if (setting) await tx.$executeRawUnsafe(`SET LOCAL ${setting}`);
            onPid(await pidOf(tx));
            await runMigrationOn(tx);
          },
          { timeout: 60_000 },
        )
        .then(
          () => 'sin error',
          (e: Error) => e.message,
        );

    it('BA-12: interbloqueo con la migración de víctima ⇒ reintenta, corrige las dos y deja un asiento por línea (5/5)', async () => {
      for (let round = 1; round <= 5; round++) {
        const [a, b] = await twoBroken();
        const holdsB = diferida();
        const sqlIsWaiting = diferida();
        let rivalPid = 0;
        const rival = h.prisma
          .$transaction(
            async (tx) => {
              // El rival tarda más en mirar el ciclo que el SQL: la víctima es el SQL.
              await tx.$executeRawUnsafe(`SET LOCAL deadlock_timeout = '10s'`);
              rivalPid = await pidOf(tx);
              await touch(tx, b.itemId);
              holdsB.abrir();
              await sqlIsWaiting.promesa;
              await touch(tx, a.itemId);
            },
            { timeout: 60_000 },
          )
          .then(
            () => 'confirmó',
            (e: Error) => e.message,
          );
        await holdsB.promesa;
        let sqlPid = 0;
        const started = Date.now();
        const sql = migrationIn(`deadlock_timeout = '2s'`, (pid) => (sqlPid = pid));
        try {
          await until(async () => sqlPid !== 0 && isWaiting(sqlPid), 'el SQL no quedó esperando la línea de B');
        } finally {
          sqlIsWaiting.abrir();
        }
        // Los dos esperando a la vez = hay ciclo: el SQL ya tenía tomada la línea de A.
        await until(() => isWaiting(rivalPid), 'el rival no quedó esperando: no hubo ciclo');

        expect([round, await rival, await sql]).toEqual([round, 'confirmó', 'sin error']);
        // 2 s hasta que Postgres ve el ciclo + 1 s de pausa antes del segundo intento.
        expect(Date.now() - started).toBeGreaterThanOrEqual(3_000);
        for (const s of [a, b]) {
          expect((await lineOf(s.itemId)).approvedPriceCents).toBe(ACCEPTED);
          expect((await rowOf(s.srId)).approvedTotalCents).toBe(ACCEPTED);
        }
        expect((await auditsOf([a.itemId, b.itemId])).map((x) => x.entityId).sort()).toEqual([a.itemId, b.itemId].sort());
      }
    }, 120_000);

    it('BA-13: cinco intentos sin poder ⇒ termina sin error, no toca nada, deja un `_deferred` por solicitud y el pago paga lo aceptado', async () => {
      const [a, b] = await twoBroken();
      const before = [await snapshot(a.srId), await snapshot(b.srId)];
      const held = diferida();
      const free = diferida();
      const rival = h.prisma.$transaction(
        async (tx) => {
          await touch(tx, b.itemId);
          held.abrir();
          await free.promesa;
        },
        { timeout: 60_000 },
      );
      await held.promesa;
      const started = Date.now();
      let outcome: string;
      try {
        // La sesión NO fija `lock_timeout`: la espera la acota el propio SQL.
        outcome = await migrationIn();
      } finally {
        free.abrir();
        await rival;
      }
      expect(outcome).toBe('sin error');
      // 5 intentos de 5 s + 4 pausas de 1 s.
      expect(Date.now() - started).toBeGreaterThanOrEqual(29_000);
      // Ni siquiera la de A, que cada intento llegó a corregir: el bloque entero se deshace.
      expect([await snapshot(a.srId), await snapshot(b.srId)]).toEqual(before);
      expect(await auditsOf([a.itemId, b.itemId])).toEqual([]);
      const deferred = await h.prisma.auditLog.findMany({
        where: { action: 'buylist.request.accepted_price_restore_deferred', entityId: { in: [a.srId, b.srId] } },
      });
      expect(deferred.map((d) => d.entityId).sort()).toEqual([a.srId, b.srId]);
      for (const d of deferred) {
        expect(d).toMatchObject({ entityType: 'SellRequest', actorUserId: null, actorRole: null, before: null });
        expect(d.after).toEqual({ attempts: 5, sqlstate: '55P03' });
      }

      const stale = await pay(a.srId, OFFERED - a.fee);
      expect([stale.status, errorOf(stale).code]).toEqual([409, 'PAYOUT_CHANGED']);
      await expectPaidAt(a, ACCEPTED);
    }, 120_000);

    it('BA-14: cualquier otro error NO se atrapa: el SQL falla y no queda nada', async () => {
      const [a, b] = await twoBroken();
      const before = [await snapshot(a.srId), await snapshot(b.srId)];
      let outcome = 'sin error';
      // El disparador nace y muere en la transacción: siempre se deshace.
      await h.prisma
        .$transaction(async (tx) => {
          await tx.$executeRawUnsafe(
            `CREATE FUNCTION pg_temp.ba_otro_error() RETURNS trigger LANGUAGE plpgsql AS
             'BEGIN RAISE EXCEPTION ''otro error'' USING ERRCODE = ''check_violation''; END'`,
          );
          await tx.$executeRawUnsafe(
            `CREATE TRIGGER ba_otro_error BEFORE INSERT ON "AuditLog" FOR EACH ROW
             WHEN (NEW."action" = 'buylist.item.accepted_price_restore') EXECUTE FUNCTION pg_temp.ba_otro_error()`,
          );
          await runMigrationOn(tx).catch((e: Error) => (outcome = e.message));
          throw new Error('deshacer');
        })
        .catch((e: Error) => expect(e.message).toBe('deshacer'));
      expect(outcome).toContain('23514');
      expect([await snapshot(a.srId), await snapshot(b.srId)]).toEqual(before);
    });

    /** Otra transacción toma algo y no lo suelta hasta `free()`. Sin límite de sentencia propio. */
    async function holding(take: (tx: Prisma.TransactionClient) => Promise<unknown>): Promise<() => Promise<void>> {
      const held = diferida();
      const free = diferida();
      const rival = h.prisma.$transaction(
        async (tx) => {
          await tx.$executeRawUnsafe('SET LOCAL statement_timeout = 0');
          await take(tx);
          held.abrir();
          await free.promesa;
        },
        { timeout: 110_000 },
      );
      await held.promesa;
      return async () => {
        free.abrir();
        await rival;
      };
    }

    const deferredOf = (srIds: string[]) =>
      h.prisma.auditLog.findMany({ where: { action: 'buylist.request.accepted_price_restore_deferred', entityId: { in: srIds } } });

    it('BA-15: ni el rastro se puede escribir (`AuditLog` tomado) ⇒ termina sin error y no queda nada', async () => {
      const [a, b] = await twoBroken();
      const before = [await snapshot(a.srId), await snapshot(b.srId)];
      const free = await holding((tx) => tx.$executeRawUnsafe('LOCK TABLE "AuditLog" IN SHARE MODE'));
      const started = Date.now();
      const sql = migrationIn();
      let timer: NodeJS.Timeout | undefined;
      let outcome: string;
      try {
        const tooLong = new Promise<string>((r) => (timer = setTimeout(() => r('no termina'), 45_000)));
        outcome = await Promise.race([sql, tooLong]);
      } finally {
        clearTimeout(timer);
        await free();
        await sql;
      }
      expect(outcome).toBe('sin error');
      // 5 intentos de 5 s + 4 pausas + 5 s del `INSERT` diferido.
      expect(Date.now() - started).toBeGreaterThanOrEqual(34_000);
      expect([await snapshot(a.srId), await snapshot(b.srId)]).toEqual(before);
      expect(await auditsOf([a.itemId, b.itemId])).toEqual([]);
      expect(await deferredOf([a.srId, b.srId])).toEqual([]);
    }, 120_000);

    it('BA-16: la base corta las sentencias a los 3 s ⇒ difiere sin error, y la sesión sale como entró', async () => {
      const [a, b] = await twoBroken();
      const url = new URL(process.env.DATABASE_URL!);
      url.searchParams.set('connection_limit', '1');
      // Como `ALTER DATABASE/ROLE … SET`: es el valor POR DEFECTO de la sesión, al que vuelve `RESET`.
      url.searchParams.set('options', '-c statement_timeout=3s');
      // `URLSearchParams` escribe los espacios como `+`, que el driver no deshace.
      const session = new PrismaClient({ datasources: { db: { url: url.toString().replace(/\+/g, '%20') } } });
      const settings = async () =>
        (
          await session.$queryRawUnsafe<{ s: string; l: string }[]>(
            `SELECT current_setting('statement_timeout') AS s, current_setting('lock_timeout') AS l`,
          )
        )[0];
      try {
        const before = await settings();
        expect(before.s).toBe('3s');
        const free = await holding((tx) => touch(tx, b.itemId));
        let outcome: string;
        try {
          outcome = await session.$transaction(runMigrationOn, { timeout: 60_000 }).then(
            () => 'sin error',
            (e: Error) => e.message,
          );
        } finally {
          await free();
        }
        expect(outcome).toBe('sin error');
        expect((await deferredOf([a.srId, b.srId])).map((d) => d.entityId).sort()).toEqual([a.srId, b.srId]);
        expect(await settings()).toEqual(before);
      } finally {
        await session.$disconnect();
      }
    }, 120_000);
  });

  describe('BA-17 — una fila mal aún sin corregir se PUBLICA a lo aceptado (regla 8): lo que se lee es lo que se sella', () => {
    interface Line {
      id: string;
      approvedPriceCents?: number | null;
      agreedPriceCents?: number | null;
      revision?: { netIfAcceptedCents?: number | null } | null;
    }
    interface View {
      id?: string;
      sellRequestId?: string;
      approvedTotalCents?: number | null;
      payout?: { netCents: number; grossCents: number } | null;
      items: Line[];
      offer?: { lines: Line[] } | null;
    }
    const get = async <T = View>(path: string, token: string): Promise<T> => {
      const res = await h.api('GET', path, { token });
      expect([path, res.status]).toEqual([path, 200]);
      return res.body as T;
    };
    /** Las cuatro lecturas: detalle y lista del panel, detalle y lista del vendedor. */
    async function reads(s: Sale) {
      const admin = await get(`/admin/buylist/${s.srId}`, adm);
      const adminList = (await get<{ data: View[] }>(`/admin/buylist?q=${s.srId}`, adm)).data.find((r) => r.id === s.srId)!;
      const seller = await get(`/buylist/requests/${s.srId}`, cus);
      const sellerList = (await get<{ data: View[] }>('/buylist/requests', cus)).data.find((r) => r.sellRequestId === s.srId)!;
      return { admin, adminList, seller, sellerList };
    }
    const lineIn = (lines: Line[], s: Sale) => lines.find((l) => l.id === s.itemId)!.approvedPriceCents;

    async function expectPublished(s: Sale, cents: number): Promise<void> {
      const { admin, adminList, seller, sellerList } = await reads(s);
      expect([admin.approvedTotalCents, admin.payout!.netCents, lineIn(admin.items, s)]).toEqual([cents, cents - s.fee, cents]);
      expect(admin.items.find((l) => l.id === s.itemId)!.agreedPriceCents).toBe(cents);
      expect([adminList.approvedTotalCents, adminList.payout!.netCents, lineIn(adminList.items, s)]).toEqual([cents, cents - s.fee, cents]);
      expect([seller.approvedTotalCents, lineIn(seller.items, s), lineIn(seller.offer!.lines, s)]).toEqual([cents, cents, cents]);
      expect(lineIn(sellerList.items, s)).toBe(cents);
    }

    it.each(['aprobada', 'convertida_inventario'] as const)(
      'BA-17 (%s): panel y vendedor leen 40000 sin escribir nada, y `pay-spei` con la cifra leída paga a la primera',
      async (itemStatus) => {
        const s = await broken(itemStatus);
        const before = await snapshot(s.srId);
        await expectPublished(s, ACCEPTED);
        expect(await snapshot(s.srId)).toBe(before);
        expect(await auditsOf([s.itemId])).toEqual([]);
        const seen = (await get(`/admin/buylist/${s.srId}`, adm)).payout!.netCents;
        expect((await pay(s.srId, seen)).status).toBe(200);
        const row = await rowOf(s.srId);
        expect([row.status, row.payoutNetCents, (await lineOf(s.itemId)).approvedPriceCents]).toEqual(['pagada', ACCEPTED - s.fee, ACCEPTED]);
      },
    );

    it('BA-17: ya pagada se publica lo guardado, también si solo tiene `paidAt`', async () => {
      const s = await broken('aprobada');
      await seedRow(s.srId, { paidAt: new Date() });
      // Con estado no terminal (un pago que quedó a medias): manda `paidAt`.
      const half = await reads(s);
      expect([half.admin.approvedTotalCents, half.admin.payout!.netCents, lineIn(half.admin.items, s)]).toEqual([OFFERED, OFFERED - s.fee, OFFERED]);
      expect([half.seller.approvedTotalCents, lineIn(half.seller.items, s), lineIn(half.sellerList.items, s)]).toEqual([OFFERED, OFFERED, OFFERED]);
      await seedRow(s.srId, { status: 'pagada', payoutNetCents: OFFERED - s.fee });
      await expectPublished(s, OFFERED);
    });

    it('BA-17: aprobado 30000 con aceptado 40000 se publica 30000: la lectura tampoco sube', async () => {
      const s = await accepted();
      await seedLine(s.itemId, { approvedPriceCents: 30_000 });
      await seedRow(s.srId, { approvedTotalCents: 30_000 });
      await expectPublished(s, 30_000);
    });

    it('BA-17: la vista previa y «si el vendedor acepta» de OTRA línea parten de lo aceptado', async () => {
      const s = await sale(false, 2);
      await revise(s);
      expect((await s.accept()).status).toBe(200);
      await seedLine(s.itemId, { approvedPriceCents: OFFERED });
      await seedRow(s.srId, { approvedTotalCents: OFFERED });
      const other = (await h.prisma.sellRequestItem.findFirst({ where: { sellRequestId: s.srId, id: { not: s.itemId } } }))!.id;
      const preview = await get<{ payout: { grossCents: number; netCents: number } }>(
        `/admin/buylist/items/${other}/revise-price/preview?revisedPriceCents=10000`,
        adm,
      );
      expect([preview.payout.grossCents, preview.payout.netCents]).toEqual([ACCEPTED + 10_000, ACCEPTED + 10_000 - s.fee]);
      const res = await post(`/admin/buylist/items/${other}/revise-price`, op, { revisedPriceCents: 10_000, reasonCode: 'condition_mismatch' });
      expect(res.status).toBe(200);
      const detail = res.body as View;
      expect([detail.approvedTotalCents, lineIn(detail.items, s)]).toEqual([ACCEPTED, ACCEPTED]);
      expect(detail.items.find((l) => l.id === other)!.revision!.netIfAcceptedCents).toBe(ACCEPTED + 10_000 - s.fee);
    });

    it('BA-17: la respuesta de una acción (verificar otra vez) publica lo mismo', async () => {
      const s = await broken('aprobada');
      const res = await post(`/admin/buylist/${s.srId}/verify`, op);
      expect(res.status).toBe(200);
      const body = res.body as View;
      expect([body.approvedTotalCents, body.payout!.netCents]).toEqual([ACCEPTED, ACCEPTED - s.fee]);
      expect((await rowOf(s.srId)).approvedTotalCents).toBe(OFFERED);
    });

    it('BA-17: la respuesta de fijar la versión recibida de una línea mal dice 40000 y no escribe el precio', async () => {
      const s = await broken('aprobada');
      await seedLine(s.itemId, { language: 'es' });
      const res = await decide(s.itemId, { decision: 'approve', receivedLanguage: 'es' });
      expect([res.status, res.status === 200 ? '' : res.body]).toEqual([200, '']);
      expect((res.body as Line).approvedPriceCents).toBe(ACCEPTED);
      expect(await lineOf(s.itemId)).toMatchObject({ receivedVersionSet: true, approvedPriceCents: OFFERED });
    });
  });

  describe('BA-18 — repetir «aceptar» sobre una fila mal responde con lo publicado (regla 8), sin escribir', () => {
    const acceptAt = (s: Sale, cents: number) =>
      post(`/buylist/requests/${s.srId}/items/${s.itemId}/revision-response`, cus, {
        decision: 'accept',
        expectedRevisedPriceCents: cents,
      });
    const expectChanged = (res: { status: number; body: unknown }, expected: number, current: number) => {
      expect([res.status, res.status === 409 ? errorOf(res).code : res.body]).toEqual([409, 'REVISION_CHANGED']);
      expect(errorOf(res).details).toMatchObject({ expectedRevisedPriceCents: expected, currentRevisedPriceCents: current });
    };

    it('BA-18: con lo que aceptó (40000) ⇒ `200` y la base sigue en 50000', async () => {
      const s = await broken('aprobada');
      const before = await snapshot(s.srId);
      const res = await s.accept();
      expect([res.status, res.status === 200 ? '' : res.body]).toEqual([200, '']);
      expect((res.body as { approvedTotalCents: number }).approvedTotalCents).toBe(ACCEPTED);
      expect(await snapshot(s.srId)).toBe(before);
    });

    it('BA-18: con 50000 ⇒ `409 REVISION_CHANGED` que dice 40000, sin escribir', async () => {
      const s = await broken('aprobada');
      const before = await snapshot(s.srId);
      expectChanged(await acceptAt(s, OFFERED), OFFERED, ACCEPTED);
      expect(await snapshot(s.srId)).toBe(before);
    });

    it('BA-18: con `paidAt` (también sin estado terminal) manda lo guardado: 40000 ⇒ `409` que dice 50000', async () => {
      const s = await broken('aprobada');
      await seedRow(s.srId, { paidAt: new Date() });
      expectChanged(await s.accept(), ACCEPTED, OFFERED);
      await seedRow(s.srId, { status: 'pagada', payoutNetCents: OFFERED - s.fee });
      expectChanged(await s.accept(), ACCEPTED, OFFERED);
    });

    it('BA-18: la fila queda mal entre la lectura y la escritura ⇒ la relectura también compara con lo publicado (`200`)', async () => {
      const s = await sale();
      await revise(s);
      const locked = diferida();
      const free = diferida();
      // El rival toma la solicitud; el `accept` lee `pending` y espera el candado; el rival deja la fila mal y confirma.
      const rival = h.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "SellRequest" WHERE id = ${s.srId} FOR UPDATE`;
          locked.abrir();
          await free.promesa;
          await tx.sellRequestItem.update({
            where: { id: s.itemId },
            data: { itemStatus: 'aprobada', revisionState: 'accepted', approvedPriceCents: OFFERED },
          });
        },
        { timeout: 20_000 },
      );
      await locked.promesa;
      const pending = s.accept().then((r) => r);
      let waiting = 0;
      for (const end = Date.now() + 4_000; waiting === 0 && Date.now() < end; await new Promise((r) => setTimeout(r, 20))) {
        const rows = await h.prisma.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%"SellRequest"%FOR UPDATE%'`;
        waiting = rows[0].n;
      }
      free.abrir();
      await rival;
      const res = await pending;
      expect(waiting).toBe(1);
      expect([res.status, res.status === 200 ? '' : res.body]).toEqual([200, '']);
      expect((await lineOf(s.itemId)).approvedPriceCents).toBe(OFFERED);
    });
  });

  describe('BA-9 — cada corrección deja UN asiento', () => {
    const expectOneAudit = async (s: Sale) => {
      const audits = await auditsOf([s.itemId]);
      const admin = await h.prisma.user.findUnique({ where: { email: E2E_USERS.admin.email } });
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        actorUserId: admin!.id,
        entityType: 'SellRequestItem',
        before: { approvedPriceCents: OFFERED },
        after: { approvedPriceCents: ACCEPTED, sellRequestId: s.srId },
      });
    };

    it('BA-9: dos `pay-spei` que leyeron la fila mal a la vez ⇒ un asiento, 50000 → 40000', async () => {
      const s = await broken('aprobada');
      const svc = h.app.get(BuylistService) as any;
      const original = svc.runWithSellRequestLocked.bind(svc);
      const both = diferida();
      let arrived = 0;
      // Barrera: ninguno abre su transacción hasta que los DOS leyeron la línea en 50000.
      jest.spyOn(svc, 'runWithSellRequestLocked').mockImplementation(async (...args: unknown[]) => {
        if (args[1] === 'paySpeiAcceptedPrice') {
          if (++arrived === 2) both.abrir();
          await both.promesa;
        }
        return original(...args);
      });
      const res = await Promise.all([pay(s.srId, OFFERED - s.fee), pay(s.srId, OFFERED - s.fee)]);
      expect(arrived).toBe(2);
      expect(res.map((r) => r.status)).toEqual([409, 409]);
      expect((await lineOf(s.itemId)).approvedPriceCents).toBe(ACCEPTED);
      expect((await rowOf(s.srId)).paidAt).toBeNull();
      await expectOneAudit(s);
    });

    it('BA-9: si la transacción de la corrección falla, no queda ni línea ni asiento', async () => {
      const s = await broken('aprobada');
      const svc = h.app.get(BuylistService) as any;
      jest.spyOn(svc, 'recomputeApprovedTotal').mockRejectedValueOnce(new Error('fallo sembrado'));
      expect((await pay(s.srId, ACCEPTED - s.fee)).status).toBe(500);
      expect((await lineOf(s.itemId)).approvedPriceCents).toBe(OFFERED);
      expect(await auditsOf([s.itemId])).toEqual([]);
    });

    it('BA-9: N=30 dos `pay-spei` a la vez ⇒ siempre un asiento y un pago', async () => {
      const seen: string[] = [];
      for (let i = 0; i < 30; i++) {
        await release();
        const s = await broken(i % 2 ? 'aprobada' : 'convertida_inventario');
        const res = await Promise.all(
          ['A', 'B'].map((ref) =>
            post(`/admin/buylist/${s.srId}/pay-spei`, adm, { speiReference: `SPEI-${ref}`, expectedNetCents: ACCEPTED - s.fee }),
          ),
        );
        const row = await rowOf(s.srId);
        const paid = await h.prisma.auditLog.findMany({ where: { action: 'sellrequest.pay_spei', entityId: s.srId } });
        const applied = paid.filter((a) => (a.after as { applied?: boolean }).applied !== false).length;
        await expectOneAudit(s);
        seen.push(
          `${res.map((r) => r.status).sort().join('/')} ${row.status} ${row.payoutNetCents! + s.fee} applied=${applied} audits=${(await auditsOf([s.itemId])).length}`,
        );
      }
      expect(seen.filter((x) => !/^200\/(200|409) pagada 40000 applied=1 audits=1$/.test(x))).toEqual([]);
      process.stdout.write(`BA-9 ${JSON.stringify(seen.reduce<Record<string, number>>((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {}))}\n`);
    });
  });

  describe('BA-10 — lo que cambió entre la lectura y la corrección manda: la regla 4 no escribe', () => {
    it.each([
      ['paidAt', (s: Sale) => seedRow(s.srId, { paidAt: new Date() })],
      ['closedAt', (s: Sale) => seedRow(s.srId, { closedAt: new Date() })],
      ['estado terminal', (s: Sale) => seedRow(s.srId, { status: 'expirada' })],
      ['itemStatus', (s: Sale) => seedLine(s.itemId, { itemStatus: 'rechazada' })],
      ['revisedPriceCents', (s: Sale) => seedLine(s.itemId, { revisedPriceCents: 45_000 })],
    ] as const)('BA-10 (%s): ni línea ni asiento', async (_name, seed) => {
      const s = await broken('aprobada');
      const svc = h.app.get(BuylistService) as any;
      const original = svc.runWithSellRequestLocked.bind(svc);
      let seeded = false;
      jest.spyOn(svc, 'runWithSellRequestLocked').mockImplementationOnce(async (...args: unknown[]) => {
        expect(args[1]).toBe('paySpeiAcceptedPrice');
        await seed(s);
        seeded = true;
        return original(...args);
      });
      await pay(s.srId, ACCEPTED - s.fee);
      expect(seeded).toBe(true);
      expect((await lineOf(s.itemId)).approvedPriceCents).toBe(OFFERED);
      expect((await rowOf(s.srId)).approvedTotalCents).toBe(OFFERED);
      expect(await auditsOf([s.itemId])).toEqual([]);
    });
  });

  it('BA-11: aprobado 30000 con aceptado 40000 ⇒ ni la migración ni `pay-spei` la suben, y su costo es 30000', async () => {
    const s = await accepted();
    await seedLine(s.itemId, { approvedPriceCents: 30_000 });
    await seedRow(s.srId, { approvedTotalCents: 30_000 });
    const before = await snapshot(s.srId);
    await runMigration();
    expect(await snapshot(s.srId)).toBe(before);
    expect((await post(`/admin/buylist/items/${s.itemId}/convert-to-inventory`, adm, {})).status).toBe(200);
    const piece = await h.prisma.inventoryItem.findFirst({ where: { sourceSellRequestItemId: s.itemId } });
    expect(piece!.acquisitionCostCents).toBe(30_000);
    expect((await pay(s.srId, 30_000 - s.fee)).status).toBe(200);
    expect((await lineOf(s.itemId)).approvedPriceCents).toBe(30_000);
    expect((await rowOf(s.srId)).approvedTotalCents).toBe(30_000);
    expect(await auditsOf([s.itemId])).toEqual([]);
  });
});
