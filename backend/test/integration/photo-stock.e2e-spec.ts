/**
 * photo-stock.e2e-spec.ts — §FOTO-STOCK (docs/API_CONTRACT_FOTO_STOCK.md; FS-1..8, FS-10, FS-12 del lado servidor). Postgres REAL, HTTP real.
 * El proveedor de visión es SIMULADO a nivel de `fetch` (⛔ nunca la API real ni una llave real).
 */
import { createHash, randomUUID } from 'crypto';
import * as http from 'http';
import { execSync } from 'child_process';
import { readdirSync, readFileSync } from 'fs';
import sharp from 'sharp';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { AnthropicVisionProvider, VISION_PROVIDER } from '../../src/modules/photo/vision.provider';
import { PSA_CLIENT } from '../../src/modules/photo/psa.client';
import { PHOTO_ERROR_STORE } from '../../src/modules/photo/photo-error-store';
import * as stockLib from '../../src/modules/inventory/photo-stock';
import { DEFAULT_PRICING_CURVE } from '../../src/common/pricing-curve';

const RUN = Date.now().toString(36);
const PREFIX = `fstock-${RUN}`;

// ------------------------------------------------------------------------------------------------ dobles
interface Call {
  url: string;
  init: { headers: Record<string, string>; body: string };
}
const calls: Call[] = [];
type Scripted = { status?: number; text?: string; throws?: boolean; tokensIn?: number; tokensOut?: number };
let script: (n: number) => Scripted = () => ({});
let nextRead: Record<string, unknown> = {};
const resetFetch = () => {
  calls.length = 0;
  script = () => ({});
};
const fakeFetch = (async (url: string, init: Call['init']) => {
  calls.push({ url, init });
  const s = script(calls.length);
  if (s.throws) throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
  const status = s.status ?? 200;
  const body = {
    content: [{ type: 'text', text: s.text ?? JSON.stringify(nextRead) }],
    usage: { input_tokens: s.tokensIn ?? 1000, output_tokens: s.tokensOut ?? 100 },
    model: 'claude-haiku-5-5',
  };
  return { ok: status < 300, status, json: async () => body } as unknown as Response;
}) as unknown as typeof fetch;

const psa = { enabled: false, lookup: jest.fn(async (_c: string): Promise<unknown> => null) };
const store = { enabled: true, keep: jest.fn(async (_b: Buffer) => undefined) };

// ----------------------------------------------------------------------------------------------- helpers
const read = (o: Record<string, unknown> = {}) => ({
  name: 'Foto Pikachu', number: '25', printedTotal: 165, setHint: 'Foto Set', language: 'en', finish: 'normal', stamp: 'none', kind: 'single',
  certNumber: null, gradeCompany: null, grade: null, legible: true, problem: null, confidence: 95, ...o,
});

async function jpeg(w = 120, h = 168, exif = false): Promise<Buffer> {
  let s = sharp({ create: { width: w, height: h, channels: 3, background: { r: 120, g: 80, b: 200 } } });
  if (exif) s = s.withExif({ IFD0: { Copyright: 'dueno-secreto-gps' } });
  return s.jpeg({ quality: 90 }).toBuffer();
}

function multipart(fields: Record<string, string>, image?: Buffer): { body: Buffer; type: string } {
  const b = `----foto${randomUUID().replace(/-/g, '')}`;
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) parts.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  if (image) parts.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="image"; filename="s.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`), image, Buffer.from('\r\n'));
  parts.push(Buffer.from(`--${b}--\r\n`));
  return { body: Buffer.concat(parts), type: `multipart/form-data; boundary=${b}` };
}


const MONEY = /marketCents|buySuggestedCents|prefill|acquisitionCostCents/;

describe('§FOTO-STOCK — existencias por carta y tope (servidor)', () => {
  let h: E2EHarness;
  let admin: string;
  let operator: string;
  let customerId: string;
  let opId: string;
  let adminId: string;
  let setId: string;
  let img: Buffer;
  let seq = 0;
  const cardIds: string[] = [];
  const prevCfg = new Map<string, unknown>();
  const CFG = ['pricing_curve', 'buylist_spanish_enabled', 'buylist_spanish_penalty_pct', 'buylist_cap_per_month_cents'];
  const setCfg = (key: string, v: unknown) => h.prisma.configSetting.upsert({ where: { key }, update: { valueJson: v as never }, create: { key, valueJson: v as never } });
  const patch = (json: Record<string, unknown>, token = admin) => h.api('PATCH', '/admin/photo/settings', { token, json });

  function postPhoto(token: string, fields: Record<string, string>): Promise<{ status: number; body: any }> {
    const { body, type } = multipart(fields, img);
    return new Promise((resolve, reject) => {
      const url = new URL(`${(h as unknown as { baseUrl: string }).baseUrl}/admin/photo/recognize`);
      const headers: Record<string, string> = { 'content-type': type, 'content-length': String(body.length), accept: 'application/json', authorization: `Bearer ${token}` };
      const req = http.request({ hostname: url.hostname, port: url.port, path: url.pathname, method: 'POST', headers }, (res) => {
        let txt = '';
        res.on('data', (c) => (txt += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(txt) }));
      });
      req.on('error', reject);
      req.write(body);
      req.end();
    });
  }
  const shot = (token: string, mode = 'alta') => postPhoto(token, { clientShotId: randomUUID(), mode });

  async function mkCard(tag: string, o: { name?: string; number?: string; finishes?: string[] } = {}) {
    const finishes = o.finishes ?? ['normal'];
    const c = await h.prisma.card.create({
      data: { externalId: `${PREFIX}-${tag}`, setId, name: o.name ?? `FStock ${tag}`, number: o.number ?? String(100 + cardIds.length), availableFinishes: finishes as never, rarity: 'Rare Holo' },
    });
    cardIds.push(c.id);
    await h.prisma.priceReference.create({
      data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: finishes[0] as never, source: 'tcgdex', priceUsdCents: null, priceMxnCents: 100000, capturedDate: new Date(), refKind: 'market' } as never,
    });
    return c;
  }
  async function piece(cardId: string, status: string, o: { ownerType?: 'platform' | 'customer'; language?: 'en' | 'es'; finish?: string; cardProductId?: number | null } = {}) {
    const ownerType = o.ownerType ?? 'platform';
    seq += 1;
    return h.prisma.inventoryItem.create({
      data: {
        folio: `FS-${RUN}-${seq}`, cardId, productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: 300, status: status as never,
        finish: (o.finish ?? 'normal') as never, language: o.language ?? 'en', ownerType, source: 'manual' as never,
        ...(o.cardProductId != null ? { cardProductId: o.cardProductId } : {}),
        ...(ownerType === 'customer' ? { ownerUserId: customerId, ownershipStatus: 'settled' as never } : {}),
      } as never,
    });
  }
  const many = async (cardId: string, status: string, n: number, o = {}) => {
    for (let i = 0; i < n; i++) await piece(cardId, status, o);
  };
  const recognize = async (card: { name: string; number: string }, token = admin, mode = 'alta') => {
    nextRead = read({ name: card.name, number: card.number, finish: 'normal' });
    return shot(token, mode);
  };
  const countOf = (cardId: string) => h.prisma.inventoryItem.count({ where: { cardId, source: 'photo' as never } });
  const ln = (cardId: string, o: Record<string, unknown> = {}) => ({ productType: 'raw', source: 'photo', rawCondition: 'NM', finish: 'normal', language: 'en', acquisitionType: 'compra', acquisitionCostCents: 100, cardId, ...o });
  const alta = (token: string, key: string, items: Record<string, unknown>[], extra: Record<string, unknown> = {}) =>
    h.api('POST', '/admin/inventory/items/batch', { token, json: { batchKey: key, items, ...extra } });
  const photoAudits = (cardId: string) => h.prisma.auditLog.findMany({ where: { action: 'inventory.photo_create', entityType: 'InventoryItem' }, orderBy: { createdAt: 'asc' } }).then(async (rows) => {
    const ids = (await h.prisma.inventoryItem.findMany({ where: { cardId }, select: { folio: true } })).map((i) => i.folio);
    return rows.filter((r) => ids.includes(r.entityId as string));
  });

  beforeAll(async () => {
    h = await E2EHarness.create((b) =>
      b
        .overrideProvider(VISION_PROVIDER)
        .useFactory({ factory: () => new AnthropicVisionProvider({ apiKey: 'sk-ant-fake-for-tests', model: 'claude-haiku-5-5', fetchImpl: fakeFetch, sleep: async () => undefined }) })
        .overrideProvider(PSA_CLIENT)
        .useValue(psa)
        .overrideProvider(PHOTO_ERROR_STORE)
        .useValue(store),
    );
    await seedE2E(h.prisma);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    customerId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email } })).id;
    opId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.operator.email } })).id;
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
    for (const k of CFG) prevCfg.set(k, (await h.prisma.configSetting.findUnique({ where: { key: k } }))?.valueJson);
    await setCfg('pricing_curve', { ...DEFAULT_PRICING_CURVE, buy: { binCents: 100, points: [{ marketCents: 2500, pctBp: 7000 }, { marketCents: 500000, pctBp: 7000 }] } });
    await setCfg('buylist_spanish_enabled', true);
    await setCfg('buylist_spanish_penalty_pct', 15);
    await setCfg('buylist_cap_per_month_cents', 1_000_000_000);
    setId = (await h.prisma.cardSet.create({ data: { externalId: PREFIX, name: 'FStock Set', printedTotal: 165, ptcgoCode: 'FSK' } })).id;
    img = await jpeg();
    await h.prisma.photoRecognition.deleteMany({});
    await h.prisma.photoCounter.deleteMany({});
  });

  afterAll(async () => {
    if (h) {
      const items = await h.prisma.inventoryItem.findMany({ where: { cardId: { in: cardIds } }, select: { id: true } });
      const ids = items.map((i) => i.id);
      await h.prisma.inventoryMovement.deleteMany({ where: { itemId: { in: ids } } });
      await h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: ids } } }).catch(() => undefined);
      await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.inventoryItem.deleteMany({ where: { id: { in: ids } } });
      await h.prisma.inventoryBatch.deleteMany({ where: { actorUserId: { in: [opId, adminId] }, kind: 'create', createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
      await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.cardProduct.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
      await h.prisma.cardSet.deleteMany({ where: { id: setId } });
      await h.prisma.photoRecognition.deleteMany({});
      await h.prisma.photoCounter.deleteMany({});
      await h.prisma.auditLog.deleteMany({ where: { action: { in: ['inventory.photo_create', 'inventory.photo_cost_ignored', 'photo.settings_update'] } } });
      await h.prisma.configSetting.deleteMany({ where: { key: { startsWith: 'photo_' } } });
      for (const k of CFG) {
        const v = prevCfg.get(k);
        if (v === undefined) await h.prisma.configSetting.deleteMany({ where: { key: k } });
        else await setCfg(k, v);
      }
      await h.close();
    }
  });

  beforeEach(async () => {
    resetFetch();
    nextRead = read();
    psa.enabled = false;
    await h.prisma.photoCounter.deleteMany({});
    await h.prisma.configSetting.deleteMany({ where: { key: 'photo_max_copies_per_card' } });
    jest.restoreAllMocks();
  });

  describe('FS-1/2/3 · el conteo', () => {
    it('FS-1: listed×2, reserved, picking, in_stock, in_custody ⇒ total 6; shipped/delivered/lost/damaged/withdrawn no suman', async () => {
      const c = await mkCard('S1');
      await many(c.id, 'listed', 2);
      for (const st of ['reserved', 'picking', 'in_stock', 'in_custody', 'shipped', 'delivered', 'lost', 'damaged', 'withdrawn']) await piece(c.id, st);
      const r = await recognize(c);
      expect(r.status).toBe(200);
      expect(r.body.candidates[0].stock).toMatchObject({ total: 6, cap: 10 });
    });

    it.each([
      ['in_stock', 1], ['listed', 1], ['reserved', 1], ['picking', 1], ['in_custody', 1],
      ['shipped', 0], ['delivered', 0], ['lost', 0], ['damaged', 0], ['withdrawn', 0],
    ])('FS-1 (por estado): una pieza %s ⇒ total %i', async (status, want) => {
      const c = await mkCard(`S1-${status}`);
      await piece(c.id, status);
      const r = await recognize(c);
      expect(r.body.candidates[0].stock.total).toBe(want);
    });

    it('FS-2: piezas de clientes (ownerType≠platform) no suman', async () => {
      const c = await mkCard('S2');
      await many(c.id, 'in_stock', 2);
      await many(c.id, 'in_custody', 3, { ownerType: 'customer' });
      await piece(c.id, 'listed', { ownerType: 'customer' });
      const r = await recognize(c);
      expect(r.body.candidates[0].stock.total).toBe(2);
    });

    it('FS-3: byVersion y versions[].stockCount separan idioma, acabado, liga y patrón; Σ byVersion = total; sin piezas = 0', async () => {
      const c = await mkCard('S3', { finishes: ['normal', 'holofoil'] });
      await h.prisma.cardProduct.create({ data: { cardId: c.id, tcgplayerProductId: -991001, kind: 'stamped', name: 'S3 liga', finishes: ['normal'] as never, stampType: 'league' as never, stampLabel: 'Liga', inheritsBase: true } });
      const pv = await h.prisma.cardProduct.create({ data: { cardId: c.id, tcgplayerProductId: -991002, kind: 'variant', name: 'S3 (Friend Ball)', finishes: ['holofoil'] as never, pattern: 'friend_ball', patternLabel: 'Friend Ball' } });
      await many(c.id, 'in_stock', 2, { language: 'es', finish: 'normal' });
      await many(c.id, 'listed', 1, { language: 'en', finish: 'normal' });
      await many(c.id, 'listed', 3, { language: 'en', finish: 'holofoil' });
      await many(c.id, 'in_stock', 4, { language: 'en', finish: 'normal', cardProductId: -991001 });
      const first = await recognize(c);
      const pat = first.body.candidates[0].versions.find((v: any) => v.pattern?.code === 'friend_ball');
      expect(pat).toBeDefined();
      await many(c.id, 'in_stock', 5, { language: 'en', finish: pat.finish, cardProductId: pv.tcgplayerProductId });
      const r = await recognize(c);
      const cand = r.body.candidates[0];
      const sc = (language: string, finish: string, f: (v: any) => boolean) => cand.versions.find((v: any) => v.language === language && v.finish === finish && f(v)).stockCount;
      expect(sc('es', 'normal', (v) => v.stampType == null && !v.pattern)).toBe(2);
      expect(sc('en', 'normal', (v) => v.stampType == null && !v.pattern)).toBe(1);
      expect(sc('en', 'holofoil', (v) => v.stampType == null && !v.pattern && v.cardProductId == null)).toBe(3);
      expect(sc('en', 'normal', (v) => v.stampType === 'league')).toBe(4);
      expect(sc('es', 'normal', (v) => v.stampType === 'league')).toBe(0);
      expect(sc(pat.language, pat.finish, (v) => v.pattern?.code === 'friend_ball')).toBe(5);
      expect(cand.stock.total).toBe(15);
      expect(cand.stock.byVersion.reduce((a: number, b: any) => a + b.count, 0)).toBe(cand.stock.total);
      expect(cand.stock.byVersion).toHaveLength(5);
      expect(cand.stock.byVersion).toContainEqual({ language: 'en', stampType: 'league', finish: 'normal', cardProductId: -991001, count: 4 });
      expect(cand.stock.byVersion).toContainEqual({ language: 'es', stampType: null, finish: 'normal', cardProductId: null, count: 2 });
      // el cotizador trae lo mismo
      const q = await recognize(c, admin, 'quote');
      expect(q.body.candidates[0].stock.total).toBe(15);
      expect(q.body.candidates[0].versions.find((v: any) => v.stampType === 'league' && v.language === 'en').stockCount).toBe(4);
    });
  });

  describe('FS-4 · una sola consulta', () => {
    it('3 candidatos ⇒ UNA consulta agrupada de existencias (alta y quote); la respuesta cacheada tampoco la repite por tarjeta', async () => {
      const a = await mkCard('S4a', { name: 'FStock Trio', number: '41' });
      const b = await mkCard('S4b', { name: 'FStock Trio', number: '41' });
      const d = await mkCard('S4c', { name: 'FStock Trio', number: '41' });
      await piece(a.id, 'in_stock');
      await piece(b.id, 'listed');
      const spy = jest.spyOn(stockLib, 'countStockGroups');
      const queries: string[] = [];
      const orig = (h.prisma as any).inventoryItem.groupBy.bind((h.prisma as any).inventoryItem);
      const gb = jest.spyOn((h.prisma as any).inventoryItem, 'groupBy').mockImplementation((...args: unknown[]) => {
        queries.push('groupBy');
        return orig(...args);
      });
      for (const mode of ['alta', 'quote']) {
        spy.mockClear();
        queries.length = 0;
        const r = await recognize({ name: 'FStock Trio', number: '41' }, admin, mode);
        expect(r.body.candidates.length).toBeGreaterThanOrEqual(3);
        expect(new Set(r.body.candidates.map((c: any) => c.cardId))).toEqual(new Set([a.id, b.id, d.id]));
        expect(spy).toHaveBeenCalledTimes(1);
        expect(queries).toHaveLength(1);
        expect(r.body.candidates.find((c: any) => c.cardId === a.id).stock.total).toBe(1);
        expect(r.body.candidates.find((c: any) => c.cardId === d.id).stock.total).toBe(0);
      }
      gb.mockRestore();
    });
  });

  describe('FS-5 · forma por rol', () => {
    it('vault_operator recibe stock completo y versions[].stockCount, y NO marketCents/buySuggestedCents', async () => {
      const c = await mkCard('S5');
      await many(c.id, 'in_stock', 3);
      for (const mode of ['alta', 'quote']) {
        const o = await recognize(c, operator, mode);
        expect(o.status).toBe(200);
        expect(o.body.candidates[0].stock).toMatchObject({ total: 3, cap: 10, byVersion: [{ language: 'en', finish: 'normal', count: 3 }] });
        expect(o.body.candidates[0].versions.length).toBeGreaterThan(0);
        expect(o.body.candidates[0].versions.every((v: any) => Number.isInteger(v.stockCount))).toBe(true);
        expect(JSON.stringify(o.body)).not.toMatch(MONEY);
      }
      const a = await recognize(c, admin, 'alta');
      expect(a.body.candidates[0].prefill).toBeDefined();
      expect(a.body.candidates[0].stock.total).toBe(3);
      const q = await recognize(c, admin, 'quote');
      expect(JSON.stringify(q.body)).not.toMatch(MONEY);
    });
  });

  describe('FS-6 · ajuste photo_max_copies_per_card', () => {
    it('default 10; PATCH solo súper-admin; 0, 1001, 1.5 y texto ⇒ 400; rige en la siguiente llamada', async () => {
      expect((await h.api('GET', '/admin/photo/settings', { token: admin })).body.photo_max_copies_per_card).toBe(10);
      expect((await patch({ photo_max_copies_per_card: 5 }, operator)).status).toBe(403);
      for (const bad of [0, 1001, 1.5, '7', -1]) expect((await patch({ photo_max_copies_per_card: bad })).status).toBe(400);
      expect((await h.api('GET', '/admin/photo/settings', { token: admin })).body.photo_max_copies_per_card).toBe(10);
      const c = await mkCard('S6');
      expect((await recognize(c, operator)).body.candidates[0].stock.cap).toBe(10);
      const ok = await patch({ photo_max_copies_per_card: 3 });
      expect(ok.status).toBe(200);
      expect(ok.body.photo_max_copies_per_card).toBe(3);
      expect((await recognize(c, operator)).body.candidates[0].stock.cap).toBe(3);
      expect((await patch({ photo_max_copies_per_card: 1000 })).status).toBe(200);
      expect((await patch({ photo_max_copies_per_card: 1 })).status).toBe(200);
    });
  });

  describe('FS-7 · el alta y el tope', () => {
    it('total 8 + 3 > 10 sin confirmar ⇒ 409 PHOTO_OVER_CAP y 0 piezas; con confirmOverCap crea y audita overCap', async () => {
      const c = await mkCard('S7');
      await many(c.id, 'in_stock', 8);
      const key = randomUUID();
      const r = await alta(admin, key, [ln(c.id, { qty: 3 })]);
      expect(r.status).toBe(409);
      expect(r.body.error?.code ?? r.body.code).toBe('PHOTO_OVER_CAP');
      expect(JSON.stringify(r.body)).toMatch(/"stockTotal":8/);
      expect(JSON.stringify(r.body)).toMatch(/"requested":3/);
      expect(JSON.stringify(r.body)).toMatch(/"cap":10/);
      expect(await countOf(c.id)).toBe(0);
      expect(await h.prisma.inventoryBatch.findUnique({ where: { id: key } })).toBeNull();
      const ok = await alta(admin, key, [ln(c.id, { qty: 3 })], { confirmOverCap: true });
      expect(ok.status).toBe(200);
      expect(ok.body.overCap).toBeUndefined();
      expect(await countOf(c.id)).toBe(3);
      const audits = await photoAudits(c.id);
      expect(audits).toHaveLength(1);
      expect(audits[0].after).toMatchObject({ overCap: true, stockBefore: 8, requested: 3, cap: 10 });
    });

    it('límite exacto: total 7 + 3 = 10 ⇒ crea sin confirmación y sin overCap en la auditoría', async () => {
      const c = await mkCard('S7b');
      await many(c.id, 'listed', 7);
      const r = await alta(operator, randomUUID(), [ln(c.id, { qty: 3 })]);
      expect(r.status).toBe(200);
      expect(await countOf(c.id)).toBe(3);
      expect(JSON.stringify((await photoAudits(c.id))[0].after)).not.toMatch(/overCap/);
    });

    it('la cantidad es la suma de la tanda por carta (dos líneas de la misma carta) y las de otras fuentes no cuentan', async () => {
      const c = await mkCard('S7c');
      await many(c.id, 'in_stock', 8);
      const two = await alta(admin, randomUUID(), [ln(c.id), ln(c.id, { finish: 'normal', language: 'es' }), ln(c.id)]);
      expect(two.status).toBe(409);
      expect(await countOf(c.id)).toBe(0);
      const fine = await alta(admin, randomUUID(), [ln(c.id), ln(c.id)]);
      expect(fine.status).toBe(200);
    });

    it('el tope vigente es el del ajuste (3) y piezas de clientes no cuentan para pasarlo', async () => {
      const c = await mkCard('S7d');
      await patch({ photo_max_copies_per_card: 3 });
      await many(c.id, 'in_custody', 9, { ownerType: 'customer' });
      await many(c.id, 'in_stock', 2);
      const r = await alta(admin, randomUUID(), [ln(c.id, { qty: 2 })]);
      expect(r.status).toBe(409);
      expect(JSON.stringify(r.body)).toMatch(/"cap":3/);
    });

    it('confirmOverCap no booleano ⇒ 400', async () => {
      const c = await mkCard('S7e');
      expect((await alta(admin, randomUUID(), [ln(c.id)], { confirmOverCap: 'yes' })).status).toBe(400);
    });
  });

  describe('FS-8 · concurrencia', () => {
    it('4 altas simultáneas de la misma carta con 1 lugar libre ⇒ solo 1 entra; las demás 409; total ≤ tope', async () => {
      const c = await mkCard('S8');
      await many(c.id, 'in_stock', 9);
      const rs = await Promise.all([0, 1, 2, 3].map(() => alta(admin, randomUUID(), [ln(c.id)])));
      expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
      expect(rs.filter((r) => r.status === 409)).toHaveLength(3);
      expect(await countOf(c.id)).toBe(1);
      expect(await h.prisma.inventoryItem.count({ where: { cardId: c.id } })).toBe(10);
    });

    it('idempotencia FT-6: reintento de la misma foto ⇒ una pieza (el replay no vuelve a contar ni a pedir confirmación)', async () => {
      const c = await mkCard('S8b');
      await many(c.id, 'in_stock', 9);
      const key = randomUUID();
      const first = await alta(admin, key, [ln(c.id)]);
      expect(first.status).toBe(200);
      const again = await alta(admin, key, [ln(c.id)]);
      expect(again.status).toBe(200);
      expect(again.body.alreadyApplied).toBe(true);
      expect(await countOf(c.id)).toBe(1);
    });
  });

  describe('FS-10 · conteo caído', () => {
    it('recognize ⇒ stock:null y el resto de la respuesta intacta; versions sin stockCount', async () => {
      const c = await mkCard('S10');
      await many(c.id, 'in_stock', 2);
      jest.spyOn(stockLib, 'countStockGroups').mockRejectedValue(new Error('boom'));
      for (const mode of ['alta', 'quote']) {
        const r = await recognize(c, operator, mode);
        expect(r.status).toBe(200);
        expect(r.body.candidates.length).toBeGreaterThan(0);
        expect(r.body.candidates[0].stock).toBeNull();
        expect(r.body.candidates[0].versions.some((v: any) => 'stockCount' in v)).toBe(false);
      }
    });

    it('alta con el conteo caído: sin confirmar ⇒ 409 con stockTotal null y nada creado; con confirmOverCap ⇒ crea y audita stockBefore null', async () => {
      const c = await mkCard('S10b');
      const spy = jest.spyOn(stockLib, 'countStockGroups').mockRejectedValue(new Error('boom'));
      const r = await alta(admin, randomUUID(), [ln(c.id)]);
      expect(r.status).toBe(409);
      expect(JSON.stringify(r.body)).toMatch(/"stockTotal":null/);
      expect(await countOf(c.id)).toBe(0);
      const ok = await alta(admin, randomUUID(), [ln(c.id)], { confirmOverCap: true });
      expect(ok.status).toBe(200);
      expect(await countOf(c.id)).toBe(1);
      expect((await photoAudits(c.id))[0].after).toMatchObject({ overCap: true, stockBefore: null, requested: 1 });
      spy.mockRestore();
    });
  });

  describe('FS-12 · sin migración', () => {
    // Huella congelada de f88b7af6 (commit base del anexo): sha256 de schema.prisma y de la lista
    // «ruta + sha256 del contenido» de cada archivo bajo prisma/migrations. Sirve cuando el checkout
    // es superficial (CI) y no hay historial. Una feature futura que sí migre debe actualizarla.
    const FROZEN_SCHEMA_SHA = 'e38af141d9dad6b5e2837274c6f398dd4b58680d6ec281c503d581eb4c0d5724';
    const FROZEN_MIGRATIONS_SHA = 'c06eac11776fb3802bb532127b2c6458bc6a3924b2f0eadabba24973b7deddb2';
    const root = `${__dirname}/../..`;
    const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
    const walk = (d: string): string[] =>
      readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
    const migrationsDigest = () =>
      sha(
        walk(`${root}/prisma/migrations`)
          .map((f) => `${f.slice(`${root}/`.length)} ${sha(readFileSync(f))}`)
          .sort()
          .join('\n'),
      );

    it('schema.prisma y migrations intactos respecto al commit base del anexo (huella congelada; sin depender del historial git)', () => {
      expect(sha(readFileSync(`${root}/prisma/schema.prisma`))).toBe(FROZEN_SCHEMA_SHA);
      expect(migrationsDigest()).toBe(FROZEN_MIGRATIONS_SHA);
    });

    it('si el commit base existe en el clon, además git diff contra él está vacío', () => {
      try {
        execSync('git cat-file -e f88b7af6^{commit}', { cwd: root, stdio: 'ignore' });
      } catch {
        return; // checkout superficial: ya cubierto por la huella congelada
      }
      const out = execSync('git diff --stat f88b7af6 -- prisma/schema.prisma prisma/migrations', { cwd: root }).toString();
      expect(out.trim()).toBe('');
    });
  });
});
