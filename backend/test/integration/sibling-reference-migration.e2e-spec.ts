/**
 * sibling-reference-migration.e2e-spec.ts — 💰 §REFERENCIA-HERMANA RH-8 (§4/§5): la migración `…_sibling_reference_cases` sobre
 * Postgres REAL. Las filas salen de los escritores reales (`persistMarketReference`, `recordArbiterDecision`, `resolve` «Aceptar» y
 * «Precio a mano»). FX fija 20 MXN/USD: normal 106000, hermana 2061000 / 7300.
 */
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Finish, PriceAxis, PriceReviewStatus, PrismaClient } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { FxService } from '../../src/modules/pricing/fx.service';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { PriceReviewService } from '../../src/modules/pricing/price-review.service';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { AutoLinkPriceGate } from '../../src/modules/pricing/auto-link-price-gate.service';
import { AUDIT_DETAIL_ACTIONS } from '../../src/modules/settings/settings.controller';
import { releaseTcgcsvRow } from '../../src/modules/pricing/providers/tcgcsv-group-match';

jest.setTimeout(300_000);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ACTIONS = [
  'pricing.sibling_reference.census',
  'pricing.review.sibling_closed',
  'pricing.review.sibling_accept_deleted',
  'pricing.review.sibling_deferred',
  'pricing.sibling_hold',
];
const CENSUS_KEYS = [
  'acceptedCasesInThoseCards', 'cardsWithNormalAndSister', 'cardsWithSisterWithoutNormalWithListed', 'cardsWithoutNormalProductWithListed', 'closedCards', 'closedCases',
  'deferredCases', 'deferredRows', 'deletedAcceptRows', 'finalPassCases', 'finalPassRows', 'listedNormalPieces', 'listedNormalPiecesWithoutPrice', 'liveCasesInThoseCards',
];
/** RH-15: la lista de acciones con detalle, literal (15 previas + las cinco del lote). Una sexta nueva la pone roja. */
const DETAIL_ACTIONS = [
  'order.settle_item_not_reserved', 'order.settle_item_replaced', 'order.settle_item_transferred', 'order.settle_item_recovered',
  'order.settle_item_attention', 'order.settle_inventory_anomaly', 'order.orphan_pi', 'order.sweep_no_pi', 'order.sweep_blocked',
  'order.remedy_item', 'vault.orphan_scan', 'vault.orphan_repaired', 'vault.orphan_replaced', 'vault.orphan_attention', 'vault.orphan_repair_run',
  ...ACTIONS,
];

const SQL = readFileSync(join(__dirname, '..', '..', 'prisma', 'migrations', '20270117000000_sibling_reference_cases', 'migration.sql'), 'utf8');
/** Las sentencias del archivo (corta en `;` fuera de comentarios, comillas y bloques `$x$`), como van en la misma conexión. */
function statements(sql: string): string[] {
  const out: string[] = [];
  const token = /--[^\n]*|'(?:[^']|'')*'|(\$[a-z]*\$)[\s\S]*?\1|;/g;
  let from = 0;
  for (let m = token.exec(sql); m; m = token.exec(sql)) {
    if (m[0] !== ';') continue;
    out.push(sql.slice(from, m.index).trim());
    from = m.index + 1;
  }
  const rest = sql.slice(from).replace(/--[^\n]*/g, '').trim();
  return rest ? [...out, sql.slice(from).trim()] : out;
}
const CUT = "interval '75 seconds'";
/** `RH_REAL=1`: los escenarios que agotan el plazo corren el archivo TAL CUAL (medición a mano, ~80 s cada uno). */
const REAL = process.env.RH_REAL === '1';
/** El mismo SQL con el plazo de 75 s sustituido (exactamente UNA aparición). */
function withCut(seconds: number): string {
  if (REAL) return SQL;
  const parts = SQL.split(CUT);
  if (parts.length !== 2) throw new Error(`se esperaba UNA aparición de ${CUT}: ${parts.length - 1}`);
  return parts.join(`interval '${seconds} seconds'`);
}
/** Cliente de UNA conexión: las sentencias del archivo comparten sesión, como en `migrate deploy`. */
function oneConnection(limit = 1): PrismaClient {
  const url = new URL(process.env.DATABASE_URL!);
  url.searchParams.set('connection_limit', String(limit));
  url.searchParams.set('pool_timeout', '60');
  return new PrismaClient({ datasourceUrl: url.toString() });
}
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
  /** La sesión que corre la migración: sin `lock_timeout` ni ajustes propios. */
  let runner: PrismaClient;

  beforeAll(async () => {
    h = await E2EHarness.create();
    runner = oneConnection();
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
    await runner.$disconnect();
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
  async function migrate(sql = SQL, client = runner): Promise<void> {
    try {
      for (const st of statements(sql)) await client.$executeRawUnsafe(st);
    } catch (e) {
      await client.$executeRawUnsafe('RESET statement_timeout'); // si el `DO` falla, el `SET` ya corrió
      throw e;
    }
  }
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
      deferredCases: 0,
      deferredRows: 0,
      finalPassCases: 0,
      finalPassRows: 0,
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

  // ───────────────────────────── el servidor viejo escribiendo a la vez (§4: exactitud y reintento) ─────────────────────────────

  /** Dos casos contaminados (A < B por id), sin base. */
  async function twoCases(): Promise<{ a: string; b: string }> {
    const one = async () => {
      const c = await card();
      await write(c, c.normal!, N);
      await write(c, c.sister!, HIGH);
      return openCase(c, HIGH, null);
    };
    const [x, y] = [await one(), await one()].sort();
    return { a: x, b: y };
  }
  /** Un caso contaminado «abierto» y el paso «Aceptar» REAL dentro de la transacción del llamador (lo que hace `resolve`). */
  async function acceptable() {
    const c = await card();
    await write(c, c.normal!, N);
    await write(c, c.sister!, HIGH);
    return { c, id: await openCase(c, HIGH, null) };
  }
  async function acceptIn(tx: Parameters<Parameters<PrismaClient['$transaction']>[0]>[0], c: C, id: string): Promise<string> {
    await tx.priceReviewCase.updateMany({ where: { id, status: PriceReviewStatus.open }, data: { status: PriceReviewStatus.accepted, resolvedAction: 'accept', resolvedByUserId: adminId, resolvedAt: new Date() } });
    const { ref } = await pricing.promoteRobustReference({ cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', priceMxnCents: HIGH, source: 'tcgcsv_singles', tx });
    await tx.priceReviewCase.update({ where: { id }, data: { resolvedPriceRefId: ref.id } });
    return ref.id;
  }
  type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
  /** Qué hace la migración ahora: `pausa` (`pg_sleep` entre intentos), `candado` (esperando uno) o `fin` (terminó sin verse). */
  async function migrationState(running: Promise<unknown>): Promise<'pausa' | 'candado' | 'fin'> {
    let over = false;
    void running.then(() => (over = true), () => (over = true));
    for (let i = 0; i < 1200 && !over; i += 1) {
      // El texto de la sentencia del `DO` empieza por su comentario (pg_stat_activity lo trunca a 1 KB).
      const rows = await h.prisma.$queryRaw<{ t: string; e: string }[]>`SELECT wait_event_type AS t, wait_event AS e FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND query LIKE '%§REFERENCIA-HERMANA%' AND pid <> pg_backend_pid()`;
      if (rows.some((r) => r.t === 'Lock')) return 'candado';
      if (rows.some((r) => r.e === 'PgSleep')) return 'pausa';
      await sleep(20);
    }
    return 'fin';
  }
  /** Candado de fila sin cambiar nada (lo que un escritor ajeno retiene mientras no confirma). */
  const lockCase = (tx: Tx, id: string) => tx.$executeRaw`UPDATE "PriceReviewCase" SET "gradeKey" = "gradeKey" WHERE "id" = ${id}`;
  const lockRow = (tx: Tx, id: string) => tx.$executeRaw`UPDATE "PriceReference" SET "gradeKey" = "gradeKey" WHERE "id" = ${id}`;
  /** Un rival que toma lo que `take` pida y no confirma hasta `release()` (o el tope). Vuelve cuando ya lo tiene. */
  async function holding(take: (tx: Tx) => Promise<unknown>, capMs = 150_000): Promise<{ release: () => Promise<void> }> {
    const rival = new PrismaClient();
    let locked!: () => void;
    let open!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    const gate = new Promise<void>((r) => (open = r));
    const tx = rival.$transaction(
      async (t) => {
        await take(t);
        locked();
        await gate;
      },
      { timeout: capMs + 30_000 },
    );
    const cap = setTimeout(() => open(), capMs);
    await Promise.race([isLocked, tx]);
    return {
      release: async () => {
        clearTimeout(cap);
        open();
        await tx;
        await rival.$disconnect();
      },
    };
  }
  const closedLogs = (ids: string[]) => h.prisma.auditLog.count({ where: { action: 'pricing.review.sibling_closed', entityId: { in: ids } } });
  const rowExists = async (id: string) => (await h.prisma.priceReference.findUnique({ where: { id } })) != null;
  const deferredOf = (ids: string[]) =>
    h.prisma.auditLog.findMany({ where: { action: 'pricing.review.sibling_deferred', entityId: { in: ids } }, orderBy: { entityId: 'asc' }, select: { entityType: true, entityId: true, before: true, after: true } });
  const timed = async (p: () => Promise<void>) => {
    const t0 = Date.now();
    const error = await p().then(() => null, (e: Error) => e.message.slice(-300));
    return { error, ms: Date.now() - t0 };
  };
  /** Aplica lo pendiente de pruebas anteriores y deja en cero los asientos de cierre/borrado/diferidos y el censo (se cuenta sobre ellos). */
  const settle = async () => {
    await migrate();
    await h.prisma.auditLog.deleteMany({ where: { action: { in: ['pricing.review.sibling_closed', 'pricing.review.sibling_accept_deleted', 'pricing.review.sibling_deferred'] } } });
    await dropCensus();
  };
  /** Una carta contaminada con la fila que dejó un «Aceptar» (candidata a borrar). */
  async function acceptedRow(): Promise<{ c: C; caseId: string; row: string }> {
    const acc = await acceptable();
    let row = '';
    await h.prisma.$transaction(async (tx) => {
      row = await acceptIn(tx, acc.c, acc.id);
    });
    return { c: acc.c, caseId: acc.id, row };
  }

  it('el archivo: tres sentencias (`SET`, `DO`, `RESET`) y un plazo de 75 s, escrito una sola vez', () => {
    expect(statements(SQL).map((x) => x.replace(/--[^\n]*\n/g, '').trim().split('\n')[0])).toEqual(['SET statement_timeout = 0', 'DO $$', 'RESET statement_timeout']);
    expect(SQL.split(CUT)).toHaveLength(2);
  });

  it('RH-12 un «Aceptar» ajeno sin confirmar al arrancar: no se asienta como cerrado y su fila se borra', async () => {
    await settle();
    const { c, id } = await acceptable();
    const rival = new PrismaClient();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let refId = '';
    let held!: () => void;
    const isHeld = new Promise<void>((r) => (held = r));
    const accept = rival.$transaction(
      async (tx) => {
        refId = await acceptIn(tx, c, id);
        held();
        await gate;
      },
      { timeout: 60_000 },
    );
    await Promise.race([isHeld, accept]);
    const run1 = migrate();
    try {
      expect(await migrationState(run1)).not.toBe('fin');
    } finally {
      release();
      await Promise.allSettled([accept, run1]);
      await rival.$disconnect();
    }
    await Promise.all([accept, run1]);
    expect((await statusOf(id)).status).toBe('accepted');
    expect(await closedLogs([id])).toBe(0);
    expect((await census()).closedCases).toBe(0);
    expect(await h.prisma.priceReference.findUnique({ where: { id: refId } })).toBeNull();
    expect(await h.prisma.auditLog.count({ where: { action: 'pricing.review.sibling_accept_deleted', entityId: refId } })).toBe(1);
  });

  it(`RH-13 sin ciclo: no espera la fila retenida, suelta lo tomado y el rival escribe mientras duerme (${process.env.RH13_N ?? 5} veces)`, async () => {
    const times = Number(process.env.RH13_N ?? 5);
    const results: string[] = [];
    for (let i = 0; i < times; i += 1) {
      await settle();
      const { a, b } = await twoCases(); // los toma por id: A y luego B
      const rival = new PrismaClient();
      let locked!: () => void;
      let go!: () => void;
      const isLocked = new Promise<void>((r) => (locked = r));
      const paused = new Promise<void>((r) => (go = r));
      const other = rival.$transaction(
        async (tx) => {
          await lockCase(tx, b);
          locked();
          await paused;
          await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '500ms'");
          await lockCase(tx, a); // sin esperar: la migración no retiene nada mientras duerme
        },
        { timeout: 60_000 },
      );
      await Promise.race([isLocked, other]);
      const sql = migrate();
      const outcome = Promise.allSettled([sql, other]);
      let state = '';
      try {
        state = await migrationState(sql);
      } finally {
        go();
      }
      const [mine, theirs] = await outcome;
      await rival.$disconnect();
      const st = [(await statusOf(a)).status, (await statusOf(b)).status].join('+');
      results.push(`visto=${state} sql=${mine.status === 'fulfilled' ? 'ok' : String((mine as PromiseRejectedResult).reason).slice(-160)} rival=${theirs.status} casos=${st} asientos=${await closedLogs([a, b])}`);
    }
    expect(results).toEqual(Array(times).fill('visto=pausa sql=ok rival=fulfilled casos=superseded+superseded asientos=2'));
  });

  it('RH-14 archivo tal cual, B retenida todo el tiempo: 75 a 90 s sin error, A corregida en la última pasada y B diferida', async () => {
    await settle();
    const { a, b } = await twoCases();
    const rival = await holding((tx) => lockCase(tx, b), 100_000);
    const r = await timed(() => migrate());
    await rival.release();
    process.stdout.write(`RH14 ms=${r.ms} censo=${r.error == null ? JSON.stringify(await census()) : 'sin censo'}\n`);
    expect(r.error).toBeNull();
    expect(r.ms).toBeGreaterThanOrEqual(75_000);
    expect(r.ms).toBeLessThanOrEqual(90_000);
    expect([(await statusOf(a)).status, (await statusOf(b)).status]).toEqual(['superseded', 'open']);
    expect([await closedLogs([a]), await closedLogs([b])]).toEqual([1, 0]);
    const deferred = await deferredOf([a, b]);
    expect(deferred).toEqual([{ entityType: 'PriceReviewCase', entityId: b, before: null, after: { attempts: expect.any(Number), sqlstate: '55P03' } }]);
    const attempts = (deferred[0].after as { attempts: number }).attempts;
    expect(attempts).toBeGreaterThan(60); // uno por segundo durante 75 s
    expect(attempts).toBeLessThanOrEqual(76);
    expect(await census()).toMatchObject({ closedCases: 1, finalPassCases: 1, finalPassRows: 0, deferredCases: 1, deferredRows: 0 });
    await settle(); // sin el candado ajeno se aplica
    expect((await statusOf(b)).status).toBe('superseded');
  });

  it('RH-14 otro error (`check_violation`) a mitad del bloque: el SQL falla y no deja nada', async () => {
    await settle();
    await acceptedRow();
    const { a, b } = await twoCases();
    const before = await h.prisma.auditLog.count({ where: { action: { startsWith: 'pricing.' } } });
    // Falla el asiento del BORRADO, con el cierre ya hecho dentro del mismo intento.
    await h.prisma.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT "zz_rh14" CHECK ("action" <> 'pricing.review.sibling_accept_deleted') NOT VALID`);
    let error: string | null;
    try {
      error = await migrate().then(() => null, (e: Error) => e.message);
    } finally {
      await h.prisma.$executeRawUnsafe(`ALTER TABLE "AuditLog" DROP CONSTRAINT "zz_rh14"`);
    }
    expect(error).toMatch(/zz_rh14/);
    expect([(await statusOf(a)).status, (await statusOf(b)).status]).toEqual(['open', 'open']);
    expect(await h.prisma.auditLog.count({ where: { action: { startsWith: 'pricing.' } } })).toBe(before);
    await settle();
  });

  it('RH-16 `AuditLog` retenida (`SHARE`) y sesión sin `lock_timeout`: termina sin error y sin escribir nada', async () => {
    await settle();
    const acc = await acceptedRow();
    const { a } = await twoCases();
    const shown = await runner.$queryRawUnsafe<{ lock_timeout: string }[]>('SHOW lock_timeout');
    expect(shown[0].lock_timeout).toBe('0');
    const bound = REAL ? 105_000 : 35_000;
    const before = await h.prisma.auditLog.count();
    const rival = await holding((tx) => tx.$executeRawUnsafe('LOCK TABLE "AuditLog" IN SHARE MODE'), bound + 15_000);
    const r = await timed(() => migrate(withCut(6)));
    const written = (await h.prisma.auditLog.count()) - before;
    await rival.release();
    process.stdout.write(`RH16 ms=${r.ms}\n`);
    expect(r.error).toBeNull();
    expect(r.ms).toBeLessThanOrEqual(bound);
    expect(written).toBe(0);
    expect((await statusOf(a)).status).toBe('open');
    expect(await rowExists(acc.row)).toBe(true);
    await settle();
  });

  it('RH-17 `statement_timeout` de 3 s en la base y un caso retenido: difiere sin error y ambos límites quedan como antes', async () => {
    await settle();
    const { a, b } = await twoCases();
    const db = (await h.prisma.$queryRaw<{ d: string }[]>`SELECT current_database() AS d`)[0].d;
    await h.prisma.$executeRawUnsafe(`ALTER DATABASE "${db}" SET statement_timeout = '3s'`);
    const session = oneConnection();
    const limits = async () => (await session.$queryRawUnsafe<{ s: string; l: string }[]>("SELECT current_setting('statement_timeout') AS s, current_setting('lock_timeout') AS l"))[0];
    try {
      const before = await limits();
      expect(before).toEqual({ s: '3s', l: '0' });
      const rival = await holding((tx) => lockCase(tx, b));
      const r = await timed(() => migrate(withCut(6), session));
      await rival.release();
      expect(r.error).toBeNull();
      expect(await limits()).toEqual(before);
    } finally {
      await h.prisma.$executeRawUnsafe(`ALTER DATABASE "${db}" RESET statement_timeout`);
      await session.$disconnect();
    }
    expect([(await statusOf(a)).status, (await statusOf(b)).status]).toEqual(['superseded', 'open']);
    expect((await deferredOf([b])).length).toBe(1);
    await settle();
  });

  /** Carta con dos candidatas: el caso abierto y la fila de un «Aceptar» previo. */
  async function caseAndRow(): Promise<{ caseId: string; row: string }> {
    const acc = await acceptedRow();
    return { caseId: (await openCase(acc.c, HIGH, null))!, row: acc.row };
  }
  /** `applied` (caso cerrado y fila borrada), `untouched` o `HALF`. */
  async function cardState(x: { caseId: string; row: string }): Promise<string> {
    const closed = (await statusOf(x.caseId)).status === 'superseded';
    const gone = !(await rowExists(x.row));
    return closed && gone ? 'applied' : !closed && !gone ? 'untouched' : `HALF(caso=${closed},fila=${gone})`;
  }
  /**
   * El rival retiene las candidatas dadas y, cada 4 s (menos que `lock_timeout`), suelta una y la retoma, en el orden en que se piden;
   * la última no la suelta. Quien ESPERE fila por fila acumula las esperas y nunca termina un intento.
   */
  async function retaking(takes: ((tx: Tx) => Promise<unknown>)[]): Promise<{ stop: () => Promise<void> }> {
    const current = await Promise.all(takes.map(async (take) => holding(take)));
    const slots = current.map((x) => Promise.resolve(x));
    let over = false;
    const loop = (async () => {
      for (let j = 0; !over && takes.length > 1; j = (j + 1) % (takes.length - 1)) {
        const until = Date.now() + 4_000;
        while (!over && Date.now() < until) await sleep(20);
        if (over) break;
        await (await slots[j]).release();
        slots[j] = holding(takes[j]); // si la migración la tiene, espera su turno
      }
    })();
    return {
      stop: async () => {
        over = true;
        await loop;
        for (const slot of slots) await (await slot).release();
      },
    };
  }
  const KS = (process.env.RH18_K ?? '1,3,5,10').split(',').map(Number);

  it.each([...KS.map((k) => [k, 'casos y filas'] as const), [5, 'solo filas'] as const])(
    'RH-18 %i carta(s) retenidas y retomadas (%s): termina a tiempo, las libres aplicadas y ninguna a medias',
    async (k, mode) => {
      await settle();
      const held: { caseId: string; row: string }[] = [];
      for (let i = 0; i < k; i += 1) held.push(await caseAndRow());
      const free = [await caseAndRow(), await caseAndRow()];
      // UNA candidata por carta (la otra queda libre: aplicar por fila dejaría la carta a medias), en el orden en que se toman.
      const rows = held.filter((_, i) => mode === 'solo filas' || i % 2 === 1).map((x) => x.row);
      const cases = held.filter((_, i) => mode !== 'solo filas' && i % 2 === 0).map((x) => x.caseId).sort();
      const rival = await retaking([...cases.map((id) => (tx: Tx) => lockCase(tx, id)), ...rows.map((id) => (tx: Tx) => lockRow(tx, id))]);
      const r = await timed(() => migrate(withCut(8)));
      await rival.stop();
      const states = await Promise.all(held.map(cardState));
      const freeStates = await Promise.all(free.map(cardState));
      process.stdout.write(`RH18 k=${k} ${mode} ms=${r.ms} retenidas=${states.join(',')} libres=${freeStates.join(',')}\n`);
      expect(r.error).toBeNull();
      expect(r.ms).toBeLessThanOrEqual(REAL ? 90_000 : 16_000);
      expect(freeStates).toEqual(['applied', 'applied']);
      expect(states.filter((x) => x !== 'applied' && x !== 'untouched')).toEqual([]);
      const left = states.filter((x) => x === 'untouched').length;
      expect(left).toBeGreaterThan(0);
      expect(await census()).toMatchObject({ deferredCases: left, deferredRows: left });
      expect((await deferredOf(held.flatMap((x) => [x.caseId, x.row]))).length).toBe(2 * left);
      await settle();
    },
  );

  it('RH-18 soltando antes del plazo (70 s de 75 con el archivo tal cual): todo aplicado y `finalPassCases` 0', async () => {
    await settle();
    const cards = [await caseAndRow(), await caseAndRow()];
    const rival = await holding(async (tx) => {
      await lockCase(tx, cards[0].caseId);
      await lockRow(tx, cards[1].row);
    });
    const running = timed(() => migrate(withCut(8)));
    await sleep(REAL ? 70_000 : 4_000);
    await rival.release();
    const r = await running;
    process.stdout.write(`RH18 soltando ms=${r.ms}\n`);
    expect(r.error).toBeNull();
    expect(await Promise.all(cards.map(cardState))).toEqual(['applied', 'applied']);
    expect(await census()).toMatchObject({ finalPassCases: 0, finalPassRows: 0, deferredCases: 0, deferredRows: 0 });
    await settle();
  });

  it('`lock_timeout` de la sesión es el mismo antes y después del `DO`', async () => {
    const one = oneConnection();
    const show = async () => (await one.$queryRawUnsafe<{ lock_timeout: string }[]>('SHOW lock_timeout'))[0].lock_timeout;
    const before = await show();
    await migrate(SQL, one);
    const after = await show();
    await one.$disconnect();
    process.stdout.write(`LOCK_TIMEOUT antes=${before} despues=${after}\n`);
    expect(after).toBe(before);
    await dropCensus();
  });

  // ───────────────────────────── RH-15: el dueño puede leerlo en la bitácora ─────────────────────────────

  it('RH-15 el súper-admin recibe el `before`/`after` de las cinco (con y sin filtro); nadie más', async () => {
    // asientos `sibling_deferred` escritos por el SQL real: una fila y un caso retenidos, otro libre.
    await settle();
    const acc = await acceptedRow();
    const { a, b } = await twoCases();
    const rival = await holding(async (tx) => {
      await lockCase(tx, b);
      await lockRow(tx, acc.row);
    });
    const r = await timed(() => migrate(withCut(3)));
    await rival.release();
    expect(r.error).toBeNull();
    expect((await deferredOf([a, b, acc.row])).map((x) => x.entityType).sort()).toEqual(['PriceReference', 'PriceReviewCase']);
    await settle();
    const gone = await acceptedRow(); // para `sibling_closed` y `sibling_accept_deleted`
    await twoCases();
    await dropCensus();
    const held = await twoCases(); // y diferidos vigentes en la bitácora
    const again = await holding((tx) => lockCase(tx, held.b));
    await migrate(withCut(3));
    await again.release();
    expect(await rowExists(gone.row)).toBe(false);
    await dropCensus();
    // el freno REAL: la fila propia de la hermana y una cotización ×20 de su producto
    const c = await card();
    await write(c, c.sister!, N);
    const gate = h.app.get(AutoLinkPriceGate);
    const verdicts = await gate.evaluate([{ cardId: c.id, finish: 'holofoil', candidateMxnCents: HIGH, cardProductId: c.sister! }]);
    await gate.recordHeld([...verdicts.values()].filter((v) => v.held));
    await migrate(); // censo

    const token = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    type Row = { action: string; entityId: string; before?: unknown; after?: unknown };
    const list = async (query: string, t: string | undefined = token) => h.api('GET', `/admin/audit-log?pageSize=100${query}`, t ? { token: t } : {});
    const rowsOf = async (query: string) => (await list(query)).body as { data: Row[] };
    const unfiltered = (await rowsOf('')).data;
    const stored = async (action: string) => h.prisma.auditLog.findFirstOrThrow({ where: { action }, orderBy: { createdAt: 'desc' } });
    for (const action of ACTIONS) {
      const db = await stored(action);
      const filtered = (await rowsOf(`&action=${action}`)).data;
      for (const [label, rows] of [['filtrado', filtered], ['sin filtro', unfiltered]] as const) {
        const row = rows.find((r) => r.action === action && r.entityId === db.entityId);
        expect([action, label, row?.after ?? 'SIN DETALLE', row?.before ?? null]).toEqual([action, label, db.after, db.before]);
      }
    }
    // el censo: todas sus claves; los 0 son 0 (ni nulos ni ausentes)
    const c1 = (await rowsOf('&action=pricing.sibling_reference.census')).data[0].after as Record<string, unknown>;
    expect(Object.keys(c1).sort()).toEqual(CENSUS_KEYS);
    expect(Object.values(c1).every((v) => typeof v === 'number')).toBe(true);
    expect([c1.deferredCases === Number(c1.deferredCases), c1.closedCases]).toEqual([true, expect.any(Number)]);

    for (const [who, expected] of [['operator', 403], ['customer', 403], [null, 401]] as const) {
      const t = who ? await h.login(E2E_USERS[who].email, E2E_USERS[who].password) : undefined;
      for (const query of ['', ...ACTIONS.map((a) => `&action=${a}`)]) {
        const res = await h.api('GET', `/admin/audit-log?pageSize=100${query}`, t ? { token: t } : {});
        expect([who, query, res.status]).toEqual([who, query, expected]);
        expect(res.text).not.toMatch(/"before"|"after"|MxnCents|deferredCases/);
      }
    }
    expect([...AUDIT_DETAIL_ACTIONS].sort()).toEqual([...DETAIL_ACTIONS].sort());

    // Con todo aplicado y sin nada pendiente, los conteos en cero llegan como 0.
    await h.prisma.auditLog.deleteMany({ where: { OR: [{ action: { startsWith: 'pricing.review.sibling' } }, { action: 'pricing.sibling_reference.census' }] } });
    await migrate();
    const zero = (await rowsOf('&action=pricing.sibling_reference.census')).data[0].after as Record<string, unknown>;
    expect(Object.keys(zero).sort()).toEqual(CENSUS_KEYS);
    expect(zero).toMatchObject({ closedCases: 0, closedCards: 0, deletedAcceptRows: 0, deferredCases: 0, deferredRows: 0 });
    await dropCensus();
  });
});
