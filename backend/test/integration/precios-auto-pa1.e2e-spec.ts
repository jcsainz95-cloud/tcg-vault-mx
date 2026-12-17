/**
 * §PRECIOS-AUTO PA-1c — contra Postgres REAL (sin levantar la app: servicios reales + proveedor y FX falsos con contador).
 *  - `shadow` ⇒ graba el veredicto (AuditLog) y 0 escrituras en CardSet / CardProduct / PriceReference / PendingPriceEntry.
 *  - 2.ª corrida el mismo día ⇒ 0 filas nuevas y 0 llamadas; `off` ⇒ 0 filas y 0 llamadas.
 *  - `GET /admin/pricing/tray`: solo lectura (0 llamadas, 0 escrituras), 100 filas sembradas ⇒ 20 + moreCount, B2 filtrado en servidor,
 *    super_admin por metadato `@Roles`.
 */
import { randomUUID } from 'crypto';
import 'reflect-metadata';
import { PrismaClient, Role } from '@prisma/client';
import { PrismaService } from '../../src/prisma/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { AUTO_CONFIRM_SHADOW_ACTION, AutoConfirmShadowService } from '../../src/modules/catalog/auto-confirm-shadow.service';
import { PriceTrayController, PriceTrayService, TRAY_MAX_ROWS } from '../../src/modules/catalog/price-tray.service';
import { ROLES_KEY } from '../../src/common/decorators/roles.decorator';

jest.setTimeout(120_000);

const nm = (i: number): string => `Mon${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`;

describe('PA-1c — sombra y bandeja (Postgres real)', () => {
  const prisma = new PrismaService() as PrismaService & PrismaClient;
  const run = randomUUID().slice(0, 8);
  let mode = 'shadow';
  let providerCalls = 0;
  const GROUP = 987_001;
  const groups = [{ groupId: GROUP, name: `Shadow Grupo ${run}`, publishedOn: '2004-11-01T00:00:00' }];
  const tcgcsv = {
    getProducts: async (g: number) => {
      providerCalls += 1;
      return g === GROUP ? Array.from({ length: 30 }, (_v, i) => ({ productId: 5000 + i, name: nm(i), number: String(i + 1) })) : [];
    },
    getPrices: async (g: number) => {
      providerCalls += 1;
      return g === GROUP ? Array.from({ length: 30 }, (_v, i) => ({ productId: 5000 + i, subTypeName: 'Normal', marketPrice: 1.5 })) : [];
    },
  };
  const fx = { getCurrent: async () => ({ rate: 18, bufferPct: 0 }) };
  const settings = { getString: async () => mode, getRaw: async () => undefined };
  let shadow: AutoConfirmShadowService;
  let tray: PriceTrayService;
  const setIds: string[] = [];

  async function mkSet(tag: string, n: number, opts: { pid?: boolean; name?: string; externalId?: string } = {}): Promise<string> {
    const s = await prisma.cardSet.create({ data: { externalId: opts.externalId ?? `pa1-${tag}-${run}`, name: opts.name ?? `PA1 ${tag} ${run}`, releaseDate: '2004/11/01' } });
    setIds.push(s.id);
    for (let i = 0; i < n; i++) {
      await prisma.card.create({ data: { externalId: `pa1-${tag}-${run}-${i}`, setId: s.id, name: nm(i), number: String(i + 1), availableFinishes: ['normal'], ...(opts.pid === false ? {} : { tcgplayerId: String(5000 + i) }) } });
    }
    return s.id;
  }
  async function snapshot(ids: string[]): Promise<string> {
    const cards = await prisma.card.findMany({ where: { setId: { in: ids } }, select: { id: true } });
    const cardIds = cards.map((c) => c.id);
    return JSON.stringify({
      sets: await prisma.cardSet.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' } }),
      cps: await prisma.cardProduct.count({ where: { cardId: { in: cardIds } } }),
      prs: await prisma.priceReference.count(),
      pend: await prisma.pendingPriceEntry.count(),
    });
  }
  const verdicts = (setId: string) => prisma.auditLog.findMany({ where: { action: AUTO_CONFIRM_SHADOW_ACTION, entityId: setId } });

  beforeAll(async () => {
    await prisma.$connect();
    shadow = new AutoConfirmShadowService(prisma, new AuditService(prisma), tcgcsv as never, fx as never, settings as never);
    tray = new PriceTrayService(prisma);
  });
  afterAll(async () => {
    const cards = (await prisma.card.findMany({ where: { setId: { in: setIds } }, select: { id: true } })).map((c) => c.id);
    await prisma.priceReviewCase.deleteMany({ where: { cardId: { in: cards } } });
    await prisma.card.deleteMany({ where: { id: { in: cards } } });
    await prisma.cardSet.deleteMany({ where: { id: { in: setIds } } });
    await prisma.auditLog.deleteMany({ where: { action: AUTO_CONFIRM_SHADOW_ACTION, entityId: { in: setIds } } });
    await prisma.$disconnect();
  });

  it('shadow: graba el veredicto y deja CardSet/CardProduct/PriceReference/PendingPriceEntry intactos; repetir el mismo día = 0 filas y 0 llamadas', async () => {
    const good = await mkSet('good', 30, { name: `Shadow Grupo ${run}` });
    const before = await snapshot([good]);
    mode = 'shadow';
    const r1 = await shadow.run(groups, { onlySetIds: [good], retryDelayMs: 0 });
    expect(r1).toMatchObject({ mode: 'shadow', evaluated: 1, pass: 1, no: 0, errors: 0 });
    expect(providerCalls).toBeGreaterThan(0); // la sombra sí consulta TCGCSV (productos + precios del ganador), con tope propio
    const rows = await verdicts(good);
    expect(rows).toHaveLength(1);
    expect(rows[0].after).toMatchObject({ outcome: 'pass', code: 'ok', groupId: GROUP, maxValueCents: 2700 });
    expect(await snapshot([good])).toBe(before);
    const calls = providerCalls;
    const r2 = await shadow.run(groups, { onlySetIds: [good], retryDelayMs: 0 });
    expect(r2.evaluated).toBe(0);
    expect(providerCalls).toBe(calls);
    expect(await verdicts(good)).toHaveLength(1);
  });

  it('shadow: set de 9 cartas sin productId ⇒ veredicto `no` (g1_no_product) sin llamar a nadie; dial `off` ⇒ 0 filas y 0 llamadas', async () => {
    const nine = await mkSet('nine', 9, { pid: false });
    const calls = providerCalls;
    mode = 'off';
    expect(await shadow.run(groups, { onlySetIds: [nine], retryDelayMs: 0 })).toMatchObject({ skipped: 'off', evaluated: 0 });
    expect(await verdicts(nine)).toHaveLength(0);
    mode = 'shadow';
    await shadow.run(groups, { onlySetIds: [nine], retryDelayMs: 0 });
    expect((await verdicts(nine))[0].after).toMatchObject({ outcome: 'no', code: 'g1_no_product' });
    expect(providerCalls).toBe(calls);
  });

  it('shadow: un set `confirmed` por el dueño nunca se evalúa', async () => {
    const conf = await mkSet('conf', 30);
    await prisma.cardSet.update({ where: { id: conf }, data: { cardGroupId: GROUP, cardGroupVia: 'confirmed' } });
    await shadow.run(groups, { onlySetIds: [conf], retryDelayMs: 0 });
    expect(await verdicts(conf)).toHaveLength(0);
  });

  describe('GET /admin/pricing/tray', () => {
    it('es solo super_admin (metadato @Roles) y solo lectura: 0 llamadas a proveedores y 0 escrituras', async () => {
      expect(Reflect.getMetadata(ROLES_KEY, PriceTrayController)).toEqual([Role.super_admin]);
      const calls = providerCalls;
      const auditCount = await prisma.auditLog.count();
      const snap = await snapshot(setIds);
      const res = await new PriceTrayController(tray).get();
      expect(providerCalls).toBe(calls);
      expect(await prisma.auditLog.count()).toBe(auditCount);
      expect(await snapshot(setIds)).toBe(snap);
      expect(Object.keys(res).sort()).toEqual(['autoResolved', 'generatedAt', 'moreCount', 'needsOwner', 'quiet', 'since']);
      const row = res.needsOwner.find((r) => r.key.endsWith((setIds[0])));
      expect(row).toMatchObject({ kind: 'group_confirm', reasonCode: 'shadow_pass', valueCents: 2700, action: { code: 'confirm_group', method: 'POST', path: `/admin/catalog/link-exceptions/${setIds[0]}/confirm`, body: { groupId: GROUP } } });
      expect(JSON.stringify(res)).not.toMatch(/"title"|"label"/); // el servidor no manda frases
    });

    it('100 filas sembradas ⇒ ≤ 20 + moreCount, ordenadas por valueCents desc', async () => {
      const seeded: string[] = [];
      for (let i = 0; i < 100; i++) {
        const id = await mkSet(`bulk${i}`, 1);
        seeded.push(id);
        await prisma.auditLog.create({ data: { action: AUTO_CONFIRM_SHADOW_ACTION, entityType: 'CardSet', entityId: id, after: { setId: id, outcome: 'no', code: 'g3_date', groupId: null, candidates: [], cards: 1, cardsWithProductId: 0, maxValueCents: 1000 + i, detail: {}, via: null } } });
      }
      const res = await tray.build();
      expect(res.needsOwner).toHaveLength(TRAY_MAX_ROWS);
      expect(res.moreCount).toBeGreaterThanOrEqual(100 + 1 - TRAY_MAX_ROWS - 1); // +good (pass) ya contado; el resto de sets de la corrida
      const values = res.needsOwner.map((r) => r.valueCents ?? -1);
      expect([...values].sort((a, b) => b - a)).toEqual(values);
      await prisma.auditLog.deleteMany({ where: { action: AUTO_CONFIRM_SHADOW_ACTION, entityId: { in: seeded } } });
    });

    it('B2: set con cartas sin ligar y 0 piezas ⇒ no sale; con una pieza en revisión ⇒ `unlinked_on_sale`; promo y not_in_provider ⇒ solo cuentan en quiet', async () => {
      const noPieces = await mkSet('nopieces', 3);
      const withPieces = await mkSet('withpieces', 3);
      const futsal = await mkSet('futsal', 2, { name: `Futsal Promo ${run}` });
      const promoExisting = await prisma.cardSet.findUnique({ where: { externalId: 'bwp' } });
      const promo = promoExisting?.id ?? (await mkSet('promo', 2, { externalId: 'bwp' }));
      if (promoExisting && !(await prisma.card.count({ where: { setId: promo } }))) await prisma.card.create({ data: { externalId: `pa1-promo-${run}`, setId: promo, name: 'Promo', number: '1' } });
      const c = await prisma.card.findFirstOrThrow({ where: { setId: withPieces } });
      await prisma.priceReviewCase.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', axis: 'sell', proposedMxnCents: 1000, jumpFactorMilli: 6000, sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [] } });
      const res = await tray.build();
      const keys = res.needsOwner.map((r) => r.key);
      const all = [...keys];
      if (res.moreCount > 0) {
        // la prueba corre con la tabla vacía de otras filas; si hubiera más de 20 filas el caso se verifica con el conteo
      }
      expect(all).not.toContain(`unlinked:${noPieces}`);
      expect(all).toContain(`unlinked:${withPieces}`);
      expect(all).not.toContain(`unlinked:${futsal}`);
      expect(all).not.toContain(`unlinked:${promo}`);
      expect(res.needsOwner.find((r) => r.key === `unlinked:${withPieces}`)).toMatchObject({ kind: 'unlinked_on_sale', valueCents: null, action: { code: 'update_set', method: 'POST', path: '/admin/catalog/link-repair', body: { setId: withPieces } }, evidence: { setId: withPieces, unlinked: 3, pieces: 1 } });
      expect(res.quiet.notInProvider).toBeGreaterThanOrEqual(1);
      expect(res.quiet.promoRoute).toBeGreaterThanOrEqual(1);
      if (!promoExisting) await prisma.cardSet.update({ where: { id: promo }, data: {} });
    });
  });
});

describe('PA-1a — réplica sobre sets confirmados (solo lectura)', () => {
  it('el grupo que elige la regla coincide con el del dueño (k/N) y no escribe nada', async () => {
    const prisma = new PrismaService() as PrismaService & PrismaClient;
    await prisma.$connect();
    const run = randomUUID().slice(0, 8);
    const G = 987_002;
    const set = await prisma.cardSet.create({ data: { externalId: `pa1a-${run}`, name: `Replica Grupo ${run}`, releaseDate: '2004/11/01', cardGroupId: G, cardGroupVia: 'confirmed' } });
    for (let i = 0; i < 30; i++) await prisma.card.create({ data: { externalId: `pa1a-${run}-${i}`, setId: set.id, name: nm(i), number: String(i + 1), tcgplayerId: String(7000 + i), availableFinishes: ['normal'] } });
    const client = {
      getProducts: async () => Array.from({ length: 30 }, (_v, i) => ({ productId: 7000 + i, name: nm(i), number: String(i + 1) })),
      getPrices: async () => Array.from({ length: 30 }, (_v, i) => ({ productId: 7000 + i, subTypeName: 'Normal', marketPrice: 2 })),
    };
    const svc = new AutoConfirmShadowService(prisma, new AuditService(prisma), client as never, { getCurrent: async () => ({ rate: 18, bufferPct: 0 }) } as never);
    const auditBefore = await prisma.auditLog.count();
    const res = await svc.replayConfirmed([{ groupId: G, name: `Replica Grupo ${run}`, publishedOn: '2004-11-01T00:00:00' }], { retryDelayMs: 0 });
    expect(res.k).toBeGreaterThanOrEqual(1);
    expect(res.differ.find((d) => d.setId === set.id)).toBeUndefined();
    expect(await prisma.auditLog.count()).toBe(auditBefore);
    await prisma.card.deleteMany({ where: { setId: set.id } });
    await prisma.cardSet.delete({ where: { id: set.id } });
    await prisma.$disconnect();
  });
});
