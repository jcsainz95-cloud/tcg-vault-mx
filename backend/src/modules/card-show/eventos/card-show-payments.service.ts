/**
 * card-show-payments.service.ts — §CARDSHOW-BOLETOS §6: el PaymentIntent de una compra del Card Show. SOLO tarjeta, MXN y
 * `metadata {kind:'card_show', orderId}` (⛔ sin datos personales, código ni token). No cambia cómo cobra la tienda: usa el
 * mismo cliente de Stripe (`StripeService.stripe`, con sus reintentos y su techo de tiempo) y no toca `payments/`.
 */
import { Injectable, Logger } from '@nestjs/common';
import { BusinessException } from '../../../common/business.exception';
import { StripeService } from '../../payments/stripe.service';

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
      return { id: pi.id, clientSecret: pi.client_secret ?? '' };
    });
  }

  async clientSecret(orderId: string, paymentIntentId: string): Promise<string> {
    return this.call(orderId, async () => (await this.stripe.stripe.paymentIntents.retrieve(paymentIntentId)).client_secret ?? '');
  }

  private async call<T>(orderId: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      // Solo tipo y código del proveedor: el mensaje puede repetir parámetros.
      const err = e as { type?: string; code?: string };
      this.logger.warn(`Stripe no respondió para la compra ${orderId}: ${err.type ?? 'error'} ${err.code ?? ''}`.trim());
      throw BusinessException.retriable('PAYMENT_PROVIDER_UNAVAILABLE', 'payment provider unavailable; retry');
    }
  }
}
