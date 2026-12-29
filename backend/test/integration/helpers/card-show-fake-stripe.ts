/**
 * card-show-fake-stripe.ts — doble del SDK de Stripe de las suites del Card Show (§CARDSHOW-BOLETOS E2b). Sin red.
 */
import { randomUUID } from 'crypto';
import Stripe from 'stripe';

export interface FakeIntent {
  id: string;
  status: string;
  amount: number;
  currency: string;
  metadata: Record<string, string>;
  declined: number;
}
export interface FakeRefund {
  id: string;
  payment_intent: string;
  amount: number;
  status: string;
  metadata: Record<string, string>;
  created: number;
}

/** Doble del SDK: PaymentIntents, cargos rechazados y reembolsos, con las reglas de Stripe que aquí importan. */
export class FakeStripe {
  intents = new Map<string, FakeIntent>();
  refundRows: FakeRefund[] = [];
  refundCreates: { params: Record<string, unknown>; key: string | undefined }[] = [];
  private byKey = new Map<string, FakeIntent>();
  private refundByKey = new Map<string, FakeRefund>();
  /** TODAS las llamadas a `refunds.create`, creen o no. */
  createCalls = 0;
  /** A las 24 h Stripe olvida la llave de idempotencia. */
  expireKeys(): void {
    this.refundByKey.clear();
  }
  noSecret = false;
  cancelDown = false;
  refundDown = false;
  /** Gancho: corre tras crear el PaymentIntent y antes de responder (la carrera con el vencimiento). */
  onCreate?: () => Promise<void>;
  /** La verificación de firma del webhook es la REAL del SDK (sin red). */
  webhooks = new Stripe('llave_inventada').webhooks;

  private view = (i: FakeIntent) => ({
    id: i.id,
    object: 'payment_intent',
    status: i.status,
    amount: i.amount,
    amount_received: i.status === 'succeeded' ? i.amount : 0,
    currency: i.currency,
    metadata: i.metadata,
    client_secret: this.noSecret ? null : `${i.id}_secret_test`,
    last_payment_error: i.declined ? { code: 'card_declined', decline_code: 'insufficient_funds' } : null,
  });

  seed(over: Partial<FakeIntent> = {}): FakeIntent {
    const i: FakeIntent = { id: `pi_cs_${randomUUID().replace(/-/g, '')}`, status: 'requires_payment_method', amount: 0, currency: 'mxn', metadata: {}, declined: 0, ...over };
    this.intents.set(i.id, i);
    return i;
  }
  get(id: string): FakeIntent {
    const i = this.intents.get(id);
    if (!i) throw Object.assign(new Error('No such payment_intent'), { type: 'StripeInvalidRequestError', code: 'resource_missing' });
    return i;
  }

  paymentIntents = {
    create: async (params: { amount: number; currency: string; metadata: Record<string, string> }, opts?: { idempotencyKey?: string }) => {
      const key = opts?.idempotencyKey;
      let i = key ? this.byKey.get(key) : undefined;
      if (!i) {
        i = this.seed({ amount: params.amount, currency: params.currency, metadata: params.metadata });
        if (key) this.byKey.set(key, i);
      }
      await this.onCreate?.();
      return this.view(i);
    },
    retrieve: async (id: string) => this.view(this.get(id)),
    cancel: async (id: string) => {
      if (this.cancelDown) throw Object.assign(new Error('boom'), { type: 'StripeConnectionError' });
      const i = this.get(id);
      if (i.status === 'succeeded' || i.status === 'processing' || i.status === 'canceled') {
        throw Object.assign(new Error('not cancelable'), { type: 'StripeInvalidRequestError', code: 'payment_intent_unexpected_state' });
      }
      i.status = 'canceled';
      return this.view(i);
    },
  };

  charges = {
    list: async (p: { payment_intent: string }) => ({ data: Array.from({ length: this.get(p.payment_intent).declined }, () => ({ status: 'failed' })), has_more: false }),
  };

  addRefund(pi: string, amount: number, over: Partial<FakeRefund> = {}): FakeRefund {
    const r: FakeRefund = { id: `re_${randomUUID().replace(/-/g, '')}`, payment_intent: pi, amount, status: 'succeeded', metadata: {}, created: Math.floor(Date.now() / 1000), ...over };
    this.refundRows.push(r);
    return r;
  }

  refunds = {
    list: async (p: { payment_intent: string }) => ({ data: this.refundRows.filter((r) => r.payment_intent === p.payment_intent), has_more: false }),
    create: async (params: { payment_intent: string; amount?: number; metadata: Record<string, string> }, opts?: { idempotencyKey?: string }) => {
      this.createCalls++;
      if (this.refundDown) throw Object.assign(new Error('boom'), { type: 'StripeConnectionError' });
      const same = opts?.idempotencyKey ? this.refundByKey.get(opts.idempotencyKey) : undefined;
      if (same) return same;
      const i = this.get(params.payment_intent);
      const left = i.amount - this.refundRows.filter((r) => r.payment_intent === i.id && r.status !== 'failed' && r.status !== 'canceled').reduce((a, r) => a + r.amount, 0);
      const amount = params.amount ?? left;
      if (left <= 0 || amount > left) throw Object.assign(new Error('already refunded'), { type: 'StripeInvalidRequestError', code: 'charge_already_refunded' });
      this.refundCreates.push({ params, key: opts?.idempotencyKey });
      const r = this.addRefund(i.id, amount, { metadata: params.metadata });
      if (opts?.idempotencyKey) this.refundByKey.set(opts.idempotencyKey, r);
      return r;
    },
  };
}
