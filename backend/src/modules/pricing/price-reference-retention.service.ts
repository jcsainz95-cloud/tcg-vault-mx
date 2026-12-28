/**
 * §PRECIOS-RETENCION (`docs/DECISIONES.md`, dueño 2026-12-28) — cardmarket y tcgdex guardan 14 días de historia de precios.
 * Job `price-reference-retention` (`scheduler.service.ts`). 💰 BORRA filas de `PriceReference` de forma IRREVERSIBLE: ante duda, se conserva.
 *
 * Garantía: la última fila de cada serie (mayor `capturedDate` y mayor fecha efectiva) nunca sale, tenga la edad que tenga; por eso
 * ningún lector de «la referencia vigente» cambia. Ningún endpoint, dial ni env puede bajar el plazo de 14.
 */
import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { validatePriceArbiterFreshnessDays } from '../../common/robust-market';
import { SettingKey } from '../settings/settings.constants';
import { SettingsService } from '../settings/settings.service';
import { errorTag } from './error-tag';
import { lockPriceWriteShared, PRICE_WRITE_INGEST_TX_TIMEOUT_MS } from './price-write-lock';

export const RETENTION_MIN_DAYS = 14;
/** Margen sobre la frescura del árbitro: el dial solo puede ALARGAR el plazo. */
export const RETENTION_FRESHNESS_MARGIN_DAYS = 7;
export const RETENTION_CARD_CHUNK = 100;
export const RETENTION_BATCH_ROWS = 5_000;
export const RETENTION_MAX_ROWS = 500_000;
export const RETENTION_MAX_MS = 10 * 60_000;
export const RETENTION_PAUSE_MS = 250;
export const RETENTION_AUDIT_ACTION = 'pricing.reference_retention';

export function retentionDaysFor(freshnessDays: number): number {
  return Math.max(RETENTION_MIN_DAYS, freshnessDays + RETENTION_FRESHNESS_MARGIN_DAYS);
}

/** `hoy(UTC) − días` como `YYYY-MM-DD`. Un plazo que saque la fecha del calendario normal hace fallar la corrida (no borra). */
export function retentionCutoffDay(days: number, now: Date): string {
  const day = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new RangeError('price-reference-retention: corte fuera de rango');
  return day;
}

/** Lote y topes: SOLO las pruebas los reducen. El job llama `run()` sin argumentos (no hay env, HTTP ni dial). */
export interface RetentionTestLimits {
  batchRows?: number;
  maxRows?: number;
  maxMs?: number;
}

export interface RetentionRunResult {
  retentionDays: number;
  cutoff: string;
  deleted: number;
  deletedBySource: Record<string, number>;
  batches: number;
  capReached: boolean;
  durationMs: number;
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
    let retentionDays: number | null = null;
    let cutoff: string | null = null;
    let deleted = 0;
    let batches = 0;
    let capReached = false;
    const deletedBySource: Record<string, number> = {};
    const audit = (error?: string) =>
      this.prisma.auditLog.create({
        data: {
          actorUserId: null,
          action: RETENTION_AUDIT_ACTION,
          entityType: 'PriceReference',
          after: { retentionDays, cutoff, deleted, deletedBySource, batches, capReached, durationMs: Date.now() - startedAt, ...(error ? { error } : {}) },
        },
      });

    try {
      retentionDays = retentionDaysFor(await this.freshnessDays());
      cutoff = retentionCutoffDay(retentionDays, new Date());

      let lastCardId = '';
      // Respiro solo tras un lote que borró algo: recorrer cartas sin nada que borrar no ocupa la cola de más.
      let pauseNext = false;
      scan: for (;;) {
        const cards = await this.prisma.card.findMany({
          where: { id: { gt: lastCardId } },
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
          const gone = await this.deleteBatch(cardIds, cutoff, limit);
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
      }
    } catch (e) {
      // ⛔ Solo clase y código del error: el mensaje puede llevar valores de la consulta (ids de cartas).
      await audit(errorTag(e)).catch((a: unknown) => this.logger.error(`price-reference-retention: sin bitácora del fallo (${errorTag(a)})`));
      throw e;
    }

    await audit();
    const result = { retentionDays, cutoff, deleted, deletedBySource, batches, capReached, durationMs: Date.now() - startedAt };
    this.logger.log(`price-reference-retention: ${deleted} filas borradas (corte ${cutoff}, ${batches} lotes${capReached ? ', tope alcanzado' : ''}).`);
    return result;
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
  private deleteBatch(cardIds: string[], cutoff: string, limit: number): Promise<{ source: string; n: number }[]> {
    return this.prisma.$transaction(
      async (tx) => {
        await lockPriceWriteShared(tx);
        return this.deleteDominated(tx, cardIds, cutoff, limit);
      },
      { timeout: PRICE_WRITE_INGEST_TX_TIMEOUT_MS, maxWait: 10_000 },
    );
  }

  private deleteDominated(tx: Prisma.TransactionClient, cardIds: string[], cutoff: string, limit: number): Promise<{ source: string; n: number }[]> {
    // MONEY-REF-EXEMPT: borrado de retención; no devuelve precios (solo cuenta por fuente).
    // PPT-22-EXEMPT: no lee candidatas de precio y solo toca cardmarket/tcgdex, nunca filas PPT.
    return tx.$queryRaw<{ source: string; n: number }[]>`
      WITH doomed AS MATERIALIZED (
        SELECT o."id"
        FROM "PriceReference" o
        WHERE o."cardId" = ANY(${cardIds}::text[])
          AND o."source" IN ('cardmarket', 'tcgdex')
          AND o."isManualOverride" = false
          AND o."refKind" = 'market'
          AND o."cardProductId" IS NULL
          AND o."capturedDate" < ${cutoff}::date
          AND COALESCE(o."evidenceDate", o."capturedDate") < ${cutoff}::date
          AND EXISTS (
            -- PPT-22-EXEMPT: fila que domina dentro de la misma serie cardmarket/tcgdex; no es candidata de precio.
            SELECT 1
            FROM "PriceReference" n
            WHERE n."cardId" = o."cardId"
              AND n."productType" = o."productType"
              AND n."gradeKey" = o."gradeKey"
              AND n."finish" = o."finish"
              AND n."cardProductId" IS NULL
              AND n."source" = o."source"
              AND n."refKind" = o."refKind"
              AND n."isManualOverride" = false
              AND n."priceMxnCents" > 0
              AND n."capturedDate" > o."capturedDate"
              AND COALESCE(n."evidenceDate", n."capturedDate") > COALESCE(o."evidenceDate", o."capturedDate")
          )
        LIMIT ${limit}
        FOR UPDATE OF o
      ), gone AS (
        -- PPT-22-EXEMPT: borrado de las filas elegidas arriba (cardmarket/tcgdex); no lee precios.
        DELETE FROM "PriceReference" d USING doomed WHERE d."id" = doomed."id"
        RETURNING d."source"
      )
      SELECT "source"::text AS "source", count(*)::int AS "n" FROM gone GROUP BY "source"`;
  }
}
