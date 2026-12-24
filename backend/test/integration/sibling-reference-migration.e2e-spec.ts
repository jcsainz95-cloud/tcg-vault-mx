/**
 * sibling-reference-migration.e2e-spec.ts — 💰 §REFERENCIA-HERMANA RH-8 (§4/§5): la migración `…_sibling_reference_cases` sobre
 * Postgres REAL. Las filas salen de los escritores reales (`persistMarketReference`, `recordArbiterDecision`, `resolve` «Aceptar» y
 * «Precio a mano»). FX fija 20 MXN/USD: normal 106000, hermana 2061000 / 7300.
 */
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Finish, PriceAxis, PriceReviewStatus } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { FxService } from '../../src/modules/pricing/fx.service';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { PriceReviewService } from '../../src/modules/pricing/price-review.service';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { releaseTcgcsvRow } from '../../src/modules/pricing/providers/tcgcsv-group-match';

jest.setTimeout(120_000);

const SQL = readFileSync(join(__dirname, '..', '..', 'prisma', 'migrations', '20270117000000_sibling_reference_cases', 'migration.sql'), 'utf8');
const FX = { rate: 20, bufferPct: 0 };
const N = 106_000;
const HIGH = 2_061_000;
const LOW = 7_300;
const run = randomUUID().slice(0, 6);

describe('E2E — §REFERENCIA-HERMANA RH-8: la migración de los datos ya contaminados', () => {
  let h: E2EHarness;
  let pricing: PricingService;
  let review: PriceReviewService;
  let listing: ListingPriceService;
  let adminId: string;
  let setId: string;
  let pid = 90_000_000 + Math.floor(Math.random() * 5_000_000);
  let seq = 0;
  const cardIds: string[] = [];

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    pricing = h.app.get(PricingService);
    review = h.app.get(PriceReviewService);
    listing = h.app.get(ListingPriceService);
    jest.spyOn(h.app.get(FxService), 'getCurrent').mockResolvedValue({ ...FX, source: 'banxico', effectiveDate: new Date().toISOString().slice(0, 10) } as never);
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
    setId = (await h.prisma.cardSet.create({ data: { externalId: `rhm-${run}`, name: `RH migración ${run}` } })).id;
  });

  afterAll(async () => {
    if (!h) return;
    await listing.idle();
    const items = (await h.prisma.inventoryItem.findMany({ where: { cardId: { in: cardIds } }, select: { id: true } })).map((i) => i.id);
    await h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: items } } });
    await h.prisma.inventoryItem.deleteMany({ where: { id: { in: items } } });
    await h.prisma.priceReviewCase.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.cardProduct.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
    await h.prisma.cardSet.deleteMany({ where: { id: setId } });
    await h.close();
  });

  interface C {
    id: string;
    normal: string | null;
    sister: string | null;
  }
  async function card(opts: { normal?: boolean; sister?: boolean } = {}): Promise<C> {
    seq += 1;
    const c = await h.prisma.card.create({ data: { externalId: `rhm-${run}-${seq}`, setId, name: `M${seq}`, number: String(seq), availableFinishes: ['holofoil'], rarity: 'Rare', rarityCanonical: 'Rare' } });
    cardIds.push(c.id);
    const make = async (kind: 'set_base' | 'stamped') =>
      (await h.prisma.cardProduct.create({ data: { cardId: c.id, tcgplayerProductId: (pid += 1), kind, name: `M${seq} ${kind}`, finishes: ['holofoil'], ...(kind === 'stamped' ? { stampType: 'staff' as const } : {}) } })).id;
    return { id: c.id, normal: opts.normal === false ? null : await make('set_base'), sister: opts.sister === false ? null : await make('stamped') };
  }
  /** La fila diaria de un producto, por el escritor real del barrido. */
  const write = (c: C, product: string, mxn: number) =>
    pricing.persistMarketReference(c.id, 'holofoil', releaseTcgcsvRow({ groupId: null, via: 'confirmed' }, false, { marketCents: mxn / FX.rate, currency: 'USD' as const, source: 'tcgcsv_singles' as const })!, FX, product);
  const key = (c: C) => ({ cardId: c.id, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'holofoil' as Finish, cardProductId: null, sealedProductId: null });
  /** Un caso por el camino real del candado. */
  async function openCase(c: C, proposed: number, baseline: number | null): Promise<string> {
    const id = await review.recordArbiterDecision(
      key(c),
      PriceAxis.sell,
      { robustMarketMxnCents: proposed || null, sourceCount: 1, familyCount: 1, consensus: false, medianSource: 'tcgcsv_singles', freshestCapturedDate: null, quotes: [{ source: 'tcgcsv_singles', family: 'tcgplayer', priceMxnCents: proposed, capturedDate: new Date().toISOString().slice(0, 10), stale: false }] as never },
      { outcome: 'review', publishMxnCents: null, conservedMxnCents: baseline, jumpFactorMilli: 0, openCase: true },
    );
    return id!;
  }
  const piece = (c: C) =>
    h.prisma.inventoryItem.create({
      data: { folio: `RHM-${run}-${(seq += 1)}`, cardId: c.id, productType: 'raw', rawCondition: 'NM', finish: 'holofoil', ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date() },
    });
  const migrate = () => h.prisma.$executeRawUnsafe(SQL);
  const statusOf = async (id: string) => h.prisma.priceReviewCase.findUniqueOrThrow({ where: { id }, select: { status: true, resolvedAction: true } });
  const census = async () => {
    const rows = await h.prisma.auditLog.findMany({ where: { action: 'pricing.sibling_reference.census' } });
    expect(rows).toHaveLength(1);
    return rows[0].after as Record<string, number>;
  };
  const dropCensus = () => h.prisma.auditLog.deleteMany({ where: { action: 'pricing.sibling_reference.census' } });
  const snapshot = async () => ({
    cases: await h.prisma.priceReviewCase.findMany({ where: { cardId: { in: cardIds } }, orderBy: { id: 'asc' } }),
    refs: await h.prisma.priceReference.findMany({ where: { cardId: { in: cardIds } }, orderBy: { id: 'asc' } }),
    logs: await h.prisma.auditLog.count({ where: { action: { startsWith: 'pricing.review.sibling' } } }),
    census: await census(),
  });

  it('cierra el contaminado, respeta la retención limpia, borra la fila de «Aceptar», segunda pasada 0 y censo', async () => {
    // Punto de partida (otras suites comparten la BD): el censo se compara por diferencia.
    await dropCensus();
    await migrate();
    const before = await census();
    await dropCensus();

    // ── contaminados ──
    const noBase = await card(); // sin base, propuesto = hermana
    await write(noBase, noBase.normal!, N);
    await write(noBase, noBase.sister!, HIGH);
    const idNoBase = await openCase(noBase, HIGH, null);
    const baseSister = await card(); // base heredada de la hermana (kept)
    await write(baseSister, baseSister.normal!, N);
    await write(baseSister, baseSister.sister!, LOW);
    const idBaseSister = await openCase(baseSister, N, LOW);
    await h.prisma.priceReviewCase.update({ where: { id: idBaseSister }, data: { status: PriceReviewStatus.kept } });
    const propSister = await card(); // base sana, propuesto = hermana
    await write(propSister, propSister.normal!, N);
    await write(propSister, propSister.sister!, HIGH);
    const idPropSister = await openCase(propSister, HIGH, N);

    // ── «Aceptar» con la cifra de la hermana (con y sin fila normal) y caso heredado encima ──
    const accepted = async (withNormalRow: boolean) => {
      const c = await card();
      if (withNormalRow) await write(c, c.normal!, N);
      await write(c, c.sister!, HIGH);
      const first = await openCase(c, HIGH, withNormalRow ? N : null);
      await review.resolve(first, 'accept', undefined, adminId);
      const row = (await h.prisma.priceReviewCase.findUniqueOrThrow({ where: { id: first } })).resolvedPriceRefId!;
      expect(await h.prisma.priceReference.findUniqueOrThrow({ where: { id: row } })).toMatchObject({ cardProductId: null, priceUsdCents: null, priceMxnCents: HIGH, isManualOverride: false });
      // La base heredada: la de la hermana. Con fila normal el propuesto ya es el de la normal ⇒ solo lo cierra excluir la fila de «Aceptar».
      const later = await openCase(c, withNormalRow ? N : LOW, HIGH);
      return { c, row, later, first };
    };
    const accWith = await accepted(true);
    const accWithout = await accepted(false);
    // ── caducado con la cifra de la hermana (no escribió fila) ──
    const expired = async (withNormalRow: boolean) => {
      const c = await card();
      if (withNormalRow) await write(c, c.normal!, N);
      await write(c, c.sister!, HIGH);
      const old = await openCase(c, HIGH, withNormalRow ? N : null);
      await h.prisma.priceReviewCase.update({ where: { id: old }, data: { status: PriceReviewStatus.superseded, resolvedAction: 'auto_expire', resolvedAt: new Date(Date.now() - 86_400_000) } });
      return { c, old, later: await openCase(c, N, HIGH) };
    };
    const expWith = await expired(true);
    const expWithout = await expired(false);

    // ── limpios: ninguno se toca ──
    const clean = await card(); // retención legítima: la propia normal saltó
    await write(clean, clean.normal!, N);
    await write(clean, clean.sister!, HIGH);
    await h.prisma.priceReference.updateMany({ where: { cardId: clean.id }, data: { capturedDate: new Date('2026-01-01'), evidenceDate: new Date('2026-01-01') } });
    await write(clean, clean.normal!, 600_000);
    const idClean = await openCase(clean, 600_000, N);
    const noProposal = await card(); // propuesto 0 (sin mercado) con base sana
    await write(noProposal, noProposal.normal!, N);
    await write(noProposal, noProposal.sister!, HIGH);
    const idNoProposal = await openCase(noProposal, 0, N);
    const noNormal = await card({ normal: false }); // carta sin producto normal: la excepción
    await write(noNormal, noNormal.sister!, HIGH);
    const idNoNormal = await openCase(noNormal, HIGH, null);
    const noSister = await card({ sister: false });
    await write(noSister, noSister.normal!, N);
    const idNoSister = await openCase(noSister, HIGH, null);
    const manual = await card(); // «Precio a mano» con la misma cifra de la hermana: es del dueño
    await write(manual, manual.sister!, HIGH);
    const idManual = await openCase(manual, HIGH, null);
    await review.resolve(idManual, 'manual', HIGH, adminId);
    const legit = await card(); // «Aceptar» legítimo (la normal subió): su fila se queda
    await write(legit, legit.normal!, 600_000);
    await write(legit, legit.sister!, HIGH);
    const idLegit = await openCase(legit, 600_000, N);
    await review.resolve(idLegit, 'accept', undefined, adminId);

    // ── piezas en venta ──
    const piecePriced = await piece(accWith.c);
    const pieceOrphan = await piece(accWithout.c);
    await piece(noNormal);

    await listing.idle();
    const rowsBefore = await h.prisma.priceReference.count({ where: { cardId: { in: cardIds } } });
    await migrate();

    const closed = { status: 'superseded', resolvedAction: 'sibling_reference' };
    for (const id of [idNoBase, idBaseSister, idPropSister, accWith.later, accWithout.later, expWith.later, expWithout.later]) expect(await statusOf(id)).toEqual(closed);
    for (const id of [idClean, idNoProposal, idNoNormal, idNoSister]) expect((await statusOf(id)).status).toBe('open');
    expect((await statusOf(accWith.first)).status).toBe('accepted');
    expect((await statusOf(expWith.old)).resolvedAction).toBe('auto_expire');

    // la fila de «Aceptar» contaminada se borra (con sus valores en bitácora); «a mano» y el «Aceptar» legítimo se quedan
    expect(await h.prisma.priceReference.findUnique({ where: { id: accWith.row } })).toBeNull();
    expect(await h.prisma.priceReference.findUnique({ where: { id: accWithout.row } })).toBeNull();
    expect(await h.prisma.priceReference.count({ where: { cardId: manual.id, isManualOverride: true, priceMxnCents: HIGH } })).toBe(1);
    expect(await h.prisma.priceReference.count({ where: { cardId: legit.id, cardProductId: null, priceMxnCents: 600_000 } })).toBe(1);
    expect(await h.prisma.priceReference.count({ where: { cardId: { in: cardIds } } })).toBe(rowsBefore - 2);

    const closedLog = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'pricing.review.sibling_closed', entityId: idBaseSister } });
    expect(closedLog).toMatchObject({ entityType: 'PriceReviewCase', actorUserId: null, before: { status: 'kept', baselineMxnCents: LOW, proposedMxnCents: N }, after: { cardId: baseSister.id, finish: 'holofoil' } });
    const delLog = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'pricing.review.sibling_accept_deleted', entityId: accWith.row } });
    expect(delLog).toMatchObject({ entityType: 'PriceReference', before: { cardId: accWith.c.id, priceMxnCents: HIGH, source: 'tcgcsv_singles' }, after: { caseId: accWith.first } });

    const after = await census();
    const delta = Object.fromEntries(Object.keys(after).map((k) => [k, after[k] - before[k]]));
    process.stdout.write(`CENSO ${JSON.stringify(after)}\nCENSO-DELTA ${JSON.stringify(delta)}\n`);
    expect(delta).toEqual({
      cardsWithNormalAndSister: 11, // todas menos la sin normal y la sin hermana
      liveCasesInThoseCards: 9, // 7 contaminados + limpio + propuesto 0
      closedCases: 7,
      closedCards: 7,
      acceptedCasesInThoseCards: 3, // 2 contaminados + 1 legítimo
      deletedAcceptRows: 2,
      listedNormalPieces: 2,
      listedNormalPiecesWithoutPrice: 1,
      cardsWithoutNormalProductWithListed: 1,
      cardsWithSisterWithoutNormalWithListed: 1,
    });

    // La venta después de migrar: con fila normal, el precio de la normal; sin ninguna, «precio pendiente» (deja de venderse).
    await listing.run('manual_price', [piecePriced.id, pieceOrphan.id]);
    await listing.idle();
    expect((await h.prisma.listingPrice.findFirst({ where: { inventoryItemId: piecePriced.id } }))?.unitPriceCents).toBe(148_300);
    expect((await h.prisma.listingPrice.findFirst({ where: { inventoryItemId: pieceOrphan.id } }))?.unitPriceCents ?? null).toBeNull();

    // Segunda pasada: 0 cambios (casos, filas, bitácora y censo idénticos).
    const first = await snapshot();
    await migrate();
    expect(await snapshot()).toEqual(first);
  });
});
