/**
 * `no-llego-aprobada.e2e-spec.ts` — §NO-LLEGO-APROBADA (docs/API_CONTRACT_NO_LLEGO_APROBADA.md, NL-1 a NL-6, NL-9 y reglas 6 y 8). Propiedad: backend.
 * Postgres real, por HTTP. Datos inventados (seed e2e). Base: cartas de 50000 y 30000, envío 18000, EN con el español apagado.
 * Una carta aprobada cuenta en la mesa y en el pago aunque antes se marcara «No llegó»; una ya entregada no se aprueba.
 */
import { E2EHarness } from './helpers/e2e-app';
import { pinBuylistEsDialsOff } from './helpers/buylist-es-dials';
import { BuylistService } from '../../src/modules/buylist/buylist.service';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_CARDS, E2E_USERS } from '../../prisma/e2e-fixtures';

describe('E2E — §NO-LLEGO-APROBADA (dinero)', () => {
  let h: E2EHarness;
  let restoreEsDials: (() => Promise<void>) | undefined;
  let customerToken: string;
  let operatorToken: string;
  let adminToken: string;
  let cardId: string;
  let addressId: string;
  let customerUserId: string;
  let mails: MailMessage[] = [];
  let spy: jest.SpyInstance;
  let seq = 0;

  beforeAll(async () => {
    h = await E2EHarness.create();
    restoreEsDials = await pinBuylistEsDialsOff(h.prisma);
    await seedE2E(h.prisma);
    customerToken = await h.login(E2E_USERS.customer2.email, E2E_USERS.customer2.password);
    operatorToken = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    adminToken = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    cardId = (await h.prisma.card.findUnique({ where: { externalId: E2E_CARDS.charizard.externalId } }))!.id;
    customerUserId = (await h.prisma.user.findUnique({ where: { email: E2E_USERS.customer2.email } }))!.id;
    addressId = (await h.prisma.address.findFirst({ where: { userId: customerUserId } }))!.id;
    spy = jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (msg: MailMessage) => {
      mails.push(msg);
      return { id: 'm' } as never;
    });
  });
  beforeEach(() => {
    mails = [];
  });
  afterAll(async () => {
    spy?.mockRestore();
    await restoreEsDials?.();
    await h?.close();
  });

  // ───────────────────────────── verbos ─────────────────────────────
  const detail = async (srId: string) => {
    const res = await h.api('GET', `/admin/buylist/${srId}`, { token: adminToken });
    expect(res.status).toBe(200);
    return res.body as any;
  };
  const decide = (itemId: string, json: Record<string, unknown>) =>
    h.api('PATCH', `/admin/buylist/items/${itemId}/decision`, { token: operatorToken, json });
  const RECEIVED = { receivedLanguage: 'en' };
  const approve = (itemId: string, extra: Record<string, unknown> = {}) => decide(itemId, { decision: 'approve', ...extra });
  const rejectItems = (srId: string, itemId: string, reasonCode: string) =>
    h.api('POST', `/admin/buylist/${srId}/reject-items`, {
      token: operatorToken,
      json: { itemIds: [itemId], reasonCode, ...(reasonCode === 'other' ? { reason: 'motivo de prueba' } : {}) },
    });
  const rejectDecision = (itemId: string, reasonCode: string) =>
    decide(itemId, { decision: 'reject', reasonCode, ...(reasonCode === 'other' ? { reason: 'motivo de prueba' } : {}) });
  const choosePickup = (srId: string, itemId: string) =>
    h.api('POST', `/buylist/requests/${srId}/items/${itemId}/pickup`, { token: customerToken, json: { method: 'in_person' } });
  const pickupDone = (itemId: string) => h.api('POST', `/admin/buylist/items/${itemId}/pickup-done`, { token: operatorToken });
  const pay = (srId: string, expectedNetCents: number) =>
    h.api('POST', `/admin/buylist/${srId}/pay-spei`, { token: adminToken, json: { speiReference: `NL-${Date.now()}-${++seq}`, expectedNetCents } });
  const row = (itemId: string) => h.prisma.sellRequestItem.findUniqueOrThrow({ where: { id: itemId } });
  const requestRow = (srId: string) => h.prisma.sellRequest.findUniqueOrThrow({ where: { id: srId } });
  /** Todo lo que un `409` no puede tocar. */
  const photo = async (srId: string, itemId: string) => ({
    item: await row(itemId),
    request: await requestRow(srId),
    audit: await h.prisma.auditLog.count({ where: { entityId: itemId } }),
    mails: mails.length,
    net: (await detail(srId)).payout?.netCents,
  });

  /** `verificacion` con dos cartas ofertadas en 50000 y 30000 (envío 18000). Con `receivedWithVersion`, la recepción confirma la versión declarada. */
  async function make(receivedWithVersion = false): Promise<{ srId: string; ids: string[] }> {
    await h.prisma.kycProfile.updateMany({ where: { userId: customerUserId }, data: { capPerMonthCentsOverride: 100_000_000 } });
    // El vendedor tiene un máximo de solicitudes abiertas: las de casos anteriores (ya medidas) se cierran a mano.
    await h.prisma.sellRequest.updateMany({ where: { userId: customerUserId, closedAt: null }, data: { status: 'abandonada', closedAt: new Date() } });
    const offers = [50000, 30000];
    const created = await h.api('POST', '/buylist/requests', {
      token: customerToken,
      json: { items: offers.map(() => ({ cardId, productType: 'raw', rawCondition: 'NM' })), clabe: '012345678901234567', addressId },
    });
    expect(created.status).toBe(201);
    const srId = (created.body as { sellRequestId: string }).sellRequestId;
    const ids: string[] = (await detail(srId)).items.map((i: any) => i.id);
    const offer = await h.api('POST', `/admin/buylist/${srId}/offer`, {
      token: adminToken,
      json: { lines: ids.map((itemId, i) => ({ itemId, decision: 'buy', overridePriceCents: offers[i], overrideReason: 'precio de prueba' })) },
    });
    expect(offer.status).toBe(200);
    expect((await h.api('POST', `/buylist/requests/${srId}/offer-response`, { token: customerToken, json: { decision: 'accept' } })).status).toBe(200);
    expect((await h.api('POST', `/admin/buylist/${srId}/confirm-shipment`, { token: operatorToken, json: {} })).status).toBe(200);
    const versions = receivedWithVersion ? { json: { items: ids.map((itemId) => ({ itemId, ...RECEIVED })) } } : {};
    expect((await h.api('POST', `/admin/buylist/${srId}/receive`, { token: operatorToken, ...versions })).status).toBe(200);
    expect((await h.api('POST', `/admin/buylist/${srId}/verify`, { token: operatorToken })).status).toBe(200);
    expect((await requestRow(srId)).offerShippingFeeCents).toBe(18000);
    return { srId, ids };
  }

  /** Las TRES cifras: la de la mesa, la que `pay-spei` acepta a la primera y la que queda sellada. */
  async function expectThreeFigures(srId: string, netCents: number) {
    expect((await detail(srId)).payout.netCents).toBe(netCents);
    const paid = await pay(srId, netCents);
    expect({ status: paid.status, error: (paid.body as any).error }).toEqual({ status: 200, error: undefined });
    expect((await requestRow(srId)).payoutNetCents).toBe(netCents);
  }

  function expectPickupDone(res: { status: number; body: any }) {
    expect({ status: res.status, code: res.body.error?.code }).toEqual({ status: 409, code: 'PICKUP_ALREADY_DONE' });
  }

  const pickupAudits = (itemId: string) => h.prisma.auditLog.count({ where: { entityId: itemId, action: 'buylist.item.pickup_done' } });
  const outcome = (res: { status: number; body: any }) => ({ status: res.status, code: res.body.error?.code, reason: res.body.error?.details?.reason });
  /** Regla 6: «Entregada» perdió la escritura contra la aprobación. */
  const PICKUP_LOST = { status: 409, code: 'CONFLICT', reason: 'CONCURRENT_UPDATE' };

  /** Fuerza el orden: corre `between` justo DESPUÉS de la primera lectura de la carta y antes de que quien la leyó escriba. */
  async function afterFirstRead<T>(itemId: string, between: () => Promise<void>, call: () => Promise<T>): Promise<T> {
    const delegate = h.prisma.sellRequestItem;
    const original = delegate.findUnique.bind(delegate) as (args: any) => Promise<any>;
    let readId: unknown;
    const gate = jest.spyOn(delegate, 'findUnique').mockImplementationOnce((async (args: any) => {
      const read = await original(args);
      readId = args.where.id;
      await between();
      return read;
    }) as never);
    try {
      return await call();
    } finally {
      gate.mockRestore();
      expect(readId).toBe(itemId);
    }
  }

  // ───────────────────────────── NL-1 ─────────────────────────────
  describe('NL-1 — «No llegó» y luego aprobada: 200 y mesa = sellado = 62000 a la primera', () => {
    const cases: Array<[string, { approvedBefore: boolean; receivedFirst: boolean; received: boolean; reject: 'items' | 'decision' }]> = [];
    for (const reject of ['items', 'decision'] as const) {
      for (const received of [true, false]) {
        cases.push([`sin aprobar antes · ${received ? 'con' : 'sin'} received · ${reject}`, { approvedBefore: false, receivedFirst: false, received, reject }]);
        // `receivedFirst` = la primera aprobación ya confirmó la versión (la segunda es idempotente sobre ella).
        for (const receivedFirst of [true, false]) {
          cases.push([
            `aprobada antes (${receivedFirst ? 'con' : 'sin'} versión) · ${received ? 'con' : 'sin'} received · ${reject}`,
            { approvedBefore: true, receivedFirst, received, reject },
          ]);
        }
      }
    }

    it.each(cases)('%s', async (_name, c) => {
      const { srId, ids } = await make();
      expect((await approve(ids[1], RECEIVED)).status).toBe(200);
      if (c.approvedBefore) expect((await approve(ids[0], c.receivedFirst ? RECEIVED : {})).status).toBe(200);
      const rejected = c.reject === 'items' ? await rejectItems(srId, ids[0], 'not_received') : await rejectDecision(ids[0], 'not_received');
      expect(rejected.status).toBe(200);
      expect((await detail(srId)).payout.netCents).toBe(12000);

      const res = await approve(ids[0], c.received ? RECEIVED : {});
      expect({ status: res.status, error: (res.body as any).error }).toEqual({ status: 200, error: undefined });
      expect(await row(ids[0])).toMatchObject({
        itemStatus: 'aprobada',
        approvedPriceCents: 50000,
        rejectionCode: null,
        rejectedAt: null,
        rejectionReason: null,
        receivedVersionSet: c.received || (c.approvedBefore && c.receivedFirst),
      });
      await expectThreeFigures(srId, 62000);
    });
  });

  // ───────────────────────────── NL-2 ─────────────────────────────
  it('NL-2 — fila vieja (`aprobada` con `not_received`): mesa = sellado = 62000 y los GET no escriben', async () => {
    const { srId, ids } = await make();
    for (const id of ids) expect((await approve(id, RECEIVED)).status).toBe(200);
    await h.prisma.sellRequestItem.update({ where: { id: ids[0] }, data: { rejectionCode: 'not_received' } });
    const before = { item: await row(ids[0]), request: await requestRow(srId) };

    expect((await detail(srId)).payout).toMatchObject({ grossCents: 80000, shippingFeeCents: 18000, netCents: 62000 });
    expect((await h.api('GET', `/buylist/requests/${srId}`, { token: customerToken })).status).toBe(200);
    expect((await h.api('GET', '/admin/buylist?pageSize=100', { token: adminToken })).status).toBe(200);
    expect({ item: await row(ids[0]), request: await requestRow(srId) }).toEqual(before);

    await expectThreeFigures(srId, 62000);
  });

  // ───────────────────────────── NL-3 ─────────────────────────────
  it('NL-3 — rechazada `other` con recogida elegida y luego aprobada: los tres campos en null y el vendedor ve `pickup:null`', async () => {
    const { srId, ids } = await make();
    expect((await approve(ids[1], RECEIVED)).status).toBe(200);
    expect((await rejectItems(srId, ids[0], 'other')).status).toBe(200);
    expect((await choosePickup(srId, ids[0])).status).toBe(200);
    const chosen = await row(ids[0]);
    expect(chosen).toMatchObject({ rejectionCode: 'other', pickupMethod: 'in_person' });
    expect(chosen.pickupChosenAt).not.toBeNull();

    expect((await approve(ids[0])).status).toBe(200);
    expect(await row(ids[0])).toMatchObject({ itemStatus: 'aprobada', rejectionCode: null, pickupMethod: null, pickupChosenAt: null, rejectedAt: null, rejectionReason: null });
    const mine = await h.api('GET', `/buylist/requests/${srId}`, { token: customerToken });
    expect(mine.status).toBe(200);
    expect((mine.body as any).items.find((i: any) => i.id === ids[0]).pickup).toBeNull();
    await expectThreeFigures(srId, 62000);
  });

  // ───────────────────────────── NL-4 ─────────────────────────────
  describe('NL-4 — carta ya entregada: 409 PICKUP_ALREADY_DONE y nada se escribe', () => {
    async function delivered() {
      const { srId, ids } = await make();
      expect((await approve(ids[1], RECEIVED)).status).toBe(200);
      expect((await rejectItems(srId, ids[0], 'other')).status).toBe(200);
      expect((await pickupDone(ids[0])).status).toBe(200);
      expect((await row(ids[0])).pickupDoneAt).not.toBeNull();
      mails = [];
      return { srId, ids };
    }

    it.each([
      ['sin received', {}],
      ['con received', RECEIVED],
    ])('aprobar %s', async (_n, extra) => {
      const { srId, ids } = await delivered();
      const before = await photo(srId, ids[0]);
      expect(before.net).toBe(12000);
      expectPickupDone(await approve(ids[0], extra));
      expect(await photo(srId, ids[0])).toEqual(before);
    });

    it('aprobar con una versión recibida que vale menos: también PICKUP_ALREADY_DONE (la guarda va antes que la versión)', async () => {
      const { srId, ids } = await delivered();
      await h.prisma.sellRequestItem.update({ where: { id: ids[0] }, data: { versionOffers: { es: 20000 }, versionMarkets: {} } });
      const before = await photo(srId, ids[0]);
      expectPickupDone(await approve(ids[0], { receivedLanguage: 'es' }));
      expect(await photo(srId, ids[0])).toEqual(before);
    });

    it.each([
      ['sin received', {}],
      ['con received', RECEIVED],
    ])('ajustar (solicitud sin oferta) %s', async (_n, extra) => {
      const { srId, ids } = await delivered();
      await h.prisma.sellRequest.update({ where: { id: srId }, data: { offerSentAt: null } });
      await h.prisma.sellRequestItem.updateMany({ where: { sellRequestId: srId }, data: { offerDecision: null, offeredPriceCents: null } });
      const before = await photo(srId, ids[0]);
      expectPickupDone(await decide(ids[0], { decision: 'adjust', approvedPriceCents: 100, ...extra }));
      expect(await photo(srId, ids[0])).toEqual(before);
      expect((await requestRow(srId)).adjustmentSentAt).toBeNull();
    });
  });

  // ───────────────────────────── NL-5 ─────────────────────────────
  describe('NL-5 — aprobar contra «Entregada»: nunca `aprobada` con `pickupDoneAt`', () => {
    it.each([
      ['sin received', {}],
      ['con received', RECEIVED],
    ])('«Entregada» entra entre la lectura y la escritura de la aprobación (%s): 409 y la versión no queda escrita', async (_n, extra) => {
      const { srId, ids } = await make();
      expect((await rejectItems(srId, ids[0], 'other')).status).toBe(200);
      const service = h.app.get(BuylistService) as any;
      const original = service.assertApprovedPriceWithinCap.bind(service);
      let done = 0;
      const gate = jest.spyOn(service, 'assertApprovedPriceWithinCap').mockImplementationOnce(async (...args: unknown[]) => {
        done = (await pickupDone(ids[0])).status;
        return original(...args);
      });
      mails = [];
      const res = await approve(ids[0], extra);
      gate.mockRestore();
      expect(done).toBe(200);
      expectPickupDone(res);
      expect(await pickupAudits(ids[0])).toBe(1);
      const after = await row(ids[0]);
      expect(after).toMatchObject({ itemStatus: 'rechazada', rejectionCode: 'other', approvedPriceCents: null, receivedVersionSet: false });
      expect(after.pickupDoneAt).not.toBeNull();
      expect(mails).toHaveLength(0);
    });

    it.each([
      ['sin received', {}],
      ['con received', RECEIVED],
    ])('la aprobación entra entre la lectura y la escritura de «Entregada» (%s): 200 / 409 CONCURRENT_UPDATE y sin bitácora', async (_n, extra) => {
      const { srId, ids } = await make();
      expect((await rejectItems(srId, ids[0], 'other')).status).toBe(200);
      let approved = 0;
      const res = await afterFirstRead(
        ids[0],
        async () => {
          approved = (await approve(ids[0], extra)).status;
        },
        () => pickupDone(ids[0]),
      );
      expect(approved).toBe(200);
      expect(outcome(res)).toEqual(PICKUP_LOST);
      expect((res.body as any).error.details).toEqual({ itemId: ids[0], itemStatus: 'aprobada', reason: 'CONCURRENT_UPDATE' });
      expect(await row(ids[0])).toMatchObject({ itemStatus: 'aprobada', pickupDoneAt: null, pickupDoneBy: null });
      expect(await pickupAudits(ids[0])).toBe(0);
    });

    it('otra «Entregada» entra entre la lectura y la escritura: las dos 200 (idempotente) y se conserva la primera', async () => {
      const { srId, ids } = await make();
      expect((await rejectItems(srId, ids[0], 'other')).status).toBe(200);
      let firstAt: Date | null = null;
      const res = await afterFirstRead(
        ids[0],
        async () => {
          expect((await pickupDone(ids[0])).status).toBe(200);
          firstAt = (await row(ids[0])).pickupDoneAt;
        },
        () => pickupDone(ids[0]),
      );
      expect(res.status).toBe(200);
      expect(firstAt).not.toBeNull();
      expect((await row(ids[0])).pickupDoneAt).toEqual(firstAt);
    });

    it('«Entregada» que ya lee la carta aprobada: 422 y sin bitácora', async () => {
      const { srId, ids } = await make();
      expect((await rejectItems(srId, ids[0], 'other')).status).toBe(200);
      expect((await approve(ids[0])).status).toBe(200);
      expect(outcome(await pickupDone(ids[0]))).toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
      expect((await row(ids[0])).pickupDoneAt).toBeNull();
      expect(await pickupAudits(ids[0])).toBe(0);
    });

    it('20 rondas concurrentes', async () => {
      const { srId, ids } = await make();
      expect((await rejectItems(srId, ids[0], 'other')).status).toBe(200);
      const rejected = await row(ids[0]);
      const wins = { approve: 0, pickup: 0 };
      const pickupLost = { '409': 0, '422': 0 };
      for (let round = 0; round < 20; round++) {
        await h.prisma.sellRequestItem.update({
          where: { id: ids[0] },
          data: {
            itemStatus: 'rechazada',
            approvedPriceCents: null,
            rejectedAt: rejected.rejectedAt,
            rejectionReason: rejected.rejectionReason,
            rejectionCode: 'other',
            pickupDoneAt: null,
            pickupDoneBy: null,
          },
        });
        // Alterna quién sale primero y con qué ventaja, para que la carrera caiga a los dos lados.
        const late = <T>(ms: number, f: () => Promise<T>) => new Promise<void>((r) => setTimeout(r, ms)).then(f);
        const lag = round % 10;
        const auditsBefore = await pickupAudits(ids[0]);
        const [ap, pk] = await Promise.all([
          late(round < 10 ? lag : 0, () => approve(ids[0])),
          late(round < 10 ? 0 : lag, () => pickupDone(ids[0])),
        ]);
        const after = await row(ids[0]);
        expect({ round, both: after.itemStatus === 'aprobada' && after.pickupDoneAt != null }).toEqual({ round, both: false });
        expect({ round, oks: [ap.status, pk.status].filter((s) => s === 200).length }).toEqual({ round, oks: 1 });
        expect({ round, audits: (await pickupAudits(ids[0])) - auditsBefore }).toEqual({ round, audits: pk.status === 200 ? 1 : 0 });
        if (ap.status === 200) {
          // 409 si «Entregada» leyó la carta rechazada y perdió la escritura; 422 si ya la leyó aprobada.
          expect([PICKUP_LOST, { status: 422, code: 'VALIDATION_ERROR', reason: undefined }]).toContainEqual(outcome(pk));
          pickupLost[pk.status === 409 ? '409' : '422']++;
        }
        if (ap.status === 200) {
          wins.approve++;
          expect(after.itemStatus).toBe('aprobada');
        } else {
          wins.pickup++;
          expectPickupDone(ap);
          expect(after.itemStatus).toBe('rechazada');
        }
      }
      process.stdout.write(`NL-5 ganadas: aprobar ${wins.approve}/20, entregada ${wins.pickup}/20 (entregada perdió con 409: ${pickupLost['409']}, con 422: ${pickupLost['422']})\n`);
    });
  });

  // ─────────────────────────── regla 8 ───────────────────────────
  it('regla 8 — fila vieja `aprobada` ya entregada: su versión no se confirma (409); rechazada con su casilla sale de la cuenta y `pay-spei` sella a la primera', async () => {
    const { srId, ids } = await make();
    expect((await approve(ids[1], RECEIVED)).status).toBe(200);
    // Sembrada como la dejaba el defecto: aprobada, entregada y sin versión confirmada.
    await h.prisma.sellRequestItem.update({
      where: { id: ids[0] },
      data: {
        itemStatus: 'aprobada',
        approvedPriceCents: 50000,
        receivedVersionSet: false,
        rejectionCode: 'other',
        pickupMethod: 'in_person',
        pickupChosenAt: new Date(),
        pickupDoneAt: new Date(),
      },
    });
    // El total aprobado que `pay-spei` lee, como lo habría dejado aquella aprobación.
    await h.prisma.sellRequest.update({ where: { id: srId }, data: { approvedTotalCents: 80000 } });
    expect((await detail(srId)).payout.netCents).toBe(62000);
    mails = [];
    const before = await photo(srId, ids[0]);
    expectPickupDone(await approve(ids[0], RECEIVED));
    expect(await photo(srId, ids[0])).toEqual(before);

    expect((await requestRow(srId)).status).toBe('verificacion');
    expect((await rejectItems(srId, ids[0], 'other')).status).toBe(200);
    expect((await row(ids[0])).itemStatus).toBe('rechazada');
    expect((await requestRow(srId)).approvedTotalCents).toBe(30000);
    expect(mails).toHaveLength(0);
    await expectThreeFigures(srId, 12000);
    expect(mails).toHaveLength(1);
  });

  // ───────────────────────────── NL-9 ─────────────────────────────
  describe('NL-9 — una carta que cuenta y ya se devolvió: no se paga ni entra al inventario', () => {
    type State = 'recibida' | 'verificacion' | 'aprobada';
    /** Fila vieja: ids[0] sigue contando (80000 aprobados) y ya está devuelta; ids[1] aprobada normal. */
    async function returned(state: State = 'verificacion', line: Record<string, unknown> = {}) {
      const { srId, ids } = await make();
      expect((await approve(ids[1], RECEIVED)).status).toBe(200);
      await h.prisma.sellRequestItem.update({
        where: { id: ids[0] },
        data: { itemStatus: 'aprobada', approvedPriceCents: 50000, pickupDoneAt: new Date(), ...line },
      });
      await h.prisma.sellRequest.update({
        where: { id: srId },
        data: { approvedTotalCents: 80000, status: state, ...(state === 'recibida' ? { verifiedAt: null } : {}) },
      });
      mails = [];
      return { srId, ids };
    }
    const snapshot = async (srId: string, ids: string[]) => ({
      request: await requestRow(srId),
      items: await h.prisma.sellRequestItem.findMany({ where: { sellRequestId: srId }, orderBy: { id: 'asc' } }),
      pieces: await h.prisma.inventoryItem.count({ where: { sourceSellRequestItemId: { in: ids } } }),
      movements: await h.prisma.inventoryMovement.count(),
      audit: await h.prisma.auditLog.count({ where: { entityId: { in: [srId, ...ids] } } }),
      mails: mails.length,
    });
    const blocked = (res: { status: number; body: any }, itemId: string) =>
      expect({ status: res.status, code: res.body.error?.code, details: res.body.error?.details }).toEqual({
        status: 409,
        code: 'PICKUP_ALREADY_DONE',
        details: { itemIds: [itemId] },
      });
    const convert = (itemId: string) => h.api('POST', `/admin/buylist/items/${itemId}/convert-to-inventory`, { token: adminToken, json: {} });
    const remove = (itemId: string) => decide(itemId, { decision: 'reject', reasonCode: 'other', reason: 'Carta ya devuelta al vendedor' });

    it.each([
      ['verificacion · aprobada', 'verificacion', {}],
      ['aprobada · aprobada', 'aprobada', {}],
      ['verificacion · ajustada', 'verificacion', { itemStatus: 'ajustada' }],
    ] as Array<[string, State, Record<string, unknown>]>)('`pay-spei` (%s): 409 y no se sella nada', async (_n, state, line) => {
      const { srId, ids } = await returned(state, line);
      const shown = (await detail(srId)).payout.netCents;
      const before = await snapshot(srId, ids);
      blocked(await pay(srId, shown), ids[0]);
      expect(await snapshot(srId, ids)).toEqual(before);
      expect(before.request).toMatchObject({ paidAt: null, payoutNetCents: null });
    });

    it('`convert-to-inventory`: 409 sin pieza ni movimiento; `convert-all` convierte las demás y esa queda en `failed`', async () => {
      const { srId, ids } = await returned();
      const before = await snapshot(srId, ids);
      blocked(await convert(ids[0]), ids[0]);
      expect(await snapshot(srId, ids)).toEqual(before);

      const all = await h.api('POST', `/admin/buylist/${srId}/convert-all`, { token: adminToken, json: {} });
      expect(all.status).toBe(200);
      expect(all.body).toMatchObject({ converted: [{ itemId: ids[1] }], failed: [{ itemId: ids[0], code: 'PICKUP_ALREADY_DONE' }], skipped: [] });
      expect(await h.prisma.inventoryItem.count({ where: { sourceSellRequestItemId: ids[0] } })).toBe(0);
      expect(await row(ids[0])).toMatchObject({ itemStatus: 'aprobada', inventoryItemId: null });
    });

    it('la mesa (detalle y lista) trae `pickup.doneAt`; la respuesta del vendedor solo cambia en el depósito (NV-11)', async () => {
      const { srId, ids } = await returned();
      const doneAt = (await row(ids[0])).pickupDoneAt!.toISOString();
      const inDetail = (await detail(srId)).items.find((i: any) => i.id === ids[0]);
      expect(inDetail.pickup).toMatchObject({ doneAt });
      const list = await h.api('GET', '/admin/buylist?pageSize=100', { token: adminToken });
      const inList = (list.body as any).data.find((r: any) => r.id === srId).items.find((i: any) => i.id === ids[0]);
      expect(inList.pickup).toMatchObject({ doneAt });
      expect((await detail(srId)).items.find((i: any) => i.id === ids[1]).pickup).toBeNull();

      const mine = async () => (await h.api('GET', `/buylist/requests/${srId}`, { token: customerToken })).body as any;
      const withMark = await mine();
      expect(withMark.items.find((i: any) => i.id === ids[0]).pickup).toBeNull();
      await h.prisma.sellRequestItem.update({ where: { id: ids[0] }, data: { pickupDoneAt: null } });
      // El servidor no fija el orden de `items[]` ni de `offer.lines[]` (sin `orderBy`) y el `UPDATE` de arriba puede cambiarlo: se ordenan por
      // `id` en los dos lados; todo lo demás se compara entero, salvo las tres cifras de NV-11 (§NETO-VENDEDOR), que se afirman aparte.
      const byId = (rows: any[]) => [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)));
      const sorted = (r: any) => ({ ...r, items: byId(r.items), offer: { ...r.offer, lines: byId(r.offer.lines) } });
      const without = await mine();
      const nv11 = (r: any) => [r.deposit.grossCents, r.deposit.netCents, r.items.find((i: any) => i.id === ids[0]).depositCents];
      expect(nv11(withMark)).toEqual([30000, 12000, 0]);
      expect(nv11(without)).toEqual([80000, 62000, 50000]);
      const rest = (r: any) => {
        const { grossCents: _g, netCents: _n, ...deposit } = r.deposit;
        const items = r.items.map((i: any) => {
          if (i.id !== ids[0]) return i;
          const { depositCents: _d, ...item } = i;
          return item;
        });
        return sorted({ ...r, deposit, items });
      };
      expect(rest(without)).toEqual(rest(withMark));
    });

    it.each([
      ['decision `other`', 'recibida', (_sr: string, id: string) => remove(id)],
      ['decision `other`', 'verificacion', (_sr: string, id: string) => remove(id)],
      ['decision `other`', 'aprobada', (_sr: string, id: string) => remove(id)],
      ['reject-items', 'verificacion', (sr: string, id: string) => rejectItems(sr, id, 'other')],
    ] as Array<[string, State, (sr: string, id: string) => ReturnType<typeof remove>]>)(
      '«Quitar de la cuenta» por %s (%s): sin correo y `pay-spei` sella 12000 a la primera',
      async (_n, state, call) => {
        const { srId, ids } = await returned(state);
        expect((await call(srId, ids[0])).status).toBe(200);
        expect(mails).toHaveLength(0);
        expect((await requestRow(srId)).approvedTotalCents).toBe(30000);
        // En `recibida` la mesa aún no enseña cifra: primero se verifica, como siempre.
        if (state === 'recibida') expect((await h.api('POST', `/admin/buylist/${srId}/verify`, { token: operatorToken })).status).toBe(200);
        await expectThreeFigures(srId, 12000);
      },
    );

    it.each([
      ['decision `other`', (_sr: string, id: string) => rejectDecision(id, 'other')],
      ['reject-items', (sr: string, id: string) => rejectItems(sr, id, 'other')],
    ])('rechazar OTRA línea por %s sigue mandando su correo', async (_n, call) => {
      const { srId, ids } = await returned();
      expect((await call(srId, ids[1])).status).toBe(200);
      expect(mails).toHaveLength(1);
    });

    it('`reject-items` con las dos: un correo, y solo lleva la que el vendedor no tiene', async () => {
      const { srId, ids } = await returned();
      const service = h.app.get(BuylistService) as any;
      const sent = jest.spyOn(service, 'sendRejectItemsFlujoMail');
      const res = await h.api('POST', `/admin/buylist/${srId}/reject-items`, { token: operatorToken, json: { itemIds: ids, reasonCode: 'wrong_card' } });
      const call = sent.mock.calls[0] as unknown[] | undefined;
      sent.mockRestore();
      expect(res.status).toBe(200);
      expect(res.body).not.toHaveProperty('mailIds');
      expect(call?.[1]).toEqual([ids[1]]);
      expect(mails).toHaveLength(1);
    });

    it('si era la única que contaba, quitarla cierra la solicitud `rechazada` y no sale ningún correo', async () => {
      const { srId, ids } = await returned();
      await h.prisma.sellRequestItem.update({ where: { id: ids[1] }, data: { itemStatus: 'rechazada', approvedPriceCents: null, rejectionCode: 'other', rejectedAt: new Date() } });
      expect((await remove(ids[0])).status).toBe(200);
      expect(await requestRow(srId)).toMatchObject({ status: 'rechazada' });
      expect(mails).toHaveLength(0);
    });

    it('una `rechazada` entregada (el caso normal) y una `skip` con la marca no frenan el pago', async () => {
      const { srId, ids } = await make();
      expect((await approve(ids[1], RECEIVED)).status).toBe(200);
      expect((await rejectItems(srId, ids[0], 'other')).status).toBe(200);
      expect((await pickupDone(ids[0])).status).toBe(200);
      await expectThreeFigures(srId, 12000);

      const skip = await returned('verificacion', { offerDecision: 'skip', offeredPriceCents: null, itemStatus: 'cotizada', approvedPriceCents: null });
      await h.prisma.sellRequest.update({ where: { id: skip.srId }, data: { approvedTotalCents: 30000 } });
      expect((await pay(skip.srId, (await detail(skip.srId)).payout.netCents)).status).toBe(200);
    });
  });

  // ───────────────────────── rebaja aceptada ─────────────────────────
  /** La línea declarada EN tiene congelada una oferta ES: `cents` es lo que vale lo recibido. */
  const freezeSpanishOffer = (itemId: string, cents: number) =>
    h.prisma.sellRequestItem.update({ where: { id: itemId }, data: { versionOffers: { es: cents }, versionMarkets: {} } });
  const RECEIVED_ES = { receivedLanguage: 'es' };

  /** ids[0]: ofertada 50000, rebaja ACEPTADA a 40000. */
  async function acceptedRevision(confirmed = false): Promise<{ srId: string; ids: string[] }> {
    const { srId, ids } = await make(confirmed);
    expect(
      (await h.api('POST', `/admin/buylist/items/${ids[0]}/revise-price`, { token: operatorToken, json: { revisedPriceCents: 40000, reasonCode: 'condition_mismatch' } })).status,
    ).toBe(200);
    expect(
      (await h.api('POST', `/buylist/requests/${srId}/items/${ids[0]}/revision-response`, { token: customerToken, json: { decision: 'accept', expectedRevisedPriceCents: 40000 } })).status,
    ).toBe(200);
    expect((await row(ids[0])).receivedVersionSet).toBe(confirmed);
    return { srId, ids };
  }
  /** La misma, marcada «No llegó» por el verbo de la decisión; los correos de la siembra no cuentan. */
  async function acceptedThenNotReceived(confirmed = false) {
    const s = await acceptedRevision(confirmed);
    expect((await rejectDecision(s.ids[0], 'not_received')).status).toBe(200);
    expect(await row(s.ids[0])).toMatchObject({ itemStatus: 'rechazada', revisionState: 'accepted', revisedPriceCents: 40000, receivedVersionSet: confirmed });
    mails = [];
    return s;
  }

  describe('NL-10 — rebaja ACEPTADA y «No llegó»: aprobar paga SIEMPRE lo aceptado (40000, no 50000)', () => {
    it.each([
      ['versión confirmada al recibir', true],
      ['versión sin confirmar', false],
    ])('%s · approve sin received', async (_n, confirmed) => {
      const { srId, ids } = await acceptedThenNotReceived(confirmed);
      expect((await approve(ids[1], RECEIVED)).status).toBe(200);
      expect((await approve(ids[0])).status).toBe(200);
      expect(await row(ids[0])).toMatchObject({
        itemStatus: 'aprobada',
        approvedPriceCents: 40000,
        rejectionCode: null,
        rejectionReason: null,
        rejectedAt: null,
        pickupMethod: null,
        pickupChosenAt: null,
      });
      expect((await requestRow(srId)).approvedTotalCents).toBe(70000);
      const seller = await h.api('GET', `/buylist/requests/${srId}`, { token: customerToken });
      expect(seller.status).toBe(200);
      expect((seller.body as any).items.find((i: any) => i.id === ids[0])).toMatchObject({ approvedPriceCents: 40000, pickup: null });
      await expectThreeFigures(srId, 52000);
    });

    it.each([
      ['45000 (menos que lo ofertado)', 45000],
      ['60000 (más que lo ofertado): sin correo de alza', 60000],
    ])('sin confirmar · approve con received que vale %s ⇒ 200 y 40000', async (_n, cents) => {
      const { srId, ids } = await acceptedThenNotReceived();
      expect((await approve(ids[1], RECEIVED)).status).toBe(200);
      await freezeSpanishOffer(ids[0], cents);
      mails = [];
      expect((await approve(ids[0], RECEIVED_ES)).status).toBe(200);
      expect(await row(ids[0])).toMatchObject({ itemStatus: 'aprobada', approvedPriceCents: 40000, receivedLanguage: 'es', receivedVersionSet: true, rejectionCode: null });
      expect(mails).toHaveLength(0);
      await expectThreeFigures(srId, 52000);
    });

    it('sin confirmar · lo recibido vale menos que lo aceptado ⇒ 422 OVER_VERSION_CAP sin escribir (ni versión)', async () => {
      const { srId, ids } = await acceptedThenNotReceived();
      await freezeSpanishOffer(ids[0], 30000);
      mails = [];
      const before = await photo(srId, ids[0]);
      const res = await approve(ids[0], RECEIVED_ES);
      expect({ status: res.status, code: (res.body as any).error?.code }).toEqual({ status: 422, code: 'OVER_VERSION_CAP' });
      expect(await photo(srId, ids[0])).toEqual(before);
    });

    it('versión ya confirmada y received distinto ⇒ 409 VERSION_ALREADY_SET sin escribir', async () => {
      const { srId, ids } = await acceptedThenNotReceived(true);
      await freezeSpanishOffer(ids[0], 60000);
      mails = [];
      const before = await photo(srId, ids[0]);
      const res = await approve(ids[0], RECEIVED_ES);
      expect({ status: res.status, code: (res.body as any).error?.code }).toEqual({ status: 409, code: 'VERSION_ALREADY_SET' });
      expect(await photo(srId, ids[0])).toEqual(before);
    });

    it.each([
      ['sin received', {}],
      ['con received', RECEIVED],
    ])('`adjust` %s ⇒ 409 sin escribir', async (_n, extra) => {
      const { srId, ids } = await acceptedThenNotReceived();
      const before = await photo(srId, ids[0]);
      const res = await decide(ids[0], { decision: 'adjust', approvedPriceCents: 100, ...extra });
      expect(res.status).toBe(409);
      expect(await photo(srId, ids[0])).toEqual(before);
    });

    it('a la vez devuelta y mal (50000 guardado, 40000 aceptado): `pay-spei` y `convert-to-inventory` 409, sin pago ni sello', async () => {
      const { srId, ids } = await acceptedRevision();
      expect((await approve(ids[1], RECEIVED)).status).toBe(200);
      await h.prisma.sellRequestItem.update({ where: { id: ids[0] }, data: { approvedPriceCents: 50000, pickupDoneAt: new Date() } });
      await h.prisma.sellRequest.update({ where: { id: srId }, data: { approvedTotalCents: 80000 } });
      mails = [];
      const paid = await pay(srId, 52000);
      expect({ status: paid.status, code: (paid.body as any).error?.code, details: (paid.body as any).error?.details }).toEqual({
        status: 409,
        code: 'PICKUP_ALREADY_DONE',
        details: { itemIds: [ids[0]] },
      });
      const request = await requestRow(srId);
      expect(request).toMatchObject({ paidAt: null, payoutNetCents: null, closedAt: null });
      expect(request.status).not.toBe('pagada');
      const converted = await h.api('POST', `/admin/buylist/items/${ids[0]}/convert-to-inventory`, { token: adminToken, json: {} });
      expect({ status: converted.status, code: (converted.body as any).error?.code }).toEqual({ status: 409, code: 'PICKUP_ALREADY_DONE' });
      expect(await h.prisma.inventoryItem.count({ where: { sourceSellRequestItemId: ids[0] } })).toBe(0);
      expect(mails).toHaveLength(0);
    });
  });

  // ───────────────────────────── NL-6 ─────────────────────────────
  describe('NL-6 — lo que NO cambia', () => {
    it.each(['not_received', 'condition_mismatch', 'wrong_card', 'other'])('`%s` que sigue rechazada no entra: 12000', async (code) => {
      const { srId, ids } = await make();
      expect((await approve(ids[1], RECEIVED)).status).toBe(200);
      expect((await rejectItems(srId, ids[0], code)).status).toBe(200);
      await expectThreeFigures(srId, 12000);
    });

    async function expectStillFinal(srId: string, itemId: string, extra: Record<string, unknown>) {
      mails = [];
      const before = await photo(srId, itemId);
      const res = await approve(itemId, extra);
      expect({ status: res.status, reason: (res.body as any).error?.details?.reason }).toEqual({ status: 409, reason: 'ITEM_FINAL' });
      expect(await photo(srId, itemId)).toEqual(before);
    }

    it('baja ACEPTADA y luego rechazada: aprobar con received da 200 y paga lo aceptado (regla 4)', async () => {
      const { srId, ids } = await acceptedRevision();
      expect((await rejectItems(srId, ids[0], 'not_received')).status).toBe(200);
      expect((await row(ids[0])).revisionState).toBe('accepted');
      expect((await approve(ids[0], RECEIVED)).status).toBe(200);
      expect(await row(ids[0])).toMatchObject({ itemStatus: 'aprobada', approvedPriceCents: 40000, receivedVersionSet: true });
    });

    it('versión recibida que vale menos (abriría baja): sigue en 409', async () => {
      const { srId, ids } = await make();
      expect((await rejectItems(srId, ids[0], 'other')).status).toBe(200);
      await freezeSpanishOffer(ids[0], 20000);
      await expectStillFinal(srId, ids[0], RECEIVED_ES);
    });

    it('versión que vale menos con una baja que el rechazo retiró: no pasa (422 OVER_VERSION_CAP, como hoy)', async () => {
      const { srId, ids } = await make();
      expect(
        (await h.api('POST', `/admin/buylist/items/${ids[0]}/revise-price`, { token: operatorToken, json: { revisedPriceCents: 40000, reasonCode: 'condition_mismatch' } })).status,
      ).toBe(200);
      expect((await rejectItems(srId, ids[0], 'other')).status).toBe(200);
      expect((await row(ids[0])).revisionState).toBe('cancelled');
      await freezeSpanishOffer(ids[0], 20000);
      mails = [];
      const before = await photo(srId, ids[0]);
      const res = await approve(ids[0], RECEIVED_ES);
      expect({ status: res.status, code: (res.body as any).error?.code }).toEqual({ status: 422, code: 'OVER_VERSION_CAP' });
      expect(await photo(srId, ids[0])).toEqual(before);
    });

    /** Solicitud sin oferta (cohorte vieja): es la única donde se puede ajustar, y ahí una versión menor no abre baja. */
    async function legacyRejected() {
      const { srId, ids } = await make();
      expect((await rejectItems(srId, ids[0], 'not_received')).status).toBe(200);
      await h.prisma.sellRequest.update({ where: { id: srId }, data: { offerSentAt: null } });
      await h.prisma.sellRequestItem.updateMany({ where: { sellRequestId: srId }, data: { offerDecision: null, offeredPriceCents: null, quotedPriceCents: 50000 } });
      return { srId, ids };
    }

    it('sin oferta: ajustar una rechazada a una versión que vale menos sigue en 409', async () => {
      const { srId, ids } = await legacyRejected();
      await freezeSpanishOffer(ids[0], 20000);
      mails = [];
      const before = await photo(srId, ids[0]);
      const res = await decide(ids[0], { decision: 'adjust', approvedPriceCents: 100, ...RECEIVED_ES });
      expect({ status: res.status, reason: (res.body as any).error?.details?.reason }).toEqual({ status: 409, reason: 'ITEM_FINAL' });
      expect(await photo(srId, ids[0])).toEqual(before);
    });

    it('sin oferta: ajustar una rechazada con la versión declarada da 200 y limpia el rechazo (reglas 2 y 4)', async () => {
      const { ids } = await legacyRejected();
      expect((await decide(ids[0], { decision: 'adjust', approvedPriceCents: 40000, ...RECEIVED })).status).toBe(200);
      expect(await row(ids[0])).toMatchObject({ itemStatus: 'ajustada', approvedPriceCents: 40000, rejectionCode: null, rejectedAt: null, rejectionReason: null, receivedVersionSet: true });
    });

    it('versión recibida que vale MÁS (no abre baja): 200 y se paga lo recibido', async () => {
      const { srId, ids } = await make();
      expect((await approve(ids[1], RECEIVED)).status).toBe(200);
      expect((await rejectItems(srId, ids[0], 'not_received')).status).toBe(200);
      await freezeSpanishOffer(ids[0], 60000);
      expect((await approve(ids[0], { ...RECEIVED_ES, expectedApprovedCents: 60000 })).status).toBe(200);
      expect(await row(ids[0])).toMatchObject({ itemStatus: 'aprobada', approvedPriceCents: 60000, receivedLanguage: 'es', receivedVersionSet: true });
      await expectThreeFigures(srId, 72000);
    });
  });
});
