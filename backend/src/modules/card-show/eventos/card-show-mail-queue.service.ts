/**
 * card-show-mail-queue.service.ts — §CARDSHOW-BOLETOS §6: la cola de correos de cada minuto. Tres colas, con su estado donde
 * lo dejó quien cobró:
 *  - boletos: compras con `mailNextAttemptAt` (hasta el fin del evento; el pase, hasta el fin de su año);
 *  - dinero devuelto: filas `CardShowRefund` con `noticeNextAttemptAt` (aviso a quien pagó y/o alerta interna);
 *  - cobro sin compra: anotaciones de la bitácora sin su `…_alerted`.
 *
 * Cada fila se APARTA antes de enviar (se adelanta su próximo intento con la condición del valor leído): dos procesos no
 * mandan lo mismo dos veces, y si el envío falla ya queda reprogramada. ⛔ Ni códigos, ni token, ni correos en logs.
 */
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CardShowRefund, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { CardShowMailService } from '../card-show-mail.service';
import { CardShowTokensService } from '../card-show-tokens.service';
import { ENV } from '../card-show.constants';
import { qrFilename, ticketQrPng } from './card-show-qr.util';
import { AUTO_REFUND_PENDING, AUTO_REFUNDED } from './card-show-settlement.service';
import { ORPHAN_CHARGE, ORPHAN_CHARGE_ALERTED } from './card-show-stripe-events.service';
import { DAY_TERMS, formatDay, MoneyAlert, passTerms, TicketMailParams } from './card-show-ticket.templates';
import { DELIVERY_INCLUDE, deliverableOf, DeliveryOrder } from './card-show-delivery.util';
import { editionsOfYear } from './event-sales.util';
import { dayToIso } from './event-time.util';

const BATCH = 100;
const MAX_BACKOFF_MS = 60 * 60_000;
const backoffMs = (attempt: number): number => Math.min(60_000 * 2 ** Math.max(0, attempt - 1), MAX_BACKOFF_MS);

type Tally = { sent: number; failed: number };

@Injectable()
export class CardShowMailQueueService {
  private readonly logger = new Logger(CardShowMailQueueService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: CardShowMailService,
    private readonly tokens: CardShowTokensService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  async run(nowMs: number = Date.now()): Promise<Tally> {
    const tally: Tally = { sent: 0, failed: 0 };
    await this.tickets(nowMs, tally);
    await this.refundNotices(nowMs, tally);
    await this.orphanCharges(tally);
    return tally;
  }

  private publicBase(): string {
    const raw = (this.config.get<string>(ENV.PUBLIC_BASE_URL) ?? this.config.get<string>('APP_BASE_URL') ?? 'https://tcghunt.mx').trim();
    return raw.replace(/\/+$/, '');
  }

  private async each<T extends { id: string }>(rows: T[], what: string, tally: Tally, fn: (row: T) => Promise<boolean | null>): Promise<void> {
    for (const row of rows) {
      try {
        const ok = await fn(row);
        if (ok === true) tally.sent++;
        else if (ok === false) tally.failed++;
      } catch (e) {
        tally.failed++;
        this.logger.warn(`Card Show, ${what} ${row.id}: ${(e as Error).name}; se reintenta.`);
      }
    }
  }

  // ───────────────────────────── boletos ─────────────────────────────

  private async tickets(nowMs: number, tally: Tally): Promise<void> {
    const due = await this.prisma.cardShowTicketOrder.findMany({
      where: { mailNextAttemptAt: { lte: new Date(nowMs) } },
      orderBy: { mailNextAttemptAt: 'asc' },
      take: BATCH,
      select: { id: true, mailAttempts: true, mailNextAttemptAt: true },
    });
    await this.each(due, 'correo de boletos de la compra', tally, async (row) => {
      const next = new Date(nowMs + backoffMs(row.mailAttempts + 1));
      const claimed = await this.prisma.cardShowTicketOrder.updateMany({
        where: { id: row.id, mailNextAttemptAt: row.mailNextAttemptAt },
        data: { mailNextAttemptAt: next, mailAttempts: { increment: 1 } },
      });
      if (!claimed.count) return null;
      return this.sendOrder(row.id, next, nowMs);
    });
  }

  /** `true` enviado, `false` falló (queda reprogramado), `null` no había nada que mandar. */
  private async sendOrder(orderId: string, claimedUntil: Date, nowMs: number): Promise<boolean | null> {
    const done = () => this.prisma.cardShowTicketOrder.updateMany({ where: { id: orderId, mailNextAttemptAt: claimedUntil }, data: { mailNextAttemptAt: null } });
    const o = await this.prisma.cardShowTicketOrder.findUniqueOrThrow({ where: { id: orderId }, include: DELIVERY_INCLUDE });
    const { tickets, passes } = deliverableOf(o, nowMs);
    // En disputa los boletos no valen, pero pueden volver: se queda en cola mientras el evento no acabe.
    if (o.status === 'disputed' && deliverableOf(o, nowMs, ['valid', 'cancelled']).count > 0) return null;
    if (o.status !== 'paid' || (!tickets.length && !passes.length)) {
      await done();
      return null;
    }

    const items = o.kind === 'day' ? await this.dayItems(tickets) : await this.passItems(passes);
    const token = this.tokens.orderToken(o.id);
    if (!CardShowTokensService.matches(token, o.accessTokenHash)) {
      await this.prisma.cardShowTicketOrder.update({ where: { id: o.id }, data: { accessTokenHash: CardShowTokensService.hash(token) } });
    }
    const attachments = [];
    let unreadableQr = false;
    for (const [i, item] of items.entries()) {
      const qr = await ticketQrPng(item.code);
      unreadableQr ||= !qr.readable;
      attachments.push({ filename: qrFilename(i + 1, item.attendee, item.tail), content: qr.png, contentType: 'image/png' as const });
    }
    const params: TicketMailParams = {
      number: o.number,
      totalCents: o.totalCents,
      kind: o.kind,
      ordersUrl: `${this.publicBase()}/card-show/boletos?o=${o.id}#t=${token}`,
      qrs: items.map((x) => ({ attendee: x.attendee, detail: x.detail })),
      ...(o.kind === 'day' ? { event: { name: tickets[0].event.name, venueName: tickets[0].event.venueName }, terms: [DAY_TERMS] } : await this.passSection(passes, nowMs)),
    };
    if (!(await this.mail.sendTickets(o.buyerEmail, params, attachments))) return false;
    // CSB-54: una línea por compra enviada (no por QR ni por intento fallido), sin código, liga, correo ni nombre.
    if (unreadableQr) this.logger.error(`Card Show: QR que no se lee de vuelta en la compra ${o.id}; el correo salió con la primera variante.`);
    await done();
    if (tickets.length) await this.prisma.cardShowTicket.updateMany({ where: { id: { in: tickets.map((t) => t.id) } }, data: { emailSentAt: new Date(nowMs) } });
    return true;
  }

  /** El código se recalcula; si el secreto cambió, se reescribe su hash (lo que se manda es lo que vale). */
  private async dayItems(tickets: DeliveryOrder['tickets']) {
    const sorted = [...tickets].sort((a, b) => a.nameNorm.localeCompare(b.nameNorm) || dayToIso(a.day!.date).localeCompare(dayToIso(b.day!.date)) || a.id.localeCompare(b.id));
    const items = [];
    for (const t of sorted) {
      const code = this.tokens.ticketCode(t.id);
      if (!CardShowTokensService.matches(code, t.codeHash)) await this.prisma.cardShowTicket.update({ where: { id: t.id }, data: { codeHash: CardShowTokensService.hash(code) } });
      const day = dayToIso(t.day!.date);
      items.push({ code, attendee: `${t.firstName} ${t.lastName}`, tail: day, detail: `${formatDay(day)}, desde las ${t.day!.opensAt}` });
    }
    return items;
  }

  private async passItems(passes: DeliveryOrder['passes']) {
    const sorted = [...passes].sort((a, b) => a.nameNorm.localeCompare(b.nameNorm) || a.id.localeCompare(b.id));
    const items = [];
    for (const x of sorted) {
      const code = this.tokens.passCode(x.id);
      if (!CardShowTokensService.matches(code, x.codeHash)) await this.prisma.cardShowPass.update({ where: { id: x.id }, data: { codeHash: CardShowTokensService.hash(code) } });
      items.push({ code, attendee: `${x.firstName} ${x.lastName}`, tail: 'pase', detail: `Pase anual ${x.season.year}` });
    }
    return items;
  }

  /** §3: año, entradas, precio y minutos de la temporada; fecha y sede SOLO de ediciones anunciadas. */
  private async passSection(passes: DeliveryOrder['passes'], nowMs: number): Promise<Pick<TicketMailParams, 'season' | 'terms'>> {
    const s = passes[0].season;
    const events = await this.prisma.cardShowEvent.findMany({ where: { isLegacy: false, passEligible: true }, include: { days: { select: { date: true, closesAt: true } } } });
    const editions = editionsOfYear(events, s.year, nowMs);
    return {
      season: {
        year: s.year,
        entries: s.entries,
        priceCents: s.priceCents,
        earlyMinutes: s.earlyMinutes,
        editions: editions.filter((e) => e.announced).map((e) => ({ dates: e.dates, venueName: e.venueName, cancelled: e.cancelled })),
        moreEditions: Math.max(0, s.entries - editions.filter((e) => e.announced || e.cancelled).length),
      },
      terms: [...new Set(passes.map((x) => passTerms(x.onCancel, Math.floor(x.priceCents / s.entries))))],
    };
  }

  // ───────────────────────────── dinero devuelto ─────────────────────────────

  private async refundNotices(nowMs: number, tally: Tally): Promise<void> {
    const due = await this.prisma.cardShowRefund.findMany({
      where: { noticeSentAt: null, noticeNextAttemptAt: { lte: new Date(nowMs) } },
      orderBy: { noticeNextAttemptAt: 'asc' },
      take: BATCH,
    });
    await this.each(due, 'aviso de devolución', tally, async (row) => {
      const next = new Date(nowMs + backoffMs(row.noticeAttempts + 1));
      const claimed = await this.prisma.cardShowRefund.updateMany({
        where: { id: row.id, noticeSentAt: null, noticeNextAttemptAt: row.noticeNextAttemptAt },
        data: { noticeNextAttemptAt: next, noticeAttempts: { increment: 1 } },
      });
      if (!claimed.count) return null;
      if (!(await this.sendNotice(row))) return false;
      // Si mientras tanto el reembolso se revirtió, la fila se volvió a marcar y este «enviado» no la toca.
      await this.prisma.cardShowRefund.updateMany({ where: { id: row.id, noticeNextAttemptAt: next }, data: { noticeSentAt: new Date(nowMs), noticeNextAttemptAt: null } });
      return true;
    });
  }

  /**
   * Disputa o consulta ⇒ SOLO alerta interna. Reembolso fallido ⇒ alerta con el monto. Vivo: a quien pagó; y el hecho a mano,
   * además, alerta interna.
   */
  private async sendNotice(row: CardShowRefund): Promise<boolean> {
    const o = await this.prisma.cardShowTicketOrder.findUniqueOrThrow({
      where: { id: row.orderId },
      select: { number: true, status: true, buyerEmail: true, paidAt: true, failureReason: true },
    });
    const key = `${row.id}:${row.reversedAt?.getTime() ?? 0}`;
    const alert = (kind: 'manual_refund' | 'refund_failed' | 'dispute'): MoneyAlert => ({
      kind,
      number: o.number,
      orderId: row.orderId,
      amountCents: row.amountCents,
      stripeId: row.stripeRefundId,
      open: row.reversedAt === null,
    });
    if (row.source === 'dispute') return this.mail.sendMoneyAlert(alert('dispute'), `cs-alert:${key}`);
    if (row.reversedAt) return this.mail.sendMoneyAlert(alert('refund_failed'), `cs-alert:${key}`);
    if (row.source === 'manual' && !(await this.mail.sendMoneyAlert(alert('manual_refund'), `cs-alert:${key}`))) return false;
    const neverHonored = o.paidAt === null && (o.failureReason === AUTO_REFUNDED || o.failureReason === AUTO_REFUND_PENDING);
    return this.mail.sendBuyerRefund(o.buyerEmail, { number: o.number, amountCents: row.amountCents, neverHonored, full: o.status === 'refunded' }, `cs-refund:${key}`);
  }

  // ───────────────────────────── cobro sin compra ─────────────────────────────

  /**
   * Toda anotación sin su `…_alerted` (mismo `entityId` y cobro) se envía hasta que sale; se anota solo si el transporte
   * aceptó. La consulta entra por el índice `AuditLog(action)`: son anomalías, pocas filas.
   */
  private async orphanCharges(tally: Tally): Promise<void> {
    const pending = await this.prisma.$queryRaw<{ id: string; entityId: string; after: Prisma.JsonValue }[]>`
      SELECT a."id", a."entityId", a."after" FROM "AuditLog" a
      WHERE a."action" = ${ORPHAN_CHARGE}
        AND NOT EXISTS (
          SELECT 1 FROM "AuditLog" b
          WHERE b."action" = ${ORPHAN_CHARGE_ALERTED} AND b."entityId" = a."entityId" AND b."after"->>'paymentIntentId' = a."after"->>'paymentIntentId'
        )
      ORDER BY a."createdAt" ASC
      LIMIT ${BATCH}`;
    await this.each(pending, 'alerta de cobro sin compra', tally, async (row) => {
      const after = row.after as { paymentIntentId: string; amountCents: number };
      const sent = await this.mail.sendMoneyAlert(
        { kind: 'payment_without_order', orderId: row.entityId, amountCents: after.amountCents, paymentIntentId: after.paymentIntentId },
        `cs-orphan:${row.id}`,
      );
      if (!sent) return false;
      await this.audit.log({
        actorUserId: null,
        actorRole: null,
        action: ORPHAN_CHARGE_ALERTED,
        entityType: 'CardShowTicketOrder',
        entityId: row.entityId,
        after: { paymentIntentId: after.paymentIntentId },
      });
      return true;
    });
  }
}
