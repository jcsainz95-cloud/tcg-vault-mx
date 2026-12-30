/**
 * card-show-stripe-events.service.ts — §CARDSHOW-BOLETOS §6: atiende los avisos de Stripe del Card Show. Es del Card Show si
 * `metadata.kind='card_show'` o si su PaymentIntent es de una compra (así se reconocen reembolsos y disputas, que no traen
 * `metadata`). Solo trata tipos de `security/stripe-webhook-events.txt`, escritos como `case '…':` (lo que lee
 * `scripts/check-stripe-webhook-events.sh`); cualquier otro se da por recibido.
 */
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type Stripe from 'stripe';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { CardShowStripeHandler, CardShowStripePort } from '../card-show-stripe.port';
import { inCardShowOrdersTx } from './card-show-order-lock.util';
import { CardShowPaymentsService } from './card-show-payments.service';
import { CardShowSettlementService, DisputeLite } from './card-show-settlement.service';

/** Bitácora de un cobro `card_show` sin compra y la de su alerta ya enviada (la cola de correos cruza las dos). */
export const ORPHAN_CHARGE = 'card_show.payment_without_order';
export const ORPHAN_CHARGE_ALERTED = 'card_show.payment_without_order_alerted';

interface EventObject {
  id: string;
  metadata?: Record<string, string> | null;
  payment_intent?: string | { id: string } | null;
}

@Injectable()
export class CardShowStripeEventsService implements CardShowStripeHandler, OnModuleInit {
  private readonly logger = new Logger(CardShowStripeEventsService.name);

  constructor(
    private readonly port: CardShowStripePort,
    private readonly settlement: CardShowSettlementService,
    private readonly payments: CardShowPaymentsService,
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    this.port.connect(this);
  }

  async handle(event: Stripe.Event): Promise<boolean> {
    const type = event.type as string;
    const object = event.data.object as unknown as EventObject;
    const ref = object.payment_intent;
    const piId = type.startsWith('payment_intent.') ? object.id : typeof ref === 'string' ? ref : ref?.id;
    const marked = object.metadata?.kind === 'card_show';
    const order = piId ? await this.settlement.orderOfIntent(piId, marked ? object.metadata?.orderId : undefined) : null;
    if (!order && !marked) return false;

    if (!order) {
      if (type === 'payment_intent.succeeded') await this.refundWithoutOrder(event.data.object as Stripe.PaymentIntent);
      else this.logger.warn(`Card Show: aviso ${type} sin compra; solo registro.`);
      return true;
    }

    switch (type) {
      case 'payment_intent.succeeded':
        await this.settlement.settlePaid(order.id, event.data.object as Stripe.PaymentIntent);
        break;
      case 'payment_intent.payment_failed': {
        const error = (event.data.object as Stripe.PaymentIntent).last_payment_error;
        await this.settlement.paymentDeclined(order.id, piId as string, error?.decline_code ?? error?.code ?? null);
        break;
      }
      case 'payment_intent.canceled':
        await this.settlement.intentCanceled(order.id);
        break;
      case 'charge.refunded':
      case 'charge.refund.updated':
      case 'refund.created':
      case 'refund.updated':
      case 'refund.failed':
        await this.settlement.syncRefunds(order.id);
        break;
      case 'charge.dispute.created':
        await this.settlement.dispute(order.id, 'created', disputeOf(event));
        break;
      case 'charge.dispute.closed':
        await this.settlement.dispute(order.id, 'closed', disputeOf(event));
        break;
      case 'charge.dispute.funds_reinstated':
        await this.settlement.dispute(order.id, 'reinstated', disputeOf(event));
        break;
      default:
        this.logger.debug(`Card Show: ${type} sin acción.`);
    }
    return true;
  }

  /**
   * Cobro `card_show` sin compra: se anota la alerta y se devuelve entero (`re-cs-<orderId>`). No hay compra donde colgar una
   * fila: el estado vive en la bitácora, y se anota ANTES de devolver (después, un reaviso ya no vuelve a pasar por aquí).
   */
  private async refundWithoutOrder(pi: Stripe.PaymentIntent): Promise<void> {
    const orderId = pi.metadata?.orderId || pi.id;
    const received = pi.amount_received ?? pi.amount;
    await this.noteOrphanCharge(orderId, pi, received);
    const refunds = await this.payments.listRefunds(orderId, pi.id);
    const returned = refunds.filter((r) => r.status !== 'failed' && r.status !== 'canceled').reduce((sum, r) => sum + r.amountCents, 0);
    if (returned >= received) return;
    // La llave del contrato; si la compra existe pero con OTRO cobro, se le añade éste para no chocar con su devolución.
    const other = await this.settlement.intentOfOrder(orderId);
    await this.payments.refundRemaining(orderId, pi.id, other ? `re-cs-${orderId}-${pi.id}` : `re-cs-${orderId}`);
    this.logger.error(`Card Show: cobro sin compra devuelto (${pi.id}, ${received - returned} centavos). Revisar.`);
  }

  /** UNA sola anotación por cobro, también con dos avisos a la vez (se mira y se escribe bajo el candado de las compras). */
  private async noteOrphanCharge(orderId: string, pi: Stripe.PaymentIntent, amountCents: number): Promise<void> {
    await inCardShowOrdersTx(this.prisma, 'orphan-charge', async (tx) => {
      const prior = await tx.auditLog.findFirst({
        where: { action: ORPHAN_CHARGE, entityId: orderId, after: { path: ['paymentIntentId'], equals: pi.id } },
        select: { id: true },
      });
      if (prior) return;
      await this.audit.log(
        {
          actorUserId: null,
          actorRole: null,
          action: ORPHAN_CHARGE,
          entityType: 'CardShowTicketOrder',
          entityId: orderId,
          after: { paymentIntentId: pi.id, amountCents, currency: pi.currency },
        },
        tx,
      );
    });
  }
}

function disputeOf(event: Stripe.Event): DisputeLite {
  const d = event.data.object as Stripe.Dispute;
  return { id: d.id, status: d.status, amountCents: d.amount, created: d.created ?? null };
}
