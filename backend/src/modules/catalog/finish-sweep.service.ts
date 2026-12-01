import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BusinessException } from '../../common/business.exception';
import { CardLinkRepairService, FinishOutcome } from './card-link-repair.service';

/** Dial en `ConfigSetting` (default `true`; `false` ⇒ el job no corre). */
export const DIAL_FINISH_SWEEP = 'finish_sweep_enabled'; // = SettingKey.FINISH_SWEEP_ENABLED
/** Marcador del recorrido (último `Card.id` evaluado) en `ConfigSetting`: sin columna nueva. */
export const FINISH_SWEEP_CURSOR_KEY = 'finish_sweep_cursor';
/** Resumen por corrida en la bitácora. */
export const FINISH_SWEEP_ACTION = 'catalog.finish_sweep';
export const FINISH_SWEEP_BATCH = 200;
export const FINISH_SWEEP_MANUAL_COOLDOWN_MS = 10 * 60_000;
export const FINISH_SWEEP_MAX_EXAMPLES = 20;
/** Espacio del candado consultivo (single-flight entre instancias). */
export const FINISH_SWEEP_LOCK_NAMESPACE = 118_125_021;

export type FinishSweepTrigger = 'daily' | 'manual';

export interface FinishSweepReport {
  lastRunAt: string | null;
  evaluated: number;
  corrected: number;
  excluded: { reason: string; count: number }[];
  examples: { itemId: string; folio: string; cardName: string; from: string; to: string; outcome: string }[];
}

export type FinishSweepResult = (FinishSweepReport & { skipped?: undefined }) | { skipped: 'disabled' | 'running' };

/**
 * §ACABADO-CORRIGE — barrido diario: cartas con UN solo acabado y piezas raw cuyo `finish` no existe en la carta. Reutiliza
 * `CardLinkRepairService.correctInventoryFinish` (una sola lógica de reglas, exclusiones, escritura condicionada, auditoría
 * por pieza y recálculo de precio por la vía normal). ⛔ No escribe precios, `CardProduct` ni overrides.
 */
@Injectable()
export class FinishSweepService {
  private readonly logger = new Logger(FinishSweepService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly repair: CardLinkRepairService,
    private readonly audit: AuditService,
  ) {}

  /** Dial fail-open: solo `false` (o `'false'`) lo apaga. */
  async enabled(): Promise<boolean> {
    try {
      const row = await this.prisma.configSetting.findUnique({ where: { key: DIAL_FINISH_SWEEP } });
      return !(row?.valueJson === false || row?.valueJson === 'false');
    } catch {
      return true;
    }
  }

  /** `POST /admin/catalog/finish-sweep` y el cron diario. El manual respeta 1 corrida / 10 min (429). */
  async run(trigger: FinishSweepTrigger = 'daily', actorUserId: string | null = null): Promise<FinishSweepResult> {
    if (!(await this.enabled())) return { skipped: 'disabled' };
    if (this.running) return { skipped: 'running' };
    this.running = true;
    try {
      // Single-flight entre instancias: candado de transacción, que se suelta solo al terminar (o si el proceso cae).
      return await this.prisma.$transaction(
        async (tx) => {
          const got = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(${FINISH_SWEEP_LOCK_NAMESPACE}::int, 1) AS ok`;
          if (!got[0]?.ok) return { skipped: 'running' as const };
          if (trigger === 'manual') {
            const last = await tx.auditLog.findFirst({
              where: { action: FINISH_SWEEP_ACTION, after: { path: ['trigger'], equals: 'manual' } },
              orderBy: { createdAt: 'desc' },
              select: { createdAt: true },
            });
            const wait = last ? FINISH_SWEEP_MANUAL_COOLDOWN_MS - (Date.now() - last.createdAt.getTime()) : 0;
            if (wait > 0) {
              throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'The finish sweep ran a moment ago', {
                retryAfterSeconds: Math.max(1, Math.ceil(wait / 1000)),
              });
            }
          }
          return this.runBatch(trigger, actorUserId);
        },
        { timeout: 10 * 60_000, maxWait: 10_000 },
      );
    } finally {
      this.running = false;
    }
  }

  private async runBatch(trigger: FinishSweepTrigger, actorUserId: string | null): Promise<FinishSweepReport> {
    const cur = await this.prisma.configSetting.findUnique({ where: { key: FINISH_SWEEP_CURSOR_KEY } });
    const cursor = typeof cur?.valueJson === 'string' ? cur.valueJson : '';
    // Candidatas derivadas de la BD (sin lista a mano): carta con UN acabado que NO es `normal` ni `first_edition*`, y ≥ 1 pieza
    // `normal` raw sin enlace de liga, de plataforma y en estado corregible. Las cartas cuyas únicas piezas discrepantes son de
    // cliente, vendidas o de 1.ª edición NO entran (no se repiten cada día). Mismos estados que `correctInventoryFinish`.
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT c."id" FROM "Card" c
      WHERE c."id" > ${cursor}
        AND array_length(c."availableFinishes", 1) = 1
        AND c."availableFinishes"[1]::text <> 'normal'
        AND c."availableFinishes"[1]::text NOT LIKE 'first_edition%'
        AND EXISTS (
          SELECT 1 FROM "InventoryItem" i
          WHERE i."cardId" = c."id" AND i."productType" = 'raw' AND i."cardProductId" IS NULL
            AND i."ownerType" = 'platform' AND i."status" IN ('in_stock', 'listed') AND i."finish" = 'normal')
      ORDER BY c."id" ASC
      LIMIT ${FINISH_SWEEP_BATCH}`;
    const ids = rows.map((r) => r.id);
    const res = ids.length ? await this.repair.correctInventoryFinish(ids, 'finish_sweep') : { corrected: 0, excluded: [], outcomes: [] as FinishOutcome[] };
    const excludedCount = res.excluded.reduce((n, e) => n + e.count, 0);
    const report: FinishSweepReport = {
      lastRunAt: new Date().toISOString(),
      evaluated: res.corrected + excludedCount,
      corrected: res.corrected,
      excluded: res.excluded,
      examples: res.outcomes.slice(0, FINISH_SWEEP_MAX_EXAMPLES),
    };
    // Lote incompleto ⇒ se terminó el recorrido: la próxima corrida vuelve a empezar.
    const next = rows.length < FINISH_SWEEP_BATCH ? '' : ids[ids.length - 1];
    await this.prisma.configSetting.upsert({
      where: { key: FINISH_SWEEP_CURSOR_KEY },
      create: { key: FINISH_SWEEP_CURSOR_KEY, valueJson: next },
      update: { valueJson: next },
    });
    await this.audit.log({
      actorUserId,
      action: FINISH_SWEEP_ACTION,
      entityType: 'Card',
      after: { trigger, cards: ids.length, evaluated: report.evaluated, corrected: report.corrected, excluded: report.excluded, examples: report.examples },
    });
    this.logger.log(`finish-sweep(${trigger}): ${ids.length} carta(s), evaluadas ${report.evaluated}, corregidas ${report.corrected}.`);
    return report;
  }

  /** `sync-status.finishSweep`: el resumen de la última corrida (`null` si nunca corrió). Solo lectura local. */
  async lastReport(): Promise<FinishSweepReport | null> {
    const row = await this.prisma.auditLog.findFirst({
      where: { action: FINISH_SWEEP_ACTION },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, after: true },
    });
    if (!row) return null;
    const a = (row.after ?? {}) as Partial<FinishSweepReport>;
    return {
      lastRunAt: row.createdAt.toISOString(),
      evaluated: a.evaluated ?? 0,
      corrected: a.corrected ?? 0,
      excluded: a.excluded ?? [],
      examples: a.examples ?? [],
    };
  }
}
