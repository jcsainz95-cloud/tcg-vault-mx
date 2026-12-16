import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { EffectiveVariantRow } from '../../common/variant-product';
import type { ReaderBaseRow } from './pattern-plan';

/**
 * §PRICE-PATTERN v2 (punto 6.1) — lectura de BD de la «variante efectiva»: para las cartas dadas que tengan ≥ 1 producto `variant`, trae la fila
 * de mercado VIGENTE (la más fresca) de cada producto con precio > 0 —más los precios genéricos sin producto— y delega la decisión en la
 * función única `effectiveVariantKeys`. Solo cartas con `variant`: el resto de la lectura no cambia ni un byte (alcance acotado, punto 3).
 * `hypotheticalVariantIds`: productos aún `set_base|other` que el job quiere tratar como `variant` (simulación antes de reclasificar).
 */
export async function loadEffectiveVariantRows(
  db: Pick<PrismaService, '$queryRaw'> | Prisma.TransactionClient,
  cardIds: readonly string[],
  opts: { productTypes?: readonly string[]; gradeKeys?: readonly string[]; hypotheticalVariantIds?: readonly string[] } = {},
): Promise<(EffectiveVariantRow & { observedAt: Date; usdCents: number | null })[]> {
  if (cardIds.length === 0) return [];
  const hyp = [...(opts.hypotheticalVariantIds ?? [])];
  const pt = opts.productTypes?.length ? Prisma.sql`AND pr."productType"::text IN (${Prisma.join([...opts.productTypes])})` : Prisma.empty;
  const gk = opts.gradeKeys?.length ? Prisma.sql`AND pr."gradeKey" IN (${Prisma.join([...opts.gradeKeys])})` : Prisma.empty;
  // PPT-22-EXEMPT: decide la variante efectiva por productos `variant` (cardProductId no nulo); PPT escribe con cardProductId nulo y no es voto de patrón.
  const rows = await (db as Pick<PrismaService, '$queryRaw'>).$queryRaw<
    { cardId: string; productType: string; gradeKey: string; finish: string; cardProductId: string | null; kind: string | null; tcgplayerProductId: number | null; cents: number; usdCents: number | null; observedAt: Date }[]
  >(Prisma.sql`
    SELECT DISTINCT ON (pr."cardId", pr."productType", pr."gradeKey", pr."finish", pr."cardProductId")
           pr."cardId", pr."productType"::text AS "productType", pr."gradeKey", pr."finish"::text AS "finish", pr."cardProductId",
           CASE WHEN cp."id" = ANY (${hyp}::text[]) THEN 'variant' ELSE cp."kind"::text END AS "kind",
           cp."tcgplayerProductId", pr."priceMxnCents" AS cents, pr."priceUsdCents" AS "usdCents", COALESCE(pr."evidenceDate", pr."capturedDate") AS "observedAt"
    FROM "PriceReference" pr
    LEFT JOIN "CardProduct" cp ON cp."id" = pr."cardProductId"
    WHERE pr."cardId" IN (${Prisma.join([...cardIds])})
      AND pr."refKind" = 'market'::"PriceRefKind" AND pr."priceMxnCents" > 0
      ${pt} ${gk}
      AND (pr."cardProductId" IS NULL OR cp."kind" IN ('set_base'::"CardProductKind", 'other'::"CardProductKind", 'variant'::"CardProductKind"))
      AND EXISTS (SELECT 1 FROM "CardProduct" v WHERE v."cardId" = pr."cardId" AND (v."kind" = 'variant'::"CardProductKind" OR v."id" = ANY (${hyp}::text[])))
    ORDER BY pr."cardId", pr."productType", pr."gradeKey", pr."finish", pr."cardProductId",
             COALESCE(pr."evidenceDate", pr."capturedDate") DESC, pr."capturedDate" DESC`);
  return rows.map((r) => ({ ...r, cents: Number(r.cents), usdCents: r.usdCents == null ? null : Number(r.usdCents) }));
}

/**
 * Filas de mercado raw NM tal como las conserva la lectura REAL (`getReferencesBatch`, mismo SQL de poda): todo override manual y, de las
 * automáticas de productos `set_base|other` o sin producto, solo las del día MÁS FRESCO del combo (de TODOS los productos y fuentes; sin colapsar
 * por producto). `candidateIds` = los productos a reclasificar: se devuelven marcados (`isCandidate`) porque ANTES del cambio cuentan en la lectura y DESPUÉS ya no; por eso
 * se conservan las filas del día más fresco de TODOS y las del día más fresco de los NO candidatos. Para el plan del job (PP-7 / qa).
 */
export async function loadReaderBaseRows(
  db: Pick<PrismaService, '$queryRaw'> | Prisma.TransactionClient,
  cardIds: readonly string[],
  candidateIds: readonly string[],
): Promise<ReaderBaseRow[]> {
  if (cardIds.length === 0) return [];
  const ex = [...candidateIds];
  // PPT-22-EXEMPT: mismo alcance que la lectura anterior: variante efectiva por cardProductId; PPT (cardProductId nulo) no participa.
  const rows = await (db as Pick<PrismaService, '$queryRaw'>).$queryRaw<
    {
      cardId: string; finish: string; cardProductId: string | null; productExtId: number | null; productName: string | null; cardName: string; cardTcgplayerId: string | null;
      source: string; isManual: boolean; isCandidate: boolean; priceMxnCents: number; capturedDate: Date; evidenceDate: Date | null;
    }[]
  >(Prisma.sql`
    WITH filtered AS (
      SELECT pr."cardId", pr."finish"::text AS "finish", pr."cardProductId", cp."tcgplayerProductId" AS "productExtId", cp."name" AS "productName",
             c."name" AS "cardName", c."tcgplayerId" AS "cardTcgplayerId", pr."source", (pr."isManualOverride" OR pr."source" = 'manual') AS "isManual",
             (pr."cardProductId" IS NOT NULL AND pr."cardProductId" = ANY (${ex}::text[])) AS "isCandidate",
             pr."priceMxnCents", pr."capturedDate", pr."evidenceDate"
      FROM "PriceReference" pr
      LEFT JOIN "CardProduct" cp ON cp."id" = pr."cardProductId"
      JOIN "Card" c ON c."id" = pr."cardId"
      WHERE pr."cardId" IN (${Prisma.join([...cardIds])})
        AND pr."productType" = 'raw'::"ProductType" AND pr."gradeKey" = 'raw:NM' AND pr."refKind" = 'market'::"PriceRefKind"
        AND (pr."cardProductId" IS NULL OR cp."kind" IN ('set_base'::"CardProductKind", 'other'::"CardProductKind"))
    ), ranked AS (
      SELECT filtered.*,
             MAX(CASE WHEN NOT "isManual" THEN COALESCE("evidenceDate", "capturedDate") END) OVER (PARTITION BY "cardId", "finish") AS "maxAutoDate",
             MAX(CASE WHEN NOT "isManual" AND NOT "isCandidate" THEN COALESCE("evidenceDate", "capturedDate") END) OVER (PARTITION BY "cardId", "finish") AS "maxBaseDate"
      FROM filtered
    )
    SELECT "cardId", "finish", "cardProductId", "productExtId", "productName", "cardName", "cardTcgplayerId", "source", "isManual", "isCandidate", "priceMxnCents", "capturedDate", "evidenceDate"
    FROM ranked
    WHERE "isManual" OR COALESCE("evidenceDate", "capturedDate") = "maxAutoDate"
       OR (NOT "isCandidate" AND COALESCE("evidenceDate", "capturedDate") = "maxBaseDate")`);
  return rows.map((r) => ({ ...r, priceMxnCents: Number(r.priceMxnCents) }));
}

/** Candidatos (ids) con alguna fila de mercado FUERA de raw NM (graded u otro tipo): la lectura les aplica la misma «variante efectiva». */
export async function loadNonRawCandidateIds(db: Pick<PrismaService, '$queryRaw'> | Prisma.TransactionClient, candidateIds: readonly string[]): Promise<Set<string>> {
  if (candidateIds.length === 0) return new Set();
  // PPT-22-EXEMPT: pregunta si un producto tiene precios NO raw:NM (existencia por cardProductId); PPT no escribe productos ni graded como mercado.
  const rows = await (db as Pick<PrismaService, '$queryRaw'>).$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT DISTINCT pr."cardProductId" AS id FROM "PriceReference" pr
    WHERE pr."cardProductId" IN (${Prisma.join([...candidateIds])}) AND pr."refKind" = 'market'::"PriceRefKind"
      AND NOT (pr."productType" = 'raw'::"ProductType" AND pr."gradeKey" = 'raw:NM')`);
  return new Set(rows.map((r) => r.id));
}

/**
 * `cardId|finish` con ≥ 1 producto `variant` que NO es candidato y cuyo `finishes` incluye el acabado: lo que la lectura REAL fija como `variantCombo`
 * HOY (mismo `EXISTS` que `getReferencesBatch`), sin el filtro «con precio» que usaba el plan (qa MENOR 6.6).
 */
export async function loadPreVariantCombos(
  db: Pick<PrismaService, '$queryRaw'> | Prisma.TransactionClient,
  cardIds: readonly string[],
  candidateIds: readonly string[],
): Promise<Set<string>> {
  if (cardIds.length === 0) return new Set();
  const rows = await (db as Pick<PrismaService, '$queryRaw'>).$queryRaw<{ cardId: string; finish: string }[]>(Prisma.sql`
    SELECT DISTINCT v."cardId", f::text AS "finish"
    FROM "CardProduct" v CROSS JOIN LATERAL unnest(v."finishes") AS f
    WHERE v."cardId" IN (${Prisma.join([...cardIds])}) AND v."kind" = 'variant'::"CardProductKind" AND NOT (v."id" = ANY (${[...candidateIds]}::text[]))`);
  return new Set(rows.map((r) => `${r.cardId}|${r.finish}`));
}

/** Estados NO terminales de una pieza (siguen en nuestras manos o en camino al cliente). */
export const LIVE_ITEM_STATUSES = ['in_stock', 'listed', 'reserved', 'in_custody', 'picking'] as const;

/**
 * §BALL (API_CONTRACT_BALL §3.3) — RED DE LECTURA del «Holofoil disfrazado»: de las llaves de variante efectiva (`effectiveVariantKeys`), solo se conservan las
 * de un combo carta×acabado que tenga ≥ 1 pieza viva (cualquier dueño, estado no terminal, `cardProductId IS NULL`, ese acabado). Esas piezas viejas siguen
 * valuadas hasta reclasificarse; con 0 piezas vivas la red se apaga sola (derivado, sin interruptor). Alta, cotizador y catálogo NO la usan para ofrecer
 * «Holofoil»: solo la valuación de las piezas ya existentes. UNA consulta, y solo si hay llaves.
 * `rows` = filas con las que se calcularon las llaves (da el `cardId` de cada `cardProductId`).
 */
export async function restrictEffectiveToLivePieces(
  db: Pick<PrismaService, '$queryRaw'> | Prisma.TransactionClient,
  rows: readonly { cardId: string; cardProductId: string | null }[],
  keys: ReadonlySet<string>,
): Promise<Set<string>> {
  if (keys.size === 0) return new Set();
  const cardOf = new Map<string, string>();
  for (const r of rows) if (r.cardProductId != null) cardOf.set(r.cardProductId, r.cardId);
  const combos = new Map<string, { cardId: string; finish: string }>();
  for (const k of keys) {
    const [cpId, , , finish] = k.split('|');
    const cardId = cardOf.get(cpId);
    if (cardId) combos.set(`${cardId}|${finish}`, { cardId, finish });
  }
  if (combos.size === 0) return new Set();
  const cardIds = [...combos.values()].map((c) => c.cardId);
  const finishes = [...combos.values()].map((c) => c.finish);
  const live = await (db as Pick<PrismaService, '$queryRaw'>).$queryRaw<{ cardId: string; finish: string }[]>(Prisma.sql`
    SELECT DISTINCT i."cardId", i."finish"::text AS "finish"
    FROM unnest(${cardIds}::text[], ${finishes}::text[]) AS w("cardId", "finish")
    JOIN "InventoryItem" i ON i."cardId" = w."cardId" AND i."finish"::text = w."finish"
    WHERE i."cardProductId" IS NULL AND i."status"::text = ANY (${[...LIVE_ITEM_STATUSES]}::text[])`);
  const liveSet = new Set(live.map((l) => `${l.cardId}|${l.finish}`));
  const out = new Set<string>();
  for (const k of keys) {
    const [cpId, , , finish] = k.split('|');
    const cardId = cardOf.get(cpId);
    if (cardId && liveSet.has(`${cardId}|${finish}`)) out.add(k);
  }
  return out;
}
