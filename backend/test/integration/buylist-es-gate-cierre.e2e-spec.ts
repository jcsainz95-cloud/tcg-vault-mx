import { randomUUID } from 'crypto';
/**
 * §BUYLIST-ES — cierres del gate combinado F3+F4 (API_CONTRACT_BUYLIST_ES §4.7 «Cierre B1/BES-1», §9.2, §1) POR HTTP, CONTRA POSTGRES REAL, con el dial
 * del español ENCENDIDO (el estado en el que sale la migración `buylist_es_enable`):
 *  B1/BES-1  baja viva → retirar aprobando CON versión = 200; SIN versión = 409; aceptar el vendedor sin versión = 409; convertir sin versión = 409;
 *            `revise-price` sin versión = 409 (todo o nada, 0 escrituras).
 *  M5        la versión recibida y la aprobación van en UNA transacción: si la aprobación falla (AML) no queda `receivedVersionSet`.
 *  I1        promo con `receivedProductId:null` toma la versión declarada: la pieza nace con el `cardProductId` de la promo.
 *  BES-4b    `/quote` y `/quote/batch` anónimos sin `curveOfferCents` ni `cap.cents`.
 *  BES-7     `receivedProductId` fuera de int32 ⇒ 400.
 *  BES-8     `receive` con `items[]` atómico.
 */
import { E2EHarness } from './helpers/e2e-app';
import { alignLineIds } from './helpers/align-lines';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';

const CLABE = '012345678901234567';
const DIALS = [
  'buylist_spanish_enabled',
  'buylist_spanish_penalty_pct',
  'buylist_league_enabled',
  'buylist_cap_per_month_cents',
  'buylist_cap_per_request_cents',
  'buylist_minimum_request_cents',
  'buylist_minimum_offer_net_cents',
  'buylist_shipping_fee_cents',
  'buylist_operator_offer_cap_cents',
  'ine_threshold_cents',
] as const;

describe('E2E — §BUYLIST-ES cierres del gate F3+F4 (B1, M5, I1, BES-4b, BES-7, BES-8)', () => {
  let h: E2EHarness;
  let customer: string;
  let operator: string;
  let admin: string;
  let customerUserId: string;
  let addressId: string;
  let setId: string;
  let spy: jest.SpyInstance;
  const run = randomUUID().slice(0, 8);
  const prev: Record<string, unknown> = {};
  const cardIds: string[] = [];
  const converted: string[] = [];
  const today = () => new Date(new Date().toISOString().slice(0, 10));
  const err = (r: { body: unknown }) => (r.body as { error: { code: string; details?: Record<string, any> } }).error;
  const setDial = (key: string, value: unknown) =>
    h.prisma.configSetting.upsert({ where: { key }, update: { valueJson: value as never }, create: { key, valueJson: value as never } });

  async function card(n: string, market: number | null) {
    const c = await h.prisma.card.create({
      data: { externalId: `gc-${run}-${n}`, setId, name: `Carta GC ${run} ${n}`, number: n, rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal'] },
    });
    cardIds.push(c.id);
    if (market != null) {
      await h.prisma.priceReference.create({
        data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'manual', priceMxnCents: market, capturedDate: today(), isManualOverride: true, refKind: 'market' },
      });
    }
    return c.id;
  }
  const create = (items: Record<string, unknown>[]) =>
    h.api<any>('POST', '/buylist/requests', {
      token: customer,
      json: { items: items.map((i) => ({ productType: 'raw', rawCondition: 'NM', ...i })), clabe: CLABE, addressId },
    });
  const detail = async (srId: string) => (await h.api<any>('GET', `/admin/buylist/${srId}`, { token: admin })).body;
  async function toTransit(items: Record<string, unknown>[]) {
    const res = await create(items);
    expect(res.status).toBe(201);
    const srId = res.body.sellRequestId as string;
    const ids: string[] = alignLineIds((await detail(srId)).items, items);
    expect((await h.api('POST', `/admin/buylist/${srId}/offer`, { token: operator, json: { lines: ids.map((itemId) => ({ itemId, decision: 'buy' })) } })).status).toBe(200);
    expect((await h.api('POST', `/buylist/requests/${srId}/offer-response`, { token: customer, json: { decision: 'accept' } })).status).toBe(200);
    expect((await h.api('POST', `/admin/buylist/${srId}/confirm-shipment`, { token: operator, json: {} })).status).toBe(200);
    return { srId, ids };
  }
  const receive = (srId: string, items?: Record<string, unknown>[]) =>
    h.api<any>('POST', `/admin/buylist/${srId}/receive`, { token: operator, json: items ? { items } : {} });
  const verify = (srId: string) => h.api('POST', `/admin/buylist/${srId}/verify`, { token: operator });
  const decide = (itemId: string, json: Record<string, unknown>) => h.api<any>('PATCH', `/admin/buylist/items/${itemId}/decision`, { token: operator, json });
  const revise = (itemId: string, json: Record<string, unknown>) => h.api<any>('POST', `/admin/buylist/items/${itemId}/revise-price`, { token: operator, json });
  const respond = (srId: string, itemId: string, expected: number) =>
    h.api<any>('POST', `/buylist/requests/${srId}/items/${itemId}/revision-response`, { token: customer, json: { decision: 'accept', expectedRevisedPriceCents: expected } });
  const rowOf = (id: string) => h.prisma.sellRequestItem.findUniqueOrThrow({ where: { id } });
  const snap = async (ids: string[]) => JSON.stringify(await h.prisma.sellRequestItem.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' } }));
  /** Una baja por condición VIVA anterior al cierre (sin versión recibida), escrita a mano: con B1 ya no se puede emitir por la API. */
  const legacyBaja = (id: string, revised: number) =>
    h.prisma.sellRequestItem.update({
      where: { id },
      data: { itemStatus: 'ajustada', revisionState: 'pending', revisedPriceCents: revised, revisionProposedAt: new Date(), revisionReasonCode: 'condition_mismatch', approvedPriceCents: null },
    });

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    customer = await h.login(E2E_USERS.customer2.email, E2E_USERS.customer2.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    const u = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer2.email } });
    customerUserId = u.id;
    addressId = (await h.prisma.address.findFirstOrThrow({ where: { userId: u.id } })).id;
    setId = (await h.prisma.cardSet.create({ data: { externalId: `gc-${run}`, name: `Set GC ${run}` } })).id;
    for (const k of DIALS) prev[k] = (await h.prisma.configSetting.findUnique({ where: { key: k } }))?.valueJson;
    await setDial('buylist_spanish_enabled', true);
    await setDial('buylist_spanish_penalty_pct', 15);
    await setDial('buylist_league_enabled', true);
    for (const k of ['buylist_cap_per_month_cents', 'buylist_cap_per_request_cents', 'ine_threshold_cents', 'buylist_operator_offer_cap_cents']) await setDial(k, 1_000_000_000);
    for (const k of ['buylist_minimum_request_cents', 'buylist_minimum_offer_net_cents', 'buylist_shipping_fee_cents']) await setDial(k, 0);
    await h.prisma.kycProfile.upsert({
      where: { userId: customerUserId },
      update: { capPerMonthCentsOverride: 1_000_000_000, capPerRequestCentsOverride: null, ineFrontKey: 'kyc/gc-front', ineBackKey: 'kyc/gc-back' },
      create: { userId: customerUserId, capPerMonthCentsOverride: 1_000_000_000, ineFrontKey: 'kyc/gc-front', ineBackKey: 'kyc/gc-back' },
    });
    spy = jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (_m: MailMessage) => ({ id: 'm' }) as never);
  });
  afterAll(async () => {
    spy?.mockRestore();
    if (h) {
      if (converted.length) await h.prisma.inventoryItem.updateMany({ where: { id: { in: converted } }, data: { status: 'withdrawn' } });
      await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.kycProfile.update({ where: { userId: customerUserId }, data: { capPerRequestCentsOverride: null } });
      for (const k of DIALS) {
        if (prev[k] === undefined) await h.prisma.configSetting.deleteMany({ where: { key: k } });
        else await setDial(k, prev[k]);
      }
      await h.close();
    }
  });

  describe('B1/BES-1 — baja viva y versión confirmada (dial encendido)', () => {
    it('baja viva: retirar aprobando CON versión = 200 (paga lo pactado, baja retirada); SIN versión = 409 y 0 escrituras; aceptar sin versión = 409; convertir sin versión = 409', async () => {
      const c = await card('b1', 100_000);
      const t = await toTransit([{ cardId: c }, { cardId: c }]);
      expect((await receive(t.srId)).status).toBe(200); // recepción SIN items: nada confirmado
      expect((await verify(t.srId)).status).toBe(200);
      const [a, b] = t.ids;
      await legacyBaja(a, 40_000);
      await legacyBaja(b, 40_000);

      // sin versión: aprobar (retirar), 409 en 5/5 y 0 filas cambiadas
      const before = await snap(t.ids);
      let blocked = 0;
      for (let n = 0; n < 5; n++) {
        const r = await decide(a, { decision: 'approve' });
        if (r.status === 409 && err(r).code === 'VERSION_NOT_CONFIRMED') blocked += 1;
      }
      expect(blocked).toBe(5);
      // el vendedor acepta la baja sin versión recibida: 409, la línea NO se aprueba y la propuesta sigue viva
      const acc = await respond(t.srId, b, 40_000);
      expect([acc.status, err(acc).code]).toEqual([409, 'VERSION_NOT_CONFIRMED']);
      expect(err(acc).details?.itemIds).toEqual([b]);
      expect(await snap(t.ids)).toBe(before);
      const rb = await rowOf(b);
      expect([rb.itemStatus, rb.revisionState, rb.approvedPriceCents, rb.receivedVersionSet]).toEqual(['ajustada', 'pending', null, false]);

      // CON versión (la del selector, igual a lo declarado): retira la baja y paga lo pactado (50 000)
      const ok = await decide(a, { decision: 'approve', receivedLanguage: 'en' });
      expect(ok.status).toBe(200);
      const ra = await rowOf(a);
      expect([ra.itemStatus, ra.approvedPriceCents, ra.revisionState, ra.receivedVersionSet]).toEqual(['aprobada', 50_000, 'cancelled', true]);

      // convertir una línea aprobada SIN versión confirmada (alta con idioma por defecto) ⇒ 409 todo o nada: 0 piezas
      await h.prisma.sellRequestItem.update({ where: { id: b }, data: { itemStatus: 'aprobada', approvedPriceCents: 50_000, revisionState: null, revisedPriceCents: null } });
      const invBefore = await h.prisma.inventoryItem.count({ where: { sourceSellRequestItemId: b } });
      const conv = await h.api<any>('POST', `/admin/buylist/items/${b}/convert-to-inventory`, { token: operator, json: {} });
      expect([conv.status, err(conv).code]).toEqual([409, 'VERSION_NOT_CONFIRMED']);
      expect(err(conv).details?.itemIds).toEqual([b]);
      expect(await h.prisma.inventoryItem.count({ where: { sourceSellRequestItemId: b } })).toBe(invBefore);
      expect((await rowOf(b)).itemStatus).toBe('aprobada');
      // con la versión confirmada sí se da de alta
      await h.prisma.sellRequestItem.update({ where: { id: b }, data: { receivedVersionSet: true, receivedLanguage: 'en', receivedCardProductId: null } });
      const ok2 = await h.api<any>('POST', `/admin/buylist/items/${b}/convert-to-inventory`, { token: operator, json: {} });
      expect(ok2.status).toBe(200);
      converted.push(ok2.body.inventoryItemId);
    });

    it('revise-price SIN versión ⇒ 409 VERSION_NOT_CONFIRMED y 0 escrituras; CON versión ⇒ 200 y la baja queda con la versión escrita; con dial apagado y EN normal no se exige', async () => {
      const c = await card('b1rev', 100_000);
      const t = await toTransit([{ cardId: c }]);
      expect((await receive(t.srId)).status).toBe(200);
      const [id] = t.ids;
      const before = await snap(t.ids);
      const no = await revise(id, { revisedPriceCents: 30_000, reasonCode: 'condition_mismatch' });
      expect([no.status, err(no).code]).toEqual([409, 'VERSION_NOT_CONFIRMED']);
      expect(await snap(t.ids)).toBe(before);
      const yes = await revise(id, { revisedPriceCents: 30_000, reasonCode: 'condition_mismatch', receivedLanguage: 'en' });
      expect(yes.status).toBe(200);
      const r = await rowOf(id);
      expect([r.itemStatus, r.revisionState, r.revisedPriceCents, r.receivedVersionSet]).toEqual(['ajustada', 'pending', 30_000, true]);
      // con la versión ya escrita, el vendedor SÍ puede aceptar (la baja retira la aprobación al pactado ⇒ paga lo propuesto)
      expect((await respond(t.srId, id, 30_000)).status).toBe(200);
      expect((await rowOf(id)).approvedPriceCents).toBe(30_000);

      // dial apagado + EN normal: se emite como hoy, sin versión
      const c2 = await card('b1rev2', 100_000);
      const t2 = await toTransit([{ cardId: c2 }]);
      expect((await receive(t2.srId)).status).toBe(200);
      await setDial('buylist_spanish_enabled', false);
      try {
        expect((await revise(t2.ids[0], { revisedPriceCents: 30_000, reasonCode: 'condition_mismatch' })).status).toBe(200);
      } finally {
        await setDial('buylist_spanish_enabled', true);
      }
    });
  });

  describe('M5 — versión y aprobación en UNA transacción', () => {
    it('la aprobación falla (tope AML por solicitud) ⇒ NO queda `receivedVersionSet` ni lo recibido escrito', async () => {
      const c = await card('m5', 100_000);
      const t = await toTransit([{ cardId: c, language: 'es' }]);
      expect((await receive(t.srId)).status).toBe(200);
      expect((await verify(t.srId)).status).toBe(200);
      const [id] = t.ids;
      await h.prisma.kycProfile.update({ where: { userId: customerUserId }, data: { capPerRequestCentsOverride: 100 } });
      try {
        const before = await snap(t.ids);
        const r = await decide(id, { decision: 'approve', receivedLanguage: 'en' }); // ES→EN: alza; el AML la frena
        expect(r.status).toBeGreaterThanOrEqual(400);
        const row = await rowOf(id);
        expect([row.receivedVersionSet, row.receivedLanguage, row.receivedBreakdown, row.itemStatus]).toEqual([false, null, null, 'verificacion']);
        expect(await snap(t.ids)).toBe(before);
      } finally {
        await h.prisma.kycProfile.update({ where: { userId: customerUserId }, data: { capPerRequestCentsOverride: null } });
      }
      // sin el freno, la misma llamada aprueba y escribe versión + aprobación juntas
      const ok = await decide(id, { decision: 'approve', receivedLanguage: 'en', expectedApprovedCents: 50_000 });
      expect(ok.status).toBe(200);
      const row = await rowOf(id);
      expect([row.itemStatus, row.receivedVersionSet, row.receivedLanguage]).toEqual(['aprobada', true, 'en']);
    });
  });

  describe('I1 — promo/deck_exclusive con receivedProductId:null toma la versión declarada', () => {
    it('promo cotizada con `productId`: recibir con `receivedProductId:null` conserva el `cardProductId` de la promo y la pieza nace con él', async () => {
      const c = await card('i1', 100_000);
      const pid = 760_000_000 + Math.floor(Math.random() * 9_000_000);
      const cp = await h.prisma.cardProduct.create({ data: { cardId: c, tcgplayerProductId: pid, kind: 'promo', name: `Promo ${run}`, finishes: ['normal'] } });
      await h.prisma.priceReference.create({
        data: { cardId: c, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'manual', cardProductId: cp.id, priceMxnCents: 60_000, capturedDate: today(), isManualOverride: true, refKind: 'market' },
      });
      const t = await toTransit([{ cardId: c, productId: pid }]);
      const [id] = t.ids;
      expect((await rowOf(id)).cardProductId).toBe(pid);
      const r = await receive(t.srId, [{ itemId: id, receivedProductId: null }]);
      expect(r.status).toBe(200);
      expect((await verify(t.srId)).status).toBe(200);
      const row = await rowOf(id);
      expect([row.receivedVersionSet, row.receivedCardProductId, row.receivedLanguage, row.itemStatus]).toEqual([true, pid, 'en', 'verificacion']);
      expect((await decide(id, { decision: 'approve' })).status).toBe(200);
      const conv = await h.api<any>('POST', `/admin/buylist/items/${id}/convert-to-inventory`, { token: operator, json: {} });
      expect(conv.status).toBe(200);
      converted.push(conv.body.inventoryItemId);
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: conv.body.inventoryItemId } })).cardProductId).toBe(pid);
    });
  });

  describe('BES-4b — el público anónimo no ve el piso de compra', () => {
    it('`/quote` y `/quote/batch` (es y en, con piso) sin `curveOfferCents` ni `cap.cents` en NINGUNA parte del cuerpo; `finalOfferCents` y `cap.reason` sí', async () => {
      // mercado bajo para que el piso de compra mande (cap.reason 'floor')
      const cheap = await card('q-cheap', 300);
      const norm = await card('q-norm', 100_000);
      for (const cardId of [cheap, norm]) {
        for (const language of ['en', 'es']) {
          const q = await h.api<any>('POST', '/buylist/quote', { json: { cardId, productType: 'raw', rawCondition: 'NM', language } });
          expect(q.status).toBe(200);
          expect(JSON.stringify(q.body)).not.toMatch(/curveOfferCents/);
          expect(JSON.stringify(q.body.breakdown ?? {})).not.toMatch(/"cents":\d+,"reason"|"reason":"(floor|en_offer)","cents"/);
          if (q.body.breakdown?.cap) expect(Object.keys(q.body.breakdown.cap)).toEqual(['reason']);
        }
      }
      const b = await h.api<any>('POST', '/buylist/quote/batch', {
        json: { items: [cheap, norm].flatMap((cardId) => ['en', 'es'].map((language) => ({ cardId, productType: 'raw', rawCondition: 'NM', language }))) },
      });
      expect(b.status).toBe(200);
      expect(b.body.results).toHaveLength(4);
      expect(JSON.stringify(b.body)).not.toMatch(/curveOfferCents/);
      for (const r of b.body.results) if (r.breakdown?.cap) expect(Object.keys(r.breakdown.cap)).toEqual(['reason']);
      // el staff conserva todo (la solicitud congela el desglose interno)
      const res = await create([{ cardId: norm, language: 'es' }]);
      const adminItem = (await detail(res.body.sellRequestId)).items[0];
      expect(adminItem.breakdown).toHaveProperty('curveOfferCents');
    });
  });

  describe('BES-7 — receivedProductId acotado a int32', () => {
    it('2147483648 ⇒ 400 VALIDATION (nunca 500) en `decision`, `receive items[]` y `revise-price`; 2147483647 pasa la validación del DTO', async () => {
      const c = await card('b7', 100_000);
      const t = await toTransit([{ cardId: c }]);
      const [id] = t.ids;
      for (const bad of [2147483648, 99999999999]) {
        const r1 = await receive(t.srId, [{ itemId: id, receivedProductId: bad }]);
        expect(r1.status).toBe(400);
        const r2 = await decide(id, { decision: 'approve', receivedProductId: bad });
        expect(r2.status).toBe(400);
        const r3 = await revise(id, { revisedPriceCents: 1000, reasonCode: 'condition_mismatch', receivedProductId: bad });
        expect(r3.status).toBe(400);
      }
      const edge = await receive(t.srId, [{ itemId: id, receivedProductId: 2147483647 }]);
      expect(edge.status).not.toBe(400);
      expect(edge.status).toBeLessThan(500);
    });
  });

  describe('BES-8 — receive con items[] es atómico', () => {
    it('un ítem falla (VERSION_ALREADY_SET) ⇒ no se escribe NINGUNO de los demás', async () => {
      const c = await card('b8', 100_000);
      const t = await toTransit([{ cardId: c }, { cardId: c }]);
      const [a, b] = t.ids;
      expect((await receive(t.srId, [{ itemId: b, receivedLanguage: 'es' }])).status).toBe(200); // b ya decidido (baja ES)
      const before = await snap([a]);
      const r = await receive(t.srId, [{ itemId: a, receivedLanguage: 'es' }, { itemId: b, receivedLanguage: 'en' }]);
      expect([r.status, err(r).code]).toEqual([409, 'VERSION_ALREADY_SET']);
      expect(await snap([a])).toBe(before);
      expect((await rowOf(a)).receivedVersionSet).toBe(false);
    });
  });
});
