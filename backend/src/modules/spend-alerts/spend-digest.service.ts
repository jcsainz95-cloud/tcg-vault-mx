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
 *  - La línea de ventas falla ⇒ con avisos sale sin ella; sin avisos ⇒ `failed` (re-enviable). ⛔ Nada deja la fila en `sending`.
 */
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { MAIL_PORT, MailPort } from '../mail/mail.port';
import { SPEND_ALERTS_CLOCK, SPEND_DIGEST_LOCK_KEY, SpendClock } from './spend-alerts.constants';
import { isYmd, mxDaysRange, yesterdayMx } from './mx-day';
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
  ) {}

  async run(opts: { day?: string; now?: Date } = {}): Promise<{ day: string; status: SpendDigestStatus; alertCount: number }> {
    const now = opts.now ?? this.clock.now();
    const explicit = opts.day !== undefined;
    if (explicit && !isYmd(opts.day)) throw new Error(`spend-digest: day '${String(opts.day)}' no es YYYY-MM-DD`);
    const day = explicit ? (opts.day as string) : yesterdayMx(now);
    const dayDate = new Date(`${day}T00:00:00.000Z`); // columna @db.Date: solo la fecha civil
    const range = mxDaysRange(day, day);

    const claim = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SPEND_DIGEST_LOCK_KEY})`;
      // `POST /admin/jobs/spend-digest {day}` re-manda SOLO un `failed`: un día que nunca corrió se deja al cron.
      const inserted = explicit
        ? 0
        : await tx.$executeRaw`
            INSERT INTO "SpendDigestRun" (day, status, "alertCount", attempts) VALUES (${dayDate}::date, 'sending', 0, 1)
            ON CONFLICT (day) DO NOTHING`;
      if (inserted === 0) {
        const row = await tx.spendDigestRun.findUnique({ where: { day: dayDate } });
        if (!row || row.status !== 'failed') return null;
        await tx.spendDigestRun.update({ where: { day: dayDate }, data: { status: 'sending', attempts: { increment: 1 } } });
      }
      return true;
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
      // sin avisos ⇒ no se sabe si hubo pedidos ⇒ `failed` (re-enviable), ⛔ nunca `empty` (que cerraría el día en silencio).
      const sales = await this.salesLine(day);
      if (alertCount === 0 && sales === 'failed') throw new Error('sin avisos y la línea de ventas no se pudo leer');
      const line = sales === 'failed' ? null : sales;
      const ops = await this.opsLine(now);
      if (alertCount === 0 && (line?.orders ?? 0) === 0 && !ops) {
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
      for (const r of recipients) await this.mail.send({ to: r.email, ...spendDigestMail(day, summary, immediates, r, titleOfCode, line, ops) });
      await this.prisma.spendDigestRun.update({ where: { day: dayDate }, data: { status: 'sent', alertCount, sentAt: now } });
      return { day, status: 'sent', alertCount };
    } catch (e) {
      this.logger.error(`spend-digest ${day} falló: ${e instanceof Error ? e.message : String(e)}`);
      await this.prisma.spendDigestRun.update({ where: { day: dayDate }, data: { status: 'failed', alertCount } });
      return { day, status: 'failed', alertCount };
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
