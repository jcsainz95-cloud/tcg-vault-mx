/**
 * card-show-order-jobs.service.ts — §CARDSHOW-BOLETOS §6 «Trabajos» (enmienda 4-ter). Tres relojes, todos repetibles: dos
 * procesos a la vez no hacen nada dos veces (cada transición va bajo el candado y con su condición; las llamadas a Stripe son
 * idempotentes). El fallo de una compra no detiene a las demás.
 *  - cada minuto: compras vencidas por reloj y devoluciones pendientes; y la cola de correos (`card-show-mail-queue.service.ts`);
 *  - cada 5 min: conciliación de las `pending` contra Stripe (un aviso que nunca llegó se cobra por aquí) y costo de Stripe;
 *    y la lista de respaldo de la puerta (`card-show-backup-list.service.ts`).
 */
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CardShowBackupListService } from './card-show-backup-list.service';
import { CardShowCashMailService } from './card-show-cash-mail.service';
import { CardShowMailQueueService } from './card-show-mail-queue.service';
import { ORDER_HOLD_MS, ORDER_NO_CAPACITY_MS } from './card-show-order-lock.util';
import { CardShowPaymentsService } from './card-show-payments.service';
import { AUTO_REFUND_PENDING, CardShowSettlementService } from './card-show-settlement.service';

const BATCH = 200;
/** Ventana del relleno del costo de Stripe (la de la tienda). */
const FEE_WINDOW_MS = 30 * 24 * 3600 * 1000;

@Injectable()
export class CardShowOrderJobsService {
  private readonly logger = new Logger(CardShowOrderJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: CardShowPaymentsService,
    private readonly settlement: CardShowSettlementService,
    private readonly mailQueue: CardShowMailQueueService,
    private readonly backupList: CardShowBackupListService,
    private readonly cashMail: CardShowCashMailService,
  ) {}

  /** §CARDSHOW-PUERTA §2.3 (cada 5 min): la lista de respaldo de los días que abren en ≤ 2 h. */
  sendBackupLists(nowMs: number = Date.now()): Promise<{ sent: number; failed: number }> {
    return this.backupList.run(nowMs);
  }

  /** La cola de correos (cada minuto): boletos, avisos de devolución, alertas de dinero y caja de la puerta. */
  async sendMail(nowMs: number = Date.now()): Promise<{ sent: number; failed: number }> {
    const queue = await this.mailQueue.run(nowMs);
    const cash = await this.cashMail.run(nowMs);
    return { sent: queue.sent + cash.sent, failed: queue.failed + cash.failed };
  }

  /**
   * Compras vencidas: se consulta su PaymentIntent. `succeeded` ⇒ pago tardío; `processing` ⇒ espera; si no, se CANCELA en
   * Stripe y solo entonces `expired` (si falla, sigue `pending` y se reintenta); sin PaymentIntent, `expired`.
   */
  async expireOrders(nowMs: number = Date.now()): Promise<{ checked: number; failed: number }> {
    const due = await this.prisma.cardShowTicketOrder.findMany({
      where: {
        status: 'pending',
        OR: [
          { reservedUntil: { lte: new Date(nowMs) }, NOT: { reservedUntil: { equals: this.prisma.cardShowTicketOrder.fields.createdAt } } },
          // §12.1 b): la compra sin apartado (`reservedUntil = createdAt`) vive 15 min desde que se creó, no antes.
          { reservedUntil: { equals: this.prisma.cardShowTicketOrder.fields.createdAt }, createdAt: { lte: new Date(nowMs - ORDER_HOLD_MS) } },
          { reservedUntil: null, createdAt: { lte: new Date(nowMs - ORDER_NO_CAPACITY_MS) } },
        ],
      },
      orderBy: { updatedAt: 'asc' },
      take: BATCH,
      select: { id: true, stripePaymentIntentId: true },
    });
    let failed = await this.each(due, 'vencimiento', async (o) => {
      if (!o.stripePaymentIntentId) return this.settlement.expireUnpaid(o.id, { noIntent: true });
      const pi = await this.payments.retrieveIntent(o.id, o.stripePaymentIntentId);
      if (pi.status === 'succeeded') return this.settlement.settlePaid(o.id, pi, nowMs);
      if (pi.status === 'processing') return;
      if (pi.status === 'canceled' || (await this.payments.cancelIntent(o.id, pi.id))) return this.settlement.expireUnpaid(o.id);
    });
    const owed = await this.prisma.cardShowTicketOrder.findMany({
      where: { status: 'expired', failureReason: AUTO_REFUND_PENDING },
      orderBy: { updatedAt: 'asc' },
      take: BATCH,
      select: { id: true },
    });
    failed += await this.each(owed, 'devolución', (o) => this.settlement.autoRefund(o.id, nowMs));
    return { checked: due.length + owed.length, failed };
  }

  /** `pending` contra Stripe, con la misma transición que el aviso; y el costo de Stripe que aún falte. */
  async reconcile(nowMs: number = Date.now()): Promise<{ checked: number; failed: number }> {
    const pending = await this.prisma.cardShowTicketOrder.findMany({
      where: { status: 'pending', stripePaymentIntentId: { not: null } },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
      select: { id: true, stripePaymentIntentId: true },
    });
    const failed = await this.each(pending, 'conciliación', async (o) => {
      const pi = await this.payments.retrieveIntent(o.id, o.stripePaymentIntentId as string);
      if (pi.status === 'succeeded') return this.settlement.settlePaid(o.id, pi, nowMs);
      if (pi.status === 'canceled') return this.settlement.intentCanceled(o.id, nowMs);
      const error = pi.last_payment_error;
      if (error) return this.settlement.paymentDeclined(o.id, pi.id, error.decline_code ?? error.code ?? null);
    });
    const noFee = await this.prisma.cardShowTicketOrder.findMany({
      where: {
        stripeFeeCents: null,
        stripePaymentIntentId: { not: null },
        createdAt: { gte: new Date(nowMs - FEE_WINDOW_MS) },
        OR: [{ paidAt: { not: null } }, { refunds: { some: { source: 'auto' } } }],
      },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
      select: { id: true, stripePaymentIntentId: true },
    });
    for (const o of noFee) await this.settlement.captureFee(o.id, o.stripePaymentIntentId);
    return { checked: pending.length, failed };
  }

  private async each<T extends { id: string }>(rows: T[], what: string, fn: (row: T) => Promise<unknown>): Promise<number> {
    let failed = 0;
    for (const row of rows) {
      try {
        await fn(row);
      } catch (e) {
        failed++;
        this.logger.warn(`Card Show, ${what} de la compra ${row.id}: ${(e as Error).name}; se reintenta.`);
      }
    }
    return failed;
  }
}
