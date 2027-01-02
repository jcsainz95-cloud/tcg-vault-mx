/**
 * §MOTOR-CARTAS lote 1 — criterios C1-C10 de `docs/API_CONTRACT_MOTOR_CARTAS.md` contra la app y Postgres reales, SIN red:
 * TCGCSV sale de un fixture recortado (descarga 2027-01-02, `test/fixtures/motor-cartas/`) y cualquier `fetch` fuera de
 * localhost falla. Usa una base PROPIA (se crea y se borra aquí): el piso de `groupId` depende de qué sets existen y la
 * base compartida de la suite lo contaminaría.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { TcgcsvHttpClient } from '../../src/modules/pricing/providers/tcgcsv-http.client';
import { CatalogSyncService } from '../../src/modules/catalog/catalog-sync.service';
import { TcgcsvExpansionService } from '../../src/modules/catalog/tcgcsv-expansion.service';
import { CardProductResolverService } from '../../src/modules/catalog/card-product-resolver.service';
import { TcgcsvSetImportService } from '../../src/modules/catalog/tcgcsv-set-import.service';
import { TcgcsvGroupDiscoveryService } from '../../src/modules/catalog/tcgcsv-group-discovery.service';
import { CatalogStaleAlertService } from '../../src/modules/catalog/catalog-stale-alert.service';
import { CatalogAutoWatchService } from '../../src/modules/catalog/catalog-auto-watch.service';
import { CatalogAutoStateService } from '../../src/modules/catalog/catalog-auto-state.service';
import { CatalogImageRepairService } from '../../src/modules/catalog/catalog-image-repair.service';
import { CatalogContentKeyBackfillService } from '../../src/modules/catalog/catalog-content-key-backfill.service';
import { SetValueService } from '../../src/modules/catalog/set-value.service';
import { untryableReason } from '../../src/modules/catalog/auto-link-stats';
import { PromoCollectionLinkService } from '../../src/modules/catalog/promo-collection-link.service';
import { PriceIngestJobService } from '../../src/jobs/price-ingest.service';
import { SetPriceSyncJobService } from '../../src/jobs/set-price-sync.service';
import { MAIL_PORT, MailPort } from '../../src/modules/mail/mail.port';
import { ownerRecipients } from '../../src/modules/spend-alerts/spend-mail.service';
import { deriveNumberParts } from '../../src/common/card-order';
import { normalizeRarity } from '../../src/common/rarity-catalog';
import { normalizeMatchText } from '../../src/common/card-version';
import { tcgcsvSubTypeToFinish } from '../../src/modules/pricing/pricing.types';

jest.setTimeout(180_000);

const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures/motor-cartas/tcgcsv-2027-01-02.json'), 'utf8'));
const ME5 = 24688;
const ME6 = 24831;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const numberOf = (p: any): string | undefined => p.extendedData?.find((e: any) => e.name === 'Number')?.value?.split('/')[0].replace(/^0+/, '');

/** Fuente simulada y mutable: lo que TCGCSV «publica» en cada prueba. */
let source: { groups: any[]; products: Record<number, any[]>; prices: Record<number, any[]>; down: boolean };
let ptcgCalls = 0;

function resetSource(): void {
  source = { groups: clone(FIX.groupList), products: {}, prices: {}, down: false };
  for (const [gid, v] of Object.entries<any>(FIX.groups)) {
    source.products[Number(gid)] = clone(v.products);
    source.prices[Number(gid)] = clone(v.prices);
  }
  source.products[FIX.energyGroup.groupId] = clone(FIX.energyGroup.products);
  // La semilla de promos de producción (24451) siempre se intenta en el barrido.
  addGroup(24451, 'ME: Mega Evolution Promo', '2026-01-01T00:00:00', 3, 'semilla');
}

/** Solo el grupo del piso (§MOTOR-CARTAS B5.1: el candidato tiene que venir en la lista de TCGCSV). */
function onlyFloorGroup(): void {
  source.groups = clone(FIX.groupList).filter((g: any) => g.groupId === FIX.floorSet.groupId);
}

const letters = (i: number): string => String.fromCharCode(65 + (i % 26), 65 + Math.floor(i / 26));

/** Grupo inventado con forma de expansión: `n` cartas numeradas, todas con nombre que no existe en ningún set. */
function addGroup(groupId: number, name: string, publishedOn: string, n: number, tag = name): void {
  source.groups.push({ groupId, name, abbreviation: null, publishedOn });
  source.products[groupId] = Array.from({ length: n }, (_x, i) => ({
    productId: groupId * 1000 + i + 1,
    name: `Carta Inventada ${tag} ${letters(i)}`,
    extendedData: [
      { name: 'Number', value: `${String(i + 1).padStart(3, '0')}/100` },
      { name: 'Rarity', value: 'Common' },
      { name: 'Card Type', value: 'Grass' },
      { name: 'HP', value: '60' },
      { name: 'Attack 1', value: `[G] Golpe Inventado ${i + 1} (10)` },
    ],
  }));
  source.prices[groupId] = source.products[groupId].map((p) => ({ productId: p.productId, subTypeName: 'Normal', marketPrice: 1 }));
}

const BASE_DB = process.env.DATABASE_URL!;
const OWN_DB = 'e2e_motor_cartas';

describe('§MOTOR-CARTAS lote 1 (C1-C10)', () => {
  let h: E2EHarness;
  let admin: string;
  const mails: unknown[] = [];
  const envSunset = process.env.POKEMONTCG_SUNSET_DATE;

  beforeAll(async () => {
    const owner = new PrismaClient({ datasources: { db: { url: BASE_DB } } });
    await owner.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${OWN_DB} WITH (FORCE)`);
    await owner.$executeRawUnsafe(`CREATE DATABASE ${OWN_DB}`);
    await owner.$disconnect();
    const url = new URL(BASE_DB);
    url.pathname = `/${OWN_DB}`;
    process.env.DATABASE_URL = url.toString();
    execFileSync('npx', ['prisma', 'migrate', 'deploy'], { cwd: path.join(__dirname, '../..'), env: process.env, stdio: 'pipe' });

    resetSource();
    jest.spyOn(TcgcsvHttpClient.prototype as any, 'getJson').mockImplementation(async (...a: any[]) => {
      if (source.down) throw new Error('TCGCSV caído (simulado)');
      const p = String(a[0]);
      if (/\/3\/groups$/.test(p)) return { success: true, errors: [], results: clone(source.groups) };
      const m = /\/3\/(\d+)\/(products|prices)$/.exec(p);
      if (!m) throw new Error(`ruta TCGCSV no prevista: ${p}`);
      return { success: true, errors: [], results: clone(source[m[2] as 'products' | 'prices'][Number(m[1])] ?? []) };
    });
    const real = globalThis.fetch;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: any) => {
      const u = String(input?.url ?? input);
      if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u)) return real(input, init);
      if (u.includes('api.pokemontcg.io')) ptcgCalls += 1;
      throw new Error(`sin internet en la suite: ${u}`);
    });
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    const port = h.app.get<MailPort>(MAIL_PORT) as any;
    for (const k of Object.getOwnPropertyNames(Object.getPrototypeOf(port))) {
      if (k !== 'constructor' && typeof port[k] === 'function') jest.spyOn(port, k).mockImplementation(async (...a: unknown[]) => void mails.push(a));
    }
  });

  afterAll(async () => {
    await h?.close();
    jest.restoreAllMocks();
    if (envSunset === undefined) delete process.env.POKEMONTCG_SUNSET_DATE;
    else process.env.POKEMONTCG_SUNSET_DATE = envSunset;
    process.env.DATABASE_URL = BASE_DB;
    const owner = new PrismaClient({ datasources: { db: { url: BASE_DB } } });
    await owner.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${OWN_DB} WITH (FORCE)`);
    await owner.$disconnect();
  });

  const dial = (key: string, value: unknown) =>
    h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value as never }, update: { valueJson: value as never } });

  /** Catálogo vacío + el set de la era anterior que fija el piso (ME04, de pokemontcg.io, ligado a su grupo). */
  async function baseCatalog(): Promise<void> {
    await h.prisma.$executeRawUnsafe('TRUNCATE "CardSet", "AuditLog" CASCADE');
    await h.prisma.configSetting.deleteMany({ where: { key: { startsWith: 'catalog.' } } });
    await dial('catalog_sync_from_date', '2026/01/01');
    await dial('catalog_source', 'tcgcsv');
    resetSource();
    const f = FIX.floorSet;
    await h.prisma.cardSet.create({
      data: { externalId: f.id, name: f.name, series: f.series, releaseDate: f.releaseDate, printedTotal: f.printedTotal, ptcgoCode: f.ptcgoCode, cardGroupId: f.groupId, cardGroupVia: 'auto', pptSetId: String(f.groupId) },
    });
  }

  /** Un set como lo habría dejado pokemontcg.io (archivo público recortado). */
  async function archiveSet(id: 'me5' | 'me6', groupId?: number): Promise<string> {
    const a = FIX.archive[id];
    const set = await h.prisma.cardSet.create({
      data: { externalId: a.set.id, name: a.set.name, series: a.set.series, releaseDate: a.set.releaseDate, printedTotal: a.set.printedTotal, ptcgoCode: a.set.ptcgoCode, ...(groupId ? { cardGroupId: groupId, cardGroupVia: 'auto', pptSetId: String(groupId) } : {}) },
    });
    const pid = new Map<string, number>();
    if (groupId) for (const p of source.products[groupId]) {
      const n = numberOf(p);
      if (n && (!pid.has(n) || pid.get(n)! > p.productId)) pid.set(n, p.productId);
    }
    await h.prisma.card.createMany({
      data: a.cards.map((c: any) => ({ externalId: c.id, setId: set.id, name: c.name, number: c.number, numberSort: deriveNumberParts(c.number).numberSort, rarity: c.rarity, rarityCanonical: normalizeRarity(c.rarity), supertype: c.supertype, tcgplayerId: pid.has(c.number) ? String(pid.get(c.number)) : null })),
    });
    return set.id;
  }

  const expand = (now = new Date('2027-01-02T12:00:00Z')) => h.app.get(TcgcsvExpansionService).run({ actor: { kind: 'system', job: 'catalog-metadata-sync' }, now });
  const sweep = async () => {
    const svc = h.app.get(CatalogSyncService);
    await svc.syncAll({ actor: { kind: 'system', job: 'catalog-metadata-sync' } });
    await svc.awaitSyncAll(150_000);
    return svc.getSyncStatus();
  };
  const setOf = (gid: number) => h.prisma.cardSet.findUnique({ where: { externalId: `tcgcsv:${gid}` }, include: { sealedGroups: true, cards: { include: { cardProducts: true } } } });
  const counts = async () => ({ sets: await h.prisma.cardSet.count(), cards: await h.prisma.card.count() });

  it('C1: sin me5 ni me6, el barrido diario crea exactamente esas dos expansiones', async () => {
    await baseCatalog();
    const status = await sweep();
    const created = await h.prisma.cardSet.findMany({ where: { tcgcsvKind: 'expansion' }, orderBy: { externalId: 'asc' } });
    // 24461 (Mega Evolution Energies) trae 20 productos numerados pero 16 cartas; 24955 no trae ninguna.
    expect(created.map((s) => s.externalId)).toEqual([`tcgcsv:${ME5}`, `tcgcsv:${ME6}`]);
    expect(status.summary!.expansions!.map((r) => [r.groupId, r.status])).toEqual([[ME5, 'imported'], [ME6, 'imported'], [24955, 'not_released']]);
    // B11: lo de igual o menor piso solo se cuenta: 24461 y 24655 (24451 ya es un set local cuando corre el paso)
    expect(status.summary!.expansionsBelowFloor).toBe(2);
    for (const [gid, id] of [[ME5, 'me5'], [ME6, 'me6']] as const) {
      const a = FIX.archive[id];
      const set = (await setOf(gid))!;
      expect([set.name, set.series === null ? null : set.series, set.releaseDate, set.printedTotal, set.ptcgoCode, set.game]).toEqual(
        [a.set.name, a.set.series, a.set.releaseDate, a.set.printedTotal, a.set.ptcgoCode, 'pokemon'],
      );
      expect(set.sealedGroups.map((g) => [g.tcgplayerGroupId, g.kind])).toEqual([[gid, 'set_main']]);
      expect(set.cards.map((c) => c.number).sort()).toEqual(a.cards.map((c: any) => c.number).sort());
      for (const ref of a.cards) {
        const card = set.cards.find((c) => c.number === ref.number)!;
        expect([ref.number, normalizeMatchText(card.name), card.rarityCanonical, card.supertype]).toEqual([ref.number, normalizeMatchText(ref.name), normalizeRarity(ref.rarity), ref.supertype]);
        const bases = card.cardProducts.filter((p) => p.kind === 'set_base' || p.kind === 'other').map((p) => p.tcgplayerProductId);
        const want = [...new Set(source.prices[gid].filter((r) => bases.includes(r.productId)).map((r) => tcgcsvSubTypeToFinish(r.subTypeName)!))].sort();
        expect([ref.number, [...card.availableFinishes].sort()]).toEqual([ref.number, want]);
      }
      // B9: nace sin precio («Precio pendiente»); lo pone `price-ingest`
      expect(await h.prisma.priceReference.count({ where: { card: { setId: set.id } } })).toBe(0);
      await h.app.get(PriceIngestJobService).run(set.externalId);
      expect(await h.prisma.priceReference.count({ where: { card: { setId: set.id } } })).toBeGreaterThan(0);
    }
    expect(ptcgCalls).toBe(0);
  });

  it('C3: la segunda corrida no crea nada; un grupo que crece de 25 a 60 suma 35 y no borra', async () => {
    await baseCatalog();
    addGroup(24900, 'ME9: Expansión Inventada', '2026-12-01T00:00:00', 25);
    const first = await expand();
    expect(first.find((r) => r.groupId === 24900)).toMatchObject({ status: 'imported', created: 25 });
    const before = await counts();
    expect((await expand()).reduce((n, r) => n + r.created, 0)).toBe(0);
    expect(await counts()).toEqual(before);
    const ids = (await setOf(24900))!.cards.map((c) => c.id).sort();
    source.groups = source.groups.filter((g) => g.groupId !== 24900);
    addGroup(24900, 'ME9: Expansión Inventada', '2026-12-01T00:00:00', 60);
    expect((await expand()).find((r) => r.groupId === 24900)).toMatchObject({ created: 35 });
    const after = (await setOf(24900))!.cards.map((c) => c.id);
    expect(after).toHaveLength(60);
    expect(ids.every((id) => after.includes(id))).toBe(true);
  });

  it('C4: viejo, deck, promo, 19 cartas o salida futura no entran; el día de salida con 20, sí', async () => {
    await baseCatalog();
    onlyFloorGroup();
    addGroup(1000, 'ME: Grupo Viejo', '2027-01-02T00:00:00', 30);
    addGroup(24901, 'ME: Battle Deck Inventado', '2026-12-01T00:00:00', 30);
    addGroup(24902, 'ME: Black Star Promo Inventado', '2026-12-01T00:00:00', 30);
    addGroup(24903, 'ME9: Casi Completa', '2026-12-01T00:00:00', 19);
    addGroup(24904, 'ME10: Futura Inventada', '2027-01-10T00:00:00', 20);
    expect((await expand()).map((r) => [r.groupId, r.status, r.reasons])).toEqual([
      [24901, 'promo_or_supplement', []],
      [24902, 'promo_or_supplement', []],
      [24903, 'too_few_cards', []],
      [24904, 'not_released', ['future']],
    ]);
    expect(await h.prisma.cardSet.count({ where: { tcgcsvKind: 'expansion' } })).toBe(0);
    expect((await expand(new Date('2027-01-10T18:00:00Z'))).filter((r) => r.status === 'imported').map((r) => [r.groupId, r.created])).toEqual([[24904, 20]]);
  });

  it('B5: tope de 3 por corrida, y un grupo que falla no detiene a los demás', async () => {
    await baseCatalog();
    onlyFloorGroup();
    for (const [i, gid] of [24920, 24921, 24922, 24923, 24924].entries()) addGroup(gid, `ME9: Colección ${i}`, '2026-12-01T00:00:00', 20);
    const good = source.products[24920];
    Object.defineProperty(source.products, 24920, { configurable: true, get: () => { throw new Error('grupo roto (simulado)'); } });
    expect((await expand()).map((r) => [r.groupId, r.status])).toEqual([[24920, 'error'], [24921, 'imported'], [24922, 'imported'], [24923, 'imported'], [24924, 'cap']]);
    Object.defineProperty(source.products, 24920, { configurable: true, writable: true, value: good });
    const next = await expand();
    expect(next.filter((r) => r.status === 'imported').map((r) => r.groupId)).toEqual([24920, 24924]);
  });

  it('B4/B5 dudas: sin piso, fecha renovada o contenido a medias ⇒ cuarentena, sin escribir y con una sola anotación', async () => {
    const quarantined = () => h.prisma.auditLog.findMany({ where: { action: 'catalog.tcgcsv_group_quarantined' }, select: { after: true } });
    const run = async (expected: string) => {
      const before = await counts();
      for (let i = 0; i < 2; i += 1) expect((await expand()).map((r) => r.status)).toEqual(['quarantined']);
      expect(await counts()).toEqual(before);
      const rows = await quarantined();
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows[0].after)).toContain(expected);
    };
    // sin ningún groupId conocido no hay piso
    await baseCatalog();
    await h.prisma.cardSet.updateMany({ data: { cardGroupId: null, cardGroupVia: null, pptSetId: null } });
    source.groups = [];
    addGroup(24930, 'ME9: Sin Piso', '2026-12-01T00:00:00', 20);
    await run('no_floor');
    // `publishedOn` renovado (trae hora): no es una fecha de salida
    await baseCatalog();
    onlyFloorGroup();
    addGroup(24931, 'ME9: Renovada', '2026-12-01T13:22:05', 20);
    await run('published_on_renewed');
    // 4 de 20 (nombre+número) iguales a un set de fecha cercana: ni cubierto ni claramente nuevo
    await baseCatalog();
    onlyFloorGroup();
    addGroup(24932, 'ME9: A Medias', '2026-12-01T00:00:00', 20);
    const near = await h.prisma.cardSet.create({ data: { externalId: 'zz8', name: 'Set Cercano', releaseDate: '2026/11/20' } });
    await h.prisma.card.createMany({
      data: source.products[24932].slice(0, 4).map((p, i) => ({ externalId: `zz8-${i + 1}`, setId: near.id, name: p.name, number: String(i + 1) })),
    });
    await run('content');
  });

  it('B4: el import manual de un grupo ya cubierto responde 409 y no escribe', async () => {
    await baseCatalog();
    await h.prisma.cardSet.create({ data: { externalId: 'mep', name: 'Mega Evolution Black Star Promos' } });
    const before = await counts();
    const res = await h.api<any>('POST', '/admin/catalog/import-tcgcsv-set', { token: admin, json: { groupId: 24451 } });
    expect([res.status, res.body?.error?.code ?? res.body?.code]).toEqual([409, 'TCGCSV_GROUP_COVERED']);
    expect(await counts()).toEqual(before);
  });

  it('C2: con me5 y me6 ya cargados (ligados o sin ligar) no se crea ni un set ni una carta', async () => {
    for (const linked of [true, false]) {
      await baseCatalog();
      await archiveSet('me5', linked ? ME5 : undefined);
      await archiveSet('me6', linked ? ME6 : undefined);
      const before = await counts();
      const rows = await expand();
      // 24955 (aún sin salir) es el único renglón que no es «ya lo tienes»
      expect(rows.filter((r) => r.status !== 'covered').map((r) => [r.groupId, r.status])).toEqual([[24955, 'not_released']]);
      expect(await counts()).toEqual(before);
    }
  });

  it('C5: en pokemontcg_first, un set de pokemontcg.io equivalente a una expansión ya importada no se crea', async () => {
    await baseCatalog();
    await expand();
    await dial('catalog_source', 'pokemontcg_first');
    const svc = h.app.get(CatalogSyncService) as any;
    const before = await counts();
    const a = FIX.archive.me5;
    const out = await svc.importSet({ id: a.set.id, name: a.set.name, series: a.set.series, releaseDate: a.set.releaseDate, printedTotal: a.set.printedTotal, total: a.cards.length, ptcgoCode: a.set.ptcgoCode });
    expect(out).toMatchObject({ outcome: 'noop', cardsUpserted: 0 });
    expect(await counts()).toEqual(before);
  });

  it('C6: con pokemontcg.io apagado, ningún camino lo llama, nada falla por eso y no sale ningún correo', async () => {
    await baseCatalog();
    process.env.POKEMONTCG_SUNSET_DATE = '2020-01-01';
    await dial('catalog_source', 'pokemontcg_first');
    await archiveSet('me5', ME5);
    ptcgCalls = 0;
    mails.length = 0;
    const svc = h.app.get(CatalogSyncService);
    const state = h.app.get(CatalogAutoStateService);
    const status = await sweep();
    expect(status.summary!.setsFailed).toBe(0);
    expect(await state.getLastSuccessAt()).not.toBeNull();
    await svc.sync('me4');
    await svc.sync(undefined, '2026/01/01');
    await svc.backfill(5);
    await svc.remoteSets();
    await h.app.get(CatalogImageRepairService).run('manual');
    await h.app.get(SetPriceSyncJobService).run();
    await h.app.get(PriceIngestJobService).run('me5');
    await h.app.get(CatalogContentKeyBackfillService).run();
    const imp = await h.api('POST', '/admin/catalog/import-tcgcsv-set', { token: admin, json: { groupId: 24451 } });
    expect(imp.status).toBe(200);
    expect(ptcgCalls).toBe(0);
    expect(mails).toEqual([]);
    delete process.env.POKEMONTCG_SUNSET_DATE;
  });

  it('C7: TCGCSV caído no escribe nada, cuenta como error y avisa solo pasadas 48 h', async () => {
    await baseCatalog();
    await sweep();
    const state = h.app.get(CatalogAutoStateService);
    const ok = (await state.getLastSuccessAt())!;
    const before = await counts();
    source.down = true;
    mails.length = 0;
    await expect(sweep()).rejects.toThrow(/termino con errores/);
    expect(await counts()).toEqual(before);
    expect(await state.getLastSuccessAt()).toBe(ok);
    const alert = h.app.get(CatalogStaleAlertService);
    expect(await alert.check(new Date(Date.parse(ok) + 47 * 3_600_000))).toBe('fresh');
    expect(mails).toEqual([]);
    await h.prisma.user.updateMany({ where: { email: E2E_USERS.admin.email }, data: { isOwner: true, emailVerified: true } });
    expect(await alert.check(new Date(Date.parse(ok) + 49 * 3_600_000))).toBe('sent');
    expect(mails.length).toBeGreaterThan(0);
  });

  it('C8: la expansión nueva funciona como cualquier set (y no es destino de promo)', async () => {
    await baseCatalog();
    await expand();
    const me6 = (await setOf(ME6))!;
    const me5 = (await setOf(ME5))!;
    // portada: la más reciente
    expect((await h.app.get(SetValueService).resolveFeaturedSet())!.id).toBe(me6.id);
    // Master Set y filtros por set, por fecha
    const master = await h.api<any>('GET', '/admin/inventory/master-sets', { token: admin });
    expect(master.status).toBe(200);
    expect(master.text).toContain(me5.id);
    const sets = await h.api<any>('GET', '/buylist/sets');
    const names: string[] = (sets.body.data ?? sets.body).map((x: any) => x.name);
    expect(names.slice(0, 2)).toEqual(['Delta Reign', 'Pitch Black']);
    // buscador por «número/total» y pegar lista
    const card = me5.cards.find((c) => c.number === '4')!;
    const found = await h.api<any>('GET', `/buylist/cards?q=${encodeURIComponent('4/84')}`);
    expect(found.text).toContain(card.id);
    const pasted = await h.api<any>('POST', '/decks-meta/paste', { json: { text: `1 ${card.name} PBL 4` } });
    expect(pasted.text).toContain(card.id);
    // autoenlace: es un set intentable; un set de promos `tcgcsv:` no
    expect(untryableReason(me5)).toBeNull();
    expect(untryableReason({ name: 'x', externalId: 'tcgcsv:1', tcgcsvKind: 'promo' })).toBe('tcgcsv_source');
    // no es set de promos: es DESTINO de liga para una promo con el mismo contenido
    const promo = await h.prisma.cardSet.create({ data: { externalId: 'tcgcsv:99999', name: 'Promos Inventadas', tcgcsvKind: 'promo' } });
    const pc = await h.prisma.card.create({ data: { externalId: 'tcgcsv:1-promo', setId: promo.id, name: card.name, number: '1', contentKey: card.contentKey } });
    await h.app.get(PromoCollectionLinkService).recompute();
    expect((await h.prisma.promoCollectionLink.findUnique({ where: { promoCardId: pc.id } }))?.expansionSetId).toBe(me5.id);
    // resolver y barrido diario de precios recorren la expansión
    const res = await h.app.get(CardProductResolverService).resolveCardProductsForSet(me5.id);
    expect(res).not.toBeNull();
    await h.prisma.priceReference.deleteMany({ where: { card: { setId: me5.id } } });
    await h.app.get(PriceIngestJobService).run(me5.externalId);
    expect(await h.prisma.priceReference.count({ where: { card: { setId: me5.id } } })).toBeGreaterThan(0);
  });

  it('B7: el panel trata la expansión como cualquier set (sync, refresh-variants, cartas por confirmar) y el set de promos no', async () => {
    await baseCatalog();
    await expand();
    const me5 = (await setOf(ME5))!;
    // sincronizar UNA colección `tcgcsv:` desde el panel (el límite por set ya no la rechaza por el «:»)
    for (const url of ['/admin/catalog/sync', '/admin/catalog/refresh-variants']) {
      const res = await h.api('POST', url, { token: admin, json: { setId: me5.externalId } });
      expect([url, res.status < 300]).toEqual([url, true]);
    }
    // una carta que perdió su enlace y cuyo nombre no casa queda para confirmar a mano
    const card = me5.cards.find((c) => c.number === '5')!;
    await h.prisma.priceReference.deleteMany({ where: { cardId: card.id } });
    await h.prisma.cardProduct.deleteMany({ where: { cardId: card.id } });
    await h.prisma.card.update({ where: { id: card.id }, data: { tcgplayerId: null, name: 'Nombre Que No Casa' } });
    const list = () => h.api<any>('GET', `/admin/catalog/link-exceptions/${me5.id}/cards`, { token: admin });
    expect((await list()).body.items.map((i: any) => i.cardId)).toEqual([card.id]);
    await h.prisma.cardSet.update({ where: { id: me5.id }, data: { tcgcsvKind: 'promo' } });
    expect((await list()).body.items).toEqual([]);
  });

  it('B3: un `publishedOn` renovado no es fecha de salida (promos y expansiones): no se escribe y el set nunca queda primero', async () => {
    await baseCatalog();
    await expand();
    // TCGplayer re-fecha grupos viejos a «hoy» (con hora); la marca cambia en cada corrida diaria
    const renew = (gid: number, stamp: string) => void (source.groups.find((g) => g.groupId === gid)!.publishedOn = stamp);
    const importPromo = () => h.api('POST', '/admin/catalog/import-tcgcsv-set', { token: admin, json: { groupId: 24451 } });
    renew(24451, '2099-01-01T20:00:05.7186154');
    expect((await importPromo()).status).toBe(200);
    expect((await setOf(24451))!.releaseDate).toBeNull();
    const before = (await setOf(ME6))!.releaseDate;
    renew(ME6, '2099-01-02T20:00:05.7186154');
    await expand();
    await importPromo();
    expect((await setOf(ME6))!.releaseDate).toBe(before);
    expect((await setOf(24451))!.releaseDate).toBeNull();
    // consumidores de la fecha vacía: nada se cae y el set sin fecha va al final
    const promo = (await setOf(24451))!;
    for (const url of ['/buylist/sets', '/catalog/sets', '/admin/catalog/remote-sets', '/admin/inventory/master-sets']) {
      const res = await h.api<any>('GET', url, { token: admin });
      expect([url, res.status]).toEqual([url, 200]);
    }
    const names = async (url: string): Promise<string[]> => {
      const res = await h.api<any>('GET', url, { token: admin });
      return (res.body.data ?? res.body).map((x: any) => x.name);
    };
    expect((await names('/buylist/sets')).slice(-1)).toEqual([promo.name]);
    // remote-sets no lista sets de promos; la portada cae en la expansión más reciente, no en el set sin fecha
    expect(await names('/admin/catalog/remote-sets')).not.toContain(promo.name);
    expect((await h.app.get(SetValueService).resolveFeaturedSet())!.id).toBe((await setOf(ME6))!.id);
    // identidad (ventana de ±90 días) con un set sin fecha en la base: sigue evaluando
    addGroup(24920, 'ME9: Despues Sin Fecha', '2026-12-01T00:00:00', 20, 'despues');
    await expand();
    expect(await setOf(24920)).not.toBeNull();
    // una fecha buena ya guardada no se borra cuando la fuente la renueva
    await h.prisma.cardSet.update({ where: { id: promo.id }, data: { releaseDate: '2026/01/01' } });
    await importPromo();
    expect((await setOf(24451))!.releaseDate).toBe('2026/01/01');
  });

  it('C9: dos cartas iguales salvo el origen reciben el mismo precio, cotización, tope y revisión', async () => {
    await baseCatalog();
    addGroup(24910, 'ME9: Gemela Nueva', '2026-12-01T00:00:00', 20, 'gemela');
    addGroup(24911, 'ME: Gemela Vieja', '2026-12-01T00:00:00', 0);
    // mismas cartas y mismas entradas de precio, otros productId; el grupo viejo queda por debajo del piso para el import
    source.groups = source.groups.filter((g) => g.groupId !== 24911);
    source.groups.push({ groupId: 100, name: 'ME: Gemela Vieja', abbreviation: null, publishedOn: '2026-12-01T00:00:00' });
    source.products[100] = source.products[24910].map((p, i) => ({ ...clone(p), productId: 100_000 + i }));
    const priceBoth = (usd: number) => {
      for (const g of [24910, 100]) source.prices[g] = source.products[g].map((p) => ({ productId: p.productId, subTypeName: 'Normal', marketPrice: usd }));
    };
    priceBoth(10);
    // carta «de pokemontcg.io»: existe antes, la precia el mismo resolver
    const old = await h.prisma.cardSet.create({ data: { externalId: 'zz9', name: 'Gemela Previa', series: 'Mega Evolution', releaseDate: '2020/01/01', cardGroupId: 100, cardGroupVia: 'auto', pptSetId: '100' } });
    const oldCard = await h.prisma.card.create({ data: { externalId: 'zz9-1', setId: old.id, name: 'Carta Inventada gemela AA', number: '1', rarity: 'Common', rarityCanonical: normalizeRarity('Common'), supertype: 'Pokémon' } });
    const resolver = h.app.get(CardProductResolverService);
    await resolver.resolveCardProductsForSet(old.id);
    await h.app.get(PriceIngestJobService).run('zz9');
    const snapshot = () => h.prisma.priceReference.findMany({ where: { cardId: oldCard.id }, select: { id: true, priceMxnCents: true, finish: true, source: true }, orderBy: { id: 'asc' } });
    const previous = await snapshot();
    expect(previous.length).toBeGreaterThan(0);

    // corrida de expansiones: nace la gemela y NINGÚN precio previo cambia
    await expand();
    const fresh = (await setOf(24910))!;
    const newCard = fresh.cards.find((c) => c.number === '1')!;
    expect(await snapshot()).toEqual(previous);

    await h.app.get(PriceIngestJobService).run(fresh.externalId);
    const pieces: Record<string, string> = {};
    for (const [k, cardId] of [['old', oldCard.id], ['new', newCard.id]] as const) {
      const piece = await h.prisma.inventoryItem.create({ data: { folio: `MC-${k}`, cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal', ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 100 } });
      pieces[k] = piece.id;
    }
    const measure = async (k: 'old' | 'new') => {
      const cardId = k === 'old' ? oldCard.id : newCard.id;
      const listing = await h.api<any>('GET', `/catalog/listings/${pieces[k]}`);
      const quote = await h.api<any>('POST', '/buylist/quote', { json: { cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal' } });
      const refs = await h.prisma.priceReference.findMany({ where: { cardId }, select: { priceMxnCents: true, priceUsdCents: true, finish: true, source: true, refKind: true, isManualOverride: true }, orderBy: [{ capturedDate: 'asc' }, { finish: 'asc' }, { source: 'asc' }] });
      const cases = await h.prisma.priceReviewCase.findMany({ where: { cardId }, select: { axis: true, status: true, finish: true, proposedMxnCents: true, baselineMxnCents: true, jumpFactorMilli: true }, orderBy: [{ axis: 'asc' }, { finish: 'asc' }] });
      const strip = (b: any) => { const { cardId: _c, productId: _p, ...rest } = b ?? {}; return rest; };
      return { sale: [listing.status, listing.body?.displayPriceCents ?? null], quote: [quote.status, strip(quote.body)], refs, cases };
    };
    const ingest = h.app.get(PriceIngestJobService);
    // primer precio (sin referencia previa)
    const first = [await measure('old'), await measure('new')];
    expect(first[1]).toEqual(first[0]);
    expect(first[0].sale[1]).toEqual(expect.any(Number));
    // salto anómalo ×300 contra la referencia de AYER (la de hoy se sobreescribiría sin base contra la cual medir)
    await h.prisma.priceReference.updateMany({ where: { cardId: { in: [oldCard.id, newCard.id] } }, data: { capturedDate: new Date(Date.now() - 86_400_000) } });
    priceBoth(3000);
    await ingest.run(old.externalId);
    await ingest.run(fresh.externalId);
    const second = [await measure('old'), await measure('new')];

    expect(second[1]).toEqual(second[0]);
  });

  it('C10: la migración deja `game=pokemon` y el catálogo público no expone ni cambia por los campos nuevos', async () => {
    await baseCatalog();
    await archiveSet('me5', ME5);
    expect((await h.prisma.cardSet.findMany()).every((s) => s.game === 'pokemon')).toBe(true);
    const sql = fs.readFileSync(path.join(__dirname, '../../prisma/migrations/20270131000000_cardset_game_tcgcsv_kind/migration.sql'), 'utf8');
    expect(sql).not.toMatch(/\b(DROP|DELETE|TRUNCATE)\b/i);
    const card = await h.prisma.card.findFirstOrThrow({ where: { number: '4' } });
    await h.prisma.inventoryItem.create({ data: { folio: 'MC-c10', cardId: card.id, productType: 'raw', rawCondition: 'NM', finish: 'normal', ownerType: 'platform', status: 'listed', listPriceCents: 1000, acquisitionType: 'compra', acquisitionCostCents: 100 } });
    for (const url of ['/catalog/sets', '/catalog/cards', '/catalog/facets', '/buylist/sets']) {
      const res = await h.api('GET', url);
      expect([url, res.status]).toEqual([url, 200]);
      expect(res.text).toContain('Pitch Black');
      expect(res.text).not.toMatch(/"(game|tcgcsvKind)"/);
    }
  });

  /** Cartas de una promo vieja (set de pokemontcg.io de `PTCG_PROMO_GROUPS`) y su grupo de TCGCSV. */
  const OLD_PROMO = 22872;
  async function oldPromoSet(): Promise<string> {
    const set = await h.prisma.cardSet.create({ data: { externalId: 'svp', name: 'Promos Viejas Inventadas', releaseDate: '2023/01/01' } });
    await h.prisma.card.createMany({ data: [1, 2].map((n) => ({ externalId: `svp-${n}`, setId: set.id, name: `Carta Vieja ${letters(n)}`, number: String(n) })) });
    source.groups.push({ groupId: OLD_PROMO, name: 'SV: Promos Viejas', abbreviation: null, publishedOn: '2023-01-01T00:00:00' });
    source.products[OLD_PROMO] = [1, 2].map((n) => ({ productId: 7_000_000 + n, name: `Carta Vieja ${letters(n)}`, extendedData: [{ name: 'Number', value: `00${n}` }] }));
    source.prices[OLD_PROMO] = source.products[OLD_PROMO].map((p) => ({ productId: p.productId, subTypeName: 'Holofoil', marketPrice: 2 }));
    return set.id;
  }

  /** Todos los caminos de CATÁLOGO de la lista de B9. */
  async function everyCatalogPath(externalIds: string[]): Promise<void> {
    const svc = h.app.get(CatalogSyncService);
    await sweep();
    await svc.sync(undefined, '2026/01/01');
    await svc.backfill(5);
    for (const setId of externalIds) {
      await svc.sync(setId);
      const res = await h.api<any>('POST', '/admin/catalog/refresh-variants', { token: admin, json: { setId } });
      expect([setId, res.status < 300, res.body.pricesUpserted]).toEqual([setId, true, 0]);
    }
    await svc.refreshVariantsAll();
    while (svc.getRefreshVariantsAllStatus().running) await new Promise((r) => setTimeout(r, 50));
    expect((await h.api('POST', '/admin/catalog/import-tcgcsv-set', { token: admin, json: { groupId: 24451 } })).status).toBe(200);
  }

  it('C11: ningún camino de catálogo escribe un precio (ni el primero ni un salto); `price-ingest` sí, con cualquier dial', async () => {
    process.env.POKEMONTCG_SUNSET_DATE = '2099-01-01';
    await baseCatalog();
    await oldPromoSet();
    await archiveSet('me5', ME5);
    const ids = ['me5', `tcgcsv:${ME6}`, 'tcgcsv:24451', 'svp'];
    await expand();
    expect((await h.api('POST', '/admin/catalog/import-tcgcsv-set', { token: admin, json: { groupId: 24451 } })).status).toBe(200);
    await everyCatalogPath(ids);
    for (const externalId of ids) {
      // ligado (estructura) sí; precio no
      expect([externalId, await h.prisma.cardProduct.count({ where: { card: { set: { externalId } } } })]).not.toEqual([externalId, 0]);
    }
    expect(await h.prisma.priceReference.count()).toBe(0);

    // con otro dial, los sets `tcgcsv:` y las promos viejas igual reciben precio
    await dial('price_provider', 'pokemontcg_io');
    const ingest = h.app.get(PriceIngestJobService);
    const priced = (externalId: string) => h.prisma.priceReference.count({ where: { card: { set: { externalId } }, source: 'tcgcsv_singles' } });
    for (const externalId of ids.slice(1)) {
      await ingest.run(externalId);
      expect([externalId, (await priced(externalId)) > 0]).toEqual([externalId, true]);
    }
    await dial('price_provider', 'tcgcsv_singles');
    await ingest.run('me5');
    expect(await priced('me5')).toBeGreaterThan(0);

    // salto ×300 en la fuente: el catálogo no lo escribe; `price-ingest` sí, y abre caso
    await h.prisma.priceReference.updateMany({ data: { capturedDate: new Date(Date.now() - 86_400_000) } });
    for (const rows of Object.values(source.prices)) for (const r of rows) r.marketPrice = 3000;
    const snapshot = () => h.prisma.priceReference.findMany({ orderBy: { id: 'asc' }, select: { id: true, priceMxnCents: true, capturedDate: true } });
    const before = await snapshot();
    await everyCatalogPath(ids);
    expect(await snapshot()).toEqual(before);
    for (const externalId of ids) await ingest.run(externalId);
    for (const externalId of ids) {
      expect([externalId, (await h.prisma.priceReference.count({ where: { card: { set: { externalId } }, priceMxnCents: { gt: 1_000_000 } } })) > 0]).toEqual([externalId, true]);
    }
    delete process.env.POKEMONTCG_SUNSET_DATE;
  });

  it('C12: un producto cuya carta es de otro set no se mueve, ni se borra, ni se precia; el resto entra', async () => {
    await baseCatalog();
    await oldPromoSet();
    const me5 = await archiveSet('me5', ME5);
    const other = await h.prisma.cardSet.create({ data: { externalId: 'zz7', name: 'Set Ajeno', releaseDate: '2019/01/01' } });
    // el grupo de promos con 10 cartas: un solo producto ajeno no lo da por «cubierto» (B4 I2 < 30 %)
    source.groups = source.groups.filter((g) => g.groupId !== 24451);
    addGroup(24451, 'ME: Mega Evolution Promo', '2026-01-01T00:00:00', 10, 'semilla');
    const numbered = (gid: number) => source.products[gid].filter((p) => numberOf(p)).sort((a, b) => a.productId - b.productId);
    const foreignIds = [
      numbered(ME5)[0].productId as number, // resolver general
      source.products[OLD_PROMO][0].productId as number, // promos viejas (plan)
      7_999_999, // promos viejas (sobrante del grupo)
      source.products[24451][0].productId as number, // importador de promos
      numbered(ME6)[0].productId as number, // importador de expansiones
    ];
    for (const [i, pid] of foreignIds.entries()) {
      const card = await h.prisma.card.create({ data: { externalId: `zz7-${i}`, setId: other.id, name: `Carta Ajena ${letters(i)}`, number: String(i + 1) } });
      const cp = await h.prisma.cardProduct.create({ data: { cardId: card.id, tcgplayerProductId: pid, kind: 'set_base', name: 'Producto Ajeno', finishes: ['normal'], sourceGroupId: pid === 7_999_999 ? OLD_PROMO : null } });
      await h.prisma.priceReference.create({ data: { cardId: card.id, cardProductId: cp.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'tcgcsv_singles', priceMxnCents: 12345, capturedDate: new Date('2026-12-01') } });
    }
    const snapshot = async () => ({
      products: await h.prisma.cardProduct.findMany({ where: { card: { setId: other.id } }, orderBy: { tcgplayerProductId: 'asc' } }),
      prices: await h.prisma.priceReference.findMany({ where: { card: { setId: other.id } }, orderBy: { id: 'asc' } }),
    });
    const before = await snapshot();

    const general = await h.app.get(CardProductResolverService).resolveCardProductsForSet(me5);
    expect(general!.reasonCounts!.foreign_product).toBe(1);
    expect(general!.joined).toBe(FIX.archive.me5.cards.length - 1);

    const svp = await h.api<any>('POST', '/admin/catalog/refresh-variants', { token: admin, json: { setId: 'svp' } });
    expect(svp.body.promoSkipped.filter((x: any) => x.reason === 'foreign_product')).toHaveLength(2);
    expect(svp.body.cardProductsUpserted).toBe(1);

    const imp = await h.api<any>('POST', '/admin/catalog/import-tcgcsv-set', { token: admin, json: { groupId: 24451 } });
    expect(imp.status).toBe(200);
    expect(imp.body.skipped.map((x: any) => [x.productId, x.reason])).toEqual([[foreignIds[3], 'foreign_product']]);
    expect(imp.body.created).toBe(9);

    // me5 fuera para que las expansiones nuevas entren
    await expand();
    const me6 = (await setOf(ME6))!;
    expect(me6.cards.length).toBe(FIX.archive.me6.cards.length - 1);
    const audit = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'catalog.tcgcsv_import', entityId: me6.id } });
    expect((audit.after as any).skipped).toEqual([{ productId: foreignIds[4], reason: 'foreign_product' }]);

    expect(await snapshot()).toEqual(before);
  });

  it('C17: el tope de 3 no lo gastan las colecciones que no escriben nada', async () => {
    await baseCatalog();
    onlyFloorGroup();
    for (const [i, gid] of [24920, 24921, 24922, 24923].entries()) addGroup(gid, `ME9: Colección ${i}`, '2026-12-01T00:00:00', 20);
    // tres grupos en los que TODOS los productos se omiten (número fuera de tope: nada que escribir) y uno bueno detrás
    for (const gid of [24920, 24921, 24922]) source.products[gid].forEach((p, i) => void (p.extendedData[0].value = `NUMERO-DEMASIADO-LARGO-${i}`));
    const rows = await expand();
    // §MOTOR-CARTAS B6: sin ninguna carta importable es cuarentena (dato de la fuente), no error
    expect(rows.map((r) => [r.groupId, r.status])).toEqual([[24920, 'quarantined'], [24921, 'quarantined'], [24922, 'quarantined'], [24923, 'imported']]);
    expect(await h.prisma.cardSet.count({ where: { tcgcsvKind: 'expansion' } })).toBe(1);
  });

  it('C17: dato dudoso: se omite por producto; sobre lo existente no pisan nombre vacío, con etiquetas ni rareza desconocida', async () => {
    await baseCatalog();
    onlyFloorGroup();
    addGroup(24940, 'ME9: Dudosa', '2026-12-01T00:00:00', 24);
    const ps = source.products[24940];
    const ext = (p: any, name: string, value: string) => void (p.extendedData.find((e: any) => e.name === name).value = value);
    ext(ps[20], 'Number', '99999999999999/100');
    ps[21].name = 'Con\u0000Nulo';
    ext(ps[22], 'Number', '023/99999999999999999999');
    ps[23].productId = 99_999_999_999;
    const first = await expand();
    expect(first).toEqual([{ groupId: 24940, name: 'ME9: Dudosa', status: 'imported', reasons: [], created: 21, updated: 0 }]);
    const set = (await setOf(24940))!;
    expect([set.printedTotal, set.cards.length]).toEqual([100, 21]);
    const audit = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'catalog.tcgcsv_import', entityId: set.id } });
    expect((audit.after as any).skipped.map((x: any) => x.reason).sort()).toEqual(['invalid_text', 'number_out_of_range']);

    const card = (n: string) => h.prisma.card.findFirstOrThrow({ where: { setId: set.id, number: n } });
    const before = [await card('1'), await card('2'), await card('3')].map((c) => [c.name, c.rarity, c.rarityCanonical]);
    ps[0].name = '   ';
    ps[1].name = '<img src=x> Carta';
    ext(ps[2], 'Rarity', 'Rareza Que No Existe');
    await expand();
    expect([await card('1'), await card('2'), await card('3')].map((c) => [c.name, c.rarity, c.rarityCanonical])).toEqual(before);
    ext(ps[2], 'Rarity', 'Ultra Rare');
    await expand();
    expect((await card('3')).rarity).toBe('Ultra Rare');
    // el nombre del set tampoco lo pisa uno con etiquetas
    source.groups[source.groups.length - 1].name = 'ME9: <b>Dudosa</b>';
    await expand();
    expect((await setOf(24940))!.name).toBe('Dudosa');
  });

  const NOW_RUN = new Date('2027-01-02T12:00:00Z');
  const discover = () => h.app.get(TcgcsvGroupDiscoveryService).discover(NOW_RUN);
  const expansionsCreated = async () =>
    (await h.prisma.cardSet.findMany({ where: { tcgcsvKind: 'expansion' }, orderBy: { externalId: 'asc' } })).map((s) => s.externalId);

  /** El set del piso sin NINGUNA liga guardada; cada caso de C13 le pone una sola. */
  async function unlinkedFloor(name = FIX.floorSet.name): Promise<{ id: string }> {
    await baseCatalog();
    return h.prisma.cardSet.update({
      where: { externalId: FIX.floorSet.id },
      data: { name, cardGroupId: null, cardGroupVia: null, tcgcsvGroupId: null, pptSetId: null },
    });
  }
  const floorCard = (setId: string, over: Record<string, unknown> = {}) =>
    h.prisma.card.create({ data: { externalId: 'me4-1', setId, name: 'Carta del Piso', number: '1', ...over } });
  const FLOOR = FIX.floorSet.groupId as number;

  const FLOOR_PATHS: [string, (setId: string) => Promise<unknown>, string?][] = [
    ['tcgcsvGroupId', (id) => h.prisma.cardSet.update({ where: { id }, data: { tcgcsvGroupId: FLOOR } }), 'Nombre Sin Grupo'],
    ['pptSetId', (id) => h.prisma.cardSet.update({ where: { id }, data: { pptSetId: String(FLOOR) } }), 'Nombre Sin Grupo'],
    ['grupo de sellado set_main', (id) => h.prisma.sealedSetGroup.create({ data: { setId: id, tcgplayerGroupId: FLOOR, kind: 'set_main' } }), 'Nombre Sin Grupo'],
    [
      'CardProduct.sourceGroupId',
      async (id) => {
        const card = await floorCard(id);
        await h.prisma.cardProduct.create({ data: { cardId: card.id, tcgplayerProductId: 7_000_001, name: 'Carta del Piso', kind: 'set_base', sourceGroupId: FLOOR } });
      },
      'Nombre Sin Grupo',
    ],
    ['SealedProduct.tcgplayerGroupId', (id) => h.prisma.sealedProduct.create({ data: { setId: id, tcgplayerProductId: 7_000_002, tcgplayerGroupId: FLOOR, name: 'Caja Inventada', subtype: 'etb' } }), 'Nombre Sin Grupo'],
    ['solo el nombre', async () => undefined, FIX.floorSet.name],
    [
      'solo los productos ya ligados',
      async (id) => {
        source.products[FLOOR] = [{ productId: 7_000_003, name: 'Carta del Piso', extendedData: [{ name: 'Number', value: '001/086' }] }];
        await floorCard(id, { tcgplayerId: '7000003' });
      },
      'Nombre Sin Grupo',
    ],
  ];

  it.each(FLOOR_PATHS)('C13: el piso sale solo por «%s» y entran me5 y me6', async (_via, link, name) => {
    const set = await unlinkedFloor(name);
    await link(set.id);
    await expand();
    expect(await expansionsCreated()).toEqual([`tcgcsv:${ME5}`, `tcgcsv:${ME6}`]);
  });

  it('C13: sin ninguna vía ⇒ no_floor y cero sets', async () => {
    await unlinkedFloor('Nombre Sin Grupo');
    const rows = await expand();
    const held = rows.filter((r) => r.status === 'quarantined');
    expect(held.map((r) => [r.groupId, r.reasons])).toEqual([[ME5, ['no_floor']], [ME6, ['no_floor']]]);
    const audits = await h.prisma.auditLog.findMany({ where: { action: 'catalog.tcgcsv_group_quarantined' }, select: { after: true } });
    expect(audits).toHaveLength(held.length);
    expect(audits.every((a) => JSON.stringify(a.after).includes('no_floor'))).toBe(true);
    expect(await expansionsCreated()).toEqual([]);
  });

  it('C14: el mismo nombre solo cubre con fecha cercana; un set local sin fecha deja la duda en cuarentena', async () => {
    const run = async (releaseDate: string | null) => {
      await baseCatalog();
      onlyFloorGroup();
      addGroup(24950, 'ME9: Evolutions', '2027-01-01T00:00:00', 20);
      await h.prisma.cardSet.create({ data: { externalId: 'xy12', name: 'Evolutions', series: 'XY', releaseDate } });
      return (await expand()).map((r) => [r.groupId, r.status]);
    };
    expect(await run('2016/11/02')).toEqual([[24950, 'imported']]);
    expect(await run('2026/12/02')).toEqual([[24950, 'covered']]);
    expect(await expansionsCreated()).toEqual([]);
    expect(await run(null)).toEqual([[24950, 'quarantined']]);
    const audit = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'catalog.tcgcsv_group_quarantined' }, select: { after: true } });
    expect(JSON.stringify(audit.after)).toContain('name_match_undated');
    expect(await expansionsCreated()).toEqual([]);
  });

  it('C16: el descubrimiento no crea promos en o por debajo del piso; una por encima sí, y sin piso ninguna', async () => {
    await baseCatalog();
    onlyFloorGroup();
    source.groups = [];
    addGroup(1453, 'Inventada Vieja Promos', '2026-01-01T00:00:00', 25);
    addGroup(FLOOR, 'Inventada Del Piso Promos', '2026-05-22T00:00:00', 25);
    addGroup(24960, 'Inventada Nueva Promos', '2026-01-01T00:00:00', 25);
    expect((await discover()).eligible.map((g) => g.groupId)).toEqual([24960]);
    await h.prisma.cardSet.updateMany({ data: { cardGroupId: null, cardGroupVia: null, pptSetId: null } });
    const noFloor = await discover();
    expect(noFloor.eligible).toEqual([]);
    expect(noFloor.quarantined.map((g) => g.reasons)).toContainEqual(['no_floor']);
  });

  it('C16: en pokemontcg_first, publicar el equivalente de un set de promos `tcgcsv:` (con o sin fecha) no crea nada', async () => {
    const svc = h.app.get(CatalogSyncService) as any;
    for (const releaseDate of ['2026/12/01', null]) {
      await baseCatalog();
      await h.prisma.cardSet.create({ data: { externalId: 'tcgcsv:24960', name: 'Inventada Nueva Promos', tcgcsvKind: 'promo', releaseDate } });
      await dial('catalog_source', 'pokemontcg_first');
      const before = await counts();
      const out = await svc.importSet({ id: 'zz9', name: 'Inventada Nueva Promos', series: 'Otra', releaseDate: '2026/12/10', printedTotal: 25, total: 25, ptcgoCode: null });
      expect([releaseDate, out.outcome, out.cardsUpserted]).toEqual([releaseDate, 'noop', 0]);
      expect(await counts()).toEqual(before);
    }
  });

  it('C17: una expansión renombrada «… Promos» sigue siendo expansión, crece, y el importador de promos la rechaza', async () => {
    await baseCatalog();
    onlyFloorGroup();
    addGroup(24970, 'ME9: Renombrada', '2026-12-01T00:00:00', 20);
    await expand();
    onlyFloorGroup();
    addGroup(24970, 'ME9: Renombrada Black Star Promos', '2026-12-01T00:00:00', 30, 'ME9: Renombrada');
    await expand();
    await discover();
    // la ruta HTTP solo admite la semilla; el camino que puede alcanzar a una expansión es el del barrido
    const attempt = h.app.get(TcgcsvSetImportService).importGroup(24970, { kind: 'system', job: 'catalog-metadata-sync' }, { discovered: { name: 'ME9: Renombrada Black Star Promos' } });
    await expect(attempt).rejects.toMatchObject({ code: 'TCGCSV_GROUP_COVERED', details: { reasons: ['set_is_expansion'] }, status: 409 });
    const set = (await setOf(24970))!;
    expect([set.tcgcsvKind, set.cards.length]).toEqual(['expansion', 30]);
  });

  const SUBJECT = 'TCG HUNT: una colección nueva no ha entrado a tu tienda';
  const day = (d: number) => new Date(`2026-12-${String(d).padStart(2, '0')}T18:00:00Z`);
  const watch = (d: number) => h.app.get(CatalogStaleAlertService).checkPendingExpansions(day(d));
  const pendingMails = () => (mails as any[][]).map((a) => a[0]).filter((m) => m.subject === SUBJECT);
  const panel = async () => (await h.api<any>('GET', '/admin/catalog/sync-status', { token: admin })).body.expansionsPending as any[];

  /** Un grupo (salida 10-dic) que no entra por el motivo pedido; devuelve cómo destrabarlo para que entre. */
  const STUCK: [string, string, () => Promise<() => Promise<void>>][] = [
    [
      'too_few_cards',
      'la fuente aún trae menos de 20 cartas',
      async () => {
        addGroup(24980, 'ME9: Atorada', '2026-12-10T00:00:00', 5);
        return async () => {
          onlyFloorGroup();
          addGroup(24980, 'ME9: Atorada', '2026-12-10T00:00:00', 25);
        };
      },
    ],
    [
      'quarantined',
      'se parece a una colección que ya tienes y preferimos no duplicarla',
      async () => {
        addGroup(24980, 'ME9: Atorada', '2026-12-10T00:00:00', 25);
        await h.prisma.cardSet.create({ data: { externalId: 'zz7', name: 'Atorada', releaseDate: null } });
        return async () => void (await h.prisma.cardSet.delete({ where: { externalId: 'zz7' } }));
      },
    ],
    [
      'no_floor',
      'no pudimos confirmar que sea nueva',
      async () => {
        const floorGroup = source.groups.find((g) => g.groupId === FLOOR)!;
        source.groups = [];
        addGroup(24980, 'ME9: Atorada', '2026-12-10T00:00:00', 25);
        const floor = await h.prisma.cardSet.update({ where: { externalId: FIX.floorSet.id }, data: { name: 'Nombre Sin Grupo', cardGroupId: null, cardGroupVia: null, pptSetId: null } });
        return async () => {
          source.groups.push(floorGroup);
          await h.prisma.cardSet.update({ where: { id: floor.id }, data: { cardGroupId: FLOOR, cardGroupVia: 'auto' } });
        };
      },
    ],
    [
      'error',
      'la descarga falló varios días',
      async () => {
        addGroup(24980, 'ME9: Atorada', '2026-12-10T00:00:00', 25);
        const good = source.products[24980];
        Object.defineProperty(source.products, 24980, { configurable: true, get: () => { throw new Error('grupo roto (simulado)'); } });
        return async () => void Object.defineProperty(source.products, 24980, { configurable: true, writable: true, value: good });
      },
    ],
    [
      'cap',
      'hay varias en fila',
      async () => {
        for (const gid of [24975, 24976, 24977, 24980]) addGroup(gid, gid === 24980 ? 'ME9: Atorada' : `ME9: Antes ${gid}`, '2026-12-10T00:00:00', 20);
        // sin escritura en la corrida anterior al aviso, las tres de antes entran y la cuarta queda en fila
        return async () => undefined;
      },
    ],
  ];

  it.each(STUCK)('C15: motivo «%s» — día 3 no avisa, día 4 un correo, después ninguno; el panel lo lista y se vacía al entrar', async (reason, motive, stick) => {
    await baseCatalog();
    onlyFloorGroup();
    mails.length = 0;
    const release = await stick();
    const rows = await expand(day(13));
    expect(rows.find((r) => r.groupId === 24980)).toBeDefined();
    expect(await watch(13)).toBe('nothing');
    expect(pendingMails()).toEqual([]);
    expect(await panel()).toEqual([expect.objectContaining({ groupId: 24980, name: 'ME9: Atorada', reason, releasedOn: '2026-12-10', alertedAt: null })]);
    expect(await watch(14)).toBe('sent');
    const sent = pendingMails();
    expect(new Set(sent.map((m) => m.to)).size).toBe(sent.length);
    expect(sent.length).toBeGreaterThan(0);
    for (const m of sent) {
      expect(m.text).toContain(`ME9: Atorada: salió el 2026-12-10, hace 4 días. Motivo: ${motive}.`);
      expect(m.text).toContain('No tienes que hacer nada');
    }
    expect(await watch(15)).toBe('nothing');
    expect(await watch(20)).toBe('nothing');
    expect(pendingMails()).toHaveLength(sent.length);
    expect((await panel())[0].alertedAt).toBe(day(14).toISOString());
    await release();
    await expand(day(21));
    expect(await panel()).toEqual([]);
    expect(await watch(22)).toBe('nothing');
  });

  it('C15: cambio de motivo avisa una vez más; con el correo caído no se marca y sale después; el nombre va escapado', async () => {
    await baseCatalog();
    onlyFloorGroup();
    mails.length = 0;
    addGroup(24981, 'ME9: <i>Rara</i> & Co', '2026-12-10T00:00:00', 5);
    await expand(day(13));
    const send = jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockRejectedValueOnce(new Error('correo caído (simulado)'));
    expect(await watch(14)).toBe('mail_failed');
    expect((await panel())[0].alertedAt).toBeNull();
    send.mockImplementation(async (msg) => {
      mails.push([msg]);
      return {};
    });
    expect(await watch(15)).toBe('sent');
    const first = pendingMails().length;
    expect(pendingMails()[0].html).toContain('&lt;i&gt;Rara&lt;/i&gt; &amp; Co');
    expect(pendingMails()[0].html).not.toContain('<i>Rara');
    onlyFloorGroup();
    addGroup(24981, 'ME9: <i>Rara</i> & Co', '2026-12-10T00:00:00', 25);
    await h.prisma.cardSet.create({ data: { externalId: 'zz7', name: '<i>Rara</i> & Co', releaseDate: null } });
    await expand(day(16));
    expect((await panel())[0].reason).toBe('quarantined');
    expect(await watch(16)).toBe('sent');
    expect(pendingMails()).toHaveLength(first * 2);
    expect(await watch(17)).toBe('nothing');
  });

  it('B11: cubierto no avisa ni queda pendiente y se anota una vez; el vigilante diario llama al aviso', async () => {
    await baseCatalog();
    onlyFloorGroup();
    addGroup(24982, 'ME9: Repetida', '2026-12-10T00:00:00', 20);
    await h.prisma.cardSet.create({ data: { externalId: 'zz6', name: 'Repetida', releaseDate: '2026/12/10' } });
    for (let i = 0; i < 2; i += 1) expect((await expand(day(13))).map((r) => [r.status, r.reasons])).toEqual([['covered', ['name_equivalent']]]);
    expect(await panel()).toEqual([]);
    expect(await h.prisma.auditLog.count({ where: { action: 'catalog.tcgcsv_group_covered' } })).toBe(1);
    const spy = jest.spyOn(h.app.get(CatalogStaleAlertService), 'checkPendingExpansions');
    await h.app.get(CatalogAutoWatchService).run();
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  /** Forma de expansión y 20 números, pero ningún producto deja carta: el número no cabe en su columna. */
  function addUnusableGroup(groupId: number, name: string, publishedOn: string): void {
    addGroup(groupId, name, publishedOn, 20);
    source.products[groupId].forEach((p, i) => void (p.extendedData[0].value = `NUMERO-DEMASIADO-LARGO-${i}`));
  }

  it('C17: un set nuevo sin ninguna carta importable se revierte, sale en cuarentena, no frena el éxito y avisa', async () => {
    await baseCatalog();
    // la semilla de promos se queda: sin ella el barrido suma un error ajeno a esta prueba
    source.groups = source.groups.filter((g) => g.groupId === 24451 || g.groupId === FIX.floorSet.groupId);
    mails.length = 0;
    addUnusableGroup(24990, 'ME9: Sin Cartas', '2026-12-10T00:00:00');
    const status = await sweep();
    expect(status.summary!.expansions!.map((r) => [r.groupId, r.status, r.reasons, r.created])).toEqual([[24990, 'quarantined', ['no_importable_cards'], 0]]);
    expect(await setOf(24990)).toBeNull();
    expect(await h.prisma.card.count({ where: { externalId: { startsWith: 'tcgcsv:24990' } } })).toBe(0);
    expect(await h.prisma.sealedSetGroup.count({ where: { tcgplayerGroupId: 24990 } })).toBe(0);
    expect(status.lastSuccessAt).toBe(status.finishedAt);
    expect((await panel()).map((p) => [p.groupId, p.reason])).toEqual([[24990, 'no_importable_cards']]);
    expect(await watch(14)).toBe('sent');
    expect(pendingMails()[0].text).toContain('Motivo: la fuente aún no trae datos que podamos usar.');
    await expand(day(15));
    const audits = await h.prisma.auditLog.findMany({ where: { action: 'catalog.tcgcsv_group_quarantined' }, select: { after: true } });
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits[0].after)).toContain('no_importable_cards');
  });

  const pendingGroup = () => source.groups.find((g) => g.groupId === 24991)!;

  /** Deja pendiente (y sin avisar) el grupo 24991 por traer pocas cartas. */
  async function leavePending(): Promise<void> {
    await baseCatalog();
    onlyFloorGroup();
    mails.length = 0;
    addGroup(24991, 'ME9: Pendiente', '2026-12-10T00:00:00', 5);
    await expand(day(13));
    expect((await panel()).map((p) => p.groupId)).toEqual([24991]);
  }

  it.each<[string, () => Promise<unknown>]>([
    ['queda cubierto', () => h.prisma.cardSet.create({ data: { externalId: 'zz5', name: 'Pendiente', releaseDate: '2026/12/10' } }).then(() => {
      onlyFloorGroup();
      addGroup(24991, 'ME9: Pendiente', '2026-12-10T00:00:00', 25);
    })],
    ['queda bajo el piso', () => {
      addGroup(24995, 'Piso Nuevo Inventado', '2026-05-22T00:00:00', 0);
      return h.prisma.cardSet.update({ where: { externalId: FIX.floorSet.id }, data: { cardGroupId: 24995, pptSetId: '24995' } });
    }],
    ['pierde la forma de expansión', async () => void (pendingGroup().name = 'Pendiente Sin Prefijo')],
    ['pasa a ser promo', async () => void (pendingGroup().name = 'ME9: Pendiente Promo')],
    ['queda antes del dial de fecha', () => dial('catalog_sync_from_date', '2026/12/20')],
    ['pierde la fecha de salida', async () => void (pendingGroup().publishedOn = '2027-06-01T00:00:00')],
  ])('B11: un pendiente que %s sale de la lista y no manda correo', async (_why, change) => {
    await leavePending();
    await change();
    await expand(day(22));
    expect(await panel()).toEqual([]);
    expect(await watch(22)).toBe('nothing');
    expect(pendingMails()).toHaveLength(0);
  });

  it('B11: una lectura caída, vacía o sin productos de la fuente no borra pendientes', async () => {
    await leavePending();
    const groups = clone(source.groups);
    source.down = true;
    await expand(day(14));
    source.down = false;
    source.groups = [];
    await expand(day(14));
    source.groups = groups;
    pendingGroup().name = 'Pendiente Sin Prefijo';
    source.products[24991] = [];
    await expand(day(14));
    expect((await panel()).map((p) => p.groupId)).toEqual([24991]);
  });

  it('C13 dato suelto: liga en sets recientes, o un grupo viejo o re-fechado en cualquier campo, no mueven el piso', async () => {
    await baseCatalog();
    source.groups.push({ groupId: 1453, name: 'Vieja Inventada', abbreviation: null, publishedOn: '2011-02-01T00:00:00' });
    source.groups.push({ groupId: 2000, name: 'Re-fechada Inventada', abbreviation: null, publishedOn: '2026-05-22T20:00:05.71Z' });
    for (const id of [1539, 22880]) if (!source.groups.some((g) => g.groupId === id)) source.groups.push({ groupId: id, name: `Liga ${id}`, abbreviation: null, publishedOn: '2026-05-22T00:00:00' });
    // con forma de expansión y por debajo del piso: si el piso se hunde, entraría
    addGroup(24000, 'ME9: Bajo El Piso', '2026-12-01T00:00:00', 20);
    const set = await h.prisma.cardSet.update({ where: { externalId: FIX.floorSet.id }, data: { tcgcsvGroupId: 1453 } });
    await h.prisma.sealedSetGroup.create({ data: { setId: set.id, tcgplayerGroupId: 2000, kind: 'set_main' } });
    const card = await floorCard(set.id);
    for (const [i, gid] of [1539, 22880].entries()) {
      await h.prisma.cardProduct.create({ data: { cardId: card.id, tcgplayerProductId: 7_100_000 + i, name: 'Carta de Liga', kind: 'stamped', stampType: 'league', sourceGroupId: gid } });
    }
    await h.prisma.sealedProduct.create({ data: { setId: set.id, tcgplayerProductId: 7_100_009, tcgplayerGroupId: 1453, name: 'Caja Vieja', subtype: 'etb' } });
    await expand();
    expect(await expansionsCreated()).toEqual([`tcgcsv:${ME5}`, `tcgcsv:${ME6}`]);
  });

  it('C13: por productos ligados hace falta más de la mitad, y los de liga no cuentan', async () => {
    const floorOf = async (inFloor: number, elsewhere: number) => {
      const set = await unlinkedFloor('Nombre Sin Grupo');
      const card = await floorCard(set.id);
      const put = (i: number, sourceGroupId: number | null, kind: 'set_base' | 'stamped' = 'set_base') =>
        h.prisma.cardProduct.create({ data: { cardId: card.id, tcgplayerProductId: 7_200_000 + i, name: 'X', kind, sourceGroupId, ...(kind === 'stamped' ? { stampType: 'league' } : {}) } });
      for (let i = 0; i < inFloor; i += 1) await put(i, FLOOR);
      for (let i = 0; i < elsewhere; i += 1) await put(100 + i, null);
      for (let i = 0; i < 5; i += 1) await put(200 + i, 1539, 'stamped');
      await expand();
      return expansionsCreated();
    };
    expect(await floorOf(2, 2)).toEqual([]); // la mitad justa no basta
    expect(await floorOf(3, 2)).toEqual([`tcgcsv:${ME5}`, `tcgcsv:${ME6}`]);
  });

  it('C15: sin prefijo de era, un grupo con booster no avisa con 0 numeradas y sí desde 20', async () => {
    await baseCatalog();
    onlyFloorGroup();
    mails.length = 0;
    const booster = (gid: number) => source.products[gid].push({ productId: gid * 1000 + 999, name: 'Inventada Booster Pack', extendedData: [] });
    addGroup(24985, 'First Partner Inventada', '2026-12-10T00:00:00', 0);
    booster(24985);
    addGroup(24986, 'Colección Sin Prefijo', '2026-12-10T00:00:00', 20);
    booster(24986);
    await h.prisma.cardSet.create({ data: { externalId: 'zz4', name: 'Colección Sin Prefijo', releaseDate: null } });
    await expand(day(13));
    expect((await panel()).map((p) => [p.groupId, p.reason])).toEqual([[24986, 'quarantined']]);
  });

  /** `n` pendientes inventados, ya avisables el día 14. */
  async function seedPending(n: number): Promise<void> {
    await baseCatalog();
    await h.prisma.user.updateMany({ where: { email: E2E_USERS.admin.email }, data: { isOwner: true, emailVerified: true } });
    mails.length = 0;
    const map = Object.fromEntries(
      Array.from({ length: n }, (_x, i) => [
        String(25000 + i),
        { name: `ME9: Pendiente ${i}`, reason: 'too_few_cards', detail: [], releasedOn: `2026-12-0${1 + (i % 9)}`, sent: {} },
      ]),
    );
    await dial('catalog.auto.expansionsPending', map);
  }
  const ownerCount = async () => {
    const n = (await ownerRecipients(h.prisma)).length;
    expect(n).toBeGreaterThan(0);
    return n;
  };

  it('C15: dos vigilancias a la vez mandan un solo correo por dueño; si falla se libera', async () => {
    for (let round = 0; round < 5; round += 1) {
      await seedPending(1);
      await Promise.all([watch(14), watch(14), watch(14)]);
      expect(pendingMails()).toHaveLength(await ownerCount());
      expect((await panel())[0].alertedAt).toBe(day(14).toISOString());
    }
  });

  it('C15: una marca tomada y sin confirmar se reintenta pasada 1 h', async () => {
    await seedPending(1);
    const send = jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send');
    // proceso caído: el envío nunca regresa
    let started: () => void = () => undefined;
    const inFlight = new Promise<void>((r) => (started = r));
    let release: () => void = () => undefined;
    send.mockImplementationOnce(() => {
      started();
      return new Promise((r) => (release = () => r({} as never)));
    });
    const stuck = watch(14);
    await inFlight;
    send.mockImplementation(async (msg) => void mails.push([msg]) as never);
    const owners = await ownerCount();
    const at = (min: number) => h.app.get(CatalogStaleAlertService).checkPendingExpansions(new Date(day(14).getTime() + min * 60_000));
    await at(59);
    expect(pendingMails()).toHaveLength(owners - 1);
    expect((await panel())[0].alertedAt).toBeNull();
    await at(61);
    expect(pendingMails()).toHaveLength(owners);
    release();
    await stuck;
  });

  it('C15: 400 pendientes ⇒ 10 listadas, las más recientes primero, «y 390 colecciones más», y después ninguno', async () => {
    await seedPending(400);
    expect(await watch(14)).toBe('sent');
    const [m] = pendingMails();
    const lines = (m.text as string).split('\n');
    expect(lines.filter((l) => l.includes(': salió el '))).toHaveLength(10);
    expect(lines[0]).toContain('salió el 2026-12-09');
    expect(m.text).toContain('y 390 colecciones más');
    const sent = pendingMails().length;
    expect(await watch(15)).toBe('nothing');
    expect(pendingMails()).toHaveLength(sent);
    expect((await panel()).filter((p) => p.alertedAt === null)).toEqual([]);
  });

  it('C16: un promo nuevo que es copia de un set de cualquier fecha queda cubierto; uno con numeración propia entra', async () => {
    await baseCatalog();
    source.groups = source.groups.filter((g) => g.groupId === FLOOR);
    addGroup(24961, 'Aniversario Inventado Promos', '2026-01-01T00:00:00', 25, 'copia');
    addGroup(24962, 'Reimpresión Inventada Promos', '2026-01-01T00:00:00', 25, 'copia');
    // mismas cartas y nombres, numeración propia
    source.products[24962].forEach((p, i) => void (p.extendedData[0].value = `${200 + i}/300`));
    const set = await h.prisma.cardSet.create({ data: { externalId: 'mcd-inventado', name: 'Colección Vieja', releaseDate: '2021/02/09' } });
    await h.prisma.card.createMany({
      data: source.products[24961].slice(0, 20).map((p, i) => ({ externalId: `mcd-inventado-${i + 1}`, setId: set.id, name: p.name, number: String(i + 1), numberSort: i + 1 })),
    });
    const run = await discover();
    expect(run.eligible.map((g) => g.groupId)).toEqual([24962]);
    expect(run.quarantined).toEqual([]);
  });

  it('MC-S11: dos sets del mismo grupo resueltos a la vez no se re-cuelgan los productos', async () => {
    for (let round = 0; round < 10; round += 1) {
      await baseCatalog();
      const [a, b] = await Promise.all(
        ['a', 'b'].map(async (k) => {
          const set = await h.prisma.cardSet.create({ data: { externalId: `zz-${k}`, name: `Gemelo ${k}`, releaseDate: '2026/07/17', pptSetId: String(ME5) } });
          await h.prisma.card.createMany({
            data: FIX.archive.me5.cards.map((c: any) => ({ externalId: `${k}-${c.id}`, setId: set.id, name: c.name, number: c.number, numberSort: deriveNumberParts(c.number).numberSort })),
          });
          return set.id;
        }),
      );
      const svc = h.app.get(CardProductResolverService);
      const done = await Promise.all([a, b].map((id) => svc.resolveCardProductsForSet(id)));
      const owned = await Promise.all([a, b].map((id) => h.prisma.cardProduct.count({ where: { card: { setId: id } } })));
      const total = await h.prisma.cardProduct.count();
      // cada producto quedó en quien lo creó: lo que cada corrida dice haber ligado es lo que tiene
      expect([round, owned[0] + owned[1]]).toEqual([round, total]);
      expect([round, done.map((d) => d!.joined)]).toEqual([round, owned]);
    }
  });
});
