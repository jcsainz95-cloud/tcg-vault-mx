/**
 * spend-digest.service.ts — 💰 el job **`spend-digest`**: el resumen de las 08:00 de México (API_CONTRACT §19.29.7, §19.31.8).
 * El cron (`0 8 * * *` con `tz: 'America/Mexico_City'`: la BullMQ instalada admite `tz`, medido en C1) y
 * `POST /admin/jobs/spend-digest {day?}` son la costura C1 (§19.33.9, `jobs/`).
 *
 *  - `day` = AYER en México (del reloj del módulo). `INSERT SpendDigestRun(day) ON CONFLICT DO NOTHING` ⇒ si no insertó y su
 *    `status ≠ 'failed'`, no-op: **una vez por día**.
 *  - Avisos con `firstOccurredAt ∈ [day 00:00, day+1 00:00)` MX, de las dos gravedades (silenciados incluidos: salen como la
 *    línea «N avisos apagados»). Cero ⇒ `status='empty'`, **sin correo**.
 *  - Si no ⇒ **un** correo `AVG-3` a cada dueño con `summarizeSpendAlerts` del día (el MISMO cuerpo que `GET …/summary`) y los
 *    🔴 no silenciados en una línea cada uno.
 *  - 💰 §AN 624: el correo lleva además la línea «Ventas de ayer» (`SalesAnalyticsService.dayFigures`), y se manda también un
 *    día SIN avisos pero CON pedidos (P-AN-1, default); sin avisos y sin pedidos ⇒ `empty`, como antes.
 *  - `run({ day })` explícito (el re-envío manual de C1) solo re-manda un día `failed`.
 *  - Sin dueño, o el puerto de correo falla ⇒ `status='failed'` (se puede re-mandar).
 *  - La línea de ventas falla ⇒ con avisos sale sin ella; sin avisos ⇒ `failed` en los intentos 1 y 2, y desde el 3.º sale con
 *    lo demás (o solo con el aviso) y «No pude leer las ventas…» en «Falta una parte» (§CORREOS-RESUMEN §3; sin marca ni
 *    recuperación). ⛔ Nada deja la fila en `sending`.
 *  - §CORREOS-RESUMEN (docs/API_CONTRACT_CORREOS_RESUMEN.md): el correo lleva además precios liberados, vendedores del Card Show y
 *    precios sin asentarse (cada bloque con su `try`); `run()` sin `day` reintenta los `failed`/atascados de los 7 días previos a ayer,
 *    con tope de intentos (§3 «Tope»).
 *  - §FRENO-RETENCION (docs/API_CONTRACT_FRENO_RETENCION.md): el tope de cartas del bloque C es por CORREO y se aplica al juntar los
 *    bloques (`spend-digest-cap.ts`); los CSV se rearman en cada intento. Las filas del freno empiezan según la corrida de D−1.
 */
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../../prisma/prisma.service';
import { MAIL_PORT, MailPort } from '../mail/mail.port';
import {
  AUDIT_DIGEST_BLOCK_ABANDONED,
  AUDIT_DIGEST_BLOCK_MISSING,
  AUDIT_DIGEST_BLOCK_RECOVERED,
  SPEND_ALERTS_CLOCK,
  SPEND_DIGEST_LOCK_KEY,
  SpendClock,
} from './spend-alerts.constants';
import {
  abandonedLine,
  BrakePricing,
  datedBlock,
  DIGEST_BLOCK_IDS,
  DigestBlock,
  DigestBlockId,
  DigestSections,
  Localized,
  missingLines,
  readDigestBlock,
  recoveredEmptyLine,
  salesUnreadableLine,
} from './spend-digest-sections';
import { isYmd, mxDaysRange, prevYmd, yesterdayMx } from './mx-day';
import { capBrakeLists } from './spend-digest-cap';
import { summarizeSpendAlerts } from './spend-summary';
import { ownerRecipients } from './spend-mail.service';
import { ALERT_ROW_SELECT, loadAlertRefs, toMailView } from './spend-alert.view';
import { SpendDigestOpsLine, spendDigestMail } from './spend-alert.mail';
import { PickupService } from '../payments/spei/pickup.service';
import { SpeiService } from '../payments/spei/spei.service';
import { spendAlertTitle } from './spend-alert-text';
import { DIGEST_EXCLUDED_KINDS, SPEND_ALERT_CODE_OF } from './spend-alerts.service';
import { SpendAlertKind } from '@prisma/client';
import { SalesAnalyticsService } from '../sales-analytics/sales-analytics.service';
import type { SalesFigures } from '../sales-analytics/sales-figures';

export type SpendDigestStatus = 'sent' | 'empty' | 'failed' | 'skipped';

/** Un `sending` con `sentAt` (la hora de la reserva) más viejo que esto está atascado: se reclama como `failed`. */
const STUCK_SENDING_MS = 30 * 60 * 1000;
/** Días que se reintenta un día atrasado y un bloque ilegible. */
const RETRY_DAYS = 7;
/** Hasta este intento (excluido) un bloque (o las ventas sin avisos) ilegible deja el día en `failed`; desde él sale sin eso y con aviso. */
const SEND_WITHOUT_BLOCK_ATTEMPT = 3;
/**
 * §CORREOS-RESUMEN §3 «Tope» (sin `day`): hasta `ATTEMPTS_ANY_TICK` intentos se reclama en cualquier tick; de ahí a `MAX_ATTEMPTS`,
 * solo con 23 h desde la última reserva (o sin hora); con `MAX_ATTEMPTS`, nunca ⇒ máximo de copias por día resumido.
 */
const ATTEMPTS_ANY_TICK = 3;
const MAX_ATTEMPTS = 6;
const SPACED_RETRY_MS = 23 * 60 * 60 * 1000;

type DigestResult = { day: string; status: SpendDigestStatus; alertCount: number };
/** Lo que la transacción que marca `sent` anota en la bitácora. */
type DigestMark = { action: string; entityId: string };

const emptySections = (): Localized<DigestSections> => ({ es: { missing: [], closing: [], blocks: [] }, en: { missing: [], closing: [], blocks: [] } });
const pushBlock = (s: Localized<DigestSections>, b: Localized<DigestBlock>): void => {
  s.es.blocks.push(b.es);
  s.en.blocks.push(b.en);
};
const pushLine = (s: Localized<DigestSections>, field: 'missing' | 'closing', t: Localized<string>): void => {
  s.es[field].push(t.es);
  s.en[field].push(t.en);
};

const KIND_OF_CODE = new Map<string, SpendAlertKind>(Object.entries(SPEND_ALERT_CODE_OF).map(([k, c]) => [c, k as SpendAlertKind]));

@Injectable()
export class SpendDigestService {
  private readonly logger = new Logger(SpendDigestService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(SPEND_ALERTS_CLOCK) private readonly clock: SpendClock,
    @Optional() @Inject(MAIL_PORT) private readonly mail?: MailPort,
    // 💰 §AN 624: la línea de ventas del día. `@Optional` para los dobles de las suites que construyen el servicio a mano.
    @Optional() private readonly sales?: SalesAnalyticsService,
    // §LAK A.4 / §SPEI regla 9: por recoger (y el más antiguo) y la cuarentena de devoluciones. `@Optional()` por los dobles a mano.
    @Optional() private readonly pickup?: PickupService,
    @Optional() private readonly spei?: SpeiService,
    // §FRENO-RETENCION §2: el bloque C consulta `pricing` al armarse. Por `ModuleRef` porque `PricingModule` ya importa este módulo.
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  private readonly brakePricing = (): BrakePricing => {
    if (!this.moduleRef) throw new Error('PricingService no disponible');
    return this.moduleRef.get(PricingService, { strict: false });
  };

  async run(opts: { day?: string; now?: Date } = {}): Promise<DigestResult> {
    const now = opts.now ?? this.clock.now();
    const explicit = opts.day !== undefined;
    if (explicit && !isYmd(opts.day)) throw new Error(`spend-digest: day '${String(opts.day)}' no es YYYY-MM-DD`);
    const yesterday = yesterdayMx(now);
    if (explicit) return this.runDay(opts.day as string, now, { insert: false, late: opts.day !== yesterday, capped: false });
    const result = await this.runDay(yesterday, now, { insert: true, late: false, capped: true });
    await this.retryOlderDays(yesterday, now);
    return result;
  }

  /** §CORREOS-RESUMEN §3: las filas `failed` (o atascadas) de los 7 días anteriores a ayer, de la más vieja a la más nueva. */
  private async retryOlderDays(yesterday: string, now: Date): Promise<void> {
    try {
      let oldest = yesterday;
      for (let i = 0; i < RETRY_DAYS; i += 1) oldest = prevYmd(oldest);
      const rows = await this.prisma.spendDigestRun.findMany({
        where: { day: { gte: new Date(`${oldest}T00:00:00.000Z`), lt: new Date(`${yesterday}T00:00:00.000Z`) }, status: { in: ['failed', 'sending'] } },
        orderBy: { day: 'asc' },
        select: { day: true },
      });
      for (const r of rows) await this.runDay(r.day.toISOString().slice(0, 10), now, { insert: false, late: true, capped: true });
    } catch (e) {
      this.logger.error(`spend-digest: el reintento de días atrasados falló: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private async runDay(day: string, now: Date, opts: { insert: boolean; late: boolean; capped: boolean }): Promise<DigestResult> {
    const dayDate = new Date(`${day}T00:00:00.000Z`); // columna @db.Date: solo la fecha civil
    const range = mxDaysRange(day, day);

    // La reserva: graba la hora (`sentAt = now`, que el éxito sobrescribe) para poder reclamar un `sending` atascado.
    const claim = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SPEND_DIGEST_LOCK_KEY})`;
      // `POST /admin/jobs/spend-digest {day}` re-manda SOLO un `failed` (o atascado): un día que nunca corrió se deja al cron.
      const inserted = !opts.insert
        ? 0
        : await tx.$executeRaw`
            INSERT INTO "SpendDigestRun" (day, status, "alertCount", attempts) VALUES (${dayDate}::date, 'sending', 0, 1)
            ON CONFLICT (day) DO NOTHING`;
      if (inserted === 0) {
        const row = await tx.spendDigestRun.findUnique({ where: { day: dayDate } });
        const stuck = row?.status === 'sending' && row.sentAt !== null && now.getTime() - row.sentAt.getTime() > STUCK_SENDING_MS;
        if (!row || (row.status !== 'failed' && !stuck)) return null;
        if (opts.capped && !this.mayRetry(day, row, now)) return null;
        await tx.spendDigestRun.update({ where: { day: dayDate }, data: { status: 'sending', attempts: { increment: 1 }, sentAt: now } });
        return { attempts: row.attempts + 1 };
      }
      await tx.spendDigestRun.update({ where: { day: dayDate }, data: { sentAt: now } });
      return { attempts: 1 };
    });
    if (!claim) return { day, status: 'skipped', alertCount: 0 };

    // ⛔ Desde aquí la fila está en `sending`: TODO lo que pueda lanzar va dentro del `try`, o la fila se queda en `sending`
    // para siempre (cron ⇒ skipped; re-envío ⇒ skipped). §80 de BACKEND_NOTES; prueba AN-B-18b.
    let alertCount = 0;
    try {
      // v1.113⟨portada⟩ (§DYN.4.5, criterio 933): AG-24 no entra al resumen (solo panel, sin correo).
      alertCount = await this.prisma.spendAlert.count({
        where: { firstOccurredAt: { gte: range.gte, lt: range.lt }, kind: { notIn: [...DIGEST_EXCLUDED_KINDS] } },
      });
      // 💰 §AN 624 (API_CONTRACT §15.8, P-AN-1 default): la fila del día de la tabla de «Ventas» (la MISMA `dayFigures`). Regla
      // de envío: se manda si hubo avisos O pedidos; ni uno ni otro ⇒ `empty`, sin correo (como antes).
      // La línea de ventas es un EXTRA: si su lectura falla, ⛔ no tumba el resumen de gasto. Con avisos ⇒ sale SIN la línea;
      // sin avisos ⇒ no se sabe si hubo pedidos ⇒ `failed` (re-enviable) y, desde el 3.er intento, sale avisando que va sin
      // ellas; ⛔ nunca `empty` (que cerraría el día en silencio).
      const sales = await this.salesLine(day);
      const salesMissing = alertCount === 0 && sales === 'failed';
      if (salesMissing && claim.attempts < SEND_WITHOUT_BLOCK_ATTEMPT) throw new Error('sin avisos y la línea de ventas no se pudo leer');
      const line = sales === 'failed' ? null : sales;
      // §3 «Atrasado»: por recoger y devoluciones son de HOY y van en el resumen de ayer; uno atrasado no lleva línea operativa.
      const ops = opts.late ? null : await this.opsLine(now);
      const { sections, marks } = await this.internalSections(day, claim.attempts, !opts.late);
      if (salesMissing) pushLine(sections, 'missing', salesUnreadableLine(day));
      const extra = sections.es.blocks.length + sections.es.missing.length + sections.es.closing.length;
      if (alertCount === 0 && (line?.orders ?? 0) === 0 && !ops && extra === 0) {
        await this.prisma.spendDigestRun.update({ where: { day: dayDate }, data: { status: 'empty', alertCount: 0 } });
        return { day, status: 'empty', alertCount: 0 };
      }
      const recipients = await ownerRecipients(this.prisma);
      if (recipients.length === 0) throw new Error('sin cuenta de dueño con correo');
      if (!this.mail) throw new Error('MAIL_PORT no disponible');
      const summary = await summarizeSpendAlerts(this.prisma, { from: day, to: day, range });
      const rows = await this.prisma.spendAlert.findMany({
        where: { firstOccurredAt: { gte: range.gte, lt: range.lt }, severity: 'immediate', muted: false },
        select: ALERT_ROW_SELECT,
        orderBy: { firstOccurredAt: 'asc' },
      });
      const refs = await loadAlertRefs(this.prisma, rows);
      const immediates = rows.map((r) => toMailView(r, refs));
      const titleOfCode = (code: string, l: 'es' | 'en') => {
        const kind = KIND_OF_CODE.get(code);
        return kind ? spendAlertTitle({ kind, facts: {} }, l) : code;
      };
      for (const r of recipients) await this.mail.send({ to: r.email, ...spendDigestMail(day, summary, immediates, r, titleOfCode, line, ops, sections, opts.late) });
      // Lo que faltó / se recuperó / se abandona queda anotado solo si el correo salió, en la MISMA transacción que el `sent`.
      await this.prisma.$transaction(async (tx) => {
        await tx.spendDigestRun.update({ where: { day: dayDate }, data: { status: 'sent', alertCount, sentAt: now } });
        if (marks.length > 0) await tx.auditLog.createMany({ data: marks.map((m) => ({ ...m, entityType: 'SpendDigestRun' })) });
      });
      return { day, status: 'sent', alertCount };
    } catch (e) {
      this.logger.error(`spend-digest ${day} falló: ${e instanceof Error ? e.message : String(e)}`);
      await this.prisma.spendDigestRun.update({ where: { day: dayDate }, data: { status: 'failed', alertCount } });
      return { day, status: 'failed', alertCount };
    }
  }

  /** §3 «Tope»: ¿el reintento SOLO puede reclamar esta fila? (el re-envío manual con `day` no pasa por aquí). */
  private mayRetry(day: string, row: { attempts: number; sentAt: Date | null }, now: Date): boolean {
    if (row.attempts < ATTEMPTS_ANY_TICK) return true;
    if (row.attempts >= MAX_ATTEMPTS) {
      this.logger.error(`spend-digest ${day}: ${row.attempts} intentos; ya no se reintenta solo.`);
      return false;
    }
    return row.sentAt === null || now.getTime() - row.sentAt.getTime() >= SPACED_RETRY_MS;
  }

  /**
   * §CORREOS-RESUMEN §2/§3: los bloques A, B y C del día (cada uno con su `try`) y, en el resumen de ayer, lo pendiente de recuperar.
   * Un bloque ilegible antes del 3.er intento LANZA (el día queda `failed` y el reintento lo cura); desde el 3.º sale sin él.
   */
  private async internalSections(day: string, attempt: number, recover: boolean): Promise<{ sections: Localized<DigestSections>; marks: DigestMark[] }> {
    const sections = emptySections();
    const marks: DigestMark[] = [];
    const unreadable: DigestBlockId[] = [];
    for (const id of DIGEST_BLOCK_IDS) {
      try {
        const block = await readDigestBlock(this.prisma, id, day, this.brakePricing);
        if (block) pushBlock(sections, block);
      } catch (e) {
        this.logger.error(`spend-digest ${day}: el bloque ${id} no se pudo leer (intento ${attempt}): ${e instanceof Error ? e.message : String(e)}`);
        unreadable.push(id);
      }
    }
    if (unreadable.length > 0 && attempt < SEND_WITHOUT_BLOCK_ATTEMPT) throw new Error(`bloques ilegibles: ${unreadable.join(', ')}`);
    for (const id of unreadable) {
      pushLine(sections, 'missing', missingLines(id, day));
      marks.push({ action: AUDIT_DIGEST_BLOCK_MISSING, entityId: `${day}:${id}` });
    }
    if (recover) await this.recoverMissing(day, sections, marks);
    // §FRENO-RETENCION «Tope»: se recorta aquí, con TODOS los bloques C del correo ya juntos.
    capBrakeLists(sections);
    return { sections, marks };
  }

  /** §3 «Recuperar»: los bloques que faltaron en días anteriores. ⛔ Nada de aquí tumba el resumen del día. */
  private async recoverMissing(day: string, sections: Localized<DigestSections>, marks: DigestMark[]): Promise<void> {
    let pending: string[] = [];
    try {
      const missing = await this.prisma.auditLog.findMany({ where: { action: AUDIT_DIGEST_BLOCK_MISSING }, select: { entityId: true } });
      if (missing.length === 0) return;
      const ids = [...new Set(missing.map((m) => m.entityId ?? ''))];
      const closed = await this.prisma.auditLog.findMany({
        where: { action: { in: [AUDIT_DIGEST_BLOCK_RECOVERED, AUDIT_DIGEST_BLOCK_ABANDONED] }, entityId: { in: ids } },
        select: { entityId: true },
      });
      const done = new Set(closed.map((c) => c.entityId));
      pending = ids.filter((x) => !done.has(x)).sort();
    } catch (e) {
      this.logger.error(`spend-digest ${day}: no se pudo leer lo pendiente de recuperar: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    for (const entityId of pending) {
      const [missed, id] = entityId.split(':') as [string, DigestBlockId];
      if (!isYmd(missed) || !DIGEST_BLOCK_IDS.includes(id) || missed >= day) continue;
      const age = (Date.parse(`${day}T00:00:00.000Z`) - Date.parse(`${missed}T00:00:00.000Z`)) / 86_400_000;
      if (age > RETRY_DAYS) {
        pushLine(sections, 'closing', abandonedLine(id, missed));
        marks.push({ action: AUDIT_DIGEST_BLOCK_ABANDONED, entityId });
        continue;
      }
      try {
        const block = await readDigestBlock(this.prisma, id, missed, this.brakePricing);
        if (block) pushBlock(sections, { es: datedBlock(block.es, missed, 'es'), en: datedBlock(block.en, missed, 'en') });
        else pushLine(sections, 'closing', recoveredEmptyLine(id, missed));
        marks.push({ action: AUDIT_DIGEST_BLOCK_RECOVERED, entityId });
      } catch (e) {
        this.logger.error(`spend-digest ${day}: el bloque ${id} del ${missed} sigue ilegible: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  /** §LAK/§SPEI: una línea operativa por día; `null` si no hay nada que decir o si su lectura falló (⛔ no tumba el resumen). */
  private async opsLine(now: Date): Promise<SpendDigestOpsLine | null> {
    try {
      const p = this.pickup ? await this.pickup.dailySummary(now) : null;
      const q = this.spei ? (await this.spei.returnsSummary()).quarantine : null;
      const o: SpendDigestOpsLine = {
        toPickUp: p?.toPickUp ?? 0,
        oldestPickupDays: p?.oldestSettledAt ? Math.floor((now.getTime() - p.oldestSettledAt.getTime()) / 86_400_000) : null,
        pickupOverdue: p?.overdue ?? 0,
        quarantineCount: q?.count ?? 0,
        quarantineCents: q?.cents ?? 0,
      };
      return o.toPickUp > 0 || o.quarantineCount > 0 ? o : null;
    } catch (e) {
      this.logger.error(`spend-digest: la línea operativa falló: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }

  /** La línea de ventas del día, o `'failed'` si su lectura lanzó (se registra; el llamador decide). Sin servicio ⇒ `null`. */
  private async salesLine(day: string): Promise<SalesFigures | null | 'failed'> {
    if (!this.sales) return null;
    try {
      return await this.sales.dayFigures(day);
    } catch (e) {
      this.logger.error(`spend-digest ${day}: la línea de ventas falló: ${e instanceof Error ? e.message : String(e)}`);
      return 'failed';
    }
  }
}
