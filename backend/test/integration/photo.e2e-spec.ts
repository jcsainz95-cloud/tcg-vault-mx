/**
 * photo.e2e-spec.ts — §FOTO (docs/API_CONTRACT_FOTO.md; FT-1..41, FT-A1..A11 del lado servidor). Postgres REAL, HTTP real.
 * El proveedor de Anthropic es SIMULADO a nivel de `fetch` (se usa el `AnthropicVisionProvider` real con un `fetch` guionado): ⛔ nunca se
 * llama a la API real ni se usa una llave real. PSA y el almacén de errores también son dobles.
 */
import { randomUUID } from 'crypto';
import * as http from 'http';
import sharp from 'sharp';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { AnthropicVisionProvider, VISION_PROVIDER } from '../../src/modules/photo/vision.provider';
import { PhotoService } from '../../src/modules/photo/photo.service';
import { PhotoConfigService } from '../../src/modules/photo/photo-config.service';
import { PSA_CLIENT } from '../../src/modules/photo/psa.client';
import { PHOTO_ERROR_STORE } from '../../src/modules/photo/photo-error-store';
import { InventoryService } from '../../src/modules/inventory/inventory.service';
import { SealedPriceIngestService } from '../../src/modules/pricing/sealed-price-ingest.service';
import { recordSealedBarcode } from '../../src/modules/photo/sealed-barcode';
import { DEFAULT_PRICING_CURVE, roundHalfUp } from '../../src/common/pricing-curve';
import { sealedMarketGradeKey } from '../../src/modules/pricing/pricing.types';
import { FxService } from '../../src/modules/pricing/fx.service';

const RUN = Date.now().toString(36);
const PREFIX = `foto-${RUN}`;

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

describe('§FOTO — alta y cotizador por foto (servidor)', () => {
  let h: E2EHarness;
  let admin: string;
  let operator: string;
  let customer: string;
  let opId: string;
  let adminId: string;
  let setId: string;
  let img: Buffer;
  const cardIds: string[] = [];
  const prevCfg = new Map<string, unknown>();
  const CFG = ['pricing_curve', 'buylist_spanish_enabled', 'buylist_spanish_penalty_pct', 'sealed_price_source', 'buylist_league_enabled', 'buylist_cap_per_month_cents'];

  const setCfg = (key: string, v: unknown) => h.prisma.configSetting.upsert({ where: { key }, update: { valueJson: v as never }, create: { key, valueJson: v as never } });
  const patch = (json: Record<string, unknown>, token = admin) => h.api('PATCH', '/admin/photo/settings', { token, json });

  function postPhoto(token: string | null, fields: Record<string, string>, image: Buffer | null = img): Promise<{ status: number; body: any; headers: http.IncomingHttpHeaders }> {
    const { body, type } = multipart(fields, image ?? undefined);
    return new Promise((resolve, reject) => {
      const url = new URL(`${(h as unknown as { baseUrl: string }).baseUrl}/admin/photo/recognize`);
      const headers: Record<string, string> = { 'content-type': type, 'content-length': String(body.length), accept: 'application/json' };
      if (token) headers.authorization = `Bearer ${token}`;
      const req = http.request({ hostname: url.hostname, port: url.port, path: url.pathname, method: 'POST', headers }, (res) => {
        let txt = '';
        res.on('data', (c) => (txt += c));
        res.on('end', () => {
          let b: any;
          try {
            b = JSON.parse(txt);
          } catch {
            b = undefined;
          }
          resolve({ status: res.statusCode ?? 0, body: b, headers: res.headers });
        });
      });
      req.on('error', reject);
      req.write(body);
      req.end();
    });
  }
  const shot = (token: string | null, o: { mode?: string; id?: string; extra?: Record<string, string>; image?: Buffer } = {}) =>
    postPhoto(token, { clientShotId: o.id ?? randomUUID(), mode: o.mode ?? 'alta', ...(o.extra ?? {}) }, o.image ?? img);

  async function mkCard(tag: string, number: string, o: { finishes?: string[]; market?: number | null; finishMarkets?: Record<string, number> } = {}) {
    const finishes = o.finishes ?? ['normal'];
    const c = await h.prisma.card.create({
      data: { externalId: `${PREFIX}-${tag}`, setId, name: `Foto ${tag}`, number, availableFinishes: finishes as never, rarity: 'Rare Holo' },
    });
    cardIds.push(c.id);
    const markets = o.finishMarkets ?? (o.market === null ? {} : { [finishes[0]]: o.market ?? 100000 });
    for (const [finish, mxn] of Object.entries(markets)) {
      await h.prisma.priceReference.create({
        data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: finish as never, source: 'tcgdex', priceUsdCents: null, priceMxnCents: mxn, capturedDate: new Date(), refKind: 'market' } as never,
      });
    }
    return c;
  }

  const counter = async (like: string) => (await h.prisma.photoCounter.findMany({ where: { key: { startsWith: like } } })).reduce((s, r) => s + r.n, 0);
  const clearCounters = () => h.prisma.photoCounter.deleteMany({});
  const lines = (o: Record<string, unknown>) => ({ productType: 'raw', source: 'photo', rawCondition: 'NM', finish: 'normal', ...o });
  const confirm = (token: string, key: string, items: Record<string, unknown>[]) => h.api('POST', '/admin/inventory/items/batch', { token, json: { batchKey: key, items } });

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
    customer = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    opId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.operator.email } })).id;
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
    for (const k of CFG) prevCfg.set(k, (await h.prisma.configSetting.findUnique({ where: { key: k } }))?.valueJson);
    await setCfg('pricing_curve', { ...DEFAULT_PRICING_CURVE, buy: { binCents: 100, points: [{ marketCents: 2500, pctBp: 7000 }, { marketCents: 500000, pctBp: 7000 }] } });
    await setCfg('buylist_spanish_enabled', true);
    await setCfg('buylist_spanish_penalty_pct', 15);
    await setCfg('buylist_cap_per_month_cents', 1_000_000_000);
    const set = await h.prisma.cardSet.create({ data: { externalId: PREFIX, name: 'Foto Set', printedTotal: 165, ptcgoCode: 'FTS' } });
    setId = set.id;
    img = await jpeg();
    await h.prisma.photoRecognition.deleteMany({});
    await clearCounters();
  });

  afterAll(async () => {
    if (h) {
      const items = await h.prisma.inventoryItem.findMany({ where: { OR: [{ cardId: { in: cardIds } }, { source: 'photo' }] }, select: { id: true, cardId: true } });
      const ids = items.map((i) => i.id);
      await h.prisma.inventoryMovement.deleteMany({ where: { itemId: { in: ids } } });
      await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: ids } } }).catch(() => undefined);
      await h.prisma.inventoryItem.deleteMany({ where: { id: { in: ids } } });
      await h.prisma.inventoryBatch.deleteMany({ where: { actorUserId: { in: [opId, adminId] }, kind: 'create', createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
      await h.prisma.sealedBarcode.deleteMany({});
      await h.prisma.sealedProduct.deleteMany({ where: { setId } });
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
    psa.lookup.mockReset();
    store.enabled = true;
    store.keep.mockClear();
    await h.prisma.photoCounter.deleteMany({ where: { key: { startsWith: 'rate:' } } });
  });

  // ------------------------------------------------------------------------------------------------- FT-A1 roles
  describe('FT-A1 · matriz de roles', () => {
    it('anónimo ⇒ 401 y cliente ⇒ 403 en las 4 rutas', async () => {
      for (const tok of [null, customer]) {
        const want = tok ? 403 : 401;
        expect((await shot(tok)).status).toBe(want);
        expect((await h.api('POST', '/admin/photo/quote', { token: tok ?? undefined, json: {} })).status).toBe(want);
        expect((await h.api('GET', '/admin/photo/usage', { token: tok ?? undefined })).status).toBe(want);
        expect((await h.api('PATCH', '/admin/photo/settings', { token: tok ?? undefined, json: { photo_daily_cap_user: 5 } })).status).toBe(want);
      }
      expect(calls).toHaveLength(0);
    });
    it('el operador usa recognize/quote pero `usage` y `settings` ⇒ 403', async () => {
      expect((await h.api('GET', '/admin/photo/usage', { token: operator })).status).toBe(403);
      expect((await h.api('GET', '/admin/photo/settings', { token: operator })).status).toBe(403);
      expect((await patch({ photo_daily_cap_user: 5 }, operator)).status).toBe(403);
      expect((await h.api('GET', '/admin/photo/usage', { token: admin })).status).toBe(200);
    });
  });

  // ------------------------------------------------------------------------------------- reconocimiento + privacidad
  describe('reconocimiento (FT-14/15/16/21/26) y privacidad (FT-A7)', () => {
    it('matched: un candidato fuerte, un acabado ⇒ prefill SOLO para súper-admin en modo alta (FT-A1)', async () => {
      const a = await mkCard('A', '25', { market: 100000 });
      const r = await shot(admin);
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ status: 'matched', kind: 'single', source: 'ai' });
      expect(r.body.candidates).toHaveLength(1);
      expect(r.body.candidates[0]).toMatchObject({ rank: 1, cardId: a.id, language: 'en', finish: 'normal', number: '25', setCode: 'FTS' });
      expect(r.body.candidates[0].prefill).toEqual({ marketCents: 100000, buySuggestedCents: 70000 });
      const o = await shot(operator);
      expect(o.body.status).toBe('matched');
      expect(Object.keys(o.body.candidates[0])).not.toContain('prefill');
      // FT-22/FT-A1: el operador SÍ recibe versions[] (idioma/liga/acabado) pero SIN dinero (claves ausentes, no null).
      expect(JSON.stringify(o.body)).not.toMatch(/marketCents|buySuggested|costCents/);
      expect(Array.isArray(o.body.candidates[0].versions)).toBe(true);
      expect(o.body.candidates[0].versions.length).toBeGreaterThan(0);
      for (const v of o.body.candidates[0].versions) expect(Object.keys(v).sort()).toEqual(['finish', 'language', 'stampType', 'stockCount']);
      const q = await shot(admin, { mode: 'quote' });
      expect(Object.keys(q.body.candidates[0])).not.toContain('prefill');
      expect(Object.keys(q.body.candidates[0])).toContain('versions'); // §FOTO-STOCK: el cotizador trae versions[] (stockCount, sin dinero)
      expect(r.body.candidates[0].versions).toBeDefined();
    });

    it('FT-22: versions[] = idioma × liga × acabado con mercado y 70 %; sin mercado ⇒ null; solo súper-admin en alta; no se cachea', async () => {
      const c = await mkCard('V', '27', { finishes: ['normal', 'reverse_holo'], finishMarkets: { normal: 100000 } });
      await h.prisma.cardProduct.create({
        data: { cardId: c.id, tcgplayerProductId: -990001, kind: 'stamped', name: 'Foto V liga', finishes: ['normal'] as never, stampType: 'league' as never, stampLabel: 'Liga', inheritsBase: true },
      });
      nextRead = read({ name: 'Foto V', number: '27', finish: 'normal' });
      const r = await shot(admin);
      const v: any[] = r.body.candidates[0].versions;
      const find = (language: string, finish: string, stamp: string | null) => v.find((x) => x.language === language && x.finish === finish && x.stampType === stamp);
      expect(v).toHaveLength(2 * (2 + 1));
      expect(find('en', 'normal', null)).toMatchObject({ marketCents: 100000, buySuggestedCents: 70000 });
      expect(find('en', 'reverse_holo', null)).toMatchObject({ marketCents: null, buySuggestedCents: null });
      const es = find('es', 'normal', null);
      expect(es).toBeDefined();
      expect(es.marketCents === null || Number.isInteger(es.marketCents)).toBe(true);
      const lg = find('en', 'normal', 'league');
      expect(lg).toMatchObject({ cardProductId: -990001 });
      expect(find('es', 'normal', 'league')).toBeDefined();
      // La caché no guarda dinero: el operador sobre la misma foto lógica nunca ve versions.
      const o = await shot(operator);
      const ov: any[] = o.body.candidates[0].versions;
      expect(ov).toHaveLength(6);
      expect(JSON.stringify(ov)).not.toMatch(/marketCents|buySuggested/);
      expect(ov.find((x) => x.stampType === 'league')).toMatchObject({ cardProductId: -990001, language: 'en', finish: 'normal' });
    });

    it('FT-16: carta con varios acabados ⇒ choose entre ellos (el acabado propuesto por la IA primero), nunca matched', async () => {
      await mkCard('B', '26', { finishes: ['normal', 'reverse_holo'], finishMarkets: { normal: 5001, reverse_holo: 3001 } });
      nextRead = read({ name: 'Foto B', number: '26', finish: 'reverse' });
      const r = await shot(admin);
      expect(r.body.status).toBe('choose');
      expect(r.body.candidates.map((c: any) => c.finish)).toEqual(['reverse_holo', 'normal']);
      expect(r.body.candidates.map((c: any) => c.prefill.marketCents)).toEqual([3001, 5001]);
    });

    it('FT-15: número que no está en el catálogo ⇒ not_found; japonés ⇒ not_found (no se adivina versión)', async () => {
      nextRead = read({ number: '999' });
      expect((await shot(admin)).body).toMatchObject({ status: 'not_found', candidates: [] });
      nextRead = read({ language: 'ja' });
      expect((await shot(admin)).body.status).toBe('not_found');
    });

    it('FT-17(b)/FT-21: ilegible o confianza < 40 ⇒ retake con motivo; nunca una pieza', async () => {
      nextRead = read({ legible: false, problem: 'glare' });
      expect((await shot(admin)).body).toMatchObject({ status: 'retake', retakeReason: 'glare', candidates: [] });
      nextRead = read({ confidence: 39 });
      expect((await shot(admin)).body).toMatchObject({ status: 'retake', retakeReason: 'blur' });
    });

    it('FT-14: JSON inválido ⇒ 1 reintento; el segundo fallo ⇒ retake (no 500); inválido y luego válido ⇒ ok con los tokens de las 2 llamadas', async () => {
      script = () => ({ text: 'esto no es json' });
      const id1 = randomUUID();
      const bad = await shot(admin, { id: id1 });
      expect(bad.status).toBe(200);
      expect(bad.body.status).toBe('retake');
      expect(calls).toHaveLength(2);
      resetFetch();
      const id2 = randomUUID();
      script = (n) => (n === 1 ? { text: '{"no":"schema"}' } : {});
      const ok = await shot(admin, { id: id2 });
      expect(ok.body.status).toBe('matched');
      expect(calls).toHaveLength(2);
      const row = await h.prisma.photoRecognition.findUniqueOrThrow({ where: { userId_clientShotId: { userId: adminId, clientShotId: id2 } } });
      expect(row.inputTokens).toBe(2000);
      expect(row.outputTokens).toBe(200);
    });

    it('FT-A7: a Anthropic sale SOLO la imagen reducida (sin EXIF, ≤ 1280 px) y el prompt fijo; nada del usuario', async () => {
      const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#335577' } }).withExif({ IFD0: { Copyright: 'dueno-secreto-gps' } }).jpeg().toBuffer();
      expect(big.includes(Buffer.from('dueno-secreto-gps'))).toBe(true);
      const id = randomUUID();
      const r = await shot(operator, { id, image: big, extra: { kindHint: 'single' } });
      expect(r.status).toBe(200);
      expect(calls).toHaveLength(1);
      const sent = calls[0].init.body;
      const body = JSON.parse(sent);
      const bytes = Buffer.from(body.messages[0].content[0].source.data, 'base64');
      expect(bytes.includes(Buffer.from('dueno-secreto-gps'))).toBe(false);
      expect(bytes.includes(Buffer.from('Exif'))).toBe(false);
      const meta = await sharp(bytes).metadata();
      expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(1280);
      expect(meta.exif).toBeUndefined();
      for (const secret of [opId, adminId, id, E2E_USERS.operator.email, 'operator', 'sk-ant-fake-for-tests']) expect(sent).not.toContain(secret);
      expect(calls[0].init.headers['x-api-key']).toBe('sk-ant-fake-for-tests');
      expect(body.tools).toBeUndefined();
    });

    it('imagen > 1.5 MB, no JPEG o clientShotId mal ⇒ 400 VALIDATION_ERROR sin llamar a la IA', async () => {
      const huge = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(1_600_000, 1)]);
      const big = await shot(admin, { image: huge });
      expect(big.status).toBe(400);
      expect(big.body.error.message).toBe('image too large (max 1.5 MB)');
      expect(big.body.error.details.fields[0].message).toBe('image too large (max 1.5 MB)');
      expect((await shot(admin, { image: Buffer.from('GIF89a-no-es-jpeg') })).status).toBe(400);
      expect((await postPhoto(admin, { clientShotId: 'no-uuid', mode: 'alta' })).status).toBe(400);
      expect((await postPhoto(admin, { clientShotId: randomUUID(), mode: 'raro' })).status).toBe(400);
      expect((await postPhoto(admin, { clientShotId: randomUUID(), mode: 'alta' }, null)).status).toBe(400);
      const r = await shot(admin, { image: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('basura')]) });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('VALIDATION_ERROR');
      expect(calls).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------------- idempotencia, topes y proveedor caído
  describe('FT-35/36 caché · FT-28/38 topes · FT-40 proveedor caído', () => {
    it('mismo clientShotId dos veces ⇒ UNA llamada a la IA, un solo cobro de tope, y el dinero se calcula por rol (no se cachea)', async () => {
      await clearCounters();
      const id = randomUUID();
      const a = await shot(admin, { id });
      const b = await shot(operator, { id }); // otro usuario ⇒ otra fila (UNIQUE por usuario)
      const c = await shot(admin, { id });
      expect(calls).toHaveLength(2);
      expect(c.body).toEqual(a.body);
      expect(a.body.candidates[0].prefill).toBeDefined();
      expect(b.body.candidates[0].prefill).toBeUndefined();
      expect(await counter(`user:${adminId}:`)).toBe(1);
      expect(await h.prisma.photoRecognition.count({ where: { userId: adminId, clientShotId: id } })).toBe(1);
    });

    it('FT-36: 5 reconocimientos simultáneos con el MISMO clientShotId ⇒ UNA llamada a la IA y la misma respuesta', async () => {
      await clearCounters();
      const id = randomUUID();
      const rs = await Promise.all(Array.from({ length: 5 }, () => shot(admin, { id })));
      expect(rs.map((r) => r.status)).toEqual(Array(5).fill(200));
      expect(calls).toHaveLength(1);
      for (const r of rs) expect(r.body).toEqual(rs[0].body);
      expect(await counter(`user:${adminId}:`)).toBe(1);
    });

    it('FT-38: 20 solicitudes en paralelo con tope de usuario 10 ⇒ exactamente 10 pasan (y 10 reciben 429 PHOTO_DAILY_CAP con resetAt)', async () => {
      await clearCounters();
      expect((await patch({ photo_daily_cap_user: 10 })).status).toBe(200);
      const rs = await Promise.all(Array.from({ length: 20 }, () => shot(admin)));
      const ok = rs.filter((r) => r.status === 200);
      const capped = rs.filter((r) => r.status === 429);
      expect([ok.length, capped.length]).toEqual([10, 10]);
      expect(capped[0].body.error.code).toBe('PHOTO_DAILY_CAP');
      expect(capped[0].body.error.details.scope).toBe('user');
      expect(new Date(capped[0].body.error.details.resetAt).getTime()).toBeGreaterThan(Date.now());
      expect(await counter(`user:${adminId}:`)).toBe(10);
      expect(calls).toHaveLength(10);
      expect(await h.prisma.photoRecognition.count({ where: { userId: adminId, status: 'processing' } })).toBe(0);
      await patch({ photo_daily_cap_user: 300 });
    });

    it('FT-28: el tope GLOBAL es compartido: 12 solicitudes de dos usuarios con tope 5 ⇒ exactamente 5', async () => {
      await clearCounters();
      await h.prisma.photoRecognition.deleteMany({});
      expect((await patch({ photo_daily_cap_global: 5 })).status).toBe(200);
      const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => shot(i % 2 ? operator : admin)));
      expect(rs.filter((r) => r.status === 200)).toHaveLength(5);
      const g = rs.find((r) => r.status === 429);
      expect(g?.body.error.details.scope).toBe('global');
      expect(await counter('global:')).toBe(5);
      // El tope de usuario devuelto: nadie queda con un lugar gastado por una solicitud rechazada.
      expect((await counter(`user:${adminId}:`)) + (await counter(`user:${opId}:`))).toBe(5);
      await patch({ photo_daily_cap_global: 1000 });
    });

    it('FT-28: 30/min por usuario ⇒ la 31 recibe 429 PHOTO_RATE con Retry-After', async () => {
      // El servidor cuenta por `floor(Date.now()/60000)` (photo.service.ts, mismo proceso que este test). Una rafaga
      // que cruza el minuto (las 30 en el minuto A y la 31 en el B) recibe un 200 legitimo en la 31. Por eso la
      // asercion 429 es SIEMPRE estricta, y solo se da por valida una rafaga que cayo entera en un unico minuto
      // (minuto antes de la 1a == minuto despues de la 31a); si cruzo, se descarta y se repite en un minuto fresco.
      const minuteOf = () => Math.floor(Date.now() / 60_000);
      let rs: Awaited<ReturnType<typeof shot>>[] = [];
      let sameMinute = false;
      for (let attempt = 0; attempt < 3 && !sameMinute; attempt++) {
        const left = 60_000 - (Date.now() % 60_000);
        if (left < 20_000) await new Promise((r) => setTimeout(r, left + 50)); // poco margen: empezar en minuto fresco
        await clearCounters();
        rs = [];
        const m0 = minuteOf();
        for (let i = 0; i < 31; i++) rs.push(await shot(operator));
        sameMinute = minuteOf() === m0;
      }
      expect(sameMinute).toBe(true);
      expect(rs.slice(0, 30).every((r) => r.status === 200)).toBe(true);
      const last = rs[30];
      expect(last.status).toBe(429);
      expect(last.body.error.code).toBe('PHOTO_RATE');
      expect(Number(last.headers['retry-after'])).toBeGreaterThan(0);
    }, 180_000);

    it('FT-40: proveedor caído (5xx ×3) ⇒ 503 RECOGNIZER_UNAVAILABLE, el lugar del tope y el reclamo se devuelven, y el reintento con el MISMO id funciona', async () => {
      await clearCounters();
      const id = randomUUID();
      script = () => ({ status: 503 });
      const r = await shot(admin, { id });
      expect(r.status).toBe(503);
      expect(r.body.error.code).toBe('RECOGNIZER_UNAVAILABLE');
      expect(calls).toHaveLength(3);
      expect(await counter(`user:${adminId}:`)).toBe(0);
      expect(await counter('global:')).toBe(0);
      expect(await h.prisma.photoRecognition.count({ where: { clientShotId: id } })).toBe(0);
      resetFetch();
      const again = await shot(admin, { id });
      expect(again.status).toBe(200);
      expect(again.body.status).toBe('matched');
    });

    it('FT-13: sin llave el camino de IA se apaga: 200 not_found, `source` nunca `ai`, y usage marca aiEnabled:false', async () => {
      const prov = h.app.get(VISION_PROVIDER) as { apiKey?: string };
      const saved = prov.apiKey;
      prov.apiKey = undefined;
      try {
        const r = await shot(admin);
        expect(r.status).toBe(200);
        expect(r.body).toMatchObject({ status: 'not_found' });
        expect(r.body.source).not.toBe('ai');
        expect(calls).toHaveLength(0);
        expect((await h.api('GET', '/admin/photo/usage', { token: admin })).body.aiEnabled).toBe(false);
      } finally {
        prov.apiKey = saved;
      }
    });

    it('FT-27: tras el SEGUNDO retake seguido se guarda la imagen reducida; el primero no; apagable', async () => {
      nextRead = read({ legible: false });
      await shot(operator);
      expect(store.keep).not.toHaveBeenCalled();
      await shot(operator);
      expect(store.keep).toHaveBeenCalledTimes(1);
      const kept = store.keep.mock.calls[0][0] as Buffer;
      expect(kept.includes(Buffer.from('Exif'))).toBe(false);
    });
  });

  // ------------------------------------------------------------------------------------------------- PSA y sellado
  describe('slabs (FT-18/39) y sellado (FT-19/20)', () => {
    it('PSA con llave: la API de PSA es la verdad (source psa_cert, sin llamar a la IA); sin cuota o sin llave cae a la IA SIN error', async () => {
      await mkCard('PSA', '77', { market: 80000 });
      await h.prisma.priceReference.create({
        data: { cardId: cardIds[cardIds.length - 1], productType: 'graded', gradeKey: 'graded:PSA:10', finish: 'normal', source: 'tcgdex', priceUsdCents: null, priceMxnCents: 900000, capturedDate: new Date(), refKind: 'market' } as never,
      });
      psa.enabled = true;
      psa.lookup.mockResolvedValue({ cert: '12345678', subject: 'Foto PSA', brand: 'POKEMON Foto Set', year: '2024', cardNumber: '77', variety: null, grade: '10' });
      const r = await shot(admin, { extra: { kindHint: 'slab', certNumber: '12345678' } });
      expect(r.body).toMatchObject({ status: 'matched', kind: 'slab', source: 'psa_cert' });
      expect(r.body.candidates[0]).toMatchObject({ kind: 'slab', cert: '12345678', gradingCompany: 'PSA', gradeValue: '10', finish: 'normal' });
      expect(r.body.candidates[0].prefill).toEqual({ marketCents: 900000, buySuggestedCents: 630000 });
      expect(calls).toHaveLength(0);
      // Cuota agotada ⇒ IA.
      await patch({ photo_psa_daily_cap: 1 });
      nextRead = read({ kind: 'slab', name: 'Foto PSA', number: '77', gradeCompany: 'PSA', grade: '10', certNumber: '999999999' });
      const r2 = await shot(admin, { extra: { kindHint: 'slab', certNumber: '87654321' } });
      expect(r2.status).toBe(200);
      expect(r2.body.source).toBe('ai');
      expect(calls).toHaveLength(1);
      await patch({ photo_psa_daily_cap: 100 });
    });

    it('FT-22b: slab con certNumber tecleado por el operador ⇒ candidato lo usa; mal formato se ignora', async () => {
      await mkCard('PSB', '78', { market: 80000 });
      nextRead = read({ kind: 'slab', name: 'Foto PSB', number: '78', gradeCompany: 'PSA', grade: '10', certNumber: null });
      const r = await shot(admin, { extra: { kindHint: 'slab', certNumber: '55512345' } });
      expect(r.status).toBe(200);
      expect(r.body.candidates[0]).toMatchObject({ kind: 'slab', cert: '55512345' });
    });

    it('FT-22b: slab SIN certNumber se crea y NO se publica (ok, published:false); raw/otros siguen exigiendo lo suyo', async () => {
      const c = await mkCard('PSC', '79', { market: 80000 });
      await h.prisma.priceReference.create({
        data: { cardId: c.id, productType: 'graded', gradeKey: 'graded:PSA:10', finish: 'normal', source: 'tcgdex', priceUsdCents: null, priceMxnCents: 900000, capturedDate: new Date(), refKind: 'market' } as never,
      });
      const slab = { productType: 'graded', source: 'photo', cardId: c.id, gradingCompany: 'PSA', gradeValue: '10', finish: 'normal', qty: 1 };
      const r = await confirm(admin, randomUUID(), [slab]);
      expect(r.body.results[0]).toMatchObject({ ok: true, published: false });
      const it = await h.prisma.inventoryItem.findFirst({ where: { cardId: c.id } });
      expect(it?.status).not.toBe('listed');
      // Sin source:'photo' el alta sigue exigiendo certNumber.
      const plain = await confirm(admin, randomUUID(), [{ ...slab, source: undefined, acquisitionType: 'compra', acquisitionCostCents: 1 }]);
      expect(plain.body.results[0]).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
    });

    it('FT-22b: certNumber de foto ^\\d{6,12}$ o vacío; inválido ⇒ 400 por campo y NADA creado; 8 dígitos ⇒ publicada', async () => {
      const c = await mkCard('PSD', '80', { market: 80000 });
      await h.prisma.priceReference.create({
        data: { cardId: c.id, productType: 'graded', gradeKey: 'graded:PSA:10', finish: 'normal', source: 'tcgdex', priceUsdCents: null, priceMxnCents: 900000, capturedDate: new Date(), refKind: 'market' } as never,
      });
      const slab = { productType: 'graded', source: 'photo', cardId: c.id, gradingCompany: 'PSA', gradeValue: '10', finish: 'normal', qty: 1 };
      for (const bad of ['12AB', '123', '12-34-5678', '1234567890123']) {
        const key = randomUUID();
        const r = await confirm(admin, key, [{ ...slab, certNumber: bad }]);
        expect(r.status).toBe(400);
        expect(r.body.error.code).toBe('VALIDATION_ERROR');
        expect(r.body.error.details.fields[0]).toMatchObject({ field: 'certNumber' });
        expect(typeof r.body.error.details.fields[0].message).toBe('string');
        expect(await h.prisma.inventoryBatch.findUnique({ where: { id: key } })).toBeNull();
      }
      expect(await h.prisma.inventoryItem.count({ where: { cardId: c.id } })).toBe(0);
      const empty = await confirm(admin, randomUUID(), [{ ...slab, certNumber: '' }]);
      expect(empty.body.results[0]).toMatchObject({ ok: true, published: false });
      const ok = await confirm(admin, randomUUID(), [{ ...slab, certNumber: '12345678' }]);
      expect(ok.body.results[0]).toMatchObject({ ok: true, published: true });
    });

    it('FT-39: 20 consultas PSA en paralelo con cuota 5 ⇒ exactamente 5 llegan a PSA', async () => {
      await clearCounters();
      await patch({ photo_psa_daily_cap: 5 });
      psa.enabled = true;
      psa.lookup.mockResolvedValue(null);
      nextRead = read({ kind: 'slab', gradeCompany: 'PSA', grade: '9' });
      const rs = await Promise.all(Array.from({ length: 20 }, () => shot(admin, { extra: { kindHint: 'slab', certNumber: '12345678' } })));
      expect(rs.every((r) => r.status === 200)).toBe(true);
      expect(psa.lookup).toHaveBeenCalledTimes(5);
      await patch({ photo_psa_daily_cap: 100 });
    });

    it('barcode conocido ⇒ source barcode, sin IA; UPC en cuarentena NO se usa; autoaprendizaje al confirmar una lectura por IA', async () => {
      const anchor = await mkCard('SEA', '1', { market: 1000 });
      await h.prisma.card.update({ where: { id: anchor.id }, data: { numberSort: 1 } }); // ancla del set (menor numberSort)
      const sp = await h.prisma.sealedProduct.create({
        data: { setId, tcgplayerProductId: 910000 + (Date.now() % 9000), tcgplayerGroupId: 990001, name: 'Foto Set Elite Trainer Box', subtype: 'etb' as never, imageUrl: null, marketUsdCents: 5000 },
      });
      const sp2 = await h.prisma.sealedProduct.create({
        data: { setId, tcgplayerProductId: 920000 + (Date.now() % 9000), tcgplayerGroupId: 990001, name: 'Foto Set Booster Bundle', subtype: 'box' as never, imageUrl: null, marketUsdCents: 2000 },
      });
      await h.prisma.sealedBarcode.deleteMany({});
      expect(await recordSealedBarcode(h.prisma, { upc: '820650850011', sealedProductId: sp.id, source: 'tcgcsv' })).toBe('created');
      const r = await shot(operator, { extra: { barcode: '820650850011' } });
      expect(r.body).toMatchObject({ status: 'matched', kind: 'sealed', source: 'barcode' });
      expect(r.body.candidates[0].sealedProductId).toBe(sp.id);
      expect(calls).toHaveLength(0);
      // FT-20 (3): el mismo UPC apuntando a OTRO producto ⇒ cuarentena; el uso sigue siendo el del primero.
      expect(await recordSealedBarcode(h.prisma, { upc: '820650850011', sealedProductId: sp2.id, source: 'learned' })).toBe('quarantined');
      expect(await recordSealedBarcode(h.prisma, { upc: '820650850011', sealedProductId: sp2.id, source: 'learned' })).toBe('quarantined');
      expect(await h.prisma.sealedBarcode.count({ where: { upc: '820650850011', quarantined: true } })).toBe(1);
      const r2 = await shot(operator, { extra: { barcode: '820650850011' } });
      expect(r2.body.candidates[0].sealedProductId).toBe(sp.id);
      // FT-20 (2): barcode desconocido + lectura por IA + confirmación ⇒ se aprende.
      nextRead = read({ kind: 'sealed', name: 'Foto Set Booster Bundle', number: null, printedTotal: null, setHint: 'Foto Set' });
      const id = randomUUID();
      const r3 = await shot(admin, { id, extra: { barcode: '820650850028', kindHint: 'sealed' } });
      expect(r3.body).toMatchObject({ kind: 'sealed', source: 'ai' });
      expect(r3.body.candidates[0].sealedProductId).toBe(sp2.id);
      expect(await h.prisma.sealedBarcode.count({ where: { upc: '820650850028' } })).toBe(0);
      await setCfg('sealed_price_source', 'tcgcsv');
      await h.prisma.priceReference.create({
        data: { cardId: anchor.id, productType: 'sealed', gradeKey: sealedMarketGradeKey(sp2.tcgplayerProductId), finish: 'normal', source: 'tcgcsv', priceUsdCents: 2000, priceMxnCents: 40000, capturedDate: new Date(), refKind: 'market' } as never,
      });
      const c = await confirm(admin, id, [{ productType: 'sealed', source: 'photo', sealedProductId: sp2.id, qty: 1 }]);
      expect([c.status, c.body.error]).toEqual([200, undefined]);
      expect(c.body.results[0].ok).toBe(true);
      const learned = await h.prisma.sealedBarcode.findMany({ where: { upc: '820650850028' } });
      expect(learned.map((l) => [l.sealedProductId, l.source, l.quarantined])).toEqual([[sp2.id, 'learned', false]]);
      // El costo del sellado también es 70 % del mercado de ESE producto.
      const item = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: c.body.results[0].inventoryItemIds[0] } });
      expect(item.acquisitionCostCents).toBe(roundHalfUp(0.7 * (await h.app.get(InventoryService).photoMarketCentsOfLine({ productType: 'sealed', sealedProductId: sp2.id, acquisitionType: 'compra' } as never))!));
      // Job diario de TCGCSV (FT-20 (1)): guarda el UPC de los productos del grupo; uno ya apuntado a otro queda en cuarentena.
      const ingest = h.app.get(SealedPriceIngestService) as unknown as { recordGroupUpcs(g: number, c: unknown[]): Promise<void>; provider: unknown };
      const real = ingest.provider;
      ingest.provider = { listSealedProducts: async () => [{ productId: sp.tcgplayerProductId, name: 'x', upc: '820650850099' }, { productId: sp2.tcgplayerProductId, name: 'y', upc: '820650850011' }] };
      await ingest.recordGroupUpcs(990001, [{ id: sp.id, tcgplayerProductId: sp.tcgplayerProductId }, { id: sp2.id, tcgplayerProductId: sp2.tcgplayerProductId }]);
      ingest.provider = real;
      expect((await h.prisma.sealedBarcode.findMany({ where: { upc: '820650850099' } })).map((b) => [b.source, b.quarantined])).toEqual([['tcgcsv', false]]);
      expect(await h.prisma.sealedBarcode.count({ where: { upc: '820650850011', sealedProductId: sp2.id, quarantined: true } })).toBe(1);
      // FO-S1 (ataque): el UPC se asocia SOLO con el candidato que el servidor identificó; una línea que manda OTRO producto no envenena el mapeo.
      nextRead = read({ kind: 'sealed', name: 'Foto Set Booster Bundle', number: null, printedTotal: null, setHint: 'Foto Set' });
      const id2 = randomUUID();
      const r4 = await shot(admin, { id: id2, extra: { barcode: '820650850035', kindHint: 'sealed' } });
      expect(r4.body.candidates[0].sealedProductId).toBe(sp2.id);
      await h.prisma.priceReference.create({
        data: { cardId: anchor.id, productType: 'sealed', gradeKey: sealedMarketGradeKey(sp.tcgplayerProductId), finish: 'normal', source: 'tcgcsv', priceUsdCents: 5000, priceMxnCents: 100000, capturedDate: new Date(), refKind: 'market' } as never,
      });
      const c2 = await confirm(admin, id2, [{ productType: 'sealed', source: 'photo', sealedProductId: sp.id, qty: 1 }]);
      expect([c2.status, c2.body.results?.[0]?.ok]).toEqual([200, true]);
      expect(await h.prisma.sealedBarcode.count({ where: { upc: '820650850035' } })).toBe(0);
      // FO-S1: un UPC oficial de TCGCSV gana a uno aprendido por personal (el aprendido pasa a cuarentena, nunca al revés).
      await recordSealedBarcode(h.prisma, { upc: '820650850042', sealedProductId: sp2.id, source: 'learned' });
      expect(await recordSealedBarcode(h.prisma, { upc: '820650850042', sealedProductId: sp.id, source: 'tcgcsv' })).toBe('created');
      expect((await h.prisma.sealedBarcode.findMany({ where: { upc: '820650850042' }, orderBy: { source: 'asc' } })).map((b) => [b.sealedProductId, b.source, b.quarantined]))
        .toEqual([[sp2.id, 'learned', true], [sp.id, 'tcgcsv', false]]);
      expect(await recordSealedBarcode(h.prisma, { upc: '820650850042', sealedProductId: sp2.id, source: 'learned' })).toBe('quarantined');
      expect((await h.prisma.sealedBarcode.findFirstOrThrow({ where: { upc: '820650850042', quarantined: false } })).sealedProductId).toBe(sp.id);
      // FT-29: las llamadas que no tocan la IA (barcode, PSA) cuestan 0 y también quedan registradas con su `source`.
      const free = await h.prisma.photoRecognition.findMany({ where: { source: { in: ['barcode', 'psa_cert'] } } });
      expect(free.length).toBeGreaterThanOrEqual(2);
      expect(free.every((r) => r.costCentsMxn === 0 && r.costMicroUsd === 0 && r.inputTokens === 0 && r.outputTokens === 0 && r.model === null)).toBe(true);
      await setCfg('sealed_price_source', prevCfg.get('sealed_price_source') ?? 'off');
    });
  });

  // ------------------------------------------------------------------------------------------------------ cotizador
  describe('cotizador (FT-9/10/11/24; FT-A3, FT-A11)', () => {
    const quote = (token: string, o: Record<string, unknown>) => h.api('POST', '/admin/photo/quote', { token, json: { finish: 'normal', language: 'en', condition: 'NM', kind: 'single', ...o } });

    it('FT-24: cardId obligatorio solo si kind=single; slab/sellado sin cardId no dan 400', async () => {
      expect((await quote(admin, { kind: 'single' })).status).toBe(400);
      expect((await quote(admin, { kind: 'slab', gradingCompany: 'PSA', gradeValue: '10' })).status).toBe(200);
      expect((await quote(admin, { kind: 'sealed' })).status).toBe(200);
    });

    it('FT-10: mercado 100 000, español −15 000, ajustado 85 000, curva 70 % ⇒ oferta 59 500; el trace es solo del súper-admin; el operador no lo recibe (ausente, no null)', async () => {
      const c = await mkCard('Q1', '31', { market: 100000 });
      const a = await quote(admin, { cardId: c.id, language: 'es' });
      expect(a.status).toBe(200);
      expect(a.body).toMatchObject({ status: 'offer', offerCents: 59500 });
      expect(a.body.trace).toEqual({ marketMxnCents: 100000, languagePenalty: { pct: 15, cents: -15000 }, adjustedMarketCents: 85000, curvePct: 70, finalOfferCents: 59500 });
      const o = await quote(operator, { cardId: c.id, language: 'es' });
      expect(o.body).toEqual({ status: 'offer', offerCents: 59500 });
      expect(Object.keys(o.body)).not.toContain('trace');
      const en = await quote(admin, { cardId: c.id });
      expect(en.body.offerCents).toBe(70000);
    });

    it('FT-A3: coincide con POST /buylist/quote para 20 cartas y NO escribe inventario ni solicitudes ni movimientos', async () => {
      const before = [await h.prisma.inventoryItem.count(), await h.prisma.sellRequest.count(), await h.prisma.inventoryMovement.count(), await h.prisma.inventoryBatch.count()];
      for (let i = 0; i < 20; i++) {
        const market = 3000 + ((i * 7919) % 90000);
        const c = await mkCard(`QR${i}`, String(400 + i), { market });
        for (const language of ['en', 'es']) {
          const mine = await quote(i % 2 ? operator : admin, { cardId: c.id, language });
          const ref = await h.api('POST', '/buylist/quote', { json: { cardId: c.id, productType: 'raw', rawCondition: 'NM', finish: 'normal', language } });
          expect(ref.status).toBe(200);
          expect(mine.body.offerCents).toBe(ref.body.quote.quotedPriceCents);
        }
      }
      const after = [await h.prisma.inventoryItem.count(), await h.prisma.sellRequest.count(), await h.prisma.inventoryMovement.count(), await h.prisma.inventoryBatch.count()];
      expect(after).toEqual(before);
    }, 120_000);

    it('FT-11: sin precio ⇒ pending_price (jamás 0); slab/sellado ⇒ no_offer not_bought; acabado inexistente ⇒ error de la buylist', async () => {
      const np = await mkCard('NOP', '55', { market: null });
      expect((await quote(admin, { cardId: np.id })).body).toEqual({ status: 'pending_price', offerCents: null, reason: 'precio_pendiente' });
      expect((await quote(operator, { cardId: np.id, kind: 'slab' })).body).toEqual({ status: 'no_offer', offerCents: null, reason: 'not_bought' });
      expect((await quote(operator, { cardId: np.id, kind: 'sealed' })).body.status).toBe('no_offer');
      expect((await quote(admin, { cardId: np.id, finish: 'holofoil' })).status).toBe(422);
      expect((await quote(admin, { cardId: 'no-existe' })).status).toBe(404);
    });

    it('validación: cuerpo vacío ⇒ 400; el cotizador no tiene ruta de compra, vendedor ni lote', async () => {
      expect((await h.api('POST', '/admin/photo/quote', { token: admin, json: {} })).status).toBe(400);
      for (const p of ['/admin/photo/buy', '/admin/photo/lot', '/admin/photo/seller']) expect((await h.api('POST', p, { token: admin, json: {} })).status).toBe(404);
    });
  });

  // ------------------------------------------------------------------------------------------------------------ alta
  describe('alta con 70 % (FT-5/7/8/22/23/36/37; FT-A2, FT-A4)', () => {
    it('operador: costo = 70 % automático; un costo mandado se IGNORA y se audita; sin dinero en la respuesta; pieza source=photo publicada', async () => {
      const c = await mkCard('AL1', '41', { market: 123457 });
      const key = randomUUID();
      const r = await confirm(operator, key, [lines({ cardId: c.id, acquisitionCostCents: 1, qty: 2 })]);
      expect(r.status).toBe(200);
      expect(r.body.summary).toMatchObject({ createdItems: 2, failedLines: 0 });
      expect(JSON.stringify(r.body)).not.toContain('acquisitionCostCents');
      const items = await h.prisma.inventoryItem.findMany({ where: { cardId: c.id }, orderBy: { folio: 'asc' } }); // el servicio audita folios[0] = el menor de la reserva consecutiva
      expect(items).toHaveLength(2);
      for (const it of items) {
        expect(it.acquisitionCostCents).toBe(86420); // 0.7 × 123457 = 86419.9 ⇒ half-up
        expect(it.source).toBe('photo');
        expect(it.acquisitionType).toBe('compra');
        expect(it.ownerType).toBe('platform');
        expect(it.rawCondition).toBe('NM');
        expect(it.status).toBe('listed'); // publicación inmediata, sin cola de aprobación
      }
      const audit = await h.prisma.auditLog.findMany({ where: { action: { in: ['inventory.photo_create', 'inventory.photo_cost_ignored'] }, actorUserId: opId } });
      expect(audit.filter((a) => a.action === 'inventory.photo_create')).toHaveLength(1);
      expect(audit.find((a) => a.action === 'inventory.photo_create')).toMatchObject({ actorRole: 'vault_operator', entityId: items[0].folio });
      expect((audit.find((a) => a.action === 'inventory.photo_create')?.after as any).shotId).toBe(key);
      expect(audit.filter((a) => a.action === 'inventory.photo_cost_ignored')).toHaveLength(1);
      // El replay del operador tampoco muestra dinero.
      const rp = await confirm(operator, key, [lines({ cardId: c.id, acquisitionCostCents: 1, qty: 2 })]);
      expect(rp.body).toMatchObject({ idempotentReplay: true, alreadyApplied: true });
      expect(JSON.stringify(rp.body)).not.toContain('acquisitionCostCents');
      // FT-23: `published` real en el procesamiento fresco; ausente en el replay (no se inventa).
      expect(r.body.results[0].published).toBe(true);
      expect(rp.body.results[0]).not.toHaveProperty('published');
    });

    it('súper-admin: su costo se respeta; > mercado ⇒ 400 COST_ABOVE_MARKET salvo confirmAboveMarket; sin costo ⇒ 70 %', async () => {
      const c = await mkCard('AL2', '42', { market: 50000 });
      const k1 = await confirm(admin, randomUUID(), [lines({ cardId: c.id, acquisitionCostCents: 12345 })]);
      expect(k1.body.results[0].acquisitionCostCents).toBe(12345);
      const over = await confirm(admin, randomUUID(), [lines({ cardId: c.id, acquisitionCostCents: 50001 })]);
      expect(over.status).toBe(400);
      expect(over.body.error.code).toBe('COST_ABOVE_MARKET');
      const okOver = await confirm(admin, randomUUID(), [lines({ cardId: c.id, acquisitionCostCents: 50001, confirmAboveMarket: true })]);
      expect(okOver.body.results[0].acquisitionCostCents).toBe(50001);
      const auto = await confirm(admin, randomUUID(), [lines({ cardId: c.id })]);
      expect(auto.body.results[0].acquisitionCostCents).toBe(35000);
      const zero = await confirm(admin, randomUUID(), [lines({ cardId: c.id, acquisitionCostCents: 0 })]);
      expect(zero.body.results[0].acquisitionCostCents).toBe(0);
    });

    it('FT-7: sin precio de mercado ⇒ la pieza NO se crea para el operador (422) ni para el súper-admin sin costo; el súper-admin que teclea el costo sí', async () => {
      const c = await mkCard('AL3', '43', { market: null });
      const before = await h.prisma.inventoryItem.count({ where: { cardId: c.id } });
      const k = randomUUID();
      const op = await confirm(operator, k, [lines({ cardId: c.id })]);
      expect(op.status).toBe(422);
      expect(op.body.error.code).toBe('PHOTO_MARKET_UNAVAILABLE');
      expect((await confirm(admin, randomUUID(), [lines({ cardId: c.id })])).status).toBe(422);
      expect(await h.prisma.inventoryItem.count({ where: { cardId: c.id } })).toBe(before);
      expect(await h.prisma.inventoryBatch.count({ where: { id: k } })).toBe(0); // ni el claim del batchKey
      const typed = await confirm(admin, randomUUID(), [lines({ cardId: c.id, acquisitionCostCents: 777 })]);
      expect(typed.body.results[0].ok).toBe(true);
    });

    it('FT-37/A2: 10 confirmaciones concurrentes con el mismo clientShotId ⇒ UNA pieza (200 alreadyApplied en el resto); mismo id con cuerpo distinto ⇒ 409 IDEMPOTENCY_CONFLICT', async () => {
      const c = await mkCard('AL4', '44', { market: 20000 });
      const key = randomUUID();
      const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => confirm(i % 2 ? operator : admin, key, [lines({ cardId: c.id })])));
      expect(rs.map((r) => r.status)).toEqual(Array(10).fill(200));
      expect(rs.filter((r) => r.body.alreadyApplied === true)).toHaveLength(9);
      expect(rs.filter((r) => r.body.idempotentReplay === false)).toHaveLength(1);
      expect(await h.prisma.inventoryItem.count({ where: { cardId: c.id } })).toBe(1);
      const diff = await confirm(admin, key, [lines({ cardId: c.id, qty: 3 })]);
      expect(diff.status).toBe(409);
      expect(diff.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
      expect(await h.prisma.inventoryItem.count({ where: { cardId: c.id } })).toBe(1);
      // Un lote que NO es de foto, con la misma llave, tampoco se confunde con uno de foto.
      const plain = await confirm(admin, key, [{ productType: 'raw', rawCondition: 'NM', finish: 'normal', cardId: c.id, acquisitionType: 'compra', acquisitionCostCents: 1 }]);
      expect(plain.status).toBe(409);
    });

    it('FT-37 (entre procesos): sin la cola en memoria, 4 llamadas simultáneas al núcleo con el mismo batchKey ⇒ el claim único deja UNA pieza y las demás repiten', async () => {
      const c = await mkCard('AL5', '45', { market: 30000 });
      const inv = h.app.get(InventoryService) as unknown as { batchCreateCore(r: unknown, u: string, role: string): Promise<any> };
      const key = randomUUID();
      const req = { batchKey: key, items: [lines({ cardId: c.id })] };
      const rs = await Promise.all(Array.from({ length: 4 }, () => inv.batchCreateCore(req, adminId, 'super_admin')));
      expect(rs.filter((r) => r.idempotentReplay === false)).toHaveLength(1);
      expect(rs.filter((r) => r.alreadyApplied === true)).toHaveLength(3);
      expect(await h.prisma.inventoryItem.count({ where: { cardId: c.id } })).toBe(1);
      await expect(inv.batchCreateCore({ batchKey: key, items: [lines({ cardId: c.id, qty: 2 })] }, adminId, 'super_admin')).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    });

    it('FT-A4: costo = 70 % de marketCentsOfIdentity en 20 identidades (inglés/acabados/español/liga), half-up exacto', async () => {
      const inv = h.app.get(InventoryService);
      const markets = [1, 2, 3, 5, 7, 99, 101, 143, 145, 1999, 2501, 33333, 49999, 50001, 77777, 123457, 999999, 4, 6, 12345];
      let checked = 0;
      for (let i = 0; i < markets.length; i++) {
        const finish = i % 3 === 0 ? 'reverse_holo' : 'normal';
        const c = await mkCard(`I${i}`, String(600 + i), { finishes: ['normal', 'reverse_holo'], finishMarkets: { [finish]: markets[i] } });
        const language = i % 5 === 4 ? 'es' : 'en';
        const expected = await inv.marketCentsOfIdentity({ cardId: c.id, productType: 'raw', finish: finish as never, language, cardProductId: null, rawCondition: 'NM', gradingCompany: null, gradeValue: null, sealedTcgplayerProductId: null });
        const r = await confirm(admin, randomUUID(), [lines({ cardId: c.id, finish, language })]);
        if (expected == null) {
          expect(r.status).toBe(422); // sin mercado de esa versión ⇒ no se inventa (FT-7)
          continue;
        }
        expect(r.body.results[0].ok).toBe(true);
        expect(r.body.results[0].acquisitionCostCents).toBe(roundHalfUp((expected * 70) / 100));
        if (language === 'en') expect(expected).toBe(markets[i]);
        checked++;
      }
      expect(checked).toBeGreaterThanOrEqual(16);
    }, 120_000);
  });

  // --------------------------------------------------------------------------------------- costo, usage y settings
  describe('costo y panel (FT-29/30/31; FT-A10) · settings', () => {
    it('FT-A10: usage suma EXACTAMENTE Σ costCentsMxn del rango; cada llamada = ceil(tokens × precio) con el tipo de cambio de la tienda; la alarma se enciende sin cortar', async () => {
      await h.prisma.photoRecognition.deleteMany({});
      await clearCounters();
      await patch({ photo_price_in_usd_per_mtok: 0.1, photo_price_out_usd_per_mtok: 0.5, photo_cost_alert_cents: 10_000 });
      const rate = (await h.app.get(FxService).getCurrent()).rate;
      script = () => ({ tokensIn: 1000, tokensOut: 100 });
      for (let i = 0; i < 6; i++) expect((await shot(i % 2 ? operator : admin)).status).toBe(200);
      const micro = 1000 * 0.1 + 100 * 0.5; // 150 µUSD por llamada
      const perCall = Math.ceil((micro * rate) / 10_000 - 1e-9);
      const rows = await h.prisma.photoRecognition.findMany();
      expect(rows.map((r) => [r.costMicroUsd, r.costCentsMxn, r.model])).toEqual(Array(6).fill([150, perCall, 'claude-haiku-5-5']));
      const u = await h.api('GET', '/admin/photo/usage', { token: admin });
      expect(u.status).toBe(200);
      expect(u.body.aiEnabled).toBe(true);
      expect(u.body.total).toEqual({ shots: 6, aiCalls: 6, tokensIn: 6000, tokensOut: 600, costCentsMxn: perCall * 6, costUnknown: false });
      expect(u.body.days.reduce((s: number, d: any) => s + d.costCentsMxn, 0)).toBe(rows.reduce((s, r) => s + r.costCentsMxn, 0));
      expect(u.body.days[0].byStatus).toEqual({ matched: 6 });
      expect(u.body.capUser).toBe(300);
      expect(u.body.costAlert.active).toBe(false);
      await patch({ photo_cost_alert_cents: 1 });
      const u2 = await h.api('GET', '/admin/photo/usage', { token: admin });
      expect(u2.body.costAlert).toMatchObject({ thresholdCents: 1, todayCostCents: perCall * 6, active: true });
      expect((await shot(admin)).status).toBe(200); // la alarma no corta el servicio
      await patch({ photo_cost_alert_cents: 10_000 });
    });

    it('FT-30: si getCurrent no da tasa se usa la última FxRate conocida; si nunca hubo, 0 ¢ pero usage marca costUnknown', async () => {
      await h.prisma.photoRecognition.deleteMany({});
      await clearCounters();
      await patch({ photo_price_in_usd_per_mtok: 0.1, photo_price_out_usd_per_mtok: 0.5, photo_cost_alert_cents: 10_000 });
      script = () => ({ tokensIn: 1000, tokensOut: 100 });
      const fx = h.app.get(FxService);
      const spy = jest.spyOn(fx, 'getCurrent').mockRejectedValue(new Error('sin tasa'));
      const svc = h.app.get(PhotoService);
      const saved = await h.prisma.fxRate.findMany();
      try {
        await h.prisma.fxRate.deleteMany({});
        await h.prisma.fxRate.create({ data: { rate: 20, bufferPct: 0, effectiveDate: new Date('2099-01-01'), source: 'banxico' } });
        const settings = await h.app.get(PhotoConfigService).get();
        expect((await svc.costOf(1000, 100, settings)).costCentsMxn).toBe(Math.ceil((150 * 20) / 10_000 - 1e-9));
        await h.prisma.fxRate.deleteMany({});
        expect((await shot(admin)).status).toBe(200);
        const u = await h.api('GET', '/admin/photo/usage', { token: admin });
        expect(u.body.total).toMatchObject({ costCentsMxn: 0, costUnknown: true });
      } finally {
        spy.mockRestore();
        await h.prisma.fxRate.deleteMany({});
        if (saved.length) await h.prisma.fxRate.createMany({ data: saved });
      }
    });

    it('usage valida from/to; rango largo ⇒ 400', async () => {
      expect((await h.api('GET', '/admin/photo/usage?from=ayer', { token: admin })).status).toBe(400);
      expect((await h.api('GET', '/admin/photo/usage?from=2026-12-10&to=2026-12-01', { token: admin })).status).toBe(400);
      expect((await h.api('GET', '/admin/photo/usage?from=2025-01-01&to=2026-12-01', { token: admin })).status).toBe(400);
      expect((await h.api('GET', '/admin/photo/usage?from=2026-12-01&to=2026-12-10', { token: admin })).status).toBe(200);
    });

    it('FT-15/28/29: settings por PATCH con rangos, auditado; valor fuera de rango ⇒ 400 y no cambia nada; sin claves ⇒ 400', async () => {
      const ok = await patch({ photo_match_confidence: 85, photo_daily_cap_user: 250 });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ photo_match_confidence: 85, photo_daily_cap_user: 250 });
      for (const bad of [{ photo_match_confidence: 0 }, { photo_match_confidence: 101 }, { photo_daily_cap_user: 1.5 }, { photo_daily_cap_user: -1 }, { photo_price_in_usd_per_mtok: -0.1 }, { photo_cost_alert_cents: 'x' }, {}]) {
        expect((await patch(bad as never)).status).toBe(400);
      }
      expect((await h.api('GET', '/admin/photo/settings', { token: admin })).body.photo_match_confidence).toBe(85);
      expect(await h.prisma.auditLog.count({ where: { action: 'photo.settings_update', actorUserId: adminId } })).toBeGreaterThan(0);
      await patch({ photo_match_confidence: 80, photo_daily_cap_user: 300 });
    });

    it('FT-15: el umbral `photo_match_confidence` vive en ConfigSetting: con 99 un matched de confianza 95 baja a choose', async () => {
      await patch({ photo_match_confidence: 99 });
      await mkCard('TH', '88', { market: 1000 });
      nextRead = read({ name: 'Foto TH', number: '88', confidence: 95 });
      expect((await shot(admin)).body.status).toBe('choose');
      await patch({ photo_match_confidence: 80 });
      nextRead = read({ name: 'Foto TH', number: '88', confidence: 95 });
      expect((await shot(admin)).body.status).toBe('matched');
    });
  });
  // ------------------------------------------------------------------------------- §BALL (BALL-21/22/23 · CB-3/CB-8/CB-10)
  describe('§BALL · patrones en la foto (BALL-21/22/23)', () => {
    let pid = 700_000_000 + Math.floor(Math.random() * 90_000_000);
    /** Carta + productos `variant` con patrón y su mercado (holofoil, como TCGCSV rotula el patrón). */
    async function mkPatternCard(tag: string, number: string, finishes: string[], patterns: { code: string; label: string; cents: number }[]) {
      const c = await mkCard(tag, number, { finishes, market: 100000 });
      const out: { code: string; productId: number }[] = [];
      for (const p of patterns) {
        const productId = (pid += 1);
        const cp = await h.prisma.cardProduct.create({
          data: { cardId: c.id, tcgplayerProductId: productId, kind: 'variant', name: `${c.name} (${p.label})`, finishes: ['holofoil'] as never, pattern: p.code, patternLabel: p.label },
        });
        await h.prisma.priceReference.create({
          data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', cardProductId: cp.id, source: 'tcgcsv_singles', priceUsdCents: null, priceMxnCents: p.cents, capturedDate: new Date(), refKind: 'market' } as never,
        });
        out.push({ code: p.code, productId });
      }
      return { id: c.id, products: out };
    }
    const MONEY = /marketCents|buySuggestedCents|prefill|costCents/;

    it('BALL-21/22: `patternOptions[{code,label,cardProductId}]` (orden `code`) y `reverseNormal` en alta y quote, a todo rol; `versions[].pattern` es objeto; el operador no ve dinero', async () => {
      const c = await mkPatternCard('BP1', '61', ['normal', 'reverse_holo'], [
        { code: 'poke_ball', label: 'Poke Ball Pattern', cents: 14200 },
        { code: 'master_ball', label: 'Master Ball Pattern', cents: 95200 },
      ]);
      nextRead = read({ name: 'Foto BP1', number: '61', finish: 'reverse' });
      const want = [
        { code: 'master_ball', label: 'Master Ball Pattern', cardProductId: c.products[1].productId },
        { code: 'poke_ball', label: 'Poke Ball Pattern', cardProductId: c.products[0].productId },
      ];
      const a = await shot(admin);
      expect(a.body.candidates[0]).toMatchObject({ patternOptions: want, reverseNormal: true });
      // BALL-21: la FORMA exacta de cada nombre de §9 (sin claves de más: nada de `pattern` string, `productId` ni dinero en `patternOptions`)
      expect(a.body.candidates[0].patternOptions.map((p: any) => Object.keys(p).sort())).toEqual([['cardProductId', 'code', 'label'], ['cardProductId', 'code', 'label']]);
      expect(typeof a.body.candidates[0].reverseNormal).toBe('boolean');
      const versions: any[] = a.body.candidates[0].versions;
      const poke = versions.find((v) => v.pattern?.code === 'poke_ball' && v.language === 'en');
      expect(poke).toMatchObject({ pattern: { code: 'poke_ball', label: 'Poke Ball Pattern' }, finish: 'reverse_holo', cardProductId: c.products[0].productId, marketCents: 14200, buySuggestedCents: 9940 });
      expect(Object.keys(poke.pattern).sort()).toEqual(['code', 'label']);
      expect(versions.filter((v) => v.pattern == null).every((v) => v.pattern === undefined || v.pattern === null)).toBe(true);
      // operador en alta: patternOptions/reverseNormal SÍ (no son dinero); versions[] con `pattern` objeto y SIN dinero (claves ausentes)
      const o = await shot(operator);
      expect(o.body.candidates[0]).toMatchObject({ patternOptions: want, reverseNormal: true });
      expect(JSON.stringify(o.body)).not.toMatch(MONEY);
      expect(o.body.candidates[0].versions.find((v: any) => v.pattern?.code === 'master_ball')).toMatchObject({ pattern: { code: 'master_ball', label: 'Master Ball Pattern' }, cardProductId: c.products[1].productId });
      // quote (todo rol): patternOptions/reverseNormal sin dinero y sin versions
      for (const t of [admin, operator]) {
        const q = await shot(t, { mode: 'quote' });
        expect(q.body.candidates[0]).toMatchObject({ patternOptions: want, reverseNormal: true });
        expect(JSON.stringify(q.body)).not.toMatch(MONEY);
        // §FOTO-STOCK: el cotizador también trae `versions[]` (solo con `stockCount`, sin dinero; ya comprobado arriba con MONEY).
        expect(Object.keys(q.body.candidates[0])).toContain('versions');
      }
      // una carta sin patrones: `patternOptions: []`
      await mkCard('BP0', '62');
      nextRead = read({ name: 'Foto BP0', number: '62' });
      expect((await shot(admin)).body.candidates[0]).toMatchObject({ patternOptions: [], reverseNormal: false });
    });

    it('BALL-23: ASC (patrón sin reverse base) ⇒ `reverseNormal=false`; pattern:null + reverse ⇒ 422 FINISH_NOT_AVAILABLE; la pieza holofoil sigue Holofoil; elegir patrón ⇒ reverse_holo con su producto', async () => {
      const c = await mkPatternCard('BP2', '63', ['holofoil'], [{ code: 'friend_ball', label: 'Friend Ball', cents: 4600 }]);
      nextRead = read({ name: 'Foto BP2', number: '63', finish: 'holo' });
      const r = await shot(admin);
      expect(r.body.candidates[0]).toMatchObject({ reverseNormal: false, patternOptions: [{ code: 'friend_ball', cardProductId: c.products[0].productId }] });
      const ln = (o: Record<string, unknown>) => lines({ cardId: c.id, language: 'en', acquisitionType: 'compra', acquisitionCostCents: 100, ...o });
      const none = await confirm(admin, randomUUID(), [ln({ finish: 'reverse_holo', pattern: null })]);
      expect(none.body.results[0]).toMatchObject({ ok: false, error: { code: 'FINISH_NOT_AVAILABLE' } });
      const holo = await confirm(admin, randomUUID(), [ln({ finish: 'holofoil' })]);
      expect(holo.body.results[0]).toMatchObject({ ok: true });
      const picked = await confirm(admin, randomUUID(), [ln({ finish: 'reverse_holo', pattern: 'friend_ball' })]);
      expect(picked.body.results[0]).toMatchObject({ ok: true });
      const items = await h.prisma.inventoryItem.findMany({ where: { cardId: c.id }, include: { cardProduct: { select: { tcgplayerProductId: true } } } });
      expect(items.map((i) => [i.finish, i.cardProduct?.tcgplayerProductId ?? null]).sort()).toEqual([['holofoil', null], ['reverse_holo', c.products[0].productId]]);
    });
  });
});
