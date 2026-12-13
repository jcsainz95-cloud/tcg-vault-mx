/**
 * buylist-card-cap.e2e-spec.ts — §FOTO-STOCK §7 (FS-15..FS-20, lado servidor). Tope por carta en la compra PÚBLICA.
 * Postgres REAL, HTTP real, sin mocks de Prisma (salvo el fallo inyectado del conteo, que es lo que se prueba).
 */
import { randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import * as stockLib from '../../src/modules/inventory/photo-stock';

const CLABE = '012345678901234567';
const DIALS = [
  'buylist_cap_per_month_cents', 'buylist_cap_per_request_cents', 'buylist_minimum_request_cents',
  'buylist_minimum_offer_net_cents', 'buylist_shipping_fee_cents', 'buylist_operator_offer_cap_cents', 'ine_threshold_cents',
  'photo_max_copies_per_card', 'buylist_max_open_requests',
] as const;

describe('E2E — §FOTO-STOCK §7: tope por carta en la compra pública (FS-15..FS-20)', () => {
  let h: E2EHarness;
  let c1: string;
  let c2: string;
  let operator: string;
  let u1Id: string;
  let u2Id: string;
  let a1: string;
  let a2: string;
  let setId: string;
  let seq = 0;
  const tokens: Record<string, string> = {};
  const run = randomUUID().slice(0, 8);
  const prev: Record<string, unknown> = {};
  const cardIds: string[] = [];
  const srIds: string[] = [];
  const err = (r: { body: unknown }) => (r.body as { error: { code: string; details?: Record<string, any> } }).error;
  const today = () => new Date(new Date().toISOString().slice(0, 10));
  const setDial = (key: string, value: unknown) => h.prisma.configSetting.upsert({ where: { key }, update: { valueJson: value as never }, create: { key, valueJson: value as never } });
  const setCap = (n: number) => setDial('photo_max_copies_per_card', n);

  async function mkCard(): Promise<string> {
    const n = `${++seq}`;
    const c = await h.prisma.card.create({
      data: { externalId: `cap-${run}-${n}`, setId, name: `Carta Cap ${run} ${n}`, number: n, rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal'] },
    });
    cardIds.push(c.id);
    await h.prisma.priceReference.create({
      data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'manual', priceMxnCents: 20000, capturedDate: today(), isManualOverride: true, refKind: 'market' },
    });
    return c.id;
  }
  const lines = (cardId: string, n: number) => Array.from({ length: n }, () => ({ cardId, productType: 'raw', rawCondition: 'NM' }));
  const create = (who: 'c1' | 'c2', items: Record<string, unknown>[]) =>
    h.api<any>('POST', '/buylist/requests', { token: tokens[who], json: { items, clabe: CLABE, addressId: who === 'c1' ? a1 : a2 } });
  async function piece(cardId: string, status: string, ownerType: 'platform' | 'customer' = 'platform') {
    return h.prisma.inventoryItem.create({
      data: {
        folio: `CAP-${run}-${++seq}`, cardId, productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: 300, status: status as never,
        finish: 'normal', language: 'en', ownerType, source: 'manual' as never,
        ...(ownerType === 'customer' ? { ownerUserId: u1Id, ownershipStatus: 'settled' as never } : {}),
      } as never,
    });
  }
  const pieces = async (cardId: string, status: string, n: number) => { for (let i = 0; i < n; i++) await piece(cardId, status); };
  const countSr = (cardId: string) => h.prisma.sellRequestItem.count({ where: { cardId } });
  /** Siembra una solicitud con N líneas de la carta en el estado dado (la API no fabrica estados raros). */
  async function seedSr(user: string, cardId: string, o: { n: number; reqStatus?: string; itemStatus?: string; decision?: 'buy' | 'skip' | null }) {
    const sr = await h.prisma.sellRequest.create({
      data: {
        userId: user, status: (o.reqStatus ?? 'cotizada') as never, quotedTotalCents: 1000, clabeSnapshotEnc: 'x', pickupAddressSnapshot: {} as never,
        items: { create: Array.from({ length: o.n }, () => ({ cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal', quotedPriceCents: 100, itemStatus: (o.itemStatus ?? 'cotizada') as never, offerDecision: (o.decision ?? null) as never })) },
      } as never,
    });
    srIds.push(sr.id);
    return sr;
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    tokens.c1 = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    tokens.c2 = await h.login(E2E_USERS.customer2.email, E2E_USERS.customer2.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    const u1 = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email } });
    const u2 = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer2.email } });
    u1Id = u1.id; u2Id = u2.id;
    a1 = (await h.prisma.address.findFirstOrThrow({ where: { userId: u1Id } })).id;
    a2 = (await h.prisma.address.findFirstOrThrow({ where: { userId: u2Id } })).id;
    for (const k of DIALS) prev[k] = (await h.prisma.configSetting.findUnique({ where: { key: k } }))?.valueJson;
    for (const k of ['buylist_cap_per_month_cents', 'buylist_cap_per_request_cents', 'buylist_operator_offer_cap_cents', 'ine_threshold_cents']) await setDial(k, 1_000_000_000);
    await setDial('buylist_max_open_requests', 20); // §8 aparte (buylist-open-limit.e2e-spec): aquí no estorba al tope por carta
    for (const k of ['buylist_minimum_request_cents', 'buylist_minimum_offer_net_cents', 'buylist_shipping_fee_cents']) await setDial(k, 0);
    for (const id of [u1Id, u2Id]) {
      await h.prisma.kycProfile.upsert({
        where: { userId: id },
        update: { capPerMonthCentsOverride: 1_000_000_000, ineFrontKey: 'kyc/cap-front', ineBackKey: 'kyc/cap-back' },
        create: { userId: id, capPerMonthCentsOverride: 1_000_000_000, ineFrontKey: 'kyc/cap-front', ineBackKey: 'kyc/cap-back' },
      });
    }
    setId = (await h.prisma.cardSet.create({ data: { externalId: `cap-${run}`, name: `Set Cap ${run}` } })).id;
    c1 = await mkCard();
    c2 = await mkCard();
  });

  afterAll(async () => {
    if (h) {
      await h.prisma.sellRequest.deleteMany({ where: { OR: [{ id: { in: srIds } }, { items: { some: { cardId: { in: cardIds } } } }] } });
      await h.prisma.inventoryItem.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
      await h.prisma.cardSet.deleteMany({ where: { id: setId } });
      for (const k of DIALS) {
        if (prev[k] === undefined) await h.prisma.configSetting.deleteMany({ where: { key: k } });
        else await setDial(k, prev[k]);
      }
      await h.close();
    }
  });

  beforeEach(async () => {
    jest.restoreAllMocks();
    await setCap(10);
    // cada prueba usa cartas propias: se limpian las del par base
    await h.prisma.sellRequest.deleteMany({ where: { items: { some: { cardId: { in: [c1, c2] } } } } });
    await h.prisma.inventoryItem.deleteMany({ where: { cardId: { in: [c1, c2] } } });
  });

  describe('FS-16 · borde exacto y todo-o-nada', () => {
    it('existencias 6 + comprometidas 2 + 2 copias = 10 ⇒ crea; con 3 ⇒ 409 BUYLIST_CARD_CAP {maxAcceptable:2} y 0 filas', async () => {
      await pieces(c1, 'listed', 6);
      await seedSr(u2Id, c1, { n: 2 });
      const over = await create('c1', lines(c1, 3));
      expect(over.status).toBe(409);
      expect(err(over).code).toBe('BUYLIST_CARD_CAP');
      expect(err(over).details).toMatchObject({ cardId: c1, maxAcceptable: 2 });
      expect(await h.prisma.sellRequest.count({ where: { userId: u1Id, items: { some: { cardId: c1 } } } })).toBe(0);
      const ok = await create('c1', lines(c1, 2));
      expect([ok.status, ok.status === 201 ? '' : JSON.stringify(ok.body)]).toEqual([201, '']);
      srIds.push(ok.body.sellRequestId);
      const full = await create('c1', lines(c1, 1));
      expect(full.status).toBe(409);
      expect(err(full).details?.maxAcceptable).toBe(0);
    });

    it('una línea sin cupo y otra válida ⇒ 409 y nada creado; details.cards lista todas las que se pasan', async () => {
      await pieces(c1, 'in_stock', 10);
      const r = await create('c1', [...lines(c2, 1), ...lines(c1, 1)]);
      expect(r.status).toBe(409);
      expect(err(r).details).toMatchObject({ cardId: c1, maxAcceptable: 0 });
      expect(err(r).details?.cards).toEqual([{ cardId: c1, maxAcceptable: 0 }]);
      expect(await countSr(c2)).toBe(0);
      expect(JSON.stringify(r.body)).not.toMatch(/inventario|stockTotal|"cap"/i);
    });

    it('M-2: dos cartas que se pasan a la vez ⇒ details.cards trae AMBAS (con su cupo) y nada se crea', async () => {
      await pieces(c1, 'in_stock', 10);
      await pieces(c2, 'in_stock', 9);
      const r = await create('c1', [...lines(c1, 1), ...lines(c2, 2)]);
      expect(r.status).toBe(409);
      expect(err(r).code).toBe('BUYLIST_CARD_CAP');
      expect(err(r).details?.cards).toHaveLength(2);
      expect(err(r).details?.cards).toEqual(expect.arrayContaining([{ cardId: c1, maxAcceptable: 0 }, { cardId: c2, maxAcceptable: 1 }]));
      expect(await countSr(c1)).toBe(0);
      expect(await countSr(c2)).toBe(0);
    });

    it('el tope es por carta: otra carta con cupo no se ve afectada', async () => {
      await pieces(c1, 'in_stock', 10);
      const r = await create('c1', lines(c2, 1));
      expect(r.status).toBe(201);
      srIds.push(r.body.sellRequestId);
    });

    it('503 BUYLIST_CAP_UNAVAILABLE si falla el conteo (no se asume cero) y nada se crea', async () => {
      jest.spyOn(stockLib, 'countStockGroups').mockRejectedValue(new Error('boom'));
      const r = await create('c1', lines(c1, 1));
      expect(r.status).toBe(503);
      expect(err(r).code).toBe('BUYLIST_CAP_UNAVAILABLE');
      expect(await countSr(c1)).toBe(0);
    });
  });

  describe('FS-15 · qué cuenta', () => {
    it.each(['in_stock', 'listed', 'reserved', 'picking', 'in_custody'])('pieza de plataforma %s ocupa cupo', async (st) => {
      await setCap(1);
      await piece(c1, st);
      const r = await create('c1', lines(c1, 1));
      expect([r.status, r.status === 409 ? err(r).code : '']).toEqual([409, 'BUYLIST_CARD_CAP']);
    });
    it.each(['shipped', 'delivered', 'lost', 'damaged', 'withdrawn'])('pieza de plataforma %s NO ocupa cupo', async (st) => {
      await setCap(1);
      await piece(c1, st);
      const r = await create('c1', lines(c1, 1));
      expect(r.status).toBe(201);
      srIds.push(r.body.sellRequestId);
    });
    it('pieza de un cliente (bóveda) no ocupa cupo', async () => {
      await setCap(1);
      await piece(c1, 'in_custody', 'customer');
      const r = await create('c1', lines(c1, 1));
      expect(r.status).toBe(201);
      srIds.push(r.body.sellRequestId);
    });
    it.each(['cotizada', 'ofertada', 'aceptada', 'en_transito', 'recibida', 'verificacion', 'aprobada', 'pagada'])('línea en solicitud %s ocupa cupo', async (st) => {
      await setCap(1);
      await seedSr(u2Id, c1, { n: 1, reqStatus: st });
      expect((await create('c1', lines(c1, 1))).status).toBe(409);
    });
    it.each(['rechazada', 'abandonada', 'expirada'])('línea en solicitud %s NO ocupa cupo', async (st) => {
      await setCap(1);
      await seedSr(u2Id, c1, { n: 1, reqStatus: st });
      const r = await create('c1', lines(c1, 1));
      expect(r.status).toBe(201);
      srIds.push(r.body.sellRequestId);
    });
    it.each(['rechazada', 'convertida_inventario'])('línea con estado %s NO ocupa cupo', async (st) => {
      await setCap(1);
      await seedSr(u2Id, c1, { n: 1, reqStatus: 'verificacion', itemStatus: st });
      const r = await create('c1', lines(c1, 1));
      expect(r.status).toBe(201);
      srIds.push(r.body.sellRequestId);
    });
    it('línea con offerDecision skip NO ocupa; con buy sí', async () => {
      await setCap(1);
      await seedSr(u2Id, c1, { n: 1, reqStatus: 'ofertada', decision: 'skip' });
      const free = await create('c1', lines(c1, 1));
      expect(free.status).toBe(201);
      srIds.push(free.body.sellRequestId);
      await h.prisma.sellRequest.deleteMany({ where: { id: free.body.sellRequestId } });
      await seedSr(u2Id, c1, { n: 1, reqStatus: 'ofertada', decision: 'buy' });
      expect((await create('c1', lines(c1, 1))).status).toBe(409);
    });
    it('una pieza convertida no se cuenta dos veces: línea convertida + pieza en tienda = 1', async () => {
      await setCap(2);
      await seedSr(u2Id, c1, { n: 1, reqStatus: 'verificacion', itemStatus: 'convertida_inventario' });
      await piece(c1, 'in_stock');
      const r = await create('c1', lines(c1, 1));
      expect(r.status).toBe(201);
      srIds.push(r.body.sellRequestId);
      expect((await create('c1', lines(c1, 1))).status).toBe(409);
    });
  });

  describe('FS-17 · concurrencia', () => {
    it('dos clientes a la vez con 1 lugar libre ⇒ exactamente una crea y la otra 409 (5/5 rondas)', async () => {
      let ok = 0;
      const N = 5;
      for (let i = 0; i < N; i++) {
        await h.prisma.sellRequest.deleteMany({ where: { items: { some: { cardId: c1 } } } });
        await h.prisma.inventoryItem.deleteMany({ where: { cardId: c1 } });
        await pieces(c1, 'in_stock', 9);
        const [a, b] = await Promise.all([create('c1', lines(c1, 1)), create('c2', lines(c1, 1))]);
        const st = [a.status, b.status].sort();
        if (st[0] === 201 && st[1] === 409 && (await countSr(c1)) === 1) ok += 1;
      }
      expect(`${ok}/${N}`).toBe(`${N}/${N}`);
    });

    it('dos solicitudes cruzadas con varias cartas en orden opuesto ⇒ sin interbloqueo; ambas resuelven', async () => {
      for (let i = 0; i < 3; i++) {
        await h.prisma.sellRequest.deleteMany({ where: { items: { some: { cardId: { in: [c1, c2] } } } } });
        const [a, b] = await Promise.all([create('c1', [...lines(c1, 1), ...lines(c2, 1)]), create('c2', [...lines(c2, 1), ...lines(c1, 1)])]);
        expect([a.status, b.status]).toEqual([201, 201]);
      }
    });
  });

  describe('FS-18 · atCap en el cotizador', () => {
    const quote = (cardId: string) => h.api<any>('POST', '/buylist/quote', { json: { cardId, productType: 'raw', rawCondition: 'NM' } });
    it('atCap false con cupo y true con cupo 0; la oferta en dinero no cambia; sin existencias ni tope en la respuesta', async () => {
      const before = await quote(c1);
      expect(before.status).toBe(200);
      expect(before.body.atCap).toBe(false);
      await pieces(c1, 'in_stock', 10);
      const after = await quote(c1);
      expect(after.body.atCap).toBe(true);
      expect(after.body.quote).toEqual(before.body.quote);
      expect(Object.keys(after.body).filter((k) => k !== 'atCap' && /stock|cap$|existencias/i.test(k))).toEqual([]);
      expect(JSON.stringify(after.body)).not.toMatch(/"total":10|"cap":10/);
    });
    it('batch: atCap por línea ok; el conteo caído no tumba el cotizador (atCap false)', async () => {
      await pieces(c1, 'in_stock', 10);
      const r = await h.api<any>('POST', '/buylist/quote/batch', { json: { items: [{ cardId: c1, productType: 'raw', rawCondition: 'NM' }, { cardId: c2, productType: 'raw', rawCondition: 'NM' }] } });
      expect(r.status).toBe(200);
      expect(r.body.results.map((x: any) => x.atCap)).toEqual([true, false]);
      jest.spyOn(stockLib, 'countStockGroups').mockRejectedValue(new Error('boom'));
      const down = await quote(c1);
      expect([down.status, down.body.atCap]).toEqual([200, false]);
    });
  });

  describe('FS-19 · cambio de tope y staff exento', () => {
    it('el ajuste rige en la siguiente solicitud; las ya creadas no se tocan al bajar el tope', async () => {
      await setCap(5);
      const first = await create('c1', lines(c1, 3));
      expect(first.status).toBe(201);
      srIds.push(first.body.sellRequestId);
      await setCap(1);
      expect((await create('c2', lines(c1, 1))).status).toBe(409);
      const row = await h.prisma.sellRequest.findUniqueOrThrow({ where: { id: first.body.sellRequestId }, include: { items: true } });
      expect(row.items).toHaveLength(3);
      expect(row.status).toBe('cotizada');
      await setCap(20);
      const next = await create('c2', lines(c1, 5));
      expect(next.status).toBe(201);
      srIds.push(next.body.sellRequestId);
    });

    it('staff exento: no hay creación por staff con tope; ofertar/avanzar una solicitud existente no consulta existencias ni responde BUYLIST_CARD_CAP aunque la carta ya esté al tope', async () => {
      const made = await create('c1', lines(c1, 2));
      expect(made.status).toBe(201);
      srIds.push(made.body.sellRequestId);
      await pieces(c1, 'in_stock', 10);
      await setCap(1);
      const spy = jest.spyOn(stockLib, 'countStockGroups');
      const detail = await h.api<any>('GET', `/admin/buylist/${made.body.sellRequestId}`, { token: operator });
      const offer = await h.api<any>('POST', `/admin/buylist/${made.body.sellRequestId}/offer`, {
        token: operator,
        json: { lines: detail.body.items.map((i: any) => ({ itemId: i.id, decision: 'buy' })) },
      });
      expect([offer.status, JSON.stringify(offer.body).includes('BUYLIST_CARD_CAP')]).toEqual([200, false]);
      expect(spy).not.toHaveBeenCalled();
    });
  });
});
