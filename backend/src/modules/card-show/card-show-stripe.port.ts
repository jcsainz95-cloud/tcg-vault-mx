/**
 * card-show-stripe.port.ts — §CARDSHOW-BOLETOS §6 (enmienda 4-bis): el ÚNICO desvío de `payments/` hacia el Card Show.
 * `payments/` llama `routeCardShowStripeEvent` antes de su `switch`; `true` ⇒ el aviso es del Card Show y la tienda no lo ve.
 * Quien atiende (`CardShowStripeEventsService`) se conecta solo al arrancar. Sin conectar, un aviso `card_show` FALLA para que
 * Stripe lo reintente.
 */
import { Global, Injectable, Module } from '@nestjs/common';
import type Stripe from 'stripe';

export interface CardShowStripeHandler {
  /** `false` ⇔ el aviso no es del Card Show (sigue su camino en la tienda). */
  handle(event: Stripe.Event): Promise<boolean>;
}

@Injectable()
export class CardShowStripePort {
  private handler?: CardShowStripeHandler;

  connect(handler: CardShowStripeHandler): void {
    this.handler = handler;
  }

  get target(): CardShowStripeHandler | undefined {
    return this.handler;
  }
}

export async function routeCardShowStripeEvent(port: CardShowStripePort | undefined, event: Stripe.Event): Promise<boolean> {
  if (port?.target) return port.target.handle(event);
  const object = event.data?.object as { metadata?: Record<string, string> | null } | undefined;
  if (object?.metadata?.kind === 'card_show') throw new Error('card_show: aviso de Stripe sin manejador conectado');
  return false;
}

/** Global: `PaymentsModule` recibe el puerto sin importar el Card Show (sin ciclo de módulos). */
@Global()
@Module({ providers: [CardShowStripePort], exports: [CardShowStripePort] })
export class CardShowStripePortModule {}
