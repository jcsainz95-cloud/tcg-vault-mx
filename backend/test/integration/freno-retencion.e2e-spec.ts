/**
 * E2E — §FRENO-RETENCION (API_CONTRACT_FRENO_RETENCION, COR-S6) — 💰 una escritura fallida no suelta una retención de precio.
 * El fallo se pone EN LA BASE (trigger sobre `PriceReviewCase`), no con un doble de Prisma: un doble no intercepta la transacción.
 * El trigger solo toca las cartas del set de esta suite. La suite corre en banda (como toda la integración).
 */
import { randomUUID } from 'crypto';
import { PriceAxis } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { PriceReviewService } from '../../src/modules/pricing/price-review.service';
import { SaleDecisionService, SaleItem, isPricePending } from '../../src/modules/pricing/sale-decision.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { decideLock } from '../../src/common/robust-market';
import { variantKey } from '../../src/common/variant-key';
import { SEALED_SALE_PRICE_INCLUDE } from '../../src/common/money';

/** Base retenida, candidato del caso abierto y candidato nuevo (inventados). */
const BASE = 10_000;
const OLD = 100_000;
const NEW = 200_000;
const RACES = 30;

describe('E2E — §FRENO-RETENCION: una escritura fallida no suelta una retención', () => {
  let h: E2EHarness;
  let adminId: string;
  let ingest: PriceIngestService;
  let review: PriceReviewService;
  const run = randomUUID().slice(0, 8);
  let setId: string;
  let seq = 0;
  const cardIds: string[] = [];
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const daysAgo = (n: number) => new Date(new Date(`${ymd(new Date())}T00:00:00.000Z`).getTime() - n * 86_400_000);

  async function card(): Promise<string> {
    seq += 1;
    const c = await h.prisma.card.create({
      data: {
        externalId: `frr-${run}-${seq}`,
        setId,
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
  async function variant(today = NEW): Promise<string> {
    const k = await card();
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
  const sweep = (...ids: string[]) =>
    (ingest as unknown as { runPriceCandado(k: ReturnType<typeof keyOf>[]): Promise<void> }).runPriceCandado(ids.map(keyOf));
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

  /** Toda alta de caso de las cartas de esta suite la rechaza la BASE. */
  async function rejectInserts(): Promise<void> {
    await h.prisma.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION frr_reject() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
         IF EXISTS (SELECT 1 FROM "Card" WHERE id = NEW."cardId" AND "setId" = '${setId}') THEN RAISE EXCEPTION 'frr: alta rechazada'; END IF;
         RETURN NEW; END $$`,
    );
    await h.prisma.$executeRawUnsafe(`CREATE TRIGGER frr_reject BEFORE INSERT ON "PriceReviewCase" FOR EACH ROW EXECUTE FUNCTION frr_reject()`);
  }
  const dropTriggers = async () => {
    await h.prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS frr_reject ON "PriceReviewCase"');
  };

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    adminId = (await h.prisma.user.findFirstOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })).id;
    ingest = h.app.get(PriceIngestService);
    review = h.app.get(PriceReviewService);
    setId = (await h.prisma.cardSet.create({ data: { externalId: `frr-${run}`, name: `Set Retencion ${run}` } })).id;
  }, 180_000);

  afterEach(async () => {
    await dropTriggers();
  });

  afterAll(async () => {
    if (!h) return;
    await dropTriggers();
    await h.app.get((await import('../../src/modules/pricing/listing-price.service')).ListingPriceService).idle();
    await h.prisma.inventoryItem.deleteMany({ where: { folio: { startsWith: `FRR-${run}-` } } }).catch(() => undefined);
    await h.prisma.priceReviewCase.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } }).catch(() => undefined);
    await h.prisma.cardSet.deleteMany({ where: { id: setId } }).catch(() => undefined);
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
      await rejectInserts();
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
});
