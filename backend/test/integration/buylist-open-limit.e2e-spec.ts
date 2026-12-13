/**
 * buylist-open-limit.e2e-spec.ts — §FOTO-STOCK §8 (FS-21..26) + enmiendas FS-29/30/31, lado servidor.
 * Máximo de solicitudes de venta abiertas por PERSONA (userId o misma CLABE). Postgres REAL, HTTP real; los únicos dobles son
 * los fallos inyectados del conteo / del conflicto de serialización, que es justo lo que se prueba.
 */
import { randomUUID } from 'crypto';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { Prisma } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { PiiCryptoService } from '../../src/common/crypto/pii-crypto.service';
import * as openLib from '../../src/modules/buylist/buylist-open-limit';
import * as stockLib from '../../src/modules/inventory/photo-stock';

const CLABE_A = '012345678901234567';
const CLABE_B = '012345678901234568';
const KEY = 'buylist_max_open_requests';
const DIALS = [
  'buylist_cap_per_month_cents', 'buylist_cap_per_request_cents', 'buylist_minimum_request_cents',
  'buylist_minimum_offer_net_cents', 'buylist_shipping_fee_cents', 'buylist_operator_offer_cap_cents', 'ine_threshold_cents',
  'photo_max_copies_per_card', KEY,
] as const;
const OPEN = ['cotizada', 'ofertada', 'aceptada', 'en_transito', 'recibida', 'verificacion', 'aprobada'] as const;
const CLOSED = ['pagada', 'rechazada', 'abandonada', 'expirada'] as const;

describe('E2E — §FOTO-STOCK §8: máximo de solicitudes abiertas por persona (FS-21..26, 29..31)', () => {
  let h: E2EHarness;
  let pii: PiiCryptoService;
  let card: string;
  let setId: string;
  let admin: string;
  let operator: string;
  let seq = 0;
  const run = randomUUID().slice(0, 8);
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const addr: Record<string, string> = {};
  const prev: Record<string, unknown> = {};
  const cardIds: string[] = [];
  const extraUsers: string[] = [];
  const err = (r: { body: unknown }) => (r.body as { error: { code: string; details?: Record<string, any> } }).error;
  const today = () => new Date(new Date().toISOString().slice(0, 10));
  const setDial = (key: string, value: unknown) => h.prisma.configSetting.upsert({ where: { key }, update: { valueJson: value as never }, create: { key, valueJson: value as never } });
  const lines = (cardId: string, n = 1) => Array.from({ length: n }, () => ({ cardId, productType: 'raw', rawCondition: 'NM' }));
  const create = (who: string, clabe: string | undefined = CLABE_A, items: Record<string, unknown>[] = lines(card)) =>
    h.api<any>('POST', '/buylist/requests', { token: tokens[who], json: { items, ...(clabe ? { clabe } : {}), addressId: addr[who] } });
  const openOf = (...users: string[]) => h.prisma.sellRequest.count({ where: { userId: { in: users.map((u) => ids[u]) }, status: { notIn: [...CLOSED] } } });
  const kycOf = (who: string) => h.prisma.kycProfile.findUnique({ where: { userId: ids[who] } });
  /** Siembra N solicitudes del estado dado (sin líneas: el conteo es por solicitud). */
  async function seed(who: string, n: number, status: string = 'cotizada') {
    for (let i = 0; i < n; i++) {
      await h.prisma.sellRequest.create({ data: { userId: ids[who], status: status as never, quotedTotalCents: 1000, clabeSnapshotEnc: 'x', pickupAddressSnapshot: {} as never } as never });
    }
  }
  async function mkCard(): Promise<string> {
    const n = `${++seq}`;
    const c = await h.prisma.card.create({ data: { externalId: `ol-${run}-${n}`, setId, name: `Carta OL ${run} ${n}`, number: n, rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal'] } });
    cardIds.push(c.id);
    await h.prisma.priceReference.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'manual', priceMxnCents: 20000, capturedDate: today(), isManualOverride: true, refKind: 'market' } });
    return c.id;
  }
  async function mkUser(tag: string, base: string): Promise<void> {
    const b = await h.prisma.user.findUniqueOrThrow({ where: { id: ids[base] } });
    const { id: _id, email: _e, ...rest } = b as Record<string, any>;
    const email = `ol-${run}-${tag}@e2e.local`;
    const u = await h.prisma.user.create({ data: { ...rest, email, googleId: null, phone: `5599${String(100000 + extraUsers.length).slice(-6)}` } as never });
    extraUsers.push(u.id);
    const a = await h.prisma.address.findFirstOrThrow({ where: { userId: ids[base] } });
    const { id: _aid, userId: _uid, ...arest } = a as Record<string, any>;
    const na = await h.prisma.address.create({ data: { ...arest, userId: u.id } as never });
    ids[tag] = u.id;
    addr[tag] = na.id;
    tokens[tag] = await h.login(email, E2E_USERS.customer2.password);
  }
  async function resetPeople(...users: string[]) {
    for (const u of users) {
      await h.prisma.sellRequest.deleteMany({ where: { userId: ids[u] } });
      await h.prisma.kycProfile.updateMany({ where: { userId: ids[u] }, data: { clabeEnc: null, clabeHmac: null, clabeUpdatedAt: null } });
    }
  }
  async function storeClabe(who: string, clabe: string) {
    await h.prisma.kycProfile.update({ where: { userId: ids[who] }, data: { clabeEnc: pii.encrypt(clabe), clabeHmac: pii.clabeBlindIndex(clabe) } });
  }
  /** El conflicto real de SSI: el motor lo aflora como P2034 (40001). */
  const conflict = () => new Prisma.PrismaClientKnownRequestError('could not serialize access', { code: 'P2034', clientVersion: 'test' });

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    pii = h.app.get(PiiCryptoService);
    for (const [k, u] of [['c1', E2E_USERS.customer], ['c2', E2E_USERS.customer2]] as const) {
      tokens[k] = await h.login(u.email, u.password);
      ids[k] = (await h.prisma.user.findUniqueOrThrow({ where: { email: u.email } })).id;
      addr[k] = (await h.prisma.address.findFirstOrThrow({ where: { userId: ids[k] } })).id;
    }
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    for (const k of DIALS) prev[k] = (await h.prisma.configSetting.findUnique({ where: { key: k } }))?.valueJson;
    for (const k of ['buylist_cap_per_month_cents', 'buylist_cap_per_request_cents', 'buylist_operator_offer_cap_cents', 'ine_threshold_cents']) await setDial(k, 1_000_000_000);
    for (const k of ['buylist_minimum_request_cents', 'buylist_minimum_offer_net_cents', 'buylist_shipping_fee_cents']) await setDial(k, 0);
    for (const k of ['c1', 'c2']) {
      await h.prisma.kycProfile.upsert({
        where: { userId: ids[k] },
        update: { capPerMonthCentsOverride: 1_000_000_000, ineFrontKey: 'kyc/ol-front', ineBackKey: 'kyc/ol-back' },
        create: { userId: ids[k], capPerMonthCentsOverride: 1_000_000_000, ineFrontKey: 'kyc/ol-front', ineBackKey: 'kyc/ol-back' },
      });
    }
    setId = (await h.prisma.cardSet.create({ data: { externalId: `ol-${run}`, name: `Set OL ${run}` } })).id;
    card = await mkCard();
  });

  afterAll(async () => {
    if (h) {
      const all = [ids.c1, ids.c2, ...extraUsers];
      await h.prisma.sellRequest.deleteMany({ where: { OR: [{ userId: { in: all } }, { items: { some: { cardId: { in: cardIds } } } }] } });
      await h.prisma.inventoryItem.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
      await h.prisma.cardSet.deleteMany({ where: { id: setId } });
      await h.prisma.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: all } }, { action: 'photo.settings_update' }] } });
      await h.prisma.kycProfile.deleteMany({ where: { userId: { in: extraUsers } } });
      await h.prisma.address.deleteMany({ where: { userId: { in: extraUsers } } });
      await h.prisma.user.deleteMany({ where: { id: { in: extraUsers } } });
      for (const k of DIALS) {
        if (prev[k] === undefined) await h.prisma.configSetting.deleteMany({ where: { key: k } });
        else await setDial(k, prev[k]);
      }
      await h.close();
    }
  });

  beforeEach(async () => {
    jest.restoreAllMocks();
    await h.prisma.configSetting.deleteMany({ where: { key: KEY } });
    await setDial('photo_max_copies_per_card', 1000);
    await resetPeople('c1', 'c2');
  });

  describe('FS-21 · el límite por estado', () => {
    it('con 2 abiertas crea; con 3 (una cotizada) la 4.ª ⇒ 409 {open:3,max:3} y 0 filas', async () => {
      await seed('c1', 2);
      const ok = await create('c1');
      expect([ok.status, ok.status === 201 ? '' : JSON.stringify(ok.body)]).toEqual([201, '']);
      const over = await create('c1');
      expect(over.status).toBe(409);
      expect(err(over).code).toBe('BUYLIST_OPEN_LIMIT');
      expect(err(over).details).toEqual({ open: 3, max: 3 });
      expect(await openOf('c1')).toBe(3);
    });
    it.each(OPEN)('una solicitud %s ocupa cupo', async (st) => {
      await seed('c1', 3, st);
      const r = await create('c1');
      expect([r.status, r.status === 409 ? err(r).code : '']).toEqual([409, 'BUYLIST_OPEN_LIMIT']);
    });
    it.each(CLOSED)('una solicitud %s NO ocupa cupo', async (st) => {
      await seed('c1', 3, st);
      const r = await create('c1');
      expect([r.status, r.status === 201 ? '' : JSON.stringify(r.body)]).toEqual([201, '']);
    });
  });

  describe('FS-22 · identidad: persona, no cuenta', () => {
    it('dos cuentas con la misma CLABE comparten cupo: 3 entre ambas ⇒ la 4.ª, desde cualquiera, 409', async () => {
      await storeClabe('c1', CLABE_A);
      await storeClabe('c2', CLABE_A);
      await seed('c1', 2);
      await seed('c2', 1);
      for (const who of ['c1', 'c2']) {
        const r = await create(who, CLABE_A);
        expect([who, r.status, r.status === 409 ? err(r).details : null]).toEqual([who, 409, { open: 3, max: 3 }]);
      }
    });
    it('la CLABE entrante (aún sin guardar) ya cuenta: la otra cuenta tiene 3 con esa CLABE', async () => {
      await storeClabe('c2', CLABE_A);
      await seed('c2', 3);
      expect(err(await create('c1', CLABE_A)).code).toBe('BUYLIST_OPEN_LIMIT');
    });
    it('CLABE distinta, o cuenta sin CLABE, no se suma', async () => {
      await storeClabe('c2', CLABE_B);
      await seed('c2', 3);
      const distinct = await create('c1', CLABE_A);
      expect(distinct.status).toBe(201);
      await resetPeople('c1', 'c2');
      await seed('c2', 3); // c2 sin CLABE guardada
      expect((await create('c1', CLABE_A)).status).toBe(201);
    });
    it('`open` no expone ids ni datos de la otra cuenta (forma exacta del error)', async () => {
      await storeClabe('c1', CLABE_A);
      await storeClabe('c2', CLABE_A);
      await seed('c2', 3);
      const r = await create('c1', CLABE_A);
      expect(Object.keys(err(r).details ?? {}).sort()).toEqual(['max', 'open']);
      const text = JSON.stringify(r.body);
      expect(text).not.toContain(ids.c2);
      expect(text).not.toContain(E2E_USERS.customer2.email);
    });
  });

  describe('FS-23 / FS-29 · concurrencia (SSI + reintento, sin candado)', () => {
    it('misma cuenta, 2 abiertas, 2 envíos a la vez ⇒ nunca más de 3 y exactamente una crea (k/N)', async () => {
      let ok = 0;
      const N = 8;
      for (let i = 0; i < N; i++) {
        await resetPeople('c1');
        await seed('c1', 2);
        const [a, b] = await Promise.all([create('c1'), create('c1')]);
        const created = [a, b].filter((r) => r.status === 201).length;
        const open = await openOf('c1');
        expect(open).toBeLessThanOrEqual(3);
        if (created === 1 && open === 3 && [a, b].filter((r) => r.status !== 201).every((r) => [409, 503].includes(r.status))) ok += 1;
      }
      expect(`${ok}/${N}`).toBe(`${N}/${N}`);
    });
    it('cuentas con la misma CLABE (1+1 abiertas), 2 envíos a la vez ⇒ nunca más de 3 entre ambas (k/N)', async () => {
      let ok = 0;
      const N = 8;
      for (let i = 0; i < N; i++) {
        await resetPeople('c1', 'c2');
        await storeClabe('c1', CLABE_A);
        await storeClabe('c2', CLABE_A);
        await seed('c1', 2);
        await seed('c2', 0);
        // c1 tiene 2; c2 envía a la vez que c1 ⇒ solo una llega a 3
        const [a, b] = await Promise.all([create('c1', CLABE_A), create('c2', CLABE_A)]);
        const open = await openOf('c1', 'c2');
        expect(open).toBeLessThanOrEqual(3);
        if ([a, b].filter((r) => r.status === 201).length === 1 && open === 3) ok += 1;
      }
      expect(`${ok}/${N}`).toBe(`${N}/${N}`);
    });
    it('FS-29: sin pg_advisory en el módulo buylist (ni en el tope por carta)', () => {
      const dir = join(__dirname, '../../src/modules/buylist');
      const hits = readdirSync(dir).filter((f) => f.endsWith('.ts') && /pg_advisory|lockCards/.test(readFileSync(join(dir, f), 'utf8')));
      expect(hits).toEqual([]);
    });
    it('FS-29: 16 clientes a la vez sobre la misma carta (tope 10) ⇒ nunca se excede; 503 BUSY_TRY_AGAIN medido k/N', async () => {
      const tags = Array.from({ length: 16 }, (_, i) => `m${i}`);
      for (const t of tags) if (!ids[t]) await mkUser(t, 'c2');
      await setDial('photo_max_copies_per_card', 10);
      const ROUNDS = 5;
      let busy = 0;
      let total = 0;
      let exceeded = 0;
      let dirty = 0;
      for (let r = 0; r < ROUNDS; r++) {
        await h.prisma.sellRequest.deleteMany({ where: { userId: { in: tags.map((t) => ids[t]) } } });
        const res = await Promise.all(tags.map((t, i) => create(t, `0000000000000${String(i).padStart(5, '0')}`, lines(card))));
        total += res.length;
        for (const x of res) {
          if (x.status === 503) {
            busy += 1;
            expect(err(x).code).toBe('BUSY_TRY_AGAIN');
          } else expect([x.status, x.status === 201 || x.status === 409 ? '' : JSON.stringify(x.body)]).toEqual([x.status, '']);
        }
        if ((await h.prisma.sellRequestItem.count({ where: { cardId: card } })) > 10) exceeded += 1;
        // todo-o-nada: cada 503/409 no dejó filas
        const created = res.filter((x) => x.status === 201).length;
        if ((await h.prisma.sellRequest.count({ where: { userId: { in: tags.map((t) => ids[t]) } } })) !== created) dirty += 1;
      }
      await h.prisma.sellRequest.deleteMany({ where: { userId: { in: tags.map((t) => ids[t]) } } });
      console.info(`FS-29 503 BUSY_TRY_AGAIN: ${busy}/${total} (referencia con candado: 21/80; sin candado, contrato: 5/80)`);
      expect([exceeded, dirty]).toEqual([0, 0]);
      expect(busy).toBeLessThanOrEqual(5 * (total / 80));
    }, 120_000);
  });

  describe('FS-24 · el ajuste', () => {
    const patch = (json: unknown, token = admin) => h.api<any>('PATCH', '/admin/photo/settings', { token, json: json as Record<string, unknown> });
    it('default 3 con la fila ausente; GET lo expone', async () => {
      const g = await h.api<any>('GET', '/admin/photo/settings', { token: admin });
      expect(g.body[KEY] ?? g.body.settings?.[KEY]).toBe(3);
    });
    it('PATCH solo super_admin (operador 403, anónimo 401) y valida el rango', async () => {
      expect((await patch({ [KEY]: 5 }, operator)).status).toBe(403);
      expect((await h.api('PATCH', '/admin/photo/settings', { json: { [KEY]: 5 } })).status).toBe(401);
      for (const bad of [0, 21, 2.5, '3', null, -1]) expect([bad, (await patch({ [KEY]: bad })).status]).toEqual([bad, 400]);
      expect((await h.prisma.configSetting.findUnique({ where: { key: KEY } }))).toBeNull();
      for (const good of [1, 20]) expect((await patch({ [KEY]: good })).status).toBe(200);
    });
    it('rige en la siguiente solicitud y no toca las existentes', async () => {
      await seed('c1', 3);
      expect(err(await create('c1')).code).toBe('BUYLIST_OPEN_LIMIT');
      expect((await patch({ [KEY]: 4 })).status).toBe(200);
      const ok = await create('c1');
      expect(ok.status).toBe(201);
      expect((await patch({ [KEY]: 1 })).status).toBe(200);
      expect(await openOf('c1')).toBe(4); // bajar el valor no cancela nada
      const over = await create('c1');
      expect([over.status, err(over).details]).toEqual([409, { open: 4, max: 1 }]);
    });
    it('un valor corrupto en BD no se usa: vale 3', async () => {
      await setDial(KEY, 0);
      await seed('c1', 3);
      expect(err(await create('c1')).details).toEqual({ open: 3, max: 3 });
    });
  });

  describe('FS-25 · staff exento y existentes intactas', () => {
    it('un cliente con 5 abiertas las conserva y solo se le niega la siguiente', async () => {
      await seed('c1', 5);
      const r = await create('c1');
      expect([r.status, err(r).details]).toEqual([409, { open: 5, max: 3 }]);
      expect(await openOf('c1')).toBe(5);
    });
    it('el staff opera sobre una solicitud existente sin consultar el límite', async () => {
      const made = await create('c1');
      expect(made.status).toBe(201);
      const spy = jest.spyOn(openLib, 'countOpenRequests');
      const detail = await h.api<any>('GET', `/admin/buylist/${made.body.sellRequestId}`, { token: operator });
      const offer = await h.api<any>('POST', `/admin/buylist/${made.body.sellRequestId}/offer`, {
        token: operator,
        json: { lines: detail.body.items.map((i: any) => ({ itemId: i.id, decision: 'buy' })) },
      });
      expect([offer.status, JSON.stringify(offer.body).includes('BUYLIST_OPEN_LIMIT')]).toEqual([200, false]);
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('FS-26 / FS-31 · orden de evaluación', () => {
    it('límite §8 y tope por carta violados a la vez ⇒ BUYLIST_OPEN_LIMIT, sin filas', async () => {
      await setDial('photo_max_copies_per_card', 1);
      await h.prisma.inventoryItem.create({
        data: { folio: `OL-${run}-1`, cardId: card, productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: 300, status: 'in_stock', finish: 'normal', language: 'en', ownerType: 'platform', source: 'manual' } as never,
      });
      await seed('c1', 3);
      const r = await create('c1');
      expect(err(r).code).toBe('BUYLIST_OPEN_LIMIT');
      expect(await h.prisma.sellRequestItem.count({ where: { cardId: card } })).toBe(0);
      await h.prisma.inventoryItem.deleteMany({ where: { cardId: card } });
    });
    it('tope por carta y tope mensual violados a la vez ⇒ BUYLIST_CARD_CAP (carta antes que mes)', async () => {
      await setDial('photo_max_copies_per_card', 1);
      await h.prisma.inventoryItem.create({
        data: { folio: `OL-${run}-2`, cardId: card, productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: 300, status: 'in_stock', finish: 'normal', language: 'en', ownerType: 'platform', source: 'manual' } as never,
      });
      await h.prisma.kycProfile.update({ where: { userId: ids.c1 }, data: { capPerMonthCentsOverride: 1 } });
      try {
        expect(err(await create('c1')).code).toBe('BUYLIST_CARD_CAP');
      } finally {
        await h.prisma.kycProfile.update({ where: { userId: ids.c1 }, data: { capPerMonthCentsOverride: 1_000_000_000 } });
        await h.prisma.inventoryItem.deleteMany({ where: { cardId: card } });
      }
    });
    it('el conteo de §8 cae ⇒ 503 BUYLIST_CAP_UNAVAILABLE, sin filas ni KYC nuevo (no se asume 0)', async () => {
      jest.spyOn(openLib, 'countOpenRequests').mockRejectedValue(new Error('boom'));
      const before = await kycOf('c1');
      const r = await create('c1', CLABE_A);
      expect([r.status, err(r).code]).toEqual([503, 'BUYLIST_CAP_UNAVAILABLE']);
      expect(await h.prisma.sellRequest.count({ where: { userId: ids.c1 } })).toBe(0);
      expect(await kycOf('c1')).toEqual(before);
    });
  });

  describe('FS-29 / M-2 · el 40001 se re-lanza y se reintenta', () => {
    it('un 40001 en el conteo de §8 NO se vuelve 503 CAP_UNAVAILABLE: se reintenta y crea', async () => {
      const real = openLib.countOpenRequests;
      const spy = jest.spyOn(openLib, 'countOpenRequests').mockRejectedValueOnce(conflict() as never);
      spy.mockImplementation(real);
      const r = await create('c1');
      expect([r.status, r.status === 201 ? '' : JSON.stringify(r.body)]).toEqual([201, '']);
      expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
    it('un 40001 en el conteo del tope por carta también se reintenta y crea', async () => {
      const real = stockLib.countStockGroups;
      const spy = jest.spyOn(stockLib, 'countStockGroups').mockRejectedValueOnce(conflict() as never);
      spy.mockImplementation(real);
      const r = await create('c1');
      expect(r.status).toBe(201);
      expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
    it('reintentos agotados ⇒ 503 BUSY_TRY_AGAIN, sin filas ni KYC nuevo', async () => {
      jest.spyOn(openLib, 'countOpenRequests').mockRejectedValue(conflict());
      const before = await kycOf('c1');
      const r = await create('c1', CLABE_A);
      expect([r.status, err(r).code]).toEqual([503, 'BUSY_TRY_AGAIN']);
      expect(await h.prisma.sellRequest.count({ where: { userId: ids.c1 } })).toBe(0);
      expect(await kycOf('c1')).toEqual(before);
    }, 60_000);
  });

  describe('FS-30 · la CLABE nueva solo se guarda si la solicitud se crea', () => {
    const snap = async (who: string) => {
      const k = await kycOf(who);
      return k && { clabeEnc: k.clabeEnc, clabeHmac: k.clabeHmac, clabeUpdatedAt: k.clabeUpdatedAt, ineFrontKey: k.ineFrontKey, ineBackKey: k.ineBackKey, kycStatus: k.kycStatus };
    };
    it('409 BUYLIST_OPEN_LIMIT no deja CLABE; el éxito sí', async () => {
      await seed('c1', 3);
      const before = await snap('c1');
      expect(err(await create('c1', CLABE_A)).code).toBe('BUYLIST_OPEN_LIMIT');
      expect(await snap('c1')).toEqual(before);
      expect((await kycOf('c1'))?.clabeHmac ?? null).toBeNull();
      await h.prisma.sellRequest.deleteMany({ where: { userId: ids.c1 } });
      expect((await create('c1', CLABE_A)).status).toBe(201);
      const after = await kycOf('c1');
      expect(after?.clabeHmac).toBe(pii.clabeBlindIndex(CLABE_A));
      expect(after?.clabeEnc).toBeTruthy();
    });
    it('409 BUYLIST_CARD_CAP no deja CLABE', async () => {
      await setDial('photo_max_copies_per_card', 1);
      await h.prisma.inventoryItem.create({
        data: { folio: `OL-${run}-3`, cardId: card, productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: 300, status: 'in_stock', finish: 'normal', language: 'en', ownerType: 'platform', source: 'manual' } as never,
      });
      const before = await snap('c1');
      expect(err(await create('c1', CLABE_A)).code).toBe('BUYLIST_CARD_CAP');
      expect(await snap('c1')).toEqual(before);
      await h.prisma.inventoryItem.deleteMany({ where: { cardId: card } });
    });
    it('409 por tope mensual no deja CLABE', async () => {
      await h.prisma.kycProfile.update({ where: { userId: ids.c1 }, data: { capPerMonthCentsOverride: 1 } });
      try {
        const before = await snap('c1');
        const r = await create('c1', CLABE_A);
        expect([r.status, err(r).code, err(r).details?.scope]).toEqual([expect.any(Number), 'BUYLIST_LIMIT_EXCEEDED', 'per_month']);
        expect(await snap('c1')).toEqual(before);
        expect(await h.prisma.sellRequest.count({ where: { userId: ids.c1 } })).toBe(0);
      } finally {
        await h.prisma.kycProfile.update({ where: { userId: ids.c1 }, data: { capPerMonthCentsOverride: 1_000_000_000 } });
      }
    });
    it('503 (conteo caído) no deja CLABE', async () => {
      jest.spyOn(stockLib, 'countStockGroups').mockRejectedValue(new Error('boom'));
      const before = await snap('c1');
      expect(err(await create('c1', CLABE_A)).code).toBe('BUYLIST_CAP_UNAVAILABLE');
      expect(await snap('c1')).toEqual(before);
    });
  });
});
