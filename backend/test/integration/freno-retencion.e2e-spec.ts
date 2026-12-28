/**
 * E2E — §FRENO-RETENCION (API_CONTRACT_FRENO_RETENCION, COR-S6) — 💰 una escritura fallida no suelta una retención de precio.
 * El fallo se pone EN LA BASE (trigger sobre `PriceReviewCase`), no con un doble de Prisma: un doble no intercepta la transacción.
 * El trigger solo toca las cartas del set de esta suite. La suite corre en banda (como toda la integración).
 */
import { randomUUID } from 'crypto';
import { Logger } from '@nestjs/common';
import { PriceAxis } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { TcgcsvCatalogClient } from '../../src/modules/pricing/providers/tcgcsv-singles.provider';
import { FxService } from '../../src/modules/pricing/fx.service';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { PriceReviewService } from '../../src/modules/pricing/price-review.service';
import { SaleDecisionService, SaleItem, isPricePending } from '../../src/modules/pricing/sale-decision.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import * as robustMarket from '../../src/common/robust-market';
import { PRICE_HOLD_MAX_DAYS, decideLock } from '../../src/common/robust-market';
import { variantKey } from '../../src/common/variant-key';
import { SEALED_SALE_PRICE_INCLUDE } from '../../src/common/money';

/** Base retenida, candidato del caso abierto y candidato nuevo (inventados). */
const BASE = 10_000;
const OLD = 100_000;
const NEW = 200_000;
const RACES = 30;

describe('E2E — §FRENO-RETENCION: una escritura fallida no suelta una retención', () => {
  let h: E2EHarness;
  let admin: string;
  let adminId: string;
  let ingest: PriceIngestService;
  let review: PriceReviewService;
  const run = randomUUID().slice(0, 8);
  let setId: string;
  let seq = 0;
  const cardIds: string[] = [];
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const daysAgo = (n: number) => new Date(new Date(`${ymd(new Date())}T00:00:00.000Z`).getTime() - n * 86_400_000);

  async function card(set = setId): Promise<string> {
    seq += 1;
    const c = await h.prisma.card.create({
      data: {
        externalId: `frr-${run}-${seq}`,
        setId: set,
        name: `Carta Retencion ${run} ${seq}`,
        number: String(seq),
        rarity: 'Common',
        rarityCanonical: 'Common',
        imageSmallUrl: `https://images.pokemontcg.io/frr/${seq}.png`,
        availableFinishes: ['normal'],
      },
    });
    cardIds.push(c.id);
    return c.id;
  }
  const quote = (cardId: string, cents: number, day: Date) =>
    h.prisma.priceReference.create({
      data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'tcgcsv_singles', priceMxnCents: cents, capturedDate: day, refKind: 'market' },
    });
  /** Variante con la base ayer y el candidato `today` hoy. */
  async function variant(today = NEW, set = setId): Promise<string> {
    const k = await card(set);
    await quote(k, BASE, daysAgo(1));
    await quote(k, today, daysAgo(0));
    return k;
  }
  async function item(cardId: string): Promise<string> {
    seq += 1;
    return (
      await h.prisma.inventoryItem.create({
        data: { folio: `FRR-${run}-${seq}`, cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal', ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date() },
      })
    ).id;
  }
  async function live(id: string): Promise<number | 'pending'> {
    const it = (await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id }, include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE } })) as SaleItem;
    try {
      return (await h.app.get(SaleDecisionService).decide(it, await h.app.get(SettingsService).getIvaDials())).unitPriceCents;
    } catch (e) {
      if (isPricePending(e)) return 'pending';
      throw e;
    }
  }
  const keyOf = (cardId: string) => ({ cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'normal' as const });
  type Candado = { runPriceCandado(k: ReturnType<typeof keyOf>[], o?: { rounds?: boolean }): Promise<void> };
  const sweep = (...ids: string[]) => (ingest as unknown as Candado).runPriceCandado(ids.map(keyOf));
  /** La corrida sin nadie esperando (barrido y tanda por set): con rondas. */
  const sweepRounds = (...ids: string[]) => (ingest as unknown as Candado).runPriceCandado(ids.map(keyOf), { rounds: true });
  /** Las pruebas no duermen: la espera entre rondas se sustituye y se anota. `between` corre durante la espera. */
  const waits: number[] = [];
  let between: (() => Promise<unknown>) | null = null;
  const cases = (cardId: string) => h.prisma.priceReviewCase.findMany({ where: { cardId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const vigentes = async (cardId: string) => (await cases(cardId)).filter((c) => c.status === 'open' || c.status === 'kept');
  const openCase = (cardId: string, status: 'open' | 'kept' = 'open', proposed = OLD) => {
    const born = new Date(Date.now() - 3_600_000);
    return h.prisma.priceReviewCase.create({
      data: { ...keyOf(cardId), axis: 'sell', proposedMxnCents: proposed, baselineMxnCents: BASE, jumpFactorMilli: 10_000, sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [], status, createdAt: born, chainStartedAt: born },
    });
  };
  const buyStatus = async (cardId: string) =>
    (await h.api<{ referencePrice: { status: string } }>('POST', '/buylist/quote', { json: { cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal' } })).body.referencePrice.status;
  /** El camino «referencia vieja» (§PRECIO-EVIDENCIA PE-8 (c)): el candidato de hoy se aleja >10 % del del caso. */
  async function staleCandidate(cardId: string): Promise<string | null> {
    const d = (await h.app.get(PricingService).arbiterDetailForKeys([keyOf(cardId)])).get(variantKey(keyOf(cardId)))!;
    return review.recordArbiterDecision(keyOf(cardId), PriceAxis.sell, d.result, decideLock(d.result, d.baselineMxnCents, 5), { resolveStale: true });
  }

  /**
   * La BASE rechaza las escrituras de caso: por omisión, toda alta de las cartas de esta suite. `cards` acota; `updates` rechaza también
   * los cierres; `times` = solo las N primeras (una secuencia no se deshace con el ROLLBACK).
   */
  async function rejectWrites(opts: { cards?: string[]; updates?: boolean; times?: number } = {}): Promise<void> {
    await dropTriggers();
    const who = opts.cards
      ? `NEW."cardId" IN (${opts.cards.map((c) => `'${c}'`).join(',')})`
      : `EXISTS (SELECT 1 FROM "Card" c JOIN "CardSet" s ON s.id = c."setId" WHERE c.id = NEW."cardId" AND s."externalId" LIKE 'frr-%${run}%')`;
    const limit = opts.times ? `AND nextval('frr_seq') <= ${opts.times}` : '';
    await h.prisma.$executeRawUnsafe('DROP SEQUENCE IF EXISTS frr_seq');
    await h.prisma.$executeRawUnsafe('CREATE SEQUENCE frr_seq');
    await h.prisma.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION frr_reject() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
         IF ${who} THEN IF true ${limit} THEN RAISE EXCEPTION 'frr: escritura rechazada'; END IF; END IF;
         RETURN NEW; END $$`,
    );
    await h.prisma.$executeRawUnsafe(
      `CREATE TRIGGER frr_reject BEFORE INSERT${opts.updates ? ' OR UPDATE' : ''} ON "PriceReviewCase" FOR EACH ROW EXECUTE FUNCTION frr_reject()`,
    );
  }
  /** La bitácora rechaza las filas `pricing.brake_failed`. */
  async function rejectFailureRows(): Promise<void> {
    await h.prisma.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION frr_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
         IF NEW."action" = 'pricing.brake_failed' THEN RAISE EXCEPTION 'frr: bitácora rechazada'; END IF;
         RETURN NEW; END $$`,
    );
    await h.prisma.$executeRawUnsafe('CREATE TRIGGER frr_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION frr_audit()');
  }
  const dropTriggers = async () => {
    await h.prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS frr_reject ON "PriceReviewCase"');
    await h.prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS frr_audit ON "AuditLog"');
  };
  const failureRows = async (...ids: string[]) =>
    (await h.prisma.auditLog.findMany({ where: { action: 'pricing.brake_failed' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).filter((r) =>
      ids.some((id) => r.entityId?.startsWith(`${id}|`)),
    );
  const errorsOf = (spy: jest.SpyInstance, cardId: string) => spy.mock.calls.map(([m]) => String(m)).filter((m) => m.includes(cardId));

  /** Otro set (la corrida «por set» juzga todas sus piezas publicadas). */
  const sets: string[] = [];
  async function mkSet(tag: string): Promise<string> {
    const s = await h.prisma.cardSet.create({ data: { externalId: `frr-${tag}-${run}`, name: `Set ${tag} ${run}` } });
    sets.push(s.id);
    return s.id;
  }
  /** El proveedor de la corrida por set, sin red: responde bien y no trae nada que escribir; el candado juzga las piezas publicadas. */
  function fakeProvider(): void {
    jest.spyOn(ingest, 'providerFor').mockResolvedValue({
      source: 'tcgcsv_singles',
      fetchPricesForSet: async () => ({ rows: [{ marketCents: 0 }], skipped: 0, requestOk: true }),
    } as never);
    jest.spyOn(ingest as unknown as { ingestArbiterSourcesForSet(): Promise<void> }, 'ingestArbiterSourcesForSet').mockResolvedValue(undefined);
  }
  const fx = { rate: 18, bufferPct: 0 } as never;

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    adminId = (await h.prisma.user.findFirstOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })).id;
    ingest = h.app.get(PriceIngestService);
    review = h.app.get(PriceReviewService);
    setId = (await h.prisma.cardSet.create({ data: { externalId: `frr-${run}`, name: `Set Retencion ${run}` } })).id;
  }, 180_000);

  beforeEach(() => {
    waits.length = 0;
    between = null;
    jest.spyOn(review, 'brakePause').mockImplementation(async (ms: number) => {
      waits.push(ms);
      await between?.();
    });
  });

  afterEach(async () => {
    await dropTriggers();
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    if (!h) return;
    await dropTriggers();
    for (const sql of ['DROP FUNCTION IF EXISTS frr_reject()', 'DROP FUNCTION IF EXISTS frr_audit()', 'DROP SEQUENCE IF EXISTS frr_seq']) await h.prisma.$executeRawUnsafe(sql);
    await h.app.get((await import('../../src/modules/pricing/listing-price.service')).ListingPriceService).idle();
    await h.prisma.inventoryItem.deleteMany({ where: { folio: { startsWith: `FRR-${run}-` } } }).catch(() => undefined);
    await h.prisma.priceReviewCase.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } }).catch(() => undefined);
    await h.prisma.cardSet.deleteMany({ where: { id: { in: [setId, ...sets] } } }).catch(() => undefined);
    await h.close();
  });

  describe.each([
    ['FR-1 candidato nuevo', (k: string) => sweep(k)],
    ['FR-2 referencia vieja', (k: string) => staleCandidate(k).then(() => undefined, () => undefined)],
  ] as const)('%s con el alta rechazada', (_name, attempt) => {
    it.each(['open', 'kept'] as const)('caso `%s` ⇒ el viejo sigue vigente con su base; venta lee la base y compra pendiente', async (status) => {
      const k = await variant();
      const old = await openCase(k, status);
      const piece = await item(k);
      const atBase = await live(piece);
      await rejectWrites();
      await attempt(k);
      await dropTriggers();
      const all = await cases(k);
      expect(all).toHaveLength(1);
      expect(all[0]).toMatchObject({ id: old.id, status, resolvedAt: null, resolvedAction: null, baselineMxnCents: BASE });
      expect(await live(piece)).toBe(atBase);
      expect(await buyStatus(k)).toBe('pending');
    });
  });

  it('FR-3: sin fallos, el candidato nuevo hereda la cadena y la referencia vieja empieza otra', async () => {
    const a = await variant();
    const oldA = await openCase(a);
    await sweep(a);
    const [supA, newA] = await cases(a);
    expect(supA).toMatchObject({ id: oldA.id, status: 'superseded', resolvedAction: null });
    expect(newA).toMatchObject({ status: 'open', proposedMxnCents: NEW, baselineMxnCents: BASE });
    expect(newA.chainStartedAt?.getTime()).toBe(oldA.chainStartedAt?.getTime());

    const b = await variant();
    const oldB = await openCase(b);
    await staleCandidate(b);
    const [supB, newB] = await cases(b);
    expect(supB).toMatchObject({ id: oldB.id, status: 'superseded', resolvedAction: 'evidence_resolved' });
    expect(newB).toMatchObject({ status: 'open', proposedMxnCents: NEW });
    expect(newB.chainStartedAt?.getTime()).toBe(newB.createdAt.getTime());
    expect(newB.chainStartedAt?.getTime()).not.toBe(oldB.chainStartedAt?.getTime());
  });

  it('FR-3: referencia vieja con la guarda de 5 min cortando ⇒ el cierre va solo (como hoy), sin alta', async () => {
    const k = await variant();
    const old = await openCase(k);
    await h.prisma.priceReviewCase.create({
      data: { ...keyOf(k), axis: 'sell', proposedMxnCents: OLD, baselineMxnCents: BASE, jumpFactorMilli: 10_000, sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [], status: 'accepted', resolvedAction: 'accept', resolvedAt: new Date(), createdAt: daysAgo(2) },
    });
    expect(await staleCandidate(k)).toBeNull();
    const all = await cases(k);
    expect(all).toHaveLength(2);
    expect(all.find((c) => c.id === old.id)).toMatchObject({ status: 'superseded', resolvedAction: 'evidence_resolved' });
  });

  describe(`FR-4: carreras (N=${RACES})`, () => {
    it('dos corridas a la vez sobre un salto NUEVO ⇒ exactamente 1 vigente por variante', async () => {
      const bad: number[] = [];
      for (let n = 0; n < RACES; n += 1) {
        const k = await variant();
        await Promise.all([sweep(k), sweep(k)]);
        const v = (await vigentes(k)).length;
        if (v !== 1) bad.push(v);
      }
      expect(bad).toEqual([]);
    }, 120_000);

    it('dos corridas a la vez CON caso previo ⇒ exactamente 1 vigente por variante', async () => {
      const bad: number[] = [];
      for (let n = 0; n < RACES; n += 1) {
        const k = await variant();
        await openCase(k);
        await Promise.all([sweep(k), sweep(k)]);
        const v = (await vigentes(k)).length;
        if (v !== 1) bad.push(v);
      }
      expect(bad).toEqual([]);
    }, 120_000);

    it('`resolve` contra el barrido, con caso previo ⇒ máximo 1 vigente y 0 reaperturas tras resolver a mano', async () => {
      const bad: string[] = [];
      let human = 0;
      for (let n = 0; n < RACES; n += 1) {
        const k = await variant();
        const old = await openCase(k);
        const [, resolved] = await Promise.all([
          sweep(k),
          review.resolve(old.id, 'accept', undefined, adminId).then(
            () => true,
            () => false,
          ),
        ]);
        const v = (await vigentes(k)).length;
        if (resolved) human += 1;
        if (v > 1 || (resolved && v !== 0)) bad.push(`resuelto=${resolved} vigentes=${v}`);
      }
      expect(bad).toEqual([]);
      expect(human).toBeGreaterThan(0); // si el dueño nunca ganara, esto no mediría la reapertura
    }, 120_000);

    it('`resolve` contra dos corridas, salto NUEVO que nace en la carrera ⇒ máximo 1 vigente y 0 reaperturas', async () => {
      const bad: string[] = [];
      for (let n = 0; n < RACES; n += 1) {
        const k = await variant();
        const resolveFirstOpen = async (): Promise<boolean> => {
          for (let i = 0; i < 100; i += 1) {
            const [c] = await vigentes(k);
            if (c) return review.resolve(c.id, 'accept', undefined, adminId).then(() => true, () => false);
          }
          return false;
        };
        const [, , resolved] = await Promise.all([sweep(k), sweep(k), resolveFirstOpen()]);
        const v = (await vigentes(k)).length;
        if (v > 1 || (resolved && v !== 0)) bad.push(`resuelto=${resolved} vigentes=${v}`);
      }
      expect(bad).toEqual([]);
    }, 120_000);
  });

  describe('FR-5 y R3: rondas', () => {
    it.each([
      [1, [5_000]],
      [2, [5_000, 30_000]],
    ])('el alta falla %i vez(es) y luego entra ⇒ 1 caso con la base correcta', async (times, expected) => {
      const k = await variant();
      await rejectWrites({ cards: [k], times });
      await sweepRounds(k);
      expect(waits).toEqual(expected);
      expect(await cases(k)).toHaveLength(1);
      expect((await vigentes(k))[0]).toMatchObject({ status: 'open', baselineMxnCents: BASE, proposedMxnCents: NEW });
    });

    it('por omisión: UN intento y ninguna espera', async () => {
      const k = await variant();
      await rejectWrites({ cards: [k], times: 1 });
      await sweep(k);
      expect(waits).toEqual([]);
      expect(await cases(k)).toHaveLength(0);
    });

    it('si falla la lectura común, las rondas la repiten; sin rondas no', async () => {
      const k = await variant();
      const pricing = h.app.get(PricingService);
      jest.spyOn(pricing, 'arbiterDetailForKeys').mockRejectedValueOnce(new Error('lectura caída'));
      await sweep(k);
      expect(await cases(k)).toHaveLength(0);
      jest.spyOn(pricing, 'arbiterDetailForKeys').mockRejectedValueOnce(new Error('lectura caída'));
      await sweepRounds(k);
      expect(waits).toEqual([5_000]);
      expect(await vigentes(k)).toHaveLength(1);
    });

    it(`FR-4: una ronda que coincide con otra corrida (N=${RACES}) ⇒ 1 solo vigente`, async () => {
      const bad: number[] = [];
      for (let n = 0; n < RACES; n += 1) {
        const k = await variant();
        await rejectWrites({ cards: [k], times: 1 });
        between = () => sweep(k); // otra corrida entra mientras la ronda espera
        await sweepRounds(k);
        const v = (await vigentes(k)).length;
        if (v !== 1) bad.push(v);
      }
      expect(bad).toEqual([]);
    }, 120_000);

    it('R1: si durante la espera nace un caso con un candidato MÁS NUEVO, la ronda no lo sustituye con lo viejo', async () => {
      const k = await variant();
      await openCase(k);
      await rejectWrites({ cards: [k], times: 1 });
      between = async () => {
        await h.prisma.priceReference.updateMany({ where: { cardId: k, capturedDate: daysAgo(0) }, data: { priceMxnCents: 3 * NEW } });
        await sweep(k);
      };
      await sweepRounds(k);
      const v = await vigentes(k);
      expect(v).toHaveLength(1);
      expect(v[0]).toMatchObject({ proposedMxnCents: 3 * NEW, baselineMxnCents: BASE });
    });

    it('FR-7: 100 variantes con caso y toda escritura rechazada ⇒ 100 siguen vigentes, 2 esperas en total', async () => {
      const ids: string[] = [];
      for (let n = 0; n < 100; n += 1) {
        const k = await variant();
        await openCase(k);
        ids.push(k);
      }
      await rejectWrites({ cards: ids, updates: true });
      await sweepRounds(...ids);
      await dropTriggers();
      expect(waits).toEqual([5_000, 30_000]);
      expect(await h.prisma.priceReviewCase.count({ where: { cardId: { in: ids }, status: 'open', proposedMxnCents: OLD } })).toBe(100);
      const rows = await failureRows(...ids);
      expect(rows).toHaveLength(100);
      expect(rows.every((r) => (r.after as { state: string }).state === 'held')).toBe(true);
    }, 120_000);
  });

  describe('FR-10: quién pide rondas', () => {
    it('la corrida por set automática (`ingestSet`) espera 5 s y 30 s; «un set» desde el panel no espera', async () => {
      const set = await mkSet('panel');
      const k = await variant(NEW, set);
      await item(k);
      fakeProvider();
      await rejectWrites({ cards: [k] });
      const panel = await ingest.ingestSetByExternalId(set, fx);
      expect(waits).toEqual([]);
      const sweepResult = await ingest.ingestSet(set, fx);
      expect(waits).toEqual([5_000, 30_000]);
      await dropTriggers();
      const healthy = await ingest.ingestSetByExternalId(set, fx);
      expect(panel).toEqual(healthy); // misma respuesta que sin fallo
      expect(sweepResult).toEqual(healthy);
      expect(await failureRows(k)).toHaveLength(2); // la del panel y la de la corrida automática
      expect(await vigentes(k)).toHaveLength(1);
    });

    it('confirmar el enlace de una carta (auto-enlace) con los casos rechazados ⇒ 0 esperas y la misma respuesta que sin fallo', async () => {
      const group = 940_000 + (parseInt(run.slice(0, 4), 16) % 5_000) * 10;
      const products = [1, 2].map((n) => ({ productId: group * 100 + n, name: `Remota ${n}`, number: String(n) }));
      const client = h.app.get(TcgcsvCatalogClient);
      jest.spyOn(client, 'listGroups').mockResolvedValue([{ groupId: group, name: `Grupo ${group}` }] as never);
      jest.spyOn(client, 'getProducts').mockResolvedValue(products as never);
      jest.spyOn(client, 'getPrices').mockResolvedValue(products.map((p) => ({ productId: p.productId, subTypeName: 'Normal', marketPrice: 2 })) as never);
      jest.spyOn(h.app.get(FxService), 'getCurrent').mockResolvedValue({ rate: 18, bufferPct: 0, source: 'banxico', effectiveDate: '2026-11-25' } as never);
      const set = await mkSet('enlace');
      await h.prisma.cardSet.update({ where: { id: set }, data: { name: `Grupo ${group}`, pptSetId: String(group), releaseDate: '2020/01/01' } });
      const ids: string[] = [];
      for (const n of [1, 2]) {
        const id = await card(set);
        await h.prisma.card.update({ where: { id }, data: { number: String(n), name: `Local Distinta ${n}` } });
        ids.push(id);
      }
      const confirm = (n: number) =>
        h.api<Record<string, unknown>>('POST', `/admin/catalog/link-exceptions/${set}/cards/${ids[n]}/confirm`, { token: admin, json: { productId: products[n].productId } });
      const healthy = await confirm(0);
      expect(healthy.status).toBe(200);
      await rejectWrites({ cards: ids });
      const broken = await confirm(1);
      expect(broken.status).toBe(200);
      expect(waits).toEqual([]);
      expect(Object.keys(broken.body).sort()).toEqual(Object.keys(healthy.body).sort());
      expect(await cases(ids[0])).toHaveLength(1); // control: sin fallo, la confirmación abre su caso
      expect(await cases(ids[1])).toHaveLength(0);
      const rows = await failureRows(ids[1]);
      expect(rows).toHaveLength(1);
      expect(rows[0].after).toMatchObject({ state: 'unheld', cardId: ids[1] });
      await h.prisma.auditLog.deleteMany({ where: { action: { in: ['catalog.card_confirm_claim', 'catalog.auto_link_claim'] } } });
      const cps = await h.prisma.cardProduct.findMany({ where: { cardId: { in: ids } }, select: { id: true } });
      await h.prisma.priceReference.deleteMany({ where: { OR: [{ cardId: { in: ids } }, { cardProductId: { in: cps.map((c) => c.id) } }] } });
      await h.prisma.cardProduct.deleteMany({ where: { cardId: { in: ids } } });
    });
  });

  describe('FR-6, FR-8 y §2: quién se entera', () => {
    it('FR-6: un salto nuevo que nunca entra, junto a una variante sana en `ingestSet` ⇒ 3 intentos, fila `unheld`, error «SIN retención»; la sana tiene su caso', async () => {
      const set = await mkSet('fr6');
      const bad = await variant(NEW, set);
      const good = await variant(NEW, set);
      await item(bad);
      await item(good);
      fakeProvider();
      await rejectWrites({ cards: [bad] });
      const attempts = jest.spyOn(review, 'recordArbiterDecision');
      const errors = jest.spyOn(Logger.prototype, 'error');
      await ingest.ingestSet(set, fx);
      expect(attempts.mock.calls.filter(([k]) => k.cardId === bad)).toHaveLength(3);
      expect(await cases(bad)).toHaveLength(0);
      expect(await vigentes(good)).toHaveLength(1);
      const rows = await failureRows(bad, good);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ entityType: 'PriceBrake', entityId: variantKey(keyOf(bad)) });
      expect(rows[0].after).toEqual({ state: 'unheld', cardId: bad, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', fromCents: BASE, toCents: NEW, at: expect.any(String) });
      expect(errorsOf(errors, bad)).toEqual([expect.stringContaining('falló tras 3 intento(s); SIN retención: puede leerse el precio nuevo')]);
      expect(errorsOf(errors, bad)[0]).not.toContain('sigue retenida');
    });

    it('con caso vigente ⇒ fila `held` y «conserva su caso»; sin poder consultarlo ⇒ `unheld`', async () => {
      const k = await variant();
      await openCase(k);
      await rejectWrites({ cards: [k], updates: true });
      const errors = jest.spyOn(Logger.prototype, 'error');
      await sweep(k);
      expect((await failureRows(k)).map((r) => (r.after as { state: string }).state)).toEqual(['held']);
      expect(errorsOf(errors, k)).toEqual([expect.stringContaining('falló tras 1 intento(s); conserva su caso y sigue retenida')]);
      const pricing = h.app.get(PricingService);
      const real = pricing.vigenteReviewCases.bind(pricing);
      let calls = 0;
      jest.spyOn(pricing, 'vigenteReviewCases').mockImplementation((keys) => ((calls += 1) === 1 ? real(keys) : Promise.reject(new Error('consulta caída'))));
      await sweep(k);
      expect((await failureRows(k)).map((r) => (r.after as { state: string }).state)).toEqual(['held', 'unheld']);
    });

    it('falla sin caso y sin nada que abrir ⇒ sin fila', async () => {
      const k = await variant(BASE + 1); // movimiento normal: publica
      jest.spyOn(review, 'recordArbiterDecision').mockRejectedValue(new Error('caída'));
      await sweep(k);
      expect(await failureRows(k)).toHaveLength(0);
    });

    it('la lectura común no sale ⇒ una sola fila `run` con cuántas variantes', async () => {
      const a = await variant();
      const b = await variant();
      jest.spyOn(h.app.get(PricingService), 'arbiterDetailForKeys').mockRejectedValue(new Error('lectura caída'));
      const before = await h.prisma.auditLog.findMany({ where: { action: 'pricing.brake_failed', entityId: { startsWith: 'run:' } }, select: { id: true } });
      await sweepRounds(a, b);
      expect(waits).toEqual([5_000, 30_000]);
      const rows = await h.prisma.auditLog.findMany({ where: { action: 'pricing.brake_failed', entityId: { startsWith: 'run:' }, id: { notIn: before.map((r) => r.id) } } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ entityType: 'PriceBrake' });
      expect(rows[0].after).toEqual({ state: 'run', keys: [variantKey(keyOf(a)), variantKey(keyOf(b))], at: expect.any(String) });
    });

    it('FR-8: con la bitácora también rechazada el barrido termina y las filas salen en la corrida siguiente, una sola vez', async () => {
      const k = await variant();
      const j = await variant();
      await rejectWrites({ cards: [k, j] });
      await rejectFailureRows();
      const t0 = Date.now();
      await expect(sweep(k, j)).resolves.toBeUndefined();
      const t1 = Date.now();
      expect(await failureRows(k, j)).toHaveLength(0);
      await dropTriggers();
      const other = await variant(BASE + 1);
      await sweep(other);
      await sweep(other);
      const rows = await failureRows(k, j);
      expect(rows.map((r) => r.entityId).sort()).toEqual([variantKey(keyOf(k)), variantKey(keyOf(j))].sort());
      expect(rows[0].after).toMatchObject({ state: 'unheld', toCents: NEW });
      // §2 `at`: la hora del FALLO, no la de la escritura tardía.
      for (const r of rows) {
        const at = Date.parse((r.after as { at: string }).at);
        expect(at).toBeGreaterThanOrEqual(t0);
        expect(at).toBeLessThanOrEqual(t1);
        expect(r.createdAt.getTime()).toBeGreaterThanOrEqual(t1);
      }
    });
  });

  /** Caso vigente cuya cadena empezó hace `days` días UTC (mismo candidato `OLD`). */
  const agedCase = (cardId: string, days: number) =>
    h.prisma.priceReviewCase.create({
      data: { ...keyOf(cardId), axis: 'sell', proposedMxnCents: OLD, baselineMxnCents: BASE, jumpFactorMilli: 10_000, sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [], status: 'open', createdAt: daysAgo(days), chainStartedAt: daysAgo(days) },
    });
  const todayQuote = (cardId: string, cents: number) =>
    h.prisma.priceReference.updateMany({ where: { cardId, capturedDate: daysAgo(0) }, data: { priceMxnCents: cents } });
  /** `between` una sola vez (en la primera espera). */
  const once = (fn: () => Promise<unknown>) => {
    between = async () => {
      between = null;
      await fn();
    };
  };
  const releasedRows = (caseId: string) => h.prisma.auditLog.count({ where: { action: 'pricing.hold_released', entityId: caseId } });
  const statesOf = async (cardId: string) => (await failureRows(cardId)).map((r) => (r.after as { state: string }).state);

  describe('R5: una decisión de una ronda anterior no suelta una retención', () => {
    it('FR-11 «asentado»: A no puede cerrar, en la espera otra corrida confirma el mismo candidato ⇒ sigue vigente, 1 fila `held`; la corrida siguiente sí cierra', async () => {
      const k = await variant(BASE + 1); // lo que ve A: mercado asentado
      const old = await openCase(k);
      const piece = await item(k);
      const atBase = await live(piece);
      await rejectWrites({ cards: [k], updates: true });
      once(async () => {
        await dropTriggers();
        await todayQuote(k, OLD);
        await sweep(k); // B: mismo candidato que el caso ⇒ lo confirma sin escribir
      });
      await sweepRounds(k);
      expect(await cases(k)).toHaveLength(1);
      expect((await cases(k))[0]).toMatchObject({ id: old.id, status: 'open', resolvedAt: null, baselineMxnCents: BASE, proposedMxnCents: OLD });
      expect(waits).toEqual([5_000, 30_000]);
      expect(await live(piece)).toBe(atBase);
      expect(await statesOf(k)).toEqual(['held']);
      await todayQuote(k, BASE + 1);
      await sweep(k);
      expect(await vigentes(k)).toHaveLength(0);
    });

    it('FR-11 caducidad: la liberación falla y luego podría entrar ⇒ la ronda no suelta, 1 fila `held`; la corrida siguiente sí libera', async () => {
      const k = await variant(OLD);
      const old = await agedCase(k, PRICE_HOLD_MAX_DAYS + 1);
      await rejectWrites({ cards: [k], updates: true });
      once(dropTriggers);
      await sweepRounds(k);
      expect((await vigentes(k)).map((c) => c.id)).toEqual([old.id]);
      expect(await releasedRows(old.id)).toBe(0);
      expect(waits).toEqual([5_000, 30_000]);
      expect(await statesOf(k)).toEqual(['held']);
      await sweep(k);
      expect(await vigentes(k)).toHaveLength(0);
      expect((await cases(k))[0]).toMatchObject({ status: 'superseded', resolvedAction: 'auto_expire' });
      expect(await releasedRows(old.id)).toBe(1);
    });

    it('R5 guarda de 5 min: con una decisión vieja el cierre NO va solo (no escribe y cuenta como fallo)', async () => {
      const k = await variant();
      const old = await openCase(k);
      await h.prisma.priceReviewCase.create({
        data: { ...keyOf(k), axis: 'sell', proposedMxnCents: OLD, baselineMxnCents: BASE, jumpFactorMilli: 10_000, sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [], status: 'accepted', resolvedAction: 'accept', resolvedAt: new Date(), createdAt: daysAgo(2) },
      });
      const d = (await h.app.get(PricingService).arbiterDetailForKeys([keyOf(k)])).get(variantKey(keyOf(k)))!;
      await expect(
        review.recordArbiterDecision(keyOf(k), PriceAxis.sell, d.result, decideLock(d.result, d.baselineMxnCents, 5), { resolveStale: true }, new Date()),
      ).rejects.toThrow('R5');
      expect((await vigentes(k)).map((c) => c.id)).toEqual([old.id]);
    });

    it.each([
      ['caducidad en edad, con `noExpire`', PRICE_HOLD_MAX_DAYS + 1, { noExpire: true }],
      ['un día antes de la edad de caducar', PRICE_HOLD_MAX_DAYS - 1, undefined],
    ])('R5 control (%s): cerrar + alta con decisión vieja sí se escribe', async (_n, days, evidence) => {
      const k = await variant();
      const old = await agedCase(k, days);
      const d = (await h.app.get(PricingService).arbiterDetailForKeys([keyOf(k)])).get(variantKey(keyOf(k)))!;
      await review.recordArbiterDecision(keyOf(k), PriceAxis.sell, d.result, decideLock(d.result, d.baselineMxnCents, 5), evidence, new Date());
      const v = await vigentes(k);
      expect(v).toHaveLength(1);
      expect(v[0].id).not.toBe(old.id);
      expect(v[0]).toMatchObject({ proposedMxnCents: NEW, baselineMxnCents: BASE });
    });

    it('R5: «posterior a la que la leyó» — leída en la ronda 1 y repetida en la 2, ya es vieja', async () => {
      const k = await variant(BASE + 1);
      const old = await openCase(k);
      await rejectWrites({ cards: [k], updates: true, times: 1 });
      jest.spyOn(h.app.get(PricingService), 'arbiterDetailForKeys').mockRejectedValueOnce(new Error('lectura caída'));
      await sweepRounds(k);
      expect(waits).toEqual([5_000, 30_000]);
      expect((await vigentes(k)).map((c) => c.id)).toEqual([old.id]);
      expect(await statesOf(k)).toEqual(['held']);
    });

    it.each([
      ['mercado asentado', () => variant(BASE + 1), (k: string) => openCase(k), null],
      ['caso en edad de caducar', () => variant(OLD), (k: string) => agedCase(k, PRICE_HOLD_MAX_DAYS + 1), 'auto_expire'],
    ])('FR-12 (%s): la lectura común falla una vez y luego sale ⇒ lo leído es nuevo, el caso se cierra en esa ronda y 0 filas', async (_n, mk, seed, action) => {
      const k = await mk();
      const old = await seed(k);
      jest.spyOn(h.app.get(PricingService), 'arbiterDetailForKeys').mockRejectedValueOnce(new Error('lectura caída'));
      await sweepRounds(k);
      expect(waits).toEqual([5_000]);
      expect(await cases(k)).toHaveLength(1);
      expect((await cases(k))[0]).toMatchObject({ id: old.id, status: 'superseded', resolvedAction: action });
      expect(await failureRows(k)).toHaveLength(0);
    });
  });

  it('FR-13: el juicio que lanza deja fila — con caso `held`, sin caso `run` — y la variante sana recibe su freno', async () => {
    const BOOM = 777_700;
    const withCase = await variant(BOOM);
    const without = await variant(BOOM);
    const good = await variant();
    const old = await openCase(withCase);
    const real = robustMarket.decideLock;
    jest.spyOn(robustMarket, 'decideLock').mockImplementation((r, base, dial) => {
      if (r.robustMarketMxnCents === BOOM) throw new Error('juicio roto');
      return real(r, base, dial);
    });
    const errors = jest.spyOn(Logger.prototype, 'error');
    await sweepRounds(withCase, without, good);
    expect(waits).toEqual([5_000, 30_000]);
    expect(await vigentes(good)).toHaveLength(1);
    expect((await vigentes(withCase)).map((c) => c.id)).toEqual([old.id]);
    const [heldRow, ...restHeld] = await failureRows(withCase);
    const [runRow, ...restRun] = await failureRows(without);
    expect([...restHeld, ...restRun]).toEqual([]);
    expect(heldRow).toMatchObject({ entityType: 'PriceBrake', entityId: variantKey(keyOf(withCase)) });
    expect(heldRow.after).toEqual({ state: 'held', cardId: withCase, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', at: expect.any(String) });
    expect(runRow).toMatchObject({ entityType: 'PriceBrake', entityId: variantKey(keyOf(without)) });
    expect(runRow.after).toEqual({ state: 'run', cardId: without, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', at: expect.any(String) });
    expect(errorsOf(errors, withCase)).toEqual([expect.stringContaining('falló tras 3 intento(s); conserva su caso y sigue retenida')]);
    expect(errorsOf(errors, without)).toEqual([expect.stringContaining('falló tras 3 intento(s); no se pudo revisar: puede estar publicado sin revisar')]);
  });
});
