import { randomUUID } from 'crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Prisma } from '@prisma/client';
/**
 * §BUYLIST-ES — re-gate R2 (API_CONTRACT_BUYLIST_ES §4.8; gate 91c02fa2) POR HTTP, CONTRA POSTGRES REAL, con el dial del español ENCENDIDO:
 *  I-R2-1  «línea anterior» (`versionOffers IS NULL` + `en`) NO exige versión: aprobada convierte con el pago idéntico; baja viva heredada que el vendedor acepta
 *          y luego se convierte; `needsVersion`; `VERSION_REQUIRES_REVIEW`; `convert-all` parcial con `failed[] VERSION_NOT_CONFIRMED`; backfill de la migración
 *          de encendido sobre filas sembradas antes.
 *  I-R2-2  `revise-price` con el mismo monto: escribe la versión (sin baja ni correo nuevo), idempotente puro, `VERSION_ALREADY_SET`.
 *  BES-9   `receivedLanguage:null` ⇒ 400 (no cuenta como «igual a lo declarado»).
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

describe('E2E — §BUYLIST-ES re-gate R2 (§4.8: líneas anteriores al encendido, revise-price idempotente, needsVersion, convert-all parcial, BES-9)', () => {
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
      data: { externalId: `r2-${run}-${n}`, setId, name: `Carta R2 ${run} ${n}`, number: n, rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal'] },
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
    setId = (await h.prisma.cardSet.create({ data: { externalId: `r2-${run}`, name: `Set R2 ${run}` } })).id;
    for (const k of DIALS) prev[k] = (await h.prisma.configSetting.findUnique({ where: { key: k } }))?.valueJson;
    await setDial('buylist_spanish_enabled', true);
    await setDial('buylist_spanish_penalty_pct', 15);
    await setDial('buylist_league_enabled', true);
    for (const k of ['buylist_cap_per_month_cents', 'buylist_cap_per_request_cents', 'ine_threshold_cents', 'buylist_operator_offer_cap_cents']) await setDial(k, 1_000_000_000);
    for (const k of ['buylist_minimum_request_cents', 'buylist_minimum_offer_net_cents', 'buylist_shipping_fee_cents']) await setDial(k, 0);
    await h.prisma.kycProfile.upsert({
      where: { userId: customerUserId },
      update: { capPerMonthCentsOverride: 1_000_000_000, capPerRequestCentsOverride: null, ineFrontKey: 'kyc/r2-front', ineBackKey: 'kyc/r2-back' },
      create: { userId: customerUserId, capPerMonthCentsOverride: 1_000_000_000, ineFrontKey: 'kyc/r2-front', ineBackKey: 'kyc/r2-back' },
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

  /** Línea ANTERIOR al encendido: la cotizó el código viejo (sin `versionOffers`). */
  const legacify = (ids: string[]) => h.prisma.sellRequestItem.updateMany({ where: { id: { in: ids } }, data: { versionOffers: Prisma.DbNull, versionMarkets: Prisma.DbNull } });
  const adminItem = async (srId: string, itemId: string) => (await detail(srId)).items.find((i: any) => i.id === itemId);

  describe('I-R2-1 — líneas anteriores al encendido (versionOffers NULL + en)', () => {
    it('aprobada heredada: aprobar SIN versión = 200 y needsVersion=false; convierte con el pago idéntico (costo = lo ofertado)', async () => {
      const c = await card('l1', 100_000);
      const t = await toTransit([{ cardId: c }]);
      const [id] = t.ids;
      await legacify([id]);
      expect((await receive(t.srId)).status).toBe(200);
      expect((await verify(t.srId)).status).toBe(200);
      const offered = (await rowOf(id)).offeredPriceCents as number;
      const ap = await decide(id, { decision: 'approve' });
      expect(ap.status).toBe(200);
      expect((await rowOf(id)).approvedPriceCents).toBe(offered);
      expect((await adminItem(t.srId, id)).needsVersion).toBe(false);
      const cv = await h.api<any>('POST', `/admin/buylist/items/${id}/convert-to-inventory`, { token: operator, json: {} });
      expect(cv.status).toBe(200);
      converted.push(cv.body.inventoryItemId);
      const inv = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: cv.body.inventoryItemId } });
      expect([inv.acquisitionCostCents, inv.language, inv.cardProductId]).toEqual([offered, 'en', null]);
    });

    it('baja viva heredada: el vendedor ACEPTA (200, paga lo pactado) y luego se convierte', async () => {
      const c = await card('l2', 100_000);
      const t = await toTransit([{ cardId: c }]);
      const [id] = t.ids;
      await legacify([id]);
      expect((await receive(t.srId)).status).toBe(200);
      expect((await verify(t.srId)).status).toBe(200);
      await legacyBaja(id, 40_000);
      expect((await adminItem(t.srId, id)).needsVersion).toBe(false);
      const acc = await respond(t.srId, id, 40_000);
      expect(acc.status).toBe(200);
      const r = await rowOf(id);
      expect([r.itemStatus, r.approvedPriceCents, r.revisionState]).toEqual(['aprobada', 40_000, 'accepted']);
      const cv = await h.api<any>('POST', `/admin/buylist/items/${id}/convert-to-inventory`, { token: operator, json: {} });
      expect(cv.status).toBe(200);
      converted.push(cv.body.inventoryItemId);
      expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: cv.body.inventoryItemId } })).acquisitionCostCents).toBe(40_000);
    });

    it('needsVersion: línea ES aprobada sin versión ⇒ true; llave DISTINTA ⇒ 409 VERSION_REQUIRES_REVIEW sin escritura; MISMA llave ⇒ solo escribe la versión (precio intacto)', async () => {
      const c = await card('nv', 100_000);
      const t = await toTransit([{ cardId: c, language: 'es' }]);
      const [id] = t.ids;
      expect((await receive(t.srId)).status).toBe(200);
      expect((await verify(t.srId)).status).toBe(200);
      const offered = (await rowOf(id)).offeredPriceCents as number;
      await h.prisma.sellRequestItem.update({ where: { id }, data: { itemStatus: 'aprobada', approvedPriceCents: offered } });
      expect((await adminItem(t.srId, id)).needsVersion).toBe(true);
      const before = await snap([id]);
      const diff = await decide(id, { decision: 'approve', receivedLanguage: 'en' });
      expect([diff.status, err(diff).code]).toEqual([409, 'VERSION_REQUIRES_REVIEW']);
      expect(await snap([id])).toBe(before);
      const same = await decide(id, { decision: 'approve', receivedLanguage: 'es' });
      expect(same.status).toBe(200);
      const r = await rowOf(id);
      expect([r.itemStatus, r.approvedPriceCents, r.offeredPriceCents, r.receivedVersionSet, r.receivedLanguage]).toEqual(['aprobada', offered, offered, true, 'es']);
      expect((await adminItem(t.srId, id)).needsVersion).toBe(false);
    });

    it('convert-all PARCIAL: la línea sin versión va a failed[] VERSION_NOT_CONFIRMED y no frena a la heredada (200, 0 piezas de la fallida)', async () => {
      const c = await card('ca', 100_000);
      const t = await toTransit([{ cardId: c }, { cardId: c, language: 'es' }]);
      const [legacy, es] = t.ids;
      await legacify([legacy]);
      expect((await receive(t.srId)).status).toBe(200);
      expect((await verify(t.srId)).status).toBe(200);
      for (const id of t.ids) {
        await h.prisma.sellRequestItem.update({ where: { id }, data: { itemStatus: 'aprobada', approvedPriceCents: (await rowOf(id)).offeredPriceCents } });
      }
      const loc = await h.prisma.vaultLocation.create({ data: { zone: 'platform_stock', box: `R2${Date.now()}`, row: '1', slot: '1', label: 'R2-1' } });
      const cv = await h.api<any>('POST', `/admin/buylist/${t.srId}/convert-all`, { token: operator, json: { locationId: loc.id } });
      expect(cv.status).toBe(200);
      expect(cv.body.converted.map((x: any) => x.itemId)).toEqual([legacy]);
      expect(cv.body.failed).toEqual([{ itemId: es, code: 'VERSION_NOT_CONFIRMED' }]);
      expect(cv.body.skipped).toEqual([]);
      converted.push(cv.body.converted[0].inventoryItemId);
      expect(await h.prisma.inventoryItem.count({ where: { sourceSellRequestItemId: es } })).toBe(0);
      // reintento seguro: la heredada ya convertida se salta, la fallida sigue fallando igual
      const again = await h.api<any>('POST', `/admin/buylist/${t.srId}/convert-all`, { token: operator, json: { locationId: loc.id } });
      expect([again.status, again.body.converted.length, again.body.failed]).toEqual([200, 0, [{ itemId: es, code: 'VERSION_NOT_CONFIRMED' }]]);
    });
  });

  describe('I-R2-2 — revise-price con el mismo monto resuelve la versión antes de volver idempotente', () => {
    it('mismo monto + versión ⇒ ESCRIBE la versión (sin baja ni correo nuevo); repetir ⇒ 0 escrituras; otra versión ⇒ 409 VERSION_ALREADY_SET', async () => {
      const c = await card('rv', 100_000);
      const t = await toTransit([{ cardId: c }]);
      const [id] = t.ids;
      expect((await receive(t.srId)).status).toBe(200);
      expect((await verify(t.srId)).status).toBe(200);
      await legacyBaja(id, 40_000); // baja viva por condición SIN versión (anterior al cierre)
      const proposedAt = (await rowOf(id)).revisionProposedAt;
      const mailsBefore = spy.mock.calls.length;
      const w = await revise(id, { revisedPriceCents: 40_000, reasonCode: 'condition_mismatch', receivedLanguage: 'en' });
      expect(w.status).toBe(200);
      const r = await rowOf(id);
      expect([r.receivedVersionSet, r.receivedLanguage, r.itemStatus, r.revisionState, r.revisedPriceCents]).toEqual([true, 'en', 'ajustada', 'pending', 40_000]);
      expect(r.revisionProposedAt).toEqual(proposedAt);
      expect(spy.mock.calls.length).toBe(mailsBefore);
      // idempotente puro
      const snapA = await snap([id]);
      expect((await revise(id, { revisedPriceCents: 40_000, reasonCode: 'condition_mismatch', receivedLanguage: 'en' })).status).toBe(200);
      expect(await snap([id])).toBe(snapA);
      // VERSION_ALREADY_SET con otra versión (mismo monto)
      const other = await revise(id, { revisedPriceCents: 40_000, reasonCode: 'condition_mismatch', receivedLanguage: 'es' });
      expect([other.status, err(other).code]).toEqual([409, 'VERSION_ALREADY_SET']);
      expect(await snap([id])).toBe(snapA);
    });
  });

  describe('BES-9 — receivedLanguage:null no es «igual a lo declarado»', () => {
    it('PATCH decision, revise-price y receive con receivedLanguage:null ⇒ 400 y 0 escrituras', async () => {
      const c = await card('b9', 100_000);
      const t = await toTransit([{ cardId: c }]);
      const [id] = t.ids;
      expect((await receive(t.srId)).status).toBe(200);
      expect((await verify(t.srId)).status).toBe(200);
      const before = await snap([id]);
      expect((await decide(id, { decision: 'approve', receivedLanguage: null })).status).toBe(400);
      expect((await revise(id, { revisedPriceCents: 30_000, reasonCode: 'condition_mismatch', receivedLanguage: null })).status).toBe(400);
      expect((await receive(t.srId, [{ itemId: id, receivedLanguage: null }])).status).toBe(400);
      expect(await snap([id])).toBe(before);
    });
  });

  describe('Backfill de la migración de encendido (§4.8, UPDATE antes de los diales) sobre filas sembradas ANTES', () => {
    const sqlOf = () => {
      const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261215120100_buylist_es_enable/migration.sql'), 'utf8');
      const m = /UPDATE "SellRequestItem"[\s\S]*?;/.exec(sql);
      if (!m) throw new Error('la migración de encendido no trae el UPDATE de normalización');
      expect(sql.indexOf('UPDATE "SellRequestItem"')).toBeLessThan(sql.indexOf('INSERT INTO "ConfigSetting"'));
      return m[0];
    };
    it('normaliza SOLO aprobada-sin-convertir y baja viva heredadas EN; no toca montos ni desgloses; es idempotente; el resto queda igual', async () => {
      const c = await card('bf', 100_000);
      const t = await toTransit([{ cardId: c }, { cardId: c }, { cardId: c }, { cardId: c }, { cardId: c, language: 'es' }]);
      const [apr, baja, recibida, nueva, es] = t.ids;
      expect((await receive(t.srId)).status).toBe(200);
      expect((await verify(t.srId)).status).toBe(200);
      await legacify([apr, baja, recibida]);
      await h.prisma.sellRequestItem.update({ where: { id: apr }, data: { itemStatus: 'aprobada', approvedPriceCents: 50_000 } });
      await legacyBaja(baja, 40_000);
      await h.prisma.sellRequestItem.update({ where: { id: nueva }, data: { itemStatus: 'aprobada', approvedPriceCents: 50_000 } }); // versionOffers {} ⇒ NO es heredada
      await h.prisma.sellRequestItem.update({ where: { id: es }, data: { itemStatus: 'aprobada', approvedPriceCents: 50_000 } });
      const strip = (r: Record<string, unknown>) => {
        const { receivedVersionSet: _a, receivedLanguage: _b, receivedCardProductId: _c, ...rest } = r;
        return JSON.stringify(rest);
      };
      const before = new Map<string, Record<string, unknown>>();
      for (const id of t.ids) before.set(id, (await rowOf(id)) as never);
      const sql = sqlOf();
      const touched = await h.prisma.$executeRawUnsafe(sql); // sentencia estática del repo (sin entrada de usuario)
      const dump = JSON.stringify(await h.prisma.sellRequestItem.findMany({ where: { id: { in: [apr, baja] } }, select: { id: true, itemStatus: true, revisionState: true, language: true, versionOffers: true, receivedVersionSet: true } }));
      expect({ touched: touched >= 2, dump: touched >= 2 ? '' : dump }).toEqual({ touched: true, dump: '' });
      for (const id of [apr, baja]) {
        const r = await rowOf(id);
        expect([r.receivedVersionSet, r.receivedLanguage, r.receivedCardProductId, r.receivedBreakdown]).toEqual([true, 'en', null, null]);
        expect(strip(r as never)).toBe(strip(before.get(id) as never)); // montos, desglose y baja intactos
      }
      for (const id of [recibida, nueva, es]) {
        const r = await rowOf(id);
        expect(r.receivedVersionSet).toBe(false);
        expect(JSON.stringify(r)).toBe(JSON.stringify(before.get(id)));
      }
      const once = await snap(t.ids);
      await h.prisma.$executeRawUnsafe(sql);
      expect(await snap(t.ids)).toBe(once);
    });
  });

});
