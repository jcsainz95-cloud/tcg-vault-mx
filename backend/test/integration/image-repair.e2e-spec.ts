/**
 * image-repair.e2e-spec.ts — §IMAGENES-REPARA (DECISIONES.md) contra Postgres REAL; pokemontcg.io y TCGCSV simulados (sin red).
 * CA-3 relleno · CA-4 tcgcsv (host permitido / no permitido ⇒ rejected) · CA-5 topes 500 cartas / 10 sets · CA-6 idempotencia y
 * escritura condicionada · CA-7 fuente caída · CA-8 una consulta agregada · CA-9 sync-status.imageRepair · CA-10 dial.
 * Sets propios (`imr-<run>`); las cartas ajenas sin imagen se «apartan» y se restauran al final (conteos deterministas).
 */
import { randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { PokemonTcgIoClient } from '../../src/modules/catalog/pokemontcg-io.client';
import { TcgcsvCatalogClient } from '../../src/modules/pricing/providers/tcgcsv-singles.provider';
import { PrismaService } from '../../src/prisma/prisma.service';
import {
  CatalogImageRepairService,
  DIAL_IMAGE_REPAIR,
  IMAGE_REPAIR_ACTION,
  IMAGE_REPAIR_MAX_CARDS,
} from '../../src/modules/catalog/catalog-image-repair.service';

jest.setTimeout(180_000);

describe('E2E — §IMAGENES-REPARA reparación diaria de imágenes', () => {
  let h: E2EHarness;
  let svc: CatalogImageRepairService;
  let admin: string;
  const run = randomUUID().slice(0, 8);
  const setIds: string[] = [];
  let parked: string[] = [];
  // Simulación de las fuentes: pokemontcg.io por set externo, TCGCSV por grupo.
  const ptcgImages = new Map<string, Record<string, { small: string; large: string }>>();
  const ptcgCalls: string[] = [];
  let ptcgFail = false;
  let ptcgHook: (() => Promise<void>) | null = null;
  const tcgcsvProducts = new Map<number, { productId: number; name: string; number: string | null; rarity: string | null; imageUrl: string | null }[]>();
  const tcgcsvCalls: number[] = [];

  const ptcgMock = {
    getCardsBySet: jest.fn(async (setExt: string, page: number, pageSize: number) => {
      ptcgCalls.push(`${setExt}:${page}`);
      if (ptcgFail) throw new Error('pokemontcg.io /cards -> HTTP 503');
      if (ptcgHook) await ptcgHook();
      const all = Object.entries(ptcgImages.get(setExt) ?? {}).map(([id, images]) => ({ id, images }));
      const data = all.slice((page - 1) * pageSize, page * pageSize);
      return { data, page, pageSize, count: data.length, totalCount: all.length };
    }),
  };
  const tcgcsvMock = {
    getCardProducts: jest.fn(async (g: number) => {
      tcgcsvCalls.push(g);
      return tcgcsvProducts.get(g) ?? [];
    }),
  };

  async function mkSet(tag: string, extra: Record<string, unknown> = {}) {
    const s = await h.prisma.cardSet.create({ data: { externalId: `imr-${run}-${tag}`, name: `Set ${tag} ${run}`, ...extra } });
    setIds.push(s.id);
    return s;
  }
  async function mkCards(setId: string, prefix: string, n: number, over: Record<string, unknown> = {}) {
    await h.prisma.card.createMany({
      data: Array.from({ length: n }, (_, i) => ({ externalId: `${prefix}-${i}`, setId, name: `C${i}`, number: String(i + 1), ...over })),
    });
  }
  const missingOf = (setId: string) => h.prisma.card.count({ where: { setId, OR: [{ imageSmallUrl: null }, { imageSmallUrl: '' }] } });
  async function cleanMine() {
    await h.prisma.card.deleteMany({ where: { setId: { in: setIds } } });
    await h.prisma.cardSet.deleteMany({ where: { id: { in: setIds } } });
    setIds.length = 0;
    await h.prisma.auditLog.deleteMany({ where: { action: IMAGE_REPAIR_ACTION } });
    await h.prisma.configSetting.deleteMany({ where: { key: { in: [DIAL_IMAGE_REPAIR, 'image_repair_no_progress'] } } });
    ptcgImages.clear();
    tcgcsvProducts.clear();
    ptcgCalls.length = 0;
    tcgcsvCalls.length = 0;
    ptcgFail = false;
    ptcgHook = null;
    jest.clearAllMocks();
  }

  beforeAll(async () => {
    h = await E2EHarness.create((b) => b.overrideProvider(PokemonTcgIoClient).useValue(ptcgMock).overrideProvider(TcgcsvCatalogClient).useValue(tcgcsvMock));
    await seedE2E(h.prisma);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    svc = h.app.get(CatalogImageRepairService);
    // Aparta las cartas ajenas sin imagen (se restauran en afterAll).
    const others = await h.prisma.card.findMany({ where: { OR: [{ imageSmallUrl: null }, { imageSmallUrl: '' }] }, select: { id: true } });
    parked = others.map((c) => c.id);
    await h.prisma.card.updateMany({ where: { id: { in: parked } }, data: { imageSmallUrl: 'https://parked.invalid/x.png' } });
  });
  afterAll(async () => {
    if (h) {
      await cleanMine();
      await h.prisma.card.updateMany({ where: { id: { in: parked } }, data: { imageSmallUrl: null } });
      await h.close();
    }
  });
  afterEach(cleanMine);

  it('CA-3/CA-6/CA-8/CA-9: rellena la carta sin imagen en un set poblado; 2.ª corrida = 0 escrituras y 0 llamadas; una consulta agregada; sync-status', async () => {
    const s = await mkSet('a');
    await mkCards(s.id, `imr-${run}-a`, 3);
    await h.prisma.card.create({ data: { externalId: `imr-${run}-a-ok`, setId: s.id, name: 'Con', number: '99', imageSmallUrl: 'https://images.pokemontcg.io/keep.png', imageLargeUrl: 'https://images.pokemontcg.io/keep_hires.png' } });
    ptcgImages.set(s.externalId, Object.fromEntries([0, 1, 2].map((i) => [`imr-${run}-a-${i}`, { small: `https://images.pokemontcg.io/x/${i}.png`, large: `https://images.pokemontcg.io/x/${i}_hires.png` }])));
    const prisma = h.app.get(PrismaService);
    const rawSpy = jest.spyOn(prisma, '$queryRaw');

    const r1: any = await svc.run('daily');
    const aggregates = rawSpy.mock.calls.filter((c) => String((c[0] as any)?.join?.('?') ?? '').includes('GROUP BY')).length;
    rawSpy.mockRestore();
    expect(r1).toMatchObject({ missingBefore: 3, repaired: 3, unresolved: 0, rejected: 0, capped: false });
    expect(aggregates).toBe(1);
    expect(await missingOf(s.id)).toBe(0);
    const c0 = await h.prisma.card.findUniqueOrThrow({ where: { externalId: `imr-${run}-a-0` } });
    expect([c0.imageSmallUrl, c0.imageLargeUrl]).toEqual(['https://images.pokemontcg.io/x/0.png', 'https://images.pokemontcg.io/x/0_hires.png']);
    const kept = await h.prisma.card.findUniqueOrThrow({ where: { externalId: `imr-${run}-a-ok` } });
    expect(kept.imageSmallUrl).toBe('https://images.pokemontcg.io/keep.png');

    const st = await h.api<any>('GET', '/admin/catalog/sync-status', { token: admin });
    expect(st.body.imageRepair).toMatchObject({ imagesMissing: 0, imagesRepaired: 3, unresolved: 0, rejected: 0, capped: false, sets: [] });
    expect(typeof st.body.imageRepair.lastRunAt).toBe('string');

    ptcgMock.getCardsBySet.mockClear();
    const r2: any = await svc.run('daily');
    expect(r2).toMatchObject({ missingBefore: 0, repaired: 0 });
    expect(ptcgMock.getCardsBySet).not.toHaveBeenCalled();
    expect(tcgcsvMock.getCardProducts).not.toHaveBeenCalled();
  });

  it('CA-9: sin corridas previas sync-status.imageRepair es null', async () => {
    const st = await h.api<any>('GET', '/admin/catalog/sync-status', { token: admin });
    expect(st.body.imageRepair).toBeNull();
  });

  it('CA-4: carta tcgcsv: se rellena con host permitido; host no permitido ⇒ sin escritura y rejected +1', async () => {
    const s = await mkSet('t', { cardGroupId: 4242 });
    await h.prisma.card.createMany({
      data: [
        { externalId: 'tcgcsv:90001', tcgplayerId: '90001', setId: s.id, name: 'Ok', number: '1' },
        { externalId: 'tcgcsv:90002', tcgplayerId: '90002', setId: s.id, name: 'Evil', number: '2' },
        { externalId: 'tcgcsv:90003', tcgplayerId: '90003', setId: s.id, name: 'Nada', number: '3' },
      ],
    });
    const prod = (productId: number, imageUrl: string | null) => ({ productId, name: `P${productId}`, number: '1', rarity: null, imageUrl });
    tcgcsvProducts.set(4242, [
      prod(90001, 'https://tcgplayer-cdn.tcgplayer.com/product/90001_200w.jpg'),
      prod(90002, 'https://evil.example.com/90002.jpg'),
      prod(90003, null),
    ]);
    const r: any = await svc.run('daily');
    expect(r).toMatchObject({ repaired: 1, rejected: 1, unresolved: 1 });
    const ok = await h.prisma.card.findUniqueOrThrow({ where: { externalId: 'tcgcsv:90001' } });
    expect(ok.imageSmallUrl).toBe('https://tcgplayer-cdn.tcgplayer.com/product/90001_200w.jpg');
    expect(ok.imageLargeUrl).toBe('https://tcgplayer-cdn.tcgplayer.com/product/90001_in_1000x1000.jpg');
    const evil = await h.prisma.card.findUniqueOrThrow({ where: { externalId: 'tcgcsv:90002' } });
    expect(evil.imageSmallUrl).toBeNull();
    expect(ptcgMock.getCardsBySet).not.toHaveBeenCalled();
  });

  it('CA-5: 600 cartas sin imagen ⇒ 500 y capped; la siguiente repara 100 y capped=false', async () => {
    const s = await mkSet('big');
    await mkCards(s.id, `imr-${run}-big`, 600);
    ptcgImages.set(s.externalId, Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`imr-${run}-big-${i}`, { small: `https://images.pokemontcg.io/b/${i}.png`, large: `https://images.pokemontcg.io/b/${i}_hires.png` }])));
    const r1: any = await svc.run('daily');
    expect(IMAGE_REPAIR_MAX_CARDS).toBe(500);
    expect(r1).toMatchObject({ missingBefore: 600, repaired: 500, capped: true });
    expect(await missingOf(s.id)).toBe(100);
    const r2: any = await svc.run('daily');
    expect(r2).toMatchObject({ missingBefore: 100, repaired: 100, capped: false });
    expect(await missingOf(s.id)).toBe(0);
  });

  it('CA-5: más de 10 sets con faltantes ⇒ solo 10 por corrida', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) {
      const s = await mkSet(`m${i}`);
      ids.push(s.id);
      await mkCards(s.id, `imr-${run}-m${i}`, 1);
      ptcgImages.set(s.externalId, { [`imr-${run}-m${i}-0`]: { small: `https://images.pokemontcg.io/m/${i}.png`, large: `https://images.pokemontcg.io/m/${i}_hires.png` } });
    }
    const r: any = await svc.run('daily');
    expect(r).toMatchObject({ repaired: 10, capped: true });
    expect(r.sets).toHaveLength(10);
    const left = (await Promise.all(ids.map(missingOf))).reduce((a, b) => a + b, 0);
    expect(left).toBe(2);
  });

  it('CA-6: una imagen puesta entre la lectura y la escritura no se pisa (updateMany condicionado)', async () => {
    const s = await mkSet('race');
    await mkCards(s.id, `imr-${run}-race`, 1);
    ptcgImages.set(s.externalId, { [`imr-${run}-race-0`]: { small: 'https://images.pokemontcg.io/new.png', large: 'https://images.pokemontcg.io/new_hires.png' } });
    ptcgHook = async () => {
      await h.prisma.card.update({ where: { externalId: `imr-${run}-race-0` }, data: { imageSmallUrl: 'https://images.pokemontcg.io/otro.png' } });
    };
    const r: any = await svc.run('daily');
    expect(r.repaired).toBe(0);
    const c = await h.prisma.card.findUniqueOrThrow({ where: { externalId: `imr-${run}-race-0` } });
    expect(c.imageSmallUrl).toBe('https://images.pokemontcg.io/otro.png');
  });

  it('CA-7: fuente caída ⇒ skipped:upstream, 0 escrituras, sin excepción, sin fila de auditoría', async () => {
    const s = await mkSet('down');
    await mkCards(s.id, `imr-${run}-down`, 2);
    ptcgFail = true;
    const r: any = await svc.run('daily');
    expect(r).toEqual({ skipped: 'upstream' });
    expect(await missingOf(s.id)).toBe(2);
    expect(await h.prisma.auditLog.count({ where: { action: IMAGE_REPAIR_ACTION } })).toBe(0);
  });

  it('CA-10: dial image_repair_enabled=false ⇒ skipped:disabled, sin llamadas; PUT /admin/settings lo acepta (booleano)', async () => {
    const s = await mkSet('dial');
    await mkCards(s.id, `imr-${run}-dial`, 1);
    const put = (json: Record<string, unknown>) => h.api<any>('PUT', '/admin/settings', { token: admin, json });
    expect((await put({ imageRepairEnabled: 'no' })).status).toBe(422);
    expect((await put({ imageRepairEnabled: false })).status).toBe(200);
    expect(await svc.run('daily')).toEqual({ skipped: 'disabled' });
    expect(ptcgMock.getCardsBySet).not.toHaveBeenCalled();
    expect(await missingOf(s.id)).toBe(1);
    expect((await put({ imageRepairEnabled: true })).status).toBe(200);
  });

  it('botón: POST /admin/catalog/image-repair (super_admin) responde 200 y la 2.ª en 10 min ⇒ 429', async () => {
    const s = await mkSet('btn');
    await mkCards(s.id, `imr-${run}-btn`, 1);
    ptcgImages.set(s.externalId, { [`imr-${run}-btn-0`]: { small: 'https://images.pokemontcg.io/b.png', large: 'https://images.pokemontcg.io/b_hires.png' } });
    const a = await h.api<any>('POST', '/admin/catalog/image-repair', { token: admin });
    expect(a.status).toBe(200);
    expect(a.body.repaired).toBe(1);
    const b = await h.api<any>('POST', '/admin/catalog/image-repair', { token: admin });
    expect(b.status).toBe(429);
    const noAuth = await h.api<any>('POST', '/admin/catalog/image-repair', {});
    expect([401, 403]).toContain(noAuth.status);
  });
});
