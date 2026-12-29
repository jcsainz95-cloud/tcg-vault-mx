/**
 * §PRECIOS-RETENCION y §PRECIOS-RETENCION-2 (`docs/DECISIONES.md`, dueño 2026-12-28/29) — cada fuente de precio guarda solo su plazo de historia.
 * Job `price-reference-retention` (`scheduler.service.ts`). 💰 BORRA filas de `PriceReference` de forma IRREVERSIBLE: ante duda, se conserva.
 *
 * Garantías: la última fila de cada serie (mayor `capturedDate` y mayor fecha efectiva) nunca sale, tenga la edad que tenga, así que ningún
 * lector de «la referencia vigente» cambia; y la fila del mínimo histórico de cada producto (`findPatternStampRefs`) tampoco.
 * Ningún endpoint, dial ni env puede bajar el piso de cada fuente.
 */
import { Injectable, Logger } from '@nestjs/common';
import { PriceSource, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { validatePriceArbiterFreshnessDays } from '../../common/robust-market';
import { SettingKey } from '../settings/settings.constants';
import { SettingsService } from '../settings/settings.service';
import { errorTag } from './error-tag';
import { PPT_LINKED_FRESHNESS_DAYS } from './pricing.service';
import { lockPriceWriteShared, PRICE_WRITE_INGEST_TX_TIMEOUT_MS } from './price-write-lock';

export const RETENTION_MIN_DAYS = 14;
/** Margen sobre la frescura del árbitro: el dial solo puede ALARGAR el plazo. */
export const RETENTION_FRESHNESS_MARGIN_DAYS = 7;

/** Días de historia por fuente; `null` = esa fuente no se toca. */
export type RetentionDaysTable = Readonly<Record<PriceSource, number | null>>;

/** §PRECIOS-RETENCION-2 B1: ÚNICO lugar de los plazos. `Record<PriceSource, …>`: una fuente nueva no compila sin decidirlo aquí. */
export const RETENTION_DAYS_BY_SOURCE: RetentionDaysTable = {
  cardmarket: 14,
  tcgdex: 14,
  // ⏳ PENDIENTE DEL DUEÑO (30 recomendado, o 14). Para activarlo se cambia SOLO esta línea; mientras sea `null` no se borra nada suyo.
  tcgcsv_singles: null,
  pokemonpricetracker: 30,
  pokemontcg_io: 14,
  tcgcsv: null, // sellado: su gráfica lee toda la historia
  manual: null,
  poketrace: null,
};

/** `max(14, tabla, frescura + 7)`; PPT además nunca menor que la ventana con la que todavía se lee (§PPT-22). */
export function retentionDaysFor(freshnessDays: number, tableDays: number = RETENTION_MIN_DAYS, source?: PriceSource): number {
  const sourceFloor = source === 'pokemonpricetracker' ? PPT_LINKED_FRESHNESS_DAYS : 0;
  return Math.max(RETENTION_MIN_DAYS, tableDays, freshnessDays + RETENTION_FRESHNESS_MARGIN_DAYS, sourceFloor);
}

/** Plazo efectivo (ya con pisos) de cada fuente que se recorta; las de `null` no aparecen. */
export function retentionDaysBySource(freshnessDays: number, table: RetentionDaysTable = RETENTION_DAYS_BY_SOURCE): Partial<Record<PriceSource, number>> {
  const out: Partial<Record<PriceSource, number>> = {};
  for (const [source, days] of Object.entries(table) as [PriceSource, number | null][])
    if (days !== null) out[source] = retentionDaysFor(freshnessDays, days, source);
  return out;
}

/** `hoy(UTC) − días` como `YYYY-MM-DD`. Un plazo que saque la fecha del calendario normal hace fallar la corrida (no borra). */
export function retentionCutoffDay(days: number, now: Date): string {
  const day = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new RangeError('price-reference-retention: corte fuera de rango');
  return day;
}

export const RETENTION_CARD_CHUNK = 100;
export const RETENTION_BATCH_ROWS = 5_000;
export const RETENTION_MAX_ROWS = 500_000;
export const RETENTION_MAX_MS = 10 * 60_000;
export const RETENTION_PAUSE_MS = 250;
export const RETENTION_AUDIT_ACTION = 'pricing.reference_retention';

/** Lote, topes y tabla: SOLO las pruebas los cambian. El job llama `run()` sin argumentos (no hay env, HTTP ni dial). */
export interface RetentionTestLimits {
  batchRows?: number;
  maxRows?: number;
  maxMs?: number;
  /** Sustituye entradas de `RETENTION_DAYS_BY_SOURCE`; los pisos se aplican igual encima. */
  daysBySource?: Partial<RetentionDaysTable>;
}

export interface RetentionRunResult {
  daysBySource: Partial<Record<PriceSource, number>>;
  cutoffBySource: Partial<Record<PriceSource, string>>;
  deleted: number;
  deletedBySource: Record<string, number>;
  batches: number;
  capReached: boolean;
  durationMs: number;
  /** Solo con `capReached`: última tanda de cartas terminada; la corrida siguiente empieza después de ella. */
  resumeAfterCardId?: string;
}

/** Lo que se le pasa a cada lote: cortes por fuente y el día UTC de la corrida. */
interface BatchPlan {
  sources: string[];
  cutoffs: string[];
  today: string;
}

@Injectable()
export class PriceReferenceRetentionService {
  private readonly logger = new Logger(PriceReferenceRetentionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /** Una corrida. Escribe SIEMPRE una fila de `AuditLog` (también si falla) y relanza el error para que BullMQ reintente. */
  async run(limits: RetentionTestLimits = {}): Promise<RetentionRunResult> {
    const startedAt = Date.now();
    const batchRows = limits.batchRows ?? RETENTION_BATCH_ROWS;
    const maxRows = limits.maxRows ?? RETENTION_MAX_ROWS;
    const maxMs = limits.maxMs ?? RETENTION_MAX_MS;
    let daysBySource: Partial<Record<PriceSource, number>> | null = null;
    let cutoffBySource: Partial<Record<PriceSource, string>> | null = null;
    let deleted = 0;
    let batches = 0;
    let capReached = false;
    let resumeAfterCardId: string | undefined;
    const deletedBySource: Record<string, number> = {};
    const summary = () => ({
      daysBySource,
      cutoffBySource,
      deleted,
      deletedBySource,
      batches,
      capReached,
      ...(capReached ? { resumeAfterCardId } : {}),
      durationMs: Date.now() - startedAt,
    });
    const audit = (error?: string) =>
      this.prisma.auditLog.create({
        data: {
          actorUserId: null,
          action: RETENTION_AUDIT_ACTION,
          entityType: 'PriceReference',
          after: { ...summary(), ...(error ? { error } : {}) } as Prisma.InputJsonValue,
        },
      });

    try {
      const freshness = await this.freshnessDays();
      const now = new Date();
      daysBySource = retentionDaysBySource(freshness, { ...RETENTION_DAYS_BY_SOURCE, ...limits.daysBySource });
      cutoffBySource = {};
      for (const [source, days] of Object.entries(daysBySource) as [PriceSource, number][]) cutoffBySource[source] = retentionCutoffDay(days, now);
      const plan: BatchPlan = { sources: Object.keys(cutoffBySource), cutoffs: Object.values(cutoffBySource), today: now.toISOString().slice(0, 10) };

      // Se recorre en círculo desde donde se quedó la corrida anterior: primero las cartas posteriores y después las de antes.
      const startAfter = await this.resumePoint();
      resumeAfterCardId = startAfter;
      const segments: Prisma.StringFilter[] = startAfter === '' ? [{}] : [{ gt: startAfter }, { lte: startAfter }];
      // Respiro solo tras un lote que borró algo: recorrer cartas sin nada que borrar no ocupa la cola de más.
      let pauseNext = false;
      scan: for (const segment of segments) {
        let lastCardId: string | null = null;
        for (;;) {
          const cards: { id: string }[] = await this.prisma.card.findMany({
            where: { AND: [{ id: segment }, lastCardId === null ? {} : { id: { gt: lastCardId } }] },
            select: { id: true },
            orderBy: { id: 'asc' },
            take: RETENTION_CARD_CHUNK,
          });
          if (cards.length === 0) break;
          const cardIds = cards.map((c) => c.id);
          lastCardId = cardIds[cardIds.length - 1];

          for (;;) {
            if (deleted >= maxRows || Date.now() - startedAt >= maxMs) {
              capReached = true;
              break scan;
            }
            if (pauseNext) await new Promise((r) => setTimeout(r, RETENTION_PAUSE_MS));
            const limit = Math.min(batchRows, maxRows - deleted);
            const gone = await this.deleteBatch(cardIds, plan, limit);
            batches += 1;
            let n = 0;
            for (const g of gone) {
              deletedBySource[g.source] = (deletedBySource[g.source] ?? 0) + g.n;
              n += g.n;
            }
            deleted += n;
            pauseNext = n > 0;
            if (n < limit) break;
          }
          resumeAfterCardId = lastCardId;
        }
      }
    } catch (e) {
      // ⛔ Solo clase y código del error: el mensaje puede llevar valores de la consulta (ids de cartas).
      await audit(errorTag(e)).catch((a: unknown) => this.logger.error(`price-reference-retention: sin bitácora del fallo (${errorTag(a)})`));
      throw e;
    }

    await audit();
    const result = summary() as RetentionRunResult;
    this.logger.log(`price-reference-retention: ${deleted} filas borradas (${batches} lotes${capReached ? ', tope alcanzado' : ''}).`);
    return result;
  }

  /**
   * Cursor de la última corrida TERMINADA (las fallidas no lo pisan): `''` si aquella recorrió todo. Si la carta ya no existe,
   * la comparación por id sigue valiendo.
   */
  private async resumePoint(): Promise<string> {
    const rows = await this.prisma.$queryRaw<{ cursor: string | null }[]>`
      SELECT "after"->>'resumeAfterCardId' AS "cursor"
      FROM "AuditLog"
      WHERE "action" = ${RETENTION_AUDIT_ACTION} AND "after"->>'error' IS NULL
      ORDER BY "createdAt" DESC
      LIMIT 1`;
    return rows[0]?.cursor ?? '';
  }

  /**
   * Sin fila del dial ⇒ default (7). Error al leer o valor inválido ⇒ LANZA y no se borra nada.
   * ⛔ No usar `loadArbiterDialsSafe` (cae al default).
   */
  private async freshnessDays(): Promise<number> {
    const raw = await this.settings.getRaw(SettingKey.PRICE_ARBITER_FRESHNESS_DAYS);
    if (validatePriceArbiterFreshnessDays(raw) !== null) throw new RangeError('price_arbiter_freshness_days inválido');
    return raw as number;
  }

  /**
   * Un lote = una transacción: candado de precios COMPARTIDO y luego UNA sentencia que elige y borra. `FOR UPDATE` hace que
   * Postgres re-evalúe las condiciones sobre la versión vigente de la fila si otro escritor la cambió mientras tanto.
   */
  private deleteBatch(cardIds: string[], plan: BatchPlan, limit: number): Promise<{ source: string; n: number }[]> {
    return this.prisma.$transaction(
      async (tx) => {
        await lockPriceWriteShared(tx);
        return this.deleteDominated(tx, cardIds, plan, limit);
      },
      { timeout: PRICE_WRITE_INGEST_TX_TIMEOUT_MS, maxWait: 10_000 },
    );
  }

  private deleteDominated(tx: Prisma.TransactionClient, cardIds: string[], plan: BatchPlan, limit: number): Promise<{ source: string; n: number }[]> {
    // MONEY-REF-EXEMPT: borrado de retención; no devuelve precios (solo cuenta por fuente).
    // PPT-22-EXEMPT: no entrega candidatas de precio. SÍ borra filas PPT ya superadas, con un plazo nunca menor que su ventana de §PPT-22.
    return tx.$queryRaw<{ source: string; n: number }[]>`
      WITH plan AS (
        SELECT p."source"::"PriceSource" AS "source", p."cutoff"::date AS "cutoff"
        FROM unnest(${plan.sources}::text[], ${plan.cutoffs}::text[]) AS p("source", "cutoff")
      ), best AS MATERIALIZED (
        -- Mejor testigo del mínimo histórico por producto (findPatternStampRefs: cualquier fuente y acabado): el más barato y, a
        -- igual precio, el más nuevo. Se calcula UNA vez por lote: sondearlo fila por fila es cuadrático al borrar.
        -- Solo raw NM de mercado, automáticos, > 0 y de antes de hoy (los manuales y los de hoy se pueden quitar o reescribir).
        -- PPT-22-EXEMPT: testigo del mínimo; solo decide qué se conserva, no cotiza.
        SELECT DISTINCT ON (m."cardProductId") m."cardProductId" AS "productId", m."priceMxnCents" AS "price", m."capturedDate" AS "captured"
        FROM "PriceReference" m
        WHERE m."cardId" = ANY(${cardIds}::text[])
          AND m."cardProductId" IS NOT NULL
          AND m."productType" = 'raw'
          AND m."gradeKey" = 'raw:NM'
          AND m."refKind" = 'market'
          AND m."isManualOverride" = false
          AND m."priceMxnCents" > 0
          AND m."capturedDate" < ${plan.today}::date
        ORDER BY m."cardProductId", m."priceMxnCents" ASC, m."capturedDate" DESC
      ), doomed AS MATERIALIZED (
        SELECT o."id"
        FROM "PriceReference" o
        JOIN plan p ON p."source" = o."source"
        LEFT JOIN best b ON b."productId" = o."cardProductId"
        WHERE o."cardId" = ANY(${cardIds}::text[])
          AND o."isManualOverride" = false
          AND o."refKind" = 'market'
          AND o."capturedDate" < p."cutoff"
          AND COALESCE(o."evidenceDate", o."capturedDate") < p."cutoff"
          AND EXISTS (
            -- PPT-22-EXEMPT: fila que domina dentro de la MISMA serie (incluye fuente y producto); no es candidata de precio.
            SELECT 1
            FROM "PriceReference" n
            WHERE n."cardId" = o."cardId"
              AND n."productType" = o."productType"
              AND n."gradeKey" = o."gradeKey"
              AND n."finish" = o."finish"
              AND n."cardProductId" IS NOT DISTINCT FROM o."cardProductId"
              AND n."source" = o."source"
              AND n."refKind" = o."refKind"
              AND n."isManualOverride" = false
              AND n."priceMxnCents" > 0
              AND (o."priceUsdCents" IS NULL OR n."priceUsdCents" IS NOT NULL)
              AND n."capturedDate" > o."capturedDate"
              AND COALESCE(n."evidenceDate", n."capturedDate") > COALESCE(o."evidenceDate", o."capturedDate")
          )
          -- Mínimo histórico: una fila raw NM con producto solo sale si OTRA del mismo producto es más barata, o igual de barata
          -- y más nueva (sin testigo, las comparaciones con nulo la conservan).
          AND (
            o."cardProductId" IS NULL
            OR o."productType" <> 'raw'
            OR o."gradeKey" <> 'raw:NM'
            OR o."priceMxnCents" <= 0
            OR b."price" < o."priceMxnCents"
            OR (b."price" = o."priceMxnCents" AND b."captured" > o."capturedDate")
          )
        LIMIT ${limit}
        FOR UPDATE OF o
      ), gone AS (
        -- PPT-22-EXEMPT: borrado de las filas elegidas arriba; no lee precios.
        DELETE FROM "PriceReference" d USING doomed WHERE d."id" = doomed."id"
        RETURNING d."source"
      )
      SELECT "source"::text AS "source", count(*)::int AS "n" FROM gone GROUP BY "source"`;
  }
}
