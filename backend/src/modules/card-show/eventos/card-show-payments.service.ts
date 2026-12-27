/**
 * card-show-payments.service.ts — §CARDSHOW-BOLETOS §6: el PaymentIntent de una compra del Card Show. SOLO tarjeta, MXN y
 * `metadata {kind:'card_show', orderId}` (⛔ sin datos personales, código ni token). No cambia cómo cobra la tienda: usa el
 * mismo cliente de Stripe (`StripeService.stripe`, con sus reintentos y su techo de tiempo) y no toca `payments/`.
 */
import { Injectable, Logger } from '@nestjs/common';
import type Stripe from 'stripe';
import { BusinessException } from '../../../common/business.exception';
import { StripeService } from '../../payments/stripe.service';

export interface StripeRefundLite {
  id: string;
  amountCents: number;
  status: string;
  metadata: Record<string, string>;
  /** Segundos Unix de Stripe. */
  created: number | null;
}

@Injectable()
export class CardShowPaymentsService {
  private readonly logger = new Logger(CardShowPaymentsService.name);

  constructor(private readonly stripe: StripeService) {}

  /** Idempotente por compra (`pi-cs-<orderId>`): un reintento devuelve el MISMO PaymentIntent. */
  async createIntent(orderId: string, amountCents: number): Promise<{ id: string; clientSecret: string }> {
    return this.call(orderId, async () => {
      const pi = await this.stripe.stripe.paymentIntents.create(
        { amount: amountCents, currency: 'mxn', payment_method_types: ['card'], metadata: { kind: 'card_show', orderId } },
        { idempotencyKey: `pi-cs-${orderId}` },
      );
      return { id: pi.id, clientSecret: this.secretOf(orderId, pi) };
    });
  }

  async clientSecret(orderId: string, paymentIntentId: string): Promise<string> {
    return this.call(orderId, async () => this.secretOf(orderId, await this.stripe.stripe.paymentIntents.retrieve(paymentIntentId)));
  }

  async retrieveIntent(orderId: string, paymentIntentId: string): Promise<Stripe.PaymentIntent> {
    return this.call(orderId, () => this.stripe.stripe.paymentIntents.retrieve(paymentIntentId));
  }

  /**
   * Cancela el cobro. `true` SOLO si Stripe confirma que ya no se puede pagar (`canceled`, ahora o desde antes); cualquier otra
   * cosa (red, ya cobrado, en proceso) ⇒ `false` y la compra no se toca.
   */
  async cancelIntent(orderId: string, paymentIntentId: string): Promise<boolean> {
    try {
      return (await this.stripe.stripe.paymentIntents.cancel(paymentIntentId)).status === 'canceled';
    } catch (e) {
      this.warn(orderId, e);
      try {
        return (await this.stripe.stripe.paymentIntents.retrieve(paymentIntentId)).status === 'canceled';
      } catch (again) {
        this.warn(orderId, again);
        return false;
      }
    }
  }

  /** Pagos rechazados del cobro, contados en Stripe (un cargo `failed` por intento). */
  async declinedCount(orderId: string, paymentIntentId: string): Promise<number> {
    return this.call(orderId, async () => {
      const page = await this.stripe.stripe.charges.list({ payment_intent: paymentIntentId, limit: 100 });
      return page.data.filter((c) => c.status === 'failed').length;
    });
  }

  /** TODOS los reembolsos del cobro (se pagina siempre). */
  async listRefunds(orderId: string, paymentIntentId: string): Promise<StripeRefundLite[]> {
    return this.call(orderId, async () => {
      const out: StripeRefundLite[] = [];
      let after: string | undefined;
      for (;;) {
        const page = await this.stripe.stripe.refunds.list({ payment_intent: paymentIntentId, limit: 100, ...(after ? { starting_after: after } : {}) });
        for (const r of page.data) {
          out.push({ id: r.id, amountCents: r.amount, status: r.status ?? 'pending', metadata: (r.metadata ?? {}) as Record<string, string>, created: r.created ?? null });
        }
        if (!page.has_more || page.data.length === 0) return out;
        after = page.data[page.data.length - 1].id;
      }
    });
  }

  /**
   * Reembolso del sistema: TODO lo que quede del cobro (sin `amount` ⇒ nunca excede lo cobrado menos lo ya devuelto), con
   * llave de idempotencia y `metadata` sin datos personales.
   */
  async refundRemaining(orderId: string, paymentIntentId: string, idempotencyKey: string): Promise<void> {
    await this.call(orderId, async () => {
      await this.stripe.stripe.refunds.create({ payment_intent: paymentIntentId, metadata: { kind: 'card_show', orderId, source: 'auto' } }, { idempotencyKey });
    });
  }

  /** Costo real que cobró Stripe (mismo lector que la tienda); `null` si aún no está. */
  async feeCents(paymentIntentId: string): Promise<number | null> {
    return this.stripe.getStripeFeeCents(paymentIntentId);
  }

  private secretOf(orderId: string, pi: { client_secret?: string | null }): string {
    if (pi.client_secret) return pi.client_secret;
    this.logger.warn(`Stripe no devolvió client_secret para la compra ${orderId}`);
    throw BusinessException.retriable('PAYMENT_PROVIDER_UNAVAILABLE', 'payment provider unavailable; retry');
  }

  private warn(orderId: string, e: unknown): void {
    // Solo tipo y código del proveedor: el mensaje puede repetir parámetros.
    const err = e as { type?: string; code?: string };
    this.logger.warn(`Stripe no respondió para la compra ${orderId}: ${err.type ?? 'error'} ${err.code ?? ''}`.trim());
  }

  private async call<T>(orderId: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof BusinessException) throw e;
      this.warn(orderId, e);
      throw BusinessException.retriable('PAYMENT_PROVIDER_UNAVAILABLE', 'payment provider unavailable; retry');
    }
  }
}
